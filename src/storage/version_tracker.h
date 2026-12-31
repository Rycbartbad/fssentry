/// @file version_tracker.h
/// @brief 内存态文件版本追踪器（线程安全 + 路径规范化 + hash 对比）
#pragma once

#include <mutex>
#include <string>
#include <unordered_map>

namespace fssentry {

struct VersionState {
    std::string lastHash;
    int versionCount = 0;
};

class VersionTracker {
public:
    /// @brief hash 变化或尚无基准文件时返回 true，表示需要快照
    bool ShouldSnapshot(const std::wstring& path, const std::string& newHash);

    /// @brief 记录已存储的快照（更新 hash + 递增版本号）
    void RecordSnapshot(const std::wstring& path,
                        const std::string& hash);

    int GetVersionCount(const std::wstring& path) const;
    bool HasBaseFile(const std::wstring& path) const;

    /// @brief Rebase 后重置版本计数
    /// @param path     文件路径
    /// @param newCount 新的版本号（keep 值）
    void ResetAfterRebase(const std::wstring& path, int newCount);

    /// @brief 设置文件的状态（用于从磁盘恢复）
    /// @param path      文件路径
    /// @param vc        版本数
    /// @param hash      最新快照的 hash
    void SetState(const std::wstring& path, int vc, const std::string& hash);

    /// @brief 清空内存态版本缓存（切换快照仓库时调用）
    void Clear();

    /// @brief 规范化路径键（统一反斜杠与小写，适配 Windows 大小写不敏感）
    static std::wstring NormalizeKey(const std::wstring& path);

private:
    VersionState& GetOrCreateLocked(const std::wstring& normalizedKey);
    mutable std::mutex mutex_;
    std::unordered_map<std::wstring, VersionState> files_;
};

} // namespace fssentry
