import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { indicatorOwner, requestIndicatorStop, root, sleep } from './backend.js';
import { TOOLS, isInputTool } from './mcp.js';
import { parseAnnounceSeconds } from './settings.js';
import { ControlLease, isolatedCall } from './control-lease.js';
import { browserLimit } from './browser-capacity.js';

export const SERVER_NAME = 'computer';
export const SKILL_NAME = 'opencode-computer-use';
export const SETUP_SKILL = 'opencode-computer-use-setup';
export const pluginUrl = pathToFileURL(join(root, 'opencode', 'plugin.js')).href;
export const instructionsPath = join(root, 'opencode', 'INSTRUCTIONS.md');
export const backgroundInstructionsPath = join(root, 'opencode', 'BACKGROUND.md');
const computerTools = new Map(TOOLS.map((tool) => [`${SERVER_NAME}_${tool.name}`, tool]));

export function configureOpenCode(config, { node = 'node', owner, announceSeconds, mode, preview, cursorColor, secondCursorColor, maxBrowsers } = {}) {
  if (config.mcp !== undefined && (!config.mcp || typeof config.mcp !== 'object' || Array.isArray(config.mcp)))
    throw new Error('OpenCode mcp must be an object');
  if (config.plugin !== undefined && !Array.isArray(config.plugin)) throw new Error('OpenCode plugin must be an array');
  if (config.instructions !== undefined && !Array.isArray(config.instructions))
    throw new Error('OpenCode instructions must be an array');
  const existing = config.mcp?.[SERVER_NAME];
  const entry = join(root, 'opencode', 'mcp.js');
  if (existing && (!Array.isArray(existing.command) || existing.command[1] !== entry))
    throw new Error('the OpenCode MCP name "computer" is already in use; rename that entry before installing');
  const environment = existing?.environment || {};
  const visuals = {};
  if (maxBrowsers !== undefined) visuals.OPENCODE_CU_MAX_BROWSERS = String(browserLimit(maxBrowsers));
  if (preview !== undefined) {
    if (!/^(Clicks|Actions|Off)$/i.test(preview)) throw new Error('preview must be Clicks, Actions or Off');
    visuals.OPENCODE_CU_PREVIEW = preview.toLowerCase();
  }
  for (const [key, color] of [['OPENCODE_CU_CURSOR_COLOR', cursorColor], ['OPENCODE_CU_SECOND_CURSOR_COLOR', secondCursorColor]]) {
    if (color === undefined) continue;
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error(key + ' requires #RRGGBB');
    visuals[key] = color;
  }
  if (mode !== undefined && !/^(?:Both|BackgroundOnly)$/i.test(mode)) throw new Error('mode must be Both or BackgroundOnly');
  const restricted = mode === undefined ? environment.OPENCODE_CU_BACKGROUND_ONLY : /^backgroundonly$/i.test(mode) ? '1' : '0';
  if (restricted !== undefined && !['0', '1'].includes(restricted)) throw new Error('invalid OPENCODE_CU_BACKGROUND_ONLY setting');
  const announcement = announceSeconds ?? environment.OPENCODE_CU_ANNOUNCE_SECONDS;
  if (announcement !== undefined) parseAnnounceSeconds(announcement, 'OPENCODE_CU_ANNOUNCE_SECONDS');
  config.mcp = {
    ...config.mcp,
    [SERVER_NAME]: {
      ...existing,
      type: 'local',
      command: [node, entry],
      enabled: existing?.enabled ?? true,
      timeout: existing?.timeout ?? 120000,
      environment: { ...environment, ...visuals, ...(owner ? { OPENCODE_CU_OWNER: owner, OPENCODE_CU_ROUTED: '1' } : {}),
        ...(restricted !== undefined ? { OPENCODE_CU_BACKGROUND_ONLY: restricted } : {}),
        ...(announcement !== undefined ? { OPENCODE_CU_ANNOUNCE_SECONDS: String(parseAnnounceSeconds(announcement)) } : {}) },
    },
  };
  return config;
}

export function createOpenCodeHooks({ owner, node, readOwner = indicatorOwner, stop = requestIndicatorStop, pause = sleep }) {
  const sessions = new Map();
  let enabled = true;
  let restricted = false;
  let max = 6;
  const forget = entry => {
    if (sessions.get(entry.id) === entry) sessions.delete(entry.id);
  };
  const stopSession = async id => {
    const entry = sessions.get(id);
    if (!entry) return;
    if (entry.stopping) return entry.stopping;
    entry.stopping = (async () => {
      entry.lease.revoke();
      for (let attempt = 0; attempt < 200; attempt++) {
        const ownsDesktop = !entry.web && !entry.native && readOwner() === owner;
        if (ownsDesktop) stop(owner);
        if (!entry.lease.active() && !ownsDesktop) return forget(entry);
        await pause(50);
      }
      throw new Error('OpenCode control did not stop; press ESC before continuing');
    })().finally(() => { entry.stopping = null; });
    return entry.stopping;
  };
  return {
    config: async (config) => {
      configureOpenCode(config, { node, owner });
      enabled = config.mcp[SERVER_NAME].enabled !== false;
      restricted = config.mcp[SERVER_NAME].environment.OPENCODE_CU_BACKGROUND_ONLY === '1';
      max = browserLimit(config.mcp[SERVER_NAME].environment.OPENCODE_CU_MAX_BROWSERS);
      if (enabled)
        config.instructions = [...new Set([...(config.instructions || []), restricted ? backgroundInstructionsPath : instructionsPath])];
    },
    'tool.execute.before': async (input, output) => {
      const id = input.sessionID;
      if (!input.tool.startsWith(`${SERVER_NAME}_`)) {
        await stopSession(id);
        return;
      }
      if (Object.hasOwn(output.args || {}, '_cu')) throw new Error('session binding is reserved for OpenCode');
      if (restricted && !['computer_windows', 'computer_background'].includes(input.tool)
        && !(input.tool === 'computer_indicator' && output.args?.action === 'stop'))
        throw new Error('only background window actions are enabled');
      const tool = computerTools.get(input.tool);
      const startsInput = isInputTool(tool, output.args)
        || (input.tool === `${SERVER_NAME}_indicator` && output.args?.action === 'start');
      const stopCall = tool?.name === 'indicator' && output.args?.action === 'stop';
      const status = tool?.name === 'background' && ['sessions', 'capacity'].includes(output.args?.action);
      for (const entry of sessions.values()) {
        if (!entry.stopping && !entry.pending && !entry.lease.active()
            && (!entry.lease.kind() || (!entry.web && !entry.native && readOwner() !== owner))) {
          entry.lease.revoke();
          forget(entry);
        }
      }
      let entry = sessions.get(id);
      if (status) return;
      if (!id) throw new Error('OpenCode session identity is required');
      if (entry?.stopping) throw new Error('wait for this session to stop');
      const web = isolatedCall(tool?.name, output.args);
      const startingWindow = tool?.name === 'background' && output.args?.action === 'bind' && output.args.parallel === true;
      const native = startingWindow || Boolean(entry?.native && tool?.name === 'background' && !web);
      const startingWeb = web && ['edge', 'chrome'].includes(output.args.action);
      if (entry?.pending && !stopCall) throw new Error('wait for the previous input call in this session');
      if (entry && !stopCall && (entry.web !== web || entry.native !== native))
        throw new Error('stop this session before switching modes');
      if (!entry && sessions.size && !(web && [...sessions.values()].every(s => s.web))
          && !((native || tool?.name === 'windows') && [...sessions.values()].every(s => s.native)))
        throw new Error('another OpenCode session is using the desktop; wait for it to finish');
      if (web && !entry && !startingWeb) throw new Error('unknown browser session; start your own browser');
      if (entry && startingWeb) throw new Error('stop this browser before starting another');
      if (entry && startingWindow) throw new Error('stop this window before binding another');
      if (!entry && (startsInput || startingWindow)) {
        if (web && sessions.size >= max) throw new Error('isolated browsers are busy; wait for a session to finish');
        if (native && sessions.size >= 6) throw new Error('window agents are busy');
        const lease = ControlLease.create(owner, web ? 'web' : native ? 'window' : 'desktop');
        entry = { id, web, native, lease };
        sessions.set(id, entry);
      }
      if (entry) {
        output.args._cu = entry.lease.id;
        if (startsInput || native) entry.pending = true;
      }
    },
    'tool.execute.after': async input => {
      const entry = sessions.get(input.sessionID);
      if (!entry?.lease || input.args?._cu !== entry.lease.id) return;
      delete input.args._cu;
      entry.pending = false;
      if (input.tool === 'computer_indicator' && input.args.action === 'stop'
          || !entry.lease.active() && (entry.web || entry.native || readOwner() !== owner))
        await stopSession(input.sessionID);
    },
    event: async ({ event }) => {
      const info = event.properties?.info;
      const id = event.properties?.sessionID ?? info?.sessionID ?? info?.id;
      if (!sessions.has(id)) return;
      if (['session.idle', 'session.error', 'session.deleted', 'permission.asked'].includes(event.type)
        || (event.type === 'session.status' && event.properties?.status?.type === 'idle')
        || (event.type === 'message.updated' && info?.role === 'assistant' && info.time?.completed
          && info.finish && !['tool-calls', 'unknown'].includes(info.finish))) await stopSession(id);
    },
    'experimental.session.compacting': async (input, output) => {
      await stopSession(input.sessionID);
      if (!enabled) return;
      if (restricted) {
        output.context.push('Background only. Use computer_background bind for an inactive window, edge/chrome for an isolated page with optional label query, or edge_tab/chrome_tab with the user-shared origin as url. Use follow with a same-origin hyperlink ref, keep target and use fresh refs. Stop on completion. Never switch focus or send global input.');
        return;
      }
      output.context.push('Desktop control: load opencode-computer-use before input if needed. Reuse the observed target pid; prefer targeted find/tap. Use find with details:true for field values; require valueStatus available and truncated false for an exact match. Use wait with text and pid for conditional readiness. Fall back to cropped OCR or vision. Reobserve after layout changes; inspect partial input before retrying. Keep related computer_* calls sequential, then stop computer_indicator before leaving the GUI. Physical ESC means stop and ask the user.');
    },
    dispose: async () => { await Promise.all([...sessions.keys()].map(stopSession)); },
  };
}
