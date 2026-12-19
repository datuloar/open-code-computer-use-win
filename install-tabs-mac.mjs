import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessSync, constants, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { extensionId } from './src/tab-protocol.js';

const name = 'win.opencode.computer_use';
const root = dirname(fileURLToPath(import.meta.url));
const base = join(homedir(), 'Library/Application Support');
const launcher = join(base, 'OpenCodeComputerUse', 'tab-host');
const host = join(root, 'src/tab-host.js');
const extension = join(root, 'src/extension');
const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
const script = '#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(host) + ' "$@"\n';
const manifest = JSON.stringify({
  name, description: 'OpenCode Computer Use shared tab', path: launcher,
  type: 'stdio', allowed_origins: ['chrome-extension://' + extensionId + '/']
}, null, 2) + '\n';

function register(mode) {
  if (process.platform !== 'darwin' || !['install', 'check', 'uninstall'].includes(mode))
    throw Error('On macOS run node install-tabs-mac.mjs install|check|uninstall');
  const items = [[launcher, script, 0o700], ...['Google/Chrome','Microsoft Edge'].map(browser =>
    [join(base, browser, 'NativeMessagingHosts', name + '.json'), manifest, 0o600])];
  const existing = items.filter(([path, body]) => {
    const entry = lstatSync(path, {throwIfNoEntry:false});
    if (!entry) return false;
    if (!entry.isFile() || entry.uid !== process.getuid() || readFileSync(path,'utf8') !== body)
      throw Error('Unexpected native host file. Check the original installation: ' + path);
    return true;
  });
  if (mode === 'uninstall') {
    for (const [path] of existing.reverse()) unlinkSync(path);
    console.log('Native host removed. Remove the extension in each browser.');
    return;
  }
  for (const file of [host, join(extension,'manifest.json')]) accessSync(file, constants.R_OK);
  if (mode === 'check' && existing.length !== items.length) throw Error('Native host registration is incomplete');
  const added = [];
  try {
    for (const entry of items) {
      if (existing.includes(entry)) continue;
      const [path, body, mode] = entry;
      mkdirSync(dirname(path), {recursive:true, mode:0o700});
      writeFileSync(path, body, {flag:'wx', mode});
      added.push(path);
    }
    accessSync(launcher, constants.X_OK);
  } catch (error) {
    for (const path of added.reverse()) unlinkSync(path);
    throw error;
  }
  console.log('Chrome and Edge host registered. Load unpacked in chrome://extensions or edge://extensions. Select', extension);
}
register(process.argv.length === 3 && process.argv[2]);
