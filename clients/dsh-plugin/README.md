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

### 2. 在 DeepSeek Harness 中安装本插件

```powershell
# 直接从 GitHub 一键安装（免本地编译，Node.js >= 18 原生 ESM）
dsh plugin --profile web add "github:Rycbartbad/fssentry#v0.5.0"

# 或本地开发直连安装
dsh plugin --profile web add "link:D:\Antigravity Workspace\fssentry\clients\dsh-plugin"
```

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
