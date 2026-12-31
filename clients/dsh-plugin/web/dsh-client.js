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
      ".fss-search{width:100%;height:34px;border-radius:8px;border:1px solid transparent;background:var(--md-surface-container);color:var(--md-on-surface);padding:0 10px 0 32px;font:inherit;font-size:12.5px;outline:none;transition:background .14s,border-color .14s;}",
      ".fss-search:focus{background:var(--md-surface);border-color:var(--md-primary);}",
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
      ".fss-chevron{color:var(--md-on-surface-variant);display:inline-flex;transition:transform .14s var(--md-ease);flex-shrink:0;}",
      ".fss-chevron.open{transform:rotate(90deg);}",
      ".fss-children{margin-left:14px;padding-left:10px;border-left:1px solid var(--md-hairline);margin-top:2px;margin-bottom:4px;}",
      ".fss-section-lbl{font-size:11px;font-weight:600;letter-spacing:.03em;color:var(--md-on-surface-variant);padding:10px 10px 4px;text-transform:uppercase;}",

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

      /* Plugin Config Summary (Clean Flat) */
      ".fss-cfg{border:1px solid var(--md-hairline);border-radius:14px;padding:16px 18px;background:var(--md-surface-low);display:flex;flex-direction:column;gap:14px;}"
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
        low.indexOf("\\tmp\\") >= 0 ||
        low.indexOf("\\temp\\") >= 0
      );
    }

    /** 将文件按直接所在工作目录聚合，生成清爽的一级目录分组（无需 C:\Users\Admin\... 逐层展开） */
    function groupFilesByWorkspace(fileList) {
      var map = {};
      for (var i = 0; i < fileList.length; i++) {
        var f = fileList[i];
        var sp = splitPath(f.path);
        var dir = sp.dir || "根目录";
        var key = dir.toLowerCase();
        if (!map[key]) {
          // 缩短 C:\Users\<user>\ 为 ~\ 以便聚焦核心目录名
          var shortLabel = dir.replace(/^[A-Za-z]:\\Users\\[^\\]+\\/i, "~\\");
          map[key] = {
            key: key,
            dir: dir,
            label: shortLabel,
            isSystem: isSystemOrCachePath(f.path),
            files: [],
            totalVersions: 0
          };
        }
        map[key].files.push({
          path: f.path,
          name: sp.name,
          dir: dir,
          version_count: Number(f.version_count || 0)
        });
        map[key].totalVersions += Number(f.version_count || 0);
      }

      var groups = Object.keys(map).map(function (k) {
        var g = map[k];
        g.files.sort(function (a, b) {
          return b.version_count - a.version_count || a.name.localeCompare(b.name);
        });
        return g;
      });

      groups.sort(function (a, b) {
        if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
        return b.totalVersions - a.totalVersions || a.label.localeCompare(b.label);
      });
      return groups;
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
        var st = React.useState({ online: null, status: null, files: 0, noise: 0, error: "" });
        var state = st[0], setState = st[1];
        var repoInputSt = React.useState("");
        var repoInput = repoInputSt[0], setRepoInput = repoInputSt[1];
        var msgSt = React.useState(null);
        var msg = msgSt[0], setMsg = msgSt[1];

        var refresh = React.useCallback(function () {
          Promise.all([
            apiGet("/api/status"),
            apiGet("/api/files").catch(function () { return { files: [] }; }),
            apiGet("/api/noise").catch(function () { return { candidates: [] }; })
          ])
            .then(function (arr) {
              var suggest = (arr[2].candidates || []).filter(function (c) { return c.decision === "suggest"; }).length;
              setState({ online: true, status: arr[0], files: (arr[1].files || []).length, noise: suggest, error: "" });
              if (arr[0] && arr[0].repo_path) setRepoInput(arr[0].repo_path);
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
            { className: "fss-cfg" },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } },
              h(
                "div",
                null,
                h("div", { style: { fontSize: 14, fontWeight: 600 } }, "文件快照守护进程"),
                h(
                  "div",
                  { className: "fss-status-txt " + (state.online === true ? "online" : state.online === false ? "offline" : ""), style: { marginTop: 4 } },
                  h("span", { className: "fss-dot" }),
                  state.online === true ? "fssentryd 运行中" : state.online === false ? "未连接 fssentryd" : "连接中…"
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
                          try { layout.selectPanel(PANEL_ID); }
                          catch (err) { setMsg({ kind: "err", text: "跳转失败: " + err.message }); }
                        }
                      },
                      "打开全屏快照控制台 →"
                    )
                  : null,
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn outlined",
                    onClick: function () {
                      apiPost("/api/config/reload", {})
                        .then(function (r) { setMsg({ kind: "ok", text: "配置已热重载（白名单 " + r.process_count + " 项）" }); refresh(); })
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
                  { className: "fss-strip " + msg.kind, style: { borderRadius: 8, border: "none", padding: "7px 12px" } },
                  h("span", null, msg.text),
                  h("button", { type: "button", className: "fss-btn sm", onClick: function () { setMsg(null); } }, "关闭")
                )
              : null,
            h(
              "div",
              { style: { display: "flex", gap: 28, fontSize: 12.5, color: "var(--md-on-surface-variant)", flexWrap: "wrap" } },
              h("span", null, "已追踪文件 ", h("strong", { style: { color: "var(--md-on-surface)" } }, String(state.files))),
              h("span", null, "监控进程 ", h("strong", { style: { color: "var(--md-on-surface)" } }, String(pids.length) + " PID")),
              h("span", null, "待审批噪声 ", h("strong", { style: { color: "var(--md-on-surface)" } }, String(state.noise)))
            ),
            h(
              "div",
              { style: { display: "flex", flexDirection: "column", gap: 6, paddingTop: 10, borderTop: "1px solid var(--md-hairline)" } },
              h("label", { style: { fontSize: 12, color: "var(--md-on-surface-variant)", fontWeight: 500 } }, "快照仓库目录（支持环境变量如 %ProgramData%\\fssentry\\repo 或任意盘符路径）"),
              h(
                "div",
                { className: "fss-actions" },
                h("input", {
                  type: "text",
                  className: "fss-input fss-mono",
                  style: { flex: 1, minWidth: 220 },
                  placeholder: "例如 D:\\fssentry-repo",
                  value: repoInput,
                  onChange: function (e) { setRepoInput(e.target.value); }
                }),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn sm tonal",
                    disabled: !repoInput.trim(),
                    onClick: function () {
                      apiPost("/api/config/repo", { repo_path: repoInput.trim(), migrate: true, delete_old: true })
                        .then(function (r) {
                          var detail = r.migrated
                            ? (r.deleted_old ? "（已迁移快照并清理旧目录）" : "（已迁移快照）")
                            : "";
                          setMsg({ kind: "ok", text: "快照仓库已切换至 " + r.repo_path + " · " + r.tracked_files + " 个文件 " + detail });
                          refresh();
                        })
                        .catch(function (e) { setMsg({ kind: "err", text: "修改失败: " + e.message }); });
                    }
                  },
                  "迁移并切换"
                )
              )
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

        // 默认隐藏系统/缓存噪声文件，不分散注意力
        var showSysSt = React.useState(false);
        var showSystemFiles = showSysSt[0], setShowSystemFiles = showSysSt[1];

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
        var noiseFilterSt = React.useState("all");
        var noiseFilter = noiseFilterSt[0], setNoiseFilter = noiseFilterSt[1];
        var noiseGroupBySt = React.useState("process");
        var noiseGroupBy = noiseGroupBySt[0], setNoiseGroupBy = noiseGroupBySt[1];
        var noiseSelGrpSt = React.useState("__all__");
        var noiseSelectedGroup = noiseSelGrpSt[0], setNoiseSelectedGroup = noiseSelGrpSt[1];
        var noiseSearchSt = React.useState("");
        var noiseSearch = noiseSearchSt[0], setNoiseSearch = noiseSearchSt[1];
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
            .then(function (data) { setStatus({ online: true, data: data, error: "" }); })
            .catch(function (err) { setStatus({ online: false, data: null, error: err.message }); });
        }, []);

        var loadFiles = React.useCallback(function () {
          return apiGet("/api/files")
            .then(function (res) { setFiles(res.files || []); })
            .catch(function () {});
        }, []);

        var loadNoise = React.useCallback(function () {
          return apiGet("/api/noise")
            .then(function (res) { setNoiseList(res.candidates || []); })
            .catch(function () {});
        }, []);

        var openFile = React.useCallback(function (filePath, branch) {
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
            .catch(function (err) { flash("读取版本失败: " + err.message, "err"); });
        }, [flash]);

        React.useEffect(function () {
          ensureNativeStyles();
          loadStatus();
          loadFiles();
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
                if (ev.type === "snapshot.created" || ev.type === "branch.changed") loadFiles();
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

        var allGroups = React.useMemo(function () {
          return groupFilesByWorkspace(files);
        }, [files]);

        var hiddenSystemFileCount = React.useMemo(function () {
          var n = 0;
          for (var i = 0; i < allGroups.length; i++) {
            if (allGroups[i].isSystem) n += allGroups[i].files.length;
          }
          return n;
        }, [allGroups]);

        var userGroups = React.useMemo(function () {
          return allGroups.filter(function (g) { return !g.isSystem; });
        }, [allGroups]);

        var visibleGroups = React.useMemo(function () {
          var kw = fileFilter.trim().toLowerCase();
          var base = (showSystemFiles || kw) ? allGroups : userGroups;
          if (!kw) return base;
          var out = [];
          for (var i = 0; i < base.length; i++) {
            var g = base[i];
            var matched = g.files.filter(function (f) {
              return f.path.toLowerCase().indexOf(kw) >= 0;
            });
            if (matched.length > 0) {
              out.push(Object.assign({}, g, { files: matched }));
            }
          }
          return out;
        }, [allGroups, userGroups, showSystemFiles, fileFilter]);

        var recentUserFiles = React.useMemo(function () {
          var arr = [];
          for (var i = 0; i < userGroups.length; i++) {
            for (var j = 0; j < userGroups[i].files.length; j++) {
              arr.push(userGroups[i].files[j]);
            }
          }
          arr.sort(function (a, b) { return b.version_count - a.version_count || a.name.localeCompare(b.name); });
          return arr.slice(0, 8);
        }, [userGroups]);

        var noiseStats = React.useMemo(function () {
          var suggest = 0, autoMuted = 0, normal = 0;
          for (var i = 0; i < noiseList.length; i++) {
            if (noiseList[i].decision === "suggest") suggest++;
            else if (noiseList[i].decision === "auto_muted") autoMuted++;
            else normal++;
          }
          return { total: noiseList.length, suggest: suggest, autoMuted: autoMuted, normal: normal };
        }, [noiseList]);

        var noiseFiltered = React.useMemo(function () {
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
            showTitle ? h("h1", { className: "fss-title" }, "文件快照") : null,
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
                  onClick: function () { setTab("noise"); loadNoise(); }
                },
                "噪声治理",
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
              "span",
              {
                className: "fss-status-txt " + (status.online === true ? "online" : status.online === false ? "offline" : ""),
                title: status.data ? status.data.repo_path : status.error
              },
              h("span", { className: "fss-dot" }),
              status.online === true ? "运行中" : status.online === false ? "未连接" : "连接中"
            ),
            h(
              "button",
              {
                type: "button",
                className: "fss-btn",
                onClick: function () {
                  apiPost("/api/config/reload", {})
                    .then(function (r) { flash("配置已热重载（白名单 " + r.process_count + " 项）", "ok"); loadStatus(); })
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
                  loadFiles();
                  loadNoise();
                  if (selectedFile) openFile(selectedFile, selectedBranch);
                }
              },
              "刷新"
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

        /* ── Diff / 原文渲染 ──────────────────────────────────── */
        var renderViewerContent = function () {
          if (viewer.loading) return h("div", { className: "fss-empty" }, "加载中…");
          if (viewer.error) return h("div", { className: "fss-empty" }, "加载失败: " + viewer.error);

          if (viewMode === "diff" && viewer.diff) {
            var deletedBanner = viewer.diff.working_deleted
              ? h(
                  "div",
                  { className: "fss-strip warn", style: { borderRadius: 6, marginBottom: 12, border: "1px solid rgba(180,83,9,0.2)" } },
                  h("span", null, "磁盘上的原文件已被删除 — 下方为快照 v" + (diffFrom !== null ? diffFrom : selectedVersion) + " 的被删内容，点击右上角「恢复到 v" + selectedVersion + "」即可一键还原。")
                )
              : null;
            if (viewer.diff.is_binary) {
              return h(
                "div",
                null,
                deletedBanner,
                h("div", { className: "fss-empty" }, viewer.diff.working_deleted ? "二进制原文件已从磁盘删除，点击右上角「恢复到 v" + selectedVersion + "」即可还原" : "二进制文件，不支持文本行级对比")
              );
            }
            if (!viewer.diff.hunks || viewer.diff.hunks.length === 0) {
              return h(
                "div",
                null,
                deletedBanner,
                h("div", { className: "fss-empty" }, viewer.diff.working_deleted ? "原文件已从磁盘删除，且快照内容为空（0 字节）" : "所选两个版本内容一致，无差异")
              );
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
            var showDeletedBanner = viewer.show.working_deleted
              ? h(
                  "div",
                  { className: "fss-strip warn", style: { borderRadius: 6, marginBottom: 12, border: "1px solid rgba(180,83,9,0.2)" } },
                  h("span", null, "磁盘上的原文件已被删除 — 以下展示快照内容，点击右上角「恢复到 v" + selectedVersion + "」即可还原。")
                )
              : null;
            if (viewer.show.is_binary) {
              return h("div", null, showDeletedBanner, h("div", { className: "fss-empty" }, "二进制文件（" + formatBytes(viewer.show.size) + "）"));
            }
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
            h("h2", { className: "fss-ov-title" }, "工作区快照概览"),
            h("div", { className: "fss-ov-sub" }, "从左侧展开工作目录，或点击下方文件进入对比与版本回滚。")
          ),
          h(
            "div",
            { className: "fss-ov-metrics" },
            h("div", null, h("div", { className: "fss-ov-mval" }, String(userGroups.length)), h("div", { className: "fss-ov-mlbl" }, "工作目录")),
            h("div", null, h("div", { className: "fss-ov-mval" }, String(userFileCount)), h("div", { className: "fss-ov-mlbl" }, "工作区文件")),
            h("div", null, h("div", { className: "fss-ov-mval" }, String(pids.length)), h("div", { className: "fss-ov-mlbl" }, "监控中进程")),
            hiddenSystemFileCount > 0
              ? h("div", null, h("div", { className: "fss-ov-mval", style: { color: "var(--md-on-surface-variant)" } }, String(hiddenSystemFileCount)), h("div", { className: "fss-ov-mlbl" }, "已折叠系统/缓存文件"))
              : null
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 0 18px", borderBottom: "1px solid var(--md-hairline)", marginBottom: 20, flexWrap: "wrap" } },
            repoEdit.editing
              ? h(
                  "div",
                  { className: "fss-actions", style: { flex: 1, minWidth: 280 } },
                  h("span", { style: { fontSize: 12.5, color: "var(--md-on-surface-variant)" } }, "快照仓库:"),
                  h("input", {
                    type: "text",
                    className: "fss-input fss-mono",
                    style: { flex: 1, minWidth: 240 },
                    placeholder: "例如 D:\\fssentry-repo",
                    value: repoEdit.value,
                    onChange: function (e) { setRepoEdit({ editing: true, value: e.target.value }); }
                  }),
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
                            var detail = r.migrated
                              ? (r.deleted_old ? "（已自动迁移快照并删除旧目录）" : "（已自动迁移快照）")
                              : "";
                            flash("快照仓库已切换至 " + r.repo_path + " " + detail, "ok");
                            setSelectedFile("");
                            loadStatus();
                            loadFiles();
                          })
                          .catch(function (e) { flash("修改仓库路径失败: " + e.message, "err"); });
                      }
                    },
                    "迁移并切换"
                  ),
                  h("button", { type: "button", className: "fss-btn sm", onClick: function () { setRepoEdit({ editing: false, value: "" }); } }, "取消")
                )
              : [
                  h(
                    "div",
                    { key: "path", style: { fontSize: 12.5, color: "var(--md-on-surface-variant)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                    "快照仓库位置: ",
                    h("span", { className: "fss-mono", style: { color: "var(--md-on-surface)" } }, (status.data && status.data.repo_path) || "—")
                  ),
                  h(
                    "button",
                    {
                      key: "edit",
                      type: "button",
                      className: "fss-btn sm outlined",
                      onClick: function () { setRepoEdit({ editing: true, value: (status.data && status.data.repo_path) || "" }); }
                    },
                    "修改路径"
                  )
                ]
          ),
          h("div", { className: "fss-section-lbl", style: { paddingLeft: 0, marginBottom: 6 } }, "最近活跃的工作区文件"),
          recentUserFiles.length === 0
            ? h("div", { className: "fss-empty", style: { textAlign: "left", padding: "16px 0" } }, status.online === false ? "请先启动 fssentryd 守护进程" : "暂无工作区文件记录，编辑代码后将自动捕获快照。")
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
                "← 概览"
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
                "版本历史 (" + versions.length + ")"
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
                    h("span", { key: "arr", style: { opacity: 0.5 } }, "→"),
                    h(
                      "select",
                      {
                        key: "to",
                        className: "fss-select",
                        value: String(diffTo),
                        onChange: function (e) { setDiffTo(e.target.value === "working" ? "working" : Number(e.target.value)); }
                      },
                      [h("option", { key: "working", value: "working" }, "working (磁盘当前)")].concat(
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
                  onClick: function () {
                    setPendingConfirm({
                      message: "确认将 \"" + splitPath(selectedFile).name + "\" 恢复到 v" + selectedVersion + "？（后续版本自动备份到分支）",
                      onConfirm: function () {
                        apiPost("/api/restore", { path: selectedFile, version: selectedVersion })
                          .then(function (r) {
                            flash(r.created_branch ? "已恢复到 v" + r.version + "，原后续版本已备份至 " + r.created_branch : "已恢复到 v" + r.version, "ok");
                            openFile(selectedFile, "");
                            loadFiles();
                          })
                          .catch(function (e) { flash("恢复失败: " + e.message, "err"); });
                      }
                    });
                  }
                },
                "恢复到 v" + (selectedVersion !== null ? selectedVersion : "")
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn sm danger",
                  onClick: function () {
                    setPendingConfirm({
                      message: "确认删除 \"" + splitPath(selectedFile).name + "\" 的全部历史快照？（不影响磁盘文件）",
                      onConfirm: function () {
                        apiPost("/api/file/delete", { path: selectedFile })
                          .then(function () {
                            flash("已删除快照记录", "ok");
                            setSelectedFile("");
                            setVersions([]);
                            setBranches([]);
                            setSelectedVersion(null);
                            loadFiles();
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
                                        .then(function () { flash("已删除分支 " + b, "ok"); openFile(selectedFile, ""); })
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

        var snapshotsPanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-rail" },
            h(
              "div",
              { className: "fss-rail-head" },
              h(
                "div",
                { className: "fss-search-wrap" },
                h("span", { className: "fss-search-ico" }, IconSearch()),
                h("input", {
                  type: "search",
                  className: "fss-search",
                  placeholder: "搜索文件或目录…",
                  value: fileFilter,
                  onChange: function (e) { setFileFilter(e.target.value); }
                })
              )
            ),
            h(
              "div",
              { className: "fss-rail-scroll" },
              h("div", { className: "fss-section-lbl" }, "工作目录"),
              visibleGroups.length === 0
                ? h("div", { className: "fss-empty", style: { padding: "24px 12px" } }, "暂无匹配目录")
                : visibleGroups.map(function (g) {
                    var open = Boolean(fileFilter.trim()) || Boolean(expandedDirs[g.key]);
                    return h(
                      "div",
                      { key: g.key },
                      h(
                        "div",
                        {
                          className: "fss-row",
                          title: g.dir,
                          onClick: function () {
                            setExpandedDirs(function (prev) {
                              var next = Object.assign({}, prev);
                              next[g.key] = !open;
                              return next;
                            });
                          }
                        },
                        h("span", { className: "fss-chevron" + (open ? " open" : "") }, IconChevron()),
                        h("span", { style: { color: "var(--md-primary)", display: "inline-flex", opacity: 0.85 } }, IconFolder()),
                        h("span", { className: "fss-row-title" }, g.label),
                        h("span", { className: "fss-row-meta" }, String(g.files.length))
                      ),
                      open
                        ? h(
                            "div",
                            { className: "fss-children" },
                            g.files.map(function (f) {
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
          selectedFile ? fileFocusedStage : h("div", { className: "fss-stage" }, overviewStage)
        );

        /* ── Tab 2: 克制的噪声治理（左分组导航 + 右紧凑单行表，点击行展开明细） ── */
        var noisePanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-rail" },
            h(
              "div",
              { className: "fss-rail-head" },
              h(
                "div",
                { className: "fss-search-wrap" },
                h("span", { className: "fss-search-ico" }, IconSearch()),
                h("input", {
                  type: "search",
                  className: "fss-search",
                  placeholder: "搜索规则或进程…",
                  value: noiseSearch,
                  onChange: function (e) { setNoiseSearch(e.target.value); }
                })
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
                  h("option", { value: "all" }, "全部 (" + noiseStats.total + ")"),
                  h("option", { value: "suggest" }, "待审批 (" + noiseStats.suggest + ")"),
                  h("option", { value: "auto_muted" }, "已静音 (" + noiseStats.autoMuted + ")"),
                  h("option", { value: "normal" }, "保护中 (" + noiseStats.normal + ")")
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
                  (noiseSelectedGroup === "__all__" ? "全部噪声规则" : noiseSelectedGroup) + " · " + visibleNoiseItems.length + " 条"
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
                              message: "批量采纳当前视图中全部 " + pendingInView.length + " 条待审噪声规则（加入黑名单并清理对应噪声快照）？",
                              onConfirm: function () {
                                Promise.all(
                                  pendingInView.map(function (item) {
                                    return apiPost("/api/noise/accept", { id: item.id, purge_snapshots: true }).catch(function () {});
                                  })
                                ).then(function () {
                                  flash("已批量采纳 " + pendingInView.length + " 条噪声规则", "ok");
                                  loadNoise();
                                  loadFiles();
                                });
                              }
                            });
                          }
                        },
                        "全部采纳并清理 (" + pendingInView.length + ")"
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
              h("span", null, "规则路径（点击行查看五维评分明细）"),
              h("span", { style: { textAlign: "right" } }, "操作")
            ),
            h(
              "div",
              { style: { flex: 1, minHeight: 0, overflowY: "auto" } },
              foldedNoiseRows.length === 0
                ? h("div", { className: "fss-empty" }, "暂无噪声规则记录")
                : foldedNoiseRows.map(function (row) {
                    // 单条直接展示；同目录 >=2 条自动合并为一条折叠行
                    if (row.items.length === 1) {
                      var c = row.items[0];
                      var isOpen = expandedNoiseId === c.id;
                      var decText = c.decision === "auto_muted" ? "已静音" : c.decision === "suggest" ? "待审批" : "保护中";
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
                                        .then(function () { flash("已撤销静音 " + c.pattern, "ok"); loadNoise(); })
                                        .catch(function (e) { flash(e.message, "err"); });
                                    }
                                  },
                                  "撤销静音"
                                )
                              : [
                                  h("button", { key: "acc", type: "button", className: "fss-btn sm ok", onClick: function () { apiPost("/api/noise/accept", { id: c.id, purge_snapshots: false }).then(function () { flash("已加入黑名单", "ok"); loadNoise(); }).catch(function (e) { flash(e.message, "err"); }); } }, "采纳"),
                                  h("button", { key: "prg", type: "button", className: "fss-btn sm warn", onClick: function () { apiPost("/api/noise/accept", { id: c.id, purge_snapshots: true }).then(function () { flash("已采纳并清理快照", "ok"); loadNoise(); loadFiles(); }).catch(function (e) { flash(e.message, "err"); }); } }, "清理"),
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
                                  return "[" + r.dimension + "] " + r.rule + " (" + (r.delta > 0 ? "+" + r.delta : r.delta) + ")";
                                }).join("  ·  ")
                              )
                            )
                          : null
                      );
                    }

                    // 合并行（同目录多条规则折叠为一行）
                    var grpOpen = expandedNoiseId === row.key;
                    var grpDecText = row.auto_muted ? "已静音" : "待审批";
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
                          h("span", { className: "fss-mono", style: { fontSize: 12, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: row.dir + "\\*" }, row.dir + "\\*"),
                          h("span", { className: "fss-row-meta" }, row.items.length + " 项合并")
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
                                      .then(function () { flash("已撤销该目录 " + row.items.length + " 条静音规则", "ok"); loadNoise(); });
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
                                  "采纳(" + row.items.length + ")"
                                ),
                                h(
                                  "button",
                                  {
                                    key: "gprg",
                                    type: "button",
                                    className: "fss-btn sm warn",
                                    onClick: function () {
                                      Promise.all(row.items.map(function (it) { return apiPost("/api/noise/accept", { id: it.id, purge_snapshots: true }).catch(function () {}); }))
                                        .then(function () { flash("已合并采纳并清理 " + row.items.length + " 条规则", "ok"); loadNoise(); loadFiles(); });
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
                            h("div", null, "共合并 " + row.items.length + " 项 · 总命中 " + row.totalHits + " 次"),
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
          { id: "noise", label: "噪声" }
        ];

        function formatEventMeta(ev) {
          if (ev.type === "io.event") return decodeOpcode(ev.opcode);
          if (ev.type === "snapshot.created") return { label: "SNAPSHOT", color: "var(--md-green)" };
          if (ev.type === "branch.changed") return { label: "BRANCH", color: "var(--md-primary)" };
          if (ev.type === "noise.suggested") return { label: "待审噪声", color: "var(--md-amber)" };
          if (ev.type === "noise.auto_muted") return { label: "已静音", color: "var(--md-on-surface-variant)" };
          if (ev.type === "process.changed") {
            return ev.action === "remove"
              ? { label: "进程移出", color: "var(--md-on-surface-variant)" }
              : { label: "进程接入", color: "var(--md-primary)" };
          }
          return { label: ev.type || "EVENT", color: "var(--md-on-surface-variant)" };
        }

        var filteredRunning = React.useMemo(function () {
          var kw = procSearch.trim().toLowerCase();
          if (!kw) return runningProcs;
          return runningProcs.filter(function (p) {
            return p.name.toLowerCase().indexOf(kw) >= 0 || String(p.pid).indexOf(kw) >= 0;
          });
        }, [runningProcs, procSearch]);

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
                { style: { flex: 1, minWidth: 0 } },
                h("div", { className: "fss-row-title", style: { fontWeight: depth === 0 ? 600 : 500 } }, node.name),
                h(
                  "div",
                  { className: "fss-row-meta fss-mono", style: { fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } },
                  "PID " + node.pid + (node.descCount > 0 ? " · +" + node.descCount + " 子进程" : "")
                )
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
                      .then(function () { flash("已移出 " + node.name + " (PID " + node.pid + ")", "ok"); loadStatus(); })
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
            { className: "fss-rail" },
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
              h(
                "div",
                { style: { fontSize: 12, color: "var(--md-on-surface-variant)" } },
                pickerOpen
                  ? "直接点选正在运行的程序即可永久监控（无需记 PID）"
                  : processTree.roots.length + " 个主程序 · 共 " + processTree.totalCount + " 个进程"
              ),
              pickerOpen
                ? h(
                    "div",
                    { className: "fss-search-wrap", style: { marginTop: 2 } },
                    h("span", { className: "fss-search-ico" }, IconSearch()),
                    h("input", {
                      type: "search",
                      className: "fss-search",
                      placeholder: "搜索运行中程序，如 Code.exe…",
                      value: procSearch,
                      onChange: function (e) { setProcSearch(e.target.value); }
                    })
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
                          h(
                            "div",
                            { style: { flex: 1, minWidth: 0 } },
                            h("div", { className: "fss-row-title" }, rp.name),
                            h("div", { className: "fss-row-meta fss-mono", style: { fontSize: 11 } }, "PID " + rp.pid)
                          ),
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
                ? h("div", { className: "fss-empty" }, "等待实时 WRITE / READ / 快照事件…")
                : visibleEvents.map(function (ev, idx) {
                    var meta = formatEventMeta(ev);
                    var procTag = ev.process ? "[" + ev.process + "] " : "";
                    var summary = ev.path
                      ? procTag + ev.path + (ev.version !== undefined ? " (v" + ev.version + ")" : "")
                      : ev.pattern
                        ? ev.pattern + (ev.score !== undefined ? " · " + ev.score + "分" : "")
                        : ev.name
                          ? "程序 " + ev.name + (ev.monitored_count !== undefined ? " · 当前监控 " + ev.monitored_count + " 个进程" : "")
                          : ev.pid
                            ? "PID " + ev.pid + (ev.monitored_count !== undefined ? " · 当前监控 " + ev.monitored_count + " 个进程" : "")
                            : JSON.stringify(ev);
                    var canOpen = (ev.type === "snapshot.created" || (ev.type === "io.event" && (Number(ev.opcode) === 68 || Number(ev.opcode) === 70 || Number(ev.opcode) === 71))) && ev.path;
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
                            ? h("button", { type: "button", className: "fss-btn sm warn", onClick: function () { apiPost("/api/noise/revert", { pattern: ev.pattern }).then(function () { flash("已撤销静音 " + ev.pattern, "ok"); loadNoise(); }).catch(function (e) { flash(e.message, "err"); }); } }, "撤销")
                            : ""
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
          tab === "snapshots" ? snapshotsPanel : tab === "noise" ? noisePanel : eventsPanel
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
            label: function () { return "文件快照"; }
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
            label: function () { return "文件快照"; }
          },
          createNativeFssentryPage({ showTitle: false })
        );
      });
    };

    return module.exports;
  }
});
