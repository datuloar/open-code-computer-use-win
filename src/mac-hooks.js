import { randomUUID } from 'node:crypto';
import { ControlLease } from './control-lease.js';
import { configure } from './macos.js';

export function macHooks(node) {
  const owner = randomUUID();
  const leases = new Map();

  function release(id) {
    leases.get(id)?.revoke();
    leases.delete(id);
  }

  return {
    async config(config) {
      configure(config,node);
      const server = config.mcp.computer;
      server.environment = {...server.environment,OPENCODE_CU_MAC_OWNER:owner};
    },
    async 'tool.execute.before'(input,output) {
      const id = input.sessionID;
      if (!input.tool.startsWith('computer_')) return release(id);
      if (!id) throw Error('Missing OpenCode session ID');
      output.args ??= {};
      if (!leases.has(id)) leases.set(id,ControlLease.create(owner,'mac'));
      output.args._cu = leases.get(id).id;
    },
    async 'tool.execute.after'(input) {
      if(input.tool?.startsWith('computer_') && input.args)delete input.args._cu;
    },
    async event({event}) {
      const info = event.properties?.info;
      const id = event.properties?.sessionID ?? info?.sessionID ?? info?.id;
      if (['session.idle','session.error','session.deleted','permission.asked'].includes(event.type)
          || (event.type === 'session.status' && event.properties?.status?.type === 'idle')
          || (event.type === 'message.updated' && info?.role === 'assistant' && info.time?.completed
              && info.finish && !['tool-calls','unknown'].includes(info.finish))) release(id);
    },
    async dispose() {
      for (const id of leases.keys()) release(id);
    }
  };
}
