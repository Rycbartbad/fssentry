/// @file config.cpp
/// @brief 外部配置文件解析与序列化实现（零第三方依赖 INI 解析器，无硬编码黑名单）

#include "app/config.h"
#include "common/encoding.h"
#include "common/path_utils.h"

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

#include <algorithm>
#include <cctype>
#include <fstream>
#include <sstream>
#include <unordered_set>

namespace fssentry {

namespace {

static std::string Trim(const std::string& s)
{
    size_t start = 0;
    while (start < s.size() && std::isspace(static_cast<unsigned char>(s[start]))) ++start;
    size_t end = s.size();
    while (end > start && std::isspace(static_cast<unsigned char>(s[end - 1]))) --end;
    return s.substr(start, end - start);
}

static std::string ToLowerAscii(std::string s)
{
    for (char& ch : s) {
        ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    }
    return s;
}

static std::wstring ExpandOneEnv(const std::wstring& input)
{
#ifdef _WIN32
    DWORD needed = ExpandEnvironmentStringsW(input.c_str(), nullptr, 0);
    if (needed == 0) return input;
    std::wstring buf(static_cast<size_t>(needed), L'\0');
    DWORD written = ExpandEnvironmentStringsW(input.c_str(), &buf[0], needed);
    if (written == 0) return input;
    while (!buf.empty() && buf.back() == L'\0') buf.pop_back();
    return buf;
#else
    return input;
#endif
}

static std::vector<std::pair<std::wstring, std::wstring>> GetDefaultEnvTable()
{
    std::vector<std::pair<std::wstring, std::wstring>> table;
#ifdef _WIN32
    const wchar_t* vars[] = {
        L"LOCALAPPDATA",
        L"APPDATA",
        L"USERPROFILE",
        L"ProgramData",
        L"ProgramFiles(x86)",
        L"ProgramFiles",
        L"SystemRoot"
    };
    for (const wchar_t* v : vars) {
        wchar_t buf[MAX_PATH] = {};
        DWORD len = GetEnvironmentVariableW(v, buf, MAX_PATH);
        if (len > 0 && len < MAX_PATH) {
            table.emplace_back(std::wstring(L"%") + v + L"%", std::wstring(buf, len));
        }
    }
#endif
    return table;
}

} // anonymous namespace

AppConfig LoadDefaultConfig()
{
    AppConfig cfg;
    cfg.repoPath    = L"%ProgramData%\\fssentry\\repo";
    cfg.maxVersions = 20;
    cfg.rebaseKeep  = 5;
    cfg.maxRepoMb   = 1024;
    cfg.maxAgeDays  = 14;
    cfg.maxFileMb   = 100;
    cfg.ignoreGitRepos = false;
    cfg.pipeName    = L"\\\\.\\pipe\\fssentry";
    cfg.runtimeFile = L"%ProgramData%\\fssentry\\runtime.json";
    cfg.noise       = NoiseConfig{};
    // 无任何硬编码进程列表或静态黑名单，完全由外部 fssentry.ini 与自动噪声引擎驱动
    return cfg;
}

bool ParseConfigText(const std::string& utf8Text, AppConfig& out)
{
    std::istringstream iss(utf8Text);
    std::string line;
    std::string section;
    bool replacedProcesses = false;
    bool replacedAutoBlacklist = false;
    bool replacedAllowlist = false;

    while (std::getline(iss, line)) {
        if (line.size() >= 3 &&
            static_cast<unsigned char>(line[0]) == 0xEF &&
            static_cast<unsigned char>(line[1]) == 0xBB &&
            static_cast<unsigned char>(line[2]) == 0xBF) {
            line.erase(0, 3);
        }

        std::string trimmed = Trim(line);
        if (trimmed.empty() || trimmed[0] == '#' || trimmed[0] == ';') {
            continue;
        }

        if (trimmed.front() == '[' && trimmed.back() == ']') {
            section = ToLowerAscii(Trim(trimmed.substr(1, trimmed.size() - 2)));
            continue;
        }

        if (section == "general") {
            auto eq = trimmed.find('=');
            if (eq == std::string::npos) continue;
            std::string key = ToLowerAscii(Trim(trimmed.substr(0, eq)));
            std::string val = Trim(trimmed.substr(eq + 1));
            if (key == "repo_path" && !val.empty()) {
                out.repoPath = ToWide(val);
            } else if (key == "max_versions") {
                try {
                    int v = std::stoi(val);
                    if (v >= 0) out.maxVersions = v;
                } catch (...) {}
            } else if (key == "rebase_keep") {
                try {
                    int v = std::stoi(val);
                    if (v >= 1) out.rebaseKeep = v;
                } catch (...) {}
            } else if (key == "max_repo_mb") {
                try {
                    long long v = std::stoll(val);
                    if (v >= 0) out.maxRepoMb = static_cast<uint64_t>(v);
                } catch (...) {}
            } else if (key == "max_age_days") {
                try {
                    int v = std::stoi(val);
                    if (v >= 0) out.maxAgeDays = v;
                } catch (...) {}
            } else if (key == "max_file_mb") {
                try {
                    long long v = std::stoll(val);
                    if (v >= 0) out.maxFileMb = static_cast<uint64_t>(v);
                } catch (...) {}
            } else if (key == "ignore_git_repos") {
                std::string lv = ToLowerAscii(val);
                out.ignoreGitRepos = (lv == "true" || lv == "1" || lv == "yes" || lv == "on");
            }
        } else if (section == "daemon") {
            auto eq = trimmed.find('=');
            if (eq == std::string::npos) continue;
            std::string key = ToLowerAscii(Trim(trimmed.substr(0, eq)));
            std::string val = Trim(trimmed.substr(eq + 1));
            if (key == "pipe_name" && !val.empty()) {
                out.pipeName = ToWide(val);
            } else if (key == "runtime_file" && !val.empty()) {
                out.runtimeFile = ToWide(val);
            }
        } else if (section == "noise") {
            auto eq = trimmed.find('=');
            if (eq == std::string::npos) continue;
            std::string key = ToLowerAscii(Trim(trimmed.substr(0, eq)));
            std::string val = Trim(trimmed.substr(eq + 1));
            if (key == "mode") {
                std::string m = ToLowerAscii(val);
                if (m == "suggest" || m == "auto" || m == "off") {
                    out.noise.mode = m;
                }
            } else if (key == "suggest_threshold") {
                try { out.noise.suggestThreshold = std::stoi(val); } catch (...) {}
            } else if (key == "auto_threshold") {
                try { out.noise.autoThreshold = std::stoi(val); } catch (...) {}
            } else if (key == "ephemeral_sec") {
                try { int v = std::stoi(val); if (v >= 1) out.noise.ephemeralSec = v; } catch (...) {}
            } else if (key == "survival_sec") {
                try { int v = std::stoi(val); if (v >= 1) out.noise.survivalSec = v; } catch (...) {}
            } else if (key == "dir_merge_threshold") {
                try { int v = std::stoi(val); if (v >= 2) out.noise.dirMergeThreshold = v; } catch (...) {}
            }
        } else if (section == "processes") {
            if (!replacedProcesses) {
                out.processes.clear();
                replacedProcesses = true;
            }
            out.processes.push_back(ToWide(trimmed));
        } else if (section == "auto_blacklist" || section == "blacklist") {
            // 兼容旧配置中的 [blacklist]，统一汇入 autoBlacklist
            if (!replacedAutoBlacklist) {
                out.autoBlacklist.clear();
                replacedAutoBlacklist = true;
            }
            out.autoBlacklist.push_back(ToWide(trimmed));
        } else if (section == "noise_allowlist") {
            if (!replacedAllowlist) {
                out.noiseAllowlist.clear();
                replacedAllowlist = true;
            }
            out.noiseAllowlist.push_back(ToWide(trimmed));
        }
    }
    return true;
}

std::string SerializeConfigText(const AppConfig& cfg)
{
    std::ostringstream oss;
    oss << "# fssentry 配置文件\n"
        << "# 启动时通过 --config <路径> 指定，或放置在可执行文件同目录自动加载\n\n";

    oss << "[general]\n"
        << "repo_path = " << ToUtf8(cfg.repoPath) << "\n"
        << "max_versions = " << cfg.maxVersions << "\n"
        << "rebase_keep = " << cfg.rebaseKeep << "\n"
        << "max_repo_mb = " << cfg.maxRepoMb << "\n"
        << "max_age_days = " << cfg.maxAgeDays << "\n"
        << "max_file_mb = " << cfg.maxFileMb << "\n"
        << "ignore_git_repos = " << (cfg.ignoreGitRepos ? "true" : "false") << "\n\n";

    oss << "[daemon]\n"
        << "pipe_name = " << ToUtf8(cfg.pipeName) << "\n"
        << "runtime_file = " << ToUtf8(cfg.runtimeFile) << "\n\n";

    oss << "[noise]\n"
        << "mode = " << cfg.noise.mode << "\n"
        << "suggest_threshold = " << cfg.noise.suggestThreshold << "\n"
        << "auto_threshold = " << cfg.noise.autoThreshold << "\n"
        << "ephemeral_sec = " << cfg.noise.ephemeralSec << "\n"
        << "survival_sec = " << cfg.noise.survivalSec << "\n"
        << "dir_merge_threshold = " << cfg.noise.dirMergeThreshold << "\n\n";

    oss << "[processes]\n";
    for (const auto& p : cfg.processes) {
        oss << ToUtf8(p) << "\n";
    }
    oss << "\n[auto_blacklist]\n";
    for (const auto& ab : cfg.autoBlacklist) {
        oss << ToUtf8(ab) << "\n";
    }
    oss << "\n[noise_allowlist]\n";
    for (const auto& al : cfg.noiseAllowlist) {
        oss << ToUtf8(al) << "\n";
    }
    return oss.str();
}

bool LoadConfigFromFile(const std::wstring& filePath, AppConfig& out)
{
#ifdef _WIN32
    std::ifstream f(filePath, std::ios::binary);
#else
    std::ifstream f(ToUtf8(filePath), std::ios::binary);
#endif
    if (!f) return false;
    std::ostringstream oss;
    oss << f.rdbuf();
    return ParseConfigText(oss.str(), out);
}

bool SaveConfigToFile(const std::wstring& filePath, const AppConfig& cfg)
{
    std::string content = SerializeConfigText(cfg);
#ifdef _WIN32
    std::wstring tmpPath = filePath + L".tmp";
    {
        std::ofstream f(tmpPath, std::ios::binary | std::ios::trunc);
        if (!f) return false;
        f.write(content.data(), static_cast<std::streamsize>(content.size()));
        if (!f.good()) return false;
    }
    if (!MoveFileExW(tmpPath.c_str(), filePath.c_str(),
                     MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        DeleteFileW(tmpPath.c_str());
        return false;
    }
    return true;
#else
    std::ofstream f(ToUtf8(filePath), std::ios::binary | std::ios::trunc);
    if (!f) return false;
    f.write(content.data(), static_cast<std::streamsize>(content.size()));
    return f.good();
#endif
}

void ExpandConfigEnvVars(AppConfig& cfg)
{
    cfg.repoPath    = ExpandOneEnv(cfg.repoPath);
    cfg.runtimeFile = ExpandOneEnv(cfg.runtimeFile);
    for (auto& pat : cfg.autoBlacklist) {
        pat = ExpandOneEnv(pat);
    }
    for (auto& pat : cfg.noiseAllowlist) {
        pat = ExpandOneEnv(pat);
    }
}

std::wstring CollapseEnvVars(const std::wstring& path,
                             const std::vector<std::pair<std::wstring, std::wstring>>& envTable)
{
    auto table = envTable.empty() ? GetDefaultEnvTable() : envTable;
    std::sort(table.begin(), table.end(), [](const auto& a, const auto& b) {
        return a.second.size() > b.second.size();
    });

    std::wstring normPath = NormalizePathKey(path);
    for (const auto& kv : table) {
        if (kv.second.empty()) continue;
        std::wstring normVal = NormalizePathKey(kv.second);
        while (!normVal.empty() && normVal.back() == L'\\') normVal.pop_back();
        if (normVal.empty()) continue;

        if (normPath.size() >= normVal.size() &&
            normPath.compare(0, normVal.size(), normVal) == 0 &&
            (normPath.size() == normVal.size() || normPath[normVal.size()] == L'\\')) {
            return kv.first + path.substr(normVal.size());
        }
    }
    return path;
}

std::vector<std::wstring> BuildEffectiveBlacklist(const AppConfig& cfg)
{
    std::vector<std::wstring> combined;
    combined.reserve(cfg.autoBlacklist.size() + 2);
    std::unordered_set<std::wstring> seen;

    auto addItem = [&](const std::wstring& item) {
        if (item.empty()) return;
        std::wstring key = NormalizePathKey(item);
        if (seen.insert(key).second) {
            combined.push_back(item);
        }
    };

    // 仅自动注入自身快照仓库与运行期发现文件，防止自监控递归死循环
    if (!cfg.repoPath.empty()) {
        addItem(cfg.repoPath + L"*");
    }
    if (!cfg.runtimeFile.empty()) {
        addItem(cfg.runtimeFile);
    }
    for (const auto& item : cfg.autoBlacklist) {
        addItem(item);
    }
    return combined;
}

} // namespace fssentry
