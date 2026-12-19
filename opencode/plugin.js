import { randomUUID } from 'node:crypto';
import { createOpenCodeHooks } from '../src/opencode.js';

export default async function OpenCodeComputerUse(_context, options = {}) {
  if (process.platform === 'darwin') {
    const { macHooks } = await import('../src/mac-hooks.js');
    return macHooks(options.node || 'node');
  }
  return createOpenCodeHooks({ owner: `opencode:${randomUUID()}`, node: options.node || 'node' });
}
