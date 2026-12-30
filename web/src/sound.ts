// Soft sounds made with the Web Audio API, so the app needs no sound files.
let context: AudioContext | null = null;
let master: GainNode;
let pad: OscillatorNode[] = [];

const key = "planwarden-sound";
let on = true;
try { on = localStorage.getItem(key) !== "off"; } catch { /* storage is blocked, so the choice is not kept */ }

export const soundIsOn = () => on;

export function setSound(value: boolean) {
  on = value;
  try { localStorage.setItem(key, value ? "on" : "off"); } catch { /* see above */ }
  if (context) master.gain.setTargetAtTime(on ? 0.5 : 0, context.currentTime, 0.2);
}

// startPad plays a quiet, deep chord until stopPad is called.
export function startPad() {
  if (!context) {
    if (!("AudioContext" in window)) return;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = on ? 0.5 : 0;
    master.connect(context.destination);
  }
  context.resume();
  if (pad.length > 0) return;
  const filter = context.createBiquadFilter(), volume = context.createGain();
  filter.type = "lowpass"; filter.frequency.value = 420;
  volume.gain.setValueAtTime(0, context.currentTime);
  volume.gain.linearRampToValueAtTime(0.09, context.currentTime + 4);
  filter.connect(volume).connect(master);
  const wave = context.createOscillator(), depth = context.createGain();
  wave.frequency.value = 0.08; depth.gain.value = 180;
  wave.connect(depth).connect(filter.frequency);
  pad = [73.42, 110, 146.83, 220.6, 277.18].map((f, i) => {
    const o = context!.createOscillator();
    o.type = i < 2 ? "triangle" : "sine"; o.frequency.value = f; o.detune.value = i * 3 - 6;
    o.connect(filter);
    return o;
  });
  pad.push(wave);
  pad.forEach((o) => o.start());
}

export function stopPad() {
  pad.forEach((o) => { o.stop(); o.disconnect(); });
  pad = [];
}

function note(frequency: number, after: number, length: number, volume: number) {
  if (!context) return;
  const start = context.currentTime + after, o = context.createOscillator(), g = context.createGain();
  o.type = "sine"; o.frequency.value = frequency;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(volume, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, start + length);
  o.connect(g).connect(master);
  o.start(start); o.stop(start + length);
}

export const playRight = () => [587.33, 739.99, 880, 1174.66].forEach((f, i) => note(f, 0.9 + i * 0.09, 1.8, 0.16));
export const playWrong = () => [185, 174.61].forEach((f, i) => note(f, 0.9 + i * 0.12, 0.7, 0.2));
export const playEnd = () => [293.66, 440, 587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => note(f, 0.4 + i * 0.16, 4, 0.13));
