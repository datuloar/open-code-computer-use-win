import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { temp } from './backend.js';
import { ToolError } from './tool-error.js';

export function isolatedCall(name, args) {
  return name === 'background' && (['chrome', 'edge'].includes(args?.action)
    || /^(chrome|edge):[a-f0-9]{32}$/.test(args?.target));
}

export class ControlLease {
  constructor(owner, id) {
    if (!owner || typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id))
      throw new ToolError('invalid session binding');
    this.id = id;
    const digest = createHmac('sha256', owner).update(id).digest('hex');
    this.path = temp('opencode-cu.lease-' + digest);
    this.busy = this.path + '.busy';
  }

  static create(owner, kind) {
    const lease = new ControlLease(owner, randomBytes(16).toString('hex'));
    writeFileSync(lease.path, kind, { flag: 'wx' });
    return lease;
  }

  kind() {
    try { return readFileSync(this.path, 'utf8'); }
    catch { return ''; }
  }

  require(kind) {
    if (this.kind() !== kind) throw new ToolError('session ended or changed; verify before starting again');
  }

  active() {
    return existsSync(this.busy);
  }

  claim(kind) {
    this.require(kind);
    try { writeFileSync(this.busy, '', { flag: 'wx' }); }
    catch { throw new ToolError('session unavailable or already busy'); }
    try { this.require(kind); }
    catch (error) { this.release(); throw error; }
  }

  revoke() {
    try { unlinkSync(this.path); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }

  release() {
    try { unlinkSync(this.busy); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
