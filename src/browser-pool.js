import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import {
  humanStopSeconds, indicatorIsUp, indicatorMode, indicatorOwner, indicatorReady, ps,
  requestIndicatorStop, requireIndicator, sleep, temp,
} from './backend.js';
import { BrowserSession } from './browser-session.js';
import { BrowserCapacity, labels } from './browser-capacity.js';
import { parseAnnounceSeconds } from './settings.js';
import { ToolError } from './tool-error.js';

function read(path) {
  try { return readFileSync(path, 'utf8').trim(); }
  catch { return ''; }
}

async function update(slot, action) {
  let staged = false;
  for (let attempt = 0; ; attempt++) {
    if (slot.session.closing) throw new ToolError('browser stopped; verify any partial action');
    try {
      if (!staged) {
        writeFileSync(slot.path + '.next', action);
        staged = true;
      }
      renameSync(slot.path + '.next', slot.path + '.action');
      return;
    } catch (error) {
      if (attempt >= 9 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code))
        throw new ToolError('browser status unavailable (' + error.syscall + ' ' + error.code + '); verify before retrying');
      await sleep(Math.min(160, 10 * 2 ** attempt));
    }
  }
}

export class BrowserPool {
  constructor(owner) {
    this.owner = owner;
    this.slots = new Map();
    this.budget = new BrowserCapacity();
  }

  get active() {
    return Boolean(this.slots.size || this.stopping);
  }

  capacity(exclusive = false, jobs) {
    const reason = Number.isFinite(humanStopSeconds()) ? 'human stop' :
      this.stopping ? 'stopping' : exclusive || indicatorIsUp() && (indicatorOwner() !== this.owner ||
        indicatorMode() !== 'background ' + this.group) ? 'exclusive' : '';
    return this.budget.measure(this.slots, reason, jobs);
  }

  status() {
    return [...this.slots.values()].map(slot => {
      const phase = slot.session.closing ? 'stopping' : !slot.started ? 'starting' : slot.busy ? 'busy' :
        slot.failed ? 'error' : 'ready';
      return [slot.label, slot.session.name, phase, slot.action].join(' ');
    }).sort().join('\n') || 'No isolated agents active';
  }

  authorize(slot) {
    slot.lease.require('web');
    if (this.slots.get(slot.lease.id) !== slot || slot.session.closing ||
        read(slot.path) !== slot.session.target || performance.now() - slot.lastUse >= 60000)
      throw new ToolError('isolated session stopped or expired');
    const stop = read(temp('opencode-cu.stop'));
    if (Number.isFinite(humanStopSeconds()) || stop && (!stop.startsWith('owner ') || stop === 'owner ' + this.owner))
      throw new ToolError('browser control stopped; check with the user');
  }

  announced(slot) {
    const pid = read(temp('opencode-cu.pid'));
    return pid && indicatorReady() && read(slot.path + '.ready') === pid + ' ' + slot.session.target;
  }

  check(slot) {
    this.authorize(slot);
    requireIndicator(this.group);
    if (!this.announced(slot)) throw new ToolError('browser countdown not complete or session changed');
  }

  reserve(lease, name, resource) {
    if (this.stopping || this.slots.has(lease.id)) throw new ToolError('wait for the previous browser to stop');
    if (!this.slots.size && indicatorIsUp()) throw new ToolError('another client owns the desktop');
    const slots = [...this.slots.values()];
    if (resource && slots.some(slot => slot.resource === resource)) throw new ToolError('resource is held by another browser');
    const capacity = this.capacity();
    if (!capacity.additional) throw new ToolError('no browser capacity (' + capacity.reason + '); wait for a free slot');
    const label = [...labels].find(value => !slots.some(slot => slot.label === value));
    const seconds = parseAnnounceSeconds(process.env.OPENCODE_CU_ANNOUNCE_SECONDS);
    const group = this.group || 'team:' + randomBytes(16).toString('hex');
    const slot = { label, lease, resource, lastUse: performance.now(), seconds, action: 'opening',
      path: temp('opencode-cu.team-' + group.slice(5) + '-' + label) };
    slot.session = new BrowserSession(name, this.owner, undefined, {
      check: () => this.check(slot),
      ready: () => ps(['browser-ready', slot.session.target, group, label], 5000),
      release: () => this.release(slot),
    });
    lease.claim('web');
    this.group = group;
    this.slots.set(lease.id, slot);
    return slot;
  }

  async announce(slot, signal) {
    await update(slot, 'opening');
    signal.throwIfAborted();
    slot.lease.require('web');
    try { writeFileSync(slot.path, slot.session.target, { flag: 'wx' }); }
    catch { throw new ToolError('could not register the isolated browser'); }
    this.starting ??= ps(['overlay-start', '-Announce', String(slot.seconds), '-BackgroundTarget', this.group]);
    if (await this.starting !== 'RUNNING') throw new ToolError('browser indicator unavailable');
    const deadline = performance.now() + (slot.seconds + 5) * 1000;
    for (;;) {
      signal.throwIfAborted();
      this.authorize(slot);
      if (!indicatorIsUp() || indicatorOwner() !== this.owner || indicatorMode() !== 'background ' + this.group)
        throw new ToolError('browser indicator stopped during the announcement');
      if (this.announced(slot)) break;
      if (performance.now() >= deadline) throw new ToolError('browser countdown timed out');
      await sleep(50);
    }
    await slot.session.start(signal);
    slot.started = true;
  }

  async run(lease, input, signal) {
    if (Number.isFinite(humanStopSeconds())) throw new ToolError('Physical ESC stopped input. Ask the user before continuing.');
    if (process.env.OPENCODE_CU_FIXTURE_PID) throw new ToolError('a browser is outside the desktop test fixture');
    const start = ['edge', 'chrome'].includes(input.action);
    const slot = start ? this.reserve(lease, input.action, input.resource) : this.slots.get(lease.id);
    if (!slot || !start && input.target !== slot.session.target)
      throw new ToolError('target does not belong to this session');
    if (slot.busy) throw new ToolError('wait for the previous call in this browser');
    slot.busy = true;
    const abort = () => { slot.session.close().catch(() => {}); };
    signal.addEventListener('abort', abort, { once: true });
    try {
      if (start) await this.announce(slot, signal);
      this.check(slot);
      slot.lastUse = performance.now();
      slot.action = start ? 'navigate' : input.action;
      await update(slot, slot.action);
      const result = await slot.session.run(input, signal);
      this.check(slot);
      await update(slot, 'done-' + slot.action);
      signal.throwIfAborted();
      this.check(slot);
      slot.failed = false;
      if (start) result.content.push({ type: 'text', text: 'Agent ' + slot.label + ' | ' + slot.session.name + ' | ready' });
      return result;
    } catch (error) {
      slot.failed = true;
      if (start || signal.aborted || slot.session.closing || slot.session.pipe.ended || input.action === 'navigate')
        await slot.session.close();
      else await update(slot, 'check').catch(() => slot.session.close());
      throw error;
    } finally {
      slot.busy = false;
      signal.removeEventListener('abort', abort);
    }
  }

  async stop(lease) {
    const slot = this.slots.get(lease.id);
    if (slot) await slot.session.close();
    else lease.revoke();
    return { content: [{ type: 'text', text: slot ? 'STOPPED agent ' + slot.label : 'STOPPED' }] };
  }

  async release(slot) {
    if (this.slots.get(slot.lease.id) !== slot) return;
    this.slots.delete(slot.lease.id);
    try {
      for (const suffix of ['', '.ready', '.action', '.next']) {
        try { unlinkSync(slot.path + suffix); } catch {}
      }
      if (!this.slots.size) {
        this.stopping = this.stopGroup();
        try { await this.stopping; }
        finally { this.starting = this.stopping = this.group = null; }
      }
    } finally {
      try { slot.lease.revoke(); }
      finally { slot.lease.release(); }
    }
  }

  async stopGroup() {
    await this.starting?.catch(() => {});
    const deadline = Date.now() + 3000;
    while (indicatorMode() === 'background ' + this.group && indicatorOwner() === this.owner) {
      requestIndicatorStop(this.owner);
      if (Date.now() >= deadline) throw new ToolError('browser indicator did not stop; press ESC');
      await sleep(40);
    }
  }

  async closeAll() {
    this.budget.close();
    await Promise.allSettled([...this.slots.values()].map(slot => slot.session.close()));
    await this.stopping;
  }
}
