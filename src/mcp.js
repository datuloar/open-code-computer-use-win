import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  cursorMayBeHidden,
  humanStopSeconds,
  indicatorIsUp,
  indicatorMode,
  indicatorOwner,
  indicatorProcessAlive,
  indicatorReady,
  ps,
  requireIndicator,
  requestIndicatorStop,
  serveCommand,
  sleep,
  useHost,
} from './backend.js';
import { controlArgs, controlRole, findCommand, requireCommandAccess, touchPairArgs } from './commands.js';
import { backgroundActions, backgroundCli, backgroundImage, backgroundWrites, isBrowserStart, isBrowserTarget, isTabStart, parseBackground } from './background.js';
import { BrowserSession } from './browser-session.js';
import { windowDriver } from './window-team.js';
import { windowActions, windowFields, windowHelp } from './window-actions.js';
import { BrowserPool } from './browser-pool.js';
import { ControlLease, isolatedCall } from './control-lease.js';
import { TabSession } from './tab-session.js';
import { BackendHost } from './host.js';
import { ToolError } from './tool-error.js';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const MAX_WAIT_SECONDS = 30;
const BACKGROUND_ONLY = (process.env.OPENCODE_CU_BACKGROUND_ONLY ?? '0') !== '0';
const OWNER = process.env.OPENCODE_CU_OWNER || `mcp:${randomUUID()}`;
const pool = process.env.OPENCODE_CU_ROUTED === '1' ? new BrowserPool(OWNER) : null;
const native = pool && process.platform === 'win32' ? windowDriver() : null;
const requests = new Map();
let activeRequest = null;
let runningHost = null;
let closing = false;
let browser = null;

async function stopOwnedIndicator() {
  const deadline = Date.now() + 2000;
  let observed = indicatorOwner() === OWNER;
  while (Date.now() < deadline) {
    observed = requestIndicatorStop(OWNER) || observed;
    if (observed && indicatorOwner() !== OWNER) return;
    await sleep(50);
  }
}

const INSTRUCTIONS =
  'For concurrent work use background bind with pid, edge/chrome with url for a temporary browser or edge_tab/chrome_tab with the exact HTTPS origin of a user-shared tab. Use follow with a same-origin hyperlink ref, keep the target and use the fresh refs. Never fall back to foreground input. ' +
  'For visible Windows turns use one full MCP client per worker. Start indicator with agent A-F, reobserve, tap or click, verify and stop before the next worker starts. ' +
  'Windows desktop control. Use physical screen pixels. Read first. ui_tree/find list controls, ' +
  'read_text is OCR; see gives local visual answers as text even to non-vision models. Act with tap ' +
  '(by name) or click (by point), then read again to verify. Input tools start the on-screen ' +
  'indicator by themselves. Call indicator with action="stop" after each desktop interaction, ' +
  'before shell work, lengthy reasoning or a reply, including on failure. The next input starts a new countdown. ' +
  'If the human pressed ESC, stop and ask them before continuing.';

const region = {
  x: { type: 'integer' },
  y: { type: 'integer' },
  width: { type: 'integer', minimum: 1 },
  height: { type: 'integer', minimum: 1 },
};

const target = {
  window: { type: 'string', description: 'Title substring' },
  pid: { type: 'integer' },
};

const pin = { pid: { type: 'integer' } };
const point = {
  x: { type: 'integer' },
  y: { type: 'integer' },
};

const role = { role: { type: 'string' } };
const control = { text: { type: 'string' }, ref: { type: 'string' }, ...target, ...role };
const roleArgs = (args) => args.role === undefined ? [] : ['--role', controlRole(args.role)];

function schema(properties, required = []) {
  return { type: 'object', properties, required, additionalProperties: false };
}

function round(value, name = 'value') {
  const number = typeof value === 'string' && value.trim() === '' ? Number.NaN : Number(value);
  if (!Number.isFinite(number)) throw new ToolError(`${name} must be a number, got ${JSON.stringify(value)}`);
  return String(Math.round(number));
}

function regionArgs(args, flag) {
  const values = [args.x, args.y, args.width, args.height];
  if (values.every((value) => value === undefined)) return [];
  if (values.some((value) => value === undefined)) {
    throw new ToolError('a region needs all four of x, y, width and height');
  }
  return [flag, ...values.map((value, index) => round(value, ['x', 'y', 'width', 'height'][index]))];
}

function targetArgs(args) {
  if (args.window !== undefined && args.pid !== undefined) {
    throw new ToolError('pass window or pid, not both');
  }
  if (args.window !== undefined) return ['--title', String(args.window)];
  if (args.pid !== undefined) return ['--pid', round(args.pid, 'pid')];
  return [];
}

function controlCli(action, args) {
  if ((args.text === undefined) === (args.ref === undefined)) throw new ToolError('pass exactly one of text or ref');
  const selector = args.ref === undefined ? [args.text] : ['--ref', args.ref];
  const flags = [...selector, ...targetArgs(args), ...roleArgs(args)];
  controlArgs(flags);
  return [action, ...flags];
}

export const TOOLS = [
  {
    name: 'background',
    description: 'Bind inactive pid. edge/chrome + url + optional resource lock. Filter labels with query, page with offset. Shared tab follow by ref. capacity + jobs sizes teams.' + (native ? ' For parallel bind: ' + windowHelp : ''),
    inputSchema: schema({
      action: { type: 'string', enum: native ? windowActions : backgroundActions }, ...target, target: { type: 'string' },
      ...(native ? { parallel: { type: 'boolean' }, ...windowFields } : {}),
      url: { type: 'string', maxLength: 4096 }, resource: { type: 'string' },
      jobs: { type: 'integer', minimum: 0, maximum: 2147483647 },
      query: { type: 'string', maxLength: 100 }, offset: { type: 'integer', minimum: 0, maximum: 2999 },
      ref: { type: 'string' }, value: { type: 'string', maxLength: 2000 }, depth: { type: 'integer', minimum: 1, maximum: 20 },
      frame: { type: 'string' }, ...point, to_x: { type: 'integer' }, to_y: { type: 'integer' },
    }, ['action']),
    gated: (args) => backgroundWrites(args?.action),
    cli: backgroundCli,
  },
  {
    name: 'see',
    description: 'Ask local vision about a region.',
    inputSchema: schema({ question: { type: 'string', maxLength: 2000 }, ...region }, ['question']),
    cli: (args) => ['see', args.question, ...regionArgs(args, '--region')],
  },
  {
    name: 'ui_tree',
    description: 'UIA controls and points. Use numbered for refs.',
    inputSchema: schema({
      ...target,
      numbered: { type: 'boolean' },
      depth: { type: 'integer', minimum: 1, maximum: 20, description: 'tree depth, default 6; web pages need 10-14' },
    }),
    cli: (args) => ['tree', ...targetArgs(args), ...(args.depth ? ['--depth', round(args.depth, 'depth')] : []),
      ...(args.numbered ? ['--numbered'] : [])],
  },
  {
    name: 'find',
    description: 'Find by name/id. Use details for one control value and state.',
    inputSchema: schema({ text: { type: 'string' }, ...target, ...role, details: { type: 'boolean' },
      max_chars: { type: 'integer', minimum: 1, maximum: 2000 } }, ['text']),
    cli: (args) => {
      if (args.max_chars !== undefined && !args.details) throw new ToolError('max_chars requires details: true');
      return [args.details ? 'inspect' : 'find', args.text, ...targetArgs(args), ...roleArgs(args),
        ...(args.max_chars !== undefined ? ['--max-chars', String(args.max_chars)] : [])];
    },
  },
  {
    name: 'tap',
    description: 'Click by name or full ref. invoke uses UIA on a visible button. Verify before retry.',
    inputSchema: schema({ ...control, method: { type: 'string', enum: ['click', 'invoke'] } }),
    gated: true,
    cli: (args) => controlCli(args.method === 'invoke' ? 'invoke' : 'tap', args),
  },
  {
    name: 'highlight',
    description: 'Highlight a control by text or ref without input.',
    inputSchema: schema(control),
    cli: (args) => controlCli('highlight', args),
  },
  {
    name: 'read_text',
    description: 'Cropped Windows OCR with points.',
    inputSchema: schema({ ...region, lang: { type: 'string', description: 'en-US, ru, ...; default user language' } }),
    cli: (args) => ['read', ...regionArgs(args, '--region'), ...(args.lang ? ['--lang', String(args.lang)] : [])],
  },
  {
    name: 'screenshot',
    description: 'Return a PNG and path. Prefer a small screen region.',
    inputSchema: schema(region),
    image: true,
    cli: (args) => ['shot', ...regionArgs(args, '--region')],
  },
  {
    name: 'click',
    description: 'Click fresh coordinates. Prefer tap by name.',
    inputSchema: schema(
      { ...point, ...pin, button: { type: 'string', enum: ['left', 'right', 'middle', 'double', 'triple'] } },
      ['x', 'y'],
    ),
    gated: true,
    cli: (args) => ['click', round(args.x, 'x'), round(args.y, 'y'), args.button ?? 'left'],
  },
  {
    name: 'move',
    description: 'Hover at a point.',
    inputSchema: schema(point, ['x', 'y']),
    gated: true,
    cli: (args) => ['move', round(args.x, 'x'), round(args.y, 'y')],
  },
  {
    name: 'drag',
    description: 'Drag between observed points.',
    inputSchema: schema(
      { ...point, ...pin, to_x: { type: 'integer' }, to_y: { type: 'integer' } },
      ['x', 'y', 'to_x', 'to_y'],
    ),
    gated: true,
    cli: (args) => ['drag', round(args.x, 'x'), round(args.y, 'y'), round(args.to_x, 'to_x'), round(args.to_y, 'to_y')],
  },
  {
    name: 'touch_pair',
    description: 'Two foreground strokes: "target frame x y x y ..." (2-32 local points). One canvas needs the same frame and boxes 12px apart. Verify both.',
    inputSchema: schema({ a: { type: 'string' }, b: { type: 'string' } }, ['a', 'b']),
    gated: true,
    cli: ({ a, b }) => ['touch-pair', ...touchPairArgs(a, b)],
  },
  {
    name: 'scroll',
    description: 'Scroll by notches. Negative moves down or right.',
    inputSchema: schema(
      { notches: { type: 'integer' }, ...point, horizontal: { type: 'boolean' } },
      ['notches'],
    ),
    gated: true,
    cli: (args) => {
      const notches = Number(round(args.notches, 'notches'));
      if (notches === 0) throw new ToolError('notches must not be zero');
      const at = args.x === undefined || args.y === undefined ? [] : [round(args.x, 'x'), round(args.y, 'y')];
      return ['wheel', String(notches * 120), ...at, ...(args.horizontal ? ['--horizontal'] : [])];
    },
  },
  {
    name: 'type',
    description: 'Type into focus. Newline sends Enter. Check partial text before retrying.',
    inputSchema: schema({ ...pin, text: { type: 'string', maxLength: 2000 } }, ['text']),
    gated: true,
    cli: (args) => ['type', String(args.text)],
  },
  {
    name: 'press',
    description: 'Press a key or chord, e.g. Enter or ctrl+l.',
    inputSchema: schema({ ...pin, keys: { type: 'string' } }, ['keys']),
    gated: true,
    cli: (args) => {
      const keys = String(args.keys).trim();
      return keys.includes('+') && keys.length > 1 ? ['keys', keys] : ['key', keys];
    },
  },
  {
    name: 'windows',
    description: 'Visible windows with pid, title and rectangle.',
    inputSchema: schema({}),
    cli: () => ['windows', '--json'],
  },
  {
    name: 'focus',
    description: 'Focus a window and verify focus.',
    gated: true,
    inputSchema: schema(target),
    cli: (args) => {
      if (args.window !== undefined && args.pid === undefined) return ['focus', '--title', String(args.window)];
      if (args.pid !== undefined && args.window === undefined) return ['focus', round(args.pid, 'pid')];
      throw new ToolError('pass exactly one of window or pid');
    },
  },
  {
    name: 'wait',
    description: 'Delay or poll a named control with text and state. No input.',
    inputSchema: schema({ seconds: { type: 'number', minimum: 0, maximum: MAX_WAIT_SECONDS }, ...target, ...role,
      text: { type: 'string' }, state: { type: 'string', enum: ['exists', 'enabled'] } }, ['seconds']),
    local: async (args, signal) => {
      if (args.text !== undefined)
        return runCli(['wait-control', args.text, ...targetArgs(args), ...roleArgs(args), '--seconds', String(args.seconds),
          ...(args.state ? ['--state', args.state] : [])], signal);
      if (args.window !== undefined || args.pid !== undefined || args.state !== undefined || args.role !== undefined)
        throw new ToolError('a conditional wait requires text');
      const seconds = Math.max(0, Math.min(MAX_WAIT_SECONDS, Number(args.seconds) || 0));
      await delay(seconds * 1000, undefined, { signal });
      return `WAITED ${seconds}s`;
    },
  },
  {
    name: 'indicator',
    description: 'Auto-starts on input. Start with agent for visible turns. Stop before leaving.',
    inputSchema: schema(
      {
        action: { type: 'string', enum: ['start', 'stop'] },
        agent: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E', 'F'] },
        hide_cursor: { type: 'boolean', description: 'replace the pointer' },
      },
      ['action'],
    ),
    local: async (args) => {
      if (args.action === 'stop') {
        if (browser) await closeBrowser();
        if (indicatorIsUp() && indicatorOwner() !== OWNER) return 'NOT_OWNER (another client controls the active indicator)';
        return runCli(['overlay', '--stop']);
      }
      if (args.action !== 'start') throw new ToolError('action must be start or stop');
      refuseAfterHumanStop();
      if (args.agent && indicatorIsUp()) throw new ToolError('stop the previous turn before starting a labelled one');
      return startIndicator(Boolean(args.hide_cursor), undefined, args.agent);
    },
  },
];

let sink = null;

function captureConsole() {
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    console[level] = (...parts) => {
      if (sink) sink.push(parts.map((part) => (typeof part === 'string' ? part : String(part))).join(' '));
    };
  }
}

async function runCli(argv, signal, guard) {
  const [name, ...args] = argv;
  const command = findCommand(name);
  const previous = sink;
  sink = [];
  try {
    requireCommandAccess(command, args);
    await command.run(args, { signal, guard, mcp: true });
    return sink.join('\n').trim();
  } finally {
    sink = previous;
  }
}

function refuseAfterHumanStop() {
  const seconds = humanStopSeconds();
  if (Number.isFinite(seconds)) {
    throw new ToolError(
      `The human pressed ESC ${Math.round(seconds)}s ago to take the computer back. Do not continue ` +
        'with input. Only the user can run opencode-cu resume interactively to clear this stop.',
    );
  }
}

async function startIndicator(hideCursor, target, agent) {
  if (indicatorIsUp() && indicatorOwner() !== OWNER)
    throw new ToolError('another computer-use client owns the desktop; wait for it to stop');
  if (indicatorIsUp() && indicatorMode() !== (target ? 'background ' + target : 'drive'))
    throw new ToolError('stop the current indicator before switching modes or windows');
  refuseAfterHumanStop();
  return runCli(['overlay', ...(agent ? ['--agent', agent] : []), ...(target ? ['--background', target] : []), ...(hideCursor ? ['--hide-cursor'] : [])]);
}

async function ensureIndicator(target) {
  refuseAfterHumanStop();
  if (cursorMayBeHidden() && !indicatorProcessAlive()) await ps(['overlay', 'restore-cursor']);
  if (indicatorIsUp() && indicatorProcessAlive()) {
    if (indicatorOwner() !== OWNER) throw new ToolError('another computer-use client owns the desktop; wait for it to stop');
    const deadline = Date.now() + 35_000;
    while (!indicatorReady()) {
      refuseAfterHumanStop();
      if (!indicatorIsUp() || !indicatorProcessAlive()) throw new ToolError('the indicator stopped during the announcement');
      if (Date.now() >= deadline) throw new ToolError('the indicator did not finish the countdown');
      await sleep(50);
    }
    requireIndicator(target);
    return '';
  }
  refuseAfterHumanStop();
  return `${await startIndicator(false, target)}\n`;
}

export function isInputTool(tool, input) {
  return typeof tool?.gated === 'function' ? tool.gated(input) : Boolean(tool?.gated);
}

export function publishedTools(restricted = BACKGROUND_ONLY) {
  if (!restricted) return TOOLS;
  const stop = TOOLS.find((tool) => tool.name === 'indicator');
  return [...TOOLS.filter((tool) => ['windows', 'background'].includes(tool.name)),
    { ...stop, description: 'Stop background control.', inputSchema: schema({ action: { type: 'string', enum: ['stop'] } }, ['action']) }];
}

async function closeBrowser() {
  const active = browser;
  if (!active) return;
  try { await active.close(); }
  finally { if (browser === active) browser = null; }
}

async function browserTool(input, signal) {
  refuseAfterHumanStop();
  if (process.env.OPENCODE_CU_FIXTURE_PID) throw new ToolError('a browser is outside the desktop test fixture');
  const start = isBrowserStart(input.action);
  if (start) {
    if (indicatorIsUp() || browser) throw new ToolError('stop the previous session before starting a browser');
    browser = isTabStart(input.action) ? new TabSession(input.action, input.url, OWNER) : new BrowserSession(input.action, OWNER);
  } else if (!browser || input.target !== browser.target) {
    throw new ToolError('unknown browser session; start a new one or share the tab again');
  }
  const session = browser;
  const abort = () => { session.close().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    if (start) {
      await ensureIndicator(session.target);
      signal.throwIfAborted();
      await session.start(signal);
    }
    return await session.run(input, signal);
  } catch (error) {
    if (start || session.pipe.ended || session.closing || signal.aborted) {
      await closeBrowser();
      requestIndicatorStop(OWNER);
    }
    throw error;
  } finally { signal.removeEventListener('abort', abort); }
}

async function callTool(name, args, signal, lease) {
  const tool = publishedTools().find((entry) => entry.name === name);
  if (!tool) throw new ToolError(`unknown tool "${name}"`);
  const input = args === undefined ? {} : args;
  validateArguments(tool.inputSchema, input);
  signal?.throwIfAborted();
  if (native && name === 'background' && ['sessions', 'capacity'].includes(input.action) && input.parallel) {
    const { parallel, ...local } = input;
    backgroundCli(local);
    const value = input.action === 'capacity' ? await native.capacity(input.jobs) : native.status();
    return { content: [{ type: 'text', text: JSON.stringify(value) }] };
  }
  if (native && lease?.kind() === 'window') {
    if (name === 'indicator' && input.action === 'stop') return native.stop(lease);
    if (name !== 'background') throw new ToolError('only window-local actions are available');
    const { parallel, ...local } = input;
    if (local.action === 'bind' ? !parallel : parallel !== undefined) throw new ToolError('Use parallel only on bind');
    return native.run(lease, local, signal);
  }
  if (name === 'background' && ['sessions', 'capacity'].includes(input.action)) {
    backgroundCli(input);
    if (pool && input.action === 'capacity')
      return { content: [{ type: 'text', text: JSON.stringify(pool.capacity(Boolean(activeRequest), input.jobs)) }] };
    return { content: [{ type: 'text', text: pool ? pool.status() : 'Use opencode/mcp.js --team or the native OpenCode plugin for parallel browsers' }] };
  }
  if (pool && isolatedCall(name, input)) {
    backgroundCli(input);
    lease.require('web');
    return pool.run(lease, input, signal);
  }
  if (pool && name === 'indicator' && input.action === 'stop' && lease?.kind() === 'web')
    return pool.stop(lease);
  if (name === 'background' && indicatorIsUp() && indicatorOwner() !== OWNER)
    throw new ToolError('another computer-use client owns the desktop; wait for it to stop');
  if (indicatorIsUp() && indicatorMode().startsWith('background ') &&
      !(name === 'indicator' && input.action === 'stop') &&
      !(name === 'background' && indicatorMode() === 'background ' + input.target))
    throw new ToolError('another mode or target is blocked during background work; stop the indicator first');
  if (tool.local) return { content: [{ type: 'text', text: await tool.local(input, signal) }] };
  const argv = tool.cli(input);
  const gated = isInputTool(tool, input);
  const background = name === 'background' ? parseBackground(argv.slice(1)) : null;
  if (browser?.closing) await closeBrowser();
  if (background && (isBrowserStart(input.action) || isBrowserTarget(input.target)))
    return browserTool(input, signal);
  let guard;
  if (gated) {
    refuseAfterHumanStop();
    if (background) guard = await ps(['background-check', ...background.operands, ''], 15000);
    const pid = input.pid === undefined ? '' : String(input.pid);
    if (name === 'type' || name === 'press') guard = await ps(['keyboard-target', pid]);
    if (name === 'tap' && !indicatorReady()) guard = await ps(['control-target', ...controlArgs(argv.slice(1))]);
    if (name === 'click') guard = await ps(['point-target', argv[1], argv[2], pid]);
    if (name === 'touch_pair') guard = await ps(['touch-check', ...argv.slice(1)]);
    if (name === 'drag') guard = await ps(['drag-target', ...argv.slice(1), pid]);
    signal?.throwIfAborted();
  }
  lease?.require('desktop');
  const preface = gated ? await ensureIndicator(background?.target) : '';
  signal?.throwIfAborted();
  lease?.require('desktop');
  const text = `${preface}${await runCli(argv, signal, guard)}`.trim();
  signal?.throwIfAborted();
  if (background?.action === 'capture') {
    const image = backgroundImage(text);
    return { content: [{ type: 'text', text: `FRAME ${image.frame} ${image.size} window-local pixels` },
      { type: 'image', data: image.data, mimeType: 'image/png' }] };
  }
  const content = [{ type: 'text', text }];
  if (tool.image) {
    const saved = /^SAVED (.+) \d+ bytes$/m.exec(text);
    if (saved) content.push({ type: 'image', data: readFileSync(saved[1]).toString('base64'), mimeType: 'image/png' });
  }
  return { content };
}

export function validateArguments(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ToolError('arguments must be an object');
  for (const name of schema.required) {
    if (args[name] === undefined) throw new ToolError(`${name} is required`);
  }
  for (const [name, value] of Object.entries(args)) {
    const spec = schema.properties[name];
    if (!Object.hasOwn(schema.properties, name)) throw new ToolError(`unknown argument "${name}"`);
    if (spec.type === 'integer' || spec.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new ToolError(`${name} must be a number`);
      if (spec.type === 'integer' && !Number.isInteger(value)) throw new ToolError(`${name} must be an integer`);
      if (spec.minimum !== undefined && value < spec.minimum) throw new ToolError(`${name} must be at least ${spec.minimum}`);
      if (spec.maximum !== undefined && value > spec.maximum) throw new ToolError(`${name} must be at most ${spec.maximum}`);
      if (['x', 'y', 'to_x', 'to_y', 'width', 'height'].includes(name) && Math.abs(value) > 32767)
        throw new ToolError(`${name} must be between -32767 and 32767`);
      if (name === 'pid' && value <= 0) throw new ToolError('pid must be positive');
      if (name === 'pid' && value > 2147483647) throw new ToolError('pid must be at most 2147483647');
      if (name === 'notches' && Math.abs(value) > 17895697) throw new ToolError('notches is too large');
    } else if (spec.type === 'array') {
      if (!Array.isArray(value) || value.length < spec.minItems || value.length > spec.maxItems)
        throw new ToolError(`${name} must have ${spec.minItems} to ${spec.maxItems} items`);
      for (const item of value) validateArguments(spec.items, item);
    } else if (typeof value !== spec.type) {
      throw new ToolError(`${name} must be a ${spec.type}`);
    }
    if (spec.type === 'string' && !['value', 'expect'].includes(name) && (name === 'text' ? value.length === 0 : !value.trim()))
      throw new ToolError(`${name} must not be empty`);
    if (spec.maxLength !== undefined && value.length > spec.maxLength)
      throw new ToolError(`${name} must be at most ${spec.maxLength} characters; split it into smaller calls`);
    if (spec.enum && !spec.enum.includes(value)) throw new ToolError(`${name} must be ${spec.enum.join(', ')}`);
  }
  if ('notches' in args && (args.x === undefined) !== (args.y === undefined))
    throw new ToolError('scroll needs both x and y, or neither');
}

let queue = Promise.resolve();

function serial(task) {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

function route(params, request) {
  const name = params?.name;
  const input = params?.arguments;
  const status = name === 'background' && ['sessions', 'capacity'].includes(input?.action);
  const stop = name === 'indicator' && input?.action === 'stop';
  const lease = pool && Object.hasOwn(input ?? {}, '_cu') ? new ControlLease(OWNER, input._cu) : null;
  const windowCall = native && lease?.kind() === 'window';
  const web = pool && (isolatedCall(name, input) || stop && lease?.kind() === 'web');
  const browserAccess = name === 'background' && isBrowserTarget(input?.target);
  if (pool && !status && (request.changesControl || browserAccess || stop || lease)) {
    if (!lease) {
      if (stop && !pool.active && indicatorOwner() !== OWNER)
        return { result: { content: [{ type: 'text', text: 'STOPPED (no session)' }] } };
      throw new ToolError('OpenCode session binding required');
    }
    lease.require(windowCall ? 'window' : web ? 'web' : 'desktop');
  }
  const args = lease ? { ...input } : input;
  if (lease) delete args._cu;
  return { name, args, lease, parallel: status || web || windowCall, windowCall, status };
}

export async function handle(message) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return failure(message?.id ?? null, -32600, 'invalid request');
  }
  const { id, method, params } = message;
  if (id !== undefined && id !== null && typeof id !== 'string' && (typeof id !== 'number' || !Number.isFinite(id)))
    return failure(null, -32600, 'invalid request id');
  if (method === 'notifications/cancelled') {
    const request = requests.get(params?.requestId);
    if (request) {
      request.controller.abort(new ToolError('the tool call was cancelled; observe the desktop before retrying'));
      if (activeRequest === request) {
        if (request.changesControl || indicatorOwner() === OWNER) request.cleanup = stopOwnedIndicator();
        request.cancelTimer = setTimeout(() => {
          if (activeRequest === request) runningHost?.kill(new ToolError('the tool call was cancelled; input was stopped'));
        }, 1000);
      }
    }
    return null;
  }
  if (id === undefined) return null;
  switch (method) {
    case 'initialize': {
      const requested = params?.protocolVersion;
      return success(id, {
        protocolVersion: PROTOCOLS.includes(requested) ? requested : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'opencode-computer-use', version: VERSION },
        instructions: BACKGROUND_ONLY ? 'Background only. Bind inactive pid, use edge/chrome with url for isolation, or edge_tab/chrome_tab with the shared HTTPS origin as url. Use follow with the link ref, then use fresh refs. Verify and stop. Never switch focus.' : INSTRUCTIONS,
      });
    }
    case 'ping':
      return success(id, {});
    case 'tools/list':
      return success(id, {
        tools: publishedTools().map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });
    case 'tools/call': {
      if (requests.has(id)) return failure(id, -32600, 'a request with this id is already running');
      const request = {
        controller: new AbortController(),
        changesControl: isInputTool(TOOLS.find((tool) => tool.name === params?.name), params?.arguments)
          || (params?.name === 'indicator' && params?.arguments?.action === 'start'),
      };
      requests.set(id, request);
      let routeInfo;
      try { routeInfo = route(params, request); }
      catch (error) {
        requests.delete(id);
        return success(id, { content: [{ type: 'text', text: error.message }], isError: true });
      }
      const { name, args, lease, parallel, status } = routeInfo;
      const execute = async () => {
        let result;
        let claimed = false;
        try {
          if (pool && name === 'background' && ['capacity', 'chrome', 'edge'].includes(args?.action)) {
            await pool.budget.firstSample;
            request.controller.signal.throwIfAborted();
          }
          if (closing) throw new ToolError('the MCP connection is closing');
          if (routeInfo.result) return success(id, routeInfo.result);
          const busy = routeInfo.windowCall ? pool?.active : native?.slots.size && name !== 'windows';
          if (!status && (busy || (parallel ? activeRequest : pool?.active)))
            throw new ToolError('stop the previous mode before switching');
          if (!parallel) {
            if (lease) {
              lease.claim('desktop');
              claimed = true;
            }
            activeRequest = request;
          }
          result = await callTool(name, args, request.controller.signal, lease);
        } catch (error) {
          const text = error instanceof ToolError ? error.message : `${error.message}`;
          result = { content: [{ type: 'text', text }], isError: true };
        } finally {
          if (request.cleanup) await request.cleanup;
          clearTimeout(request.cancelTimer);
          if (claimed) {
            if (!lease.kind() && indicatorOwner() === OWNER) requestIndicatorStop(OWNER);
            lease.release();
          }
          if (activeRequest === request) activeRequest = null;
          requests.delete(id);
        }
        if (!status && (parallel ? pool?.slots.has(lease?.id) : !pool?.active)
            && indicatorOwner() === OWNER && indicatorIsUp() && indicatorProcessAlive()) {
          const brief = parallel && !result.isError && !isBrowserStart(args.action);
          result.content.push({ type: 'text', text: brief ? 'Control ON. Stop when done.' :
            'Control ON. Use indicator {"action":"stop"} before other tools or replying.' });
        }
        return success(id, result);
      };
      return parallel ? execute() : serial(execute);
    }
    default:
      return failure(id, -32601, `method not found: ${method}`);
  }
}

function success(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function failure(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export function serve() {
  process.env.OPENCODE_CU_OWNER = OWNER;
  captureConsole();
  const host = new BackendHost(serveCommand());
  runningHost = host;
  useHost(host);
  const write = (response) => {
    if (response && !closing) process.stdout.write(`${JSON.stringify(response)}\n`);
  };
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write(failure(null, -32700, 'parse error'));
      return;
    }
    Promise.resolve(handle(message)).then(write, (error) => write(failure(message.id ?? null, -32603, error.message)));
  });
  const shutdown = () => {
    if (closing) return;
    closing = true;
    const cleanup = Promise.allSettled([closeBrowser(), pool?.closeAll(), native?.close()]);
    for (const request of requests.values()) request.controller.abort(new ToolError('the MCP connection closed'));
    requestIndicatorStop(OWNER);
    setTimeout(() => { host.kill(); useHost(null); }, 1000);
    const deadline = Date.now() + 2000;
    const finish = () => {
      requestIndicatorStop(OWNER);
      if (Date.now() >= deadline) cleanup.finally(() => process.exit(0));
      else setTimeout(finish, 50);
    };
    finish();
  };
  lines.on('close', shutdown);
  process.stdin.on('error', shutdown);
  process.stdout.on('error', shutdown);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  process.once('exit', () => requestIndicatorStop(OWNER));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) serve();
