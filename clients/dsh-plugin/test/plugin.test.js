import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  apply,
  encodeFrame,
  FrameDecoder,
  FssentryPipeClient,
  FssentryRpcError,
  MAX_RPC_FRAME_BYTES,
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

    apply(ctx, {
      pipeName,
      token,
      autoRegisterPid: true,
      enableRestoreTool: false,
      subscribeEvents: true,
      autoReconnect: false,
    });

    // 默认不暴露写盘的 fssentry_restore，仅注册 6 个只读工具
    assert.equal(registeredTools.size, 6);
    assert.equal(registeredTools.has('fssentry_diff'), true);
    assert.equal(registeredTools.has('fssentry_restore'), false);
    assert.ok(provided.get('fssentry'));

    // 触发 ready，等待自动注册自身 PID 完成
    const connectedPromise = new Promise((resolve) => ctx.on('fssentry/connected', resolve));
    ctx.emit('ready');
    const connPayload = await connectedPromise;
    assert.equal(connPayload.pid, process.pid);
    assert.equal(mock.monitoredPids.has(process.pid), true);

    // 验证工具执行
    const diffRes = await registeredTools.get('fssentry_diff').execute({
      path: 'D:\\Projects\\app\\main.cpp',
      from: 0,
      to: 'working',
    });
    assert.equal(diffRes.added, 1);

    // 验证实时事件转发
    const snapEventPromise = new Promise((resolve) => ctx.on('fssentry/snapshot.created', resolve));
    mock.broadcast('snapshot.created', {
      path: 'D:\\Projects\\app\\main.cpp',
      version: 2,
      file_size: 128,
    });
    const snapEv = await snapEventPromise;
    assert.equal(snapEv.version, 2);

    // 触发 dispose，验证清理工具并调用 process.remove 解除 PID 注册
    for (const fn of listeners.get('dispose') || []) {
      await fn();
    }
    assert.equal(registeredTools.size, 0);
    assert.equal(mock.monitoredPids.has(process.pid), false);
  } finally {
    await mock.close();
  }
});
