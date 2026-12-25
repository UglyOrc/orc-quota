'use strict';

const { execFile } = require('child_process');
const { parseUsage } = require('./usage');

/** Thrown when /usage was answered by the model, which spends quota: polling must stop. */
class UnsupportedError extends Error {}

/** Thrown when the current login has no subscription quota, so older numbers no longer apply. */
class NoQuotaError extends Error {}

function parseOutput(stdout) {
  const out = JSON.parse(stdout);
  if (out.num_turns > 0 || out.total_cost_usd > 0) {
    throw new UnsupportedError('Versi Claude Code ini tidak mendukung /usage di latar belakang. Perbarui Claude Code, lalu muat ulang jendela.');
  }
  const usage = parseUsage(String(out.result || ''));
  if (!usage.session && !usage.weekly) {
    if (/^Estimated cost:/m.test(out.result)) throw new NoQuotaError('Belum login dengan akun langganan Claude.');
    throw new Error('Kuota sedang tidak tersedia.');
  }
  return usage;
}

function fetchUsage(claudePath, cwd) {
  const args = [
    '-p', '/usage', '--output-format', 'json', '--no-session-persistence',
    '--strict-mcp-config', '--settings', '{"disableAllHooks":true}',
  ];
  return new Promise((resolve, reject) => {
    const child = execFile(claudePath, args, { cwd, timeout: 60000, windowsHide: true }, (error, stdout) => {
      try {
        resolve(parseOutput(stdout));
      } catch (parseError) {
        if (error?.code === 'ENOENT') reject(new Error('Claude Code tidak ditemukan.'));
        else if (error?.killed) reject(new Error('Claude Code tidak merespons.'));
        else if (parseError instanceof SyntaxError) reject(new Error('Kuota tidak bisa dibaca.'));
        else reject(parseError);
      }
    });
    child.stdin?.end();
  });
}

module.exports = { fetchUsage, parseOutput, UnsupportedError, NoQuotaError };
