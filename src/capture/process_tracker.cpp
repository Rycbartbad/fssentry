/// @file process_tracker.cpp
/// @brief 进程白名单、动态根 PID 与子进程树追踪 —— Toolhelp32 快照 + ETW 实时继承

#include "capture/process_tracker.h"
#include "common/path_utils.h"

#include <algorithm>
#include <deque>
#include <string>
#include <tlhelp32.h>
#include <unordered_map>

namespace fssentry {

namespace {

struct SrwSharedGuard {
    SRWLOCK& lock;
    explicit SrwSharedGuard(SRWLOCK& l) : lock(l) { AcquireSRWLockShared(&lock); }
    ~SrwSharedGuard() { ReleaseSRWLockShared(&lock); }
    SrwSharedGuard(const SrwSharedGuard&) = delete;
    SrwSharedGuard& operator=(const SrwSharedGuard&) = delete;
};

struct SrwExclusiveGuard {
    SRWLOCK& lock;
    explicit SrwExclusiveGuard(SRWLOCK& l) : lock(l) { AcquireSRWLockExclusive(&lock); }
    ~SrwExclusiveGuard() { ReleaseSRWLockExclusive(&lock); }
    SrwExclusiveGuard(const SrwExclusiveGuard&) = delete;
    SrwExclusiveGuard& operator=(const SrwExclusiveGuard&) = delete;
};

} // anonymous namespace

void ProcessTracker::LoadWhitelist(const std::vector<std::wstring>& names)
{
    SrwExclusiveGuard guard(lock_);
    whitelist_ = names;
}

void ProcessTracker::LoadBlacklist(const std::vector<std::wstring>& patterns)
{
    std::vector<std::wstring> normalized;
    normalized.reserve(patterns.size());
    for (const auto& p : patterns) {
        std::wstring pat = p;
        for (auto& ch : pat) {
            if (ch == L'/') ch = L'\\';
        }
        normalized.push_back(std::move(pat));
    }
    SrwExclusiveGuard guard(lock_);
    blacklist_ = std::move(normalized);
}

void ProcessTracker::SetIgnoreGitRepos(bool ignore)
{
    ignoreGitRepos_.store(ignore);
    std::lock_guard<std::mutex> lk(gitCacheMutex_);
    gitDirCache_.clear();
}

bool ProcessTracker::IgnoreGitRepos() const
{
    return ignoreGitRepos_.load();
}

bool ProcessTracker::IsInsideGitRepo(const std::wstring& filePath) const
{
    if (filePath.empty()) return false;
    std::wstring clean = filePath;
    for (auto& ch : clean) {
        if (ch == L'/') ch = L'\\';
    }
    if (clean.size() >= 2 && clean.compare(clean.size() - 2, 2, L"\\*") == 0) {
        clean.erase(clean.size() - 2);
    }
    while (clean.size() > 3 && clean.back() == L'\\') {
        clean.pop_back();
    }

    // 取父目录作为缓存键（若本身已是目录也覆盖其自身与祖先）
    std::wstring dir = clean;
    DWORD selfAttr = GetFileAttributesW(clean.c_str());
    if (selfAttr == INVALID_FILE_ATTRIBUTES || !(selfAttr & FILE_ATTRIBUTE_DIRECTORY)) {
        auto slash = clean.find_last_of(L'\\');
        if (slash == std::wstring::npos || slash < 2) return false;
        dir = clean.substr(0, slash);
    }

    std::wstring dirKey = NormalizePathKey(dir);
    ULONGLONG now = GetTickCount64();
    {
        std::lock_guard<std::mutex> lk(gitCacheMutex_);
        auto it = gitDirCache_.find(dirKey);
        if (it != gitDirCache_.end() && (now - it->second.second) < 15000ULL) {
            return it->second.first;
        }
    }

    bool inGit = false;
    std::wstring cur = dir;
    while (cur.size() >= 2) {
        std::wstring probe = (cur.back() == L'\\') ? (cur + L".git") : (cur + L"\\.git");
        if (GetFileAttributesW(probe.c_str()) != INVALID_FILE_ATTRIBUTES) {
            inGit = true;
            break;
        }
        if (cur.size() <= 3 && cur[1] == L':') break;
        auto slash = cur.find_last_of(L'\\');
        if (slash == std::wstring::npos || slash < 2) break;
        if (slash == 2 && cur[1] == L':') {
            cur = cur.substr(0, 3);
        } else {
            cur = cur.substr(0, slash);
        }
    }

    {
        std::lock_guard<std::mutex> lk(gitCacheMutex_);
        if (gitDirCache_.size() > 2048) {
            gitDirCache_.clear();
        }
        gitDirCache_[dirKey] = {inGit, now};
    }
    return inGit;
}

bool ProcessTracker::IsPathBlacklisted(const std::wstring& filePath) const
{
    {
        SrwSharedGuard guard(lock_);
        for (const auto& bp : blacklist_) {
            if (MatchWildcard(bp, filePath)) return true;
        }
    }
    if (ignoreGitRepos_.load()) {
        return IsInsideGitRepo(filePath);
    }
    return false;
}

std::set<DWORD> ProcessTracker::DiscoverRunningProcesses(std::set<DWORD>* outRemovedPids)
{
    std::vector<std::wstring> wlCopy;
    std::unordered_map<DWORD, bool> dynCopy;
    {
        SrwSharedGuard guard(lock_);
        wlCopy = whitelist_;
        dynCopy = dynamicRoots_;
    }

    std::set<DWORD> alivePids;
    std::unordered_map<DWORD, std::vector<DWORD>> parentToChildren;
    std::vector<DWORD> whitelistMatches;

    HANDLE hSnap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (hSnap == INVALID_HANDLE_VALUE) return {};

    PROCESSENTRY32W pe = { sizeof(pe) };
    if (Process32FirstW(hSnap, &pe)) {
        do {
            DWORD pid = pe.th32ProcessID;
            DWORD ppid = pe.th32ParentProcessID;
            alivePids.insert(pid);
            if (ppid != 0 && ppid != pid) {
                parentToChildren[ppid].push_back(pid);
            }
            for (const auto& wl : wlCopy) {
                if (_wcsicmp(pe.szExeFile, wl.c_str()) == 0) {
                    whitelistMatches.push_back(pid);
                    break;
                }
            }
        } while (Process32NextW(hSnap, &pe));
    }
    CloseHandle(hSnap);

    // 收集所有应纳入监控的根进程（白名单匹配 + 存活的动态根 PID），并按子进程树做 BFS 展开
    std::set<DWORD> targetPids;
    std::deque<DWORD> bfs;

    for (DWORD pid : whitelistMatches) {
        if (targetPids.insert(pid).second) {
            bfs.push_back(pid);
        }
    }
    for (const auto& kv : dynCopy) {
        DWORD pid = kv.first;
        bool inherit = kv.second;
        if (alivePids.find(pid) == alivePids.end()) continue;
        if (targetPids.insert(pid).second && inherit) {
            bfs.push_back(pid);
        }
    }

    while (!bfs.empty()) {
        DWORD cur = bfs.front();
        bfs.pop_front();
        auto it = parentToChildren.find(cur);
        if (it == parentToChildren.end()) continue;
        for (DWORD child : it->second) {
            if (targetPids.insert(child).second) {
                bfs.push_back(child);
            }
        }
    }

    std::set<DWORD> newPids;
    {
        SrwExclusiveGuard guard(lock_);
        // 清理已退出进程的动态根与监控 PID，避免 Windows 复用 PID 后误监控无关进程
        for (auto it = dynamicRoots_.begin(); it != dynamicRoots_.end(); ) {
            if (alivePids.find(it->first) == alivePids.end()) {
                noInheritPids_.erase(it->first);
                dynamicLabels_.erase(it->first);
                it = dynamicRoots_.erase(it);
            } else {
                ++it;
            }
        }
        for (auto it = monitoredPids_.begin(); it != monitoredPids_.end(); ) {
            if (alivePids.find(*it) == alivePids.end()) {
                if (outRemovedPids) outRemovedPids->insert(*it);
                noInheritPids_.erase(*it);
                rootOwnerMap_.erase(*it);
                it = monitoredPids_.erase(it);
            } else {
                ++it;
            }
        }
        // 为白名单及动态根补记自身归属
        for (DWORD rootPid : targetPids) {
            if (rootOwnerMap_.find(rootPid) == rootOwnerMap_.end()) {
                rootOwnerMap_[rootPid] = rootPid;
            }
        }
        // 将已监控但允许继承的现有 PID 的后代也一并补齐
        std::deque<DWORD> existingBfs;
        for (DWORD pid : monitoredPids_) {
            if (noInheritPids_.find(pid) == noInheritPids_.end()) {
                existingBfs.push_back(pid);
            }
        }
        while (!existingBfs.empty()) {
            DWORD cur = existingBfs.front();
            existingBfs.pop_front();
            DWORD owner = rootOwnerMap_.count(cur) ? rootOwnerMap_[cur] : cur;
            auto it = parentToChildren.find(cur);
            if (it == parentToChildren.end()) continue;
            for (DWORD child : it->second) {
                if (rootOwnerMap_.find(child) == rootOwnerMap_.end()) {
                    rootOwnerMap_[child] = owner;
                }
                if (targetPids.insert(child).second) {
                    existingBfs.push_back(child);
                }
            }
        }

        for (DWORD pid : targetPids) {
            if (monitoredPids_.insert(pid).second) {
                newPids.insert(pid);
            }
        }
    }
    return newPids;
}

bool ProcessTracker::AddProcess(DWORD pid, const std::wstring& label, bool includeChildren)
{
    if (pid == 0) return false;
    SrwExclusiveGuard guard(lock_);
    dynamicRoots_[pid] = includeChildren;
    if (!label.empty()) {
        dynamicLabels_[pid] = label;
    }
    if (includeChildren) {
        noInheritPids_.erase(pid);
    } else {
        noInheritPids_.insert(pid);
    }
    monitoredPids_.insert(pid);
    if (rootOwnerMap_.find(pid) == rootOwnerMap_.end()) {
        rootOwnerMap_[pid] = pid;
    }
    return true;
}

void ProcessTracker::RemoveProcess(DWORD pid)
{
    SrwExclusiveGuard guard(lock_);
    dynamicRoots_.erase(pid);
    dynamicLabels_.erase(pid);
    noInheritPids_.erase(pid);
    rootOwnerMap_.erase(pid);
    monitoredPids_.erase(pid);
}

bool ProcessTracker::OnProcessCreated(DWORD parentPid, DWORD childPid)
{
    if (parentPid == 0 || childPid == 0 || parentPid == childPid) return false;
    SrwExclusiveGuard guard(lock_);
    if (monitoredPids_.find(parentPid) == monitoredPids_.end()) return false;
    if (noInheritPids_.find(parentPid) != noInheritPids_.end()) return false;
    DWORD owner = rootOwnerMap_.count(parentPid) ? rootOwnerMap_[parentPid] : parentPid;
    rootOwnerMap_[childPid] = owner;
    return monitoredPids_.insert(childPid).second;
}

void ProcessTracker::OnProcessExited(DWORD pid)
{
    if (pid == 0) return;
    SrwExclusiveGuard guard(lock_);
    dynamicRoots_.erase(pid);
    dynamicLabels_.erase(pid);
    noInheritPids_.erase(pid);
    rootOwnerMap_.erase(pid);
    monitoredPids_.erase(pid);
}

bool ProcessTracker::IsMonitored(DWORD pid) const
{
    SrwSharedGuard guard(lock_);
    return monitoredPids_.find(pid) != monitoredPids_.end();
}

std::set<DWORD> ProcessTracker::GetMonitoredPids() const
{
    SrwSharedGuard guard(lock_);
    return monitoredPids_;
}

std::vector<TrackedProcessDetail> ProcessTracker::GetMonitoredProcessDetails() const
{
    std::set<DWORD> pids;
    std::unordered_map<DWORD, bool> dynRoots;
    std::unordered_map<DWORD, std::wstring> labels;
    std::unordered_map<DWORD, DWORD> owners;
    {
        SrwSharedGuard guard(lock_);
        pids = monitoredPids_;
        dynRoots = dynamicRoots_;
        labels = dynamicLabels_;
        owners = rootOwnerMap_;
    }
    if (pids.empty()) return {};

    bool snapOk = false;
    std::unordered_map<DWORD, std::pair<DWORD, std::wstring>> liveInfo;
    HANDLE hSnap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (hSnap != INVALID_HANDLE_VALUE) {
        snapOk = true;
        PROCESSENTRY32W pe = { sizeof(pe) };
        if (Process32FirstW(hSnap, &pe)) {
            do {
                if (pids.find(pe.th32ProcessID) != pids.end()) {
                    liveInfo[pe.th32ProcessID] = { pe.th32ParentProcessID, pe.szExeFile };
                }
            } while (Process32NextW(hSnap, &pe));
        }
        CloseHandle(hSnap);
    }

    std::vector<TrackedProcessDetail> out;
    out.reserve(pids.size());
    for (DWORD pid : pids) {
        auto lit = liveInfo.find(pid);
        // 跳过已退出但尚未收到 ETW 退出事件的僵尸 PID，防止 UI 出现孤立的「进程 PID」
        if (snapOk && lit == liveInfo.end()) continue;

        TrackedProcessDetail d;
        d.pid = pid;
        if (lit != liveInfo.end()) {
            d.parentPid = lit->second.first;
            d.name = lit->second.second;
        }
        // 若直接父进程已退出（例如中间 shell 退出），向上归入仍存活的原始根进程
        if (d.parentPid == 0 || liveInfo.find(d.parentPid) == liveInfo.end()) {
            auto oit = owners.find(pid);
            if (oit != owners.end() && oit->second != pid && liveInfo.find(oit->second) != liveInfo.end()) {
                d.parentPid = oit->second;
            }
        }
        auto lbit = labels.find(pid);
        if (lbit != labels.end()) {
            d.label = lbit->second;
        }
        d.isRoot = (dynRoots.find(pid) != dynRoots.end()) ||
                   (d.parentPid == 0 || liveInfo.find(d.parentPid) == liveInfo.end());
        out.push_back(std::move(d));
    }
    return out;
}

std::vector<TrackedProcessDetail> ProcessTracker::ListRunningUserProcesses() const
{
    std::set<DWORD> monitored;
    {
        SrwSharedGuard guard(lock_);
        monitored = monitoredPids_;
    }

    static const std::set<std::wstring> kOsSkip = {
        L"system", L"registry", L"memory compression", L"secure system",
        L"smss.exe", L"csrss.exe", L"wininit.exe", L"services.exe", L"lsass.exe",
        L"lsaIso.exe", L"svchost.exe", L"fontdrvhost.exe", L"dwm.exe",
        L"winlogon.exe", L"sihost.exe", L"taskhostw.exe", L"ctfmon.exe",
        L"runtimebroker.exe", L"searchindexer.exe", L"searchhost.exe",
        L"startmenuexperiencehost.exe", L"shellexperiencehost.exe",
        L"textinputhost.exe", L"applicationframehost.exe", L"dllhost.exe",
        L"conhost.exe", L"spoolsv.exe", L"audiodg.exe", L"wmiprvse.exe",
        L"msmpeng.exe", L"nissrv.exe", L"securityhealthservice.exe",
        L"aggregatorhost.exe", L"dashost.exe", L"smartscreen.exe",
        L"systemsettings.exe", L"lockapp.exe", L"backgroundtaskhost.exe",
        L"fssentryd.exe", L"fssentry-cli.exe"
    };

    HANDLE hSnap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (hSnap == INVALID_HANDLE_VALUE) return {};

    // 按程序名去重聚合（小写键），保留代表 PID 及是否已受监控
    std::unordered_map<std::wstring, TrackedProcessDetail> byName;
    PROCESSENTRY32W pe = { sizeof(pe) };
    if (Process32FirstW(hSnap, &pe)) {
        do {
            if (pe.th32ProcessID <= 4) continue;
            std::wstring exe = pe.szExeFile;
            if (exe.empty()) continue;
            std::wstring low = exe;
            for (auto& ch : low) {
                if (ch >= L'A' && ch <= L'Z') ch = static_cast<wchar_t>(ch - L'A' + L'a');
            }
            if (kOsSkip.find(low) != kOsSkip.end()) continue;

            bool isMon = (monitored.find(pe.th32ProcessID) != monitored.end());
            auto it = byName.find(low);
            if (it == byName.end()) {
                TrackedProcessDetail d;
                d.pid = pe.th32ProcessID;
                d.parentPid = pe.th32ParentProcessID;
                d.name = exe;
                d.isRoot = isMon; // 复用 isRoot 表示“当前是否已在监控中”
                byName.emplace(low, std::move(d));
            } else if (isMon) {
                it->second.isRoot = true;
            }
        } while (Process32NextW(hSnap, &pe));
    }
    CloseHandle(hSnap);

    std::vector<TrackedProcessDetail> out;
    out.reserve(byName.size());
    for (auto& kv : byName) {
        out.push_back(std::move(kv.second));
    }
    std::sort(out.begin(), out.end(), [](const TrackedProcessDetail& a, const TrackedProcessDetail& b) {
        if (a.isRoot != b.isRoot) return a.isRoot > b.isRoot;
        return _wcsicmp(a.name.c_str(), b.name.c_str()) < 0;
    });
    return out;
}

} // namespace fssentry
