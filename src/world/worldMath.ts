export const WORLD_W = 240, WORLD_D = 240, WATER_LEVEL = 0.08;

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
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smoothstep(e0: number, e1: number, x: number): number { const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1); return t * t * (3 - 2 * t); }
export function valueNoise2(x: number, z: number, seed: number): number {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi, seed), hash2(xi + 1, zi, seed), u), lerp(hash2(xi, zi + 1, seed), hash2(xi + 1, zi + 1, seed), u), v);
}
export function fbm2(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) { sum += valueNoise2(x * freq, z * freq, seed + i * 1013) * amp; norm += amp; amp *= 0.5; freq *= 2.02; }
  return sum / norm;
}
export function ridged2(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) { const r = 1 - Math.abs(valueNoise2(x * freq, z * freq, seed + i * 2029) * 2 - 1); sum += r * r * amp; norm += amp; amp *= 0.5; freq *= 2.05; }
  return sum / norm;
}

export interface RiverSample { x: number; z: number; w: number; tx: number; tz: number; nx: number; nz: number; riverId: 'main' | 'trib'; }
export interface RiverSystem {
  main: RiverSample[]; trib: RiverSample[]; all: RiverSample[]; confluence: [number, number]; waterDistGrid: Float32Array;
  waterDist(x: number, z: number): number;
  nearestSample(x: number, z: number, riverId?: 'main' | 'trib'): { sample: RiverSample; dist: number; signedDist: number };
}

function sampleCatmullRom(pts: Array<[number, number, number]>, stepsPerSeg: number, riverId: 'main' | 'trib'): RiverSample[] {
  const out: RiverSample[] = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg, t2 = t * t, t3 = t2 * t;
      const cr = (v0: number, v1: number, v2: number, v3: number) => 0.5 * (2 * v1 + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3);
      out.push({ x: cr(p0[0], p1[0], p2[0], p3[0]), z: cr(p0[1], p1[1], p2[1], p3[1]), w: cr(p0[2], p1[2], p2[2], p3[2]), tx: 1, tz: 0, nx: 0, nz: 1, riverId });
    }
  }
  const last = pts[n - 1];
  out.push({ x: last[0], z: last[1], w: last[2], tx: 1, tz: 0, nx: 0, nz: 1, riverId });
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 2)], b = out[Math.min(out.length - 1, i + 2)], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    out[i].tx = dx / len; out[i].tz = dz / len; out[i].nx = -out[i].tz; out[i].nz = out[i].tx;
  }
  return out;
}

export function buildRiverSystem(seed: number, W = WORLD_W, D = WORLD_D): RiverSystem {
  const rng = mulberry32(seed ^ 0x51a9c3), j = (amp: number) => (rng() * 2 - 1) * amp, bend = (rng() * 2 - 1) * 14;
  const main = sampleCatmullRom([
    [-4, clamp(122 + bend * 0.7 + j(8), 104, 140), 3.1], [28, clamp(134 + bend * 0.5 + j(9), 116, 152), 3.2],
    [64, clamp(148 + j(11), 132, 164), 3.5], [102, clamp(150 - bend * 0.4 + j(11), 132, 166), 3.6],
    [142, clamp(154 - bend * 0.5 + j(11), 136, 170), 3.7], [180, clamp(166 + j(10), 146, 180), 3.6],
    [214, clamp(172 + j(9), 152, 186), 3.5], [244, clamp(168 + j(9), 148, 186), 3.4],
  ], 18, 'main');
  const conf = main[Math.min(main.length - 1, Math.max(10, Math.round(main.length * (0.27 + rng() * 0.14))))];
  const tribStartX = clamp(36 + j(10), 28, 52);
  const trib = sampleCatmullRom([
    [tribStartX, 30, 1.9], [clamp(tribStartX + 6 + j(6), 30, 56), 60 + j(5), 2.2],
    [clamp(lerp(tribStartX + 8, conf.x, 0.45) + j(6), 36, 66), 98 + j(6), 2.5], [conf.x - 6 + j(5), conf.z - 20, 2.7], [conf.x, conf.z, 2.9],
  ], 16, 'trib');
  const all = [...main, ...trib], waterDistGrid = new Float32Array(W * D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    let best = 1e9;
    for (let i = 0; i < all.length; i++) { const d = Math.hypot(x - all[i].x, z - all[i].z) - all[i].w; if (d < best) best = d; }
    waterDistGrid[z * W + x] = best;
  }
  return {
    main, trib, all, confluence: [conf.x, conf.z], waterDistGrid,
    waterDist: (x, z) => sampleHeightBilinear(waterDistGrid, W, D, x, z),
    nearestSample(x, z, riverId) {
      const list = riverId === 'main' ? main : riverId === 'trib' ? trib : all;
      let best = list[0], bestD = 1e9;
      for (let i = 0; i < list.length; i++) { const d = Math.hypot(x - list[i].x, z - list[i].z); if (d < bestD) { bestD = d; best = list[i]; } }
      return { sample: best, dist: bestD, signedDist: bestD - best.w };
    },
  };
}

export interface OccEntry { x: number; z: number; r: number; tag: string; }
export interface ClearBox { x: number; z: number; cosY: number; sinY: number; hx: number; hz: number; tag: string; }

export class OccupancyMap {
  private readonly cellSize = 8;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: OccEntry[][];
  private readonly clearBoxes: ClearBox[] = [];
  public readonly allEntries: OccEntry[] = [];
  constructor(w = WORLD_W, d = WORLD_D) {
    this.cols = Math.ceil(w / this.cellSize) + 1; this.rows = Math.ceil(d / this.cellSize) + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }
  public addCircle(x: number, z: number, r: number, tag: string): void {
    const entry: OccEntry = { x, z, r, tag };
    this.allEntries.push(entry);
    const x0 = Math.max(0, Math.floor((x - r) / this.cellSize)), x1 = Math.min(this.cols - 1, Math.floor((x + r) / this.cellSize));
    const z0 = Math.max(0, Math.floor((z - r) / this.cellSize)), z1 = Math.min(this.rows - 1, Math.floor((z + r) / this.cellSize));
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) this.cells[cz * this.cols + cx].push(entry);
  }
  public addClearBox(x: number, z: number, yaw: number, hx: number, hz: number, tag: string): void {
    this.clearBoxes.push({ x, z, cosY: Math.cos(yaw), sinY: Math.sin(yaw), hx, hz, tag });
  }
  public hitsClearBox(x: number, z: number, r: number, ignoreTagPrefix?: string): boolean {
    for (const b of this.clearBoxes) {
      if (ignoreTagPrefix && b.tag.startsWith(ignoreTagPrefix)) continue;
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx * b.cosY - dz * b.sinY) < b.hx + r && Math.abs(dx * b.sinY + dz * b.cosY) < b.hz + r) return true;
    }
    return false;
  }
  public overlaps(x: number, z: number, r: number, pad = 0.25, ignoreTags?: Set<string>): boolean {
    if (this.hitsClearBox(x, z, r)) return true;
    const rad = r + pad + 5, x0 = Math.max(0, Math.floor((x - rad) / this.cellSize)), x1 = Math.min(this.cols - 1, Math.floor((x + rad) / this.cellSize));
    const z0 = Math.max(0, Math.floor((z - rad) / this.cellSize)), z1 = Math.min(this.rows - 1, Math.floor((z + rad) / this.cellSize));
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) for (const e of this.cells[cz * this.cols + cx]) {
      if (ignoreTags?.has(e.tag)) continue;
      const minD = e.r + r + pad, dx = x - e.x, dz = z - e.z;
      if (dx * dx + dz * dz < minD * minD) return true;
    }
    return false;
  }
}

export function sampleHeightBilinear(grid: Float32Array, W: number, D: number, x: number, z: number): number {
  const cx = clamp(x, 0, W - 1.001), cz = clamp(z, 0, D - 1.001), x0 = Math.floor(cx), z0 = Math.floor(cz), fx = cx - x0, fz = cz - z0, r0 = z0 * W + x0, r1 = r0 + W;
  return (grid[r0] * (1 - fx) + grid[r0 + 1] * fx) * (1 - fz) + (grid[r1] * (1 - fx) + grid[r1 + 1] * fx) * fz;
}
export function terrainRoughness(height: Float32Array, W: number, D: number, cx: number, cz: number, rad: number): number {
  let minH = 1e9, maxH = -1e9;
  const step = Math.max(1, Math.floor(rad / 4));
  for (let dz = -rad; dz <= rad; dz += step) for (let dx = -rad; dx <= rad; dx += step) {
    if (dx * dx + dz * dz > rad * rad) continue;
    const h = sampleHeightBilinear(height, W, D, cx + dx, cz + dz);
    if (h < minH) minH = h; if (h > maxH) maxH = h;
  }
  return maxH - minH;
}
export function flattenDisc(height: Float32Array, W: number, D: number, cx: number, cz: number, targetH: number, flatR: number, blendR: number, rivers?: RiverSystem, lockMask?: Uint8Array, strength = 1): void {
  const outer = flatR + blendR;
  for (let z = Math.max(1, Math.floor(cz - outer)); z <= Math.min(D - 2, Math.ceil(cz + outer)); z++) {
    const row = z * W;
    for (let x = Math.max(1, Math.floor(cx - outer)); x <= Math.min(W - 2, Math.ceil(cx + outer)); x++) {
      const idx = row + x;
      if (lockMask?.[idx] || (rivers && rivers.waterDistGrid[idx] < 1.2)) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (d >= outer) continue;
      const t = (d <= flatR ? 1 : 1 - smoothstep(flatR, outer, d)) * strength;
      height[idx] = lerp(height[idx], targetH, t * (rivers ? smoothstep(1.2, 4.2, rivers.waterDistGrid[idx]) : 1));
    }
  }
}
export function flattenRect(height: Float32Array, W: number, D: number, cx: number, cz: number, hx: number, hz: number, targetH: number, blendR: number, rivers?: RiverSystem, lockMask?: Uint8Array): void {
  for (let z = Math.max(1, Math.floor(cz - hz - blendR)); z <= Math.min(D - 2, Math.ceil(cz + hz + blendR)); z++) {
    const row = z * W;
    for (let x = Math.max(1, Math.floor(cx - hx - blendR)); x <= Math.min(W - 2, Math.ceil(cx + hx + blendR)); x++) {
      const idx = row + x;
      if (lockMask?.[idx] || (rivers && rivers.waterDistGrid[idx] < 1.2)) continue;
      const d = Math.hypot(Math.max(0, Math.abs(x - cx) - hx), Math.max(0, Math.abs(z - cz) - hz));
      if (d >= blendR) continue;
      const t = d <= 0 ? 1 : 1 - smoothstep(0, blendR, d);
      height[idx] = lerp(height[idx], targetH, t * (rivers ? smoothstep(1.2, 4.0, rivers.waterDistGrid[idx]) : 1));
    }
  }
}
export function gradeOrientedPad(
  height: Float32Array, lockMask: Uint8Array, W: number, D: number, cx: number, cz: number, yaw: number,
  lx0: number, lx1: number, lz0: number, lz1: number, padY: number, coreR: number, apronR: number, rivers?: RiverSystem
): void {
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw), rad = Math.ceil(Math.hypot(Math.max(-lx0, lx1), Math.max(-lz0, lz1)) + apronR + 1);
  for (let gz = Math.max(1, Math.floor(cz - rad)); gz <= Math.min(D - 2, Math.ceil(cz + rad)); gz++) {
    const row = gz * W, dz = gz - cz;
    for (let gx = Math.max(1, Math.floor(cx - rad)); gx <= Math.min(W - 2, Math.ceil(cx + rad)); gx++) {
      const idx = row + gx;
      if (rivers && rivers.waterDistGrid[idx] < 0.85) continue;
      const dx = gx - cx, lx = dx * cosY - dz * sinY, lz = dx * sinY + dz * cosY;
      const d = Math.hypot(lx < lx0 ? lx0 - lx : lx > lx1 ? lx - lx1 : 0, lz < lz0 ? lz0 - lz : lz > lz1 ? lz - lz1 : 0);
      if (d >= apronR) continue;
      if (d <= coreR) { if (lockMask[idx] !== 2) { height[idx] = padY; lockMask[idx] = 1; } }
      else if (!lockMask[idx]) height[idx] = lerp(height[idx], padY, (1 - smoothstep(coreR, apronR, d)) * (rivers ? smoothstep(0.85, 4.2, rivers.waterDistGrid[idx]) : 1));
    }
  }
}
export function computeDistanceField(mask: Uint8Array, W: number, D: number): Float32Array {
  const dist = new Float32Array(W * D);
  for (let i = 0; i < W * D; i++) dist[i] = mask[i] ? 0 : 1e5;
  for (let z = 0; z < D; z++) {
    const row = z * W;
    for (let x = 0; x < W; x++) {
      let d = dist[row + x];
      if (!d) continue;
      if (x > 0) d = Math.min(d, dist[row + x - 1] + 1);
      if (z > 0) { d = Math.min(d, dist[row - W + x] + 1); if (x > 0) d = Math.min(d, dist[row - W + x - 1] + 1.4142); if (x < W - 1) d = Math.min(d, dist[row - W + x + 1] + 1.4142); }
      dist[row + x] = d;
    }
  }
  for (let z = D - 1; z >= 0; z--) {
    const row = z * W;
    for (let x = W - 1; x >= 0; x--) {
      let d = dist[row + x];
      if (!d) continue;
      if (x < W - 1) d = Math.min(d, dist[row + x + 1] + 1);
      if (z < D - 1) { d = Math.min(d, dist[row + W + x] + 1); if (x < W - 1) d = Math.min(d, dist[row + W + x + 1] + 1.4142); if (x > 0) d = Math.min(d, dist[row + W + x - 1] + 1.4142); }
      dist[row + x] = d;
    }
  }
  return dist;
}

export interface PlannedBridge { x: number; z: number; yaw: number; scale: number; bankY: number; halfLen: number; halfW: number; endA: [number, number]; endB: [number, number]; riverId: 'main' | 'trib'; }

export function routeRoadAStar(
  W: number, D: number, height: Float32Array, rivers: RiverSystem,
  roadNoGo: Uint8Array, existingRoad: Uint8Array, existingBridges: PlannedBridge[], sx: number, sz: number, gx: number, gz: number
): Array<[number, number]> {
  const startX = clamp(Math.round(sx), 3, W - 4), startZ = clamp(Math.round(sz), 3, D - 4), goalX = clamp(Math.round(gx), 3, W - 4), goalZ = clamp(Math.round(gz), 3, D - 4);
  const N = W * D, gScore = new Float32Array(N).fill(1e9), prev = new Int32Array(N).fill(-1), closed = new Uint8Array(N), bridgeBonus = new Uint8Array(N);
  for (const br of existingBridges) {
    const rad = Math.ceil(br.halfLen + 4), cosY = Math.cos(br.yaw), sinY = Math.sin(br.yaw);
    for (let z = Math.max(2, Math.floor(br.z - rad)); z <= Math.min(D - 3, Math.ceil(br.z + rad)); z++) for (let x = Math.max(2, Math.floor(br.x - rad)); x <= Math.min(W - 3, Math.ceil(br.x + rad)); x++) {
      const dx = x - br.x, dz = z - br.z;
      if (Math.abs(dx * cosY - dz * sinY) <= br.halfLen + 2.5 && Math.abs(dx * sinY + dz * cosY) <= 2.0) bridgeBonus[z * W + x] = 1;
    }
  }
  const startIdx = startZ * W + startX, goalIdx = goalZ * W + goalX;
  gScore[startIdx] = 0;
  const heapIdx = [startIdx], heapF = [Math.hypot(goalX - startX, goalZ - startZ)];
  const push = (idx: number, f: number) => {
    let p = heapIdx.length; heapIdx.push(idx); heapF.push(f);
    while (p > 0) { const par = (p - 1) >> 1; if (heapF[par] <= f) break; heapIdx[p] = heapIdx[par]; heapF[p] = heapF[par]; p = par; }
    heapIdx[p] = idx; heapF[p] = f;
  };
  const pop = (): number => {
    const top = heapIdx[0], lastI = heapIdx.pop()!, lastF = heapF.pop()!, n = heapIdx.length;
    if (n > 0) {
      let p = 0;
      while (true) {
        const l = p * 2 + 1, r = l + 1; let s = p;
        if (l < n && heapF[l] < lastF) s = l;
        if (r < n && heapF[r] < (s === p ? lastF : heapF[s])) s = r;
        if (s === p) break;
        heapIdx[p] = heapIdx[s]; heapF[p] = heapF[s]; p = s;
      }
      heapIdx[p] = lastI; heapF[p] = lastF;
    }
    return top;
  };
  const DIRS: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414]];
  let found = false, steps = 0;
  while (heapIdx.length > 0 && steps++ < 90000) {
    const cur = pop();
    if (cur === goalIdx) { found = true; break; }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % W, cz = (cur - cx) / W, ch = height[cur], curG = gScore[cur];
    for (let d = 0; d < 8; d++) {
      const nx = cx + DIRS[d][0], nz = cz + DIRS[d][1];
      if (nx < 3 || nz < 3 || nx >= W - 3 || nz >= D - 3) continue;
      const nIdx = nz * W + nx;
      if (closed[nIdx]) continue;
      if (roadNoGo[nIdx] && nIdx !== goalIdx && Math.hypot(nx - startX, nz - startZ) > 3 && Math.hypot(nx - goalX, nz - goalZ) > 3) continue;
      const nh = height[nIdx], slope = Math.abs(nh - ch), wd = rivers.waterDistGrid[nIdx];
      let cost = DIRS[d][2] + slope * slope * 14.0 + (slope > 0.85 ? 25.0 : 0) + (nh > 16.5 ? 25.0 : 0);
      if (bridgeBonus[nIdx]) cost *= 0.45;
      else if (existingRoad[nIdx]) cost *= 0.62;
      else if (wd < 0.0) cost += (Math.hypot(nx - rivers.confluence[0], nz - rivers.confluence[1]) < 19 || existingBridges.some((b) => Math.hypot(nx - b.x, nz - b.z) < 22)) ? 260.0 : 19.0;
      else if (wd < 4.5) cost += (4.5 - wd) * 4.8;
      const ng = curG + cost;
      if (ng < gScore[nIdx]) { gScore[nIdx] = ng; prev[nIdx] = cur; push(nIdx, ng + Math.hypot(goalX - nx, goalZ - nz)); }
    }
  }
  if (!found) return [[startX, startZ], [goalX, goalZ]];
  const raw: Array<[number, number]> = [];
  for (let p = goalIdx; p !== -1; p = prev[p]) raw.push([p % W, (p - (p % W)) / W]);
  return raw.reverse();
}
export function smoothRoadPolyline(pts: Array<[number, number]>, lockedIndices: Set<number>, passes = 4): Array<[number, number]> {
  let cur = pts.map(([x, z]) => [x, z] as [number, number]);
  for (let pass = 0; pass < passes; pass++) {
    const next = cur.map(([x, z]) => [x, z] as [number, number]);
    for (let i = 1; i < cur.length - 1; i++) {
      if (lockedIndices.has(i)) continue;
      next[i][0] = cur[i - 1][0] * 0.25 + cur[i][0] * 0.5 + cur[i + 1][0] * 0.25;
      next[i][1] = cur[i - 1][1] * 0.25 + cur[i][1] * 0.5 + cur[i + 1][1] * 0.25;
    }
    cur = next;
  }
  return cur;
}
export function localToWorld(ox: number, oz: number, yaw: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [ox + lx * c + lz * s, oz - lx * s + lz * c];
}
