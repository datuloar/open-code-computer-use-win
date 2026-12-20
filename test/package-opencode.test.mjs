import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildOpenCodePackage, verifyOpenCodePackage } from '../src/package-opencode.js';
import { checkContract } from '../src/contract.js';

const folders = [];
function fixture() {
  const folder = mkdtempSync(join(tmpdir(), 'opencode-cu-package-'));
  folders.push(folder);
  return folder;
}

after(() => {
  for (const folder of folders) {
    assert.equal(dirname(resolve(folder)), resolve(tmpdir()));
    assert.ok(basename(folder).startsWith('opencode-cu-package-'));
    rmSync(folder, { recursive: true, force: true });
  }
});

test('GitHub export contains a complete portable English repository and passes the shared contract', () => {
  const parent = fixture();
  const output = join(parent, 'release folder with spaces');
  const result = buildOpenCodePackage({ outputDir: output });
  assert.equal(verifyOpenCodePackage(result.directory).valid, true);
  assert.deepEqual(checkContract(result.directory), []);
  const manifest = JSON.parse(readFileSync(join(result.directory, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'opencode-computer-use');
  assert.equal(manifest.private, true);
  assert.equal(manifest.repository.url, 'git+https://github.com/datuloar/open-code-computer-use.git');
  assert.equal(manifest.dependencies, undefined);
  for (const path of manifest.files) assert.ok(existsSync(join(result.directory, path)), path);
  const inventory = JSON.parse(readFileSync(result.manifest, 'utf8')).files;
  assert.ok(inventory.some((file) => file.path === '.github/workflows/release.yml'));
  assert.ok(inventory.some((file) => file.path === 'test/opencode-fixture-guard.js'));
  const guides = ['AGENT_SETUP', 'BACKGROUND', 'INSTALL', 'MAC', 'MAC_BROWSER', 'MAC_CLI', 'MAC_INSTALL', 'MAC_TEAM', 'MAC_VISION', 'MCP', 'PUBLISHING', 'SAFETY', 'VALIDATION'];
  assert.deepEqual(inventory.map(file => file.path).filter(path => path.startsWith('docs/')),
    guides.map(name => `docs/${name}.md`));
  assert.ok(!inventory.some(file => file.path.startsWith('packaging/') || /\.(gif|png|zip)$/i.test(file.path)));
  assert.ok(!inventory.some((file) => /(?:^|\/)(?:\.git|node_modules|backups)(?:\/|$)/.test(file.path)));
  for (const entry of inventory) {
    assert.ok(!isAbsolute(entry.path));
    if (!entry.path.endsWith('.md')) continue;
    const body = readFileSync(join(result.directory, entry.path), 'utf8');
    assert.doesNotMatch(body, /[\u0400-\u04ff]|[a-z]:\\Users\\[^\\]+/i);
    for (const match of body.matchAll(/\]\(([^)]+)\)/g)) {
      const link = match[1].split('#')[0];
      if (link && !/^[a-z]+:/i.test(link)) assert.ok(existsSync(resolve(result.directory, dirname(entry.path), link)), `${entry.path}: ${link}`);
    }
  }
  const readme = readFileSync(join(result.directory, 'README.md'), 'utf8');
  assert.match(readme, /# OpenCode Computer Use/);
  assert.match(readme, /\]\(https:\/\/github\.com\/[^)]+\/docs\/browser-paint\.gif\)/);
  assert.match(readme, /^opencode-cu background <action>/m);
  assert.ok(!existsSync(join(result.directory, 'opencode.json')));
});

test('standalone MCP examples start the packaged server with only background tools', () => {
  const parent = fixture();
  const { directory, version } = buildOpenCodePackage({ outputDir: join(parent, 'MCP client') });
  const guide = readFileSync(join(directory, 'docs/MCP.md'), 'utf8');
  const configs = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]));
  const client = configs.find(config => config.mcpServers).mcpServers.computer;
  assert.deepEqual(configs.find(config => config.servers).servers.computer, { type: 'stdio', ...client });
  assert.equal(client.command, 'node');
  assert.deepEqual(client.env, { OPENCODE_CU_BACKGROUND_ONLY: '1' });
  assert.deepEqual(client.args, ['C:/Tools/opencode-computer-use/opencode/mcp.js']);
  assert.ok(guide.includes(`args = ${JSON.stringify(client.args)}`));
  assert.ok(guide.includes(`--transport stdio computer -- node "${client.args[0]}"`));
  const script = join(directory, client.args[0].slice('C:/Tools/opencode-computer-use/'.length));
  const input = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
  ].map(message => JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n').join('');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^OPENCODE_CU_/i.test(key)));
  const child = spawnSync(process.execPath, [script], { input, cwd: parent, env: { ...env, ...client.env },
    encoding: 'utf8', timeout: 15000, windowsHide: true });
  assert.equal(child.status, 0, child.stderr);
  const replies = child.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.equal(replies.length, 2);
  assert.equal(replies.find(reply => reply.id === 1).result.serverInfo.version, version);
  const tools = replies.find(reply => reply.id === 2).result.tools;
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['background', 'indicator', 'windows']);
  assert.deepEqual(tools.find(tool => tool.name === 'indicator').inputSchema.properties.action.enum, ['stop']);
  const actions = tools.find(tool => tool.name === 'background').inputSchema.properties.action.enum;
  assert.equal(actions.includes('edge'), process.platform !== 'darwin');
});

test('package export preserves existing paths and rejects invalid destinations or GitHub metadata', () => {
  const parent = fixture();
  const marker = join(parent, 'keep.txt');
  writeFileSync(marker, 'keep');
  assert.throws(() => buildOpenCodePackage({ outputDir: parent }), /already exists/);
  assert.equal(readFileSync(marker, 'utf8'), 'keep');
  for (const repository of ['https://github.com/owner/repo', '../outside', 'owner/repo/extra', 'owner/..'])
    assert.throws(() => buildOpenCodePackage({ outputDir: join(parent, 'bad'), repository }), /owner\/repository/);
  assert.ok(!existsSync(join(parent, 'bad')));
  assert.throws(() => buildOpenCodePackage({ outputDir: fileURLToPath(new URL('../src/forbidden-package', import.meta.url)) }), /source directory/);
});

test('package integrity detects altered content, extra files and manifest traversal before reading outside', () => {
  const parent = fixture();
  const result = buildOpenCodePackage({ outputDir: join(parent, 'export'), repository: 'example-owner/computer-use' });
  const manifest = JSON.parse(readFileSync(join(result.directory, 'package.json'), 'utf8'));
  assert.equal(manifest.repository.url, 'git+https://github.com/example-owner/computer-use.git');
  const readme = join(result.directory, 'README.md');
  const original = readFileSync(readme);
  writeFileSync(readme, 'changed');
  assert.throws(() => verifyOpenCodePackage(result.directory), /integrity mismatch: README.md/);
  writeFileSync(readme, original);
  const extra = join(result.directory, '.env');
  writeFileSync(extra, 'fixture only');
  assert.throws(() => verifyOpenCodePackage(result.directory), /unexpected file/);
  rmSync(extra);
  const inventory = JSON.parse(readFileSync(result.manifest, 'utf8'));
  inventory.files[0].path = '../outside';
  writeFileSync(result.manifest, JSON.stringify(inventory));
  assert.throws(() => verifyOpenCodePackage(result.directory), /invalid package manifest path/);
});

test('a source directory junction cannot pull files into an export', () => {
  const parent = fixture();
  const source = join(parent, 'source');
  const outside = join(parent, 'outside');
  mkdirSync(source);
  mkdirSync(outside);
  writeFileSync(join(source, 'package.json'), '{"version":"1.0.0"}');
  writeFileSync(join(outside, 'private.js'), 'fixture');
  symlinkSync(outside, join(source, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => buildOpenCodePackage({ root: source, outputDir: join(parent, 'export') }), /symlinks cannot be packaged/);
  assert.ok(!existsSync(join(parent, 'export')));
});

test('a fresh exported copy installs, repeats and uninstalls from a path with spaces', async () => {
  const parent = fixture();
  const result = buildOpenCodePackage({ outputDir: join(parent, 'release with spaces') });
  const manifest = JSON.parse(readFileSync(join(result.directory, 'package.json'), 'utf8'));
  const { default: nativePlugin } = await import(pathToFileURL(join(result.directory, manifest.main)).href);
  const hooks = await nativePlugin({}, { node: process.execPath });
  const nativeConfig = {};
  await hooks.config(nativeConfig);
  assert.equal(nativeConfig.mcp.computer.command[1], join(result.directory, 'opencode/mcp.js'));
  assert.ok(nativeConfig.instructions.includes(join(result.directory, process.platform === 'darwin' ? 'opencode/MAC.md' : 'opencode/INSTRUCTIONS.md')));
  await hooks.dispose();
  const { installOpenCode, parseConfig } = await import(pathToFileURL(join(result.directory, 'src/install-opencode.js')).href);
  const configDir = join(parent, 'fresh config');
  const configPath = join(configDir, 'opencode.jsonc');
  mkdirSync(configDir);
  writeFileSync(configPath, '{"model":"example/model","provider":{"fixture":{"options":{"apiKey":"test-only"}}},"mcp":{"existing":{"type":"remote","url":"https://example.invalid/mcp"}}}');
  const before = parseConfig(readFileSync(configPath, 'utf8'));
  const installed = installOpenCode({ configDir, configPath });
  const config = parseConfig(readFileSync(configPath, 'utf8'));
  assert.equal(config.mcp.computer.command[0], process.execPath);
  assert.equal(config.mcp.computer.command[1], join(result.directory, 'opencode/mcp.js'));
  assert.equal(config.plugin[0][0], pathToFileURL(join(result.directory, 'opencode/plugin.js')).href);
  assert.deepEqual(config.provider, before.provider);
  assert.deepEqual(config.mcp.existing, before.mcp.existing);
  assert.equal(config.model, before.model);
  assert.ok(installed.backups && existsSync(installed.skill));
  assert.equal(installOpenCode({ configDir, configPath }).backups, null);
  installOpenCode({ configDir, configPath, uninstall: true });
  const removed = parseConfig(readFileSync(configPath, 'utf8'));
  assert.deepEqual(removed.mcp, before.mcp);
  assert.equal(removed.plugin.length, 0);
  assert.equal(removed.model, before.model);
  assert.ok(!existsSync(installed.skill));
  assert.ok(readdirSync(join(configDir, 'backups/computer-use')).length >= 1);
  assert.ok(!relative(parent, result.directory).startsWith('..'));
});
