/// @file framing.h
/// @brief 跨平台 4 字节小端长度前缀帧编解码（供 Named Pipe 与客户端共用）
#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace fssentry {

constexpr uint32_t kMaxRpcFrameBytes = 16U * 1024U * 1024U;

inline void EncodeFrameHeader(uint32_t payloadLen, uint8_t outHdr[4])
{
    outHdr[0] = static_cast<uint8_t>(payloadLen & 0xFF);
    outHdr[1] = static_cast<uint8_t>((payloadLen >> 8) & 0xFF);
    outHdr[2] = static_cast<uint8_t>((payloadLen >> 16) & 0xFF);
    outHdr[3] = static_cast<uint8_t>((payloadLen >> 24) & 0xFF);
}

inline uint32_t DecodeFrameHeader(const uint8_t hdr[4])
{
    return static_cast<uint32_t>(hdr[0])
         | (static_cast<uint32_t>(hdr[1]) << 8)
         | (static_cast<uint32_t>(hdr[2]) << 16)
         | (static_cast<uint32_t>(hdr[3]) << 24);
}

inline bool EncodeFrame(const std::string& payload, std::vector<uint8_t>& outFrame)
{
    if (payload.size() > kMaxRpcFrameBytes) return false;
    outFrame.resize(4 + payload.size());
    EncodeFrameHeader(static_cast<uint32_t>(payload.size()), outFrame.data());
    if (!payload.empty()) {
        std::copy(payload.begin(), payload.end(), outFrame.begin() + 4);
    }
    return true;
}

inline bool DecodeFrame(const std::vector<uint8_t>& frame, std::string& outPayload)
{
    if (frame.size() < 4) return false;
    uint32_t len = DecodeFrameHeader(frame.data());
    if (len > kMaxRpcFrameBytes || frame.size() != static_cast<size_t>(len) + 4) {
        return false;
    }
    outPayload.assign(reinterpret_cast<const char*>(frame.data() + 4), len);
    return true;
}

} // namespace fssentry
