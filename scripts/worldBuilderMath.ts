import {
  buildRiverSystem, CANONICAL_WORLD_SEED, clamp, DEFAULT_WORLD_SEED, ensureZoneTerrainUnpacked, fbm2, hash2, lerp, mulberry32,
  ridged2, type RiverSample, type RiverSystem, sampleHeightBilinear, smoothstep, valueNoise2, WATER_LEVEL, type WaterfallDrop, WORLD_D, WORLD_W,
} from '../src/world/worldMath';

export {
  buildRiverSystem, CANONICAL_WORLD_SEED, clamp, DEFAULT_WORLD_SEED, ensureZoneTerrainUnpacked, fbm2, hash2, lerp, mulberry32,
  ridged2, type RiverSample, type RiverSystem, sampleHeightBilinear, smoothstep, valueNoise2, WATER_LEVEL, type WaterfallDrop, WORLD_D, WORLD_W,
};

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

export interface PlannedBridge { x: number; z: number; yaw: number; scale: number; bankY: number; halfLen: number; halfW: number; endA: [number, number]; endB: [number, number]; riverId: 'main' | 'trib' | 'canal'; }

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
  const maxSteps = Math.max(90000, Math.min(540000, Math.round(W * D * 0.58))), hWeight = W > 400 ? 1.08 : 1.0;
  while (heapIdx.length > 0 && steps++ < maxSteps) {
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
      if (roadNoGo[nIdx] === 2) continue;
      if (roadNoGo[nIdx] === 1 && nIdx !== goalIdx && Math.hypot(nx - startX, nz - startZ) > 2.5 && Math.hypot(nx - goalX, nz - goalZ) > 2.5) continue;
      const nh = height[nIdx], slope = Math.abs(nh - ch), wd = rivers.waterDistGrid[nIdx];
      const meander = fbm2(nx / 24, nz / 24, 977, 3) * 1.45;
      let cost = DIRS[d][2] + meander + slope * 12.0 + slope * slope * 38.0 + (slope > 0.65 ? 95.0 + slope * slope * 85.0 : 0) + (nh > 56.0 ? 36.0 : 0);
      if (bridgeBonus[nIdx]) cost *= 0.42;
      else if (existingRoad[nIdx]) cost *= 0.58;
      else if (wd < 0.0) cost += (Math.hypot(nx - rivers.confluence[0], nz - rivers.confluence[1]) < 19 || existingBridges.some((b) => Math.hypot(nx - b.x, nz - b.z) < 22)) ? 280.0 : 22.0;
      else if (wd < 4.5) cost += (4.5 - wd) * 5.2;
      const ng = curG + cost;
      if (ng < gScore[nIdx]) { gScore[nIdx] = ng; prev[nIdx] = cur; push(nIdx, ng + Math.hypot(goalX - nx, goalZ - nz) * hWeight); }
    }
  }
  if (!found) {
    const fb: Array<[number, number]> = [], nSteps = Math.max(2, Math.ceil(Math.hypot(goalX - startX, goalZ - startZ)));
    for (let s = 0; s <= nSteps; s++) fb.push([Math.round(lerp(startX, goalX, s / nSteps)), Math.round(lerp(startZ, goalZ, s / nSteps))]);
    return fb;
  }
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
function bytesToBase64(bytes: Uint8Array): string {
  const gBuf = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(enc: string): string } } }).Buffer;
  if (gBuf) return gBuf.from(bytes).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(bin);
}
export function packZoneTerrain(height: ArrayLike<number>, tileType: ArrayLike<number>, W: number, D: number): string {
  const N = W * D, rle: number[] = [];
  for (let i = 0; i < N;) {
    const v = (tileType[i] ?? 0) & 0xff;
    let run = 1;
    while (i + run < N && run < 255 && ((tileType[i + run] ?? 0) & 0xff) === v) run++;
    rle.push(run, v); i += run;
  }
  const hBuf = new Uint8Array(N * 3);
  let hp = 0, prevQ = 0;
  for (let i = 0; i < N; i++) {
    const q = clamp(Math.round((height[i] ?? 0) * 100), -32000, 32000), d = q - prevQ;
    prevQ = q;
    if (d >= -127 && d <= 127) { hBuf[hp++] = d & 0xff; }
    else { hBuf[hp++] = 0x80; hBuf[hp++] = q & 0xff; hBuf[hp++] = (q >> 8) & 0xff; }
  }
  const out = new Uint8Array(12 + rle.length + hp), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x4d543101, true); dv.setUint16(4, W, true); dv.setUint16(6, D, true); dv.setUint32(8, rle.length, true);
  out.set(rle, 12); out.set(hBuf.subarray(0, hp), 12 + rle.length);
  return bytesToBase64(out);
}
