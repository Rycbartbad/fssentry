#include "test_assert.h"

#include "app/config.h"
#include "app/noise_detector.h"
#include "common/encoding.h"
#include "daemon/sentry_service.h"
#include "protocol/json_rpc.h"

#include <iostream>
#include <string>
#include <vector>

using namespace fssentry;

namespace {

static std::vector<std::pair<std::wstring, std::wstring>> TestEnvTable() {
    return {
        {L"%LOCALAPPDATA%",      L"C:\\Users\\Alice\\AppData\\Local"},
        {L"%APPDATA%",           L"C:\\Users\\Alice\\AppData\\Roaming"},
        {L"%USERPROFILE%",       L"C:\\Users\\Alice"},
        {L"%ProgramData%",       L"C:\\ProgramData"},
        {L"%ProgramFiles(x86)%", L"C:\\Program Files (x86)"},
        {L"%ProgramFiles%",      L"C:\\Program Files"},
        {L"%SystemRoot%",        L"C:\\Windows"}
    };
}

class NoiseMockBackend : public ISentryBackend {
public:
    explicit NoiseMockBackend(NoiseDetector& det) : det_(det) {}

    ServiceStatus GetStatus() override { return {}; }
    bool ReloadConfig(const std::string&, size_t&) override { return true; }
    std::vector<TrackedFileSummary> ListFiles(const std::string&) override { return {}; }
    std::vector<VersionEntry> ListVersions(const std::string&, const std::string&) override { return {}; }
    std::vector<std::string> ListBranches(const std::string&) override { return {}; }
    bool ReadVersionContent(const std::string&, int, const std::string&, std::vector<uint8_t>&) override { return false; }
    bool ReadWorkingFile(const std::string&, std::vector<uint8_t>&) override { return false; }
    RestoreResult RestoreVersion(const std::string&, int) override { return {}; }
    bool SwitchBranch(const std::string&, const std::string&, int&, std::string&) override { return false; }
    bool DeleteBranch(const std::string&, const std::string&) override { return false; }
    bool DeleteTrackedFile(const std::string&) override { return false; }

    std::vector<NoiseCandidate> ListNoiseCandidates() override {
        return det_.ListCandidates();
    }

    bool AcceptNoiseCandidate(const std::string& id, bool, std::string& outPattern) override {
        std::wstring pat;
        if (!det_.AcceptCandidate(id, pat)) return false;
        outPattern = ToUtf8(pat);
        autoList_.push_back(outPattern);
        return true;
    }

    bool DismissNoiseCandidate(const std::string& id, std::string& outAllowPattern) override {
        std::wstring pat;
        if (!det_.DismissCandidate(id, pat)) return false;
        outAllowPattern = ToUtf8(pat);
        return true;
    }

    bool RevertAutoBlacklist(const std::string& pattern) override {
        det_.RevertPattern(ToWide(pattern));
        for (auto it = autoList_.begin(); it != autoList_.end(); ++it) {
            if (*it == pattern) {
                autoList_.erase(it);
                return true;
            }
        }
        return false;
    }

private:
    NoiseDetector& det_;
    std::vector<std::string> autoList_;
};

} // anonymous namespace

static void TestZeroHardcodedDefaultsAndRoundTrip() {
    AppConfig def = LoadDefaultConfig();
    TEST_CHECK(def.processes.empty());
    TEST_CHECK(def.autoBlacklist.empty());
    TEST_CHECK(def.noise.mode == "auto");

    // 自身仓库与 runtime.json 自动注入防递归保护
    auto eff = BuildEffectiveBlacklist(def);
    TEST_CHECK(eff.size() == 2);

    def.processes = {L"opencode.exe", L"claude.exe"};
    def.autoBlacklist = {L"%LOCALAPPDATA%\\Temp\\*"};
    def.noiseAllowlist = {L"D:\\Important\\*"};

    std::string serialized = SerializeConfigText(def);
    AppConfig parsed = LoadDefaultConfig();
    TEST_CHECK(ParseConfigText(serialized, parsed));
    TEST_CHECK(parsed.pipeName == def.pipeName);
    TEST_CHECK(parsed.runtimeFile == def.runtimeFile);
    TEST_CHECK(parsed.noise.mode == "auto");
    TEST_CHECK(parsed.noise.autoThreshold == 75);
    TEST_CHECK(parsed.processes.size() == 2);
    TEST_CHECK(parsed.autoBlacklist.size() == 1);
    TEST_CHECK(parsed.noiseAllowlist.size() == 1);

    std::wstring collapsed = CollapseEnvVars(
        L"C:\\Users\\Alice\\AppData\\Local\\Temp\\abc.tmp", TestEnvTable());
    TEST_CHECK(collapsed == L"%LOCALAPPDATA%\\Temp\\abc.tmp");

    std::cout << "[PASS] Zero-Hardcoded Config & Serialization Round-Trip\n";
}

static void TestPreExistingDeletionHardVeto() {
    NoiseDetector det;
    det.SetEnvTable(TestEnvTable());

    // 模拟失控 Agent 越权删除磁盘上原本存在的用户源码文件（未先观测到 Create）
    NoiseEvent ev;
    ev.timestampMs = 10000;
    ev.pid = 4242;
    ev.opcode = 70; // Delete
    ev.processName = L"claude.exe";
    ev.path = L"D:\\Work\\secret_project\\main.cpp";
    auto cand = det.ObserveEvent(ev);

    TEST_CHECK(cand.veto == HardVeto::PreExistingFile);
    TEST_CHECK(cand.decision != NoiseDecision::AutoMute);

    // 模拟桌面个人文档被修改/删除
    NoiseEvent desk = ev;
    desk.path = L"C:\\Users\\Alice\\Desktop\\thesis.docx";
    auto deskCand = det.ObserveEvent(desk);
    TEST_CHECK(deskCand.veto == HardVeto::ProtectedAsset);
    TEST_CHECK(deskCand.decision == NoiseDecision::Normal);

    std::cout << "[PASS] Pre-Existing File & Personal Asset Hard Veto\n";
}

static void TestAiCreatedValuableArtifactsProtected() {
    NoiseDetector det;
    det.SetEnvTable(TestEnvTable());

    // 1. AI 在 Desktop 新建报告，迭代写入 12 次，并稳定留存超过 30 秒，且为可读 UTF-8 文本
    std::wstring report = L"C:\\Users\\Alice\\Desktop\\architecture_report.md";
    det.ObserveEvent({1000, 100, 64, L"claude.exe", report, 0, false, false});
    for (int i = 0; i < 12; ++i) {
        det.ObserveEvent({2000 + static_cast<uint64_t>(i) * 500, 100, 68,
                          L"claude.exe", report, static_cast<uint64_t>(500 + i * 50), true, false});
    }
    std::string md = "# Architecture Report\nDetailed design...\n";
    auto c1 = det.InspectContent(report, std::vector<uint8_t>(md.begin(), md.end()), 45000);
    TEST_CHECK(c1.decision == NoiseDecision::Normal);
    TEST_CHECK(c1.score < 0);

    // 2. AI 在数据盘新建 Python 工具脚本，留存 > 30s 且被另一个进程读取
    std::wstring pyTool = L"D:\\Tools\\helper.py";
    det.ObserveEvent({1000, 100, 64, L"opencode.exe", pyTool, 0, false, false});
    det.ObserveEvent({1500, 100, 68, L"opencode.exe", pyTool, 1024, true, false});
    auto c2 = det.ObserveEvent({40000, 999, 67, L"code.exe", pyTool, 1024, true, false}); // 另一进程读取
    TEST_CHECK(c2.decision == NoiseDecision::Normal);
    TEST_CHECK(c2.score < 0);

    // 3. 即使未传入 hasFileSize，AI 自建源码写入 3 次并留存 > 30s 也不得误触发 zero_byte_churn
    std::wstring pyNoSize = L"D:\\Tools\\service.py";
    det.ObserveEvent({1000, 100, 64, L"claude.exe", pyNoSize, 0, false, false});
    det.ObserveEvent({2000, 100, 68, L"claude.exe", pyNoSize, 0, false, false});
    det.ObserveEvent({3000, 100, 68, L"claude.exe", pyNoSize, 0, false, false});
    auto cNoSize = det.ObserveEvent({40000, 100, 68, L"claude.exe", pyNoSize, 0, false, false});
    TEST_CHECK(cNoSize.decision == NoiseDecision::Normal);
    TEST_CHECK(cNoSize.score <= -40); // survived_artifact (-20) + meaningful_user_ext (-20)

    // 4. 明确观测到 0 字节反复写入时才触发 zero_byte_churn
    std::wstring zeroLock = L"C:\\Users\\Alice\\.claude\\state.lock";
    det.ObserveEvent({1000, 100, 64, L"claude.exe", zeroLock, 0, true, false});
    det.ObserveEvent({2000, 100, 68, L"claude.exe", zeroLock, 0, true, false});
    det.ObserveEvent({3000, 100, 68, L"claude.exe", zeroLock, 0, true, false});
    auto cZero = det.ObserveEvent({4000, 100, 68, L"claude.exe", zeroLock, 0, true, false});
    bool sawZeroRule = false;
    for (const auto& r : cZero.reasons) {
        if (r.rule == "zero_byte_churn") sawZeroRule = true;
    }
    TEST_CHECK(sawZeroRule);

    // 5. Agent 隐藏目录下的核心技能与配置资产 (.claude\skills\... & settings.json)
    std::wstring skillFile = L"C:\\Users\\Alice\\.claude\\skills\\deploy.md";
    det.ObserveEvent({1000, 100, 64, L"claude.exe", skillFile, 0, false, false});
    auto c3 = det.ObserveEvent({40000, 100, 68, L"claude.exe", skillFile, 2048, true, false});
    TEST_CHECK(c3.veto == HardVeto::ProtectedAsset);
    TEST_CHECK(c3.decision == NoiseDecision::Normal);

    std::cout << "[PASS] AI-Created Valuable Artifacts & Skills Protected\n";
}

static void TestOriginalBlacklistCoverageAutomatically() {
    NoiseDetector det;
    det.SetEnvTable(TestEnvTable());

    // 1. OS 系统核心、$Extend、可执行文件、Temp、.git、node_modules、浏览器缓存
    struct Sample {
        std::wstring proc;
        std::wstring path;
        bool createAndDeleteFast;
    };
    std::vector<Sample> autoCases = {
        {L"opencode.exe", L"C:\\$Extend\\$Deleted\\000100000000abcd", false},
        {L"claude.exe",   L"C:\\Windows\\System32\\cmd.exe", false},
        {L"claude.exe",   L"C:\\Program Files\\Git\\cmd\\git.exe", false},
        {L"opencode.exe", L"D:\\custom_bin\\grep.exe", false},
        {L"claude.exe",   L"C:\\Users\\Alice\\AppData\\Local\\Temp\\~rf9a8f1c2b3d4e.tmp", true},
        {L"opencode.exe", L"C:\\Users\\Alice\\.opencode\\cache\\blob_9a8f1c2b3d4e.tmp", true},
        {L"claude.exe",   L"C:\\Users\\Alice\\.claude\\debug\\session.log", true},
        {L"claude.exe",   L"D:\\repo\\.git\\index.lock", true},
        {L"claude.exe",   L"C:\\Users\\Alice\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cache.tmp", true},
        {L"opencode.exe", L"C:\\Users\\Alice\\.cache\\bun\\9a8f1c2b3d4e5f60.tmp", true},
        {L"claude.exe",   L"C:\\Users\\Alice\\AppData\\Roaming\\Opera Software\\Opera Stable\\Cache\\f_0001000000001234.tmp", true},
    };

    uint64_t t = 1000;
    for (const auto& sc : autoCases) {
        if (sc.createAndDeleteFast) {
            det.ObserveEvent({t, 200, 64, sc.proc, sc.path, 0, false, false});
            auto res = det.ObserveEvent({t + 1000, 200, 70, sc.proc, sc.path, 0, false, false});
            TEST_CHECK(res.decision == NoiseDecision::AutoMute);
            TEST_CHECK(res.score >= 75);
        } else {
            auto res = det.ObserveEvent({t, 200, 67, sc.proc, sc.path, 0, false, false});
            TEST_CHECK(res.decision == NoiseDecision::AutoMute);
            TEST_CHECK(res.score >= 75);
        }
        t += 5000;
    }

    // 2. 最外层后缀优先：main.cpp.tmp 必须按 .tmp 计分而非受 .cpp 保护
    std::wstring tmpCpp = L"C:\\Users\\Alice\\AppData\\Local\\Temp\\main.cpp.tmp";
    det.ObserveEvent({t, 200, 64, L"opencode.exe", tmpCpp, 0, false, false});
    auto resTmpCpp = det.ObserveEvent({t + 500, 200, 70, L"opencode.exe", tmpCpp, 0, false, false});
    TEST_CHECK(resTmpCpp.decision == NoiseDecision::AutoMute);

    // 3. Agent 隐藏点文件 (.mcp.json) 进入 Suggest 队列而非静默丢失
    std::wstring mcp = L"C:\\Users\\Alice\\.claude\\.mcp.json";
    auto resMcp = det.ObserveEvent({t + 2000, 200, 68, L"claude.exe", mcp, 512, true, false});
    TEST_CHECK(resMcp.decision == NoiseDecision::Suggest);

    // 4. 运行时状态目录下的 -shm / .tmp-UUID 及 D:\tmp\*.log（即便含可读 UTF-8 日志文本）均自动静音
    std::wstring shm = L"C:\\Users\\Alice\\.local\\share\\billion-context\\sessions\\index.db-shm";
    auto resShm = det.ObserveEvent({t + 4000, 200, 68, L"dsh.exe", shm, 32768, true, false});
    TEST_CHECK(resShm.decision == NoiseDecision::AutoMute);

    std::wstring uuidTmp = L"C:\\Users\\Alice\\.local\\state\\billion-context\\writers\\.tmp-9834ef74-43ab-49ea-84d3-659aa1771b9f.json-50248-0";
    auto resUuid = det.ObserveEvent({t + 5000, 200, 68, L"dsh.exe", uuidTmp, 128, true, false});
    TEST_CHECK(resUuid.decision == NoiseDecision::AutoMute);

    std::wstring tmpLog = L"D:\\tmp\\bili-proxy-18787.log";
    det.ObserveEvent({t + 6000, 200, 68, L"dsh.exe", tmpLog, 64, true, false});
    std::string logText = "2026-12-31 INFO proxy started\n";
    auto resLog = det.InspectContent(tmpLog, std::vector<uint8_t>(logText.begin(), logText.end()), t + 6500);
    TEST_CHECK(resLog.decision == NoiseDecision::AutoMute);
    TEST_CHECK(resLog.score >= 75);

    std::wstring hmrClock = L"D:\\tmp\\dsh-hmr-clock-S5jDAJ\\now";
    auto resHmr = det.ObserveEvent({t + 7000, 200, 68, L"dsh.exe", hmrClock, 0, true, false});
    TEST_CHECK(resHmr.decision == NoiseDecision::AutoMute);
    TEST_CHECK(resHmr.score >= 75);

    std::cout << "[PASS] Automatic Coverage of Original Blacklist Ranges\n";
}

static void TestSafeDirectoryRollUpAndRpcFlow() {
    NoiseDetector det;
    det.SetEnvTable(TestEnvTable());

    // 1. 纯缓存目录下 5 个自建临时文件应自动归并成 %USERPROFILE%\.opencode\cache\*
    NoiseCandidate lastCand;
    for (int i = 0; i < 5; ++i) {
        std::wstring p = L"C:\\Users\\Alice\\.opencode\\cache\\item_" + std::to_wstring(i) + L".tmp";
        det.ObserveEvent({1000 + static_cast<uint64_t>(i) * 100, 300, 64, L"opencode.exe", p, 0, false, false});
        lastCand = det.ObserveEvent({1500 + static_cast<uint64_t>(i) * 100, 300, 70, L"opencode.exe", p, 0, false, false});
    }
    TEST_CHECK(lastCand.decision == NoiseDecision::AutoMute);
    TEST_CHECK(lastCand.suggestedPattern == "%USERPROFILE%\\.opencode\\cache\\*");
    // 归并成 dir\* 后应吸收同目录的 4 条单个子文件候选，避免重复刷屏
    auto rolledList = det.ListCandidates();
    TEST_CHECK(rolledList.size() == 1);
    TEST_CHECK(rolledList[0].suggestedPattern == "%USERPROFILE%\\.opencode\\cache\\*");

    // 2. 混有正常源码的目录绝不能折叠成 <dir>\*，最多折叠成 <dir>\*.tmp
    std::wstring normalFile = L"D:\\App\\main.cpp";
    det.ObserveEvent({2000, 300, 64, L"opencode.exe", normalFile, 0, false, false});
    det.ObserveEvent({40000, 300, 68, L"opencode.exe", normalFile, 1024, true, false});
    NoiseCandidate mixCand;
    for (int i = 0; i < 5; ++i) {
        std::wstring p = L"D:\\App\\swap_" + std::to_wstring(i) + L".tmp";
        det.ObserveEvent({50000 + static_cast<uint64_t>(i) * 100, 300, 64, L"opencode.exe", p, 0, false, false});
        mixCand = det.ObserveEvent({50500 + static_cast<uint64_t>(i) * 100, 300, 70, L"opencode.exe", p, 0, false, false});
    }
    TEST_CHECK(mixCand.suggestedPattern == "D:\\App\\*.tmp");

    // 3. 验证 SentryService 的 noise.list / noise.accept / noise.revert RPC 全链路
    NoiseMockBackend backend(det);
    EventBus bus;
    SentryService svc(backend, bus);
    RpcDispatcher disp;
    disp.SetAuthToken("tok");
    svc.RegisterHandlers(disp);

    std::string listResp = disp.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"1","token":"tok","method":"noise.list","params":{}})"
    );
    TEST_CHECK(listResp.find("%USERPROFILE%\\\\.opencode\\\\cache\\\\*") != std::string::npos);

    std::string accResp = disp.DispatchRaw(
        std::string(R"({"jsonrpc":"2.0","id":"2","token":"tok","method":"noise.accept","params":{"id":")")
        + lastCand.id + R"("}})"
    );
    TEST_CHECK(accResp.find("\"accepted\":true") != std::string::npos);

    std::string revResp = disp.DispatchRaw(
        R"({"jsonrpc":"2.0","id":"3","token":"tok","method":"noise.revert","params":{"pattern":"%USERPROFILE%\\.opencode\\cache\\*"}})"
    );
    TEST_CHECK(revResp.find("\"reverted\":true") != std::string::npos);

    std::cout << "[PASS] Safe Directory Roll-Up & noise.* RPC Flow\n";
}

int main() {
    TestZeroHardcodedDefaultsAndRoundTrip();
    TestPreExistingDeletionHardVeto();
    TestAiCreatedValuableArtifactsProtected();
    TestOriginalBlacklistCoverageAutomatically();
    TestSafeDirectoryRollUpAndRpcFlow();
    std::cout << "ALL NOISE ENGINE TESTS PASSED!\n";
    return 0;
}
