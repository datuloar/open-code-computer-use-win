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

export function samePage(a, b) {
  return a.split('#')[0] === b.split('#')[0];
}
