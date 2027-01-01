/// @file sentry_service.cpp
/// @brief 多前端统一业务门面 SentryService 实现

#include "daemon/sentry_service.h"

#include <algorithm>
#include <sstream>

namespace fssentry {

namespace {

static bool IsBinaryData(const std::vector<uint8_t>& data)
{
    size_t n = (std::min)(data.size(), size_t(4096));
    for (size_t i = 0; i < n; ++i) {
        if (data[i] == 0) return true;
    }
    return false;
}

static const char* DiffOpName(DiffOp op)
{
    switch (op) {
        case DiffOp::Add:     return "add";
        case DiffOp::Remove:  return "remove";
        case DiffOp::Context: return "context";
    }
    return "context";
}

} // anonymous namespace

SentryService::SentryService(ISentryBackend& backend, EventBus& eventBus)
    : backend_(backend)
    , eventBus_(eventBus)
{
}

void SentryService::RegisterHandlers(RpcDispatcher& dispatcher)
{
    dispatcher.Register("status.get",      [this](const RpcRequest& r) { return HandleStatusGet(r); });
    dispatcher.Register("config.reload",   [this](const RpcRequest& r) { return HandleConfigReload(r); });
    dispatcher.Register("config.set_repo_path", [this](const RpcRequest& r) { return HandleConfigSetRepoPath(r); });
    dispatcher.Register("config.set_quota",     [this](const RpcRequest& r) { return HandleConfigSetQuota(r); });
    dispatcher.Register("storage.prune",        [this](const RpcRequest& r) { return HandleStoragePrune(r); });
    dispatcher.Register("tree.list",       [this](const RpcRequest& r) { return HandleTreeList(r); });
    dispatcher.Register("version.list",    [this](const RpcRequest& r) { return HandleVersionList(r); });
    dispatcher.Register("version.show",    [this](const RpcRequest& r) { return HandleVersionShow(r); });
    dispatcher.Register("version.diff",    [this](const RpcRequest& r) { return HandleVersionDiff(r); });
    dispatcher.Register("version.restore", [this](const RpcRequest& r) { return HandleVersionRestore(r); });
    dispatcher.Register("branch.switch",   [this](const RpcRequest& r) { return HandleBranchSwitch(r); });
    dispatcher.Register("branch.delete",   [this](const RpcRequest& r) { return HandleBranchDelete(r); });
    dispatcher.Register("file.delete",     [this](const RpcRequest& r) { return HandleFileDelete(r); });
    dispatcher.Register("folder.delete",   [this](const RpcRequest& r) { return HandleFolderDelete(r); });
    dispatcher.Register("snapshot.capture",[this](const RpcRequest& r) { return HandleSnapshotCapture(r); });
    dispatcher.Register("timeline.list",   [this](const RpcRequest& r) { return HandleTimelineList(r); });
    dispatcher.Register("noise.list",      [this](const RpcRequest& r) { return HandleNoiseList(r); });
    dispatcher.Register("noise.accept",    [this](const RpcRequest& r) { return HandleNoiseAccept(r); });
    dispatcher.Register("noise.dismiss",   [this](const RpcRequest& r) { return HandleNoiseDismiss(r); });
    dispatcher.Register("noise.revert",    [this](const RpcRequest& r) { return HandleNoiseRevert(r); });
    dispatcher.Register("blacklist.list",  [this](const RpcRequest& r) { return HandleBlacklistList(r); });
    dispatcher.Register("blacklist.add",   [this](const RpcRequest& r) { return HandleBlacklistAdd(r); });
    dispatcher.Register("process.add",     [this](const RpcRequest& r) { return HandleProcessAdd(r); });
    dispatcher.Register("process.remove",  [this](const RpcRequest& r) { return HandleProcessRemove(r); });
    dispatcher.Register("process.list",    [this](const RpcRequest& r) { return HandleProcessList(r); });
    dispatcher.Register("process.running", [this](const RpcRequest& r) { return HandleProcessRunning(r); });
}

RpcResponse SentryService::HandleStatusGet(const RpcRequest& req)
{
    auto st = backend_.GetStatus();
    std::ostringstream oss;
    oss << "{\"repo_path\":" << JsonQuote(st.repoPath)
        << ",\"tracked_files\":" << st.trackedFiles
        << ",\"max_versions\":" << st.maxVersions
        << ",\"rebase_keep\":" << st.rebaseKeep
        << ",\"max_repo_mb\":" << st.maxRepoMb
        << ",\"max_age_days\":" << st.maxAgeDays
        << ",\"max_file_mb\":" << st.maxFileMb
        << ",\"ignore_git_repos\":" << (st.ignoreGitRepos ? "true" : "false")
        << ",\"memory_bytes\":" << st.memoryBytes
        << ",\"repo_size_bytes\":" << st.repoSizeBytes
        << ",\"monitored_pids\":[";
    for (size_t i = 0; i < st.monitoredPids.size(); ++i) {
        if (i > 0) oss << ",";
        oss << st.monitoredPids[i];
    }
    oss << "],\"monitored_processes\":[";
    for (size_t i = 0; i < st.monitoredProcesses.size(); ++i) {
        if (i > 0) oss << ",";
        const auto& p = st.monitoredProcesses[i];
        oss << "{\"pid\":" << p.pid
            << ",\"parent_pid\":" << p.parentPid
            << ",\"name\":" << JsonQuote(p.name)
            << ",\"label\":" << JsonQuote(p.label)
            << ",\"is_root\":" << (p.isRoot ? "true" : "false") << "}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleConfigReload(const RpcRequest& req)
{
    std::string cfgPath = req.GetString("config_path");
    size_t procCount = 0;
    if (!backend_.ReloadConfig(cfgPath, procCount)) {
        return RpcResponse::Error(req.id, -32005, "Failed to reload configuration");
    }
    std::ostringstream oss;
    oss << "{\"reloaded\":true,\"process_count\":" << procCount << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleConfigSetRepoPath(const RpcRequest& req)
{
    std::string repoPath = req.GetString("repo_path");
    if (repoPath.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: repo_path");
    }
    bool migrate = (req.GetString("migrate", "true") != "false");
    bool deleteOld = (req.GetString("delete_old", "true") != "false");
    std::string resolved;
    size_t tracked = 0;
    bool migrated = false;
    bool deletedOld = false;
    std::string err;
    if (!backend_.SetRepoPath(repoPath, migrate, deleteOld, resolved, tracked, migrated, deletedOld, err)) {
        return RpcResponse::Error(req.id, -32005, err.empty() ? "Failed to change repository path" : err);
    }
    std::ostringstream oss;
    oss << "{\"repo_path\":" << JsonQuote(resolved)
        << ",\"tracked_files\":" << tracked
        << ",\"migrated\":" << (migrated ? "true" : "false")
        << ",\"deleted_old\":" << (deletedOld ? "true" : "false")
        << ",\"saved\":true}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleConfigSetQuota(const RpcRequest& req)
{
    auto st = backend_.GetStatus();
    int mv = req.GetInt("max_versions", st.maxVersions);
    int rk = req.GetInt("rebase_keep", st.rebaseKeep);
    int mb = req.GetInt("max_repo_mb", static_cast<int>(st.maxRepoMb));
    int days = req.GetInt("max_age_days", st.maxAgeDays);
    int mf = req.GetInt("max_file_mb", static_cast<int>(st.maxFileMb));
    bool ignoreGit = st.ignoreGitRepos;
    if (req.HasParam("ignore_git_repos")) {
        std::string v = req.GetString("ignore_git_repos");
        ignoreGit = (v == "true" || v == "1");
    }
    if (mv < 0 || rk < 1 || mb < 0 || days < 0 || mf < 0) {
        return RpcResponse::Error(req.id, -32602, "Invalid quota parameters");
    }
    QuotaPruneResult prune;
    std::string err;
    if (!backend_.SetStorageQuota(static_cast<int>(mv), static_cast<int>(rk),
                                  static_cast<uint64_t>(mb), static_cast<int>(days),
                                  static_cast<uint64_t>(mf), ignoreGit, prune, err)) {
        return RpcResponse::Error(req.id, -32005, err.empty() ? "Failed to update storage quota" : err);
    }
    auto next = backend_.GetStatus();
    std::ostringstream oss;
    oss << "{\"ok\":true"
        << ",\"max_versions\":" << next.maxVersions
        << ",\"rebase_keep\":" << next.rebaseKeep
        << ",\"max_repo_mb\":" << next.maxRepoMb
        << ",\"max_age_days\":" << next.maxAgeDays
        << ",\"max_file_mb\":" << next.maxFileMb
        << ",\"ignore_git_repos\":" << (next.ignoreGitRepos ? "true" : "false")
        << ",\"expired_deleted\":" << prune.expiredFilesDeleted
        << ",\"rebased_files\":" << prune.rebasedFiles
        << ",\"evicted_deleted\":" << prune.evictedFilesDeleted
        << ",\"bytes_before\":" << prune.bytesBefore
        << ",\"bytes_after\":" << prune.bytesAfter << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleStoragePrune(const RpcRequest& req)
{
    QuotaPruneResult prune = backend_.PruneStorage();
    std::ostringstream oss;
    oss << "{\"ok\":true"
        << ",\"expired_deleted\":" << prune.expiredFilesDeleted
        << ",\"rebased_files\":" << prune.rebasedFiles
        << ",\"evicted_deleted\":" << prune.evictedFilesDeleted
        << ",\"bytes_before\":" << prune.bytesBefore
        << ",\"bytes_after\":" << prune.bytesAfter << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleTreeList(const RpcRequest& req)
{
    std::string prefix = req.GetString("prefix");
    auto files = backend_.ListFiles(prefix);
    std::ostringstream oss;
    oss << "{\"files\":[";
    for (size_t i = 0; i < files.size(); ++i) {
        if (i > 0) oss << ",";
        oss << "{\"path\":" << JsonQuote(files[i].path)
            << ",\"version_count\":" << files[i].versionCount << "}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleVersionList(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    if (path.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: path");
    }
    std::string branch = req.GetString("branch");
    auto versions = backend_.ListVersions(path, branch);
    auto branches = branch.empty() ? backend_.ListBranches(path) : std::vector<std::string>{};

    std::ostringstream oss;
    oss << "{\"path\":" << JsonQuote(path) << ",\"versions\":[";
    for (size_t i = 0; i < versions.size(); ++i) {
        if (i > 0) oss << ",";
        oss << "{\"version\":" << versions[i].version
            << ",\"timestamp\":" << versions[i].timestamp
            << ",\"file_size\":" << versions[i].fileSize << "}";
    }
    oss << "],\"branches\":[";
    for (size_t i = 0; i < branches.size(); ++i) {
        if (i > 0) oss << ",";
        oss << JsonQuote(branches[i]);
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleVersionShow(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    bool verOk = false;
    int version = req.GetInt("version", -1, &verOk);
    if (path.empty() || !verOk || version < 0) {
        return RpcResponse::Error(req.id, -32602, "Invalid path or version");
    }
    std::string branch = req.GetString("branch");

    std::vector<uint8_t> data;
    if (!backend_.ReadVersionContent(path, version, branch, data)) {
        return RpcResponse::Error(req.id, -32004, "Version not found");
    }

    bool binary = IsBinaryData(data);
    std::ostringstream oss;
    oss << "{\"path\":" << JsonQuote(path)
        << ",\"version\":" << version
        << ",\"size\":" << data.size()
        << ",\"is_binary\":" << (binary ? "true" : "false");
    if (!binary) {
        std::string text(reinterpret_cast<const char*>(data.data()), data.size());
        oss << ",\"content\":" << JsonQuote(text);
    }
    oss << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleVersionDiff(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    bool fromOk = false;
    int fromVer = req.GetInt("from", -1, &fromOk);
    if (path.empty() || !fromOk || fromVer < 0) {
        return RpcResponse::Error(req.id, -32602, "Invalid path or from version");
    }

    std::string toStr = req.GetString("to", "working");
    int contextLines = req.GetInt("context", 3);
    std::string branch = req.GetString("branch");

    std::vector<uint8_t> oldData;
    if (!backend_.ReadVersionContent(path, fromVer, branch, oldData)) {
        return RpcResponse::Error(req.id, -32004, "Source version not found");
    }

    std::vector<uint8_t> newData;
    std::string newLabel;
    bool workingDeleted = false;
    if (toStr == "working") {
        if (!backend_.ReadWorkingFile(path, newData)) {
            // 磁盘上的原文件已被删除（例如 Remove-Item）：按空文件做对比，展示被删内容便于一键恢复
            workingDeleted = true;
            newData.clear();
            newLabel = "working (deleted)";
        } else {
            newLabel = "working";
        }
    } else {
        bool toOk = false;
        int toVer = req.GetInt("to", -1, &toOk);
        if (!toOk || toVer < 0) {
            return RpcResponse::Error(req.id, -32602, "Invalid to version");
        }
        if (!backend_.ReadVersionContent(path, toVer, branch, newData)) {
            return RpcResponse::Error(req.id, -32004, "Target version not found");
        }
        newLabel = "v" + std::to_string(toVer);
    }

    std::string oldLabel = "v" + std::to_string(fromVer);
    DiffResult diff = ComputeLineDiff(oldData, newData, contextLines);
    std::string unified = FormatUnifiedDiff(diff, oldLabel, newLabel);

    std::ostringstream oss;
    oss << "{\"path\":" << JsonQuote(path)
        << ",\"is_binary\":" << (diff.isBinary ? "true" : "false")
        << ",\"truncated\":" << (diff.truncated ? "true" : "false")
        << ",\"working_deleted\":" << (workingDeleted ? "true" : "false")
        << ",\"added\":" << diff.addedLines
        << ",\"removed\":" << diff.removedLines
        << ",\"unified\":" << JsonQuote(unified)
        << ",\"hunks\":[";
    for (size_t i = 0; i < diff.hunks.size(); ++i) {
        if (i > 0) oss << ",";
        const auto& h = diff.hunks[i];
        oss << "{\"old_start\":" << h.oldStart
            << ",\"old_count\":" << h.oldCount
            << ",\"new_start\":" << h.newStart
            << ",\"new_count\":" << h.newCount
            << ",\"lines\":[";
        for (size_t j = 0; j < h.lines.size(); ++j) {
            if (j > 0) oss << ",";
            const auto& l = h.lines[j];
            oss << "{\"op\":" << JsonQuote(DiffOpName(l.op))
                << ",\"old_line\":" << l.oldLineNo
                << ",\"new_line\":" << l.newLineNo
                << ",\"text\":" << JsonQuote(l.text) << "}";
        }
        oss << "]}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleVersionRestore(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    bool verOk = false;
    int version = req.GetInt("version", -1, &verOk);
    if (path.empty() || !verOk || version < 0) {
        return RpcResponse::Error(req.id, -32602, "Invalid path or version");
    }

    RestoreResult res = backend_.RestoreVersion(path, version);
    if (!res.ok) {
        return RpcResponse::Error(req.id, -32005, res.error.empty() ? "Restore failed" : res.error);
    }

    std::ostringstream ev;
    ev << "\"path\":" << JsonQuote(path)
       << ",\"action\":\"restore\""
       << ",\"version\":" << res.version
       << ",\"created_branch\":" << JsonQuote(res.createdBranch);
    eventBus_.Publish("branch.changed", ev.str());

    std::ostringstream oss;
    oss << "{\"restored\":true,\"version\":" << res.version
        << ",\"created_branch\":" << JsonQuote(res.createdBranch) << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleBranchSwitch(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    std::string branch = req.GetString("branch");
    if (path.empty() || branch.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing path or branch");
    }

    int latest = -1;
    std::string err;
    if (!backend_.SwitchBranch(path, branch, latest, err)) {
        return RpcResponse::Error(req.id, -32005, err.empty() ? "Switch branch failed" : err);
    }

    std::ostringstream ev;
    ev << "\"path\":" << JsonQuote(path)
       << ",\"action\":\"switch\""
       << ",\"branch\":" << JsonQuote(branch)
       << ",\"latest_version\":" << latest;
    eventBus_.Publish("branch.changed", ev.str());

    std::ostringstream oss;
    oss << "{\"switched\":true,\"branch\":" << JsonQuote(branch)
        << ",\"latest_version\":" << latest << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleBranchDelete(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    std::string branch = req.GetString("branch");
    if (path.empty() || branch.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing path or branch");
    }
    if (!backend_.DeleteBranch(path, branch)) {
        return RpcResponse::Error(req.id, -32004, "Branch not found");
    }
    std::ostringstream ev;
    ev << "\"path\":" << JsonQuote(path)
       << ",\"action\":\"delete_branch\""
       << ",\"branch\":" << JsonQuote(branch);
    eventBus_.Publish("branch.changed", ev.str());

    return RpcResponse::Success(req.id, "{\"deleted\":true}");
}

RpcResponse SentryService::HandleFileDelete(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    if (path.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing path");
    }
    if (!backend_.DeleteTrackedFile(path)) {
        return RpcResponse::Error(req.id, -32004, "Tracked file not found");
    }
    return RpcResponse::Success(req.id, "{\"deleted\":true}");
}

RpcResponse SentryService::HandleFolderDelete(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    if (path.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: path");
    }
    size_t deletedCount = 0;
    if (!backend_.DeleteTrackedFolder(path, deletedCount)) {
        return RpcResponse::Error(req.id, -32004, "No tracked snapshots found under folder");
    }
    std::ostringstream ev;
    ev << "\"path\":" << JsonQuote(path)
       << ",\"action\":\"delete_folder\""
       << ",\"deleted_count\":" << deletedCount;
    eventBus_.Publish("branch.changed", ev.str());

    std::ostringstream oss;
    oss << "{\"deleted\":true,\"deleted_count\":" << deletedCount << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleSnapshotCapture(const RpcRequest& req)
{
    std::string path = req.GetString("path");
    if (path.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: path");
    }
    bool recursive = (req.GetString("recursive", "true") != "false");
    int maxFilesInt = req.GetInt("max_files", 200);
    if (maxFilesInt <= 0) maxFilesInt = 200;
    if (maxFilesInt > 2000) maxFilesInt = 2000;

    int maxBytesInt = req.GetInt("max_file_bytes", 0);
    if (maxBytesInt < 0) maxBytesInt = 0;

    CaptureResult res = backend_.CaptureSnapshot(
        path,
        recursive,
        static_cast<size_t>(maxFilesInt),
        static_cast<uint64_t>(maxBytesInt));

    for (const auto& item : res.captured) {
        std::ostringstream ev;
        ev << "\"timestamp\":" << item.timestamp
           << ",\"path\":" << JsonQuote(item.path)
           << ",\"version\":" << item.version
           << ",\"file_size\":" << item.fileSize;
        eventBus_.Publish("snapshot.created", ev.str());
    }

    std::ostringstream oss;
    oss << "{\"captured_count\":" << res.captured.size()
        << ",\"skipped\":" << res.skipped
        << ",\"truncated\":" << (res.truncated ? "true" : "false")
        << ",\"captured\":[";
    for (size_t i = 0; i < res.captured.size(); ++i) {
        if (i > 0) oss << ",";
        const auto& item = res.captured[i];
        oss << "{\"path\":" << JsonQuote(item.path)
            << ",\"version\":" << item.version
            << ",\"file_size\":" << item.fileSize
            << ",\"timestamp\":" << item.timestamp << "}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleTimelineList(const RpcRequest& req)
{
    int limitInt = req.GetInt("limit", 500);
    if (limitInt <= 0) limitInt = 500;
    if (limitInt > 5000) limitInt = 5000;

    auto entries = backend_.ListTimeline(static_cast<size_t>(limitInt));
    std::ostringstream oss;
    oss << "{\"entries\":[";
    for (size_t i = 0; i < entries.size(); ++i) {
        if (i > 0) oss << ",";
        const auto& e = entries[i];
        oss << "{\"path\":" << JsonQuote(e.path)
            << ",\"version\":" << e.version
            << ",\"timestamp\":" << e.timestamp
            << ",\"file_size\":" << e.fileSize
            << ",\"working_exists\":" << (e.workingExists ? "true" : "false") << "}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleNoiseList(const RpcRequest& req)
{
    auto items = backend_.ListNoiseCandidates();
    std::ostringstream oss;
    oss << "{\"candidates\":[";
    for (size_t i = 0; i < items.size(); ++i) {
        if (i > 0) oss << ",";
        const auto& c = items[i];
        const char* dec = (c.decision == NoiseDecision::AutoMute) ? "auto_muted"
                        : (c.decision == NoiseDecision::Suggest)  ? "suggest"
                                                                  : "normal";
        oss << "{\"id\":" << JsonQuote(c.id)
            << ",\"pattern\":" << JsonQuote(c.suggestedPattern)
            << ",\"sample_path\":" << JsonQuote(c.samplePath)
            << ",\"process\":" << JsonQuote(c.processName)
            << ",\"score\":" << c.score
            << ",\"positive_dims\":" << c.positiveDims
            << ",\"hits\":" << c.hitCount
            << ",\"decision\":" << JsonQuote(dec)
            << ",\"auto_muted\":" << (c.autoMuted ? "true" : "false")
            << ",\"reasons\":[";
        for (size_t j = 0; j < c.reasons.size(); ++j) {
            if (j > 0) oss << ",";
            oss << "{\"dimension\":" << JsonQuote(c.reasons[j].dimension)
                << ",\"rule\":" << JsonQuote(c.reasons[j].rule)
                << ",\"delta\":" << c.reasons[j].delta
                << ",\"detail\":" << JsonQuote(c.reasons[j].detail) << "}";
        }
        oss << "]}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleNoiseAccept(const RpcRequest& req)
{
    std::string id = req.GetString("id");
    if (id.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: id");
    }
    bool purge = (req.GetString("purge_snapshots") == "true");
    std::string pat;
    if (!backend_.AcceptNoiseCandidate(id, purge, pat)) {
        return RpcResponse::Error(req.id, -32004, "Noise candidate not found");
    }
    std::ostringstream ev;
    ev << "\"id\":" << JsonQuote(id) << ",\"pattern\":" << JsonQuote(pat);
    eventBus_.Publish("noise.auto_muted", ev.str());

    std::ostringstream oss;
    oss << "{\"accepted\":true,\"pattern\":" << JsonQuote(pat) << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleNoiseDismiss(const RpcRequest& req)
{
    std::string id = req.GetString("id");
    if (id.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: id");
    }
    std::string allowPat;
    if (!backend_.DismissNoiseCandidate(id, allowPat)) {
        return RpcResponse::Error(req.id, -32004, "Noise candidate not found");
    }
    std::ostringstream oss;
    oss << "{\"dismissed\":true,\"allow_pattern\":" << JsonQuote(allowPat) << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleNoiseRevert(const RpcRequest& req)
{
    std::string pattern = req.GetString("pattern");
    if (pattern.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: pattern");
    }
    if (!backend_.RevertAutoBlacklist(pattern)) {
        return RpcResponse::Error(req.id, -32004, "Auto-blacklist pattern not found");
    }
    std::ostringstream oss;
    oss << "{\"reverted\":true,\"pattern\":" << JsonQuote(pattern) << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleBlacklistList(const RpcRequest& req)
{
    auto patterns = backend_.ListBlacklistPatterns();
    std::ostringstream oss;
    oss << "{\"patterns\":[";
    for (size_t i = 0; i < patterns.size(); ++i) {
        if (i > 0) oss << ",";
        oss << JsonQuote(patterns[i]);
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleBlacklistAdd(const RpcRequest& req)
{
    std::string pattern = req.GetString("pattern");
    if (pattern.empty()) {
        return RpcResponse::Error(req.id, -32602, "Missing required param: pattern");
    }
    bool purge = (req.GetString("purge_snapshots") != "false");
    size_t purged = 0;
    if (!backend_.AddBlacklistPattern(pattern, purge, purged)) {
        return RpcResponse::Error(req.id, -32005, "Failed to add blacklist pattern");
    }
    std::ostringstream ev;
    ev << "\"pattern\":" << JsonQuote(pattern) << ",\"score\":100";
    eventBus_.Publish("noise.auto_muted", ev.str());

    std::ostringstream oss;
    oss << "{\"added\":true,\"pattern\":" << JsonQuote(pattern)
        << ",\"purged_count\":" << purged << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleProcessAdd(const RpcRequest& req)
{
    std::string procName = req.GetString("name");
    if (!procName.empty()) {
        size_t monitoredCount = 0;
        if (!backend_.RegisterProcessByName(procName, monitoredCount)) {
            return RpcResponse::Error(req.id, -32005, "Failed to register process by name");
        }
        std::ostringstream ev;
        ev << "\"action\":\"add\""
           << ",\"name\":" << JsonQuote(procName)
           << ",\"monitored_count\":" << monitoredCount;
        eventBus_.Publish("process.changed", ev.str());

        std::ostringstream oss;
        oss << "{\"registered\":true,\"name\":" << JsonQuote(procName)
            << ",\"monitored_count\":" << monitoredCount << "}";
        return RpcResponse::Success(req.id, oss.str());
    }

    bool pidOk = false;
    int pidVal = req.GetInt("pid", -1, &pidOk);
    if (!pidOk || pidVal <= 0) {
        return RpcResponse::Error(req.id, -32602, "Invalid or missing required param: pid or name");
    }
    std::string label = req.GetString("label");
    bool includeChildren = (req.GetString("include_children", "true") != "false");

    size_t monitoredCount = 0;
    if (!backend_.RegisterProcess(static_cast<uint32_t>(pidVal), label, includeChildren, monitoredCount)) {
        return RpcResponse::Error(req.id, -32005, "Failed to register process");
    }

    std::ostringstream ev;
    ev << "\"action\":\"add\""
       << ",\"pid\":" << pidVal
       << ",\"label\":" << JsonQuote(label)
       << ",\"include_children\":" << (includeChildren ? "true" : "false")
       << ",\"monitored_count\":" << monitoredCount;
    eventBus_.Publish("process.changed", ev.str());

    std::ostringstream oss;
    oss << "{\"registered\":true,\"pid\":" << pidVal
        << ",\"include_children\":" << (includeChildren ? "true" : "false")
        << ",\"monitored_count\":" << monitoredCount << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleProcessRemove(const RpcRequest& req)
{
    bool pidOk = false;
    int pidVal = req.GetInt("pid", -1, &pidOk);
    if (!pidOk || pidVal <= 0) {
        return RpcResponse::Error(req.id, -32602, "Invalid or missing required param: pid");
    }

    size_t monitoredCount = 0;
    if (!backend_.UnregisterProcess(static_cast<uint32_t>(pidVal), monitoredCount)) {
        return RpcResponse::Error(req.id, -32004, "Process not found in monitored set");
    }

    std::ostringstream ev;
    ev << "\"action\":\"remove\""
       << ",\"pid\":" << pidVal
       << ",\"monitored_count\":" << monitoredCount;
    eventBus_.Publish("process.changed", ev.str());

    std::ostringstream oss;
    oss << "{\"removed\":true,\"pid\":" << pidVal
        << ",\"monitored_count\":" << monitoredCount << "}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleProcessList(const RpcRequest& req)
{
    auto pids = backend_.ListMonitoredPids();
    auto procs = backend_.ListMonitoredProcesses();
    std::ostringstream oss;
    oss << "{\"monitored_pids\":[";
    for (size_t i = 0; i < pids.size(); ++i) {
        if (i > 0) oss << ",";
        oss << pids[i];
    }
    oss << "],\"monitored_processes\":[";
    for (size_t i = 0; i < procs.size(); ++i) {
        if (i > 0) oss << ",";
        const auto& p = procs[i];
        oss << "{\"pid\":" << p.pid
            << ",\"parent_pid\":" << p.parentPid
            << ",\"name\":" << JsonQuote(p.name)
            << ",\"label\":" << JsonQuote(p.label)
            << ",\"is_root\":" << (p.isRoot ? "true" : "false") << "}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

RpcResponse SentryService::HandleProcessRunning(const RpcRequest& req)
{
    auto procs = backend_.ListRunningProcesses();
    std::ostringstream oss;
    oss << "{\"processes\":[";
    for (size_t i = 0; i < procs.size(); ++i) {
        if (i > 0) oss << ",";
        const auto& p = procs[i];
        oss << "{\"pid\":" << p.pid
            << ",\"name\":" << JsonQuote(p.name)
            << ",\"monitored\":" << (p.isRoot ? "true" : "false") << "}";
    }
    oss << "]}";
    return RpcResponse::Success(req.id, oss.str());
}

} // namespace fssentry
