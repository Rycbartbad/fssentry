/// @file diff.h
/// @brief 跨平台行级文本 Diff 引擎，产出结构化 Hunk 供多前端统一渲染
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace fssentry {

enum class DiffOp {
    Context,
    Add,
    Remove
};

struct DiffLine {
    DiffOp op = DiffOp::Context;
    int oldLineNo = 0;
    int newLineNo = 0;
    std::string text;
};

struct DiffHunk {
    int oldStart = 0;
    int oldCount = 0;
    int newStart = 0;
    int newCount = 0;
    std::vector<DiffLine> lines;
};

struct DiffResult {
    bool isBinary = false;
    bool truncated = false;
    size_t addedLines = 0;
    size_t removedLines = 0;
    std::vector<DiffHunk> hunks;
};

/// @brief 计算两份字节缓冲区的行级差异
/// @param oldData      旧版本字节内容
/// @param newData      新版本字节内容
/// @param contextLines 每个变更块前后保留的上下文行数
DiffResult ComputeLineDiff(const std::vector<uint8_t>& oldData,
                           const std::vector<uint8_t>& newData,
                           int contextLines = 3);

/// @brief 将结构化 DiffResult 格式化为标准 Unified Diff 文本
std::string FormatUnifiedDiff(const DiffResult& diff,
                              const std::string& oldLabel = "a",
                              const std::string& newLabel = "b");

} // namespace fssentry
