import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';

import {
  apply,
  encodeFrame,
  FrameDecoder,
  FssentryPipeClient,
  FssentryRpcError,
  inject,
  MAX_RPC_FRAME_BYTES,
  startStandaloneWebServer,
} from '../src/index.js';

function startMockFssentryPipeServer(pipeName, token) {
  const monitoredPids = new Set([1024]);
  const subscribers = new Set();
  const calls = [];

  const server = net.createServer((socket) => {
    const decoder = new FrameDecoder();
    socket.on('data', (chunk) => {
      const frames = decoder.push(chunk);
      for (const raw of frames) {
        const req = JSON.parse(raw);
        calls.push(req);

        if (req.token !== token) {
          socket.write(
            encodeFrame(
              JSON.stringify({
                jsonrpc: '2.0',
                id: req.id ?? null,
                error: { code: -32001, message: 'Unauthorized' },
              }),
            ),
          );
          continue;
        }

        if (req.method === 'events.subscribe') {
          socket.write(
            encodeFrame(
              JSON.stringify({
                jsonrpc: '2.0',
                id: req.id,
                result: { subscribed: true },
              }),
            ),
          );
          subscribers.add(socket);
          socket.on('close', () => subscribers.delete(socket));
          continue;
        }

        let result = {};
        if (req.method === 'status.get') {
          result = {
            repo_path: 'C:\\ProgramData\\fssentry\\repo',
            tracked_files: 1,
            max_versions: 50,
            rebase_keep: 10,
            monitored_pids: [...monitoredPids],
          };
        } else if (req.method === 'process.add') {
          monitoredPids.add(req.params.pid);
          result = {
            registered: true,
            pid: req.params.pid,
            include_children: req.params.include_children !== false,
            monitored_count: monitoredPids.size,
          };
        } else if (req.method === 'process.remove') {
          monitoredPids.delete(req.params.pid);
          result = {
            removed: true,
            pid: req.params.pid,
            monitored_count: monitoredPids.size,
          };
        } else if (req.method === 'process.list') {
          result = { monitored_pids: [...monitoredPids] };
        } else if (req.method === 'tree.list') {
          result = {
            files: [{ path: 'D:\\Projects\\app\\main.cpp', version_count: 2 }],
          };
        } else if (req.method === 'version.list') {
          result = {
            path: req.params.path,
            versions: [
              { version: 0, timestamp: 134100000000000000, file_size: 18 },
              { version: 1, timestamp: 134100001000000000, file_size: 26 },
            ],
            branches: ['fork_v0_20261231T120000'],
          };
        } else if (req.method === 'version.restore') {
          result = {
            restored: true,
            version: req.params.version,
            created_branch: 'fork_v0_20261231T190000',
          };
        } else if (req.method === 'noise.list') {
          result = {
            candidates: [
              {
                id: 'noise_1',
                pattern: '%USERPROFILE%\\.cache\\*',
                sample_path: 'C:\\Users\\Alice\\.cache\\tmp1.tmp',
                process: 'dsh.exe',
                score: 85,
                positive_dims: 3,
                hits: 5,
                decision: 'auto_muted',
                auto_muted: true,
                reasons: [{ dimension: 'own', rule: 'strict_scratch_zone', delta: 35, detail: 'cache' }],
              },
            ],
          };
        } else if (req.method === 'version.diff') {
          result = {
            path: req.params.path,
            is_binary: false,
            truncated: false,
            added: 1,
            removed: 0,
            unified: '--- v0\n+++ working\n@@ -1,1 +1,2 @@\n line1\n+line2\n',
            hunks: [],
          };
        } else {
          socket.write(
            encodeFrame(
              JSON.stringify({
                jsonrpc: '2.0',
                id: req.id,
                error: { code: -32601, message: `Method not found: ${req.method}` },
              }),
            ),
          );
          continue;
        }

        socket.write(
          encodeFrame(
            JSON.stringify({
              jsonrpc: '2.0',
              id: req.id,
              result,
            }),
          ),
        );
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(pipeName, () => {
      resolve({
        server,
        calls,
        monitoredPids,
        broadcast(type, fields) {
          const frame = encodeFrame(
            JSON.stringify({
              jsonrpc: '2.0',
              method: 'event',
              params: { type, ...fields },
            }),
          );
          for (const sub of subscribers) {
            sub.write(frame);
          }
        },
        close() {
          for (const sub of subscribers) sub.destroy();
          return new Promise((r) => server.close(() => r()));
        },
      });
    });
  });
}

test('FrameDecoder handles fragmented chunks, coalesced frames, UTF-8 & oversized rejection', () => {
  const m1 = JSON.stringify({ path: 'D:\\中文目录\\测试🚀.cpp', id: '1' });
  const m2 = JSON.stringify({ method: 'status.get', id: '2' });
  const combined = Buffer.concat([encodeFrame(m1), encodeFrame(m2)]);

  const dec = new FrameDecoder();
  const out = [];
  // 每次仅喂入 3 字节，验证跨帧边界的流式重组
  for (let i = 0; i < combined.length; i += 3) {
    out.push(...dec.push(combined.subarray(i, i + 3)));
  }
  assert.deepEqual(out, [m1, m2]);

  const badHdr = Buffer.alloc(4);
  badHdr.writeUInt32LE(MAX_RPC_FRAME_BYTES + 1, 0);
  assert.throws(() => dec.push(badHdr), RangeError);
});

test('FssentryPipeClient performs JSON-RPC round-trip and auth error handling via runtime.json', async () => {
  const pipeName = `\\\\.\\pipe\\dsh_fssentry_client_test_${process.pid}_${Date.now()}`;
  const token = 'test-session-token-abcdef';
  const mock = await startMockFssentryPipeServer(pipeName, token);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-fssentry-'));
  const runtimeFile = path.join(tmpDir, 'runtime.json');
  fs.writeFileSync(runtimeFile, JSON.stringify({ version: 1, pid: 1234, pipe: pipeName, token }), 'utf8');

  try {
    const client = new FssentryPipeClient({ runtimeFile });
    const status = await client.getStatus();
    assert.equal(status.tracked_files, 1);
    assert.deepEqual(status.monitored_pids, [1024]);

    const reg = await client.registerProcess(process.pid, 'dsh', true);
    assert.equal(reg.registered, true);
    assert.equal(mock.monitoredPids.has(process.pid), true);

    const badClient = new FssentryPipeClient({ pipeName, token: 'wrong' });
    await assert.rejects(
      () => badClient.getStatus(),
      (err) => err instanceof FssentryRpcError && err.code === -32001,
    );
  } finally {
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Cordis apply(ctx, config) auto-registers PID, registers tools, forwards events and cleans up on dispose', async () => {
  const pipeName = `\\\\.\\pipe\\dsh_fssentry_cordis_test_${process.pid}_${Date.now()}`;
  const token = 'cordis-token-999';
  const mock = await startMockFssentryPipeServer(pipeName, token);

  try {
    const listeners = new Map();
    const emitted = [];
    const registeredTools = new Map();
    const provided = new Map();

    const ctx = {
      on(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      emit(ev, payload) {
        emitted.push({ ev, payload });
        for (const fn of listeners.get(ev) || []) fn(payload);
      },
      provide(key) {
        provided.set(key, null);
      },
      set(key, val) {
        provided.set(key, val);
      },
      tools: {
        register(tool) {
          registeredTools.set(tool.name, tool);
          return () => registeredTools.delete(tool.name);
        },
      },
      logger: () => ({ info() {}, warn() {}, debug() {} }),
    };

    // 提前监听事件，apply() 应立即启动（不依赖可能已触发过的 ready 事件！）
    const connectedPromise = new Promise((resolve) => ctx.on('fssentry/connected', resolve));
    const uiReadyPromise = new Promise((resolve) => ctx.on('fssentry/ui-ready', resolve));

    apply(ctx, {
      pipeName,
      token,
      autoRegisterPid: true,
      enableRestoreTool: false,
      subscribeEvents: true,
      autoReconnect: false,
      enableWebUi: true,
      enableStandaloneUi: true,
      uiPort: 0, // 自动分配空闲测试端口
    });

    // 默认不暴露写盘的 fssentry_restore，注册 6 个只读工具 + fssentry_ui_info = 7 个
    assert.equal(registeredTools.size, 7);
    assert.equal(registeredTools.has('fssentry_diff'), true);
    assert.equal(registeredTools.has('fssentry_ui_info'), true);
    assert.equal(registeredTools.has('fssentry_restore'), false);
    assert.ok(provided.get('fssentry'));

    const [connPayload, uiReady] = await Promise.all([connectedPromise, uiReadyPromise]);
    assert.equal(connPayload.pid, process.pid);
    assert.equal(mock.monitoredPids.has(process.pid), true);
    assert.match(uiReady.url, /^http:\/\/127\.0\.0\.1:\d+$/);

    // 验证 fssentry_ui_info 工具返回可达 URL
    const uiInfo = await registeredTools.get('fssentry_ui_info').execute();
    assert.equal(uiInfo.ui_url, uiReady.url);

    // 验证前端页面 + REST API + CSRF 拦截 + SSE 实时事件推送
    const htmlRes = await fetch(`${uiReady.url}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /fssentry/);

    const filesRes = await fetch(`${uiReady.url}/api/files`);
    assert.equal(filesRes.status, 200);
    const filesJson = await filesRes.json();
    assert.equal(filesJson.files.length, 1);

    const noiseRes = await fetch(`${uiReady.url}/api/noise`);
    assert.equal(noiseRes.status, 200);
    const noiseJson = await noiseRes.json();
    assert.equal(noiseJson.candidates[0].id, 'noise_1');

    const csrfRes = await fetch(`${uiReady.url}/api/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ path: 'D:\\Projects\\app\\main.cpp', version: 0 }),
    });
    assert.equal(csrfRes.status, 403);

    // 验证工具执行
    const diffRes = await registeredTools.get('fssentry_diff').execute({
      path: 'D:\\Projects\\app\\main.cpp',
      from: 0,
      to: 'working',
    });
    assert.equal(diffRes.added, 1);

    // 验证实时事件转发（Cordis + SSE）
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${uiReady.url}/api/events`, { signal: sseAbort.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const firstChunk = await reader.read();
    assert.match(Buffer.from(firstChunk.value).toString('utf8'), /sse\.connected/);

    const snapEventPromise = new Promise((resolve) => ctx.on('fssentry/snapshot.created', resolve));
    mock.broadcast('snapshot.created', {
      path: 'D:\\Projects\\app\\main.cpp',
      version: 2,
      file_size: 128,
    });
    const [snapEv, sseSnapChunk] = await Promise.all([snapEventPromise, reader.read()]);
    assert.equal(snapEv.version, 2);
    assert.match(Buffer.from(sseSnapChunk.value).toString('utf8'), /snapshot\.created/);
    sseAbort.abort();

    // 触发 dispose，验证关闭 Web UI、清理工具并调用 process.remove 解除 PID 注册
    for (const fn of listeners.get('dispose') || []) {
      await fn();
    }
    assert.equal(registeredTools.size, 0);
    assert.equal(mock.monitoredPids.has(process.pid), false);
  } finally {
    await mock.close();
  }
});

test('Cordis apply mounts directly onto DSH host webServer at /__fssentry via effect()', async () => {
  const pipeName = `\\\\.\\pipe\\dsh_fssentry_hostweb_test_${process.pid}_${Date.now()}`;
  const token = 'host-web-tok';
  const mock = await startMockFssentryPipeServer(pipeName, token);

  try {
    const webRoutes = [];
    const effectCleanups = [];
    const listeners = new Map();
    const ctx = {
      on(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      emit(ev, payload) {
        for (const fn of listeners.get(ev) || []) fn(payload);
      },
      effect(fn) {
        const clean = fn();
        if (typeof clean === 'function') effectCleanups.push(clean);
      },
      webServer: {
        register(route) {
          webRoutes.push(route);
          return () => {};
        },
      },
      logger: () => ({ info() {}, warn() {}, debug() {} }),
    };

    const api = apply(ctx, {
      pipeName,
      token,
      autoRegisterPid: false,
      subscribeEvents: false,
      enableWebUi: true,
      webBasePath: '/__fssentry',
      enableStandaloneUi: true,
    });

    assert.equal(webRoutes.length, 1);
    assert.equal(webRoutes[0].kind, 'prefix');
    assert.equal(webRoutes[0].path, '/__fssentry');
    assert.equal(api.getUiUrl(), '/__fssentry/');
    assert.equal(effectCleanups.length, 1);

    for (const c of effectCleanups) c();
    for (const fn of listeners.get('dispose') || []) {
      await fn();
    }
  } finally {
    await mock.close();
  }
});

test('DSH browser client bundle (./client) registers left sidebar.panellist + full-width main page + lightweight plugins.bundle.config', () => {
  const clientCode = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/dsh-client.js'),
    'utf8',
  );

  let loadedEntry = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          loadedEntry = entry;
        },
      },
    },
    globalThis: {},
  };
  vm.runInNewContext(clientCode, sandbox);

  assert.ok(loadedEntry);
  assert.equal(loadedEntry.id, 'dsh-plugin-fssentry');

  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef: (v) => ({ current: v }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useEffect: () => {},
  };
  const exported = loadedEntry.factory((id) => {
    if (id === 'react') return fakeReact;
    throw new Error(`Unexpected require: ${id}`);
  });

  assert.deepEqual(Array.from(exported.inject), ['slots']);
  const injectedSlots = [];
  const registeredSlots = [];
  let selectedPanel = null;
  const fakeClientCtx = {
    inject(deps, cb) {
      if (deps.includes('layout')) {
        cb({
          layout: {
            selectPanel(id) {
              selectedPanel = id;
            },
          },
        });
      }
    },
    slots: {
      inject(slotName, fn) {
        injectedSlots.push(slotName);
        fn();
      },
      register(meta, component) {
        registeredSlots.push({ meta, component });
        return () => {};
      },
    },
  };
  exported.apply(fakeClientCtx);

  assert.deepEqual(injectedSlots, ['main', 'sidebar.panellist', 'plugins.bundle.config', 'conversation.view']);
  assert.equal(registeredSlots.length, 4);
  assert.equal(registeredSlots[0].meta.key, 'fssentry');
  assert.equal(registeredSlots[1].meta.id, 'fssentry');
  assert.equal(registeredSlots[1].meta.label(), '文件快照');
  assert.equal(registeredSlots[2].meta.key, 'dsh-plugin-fssentry');
  assert.equal(registeredSlots[3].meta.label(), '文件快照');

  // 校验左侧导航图标为纯 SVG
  const iconEl = registeredSlots[1].component({ size: 16 });
  assert.equal(iconEl.type, 'svg');
  assert.equal(iconEl.props.width, 16);

  const collectNodes = (node, acc = []) => {
    if (node == null || typeof node === 'boolean') return acc;
    if (Array.isArray(node)) {
      for (const child of node) collectNodes(child, acc);
      return acc;
    }
    acc.push(node);
    if (typeof node === 'object' && Array.isArray(node.children)) {
      for (const child of node.children) collectNodes(child, acc);
    }
    return acc;
  };

  // 验证全屏主页面与对话视图渲染 100% 纯原生渐进式 MD3 React 树且无 iframe
  for (const slot of [registeredSlots[0], registeredSlots[3]]) {
    const el = slot.component();
    assert.equal(el.type, 'div');
    assert.equal(el.props.className, 'fss-root');
    const nodes = collectNodes(el);
    assert.equal(nodes.filter((n) => typeof n === 'object' && n.type === 'iframe').length, 0);
    const strings = nodes.filter((n) => typeof n === 'string');
    assert.ok(strings.includes('快照'));
    assert.ok(strings.includes('噪声治理'));
    assert.ok(strings.includes('进程与事件'));
    assert.ok(strings.includes('工作区概览'));
    assert.ok(strings.includes('修改'));
  }

  // 验证插件配置页为轻量摘要卡片，且点击「打开全屏快照控制台 →」能调用 layout.selectPanel('fssentry')
  const cfgEl = registeredSlots[2].component();
  const cfgNodes = collectNodes(cfgEl);
  const openBtn = cfgNodes.find(
    (n) => typeof n === 'object' && n.type === 'button' && n.children?.includes('打开全屏快照控制台 →'),
  );
  assert.ok(openBtn, 'Plugin config card should provide a 1-click button to open the full-screen panel');
  openBtn.props.onClick();
  assert.equal(selectedPanel, 'fssentry');
});

test('startStandaloneWebServer serves DSH-styled CSS (--dsw-alias-*) and handles restore POST cleanly', async () => {
  const pipeName = `\\\\.\\pipe\\dsh_fssentry_web_test_${process.pid}_${Date.now()}`;
  const token = 'web-tok';
  const mock = await startMockFssentryPipeServer(pipeName, token);
  const client = new FssentryPipeClient({ pipeName, token });
  const web = await startStandaloneWebServer(client, { host: '127.0.0.1', port: 0 });

  try {
    const cssRes = await fetch(`${web.url}/styles.css`);
    assert.equal(cssRes.status, 200);
    const cssText = await cssRes.text();
    assert.match(cssText, /--dsw-alias-bg-base/);
    assert.match(cssText, /#4d6bfe/);
    const jsRes = await fetch(`${web.url}/app.js`);
    assert.equal(jsRes.status, 200);

    const restoreRes = await fetch(`${web.url}/api/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: web.url },
      body: JSON.stringify({ path: 'D:\\Projects\\app\\main.cpp', version: 0 }),
    });
    assert.equal(restoreRes.status, 200);
    const body = await restoreRes.json();
    assert.equal(body.restored, true);
    assert.equal(body.created_branch, 'fork_v0_20261231T190000');
  } finally {
    await web.close();
    await mock.close();
  }
});

test('Cordis v4 strict Proxy guard never throws "cannot get property ... without inject"', async () => {
  // 顶层 inject 必须为空数组，避免 Cordis 将对象键当作硬性依赖服务而长期 pending
  assert.deepEqual(inject, []);
  const pipeName = `\\\\.\\pipe\\dsh_fssentry_strict_proxy_${process.pid}_${Date.now()}`;
  const token = 'strict-tok';
  const mock = await startMockFssentryPipeServer(pipeName, token);

  try {
    const services = {
      webServer: {
        routes: [],
        register(route) {
          this.routes.push(route);
          return () => {};
        },
      },
      tools: {
        list: [],
        register(t) {
          this.list.push(t);
          return () => {};
        },
      },
    };
    const listeners = new Map();

    // 模拟真实 Cordis v4 严格 Proxy：未经 ctx.inject() 声明的服务直接访问即抛 Error
    const makeStrictCtx = (allowedSet) => {
      const base = {
        on(ev, fn) {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        emit(ev, payload) {
          for (const fn of listeners.get(ev) || []) fn(payload);
        },
        inject(deps, cb) {
          const allExist = deps.every((d) => Object.prototype.hasOwnProperty.call(services, d));
          if (allExist) {
            cb(makeStrictCtx(new Set([...allowedSet, ...deps])));
          }
        },
        get(key) {
          return Object.prototype.hasOwnProperty.call(services, key) ? services[key] : undefined;
        },
      };
      return new Proxy(base, {
        get(target, prop, receiver) {
          if (prop in target) return Reflect.get(target, prop, receiver);
          if (typeof prop === 'string') {
            if (!allowedSet.has(prop)) {
              throw new Error(`cannot get property "${prop}" without inject`);
            }
            return services[prop];
          }
          return undefined;
        },
      });
    };

    const strictRootCtx = makeStrictCtx(new Set());
    // 必须零异常执行，同时通过 ctx.inject(['web']) 与 ctx.inject(['tools']) 完成挂载
    const api = apply(strictRootCtx, {
      pipeName,
      token,
      autoRegisterPid: false,
      subscribeEvents: false,
      enableWebUi: true,
      webBasePath: '/__fssentry',
      enableStandaloneUi: false,
    });

    assert.equal(services.webServer.routes.length, 1);
    assert.equal(services.tools.list.length, 7);
    assert.equal(api.getUiUrl(), '/__fssentry/');
    assert.equal((listeners.get('tools/execute') || []).length, 1);

    for (const fn of listeners.get('dispose') || []) {
      await fn();
    }
  } finally {
    await mock.close();
  }
});

test('pre-capture parses PowerShell/Bash delete commands and captures synchronously BEFORE next() runs', async () => {
  const { extractPathsFromShellCommand, extractPreCaptureTargets, createPreCaptureMiddleware } = await import('../src/pre-capture.js');

  // 1. PowerShell Remove-Item -Force -LiteralPath (with spaces + quotes)
  const p1 = extractPathsFromShellCommand(
    `Remove-Item -Force -LiteralPath 'D:\\Test Workspace\\demo_proj\\tools'`,
    'D:\\Test Workspace\\demo_proj',
  );
  assert.deepEqual(p1, ['D:\\Test Workspace\\demo_proj\\tools']);

  // 2. Compound cd + relative Remove-Item + comma-separated paths + redirection
  const p2 = extractPathsFromShellCommand(
    `cd "D:\\work\\proj"; Remove-Item -Recurse -Force a.txt, "sub dir\\b.json"; echo hi > out.log`,
    'D:\\other',
  );
  assert.deepEqual(p2, [
    'D:\\work\\proj\\a.txt',
    'D:\\work\\proj\\sub dir\\b.json',
    'D:\\work\\proj\\out.log',
  ]);

  // 3. .NET File::Delete + Bash rm -rf + drive-root safety guard
  const p3 = extractPathsFromShellCommand(
    `[System.IO.File]::Delete('D:\\safe\\file.bin'); rm -rf ./build D:\\`,
    'D:\\safe',
  );
  assert.deepEqual(p3, ['D:\\safe\\file.bin', 'D:\\safe\\build']);

  // 3b. PowerShell variable + GetFullPath + if { Remove-Item -LiteralPath $resolved } + Unicode filename
  const p3b = extractPathsFromShellCommand(
    `$p = 'C:\\Users\\TestUser\\Documents\\sample\\示例文档.md'; $resolved = [System.IO.Path]::GetFullPath($p); if ($resolved -ne $p) { throw "Path mismatch: $resolved" }; if (Test-Path -LiteralPath $resolved -PathType Leaf) { Remove-Item -LiteralPath $resolved; "Deleted: $resolved" } else { "Not found: $resolved" }`,
    'D:\\workspace',
  );
  assert.deepEqual(p3b, ['C:\\Users\\TestUser\\Documents\\sample\\示例文档.md']);

  // 3c. foreach loop fallback extracting literal absolute paths alongside Remove-Item
  const p3c = extractPathsFromShellCommand(
    `foreach ($f in @('D:\\docs\\a.md', 'D:\\docs\\b.md')) { Remove-Item -Force -LiteralPath $f }`,
    'D:\\docs',
  );
  assert.deepEqual(p3c, ['D:\\docs\\a.md', 'D:\\docs\\b.md']);

  // 4. Direct write/edit/str_replace_editor tool target extraction
  assert.deepEqual(
    extractPreCaptureTargets({
      name: 'write',
      arguments: { file_path: 'src/app.js', content: 'x' },
      agent: { session: { header: { cwd: 'D:\\repo' } } },
    }),
    ['D:\\repo\\src\\app.js'],
  );
  assert.deepEqual(
    extractPreCaptureTargets({
      name: 'str_replace_editor',
      arguments: { command: 'view', path: 'D:\\repo\\a.js' },
    }),
    [],
  );

  // 5. Synchronous ordering guarantee: snapshot.capture MUST finish BEFORE next() runs
  const timeline = [];
  const fakeClient = {
    async captureSnapshot(targetPath) {
      timeline.push(`capture:start:${targetPath}`);
      await new Promise((r) => setTimeout(r, 25));
      timeline.push(`capture:done:${targetPath}`);
      return { captured_count: 1, skipped: 0, truncated: false, captured: [{ path: targetPath, version: 0 }] };
    },
  };
  const mw = createPreCaptureMiddleware(fakeClient, { timeoutMs: 1000 });
  const res = await mw(
    {
      name: 'pwsh',
      arguments: { command: `Remove-Item -Force -LiteralPath 'D:\\Test Workspace\\demo_proj\\tools'` },
      agent: { session: { header: { cwd: 'D:\\Test Workspace\\demo_proj' } } },
    },
    async () => {
      timeline.push('tool:next');
      return { content: [{ type: 'text', text: 'ok' }], isError: false };
    },
  );
  assert.equal(res.isError, false);
  assert.deepEqual(timeline, [
    'capture:start:D:\\Test Workspace\\demo_proj\\tools',
    'capture:done:D:\\Test Workspace\\demo_proj\\tools',
    'tool:next',
  ]);

  // 6. Fail-open guarantee: when fssentryd hangs or throws, next() STILL runs within timeout
  const hangingClient = {
    captureSnapshot() {
      return new Promise(() => {}); // never resolves
    },
  };
  const fastMw = createPreCaptureMiddleware(hangingClient, { timeoutMs: 40 });
  let nextCalled = false;
  await fastMw(
    { name: 'write', arguments: { file_path: 'D:\\repo\\x.txt' } },
    async () => {
      nextCalled = true;
      return { content: [], isError: false };
    },
  );
  assert.equal(nextCalled, true);
});
