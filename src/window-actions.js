import { createHash } from 'node:crypto';
import { backgroundActions, backgroundCli, checkReference, checkTarget, isBrowserTarget, parseBackground } from './background.js';

const extras = ['area', 'batch', 'stroke', 'copy', 'paste', 'type'];
const keyCommands = ['Ctrl+A', 'Ctrl+C', 'Ctrl+V', 'Ctrl+Home', 'Ctrl+End', 'Shift+Left', 'Shift+Right', 'Backspace', 'Delete'];
const targets = ['set', 'append', 'toggle', 'select', 'expand', 'collapse', 'key', 'copy', 'paste', 'type', 'invoke', 'scroll', 'inspect'];
const string = { type: 'string' };
const stepFields = {
  action: { ...string, enum: targets }, ref: string, value: { ...string, maxLength: 2000 },
  expect: { ...string, maxLength: 2000 }, check_ref: string,
};
export const windowFields = {
  label: { ...string, maxLength: 12 }, color: { ...string, pattern: '^#[a-fA-F0-9]{6}$' },
  steps: { type: 'array', minItems: 1, maxItems: 8, items: {
    type: 'object', additionalProperties: false, required: ['action', 'ref'], properties: stepFields,
  } },
  expect: stepFields.expect, check_ref: string,
};
export const windowActions = [...backgroundActions, ...extras];
export const windowHelp = 'Bind inactive pid with optional label and #RRGGBB color. Before writing, area selects one native child by ref or frame+x+y. Use different children to share a window. Capture again for area-local coordinates. Batch 1-8 ref steps. expect checks field text. copy/paste are private. stroke uses x y pairs.';

function exactKeys(input, keys) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(k => !keys.includes(k))) throw Error('Unexpected window argument');
}

function field(value) {
  if (typeof value !== 'string' || value.length > 2000 || value.includes('\0'))
    throw Error('Expected up to 2000 characters without NUL');
  return value;
}

function parseStep(input, target) {
  exactKeys(input, Object.keys(stepFields));
  const { action, ref, value, expect, check_ref } = input;
  if (!targets.includes(action)) throw Error('Expected a window ref action');
  checkReference(ref);
  if (expect !== undefined) field(expect);
  if (check_ref !== undefined) {
    checkReference(check_ref);
    if (expect === undefined) throw Error('check_ref needs expect');
  }
  if (value !== undefined) field(value);
  if (['copy', 'paste', 'type'].includes(action)) {
    if (action === 'type' ? !value : value !== undefined) throw Error('Only type needs a nonempty value');
  } else if (action !== 'key' || !keyCommands.includes(value)) {
    backgroundCli({ action, target, ref, ...(value === undefined ? {} : { value }) });
  }
  return { action, target, ref, value, expect, check_ref };
}

export function windowPlan(input) {
  const { action, target, label, color, ...rest } = input;
  if (action === 'bind') {
    if (label !== undefined && (typeof label !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,11}$/u.test(label) || label.trim() !== label))
      throw Error('Use 1-12 letters, numbers, spaces, dots, underscores or dashes for label');
    if (color !== undefined && (typeof color !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(color))) throw Error('Use #RRGGBB for color');
    const bind = { action, ...rest };
    if (target !== undefined) throw Error('Bind creates a target');
    backgroundCli(bind);
    return [bind];
  }
  if (label !== undefined || color !== undefined) throw Error('Set label and color on bind only');
  if (action === 'capacity' || action === 'sessions') { backgroundCli(input); return [input]; }
  if (isBrowserTarget(checkTarget(target))) throw Error('Use an inactive native window');
  if (action === 'area') {
    if (rest.ref !== undefined) {
      exactKeys(rest, ['ref']);
      checkReference(rest.ref);
    } else {
      exactKeys(rest, ['frame', 'x', 'y']);
      if (!Number.isInteger(rest.x) || !Number.isInteger(rest.y) || typeof rest.frame !== 'string')
        throw Error('Choose a control ref or a window frame with integer x and y');
      backgroundCli({ action: 'click', target, ...rest });
    }
    return [input];
  }
  if (action === 'batch') {
    exactKeys(rest, ['steps']);
    if (!Array.isArray(rest.steps) || rest.steps.length < 1 || rest.steps.length > 8) throw Error('Expected 1-8 steps');
    return rest.steps.map(step => parseStep(step, target));
  }
  if (action === 'stroke') {
    exactKeys(rest, ['frame', 'value']);
    const { frame, value } = rest;
    if (typeof frame !== 'string' || !/^[a-f0-9]{24}$/.test(frame) ||
        typeof value !== 'string' || !/^\d{1,5} \d{1,5}(?: \d{1,5} \d{1,5}){1,31}$/.test(value) ||
        value.split(' ').some(n => Number(n) > 32767)) throw Error('stroke requires a frame and 2-32 local x y pairs');
    return [input];
  }
  if (targets.includes(action)) return [parseStep({ action, ...rest }, target)];
  if (!['tree', 'capture', 'click', 'drag'].includes(action)) throw Error('Use a window action');
  backgroundCli(input);
  return [input];
}

export function areaReceipt(response) {
  const match = /^([a-f0-9]{32}) (field|surface) (\d+) (\d+) (\d+) (\d+)$/.exec(response);
  if (!match) throw Error('Invalid area binding');
  const [x, y, width, height] = match.slice(3).map(Number);
  if (width < 2 || height < 2 || x + width > 8192 || y + height > 8192) throw Error('Invalid area bounds');
  return { key: match[1], kind: match[2], x, y, width, height };
}

export function areaPlan(area, steps) {
  const surface = area.kind === 'surface';
  const actions = surface ? ['click', 'drag', 'stroke'] : ['set', 'append', 'copy', 'paste', 'type'];
  const first = steps[0].ref;
  for (const { action, value, ref, check_ref } of steps) {
    if (ref !== first || check_ref !== undefined && check_ref !== ref)
      throw Error('Use a single field reference for all steps and checks in this area');
    if (['inspect', 'tree', 'capture'].includes(action) || actions.includes(action)) continue;
    if (!surface && action === 'key' && keyCommands.includes(value)) continue;
    throw Error('Action unavailable in this area. Use a separate window for shared commands.');
  }
}

function areaCoordinates(input, area) {
  const local = (n, axis) => {
    if (!Number.isInteger(n) || n < 0 || n >= (axis ? area.height : area.width))
      throw Error('Point outside the chosen area. Use coordinates from its own capture.');
    return n + (axis ? area.y : area.x);
  };
  if (input.action === 'stroke')
    return { ...input, value: input.value.split(' ').map((v, i) => local(Number(v), i % 2)).join(' ') };
  if (!['click', 'drag'].includes(input.action)) return input;
  const result = { ...input, x: local(input.x, 0), y: local(input.y, 1) };
  if (input.action === 'drag') {
    result.to_x = local(input.to_x, 0);
    result.to_y = local(input.to_y, 1);
  }
  return result;
}

export function windowOperands(input, area) {
  if (area) input = areaCoordinates(input, area);
  if (input.action === 'stroke') return { action: 'stroke', writes: true, target: input.target,
    operands: ['stroke', input.target, '', input.value, '', '', '6', input.frame, '0', '0', '0', '0'] };
  return parseBackground(backgroundCli(input).slice(1));
}

function snapshot(result) {
  const state = JSON.parse(result);
  if (!['Edit', 'Document'].includes(state.control?.role) || state.valueStatus !== 'available' ||
      state.truncated !== false || typeof state.value !== 'string') throw Error('Need complete unprotected field text');
  return field(state.value);
}

const fingerprint = text => createHash('sha256').update(text, 'utf16le').digest('hex').toUpperCase();
const split = text => Array.from(text);

export class WindowReview {
  check(action) {
    if (this.pending && !['tree', 'capture', 'inspect'].includes(action))
      throw Error('A prior action may have run. Read tree, inspect or capture before another edit.');
  }

  async submit(send) {
    this.pending = true;
    const output = await send();
    this.pending = !output.startsWith('VERIFIED ');
    return output;
  }

  observed() { this.pending = false; }
}

export class WindowEditor {
  reset() {
    this.selection = undefined;
    this.clip = undefined;
  }

  async edit({ action, target, ref, value }, dispatch) {
    const key = action === 'key' ? value : action;
    if (key === 'copy' || key === 'Ctrl+C') this.clip = undefined;
    const before = snapshot(await dispatch({ action: 'inspect', target, ref }));
    const hash = fingerprint(before);
    const chars = split(before);
    if (this.selection?.ref === ref && this.selection.hash !== hash && key !== 'Ctrl+A' && key !== 'copy' && key !== 'paste') {
      this.selection = undefined;
      throw Error('Field changed since selection. Inspect before editing');
    }
    let { anchor, end } = this.selection?.ref === ref && this.selection.hash === hash
      ? this.selection : { anchor: chars.length, end: chars.length };
    let start = Math.min(anchor, end);
    let stop = Math.max(anchor, end);
    if (key === 'copy' || key === 'Ctrl+C') {
      if (key === 'Ctrl+C' && start === stop) throw Error('Select text in this worker before Ctrl+C');
      this.clip = key === 'copy' ? before : chars.slice(start, stop).join('');
      return 'VERIFIED private copy ' + this.clip.length + ' chars';
    }
    if (key === 'Ctrl+A') { anchor = 0; end = chars.length; }
    else if (key === 'Ctrl+Home') anchor = end = 0;
    else if (key === 'Ctrl+End') anchor = end = chars.length;
    else if (key === 'Shift+Left') end = Math.max(0, end - 1);
    else if (key === 'Shift+Right') end = Math.min(chars.length, end + 1);
    else {
      if (key === 'paste') { start = 0; stop = chars.length; }
      if (start === stop && key === 'Backspace') start = Math.max(0, start - 1);
      if (start === stop && key === 'Delete') stop = Math.min(chars.length, stop + 1);
      const inserted = key === 'paste' || key === 'Ctrl+V' ? this.clip : key === 'type' ? value : '';
      if (inserted === undefined) throw Error('Private clipboard is empty');
      const next = field(chars.slice(0, start).join('') + inserted + chars.slice(stop).join(''));
      this.selection = undefined;
      const result = await dispatch({ action: 'set', ref, target, value: next }, hash);
      if (!result.startsWith('VERIFIED set ')) throw Error('Could not verify field edit');
      const caret = start + split(inserted).length;
      this.selection = { ref, hash: fingerprint(next), anchor: caret, end: caret };
      return 'VERIFIED private edit ' + next.length + ' chars';
    }
    this.selection = { ref, hash, anchor, end };
    return 'VERIFIED private selection ' + Math.abs(end - anchor) + ' chars';
  }
}

export async function executeWindowPlan(steps, editor, dispatch, check, batch) {
  const results = [];
  for (const [index, step] of steps.entries()) {
    const { expect, check_ref, ...params } = step;
    const { action, value, target, ref } = params;
    if (value === undefined) delete params.value;
    try {
      check();
      let result;
      if (['copy', 'paste', 'type'].includes(action) || action === 'key' && keyCommands.includes(value)) {
        result = await editor.edit(params, dispatch);
      } else {
        if (action !== 'inspect' && action !== 'tree' && action !== 'capture') editor.selection = undefined;
        result = await dispatch(params);
      }
      check();
      if (expect !== undefined) {
        const observed = action === 'inspect' && (!check_ref || check_ref === ref)
          ? result : await dispatch({ action: 'inspect', target, ref: check_ref ?? ref });
        if (snapshot(observed) !== expect) throw Error('Expected text did not match');
        result = 'VERIFIED expected field after ' + action;
      }
      if (!batch) return result;
      results.push(action === 'inspect' && expect === undefined ? JSON.parse(result) : result);
      if (index + 1 < steps.length && action !== 'inspect' && !result.startsWith('VERIFIED '))
        throw Error('Result unverified');
    } catch (error) {
      if (!batch) throw error;
      throw Error('Stopped at step ' + (index + 1) + ' (' + action + '), ' + index +
        ' prior steps completed. Inspect before retrying. ' + error.message);
    }
  }
  return JSON.stringify({ completed: results.length, results });
}
