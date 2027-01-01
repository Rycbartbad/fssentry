/// @file win_backend.cpp
/// @brief Windows 守护进程后端实现

#include "daemon/win_backend.h"
#include "common/encoding.h"
#include "common/fs_utils.h"
#include "common/path_utils.h"
#include "storage/delta.h"
#include "storage/hash.h"

#include <algorithm>
#include <cstdio>
#include <filesystem>
#include <psapi.h>

namespace fssentry {

WinSentryBackend::WinSentryBackend(SnapshotStore& store,
                                   VersionTracker& verTracker,
                                   ProcessTracker& procTracker,
                                   NoiseDetector& noiseDetector,
                                   AppConfig& config,
                                   std::wstring configPath)
    : store_(store)
    , verTracker_(verTracker)
    , procTracker_(procTracker)
    , noiseDetector_(noiseDetector)
    , config_(config)
    , defaultConfigPath_(std::move(configPath))
{
    std::lock_guard<std::mutex> lock(cfgMutex_);
    size_t before = config_.autoBlacklist.size();
    CompactAutoBlacklistLocked();
    if (config_.autoBlacklist.size() != before) {
        SyncBlacklistAndPersistLocked();
    }
}

ServiceStatus WinSentryBackend::GetStatus()
{
    ServiceStatus st;
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        st.repoPath    = ToUtf8(config_.repoPath);
        st.maxVersions = config_.maxVersions;
        st.rebaseKeep  = config_.rebaseKeep;
        st.maxRepoMb   = config_.maxRepoMb;
        st.maxAgeDays  = config_.maxAgeDays;
        st.maxFileMb   = config_.maxFileMb;
        st.ignoreGitRepos = config_.ignoreGitRepos;
    }
    st.trackedFiles = store_.ListTrackedPaths().size();
    st.monitoredProcesses = ListMonitoredProcesses();
    st.monitoredPids.reserve(st.monitoredProcesses.size());
    for (const auto& p : st.monitoredProcesses) {
        st.monitoredPids.push_back(p.pid);
    }

    PROCESS_MEMORY_COUNTERS pmc = {};
    pmc.cb = sizeof(pmc);
    if (K32GetProcessMemoryInfo(GetCurrentProcess(), &pmc, sizeof(pmc))) {
        st.memoryBytes = static_cast<uint64_t>(pmc.WorkingSetSize);
    }

    st.repoSizeBytes = ComputeRepoSizeBytes();
    return st;
}

void WinSentryBackend::InvalidateRepoSizeCache()
{
    std::lock_guard<std::mutex> lock(repoSizeMutex_);
    repoSizeDirty_ = true;
}

uint64_t WinSentryBackend::ComputeRepoSizeBytes()
{
    auto now = std::chrono::steady_clock::now();
    {
        std::lock_guard<std::mutex> lock(repoSizeMutex_);
        if (!repoSizeDirty_ && (now - cachedRepoSizeAt_) < std::chrono::seconds(5)) {
            return cachedRepoSizeBytes_;
        }
    }

    uint64_t total = 0;
    std::error_code ec;
    std::wstring snapsDir = store_.SnapshotsPath();
    if (std::filesystem::exists(snapsDir, ec) && !ec) {
        auto opts = std::filesystem::directory_options::skip_permission_denied;
        for (std::filesystem::recursive_directory_iterator it(snapsDir, opts, ec), end;
             !ec && it != end; it.increment(ec)) {
            std::error_code fec;
            if (it->is_regular_file(fec) && !fec) {
                uint64_t sz = it->file_size(fec);
                if (!fec) total += sz;
            }
        }
    }

    {
        std::lock_guard<std::mutex> lock(repoSizeMutex_);
        cachedRepoSizeBytes_ = total;
        cachedRepoSizeAt_ = std::chrono::steady_clock::now();
        repoSizeDirty_ = false;
    }
    return total;
}

bool WinSentryBackend::ReloadConfig(const std::string& configPath, size_t& outProcessCount)
{
    std::wstring targetPath = configPath.empty() ? defaultConfigPath_ : ToWide(configPath);
    if (targetPath.empty()) return false;

    AppConfig next = LoadDefaultConfig();
    if (!LoadConfigFromFile(targetPath, next)) {
        return false;
    }
    AppConfig expanded = next;
    ExpandConfigEnvVars(expanded);

    procTracker_.LoadWhitelist(expanded.processes);
    procTracker_.LoadBlacklist(BuildEffectiveBlacklist(expanded));
    procTracker_.SetIgnoreGitRepos(expanded.ignoreGitRepos);
    procTracker_.DiscoverRunningProcesses();
    noiseDetector_.SetConfig(expanded.noise);
    noiseDetector_.SetAllowlist(expanded.noiseAllowlist);

    int nextMaxVer = 20;
    int nextRebaseKeep = 5;
    uint64_t nextMaxFileMb = 100;
    RetentionChangedFn retCb;
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        config_ = std::move(next);
        outProcessCount = config_.processes.size();
        nextMaxVer = config_.maxVersions;
        nextRebaseKeep = config_.rebaseKeep;
        nextMaxFileMb = config_.maxFileMb;
        retCb = onRetentionChanged_;
    }
    if (retCb) retCb(nextMaxVer, nextRebaseKeep, nextMaxFileMb * 1024ULL * 1024ULL);
    return true;
}

void WinSentryBackend::SetOnRetentionChanged(RetentionChangedFn cb)
{
    std::lock_guard<std::mutex> lock(cfgMutex_);
    onRetentionChanged_ = std::move(cb);
}

void WinSentryBackend::OnSnapshotPersisted()
{
    InvalidateRepoSizeCache();
    auto now = std::chrono::steady_clock::now();
    {
        std::lock_guard<std::mutex> lock(repoSizeMutex_);
        if (lastAutoPruneAt_.time_since_epoch().count() != 0 &&
            (now - lastAutoPruneAt_) < std::chrono::seconds(10)) {
            return;
        }
        lastAutoPruneAt_ = now;
    }
    EnforceStorageQuota(false);
}

bool WinSentryBackend::SetStorageQuota(int maxVersions,
                                       int rebaseKeep,
                                       uint64_t maxRepoMb,
                                       int maxAgeDays,
                                       uint64_t maxFileMb,
                                       bool ignoreGitRepos,
                                       QuotaPruneResult& outPrune,
                                       std::string& outErr)
{
    if (maxVersions < 0 || rebaseKeep < 1 || maxAgeDays < 0) {
        outErr = "Invalid quota parameters";
        return false;
    }
    if (maxVersions > 0 && rebaseKeep > maxVersions) {
        rebaseKeep = maxVersions;
    }

    RetentionChangedFn retCb;
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        config_.maxVersions = maxVersions;
        config_.rebaseKeep  = rebaseKeep;
        config_.maxRepoMb   = maxRepoMb;
        config_.maxAgeDays  = maxAgeDays;
        config_.maxFileMb   = maxFileMb;
        config_.ignoreGitRepos = ignoreGitRepos;
        retCb = onRetentionChanged_;
        if (!defaultConfigPath_.empty()) {
            SaveConfigToFile(defaultConfigPath_, config_);
        }
    }
    procTracker_.SetIgnoreGitRepos(ignoreGitRepos);
    if (retCb) retCb(maxVersions, rebaseKeep, maxFileMb * 1024ULL * 1024ULL);
    outPrune = EnforceStorageQuota(true);
    return true;
}

QuotaPruneResult WinSentryBackend::PruneStorage()
{
    return EnforceStorageQuota(true);
}

QuotaPruneResult WinSentryBackend::EnforceStorageQuota(bool /*force*/)
{
    std::lock_guard<std::mutex> pruneLock(pruneMutex_);
    QuotaPruneResult res;

    int maxVersions = 20;
    int rebaseKeep = 5;
    uint64_t maxRepoMb = 1024;
    int maxAgeDays = 14;
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        maxVersions = config_.maxVersions;
        rebaseKeep  = config_.rebaseKeep;
        maxRepoMb   = config_.maxRepoMb;
        maxAgeDays  = config_.maxAgeDays;
    }
    if (rebaseKeep < 1) rebaseKeep = 1;

    struct TrackedEntry {
        std::wstring path;
        int versionCount = 0;
        int latestVer = -1;
        uint64_t lastTimestamp = 0;
        uint64_t diskBytes = 0;
        bool deleted = false;
    };

    auto allPaths = store_.ListTrackedPaths();
    std::vector<TrackedEntry> entries;
    entries.reserve(allPaths.size());

    uint64_t totalBytes = 0;
    for (const auto& wpath : allPaths) {
        auto vers = store_.GetVersions(wpath);
        uint64_t diskBytes = store_.GetTrackedFileDiskUsage(wpath);
        totalBytes += diskBytes;
        TrackedEntry e;
        e.path = wpath;
        e.versionCount = static_cast<int>(vers.size());
        if (!vers.empty()) {
            e.latestVer = vers.back().version;
            for (const auto& si : vers) {
                if (si.timestamp > e.lastTimestamp) e.lastTimestamp = si.timestamp;
            }
        }
        e.diskBytes = diskBytes;
        entries.push_back(std::move(e));
    }
    res.bytesBefore = totalBytes;

    // 阶段 0：按保留天数清理过期快照（FILETIME 单位：100ns）
    if (maxAgeDays > 0) {
        FILETIME ftNow = {};
        GetSystemTimeAsFileTime(&ftNow);
        uint64_t nowTicks = (static_cast<uint64_t>(ftNow.dwHighDateTime) << 32) | ftNow.dwLowDateTime;
        uint64_t maxAgeTicks = static_cast<uint64_t>(maxAgeDays) * 86400ULL * 10000000ULL;
        uint64_t cutoff = (nowTicks > maxAgeTicks) ? (nowTicks - maxAgeTicks) : 0;
        for (auto& e : entries) {
            if (e.deleted) continue;
            if (e.lastTimestamp > 0 && e.lastTimestamp < cutoff) {
                if (store_.DeleteTrackedFile(e.path)) {
                    verTracker_.SetState(e.path, 0, "");
                    totalBytes = (totalBytes > e.diskBytes) ? (totalBytes - e.diskBytes) : 0;
                    e.diskBytes = 0;
                    e.deleted = true;
                    ++res.expiredFilesDeleted;
                }
            }
        }
    }

    // 阶段 1a：压缩超出单文件 max_versions 上限的历史版本链
    if (maxVersions > 0) {
        for (auto& e : entries) {
            if (e.deleted) continue;
            if (e.versionCount > maxVersions && e.latestVer >= 0) {
                int keep = std::min(rebaseKeep, e.versionCount);
                if (store_.RebaseChain(e.path, e.latestVer, keep)) {
                    verTracker_.ResetAfterRebase(e.path, keep);
                    uint64_t afterSz = store_.GetTrackedFileDiskUsage(e.path);
                    totalBytes = (totalBytes > e.diskBytes) ? (totalBytes - e.diskBytes + afterSz) : afterSz;
                    e.diskBytes = afterSz;
                    e.versionCount = keep;
                    e.latestVer = keep - 1;
                    ++res.rebasedFiles;
                }
            }
        }
    }

    // 阶段 1b & 2：若超过全局容量上限 max_repo_mb，回落至 80% 安全水位
    if (maxRepoMb > 0) {
        uint64_t maxBytes = maxRepoMb * 1024ULL * 1024ULL;
        if (totalBytes > maxBytes) {
            uint64_t targetBytes = (maxBytes * 80ULL) / 100ULL;

            // 阶段 1b：优先压缩多版本文件的旧历史链（体积大的文件优先），尽量保留文件本身
            std::vector<size_t> idxBySize;
            for (size_t i = 0; i < entries.size(); ++i) {
                if (!entries[i].deleted && entries[i].versionCount > 1) idxBySize.push_back(i);
            }
            std::sort(idxBySize.begin(), idxBySize.end(), [&](size_t a, size_t b) {
                return entries[a].diskBytes > entries[b].diskBytes;
            });

            const int keepPasses[2] = { std::max(1, std::min(rebaseKeep, 3)), 1 };
            for (int targetKeep : keepPasses) {
                if (totalBytes <= targetBytes) break;
                for (size_t idx : idxBySize) {
                    if (totalBytes <= targetBytes) break;
                    auto& e = entries[idx];
                    if (e.deleted || e.versionCount <= targetKeep || e.latestVer < 0) continue;
                    if (store_.RebaseChain(e.path, e.latestVer, targetKeep)) {
                        verTracker_.ResetAfterRebase(e.path, targetKeep);
                        uint64_t afterSz = store_.GetTrackedFileDiskUsage(e.path);
                        totalBytes = (totalBytes > e.diskBytes) ? (totalBytes - e.diskBytes + afterSz) : afterSz;
                        e.diskBytes = afterSz;
                        e.versionCount = targetKeep;
                        e.latestVer = targetKeep - 1;
                        ++res.rebasedFiles;
                    }
                }
            }

            // 阶段 2：仍超限时，按 LRU（最久未变更的文件优先；同时间戳体积大者优先）淘汰文件快照
            if (totalBytes > targetBytes) {
                std::vector<size_t> idxLru;
                for (size_t i = 0; i < entries.size(); ++i) {
                    if (!entries[i].deleted) idxLru.push_back(i);
                }
                std::sort(idxLru.begin(), idxLru.end(), [&](size_t a, size_t b) {
                    if (entries[a].lastTimestamp != entries[b].lastTimestamp) {
                        return entries[a].lastTimestamp < entries[b].lastTimestamp;
                    }
                    return entries[a].diskBytes > entries[b].diskBytes;
                });

                for (size_t idx : idxLru) {
                    if (totalBytes <= targetBytes) break;
                    auto& e = entries[idx];
                    if (e.deleted) continue;
                    if (store_.DeleteTrackedFile(e.path)) {
                        verTracker_.SetState(e.path, 0, "");
                        totalBytes = (totalBytes > e.diskBytes) ? (totalBytes - e.diskBytes) : 0;
                        e.diskBytes = 0;
                        e.deleted = true;
                        ++res.evictedFilesDeleted;
                    }
                }
            }
        }
    }

    store_.PruneEmptyDirectories();
    res.bytesAfter = totalBytes;
    {
        std::lock_guard<std::mutex> lock(repoSizeMutex_);
        cachedRepoSizeBytes_ = totalBytes;
        cachedRepoSizeAt_ = std::chrono::steady_clock::now();
        repoSizeDirty_ = false;
    }
    return res;
}

bool WinSentryBackend::SetRepoPath(const std::string& newRepoPath,
                                   bool migrate,
                                   bool deleteOld,
                                   std::string& outResolvedPath,
                                   size_t& outTrackedFiles,
                                   bool& outMigrated,
                                   bool& outDeletedOld,
                                   std::string& outErr)
{
    outMigrated = false;
    outDeletedOld = false;
    if (newRepoPath.empty()) {
        outErr = "Repository path cannot be empty";
        return false;
    }

    AppConfig probe = LoadDefaultConfig();
    probe.repoPath = ToWide(newRepoPath);
    ExpandConfigEnvVars(probe);

    std::wstring cleanNew = probe.repoPath;
    while (cleanNew.size() > 3 && (cleanNew.back() == L'\\' || cleanNew.back() == L'/')) {
        cleanNew.pop_back();
    }

    std::wstring oldRepo = store_.RepoPath();
    std::wstring oldSnaps = store_.SnapshotsPath();
    std::wstring newSnaps = cleanNew + L"\\snapshots";

    bool sameRepo = (NormalizePathKey(oldRepo) == NormalizePathKey(cleanNew));
    if (!sameRepo && migrate && !oldSnaps.empty()) {
        std::error_code ec;
        if (std::filesystem::exists(oldSnaps, ec) && !ec) {
            // 防止将旧目录复制到自身子目录导致无限递归
            std::wstring oldKey = NormalizePathKey(oldRepo) + L"\\";
            std::wstring newKey = NormalizePathKey(cleanNew) + L"\\";
            if (newKey.rfind(oldKey, 0) == 0 || oldKey.rfind(newKey, 0) == 0) {
                outErr = "Target repository path cannot be nested inside or contain the current repository";
                return false;
            }
            if (!EnsureDir(newSnaps)) {
                outErr = "Cannot create target snapshots directory: " + ToUtf8(newSnaps);
                return false;
            }
            std::filesystem::copy(
                oldSnaps,
                newSnaps,
                std::filesystem::copy_options::recursive |
                std::filesystem::copy_options::overwrite_existing,
                ec);
            if (ec) {
                outErr = "Failed to migrate existing snapshots: " + ec.message();
                return false;
            }
            outMigrated = true;
        }
    }

    if (!store_.SetRepoPath(cleanNew)) {
        outErr = "Cannot create or access repository directory: " + ToUtf8(cleanNew);
        return false;
    }

    verTracker_.Clear();
    auto tracked = store_.ListTrackedPaths();
    for (const auto& p : tracked) {
        auto versions = store_.GetVersions(p);
        int vc = static_cast<int>(versions.size());
        std::string hash;
        if (vc > 0) {
            wchar_t tmpDir[MAX_PATH] = {};
            GetTempPathW(MAX_PATH, tmpDir);
            std::wstring tmpPath = std::wstring(tmpDir) + L"fssentryd_switch_"
                                 + std::to_wstring(GetCurrentProcessId()) + L".tmp";
            if (store_.ReconstructVersion(p, versions.back().version, tmpPath)) {
                hash = ComputeFileHash(tmpPath);
                DeleteFileW(tmpPath.c_str());
            }
        }
        verTracker_.SetState(p, vc, hash);
    }

    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        config_.repoPath = ToWide(newRepoPath);
        if (!defaultConfigPath_.empty()) {
            SaveConfigToFile(defaultConfigPath_, config_);
        }
    }

    // 迁移并切换成功后清理旧快照目录（若旧仓库目录已空则一并删除）
    if (!sameRepo && deleteOld && !oldSnaps.empty()) {
        std::error_code ec;
        if (std::filesystem::exists(oldSnaps, ec) && !ec) {
            std::filesystem::remove_all(oldSnaps, ec);
            if (!ec) {
                outDeletedOld = true;
                std::error_code ec2;
                if (std::filesystem::exists(oldRepo, ec2) && !ec2 &&
                    std::filesystem::is_empty(oldRepo, ec2) && !ec2) {
                    std::filesystem::remove(oldRepo, ec2);
                }
            }
        }
    }

    InvalidateRepoSizeCache();
    outResolvedPath = ToUtf8(store_.RepoPath());
    outTrackedFiles = tracked.size();
    return true;
}

std::vector<TrackedFileSummary> WinSentryBackend::ListFiles(const std::string& prefix)
{
    auto paths = store_.ListTrackedPaths();
    std::wstring normPrefix = prefix.empty() ? L"" : NormalizePathKey(ToWide(prefix));
    std::vector<TrackedFileSummary> out;
    out.reserve(paths.size());
    for (const auto& p : paths) {
        if (!normPrefix.empty()) {
            std::wstring np = NormalizePathKey(p);
            if (np.rfind(normPrefix, 0) != 0) continue;
        }
        out.push_back({ToUtf8(p), verTracker_.GetVersionCount(p)});
    }
    return out;
}

std::vector<VersionEntry> WinSentryBackend::ListVersions(const std::string& path,
                                                         const std::string& branch)
{
    std::wstring wpath = ToWide(path);
    auto infos = branch.empty()
        ? store_.GetVersions(wpath)
        : store_.GetBranchVersions(wpath, branch);
    std::vector<VersionEntry> out;
    out.reserve(infos.size());
    for (const auto& si : infos) {
        out.push_back({si.version, si.timestamp, si.fileSize});
    }
    return out;
}

std::vector<std::string> WinSentryBackend::ListBranches(const std::string& path)
{
    std::wstring snapDir = store_.GetSnapshotDir(ToWide(path));
    auto wbranches = store_.ListBranchesFromDir(snapDir);
    std::vector<std::string> out;
    out.reserve(wbranches.size());
    for (const auto& b : wbranches) {
        out.push_back(ToUtf8(b));
    }
    return out;
}

bool WinSentryBackend::ReadVersionContent(const std::string& path,
                                          int version,
                                          const std::string& branch,
                                          std::vector<uint8_t>& outData)
{
    std::wstring wpath = ToWide(path);
    outData = branch.empty()
        ? store_.GetContent(wpath, version)
        : store_.GetBranchContent(wpath, branch, version);
    if (!outData.empty()) return true;

    auto infos = branch.empty()
        ? store_.GetVersions(wpath)
        : store_.GetBranchVersions(wpath, branch);
    for (const auto& si : infos) {
        if (si.version == version) return true;
    }
    return false;
}

bool WinSentryBackend::ReadWorkingFile(const std::string& path,
                                       std::vector<uint8_t>& outData)
{
    return ReadFileToMemory(ToWide(path), outData);
}

RestoreResult WinSentryBackend::RestoreVersion(const std::string& path, int version)
{
    std::wstring wpath = ToWide(path);
    auto vers = store_.GetVersions(wpath);
    if (vers.empty()) {
        return {false, -1, "", "Tracked file has no versions"};
    }
    int latest = vers.back().version;
    if (version < 0 || version > latest) {
        return {false, -1, "", "Version out of range"};
    }

    std::string createdBranch;
    if (version < latest) {
        char buf[64];
        SYSTEMTIME st;
        GetLocalTime(&st);
        std::snprintf(buf, sizeof(buf), "fork_v%d_%04d%02d%02dT%02d%02d%02d",
                      version, st.wYear, st.wMonth, st.wDay,
                      st.wHour, st.wMinute, st.wSecond);
        createdBranch = buf;
        if (!store_.CopyToBranch(wpath, version + 1, createdBranch)) {
            return {false, -1, "", "Failed to backup replaced versions to branch"};
        }
        store_.DeleteVersions(wpath, version + 1);
    }

    // 若原文件所在目录已被一并删除（如 Remove-Item -Recurse），恢复前先重建父目录
    auto slashPos = wpath.find_last_of(L"\\/");
    if (slashPos != std::wstring::npos && slashPos > 2) {
        EnsureDir(wpath.substr(0, slashPos));
    }

    if (!store_.RestoreToFile(wpath, version, wpath)) {
        return {false, -1, createdBranch, "Failed to write restored file"};
    }

    std::string hash = ComputeFileHash(wpath);
    verTracker_.SetState(wpath, version + 1, hash);
    return {true, version, createdBranch, ""};
}

bool WinSentryBackend::SwitchBranch(const std::string& path,
                                    const std::string& branch,
                                    int& outLatestVersion,
                                    std::string& outErr)
{
    std::wstring wpath = ToWide(path);
    int minVer = 0, maxVer = 0;
    if (!store_.ProbeBranchRange(wpath, branch, minVer, maxVer)) {
        outErr = "Branch does not exist or is invalid";
        return false;
    }
    int forkPoint = minVer - 1;
    if (forkPoint >= 0) {
        auto vers = store_.GetVersions(wpath);
        if (static_cast<int>(vers.size()) <= forkPoint) {
            outErr = "Mainline missing fork point version";
            return false;
        }
    }
    if (!store_.BranchExists(wpath, branch)) {
        outErr = "Branch no longer exists";
        return false;
    }
    if (!store_.PromoteBranch(wpath, branch, forkPoint)) {
        outErr = "Failed to promote branch";
        return false;
    }
    auto vers = store_.GetVersions(wpath);
    if (vers.empty()) {
        outErr = "Mainline empty after switch";
        return false;
    }
    outLatestVersion = vers.back().version;
    if (!store_.RestoreToFile(wpath, outLatestVersion, wpath)) {
        outErr = "Failed to restore working file after switch";
        return false;
    }
    verTracker_.SetState(wpath, outLatestVersion + 1, ComputeFileHash(wpath));
    return true;
}

bool WinSentryBackend::DeleteBranch(const std::string& path, const std::string& branch)
{
    bool ok = store_.DeleteBranch(ToWide(path), branch);
    if (ok) InvalidateRepoSizeCache();
    return ok;
}

bool WinSentryBackend::DeleteTrackedFile(const std::string& path)
{
    std::wstring wpath = ToWide(path);
    if (!store_.DeleteTrackedFile(wpath)) return false;
    verTracker_.SetState(wpath, 0, "");
    InvalidateRepoSizeCache();
    return true;
}

bool WinSentryBackend::DeleteTrackedFolder(const std::string& dirPath, size_t& outDeletedCount)
{
    outDeletedCount = 0;
    std::wstring normDir = NormalizePathKey(ToWide(dirPath));
    while (normDir.size() > 3 && normDir.back() == L'\\') {
        normDir.pop_back();
    }
    if (normDir.empty()) return false;

    std::wstring prefix = normDir;
    if (prefix.back() != L'\\') prefix += L'\\';

    auto allPaths = store_.ListTrackedPaths();
    for (const auto& wpath : allPaths) {
        std::wstring np = NormalizePathKey(wpath);
        if (np == normDir || np.rfind(prefix, 0) == 0) {
            if (store_.DeleteTrackedFile(wpath)) {
                verTracker_.SetState(wpath, 0, "");
                ++outDeletedCount;
            }
        }
    }
    if (outDeletedCount > 0) InvalidateRepoSizeCache();
    return outDeletedCount > 0;
}

CaptureResult WinSentryBackend::CaptureSnapshot(const std::string& path,
                                                bool recursive,
                                                size_t maxFiles,
                                                uint64_t maxFileBytes)
{
    CaptureResult out;
    if (path.empty() || maxFiles == 0) return out;

    std::wstring wpath = ToWide(path);
    for (auto& ch : wpath) {
        if (ch == L'/') ch = L'\\';
    }
    while (wpath.size() > 3 && wpath.back() == L'\\') {
        wpath.pop_back();
    }

    DWORD attr = GetFileAttributesW(wpath.c_str());
    if (attr == INVALID_FILE_ATTRIBUTES) {
        return out;
    }

    int maxVersions = 20;
    int rebaseKeep = 5;
    uint64_t cfgMaxFileMb = 100;
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        maxVersions = config_.maxVersions;
        rebaseKeep = config_.rebaseKeep;
        cfgMaxFileMb = config_.maxFileMb;
    }
    uint64_t effectiveMaxFileBytes = (cfgMaxFileMb > 0)
        ? (cfgMaxFileMb * 1024ULL * 1024ULL)
        : maxFileBytes;

    auto captureOneFile = [&](const std::wstring& filePath) {
        if (procTracker_.IsPathBlacklisted(filePath)) {
            out.skipped++;
            return;
        }
        WIN32_FILE_ATTRIBUTE_DATA fad = {};
        if (!GetFileAttributesExW(filePath.c_str(), GetFileExInfoStandard, &fad) ||
            (fad.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) {
            out.skipped++;
            return;
        }
        uint64_t fileSize = (static_cast<uint64_t>(fad.nFileSizeHigh) << 32) | fad.nFileSizeLow;
        if (effectiveMaxFileBytes > 0 && fileSize > effectiveMaxFileBytes) {
            out.skipped++;
            return;
        }

        std::string hash = ComputeFileHash(filePath);
        if (hash.empty() || !verTracker_.ShouldSnapshot(filePath, hash)) {
            out.skipped++;
            return;
        }

        FILETIME ft;
        GetSystemTimeAsFileTime(&ft);
        uint64_t nowTs = (static_cast<uint64_t>(ft.dwHighDateTime) << 32) | ft.dwLowDateTime;

        int prevVer = verTracker_.HasBaseFile(filePath)
            ? verTracker_.GetVersionCount(filePath) - 1
            : -1;
        auto si = store_.StoreSnapshot(filePath, nowTs, prevVer);
        if (si.version < 0) {
            out.skipped++;
            return;
        }

        verTracker_.RecordSnapshot(filePath, hash);
        int publishedVer = si.version;
        int vc = verTracker_.GetVersionCount(filePath);
        if (maxVersions > 0 && vc >= maxVersions) {
            if (store_.RebaseChain(filePath, vc - 1, rebaseKeep)) {
                verTracker_.ResetAfterRebase(filePath, rebaseKeep);
                publishedVer = rebaseKeep - 1;
            }
        }
        out.captured.push_back({ToUtf8(filePath), publishedVer, nowTs, si.fileSize});
    };

    if (!(attr & FILE_ATTRIBUTE_DIRECTORY)) {
        captureOneFile(wpath);
        return out;
    }

    if (!recursive) {
        if (!out.captured.empty()) OnSnapshotPersisted();
        return out;
    }

    auto shouldSkipDirName = [](const std::wstring& name) -> bool {
        return _wcsicmp(name.c_str(), L".git") == 0 ||
               _wcsicmp(name.c_str(), L"node_modules") == 0 ||
               _wcsicmp(name.c_str(), L"__pycache__") == 0 ||
               _wcsicmp(name.c_str(), L".venv") == 0 ||
               _wcsicmp(name.c_str(), L".cache") == 0 ||
               _wcsicmp(name.c_str(), L"Code Cache") == 0 ||
               _wcsicmp(name.c_str(), L"GPUCache") == 0;
    };

    std::error_code ec;
    auto opts = std::filesystem::directory_options::skip_permission_denied;
    std::filesystem::recursive_directory_iterator it(std::filesystem::path(wpath), opts, ec);
    std::filesystem::recursive_directory_iterator end;
    for (; !ec && it != end; it.increment(ec)) {
        if (out.captured.size() >= maxFiles) {
            out.truncated = true;
            break;
        }
        std::error_code stEc;
        if (it->is_symlink(stEc) || stEc) {
            if (it->is_directory(stEc)) it.disable_recursion_pending();
            continue;
        }
        if (it->is_directory(stEc)) {
            std::wstring dname = it->path().filename().wstring();
            std::wstring dpath = it->path().wstring();
            if (shouldSkipDirName(dname) || procTracker_.IsPathBlacklisted(dpath + L"\\*")) {
                it.disable_recursion_pending();
            }
            continue;
        }
        if (it->is_regular_file(stEc)) {
            captureOneFile(it->path().wstring());
        }
    }
    if (!out.captured.empty()) OnSnapshotPersisted();
    return out;
}

std::vector<TimelineEntry> WinSentryBackend::ListTimeline(size_t limit)
{
    std::vector<TimelineEntry> out;
    auto paths = store_.ListTrackedPaths();
    for (const auto& wpath : paths) {
        auto versions = store_.GetVersions(wpath);
        if (versions.empty()) continue;
        DWORD attr = GetFileAttributesW(wpath.c_str());
        bool exists = (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY));
        std::string utf8Path = ToUtf8(wpath);
        for (const auto& si : versions) {
            out.push_back({utf8Path, si.version, si.timestamp, si.fileSize, exists});
        }
    }
    std::sort(out.begin(), out.end(), [](const TimelineEntry& a, const TimelineEntry& b) {
        if (a.timestamp != b.timestamp) return a.timestamp > b.timestamp;
        if (a.version != b.version) return a.version > b.version;
        return a.path < b.path;
    });
    if (limit > 0 && out.size() > limit) {
        out.resize(limit);
    }
    return out;
}

void WinSentryBackend::CompactAutoBlacklistLocked()
{
    auto expandOne = [](const std::wstring& pat) -> std::wstring {
        AppConfig tmp;
        tmp.autoBlacklist = {pat};
        ExpandConfigEnvVars(tmp);
        return tmp.autoBlacklist.empty() ? pat : tmp.autoBlacklist[0];
    };

    // 先按大小写不敏感去重，同时清理历史拼写错误（如缺少闭合 % 的 %ProgramFiles(x86)\*）
    std::vector<std::wstring> uniq;
    uniq.reserve(config_.autoBlacklist.size());
    for (const auto& item : config_.autoBlacklist) {
        if (item.empty()) continue;
        std::wstring key = NormalizePathKey(item);
        if (key == L"%programfiles(x86)\\*") continue;
        bool dup = false;
        for (const auto& ex : uniq) {
            if (NormalizePathKey(ex) == key) {
                dup = true;
                break;
            }
        }
        if (!dup) uniq.push_back(item);
    }

    // 预展开所有规则，若某条非环境变量规则已被另一条更宽的通配符规则覆盖，则自动收敛移除
    std::vector<std::wstring> expanded;
    expanded.reserve(uniq.size());
    for (const auto& p : uniq) {
        expanded.push_back(NormalizePathKey(expandOne(p)));
    }

    std::vector<std::wstring> compacted;
    compacted.reserve(uniq.size());
    for (size_t i = 0; i < uniq.size(); ++i) {
        const std::wstring& rawB = uniq[i];
        const std::wstring& expB = expanded[i];
        bool subsumed = false;
        // 保留便携的 %ENV% 环境变量规则不被具体盘符规则误吞
        if (!rawB.empty() && rawB.front() != L'%') {
            for (size_t j = 0; j < uniq.size(); ++j) {
                if (i == j) continue;
                const std::wstring& expA = expanded[j];
                bool aHasWild = (expA.find(L'*') != std::wstring::npos || expA.find(L'?') != std::wstring::npos);
                if (!aHasWild) continue;
                if (MatchWildcard(expA, expB) && !MatchWildcard(expB, expA)) {
                    subsumed = true;
                    break;
                }
            }
        }
        if (!subsumed) {
            compacted.push_back(rawB);
        }
    }
    config_.autoBlacklist = std::move(compacted);
}

void WinSentryBackend::SyncBlacklistAndPersistLocked()
{
    CompactAutoBlacklistLocked();
    AppConfig expanded = config_;
    ExpandConfigEnvVars(expanded);
    procTracker_.LoadBlacklist(BuildEffectiveBlacklist(expanded));
    noiseDetector_.SetAllowlist(expanded.noiseAllowlist);
    if (!defaultConfigPath_.empty()) {
        SaveConfigToFile(defaultConfigPath_, config_);
    }
}

void WinSentryBackend::ApplyAutoMutedPattern(const std::wstring& pattern)
{
    if (pattern.empty()) return;
    std::lock_guard<std::mutex> lock(cfgMutex_);
    std::wstring normNew = NormalizePathKey(pattern);
    for (const auto& existing : config_.autoBlacklist) {
        if (NormalizePathKey(existing) == normNew) return;
    }
    // 若新规则是目录通配符 dir\*，顺带清理此前已写入的 dir\子项，避免 fssentry.ini 膨胀
    if (normNew.size() >= 2 && normNew.compare(normNew.size() - 2, 2, L"\\*") == 0) {
        std::wstring prefix = normNew.substr(0, normNew.size() - 1);
        config_.autoBlacklist.erase(
            std::remove_if(config_.autoBlacklist.begin(), config_.autoBlacklist.end(),
                [&](const std::wstring& existing) {
                    std::wstring ne = NormalizePathKey(existing);
                    return ne != normNew && ne.rfind(prefix, 0) == 0;
                }),
            config_.autoBlacklist.end());
    }
    config_.autoBlacklist.push_back(pattern);
    SyncBlacklistAndPersistLocked();
}

std::vector<NoiseCandidate> WinSentryBackend::ListNoiseCandidates()
{
    return noiseDetector_.ListCandidates();
}

bool WinSentryBackend::AcceptNoiseCandidate(const std::string& id,
                                            bool purgeSnapshots,
                                            std::string& outPattern)
{
    std::wstring pat;
    if (!noiseDetector_.AcceptCandidate(id, pat)) return false;
    outPattern = ToUtf8(pat);
    ApplyAutoMutedPattern(pat);

    if (purgeSnapshots) {
        for (const auto& tracked : store_.ListTrackedPaths()) {
            if (procTracker_.IsPathBlacklisted(tracked)) {
                store_.DeleteTrackedFile(tracked);
                verTracker_.SetState(tracked, 0, "");
            }
        }
        InvalidateRepoSizeCache();
    }
    return true;
}

bool WinSentryBackend::DismissNoiseCandidate(const std::string& id,
                                             std::string& outAllowPattern)
{
    std::wstring pat;
    if (!noiseDetector_.DismissCandidate(id, pat)) return false;
    outAllowPattern = ToUtf8(pat);

    std::lock_guard<std::mutex> lock(cfgMutex_);
    std::wstring normNew = NormalizePathKey(pat);
    bool exists = false;
    for (const auto& a : config_.noiseAllowlist) {
        if (NormalizePathKey(a) == normNew) {
            exists = true;
            break;
        }
    }
    if (!exists) {
        config_.noiseAllowlist.push_back(pat);
    }
    SyncBlacklistAndPersistLocked();
    return true;
}

bool WinSentryBackend::RevertAutoBlacklist(const std::string& pattern)
{
    std::wstring wpat = ToWide(pattern);
    std::wstring normTarget = NormalizePathKey(wpat);
    bool removed = false;
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        auto it = std::remove_if(config_.autoBlacklist.begin(), config_.autoBlacklist.end(),
            [&](const std::wstring& item) {
                return NormalizePathKey(item) == normTarget;
            });
        if (it != config_.autoBlacklist.end()) {
            config_.autoBlacklist.erase(it, config_.autoBlacklist.end());
            removed = true;
            SyncBlacklistAndPersistLocked();
        }
    }
    noiseDetector_.RevertPattern(wpat);
    return removed;
}

std::vector<std::string> WinSentryBackend::ListBlacklistPatterns()
{
    std::vector<std::string> out;
    std::lock_guard<std::mutex> lock(cfgMutex_);
    out.reserve(config_.autoBlacklist.size());
    for (const auto& pat : config_.autoBlacklist) {
        out.push_back(ToUtf8(pat));
    }
    return out;
}

bool WinSentryBackend::AddBlacklistPattern(const std::string& pattern,
                                           bool purgeSnapshots,
                                           size_t& outPurgedCount)
{
    outPurgedCount = 0;
    std::wstring wpat = ToWide(pattern);
    while (!wpat.empty() && (wpat.front() == L' ' || wpat.front() == L'\t')) wpat.erase(wpat.begin());
    while (!wpat.empty() && (wpat.back() == L' ' || wpat.back() == L'\t')) wpat.pop_back();
    if (wpat.empty()) return false;
    for (auto& ch : wpat) {
        if (ch == L'/') ch = L'\\';
    }

    // 若用户此前放行过同一路径，移除放行记录以便黑名单生效
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        std::wstring normNew = NormalizePathKey(wpat);
        config_.noiseAllowlist.erase(
            std::remove_if(config_.noiseAllowlist.begin(), config_.noiseAllowlist.end(),
                [&](const std::wstring& a) { return NormalizePathKey(a) == normNew; }),
            config_.noiseAllowlist.end());
    }

    ApplyAutoMutedPattern(wpat);

    if (purgeSnapshots) {
        std::wstring normPat = NormalizePathKey(wpat);
        for (const auto& tracked : store_.ListTrackedPaths()) {
            if (procTracker_.IsPathBlacklisted(tracked) || NormalizePathKey(tracked) == normPat) {
                if (store_.DeleteTrackedFile(tracked)) {
                    verTracker_.SetState(tracked, 0, "");
                    ++outPurgedCount;
                }
            }
        }
        if (outPurgedCount > 0) InvalidateRepoSizeCache();
    }
    return true;
}

bool WinSentryBackend::RegisterProcess(uint32_t pid,
                                       const std::string& label,
                                       bool includeChildren,
                                       size_t& outMonitoredCount)
{
    if (pid == 0) return false;
    if (!procTracker_.AddProcess(static_cast<DWORD>(pid), ToWide(label), includeChildren)) {
        return false;
    }
    // 立即展开该进程已有的子进程树
    if (includeChildren) {
        procTracker_.DiscoverRunningProcesses();
    }
    outMonitoredCount = procTracker_.GetMonitoredPids().size();
    return true;
}

bool WinSentryBackend::RegisterProcessByName(const std::string& processName,
                                             size_t& outMonitoredCount)
{
    if (processName.empty()) return false;
    std::wstring wname = ToWide(processName);
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        bool exists = false;
        for (const auto& existing : config_.processes) {
            if (_wcsicmp(existing.c_str(), wname.c_str()) == 0) {
                exists = true;
                break;
            }
        }
        if (!exists) {
            config_.processes.push_back(wname);
        }
        procTracker_.LoadWhitelist(config_.processes);
        if (!defaultConfigPath_.empty()) {
            SaveConfigToFile(defaultConfigPath_, config_);
        }
    }
    procTracker_.DiscoverRunningProcesses();
    outMonitoredCount = procTracker_.GetMonitoredPids().size();
    return true;
}

bool WinSentryBackend::UnregisterProcess(uint32_t pid, size_t& outMonitoredCount)
{
    if (pid == 0) return false;
    if (!procTracker_.IsMonitored(static_cast<DWORD>(pid))) {
        outMonitoredCount = procTracker_.GetMonitoredPids().size();
        return false;
    }
    procTracker_.RemoveProcess(static_cast<DWORD>(pid));
    outMonitoredCount = procTracker_.GetMonitoredPids().size();
    return true;
}

std::vector<uint32_t> WinSentryBackend::ListMonitoredPids()
{
    auto pids = procTracker_.GetMonitoredPids();
    std::vector<uint32_t> out;
    out.reserve(pids.size());
    for (DWORD pid : pids) {
        out.push_back(static_cast<uint32_t>(pid));
    }
    return out;
}

std::vector<MonitoredProcessInfo> WinSentryBackend::ListMonitoredProcesses()
{
    auto details = procTracker_.GetMonitoredProcessDetails();
    std::vector<MonitoredProcessInfo> out;
    out.reserve(details.size());
    for (const auto& d : details) {
        MonitoredProcessInfo info;
        info.pid = static_cast<uint32_t>(d.pid);
        info.parentPid = static_cast<uint32_t>(d.parentPid);
        info.name = ToUtf8(d.name);
        info.label = ToUtf8(d.label);
        info.isRoot = d.isRoot;
        out.push_back(std::move(info));
    }
    return out;
}

std::vector<MonitoredProcessInfo> WinSentryBackend::ListRunningProcesses()
{
    auto details = procTracker_.ListRunningUserProcesses();
    std::vector<MonitoredProcessInfo> out;
    out.reserve(details.size());
    for (const auto& d : details) {
        MonitoredProcessInfo info;
        info.pid = static_cast<uint32_t>(d.pid);
        info.parentPid = static_cast<uint32_t>(d.parentPid);
        info.name = ToUtf8(d.name);
        info.isRoot = d.isRoot;
        out.push_back(std::move(info));
    }
    return out;
}

} // namespace fssentry
