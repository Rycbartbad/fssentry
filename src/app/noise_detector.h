/// @file noise_detector.h
/// @brief 全局防越权噪声路径自动识别与五维打分引擎（跨平台可单测）
#pragma once

#include "app/config.h"

#include <cstdint>
#include <list>
#include <mutex>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace fssentry {

enum class NoiseDecision {
    Normal = 0,
    Suggest = 1,
    AutoMute = 2
};

enum class HardVeto {
    None = 0,
    Allowlist = 1,
    PreExistingFile = 2,
    ProtectedAsset = 3
};

struct ScoreReason {
    std::string dimension;  // "own" | "life" | "name" | "freq" | "content" | "veto"
    std::string rule;
    int delta = 0;
    std::string detail;
};

struct NoiseCandidate {
    std::string id;
    std::string suggestedPattern;
    std::string samplePath;
    std::string processName;
    int score = 0;
    int positiveDims = 0;
    uint32_t hitCount = 0;
    NoiseDecision decision = NoiseDecision::Normal;
    HardVeto veto = HardVeto::None;
    bool autoMuted = false;
    std::vector<ScoreReason> reasons;
};

struct NoiseEvent {
    uint64_t timestampMs = 0;   // 单调毫秒时间戳
    uint32_t pid = 0;
    uint8_t opcode = 0;         // ETW opcode: 64=Crt, 66=Cls, 67=Rd, 68=Wr, 69=Set, 70=Del, 71=Ren
    std::wstring processName;   // 如 L"opencode.exe"
    std::wstring path;          // 完整路径
    uint64_t fileSize = 0;      // 可选：当前已知文件大小
    bool hasFileSize = false;
    bool knownPreExisting = false; // 若外部已确认磁盘原本存在
};

class NoiseDetector {
public:
    explicit NoiseDetector(NoiseConfig cfg = {});

    void SetConfig(const NoiseConfig& cfg);
    NoiseConfig GetConfig() const;

    void SetAllowlist(const std::vector<std::wstring>& patterns);
    void SetEnvTable(const std::vector<std::pair<std::wstring, std::wstring>>& envTable);

    /// @brief 喂入一条文件 I/O 事件并返回最新判定结果
    NoiseCandidate ObserveEvent(const NoiseEvent& ev);

    /// @brief 懒加载内容特征分析（仅在 SnapshotWorker 读盘时调用，避免热路径额外 I/O）
    NoiseCandidate InspectContent(const std::wstring& path,
                                  const std::vector<uint8_t>& data,
                                  uint64_t nowMs);

    /// @brief 时间衰减与超期冷路径淘汰（建议每 60 秒调用一次）
    void DecayStaleEntries(uint64_t nowMs);

    /// @brief 列出当前全部建议与已自动静音的候选规则
    std::vector<NoiseCandidate> ListCandidates() const;

    /// @brief 用户确认接受某条建议，返回最终写入 [auto_blacklist] 的通配规则
    bool AcceptCandidate(const std::string& id, std::wstring& outPattern);

    /// @brief 用户拒绝某条建议并加入放行名单，返回被放行的路径/规则
    bool DismissCandidate(const std::string& id, std::wstring& outAllowPattern);

    /// @brief 撤销某条自动静音规则
    bool RevertPattern(const std::wstring& pattern);

private:
    struct PathRecord {
        std::wstring normKey;
        std::wstring originalPath;
        std::wstring processName;
        uint32_t creatorPid = 0;
        bool createdInSession = false;
        bool preExisting = false;
        bool deletedAfterCreate = false;
        bool renamedAfterCreate = false;
        bool consumedByOtherProcess = false;
        bool zeroByteOnly = true;
        uint64_t createMs = 0;
        uint64_t lastEventMs = 0;
        uint64_t lastDecayMs = 0;
        uint32_t totalHits = 0;
        std::vector<uint64_t> writeTimesMs;
        uint64_t lastSize = 0;
        bool hasLastSize = false;
        int monotonicGrowCount = 0;
        int sameSizeWriteCount = 0;
        int contentScore = 0;
        std::string contentRule;
        std::string contentDetail;
    };

    struct DirStats {
        std::unordered_set<std::wstring> noisyFiles;
        std::unordered_set<std::wstring> normalFiles;
        std::unordered_map<std::wstring, std::unordered_set<std::wstring>> noisyByExt;
        bool allCreatedByAgent = true;
        uint32_t preExistingTouched = 0;
    };

    static constexpr size_t kMaxTrackedPaths = 4096;

    PathRecord& GetOrCreateRecordLocked(const std::wstring& normKey,
                                        const std::wstring& origPath,
                                        uint64_t nowMs);
    NoiseCandidate EvaluateLocked(PathRecord& rec, uint64_t nowMs);
    std::wstring ComputeSuggestedPatternLocked(const PathRecord& rec,
                                               bool inStrictScratchZone) const;
    bool MatchesAllowlistLocked(const std::wstring& normPath) const;

    mutable std::mutex mutex_;
    NoiseConfig cfg_;
    std::vector<std::wstring> allowlistNorm_;
    std::vector<std::pair<std::wstring, std::wstring>> envTable_;

    std::list<std::wstring> lruOrder_;
    std::unordered_map<std::wstring, std::pair<PathRecord, std::list<std::wstring>::iterator>> records_;
    std::unordered_map<std::wstring, DirStats> dirStats_;
    std::unordered_map<std::string, NoiseCandidate> candidates_; // id -> candidate
    std::unordered_map<std::wstring, std::string> patternToId_;  // normPattern -> id
    uint64_t nextCandidateId_ = 1;
};

} // namespace fssentry
