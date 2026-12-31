/// @file fs_utils.cpp
/// @brief 基于 std::filesystem 的目录操作实现

#include "common/fs_utils.h"

#include <filesystem>
#include <system_error>

namespace fs = std::filesystem;

namespace fssentry {

bool EnsureDir(const std::wstring& path)
{
    if (path.empty()) return false;
    std::error_code ec;
    fs::path p(path);
    if (fs::is_directory(p, ec)) return true;
    fs::create_directories(p, ec);
    return !ec;
}

bool RemoveDirRecursive(const std::wstring& dir)
{
    if (dir.empty()) return false;
    std::error_code ec;
    fs::path p(dir);
    if (!fs::exists(p, ec)) return false;
    fs::remove_all(p, ec);
    return !ec;
}

bool CopyDirRecursive(const std::wstring& src, const std::wstring& dst)
{
    std::error_code ec;
    fs::path srcPath(src);
    fs::path dstPath(dst);
    if (!fs::is_directory(srcPath, ec)) return false;
    fs::create_directories(dstPath, ec);
    if (ec) return false;
    fs::copy(srcPath, dstPath,
             fs::copy_options::recursive | fs::copy_options::overwrite_existing,
             ec);
    return !ec;
}

bool DirExists(const std::wstring& path)
{
    if (path.empty()) return false;
    std::error_code ec;
    return fs::is_directory(fs::path(path), ec);
}

} // namespace fssentry
