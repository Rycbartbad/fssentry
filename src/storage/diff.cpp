/// @file diff.cpp
/// @brief 跨平台行级文本 Diff 引擎实现（前后缀裁剪 + LCS 动态规划 + Hunk 合并）

#include "storage/diff.h"

#include <algorithm>
#include <sstream>

namespace fssentry {

namespace {

constexpr size_t kBinaryProbeBytes = 4096;
constexpr size_t kMaxDpMatrixCells = 4000000;

static bool IsBinaryBuffer(const std::vector<uint8_t>& data)
{
    size_t n = (std::min)(data.size(), kBinaryProbeBytes);
    for (size_t i = 0; i < n; ++i) {
        if (data[i] == 0) return true;
    }
    return false;
}

static std::vector<std::string> SplitLines(const std::vector<uint8_t>& data)
{
    std::vector<std::string> lines;
    if (data.empty()) return lines;

    size_t start = 0;
    // 跳过 UTF-8 BOM
    if (data.size() >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF) {
        start = 3;
    }

    size_t i = start;
    while (i < data.size()) {
        size_t lineStart = i;
        while (i < data.size() && data[i] != '\n') ++i;
        size_t lineEnd = i;
        if (lineEnd > lineStart && data[lineEnd - 1] == '\r') {
            --lineEnd;
        }
        lines.emplace_back(reinterpret_cast<const char*>(data.data() + lineStart),
                           lineEnd - lineStart);
        if (i < data.size() && data[i] == '\n') ++i;
    }
    return lines;
}

static std::vector<DiffHunk> BuildHunks(const std::vector<DiffLine>& allLines, int contextLines)
{
    if (contextLines < 0) contextLines = 0;
    std::vector<DiffHunk> hunks;

    const size_t total = allLines.size();
    std::vector<size_t> changeIdx;
    for (size_t i = 0; i < total; ++i) {
        if (allLines[i].op != DiffOp::Context) {
            changeIdx.push_back(i);
        }
    }
    if (changeIdx.empty()) return hunks;

    size_t idx = 0;
    while (idx < changeIdx.size()) {
        size_t firstChange = changeIdx[idx];
        size_t lastChange = firstChange;
        while (idx + 1 < changeIdx.size() &&
               changeIdx[idx + 1] <= lastChange + static_cast<size_t>(contextLines) * 2 + 1) {
            ++idx;
            lastChange = changeIdx[idx];
        }

        size_t hunkStart = (firstChange > static_cast<size_t>(contextLines))
            ? firstChange - static_cast<size_t>(contextLines) : 0;
        size_t hunkEnd = (std::min)(total, lastChange + static_cast<size_t>(contextLines) + 1);

        DiffHunk hunk;
        int firstOld = 0, firstNew = 0;
        int oldCnt = 0, newCnt = 0;
        for (size_t k = hunkStart; k < hunkEnd; ++k) {
            const auto& dl = allLines[k];
            if (dl.op != DiffOp::Add) {
                if (firstOld == 0) firstOld = dl.oldLineNo;
                ++oldCnt;
            }
            if (dl.op != DiffOp::Remove) {
                if (firstNew == 0) firstNew = dl.newLineNo;
                ++newCnt;
            }
            hunk.lines.push_back(dl);
        }
        hunk.oldStart = firstOld;
        hunk.oldCount = oldCnt;
        hunk.newStart = firstNew;
        hunk.newCount = newCnt;
        hunks.push_back(std::move(hunk));
        ++idx;
    }

    return hunks;
}

} // anonymous namespace

DiffResult ComputeLineDiff(const std::vector<uint8_t>& oldData,
                           const std::vector<uint8_t>& newData,
                           int contextLines)
{
    DiffResult res;
    if (IsBinaryBuffer(oldData) || IsBinaryBuffer(newData)) {
        res.isBinary = true;
        return res;
    }

    auto oldLines = SplitLines(oldData);
    auto newLines = SplitLines(newData);

    // 1. 裁剪公共前缀与公共后缀，显著缩小 DP 规模
    size_t prefix = 0;
    while (prefix < oldLines.size() && prefix < newLines.size() &&
           oldLines[prefix] == newLines[prefix]) {
        ++prefix;
    }

    size_t suffix = 0;
    while (suffix < oldLines.size() - prefix &&
           suffix < newLines.size() - prefix &&
           oldLines[oldLines.size() - 1 - suffix] == newLines[newLines.size() - 1 - suffix]) {
        ++suffix;
    }

    size_t midOld = oldLines.size() - prefix - suffix;
    size_t midNew = newLines.size() - prefix - suffix;

    std::vector<DiffLine> editScript;
    editScript.reserve(oldLines.size() + newLines.size());

    int oldNo = 1;
    int newNo = 1;
    for (size_t i = 0; i < prefix; ++i) {
        editScript.push_back({DiffOp::Context, oldNo++, newNo++, oldLines[i]});
    }

    if (midOld > 0 || midNew > 0) {
        if (midOld * midNew > kMaxDpMatrixCells) {
            // 超大文本回退为整块替换，避免内存爆炸
            res.truncated = true;
            for (size_t i = 0; i < midOld; ++i) {
                editScript.push_back({DiffOp::Remove, oldNo++, 0, oldLines[prefix + i]});
                ++res.removedLines;
            }
            for (size_t j = 0; j < midNew; ++j) {
                editScript.push_back({DiffOp::Add, 0, newNo++, newLines[prefix + j]});
                ++res.addedLines;
            }
        } else {
            const size_t cols = midNew + 1;
            std::vector<uint32_t> dp((midOld + 1) * cols, 0);
            for (size_t i = midOld; i-- > 0;) {
                for (size_t j = midNew; j-- > 0;) {
                    if (oldLines[prefix + i] == newLines[prefix + j]) {
                        dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1;
                    } else {
                        dp[i * cols + j] = (std::max)(dp[(i + 1) * cols + j],
                                                      dp[i * cols + (j + 1)]);
                    }
                }
            }

            size_t i = 0, j = 0;
            while (i < midOld && j < midNew) {
                if (oldLines[prefix + i] == newLines[prefix + j]) {
                    editScript.push_back({DiffOp::Context, oldNo++, newNo++, oldLines[prefix + i]});
                    ++i;
                    ++j;
                } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
                    editScript.push_back({DiffOp::Remove, oldNo++, 0, oldLines[prefix + i]});
                    ++res.removedLines;
                    ++i;
                } else {
                    editScript.push_back({DiffOp::Add, 0, newNo++, newLines[prefix + j]});
                    ++res.addedLines;
                    ++j;
                }
            }
            while (i < midOld) {
                editScript.push_back({DiffOp::Remove, oldNo++, 0, oldLines[prefix + i]});
                ++res.removedLines;
                ++i;
            }
            while (j < midNew) {
                editScript.push_back({DiffOp::Add, 0, newNo++, newLines[prefix + j]});
                ++res.addedLines;
                ++j;
            }
        }
    }

    for (size_t i = 0; i < suffix; ++i) {
        size_t idx = oldLines.size() - suffix + i;
        editScript.push_back({DiffOp::Context, oldNo++, newNo++, oldLines[idx]});
    }

    res.hunks = BuildHunks(editScript, contextLines);
    return res;
}

std::string FormatUnifiedDiff(const DiffResult& diff,
                              const std::string& oldLabel,
                              const std::string& newLabel)
{
    if (diff.isBinary) {
        return "Binary files " + oldLabel + " and " + newLabel + " differ\n";
    }
    if (diff.hunks.empty()) {
        return {};
    }

    std::ostringstream oss;
    oss << "--- " << oldLabel << "\n"
        << "+++ " << newLabel << "\n";
    for (const auto& h : diff.hunks) {
        oss << "@@ -" << h.oldStart << "," << h.oldCount
            << " +" << h.newStart << "," << h.newCount << " @@\n";
        for (const auto& line : h.lines) {
            char prefix = ' ';
            if (line.op == DiffOp::Add) prefix = '+';
            else if (line.op == DiffOp::Remove) prefix = '-';
            oss << prefix << line.text << "\n";
        }
    }
    return oss.str();
}

} // namespace fssentry
