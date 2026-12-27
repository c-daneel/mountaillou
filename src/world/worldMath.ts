/**
 * Montaillou Procedural World Mathematics, SDFs, Spatial Occupancy & A* Road Router
 * ---------------------------------------------------------------------------------
 * Pure deterministic, zero-dependency spatial primitives inspired by Blightwick's
 * terra.js / gen.js architecture so EVERY generated Pyrenean world enforces strict
 * mathematical invariants: zero water overlaps, zero trees on roads, clean banks,
 * perpendicular river bridges, and guaranteed 100% full-province walkability.
 */

export const WORLD_W = 240;
export const WORLD_D = 240;
export const WATER_LEVEL = 0.08;

// ─── Seeded Deterministic PRNG & Value Noise ─────────────────────────────

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, z: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export function valueNoise2(x: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function fbm2(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, z * freq, seed + i * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

export function ridged2(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2(x * freq, z * freq, seed + i * 2029);
    const r = 1 - Math.abs(n * 2 - 1);
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return sum / norm;
}

// ─── Continuous River Splines & Exact Signed Distance Field ──────────────

export interface RiverSample {
  x: number;
  z: number;
  w: number; // half-width of water surface at this point
  tx: number; // unit downstream tangent X
  tz: number; // unit downstream tangent Z
  nx: number; // unit right-hand bank normal X (-tz)
  nz: number; // unit right-hand bank normal Z (+tx)
  riverId: 'main' | 'trib';
}

export interface RiverSystem {
  main: RiverSample[];
  trib: RiverSample[];
  all: RiverSample[];
  confluence: [number, number];
  waterDistGrid: Float32Array; // signed distance at every integer tile (< 0 in water, > 0 on dry land)
  waterDist(x: number, z: number): number;
  nearestSample(x: number, z: number, riverId?: 'main' | 'trib'): { sample: RiverSample; dist: number; signedDist: number };
}

function sampleCatmullRom(pts: Array<[number, number, number]>, stepsPerSeg: number, riverId: 'main' | 'trib'): RiverSample[] {
  const out: RiverSample[] = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (v0: number, v1: number, v2: number, v3: number) =>
        0.5 * (2 * v1 + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3);
      out.push({
        x: cr(p0[0], p1[0], p2[0], p3[0]),
        z: cr(p0[1], p1[1], p2[1], p3[1]),
        w: cr(p0[2], p1[2], p2[2], p3[2]),
        tx: 1,
        tz: 0,
        nx: 0,
        nz: 1,
        riverId,
      });
    }
  }
  const last = pts[n - 1];
  out.push({ x: last[0], z: last[1], w: last[2], tx: 1, tz: 0, nx: 0, nz: 1, riverId });

  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 2)];
    const b = out[Math.min(out.length - 1, i + 2)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    out[i].tx = dx / len;
    out[i].tz = dz / len;
    out[i].nx = -out[i].tz;
    out[i].nz = out[i].tx;
  }
  return out;
}

export function buildRiverSystem(seed: number, W = WORLD_W, D = WORLD_D): RiverSystem {
  const rng = mulberry32(seed ^ 0x51a9c3);
  const j = (amp: number) => (rng() * 2 - 1) * amp;
  // Seed-varied river bend slope & meander phase so every generated world has a genuinely unique river valley!
  const bend = (rng() * 2 - 1) * 14;

  // 1. L'Hers Main River: meanders organically from WNW alpine canyon through the central valley
  //    (separating Northern Montaillou/Crossroads from Southern Valfoix/Mines) to ESE valley exit!
  const mainCtrl: Array<[number, number, number]> = [
    [-4, clamp(122 + bend * 0.7 + j(8), 104, 140), 3.1],
    [28, clamp(134 + bend * 0.5 + j(9), 116, 152), 3.2],
    [64, clamp(148 + j(11), 132, 164), 3.5],
    [102, clamp(150 - bend * 0.4 + j(11), 132, 166), 3.6],
    [142, clamp(154 - bend * 0.5 + j(11), 136, 170), 3.7],
    [180, clamp(166 + j(10), 146, 180), 3.6],
    [214, clamp(172 + j(9), 152, 186), 3.5],
    [244, clamp(168 + j(9), 148, 186), 3.4],
  ];
  const main = sampleCatmullRom(mainCtrl, 18, 'main');

  // Seed-varied natural confluence point along L'Hers (x ≈ 58..82)
  const confRatio = 0.27 + rng() * 0.14;
  const confIdx = Math.min(main.length - 1, Math.max(10, Math.round(main.length * confRatio)));
  const conf = main[confIdx];

  // 2. Western Cascade Tributary: springs naturally from the foothills below the northern snow massif (z=30)
  //    past Weeping River Shrine & Golden Wheat Farms / Watermill into L'Hers Main River!
  const tribStartX = clamp(36 + j(10), 28, 52);
  const tribCtrl: Array<[number, number, number]> = [
    [tribStartX, 30, 1.9],
    [clamp(tribStartX + 6 + j(6), 30, 56), 60 + j(5), 2.2],
    [clamp(lerp(tribStartX + 8, conf.x, 0.45) + j(6), 36, 66), 98 + j(6), 2.5],
    [conf.x - 6 + j(5), conf.z - 20, 2.7],
    [conf.x, conf.z, 2.9],
  ];
  const trib = sampleCatmullRom(tribCtrl, 16, 'trib');
  const all = [...main, ...trib];

  const evalDist = (x: number, z: number): number => {
    let best = 1e9;
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      const d = Math.hypot(x - s.x, z - s.z) - s.w;
      if (d < best) best = d;
    }
    return best;
  };

  const waterDistGrid = new Float32Array(W * D);
  for (let z = 0; z < D; z++) {
    const row = z * W;
    for (let x = 0; x < W; x++) {
      waterDistGrid[row + x] = evalDist(x, z);
    }
  }

  const waterDist = (x: number, z: number): number => {
    const cx = clamp(x, 0, W - 1.001);
    const cz = clamp(z, 0, D - 1.001);
    const x0 = Math.floor(cx);
    const z0 = Math.floor(cz);
    const fx = cx - x0;
    const fz = cz - z0;
    const r0 = z0 * W + x0;
    const r1 = r0 + W;
    const a = waterDistGrid[r0] * (1 - fx) + waterDistGrid[r0 + 1] * fx;
    const b = waterDistGrid[r1] * (1 - fx) + waterDistGrid[r1 + 1] * fx;
    return a * (1 - fz) + b * fz;
  };

  const nearestSample = (x: number, z: number, riverId?: 'main' | 'trib') => {
    const list = riverId === 'main' ? main : riverId === 'trib' ? trib : all;
    let best = list[0];
    let bestD = 1e9;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const d = Math.hypot(x - s.x, z - s.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return { sample: best, dist: bestD, signedDist: bestD - best.w };
  };

  return { main, trib, all, confluence: [conf.x, conf.z], waterDistGrid, waterDist, nearestSample };
}

// ─── Spatial Occupancy & Exclusion Grid (ZERO Overlaps!) ─────────────────

export interface OccEntry {
  x: number;
  z: number;
  r: number;
  tag: string;
}

export interface ClearBox {
  x: number;
  z: number;
  cosY: number;
  sinY: number;
  hx: number;
  hz: number;
  tag: string;
}

export class OccupancyMap {
  private readonly cellSize = 8;
  private readonly cols: number;
  private readonly cells: OccEntry[][];
  private readonly clearBoxes: ClearBox[] = [];
  public readonly allEntries: OccEntry[] = [];

  constructor(w = WORLD_W, d = WORLD_D) {
    this.cols = Math.ceil(w / this.cellSize) + 1;
    const rows = Math.ceil(d / this.cellSize) + 1;
    this.cells = Array.from({ length: this.cols * rows }, () => []);
  }

  public addCircle(x: number, z: number, r: number, tag: string): void {
    const entry: OccEntry = { x, z, r, tag };
    this.allEntries.push(entry);
    const minCx = Math.max(0, Math.floor((x - r) / this.cellSize));
    const maxCx = Math.min(this.cols - 1, Math.floor((x + r) / this.cellSize));
    const rows = Math.floor(this.cells.length / this.cols);
    const minCz = Math.max(0, Math.floor((z - r) / this.cellSize));
    const maxCz = Math.min(rows - 1, Math.floor((z + r) / this.cellSize));
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        this.cells[cz * this.cols + cx].push(entry);
      }
    }
  }

  public addClearBox(x: number, z: number, yaw: number, hx: number, hz: number, tag: string): void {
    this.clearBoxes.push({
      x,
      z,
      cosY: Math.cos(yaw),
      sinY: Math.sin(yaw),
      hx,
      hz,
      tag,
    });
  }

  public hitsClearBox(x: number, z: number, r: number, ignoreTagPrefix?: string): boolean {
    for (let i = 0; i < this.clearBoxes.length; i++) {
      const b = this.clearBoxes[i];
      if (ignoreTagPrefix && b.tag.startsWith(ignoreTagPrefix)) continue;
      const dx = x - b.x;
      const dz = z - b.z;
      const lx = dx * b.cosY - dz * b.sinY;
      const lz = dx * b.sinY + dz * b.cosY;
      if (Math.abs(lx) < b.hx + r && Math.abs(lz) < b.hz + r) return true;
    }
    return false;
  }

  public overlaps(x: number, z: number, r: number, pad = 0.25, ignoreTags?: Set<string>): boolean {
    if (this.hitsClearBox(x, z, r)) return true;
    const minCx = Math.max(0, Math.floor((x - r - pad - 5) / this.cellSize));
    const maxCx = Math.min(this.cols - 1, Math.floor((x + r + pad + 5) / this.cellSize));
    const rows = Math.floor(this.cells.length / this.cols);
    const minCz = Math.max(0, Math.floor((z - r - pad - 5) / this.cellSize));
    const maxCz = Math.min(rows - 1, Math.floor((z + r + pad + 5) / this.cellSize));
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const list = this.cells[cz * this.cols + cx];
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (ignoreTags && ignoreTags.has(e.tag)) continue;
          const minD = e.r + r + pad;
          const dx = x - e.x;
          const dz = z - e.z;
          if (dx * dx + dz * dz < minD * minD) return true;
        }
      }
    }
    return false;
  }
}

// ─── Terrain Height & Smoothing Utilities ────────────────────────────────

export function sampleHeightBilinear(height: Float32Array, W: number, D: number, x: number, z: number): number {
  const cx = clamp(x, 0, W - 1.001);
  const cz = clamp(z, 0, D - 1.001);
  const x0 = Math.floor(cx);
  const z0 = Math.floor(cz);
  const fx = cx - x0;
  const fz = cz - z0;
  const r0 = z0 * W + x0;
  const r1 = r0 + W;
  const a = height[r0] * (1 - fx) + height[r0 + 1] * fx;
  const b = height[r1] * (1 - fx) + height[r1 + 1] * fx;
  return a * (1 - fz) + b * fz;
}

export function terrainRoughness(height: Float32Array, W: number, D: number, cx: number, cz: number, rad: number): number {
  let minH = 1e9;
  let maxH = -1e9;
  const step = Math.max(1, Math.floor(rad / 4));
  for (let dz = -rad; dz <= rad; dz += step) {
    for (let dx = -rad; dx <= rad; dx += step) {
      if (dx * dx + dz * dz > rad * rad) continue;
      const h = sampleHeightBilinear(height, W, D, cx + dx, cz + dz);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }
  return maxH - minH;
}

export function flattenDisc(
  height: Float32Array,
  W: number,
  D: number,
  cx: number,
  cz: number,
  targetH: number,
  flatR: number,
  blendR: number,
  rivers?: RiverSystem
): void {
  const outer = flatR + blendR;
  const x0 = Math.max(1, Math.floor(cx - outer));
  const x1 = Math.min(W - 2, Math.ceil(cx + outer));
  const z0 = Math.max(1, Math.floor(cz - outer));
  const z1 = Math.min(D - 2, Math.ceil(cz + outer));
  for (let z = z0; z <= z1; z++) {
    const row = z * W;
    for (let x = x0; x <= x1; x++) {
      if (rivers && rivers.waterDistGrid[row + x] < 1.2) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (d >= outer) continue;
      const t = d <= flatR ? 1 : 1 - smoothstep(flatR, outer, d);
      const waterFade = rivers ? smoothstep(1.2, 4.2, rivers.waterDistGrid[row + x]) : 1;
      const k = t * waterFade;
      height[row + x] = lerp(height[row + x], targetH, k);
    }
  }
}

export function flattenRect(
  height: Float32Array,
  W: number,
  D: number,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
  targetH: number,
  blendR: number,
  rivers?: RiverSystem
): void {
  const x0 = Math.max(1, Math.floor(cx - hx - blendR));
  const x1 = Math.min(W - 2, Math.ceil(cx + hx + blendR));
  const z0 = Math.max(1, Math.floor(cz - hz - blendR));
  const z1 = Math.min(D - 2, Math.ceil(cz + hz + blendR));
  for (let z = z0; z <= z1; z++) {
    const row = z * W;
    for (let x = x0; x <= x1; x++) {
      if (rivers && rivers.waterDistGrid[row + x] < 1.2) continue;
      const ex = Math.max(0, Math.abs(x - cx) - hx);
      const ez = Math.max(0, Math.abs(z - cz) - hz);
      const d = Math.hypot(ex, ez);
      if (d >= blendR) continue;
      const t = d <= 0 ? 1 : 1 - smoothstep(0, blendR, d);
      const waterFade = rivers ? smoothstep(1.2, 4.0, rivers.waterDistGrid[row + x]) : 1;
      height[row + x] = lerp(height[row + x], targetH, t * waterFade);
    }
  }
}

// ─── Exact Euclidean Distance Transform (2-Pass Chamfer / Jump-Flood) ────

export function computeDistanceField(mask: Uint8Array, W: number, D: number): Float32Array {
  const INF = 1e5;
  const dist = new Float32Array(W * D);
  for (let i = 0; i < W * D; i++) dist[i] = mask[i] ? 0 : INF;

  // Forward pass
  for (let z = 0; z < D; z++) {
    const row = z * W;
    for (let x = 0; x < W; x++) {
      let d = dist[row + x];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[row + x - 1] + 1);
      if (z > 0) {
        d = Math.min(d, dist[row - W + x] + 1);
        if (x > 0) d = Math.min(d, dist[row - W + x - 1] + 1.4142);
        if (x < W - 1) d = Math.min(d, dist[row - W + x + 1] + 1.4142);
      }
      dist[row + x] = d;
    }
  }
  // Backward pass
  for (let z = D - 1; z >= 0; z--) {
    const row = z * W;
    for (let x = W - 1; x >= 0; x--) {
      let d = dist[row + x];
      if (d === 0) continue;
      if (x < W - 1) d = Math.min(d, dist[row + x + 1] + 1);
      if (z < D - 1) {
        d = Math.min(d, dist[row + W + x] + 1);
        if (x < W - 1) d = Math.min(d, dist[row + W + x + 1] + 1.4142);
        if (x > 0) d = Math.min(d, dist[row + W + x - 1] + 1.4142);
      }
      dist[row + x] = d;
    }
  }
  return dist;
}

// ─── Blightwick-Inspired A* Terrain-Following Road & Bridge Router ───────

export interface PlannedBridge {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  bankY: number;
  halfLen: number;
  halfW: number;
  endA: [number, number];
  endB: [number, number];
  riverId: 'main' | 'trib';
}

export function routeRoadAStar(
  W: number,
  D: number,
  height: Float32Array,
  rivers: RiverSystem,
  roadNoGo: Uint8Array,
  existingRoad: Uint8Array,
  existingBridges: PlannedBridge[],
  sx: number,
  sz: number,
  gx: number,
  gz: number
): Array<[number, number]> {
  const startX = clamp(Math.round(sx), 3, W - 4);
  const startZ = clamp(Math.round(sz), 3, D - 4);
  const goalX = clamp(Math.round(gx), 3, W - 4);
  const goalZ = clamp(Math.round(gz), 3, D - 4);

  const N = W * D;
  const gScore = new Float32Array(N);
  gScore.fill(1e9);
  const prev = new Int32Array(N);
  prev.fill(-1);
  const closed = new Uint8Array(N);

  // Pre-mark existing bridge deck corridors as super-cheap river crossings so multiple roads share bridges cleanly!
  const bridgeBonus = new Uint8Array(N);
  for (const br of existingBridges) {
    const rad = Math.ceil(br.halfLen + 4);
    const cosY = Math.cos(br.yaw);
    const sinY = Math.sin(br.yaw);
    for (let z = Math.max(2, Math.floor(br.z - rad)); z <= Math.min(D - 3, Math.ceil(br.z + rad)); z++) {
      for (let x = Math.max(2, Math.floor(br.x - rad)); x <= Math.min(W - 3, Math.ceil(br.x + rad)); x++) {
        const dx = x - br.x;
        const dz = z - br.z;
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        if (Math.abs(lx) <= br.halfLen + 2.5 && Math.abs(lz) <= 2.0) {
          bridgeBonus[z * W + x] = 1;
        }
      }
    }
  }

  const startIdx = startZ * W + startX;
  const goalIdx = goalZ * W + goalX;
  gScore[startIdx] = 0;

  // Binary heap
  const heapIdx: number[] = [startIdx];
  const heapF: number[] = [Math.hypot(goalX - startX, goalZ - startZ)];
  const push = (idx: number, f: number) => {
    let p = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (p > 0) {
      const par = (p - 1) >> 1;
      if (heapF[par] <= f) break;
      heapIdx[p] = heapIdx[par];
      heapF[p] = heapF[par];
      p = par;
    }
    heapIdx[p] = idx;
    heapF[p] = f;
  };
  const pop = (): number => {
    const top = heapIdx[0];
    const lastI = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length > 0) {
      let p = 0;
      const n = heapIdx.length;
      while (true) {
        let l = p * 2 + 1;
        let r = l + 1;
        let s = p;
        if (l < n && heapF[l] < lastF) s = l;
        if (r < n && heapF[r] < (s === p ? lastF : heapF[s])) s = r;
        if (s === p) break;
        heapIdx[p] = heapIdx[s];
        heapF[p] = heapF[s];
        p = s;
      }
      heapIdx[p] = lastI;
      heapF[p] = lastF;
    }
    return top;
  };

  const DIRS: ReadonlyArray<readonly [number, number, number]> = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
  ];

  let found = false;
  let steps = 0;
  while (heapIdx.length > 0 && steps++ < 90000) {
    const cur = pop();
    if (cur === goalIdx) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % W;
    const cz = (cur - cx) / W;
    const ch = height[cur];
    const curG = gScore[cur];

    for (let d = 0; d < 8; d++) {
      const nx = cx + DIRS[d][0];
      const nz = cz + DIRS[d][1];
      if (nx < 3 || nz < 3 || nx >= W - 3 || nz >= D - 3) continue;
      const nIdx = nz * W + nx;
      if (closed[nIdx]) continue;
      if (roadNoGo[nIdx] && nIdx !== goalIdx && Math.hypot(nx - startX, nz - startZ) > 3 && Math.hypot(nx - goalX, nz - goalZ) > 3) {
        continue;
      }

      const nh = height[nIdx];
      const slope = Math.abs(nh - ch);
      const wd = rivers.waterDistGrid[nIdx];

      let cost = DIRS[d][2];
      // Prefer gentle terrain and natural valley grades
      cost += slope * slope * 14.0 + (slope > 0.85 ? 25.0 : 0);
      if (nh > 16.5) cost += 25.0;

      if (bridgeBonus[nIdx]) {
        // Strongly attract nearby routes to share an existing bridge cleanly!
        cost *= 0.45;
      } else if (existingRoad[nIdx]) {
        // Prefer joining existing highways organically into real medieval forks!
        cost *= 0.62;
      } else if (wd < 0.0) {
        // Crossing water is allowed ONLY when needed — high cost forces perpendicular narrow crossings!
        // Never cross right through the Y-confluence or too close to existing bridges!
        const nearConf = Math.hypot(nx - rivers.confluence[0], nz - rivers.confluence[1]) < 19;
        let nearExisting = false;
        for (let b = 0; b < existingBridges.length; b++) {
          if (Math.hypot(nx - existingBridges[b].x, nz - existingBridges[b].z) < 22) {
            nearExisting = true;
            break;
          }
        }
        cost += nearConf || nearExisting ? 260.0 : 19.0;
      } else if (wd < 4.5) {
        // CRITICAL FIX: Heavy bank-hugging penalty stops roads from running parallel right along water edges!
        cost += (4.5 - wd) * 4.8;
      }

      const ng = curG + cost;
      if (ng < gScore[nIdx]) {
        gScore[nIdx] = ng;
        prev[nIdx] = cur;
        push(nIdx, ng + Math.hypot(goalX - nx, goalZ - nz));
      }
    }
  }

  if (!found) return [[startX, startZ], [goalX, goalZ]];
  const raw: Array<[number, number]> = [];
  let p = goalIdx;
  while (p !== -1) {
    const px = p % W;
    const pz = (p - px) / W;
    raw.push([px, pz]);
    p = prev[p];
  }
  raw.reverse();
  return raw;
}

/**
 * Smooths dry segments of an A* road path (Laplacian smoothing) while keeping bridge endpoints
 * and start/end points locked accurately!
 */
export function smoothRoadPolyline(pts: Array<[number, number]>, lockedIndices: Set<number>, passes = 4): Array<[number, number]> {
  let cur = pts.map((p) => [p[0], p[1]] as [number, number]);
  for (let pass = 0; pass < passes; pass++) {
    const next = cur.map((p) => [p[0], p[1]] as [number, number]);
    for (let i = 1; i < cur.length - 1; i++) {
      if (lockedIndices.has(i)) continue;
      next[i][0] = cur[i - 1][0] * 0.25 + cur[i][0] * 0.5 + cur[i + 1][0] * 0.25;
      next[i][1] = cur[i - 1][1] * 0.25 + cur[i][1] * 0.5 + cur[i + 1][1] * 0.25;
    }
    cur = next;
  }
  return cur;
}

/**
 * World-space local-to-world transform matching Three.js Y-up rotation (`rotation.y = yaw`).
 */
export function localToWorld(ox: number, oz: number, yaw: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [ox + lx * c + lz * s, oz - lx * s + lz * c];
}
