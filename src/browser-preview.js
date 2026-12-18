import { createConnection } from 'node:net';

const actions = ['click', 'drag', 'invoke', 'toggle', 'select', 'set', 'append'];

export function previewEnabled(action) {
  const mode = (process.env.OPENCODE_CU_PREVIEW ?? 'clicks').toLowerCase();
  return actions.includes(action) && (mode === 'actions' || mode === 'clicks' && actions.indexOf(action) < 4);
}

export function previewPacket(task, box, data) {
  if (!previewEnabled(task.action) || !Array.isArray(box) || box.length !== 4 || !box.every(Number.isSafeInteger)) return;
  const [left, top, width, height] = box;
  const pixel = task.action === 'click' || task.action === 'drag';
  const x = pixel ? task.x : Math.round(left + width / 2);
  const y = pixel ? task.y : Math.round(top + height / 2);
  const toX = task.to_x ?? x;
  const toY = task.to_y ?? y;
  if (![x, y, toX, toY].every(Number.isInteger) || Math.min(x, y, toX, toY) < 0 ||
      Math.max(x, toX) >= 1280 || Math.max(y, toY) >= 800 || width < 1 || height < 1) return;
  const png = Buffer.from(data, 'base64');
  if (png.length < 24 || png.length > 8000000) return;
  const packet = Buffer.alloc(40 + png.length);
  [png.length, actions.indexOf(task.action), x, y, toX, toY, Math.max(left, 0), Math.max(top, 0),
    Math.min(left + width, 1280), Math.min(top + height, 800)].forEach((value, i) => packet.writeInt32LE(value, 4 * i));
  png.copy(packet, 40);
  return packet;
}

export async function showPreview(target, task, box, data, signal) {
  const packet = previewPacket(task, box, data);
  if (!packet || signal?.aborted) return false;
  return new Promise(resolve => {
    const socket = createConnection({ path: '\\\\.\\pipe\\opencode-cu-preview-' + target.split(':')[1] });
    const close = shown => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      socket.destroy();
      resolve(shown);
    };
    const abort = () => close(false);
    const timer = setTimeout(abort, 1500);
    signal?.addEventListener('abort', abort, { once: true });
    socket.once('connect', () => socket.write(packet));
    socket.once('data', ack => close(ack[0] === 1));
    socket.once('error', abort);
    socket.once('end', abort);
  });
}
