'use strict';

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readAccount, watchAccount } = require('./account');
const { fetchUsage, UnsupportedError, NoQuotaError } = require('./claude');
const { formatWindow, estimateRunOut } = require('./usage');

const TICK_MS = 30000;
const EXPIRED_RETRY_MS = 60000;
const WARN_AT = 70;
const ALERT_AT = 90;
// Signing in writes several files; wait until they all belong to the same account.
const SETTLE_MS = 2000;

function config() {
  return vscode.workspace.getConfiguration('orcQuota');
}

function findClaude() {
  const custom = config().get('claudePath');
  if (custom) return custom;
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const official = vscode.extensions.getExtension('anthropic.claude-code');
  const candidates = [
    official && path.join(official.extensionPath, 'resources', 'native-binary', exe),
    path.join(os.homedir(), '.local', 'bin', exe),
  ];
  return candidates.find((file) => file && fs.existsSync(file)) || exe;
}

function formatTime(ms) {
  return new Date(ms).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatClock(ms) {
  return new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function activate(context) {
  const dir = context.globalStorageUri.fsPath;
  const cacheFile = path.join(dir, 'usage.json');
  fs.mkdirSync(dir, { recursive: true });

  const item = vscode.window.createStatusBarItem('orcQuota.quota', vscode.StatusBarAlignment.Right, 100);
  item.name = 'Kuota Claude';
  item.command = 'orcQuota.refresh';

  let account = readAccount() ?? '';
  let generation = 0;
  let settleTimer;
  let data = null;
  let error = null;
  let lastAttempt = 0;
  let running = false;
  let stopped = false;

  // The cache file is shared, so several VS Code windows do not each run claude.
  function readCache() {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (cached.account === account && cached.fetchedAt > (data?.fetchedAt ?? 0)) {
        data = cached;
        error = null;
      }
    } catch {
      // No cache yet, or another window is writing it.
    }
  }

  function isExpired(now) {
    return [data?.session, data?.weekly].some((w) => w?.resetsAt && w.resetsAt <= now);
  }

  function isAutomatic() {
    return config().get('refreshMinutes') > 0;
  }

  function render() {
    const now = Date.now();
    const display = config().get('display');
    const mode = config().get('percentage');
    // After a reset the old percentage no longer applies.
    const current = (w) => (w?.resetsAt && w.resetsAt <= now ? null : w);
    const session = current(data?.session);
    const weekly = current(data?.weekly);
    const shown = [];
    // A limit that is running low is shown even when the setting hides it.
    if (display !== 'weekly' || session?.used >= WARN_AT) shown.push(['S', session]);
    if (display !== 'session' || weekly?.used >= WARN_AT) shown.push(['W', weekly]);

    if (data) item.text = (error ? '$(warning) ' : '') + shown.map(([p, w]) => formatWindow(p, w, mode, now)).join('  ');
    else if (error) item.text = '$(warning) Kuota';
    else item.text = running ? '$(sync~spin) Kuota' : '$(dashboard) Kuota';

    const used = data ? Math.max(0, ...shown.map(([, w]) => w?.used ?? 0)) : 0;
    const level = used >= ALERT_AT ? 'error' : used >= WARN_AT ? 'warning' : null;
    item.backgroundColor = level ? new vscode.ThemeColor(`statusBarItem.${level}Background`) : undefined;

    const lines = [];
    for (const [name, w] of [['Sesi', session], ['Minggu', weekly]]) {
      if (w) lines.push(`${name}: ${w.used}% terpakai${w.resetsAt ? `, reset ${formatTime(w.resetsAt)}` : ''}`);
    }
    const runOut = data && estimateRunOut(session, data.fetchedAt);
    if (runOut > now) lines.push(`Dengan laju ini, habis sekitar ${formatClock(runOut)}`);
    if (error) lines.push(data ? `Data terakhir ${formatTime(data.fetchedAt)}. ${error}` : error);
    if (!lines.length) lines.push(running ? 'Memuat kuota Claude' : 'Klik untuk memuat kuota Claude');
    item.tooltip = lines.join('\n');
    // Screen readers would otherwise spell out the block characters of the bar.
    item.accessibilityInformation = { label: `Kuota Claude. ${lines.join('. ')}`, role: 'button' };
  }

  async function refresh() {
    if (running) return;
    running = true;
    lastAttempt = Date.now();
    const started = generation;
    try {
      const usage = await fetchUsage(findClaude(), dir);
      if (started !== generation) return;
      data = { ...usage, account, fetchedAt: Date.now() };
      error = null;
      stopped = false;
      fs.writeFileSync(cacheFile, JSON.stringify(data));
    } catch (e) {
      if (started !== generation) return;
      if (e instanceof NoQuotaError) data = null;
      error = e.message;
      stopped = e instanceof UnsupportedError;
    } finally {
      running = false;
      render();
    }
  }

  // Results of a fetch that began before the change are dropped through the generation counter.
  function refreshAfterLogin() {
    generation++;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(async function retry() {
      if (running) settleTimer = setTimeout(retry, 500);
      else if (!stopped && isAutomatic()) await refresh();
    }, SETTLE_MS);
  }

  function checkAccount() {
    const current = readAccount();
    if (current === undefined || current === account) return;
    account = current;
    data = null;
    error = null;
    render();
    refreshAfterLogin();
  }

  function tick() {
    checkAccount();
    readCache();
    render();
    const now = Date.now();
    const interval = Math.max(1, config().get('refreshMinutes')) * 60000;
    const due = now - Math.max(lastAttempt, data?.fetchedAt ?? 0) >= interval;
    const expired = isExpired(now) && now - lastAttempt >= EXPIRED_RETRY_MS;
    // Only fetch while the window is in use, so an idle editor sends nothing.
    if (!stopped && isAutomatic() && vscode.window.state.focused && (due || expired)) {
      refresh();
      render();
    }
  }

  const timer = setInterval(tick, TICK_MS);
  context.subscriptions.push(
    item,
    { dispose: () => { clearInterval(timer); clearTimeout(settleTimer); } },
    watchAccount(checkAccount, refreshAfterLogin),
    vscode.commands.registerCommand('orcQuota.refresh', () => {
      item.text = '$(sync~spin) Kuota';
      return refresh();
    }),
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) tick();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('orcQuota')) tick();
    }),
  );
  item.show();
  tick();
}

module.exports = { activate, deactivate() {} };
