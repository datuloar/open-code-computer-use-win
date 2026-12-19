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
  46: 'Cannot register the Escape shortcut. Close conflicting shortcuts and retry.'
};

// The native indicator can close between calls, including before a read.
export function checkHumanStop() {
  if (existsSync(join(homedir(), 'Library/Application Support/OpenCodeComputerUse/human-stop')))
    throw Error(errors[42]);
}

export function indicator(onStop) {
  let current;
  function finish(state, reason, unexpected) {
    if (state.done) return;
    state.done = true;
    if (current === state) current = undefined;
    state.pending?.reject(Error(reason));
    state.child.stdin.end();
    if (unexpected) onStop(reason);
  }
  function start(key, pid) {
    const seconds = parseAnnounceSeconds(process.env.OPENCODE_CU_ANNOUNCE_SECONDS);
    const child = spawn(helper, [String(seconds), String(pid)], { stdio: ['pipe','pipe','inherit'] });
    const state = current = {child,key};
    child.stdin.on('error', () => finish(state,'Indicator disconnected',true));
    child.on('error', err => finish(state,err.message,true));
    child.on('exit', code => finish(state,errors[code] || 'Indicator ended',true));
    createInterface({input:child.stdout}).on('line', line => {
      if (line !== 'READY' || !state.pending || state.done) return;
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
    const timer = setTimeout(() => state.child.kill(),1000);
    try { await ended; } finally { clearTimeout(timer); }
  }
  async function ready(key,pid,label) {
    if (current && current.key !== key) throw Error('Stop the previous target first');
    const state = current || start(key,pid);
    if (state.pending) throw Error('Indicator busy');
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
  return {stop,ready,get key(){return current?.key}};
}
