import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { BackendHost } from './host.js';
import { brokerIsUp, humanStopSeconds, serveCommand, temp } from './backend.js';
import { backgroundImage } from './background.js';
import { areaPlan, areaReceipt, executeWindowPlan, windowOperands, windowPlan, WindowEditor, WindowReview } from './window-actions.js';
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
    this.editor = new WindowEditor();
    this.review = new WindowReview();
    this.last = Date.now();
    this.watch = setInterval(() => {
      if (!this.alive() || Date.now() - this.last > 60000) this.close().catch(() => {});
    }, 250);
    this.watch.unref();
  }

  alive() {
    return !this.closing && (!this.lease || this.lease.kind() === 'window') &&
      (!this.area || this.areaHost && this.host.child === this.areaHost) &&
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
    this.editor.reset();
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
    const { action, target } = args;
    const steps = windowPlan(args);
    this.review.check(action);
    if (['sessions', 'capacity'].includes(action)) throw Error('Use an inactive native window');
    if (action === 'bind' ? this.target : !this.target || this.target !== target)
      throw Error('Use the window bound to this session');
    if (this.area) areaPlan(this.area, steps);
    if (action === 'area' && this.agent) throw Error('Select an area before input. Stop and bind again.');
    const check = () => {
      signal.throwIfAborted();
      if (!this.alive() || blocked()) throw Error('Window control stopped; check physical ESC or broker state');
    };
    const abort = () => this.close().catch(() => {});
    this.busy = true;
    this.last = Date.now();
    let submitted = false;
    signal.addEventListener('abort', abort, { once: true });
    try {
      check();
      if (action === 'bind') {
        this.label = args.label;
        this.color = args.color;
      }
      if (action === 'area') {
        this.editor.reset();
        const response = await this.host.call(['window-area', target, args.ref ?? '', args.frame ?? '',
          String(args.x ?? ''), String(args.y ?? '')], 15000);
        this.areaHost = this.host.child;
        this.area = areaReceipt(response);
        check();
        const { kind, x, y, width, height } = this.area;
        return text(`AREA ${kind} ${width}x${height} at ${x},${y}. First write reserves this control. ` +
          (kind === 'field' ? 'Use this field only.' : 'Capture again. Use area-local pixels.'));
      }
      const scope = this.area ? [this.area.key] : [];
      const dispatch = async (input, expected) => {
        check();
        const { writes, operands } = windowOperands(input, this.area);
        let guard = '';
        if (writes) {
          guard = await this.host.call(['background-check', ...operands, '', ...scope], 15000);
          check();
          if (expected !== undefined && expected !== guard) throw Error('Field changed before edit');
          if (!this.agent) {
            const seconds = parseAnnounceSeconds(process.env.OPENCODE_CU_ANNOUNCE_SECONDS);
            this.starting = true;
            this.agent = await this.host.call(['window-start', target, String(seconds), this.label ?? '', this.color ?? '', ...scope]);
            if (!/^[A-F]$/.test(this.agent)) throw Error('Window indicator unavailable');
            this.starting = false;
            check();
          }
        }
        if (writes) submitted = true;
        const send = () => this.host.call(['background', ...operands, guard, ...scope]);
        const output = writes ? await this.review.submit(send) : await send();
        check();
        return output;
      };
      const result = await executeWindowPlan(steps, this.editor, dispatch, check, action === 'batch');
      check();
      if (action === 'bind') {
        this.target = /^TARGET (-?\d+:\d+:\d+)\n/.exec(result)?.[1];
        if (!this.target) throw Error('Missing native window binding');
      }
      if (action === 'capture') {
        const image = backgroundImage(result);
        this.review.observed();
        return { content: [{ type: 'text', text: `FRAME ${image.frame} ${image.size} ${this.area ? 'area' : 'window'}-local pixels` },
          { type: 'image', data: image.data, mimeType: 'image/png' }] };
      }
      if (action === 'tree' || action === 'inspect' || args.expect !== undefined ||
          (action === 'batch' && steps[steps.length - 1].expect !== undefined)) this.review.observed();
      if (action === 'batch' || action === 'inspect') return text(result);
      return text(result + (this.agent && action !== 'tree' ? '\nAgent ' + this.agent + ' · stop when done.' : ''));
    } catch (error) {
      if (submitted) this.review.pending = true;
      if (this.starting || action === 'area' || action === 'bind' || !this.alive() || signal.aborted) await this.close();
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
    status: () => ({ agents: [...slots.values()].map(s => ({ agent: s.agent ?? null, label: s.label, color: s.color, busy: !!s.busy,
      area: s.area && { kind: s.area.kind, x: s.area.x, y: s.area.y, width: s.area.width, height: s.area.height } })) }),
    run(lease, args, signal) {
      lease.require('window');
      if (args.action === 'bind') windowPlan(args);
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
