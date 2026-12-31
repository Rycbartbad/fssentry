/// @file encoding.h
/// @brief UTF-8 与 UTF-16 宽字符串转换工具
#pragma once

#include <string>

namespace fssentry {

/// @brief UTF-8 窄字符串转宽字符串
std::wstring ToWide(const std::string& utf8);

/// @brief 宽字符串转 UTF-8 窄字符串
std::string ToUtf8(const std::wstring& wide);

/// @brief 兼容旧名称的窄字符串转换别名
inline std::string narrow(const std::wstring& wide) {
    return ToUtf8(wide);
}

} // namespace fssentry
