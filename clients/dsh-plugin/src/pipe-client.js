/**
 * @file pipe-client.js
 * @description 零原生依赖的 Windows Named Pipe JSON-RPC 2.0 客户端，用于连接 fssentryd
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { encodeFrame, FrameDecoder } from './framing.js';

export class FssentryRpcError extends Error {
  /**
   * @param {number} code
   * @param {string} message
   * @param {string} [method]
   */
  constructor(code, message, method = '') {
    super(method ? `[fssentry ${method}] (${code}) ${message}` : `[fssentry] (${code}) ${message}`);
    this.name = 'FssentryRpcError';
    this.code = code;
    this.method = method;
  }
}

/**
 * 解析默认的 runtime.json 路径（%ProgramData%\fssentry\runtime.json）
 * @param {string} [customPath]
 * @returns {string}
 */
export function resolveRuntimeFilePath(customPath = '') {
  if (customPath && customPath.trim().length > 0) {
    return customPath.trim();
  }
  const programData = process.env.ProgramData || 'C:\\ProgramData';
  return path.join(programData, 'fssentry', 'runtime.json');
}

export class FssentryPipeClient {
  /**
   * @param {object} [options]
   * @param {string} [options.runtimeFile] 自定义 runtime.json 路径
   * @param {string} [options.pipeName]    显式覆盖管道名（测试或定制场景）
   * @param {string} [options.token]       显式覆盖会话 Token（测试或定制场景）
   * @param {number} [options.timeoutMs]   单次 RPC 超时毫秒数（默认 10000）
   */
  constructor(options = {}) {
    this.runtimeFile = options.runtimeFile || '';
    this.overridePipeName = options.pipeName || '';
    this.overrideToken = options.token || '';
    this.timeoutMs = options.timeoutMs ?? 10000;
    this._reqSeq = 1;
  }

  /**
   * 读取 fssentryd 运行期发现文件（每次调用实时读取，天然兼容守护进程重启后的新 Token）
   * @returns {{ version?: number, pid?: number, pipe: string, token: string }}
   */
  loadRuntimeInfo() {
    if (this.overridePipeName) {
      return { pipe: this.overridePipeName, token: this.overrideToken };
    }
    const filePath = resolveRuntimeFilePath(this.runtimeFile);
    if (!fs.existsSync(filePath)) {
      throw new Error(`未找到 fssentryd 运行期文件 ${filePath}，请确认 fssentryd 服务已启动`);
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.pipe || typeof parsed.pipe !== 'string') {
      throw new Error(`runtime.json 缺少有效的 pipe 字段: ${filePath}`);
    }
    return {
      version: parsed.version,
      pid: parsed.pid,
      pipe: parsed.pipe,
      token: this.overrideToken || parsed.token || '',
    };
  }

  /**
   * 发送单次 JSON-RPC 2.0 请求并返回 result 对象
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   * @returns {Promise<any>}
   */
  async call(method, params = {}) {
    const rt = this.loadRuntimeInfo();
    const id = String(this._reqSeq++);
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id,
      token: rt.token,
      method,
      params,
    });
    const frame = encodeFrame(payload);

    return new Promise((resolve, reject) => {
      const socket = net.createConnection(rt.pipe);
      const decoder = new FrameDecoder();
      let settled = false;

      const finish = (err, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        if (err) reject(err);
        else resolve(value);
      };

      const timer = setTimeout(() => {
        finish(new Error(`调用 fssentryd 方法 ${method} 超时 (${this.timeoutMs}ms)`));
      }, this.timeoutMs);

      socket.on('error', (err) => {
        finish(new Error(`连接 fssentryd 管道 ${rt.pipe} 失败: ${err.message}`));
      });

      socket.on('connect', () => {
        socket.write(frame);
      });

      socket.on('data', (chunk) => {
        try {
          const messages = decoder.push(chunk);
          if (messages.length === 0) return;
          const resp = JSON.parse(messages[0]);
          if (resp.error) {
            finish(new FssentryRpcError(resp.error.code, resp.error.message, method));
          } else {
            finish(null, resp.result);
          }
        } catch (err) {
          finish(err);
        }
      });

      socket.on('end', () => {
        if (!settled) {
          finish(new Error(`调用 fssentryd 方法 ${method} 时管道提前关闭`));
        }
      });
    });
  }

  /**
   * 订阅 fssentryd 实时事件流（支持断线自动重连）
   * @param {(event: { type: string, [key: string]: any }) => void} onEvent
   * @param {object} [options]
   * @param {boolean} [options.autoReconnect=true]
   * @param {number} [options.reconnectDelayMs=3000]
   * @param {(err: Error) => void} [options.onError]
   * @param {() => void} [options.onConnected]
   * @returns {{ close: () => void }}
   */
  subscribeEvents(onEvent, options = {}) {
    const autoReconnect = options.autoReconnect ?? true;
    const reconnectDelayMs = options.reconnectDelayMs ?? 3000;
    let closed = false;
    /** @type {net.Socket | null} */
    let activeSocket = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let reconnectTimer = null;

    const scheduleReconnect = () => {
      if (closed || !autoReconnect) return;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectOnce();
      }, reconnectDelayMs);
    };

    const connectOnce = () => {
      if (closed) return;
      let rt;
      try {
        rt = this.loadRuntimeInfo();
      } catch (err) {
        options.onError?.(err);
        scheduleReconnect();
        return;
      }

      const socket = net.createConnection(rt.pipe);
      activeSocket = socket;
      const decoder = new FrameDecoder();
      let handshakeDone = false;

      socket.on('connect', () => {
        if (closed) {
          socket.destroy();
          return;
        }
        const subReq = JSON.stringify({
          jsonrpc: '2.0',
          id: String(this._reqSeq++),
          token: rt.token,
          method: 'events.subscribe',
          params: {},
        });
        socket.write(encodeFrame(subReq));
      });

      socket.on('data', (chunk) => {
        try {
          const messages = decoder.push(chunk);
          for (const raw of messages) {
            const msg = JSON.parse(raw);
            if (!handshakeDone) {
              handshakeDone = true;
              if (msg.error) {
                options.onError?.(new FssentryRpcError(msg.error.code, msg.error.message, 'events.subscribe'));
                socket.destroy();
                return;
              }
              options.onConnected?.();
              continue;
            }
            if (msg.method === 'event' && msg.params) {
              onEvent(msg.params);
            }
          }
        } catch (err) {
          options.onError?.(err);
          socket.destroy();
        }
      });

      socket.on('error', (err) => {
        if (!closed) {
          options.onError?.(err);
        }
      });

      socket.on('close', () => {
        if (activeSocket === socket) activeSocket = null;
        scheduleReconnect();
      });
    };

    connectOnce();

    return {
      close() {
        closed = true;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        if (activeSocket) {
          activeSocket.destroy();
          activeSocket = null;
        }
      },
    };
  }

  // ── 完整 v1 RPC 便捷封装 ───────────────────────────────────────

  getStatus() {
    return this.call('status.get', {});
  }

  reloadConfig(configPath = '') {
    return this.call('config.reload', configPath ? { config_path: configPath } : {});
  }

  setRepoPath(repoPath, migrate = true, deleteOld = true) {
    return this.call('config.set_repo_path', {
      repo_path: repoPath,
      migrate,
      delete_old: deleteOld,
    });
  }

  setStorageQuota({ max_versions, rebase_keep, max_repo_mb, max_age_days, max_file_mb, ignore_git_repos } = {}) {
    const params = {};
    if (max_versions !== undefined) params.max_versions = Number(max_versions);
    if (rebase_keep !== undefined) params.rebase_keep = Number(rebase_keep);
    if (max_repo_mb !== undefined) params.max_repo_mb = Number(max_repo_mb);
    if (max_age_days !== undefined) params.max_age_days = Number(max_age_days);
    if (max_file_mb !== undefined) params.max_file_mb = Number(max_file_mb);
    if (ignore_git_repos !== undefined) params.ignore_git_repos = Boolean(ignore_git_repos);
    return this.call('config.set_quota', params);
  }

  pruneStorage() {
    return this.call('storage.prune', {});
  }

  listFiles(prefix = '') {
    return this.call('tree.list', prefix ? { prefix } : {});
  }

  listVersions(filePath, branch = '') {
    const params = { path: filePath };
    if (branch) params.branch = branch;
    return this.call('version.list', params);
  }

  showVersion(filePath, version, branch = '') {
    const params = { path: filePath, version };
    if (branch) params.branch = branch;
    return this.call('version.show', params);
  }

  diffVersion(filePath, from, to = 'working', context = 3, branch = '') {
    const params = { path: filePath, from, to, context };
    if (branch) params.branch = branch;
    return this.call('version.diff', params);
  }

  restoreVersion(filePath, version) {
    return this.call('version.restore', { path: filePath, version });
  }

  switchBranch(filePath, branch) {
    return this.call('branch.switch', { path: filePath, branch });
  }

  deleteBranch(filePath, branch) {
    return this.call('branch.delete', { path: filePath, branch });
  }

  deleteTrackedFile(filePath) {
    return this.call('file.delete', { path: filePath });
  }

  deleteTrackedFolder(dirPath) {
    return this.call('folder.delete', { path: dirPath });
  }

  captureSnapshot(filePath, options = {}) {
    const params = {
      path: filePath,
      recursive: options.recursive !== false,
    };
    if (options.maxFiles) params.max_files = Number(options.maxFiles);
    if (options.maxFileBytes) params.max_file_bytes = Number(options.maxFileBytes);
    return this.call('snapshot.capture', params);
  }

  listTimeline(limit = 500) {
    return this.call('timeline.list', { limit: Number(limit) || 500 });
  }

  listNoise() {
    return this.call('noise.list', {});
  }

  acceptNoise(id, purgeSnapshots = false) {
    return this.call('noise.accept', { id, purge_snapshots: purgeSnapshots });
  }

  dismissNoise(id) {
    return this.call('noise.dismiss', { id });
  }

  revertNoise(pattern) {
    return this.call('noise.revert', { pattern });
  }

  listBlacklist() {
    return this.call('blacklist.list', {});
  }

  addBlacklist(pattern, purgeSnapshots = true) {
    return this.call('blacklist.add', { pattern, purge_snapshots: purgeSnapshots });
  }

  registerProcess(pid, label = 'dsh', includeChildren = true) {
    return this.call('process.add', {
      pid,
      label,
      include_children: includeChildren,
    });
  }

  registerProcessByName(name) {
    return this.call('process.add', { name });
  }

  unregisterProcess(pid) {
    return this.call('process.remove', { pid });
  }

  listProcesses() {
    return this.call('process.list', {});
  }

  listRunningProcesses() {
    return this.call('process.running', {});
  }
}
