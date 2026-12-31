export const MAX_RPC_FRAME_BYTES: number;
export function encodeFrame(payload: string | Buffer): Buffer;

export class FrameDecoder {
  push(chunk: Buffer): string[];
  reset(): void;
}

export class FssentryRpcError extends Error {
  code: number;
  method: string;
  constructor(code: number, message: string, method?: string);
}

export interface RuntimeInfo {
  version?: number;
  pid?: number;
  pipe: string;
  token: string;
}

export interface PipeClientOptions {
  runtimeFile?: string;
  pipeName?: string;
  token?: string;
  timeoutMs?: number;
}

export interface SubscribeOptions {
  autoReconnect?: boolean;
  reconnectDelayMs?: number;
  onError?: (err: Error) => void;
  onConnected?: () => void;
}

export class FssentryPipeClient {
  constructor(options?: PipeClientOptions);
  loadRuntimeInfo(): RuntimeInfo;
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  subscribeEvents(
    onEvent: (event: { type: string; [key: string]: unknown }) => void,
    options?: SubscribeOptions,
  ): { close: () => void };

  getStatus(): Promise<{
    repo_path: string;
    tracked_files: number;
    max_versions: number;
    rebase_keep: number;
    monitored_pids: number[];
  }>;
  reloadConfig(configPath?: string): Promise<{ reloaded: boolean; process_count: number }>;
  listFiles(prefix?: string): Promise<{ files: Array<{ path: string; version_count: number }> }>;
  listVersions(
    filePath: string,
    branch?: string,
  ): Promise<{
    path: string;
    versions: Array<{ version: number; timestamp: number; file_size: number }>;
    branches: string[];
  }>;
  showVersion(
    filePath: string,
    version: number,
    branch?: string,
  ): Promise<{ path: string; version: number; size: number; is_binary: boolean; content?: string }>;
  diffVersion(
    filePath: string,
    from: number,
    to?: number | 'working',
    context?: number,
    branch?: string,
  ): Promise<{
    path: string;
    is_binary: boolean;
    truncated: boolean;
    added: number;
    removed: number;
    unified: string;
    hunks: Array<{
      old_start: number;
      old_count: number;
      new_start: number;
      new_count: number;
      lines: Array<{ op: 'add' | 'remove' | 'context'; old_line: number; new_line: number; text: string }>;
    }>;
  }>;
  restoreVersion(
    filePath: string,
    version: number,
  ): Promise<{ restored: boolean; version: number; created_branch: string }>;
  switchBranch(
    filePath: string,
    branch: string,
  ): Promise<{ switched: boolean; branch: string; latest_version: number }>;
  deleteBranch(filePath: string, branch: string): Promise<{ deleted: boolean }>;
  deleteTrackedFile(filePath: string): Promise<{ deleted: boolean }>;
  listNoise(): Promise<{ candidates: Array<Record<string, unknown>> }>;
  acceptNoise(id: string, purgeSnapshots?: boolean): Promise<{ accepted: boolean; pattern: string }>;
  dismissNoise(id: string): Promise<{ dismissed: boolean; allow_pattern: string }>;
  revertNoise(pattern: string): Promise<{ reverted: boolean; pattern: string }>;
  registerProcess(
    pid: number,
    label?: string,
    includeChildren?: boolean,
  ): Promise<{ registered: boolean; pid: number; include_children: boolean; monitored_count: number }>;
  unregisterProcess(pid: number): Promise<{ removed: boolean; pid: number; monitored_count: number }>;
  listProcesses(): Promise<{ monitored_pids: number[] }>;
}

export interface DshFssentryConfig {
  enabled?: boolean;
  autoRegisterPid?: boolean;
  processLabel?: string;
  includeChildren?: boolean;
  enableRestoreTool?: boolean;
  subscribeEvents?: boolean;
  autoReconnect?: boolean;
  reconnectDelayMs?: number;
  enableWebUi?: boolean;
  webBasePath?: string;
  enableStandaloneUi?: boolean;
  uiHost?: string;
  uiPort?: number;
  runtimeFile?: string;
  pipeName?: string;
  token?: string;
  timeoutMs?: number;
}

export const name: string;
export const inject: { optional: string[] };
export const defaultConfig: Required<DshFssentryConfig>;
export function createFssentryWebHandler(
  client: FssentryPipeClient,
  options?: { basePath?: string },
): {
  handler: (req: unknown, res: unknown) => Promise<void>;
  broadcastSse: (event: Record<string, unknown>) => void;
  closeAllSse: () => void;
};
export function startStandaloneWebServer(
  client: FssentryPipeClient,
  options?: { host?: string; port?: number },
): Promise<{
  url: string;
  port: number;
  broadcastSse: (event: Record<string, unknown>) => void;
  close: () => Promise<void>;
}>;
export function createFssentryTools(
  client: FssentryPipeClient,
  options?: { enableRestoreTool?: boolean },
): Array<{
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args?: Record<string, unknown>) => Promise<unknown>;
}>;
export function apply(
  ctx: unknown,
  config?: DshFssentryConfig,
): {
  client: FssentryPipeClient;
  tools: ReturnType<typeof createFssentryTools>;
  registerSelfProcess: () => Promise<void>;
  getUiUrl: () => string;
} | undefined;
