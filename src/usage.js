'use strict';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SESSION_MS = 5 * 3600000;
// Earlier than this, a single request would swing the estimate too much.
const MIN_PACE_MS = 15 * 60000;

function zoneParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(ms);
  return Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
}

function zonedToEpoch(year, month, day, hour, minute, timeZone) {
  const wanted = Date.UTC(year, month, day, hour, minute);
  let guess = wanted;
  // The second pass corrects guesses that land on the other side of a DST change.
  for (let i = 0; i < 2; i++) {
    const p = zoneParts(guess, timeZone);
    guess += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return guess;
}

/** Parses "Dec 25, 1:50pm (Asia/Jakarta)" or "1:50pm (Asia/Jakarta)" to epoch ms, or null. */
function parseReset(text, now) {
  const m = /(?:([A-Z][a-z]{2})[a-z]* (\d{1,2})(?:,? at |, ))?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s*\(([^)]+)\))?/i.exec(text);
  if (!m) return null;
  const timeZone = m[6] || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hour = (Number(m[3]) % 12) + (m[5].toLowerCase() === 'pm' ? 12 : 0);
  const minute = Number(m[4] || 0);
  try {
    const today = zoneParts(now, timeZone);
    if (!m[1]) {
      const at = zonedToEpoch(today.year, today.month - 1, today.day, hour, minute, timeZone);
      return at > now ? at : zonedToEpoch(today.year, today.month - 1, today.day + 1, hour, minute, timeZone);
    }
    const month = MONTHS.indexOf(m[1].toLowerCase());
    if (month < 0) return null;
    // The text has no year, so take the one closest to now.
    return [today.year - 1, today.year, today.year + 1]
      .map((y) => zonedToEpoch(y, month, Number(m[2]), hour, minute, timeZone))
      .reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a));
  } catch {
    return null;
  }
}

function parseLine(text, label, now) {
  const m = new RegExp(`^${label}:\\s*(\\d+(?:\\.\\d+)?)% used(.*)$`, 'mi').exec(text);
  if (!m) return null;
  const reset = /resets (.+)$/i.exec(m[2].trim());
  return { used: Number(m[1]), resetsAt: reset ? parseReset(reset[1], now) : null };
}

function parseUsage(text, now = Date.now()) {
  return {
    session: parseLine(text, 'Current session', now),
    weekly: parseLine(text, 'Current week \\(all models\\)', now),
  };
}

function formatDuration(ms) {
  const minutes = Math.max(0, Math.ceil(ms / 60000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  if (d) return `${d}d ${h}h`;
  return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}

/** Epoch ms when the session quota runs out at its average pace so far, or null if it lasts until reset. */
function estimateRunOut(session, measuredAt) {
  if (!session?.resetsAt || session.used <= 0 || session.used >= 100) return null;
  const start = session.resetsAt - SESSION_MS;
  const elapsed = measuredAt - start;
  if (elapsed < MIN_PACE_MS) return null;
  const runOut = start + (elapsed * 100) / session.used;
  return runOut < session.resetsAt ? runOut : null;
}

function formatWindow(prefix, window, mode, now = Date.now()) {
  if (!window) return `${prefix}: --`;
  const used = Math.min(100, Math.max(0, window.used));
  const percent = Math.round(mode === 'remaining' ? 100 - used : used);
  const filled = Math.round(percent / 10);
  const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
  const reset = window.resetsAt ? ` · ${formatDuration(window.resetsAt - now)}` : '';
  return `${prefix}: ${bar} ${percent}%${reset}`;
}

module.exports = { parseUsage, parseReset, formatDuration, formatWindow, estimateRunOut };
