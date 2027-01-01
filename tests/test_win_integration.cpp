#include "test_assert.h"

#include "app/config.h"
#include "app/noise_detector.h"
#include "app/snapshot_worker.h"
#include "capture/process_tracker.h"
#include "common/encoding.h"
#include "daemon/pipe_server.h"
#include "daemon/sentry_service.h"
#include "daemon/win_backend.h"
#include "daemon/win_service.h"
#include "protocol/framing.h"
#include "protocol/json_rpc.h"
#include "storage/snapshot_store.h"
#include "storage/version_tracker.h"

#include <atomic>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <thread>
#include <vector>

using namespace fssentry;
namespace fs = std::filesystem;

static void WriteText(const fs::path& p, const std::string& s) {
    fs::create_directories(p.parent_path());
    std::ofstream f(p, std::ios::binary | std::ios::trunc);
    TEST_CHECK(f.good());
    if (!s.empty()) {
        f.write(s.data(), static_cast<std::streamsize>(s.size()));
    }
    TEST_CHECK(f.good());
}

static void TestSnapshotStoreRebaseAndTempFiltering() {
    fs::path tmpRoot = fs::temp_directory_path() / "fssentry_win_store_test";
    fs::remove_all(tmpRoot);
    fs::path repoPath = tmpRoot / "repo";
    fs::path workFile = tmpRoot / "work" / "app.cpp";

    SnapshotStore store(repoPath.wstring());

    // 1. Store v0 (empty 0-byte file) -> v1 -> v2 -> v3
    WriteText(workFile, "");
    auto s0 = store.StoreSnapshot(workFile.wstring(), 1000, -1);
    TEST_CHECK(s0.version == 0 && s0.fileSize == 0);

    WriteText(workFile, "v1\n");
    auto s1 = store.StoreSnapshot(workFile.wstring(), 2000, 0);
    TEST_CHECK(s1.version == 1 && s1.fileSize == 3);

    WriteText(workFile, "v2\nline2\n");
    auto s2 = store.StoreSnapshot(workFile.wstring(), 3000, 1);
    TEST_CHECK(s2.version == 2 && s2.fileSize == 9);

    WriteText(workFile, "v3-old-branch\n");
    auto s3 = store.StoreSnapshot(workFile.wstring(), 4000, 2);
    TEST_CHECK(s3.version == 3);

    // 2. Inject fake .tmp file matching v1.delta.* and verify ScanDirForVersions ignores it
    fs::path snapDir(store.GetSnapshotDir(workFile.wstring()));
    WriteText(snapDir / "v1.delta.9999.1.tmp", "junk");
    WriteText(snapDir / "vfoo.delta", "junk");
    auto versBefore = store.GetVersions(workFile.wstring());
    TEST_CHECK(versBefore.size() == 4);

    // 3. Create an obsolete branch at v0 (saving v1..v3) with nested .branches, and a surviving branch at v2 (saving v3)
    TEST_CHECK(store.CopyToBranch(workFile.wstring(), 1, "fork_v0_20261231T000000"));
    WriteText(snapDir / ".branches" / "fork_v0_20261231T000000" / ".branches" / "nested" / "v2.delta", "nested");
    TEST_CHECK(store.CopyToBranch(workFile.wstring(), 3, "fork_v2_20261231T120000"));
    store.DeleteVersions(workFile.wstring(), 3);

    // Continue mainline: v3, v4, v5
    WriteText(workFile, "v3-main\n");
    TEST_CHECK(store.StoreSnapshot(workFile.wstring(), 5000, 2).version == 3);
    WriteText(workFile, "v4-main\n");
    TEST_CHECK(store.StoreSnapshot(workFile.wstring(), 6000, 3).version == 4);
    WriteText(workFile, "v5-main\n");
    TEST_CHECK(store.StoreSnapshot(workFile.wstring(), 7000, 4).version == 5);

    // 4. Rebase(curVer=5, keep=4) -> newBaseVer=2
    //    - fork_v0_... (fv=0 < 2) must be deleted recursively (including nested .branches)
    //    - fork_v2_... (fv=2 >= 2) must be renumbered to fork_v0_20261231T120000 with v1.delta and remain readable & switchable
    TEST_CHECK(store.RebaseChain(workFile.wstring(), 5, 4));
    auto versAfter = store.GetVersions(workFile.wstring());
    TEST_CHECK(versAfter.size() == 4);
    TEST_CHECK(versAfter[0].version == 0 && versAfter[3].version == 3);

    auto newV0 = store.GetContent(workFile.wstring(), 0);
    TEST_CHECK(std::string(newV0.begin(), newV0.end()) == "v2\nline2\n");
    auto newV3 = store.GetContent(workFile.wstring(), 3);
    TEST_CHECK(std::string(newV3.begin(), newV3.end()) == "v5-main\n");

    auto branches = store.ListBranchesFromDir(store.GetSnapshotDir(workFile.wstring()));
    TEST_CHECK(branches.size() == 1);
    TEST_CHECK(branches[0] == L"fork_v0_20261231T120000");

    auto brContent = store.GetBranchContent(workFile.wstring(), "fork_v0_20261231T120000", 1);
    TEST_CHECK(std::string(brContent.begin(), brContent.end()) == "v3-old-branch\n");

    // Promote surviving branch and verify mainline switches cleanly
    TEST_CHECK(store.PromoteBranch(workFile.wstring(), "fork_v0_20261231T120000", 0));
    auto switched = store.GetContent(workFile.wstring(), 1);
    TEST_CHECK(std::string(switched.begin(), switched.end()) == "v3-old-branch\n");

    fs::remove_all(tmpRoot);
    std::cout << "[PASS] SnapshotStore Rebase, Branch Renumbering & Temp Filtering\n";
}

static void TestSnapshotWorkerCallbacks() {
    fs::path tmpRoot = fs::temp_directory_path() / "fssentry_win_worker_test";
    fs::remove_all(tmpRoot);
    fs::path repoPath = tmpRoot / "repo";
    fs::path goodFile = tmpRoot / "work" / "good.txt";
    fs::path mutedFile = tmpRoot / "work" / "muted.db";

    SnapshotStore store(repoPath.wstring());
    VersionTracker vt;
    SnapshotWorker worker(store, vt, 50, 10);

    std::atomic<int> inspectCalls{0};
    std::atomic<int> createdCalls{0};
    uint64_t createdSize = 0;

    worker.SetOnContentInspect([&](const std::wstring& path, const std::vector<uint8_t>& data) -> bool {
        ++inspectCalls;
        if (path.find(L"muted.db") != std::wstring::npos && data.size() >= 6 &&
            std::string(data.begin(), data.begin() + 6) == "SQLite") {
            return false; // Simulate NoiseDetector AutoMute veto
        }
        return true;
    });
    worker.SetOnSnapshotCreated([&](const std::wstring&, int ver, uint64_t, uint64_t sz) {
        if (ver == 0) {
            createdSize = sz;
            ++createdCalls;
        }
    });

    WriteText(goodFile, "hello world");
    WriteText(mutedFile, "SQLite format 3\0test");

    worker.Start();
    worker.Enqueue(goodFile.wstring(), 12345);
    worker.Enqueue(mutedFile.wstring(), 12346);

    auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(5);
    while (inspectCalls.load() < 2 && std::chrono::steady_clock::now() < deadline) {
        std::this_thread::sleep_for(std::chrono::milliseconds(20));
    }
    worker.Stop();

    TEST_CHECK(inspectCalls.load() == 2);
    TEST_CHECK(createdCalls.load() == 1);
    TEST_CHECK(createdSize == 11);
    TEST_CHECK(store.GetVersions(goodFile.wstring()).size() == 1);
    TEST_CHECK(store.GetVersions(mutedFile.wstring()).empty());

    fs::remove_all(tmpRoot);
    std::cout << "[PASS] SnapshotWorker ContentInspect & SnapshotCreated Callbacks\n";
}

static void TestProcessTrackerTreeAndPruning() {
    ProcessTracker pt;

    // 1. 实时子进程树继承（父 -> 子 -> 孙）
    TEST_CHECK(pt.AddProcess(10001u, L"dsh", true));
    TEST_CHECK(pt.IsMonitored(10001u));
    TEST_CHECK(pt.OnProcessCreated(10001u, 10002u));
    TEST_CHECK(pt.IsMonitored(10002u));
    TEST_CHECK(pt.OnProcessCreated(10002u, 10003u));
    TEST_CHECK(pt.IsMonitored(10003u));

    // 2. includeChildren=false 时禁止向子进程扩散
    TEST_CHECK(pt.AddProcess(20001u, L"isolated", false));
    TEST_CHECK(!pt.OnProcessCreated(20001u, 20002u));
    TEST_CHECK(!pt.IsMonitored(20002u));

    // 3. 实时进程退出清理
    pt.OnProcessExited(10003u);
    TEST_CHECK(!pt.IsMonitored(10003u));

    // 4. DiscoverRunningProcesses 清理不存在的假 PID，但保留存活的当前进程及其真实子进程
    DWORD selfPid = GetCurrentProcessId();
    TEST_CHECK(pt.AddProcess(selfPid, L"self_test", true));
    pt.AddProcess(0xFFFFFFFEu, L"nonexistent.exe", true);

    std::set<DWORD> removed;
    pt.DiscoverRunningProcesses(&removed);
    TEST_CHECK(!pt.IsMonitored(0xFFFFFFFEu));
    TEST_CHECK(removed.count(0xFFFFFFFEu) == 1);
    TEST_CHECK(pt.IsMonitored(selfPid));

    // 5. 启动一个短暂真实子进程（挂起态，零额外开销）验证 BFS 展开真实子进程树
    wchar_t exePath[MAX_PATH] = {};
    GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi = {};
    if (CreateProcessW(exePath, nullptr, nullptr, nullptr, FALSE,
                       CREATE_SUSPENDED, nullptr, nullptr, &si, &pi)) {
        auto discovered = pt.DiscoverRunningProcesses();
        TEST_CHECK(pt.IsMonitored(pi.dwProcessId));
        TEST_CHECK(discovered.count(pi.dwProcessId) == 1);

        TerminateProcess(pi.hProcess, 0);
        WaitForSingleObject(pi.hProcess, 3000);
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);

        std::set<DWORD> pruned;
        pt.DiscoverRunningProcesses(&pruned);
        TEST_CHECK(!pt.IsMonitored(pi.dwProcessId));
        TEST_CHECK(pruned.count(pi.dwProcessId) == 1);
    }

    std::cout << "[PASS] ProcessTracker Child Tree Inheritance & Exited PID Pruning\n";
}

static void TestWindowsServiceCommandLineBuilder() {
    std::wstring cmd = BuildServiceCommandLine(
        L"C:\\Program Files\\fssentry\\fssentryd.exe",
        L"D:\\My Config\\fssentry.ini",
        L"\\\\.\\pipe\\fssentry_custom"
    );
    TEST_CHECK(cmd == L"\"C:\\Program Files\\fssentry\\fssentryd.exe\" --service "
                      L"--config \"D:\\My Config\\fssentry.ini\" "
                      L"--pipe \"\\\\.\\pipe\\fssentry_custom\"");

    std::wstring minimal = BuildServiceCommandLine(L"C:\\fssentryd.exe", L"", L"");
    TEST_CHECK(minimal == L"\"C:\\fssentryd.exe\" --service");

    std::cout << "[PASS] Windows Service Command Line Builder\n";
}

static void TestNamedPipeServerStopAndRpc() {
    fs::path tmpRoot = fs::temp_directory_path() / "fssentry_win_pipe_test";
    fs::remove_all(tmpRoot);
    SnapshotStore store((tmpRoot / "repo").wstring());
    VersionTracker vt;
    ProcessTracker pt;
    NoiseDetector det;
    AppConfig cfg = LoadDefaultConfig();
    WinSentryBackend backend(store, vt, pt, det, cfg, L"");
    EventBus bus;
    SentryService svc(backend, bus);
    RpcDispatcher disp;
    disp.SetAuthToken("pipe-test-tok");
    svc.RegisterHandlers(disp);

    std::wstring pipeName = L"\\\\.\\pipe\\fssentry_unit_" + std::to_wstring(GetCurrentProcessId());
    NamedPipeServer server(pipeName, disp, bus);
    TEST_CHECK(server.Start());
    Sleep(100);

    // 验证 WinSentryBackend 的 process.add / process.list / process.remove RPC 闭环
    DWORD selfPid = GetCurrentProcessId();
    std::string addResp = disp.DispatchRaw(
        std::string(R"({"jsonrpc":"2.0","id":"10","token":"pipe-test-tok","method":"process.add","params":{"pid":)")
        + std::to_string(selfPid) + R"(,"label":"dsh","include_children":true}})"
    );
    TEST_CHECK(addResp.find("\"registered\":true") != std::string::npos);
    TEST_CHECK(pt.IsMonitored(selfPid));

    std::string remResp = disp.DispatchRaw(
        std::string(R"({"jsonrpc":"2.0","id":"11","token":"pipe-test-tok","method":"process.remove","params":{"pid":)")
        + std::to_string(selfPid) + R"(}})"
    );
    TEST_CHECK(remResp.find("\"removed\":true") != std::string::npos);
    TEST_CHECK(!pt.IsMonitored(selfPid));

    // Try connecting a client; in restricted sandboxes CreateFileW may return ERROR_ACCESS_DENIED,
    // in which case we still verify Stop() finishes immediately without deadlocking.
    HANDLE hPipe = CreateFileW(pipeName.c_str(), GENERIC_READ | GENERIC_WRITE,
                               0, nullptr, OPEN_EXISTING, 0, nullptr);
    if (hPipe != INVALID_HANDLE_VALUE) {
        std::string reqStr = R"({"jsonrpc":"2.0","id":"1","token":"pipe-test-tok","method":"status.get","params":{}})";
        std::vector<uint8_t> frame;
        TEST_CHECK(EncodeFrame(reqStr, frame));
        DWORD written = 0;
        TEST_CHECK(WriteFile(hPipe, frame.data(), static_cast<DWORD>(frame.size()), &written, nullptr) != FALSE);
        uint8_t hdr[4] = {};
        DWORD rd = 0;
        TEST_CHECK(ReadFile(hPipe, hdr, 4, &rd, nullptr) != FALSE && rd == 4);
        uint32_t len = DecodeFrameHeader(hdr);
        std::string resp(len, '\0');
        TEST_CHECK(ReadFile(hPipe, &resp[0], len, &rd, nullptr) != FALSE && rd == len);
        TEST_CHECK(resp.find("\"tracked_files\":0") != std::string::npos);
        CloseHandle(hPipe);
    }

    auto t0 = std::chrono::steady_clock::now();
    server.Stop();
    auto elapsedMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - t0).count();
    TEST_CHECK(elapsedMs < 2000);

    fs::remove_all(tmpRoot);
    std::cout << "[PASS] NamedPipeServer Overlapped Stop & RPC (" << elapsedMs << "ms)\n";
}

static void TestDeletePrunesEmptyDirectories() {
    fs::path tmpRoot = fs::temp_directory_path() / ("fssentry_empty_prune_" + std::to_string(GetCurrentProcessId()));
    std::error_code ec;
    fs::remove_all(tmpRoot, ec);
    fs::create_directories(tmpRoot / "work" / "deep" / "nested");
    fs::path sampleFile = tmpRoot / "work" / "deep" / "nested" / "note.txt";
    {
        std::ofstream ofs(sampleFile, std::ios::binary);
        ofs << "hello empty dir cleanup";
    }

    SnapshotStore store((tmpRoot / "repo").wstring());
    auto si = store.StoreSnapshot(sampleFile.wstring(), 1000, -1);
    TEST_CHECK(si.version == 0);
    std::wstring snapDir = store.GetSnapshotDir(sampleFile.wstring());
    std::wstring parentNested = fs::path(snapDir).parent_path().wstring();
    std::wstring parentDeep = fs::path(parentNested).parent_path().wstring();
    TEST_CHECK(fs::exists(parentNested));

    // 删除该文件快照后，空的父目录应自动向上清理，且保留 snapshots 根目录
    TEST_CHECK(store.DeleteTrackedFile(sampleFile.wstring()));
    TEST_CHECK(!fs::exists(snapDir));
    TEST_CHECK(!fs::exists(parentNested));
    TEST_CHECK(!fs::exists(parentDeep));
    TEST_CHECK(fs::exists(store.SnapshotsPath()));

    // 手动创建残留空目录，验证 PruneEmptyDirectories 可递归清扫
    fs::path staleEmpty = fs::path(store.SnapshotsPath()) / "D" / "stale" / "empty_leaf";
    fs::create_directories(staleEmpty);
    TEST_CHECK(fs::exists(staleEmpty));
    store.PruneEmptyDirectories();
    TEST_CHECK(!fs::exists(fs::path(store.SnapshotsPath()) / "D" / "stale"));
    TEST_CHECK(fs::exists(store.SnapshotsPath()));

    fs::remove_all(tmpRoot, ec);
    std::cout << "[PASS] DeleteTrackedFile & PruneEmptyDirectories\n";
}

static void TestIgnoreGitReposSwitch() {
    fs::path tmpRoot = fs::temp_directory_path() / ("fssentry_git_ignore_" + std::to_string(GetCurrentProcessId()));
    std::error_code ec;
    fs::remove_all(tmpRoot, ec);
    fs::create_directories(tmpRoot / "git_proj" / ".git");
    fs::create_directories(tmpRoot / "git_proj" / "src" / "sub");
    fs::create_directories(tmpRoot / "plain_dir");

    fs::path gitFile = tmpRoot / "git_proj" / "src" / "sub" / "app.cpp";
    fs::path plainFile = tmpRoot / "plain_dir" / "notes.md";
    { std::ofstream(gitFile) << "int main(){}"; }
    { std::ofstream(plainFile) << "hello"; }

    ProcessTracker pt;
    TEST_CHECK(!pt.IgnoreGitRepos());
    TEST_CHECK(!pt.IsPathBlacklisted(gitFile.wstring()));
    TEST_CHECK(!pt.IsPathBlacklisted(plainFile.wstring()));

    pt.SetIgnoreGitRepos(true);
    TEST_CHECK(pt.IgnoreGitRepos());
    TEST_CHECK(pt.IsPathBlacklisted(gitFile.wstring()));
    TEST_CHECK(pt.IsPathBlacklisted((tmpRoot / "git_proj" / "src\\*").wstring()));
    TEST_CHECK(!pt.IsPathBlacklisted(plainFile.wstring()));

    pt.SetIgnoreGitRepos(false);
    TEST_CHECK(!pt.IsPathBlacklisted(gitFile.wstring()));

    fs::remove_all(tmpRoot, ec);
    std::cout << "[PASS] ProcessTracker IgnoreGitRepos Switch\n";
}

int main() {
    TestSnapshotStoreRebaseAndTempFiltering();
    TestSnapshotWorkerCallbacks();
    TestProcessTrackerTreeAndPruning();
    TestWindowsServiceCommandLineBuilder();
    TestNamedPipeServerStopAndRpc();
    TestDeletePrunesEmptyDirectories();
    TestIgnoreGitReposSwitch();
    std::cout << "ALL WINDOWS INTEGRATION TESTS PASSED!\n";
    return 0;
}
