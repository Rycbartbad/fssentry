/// @file main.cpp
/// @brief fssentry — ETW 内核文件 I/O 监控 + 异步快照版本化

#include "app/config.h"
#include "app/snapshot_worker.h"
#include "capture/etw_capture.h"
#include "capture/process_tracker.h"
#include "cli/cli.h"
#include "common/encoding.h"
#include "common/path_utils.h"
#include "storage/hash.h"
#include "storage/snapshot_store.h"
#include "storage/version_tracker.h"

#include <algorithm>
#include <conio.h>
#include <cwchar>
#include <cwctype>
#include <iostream>
#include <map>
#include <mutex>
#include <queue>
#include <set>
#include <shellapi.h>
#include <string>
#include <unordered_set>
#include <vector>

using namespace fssentry;

static SRWLOCK               g_queueLock = SRWLOCK_INIT;
static std::queue<EventInfo> g_eventQueue;
static std::wstring          g_virtDir;
static bool                  g_monitor = false;

static bool EnablePrivileges()
{
    HANDLE hToken = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(),
            TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &hToken))
        return false;

    auto enablePriv = [&](const wchar_t* name) {
        LUID luid;
        if (LookupPrivilegeValueW(nullptr, name, &luid)) {
            TOKEN_PRIVILEGES tp = { 1, {{luid, SE_PRIVILEGE_ENABLED}} };
            AdjustTokenPrivileges(hToken, FALSE, &tp, 0, nullptr, nullptr);
        }
    };
    enablePriv(L"SeSystemProfilePrivilege");
    enablePriv(L"SeDebugPrivilege");
    CloseHandle(hToken);
    return true;
}

static std::wstring GetExeDirectory()
{
    wchar_t exePath[MAX_PATH] = {};
    GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    std::wstring path(exePath);
    auto pos = path.find_last_of(L"\\/");
    return pos == std::wstring::npos ? L"" : path.substr(0, pos);
}

int main()
{
    bool noWtRelaunch = false;
    std::wstring configPath;
    {
        int argc = 0;
        LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
        for (int i = 1; i < argc; ++i) {
            if (wcscmp(argv[i], L"--no-wt") == 0) {
                noWtRelaunch = true;
            } else if (wcscmp(argv[i], L"--config") == 0 && i + 1 < argc) {
                configPath = argv[++i];
            }
        }
        LocalFree(argv);
    }

    if (!noWtRelaunch && GetEnvironmentVariableW(L"WT_SESSION", nullptr, 0) == 0) {
        wchar_t exePath[MAX_PATH], cwd[MAX_PATH];
        GetModuleFileNameW(nullptr, exePath, MAX_PATH);
        GetCurrentDirectoryW(MAX_PATH, cwd);

        std::wstring extraArgs = L"--no-wt";
        if (!configPath.empty()) {
            extraArgs += L" --config \"" + configPath + L"\"";
        }
        std::wstring args = L"-w 0 -d \"" + std::wstring(cwd) + L"\" -- \""
                          + std::wstring(exePath) + L"\" " + extraArgs;

        FreeConsole();
        ShellExecuteW(nullptr, L"open", L"wt.exe", args.c_str(), nullptr, SW_SHOW);
        return 0;
    }

    SetConsoleOutputCP(CP_UTF8);
    SetConsoleCP(CP_UTF8);

    HANDLE hOut = GetStdHandle(STD_OUTPUT_HANDLE);
    if (hOut != INVALID_HANDLE_VALUE && hOut != nullptr) {
        DWORD mode = 0;
        if (GetConsoleMode(hOut, &mode))
            SetConsoleMode(hOut, mode | ENABLE_VIRTUAL_TERMINAL_PROCESSING);
    }

    // 加载配置：优先 --config，其次 exe 同目录 fssentry.ini，最后内置默认配置
    AppConfig cfg = LoadDefaultConfig();
    bool loadedExternal = false;
    if (!configPath.empty()) {
        loadedExternal = LoadConfigFromFile(configPath, cfg);
        if (!loadedExternal) {
            std::cout << "警告: 无法加载配置文件 " << narrow(configPath)
                      << "，已回退至内置默认配置" << std::endl;
        }
    } else {
        std::wstring defaultIni = GetExeDirectory() + L"\\fssentry.ini";
        if (GetFileAttributesW(defaultIni.c_str()) != INVALID_FILE_ATTRIBUTES) {
            loadedExternal = LoadConfigFromFile(defaultIni, cfg);
        }
    }
    ExpandConfigEnvVars(cfg);

    if (cfg.processes.empty()) {
        std::cout << "警告: 未配置任何监控进程（[processes] 为空），"
                  << "请使用 --config 指定 fssentry.ini 或将其放置在可执行文件同目录"
                  << std::endl;
    }

    EnablePrivileges();

    ProcessTracker tracker;
    tracker.LoadWhitelist(cfg.processes);
    tracker.LoadBlacklist(BuildEffectiveBlacklist(cfg));
    tracker.DiscoverRunningProcesses();

    SnapshotStore store(cfg.repoPath);
    VersionTracker verTracker;

    // 从已有快照恢复版本计数与 lastHash
    auto tracked = store.ListTrackedPaths();
    for (const auto& p : tracked) {
        auto versions = store.GetVersions(p);
        int vc = static_cast<int>(versions.size());
        std::string hash;
        if (vc > 0) {
            wchar_t tmpDir[MAX_PATH] = {};
            GetTempPathW(MAX_PATH, tmpDir);
            std::wstring tmpPath = std::wstring(tmpDir) + L"fssentry_recover_"
                                 + std::to_wstring(GetCurrentProcessId()) + L".tmp";
            if (store.ReconstructVersion(p, versions.back().version, tmpPath)) {
                hash = ComputeFileHash(tmpPath);
                DeleteFileW(tmpPath.c_str());
            }
        }
        verTracker.SetState(p, vc, hash);
    }

    std::cout << "\n仓库路径: " << narrow(cfg.repoPath)
              << (loadedExternal ? " [已加载外部配置]" : " [默认配置]")
              << "\n" << std::endl;

    SnapshotWorker snapshotWorker(store, verTracker, cfg.maxVersions, cfg.rebaseKeep);
    snapshotWorker.Start();

    EventCoalescer coalescer([](const EventInfo& ev) {
        AcquireSRWLockExclusive(&g_queueLock);
        g_eventQueue.push(ev);
        ReleaseSRWLockExclusive(&g_queueLock);
    });

    std::mutex writtenMutex;
    std::unordered_set<std::wstring> writtenPaths;

    EtwCapture capture;
    capture.SetEventCallback([&](const EventInfo& info) {
        // 跳过 Name 事件
        if (info.opcode == 0 || info.opcode == 32 || info.opcode == 35) return;

        // 仅对实际写入/修改（68/69/71）及写脏句柄关闭（65/66）投递快照，避免只读文件 Close 产生噪声
        bool shouldSnapshot = false;
        if (info.opcode == 68 || info.opcode == 69 || info.opcode == 70 || info.opcode == 71) {
            std::wstring key = NormalizePathKey(info.path);
            {
                std::lock_guard<std::mutex> lk(writtenMutex);
                if (writtenPaths.size() > 8192) writtenPaths.clear();
                writtenPaths.insert(std::move(key));
            }
            shouldSnapshot = true;
        } else if (info.opcode == 65 || info.opcode == 66) {
            std::wstring key = NormalizePathKey(info.path);
            std::lock_guard<std::mutex> lk(writtenMutex);
            auto it = writtenPaths.find(key);
            if (it != writtenPaths.end()) {
                writtenPaths.erase(it);
                shouldSnapshot = true;
            }
        }
        if (shouldSnapshot) {
            snapshotWorker.Enqueue(info.path, info.timestamp);
        }

        coalescer.Push(info);
    });

    if (!capture.Start(tracker)) {
        snapshotWorker.Stop();
        std::cout << "启动 ETW 监控失败 (错误码: " << capture.LastError() << ")" << std::endl;
        return 1;
    }

    std::cout << "开始监控... 输入 'help' 查看可用命令\n" << std::endl;

    std::wstring cmdBuf;
    bool running = true;
    std::cout << "> " << std::flush;

    std::vector<std::wstring> history;
    size_t histIdx = 0, cursorPos = 0;
    HANDLE hCon = GetStdHandle(STD_OUTPUT_HANDLE);
    auto fullRedraw = [&]() {
        std::wstring prompt = g_virtDir.empty() ? L">" : FromVirt(g_virtDir) + L">";
        std::wstring fullLine = prompt + L" " + cmdBuf;
        CONSOLE_SCREEN_BUFFER_INFO csbi;
        GetConsoleScreenBufferInfo(hCon, &csbi);
        SHORT y = csbi.dwCursorPosition.Y;
        DWORD written;
        WriteConsoleOutputCharacterW(hCon, fullLine.c_str(),
            static_cast<DWORD>(fullLine.size()), {0, y}, &written);
        if (fullLine.size() < static_cast<size_t>(csbi.dwSize.X)) {
            FillConsoleOutputCharacterW(hCon, L' ',
                csbi.dwSize.X - static_cast<DWORD>(fullLine.size()),
                {static_cast<SHORT>(fullLine.size()), y}, &written);
        }
        SetConsoleCursorPosition(hCon, {static_cast<SHORT>(prompt.size() + 1 + cursorPos), y});
    };
    auto cursorTo = [&]() {
        std::wstring prompt = g_virtDir.empty() ? L">" : FromVirt(g_virtDir) + L">";
        CONSOLE_SCREEN_BUFFER_INFO csbi;
        GetConsoleScreenBufferInfo(hCon, &csbi);
        SetConsoleCursorPosition(hCon, {static_cast<SHORT>(prompt.size() + 1 + cursorPos), csbi.dwCursorPosition.Y});
    };

    CommandRegistry reg;
    RegisterBuiltinCommands(reg);

    while (running) {
        if (_kbhit()) {
            wint_t wc = _getwch();
            if (wc == 0xE0 || wc == 0) {
                wint_t ext = _getwch();
                if (ext == 75) {
                    if (cursorPos > 0) { --cursorPos; cursorTo(); }
                } else if (ext == 77) {
                    if (cursorPos < cmdBuf.size()) { ++cursorPos; cursorTo(); }
                } else if (ext == 72) {
                    if (histIdx < history.size()) {
                        ++histIdx;
                        cmdBuf = history[history.size() - histIdx];
                        cursorPos = cmdBuf.size();
                        fullRedraw();
                    }
                } else if (ext == 80) {
                    if (histIdx > 0) {
                        --histIdx;
                        cmdBuf = histIdx == 0 ? L"" : history[history.size() - histIdx];
                        cursorPos = cmdBuf.size();
                        fullRedraw();
                    }
                } else if (ext == 83) {
                    if (cursorPos < cmdBuf.size()) {
                        cmdBuf.erase(cursorPos, 1);
                        fullRedraw();
                    }
                }
            } else if (wc == L'\r' || wc == L'\n') {
                _putwch(L'\n');
                if (!cmdBuf.empty() && (history.empty() || cmdBuf != history.back()))
                    history.push_back(cmdBuf);
                histIdx = 0;
                std::wstring cmd = std::move(cmdBuf);
                cmdBuf.clear();
                cursorPos = 0;

                std::vector<std::wstring> parts = ParseCommandLine(cmd);
                if (parts.empty()) {
                    PrintPrompt(g_virtDir);
                    continue;
                }

                CliContext ctx = {
                    store, verTracker, g_virtDir, g_monitor,
                    g_eventQueue, g_queueLock, capture, running
                };

                Command* pCmd = reg.Find(parts[0]);
                if (pCmd) {
                    pCmd->Execute(parts, ctx);
                } else {
                    std::cout << "未知命令: " << narrow(parts[0])
                              << " (输入 'help' 查看可用命令)" << std::endl;
                }
                PrintPrompt(g_virtDir);
            } else if (wc == L'\b' || wc == 127) {
                if (cursorPos > 0) {
                    cmdBuf.erase(cursorPos - 1, 1);
                    --cursorPos;
                    fullRedraw();
                }
            } else if (wc >= 32 && wc != 127) {
                cmdBuf.insert(cursorPos, 1, static_cast<wchar_t>(wc));
                ++cursorPos;
                fullRedraw();
            }
        } else {
            if (!g_monitor && !g_eventQueue.empty()) {
                AcquireSRWLockExclusive(&g_queueLock);
                g_eventQueue = {};
                ReleaseSRWLockExclusive(&g_queueLock);
            }
            if (!capture.IsRunning())
                running = false;
            else
                Sleep(50);
        }
    }

    capture.Stop();
    coalescer.Flush();
    snapshotWorker.Stop();

    std::cout << "已停止" << std::endl;
    return 0;
}
