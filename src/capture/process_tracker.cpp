/// @file process_tracker.cpp
/// @brief 进程白名单、动态根 PID 与子进程树追踪 —— Toolhelp32 快照 + ETW 实时继承

#include "capture/process_tracker.h"
#include "common/path_utils.h"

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

bool ProcessTracker::IsPathBlacklisted(const std::wstring& filePath) const
{
    SrwSharedGuard guard(lock_);
    for (const auto& bp : blacklist_) {
        if (MatchWildcard(bp, filePath)) return true;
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
                it = dynamicRoots_.erase(it);
            } else {
                ++it;
            }
        }
        for (auto it = monitoredPids_.begin(); it != monitoredPids_.end(); ) {
            if (alivePids.find(*it) == alivePids.end()) {
                if (outRemovedPids) outRemovedPids->insert(*it);
                noInheritPids_.erase(*it);
                it = monitoredPids_.erase(it);
            } else {
                ++it;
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
            auto it = parentToChildren.find(cur);
            if (it == parentToChildren.end()) continue;
            for (DWORD child : it->second) {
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

bool ProcessTracker::AddProcess(DWORD pid, const std::wstring& /*imagePath*/, bool includeChildren)
{
    if (pid == 0) return false;
    SrwExclusiveGuard guard(lock_);
    dynamicRoots_[pid] = includeChildren;
    if (includeChildren) {
        noInheritPids_.erase(pid);
    } else {
        noInheritPids_.insert(pid);
    }
    monitoredPids_.insert(pid);
    return true;
}

void ProcessTracker::RemoveProcess(DWORD pid)
{
    SrwExclusiveGuard guard(lock_);
    dynamicRoots_.erase(pid);
    noInheritPids_.erase(pid);
    monitoredPids_.erase(pid);
}

bool ProcessTracker::OnProcessCreated(DWORD parentPid, DWORD childPid)
{
    if (parentPid == 0 || childPid == 0 || parentPid == childPid) return false;
    SrwExclusiveGuard guard(lock_);
    if (monitoredPids_.find(parentPid) == monitoredPids_.end()) return false;
    if (noInheritPids_.find(parentPid) != noInheritPids_.end()) return false;
    return monitoredPids_.insert(childPid).second;
}

void ProcessTracker::OnProcessExited(DWORD pid)
{
    if (pid == 0) return;
    SrwExclusiveGuard guard(lock_);
    dynamicRoots_.erase(pid);
    noInheritPids_.erase(pid);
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

} // namespace fssentry
