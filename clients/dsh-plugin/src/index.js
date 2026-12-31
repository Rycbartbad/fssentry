/**
 * @file index.js
 * @description DeepSeek Harness (Cordis) 插件入口 — 自动上报 DSH PID 进程树、注册工具、事件转发与可视化 Web UI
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
  /** @type {Awaited<ReturnType<typeof startStandaloneWebServer>> | null} */
  let standaloneWeb = null;
  /** @type {((ev: any) => void) | null} */
  let sseBroadcaster = null;
  /** @type {(() => void) | null} */
  let closeMountedSse = null;
  let activeUiUrl = '';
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
      ctx?.emit?.('fssentry/connected', { pid: selfPid, uiUrl: activeUiUrl, ...res });
    } catch (err) {
      logger.warn(`连接 fssentryd 注册 PID 失败（将在重连时重试）: ${err.message}`);
    }
  };

  // 1. 挂载可视化 Web UI（优先挂载至 DSH 内置 web 路由；否则/同时按配置启动 127.0.0.1 独立控制台）
  let mountedOnHostWeb = false;
  if (config.enableWebUi) {
    const webBase = config.webBasePath || '/plugins/fssentry';
    const hostWeb = ctx?.web?.register ? ctx.web : ctx?.dshLoader?.web?.register ? ctx.dshLoader.web : null;
    if (hostWeb) {
      const mounted = createFssentryWebHandler(client, { basePath: webBase });
      sseBroadcaster = mounted.broadcastSse;
      closeMountedSse = mounted.closeAllSse;
      const maybeDispose = hostWeb.register({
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
    }

    // 遵循 @deepseek-ai/dsh-client-ui-sidebar-right 两阶段注册协议（兼容桌面端右侧停靠栏与旧版槽位）
    const slotUrl = activeUiUrl || `http://${config.uiHost}:${config.uiPort}/`;
    if (ctx?.sidebarRightTabs?.register) {
      const dTab = ctx.sidebarRightTabs.register({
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
    }

    if (ctx?.slots?.register) {
      const panelEntry = {
        id: 'fssentry',
        title: '文件快照',
        icon: 'history',
        weight: 50,
        url: slotUrl,
        embedUrl: `${slotUrl}${slotUrl.includes('?') ? '&' : '?'}embed=1`,
      };
      if (ctx?.sidebarRightTabs?.register) {
        const dPane = ctx.slots.register(
          { name: 'sidebar.right.pane.tab', key: 'fssentry' },
          panelEntry,
        );
        if (typeof dPane === 'function') disposers.push(dPane);
      } else {
        const dLegacy = ctx.slots.register('sidebar:panels', panelEntry);
        if (typeof dLegacy === 'function') disposers.push(dLegacy);
      }
    }
  }

  // 2. 注册 DSH Agent 工具（附加 UI 地址查询工具）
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

  if (ctx?.tools?.register) {
    for (const tool of tools) {
      const maybeDispose = ctx.tools.register(tool);
      if (typeof maybeDispose === 'function') {
        disposers.push(maybeDispose);
      }
    }
  }

  // 3. 暴露客户端服务供其他 DSH 插件或 Web UI 面板直接消费
  const serviceApi = {
    client,
    tools,
    registerSelfProcess,
    getUiUrl: () => activeUiUrl,
  };
  if (typeof ctx?.provide === 'function' && typeof ctx?.set === 'function') {
    try {
      ctx.provide('fssentry');
      ctx.set('fssentry', serviceApi);
    } catch {
      // 若宿主 Cordis 版本已提前声明服务或不支持动态 provide，则静默降级
    }
  }

  // 4. 启动独立 Web UI（若未挂载到宿主或显式开启）+ 事件订阅与自动 PID 上报
  const start = async () => {
    if (config.enableWebUi && config.enableStandaloneUi && !mountedOnHostWeb) {
      try {
        standaloneWeb = await startStandaloneWebServer(client, {
          host: config.uiHost,
          port: config.uiPort,
        });
        sseBroadcaster = standaloneWeb.broadcastSse;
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
          if (sseBroadcaster) sseBroadcaster(event);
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
      if (closeMountedSse) {
        closeMountedSse();
        closeMountedSse = null;
      }
      if (standaloneWeb) {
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
