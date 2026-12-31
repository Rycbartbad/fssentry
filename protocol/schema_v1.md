# fssentry Multi-Frontend IPC Protocol v1

## 1. 服务发现与本地鉴权

守护进程 `fssentryd.exe` 启动后，在 `%ProgramData%\fssentry\runtime.json` 写入运行时连接信息，文件 ACL 限制为当前登录用户可读：

```json
{
  "version": 1,
  "pid": 12345,
  "pipe": "\\\\.\\pipe\\fssentry",
  "token": "64-hex-random-session-token"
}
```

> 注：当前 v1 守护进程实现基于 Windows Named Pipe（4 字节小端长度前缀 + UTF-8 JSON 帧）；`http_addr` / WebSocket 传输为后续扩展预留字段。

前端连接时需携带 `token` 完成鉴权。Named Pipe 模式下可在每条请求的 `token` 字段附带会话 Token。

## 2. 帧格式与消息模型

采用 JSON-RPC 2.0 风格的请求响应模型，Named Pipe 与 WebSocket 传输均使用 UTF-8 JSON 文本帧：

### 请求格式

```json
{
  "jsonrpc": "2.0",
  "id": "1",
  "method": "version.diff",
  "params": {
    "path": "D:\\projects\\app\\main.cpp",
    "from": 1,
    "to": 2
  }
}
```

### 成功响应

```json
{
  "jsonrpc": "2.0",
  "id": "1",
  "result": { ... }
}
```

### 错误响应

```json
{
  "jsonrpc": "2.0",
  "id": "1",
  "error": {
    "code": -32602,
    "message": "Invalid params"
  }
}
```

### 标准错误码

| 错误码 | 含义 |
| :--- | :--- |
| `-32700` | JSON 解析失败 |
| `-32600` | 请求格式无效 |
| `-32601` | 方法不存在 |
| `-32602` | 参数缺失或非法 |
| `-32001` | 未授权或 Token 无效 |
| `-32004` | 目标文件、版本或分支不存在 |
| `-32005` | 存储或分支操作执行失败 |

## 3. RPC 方法清单

| 方法 | 主要参数 | 返回内容 |
| :--- | :--- | :--- |
| `status.get` | 无 | `repo_path`、`tracked_files`、`monitored_pids`、`max_versions`、`rebase_keep` |
| `config.reload` | `config_path` 可选 | 重载结果与生效的进程白名单数量 |
| `tree.list` | `prefix` 可选 | 已追踪文件路径列表与各自版本数量 |
| `version.list` | `path`、`branch` 可选 | 版本号、时间戳、文件大小与分支名称列表 |
| `version.show` | `path`、`version`、`branch` 可选 | 文件内容或二进制标记与字节大小 |
| `version.diff` | `path`、`from`、`to`、可选 `context` | 结构化 hunk 列表、增删行数统计与统一 diff 文本 |
| `version.restore` | `path`、`version` | 恢复结果、最新版本号与自动创建的备份分支名 |
| `branch.switch` | `path`、`branch` | 切换结果与新的主线最新版本号 |
| `branch.delete` | `path`、`branch` | 删除结果 |
| `file.delete` | `path` | 删除结果 |

## 4. 实时事件推送

订阅 `events.subscribe` 后，服务端通过 `EventBus` 主动广播以下事件通知：

```json
{
  "jsonrpc": "2.0",
  "method": "event",
  "params": {
    "type": "snapshot.created",
    "timestamp": 134100000000000000,
    "path": "D:\\projects\\app\\main.cpp",
    "version": 4
  }
}
```

事件类型包括 `io.event`、`snapshot.created` 和 `branch.changed`。

## 自动噪声治理扩展接口

- `noise.list`: 返回按得分排序的候选与已自动静音规则列表，包含逐项加减分原因 `reasons` 与命中次数。
- `noise.accept`: 参数 `id`、可选 `purge_snapshots`，将建议规则写入 `[auto_blacklist]` 并热重载过滤列表。
- `noise.dismiss`: 参数 `id`，拒绝建议并将该路径规则写入 `[noise_allowlist]` 永不再提示。
- `noise.revert`: 参数 `pattern`，撤销某条已自动加入 `[auto_blacklist]` 的规则。
- 推送事件：`noise.suggested`、`noise.auto_muted`。

## 动态进程监控扩展接口（DeepSeek Harness 等外部前端）

- `process.add`: 参数 `pid`（正整数）、可选 `label`（如 `"dsh"`）、可选 `include_children`（布尔，默认 `true`），将指定进程及其整个子进程树实时纳入 ETW 监控。
- `process.remove`: 参数 `pid`，将指定进程移出动态监控集合。
- `process.list`: 返回当前受监控的全部 PID 列表 `monitored_pids`。
- 推送事件：`process.changed`（`action`: `"add"` / `"remove"`）。
