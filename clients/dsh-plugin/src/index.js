/**
 * @file index.js
 * @description DeepSeek Harness (Cordis v4) 插件入口 — 严格遵守 Cordis inject/get 协议，
 *              自动上报 DSH PID 进程树、挂载可视化 Web UI、右侧栏面板与 Agent 工具
 */

import { FssentryPipeClient, FssentryRpcError, resolveRuntimeFilePath } from './pipe-client.js';
import { createFssentryTools } from './tools.js';
import { createFssentryWebHandler, startStandaloneWebServer } from './web-server.js';

export {
  FssentryPipeClient,
  FssentryRpcError,
  resolveRuntimeFilePath,
  createFssentryTools,
  createFssentryWebHandler,
  startStandaloneWebServer,
};
export { encodeFrame, FrameDecoder, MAX_RPC_FRAME_BYTES } from './framing.js';

export const name = 'dsh-plugin-fssentry';

// 声明全部可选依赖，避免 Cordis v4 Proxy 抛出 "cannot get property ... without inject"
export const inject = {
  optional: ['web', 'dshLoader', 'tools', 'slots', 'sidebarRightTabs'],
};

export const defaultConfig = {
  enabled: true,
  autoRegisterPid: true,
  processLabel: 'dsh',
  includeChildren: true,
  enableRestoreTool: false,
  subscribeEvents: true,
  autoReconnect: true,
  reconnectDelayMs: 3000,
  enableWebUi: true,
  webBasePath: '/plugins/fssentry',
  enableStandaloneUi: true,
  uiHost: '127.0.0.1',
  uiPort: 47291,
  runtimeFile: '',
  pipeName: '',
  token: '',
  timeoutMs: 10000,
};

/**
 * 安全读取 Cordis 上下文服务，严格兼容未声明 inject 时抛异常的 Cordis v4 Proxy
 * @param {any} ctx
 * @param {string} key
 */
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

/**
 * 安全获取日志器（兼容 Cordis 严格属性守卫）
 * @param {any} ctx
 */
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

/**
 * 安全订阅一组可选服务：优先使用 Cordis 原生 ctx.inject(deps, cb)，否则退化为安全即时探测
 * @param {any} ctx
 * @param {string[]} deps
 * @param {(targetCtx: any) => void} cb
 */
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
 * Cordis 插件主入口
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
    if (!config.autoRegisterPid) return;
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

  // 1. 构造工具列表
  const tools = createFssentryTools(client, {
    enableRestoreTool: config.enableRestoreTool,
  });
  tools.push({
    name: 'fssentry_ui_info',
    description: 'Return the local Web UI dashboard URL for browsing fssentry snapshots, visual diffs, branches, and noise rules.',
    parameters: { type: 'object', properties: {} },
    async execute() {
      return {
        ui_url: activeUiUrl || null,
        mounted_on_dsh_web: mountedOnHostWeb,
      };
    },
  });

  // 通过 Cordis 安全注入注册 Agent 工具
  let toolsRegistered = false;
  withOptionalServices(ctx, ['tools'], (toolsCtx) => {
    if (toolsRegistered) return;
    const toolsSvc = safeGetService(toolsCtx, 'tools');
    if (!toolsSvc?.register) return;
    toolsRegistered = true;
    for (const tool of tools) {
      const maybeDispose = toolsSvc.register(tool);
      if (typeof maybeDispose === 'function') {
        disposers.push(maybeDispose);
      }
    }
  });

  // 2. 挂载可视化 Web UI 到宿主 DSH web 服务（通过 ctx.inject(['web']) 避免未注入访问报错）
  if (config.enableWebUi) {
    const webBase = config.webBasePath || '/plugins/fssentry';

    const mountOnWeb = (webSvc) => {
      if (mountedOnHostWeb || !webSvc?.register) return;
      const mounted = createFssentryWebHandler(client, { basePath: webBase });
      sseBroadcasters.add(mounted.broadcastSse);
      disposers.push(() => {
        sseBroadcasters.delete(mounted.broadcastSse);
        mounted.closeAllSse();
      });
      const maybeDispose = webSvc.register({
        kind: 'prefix',
        path: webBase,
        handler: mounted.handler,
      });
      if (typeof maybeDispose === 'function') {
        disposers.push(maybeDispose);
      }
      mountedOnHostWeb = true;
      activeUiUrl = `${webBase.replace(/\/+$/, '')}/`;
      logger.info(`已挂载 fssentry 可视化控制台路由: ${activeUiUrl}`);
    };

    withOptionalServices(ctx, ['web'], (webCtx) => {
      mountOnWeb(safeGetService(webCtx, 'web'));
    });

    if (!mountedOnHostWeb) {
      withOptionalServices(ctx, ['dshLoader'], (loaderCtx) => {
        const loader = safeGetService(loaderCtx, 'dshLoader');
        mountOnWeb(loader?.web);
      });
    }

    // 遵循 @deepseek-ai/dsh-client-ui-sidebar-right 两阶段注册协议（安全可选注入）
    let rightSidebarRegistered = false;
    withOptionalServices(ctx, ['sidebarRightTabs', 'slots'], (uiCtx) => {
      if (rightSidebarRegistered) return;
      const rightTabs = safeGetService(uiCtx, 'sidebarRightTabs');
      const slots = safeGetService(uiCtx, 'slots');
      if (!rightTabs?.register || !slots?.register) return;
      rightSidebarRegistered = true;

      const slotUrl = activeUiUrl || `http://${config.uiHost}:${config.uiPort}/`;
      const dTab = rightTabs.register({
        id: 'fssentry',
        kind: 'fssentry',
        priority: 50,
        canOpen: (address) => !address || String(address).startsWith('fssentry:'),
        title: () => '文件快照',
        guide: {
          order: 30,
          title: '文件快照与回滚 (fssentry)',
          description: '查看内核级 ETW 文件版本、行级 Diff、分支切换与自动噪声治理',
          glyph: 'history',
        },
      });
      if (typeof dTab === 'function') disposers.push(dTab);

      const dPane = slots.register(
        { name: 'sidebar.right.pane.tab', key: 'fssentry' },
        {
          id: 'fssentry',
          title: '文件快照',
          icon: 'history',
          weight: 50,
          url: slotUrl,
          embedUrl: `${slotUrl}${slotUrl.includes('?') ? '&' : '?'}embed=1`,
        },
      );
      if (typeof dPane === 'function') disposers.push(dPane);
    });

    // 若宿主仅提供旧版 slots 服务而无 sidebarRightTabs，也做安全降级挂载
    if (!rightSidebarRegistered && !safeGetService(ctx, 'sidebarRightTabs')) {
      withOptionalServices(ctx, ['slots'], (slotCtx) => {
        if (rightSidebarRegistered) return;
        const slots = safeGetService(slotCtx, 'slots');
        if (!slots?.register) return;
        const slotUrl = activeUiUrl || `http://${config.uiHost}:${config.uiPort}/`;
        const dLegacy = slots.register('sidebar:panels', {
          id: 'fssentry',
          title: '文件快照',
          icon: 'history',
          weight: 50,
          url: slotUrl,
          embedUrl: `${slotUrl}${slotUrl.includes('?') ? '&' : '?'}embed=1`,
        });
        if (typeof dLegacy === 'function') disposers.push(dLegacy);
      });
    }
  }

  // 3. 暴露客户端服务供其他 DSH 插件或 Web UI 面板直接消费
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
    // ignore if host doesn't permit dynamic provide
  }

  // 4. 启动独立 127.0.0.1 可视化控制台（当宿主未挂载 ctx.web 时）+ 事件订阅与自动 PID 上报
  const start = async () => {
    if (config.enableWebUi && config.enableStandaloneUi && !mountedOnHostWeb) {
      try {
        standaloneWeb = await startStandaloneWebServer(client, {
          host: config.uiHost,
          port: config.uiPort,
        });
        sseBroadcasters.add(standaloneWeb.broadcastSse);
        activeUiUrl = standaloneWeb.url;
        logger.info(`fssentry 可视化控制台已就绪: ${activeUiUrl}`);
        ctx?.emit?.('fssentry/ui-ready', { url: activeUiUrl, port: standaloneWeb.port });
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

  if (typeof ctx?.on === 'function') {
    ctx.on('ready', () => {
      void start();
    });
    ctx.on('dispose', async () => {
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
          // 守护进程可能已先退出
        }
      }
    });
  } else {
    void start();
  }

  return serviceApi;
}
