import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ToolError } from './tool-error.js';

export const extensionId = 'lgeocikafnbhilelkmhhjobhihmnklbi';
export const slotTime = 120000;
export const channelName = nonce => process.platform === 'darwin' ? join(slots(), nonce) : '\\\\.\\pipe\\opencode-cu-tabs-' + nonce;
const limit = 128 * 1024;

export function frameMessage(message) {
  const body = Buffer.from(JSON.stringify(message));
  if (body.length > limit) throw new ToolError('shared tab response is too large');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  return Buffer.concat([header, body]);
}

export function decoder(consume, stop) {
  let pending = Buffer.alloc(0);
  let failed = false;
  return chunk => {
    if (failed) return;
    try {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 4) {
        const size = pending.readUInt32LE();
        if (!size || size > limit) throw new Error('size');
        if (pending.length < size + 4) return;
        const message = JSON.parse(pending.subarray(4, size + 4).toString('utf8'));
        pending = pending.subarray(size + 4);
        if (!message || typeof message !== 'object' || Array.isArray(message)) throw new Error('object');
        consume(message);
      }
    } catch { failed = true; stop(); }
  };
}

export function slots() {
  if (process.platform === 'darwin') {
    const dir = '/private/tmp/ocu-tabs-' + process.getuid();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077))
      throw new ToolError('unsafe shared tab directory');
    return dir;
  }
  const dir = join(process.env.LOCALAPPDATA, 'OpenCodeCU', 'SharedTabs', 'sessions');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function slotName(browser, origin, nonce) {
  const digest = createHash('sha256').update(nonce).update(origin).digest('hex');
  return browser + '-' + nonce + '-' + digest + '.ready';
}

export function offeredTab(browser, origin, folder = slots()) {
  const matches = [];
  for (const file of readdirSync(folder)) {
    const nonce = /^(?:edge|chrome)-([a-f0-9]{64})-[a-f0-9]{64}\.ready$/.exec(file)?.[1];
    if (!nonce || file !== slotName(browser, origin, nonce)) continue;
    try {
      const stamp = Math.floor(statSync(join(folder, file)).mtimeMs);
      const age = Date.now() - stamp;
      if (age >= -1000 && age < slotTime) matches.push(nonce);
    } catch {}
  }
  if (matches.length !== 1) throw new ToolError(matches.length
    ? 'several shared tabs match; stop extra shares and try again'
    : 'no matching share; click OpenCode Computer Use on the requested page, then switch tabs and wait for ON');
  return matches[0];
}
