/// @file etw_capture.h
/// @brief ETW 内核文件 I/O 捕获引擎 — EventInfo 数据结构 + LRU 缓存 + EtwCapture 类
#pragma once

#include <atomic>
#include <cstdint>
#include <cstdio>
#include <functional>
#include <mutex>
#include <set>
#include <string>
#include <unordered_map>
#include <vector>

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <evntrace.h>
#include <evntcons.h>

#include "capture/lru_cache.h"

namespace fssentry {

class ProcessTracker;

struct EventInfo {
    uint64_t    timestamp = 0;
    uint32_t    pid = 0;
    uint8_t     opcode = 0;
    std::wstring processName;
    std::wstring path;
    std::string  opName;
    uint64_t    fileSize = 0;
    bool        hasFileSize = false;
};

inline const char* OpName(uint8_t op) {
    switch (op) {
        case 0:  return "Nm";   case 32: return "FC";   case 35: return "FD";
        case 64: return "Crt";  case 65: return "Cln";  case 66: return "Cls";
        case 67: return "Rd";   case 68: return "Wr";   case 69: return "Set";
        case 70: return "Del";  case 71: return "Ren";  case 72: return "DE";
        case 73: return "Fl";   case 74: return "QI";   case 75: return "FSC";
        case 76: return "Op";   case 77: return "DN";
        default: return "?";
    }
}

using EventCallback = std::function<void(const EventInfo&)>;

class EtwCapture {
public:
    EtwCapture();
    ~EtwCapture();

    EtwCapture(const EtwCapture&) = delete;
    EtwCapture& operator=(const EtwCapture&) = delete;

    bool Start(ProcessTracker& tracker);
    void Stop();

    bool IsRunning() const { return running_; }
    ULONG LastError() const { return lastError_; }

    void SetEventCallback(EventCallback cb) { eventCb_ = std::move(cb); }

private:
    static void WINAPI EventRecordCallback(EVENT_RECORD* pEvent);
    static ULONG  WINAPI BufferCallback(EVENT_TRACE_LOGFILEW* pLog);
    void OnEvent(EVENT_RECORD* pEvent);

    static DWORD WINAPI TraceThreadProc(LPVOID param);
    DWORD TraceThread();

    static DWORD WINAPI DiscoveryThreadProc(LPVOID param);
    DWORD DiscoveryThread();

    void BuildDriveMap();
    bool DeviceToDos(const wchar_t* src, wchar_t* dst, int dch) const;
    const wchar_t* FileMapResolve(uint64_t fileKey, uint64_t fileObj);
    const wchar_t* GetProcName(DWORD pid);
    void ResolveHandles(DWORD pid);
    bool ResolvePathLazy(DWORD pid, uint64_t fileKey, uint64_t fileObj);

    bool StartKernelSession();
    void StopKernelSession();
    void CloseTraceHandle();

    struct DriveMapEntry { std::wstring device; wchar_t drive[4]; };
    std::vector<DriveMapEntry> drives_;

    LRUCache<uint64_t, std::wstring, 4096> fileMap_;

    std::unordered_map<DWORD, std::wstring> procCache_;
    SRWLOCK procCacheLock_{SRWLOCK_INIT};

    std::set<uint64_t> lazyTried_;
    std::vector<BYTE> lazyQueryBuf_;
    SRWLOCK lazyLock_{SRWLOCK_INIT};

    TRACEHANDLE sessionHandle_{0};
    std::mutex traceHandleMutex_;
    TRACEHANDLE traceHandle_{0};
    HANDLE traceThread_{nullptr};
    HANDLE discoveryThread_{nullptr};
    HANDLE stopEvent_{nullptr};

    ProcessTracker* tracker_{nullptr};
    EventCallback   eventCb_;

    ULONG lastError_{ERROR_SUCCESS};
    std::atomic<bool> running_{false};
};

} // namespace fssentry
