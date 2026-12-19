import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { unlinkSync, writeFileSync } from 'node:fs';
import { requireIndicator } from './backend.js';
import { backgroundCli, isBrowserTarget, tabOrigin } from './background.js';
import { tabActions } from './extension/tab-policy.js';
import { channelName, decoder, extensionId, frameMessage, slotName, slots, slotTime } from './tab-protocol.js';

const mac = process.platform === 'darwin';
const guard = mac && (await import('./tab-mac-guard.js')).macTabGuard;
let checkMac;
if ((!mac && process.platform !== 'win32') || process.argv[2] !== 'chrome-extension://' + extensionId + '/') process.exit(1);
const nonce = randomBytes(32).toString('hex');
let browser, file, client, server, target, pending, serial = 0;
let timeout = setTimeout(stop, slotTime);

function unpublish() {
  if (!file) return;
  try { unlinkSync(file); } catch {}
  file = null;
}

function stop() {
  unpublish();
  if (mac && server?.listening) server.close();
  client?.destroy();
  process.exit(0);
}

function check(monitor = false) {
  try { if (mac) checkMac(monitor); else requireIndicator(target); } catch { stop(); }
}

function receive(message) {
  if (pending || message.id !== ++serial || !message.task || !Number.isSafeInteger(message.until) ||
      message.until <= Date.now() || message.until > Date.now() + 5000) return stop();
  if (!target) {
    if (!isBrowserTarget(message.target) || !message.target.startsWith(browser + '_tab:') ||
        typeof message.owner !== 'string' || !message.owner || message.owner.length > 200 ||
        message.task.action !== 'tree') return stop();
    target = message.target;
    process.env.OPENCODE_CU_OWNER = message.owner;
    if (mac) checkMac = guard(message.owner);
    setInterval(() => check(true), 150).unref();
  }
  if (message.owner !== process.env.OPENCODE_CU_OWNER || message.target !== target ||
      message.task.target !== target || !tabActions.has(message.task.action))
    return stop();
  backgroundCli(message.task);
  check();
  pending = serial;
  process.stdout.write(frameMessage({ id: serial, task: message.task, until: message.until }));
}

function offer(message) {
  if (!['edge', 'chrome'].includes(message.browser) || tabOrigin(message.origin) !== message.origin) return stop();
  browser = message.browser;
  server = createServer(socket => {
    if (client) return socket.destroy();
    client = socket;
    unpublish();
    server.close();
    clearTimeout(timeout);
    timeout = setTimeout(stop, 600000);
    socket.setTimeout(30000, stop);
    socket.on('error', stop).on('close', stop).on('end', stop).on('data', decoder(receive, stop));
  });
  server.on('error', stop);
  server.listen(channelName(nonce), () => {
    try {
      const path = join(slots(), slotName(browser, message.origin, nonce));
      writeFileSync(path, '', { flag: 'wx' });
      file = path;
      process.stdout.write(frameMessage({ ready: true }));
    } catch { stop(); }
  });
}

function fromBrowser(message) {
  if (!server) return offer(message);
  if (!client || !pending || message.id !== pending || !message.result) return stop();
  check();
  pending = 0;
  client.write(frameMessage(message));
}

process.stdout.on('error', stop);
process.stdin.on('error', stop).on('end', stop).on('data', decoder(fromBrowser, stop));
