'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const claude = require('../src/claude');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orc-quota-'));
process.env.CLAUDE_CONFIG_DIR = root;
const signIn = (id) => {
  fs.writeFileSync(path.join(root, '.claude.json'), JSON.stringify(id ? { oauthAccount: { accountUuid: id, organizationUuid: 'org' } } : {}));
  fs.writeFileSync(path.join(root, '.credentials.json'), id || '-');
};
const until = async (check, label) => {
  const end = Date.now() + 10000;
  while (!check()) {
    if (Date.now() > end) assert.fail(`timeout: ${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

let minutes = 5;
let fetchUsage;
// The extension keeps its first reference, so route every call to the current test.
claude.fetchUsage = () => fetchUsage();
let refreshCommand;
const item = { show() {} };
const windowState = { focused: true };
let onWindowState;
const vscode = {
  workspace: {
    getConfiguration: () => ({ get: (k) => ({ display: 'session', percentage: 'used', refreshMinutes: minutes, claudePath: 'fake' })[k] }),
    onDidChangeConfiguration: () => ({ dispose() {} }),
  },
  window: {
    state: windowState,
    createStatusBarItem: () => item,
    onDidChangeWindowState: (f) => { onWindowState = f; return { dispose() {} }; },
  },
  StatusBarAlignment: { Right: 2 },
  ThemeColor: class { constructor(id) { this.id = id; } },
  extensions: { getExtension: () => undefined },
  commands: { registerCommand: (_, f) => { refreshCommand = f; return { dispose() {} }; } },
};
const load = Module._load;
Module._load = (id, ...rest) => (id === 'vscode' ? vscode : load(id, ...rest));

test('follows account switches without showing the previous account', async (t) => {
  const pending = [];
  fetchUsage = () => new Promise((resolve, reject) => pending.push({ resolve, reject }));
  const answer = async (used) => {
    await until(() => pending.length, `fetch for ${used}`);
    pending.shift().resolve({ session: { used, resetsAt: null }, weekly: null });
  };
  const subscriptions = [];
  windowState.focused = true;
  t.after(() => {
    subscriptions.forEach((s) => s.dispose?.());
  });

  signIn('a');
  require('../src/extension').activate({ globalStorageUri: { fsPath: path.join(root, 'storage') }, subscriptions });
  await answer(80);
  await until(() => item.text.includes('80%'), 'account a');

  signIn('b');
  await until(() => !item.text.includes('80%'), 'old number removed');
  await answer(10);
  await until(() => item.text.includes('10%'), 'account b');

  // A refresh that began for b must not be shown after switching back to a.
  fs.writeFileSync(path.join(root, '.credentials.json'), 'renewed');
  await until(() => pending.length, 'refresh for b');
  signIn('a');
  await until(() => !item.text.includes('10%'), 'b removed');
  pending.shift().resolve({ session: { used: 11, resetsAt: null }, weekly: null });
  await until(() => pending.length, 'new fetch for a');
  assert.ok(!item.text.includes('11%'));
  await answer(81);
  await until(() => item.text.includes('81%'), 'account a again');

  signIn(null);
  await until(() => pending.length, 'fetch after sign-out');
  pending.shift().reject(new claude.NoQuotaError('Belum login'));
  await until(() => item.tooltip === 'Belum login', 'signed out');
  assert.strictEqual(item.text, '$(warning) Kuota');

  signIn('b');
  await answer(12);
  await until(() => item.text.includes('12%'), 'signed in again');
});

test('fetches only while focused, and only on click when refreshMinutes is 0', async (t) => {
  let calls = 0;
  fetchUsage = async () => {
    calls++;
    return { session: { used: 5, resetsAt: null }, weekly: null };
  };
  const subscriptions = [];
  t.after(() => subscriptions.forEach((s) => s.dispose?.()));
  const start = (name) => require('../src/extension').activate({ globalStorageUri: { fsPath: path.join(root, name) }, subscriptions });

  windowState.focused = false;
  start('unfocused');
  assert.strictEqual(calls, 0);
  windowState.focused = true;
  onWindowState(windowState);
  assert.strictEqual(calls, 1);

  minutes = 0;
  start('manual');
  onWindowState(windowState);
  assert.strictEqual(calls, 1);
  assert.strictEqual(item.tooltip, 'Klik untuk memuat kuota Claude');
  await refreshCommand();
  assert.strictEqual(calls, 2);
  assert.ok(item.text.includes('5%'));
});

test('shows low hidden limits, failures, run-out time and expired limits', async (t) => {
  const hour = 3600000;
  const subscriptions = [];
  t.after(() => subscriptions.forEach((s) => s.dispose?.()));
  minutes = 0;
  require('../src/extension').activate({ globalStorageUri: { fsPath: path.join(root, 'render') }, subscriptions });
  const load = async (session, weekly) => {
    fetchUsage = async () => ({ session, weekly });
    await refreshCommand();
  };
  const session = (used, left = 3) => ({ used, resetsAt: Date.now() + left * hour });

  await load(session(20), session(69, 48));
  assert.ok(!item.text.includes('W:'));
  assert.ok(!item.tooltip.includes('habis sekitar'));
  assert.strictEqual(item.backgroundColor, undefined);

  await load(session(80), session(91, 48));
  assert.match(item.text, /^S: .*80%.* {2}W: .*91%/);
  assert.match(item.tooltip, /Dengan laju ini, habis sekitar \d\d\.\d\d/);
  assert.strictEqual(item.backgroundColor.id, 'statusBarItem.errorBackground');

  fetchUsage = async () => { throw new Error('gagal'); };
  await refreshCommand();
  assert.match(item.text, /^\$\(warning\) S: .*80%/);

  await load(session(92, -0.01), session(5, 48));
  assert.strictEqual(item.text, 'S: --');
  assert.ok(!item.tooltip.includes('92%'));
  assert.strictEqual(item.backgroundColor, undefined);
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));
