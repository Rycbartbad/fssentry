/// @file version_tracker.cpp
/// @brief 内存态文件版本追踪器 —— 线程安全 + 路径规范化 + hash 对比

#include "storage/version_tracker.h"
#include "common/path_utils.h"

namespace fssentry {

std::wstring VersionTracker::NormalizeKey(const std::wstring& path)
{
    return NormalizePathKey(path);
}

VersionState& VersionTracker::GetOrCreateLocked(const std::wstring& normalizedKey)
{
    auto it = files_.find(normalizedKey);
    if (it != files_.end()) return it->second;
    auto newIt = files_.emplace(normalizedKey, VersionState{}).first;
    return newIt->second;
}

bool VersionTracker::ShouldSnapshot(const std::wstring& path,
                                    const std::string& newHash)
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto& st = GetOrCreateLocked(NormalizeKey(path));
    if (st.versionCount == 0) return true;
    if (st.lastHash != newHash) return true;
    return false;
}

void VersionTracker::RecordSnapshot(const std::wstring& path,
                                    const std::string& hash)
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto& st = GetOrCreateLocked(NormalizeKey(path));
    st.lastHash = hash;
    ++st.versionCount;
}

int VersionTracker::GetVersionCount(const std::wstring& path) const
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = files_.find(NormalizeKey(path));
    return it != files_.end() ? it->second.versionCount : 0;
}

bool VersionTracker::HasBaseFile(const std::wstring& path) const
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = files_.find(NormalizeKey(path));
    return it != files_.end() && it->second.versionCount > 0;
}

void VersionTracker::ResetAfterRebase(const std::wstring& path, int newCount)
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = files_.find(NormalizeKey(path));
    if (it != files_.end()) it->second.versionCount = newCount;
}

void VersionTracker::SetState(const std::wstring& path, int vc, const std::string& hash)
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto& st = GetOrCreateLocked(NormalizeKey(path));
    st.versionCount = vc;
    st.lastHash     = hash;
}

void VersionTracker::Clear()
{
    std::lock_guard<std::mutex> lock(mutex_);
    files_.clear();
}

} // namespace fssentry
