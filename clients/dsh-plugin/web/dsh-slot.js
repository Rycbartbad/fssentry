/**
 * @file dsh-slot.js
 * @description DeepSeek Harness 客户端侧边栏/面板 Slot 挂载入口（框架无关 Web Component / iframe 嵌入）
 */

export function createFssentryPanelElement(uiUrl = '/plugins/fssentry/') {
  const container = document.createElement('div');
  container.style.cssText = 'width:100%;height:100%;display:flex;flex-direction:column;background:#0d1117;';

  const iframe = document.createElement('iframe');
  iframe.src = uiUrl;
  iframe.title = 'fssentry Snapshot & Noise Console';
  iframe.style.cssText = 'width:100%;height:100%;border:0;flex:1;';
  container.appendChild(iframe);
  return container;
}

/**
 * 供 DSH 客户端槽位系统（dsh-client-ui-slots）调用的激活函数
 * @param {any} ctx
 * @param {{ uiUrl?: string, slot?: string, weight?: number }} [options]
 */
export function activate(ctx, options = {}) {
  const uiUrl = options.uiUrl || '/plugins/fssentry/';
  const slot = options.slot || 'sidebar:panels';
  const weight = options.weight ?? 50;

  if (ctx?.slots?.register) {
    return ctx.slots.register(slot, {
      id: 'fssentry-panel',
      title: 'fssentry 快照',
      icon: 'history',
      weight,
      url: uiUrl,
      render: () => createFssentryPanelElement(uiUrl),
    });
  }
  return undefined;
}
