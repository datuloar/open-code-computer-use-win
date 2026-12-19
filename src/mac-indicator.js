import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseAnnounceSeconds } from './settings.js';

const helper = fileURLToPath(new URL('../backends/macos/confirm', import.meta.url));
const errors = {
  42: 'Stopped by user. Run ./mac-opencode resume from a terminal.',
  43: 'Another session owns the desktop. Stop it before changing targets.',
  44: 'Inactive session expired or target became active.',
  45: 'Indicator is no longer visible.',
  47: 'The Mac screen is locked. Unlock it before starting control.',
  46: 'Cannot register the Escape shortcut. Close conflicting shortcuts and retry.'
};

// The native indicator can close between calls, including before a read.
export function checkHumanStop(monitor = false) {
  if (existsSync(join(homedir(), 'Library/Application Support/OpenCodeComputerUse/human-stop')))
    throw Error(errors[42]);
  if (!monitor && existsSync(join(homedir(), 'Library/Application Support/OpenCodeComputerUse/human-pause')))
    throw Error('Paused by Esc. Wait for the user to choose Continue or Stop.');
}

const agents = new Map();

export function browserAgents() {
  return [...agents.values()].sort((a,b)=>a.slot-b.slot).map(({slot,action,phase,paused,engine})=>({
    agent:'ABCDEF'[slot],engine,action,phase:paused?'paused':phase
  }));
}

export function browserResult(pid,success) {
  const agent = agents.get(pid);
  if(!agent || agent.done || agent.pending || agent.paused)return;
  agent.phase=success?'ready':'error';
  agent.child.stdin.write('\x1e'+agent.phase+'\n');
}

export function indicator(onStop, onPause = () => {}) {
  let current;
  function finish(state, reason, unexpected) {
    if (state.done) return;
    state.done = true;
    if(agents.get(state.child.pid)===state)agents.delete(state.child.pid);
    if (current === state) current = undefined;
    state.pending?.reject(Error(reason));
    state.child.stdin.end();
    if (unexpected) onStop(reason);
  }
  function start(key, pid) {
    const seconds = parseAnnounceSeconds(process.env.OPENCODE_CU_ANNOUNCE_SECONDS);
    // OpenCode may terminate the MCP process group when a request aborts.
    // The indicator follows stdin EOF, except while a person is deciding.
    const child = spawn(helper, [String(seconds), String(pid)], {detached:true, stdio:['pipe','pipe','inherit']});
    const state = current = {child,key};
    child.stdin.on('error', () => finish(state,'Indicator disconnected',true));
    child.on('error', err => finish(state,err.message,true));
    child.on('exit', code => finish(state,errors[code] || 'Indicator ended',true));
    createInterface({input:child.stdout}).on('line', line => {
      if (/^SLOT [0-5]$/.test(line)) {
        state.slot=Number(line.at(-1));
        if(!state.done && pid===0)agents.set(child.pid,state);
        return;
      }
      if (line === 'PAUSED') { state.paused=true; onPause(); return; }
      if (line === 'CONTINUED') { state.paused=false; return; }
      if (line !== 'READY' || !state.pending || state.done) return;
      state.phase="busy";
      state.pending.resolve();
      state.pending = undefined;
    });
    return state;
  }
  async function stop() {
    const state = current;
    if (!state) return;
    const ended = new Promise(resolve => state.child.once('close',resolve));
    finish(state,'Cancelled',false);
    if (state.paused) {
      state.child.stdout.destroy();
      state.child.unref();
      return;
    }
    const timer = setTimeout(() => { if(!state.paused)state.child.kill(); },1000);
    try { await ended; } finally { clearTimeout(timer); }
  }
  async function ready(key,pid,label) {
    if (current && current.key !== key) throw Error('Stop the previous target first');
    const state = current || start(key,pid);
    if (state.pending) throw Error('Indicator busy');
    if(pid===0){
      const [engine,action]=label.split('  ·  ');
      state.engine=['chrome','edge','chromium'].includes(engine)?engine:'auto';
      state.action=/^[a-z_]{1,20}$/.test(action)?action:'browser';
      state.phase=state.slot===undefined?'countdown':'busy';
    }
    let timer;
    try {
      await new Promise((resolve,reject) => {
        state.pending = {resolve,reject};
        timer = setTimeout(() => finish(state,'Indicator timed out',true),38000);
        state.child.stdin.write(label.replace(/[\r\n\u0000-\u001f]/g,' ').slice(0,180)+'\n');
      });
      if (current !== state || state.done) throw Error('Cancelled');
    } finally { clearTimeout(timer); }
  }
  return {stop,ready,get slot(){return current?.slot},get pid(){return current?.child.pid},get key(){return current?.key}};
}
