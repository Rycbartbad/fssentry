/// @file encoding.cpp
/// @brief UTF-8 与 UTF-16 宽字符串转换实现

#include "common/encoding.h"

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

namespace fssentry {

std::wstring ToWide(const std::string& utf8)
{
    if (utf8.empty()) return {};
#ifdef _WIN32
    int len = MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), -1, nullptr, 0);
    if (len <= 0) return {};
    std::wstring wide(static_cast<size_t>(len), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), -1, &wide[0], len);
    while (!wide.empty() && wide.back() == L'\0') wide.pop_back();
    return wide;
#else
    return std::wstring(utf8.begin(), utf8.end());
#endif
}

std::string ToUtf8(const std::wstring& wide)
{
    if (wide.empty()) return {};
#ifdef _WIN32
    int len = WideCharToMultiByte(CP_UTF8, 0, wide.c_str(), -1, nullptr, 0, nullptr, nullptr);
    if (len <= 0) return {};
    std::string utf8(static_cast<size_t>(len), '\0');
    WideCharToMultiByte(CP_UTF8, 0, wide.c_str(), -1, &utf8[0], len, nullptr, nullptr);
    while (!utf8.empty() && utf8.back() == '\0') utf8.pop_back();
    return utf8;
#else
    return std::string(wide.begin(), wide.end());
#endif
}

} // namespace fssentry
