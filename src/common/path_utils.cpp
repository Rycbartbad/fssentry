/// @file path_utils.cpp
/// @brief 路径规范化、虚拟路径映射、通配符匹配与命令行参数解析实现

#include "common/path_utils.h"

#include <cwctype>

namespace fssentry {

std::wstring NormalizePathKey(const std::wstring& path)
{
    std::wstring key;
    key.reserve(path.size());
    for (wchar_t ch : path) {
        if (ch == L'/') ch = L'\\';
        key.push_back(static_cast<wchar_t>(std::towlower(ch)));
    }
    while (key.size() > 3 && key.back() == L'\\') {
        key.pop_back();
    }
    return key;
}

std::wstring PathToRel(const std::wstring& fullPath)
{
    std::wstring rel;
    rel.reserve(fullPath.size());
    for (size_t i = 0; i < fullPath.size(); ++i) {
        if (i == 1 && fullPath[i] == L':') continue;
        if (fullPath[i] == L'/') rel.push_back(L'\\');
        else rel.push_back(fullPath[i]);
    }
    return rel;
}

std::wstring RelToFull(const std::wstring& relPath)
{
    if (relPath.size() < 2) return relPath;
    if (relPath[1] == L':') return relPath;
    std::wstring full;
    full.reserve(relPath.size() + 1);
    full.push_back(relPath[0]);
    full.push_back(L':');
    full.append(relPath.begin() + 1, relPath.end());
    return full;
}

std::wstring ToVirt(const std::wstring& path)
{
    return PathToRel(path);
}

std::wstring FromVirt(const std::wstring& path)
{
    if (path.empty()) return path;
    if (path.size() >= 2 && path[1] == L':') return path;
    std::wstring full;
    full.reserve(path.size() + 1);
    full.push_back(path[0]);
    full.push_back(L':');
    full.append(path.begin() + 1, path.end());
    return full;
}

bool MatchWildcard(const std::wstring& pattern, const std::wstring& str)
{
    size_t pi = 0, si = 0;
    size_t starPi = std::wstring::npos, starSi = 0;
    while (si < str.size()) {
        if (pi < pattern.size() &&
            (pattern[pi] == L'?' || std::towlower(pattern[pi]) == std::towlower(str[si]))) {
            ++pi;
            ++si;
        } else if (pi < pattern.size() && pattern[pi] == L'*') {
            starPi = pi;
            starSi = si;
            ++pi;
        } else if (starPi != std::wstring::npos) {
            pi = starPi + 1;
            si = ++starSi;
        } else {
            return false;
        }
    }
    while (pi < pattern.size() && pattern[pi] == L'*') ++pi;
    return pi == pattern.size();
}

std::vector<std::wstring> ParseCommandLine(const std::wstring& cmd)
{
    std::vector<std::wstring> parts;
    std::wstring current;
    bool inQuotes = false;
    bool hasToken = false;

    for (size_t i = 0; i < cmd.size(); ++i) {
        wchar_t ch = cmd[i];
        if (ch == L'"') {
            inQuotes = !inQuotes;
            hasToken = true;
        } else if (!inQuotes && (ch == L' ' || ch == L'\t')) {
            if (hasToken) {
                parts.push_back(std::move(current));
                current.clear();
                hasToken = false;
            }
        } else {
            current.push_back(ch);
            hasToken = true;
        }
    }
    if (hasToken) {
        parts.push_back(std::move(current));
    }
    return parts;
}

} // namespace fssentry
