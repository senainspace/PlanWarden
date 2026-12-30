// Builds the shapes of clouds: many round puffs that melt into one surface.
import * as THREE from "three";

export type Puff = [x: number, y: number, z: number, radius: number];

// Small puffs on the surface of the big ones, like on a real summer cloud
export function fluffy(puffs: Puff[], random: () => number, each = 11): Puff[] {
  const all = [...puffs];
  for (const [x, y, z, r] of puffs) {
    for (let i = 0; i < each; i++) {
      const up = 1 - ((i + random()) / each) * 1.55, angle = i * 2.4 + random();
      const out = Math.sqrt(1 - up * up), size = r * (0.26 + random() * 0.2);
      all.push([x + Math.cos(angle) * out * r * 0.86, y + up * r * 0.72, z + Math.sin(angle) * out * r * 0.86, size]);
    }
  }
  return all;
}

// The surface comes from a grid of distances ("surface nets"). aShade is dark in the folds and light on top.
export function cloudShape(puffs: Puff[], cell: number, melt = 0.35): THREE.BufferGeometry {
  const pad = 1, flat = 0.84;
  const low = [0, 1, 2].map((k) => Math.min(...puffs.map((p) => p[k] - p[3])) - pad);
  const size = [0, 1, 2].map((k) => Math.ceil((Math.max(...puffs.map((p) => p[k] + p[3])) + pad - low[k]) / cell) + 1);
  const [w, h] = size, row = w, layer = w * h;
  const field = new Float32Array(layer * size[2]).fill(pad);
  for (const [px, py, pz, r] of puffs) {
    const near = [px, py, pz].map((c, k) => [Math.max(0, Math.floor((c - r - pad - low[k]) / cell)), Math.min(size[k] - 1, Math.ceil((c + r + pad - low[k]) / cell))]);
    for (let k = near[2][0]; k <= near[2][1]; k++) for (let j = near[1][0]; j <= near[1][1]; j++) for (let i = near[0][0]; i <= near[0][1]; i++) {
      const d = Math.hypot(low[0] + i * cell - px, (low[1] + j * cell - py) / flat, low[2] + k * cell - pz) - r;
      const at = i + j * row + k * layer, old = field[at], m = Math.max(melt - Math.abs(old - d), 0) / melt;
      field[at] = Math.min(old, d) - m * m * melt * 0.25;
    }
  }
  const sample = (x: number, y: number, z: number) => {
    const g = [x, y, z].map((v, k) => THREE.MathUtils.clamp((v - low[k]) / cell, 0, size[k] - 1.001));
    const [i, j, k] = g.map(Math.floor), [u, v, t] = [g[0] - i, g[1] - j, g[2] - k], at = i + j * row + k * layer;
    const line = (a: number) => field[a] * (1 - u) + field[a + 1] * u;
    const side = (a: number) => line(a) * (1 - v) + line(a + row) * v;
    return side(at) * (1 - t) + side(at + layer) * t;
  };

  const position: number[] = [], index: number[] = [];
  const vertex = new Int32Array(field.length).fill(-1);
  const corners = [0, 1, row, row + 1, layer, layer + 1, layer + row, layer + row + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < size[2] - 1; k++) for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const at = i + j * row + k * layer;
    let n = 0, x = 0, y = 0, z = 0;
    for (const [a, b] of edges) {
      const fa = field[at + corners[a]], fb = field[at + corners[b]];
      if (fa < 0 === fb < 0) continue;
      const t = fa / (fa - fb);
      x += (a & 1) + ((b & 1) - (a & 1)) * t;
      y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      n++;
    }
    if (!n) continue;
    vertex[at] = position.length / 3;
    position.push(low[0] + (i + x / n) * cell, low[1] + (j + y / n) * cell, low[2] + (k + z / n) * cell);
    // Every edge of the grid that crosses the surface becomes one square.
    const inside = field[at] < 0;
    for (const [step, a, b] of [[1, row, layer], [row, layer, 1], [layer, 1, row]]) {
      if (inside === field[at + step] < 0) continue;
      const [p, q, r, s] = [vertex[at], vertex[at - a], vertex[at - a - b], vertex[at - b]];
      if (inside) index.push(p, q, r, p, r, s); else index.push(p, r, q, p, s, r);
    }
  }

  const normal = new Float32Array(position.length), shade = new Float32Array(position.length / 3), n = new THREE.Vector3();
  for (let i = 0; i < shade.length; i++) {
    const [x, y, z] = position.slice(i * 3, i * 3 + 3), e = cell;
    n.set(sample(x + e, y, z) - sample(x - e, y, z), sample(x, y + e, z) - sample(x, y - e, z), sample(x, y, z + e) - sample(x, y, z - e)).normalize();
    n.toArray(normal, i * 3);
    const free = sample(x + n.x * 0.5, y + n.y * 0.5, z + n.z * 0.5) / 0.5;
    shade[i] = THREE.MathUtils.clamp(free * 1.25 - 0.3, 0, 1);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  shape.setAttribute("aShade", new THREE.BufferAttribute(shade, 1));
  shape.setIndex(index);
  return shape;
}
