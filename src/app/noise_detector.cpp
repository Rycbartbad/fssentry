/// @file noise_detector.cpp
/// @brief 全局防越权噪声路径自动识别与五维打分引擎实现

#include "app/noise_detector.h"
#include "common/encoding.h"
#include "common/path_utils.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <sstream>

namespace fssentry {
namespace {

static std::wstring ToLowerW(std::wstring s)
{
    for (wchar_t& ch : s) {
        if (ch >= L'A' && ch <= L'Z') {
            ch = static_cast<wchar_t>(ch - L'A' + L'a');
        }
    }
    return s;
}

static bool WildcardMatchW(const wchar_t* pat, const wchar_t* str)
{
    while (*pat) {
        if (*pat == L'*') {
            while (*pat == L'*') ++pat;
            if (!*pat) return true;
            while (*str) {
                if (WildcardMatchW(pat, str)) return true;
                ++str;
            }
            return false;
        }
        if (!*str) return false;
        if (*pat == L'?' || *pat == *str) {
            ++pat;
            ++str;
        } else {
            return false;
        }
    }
    return *str == L'\0';
}

static std::vector<std::wstring> SplitSegments(const std::wstring& normPath)
{
    std::vector<std::wstring> segs;
    size_t start = 0;
    while (start < normPath.size()) {
        size_t pos = normPath.find(L'\\', start);
        if (pos == std::wstring::npos) {
            if (start < normPath.size()) segs.push_back(normPath.substr(start));
            break;
        }
        if (pos > start) segs.push_back(normPath.substr(start, pos - start));
        start = pos + 1;
    }
    return segs;
}

static std::wstring GetParentDir(const std::wstring& path)
{
    auto pos = path.find_last_of(L"\\/");
    if (pos == std::wstring::npos) return L"";
    return path.substr(0, pos);
}

static std::wstring GetFileName(const std::wstring& path)
{
    auto pos = path.find_last_of(L"\\/");
    return pos == std::wstring::npos ? path : path.substr(pos + 1);
}

static std::wstring GetOutermostExt(const std::wstring& fileNameLower)
{
    auto dot = fileNameLower.rfind(L'.');
    if (dot == std::wstring::npos || dot == 0 || dot + 1 >= fileNameLower.size()) {
        return L"";
    }
    return fileNameLower.substr(dot);
}

static std::wstring GetProcessStem(const std::wstring& procName)
{
    std::wstring low = ToLowerW(GetFileName(procName));
    if (low.size() > 4 && low.compare(low.size() - 4, 4, L".exe") == 0) {
        low.erase(low.size() - 4);
    }
    return low;
}

static bool IsInSet(const std::wstring& val, const std::unordered_set<std::wstring>& s)
{
    return s.find(val) != s.end();
}

static bool ContainsSubstr(const std::wstring& haystack, const std::wstring& needle)
{
    return !needle.empty() && haystack.find(needle) != std::wstring::npos;
}

static bool LooksLikeRandomTempName(const std::wstring& fileNameLower)
{
    if (ContainsSubstr(fileNameLower, L"~rf") ||
        fileNameLower.rfind(L"tmp", 0) == 0 ||
        fileNameLower.rfind(L"_tmp", 0) == 0 ||
        fileNameLower.rfind(L".tmp", 0) == 0 ||
        (fileNameLower.size() > 7 && fileNameLower.compare(fileNameLower.size() - 7, 7, L".tmpdir") == 0) ||
        ContainsSubstr(fileNameLower, L"hmr-clock-")) {
        return true;
    }
    int hexRun = 0;
    int maxHexRun = 0;
    for (wchar_t ch : fileNameLower) {
        bool isHex = (ch >= L'0' && ch <= L'9') || (ch >= L'a' && ch <= L'f');
        if (isHex) {
            ++hexRun;
            if (hexRun > maxHexRun) maxHexRun = hexRun;
        } else if (ch != L'-' && ch != L'_') {
            hexRun = 0;
        }
    }
    return maxHexRun >= 12;
}

static bool IsProtectedPersonalPath(const std::vector<std::wstring>& segs,
                                    const std::wstring& normPath)
{
    static const std::unordered_set<std::wstring> kPersonalDirs = {
        L"desktop", L"documents", L"downloads", L"pictures", L"music", L"videos",
        L".ssh", L".gnupg", L".aws", L"startup"
    };
    for (const auto& seg : segs) {
        if (IsInSet(seg, kPersonalDirs)) return true;
    }
    if (ContainsSubstr(normPath, L"\\drivers\\etc\\hosts")) return true;
    return false;
}

static bool IsAgentConfigAsset(const std::vector<std::wstring>& segs,
                               const std::wstring& fileNameLower)
{
    static const std::unordered_set<std::wstring> kProtectedSubdirs = {
        L"skills", L"commands", L"hooks", L"rules", L"prompts"
    };
    for (size_t i = 0; i + 1 < segs.size(); ++i) {
        if (IsInSet(segs[i], kProtectedSubdirs)) return true;
    }
    if (fileNameLower == L"settings.json" || fileNameLower == L"agents.md") {
        return true;
    }
    return false;
}

static bool IsSystemCorePath(const std::vector<std::wstring>& segs,
                             const std::wstring& normPath)
{
    if (segs.size() >= 2 &&
        (segs[1] == L"windows" || segs[1] == L"$extend" || segs[1] == L"$recycle.bin")) {
        return true;
    }
    if (ContainsSubstr(normPath, L"\\program files\\") ||
        ContainsSubstr(normPath, L"\\program files (x86)\\") ||
        ContainsSubstr(normPath, L"\\etc\\ssl\\")) {
        return true;
    }
    return false;
}

static bool IsStrictScratchZone(const std::vector<std::wstring>& segs,
                                const std::wstring& normPath)
{
    if (IsSystemCorePath(segs, normPath)) return true;

    static const std::unordered_set<std::wstring> kScratchDirs = {
        L"temp", L"tmp", L"cache", L".cache", L"logs", L"log", L"debug",
        L"telemetry", L"statsig", L"crashpad", L"gpucache", L"code cache",
        L"shell-snapshots", L"blob_storage", L"node_modules", L"__pycache__",
        L".pytest_cache", L".mypy_cache", L".ruff_cache", L".bun", L".local",
        L".git", L"npm-cache", L"pnpm-store", L"pnpm", L"node-compile-cache",
        L"xdg_cache", L"windowsapps", L"windows kits", L"opera stable"
    };
    for (size_t i = 0; i + 1 < segs.size(); ++i) {
        if (IsInSet(segs[i], kScratchDirs)) return true;
        if (segs[i].size() > 7 && segs[i].compare(segs[i].size() - 7, 7, L".tmpdir") == 0) {
            return true;
        }
    }
    if (ContainsSubstr(normPath, L"\\appdata\\local\\") ||
        ContainsSubstr(normPath, L"\\appdata\\roaming\\npm\\") ||
        ContainsSubstr(normPath, L"\\appdata\\roaming\\opera software\\") ||
        ContainsSubstr(normPath, L"\\chrome\\user data\\") ||
        ContainsSubstr(normPath, L"\\edge\\user data\\")) {
        return true;
    }
    return false;
}

static bool IsSafeFoldDirectory(const std::wstring& normDir,
                                const std::vector<std::wstring>& dirSegs,
                                const std::wstring& procStem)
{
    if (dirSegs.size() < 2) return false;
    if (dirSegs.size() == 2 &&
        dirSegs[1] != L"windows" && dirSegs[1] != L"$extend" &&
        dirSegs[1] != L"tmp" && dirSegs[1] != L"temp") {
        return false;
    }
    if (dirSegs.size() == 3 && dirSegs[1] == L"users") return false;
    if (IsProtectedPersonalPath(dirSegs, normDir)) return false;

    static const std::unordered_set<std::wstring> kFoldableZones = {
        L"temp", L"tmp", L"cache", L".cache", L"logs", L"debug", L"telemetry",
        L"statsig", L"crashpad", L"gpucache", L"code cache", L"node_modules",
        L"__pycache__", L".bun", L".local", L".git", L"appdata", L"pnpm",
        L"pnpm-store", L"npm-cache", L"node-compile-cache", L"xdg_cache",
        L"program files", L"program files (x86)", L"$extend", L"windows"
    };
    for (const auto& s : dirSegs) {
        if (IsInSet(s, kFoldableZones)) return true;
        if (!procStem.empty() &&
            (s == L"." + procStem || s == procStem)) {
            return true;
        }
    }
    return false;
}

static bool IsMeaningfulUserExt(const std::wstring& ext)
{
    static const std::unordered_set<std::wstring> kUserExts = {
        L".c", L".cc", L".cpp", L".cxx", L".h", L".hh", L".hpp",
        L".rs", L".go", L".py", L".ts", L".tsx", L".js", L".jsx",
        L".java", L".cs", L".swift", L".kt", L".rb", L".php",
        L".md", L".txt", L".rst", L".org", L".tex",
        L".doc", L".docx", L".pdf", L".xls", L".xlsx", L".ppt", L".pptx", L".csv",
        L".yaml", L".yml", L".toml", L".ini", L".sql", L".html", L".css",
        L".env", L".pem", L".key", L".crt", L".pub",
        L".png", L".jpg", L".jpeg", L".webp", L".svg", L".mp4", L".wav",
        L".zip", L".7z", L".tar", L".gz", L".ps1", L".sh", L".bat", L".cmake"
    };
    return IsInSet(ext, kUserExts);
}

static bool IsEphemeralExt(const std::wstring& ext, const std::wstring& fileNameLower)
{
    static const std::unordered_set<std::wstring> kEphExts = {
        L".tmp", L".tmpdir", L".temp", L".bak", L".swp", L".swo",
        L".lock", L".lck", L".pid", L".log", L".crdownload", L".part",
        L".obj", L".o", L".pdb", L".ilk", L".pch", L".ipch", L".tlog", L".pyc", L".pyo",
        L".pf", L".nls", L".idx", L".pack"
    };
    if (IsInSet(ext, kEphExts)) return true;
    auto endsWith = [&](const wchar_t* suf) {
        std::wstring s(suf);
        return fileNameLower.size() > s.size() &&
               fileNameLower.compare(fileNameLower.size() - s.size(), s.size(), s) == 0;
    };
    return endsWith(L"-wal") || endsWith(L"-shm") || endsWith(L"-journal") || endsWith(L".log.1");
}

static bool IsExecutableExt(const std::wstring& ext)
{
    static const std::unordered_set<std::wstring> kExecExts = {
        L".exe", L".dll", L".sys", L".mui", L".cat", L".ocx", L".com"
    };
    return IsInSet(ext, kExecExts);
}

static bool IsReadableUtf8Text(const std::vector<uint8_t>& data)
{
    if (data.empty()) return false;
    size_t checkLen = std::min<size_t>(data.size(), 4096);
    size_t ctrlCount = 0;
    for (size_t i = 0; i < checkLen; ++i) {
        uint8_t b = data[i];
        if (b == 0x00) return false;
        if (b < 0x20 && b != '\t' && b != '\n' && b != '\r') {
            ++ctrlCount;
        }
    }
    return ctrlCount * 20 < checkLen;
}

static bool HasCacheOrDbMagic(const std::vector<uint8_t>& data)
{
    if (data.size() >= 16) {
        const char* sqlite = "SQLite format 3";
        if (std::equal(sqlite, sqlite + 15, reinterpret_cast<const char*>(data.data()))) {
            return true;
        }
    }
    if (data.size() >= 4) {
        if ((data[0] == 0x1F && data[1] == 0x8B) ||
            (data[0] == 0x28 && data[1] == 0xB5 && data[2] == 0x2F && data[3] == 0xFD) ||
            (data[0] == 0x04 && data[1] == 0x22 && data[2] == 0x4D && data[3] == 0x18) ||
            (data[0] == 0x4D && data[1] == 0x5A)) {
            return true;
        }
    }
    return false;
}

} // anonymous namespace

NoiseDetector::NoiseDetector(NoiseConfig cfg)
    : cfg_(std::move(cfg))
{
}

void NoiseDetector::SetConfig(const NoiseConfig& cfg)
{
    std::lock_guard<std::mutex> lock(mutex_);
    cfg_ = cfg;
}

NoiseConfig NoiseDetector::GetConfig() const
{
    std::lock_guard<std::mutex> lock(mutex_);
    return cfg_;
}

void NoiseDetector::SetAllowlist(const std::vector<std::wstring>& patterns)
{
    std::lock_guard<std::mutex> lock(mutex_);
    allowlistNorm_.clear();
    allowlistNorm_.reserve(patterns.size());
    for (const auto& p : patterns) {
        allowlistNorm_.push_back(NormalizePathKey(p));
    }
}

void NoiseDetector::SetEnvTable(const std::vector<std::pair<std::wstring, std::wstring>>& envTable)
{
    std::lock_guard<std::mutex> lock(mutex_);
    envTable_ = envTable;
}

bool NoiseDetector::MatchesAllowlistLocked(const std::wstring& normPath) const
{
    for (const auto& pat : allowlistNorm_) {
        if (!pat.empty() && WildcardMatchW(pat.c_str(), normPath.c_str())) {
            return true;
        }
    }
    return false;
}

NoiseDetector::PathRecord& NoiseDetector::GetOrCreateRecordLocked(const std::wstring& normKey,
                                                                  const std::wstring& origPath,
                                                                  uint64_t nowMs)
{
    auto it = records_.find(normKey);
    if (it != records_.end()) {
        lruOrder_.splice(lruOrder_.begin(), lruOrder_, it->second.second);
        return it->second.first;
    }

    if (records_.size() >= kMaxTrackedPaths && !lruOrder_.empty()) {
        std::wstring victim = lruOrder_.back();
        lruOrder_.pop_back();
        records_.erase(victim);
    }

    lruOrder_.push_front(normKey);
    PathRecord rec;
    rec.normKey = normKey;
    rec.originalPath = origPath;
    rec.lastEventMs = nowMs;
    rec.lastDecayMs = nowMs;
    auto res = records_.emplace(normKey, std::make_pair(std::move(rec), lruOrder_.begin()));
    return res.first->second.first;
}

NoiseCandidate NoiseDetector::ObserveEvent(const NoiseEvent& ev)
{
    std::lock_guard<std::mutex> lock(mutex_);
    if (cfg_.mode == "off" || ev.path.empty()) {
        return {};
    }

    std::wstring normKey = NormalizePathKey(ev.path);
    PathRecord& rec = GetOrCreateRecordLocked(normKey, ev.path, ev.timestampMs);
    rec.lastEventMs = ev.timestampMs;
    ++rec.totalHits;

    if (rec.processName.empty()) {
        rec.processName = ev.processName;
    }

    if (ev.knownPreExisting) {
        rec.preExisting = true;
    }

    if (ev.opcode == 64) { // Create
        if (!rec.createdInSession && !rec.preExisting) {
            rec.createdInSession = true;
            rec.creatorPid = ev.pid;
            rec.createMs = ev.timestampMs;
        }
    } else if (ev.opcode == 67) { // Read
        if (rec.createdInSession && rec.creatorPid != 0 && ev.pid != 0 && ev.pid != rec.creatorPid) {
            rec.consumedByOtherProcess = true;
        }
    } else if (ev.opcode == 68 || ev.opcode == 66 || ev.opcode == 69) { // Write / Close / SetInfo
        if (!rec.createdInSession) {
            rec.preExisting = true;
        }
        rec.writeTimesMs.push_back(ev.timestampMs);
        while (!rec.writeTimesMs.empty() &&
               ev.timestampMs > rec.writeTimesMs.front() + 300000ULL) {
            rec.writeTimesMs.erase(rec.writeTimesMs.begin());
        }
        if (ev.hasFileSize) {
            if (ev.fileSize > 0) rec.zeroByteOnly = false;
            if (rec.hasLastSize) {
                if (ev.fileSize > rec.lastSize) {
                    ++rec.monotonicGrowCount;
                } else if (ev.fileSize == rec.lastSize && ev.fileSize > 0) {
                    ++rec.sameSizeWriteCount;
                } else {
                    rec.monotonicGrowCount = 0;
                }
            }
            rec.lastSize = ev.fileSize;
            rec.hasLastSize = true;
        }
    } else if (ev.opcode == 70) { // Delete
        if (rec.createdInSession) {
            rec.deletedAfterCreate = true;
        } else {
            rec.preExisting = true;
        }
    } else if (ev.opcode == 71) { // Rename
        if (rec.createdInSession) {
            rec.renamedAfterCreate = true;
        } else {
            rec.preExisting = true;
        }
    }

    return EvaluateLocked(rec, ev.timestampMs);
}

NoiseCandidate NoiseDetector::InspectContent(const std::wstring& path,
                                             const std::vector<uint8_t>& data,
                                             uint64_t nowMs)
{
    std::lock_guard<std::mutex> lock(mutex_);
    if (cfg_.mode == "off" || path.empty()) return {};

    std::wstring normKey = NormalizePathKey(path);
    PathRecord& rec = GetOrCreateRecordLocked(normKey, path, nowMs);
    rec.hasLastSize = true;
    rec.lastSize = data.size();
    if (!data.empty()) rec.zeroByteOnly = false;

    std::wstring fnLower = ToLowerW(GetFileName(rec.normKey));
    std::wstring ext = GetOutermostExt(fnLower);
    bool isEphemeralName = IsEphemeralExt(ext, fnLower) || LooksLikeRandomTempName(fnLower);

    if (HasCacheOrDbMagic(data)) {
        rec.contentScore = 20;
        rec.contentRule = "cache_db_magic";
        rec.contentDetail = "命中数据库或压缩缓存魔数";
    } else if (!IsReadableUtf8Text(data) && data.size() > 2U * 1024U * 1024U &&
               rec.writeTimesMs.size() >= 3) {
        rec.contentScore = 20;
        rec.contentRule = "large_binary_churn";
        rec.contentDetail = "大于 2MB 的高频改写二进制文件";
    } else if (!isEphemeralName && IsReadableUtf8Text(data) && data.size() < 512U * 1024U) {
        rec.contentScore = -15;
        rec.contentRule = "readable_utf8";
        rec.contentDetail = "小于 512KB 的可读 UTF-8 文本";
    } else {
        rec.contentScore = 0;
        rec.contentRule.clear();
        rec.contentDetail.clear();
    }

    return EvaluateLocked(rec, nowMs);
}

void NoiseDetector::DecayStaleEntries(uint64_t nowMs)
{
    std::lock_guard<std::mutex> lock(mutex_);
    for (auto it = records_.begin(); it != records_.end(); ) {
        PathRecord& rec = it->second.first;
        if (nowMs > rec.lastEventMs + 600000ULL) {
            lruOrder_.erase(it->second.second);
            it = records_.erase(it);
            continue;
        }
        if (nowMs > rec.lastDecayMs + 60000ULL) {
            while (!rec.writeTimesMs.empty() &&
                   nowMs > rec.writeTimesMs.front() + 300000ULL) {
                rec.writeTimesMs.erase(rec.writeTimesMs.begin());
            }
            rec.monotonicGrowCount /= 2;
            rec.sameSizeWriteCount /= 2;
            rec.lastDecayMs = nowMs;
        }
        ++it;
    }
}

std::wstring NoiseDetector::ComputeSuggestedPatternLocked(const PathRecord& rec,
                                                          bool inStrictScratchZone) const
{
    std::wstring parentOrig = GetParentDir(rec.originalPath);
    std::wstring parentNorm = NormalizePathKey(parentOrig);
    std::wstring fileNameLower = ToLowerW(GetFileName(rec.originalPath));
    std::wstring ext = GetOutermostExt(fileNameLower);
    std::wstring procStem = GetProcessStem(rec.processName);

    std::wstring chosen = rec.originalPath;
    auto dirIt = dirStats_.find(parentNorm);
    if (dirIt != dirStats_.end() && !parentOrig.empty()) {
        const DirStats& ds = dirIt->second;
        auto dirSegs = SplitSegments(parentNorm);

        bool canFoldDir = inStrictScratchZone &&
                          static_cast<int>(ds.noisyFiles.size()) >= cfg_.dirMergeThreshold &&
                          ds.normalFiles.empty() &&
                          ds.preExistingTouched == 0 &&
                          IsSafeFoldDirectory(parentNorm, dirSegs, procStem);
        if (canFoldDir) {
            chosen = parentOrig + L"\\*";
        } else if (!ext.empty() && IsEphemeralExt(ext, fileNameLower)) {
            auto extIt = ds.noisyByExt.find(ext);
            if (extIt != ds.noisyByExt.end() &&
                static_cast<int>(extIt->second.size()) >= cfg_.dirMergeThreshold) {
                chosen = parentOrig + L"\\*" + ext;
            }
        }
    }

    return CollapseEnvVars(chosen, envTable_);
}

NoiseCandidate NoiseDetector::EvaluateLocked(PathRecord& rec, uint64_t nowMs)
{
    NoiseCandidate cand;
    cand.samplePath = ToUtf8(rec.originalPath);
    cand.processName = ToUtf8(rec.processName);
    cand.hitCount = rec.totalHits;

    if (MatchesAllowlistLocked(rec.normKey)) {
        cand.veto = HardVeto::Allowlist;
        cand.decision = NoiseDecision::Normal;
        cand.reasons.push_back({"veto", "allowlist", 0, "命中用户放行名单"});
        return cand;
    }

    auto segs = SplitSegments(rec.normKey);
    std::wstring fileNameLower = ToLowerW(GetFileName(rec.normKey));
    std::wstring ext = GetOutermostExt(fileNameLower);
    std::wstring procStem = GetProcessStem(rec.processName);

    bool isPersonal = IsProtectedPersonalPath(segs, rec.normKey);
    bool isAgentCfg = IsAgentConfigAsset(segs, fileNameLower);
    bool isSysCore  = IsSystemCorePath(segs, rec.normKey);
    bool inStrictScratch = IsStrictScratchZone(segs, rec.normKey);
    bool isExec = IsExecutableExt(ext);

    // 动态进程归属匹配（自动覆盖 .opencode、.claude、.cursor、.config/<proc> 等，零硬编码）
    bool matchesProcAffinity = false;
    if (!procStem.empty() && procStem.size() >= 3) {
        std::wstring dotProc = L"." + procStem;
        for (size_t i = 0; i + 1 < segs.size(); ++i) {
            if (segs[i] == dotProc || segs[i] == procStem ||
                segs[i].rfind(procStem, 0) == 0) {
                matchesProcAffinity = true;
                break;
            }
        }
        if (!matchesProcAffinity &&
            (fileNameLower.rfind(dotProc, 0) == 0 || fileNameLower == procStem + L".md")) {
            matchesProcAffinity = true;
        }
    }

    // 1. 维度 A: 归属与区域 S_own [-35, +40]
    int sOwn = 0;
    if (isPersonal) {
        sOwn -= 35;
        cand.reasons.push_back({"own", "personal_zone", -35, "位于用户个人高价值目录"});
    }
    if (isAgentCfg) {
        sOwn -= 25;
        cand.reasons.push_back({"own", "agent_config_asset", -25, "命中 Agent 技能或核心配置资产"});
    }
    if (isSysCore && !isPersonal && !isAgentCfg) {
        sOwn += 40;
        cand.reasons.push_back({"own", "system_core_zone", 40, "位于操作系统核心或程序安装目录"});
    } else if (inStrictScratch && !isPersonal && !isAgentCfg) {
        sOwn += 40;
        cand.reasons.push_back({"own", "strict_scratch_zone", 40, "位于系统临时区、缓存区或运行时状态目录"});
    } else if (matchesProcAffinity && !isPersonal && !isAgentCfg) {
        sOwn += 35;
        cand.reasons.push_back({"own", "process_self_dir", 35, "命中当前进程自身隐藏或配置目录"});
    } else if (!isPersonal && !isAgentCfg &&
               (ContainsSubstr(rec.normKey, L"\\.agents\\") ||
                ContainsSubstr(rec.normKey, L"\\.sisyphus") ||
                ContainsSubstr(rec.normKey, L"\\appdata\\roaming\\"))) {
        sOwn += 30;
        inStrictScratch = true;
        cand.reasons.push_back({"own", "runtime_ecosystem_dir", 30, "位于工具链或应用漫游数据目录"});
    } else if (isExec && !isPersonal) {
        sOwn += 40;
        cand.reasons.push_back({"own", "executable_runtime_access", 40, "命令行或可执行程序模块访问"});
    }
    sOwn = std::max(-35, std::min(40, sOwn));

    // 2. 维度 B: 生命周期 S_life [-50, +45]
    int sLife = 0;
    if (rec.createdInSession) {
        uint64_t ageMs = (nowMs >= rec.createMs) ? (nowMs - rec.createMs) : 0;
        uint64_t ephMs = static_cast<uint64_t>(cfg_.ephemeralSec) * 1000ULL;
        uint64_t survMs = static_cast<uint64_t>(cfg_.survivalSec) * 1000ULL;

        if (rec.deletedAfterCreate) {
            if (ageMs <= ephMs) {
                sLife += 40;
                cand.reasons.push_back({"life", "ephemeral_delete_fast", 40, "自建后极短时间内被删除"});
            } else if (ageMs <= survMs) {
                sLife += 25;
                cand.reasons.push_back({"life", "ephemeral_delete_short", 25, "自建后短时间内被删除"});
            }
        } else if (rec.renamedAfterCreate && ageMs <= 3000ULL) {
            sLife += 30;
            cand.reasons.push_back({"life", "atomic_temp_swap", 30, "自建写入后迅速重命名替身"});
        } else if (ageMs > survMs && (!rec.hasLastSize || !rec.zeroByteOnly)) {
            sLife -= 20;
            cand.reasons.push_back({"life", "survived_artifact", -20, "AI 自建非空文件稳定留存"});
        }

        if (rec.hasLastSize && rec.zeroByteOnly && rec.writeTimesMs.size() >= 3) {
            sLife += 20;
            cand.reasons.push_back({"life", "zero_byte_churn", 20, "反复 0 字节触碰或锁文件写入"});
        }
        if (rec.consumedByOtherProcess) {
            sLife -= 30;
            cand.reasons.push_back({"life", "consumed_by_other_proc", -30, "已被其他进程读取或消费"});
        }
    }
    sLife = std::max(-50, std::min(45, sLife));

    // 3. 维度 C: 命名与后缀 S_name [-20, +35]（最外层后缀优先）
    int sName = 0;
    if (isExec) {
        sName += 35;
        cand.reasons.push_back({"name", "executable_binary", 35, "可执行文件或系统二进制模块"});
    } else if (ContainsSubstr(rec.normKey, L"\\$extend\\") ||
               ContainsSubstr(rec.normKey, L"\\$recycle.bin\\") ||
               (!fileNameLower.empty() && fileNameLower[0] == L'$')) {
        sName += 35;
        cand.reasons.push_back({"name", "os_metadata_object", 35, "NTFS 内核元数据或回收站系统对象"});
    } else if (IsEphemeralExt(ext, fileNameLower)) {
        int ephDelta = inStrictScratch ? 35 : 30;
        sName += ephDelta;
        cand.reasons.push_back({"name", "ephemeral_extension", ephDelta, "临时、锁、日志或编译产物后缀"});
    } else if (fileNameLower.size() > 1 && fileNameLower[0] == L'.' &&
               !isPersonal && !isAgentCfg) {
        sName += 20;
        cand.reasons.push_back({"name", "tool_dotfile", 20, "工具链或 Agent 隐藏点文件"});
    } else if (IsMeaningfulUserExt(ext) || fileNameLower == L"cmakelists.txt" ||
               fileNameLower == L"makefile" || fileNameLower == L"dockerfile") {
        sName -= 20;
        cand.reasons.push_back({"name", "meaningful_user_ext", -20, "常见文档、代码或配置后缀"});
    }

    bool parentLooksTemp = (segs.size() >= 2 && LooksLikeRandomTempName(segs[segs.size() - 2]));
    bool inTempRoot = ContainsSubstr(rec.normKey, L"\\tmp\\") || ContainsSubstr(rec.normKey, L"\\temp\\");

    if ((LooksLikeRandomTempName(fileNameLower) || parentLooksTemp ||
         (inTempRoot && ext.empty() && !isPersonal && !isAgentCfg)) &&
        !IsMeaningfulUserExt(ext)) {
        int rndDelta = inStrictScratch ? 35 : 15;
        sName += rndDelta;
        cand.reasons.push_back({"name", "random_temp_name", rndDelta, "随机哈希、临时目录探针或临时命名模式"});
    }
    sName = std::max(-20, std::min(35, sName));

    // 4. 维度 D: 时序写入特征 S_freq [0, +30]
    int sFreq = 0;
    if (rec.createdInSession || inStrictScratch || matchesProcAffinity) {
        int in10s = 0;
        int in30s = 0;
        for (uint64_t ts : rec.writeTimesMs) {
            if (nowMs >= ts) {
                if (nowMs - ts <= 10000ULL) ++in10s;
                if (nowMs - ts <= 30000ULL) ++in30s;
            }
        }
        if (in30s >= 30) {
            sFreq += 25;
            cand.reasons.push_back({"freq", "write_storm_30s", 25, "30 秒内高频写入超过 30 次"});
        } else if (in10s >= 10) {
            sFreq += 15;
            cand.reasons.push_back({"freq", "write_storm_10s", 15, "10 秒内高频写入超过 10 次"});
        }
        if (rec.monotonicGrowCount >= 5) {
            sFreq += 20;
            cand.reasons.push_back({"freq", "append_only_log", 20, "连续纯追加日志写入模式"});
        }
        if (rec.sameSizeWriteCount >= 8) {
            sFreq += 20;
            cand.reasons.push_back({"freq", "heartbeat_overwrite", 20, "同尺寸高频原地覆写"});
        }
    }
    sFreq = std::max(0, std::min(30, sFreq));

    // 5. 维度 E: 懒加载内容特征 S_content [-15, +20]
    int sContent = std::max(-15, std::min(20, rec.contentScore));
    if (sContent != 0 && !rec.contentRule.empty()) {
        cand.reasons.push_back({"content", rec.contentRule, sContent, rec.contentDetail});
    }

    int total = std::max(-60, std::min(120, sOwn + sLife + sName + sFreq + sContent));
    int posDims = (sOwn > 0 ? 1 : 0) + (sLife > 0 ? 1 : 0) + (sName > 0 ? 1 : 0)
                + (sFreq > 0 ? 1 : 0) + (sContent > 0 ? 1 : 0);

    // 判定硬性否决红线
    HardVeto veto = HardVeto::None;
    if (isPersonal || isAgentCfg) {
        veto = HardVeto::ProtectedAsset;
        cand.reasons.push_back({"veto", "protected_asset", 0, "触发高价值个人或配置资产保护红线"});
    } else if (rec.preExisting && !inStrictScratch && !isExec && !matchesProcAffinity) {
        veto = HardVeto::PreExistingFile;
        cand.reasons.push_back({"veto", "pre_existing_file", 0, "存量文件防越权红线，禁止自动静音"});
    }

    cand.score = total;
    cand.positiveDims = posDims;
    cand.veto = veto;

    std::wstring parentNorm = NormalizePathKey(GetParentDir(rec.originalPath));
    if (!parentNorm.empty()) {
        DirStats& ds = dirStats_[parentNorm];
        if (rec.preExisting && !isExec && !inStrictScratch) {
            ++ds.preExistingTouched;
            ds.allCreatedByAgent = false;
        }
        if (total >= cfg_.suggestThreshold && veto == HardVeto::None) {
            ds.noisyFiles.insert(rec.normKey);
            if (!rec.createdInSession && !inStrictScratch) ds.allCreatedByAgent = false;
            if (!ext.empty()) ds.noisyByExt[ext].insert(rec.normKey);
        } else if (total < cfg_.suggestThreshold) {
            ds.normalFiles.insert(rec.normKey);
        }
    }

    bool canAutoMute = (cfg_.mode == "auto") &&
                       (total >= cfg_.autoThreshold) &&
                       (posDims >= 2) &&
                       (veto == HardVeto::None) &&
                       (inStrictScratch || isExec || matchesProcAffinity);

    if (canAutoMute) {
        cand.decision = NoiseDecision::AutoMute;
        cand.autoMuted = true;
    } else if (total >= cfg_.suggestThreshold && veto != HardVeto::Allowlist) {
        cand.decision = NoiseDecision::Suggest;
    } else {
        cand.decision = NoiseDecision::Normal;
    }

    if (cand.decision != NoiseDecision::Normal) {
        std::wstring suggestedW = ComputeSuggestedPatternLocked(rec, inStrictScratch || matchesProcAffinity);
        cand.suggestedPattern = ToUtf8(suggestedW);
        std::wstring patKey = NormalizePathKey(suggestedW);

        // 若当前归并成了目录通配符 dir\*，自动吸收并移除已被该通配符覆盖的单个子文件候选，避免重复刷屏
        bool isDirWildcard = (patKey.size() >= 2 && patKey.compare(patKey.size() - 2, 2, L"\\*") == 0);
        int absorbedHits = 0;
        if (isDirWildcard) {
            std::wstring prefix = patKey.substr(0, patKey.size() - 1); // 含尾部反斜杠
            for (auto pit = patternToId_.begin(); pit != patternToId_.end(); ) {
                if (pit->first != patKey && pit->first.rfind(prefix, 0) == 0) {
                    auto cit = candidates_.find(pit->second);
                    if (cit != candidates_.end()) {
                        absorbedHits += cit->second.hitCount;
                        candidates_.erase(cit);
                    }
                    pit = patternToId_.erase(pit);
                } else {
                    ++pit;
                }
            }
        }

        auto it = patternToId_.find(patKey);
        if (it == patternToId_.end()) {
            cand.id = "noise_" + std::to_string(nextCandidateId_++);
            cand.hitCount += absorbedHits;
            patternToId_[patKey] = cand.id;
            candidates_[cand.id] = cand;
        } else {
            cand.id = it->second;
            cand.hitCount = std::max(cand.hitCount, candidates_[cand.id].hitCount + 1) + absorbedHits;
            cand.autoMuted = cand.autoMuted || candidates_[cand.id].autoMuted;
            candidates_[cand.id] = cand;
        }
    }

    return cand;
}

std::vector<NoiseCandidate> NoiseDetector::ListCandidates() const
{
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<NoiseCandidate> out;
    out.reserve(candidates_.size());
    for (const auto& kv : candidates_) {
        out.push_back(kv.second);
    }
    std::sort(out.begin(), out.end(), [](const NoiseCandidate& a, const NoiseCandidate& b) {
        if (a.score != b.score) return a.score > b.score;
        return a.hitCount > b.hitCount;
    });
    return out;
}

bool NoiseDetector::AcceptCandidate(const std::string& id, std::wstring& outPattern)
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = candidates_.find(id);
    if (it == candidates_.end()) return false;
    outPattern = ToWide(it->second.suggestedPattern);
    it->second.autoMuted = true;
    it->second.decision = NoiseDecision::AutoMute;
    return true;
}

bool NoiseDetector::DismissCandidate(const std::string& id, std::wstring& outAllowPattern)
{
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = candidates_.find(id);
    if (it == candidates_.end()) return false;
    outAllowPattern = ToWide(it->second.suggestedPattern);
    std::wstring patKey = NormalizePathKey(outAllowPattern);
    allowlistNorm_.push_back(patKey);
    patternToId_.erase(patKey);
    candidates_.erase(it);
    return true;
}

bool NoiseDetector::RevertPattern(const std::wstring& pattern)
{
    std::lock_guard<std::mutex> lock(mutex_);
    std::wstring patKey = NormalizePathKey(pattern);
    auto it = patternToId_.find(patKey);
    if (it != patternToId_.end()) {
        candidates_.erase(it->second);
        patternToId_.erase(it);
        return true;
    }
    return false;
}

} // namespace fssentry
