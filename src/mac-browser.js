import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir, freemem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { BrowserSession } from './browser-session.js';
import { ChromiumPipe } from './chromium-pipe.js';
import { BrowserCapacity, browserBudget, browserLimit } from './browser-capacity.js';
import { browserUrl, checkReference } from './background.js';

const slots = new Map();

function macBudget(capacity) {
  const budget = capacity.measure(slots);
  if (budget.reason !== 'memory' || process.platform !== 'darwin') return budget;
  try {
    const vm = execFileSync('/usr/bin/vm_stat',[],{encoding:'utf8',timeout:1000});
    const size = Number(vm.match(/page size of (\d+)/)[1]);
    const inactive = Number(vm.match(/Pages inactive:\s+(\d+)/)[1]);
    const backed = Number(vm.match(/File-backed pages:\s+(\d+)/)[1]);
    const speculative = Number(vm.match(/Pages speculative:\s+(\d+)/)[1]);
    const pressure = execFileSync('/usr/sbin/sysctl',['-n','kern.memorystatus_vm_pressure_level'],{encoding:'utf8',timeout:1000}).trim();
    if (pressure !== '1') return budget;
    const fraction = slots.size === 0 ? 2/3 : 1/2;
    const cache = Math.min(inactive, Math.max(0, backed - speculative)) * size * fraction;
    return browserBudget({limit:browserLimit(), threads:capacity.previous.threads,
      freeGiB:(freemem()+cache)/2**30, busy:capacity.busy, active:slots.size,
      starting:[...slots.values()].filter(slot=>!slot.started).length});
  } catch { return budget; }
}

class MacPipe extends ChromiumPipe {
  async start() {
    const exe = ['Google Chrome', 'Microsoft Edge', 'Chromium']
      .map(name => `/Applications/${name}.app/Contents/MacOS/${name}`).find(path => existsSync(path));
    if (!exe) throw Error('Install Chrome, Edge or Chromium in /Applications');
    this.base = realpathSync(tmpdir());
    this.profile = mkdtempSync(join(this.base, 'opencode-cu-web-'));
    const child = this.child = spawn(exe, ['--use-mock-keychain', '--disable-component-update', ...this.launchOptions()],
      {stdio:['ignore','ignore','ignore','pipe','pipe']});
    this.exited = new Promise(resolve => {
      const finish = () => { this.fail(); resolve(true); };
      child.once('error',finish);
      child.once('exit',finish);
    });
    this.writer = child.stdio[3];
    this.writer.on('error', () => this.fail());
    child.stdio[4].on('error', () => this.fail()).on('end', () => this.fail())
      .setEncoding('utf8').on('data', chunk => this.receive(chunk));
    return this.send('Browser.getVersion', {}, undefined, 12000);
  }

  async dispose() {
    if (this.child) {
      if (!this.ended) await this.send('Browser.close', {}, undefined, 800).catch(() => {});
      this.fail();
      if (!await Promise.race([this.exited, delay(2000,false,{ref:false})])) this.child.kill();
      if (!await Promise.race([this.exited, delay(2000,false,{ref:false})]))
        throw Error('Browser still active; its temporary profile was preserved');
      this.child = null;
    }
    await super.dispose();
  }
}

export class MacBrowser {
  async start(signal) {
    if (this.session) throw Error('Browser already open');
    const capacity = new BrowserCapacity();
    try {
      await capacity.firstSample;
      const budget = macBudget(capacity);
      if (!budget.additional) throw Error('Browser capacity unavailable: ' + budget.reason);
      this.check();
      slots.set(this, this);
      this.session = new BrowserSession('chrome', undefined, new MacPipe(), {
        check: () => this.check(),
        ready: () => this.busy ? 'READY' : 'STOP',
        release: () => slots.delete(this)
      });
      await this.session.start(signal);
      this.started = true;
    } finally { capacity.close(); }
  }

  check() {
    if (this.closed) throw Error('Browser session closed');
    this.signal?.throwIfAborted();
  }

  async run({action,url,ref,value,signal,query,offset}) {
    if (this.busy) throw Error('Browser busy');
    this.busy = true;
    this.signal = signal;
    const abort = () => this.close().catch(() => {});
    signal?.addEventListener('abort', abort, {once:true});
    try {
      this.check();
      const task = {action};
      if (action === 'open' || action === 'navigate') {
        task.url = browserUrl(url);
        task.action = 'navigate';
        if (action === 'open') await this.start(signal);
      } else if (action === 'tree') {
        if (offset !== undefined && (!Number.isInteger(offset) || offset < 0 || offset > 2999)) throw Error('Invalid offset');
        if (query !== undefined && typeof query !== 'string') throw Error('Invalid query');
        Object.assign(task,{query,offset});
      } else if (['set','click','inspect'].includes(action)) {
        task.ref = checkReference(ref);
        if (action === 'click') task.action = 'invoke';
        if (action === 'set') {
          if (typeof value !== 'string' || value.length > 2000) throw Error('Expected up to 2000 characters');
          task.value = value;
        }
      } else throw Error('Unknown browser action');
      if (!this.started) throw Error('Open a browser first');
      const result = await this.session.run(task,signal);
      this.check();
      return {text:result.content[0].text.replace(/^TARGET [^\n]+\n/,'')};
    } catch (err) {
      if (action === 'open' || signal?.aborted || this.session?.pipe.ended) await this.close();
      throw err;
    } finally {
      signal?.removeEventListener('abort',abort);
      this.busy = false;
      this.signal = undefined;
    }
  }

  async close() {
    this.closed = true;
    await this.session?.close();
  }
}
