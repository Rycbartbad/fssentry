/**
 * @file dsh-slot.js
 * @description DeepSeek Harness 桌面端右侧停靠栏（@deepseek-ai/dsh-client-ui-sidebar-right）挂载模块
 *              实现两阶段注册（ctx.sidebarRightTabs + sidebar.right.pane.tab），并实时同步宿主 --dsw-alias-* 主题令牌
 */

const DSW_SYNC_TOKENS = [
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-sidebar',
  '--dsw-alias-bg-subtle',
  '--dsw-alias-bg-elevated',
  '--dsw-alias-bg-hover',
  '--dsw-alias-bg-selected',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-text-primary',
  '--dsw-alias-text-secondary',
  '--dsw-alias-text-tertiary',
  '--dsw-alias-brand-primary',
  '--dsw-alias-brand-hover',
  '--dsw-alias-brand-soft',
];

function readHostThemeSnapshot() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { theme: 'system', tokens: {} };
  }
  const root = document.documentElement;
  const computed = window.getComputedStyle(root);
  const rawTheme =
    root.getAttribute('data-theme') ||
    root.getAttribute('data-color-scheme') ||
    (root.classList.contains('dark') ? 'dark' : '') ||
    (computed.colorScheme === 'dark' ? 'dark' : computed.colorScheme === 'light' ? 'light' : 'system');

  const tokens = {};
  for (const key of DSW_SYNC_TOKENS) {
    const val = computed.getPropertyValue(key).trim();
    if (val) tokens[key] = val;
  }
  return { theme: rawTheme || 'system', tokens };
}

function buildEmbedUrl(baseUrl, theme) {
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}embed=1&theme=${encodeURIComponent(theme || 'system')}`;
}

/**
 * 创建与 DSH 桌面端主题实时同步的嵌入式面板 DOM 节点
 * @param {string} [uiUrl='/plugins/fssentry/']
 */
export function createFssentryPanelElement(uiUrl = '/plugins/fssentry/') {
  const container = document.createElement('div');
  container.style.cssText =
    'width:100%;height:100%;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base, transparent);';

  const initial = readHostThemeSnapshot();
  const iframe = document.createElement('iframe');
  iframe.src = buildEmbedUrl(uiUrl, initial.theme);
  iframe.title = 'fssentry 文件快照控制台';
  iframe.style.cssText = 'width:100%;height:100%;border:0;flex:1;background:transparent;';

  const syncTheme = () => {
    try {
      const snap = readHostThemeSnapshot();
      iframe.contentWindow?.postMessage({ type: 'dsh:theme-sync', ...snap }, '*');
    } catch {
      // ignore cross-origin postMessage restrictions
    }
  };

  iframe.addEventListener('load', syncTheme);

  let observer = null;
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-color-scheme', 'class', 'style'],
    });
  }

  container.appendChild(iframe);
  container.dispose = () => {
    observer?.disconnect();
  };
  return container;
}

function safeGet(ctx, key) {
  if (!ctx) return undefined;
  if (typeof ctx.get === 'function') {
    try {
      const v = ctx.get(key);
      if (v !== undefined) return v;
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

export const inject = {
  optional: ['sidebarRightTabs', 'slots'],
};

/**
 * 供 DSH 桌面端客户端上下文调用的两阶段面板激活函数
 * @param {any} ctx
 * @param {{ uiUrl?: string, priority?: number }} [options]
 */
export function activate(ctx, options = {}) {
  const uiUrl = options.uiUrl || '/plugins/fssentry/';
  const priority = options.priority ?? 50;
  const disposers = [];

  const registerOn = (targetCtx) => {
    const rightTabs = safeGet(targetCtx, 'sidebarRightTabs');
    const slots = safeGet(targetCtx, 'slots');

    // Phase 1: 注册右侧栏 Tab 元数据（显示在 DSH 桌面端右侧栏引导页与标签头）
    if (rightTabs?.register) {
      const d1 = rightTabs.register({
        id: 'fssentry',
        kind: 'fssentry',
        priority,
        canOpen: (address) => !address || String(address).startsWith('fssentry:'),
        title: () => '文件快照',
        guide: {
          order: 30,
          title: '文件快照与回滚 (fssentry)',
          description: '查看内核级 ETW 文件版本、行级 Diff、分支切换与自动噪声治理',
          glyph: 'history',
        },
      });
      if (typeof d1 === 'function') disposers.push(d1);
    }

    // Phase 2: 注册右侧栏 Keyed Slot 内容体（sidebar.right.pane.tab -> key: 'fssentry'）
    if (slots?.register) {
      const panelRenderer = () => createFssentryPanelElement(uiUrl);
      try {
        const d2 = slots.register(
          { name: 'sidebar.right.pane.tab', key: 'fssentry' },
          panelRenderer,
        );
        if (typeof d2 === 'function') disposers.push(d2);
      } catch {
        const dFallback = slots.register('sidebar:panels', {
          id: 'fssentry',
          title: '文件快照',
          icon: 'history',
          weight: priority,
          url: uiUrl,
          render: panelRenderer,
        });
        if (typeof dFallback === 'function') disposers.push(dFallback);
      }
    }
  };

  if (typeof ctx?.inject === 'function') {
    ctx.inject(['sidebarRightTabs', 'slots'], registerOn);
  } else {
    registerOn(ctx);
  }

  return () => {
    for (const d of disposers) {
      try {
        d();
      } catch {
        // ignore
      }
    }
  };
}
