/// @file fs_utils.h
/// @brief 基于 std::filesystem 的目录创建、递归复制与递归删除工具
#pragma once

#include <string>

namespace fssentry {

/// @brief 递归创建目录
bool EnsureDir(const std::wstring& path);

/// @brief 递归删除目录及其全部内容
bool RemoveDirRecursive(const std::wstring& dir);

/// @brief 递归复制目录内容到目标目录
bool CopyDirRecursive(const std::wstring& src, const std::wstring& dst);

/// @brief 检查路径是否为已存在的目录
bool DirExists(const std::wstring& path);

} // namespace fssentry
