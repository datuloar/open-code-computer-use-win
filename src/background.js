import { ToolError } from './tool-error.js';
import { tabActions } from './extension/tab-policy.js';

const reads = new Set(['bind', 'tree', 'inspect', 'capture', 'sessions', 'capacity']);
export const isTabStart = action => action === 'edge_tab' || action === 'chrome_tab';
export const isBrowserStart = action => action === 'edge' || action === 'chrome' || isTabStart(action);
export const isBrowserTarget = target => typeof target === 'string' && /^(edge|chrome)(_tab)?:[a-f0-9]{32}$/.test(target);

export function tabOrigin(input) {
  const url = new URL(browserUrl(input));
  if ((url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) ||
      url.href !== url.origin + '/' || !/^https?:\/\/[^/?#@\s\\]+\/?$/i.test(input))
    throw new ToolError('use only the shared HTTPS origin, without a path, query or login');
  return url.origin;
}

export function browserUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new ToolError('a complete HTTP or HTTPS URL is required'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || input.length > 4096)
    throw new ToolError('use an HTTP or HTTPS URL without embedded credentials');
  return url.href;
}

const fields = {
  sessions: [],
  capacity: ['jobs'],
  edge: ['url', 'resource', 'query'],
  chrome: ['url', 'resource', 'query'],
  edge_tab: ['url'],
  chrome_tab: ['url'],
  navigate: ['target', 'url', 'query'],
  bind: ['pid', 'window', 'depth'],
  tree: ['target', 'depth', 'query', 'offset'],
  capture: ['target'],
  inspect: ['target', 'ref'],
  invoke: ['target', 'ref'],
  follow: ['target', 'ref'],
  set: ['target', 'ref', 'value'],
  append: ['target', 'ref', 'value'],
  toggle: ['target', 'ref'],
  select: ['target', 'ref', 'value'],
  expand: ['target', 'ref'],
  collapse: ['target', 'ref'],
  scroll: ['target', 'ref', 'value'],
  key: ['target', 'ref', 'value'],
  click: ['target', 'frame', 'x', 'y'],
  drag: ['target', 'frame', 'x', 'y', 'to_x', 'to_y'],
};
const numbers = { pid: [1, 2147483647], jobs: [0, 2147483647], depth: [1, 20], offset: [0, 2999],
  x: [0, 32767], y: [0, 32767], to_x: [0, 32767], to_y: [0, 32767] };
const keys = ['Enter', 'Tab', 'Space', 'Escape', 'PageUp', 'PageDown', 'End', 'Home', 'Left', 'Up', 'Right', 'Down'];
export const backgroundActions = Object.keys(fields);
export const backgroundWrites = (action) => !reads.has(action);

export function checkTarget(target) {
  if (isBrowserTarget(target)) return target;
  if (typeof target !== 'string' || !/^-?[1-9]\d{0,18}:[1-9]\d{0,9}:[1-9]\d{0,18}$/.test(target))
    throw new ToolError('use the complete target from background bind');
  return target;
}

export function checkReference(ref) {
  if (typeof ref !== 'string' || !/^(?:[1-9]\d?|1[01]\d|120)-(?:[1-9]|1\d|20)-[a-f0-9]{16}$/.test(ref))
    throw new ToolError('use one complete ref from a numbered tree');
  return ref;
}

export function parseBackground([action, ...args]) {
  if (!Object.hasOwn(fields, action)) throw new ToolError('unknown background action');
  const input = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].slice(2).replaceAll('-', '_');
    if (!args[i].startsWith('--') || !fields[action].includes(name) || Object.hasOwn(input, name))
      throw new ToolError('unexpected or duplicate background flag ' + args[i]);
    const value = args[i + 1];
    if (typeof value !== 'string' || (name !== 'value' && !value.trim())) throw new ToolError(name + ' needs a value');
    if (numbers[name]) {
      const [min, max] = numbers[name];
      if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw new ToolError(name + ' is out of range');
    }
    input[name] = value;
  }
  for (const name of fields[action]) {
    if (action === 'select' && name === 'value') continue;
    if (!['window', 'depth', 'resource', 'query', 'offset', 'jobs'].includes(name) && !Object.hasOwn(input, name))
      throw new ToolError(action + ' requires ' + name);
  }
  if (input.target) checkTarget(input.target);
  if ((input.query !== undefined || input.offset !== undefined) && input.target &&
      (!isBrowserTarget(input.target) || input.target.includes('_tab:')))
    throw new ToolError('query and offset require an isolated browser');
  if (input.query?.length > 100 || input.query?.includes('\0'))
    throw new ToolError('query must fit 100 characters without NUL');
  if (input.resource && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(input.resource))
    throw new ToolError('resource needs 1-64 lowercase letters, digits, hyphens or underscores');
  if (input.url) browserUrl(input.url);
  if (isTabStart(action)) tabOrigin(input.url);
  if (action === 'follow' && !input.target?.includes('_tab:'))
    throw new ToolError('follow requires a shared tab and a hyperlink ref');
  if (input.target?.includes('_tab:') && !tabActions.has(action))
    throw new ToolError('shared tabs allow only tree, inspect and supported ref actions');
  if (action === 'select' && Object.hasOwn(input, 'value') && (!isBrowserTarget(input.target) || !input.value.trim()))
    throw new ToolError('only browser lists accept a nonempty option label');
  if (action === 'navigate' && !isBrowserTarget(input.target)) throw new ToolError('navigate requires a browser session');
  if (input.ref) checkReference(input.ref);
  if (input.frame && !/^[0-9a-f]{24}$/.test(input.frame)) throw new ToolError('use the frame from capture');
  if (action === 'key' && !keys.includes(input.value)) throw new ToolError('key supports only ' + keys.join(', '));
  if (action === 'scroll' && !['up', 'down'].includes(input.value)) throw new ToolError('scroll value must be up or down');
  if (input.value?.length > 2000 || input.value?.includes('\0')) throw new ToolError('value must fit 2000 characters without NUL');
  if (action === 'append' && !input.value) throw new ToolError('append requires nonempty text');
  const operands = [action, input.target, input.ref, input.value, input.pid, input.window, input.depth || '6',
    input.frame, input.x, input.y, input.to_x || '0', input.to_y || '0'].map((value) => value ?? '');
  return { action, target: input.target, operands, writes: backgroundWrites(action) };
}

export function backgroundCli({ action, ...args }) {
  const argv = [action, ...Object.entries(args).flatMap(([name, value]) => ['--' + name.replaceAll('_', '-'), String(value)])];
  parseBackground(argv);
  return ['background', ...argv];
}

export function backgroundImage(result) {
  const match = /^FRAME ([a-f0-9]{24}) (\d+x\d+) ([A-Za-z0-9+/]+=*)$/.exec(result);
  if (!match) throw new ToolError('invalid background image response');
  return { frame: match[1], size: match[2], data: match[3] };
}
