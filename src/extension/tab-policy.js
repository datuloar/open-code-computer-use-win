export const tabActions = new Set([
  'tree', 'inspect', 'set', 'append', 'select', 'toggle', 'invoke', 'scroll', 'expand', 'collapse', 'follow',
]);

export function withinOrigin(href, origin) {
  if (typeof href !== 'string' || href.length > 8192) return false;
  try {
    const url = new URL(href);
    return ['https:', 'http:'].includes(url.protocol) && url.origin === origin &&
      !url.username && !url.password && url.href === href;
  } catch { return false; }
}

export function resolveLink({ href, script, base }) {
  if (typeof base !== 'string' || base.length > 8192) return;
  let value = href;
  if (script !== null) {
    if (typeof script !== 'string' || script.length > 8192 || /[\\\u0000-\u001f\u007f\u2028\u2029]/.test(script)) return;
    const body = script.trim().replace(/^javascript:\s*/i, '').replace(/;\s*return\s+false\s*;?$/, '').replace(/;$/, '').trim();
    const direct = /^(?:(?:window|document)\.)?location(?:\.href)?\s*=\s*(["'])([^"']+)\1$/.exec(body);
    const assign = /^(?:(?:window|document)\.)?location\.(?:assign|replace)\s*\(\s*(["'])([^"']+)\1\s*\)$/.exec(body);
    const open = /^(?:window\.)?open\s*\(\s*(["'])([^"']+)\1(?:\s*,\s*(["'])_(?:blank|self)\3(?:\s*,\s*(["'])noopener\4)?)?\s*\)$/.exec(body);
    value = (direct || assign || open)?.[2];
  }
  if (typeof value !== 'string' || !value.trim() || value.length > 8192) return;
  try {
    const url = new URL(value, base);
    if (script !== null && href && new URL(href, base).href !== url.href) return;
    return url.href;
  } catch { return; }
}
