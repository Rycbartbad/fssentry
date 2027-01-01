#include "test_assert.h"

#include "app/config.h"
#include "capture/lru_cache.h"
#include "common/encoding.h"
#include "common/fs_utils.h"
#include "common/path_utils.h"
#include "storage/delta.h"
#include "storage/version_tracker.h"

#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <thread>
#include <vector>

using namespace fssentry;
namespace fs = std::filesystem;

static void WriteBytes(const std::string& p, const std::vector<uint8_t>& data) {
    std::ofstream f(p, std::ios::binary | std::ios::trunc);
    TEST_CHECK(f.good());
    if (!data.empty()) {
        f.write(reinterpret_cast<const char*>(data.data()), static_cast<std::streamsize>(data.size()));
    }
    TEST_CHECK(f.good());
}

static void TestPathUtils() {
    TEST_CHECK(NormalizePathKey(L"C:/Projects/App/") == L"c:\\projects\\app");
    TEST_CHECK(PathToRel(L"D:/Work/foo.cpp") == L"D\\Work\\foo.cpp");
    TEST_CHECK(RelToFull(L"D\\Work\\foo.cpp") == L"D:\\Work\\foo.cpp");
    TEST_CHECK(ToVirt(L"C:\\Users\\a.txt") == L"C\\Users\\a.txt");
    TEST_CHECK(FromVirt(L"C\\Users\\a.txt") == L"C:\\Users\\a.txt");

    TEST_CHECK(MatchWildcard(L"*\\.git\\*", L"C:\\repo\\.git\\HEAD"));
    TEST_CHECK(!MatchWildcard(L"*\\.git\\*", L"C:\\repo\\src\\main.cpp"));
    TEST_CHECK(MatchWildcard(L"file_?.txt", L"FILE_1.TXT"));

    auto args = ParseCommandLine(L"show \"C:\\My Projects\\main file.cpp\" v2 -o \"D:\\out dir\\a.cpp\"");
    TEST_CHECK(args.size() == 5);
    TEST_CHECK(args[0] == L"show");
    TEST_CHECK(args[1] == L"C:\\My Projects\\main file.cpp");
    TEST_CHECK(args[2] == L"v2");
    TEST_CHECK(args[3] == L"-o");
    TEST_CHECK(args[4] == L"D:\\out dir\\a.cpp");

    std::cout << "[PASS] PathUtils & ParseCommandLine\n";
}

static void TestLruCache() {
    LRUCache<int, std::string, 3> cache;
    cache.Put(1, "one");
    cache.Put(2, "two");
    cache.Put(3, "three");
    TEST_CHECK(cache.Size() == 3);

    const std::string* v1 = cache.Get(1);
    TEST_CHECK(v1 && *v1 == "one");

    cache.Put(4, "four");
    TEST_CHECK(cache.Get(2) == nullptr);
    TEST_CHECK(cache.Get(1) && *cache.Get(1) == "one");
    TEST_CHECK(cache.Get(3) && *cache.Get(3) == "three");
    TEST_CHECK(cache.Get(4) && *cache.Get(4) == "four");

    cache.Put(3, "THREE");
    TEST_CHECK(cache.Get(3) && *cache.Get(3) == "THREE");

    cache.Clear();
    TEST_CHECK(cache.Size() == 0);
    TEST_CHECK(cache.Get(1) == nullptr);

    std::cout << "[PASS] LRUCache O(1)\n";
}

static void TestFsUtils() {
    fs::path base = fs::temp_directory_path() / "fssentry_fs_test";
    std::wstring wBase = base.wstring();
    RemoveDirRecursive(wBase);

    std::wstring sub = (base / "a" / "b").wstring();
    TEST_CHECK(EnsureDir(sub));
    TEST_CHECK(DirExists(sub));

    WriteBytes((base / "a" / "b" / "hello.txt").string(), {'o', 'k'});
    std::wstring dst = (base / "copy_dst").wstring();
    TEST_CHECK(CopyDirRecursive((base / "a").wstring(), dst));
    TEST_CHECK(fs::exists(base / "copy_dst" / "b" / "hello.txt"));

    TEST_CHECK(RemoveDirRecursive(wBase));
    TEST_CHECK(!DirExists(wBase));

    std::cout << "[PASS] FsUtils (std::filesystem)\n";
}

static void TestInMemoryDeltaChain() {
    std::vector<uint8_t> v0;
    std::string s1 = "line 1: initial content\nline 2: hello fssentry\n";
    std::string s2 = "line 1: initial content\nline 2: hello fssentry v2!\nline 3: added\n";
    std::vector<uint8_t> v1(s1.begin(), s1.end());
    std::vector<uint8_t> v2(s2.begin(), s2.end());
    std::vector<uint8_t> v3; // truncated back to empty

    std::vector<uint8_t> d1, d2, d3;
    TEST_CHECK(ComputeDeltaFromMemory(v0, v1, d1));
    TEST_CHECK(ComputeDeltaFromMemory(v1, v2, d2));
    TEST_CHECK(ComputeDeltaFromMemory(v2, v3, d3));

    std::vector<uint8_t> cur = v0, next;
    TEST_CHECK(ApplyDelta(cur, d1, next)); cur.swap(next);
    TEST_CHECK(cur == v1);
    TEST_CHECK(ApplyDelta(cur, d2, next)); cur.swap(next);
    TEST_CHECK(cur == v2);
    TEST_CHECK(ApplyDelta(cur, d3, next)); cur.swap(next);
    TEST_CHECK(cur == v3);

    // Overflow rejection
    std::vector<uint8_t> badDelta = {
        4, 0, 0, 0, 10, 0, 0, 0,
        0x00, 0xFE, 0xFF, 0xFF, 0xFF, 4, 0, 0, 0
    };
    TEST_CHECK(!ApplyDelta({1, 2, 3, 4}, badDelta, next));

    std::cout << "[PASS] In-Memory Delta Chain (v0->v1->v2->v3)\n";
}

static void TestConfigParser() {
    AppConfig cfg = LoadDefaultConfig();
    TEST_CHECK(cfg.maxVersions == 20);
    TEST_CHECK(cfg.rebaseKeep == 5);
    TEST_CHECK(cfg.maxRepoMb == 1024);
    TEST_CHECK(cfg.maxAgeDays == 14);
    TEST_CHECK(cfg.maxFileMb == 100);
    TEST_CHECK(cfg.ignoreGitRepos == false);
    TEST_CHECK(cfg.processes.empty());
    TEST_CHECK(cfg.autoBlacklist.empty());

    const std::string ini =
        "\xEF\xBB\xBF# comment\n"
        "[general]\n"
        "repo_path = D:\\custom\\repo\n"
        "max_versions = 80\n"
        "rebase_keep = 15\n"
        "max_repo_mb = 512\n"
        "max_age_days = 7\n"
        "max_file_mb = 64\n"
        "ignore_git_repos = true\n"
        "\n"
        "[processes]\n"
        "; custom agent\n"
        "cursor.exe\n"
        "claude.exe\n"
        "\n"
        "[blacklist]\n"
        "*\\.git\\*\n"
        "*\\node_modules\\*\n";

    TEST_CHECK(ParseConfigText(ini, cfg));
    TEST_CHECK(cfg.repoPath == L"D:\\custom\\repo");
    TEST_CHECK(cfg.maxVersions == 80);
    TEST_CHECK(cfg.rebaseKeep == 15);
    TEST_CHECK(cfg.maxRepoMb == 512);
    TEST_CHECK(cfg.maxAgeDays == 7);
    TEST_CHECK(cfg.maxFileMb == 64);
    TEST_CHECK(cfg.ignoreGitRepos == true);
    TEST_CHECK(cfg.processes.size() == 2 && cfg.processes[0] == L"cursor.exe");
    TEST_CHECK(cfg.autoBlacklist.size() == 2 && cfg.autoBlacklist[1] == L"*\\node_modules\\*");

    std::cout << "[PASS] Config INI Parser\n";
}

static void TestVersionTrackerConcurrency() {
    VersionTracker vt;
    TEST_CHECK(vt.ShouldSnapshot(L"D:\\Code\\App.cpp", "h1"));
    vt.RecordSnapshot(L"D:\\Code\\App.cpp", "h1");
    TEST_CHECK(!vt.ShouldSnapshot(L"d:/code/app.cpp", "h1"));
    TEST_CHECK(vt.GetVersionCount(L"d:\\CODE\\app.cpp") == 1);

    std::vector<std::thread> threads;
    for (int t = 0; t < 4; ++t) {
        threads.emplace_back([&vt, t]() {
            for (int i = 0; i < 200; ++i) {
                std::wstring p = L"C:\\Work\\file_" + std::to_wstring(i % 10) + L".txt";
                std::string h = "hash_" + std::to_string(t) + "_" + std::to_string(i);
                if (vt.ShouldSnapshot(p, h)) vt.RecordSnapshot(p, h);
                (void)vt.GetVersionCount(p);
            }
        });
    }
    for (auto& th : threads) th.join();

    std::cout << "[PASS] VersionTracker Concurrency & Normalization\n";
}

int main() {
    TestPathUtils();
    TestLruCache();
    TestFsUtils();
    TestInMemoryDeltaChain();
    TestConfigParser();
    TestVersionTrackerConcurrency();
    std::cout << "ALL PHASE 3 & 4 CORE TESTS PASSED!\n";
    return 0;
}
