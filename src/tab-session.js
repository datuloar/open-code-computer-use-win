import { createConnection } from 'node:net';
import { BrowserSession } from './browser-session.js';
import { tabOrigin } from './background.js';
import { channelName, decoder, frameMessage, offeredTab } from './tab-protocol.js';
import { ToolError } from './tool-error.js';

class TabChannel {
  constructor(name, url) {
    this.origin = tabOrigin(url);
    this.browser = name.split('_')[0];
    this.nonce = offeredTab(this.browser, this.origin);
    this.sequence = 0;
  }

  connect() {
    if (offeredTab(this.browser, this.origin) !== this.nonce)
      throw new ToolError('the shared tab changed during the countdown');
    const socket = this.socket = createConnection(channelName(this.nonce));
    const stop = () => this.close();
    socket.on('close', stop).on('end', stop).on('error', stop);
    socket.on('data', decoder(message => {
      if (!this.pending || message.id !== this.sequence || !message.result) return stop();
      const { resolve } = this.pending;
      this.pending = null;
      resolve(message.result);
    }, stop));
  }

  async send(owner, target, task) {
    if (this.pending || this.ended || !this.socket) throw new ToolError('shared tab busy or closed');
    const data = frameMessage({ id: ++this.sequence, owner, target, task, until: Date.now() + 3000 });
    const timer = setTimeout(() => this.close(), task.action === 'follow' ? 17000 : 5500);
    try {
      return await new Promise((resolve, reject) => {
        this.pending = { resolve, reject };
        this.socket.write(data);
      });
    } finally { clearTimeout(timer); }
  }

  async close() {
    this.ended = true;
    this.pending?.reject(new ToolError('tab sharing ended; verify any partial change before retrying'));
    this.pending = null;
    this.socket?.destroy();
  }
}

export class TabSession extends BrowserSession {
  constructor(name, url, owner, gate) {
    super(name, owner, new TabChannel(name, url), gate);
  }

  async start(signal) {
    await this.ready(signal);
    this.monitor();
    this.pipe.connect();
  }

  async run(input, signal) {
    await this.ready(signal);
    const task = input.action === this.name ? { action: 'tree', target: this.target } : input;
    const result = await this.pipe.send(this.owner, this.target, task);
    this.check(signal);
    if (typeof result.error === 'string') throw new ToolError(result.error);
    if (typeof result.text !== 'string') throw new ToolError('invalid shared tab response');
    const prefix = task.action === 'tree' || task.action === 'follow' ? 'TARGET ' + this.target + '\n' : '';
    return { content: [{ type: 'text', text: prefix + result.text }] };
  }
}
