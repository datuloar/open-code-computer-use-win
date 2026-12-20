import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { previewPacket } from './browser-preview.js';

const helper = fileURLToPath(new URL('../backends/macos/preview', import.meta.url));

// One private, short-lived stdin pipe per action. Never persist screenshots.
export class MacPreview {
  close() {
    this.child?.kill();
    this.child = undefined;
  }

  async show(slot, task, box, data, signal) {
    const packet = previewPacket(task, box, data);
    if (!packet || signal?.aborted) return false;
    const origin=this.lastPoint ?? [640,400];
    this.lastPoint=[packet.readInt32LE(16),packet.readInt32LE(20)];
    this.close();
    return new Promise(resolve => {
      const child = this.child = spawn(helper, [String(slot),...origin.map(String)], { stdio: ['pipe','pipe','ignore'] });
      let settled = false;
      const finish = shown => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (!shown && this.child === child) this.close();
        resolve(shown);
      };
      const abort = () => finish(false);
      const timer = setTimeout(abort, 1500);
      signal?.addEventListener('abort', abort, {once:true});
      child.once('exit', () => {
        if (this.child === child) this.child = undefined;
      });
      child.once('error', abort);
      child.stdin.once('error', abort);
      child.stdout.once('error', abort);
      child.stdout.once('data', ack => finish(ack[0] === 1));
      child.stdout.once('end', abort);
      child.stdin.end(packet);
    });
  }
}
