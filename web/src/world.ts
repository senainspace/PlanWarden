// The scene of the game, drawn on a 2D canvas: the player rides a small living cloud above a sea of clouds.
// Every resource of the plan is a device that sleeps there. A repaired device wakes up and lights its surroundings.
import { blend, deviceColors, drawDevice } from "./devices";

export interface DeviceInfo {
  address: string;
  group: string; // the name of its group on the map, which decides the kind of device
  open: boolean; // the internet can reach it, so a beam of light comes down on it
}

// A fix looks like a building block. The right one slides under its device.
export interface Block {
  name: string;
  color: string;
}

export interface WorldState {
  blocks: Record<string, Block[]>; // the blocks that are in their place, for every address
  lit: string[];
  half: string[];
  missed: string[];
  selected: string | null;
  target: string | null;
  end: "" | "won" | "lost";
}

export interface World {
  update(state: WorldState): void;
  dropBlock(address: string, block: Block, right: boolean, from: { x: number; y: number }): void;
  pick(x: number, y: number): string | null;
  dispose(): void;
}

const flight = 0.55; // seconds that a block needs to reach its device
const blockWidth = 172, blockHeight = 32;
const tileWidth = 1700;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const soft = (t: number) => t * t * (3 - 2 * t);
// Moves a value towards another one, at the same speed on slow and fast computers
const follow = (a: number, b: number, speed: number, dt: number) => mix(a, b, 1 - Math.exp(-dt * speed));

// The same level always gets the same place.
function randomFrom(text: string) {
  let seed = [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), seed | 1);
    seed ^= seed + Math.imul(seed ^ (seed >>> 7), seed | 61);
    return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
  };
}

type Pen = CanvasRenderingContext2D;
type Palette = [light: string, middle: string, deep: string];

// A picture that is painted once and then only copied
function picture(width: number, height: number, scale: number, paint: (pen: Pen) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const pen = canvas.getContext("2d")!;
  pen.scale(scale, scale);
  paint(pen);
  return canvas;
}

const circle = (pen: Pen, x: number, y: number, r: number) => { pen.beginPath(); pen.arc(x, y, Math.max(0, r), 0, 7); pen.fill(); };

// One round puff that gets its light from above
function puff(pen: Pen, x: number, y: number, r: number, [light, middle, deep]: Palette) {
  const shade = pen.createRadialGradient(x - r * 0.25, y - r * 0.55, r * 0.05, x, y, r * 1.02);
  shade.addColorStop(0, light);
  shade.addColorStop(0.5, middle);
  shade.addColorStop(1, blend(middle, deep, 0.62));
  pen.fillStyle = shade;
  circle(pen, x, y, r);
}

// A big puff with small ones on its upper edge
function heap(pen: Pen, x: number, y: number, r: number, colors: Palette, random: () => number) {
  puff(pen, x, y, r, colors);
  const count = 7;
  for (let i = 0; i < count; i++) {
    const a = Math.PI * (1.02 + (i / (count - 1)) * 0.96), size = r * (0.3 + random() * 0.18);
    puff(pen, x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.8, size, colors);
  }
  for (let i = 0; i < 3; i++) puff(pen, x + (random() - 0.5) * r, y - r * (0.1 + random() * 0.35), r * (0.3 + random() * 0.15), colors);
}

// The layers of the picture, from the back to the front. depth says how much a layer moves with the camera.
interface Layer { depth: number; top: number; height: number; night: Palette; day: Palette; size: [number, number]; rows: number }
const seas: Layer[] = [
  { depth: 0.22, top: -92, height: 330, size: [34, 66], rows: 3, night: ["#2b4aa6", "#1b2f7c", "#121f5c"], day: ["#ffd3c0", "#f2a3b8", "#c07ac0"] },
  { depth: 0.5, top: -44, height: 340, size: [40, 82], rows: 3, night: ["#3458c2", "#1a2f86", "#0d1652"], day: ["#ffe0d2", "#e99ac4", "#9a62bd"] },
  { depth: 1, top: 4, height: 420, size: [46, 92], rows: 4, night: ["#4672e0", "#1d369a", "#0a114a"], day: ["#fff0e6", "#e7a2d6", "#8156b8"] },
  { depth: 1.45, top: 150, height: 420, size: [70, 130], rows: 3, night: ["#23429e", "#101f63", "#060a30"], day: ["#f3c3e4", "#a871cc", "#523a94"] },
];

// The cloud that the player rides, with two small clouds that follow it
const body: [x: number, y: number, r: number][] = [
  [-228, 22, 10], [-196, 24, 17], [-154, 24, 25], [122, 24, 28], [-92, 34, 32], [92, 34, 30], [-46, 38, 35], [48, 38, 35], [2, 40, 37], [-116, 6, 44], [88, 4, 48], [-70, -20, 56], [44, -28, 58], [-14, -36, 68],
];

interface Device { info: DeviceInfo; lift: number; x: number; y: number; bloom: number; bad: number; hover: number; shake: number; waitUntil: number; color: string }
interface Dot { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string }
interface Flying { from: { x: number; y: number }; to: Device; age: number; right: boolean; block: Block }
interface Falling { x: number; y: number; vx: number; vy: number; turn: number; age: number; block: Block }

export function createWorld(canvas: HTMLCanvasElement, labels: HTMLElement[], infos: DeviceInfo[], seed: string, onNear: (address: string) => void): World {
  const pen = canvas.getContext("2d", { alpha: false })!;
  if (!pen) throw new Error("no 2D canvas");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const random = randomFrom(seed);

  const gap = infos.length > 20 ? 290 : 370;
  const devices: Device[] = infos.map((info, i) => ({
    info, x: 480 + i * gap + (random() - 0.5) * 50, y: (random() - 0.5) * 34, lift: 0, bloom: 0, bad: 0, hover: 0, shake: 0, waitUntil: 0, color: deviceColors(info.group)[0],
  }));
  const end = devices[devices.length - 1].x + 420;
  const find = (address: string | null) => devices.find((d) => d.info.address === address);

  // --- Pictures that are painted once for each window size ---
  let scale = 1, width = 1, height = 1, base = 1, density = 1; // width, height and base are in the units of the drawing
  let sea: { night: HTMLCanvasElement; day: HTMLCanvasElement }[] = [];
  let towers: { night: HTMLCanvasElement; day: HTMLCanvasElement }[] = [];
  let puffs: HTMLCanvasElement[] = [];
  let seats: { night: HTMLCanvasElement; day: HTMLCanvasElement }[] = [];
  const glows = new Map<string, HTMLCanvasElement>();
  const glowOf = (color: string) => {
    let glow = glows.get(color);
    if (!glow) {
      glow = picture(128, 128, 1, (p) => {
        const g = p.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, color); g.addColorStop(0.25, color + "88"); g.addColorStop(0.6, color + "22"); g.addColorStop(1, color + "00");
        p.fillStyle = g;
        p.fillRect(0, 0, 128, 128);
      });
      glows.set(color, glow);
    }
    return glow;
  };

  function paintAll() {
    const above = (layer: Layer) => layer.size[1] * 0.65; // room for the highest puffs
    const both = (w: number, h: number, name: string, paint: (p: Pen, day: boolean, random: () => number) => void) => {
      const [night, day] = [false, true].map((d) => picture(w, h, density, (p) => paint(p, d, randomFrom(seed + name))));
      return { night, day };
    };
    sea = seas.map((layer, n) => both(tileWidth, layer.height + above(layer), "sea" + n, (p, day, random) => {
      const colors = day ? layer.day : layer.night;
      const fill = p.createLinearGradient(0, 60, 0, layer.height);
      fill.addColorStop(0, colors[2] + "00"); fill.addColorStop(0.45, colors[2]); fill.addColorStop(1, colors[2]);
      p.fillStyle = fill;
      p.fillRect(0, 0, tileWidth, layer.height + above(layer));
      for (let row = 0; row < layer.rows; row++) {
        const count = Math.round(tileWidth / layer.size[1] / 1.05);
        for (let i = 0; i < count; i++) {
          const r = mix(layer.size[0], layer.size[1], random()), x = ((i + random() * 0.9) / count) * tileWidth, y = layer.size[1] * 1.75 + row * layer.size[1] * 0.85 + random() * 26;
          const seeds = String(random());
          for (const shift of [-tileWidth, 0, tileWidth]) if (x + shift > -200 && x + shift < tileWidth + 200) heap(p, x + shift, y, r, colors, randomFrom(seeds));
        }
      }
    }));
    // Two rows of server towers in the distance
    towers = [0, 1].map((n) => both(tileWidth, 640, "tower" + n, (p, day, random) => {
      for (let x = 20; x < tileWidth - 90; ) {
        const w = 58 + random() * 74, h = 230 + random() * (n ? 380 : 300), top = 640 - h;
        const g = p.createLinearGradient(0, top, 0, 640);
        const [a, b] = day ? (n ? ["#7a4f9e", "#c983b4"] : ["#c987b8", "#f0b3b8"]) : n ? ["#101a52", "#1c3182"] : ["#16256a", "#22398c"];
        g.addColorStop(0, a); g.addColorStop(1, b);
        p.fillStyle = g;
        p.beginPath(); p.roundRect(x, top, w, h + 20, [8, 8, 0, 0]); p.fill();
        p.fillStyle = day ? "#ffe2c840" : "#7fb4ff18";
        p.fillRect(x + w - 7, top + 6, 3, h);
        for (let y = top + 16; y < 620; y += 15) {
          p.fillStyle = day ? "#5b3a8a2e" : "#050a2c66";
          p.beginPath(); p.roundRect(x + 8, y, w - 22, 9, 2); p.fill();
          for (let k = x + 13; k < x + w - 20; k += 9) if (random() < 0.2) {
            const c = random();
            p.fillStyle = c > 0.9 ? "#ff7a4d" : c > 0.74 ? "#6dffa8" : "#6fe0ff";
            p.globalAlpha = n ? 0.9 : 0.55;
            p.fillRect(k, y + 3, c > 0.6 ? 6 : 3, 3);
            p.globalAlpha = 1;
          }
        }
        x += w + 26 + random() * (n ? 190 : 80);
      }
    }));
    puffs = [0, 1, 2].map((n) => picture(200, 200, density, (p) => heap(p, 100, 104, 74, ["#e4fcff", "#69d3ff", "#2f7df2"], randomFrom("puff" + n))));
    seats = [0, 1, 2].map((n) => both(360, 200, "seat" + n, (p, day, random) => {
      const colors: Palette = day ? ["#fff6ee", "#f0b4dc", "#8f60c0"] : ["#6f9bff", "#2a4cba", "#101c62"];
      for (const [x, y, r] of [[70, 128, 44], [290, 126, 46], [124, 104, 50], [238, 106, 50], [180, 112, 60], [100, 150, 48], [256, 150, 50], [180, 152, 54]]) heap(p, x, y, r * (0.92 + random() * 0.16), colors, random);
    }));
  }

  // --- Things that hang, float and rest in the place ---
  const lampColors = ["#ff3b22", "#ff5a24", "#ff2a48", "#ff8a2c"];
  const strings = Array.from({ length: Math.round(end / 58) }, () => {
    const group = Math.floor(random() * (end / 420));
    return { x: group * 420 + random() * 190, long: 90 + random() * 200, phase: random() * 6, depth: 0.72, lamps: Array.from({ length: 13 }, () => lampColors[Math.floor(random() * 4)]) };
  });
  const cables = Array.from({ length: Math.ceil(end / 480) + 2 }, (_, i) => ({ x: i * 480 - 300 + random() * 120, wide: 560 + random() * 220, drop: 90 + random() * 110, phase: random() * 6 }));
  const cubeColors = ["#a9ff3e", "#e2ff4a", "#5dff7c", "#2effcf"];
  const cubes = Array.from({ length: Math.round(end / 13) }, () => {
    const patch = Math.floor(random() * (end / 330)) * 330 + 60;
    return { x: patch + (random() + random() - 1) * 120, y: 18 + random() * 70, size: 5 + random() * 8, turn: random() * 1.5, phase: random() * 6, color: cubeColors[Math.floor(random() * 4)] };
  });
  const dust = Array.from({ length: 70 }, () => ({ x: random(), y: random(), size: 3 + random() ** 3 * 16, depth: 0.5 + random() * 0.9, phase: random() * 6, color: ["#8ff4ff", "#b4ffd9", "#fff0ae"][Math.floor(random() * 3)] }));
  const stars = Array.from({ length: 90 }, () => ({ x: random(), y: random() ** 1.6 * 0.6, size: 0.6 + random() * 1.3, phase: random() * 6 }));

  // --- State ---
  let state: WorldState = { blocks: {}, lit: [], half: [], missed: [], selected: null, target: null, end: "" };
  const ride = { x: 110, y: -520, vx: 0, vy: 0, side: 1, tilt: 0 };
  let goal: { x: number; y: number } | null = null, camera = -200, time = 0, dawn = 0, near = "", endedAt = 0, homeward = false, frame = 0, last = performance.now();
  let dots: Dot[] = [], flying: Flying[] = [], falling: Falling[] = [];
  const keys = new Set<string>();

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    scale = clamp(Math.min(h / 720, w / 640), 0.5, 2);
    const sharp = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(w * sharp);
    canvas.height = Math.round(h * sharp);
    width = w / scale;
    height = h / scale;
    base = height * (w < h ? 0.45 : 0.665);
    const wanted = Math.min(2, Math.ceil(scale * sharp * 4) / 4);
    if (wanted !== density || !sea.length) { density = wanted; paintAll(); }
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);
  resize();

  // --- Controls ---
  const moves: Record<string, string> = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right" };
  const onKey = (e: KeyboardEvent) => {
    const move = moves[e.code];
    if (!move || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.type === "keydown") { keys.add(move); goal = null; e.preventDefault(); } else keys.delete(move);
  };
  const letGo = () => keys.clear();
  const place = (x: number, y: number) => {
    const box = canvas.getBoundingClientRect();
    return { x: (x - box.left) / scale + camera, y: (y - box.top) / scale - base };
  };
  const pick = (x: number, y: number) => {
    const p = place(x, y);
    return devices.find((d) => Math.abs(d.x - p.x) < 105 && p.y > d.y - 240 - d.lift && p.y < d.y + 70)?.info.address ?? null;
  };
  const onClick = (e: MouseEvent) => {
    const address = pick(e.clientX, e.clientY);
    if (address) onNear(address); else goal = place(e.clientX, e.clientY);
  };
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKey);
  addEventListener("blur", letGo);
  canvas.addEventListener("click", onClick);

  const spray = (x: number, y: number, colors: string[], count: number, force: number) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, v = force * (0.25 + Math.random());
      dots.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - force * 0.3, age: 0, life: 0.9 + Math.random() * 1.5, size: 8 + Math.random() * 20, color: colors[i % colors.length] });
    }
  };

  function fly(dt: number) {
    let wantX = 0, wantY = 0;
    if (state.end === "won" && !calm) {
      // A last ride past everything that glows, there and back
      if (ride.x > end - 380) homeward = true;
      if (ride.x < 240) homeward = false;
      wantX = homeward ? -190 : 190;
      wantY = (-270 + Math.sin(time * 0.7) * 35 - ride.y) * 1.2;
    } else if (goal) {
      const dx = goal.x - ride.x, dy = goal.y - ride.y;
      wantX = clamp(dx * 2.4, -1100, 1100);
      wantY = clamp(dy * 2.4, -420, 420);
      if (!state.selected && Math.hypot(dx, dy) < 12) goal = null;
    }
    if (keys.size && state.end !== "won") {
      wantX = ((keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0)) * 430;
      wantY = ((keys.has("down") ? 1 : 0) - (keys.has("up") ? 1 : 0)) * 280;
      const close = devices.reduce((a, b) => (Math.abs(a.x - ride.x - 200 * ride.side) < Math.abs(b.x - ride.x - 200 * ride.side) ? a : b));
      if (!state.end && Math.abs(close.x - ride.x - 200 * ride.side) < 90 && close.info.address !== near) { near = close.info.address; onNear(near); }
    }
    ride.vx = follow(ride.vx, wantX, 3.2, dt);
    ride.vy = follow(ride.vy, wantY, 3.2, dt);
    ride.x = clamp(ride.x + ride.vx * dt, -40, end - 120);
    ride.y = clamp(ride.y + ride.vy * dt, -base + (width < 700 ? 330 : 200), -70);
    // It turns around when it flies the other way, and looks at the device when it waits.
    const chosen = find(state.selected);
    const face = Math.abs(ride.vx) > 45 ? Math.sign(ride.vx) : chosen && !state.end ? Math.sign(chosen.x - ride.x) : ride.side < 0 ? -1 : 1;
    ride.side = follow(ride.side, face, 7, dt);
    ride.tilt = follow(ride.tilt, clamp(ride.vy * 0.0011 * face + Math.sin(time * 0.9) * 0.025, -0.35, 0.35), 5, dt);
  }

  // The part of the window that no card covers, in the units of the drawing
  const free = () => (canvas.clientWidth > 700 ? width - (canvas.clientWidth > 1000 ? 364 : 324) / scale : width);

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const dt = clamp((now - last) / 1000, 0, 0.1);
    last = now;
    time += dt;
    fly(dt);
    const wantDawn = state.end === "won" ? 1 : 0;
    dawn += (wantDawn - dawn) * (1 - Math.exp(-dt * 0.8));

    const chosen = find(state.selected);
    const wantCamera = chosen && state.end !== "won" && !keys.size ? chosen.x - free() * 0.66 : ride.x - width * (0.5 - (width < 700 ? 0.27 : 0.14) * ride.side);
    camera = follow(camera, clamp(wantCamera, -260, Math.max(-260, end - width + 420)), 2.6, dt);

    for (const d of devices) {
      const a = d.info.address, arrived = time >= d.waitUntil;
      let want = !arrived ? d.bloom : state.lit.includes(a) ? 1 : state.half.includes(a) ? 0.45 : 0;
      // At the end the light runs through everything, from the ride outwards.
      if (state.end && (time - endedAt) * 700 < Math.abs(d.x - ride.x)) want = d.bloom;
      d.bloom = follow(d.bloom, want, 3, dt);
      d.bad = follow(d.bad, state.missed.includes(a) ? 1 : 0, 3, dt);
      d.hover = follow(d.hover, state.target === a ? 1 : state.selected === a && !state.end ? 0.5 : 0, 9, dt);
      // The device goes up to make room for a block.
      d.lift = follow(d.lift, blocksOf(d).length * blockHeight + (state.target === a ? blockHeight + 8 : 0), 12, dt);
      d.shake = Math.max(0, d.shake - dt * 1.5);
    }

    pen.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    drawSky();
    drawTiles(towers[0], 0.1, base - 640 + 60, 1);
    glow(width * 0.5, base - 40, 560, dawn > 0.5 ? "#ff9d86" : "#2f62ff", 0.32, "screen");
    drawTiles(sea[0], seas[0].depth, base + seas[0].top - seas[0].size[1] * 0.65, 0);
    drawTiles(towers[1], 0.3, base - 640 + 110, 1);
    drawLamps(0.72);
    drawTiles(sea[1], seas[1].depth, base + seas[1].top - seas[1].size[1] * 0.65, 0);

    pen.save();
    pen.translate(-camera, base);
    for (const d of devices) if (d.info.open && seen(d.x)) drawBeam(d);
    pen.restore();
    drawTiles(sea[2], seas[2].depth, base + seas[2].top - seas[2].size[1] * 0.65, 0);
    pen.save();
    pen.translate(-camera, base);
    drawCubes();
    devices.forEach((d, i) => {
      if (!seen(d.x)) return;
      const seat = seats[i % 3];
      pen.drawImage(seat.night, d.x - 180, d.y - 62, 360, 200);
      if (dawn > 0.01) { pen.globalAlpha = dawn; pen.drawImage(seat.day, d.x - 180, d.y - 62, 360, 200); pen.globalAlpha = 1; }
    });
    // Light falls on the clouds around the ride and around every device that is awake.
    light(ride.x + 20, ride.y + 60, 380, "#1f8fd8", 0.62 * (1 - dawn * 0.7));
    for (const d of devices) if (seen(d.x)) {
      if (d.bloom > 0.02) light(d.x, d.y - 40, 330, d.color, d.bloom * 0.55 * (1 - dawn * 0.5));
      if (d.bad > 0.02) light(d.x, d.y - 40, 300, "#ff1f3c", d.bad * 0.6);
    }
    drawRide();
    for (const d of devices) if (seen(d.x)) {
      if (d.bloom > 0.02) glow(d.x, d.y - 80, 210, d.color, d.bloom * 0.55, "lighter");
      if (d.hover > 0.02) glow(d.x, d.y - 80, 200, "#58d8ff", d.hover * 0.6, "lighter");
      pen.save();
      pen.translate(d.x + Math.sin(time * 45) * d.shake * 9, d.y);
      const hop = d.bloom > 0.6 ? Math.abs(Math.sin(time * 2.6 + d.x)) * (state.end === "won" ? 13 : 4) : 0;
      drawBase(d);
      pen.translate(0, -hop - d.lift);
      drawDevice(pen, d.info.group, { awake: d.bloom, bad: d.bad, hover: d.hover, time: time + d.x });
      pen.restore();
    }
    drawBlocks(dt);
    drawDots(dt);
    pen.restore();

    drawCables();
    drawTiles(sea[3], seas[3].depth, base + seas[3].top - seas[3].size[1] * 0.65 + (height - base > 330 ? 40 : 0), 0);
    if (height - base > 480) { pen.fillStyle = blend("#060a30", "#523a94", dawn); pen.fillRect(0, base + seas[3].top + 455, width, height); }
    drawDust();

    labels.forEach((label, i) => {
      const d = devices[i];
      const x = (d.x - camera) * scale, y = (base + d.y - 192 - d.lift - d.bloom * 12) * scale;
      const hidden = Math.abs(d.x - ride.x) < 190 && d.info.address !== state.selected && ride.y > d.y - 330; // the ride is in front of it
      const show = x > -60 && x < canvas.clientWidth + 60 && !hidden;
      label.style.visibility = show ? "visible" : "hidden";
      if (show) label.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }

  const blocksOf = (d: Device) => { const all = state.blocks[d.info.address] ?? []; return time < d.waitUntil ? all.slice(0, -1) : all; };
  const seen = (x: number) => x > camera - 260 && x < camera + width + 260;
  const glow = (x: number, y: number, r: number, color: string, alpha: number, how: GlobalCompositeOperation) => {
    pen.globalCompositeOperation = how;
    pen.globalAlpha = clamp(alpha, 0, 1);
    pen.drawImage(glowOf(color), x - r, y - r, r * 2, r * 2);
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = "source-over";
  };
  // Makes light parts much lighter and leaves the dark folds dark
  const light = (x: number, y: number, r: number, color: string, alpha: number) => glow(x, y, r, color, alpha, "color-dodge");

  function drawSky() {
    const g = pen.createLinearGradient(0, 0, 0, base + 60);
    g.addColorStop(0, blend("#070a2c", "#3a3f9c", dawn));
    g.addColorStop(0.5, blend("#12206a", "#b86bb4", dawn));
    g.addColorStop(1, blend("#2a56b8", "#ffb48a", dawn));
    pen.fillStyle = g;
    pen.fillRect(0, 0, width, height);
    pen.fillStyle = "#dff2ff";
    for (const s of stars) {
      pen.globalAlpha = (0.35 + 0.35 * Math.sin(time * 1.4 + s.phase)) * (1 - dawn * 0.8);
      circle(pen, s.x * width, s.y * base, s.size);
    }
    pen.globalAlpha = 1;
    if (dawn > 0.01) {
      const x = width * 0.4, y = base - 40 - soft(dawn) * 190;
      pen.save();
      pen.translate(x, y);
      pen.globalAlpha = dawn * 0.16;
      pen.fillStyle = "#fff0c0";
      for (let i = 0; i < 12; i++) {
        pen.rotate(Math.PI / 6 + Math.sin(time * 0.1) * 0.003);
        pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(900, -70); pen.lineTo(900, 70); pen.fill();
      }
      pen.restore();
      glow(x, y, 420, "#ffc27a", dawn * 0.9, "screen");
      pen.globalAlpha = dawn;
      pen.fillStyle = "#fff3d4";
      circle(pen, x, y, 62);
      pen.globalAlpha = 1;
    }
  }

  function drawTiles(tile: { night: HTMLCanvasElement; day: HTMLCanvasElement }, depth: number, y: number, still: number) {
    const h = tile.night.height / density;
    const drift = still ? 0 : Math.sin(time * 0.25 + depth * 9) * 7;
    const from = -((((camera * depth) % tileWidth) + tileWidth) % tileWidth) + (still ? 0 : drift);
    for (let x = from - (from > 0 ? tileWidth : 0); x < width; x += tileWidth) {
      if (dawn < 0.99) pen.drawImage(tile.night, x, y + drift * 0.5, tileWidth + 0.5, h);
      if (dawn > 0.01) { pen.globalAlpha = dawn; pen.drawImage(tile.day, x, y + drift * 0.5, tileWidth + 0.5, h); pen.globalAlpha = 1; }
    }
  }

  // Strings of warning lamps
  function drawLamps(depth: number) {
    pen.save();
    pen.translate(-camera * depth, 0);
    pen.lineWidth = 1.5;
    for (const s of strings) {
      const x = s.x * depth;
      if (x < camera * depth - 40 || x > camera * depth + width + 40) continue;
      const lit = clamp(1 - Math.abs(s.x - ride.x) / 520, 0, 1);
      const at = (k: number) => x + Math.sin(time * 0.8 + s.phase + k * 1.3) * k * 7;
      pen.strokeStyle = blend("#28407f", "#7a4a86", dawn);
      pen.beginPath(); pen.moveTo(x, -10); pen.quadraticCurveTo(at(0.5), s.long * 0.5, at(1), s.long); pen.stroke();
      s.lamps.forEach((color, i) => {
        const k = (i + 1) / s.lamps.length, y = s.long * k;
        pen.globalAlpha = 0.5 + 0.35 * lit + dawn * 0.3;
        pen.fillStyle = color;
        pen.beginPath(); pen.roundRect(at(k) - 3.5, y - 6, 7, 11, 3.5); pen.fill();
        if (i % 3 === 0) glow(at(k), y, 17 + lit * 10, color, 0.22 + lit * 0.35, "lighter");
      });
      pen.globalAlpha = 1;
    }
    pen.restore();
  }

  // Thick cables in front, with data that runs through them
  function drawCables() {
    pen.save();
    pen.translate(-camera * 1.2, 0);
    pen.lineCap = "round";
    for (const c of cables) {
      const x = c.x * 1.2;
      if (x + c.wide < camera * 1.2 || x > camera * 1.2 + width) continue;
      const drop = c.drop * Math.min(1, height / 720) + Math.sin(time * 0.5 + c.phase) * 5;
      for (const [shift, thick] of [[0, 15], [17, 9]]) {
        const line = () => { pen.beginPath(); pen.moveTo(x, -30 + shift); pen.quadraticCurveTo(x + c.wide / 2, drop + shift * 1.6, x + c.wide, -30 + shift); pen.stroke(); };
        pen.strokeStyle = blend("#0a1038", "#4a2f78", dawn); pen.lineWidth = thick; line();
        pen.strokeStyle = blend("#2b4a9c", "#c07fb8", dawn); pen.lineWidth = 2; line();
        pen.setLineDash([26, 380]);
        pen.lineDashOffset = -time * 130 - c.phase * 90 - shift * 9;
        pen.strokeStyle = "#7ff2ff"; pen.lineWidth = 3.5; line();
        pen.setLineDash([]);
      }
    }
    pen.restore();
  }

  // Packets of data rest on the clouds and shine when light comes near.
  function drawCubes() {
    for (const c of cubes) {
      if (!seen(c.x)) continue;
      const lit = clamp(1 - Math.hypot(c.x - ride.x, c.y - ride.y) / 460, 0, 1) + dawn * 0.5 + devices.reduce((sum, d) => sum + (d.bloom > 0.1 ? d.bloom * clamp(1 - Math.abs(d.x - c.x) / 260, 0, 1) : 0), 0);
      const y = c.y - 3 * Math.sin(time * 1.2 + c.phase) - clamp(lit, 0, 1) * 6;
      if (lit > 0.25) glow(c.x, y, c.size * 2.6, c.color, clamp(lit, 0, 1) * 0.55, "lighter");
      pen.save();
      pen.translate(c.x, y);
      pen.rotate(c.turn + Math.sin(time * 0.6 + c.phase) * 0.2);
      pen.globalAlpha = clamp(0.3 + lit * 0.8, 0, 1);
      pen.fillStyle = c.color;
      pen.beginPath(); pen.roundRect(-c.size / 2, -c.size / 2, c.size, c.size, 2); pen.fill();
      pen.restore();
    }
  }

  // The internet can reach this device: a beam of light comes down on it.
  function drawBeam(d: Device) {
    const top = -base - 20, g = pen.createLinearGradient(0, top, 0, d.y + 20);
    const color = d.bloom > 0.5 ? "160,255,210" : "150,205,255";
    g.addColorStop(0, `rgba(${color},0.34)`); g.addColorStop(1, `rgba(${color},0.06)`);
    pen.globalCompositeOperation = "screen";
    pen.fillStyle = g;
    for (const wide of [1, 0.55]) {
      const sway = Math.sin(time * 0.5 + d.x) * 10;
      pen.beginPath(); pen.moveTo(d.x - 34 * wide + sway, top); pen.lineTo(d.x + 34 * wide + sway, top); pen.lineTo(d.x + 118 * wide, d.y + 20); pen.lineTo(d.x - 118 * wide, d.y + 20); pen.fill();
    }
    pen.globalCompositeOperation = "source-over";
  }

  function drawRide() {
    const speed = clamp(Math.abs(ride.vx) / 400, 0, 1);
    const wave = (x: number) => Math.sin(time * (1.7 + speed) + x * 0.018) * (2.5 + Math.max(0, -90 - x) * 0.09);
    glow(ride.x, ride.y, 330, "#2aa8ff", 0.55 * (1 - dawn * 0.4), "lighter");
    pen.save();
    pen.translate(ride.x, ride.y + Math.sin(time * 1.1) * 7);
    pen.rotate(ride.tilt);
    pen.scale(ride.side, 1);

    // Cables with a light at the end float behind it.
    pen.lineCap = "round";
    for (let i = 0; i < 8; i++) {
      const x = 40 - i * 24, y = 56 - Math.abs(i - 3) * 3 + wave(x), long = 90 + (i % 3) * 38 + speed * 40;
      const sway = Math.sin(time * 1.3 + i * 1.1) * 16, endX = x - long * (0.62 + speed * 0.3), endY = y + long * (0.72 - speed * 0.4) + sway;
      pen.strokeStyle = "#43c8ff"; pen.lineWidth = 2.4; pen.globalAlpha = 0.75;
      pen.beginPath(); pen.moveTo(x, y); pen.bezierCurveTo(x - 6, y + long * 0.45, x - long * 0.35, y + long * 0.35 + sway, endX, endY); pen.stroke();
      pen.globalAlpha = 1;
      glow(endX, endY, 17, "#8ff6ff", 0.95, "lighter");
      pen.fillStyle = "#f2ffff";
      circle(pen, endX, endY, 2.8);
    }

    const ball = (x: number, y: number, r: number, i: number) => {
      const size = r * 2.72 * (1 + 0.025 * Math.sin(time * 1.5 + i * 1.9)); // it breathes
      pen.drawImage(puffs[i % 3], x - size / 2, y + wave(x) - size * 0.52, size, size);
    };
    body.forEach(([x, y, r], i) => ball(x, y, r, i));
    // Quiet lightning inside
    const beat = (time * 0.7) % 1, spot = body[Math.floor((time * 0.7) % body.length)];
    glow(spot[0], spot[1], 90, "#ffffff", Math.exp(-beat * 6) * 0.7, "lighter");
    drawFace(58, 6 + wave(58));
    drawRider(-14, -103 + wave(-14), speed);
    pen.restore();
  }

  function drawFace(x: number, y: number) {
    const shut = (time * 0.27) % 1 > 0.965;
    pen.fillStyle = pen.strokeStyle = "#0c2a78";
    pen.lineWidth = 3;
    for (const side of [-15, 17]) {
      if (shut) { pen.beginPath(); pen.moveTo(x + side - 5, y); pen.lineTo(x + side + 5, y); pen.stroke(); continue; }
      pen.fillStyle = "#0c2a78";
      pen.beginPath(); pen.ellipse(x + side, y, 5.4, 7, 0, 0, 7); pen.fill();
      pen.fillStyle = "#ffffff";
      circle(pen, x + side + 1.8, y - 2.6, 2);
    }
    pen.beginPath(); pen.arc(x + 1, y + 7, 6.5, 0.35, 2.8); pen.stroke();
    pen.globalAlpha = 0.45;
    pen.fillStyle = "#ff8fc0";
    for (const side of [-27, 29]) { pen.beginPath(); pen.ellipse(x + side, y + 9, 7, 4.5, 0, 0, 7); pen.fill(); }
    pen.globalAlpha = 1;
  }

  // The rider is small, so that everything else looks big.
  function drawRider(x: number, y: number, speed: number) {
    const happy = state.end === "won";
    pen.save();
    pen.translate(x, y);
    pen.rotate(speed * 0.16);
    pen.lineCap = pen.lineJoin = "round";
    // A long scarf in the wind
    pen.beginPath();
    pen.moveTo(-3, -25);
    for (let i = 1; i <= 9; i++) pen.lineTo(-3 - i * 7, -25 + i * 1.1 + Math.sin(time * 6 - i * 0.75) * i * 0.95);
    pen.strokeStyle = "#ff6a2c"; pen.lineWidth = 7.5; pen.stroke();
    const limb = (points: [number, number][], color: string, thick: number) => {
      pen.strokeStyle = color; pen.lineWidth = thick;
      pen.beginPath(); points.forEach(([a, b], i) => (i ? pen.lineTo(a, b) : pen.moveTo(a, b))); pen.stroke();
    };
    limb([[-1, -2], [13, -3], [17, 10]], "#1b2450", 7.5);
    limb([[17, 10], [21, 11]], "#f4f7ff", 6);
    limb([[-1, -20], [0, -4]], "#2e6be0", 14);
    if (happy) { limb([[0, -20], [11, -32], [13, -44]], "#2e6be0", 5.5); limb([[-3, -20], [-13, -32], [-14, -44]], "#2e6be0", 5.5); }
    else limb([[0, -19], [9, -10], [18, -12]], "#3f7df0", 5.5);
    limb([[-4, -25], [5, -25]], "#ff7b38", 7.5);
    pen.fillStyle = "#f0b48c";
    circle(pen, 2, -37, 10);
    pen.fillStyle = "#3b2030";
    pen.beginPath(); pen.arc(0.5, -39, 11, 2.2, 6.1); pen.quadraticCurveTo(3, -40, -4, -31); pen.fill();
    circle(pen, -9, -45, 5);
    pen.fillStyle = "#1a1530";
    circle(pen, 7, -37, 1.4);
    pen.restore();
  }

  function drawBlock(block: Block, glowing: number) {
    const w = blockWidth, h = blockHeight;
    pen.fillStyle = block.color;
    for (const x of [-54, -18, 18, 54]) { pen.beginPath(); pen.roundRect(x - 11, -h - 6, 22, 9, 3); pen.fill(); }
    pen.fillStyle = "#ffffff55";
    for (const x of [-54, -18, 18, 54]) pen.fillRect(x - 9, -h - 5, 18, 2);
    pen.fillStyle = block.color;
    pen.beginPath(); pen.roundRect(-w / 2, -h, w, h, 5); pen.fill();
    pen.fillStyle = "#ffffff40"; pen.fillRect(-w / 2 + 4, -h + 1.5, w - 8, 2.5);
    pen.fillStyle = "#00000026"; pen.fillRect(-w / 2 + 4, -5, w - 8, 3.5);
    pen.fillStyle = "#10183c";
    pen.font = '700 13px "Inter Variable", sans-serif';
    pen.textBaseline = "middle"; pen.textAlign = "center";
    pen.fillText(block.name, 0, -h / 2, w - 14);
    pen.textBaseline = "alphabetic"; pen.textAlign = "start";
    if (glowing) glow(0, -h / 2, 110, block.color, glowing, "lighter");
  }

  // Every device stands on blocks. New ones go in between.
  function drawBase(d: Device) {
    const color = d.bad > 0.4 ? "#7a2740" : blend("#3d58b4", "#5b7fe8", d.bloom), dark = d.bad > 0.4 ? "#4a1530" : blend("#22357e", "#3352b8", d.bloom);
    for (const [x, w] of [[-86, 56], [-28, 56], [30, 56]]) {
      pen.fillStyle = color;
      pen.beginPath(); pen.roundRect(x + 8, -5, 14, 8, 3); pen.roundRect(x + 34, -5, 14, 8, 3); pen.fill();
      pen.beginPath(); pen.roundRect(x, 0, w, 30, 5); pen.fill();
      pen.fillStyle = dark; pen.fillRect(x + 4, 24, w - 8, 4);
      pen.fillStyle = "#ffffff30"; pen.fillRect(x + 4, 1.5, w - 8, 2);
    }
    blocksOf(d).forEach((block, i) => { pen.save(); pen.translate(0, -i * blockHeight); drawBlock(block, 0); pen.restore(); });
    if (state.target === d.info.address) {
      const y = -blocksOf(d).length * blockHeight;
      pen.setLineDash([7, 5]); pen.lineDashOffset = -time * 18;
      pen.strokeStyle = "#9ff8ff"; pen.lineWidth = 2.5;
      pen.beginPath(); pen.roundRect(-blockWidth / 2, y - blockHeight - 2, blockWidth, blockHeight, 5); pen.stroke();
      pen.setLineDash([]);
    }
  }

  function drawBlocks(dt: number) {
    flying = flying.filter((f) => {
      f.age += dt;
      const k = Math.min(1, f.age / flight), d = f.to, row = blocksOf(d).length;
      const x = mix(f.from.x, d.x, soft(k)), y = mix(f.from.y, d.y - row * blockHeight, soft(k)) - Math.sin(k * Math.PI) * 60;
      pen.save(); pen.translate(x, y); pen.rotate(Math.sin(k * Math.PI) * 0.18); drawBlock(f.block, 0.5); pen.restore();
      if (k < 1) return true;
      if (f.right) spray(d.x, d.y - 60, [d.color, "#fff6c8", f.block.color], 90, 230);
      else {
        d.shake = 1;
        const side = d.x > ride.x ? 1 : -1;
        falling.push({ x: d.x, y, vx: 170 * side, vy: -330, turn: 0, age: 0, block: f.block });
        spray(d.x, d.y - 20, ["#6a7aa6", "#ff4a62"], 22, 120);
      }
      return false;
    });
    falling = falling.filter((f) => (f.age += dt) < 2);
    for (const f of falling) {
      f.vy += 1050 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.turn += dt * 3.4 * Math.sign(f.vx);
      pen.save(); pen.translate(f.x, f.y); pen.rotate(f.turn); pen.globalAlpha = clamp(2 - f.age, 0, 1); drawBlock(f.block, 0); pen.restore();
    }
  }

  function drawDots(dt: number) {
    dots = dots.filter((d) => (d.age += dt) < d.life);
    for (const d of dots) {
      d.x += d.vx * dt; d.y += d.vy * dt;
      d.vx *= 1 - dt * 1.4; d.vy = d.vy * (1 - dt * 1.4) + 34 * dt;
      glow(d.x, d.y, d.size * (1 - (d.age / d.life) * 0.5), d.color, 1 - d.age / d.life, "lighter");
    }
  }

  function drawDust() {
    for (const d of dust) {
      const x = (((d.x * width * 1.2 - camera * d.depth + Math.sin(time * 0.4 + d.phase) * 24) % (width * 1.2)) + width * 1.2) % (width * 1.2) - width * 0.1;
      glow(x, (d.y * 0.9 + 0.05) * height + Math.cos(time * 0.33 + d.phase) * 22, d.size, d.color, 0.35 + 0.35 * Math.sin(time * 1.2 + d.phase * 3), "lighter");
    }
  }

  frame = requestAnimationFrame(draw);

  return {
    update(next) {
      if (next.selected && next.selected !== state.selected && next.end !== "won") {
        near = next.selected;
        const d = find(next.selected)!;
        // Stop next to the device, on its left side.
        if (!keys.size) goal = { x: d.x - Math.min(290, free() * 0.42), y: d.y - 250 };
      }
      if (next.end && !state.end) { endedAt = time; if (next.end === "won") goal = null; }
      state = next;
    },
    dropBlock(address, block, right, from) {
      const d = find(address);
      if (!d) return;
      d.waitUntil = time + flight;
      flying.push({ from: place(from.x, from.y), to: d, age: 0, right, block });
    },
    pick,
    dispose() {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKey);
      removeEventListener("blur", letGo);
      canvas.removeEventListener("click", onClick);
    },
  };
}
