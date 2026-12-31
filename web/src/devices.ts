// The drawings of the devices. They sleep until they are repaired, then they open their eyes and shine.
type Pen = CanvasRenderingContext2D;
interface Mood { awake: number; bad: number; hover: number; time: number }

const colors: Record<string, [string, string]> = {
  Databases: ["#1fe0c4", "#0d8fa8"],
  Storage: ["#ffb33c", "#e8437e"],
  Servers: ["#ff9a3c", "#e0502c"],
  Network: ["#8f8bff", "#4a52e8"],
  Permissions: ["#ff8ae0", "#a03cf0"],
};
export const deviceColors = (group: string) => colors[group] ?? ["#5cd4ff", "#2a78e8"];

// The feet of the device are at 0, 0, and it is about 170 high.
export function drawDevice(pen: Pen, group: string, mood: Mood) {
  const { awake, bad, hover, time } = mood;
  const [light, deep] = deviceColors(group);
  // asleep, awake and wrong versions of a color
  const tone = (on: string, off: string) => (bad > 0.01 ? blend(toHex(blend(off, on, awake)), "#e8203c", bad * 0.8) : blend(off, on, awake));
  const paint = (top: number, bottom: number, on: [string, string] = [light, deep], off: [string, string] = ["#6d8be0", "#2c418f"]) => {
    const g = pen.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, tone(on[0], off[0]));
    g.addColorStop(1, tone(on[1], off[1]));
    return g;
  };
  const edge = blend(toHex(blend("#a9c4ff", "#fff6e0", awake)), "#7ff6ff", hover);
  const shape = (fill: CanvasGradient | string, path: () => void) => {
    pen.beginPath(); path();
    pen.fillStyle = fill; pen.fill();
    pen.strokeStyle = edge; pen.lineWidth = 2 + hover * 2; pen.stroke();
  };
  pen.lineJoin = pen.lineCap = "round";
  const float = (n: number) => Math.sin(time * 1.5 + n) * 3 * awake;

  if (group === "Databases") {
    for (let i = 0; i < 3; i++) {
      const y = -4 - i * (47 + awake * 6) + float(i);
      shape(paint(y - 44, y), () => { pen.moveTo(-62, y - 40); pen.lineTo(-62, y - 6); pen.ellipse(0, y - 6, 62, 15, 0, Math.PI, 0, true); pen.lineTo(62, y - 40); });
      shape(tone("#c8fff0", "#8fa9f0"), () => pen.ellipse(0, y - 40, 62, 15, 0, 0, 7));
      pen.fillStyle = tone("#f4ffb0", "#4a62b4");
      for (const x of [-46, -36]) dot(pen, x, y - 10 + 1, 3);
    }
    face(pen, 6, -4 - 47 - awake * 6 - 14 + float(1), 1, mood);
  } else if (group === "Storage") {
    // Files jump out of the bucket when it is awake.
    for (let i = 0; i < 4; i++) {
      const x = -36 + i * 24, y = -112 - awake * (24 + (i % 2) * 26) + float(i * 2) * 2;
      pen.save(); pen.translate(x, y); pen.rotate((i - 1.5) * 0.16 + Math.sin(time + i) * 0.08 * awake);
      shape(tone(["#fff2b0", "#8ff6ff", "#ffd0ea", "#b8ffc8"][i], ["#7c96e2", "#6a86d6", "#86a0ea", "#7088d8"][i]), () => pen.roundRect(-13, -16, 26, 34, 4));
      pen.fillStyle = "#00000022"; pen.fillRect(-7, -6, 14, 3); pen.fillRect(-7, 1, 10, 3);
      pen.restore();
    }
    pen.beginPath(); pen.ellipse(0, -112, 66, 50 + awake * 16, 0, Math.PI, 0); pen.strokeStyle = tone("#fff0c8", "#6c86d2"); pen.lineWidth = 6; pen.stroke();
    shape(paint(-116, 0), () => { pen.moveTo(-68, -110); pen.lineTo(-48, -8); pen.quadraticCurveTo(0, 8, 48, -8); pen.lineTo(68, -110); pen.ellipse(0, -110, 68, 14, 0, 0, Math.PI); });
    shape(tone("#ffe7a8", "#90aaf2"), () => pen.roundRect(-74, -120, 148, 17, 8));
    face(pen, 0, -60, 1.1, mood);
  } else if (group === "Servers") {
    shape(paint(-172, 0, [deep, "#7c2230"], ["#3c56aa", "#1c2c6c"]), () => pen.roundRect(-58, -172, 116, 172, 12));
    for (let i = 0; i < 4; i++) {
      const y = -160 + i * 39;
      if (i === 1) continue;
      shape(paint(y, y + 30), () => pen.roundRect(-48, y, 96, 30, 6));
      for (let k = 0; k < 3; k++) {
        const on = 0.35 + 0.65 * Math.max(0, Math.sin(time * (2 + k) + i * 2 + k));
        pen.globalAlpha = 0.25 + awake * 0.75 * on;
        pen.fillStyle = ["#8dffb0", "#fff3a0", "#7ff6ff"][k];
        dot(pen, -36 + k * 12, y + 15, 3.6);
        pen.globalAlpha = 1;
      }
      pen.fillStyle = "#00000033"; pen.fillRect(10, y + 10, 28, 3); pen.fillRect(10, y + 17, 28, 3);
    }
    shape(paint(-122, -88, ["#ffe0a0", light]), () => pen.roundRect(-48, -122, 96, 33, 6));
    face(pen, 0, -108, 0.95, mood);
  } else if (group === "Network") {
    const balls: [number, number, number][] = [[-62, -36, 15], [60, -30, 16], [-54, -134, 17], [56, -140, 15], [0, -14, 12], [2, -172, 12]];
    const at = balls.map(([x, y, r], i) => [x + float(i), y + float(i * 2 + 1), r]);
    pen.strokeStyle = tone("#c9d0ff", "#6c86d2"); pen.lineWidth = 6;
    pen.beginPath();
    for (const [x, y] of at) { pen.moveTo(0, -88); pen.lineTo(x, y); }
    pen.stroke();
    // Messages travel along the wires.
    if (awake > 0.3) at.forEach(([x, y], i) => { const k = (time * 0.6 + i * 0.17) % 1; pen.fillStyle = "#ffffff"; pen.globalAlpha = awake; dot(pen, x * k, -88 + (y + 88) * k, 4); pen.globalAlpha = 1; });
    for (const [x, y, r] of at) shape(paint(y - r, y + r, ["#e6e2ff", light]), () => pen.arc(x, y, r, 0, 7));
    shape(paint(-126, -50), () => pen.arc(0, -88, 40, 0, 7));
    face(pen, 0, -90, 1, mood);
  } else if (group === "Permissions") {
    const lift = -awake * 8 + float(0);
    shape(paint(-90, 0), () => { pen.roundRect(-13, -92 + lift, 26, 88, 8); pen.roundRect(8, -34 + lift, 34, 15, 4); pen.roundRect(8, -60 + lift, 25, 14, 4); });
    shape(paint(-172, -84), () => pen.arc(0, -124 + lift, 47, 0, 7));
    shape(tone("#5a1c98", "#1c2c6c"), () => pen.arc(0, -156 + lift, 7, 0, 7));
    face(pen, 0, -122 + lift, 1.1, mood);
  } else {
    const y = float(0);
    shape(paint(-126, 0), () => pen.roundRect(-58, -124 + y, 116, 120, 20));
    shape(tone("#c8f2ff", "#8fa9f0"), () => pen.roundRect(-58, -124 + y, 116, 26, [20, 20, 4, 4]));
    face(pen, 0, -58 + y, 1.15, mood);
  }
  if (awake < 0.3 && bad < 0.3) {
    pen.fillStyle = "#cfe0ff";
    for (let i = 0; i < 2; i++) {
      const k = (time * 0.28 + i * 0.5) % 1;
      pen.globalAlpha = Math.sin(k * Math.PI) * 0.85 * (1 - awake * 3);
      pen.font = `600 ${12 + k * 12}px "Space Grotesk Variable", sans-serif`;
      pen.fillText("z", 66 + k * 18 + Math.sin(k * 6) * 5, -128 - k * 46);
    }
    pen.globalAlpha = 1;
  }
}

const dot = (pen: Pen, x: number, y: number, r: number) => { pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill(); };
const toHex = (rgb: string) => "#" + rgb.match(/\d+/g)!.map((v) => (+v).toString(16).padStart(2, "0")).join("");

function face(pen: Pen, x: number, y: number, size: number, { awake, bad, time }: Mood) {
  pen.save();
  pen.translate(x, y);
  pen.scale(size, size);
  const ink = awake > 0.5 || bad > 0.5 ? "#2a1038" : "#0d1746";
  pen.strokeStyle = pen.fillStyle = ink;
  pen.lineWidth = 3;
  const blink = (time * 0.31) % 1 > 0.96;
  const open = bad > 0.5 || (awake > 0.3 && !blink);
  for (const side of [-15, 15]) {
    pen.fillStyle = ink;
    if (open) {
      pen.beginPath(); pen.ellipse(side, -3, 4.8, awake > 0.8 || bad > 0.5 ? 6.5 : 3, 0, 0, 7); pen.fill();
      pen.fillStyle = "#ffffff";
      dot(pen, side + 1.6, -5.4, 1.8);
    } else { pen.beginPath(); pen.arc(side, -5, 5.5, 0.3, 2.85); pen.stroke(); }
    if (bad > 0.5) { pen.beginPath(); pen.moveTo(side - 6, -13 + (side < 0 ? 0 : -4)); pen.lineTo(side + 6, -13 + (side < 0 ? -4 : 0)); pen.stroke(); }
  }
  pen.beginPath();
  if (bad > 0.5) pen.arc(0, 15, 6, Math.PI + 0.4, -0.4);
  else if (awake > 0.8) { pen.arc(0, 4, 8, 0, Math.PI); pen.closePath(); pen.fillStyle = ink; pen.fill(); }
  else { pen.moveTo(-4, 8); pen.lineTo(4, 8); }
  pen.stroke();
  if (awake > 0.3) {
    pen.globalAlpha = awake * 0.5;
    pen.fillStyle = "#ff5f8f";
    for (const side of [-26, 26]) { pen.beginPath(); pen.ellipse(side, 5, 6, 4, 0, 0, 7); pen.fill(); }
  }
  pen.restore();
}

// A color between two others
export function blend(a: string, b: string, t: number) {
  const part = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  return `rgb(${[1, 3, 5].map((i) => Math.round(part(a, i) + (part(b, i) - part(a, i)) * Math.min(1, Math.max(0, t)))).join(" ")})`;
}
