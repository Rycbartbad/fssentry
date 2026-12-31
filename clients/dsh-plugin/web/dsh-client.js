/**
 * @file dsh-client.js
 * @description DeepSeek Harness 桌面端原生 React UI 插件（零 iframe、无需外部浏览器）
 *              - 左侧导航栏一级入口（sidebar.panellist + main）：一键进入全宽「文件快照」主页面，与「插件」「自动化任务」平级
 *              - 插件设置卡片（plugins.bundle.config）：轻量状态摘要 + 一键跳转全宽控制台按钮（不再在窄卡片里硬塞三栏视图）
 *              - 对话视图入口（conversation.view）：会话内按需全宽查看快照
 */
window.__ModuleLoader__.load({
  id: "dsh-plugin-fssentry",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");
    var h = React.createElement;

    var PANEL_ID = "fssentry";
    var STYLE_ATTR = "data-fssentry-native-ui-v2";
    var NATIVE_CSS = [
      ".fss-root{--fss-bg:var(--dsw-alias-bg-base,var(--bg-base,transparent));--fss-sidebar:var(--dsw-alias-bg-sidebar,rgba(127,127,127,0.035));--fss-subtle:var(--dsw-alias-bg-subtle,rgba(127,127,127,0.07));--fss-hover:var(--dsw-alias-bg-hover,rgba(127,127,127,0.11));--fss-active:var(--dsw-alias-bg-selected,rgba(77,107,254,0.10));--fss-border:var(--dsw-alias-border-l1,rgba(127,127,127,0.18));--fss-border-strong:var(--dsw-alias-border-l2,rgba(127,127,127,0.30));--fss-text:var(--dsw-alias-text-primary,var(--dsw-alias-label-primary,inherit));--fss-muted:var(--dsw-alias-text-secondary,var(--dsw-alias-label-secondary,rgba(127,127,127,0.85)));--fss-brand:var(--dsw-alias-brand-primary,#4d6bfe);--fss-green:#16a34a;--fss-green-bg:rgba(22,163,74,0.12);--fss-red:#dc2626;--fss-red-bg:rgba(220,38,38,0.11);--fss-amber:#d97706;--fss-amber-bg:rgba(217,119,6,0.13);display:flex;flex-direction:column;width:100%;height:100%;min-height:0;min-width:0;color:var(--fss-text);background:var(--fss-bg);font-family:inherit;font-size:13px;box-sizing:border-box;}",
      ".fss-root *{box-sizing:border-box;}",
      ".fss-page-head{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 22px;border-bottom:1px solid var(--fss-border);flex-wrap:wrap;flex-shrink:0;}",
      ".fss-head-left{display:flex;align-items:center;gap:14px;flex-wrap:wrap;min-width:0;}",
      ".fss-title{margin:0;font-size:16px;font-weight:600;letter-spacing:-0.01em;}",
      ".fss-seg{display:inline-flex;background:var(--fss-subtle);padding:3px;border-radius:10px;gap:2px;}",
      ".fss-seg-btn{border:none;background:transparent;color:var(--fss-muted);padding:5px 12px;border-radius:8px;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:background .14s,color .14s;white-space:nowrap;}",
      ".fss-seg-btn:hover{color:var(--fss-text);}",
      ".fss-seg-btn.active{background:var(--fss-bg);color:var(--fss-text);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,0.07);}",
      ".fss-badge{font-size:11px;padding:1px 6px;border-radius:999px;background:var(--fss-subtle);color:var(--fss-muted);font-weight:600;}",
      ".fss-badge.warn{background:var(--fss-amber-bg);color:var(--fss-amber);}",
      ".fss-badge.live{background:var(--fss-green-bg);color:var(--fss-green);}",
      ".fss-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}",
      ".fss-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;background:var(--fss-subtle);color:var(--fss-muted);white-space:nowrap;}",
      ".fss-pill.online{background:var(--fss-green-bg);color:var(--fss-green);}",
      ".fss-pill.offline{background:var(--fss-red-bg);color:var(--fss-red);}",
      ".fss-dot{width:7px;height:7px;border-radius:50%;background:currentColor;flex-shrink:0;}",
      ".fss-btn{border:1px solid var(--fss-border);background:transparent;color:var(--fss-text);padding:6px 12px;border-radius:8px;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;transition:background .14s,border-color .14s;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;}",
      ".fss-btn:hover:not(:disabled){background:var(--fss-hover);border-color:var(--fss-border-strong);}",
      ".fss-btn:disabled{opacity:.42;cursor:not-allowed;}",
      ".fss-btn.sm{padding:3px 8px;font-size:11.5px;}",
      ".fss-btn.soft{background:var(--fss-subtle);border-color:transparent;}",
      ".fss-btn.brand{background:var(--fss-brand);border-color:var(--fss-brand);color:#fff;}",
      ".fss-btn.brand:hover:not(:disabled){opacity:.92;}",
      ".fss-btn.ok{background:var(--fss-green-bg);border-color:transparent;color:var(--fss-green);}",
      ".fss-btn.warn{background:var(--fss-amber-bg);border-color:transparent;color:var(--fss-amber);}",
      ".fss-btn.danger{background:transparent;border-color:transparent;color:var(--fss-red);}",
      ".fss-btn.danger:hover:not(:disabled){background:var(--fss-red-bg);}",
      ".fss-input,.fss-select{background:var(--fss-subtle);color:var(--fss-text);border:1px solid transparent;border-radius:8px;padding:7px 11px;font:inherit;font-size:12.5px;outline:none;min-width:0;}",
      ".fss-input:focus,.fss-select:focus{border-color:var(--fss-brand);background:var(--fss-bg);}",
      ".fss-notice{padding:9px 22px;font-size:12.5px;border-bottom:1px solid var(--fss-border);display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--fss-subtle);flex-shrink:0;}",
      ".fss-notice.ok{background:var(--fss-green-bg);color:var(--fss-green);}",
      ".fss-notice.err{background:var(--fss-red-bg);color:var(--fss-red);}",
      ".fss-notice.warn{background:var(--fss-amber-bg);color:var(--fss-amber);}",
      ".fss-body{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden;}",
      ".fss-grid{display:grid;grid-template-columns:280px 230px minmax(0,1fr);flex:1;min-height:0;min-width:0;overflow:hidden;}",
      "@media (max-width:960px){.fss-grid{grid-template-columns:220px 180px minmax(0,1fr);}}",
      "@media (max-width:720px){.fss-grid{grid-template-columns:1fr;grid-template-rows:200px 170px minmax(0,1fr);}}",
      ".fss-col{display:flex;flex-direction:column;min-height:0;min-width:0;border-right:1px solid var(--fss-border);overflow:hidden;}",
      ".fss-col:last-child{border-right:none;}",
      ".fss-col-head{padding:12px 14px;border-bottom:1px solid var(--fss-border);flex-shrink:0;display:flex;flex-direction:column;gap:6px;background:var(--fss-sidebar);}",
      ".fss-scroll{flex:1;min-height:0;overflow-y:auto;padding:10px;}",
      ".fss-item{padding:9px 11px;border-radius:10px;cursor:pointer;margin-bottom:3px;transition:background .12s;}",
      ".fss-item:hover{background:var(--fss-hover);}",
      ".fss-item.active{background:var(--fss-active);}",
      ".fss-item.active .fss-item-title{color:var(--fss-brand);}",
      ".fss-item-top{display:flex;justify-content:space-between;align-items:center;gap:8px;min-width:0;}",
      ".fss-item-title{font-weight:500;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".fss-item-sub{font-size:11.5px;color:var(--fss-muted);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:3px;}",
      ".fss-ver-item{position:relative;padding:9px 11px 9px 24px;border-radius:10px;cursor:pointer;margin-bottom:3px;transition:background .12s;}",
      ".fss-ver-item:hover{background:var(--fss-hover);}",
      ".fss-ver-item.active{background:var(--fss-active);}",
      ".fss-ver-item::before{content:'';position:absolute;left:10px;top:15px;width:7px;height:7px;border-radius:50%;background:var(--fss-border-strong);}",
      ".fss-ver-item.active::before{background:var(--fss-brand);}",
      ".fss-branch-box{padding:10px 12px;border-bottom:1px solid var(--fss-border);background:var(--fss-sidebar);flex-shrink:0;}",
      ".fss-branch-row{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;border-radius:8px;font-size:12px;margin-bottom:2px;}",
      ".fss-branch-row.active{background:var(--fss-active);color:var(--fss-brand);font-weight:500;}",
      ".fss-viewer-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid var(--fss-border);flex-shrink:0;background:var(--fss-sidebar);}",
      ".fss-viewer-body{flex:1;min-height:0;min-width:0;overflow:auto;padding:16px 20px;font-family:'Cascadia Code',ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px;line-height:1.65;}",
      ".fss-hunk{border:1px solid var(--fss-border);border-radius:10px;overflow:hidden;margin-bottom:14px;background:var(--fss-bg);}",
      ".fss-hunk-head{padding:6px 12px;background:var(--fss-active);color:var(--fss-brand);font-size:12px;border-bottom:1px solid var(--fss-border);font-weight:500;}",
      ".fss-hunk-scroll{overflow-x:auto;}",
      ".fss-diff-tbl{width:100%;border-collapse:collapse;}",
      ".fss-diff-tbl td{padding:2px 10px;vertical-align:top;white-space:pre;}",
      ".fss-diff-tbl td.ln{width:46px;min-width:46px;text-align:right;color:var(--fss-muted);border-right:1px solid var(--fss-border);user-select:none;opacity:.75;}",
      ".fss-diff-tbl td.op{width:22px;min-width:22px;text-align:center;font-weight:700;user-select:none;}",
      ".fss-diff-add{background:var(--fss-green-bg);}",
      ".fss-diff-add td.op{color:var(--fss-green);}",
      ".fss-diff-rem{background:var(--fss-red-bg);}",
      ".fss-diff-rem td.op{color:var(--fss-red);}",
      ".fss-pre{margin:0;white-space:pre;overflow-x:auto;background:var(--fss-sidebar);border:1px solid var(--fss-border);border-radius:10px;padding:14px 16px;}",
      ".fss-page-pad{padding:16px 22px;overflow-y:auto;flex:1;min-height:0;}",
      ".fss-card{border:1px solid var(--fss-border);border-radius:12px;padding:14px 16px;margin-bottom:12px;background:var(--fss-sidebar);}",
      ".fss-reasons{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;}",
      ".fss-tag{font-size:11.5px;padding:2px 8px;border-radius:6px;background:var(--fss-subtle);color:var(--fss-muted);}",
      ".fss-tag.pos{background:var(--fss-amber-bg);color:var(--fss-amber);}",
      ".fss-tag.neg{background:var(--fss-green-bg);color:var(--fss-green);}",
      ".fss-ev-row{display:grid;grid-template-columns:76px 140px minmax(0,1fr);gap:10px;padding:7px 10px;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;align-items:center;}",
      ".fss-ev-row.click{cursor:pointer;}",
      ".fss-ev-row:hover{background:var(--fss-hover);}",
      ".fss-empty{padding:40px 20px;text-align:center;color:var(--fss-muted);font-family:inherit;font-size:13px;}",
      ".fss-pid-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;background:var(--fss-subtle);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;}",
      ".fss-cfg-card{border:1px solid var(--fss-border);border-radius:12px;padding:16px 18px;background:var(--fss-sidebar);display:flex;flex-direction:column;gap:14px;}",
      ".fss-cfg-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;}",
      ".fss-cfg-stat{background:var(--fss-bg);border:1px solid var(--fss-border);border-radius:10px;padding:10px 12px;}",
      ".fss-cfg-val{font-size:18px;font-weight:600;margin-top:4px;font-variant-numeric:tabular-nums;}",
      ".fss-cfg-lbl{font-size:11.5px;color:var(--fss-muted);}"
    ].join("\n");

    function ensureNativeStyles() {
      var doc = globalThis.document;
      if (!doc || !doc.head) return;
      if (doc.querySelector("style[" + STYLE_ATTR + "]")) return;
      var style = doc.createElement("style");
      style.setAttribute(STYLE_ATTR, "");
      style.textContent = NATIVE_CSS;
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

    /** 左侧导航栏图标（与「插件」「自动化任务」线性风格一致） */
    function FssentrySidebarIcon(props) {
      var size = (props && props.size) || 16;
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 20 20",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: "1.6",
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true"
        },
        h("path", { d: "M4 5.5A2.5 2.5 0 0 1 6.5 3h5.17a2 2 0 0 1 1.41.59l2.33 2.33a2 2 0 0 1 .59 1.41V14.5A2.5 2.5 0 0 1 13.5 17h-7A2.5 2.5 0 0 1 4 14.5v-9Z" }),
        h("path", { d: "M10 7.5v3l2 1.2" })
      );
    }

    /** 轻量插件配置卡片（用于 插件 -> dsh-plugin-fssentry -> 设置，避免窄栏拥挤） */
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
          { className: "fss-root", style: { height: "auto" } },
          h(
            "div",
            { className: "fss-cfg-card" },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" } },
              h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: 10 } },
                h("strong", { style: { fontSize: 14 } }, "文件快照守护进程"),
                h(
                  "span",
                  { className: "fss-pill " + (state.online === true ? "online" : state.online === false ? "offline" : "") },
                  h("span", { className: "fss-dot" }),
                  state.online === true ? "fssentryd 运行中" : state.online === false ? "未连接" : "连接中…"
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
                        className: "fss-btn brand",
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
                    className: "fss-btn soft",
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
                  { className: "fss-notice " + msg.kind, style: { borderRadius: 8, border: "none", padding: "7px 12px" } },
                  h("span", null, msg.text),
                  h("button", { type: "button", className: "fss-btn sm", onClick: function () { setMsg(null); } }, "关闭")
                )
              : null,
            h(
              "div",
              { className: "fss-cfg-grid" },
              h(
                "div",
                { className: "fss-cfg-stat" },
                h("div", { className: "fss-cfg-lbl" }, "已追踪文件"),
                h("div", { className: "fss-cfg-val" }, String(state.files))
              ),
              h(
                "div",
                { className: "fss-cfg-stat" },
                h("div", { className: "fss-cfg-lbl" }, "监控进程 PID"),
                h("div", { className: "fss-cfg-val" }, String(pids.length))
              ),
              h(
                "div",
                { className: "fss-cfg-stat" },
                h("div", { className: "fss-cfg-lbl" }, "待审批噪声"),
                h("div", { className: "fss-cfg-val" }, String(state.noise))
              )
            ),
            h(
              "div",
              { style: { fontSize: 12, color: "var(--fss-muted)", lineHeight: 1.6 } },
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

    /** 全宽主页面控制台（用于 main 面板与 conversation.view） */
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

        var noiseSt = React.useState([]);
        var noiseList = noiseSt[0], setNoiseList = noiseSt[1];

        var noiseFilterSt = React.useState("all");
        var noiseFilter = noiseFilterSt[0], setNoiseFilter = noiseFilterSt[1];

        var evsSt = React.useState([]);
        var events = evsSt[0], setEvents = evsSt[1];

        var showIoSt = React.useState(false);
        var showIo = showIoSt[0], setShowIo = showIoSt[1];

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
          if (!kw) return files;
          return files.filter(function (f) {
            return f.path.toLowerCase().indexOf(kw) >= 0;
          });
        }, [files, fileFilter]);

        var filteredNoise = React.useMemo(function () {
          if (noiseFilter === "all") return noiseList;
          return noiseList.filter(function (c) {
            return c.decision === noiseFilter;
          });
        }, [noiseList, noiseFilter]);

        var visibleEvents = React.useMemo(function () {
          if (showIo) return events;
          return events.filter(function (e) {
            return e.type !== "io.event";
          });
        }, [events, showIo]);

        var pids = (status.data && status.data.monitored_pids) || [];
        var suggestCount = noiseList.filter(function (c) {
          return c.decision === "suggest";
        }).length;

        var topBar = h(
          "div",
          { className: "fss-page-head" },
          h(
            "div",
            { className: "fss-head-left" },
            showTitle ? h("h1", { className: "fss-title" }, "文件快照") : null,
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
                "噪声治理",
                h("span", { className: "fss-badge warn" }, String(suggestCount || noiseList.length))
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-seg-btn" + (tab === "events" ? " active" : ""),
                  onClick: function () { setTab("events"); }
                },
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
                className: "fss-pill " + (status.online === true ? "online" : status.online === false ? "offline" : ""),
                title: status.data ? status.data.repo_path : status.error
              },
              h("span", { className: "fss-dot" }),
              status.online === true ? "fssentryd 运行中" : status.online === false ? "未连接 fssentryd" : "连接中…"
            ),
            h(
              "button",
              {
                type: "button",
                className: "fss-btn soft",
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
                className: "fss-btn soft",
                onClick: function () {
                  loadStatus();
                  loadFiles(false);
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
              { className: "fss-notice " + notice.kind },
              h("span", null, notice.text),
              h("button", { type: "button", className: "fss-btn sm", onClick: function () { setNotice(null); } }, "关闭")
            )
          : null;

        var confirmBar = pendingConfirm
          ? h(
              "div",
              { className: "fss-notice warn" },
              h("span", null, pendingConfirm.message),
              h(
                "div",
                { className: "fss-actions" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn sm brand",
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

        var renderViewerContent = function () {
          if (!selectedFile || selectedVersion === null) {
            return h("div", { className: "fss-empty" }, "在左侧选择已追踪文件，即可查看版本时间线、可视化行级 Diff 或一键恢复");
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

        var snapshotsPanel = h(
          "div",
          { className: "fss-grid" },
          h(
            "div",
            { className: "fss-col" },
            h(
              "div",
              { className: "fss-col-head" },
              h("input", {
                type: "search",
                className: "fss-input",
                placeholder: "搜索已追踪文件…",
                value: fileFilter,
                onChange: function (e) { setFileFilter(e.target.value); }
              })
            ),
            h(
              "div",
              { className: "fss-scroll" },
              filteredFiles.length === 0
                ? h("div", { className: "fss-empty" }, status.online === false ? "请先启动 fssentryd 服务" : "暂无匹配文件")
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
          h(
            "div",
            { className: "fss-col" },
            h(
              "div",
              { className: "fss-col-head" },
              h("strong", { style: { fontSize: 13 } }, "版本与分支"),
              h("div", { className: "fss-item-sub", title: selectedFile }, selectedFile ? splitPath(selectedFile).name : "请选择左侧文件")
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
                            className: "fss-btn sm soft",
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
                            className: "fss-btn sm danger",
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
                : versions.slice().reverse().map(function (v) {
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
          ),
          h(
            "div",
            { className: "fss-col" },
            h(
              "div",
              { className: "fss-viewer-bar" },
              h(
                "div",
                { className: "fss-seg" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-seg-btn" + (viewMode === "diff" ? " active" : ""),
                    onClick: function () { setViewMode("diff"); }
                  },
                  "行级对比"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-seg-btn" + (viewMode === "show" ? " active" : ""),
                    onClick: function () { setViewMode("show"); }
                  },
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
                    h("span", { style: { opacity: 0.5 } }, "→"),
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
                      { style: { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 12.5 } },
                      h("span", { style: { color: "var(--fss-green)", marginRight: 6 } }, "+" + viewer.diff.added),
                      h("span", { style: { color: "var(--fss-red)" } }, "-" + viewer.diff.removed)
                    )
                  : null,
                h(
                  "button",
                  {
                    type: "button",
                    className: "fss-btn brand",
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
                    className: "fss-btn danger",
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

        var noisePanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-viewer-bar" },
            h("span", { style: { color: "var(--fss-muted)", fontSize: 12.5 } }, "五维自动噪声打分队列（存量用户文件受硬性红线保护）"),
            h(
              "div",
              { className: "fss-actions", style: { marginLeft: "auto" } },
              h(
                "select",
                {
                  className: "fss-select",
                  value: noiseFilter,
                  onChange: function (e) { setNoiseFilter(e.target.value); }
                },
                h("option", { value: "all" }, "全部状态"),
                h("option", { value: "suggest" }, "待审批建议"),
                h("option", { value: "auto_muted" }, "已自动静音"),
                h("option", { value: "normal" }, "正常保护")
              )
            )
          ),
          h(
            "div",
            { className: "fss-page-pad" },
            filteredNoise.length === 0
              ? h("div", { className: "fss-empty" }, "暂无噪声候选记录")
              : filteredNoise.map(function (c) {
                  return h(
                    "div",
                    { key: c.id, className: "fss-card" },
                    h(
                      "div",
                      { className: "fss-item-top", style: { flexWrap: "wrap", gap: 8 } },
                      h(
                        "div",
                        { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } },
                        h(
                          "span",
                          { className: "fss-badge " + (c.decision === "auto_muted" ? "" : c.decision === "suggest" ? "warn" : "live") },
                          c.decision
                        ),
                        h("code", { style: { fontWeight: 600, fontSize: 13 } }, c.pattern || c.sample_path)
                      ),
                      h(
                        "div",
                        { className: "fss-actions" },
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
                                  className: "fss-btn sm soft",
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
                      "总分: " + c.score + " · 正维数: " + c.positive_dims + " · 命中: " + c.hits + " · 进程: " + (c.process || "—")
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
        );

        var eventsPanel = h(
          "div",
          { className: "fss-body" },
          h(
            "div",
            { className: "fss-viewer-bar" },
            h(
              "div",
              { className: "fss-actions" },
              h("strong", { style: { fontSize: 12.5 } }, "监控 PID:"),
              pids.length === 0
                ? h("span", { style: { color: "var(--fss-muted)", fontSize: 12 } }, "暂无")
                : pids.map(function (pid) {
                    return h(
                      "span",
                      { key: pid, className: "fss-pid-chip" },
                      String(pid),
                      h(
                        "button",
                        {
                          type: "button",
                          style: { border: "none", background: "transparent", color: "inherit", cursor: "pointer", padding: 0 },
                          title: "移出监控",
                          onClick: function () {
                            apiPost("/api/process/remove", { pid: pid })
                              .then(function () { flash("已移出 PID=" + pid, "ok"); loadStatus(); })
                              .catch(function (e) { flash(e.message, "err"); });
                          }
                        },
                        "✕"
                      )
                    );
                  })
            ),
            h(
              "div",
              { className: "fss-actions", style: { marginLeft: "auto" } },
              h("input", {
                type: "number",
                className: "fss-input",
                style: { width: 120 },
                placeholder: "添加 PID",
                value: pidInput,
                onChange: function (e) { setPidInput(e.target.value); }
              }),
              h(
                "button",
                {
                  type: "button",
                  className: "fss-btn brand",
                  onClick: function () {
                    var n = parseInt(pidInput, 10);
                    if (!n || n <= 0) { flash("请输入有效 PID", "err"); return; }
                    apiPost("/api/process/add", { pid: n, label: "dsh", include_children: true })
                      .then(function () { setPidInput(""); flash("已将 PID=" + n + " 及子进程树纳入监控", "ok"); loadStatus(); })
                      .catch(function (e) { flash(e.message, "err"); });
                  }
                },
                "加入监控"
              ),
              h(
                "label",
                { style: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, cursor: "pointer" } },
                h("input", {
                  type: "checkbox",
                  checked: showIo,
                  onChange: function (e) { setShowIo(e.target.checked); }
                }),
                "显示 io.event"
              ),
              h("button", { type: "button", className: "fss-btn soft", onClick: function () { setEvents([]); } }, "清空")
            )
          ),
          h(
            "div",
            { className: "fss-page-pad" },
            visibleEvents.length === 0
              ? h("div", { className: "fss-empty" }, "等待 fssentryd 实时推送事件…")
              : visibleEvents.map(function (ev, idx) {
                  var summary = ev.path
                    ? ev.path + (ev.version !== undefined ? " (v" + ev.version + ")" : "")
                    : ev.pattern
                      ? ev.pattern + " (score=" + (ev.score !== undefined ? ev.score : "-") + ")"
                      : JSON.stringify(ev);
                  var clickable = ev.type === "snapshot.created" && ev.path;
                  return h(
                    "div",
                    {
                      key: idx,
                      className: "fss-ev-row" + (clickable ? " click" : ""),
                      onClick: clickable ? function () { setTab("snapshots"); openFile(ev.path, ""); } : undefined
                    },
                    h("span", { style: { color: "var(--fss-muted)" } }, formatClock(ev.timestamp || ev._ts)),
                    h("span", { style: { fontWeight: 600, color: "var(--fss-brand)" } }, ev.type),
                    h("span", { title: summary, style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, summary)
                  );
                })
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

      // 1. 全宽主页面（与「插件」「自动化任务」平级，占满右侧全部主视图空间）
      ctx.slots.inject("main", function () {
        return ctx.slots.register(
          { name: "main", key: PANEL_ID },
          createNativeFssentryPage({ showTitle: true })
        );
      });

      // 2. 左侧导航栏一级入口（就在「插件」「自动化任务」正下方，一键直达，无需层层点入）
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

      // 3. 插件管理 -> dsh-plugin-fssentry -> 设置：改为轻量状态摘要 + 一键跳转全屏按钮
      ctx.slots.inject("plugins.bundle.config", function () {
        return ctx.slots.register(
          { name: "plugins.bundle.config", key: "dsh-plugin-fssentry" },
          createPluginConfigCard(function () { return layoutService; })
        );
      });

      // 4. 对话视图内也可按需切换全宽「文件快照」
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
