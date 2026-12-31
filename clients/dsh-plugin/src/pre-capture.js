/**
 * @file pre-capture.js
 * @description DeepSeek Harness `tools/execute` 同步预拍中间件：
 *              在 Agent 真正执行写/删/覆写文件或 PowerShell/Bash 删除命令之前，
 *              提取受影响的目标路径并同步调用 fssentryd `snapshot.capture` 备份原文件，
 *              彻底解决“存量文件被 Remove-Item 秒删时 ETW 异步来不及抢拍”的问题。
 */

import path from 'node:path';

const DIRECT_WRITE_TOOLS = new Set([
  'write',
  'write_file',
  'edit',
  'edit_file',
  'replace_file_content',
  'multi_replace_file_content',
  'delete_file',
  'remove_file',
  'move_file',
  'rename_file',
]);

const SHELL_TOOLS = new Set([
  'pwsh',
  'powershell',
  'bash',
  'sh',
  'shell',
  'terminal',
  'run_command',
]);

const DESTRUCTIVE_CMDS = new Set([
  'remove-item',
  'ri',
  'rm',
  'del',
  'erase',
  'rd',
  'rmdir',
  'unlink',
  'shred',
  'truncate',
  'clear-content',
  'clc',
  'set-content',
  'sc',
  'out-file',
  'move-item',
  'mi',
  'mv',
  'rename-item',
  'rni',
  'ren',
]);

const CD_CMDS = new Set(['cd', 'chdir', 'set-location', 'sl', 'push-location', 'pushd']);

// PowerShell 常见带参数值的非路径选项（遇到后跳过下一个 token，避免把参数值当成目标路径）
const VALUE_FLAGS = new Set([
  '-erroraction',
  '-ea',
  '-warningaction',
  '-wa',
  '-informationaction',
  '-infa',
  '-encoding',
  '-include',
  '-exclude',
  '-filter',
  '-depth',
  '-value',
  '-newname',
  '-width',
  '-stream',
  '-credential',
  '-s', // truncate -s 0
  '--size',
]);

const PATH_FLAGS = new Set([
  '-path',
  '-literalpath',
  '-filepath',
  '-pspath',
]);

/**
 * 按引号安全的规则把复合命令行拆分为单条语句（按 ; && || \n 及代码块 { } 拆分）
 * @param {string} cmd
 * @returns {string[]}
 */
function splitStatements(cmd) {
  const out = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      cur += ch;
      if (ch === '`' && quote === '"' && i + 1 < cmd.length) {
        cur += cmd[++i];
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '\n' || ch === '\r' || ch === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    // 拆分 PowerShell / Bash 的代码块花括号 { ... }（保留 ${var} 变量语法）
    if (ch === '{' && cmd[i - 1] !== '$') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    if (ch === '}' && !/\$\{[^}]*$/.test(cur)) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    if ((ch === '&' && cmd[i + 1] === '&') || (ch === '|' && cmd[i + 1] === '|')) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      i++;
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * 词法切分单条命令，保留带引号路径（并去除外层引号），支持 PowerShell 逗号分隔列表
 * @param {string} stmt
 * @returns {Array<{ raw: string, value: string, quoted: boolean }>}
 */
function tokenizeStatement(stmt) {
  const tokens = [];
  let i = 0;
  const n = stmt.length;

  while (i < n) {
    while (i < n && (stmt[i] === ' ' || stmt[i] === '\t' || stmt[i] === ',')) i++;
    if (i >= n) break;

    // 捕获重定向操作符 >, >>, >|, 1>, 2> 等
    if ((stmt[i] === '>' || ((stmt[i] === '1' || stmt[i] === '2') && stmt[i + 1] === '>'))) {
      let op = '';
      if (stmt[i] === '1' || stmt[i] === '2') op += stmt[i++];
      op += stmt[i++];
      if (i < n && (stmt[i] === '>' || stmt[i] === '|')) op += stmt[i++];
      tokens.push({ raw: op, value: op, quoted: false });
      continue;
    }

    let raw = '';
    let value = '';
    let quoted = false;
    while (i < n && stmt[i] !== ' ' && stmt[i] !== '\t' && stmt[i] !== ',' && stmt[i] !== '>') {
      const ch = stmt[i];
      if (ch === '"' || ch === "'") {
        quoted = true;
        const q = ch;
        raw += ch;
        i++;
        while (i < n && stmt[i] !== q) {
          if (stmt[i] === '`' && q === '"' && i + 1 < n) {
            raw += stmt[i] + stmt[i + 1];
            value += stmt[i + 1];
            i += 2;
            continue;
          }
          raw += stmt[i];
          value += stmt[i];
          i++;
        }
        if (i < n && stmt[i] === q) {
          raw += stmt[i];
          i++;
        }
      } else {
        raw += ch;
        value += ch;
        i++;
      }
    }
    if (raw) {
      tokens.push({ raw, value, quoted });
    }
  }
  return tokens;
}

function isDriveRootOrDangerous(p) {
  const cleaned = p.replace(/\//g, '\\').replace(/\\+$/, '');
  if (!cleaned) return true;
  if (/^[a-zA-Z]:$/.test(cleaned)) return true; // C:\ or D:\
  if (cleaned === '\\' || cleaned === '.') return true;
  return false;
}

function normalizeCandidatePath(rawToken, cwd) {
  if (!rawToken) return null;
  let s = rawToken.trim();
  if (!s) return null;

  // 跳过明显非路径的占位符、变量、设备名与 URL
  if (/^(nul|null|\/dev\/null|\$null|true|false)$/i.test(s)) return null;
  if (/^https?:\/\//i.test(s)) return null;
  if (/^\$[{(]?[a-zA-Z_]/.test(s)) return null; // 未展开的 shell 变量（如 $target）
  if (s.includes('$(') || s.includes('`')) return null;

  // 去除末尾误带的分号或括号
  s = s.replace(/[;)]+$/, '');
  if (!s) return null;

  // 若带通配符（如 tools\*.json），回退到其父目录以便递归预拍
  let hasGlob = /[*?]/.test(s);
  if (hasGlob) {
    const dirPart = path.win32.dirname(s.replace(/\//g, '\\'));
    if (!dirPart || dirPart === '.' || /[*?]/.test(dirPart)) {
      s = cwd || '';
    } else {
      s = dirPart;
    }
    if (!s) return null;
  }

  // 解析相对路径
  const isWinAbs = /^[a-zA-Z]:[\\/]/.test(s) || s.startsWith('\\\\');
  const isPosixAbs = s.startsWith('/');
  let resolved;
  if (isWinAbs) {
    resolved = path.win32.normalize(s.replace(/\//g, '\\'));
  } else if (isPosixAbs) {
    resolved = s;
  } else if (cwd) {
    resolved = path.win32.resolve(cwd, s);
  } else {
    return null;
  }

  if (isDriveRootOrDangerous(resolved)) return null;
  return resolved;
}

/**
 * 展开 token 中的简单变量引用（支持 $var、${var} 及双引号内插值 "$dir\file.txt"）
 * @param {string} raw
 * @param {Map<string, string[]>} vars
 * @returns {string[]}
 */
function expandVariables(raw, vars) {
  if (!raw || !vars || vars.size === 0) return [raw];
  const exactMatch = raw.match(/^\$\{?([a-zA-Z_][a-zA-Z0-9_]*)\}?$/);
  if (exactMatch) {
    const hit = vars.get(exactMatch[1].toLowerCase());
    if (hit && hit.length > 0) return hit;
    return [raw];
  }
  if (!raw.includes('$')) return [raw];
  let expanded = raw.replace(/\$\{([a-zA-Z_][a-zA-Z0-9_]*)\}|\$([a-zA-Z_][a-zA-Z0-9_]*)/g, (m, g1, g2) => {
    const key = (g1 || g2 || '').toLowerCase();
    const hit = vars.get(key);
    return hit && hit.length === 1 ? hit[0] : m;
  });
  return [expanded];
}

/**
 * 解析简单 PowerShell/Bash 变量赋值右值，支持字面量、路径数组、GetFullPath/Resolve-Path/Join-Path 包装
 * @param {string} rhs
 * @param {Map<string, string[]>} vars
 * @param {string} curCwd
 * @returns {string[]}
 */
function evalAssignmentRhs(rhs, vars, curCwd) {
  const s = rhs.trim();
  if (!s) return [];

  // Join-Path a b
  const joinMatch = s.match(/^Join-Path\s+(?:-Path\s+)?(.+?)\s+(?:-ChildPath\s+)?(.+)$/i);
  if (joinMatch) {
    const leftToks = tokenizeStatement(joinMatch[1]);
    const rightToks = tokenizeStatement(joinMatch[2]);
    if (leftToks.length > 0 && rightToks.length > 0) {
      const leftVals = expandVariables(leftToks[0].value, vars);
      const rightVals = expandVariables(rightToks[0].value, vars);
      if (leftVals.length === 1 && rightVals.length === 1) {
        return [path.win32.join(leftVals[0], rightVals[0])];
      }
    }
  }

  // [System.IO.Path]::GetFullPath($p) / Resolve-Path $p / (Get-Item $p).FullName
  const unwrapCall = s.match(/(?:GetFullPath|Resolve-Path|Convert-Path|Get-Item)\s*(?:\(|-LiteralPath\s+|-Path\s+|\s)\s*([^)]+)\)?/i);
  if (unwrapCall) {
    const innerToks = tokenizeStatement(unwrapCall[1]);
    const out = [];
    for (const t of innerToks) {
      if (!t.quoted && t.value.startsWith('-')) continue;
      for (const v of expandVariables(t.value, vars)) {
        const norm = normalizeCandidatePath(v, curCwd);
        out.push(norm || v);
      }
    }
    if (out.length > 0) return out;
  }

  // @('a.txt', 'b.txt') 或单/双引号字面量或变量别名
  const cleaned = s.replace(/^@\s*\(/, '').replace(/\)$/, '');
  const toks = tokenizeStatement(cleaned);
  if (toks.length === 0) return [];
  const out = [];
  for (const t of toks) {
    for (const v of expandVariables(t.value, vars)) {
      if (v && !/^\$[{(]?[a-zA-Z_]/.test(v)) out.push(v);
    }
  }
  return out;
}

/**
 * 从 PowerShell / Bash 命令行中提取将被删除或覆写的目标路径列表
 * @param {string} command
 * @param {string} [initialCwd]
 * @returns {string[]}
 */
export function extractPathsFromShellCommand(command, initialCwd = '') {
  if (typeof command !== 'string' || !command.trim()) return [];

  const results = [];
  const seen = new Set();
  const vars = new Map();
  let sawDestructiveOp = false;

  const pushPath = (raw, cwd) => {
    for (const candidate of expandVariables(raw, vars)) {
      const norm = normalizeCandidatePath(candidate, cwd);
      if (!norm) continue;
      const key = norm.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        results.push(norm);
      }
    }
  };

  let curCwd = initialCwd || '';
  const statements = splitStatements(command);

  for (const stmt of statements) {
    // 0. 追踪简单变量赋值（PowerShell `$p = '...'` / `$resolved = [IO.Path]::GetFullPath($p)` 及 Bash `p='...'`）
    const psAssign = stmt.match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
    if (psAssign) {
      const vals = evalAssignmentRhs(psAssign[2], vars, curCwd);
      if (vals.length > 0) vars.set(psAssign[1].toLowerCase(), vals);
      continue;
    }
    const shAssign = stmt.match(/^(?:export\s+)?([a-zA-Z_][a-zA-Z0-9_]*)=(.+)$/);
    if (shAssign) {
      const vals = evalAssignmentRhs(shAssign[2], vars, curCwd);
      if (vals.length > 0) vars.set(shAssign[1].toLowerCase(), vals);
      continue;
    }

    // 1. 提取 .NET [System.IO.File]::Delete('...') / [IO.Directory]::Delete($p, $true)
    const dotnetRe = /\[(?:System\.)?IO\.(?:File|Directory)\]::(?:Delete|WriteAllText|WriteAllBytes|Move)\s*\(\s*(?:(['"])([^'"]+)\1|(\$\{?[a-zA-Z_][a-zA-Z0-9_]*\}?))/gi;
    let m;
    while ((m = dotnetRe.exec(stmt)) !== null) {
      sawDestructiveOp = true;
      pushPath(m[2] || m[3], curCwd);
    }

    const tokens = tokenizeStatement(stmt);
    if (tokens.length === 0) continue;

    // 2. 提取重定向覆写目标（> file, >> file, >| file, 1> file）
    for (let i = 0; i < tokens.length - 1; i++) {
      if (!tokens[i].quoted && /^(?:1)?>(?:>|\|)?$/.test(tokens[i].value)) {
        sawDestructiveOp = true;
        pushPath(tokens[i + 1].value, curCwd);
      }
    }

    // 跳过前置命令修饰符（如 & / call / sudo / else / then / do）
    let cmdIdx = 0;
    while (
      cmdIdx < tokens.length &&
      /^(?:&|sudo|then|do|else|try|finally)$/i.test(tokens[cmdIdx].value)
    ) {
      cmdIdx++;
    }
    if (cmdIdx >= tokens.length) continue;

    const cmdName = tokens[cmdIdx].value.toLowerCase().replace(/\.exe$/, '');

    // 3. 追踪语句间的 cd / Set-Location，确保后续相对路径解析准确
    if (CD_CMDS.has(cmdName)) {
      for (let i = cmdIdx + 1; i < tokens.length; i++) {
        const t = tokens[i];
        if (!t.quoted && (t.value.startsWith('-') || /^\/[a-zA-Z]$/.test(t.value))) {
          if (PATH_FLAGS.has(t.value.toLowerCase()) && i + 1 < tokens.length) {
            const expanded = expandVariables(tokens[++i].value, vars)[0];
            const nextDir = normalizeCandidatePath(expanded, curCwd);
            if (nextDir) curCwd = nextDir;
            break;
          }
          continue;
        }
        const expanded = expandVariables(t.value, vars)[0];
        const nextDir = normalizeCandidatePath(expanded, curCwd);
        if (nextDir) curCwd = nextDir;
        break;
      }
      continue;
    }

    // 4. 识别 git reset / checkout / restore / clean 破坏性工作区操作
    if (cmdName === 'git' && cmdIdx + 1 < tokens.length) {
      const sub = tokens[cmdIdx + 1].value.toLowerCase();
      if (sub === 'clean' || sub === 'reset') {
        sawDestructiveOp = true;
        if (curCwd) pushPath(curCwd, '');
      } else if (sub === 'checkout' || sub === 'restore') {
        sawDestructiveOp = true;
        let afterSep = false;
        for (let i = cmdIdx + 2; i < tokens.length; i++) {
          const tok = tokens[i];
          if (!tok.quoted && tok.value === '--') {
            afterSep = true;
            continue;
          }
          if (!afterSep && !tok.quoted && tok.value.startsWith('-')) continue;
          if (afterSep || sub === 'restore') {
            pushPath(tok.value, curCwd);
          }
        }
      }
      continue;
    }

    // 5. 识别删除 / 移动 / 覆写命令
    if (!DESTRUCTIVE_CMDS.has(cmdName)) continue;
    sawDestructiveOp = true;

    let stopFlags = false;
    for (let i = cmdIdx + 1; i < tokens.length; i++) {
      const tok = tokens[i];
      const low = tok.value.toLowerCase();

      // 遇到重定向符或管道符后结束当前命令参数解析
      if (!tok.quoted && (/^[12]?>/.test(tok.value) || tok.value === '|')) {
        break;
      }

      if (!stopFlags && !tok.quoted) {
        if (tok.value === '--') {
          stopFlags = true;
          continue;
        }
        if (PATH_FLAGS.has(low)) {
          if (i + 1 < tokens.length) {
            pushPath(tokens[++i].value, curCwd);
          }
          continue;
        }
        // 支持 -LiteralPath:"D:\a\b" 这种冒号内联写法
        const colonIdx = low.indexOf(':');
        if (colonIdx > 0 && PATH_FLAGS.has(low.slice(0, colonIdx))) {
          pushPath(tok.value.slice(colonIdx + 1).replace(/^['"]|['"]$/g, ''), curCwd);
          continue;
        }
        if (VALUE_FLAGS.has(low)) {
          i++; // 跳过选项的值
          continue;
        }
        // 跳过其余开关标志（如 -Force, -Recurse, -rf, /f, /s, /q）
        if (tok.value.startsWith('-') || /^\/[a-zA-Z]{1,2}$/.test(tok.value)) {
          continue;
        }
      }

      pushPath(tok.value, curCwd);
    }
  }

  // 6. 兜底：若脚本包含明确删除/覆写动作但使用了 foreach/复杂表达式导致常规解析为空，
  //    则从脚本内引号包裹的绝对路径字面量中提取预拍目标（只读拍快照完全无副作用）
  if (sawDestructiveOp && results.length === 0) {
    const absQuotedRe = /(['"])([a-zA-Z]:[\\/][^'"]+|\/[^'"\s][^'"]*)\1/g;
    let qm;
    while ((qm = absQuotedRe.exec(command)) !== null) {
      pushPath(qm[2], curCwd);
    }
  }

  return results;
}

/**
 * 解析当前工具调用的工作目录（与 dsh-tool-pwsh / dsh-tool-bash 保持完全一致）
 * @param {any} exec
 * @returns {string}
 */
export function resolveExecutionCwd(exec) {
  const args = exec?.arguments && typeof exec.arguments === 'object' ? exec.arguments : {};
  const headerCwd =
    exec?.agent?.session?.header?.cwd ||
    exec?.agent?.session?.cwd ||
    '';
  const modelWorkdir = args.workdir ?? args.cwd;
  if (typeof modelWorkdir === 'string' && modelWorkdir.trim()) {
    if (headerCwd && !path.win32.isAbsolute(modelWorkdir) && !path.posix.isAbsolute(modelWorkdir)) {
      return path.win32.resolve(headerCwd, modelWorkdir);
    }
    return modelWorkdir;
  }
  return headerCwd || '';
}

/**
 * 从一次 DSH `tools/execute` 调用中提取需要同步预拍的磁盘目标路径
 * @param {any} exec
 * @returns {string[]}
 */
export function extractPreCaptureTargets(exec) {
  const toolName = String(exec?.name || '').toLowerCase();
  const args = exec?.arguments && typeof exec.arguments === 'object' ? exec.arguments : {};
  const cwd = resolveExecutionCwd(exec);

  if (toolName === 'str_replace_editor') {
    if (String(args.command || '').toLowerCase() === 'view') return [];
    const p = normalizeCandidatePath(String(args.path || ''), cwd);
    return p ? [p] : [];
  }

  if (DIRECT_WRITE_TOOLS.has(toolName)) {
    const raw = args.file_path ?? args.path ?? args.TargetFile ?? args.source ?? args.from ?? '';
    const p = normalizeCandidatePath(String(raw), cwd);
    return p ? [p] : [];
  }

  if (SHELL_TOOLS.has(toolName)) {
    const cmd = args.command ?? args.CommandLine ?? '';
    return extractPathsFromShellCommand(String(cmd), cwd);
  }

  return [];
}

/**
 * 创建 DeepSeek Harness `tools/execute` 同步预拍中间件
 * @param {import('./pipe-client.js').FssentryPipeClient} client
 * @param {object} [options]
 * @param {number} [options.timeoutMs=1500]
 * @param {number} [options.maxFiles=200]
 * @param {number} [options.maxFileBytes=52428800]
 * @param {number} [options.maxTargets=16]
 * @param {{ debug?: (...a: any[]) => void, info?: (...a: any[]) => void }} [options.logger]
 */
export function createPreCaptureMiddleware(client, options = {}) {
  const timeoutMs = options.timeoutMs ?? 1500;
  const maxFiles = options.maxFiles ?? 200;
  const maxFileBytes = options.maxFileBytes ?? 50 * 1024 * 1024;
  const maxTargets = options.maxTargets ?? 16;
  const logger = options.logger;

  return async function fssentryPreCaptureMiddleware(exec, next) {
    try {
      const targets = extractPreCaptureTargets(exec).slice(0, maxTargets);
      if (targets.length > 0 && typeof client?.captureSnapshot === 'function') {
        const work = Promise.all(
          targets.map((targetPath) =>
            client
              .captureSnapshot(targetPath, {
                recursive: true,
                maxFiles,
                maxFileBytes,
              })
              .catch(() => null),
          ),
        );
        const timer = new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs));
        const settled = await Promise.race([work, timer]);
        if (Array.isArray(settled)) {
          const totalCaptured = settled.reduce((acc, r) => acc + (r?.captured_count || 0), 0);
          if (totalCaptured > 0) {
            logger?.info?.(
              `[pre-capture] 工具 ${exec?.name} 执行前已同步备份 ${totalCaptured} 个文件快照`,
            );
          }
        }
      }
    } catch (err) {
      logger?.debug?.(`[pre-capture] 预拍跳过: ${err?.message || err}`);
    }
    return next();
  };
}
