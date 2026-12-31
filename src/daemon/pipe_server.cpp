/// @file pipe_server.cpp
/// @brief Windows Named Pipe 多客户端 JSON-RPC 服务端实现（OVERLAPPED + 安全停机 + 非阻塞事件队列）

#include "daemon/pipe_server.h"
#include "protocol/framing.h"

#include <deque>
#include <memory>
#include <sddl.h>
#include <vector>

namespace fssentry {

namespace {

constexpr size_t kMaxSubscriberQueueSize = 1024;

static std::wstring BuildCurrentUserPipeSddl()
{
    std::wstring sddl = L"D:(A;;GA;;;BA)(A;;GA;;;SY)(A;;GRGW;;;AU)";
    HANDLE hToken = nullptr;
    if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &hToken)) {
        DWORD needed = 0;
        GetTokenInformation(hToken, TokenUser, nullptr, 0, &needed);
        if (needed > 0) {
            std::vector<BYTE> buf(needed);
            if (GetTokenInformation(hToken, TokenUser, buf.data(), needed, &needed)) {
                auto* tu = reinterpret_cast<TOKEN_USER*>(buf.data());
                LPWSTR sidStr = nullptr;
                if (ConvertSidToStringSidW(tu->User.Sid, &sidStr) && sidStr) {
                    sddl += L"(A;;GA;;;";
                    sddl += sidStr;
                    sddl += L")";
                    LocalFree(sidStr);
                }
            }
        }
        CloseHandle(hToken);
    }
    return sddl;
}

static bool WaitOverlapped(HANDLE hPipe, OVERLAPPED& ov, HANDLE stopEvent, DWORD& outBytes)
{
    HANDLE handles[2] = { stopEvent, ov.hEvent };
    DWORD wait = WaitForMultipleObjects(2, handles, FALSE, INFINITE);
    if (wait == WAIT_OBJECT_0 + 1) {
        return GetOverlappedResult(hPipe, &ov, &outBytes, FALSE) != FALSE;
    }
    CancelIoEx(hPipe, &ov);
    GetOverlappedResult(hPipe, &ov, &outBytes, TRUE);
    return false;
}

static bool ReadExactOverlapped(HANDLE hPipe, uint8_t* buf, size_t len,
                                HANDLE ioEvent, HANDLE stopEvent)
{
    size_t done = 0;
    while (done < len) {
        ResetEvent(ioEvent);
        OVERLAPPED ov = {};
        ov.hEvent = ioEvent;
        DWORD chunk = 0;
        DWORD toRead = static_cast<DWORD>(len - done);
        BOOL ok = ReadFile(hPipe, buf + done, toRead, &chunk, &ov);
        if (!ok) {
            DWORD err = GetLastError();
            if (err == ERROR_IO_PENDING) {
                if (!WaitOverlapped(hPipe, ov, stopEvent, chunk)) {
                    return false;
                }
            } else {
                return false;
            }
        }
        if (chunk == 0) return false;
        done += chunk;
    }
    return true;
}

static bool WriteExactOverlapped(HANDLE hPipe, const uint8_t* buf, size_t len,
                                 HANDLE ioEvent, HANDLE stopEvent)
{
    size_t done = 0;
    while (done < len) {
        ResetEvent(ioEvent);
        OVERLAPPED ov = {};
        ov.hEvent = ioEvent;
        DWORD chunk = 0;
        DWORD toWrite = static_cast<DWORD>(len - done);
        BOOL ok = WriteFile(hPipe, buf + done, toWrite, &chunk, &ov);
        if (!ok) {
            DWORD err = GetLastError();
            if (err == ERROR_IO_PENDING) {
                if (!WaitOverlapped(hPipe, ov, stopEvent, chunk)) {
                    return false;
                }
            } else {
                return false;
            }
        }
        if (chunk == 0) return false;
        done += chunk;
    }
    return true;
}

static bool ReadPipeFrame(HANDLE hPipe, std::string& outPayload,
                          HANDLE ioEvent, HANDLE stopEvent)
{
    uint8_t hdr[4];
    if (!ReadExactOverlapped(hPipe, hdr, 4, ioEvent, stopEvent)) return false;
    uint32_t len = DecodeFrameHeader(hdr);
    if (len > kMaxRpcFrameBytes) return false;
    outPayload.resize(len);
    if (len == 0) return true;
    return ReadExactOverlapped(hPipe, reinterpret_cast<uint8_t*>(&outPayload[0]),
                               len, ioEvent, stopEvent);
}

static bool WritePipeFrame(HANDLE hPipe, const std::string& payload,
                           HANDLE ioEvent, HANDLE stopEvent)
{
    std::vector<uint8_t> frame;
    if (!EncodeFrame(payload, frame)) return false;
    return WriteExactOverlapped(hPipe, frame.data(), frame.size(), ioEvent, stopEvent);
}

} // anonymous namespace

NamedPipeServer::NamedPipeServer(std::wstring pipeName,
                                 RpcDispatcher& dispatcher,
                                 EventBus& eventBus)
    : pipeName_(std::move(pipeName))
    , dispatcher_(dispatcher)
    , eventBus_(eventBus)
{
    stopEvent_ = CreateEventW(nullptr, TRUE, FALSE, nullptr);
}

NamedPipeServer::~NamedPipeServer()
{
    Stop();
    if (stopEvent_) {
        CloseHandle(stopEvent_);
        stopEvent_ = nullptr;
    }
}

bool NamedPipeServer::Start()
{
    if (running_.exchange(true)) return true;
    if (stopEvent_) {
        ResetEvent(stopEvent_);
    }
    acceptThread_ = std::thread(&NamedPipeServer::AcceptLoop, this);
    return true;
}

void NamedPipeServer::Stop()
{
    if (!running_.exchange(false)) return;

    if (stopEvent_) {
        SetEvent(stopEvent_);
    }

    // 取消所有活跃客户端管道上的挂起 I/O，确保工作线程立即退出
    {
        std::lock_guard<std::mutex> lock(clientsMutex_);
        for (HANDLE h : activePipes_) {
            CancelIoEx(h, nullptr);
        }
    }

    if (acceptThread_.joinable()) {
        acceptThread_.join();
    }

    // 等待全部客户端线程安全退出，避免析构后悬垂访问
    std::unique_lock<std::mutex> lock(clientsMutex_);
    clientsCv_.wait(lock, [this]() { return activeClients_ == 0; });
}

void NamedPipeServer::AcceptLoop()
{
    PSECURITY_DESCRIPTOR pSD = nullptr;
    SECURITY_ATTRIBUTES sa = {};
    sa.nLength = sizeof(sa);
    sa.bInheritHandle = FALSE;
    std::wstring sddl = BuildCurrentUserPipeSddl();
    if (ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl.c_str(), SDDL_REVISION_1, &pSD, nullptr)) {
        sa.lpSecurityDescriptor = pSD;
    }

    HANDLE connectEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);

    while (running_) {
        HANDLE hPipe = CreateNamedPipeW(
            pipeName_.c_str(),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            65536,
            65536,
            0,
            pSD ? &sa : nullptr
        );
        if (hPipe == INVALID_HANDLE_VALUE) {
            if (WaitForSingleObject(stopEvent_, 100) == WAIT_OBJECT_0) break;
            continue;
        }

        ResetEvent(connectEvent);
        OVERLAPPED ov = {};
        ov.hEvent = connectEvent;

        BOOL connected = ConnectNamedPipe(hPipe, &ov);
        if (!connected) {
            DWORD err = GetLastError();
            if (err == ERROR_PIPE_CONNECTED) {
                connected = TRUE;
            } else if (err == ERROR_IO_PENDING) {
                HANDLE waitHandles[2] = { stopEvent_, connectEvent };
                DWORD waitRes = WaitForMultipleObjects(2, waitHandles, FALSE, INFINITE);
                if (waitRes == WAIT_OBJECT_0 + 1) {
                    DWORD dummy = 0;
                    connected = GetOverlappedResult(hPipe, &ov, &dummy, FALSE);
                } else {
                    CancelIoEx(hPipe, &ov);
                    DWORD dummy = 0;
                    GetOverlappedResult(hPipe, &ov, &dummy, TRUE);
                    CloseHandle(hPipe);
                    break;
                }
            }
        }

        if (!running_) {
            CloseHandle(hPipe);
            break;
        }

        if (connected) {
            {
                std::lock_guard<std::mutex> lock(clientsMutex_);
                activePipes_.insert(hPipe);
                ++activeClients_;
            }
            std::thread(&NamedPipeServer::HandleClient, this, hPipe).detach();
        } else {
            CloseHandle(hPipe);
        }
    }

    if (connectEvent) {
        CloseHandle(connectEvent);
    }
    if (pSD) {
        LocalFree(pSD);
    }
}

void NamedPipeServer::HandleClient(HANDLE hPipe)
{
    HANDLE ioEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    std::string reqJson;

    while (running_ && ReadPipeFrame(hPipe, reqJson, ioEvent, stopEvent_)) {
        RpcRequest parsed;
        std::string err;
        if (ParseRpcRequest(reqJson, parsed, err) && parsed.method == "events.subscribe") {
            if (!dispatcher_.VerifyToken(parsed.token)) {
                WritePipeFrame(hPipe,
                               RpcResponse::Error(parsed.id, -32001, "Unauthorized").Serialize(),
                               ioEvent, stopEvent_);
                break;
            }

            if (!WritePipeFrame(hPipe,
                                RpcResponse::Success(parsed.id, "{\"subscribed\":true}").Serialize(),
                                ioEvent, stopEvent_)) {
                break;
            }

            // 有界异步队列解耦 EventBus 广播与管道写入，防止慢客户端阻塞 ETW 回调线程
            struct SubQueue {
                std::mutex mu;
                std::condition_variable cv;
                std::deque<std::string> items;
                bool closed = false;
            };
            auto queue = std::make_shared<SubQueue>();

            uint64_t subId = eventBus_.Subscribe([queue](const std::string& evJson) {
                std::lock_guard<std::mutex> lk(queue->mu);
                if (queue->closed) return;
                if (queue->items.size() >= kMaxSubscriberQueueSize) {
                    queue->items.pop_front();
                }
                queue->items.push_back(evJson);
                queue->cv.notify_one();
            });

            while (running_) {
                std::string nextEvent;
                {
                    std::unique_lock<std::mutex> lk(queue->mu);
                    queue->cv.wait_for(lk, std::chrono::milliseconds(100), [&]() {
                        return !running_ || queue->closed || !queue->items.empty();
                    });
                    if (!running_ || queue->closed) break;
                    if (!queue->items.empty()) {
                        nextEvent = std::move(queue->items.front());
                        queue->items.pop_front();
                    }
                }

                if (!nextEvent.empty()) {
                    if (!WritePipeFrame(hPipe, nextEvent, ioEvent, stopEvent_)) {
                        break;
                    }
                } else {
                    // 空闲时探测对端是否已断开连接
                    DWORD avail = 0;
                    if (!PeekNamedPipe(hPipe, nullptr, 0, nullptr, &avail, nullptr)) {
                        break;
                    }
                }
            }

            {
                std::lock_guard<std::mutex> lk(queue->mu);
                queue->closed = true;
            }
            eventBus_.Unsubscribe(subId);
            break;
        }

        std::string respJson = dispatcher_.DispatchRaw(reqJson);
        if (!WritePipeFrame(hPipe, respJson, ioEvent, stopEvent_)) {
            break;
        }
    }

    if (ioEvent) {
        CloseHandle(ioEvent);
    }

    {
        std::lock_guard<std::mutex> lock(clientsMutex_);
        activePipes_.erase(hPipe);
    }

    if (running_) {
        FlushFileBuffers(hPipe);
    }
    DisconnectNamedPipe(hPipe);
    CloseHandle(hPipe);

    {
        std::lock_guard<std::mutex> lock(clientsMutex_);
        --activeClients_;
    }
    clientsCv_.notify_all();
}

} // namespace fssentry
