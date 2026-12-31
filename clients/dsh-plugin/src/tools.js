/**
 * @file tools.js
 * @description 为 DeepSeek Harness Agent 构造标准化的 fssentry 工具定义
 */

const DEFAULT_JSON_OUTPUT = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [
    { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
  ],
};

/**
 * 构建要注册到 DSH `ctx.tools` 的工具列表
 * @param {import('./pipe-client.js').FssentryPipeClient} client
 * @param {{ enableRestoreTool?: boolean }} [options]
 */
export function createFssentryTools(client, options = {}) {
  const enableRestoreTool = options.enableRestoreTool ?? false;

  const tools = [
    {
      name: 'fssentry_status',
      description: 'Get fssentryd kernel file-monitoring daemon status, repository path, tracked file count, and monitored PIDs.',
      parameters: {
        type: 'object',
        properties: {},
      },
      async execute() {
        return client.getStatus();
      },
    },
    {
      name: 'fssentry_list_files',
      description: 'List files tracked by fssentryd snapshots, optionally filtered by a path prefix.',
      parameters: {
        type: 'object',
        properties: {
          prefix: {
            type: 'string',
            description: 'Optional directory or path prefix (e.g. D:\\Projects\\MyApp)',
          },
        },
      },
      async execute(args = {}) {
        return client.listFiles(args.prefix || '');
      },
    },
    {
      name: 'fssentry_versions',
      description: 'List all recorded snapshot versions and branches for a specific file path.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Absolute Windows path of the tracked file',
          },
          branch: {
            type: 'string',
            description: 'Optional branch name to inspect',
          },
        },
        required: ['path'],
      },
      async execute(args) {
        return client.listVersions(args.path, args.branch || '');
      },
    },
    {
      name: 'fssentry_diff',
      description: 'Compute a structured line-level unified diff between a snapshot version and another version or the current working file.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Absolute Windows path of the tracked file',
          },
          from: {
            type: 'integer',
            description: 'Source version number (e.g. 0)',
          },
          to: {
            description: 'Target version number or "working" (default: "working")',
          },
          context: {
            type: 'integer',
            description: 'Context lines around each change hunk (default: 3)',
          },
          branch: {
            type: 'string',
            description: 'Optional branch name',
          },
        },
        required: ['path', 'from'],
      },
      async execute(args) {
        return client.diffVersion(
          args.path,
          args.from,
          args.to ?? 'working',
          args.context ?? 3,
          args.branch || '',
        );
      },
    },
    {
      name: 'fssentry_show',
      description: 'Read the full text content (or binary metadata) of a file at a specific snapshot version.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Absolute Windows path of the tracked file',
          },
          version: {
            type: 'integer',
            description: 'Snapshot version number (e.g. 0)',
          },
          branch: {
            type: 'string',
            description: 'Optional branch name',
          },
        },
        required: ['path', 'version'],
      },
      async execute(args) {
        return client.showVersion(args.path, args.version, args.branch || '');
      },
    },
    {
      name: 'fssentry_noise_list',
      description: 'Inspect noise candidates and auto-muted blacklist patterns scored by fssentryd.',
      parameters: {
        type: 'object',
        properties: {},
      },
      async execute() {
        return client.listNoise();
      },
    },
  ];

  if (enableRestoreTool) {
    tools.push({
      name: 'fssentry_restore',
      description: 'Restore a file on disk to a specific snapshot version (automatically preserves replaced versions in a new backup branch).',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Absolute Windows path of the tracked file',
          },
          version: {
            type: 'integer',
            description: 'Target snapshot version number to restore',
          },
        },
        required: ['path', 'version'],
      },
      async execute(args) {
        return client.restoreVersion(args.path, args.version);
      },
    });
  }

  return tools.map((t) => (t.output ? t : { ...t, output: DEFAULT_JSON_OUTPUT }));
}
