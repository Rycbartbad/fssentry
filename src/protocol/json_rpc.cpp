/// @file json_rpc.cpp
/// @brief 零依赖 JSON-RPC 2.0 协议编解码、方法分发器与事件总线实现

#include "protocol/json_rpc.h"

#include <cctype>
#include <cstdio>
#include <sstream>

namespace fssentry {

std::string JsonEscape(const std::string& s)
{
    std::string out;
    out.reserve(s.size() + 8);
    for (unsigned char c : s) {
        switch (c) {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b";  break;
            case '\f': out += "\\f";  break;
            case '\n': out += "\\n";  break;
            case '\r': out += "\\r";  break;
            case '\t': out += "\\t";  break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                    out += buf;
                } else {
                    out.push_back(static_cast<char>(c));
                }
                break;
        }
    }
    return out;
}

std::string JsonQuote(const std::string& s)
{
    return "\"" + JsonEscape(s) + "\"";
}

std::string RpcRequest::GetString(const std::string& key, const std::string& def) const
{
    auto it = params.find(key);
    return it != params.end() ? it->second : def;
}

int RpcRequest::GetInt(const std::string& key, int def, bool* outOk) const
{
    auto it = params.find(key);
    if (it == params.end()) {
        if (outOk) *outOk = false;
        return def;
    }
    try {
        size_t pos = 0;
        int val = std::stoi(it->second, &pos);
        if (pos != it->second.size()) {
            if (outOk) *outOk = false;
            return def;
        }
        if (outOk) *outOk = true;
        return val;
    } catch (...) {
        if (outOk) *outOk = false;
        return def;
    }
}

bool RpcRequest::HasParam(const std::string& key) const
{
    return params.find(key) != params.end();
}

RpcResponse RpcResponse::Success(const std::string& id, const std::string& resultJson)
{
    RpcResponse r;
    r.id = id;
    r.ok = true;
    r.resultJson = resultJson.empty() ? "{}" : resultJson;
    return r;
}

RpcResponse RpcResponse::Error(const std::string& id, int code, const std::string& message)
{
    RpcResponse r;
    r.id = id;
    r.ok = false;
    r.errorCode = code;
    r.errorMessage = message;
    return r;
}

std::string RpcResponse::Serialize() const
{
    std::ostringstream oss;
    oss << "{\"jsonrpc\":\"2.0\",\"id\":";
    if (id.empty()) {
        oss << "null";
    } else {
        oss << JsonQuote(id);
    }
    if (ok) {
        oss << ",\"result\":" << resultJson << "}";
    } else {
        oss << ",\"error\":{\"code\":" << errorCode
            << ",\"message\":" << JsonQuote(errorMessage) << "}}";
    }
    return oss.str();
}

namespace {

static void AppendUtf8CodePoint(std::string& out, uint32_t cp)
{
    if (cp <= 0x7F) {
        out.push_back(static_cast<char>(cp));
    } else if (cp <= 0x7FF) {
        out.push_back(static_cast<char>(0xC0 | ((cp >> 6) & 0x1F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0xFFFF) {
        out.push_back(static_cast<char>(0xE0 | ((cp >> 12) & 0x0F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0x10FFFF) {
        out.push_back(static_cast<char>(0xF0 | ((cp >> 18) & 0x07)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    }
}

static bool ConstantTimeEquals(const std::string& a, const std::string& b)
{
    if (a.size() != b.size()) return false;
    unsigned char diff = 0;
    for (size_t i = 0; i < a.size(); ++i) {
        diff |= static_cast<unsigned char>(a[i] ^ b[i]);
    }
    return diff == 0;
}

static bool IsValidJsonNumber(const std::string& s)
{
    if (s.empty()) return false;
    size_t i = 0;
    if (s[i] == '-') {
        ++i;
        if (i >= s.size()) return false;
    }
    if (s[i] == '0') {
        ++i;
    } else if (s[i] >= '1' && s[i] <= '9') {
        while (i < s.size() && s[i] >= '0' && s[i] <= '9') ++i;
    } else {
        return false;
    }
    if (i < s.size() && s[i] == '.') {
        ++i;
        if (i >= s.size() || s[i] < '0' || s[i] > '9') return false;
        while (i < s.size() && s[i] >= '0' && s[i] <= '9') ++i;
    }
    if (i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
        ++i;
        if (i < s.size() && (s[i] == '+' || s[i] == '-')) ++i;
        if (i >= s.size() || s[i] < '0' || s[i] > '9') return false;
        while (i < s.size() && s[i] >= '0' && s[i] <= '9') ++i;
    }
    return i == s.size();
}

class MiniJsonParser {
public:
    explicit MiniJsonParser(const std::string& src) : s_(src) {}

    bool ParseRoot(RpcRequest& req, std::string& err)
    {
        SkipWs();
        if (!Consume('{')) {
            err = "Expected '{'";
            return false;
        }
        SkipWs();
        if (Peek() == '}') {
            ++pos_;
            return true;
        }

        while (true) {
            SkipWs();
            std::string key;
            if (!ParseString(key)) {
                err = "Expected string key";
                return false;
            }
            SkipWs();
            if (!Consume(':')) {
                err = "Expected ':'";
                return false;
            }
            SkipWs();
            if (key == "params") {
                if (!ParseParamsObject(req.params, err)) return false;
            } else {
                std::string scalar;
                if (!ParseScalarOrSkip(scalar)) {
                    err = "Invalid value for key: " + key;
                    return false;
                }
                if (key == "id") req.id = scalar;
                else if (key == "method") req.method = scalar;
                else if (key == "token") req.token = scalar;
            }
            SkipWs();
            if (Consume(',')) continue;
            if (Consume('}')) break;
            err = "Expected ',' or '}'";
            return false;
        }
        return true;
    }

private:
    char Peek() const { return pos_ < s_.size() ? s_[pos_] : '\0'; }

    void SkipWs()
    {
        while (pos_ < s_.size() && std::isspace(static_cast<unsigned char>(s_[pos_])))
            ++pos_;
    }

    bool Consume(char c)
    {
        if (pos_ < s_.size() && s_[pos_] == c) {
            ++pos_;
            return true;
        }
        return false;
    }

    bool ParseString(std::string& out)
    {
        if (!Consume('"')) return false;
        out.clear();
        while (pos_ < s_.size()) {
            char c = s_[pos_++];
            if (c == '"') return true;
            if (c == '\\') {
                if (pos_ >= s_.size()) return false;
                char esc = s_[pos_++];
                switch (esc) {
                    case '"':  out.push_back('"');  break;
                    case '\\': out.push_back('\\'); break;
                    case '/':  out.push_back('/');  break;
                    case 'b':  out.push_back('\b'); break;
                    case 'f':  out.push_back('\f'); break;
                    case 'n':  out.push_back('\n'); break;
                    case 'r':  out.push_back('\r'); break;
                    case 't':  out.push_back('\t'); break;
                    case 'u': {
                        auto parseHex4 = [&](uint32_t& outHex) -> bool {
                            if (pos_ + 4 > s_.size()) return false;
                            uint32_t v = 0;
                            for (int k = 0; k < 4; ++k) {
                                char h = s_[pos_++];
                                v <<= 4;
                                if (h >= '0' && h <= '9') v |= static_cast<uint32_t>(h - '0');
                                else if (h >= 'a' && h <= 'f') v |= static_cast<uint32_t>(h - 'a' + 10);
                                else if (h >= 'A' && h <= 'F') v |= static_cast<uint32_t>(h - 'A' + 10);
                                else return false;
                            }
                            outHex = v;
                            return true;
                        };
                        uint32_t cp = 0;
                        if (!parseHex4(cp)) return false;
                        if (cp >= 0xD800 && cp <= 0xDBFF) {
                            // UTF-16 代理对高代理，尝试读取后续 \uXXXX 低代理
                            if (pos_ + 6 <= s_.size() && s_[pos_] == '\\' && s_[pos_ + 1] == 'u') {
                                pos_ += 2;
                                uint32_t low = 0;
                                if (!parseHex4(low) || low < 0xDC00 || low > 0xDFFF) {
                                    return false;
                                }
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                            } else {
                                return false;
                            }
                        } else if (cp >= 0xDC00 && cp <= 0xDFFF) {
                            return false;
                        }
                        AppendUtf8CodePoint(out, cp);
                        break;
                    }
                    default:
                        return false;
                }
            } else {
                out.push_back(c);
            }
        }
        return false;
    }

    bool ParseScalarOrSkip(std::string& out)
    {
        SkipWs();
        char c = Peek();
        if (c == '"') {
            return ParseString(out);
        }
        if (c == '{' || c == '[') {
            return SkipNested();
        }
        size_t start = pos_;
        while (pos_ < s_.size()) {
            char ch = s_[pos_];
            if (ch == ',' || ch == '}' || ch == ']' ||
                std::isspace(static_cast<unsigned char>(ch))) {
                break;
            }
            ++pos_;
        }
        if (pos_ == start) return false;
        out = s_.substr(start, pos_ - start);
        if (out == "true" || out == "false" || out == "null" || IsValidJsonNumber(out)) {
            return true;
        }
        return false;
    }

    bool SkipNested()
    {
        int depth = 0;
        bool inStr = false;
        while (pos_ < s_.size()) {
            char c = s_[pos_++];
            if (inStr) {
                if (c == '\\' && pos_ < s_.size()) { ++pos_; continue; }
                if (c == '"') inStr = false;
            } else {
                if (c == '"') inStr = true;
                else if (c == '{' || c == '[') ++depth;
                else if (c == '}' || c == ']') {
                    --depth;
                    if (depth == 0) return true;
                }
            }
        }
        return false;
    }

    bool ParseParamsObject(std::map<std::string, std::string>& params, std::string& err)
    {
        SkipWs();
        if (!Consume('{')) {
            err = "Expected '{' for params";
            return false;
        }
        SkipWs();
        if (Consume('}')) return true;

        while (true) {
            SkipWs();
            std::string key;
            if (!ParseString(key)) {
                err = "Expected param key";
                return false;
            }
            SkipWs();
            if (!Consume(':')) {
                err = "Expected ':' in params";
                return false;
            }
            SkipWs();
            std::string val;
            if (!ParseScalarOrSkip(val)) {
                err = "Invalid param value for " + key;
                return false;
            }
            params[key] = val;
            SkipWs();
            if (Consume(',')) continue;
            if (Consume('}')) break;
            err = "Expected ',' or '}' in params";
            return false;
        }
        return true;
    }

    const std::string& s_;
    size_t pos_ = 0;
};

} // anonymous namespace

bool ParseRpcRequest(const std::string& jsonText, RpcRequest& outReq, std::string& outErr)
{
    outReq = RpcRequest{};
    MiniJsonParser parser(jsonText);
    return parser.ParseRoot(outReq, outErr);
}

void RpcDispatcher::SetAuthToken(const std::string& token)
{
    std::lock_guard<std::mutex> lock(mutex_);
    authToken_ = token;
}

bool RpcDispatcher::VerifyToken(const std::string& token) const
{
    std::lock_guard<std::mutex> lock(mutex_);
    if (authToken_.empty()) return true;
    return ConstantTimeEquals(token, authToken_);
}

void RpcDispatcher::Register(const std::string& method, Handler handler)
{
    std::lock_guard<std::mutex> lock(mutex_);
    handlers_[method] = std::move(handler);
}

std::string RpcDispatcher::DispatchRaw(const std::string& requestJson) const
{
    RpcRequest req;
    std::string parseErr;
    if (!ParseRpcRequest(requestJson, req, parseErr)) {
        return RpcResponse::Error("", -32700, "Parse error: " + parseErr).Serialize();
    }
    if (req.method.empty()) {
        return RpcResponse::Error(req.id, -32600, "Missing method").Serialize();
    }

    Handler handler;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!authToken_.empty() && !ConstantTimeEquals(req.token, authToken_)) {
            return RpcResponse::Error(req.id, -32001, "Unauthorized").Serialize();
        }
        auto it = handlers_.find(req.method);
        if (it == handlers_.end()) {
            return RpcResponse::Error(req.id, -32601, "Method not found: " + req.method).Serialize();
        }
        handler = it->second;
    }

    try {
        return handler(req).Serialize();
    } catch (const std::exception& ex) {
        return RpcResponse::Error(req.id, -32005, ex.what()).Serialize();
    } catch (...) {
        return RpcResponse::Error(req.id, -32005, "Internal error").Serialize();
    }
}

uint64_t EventBus::Subscribe(Callback cb)
{
    std::lock_guard<std::mutex> lock(mutex_);
    uint64_t id = nextId_++;
    subscribers_[id] = std::move(cb);
    return id;
}

void EventBus::Unsubscribe(uint64_t subId)
{
    std::lock_guard<std::mutex> lock(mutex_);
    subscribers_.erase(subId);
}

void EventBus::Publish(const std::string& eventType, const std::string& payloadFieldsJson)
{
    std::ostringstream oss;
    oss << "{\"jsonrpc\":\"2.0\",\"method\":\"event\",\"params\":{\"type\":"
        << JsonQuote(eventType);
    if (!payloadFieldsJson.empty()) {
        oss << "," << payloadFieldsJson;
    }
    oss << "}}";
    std::string msg = oss.str();

    std::vector<Callback> cbs;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        cbs.reserve(subscribers_.size());
        for (const auto& kv : subscribers_) {
            cbs.push_back(kv.second);
        }
    }
    for (const auto& cb : cbs) {
        if (cb) cb(msg);
    }
}

size_t EventBus::SubscriberCount() const
{
    std::lock_guard<std::mutex> lock(mutex_);
    return subscribers_.size();
}

} // namespace fssentry
