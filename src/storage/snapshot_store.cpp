/// @file snapshot_store.cpp
/// @brief 增量链快照存储 + 分支管理（零 meta 文件，全从目录结构推导）

#include "storage/snapshot_store.h"
#include "storage/delta.h"
#include "common/encoding.h"
#include "common/fs_utils.h"
#include "common/path_utils.h"

#include <windows.h>
#include <atomic>
#include <fstream>
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
#include <cwchar>

#undef DeleteFile

namespace fssentry {

static bool MakeDir(const std::wstring& path) { return EnsureDir(path); }
/// @brief 使用 fstream 复制文件
/// @param src 源文件
/// @param dst 目标文件
/// @return 成功返回 true
static bool CopyFileStream(const std::wstring& src, const std::wstring& dst)
{
    std::ifstream in(src, std::ios::binary);
    if (!in) return false;
    std::ofstream out(dst, std::ios::binary | std::ios::trunc);
    if (!out) return false;
    out << in.rdbuf();
    return !in.bad() && !out.fail();
}

/// @brief 生成进程与线程唯一的临时文件路径，避免多线程命名冲突
static std::wstring MakeUniqueTempPath(const wchar_t* prefix)
{
    static std::atomic<uint64_t> s_seq{0};
    wchar_t tmpDir[MAX_PATH] = {};
    GetTempPathW(MAX_PATH, tmpDir);
    uint64_t id = ++s_seq;
    wchar_t name[128];
    _snwprintf_s(name, 128, _TRUNCATE, L"%s_%lu_%lu_%llu.tmp",
                 prefix,
                 static_cast<unsigned long>(GetCurrentProcessId()),
                 static_cast<unsigned long>(GetCurrentThreadId()),
                 static_cast<unsigned long long>(id));
    return std::wstring(tmpDir) + name;
}

/// @brief 原子写入：先写入同目录唯一临时文件，再 MoveFileExW 原子替换
/// @param path 目标文件路径
/// @param data 数据指针
/// @param size 数据大小
/// @return 成功返回 true
static bool AtomicWriteFile(const std::wstring& path, const uint8_t* data, size_t size)
{
    static std::atomic<uint64_t> s_seq{0};
    uint64_t id = ++s_seq;
    std::wstring tmpPath = path + L"." + std::to_wstring(GetCurrentThreadId())
                         + L"." + std::to_wstring(id) + L".tmp";

    HANDLE h = CreateFileW(tmpPath.c_str(), GENERIC_WRITE, 0,
        nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;

    bool ok = true;
    if (size > 0 && data != nullptr) {
        DWORD written = 0;
        ok = (WriteFile(h, data, static_cast<DWORD>(size), &written, nullptr) != FALSE)
          && (static_cast<size_t>(written) == size);
    }
    CloseHandle(h);

    if (!ok) {
        DeleteFileW(tmpPath.c_str());
        return false;
    }
    if (!MoveFileExW(tmpPath.c_str(), path.c_str(),
                     MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        DeleteFileW(tmpPath.c_str());
        return false;
    }
    return true;
}

/// @brief 原子移动文件（覆盖已有目标）
/// @param src 源文件
/// @param dst 目标文件
/// @return 成功返回 true
static bool MoveFileAtomic(const std::wstring& src, const std::wstring& dst)
{
    return MoveFileExW(src.c_str(), dst.c_str(),
                       MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != FALSE;
}

/// @brief 带重试的文件复制（处理文件被锁的情况）
/// @param src 源文件
/// @param dst 目标文件
/// @param maxRetries 最大重试次数
/// @return 成功返回 true
static bool CopyFileRetry(const std::wstring& src, const std::wstring& dst,
                          int maxRetries = 2)
{
    for (int retry = 0; retry <= maxRetries; ++retry) {
        HANDLE hSrc = CreateFileW(src.c_str(), GENERIC_READ,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hSrc == INVALID_HANDLE_VALUE) {
            if (retry < maxRetries) { Sleep(30 * (retry + 1)); continue; }
            return false;
        }
        HANDLE hDst = CreateFileW(dst.c_str(), GENERIC_WRITE,
            FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hDst == INVALID_HANDLE_VALUE) {
            CloseHandle(hSrc); return false;
        }
        uint8_t buf[65536];
        DWORD bytesRead = 0, bytesWritten = 0;
        bool ok = true;
        while (ReadFile(hSrc, buf, sizeof(buf), &bytesRead, nullptr) && bytesRead > 0) {
            if (!WriteFile(hDst, buf, bytesRead, &bytesWritten, nullptr) || bytesWritten != bytesRead) {
                ok = false; break;
            }
        }
        CloseHandle(hSrc); CloseHandle(hDst);
        if (ok) return true;
        if (retry < maxRetries) Sleep(30 * (retry + 1));
    }
    return false;
}

// ToWide / PathToRel / RelToFull 已统一迁至 common/encoding 与 common/path_utils

SnapshotStore::SnapshotStore(const std::wstring& repoPath)
    : repoPath_(repoPath)
{
    snapDir_ = repoPath_ + L"\\snapshots";
    MakeDir(snapDir_);
}

std::recursive_mutex& SnapshotStore::StripeMutex(const std::wstring& fullPath) const
{
    size_t h = std::hash<std::wstring>{}(NormalizePathKey(fullPath));
    return pathStripes_[h % kPathLockStripes];
}

bool SnapshotStore::SetRepoPath(const std::wstring& newRepoPath)
{
    if (newRepoPath.empty()) return false;
    std::wstring clean = newRepoPath;
    while (clean.size() > 3 && (clean.back() == L'\\' || clean.back() == L'/')) {
        clean.pop_back();
    }
    std::wstring nextSnap = clean + L"\\snapshots";
    if (!MakeDir(nextSnap)) {
        return false;
    }
    std::unique_lock<std::shared_mutex> lock(repoMutex_);
    repoPath_ = std::move(clean);
    snapDir_  = std::move(nextSnap);
    return true;
}

std::wstring SnapshotStore::RelToSnapDir(const std::wstring& relPath) const
{
    return snapDir_ + L"\\" + relPath;
}

/// @brief 构造版本文件的完整路径
/// @param fullPath 文件完整路径
/// @param version  版本号（0 = v0, N = v{N}.delta）
/// @return 版本文件路径
std::wstring SnapshotStore::VersionPath(const std::wstring& fullPath,
                                         int version) const
{
    std::wstring dir = RelToSnapDir(PathToRel(fullPath));
    wchar_t name[64];
    if (version == 0)
        _snwprintf_s(name, 64, _TRUNCATE, L"v0");
    else
        _snwprintf_s(name, 64, _TRUNCATE, L"v%d.delta", version);
    return dir + L"\\" + name;
}

/// @brief 严格解析版本文件名：仅匹配 "v0" 或 "v<正整数>.delta"（过滤 .tmp 等临时文件）
static bool TryParseVersionFileName(const std::wstring& name, int& outVer)
{
    if (name == L"v0") {
        outVer = 0;
        return true;
    }
    constexpr wchar_t kSuffix[] = L".delta";
    constexpr size_t kSuffixLen = 6;
    if (name.size() <= 1 + kSuffixLen || name[0] != L'v') return false;
    if (name.compare(name.size() - kSuffixLen, kSuffixLen, kSuffix) != 0) return false;

    std::wstring digits = name.substr(1, name.size() - 1 - kSuffixLen);
    if (digits.empty()) return false;
    for (wchar_t ch : digits) {
        if (ch < L'0' || ch > L'9') return false;
    }
    try {
        int v = std::stoi(digits);
        if (v < 1) return false;
        outVer = v;
        return true;
    } catch (...) {
        return false;
    }
}

static std::vector<SnapshotInfo> ScanDirForVersions(const std::wstring& dir);

SnapshotInfo SnapshotStore::StoreSnapshot(const std::wstring& fullPath,
                                           uint64_t timestamp,
                                           int prevVersion)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    SnapshotInfo si;
    si.timestamp = timestamp;
    si.version   = -1;

    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    MakeDir(snapDir);

    if (prevVersion < 0) {
        ///< 首次快照：直接复制文件作为 v0
        si.version  = 0;
        si.fileName = "v0";
        std::wstring tmp  = snapDir + L"\\_v0.tmp";
        std::wstring target = snapDir + L"\\v0";

        if (GetFileAttributesW(target.c_str()) != INVALID_FILE_ATTRIBUTES) { si.version = -1; return si; } ///< 不应发生

        if (!CopyFileRetry(fullPath, tmp)) { DeleteFileW(tmp.c_str()); si.version = -1; return si; }
        if (!MoveFileAtomic(tmp, target)) { DeleteFileW(tmp.c_str()); si.version = -1; return si; }
        WIN32_FILE_ATTRIBUTE_DATA fad = {};
        if (GetFileAttributesExW(target.c_str(), GetFileExInfoStandard, &fad)) {
            si.fileSize = (static_cast<uint64_t>(fad.nFileSizeHigh) << 32) | fad.nFileSizeLow;
        }
        return si;
    }

    ///< 后续版本：计算 delta
    si.version  = prevVersion + 1;
    wchar_t buf[64];
    _snwprintf_s(buf, 64, _TRUNCATE, L"v%d.delta", si.version);
    {
        std::wstring wname(buf);
        si.fileName.resize(wname.size());
        for (size_t i = 0; i < wname.size(); ++i)
            si.fileName[i] = static_cast<char>(wname[i]);
    }

    ///< 全内存重建上一版本并读取当前文件，直接计算增量（零中间临时文件）
    std::vector<uint8_t> prevData;
    if (!ReconstructVersionToMemoryLocked(fullPath, prevVersion, prevData))
        return SnapshotInfo{};

    std::vector<uint8_t> curData;
    if (!ReadFileToMemory(fullPath, curData))
        return SnapshotInfo{};
    si.fileSize = curData.size();

    std::vector<uint8_t> delta;
    if (!ComputeDeltaFromMemory(prevData, curData, delta))
        return SnapshotInfo{};

    ///< 写入增量（原子写入：.tmp → rename）
    {
        std::wstring target = snapDir + L"\\" + std::wstring(buf);
        if (!AtomicWriteFile(target, delta.data(), delta.size()))
            return SnapshotInfo{};
    }

    return si;
}

bool SnapshotStore::ReconstructVersionToMemoryLocked(const std::wstring& fullPath,
                                                     int version,
                                                     std::vector<uint8_t>& outData) const
{
    if (version < 0) return false;

    std::vector<uint8_t> cur;
    if (!ReadFileToMemory(VersionPath(fullPath, 0), cur))
        return false;

    std::vector<uint8_t> delta;
    std::vector<uint8_t> next;
    for (int v = 1; v <= version; ++v) {
        if (!ReadFileToMemory(VersionPath(fullPath, v), delta))
            return false;
        if (!ApplyDelta(cur, delta, next))
            return false;
        cur.swap(next);
    }
    outData = std::move(cur);
    return true;
}

bool SnapshotStore::ReconstructVersion(const std::wstring& fullPath,
                                        int version,
                                        const std::wstring& targetPath)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::vector<uint8_t> data;
    if (!ReconstructVersionToMemoryLocked(fullPath, version, data))
        return false;
    return AtomicWriteFile(targetPath, data.empty() ? nullptr : data.data(), data.size());
}

/// @brief 解析分支路径为绝对目录（fork_v3 → .branches/fork_v3，嵌套用 / 分隔）
static std::wstring ResolveBranchDir(const std::wstring& baseDir,
                                      const std::string& branchPath)
{
    std::wstring dir = baseDir + L"\\.branches";
    std::wstring wbp = ToWide(branchPath);
    std::wstring rest = wbp;
    while (!rest.empty()) {
        size_t slash = rest.find(L'/');
        std::wstring seg = rest.substr(0, slash);
        dir += L"\\" + seg;
        DWORD attr = GetFileAttributesW(dir.c_str());
        if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY))
            return {};
        if (slash == std::wstring::npos) break;
        dir += L"\\.branches";
        attr = GetFileAttributesW(dir.c_str());
        if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY))
            return {};
        rest = rest.substr(slash + 1);
    }
    return dir;
}

bool SnapshotStore::ReconstructBranchVersionToMemoryLocked(const std::wstring& fullPath,
                                                           const std::string& branchPath,
                                                           int version,
                                                           std::vector<uint8_t>& outData) const
{
    if (version < 0) return false;
    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    std::wstring branchDir = ResolveBranchDir(snapDir, branchPath);
    if (branchDir.empty()) return false;

    auto vers = ScanDirForVersions(branchDir);
    if (vers.empty()) return false;
    int minVer = vers.front().version;
    int maxVer = vers.back().version;
    int forkPoint = minVer - 1;

    if (version < minVer) {
        return ReconstructVersionToMemoryLocked(fullPath, version, outData);
    }
    if (version > maxVer) return false;

    std::vector<uint8_t> cur;
    int startVer = minVer;
    if (forkPoint >= 0) {
        if (!ReconstructVersionToMemoryLocked(fullPath, forkPoint, cur))
            return false;
    } else {
        if (!ReadFileToMemory(branchDir + L"\\v0", cur))
            return false;
        startVer = 1;
    }

    std::vector<uint8_t> delta;
    std::vector<uint8_t> next;
    for (int v = startVer; v <= version; ++v) {
        wchar_t name[64];
        _snwprintf_s(name, 64, _TRUNCATE, L"v%d.delta", v);
        std::wstring deltaPath = branchDir + L"\\" + name;
        DWORD attr = GetFileAttributesW(deltaPath.c_str());
        if (attr == INVALID_FILE_ATTRIBUTES) {
            deltaPath = VersionPath(fullPath, v);
            attr = GetFileAttributesW(deltaPath.c_str());
            if (attr == INVALID_FILE_ATTRIBUTES) return false;
        }
        if (!ReadFileToMemory(deltaPath, delta)) return false;
        if (!ApplyDelta(cur, delta, next)) return false;
        cur.swap(next);
    }

    outData = std::move(cur);
    return true;
}

bool SnapshotStore::ReconstructBranchVersion(const std::wstring& fullPath,
                                              const std::string& branchPath,
                                              int version,
                                              const std::wstring& targetPath)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::vector<uint8_t> data;
    if (!ReconstructBranchVersionToMemoryLocked(fullPath, branchPath, version, data))
        return false;
    return AtomicWriteFile(targetPath, data.empty() ? nullptr : data.data(), data.size());
}

std::vector<uint8_t> SnapshotStore::GetBranchContent(
    const std::wstring& fullPath, const std::string& branchPath, int version)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::vector<uint8_t> data;
    if (!ReconstructBranchVersionToMemoryLocked(fullPath, branchPath, version, data))
        return {};
    return data;
}

bool SnapshotStore::RestoreToFile(const std::wstring& fullPath, int version,
                                   const std::wstring& targetPath)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    ///< 重建到唯一临时文件，再原子替换或跨卷复制
    std::wstring tmpPath = MakeUniqueTempPath(L"fssentry_restore");

    if (!ReconstructVersion(fullPath, version, tmpPath)) {
        DeleteFileW(tmpPath.c_str());
        return false;
    }

    if (!MoveFileExW(tmpPath.c_str(), targetPath.c_str(),
                     MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        ///< 跨驱动器回退：覆盖复制，避免先删除目标文件导致数据丢失
        if (!CopyFileStream(tmpPath, targetPath)) {
            DeleteFileW(tmpPath.c_str());
            return false;
        }
        DeleteFileW(tmpPath.c_str());
    }
    return true;
}

/// @brief 递归遍历快照目录
/// @param absDir  绝对路径
/// @param relPart 相对路径部分
/// @param paths   输出的路径列表
static void WalkSnapDir(const std::wstring& absDir,
                        const std::wstring& relPart,
                        std::vector<std::wstring>& paths)
{
    bool hasSub = false;
    WIN32_FIND_DATAW ffd;
    HANDLE hFind = FindFirstFileW((absDir + L"\\*").c_str(), &ffd);
    if (hFind != INVALID_HANDLE_VALUE) {
        do {
            if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0)
                continue;
            if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                if (wcscmp(ffd.cFileName, L".branches") == 0) continue; ///< 跳过分支元数据
                hasSub = true;
                WalkSnapDir(absDir + L"\\" + ffd.cFileName,
                            relPart + L"\\" + ffd.cFileName, paths);
            }
        } while (FindNextFileW(hFind, &ffd));
        FindClose(hFind);
    }

    ///< 叶子目录：检查是否含合法版本文件（v0 或 vN.delta）
    if (!hasSub) {
        hFind = FindFirstFileW((absDir + L"\\*").c_str(), &ffd);
        if (hFind != INVALID_HANDLE_VALUE) {
            do {
                if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0)
                    continue;
                int ver = -1;
                if (!(ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) &&
                    TryParseVersionFileName(ffd.cFileName, ver)) {
                    paths.push_back(RelToFull(relPart));
                    break;
                }
            } while (FindNextFileW(hFind, &ffd));
            FindClose(hFind);
        }
    }
}

std::vector<std::wstring> SnapshotStore::ListTrackedPaths()
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::vector<std::wstring> paths;
    WIN32_FIND_DATAW ffd;
    HANDLE hFind = FindFirstFileW((snapDir_ + L"\\*").c_str(), &ffd);
    if (hFind != INVALID_HANDLE_VALUE) {
        do {
            if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0)
                continue;
            if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)
                WalkSnapDir(snapDir_ + L"\\" + ffd.cFileName, ffd.cFileName, paths);
        } while (FindNextFileW(hFind, &ffd));
        FindClose(hFind);
    }
    return paths;
}

/// @brief 扫描给定目录中的 v* 版本文件，返回版本信息列表（共享逻辑）
static std::vector<SnapshotInfo> ScanDirForVersions(const std::wstring& dir)
{
    std::vector<SnapshotInfo> vs;
    WIN32_FIND_DATAW ffd;
    HANDLE hFind = FindFirstFileW((dir + L"\\*").c_str(), &ffd);
    if (hFind == INVALID_HANDLE_VALUE) return vs;
    do {
        if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0)
            continue;
        if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) continue;

        std::wstring name(ffd.cFileName);
        int ver = -1;
        if (!TryParseVersionFileName(name, ver)) continue;

        SnapshotInfo si;
        si.fileName = ToUtf8(name);
        si.version = ver;
        if (ver == 0) {
            si.fileSize = (static_cast<uint64_t>(ffd.nFileSizeHigh) << 32) | ffd.nFileSizeLow;
        } else {
            std::wstring verPath = dir + L"\\" + name;
            HANDLE hf = CreateFileW(verPath.c_str(), GENERIC_READ, FILE_SHARE_READ,
                nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (hf != INVALID_HANDLE_VALUE) {
                uint8_t hdr[8];
                DWORD rd = 0;
                if (ReadFile(hf, hdr, 8, &rd, nullptr) && rd == 8) {
                    si.fileSize = static_cast<uint64_t>(hdr[4])
                                | (static_cast<uint64_t>(hdr[5]) << 8)
                                | (static_cast<uint64_t>(hdr[6]) << 16)
                                | (static_cast<uint64_t>(hdr[7]) << 24);
                }
                CloseHandle(hf);
            }
        }
        si.timestamp = (static_cast<uint64_t>(ffd.ftLastWriteTime.dwHighDateTime) << 32)
                     | ffd.ftLastWriteTime.dwLowDateTime;
        vs.push_back(si);
    } while (FindNextFileW(hFind, &ffd));
    FindClose(hFind);

    std::sort(vs.begin(), vs.end(),
              [](const SnapshotInfo& a, const SnapshotInfo& b) {
                  return a.version < b.version;
              });
    return vs;
}

std::vector<SnapshotInfo> SnapshotStore::GetVersions(const std::wstring& fullPath)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    return ScanDirForVersions(RelToSnapDir(PathToRel(fullPath)));
}

std::vector<SnapshotInfo> SnapshotStore::GetVersionsFromDir(const std::wstring& snapDir)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    return ScanDirForVersions(snapDir);
}

std::vector<SnapshotInfo> SnapshotStore::GetBranchVersions(
    const std::wstring& fullPath, const std::string& branchPath)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::wstring dir = ResolveBranchDir(RelToSnapDir(PathToRel(fullPath)), branchPath);
    if (dir.empty()) return {};
    return ScanDirForVersions(dir);
}

std::vector<uint8_t> SnapshotStore::GetContent(const std::wstring& fullPath,
                                                int version)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::vector<uint8_t> data;
    if (!ReconstructVersionToMemoryLocked(fullPath, version, data))
        return {};
    return data;
}

/// @brief Rebase 后递归清理失效分支并对存活分支重新编号
static void RebaseBranchTree(const std::wstring& brDir, int newBaseVer)
{
    if (!DirExists(brDir)) return;

    std::vector<std::wstring> branchNames;
    WIN32_FIND_DATAW ffd;
    HANDLE hF = FindFirstFileW((brDir + L"\\*").c_str(), &ffd);
    if (hF != INVALID_HANDLE_VALUE) {
        do {
            if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0) continue;
            if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                branchNames.emplace_back(ffd.cFileName);
            }
        } while (FindNextFileW(hF, &ffd));
        FindClose(hF);
    }

    for (const auto& brName : branchNames) {
        std::wstring branchPath = brDir + L"\\" + brName;
        auto vers = ScanDirForVersions(branchPath);
        if (vers.empty()) {
            RemoveDirRecursive(branchPath);
            continue;
        }

        int minVer = vers.front().version;
        if (minVer == 0) {
            // 含自有 v0 的自包含分支，不依赖主线基准，保持原样
            continue;
        }

        int forkVer = minVer - 1;
        if (forkVer < newBaseVer) {
            // 分叉点已被 rebase 吞并，递归清理整个分支（含嵌套 .branches）
            RemoveDirRecursive(branchPath);
            continue;
        }

        // 存活分支：按升序将所有增量文件编号左移 newBaseVer（newV < oldV 不会冲突）
        for (const auto& si : vers) {
            int newV = si.version - newBaseVer;
            wchar_t oldName[32], newName[32];
            _snwprintf_s(oldName, 32, _TRUNCATE, L"v%d.delta", si.version);
            _snwprintf_s(newName, 32, _TRUNCATE, L"v%d.delta", newV);
            MoveFileAtomic(branchPath + L"\\" + oldName, branchPath + L"\\" + newName);
        }

        // 递归处理该分支下的嵌套分支
        RebaseBranchTree(branchPath + L"\\.branches", newBaseVer);

        // 若分支目录名形如 fork_v<N>_<rest>，同步更新分叉版本号以保持一致
        if (brName.rfind(L"fork_v", 0) == 0) {
            const wchar_t* p = brName.c_str() + 6;
            wchar_t* end = nullptr;
            long parsedFv = wcstol(p, &end, 10);
            if (end != p && parsedFv >= newBaseVer) {
                std::wstring newBrName = L"fork_v" + std::to_wstring(parsedFv - newBaseVer)
                                       + std::wstring(end);
                std::wstring newBranchPath = brDir + L"\\" + newBrName;
                if (newBranchPath != branchPath && !DirExists(newBranchPath)) {
                    MoveFileW(branchPath.c_str(), newBranchPath.c_str());
                }
            }
        }
    }
}

bool SnapshotStore::RebaseChain(const std::wstring& fullPath, int curVer, int keep)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    if (curVer <= 0 || keep < 1) return true;
    if (keep > curVer) keep = curVer; ///< 保留所有版本

    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    int newBaseVer = curVer - keep + 1; ///< 新 v0 将保存此版本的内容
    if (newBaseVer < 1) newBaseVer = 1;

    ///< 重建新基准版本到临时文件
    std::wstring tmpPath = snapDir + L"\\_rebase.tmp";
    if (!ReconstructVersion(fullPath, newBaseVer, tmpPath)) {
        DeleteFileW(tmpPath.c_str()); return false;
    }

    ///< 先原子替换 v0，避免先删后移导致中途故障丢失基准文件
    if (!MoveFileAtomic(tmpPath, snapDir + L"\\v0")) {
        DeleteFileW(tmpPath.c_str()); return false;
    }

    ///< 删除新基准之前的旧增量
    for (int v = 1; v <= newBaseVer; ++v) {
        wchar_t name[32];
        _snwprintf_s(name, 32, _TRUNCATE, L"v%d.delta", v);
        DeleteFileW((snapDir + L"\\" + name).c_str());
    }

    ///< 重新编号剩余的增量
    for (int oldV = newBaseVer + 1; oldV <= curVer; ++oldV) {
        int newV = oldV - newBaseVer;
        wchar_t oldName[32], newName[32];
        _snwprintf_s(oldName, 32, _TRUNCATE, L"v%d.delta", oldV);
        _snwprintf_s(newName, 32, _TRUNCATE, L"v%d.delta", newV);
        MoveFileAtomic(snapDir + L"\\" + oldName, snapDir + L"\\" + newName);
    }

    ///< 清理失效分支并重编号存活分支
    RebaseBranchTree(snapDir + L"\\.branches", newBaseVer);

    return true;
}

/// @brief 获取分支存储目录路径
/// @param fullPath   文件完整路径
/// @param branchName 分支名称（UTF-8）
/// @return 分支目录完整路径
std::wstring SnapshotStore::BranchDir(const std::wstring& fullPath,
                                       const std::string& branchName) const
{
    std::wstring rel;
    for (size_t i = 0; i < fullPath.size(); ++i) {
        if (i == 1 && fullPath[i] == L':') continue;
        rel.push_back(fullPath[i]);
    }
    std::wstring dir = snapDir_ + L"\\" + rel + L"\\.branches";
    // Convert branch name to wide
    std::wstring wb = ToWide(branchName);
    return dir + L"\\" + wb;
}

/// @brief 将指定版本范围的增量文件复制到分支目录
/// @param fullPath   文件完整路径
/// @param fromVer    起始版本号（含）
/// @param branchName 目标分支名称
/// @return 成功返回 true
bool SnapshotStore::CopyToBranch(const std::wstring& fullPath,
                                  int fromVer,
                                  const std::string& branchName)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    auto vers = ScanDirForVersions(snapDir);
    if (vers.empty()) return false;
    int maxVer = vers.back().version;
    if (fromVer < 0 || fromVer > maxVer) return false;

    std::wstring branchDir = BranchDir(fullPath, branchName);
    if (!MakeDir(branchDir)) return false;

    int copied = 0;
    for (const auto& si : vers) {
        if (si.version < fromVer) continue;
        std::wstring src = VersionPath(fullPath, si.version);
        wchar_t name[64];
        if (si.version == 0)
            _snwprintf_s(name, 64, _TRUNCATE, L"v0");
        else
            _snwprintf_s(name, 64, _TRUNCATE, L"v%d.delta", si.version);
        std::wstring dst = branchDir + L"\\" + name;
        if (!CopyFileW(src.c_str(), dst.c_str(), FALSE))
            return false;
        ++copied;
    }
    return copied > 0;
}

// RemoveDirRecursive / CopyDirRecursive 已统一迁至 common/fs_utils

bool SnapshotStore::ProbeBranchRange(const std::wstring& fullPath,
                                      const std::string& branchName,
                                      int& outMinVer, int& outMaxVer)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::wstring branchDir = BranchDir(fullPath, branchName);
    DWORD attr = GetFileAttributesW(branchDir.c_str());
    if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY))
        return false;

    auto vers = GetBranchVersions(fullPath, branchName);
    if (vers.empty()) return false;

    outMinVer = INT_MAX;
    outMaxVer = -1;
    for (const auto& v : vers) {
        outMinVer = (std::min)(outMinVer, v.version);
        outMaxVer = (std::max)(outMaxVer, v.version);
    }
    return true;
}

bool SnapshotStore::PromoteBranch(const std::wstring& fullPath,
                                   const std::string& branchName,
                                   int forkPoint)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::wstring branchDir = BranchDir(fullPath, branchName);
    DWORD attr = GetFileAttributesW(branchDir.c_str());
    if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY))
        return false;

    int minVer = 0, maxVer = 0;
    if (!ProbeBranchRange(fullPath, branchName, minVer, maxVer))
        return false;

    // 分叉点校验
    int expectedFork = minVer - 1;
    if (minVer == 0) expectedFork = -1;  // 分支自包含（含 v0）
    if (expectedFork != forkPoint && !(minVer == 0 && forkPoint == -1))
        return false;

    // 如果主线在分叉点之后有增量 → 备份为新分支→再删除
    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    auto mainVers = ScanDirForVersions(snapDir);
    int maxMainVer = mainVers.empty() ? -1 : mainVers.back().version;
    int firstOverwrite = (forkPoint < 0) ? 0 : forkPoint + 1;
    if (maxMainVer >= firstOverwrite) {
        char buf[64];
        SYSTEMTIME st; GetLocalTime(&st);
        snprintf(buf, sizeof(buf), "auto_backup_%04d%02d%02dT%02d%02d%02d",
                 st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
        if (!CopyToBranch(fullPath, firstOverwrite, buf))
            return false;
    }

    // 删除主线被覆盖的增量
    if (maxMainVer >= firstOverwrite)
        DeleteVersions(fullPath, firstOverwrite);

    // 复制分支版本文件到主线（跳过非版本文件和 .branches 目录）
    WIN32_FIND_DATAW ffd;
    HANDLE hFind = FindFirstFileW((branchDir + L"\\*").c_str(), &ffd);
    if (hFind == INVALID_HANDLE_VALUE) return false;
    do {
        if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0) continue;
        if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
            // 递归处理嵌套分支：复制到主线的 .branches/
            if (wcscmp(ffd.cFileName, L".branches") == 0) {
                std::wstring nestedSrc = branchDir + L"\\.branches";
                std::wstring mainBrDir = snapDir + L"\\.branches";
                MakeDir(mainBrDir);
                WIN32_FIND_DATAW nd;
                HANDLE hNest = FindFirstFileW((nestedSrc + L"\\*").c_str(), &nd);
                if (hNest != INVALID_HANDLE_VALUE) {
                    do {
                        if (wcscmp(nd.cFileName, L".") == 0 || wcscmp(nd.cFileName, L"..") == 0) continue;
                        if (nd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                            std::wstring ns = nestedSrc + L"\\" + nd.cFileName;
                            std::wstring ndst = mainBrDir + L"\\" + nd.cFileName;
                            CopyDirRecursive(ns, ndst);
                        }
                    } while (FindNextFileW(hNest, &nd));
                    FindClose(hNest);
                }
            }
            continue;
        }
        // 版本文件（v0 或 vN.delta）
        int parsedVer = -1;
        if (!TryParseVersionFileName(ffd.cFileName, parsedVer)) continue;
        std::wstring src = branchDir + L"\\" + ffd.cFileName;
        std::wstring dst = snapDir + L"\\" + ffd.cFileName;
        if (!CopyFileW(src.c_str(), dst.c_str(), FALSE))
            { FindClose(hFind); return false; }
    } while (FindNextFileW(hFind, &ffd));
    FindClose(hFind);

    // 删除分支目录
    RemoveDirRecursive(branchDir);
    return true;
}

bool SnapshotStore::DeleteBranch(const std::wstring& fullPath,
                                  const std::string& branchName)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::wstring branchDir = BranchDir(fullPath, branchName);
    DWORD attr = GetFileAttributesW(branchDir.c_str());
    if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY))
        return false;
    return RemoveDirRecursive(branchDir);
}

/// @brief 删除指定版本范围的增量文件
/// @param fullPath 文件完整路径
/// @param fromVer  起始版本号（含）
void SnapshotStore::DeleteVersions(const std::wstring& fullPath,
                                    int fromVer)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    auto vers = ScanDirForVersions(snapDir);
    for (const auto& si : vers) {
        if (si.version >= fromVer)
            DeleteFileW(VersionPath(fullPath, si.version).c_str());
    }
}

std::wstring SnapshotStore::GetSnapshotDir(const std::wstring& fullPath) const
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    return RelToSnapDir(PathToRel(fullPath));
}

std::vector<std::wstring> SnapshotStore::ListBranchesFromDir(const std::wstring& snapDir) const
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::vector<std::wstring> names;
    std::wstring brDir = snapDir + L"\\.branches";
    if (!DirExists(brDir)) return names;
    WIN32_FIND_DATAW ffd;
    HANDLE hF = FindFirstFileW((brDir + L"\\*").c_str(), &ffd);
    if (hF != INVALID_HANDLE_VALUE) {
        do {
            if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0)
                continue;
            if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)
                names.push_back(ffd.cFileName);
        } while (FindNextFileW(hF, &ffd));
        FindClose(hF);
    }
    return names;
}

bool SnapshotStore::BranchExists(const std::wstring& fullPath,
                                 const std::string& branchName) const
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    return DirExists(BranchDir(fullPath, branchName));
}

static void PruneEmptyParentDirs(const std::wstring& removedChild, const std::wstring& stopAtRoot)
{
    std::wstring rootNorm = NormalizePathKey(stopAtRoot);
    std::wstring cur = removedChild;
    while (true) {
        auto slash = cur.find_last_of(L"\\/");
        if (slash == std::wstring::npos) break;
        cur = cur.substr(0, slash);
        if (cur.empty()) break;
        std::wstring curNorm = NormalizePathKey(cur);
        if (curNorm == rootNorm || curNorm.size() <= rootNorm.size()) break;
        if (!RemoveDirectoryW(cur.c_str())) break;
    }
}

static bool PruneEmptyDirsRecursive(const std::wstring& dir, bool removeSelf)
{
    bool hasEntry = false;
    WIN32_FIND_DATAW ffd;
    HANDLE hFind = FindFirstFileW((dir + L"\\*").c_str(), &ffd);
    if (hFind != INVALID_HANDLE_VALUE) {
        do {
            if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0)
                continue;
            if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                std::wstring child = dir + L"\\" + ffd.cFileName;
                if (PruneEmptyDirsRecursive(child, true)) {
                    hasEntry = true;
                }
            } else {
                hasEntry = true;
            }
        } while (FindNextFileW(hFind, &ffd));
        FindClose(hFind);
    }
    if (!hasEntry && removeSelf) {
        if (RemoveDirectoryW(dir.c_str())) {
            return false;
        }
        return true;
    }
    return hasEntry;
}

bool SnapshotStore::DeleteTrackedFile(const std::wstring& fullPath)
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::lock_guard<std::recursive_mutex> pathLock(StripeMutex(fullPath));
    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    if (!DirExists(snapDir)) return false;
    if (!RemoveDirRecursive(snapDir)) return false;
    PruneEmptyParentDirs(snapDir, snapDir_);
    return true;
}

void SnapshotStore::PruneEmptyDirectories()
{
    std::unique_lock<std::shared_mutex> repoLock(repoMutex_);
    if (!DirExists(snapDir_)) return;
    PruneEmptyDirsRecursive(snapDir_, false);
}

static uint64_t SumDirBytesRecursive(const std::wstring& dir)
{
    uint64_t total = 0;
    WIN32_FIND_DATAW ffd;
    HANDLE hFind = FindFirstFileW((dir + L"\\*").c_str(), &ffd);
    if (hFind == INVALID_HANDLE_VALUE) return 0;
    do {
        if (wcscmp(ffd.cFileName, L".") == 0 || wcscmp(ffd.cFileName, L"..") == 0)
            continue;
        if (ffd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
            total += SumDirBytesRecursive(dir + L"\\" + ffd.cFileName);
        } else {
            total += (static_cast<uint64_t>(ffd.nFileSizeHigh) << 32) | ffd.nFileSizeLow;
        }
    } while (FindNextFileW(hFind, &ffd));
    FindClose(hFind);
    return total;
}

uint64_t SnapshotStore::GetTrackedFileDiskUsage(const std::wstring& fullPath) const
{
    std::shared_lock<std::shared_mutex> repoLock(repoMutex_);
    std::wstring snapDir = RelToSnapDir(PathToRel(fullPath));
    if (!DirExists(snapDir)) return 0;
    return SumDirBytesRecursive(snapDir);
}

} // namespace fssentry
