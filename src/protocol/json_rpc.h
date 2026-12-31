/// @file json_rpc.h
/// @brief 零依赖 JSON-RPC 2.0 协议编解码、方法分发器与事件广播总线
#pragma once

#include <cstdint>
#include <functional>
#include <map>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace fssentry {

/// @brief 轻量级 JSON 字符串转义
std::string JsonEscape(const std::string& s);

/// @brief 构造带引号的 JSON 字符串字面量
std::string JsonQuote(const std::string& s);

/// @brief JSON-RPC 2.0 请求结构（params 扁平键值映射到字符串）
struct RpcRequest {
    std::string id;
    std::string method;
    std::string token;
    std::map<std::string, std::string> params;

    std::string GetString(const std::string& key, const std::string& def = "") const;
    int GetInt(const std::string& key, int def = 0, bool* outOk = nullptr) const;
    bool HasParam(const std::string& key) const;
};

/// @brief JSON-RPC 2.0 响应结构
struct RpcResponse {
    std::string id;
    bool ok = true;
    int errorCode = 0;
    std::string errorMessage;
    std::string resultJson = "{}";

    static RpcResponse Success(const std::string& id, const std::string& resultJson);
    static RpcResponse Error(const std::string& id, int code, const std::string& message);

    std::string Serialize() const;
};

/// @brief 解析单条 JSON-RPC 2.0 请求文本
bool ParseRpcRequest(const std::string& jsonText, RpcRequest& outReq, std::string& outErr);

/// @brief JSON-RPC 2.0 方法分发器（与底层传输无关）
class RpcDispatcher {
public:
    using Handler = std::function<RpcResponse(const RpcRequest&)>;

    /// @brief 设置会话鉴权 Token，留空则不校验
    void SetAuthToken(const std::string& token);

    /// @brief 校验客户端提供的鉴权 Token（恒定时间比较）
    bool VerifyToken(const std::string& token) const;

    /// @brief 注册 RPC 方法处理器
    void Register(const std::string& method, Handler handler);

    /// @brief 处理原始 JSON 文本并返回响应 JSON 文本
    std::string DispatchRaw(const std::string& requestJson) const;

private:
    mutable std::mutex mutex_;
    std::string authToken_;
    std::unordered_map<std::string, Handler> handlers_;
};

/// @brief 线程安全的实时事件广播总线，支持多前端并发订阅
class EventBus {
public:
    using Callback = std::function<void(const std::string& eventJson)>;

    uint64_t Subscribe(Callback cb);
    void Unsubscribe(uint64_t subId);

    /// @brief 广播一条 JSON-RPC notification 事件帧
    void Publish(const std::string& eventType, const std::string& payloadFieldsJson);

    size_t SubscriberCount() const;

private:
    mutable std::mutex mutex_;
    uint64_t nextId_ = 1;
    std::unordered_map<uint64_t, Callback> subscribers_;
};

} // namespace fssentry
