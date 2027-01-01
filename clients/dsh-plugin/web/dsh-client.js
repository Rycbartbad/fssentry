/**
 * @file dsh-client.js
 * @description DeepSeek Harness 桌面端原生 React UI 插件 — 极简克制的 Material Design 3 (MD3) 控制台
 *              - 零气泡套气泡：去除嵌套胶囊与多层卡片边框，采用单层 MD3 Tonal Surface 与克制排版
 *              - 渐进式披露（不平铺轰炸）：默认展示清爽工作区概览与默认折叠的项目目录（自动隐藏系统/缓存噪声），点击文件后再聚焦进入 Diff 与版本抽屉
 *              - 噪声治理与实时事件：单行紧凑列表，点击行按需展开五维评分明细
 */
window.__ModuleLoader__.load({
  id: "dsh-plugin-fssentry",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");
    var h = React.createElement;

    var PANEL_ID = "fssentry";
    var STYLE_ID = "fssentry-dsh-ui-style";
    var MD3_CSS = [
      ".fss-root{",
      "  --md-seed:#3b5bdb;",
      "  --md-primary:#3b5bdb;",
      "  --md-on-primary:#ffffff;",
      "  --md-surface:var(--dsw-alias-bg-base,var(--bg-base,#ffffff));",
      "  --md-on-surface:var(--dsw-alias-text-primary,var(--dsw-alias-label-primary,#1b1c20));",
      "  --md-on-surface-variant:var(--dsw-alias-text-secondary,var(--dsw-alias-label-secondary,#5f6368));",
      "  --md-surface-low:color-mix(in srgb,var(--md-seed) 2.5%,var(--md-surface));",
      "  --md-surface-container:color-mix(in srgb,var(--md-seed) 5.5%,var(--md-surface));",
      "  --md-surface-high:color-mix(in srgb,var(--md-seed) 9%,var(--md-surface));",
      "  --md-secondary-container:color-mix(in srgb,var(--md-seed) 11%,var(--md-surface));",
      "  --md-on-secondary-container:#2d46b9;",
      "  --md-hairline:color-mix(in srgb,currentColor 10%,transparent);",
      "  --md-outline:color-mix(in srgb,currentColor 20%,transparent);",
      "  --md-green:#137333;--md-green-bg:rgba(19,115,51,0.09);",
      "  --md-red:#c5221f;--md-red-bg:rgba(197,34,31,0.09);",
      "  --md-amber:#b06000;--md-amber-bg:rgba(176,96,0,0.10);",
      "  --md-ease:cubic-bezier(0.2,0,0,1);",
      "  display:flex;flex-direction:column;flex:1 1 auto;width:100%;height:100%;min-height:0;min-width:0;",
      "  color:var(--md-on-surface);background:var(--md-surface);",
      "  font-family:'Roboto','Segoe UI','PingFang SC','Microsoft YaHei',system-ui,-apple-system,sans-serif;",
      "  font-size:13px;box-sizing:border-box;",
      "}",
      "[data-theme='dark'] .fss-root,.dark .fss-root,[data-color-scheme='dark'] .fss-root{",
      "  --md-seed:#8ea7ff;--md-primary:#9fb5ff;--md-on-primary:#102057;--md-on-secondary-container:#c7d4ff;",
      "  --md-green:#81c995;--md-green-bg:rgba(129,201,149,0.12);",
      "  --md-red:#f28b82;--md-red-bg:rgba(242,139,130,0.12);",
      "  --md-amber:#fdd663;--md-amber-bg:rgba(253,214,99,0.12);",
      "}",
      ".fss-root *{box-sizing:border-box;}",

      /* Calm Flat MD3 Top Bar with Underline Tabs */
      ".fss-topbar{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 24px;height:52px;border-bottom:1px solid var(--md-hairline);flex-shrink:0;}",
      ".fss-topbar-left{display:flex;align-items:center;gap:24px;height:100%;min-width:0;}",
      ".fss-title{margin:0;font-size:15px;font-weight:600;letter-spacing:-0.01em;white-space:nowrap;}",
      ".fss-tabs{display:flex;align-items:stretch;gap:4px;height:100%;}",
      ".fss-tab{position:relative;border:none;background:transparent;color:var(--md-on-surface-variant);padding:0 12px;font:inherit;font-size:13px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:color .15s var(--md-ease);white-space:nowrap;}",
      ".fss-tab:hover{color:var(--md-on-surface);}",
      ".fss-tab.active{color:var(--md-primary);font-weight:600;}",
      ".fss-tab.active::after{content:'';position:absolute;left:10px;right:10px;bottom:0;height:2.5px;border-radius:2px 2px 0 0;background:var(--md-primary);}",
      ".fss-tab-num{font-size:12px;font-weight:500;opacity:.7;font-variant-numeric:tabular-nums;}",
      ".fss-tab.active .fss-tab-num{opacity:1;}",

      ".fss-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}",
      ".fss-status-txt{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--md-on-surface-variant);margin-right:4px;}",
      ".fss-status-txt.online{color:var(--md-green);}",
      ".fss-status-txt.offline{color:var(--md-red);}",
      ".fss-dot{width:7px;height:7px;border-radius:50%;background:currentColor;flex-shrink:0;}",

      /* Restrained MD3 Buttons (Only primary action is filled pill) */
      ".fss-btn{border:none;background:transparent;color:var(--md-on-surface-variant);height:32px;padding:0 12px;border-radius:8px;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:background .14s var(--md-ease),color .14s var(--md-ease);white-space:nowrap;}",
      ".fss-btn:hover:not(:disabled){background:var(--md-surface-container);color:var(--md-on-surface);}",
      ".fss-btn:disabled{opacity:.38;cursor:not-allowed;}",
      ".fss-btn.sm{height:27px;padding:0 9px;font-size:12px;}",
      ".fss-btn.outlined{border:1px solid var(--md-outline);color:var(--md-on-surface);}",
      ".fss-btn.filled{background:var(--md-primary);color:var(--md-on-primary);border-radius:9999px;padding:0 16px;}",
      ".fss-btn.filled:hover:not(:disabled){filter:brightness(1.06);background:var(--md-primary);color:var(--md-on-primary);}",
      ".fss-btn.tonal{background:var(--md-secondary-container);color:var(--md-on-secondary-container);border-radius:8px;padding:0 12px;}",
      ".fss-btn.danger{color:var(--md-red);}",
      ".fss-btn.danger:hover:not(:disabled){background:var(--md-red-bg);color:var(--md-red);}",
      ".fss-btn.ok{color:var(--md-green);}",
      ".fss-btn.ok:hover:not(:disabled){background:var(--md-green-bg);color:var(--md-green);}",
      ".fss-btn.warn{color:var(--md-amber);}",
      ".fss-btn.warn:hover:not(:disabled){background:var(--md-amber-bg);color:var(--md-amber);}",

      /* Quiet Inputs */
      ".fss-search-wrap{position:relative;display:flex;align-items:center;}",
      ".fss-search-ico{position:absolute;left:10px;color:var(--md-on-surface-variant);pointer-events:none;display:inline-flex;}",
      ".fss-search{width:100%;height:34px;border-radius:8px;border:1px solid transparent;background:var(--md-surface-container);color:var(--md-on-surface);padding:0 36px 0 32px;font:inherit;font-size:12.5px;outline:none;transition:background .14s,border-color .14s;}",
      ".fss-search:focus{background:var(--md-surface);border-color:var(--md-primary);}",
      ".fss-search.invalid{border-color:var(--md-red);}",
      ".fss-re-btn{position:absolute;right:5px;top:50%;transform:translateY(-50%);height:22px;min-width:24px;padding:0 5px;border:none;border-radius:6px;background:transparent;color:var(--md-on-surface-variant);font-family:'Cascadia Code',ui-monospace,Consolas,monospace;font-size:11px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background .12s,color .12s;}",
      ".fss-re-btn:hover{background:var(--md-surface-high);color:var(--md-on-surface);}",
      ".fss-re-btn.active{background:var(--md-secondary-container);color:var(--md-on-secondary-container);}",
      ".fss-re-btn.invalid{background:var(--md-red-bg);color:var(--md-red);}",
      ".fss-input,.fss-select{height:30px;border-radius:8px;background:var(--md-surface-container);color:var(--md-on-surface);border:1px solid transparent;padding:0 10px;font:inherit;font-size:12px;outline:none;}",
      ".fss-input:focus,.fss-select:focus{border-color:var(--md-primary);background:var(--md-surface);}",

      /* Inline Flat Notification / Confirmation Strip */
      ".fss-strip{padding:8px 24px;font-size:12.5px;border-bottom:1px solid var(--md-hairline);display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--md-surface-low);flex-shrink:0;}",
      ".fss-strip.ok{background:var(--md-green-bg);color:var(--md-green);}",
      ".fss-strip.err{background:var(--md-red-bg);color:var(--md-red);}",
      ".fss-strip.warn{background:var(--md-amber-bg);color:var(--md-amber);}",

      /* Clean Flat 2-Pane Split (Explicit row direction, immune to HMR stale CSS) */
      ".fss-body{flex:1 1 auto;min-height:0;min-width:0;display:flex;flex-direction:row;align-items:stretch;overflow:hidden;}",
      ".fss-rail{width:280px;flex-shrink:0;display:flex;flex-direction:column;min-height:0;height:100%;background:var(--md-surface-low);border-right:1px solid var(--md-hairline);}",
      ".fss-resizer{width:6px;margin-left:-3px;margin-right:-3px;cursor:col-resize;flex-shrink:0;position:relative;z-index:6;background:transparent;transition:background .14s var(--md-ease);}",
      ".fss-resizer:hover,.fss-resizer.dragging{background:color-mix(in srgb,var(--md-primary) 32%,transparent);}",
      ".fss-rail-head{padding:12px 14px 10px;border-bottom:1px solid var(--md-hairline);display:flex;flex-direction:column;gap:8px;flex-shrink:0;}",
      ".fss-rail-scroll{flex:1;min-height:0;overflow-y:auto;padding:8px;}",
      ".fss-rail-foot{padding:8px 12px;border-top:1px solid var(--md-hairline);display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--md-on-surface-variant);flex-shrink:0;}",
      ".fss-stage{flex:1 1 auto;min-width:0;min-height:0;height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--md-surface);}",

      /* Flat Tree & Group Rows (Zero count pills!) */
      ".fss-row{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:8px;cursor:pointer;user-select:none;transition:background .12s var(--md-ease);min-width:0;}",
      ".fss-row:hover{background:var(--md-surface-container);}",
      ".fss-row.active{background:var(--md-secondary-container);color:var(--md-on-secondary-container);}",
      ".fss-row.active .fss-row-title{font-weight:600;color:var(--md-on-secondary-container);}",
      ".fss-row-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500;}",
      ".fss-row-meta{font-size:11.5px;color:var(--md-on-surface-variant);font-variant-numeric:tabular-nums;flex-shrink:0;}",
      ".fss-row.active .fss-row-meta{color:var(--md-on-secondary-container);opacity:.85;}",
      ".fss-row-act{opacity:0;border:none;background:transparent;color:var(--md-on-surface-variant);width:22px;height:22px;padding:0;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:opacity .12s,background .12s,color .12s;}",
      ".fss-row:hover .fss-row-act,.fss-row-act:focus{opacity:1;}",
      ".fss-row-act:hover{background:var(--md-red-bg);color:var(--md-red);}",
      ".fss-row-act.warn:hover{background:var(--md-amber-bg);color:var(--md-amber);}",
      ".fss-rule-cols{grid-template-columns:1fr 132px;}",
      ".fss-chevron{color:var(--md-on-surface-variant);display:inline-flex;transition:transform .14s var(--md-ease);flex-shrink:0;}",
      ".fss-chevron.open{transform:rotate(90deg);}",
      ".fss-children{margin-left:14px;padding-left:10px;border-left:1px solid var(--md-hairline);margin-top:2px;margin-bottom:4px;}",
      ".fss-section-lbl{font-size:13px;font-weight:500;color:var(--md-on-surface-variant);padding:10px 10px 6px;}",

      /* Calm Overview Landing (Centered & balanced on ultrawide monitors) */
      ".fss-overview{flex:1;min-height:0;overflow-y:auto;width:100%;max-width:960px;margin:0 auto;padding:40px 48px;}",
      ".fss-ov-head{margin-bottom:28px;}",
      ".fss-ov-title{margin:0 0 6px;font-size:22px;font-weight:500;letter-spacing:-0.015em;}",
      ".fss-ov-sub{font-size:13px;color:var(--md-on-surface-variant);}",
      ".fss-ov-metrics{display:flex;gap:36px;padding:16px 0 22px;border-bottom:1px solid var(--md-hairline);margin-bottom:24px;flex-wrap:wrap;}",
      ".fss-ov-mval{font-size:24px;font-weight:500;font-variant-numeric:tabular-nums;}",
      ".fss-ov-mlbl{font-size:12px;color:var(--md-on-surface-variant);margin-top:2px;}",
      ".fss-list-table{width:100%;border-collapse:collapse;}",
      ".fss-list-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 12px;border-bottom:1px solid var(--md-hairline);cursor:pointer;border-radius:8px;transition:background .12s;}",
      ".fss-list-row:hover{background:var(--md-surface-low);}",
      ".fss-mono{font-family:'Cascadia Code',ui-monospace,SFMono-Regular,Consolas,monospace;}",

      /* Focused File View + Collapsible Version Drawer */
      ".fss-file-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 20px;border-bottom:1px solid var(--md-hairline);flex-shrink:0;flex-wrap:wrap;}",
      ".fss-crumbs{display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden;font-size:12.5px;color:var(--md-on-surface-variant);}",
      ".fss-crumb-file{color:var(--md-on-surface);font-weight:600;white-space:nowrap;}",
      ".fss-file-workspace{flex:1;min-height:0;min-width:0;display:flex;overflow:hidden;}",
      ".fss-ver-drawer{width:220px;flex-shrink:0;border-right:1px solid var(--md-hairline);background:var(--md-surface-low);display:flex;flex-direction:column;min-height:0;}",
      ".fss-ver-row{padding:8px 12px;border-radius:8px;cursor:pointer;margin-bottom:2px;transition:background .12s;}",
      ".fss-ver-row:hover{background:var(--md-surface-container);}",
      ".fss-ver-row.active{background:var(--md-secondary-container);color:var(--md-on-secondary-container);}",
      ".fss-viewer{flex:1;min-width:0;min-height:0;overflow:auto;padding:16px 22px;font-family:'Cascadia Code',ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px;line-height:1.68;}",
      ".fss-hunk{border:1px solid var(--md-hairline);border-radius:10px;overflow:hidden;margin-bottom:14px;}",
      ".fss-hunk-head{padding:6px 12px;background:var(--md-surface-low);color:var(--md-primary);font-size:12px;font-weight:500;border-bottom:1px solid var(--md-hairline);}",
      ".fss-hunk-scroll{overflow-x:auto;}",
      ".fss-diff-tbl{width:100%;border-collapse:collapse;}",
      ".fss-diff-tbl td{padding:2px 10px;vertical-align:top;white-space:pre;}",
      ".fss-diff-tbl td.ln{width:46px;min-width:46px;text-align:right;color:var(--md-on-surface-variant);border-right:1px solid var(--md-hairline);user-select:none;opacity:.65;}",
      ".fss-diff-tbl td.op{width:22px;min-width:22px;text-align:center;font-weight:700;user-select:none;}",
      ".fss-diff-add{background:var(--md-green-bg);}",
      ".fss-diff-add td.op{color:var(--md-green);}",
      ".fss-diff-rem{background:var(--md-red-bg);}",
      ".fss-diff-rem td.op{color:var(--md-red);}",
      ".fss-pre{margin:0;white-space:pre;overflow-x:auto;padding:14px 16px;border:1px solid var(--md-hairline);border-radius:10px;background:var(--md-surface-low);}",

      /* Flat Compact Noise & Event Tables (Click to expand details) */
      ".fss-tbl-head{display:grid;gap:12px;padding:9px 20px;font-size:11.5px;font-weight:600;color:var(--md-on-surface-variant);border-bottom:1px solid var(--md-hairline);background:var(--md-surface-low);flex-shrink:0;}",
      ".fss-noise-cols{grid-template-columns:54px 66px minmax(0,1fr) 176px;}",
      ".fss-ev-cols{grid-template-columns:80px 140px minmax(0,1fr) 64px;}",
      ".fss-tbl-row{display:grid;gap:12px;padding:10px 20px;border-bottom:1px solid var(--md-hairline);align-items:center;transition:background .12s;}",
      ".fss-tbl-row:hover{background:var(--md-surface-low);}",
      ".fss-noise-detail{padding:8px 20px 12px 152px;border-bottom:1px solid var(--md-hairline);background:var(--md-surface-low);font-size:12px;color:var(--md-on-surface-variant);display:flex;flex-direction:column;gap:4px;}",

      ".fss-empty{padding:48px 24px;text-align:center;color:var(--md-on-surface-variant);font-family:inherit;font-size:13px;}",

      /* Clean Flat Segmented Switch inside Left Rail */
      ".fss-seg{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:3px;border-radius:9px;background:var(--md-surface-container);}",
      ".fss-seg-btn{border:none;background:transparent;color:var(--md-on-surface-variant);height:26px;border-radius:7px;font:inherit;font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;transition:background .14s var(--md-ease),color .14s var(--md-ease);}",
      ".fss-seg-btn:hover{color:var(--md-on-surface);}",
      ".fss-seg-btn.active{background:var(--md-surface);color:var(--md-primary);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,0.06);}",

      /* Binary File Inspector (Calm Flat MD3) */
      ".fss-bin-wrap{max-width:620px;margin:20px auto;padding:24px 26px;border:1px solid var(--md-hairline);border-radius:14px;background:var(--md-surface-low);font-family:'Roboto','Segoe UI','PingFang SC','Microsoft YaHei',system-ui,sans-serif;}",
      ".fss-bin-head{display:flex;align-items:center;gap:16px;padding-bottom:18px;border-bottom:1px solid var(--md-hairline);}",
      ".fss-bin-ico{width:46px;height:46px;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;background:var(--md-secondary-container);color:var(--md-on-secondary-container);}",
      ".fss-bin-ico.deleted{background:var(--md-red-bg);color:var(--md-red);}",
      ".fss-bin-ext{font-size:9.5px;font-weight:700;letter-spacing:.04em;margin-top:1px;}",
      ".fss-bin-title{font-size:15px;font-weight:600;color:var(--md-on-surface);word-break:break-word;line-height:1.35;}",
      ".fss-bin-status{display:inline-flex;align-items:center;gap:6px;margin-top:5px;font-size:12px;font-weight:500;}",
      ".fss-bin-status.deleted{color:var(--md-red);}",
      ".fss-bin-status.ok{color:var(--md-green);}",
      ".fss-bin-props{display:flex;flex-direction:column;margin:6px 0 18px;}",
      ".fss-bin-prop{display:grid;grid-template-columns:80px minmax(0,1fr);gap:12px;padding:9px 0;border-bottom:1px solid var(--md-hairline);font-size:12.5px;align-items:baseline;}",
      ".fss-bin-k{color:var(--md-on-surface-variant);}",
      ".fss-bin-v{color:var(--md-on-surface);word-break:break-all;}",
      ".fss-del-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 14px;border-radius:10px;background:var(--md-red-bg);color:var(--md-red);margin-bottom:14px;font-family:'Roboto','Segoe UI','PingFang SC','Microsoft YaHei',system-ui,sans-serif;font-size:12.5px;font-weight:500;}",

      /* Timeline Rail & Main Stage */
      ".fss-tl-rail-item{position:relative;display:flex;align-items:center;gap:10px;padding:7px 10px 7px 22px;border-radius:8px;cursor:pointer;min-width:0;transition:background .12s;}",
      ".fss-tl-rail-item:hover{background:var(--md-surface-container);}",
      ".fss-tl-rail-item.active{background:var(--md-secondary-container);color:var(--md-on-secondary-container);}",
      ".fss-tl-rail-item::before{content:'';position:absolute;left:11px;top:0;bottom:0;width:1.5px;background:var(--md-hairline);}",
      ".fss-tl-rail-dot{position:absolute;left:8px;width:7.5px;height:7.5px;border-radius:50%;background:var(--md-primary);box-shadow:0 0 0 2px var(--md-surface-low);}",
      ".fss-tl-rail-dot.add{background:var(--md-green);}",
      ".fss-tl-rail-dot.del{background:var(--md-red);}",
      ".fss-tl-stage{flex:1;min-height:0;overflow-y:auto;width:100%;max-width:980px;margin:0 auto;padding:28px 40px 44px;}",
      ".fss-tl-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px;flex-wrap:wrap;}",
      ".fss-tl-chart{border:1px solid var(--md-hairline);border-radius:12px;background:var(--md-surface-low);padding:14px 18px 10px;margin-bottom:24px;}",
      ".fss-tl-chart-foot{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--md-on-surface-variant);margin-top:6px;font-variant-numeric:tabular-nums;}",
      ".fss-tl-day{font-size:12px;font-weight:600;color:var(--md-on-surface-variant);margin:20px 0 10px;letter-spacing:.02em;}",
      ".fss-tl-batch{display:grid;grid-template-columns:56px 20px minmax(0,1fr);gap:8px;align-items:stretch;}",
      ".fss-tl-clock{font-size:12px;color:var(--md-on-surface-variant);font-variant-numeric:tabular-nums;padding-top:7px;text-align:right;}",
      ".fss-tl-axis{position:relative;display:flex;justify-content:center;}",
      ".fss-tl-axis::before{content:'';position:absolute;top:0;bottom:0;width:1.5px;background:var(--md-hairline);}",
      ".fss-tl-node{position:relative;z-index:1;width:9px;height:9px;border-radius:50%;margin-top:10px;background:var(--md-primary);box-shadow:0 0 0 3px var(--md-surface);}",
      ".fss-tl-node.add{background:var(--md-green);}",
      ".fss-tl-node.del{background:var(--md-red);}",
      ".fss-tl-body{padding-bottom:18px;min-width:0;}",
      ".fss-tl-batch-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px 6px;font-size:12px;color:var(--md-on-surface-variant);}",
      ".fss-tl-row{display:flex;align-items:center;gap:12px;padding:8px 10px;border-radius:8px;cursor:pointer;transition:background .12s;min-width:0;}",
      ".fss-tl-row:hover{background:var(--md-surface-low);}",
      ".fss-tl-kind{width:34px;font-size:12px;font-weight:600;flex-shrink:0;}",
      ".fss-tl-kind.add{color:var(--md-green);}",
      ".fss-tl-kind.mod{color:var(--md-primary);}",
      ".fss-tl-kind.del{color:var(--md-red);}",

      /* Plugin Config Summary (Clean Flat) */
      ".fss-cfg{border:1px solid var(--md-hairline);border-radius:14px;padding:16px 18px;background:var(--md-surface-low);display:flex;flex-direction:column;gap:14px;}",
      ".fss-cfg-group{margin-bottom:32px;}",
      ".fss-cfg-group-title{font-size:13px;font-weight:600;color:var(--md-primary);margin:0 0 10px;}",
      ".fss-cfg-list{border-top:1px solid var(--md-hairline);}",
      ".fss-cfg-row{display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:54px;padding:12px 0;border-bottom:1px solid var(--md-hairline);flex-wrap:wrap;}",
      ".fss-cfg-label{font-size:14px;font-weight:500;color:var(--md-on-surface);}",
      ".fss-cfg-ctrl{display:flex;align-items:center;gap:8px;}",
      ".fss-cfg-unit{font-size:13px;color:var(--md-on-surface-variant);min-width:26px;}",
      ".fss-meter{width:100%;height:6px;border-radius:999px;background:var(--md-surface-container);overflow:hidden;margin:10px 0 16px;}",
      ".fss-meter-fill{height:100%;border-radius:999px;background:var(--md-primary);transition:width .25s var(--md-ease);}",
      ".fss-meter-fill.warn{background:var(--md-amber);}",
      ".fss-meter-fill.danger{background:var(--md-red);}",
      ".fss-usage-box{border:1px solid var(--md-hairline);border-radius:12px;background:var(--md-surface-low);padding:12px 14px;margin:0 0 16px;}",
      ".fss-usage-row{display:flex;align-items:center;gap:12px;padding:7px 4px;border-bottom:1px solid var(--md-hairline);font-size:12.5px;}",
      ".fss-usage-row:last-child{border-bottom:none;}",
      ".fss-usage-bar{width:64px;height:5px;border-radius:999px;background:var(--md-surface-container);overflow:hidden;flex-shrink:0;}",
      ".fss-usage-bar>i{display:block;height:100%;border-radius:999px;background:var(--md-primary);}",
      ".fss-cfg-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;padding:12px 0;border-top:1px solid var(--md-hairline);border-bottom:1px solid var(--md-hairline);}",
      ".fss-cfg-kpi-v{font-size:18px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--md-on-surface);line-height:1.25;}",
      ".fss-cfg-kpi-l{font-size:12px;color:var(--md-on-surface-variant);margin-top:3px;}",
      ".fss-switch{position:relative;width:42px;height:24px;border-radius:999px;border:1.5px solid var(--md-on-surface-variant);padding:0;background:var(--md-surface-container);cursor:pointer;flex-shrink:0;transition:background .16s var(--md-ease),border-color .16s var(--md-ease);}",
      ".fss-switch::after{content:'';position:absolute;top:3px;left:3px;width:15px;height:15px;border-radius:50%;background:var(--md-on-surface-variant);transition:transform .16s var(--md-ease),background .16s var(--md-ease);}",
      ".fss-switch.on{background:var(--md-primary);border-color:var(--md-primary);}",
      ".fss-switch.on::after{transform:translateX(18px);background:var(--md-on-primary);}",
      ".fss-cfg-nav{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;border-radius:10px;margin-bottom:8px;cursor:pointer;font-size:14.5px;font-weight:500;color:var(--md-on-surface);transition:background .12s,color .12s;}",
      ".fss-cfg-nav:hover{background:var(--md-surface-container);}",
      ".fss-cfg-nav.active{background:var(--md-secondary-container);color:var(--md-on-secondary-container);font-weight:600;}",
      ".fss-cfg-nav-num{font-size:13px;color:var(--md-on-surface-variant);font-variant-numeric:tabular-nums;}",
      ".fss-cfg-nav.active .fss-cfg-nav-num{color:var(--md-on-secondary-container);opacity:.85;}"
    ].join("\n");

    function ensureNativeStyles() {
      var doc = globalThis.document;
      if (!doc || !doc.head) return;
      // 清理热重载可能残留的旧版本 <style> 标签，避免旧 CSS 规则（如旧 .fss-body flex-direction:column）污染当前布局
      var legacy = doc.querySelectorAll(
        "style[data-fssentry-native-ui],style[data-fssentry-native-ui-v2],style[data-fssentry-md3-ui],style[data-fssentry-md3-structured-ui],style[data-fssentry-md3-calm-ui]"
      );
      for (var i = 0; i < legacy.length; i++) {
        if (legacy[i].parentNode) legacy[i].parentNode.removeChild(legacy[i]);
      }
      var style = doc.getElementById(STYLE_ID);
      if (!style) {
        style = doc.createElement("style");
        style.id = STYLE_ID;
        doc.head.appendChild(style);
      }
      if (style.textContent !== MD3_CSS) {
        style.textContent = MD3_CSS;
      }
    }

    function formatBytes(bytes) {
      var n = Number(bytes || 0);
      if (n < 1024) return n + " B";
      if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
      return (n / 1048576).toFixed(2) + " MB";
    }

    function createTextMatcher(rawQuery, useRegex) {
      var q = String(rawQuery || "").trim();
      if (!q) return { active: false, invalid: false, error: "", test: function () { return true; } };
      if (useRegex) {
        try {
          var re = new RegExp(q, "i");
          return {
            active: true,
            invalid: false,
            error: "",
            test: function (text) { return re.test(String(text || "")); }
          };
        } catch (err) {
          return {
            active: true,
            invalid: true,
            error: (err && err.message) || "无效正则",
            test: function () { return false; }
          };
        }
      }
      var low = q.toLowerCase();
      return {
        active: true,
        invalid: false,
        error: "",
        test: function (text) { return String(text || "").toLowerCase().indexOf(low) >= 0; }
      };
    }

    function toMs(ts) {
      var n = Number(ts || 0);
      if (!n) return 0;
      return n > 1e16 ? Math.floor(n / 10000 - 11644473600000) : n;
    }

    function formatDayLabel(ms) {
      var d = new Date(ms);
      if (isNaN(d.getTime())) return "未知日期";
      var now = new Date();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      var target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      var diffDays = Math.round((today - target) / 86400000);
      if (diffDays === 0) return "今天";
      if (diffDays === 1) return "昨天";
      return d.getFullYear() + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + String(d.getDate()).padStart(2, "0");
    }

    function formatShortClock(ms) {
      var d = new Date(ms);
      if (isNaN(d.getTime())) return "--:--";
      return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    }

    function describeFileFormat(filePath) {
      var name = splitPath(filePath).name;
      var dot = name.lastIndexOf(".");
      var ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
      var badge = ext ? ext.slice(0, 4).toUpperCase() : "BIN";
      var map = {
        pdf: "PDF 文档",
        zip: "ZIP 压缩包",
        "7z": "7Z 压缩包",
        rar: "RAR 压缩包",
        gz: "GZIP 压缩包",
        tar: "TAR 归档",
        png: "PNG 图片",
        jpg: "JPEG 图片",
        jpeg: "JPEG 图片",
        webp: "WebP 图片",
        gif: "GIF 动图",
        bmp: "BMP 图片",
        ico: "图标文件",
        doc: "Word 文档",
        docx: "Word 文档",
        xls: "Excel 表格",
        xlsx: "Excel 表格",
        ppt: "PowerPoint 演示",
        pptx: "PowerPoint 演示",
        mp4: "MP4 视频",
        mp3: "MP3 音频",
        wav: "WAV 音频",
        exe: "可执行程序",
        dll: "动态链接库",
        sqlite: "SQLite 数据库",
        db: "数据库文件"
      };
      return { badge: badge, label: map[ext] || (ext ? ext.toUpperCase() + " 二进制文件" : "二进制文件") };
    }

    function formatTime(ts) {
      var n = Number(ts || 0);
      if (!n) return "—";
      var ms = n > 1e16 ? Math.floor(n / 10000 - 11644473600000) : n;
      var d = new Date(ms);
      return isNaN(d.getTime()) ? String(ts) : d.toLocaleString("zh-CN", { hour12: false });
    }

    function formatClock(ts) {
      var n = Number(ts || Date.now());
      var ms = n > 1e16 ? Math.floor(n / 10000 - 11644473600000) : n;
      var d = new Date(ms);
      return isNaN(d.getTime()) ? "--:--:--" : d.toLocaleTimeString("zh-CN", { hour12: false });
    }

    function splitPath(p) {
      var s = String(p || "");
      var idx = Math.max(s.lastIndexOf("\\"), s.lastIndexOf("/"));
      return idx < 0 ? { name: s, dir: "" } : { name: s.slice(idx + 1), dir: s.slice(0, idx) };
    }

    function isSystemOrCachePath(p) {
      var low = String(p || "").toLowerCase();
      return (
        low.indexOf("\\appdata\\") >= 0 ||
        low.indexOf("\\windows\\") >= 0 ||
        low.indexOf("\\program files") >= 0 ||
        low.indexOf("\\programdata\\") >= 0 ||
        low.indexOf("\\.dsh\\") >= 0 ||
        low.indexOf("\\.config\\") >= 0 ||
        low.indexOf("\\.cache\\") >= 0 ||
        low.indexOf("\\node_modules\\") >= 0 ||
        low.indexOf("\\node-compile-cache\\") >= 0 ||
        low.indexOf("\\xdg_cache\\") >= 0 ||
        low.indexOf("\\pnpm\\") >= 0 ||
        low.indexOf("\\.git\\") >= 0 ||
        low.indexOf("\\git\\etc\\") >= 0 ||
        low.indexOf("\\.gemini\\") >= 0 ||
        low.indexOf("\\.claude\\") >= 0 ||
        low.indexOf("\\.cursor\\") >= 0 ||
        low.indexOf("\\.codex\\") >= 0 ||
        low.indexOf("\\.vscode\\") >= 0 ||
        low.indexOf("\\.system_generated\\") >= 0 ||
        low.indexOf("\\tmp\\") >= 0 ||
        low.indexOf("\\temp\\") >= 0 ||
        low.slice(-4) === "-wal" ||
        low.slice(-4) === "-shm" ||
        low.slice(-8) === "-journal"
      );
    }

    /** 构建真正的层级目录树并执行 VS Code 风格单链路径压缩（compactFolders），合并同源子目录且不展开多余前缀 */
    function buildCompactFileTree(fileList) {
      var root = { key: "", label: "", fullPath: "", dirsMap: {}, dirs: [], files: [], totalFiles: 0, totalVersions: 0 };

      for (var i = 0; i < fileList.length; i++) {
        var f = fileList[i];
        var sp = splitPath(f.path);
        var rawDir = sp.dir || "";
        var homeMatch = rawDir.match(/^([A-Za-z]:\\Users\\[^\\]+)(?=\\|$)/i);
        var homePrefix = homeMatch ? homeMatch[1] : "";
        var displayDir = homePrefix ? ("~" + rawDir.slice(homePrefix.length)) : rawDir;
        var parts = displayDir.split(/[\\/]+/).filter(Boolean);

        var cur = root;
        var accKey = "";
        var accRealPath = "";
        for (var p = 0; p < parts.length; p++) {
          var seg = parts[p];
          accKey = accKey ? (accKey + "\\" + seg.toLowerCase()) : seg.toLowerCase();
          if (p === 0 && seg === "~" && homePrefix) {
            accRealPath = homePrefix;
          } else {
            accRealPath = accRealPath ? (accRealPath + "\\" + seg) : seg;
          }
          if (!cur.dirsMap[accKey]) {
            var childNode = { key: accKey, label: seg, fullPath: accRealPath, dirsMap: {}, dirs: [], files: [], totalFiles: 0, totalVersions: 0 };
            cur.dirsMap[accKey] = childNode;
            cur.dirs.push(childNode);
          }
          cur = cur.dirsMap[accKey];
        }
        if (rawDir) cur.fullPath = rawDir;
        cur.files.push({
          path: f.path,
          name: sp.name,
          dir: rawDir,
          version_count: Number(f.version_count || 0)
        });
      }

      function compactAndAggregate(node) {
        for (var j = 0; j < node.dirs.length; j++) {
          node.dirs[j] = compactAndAggregate(node.dirs[j]);
        }
        // 单子目录且无直属文件时合并路径段（如 ~ -> Projects -> App 合并为 ~\Projects\App）
        if (node !== root && node.files.length === 0 && node.dirs.length === 1) {
          var only = node.dirs[0];
          only.label = node.label + "\\" + only.label;
          return only;
        }
        node.files.sort(function (a, b) {
          return b.version_count - a.version_count || a.name.localeCompare(b.name);
        });
        var tf = node.files.length;
        var tv = 0;
        for (var fi = 0; fi < node.files.length; fi++) tv += node.files[fi].version_count;
        for (var di = 0; di < node.dirs.length; di++) {
          tf += node.dirs[di].totalFiles;
          tv += node.dirs[di].totalVersions;
        }
        node.totalFiles = tf;
        node.totalVersions = tv;
        node.dirs.sort(function (a, b) {
          return b.totalVersions - a.totalVersions || a.label.localeCompare(b.label);
        });
        return node;
      }

      compactAndAggregate(root);
      // 若根级恰好是单个公共父目录（例如全部都在 ~ 下），下沉一层避免无意义单根套娃，但保留多子目录层级
      var topDirs = root.dirs;
      if (root.files.length === 0 && topDirs.length === 1 && topDirs[0].dirs.length > 0 && topDirs[0].files.length === 0) {
        // 已经由 compactAndAggregate 折叠完毕，直接返回 topDirs 即可
      }
      return { dirs: topDirs, files: root.files };
    }

    function extractNoiseDirGroup(patternOrPath) {
      var s = String(patternOrPath || "");
      var parts = s.split(/[\\/]+/).filter(Boolean);
      if (parts.length <= 2) return parts[0] || "其他路径";
      if (parts[0].charAt(0) === "%") return parts.slice(0, Math.min(3, parts.length - 1)).join("\\");
      if (parts.length >= 5 && parts[1].toLowerCase() === "users") return parts.slice(0, 5).join("\\");
      return parts.slice(0, Math.min(3, parts.length - 1)).join("\\");
    }

    function apiGet(endpoint) {
      return fetch("/__fssentry" + endpoint, { cache: "no-store" }).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
          return data;
        });
      });
    }

    function apiPost(endpoint, body) {
      return fetch("/__fssentry" + endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {})
      }).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
          return data;
        });
      });
    }

    function IconSearch() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("circle", { cx: "9.2", cy: "9.2", r: "5.7" }),
        h("path", { d: "m13.6 13.6 3.2 3.2" })
      );
    }

    function IconChevron() {
      return h(
        "svg",
        { width: 13, height: 13, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.9", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "m7.5 5 5 5-5 5" })
      );
    }

    function IconFolder() {
      return h(
        "svg",
        { width: 15, height: 15, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.65", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M2.8 6.2A1.8 1.8 0 0 1 4.6 4.4h3.3l1.6 1.8h5.9a1.8 1.8 0 0 1 1.8 1.8v6.2a1.8 1.8 0 0 1-1.8 1.8H4.6a1.8 1.8 0 0 1-1.8-1.8v-8Z" })
      );
    }

    function IconArrowLeft() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.85", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M15.5 10H4.8" }),
        h("path", { d: "m9.2 5.5-4.5 4.5 4.5 4.5" })
      );
    }

    function IconArrowRight() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.85", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M4.5 10h10.7" }),
        h("path", { d: "m10.8 5.5 4.5 4.5-4.5 4.5" })
      );
    }

    function IconRestore() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M4.5 9.5A5.8 5.8 0 1 1 6 13.8" }),
        h("path", { d: "M4.5 5.2v4.3h4.3" })
      );
    }

    function IconFileGlyph() {
      return h(
        "svg",
        { width: 18, height: 18, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.65", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M5 3.2h6.3l3.7 3.7v9.9a1.4 1.4 0 0 1-1.4 1.4H5a1.4 1.4 0 0 1-1.4-1.4V4.6A1.4 1.4 0 0 1 5 3.2Z" }),
        h("path", { d: "M11.2 3.4V7h3.6" })
      );
    }

    function IconDeleted() {
      return h(
        "svg",
        { width: 15, height: 15, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.75", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("circle", { cx: "10", cy: "10", r: "7.2" }),
        h("path", { d: "m7.4 7.4 5.2 5.2m0-5.2-5.2 5.2" })
      );
    }

    function IconTrash() {
      return h(
        "svg",
        { width: 13, height: 13, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.75", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M4.2 5.8h11.6" }),
        h("path", { d: "M7.8 5.8V4.2a1 1 0 0 1 1-1h2.4a1 1 0 0 1 1 1v1.6" }),
        h("path", { d: "M5.8 5.8l.7 10a1.4 1.4 0 0 0 1.4 1.3h4.2a1.4 1.4 0 0 0 1.4-1.3l.7-10" })
      );
    }

    function IconBan() {
      return h(
        "svg",
        { width: 13, height: 13, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.75", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("circle", { cx: "10", cy: "10", r: "6.8" }),
        h("path", { d: "m5.4 5.4 9.2 9.2" })
      );
    }

    function IconSettings() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.65", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("circle", { cx: "10", cy: "10", r: "2.8" }),
        h("path", { d: "M16.2 10a6.2 6.2 0 0 0-.08-.98l1.48-1.15-1.4-2.42-1.76.54a6.2 6.2 0 0 0-1.7-.98L12.3 3.2h-2.8l-.44 1.81a6.2 6.2 0 0 0-1.7.98l-1.76-.54-1.4 2.42 1.48 1.15a6.2 6.2 0 0 0 0 1.96L4.2 12.13l1.4 2.42 1.76-.54c.51.42 1.09.76 1.7.98l.44 1.81h2.8l.44-1.81c.61-.22 1.19-.56 1.7-.98l1.76.54 1.4-2.42-1.48-1.15c.05-.32.08-.65.08-.98Z" })
      );
    }

    function IconHistory(props) {
      var size = (props && props.size) || 16;
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.65", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M4 5.5A2.5 2.5 0 0 1 6.5 3h5.17a2 2 0 0 1 1.41.59l2.33 2.33a2 2 0 0 1 .59 1.41V14.5A2.5 2.5 0 0 1 13.5 17h-7A2.5 2.5 0 0 1 4 14.5v-9Z" }),
        h("path", { d: "M10 7.5v3l2 1.2" })
      );
    }

    function FssentrySidebarIcon(props) {
      return IconHistory({ size: (props && props.size) || 16 });
    }

    /** 轻量插件配置卡片（插件 -> dsh-plugin-fssentry -> 设置） */
    function createPluginConfigCard(getLayout) {
      return function FssentryPluginConfigCard() {
        var st = React.useState({ online: null, status: null, files: 0, error: "" });
        var state = st[0], setState = st[1];
        var editingRepoSt = React.useState(false);
        var editingRepo = editingRepoSt[0], setEditingRepo = editingRepoSt[1];
        var repoInputSt = React.useState("");
        var repoInput = repoInputSt[0], setRepoInput = repoInputSt[1];
        var msgSt = React.useState(null);
        var msg = msgSt[0], setMsg = msgSt[1];

        var refresh = React.useCallback(function () {
          Promise.all([
            apiGet("/api/status"),
            apiGet("/api/files").catch(function () { return { files: [] }; })
          ])
            .then(function (arr) {
              setState({ online: true, status: arr[0], files: (arr[1].files || []).length, error: "" });
              if (arr[0] && arr[0].repo_path) setRepoInput(arr[0].repo_path);
            })
            .catch(function (err) {
              setState({ online: false, status: null, files: 0, error: err.message });
            });
        }, []);

        React.useEffect(function () {
          ensureNativeStyles();
          refresh();
        }, [refresh]);

        var layout = getLayout();
        var pids = (state.status && state.status.monitored_pids) || [];
        var usedBytes = Number((state.status && state.status.repo_size_bytes) || 0);
        var memBytes = Number((state.status && state.status.memory_bytes) || 0);
        var maxMb = Number((state.status && state.status.max_repo_mb) || 0);
        var maxBytes = maxMb > 0 ? maxMb * 1024 * 1024 : 0;
        var pct = maxBytes > 0 ? Math.min(100, Math.max(0, Math.round((usedBytes / maxBytes) * 1000) / 10)) : 0;
        var fillCls = pct >= 90 ? "fss-meter-fill danger" : pct >= 75 ? "fss-meter-fill warn" : "fss-meter-fill";

        return h(
          "div",
          { className: "fss-root", style: { height: "auto", background: "transparent" } },
          h(
            "div",
            { className: "fss-cfg", style: { background: "var(--md-surface)", padding: "18px 20px", gap: 16 } },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } },
              h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: 10 } },
                h("span", { style: { color: "var(--md-primary)", display: "inline-flex" } }, IconHistory({ size: 20 })),
                h("div", { style: { fontSize: 15, fontWeight: 600 } }, "变更历史"),
                h(
                  "span",
                  { className: "fss-status-txt " + (state.online === true ? "online" : state.online === false ? "offline" : ""), style: { fontSize: 12.5 } },
                  h("span", { className: "fss-dot" }),
                  state.online === true ? "运行中" : state.online === false ? "未连接" : "连接中"
                )
              ),
              layout
                ? h(
                    "button",
                    {
                      type: "button",
                      className: "fss-btn filled",
                      onClick: function () {
                        try { layout.selectPanel(PANEL_ID); }
                        catch (err) { setMsg({ kind: "err", text: "跳转失败: " + err.message }); }
                      }
                    },
                    "打开变更历史",
                    IconArrowRight()
                  )
                : null
            ),
            msg
              ? h(
                  "div",
                  { className: "fss-strip " + msg.kind, style: { borderRadius: 8, border: "none", padding: "7px 12px" } },
                  h("span", null, msg.text),
                  h("button", { type: "button", className: "fss-btn sm", onClick: function () { setMsg(null); } }, "关闭")
                )
              : null,
            h(
              "div",
              { className: "fss-cfg-kpis" },
              h("div", null, h("div", { className: "fss-cfg-kpi-v" }, String(state.files)), h("div", { className: "fss-cfg-kpi-l" }, "追踪文件")),
              h("div", null, h("div", { className: "fss-cfg-kpi-v" }, String(pids.length)), h("div", { className: "fss-cfg-kpi-l" }, "监控进程")),
              h("div", null, h("div", { className: "fss-cfg-kpi-v" }, state.status ? formatBytes(memBytes) : "—"), h("div", { className: "fss-cfg-kpi-l" }, "内存占用")),
              h("div", null, h("div", { className: "fss-cfg-kpi-v" }, state.status ? formatBytes(usedBytes) : "—"), h("div", { className: "fss-cfg-kpi-l" }, maxBytes > 0 ? ("上限 " + formatBytes(maxBytes)) : "仓库体积"))
            ),
            maxBytes > 0
              ? h("div", { className: "fss-meter", style: { margin: "-4px 0 0" } }, h("div", { className: fillCls, style: { width: pct + "%" } }))
              : null,
            h(
              "div",
              { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } },
              editingRepo
                ? h(
                    "div",
                    { className: "fss-actions", style: { flex: 1, minWidth: 240, gap: 8 } },
                    h("span", { style: { fontSize: 13.5, fontWeight: 500 } }, "快照仓库"),
                    h("input", {
                      type: "text",
                      className: "fss-input fss-mono",
                      style: { flex: 1, minWidth: 180 },
                      placeholder: "D:\\fssentry\\repo",
                      value: repoInput,
                      onChange: function (e) { setRepoInput(e.target.value); }
                    }),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-btn sm outlined",
                        onClick: function () {
                          apiPost("/api/repo/pick", { initial_path: repoInput })
                            .then(function (r) { if (r && !r.cancelled && r.path) setRepoInput(r.path); })
                            .catch(function (e) { setMsg({ kind: "err", text: e.message }); });
                        }
                      },
                      "浏览"
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-btn sm filled",
                        disabled: !repoInput.trim(),
                        onClick: function () {
                          apiPost("/api/config/repo", { repo_path: repoInput.trim(), migrate: true, delete_old: true })
                            .then(function (r) {
                              setEditingRepo(false);
                              setMsg({ kind: "ok", text: "已切换至 " + r.repo_path });
                              refresh();
                            })
                            .catch(function (e) { setMsg({ kind: "err", text: "修改失败: " + e.message }); });
                        }
                      },
                      "切换"
                    ),
                    h("button", { type: "button", className: "fss-btn sm", onClick: function () { setEditingRepo(false); } }, "取消")
                  )
                : [
                    h(
                      "div",
                      { key: "rp", style: { display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 } },
                      h("span", { style: { fontSize: 13.5, fontWeight: 500, flexShrink: 0 } }, "快照仓库"),
                      h("span", { className: "fss-mono", style: { fontSize: 13, color: "var(--md-on-surface-variant)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: (state.status && state.status.repo_path) || "" }, (state.status && state.status.repo_path) || "—")
                    ),
                    h(
                      "div",
                      { key: "ra", className: "fss-actions", style: { gap: 6 } },
                      h(
                        "button",
                        {
                          type: "button",
                          className: "fss-btn sm",
                          onClick: function () {
                            apiPost("/api/repo/open", {})
                              .catch(function (e) { setMsg({ kind: "err", text: "打开失败: " + e.message }); });
                          }
                        },
                        "打开"
                      ),
                      h(
                        "button",
                        {
                          type: "button",
                          className: "fss-btn sm outlined",
                          onClick: function () { setRepoInput((state.status && state.status.repo_path) || ""); setEditingRepo(true); }
                        },
                        "修改"
                      )
                    )
                  ]
            )
          )
        );
      };
    }

    /** 极简克制、渐进式披露的 MD3 全宽主页面 */
    function createNativeFssentryPage(opts) {
      var showTitle = !opts || opts.showTitle !== false;

      return function FssentryNativeConsole() {
        var tabSt = React.useState("snapshots");
        var tab = tabSt[0], setTab = tabSt[1];

        var statusSt = React.useState({ online: null, data: null, error: "" });
        var status = statusSt[0], setStatus = statusSt[1];

        var repoEditSt = React.useState({ editing: false, value: "" });
        var repoEdit = repoEditSt[0], setRepoEdit = repoEditSt[1];

        var filesSt = React.useState([]);
        var files = filesSt[0], setFiles = filesSt[1];

        var filterSt = React.useState("");
        var fileFilter = filterSt[0], setFileFilter = filterSt[1];
        var fileReSt = React.useState(false);
        var fileRegex = fileReSt[0], setFileRegex = fileReSt[1];

        var railWidthSt = React.useState(function () {
          try {
            var saved = Number(globalThis.localStorage && globalThis.localStorage.getItem("fssentry.railWidth"));
            if (Number.isFinite(saved) && saved >= 200 && saved <= 1200) return saved;
          } catch (_e) {}
          return 280;
        });
        var railWidth = railWidthSt[0], setRailWidth = railWidthSt[1];
        var draggingSt = React.useState(false);
        var isResizingRail = draggingSt[0], setIsResizingRail = draggingSt[1];

        var startRailResize = React.useCallback(function (e) {
          e.preventDefault();
          var startX = e.clientX;
          var startW = railWidth;
          var parentW = (e.currentTarget && e.currentTarget.parentElement && e.currentTarget.parentElement.clientWidth) || (globalThis.window && globalThis.window.innerWidth) || 1440;
          var maxW = Math.max(560, Math.min(1200, Math.round(parentW - 320)));
          setIsResizingRail(true);
          var doc = globalThis.document;
          var win = globalThis.window;
          if (doc && doc.body) {
            doc.body.style.userSelect = "none";
            doc.body.style.cursor = "col-resize";
          }
          var lastW = startW;
          var onMove = function (ev) {
            var next = Math.max(200, Math.min(maxW, Math.round(startW + (ev.clientX - startX))));
            lastW = next;
            setRailWidth(next);
          };
          var onUp = function () {
            setIsResizingRail(false);
            if (doc && doc.body) {
              doc.body.style.userSelect = "";
              doc.body.style.cursor = "";
            }
            if (win) {
              win.removeEventListener("mousemove", onMove);
              win.removeEventListener("mouseup", onUp);
            }
            try {
              if (globalThis.localStorage) globalThis.localStorage.setItem("fssentry.railWidth", String(lastW));
            } catch (_e) {}
          };
          if (win) {
            win.addEventListener("mousemove", onMove);
            win.addEventListener("mouseup", onUp);
          }
        }, [railWidth]);

        var renderRailResizer = function () {
          return h("div", {
            className: "fss-resizer" + (isResizingRail ? " dragging" : ""),
            title: "拖拽调整宽度，双击还原",
            onMouseDown: startRailResize,
            onDoubleClick: function () {
              setRailWidth(280);
              try {
                if (globalThis.localStorage) globalThis.localStorage.setItem("fssentry.railWidth", "280");
              } catch (_e) {}
            }
          });
        };

        var snapViewSt = React.useState("tree");
        var snapView = snapViewSt[0], setSnapView = snapViewSt[1];
        var timelineSt = React.useState([]);
        var timelineEntries = timelineSt[0], setTimelineEntries = timelineSt[1];
        var tlKindSt = React.useState("all");
        var tlKindFilter = tlKindSt[0], setTlKindFilter = tlKindSt[1];
        var tlBucketSt = React.useState(-1);
        var tlBucketIdx = tlBucketSt[0], setTlBucketIdx = tlBucketSt[1];
        var selBatchSt = React.useState("");
        var selectedBatchId = selBatchSt[0], setSelectedBatchId = selBatchSt[1];

        // 默认隐藏系统/缓存噪声文件，不分散注意力
        var showSysSt = React.useState(false);
        var showSystemFiles = showSysSt[0], setShowSystemFiles = showSysSt[1];
        var settingsTabSt = React.useState("storage");
        var settingsTab = settingsTabSt[0], setSettingsTab = settingsTabSt[1];
        var ruleSearchSt = React.useState("");
        var ruleSearch = ruleSearchSt[0], setRuleSearch = ruleSearchSt[1];
        var ruleReSt = React.useState(false);
        var ruleRegex = ruleReSt[0], setRuleRegex = ruleReSt[1];
        var editRuleSt = React.useState({ orig: "", value: "" });
        var editingRule = editRuleSt[0], setEditingRule = editRuleSt[1];
        var quotaEditSt = React.useState({ dirty: false, max_repo_mb: "1024", max_file_mb: "100", max_age_days: "14", max_versions: "20", rebase_keep: "5" });
        var quotaEdit = quotaEditSt[0], setQuotaEdit = quotaEditSt[1];
        var usageOpenSt = React.useState(false);
        var usageOpen = usageOpenSt[0], setUsageOpen = usageOpenSt[1];
        var usageModeSt = React.useState("dirs");
        var usageMode = usageModeSt[0], setUsageMode = usageModeSt[1];
        var usageDataSt = React.useState({ loading: false, total_bytes: 0, dirs: [], files: [] });
        var usageData = usageDataSt[0], setUsageData = usageDataSt[1];

        var loadStorageUsage = React.useCallback(function () {
          setUsageData(function (prev) { return Object.assign({}, prev, { loading: true }); });
          return apiGet("/api/storage/usage")
            .then(function (r) {
              setUsageData({
                loading: false,
                total_bytes: Number(r.total_bytes || 0),
                dirs: r.dirs || [],
                files: r.files || []
              });
            })
            .catch(function () {
              setUsageData(function (prev) { return Object.assign({}, prev, { loading: false }); });
            });
        }, []);

        // 默认所有目录折叠，由用户按需展开
        var expandedSt = React.useState({});
        var expandedDirs = expandedSt[0], setExpandedDirs = expandedSt[1];

        // 默认停留在清爽概览页，点击文件后才进入聚焦 Diff 视图
        var selFileSt = React.useState("");
        var selectedFile = selFileSt[0], setSelectedFile = selFileSt[1];

        var selBrSt = React.useState("");
        var selectedBranch = selBrSt[0], setSelectedBranch = selBrSt[1];

        var versSt = React.useState([]);
        var versions = versSt[0], setVersions = versSt[1];

        var brsSt = React.useState([]);
        var branches = brsSt[0], setBranches = brsSt[1];

        var selVerSt = React.useState(null);
        var selectedVersion = selVerSt[0], setSelectedVersion = selVerSt[1];

        var showVerDrawerSt = React.useState(true);
        var showVerDrawer = showVerDrawerSt[0], setShowVerDrawer = showVerDrawerSt[1];

        var modeSt = React.useState("diff");
        var viewMode = modeSt[0], setViewMode = modeSt[1];

        var diffFromSt = React.useState(null);
        var diffFrom = diffFromSt[0], setDiffFrom = diffFromSt[1];

        var diffToSt = React.useState("working");
        var diffTo = diffToSt[0], setDiffTo = diffToSt[1];

        var viewerSt = React.useState({ loading: false, diff: null, show: null, error: "" });
        var viewer = viewerSt[0], setViewer = viewerSt[1];

        // 噪声治理状态（紧凑表格 + 按需展开行详情）
        var noiseSt = React.useState([]);
        var noiseList = noiseSt[0], setNoiseList = noiseSt[1];
        var noiseSubTabSt = React.useState("candidates");
        var noiseSubTab = noiseSubTabSt[0], setNoiseSubTab = noiseSubTabSt[1];
        var blacklistSt = React.useState([]);
        var blacklistPatterns = blacklistSt[0], setBlacklistPatterns = blacklistSt[1];
        var ruleCatSt = React.useState("all");
        var ruleCat = ruleCatSt[0], setRuleCat = ruleCatSt[1];
        var newRuleSt = React.useState("");
        var newRuleInput = newRuleSt[0], setNewRuleInput = newRuleSt[1];
        var noiseFilterSt = React.useState("all");
        var noiseFilter = noiseFilterSt[0], setNoiseFilter = noiseFilterSt[1];
        var noiseGroupBySt = React.useState("process");
        var noiseGroupBy = noiseGroupBySt[0], setNoiseGroupBy = noiseGroupBySt[1];
        var noiseSelGrpSt = React.useState("__all__");
        var noiseSelectedGroup = noiseSelGrpSt[0], setNoiseSelectedGroup = noiseSelGrpSt[1];
        var noiseSearchSt = React.useState("");
        var noiseSearch = noiseSearchSt[0], setNoiseSearch = noiseSearchSt[1];
        var noiseReSt = React.useState(false);
        var noiseRegex = noiseReSt[0], setNoiseRegex = noiseReSt[1];
        var expNoiseSt = React.useState("");
        var expandedNoiseId = expNoiseSt[0], setExpandedNoiseId = expNoiseSt[1];

        // 实时事件与进程
        var evsSt = React.useState([]);
        var events = evsSt[0], setEvents = evsSt[1];
        var evTypeSt = React.useState("all");
        var evTypeFilter = evTypeSt[0], setEvTypeFilter = evTypeSt[1];
        var showCloseSt = React.useState(false);
        var showCloseEvents = showCloseSt[0], setShowCloseEvents = showCloseSt[1];
        var pickerOpenSt = React.useState(false);
        var pickerOpen = pickerOpenSt[0], setPickerOpen = pickerOpenSt[1];
        var runningSt = React.useState([]);
        var runningProcs = runningSt[0], setRunningProcs = runningSt[1];
        var procSearchSt = React.useState("");
        var procSearch = procSearchSt[0], setProcSearch = procSearchSt[1];
        var procReSt = React.useState(false);
        var procRegex = procReSt[0], setProcRegex = procReSt[1];
        var expProcSt = React.useState({});
        var expandedProcs = expProcSt[0], setExpandedProcs = expProcSt[1];

        var loadRunningProcs = React.useCallback(function () {
          return apiGet("/api/processes/running")
            .then(function (res) { setRunningProcs(res.processes || []); })
            .catch(function () {});
        }, []);

        var noticeSt = React.useState(null);
        var notice = noticeSt[0], setNotice = noticeSt[1];
        var confirmSt = React.useState(null);
        var pendingConfirm = confirmSt[0], setPendingConfirm = confirmSt[1];

        var flash = React.useCallback(function (text, kind) {
          setNotice({ text: text, kind: kind || "ok" });
        }, []);

        var loadStatus = React.useCallback(function () {
          return apiGet("/api/status")
            .then(function (data) {
              setStatus({ online: true, data: data, error: "" });
              if (data) {
                setQuotaEdit(function (prev) {
                  if (prev.dirty) return prev;
                  return {
                    dirty: false,
                    max_repo_mb: String(Number(data.max_repo_mb || 0)),
                    max_file_mb: String(Number(data.max_file_mb !== undefined ? data.max_file_mb : 100)),
                    max_age_days: String(Number(data.max_age_days || 0)),
                    max_versions: String(Number(data.max_versions || 0)),
                    rebase_keep: String(Number(data.rebase_keep || 5))
                  };
                });
              }
            })
            .catch(function (err) { setStatus({ online: false, data: null, error: err.message }); });
        }, []);

        var loadFiles = React.useCallback(function () {
          return apiGet("/api/files")
            .then(function (res) { setFiles(res.files || []); })
            .catch(function () {});
        }, []);

        var loadTimeline = React.useCallback(function () {
          return apiGet("/api/timeline?limit=500")
            .then(function (res) { setTimelineEntries(res.entries || []); })
            .catch(function () {});
        }, []);

        var loadNoise = React.useCallback(function () {
          return apiGet("/api/noise")
            .then(function (res) { setNoiseList(res.candidates || []); })
            .catch(function () {});
        }, []);

        var loadBlacklist = React.useCallback(function () {
          return apiGet("/api/blacklist")
            .then(function (res) { setBlacklistPatterns(res.patterns || []); })
            .catch(function () {});
        }, []);

        var openFile = React.useCallback(function (filePath, branch, targetVersion) {
          var br = branch || "";
          setSelectedFile(filePath);
          setSelectedBranch(br);
          setPendingConfirm(null);
          var dirKey = (splitPath(filePath).dir || "根目录").toLowerCase();
          setExpandedDirs(function (prev) {
            var next = Object.assign({}, prev);
            next[dirKey] = true;
            return next;
          });
          var q = "path=" + encodeURIComponent(filePath) + (br ? "&branch=" + encodeURIComponent(br) : "");
          return apiGet("/api/versions?" + q)
            .then(function (res) {
              var vs = res.versions || [];
              setVersions(vs);
              if (!br) setBranches(res.branches || []);
              if (vs.length > 0) {
                var latest = vs[vs.length - 1].version;
                var picked = typeof targetVersion === "number" ? targetVersion : latest;
                var prev = typeof targetVersion === "number"
                  ? targetVersion
                  : (vs.length >= 2 ? vs[vs.length - 2].version : latest);
                setSelectedVersion(picked);
                setDiffFrom(prev);
                setDiffTo("working");
              } else {
                setSelectedVersion(null);
                setDiffFrom(null);
                setViewer({ loading: false, diff: null, show: null, error: "" });
              }
            })
            .catch(function (err) { flash("读取版本失败: " + err.message, "err"); });
        }, [flash]);

        React.useEffect(function () {
          ensureNativeStyles();
          loadStatus();
          loadFiles();
          loadTimeline();
          loadNoise();
          loadBlacklist();

          var es = null;
          var snapTimer = null;
          var noiseTimer = null;
          var statusTimer = null;
          var scheduleSnapRefresh = function () {
            if (snapTimer) return;
            snapTimer = setTimeout(function () {
              snapTimer = null;
              loadFiles();
              loadTimeline();
              loadStatus();
            }, 400);
          };
          var scheduleNoiseRefresh = function () {
            if (noiseTimer) return;
            noiseTimer = setTimeout(function () {
              noiseTimer = null;
              loadNoise();
              loadBlacklist();
            }, 400);
          };
          var scheduleStatusRefresh = function () {
            if (statusTimer) return;
            statusTimer = setTimeout(function () {
              statusTimer = null;
              loadStatus();
            }, 300);
          };
          if (typeof EventSource !== "undefined") {
            es = new EventSource("/__fssentry/api/events");
            es.onmessage = function (msg) {
              try {
                var ev = JSON.parse(msg.data);
                if (ev.type === "sse.connected") return;
                ev._ts = Date.now();
                setEvents(function (prev) {
                  var next = [ev].concat(prev);
                  return next.length > 200 ? next.slice(0, 200) : next;
                });
                if (ev.type === "snapshot.created" || ev.type === "branch.changed") scheduleSnapRefresh();
                else if (ev.type === "noise.suggested" || ev.type === "noise.auto_muted") scheduleNoiseRefresh();
                else if (ev.type === "process.changed") scheduleStatusRefresh();
              } catch (_e) {}
            };
          }
          var pollStatus = function () {
            if (typeof document !== "undefined" && document.hidden) return;
            loadStatus();
          };
          var onVisChange = function () {
            if (typeof document !== "undefined" && !document.hidden) loadStatus();
          };
          if (typeof document !== "undefined" && document.addEventListener) {
            document.addEventListener("visibilitychange", onVisChange);
          }
          var timer = setInterval(pollStatus, 2000);
          return function () {
            clearInterval(timer);
            if (typeof document !== "undefined" && document.removeEventListener) {
              document.removeEventListener("visibilitychange", onVisChange);
            }
            if (snapTimer) clearTimeout(snapTimer);
            if (noiseTimer) clearTimeout(noiseTimer);
            if (statusTimer) clearTimeout(statusTimer);
            if (es) es.close();
          };
        }, [loadStatus, loadFiles, loadTimeline, loadNoise, loadBlacklist]);

        React.useEffect(function () {
          if (!selectedFile || selectedVersion === null) return;
          var cancelled = false;
          setViewer({ loading: true, diff: null, show: null, error: "" });

          var req;
          if (viewMode === "diff") {
            var fromV = diffFrom !== null ? diffFrom : selectedVersion;
            var q =
              "path=" + encodeURIComponent(selectedFile) +
              "&from=" + encodeURIComponent(String(fromV)) +
              "&to=" + encodeURIComponent(String(diffTo || "working")) +
              "&context=3" +
              (selectedBranch ? "&branch=" + encodeURIComponent(selectedBranch) : "");
            req = apiGet("/api/diff?" + q).then(function (diff) {
              if (cancelled) return;
              if (!diff.is_binary && !diff.working_deleted && (!diff.hunks || diff.hunks.length === 0)) {
                var qsSame =
                  "path=" + encodeURIComponent(selectedFile) +
                  "&version=" + encodeURIComponent(String(fromV)) +
                  (selectedBranch ? "&branch=" + encodeURIComponent(selectedBranch) : "");
                return apiGet("/api/show?" + qsSame)
                  .then(function (show) {
                    if (!cancelled) setViewer({ loading: false, diff: diff, show: show, error: "" });
                  })
                  .catch(function () {
                    if (!cancelled) setViewer({ loading: false, diff: diff, show: null, error: "" });
                  });
              }
              setViewer({ loading: false, diff: diff, show: null, error: "" });
            }).catch(function (err) {
              // 兼容旧版守护进程：磁盘原文件已被删除时自动降级展示该快照原文，不报错误红字
              if (!cancelled && /Working file not found|-32004/i.test(String(err && err.message || ""))) {
                var qsFallback =
                  "path=" + encodeURIComponent(selectedFile) +
                  "&version=" + encodeURIComponent(String(fromV)) +
                  (selectedBranch ? "&branch=" + encodeURIComponent(selectedBranch) : "");
                return apiGet("/api/show?" + qsFallback).then(function (show) {
                  if (!cancelled) {
                    setViewer({ loading: false, diff: null, show: Object.assign({ working_deleted: true }, show), error: "" });
                  }
                });
              }
              throw err;
            });
          } else {
            var qs =
              "path=" + encodeURIComponent(selectedFile) +
              "&version=" + encodeURIComponent(String(selectedVersion)) +
              (selectedBranch ? "&branch=" + encodeURIComponent(selectedBranch) : "");
            req = apiGet("/api/show?" + qs).then(function (show) {
              if (!cancelled) setViewer({ loading: false, diff: null, show: show, error: "" });
            });
          }

          req.catch(function (err) {
            if (!cancelled) setViewer({ loading: false, diff: null, show: null, error: err.message });
          });

          return function () { cancelled = true; };
        }, [selectedFile, selectedBranch, selectedVersion, viewMode, diffFrom, diffTo]);

        var trackedFileSet = React.useMemo(function () {
          var map = {};
          for (var i = 0; i < files.length; i++) {
            if (files[i] && files[i].path) map[String(files[i].path).toLowerCase()] = true;
          }
          return map;
        }, [files]);

        var splitFiles = React.useMemo(function () {
          var user = [];
          var sysCount = 0;
          for (var i = 0; i < files.length; i++) {
            if (isSystemOrCachePath(files[i].path)) sysCount++;
            else user.push(files[i]);
          }
          return { user: user, sysCount: sysCount };
        }, [files]);

        var hiddenSystemFileCount = splitFiles.sysCount;

        var userTree = React.useMemo(function () {
          return buildCompactFileTree(splitFiles.user);
        }, [splitFiles.user]);

        var fileMatcher = React.useMemo(function () {
          return createTextMatcher(fileFilter, fileRegex);
        }, [fileFilter, fileRegex]);

        var visibleTree = React.useMemo(function () {
          var base = (showSystemFiles || fileMatcher.active) ? files : splitFiles.user;
          if (!fileMatcher.active) return showSystemFiles ? buildCompactFileTree(base) : userTree;
          var matched = base.filter(function (f) {
            return fileMatcher.test(f.path);
          });
          return buildCompactFileTree(matched);
        }, [files, splitFiles.user, userTree, showSystemFiles, fileMatcher]);

        var recentUserFiles = React.useMemo(function () {
          var arr = splitFiles.user.map(function (f) {
            var sp = splitPath(f.path);
            return { path: f.path, name: sp.name, dir: sp.dir, version_count: Number(f.version_count || 0) };
          });
          arr.sort(function (a, b) { return b.version_count - a.version_count || a.name.localeCompare(b.name); });
          return arr.slice(0, 8);
        }, [splitFiles.user]);

        var noiseStats = React.useMemo(function () {
          var suggest = 0, autoMuted = 0, normal = 0;
          for (var i = 0; i < noiseList.length; i++) {
            if (noiseList[i].decision === "suggest") suggest++;
            else if (noiseList[i].decision === "auto_muted") autoMuted++;
            else normal++;
          }
          return { total: noiseList.length, suggest: suggest, autoMuted: autoMuted, normal: normal };
        }, [noiseList]);

        var noiseMatcher = React.useMemo(function () {
          return createTextMatcher(noiseSearch, noiseRegex);
        }, [noiseSearch, noiseRegex]);

        var noiseFiltered = React.useMemo(function () {
          return noiseList.filter(function (c) {
            if (noiseFilter !== "all" && c.decision !== noiseFilter) return false;
            if (noiseMatcher.active) {
              var hay = (c.pattern || "") + " " + (c.sample_path || "") + " " + (c.process || "");
              if (!noiseMatcher.test(hay)) return false;
            }
            return true;
          });
        }, [noiseList, noiseFilter, noiseMatcher]);

        var noiseGroups = React.useMemo(function () {
          var map = {};
          for (var i = 0; i < noiseFiltered.length; i++) {
            var c = noiseFiltered[i];
            var key = noiseGroupBy === "process" ? (c.process || "未知进程") : extractNoiseDirGroup(c.pattern || c.sample_path);
            if (!map[key]) map[key] = { key: key, items: [], suggestCount: 0 };
            map[key].items.push(c);
            if (c.decision === "suggest") map[key].suggestCount++;
          }
          return Object.keys(map)
            .map(function (k) { return map[k]; })
            .sort(function (a, b) { return b.suggestCount - a.suggestCount || b.items.length - a.items.length || a.key.localeCompare(b.key); });
        }, [noiseFiltered, noiseGroupBy]);

        var visibleNoiseItems = React.useMemo(function () {
          if (noiseSelectedGroup === "__all__") return noiseFiltered;
          for (var i = 0; i < noiseGroups.length; i++) {
            if (noiseGroups[i].key === noiseSelectedGroup) return noiseGroups[i].items;
          }
          return noiseFiltered;
        }, [noiseFiltered, noiseGroups, noiseSelectedGroup]);

        // 将同目录（及同一临时/缓存根目录如 D:\tmp\*）下的多条噪声候选自动折叠为一条汇总行
        var foldedNoiseRows = React.useMemo(function () {
          var byDir = {};
          var order = [];
          var scratchRootRe = /^(.+?\\(?:tmp|temp|__pycache__|code cache|gpucache|pnpm))\\.*$/i;
          for (var i = 0; i < visibleNoiseItems.length; i++) {
            var c = visibleNoiseItems[i];
            var raw = String(c.pattern || c.sample_path || "");
            var cleaned = raw.replace(/\\\*$/, "");
            var dir = splitPath(cleaned).dir || cleaned;
            var sm = dir.match(scratchRootRe);
            if (sm && sm[1]) dir = sm[1];
            var key = (c.auto_muted ? "muted|" : "pending|") + dir.toLowerCase();
            if (!byDir[key]) {
              byDir[key] = {
                key: key,
                dir: dir,
                auto_muted: Boolean(c.auto_muted),
                decision: c.decision,
                maxScore: Number(c.score || 0),
                totalHits: 0,
                items: []
              };
              order.push(byDir[key]);
            }
            var g = byDir[key];
            g.items.push(c);
            g.totalHits += Number(c.hits || 0);
            if (Number(c.score || 0) > g.maxScore) g.maxScore = Number(c.score || 0);
          }
          return order;
        }, [visibleNoiseItems]);

        function decodeOpcode(op) {
          var n = Number(op);
          if (n === 64) return { label: "CREATE", color: "var(--md-green)" };
          if (n === 65) return { label: "CLEANUP", color: "var(--md-on-surface-variant)" };
          if (n === 66) return { label: "CLOSE", color: "var(--md-on-surface-variant)" };
          if (n === 67) return { label: "READ", color: "var(--md-primary)" };
          if (n === 68) return { label: "WRITE", color: "var(--md-green)" };
          if (n === 69) return { label: "SETINFO", color: "var(--md-amber)" };
          if (n === 70) return { label: "DELETE", color: "var(--md-red)" };
          if (n === 71) return { label: "RENAME", color: "var(--md-amber)" };
          return { label: "IO(" + n + ")", color: "var(--md-on-surface-variant)" };
        }

        var visibleEvents = React.useMemo(function () {
          return events.filter(function (e) {
            var op = Number(e.opcode);
            if (evTypeFilter === "all") {
              if (e.type === "noise.auto_muted") return false;
              if (e.type === "io.event" && !showCloseEvents && (op === 65 || op === 66)) return false;
              return true;
            }
            if (evTypeFilter === "write") {
              return e.type === "io.event" && (op === 64 || op === 68 || op === 69 || op === 70 || op === 71);
            }
            if (evTypeFilter === "read") {
              return e.type === "io.event" && op === 67;
            }
            if (evTypeFilter === "snapshot") return e.type === "snapshot.created" || e.type === "branch.changed";
            if (evTypeFilter === "noise") return e.type && e.type.indexOf("noise.") === 0;
            return true;
          });
        }, [events, evTypeFilter, showCloseEvents]);

        var pids = (status.data && status.data.monitored_pids) || [];
        var processTree = React.useMemo(function () {
          var rawProcs = (status.data && status.data.monitored_processes) || [];
          if (rawProcs.length === 0 && pids.length > 0) {
            rawProcs = pids.map(function (pid) {
              return { pid: pid, parent_pid: 0, name: "进程 " + pid, label: "", is_root: true };
            });
          }
          var byPid = {};
          for (var i = 0; i < rawProcs.length; i++) {
            var p = rawProcs[i];
            byPid[p.pid] = {
              pid: p.pid,
              parent_pid: p.parent_pid || 0,
              name: p.name || ("进程 " + p.pid),
              label: p.label || "",
              is_root: Boolean(p.is_root),
              children: []
            };
          }
          var roots = [];
          for (var j = 0; j < rawProcs.length; j++) {
            var node = byPid[rawProcs[j].pid];
            var parent = node.parent_pid && byPid[node.parent_pid];
            if (parent && parent.pid !== node.pid) {
              parent.children.push(node);
            } else {
              roots.push(node);
            }
          }
          var countDesc = function (n) {
            var total = 0;
            for (var k = 0; k < n.children.length; k++) {
              total += 1 + countDesc(n.children[k]);
            }
            n.descCount = total;
            return total;
          };
          for (var r = 0; r < roots.length; r++) countDesc(roots[r]);
          roots.sort(function (a, b) { return b.descCount - a.descCount || a.name.localeCompare(b.name); });
          return { roots: roots, totalCount: rawProcs.length };
        }, [status.data, pids]);
        var userFileCount = files.length - hiddenSystemFileCount;

        /* ── 顶部清爽 MD3 下划线导航栏（零嵌套气泡） ────────────── */
        var topBar = h(
          "div",
          { className: "fss-topbar" },
          h(
            "div",
            { className: "fss-topbar-left" },
            showTitle ? h("h1", { className: "fss-title" }, "变更历史") : null,
            h(
              "div",
              { className: "fss-tabs", role: "tablist" },
              h(
                "button",
                {
                  type: "button",
                  className: "fss-tab" + (tab === "snapshots" ? " active" : ""),
                  onClick: function () { setTab("snapshots"); }
                },
                "快照",
                h("span", { className: "fss-tab-num" }, String(userFileCount))
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-tab" + (tab === "noise" ? " active" : ""),
                  onClick: function () { setTab("noise"); loadNoise(); loadBlacklist(); }
                },
                "过滤",
                h("span", { className: "fss-tab-num" }, String(noiseStats.suggest || noiseStats.total))
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-tab" + (tab === "events" ? " active" : ""),
                  onClick: function () { setTab("events"); }
                },
                "进程与事件",
                h("span", { className: "fss-tab-num" }, String(pids.length))
              )
            )
          ),
          h(
            "div",
            { className: "fss-actions" },
            h(
              "button",
              {
                type: "button",
                className: "fss-tab" + (tab === "settings" ? " active" : ""),
                style: { gap: 5 },
                onClick: function () {
                  setTab("settings");
                  loadStatus();
                  loadBlacklist();
                }
              },
              IconSettings(),
              "配置"
            )
          )
        );

        var noticeBar = notice
          ? h(
              "div",
              { className: "fss-strip " + notice.kind },
              h("span", null, notice.text),
              h("button", { type: "button", className: "fss-btn sm", onClick: function () { setNotice(null); } }, "关闭")
            )
          : null;

        var confirmBar = pendingConfirm
          ? h(
              "div",
              { className: "fss-strip warn" },
              h("span", null, pendingConfirm.message),
              h(
                "div",
                { className: "fss-actions" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn sm filled",
                    onClick: function () { var fn = pendingConfirm.onConfirm; setPendingConfirm(null); fn(); }
                  },
                  "确认"
                ),
                h("button", { type: "button", className: "fss-btn sm", onClick: function () { setPendingConfirm(null); } }, "取消")
              )
            )
          : null;

        var triggerRestoreSelected = function () {
          if (selectedVersion === null || selectedBranch) return;
          setPendingConfirm({
            message: "确认恢复到 v" + selectedVersion + "？",
            onConfirm: function () {
              apiPost("/api/restore", { path: selectedFile, version: selectedVersion })
                .then(function (r) {
                  flash(r.created_branch ? "已恢复到 v" + r.version + "，原后续版本已备份至 " + r.created_branch : "已恢复到 v" + r.version, "ok");
                  openFile(selectedFile, "");
                  loadFiles();
                  loadTimeline();
                })
                .catch(function (e) { flash("恢复失败: " + e.message, "err"); });
            }
          });
        };

        var renderBinaryInspector = function (isDeleted, sizeOverride) {
          var fmt = describeFileFormat(selectedFile);
          var sp = splitPath(selectedFile);
          var activeVerObj = null;
          for (var vi = 0; vi < versions.length; vi++) {
            if (versions[vi].version === selectedVersion) { activeVerObj = versions[vi]; break; }
          }
          var sizeBytes = sizeOverride !== undefined && sizeOverride !== null
            ? sizeOverride
            : (activeVerObj ? activeVerObj.file_size : 0);
          return h(
            "div",
            { className: "fss-bin-wrap" },
            h(
              "div",
              { className: "fss-bin-head" },
              h(
                "div",
                { className: "fss-bin-ico" + (isDeleted ? " deleted" : "") },
                IconFileGlyph(),
                h("span", { className: "fss-bin-ext" }, fmt.badge)
              ),
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h("div", { className: "fss-bin-title" }, sp.name),
                h(
                  "div",
                  { className: "fss-bin-status " + (isDeleted ? "deleted" : "ok") },
                  h("span", { className: "fss-dot" }),
                  isDeleted ? "磁盘已删除" : "磁盘正常"
                )
              )
            ),
            h(
              "div",
              { className: "fss-bin-props" },
              h("div", { className: "fss-bin-prop" }, h("span", { className: "fss-bin-k" }, "格式"), h("span", { className: "fss-bin-v" }, fmt.label)),
              h("div", { className: "fss-bin-prop" }, h("span", { className: "fss-bin-k" }, "版本"), h("span", { className: "fss-bin-v fss-mono" }, "v" + (selectedVersion !== null ? selectedVersion : 0))),
              h("div", { className: "fss-bin-prop" }, h("span", { className: "fss-bin-k" }, "大小"), h("span", { className: "fss-bin-v fss-mono" }, formatBytes(sizeBytes))),
              h("div", { className: "fss-bin-prop" }, h("span", { className: "fss-bin-k" }, "快照时间"), h("span", { className: "fss-bin-v fss-mono" }, activeVerObj ? formatTime(activeVerObj.timestamp) : "—")),
              h("div", { className: "fss-bin-prop", style: { borderBottom: "none" } }, h("span", { className: "fss-bin-k" }, "路径"), h("span", { className: "fss-bin-v fss-mono" }, selectedFile))
            ),
            h(
              "div",
              { className: "fss-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn filled",
                  disabled: selectedVersion === null || Boolean(selectedBranch),
                  onClick: triggerRestoreSelected
                },
                IconRestore(),
                isDeleted ? "恢复到磁盘" : "恢复到 v" + (selectedVersion !== null ? selectedVersion : 0)
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn outlined",
                  onClick: function () {
                    if (globalThis.navigator && globalThis.navigator.clipboard) {
                      globalThis.navigator.clipboard.writeText(selectedFile).then(function () { flash("已复制路径", "ok"); }).catch(function () {});
                    }
                  }
                },
                "复制路径"
              )
            )
          );
        };

        /* ── Diff / 原文 / 二进制详情渲染 ────────────────────── */
        var renderViewerContent = function () {
          if (viewer.loading) return h("div", { className: "fss-empty" }, "加载中…");
          if (viewer.error) return h("div", { className: "fss-empty" }, "加载失败: " + viewer.error);

          if (viewMode === "diff" && viewer.diff) {
            if (viewer.diff.is_binary) {
              return renderBinaryInspector(Boolean(viewer.diff.working_deleted), null);
            }
            var deletedBanner = viewer.diff.working_deleted
              ? h(
                  "div",
                  { className: "fss-del-bar" },
                  h("span", { style: { display: "inline-flex", alignItems: "center", gap: 7 } }, IconDeleted(), "原文件已从磁盘删除"),
                  h("button", { type: "button", className: "fss-btn sm danger", onClick: triggerRestoreSelected }, IconRestore(), "恢复")
                )
              : null;
            if (!viewer.diff.hunks || viewer.diff.hunks.length === 0) {
              if (viewer.show && !viewer.show.is_binary) {
                var sameText = viewer.show.content || "";
                return h(
                  "div",
                  null,
                  deletedBanner,
                  sameText
                    ? h("pre", { className: "fss-pre" }, sameText)
                    : h("div", { className: "fss-empty" }, "空文件")
                );
              }
              return h("div", null, deletedBanner, h("div", { className: "fss-empty" }, viewer.diff.working_deleted ? "空文件" : "无差异"));
            }
            return h(
              "div",
              null,
              deletedBanner,
              viewer.diff.hunks.map(function (hk, idx) {
              return h(
                "div",
                { key: idx, className: "fss-hunk" },
                h("div", { className: "fss-hunk-head" }, "@@ -" + hk.old_start + "," + hk.old_count + " +" + hk.new_start + "," + hk.new_count + " @@"),
                h(
                  "div",
                  { className: "fss-hunk-scroll" },
                  h(
                    "table",
                    { className: "fss-diff-tbl" },
                    h(
                      "tbody",
                      null,
                      (hk.lines || []).map(function (ln, li) {
                        var cls = ln.op === "add" ? "fss-diff-add" : ln.op === "remove" ? "fss-diff-rem" : "";
                        var sym = ln.op === "add" ? "+" : ln.op === "remove" ? "-" : " ";
                        return h(
                          "tr",
                          { key: li, className: cls },
                          h("td", { className: "ln" }, ln.old_line || ""),
                          h("td", { className: "ln" }, ln.new_line || ""),
                          h("td", { className: "op" }, sym),
                          h("td", null, ln.text)
                        );
                      })
                    )
                  )
                )
              );
            })
            );
          }

          if (viewer.show) {
            if (viewer.show.is_binary) {
              return renderBinaryInspector(Boolean(viewer.show.working_deleted), viewer.show.size);
            }
            var showDeletedBanner = viewer.show.working_deleted
              ? h(
                  "div",
                  { className: "fss-del-bar" },
                  h("span", { style: { display: "inline-flex", alignItems: "center", gap: 7 } }, IconDeleted(), "原文件已从磁盘删除"),
                  h("button", { type: "button", className: "fss-btn sm danger", onClick: triggerRestoreSelected }, IconRestore(), "恢复")
                )
              : null;
            return h("div", null, showDeletedBanner, h("pre", { className: "fss-pre" }, viewer.show.content || ""));
          }
          return null;
        };

        /* ── Tab 1: 渐进式文件快照视图（左侧折叠目录 + 右侧概览 / 聚焦 Diff） ── */
        var overviewStage = h(
          "div",
          { className: "fss-overview" },
          h(
            "div",
            { className: "fss-ov-head" },
            h("h2", { className: "fss-ov-title" }, "工作区概览")
          ),
          h(
            "div",
            { className: "fss-ov-metrics" },
            h("div", null, h("div", { className: "fss-ov-mval" }, String(userTree.dirs.length)), h("div", { className: "fss-ov-mlbl" }, "目录")),
            h("div", null, h("div", { className: "fss-ov-mval" }, String(userFileCount)), h("div", { className: "fss-ov-mlbl" }, "文件")),
            h("div", null, h("div", { className: "fss-ov-mval" }, String(pids.length)), h("div", { className: "fss-ov-mlbl" }, "进程")),
            hiddenSystemFileCount > 0
              ? h("div", null, h("div", { className: "fss-ov-mval", style: { color: "var(--md-on-surface-variant)" } }, String(hiddenSystemFileCount)), h("div", { className: "fss-ov-mlbl" }, "已隐藏缓存"))
              : null,
            status.data && status.data.memory_bytes !== undefined
              ? h("div", null, h("div", { className: "fss-ov-mval" }, formatBytes(status.data.memory_bytes)), h("div", { className: "fss-ov-mlbl" }, "内存占用"))
              : null,
            status.data && status.data.repo_size_bytes !== undefined
              ? h(
                  "div",
                  null,
                  h(
                    "div",
                    { className: "fss-ov-mval", style: { display: "flex", alignItems: "baseline", gap: 6 } },
                    h("span", null, formatBytes(status.data.repo_size_bytes)),
                    Number(status.data.max_repo_mb || 0) > 0
                      ? h("span", { style: { fontSize: 13, fontWeight: 400, color: "var(--md-on-surface-variant)" } }, "/ " + formatBytes(Number(status.data.max_repo_mb) * 1024 * 1024))
                      : null
                  ),
                  h("div", { className: "fss-ov-mlbl" }, "仓库体积")
                )
              : null
          ),
          h("div", { className: "fss-section-lbl", style: { paddingLeft: 0, marginBottom: 6 } }, "最近文件"),
          recentUserFiles.length === 0
            ? h("div", { className: "fss-empty", style: { textAlign: "left", padding: "16px 0" } }, status.online === false ? "服务未运行" : "暂无文件")
            : recentUserFiles.map(function (f) {
                return h(
                  "div",
                  { key: f.path, className: "fss-list-row", onClick: function () { openFile(f.path, ""); } },
                  h(
                    "div",
                    { style: { minWidth: 0, flex: 1 } },
                    h("div", { style: { fontWeight: 500, fontSize: 13.5 } }, f.name),
                    h("div", { className: "fss-mono", style: { fontSize: 11.5, color: "var(--md-on-surface-variant)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, f.dir)
                  ),
                  h("span", { className: "fss-row-meta" }, f.version_count + " 个版本")
                );
              })
        );

        var fileFocusedStage = h(
          "div",
          { className: "fss-stage" },
          // 单行清爽头部：返回概览 + 面包屑 + 对比切换 + 主操作
          h(
            "div",
            { className: "fss-file-bar" },
            h(
              "div",
              { className: "fss-actions", style: { minWidth: 0, flex: 1 } },
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm",
                  onClick: function () { setSelectedFile(""); setVersions([]); setBranches([]); setSelectedVersion(null); }
                },
                IconArrowLeft(),
                snapView === "timeline" ? "时间线" : "概览"
              ),
              h(
                "div",
                { className: "fss-crumbs fss-mono", title: selectedFile },
                h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, splitPath(selectedFile).dir.replace(/^[A-Za-z]:\\Users\\[^\\]+\\/i, "~\\")),
                h("span", { style: { opacity: 0.4 } }, "\\"),
                h("span", { className: "fss-crumb-file" }, splitPath(selectedFile).name)
              )
            ),
            h(
              "div",
              { className: "fss-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm" + (showVerDrawer ? " tonal" : ""),
                  onClick: function () { setShowVerDrawer(!showVerDrawer); }
                },
                "版本历史 " + versions.length
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm",
                  onClick: function () {
                    if (globalThis.navigator && globalThis.navigator.clipboard) {
                      globalThis.navigator.clipboard.writeText(selectedFile).then(function () { flash("已复制路径", "ok"); }).catch(function () {});
                    }
                  }
                },
                "复制路径"
              )
            )
          ),
          h(
            "div",
            { className: "fss-file-bar", style: { paddingTop: 7, paddingBottom: 7, background: "var(--md-surface-low)" } },
            h(
              "div",
              { className: "fss-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm" + (viewMode === "diff" ? " tonal" : ""),
                  onClick: function () { setViewMode("diff"); }
                },
                "行级对比"
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm" + (viewMode === "show" ? " tonal" : ""),
                  onClick: function () { setViewMode("show"); }
                },
                "版本原文"
              ),
              viewMode === "diff" && versions.length > 0
                ? [
                    h(
                      "select",
                      {
                        key: "from",
                        className: "fss-select",
                        value: diffFrom !== null ? String(diffFrom) : "",
                        onChange: function (e) { setDiffFrom(Number(e.target.value)); }
                      },
                      versions.map(function (v) { return h("option", { key: v.version, value: String(v.version) }, "v" + v.version); })
                    ),
                    h("span", { key: "arr", style: { display: "inline-flex", alignItems: "center", color: "var(--md-on-surface-variant)", opacity: 0.7 } }, IconArrowRight()),
                    h(
                      "select",
                      {
                        key: "to",
                        className: "fss-select",
                        value: String(diffTo),
                        onChange: function (e) { setDiffTo(e.target.value === "working" ? "working" : Number(e.target.value)); }
                      },
                      [h("option", { key: "working", value: "working" }, "当前磁盘")].concat(
                        versions.map(function (v) { return h("option", { key: v.version, value: String(v.version) }, "v" + v.version); })
                      )
                    )
                  ]
                : null
            ),
            h(
              "div",
              { className: "fss-actions" },
              viewer.diff && !viewer.diff.is_binary
                ? h(
                    "span",
                    { className: "fss-mono", style: { fontSize: 12, marginRight: 4 } },
                    h("span", { style: { color: "var(--md-green)", marginRight: 6 } }, "+" + viewer.diff.added),
                    h("span", { style: { color: "var(--md-red)" } }, "-" + viewer.diff.removed)
                  )
                : null,
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm filled",
                  disabled: selectedVersion === null || Boolean(selectedBranch),
                  onClick: triggerRestoreSelected
                },
                IconRestore(),
                "恢复到 v" + (selectedVersion !== null ? selectedVersion : "")
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm warn",
                  onClick: function () {
                    setPendingConfirm({
                      message: "确认将此文件加入黑名单并清理已有快照？",
                      onConfirm: function () {
                        apiPost("/api/blacklist/add", { pattern: selectedFile, purge_snapshots: true })
                          .then(function () {
                            flash("已加入黑名单并清理快照", "ok");
                            setSelectedFile("");
                            setVersions([]);
                            setBranches([]);
                            setSelectedVersion(null);
                            loadFiles();
                            loadTimeline();
                            loadNoise();
                            loadBlacklist();
                            loadStatus();
                          })
                          .catch(function (e) { flash("加入黑名单失败: " + e.message, "err"); });
                      }
                    });
                  }
                },
                IconBan(),
                "加入黑名单"
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm danger",
                  onClick: function () {
                    setPendingConfirm({
                      message: "确认删除全部快照？",
                      onConfirm: function () {
                        apiPost("/api/file/delete", { path: selectedFile })
                          .then(function () {
                            flash("已删除快照记录", "ok");
                            setSelectedFile("");
                            setVersions([]);
                            setBranches([]);
                            setSelectedVersion(null);
                            loadFiles();
                            loadTimeline();
                            loadStatus();
                          })
                          .catch(function (e) { flash("删除失败: " + e.message, "err"); });
                      }
                    });
                  }
                },
                "删除"
              )
            )
          ),
          h(
            "div",
            { className: "fss-file-workspace" },
            showVerDrawer
              ? h(
                  "div",
                  { className: "fss-ver-drawer" },
                  branches.length > 0
                    ? h(
                        "div",
                        { style: { padding: "8px 10px", borderBottom: "1px solid var(--md-hairline)" } },
                        h("div", { className: "fss-section-lbl", style: { padding: "2px 4px 6px" } }, "分支"),
                        h(
                          "div",
                          { className: "fss-row" + (selectedBranch === "" ? " active" : ""), onClick: function () { openFile(selectedFile, ""); } },
                          h("span", { className: "fss-row-title" }, "main")
                        ),
                        branches.map(function (b) {
                          return h(
                            "div",
                            { key: b, className: "fss-row" + (selectedBranch === b ? " active" : "") },
                            h("span", { className: "fss-row-title", title: b, onClick: function () { openFile(selectedFile, b); } }, b),
                            h(
                              "button",
                              {
                                type: "button",
                                className: "fss-btn sm",
                                onClick: function () {
                                  setPendingConfirm({
                                    message: "切换分支 \"" + b + "\" 为主线？",
                                    onConfirm: function () {
                                      apiPost("/api/branch/switch", { path: selectedFile, branch: b })
                                        .then(function () { flash("已切换至 " + b, "ok"); openFile(selectedFile, ""); loadFiles(); })
                                        .catch(function (e) { flash(e.message, "err"); });
                                    }
                                  });
                                }
                              },
                              "切"
                            ),
                            h(
                              "button",
                              {
                                type: "button",
                                className: "fss-btn sm danger",
                                onClick: function () {
                                  setPendingConfirm({
                                    message: "删除分支 \"" + b + "\"？",
                                    onConfirm: function () {
                                      apiPost("/api/branch/delete", { path: selectedFile, branch: b })
                                        .then(function () { flash("已删除分支 " + b, "ok"); openFile(selectedFile, ""); loadStatus(); })
                                        .catch(function (e) { flash(e.message, "err"); });
                                    }
                                  });
                                }
                              },
                              "删"
                            )
                          );
                        })
                      )
                    : null,
                  h(
                    "div",
                    { className: "fss-rail-scroll" },
                    versions.slice().reverse().map(function (v) {
                      return h(
                        "div",
                        {
                          key: v.version,
                          className: "fss-ver-row" + (v.version === selectedVersion ? " active" : ""),
                          onClick: function () { setSelectedVersion(v.version); setDiffFrom(v.version); }
                        },
                        h(
                          "div",
                          { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline" } },
                          h("span", { style: { fontWeight: 600, fontSize: 13 } }, "v" + v.version),
                          h("span", { className: "fss-row-meta" }, formatBytes(v.file_size))
                        ),
                        h("div", { className: "fss-row-meta", style: { marginTop: 2 } }, formatTime(v.timestamp))
                      );
                    })
                  )
                )
              : null,
            h("div", { className: "fss-viewer" }, renderViewerContent())
          )
        );

        /* ── 时间线聚合模型（按日期 + 60秒批次聚类 + 24 柱 SVG 活动密度条） ── */
        var timelineModel = React.useMemo(function () {
          var base = [];
          // 找出每个文件的最新版本，只有磁盘已删文件的最新版本标记为 del（已删）
          var latestByPath = {};
          for (var i = 0; i < timelineEntries.length; i++) {
            var e0 = timelineEntries[i];
            var pk = String(e0.path || "").toLowerCase();
            if (latestByPath[pk] === undefined || Number(e0.version) > latestByPath[pk]) {
              latestByPath[pk] = Number(e0.version);
            }
          }
          for (var j = 0; j < timelineEntries.length; j++) {
            var e = timelineEntries[j];
            if (!showSystemFiles && !fileMatcher.active && isSystemOrCachePath(e.path)) continue;
            if (fileMatcher.active && !fileMatcher.test(e.path)) continue;
            var ms = toMs(e.timestamp);
            var pk2 = String(e.path || "").toLowerCase();
            var isLatest = Number(e.version) === latestByPath[pk2];
            var kind = (!e.working_exists && isLatest) ? "del" : (Number(e.version) === 0 ? "add" : "mod");
            if (tlKindFilter !== "all" && kind !== tlKindFilter) continue;
            var sp = splitPath(e.path);
            base.push({
              id: e.path + "@" + e.version,
              path: e.path,
              name: sp.name,
              shortDir: (sp.dir || "").replace(/^[A-Za-z]:\\Users\\[^\\]+\\/i, "~\\"),
              version: Number(e.version || 0),
              timestamp: e.timestamp,
              ms: ms,
              file_size: Number(e.file_size || 0),
              working_exists: Boolean(e.working_exists),
              kind: kind
            });
          }

          // 构建最多 24 柱活动密度条（跨度不足 10 分钟时自动扩展为以最新变更结尾的 1 小时窗口，避免横轴刻度重复）
          var buckets = [];
          var minMs = 0, maxMs = 0;
          if (base.length > 0) {
            maxMs = base[0].ms;
            minMs = base[base.length - 1].ms;
            if (maxMs - minMs < 600000) {
              minMs = maxMs - 3600000;
            }
            var span = Math.max(maxMs - minMs, 60000);
            var numBuckets = 24;
            for (var b = 0; b < numBuckets; b++) {
              buckets.push({ idx: b, count: 0, add: 0, mod: 0, del: 0, startMs: minMs + (span * b) / numBuckets, endMs: minMs + (span * (b + 1)) / numBuckets });
            }
            for (var bi = 0; bi < base.length; bi++) {
              var ratio = (base[bi].ms - minMs) / span;
              var slot = Math.min(numBuckets - 1, Math.max(0, Math.floor(ratio * numBuckets)));
              buckets[slot].count++;
              buckets[slot][base[bi].kind]++;
            }
          }

          var filtered = base;
          if (tlBucketIdx >= 0 && tlBucketIdx < buckets.length) {
            var activeB = buckets[tlBucketIdx];
            filtered = base.filter(function (it) {
              return it.ms >= activeB.startMs && it.ms <= activeB.endMs + 1;
            });
          }

          // 按 60 秒窗口聚类为批次，并按日期分组
          var days = [];
          var dayMap = {};
          var allBatches = [];
          for (var k = 0; k < filtered.length; k++) {
            var item = filtered[k];
            var dayLbl = formatDayLabel(item.ms);
            if (!dayMap[dayLbl]) {
              dayMap[dayLbl] = { label: dayLbl, batches: [] };
              days.push(dayMap[dayLbl]);
            }
            var dayBatches = dayMap[dayLbl].batches;
            var prevBatch = dayBatches.length > 0 ? dayBatches[dayBatches.length - 1] : null;
            if (prevBatch && Math.abs(prevBatch.ms - item.ms) <= 60000) {
              prevBatch.items.push(item);
              if (item.kind === "del") prevBatch.tone = "del";
              else if (prevBatch.tone !== "del" && item.kind === "mod") prevBatch.tone = "mod";
            } else {
              var nb = {
                id: dayLbl + "_" + item.ms + "_" + allBatches.length,
                dayLabel: dayLbl,
                ms: item.ms,
                clock: formatShortClock(item.ms),
                tone: item.kind,
                items: [item]
              };
              dayBatches.push(nb);
              allBatches.push(nb);
            }
          }

          var maxBucketCount = 1;
          for (var mb = 0; mb < buckets.length; mb++) {
            if (buckets[mb].count > maxBucketCount) maxBucketCount = buckets[mb].count;
          }

          return {
            total: base.length,
            days: days,
            batches: allBatches,
            buckets: buckets,
            maxBucketCount: maxBucketCount,
            minMs: minMs,
            maxMs: maxMs
          };
        }, [timelineEntries, fileMatcher, showSystemFiles, tlKindFilter, tlBucketIdx]);

        var restoreBatch = function (batch) {
          if (!batch || !batch.items || batch.items.length === 0) return;
          // 同一文件在同批次内取目标版本（避免重复恢复）
          var dedup = [];
          var seen = {};
          for (var i = 0; i < batch.items.length; i++) {
            var it = batch.items[i];
            var key = it.path.toLowerCase();
            if (!seen[key]) {
              seen[key] = true;
              dedup.push(it);
            }
          }
          setPendingConfirm({
            message: "确认恢复该批次全部 " + dedup.length + " 个文件？",
            onConfirm: function () {
              Promise.all(
                dedup.map(function (it) {
                  return apiPost("/api/restore", { path: it.path, version: it.version }).catch(function () {});
                })
              ).then(function () {
                flash("已恢复 " + dedup.length + " 个文件", "ok");
                loadFiles();
                loadTimeline();
              });
            }
          });
        };

        var tlKindTabs = [
          { id: "all", label: "全部" },
          { id: "add", label: "新增" },
          { id: "mod", label: "修改" },
          { id: "del", label: "删除" }
        ];

        var visibleTimelineDays = React.useMemo(function () {
          if (!selectedBatchId) return timelineModel.days;
          var out = [];
          for (var i = 0; i < timelineModel.days.length; i++) {
            var d = timelineModel.days[i];
            var hits = d.batches.filter(function (b) { return b.id === selectedBatchId; });
            if (hits.length > 0) out.push({ label: d.label, batches: hits });
          }
          return out.length > 0 ? out : timelineModel.days;
        }, [timelineModel.days, selectedBatchId]);

        var timelineStage = h(
          "div",
          { className: "fss-tl-stage" },
          h(
            "div",
            { className: "fss-tl-top" },
            h("h2", { className: "fss-ov-title", style: { margin: 0 } }, "变更时间线"),
            h(
              "div",
              { className: "fss-actions" },
              tlKindTabs.map(function (kt) {
                return h(
                  "button",
                  {
                    key: kt.id,
                    type: "button",
                    className: "fss-btn sm" + (tlKindFilter === kt.id ? " tonal" : ""),
                    onClick: function () { setTlKindFilter(kt.id); setTlBucketIdx(-1); setSelectedBatchId(""); }
                  },
                  kt.label
                );
              }),
              tlBucketIdx >= 0 || selectedBatchId
                ? h(
                    "button",
                    {
                      type: "button",
                      className: "fss-btn sm outlined",
                      onClick: function () { setTlBucketIdx(-1); setSelectedBatchId(""); }
                    },
                    "显示全部"
                  )
                : null
            )
          ),
          timelineModel.buckets.length > 0
            ? h(
                "div",
                { className: "fss-tl-chart" },
                h(
                  "svg",
                  {
                    viewBox: "0 0 720 62",
                    width: "100%",
                    height: 62,
                    preserveAspectRatio: "none",
                    style: { display: "block", overflow: "visible" }
                  },
                  h("line", { x1: 0, y1: 58, x2: 720, y2: 58, stroke: "var(--md-hairline)", strokeWidth: 1 }),
                  timelineModel.buckets.map(function (bk, idx) {
                    var x = idx * 30 + 5;
                    var w = 20;
                    var hBar = bk.count === 0 ? 3 : Math.max(8, Math.round((bk.count / timelineModel.maxBucketCount) * 50));
                    var y = 58 - hBar;
                    var fill = bk.count === 0
                      ? "var(--md-hairline)"
                      : (bk.del > 0 ? "var(--md-red)" : (bk.mod > 0 ? "var(--md-primary)" : "var(--md-green)"));
                    var isSel = tlBucketIdx === idx;
                    var opacity = tlBucketIdx >= 0 ? (isSel ? 1 : 0.28) : (bk.count === 0 ? 0.5 : 0.85);
                    return h("rect", {
                      key: idx,
                      x: x,
                      y: y,
                      width: w,
                      height: hBar,
                      rx: 3,
                      fill: fill,
                      opacity: opacity,
                      style: { cursor: bk.count > 0 ? "pointer" : "default", transition: "opacity .14s" },
                      onClick: bk.count > 0
                        ? function () { setSelectedBatchId(""); setTlBucketIdx(isSel ? -1 : idx); }
                        : undefined
                    });
                  })
                ),
                h(
                  "div",
                  { className: "fss-tl-chart-foot" },
                  h("span", null, formatShortClock(timelineModel.minMs)),
                  h("span", null, formatShortClock(Math.floor((timelineModel.minMs + timelineModel.maxMs) / 2))),
                  h("span", null, formatShortClock(timelineModel.maxMs))
                )
              )
            : null,
          visibleTimelineDays.length === 0
            ? h("div", { className: "fss-empty" }, "暂无变更记录")
            : visibleTimelineDays.map(function (day) {
                return h(
                  "div",
                  { key: day.label },
                  h("div", { className: "fss-tl-day" }, day.label),
                  day.batches.map(function (batch) {
                    var multi = batch.items.length > 1;
                    return h(
                      "div",
                      { key: batch.id, className: "fss-tl-batch" },
                      h("div", { className: "fss-tl-clock fss-mono" }, batch.clock),
                      h(
                        "div",
                        { className: "fss-tl-axis" },
                        h("span", { className: "fss-tl-node" + (batch.tone === "add" ? " add" : batch.tone === "del" ? " del" : "") })
                      ),
                      h(
                        "div",
                        { className: "fss-tl-body" },
                        multi
                          ? h(
                              "div",
                              { className: "fss-tl-batch-head" },
                              h("span", { style: { fontWeight: 500, color: "var(--md-on-surface)" } }, batch.items.length + " 个文件"),
                              h(
                                "button",
                                {
                                  type: "button",
                                  className: "fss-btn sm",
                                  onClick: function () { restoreBatch(batch); }
                                },
                                IconRestore(),
                                "恢复本批"
                              )
                            )
                          : null,
                        batch.items.map(function (it) {
                          var kindTxt = it.kind === "del" ? "删除" : (it.kind === "add" ? "新增" : "修改");
                          return h(
                            "div",
                            {
                              key: it.id,
                              className: "fss-tl-row",
                              onClick: function () { openFile(it.path, "", it.version); }
                            },
                            h("span", { className: "fss-tl-kind " + it.kind }, kindTxt),
                            h(
                              "div",
                              { style: { flex: 1, minWidth: 0 } },
                              h("div", { style: { fontWeight: 500, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, it.name),
                              it.shortDir
                                ? h("div", { className: "fss-mono", style: { fontSize: 11.5, color: "var(--md-on-surface-variant)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 1 } }, it.shortDir)
                                : null
                            ),
                            h("span", { className: "fss-row-meta fss-mono" }, "v" + it.version),
                            h("span", { className: "fss-row-meta fss-mono", style: { minWidth: 74, textAlign: "right", whiteSpace: "nowrap" } }, formatBytes(it.file_size))
                          );
                        })
                      )
                    );
                  })
                );
              })
        );

        var snapshotsPanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-rail", style: { width: railWidth } },
            h(
              "div",
              { className: "fss-rail-head" },
              h(
                "div",
                { className: "fss-search-wrap" },
                h("span", { className: "fss-search-ico" }, IconSearch()),
                h("input", {
                  type: "search",
                  className: "fss-search" + (fileMatcher.invalid ? " invalid" : ""),
                  placeholder: "搜索文件或目录…",
                  value: fileFilter,
                  onChange: function (e) { setFileFilter(e.target.value); }
                }),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-re-btn" + (fileMatcher.invalid ? " invalid" : fileRegex ? " active" : ""),
                    title: fileMatcher.invalid ? ("正则错误: " + fileMatcher.error) : "正则匹配",
                    onClick: function () { setFileRegex(!fileRegex); }
                  },
                  ".*"
                )
              ),
              h(
                "div",
                { className: "fss-seg" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-seg-btn" + (snapView === "tree" ? " active" : ""),
                    onClick: function () { setSnapView("tree"); setSelectedBatchId(""); }
                  },
                  "目录"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-seg-btn" + (snapView === "timeline" ? " active" : ""),
                    onClick: function () { setSnapView("timeline"); loadTimeline(); }
                  },
                  "时间线"
                )
              )
            ),
            snapView === "tree"
              ? (function () {
                  var renderTreeDir = function (node) {
                    var open = Boolean(fileFilter.trim()) || Boolean(expandedDirs[node.key]);
                    return h(
                      "div",
                      { key: node.key },
                      h(
                        "div",
                        {
                          className: "fss-row",
                          title: node.fullPath || node.label,
                          onClick: function () {
                            setExpandedDirs(function (prev) {
                              var next = Object.assign({}, prev);
                              next[node.key] = !open;
                              return next;
                            });
                          }
                        },
                        h("span", { className: "fss-chevron" + (open ? " open" : "") }, IconChevron()),
                        h("span", { style: { color: "var(--md-primary)", display: "inline-flex", opacity: 0.85 } }, IconFolder()),
                        h("span", { className: "fss-row-title" }, node.label),
                        node.fullPath
                          ? [
                              h(
                                "button",
                                {
                                  key: "ban",
                                  type: "button",
                                  className: "fss-row-act warn",
                                  title: "加入黑名单并清理快照",
                                  onClick: function (e) {
                                    e.stopPropagation();
                                    var targetDir = node.fullPath;
                                    var pat = targetDir.replace(/[\\\/]+$/, "") + "\\*";
                                    setPendingConfirm({
                                      message: "确认将目录 \"" + node.label + "\" 加入黑名单并清理全部快照？",
                                      onConfirm: function () {
                                        apiPost("/api/blacklist/add", { pattern: pat, purge_snapshots: true })
                                          .then(function (r) {
                                            flash("已加入黑名单并清理 " + (r.purged_count || 0) + " 个文件快照", "ok");
                                            if (selectedFile && selectedFile.toLowerCase().indexOf(targetDir.toLowerCase()) === 0) {
                                              setSelectedFile("");
                                              setVersions([]);
                                              setBranches([]);
                                              setSelectedVersion(null);
                                            }
                                            loadFiles();
                                            loadTimeline();
                                            loadNoise();
                                            loadBlacklist();
                                            loadStatus();
                                          })
                                          .catch(function (err) { flash("加入黑名单失败: " + err.message, "err"); });
                                      }
                                    });
                                  }
                                },
                                IconBan()
                              ),
                              h(
                                "button",
                                {
                                  key: "del",
                                  type: "button",
                                  className: "fss-row-act",
                                  title: "删除该目录全部快照",
                                  onClick: function (e) {
                                    e.stopPropagation();
                                    var targetDir = node.fullPath;
                                    setPendingConfirm({
                                      message: "确认删除目录 \"" + node.label + "\" 下全部 " + node.totalFiles + " 个文件的快照记录？",
                                      onConfirm: function () {
                                        apiPost("/api/folder/delete", { path: targetDir })
                                          .then(function (r) {
                                            flash("已删除 " + (r.deleted_count || node.totalFiles) + " 个文件快照", "ok");
                                            if (selectedFile && selectedFile.toLowerCase().indexOf(targetDir.toLowerCase()) === 0) {
                                              setSelectedFile("");
                                              setVersions([]);
                                              setBranches([]);
                                              setSelectedVersion(null);
                                            }
                                            loadFiles();
                                            loadTimeline();
                                            loadStatus();
                                          })
                                          .catch(function (err) { flash("删除失败: " + err.message, "err"); });
                                      }
                                    });
                                  }
                                },
                                IconTrash()
                              )
                            ]
                          : null,
                        h("span", { className: "fss-row-meta" }, String(node.totalFiles))
                      ),
                      open
                        ? h(
                            "div",
                            { className: "fss-children" },
                            node.dirs.map(renderTreeDir),
                            node.files.map(function (f) {
                              return h(
                                "div",
                                {
                                  key: f.path,
                                  className: "fss-row" + (f.path === selectedFile ? " active" : ""),
                                  title: f.path,
                                  onClick: function () { openFile(f.path, ""); }
                                },
                                h("span", { className: "fss-row-title" }, f.name),
                                h("span", { className: "fss-row-meta" }, f.version_count + "v")
                              );
                            })
                          )
                        : null
                    );
                  };
                  return h(
                    "div",
                    { className: "fss-rail-scroll" },
                    h("div", { className: "fss-section-lbl" }, "工作目录"),
                    visibleTree.dirs.length === 0 && visibleTree.files.length === 0
                      ? h("div", { className: "fss-empty", style: { padding: "24px 12px" } }, "暂无匹配目录")
                      : [
                          visibleTree.dirs.map(renderTreeDir),
                          visibleTree.files.map(function (f) {
                            return h(
                              "div",
                              {
                                key: f.path,
                                className: "fss-row" + (f.path === selectedFile ? " active" : ""),
                                title: f.path,
                                onClick: function () { openFile(f.path, ""); }
                              },
                              h("span", { className: "fss-row-title" }, f.name),
                              h("span", { className: "fss-row-meta" }, f.version_count + "v")
                            );
                          })
                        ]
                  );
                })()
              : h(
                  "div",
                  { className: "fss-rail-scroll" },
                  timelineModel.days.length === 0
                    ? h("div", { className: "fss-empty", style: { padding: "24px 12px" } }, "暂无变更记录")
                    : timelineModel.days.map(function (day) {
                        return h(
                          "div",
                          { key: day.label },
                          h("div", { className: "fss-section-lbl" }, day.label),
                          day.batches.map(function (batch) {
                            var isSingle = batch.items.length === 1;
                            var active = isSingle
                              ? (selectedFile && batch.items[0].path === selectedFile && selectedVersion === batch.items[0].version)
                              : (!selectedFile && selectedBatchId === batch.id);
                            var label = isSingle ? batch.items[0].name : (batch.items.length + " 个文件");
                            return h(
                              "div",
                              {
                                key: batch.id,
                                className: "fss-tl-rail-item" + (active ? " active" : ""),
                                title: isSingle ? batch.items[0].path : label,
                                onClick: function () {
                                  if (isSingle) {
                                    setSelectedBatchId("");
                                    openFile(batch.items[0].path, "", batch.items[0].version);
                                  } else {
                                    setSelectedFile("");
                                    setSelectedBatchId(selectedBatchId === batch.id ? "" : batch.id);
                                  }
                                }
                              },
                              h("span", { className: "fss-tl-rail-dot" + (batch.tone === "add" ? " add" : batch.tone === "del" ? " del" : "") }),
                              h("span", { className: "fss-row-meta fss-mono" }, batch.clock),
                              h("span", { className: "fss-row-title" }, label)
                            );
                          })
                        );
                      })
                ),
            hiddenSystemFileCount > 0
              ? h(
                  "div",
                  { className: "fss-rail-foot" },
                  h("span", null, showSystemFiles ? "已显示系统/缓存目录" : "已隐藏 " + hiddenSystemFileCount + " 个缓存文件"),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "fss-btn sm",
                      onClick: function () { setShowSystemFiles(!showSystemFiles); }
                    },
                    showSystemFiles ? "隐藏" : "查看"
                  )
                )
              : null
          ),
          renderRailResizer(),
          selectedFile ? fileFocusedStage : h("div", { className: "fss-stage" }, snapView === "timeline" ? timelineStage : overviewStage)
        );

        /* ── Tab 2: 过滤（动态记录与待审批候选） ── */
        var noisePanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-rail", style: { width: railWidth } },
            h(
              "div",
              { className: "fss-rail-head" },
              h(
                "div",
                { className: "fss-search-wrap" },
                h("span", { className: "fss-search-ico" }, IconSearch()),
                h("input", {
                  type: "search",
                  className: "fss-search" + (noiseMatcher.invalid ? " invalid" : ""),
                  placeholder: "搜索规则或进程…",
                  value: noiseSearch,
                  onChange: function (e) { setNoiseSearch(e.target.value); }
                }),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-re-btn" + (noiseMatcher.invalid ? " invalid" : noiseRegex ? " active" : ""),
                    title: noiseMatcher.invalid ? ("正则错误: " + noiseMatcher.error) : "正则匹配",
                    onClick: function () { setNoiseRegex(!noiseRegex); }
                  },
                  ".*"
                )
              ),
              h(
                "div",
                { className: "fss-actions", style: { justifyContent: "space-between" } },
                h(
                  "div",
                  { className: "fss-actions", style: { gap: 4 } },
                  h("button", { type: "button", className: "fss-btn sm" + (noiseGroupBy === "process" ? " tonal" : ""), onClick: function () { setNoiseGroupBy("process"); setNoiseSelectedGroup("__all__"); } }, "按进程"),
                  h("button", { type: "button", className: "fss-btn sm" + (noiseGroupBy === "dir" ? " tonal" : ""), onClick: function () { setNoiseGroupBy("dir"); setNoiseSelectedGroup("__all__"); } }, "按目录")
                ),
                h(
                  "select",
                  { className: "fss-select", value: noiseFilter, onChange: function (e) { setNoiseFilter(e.target.value); setNoiseSelectedGroup("__all__"); } },
                  h("option", { value: "all" }, "全部 " + noiseStats.total),
                  h("option", { value: "suggest" }, "待审批 " + noiseStats.suggest),
                  h("option", { value: "auto_muted" }, "已过滤 " + noiseStats.autoMuted),
                  h("option", { value: "normal" }, "保护中 " + noiseStats.normal)
                )
              )
            ),
            h(
              "div",
              { className: "fss-rail-scroll" },
              h(
                "div",
                { className: "fss-row" + (noiseSelectedGroup === "__all__" ? " active" : ""), onClick: function () { setNoiseSelectedGroup("__all__"); } },
                h("span", { className: "fss-row-title" }, "全部分组"),
                h("span", { className: "fss-row-meta" }, String(noiseFiltered.length))
              ),
              noiseGroups.map(function (g) {
                return h(
                  "div",
                  { key: g.key, className: "fss-row" + (noiseSelectedGroup === g.key ? " active" : ""), title: g.key, onClick: function () { setNoiseSelectedGroup(g.key); } },
                  h("span", { className: "fss-row-title" }, g.key),
                  h("span", { className: "fss-row-meta" }, String(g.items.length))
                );
              })
            )
          ),
          renderRailResizer(),
          h(
            "div",
            { className: "fss-stage" },
            (function () {
              var pendingInView = visibleNoiseItems.filter(function (c) { return !c.auto_muted; });
              return h(
                "div",
                { className: "fss-file-bar" },
                h(
                  "div",
                  { style: { fontSize: 13, fontWeight: 500 } },
                  (noiseSelectedGroup === "__all__" ? "全部过滤规则" : noiseSelectedGroup) + " · " + visibleNoiseItems.length + " 条"
                ),
                pendingInView.length > 0
                  ? h(
                      "div",
                      { className: "fss-actions" },
                      h(
                        "button",
                        {
                          type: "button",
                          className: "fss-btn sm tonal",
                          onClick: function () {
                            setPendingConfirm({
                              message: "采纳并清理全部 " + pendingInView.length + " 条规则？",
                              onConfirm: function () {
                                Promise.all(
                                  pendingInView.map(function (item) {
                                    return apiPost("/api/noise/accept", { id: item.id, purge_snapshots: true }).catch(function () {});
                                  })
                                ).then(function () {
                                  flash("已批量清理 " + pendingInView.length + " 条规则", "ok");
                                  loadNoise();
                                  loadFiles();
                                  loadStatus();
                                });
                              }
                            });
                          }
                        },
                        "全部清理 " + pendingInView.length
                      ),
                      h(
                        "button",
                        {
                          type: "button",
                          className: "fss-btn sm",
                          onClick: function () {
                            setPendingConfirm({
                              message: "批量放行当前视图中全部 " + pendingInView.length + " 条候选规则？",
                              onConfirm: function () {
                                Promise.all(
                                  pendingInView.map(function (item) {
                                    return apiPost("/api/noise/dismiss", { id: item.id }).catch(function () {});
                                  })
                                ).then(function () {
                                  flash("已批量放行 " + pendingInView.length + " 条规则", "ok");
                                  loadNoise();
                                });
                              }
                            });
                          }
                        },
                        "全部放行"
                      )
                    )
                  : null
              );
            })(),
            h(
              "div",
              { className: "fss-tbl-head fss-noise-cols" },
              h("span", null, "得分"),
              h("span", null, "状态"),
              h("span", null, "路径"),
              h("span", { style: { textAlign: "right" } }, "操作")
            ),
            h(
              "div",
              { style: { flex: 1, minHeight: 0, overflowY: "auto" } },
              foldedNoiseRows.length === 0
                ? h("div", { className: "fss-empty" }, "暂无过滤规则")
                : foldedNoiseRows.map(function (row) {
                    // 单条直接展示；同目录 >=2 条自动合并为一条折叠行
                    if (row.items.length === 1) {
                      var c = row.items[0];
                      var isOpen = expandedNoiseId === c.id;
                      var decText = c.decision === "auto_muted" ? "已过滤" : c.decision === "suggest" ? "待审批" : "保护中";
                      var decColor = c.decision === "suggest" ? "var(--md-amber)" : c.decision === "auto_muted" ? "var(--md-on-surface-variant)" : "var(--md-green)";
                      return h(
                        "div",
                        { key: c.id },
                        h(
                          "div",
                          {
                            className: "fss-tbl-row fss-noise-cols",
                            style: { cursor: "pointer" },
                            onClick: function () { setExpandedNoiseId(isOpen ? "" : c.id); }
                          },
                          h("span", { className: "fss-mono", style: { fontWeight: 600, color: Number(c.score || 0) >= 75 ? "var(--md-amber)" : "var(--md-on-surface)" } }, String(c.score)),
                          h("span", { style: { fontSize: 12, fontWeight: 500, color: decColor } }, decText),
                          h(
                            "span",
                            { className: "fss-mono", style: { fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: c.pattern || c.sample_path },
                            c.pattern || c.sample_path
                          ),
                          h(
                            "div",
                            { className: "fss-actions", style: { justifyContent: "flex-end", gap: 2 }, onClick: function (e) { e.stopPropagation(); } },
                            c.auto_muted
                              ? h(
                                  "button",
                                  {
                                    type: "button",
                                    className: "fss-btn sm warn",
                                    onClick: function () {
                                      apiPost("/api/noise/revert", { pattern: c.pattern })
                                        .then(function () { flash("已撤销过滤 " + c.pattern, "ok"); loadNoise(); })
                                        .catch(function (e) { flash(e.message, "err"); });
                                    }
                                  },
                                  "撤销过滤"
                                )
                              : [
                                  h("button", { key: "acc", type: "button", className: "fss-btn sm ok", onClick: function () { apiPost("/api/noise/accept", { id: c.id, purge_snapshots: false }).then(function () { flash("已加入黑名单", "ok"); loadNoise(); }).catch(function (e) { flash(e.message, "err"); }); } }, "采纳"),
                                  h("button", { key: "prg", type: "button", className: "fss-btn sm warn", onClick: function () { apiPost("/api/noise/accept", { id: c.id, purge_snapshots: true }).then(function () { flash("已采纳并清理快照", "ok"); loadNoise(); loadFiles(); loadStatus(); }).catch(function (e) { flash(e.message, "err"); }); } }, "清理"),
                                  h("button", { key: "dis", type: "button", className: "fss-btn sm", onClick: function () { apiPost("/api/noise/dismiss", { id: c.id }).then(function () { flash("已放行", "ok"); loadNoise(); }).catch(function (e) { flash(e.message, "err"); }); } }, "放行")
                                ]
                          )
                        ),
                        isOpen
                          ? h(
                              "div",
                              { className: "fss-noise-detail" },
                              h("div", null, "进程: " + (c.process || "—") + " · 命中: " + c.hits + " 次 · 正维数: " + c.positive_dims),
                              h(
                                "div",
                                { className: "fss-mono", style: { fontSize: 11.5 } },
                                (c.reasons || []).map(function (r) {
                                  return r.dimension + " " + r.rule + " " + (r.delta > 0 ? "+" + r.delta : r.delta);
                                }).join("  ·  ")
                              )
                            )
                          : null
                      );
                    }

                    // 合并行（同目录多条规则折叠为一行）
                    var grpOpen = expandedNoiseId === row.key;
                    var grpDecText = row.auto_muted ? "已过滤" : "待审批";
                    var grpDecColor = row.auto_muted ? "var(--md-on-surface-variant)" : "var(--md-amber)";
                    return h(
                      "div",
                      { key: row.key },
                      h(
                        "div",
                        {
                          className: "fss-tbl-row fss-noise-cols",
                          style: { cursor: "pointer" },
                          onClick: function () { setExpandedNoiseId(grpOpen ? "" : row.key); }
                        },
                        h("span", { className: "fss-mono", style: { fontWeight: 600, color: row.maxScore >= 75 ? "var(--md-amber)" : "var(--md-on-surface)" } }, String(row.maxScore)),
                        h("span", { style: { fontSize: 12, fontWeight: 500, color: grpDecColor } }, grpDecText),
                        h(
                          "div",
                          { style: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 } },
                          h("span", { className: "fss-chevron" + (grpOpen ? " open" : "") }, IconChevron()),
                          h("span", { className: "fss-mono", style: { fontSize: 12, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: row.dir }, row.dir),
                          h("span", { className: "fss-row-meta" }, row.items.length + " 项")
                        ),
                        h(
                          "div",
                          { className: "fss-actions", style: { justifyContent: "flex-end", gap: 2 }, onClick: function (e) { e.stopPropagation(); } },
                          row.auto_muted
                            ? h(
                                "button",
                                {
                                  type: "button",
                                  className: "fss-btn sm warn",
                                  onClick: function () {
                                    Promise.all(row.items.map(function (it) { return apiPost("/api/noise/revert", { pattern: it.pattern }).catch(function () {}); }))
                                      .then(function () { flash("已撤销该目录 " + row.items.length + " 条过滤规则", "ok"); loadNoise(); });
                                  }
                                },
                                "全部撤销"
                              )
                            : [
                                h(
                                  "button",
                                  {
                                    key: "gacc",
                                    type: "button",
                                    className: "fss-btn sm ok",
                                    onClick: function () {
                                      Promise.all(row.items.map(function (it) { return apiPost("/api/noise/accept", { id: it.id, purge_snapshots: false }).catch(function () {}); }))
                                        .then(function () { flash("已合并采纳 " + row.items.length + " 条规则", "ok"); loadNoise(); });
                                    }
                                  },
                                  "采纳"
                                ),
                                h(
                                  "button",
                                  {
                                    key: "gprg",
                                    type: "button",
                                    className: "fss-btn sm warn",
                                    onClick: function () {
                                      Promise.all(row.items.map(function (it) { return apiPost("/api/noise/accept", { id: it.id, purge_snapshots: true }).catch(function () {}); }))
                                        .then(function () { flash("已合并采纳并清理 " + row.items.length + " 条规则", "ok"); loadNoise(); loadFiles(); loadStatus(); });
                                    }
                                  },
                                  "清理"
                                ),
                                h(
                                  "button",
                                  {
                                    key: "gdis",
                                    type: "button",
                                    className: "fss-btn sm",
                                    onClick: function () {
                                      Promise.all(row.items.map(function (it) { return apiPost("/api/noise/dismiss", { id: it.id }).catch(function () {}); }))
                                        .then(function () { flash("已合并放行 " + row.items.length + " 条规则", "ok"); loadNoise(); });
                                    }
                                  },
                                  "放行"
                                )
                              ]
                        )
                      ),
                      grpOpen
                        ? h(
                            "div",
                            { className: "fss-noise-detail" },
                            h("div", null, row.items.length + " 项 · " + row.totalHits + " 次"),
                            row.items.slice(0, 30).map(function (sub) {
                              return h(
                                "div",
                                { key: sub.id, className: "fss-mono", style: { fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                                sub.score + "分 · " + (sub.pattern || sub.sample_path)
                              );
                            }),
                            row.items.length > 30 ? h("div", null, "…以及其余 " + (row.items.length - 30) + " 项") : null
                          )
                        : null
                    );
                  })
            )
          )
        );

        /* ── Tab 3: 可读应用进程树 + 傻瓜式程序点选 + WRITE/READ 事件流 ── */
        var evFilters = [
          { id: "all", label: "全部" },
          { id: "write", label: "写入/删除" },
          { id: "read", label: "读取" },
          { id: "snapshot", label: "快照" },
          { id: "noise", label: "过滤" }
        ];

        function formatEventMeta(ev) {
          if (ev.type === "io.event") return decodeOpcode(ev.opcode);
          if (ev.type === "snapshot.created") return { label: "SNAPSHOT", color: "var(--md-green)" };
          if (ev.type === "branch.changed") return { label: "BRANCH", color: "var(--md-primary)" };
          if (ev.type === "noise.suggested") return { label: "待审过滤", color: "var(--md-amber)" };
          if (ev.type === "noise.auto_muted") return { label: "已过滤", color: "var(--md-on-surface-variant)" };
          if (ev.type === "process.changed") {
            return ev.action === "remove"
              ? { label: "进程移出", color: "var(--md-on-surface-variant)" }
              : { label: "进程接入", color: "var(--md-primary)" };
          }
          return { label: ev.type || "EVENT", color: "var(--md-on-surface-variant)" };
        }

        var procMatcher = React.useMemo(function () {
          return createTextMatcher(procSearch, procRegex);
        }, [procSearch, procRegex]);

        var filteredRunning = React.useMemo(function () {
          if (!procMatcher.active) return runningProcs;
          return runningProcs.filter(function (p) {
            return procMatcher.test(p.name) || procMatcher.test(String(p.pid));
          });
        }, [runningProcs, procMatcher]);

        function renderProcessNode(node, depth) {
          var hasKids = node.children.length > 0;
          var open = Boolean(expandedProcs[node.pid]);
          return h(
            "div",
            { key: node.pid },
            h(
              "div",
              {
                className: "fss-row",
                style: { cursor: hasKids ? "pointer" : "default" },
                title: node.name + " (PID " + node.pid + ")",
                onClick: hasKids
                  ? function () {
                      setExpandedProcs(function (prev) {
                        var next = Object.assign({}, prev);
                        next[node.pid] = !open;
                        return next;
                      });
                    }
                  : undefined
              },
              hasKids
                ? h("span", { className: "fss-chevron" + (open ? " open" : "") }, IconChevron())
                : h("span", { className: "fss-dot", style: { color: depth === 0 ? "var(--md-green)" : "var(--md-on-surface-variant)", marginLeft: 3, marginRight: 3 } }),
              h(
                "div",
                { style: { flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6 } },
                h("span", { className: "fss-row-title", style: { fontWeight: depth === 0 ? 600 : 500 } }, node.name),
                node.descCount > 0
                  ? h("span", { className: "fss-row-meta" }, "+" + node.descCount)
                  : null
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm",
                  style: { color: "var(--md-on-surface-variant)", flexShrink: 0 },
                  onClick: function (e) {
                    e.stopPropagation();
                    apiPost("/api/process/remove", { pid: node.pid })
                      .then(function () { flash("已移出 " + node.name, "ok"); loadStatus(); })
                      .catch(function (err) { flash(err.message, "err"); });
                  }
                },
                "移出"
              )
            ),
            hasKids && open
              ? h(
                  "div",
                  { className: "fss-children" },
                  node.children.map(function (child) { return renderProcessNode(child, depth + 1); })
                )
              : null
          );
        }

        var eventsPanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-rail", style: { width: railWidth } },
            h(
              "div",
              { className: "fss-rail-head" },
              h(
                "div",
                { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } },
                h("div", { style: { fontWeight: 600, fontSize: 13 } }, "监控中的程序"),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn sm" + (pickerOpen ? " tonal" : " outlined"),
                    onClick: function () {
                      var next = !pickerOpen;
                      setPickerOpen(next);
                      if (next) loadRunningProcs();
                    }
                  },
                  pickerOpen ? "完成" : "+ 添加程序"
                )
              ),
              pickerOpen
                ? h(
                    "div",
                    { className: "fss-search-wrap", style: { marginTop: 2 } },
                    h("span", { className: "fss-search-ico" }, IconSearch()),
                    h("input", {
                      type: "search",
                      className: "fss-search" + (procMatcher.invalid ? " invalid" : ""),
                      placeholder: "搜索程序…",
                      value: procSearch,
                      onChange: function (e) { setProcSearch(e.target.value); }
                    }),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-re-btn" + (procMatcher.invalid ? " invalid" : procRegex ? " active" : ""),
                        title: procMatcher.invalid ? ("正则错误: " + procMatcher.error) : "正则匹配",
                        onClick: function () { setProcRegex(!procRegex); }
                      },
                      ".*"
                    )
                  )
                : null
            ),
            pickerOpen
              ? h(
                  "div",
                  { className: "fss-rail-scroll" },
                  procSearch.trim() && !/^\d+$/.test(procSearch.trim())
                    ? h(
                        "div",
                        {
                          className: "fss-row",
                          style: { borderBottom: "1px solid var(--md-hairline)", marginBottom: 4 },
                          onClick: function () {
                            var nm = procSearch.trim();
                            apiPost("/api/process/add", { name: nm })
                              .then(function () { flash("已永久监控程序: " + nm, "ok"); setProcSearch(""); loadStatus(); loadRunningProcs(); })
                              .catch(function (e) { flash(e.message, "err"); });
                          }
                        },
                        h("span", { className: "fss-row-title", style: { color: "var(--md-primary)" } }, "+ 监控程序 \"" + procSearch.trim() + "\"")
                      )
                    : null,
                  filteredRunning.length === 0
                    ? h("div", { className: "fss-empty", style: { padding: "24px 12px" } }, "未找到匹配的运行中程序")
                    : filteredRunning.map(function (rp) {
                        return h(
                          "div",
                          { key: rp.name + "_" + rp.pid, className: "fss-row", style: { cursor: "default" } },
                          h("span", { className: "fss-row-title", title: rp.name + " · PID " + rp.pid }, rp.name),
                          rp.monitored
                            ? h("span", { className: "fss-row-meta", style: { color: "var(--md-green)" } }, "监控中")
                            : h(
                                "button",
                                {
                                  type: "button",
                                  className: "fss-btn sm tonal",
                                  onClick: function () {
                                    apiPost("/api/process/add", { name: rp.name })
                                      .then(function () { flash("已将 " + rp.name + " 加入监控白名单", "ok"); loadStatus(); loadRunningProcs(); })
                                      .catch(function (e) { flash(e.message, "err"); });
                                  }
                                },
                                "监控"
                              )
                        );
                      })
                )
              : h(
                  "div",
                  { className: "fss-rail-scroll" },
                  processTree.roots.length === 0
                    ? h("div", { className: "fss-empty", style: { padding: "24px 12px" } }, "暂无正在监控的程序")
                    : processTree.roots.map(function (root) { return renderProcessNode(root, 0); })
                )
          ),
          renderRailResizer(),
          h(
            "div",
            { className: "fss-stage" },
            h(
              "div",
              { className: "fss-file-bar" },
              h(
                "div",
                { className: "fss-actions" },
                evFilters.map(function (ef) {
                  return h(
                    "button",
                    {
                      key: ef.id,
                      type: "button",
                      className: "fss-btn sm" + (evTypeFilter === ef.id ? " tonal" : ""),
                      onClick: function () { setEvTypeFilter(ef.id); }
                    },
                    ef.label
                  );
                })
              ),
              h(
                "div",
                { className: "fss-actions" },
                evTypeFilter === "all"
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "fss-btn sm" + (showCloseEvents ? " tonal" : ""),
                        style: showCloseEvents ? undefined : { color: "var(--md-on-surface-variant)" },
                        onClick: function () { setShowCloseEvents(function (v) { return !v; }); }
                      },
                      showCloseEvents ? "隐藏 CLOSE" : "显示 CLOSE"
                    )
                  : null,
                h("button", { type: "button", className: "fss-btn sm", onClick: function () { setEvents([]); } }, "清空")
              )
            ),
            h(
              "div",
              { className: "fss-tbl-head fss-ev-cols" },
              h("span", null, "时间"),
              h("span", null, "类型"),
              h("span", null, "进程与目标路径"),
              h("span", { style: { textAlign: "right" } }, "操作")
            ),
            h(
              "div",
              { style: { flex: 1, minHeight: 0, overflowY: "auto" } },
              visibleEvents.length === 0
                ? h("div", { className: "fss-empty" }, "暂无事件")
                : visibleEvents.map(function (ev, idx) {
                    var meta = formatEventMeta(ev);
                    var procTag = ev.process ? "[" + ev.process + "] " : "";
                    var summary = ev.path
                      ? procTag + ev.path + (ev.version !== undefined ? " v" + ev.version : "")
                      : ev.pattern
                        ? ev.pattern + (ev.score !== undefined ? " · " + ev.score + "分" : "")
                        : ev.name
                          ? "程序 " + ev.name + (ev.monitored_count !== undefined ? " · 当前监控 " + ev.monitored_count + " 个进程" : "")
                          : ev.pid
                            ? "PID " + ev.pid + (ev.monitored_count !== undefined ? " · 当前监控 " + ev.monitored_count + " 个进程" : "")
                            : JSON.stringify(ev);
                    var hasSnap = Boolean(ev.path && trackedFileSet[String(ev.path).toLowerCase()]);
                    var canOpen = Boolean(ev.path && (ev.type === "snapshot.created" || hasSnap));
                    var canRevert = ev.type === "noise.auto_muted" && ev.pattern;
                    return h(
                      "div",
                      { key: idx, className: "fss-tbl-row fss-ev-cols", style: { fontSize: 12 } },
                      h("span", { className: "fss-mono", style: { color: "var(--md-on-surface-variant)" } }, formatClock(ev.timestamp || ev._ts)),
                      h("span", { className: "fss-mono", style: { color: meta.color, fontWeight: 600 } }, meta.label),
                      h("span", { className: "fss-mono", title: summary, style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, summary),
                      h(
                        "span",
                        { style: { textAlign: "right" } },
                        canOpen
                          ? h("button", { type: "button", className: "fss-btn sm", onClick: function () { setTab("snapshots"); openFile(ev.path, ""); } }, "查看")
                          : canRevert
                            ? h("button", { type: "button", className: "fss-btn sm warn", onClick: function () { apiPost("/api/noise/revert", { pattern: ev.pattern }).then(function () { flash("已撤销过滤 " + ev.pattern, "ok"); loadNoise(); }).catch(function (e) { flash(e.message, "err"); }); } }, "撤销")
                            : ""
                      )
                    );
                  })
            )
          )
        );

        /* ── Tab 4: 结构化 MD3 配置中心（左导航 + 存储与淘汰 / 过滤规则） ── */
        var settingsPanel = (function () {
          var usedBytes = Number((status.data && status.data.repo_size_bytes) || 0);
          var curMb = Number((status.data && status.data.max_repo_mb) || 0);
          var maxBytes = curMb > 0 ? curMb * 1024 * 1024 : 0;
          var pct = maxBytes > 0 ? Math.min(100, Math.max(0, Math.round((usedBytes / maxBytes) * 1000) / 10)) : 0;
          var fillCls = pct >= 90 ? "fss-meter-fill danger" : pct >= 75 ? "fss-meter-fill warn" : "fss-meter-fill";

          var updateQuotaField = function (field, value) {
            setQuotaEdit(function (prev) {
              var next = Object.assign({}, prev, { dirty: true });
              next[field] = value;
              return next;
            });
          };

          var autoMutedSet = {};
          for (var ami = 0; ami < noiseList.length; ami++) {
            if (noiseList[ami] && noiseList[ami].auto_muted && noiseList[ami].pattern) {
              autoMutedSet[String(noiseList[ami].pattern).toLowerCase()] = true;
            }
          }
          var classifyRule = function (pat) {
            var s = String(pat || "");
            var low = s.toLowerCase();
            if (autoMutedSet[low]) return "auto";
            if (s.charAt(0) === "%") return "env";
            var hasWild = s.indexOf("*") >= 0 || s.indexOf("?") >= 0;
            if (!hasWild && /^[a-zA-Z]:\\/.test(s)) return "exact";
            if (s.indexOf("\\") >= 0) return "dir";
            return "ext";
          };
          var ruleCategories = [
            { id: "all", label: "全部" },
            { id: "exact", label: "指定路径" },
            { id: "auto", label: "自动过滤" },
            { id: "dir", label: "目录通配符" },
            { id: "env", label: "系统与环境" },
            { id: "ext", label: "后缀与模式" }
          ];
          var ruleMatcher = createTextMatcher(ruleSearch, ruleRegex);
          var ruleSearched = blacklistPatterns.filter(function (pat) {
            return !ruleMatcher.active || ruleMatcher.test(pat);
          });
          var ruleCatCounts = { all: ruleSearched.length, exact: 0, auto: 0, dir: 0, env: 0, ext: 0 };
          for (var rci = 0; rci < ruleSearched.length; rci++) {
            ruleCatCounts[classifyRule(ruleSearched[rci])]++;
          }
          var visibleBlacklistRules = ruleCat === "all"
            ? ruleSearched
            : ruleSearched.filter(function (pat) { return classifyRule(pat) === ruleCat; });

          var submitNewRule = function () {
            var p = newRuleInput.trim();
            if (!p) return;
            apiPost("/api/blacklist/add", { pattern: p, purge_snapshots: true })
              .then(function (r) {
                setNewRuleInput("");
                flash("已添加过滤规则 " + p + (r.purged_count ? ("，清理 " + r.purged_count + " 项") : ""), "ok");
                loadBlacklist();
                loadNoise();
                loadFiles();
                loadTimeline();
                loadStatus();
              })
              .catch(function (err) { flash("添加失败: " + err.message, "err"); });
          };

          var storageSettingsStage = h(
            "div",
            { className: "fss-overview", style: { maxWidth: 720 } },
            h(
              "div",
              { className: "fss-ov-head" },
              h("h2", { className: "fss-ov-title" }, "存储与淘汰")
            ),
            h(
              "div",
              { className: "fss-cfg-group" },
              h("div", { className: "fss-cfg-group-title" }, "存储空间"),
              h(
                "div",
                { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" } },
                h("span", { style: { fontSize: 15, fontWeight: 500, fontVariantNumeric: "tabular-nums" } }, "已用 " + formatBytes(usedBytes)),
                h(
                  "div",
                  { className: "fss-actions", style: { gap: 10 } },
                  h("span", { style: { fontSize: 13.5, color: "var(--md-on-surface-variant)", fontVariantNumeric: "tabular-nums" } }, curMb > 0 ? ("上限 " + formatBytes(maxBytes)) : "不限容量"),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "fss-btn sm" + (usageOpen ? " tonal" : ""),
                      onClick: function () {
                        var next = !usageOpen;
                        setUsageOpen(next);
                        if (next) loadStorageUsage();
                      }
                    },
                    usageOpen ? "收起分布" : "空间分布"
                  )
                )
              ),
              maxBytes > 0
                ? h("div", { className: "fss-meter" }, h("div", { className: fillCls, style: { width: pct + "%" } }))
                : h("div", { style: { height: 14 } }),
              usageOpen
                ? h(
                    "div",
                    { className: "fss-usage-box" },
                    h(
                      "div",
                      { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 } },
                      h(
                        "div",
                        { className: "fss-actions", style: { gap: 4 } },
                        h("button", { type: "button", className: "fss-btn sm" + (usageMode === "dirs" ? " tonal" : ""), onClick: function () { setUsageMode("dirs"); } }, "按目录"),
                        h("button", { type: "button", className: "fss-btn sm" + (usageMode === "files" ? " tonal" : ""), onClick: function () { setUsageMode("files"); } }, "按文件")
                      ),
                      h("span", { style: { fontSize: 12, color: "var(--md-on-surface-variant)" } }, usageData.loading ? "扫描中…" : ("共 " + (usageMode === "dirs" ? usageData.dirs.length : usageData.files.length) + " 项"))
                    ),
                    (function () {
                      var list = usageMode === "dirs" ? usageData.dirs : usageData.files;
                      var maxItem = list.length > 0 ? Math.max(1, Number(list[0].bytes || 1)) : 1;
                      if (usageData.loading && list.length === 0) {
                        return h("div", { className: "fss-empty", style: { padding: "16px 0" } }, "正在统计空间占用…");
                      }
                      if (list.length === 0) {
                        return h("div", { className: "fss-empty", style: { padding: "16px 0" } }, "仓库为空");
                      }
                      return h(
                        "div",
                        { style: { maxHeight: 260, overflowY: "auto" } },
                        list.slice(0, 20).map(function (it) {
                          var key = usageMode === "dirs" ? it.dir : it.path;
                          var label = usageMode === "dirs" ? it.dir.replace(/^[A-Za-z]:\\Users\\[^\\]+\\/i, "~\\") : it.name;
                          var sub = usageMode === "dirs" ? (it.file_count + " 个文件") : it.dir.replace(/^[A-Za-z]:\\Users\\[^\\]+\\/i, "~\\");
                          var barPct = Math.max(4, Math.round((Number(it.bytes || 0) / maxItem) * 100));
                          return h(
                            "div",
                            { key: key, className: "fss-usage-row" },
                            h(
                              "div",
                              { style: { flex: 1, minWidth: 0 } },
                              h("div", { className: "fss-mono", style: { fontSize: 12.5, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: key }, label),
                              h("div", { className: "fss-mono", style: { fontSize: 11.5, color: "var(--md-on-surface-variant)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: sub }, sub)
                            ),
                            h("div", { className: "fss-usage-bar" }, h("i", { style: { width: barPct + "%" } })),
                            h("span", { className: "fss-mono", style: { fontSize: 12, minWidth: 70, textAlign: "right", fontVariantNumeric: "tabular-nums" } }, formatBytes(it.bytes)),
                            h(
                              "button",
                              {
                                type: "button",
                                className: "fss-btn sm danger",
                                onClick: function () {
                                  var ep = usageMode === "dirs" ? "/api/folder/delete" : "/api/file/delete";
                                  setPendingConfirm({
                                    message: "确认清理 \"" + label + "\" 的全部快照记录？",
                                    onConfirm: function () {
                                      apiPost(ep, { path: key })
                                        .then(function () {
                                          flash("已清理 " + label, "ok");
                                          loadStorageUsage();
                                          loadStatus();
                                          loadFiles();
                                          loadTimeline();
                                        })
                                        .catch(function (err) { flash("清理失败: " + err.message, "err"); });
                                    }
                                  });
                                }
                              },
                              "清理"
                            )
                          );
                        })
                      );
                    })()
                  )
                : null,
              h(
                "div",
                { className: "fss-cfg-list" },
                h(
                  "div",
                  { className: "fss-cfg-row" },
                  repoEdit.editing
                    ? h(
                        "div",
                        { className: "fss-actions", style: { flex: 1, minWidth: 280, gap: 8 } },
                        h("span", { className: "fss-cfg-label" }, "快照仓库"),
                        h("input", {
                          type: "text",
                          className: "fss-input fss-mono",
                          style: { flex: 1, minWidth: 200 },
                          placeholder: "D:\\fssentry\\repo",
                          value: repoEdit.value,
                          onChange: function (e) { setRepoEdit({ editing: true, value: e.target.value }); }
                        }),
                        h(
                          "button",
                          {
                            type: "button",
                            className: "fss-btn sm outlined",
                            onClick: function () {
                              apiPost("/api/repo/pick", { initial_path: repoEdit.value })
                                .then(function (r) { if (r && !r.cancelled && r.path) setRepoEdit({ editing: true, value: r.path }); })
                                .catch(function (e) { flash(e.message, "err"); });
                            }
                          },
                          "浏览"
                        ),
                        h(
                          "button",
                          {
                            type: "button",
                            className: "fss-btn sm filled",
                            disabled: !repoEdit.value.trim(),
                            onClick: function () {
                              apiPost("/api/config/repo", { repo_path: repoEdit.value.trim(), migrate: true, delete_old: true })
                                .then(function (r) {
                                  setRepoEdit({ editing: false, value: r.repo_path });
                                  flash("已切换至 " + r.repo_path, "ok");
                                  setSelectedFile("");
                                  loadStatus();
                                  loadFiles();
                                  if (usageOpen) loadStorageUsage();
                                })
                                .catch(function (e) { flash("修改仓库路径失败: " + e.message, "err"); });
                            }
                          },
                          "切换"
                        ),
                        h("button", { type: "button", className: "fss-btn sm", onClick: function () { setRepoEdit({ editing: false, value: "" }); } }, "取消")
                      )
                    : [
                        h("div", { key: "lbl", className: "fss-cfg-label" }, "快照仓库"),
                        h(
                          "div",
                          { key: "val", className: "fss-cfg-ctrl", style: { minWidth: 0, maxWidth: "74%" } },
                          h("span", { className: "fss-mono", style: { fontSize: 13.5, color: "var(--md-on-surface-variant)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: (status.data && status.data.repo_path) || "" }, (status.data && status.data.repo_path) || "—"),
                          h(
                            "button",
                            {
                              type: "button",
                              className: "fss-btn sm",
                              onClick: function () {
                                apiPost("/api/repo/open", {})
                                  .catch(function (e) { flash("打开目录失败: " + e.message, "err"); });
                              }
                            },
                            "打开"
                          ),
                          h(
                            "button",
                            {
                              type: "button",
                              className: "fss-btn sm outlined",
                              onClick: function () { setRepoEdit({ editing: true, value: (status.data && status.data.repo_path) || "" }); }
                            },
                            "修改"
                          )
                        )
                      ]
                )
              )
            ),
            h(
              "div",
              { className: "fss-cfg-group" },
              h("div", { className: "fss-cfg-group-title" }, "淘汰策略"),
              h(
                "div",
                { className: "fss-cfg-list" },
                h(
                  "div",
                  { className: "fss-cfg-row" },
                  h("span", { className: "fss-cfg-label" }, "容量上限"),
                  h(
                    "div",
                    { className: "fss-cfg-ctrl" },
                    h("input", {
                      type: "number",
                      min: "0",
                      className: "fss-input fss-mono",
                      style: { width: 112, textAlign: "right" },
                      value: quotaEdit.max_repo_mb,
                      onChange: function (e) { updateQuotaField("max_repo_mb", e.target.value); }
                    }),
                    h("span", { className: "fss-cfg-unit" }, "MB")
                  )
                ),
                h(
                  "div",
                  { className: "fss-cfg-row" },
                  h("span", { className: "fss-cfg-label" }, "单文件体积上限"),
                  h(
                    "div",
                    { className: "fss-cfg-ctrl" },
                    h("input", {
                      type: "number",
                      min: "0",
                      className: "fss-input fss-mono",
                      style: { width: 112, textAlign: "right" },
                      value: quotaEdit.max_file_mb,
                      onChange: function (e) { updateQuotaField("max_file_mb", e.target.value); }
                    }),
                    h("span", { className: "fss-cfg-unit" }, "MB")
                  )
                ),
                h(
                  "div",
                  { className: "fss-cfg-row" },
                  h("span", { className: "fss-cfg-label" }, "保留天数"),
                  h(
                    "div",
                    { className: "fss-cfg-ctrl" },
                    h("input", {
                      type: "number",
                      min: "0",
                      className: "fss-input fss-mono",
                      style: { width: 112, textAlign: "right" },
                      value: quotaEdit.max_age_days,
                      onChange: function (e) { updateQuotaField("max_age_days", e.target.value); }
                    }),
                    h("span", { className: "fss-cfg-unit" }, "天")
                  )
                ),
                h(
                  "div",
                  { className: "fss-cfg-row" },
                  h("span", { className: "fss-cfg-label" }, "单文件版本上限"),
                  h(
                    "div",
                    { className: "fss-cfg-ctrl" },
                    h("input", {
                      type: "number",
                      min: "0",
                      className: "fss-input fss-mono",
                      style: { width: 112, textAlign: "right" },
                      value: quotaEdit.max_versions,
                      onChange: function (e) { updateQuotaField("max_versions", e.target.value); }
                    }),
                    h("span", { className: "fss-cfg-unit" }, "版")
                  )
                ),
                h(
                  "div",
                  { className: "fss-cfg-row" },
                  h("span", { className: "fss-cfg-label" }, "压缩保留版本"),
                  h(
                    "div",
                    { className: "fss-cfg-ctrl" },
                    h("input", {
                      type: "number",
                      min: "1",
                      className: "fss-input fss-mono",
                      style: { width: 112, textAlign: "right" },
                      value: quotaEdit.rebase_keep,
                      onChange: function (e) { updateQuotaField("rebase_keep", e.target.value); }
                    }),
                    h("span", { className: "fss-cfg-unit" }, "版")
                  )
                )
              ),
              h(
                "div",
                { className: "fss-actions", style: { justifyContent: "flex-end", marginTop: 18, gap: 10 } },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn outlined",
                    onClick: function () {
                      apiPost("/api/storage/prune", {})
                        .then(function (r) {
                          var freed = Math.max(0, Number(r.bytes_before || 0) - Number(r.bytes_after || 0));
                          var touched = Number(r.expired_deleted || 0) + Number(r.rebased_files || 0) + Number(r.evicted_deleted || 0);
                          flash(touched > 0 || freed > 0 ? ("清理完成，释放 " + formatBytes(freed)) : "当前未超限，无需清理", "ok");
                          loadStatus();
                          loadFiles();
                          loadTimeline();
                        })
                        .catch(function (e) { flash("清理失败: " + e.message, "err"); });
                    }
                  },
                  "立即清理"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn filled",
                    onClick: function () {
                      apiPost("/api/config/quota", {
                        max_repo_mb: Math.max(0, Number.parseInt(quotaEdit.max_repo_mb, 10) || 0),
                        max_file_mb: Math.max(0, Number.parseInt(quotaEdit.max_file_mb, 10) || 0),
                        max_age_days: Math.max(0, Number.parseInt(quotaEdit.max_age_days, 10) || 0),
                        max_versions: Math.max(0, Number.parseInt(quotaEdit.max_versions, 10) || 0),
                        rebase_keep: Math.max(1, Number.parseInt(quotaEdit.rebase_keep, 10) || 1)
                      })
                        .then(function (r) {
                          setQuotaEdit(function (prev) { return Object.assign({}, prev, { dirty: false }); });
                          var freed = Math.max(0, Number(r.bytes_before || 0) - Number(r.bytes_after || 0));
                          flash(freed > 0 ? ("策略已保存，释放 " + formatBytes(freed)) : "策略已保存", "ok");
                          loadStatus();
                          loadFiles();
                          loadTimeline();
                        })
                        .catch(function (e) { flash("保存失败: " + e.message, "err"); });
                    }
                  },
                  "保存策略"
                )
              )
            )
          );

          var ignoreGitOn = Boolean(status.data && status.data.ignore_git_repos);
          var rulesSettingsStage = h(
            "div",
            { className: "fss-stage" },
            h(
              "div",
              { className: "fss-file-bar", style: { paddingTop: 12, paddingBottom: 12 } },
              h("span", { style: { fontSize: 14, fontWeight: 500, color: "var(--md-on-surface)" } }, "忽略 Git 仓库"),
              h("button", {
                type: "button",
                role: "switch",
                "aria-checked": ignoreGitOn ? "true" : "false",
                className: "fss-switch" + (ignoreGitOn ? " on" : ""),
                onClick: function () {
                  var nextVal = !ignoreGitOn;
                  apiPost("/api/config/quota", { ignore_git_repos: nextVal })
                    .then(function () {
                      flash(nextVal ? "已开启忽略 Git 仓库" : "已关闭忽略 Git 仓库", "ok");
                      loadStatus();
                    })
                    .catch(function (err) { flash("保存失败: " + err.message, "err"); });
                }
              })
            ),
            h(
              "div",
              { className: "fss-file-bar" },
              h(
                "div",
                { className: "fss-actions", style: { flex: 1, minWidth: 220, maxWidth: 320 } },
                h(
                  "div",
                  { className: "fss-search-wrap", style: { width: "100%" } },
                  h("span", { className: "fss-search-ico" }, IconSearch()),
                  h("input", {
                    type: "search",
                    className: "fss-search" + (ruleMatcher.invalid ? " invalid" : ""),
                    placeholder: "搜索过滤规则…",
                    value: ruleSearch,
                    onChange: function (e) { setRuleSearch(e.target.value); }
                  }),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "fss-re-btn" + (ruleMatcher.invalid ? " invalid" : ruleRegex ? " active" : ""),
                      title: ruleMatcher.invalid ? ("正则错误: " + ruleMatcher.error) : "正则匹配",
                      onClick: function () { setRuleRegex(!ruleRegex); }
                    },
                    ".*"
                  )
                )
              ),
              h(
                "div",
                { className: "fss-actions", style: { flex: 1, maxWidth: 440, justifyContent: "flex-end" } },
                h("input", {
                  type: "text",
                  className: "fss-input fss-mono",
                  style: { flex: 1, minWidth: 180 },
                  placeholder: "添加路径或通配符，如 D:\\tmp\\* 或 *.log",
                  value: newRuleInput,
                  onChange: function (e) { setNewRuleInput(e.target.value); },
                  onKeyDown: function (e) { if (e.key === "Enter") submitNewRule(); }
                }),
                h(
                  "button",
                  { type: "button", className: "fss-btn sm tonal", disabled: !newRuleInput.trim(), onClick: submitNewRule },
                  "添加"
                )
              )
            ),
            h(
              "div",
              { className: "fss-file-bar", style: { paddingTop: 7, paddingBottom: 7, background: "var(--md-surface-low)" } },
              h(
                "div",
                { className: "fss-actions", style: { gap: 4, flexWrap: "wrap" } },
                ruleCategories.map(function (cat) {
                  return h(
                    "button",
                    {
                      key: cat.id,
                      type: "button",
                      className: "fss-btn sm" + (ruleCat === cat.id ? " tonal" : ""),
                      onClick: function () { setRuleCat(cat.id); }
                    },
                    cat.label + " " + (ruleCatCounts[cat.id] || 0)
                  );
                })
              )
            ),
            h(
              "div",
              { className: "fss-tbl-head fss-rule-cols" },
              h("span", null, "规则路径"),
              h("span", { style: { textAlign: "right" } }, "操作")
            ),
            h(
              "div",
              { style: { flex: 1, minHeight: 0, overflowY: "auto" } },
              visibleBlacklistRules.length === 0
                ? h("div", { className: "fss-empty" }, "暂无匹配规则")
                : visibleBlacklistRules.map(function (pat) {
                    var isEd = editingRule.orig === pat;
                    var saveEdit = function () {
                      var nextPat = editingRule.value.trim();
                      if (!nextPat) return;
                      if (nextPat.toLowerCase() === pat.toLowerCase()) {
                        setEditingRule({ orig: "", value: "" });
                        return;
                      }
                      apiPost("/api/blacklist/update", { old_pattern: pat, new_pattern: nextPat, purge_snapshots: false })
                        .then(function () {
                          setEditingRule({ orig: "", value: "" });
                          flash("已更新规则 " + nextPat, "ok");
                          loadBlacklist();
                          loadNoise();
                        })
                        .catch(function (err) { flash("修改失败: " + err.message, "err"); });
                    };
                    return h(
                      "div",
                      { key: pat, className: "fss-tbl-row fss-rule-cols" },
                      isEd
                        ? h("input", {
                            type: "text",
                            className: "fss-input fss-mono",
                            style: { width: "100%", height: 28, fontSize: 12.5 },
                            autoFocus: true,
                            value: editingRule.value,
                            onChange: function (e) { setEditingRule({ orig: pat, value: e.target.value }); },
                            onKeyDown: function (e) {
                              if (e.key === "Enter") saveEdit();
                              else if (e.key === "Escape") setEditingRule({ orig: "", value: "" });
                            }
                          })
                        : h("span", { className: "fss-mono", style: { fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: pat }, pat),
                      h(
                        "div",
                        { className: "fss-actions", style: { justifyContent: "flex-end", gap: 4 } },
                        isEd
                          ? [
                              h("button", { key: "sv", type: "button", className: "fss-btn sm tonal", disabled: !editingRule.value.trim(), onClick: saveEdit }, "保存"),
                              h("button", { key: "cn", type: "button", className: "fss-btn sm", onClick: function () { setEditingRule({ orig: "", value: "" }); } }, "取消")
                            ]
                          : [
                              h(
                                "button",
                                {
                                  key: "ed",
                                  type: "button",
                                  className: "fss-btn sm",
                                  onClick: function () { setEditingRule({ orig: pat, value: pat }); }
                                },
                                "修改"
                              ),
                              h(
                                "button",
                                {
                                  key: "rm",
                                  type: "button",
                                  className: "fss-btn sm warn",
                                  onClick: function () {
                                    apiPost("/api/noise/revert", { pattern: pat })
                                      .then(function () {
                                        flash("已移除规则 " + pat, "ok");
                                        loadBlacklist();
                                        loadNoise();
                                      })
                                      .catch(function (err) { flash("移除失败: " + err.message, "err"); });
                                  }
                                },
                                "移除"
                              )
                            ]
                      )
                    );
                  })
            )
          );

          return h(
            "div",
            { className: "fss-body" },
            h(
              "div",
              { className: "fss-rail", style: { width: 224 } },
              h(
                "div",
                { className: "fss-rail-scroll", style: { padding: "14px 12px" } },
                h(
                  "div",
                  {
                    className: "fss-cfg-nav" + (settingsTab === "storage" ? " active" : ""),
                    onClick: function () { setSettingsTab("storage"); loadStatus(); }
                  },
                  h("span", null, "存储与淘汰")
                ),
                h(
                  "div",
                  {
                    className: "fss-cfg-nav" + (settingsTab === "rules" ? " active" : ""),
                    onClick: function () { setSettingsTab("rules"); loadBlacklist(); }
                  },
                  h("span", null, "过滤规则"),
                  h("span", { className: "fss-cfg-nav-num" }, String(blacklistPatterns.length))
                )
              )
            ),
            settingsTab === "rules"
              ? rulesSettingsStage
              : h("div", { className: "fss-stage" }, storageSettingsStage)
          );
        })();

        return h(
          "div",
          { className: "fss-root" },
          topBar,
          noticeBar,
          confirmBar,
          tab === "snapshots" ? snapshotsPanel : tab === "noise" ? noisePanel : tab === "events" ? eventsPanel : settingsPanel
        );
      };
    }

    exports.inject = ["slots"];
    exports.apply = function apply(ctx) {
      var layoutService = null;
      if (typeof ctx.inject === "function") {
        ctx.inject(["layout"], function (sub) {
          layoutService = sub.layout;
        });
      }

      ctx.slots.inject("main", function () {
        return ctx.slots.register(
          { name: "main", key: PANEL_ID },
          createNativeFssentryPage({ showTitle: true })
        );
      });

      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 20,
            label: function () { return "变更历史"; }
          },
          FssentrySidebarIcon
        );
      });

      ctx.slots.inject("plugins.bundle.config", function () {
        return ctx.slots.register(
          { name: "plugins.bundle.config", key: "dsh-plugin-fssentry" },
          createPluginConfigCard(function () { return layoutService; })
        );
      });

      ctx.slots.inject("conversation.view", function () {
        return ctx.slots.register(
          {
            name: "conversation.view",
            id: "fssentry-snapshots",
            order: 40,
            label: function () { return "变更历史"; }
          },
          createNativeFssentryPage({ showTitle: false })
        );
      });
    };

    return module.exports;
  }
});
