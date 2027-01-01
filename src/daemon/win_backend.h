/// @file win_backend.h
/// @brief Windows 守护进程后端实现，将 SnapshotStore / VersionTracker / ProcessTracker / NoiseDetector 接入 SentryService
#pragma once

#include "app/config.h"
#include "app/noise_detector.h"
#include "capture/process_tracker.h"
#include "daemon/sentry_service.h"
#include "storage/snapshot_store.h"
#include "storage/version_tracker.h"

#include <chrono>
#include <functional>
#include <mutex>
#include <string>

namespace fssentry {

class WinSentryBackend : public ISentryBackend {
public:
    WinSentryBackend(SnapshotStore& store,
                     VersionTracker& verTracker,
                     ProcessTracker& procTracker,
                     NoiseDetector& noiseDetector,
                     AppConfig& config,
                     std::wstring configPath);

    ServiceStatus GetStatus() override;
    bool ReloadConfig(const std::string& configPath, size_t& outProcessCount) override;
    bool SetRepoPath(const std::string& newRepoPath,
                     bool migrate,
                     bool deleteOld,
                     std::string& outResolvedPath,
                     size_t& outTrackedFiles,
                     bool& outMigrated,
                     bool& outDeletedOld,
                     std::string& outErr) override;
    bool SetStorageQuota(int maxVersions,
                         int rebaseKeep,
                         uint64_t maxRepoMb,
                         int maxAgeDays,
                         uint64_t maxFileMb,
                         bool ignoreGitRepos,
                         QuotaPruneResult& outPrune,
                         std::string& outErr) override;
    QuotaPruneResult PruneStorage() override;
    std::vector<TrackedFileSummary> ListFiles(const std::string& prefix) override;
    std::vector<VersionEntry> ListVersions(const std::string& path,
                                           const std::string& branch) override;
    std::vector<std::string> ListBranches(const std::string& path) override;
    bool ReadVersionContent(const std::string& path,
                            int version,
                            const std::string& branch,
                            std::vector<uint8_t>& outData) override;
    bool ReadWorkingFile(const std::string& path,
                         std::vector<uint8_t>& outData) override;
    RestoreResult RestoreVersion(const std::string& path, int version) override;
    bool SwitchBranch(const std::string& path,
                      const std::string& branch,
                      int& outLatestVersion,
                      std::string& outErr) override;
    bool DeleteBranch(const std::string& path, const std::string& branch) override;
    bool DeleteTrackedFile(const std::string& path) override;
    bool DeleteTrackedFolder(const std::string& dirPath, size_t& outDeletedCount) override;
    CaptureResult CaptureSnapshot(const std::string& path,
                                  bool recursive,
                                  size_t maxFiles,
                                  uint64_t maxFileBytes) override;
    std::vector<TimelineEntry> ListTimeline(size_t limit) override;

    std::vector<NoiseCandidate> ListNoiseCandidates() override;
    bool AcceptNoiseCandidate(const std::string& id,
                              bool purgeSnapshots,
                              std::string& outPattern) override;
    bool DismissNoiseCandidate(const std::string& id,
                               std::string& outAllowPattern) override;
    bool RevertAutoBlacklist(const std::string& pattern) override;
    std::vector<std::string> ListBlacklistPatterns() override;
    bool AddBlacklistPattern(const std::string& pattern,
                             bool purgeSnapshots,
                             size_t& outPurgedCount) override;

    bool RegisterProcess(uint32_t pid,
                         const std::string& label,
                         bool includeChildren,
                         size_t& outMonitoredCount) override;
    bool RegisterProcessByName(const std::string& processName,
                               size_t& outMonitoredCount) override;
    bool UnregisterProcess(uint32_t pid,
                           size_t& outMonitoredCount) override;
    std::vector<uint32_t> ListMonitoredPids() override;
    std::vector<MonitoredProcessInfo> ListMonitoredProcesses() override;
    std::vector<MonitoredProcessInfo> ListRunningProcesses() override;

    /// @brief 供守护进程在自动静音触发时热更新黑名单并持久化到配置
    void ApplyAutoMutedPattern(const std::wstring& pattern);

    using RetentionChangedFn = std::function<void(int maxVersions, int rebaseKeep, uint64_t maxFileBytes)>;
    void SetOnRetentionChanged(RetentionChangedFn cb);

    /// @brief 供快照创建后调用：失效体积缓存并按节流周期检查全局容量淘汰
    void OnSnapshotPersisted();

private:
    void CompactAutoBlacklistLocked();
    void SyncBlacklistAndPersistLocked();
    void InvalidateRepoSizeCache();
    uint64_t ComputeRepoSizeBytes();
    QuotaPruneResult EnforceStorageQuota(bool force);

    SnapshotStore& store_;
    VersionTracker& verTracker_;
    ProcessTracker& procTracker_;
    NoiseDetector& noiseDetector_;
    AppConfig& config_;
    std::wstring defaultConfigPath_;
    std::mutex cfgMutex_;
    std::mutex repoSizeMutex_;
    std::mutex pruneMutex_;
    RetentionChangedFn onRetentionChanged_;
    uint64_t cachedRepoSizeBytes_ = 0;
    std::chrono::steady_clock::time_point cachedRepoSizeAt_{};
    std::chrono::steady_clock::time_point lastAutoPruneAt_{};
    bool repoSizeDirty_ = true;
};

} // namespace fssentry
