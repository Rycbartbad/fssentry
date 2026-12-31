# dsh-plugin-fssentry

**DeepSeek Harness (DSH)** 插件：通过 Windows Named Pipe 零原生依赖对接 `fssentryd` 特权守护进程，为 DSH 提供内核级 ETW 文件快照、子进程树自动监控、结构化行级 Diff 与历史回滚能力。

## 工作原理

1. **`fssentryd.exe`** 以管理员权限或 **Windows 系统服务**运行在后台，开启 ETW 内核文件 I/O 与进程树监控。
2. DSH 启动并加载本插件后，插件自动读取 `%ProgramData%\fssentry\runtime.json`，通过 `process.add` 将**当前 DSH 进程 PID** 上报给 `fssentryd`（默认 `include_children: true`），其派生的 `pwsh` / `cmd` / `bash` / `python` / `git` 等全部子孙进程均会被实时纳入监控。
3. DSH 退出或插件卸载时，自动调用 `process.remove` 解除注册并关闭事件流。

## 快速接入

### 1. 注册并启动 `fssentryd` Windows 服务（一次性，需管理员 PowerShell）

```powershell
# 注册开机自启 Windows 服务
.\build\Release\fssentryd.exe --install-service --config "D:\Antigravity Workspace\fssentry\config\fssentry.ini"

# 立即启动服务
Start-Service fssentryd
```

如需卸载服务：
```powershell
.\build\Release\fssentryd.exe --uninstall-service
```

### 2. 在 DeepSeek Harness 桌面端 / Web 端安装本插件

```powershell
# DeepSeek Harness 桌面端（推荐）
dsh plugin --profile desktop add "github:Rycbartbad/fssentry#v0.7.1"

# 或 Web 端 profile
dsh plugin --profile web add "github:Rycbartbad/fssentry#v0.7.1"

# 或本地开发直连安装
dsh plugin --profile desktop add "link:D:\Antigravity Workspace\fssentry\clients\dsh-plugin"
```

### 3. 在 DSH 桌面端进入原生可视化界面（零 iframe、无需打开浏览器）

安装并重启 DSH 桌面端后，`./client` 会将**纯原生 React 界面**直接渲染到 DSH 桌面端 DOM 树中（原生继承宿主 `--dsw-alias-*` 主题令牌、字体与浅/深色模式，不使用 `<iframe>`，无需打开外部浏览器），提供 3 个原生入口：
1. **对话页顶部 Tab**：在任意对话窗口顶部直接点击 **「文件快照」**（`conversation.view`）；
2. **设置页左侧栏**：打开 **设置 → 文件快照**（`settings.section`）；
3. **插件详情页**：打开 **设置 → 插件 → `dsh-plugin-fssentry`**（`plugins.bundle.config`）；
- 后端数据接口与 SSE 实时事件流同源挂载在 DSH 宿主 `webServer` 的 **`/__fssentry/api/*`**（仅在独立 CLI 模式下才启用可选的 `http://127.0.0.1:47291` 备用页面）。

可视化控制台提供三大模块：
1. **快照与对比**：左侧搜索已追踪文件 → 中间查看版本时间线与分支（支持切换/删除分支）→ 右侧行级高亮 Diff / 原文预览 / 一键恢复到任意历史版本；
2. **噪声治理**：展示五维打分与逐项原因，支持一键采纳、采纳并清理旧快照、放行或撤销自动静音；
3. **实时事件流**：通过 SSE 实时接收 `snapshot.created` / `branch.changed` / `noise.*` / `process.changed`，并支持弹窗动态增删监控 PID。

或在 `~/.dsh/profiles/web/cordis.patch.yml` 中直接插入（也可参考本目录下的 [cordis.patch.yml](cordis.patch.yml)）：

```yaml
- insert:
    - id: fssentry
      name: "D:/Antigravity Workspace/fssentry/clients/dsh-plugin/src/index.js"
      config:
        enabled: true
        autoRegisterPid: true
        includeChildren: true
        enableRestoreTool: false
```

## 已注册工具与事件

- **默认注册给 Agent 的只读工具**：
  - `fssentry_status` — 查询守护进程状态与监控 PID 列表
  - `fssentry_list_files` — 列出已追踪快照文件
  - `fssentry_versions` — 列出某文件的所有版本与分支
  - `fssentry_diff` — 计算指定版本与工作区或其他版本的结构化行级 Diff
  - `fssentry_show` — 读取某版本文件内容
  - `fssentry_noise_list` — 查看噪声打分候选与自动静音规则
- **可选写工具**（默认 `enableRestoreTool: false` 防越权）：
  - `fssentry_restore` — 恢复文件到指定版本（自动将后续版本备份为分支）
- **Cordis 事件转发**：
  - `fssentry/connected`、`fssentry/event`、`fssentry/snapshot.created`、`fssentry/branch.changed`、`fssentry/noise.suggested`、`fssentry/noise.auto_muted`、`fssentry/process.changed`

## 运行插件单元测试

```powershell
cd clients\dsh-plugin
node --test test\plugin.test.js
```
