/// @file delta.cpp
/// @brief 二进制增量编码/解码实现

#include "storage/delta.h"

#ifdef _WIN32
#include <windows.h>
#endif
#include <algorithm>
#include <cstring>
#include <fstream>
#include <string>
#include <unordered_map>
#include <vector>

namespace fssentry {

namespace {

constexpr int64_t kMaxDeltaFileSize = 256LL * 1024 * 1024;
constexpr size_t kBlockSize = 16;
constexpr size_t kMinMatch  = 8;
constexpr uint32_t kRollBase = 131;
constexpr size_t kMaxBucketEntries = 64;

static bool WriteFileBytes(const std::wstring& path, const uint8_t* data, size_t size)
{
#ifdef _WIN32
    std::ofstream f(path, std::ios::binary | std::ios::trunc);
#else
    std::string narrowPath(path.begin(), path.end());
    std::ofstream f(narrowPath, std::ios::binary | std::ios::trunc);
#endif
    if (!f) return false;
    if (size > 0 && data != nullptr) {
        f.write(reinterpret_cast<const char*>(data), static_cast<std::streamsize>(size));
    }
    return !f.fail();
}

static uint32_t RollInit(const uint8_t* data)
{
    uint32_t h = 0;
    for (size_t i = 0; i < kBlockSize; ++i)
        h = h * kRollBase + data[i];
    return h;
}

static uint32_t RollAdvance(uint32_t prev, uint8_t out_byte, uint8_t in_byte, uint32_t pow)
{
    return prev * kRollBase - static_cast<uint32_t>(out_byte) * pow + in_byte;
}

static uint32_t RollPow()
{
    uint32_t p = 1;
    for (size_t i = 0; i < kBlockSize - 1; ++i)
        p = p * kRollBase;
    return p;
}

static uint32_t ExtendMatch(const uint8_t* a, const uint8_t* b, size_t maxLen)
{
    uint32_t len = 0;
    while (len + 8 <= maxLen) {
        if (std::memcmp(a + len, b + len, 8) != 0)
            break;
        len += 8;
    }
    while (len < maxLen && a[len] == b[len])
        ++len;
    return len;
}

static void EmitU32(std::vector<uint8_t>& delta, uint32_t val)
{
    delta.push_back(static_cast<uint8_t>(val));
    delta.push_back(static_cast<uint8_t>(val >> 8));
    delta.push_back(static_cast<uint8_t>(val >> 16));
    delta.push_back(static_cast<uint8_t>(val >> 24));
}

static void EmitCopy(std::vector<uint8_t>& delta,
                     uint32_t offset, uint32_t length)
{
    delta.push_back(0x00);
    EmitU32(delta, offset);
    EmitU32(delta, length);
}

static void EmitInsert(std::vector<uint8_t>& delta,
                       const uint8_t* data, uint32_t length)
{
    delta.push_back(0x01);
    EmitU32(delta, length);
    delta.insert(delta.end(), data, data + length);
}

using BlockMap = std::unordered_map<uint32_t, std::vector<uint32_t>>;

static void BuildBlockMap(const std::vector<uint8_t>& base, BlockMap& map)
{
    if (base.size() < kBlockSize) return;
    size_t limit = base.size() - kBlockSize + 1;

    uint32_t pow = RollPow();
    uint32_t h   = RollInit(base.data());
    map[h].push_back(0);

    for (size_t i = 1; i < limit; ++i) {
        h = RollAdvance(h, base[i - 1], base[i - 1 + kBlockSize], pow);
        auto& bucket = map[h];
        if (bucket.size() < kMaxBucketEntries) {
            bucket.push_back(static_cast<uint32_t>(i));
        }
    }
}

} // anonymous namespace

bool ReadFileToMemory(const std::wstring& path, std::vector<uint8_t>& out)
{
    out.clear();
#ifdef _WIN32
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER sz;
    if (!GetFileSizeEx(h, &sz)) { CloseHandle(h); return false; }
    if (sz.QuadPart < 0 || sz.QuadPart > kMaxDeltaFileSize) {
        CloseHandle(h);
        return false;
    }
    if (sz.QuadPart == 0) {
        CloseHandle(h);
        return true;
    }
    out.resize(static_cast<size_t>(sz.QuadPart));
    DWORD bytesRead = 0;
    if (!::ReadFile(h, out.data(), static_cast<DWORD>(out.size()), &bytesRead, nullptr)) {
        CloseHandle(h);
        out.clear();
        return false;
    }
    CloseHandle(h);
    out.resize(bytesRead);
    return true;
#else
    std::string narrowPath(path.begin(), path.end());
    std::ifstream f(narrowPath, std::ios::binary | std::ios::ate);
    if (!f) return false;
    auto sz = f.tellg();
    if (sz < 0 || static_cast<int64_t>(sz) > kMaxDeltaFileSize) return false;
    if (sz == 0) return true;
    f.seekg(0);
    out.resize(static_cast<size_t>(sz));
    if (!f.read(reinterpret_cast<char*>(out.data()), sz)) {
        out.clear();
        return false;
    }
    return true;
#endif
}

bool ComputeDeltaFromMemory(const std::vector<uint8_t>& base,
                            const std::vector<uint8_t>& newData,
                            std::vector<uint8_t>& outDelta)
{
    if (static_cast<int64_t>(base.size()) > kMaxDeltaFileSize ||
        static_cast<int64_t>(newData.size()) > kMaxDeltaFileSize) {
        return false;
    }

    BlockMap blockMap;
    BuildBlockMap(base, blockMap);

    outDelta.clear();
    uint32_t baseSize = static_cast<uint32_t>(base.size());
    uint32_t newSize  = static_cast<uint32_t>(newData.size());
    EmitU32(outDelta, baseSize);
    EmitU32(outDelta, newSize);

    size_t pos = 0;
    uint32_t rollPow = RollPow();
    uint32_t curHash = 0;
    size_t lastHashPos = SIZE_MAX;

    auto getHash = [&](size_t p) -> uint32_t {
        if (p == lastHashPos) return curHash;
        if (lastHashPos != SIZE_MAX && p == lastHashPos + 1) {
            curHash = RollAdvance(curHash, newData[p - 1],
                                  newData[p - 1 + kBlockSize], rollPow);
        } else {
            curHash = RollInit(newData.data() + p);
        }
        lastHashPos = p;
        return curHash;
    };

    while (pos < newData.size()) {
        uint32_t bestOff = 0, bestLen = 0;
        if (pos + kBlockSize <= newData.size()) {
            uint32_t h = getHash(pos);
            auto it = blockMap.find(h);
            if (it != blockMap.end()) {
                for (uint32_t boff : it->second) {
                    size_t avail = (std::min)(base.size() - boff, newData.size() - pos);
                    uint32_t len = ExtendMatch(&base[boff], &newData[pos], avail);
                    if (len > bestLen) {
                        bestLen = len;
                        bestOff = boff;
                    }
                }
            }
        }

        if (bestLen >= kMinMatch) {
            EmitCopy(outDelta, bestOff, bestLen);
            pos += bestLen;
            lastHashPos = SIZE_MAX;
        } else {
            size_t start = pos;
            while (pos < newData.size()) {
                bool found = false;
                if (pos + kBlockSize <= newData.size()) {
                    uint32_t h = getHash(pos);
                    auto it = blockMap.find(h);
                    if (it != blockMap.end()) {
                        for (uint32_t boff : it->second) {
                            size_t avail = (std::min)(base.size() - boff, newData.size() - pos);
                            uint32_t len = ExtendMatch(&base[boff], &newData[pos], avail);
                            if (len >= kMinMatch) { found = true; break; }
                        }
                    }
                }
                if (found) break;
                ++pos;
            }
            EmitInsert(outDelta, newData.data() + start,
                       static_cast<uint32_t>(pos - start));
        }
    }

    return true;
}

bool ComputeDelta(const std::wstring& basePath,
                  const std::wstring& newPath,
                  std::vector<uint8_t>& outDelta)
{
    std::vector<uint8_t> base;
    if (!ReadFileToMemory(basePath, base)) return false;
    std::vector<uint8_t> newData;
    if (!ReadFileToMemory(newPath, newData)) return false;
    return ComputeDeltaFromMemory(base, newData, outDelta);
}

bool ApplyDelta(const std::vector<uint8_t>& baseData,
                const std::vector<uint8_t>& delta,
                std::vector<uint8_t>& outNew)
{
    if (delta.size() < 8) return false;

    uint32_t baseSize = static_cast<uint32_t>(delta[0])
                      | (static_cast<uint32_t>(delta[1]) << 8)
                      | (static_cast<uint32_t>(delta[2]) << 16)
                      | (static_cast<uint32_t>(delta[3]) << 24);
    uint32_t newSize  = static_cast<uint32_t>(delta[4])
                      | (static_cast<uint32_t>(delta[5]) << 8)
                      | (static_cast<uint32_t>(delta[6]) << 16)
                      | (static_cast<uint32_t>(delta[7]) << 24);

    if (baseData.size() != baseSize) return false;

    outNew.clear();
    outNew.reserve(newSize);

    size_t pos = 8;
    while (pos + 1 <= delta.size()) {
        uint8_t op = delta[pos++];
        if (pos + 4 > delta.size()) return false;

        if (op == 0x00) {
            if (pos + 8 > delta.size()) return false;
            uint32_t off = static_cast<uint32_t>(delta[pos])
                         | (static_cast<uint32_t>(delta[pos + 1]) << 8)
                         | (static_cast<uint32_t>(delta[pos + 2]) << 16)
                         | (static_cast<uint32_t>(delta[pos + 3]) << 24);
            uint32_t len = static_cast<uint32_t>(delta[pos + 4])
                         | (static_cast<uint32_t>(delta[pos + 5]) << 8)
                         | (static_cast<uint32_t>(delta[pos + 6]) << 16)
                         | (static_cast<uint32_t>(delta[pos + 7]) << 24);
            pos += 8;
            if (off > baseData.size() || len > baseData.size() - off) return false;
            outNew.insert(outNew.end(), baseData.begin() + off,
                          baseData.begin() + off + len);
        } else if (op == 0x01) {
            uint32_t len = static_cast<uint32_t>(delta[pos])
                         | (static_cast<uint32_t>(delta[pos + 1]) << 8)
                         | (static_cast<uint32_t>(delta[pos + 2]) << 16)
                         | (static_cast<uint32_t>(delta[pos + 3]) << 24);
            pos += 4;
            if (len > delta.size() - pos) return false;
            outNew.insert(outNew.end(), delta.begin() + pos,
                          delta.begin() + pos + len);
            pos += len;
        } else {
            return false;
        }
    }

    return outNew.size() == newSize;
}

bool ApplyDeltaToFile(const std::wstring& basePath,
                      const std::wstring& deltaPath,
                      const std::wstring& outputPath)
{
    std::vector<uint8_t> base;
    std::vector<uint8_t> delta;
    if (!ReadFileToMemory(basePath, base) || !ReadFileToMemory(deltaPath, delta)) return false;
    if (delta.size() < 8) return false;

    std::vector<uint8_t> result;
    if (!ApplyDelta(base, delta, result)) return false;

    return WriteFileBytes(outputPath, result.empty() ? nullptr : result.data(), result.size());
}

} // namespace fssentry
