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
}

ServiceStatus WinSentryBackend::GetStatus()
{
    ServiceStatus st;
    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        st.repoPath    = ToUtf8(config_.repoPath);
        st.maxVersions = config_.maxVersions;
        st.rebaseKeep  = config_.rebaseKeep;
    }
    st.trackedFiles = store_.ListTrackedPaths().size();
    st.monitoredProcesses = ListMonitoredProcesses();
    st.monitoredPids.reserve(st.monitoredProcesses.size());
    for (const auto& p : st.monitoredProcesses) {
        st.monitoredPids.push_back(p.pid);
    }
    return st;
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
    procTracker_.DiscoverRunningProcesses();
    noiseDetector_.SetConfig(expanded.noise);
    noiseDetector_.SetAllowlist(expanded.noiseAllowlist);

    {
        std::lock_guard<std::mutex> lock(cfgMutex_);
        config_ = std::move(next);
        outProcessCount = config_.processes.size();
    }
    return true;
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
    return store_.DeleteBranch(ToWide(path), branch);
}

bool WinSentryBackend::DeleteTrackedFile(const std::string& path)
{
    std::wstring wpath = ToWide(path);
    if (!store_.DeleteTrackedFile(wpath)) return false;
    verTracker_.SetState(wpath, 0, "");
    return true;
}

void WinSentryBackend::SyncBlacklistAndPersistLocked()
{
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
