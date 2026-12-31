cmake_minimum_required(VERSION 3.28)

project(fssentry
    VERSION 0.5.0
    DESCRIPTION "fssentry — ETW file I/O monitor with multi-frontend daemon architecture"
    LANGUAGES CXX
)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# ── x64 要求 ──────────────────────────────────────────────
if(WIN32 AND NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
    message(FATAL_ERROR "x64 (64-bit) is required on Windows")
endif()

# ── MSVC 编译选项 ─────────────────────────────────────────
if(MSVC)
    add_compile_options(/W4 /utf-8 /wd4828)
    add_definitions(-D_CRT_SECURE_NO_WARNINGS -D_SILENCE_ALL_CXX17_DEPRECATION_WARNINGS)
    add_definitions(-D_WIN32_WINNT=0x0A00 -DNOMINMAX)
endif()

# ── 跨平台核心逻辑与协议库（供守护进程、客户端与单元测试共用） ──
add_library(fssentry_core STATIC
    src/app/config.cpp
    src/app/noise_detector.cpp
    src/common/encoding.cpp
    src/common/path_utils.cpp
    src/common/fs_utils.cpp
    src/storage/delta.cpp
    src/storage/diff.cpp
    src/storage/version_tracker.cpp
    src/protocol/json_rpc.cpp
    src/daemon/sentry_service.cpp
)

target_include_directories(fssentry_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/src)

# ── Windows 可执行文件 ────────────────────────────────────
if(WIN32)
    # 1. 兼容单机版（管理员权限，内嵌交互式 CLI）
    add_executable(fssentry
        src/app/main.cpp
        src/app/snapshot_worker.cpp
        src/cli/cli.cpp
        src/capture/etw_capture.cpp
        src/capture/process_tracker.cpp
        src/storage/snapshot_store.cpp
    )

    target_include_directories(fssentry PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/src)

    target_link_libraries(fssentry PRIVATE
        fssentry_core
        bcrypt      # SHA-256
        advapi32    # ETW 会话管理
        tdh         # ETW 事件解码
    )

    if(MSVC)
        target_link_options(fssentry PRIVATE "/MANIFESTUAC:level='requireAdministrator' uiAccess='false'")
    endif()

    # 2. 后台特权守护进程（ETW 采集 + 异步快照 + Named Pipe JSON-RPC + Windows 服务）
    add_executable(fssentryd
        src/daemon/daemon_main.cpp
        src/daemon/win_backend.cpp
        src/daemon/win_service.cpp
        src/daemon/pipe_server.cpp
        src/app/snapshot_worker.cpp
        src/capture/etw_capture.cpp
        src/capture/process_tracker.cpp
        src/storage/snapshot_store.cpp
    )

    target_include_directories(fssentryd PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/src)

    target_link_libraries(fssentryd PRIVATE
        fssentry_core
        bcrypt      # SHA-256 + CSPRNG token
        advapi32    # ETW + Named Pipe DACL
        tdh         # ETW 事件解码
        shell32     # CommandLineToArgvW
    )

    if(MSVC)
        target_link_options(fssentryd PRIVATE "/MANIFESTUAC:level='requireAdministrator' uiAccess='false'")
    endif()

    # 3. 非特权瘦客户端 CLI（通过 Named Pipe 与 fssentryd 通信）
    add_executable(fssentry-cli
        clients/cli/main.cpp
    )

    target_include_directories(fssentry-cli PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/src)

    target_link_libraries(fssentry-cli PRIVATE
        fssentry_core
        shell32     # CommandLineToArgvW
    )

    if(MSVC)
        target_link_options(fssentry-cli PRIVATE "/MANIFESTUAC:level='asInvoker' uiAccess='false'")
    endif()

    # 将默认配置模板同步复制到可执行文件输出目录，避免裸启动时进程白名单为空
    add_custom_command(TARGET fssentry POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "${CMAKE_CURRENT_SOURCE_DIR}/config/fssentry.ini"
            "$<TARGET_FILE_DIR:fssentry>/fssentry.ini"
    )
    add_custom_command(TARGET fssentryd POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "${CMAKE_CURRENT_SOURCE_DIR}/config/fssentry.ini"
            "$<TARGET_FILE_DIR:fssentryd>/fssentry.ini"
    )
endif()

# ── 单元测试 ──────────────────────────────────────────────
option(FSSENTRY_BUILD_TESTS "Build fssentry unit tests" ON)
if(FSSENTRY_BUILD_TESTS)
    enable_testing()
    add_subdirectory(tests)
endif()
