/// @file path_utils.h
/// @brief 路径规范化、虚拟路径映射、通配符匹配与命令行参数解析
#pragma once

#include <string>
#include <vector>

namespace fssentry {

/// @brief 统一路径分隔符为反斜杠并转为小写，去除非根路径末尾反斜杠
std::wstring NormalizePathKey(const std::wstring& path);

/// @brief 完整路径转快照相对路径，去掉盘符冒号并统一反斜杠
std::wstring PathToRel(const std::wstring& fullPath);

/// @brief 快照相对路径恢复为带盘符冒号的完整路径
std::wstring RelToFull(const std::wstring& relPath);

/// @brief 绝对路径转虚拟路径
std::wstring ToVirt(const std::wstring& path);

/// @brief 虚拟路径转绝对路径
std::wstring FromVirt(const std::wstring& path);

/// @brief 大小写不敏感通配符匹配，支持 * 与 ?
bool MatchWildcard(const std::wstring& pattern, const std::wstring& str);

/// @brief 命令行参数拆分，支持双引号包裹带空格路径
std::vector<std::wstring> ParseCommandLine(const std::wstring& cmd);

} // namespace fssentry
