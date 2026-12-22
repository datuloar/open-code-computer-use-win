import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMANDS,
  commandIsGated,
  controlArgs,
  findCommand,
  parseControlArgs,
  parseOverlayFlags,
  parseReadArgs,
  parseShotArgs,
  parseWindowArgs,
  renderHelp,
  touchPairArgs,
} from '../src/commands.js';

test('touch-pair is gated and keeps each complete window identity beside its own frame', () => {
  const command = findCommand('touch-pair');
  const a = '-10:120:12345 ' + '1'.repeat(24) + ' 2 3 32767 12';
  const b = '48:120:12345 ' + '2'.repeat(24) + ' 15 16 17 18';
  assert.equal(commandIsGated(command, []), true);
  assert.deepEqual(touchPairArgs(a, b), [...a.split(' '), ...b.split(' ')]);
  assert.throws(() => touchPairArgs(a, b.replace('48:', '-10:')), /differ/);
  assert.throws(() => touchPairArgs(a.replace('-10:120:12345', '10'), b), /target/);
  assert.throws(() => touchPairArgs(a, b.replace('17', '9999999999999999999')), /integer/);
  const path = b + ' 22 17 45 70';
  assert.deepEqual(touchPairArgs(path, a), [...path.split(' '), ...a.split(' ')]);
  assert.doesNotThrow(() => touchPairArgs(a, b + ' 15 16'));
  for (const suffix of [' 17 18', ' 9', ' 40000 2', ' 32767 25', ' 2 3 4 5'.repeat(16)])
    assert.throws(() => touchPairArgs(a, b + suffix));
});

test('one target shares one touch frame and rejects contact regions without clearance', () => {
  const target = '10:20:30 ' + 'c'.repeat(24) + ' ';
  const a = target + '30 120 80 50 110 110';
  for (const b of ['122 140 175 60', '10 132 140 155', '18 25 18 115', '85 38 160 12'])
    assert.deepEqual(touchPairArgs(a, target + b), [...a.split(' '), ...(target + b).split(' ')]);
  for (const b of ['121 140 175 60', '10 131 140 155', '10 28 80 118 150 28', '110 110 30 120'])
    assert.throws(() => touchPairArgs(a, target + b), /12 pixels/);
  assert.throws(() => touchPairArgs(a, target.replace('c', 'd') + '140 120 220 70'), /frames differ/);
});

test('command names are unique, kebab-case and documented for --help', () => {
  const names = COMMANDS.map((command) => command.name);
  assert.equal(new Set(names).size, names.length, 'two commands share a name');
  for (const command of COMMANDS) {
    assert.match(command.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(typeof command.run, 'function', `${command.name} has no handler`);
    assert.ok(command.summary, `${command.name} has no summary`);
  }
});

test('control inspection and waits validate their bounds before any backend work', () => {
  const inspected = parseControlArgs(['Test editor', '--pid', '1234', '--max-chars', '250']);
  assert.equal(inspected.needle, 'Test editor');
  assert.equal(inspected.pid, 1234);
  assert.equal(inspected.maxChars, 250);
  const waited = parseControlArgs(['Save', '--seconds', '1.5', '--state', 'exists', '--title', 'Test window'], true);
  assert.equal(waited.seconds, 1.5);
  assert.equal(waited.state, 'exists');
  assert.equal(waited.title, 'Test window');
  for (const value of ['0', '2001', 'bad']) assert.throws(() => parseControlArgs(['Field', '--max-chars', value]), /max chars/);
  for (const value of ['0', '-1', '31', 'Infinity', 'NaN', ''])
    assert.throws(() => parseControlArgs(['Field', '--seconds', value], true), /conditional wait seconds/);
  assert.throws(() => parseControlArgs(['Field', '--state', 'clicked'], true), /control state must be/);
  assert.throws(() => parseControlArgs(['Field', '--depth', '20']), /documented control flags/);
  assert.throws(() => parseControlArgs([]), /name of the control/);
});

test('the help lists every command and no command that does not exist', () => {
  const help = renderHelp();
  const names = new Set(COMMANDS.map((command) => command.name));
  for (const name of names) {
    assert.ok(help.includes(`opencode-cu ${name}`), `${name} is missing from --help`);
  }
  for (const [, mentioned] of help.matchAll(/opencode-cu ([a-z][a-z-]*)/g)) {
    assert.ok(names.has(mentioned), `--help mentions "opencode-cu ${mentioned}", which does not exist`);
  }
});

test('only the command that injects input is gated', () => {
  const gated = COMMANDS.filter((command) => command.gated).map((command) => command.name).sort();
  assert.deepEqual(gated, ['background', 'click', 'clipboard', 'drag', 'focus', 'invoke', 'key', 'keys', 'move', 'run', 'tap', 'touch-pair', 'type', 'wait-window', 'wheel']);
});

test('references require an observed row, tree depth and fingerprint', () => {
  const ref = '120-20-0123456789abcdef';
  assert.deepEqual(controlArgs(['--ref', ref, '--pid', '42']), ['', '-Reference', ref, '-TargetPid', '42']);
  for (const invalid of ['42', '1-1-a', '0-6-0123456789abcdef', '121-6-0123456789abcdef',
    '4-21-0123456789abcdef', '1-0-0123456789abcdef', ref + '0'])
    assert.throws(() => controlArgs(['--ref', invalid]), /complete ref/);
  for (const extra of [['Save'], ['--role', 'Button'], ['--ref', ref], ['--all'], ['--depth', '2']])
    assert.throws(() => controlArgs(['--ref', ref, ...extra]));
  assert.throws(() => parseWindowArgs(['--ref', ref]), /unknown flag/);
  assert.throws(() => parseWindowArgs(['--numbered']), /unknown flag/);
  assert.throws(() => controlArgs([]), /control name or ref/);
});

test('doctor and self-test are the only commands that run off Windows', () => {
  const portable = COMMANDS.filter((command) => command.windowsOnly === false).map((command) => command.name).sort();
  assert.deepEqual(portable, ['doctor', 'self-test']);
});

test('findCommand rejects an unknown name with a helpful message', () => {
  assert.throws(() => findCommand('nope'), /unknown command "nope"/);
});

test('findCommand returns the table entry', () => {
  assert.equal(findCommand('shot').name, 'shot');
});

test('key releases are allowed when the indicator is gone, while key presses remain gated', () => {
  const key = findCommand('key');
  assert.equal(commandIsGated(key, ['Ctrl', 'up']), false);
  assert.equal(commandIsGated(key, ['Ctrl', 'down']), true);
  assert.equal(commandIsGated(key, ['Enter']), true);
  assert.throws(() => parseWindowArgs(['--pid', '0']), /pid must be between/);
  assert.throws(() => parseWindowArgs(['--pid', '9999999999999999999']), /safe integer/);
});

test('overlay flags parse into announce seconds and the one-shot actions', () => {
  assert.deepEqual(parseOverlayFlags([], {}), { announce: 3, quiet: false, hideCursor: false, oneShot: null });
  assert.deepEqual(parseOverlayFlags(['--announce', '0', '--hide-cursor']), {
    announce: 0,
    quiet: false,
    hideCursor: true,
    oneShot: null,
  });
  assert.equal(parseOverlayFlags(['--stop']).oneShot, 'stop');
  assert.equal(parseOverlayFlags(['--restore-cursor']).oneShot, 'restore-cursor');
});

test('a visible agent label belongs to one foreground turn', () => {
  for (const agent of 'ABCDEF') {
    const options = parseOverlayFlags(['--agent', agent], {});
    assert.equal(options.agent, agent);
    assert.equal(options.hideCursor, false);
    assert.equal(options.announce, 3);
  }
  for (const bad of [[], ['a'], ['A B'], ['G'], ['A', '--agent', 'B'], ['A', '--quiet'],
    ['A', '--stop'], ['A', '--restore-cursor'], ['A', '--background', '1:2:3']])
    assert.throws(() => parseOverlayFlags(['--agent', ...bad]), /agent/);
});

test('overlay rejects nonsense, out-of-range announcements and mixed intents', () => {
  assert.throws(() => parseOverlayFlags(['--nonsense']), /unknown overlay flag/);
  assert.throws(() => parseOverlayFlags(['--announce', '99']), /between 0 and 30/);
  assert.throws(() => parseOverlayFlags(['--announce', 'soon']), /must be an integer/);
  assert.throws(() => parseOverlayFlags(['--stop', '--restore-cursor']), /not both/);
  assert.throws(() => parseOverlayFlags(['--stop', '--quiet']), /only applies while starting/);
  assert.throws(() => parseOverlayFlags(['--stop', '--hide-cursor']), /only applies while starting/);
});

test('countdown configuration is validated and explicit flags override it without blocking cleanup', () => {
  const environment = { OPENCODE_CU_ANNOUNCE_SECONDS: '5' };
  assert.equal(parseOverlayFlags([], environment).announce, 5);
  assert.equal(parseOverlayFlags(['--announce', '7'], environment).announce, 7);
  assert.equal(parseOverlayFlags([], { OPENCODE_CU_ANNOUNCE_SECONDS: '0' }).announce, 0);
  assert.equal(parseOverlayFlags([], { OPENCODE_CU_ANNOUNCE_SECONDS: '30' }).announce, 30);
  for (const value of ['bad', '1.5', '', '-1', '31', '9007199254740992']) {
    const invalid = { OPENCODE_CU_ANNOUNCE_SECONDS: value };
    assert.throws(() => parseOverlayFlags([], invalid), /OPENCODE_CU_ANNOUNCE_SECONDS must be/);
    assert.equal(parseOverlayFlags(['--announce', '2'], invalid).announce, 2);
    assert.equal(parseOverlayFlags(['--stop'], invalid).oneShot, 'stop');
    assert.equal(parseOverlayFlags(['--restore-cursor'], invalid).oneShot, 'restore-cursor');
  }
});

test('shot takes one path, an optional region, and nothing else', () => {
  assert.deepEqual(parseShotArgs([]), { file: undefined, region: null });
  assert.deepEqual(parseShotArgs(['out.png']), { file: 'out.png', region: null });
  assert.deepEqual(parseShotArgs(['out.png', '--region', '10', '20', '30', '40']), {
    file: 'out.png',
    region: [10, 20, 30, 40],
  });
  assert.throws(() => parseShotArgs(['--region', '10', '20']), /--region needs x y width height/);
  assert.throws(() => parseShotArgs(['--region', '10', '20', '0', '40']), /must be positive/);
  assert.throws(() => parseShotArgs(['--region', '10', '20', '30', 'tall']), /must be an integer/);
  assert.throws(() => parseShotArgs(['--crop']), /unknown shot flag/);
  assert.throws(() => parseShotArgs(['one.png', 'two.png']), /writes one file/);
});

test('read takes a region, a language and --json, nothing positional', () => {
  assert.deepEqual(parseReadArgs([]), { region: null, language: null, json: false });
  assert.deepEqual(parseReadArgs(['--region', '1', '2', '3', '4', '--lang', 'en-US', '--json']), {
    region: [1, 2, 3, 4],
    language: 'en-US',
    json: true,
  });
  assert.throws(() => parseReadArgs(['--lang']), /language tag/);
  assert.throws(() => parseReadArgs(['stray']), /flags only/);
  assert.throws(() => parseReadArgs(['--zoom', '2']), /unknown read flag/);
});

test('window flags pick one window and bound the depth', () => {
  assert.deepEqual(parseWindowArgs(['Save', 'as', '--title', 'Notepad', '--json']), {
    rest: ['Save', 'as'],
    depth: null,
    pid: null,
    title: 'Notepad',
    json: true,
    all: false,
  });
  assert.equal(parseWindowArgs(['--pid', '42', '--depth', '3']).pid, 42);
  assert.throws(() => parseWindowArgs(['--pid', '1', '--title', 'x']), /pass one of them/);
  assert.throws(() => parseWindowArgs(['--depth', '0']), /between 1 and 20/);
  assert.throws(() => parseWindowArgs(['--depth', '99']), /between 1 and 20/);
  assert.throws(() => parseWindowArgs(['--everything']), /unknown flag/);
});

test('named controls accept an observed role without changing window selection', () => {
  const options = parseWindowArgs(['Oval', '--pid', '42', '--role', 'Button'], true);
  assert.equal(options.role, 'Button');
  assert.equal(options.pid, 42);
  assert.deepEqual(options.rest, ['Oval']);
  assert.equal(parseControlArgs(['Oval', '--role', 'ListItem']).role, 'ListItem');
  assert.equal(parseControlArgs(['Oval', '--role', 'button', '--seconds', '1'], true).role, 'button');
  assert.throws(() => parseWindowArgs(['--role', 'Button']), /unknown flag/);
  for (const role of [undefined, '', '--pid', 'Button.*', 'x'.repeat(41)])
    assert.throws(() => parseWindowArgs(['Oval', '--role', role], true), /role must be/);
});
