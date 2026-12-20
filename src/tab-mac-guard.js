import { execFileSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { checkHumanStop } from './mac-indicator.js';

export const checkTabControl = checkHumanStop;

export function macTabGuard(owner) {
  const match = /^(\d{1,10}):(\d{1,10}):[a-f0-9-]{36}$/.exec(owner);
  if (!match || Number(match[1]) < 2 || Number(match[2]) < 2) throw Error('Invalid shared tab owner');
  const [,parent,pid] = match;
  const path = join(homedir(),'Library/Application Support/OpenCodeComputerUse','tab-' + pid);
  const approved = () => readFileSync(path,'utf8').trim() === parent;
  const check = (monitor = false) => {
    checkTabControl(monitor);
    process.kill(Number(pid),0);
    process.kill(Number(parent),0);
    if (!approved()) throw Error('Shared tab approval expired');
  };
  check();
  const actual = execFileSync('/bin/ps',['-p',pid,'-o','ppid='],{encoding:'utf8',timeout:1000});
  if (actual.trim() !== parent) throw Error('Shared tab owner changed');
  process.on('exit', () => {
    try { process.kill(Number(pid),0); }
    catch (error) {
      try { if (error.code === 'ESRCH' && approved()) unlinkSync(path); } catch {}
    }
  });
  return check;
}
