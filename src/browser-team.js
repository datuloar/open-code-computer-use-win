import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { backgroundCli } from './background.js';
import { windowActions, windowFields, windowHelp, windowPlan } from './window-actions.js';
import { browserLimit } from './browser-capacity.js';
import { BrowserPool } from './browser-pool.js';
import { ControlLease } from './control-lease.js';
import { BackendHost } from './host.js';
import { serveCommand, useHost } from './backend.js';
import { TOOLS, validateArguments } from './mcp.js';

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const instructions = 'Use background capacity with jobs before delegating. Open one session per worker. Pass its private session on each browser call and stop. Never share tokens or refs. Use the same resource key for writes to one document. Verify changes. Stop on error or completion. Respect physical Esc.';
const fields = TOOLS.find(tool => tool.name === 'background').inputSchema.properties;
const actions = fields.action.enum.filter(action => !['bind', 'chrome_tab', 'edge_tab', 'follow'].includes(action));
const browser = Object.fromEntries(Object.entries(fields).filter(([key]) => !['window', 'pid', 'depth'].includes(key)));
const tool = (name, description, choices, extra = {}) => ({
  name, description, inputSchema: { type: 'object', additionalProperties: false, required: ['action'],
    properties: { ...extra, action: { type: 'string', enum: choices }, session: { type: 'string', maxLength: 36 } } },
});
const tools = [
  tool('session', 'Open a private browser session per worker. Reuse its token. Close releases that session.', ['open', 'close']),
  tool('background', 'Isolated browsers only. Check capacity with jobs. Start edge or chrome with url and optional resource lock. Reuse session and target. Read fresh refs with tree. sessions lists progress.', actions, browser),
  tool('indicator', 'Stop only your browser and retire its session. Omit session only for the default browser.', ['stop']),
];
const windowTools = [
  tool('session', 'Open a private session for one window. Pass its token on every call.', ['open', 'close']),
  { name: 'windows', description: 'List visible windows and process IDs.', inputSchema: { type: 'object', additionalProperties: false, required: [], properties: {} } },
  tool('background', windowHelp,
    windowActions.filter(action => !['chrome', 'edge', 'edge_tab', 'chrome_tab', 'navigate', 'follow'].includes(action)),
    { ...Object.fromEntries(Object.entries(fields).filter(([key]) => !['url', 'resource', 'query', 'offset', 'parallel'].includes(key))), ...windowFields }),
  tool('indicator', 'Stop only your window session.', ['stop']),
];
const text = value => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });
const failure = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const success = (id, result) => ({ jsonrpc: '2.0', id, result });

function windowsDriver() {
  const owner = 'mcp:' + randomUUID();
  process.env.OPENCODE_CU_OWNER = owner;
  process.env.OPENCODE_CU_ROUTED = '1';
  const host = new BackendHost(serveCommand());
  useHost(host);
  const pool = new BrowserPool(owner);
  return {
    ready: pool.budget.firstSample,
    async capacity(jobs) {
      await pool.budget.firstSample;
      return pool.capacity(false, jobs);
    },
    status: () => pool.status(),
    open() {
      const lease = ControlLease.create(owner, 'web');
      return {
        run: (args, signal) => pool.run(lease, args, signal),
        alive: () => pool.slots.has(lease.id),
        close: () => pool.stop(lease),
      };
    },
    async close() {
      try { await pool.closeAll(); }
      finally { host.kill(); useHost(null); }
    },
  };
}

async function macDriver() {
  const { session } = await import('./macos.js');
  const { macCapacity } = await import('./mac-browser.js');
  const { browserAgents, checkHumanStop } = await import('./mac-indicator.js');
  return {
    capacity: jobs => { checkHumanStop(); return macCapacity(jobs); },
    status: () => ({ agents: browserAgents() }),
    open() {
      const worker = session();
      let target;
      return {
        async run(args, signal) {
          if (target && args.target !== target) throw Error('Target does not belong to this session');
          const abort = () => worker.stop().catch(() => {});
          signal.addEventListener('abort', abort, { once: true });
          try {
            const { png, ...meta } = await worker.execute(randomUUID(), 'background', args);
            target ??= meta.target;
            const result = text(meta);
            if (png) result.content.push({ type: 'image', mimeType: 'image/png', data: png });
            return result;
          } finally { signal.removeEventListener('abort', abort); }
        },
        alive: () => worker.browserActive,
        close: () => worker.close(),
      };
    },
    close: async () => {},
  };
}

export function checkTeamMode() {
  browserLimit();
  if (process.env.OPENCODE_CU_FIXTURE_PID || process.env.OPENCODE_CU_ROUTED || process.env.OPENCODE_CU_MAC_OWNER)
    throw Error('Use a separate standalone MCP server for browser teams');
  if (process.platform === 'win32') return;
  if (process.platform !== 'darwin') throw Error('Browser teams require Windows or macOS');
  if (process.env.OPENCODE_CU_MAC_WINDOWLESS === '1' || (process.env.OPENCODE_CU_BACKGROUND_ONLY ?? '0') !== '0')
    throw Error('The selected Mac mode does not permit isolated browsers');
}

export async function teamDriver() {
  checkTeamMode();
  return process.platform === 'win32' ? windowsDriver() : macDriver();
}

export function teamConnection(driver) {
  const catalog = driver.native ? windowTools : tools;
  const workers = new Map();
  const pending = new Map();
  let disconnected = false;

  function retire(worker) {
    if (worker.closing) return worker.closing;
    clearTimeout(worker.expiry);
    worker.controller?.abort();
    worker.closing = Promise.resolve().then(() => worker.client?.close()).finally(() => {
      if (workers.get(worker.key) === worker) workers.delete(worker.key);
    });
    return worker.closing;
  }

  function refresh(worker) {
    clearTimeout(worker.expiry);
    worker.expiry = setTimeout(() => retire(worker).catch(() => {}), 60000);
    worker.expiry.unref();
  }

  function allocate(key) {
    if (workers.size && (key === undefined || workers.has(undefined)))
      throw Error('Use a private session per worker or close the default session first');
    if (workers.size >= (driver.limit ?? browserLimit())) throw Error('Session limit reached. Close an unused session first.');
    const worker = { key };
    workers.set(key, worker);
    refresh(worker);
    return worker;
  }

  async function call({ name, arguments: input = {} } = {}, controller) {
    const spec = catalog.find(item => item.name === name);
    if (!spec) throw Error(driver.native ? 'Only native window tools are available' : 'Only isolated browser tools are available');
    validateArguments(spec.inputSchema, input);
    const { session, ...args } = input;
    const action = args.action;
    if (name === 'windows') return text(await driver.windows());
    if (session !== undefined && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(session))
      throw Error('Invalid session');
    if (name === 'session' && action === 'open') {
      if (session !== undefined) throw Error('Open creates a new session');
      return text({ session: allocate(randomUUID()).key });
    }
    const start = name === 'background' && (driver.native ? action === 'bind' : ['edge', 'chrome'].includes(action));
    let worker = workers.get(session);
    if (session !== undefined && !worker) throw Error('Unknown or expired session');
    if (name === 'indicator' || name === 'session') {
      if (name === 'session' && !session) throw Error('Pass the session to close');
      if (!worker && workers.size) throw Error('Pass your session to stop it');
      if (worker) await retire(worker);
      return text({ stopped: true });
    }
    if (driver.native) windowPlan(args); else backgroundCli(args);
    if (action === 'capacity') return text(await driver.capacity(args.jobs));
    if (action === 'sessions') return text(driver.status());
    if (!driver.native && !start && !/^(edge|chrome):[a-f0-9]{32}$/.test(args.target)) throw Error('Use an isolated browser target');
    if (!worker && start) worker = allocate(undefined);
    if (!worker || !start && !worker.client) throw Error(driver.native ? 'Bind your own window first' : 'Start your own browser first');
    if (worker.closing || worker.controller) throw Error('Wait for the previous call in this session');
    if (start && worker.client) throw Error('Stop this session before starting another');
    worker.controller = controller;
    refresh(worker);
    try {
      if (start) {
        await driver.ready;
        controller.signal.throwIfAborted();
        worker.client = driver.open();
      }
      const result = await worker.client.run(args, controller.signal);
      controller.signal.throwIfAborted();
      refresh(worker);
      return result;
    } catch (error) {
      if (start || controller.signal.aborted || !worker.client?.alive()) await retire(worker);
      throw error;
    } finally { worker.controller = null; }
  }

  async function handle(message) {
    const { id, method, params } = message ?? {};
    if (message?.jsonrpc !== '2.0' || typeof method !== 'string' ||
        id !== undefined && typeof id !== 'string' && !Number.isSafeInteger(id))
      return failure(null, -32600, 'Invalid request');
    if (method === 'notifications/cancelled') pending.get(params?.requestId)?.abort();
    if (id === undefined || disconnected) return;
    if (pending.has(id)) return failure(id, -32600, 'Duplicate request id');
    if (method === 'initialize') return success(id, { protocolVersion: '2025-06-18',
      capabilities: { tools: {} }, serverInfo: { name: driver.native ? 'computer-window-team' : 'computer-team', version },
      instructions: driver.native ? 'Bind one inactive native window per worker. Use distinct sessions. To share a window, select a separate area per worker before input. Never use global input. Check changes and stop each worker. Physical Esc stops all.' : instructions });
    if (method === 'ping') return success(id, {});
    if (method === 'tools/list') return success(id, { tools: catalog });
    if (method !== 'tools/call') return failure(id, -32601, 'Unknown method');
    const controller = new AbortController();
    pending.set(id, controller);
    try { return success(id, await call(params, controller)); }
    catch (error) { return success(id, { ...text(error.message), isError: true }); }
    finally { pending.delete(id); }
  }

  return {
    handle,
    async close() {
      disconnected = true;
      for (const controller of pending.values()) controller.abort();
      await Promise.allSettled([...workers.values()].map(retire));
    },
  };
}

export function attachTeam(driver, input, output) {
  const connection = teamConnection(driver);
  const lines = createInterface({ input, crlfDelay: Infinity });
  return new Promise(resolve => {
    let ended = false;
    const close = () => {
      if (ended) return;
      ended = true;
      lines.close();
      connection.close().then(resolve);
    };
    const send = message => {
      if (message && !ended) output.write(JSON.stringify(message) + '\n');
    };
    lines.once('close', close);
    input.once('error', close);
    output.once('error', close);
    input.once('close', close);
    lines.on('line', line => {
      if (!line.trim()) return;
      try { connection.handle(JSON.parse(line)).then(send); }
      catch { send(failure(null, -32700, 'Parse error')); }
    });
  });
}
