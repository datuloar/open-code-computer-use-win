import { cpus, freemem } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { ToolError } from './tool-error.js';

export const labels = 'ABCDEF';

export function browserLimit(raw = process.env.OPENCODE_CU_MAX_BROWSERS ?? labels.length) {
  if (!/^[1-6]$/.test(String(raw))) throw new ToolError('maximum browsers must be between 1 and 6');
  return Number(raw);
}

export function browserBudget({ limit, threads, freeGiB, busy, active, starting, blocked, jobs }) {
  const hardware = Math.max(1, Math.floor(threads / 2));
  const memory = Math.max(0, Math.floor((freeGiB - 1.5) / 1.25) - starting);
  const cpu = busy >= .90 ? 0 : Math.max(1, Math.floor(threads * (.95 - busy) / 2)) - starting;
  const additional = blocked ? 0 : Math.max(0, Math.min(limit - active, hardware - active, memory, cpu));
  const reason = blocked || (active >= limit ? 'limit' : memory <= 0 ? 'memory' : cpu <= 0 ||
    active >= hardware ? 'cpu' : 'available');
  const result = { limit, active, additional, reason };
  if (jobs !== undefined) {
    const rounds = jobs && additional ? Math.ceil(jobs / additional) : 0;
    result.recommended = rounds ? Math.ceil(jobs / rounds) : 0;
  }
  return result;
}

function snapshot() {
  const cores = cpus();
  let idle = 0, total = 0;
  for (const { times } of cores) {
    idle += times.idle;
    for (const count of Object.values(times)) total += count;
  }
  return { idle, total, threads: cores.length || 1 };
}

export class BrowserCapacity {
  constructor() {
    this.previous = snapshot();
    this.busy = 1;
    const sample = () => {
      const current = snapshot();
      const elapsed = current.total - this.previous.total;
      if (elapsed > 0) this.busy = Math.min(1, Math.max(0, 1 - (current.idle - this.previous.idle) / elapsed));
      this.previous = current;
    };
    this.firstSample = delay(150).then(sample);
    this.timer = setInterval(sample, 750);
    this.timer.unref();
  }

  measure(slots, blocked, jobs) {
    return browserBudget({ limit: browserLimit(), threads: this.previous.threads,
      freeGiB: freemem() / 2 ** 30, busy: this.busy, active: slots.size, blocked, jobs,
      starting: [...slots.values()].filter(slot => !slot.started).length });
  }

  close() {
    clearInterval(this.timer);
  }
}
