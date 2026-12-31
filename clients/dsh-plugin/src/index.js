/**
 * @file index.js
 * @description DeepSeek Harness (Cordis) 插件入口 — 自动上报 DSH PID 进程树、注册快照工具与实时事件转发
 */

import { FssentryPipeClient, FssentryRpcError, resolveRuntimeFilePath } from './pipe-client.js';
import { createFssentryTools } from './tools.js';

export { FssentryPipeClient, FssentryRpcError, resolveRuntimeFilePath, createFssentryTools };
export { encodeFrame, FrameDecoder, MAX_RPC_FRAME_BYTES } from './framing.js';

export const name = 'dsh-plugin-fssentry';

export const defaultConfig = {
  enabled: true,
  autoRegisterPid: true,
  processLabel: 'dsh',
  includeChildren: true,
  enableRestoreTool: false,
  subscribeEvents: true,
  autoReconnect: true,
  reconnectDelayMs: 3000,
  runtimeFile: '',
  pipeName: '',
  token: '',
  timeoutMs: 10000,
};

/**
 * Cordis 插件主入口
 * @param {any} ctx     DeepSeek Harness / Cordis Context
 * @param {Partial<typeof defaultConfig>} [rawConfig]
 */
export function apply(ctx, rawConfig = {}) {
  const config = { ...defaultConfig, ...rawConfig };
  if (!config.enabled) return;

  const logger = ctx?.logger?.('fssentry') ?? {
    info: (...a) => console.info('[dsh-plugin-fssentry]', ...a),
    warn: (...a) => console.warn('[dsh-plugin-fssentry]', ...a),
    debug: () => {},
  };

  const client = new FssentryPipeClient({
    runtimeFile: config.runtimeFile,
    pipeName: config.pipeName,
    token: config.token,
    timeoutMs: config.timeoutMs,
  });

  const selfPid = process.pid;
  let registered = false;
  /** @type {{ close: () => void } | null} */
  let subscription = null;
  /** @type {Array<() => void>} */
  const disposers = [];

  const registerSelfProcess = async () => {
    if (!config.autoRegisterPid) return;
    try {
      const res = await client.registerProcess(selfPid, config.processLabel, config.includeChildren);
      registered = true;
      logger.info(
        `已向 fssentryd 注册当前 DSH 进程 PID=${selfPid} (include_children=${config.includeChildren}, monitored=${res?.monitored_count ?? '?'})`,
      );
      ctx?.emit?.('fssentry/connected', { pid: selfPid, ...res });
    } catch (err) {
      logger.warn(`连接 fssentryd 注册 PID 失败（将在重连时重试）: ${err.message}`);
    }
  };

  // 1. 注册 DSH Agent 工具
  const tools = createFssentryTools(client, {
    enableRestoreTool: config.enableRestoreTool,
  });
  if (ctx?.tools?.register) {
    for (const tool of tools) {
      const maybeDispose = ctx.tools.register(tool);
      if (typeof maybeDispose === 'function') {
        disposers.push(maybeDispose);
      }
    }
  }

  // 2. 暴露客户端服务供其他 DSH 插件或 Web UI 面板直接消费
  const serviceApi = {
    client,
    tools,
    registerSelfProcess,
  };
  if (typeof ctx?.provide === 'function' && typeof ctx?.set === 'function') {
    try {
      ctx.provide('fssentry');
      ctx.set('fssentry', serviceApi);
    } catch {
      // 若宿主 Cordis 版本已提前声明服务或不支持动态 provide，则静默降级
    }
  }

  // 3. 启动事件订阅与自动 PID 上报
  const start = () => {
    if (config.subscribeEvents) {
      subscription = client.subscribeEvents(
        (event) => {
          ctx?.emit?.('fssentry/event', event);
          if (event?.type) {
            ctx?.emit?.(`fssentry/${event.type}`, event);
          }
        },
        {
          autoReconnect: config.autoReconnect,
          reconnectDelayMs: config.reconnectDelayMs,
          onConnected: () => {
            // 每次管道重连（含 fssentryd 服务重启）都自动重新注册自身 PID
            void registerSelfProcess();
          },
          onError: (err) => {
            logger.debug?.(`fssentryd 事件流异常: ${err.message}`);
          },
        },
      );
    } else if (config.autoRegisterPid) {
      void registerSelfProcess();
    }
  };

  if (typeof ctx?.on === 'function') {
    ctx.on('ready', start);
    ctx.on('dispose', async () => {
      if (subscription) {
        subscription.close();
        subscription = null;
      }
      for (const dispose of disposers) {
        try {
          dispose();
        } catch {
          // ignore
        }
      }
      disposers.length = 0;
      if (registered && config.autoRegisterPid) {
        registered = false;
        try {
          await client.unregisterProcess(selfPid);
        } catch {
          // 守护进程可能已先退出
        }
      }
    });
  } else {
    start();
  }

  return serviceApi;
}
