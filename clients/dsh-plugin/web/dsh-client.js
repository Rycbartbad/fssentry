/**
 * @file dsh-client.js
 * @description DeepSeek Harness 桌面端/Web端浏览器侧插件入口（./client）
 *              通过 window.__ModuleLoader__.load 注入 conversation.view / settings.section / plugins.bundle.config 三个原生入口，
 *              同源嵌入 /__fssentry/ 可视化控制台并实时同步宿主 --dsw-alias-* 主题令牌。
 */
window.__ModuleLoader__.load({
  id: "dsh-plugin-fssentry",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");
    var h = React.createElement;

    var DSW_SYNC_TOKENS = [
      "--dsw-alias-bg-base",
      "--dsw-alias-bg-sidebar",
      "--dsw-alias-bg-subtle",
      "--dsw-alias-bg-elevated",
      "--dsw-alias-bg-hover",
      "--dsw-alias-bg-selected",
      "--dsw-alias-border-l1",
      "--dsw-alias-border-l2",
      "--dsw-alias-text-primary",
      "--dsw-alias-text-secondary",
      "--dsw-alias-text-tertiary",
      "--dsw-alias-brand-primary",
      "--dsw-alias-brand-hover",
      "--dsw-alias-brand-soft"
    ];

    function readHostTheme() {
      var doc = globalThis.document;
      var win = globalThis.window;
      if (!doc || !win) return { theme: "system", tokens: {} };
      var root = doc.documentElement;
      var cs = win.getComputedStyle(root);
      var raw =
        root.getAttribute("data-theme") ||
        root.getAttribute("data-color-scheme") ||
        (root.classList.contains("dark") ? "dark" : "") ||
        (cs.colorScheme === "dark" ? "dark" : cs.colorScheme === "light" ? "light" : "system");
      var tokens = {};
      for (var i = 0; i < DSW_SYNC_TOKENS.length; i++) {
        var k = DSW_SYNC_TOKENS[i];
        var v = cs.getPropertyValue(k).trim();
        if (v) tokens[k] = v;
      }
      return { theme: raw || "system", tokens: tokens };
    }

    function openExternal(url) {
      var win = globalThis.window;
      if (win && typeof win.open === "function") {
        win.open(url, "_blank", "noopener,noreferrer");
      }
    }

    function createPanelComponent(opts) {
      var height = opts.height || "min(680px, calc(100vh - 140px))";
      var showTopHint = Boolean(opts.showTopHint);
      var embedFlag = opts.embed ? "1" : "0";

      return function FssentryEmbeddedPanel() {
        var iframeRef = React.useRef(null);
        var stateArr = React.useState(function () {
          return readHostTheme();
        });
        var hostTheme = stateArr[0];
        var setHostTheme = stateArr[1];

        var statusState = React.useState({ loaded: false, online: null, error: "" });
        var status = statusState[0];
        var setStatus = statusState[1];

        var syncToIframe = React.useCallback(function () {
          var snap = readHostTheme();
          setHostTheme(snap);
          var el = iframeRef.current;
          if (el && el.contentWindow) {
            try {
              el.contentWindow.postMessage({ type: "dsh:theme-sync", theme: snap.theme, tokens: snap.tokens }, "*");
            } catch (_e) {
              // ignore
            }
          }
        }, []);

        React.useEffect(function () {
          var cancelled = false;
          fetch("/__fssentry/api/status", { cache: "no-store" })
            .then(function (r) {
              if (!r.ok) throw new Error("HTTP " + r.status);
              return r.json();
            })
            .then(function () {
              if (!cancelled) setStatus({ loaded: true, online: true, error: "" });
            })
            .catch(function (err) {
              if (!cancelled) {
                setStatus({
                  loaded: true,
                  online: false,
                  error: err && err.message ? err.message : String(err)
                });
              }
            });

          var observer = null;
          if (typeof MutationObserver !== "undefined" && globalThis.document) {
            observer = new MutationObserver(syncToIframe);
            observer.observe(globalThis.document.documentElement, {
              attributes: true,
              attributeFilter: ["data-theme", "data-color-scheme", "class", "style"]
            });
          }
          return function () {
            cancelled = true;
            if (observer) observer.disconnect();
          };
        }, [syncToIframe]);

        var baseUrl = "/__fssentry/";
        var iframeSrc = baseUrl + "?embed=" + embedFlag + "&theme=" + encodeURIComponent(hostTheme.theme || "system");

        return h(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "column",
              gap: 10,
              width: "100%",
              height: opts.fullHeight ? "100%" : "auto",
              minHeight: 0,
              padding: opts.padding || "0"
            }
          },
          showTopHint
            ? h(
                "div",
                {
                  style: {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap"
                  }
                },
                h(
                  "div",
                  { style: { fontSize: 13, opacity: 0.78 } },
                  status.online === false
                    ? "fssentryd 后端未连接（" + status.error + "），请确认已启动 fssentryd Windows 服务。"
                    : "ETW 内核级文件快照、行级 Diff、分支回滚与自动噪声治理控制台"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    onClick: function () {
                      openExternal(baseUrl);
                    },
                    style: {
                      cursor: "pointer",
                      borderRadius: 8,
                      border: "1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.35))",
                      background: "transparent",
                      color: "inherit",
                      fontFamily: "inherit",
                      fontSize: 13,
                      padding: "5px 12px"
                    }
                  },
                  "新标签页打开"
                )
              )
            : null,
          h("iframe", {
            ref: iframeRef,
            src: iframeSrc,
            title: "fssentry 文件快照控制台",
            onLoad: syncToIframe,
            style: {
              width: "100%",
              height: opts.fullHeight ? "100%" : height,
              flex: opts.fullHeight ? "1 1 auto" : "0 0 auto",
              border: opts.fullHeight ? "none" : "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,0.22))",
              borderRadius: opts.fullHeight ? 0 : 12,
              background: "var(--dsw-alias-bg-base, transparent)"
            }
          })
        );
      };
    }

    exports.inject = ["slots"];
    exports.apply = function apply(ctx) {
      // 1. 对话界面顶部 Tab（与聊天并排，点击即进入可视化文件快照/Diff/噪声治理）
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
          createPanelComponent({ fullHeight: true, embed: false, showTopHint: false })
        );
      });

      // 2. 设置页左侧导航栏独立分组（设置 -> 文件快照）
      ctx.slots.inject("settings.section", function () {
        return ctx.slots.register(
          {
            name: "settings.section",
            id: "fssentry",
            order: 95,
            label: function () {
              return "文件快照";
            }
          },
          createPanelComponent({
            height: "min(660px, 76vh)",
            embed: false,
            showTopHint: true
          })
        );
      });

      // 3. 插件管理 -> dsh-plugin-fssentry 详情配置面板
      ctx.slots.inject("plugins.bundle.config", function () {
        return ctx.slots.register(
          {
            name: "plugins.bundle.config",
            key: "dsh-plugin-fssentry"
          },
          createPanelComponent({
            height: "min(620px, 72vh)",
            embed: true,
            showTopHint: true
          })
        );
      });
    };

    return module.exports;
  }
});
