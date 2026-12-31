/// @file win_service.cpp
/// @brief Windows 服务安装、卸载与 SCM 托管实现

#include "daemon/win_service.h"

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winsvc.h>

#include <atomic>
#include <sstream>
#include <vector>

namespace fssentry {

namespace {

std::function<int(std::atomic<bool>&)> g_serviceRunner;
SERVICE_STATUS_HANDLE                  g_statusHandle = nullptr;
SERVICE_STATUS                         g_serviceStatus = {};
std::atomic<bool>                      g_serviceRunning{true};

static std::wstring ResolveAbsolutePath(const std::wstring& input)
{
    if (input.empty()) return {};
    DWORD needed = GetFullPathNameW(input.c_str(), 0, nullptr, nullptr);
    if (needed == 0) return input;
    std::wstring out(needed, L'\0');
    DWORD len = GetFullPathNameW(input.c_str(), needed, &out[0], nullptr);
    if (len == 0) return input;
    out.resize(len);
    return out;
}

static std::string FormatWin32ErrorUtf8(const char* action, DWORD err)
{
    std::ostringstream oss;
    oss << action << " failed (Win32 error " << err << ")";
    return oss.str();
}

static void ReportServiceStatus(DWORD currentState, DWORD win32ExitCode, DWORD waitHintMs)
{
    static DWORD s_checkPoint = 1;
    g_serviceStatus.dwServiceType = SERVICE_WIN32_OWN_PROCESS;
    g_serviceStatus.dwCurrentState = currentState;
    g_serviceStatus.dwWin32ExitCode = win32ExitCode;
    g_serviceStatus.dwWaitHint = waitHintMs;

    if (currentState == SERVICE_START_PENDING) {
        g_serviceStatus.dwControlsAccepted = 0;
    } else {
        g_serviceStatus.dwControlsAccepted = SERVICE_ACCEPT_STOP | SERVICE_ACCEPT_SHUTDOWN;
    }

    if (currentState == SERVICE_RUNNING || currentState == SERVICE_STOPPED) {
        g_serviceStatus.dwCheckPoint = 0;
    } else {
        g_serviceStatus.dwCheckPoint = s_checkPoint++;
    }

    if (g_statusHandle) {
        SetServiceStatus(g_statusHandle, &g_serviceStatus);
    }
}

static DWORD WINAPI ServiceCtrlHandlerEx(DWORD ctrlCode, DWORD /*eventType*/,
                                         LPVOID /*eventData*/, LPVOID /*context*/)
{
    switch (ctrlCode) {
        case SERVICE_CONTROL_STOP:
        case SERVICE_CONTROL_SHUTDOWN:
            ReportServiceStatus(SERVICE_STOP_PENDING, NO_ERROR, 5000);
            g_serviceRunning = false;
            return NO_ERROR;
        case SERVICE_CONTROL_INTERROGATE:
            return NO_ERROR;
        default:
            return ERROR_CALL_NOT_IMPLEMENTED;
    }
}

static void WINAPI ServiceMain(DWORD /*argc*/, LPWSTR* /*argv*/)
{
    g_serviceRunning = true;
    g_statusHandle = RegisterServiceCtrlHandlerExW(kWindowsServiceName, ServiceCtrlHandlerEx, nullptr);
    if (!g_statusHandle) {
        return;
    }

    ReportServiceStatus(SERVICE_START_PENDING, NO_ERROR, 5000);
    ReportServiceStatus(SERVICE_RUNNING, NO_ERROR, 0);

    int exitCode = 0;
    if (g_serviceRunner) {
        exitCode = g_serviceRunner(g_serviceRunning);
    }

    ReportServiceStatus(SERVICE_STOPPED, exitCode == 0 ? NO_ERROR : ERROR_SERVICE_SPECIFIC_ERROR, 0);
}

} // anonymous namespace

std::wstring BuildServiceCommandLine(const std::wstring& exePath,
                                     const std::wstring& configPath,
                                     const std::wstring& pipeOverride)
{
    std::wstring cmd = L"\"" + exePath + L"\" --service";
    if (!configPath.empty()) {
        cmd += L" --config \"" + configPath + L"\"";
    }
    if (!pipeOverride.empty()) {
        cmd += L" --pipe \"" + pipeOverride + L"\"";
    }
    return cmd;
}

bool InstallWindowsService(const std::wstring& configPath,
                           const std::wstring& pipeOverride,
                           std::string& outError)
{
    wchar_t exeBuf[MAX_PATH] = {};
    DWORD exeLen = GetModuleFileNameW(nullptr, exeBuf, MAX_PATH);
    if (exeLen == 0 || exeLen >= MAX_PATH) {
        outError = FormatWin32ErrorUtf8("GetModuleFileNameW", GetLastError());
        return false;
    }

    std::wstring resolvedCfg = ResolveAbsolutePath(configPath);
    std::wstring binPath = BuildServiceCommandLine(std::wstring(exeBuf, exeLen),
                                                   resolvedCfg, pipeOverride);

    SC_HANDLE hScm = OpenSCManagerW(nullptr, nullptr, SC_MANAGER_CREATE_SERVICE);
    if (!hScm) {
        outError = FormatWin32ErrorUtf8("OpenSCManagerW", GetLastError());
        return false;
    }

    SC_HANDLE hSvc = CreateServiceW(
        hScm,
        kWindowsServiceName,
        kWindowsServiceDisplayName,
        SERVICE_ALL_ACCESS,
        SERVICE_WIN32_OWN_PROCESS,
        SERVICE_AUTO_START,
        SERVICE_ERROR_NORMAL,
        binPath.c_str(),
        nullptr,
        nullptr,
        nullptr,
        nullptr, // LocalSystem
        nullptr
    );

    if (!hSvc) {
        DWORD err = GetLastError();
        if (err == ERROR_SERVICE_EXISTS) {
            // 若服务已存在，更新其启动命令行与配置
            hSvc = OpenServiceW(hScm, kWindowsServiceName, SERVICE_CHANGE_CONFIG);
            if (!hSvc) {
                outError = FormatWin32ErrorUtf8("OpenServiceW", GetLastError());
                CloseServiceHandle(hScm);
                return false;
            }
            if (!ChangeServiceConfigW(hSvc, SERVICE_WIN32_OWN_PROCESS, SERVICE_AUTO_START,
                                      SERVICE_ERROR_NORMAL, binPath.c_str(),
                                      nullptr, nullptr, nullptr, nullptr, nullptr,
                                      kWindowsServiceDisplayName)) {
                outError = FormatWin32ErrorUtf8("ChangeServiceConfigW", GetLastError());
                CloseServiceHandle(hSvc);
                CloseServiceHandle(hScm);
                return false;
            }
        } else {
            outError = FormatWin32ErrorUtf8("CreateServiceW", err);
            CloseServiceHandle(hScm);
            return false;
        }
    }

    SERVICE_DESCRIPTIONW desc = {};
    desc.lpDescription = const_cast<LPWSTR>(kWindowsServiceDescription);
    ChangeServiceConfig2W(hSvc, SERVICE_CONFIG_DESCRIPTION, &desc);

    // 配置崩溃后自动重启（延迟 5 秒）
    SC_ACTION actions[3] = {
        { SC_ACTION_RESTART, 5000 },
        { SC_ACTION_RESTART, 5000 },
        { SC_ACTION_NONE,    0    }
    };
    SERVICE_FAILURE_ACTIONSW sfa = {};
    sfa.dwResetPeriod = 86400;
    sfa.cActions = 3;
    sfa.lpsaActions = actions;
    ChangeServiceConfig2W(hSvc, SERVICE_CONFIG_FAILURE_ACTIONS, &sfa);

    CloseServiceHandle(hSvc);
    CloseServiceHandle(hScm);
    return true;
}

bool UninstallWindowsService(std::string& outError)
{
    SC_HANDLE hScm = OpenSCManagerW(nullptr, nullptr, SC_MANAGER_CONNECT);
    if (!hScm) {
        outError = FormatWin32ErrorUtf8("OpenSCManagerW", GetLastError());
        return false;
    }

    SC_HANDLE hSvc = OpenServiceW(hScm, kWindowsServiceName,
                                  SERVICE_STOP | SERVICE_QUERY_STATUS | DELETE);
    if (!hSvc) {
        outError = FormatWin32ErrorUtf8("OpenServiceW", GetLastError());
        CloseServiceHandle(hScm);
        return false;
    }

    SERVICE_STATUS status = {};
    if (QueryServiceStatus(hSvc, &status) && status.dwCurrentState != SERVICE_STOPPED) {
        ControlService(hSvc, SERVICE_CONTROL_STOP, &status);
        for (int i = 0; i < 50; ++i) {
            Sleep(200);
            if (!QueryServiceStatus(hSvc, &status) || status.dwCurrentState == SERVICE_STOPPED) {
                break;
            }
        }
    }

    BOOL deleted = DeleteService(hSvc);
    DWORD err = deleted ? ERROR_SUCCESS : GetLastError();
    CloseServiceHandle(hSvc);
    CloseServiceHandle(hScm);

    if (!deleted) {
        outError = FormatWin32ErrorUtf8("DeleteService", err);
        return false;
    }
    return true;
}

bool RunAsWindowsService(std::function<int(std::atomic<bool>& runningFlag)> runner,
                         std::string& outError)
{
    g_serviceRunner = std::move(runner);
    wchar_t svcName[] = L"fssentryd";
    SERVICE_TABLE_ENTRYW table[] = {
        { svcName, ServiceMain },
        { nullptr, nullptr }
    };
    if (!StartServiceCtrlDispatcherW(table)) {
        outError = FormatWin32ErrorUtf8("StartServiceCtrlDispatcherW", GetLastError());
        return false;
    }
    return true;
}

} // namespace fssentry
