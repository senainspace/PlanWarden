// The 3D scene of the game: the player rides a small living cloud through the inside of a big one.
// Every resource of the plan is a device in there. A repaired device wakes up and lights its surroundings.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cloudShape, fluffy, type Puff } from "./cloud";

export interface DeviceInfo {
  address: string;
  group: string; // the name of its group on the map, which decides the kind of device
  open: boolean; // the internet can reach it, so a beam of light comes down on it
}

export interface WorldState {
  lit: string[];
  half: string[];
  missed: string[];
  selected: string | null;
  target: string | null;
  end: "" | "won" | "lost";
}

export interface World {
  update(state: WorldState): void;
  throwFix(address: string, right: boolean): void;
  pick(x: number, y: number): string | null;
  dispose(): void;
}

const maxLights = 10;
const flight = 0.9; // seconds that a fix needs to reach its device

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mix = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;

// The same level always gets the same place.
function randomFrom(text: string) {
  let seed = [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), seed | 1);
    seed ^= seed + Math.imul(seed ^ (seed >>> 7), seed | 61);
    return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
  };
}

// The path winds, and the ground rises on both sides of it.
const pathX = (z: number) => Math.sin(z * 0.021) * 13 + Math.sin(z * 0.047 + 1) * 5;
const pathTurn = (z: number) => Math.atan2(pathX(z + 1) - pathX(z - 1), 2);
const groundY = (x: number, z: number) => {
  const side = Math.abs(x - pathX(z));
  return Math.sin(x * 0.23 + z * 0.11) * 0.7 + Math.sin(z * 0.19 - x * 0.07) * 0.6 + Math.max(0, side - 9) ** 1.35 * 0.16;
};

// The floor is a sea of clouds: round tops with dark folds between them. 0 is a fold, 1 is a top.
const cellAt = (i: number, k: number, n: number) => { const v = Math.sin(i * 127.1 + k * 311.7 + n * 74.7) * 43758.5453; return v - Math.floor(v); };
const billow = (x: number, z: number, scale: number) => {
  x /= scale; z /= scale;
  let top = 0;
  for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) for (let k = Math.floor(z) - 1; k <= Math.floor(z) + 1; k++) {
    const r = 0.75 + cellAt(i, k, 3) * 0.35, d = Math.hypot(i + cellAt(i, k, 1) - x, k + cellAt(i, k, 2) - z) / r;
    if (d < 1) top = Math.max(top, Math.sqrt(1 - d * d) * r);
  }
  return Math.min(1, top);
};

// --- Shaders. Light only comes from the ride and from repaired devices. ---

const lightCode = /* glsl */ `
  uniform vec3 uRide; uniform float uGlow; uniform float uDawn; uniform float uTime;
  uniform vec4 uLights[${maxLights}]; uniform vec3 uColors[${maxLights}];
  const vec3 sun = vec3(0.10, 0.42, -0.90); // it only comes up at the end
  vec3 lightAt(vec3 p, vec3 n) {
    vec3 c = vec3(0.020, 0.026, 0.085) * (1.0 + 0.7 * n.y);
    c += uDawn * (vec3(0.040, 0.050, 0.130) * (1.1 + n.y) + vec3(0.62, 0.24, 0.20) * pow(max(dot(n, sun) * 0.6 + 0.4, 0.0), 2.0));
    vec3 d = uRide - p; float l = length(d);
    c += vec3(0.03, 0.50, 0.92) * uGlow * (0.30 + 0.70 * max(dot(n, d / l), 0.0)) * 1.45 / (1.0 + l * l * 0.026);
    for (int i = 0; i < ${maxLights}; i++) {
      if (uLights[i].w <= 0.0) break;
      vec3 e = uLights[i].xyz - p; float m = length(e);
      c += uColors[i] * uLights[i].w * (0.35 + 0.65 * max(dot(n, e / m), 0.0)) * 1.35 / (1.0 + m * m * 0.022);
    }
    return c;
  }
  vec3 haze(float y) {
    float t = clamp(y * 0.018 + 0.10, 0.0, 1.0);
    vec3 night = mix(vec3(0.012, 0.014, 0.075), vec3(0.030, 0.075, 0.27), t);
    vec3 morning = mix(vec3(0.30, 0.105, 0.17), vec3(0.045, 0.10, 0.36), smoothstep(0.0, 0.75, t));
    return mix(night, morning, uDawn * 0.8);
  }
  vec3 fog(vec3 c, vec3 p) {
    float d = length(cameraPosition - p);
    return mix(c, haze(p.y), 1.0 - exp(-d * d * 0.00024 - d * 0.0035));
  }
  // Things right in front of the camera dissolve, so they do not hide the ride.
  void clearView(vec3 p) {
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (length(cameraPosition - p) < 5.0 + 6.0 * grain) discard;
  }
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

const solidVertex = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec3 vL;
  void main() {
    vec4 p = vec4(position, 1.0); vec3 n = normal;
    #ifdef USE_INSTANCING
      p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
    #endif
    vL = position; vP = (modelMatrix * p).xyz; vN = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
  }`;

// The soft parts: the floor of clouds, and everything that is not a light itself.
const solidFragment = /* glsl */ `
  ${lightCode}
  uniform vec3 uColor;
  varying vec3 vP; varying vec3 vN; varying vec3 vL;
  void main() {
    clearView(vP);
    vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    float a = noise(vP * 0.6) * 0.6 + noise(vP * 1.7) * 0.4;
    n = normalize(n + (a - 0.5) * 0.7);
    float rim = pow(1.0 - abs(dot(n, normalize(cameraPosition - vP))), 2.0);
    vec3 c = uColor * (0.65 + a * 0.7 + rim * 0.5) * lightAt(vP, n);
    gl_FragColor = vec4(fog(c, vP), 1.0);
  }`;

const fluffVertex = solidVertex.replace("varying vec3 vL;", "varying vec3 vL; attribute float aShade; varying float vS;").replace("vL = position;", "vL = position; vS = aShade;");
const fluffFragment = /* glsl */ `
  ${lightCode}
  varying vec3 vP; varying vec3 vN; varying vec3 vL; varying float vS;
  void main() {
    clearView(vP);
    vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
    float a = noise(vP * 0.9 + uTime * 0.05) * 0.55 + noise(vP * 2.3) * 0.3 + noise(vP * 5.1) * 0.15;
    n = normalize(n + (vec3(a, noise(vP * 1.9 + 7.0), noise(vP * 2.1 + 3.0)) - 0.5) * 0.45);
    float open = smoothstep(0.05, 0.95, vS * 0.9 + (a - 0.5) * 0.35 + 0.08);
    float edge = pow(1.0 - abs(dot(n, v)), 2.5);
    vec3 light = lightAt(vP, n);
    vec3 c = mix(vec3(0.10, 0.07, 0.46), vec3(0.66, 0.80, 1.0), open) * light * (0.12 + 1.10 * open);
    c += light * light * edge * open * 0.45;
    gl_FragColor = vec4(fog(c, vP), 1.0);
  }`;

// Towers of servers: dark metal in rows, with small lights that blink.
const towerFragment = /* glsl */ `
  ${lightCode}
  varying vec3 vP; varying vec3 vN; varying vec3 vL;
  void main() {
    clearView(vP);
    vec3 n = normalize(vN);
    float along = dot(vP, normalize(cross(n, vec3(0.0, 1.0, 0.0)) + 0.0001));
    vec2 cell = vec2(along * 1.5, vP.y * 1.15), id = floor(cell), f = fract(cell);
    float side = step(abs(n.y), 0.5);
    float row = smoothstep(0.0, 0.10, f.y) * smoothstep(1.0, 0.90, f.y);
    float door = smoothstep(0.0, 0.05, fract(along * 0.25)) * smoothstep(1.0, 0.95, fract(along * 0.25));
    vec3 light = lightAt(vP, n);
    vec3 c = vec3(0.22, 0.30, 0.44) * (0.30 + 0.70 * row * door) * light;
    float h = hash(vec3(id, floor(n.x * 2.0) + n.z));
    float on = step(0.72, h) * side * (0.55 + 0.45 * sin(uTime * (0.6 + h * 3.0) + h * 60.0));
    vec2 q = (f - vec2(0.5, 0.5)) * vec2(1.0, 1.25);
    float dot_ = smoothstep(0.17, 0.09, length(q - vec2(clamp(q.x, -0.18, 0.18) * step(0.9, h), 0.0)));
    vec3 tint = h > 0.93 ? vec3(1.0, 0.32, 0.12) : h > 0.86 ? vec3(0.35, 1.0, 0.55) : vec3(0.15, 0.75, 1.0);
    c += tint * dot_ * on * (0.16 + 0.55 * clamp(dot(light, vec3(0.5)), 0.0, 1.4) + uDawn * 0.6);
    gl_FragColor = vec4(fog(c, vP), 1.0);
  }`;

// Cables with pulses of data that run through them.
const cableFragment = /* glsl */ `
  ${lightCode}
  varying vec3 vP; varying vec3 vN; varying vec3 vL;
  void main() {
    clearView(vP);
    vec3 n = normalize(vN), light = lightAt(vP, n);
    float pulse = pow(0.5 + 0.5 * sin(atan(vL.y, vL.x) * 9.0 - uTime * 1.6 + vL.z), 24.0);
    vec3 c = vec3(0.16, 0.20, 0.36) * light + vec3(0.1, 0.8, 1.0) * pulse * (0.35 + uDawn);
    gl_FragColor = vec4(fog(c, vP), 1.0);
  }`;

// Small lamps and data packets glow when light comes near, like plankton does.
const lampVertex = /* glsl */ `
  uniform float uTime; uniform float uSway;
  attribute vec3 aColor; attribute float aPhase;
  varying vec3 vP; varying vec3 vN; varying vec3 vC; varying vec2 vUv; varying float vPhase;
  void main() {
    vec4 p = instanceMatrix * vec4(position, 1.0);
    vec3 origin = instanceMatrix[3].xyz;
    p.x += sin(uTime * 0.7 + origin.z * 0.3 + aPhase) * uSway; p.z += cos(uTime * 0.5 + origin.x * 0.3) * uSway * 0.6;
    vP = p.xyz; vN = normalize(mat3(instanceMatrix) * normal); vC = aColor; vUv = uv; vPhase = aPhase;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;
const lampFragment = /* glsl */ `
  ${lightCode}
  uniform float uBase;
  varying vec3 vP; varying vec3 vN; varying vec3 vC; varying vec2 vUv; varying float vPhase;
  void main() {
    clearView(vP);
    vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    vec3 l = lightAt(vP, n);
    float near = clamp(dot(l, vec3(0.5)) * 1.5, 0.0, 1.6);
    float vein = 0.75 + 0.5 * vUv.y;
    float twinkle = 0.8 + 0.2 * sin(uTime * 1.6 + vPhase * 9.0);
    vec3 c = vC * vein * (uBase * twinkle + near * near * 0.55 + near * 0.3 + uDawn * 0.4);
    gl_FragColor = vec4(fog(c, vP), 1.0);
  }`;

const deviceFragment = /* glsl */ `
  ${lightCode}
  uniform vec3 uTint; uniform vec3 uTint2; uniform float uBloom; uniform float uHover; uniform float uBad;
  varying vec3 vP; varying vec3 vN; varying vec3 vL;
  void main() {
    clearView(vP);
    vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    float rim = pow(1.0 - abs(dot(n, normalize(cameraPosition - vP))), 1.7);
    float ring = smoothstep(0.93, 0.98, sin(vL.y * 6.0 + 0.6));
    float spots = ring * (0.25 + pow(0.5 + 0.5 * sin(atan(vL.x, vL.z) * 2.0 - uTime * 1.5 + vL.y), 4.0)); // light runs around it
    vec3 tint = mix(uTint, uTint2, clamp(abs(vL.y) * 0.36 + 0.12 * sin(vL.x * 2.0), 0.0, 1.0));
    vec3 asleep = vec3(0.42, 0.50, 0.66) * lightAt(vP, n) * (0.85 + ring) + vec3(0.05, 0.13, 0.34) * rim * 1.6;
    vec3 h = normalize(normalize(cameraPosition - vP) + normalize(vec3(0.3, 0.9, 0.4)));
    float shine = pow(max(dot(n, h), 0.0), 40.0);
    vec3 awake = tint * tint * (0.30 + 0.35 * max(n.y, 0.0)) + tint * (rim * 0.85 + spots * 0.6 + 0.10) * (0.92 + 0.08 * sin(uTime * 2.0 + vP.x)) + shine * 0.5;
    vec3 c = mix(asleep, awake, uBloom);
    c += vec3(0.45, 0.9, 1.0) * uHover * (rim * 0.9 + 0.05) * (0.75 + 0.25 * sin(uTime * 4.0));
    c = mix(c, vec3(1.0, 0.05, 0.12) * (0.25 + rim * 1.3) * (0.8 + 0.2 * sin(uTime * 7.0 + vP.y * 3.0)), uBad);
    gl_FragColor = vec4(fog(c, vP), 1.0);
  }`;

// The cloud moves in a slow wave that grows towards its end.
const wave = /* glsl */ `
  uniform float uTime; uniform float uSpeed;
  float waveY(float z, float x) {
    float tail = smoothstep(-3.0, 10.0, z);
    return sin(uTime * (1.5 + uSpeed) - z * 0.42) * (0.10 + tail * tail * 1.2) + sin(uTime * (1.2 + uSpeed * 0.7) - 0.6) * pow(max(abs(x) - 2.2, 0.0), 1.2) * 0.26;
  }`;
const cloudVertex = /* glsl */ `
  ${wave}
  attribute float aShade; varying vec3 vP; varying vec3 vN; varying vec3 vL; varying float vS;
  void main() {
    vec3 p = position;
    p += normal * 0.06 * sin(uTime * 0.9 + p.x * 1.1 + p.z * 0.9 + p.y); // it breathes
    p.y += waveY(p.z, p.x);
    vL = position; vS = aShade; vP = (modelMatrix * vec4(p, 1.0)).xyz; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
  }`;
// Light shines from the inside: the folds are deep blue, the round tops are bright.
const cloudColor = /* glsl */ `
  vec3 cloudColor(vec3 at, vec3 n, float open, float edge) {
    float up = 0.5 + 0.5 * n.y;
    float t = clamp(open * 0.80 + up * 0.42 - 0.26, 0.0, 1.0);
    vec3 c = mix(vec3(0.015, 0.06, 0.42), vec3(0.02, 0.28, 0.78), smoothstep(0.0, 0.6, t));
    c = mix(c, vec3(0.20, 0.76, 0.96), smoothstep(0.5, 1.05, t) * 0.85);
    c += vec3(0.10, 0.75, 1.0) * edge * 0.35;
    c = mix(c, c * vec3(1.9, 1.15, 0.95) + vec3(0.10, 0.03, 0.02), uDawn * 0.35 * up);
    // Quiet lightning inside
    float flash = smoothstep(0.66, 0.90, noise(vec3(at.xz * 0.30, floor(uTime * 1.4) * 3.7))) * exp(-3.5 * fract(uTime * 1.4));
    return (c + vec3(0.55, 0.75, 1.0) * flash * 0.75 * (1.2 - open)) * uGlow;
  }`;
const cloudFragment = /* glsl */ `
  ${lightCode}
  ${cloudColor}
  varying vec3 vP; varying vec3 vN; varying vec3 vL; varying float vS;
  void main() {
    float a = noise(vL * 1.6 + uTime * 0.12) * 0.5 + noise(vL * 3.7 - uTime * 0.1) * 0.3 + noise(vL * 8.0) * 0.2;
    vec3 n = normalize(vN + (vec3(a, noise(vL * 3.1 + 9.0), noise(vL * 2.9 + 4.0)) - 0.5) * 0.4);
    float edge = pow(1.0 - max(dot(n, normalize(cameraPosition - vP)), 0.0), 1.8);
    vec3 c = cloudColor(vL, n, clamp(vS + (a - 0.5) * 0.7, 0.0, 1.0), edge);
    // Data runs through it as small sparks
    c += vec3(0.6, 1.0, 0.9) * smoothstep(0.90, 0.95, noise(vL * 5.5 + vec3(0.0, 0.0, -uTime * 1.5))) * 0.7;
    gl_FragColor = vec4(c, 1.0);
  }`;
// Loose mist around it, so that it has no hard edge
const mistVertex = /* glsl */ `
  ${wave}
  uniform float uScale; attribute float aSize; varying vec3 vL; varying vec3 vN; varying float vZ;
  void main() {
    vec3 p = position + normal * (0.12 + 0.10 * sin(uTime * 0.6 + aSize * 50.0));
    p.y += waveY(p.z, p.x);
    vec4 v = modelViewMatrix * vec4(p, 1.0);
    vL = position; vN = normalize(mat3(modelMatrix) * normal); vZ = aSize;
    gl_PointSize = aSize * uScale * 1.65 / -v.z; gl_Position = projectionMatrix * v;
  }`;
const mistFragment = /* glsl */ `
  ${lightCode}
  ${cloudColor}
  varying vec3 vL; varying vec3 vN; varying float vZ;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q) * 2.0 + (noise(vec3(q * 5.0, vZ * 40.0 + uTime * 0.12)) - 0.5) * 0.9;
    float a = smoothstep(1.0, 0.1, d) * smoothstep(1.0, 0.75, length(q) * 2.0) * 0.32;
    if (a < 0.01) discard;
    gl_FragColor = vec4(cloudColor(vL, normalize(vN + vec3(q.x, -q.y, 0.0)), 0.68, 0.15), a);
  }`;

const dotVertex = /* glsl */ `
  uniform float uTime; uniform vec3 uCenter; uniform float uScale;
  attribute float aSize; attribute vec3 aColor; varying vec3 vC; varying float vA;
  void main() {
    vec3 p = position + vec3(sin(uTime * 0.3 + position.y * 7.0), sin(uTime * 0.23 + position.x * 5.0), cos(uTime * 0.27 + position.z)) * 1.2;
    p = mod(p - uCenter + 35.0, 70.0) - 35.0 + uCenter; // the dots follow the ride without an end
    vec4 v = viewMatrix * vec4(p, 1.0);
    vA = (0.45 + 0.55 * sin(uTime * 1.3 + aSize * 40.0)) * smoothstep(38.0, 12.0, -v.z) * smoothstep(1.0, 4.0, -v.z);
    vC = aColor; gl_PointSize = aSize * uScale / -v.z; gl_Position = projectionMatrix * v;
  }`;
const burstVertex = /* glsl */ `
  uniform float uAge; uniform float uScale;
  attribute float aSize; attribute vec3 aColor; varying vec3 vC; varying float vA;
  void main() {
    float t = 1.0 - exp(-uAge * 2.2);
    vec3 p = position * t * 9.0 + vec3(0.0, uAge * 0.7 - uAge * uAge * 0.12, 0.0);
    vec4 v = modelViewMatrix * vec4(p, 1.0);
    vA = smoothstep(3.2, 0.6, uAge); vC = aColor;
    gl_PointSize = aSize * uScale / -v.z; gl_Position = projectionMatrix * v;
  }`;
const tipVertex = /* glsl */ `
  ${wave}
  uniform float uScale; attribute float aT; attribute float aPhase; varying vec3 vC; varying float vA;
  void main() {
    vec3 p = position + vec3(sin(uTime * 1.1 + aPhase - aT * 2.0), cos(uTime * 0.9 + aPhase * 2.0 - aT * 2.0), 0.0) * aT * aT * 0.9;
    p.y += waveY(position.z * 0.6, 0.0);
    vec4 v = modelViewMatrix * vec4(p, 1.0); vC = vec3(0.12, 0.85, 1.0); vA = 1.0;
    gl_PointSize = 1.1 * uScale / -v.z; gl_Position = projectionMatrix * v;
  }`;
const dotFragment = /* glsl */ `
  varying vec3 vC; varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = pow(max(1.0 - d, 0.0), 2.2) + smoothstep(0.32, 0.12, d) * 0.8;
    gl_FragColor = vec4(vC * a * vA, a * vA);
  }`;
const cableEndVertex = tipVertex.replace(/gl_PointSize[^;]*;/, "").replace("vA = 1.0", "vA = 0.25 + aT * 0.75");
const cableEndFragment = "varying vec3 vC; varying float vA; void main() { gl_FragColor = vec4(vC * vA * 0.55, vA); }";
const beamFragment = /* glsl */ `
  uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vL;
  void main() {
    float edge = pow(abs(dot(normalize(vN), normalize(cameraPosition - vP))), 2.0);
    float rays = 0.65 + 0.35 * sin(atan(vL.x, vL.z) * 7.0 + uTime * 0.25);
    float a = edge * rays * smoothstep(-22.0, -4.0, vL.y) * 0.16;
    gl_FragColor = vec4(vec3(0.45, 0.75, 1.0) * a, a);
  }`;

const skyFragment = /* glsl */ `
  ${lightCode}
  varying vec3 vP; varying vec3 vN; varying vec3 vL;
  void main() {
    vec3 d = normalize(vL);
    float rays = noise(vec3(atan(d.x, d.z) * 9.0, 0.0, uTime * 0.05)) * smoothstep(0.02, 0.6, d.y) * smoothstep(1.0, 0.5, d.y);
    float s = max(dot(d, normalize(vec3(sun.x, 0.10, sun.z))), 0.0);
    vec3 rise = vec3(1.0, 0.38, 0.22) * (pow(s, 5.0) * 0.55 + pow(s, 60.0) * 0.9) + vec3(1.0, 0.80, 0.50) * smoothstep(0.9965, 0.9985, s) * 1.6;
    gl_FragColor = vec4(haze(d.y * 70.0) + vec3(0.03, 0.10, 0.20) * rays + rise * uDawn, 1.0);
  }`;

// --- Shapes ---

const lathe = (points: [number, number][], steps = 20) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), steps);
const tube = (points: THREE.Vector3[], radius: number, steps = 14) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps, radius, 6);
const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// The cloud that the player rides: a big round front, one wing on each side, and a tail.
const body: Puff[] = [
  [0, 0, -3.2, 1.9], [0, 0.3, -1.0, 2.2], [0, 0.1, 1.5, 1.95], [0, 0, 3.8, 1.5], [0, 0, 5.8, 1.1], [0, 0.05, 7.5, 0.8], [0, 0.1, 8.9, 0.6],
  [-1.2, 0, -3.9, 1.1], [1.2, 0, -3.9, 1.1], [-1.5, 0.5, -0.6, 1.3], [1.6, 0.4, 0.2, 1.3],
  ...[-1, 1].flatMap((side): Puff[] => [
    [side * 2.7, 0.1, -1.2, 1.15], [side * 2.6, 0, 0.6, 1.25], [side * 2.3, -0.1, 2.3, 1.0], [side * 3.8, 0.05, -0.6, 1.05], [side * 3.7, -0.05, 1.1, 1.0], [side * 3.2, -0.1, 2.6, 0.75],
    [side * 4.9, 0, 0.2, 0.9], [side * 4.7, -0.1, 1.7, 0.75], [side * 5.9, -0.05, 1.2, 0.7], [side * 5.7, -0.1, 2.4, 0.5], [side * 6.7, -0.05, 2.3, 0.5], [side * 7.2, 0, 3.2, 0.34],
  ]),
  [-1.0, 0.1, 9.6, 0.62], [1.0, 0.1, 9.6, 0.62], [-1.9, 0.1, 10.3, 0.52], [1.9, 0.1, 10.3, 0.52], [-2.8, 0.1, 11.2, 0.36], [2.8, 0.1, 11.2, 0.36],
];

interface Part {
  geometry: THREE.BufferGeometry;
  at: THREE.Vector3;
  rise: number; // how far it moves up when the device wakes up
  spin: number;
  size: number;
}
interface DeviceShape {
  parts: Part[];
  height: number;
  colors: [number, number];
}

// The devices look like what they are: disks, a bucket, a rack, a network and a key.
function deviceShape(group: string, random: () => number): DeviceShape {
  const part = (geometry: THREE.BufferGeometry, y: number, rise = 0, spin = 0, x = 0, z = 0, size = 1): Part => ({ geometry, at: V(x, y, z), rise, spin, size });

  if (group === "Databases") {
    const disk = lathe([[0, 0], [1.75, 0], [1.9, 0.12], [1.9, 0.85], [1.75, 0.97], [1.3, 0.97], [1.2, 0.86], [0, 0.86]], 36);
    return { parts: [0, 1, 2].map((i) => part(disk, 0.3 + i * 1.08, i * 0.5, i % 2 ? -0.5 : 0.5)), height: 4.6, colors: [0x04c9c0, 0x6dff8f] };
  }
  if (group === "Storage") {
    const bucket = lathe([[0, 0], [1.25, 0], [1.32, 0.1], [1.95, 2.6], [2.12, 2.65], [2.12, 2.85], [1.85, 2.85], [1.2, 0.25], [0, 0.25]], 32);
    const handle = new THREE.TorusGeometry(1.95, 0.09, 8, 30, Math.PI).rotateX(0.5).translate(0, 2.7, 0);
    const files = Array.from({ length: 6 }, (_, i) => part(box(0.72, 0.72, 0.72), 1.5 + (i % 3) * 0.35, 1.5 + i * 0.42, 0.8 - (i % 2) * 1.6, Math.cos(i * 2.1) * 0.75, Math.sin(i * 2.1) * 0.75, 0.7 + random() * 0.4));
    return { parts: [part(merge([bucket, handle]), 0.2), ...files], height: 4.7, colors: [0xffa62b, 0xe8309c] };
  }
  if (group === "Servers") {
    const frame = merge([box(0.18, 4.5, 2, -1.5, 2.25), box(0.18, 4.5, 2, 1.5, 2.25), box(3.2, 0.18, 2, 0, 4.5), box(3.2, 0.18, 2, 0, 0.05)]);
    const blade = merge([box(2.7, 0.72, 1.8), box(0.9, 0.12, 0.1, 0.6, 0, 0.95), box(0.16, 0.16, 0.1, -1.05, 0, 0.95), box(0.16, 0.16, 0.1, -0.75, 0, 0.95)]);
    return { parts: [part(frame, 0.2), ...[0, 1, 2, 3].map((i) => ({ ...part(blade, 0.95 + i * 1.03), spin: 0 }))], height: 4.9, colors: [0xff7a12, 0xffd84a] };
  }
  if (group === "Network") {
    const nodes = [V(0, 2.4, 0), V(-1.9, 1.2, 0.5), V(1.8, 1.1, 0.7), V(-1.5, 3.7, -0.4), V(1.6, 3.8, 0.2), V(0.1, 0.8, -1.5), V(0.2, 4.7, -0.6)];
    const wires = nodes.slice(1).map((n) => tube([nodes[0], nodes[0].clone().lerp(n, 0.5), n], 0.09, 6));
    wires.push(tube([nodes[1], nodes[3]], 0.05, 6), tube([nodes[2], nodes[4]], 0.05, 6), tube([nodes[3], nodes[6]], 0.05, 6), tube([nodes[4], nodes[6]], 0.05, 6));
    const balls = nodes.map((n, i) => new THREE.SphereGeometry(i === 0 ? 0.85 : 0.46, 20, 14).translate(n.x, n.y, n.z));
    return { parts: [part(merge([...wires, ...balls]), 0.2, 0.4, 0.35)], height: 5.2, colors: [0x3b66ff, 0xa58bff] };
  }
  if (group === "Permissions") {
    const key = merge([
      new THREE.TorusGeometry(1.05, 0.3, 12, 30).translate(0, 3.6, 0), box(0.42, 2.7, 0.42, 0, 1.35), box(0.85, 0.36, 0.42, 0.55, 0.3), box(0.62, 0.36, 0.42, 0.45, 0.95),
    ]);
    return { parts: [part(key, 0.3, 0.7, 0.8)], height: 5.1, colors: [0x9a3dff, 0xff7fe2] };
  }
  const cubes = Array.from({ length: 5 }, (_, i) => part(box(1.3, 1.3, 1.3), 0.8 + i * 0.75, i * 0.2, 0.4, Math.cos(i * 2.4) * 0.9, Math.sin(i * 2.4) * 0.9, 1 - i * 0.12));
  return { parts: cubes, height: 4.6, colors: [0x1fc4ff, 0xc4f6ff] };
}

interface Device {
  info: DeviceInfo;
  at: THREE.Vector3;
  top: THREE.Vector3;
  color: THREE.Color;
  uniforms: Record<string, THREE.IUniform>;
  parts: (Part & { mesh: THREE.Object3D })[];
  bloom: number;
  bad: number;
  hover: number;
  shake: number;
  waitUntil: number; // the fix is still on its way
}

export function createWorld(canvas: HTMLCanvasElement, labels: HTMLElement[], infos: DeviceInfo[], seed: string, onNear: (address: string) => void): World {
  const random = randomFrom(seed);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 260);
  const composer = new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.75, 0.74);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // Uniforms that every material shares.
  const shared = {
    uTime: { value: 0 }, uRide: { value: V(0, 6, 8) }, uGlow: { value: 1 }, uDawn: { value: 0 }, uSpeed: { value: 0 }, uScale: { value: 400 }, uCenter: { value: V(0, 0, 0) },
    uLights: { value: Array.from({ length: maxLights }, () => new THREE.Vector4()) },
    uColors: { value: Array.from({ length: maxLights }, () => new THREE.Color(0)) },
  };
  const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}, options: THREE.ShaderMaterialParameters = {}) =>
    new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, ...uniforms }, side: THREE.DoubleSide, ...options });
  const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
  const solid = (color: number) => material(solidVertex, solidFragment, { uColor: { value: new THREE.Color(color) } });

  // --- The inside of the cloud ---
  const step = infos.length > 20 ? 9 : 14;
  const end = -(24 + infos.length * step);
  const length = 70 - end + 50;
  const middle = (50 + end - 70) / 2;

  const fluff = material(fluffVertex, fluffFragment);
  const ground = new THREE.PlaneGeometry(130, length + 60, 104, Math.round((length + 60) / 1.25)).rotateX(-Math.PI / 2).translate(0, 0, middle);
  const groundAt = ground.attributes.position;
  const folds = new Float32Array(groundAt.count);
  for (let i = 0; i < groundAt.count; i++) {
    const x = groundAt.getX(i), z = groundAt.getZ(i), big = billow(x, z, 9), small = billow(x + 40, z, 3.4);
    folds[i] = clamp(big * 0.70 + small * 0.55 - 0.20, 0, 1);
    groundAt.setY(i, groundY(x, z) - 3.4 + big * 3.4 + small * 1.5);
  }
  ground.setAttribute("aShade", new THREE.BufferAttribute(folds, 1));
  ground.computeVertexNormals();
  scene.add(new THREE.Mesh(ground, fluff));

  const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 24, 16), material(solidVertex, skyFragment, {}, { depthWrite: false }));
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);

  const place = new THREE.Object3D();
  const instances = (geometry: THREE.BufferGeometry, mat: THREE.Material, count: number, setup: (i: number) => void) => {
    const mesh = new THREE.InstancedMesh(geometry, mat, count);
    mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      place.position.set(0, 0, 0); place.rotation.set(0, 0, 0); place.scale.setScalar(1);
      setup(i);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    }
    scene.add(mesh);
    return mesh;
  };
  const somewhereZ = () => 45 - random() * length;

  // Towers of servers on both sides of the path
  instances(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), material(solidVertex, towerFragment), Math.round(length / 4.5), (i) => {
    const z = 45 - (i + random()) * 4.5;
    const side = i % 2 ? 1 : -1;
    const far = random() ** 1.5;
    const x = pathX(z) + side * (23 + far * 30);
    place.position.set(x, -6, z);
    place.rotation.y = pathTurn(z) + (random() - 0.5) * 0.5;
    place.scale.set(5 + random() * 5, 22 + random() * 48, 5 + random() * 5);
  });

  // Heaps of cloud on the floor, in three shapes
  const heaps = [0, 1, 2].map(() => {
    const parts: Puff[] = Array.from({ length: 6 }, (_, i) => [Math.cos(i * 1.9) * (i ? 1.15 : 0), i ? 0 : 0.35, Math.sin(i * 1.9) * (i ? 1 : 0), i ? 0.6 + random() * 0.35 : 1.15]);
    return cloudShape(fluffy(parts, random, 16), 0.13, 0.14);
  });
  for (const heap of heaps) instances(heap, fluff, Math.round(length * 0.35), () => {
    const z = 50 - random() * length;
    const x = pathX(z) + (random() < 0.5 ? -1 : 1) * (9 + random() ** 0.8 * 38);
    const size = 1 + random() * 2.4 * Math.min(1, Math.abs(x - pathX(z)) / 20);
    place.position.set(x, groundY(x, z) - size * 0.2, z);
    place.rotation.y = random() * 6;
    place.scale.set(size * 1.15, size, size * 1.15);
  });

  // Bundles of cables that bend over the path, so the cloud flies through them
  const bundle = merge([[17, 0, 0.55], [18.1, 0.9, 0.4], [17.6, -0.9, 0.42], [18.6, -0.2, 0.3]].map(([radius, z, thick]) => {
    const g = new THREE.TorusGeometry(radius, thick, 8, 60, Math.PI).translate(0, 0, z);
    const at = g.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const a = Math.atan2(at.getY(i), at.getX(i));
      at.setZ(i, at.getZ(i) + Math.sin(a * 3 + radius) * 1.6);
      at.setY(i, at.getY(i) * (1.02 + 0.07 * Math.sin(a * 7 + radius * 2)));
    }
    g.computeVertexNormals();
    return g;
  }));
  instances(bundle, material(solidVertex, cableFragment), Math.max(1, Math.floor(length / 46)), (i) => {
    const z = 4 - i * 46;
    place.position.set(pathX(z), -1, z);
    place.rotation.y = pathTurn(z) + (random() - 0.5) * 0.4;
    place.scale.setScalar(1.05 + random() * 0.2);
  });

  const colored = (mesh: THREE.InstancedMesh, colors: THREE.Color[]) => {
    const values = new Float32Array(mesh.count * 3), phase = new Float32Array(mesh.count);
    for (let i = 0; i < mesh.count; i++) {
      colors[Math.floor(random() * colors.length)].clone().multiplyScalar(0.6 + random() * 0.6).toArray(values, i * 3);
      phase[i] = random() * 6;
    }
    mesh.geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(values, 3));
    mesh.geometry.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
  };
  const palette = (...hex: number[]) => hex.map((h) => new THREE.Color(h));

  // Curtains of warning lamps that hang down on their cables
  const perVine = 18;
  const vines = Math.round(length * 0.85);
  let vine = { x: 0, y: 0, z: 0, gap: 0, turn: 0 };
  let curtain = { x: 0, z: 0, top: 0 };
  const strings: { x: number; y: number; z: number; long: number }[] = [];
  colored(
    instances(new THREE.CapsuleGeometry(0.17, 0.28, 4, 10), material(lampVertex, lampFragment, { uBase: { value: 0.035 }, uSway: { value: 0.12 } }), vines * perVine, (i) => {
      const n = i % perVine;
      if (n === 0) {
        if (i % (perVine * 9) === 0) {
          const z = somewhereZ(), side = random() < 0.5 ? -1 : 1;
          curtain = { x: pathX(z) + side * (12 + random() * 14), z, top: 17 + random() * 9 };
        }
        vine = { x: curtain.x + (random() - 0.5) * 8, y: curtain.top + random() * 4, z: curtain.z + (random() - 0.5) * 7, gap: 0.6 + random() * 0.4, turn: random() * 6 };
        strings.push({ x: vine.x, y: vine.y, z: vine.z, long: perVine * vine.gap });
      }
      place.position.set(vine.x, vine.y - n * vine.gap - random() * 0.2, vine.z);
      place.scale.setScalar(0.75 + random() * 0.6);
    }),
    palette(0xff2412, 0xff3f16, 0xff1a3a, 0xff7a22),
  );
  instances(new THREE.CylinderGeometry(0.035, 0.035, 1, 5), solid(0x54668f), strings.length, (i) => {
    const s = strings[i];
    place.position.set(s.x, s.y + 12 - s.long / 2, s.z);
    place.scale.y = s.long + 24;
  });

  // Packets of data that rest in patches on the floor
  let patch = { x: 0, z: 0, size: 0 };
  colored(
    instances(new THREE.BoxGeometry(0.3, 0.3, 0.3), material(lampVertex, lampFragment, { uBase: { value: 0.03 }, uSway: { value: 0.06 } }), Math.round(length * 13), (i) => {
      if (i % 45 === 0) {
        const z = somewhereZ();
        patch = { x: pathX(z) + (random() - 0.5) * 42, z, size: 2 + random() * 4.5 };
      }
      const a = random() * 6.283, r = Math.sqrt(random()) * patch.size;
      const x = patch.x + Math.cos(a) * r, z = patch.z + Math.sin(a) * r;
      place.position.set(x, groundY(x, z) + 0.5 + random() ** 2 * 1.6, z);
      place.rotation.set(random() * 3, random() * 3, 0);
      place.scale.setScalar(0.6 + random() * 1.3);
    }),
    palette(0x9dff2e, 0xd8ff3a, 0x4dff6a, 0x1effc8),
  );
  const dots = (count: number, vertex: string, spread: number, colors: THREE.Color[], sizes: [number, number], uniforms: Record<string, THREE.IUniform> = {}) => {
    const g = new THREE.BufferGeometry();
    const position = new Float32Array(count * 3), color = new Float32Array(count * 3), size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      V(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(spread).toArray(position, i * 3);
      colors[i % colors.length].toArray(color, i * 3);
      size[i] = mix(sizes[0], sizes[1], random() ** 3);
    }
    g.setAttribute("position", new THREE.BufferAttribute(position, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const points = new THREE.Points(g, material(vertex, dotFragment, uniforms, glow));
    points.frustumCulled = false;
    scene.add(points);
    return points;
  };
  dots(650, dotVertex, 70, palette(0x7ff6ff, 0x9dffd0, 0xfff1a8, 0x6aa8ff), [0.12, 0.65]);

  // --- Devices ---
  const devices: Device[] = infos.map((info, i) => {
    const z = -(18 + i * step + random() * 3);
    const side = i % 2 ? 1 : -1;
    const x = pathX(z) + side * (infos.length === 1 ? 6 : 9 + random() * 3);
    const shape = deviceShape(info.group, random);
    const size = 1.6;
    const color = new THREE.Color(shape.colors[0]).lerp(new THREE.Color(shape.colors[1]), 0.35);
    const uniforms = { uTint: { value: new THREE.Color(shape.colors[0]) }, uTint2: { value: new THREE.Color(shape.colors[1]) }, uBloom: { value: 0 }, uHover: { value: 0 }, uBad: { value: 0 } };
    const look = material(solidVertex, deviceFragment, uniforms);
    const group = new THREE.Group();
    group.position.set(x, groundY(x, z) + 0.9, z);
    group.rotation.y = Math.atan2(pathX(z) - x, 14); // the front looks at the path
    group.scale.setScalar(size);
    const parts = shape.parts.map((p) => {
      const mesh = new THREE.Mesh(p.geometry, look);
      group.add(mesh);
      return { ...p, mesh };
    });
    // Each device stands on its own small cloud.
    const stand = new THREE.Mesh(heaps[i % 3], fluff);
    stand.position.y = -0.85;
    stand.scale.set(1.6, 0.6, 1.6);
    group.add(stand);
    if (info.open) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 3.2, 44, 24, 1, true), material(solidVertex, beamFragment, {}, glow));
      beam.position.y = 21;
      group.add(beam);
    }
    scene.add(group);
    return { info, at: group.position, top: group.position.clone().add(V(0, shape.height * size, 0)), color, uniforms, parts, bloom: 0, bad: 0, hover: 0, shake: 0, waitUntil: 0 };
  });
  const find = (address: string | null) => devices.find((p) => p.info.address === address);

  // --- The cloud that the player rides ---
  const ride = new THREE.Group();
  ride.rotation.order = "YXZ";
  ride.position.set(pathX(12), 40, 12); // the level starts with a dive
  const cloud = cloudShape(fluffy(body, random), 0.17);
  ride.add(new THREE.Mesh(cloud, material(cloudVertex, cloudFragment)));
  const mist = new THREE.BufferGeometry(), mistAt: number[] = [], mistOut: number[] = [], mistSize: number[] = [];
  const cloudAt = cloud.attributes.position, cloudOut = cloud.attributes.normal;
  let back = 0; // the height of the place where the rider sits
  for (let i = 0; i < cloudAt.count; i++) if (Math.hypot(cloudAt.getX(i), cloudAt.getZ(i) + 1.2) < 0.35) back = Math.max(back, cloudAt.getY(i));
  for (let i = 0; i < 520; i++) {
    const k = Math.floor(random() * cloudAt.count), wide = Math.abs(cloudAt.getX(k)) + Math.max(0, cloudAt.getZ(k) - 2);
    mistAt.push(cloudAt.getX(k), cloudAt.getY(k), cloudAt.getZ(k));
    mistOut.push(cloudOut.getX(k), cloudOut.getY(k), cloudOut.getZ(k));
    mistSize.push((0.7 + random() * 0.9) * clamp(1.25 - wide * 0.07, 0.6, 1));
  }
  mist.setAttribute("position", new THREE.Float32BufferAttribute(mistAt, 3));
  mist.setAttribute("normal", new THREE.Float32BufferAttribute(mistOut, 3));
  mist.setAttribute("aSize", new THREE.Float32BufferAttribute(mistSize, 1));
  ride.add(new THREE.Points(mist, material(mistVertex, mistFragment, {}, { transparent: true, depthWrite: false })));

  // Cables with a light at the end float behind it.
  const cables = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 9) * Math.PI, out = 1.6 + (i % 3) * 0.9; // a fan from left to right
    const x = Math.cos(a), y = Math.sin(a);
    return new THREE.CatmullRomCurve3([V(x * 1.2, y * 0.9 - 0.2, 0.5 + (i % 4)), V(x * out * 1.5, y * out * 0.8 + 0.2, 4.5 + (i % 2) * 2), V(x * out * 2.1, y * out * 0.9 + 0.2, 9 + (i % 4) * 1.3)]);
  });
  const threads = cables.map((c, i) => {
    const g = new THREE.TubeGeometry(c, 16, 0.035, 5);
    const t = g.attributes.uv.array.filter((_, k) => k % 2 === 0);
    g.setAttribute("aT", new THREE.Float32BufferAttribute(t, 1));
    g.setAttribute("aPhase", new THREE.Float32BufferAttribute(new Float32Array(t.length).fill(i * 1.7), 1));
    return g;
  });
  ride.add(new THREE.Mesh(merge(threads), material(cableEndVertex, cableEndFragment, {}, glow)));
  const tips = new THREE.BufferGeometry().setFromPoints(cables.map((c) => c.getPoint(1)));
  tips.setAttribute("aT", new THREE.Float32BufferAttribute(cables.map(() => 1), 1));
  tips.setAttribute("aPhase", new THREE.Float32BufferAttribute(cables.map((_, i) => i * 1.7), 1));
  ride.add(new THREE.Points(tips, material(tipVertex, dotFragment, {}, glow)));

  // The rider: small, so that everything else looks big
  const rider = new THREE.Group();
  const cloth = solid(0x2b2f55), skinTone = solid(0xd9a27c), hair = solid(0x3a2030);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    rider.add(mesh);
    return mesh;
  };
  add(new THREE.CapsuleGeometry(0.2, 0.42, 4, 10), cloth, 0, 0.45, 0).rotation.x = -0.35;
  add(new THREE.SphereGeometry(0.2, 14, 12), skinTone, 0, 0.98, -0.2);
  add(new THREE.SphereGeometry(0.235, 14, 12), hair, 0, 1.04, -0.14);
  for (const side of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.09, 0.5, 4, 8), cloth, side * 0.3, 0.12, -0.12).rotation.set(1.1, 0, side * 0.4);
    add(new THREE.CapsuleGeometry(0.07, 0.42, 4, 8), cloth, side * 0.24, 0.55, -0.32).rotation.x = 1.15;
  }
  const scarf = new THREE.PlaneGeometry(0.26, 1.7, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.85);
  const scarfRest = scarf.attributes.position.clone();
  add(scarf, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.32, 0.12), side: THREE.DoubleSide }), 0, 0.82, 0);
  ride.add(rider);
  scene.add(ride);

  // --- Controls ---
  const keys = new Set<string>();
  const moves: Record<string, string> = { KeyW: "go", ArrowUp: "go", KeyS: "back", ArrowDown: "back", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right" };
  const onKey = (e: KeyboardEvent) => {
    const move = moves[e.code];
    if (!move || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.type === "keydown") { keys.add(move); goal = null; e.preventDefault(); } else keys.delete(move);
  };
  const letGo = () => keys.clear();
  let goal: { at: THREE.Vector3; look: THREE.Vector3 | null } | null = null;

  const seen = V(0, 0, 0);
  const screen = (p: THREE.Vector3) => {
    seen.copy(p).project(camera);
    return { x: (seen.x + 1) / 2 * canvas.clientWidth, y: (1 - seen.y) / 2 * canvas.clientHeight, ahead: seen.z < 1 };
  };
  const pick = (x: number, y: number) => {
    const box = canvas.getBoundingClientRect();
    let best: string | null = null, distance = 95;
    for (const p of devices) {
      const s = screen(V(p.at.x, (p.at.y + p.top.y) / 2, p.at.z));
      const d = Math.hypot(s.x - x + box.left, s.y - y + box.top);
      if (s.ahead && d < distance && p.at.distanceTo(ride.position) < 60) { best = p.info.address; distance = d; }
    }
    return best;
  };
  const onClick = (e: MouseEvent) => {
    const address = pick(e.clientX, e.clientY);
    if (address) { onNear(address); return; }
    // A click on the floor: fly there.
    const box = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), camera);
    const direction = ray.ray.direction;
    const far = direction.y < -0.05 ? Math.min(-(camera.position.y - 1) / direction.y, 45) : 45;
    goal = { at: camera.position.clone().addScaledVector(direction, far), look: null };
  };
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKey);
  addEventListener("blur", letGo);
  canvas.addEventListener("click", onClick);

  // --- Effects ---
  interface Effect { object: THREE.Points; age: number; life: number; step: (t: number, age: number) => void; done?: () => void }
  let effects: Effect[] = [];
  const burst = (at: THREE.Vector3, colors: THREE.Color[], count: number) => {
    const age = { value: 0 };
    const object = dots(count, burstVertex, 1.6, colors, [0.25, 0.9], { uAge: age });
    object.position.copy(at);
    effects.push({ object, age: 0, life: 3.2, step: (_, a) => { age.value = a; } });
  };

  let state: WorldState = { lit: [], half: [], missed: [], selected: null, target: null, end: "" };
  let time = 0, speed = 0, yaw = 0, bank = 0, dawn = 0, near = "", endedAt = 0, homeward = false, shift = 0, frame = 0, last = performance.now();
  const cameraAt = V(ride.position.x, 58, 40), lookAt = V(0, 20, 0);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w < h ? 74 : 58;
    camera.updateProjectionMatrix();
    shared.uScale.value = h * renderer.getPixelRatio() * 0.55;
  };
  // Slower computers get fewer pixels first, and lose the soft glow only after that.
  const levels = [Math.min(devicePixelRatio, 1.25), 1, 0.7, 0.5];
  let quality = 0, slow = 0, counted = 0;
  const setQuality = () => {
    renderer.setPixelRatio(levels[quality]);
    composer.setPixelRatio(levels[quality]);
    bloom.enabled = quality < 3;
    resize();
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);
  setQuality();

  const turnTo = (angle: number, dt: number) => {
    const difference = Math.atan2(Math.sin(angle - yaw), Math.cos(angle - yaw));
    const turn = clamp(difference * 2.2, -1.5, 1.5);
    yaw += turn * dt;
    return turn;
  };

  function flyOn(dt: number) {
    let turn = 0, wanted = 0;
    const p = ride.position;
    if (state.end === "won" && !calm) {
      // A last ride along the path, there and back, past everything that glows
      if (p.z < end - 6) homeward = true;
      if (p.z > 10) homeward = false;
      const z = p.z + (homeward ? 12 : -12);
      turn = turnTo(Math.atan2(p.x - pathX(z), p.z - z), dt); wanted = 10;
    } else if (goal) {
      const dx = goal.at.x - p.x, dz = goal.at.z - p.z, distance = Math.hypot(dx, dz);
      if (distance > 2.5) {
        turn = turnTo(Math.atan2(-dx, -dz), dt);
        wanted = clamp(distance * 0.9, 3, 26);
      } else if (goal.look) {
        turn = turnTo(Math.atan2(p.x - goal.look.x, p.z - goal.look.z) + 0.36, dt); // the device stays visible next to the ride
      } else goal = null;
    }
    if (keys.size && state.end !== "won") {
      turn = (keys.has("left") ? 1.35 : 0) - (keys.has("right") ? 1.35 : 0);
      yaw += turn * dt;
      wanted = keys.has("go") ? 17 : keys.has("back") ? -6 : Math.abs(speed) > 4 ? 6 : 2;
    }
    speed = mix(speed, wanted, 1 - Math.exp(-dt * 1.7));
    p.x -= Math.sin(yaw) * speed * dt;
    p.z -= Math.cos(yaw) * speed * dt;
    p.x = clamp(p.x, pathX(p.z) - 17, pathX(p.z) + 17);
    p.z = clamp(p.z, end - 12, 28);
    const height = groundY(p.x, p.z) + (state.end === "won" ? 8 : 6.2) + Math.sin(time * 0.8) * 0.45;
    const rise = height - p.y;
    p.y += rise * (1 - Math.exp(-dt * 1.4));
    bank = mix(bank, turn * 0.32, 1 - Math.exp(-dt * 2.5));
    ride.rotation.set(clamp(rise * 0.09, -0.3, 0.35), yaw, bank);
    shared.uSpeed.value = mix(shared.uSpeed.value, Math.abs(speed) * 0.02, dt);

    // Flying past a device opens its card.
    if (keys.size && !state.end) {
      const close = devices.reduce((a, b) => (a.at.distanceTo(p) < b.at.distanceTo(p) ? a : b));
      if (close.at.distanceTo(p) < 15 && close.info.address !== near) { near = close.info.address; onNear(near); }
    }
  }

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const real = (now - last) / 1000;
    last = now;
    const dt = Math.min(real, 0.1);
    time += dt;
    if (time > 1.5 && quality < levels.length - 1 && !document.hidden) {
      slow += real; counted++;
      if (counted === 40) { if (slow / counted > 0.034) { quality++; setQuality(); } slow = counted = 0; }
    }
    flyOn(dt);

    const wantDawn = state.end === "won" ? 1 : state.end === "lost" ? 0.3 : 0;
    dawn += (wantDawn - dawn) * (1 - Math.exp(-dt * 0.9));
    shared.uTime.value = time;
    shared.uDawn.value = dawn;
    shared.uGlow.value = 1 + 0.06 * Math.sin(time * 1.7);
    shared.uRide.value.copy(ride.position).add(V(-Math.sin(yaw) * 4, 0.5, -Math.cos(yaw) * 4));
    shared.uCenter.value.copy(camera.position).lerp(ride.position, 0.8);

    rider.position.set(0, back - 0.05 + waveAt(time, shared.uSpeed.value, -1.2), -1.2);
    const scarfAt = scarf.attributes.position;
    for (let i = 0; i < scarfAt.count; i++) {
      const z = scarfRest.getZ(i);
      scarfAt.setXYZ(i, scarfRest.getX(i) + Math.sin(time * 5 - z * 3) * z * 0.12, Math.sin(time * 6 - z * 4) * z * 0.13 + z * 0.1, z);
    }
    scarfAt.needsUpdate = true;

    for (const device of devices) {
      const a = device.info.address;
      const arrived = time >= device.waitUntil;
      const wantBloom = !arrived ? device.bloom : state.lit.includes(a) ? 1 : state.half.includes(a) ? 0.45 : 0;
      // At the end the light runs through everything, from the ride outwards.
      const wave = state.end ? clamp((time - endedAt) * 26 - device.at.distanceTo(ride.position), 0, 1) : 1;
      device.bloom += (mix(device.bloom, wantBloom, wave) - device.bloom) * (1 - Math.exp(-dt * 2.4));
      device.bad += ((state.missed.includes(a) ? 1 : 0) - device.bad) * (1 - Math.exp(-dt * 3));
      device.hover += ((state.target === a ? 1 : state.selected === a && !state.end ? 0.55 : 0) - device.hover) * (1 - Math.exp(-dt * 9));
      device.shake = Math.max(0, device.shake - dt * 1.6);
      device.uniforms.uBloom.value = device.bloom;
      device.uniforms.uBad.value = device.bad;
      device.uniforms.uHover.value = device.hover;
      const pop = 1 + 0.18 * Math.sin(Math.PI * clamp(device.bloom, 0, 1));
      device.parts.forEach((q, i) => {
        const lift = q.rise * device.bloom;
        q.mesh.position.set(q.at.x + Math.sin(time * 34) * device.shake * 0.2, q.at.y + lift + Math.sin(time * 1.3 + i) * 0.1 * device.bloom, q.at.z);
        q.mesh.rotation.y += q.spin * device.bloom * dt;
        q.mesh.scale.setScalar(q.size * pop);
      });
    }
    // The lights of the nearest repaired devices
    const shining = devices.filter((q) => q.bloom > 0.02 || q.bad > 0.02).sort((a, b) => a.at.distanceTo(camera.position) - b.at.distanceTo(camera.position));
    for (let i = 0; i < maxLights; i++) {
      const q = shining[i];
      shared.uLights.value[i].set(q?.top.x ?? 0, q?.top.y ?? 0, q?.top.z ?? 0, q ? Math.max(q.bloom * 1.15, q.bad * 0.7) : 0);
      if (q) shared.uColors.value[i].copy(q.color).lerp(new THREE.Color(0xff1028), q.bad);
    }

    for (const e of effects) {
      e.age += dt;
      e.step(Math.min(1, e.age / e.life), e.age);
      if (e.age >= e.life) { scene.remove(e.object); e.object.geometry.dispose(); (e.object.material as THREE.Material).dispose(); e.done?.(); }
    }
    effects = effects.filter((e) => e.age < e.life);

    // The camera follows the ride, and a little to the side of a selected device.
    const wide = canvas.clientWidth < canvas.clientHeight ? 1.55 : 1;
    const won = state.end === "won";
    const behind = (won ? 19 : 14.5 + Math.abs(speed) * 0.16) * wide;
    const goalAt = V(ride.position.x + Math.sin(yaw) * behind, ride.position.y + (won ? 8 : 7.2 * wide), ride.position.z + Math.cos(yaw) * behind);
    goalAt.y = Math.max(goalAt.y, groundY(goalAt.x, goalAt.z) + 3);
    cameraAt.lerp(goalAt, 1 - Math.exp(-dt * (time < 2.5 ? 1.3 : 2.6)));
    const ahead = V(ride.position.x - Math.sin(yaw) * 14, ride.position.y - 0.5, ride.position.z - Math.cos(yaw) * 14);
    const chosen = find(state.selected);
    if (chosen && goal && !won) ahead.lerp(chosen.at.clone().lerp(chosen.top, 0.7), 0.62);
    for (const device of devices) {
      const dx = cameraAt.x - device.at.x, dz = cameraAt.z - device.at.z, d = Math.hypot(dx, dz) || 1;
      if (d < 13 && !won) { cameraAt.x += (dx / d) * (13 - d) * dt * 4; cameraAt.z += (dz / d) * (13 - d) * dt * 4; }
    }
    cameraAt.x = clamp(cameraAt.x, pathX(cameraAt.z) - 17, pathX(cameraAt.z) + 17); // not into the towers
    lookAt.lerp(ahead, 1 - Math.exp(-dt * 3.2));
    // The card covers the right side and the fixes cover the bottom, so the picture moves away from them.
    const w = canvas.clientWidth, h = canvas.clientHeight;
    shift += ((chosen && w > 1000 ? 210 : w > 700 ? 170 : 0) - shift) * (1 - Math.exp(-dt * 3));
    camera.setViewOffset(w, h, shift, h * 0.12, w, h);
    camera.position.copy(cameraAt);
    camera.lookAt(lookAt);
    camera.rotation.z += bank * 0.12;
    camera.updateMatrixWorld();
    sky.position.copy(camera.position);

    labels.forEach((label, i) => {
      const s = screen(devices[i].top);
      const distance = devices[i].at.distanceTo(ride.position);
      const show = s.ahead && distance < 52 && s.y > 40 && s.y < canvas.clientHeight - 150 && s.x > -80 && s.x < canvas.clientWidth + 80;
      label.style.visibility = show ? "visible" : "hidden";
      if (show) {
        label.style.transform = `translate(-50%, -100%) translate(${s.x.toFixed(1)}px, ${Math.max(s.y - 8, s.x < 380 ? 172 : 128).toFixed(1)}px)`;
        label.style.opacity = String(clamp(1.6 - distance / 45, 0.55, 1));
        label.style.zIndex = String(100 - Math.round(distance));
      }
    });
    composer.render(dt);
  }
  frame = requestAnimationFrame(draw);

  return {
    update(next) {
      if (next.selected && next.selected !== state.selected && !next.end) {
        near = next.selected;
        const device = find(next.selected)!;
        if (!keys.size) {
          // Stop in front of the device, on the side of the path.
          const side = device.at.x < pathX(device.at.z) ? 1 : -1;
          const z = device.at.z + 15;
          goal = { at: V(clamp(device.at.x + side * 11, pathX(z) - 14, pathX(z) + 14), 0, z), look: device.at };
        }
      }
      if (next.end && !state.end) { endedAt = time; goal = null; }
      if (next.end && next.selected && next.selected !== state.selected && next.end !== "won") {
        const device = find(next.selected)!;
        goal = { at: device.at.clone().add(V(device.at.x < pathX(device.at.z) ? 11 : -11, 0, 15)), look: device.at };
      }
      state = next;
    },
    throwFix(address, right) {
      const device = find(address);
      if (!device) return;
      device.waitUntil = time + flight;
      const from = shared.uRide.value.clone(), to = device.top.clone().add(V(0, -1, 0));
      const colors = right ? [device.color, new THREE.Color(0xffffff)] : palette(0x9fb4d8, 0x5a6a92);
      const object = dots(26, burstVertex, 0.5, colors, [0.5, 1.7], { uAge: { value: 0.12 } });
      effects.push({
        object, age: 0, life: flight,
        step: (t) => object.position.lerpVectors(from, to, t * t * (3 - 2 * t)).add(V(0, Math.sin(t * Math.PI) * 4, 0)),
        done: () => {
          if (right) burst(to, [device.color, new THREE.Color(0xfff6c8), new THREE.Color(device.uniforms.uTint2.value)], 190);
          else { device.shake = 1; burst(to, palette(0x5a6a92, 0xff3355), 40); }
        },
      });
    },
    pick,
    dispose() {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      removeEventListener("keydown", onKey);
      removeEventListener("keyup", onKey);
      removeEventListener("blur", letGo);
      canvas.removeEventListener("click", onClick);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose?.();
      });
      composer.dispose();
      renderer.dispose();
    },
  };
}

// The same wave as in the shader, for the rider on the back.
const waveAt = (time: number, speed: number, z: number) => {
  const tail = THREE.MathUtils.smoothstep(z, -3, 10);
  return Math.sin(time * (1.5 + speed) - z * 0.42) * (0.1 + tail * tail * 1.2);
};
