/// @file process_tracker.h
/// @brief 进程白名单、动态 PID 注册与子进程树追踪管理（线程安全 PID 过滤）
#pragma once

#include <atomic>
#include <cstdint>
#include <mutex>
#include <set>
#include <string>
#include <unordered_map>
#include <vector>
#include <windows.h>

namespace fssentry {

struct TrackedProcessDetail {
    DWORD pid = 0;
    DWORD parentPid = 0;
    std::wstring name;
    std::wstring label;
    bool isRoot = false;
};

class ProcessTracker {
public:
    void LoadWhitelist(const std::vector<std::wstring>& names);
    void LoadBlacklist(const std::vector<std::wstring>& patterns);
    void SetIgnoreGitRepos(bool ignore);
    bool IgnoreGitRepos() const;

    /// @brief 扫描当前运行进程，匹配白名单及动态根 PID 并递归展开其全部子孙进程，同时清理已退出 PID
    /// @param outRemovedPids 可选输出：本次被清理的已退出 PID 集合
    /// @return 新加入监控的 PID 集合
    std::set<DWORD> DiscoverRunningProcesses(std::set<DWORD>* outRemovedPids = nullptr);

    /// @brief 注册动态根 PID（例如由 DeepSeek Harness 插件上报），其子进程树也会自动纳入监控
    bool AddProcess(DWORD pid, const std::wstring& imagePath, bool includeChildren = true);

    /// @brief 取消某个 PID 的监控（含动态根登记）
    void RemoveProcess(DWORD pid);

    /// @brief ETW 实时进程创建回调：若父进程已受监控且允许继承，则立即将子进程加入监控
    /// @return 子进程被新纳入监控返回 true
    bool OnProcessCreated(DWORD parentPid, DWORD childPid);

    /// @brief ETW 实时进程退出回调：立即清理已退出 PID，防止 PID 复用误监控
    void OnProcessExited(DWORD pid);

    bool IsMonitored(DWORD pid) const;
    bool IsPathBlacklisted(const std::wstring& filePath) const;
    std::set<DWORD> GetMonitoredPids() const;
    std::vector<TrackedProcessDetail> GetMonitoredProcessDetails() const;
    /// @brief 枚举当前运行中的常见用户/开发程序（按程序名聚合，过滤底层 OS 噪声），供前端傻瓜式点选
    std::vector<TrackedProcessDetail> ListRunningUserProcesses() const;

private:
    mutable SRWLOCK lock_{SRWLOCK_INIT};
    std::vector<std::wstring> whitelist_;
    std::vector<std::wstring> blacklist_;
    std::set<DWORD> monitoredPids_;
    // 动态上报的根 PID -> 是否递归追踪其子进程树
    std::unordered_map<DWORD, bool> dynamicRoots_;
    std::unordered_map<DWORD, std::wstring> dynamicLabels_;
    // 禁止向子进程扩散的 PID 集合（当某个动态根显式设置 includeChildren=false 时）
    std::set<DWORD> noInheritPids_;
    // 记录每个受监控子孙进程所属的顶层根 PID（中间父进程退出时仍可归入原父程序树）
    std::unordered_map<DWORD, DWORD> rootOwnerMap_;

    std::atomic<bool> ignoreGitRepos_{false};
    mutable std::mutex gitCacheMutex_;
    mutable std::unordered_map<std::wstring, std::pair<bool, ULONGLONG>> gitDirCache_;

    bool IsInsideGitRepo(const std::wstring& filePath) const;
};

} // namespace fssentry
