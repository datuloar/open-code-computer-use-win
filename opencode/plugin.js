import { randomUUID } from 'node:crypto';
import { createOpenCodeHooks } from '../src/opencode.js';

export default async function OpenCodeComputerUse(_context, options = {}) {
  if (process.platform === "darwin") return { config: async config => {
    const { configure } = await import("../src/macos.js");
    configure(config, options.node || "node");
  }, dispose: async () => {} };
  return createOpenCodeHooks({ owner: `opencode:${randomUUID()}`, node: options.node || 'node' });
}
