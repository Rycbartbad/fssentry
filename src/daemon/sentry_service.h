/// @file sentry_service.h
/// @brief 多前端统一业务门面 SentryService 与后端存储抽象接口 ISentryBackend
#pragma once

#include "app/noise_detector.h"
#include "protocol/json_rpc.h"
#include "storage/diff.h"

#include <cstdint>
#include <string>
#include <vector>

namespace fssentry {

struct MonitoredProcessInfo {
    uint32_t pid = 0;
    uint32_t parentPid = 0;
    std::string name;
    std::string label;
    bool isRoot = false;
};

struct ServiceStatus {
    std::string repoPath;
    size_t trackedFiles = 0;
    std::vector<uint32_t> monitoredPids;
    int maxVersions = 20;
    int rebaseKeep = 5;
    std::vector<MonitoredProcessInfo> monitoredProcesses;
    uint64_t memoryBytes = 0;
    uint64_t repoSizeBytes = 0;
    uint64_t maxRepoMb = 1024;
    int maxAgeDays = 14;
    uint64_t maxFileMb = 100;
    bool ignoreGitRepos = false;
};

struct QuotaPruneResult {
    size_t expiredFilesDeleted = 0;
    size_t rebasedFiles = 0;
    size_t evictedFilesDeleted = 0;
    uint64_t bytesBefore = 0;
    uint64_t bytesAfter = 0;
};

struct TrackedFileSummary {
    std::string path;
    int versionCount = 0;
};

struct VersionEntry {
    int version = 0;
    uint64_t timestamp = 0;
    uint64_t fileSize = 0;
};

struct RestoreResult {
    bool ok = false;
    int version = -1;
    std::string createdBranch;
    std::string error;
};

struct CapturedSnapshotItem {
    std::string path;
    int version = 0;
    uint64_t timestamp = 0;
    uint64_t fileSize = 0;
};

struct CaptureResult {
    std::vector<CapturedSnapshotItem> captured;
    size_t skipped = 0;
    bool truncated = false;
};

struct TimelineEntry {
    std::string path;
    int version = 0;
    uint64_t timestamp = 0;
    uint64_t fileSize = 0;
    bool workingExists = true;
};

/// @brief 守护进程存储与运行时后端抽象，便于跨平台单元测试与多传输层解耦
class ISentryBackend {
public:
    virtual ~ISentryBackend() = default;

    virtual ServiceStatus GetStatus() = 0;
    virtual bool ReloadConfig(const std::string& configPath, size_t& outProcessCount) = 0;
    virtual bool SetRepoPath(const std::string& /*newRepoPath*/,
                             bool /*migrate*/,
                             bool /*deleteOld*/,
                             std::string& /*outResolvedPath*/,
                             size_t& /*outTrackedFiles*/,
                             bool& /*outMigrated*/,
                             bool& /*outDeletedOld*/,
                             std::string& /*outErr*/) { return false; }
    virtual bool SetStorageQuota(int /*maxVersions*/,
                                 int /*rebaseKeep*/,
                                 uint64_t /*maxRepoMb*/,
                                 int /*maxAgeDays*/,
                                 uint64_t /*maxFileMb*/,
                                 bool /*ignoreGitRepos*/,
                                 QuotaPruneResult& /*outPrune*/,
                                 std::string& /*outErr*/) { return false; }
    virtual QuotaPruneResult PruneStorage() { return {}; }
    virtual std::vector<TrackedFileSummary> ListFiles(const std::string& prefix) = 0;
    virtual std::vector<VersionEntry> ListVersions(const std::string& path,
                                                   const std::string& branch) = 0;
    virtual std::vector<std::string> ListBranches(const std::string& path) = 0;
    virtual bool ReadVersionContent(const std::string& path,
                                    int version,
                                    const std::string& branch,
                                    std::vector<uint8_t>& outData) = 0;
    virtual bool ReadWorkingFile(const std::string& path,
                                 std::vector<uint8_t>& outData) = 0;
    virtual RestoreResult RestoreVersion(const std::string& path, int version) = 0;
    virtual bool SwitchBranch(const std::string& path,
                              const std::string& branch,
                              int& outLatestVersion,
                              std::string& outErr) = 0;
    virtual bool DeleteBranch(const std::string& path, const std::string& branch) = 0;
    virtual bool DeleteTrackedFile(const std::string& path) = 0;
    virtual bool DeleteTrackedFolder(const std::string& /*dirPath*/, size_t& /*outDeletedCount*/) { return false; }
    virtual CaptureResult CaptureSnapshot(const std::string& /*path*/,
                                          bool /*recursive*/,
                                          size_t /*maxFiles*/,
                                          uint64_t /*maxFileBytes*/) { return {}; }
    virtual std::vector<TimelineEntry> ListTimeline(size_t /*limit*/) { return {}; }

    // ── 自动噪声治理接口 ──
    virtual std::vector<NoiseCandidate> ListNoiseCandidates() { return {}; }
    virtual bool AcceptNoiseCandidate(const std::string&, bool, std::string&) { return false; }
    virtual bool DismissNoiseCandidate(const std::string&, std::string&) { return false; }
    virtual bool RevertAutoBlacklist(const std::string&) { return false; }
    virtual std::vector<std::string> ListBlacklistPatterns() { return {}; }
    virtual bool AddBlacklistPattern(const std::string&, bool, size_t&) { return false; }

    // ── 动态进程监控接口（供 DeepSeek Harness 等外部前端上报自身 PID） ──
    virtual bool RegisterProcess(uint32_t /*pid*/,
                                 const std::string& /*label*/,
                                 bool /*includeChildren*/,
                                 size_t& /*outMonitoredCount*/) { return false; }
    virtual bool RegisterProcessByName(const std::string& /*processName*/,
                                       size_t& /*outMonitoredCount*/) { return false; }
    virtual bool UnregisterProcess(uint32_t /*pid*/,
                                   size_t& /*outMonitoredCount*/) { return false; }
    virtual std::vector<uint32_t> ListMonitoredPids() { return GetStatus().monitoredPids; }
    virtual std::vector<MonitoredProcessInfo> ListMonitoredProcesses() { return GetStatus().monitoredProcesses; }
    virtual std::vector<MonitoredProcessInfo> ListRunningProcesses() { return {}; }
};

/// @brief 多前端统一业务门面，将全部 v1 RPC 方法注册到 RpcDispatcher
class SentryService {
public:
    SentryService(ISentryBackend& backend, EventBus& eventBus);

    void RegisterHandlers(RpcDispatcher& dispatcher);

private:
    RpcResponse HandleStatusGet(const RpcRequest& req);
    RpcResponse HandleConfigReload(const RpcRequest& req);
    RpcResponse HandleConfigSetRepoPath(const RpcRequest& req);
    RpcResponse HandleConfigSetQuota(const RpcRequest& req);
    RpcResponse HandleStoragePrune(const RpcRequest& req);
    RpcResponse HandleTreeList(const RpcRequest& req);
    RpcResponse HandleVersionList(const RpcRequest& req);
    RpcResponse HandleVersionShow(const RpcRequest& req);
    RpcResponse HandleVersionDiff(const RpcRequest& req);
    RpcResponse HandleVersionRestore(const RpcRequest& req);
    RpcResponse HandleBranchSwitch(const RpcRequest& req);
    RpcResponse HandleBranchDelete(const RpcRequest& req);
    RpcResponse HandleFileDelete(const RpcRequest& req);
    RpcResponse HandleFolderDelete(const RpcRequest& req);
    RpcResponse HandleSnapshotCapture(const RpcRequest& req);
    RpcResponse HandleTimelineList(const RpcRequest& req);
    RpcResponse HandleNoiseList(const RpcRequest& req);
    RpcResponse HandleNoiseAccept(const RpcRequest& req);
    RpcResponse HandleNoiseDismiss(const RpcRequest& req);
    RpcResponse HandleNoiseRevert(const RpcRequest& req);
    RpcResponse HandleBlacklistList(const RpcRequest& req);
    RpcResponse HandleBlacklistAdd(const RpcRequest& req);
    RpcResponse HandleProcessAdd(const RpcRequest& req);
    RpcResponse HandleProcessRemove(const RpcRequest& req);
    RpcResponse HandleProcessList(const RpcRequest& req);
    RpcResponse HandleProcessRunning(const RpcRequest& req);

    ISentryBackend& backend_;
    EventBus& eventBus_;
};

} // namespace fssentry
