import { webControls } from './web-controls.js';

const title = 'Share this tab with OpenCode, then switch tabs';
const host = 'win.opencode.computer_use';
const allowed = new Set(['tree', 'inspect', 'set', 'append', 'select', 'toggle', 'invoke', 'scroll', 'expand', 'collapse']);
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
      if (globalThis.openCodeWindow?.key === key) globalThis.openCodeWindow = undefined;
    }, args: [s.key],
  }).catch(() => {});
  badge(reason ? '!' : '', reason || title, '#A32A21');
}

function check(s, tab) {
  return s === current && tab.id === s.id && !tab.incognito && !tab.discarded && !tab.frozen &&
    !tab.pendingUrl && tab.url && new URL(tab.url).origin === s.origin;
}

async function command(s, message) {
  if (s !== current) return;
  if (message.ready) {
    badge('ON', 'One tab shared with OpenCode. Return to it or click here to stop.');
    return;
  }
  if (message.stop) return release(s);
  if (!s.armed || s.busy || !Number.isSafeInteger(message.id) || !allowed.has(message.task?.action))
    return release(s);
  s.busy = true;
  try {
    const tab = await chrome.tabs.get(s.id);
    if (!check(s, tab) || tab.active || Date.now() >= message.until || !Number.isFinite(message.until))
      return release(s);
    badge('RUN', 'OpenCode is working in a background tab. Click to stop.');
    const results = await chrome.scripting.executeScript({
      target: { tabId: s.id, documentIds: [s.doc] }, world: 'ISOLATED',
      func: webControls, args: [message.task, { origin: s.origin, key: s.key, until: message.until }],
    });
    if (s !== current) return;
    if (results.length !== 1 || results[0].documentId !== s.doc || !results[0].result || results[0].result.revoked)
      return release(s);
    s.port.postMessage({ id: message.id, result: results[0].result });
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
  if (url.username || url.password || (url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
    return badge('!', 'Choose an HTTPS page without embedded credentials.', '#A32A21');
  const s = current = { id: tab.id, window: tab.windowId, origin: url.origin, key: crypto.randomUUID() };
  s.timer = setTimeout(() => release(s), 10 * 60 * 1000);
  badge('WAIT', 'Switch to another tab in this window. Click again to cancel.', '#7B4B07');
  try {
    const port = s.port = chrome.runtime.connectNative(host);
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      release(s, error && !s.connected ? 'OpenCode host unavailable. Run install-tabs.ps1 and share again.' : '');
    });
    port.onMessage.addListener(msg => {
      if (msg.ready) s.connected = true;
      command(s, msg);
    });
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: s.id, frameIds: [0] }, world: 'ISOLATED',
      func: (origin, key) => {
        if (window !== window.top || location.origin !== origin || document.prerendering) return false;
        globalThis.openCodeWindow = { key, byId: new Map(), nodes: new WeakMap() };
        const revoke = () => {
          if (globalThis.openCodeWindow?.key === key) globalThis.openCodeWindow = undefined;
        };
        window.addEventListener('pagehide', revoke, { once: true });
        document.addEventListener('visibilitychange', function visible() {
          if (!document.hidden) {
            revoke();
            document.removeEventListener('visibilitychange', visible);
          }
        });
        return true;
      }, args: [s.origin, s.key],
    });
    if (!frame?.result || !frame.documentId) return release(s);
    s.doc = frame.documentId;
    await update(s);
  } catch { release(s, 'Cannot share this page. Check site access and the native host.'); }
});

chrome.tabs.onActivated.addListener(info => {
  const s = current;
  if (!s || info.windowId !== s.window) return;
  if (info.tabId === s.id && s.armed) release(s);
  else update(s);
});
chrome.tabs.onUpdated.addListener((id, change) => {
  if (current?.id === id && (change.status === 'loading' || change.discarded || change.frozen || change.url))
    release(current);
});
chrome.tabs.onRemoved.addListener(id => { if (current?.id === id) release(current); });
chrome.tabs.onDetached.addListener(id => { if (current?.id === id) release(current); });
chrome.tabs.onReplaced.addListener((id, old) => { if (current?.id === old) release(current); });
