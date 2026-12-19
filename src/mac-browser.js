import { checkHumanStop } from './mac-indicator.js';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir, freemem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { BrowserSession } from './browser-session.js';
import { ChromiumPipe } from './chromium-pipe.js';
import { BrowserCapacity, browserBudget, browserLimit } from './browser-capacity.js';
import { MacPreview } from './mac-preview.js';
import { browserUrl, backgroundCli } from './background.js';

const slots = new Map();

export async function macCapacity(jobs) {
  if (jobs !== undefined && (!Number.isInteger(jobs) || jobs < 1 || jobs > 2147483647)) throw Error('Invalid jobs');
  const capacity = new BrowserCapacity();
  try {
    await capacity.firstSample;
    return macBudget(capacity, jobs);
  } finally { capacity.close(); }
}

function macBudget(capacity,jobs) {
  const budget = capacity.measure(slots,undefined,jobs);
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
    return browserBudget({jobs,limit:browserLimit(), threads:capacity.previous.threads,
      freeGiB:(freemem()+cache)/2**30, busy:capacity.busy, active:slots.size,
      starting:[...slots.values()].filter(slot=>!slot.started).length});
  } catch { return budget; }
}

export class MacPipe extends ChromiumPipe {
  executable() {
    const engine = this.engine;
    const names = {chrome:'Google Chrome', edge:'Microsoft Edge', chromium:'Chromium'};
    const exe = (engine === 'auto' ? Object.values(names) : [names[engine]])
      .map(name => `/Applications/${name}.app/Contents/MacOS/${name}`).find(path => existsSync(path));
    if (!exe) throw Error('Install Chrome, Edge or Chromium in /Applications');
    return exe;
  }

  async start() {
    const exe = this.executable();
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

function readDocument() {
  const visible = el => !el.closest('[hidden],[aria-hidden=true],[inert],[contenteditable],textarea,select,script,style,noscript,template') &&
    el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && getComputedStyle(el).webkitTextSecurity === 'none';
  const clean = (text,n) => text.replace(/\s+/g,' ').trim().slice(0,n);
  function label(el,n) {
    const nodes = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    let text = '';
    for (let i=0; i<400 && text.length<n && nodes.nextNode(); i++) {
      const node = nodes.currentNode;
      if (visible(node.parentElement)) text += node.data.slice(0,n);
    }
    return clean(text,n);
  }
  const main = document.querySelector('main,article,[role=main]') || document.body;
  const paragraphs = [], links = [];
  let remaining = 4000;
  const prose = main.querySelectorAll('p');
  for (let i=0; i<Math.min(prose.length,150) && remaining>0 && paragraphs.length<12; i++) {
    const el=prose[i];
    if (!visible(el) || el.closest('nav,aside,header,footer,table,form')) continue;
    const text = label(el,Math.min(remaining,1000));
    if (text) { paragraphs.push(text); remaining-=text.length; }
  }
  const headlines = main.querySelectorAll('.titleline > a[href],h2 a[href],h3 a[href]');
  const candidates = headlines.length ? headlines : main.querySelectorAll('a[href]');
  for (let i=0; i<Math.min(candidates.length,500) && links.length<30; i++) {
    const anchor = candidates[i];
    if (!visible(anchor) || anchor.hasAttribute('download')) continue;
    let dest;
    try { dest=new URL(anchor.getAttribute('href'),document.baseURI); } catch { continue; }
    if (!/^https?:$/.test(dest.protocol) || dest.username || dest.password || dest.href.length>1024) continue;
    const title=label(anchor,250);
    if (title) links.push({title,url:dest.href});
  }
  return {title:clean(document.title,300),url:location.origin+location.pathname,paragraphs,links,text:paragraphs.join('\n')};
}

async function readPage(session,signal) {
  await session.ready(signal);
  const frame = await session.frame();
  browserUrl(frame.url);
  const {executionContextId}=await session.page('Page.createIsolatedWorld',{frameId:frame.id,worldName:session.target});
  session.check(signal);
  const {result,exceptionDetails}=await session.page('Runtime.callFunctionOn',{
    executionContextId,functionDeclaration:readDocument.toString(),userGesture:false,returnByValue:true
  });
  const active=await session.frame();
  session.check(signal);
  if (exceptionDetails || !result?.value || active.loaderId!==frame.loaderId || active.url!==frame.url)
    throw Error('Document unavailable or changed during read');
  return result.value;
}

// Match the Windows field limits and frame/ref rules before any input.
export function browserTask({action,url,ref,value,query,offset,frame,x,y,toX,toY}, target) {
  const opening = action === 'open';
  if (action === 'open') action = 'navigate';
  if (action === 'click' && ref !== undefined) action = 'invoke';
  if (!['navigate','tree','inspect','capture','click','drag','set','append','toggle',
        'select','invoke','expand','collapse','scroll','key'].includes(action))
    throw Error('Unknown browser action');
  const task = {action};
  for (const [key,arg] of Object.entries({url,ref,value,query,offset,frame,x,y,to_x:toX,to_y:toY})) {
    if (arg === undefined) continue;
    if (['x','y','to_x','to_y','offset'].includes(key)) {
      if (!Number.isInteger(arg) || arg < 0 || arg >= (key==='offset' ? 3000 : key.endsWith('x') ? 1280 : 800))
        throw Error('Invalid ' + key);
    } else if (typeof arg !== 'string') throw Error('Invalid ' + key);
    task[key] = arg;
  }
  backgroundCli(opening ? {...task,action:'chrome'} : {...task,target});
  return task;
}

export class MacBrowser {
  labels = new Map();
  preview = new MacPreview();

  label(ref) {
    return this.labels.get(ref) || 'Control';
  }

  async start(signal, engine = 'auto') {
    if (!['auto','chrome','edge','chromium'].includes(engine)) throw Error('Invalid browser engine');
    if (this.session) throw Error('Browser already open');
    const capacity = new BrowserCapacity();
    try {
      await capacity.firstSample;
      const budget = macBudget(capacity);
      if (!budget.additional) throw Error('Browser capacity unavailable: ' + budget.reason);
      this.check();
      const used = new Set([...slots.values()].map(s => s.slot));
      this.slot = [0,1,2,3,4,5].find(i => !used.has(i));
      slots.set(this, this);
      const pipe = new MacPipe();
      pipe.engine = engine;
      this.session = new BrowserSession(engine === 'edge' ? 'edge' : 'chrome', undefined, pipe, {
        preview: (_, ...args) => this.preview.show(this.displaySlot ?? this.slot, ...args),
        check: () => this.check(),
        ready: () => this.busy ? 'READY' : 'STOP',
        release: () => slots.delete(this)
      });
      await this.session.start(signal);
      this.started = true;
    } finally { capacity.close(); }
  }

  check() {
    checkHumanStop(!this.busy);
    if (this.closed) throw Error('Browser session closed');
    this.signal?.throwIfAborted();
  }

  async run({action,url,ref,value,signal,query,offset,engine,frame,x,y,toX,toY}) {
    if (this.busy) throw Error('Browser busy');
    this.busy = true;
    this.signal = signal;
    const abort = () => this.close().catch(() => {});
    signal?.addEventListener('abort', abort, {once:true});
    try {
      this.check();
      if (action === 'read') {
        if (!this.started) throw Error('Open a browser first');
        return await readPage(this.session,signal);
      }
      if (action !== 'open' && !this.started) throw Error('Open a browser first');
      const task = browserTask({action,url,ref,value,query,offset,frame,x,y,toX,toY}, this.session?.target);
      if (action === 'open') await this.start(signal, engine);
      const result = await this.session.run(task,signal);
      this.check();
      const output=result.content[0].text;
      if (action === 'capture') return {text:output,frame:output.split(' ')[1],png:result.content[1].data};
      if(['tree','open','navigate'].includes(action)){
        this.labels.clear();
        for(const [,id,role,title] of output.matchAll(/^\[([^\]]+)\] (\w+) "([^"]*)"/gm)){
          this.labels.set(id,title||role);
        }
      }
      return {...result._meta,text:output.replace(/^TARGET [^\n]+\n/,'')};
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
    this.preview.close();
    await this.session?.close();
  }
}
