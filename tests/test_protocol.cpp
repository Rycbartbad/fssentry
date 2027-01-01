#include "test_assert.h"

#include "daemon/sentry_service.h"
#include "protocol/framing.h"
#include "protocol/json_rpc.h"
#include "storage/diff.h"

#include <algorithm>
#include <iostream>
#include <map>
#include <string>
#include <vector>

using namespace fssentry;

namespace {

class MockBackend : public ISentryBackend {
public:
    MockBackend() {
        std::string v0 = "int main() {\n    return 0;\n}\n";
        std::string v1 = "int main() {\n    int x = 1;\n    return x;\n}\n";
        versions_["D:\\app\\main.cpp"] = {
            std::vector<uint8_t>(v0.begin(), v0.end()),
            std::vector<uint8_t>(v1.begin(), v1.end())
        };
        std::string working = "int main() {\n    int x = 2;\n    return x;\n}\n";
        working_["D:\\app\\main.cpp"] = std::vector<uint8_t>(working.begin(), working.end());
    }

    ServiceStatus GetStatus() override {
        ServiceStatus st;
        st.repoPath = "C:\\ProgramData\\fssentry\\repo";
        st.trackedFiles = versions_.size();
        st.monitoredPids = {1024, 2048};
        st.maxVersions = maxVersions_;
        st.rebaseKeep = rebaseKeep_;
        st.maxRepoMb = maxRepoMb_;
        st.maxAgeDays = maxAgeDays_;
        st.maxFileMb = maxFileMb_;
        st.ignoreGitRepos = ignoreGitRepos_;
        return st;
    }

    bool SetStorageQuota(int maxVersions,
                         int rebaseKeep,
                         uint64_t maxRepoMb,
                         int maxAgeDays,
                         uint64_t maxFileMb,
                         bool ignoreGitRepos,
                         QuotaPruneResult& outPrune,
                         std::string&) override {
        maxVersions_ = maxVersions;
        rebaseKeep_ = rebaseKeep;
        maxRepoMb_ = maxRepoMb;
        maxAgeDays_ = maxAgeDays;
        maxFileMb_ = maxFileMb;
        ignoreGitRepos_ = ignoreGitRepos;
        outPrune = {1, 2, 0, 2048, 1024};
        return true;
    }

    QuotaPruneResult PruneStorage() override {
        return {0, 1, 1, 4096, 2048};
    }

    bool ReloadConfig(const std::string&, size_t& outProcessCount) override {
        outProcessCount = 2;
        return true;
    }

    std::vector<TrackedFileSummary> ListFiles(const std::string&) override {
        std::vector<TrackedFileSummary> out;
        for (const auto& kv : versions_) {
            out.push_back({kv.first, static_cast<int>(kv.second.size())});
        }
        return out;
    }

    std::vector<VersionEntry> ListVersions(const std::string& path, const std::string&) override {
        auto it = versions_.find(path);
        if (it == versions_.end()) return {};
        std::vector<VersionEntry> out;
        for (size_t i = 0; i < it->second.size(); ++i) {
            out.push_back({static_cast<int>(i), 1000 + i, it->second[i].size()});
        }
        return out;
    }

    std::vector<std::string> ListBranches(const std::string&) override {
        return branches_;
    }

    bool ReadVersionContent(const std::string& path, int version, const std::string&,
                            std::vector<uint8_t>& outData) override {
        auto it = versions_.find(path);
        if (it == versions_.end() || version < 0 || static_cast<size_t>(version) >= it->second.size())
            return false;
        outData = it->second[static_cast<size_t>(version)];
        return true;
    }

    bool ReadWorkingFile(const std::string& path, std::vector<uint8_t>& outData) override {
        auto it = working_.find(path);
        if (it == working_.end()) return false;
        outData = it->second;
        return true;
    }

    RestoreResult RestoreVersion(const std::string& path, int version) override {
        auto it = versions_.find(path);
        if (it == versions_.end() || version < 0 || static_cast<size_t>(version) >= it->second.size())
            return {false, -1, "", "Version not found"};
        branches_.push_back("fork_v" + std::to_string(version) + "_20261231");
        return {true, version, branches_.back(), ""};
    }

    bool SwitchBranch(const std::string&, const std::string& branch,
                      int& outLatestVersion, std::string&) override {
        for (const auto& b : branches_) {
            if (b == branch) {
                outLatestVersion = 1;
                return true;
            }
        }
        return false;
    }

    bool DeleteBranch(const std::string&, const std::string& branch) override {
        for (auto it = branches_.begin(); it != branches_.end(); ++it) {
            if (*it == branch) {
                branches_.erase(it);
                return true;
            }
        }
        return false;
    }

    bool DeleteTrackedFile(const std::string& path) override {
        return versions_.erase(path) > 0;
    }

    bool DeleteTrackedFolder(const std::string& dirPath, size_t& outDeletedCount) override {
        outDeletedCount = 0;
        std::string prefix = dirPath;
        if (!prefix.empty() && prefix.back() != '\\') prefix += '\\';
        for (auto it = versions_.begin(); it != versions_.end(); ) {
            if (it->first.rfind(prefix, 0) == 0) {
                it = versions_.erase(it);
                ++outDeletedCount;
            } else {
                ++it;
            }
        }
        return outDeletedCount > 0;
    }

    std::vector<std::string> ListBlacklistPatterns() override {
        return blacklist_;
    }

    bool AddBlacklistPattern(const std::string& pattern, bool, size_t& outPurgedCount) override {
        if (pattern.empty()) return false;
        blacklist_.push_back(pattern);
        outPurgedCount = 0;
        return true;
    }

    CaptureResult CaptureSnapshot(const std::string& path, bool, size_t, uint64_t) override {
        CaptureResult res;
        if (path == "D:\\app\\existing.txt") {
            res.captured.push_back({path, 0, 2000, 12});
        } else {
            res.skipped = 1;
        }
        return res;
    }

    std::vector<TimelineEntry> ListTimeline(size_t limit) override {
        std::vector<TimelineEntry> out;
        for (const auto& kv : versions_) {
            bool exists = working_.find(kv.first) != working_.end();
            for (size_t i = 0; i < kv.second.size(); ++i) {
                out.push_back({kv.first, static_cast<int>(i), 1000 + i, kv.second[i].size(), exists});
            }
        }
        std::sort(out.begin(), out.end(), [](const TimelineEntry& a, const TimelineEntry& b) {
            return a.timestamp > b.timestamp;
        });
        if (limit > 0 && out.size() > limit) out.resize(limit);
        return out;
    }

    bool RegisterProcess(uint32_t pid, const std::string&, bool, size_t& outCount) override {
        if (pid == 0) return false;
        pids_.push_back(pid);
        outCount = pids_.size();
        return true;
    }

    bool UnregisterProcess(uint32_t pid, size_t& outCount) override {
        for (auto it = pids_.begin(); it != pids_.end(); ++it) {
            if (*it == pid) {
                pids_.erase(it);
                outCount = pids_.size();
                return true;
            }
        }
        outCount = pids_.size();
        return false;
    }

    std::vector<uint32_t> ListMonitoredPids() override {
        return pids_;
    }

    void DeleteWorkingForTest(const std::string& path) {
        working_.erase(path);
    }

private:
    std::map<std::string, std::vector<std::vector<uint8_t>>> versions_;
    std::map<std::string, std::vector<uint8_t>> working_;
    std::vector<std::string> branches_;
    std::vector<std::string> blacklist_;
    std::vector<uint32_t> pids_ = {1024, 2048};
    int maxVersions_ = 20;
    int rebaseKeep_ = 5;
    uint64_t maxRepoMb_ = 1024;
    int maxAgeDays_ = 14;
    uint64_t maxFileMb_ = 100;
    bool ignoreGitRepos_ = false;
};

} // anonymous namespace

static void TestFraming() {
    // 1. Normal JSON payload round-trip
    std::string payload = R"({"jsonrpc":"2.0","id":"1","method":"status.get"})";
    std::vector<uint8_t> frame;
    TEST_CHECK(EncodeFrame(payload, frame));
    TEST_CHECK(frame.size() == 4 + payload.size());
    TEST_CHECK(DecodeFrameHeader(frame.data()) == payload.size());

    std::string decoded;
    TEST_CHECK(DecodeFrame(frame, decoded));
    TEST_CHECK(decoded == payload);

    // 2. Empty payload round-trip
    std::vector<uint8_t> emptyFrame;
    TEST_CHECK(EncodeFrame("", emptyFrame));
    TEST_CHECK(emptyFrame.size() == 4);
    TEST_CHECK(DecodeFrame(emptyFrame, decoded));
    TEST_CHECK(decoded.empty());

    // 3. Truncated frame rejected
    std::vector<uint8_t> truncated(frame.begin(), frame.end() - 3);
    TEST_CHECK(!DecodeFrame(truncated, decoded));

    // 4. Short header rejected
    std::vector<uint8_t> shortHdr = {0x01, 0x00};
    TEST_CHECK(!DecodeFrame(shortHdr, decoded));

    // 5. Oversized length header (> 16MB) rejected
    std::vector<uint8_t> oversizedHdr(4, 0);
    EncodeFrameHeader(kMaxRpcFrameBytes + 1, oversizedHdr.data());
    TEST_CHECK(!DecodeFrame(oversizedHdr, decoded));

    std::cout << "[PASS] Length-prefixed Framing\n";
}

static void TestJsonParserUnicodeAndValidation() {
    // 1. BMP Unicode escape (\u4e2d\u6587 -> "中文") and surrogate pair (\uD83D\uDE80 -> rocket U+1F680)
    RpcRequest req;
    std::string err;
    bool ok = ParseRpcRequest(
        R"({"jsonrpc":"2.0","id":"1","method":"version.list","params":{"path":"D:\\\u4e2d\u6587\\\uD83D\uDE80.txt","count":42,"flag":true}})",
        req, err);
    TEST_CHECK(ok);
    const std::string expectedPath = std::string("D:\\") + "\xE4\xB8\xAD\xE6\x96\x87" + "\\" + "\xF0\x9F\x9A\x80.txt";
    TEST_CHECK(req.GetString("path") == expectedPath);
    TEST_CHECK(req.GetInt("count") == 42);
    TEST_CHECK(req.GetString("flag") == "true");

    // 2. Malformed bareword token rejected
    RpcRequest badReq;
    TEST_CHECK(!ParseRpcRequest(R"({"jsonrpc":"2.0","id":"1","method":"version.show","params":{"version":v1}})", badReq, err));

    // 3. Parse error uses null id
    RpcDispatcher disp;
    std::string parseErrResp = disp.DispatchRaw("{bad json");
    TEST_CHECK(parseErrResp.find("\"id\":null") != std::string::npos);
    TEST_CHECK(parseErrResp.find("-32700") != std::string::npos);

    std::cout << "[PASS] JSON Parser Unicode & Validation\n";
}

static void TestLineDiff() {
    std::string a = "line1\nline2\nline3\nline4\n";
    std::string b = "line1\nline2_mod\nline3\nline4\nline5\n";
    auto diff = ComputeLineDiff(
        std::vector<uint8_t>(a.begin(), a.end()),
        std::vector<uint8_t>(b.begin(), b.end()),
        2
    );
    TEST_CHECK(!diff.isBinary);
    TEST_CHECK(diff.removedLines == 1);
    TEST_CHECK(diff.addedLines == 2);
    TEST_CHECK(!diff.hunks.empty());

    std::string unified = FormatUnifiedDiff(diff, "v0", "v1");
    TEST_CHECK(unified.find("-line2\n") != std::string::npos);
    TEST_CHECK(unified.find("+line2_mod\n") != std::string::npos);
    TEST_CHECK(unified.find("+line5\n") != std::string::npos);

    // Binary detection
    auto binDiff = ComputeLineDiff({0x00, 0x01, 0x02}, {0x00, 0x03});
    TEST_CHECK(binDiff.isBinary);

    std::cout << "[PASS] ComputeLineDiff & FormatUnifiedDiff\n";
}

static void TestRpcAndSentryService() {
    MockBackend backend;
    EventBus bus;
    SentryService service(backend, bus);
    RpcDispatcher dispatcher;
    dispatcher.SetAuthToken("secret-token-123");
    service.RegisterHandlers(dispatcher);

    TEST_CHECK(dispatcher.VerifyToken("secret-token-123"));
    TEST_CHECK(!dispatcher.VerifyToken("wrong-token"));

    std::vector<std::string> receivedEvents;
    uint64_t subId = bus.Subscribe([&](const std::string& ev) {
        receivedEvents.push_back(ev);
    });
    TEST_CHECK(bus.SubscriberCount() == 1);

    // 1. Unauthorized call rejected
    std::string unauth = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"1","method":"status.get","params":{}})"
    );
    TEST_CHECK(unauth.find("-32001") != std::string::npos);

    // 2. Authorized status.get
    std::string stResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"2","token":"secret-token-123","method":"status.get","params":{}})"
    );
    TEST_CHECK(stResp.find("\"tracked_files\":1") != std::string::npos);
    TEST_CHECK(stResp.find("1024,2048") != std::string::npos);

    // 3. version.diff (v0 -> working)
    std::string diffResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"3","token":"secret-token-123","method":"version.diff","params":{"path":"D:\\app\\main.cpp","from":0,"to":"working"}})"
    );
    TEST_CHECK(diffResp.find("\"working_deleted\":false") != std::string::npos);
    TEST_CHECK(diffResp.find("\"added\":2") != std::string::npos);
    TEST_CHECK(diffResp.find("\"removed\":1") != std::string::npos);
    TEST_CHECK(diffResp.find("\"hunks\":[") != std::string::npos);

    // 3b. version.diff when working file was deleted from disk
    backend.DeleteWorkingForTest("D:\\app\\main.cpp");
    std::string delDiffResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"3b","token":"secret-token-123","method":"version.diff","params":{"path":"D:\\app\\main.cpp","from":0,"to":"working"}})"
    );
    TEST_CHECK(delDiffResp.find("\"working_deleted\":true") != std::string::npos);
    TEST_CHECK(delDiffResp.find("\"removed\":3") != std::string::npos);
    TEST_CHECK(delDiffResp.find("\"added\":0") != std::string::npos);

    // 4. version.restore broadcasts branch.changed event
    std::string restoreResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"4","token":"secret-token-123","method":"version.restore","params":{"path":"D:\\app\\main.cpp","version":0}})"
    );
    TEST_CHECK(restoreResp.find("\"restored\":true") != std::string::npos);
    TEST_CHECK(restoreResp.find("fork_v0_20261231") != std::string::npos);
    TEST_CHECK(receivedEvents.size() == 1);
    TEST_CHECK(receivedEvents[0].find("\"type\":\"branch.changed\"") != std::string::npos);

    // 5. branch.delete
    std::string delBrResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"5","token":"secret-token-123","method":"branch.delete","params":{"path":"D:\\app\\main.cpp","branch":"fork_v0_20261231"}})"
    );
    TEST_CHECK(delBrResp.find("\"deleted\":true") != std::string::npos);
    TEST_CHECK(receivedEvents.size() == 2);

    // 6. process.add / process.list / process.remove
    std::string addProcResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"6","token":"secret-token-123","method":"process.add","params":{"pid":9001,"label":"dsh","include_children":true}})"
    );
    TEST_CHECK(addProcResp.find("\"registered\":true") != std::string::npos);
    TEST_CHECK(addProcResp.find("\"monitored_count\":3") != std::string::npos);
    TEST_CHECK(receivedEvents.size() == 3);
    TEST_CHECK(receivedEvents[2].find("\"type\":\"process.changed\"") != std::string::npos);

    std::string listProcResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"7","token":"secret-token-123","method":"process.list","params":{}})"
    );
    TEST_CHECK(listProcResp.find("9001") != std::string::npos);

    std::string remProcResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"8","token":"secret-token-123","method":"process.remove","params":{"pid":9001}})"
    );
    TEST_CHECK(remProcResp.find("\"removed\":true") != std::string::npos);
    TEST_CHECK(receivedEvents.size() == 4);

    // 7. snapshot.capture broadcasts snapshot.created
    std::string capResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"9","token":"secret-token-123","method":"snapshot.capture","params":{"path":"D:\\app\\existing.txt","recursive":true}})"
    );
    TEST_CHECK(capResp.find("\"captured_count\":1") != std::string::npos);
    TEST_CHECK(receivedEvents.size() == 5);
    TEST_CHECK(receivedEvents[4].find("\"type\":\"snapshot.created\"") != std::string::npos);

    // 8. timeline.list returns newest-first entries with working_exists status
    std::string tlResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"10","token":"secret-token-123","method":"timeline.list","params":{"limit":50}})"
    );
    TEST_CHECK(tlResp.find("\"entries\":[") != std::string::npos);
    TEST_CHECK(tlResp.find("\"working_exists\":false") != std::string::npos);

    // 9. folder.delete removes all tracked snapshots under folder
    std::string delFolderResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"11","token":"secret-token-123","method":"folder.delete","params":{"path":"D:\\app"}})"
    );
    TEST_CHECK(delFolderResp.find("\"deleted\":true") != std::string::npos);
    TEST_CHECK(delFolderResp.find("\"deleted_count\":1") != std::string::npos);

    // 10. blacklist.add & blacklist.list
    std::string addBlResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"12","token":"secret-token-123","method":"blacklist.add","params":{"pattern":"D:\\tmp\\*","purge_snapshots":true}})"
    );
    TEST_CHECK(addBlResp.find("\"added\":true") != std::string::npos);
    std::string listBlResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"13","token":"secret-token-123","method":"blacklist.list","params":{}})"
    );
    TEST_CHECK(listBlResp.find("D:\\\\tmp\\\\*") != std::string::npos);

    // 11. config.set_quota & storage.prune
    std::string setQuotaResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"14","token":"secret-token-123","method":"config.set_quota","params":{"max_versions":15,"rebase_keep":4,"max_repo_mb":512,"max_age_days":7,"max_file_mb":80,"ignore_git_repos":true}})"
    );
    TEST_CHECK(setQuotaResp.find("\"ok\":true") != std::string::npos);
    TEST_CHECK(setQuotaResp.find("\"max_repo_mb\":512") != std::string::npos);
    TEST_CHECK(setQuotaResp.find("\"max_versions\":15") != std::string::npos);
    TEST_CHECK(setQuotaResp.find("\"max_file_mb\":80") != std::string::npos);
    TEST_CHECK(setQuotaResp.find("\"ignore_git_repos\":true") != std::string::npos);

    std::string pruneResp = dispatcher.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"15","token":"secret-token-123","method":"storage.prune","params":{}})"
    );
    TEST_CHECK(pruneResp.find("\"evicted_deleted\":1") != std::string::npos);
    TEST_CHECK(pruneResp.find("\"bytes_after\":2048") != std::string::npos);

    bus.Unsubscribe(subId);
    TEST_CHECK(bus.SubscriberCount() == 0);

    std::cout << "[PASS] RpcDispatcher, EventBus & SentryService (v1)\n";
}

int main() {
    TestFraming();
    TestJsonParserUnicodeAndValidation();
    TestLineDiff();
    TestRpcAndSentryService();
    std::cout << "ALL PROTOCOL & SERVICE TESTS PASSED!\n";
    return 0;
}
