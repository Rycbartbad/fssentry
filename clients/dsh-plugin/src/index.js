/**
 * @file index.js
 * @description DeepSeek Harness (Cordis v4) 宿主侧插件入口 — 挂载 /__fssentry 可视化控制台路由至 DSH webServer，
 *              立即上报 DSH 进程树给 fssentryd，并注册 Agent 快照查询/Diff 工具
 */

import { FssentryPipeClient, FssentryRpcError, resolveRuntimeFilePath } from './pipe-client.js';
import {
  createPreCaptureMiddleware,
  extractPathsFromShellCommand,
  extractPreCaptureTargets,
  resolveExecutionCwd,
} from './pre-capture.js';
import { createFssentryTools } from './tools.js';
import { createFssentryWebHandler, startStandaloneWebServer } from './web-server.js';

export {
  FssentryPipeClient,
  FssentryRpcError,
  resolveRuntimeFilePath,
  createPreCaptureMiddleware,
  extractPathsFromShellCommand,
  extractPreCaptureTargets,
  resolveExecutionCwd,
  createFssentryTools,
  createFssentryWebHandler,
  startStandaloneWebServer,
};
export { encodeFrame, FrameDecoder, MAX_RPC_FRAME_BYTES } from './framing.js';

export const name = 'dsh-plugin-fssentry';

// 顶层无硬性依赖（空数组保证立即激活，不进入 pending）；可选服务全部通过 ctx.inject([...], cb) 按需挂接
export const inject = [];

export const defaultConfig = {
  enabled: true,
  autoRegisterPid: true,
  processLabel: 'dsh',
  includeChildren: true,
  enableRestoreTool: false,
  enablePreCapture: true,
  preCaptureTimeoutMs: 3000,
  preCaptureMaxFiles: 200,
  preCaptureMaxFileBytes: 200 * 1024 * 1024,
  subscribeEvents: true,
  autoReconnect: true,
  reconnectDelayMs: 3000,
  enableWebUi: true,
  webBasePath: '/__fssentry',
  enableStandaloneUi: true,
  uiHost: '127.0.0.1',
  uiPort: 47291,
  runtimeFile: '',
  pipeName: '',
  token: '',
  timeoutMs: 10000,
};

function safeGetService(ctx, key) {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') {
    try {
      const svc = ctx.get(key);
      if (svc !== undefined) return svc;
    } catch {
      // fall through
    }
  }
  try {
    return ctx[key];
  } catch {
    return undefined;
  }
}

function safeGetLogger(ctx) {
  try {
    if (typeof ctx?.logger === 'function') {
      const l = ctx.logger('fssentry');
      if (l) return l;
    }
  } catch {
    // fallback to console
  }
  return {
    info: (...a) => console.info('[dsh-plugin-fssentry]', ...a),
    warn: (...a) => console.warn('[dsh-plugin-fssentry]', ...a),
    debug: () => {},
  };
}

function withOptionalServices(ctx, deps, cb) {
  try {
    if (typeof ctx?.inject === 'function') {
      ctx.inject(deps, (scopedCtx) => {
        cb(scopedCtx);
      });
      return;
    }
  } catch {
    // fall back to direct probe
  }
  const allPresent = deps.every((d) => safeGetService(ctx, d) !== undefined);
  if (allPresent) {
    cb(ctx);
  }
}

/**
 * Cordis 宿主侧插件主入口
 * @param {any} ctx     DeepSeek Harness / Cordis Context
 * @param {Partial<typeof defaultConfig>} [rawConfig]
 */
export function apply(ctx, rawConfig = {}) {
  const config = { ...defaultConfig, ...rawConfig };
  if (!config.enabled) return;

  const logger = safeGetLogger(ctx);

  const client = new FssentryPipeClient({
    runtimeFile: config.runtimeFile,
    pipeName: config.pipeName,
    token: config.token,
    timeoutMs: config.timeoutMs,
  });

  const selfPid = process.pid;
  let registered = false;
  let disposed = false;
  /** @type {{ close: () => void } | null} */
  let subscription = null;
  /** @type {Awaited<ReturnType<typeof startStandaloneWebServer>> | null} */
  let standaloneWeb = null;
  /** @type {Set<(ev: any) => void>} */
  const sseBroadcasters = new Set();
  /** @type {Array<() => void>} */
  const disposers = [];
  let mountedOnHostWeb = false;
  let activeUiUrl = '';

  const broadcastAllSse = (event) => {
    for (const fn of sseBroadcasters) {
      try {
        fn(event);
      } catch {
        // ignore
      }
    }
  };

  const registerSelfProcess = async () => {
    if (!config.autoRegisterPid || disposed) return;
    try {
      const res = await client.registerProcess(selfPid, config.processLabel, config.includeChildren);
      registered = true;
      logger.info(
        `已向 fssentryd 注册当前 DSH 进程 PID=${selfPid} (include_children=${config.includeChildren}, monitored=${res?.monitored_count ?? '?'})`,
      );
      ctx?.emit?.('fssentry/connected', { pid: selfPid, uiUrl: activeUiUrl, ...res });
    } catch (err) {
      logger.warn(`连接 fssentryd 注册 PID 失败（将在重连时重试）: ${err.message}`);
    }
  };

  // 1. 构造并注册 Agent 工具
  const tools = createFssentryTools(client, {
    enableRestoreTool: config.enableRestoreTool,
  });
  tools.push({
    name: 'fssentry_ui_info',
    description: 'Return the local Web UI dashboard URL for browsing fssentry snapshots, visual diffs, branches, and noise rules.',
    parameters: { type: 'object', properties: {} },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute() {
      return {
        ui_url: activeUiUrl || null,
        mounted_on_dsh_web: mountedOnHostWeb,
      };
    },
  });

  let toolsRegistered = false;
  withOptionalServices(ctx, ['tools'], (toolsCtx) => {
    if (toolsRegistered) return;
    toolsRegistered = true;

    // 1) 优先挂载 DeepSeek Harness `tools/execute` 同步预拍中间件：绝不因工具注册异常而被阻断
    if (config.enablePreCapture && typeof toolsCtx?.on === 'function') {
      try {
        const preCaptureMw = createPreCaptureMiddleware(client, {
          timeoutMs: config.preCaptureTimeoutMs,
          maxFiles: config.preCaptureMaxFiles,
          maxFileBytes: config.preCaptureMaxFileBytes,
          logger,
        });
        const offPreCapture = toolsCtx.on('tools/execute', preCaptureMw);
        if (typeof offPreCapture === 'function') {
          disposers.push(offPreCapture);
        }
        logger.info('已启用 tools/execute 同步预拍中间件（删/改前自动备份存量文件）');
      } catch (err) {
        logger.warn(`挂载 tools/execute 同步预拍中间件失败: ${err.message}`);
      }
    }

    // 2) 逐个安全注册 LLM 工具（含 DSH 要求的 output { schema, render } 声明）
    const toolsSvc = safeGetService(toolsCtx, 'tools');
    if (!toolsSvc?.register) return;
    for (const tool of tools) {
      try {
        const maybeDispose = toolsSvc.register(tool);
        if (typeof maybeDispose === 'function') {
          disposers.push(maybeDispose);
        }
      } catch (err) {
        logger.warn(`注册工具 ${tool.name} 失败（已跳过）: ${err.message}`);
      }
    }
  });

  // 2. 挂载可视化 Web UI 路由至 DSH 宿主 webServer（真实服务名为 webServer，兼容 web / dshLoader.web）
  if (config.enableWebUi) {
    const webBase = config.webBasePath || '/__fssentry';

    const mountOnWebServer = (targetCtx, webSvc) => {
      if (mountedOnHostWeb || !webSvc?.register) return;
      const mounted = createFssentryWebHandler(client, { basePath: webBase });
      sseBroadcasters.add(mounted.broadcastSse);

      const route = {
        kind: 'prefix',
        path: webBase,
        handler: mounted.handler,
      };

      let offRoute = null;
      let usedEffect = false;
      try {
        if (typeof targetCtx?.effect === 'function') {
          targetCtx.effect(() => {
            offRoute = webSvc.register(route);
            return () => {
              sseBroadcasters.delete(mounted.broadcastSse);
              mounted.closeAllSse();
              if (typeof offRoute === 'function') offRoute();
            };
          }, 'fssentry: web ui & api routes');
          usedEffect = true;
        }
      } catch {
        usedEffect = false;
      }
      if (!usedEffect) {
        offRoute = webSvc.register(route);
        disposers.push(() => {
          sseBroadcasters.delete(mounted.broadcastSse);
          mounted.closeAllSse();
          if (typeof offRoute === 'function') offRoute();
        });
      }

      mountedOnHostWeb = true;
      activeUiUrl = `${webBase.replace(/\/+$/, '')}/`;
      logger.info(`已挂载 fssentry 可视化控制台路由到 DSH webServer: ${activeUiUrl}`);
    };

    withOptionalServices(ctx, ['webServer'], (wsCtx) => {
      mountOnWebServer(wsCtx, safeGetService(wsCtx, 'webServer'));
    });

    if (!mountedOnHostWeb) {
      withOptionalServices(ctx, ['web'], (webCtx) => {
        mountOnWebServer(webCtx, safeGetService(webCtx, 'web'));
      });
    }

    if (!mountedOnHostWeb) {
      withOptionalServices(ctx, ['dshLoader'], (loaderCtx) => {
        const loader = safeGetService(loaderCtx, 'dshLoader');
        mountOnWebServer(loaderCtx, loader?.web);
      });
    }
  }

  // 3. 暴露客户端服务供其他 DSH 插件直接消费
  const serviceApi = {
    client,
    tools,
    registerSelfProcess,
    getUiUrl: () => activeUiUrl,
  };
  try {
    if (typeof ctx?.provide === 'function' && typeof ctx?.set === 'function') {
      ctx.provide('fssentry');
      ctx.set('fssentry', serviceApi);
    }
  } catch {
    // ignore
  }

  // 4. 立即启动（不等待已触发过的 ready 事件！），同时在 dispose 时完整回收资源
  let started = false;
  const start = async () => {
    if (started || disposed) return;
    started = true;

    if (config.enableWebUi && config.enableStandaloneUi && !mountedOnHostWeb) {
      try {
        standaloneWeb = await startStandaloneWebServer(client, {
          host: config.uiHost,
          port: config.uiPort,
        });
        if (disposed) {
          await standaloneWeb.close();
          standaloneWeb = null;
          return;
        }
        sseBroadcasters.add(standaloneWeb.broadcastSse);
        if (!activeUiUrl) activeUiUrl = standaloneWeb.url;
        logger.info(`fssentry 独立可视化控制台已就绪: ${standaloneWeb.url}`);
        ctx?.emit?.('fssentry/ui-ready', { url: standaloneWeb.url, port: standaloneWeb.port });
      } catch (err) {
        logger.warn(`启动本地可视化控制台失败（端口 ${config.uiPort} 可能被占用）: ${err.message}`);
      }
    }

    if (config.subscribeEvents) {
      subscription = client.subscribeEvents(
        (event) => {
          broadcastAllSse(event);
          ctx?.emit?.('fssentry/event', event);
          if (event?.type) {
            ctx?.emit?.(`fssentry/${event.type}`, event);
          }
        },
        {
          autoReconnect: config.autoReconnect,
          reconnectDelayMs: config.reconnectDelayMs,
          onConnected: () => {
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

  const cleanup = async () => {
    if (disposed) return;
    disposed = true;
    if (subscription) {
      subscription.close();
      subscription = null;
    }
    if (standaloneWeb) {
      sseBroadcasters.delete(standaloneWeb.broadcastSse);
      await standaloneWeb.close();
      standaloneWeb = null;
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
        // ignore
      }
    }
  };

  // 注册销毁钩子，并立即启动（无论插件是在冷启动还是热启用时加载都能立刻生效）
  try {
    if (typeof ctx?.on === 'function') {
      ctx.on('dispose', cleanup);
    }
  } catch {
    // ignore
  }
  void start();

  return serviceApi;
}
