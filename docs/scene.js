// The game on this page. It is not a real one. The whole picture is a function of
// time, so any earlier moment can be drawn again, just as a replay shows it.
export const LENGTH = 19;   // one loop, in seconds
const FALL = 5.7;    // the first try ends here and the picture waits
export const RETRY = 12.2;  // the second try starts here

const GROUND = 640, SPEED = 380;
const platforms = [[-3000, 620], [860, 1500], [1935, 2700], [2930, 7000]];
const lamps = [-620, 180, 1010, 1440, 2080, 2560, 3080, 3700];
const first = [{at: 545, time: 1, high: 120}, {at: 1385, time: 1.25, high: 190}];
const second = [{at: 1482, time: 1.25, high: 190}, {at: 2630, time: 1, high: 130}];

// Same number in, same number out. Keeps the towers in place between frames.
const noise = n => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };

function run(seconds, from, jumps) {
  let x = from + SPEED * seconds;
  for (const {at, time, high} of jumps) {
    const k = (x - at) / (SPEED * time);
    if (k >= 0 && k <= 1) return {x, y: GROUND - high * 4 * k * (1 - k), air: k};
  }
  return {x, y: GROUND};
}

export function player(t) {
  if (t >= RETRY) return run(t - RETRY, 1000, second);
  const now = Math.min(t, FALL);
  const missed = first[1].at / SPEED + first[1].time;
  if (now <= missed) return run(now, 0, first);
  const s = now - missed;
  return {x: Math.min(SPEED * now, 1908), y: GROUND + 608 * s + 900 * s * s, air: 1};
}

function towers(c, camera, width, {speed, color, base, gap, seed, tall}) {
  c.fillStyle = color;
  const start = Math.floor(camera * speed / gap) - 1;
  for (let i = start; i * gap - camera * speed < width + gap; i++) {
    const n = noise(i + seed), m = noise(i * 3 + seed);
    const x = i * gap - camera * speed + n * gap * .4, w = Math.min(gap * (.24 + m * .3), 118), top = base - tall * (.35 + n * .65);
    c.beginPath();
    c.moveTo(x, 900); c.lineTo(x, top);
    if (m > .62) { c.lineTo(x + w / 2, top - w * 1.5); c.lineTo(x + w, top); }          // spire
    else if (m > .3) { c.lineTo(x + w * .3, top - w * .3); c.lineTo(x + w * .46, top + w * .12);
      c.lineTo(x + w * .7, top - w * .12); c.lineTo(x + w, top + w * .5); }              // broken top
    else for (let k = 0; k < 3; k++) { const a = x + w * k * .4;                          // battlement
      c.lineTo(a, top - w * .16); c.lineTo(a + w * .2, top - w * .16); c.lineTo(a + w * .2, top); if (k < 2) c.lineTo(a + w * .4, top); }
    c.lineTo(x + w, 900);
    c.fill();
    if (n > .45) {                                                                         // bridge with arches
      const y = base - tall * .22, span = gap * .9;
      c.beginPath(); c.rect(x, y, span, 14);
      for (let k = 0; k < 3; k++) c.rect(x + span * (k + .5) / 3, y, 10, 900);
      c.fill();
    }
  }
}

function limb(c, x, y, a, b, upper, lower, width) {
  const kx = x + Math.sin(a) * upper, ky = y + Math.cos(a) * upper;
  c.lineWidth = width;
  c.beginPath(); c.moveTo(x, y); c.lineTo(kx, ky); c.lineTo(kx + Math.sin(b) * lower, ky + Math.cos(b) * lower); c.stroke();
}

function runner(c, t, camera) {
  const p = player(t), x = p.x - camera, y = p.y;
  // The scarf follows where the player just was.
  c.beginPath();
  const under = [];
  for (let i = 0; i <= 10; i++) {
    const q = player(Math.max(t >= RETRY ? RETRY : 0, t - i * .028));
    const sx = q.x - camera - 4 - i * 4.5, sy = q.y - 82 + Math.sin(t * 13 - i * .75) * i * .9 - i * .8;
    i ? c.lineTo(sx, sy) : c.moveTo(sx, sy);
    under.unshift([sx, sy + 10 - i * .55]);
  }
  for (const [a, b] of under) c.lineTo(a, b);
  c.fillStyle = "#fbe233"; c.fill();

  const f = p.x / 33;
  c.strokeStyle = c.fillStyle = "#05071a"; c.lineCap = c.lineJoin = "round";
  const legs = p.air !== undefined ? [[1.15, .1], [-.55, -1.1]]
    : [f, f + Math.PI].map(a => [Math.sin(a) * .95 + .15, Math.sin(a) * .95 + .15 - Math.max(0, Math.cos(a)) * 1.5 - .12]);
  const arms = p.air !== undefined ? [[-2.1, -2.6], [1.9, 2.4]] : [f, f + Math.PI].map(a => [-Math.sin(a) * .9, -Math.sin(a) * .9 + 1.2]);
  limb(c, x, y - 45, ...legs[0], 23, 25, 7.5);
  limb(c, x + 8, y - 75, ...arms[0], 18, 17, 5.5);
  c.lineWidth = 14; c.beginPath(); c.moveTo(x, y - 48); c.lineTo(x + 7, y - 73); c.stroke();
  limb(c, x, y - 45, ...legs[1], 23, 25, 7.5);
  limb(c, x + 8, y - 75, ...arms[1], 18, 17, 5.5);
  c.beginPath(); c.arc(x + 11, y - 94, 9.5, 0, 7); c.fill();
  c.beginPath(); c.moveTo(x + 8, y - 104); c.lineTo(x - 7, y - 97); c.lineTo(x + 3, y - 85); c.fill();
}

// anchor: where the player stands across the picture, from 0 to 1.
// close: a tighter view, for small pictures.
export function draw(canvas, t, anchor = .5, close = false) {
  const c = canvas.getContext("2d"), scale = canvas.height / (close ? 600 : 900), width = canvas.width / scale;
  const camera = player(t).x - width * anchor;
  c.setTransform(scale, 0, 0, scale, 0, close ? -190 * scale : 0);

  const sky = c.createLinearGradient(0, 0, 0, 900);
  sky.addColorStop(0, "#080a1f"); sky.addColorStop(.42, "#1b2478"); sky.addColorStop(.74, "#4d5fff"); sky.addColorStop(1, "#8b97ff");
  c.fillStyle = sky; c.fillRect(0, 0, width, 900);
  c.fillStyle = "#fff";
  for (let i = 0; i < 90; i++) {
    c.globalAlpha = .15 + noise(i + 7) * .5;
    const size = 1 + noise(i + 3) * 1.8;
    c.fillRect(noise(i) * 2600 % width, noise(i + 50) * 380, size, size);
  }
  c.globalAlpha = 1;

  const mx = width * Math.min(anchor + .13, .8), my = 330;
  const halo = c.createRadialGradient(mx, my, 150, mx, my, 520);
  halo.addColorStop(0, "#9aa5ff88"); halo.addColorStop(1, "#4d5fff00");
  c.fillStyle = halo; c.fillRect(0, 0, width, 900);
  c.fillStyle = "#fbe233"; c.beginPath(); c.arc(mx, my, 178, 0, 7); c.fill();

  towers(c, camera, width, {speed: .07, color: "#4250d6", base: 720, gap: 210, seed: 11, tall: 330});
  towers(c, camera, width, {speed: .18, color: "#2c37a6", base: 780, gap: 330, seed: 29, tall: 400});
  const fog = c.createLinearGradient(0, 480, 0, 900);
  fog.addColorStop(0, "#5f70ff00"); fog.addColorStop(1, "#7f8dff99");
  c.fillStyle = fog; c.fillRect(0, 480, width, 420);
  towers(c, camera, width, {speed: .42, color: "#18206b", base: 860, gap: 560, seed: 5, tall: 330});

  for (const x of lamps) {
    const a = x - camera;
    if (a < -200 || a > width + 200) continue;
    const glow = c.createRadialGradient(a + 22, GROUND - 128, 2, a + 22, GROUND - 128, 120);
    glow.addColorStop(0, "#fbe233aa"); glow.addColorStop(1, "#fbe23300");
    c.fillStyle = glow; c.fillRect(a - 100, GROUND - 250, 250, 250);
    c.fillStyle = "#05071a"; c.fillRect(a, GROUND - 150, 5, 150); c.fillRect(a, GROUND - 150, 26, 4);
    c.fillStyle = "#fff3a0"; c.fillRect(a + 16, GROUND - 140, 13, 20);
  }
  for (const [from, to] of platforms) {
    const a = from - camera, b = to - camera;
    if (b < 0 || a > width) continue;
    c.fillStyle = "#090c26";
    c.beginPath(); c.moveTo(a, GROUND); c.lineTo(b, GROUND); c.lineTo(b - 8, GROUND + 46); c.lineTo(b - 34, GROUND + 60);
    c.lineTo(b - 40, 900); c.lineTo(a + 40, 900); c.lineTo(a + 34, GROUND + 60); c.lineTo(a + 8, GROUND + 46); c.fill();
    c.fillStyle = "#8b97ff"; c.fillRect(a, GROUND, b - a, 3);
    c.fillStyle = "#1b2256";
    for (let x = Math.ceil(Math.max(from + 50, camera - 200) / 150) * 150; x < Math.min(to - 60, camera + width); x += 150) {
      c.fillRect(x - camera, GROUND + 60, 3, 260); c.fillRect(x - camera, GROUND + 60 + noise(x) * 150, 90, 3);
    }
  }
  runner(c, t, camera);
}

// A sheet of moments, left to right and top to bottom.
export function sheet(canvas, times, columns, anchor = .5) {
  const c = canvas.getContext("2d"), rows = Math.ceil(times.length / columns), gap = Math.round(canvas.width / 160);
  const cell = document.createElement("canvas");
  cell.width = Math.floor((canvas.width - gap * (columns - 1)) / columns);
  cell.height = Math.floor((canvas.height - gap * (rows - 1)) / rows);
  c.fillStyle = "#000"; c.fillRect(0, 0, canvas.width, canvas.height);
  times.forEach((t, i) => {
    draw(cell, t, anchor, true);
    c.drawImage(cell, (i % columns) * (cell.width + gap), Math.floor(i / columns) * (cell.height + gap));
  });
}
