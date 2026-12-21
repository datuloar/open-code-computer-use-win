import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';
import { configureOpenCode, createOpenCodeHooks, pluginUrl, instructionsPath } from '../src/opencode.js';
import { installOpenCode, parseConfig } from '../src/install-opencode.js';
import { diagnose } from '../src/doctor.js';
import { TOOLS } from '../src/mcp.js';
import { ControlLease } from '../src/control-lease.js';
import FixtureGuard from './opencode-fixture-guard.js';

const folders = [];
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'opencode-cu-opencode-'));
  folders.push(directory);
  return directory;
}

after(() => {
  for (const folder of folders) {
    assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
    assert.ok(basename(folder).startsWith('opencode-cu-opencode-'));
    rmSync(folder, { recursive: true, force: true });
  }
});

test('preview and cursor preferences survive reinstall and reject malformed changes', () => {
  const configDir = fixture();
  const configPath = join(configDir, 'opencode.json');
  const install = options => installOpenCode({ configDir, configPath, ...options });
  install({ preview: 'Actions', cursorColor: '#b996ff', secondCursorColor: '#38CBAC' });
  install({});
  const saved = readFileSync(configPath, 'utf8');
  const env = parseConfig(saved).mcp.computer.environment;
  assert.equal(env.OPENCODE_CU_PREVIEW, 'actions');
  assert.equal(env.OPENCODE_CU_CURSOR_COLOR, '#b996ff');
  assert.equal(env.OPENCODE_CU_SECOND_CURSOR_COLOR, '#38CBAC');
  assert(!env.OPENCODE_CU_OWNER && !env.OPENCODE_CU_ROUTED);
  assert.throws(() => install({ preview: 'Always' }), /preview/);
  assert.throws(() => install({ cursorColor: '#123' }), /RRGGBB/);
  assert.throws(() => install({ secondCursorColor: '#fffFFF extra' }), /RRGGBB/);
  assert.equal(readFileSync(configPath, 'utf8'), saved);
});

test('background-only mode persists, limits hooks and keeps one session in control', async () => {
  const configDir = fixture();
  const configPath = join(configDir, 'opencode.json');
  const install = (mode) => installOpenCode({ configDir, configPath, mode });
  const read = () => parseConfig(readFileSync(configPath, 'utf8'));
  install('BackgroundOnly');
  install();
  const config = read();
  assert.equal(config.mcp.computer.environment.OPENCODE_CU_BACKGROUND_ONLY, '1');
  const hooks = createOpenCodeHooks({ owner: 'one', readOwner: () => '' });
  await hooks.config(config);
  assert.equal(basename(config.instructions.at(-1)), 'BACKGROUND.md');
  const before = (sessionID, action, tool = 'computer_background') =>
    hooks['tool.execute.before']({ tool, sessionID }, { args: { action } });
  await assert.rejects(before('a', 'start', 'computer_indicator'), /only background/);
  await assert.rejects(before('a', '', 'computer_click'), /only background/);
  await before('a', 'tree');
  await before('b', 'set');
  await assert.rejects(before('a', 'toggle'), /another OpenCode/);
  await before('b', 'stop', 'computer_indicator');
  await hooks.dispose();
  assert.throws(() => install('unknown'), /mode/);
  install('Both');
  assert.equal(read().mcp.computer.environment.OPENCODE_CU_BACKGROUND_ONLY, '0');
});

test('reserve native and shared-tab ownership before the new indicator publishes its owner', async () => {
  for (const [tool, args] of [['computer_type', { text: 'a' }], ['computer_background', { action: 'edge_tab' }]]) {
    const hooks = createOpenCodeHooks({ owner: 'race', readOwner: () => '' });
    const before = (sessionID, name = tool, data = { ...args }) =>
      hooks['tool.execute.before']({ tool: name, sessionID, callID: sessionID }, { args: data });
    try {
      const first = { ...args };
      await before('a', tool, first);
      const lease = new ControlLease('race', first._cu);
      assert.equal(lease.kind(), 'desktop');
      await assert.rejects(before('b'), /another OpenCode/);
      await assert.rejects(before('b', 'computer_background', { action: 'edge' }), /another OpenCode/);
      await assert.rejects(before('b', 'computer_indicator', { action: 'stop' }), /another OpenCode/);
      await hooks.event({ event: { type: 'permission.asked', properties: { sessionID: 'a' } } });
      assert.throws(() => lease.claim('desktop'), /session ended/);
      await before('b');
    } finally { await hooks.dispose(); }
  }
});

test('independent browser leases survive sibling compaction and reject forged routing', async () => {
  const hooks = createOpenCodeHooks({ owner: 'pair', readOwner: () => 'pair', stop: () => assert.fail('global stop') });
  const config = configureOpenCode({}, { maxBrowsers: 2 });
  await hooks.config(config);
  const start = async (sessionID, args = { action: 'chrome' }) => {
    await hooks['tool.execute.before']({ sessionID, tool: 'computer_background', callID: sessionID }, { args });
    return args._cu;
  };
  try {
    const [a, b] = await Promise.all([start('a'), start('b')]);
    assert.notEqual(a, b);
    await assert.rejects(start('a'), /previous input/);
    await assert.rejects(start('c'), /isolated browsers are busy/);
    await assert.rejects(start('c', { action: 'chrome', _cu: a }), /reserved/);
    assert.equal(await start('c', { action: 'sessions' }), undefined);
    await hooks['experimental.session.compacting']({ sessionID: 'b' }, { context: [] });
    assert.equal(new ControlLease('pair', a).kind(), 'web');
    assert.equal(new ControlLease('pair', b).kind(), '');
    assert.equal(new ControlLease('other', a).kind(), '');
    assert.notEqual(await start('c'), b);
  } finally { await hooks.dispose(); }
});

test('window leases bind before reading and release independently on idle or tool switch', async () => {
  const owner = 'native-pair';
  const hooks = createOpenCodeHooks({ owner, readOwner: () => owner, stop: () => assert.fail('global stop') });
  const bind = async (sessionID, pid) => {
    const args = { action: 'bind', parallel: true, pid };
    await hooks['tool.execute.before']({ sessionID, tool: 'computer_background' }, { args });
    return new ControlLease(owner, args._cu);
  };
  try {
    const [a, b] = await Promise.all([bind('a', 1), bind('b', 2)]);
    assert.notEqual(a.id, b.id);
    assert.equal(a.kind(), 'window');
    assert.equal(b.kind(), 'window');
    await assert.rejects(bind('a', 3), /previous input/);
    await assert.rejects(hooks['tool.execute.before']({ sessionID: 'c', tool: 'computer_click' }, { args: {} }), /another OpenCode/);
    await hooks.event({ event: { type: 'session.idle', properties: { sessionID: 'a' } } });
    assert.equal(a.kind(), '');
    assert.equal(b.kind(), 'window');
    await hooks['tool.execute.before']({ sessionID: 'b', tool: 'read' }, { args: {} });
    assert.equal(b.kind(), '');
  } finally { await hooks.dispose(); }
});

test('OpenCode guidance fits a bounded context and names only exposed tools', () => {
  const instructions = readFileSync(instructionsPath, 'utf8');
  const skill = readFileSync(new URL('../opencode/SKILL.md', import.meta.url), 'utf8');
  const background = readFileSync(new URL('../opencode/BACKGROUND.md', import.meta.url), 'utf8');
  for (const guidance of [instructions, background]) {
    assert.ok(Buffer.byteLength(guidance) <= 2600, 'automatic guidance must remain compact');
    for (const hint of ['query', 'offset', 'resource', 'additional', 'computer_indicator', 'Physical ESC'])
      assert(guidance.includes(hint), 'missing ' + hint);
  }
  assert.ok(Buffer.byteLength(skill) <= 8500, 'on-demand guidance must remain focused');
  const exposed = new Set(TOOLS.map((tool) => `computer_${tool.name}`));
  for (const source of [instructions, skill]) {
    for (const match of source.matchAll(/`(computer_[a-z_]+)`/g)) assert.ok(exposed.has(match[1]), `${match[1]} is unavailable`);
  }
  for (const match of skill.matchAll(/\| `(computer_[a-z_]+)` \| `(\{[^`]+\})` \|/g)) {
    const tool = TOOLS.find((entry) => `computer_${entry.name}` === match[1]);
    const args = JSON.parse(match[2]);
    for (const required of tool.inputSchema.required) assert.ok(required in args, `${match[1]} requires ${required}`);
    for (const key of Object.keys(args)) assert.ok(key in tool.inputSchema.properties, `${match[1]} has no ${key}`);
  }
});

test('live model fixture guard rejects coordinate input and foreign window targets before execution', async () => {
  const hooks = await FixtureGuard({}, { pid: 1234, title: 'Test fixture' });
  for (const tool of ['computer_click', 'computer_move', 'computer_drag'])
    await assert.rejects(hooks['tool.execute.before']({ tool }, { args: { x: 1, y: 2 } }), /only permits named controls/);
  for (const tool of ['computer_focus', 'computer_tap']) {
    await assert.rejects(hooks['tool.execute.before']({ tool }, { args: { pid: 5678 } }), /only allowed input target/);
    await hooks['tool.execute.before']({ tool }, { args: { pid: 1234 } });
    await hooks['tool.execute.before']({ tool }, { args: { window: 'Test fixture' } });
  }
});

test('OpenCode configuration preserves other MCP servers, providers and settings', () => {
  const other = { model: 'example/model', mcp: { unity: { type: 'remote', url: 'http://localhost:8080' } },
    provider: { local: { options: { apiKey: 'test-value' } } }, plugin: ['another-plugin'], instructions: ['README.md'] };
  const config = configureOpenCode(structuredClone(other), { node: 'C:/Program Files/nodejs/node.exe', owner: 'opencode:test' });
  for (const key of ['model', 'provider', 'plugin', 'instructions']) assert.deepEqual(config[key], other[key]);
  assert.deepEqual(config.mcp.unity, other.mcp.unity);
  assert.equal(config.mcp.computer.command[0], 'C:/Program Files/nodejs/node.exe');
  assert.equal(config.mcp.computer.environment.OPENCODE_CU_OWNER, 'opencode:test');
  assert.throws(() => configureOpenCode({ mcp: { computer: { command: ['unrelated'] } } }), /already in use/);
});

test('OpenCode hooks stop only their own control and preserve the active session boundary', async () => {
  let current = '';
  const owner = 'opencode:test';
  const stopped = [];
  const hooks = createOpenCodeHooks({ owner, readOwner: () => current, stop: (token) => { stopped.push(token); current = ''; }, pause: async () => {} });
  const config = {};
  await hooks.config(config);
  assert.ok(config.instructions.includes(instructionsPath));
  assert.equal(config.mcp.computer.environment.OPENCODE_CU_OWNER, owner);
  const before = (tool, sessionID = 'a', args = {}) => hooks['tool.execute.before']({ tool, sessionID }, { args });
  await before('computer_focus');
  current = owner;
  await assert.rejects(before('computer_click', 'b'), /another OpenCode session/);
  await assert.rejects(before('computer_indicator', 'b', { action: 'stop' }), /another OpenCode session/);
  await hooks.event({ event: { type: 'session.idle', properties: { sessionID: 'b' } } });
  assert.equal(current, owner);
  await before('read', 'b');
  assert.equal(current, owner);
  await before('read');
  assert.deepEqual(stopped, [owner]);
  current = 'mcp:someone-else';
  await hooks.dispose();
  assert.equal(current, 'mcp:someone-else');
});

test('OpenCode keeps an explicit disabled server and custom timeout on reinstall and startup', async () => {
  const configDir = fixture();
  const path = join(configDir, 'opencode.json');
  installOpenCode({ configDir });
  let config = parseConfig(readFileSync(path, 'utf8'));
  config.mcp.computer.enabled = false;
  config.mcp.computer.timeout = 45000;
  writeFileSync(path, JSON.stringify(config));
  installOpenCode({ configDir });
  config = parseConfig(readFileSync(path, 'utf8'));
  const hooks = createOpenCodeHooks({ owner: 'opencode:test' });
  await hooks.config(config);
  assert.equal(config.mcp.computer.enabled, false);
  assert.equal(config.mcp.computer.timeout, 45000);
  assert.ok(!config.instructions?.includes(instructionsPath));
  const compacted = { context: [] };
  await hooks['experimental.session.compacting']({ sessionID: 'test' }, compacted);
  assert.deepEqual(compacted.context, []);
});

test('OpenCode countdown selection survives reinstalls and native configuration hooks', async () => {
  const configDir = fixture();
  const path = join(configDir, 'opencode.json');
  installOpenCode({ configDir, announceSeconds: 3 });
  let config = parseConfig(readFileSync(path, 'utf8'));
  config.mcp.computer.environment.KEEP = 'unchanged';
  writeFileSync(path, JSON.stringify(config));
  installOpenCode({ configDir });
  config = parseConfig(readFileSync(path, 'utf8'));
  const hooks = createOpenCodeHooks({ owner: 'opencode:test', node: process.execPath });
  await hooks.config(config);
  assert.equal(config.mcp.computer.environment.OPENCODE_CU_ANNOUNCE_SECONDS, '3');
  assert.equal(config.mcp.computer.environment.KEEP, 'unchanged');
  for (const seconds of [0, 5, 30]) {
    installOpenCode({ configDir, announceSeconds: seconds });
    assert.equal(parseConfig(readFileSync(path, 'utf8')).mcp.computer.environment.OPENCODE_CU_ANNOUNCE_SECONDS, String(seconds));
  }
  for (const seconds of [-1, 31, 'bad', 2.5, true]) {
    const original = readFileSync(path, 'utf8');
    assert.throws(() => installOpenCode({ configDir, announceSeconds: seconds }), /must be/);
    assert.equal(readFileSync(path, 'utf8'), original);
  }
});

test('OpenCode completion, abort, permission wait and compaction release control', async () => {
  for (const type of ['session.idle', 'session.error', 'permission.asked', 'session.status', 'session.deleted']) {
    let current = 'opencode:test';
    const hooks = createOpenCodeHooks({ owner: current, readOwner: () => current, stop: () => { current = ''; }, pause: async () => {} });
    await hooks['tool.execute.before']({ tool: 'computer_type', sessionID: 'a' }, { args: {} });
    await hooks.event({ event: { type, properties: { sessionID: 'a', info: { id: 'a' }, status: { type: 'idle' } } } });
    assert.equal(current, '', type);
  }
  let current = 'opencode:test';
  const hooks = createOpenCodeHooks({ owner: current, readOwner: () => current, stop: () => { current = ''; }, pause: async () => {} });
  await hooks['tool.execute.before']({ tool: 'computer_type', sessionID: 'a' }, { args: {} });
  await hooks.event({ event: { type: 'message.updated', properties: { info: {
    sessionID: 'a', role: 'assistant', time: { completed: 123 }, finish: 'stop',
  } } } });
  assert.equal(current, '');
  current = 'opencode:test';
  await hooks['tool.execute.before']({ tool: 'computer_type', sessionID: 'a' }, { args: {} });
  const output = { context: [] };
  await hooks['experimental.session.compacting']({ sessionID: 'a' }, output);
  assert.equal(current, '');
  assert.match(output.context[0], /reobserve/i);
});

test('intermediate commentary cannot stop control while a desktop tool is running', async () => {
  let current = 'opencode:test';
  const hooks = createOpenCodeHooks({ owner: current, readOwner: () => current, stop: () => { current = ''; }, pause: async () => {} });
  await hooks['tool.execute.before']({ tool: 'computer_type', sessionID: 'a' }, { args: { text: 'test' } });
  await hooks['experimental.text.complete']?.({ sessionID: 'a' });
  await hooks.event({ event: { type: 'message.updated', properties: { info: {
    role: 'assistant', sessionID: 'a', time: { completed: 123 }, finish: 'tool-calls',
  } } } });
  assert.equal(current, 'opencode:test');
  await hooks.event({ event: { type: 'session.idle', properties: { sessionID: 'a' } } });
  assert.equal(current, '');
});

test('the OpenCode installer parses JSONC without changing URLs or literal comment characters', () => {
  const source = '\uFEFF{\n// comment\n"url":"https://example.com/a/*b*/", "text":"escaped \\" quote", /* block */ "items":[1,2,],\n}';
  const parsed = parseConfig(source);
  assert.equal(parsed.url, 'https://example.com/a/*b*/');
  assert.equal(parsed.text, 'escaped " quote');
  assert.deepEqual(parsed.items, [1, 2]);
  assert.throws(() => parseConfig('{ /* broken'), /unterminated/);
  assert.throws(() => parseConfig('[]'), /must be an object/);
});

test('installation is idempotent, backed up and removable without touching unrelated configuration', () => {
  const configDir = fixture();
  const path = join(configDir, 'opencode.json');
  const original = { model: 'example/model', provider: { custom: { options: { apiKey: 'fixture' } } },
    mcp: { unityMCP: { type: 'remote', url: 'http://localhost:8080' } }, plugin: ['keep-me'] };
  writeFileSync(path, JSON.stringify(original));
  const installed = installOpenCode({ configDir, node: 'node' });
  assert.ok(installed.backups && existsSync(installed.skill));
  let config = parseConfig(readFileSync(path, 'utf8'));
  assert.deepEqual(config.provider, original.provider);
  assert.deepEqual(config.mcp.unityMCP, original.mcp.unityMCP);
  assert.equal(config.plugin[1][0], pluginUrl);
  assert.equal(installOpenCode({ configDir, node: 'node' }).backups, null);
  installOpenCode({ configDir, uninstall: true });
  config = parseConfig(readFileSync(path, 'utf8'));
  assert.deepEqual(config.mcp, original.mcp);
  assert.deepEqual(config.plugin, original.plugin);
  assert.deepEqual(config.provider, original.provider);
  assert.ok(!existsSync(installed.skill));
  assert.ok(!existsSync(installed.setupSkill));
});

test('setup diagnostics are read-only and distinguish missing, configured, disabled and conflicting servers', () => {
  const configDir = fixture();
  const configPath = join(configDir, 'custom.jsonc');
  const options = { configDir, configPath };
  assert.equal(diagnose(options).server, 'missing');
  assert(!existsSync(configPath));
  const installed = installOpenCode({ ...options, mode: 'BackgroundOnly', announceSeconds: 8 });
  const report = diagnose(options);
  assert.equal(report.mode, 'BackgroundOnly');
  assert.equal(report.countdown, 8);
  assert.equal(report.server, 'configured');
  assert(report.plugin && report.runtimeSkill && report.setupSkill);
  assert.equal(report.nativeHost, 'unchecked');
  assert.equal(report.browserApproval, 'unchecked');
  assert.equal(report.liveConnection, 'unchecked');
  const config = parseConfig(readFileSync(installed.config, 'utf8'));
  config.mcp.computer.enabled = false;
  writeFileSync(configPath, JSON.stringify(config));
  assert.equal(diagnose(options).server, 'disabled');
  for (const [status, text] of [['invalid', '{ secret-fixture'], ['different', '{"mcp":{"computer":{"url":"secret-fixture"}}}']]) {
    writeFileSync(configPath, text);
    const result = diagnose(options);
    assert.equal(result.server, status);
    assert(!JSON.stringify(result).includes('secret-fixture'));
    assert.equal(readFileSync(configPath, 'utf8'), text);
  }
});

test('two skills have distinct backups and uninstall keeps a customized setup skill', () => {
  const configDir = fixture();
  const installed = installOpenCode({ configDir });
  writeFileSync(installed.skill, 'runtime edits');
  writeFileSync(installed.setupSkill, 'setup edits');
  assert.equal(diagnose({ configDir }).setupSkill, false);
  const { backups } = installOpenCode({ configDir });
  assert.equal(readFileSync(join(backups, 'SKILL.md'), 'utf8'), 'runtime edits');
  assert.equal(readFileSync(join(backups, 'SETUP-SKILL.md'), 'utf8'), 'setup edits');
  writeFileSync(installed.setupSkill, 'keep');
  installOpenCode({ configDir, uninstall: true });
  assert.equal(readFileSync(installed.setupSkill, 'utf8'), 'keep');
  assert(!existsSync(installed.skill));
});

test('invalid or conflicting OpenCode configuration is left byte-for-byte intact', () => {
  const configDir = fixture();
  const path = join(configDir, 'opencode.json');
  for (const text of ['{ invalid', '{"mcp":{"computer":{"type":"remote","url":"http://example.com"}}}']) {
    writeFileSync(path, text);
    assert.throws(() => installOpenCode({ configDir }));
    assert.equal(readFileSync(path, 'utf8'), text);
    assert.ok(!existsSync(join(configDir, 'skills')));
  }
});

test('an installation write failure rolls back the skill and keeps the original config', () => {
  const configDir = fixture();
  const path = join(configDir, 'opencode.json');
  const original = '{"model":"example/model"}';
  writeFileSync(path, original);
  assert.throws(() => installOpenCode({ configDir, write: (file, text) => {
    if (file === path) throw new Error('simulated disk failure');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  } }), /simulated disk failure/);
  assert.equal(readFileSync(path, 'utf8'), original);
  assert.ok(!existsSync(join(configDir, 'skills', 'opencode-computer-use', 'SKILL.md')));
  assert.ok(!existsSync(join(configDir, 'skills', 'opencode-computer-use-setup', 'SKILL.md')));
});

test('the default model changes only when the user explicitly selects one', () => {
  const configDir = fixture();
  const path = join(configDir, 'opencode.json');
  writeFileSync(path, '{"model":"example/model"}');
  installOpenCode({ configDir, model: 'opencode/example-free' });
  assert.equal(parseConfig(readFileSync(path, 'utf8')).model, 'opencode/example-free');
  installOpenCode({ configDir });
  assert.equal(parseConfig(readFileSync(path, 'utf8')).model, 'opencode/example-free');
  assert.throws(() => installOpenCode({ configDir, model: 'broken' }), /provider\/model/);
});
