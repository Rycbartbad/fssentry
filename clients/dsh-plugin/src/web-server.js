/**
 * @file web-server.js
 * @description 零依赖 HTTP + SSE 路由与本地 Web UI 服务（同时支持挂载到 DSH `ctx.web.register` 与独立 127.0.0.1 服务）
 */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FssentryRpcError } from './pipe-client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '../web');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

function isAllowedOrigin(origin) {
  if (!origin) return true; // 同源或非浏览器请求
  try {
    const u = new URL(origin);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
  } catch {
    return false;
  }
}

function sendJson(res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendFile(res, filePath, contentType) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const body = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function sumTreeBytes(dirPath) {
  let total = 0;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const ent of entries) {
    const full = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      total += sumTreeBytes(full);
    } else if (ent.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // ignore transient file
      }
    }
  }
  return total;
}

function scanStorageUsage(repoPath) {
  const snapsRoot = path.join(repoPath, 'snapshots');
  const files = [];
  const dirMap = new Map();
  let totalBytes = 0;

  const walk = (curDir, relParts) => {
    let entries;
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }
    let hasBase = false;
    let verCount = 0;
    for (const ent of entries) {
      if (ent.isFile()) {
        if (ent.name === 'v0') {
          hasBase = true;
          verCount++;
        } else if (/^v\d+\.delta$/i.test(ent.name)) {
          verCount++;
        }
      }
    }
    if (hasBase && relParts.length >= 2) {
      const bytes = sumTreeBytes(curDir);
      totalBytes += bytes;
      const drive = relParts[0];
      const fullPath = drive.length === 1 ? `${drive}:\\${relParts.slice(1).join('\\')}` : relParts.join('\\');
      const lastSep = fullPath.lastIndexOf('\\');
      const dir = lastSep > 0 ? fullPath.slice(0, lastSep) : fullPath;
      const name = lastSep >= 0 ? fullPath.slice(lastSep + 1) : fullPath;
      files.push({ path: fullPath, name, dir, bytes, versions: verCount });
      const dkey = dir.toLowerCase();
      const prev = dirMap.get(dkey);
      if (prev) {
        prev.bytes += bytes;
        prev.file_count += 1;
      } else {
        dirMap.set(dkey, { dir, bytes, file_count: 1 });
      }
      return;
    }
    for (const ent of entries) {
      if (ent.isDirectory() && ent.name !== '.branches') {
        walk(path.join(curDir, ent.name), relParts.concat(ent.name));
      }
    }
  };

  if (fs.existsSync(snapsRoot)) {
    walk(snapsRoot, []);
  }
  files.sort((a, b) => b.bytes - a.bytes);
  const dirs = Array.from(dirMap.values()).sort((a, b) => b.bytes - a.bytes);
  return {
    repo_path: repoPath,
    total_bytes: totalBytes,
    file_count: files.length,
    dirs: dirs.slice(0, 60),
    files: files.slice(0, 60),
  };
}

function pickFolderDialogWin(initialPath) {
  return new Promise((resolve, reject) => {
    const safeInit = String(initialPath || '').replace(/'/g, "''");
    const script = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$dlg.Description = '选择快照仓库目录'",
      '$dlg.UseDescriptionForTitle = $true',
      '$dlg.ShowNewFolderButton = $true',
      safeInit ? `if (Test-Path -LiteralPath '${safeInit}') { $dlg.SelectedPath = '${safeInit}' }` : '',
      '$form = New-Object System.Windows.Forms.Form',
      '$form.TopMost = $true',
      '$res = $dlg.ShowDialog($form)',
      '$form.Dispose()',
      'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
    ].filter(Boolean).join('; ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { windowsHide: true, timeout: 120000, encoding: 'utf8' },
      (err, stdout) => {
        if (err) {
          reject(new Error('无法打开系统目录选择框'));
          return;
        }
        const chosen = String(stdout || '').trim();
        resolve({ cancelled: !chosen, path: chosen });
      },
    );
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function mapRpcErrorStatus(err) {
  if (err instanceof FssentryRpcError) {
    if (err.code === -32602) return 400;
    if (err.code === -32001) return 401;
    if (err.code === -32004) return 404;
    return 500;
  }
  return 503;
}

/**
 * 创建与底座传输无关的 HTTP + SSE 处理器，既可直接挂到 Node http.Server，也可挂到 DSH `web.register`
 * @param {import('./pipe-client.js').FssentryPipeClient} client
 * @param {{ basePath?: string, onSseSubscribe?: (send: (ev: any) => void) => () => void }} [options]
 */
export function createFssentryWebHandler(client, options = {}) {
  const basePath = (options.basePath || '').replace(/\/+$/, '');
  /** @type {Set<http.ServerResponse>} */
  const sseClients = new Set();

  const broadcastSse = (event) => {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   */
  const handler = async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let pathname = url.pathname;

    if (basePath && pathname === basePath && (method === 'GET' || method === 'HEAD')) {
      res.writeHead(302, { Location: `${basePath}/${url.search}` });
      res.end();
      return;
    }
    if (basePath && pathname.startsWith(basePath)) {
      pathname = pathname.slice(basePath.length) || '/';
    }

    // 对写操作进行 Origin 校验，防止外部网页跨站 CSRF
    if (method !== 'GET' && method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin && !isAllowedOrigin(origin)) {
        sendJson(res, 403, { error: 'Forbidden cross-origin request' });
        return;
      }
    }

    // ── 静态前端资源 ──────────────────────────────────────────
    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      sendFile(res, path.join(WEB_DIR, 'index.html'), 'text/html; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/styles.css') {
      sendFile(res, path.join(WEB_DIR, 'styles.css'), 'text/css; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/app.js') {
      sendFile(res, path.join(WEB_DIR, 'app.js'), 'application/javascript; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/dsh-slot.js') {
      sendFile(res, path.join(WEB_DIR, 'dsh-slot.js'), 'application/javascript; charset=utf-8');
      return;
    }

    // ── 实时 SSE 事件流 ───────────────────────────────────────
    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify({ type: 'sse.connected', timestamp: Date.now() })}\n\n`);
      sseClients.add(res);

      let localUnsub = null;
      if (typeof options.onSseSubscribe === 'function') {
        localUnsub = options.onSseSubscribe((ev) => {
          try {
            res.write(`data: ${JSON.stringify(ev)}\n\n`);
          } catch {
            sseClients.delete(res);
          }
        });
      }

      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(heartbeat);
          sseClients.delete(res);
        }
      }, 20000);

      req.on('close', () => {
        clearInterval(heartbeat);
        sseClients.delete(res);
        if (localUnsub) localUnsub();
      });
      return;
    }

    // ── JSON REST API（桥接至 fssentryd Named Pipe） ─────────
    try {
      if (method === 'GET' && pathname === '/api/status') {
        sendJson(res, 200, await client.getStatus());
        return;
      }
      if (method === 'POST' && pathname === '/api/config/reload') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.reloadConfig(body.config_path || ''));
        return;
      }
      if (method === 'POST' && pathname === '/api/config/repo') {
        const body = await readJsonBody(req);
        sendJson(
          res,
          200,
          await client.setRepoPath(
            String(body.repo_path || ''),
            body.migrate !== false,
            body.delete_old !== false,
          ),
        );
        return;
      }
      if (method === 'POST' && pathname === '/api/config/quota') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.setStorageQuota(body || {}));
        return;
      }
      if (method === 'POST' && pathname === '/api/storage/prune') {
        sendJson(res, 200, await client.pruneStorage());
        return;
      }
      if (method === 'GET' && pathname === '/api/storage/usage') {
        const st = await client.getStatus();
        sendJson(res, 200, scanStorageUsage(String((st && st.repo_path) || '')));
        return;
      }
      if (method === 'POST' && pathname === '/api/repo/open') {
        const st = await client.getStatus();
        const repoPath = String((st && st.repo_path) || '').trim();
        if (!repoPath) {
          sendJson(res, 400, { error: 'Repository path is not configured' });
          return;
        }
        if (!fs.existsSync(repoPath)) {
          fs.mkdirSync(repoPath, { recursive: true });
        }
        const child = spawn('explorer.exe', [repoPath], { detached: true, stdio: 'ignore', windowsHide: false });
        child.unref();
        sendJson(res, 200, { opened: true, path: repoPath });
        return;
      }
      if (method === 'POST' && pathname === '/api/repo/pick') {
        const body = await readJsonBody(req);
        const picked = await pickFolderDialogWin(String(body.initial_path || ''));
        sendJson(res, 200, picked);
        return;
      }
      if (method === 'GET' && pathname === '/api/files') {
        const prefix = url.searchParams.get('prefix') || '';
        sendJson(res, 200, await client.listFiles(prefix));
        return;
      }
      if (method === 'GET' && pathname === '/api/timeline') {
        const limitRaw = url.searchParams.get('limit');
        const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 500;
        sendJson(res, 200, await client.listTimeline(Number.isInteger(limit) && limit > 0 ? limit : 500));
        return;
      }
      if (method === 'GET' && pathname === '/api/versions') {
        const filePath = url.searchParams.get('path') || '';
        const branch = url.searchParams.get('branch') || '';
        if (!filePath) {
          sendJson(res, 400, { error: 'Missing required query param: path' });
          return;
        }
        sendJson(res, 200, await client.listVersions(filePath, branch));
        return;
      }
      if (method === 'GET' && pathname === '/api/show') {
        const filePath = url.searchParams.get('path') || '';
        const verRaw = url.searchParams.get('version');
        const branch = url.searchParams.get('branch') || '';
        const ver = verRaw !== null ? Number.parseInt(verRaw, 10) : Number.NaN;
        if (!filePath || !Number.isInteger(ver) || ver < 0) {
          sendJson(res, 400, { error: 'Invalid path or version' });
          return;
        }
        sendJson(res, 200, await client.showVersion(filePath, ver, branch));
        return;
      }
      if (method === 'GET' && pathname === '/api/diff') {
        const filePath = url.searchParams.get('path') || '';
        const fromRaw = url.searchParams.get('from');
        const toRaw = url.searchParams.get('to') || 'working';
        const ctxRaw = url.searchParams.get('context') || '3';
        const branch = url.searchParams.get('branch') || '';
        const fromVer = fromRaw !== null ? Number.parseInt(fromRaw, 10) : Number.NaN;
        const context = Number.parseInt(ctxRaw, 10);
        if (!filePath || !Number.isInteger(fromVer) || fromVer < 0) {
          sendJson(res, 400, { error: 'Invalid path or from version' });
          return;
        }
        const toVal = toRaw === 'working' ? 'working' : Number.parseInt(toRaw, 10);
        if (toVal !== 'working' && (!Number.isInteger(toVal) || toVal < 0)) {
          sendJson(res, 400, { error: 'Invalid to version' });
          return;
        }
        sendJson(
          res,
          200,
          await client.diffVersion(filePath, fromVer, toVal, Number.isInteger(context) ? context : 3, branch),
        );
        return;
      }
      if (method === 'POST' && pathname === '/api/restore') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.restoreVersion(String(body.path || ''), Number(body.version)));
        return;
      }
      if (method === 'POST' && pathname === '/api/branch/switch') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.switchBranch(String(body.path || ''), String(body.branch || '')));
        return;
      }
      if (method === 'POST' && pathname === '/api/branch/delete') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.deleteBranch(String(body.path || ''), String(body.branch || '')));
        return;
      }
      if (method === 'POST' && pathname === '/api/file/delete') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.deleteTrackedFile(String(body.path || '')));
        return;
      }
      if (method === 'POST' && pathname === '/api/folder/delete') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.deleteTrackedFolder(String(body.path || '')));
        return;
      }
      if (method === 'GET' && pathname === '/api/noise') {
        sendJson(res, 200, await client.listNoise());
        return;
      }
      if (method === 'POST' && pathname === '/api/noise/accept') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.acceptNoise(String(body.id || ''), Boolean(body.purge_snapshots)));
        return;
      }
      if (method === 'POST' && pathname === '/api/noise/dismiss') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.dismissNoise(String(body.id || '')));
        return;
      }
      if (method === 'POST' && pathname === '/api/noise/revert') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.revertNoise(String(body.pattern || '')));
        return;
      }
      if (method === 'GET' && pathname === '/api/blacklist') {
        sendJson(res, 200, await client.listBlacklist());
        return;
      }
      if (method === 'POST' && pathname === '/api/blacklist/add') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.addBlacklist(String(body.pattern || ''), body.purge_snapshots !== false));
        return;
      }
      if (method === 'POST' && pathname === '/api/blacklist/update') {
        const body = await readJsonBody(req);
        const oldPat = String(body.old_pattern || '').trim();
        const newPat = String(body.new_pattern || '').trim();
        if (!oldPat || !newPat) {
          sendJson(res, 400, { error: 'Missing old_pattern or new_pattern' });
          return;
        }
        if (oldPat.toLowerCase() === newPat.toLowerCase()) {
          sendJson(res, 200, { updated: true, pattern: newPat });
          return;
        }
        await client.revertNoise(oldPat);
        try {
          const added = await client.addBlacklist(newPat, Boolean(body.purge_snapshots));
          sendJson(res, 200, { updated: true, old_pattern: oldPat, pattern: newPat, purged_count: added?.purged_count || 0 });
        } catch (addErr) {
          await client.addBlacklist(oldPat, false).catch(() => {});
          throw addErr;
        }
        return;
      }
      if (method === 'GET' && pathname === '/api/processes') {
        sendJson(res, 200, await client.listProcesses());
        return;
      }
      if (method === 'GET' && pathname === '/api/processes/running') {
        sendJson(res, 200, await client.listRunningProcesses());
        return;
      }
      if (method === 'POST' && pathname === '/api/process/add') {
        const body = await readJsonBody(req);
        if (body.name && String(body.name).trim()) {
          sendJson(res, 200, await client.registerProcessByName(String(body.name).trim()));
          return;
        }
        sendJson(
          res,
          200,
          await client.registerProcess(
            Number(body.pid),
            String(body.label || 'ui'),
            body.include_children !== false,
          ),
        );
        return;
      }
      if (method === 'POST' && pathname === '/api/process/remove') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await client.unregisterProcess(Number(body.pid)));
        return;
      }

      sendJson(res, 404, { error: `Unknown endpoint: ${method} ${pathname}` });
    } catch (err) {
      sendJson(res, mapRpcErrorStatus(err), {
        error: err?.message || String(err),
        code: err instanceof FssentryRpcError ? err.code : undefined,
      });
    }
  };

  const closeAllSse = () => {
    for (const res of sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  };

  return { handler, broadcastSse, closeAllSse };
}

/**
 * 启动独立 127.0.0.1 本地可视化面板服务
 * @param {import('./pipe-client.js').FssentryPipeClient} client
 * @param {{ host?: string, port?: number }} [options]
 */
export async function startStandaloneWebServer(client, options = {}) {
  const host = options.host || '127.0.0.1';
  const port = options.port ?? 47291;
  const { handler, broadcastSse, closeAllSse } = createFssentryWebHandler(client);

  const server = http.createServer((req, res) => {
    void handler(req, res);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://${host}:${actualPort}`;

  return {
    server,
    url,
    port: actualPort,
    broadcastSse,
    close() {
      closeAllSse();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
