import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { BackendHost } from './host.js';
import { brokerIsUp, humanStopSeconds, serveCommand, temp } from './backend.js';
import { backgroundCli, backgroundImage, isBrowserTarget, parseBackground } from './background.js';
import { parseAnnounceSeconds } from './settings.js';

const text = value => ({ content: [{ type: 'text', text: value }] });
const maxWorkers = 6;
const blocked = () => brokerIsUp() || Number.isFinite(humanStopSeconds());
const capacityLimit = () => Math.min(maxWorkers, os.availableParallelism?.() ?? os.cpus().length, Math.max(0, Math.floor(os.freemem() / (256 * 1024 ** 2))));

function privateHost(id, lease) {
  const env = { ...process.env, OPENCODE_CU_OWNER: 'window:' + id, OPENCODE_CU_WINDOW_ID: id,
    OPENCODE_CU_WINDOW_LEASE: lease?.path || '' };
  return new BackendHost({ ...serveCommand(),
    spawnProcess: (file, args, options) => spawn(file, args, { ...options, env }) });
}

class WindowSession {
  constructor(lease, remove) {
    this.id = randomBytes(16).toString('hex');
    this.prefix = temp('opencode-cu.window-' + this.id + '.');
    this.lease = lease;
    this.remove = remove;
    this.host = privateHost(this.id, lease);
    this.last = Date.now();
    this.watch = setInterval(() => {
      if (!this.alive() || Date.now() - this.last > 60000) this.close().catch(() => {});
    }, 250);
    this.watch.unref();
  }

  alive() {
    return !this.closing && (!this.lease || this.lease.kind() === 'window') &&
      (!this.agent || this.host.child && existsSync(this.prefix + 'ready') && !blocked());
  }

  stop() {
    try { writeFileSync(this.prefix + 'stop', 'owner window:' + this.id); } catch {}
  }

  close() {
    if (this.closing) return this.closing;
    this.stop();
    this.closing = this.finish();
    return this.closing;
  }

  async finish() {
    clearInterval(this.watch);
    try {
      if (this.host.child) await this.host.call(['window-stop'], 4000).catch(() => {});
    } finally {
      this.host.kill();
      for (const suffix of ['action', 'mode', 'touch', 'ready', 'pid', 'owner', 'alive', 'agent', 'stop']) {
        try { rmSync(this.prefix + suffix, { force: true }); } catch {}
      }
      this.remove();
      try { this.lease?.revoke(); } finally { this.lease?.release(); }
    }
  }

  async run(args, signal) {
    if (this.busy || !this.alive()) throw Error('Wait for the current call or bind a new session');
    const { action, target, operands, writes } = parseBackground(backgroundCli(args).slice(1));
    if (isBrowserTarget(target) || ['edge', 'chrome', 'edge_tab', 'chrome_tab', 'sessions', 'capacity'].includes(action))
      throw Error('Use an inactive native window');
    if (action === 'bind' ? this.target : !this.target || this.target !== target)
      throw Error('Use the window bound to this session');
    const check = () => {
      signal.throwIfAborted();
      if (!this.alive() || blocked()) throw Error('Window control stopped; check physical ESC or broker state');
    };
    const abort = () => this.close().catch(() => {});
    this.busy = true;
    this.last = Date.now();
    signal.addEventListener('abort', abort, { once: true });
    try {
      check();
      let guard = '';
      if (writes) {
        guard = await this.host.call(['background-check', ...operands, ''], 15000);
        check();
        if (!this.agent) {
          const seconds = parseAnnounceSeconds(process.env.OPENCODE_CU_ANNOUNCE_SECONDS);
          this.starting = true;
          this.agent = await this.host.call(['window-start', target, String(seconds)]);
          if (!/^[A-F]$/.test(this.agent)) throw Error('Window indicator unavailable');
          this.starting = false;
          check();
        }
      }
      const result = await this.host.call(['background', ...operands, guard]);
      check();
      if (action === 'bind') {
        this.target = /^TARGET (-?\d+:\d+:\d+)\n/.exec(result)?.[1];
        if (!this.target) throw Error('Missing native window binding');
      }
      if (action === 'capture') {
        const image = backgroundImage(result);
        return { content: [{ type: 'text', text: `FRAME ${image.frame} ${image.size} window-local pixels` },
          { type: 'image', data: image.data, mimeType: 'image/png' }] };
      }
      return text(result + (writes ? '\nAgent ' + this.agent + ' · verify and stop when done.' : ''));
    } catch (error) {
      if (this.starting || action === 'bind' || !this.alive() || signal.aborted) await this.close();
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
      this.busy = false;
      this.last = Date.now();
    }
  }
}

export function windowDriver() {
  const slots = new Map();
  const observer = new BackendHost(serveCommand());
  function open(lease) {
    if (process.platform !== 'win32' || blocked()) throw Error('Window teams need Windows, no broker and no physical ESC stop');
    if (slots.size >= maxWorkers || capacityLimit() < 1) throw Error('No window slots available');
    const key = lease?.id ?? Symbol();
    if (slots.has(key)) throw Error('Stop this window before binding another');
    lease?.claim('window');
    try {
      const session = new WindowSession(lease, () => slots.delete(key));
      slots.set(key, session);
      return session;
    } catch (error) {
      lease?.release();
      throw error;
    }
  }
  return {
    native: true, limit: maxWorkers, slots, open,
    windows: () => observer.call(['windows-json']),
    async capacity(jobs = maxWorkers) {
      const available = blocked() ? 0 : Math.min(maxWorkers - slots.size, Number(await observer.call(['window-capacity'])));
      return { available, recommended: Math.min(available, capacityLimit(), jobs) };
    },
    status: () => ({ agents: [...slots.values()].map(s => ({ agent: s.agent ?? null, busy: !!s.busy })) }),
    run(lease, args, signal) {
      lease.require('window');
      if (args.action === 'bind') backgroundCli(args);
      const session = args.action === 'bind' ? open(lease) : slots.get(lease.id);
      if (!session) throw Error('Bind a window in this session first');
      return session.run(args, signal);
    },
    async stop(lease) {
      lease.require('window');
      await slots.get(lease.id)?.close();
      return text('STOPPED');
    },
    async close() {
      observer.kill();
      await Promise.allSettled([...slots.values()].map(session => session.close()));
    },
  };
}
