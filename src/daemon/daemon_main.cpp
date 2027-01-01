/// @file daemon_main.cpp
/// @brief fssentryd — 后台特权守护进程入口（ETW 采集 + 自动噪声治理 + 异步快照 + Named Pipe JSON-RPC）

#include "app/config.h"
#include "app/noise_detector.h"
#include "app/snapshot_worker.h"
#include "capture/etw_capture.h"
#include "capture/process_tracker.h"
#include "common/encoding.h"
#include "common/fs_utils.h"
#include "common/path_utils.h"
#include "daemon/pipe_server.h"
#include "daemon/sentry_service.h"
#include "daemon/win_backend.h"
#include "daemon/win_service.h"
#include "protocol/json_rpc.h"
#include "storage/hash.h"
#include "storage/snapshot_store.h"
#include "storage/version_tracker.h"

#include <atomic>
#include <bcrypt.h>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <mutex>
#include <sddl.h>
#include <shellapi.h>
#include <sstream>
#include <string>
#include <unordered_set>
#include <vector>

using namespace fssentry;

static std::atomic<bool> g_daemonRunning{true};

static BOOL WINAPI ConsoleCtrlHandler(DWORD ctrlType)
{
    if (ctrlType == CTRL_C_EVENT || ctrlType == CTRL_BREAK_EVENT ||
        ctrlType == CTRL_CLOSE_EVENT || ctrlType == CTRL_SHUTDOWN_EVENT) {
        g_daemonRunning = false;
        return TRUE;
    }
    return FALSE;
}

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

static std::string GenerateSessionToken()
{
    uint8_t bytes[32] = {};
    if (BCryptGenRandom(nullptr, bytes, sizeof(bytes), BCRYPT_USE_SYSTEM_PREFERRED_RNG) < 0) {
        DWORD pid = GetCurrentProcessId();
        ULONGLONG tick = GetTickCount64();
        for (size_t i = 0; i < sizeof(bytes); ++i) {
            bytes[i] = static_cast<uint8_t>((pid ^ (tick >> (i % 8))) + i * 31);
        }
    }
    std::string hex(64, '\0');
    for (size_t i = 0; i < 32; ++i) {
        std::snprintf(&hex[i * 2], 3, "%02x", bytes[i]);
    }
    return hex;
}

static std::wstring GetExeDirectory()
{
    wchar_t exePath[MAX_PATH] = {};
    GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    std::wstring path(exePath);
    auto pos = path.find_last_of(L"\\/");
    return pos == std::wstring::npos ? L"" : path.substr(0, pos);
}

static bool WriteRuntimeJson(const std::wstring& path,
                             const std::wstring& pipeName,
                             const std::string& token)
{
    auto slash = path.find_last_of(L"\\/");
    if (slash != std::wstring::npos) {
        EnsureDir(path.substr(0, slash));
    }

    std::ostringstream oss;
    oss << "{\n"
        << "  \"version\": 1,\n"
        << "  \"pid\": " << GetCurrentProcessId() << ",\n"
        << "  \"pipe\": " << JsonQuote(ToUtf8(pipeName)) << ",\n"
        << "  \"token\": " << JsonQuote(token) << "\n"
        << "}\n";
    std::string payload = oss.str();

    // 限制 runtime.json ACL：SYSTEM、管理员组全控；本地交互登录用户(IU)只读（兼容 Windows 服务模式下的普通权限前端）
    std::wstring sddl = L"D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GR;;;IU)";
    HANDLE hToken = nullptr;
    if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &hToken)) {
        DWORD needed = 0;
        GetTokenInformation(hToken, TokenUser, nullptr, 0, &needed);
        if (needed > 0) {
            std::vector<BYTE> buf(needed);
            if (GetTokenInformation(hToken, TokenUser, buf.data(), needed, &needed)) {
                auto* tu = reinterpret_cast<TOKEN_USER*>(buf.data());
                LPWSTR sidStr = nullptr;
                if (ConvertSidToStringSidW(tu->User.Sid, &sidStr) && sidStr) {
                    sddl += L"(A;;GRGW;;;";
                    sddl += sidStr;
                    sddl += L")";
                    LocalFree(sidStr);
                }
            }
        }
        CloseHandle(hToken);
    }

    PSECURITY_DESCRIPTOR pSD = nullptr;
    SECURITY_ATTRIBUTES sa = {};
    sa.nLength = sizeof(sa);
    sa.bInheritHandle = FALSE;
    if (ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl.c_str(), SDDL_REVISION_1, &pSD, nullptr)) {
        sa.lpSecurityDescriptor = pSD;
    }

    HANDLE hFile = CreateFileW(path.c_str(), GENERIC_WRITE, FILE_SHARE_READ,
                               pSD ? &sa : nullptr, CREATE_ALWAYS,
                               FILE_ATTRIBUTE_NORMAL, nullptr);
    if (pSD) {
        LocalFree(pSD);
    }
    if (hFile == INVALID_HANDLE_VALUE) {
        return false;
    }

    DWORD written = 0;
    BOOL ok = WriteFile(hFile, payload.data(), static_cast<DWORD>(payload.size()),
                        &written, nullptr);
    CloseHandle(hFile);
    return ok && written == payload.size();
}

struct DaemonOptions {
    std::wstring configPath;
    std::wstring pipeOverride;
    bool runAsService = false;
    bool installService = false;
    bool uninstallService = false;
    bool showHelp = false;
};

static void PrintDaemonUsage()
{
    std::cout << "用法: fssentryd [选项]\n"
              << "  --config <路径>      指定配置文件 fssentry.ini 路径\n"
              << "  --pipe <名称>        覆盖默认 Named Pipe 名称\n"
              << "  --install-service    安装并配置为开机自启 Windows 服务 (需管理员)\n"
              << "  --uninstall-service  停止并卸载 Windows 服务 (需管理员)\n"
              << "  --service            由 Windows SCM 托管运行（内部使用）\n"
              << "  -h, --help           显示此帮助\n";
}

static int RunDaemonCore(const DaemonOptions& opts, std::atomic<bool>& runningFlag)
{
    std::wstring configPath = opts.configPath;
    AppConfig rawCfg = LoadDefaultConfig();
    if (!configPath.empty()) {
        LoadConfigFromFile(configPath, rawCfg);
    } else {
        std::wstring defaultIni = GetExeDirectory() + L"\\fssentry.ini";
        if (GetFileAttributesW(defaultIni.c_str()) != INVALID_FILE_ATTRIBUTES) {
            configPath = defaultIni;
            LoadConfigFromFile(defaultIni, rawCfg);
        }
    }
    if (!opts.pipeOverride.empty()) {
        rawCfg.pipeName = opts.pipeOverride;
    }

    AppConfig cfg = rawCfg;
    ExpandConfigEnvVars(cfg);

    if (cfg.processes.empty() && !opts.runAsService) {
        std::cerr << "提示: [processes] 为空，仅监控通过 process.add 动态上报的进程（如 DeepSeek Harness 插件）"
                  << std::endl;
    }

    EnablePrivileges();

    ProcessTracker tracker;
    tracker.LoadWhitelist(cfg.processes);
    tracker.LoadBlacklist(BuildEffectiveBlacklist(cfg));
    tracker.SetIgnoreGitRepos(cfg.ignoreGitRepos);
    tracker.DiscoverRunningProcesses();

    NoiseDetector noiseDetector(cfg.noise);
    noiseDetector.SetAllowlist(cfg.noiseAllowlist);

    SnapshotStore store(cfg.repoPath);
    VersionTracker verTracker;

    for (const auto& p : store.ListTrackedPaths()) {
        auto versions = store.GetVersions(p);
        int vc = static_cast<int>(versions.size());
        std::string hash;
        if (vc > 0) {
            wchar_t tmpDir[MAX_PATH] = {};
            GetTempPathW(MAX_PATH, tmpDir);
            std::wstring tmpPath = std::wstring(tmpDir) + L"fssentryd_recover_"
                                 + std::to_wstring(GetCurrentProcessId()) + L".tmp";
            if (store.ReconstructVersion(p, versions.back().version, tmpPath)) {
                hash = ComputeFileHash(tmpPath);
                DeleteFileW(tmpPath.c_str());
            }
        }
        verTracker.SetState(p, vc, hash);
    }

    EventBus eventBus;
    SnapshotWorker worker(store, verTracker, cfg.maxVersions, cfg.rebaseKeep,
                          cfg.maxFileMb * 1024ULL * 1024ULL);

    WinSentryBackend backend(store, verTracker, tracker, noiseDetector, rawCfg, configPath);
    backend.SetOnRetentionChanged([&](int mv, int rk, uint64_t mfb) {
        worker.SetRetention(mv, rk, mfb);
    });
    backend.PruneStorage();
    SentryService service(backend, eventBus);

    // 绑定异步内容检测（维度 E），在工作线程读盘时执行，不阻塞 ETW 热路径
    worker.SetOnContentInspect([&](const std::wstring& path, const std::vector<uint8_t>& data) -> bool {
        auto cand = noiseDetector.InspectContent(path, data, GetTickCount64());
        if (cand.decision == NoiseDecision::AutoMute && !cand.suggestedPattern.empty()) {
            backend.ApplyAutoMutedPattern(ToWide(cand.suggestedPattern));
            std::ostringstream ev;
            ev << "\"id\":" << JsonQuote(cand.id)
               << ",\"pattern\":" << JsonQuote(cand.suggestedPattern)
               << ",\"score\":" << cand.score;
            eventBus.Publish("noise.auto_muted", ev.str());
            return false;
        }
        if (cand.decision == NoiseDecision::Suggest && !cand.suggestedPattern.empty()) {
            std::ostringstream ev;
            ev << "\"id\":" << JsonQuote(cand.id)
               << ",\"pattern\":" << JsonQuote(cand.suggestedPattern)
               << ",\"score\":" << cand.score;
            eventBus.Publish("noise.suggested", ev.str());
        }
        return true;
    });

    // 绑定快照创建事件广播（遵循 schema_v1.md 中的 snapshot.created 约定）
    worker.SetOnSnapshotCreated([&](const std::wstring& path, int version,
                                    uint64_t timestamp, uint64_t fileSize) {
        backend.OnSnapshotPersisted();
        std::ostringstream ev;
        ev << "\"timestamp\":" << timestamp
           << ",\"path\":" << JsonQuote(ToUtf8(path))
           << ",\"version\":" << version
           << ",\"file_size\":" << fileSize;
        eventBus.Publish("snapshot.created", ev.str());
    });

    worker.Start();

    std::string token = GenerateSessionToken();
    RpcDispatcher dispatcher;
    dispatcher.SetAuthToken(token);
    service.RegisterHandlers(dispatcher);

    NamedPipeServer pipeServer(cfg.pipeName, dispatcher, eventBus);
    if (!pipeServer.Start()) {
        worker.Stop();
        if (!opts.runAsService) {
            std::cerr << "启动 Named Pipe 服务失败" << std::endl;
        }
        return 1;
    }

    if (!WriteRuntimeJson(cfg.runtimeFile, cfg.pipeName, token) && !opts.runAsService) {
        std::cerr << "警告: 无法写入运行期发现文件 " << ToUtf8(cfg.runtimeFile) << std::endl;
    }

    // 仅追踪实际发生过写入/修改/重命名的路径，防止只读文件的 Close (opcode 66) 触发大量噪声快照
    std::mutex writtenMutex;
    std::unordered_set<std::wstring> writtenPaths;

    EtwCapture capture;
    capture.SetEventCallback([&](const EventInfo& info) {
        if (info.opcode == 0 || info.opcode == 32 || info.opcode == 35) return;

        // 仅对实际修改类操作（Write=68, SetInfo=69, Rename=71, Delete=70）及已写脏句柄的 Close/Cleanup(66/65) 进行快照与噪声评估
        bool isModifyOp = (info.opcode == 68 || info.opcode == 69 || info.opcode == 71);
        bool isDeleteOp = (info.opcode == 70);
        bool isCloseOp  = (info.opcode == 65 || info.opcode == 66);

        bool shouldSnapshot = false;
        if (isModifyOp) {
            std::wstring key = NormalizePathKey(info.path);
            {
                std::lock_guard<std::mutex> lk(writtenMutex);
                if (writtenPaths.size() > 8192) {
                    writtenPaths.clear();
                }
                writtenPaths.insert(std::move(key));
            }
            shouldSnapshot = true;
        } else if (isCloseOp) {
            std::wstring key = NormalizePathKey(info.path);
            std::lock_guard<std::mutex> lk(writtenMutex);
            auto it = writtenPaths.find(key);
            if (it != writtenPaths.end()) {
                writtenPaths.erase(it);
                shouldSnapshot = true;
            }
        }

        // 只读打开/读取/关闭事件不触发快照，也不污染噪声候选队列
        if (shouldSnapshot || isDeleteOp) {
            NoiseEvent ne;
            ne.timestampMs = GetTickCount64();
            ne.pid = info.pid;
            ne.opcode = info.opcode;
            ne.processName = info.processName;
            ne.path = info.path;
            ne.fileSize = info.fileSize;
            ne.hasFileSize = info.hasFileSize;

            auto cand = noiseDetector.ObserveEvent(ne);
            if (cand.decision == NoiseDecision::AutoMute && !cand.suggestedPattern.empty()) {
                backend.ApplyAutoMutedPattern(ToWide(cand.suggestedPattern));
                std::ostringstream ev;
                ev << "\"id\":" << JsonQuote(cand.id)
                   << ",\"pattern\":" << JsonQuote(cand.suggestedPattern)
                   << ",\"score\":" << cand.score;
                eventBus.Publish("noise.auto_muted", ev.str());
                return;
            }
            if (cand.decision == NoiseDecision::Suggest && !cand.suggestedPattern.empty()) {
                std::ostringstream ev;
                ev << "\"id\":" << JsonQuote(cand.id)
                   << ",\"pattern\":" << JsonQuote(cand.suggestedPattern)
                   << ",\"score\":" << cand.score;
                eventBus.Publish("noise.suggested", ev.str());
            }

            if (shouldSnapshot || isDeleteOp) {
                worker.Enqueue(info.path, info.timestamp);
            }
        }

        std::ostringstream ev;
        ev << "\"timestamp\":" << info.timestamp
           << ",\"pid\":" << info.pid
           << ",\"opcode\":" << static_cast<int>(info.opcode)
           << ",\"process\":" << JsonQuote(ToUtf8(info.processName))
           << ",\"path\":" << JsonQuote(ToUtf8(info.path));
        eventBus.Publish("io.event", ev.str());
    });

    if (!capture.Start(tracker)) {
        pipeServer.Stop();
        worker.Stop();
        DeleteFileW(cfg.runtimeFile.c_str());
        if (!opts.runAsService) {
            std::cerr << "启动 ETW 监控失败，错误码: " << capture.LastError() << std::endl;
        }
        return 1;
    }

    if (!opts.runAsService) {
        std::cout << "fssentryd 已启动，管道: " << ToUtf8(cfg.pipeName)
                  << "，按 Ctrl+C 退出" << std::endl;
    }

    ULONGLONG lastDecayTick = GetTickCount64();
    while (runningFlag && capture.IsRunning()) {
        Sleep(100);
        ULONGLONG now = GetTickCount64();
        if (now - lastDecayTick >= 60000ULL) {
            noiseDetector.DecayStaleEntries(now);
            backend.PruneStorage();
            lastDecayTick = now;
        }
    }

    capture.Stop();
    pipeServer.Stop();
    worker.Stop();
    DeleteFileW(cfg.runtimeFile.c_str());
    if (!opts.runAsService) {
        std::cout << "fssentryd 已停止" << std::endl;
    }
    return 0;
}

int main()
{
    SetConsoleOutputCP(CP_UTF8);

    DaemonOptions opts;
    {
        int argc = 0;
        LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
        for (int i = 1; i < argc; ++i) {
            if (wcscmp(argv[i], L"--config") == 0 && i + 1 < argc) {
                opts.configPath = argv[++i];
            } else if (wcscmp(argv[i], L"--pipe") == 0 && i + 1 < argc) {
                opts.pipeOverride = argv[++i];
            } else if (wcscmp(argv[i], L"--service") == 0) {
                opts.runAsService = true;
            } else if (wcscmp(argv[i], L"--install-service") == 0) {
                opts.installService = true;
            } else if (wcscmp(argv[i], L"--uninstall-service") == 0) {
                opts.uninstallService = true;
            } else if (wcscmp(argv[i], L"-h") == 0 || wcscmp(argv[i], L"--help") == 0) {
                opts.showHelp = true;
            }
        }
        LocalFree(argv);
    }

    if (opts.showHelp) {
        PrintDaemonUsage();
        return 0;
    }

    if (opts.installService) {
        std::string err;
        if (!InstallWindowsService(opts.configPath, opts.pipeOverride, err)) {
            std::cerr << "安装 Windows 服务失败: " << err << std::endl;
            return 1;
        }
        std::cout << "已安装 Windows 服务 'fssentryd'（开机自启）。\n"
                  << "可运行 `sc start fssentryd` 或 `Start-Service fssentryd` 立即启动。"
                  << std::endl;
        return 0;
    }

    if (opts.uninstallService) {
        std::string err;
        if (!UninstallWindowsService(err)) {
            std::cerr << "卸载 Windows 服务失败: " << err << std::endl;
            return 1;
        }
        std::cout << "已停止并卸载 Windows 服务 'fssentryd'" << std::endl;
        return 0;
    }

    if (opts.runAsService) {
        std::string err;
        if (!RunAsWindowsService([&](std::atomic<bool>& svcRunning) {
                return RunDaemonCore(opts, svcRunning);
            }, err)) {
            std::cerr << "Windows 服务启动失败: " << err << std::endl;
            return 1;
        }
        return 0;
    }

    SetConsoleCtrlHandler(ConsoleCtrlHandler, TRUE);
    return RunDaemonCore(opts, g_daemonRunning);
}
