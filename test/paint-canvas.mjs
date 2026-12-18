export const plan = [
  [['sky', 2, 1, 1078, 378], ['water', 2, 374, 1078, 618]],
  [['ridge', 2, 248, 1078, 374], ['sun', 588, 114, 778, 304]],
  [['peak', 2, 132, 555, 374], ['cloud', 786, 127, 1018, 162]],
  [['ridge', 757, 205, 1078, 376], ['cloud', 348, 97, 537, 125]],
  [['headland', 2, 273, 450, 413], ['light', 669, 376, 696, 590]],
  [['headland', 1078, 274, 782, 407], ['birds', 475, 174, 599, 218]],
  [['shore', 2, 504, 533, 618], ['boat', 590, 393, 678, 489]],
  [['shore', 1078, 459, 736, 618], ['birds', 758, 73, 845, 101]],
  [['pine', 221, 316, 223, 553], ['pine', 928, 272, 929, 523]],
  [['pine', 138, 248, 139, 538], ['pine', 989, 188, 991, 537]],
  [['pine', 59, 160, 62, 543], ['pine', 1041, 138, 1043, 516]],
  [['pine', 302, 405, 304, 568], ['pine', 842, 369, 846, 560]],
];

export function paint(canvas, marks) {
  const c = canvas.getContext('2d');
  c.fillStyle = '#f6e8d8';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const polygon = (color, ...points) => {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.closePath();
    c.fill();
  };
  const rect = (fill, x, y, w, h) => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  };
  const gradient = (top, bottom, ...colors) => {
    const fill = c.createLinearGradient(0, top, 0, bottom);
    colors.forEach((value, i) => fill.addColorStop(i / (colors.length - 1), value));
    return fill;
  };
  const pine = (x, y, h, color) => {
    polygon(color, x - h * .016, y, x + h * .016, y, x, y - h);
    for (let i = 1; i < 18; i++) {
      const cy = y - h + i * h * .049;
      const span = h * (.008 + i * .009);
      for (const sign of [-1, 1]) {
        const d = sign * span * (.55 + random() * .6);
        polygon(color, x, cy - h * .095, x + d * .63, cy, x + d, cy + h * .029,
          x + d * .56, cy + h * .019, x + d * .7, cy + h * .04, x, cy + h * .012);
      }
    }
  };
  let seed = 1;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const mark of marks.slice().sort((a, b) => a.z - b.z)) {
    const { tool, path } = mark;
    const [x, y] = path[0];
    const [u, v] = path[path.length - 1];
    const w = u - x, h = v - y;
    seed = mark.z + 53;
    if (tool === 'sky') {
      rect(gradient(y, v, '#35517f', '#926ca0', '#f69180', '#ffbc77', '#ffe6ad'), 0, 0, 1080, v);
      for (let i = 0; i < 100; i++) {
        const r = random() * 1.8;
        rect('#fff4d67a', random() * 1080, random() * 132, r, r);
      }
    }
    if (tool === 'water') {
      rect(gradient(y, 620, '#ffc793', '#d4858a', '#646c94', '#2b5271'), 0, y, 1080, 620 - y);
      for (let i = 0; i < 650; i++) {
        rect(i % 2 ? '#fbd4c041' : '#28336430', random() * 1080, y + random() * h, random() * 90, 1 + random());
      }
    }
    if (tool === 'sun') {
      for (const scale of [1.62, 1.28, 1]) {
        c.fillStyle = scale === 1 ? gradient(y, v, '#fff5cb', '#ffcb68') : '#ffba6f24';
        c.beginPath();
        c.ellipse(x + w / 2, y + h / 2, w * scale / 2, h * scale / 2, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    if (tool === 'cloud') {
      for (let i = 0; i < 20; i++) {
        const p = random();
        rect('#ffd9bb50', x + w * p * .9, y + random() * h, (1 - p) * w * random(), 1 + random() * 3);
      }
    }
    if (tool === 'ridge') {
      const points = [x - 3, v];
      const steps = 80;
      for (let i = 0; i <= steps; i++) {
        const a = i / steps;
        const line = .52 + .18 * Math.sin(17 * a) + .1 * Math.sin(41 * a) + .05 * Math.sin(116 * a) - random() * .08;
        points.push(x - 3 + (w + 6) * a, y + h * (x < 100 ? line : line * .62 + .61 * (1 - a) * (1 - a)));
      }
      polygon(x < 100 ? '#bd6478' : '#74507a', ...points, u + 3, v);
    }
    if (tool === 'peak') {
      const base = [x - 3, v, x - 3, y + .38 * h, x + .19 * w, y + .59 * h, x + .43 * w, y,
        x + .6 * w, y + .39 * h, x + .64 * w, y + .35 * h, x + .84 * w, y + .78 * h, u, v];
      polygon(gradient(y, v, '#594574', '#885781'), ...base);
      polygon('#d9787a', x + .43 * w, y, x + .6 * w, y + .39 * h, x + .64 * w, y + .35 * h,
        x + .84 * w, y + .78 * h, x + .71 * w, y + .62 * h, x + .55 * w, y + .56 * h);
      polygon('#ffc58f', x + .43 * w, y, x + .52 * w, y + .21 * h, x + .44 * w, y + .12 * h,
        x + .42 * w, y + .23 * h, x + .4 * w, y + .17 * h, x + .34 * w, y + .22 * h);
    }
    if (tool === 'headland' || tool === 'shore') {
      const front = tool === 'shore';
      const color = front ? '#10263a' : '#383961';
      const coast = [x + (w > 0 ? -3 : 3), v + 3];
      for (let i = 0; i <= 105; i++) {
        const f = i / 105, px = x + w * f, py = y + h * (.08 + f * .93 + .04 * Math.sin(f * 14) + random() * .04);
        coast.push(px, py);
        pine(px, py + 4, (front ? 9 : 15) + random() * (front ? 36 : 32) * (1 - f), color);
      }
      polygon(color, ...coast, u, v + 3);
      if (!front) {
        for (let j = 0; j < 80; j++) rect('#39375b62', x, v + 3 + random() * h * .45, w * random(), 1 + random() * 3);
      }
    }
    if (tool === 'light') {
      for (let i = 0; i < 132; i++) {
        const p = random(), length = 9 + random() * (48 + p * 54);
        rect(i % 2 ? '#ffeda099' : '#ffbe6c88', x + w / 2 + (random() - .5) * (22 + p * 150) - length / 2, y + p * h, length, 1 + random() * 2.4);
      }
    }
    if (tool === 'birds') {
      c.strokeStyle = '#402f4c';
      c.lineWidth = 2.7;
      c.lineCap = 'round';
      for (const [px, py, size] of [[x, v, 10], [x + w * .34, y + h * .45, 16], [x + w * .61, y, 9], [u, y + h * .77, 11]]) {
        c.beginPath();
        c.moveTo(px - size, py - size * .4);
        c.quadraticCurveTo(px - 2, py - 4, px, py + 2);
        c.quadraticCurveTo(px + 3, py - 6, px + size, py - size * .65);
        c.stroke();
      }
    }
    if (tool === 'boat') {
      const mast = x + w * .53;
      rect('#36293d', mast - 1, y - 3, 2.5, h - 9);
      polygon('#fff4ce', mast - 3, y, mast - 3, v - 21, x + w * .08, v - 19);
      polygon('#ff8663', mast + 4, y + h * .19, u - 7, v - 23, mast + 4, v - 21);
      polygon('#182943', x, v - 14, u, v - 14, u - 16, v, x + 12, v);
      rect('#ffc68d', x + 1, v - 14, w - 3, 2);
      for (let j = 0; j < 15; j++) rect('#24395b99', x + random() * w * .7, v + random() * 18, random() * w * .38, 2);
    }
    if (tool === 'pine') pine(x, v, h, '#10263a');
  }
}
