/// @file config.h
/// @brief 外部配置文件加载、序列化与默认配置管理
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace fssentry {

struct NoiseConfig {
    std::string mode = "auto";      // "auto" | "suggest" | "off"
    int suggestThreshold = 40;
    int autoThreshold = 75;
    int ephemeralSec = 5;
    int survivalSec = 30;
    int dirMergeThreshold = 5;
};

struct AppConfig {
    std::wstring repoPath = L"%ProgramData%\\fssentry\\repo";
    int maxVersions = 20;
    int rebaseKeep  = 5;
    uint64_t maxRepoMb = 1024;      // 0 = 不限制；默认 1024 MB（超出后自动淘汰至 80%）
    int maxAgeDays     = 14;        // 0 = 不限制；默认 14 天过期淘汰
    uint64_t maxFileMb = 100;       // 0 = 不限制；默认单文件 100 MB（超限跳过快照）
    bool ignoreGitRepos = false;    // true = 忽略所有包含 .git 标记的 Git 仓库工作区文件

    std::wstring pipeName    = L"\\\\.\\pipe\\fssentry";
    std::wstring runtimeFile = L"%ProgramData%\\fssentry\\runtime.json";

    NoiseConfig noise;

    std::vector<std::wstring> processes;
    std::vector<std::wstring> autoBlacklist;
    std::vector<std::wstring> noiseAllowlist;
};

/// @brief 返回最小空配置（无任何硬编码第三方进程或黑名单）
AppConfig LoadDefaultConfig();

/// @brief 从 INI 文本解析配置，覆盖 out 中对应项
bool ParseConfigText(const std::string& utf8Text, AppConfig& out);

/// @brief 将配置序列化为可读 INI 文本
std::string SerializeConfigText(const AppConfig& cfg);

/// @brief 从指定文件加载配置，失败时保留默认配置并返回 false
bool LoadConfigFromFile(const std::wstring& filePath, AppConfig& out);

/// @brief 将配置原子写回指定文件
bool SaveConfigToFile(const std::wstring& filePath, const AppConfig& cfg);

/// @brief 展开配置中的 Windows 环境变量（如 %USERPROFILE%、%ProgramData%）
void ExpandConfigEnvVars(AppConfig& cfg);

/// @brief 将具体路径前缀反归一化为环境变量形式（跨平台可注入测试环境表）
std::wstring CollapseEnvVars(const std::wstring& path,
                             const std::vector<std::pair<std::wstring, std::wstring>>& envTable = {});

/// @brief 生成实际生效黑名单（自动黑名单 + 自身仓库/运行期文件防递归保护）
std::vector<std::wstring> BuildEffectiveBlacklist(const AppConfig& cfg);

} // namespace fssentry
