/// @file main.cpp
/// @brief fssentry-cli — 无需管理员权限的薄客户端，通过 Named Pipe 连接 fssentryd

#include "common/encoding.h"
#include "protocol/framing.h"
#include "protocol/json_rpc.h"

#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>

using namespace fssentry;

namespace {

struct RuntimeInfo {
    std::wstring pipeName = L"\\\\.\\pipe\\fssentry";
    std::string token;
};

static bool TryParsePositivePid(const std::string& raw, int& outPid)
{
    if (raw.empty()) return false;
    for (char ch : raw) {
        if (ch < '0' || ch > '9') return false;
    }
    try {
        size_t pos = 0;
        int v = std::stoi(raw, &pos);
        if (pos != raw.size() || v <= 0) return false;
        outPid = v;
        return true;
    } catch (...) {
        return false;
    }
}

static bool TryParseVersion(const std::string& raw, int& outVer)
{
    std::string s = raw;
    if (!s.empty() && (s[0] == 'v' || s[0] == 'V')) {
        s.erase(0, 1);
    }
    if (s.empty()) return false;
    try {
        size_t pos = 0;
        int v = std::stoi(s, &pos);
        if (pos != s.size() || v < 0) return false;
        outVer = v;
        return true;
    } catch (...) {
        return false;
    }
}

static bool ExtractJsonStringField(const std::string& text, const std::string& key, std::string& out)
{
    // 利用已有 JSON 解析器（将 flat JSON 包成 params 对象）安全提取并反转义字符串字段
    RpcRequest dummy;
    std::string err;
    std::string wrapped = "{\"jsonrpc\":\"2.0\",\"id\":\"0\",\"method\":\"_\",\"params\":" + text + "}";
    if (!ParseRpcRequest(wrapped, dummy, err)) {
        return false;
    }
    if (!dummy.HasParam(key)) return false;
    out = dummy.GetString(key);
    return true;
}

static bool LoadRuntimeInfo(const std::wstring& customRuntimePath, RuntimeInfo& out)
{
    std::wstring path = customRuntimePath;
    if (path.empty()) {
        wchar_t buf[MAX_PATH] = {};
        ExpandEnvironmentStringsW(L"%ProgramData%\\fssentry\\runtime.json", buf, MAX_PATH);
        path = buf;
    }
    std::ifstream f(path, std::ios::binary);
    if (!f) return false;
    std::ostringstream oss;
    oss << f.rdbuf();
    std::string content = oss.str();

    std::string pipeUtf8;
    if (ExtractJsonStringField(content, "pipe", pipeUtf8) && !pipeUtf8.empty()) {
        out.pipeName = ToWide(pipeUtf8);
    }
    return ExtractJsonStringField(content, "token", out.token);
}

static bool ReadExact(HANDLE h, uint8_t* buf, size_t len)
{
    size_t done = 0;
    while (done < len) {
        DWORD chunk = 0;
        if (!ReadFile(h, buf + done, static_cast<DWORD>(len - done), &chunk, nullptr) || chunk == 0)
            return false;
        done += chunk;
    }
    return true;
}

static bool WriteExact(HANDLE h, const uint8_t* buf, size_t len)
{
    size_t done = 0;
    while (done < len) {
        DWORD chunk = 0;
        if (!WriteFile(h, buf + done, static_cast<DWORD>(len - done), &chunk, nullptr) || chunk == 0)
            return false;
        done += chunk;
    }
    return true;
}

static bool CallDaemon(const RuntimeInfo& rt,
                       const std::string& method,
                       const std::string& paramsJson,
                       bool streamEvents)
{
    HANDLE hPipe = CreateFileW(rt.pipeName.c_str(), GENERIC_READ | GENERIC_WRITE,
                               0, nullptr, OPEN_EXISTING, 0, nullptr);
    if (hPipe == INVALID_HANDLE_VALUE) {
        std::cerr << "无法连接到 fssentryd，请确认守护进程正在运行" << std::endl;
        return false;
    }

    std::ostringstream req;
    req << "{\"jsonrpc\":\"2.0\",\"id\":\"1\",\"token\":" << JsonQuote(rt.token)
        << ",\"method\":" << JsonQuote(method)
        << ",\"params\":" << (paramsJson.empty() ? "{}" : paramsJson) << "}";

    std::vector<uint8_t> frame;
    if (!EncodeFrame(req.str(), frame) || !WriteExact(hPipe, frame.data(), frame.size())) {
        CloseHandle(hPipe);
        return false;
    }

    auto readOne = [&](std::string& out) -> bool {
        uint8_t hdr[4];
        if (!ReadExact(hPipe, hdr, 4)) return false;
        uint32_t len = DecodeFrameHeader(hdr);
        if (len > kMaxRpcFrameBytes) return false;
        out.resize(len);
        return len == 0 || ReadExact(hPipe, reinterpret_cast<uint8_t*>(&out[0]), len);
    };

    std::string resp;
    if (!readOne(resp)) {
        CloseHandle(hPipe);
        return false;
    }
    std::cout << resp << std::endl;

    if (streamEvents) {
        while (readOne(resp)) {
            std::cout << resp << std::endl;
        }
    }

    CloseHandle(hPipe);
    return true;
}

static void PrintUsage()
{
    std::cout << "用法: fssentry-cli [--runtime <runtime.json路径>] <命令> [参数]\n"
              << "  status                               查看守护进程状态\n"
              << "  ls [前缀路径]                         列出已追踪文件\n"
              << "  versions <路径> [分支名]              列出版本与分支\n"
              << "  show <路径> <版本号> [分支名]         读取指定版本内容\n"
              << "  diff <路径> <from> [to|working]       查看行级差异\n"
              << "  restore <路径> <版本号>               恢复指定版本\n"
              << "  switch <路径> <分支名>                切换分支为主线\n"
              << "  delete-branch <路径> <分支名>         删除分支\n"
              << "  delete <路径>                         删除文件所有快照\n"
              << "  reload [配置文件路径]                 热重载配置\n"
              << "  noise-list                           查看噪声候选与自动静音规则\n"
              << "  noise-accept <id> [--purge]          采纳噪声建议（--purge 同步清理已有快照）\n"
              << "  noise-dismiss <id>                   拒绝建议并加入放行名单\n"
              << "  noise-revert <pattern>               撤销已自动静音的黑名单规则\n"
              << "  process-add <pid> [label]            动态注册进程及其子进程树纳入监控\n"
              << "  process-remove <pid>                 移除已注册的监控进程 PID\n"
              << "  process-list                         列出当前受监控的全部 PID\n"
              << "  monitor                               实时订阅事件流\n";
}

} // namespace

int main()
{
    SetConsoleOutputCP(CP_UTF8);

    // 使用宽字符命令行参数并转 UTF-8，确保中文及非 ASCII 路径不乱码
    int wargc = 0;
    LPWSTR* wargv = CommandLineToArgvW(GetCommandLineW(), &wargc);
    if (!wargv) {
        std::cerr << "解析命令行参数失败" << std::endl;
        return 1;
    }

    std::wstring customRuntimePath;
    std::vector<std::string> args;
    for (int i = 1; i < wargc; ++i) {
        if (wcscmp(wargv[i], L"--runtime") == 0 && i + 1 < wargc) {
            customRuntimePath = wargv[++i];
        } else {
            args.push_back(ToUtf8(wargv[i]));
        }
    }
    LocalFree(wargv);

    if (args.empty() || args[0] == "-h" || args[0] == "--help" || args[0] == "help") {
        PrintUsage();
        return 0;
    }

    RuntimeInfo rt;
    if (!LoadRuntimeInfo(customRuntimePath, rt)) {
        std::cerr << "未找到 runtime.json，请先以管理员权限启动 fssentryd" << std::endl;
        return 1;
    }

    const std::string& cmd = args[0];
    if (cmd == "status") {
        return CallDaemon(rt, "status.get", "{}", false) ? 0 : 1;
    } else if (cmd == "ls") {
        std::string params = (args.size() >= 2)
            ? ("{\"prefix\":" + JsonQuote(args[1]) + "}") : "{}";
        return CallDaemon(rt, "tree.list", params, false) ? 0 : 1;
    } else if (cmd == "versions" && args.size() >= 2) {
        std::ostringstream p;
        p << "{\"path\":" << JsonQuote(args[1]);
        if (args.size() >= 3) p << ",\"branch\":" << JsonQuote(args[2]);
        p << "}";
        return CallDaemon(rt, "version.list", p.str(), false) ? 0 : 1;
    } else if (cmd == "show" && args.size() >= 3) {
        int ver = -1;
        if (!TryParseVersion(args[2], ver)) {
            std::cerr << "无效的版本号: " << args[2] << std::endl;
            return 1;
        }
        std::ostringstream p;
        p << "{\"path\":" << JsonQuote(args[1]) << ",\"version\":" << ver;
        if (args.size() >= 4) p << ",\"branch\":" << JsonQuote(args[3]);
        p << "}";
        return CallDaemon(rt, "version.show", p.str(), false) ? 0 : 1;
    } else if (cmd == "diff" && args.size() >= 3) {
        int fromVer = -1;
        if (!TryParseVersion(args[2], fromVer)) {
            std::cerr << "无效的起始版本号: " << args[2] << std::endl;
            return 1;
        }
        std::string toRaw = (args.size() >= 4) ? args[3] : "working";
        std::ostringstream p;
        p << "{\"path\":" << JsonQuote(args[1]) << ",\"from\":" << fromVer << ",\"to\":";
        if (toRaw == "working") {
            p << "\"working\"";
        } else {
            int toVer = -1;
            if (!TryParseVersion(toRaw, toVer)) {
                std::cerr << "无效的目标版本号: " << toRaw << std::endl;
                return 1;
            }
            p << toVer;
        }
        p << "}";
        return CallDaemon(rt, "version.diff", p.str(), false) ? 0 : 1;
    } else if (cmd == "restore" && args.size() >= 3) {
        int ver = -1;
        if (!TryParseVersion(args[2], ver)) {
            std::cerr << "无效的版本号: " << args[2] << std::endl;
            return 1;
        }
        std::ostringstream p;
        p << "{\"path\":" << JsonQuote(args[1]) << ",\"version\":" << ver << "}";
        return CallDaemon(rt, "version.restore", p.str(), false) ? 0 : 1;
    } else if (cmd == "switch" && args.size() >= 3) {
        std::ostringstream p;
        p << "{\"path\":" << JsonQuote(args[1]) << ",\"branch\":" << JsonQuote(args[2]) << "}";
        return CallDaemon(rt, "branch.switch", p.str(), false) ? 0 : 1;
    } else if (cmd == "delete-branch" && args.size() >= 3) {
        std::ostringstream p;
        p << "{\"path\":" << JsonQuote(args[1]) << ",\"branch\":" << JsonQuote(args[2]) << "}";
        return CallDaemon(rt, "branch.delete", p.str(), false) ? 0 : 1;
    } else if (cmd == "delete" && args.size() >= 2) {
        std::string p = "{\"path\":" + JsonQuote(args[1]) + "}";
        return CallDaemon(rt, "file.delete", p, false) ? 0 : 1;
    } else if (cmd == "reload") {
        std::string p = (args.size() >= 2)
            ? ("{\"config_path\":" + JsonQuote(args[1]) + "}") : "{}";
        return CallDaemon(rt, "config.reload", p, false) ? 0 : 1;
    } else if (cmd == "noise-list") {
        return CallDaemon(rt, "noise.list", "{}", false) ? 0 : 1;
    } else if (cmd == "noise-accept" && args.size() >= 2) {
        bool purge = (args.size() >= 3 && args[2] == "--purge");
        std::ostringstream p;
        p << "{\"id\":" << JsonQuote(args[1])
          << ",\"purge_snapshots\":" << (purge ? "true" : "false") << "}";
        return CallDaemon(rt, "noise.accept", p.str(), false) ? 0 : 1;
    } else if (cmd == "noise-dismiss" && args.size() >= 2) {
        std::string p = "{\"id\":" + JsonQuote(args[1]) + "}";
        return CallDaemon(rt, "noise.dismiss", p, false) ? 0 : 1;
    } else if (cmd == "noise-revert" && args.size() >= 2) {
        std::string p = "{\"pattern\":" + JsonQuote(args[1]) + "}";
        return CallDaemon(rt, "noise.revert", p, false) ? 0 : 1;
    } else if (cmd == "process-add" && args.size() >= 2) {
        int pid = -1;
        if (!TryParsePositivePid(args[1], pid)) {
            std::cerr << "无效的 PID: " << args[1] << std::endl;
            return 1;
        }
        std::ostringstream p;
        p << "{\"pid\":" << pid << ",\"include_children\":true";
        if (args.size() >= 3) p << ",\"label\":" << JsonQuote(args[2]);
        p << "}";
        return CallDaemon(rt, "process.add", p.str(), false) ? 0 : 1;
    } else if (cmd == "process-remove" && args.size() >= 2) {
        int pid = -1;
        if (!TryParsePositivePid(args[1], pid)) {
            std::cerr << "无效的 PID: " << args[1] << std::endl;
            return 1;
        }
        std::string p = "{\"pid\":" + std::to_string(pid) + "}";
        return CallDaemon(rt, "process.remove", p, false) ? 0 : 1;
    } else if (cmd == "process-list") {
        return CallDaemon(rt, "process.list", "{}", false) ? 0 : 1;
    } else if (cmd == "monitor") {
        return CallDaemon(rt, "events.subscribe", "{}", true) ? 0 : 1;
    }

    PrintUsage();
    return 1;
}
