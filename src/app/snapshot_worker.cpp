/// @file snapshot_worker.cpp
/// @brief 异步快照工作线程与事件合并器实现

#include "app/snapshot_worker.h"
#include "common/path_utils.h"
#include "storage/delta.h"
#include "storage/hash.h"
#include "storage/snapshot_store.h"
#include "storage/version_tracker.h"

namespace fssentry {

SnapshotWorker::SnapshotWorker(SnapshotStore& store,
                               VersionTracker& verTracker,
                               int maxVersions,
                               int rebaseKeep,
                               uint64_t maxFileBytes)
    : store_(store)
    , verTracker_(verTracker)
    , maxVersions_(maxVersions)
    , rebaseKeep_(rebaseKeep)
    , maxFileBytes_(maxFileBytes)
{
}

SnapshotWorker::~SnapshotWorker()
{
    Stop();
}

void SnapshotWorker::SetOnSnapshotCreated(SnapshotCreatedFn cb)
{
    std::lock_guard<std::mutex> lock(mutex_);
    onSnapshotCreated_ = std::move(cb);
}

void SnapshotWorker::SetOnContentInspect(ContentInspectFn cb)
{
    std::lock_guard<std::mutex> lock(mutex_);
    onContentInspect_ = std::move(cb);
}

void SnapshotWorker::SetRetention(int maxVersions, int rebaseKeep, uint64_t maxFileBytes)
{
    maxVersions_.store(maxVersions >= 0 ? maxVersions : 0);
    rebaseKeep_.store(rebaseKeep >= 1 ? rebaseKeep : 1);
    maxFileBytes_.store(maxFileBytes);
}

void SnapshotWorker::Start()
{
    std::lock_guard<std::mutex> lock(mutex_);
    if (running_) return;
    running_ = true;
    worker_ = std::thread(&SnapshotWorker::WorkerLoop, this);
}

void SnapshotWorker::Stop()
{
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!running_) return;
        running_ = false;
    }
    cv_.notify_all();
    if (worker_.joinable()) {
        worker_.join();
    }
}

void SnapshotWorker::Enqueue(const std::wstring& path, uint64_t timestamp)
{
    std::wstring normKey = NormalizePathKey(path);
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!running_) return;
        if (!pendingKeys_.insert(normKey).second) {
            return;
        }
        queue_.push_back(Task{path, std::move(normKey), timestamp});
    }
    cv_.notify_one();
}

void SnapshotWorker::WorkerLoop()
{
    while (true) {
        Task task;
        {
            std::unique_lock<std::mutex> lock(mutex_);
            cv_.wait(lock, [&]() { return !running_ || !queue_.empty(); });
            if (!running_ && queue_.empty()) break;
            task = std::move(queue_.front());
            queue_.pop_front();
            pendingKeys_.erase(task.normKey);
        }
        ProcessTask(task);
    }
}

void SnapshotWorker::ProcessTask(const Task& task)
{
    WIN32_FILE_ATTRIBUTE_DATA fad = {};
    if (!GetFileAttributesExW(task.path.c_str(), GetFileExInfoStandard, &fad) ||
        (fad.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) {
        return;
    }

    uint64_t maxBytes = maxFileBytes_.load();
    if (maxBytes > 0) {
        uint64_t fileSize = (static_cast<uint64_t>(fad.nFileSizeHigh) << 32) | fad.nFileSizeLow;
        if (fileSize > maxBytes) {
            return;
        }
    }

    std::string hash = ComputeFileHash(task.path);
    if (hash.empty() || !verTracker_.ShouldSnapshot(task.path, hash)) {
        return;
    }

    ContentInspectFn inspectCb;
    SnapshotCreatedFn createdCb;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        inspectCb = onContentInspect_;
        createdCb = onSnapshotCreated_;
    }

    if (inspectCb) {
        std::vector<uint8_t> content;
        if (ReadFileToMemory(task.path, content)) {
            if (!inspectCb(task.path, content)) {
                return;
            }
        }
    }

    int prevVer = verTracker_.HasBaseFile(task.path)
        ? verTracker_.GetVersionCount(task.path) - 1
        : -1;

    auto si = store_.StoreSnapshot(task.path, task.timestamp, prevVer);
    if (si.version >= 0) {
        verTracker_.RecordSnapshot(task.path, hash);
        int publishedVer = si.version;
        int vc = verTracker_.GetVersionCount(task.path);
        int mv = maxVersions_.load();
        int rk = rebaseKeep_.load();
        if (rk < 1) rk = 1;
        if (mv > 0 && vc >= mv) {
            if (store_.RebaseChain(task.path, vc - 1, rk)) {
                verTracker_.ResetAfterRebase(task.path, rk);
                publishedVer = rk - 1;
            }
        }
        if (createdCb) {
            createdCb(task.path, publishedVer, task.timestamp, si.fileSize);
        }
    }
}

EventCoalescer::EventCoalescer(EmitFn emitFn)
    : emitFn_(std::move(emitFn))
{
}

void EventCoalescer::Push(const EventInfo& info)
{
    FILETIME ft;
    ft.dwLowDateTime  = static_cast<DWORD>(info.timestamp & 0xFFFFFFFF);
    ft.dwHighDateTime = static_cast<DWORD>(info.timestamp >> 32);
    SYSTEMTIME st;
    FileTimeToSystemTime(&ft, &st);
    int curSec = st.wHour * 3600 + st.wMinute * 60 + st.wSecond;

    std::wstring curKey = info.processName + L"|" + info.path;
    int idx = (info.opcode < 64) ? 0 : 1;
    uint64_t bit = static_cast<uint64_t>(1) << (info.opcode & 63);

    std::lock_guard<std::mutex> lock(mutex_);
    if (curKey == lastKey_ && curSec == lastSec_) {
        if (!(opBits_[idx] & bit)) {
            opBits_[idx] |= bit;
            ops_ += ", ";
            ops_ += OpName(info.opcode);
        }
        return;
    }
    FlushLocked();
    lastKey_ = std::move(curKey);
    lastSec_ = curSec;
    opBits_[0] = opBits_[1] = 0;
    opBits_[idx] = bit;
    ops_ = OpName(info.opcode);
    lastEvent_ = info;
}

void EventCoalescer::Flush()
{
    std::lock_guard<std::mutex> lock(mutex_);
    FlushLocked();
}

void EventCoalescer::FlushLocked()
{
    if (ops_.empty()) return;
    lastEvent_.opName = ops_;
    if (emitFn_) {
        emitFn_(lastEvent_);
    }
    ops_.clear();
}

} // namespace fssentry
