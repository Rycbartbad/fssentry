# fssentry

**File System Sentry** — Real-time snapshot versioning tool powered by Windows ETW (Event Tracing for Windows) kernel-level file I/O monitoring.

fssentry uses ETW to capture file operations of target processes (e.g., AI coding assistants), automatically filters noisy cache/temp paths with a five-dimensional noise detection engine, creates versioned snapshots asynchronously with binary delta compression, and provides both an interactive standalone CLI (`fssentry`) and a multi-frontend daemon (`fssentryd`) + unprivileged thin CLI (`fssentry-cli`).

## Features

- **Kernel-level file I/O & process-tree monitoring** — Captures file create, read, write, delete, rename and real-time child process creation/exit via Windows ETW (`FileIo` + `Process`), automatically inheriting monitoring across spawned shells/tools (`pwsh`, `bash`, `python`, `git`)
- **Windows Service & DeepSeek Harness plugin** — Install `fssentryd` as an auto-start Windows Service (`--install-service`), dynamically register PIDs via `process.add`, and integrate directly with DeepSeek Harness via `clients/dsh-plugin/`
- **Asynchronous snapshot pipeline** — Decouples ETW event capture from SHA-256 hashing, delta encoding, content inspection, and disk I/O via a dedicated worker thread
- **Multi-frontend daemon architecture** — Privileged background daemon (`fssentryd`) exposes length-prefixed JSON-RPC 2.0 + real-time event streaming over Windows Named Pipe to unprivileged clients (`fssentry-cli`)
- **Automatic noise governance** — Five-dimensional scoring engine (`NoiseDetector`) with hard-veto protection for pre-existing user files and personal assets, automatic safe directory roll-up, and hot-reloaded `[auto_blacklist]` / `[noise_allowlist]`
- **External configuration** — Configure process whitelist, repository path, daemon pipe, noise thresholds, and rebase thresholds via `config/fssentry.ini` or `--config <path>`
- **Incremental version snapshots & line diff** — In-memory delta chain reconstruction with rsync-style rolling hash compression, atomic writes, and structured unified line diff
- **Version chain rebase & branch management** — Automatically compresses the delta chain while renumbering surviving branches; create branches on `restore`, switch between branches with `switch`, and promote branches to mainline

## Requirements

| Condition | Detail |
| :--- | :--- |
| OS | Windows 10+ (x64 only) |
| Compiler | MSVC (Visual Studio 2019+, C++17) |
| CMake | 3.28+ |
| Privilege | **Administrator** for `fssentry.exe` / `fssentryd.exe` (ETW `SeSystemProfilePrivilege`); standard user (`asInvoker`) for `fssentry-cli.exe` |

### Dependencies

- `bcrypt` — SHA-256 hashing & CSPRNG session tokens (Windows system library)
- `advapi32` — ETW session management & Named Pipe / file DACLs (Windows system library)
- `tdh` — ETW event decoding (Windows system library)
- `shell32` — Wide-character command-line parsing (`CommandLineToArgvW`)

### Build & Test

```powershell
# Configure and build Release (automatically copies config/fssentry.ini next to binaries)
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release

# Run unit & Windows integration tests (assertions remain active in both Debug and Release)
ctest --test-dir build -C Release --output-on-failure

# Run standalone interactive CLI (requires administrator)
.\build\Release\fssentry.exe --config .\config\fssentry.ini --no-wt

# Or install fssentryd as an auto-start Windows Service (administrator)
.\build\Release\fssentryd.exe --install-service --config .\config\fssentry.ini
Start-Service fssentryd

# Query via unprivileged thin CLI (standard user)
.\build\Release\fssentry-cli.exe status

# Connect DeepSeek Harness Desktop / Web plugin directly from GitHub (Calm MD3 UI, repo switcher & write-only snapshot filter)
dsh plugin --profile desktop add "github:Rycbartbad/fssentry#v0.11.1"
# Or track latest master directly (updates via `dsh plugin --profile desktop update dsh-plugin-fssentry`):
# dsh plugin --profile desktop add "github:Rycbartbad/fssentry"
```

## Project Layout

```text
fssentry/
  CMakeLists.txt
  config/
    fssentry.ini            # Default external configuration template
  protocol/
    schema_v1.md            # JSON-RPC 2.0 & event streaming protocol spec
  clients/
    cli/
      main.cpp              # Unprivileged thin CLI (fssentry-cli)
    dsh-plugin/             # DeepSeek Harness (Cordis) plugin + visual Web UI (zero native deps)
      package.json
      cordis.patch.yml
      src/                  # Named Pipe client, framing, HTTP/SSE bridge, DSH tools & Cordis entry
      web/                  # Zero-dependency visual Web dashboard (diff, branches, noise, live SSE)
      test/                 # Node.js integration tests
  src/
    app/
      main.cpp              # Standalone interactive entry point (fssentry)
      config.h/.cpp         # Zero-dependency INI configuration loader & serializer
      noise_detector.h/.cpp # Five-dimensional noise scoring & auto-blacklist engine
      snapshot_worker.h/.cpp# Async snapshot worker thread & event coalescer
    capture/
      etw_capture.h/.cpp    # ETW kernel session, event parsing & handle resolver
      process_tracker.h/.cpp# Thread-safe process whitelist, PID pruning & blacklist
      lru_cache.h           # O(1) hash + doubly-linked-list LRU cache
    daemon/
      daemon_main.cpp       # Privileged background daemon entry point (fssentryd)
      pipe_server.h/.cpp    # Overlapped Named Pipe JSON-RPC & event stream server
      sentry_service.h/.cpp # Unified v1 RPC service facade
      win_backend.h/.cpp    # Windows backend wiring store, tracker & noise engine
      win_service.h/.cpp    # Windows Service (SCM) install/uninstall & lifecycle
    protocol/
      framing.h             # 4-byte little-endian length-prefixed framing
      json_rpc.h/.cpp       # Zero-dependency JSON-RPC 2.0 parser, dispatcher & EventBus
    storage/
      snapshot_store.h/.cpp # Thread-safe snapshot repository, rebase & branch management
      version_tracker.h/.cpp# Thread-safe case-insensitive version & hash state
      delta.h/.cpp          # Binary rolling-hash delta encode/decode
      diff.h/.cpp           # Cross-platform structured line diff engine
      hash.h                # BCrypt SHA-256 file hashing
    cli/
      cli.h/.cpp            # Standalone interactive CLI commands
    common/
      encoding.h/.cpp       # UTF-8 / UTF-16 conversion
      path_utils.h/.cpp     # Path normalization, wildcards & quoted arg parser
      fs_utils.h/.cpp       # std::filesystem directory helpers
  tests/
    CMakeLists.txt
    test_assert.h           # Always-on test assertions (safe under NDEBUG)
    test_core.cpp           # Core utilities, delta & config tests
    test_protocol.cpp       # Framing, JSON-RPC, diff & SentryService tests
    test_noise.cpp          # NoiseDetector & noise.* RPC tests
    test_win_integration.cpp# Windows SnapshotStore, SnapshotWorker, ProcessTracker & Pipe tests
```

## Usage

On startup, `fssentry.exe` and `fssentryd.exe` load configuration from `--config <path>` if provided, or `fssentry.ini` next to the executable (automatically copied during build). If no configuration file is found, built-in defaults have an empty `[processes]` whitelist (zero hardcoded third-party process names or blacklists) and repository at `%ProgramData%\fssentry\repo`, printing a startup warning.

### Standalone Interactive CLI (`fssentry`)

| Command | Description |
| :--- | :--- |
| `ls` | List files and directories in the current directory, showing version count per file |
| `cd <dir>` | Change directory (`..` for parent, `/` for root) |
| `tree [path]` | Display version history and branch structure as a tree |
| `restore <file> <version>` | Restore a file to a specified version (auto-creates a branch to preserve replaced versions) |
| `show <file> <version>` | View or export file content at a specified version (`-o` for output path, `-b` for branch) |
| `switch <file> <branch>` | Switch a file to a different branch |
| `monitor` | Enable real-time event display (press any key to stop) |
| `delete <file/dir>` | Delete all version records for a file or directory |
| `help` | Show help information |
| `quit` / `exit` | Exit |

### Thin Daemon Client (`fssentry-cli`)

`fssentry-cli [--runtime <path>] <command> [args]` supports `status`, `ls`, `versions`, `show`, `diff`, `restore`, `switch`, `delete-branch`, `delete`, `reload`, `noise-list`, `noise-accept`, `noise-dismiss`, `noise-revert`, `process-add`, `process-remove`, `process-list`, and `monitor`. See [protocol/schema_v1.md](protocol/schema_v1.md) for the full RPC specification and [clients/dsh-plugin/README.md](clients/dsh-plugin/README.md) for DeepSeek Harness integration.

## Storage Layout

```text
%ProgramData%\fssentry\repo\
  snapshots\
    <drive><rel_path>\
      v0                      # Base file (full copy)
      v1.delta                # v0 -> v1 binary delta
      v2.delta                # v1 -> v2 binary delta
      .branches\
        fork_v2_20260617T104500\
          v3.delta            # Delta forked from v2
```

No metadata files — all state is derived entirely from the directory structure.

## License

MIT
