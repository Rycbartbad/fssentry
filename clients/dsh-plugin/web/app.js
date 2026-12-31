/**
 * @file app.js
 * @description fssentry 零依赖单页可视化前端控制台（兼容独立 127.0.0.1 服务与 DSH /plugins/fssentry 挂载）
 */

const API_BASE = window.location.pathname.replace(/\/(?:index\.html)?$/, '');
const URL_PARAMS = new URLSearchParams(window.location.search);

const THEME_CYCLE = ['system', 'light', 'dark'];
const THEME_LABELS = {
  system: '外观：跟随系统',
  light: '外观：浅色',
  dark: '外观：深色',
};

function applyTheme(mode) {
  const valid = THEME_CYCLE.includes(mode) ? mode : 'system';
  document.documentElement.setAttribute('data-theme', valid);
  const label = document.getElementById('theme-label');
  if (label) label.textContent = THEME_LABELS[valid];
  try {
    localStorage.setItem('fssentry.theme', valid);
  } catch {
    // ignore storage errors in restricted iframes
  }
}

function initAppearanceAndEmbed() {
  // 嵌入式右侧停靠栏模式（由 dsh-slot.js 传入 ?embed=1&theme=light|dark）
  if (URL_PARAMS.get('embed') === '1') {
    document.getElementById('dsh-frame')?.classList.add('embedded');
  }
  const paramTheme = URL_PARAMS.get('theme');
  if (paramTheme === 'light' || paramTheme === 'dark' || paramTheme === 'system') {
    applyTheme(paramTheme);
  } else {
    try {
      applyTheme(localStorage.getItem('fssentry.theme') || 'system');
    } catch {
      applyTheme('system');
    }
  }

  // 监听来自 DSH 桌面端宿主窗口的实时主题与 --dsw-alias-* CSS 变量同步消息
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'dsh:theme-sync') {
      if (data.theme === 'light' || data.theme === 'dark' || data.theme === 'system') {
        applyTheme(data.theme);
      }
      if (data.tokens && typeof data.tokens === 'object') {
        for (const [key, val] of Object.entries(data.tokens)) {
          if (key.startsWith('--dsw-') && typeof val === 'string' && val.trim()) {
            document.documentElement.style.setProperty(key, val);
          }
        }
      }
    }
  });
}

const state = {
  status: null,
  files: [],
  fileFilter: '',
  selectedFile: null,
  selectedBranch: '',
  versions: [],
  branches: [],
  selectedVersion: null,
  viewMode: 'diff', // 'diff' | 'show'
  diffFrom: null,
  diffTo: 'working',
  noiseCandidates: [],
  noiseFilter: 'all',
  events: [],
  showIoEvents: false,
  pauseEvents: false,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(ts) {
  const n = Number(ts || 0);
  if (!n) return '—';
  // Windows FILETIME (100ns since 1601-01-01) -> Unix ms
  let ms = n;
  if (n > 1e16) {
    ms = Math.floor(n / 10000 - 11644473600000);
  }
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('zh-CN', { hour12: false });
}

function formatClock(ts) {
  const n = Number(ts || Date.now());
  const ms = n > 1e16 ? Math.floor(n / 10000 - 11644473600000) : n;
  const d = new Date(ms);
  return Number.isNaN(d.getTime())
    ? '--:--:--'
    : d.toLocaleTimeString('zh-CN', { hour12: false });
}

function splitPath(fullPath) {
  const idx = Math.max(fullPath.lastIndexOf('\\'), fullPath.lastIndexOf('/'));
  if (idx < 0) return { name: fullPath, dir: '' };
  return { name: fullPath.slice(idx + 1), dir: fullPath.slice(0, idx) };
}

function toast(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  $('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

async function apiGet(endpoint) {
  const res = await fetch(`${API_BASE}${endpoint}`, { cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function apiPost(endpoint, body = {}) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ── 状态与数据刷新 ─────────────────────────────────────────────

async function refreshStatus() {
  const pill = $('daemon-status-pill');
  const txt = $('daemon-status-text');
  try {
    const st = await apiGet('/api/status');
    state.status = st;
    pill.className = 'status-card online';
    txt.textContent = '已连接 fssentryd';
    $('meta-repo').textContent = st.repo_path || '—';
    $('meta-policy').textContent = `上限 ${st.max_versions} 版 · 压缩保留 ${st.rebase_keep} 版`;
    $('pid-count').textContent = String((st.monitored_pids || []).length);
    renderPidModalList();
  } catch (err) {
    state.status = null;
    pill.className = 'status-card offline';
    txt.textContent = '未连接 fssentryd';
    $('meta-repo').textContent = err.message;
  }
}

async function refreshFiles() {
  try {
    const res = await apiGet('/api/files');
    state.files = (res.files || []).sort((a, b) => a.path.localeCompare(b.path));
    $('badge-files').textContent = String(state.files.length);
    renderFiles();
  } catch (err) {
    $('file-list').innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

async function refreshNoise() {
  try {
    const res = await apiGet('/api/noise');
    state.noiseCandidates = res.candidates || [];
    const suggestCount = state.noiseCandidates.filter((c) => c.decision === 'suggest').length;
    $('badge-noise').textContent = String(suggestCount || state.noiseCandidates.length);
    renderNoise();
  } catch (err) {
    $('noise-list').innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

async function selectFile(filePath, branch = '') {
  state.selectedFile = filePath;
  state.selectedBranch = branch;
  $('selected-file-path').textContent = branch ? `${filePath}  [分支: ${branch}]` : filePath;
  $('btn-delete-file').disabled = false;
  renderFiles();

  try {
    const q = new URLSearchParams({ path: filePath });
    if (branch) q.set('branch', branch);
    const res = await apiGet(`/api/versions?${q.toString()}`);
    state.versions = res.versions || [];
    if (!branch) {
      state.branches = res.branches || [];
    }
    renderBranches();
    renderVersions();

    if (state.versions.length > 0) {
      const latest = state.versions[state.versions.length - 1].version;
      const prev = state.versions.length >= 2 ? state.versions[state.versions.length - 2].version : latest;
      state.selectedVersion = latest;
      state.diffFrom = prev;
      state.diffTo = 'working';
      populateDiffSelectors();
      await renderViewer();
    } else {
      state.selectedVersion = null;
      $('btn-restore-ver').disabled = true;
      $('viewer-body').innerHTML = '<div class="empty-state">该路径暂无版本快照</div>';
    }
  } catch (err) {
    toast(`读取版本失败: ${err.message}`, 'err');
  }
}

// ── 渲染逻辑 ──────────────────────────────────────────────────

function renderFiles() {
  const container = $('file-list');
  const kw = state.fileFilter.trim().toLowerCase();
  const list = kw
    ? state.files.filter((f) => f.path.toLowerCase().includes(kw))
    : state.files;

  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state">暂无匹配的快照文件</div>';
    return;
  }

  container.innerHTML = list
    .map((f) => {
      const { name, dir } = splitPath(f.path);
      const active = f.path === state.selectedFile ? 'active' : '';
      return `
        <div class="file-item ${active}" data-path="${escapeHtml(f.path)}">
          <div class="file-item-top">
            <span class="file-name" title="${escapeHtml(f.path)}">${escapeHtml(name)}</span>
            <span class="ver-pill">${f.version_count}v</span>
          </div>
          <div class="file-dir" title="${escapeHtml(dir)}">${escapeHtml(dir)}</div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.file-item').forEach((el) => {
    el.addEventListener('click', () => selectFile(el.dataset.path, ''));
  });
}

function renderBranches() {
  const box = $('branches-box');
  const list = $('branch-list');
  if (!state.branches || state.branches.length === 0) {
    box.hidden = true;
    return;
  }
  box.hidden = false;

  const mainlineActive = state.selectedBranch === '' ? 'active' : '';
  let html = `
    <div class="branch-chip ${mainlineActive}">
      <span class="branch-name" data-branch="">main (主线)</span>
    </div>
  `;

  html += state.branches
    .map((b) => {
      const active = state.selectedBranch === b ? 'active' : '';
      return `
        <div class="branch-chip ${active}">
          <span class="branch-name" data-branch="${escapeHtml(b)}" title="${escapeHtml(b)}">${escapeHtml(b)}</span>
          <span class="branch-actions">
            <button class="btn btn-sm btn-soft" data-act="switch" data-branch="${escapeHtml(b)}">切换</button>
            <button class="btn btn-sm btn-danger-ghost" data-act="del" data-branch="${escapeHtml(b)}">删</button>
          </span>
        </div>
      `;
    })
    .join('');

  list.innerHTML = html;

  list.querySelectorAll('.branch-name').forEach((el) => {
    el.addEventListener('click', () => selectFile(state.selectedFile, el.dataset.branch || ''));
  });

  list.querySelectorAll('button[data-act="switch"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const br = btn.dataset.branch;
      if (!confirm(`确定将分支 "${br}" 切换为主线？主线后续版本将自动备份。`)) return;
      try {
        await apiPost('/api/branch/switch', { path: state.selectedFile, branch: br });
        toast(`已切换至分支 ${br}`, 'ok');
        await selectFile(state.selectedFile, '');
        await refreshFiles();
      } catch (err) {
        toast(`切换分支失败: ${err.message}`, 'err');
      }
    });
  });

  list.querySelectorAll('button[data-act="del"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const br = btn.dataset.branch;
      if (!confirm(`确定删除分支 "${br}"？此操作不可撤销。`)) return;
      try {
        await apiPost('/api/branch/delete', { path: state.selectedFile, branch: br });
        toast(`已删除分支 ${br}`, 'ok');
        await selectFile(state.selectedFile, '');
      } catch (err) {
        toast(`删除分支失败: ${err.message}`, 'err');
      }
    });
  });
}

function renderVersions() {
  const container = $('version-list');
  if (state.versions.length === 0) {
    container.innerHTML = '<div class="empty-state">无版本记录</div>';
    return;
  }

  const desc = [...state.versions].reverse();
  container.innerHTML = desc
    .map((v) => {
      const active = v.version === state.selectedVersion ? 'active' : '';
      return `
        <div class="version-item ${active}" data-ver="${v.version}">
          <div class="ver-top">
            <span>v${v.version}</span>
            <span class="ver-pill">${formatBytes(v.file_size)}</span>
          </div>
          <div class="ver-meta">${escapeHtml(formatTimestamp(v.timestamp))}</div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.version-item').forEach((el) => {
    el.addEventListener('click', async () => {
      const v = Number(el.dataset.ver);
      state.selectedVersion = v;
      state.diffFrom = v;
      $('diff-from').value = String(v);
      renderVersions();
      await renderViewer();
    });
  });
}

function populateDiffSelectors() {
  const fromSel = $('diff-from');
  const toSel = $('diff-to');
  const opts = state.versions
    .map((v) => `<option value="${v.version}">v${v.version}</option>`)
    .join('');
  fromSel.innerHTML = opts;
  toSel.innerHTML = `<option value="working">working (当前磁盘)</option>${opts}`;

  if (state.diffFrom !== null) fromSel.value = String(state.diffFrom);
  toSel.value = String(state.diffTo);
}

async function renderViewer() {
  const body = $('viewer-body');
  const statsEl = $('diff-stats');
  $('btn-restore-ver').disabled = !state.selectedFile || state.selectedVersion === null || Boolean(state.selectedBranch);

  if (!state.selectedFile || state.selectedVersion === null) {
    body.innerHTML = '<div class="empty-state">选择文件与版本查看内容</div>';
    statsEl.innerHTML = '';
    return;
  }

  $('diff-selectors').style.display = state.viewMode === 'diff' ? 'inline-flex' : 'none';
  body.innerHTML = '<div class="empty-state">加载中…</div>';

  try {
    if (state.viewMode === 'diff') {
      const q = new URLSearchParams({
        path: state.selectedFile,
        from: String(state.diffFrom ?? state.selectedVersion),
        to: String(state.diffTo ?? 'working'),
        context: '3',
      });
      if (state.selectedBranch) q.set('branch', state.selectedBranch);
      const diff = await apiGet(`/api/diff?${q.toString()}`);

      if (diff.is_binary) {
        statsEl.innerHTML = '';
        body.innerHTML = '<div class="empty-state">二进制文件，无法进行文本行级 Diff</div>';
        return;
      }

      statsEl.innerHTML = `<span class="stat-add">+${diff.added}</span><span class="stat-del">-${diff.removed}</span>`;

      if (!diff.hunks || diff.hunks.length === 0) {
        body.innerHTML = '<div class="empty-state">两个版本内容完全一致，无差异</div>';
        return;
      }

      body.innerHTML = diff.hunks
        .map((h) => {
          const rows = (h.lines || [])
            .map((l) => {
              const cls = l.op === 'add' ? 'diff-row-add' : l.op === 'remove' ? 'diff-row-remove' : '';
              const sym = l.op === 'add' ? '+' : l.op === 'remove' ? '-' : ' ';
              return `
                <tr class="${cls}">
                  <td class="ln">${l.old_line || ''}</td>
                  <td class="ln">${l.new_line || ''}</td>
                  <td class="op">${sym}</td>
                  <td>${escapeHtml(l.text)}</td>
                </tr>
              `;
            })
            .join('');
          return `
            <div class="hunk-card">
              <div class="hunk-header">@@ -${h.old_start},${h.old_count} +${h.new_start},${h.new_count} @@</div>
              <table class="diff-table"><tbody>${rows}</tbody></table>
            </div>
          `;
        })
        .join('');
    } else {
      statsEl.innerHTML = '';
      const q = new URLSearchParams({
        path: state.selectedFile,
        version: String(state.selectedVersion),
      });
      if (state.selectedBranch) q.set('branch', state.selectedBranch);
      const show = await apiGet(`/api/show?${q.toString()}`);

      if (show.is_binary) {
        body.innerHTML = `<div class="empty-state">二进制文件（${formatBytes(show.size)}）</div>`;
        return;
      }
      body.innerHTML = `<pre class="code-block">${escapeHtml(show.content ?? '')}</pre>`;
    }
  } catch (err) {
    statsEl.innerHTML = '';
    body.innerHTML = `<div class="empty-state">加载失败: ${escapeHtml(err.message)}</div>`;
  }
}

function renderNoise() {
  const container = $('noise-list');
  const items = state.noiseFilter === 'all'
    ? state.noiseCandidates
    : state.noiseCandidates.filter((c) => c.decision === state.noiseFilter);

  if (items.length === 0) {
    container.innerHTML = '<div class="empty-state">当前过滤条件下无噪声候选记录</div>';
    return;
  }

  container.innerHTML = items
    .map((c) => {
      const pillCls = c.decision === 'auto_muted' ? 'pill-auto' : c.decision === 'suggest' ? 'pill-suggest' : 'pill-normal';
      const reasonsHtml = (c.reasons || [])
        .map((r) => {
          const cls = r.delta > 0 ? 'pos' : r.delta < 0 ? 'neg' : '';
          const sign = r.delta > 0 ? `+${r.delta}` : String(r.delta);
          return `<span class="reason-tag ${cls}" title="${escapeHtml(r.detail)}">[${escapeHtml(r.dimension)}] ${escapeHtml(r.rule)} (${sign})</span>`;
        })
        .join('');

      const actionButtons = c.auto_muted
        ? `<button class="btn btn-sm btn-warn" data-act="revert" data-pat="${escapeHtml(c.pattern)}">撤销自动静音</button>`
        : `
            <button class="btn btn-sm btn-success" data-act="accept" data-id="${escapeHtml(c.id)}">采纳</button>
            <button class="btn btn-sm btn-warn" data-act="accept-purge" data-id="${escapeHtml(c.id)}">采纳并清理快照</button>
            <button class="btn btn-sm btn-soft" data-act="dismiss" data-id="${escapeHtml(c.id)}">放行</button>
          `;

      return `
        <div class="noise-card">
          <div class="noise-card-top">
            <div>
              <span class="pill ${pillCls}">${escapeHtml(c.decision)}</span>
              <span class="noise-pattern">${escapeHtml(c.pattern || c.sample_path)}</span>
            </div>
            <div class="noise-actions">${actionButtons}</div>
          </div>
          <div class="noise-meta">
            <span>总分: <strong>${c.score}</strong></span>
            <span>正维数: ${c.positive_dims}</span>
            <span>命中: ${c.hits} 次</span>
            <span>进程: ${escapeHtml(c.process || '—')}</span>
            <span>样本: <code>${escapeHtml(c.sample_path)}</code></span>
          </div>
          <div class="noise-reasons">${reasonsHtml}</div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('button[data-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      try {
        if (act === 'accept' || act === 'accept-purge') {
          await apiPost('/api/noise/accept', { id: btn.dataset.id, purge_snapshots: act === 'accept-purge' });
          toast('已写入 [auto_blacklist] 并热重载', 'ok');
        } else if (act === 'dismiss') {
          await apiPost('/api/noise/dismiss', { id: btn.dataset.id });
          toast('已加入 [noise_allowlist] 永不再提示', 'ok');
        } else if (act === 'revert') {
          await apiPost('/api/noise/revert', { pattern: btn.dataset.pat });
          toast(`已撤销规则 ${btn.dataset.pat}`, 'ok');
        }
        await refreshNoise();
        await refreshFiles();
      } catch (err) {
        toast(`操作失败: ${err.message}`, 'err');
      }
    });
  });
}

function renderEvents() {
  const container = $('events-list');
  const filtered = state.showIoEvents
    ? state.events
    : state.events.filter((e) => e.type !== 'io.event');

  $('badge-events').textContent = String(filtered.length);
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state">暂无事件记录</div>';
    return;
  }

  container.innerHTML = filtered
    .slice(0, 200)
    .map((ev) => {
      const prefix = (ev.type || 'io').split('.')[0];
      const summary = ev.path
        ? `${ev.path}${ev.version !== undefined ? ` (v${ev.version})` : ''}${ev.process ? ` · ${ev.process}` : ''}`
        : ev.pattern
          ? `${ev.pattern} (score=${ev.score ?? '-'})`
          : JSON.stringify(ev);
      const clickable = ev.path && ev.type === 'snapshot.created' ? 'clickable' : '';
      return `
        <div class="event-row ${clickable}" data-path="${escapeHtml(ev.path || '')}">
          <span class="event-time">${formatClock(ev.timestamp || ev._receivedAt)}</span>
          <span class="event-type ${escapeHtml(prefix)}">${escapeHtml(ev.type)}</span>
          <span title="${escapeHtml(summary)}">${escapeHtml(summary)}</span>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('.event-row.clickable').forEach((row) => {
    row.addEventListener('click', () => {
      switchTab('snapshots');
      void selectFile(row.dataset.path, '');
    });
  });
}

function renderPidModalList() {
  const container = $('modal-pid-list');
  const pids = state.status?.monitored_pids || [];
  if (pids.length === 0) {
    container.innerHTML = '<div class="muted">当前无受监控 PID</div>';
    return;
  }
  container.innerHTML = pids
    .map(
      (pid) => `
      <span class="pid-chip">
        <span>${pid}</span>
        <button class="icon-btn" data-rm-pid="${pid}" title="移出监控">✕</button>
      </span>
    `,
    )
    .join('');

  container.querySelectorAll('button[data-rm-pid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiPost('/api/process/remove', { pid: Number(btn.dataset.rmPid) });
        toast(`已移出监控 PID=${btn.dataset.rmPid}`, 'ok');
        await refreshStatus();
      } catch (err) {
        toast(`移出失败: ${err.message}`, 'err');
      }
    });
  });
}

// ── SSE 实时事件接入 ───────────────────────────────────────────

function connectSse() {
  const sseEl = $('sse-state');
  const es = new EventSource(`${API_BASE}/api/events`);

  es.onopen = () => {
    sseEl.textContent = '实时订阅中';
    sseEl.className = 'sse-pill ok';
  };

  es.onerror = () => {
    sseEl.textContent = '重连中…';
    sseEl.className = 'sse-pill err';
  };

  es.onmessage = (msg) => {
    try {
      const ev = JSON.parse(msg.data);
      if (ev.type === 'sse.connected') return;
      ev._receivedAt = Date.now();
      if (!state.pauseEvents) {
        state.events.unshift(ev);
        if (state.events.length > 300) state.events.length = 300;
        renderEvents();
      }

      // 根据推送事件自动局部刷新界面
      if (ev.type === 'snapshot.created' || ev.type === 'branch.changed') {
        void refreshFiles();
        if (state.selectedFile && ev.path && ev.path.toLowerCase() === state.selectedFile.toLowerCase()) {
          void selectFile(state.selectedFile, state.selectedBranch);
        }
      } else if (ev.type === 'noise.suggested' || ev.type === 'noise.auto_muted') {
        void refreshNoise();
      } else if (ev.type === 'process.changed') {
        void refreshStatus();
      }
    } catch {
      // ignore malformed frame
    }
  };
}

// ── 事件绑定与初始化 ──────────────────────────────────────────

function switchTab(tabName) {
  document.querySelectorAll('[data-tab]').forEach((t) => {
    const active = t.dataset.tab === tabName;
    t.classList.toggle('active', active);
    if (t.getAttribute('role') === 'tab') {
      t.setAttribute('aria-selected', String(active));
    }
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${tabName}`);
  });
}

function bindUi() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('btn-collapse-sidebar')?.addEventListener('click', () => {
    $('dsh-sidebar')?.classList.toggle('collapsed');
  });

  $('btn-theme')?.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'system';
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(cur) + 1) % THEME_CYCLE.length];
    applyTheme(next);
  });

  $('file-search').addEventListener('input', (e) => {
    state.fileFilter = e.target.value;
    renderFiles();
  });

  $('btn-mode-diff').addEventListener('click', () => {
    state.viewMode = 'diff';
    $('btn-mode-diff').classList.add('active');
    $('btn-mode-show').classList.remove('active');
    void renderViewer();
  });

  $('btn-mode-show').addEventListener('click', () => {
    state.viewMode = 'show';
    $('btn-mode-show').classList.add('active');
    $('btn-mode-diff').classList.remove('active');
    void renderViewer();
  });

  $('diff-from').addEventListener('change', (e) => {
    state.diffFrom = Number(e.target.value);
    void renderViewer();
  });

  $('diff-to').addEventListener('change', (e) => {
    state.diffTo = e.target.value === 'working' ? 'working' : Number(e.target.value);
    void renderViewer();
  });

  $('btn-restore-ver').addEventListener('click', async () => {
    if (!state.selectedFile || state.selectedVersion === null) return;
    if (!confirm(`确定将 "${state.selectedFile}" 恢复到 v${state.selectedVersion}？\n被覆盖的后续版本会自动保存为新分支。`)) {
      return;
    }
    try {
      const res = await apiPost('/api/restore', {
        path: state.selectedFile,
        version: state.selectedVersion,
      });
      toast(
        res.created_branch
          ? `已恢复到 v${res.version}，原后续版本已备份至分支 ${res.created_branch}`
          : `已恢复到 v${res.version}`,
        'ok',
      );
      await selectFile(state.selectedFile, '');
      await refreshFiles();
    } catch (err) {
      toast(`恢复失败: ${err.message}`, 'err');
    }
  });

  $('btn-delete-file').addEventListener('click', async () => {
    if (!state.selectedFile) return;
    if (!confirm(`确定删除 "${state.selectedFile}" 的全部历史快照记录？（不影响磁盘工作文件）`)) {
      return;
    }
    try {
      await apiPost('/api/file/delete', { path: state.selectedFile });
      toast('已删除该文件的全部快照', 'ok');
      state.selectedFile = null;
      state.versions = [];
      state.branches = [];
      $('selected-file-path').textContent = '请选择左侧文件';
      $('btn-delete-file').disabled = true;
      $('btn-restore-ver').disabled = true;
      renderVersions();
      renderBranches();
      $('viewer-body').innerHTML = '<div class="empty-state">已删除快照</div>';
      await refreshFiles();
    } catch (err) {
      toast(`删除失败: ${err.message}`, 'err');
    }
  });

  $('btn-refresh').addEventListener('click', async () => {
    await Promise.all([refreshStatus(), refreshFiles(), refreshNoise()]);
    if (state.selectedFile) await selectFile(state.selectedFile, state.selectedBranch);
    toast('已刷新', 'ok');
  });

  $('btn-reload').addEventListener('click', async () => {
    try {
      const res = await apiPost('/api/config/reload', {});
      toast(`配置已重载（进程白名单 ${res.process_count} 项）`, 'ok');
      await refreshStatus();
    } catch (err) {
      toast(`重载失败: ${err.message}`, 'err');
    }
  });

  $('noise-filter').addEventListener('change', (e) => {
    state.noiseFilter = e.target.value;
    renderNoise();
  });
  $('btn-noise-refresh').addEventListener('click', () => void refreshNoise());

  $('ev-show-io').addEventListener('change', (e) => {
    state.showIoEvents = e.target.checked;
    renderEvents();
  });
  $('ev-pause').addEventListener('change', (e) => {
    state.pauseEvents = e.target.checked;
  });
  $('btn-events-clear').addEventListener('click', () => {
    state.events = [];
    renderEvents();
  });

  // PID Modal
  $('btn-pids').addEventListener('click', () => {
    $('modal-pids').hidden = false;
    void refreshStatus();
  });
  $('modal-pids-close').addEventListener('click', () => {
    $('modal-pids').hidden = true;
  });
  $('modal-pids').addEventListener('click', (e) => {
    if (e.target === $('modal-pids')) $('modal-pids').hidden = true;
  });
  $('btn-pid-add').addEventListener('click', async () => {
    const pid = Number.parseInt($('input-pid').value, 10);
    const label = $('input-pid-label').value.trim() || 'dsh';
    if (!Number.isInteger(pid) || pid <= 0) {
      toast('请输入有效的正整数 PID', 'err');
      return;
    }
    try {
      await apiPost('/api/process/add', { pid, label, include_children: true });
      $('input-pid').value = '';
      toast(`已将 PID=${pid} 及子进程树纳入监控`, 'ok');
      await refreshStatus();
    } catch (err) {
      toast(`添加失败: ${err.message}`, 'err');
    }
  });
}

async function boot() {
  initAppearanceAndEmbed();
  bindUi();
  connectSse();
  await Promise.all([refreshStatus(), refreshFiles(), refreshNoise()]);
  setInterval(() => void refreshStatus(), 15000);
}

void boot();
