import { webControls } from './web-controls.js';
import { tabActions, withinOrigin, resolveLink } from './tab-policy.js';

const title = 'Share this tab and same-site links with your agent. Switch tabs to start.';
const host = 'win.opencode.computer_use';
let current;

function badge(text, message, color = '#165D48') {
  chrome.action.setBadgeBackgroundColor({ color }).catch(() => {});
  chrome.action.setBadgeText({ text }).catch(() => {});
  chrome.action.setTitle({ title: message }).catch(() => {});
}

function release(s, reason) {
  if (!s || s !== current) return;
  current = undefined;
  clearTimeout(s.timer);
  s.port?.disconnect();
  if (s.doc) chrome.scripting.executeScript({
    target: { tabId: s.id, documentIds: [s.doc] }, world: 'ISOLATED',
    func: key => {
      if (globalThis.openCodeWindow?.key === key) globalThis.openCodeWindow.cleanup();
    }, args: [s.key],
  }).catch(() => {});
  badge(reason ? '!' : '', reason || title, '#A32A21');
}

function bound(s, tab) {
  return s === current && tab.id === s.id && tab.windowId === s.window && !tab.incognito &&
    !tab.discarded && !tab.frozen && withinOrigin(tab.url, s.origin);
}

function check(s, tab) {
  return bound(s, tab) && !tab.pendingUrl && tab.url === s.url;
}

async function bindDocument(s, url, initial) {
  const key = crypto.randomUUID();
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId: s.id, frameIds: [0] }, world: 'ISOLATED', injectImmediately: !initial,
    func: (origin, href, key, initial, previous) => {
      if (window !== window.top || location.origin !== origin || location.href !== href || document.prerendering ||
          (!initial && (!document.hidden || document.hasFocus()))) return false;
      if (!initial && (document.readyState === 'loading' || window.navigation?.transition)) return 'loading';
      const retained = !initial && globalThis.openCodeWindow?.key === previous;
      globalThis.openCodeWindow?.cleanup?.();
      const cleanup = () => {
        if (globalThis.openCodeWindow?.key === key) globalThis.openCodeWindow = undefined;
        window.removeEventListener('pagehide', cleanup);
        document.removeEventListener('visibilitychange', visible);
      };
      const visible = () => { if (!document.hidden) cleanup(); };
      globalThis.openCodeWindow = { key, cleanup, byId: new Map(), nodes: new WeakMap() };
      window.addEventListener('pagehide', cleanup, { once: true });
      document.addEventListener('visibilitychange', visible);
      return { retained };
    }, args: [s.origin, url, key, initial, s.key ?? null],
  });
  if (s !== current || !frame?.result || !frame.documentId || frame.frameId !== 0) return false;
  if (frame.result === 'loading') return 'loading';
  if (!initial && frame.documentId === s.doc && !frame.result.retained) return false;
  s.doc = frame.documentId;
  s.key = key;
  s.url = url;
  return true;
}

async function execute(s, task, until, destination = null) {
  const tab = await chrome.tabs.get(s.id);
  if (!check(s, tab) || tab.active || Date.now() >= until || !Number.isFinite(until)) return;
  const results = await chrome.scripting.executeScript({
    target: { tabId: s.id, documentIds: [s.doc] }, world: 'ISOLATED',
    injectImmediately: true, func: webControls, args: [task, { origin: s.origin, url: s.url, key: s.key, until, destination }],
  });
  if (s !== current || results.length !== 1 || results[0].documentId !== s.doc ||
      results[0].frameId !== 0 || !results[0].result || results[0].result.revoked) return;
  return results[0].result;
}

async function follow(s, message, candidate) {
  const href = resolveLink(candidate);
  if (!href) return { error: 'cannot verify a single link destination without running page code' };
  if (!withinOrigin(href, s.origin)) return { error: 'follow requires a link on the exact shared origin' };
  if (href === s.url) return { error: 'this link already points to the current page' };
  const deadline = Date.now() + 12000;
  s.next = href;
  const sent = await execute(s, message.task, message.until, href);
  if (!sent?.started) {
    s.next = null;
    return sent?.error ? sent : undefined;
  }
  while (s === current && Date.now() < deadline) {
    const tab = await chrome.tabs.get(s.id);
    if (!bound(s, tab) || tab.active || (tab.pendingUrl && tab.pendingUrl !== href) ||
        (tab.url !== s.url && tab.url !== href)) return;
    if (tab.url === href && !tab.pendingUrl) {
      const ready = await bindDocument(s, href, false);
      if (!ready) return;
      if (ready === true) {
        const tree = await execute(s, { action: 'tree' }, deadline);
        if (!tree?.text || s !== current) return;
        s.next = null;
        return { text: 'FOLLOWED\n' + tree.text };
      }
    }
    await new Promise(resolve => setTimeout(resolve, 75));
  }
}

async function command(s, message) {
  if (s !== current) return;
  if (message.ready) {
    badge('ON', 'One tab shared with your agent. Return to it or click here to stop.');
    return;
  }
  if (message.stop) return release(s);
  if (!s.armed || s.busy || !Number.isSafeInteger(message.id) || !tabActions.has(message.task?.action))
    return release(s);
  s.busy = true;
  try {
    badge('RUN', 'Your agent is working in a background tab. Click to stop.');
    let result = await execute(s, message.task, message.until);
    if (message.task.action === 'follow' && result?.candidate)
      result = await follow(s, message, result.candidate);
    if (s !== current || (!result?.text && !result?.error)) return release(s);
    s.port.postMessage({ id: message.id, result: { text: result.text, error: result.error } });
  } catch {
    release(s);
  } finally { s.busy = false; }
}

async function update(s) {
  try {
    const tab = await chrome.tabs.get(s.id);
    if (!check(s, tab)) return release(s);
    if (tab.active) {
      if (s.armed) release(s);
      return;
    }
    if (!s.doc || s.armed) return;
    s.armed = true;
    const port = s.port;
    port.postMessage({ browser: /\bEdg\//.test(navigator.userAgent) ? 'edge' : 'chrome', origin: s.origin });
  } catch { release(s); }
}

chrome.action.onClicked.addListener(async tab => {
  if (current) return release(current);
  if (!tab.active || tab.incognito || !tab.url || !/^https?:\/\//.test(tab.url) || tab.pendingUrl)
    return badge('!', 'Choose a loaded HTTPS page, then click again.', '#A32A21');
  const url = new URL(tab.url);
  if (!withinOrigin(tab.url, url.origin) || (url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
    return badge('!', 'Choose an HTTPS page without embedded credentials.', '#A32A21');
  const s = current = { id: tab.id, window: tab.windowId, origin: url.origin, url: url.href };
  s.timer = setTimeout(() => release(s), 10 * 60 * 1000);
  badge('WAIT', 'Switch to another tab in this window. Click again to cancel.', '#7B4B07');
  try {
    const port = s.port = chrome.runtime.connectNative(host);
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      const installer = navigator.platform.startsWith('Mac') ? 'node install-tabs-mac.mjs install' : 'install-tabs.ps1';
      release(s, error && !s.connected ? 'Tab host unavailable. Run ' + installer + ' and share again.' : '');
    });
    port.onMessage.addListener(msg => {
      if (msg.ready) s.connected = true;
      command(s, msg);
    });
    if (!await bindDocument(s, s.url, true)) return release(s);
    await update(s);
  } catch { release(s, 'Cannot share this page. Check site access and the native host.'); }
});

chrome.tabs.onActivated.addListener(info => {
  const s = current;
  if (!s || info.windowId !== s.window) return;
  if (!s.armed) update(s);
  else if (info.tabId === s.id) release(s);
});
chrome.tabs.onUpdated.addListener((id, change) => {
  const s = current;
  if (!s || s.id !== id) return;
  if (change.discarded || change.frozen || (change.url && change.url !== s.next) ||
      (!s.next && change.status === 'loading')) release(s);
});
chrome.tabs.onRemoved.addListener(id => { if (current?.id === id) release(current); });
chrome.tabs.onDetached.addListener(id => { if (current?.id === id) release(current); });
chrome.tabs.onReplaced.addListener((id, old) => { if (current?.id === old) release(current); });
