'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseUsage, parseReset, formatDuration, formatWindow, estimateRunOut } = require('../src/usage');
const { parseOutput, UnsupportedError, NoQuotaError } = require('../src/claude');

const NOW = Date.parse('2026-12-25T03:35:00Z');
const TEXT = `You are currently using your subscription to power your Claude Code usage

Current session: 26% used · 3h 15m of 5h · resets Dec 25, 1:50pm (Asia/Jakarta)
Current week (all models): 5% used · day 2 of 7 · resets Dec 30, 1pm (Asia/Jakarta)

  74%  Start fresh when you switch tasks`;

test('parses session and weekly limits', () => {
  assert.deepStrictEqual(parseUsage(TEXT, NOW), {
    session: { used: 26, resetsAt: Date.parse('2026-12-25T06:50:00Z') },
    weekly: { used: 5, resetsAt: Date.parse('2026-12-30T06:00:00Z') },
  });
});

test('handles a missing reset and missing limits', () => {
  assert.deepStrictEqual(parseUsage('Current session: 0% used', NOW), {
    session: { used: 0, resetsAt: null }, weekly: null,
  });
});

test('handles year rollover, time only, midnight and DST zones', () => {
  assert.strictEqual(parseReset('Jan 2, 1pm (Asia/Jakarta)', NOW), Date.parse('2027-01-02T06:00:00Z'));
  assert.strictEqual(parseReset('1:50pm (Asia/Jakarta)', NOW), Date.parse('2026-12-25T06:50:00Z'));
  assert.strictEqual(parseReset('9am (Asia/Jakarta)', NOW), Date.parse('2026-12-26T02:00:00Z'));
  assert.strictEqual(parseReset('Dec 26, 12am (Asia/Jakarta)', NOW), Date.parse('2026-12-25T17:00:00Z'));
  assert.strictEqual(parseReset('Jul 1, 1pm (America/New_York)', Date.parse('2026-06-30T00:00:00Z')), Date.parse('2026-07-01T17:00:00Z'));
});

test('formats the status bar text', () => {
  const w = { used: 92, resetsAt: NOW + 72 * 60000 };
  assert.strictEqual(formatWindow('S', w, 'used', NOW), 'S: █████████░ 92% · 1h 12m');
  assert.strictEqual(formatWindow('S', w, 'remaining', NOW), 'S: █░░░░░░░░░ 8% · 1h 12m');
  assert.strictEqual(formatWindow('S', null, 'used', NOW), 'S: --');
  assert.strictEqual(formatDuration(54 * 3600000), '2d 6h');
});

test('stops when the model answered instead of the local command', () => {
  assert.throws(() => parseOutput(JSON.stringify({ num_turns: 1, total_cost_usd: 0.1, result: 'x' })), UnsupportedError);
});

test('recognises a login without subscription quota', () => {
  const result = 'Estimated cost:        $0.0000\nUsage:                 0 input';
  assert.throws(() => parseOutput(JSON.stringify({ num_turns: 0, total_cost_usd: 0, result })), NoQuotaError);
});

test('estimates when the session quota runs out', () => {
  const hour = 3600000;
  const session = (used) => ({ used, resetsAt: NOW + 3 * hour });
  assert.strictEqual(estimateRunOut(session(80), NOW), NOW + hour / 2);
  assert.strictEqual(estimateRunOut(session(40), NOW), null);
  assert.strictEqual(estimateRunOut(session(100), NOW), null);
  assert.strictEqual(estimateRunOut(session(0), NOW), null);
  assert.strictEqual(estimateRunOut({ used: 50, resetsAt: NOW + 4.9 * hour }, NOW), null);
  assert.strictEqual(estimateRunOut({ used: 80, resetsAt: null }, NOW), null);
  assert.strictEqual(estimateRunOut(null, NOW), null);
});
