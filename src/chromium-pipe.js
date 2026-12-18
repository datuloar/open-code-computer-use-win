import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, lstatSync, realpathSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ToolError } from './tool-error.js';

export function browserPath(name) {
  const relative = name === 'edge' ? ['Microsoft', 'Edge', 'Application', 'msedge.exe']
    : name === 'chrome' ? ['Google', 'Chrome', 'Application', 'chrome.exe'] : null;
  if (!relative) throw new ToolError('choose edge or chrome');
  const locations = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA];
  for (const base of locations) {
    if (base && existsSync(join(base, ...relative))) return join(base, ...relative);
  }
  throw new ToolError('install ' + name + ' to use its isolated browser');
}

export class ChromiumPipe {
  static isolated() {
    return new ChromiumPipe({
      softwareCompositing: process.platform === 'win32' && (process.env.OPENCODE_CU_COMPOSITING ?? 'software') === 'software',
    });
  }

  constructor({ softwareCompositing = false } = {}) {
    this.softwareCompositing = softwareCompositing;
    this.seq = 0;
    this.pending = new Map();
    this.buffer = '';
  }

  launchOptions() {
    return ['--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + this.profile,
      '--disable-background-networking', '--disable-background-mode', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-sync', '--disable-default-apps', '--disable-notifications',
      ...(this.softwareCompositing ? ['--disable-gpu-compositing'] : []),
      '--disable-session-crashed-bubble', '--mute-audio', '--window-size=1280,800', 'about:blank'];
  }

  async start(name) {
    const executable = browserPath(name);
    this.base = realpathSync(tmpdir());
    this.profile = mkdtempSync(join(this.base, 'opencode-cu-web-'));
    const child = spawn(executable, this.launchOptions(),
    { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    this.child = child;
    this.exited = new Promise((resolve) => {
      const finish = () => { resolve(true); this.fail(); };
      child.once('error', finish);
      child.once('exit', finish);
    });
    this.writer = child.stdio[3];
    if (!this.writer || !child.stdio[4]) throw new ToolError('failed to open private browser pipes');
    this.writer.on('error', () => this.fail());
    child.stdio[4].on('error', () => this.fail()).on('end', () => this.fail());
    child.stdio[4].setEncoding('utf8');
    child.stdio[4].on('data', chunk => this.receive(chunk));
    return this.send('Browser.getVersion', {}, undefined, 12000);
  }

  receive(chunk) {
    if (this.ended) return;
    this.buffer += chunk;
    if (this.buffer.length > 16 * 1024 * 1024) return this.fail();
    for (;;) {
      const end = this.buffer.indexOf('\0');
      if (end < 0) return;
      let message;
      try { message = JSON.parse(this.buffer.slice(0, end)); }
      catch { return this.fail(); }
      this.buffer = this.buffer.slice(end + 1);
      const request = this.pending.get(message.id);
      if (request) {
        this.pending.delete(message.id);
        clearTimeout(request.timer);
        if (message.error) request.reject(new ToolError(request.method + ' failed in the isolated browser'));
        else request.resolve(message.result);
      } else if (message.method) this.onEvent?.(message);
    }
  }

  fail() {
    this.ended = true;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new ToolError('isolated browser stopped; a previous action may have completed'));
    }
    this.pending.clear();
  }

  send(method, params = {}, sessionId, timeout = 8000) {
    if (this.ended || !this.writer?.writable) return Promise.reject(new ToolError('isolated browser is closed'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ToolError(method + ' timed out; do not repeat unverified input'));
      }, timeout);
      this.pending.set(id, { method, resolve, reject, timer });
      this.writer.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }

  close() {
    return this.closing ??= this.dispose();
  }

  async dispose() {
    if (this.child) {
      if (!this.ended) await this.send('Browser.close', {}, undefined, 800).catch(() => {});
      this.writer?.end();
      this.fail();
      if (!await Promise.race([this.exited, delay(1200, false, { ref: false })])) {
        this.child.kill();
        await Promise.race([this.exited, delay(1200)]);
      }
    }
    const folder = this.profile;
    if (!folder || dirname(folder) !== this.base || !/^opencode-cu-web-[a-zA-Z0-9]{6}$/.test(basename(folder))) return;
    if (existsSync(folder) && !lstatSync(folder).isSymbolicLink() && realpathSync(folder) === folder)
      await rm(folder, { recursive: true, force: true, maxRetries: 6, retryDelay: 180 })
        .catch(() => { throw new ToolError('browser closed but its temporary profile could not be removed'); });
  }
}
