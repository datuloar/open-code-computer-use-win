import { randomUUID } from 'node:crypto';
import { backgroundCli, isTabStart, tabOrigin } from './background.js';
import { TabSession } from './tab-session.js';
import { checkTabControl } from './tab-mac-guard.js';

export class MacTab {
  constructor(action,url) {
    if (!isTabStart(action)) throw Error('Expected chrome_tab or edge_tab');
    this.origin = tabOrigin(url);
    this.session = new TabSession(action, url, undefined, {
      ready: () => this.busy ? 'READY' : 'STOP',
      check: () => {
        checkTabControl(!this.busy);
        if (this.closed) throw Error('Shared tab session closed');
      },
      release: () => {}
    });
  }

  label() { return this.origin; }

  async run({action,signal,indicatorPID,url,...args}) {
    if (this.busy) throw Error('Shared tab busy');
    this.busy = true;
    const abort = () => this.close().catch(() => {});
    signal?.addEventListener('abort',abort,{once:true});
    try {
      signal?.throwIfAborted();
      if (!Number.isSafeInteger(indicatorPID) || indicatorPID < 2) throw Error('Missing shared tab indicator');
      const tab = this.session;
      if (isTabStart(action)) {
        if (action !== tab.name || this.pid || tabOrigin(url) !== this.origin || Object.keys(args).length)
          throw Error('Unexpected shared tab start');
        this.pid = indicatorPID;
        tab.owner = [process.pid,this.pid,randomUUID()].join(':');
        await tab.start(signal);
      } else if (url !== undefined || this.pid !== indicatorPID) {
        throw Error('Shared tab indicator or origin changed');
      }
      const task = isTabStart(action) ? {action:'tree',target:tab.target} : {...args,action,target:tab.target};
      backgroundCli(task);
      const result = await tab.run(task,signal);
      return {text:result.content[0].text.replace(/^TARGET [^\n]+\n/,'')};
    } catch (error) {
      await this.close();
      throw error;
    } finally {
      this.busy = false;
      signal?.removeEventListener('abort',abort);
    }
  }

  async close() {
    this.closed = true;
    await this.session.close();
  }
}
