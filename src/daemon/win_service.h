/// @file win_service.h
/// @brief Windows 服务安装、卸载与 SCM 托管运行支持（fssentryd --service / --install-service / --uninstall-service）
#pragma once

#include <atomic>
#include <functional>
#include <string>

namespace fssentry {

inline constexpr wchar_t kWindowsServiceName[]        = L"fssentryd";
inline constexpr wchar_t kWindowsServiceDisplayName[] = L"fssentry File System Sentry Daemon";
inline constexpr wchar_t kWindowsServiceDescription[] =
    L"ETW kernel file I/O monitor and incremental snapshot daemon for AI coding agents (e.g. DeepSeek Harness).";

/// @brief 构造供 SCM 注册使用的带引号服务启动命令行（纯函数，便于单元测试）
std::wstring BuildServiceCommandLine(const std::wstring& exePath,
                                     const std::wstring& configPath,
                                     const std::wstring& pipeOverride);

/// @brief 将当前 fssentryd 可执行文件注册为开机自启 Windows 服务（需要管理员权限）
bool InstallWindowsService(const std::wstring& configPath,
                           const std::wstring& pipeOverride,
                           std::string& outError);

/// @brief 停止并卸载 fssentryd Windows 服务（需要管理员权限）
bool UninstallWindowsService(std::string& outError);

/// @brief 由 Windows SCM 启动托管服务生命周期；runner 在独立主逻辑中轮询 runningFlag 直至收到停止信号
bool RunAsWindowsService(std::function<int(std::atomic<bool>& runningFlag)> runner,
                         std::string& outError);

} // namespace fssentry
