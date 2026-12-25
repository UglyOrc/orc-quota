'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const POLL_MS = 1000;

function files() {
  const custom = process.env.CLAUDE_CONFIG_DIR;
  return {
    profile: path.join(custom || os.homedir(), '.claude.json'),
    credentials: path.join(custom || path.join(os.homedir(), '.claude'), '.credentials.json'),
  };
}

/** Returns an id for the signed-in account, '' when signed out, or undefined when unreadable. */
function readAccount() {
  try {
    const account = JSON.parse(fs.readFileSync(files().profile, 'utf8')).oauthAccount;
    return account ? `${account.accountUuid}/${account.organizationUuid}` : '';
  } catch (e) {
    // Any other failure is most likely Claude Code writing the file right now.
    return e.code === 'ENOENT' ? '' : undefined;
  }
}

/** Reports changes to either file. The credentials file is only checked for its timestamp, never read. */
function watchAccount(onProfile, onCredentials) {
  const { profile, credentials } = files();
  const watch = (file, listener) => {
    const handler = (now, before) => {
      if (now.mtimeMs !== before.mtimeMs) listener();
    };
    fs.watchFile(file, { interval: POLL_MS, persistent: false }, handler);
    return () => fs.unwatchFile(file, handler);
  };
  const stops = [watch(profile, onProfile), watch(credentials, onCredentials)];
  return { dispose: () => stops.forEach((stop) => stop()) };
}

module.exports = { readAccount, watchAccount };
