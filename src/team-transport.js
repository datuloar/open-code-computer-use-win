import { spawn } from 'node:child_process';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { attachTeam, checkTeamMode, teamDriver } from './browser-team.js';
import { browserLimit } from './browser-capacity.js';
import { parseAnnounceSeconds } from './settings.js';

const script = fileURLToPath(import.meta.url);
const key = process.env.OPENCODE_CU_TEAM_KEY;
delete process.env.OPENCODE_CU_TEAM_KEY;

function settings() {
  if (!/^[a-f0-9]{64}$/.test(key ?? '')) throw Error('Expected a private 64-character lowercase hex team key');
  const mac = value => createHmac('sha256', key).update(value).digest();
  const name = 'opencode-cu-' + mac(homedir()).toString('hex').slice(0, 32);
  const path = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : '/tmp/' + name + '.sock';
  const policy = JSON.stringify([script, browserLimit(), parseAnnounceSeconds(process.env.OPENCODE_CU_ANNOUNCE_SECONDS),
    ...['PREVIEW', 'CURSOR_COLOR', 'SECOND_CURSOR_COLOR', 'BACKGROUND_ONLY', 'MAC_WINDOWLESS', 'FIXTURE_PID',
      'ROUTED', 'MAC_OWNER'].map(name => process.env['OPENCODE_CU_' + name])]);
  return { path, proof: (side, a, b) => mac(Buffer.concat([Buffer.from(side + policy), a, b])) };
}

function receive(socket) {
  return new Promise((resolve, reject) => {
    const clear = () => {
      socket.off('readable', read);
      socket.off('end', fail);
      socket.off('close', fail);
    };
    const fail = () => {
      clear();
      reject(Error('Local team disconnected during startup'));
    };
    const read = () => {
      const block = socket.read(32);
      if (block) {
        clear();
        if (block.length === 32) resolve(block);
        else reject(Error('Incomplete team handshake'));
      } else if (socket.destroyed || socket.readableEnded) fail();
    };
    socket.on('readable', read);
    socket.once('end', fail);
    socket.once('close', fail);
    read();
  });
}

async function authenticate(socket, proof, hosting) {
  const timer = setTimeout(() => socket.destroy(Error('Team connection timed out')), 5000);
  const own = randomBytes(32);
  try {
    socket.write(own);
    const peer = await receive(socket);
    const [a, b] = hosting ? [own, peer] : [peer, own];
    socket.write(proof(hosting ? 'host' : 'client', a, b));
    if (!timingSafeEqual(await receive(socket), proof(hosting ? 'client' : 'host', a, b)))
      throw Error('Team authentication failed. Check the server path, key and settings.');
  } finally { clearTimeout(timer); }
}

async function hostTeam() {
  const { path, proof } = settings();
  const driver = await teamDriver();
  const sockets = new Set();
  let shutdown;
  const server = createServer(async socket => {
    clearTimeout(shutdown);
    sockets.add(socket);
    socket.on('error', () => {});
    try {
      await authenticate(socket, proof, true);
      const finished = attachTeam(driver, socket, socket);
      socket.resume();
      await finished;
    } catch {
      socket.destroy();
    } finally {
      socket.destroy();
      sockets.delete(socket);
      if (!sockets.size && server.listening) shutdown = setTimeout(stop, 1000);
    }
  });
  const stop = () => {
    clearTimeout(shutdown);
    server.close();
    for (const socket of sockets) socket.destroy();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  if (process.platform !== 'win32') process.umask(0o077);
  try {
    server.listen(path);
    await once(server, 'listening');
    shutdown = setTimeout(stop, 10000);
    await once(server, 'close');
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
  } finally {
    clearTimeout(shutdown);
    await driver.close();
  }
}

async function joinTeam() {
  checkTeamMode();
  const { path, proof } = settings();
  const deadline = Date.now() + 7000;
  let child;
  for (;;) {
    const socket = connect(path);
    socket.on('error', () => {});
    try {
      await once(socket, 'connect');
    } catch (error) {
      socket.destroy();
      if (!['ENOENT', 'ECONNREFUSED', 'EBUSY'].includes(error.code) || Date.now() >= deadline)
        throw Error('Cannot connect to the local browser team');
      if (!child) {
        child = spawn(process.execPath, [script, '--host'], {
          windowsHide: true, detached: true, stdio: 'ignore', env: { ...process.env, OPENCODE_CU_TEAM_KEY: key },
        });
        child.unref();
      }
      await delay(100);
      continue;
    }
    try {
      await authenticate(socket, proof, false);
      return socket;
    } catch (error) {
      socket.destroy();
      throw error;
    }
  }
}

export async function serveTeam() {
  if (key === undefined) {
    const driver = await teamDriver();
    const stop = () => process.stdin.destroy();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    try { await attachTeam(driver, process.stdin, process.stdout); }
    finally { await driver.close(); }
    return;
  }
  const socket = await joinTeam();
  const stop = () => socket.destroy();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.stdin.once('error', stop);
  process.stdout.once('error', stop);
  socket.once('close', () => process.stdin.destroy());
  socket.pipe(process.stdout);
  process.stdin.pipe(socket);
  socket.resume();
}

if (process.argv[1] === script && process.argv[2] === '--host') await hostTeam();
