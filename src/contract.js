import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMANDS } from './commands.js';
import { readField, readFrontmatter } from './frontmatter.js';
import { SKILL_NAME, SETUP_SKILL } from './opencode.js';
import OpenCodeComputerUse from '../opencode/plugin.js';

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PUBLISHED = ['src', 'backends', 'bin', 'opencode', 'install-opencode.ps1', 'install-tabs.ps1'];
const REQUIRED = ['opencode/plugin.js', 'opencode/mcp.js', 'opencode/SKILL.md', 'opencode/INSTRUCTIONS.md',
  'opencode/BACKGROUND.md', 'src/background.js', 'src/doctor.js', 'opencode/skills/opencode-computer-use-setup/SKILL.md',
  'src/extension/tab-policy.js', 'backends/csharp/BrowserPanel.cs',
  'src/browser-preview.js', 'backends/csharp/BrowserPreview.cs', 'backends/csharp/PreviewChannel.cs',
  'src/browser-capacity.js', 'backends/csharp/TeamBar.cs',
  'src/browser-session.js', 'src/browser-pool.js', 'src/control-lease.js', 'src/chromium-pipe.js', 'src/extension/web-controls.js',
  'src/extension/manifest.json', 'src/extension/worker.js', 'src/tab-host.js', 'src/tab-session.js', 'src/tab-protocol.js', 'install-tabs.ps1', 'bin/opencode-cu-tab.cmd',
  'src/cli.js', 'src/opencode.js', 'src/install-opencode.js', 'backends/windows.ps1', 'bin/opencode-cu.cmd', 'install-opencode.ps1'];

export function documentedCommands(text) {
  return new Set([...text.matchAll(/opencode-cu\s+([a-z][a-z-]*)/g)].map((match) => match[1]));
}

export function checkContract(root) {
  const read = (file) => readFileSync(join(root, file), 'utf8');
  const manifest = JSON.parse(read('package.json'));
  const problems = [];
  for (const file of REQUIRED) if (!existsSync(join(root, file))) problems.push(`OpenCode integration is missing ${file}`);
  if (manifest.name !== 'opencode-computer-use') problems.push('package.json name must be opencode-computer-use');
  if (manifest.main !== 'opencode/plugin.js') problems.push('package.json main must be the native entry opencode/plugin.js');
  if (manifest.exports?.['.'] !== './opencode/plugin.js') problems.push('package.json must export the native OpenCode plugin at its root');
  if (manifest.exports?.['./mcp'] !== './opencode/mcp.js') problems.push('package.json must export ./mcp as ./opencode/mcp.js');
  if (manifest.bin?.['opencode-cu'] !== 'src/cli.js') problems.push('package.json bin must expose src/cli.js as opencode-cu');
  for (const entry of PUBLISHED) if (!manifest.files?.includes(entry)) problems.push(`package.json files[] must include ${entry}`);
  if (!manifest.engines?.node || Object.keys(manifest.engines).some((key) => key !== 'node'))
    problems.push('package.json engines must declare only Node.js');
  if (Object.keys(manifest.dependencies || {}).length || Object.keys(manifest.peerDependencies || {}).length)
    problems.push('the OpenCode distribution must not require runtime or peer dependencies');
  if (typeof OpenCodeComputerUse !== 'function') problems.push('the native OpenCode entry must export a plugin function');
  for (const [skill, expected] of [['opencode/SKILL.md', SKILL_NAME], [`opencode/skills/${SETUP_SKILL}/SKILL.md`, SETUP_SKILL]]) {
    if (!existsSync(join(root, skill))) continue;
    const frontmatter = readFrontmatter(read(skill));
    if (!frontmatter) problems.push('OpenCode skill has no YAML frontmatter block');
    const name = frontmatter && readField(frontmatter, 'name');
    const description = frontmatter && readField(frontmatter, 'description');
    if (name?.value !== expected) problems.push(`OpenCode skill must declare name: ${expected}`);
    if (!description?.value) problems.push('OpenCode skill frontmatter has no description');
    else if (description.style === 'plain' && description.value.includes(': '))
      problems.push('OpenCode skill description is a plain YAML scalar containing ": "');
  }
  const names = new Set();
  for (const command of COMMANDS) {
    if (names.has(command.name)) problems.push(`two commands are named "${command.name}"`);
    names.add(command.name);
    if (!NAME_PATTERN.test(command.name) || typeof command.run !== 'function' || !command.summary)
      problems.push(`command "${command.name}" needs a valid name, handler and summary`);
  }
  const documented = documentedCommands(read('README.md'));
  for (const command of documented) if (!names.has(command)) problems.push(`README.md documents "opencode-cu ${command}", which does not exist`);
  for (const command of names) if (!documented.has(command)) problems.push(`README.md never mentions "opencode-cu ${command}"`);
  return problems;
}
