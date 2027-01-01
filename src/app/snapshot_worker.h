/// @file snapshot_worker.h
/// @brief 异步快照工作线程与事件合并器，解耦 ETW 回调与磁盘 I/O
#pragma once

#include "capture/etw_capture.h"

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_set>

namespace fssentry {

class SnapshotStore;
class VersionTracker;

/// @brief 异步快照工作线程：接收文件路径事件，后台执行哈希、差分存储与 rebase
class SnapshotWorker {
public:
    using SnapshotCreatedFn = std::function<void(const std::wstring& path,
                                                 int version,
                                                 uint64_t timestamp,
                                                 uint64_t fileSize)>;
    /// @brief 懒加载内容检查回调：返回 false 表示该路径被判定为噪声应跳过本次快照
    using ContentInspectFn = std::function<bool(const std::wstring& path,
                                                const std::vector<uint8_t>& data)>;

    SnapshotWorker(SnapshotStore& store,
                   VersionTracker& verTracker,
                   int maxVersions,
                   int rebaseKeep,
                   uint64_t maxFileBytes = 100ULL * 1024ULL * 1024ULL);
    ~SnapshotWorker();

    SnapshotWorker(const SnapshotWorker&) = delete;
    SnapshotWorker& operator=(const SnapshotWorker&) = delete;

    void SetOnSnapshotCreated(SnapshotCreatedFn cb);
    void SetOnContentInspect(ContentInspectFn cb);
    void SetRetention(int maxVersions, int rebaseKeep, uint64_t maxFileBytes);

    void Start();
    void Stop();

    /// @brief 非阻塞投递快照任务，同路径在队列中自动去重合并
    void Enqueue(const std::wstring& path, uint64_t timestamp);

private:
    struct Task {
        std::wstring path;
        std::wstring normKey;
        uint64_t timestamp = 0;
    };

    void WorkerLoop();
    void ProcessTask(const Task& task);

    SnapshotStore& store_;
    VersionTracker& verTracker_;
    std::atomic<int> maxVersions_;
    std::atomic<int> rebaseKeep_;
    std::atomic<uint64_t> maxFileBytes_;

    SnapshotCreatedFn onSnapshotCreated_;
    ContentInspectFn onContentInspect_;

    std::mutex mutex_;
    std::condition_variable cv_;
    std::deque<Task> queue_;
    std::unordered_set<std::wstring> pendingKeys_;
    bool running_ = false;
    std::thread worker_;
};

/// @brief 同秒事件合并器，替代回调中的 static 状态变量
class EventCoalescer {
public:
    using EmitFn = std::function<void(const EventInfo&)>;

    explicit EventCoalescer(EmitFn emitFn);

    void Push(const EventInfo& info);
    void Flush();

private:
    void FlushLocked();

    EmitFn emitFn_;
    std::mutex mutex_;
    std::wstring lastKey_;
    int lastSec_ = -1;
    uint64_t opBits_[2] = {0, 0};
    std::string ops_;
    EventInfo lastEvent_ = {};
};

} // namespace fssentry
