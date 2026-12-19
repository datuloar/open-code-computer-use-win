import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { root, sleep } from '../src/backend.js';
import { MacPipe } from '../src/mac-browser.js';
import { ChromiumPipe } from '../src/chromium-pipe.js';
import { extensionId, offeredTab } from '../src/tab-protocol.js';

class ExtensionFixture extends (process.platform === 'darwin' ? MacPipe : ChromiumPipe) {
  executable() {
    if (this.engine === 'edge' && process.env.OCU_TEST_EDGE_APP)
      return join(process.env.OCU_TEST_EDGE_APP, 'Contents/MacOS/Microsoft Edge');
    return super.executable();
  }

  launchOptions() {
    if (process.platform === 'darwin') {
      const file = 'win.opencode.computer_use.json';
      const folder = join(this.profile, 'NativeMessagingHosts');
      mkdirSync(folder, {mode:0o700});
      const vendor = this.engine === 'chrome' ? 'Google/Chrome' : 'Microsoft Edge';
      copyFileSync(join(homedir(), 'Library/Application Support', vendor, 'NativeMessagingHosts', file), join(folder, file));
    }
    return ['--enable-unsafe-extension-debugging', ...super.launchOptions().filter(x => x !== '--disable-extensions')];
  }
}

export function tabFixture(app, beforeSwitch) {
  const b = new ExtensionFixture();
  b.engine = app;
  async function until(test, label) {
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      if (await test()) return;
      await sleep(100);
    }
    throw Error('timed out waiting for ' + label);
  }
  const evaluate = async (sid, expression) => (await b.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  }, sid)).result.value;
  const activate = targetId => b.send('Target.activateTarget', { targetId });
  const pages = async () => (await b.send('Target.getTargets')).targetInfos.filter(t => t.type === 'page');
  let front, badge, workerId;
  async function share(url, existing) {
    const origin = new URL(url).origin;
    const { targetId } = existing || await b.send('Target.createTarget', { url });
    const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
    await b.send('Page.enable', {}, sessionId);
    await b.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.fixtureFocus = document.hidden ? 0 : 1;document.addEventListener("visibilitychange",()=>{if(!document.hidden)window.fixtureFocus++})',
    }, sessionId);
    const read = expression => evaluate(sessionId, expression);
    await until(() => read('location.origin === ' + JSON.stringify(origin) + ' && document.readyState === "complete" && !document.hidden'), 'visible page');
    const tabs = (await b.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos;
    const href = await read('location.href');
    const matching = tabs.filter(t => t.type === 'tab' && t.url === href);
    assert.equal(matching.length, 1);
    await b.send('Extensions.triggerAction', { id: extensionId, targetId: matching[0].targetId });
    await until(async () => await badge() === 'WAIT', 'toolbar grant');
    if (beforeSwitch) await beforeSwitch(origin);
    await activate(front);
    await until(async () => {
      const status = await badge();
      if (status === '!') throw Error(await evaluate(workerId, 'chrome.action.getTitle({})'));
      return status === 'ON';
    }, 'armed native host');
    await evaluate(workerId, 'globalThis.fixtureActivations=0;globalThis.fixtureCreated=0');
    await until(() => read('document.hidden && !document.hasFocus()'), 'inactive shared document');
    await read('window.fixtureFocus = 0;document.addEventListener("visibilitychange",()=>{if(!document.hidden)window.fixtureFocus++})');
    assert(offeredTab(app, origin));
    return { targetId, read, origin };
  }
  async function open() {
    const product = (await b.start(app)).product;
    front = (await pages()).find(t => t.url === 'about:blank').targetId;
    const { id } = await b.send('Extensions.loadUnpacked', { path: join(root, 'src', 'extension') });
    assert.equal(id, extensionId);
    let worker;
    await until(async () => worker = (await b.send('Target.getTargets')).targetInfos.find(t =>
      t.type === 'service_worker' && t.url === 'chrome-extension://' + extensionId + '/worker.js'), 'extension worker');
    workerId = (await b.send('Target.attachToTarget', { targetId: worker.targetId, flatten: true })).sessionId;
    await evaluate(workerId, 'chrome.tabs.onActivated.addListener(()=>globalThis.fixtureActivations++);chrome.tabs.onCreated.addListener(()=>globalThis.fixtureCreated++)');
    badge = () => evaluate(workerId, 'chrome.action.getBadgeText({})');
    return product;
  }
  const unchanged = () => evaluate(workerId, 'globalThis.fixtureActivations===0 && globalThis.fixtureCreated===0');
  return { open, share, activate, until, unchanged, badge: () => badge(), close: () => b.close() };
}
