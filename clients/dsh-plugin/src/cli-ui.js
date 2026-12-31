#!/usr/bin/env node
/**
 * @file cli-ui.js
 * @description 独立启动 fssentry 本地可视化 Web 控制台（http://127.0.0.1:47291）
 */

import { FssentryPipeClient } from './pipe-client.js';
import { startStandaloneWebServer } from './web-server.js';

const args = process.argv.slice(2);
let port = 47291;
let runtimeFile = '';

for (let i = 0; i < args.length; i++) {
  if ((args[i] === '--port' || args[i] === '-p') && i + 1 < args.length) {
    port = Number.parseInt(args[++i], 10) || 47291;
  } else if (args[i] === '--runtime' && i + 1 < args.length) {
    runtimeFile = args[++i];
  } else if (args[i] === '-h' || args[i] === '--help') {
    console.log('用法: fssentry-ui [--port 47291] [--runtime <runtime.json路径>]');
    process.exit(0);
  }
}

const client = new FssentryPipeClient({ runtimeFile });
const web = await startStandaloneWebServer(client, { host: '127.0.0.1', port });

const sub = client.subscribeEvents(
  (ev) => web.broadcastSse(ev),
  { autoReconnect: true, reconnectDelayMs: 3000 },
);

console.log(`fssentry 可视化控制台已启动: ${web.url}`);
console.log('按 Ctrl+C 退出');

const shutdown = async () => {
  sub.close();
  await web.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
