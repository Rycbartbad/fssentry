/// @file pipe_server.h
/// @brief Windows Named Pipe 多客户端 JSON-RPC 服务端（异步重叠 I/O、安全停机与非阻塞事件流）
#pragma once

#include "protocol/json_rpc.h"

#include <atomic>
#include <condition_variable>
#include <mutex>
#include <set>
#include <string>
#include <thread>
#include <windows.h>

namespace fssentry {

class NamedPipeServer {
public:
    NamedPipeServer(std::wstring pipeName,
                    RpcDispatcher& dispatcher,
                    EventBus& eventBus);
    ~NamedPipeServer();

    NamedPipeServer(const NamedPipeServer&) = delete;
    NamedPipeServer& operator=(const NamedPipeServer&) = delete;

    bool Start();
    void Stop();

    const std::wstring& PipeName() const { return pipeName_; }

private:
    void AcceptLoop();
    void HandleClient(HANDLE hPipe);

    std::wstring pipeName_;
    RpcDispatcher& dispatcher_;
    EventBus& eventBus_;
    std::atomic<bool> running_{false};
    HANDLE stopEvent_{nullptr};
    std::thread acceptThread_;

    std::mutex clientsMutex_;
    std::condition_variable clientsCv_;
    std::set<HANDLE> activePipes_;
    size_t activeClients_{0};
};

} // namespace fssentry
