/**
 * @file dsh-client.js
 * @description DeepSeek Harness 桌面端原生 React UI 插件 — 结构化 Material Design 3 (MD3) 控制台
 *              - 零 iframe、无需外部浏览器，原生渲染在 DSH 桌面端 React DOM 树内
 *              - 左侧导航栏一级入口（sidebar.panellist + main）：一键进入全宽结构化控制台
 *              - 文件快照：智能路径压缩目录树 + 多版本/隐藏系统目录筛选 + 面包屑路径栏 + 宽屏行级 Diff
 *              - 噪声治理：顶部 KPI 概览 + 左侧按进程/按目录分组导航 + 右侧结构化规则列表
 *              - 实时事件与进程：左侧监控进程树管理 + 右侧可按类型筛选的事件流表格
 */
window.__ModuleLoader__.load({
  id: "dsh-plugin-fssentry",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");
    var h = React.createElement;

    var PANEL_ID = "fssentry";
    var STYLE_ATTR = "data-fssentry-md3-structured-ui";
    var MD3_CSS = [
      ".fss-root{",
      "  --md-seed:#4263eb;",
      "  --md-primary:#3b5bdb;",
      "  --md-on-primary:#ffffff;",
      "  --md-surface:var(--dsw-alias-bg-base,var(--bg-base,#fbfbff));",
      "  --md-on-surface:var(--dsw-alias-text-primary,var(--dsw-alias-label-primary,#1a1c22));",
      "  --md-on-surface-variant:var(--dsw-alias-text-secondary,var(--dsw-alias-label-secondary,#5a5f70));",
      "  --md-surface-lowest:var(--dsw-alias-bg-base,#ffffff);",
      "  --md-surface-low:color-mix(in srgb,var(--md-seed) 3.2%,var(--md-surface));",
      "  --md-surface-container:color-mix(in srgb,var(--md-seed) 6.2%,var(--md-surface));",
      "  --md-surface-high:color-mix(in srgb,var(--md-seed) 10%,var(--md-surface));",
      "  --md-primary-container:color-mix(in srgb,var(--md-seed) 15%,var(--md-surface));",
      "  --md-secondary-container:color-mix(in srgb,var(--md-seed) 13%,var(--md-surface));",
      "  --md-on-secondary-container:#2f49b8;",
      "  --md-outline-variant:color-mix(in srgb,currentColor 11%,transparent);",
      "  --md-outline:color-mix(in srgb,currentColor 22%,transparent);",
      "  --md-green:#146c2e;--md-green-container:rgba(20,108,46,0.12);",
      "  --md-red:#b3261e;--md-red-container:rgba(179,38,30,0.11);",
      "  --md-amber:#b45309;--md-amber-container:rgba(180,83,9,0.13);",
      "  --md-ease:cubic-bezier(0.2,0,0,1);",
      "  display:flex;flex-direction:column;width:100%;height:100%;min-height:0;min-width:0;",
      "  color:var(--md-on-surface);background:var(--md-surface);",
      "  font-family:'Roboto','Segoe UI','PingFang SC','Microsoft YaHei',system-ui,-apple-system,sans-serif;",
      "  font-size:13px;box-sizing:border-box;",
      "}",
      "[data-theme='dark'] .fss-root,.dark .fss-root,[data-color-scheme='dark'] .fss-root{",
      "  --md-seed:#8ea7ff;--md-primary:#9fb5ff;--md-on-primary:#102057;--md-on-secondary-container:#c7d4ff;",
      "  --md-green:#74d99f;--md-green-container:rgba(116,217,159,0.14);",
      "  --md-red:#ff8a80;--md-red-container:rgba(255,138,128,0.14);",
      "  --md-amber:#f6b756;--md-amber-container:rgba(246,183,86,0.15);",
      "}",
      ".fss-root *{box-sizing:border-box;}",

      /* MD3 Top App Bar */
      ".fss-appbar{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 20px 12px;flex-wrap:wrap;flex-shrink:0;}",
      ".fss-appbar-left{display:flex;align-items:center;gap:14px;flex-wrap:wrap;min-width:0;}",
      ".fss-brand-tile{width:36px;height:36px;border-radius:12px;background:var(--md-primary-container);color:var(--md-primary);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}",
      ".fss-title{margin:0;font-size:19px;font-weight:600;letter-spacing:-0.015em;line-height:1.2;}",

      /* MD3 Outlined Segmented Button */
      ".fss-seg{display:inline-flex;align-items:stretch;border:1px solid var(--md-outline);border-radius:9999px;overflow:hidden;background:var(--md-surface-lowest);flex-shrink:0;}",
      ".fss-seg-btn{border:none;border-right:1px solid var(--md-outline);background:transparent;color:var(--md-on-surface);height:36px;padding:0 15px;font:inherit;font-size:13px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:7px;transition:background .16s var(--md-ease),color .16s var(--md-ease);white-space:nowrap;}",
      ".fss-seg-btn:last-child{border-right:none;}",
      ".fss-seg-btn:hover:not(.active){background:var(--md-surface-container);}",
      ".fss-seg-btn.active{background:var(--md-secondary-container);color:var(--md-on-secondary-container);font-weight:600;}",
      ".fss-seg.sm .fss-seg-btn{height:30px;padding:0 11px;font-size:12px;}",

      /* MD3 Badges & Chips */
      ".fss-badge{font-size:11px;min-width:20px;height:20px;padding:0 6px;border-radius:9999px;background:var(--md-surface-high);color:var(--md-on-surface-variant);font-weight:600;display:inline-flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums;flex-shrink:0;}",
      ".fss-seg-btn.active .fss-badge{background:var(--md-primary);color:var(--md-on-primary);}",
      ".fss-badge.warn{background:var(--md-amber-container);color:var(--md-amber);}",
      ".fss-badge.live{background:var(--md-green-container);color:var(--md-green);}",
      ".fss-badge.err{background:var(--md-red-container);color:var(--md-red);}",
      ".fss-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}",
      ".fss-chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border-radius:9999px;font-size:12px;font-weight:500;background:var(--md-surface-container);color:var(--md-on-surface-variant);white-space:nowrap;border:1px solid transparent;transition:background .15s var(--md-ease),border-color .15s var(--md-ease);}",
      ".fss-chip.online{background:var(--md-green-container);color:var(--md-green);}",
      ".fss-chip.offline{background:var(--md-red-container);color:var(--md-red);}",
      ".fss-chip.filter{cursor:pointer;background:transparent;border-color:var(--md-outline);color:var(--md-on-surface);height:28px;padding:0 10px;font-size:12px;}",
      ".fss-chip.filter:hover{background:var(--md-surface-container);}",
      ".fss-chip.filter.active{background:var(--md-secondary-container);border-color:transparent;color:var(--md-on-secondary-container);font-weight:600;}",
      ".fss-dot{width:8px;height:8px;border-radius:50%;background:currentColor;flex-shrink:0;}",

      /* MD3 Buttons */
      ".fss-btn{border:1px solid var(--md-outline);background:transparent;color:var(--md-on-surface);height:34px;padding:0 14px;border-radius:9999px;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:background .15s var(--md-ease),box-shadow .15s var(--md-ease),transform .1s var(--md-ease);white-space:nowrap;}",
      ".fss-btn:hover:not(:disabled){background:var(--md-surface-container);}",
      ".fss-btn:active:not(:disabled){transform:scale(0.98);}",
      ".fss-btn:disabled{opacity:.38;cursor:not-allowed;}",
      ".fss-btn.sm{height:28px;padding:0 11px;font-size:12px;}",
      ".fss-btn.icon{width:30px;height:30px;padding:0;border-color:transparent;color:var(--md-on-surface-variant);}",
      ".fss-btn.icon:hover{background:var(--md-surface-high);color:var(--md-on-surface);}",
      ".fss-btn.tonal{background:var(--md-secondary-container);border-color:transparent;color:var(--md-on-secondary-container);}",
      ".fss-btn.tonal:hover:not(:disabled){background:var(--md-primary-container);}",
      ".fss-btn.filled{background:var(--md-primary);border-color:transparent;color:var(--md-on-primary);}",
      ".fss-btn.filled:hover:not(:disabled){box-shadow:0 2px 8px rgba(66,99,235,0.34);filter:brightness(1.05);}",
      ".fss-btn.ok{background:var(--md-green-container);border-color:transparent;color:var(--md-green);}",
      ".fss-btn.warn{background:var(--md-amber-container);border-color:transparent;color:var(--md-amber);}",
      ".fss-btn.text-danger{background:transparent;border-color:transparent;color:var(--md-red);}",
      ".fss-btn.text-danger:hover:not(:disabled){background:var(--md-red-container);}",

      /* MD3 Search & Inputs */
      ".fss-search-wrap{position:relative;display:flex;align-items:center;flex:1;min-width:0;}",
      ".fss-search-ico{position:absolute;left:12px;color:var(--md-on-surface-variant);pointer-events:none;display:inline-flex;}",
      ".fss-search{width:100%;height:36px;border-radius:9999px;border:1px solid transparent;background:var(--md-surface-high);color:var(--md-on-surface);padding:0 12px 0 36px;font:inherit;font-size:12.5px;outline:none;transition:background .15s var(--md-ease),border-color .15s var(--md-ease),box-shadow .15s var(--md-ease);}",
      ".fss-search:focus{background:var(--md-surface-lowest);border-color:var(--md-primary);box-shadow:0 0 0 2px var(--md-primary-container);}",
      ".fss-input,.fss-select{height:32px;border-radius:9999px;background:var(--md-surface-high);color:var(--md-on-surface);border:1px solid transparent;padding:0 12px;font:inherit;font-size:12px;outline:none;min-width:0;}",
      ".fss-input:focus,.fss-select:focus{border-color:var(--md-primary);background:var(--md-surface-lowest);}",

      /* MD3 Banners */
      ".fss-banner{margin:0 20px 10px;padding:9px 16px;border-radius:16px;font-size:12.5px;display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--md-surface-container);flex-shrink:0;}",
      ".fss-banner.ok{background:var(--md-green-container);color:var(--md-green);}",
      ".fss-banner.err{background:var(--md-red-container);color:var(--md-red);}",
      ".fss-banner.warn{background:var(--md-amber-container);color:var(--md-amber);}",

      /* Structured Layouts */
      ".fss-body{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden;}",
      ".fss-grid{display:grid;grid-template-columns:316px 234px minmax(0,1fr);gap:12px;padding:0 20px 18px;flex:1;min-height:0;min-width:0;overflow:hidden;}",
      ".fss-split{display:grid;grid-template-columns:288px minmax(0,1fr);gap:12px;padding:0 20px 18px;flex:1;min-height:0;min-width:0;overflow:hidden;}",
      "@media (max-width:1060px){.fss-grid{grid-template-columns:260px 200px minmax(0,1fr);gap:10px;padding:0 14px 14px;}.fss-split{grid-template-columns:240px minmax(0,1fr);}}",
      "@media (max-width:760px){.fss-grid{grid-template-columns:1fr;grid-template-rows:220px 180px minmax(0,1fr);}.fss-split{grid-template-columns:1fr;grid-template-rows:200px minmax(0,1fr);}}",

      ".fss-pane{display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--md-surface-low);border:1px solid var(--md-outline-variant);border-radius:20px;overflow:hidden;}",
      ".fss-pane-head{padding:12px 14px 10px;flex-shrink:0;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid var(--md-outline-variant);}",
      ".fss-pane-head-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}",
      ".fss-pane-title{font-size:13px;font-weight:600;letter-spacing:0.01em;}",
      ".fss-scroll{flex:1;min-height:0;overflow-y:auto;padding:8px;}",

      /* Directory Tree Styles */
      ".fss-tree-dir{display:flex;align-items:center;gap:6px;padding:7px 9px;border-radius:12px;cursor:pointer;user-select:none;transition:background .13s var(--md-ease);margin-top:2px;}",
      ".fss-tree-dir:hover{background:var(--md-surface-container);}",
      ".fss-tree-dir-name{font-size:12.5px;font-weight:600;color:var(--md-on-surface);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0;}",
      ".fss-tree-file{display:flex;align-items:center;gap:7px;padding:7px 10px;border-radius:12px;cursor:pointer;margin-bottom:2px;transition:background .13s var(--md-ease);}",
      ".fss-tree-file:hover{background:var(--md-surface-container);}",
      ".fss-tree-file.active{background:var(--md-secondary-container);}",
      ".fss-tree-file.active .fss-tree-file-name{color:var(--md-on-secondary-container);font-weight:600;}",
      ".fss-tree-file-name{font-size:12.5px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0;}",
      ".fss-tree-chevron{color:var(--md-on-surface-variant);display:inline-flex;transition:transform .15s var(--md-ease);flex-shrink:0;}",
      ".fss-tree-chevron.open{transform:rotate(90deg);}",
      ".fss-tree-folder-ico{color:var(--md-primary);display:inline-flex;flex-shrink:0;opacity:.88;}",
      ".fss-tree-file-ico{color:var(--md-on-surface-variant);display:inline-flex;flex-shrink:0;opacity:.75;}",
      ".fss-tree-guide{margin-left:13px;padding-left:10px;border-left:1px solid var(--md-outline-variant);}",

      /* Flat List & Nav Group Items */
      ".fss-item{padding:9px 12px;border-radius:14px;cursor:pointer;margin-bottom:3px;transition:background .13s var(--md-ease);}",
      ".fss-item:hover{background:var(--md-surface-container);}",
      ".fss-item.active{background:var(--md-secondary-container);}",
      ".fss-item.active .fss-item-title{color:var(--md-on-secondary-container);font-weight:600;}",
      ".fss-item-top{display:flex;justify-content:space-between;align-items:center;gap:8px;min-width:0;}",
      ".fss-item-title{font-weight:500;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".fss-item-sub{font-size:11.5px;color:var(--md-on-surface-variant);font-family:'Cascadia Code',ui-monospace,SFMono-Regular,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px;}",

      /* Version Timeline */
      ".fss-ver-list{position:relative;}",
      ".fss-ver-item{position:relative;padding:9px 11px 9px 28px;border-radius:14px;cursor:pointer;margin-bottom:3px;transition:background .13s var(--md-ease);}",
      ".fss-ver-item:hover{background:var(--md-surface-container);}",
      ".fss-ver-item.active{background:var(--md-secondary-container);}",
      ".fss-ver-item::after{content:'';position:absolute;left:13px;top:22px;bottom:-10px;width:2px;background:var(--md-outline-variant);}",
      ".fss-ver-item:last-child::after{display:none;}",
      ".fss-ver-item::before{content:'';position:absolute;left:9px;top:14px;width:10px;height:10px;border-radius:50%;background:var(--md-surface-lowest);border:2px solid var(--md-outline);z-index:1;}",
      ".fss-ver-item.active::before{background:var(--md-primary);border-color:var(--md-primary);box-shadow:0 0 0 4px var(--md-primary-container);}",

      ".fss-branch-box{padding:8px 10px;border-bottom:1px solid var(--md-outline-variant);display:flex;flex-direction:column;gap:4px;flex-shrink:0;}",
      ".fss-branch-row{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 9px;border-radius:10px;font-size:12px;background:var(--md-surface-container);}",
      ".fss-branch-row.active{background:var(--md-secondary-container);color:var(--md-on-secondary-container);font-weight:600;}",

      /* File Breadcrumb + Viewer */
      ".fss-crumb-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 16px;border-bottom:1px solid var(--md-outline-variant);background:var(--md-surface-lowest);flex-shrink:0;min-width:0;}",
      ".fss-crumbs{display:flex;align-items:center;gap:4px;overflow:hidden;min-width:0;font-family:'Cascadia Code',ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;color:var(--md-on-surface-variant);}",
      ".fss-crumb-seg{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:140px;}",
      ".fss-crumb-file{color:var(--md-on-surface);font-weight:600;white-space:nowrap;}",
      ".fss-crumb-sep{opacity:.45;flex-shrink:0;}",

      ".fss-viewer-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid var(--md-outline-variant);flex-shrink:0;background:var(--md-surface-low);}",
      ".fss-viewer-body{flex:1;min-height:0;min-width:0;overflow:auto;padding:14px 16px;font-family:'Cascadia Code',ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px;line-height:1.68;}",
      ".fss-hunk{border:1px solid var(--md-outline-variant);border-radius:16px;overflow:hidden;margin-bottom:14px;background:var(--md-surface-lowest);}",
      ".fss-hunk-head{padding:7px 14px;background:var(--md-secondary-container);color:var(--md-on-secondary-container);font-size:12px;font-weight:600;border-bottom:1px solid var(--md-outline-variant);}",
      ".fss-hunk-scroll{overflow-x:auto;}",
      ".fss-diff-tbl{width:100%;border-collapse:collapse;}",
      ".fss-diff-tbl td{padding:2.5px 10px;vertical-align:top;white-space:pre;}",
      ".fss-diff-tbl td.ln{width:46px;min-width:46px;text-align:right;color:var(--md-on-surface-variant);border-right:1px solid var(--md-outline-variant);user-select:none;opacity:.72;}",
      ".fss-diff-tbl td.op{width:22px;min-width:22px;text-align:center;font-weight:700;user-select:none;}",
      ".fss-diff-add{background:var(--md-green-container);}",
      ".fss-diff-add td.op{color:var(--md-green);}",
      ".fss-diff-rem{background:var(--md-red-container);}",
      ".fss-diff-rem td.op{color:var(--md-red);}",
      ".fss-pre{margin:0;white-space:pre;overflow-x:auto;background:var(--md-surface-lowest);border:1px solid var(--md-outline-variant);border-radius:16px;padding:16px 18px;}",

      /* KPI Strip for Structured Noise Governance */
      ".fss-kpi-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;padding:0 20px 12px;flex-shrink:0;}",
      "@media (max-width:900px){.fss-kpi-strip{grid-template-columns:repeat(2,minmax(0,1fr));}}",
      ".fss-kpi{background:var(--md-surface-low);border:1px solid var(--md-outline-variant);border-radius:18px;padding:12px 16px;cursor:pointer;transition:background .15s var(--md-ease),border-color .15s var(--md-ease);display:flex;align-items:center;justify-content:space-between;gap:10px;}",
      ".fss-kpi:hover{background:var(--md-surface-container);}",
      ".fss-kpi.active{background:var(--md-secondary-container);border-color:var(--md-primary);}",
      ".fss-kpi-lbl{font-size:12px;color:var(--md-on-surface-variant);font-weight:500;}",
      ".fss-kpi-val{font-size:22px;font-weight:600;margin-top:3px;font-variant-numeric:tabular-nums;}",

      /* Structured Noise Rule Rows */
      ".fss-rule-row{border:1px solid var(--md-outline-variant);border-radius:16px;padding:12px 15px;margin-bottom:8px;background:var(--md-surface-lowest);transition:border-color .14s,box-shadow .14s;}",
      ".fss-rule-row:hover{border-color:var(--md-outline);box-shadow:0 1px 6px rgba(0,0,0,0.04);}",
      ".fss-score-pill{min-width:44px;height:26px;padding:0 8px;border-radius:9999px;font-size:12px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums;background:var(--md-surface-high);color:var(--md-on-surface);}",
      ".fss-score-pill.high{background:var(--md-amber-container);color:var(--md-amber);}",
      ".fss-score-pill.crit{background:var(--md-red-container);color:var(--md-red);}",
      ".fss-reasons{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}",
      ".fss-tag{font-size:11px;padding:2.5px 9px;border-radius:9999px;background:var(--md-surface-container);color:var(--md-on-surface-variant);font-weight:500;}",
      ".fss-tag.pos{background:var(--md-amber-container);color:var(--md-amber);}",
      ".fss-tag.neg{background:var(--md-green-container);color:var(--md-green);}",

      /* Structured Events Table & PID Panel */
      ".fss-ev-head{display:grid;grid-template-columns:82px 142px minmax(0,1fr) 76px;gap:10px;padding:8px 14px;font-size:11.5px;font-weight:600;color:var(--md-on-surface-variant);border-bottom:1px solid var(--md-outline-variant);background:var(--md-surface-container);}",
      ".fss-ev-row{display:grid;grid-template-columns:82px 142px minmax(0,1fr) 76px;gap:10px;padding:8px 14px;border-radius:12px;font-family:'Cascadia Code',ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;align-items:center;transition:background .13s var(--md-ease);}",
      ".fss-ev-row:hover{background:var(--md-surface-container);}",
      ".fss-pid-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border-radius:14px;background:var(--md-surface-lowest);border:1px solid var(--md-outline-variant);margin-bottom:6px;}",
      ".fss-empty{padding:44px 20px;text-align:center;color:var(--md-on-surface-variant);font-family:inherit;font-size:13px;}",

      /* MD3 Plugin Config Summary Card */
      ".fss-cfg-card{border:1px solid var(--md-outline-variant);border-radius:20px;padding:18px 20px;background:var(--md-surface-low);display:flex;flex-direction:column;gap:14px;}",
      ".fss-cfg-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;}",
      ".fss-cfg-stat{background:var(--md-surface-lowest);border:1px solid var(--md-outline-variant);border-radius:14px;padding:11px 13px;}",
      ".fss-cfg-val{font-size:21px;font-weight:600;margin-top:4px;font-variant-numeric:tabular-nums;}",
      ".fss-cfg-lbl{font-size:11.5px;color:var(--md-on-surface-variant);}"
    ].join("\n");

    function ensureNativeStyles() {
      var doc = globalThis.document;
      if (!doc || !doc.head) return;
      if (doc.querySelector("style[" + STYLE_ATTR + "]")) return;
      var style = doc.createElement("style");
      style.setAttribute(STYLE_ATTR, "");
      style.textContent = MD3_CSS;
      doc.head.appendChild(style);
    }

    function formatBytes(bytes) {
      var n = Number(bytes || 0);
      if (n < 1024) return n + " B";
      if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
      return (n / 1048576).toFixed(2) + " MB";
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

    function isSystemOrHiddenPath(p) {
      var low = String(p || "").toLowerCase();
      return (
        low.indexOf("\\appdata\\") >= 0 ||
        low.indexOf("\\.dsh\\") >= 0 ||
        low.indexOf("\\node_modules\\") >= 0 ||
        low.indexOf("\\xdg_cache\\") >= 0 ||
        low.indexOf("\\.cache\\") >= 0 ||
        low.indexOf("\\.config\\") >= 0 ||
        low.indexOf("\\.git\\") >= 0 ||
        low.indexOf("\\temp\\") >= 0
      );
    }

    /**
     * 将扁平文件路径数组构造成支持单子节点路径压缩（Compact Folders）的目录树
     */
    function buildCompressedFileTree(fileList) {
      var root = { key: "", label: "", dirs: {}, files: [], fileCount: 0, totalVersions: 0 };

      for (var i = 0; i < fileList.length; i++) {
        var f = fileList[i];
        var parts = String(f.path || "").split(/[\\/]+/).filter(Boolean);
        if (parts.length === 0) continue;
        var fileName = parts.pop();
        var node = root;
        node.fileCount += 1;
        node.totalVersions += Number(f.version_count || 0);
        var accKey = "";
        for (var j = 0; j < parts.length; j++) {
          var seg = parts[j];
          var low = seg.toLowerCase();
          accKey = accKey ? accKey + "\\" + seg : seg;
          if (!node.dirs[low]) {
            node.dirs[low] = { key: accKey, label: seg, dirs: {}, files: [], fileCount: 0, totalVersions: 0 };
          }
          node = node.dirs[low];
          node.fileCount += 1;
          node.totalVersions += Number(f.version_count || 0);
        }
        node.files.push({
          path: f.path,
          name: fileName,
          version_count: Number(f.version_count || 0)
        });
      }

      function compress(dirNode) {
        var subKeys = Object.keys(dirNode.dirs);
        var childrenDirs = [];
        for (var k = 0; k < subKeys.length; k++) {
          childrenDirs.push(compress(dirNode.dirs[subKeys[k]]));
        }
        // 压缩仅有单个子目录且自身无直属文件的中间路径
        if (dirNode.key !== "" && dirNode.files.length === 0 && childrenDirs.length === 1) {
          var only = childrenDirs[0];
          return {
            key: only.key,
            label: dirNode.label + "\\" + only.label,
            dirs: only.dirs,
            files: only.files,
            fileCount: only.fileCount,
            totalVersions: only.totalVersions
          };
        }
        childrenDirs.sort(function (a, b) {
          var aSys = isSystemOrHiddenPath(a.key + "\\") ? 1 : 0;
          var bSys = isSystemOrHiddenPath(b.key + "\\") ? 1 : 0;
          if (aSys !== bSys) return aSys - bSys;
          return b.totalVersions - a.totalVersions || a.label.localeCompare(b.label);
        });
        dirNode.files.sort(function (a, b) {
          return b.version_count - a.version_count || a.name.localeCompare(b.name);
        });
        return {
          key: dirNode.key,
          label: dirNode.label,
          dirs: childrenDirs,
          files: dirNode.files,
          fileCount: dirNode.fileCount,
          totalVersions: dirNode.totalVersions
        };
      }

      return compress(root);
    }

    function extractNoiseDirGroup(patternOrPath) {
      var s = String(patternOrPath || "");
      var parts = s.split(/[\\/]+/).filter(Boolean);
      if (parts.length <= 2) return parts[0] || "其他路径";
      if (parts[0].charAt(0) === "%") return parts.slice(0, Math.min(3, parts.length - 1)).join("\\");
      if (parts.length >= 5 && parts[1].toLowerCase() === "users") {
        return parts.slice(0, 5).join("\\");
      }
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

    /* ── MD3 Rounded Outline Icons ─────────────────────────────── */
    function IconCheck() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "2.2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M4.5 10.5 8.2 14.2 15.8 6.4" })
      );
    }

    function IconSearch() {
      return h(
        "svg",
        { width: 15, height: 15, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("circle", { cx: "9.2", cy: "9.2", r: "5.7" }),
        h("path", { d: "m13.6 13.6 3.2 3.2" })
      );
    }

    function IconRefresh() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M16 10a6 6 0 1 1-1.76-4.24" }),
        h("path", { d: "M16 4v4h-4" })
      );
    }

    function IconChevron() {
      return h(
        "svg",
        { width: 13, height: 13, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "m7.5 5 5 5-5 5" })
      );
    }

    function IconFolder() {
      return h(
        "svg",
        { width: 15, height: 15, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M2.8 6.2A1.8 1.8 0 0 1 4.6 4.4h3.3l1.6 1.8h5.9a1.8 1.8 0 0 1 1.8 1.8v6.2a1.8 1.8 0 0 1-1.8 1.8H4.6a1.8 1.8 0 0 1-1.8-1.8v-8Z" })
      );
    }

    function IconFile() {
      return h(
        "svg",
        { width: 14, height: 14, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M5 3.5h6.2L15 7.3V16a1.2 1.2 0 0 1-1.2 1.2H5A1.2 1.2 0 0 1 3.8 16V4.7A1.2 1.2 0 0 1 5 3.5Z" }),
        h("path", { d: "M11 3.5v4h4" })
      );
    }

    function IconHistory(props) {
      var size = (props && props.size) || 18;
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

    /** MD3 轻量插件配置卡片（插件 -> dsh-plugin-fssentry -> 设置） */
    function createPluginConfigCard(getLayout) {
      return function FssentryPluginConfigCard() {
        var st = React.useState({ online: null, status: null, files: 0, noise: 0, error: "" });
        var state = st[0], setState = st[1];
        var msgSt = React.useState(null);
        var msg = msgSt[0], setMsg = msgSt[1];

        var refresh = React.useCallback(function () {
          Promise.all([
            apiGet("/api/status"),
            apiGet("/api/files").catch(function () { return { files: [] }; }),
            apiGet("/api/noise").catch(function () { return { candidates: [] }; })
          ])
            .then(function (arr) {
              var suggest = (arr[2].candidates || []).filter(function (c) {
                return c.decision === "suggest";
              }).length;
              setState({
                online: true,
                status: arr[0],
                files: (arr[1].files || []).length,
                noise: suggest,
                error: ""
              });
            })
            .catch(function (err) {
              setState({ online: false, status: null, files: 0, noise: 0, error: err.message });
            });
        }, []);

        React.useEffect(function () {
          ensureNativeStyles();
          refresh();
        }, [refresh]);

        var layout = getLayout();
        var pids = (state.status && state.status.monitored_pids) || [];

        return h(
          "div",
          { className: "fss-root", style: { height: "auto", background: "transparent" } },
          h(
            "div",
            { className: "fss-cfg-card" },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } },
              h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: 10 } },
                h("span", { className: "fss-brand-tile" }, IconHistory({ size: 19 })),
                h(
                  "div",
                  null,
                  h("div", { style: { fontSize: 15, fontWeight: 600 } }, "文件快照守护进程"),
                  h(
                    "div",
                    { style: { fontSize: 12, color: "var(--md-on-surface-variant)", marginTop: 2 } },
                    state.online === true ? "fssentryd 运行中" : state.online === false ? "未连接 fssentryd" : "连接中…"
                  )
                )
              ),
              h(
                "div",
                { className: "fss-actions" },
                layout
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "fss-btn filled",
                        onClick: function () {
                          try {
                            layout.selectPanel(PANEL_ID);
                          } catch (err) {
                            setMsg({ kind: "err", text: "跳转失败: " + err.message });
                          }
                        }
                      },
                      "打开全屏快照控制台 →"
                    )
                  : null,
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn tonal",
                    onClick: function () {
                      apiPost("/api/config/reload", {})
                        .then(function (r) {
                          setMsg({ kind: "ok", text: "配置已热重载（白名单 " + r.process_count + " 项）" });
                          refresh();
                        })
                        .catch(function (e) { setMsg({ kind: "err", text: "重载失败: " + e.message }); });
                    }
                  },
                  "重载配置"
                )
              )
            ),
            msg
              ? h(
                  "div",
                  { className: "fss-banner " + msg.kind, style: { margin: 0 } },
                  h("span", null, msg.text),
                  h("button", { type: "button", className: "fss-btn sm", onClick: function () { setMsg(null); } }, "关闭")
                )
              : null,
            h(
              "div",
              { className: "fss-cfg-grid" },
              h("div", { className: "fss-cfg-stat" }, h("div", { className: "fss-cfg-lbl" }, "已追踪文件"), h("div", { className: "fss-cfg-val" }, String(state.files))),
              h("div", { className: "fss-cfg-stat" }, h("div", { className: "fss-cfg-lbl" }, "监控进程 PID"), h("div", { className: "fss-cfg-val" }, String(pids.length))),
              h("div", { className: "fss-cfg-stat" }, h("div", { className: "fss-cfg-lbl" }, "待审批噪声"), h("div", { className: "fss-cfg-val" }, String(state.noise)))
            ),
            h(
              "div",
              { style: { fontSize: 12, color: "var(--md-on-surface-variant)", lineHeight: 1.6 } },
              state.status
                ? "快照仓库: " + state.status.repo_path + " · 可直接点击左侧导航栏「文件快照」一键进入全宽控制台。"
                : state.error
                  ? "错误: " + state.error
                  : "可直接点击左侧导航栏「文件快照」一键进入全宽控制台。"
            )
          )
        );
      };
    }

    /** 结构化 MD3 全宽主页面控制台 */
    function createNativeFssentryPage(opts) {
      var showTitle = !opts || opts.showTitle !== false;

      return function FssentryNativeConsole() {
        var tabSt = React.useState("snapshots");
        var tab = tabSt[0], setTab = tabSt[1];

        var statusSt = React.useState({ online: null, data: null, error: "" });
        var status = statusSt[0], setStatus = statusSt[1];

        var filesSt = React.useState([]);
        var files = filesSt[0], setFiles = filesSt[1];

        var filterSt = React.useState("");
        var fileFilter = filterSt[0], setFileFilter = filterSt[1];

        var fileViewSt = React.useState("tree"); // 'tree' | 'flat'
        var fileViewMode = fileViewSt[0], setFileViewMode = fileViewSt[1];

        var hideSysSt = React.useState(false);
        var hideSystemFiles = hideSysSt[0], setHideSystemFiles = hideSysSt[1];

        var multiOnlySt = React.useState(false);
        var multiVerOnly = multiOnlySt[0], setMultiVerOnly = multiOnlySt[1];

        var expandedSt = React.useState({});
        var expandedDirs = expandedSt[0], setExpandedDirs = expandedSt[1];

        var selFileSt = React.useState("");
        var selectedFile = selFileSt[0], setSelectedFile = selFileSt[1];
        var selectedFileRef = React.useRef("");
        selectedFileRef.current = selectedFile;

        var selBrSt = React.useState("");
        var selectedBranch = selBrSt[0], setSelectedBranch = selBrSt[1];

        var versSt = React.useState([]);
        var versions = versSt[0], setVersions = versSt[1];

        var brsSt = React.useState([]);
        var branches = brsSt[0], setBranches = brsSt[1];

        var selVerSt = React.useState(null);
        var selectedVersion = selVerSt[0], setSelectedVersion = selVerSt[1];

        var modeSt = React.useState("diff");
        var viewMode = modeSt[0], setViewMode = modeSt[1];

        var diffFromSt = React.useState(null);
        var diffFrom = diffFromSt[0], setDiffFrom = diffFromSt[1];

        var diffToSt = React.useState("working");
        var diffTo = diffToSt[0], setDiffTo = diffToSt[1];

        var viewerSt = React.useState({ loading: false, diff: null, show: null, error: "" });
        var viewer = viewerSt[0], setViewer = viewerSt[1];

        // 噪声治理结构化状态
        var noiseSt = React.useState([]);
        var noiseList = noiseSt[0], setNoiseList = noiseSt[1];
        var noiseFilterSt = React.useState("all");
        var noiseFilter = noiseFilterSt[0], setNoiseFilter = noiseFilterSt[1];
        var noiseGroupBySt = React.useState("process"); // 'process' | 'dir'
        var noiseGroupBy = noiseGroupBySt[0], setNoiseGroupBy = noiseGroupBySt[1];
        var noiseSelGrpSt = React.useState("__all__");
        var noiseSelectedGroup = noiseSelGrpSt[0], setNoiseSelectedGroup = noiseSelGrpSt[1];
        var noiseSearchSt = React.useState("");
        var noiseSearch = noiseSearchSt[0], setNoiseSearch = noiseSearchSt[1];

        // 实时事件与进程状态
        var evsSt = React.useState([]);
        var events = evsSt[0], setEvents = evsSt[1];
        var evTypeSt = React.useState("all");
        var evTypeFilter = evTypeSt[0], setEvTypeFilter = evTypeSt[1];
        var pidInputSt = React.useState("");
        var pidInput = pidInputSt[0], setPidInput = pidInputSt[1];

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
            })
            .catch(function (err) {
              setStatus({ online: false, data: null, error: err.message });
            });
        }, []);

        var openFile = React.useCallback(function (filePath, branch) {
          var br = branch || "";
          setSelectedFile(filePath);
          setSelectedBranch(br);
          setPendingConfirm(null);
          var q = "path=" + encodeURIComponent(filePath) + (br ? "&branch=" + encodeURIComponent(br) : "");
          return apiGet("/api/versions?" + q)
            .then(function (res) {
              var vs = res.versions || [];
              setVersions(vs);
              if (!br) setBranches(res.branches || []);
              if (vs.length > 0) {
                var latest = vs[vs.length - 1].version;
                var prev = vs.length >= 2 ? vs[vs.length - 2].version : latest;
                setSelectedVersion(latest);
                setDiffFrom(prev);
                setDiffTo("working");
              } else {
                setSelectedVersion(null);
                setDiffFrom(null);
                setViewer({ loading: false, diff: null, show: null, error: "" });
              }
            })
            .catch(function (err) {
              flash("读取版本失败: " + err.message, "err");
            });
        }, [flash]);

        var loadFiles = React.useCallback(function (autoSelectFirst) {
          return apiGet("/api/files")
            .then(function (res) {
              var list = (res.files || []).slice().sort(function (a, b) {
                var aSys = isSystemOrHiddenPath(a.path) ? 1 : 0;
                var bSys = isSystemOrHiddenPath(b.path) ? 1 : 0;
                if (aSys !== bSys) return aSys - bSys;
                return (b.version_count || 0) - (a.version_count || 0) || a.path.localeCompare(b.path);
              });
              setFiles(list);
              if (autoSelectFirst && !selectedFileRef.current && list.length > 0) {
                openFile(list[0].path, "");
              }
            })
            .catch(function () {});
        }, [openFile]);

        var loadNoise = React.useCallback(function () {
          return apiGet("/api/noise")
            .then(function (res) {
              setNoiseList(res.candidates || []);
            })
            .catch(function () {});
        }, []);

        React.useEffect(function () {
          ensureNativeStyles();
          loadStatus();
          loadFiles(true);
          loadNoise();

          var es = null;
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
                if (ev.type === "snapshot.created" || ev.type === "branch.changed") loadFiles(false);
                else if (ev.type === "noise.suggested" || ev.type === "noise.auto_muted") loadNoise();
                else if (ev.type === "process.changed") loadStatus();
              } catch (_e) {}
            };
          }
          var timer = setInterval(loadStatus, 15000);
          return function () {
            clearInterval(timer);
            if (es) es.close();
          };
        }, [loadStatus, loadFiles, loadNoise]);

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
              if (!cancelled) setViewer({ loading: false, diff: diff, show: null, error: "" });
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

          return function () {
            cancelled = true;
          };
        }, [selectedFile, selectedBranch, selectedVersion, viewMode, diffFrom, diffTo]);

        var filteredFiles = React.useMemo(function () {
          var kw = fileFilter.trim().toLowerCase();
          return files.filter(function (f) {
            if (hideSystemFiles && isSystemOrHiddenPath(f.path)) return false;
            if (multiVerOnly && Number(f.version_count || 0) < 2) return false;
            if (kw && f.path.toLowerCase().indexOf(kw) < 0) return false;
            return true;
          });
        }, [files, fileFilter, hideSystemFiles, multiVerOnly]);

        var fileTree = React.useMemo(function () {
          return buildCompressedFileTree(filteredFiles);
        }, [filteredFiles]);

        var isDirExpanded = React.useCallback(function (dirNode) {
          if (fileFilter.trim() !== "") return true;
          if (Object.prototype.hasOwnProperty.call(expandedDirs, dirNode.key)) {
            return Boolean(expandedDirs[dirNode.key]);
          }
          // 默认自动展开包含当前选中文件的目录、以及非系统缓存的小项目目录；大缓存目录默认折叠
          if (selectedFile && selectedFile.toLowerCase().indexOf(dirNode.key.toLowerCase() + "\\") === 0) {
            return true;
          }
          return !isSystemOrHiddenPath(dirNode.key + "\\") && dirNode.fileCount <= 12;
        }, [expandedDirs, fileFilter, selectedFile]);

        var toggleDir = React.useCallback(function (dirNode) {
          setExpandedDirs(function (prev) {
            var next = Object.assign({}, prev);
            next[dirNode.key] = !isDirExpanded(dirNode);
            return next;
          });
        }, [isDirExpanded]);

        var setAllDirsExpanded = React.useCallback(function (expand) {
          var map = {};
          var walk = function (node) {
            for (var i = 0; i < node.dirs.length; i++) {
              map[node.dirs[i].key] = expand;
              walk(node.dirs[i]);
            }
          };
          walk(fileTree);
          setExpandedDirs(map);
        }, [fileTree]);

        // 噪声治理结构化统计与分组
        var noiseStats = React.useMemo(function () {
          var suggest = 0, autoMuted = 0, normal = 0;
          var procs = {};
          for (var i = 0; i < noiseList.length; i++) {
            var c = noiseList[i];
            if (c.decision === "suggest") suggest++;
            else if (c.decision === "auto_muted") autoMuted++;
            else normal++;
            if (c.process) procs[c.process] = true;
          }
          return {
            total: noiseList.length,
            suggest: suggest,
            autoMuted: autoMuted,
            normal: normal,
            processCount: Object.keys(procs).length
          };
        }, [noiseList]);

        var noiseStatusFiltered = React.useMemo(function () {
          var kw = noiseSearch.trim().toLowerCase();
          return noiseList.filter(function (c) {
            if (noiseFilter !== "all" && c.decision !== noiseFilter) return false;
            if (kw) {
              var hay = ((c.pattern || "") + " " + (c.sample_path || "") + " " + (c.process || "")).toLowerCase();
              if (hay.indexOf(kw) < 0) return false;
            }
            return true;
          });
        }, [noiseList, noiseFilter, noiseSearch]);

        var noiseGroups = React.useMemo(function () {
          var map = {};
          for (var i = 0; i < noiseStatusFiltered.length; i++) {
            var c = noiseStatusFiltered[i];
            var key = noiseGroupBy === "process" ? (c.process || "未知进程") : extractNoiseDirGroup(c.pattern || c.sample_path);
            if (!map[key]) map[key] = { key: key, items: [], suggestCount: 0, maxScore: 0 };
            map[key].items.push(c);
            if (c.decision === "suggest") map[key].suggestCount++;
            if (Number(c.score || 0) > map[key].maxScore) map[key].maxScore = Number(c.score || 0);
          }
          return Object.keys(map)
            .map(function (k) { return map[k]; })
            .sort(function (a, b) {
              return b.suggestCount - a.suggestCount || b.items.length - a.items.length || a.key.localeCompare(b.key);
            });
        }, [noiseStatusFiltered, noiseGroupBy]);

        var visibleNoiseItems = React.useMemo(function () {
          if (noiseSelectedGroup === "__all__") return noiseStatusFiltered;
          for (var i = 0; i < noiseGroups.length; i++) {
            if (noiseGroups[i].key === noiseSelectedGroup) return noiseGroups[i].items;
          }
          return noiseStatusFiltered;
        }, [noiseStatusFiltered, noiseGroups, noiseSelectedGroup]);

        var visibleEvents = React.useMemo(function () {
          return events.filter(function (e) {
            if (evTypeFilter === "all") return e.type !== "io.event";
            if (evTypeFilter === "io") return e.type === "io.event";
            if (evTypeFilter === "snapshot") return e.type === "snapshot.created" || e.type === "branch.changed";
            if (evTypeFilter === "noise") return e.type && e.type.indexOf("noise.") === 0;
            if (evTypeFilter === "process") return e.type === "process.changed";
            return true;
          });
        }, [events, evTypeFilter]);

        var pids = (status.data && status.data.monitored_pids) || [];

        /* ── MD3 Top App Bar ───────────────────────────────────── */
        var topBar = h(
          "div",
          { className: "fss-appbar" },
          h(
            "div",
            { className: "fss-appbar-left" },
            showTitle
              ? h(
                  "div",
                  { style: { display: "flex", alignItems: "center", gap: 11 } },
                  h("span", { className: "fss-brand-tile" }, IconHistory({ size: 19 })),
                  h("h1", { className: "fss-title" }, "文件快照")
                )
              : null,
            h(
              "div",
              { className: "fss-seg", role: "tablist" },
              h(
                "button",
                {
                  type: "button",
                  className: "fss-seg-btn" + (tab === "snapshots" ? " active" : ""),
                  onClick: function () { setTab("snapshots"); }
                },
                tab === "snapshots" ? IconCheck() : null,
                "文件快照",
                h("span", { className: "fss-badge" }, String(files.length))
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-seg-btn" + (tab === "noise" ? " active" : ""),
                  onClick: function () { setTab("noise"); loadNoise(); }
                },
                tab === "noise" ? IconCheck() : null,
                "噪声治理",
                h("span", { className: "fss-badge warn" }, String(noiseStats.suggest || noiseStats.total))
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-seg-btn" + (tab === "events" ? " active" : ""),
                  onClick: function () { setTab("events"); }
                },
                tab === "events" ? IconCheck() : null,
                "实时事件与进程",
                h("span", { className: "fss-badge live" }, String(pids.length) + " PID")
              )
            )
          ),
          h(
            "div",
            { className: "fss-actions" },
            h(
              "span",
              {
                className: "fss-chip " + (status.online === true ? "online" : status.online === false ? "offline" : ""),
                title: status.data ? status.data.repo_path : status.error
              },
              h("span", { className: "fss-dot" }),
              status.online === true ? "fssentryd 运行中" : status.online === false ? "未连接 fssentryd" : "连接中…"
            ),
            h(
              "button",
              {
                type: "button",
                className: "fss-btn tonal",
                onClick: function () {
                  apiPost("/api/config/reload", {})
                    .then(function (r) {
                      flash("配置已热重载（白名单 " + r.process_count + " 项）", "ok");
                      loadStatus();
                    })
                    .catch(function (e) { flash("重载失败: " + e.message, "err"); });
                }
              },
              "重载配置"
            ),
            h(
              "button",
              {
                type: "button",
                className: "fss-btn",
                onClick: function () {
                  loadStatus();
                  loadFiles(false);
                  loadNoise();
                  if (selectedFile) openFile(selectedFile, selectedBranch);
                }
              },
              IconRefresh(),
              "刷新"
            )
          )
        );

        var noticeBar = notice
          ? h(
              "div",
              { className: "fss-banner " + notice.kind },
              h("span", null, notice.text),
              h("button", { type: "button", className: "fss-btn sm", onClick: function () { setNotice(null); } }, "关闭")
            )
          : null;

        var confirmBar = pendingConfirm
          ? h(
              "div",
              { className: "fss-banner warn" },
              h("span", null, pendingConfirm.message),
              h(
                "div",
                { className: "fss-actions" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn sm filled",
                    onClick: function () {
                      var fn = pendingConfirm.onConfirm;
                      setPendingConfirm(null);
                      fn();
                    }
                  },
                  "确认执行"
                ),
                h("button", { type: "button", className: "fss-btn sm", onClick: function () { setPendingConfirm(null); } }, "取消")
              )
            )
          : null;

        /* ── 递归渲染可折叠目录树 ──────────────────────────────── */
        function renderTreeNode(dirNode) {
          var open = isDirExpanded(dirNode);
          return h(
            "div",
            { key: dirNode.key },
            h(
              "div",
              {
                className: "fss-tree-dir",
                title: dirNode.key,
                onClick: function () { toggleDir(dirNode); }
              },
              h("span", { className: "fss-tree-chevron" + (open ? " open" : "") }, IconChevron()),
              h("span", { className: "fss-tree-folder-ico" }, IconFolder()),
              h("span", { className: "fss-tree-dir-name" }, dirNode.label),
              h("span", { className: "fss-badge" }, String(dirNode.fileCount))
            ),
            open
              ? h(
                  "div",
                  { className: "fss-tree-guide" },
                  dirNode.dirs.map(renderTreeNode),
                  dirNode.files.map(function (f) {
                    return h(
                      "div",
                      {
                        key: f.path,
                        className: "fss-tree-file" + (f.path === selectedFile ? " active" : ""),
                        title: f.path,
                        onClick: function () { openFile(f.path, ""); }
                      },
                      h("span", { className: "fss-tree-file-ico" }, IconFile()),
                      h("span", { className: "fss-tree-file-name" }, f.name),
                      h("span", { className: "fss-badge" }, f.version_count + "v")
                    );
                  })
                )
              : null
          );
        }

        var renderViewerContent = function () {
          if (!selectedFile || selectedVersion === null) {
            return h("div", { className: "fss-empty" }, "在左侧目录树中选择文件，即可查看版本时间线、可视化行级 Diff 或一键恢复");
          }
          if (viewer.loading) return h("div", { className: "fss-empty" }, "加载中…");
          if (viewer.error) return h("div", { className: "fss-empty" }, "加载失败: " + viewer.error);

          if (viewMode === "diff" && viewer.diff) {
            if (viewer.diff.is_binary) return h("div", { className: "fss-empty" }, "二进制文件，不支持文本行级 Diff");
            if (!viewer.diff.hunks || viewer.diff.hunks.length === 0) {
              return h("div", { className: "fss-empty" }, "所选两个版本内容完全一致，无差异");
            }
            return viewer.diff.hunks.map(function (hk, idx) {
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
            });
          }

          if (viewMode === "show" && viewer.show) {
            if (viewer.show.is_binary) {
              return h("div", { className: "fss-empty" }, "二进制文件（" + formatBytes(viewer.show.size) + "）");
            }
            return h("pre", { className: "fss-pre" }, viewer.show.content || "");
          }
          return null;
        };

        var breadcrumbParts = selectedFile ? selectedFile.split(/[\\/]+/).filter(Boolean) : [];
        var breadcrumbFile = breadcrumbParts.length > 0 ? breadcrumbParts[breadcrumbParts.length - 1] : "";
        var breadcrumbParents = breadcrumbParts.slice(0, -1);

        /* ── Tab 1: 结构化目录树 + 版本时间线 + 宽屏 Diff ──────── */
        var snapshotsPanel = h(
          "div",
          { className: "fss-grid" },
          // 卡片 1：结构化目录树
          h(
            "div",
            { className: "fss-pane" },
            h(
              "div",
              { className: "fss-pane-head" },
              h(
                "div",
                { className: "fss-pane-head-row" },
                h("span", { className: "fss-pane-title" }, "文件导航 (" + filteredFiles.length + ")"),
                h(
                  "div",
                  { className: "fss-actions", style: { gap: 4 } },
                  h(
                    "div",
                    { className: "fss-seg sm" },
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-seg-btn" + (fileViewMode === "tree" ? " active" : ""),
                        onClick: function () { setFileViewMode("tree"); }
                      },
                      "目录树"
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-seg-btn" + (fileViewMode === "flat" ? " active" : ""),
                        onClick: function () { setFileViewMode("flat"); }
                      },
                      "列表"
                    )
                  ),
                  fileViewMode === "tree"
                    ? [
                        h("button", { key: "exp", type: "button", className: "fss-btn icon", title: "展开全部目录", onClick: function () { setAllDirsExpanded(true); } }, "⊞"),
                        h("button", { key: "col", type: "button", className: "fss-btn icon", title: "折叠全部目录", onClick: function () { setAllDirsExpanded(false); } }, "⊟")
                      ]
                    : null
                )
              ),
              h(
                "div",
                { className: "fss-search-wrap" },
                h("span", { className: "fss-search-ico" }, IconSearch()),
                h("input", {
                  type: "search",
                  className: "fss-search",
                  placeholder: "搜索文件名或目录…",
                  value: fileFilter,
                  onChange: function (e) { setFileFilter(e.target.value); }
                })
              ),
              h(
                "div",
                { className: "fss-actions", style: { gap: 6 } },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-chip filter" + (hideSystemFiles ? " active" : ""),
                    onClick: function () { setHideSystemFiles(!hideSystemFiles); }
                  },
                  hideSystemFiles ? IconCheck() : null,
                  "仅看工作目录"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-chip filter" + (multiVerOnly ? " active" : ""),
                    onClick: function () { setMultiVerOnly(!multiVerOnly); }
                  },
                  multiVerOnly ? IconCheck() : null,
                  "仅多版本 (≥2v)"
                )
              )
            ),
            h(
              "div",
              { className: "fss-scroll" },
              filteredFiles.length === 0
                ? h("div", { className: "fss-empty" }, status.online === false ? "请先启动 fssentryd 服务" : "当前筛选条件下无文件")
                : fileViewMode === "tree"
                  ? [
                      fileTree.dirs.map(renderTreeNode),
                      fileTree.files.map(function (f) {
                        return h(
                          "div",
                          {
                            key: f.path,
                            className: "fss-tree-file" + (f.path === selectedFile ? " active" : ""),
                            title: f.path,
                            onClick: function () { openFile(f.path, ""); }
                          },
                          h("span", { className: "fss-tree-file-ico" }, IconFile()),
                          h("span", { className: "fss-tree-file-name" }, f.name),
                          h("span", { className: "fss-badge" }, f.version_count + "v")
                        );
                      })
                    ]
                  : filteredFiles.map(function (f) {
                      var sp = splitPath(f.path);
                      return h(
                        "div",
                        {
                          key: f.path,
                          className: "fss-item" + (f.path === selectedFile ? " active" : ""),
                          onClick: function () { openFile(f.path, ""); }
                        },
                        h(
                          "div",
                          { className: "fss-item-top" },
                          h("span", { className: "fss-item-title", title: f.path }, sp.name),
                          h("span", { className: "fss-badge" }, f.version_count + "v")
                        ),
                        h("div", { className: "fss-item-sub", title: sp.dir }, sp.dir)
                      );
                    })
            )
          ),
          // 卡片 2：版本与分支
          h(
            "div",
            { className: "fss-pane" },
            h(
              "div",
              { className: "fss-pane-head" },
              h(
                "div",
                { className: "fss-pane-head-row" },
                h("span", { className: "fss-pane-title" }, "版本时间线"),
                h("span", { className: "fss-badge" }, versions.length + " 个")
              ),
              h("div", { className: "fss-item-sub", title: selectedFile }, selectedFile ? splitPath(selectedFile).name : "未选择文件")
            ),
            branches.length > 0
              ? h(
                  "div",
                  { className: "fss-branch-box" },
                  h(
                    "div",
                    {
                      className: "fss-branch-row" + (selectedBranch === "" ? " active" : ""),
                      style: { cursor: "pointer" },
                      onClick: function () { openFile(selectedFile, ""); }
                    },
                    h("span", null, "main (主线)")
                  ),
                  branches.map(function (b) {
                    return h(
                      "div",
                      { key: b, className: "fss-branch-row" + (selectedBranch === b ? " active" : "") },
                      h(
                        "span",
                        {
                          style: { cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                          title: b,
                          onClick: function () { openFile(selectedFile, b); }
                        },
                        b
                      ),
                      h(
                        "span",
                        { style: { display: "inline-flex", gap: 4, flexShrink: 0 } },
                        h(
                          "button",
                          {
                            type: "button",
                            className: "fss-btn sm tonal",
                            onClick: function () {
                              setPendingConfirm({
                                message: "将分支 \"" + b + "\" 切换为主线？（主线后续版本将自动备份）",
                                onConfirm: function () {
                                  apiPost("/api/branch/switch", { path: selectedFile, branch: b })
                                    .then(function () {
                                      flash("已切换至分支 " + b, "ok");
                                      openFile(selectedFile, "");
                                      loadFiles(false);
                                    })
                                    .catch(function (e) { flash("切换失败: " + e.message, "err"); });
                                }
                              });
                            }
                          },
                          "切换"
                        ),
                        h(
                          "button",
                          {
                            type: "button",
                            className: "fss-btn sm text-danger",
                            onClick: function () {
                              setPendingConfirm({
                                message: "确定删除分支 \"" + b + "\"？此操作不可撤销。",
                                onConfirm: function () {
                                  apiPost("/api/branch/delete", { path: selectedFile, branch: b })
                                    .then(function () {
                                      flash("已删除分支 " + b, "ok");
                                      openFile(selectedFile, "");
                                    })
                                    .catch(function (e) { flash("删除失败: " + e.message, "err"); });
                                }
                              });
                            }
                          },
                          "删"
                        )
                      )
                    );
                  })
                )
              : null,
            h(
              "div",
              { className: "fss-scroll" },
              versions.length === 0
                ? h("div", { className: "fss-empty" }, "无版本记录")
                : h(
                    "div",
                    { className: "fss-ver-list" },
                    versions.slice().reverse().map(function (v) {
                      return h(
                        "div",
                        {
                          key: v.version,
                          className: "fss-ver-item" + (v.version === selectedVersion ? " active" : ""),
                          onClick: function () {
                            setSelectedVersion(v.version);
                            setDiffFrom(v.version);
                          }
                        },
                        h(
                          "div",
                          { className: "fss-item-top" },
                          h("span", { style: { fontWeight: 600 } }, "v" + v.version),
                          h("span", { className: "fss-badge" }, formatBytes(v.file_size))
                        ),
                        h("div", { className: "fss-item-sub" }, formatTime(v.timestamp))
                      );
                    })
                  )
            )
          ),
          // 卡片 3：面包屑 + Diff / 原文工作区
          h(
            "div",
            { className: "fss-pane" },
            selectedFile
              ? h(
                  "div",
                  { className: "fss-crumb-bar" },
                  h(
                    "div",
                    { className: "fss-crumbs", title: selectedFile },
                    breadcrumbParents.map(function (seg, idx) {
                      return h(
                        React.Fragment || "span",
                        { key: idx },
                        h("span", { className: "fss-crumb-seg" }, seg),
                        h("span", { className: "fss-crumb-sep" }, "›")
                      );
                    }),
                    h("span", { className: "fss-crumb-file" }, breadcrumbFile)
                  ),
                  h(
                    "div",
                    { className: "fss-actions", style: { flexShrink: 0 } },
                    h("span", { className: "fss-badge" }, selectedBranch || "main"),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-btn sm",
                        onClick: function () {
                          if (globalThis.navigator && globalThis.navigator.clipboard) {
                            globalThis.navigator.clipboard.writeText(selectedFile).then(function () {
                              flash("已复制文件路径", "ok");
                            }).catch(function () {});
                          }
                        }
                      },
                      "复制路径"
                    )
                  )
                )
              : null,
            h(
              "div",
              { className: "fss-viewer-bar" },
              h(
                "div",
                { className: "fss-seg sm" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-seg-btn" + (viewMode === "diff" ? " active" : ""),
                    onClick: function () { setViewMode("diff"); }
                  },
                  viewMode === "diff" ? IconCheck() : null,
                  "行级对比"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-seg-btn" + (viewMode === "show" ? " active" : ""),
                    onClick: function () { setViewMode("show"); }
                  },
                  viewMode === "show" ? IconCheck() : null,
                  "版本原文"
                )
              ),
              viewMode === "diff" && versions.length > 0
                ? h(
                    "div",
                    { className: "fss-actions" },
                    h(
                      "select",
                      {
                        className: "fss-select",
                        value: diffFrom !== null ? String(diffFrom) : "",
                        onChange: function (e) { setDiffFrom(Number(e.target.value)); }
                      },
                      versions.map(function (v) {
                        return h("option", { key: v.version, value: String(v.version) }, "v" + v.version);
                      })
                    ),
                    h("span", { style: { opacity: 0.55 } }, "→"),
                    h(
                      "select",
                      {
                        className: "fss-select",
                        value: String(diffTo),
                        onChange: function (e) {
                          setDiffTo(e.target.value === "working" ? "working" : Number(e.target.value));
                        }
                      },
                      [h("option", { key: "working", value: "working" }, "working (当前磁盘)")].concat(
                        versions.map(function (v) {
                          return h("option", { key: v.version, value: String(v.version) }, "v" + v.version);
                        })
                      )
                    )
                  )
                : null,
              h(
                "div",
                { className: "fss-actions", style: { marginLeft: "auto" } },
                viewer.diff && !viewer.diff.is_binary
                  ? h(
                      "span",
                      { style: { display: "inline-flex", gap: 6, fontFamily: "'Cascadia Code',ui-monospace,Consolas,monospace", fontSize: 12 } },
                      h("span", { className: "fss-badge live" }, "+" + viewer.diff.added),
                      h("span", { className: "fss-badge err" }, "-" + viewer.diff.removed)
                    )
                  : null,
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn filled",
                    disabled: !selectedFile || selectedVersion === null || Boolean(selectedBranch),
                    onClick: function () {
                      setPendingConfirm({
                        message: "确认将 \"" + selectedFile + "\" 恢复到 v" + selectedVersion + "？（后续版本会自动备份到新分支）",
                        onConfirm: function () {
                          apiPost("/api/restore", { path: selectedFile, version: selectedVersion })
                            .then(function (r) {
                              flash(
                                r.created_branch
                                  ? "已恢复到 v" + r.version + "，原后续版本已备份至分支 " + r.created_branch
                                  : "已恢复到 v" + r.version,
                                "ok"
                              );
                              openFile(selectedFile, "");
                              loadFiles(false);
                            })
                            .catch(function (e) { flash("恢复失败: " + e.message, "err"); });
                        }
                      });
                    }
                  },
                  "恢复到此版本"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn text-danger",
                    disabled: !selectedFile,
                    onClick: function () {
                      setPendingConfirm({
                        message: "确认删除 \"" + selectedFile + "\" 的全部历史快照记录？（不影响磁盘文件）",
                        onConfirm: function () {
                          apiPost("/api/file/delete", { path: selectedFile })
                            .then(function () {
                              flash("已删除文件快照", "ok");
                              setSelectedFile("");
                              setVersions([]);
                              setBranches([]);
                              setSelectedVersion(null);
                              loadFiles(false);
                            })
                            .catch(function (e) { flash("删除失败: " + e.message, "err"); });
                        }
                      });
                    }
                  },
                  "删除快照"
                )
              )
            ),
            h("div", { className: "fss-viewer-body" }, renderViewerContent())
          )
        );

        /* ── Tab 2: 结构化噪声治理（KPI 概览 + 左侧分组导航 + 右侧规则列表） ── */
        var noisePanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-kpi-strip" },
            h(
              "div",
              {
                className: "fss-kpi" + (noiseFilter === "all" ? " active" : ""),
                onClick: function () { setNoiseFilter("all"); setNoiseSelectedGroup("__all__"); }
              },
              h("div", null, h("div", { className: "fss-kpi-lbl" }, "全部规则候选"), h("div", { className: "fss-kpi-val" }, String(noiseStats.total))),
              h("span", { className: "fss-badge" }, "全部")
            ),
            h(
              "div",
              {
                className: "fss-kpi" + (noiseFilter === "suggest" ? " active" : ""),
                onClick: function () { setNoiseFilter("suggest"); setNoiseSelectedGroup("__all__"); }
              },
              h("div", null, h("div", { className: "fss-kpi-lbl" }, "待审批建议"), h("div", { className: "fss-kpi-val", style: { color: "var(--md-amber)" } }, String(noiseStats.suggest))),
              h("span", { className: "fss-badge warn" }, "需处理")
            ),
            h(
              "div",
              {
                className: "fss-kpi" + (noiseFilter === "auto_muted" ? " active" : ""),
                onClick: function () { setNoiseFilter("auto_muted"); setNoiseSelectedGroup("__all__"); }
              },
              h("div", null, h("div", { className: "fss-kpi-lbl" }, "已自动静音"), h("div", { className: "fss-kpi-val", style: { color: "var(--md-primary)" } }, String(noiseStats.autoMuted))),
              h("span", { className: "fss-badge" }, "自动")
            ),
            h(
              "div",
              {
                className: "fss-kpi" + (noiseFilter === "normal" ? " active" : ""),
                onClick: function () { setNoiseFilter("normal"); setNoiseSelectedGroup("__all__"); }
              },
              h("div", null, h("div", { className: "fss-kpi-lbl" }, "受保护 / 涉及进程"), h("div", { className: "fss-kpi-val", style: { color: "var(--md-green)" } }, noiseStats.normal + " / " + noiseStats.processCount)),
              h("span", { className: "fss-badge live" }, "红线保护")
            )
          ),
          h(
            "div",
            { className: "fss-split" },
            // 左栏：按进程 / 按目录分组导航
            h(
              "div",
              { className: "fss-pane" },
              h(
                "div",
                { className: "fss-pane-head" },
                h(
                  "div",
                  { className: "fss-pane-head-row" },
                  h("span", { className: "fss-pane-title" }, "分组维度"),
                  h(
                    "div",
                    { className: "fss-seg sm" },
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-seg-btn" + (noiseGroupBy === "process" ? " active" : ""),
                        onClick: function () { setNoiseGroupBy("process"); setNoiseSelectedGroup("__all__"); }
                      },
                      "按进程"
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "fss-seg-btn" + (noiseGroupBy === "dir" ? " active" : ""),
                        onClick: function () { setNoiseGroupBy("dir"); setNoiseSelectedGroup("__all__"); }
                      },
                      "按目录"
                    )
                  )
                ),
                h(
                  "div",
                  { className: "fss-search-wrap" },
                  h("span", { className: "fss-search-ico" }, IconSearch()),
                  h("input", {
                    type: "search",
                    className: "fss-search",
                    placeholder: "搜索规则、路径或进程…",
                    value: noiseSearch,
                    onChange: function (e) { setNoiseSearch(e.target.value); }
                  })
                )
              ),
              h(
                "div",
                { className: "fss-scroll" },
                h(
                  "div",
                  {
                    className: "fss-item" + (noiseSelectedGroup === "__all__" ? " active" : ""),
                    onClick: function () { setNoiseSelectedGroup("__all__"); }
                  },
                  h(
                    "div",
                    { className: "fss-item-top" },
                    h("span", { className: "fss-item-title" }, "全部分组"),
                    h("span", { className: "fss-badge" }, String(noiseStatusFiltered.length))
                  )
                ),
                noiseGroups.map(function (g) {
                  return h(
                    "div",
                    {
                      key: g.key,
                      className: "fss-item" + (noiseSelectedGroup === g.key ? " active" : ""),
                      title: g.key,
                      onClick: function () { setNoiseSelectedGroup(g.key); }
                    },
                    h(
                      "div",
                      { className: "fss-item-top" },
                      h("span", { className: "fss-item-title" }, g.key),
                      h(
                        "span",
                        { style: { display: "inline-flex", gap: 4, flexShrink: 0 } },
                        g.suggestCount > 0 ? h("span", { className: "fss-badge warn" }, g.suggestCount + " 待审") : null,
                        h("span", { className: "fss-badge" }, String(g.items.length))
                      )
                    ),
                    h("div", { className: "fss-item-sub" }, "最高分 " + g.maxScore)
                  );
                })
              )
            ),
            // 右栏：当前分组下的结构化规则列表
            h(
              "div",
              { className: "fss-pane" },
              h(
                "div",
                { className: "fss-viewer-bar" },
                h(
                  "strong",
                  { style: { fontSize: 13 } },
                  noiseSelectedGroup === "__all__" ? "全部噪声规则" : noiseSelectedGroup
                ),
                h("span", { className: "fss-badge" }, visibleNoiseItems.length + " 条"),
                h("span", { style: { color: "var(--md-on-surface-variant)", fontSize: 12, marginLeft: "auto" } }, "五维自动打分 · 存量用户文件受硬性红线保护")
              ),
              h(
                "div",
                { className: "fss-scroll", style: { padding: "12px 14px" } },
                visibleNoiseItems.length === 0
                  ? h("div", { className: "fss-empty" }, "当前分组下暂无噪声记录")
                  : visibleNoiseItems.map(function (c) {
                      var scoreCls = Number(c.score || 0) >= 90 ? "crit" : Number(c.score || 0) >= 60 ? "high" : "";
                      var decText = c.decision === "auto_muted" ? "已静音" : c.decision === "suggest" ? "待审批" : "保护中";
                      return h(
                        "div",
                        { key: c.id, className: "fss-rule-row" },
                        h(
                          "div",
                          { className: "fss-item-top", style: { flexWrap: "wrap", gap: 10 } },
                          h(
                            "div",
                            { style: { display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 } },
                            h("span", { className: "fss-score-pill " + scoreCls, title: "五维综合得分" }, String(c.score) + "分"),
                            h(
                              "span",
                              { className: "fss-badge " + (c.decision === "auto_muted" ? "" : c.decision === "suggest" ? "warn" : "live") },
                              decText
                            ),
                            h(
                              "code",
                              {
                                style: { fontWeight: 600, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                                title: c.pattern || c.sample_path
                              },
                              c.pattern || c.sample_path
                            )
                          ),
                          h(
                            "div",
                            { className: "fss-actions", style: { flexShrink: 0 } },
                            c.auto_muted
                              ? h(
                                  "button",
                                  {
                                    type: "button",
                                    className: "fss-btn sm warn",
                                    onClick: function () {
                                      apiPost("/api/noise/revert", { pattern: c.pattern })
                                        .then(function () { flash("已撤销规则 " + c.pattern, "ok"); loadNoise(); })
                                        .catch(function (e) { flash(e.message, "err"); });
                                    }
                                  },
                                  "撤销静音"
                                )
                              : [
                                  h(
                                    "button",
                                    {
                                      key: "acc",
                                      type: "button",
                                      className: "fss-btn sm ok",
                                      onClick: function () {
                                        apiPost("/api/noise/accept", { id: c.id, purge_snapshots: false })
                                          .then(function () { flash("已加入 [auto_blacklist]", "ok"); loadNoise(); })
                                          .catch(function (e) { flash(e.message, "err"); });
                                      }
                                    },
                                    "采纳"
                                  ),
                                  h(
                                    "button",
                                    {
                                      key: "purge",
                                      type: "button",
                                      className: "fss-btn sm warn",
                                      onClick: function () {
                                        apiPost("/api/noise/accept", { id: c.id, purge_snapshots: true })
                                          .then(function () { flash("已采纳并清理历史快照", "ok"); loadNoise(); loadFiles(false); })
                                          .catch(function (e) { flash(e.message, "err"); });
                                      }
                                    },
                                    "采纳并清理"
                                  ),
                                  h(
                                    "button",
                                    {
                                      key: "dis",
                                      type: "button",
                                      className: "fss-btn sm tonal",
                                      onClick: function () {
                                        apiPost("/api/noise/dismiss", { id: c.id })
                                          .then(function () { flash("已加入放行名单", "ok"); loadNoise(); })
                                          .catch(function (e) { flash(e.message, "err"); });
                                      }
                                    },
                                    "放行"
                                  )
                                ]
                          )
                        ),
                        h(
                          "div",
                          { className: "fss-item-sub", style: { marginTop: 6 } },
                          "进程: " + (c.process || "—") + " · 命中: " + c.hits + " 次 · 正维数: " + c.positive_dims
                        ),
                        h(
                          "div",
                          { className: "fss-reasons" },
                          (c.reasons || []).map(function (r, idx) {
                            var cls = r.delta > 0 ? "pos" : r.delta < 0 ? "neg" : "";
                            var sign = r.delta > 0 ? "+" + r.delta : String(r.delta);
                            return h("span", { key: idx, className: "fss-tag " + cls, title: r.detail }, "[" + r.dimension + "] " + r.rule + " (" + sign + ")");
                          })
                        )
                      );
                    })
              )
            )
          )
        );

        /* ── Tab 3: 结构化进程树管理 + 实时事件流表格 ───────────── */
        var evFilters = [
          { id: "all", label: "核心事件" },
          { id: "snapshot", label: "快照/分支" },
          { id: "noise", label: "噪声" },
          { id: "process", label: "进程" },
          { id: "io", label: "原始 IO" }
        ];

        var eventsPanel = h(
          "div",
          { className: "fss-split" },
          // 左栏：监控进程树管理
          h(
            "div",
            { className: "fss-pane" },
            h(
              "div",
              { className: "fss-pane-head" },
              h(
                "div",
                { className: "fss-pane-head-row" },
                h("span", { className: "fss-pane-title" }, "监控进程树"),
                h("span", { className: "fss-badge live" }, pids.length + " PID")
              ),
              h("div", { style: { fontSize: 12, color: "var(--md-on-surface-variant)" } }, "ETW 实时继承所有派生子进程"),
              h(
                "div",
                { className: "fss-actions" },
                h("input", {
                  type: "number",
                  className: "fss-input",
                  style: { flex: 1 },
                  placeholder: "输入 PID…",
                  value: pidInput,
                  onChange: function (e) { setPidInput(e.target.value); }
                }),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn filled sm",
                    onClick: function () {
                      var n = parseInt(pidInput, 10);
                      if (!n || n <= 0) { flash("请输入有效 PID", "err"); return; }
                      apiPost("/api/process/add", { pid: n, label: "dsh", include_children: true })
                        .then(function () { setPidInput(""); flash("已将 PID=" + n + " 及子进程树纳入监控", "ok"); loadStatus(); })
                        .catch(function (e) { flash(e.message, "err"); });
                    }
                  },
                  "加入监控"
                )
              )
            ),
            h(
              "div",
              { className: "fss-scroll" },
              pids.length === 0
                ? h("div", { className: "fss-empty" }, "暂无动态注册 PID")
                : pids.map(function (pid) {
                    return h(
                      "div",
                      { key: pid, className: "fss-pid-row" },
                      h(
                        "div",
                        { style: { display: "flex", alignItems: "center", gap: 8 } },
                        h("span", { className: "fss-dot", style: { color: "var(--md-green)" } }),
                        h("code", { style: { fontWeight: 600, fontSize: 13 } }, "PID " + pid)
                      ),
                      h(
                        "button",
                        {
                          type: "button",
                          className: "fss-btn sm text-danger",
                          onClick: function () {
                            apiPost("/api/process/remove", { pid: pid })
                              .then(function () { flash("已移出 PID=" + pid, "ok"); loadStatus(); })
                              .catch(function (e) { flash(e.message, "err"); });
                          }
                        },
                        "移出"
                      )
                    );
                  })
            )
          ),
          // 右栏：结构化实时事件表格
          h(
            "div",
            { className: "fss-pane" },
            h(
              "div",
              { className: "fss-viewer-bar" },
              h(
                "div",
                { className: "fss-actions" },
                evFilters.map(function (ef) {
                  var active = evTypeFilter === ef.id;
                  return h(
                    "button",
                    {
                      key: ef.id,
                      type: "button",
                      className: "fss-chip filter" + (active ? " active" : ""),
                      onClick: function () { setEvTypeFilter(ef.id); }
                    },
                    active ? IconCheck() : null,
                    ef.label
                  );
                })
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm tonal",
                  style: { marginLeft: "auto" },
                  onClick: function () { setEvents([]); }
                },
                "清空事件"
              )
            ),
            h(
              "div",
              { className: "fss-ev-head" },
              h("span", null, "时间"),
              h("span", null, "事件类型"),
              h("span", null, "目标路径 / 详情"),
              h("span", { style: { textAlign: "right" } }, "操作")
            ),
            h(
              "div",
              { className: "fss-scroll" },
              visibleEvents.length === 0
                ? h("div", { className: "fss-empty" }, "等待 fssentryd 实时推送事件…")
                : visibleEvents.map(function (ev, idx) {
                    var summary = ev.path
                      ? ev.path + (ev.version !== undefined ? " (v" + ev.version + ")" : "")
                      : ev.pattern
                        ? ev.pattern + " (score=" + (ev.score !== undefined ? ev.score : "-") + ")"
                        : JSON.stringify(ev);
                    var canOpen = ev.type === "snapshot.created" && ev.path;
                    return h(
                      "div",
                      { key: idx, className: "fss-ev-row" },
                      h("span", { style: { color: "var(--md-on-surface-variant)" } }, formatClock(ev.timestamp || ev._ts)),
                      h("span", { style: { fontWeight: 600, color: "var(--md-primary)" } }, ev.type),
                      h("span", { title: summary, style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, summary),
                      h(
                        "span",
                        { style: { textAlign: "right" } },
                        canOpen
                          ? h(
                              "button",
                              {
                                type: "button",
                                className: "fss-btn sm tonal",
                                onClick: function () { setTab("snapshots"); openFile(ev.path, ""); }
                              },
                              "查看"
                            )
                          : "—"
                      )
                    );
                  })
            )
          )
        );

        return h(
          "div",
          { className: "fss-root" },
          topBar,
          noticeBar,
          confirmBar,
          h(
            "div",
            { className: "fss-body" },
            tab === "snapshots" ? snapshotsPanel : tab === "noise" ? noisePanel : eventsPanel
          )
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

      // 1. 全宽主页面（结构化 MD3 目录树 + 分组噪声治理 + 分栏进程事件）
      ctx.slots.inject("main", function () {
        return ctx.slots.register(
          { name: "main", key: PANEL_ID },
          createNativeFssentryPage({ showTitle: true })
        );
      });

      // 2. 左侧导航栏一级入口
      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 20,
            label: function () {
              return "文件快照";
            }
          },
          FssentrySidebarIcon
        );
      });

      // 3. 插件管理 -> dsh-plugin-fssentry -> 设置：轻量 MD3 摘要卡片
      ctx.slots.inject("plugins.bundle.config", function () {
        return ctx.slots.register(
          { name: "plugins.bundle.config", key: "dsh-plugin-fssentry" },
          createPluginConfigCard(function () { return layoutService; })
        );
      });

      // 4. 对话视图内按需切换全宽「文件快照」
      ctx.slots.inject("conversation.view", function () {
        return ctx.slots.register(
          {
            name: "conversation.view",
            id: "fssentry-snapshots",
            order: 40,
            label: function () {
              return "文件快照";
            }
          },
          createNativeFssentryPage({ showTitle: false })
        );
      });
    };

    return module.exports;
  }
});
