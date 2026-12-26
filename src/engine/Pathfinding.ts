import type { GroundHazard, WorldZoneData } from '../core/types';
import { getTerrainHeightExact } from './TabletopTerrain';

export interface GridPoint {
  x: number;
  z: number;
}

// Flat zero-allocation O(1) Uint8Array bitmasks per zone (replaces string-allocating Set<`${x},${z}`>!)
const bridgeMaskCache = new WeakMap<WorldZoneData, Uint8Array>();
const pillarMaskCache = new WeakMap<WorldZoneData, Uint8Array>();

function getBridgeMask(zone: WorldZoneData): Uint8Array {
  let mask = bridgeMaskCache.get(zone);
  if (mask) return mask;
  const W = zone.width;
  const D = zone.depth;
  mask = new Uint8Array(W * D);
  for (const inst of zone.instances) {
    const a = inst.asset.toLowerCase();
    const l = (inst.label || '').toLowerCase();
    if (a.includes('bridge') || a.includes('ford') || l.includes('bridge')) {
      const rx = Math.round(inst.x);
      const rz = Math.round(inst.z);
      const rad = Math.max(3, Math.round((inst.scale || 1) * 3.2));
      const zMin = Math.max(0, rz - rad);
      const zMax = Math.min(D - 1, rz + rad);
      const xMin = Math.max(0, rx - rad);
      const xMax = Math.min(W - 1, rx + rad);
      for (let z = zMin; z <= zMax; z++) {
        const row = z * W;
        for (let x = xMin; x <= xMax; x++) {
          mask[row + x] = 1;
        }
      }
    }
  }
  bridgeMaskCache.set(zone, mask);
  return mask;
}

function getPillarMask(zone: WorldZoneData): Uint8Array {
  let mask = pillarMaskCache.get(zone);
  if (mask) return mask;
  const W = zone.width;
  const D = zone.depth;
  mask = new Uint8Array(W * D);
  for (const inst of zone.instances) {
    const a = inst.asset.toLowerCase();
    if (
      a.includes('pillar') ||
      a.includes('column') ||
      a.includes('obelisk') ||
      a.includes('monolith') ||
      a.includes('crypt_arch') ||
      a.includes('wall_segment')
    ) {
      const rx = Math.round(inst.x);
      const rz = Math.round(inst.z);
      if (rx >= 0 && rx < W && rz >= 0 && rz < D) {
        mask[rz * W + rx] = 1;
      }
    }
  }
  pillarMaskCache.set(zone, mask);
  return mask;
}

export function getZoneHeight(zone: WorldZoneData, x: number, z: number): number {
  const baseH = getTerrainHeightExact(zone, x, z);
  if (zone.id === 'overworld') {
    const rx = Math.round(x);
    const rz = Math.round(z);
    if (rx >= 0 && rx < zone.width && rz >= 0 && rz < zone.depth) {
      if (getBridgeMask(zone)[rz * zone.width + rx]) {
        return Math.max(baseH, zone.waterLevel + 0.55);
      }
    }
  }
  return baseH;
}

export function getZoneTileType(zone: WorldZoneData, x: number, z: number): number {
  const gx = Math.max(0, Math.min(zone.width - 1, Math.round(x)));
  const gz = Math.max(0, Math.min(zone.depth - 1, Math.round(z)));
  return zone.tileType[gz * zone.width + gx] ?? 0;
}

export function isTileWalkable(zone: WorldZoneData, gx: number, gz: number): boolean {
  const W = zone.width;
  const D = zone.depth;
  if (gx < 1 || gz < 1 || gx >= W - 1 || gz >= D - 1) return false;
  const rx = Math.round(gx);
  const rz = Math.round(gz);
  const idx = rz * W + rx;

  // Bridge decks always override river channel unwalkability!
  if (getBridgeMask(zone)[idx]) return true;

  const h = zone.height[idx];
  const tt = zone.tileType[idx];
  if (tt === 8) return false;
  if (zone.id === 'overworld' && (h < zone.waterLevel - 0.15 || h > 19.5)) return false;
  if (zone.id !== 'overworld' && (tt === 12 || tt === 13 || tt === 15 || h > 2.2)) return false;
  return true;
}

// Reusable scratch arrays for zero-GC A* pathfinding
let aStarCap = 0;
let aStarG = new Float32Array(0);
let aStarPrev = new Int32Array(0);
let aStarStamp = new Uint32Array(0);
let aStarClosed = new Uint32Array(0);
let aStarRunId = 1;

function ensureAStarBuffers(size: number): void {
  if (aStarCap < size) {
    aStarCap = size;
    aStarG = new Float32Array(size);
    aStarPrev = new Int32Array(size);
    aStarStamp = new Uint32Array(size);
    aStarClosed = new Uint32Array(size);
    aStarRunId = 1;
  } else if (++aStarRunId >= 0xfffffffe) {
    aStarStamp.fill(0);
    aStarClosed.fill(0);
    aStarRunId = 1;
  }
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.414],
  [-1, 1, 1.414],
  [1, -1, 1.414],
  [-1, -1, 1.414],
];

export function findPathAStar(
  zone: WorldZoneData,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  maxSteps = 900,
  blockedKeys?: Set<string>
): GridPoint[] {
  const W = zone.width;
  const D = zone.depth;
  const sx = Math.max(1, Math.min(W - 2, Math.round(startX)));
  const sz = Math.max(1, Math.min(D - 2, Math.round(startZ)));
  let gx = Math.max(1, Math.min(W - 2, Math.round(goalX)));
  let gz = Math.max(1, Math.min(D - 2, Math.round(goalZ)));

  if (!isTileWalkable(zone, gx, gz)) {
    let found = false;
    for (let r = 1; r <= 2 && !found; r++) {
      for (let dz = -r; dz <= r && !found; dz++) {
        for (let dx = -r; dx <= r && !found; dx++) {
          if (isTileWalkable(zone, gx + dx, gz + dz)) {
            gx += dx;
            gz += dz;
            found = true;
          }
        }
      }
    }
    if (!found) return [];
  }

  if (sx === gx && sz === gz) return [{ x: gx, z: gz }];

  ensureAStarBuffers(W * D);
  const runId = aStarRunId;
  const startIdx = sz * W + sx;
  const goalIdx = gz * W + gx;

  aStarStamp[startIdx] = runId;
  aStarG[startIdx] = 0;
  aStarPrev[startIdx] = -1;

  // Binary min-heap storing packed node indices & f-scores (zero object allocations!)
  const heapIdx: number[] = [startIdx];
  const heapF: number[] = [Math.hypot(gx - sx, gz - sz)];

  const heapPush = (idx: number, f: number) => {
    let pos = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      if (heapF[parent] <= f) break;
      heapIdx[pos] = heapIdx[parent];
      heapF[pos] = heapF[parent];
      pos = parent;
    }
    heapIdx[pos] = idx;
    heapF[pos] = f;
  };

  const heapPop = (): number => {
    const top = heapIdx[0];
    const lastIdx = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    const len = heapIdx.length;
    if (len > 0) {
      let pos = 0;
      while (true) {
        const l = (pos << 1) + 1;
        const r = l + 1;
        let smallest = pos;
        if (l < len && heapF[l] < lastF) smallest = l;
        if (r < len && heapF[r] < (smallest === pos ? lastF : heapF[l])) smallest = r;
        if (smallest === pos) break;
        heapIdx[pos] = heapIdx[smallest];
        heapF[pos] = heapF[smallest];
        pos = smallest;
      }
      heapIdx[pos] = lastIdx;
      heapF[pos] = lastF;
    }
    return top;
  };

  let iter = 0;
  let bestFallbackIdx = startIdx;
  let bestFallbackDist = Math.hypot(gx - sx, gz - sz);

  while (heapIdx.length > 0 && iter++ < maxSteps) {
    const curIdx = heapPop();
    if (aStarClosed[curIdx] === runId) continue;
    aStarClosed[curIdx] = runId;

    const cx = curIdx % W;
    const cz = (curIdx - cx) / W;

    const dToGoal = Math.hypot(gx - cx, gz - cz);
    if (dToGoal < bestFallbackDist) {
      bestFallbackDist = dToGoal;
      bestFallbackIdx = curIdx;
    }

    if (curIdx === goalIdx) {
      return reconstructIdx(curIdx, W);
    }

    const curG = aStarG[curIdx];
    const curH = getZoneHeight(zone, cx, cz);

    for (let d = 0; d < 8; d++) {
      const dir = DIRS[d];
      const nx = cx + dir[0];
      const nz = cz + dir[1];
      if (nx < 1 || nz < 1 || nx >= W - 1 || nz >= D - 1) continue;
      const nIdx = nz * W + nx;
      if (aStarClosed[nIdx] === runId) continue;
      if (!isTileWalkable(zone, nx, nz)) continue;
      if (blockedKeys && blockedKeys.has(`${nx},${nz}`) && nIdx !== goalIdx) continue;

      const nextH = getZoneHeight(zone, nx, nz);
      const slope = Math.abs(nextH - curH);
      if (slope > 1.75) continue;

      const ng = curG + dir[2] + slope * 0.35;
      if (aStarStamp[nIdx] !== runId || ng < aStarG[nIdx]) {
        aStarStamp[nIdx] = runId;
        aStarG[nIdx] = ng;
        aStarPrev[nIdx] = curIdx;
        heapPush(nIdx, ng + Math.hypot(gx - nx, gz - nz));
      }
    }
  }

  if (bestFallbackIdx !== startIdx) {
    return reconstructIdx(bestFallbackIdx, W);
  }
  return [];
}

function reconstructIdx(endIdx: number, W: number): GridPoint[] {
  const path: GridPoint[] = [];
  let cur = endIdx;
  while (cur >= 0) {
    const x = cur % W;
    const z = (cur - x) / W;
    path.push({ x, z });
    cur = aStarPrev[cur];
  }
  path.reverse();
  path.shift();
  return path;
}

export type LineOfSightResult = 'clear' | 'hindered' | 'blocked';

export function checkLineOfSight(
  zone: WorldZoneData,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  hazards: GroundHazard[] = []
): LineOfSightResult {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist <= 1.9) return 'clear';
  const steps = Math.ceil(dist * 2);
  const startH = getZoneHeight(zone, ax, az) + 1.1;
  const endH = getZoneHeight(zone, bx, bz) + 1.1;
  const W = zone.width;
  const D = zone.depth;
  const pillars = getPillarMask(zone);
  const smokeTiles = hazards.length > 0 ? hazards.filter((h) => h.kind === 'smoke') : [];

  let hindered = false;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = ax + (bx - ax) * t;
    const pz = az + (bz - az) * t;
    const rx = Math.round(px);
    const rz = Math.round(pz);
    const rayH = startH + (endH - startH) * t;
    const terrainH = getZoneHeight(zone, px, pz);
    const tt = getZoneTileType(zone, px, pz);

    // Hard LoS blockers: walls, terrain ridges, dungeon pillars/columns, and Smoke Clouds!
    if (tt === 15 || terrainH > rayH + 0.85) return 'blocked';
    if (rx >= 0 && rx < W && rz >= 0 && rz < D && pillars[rz * W + rx]) return 'blocked';
    if (smokeTiles.length > 0 && smokeTiles.some((s) => Math.hypot(s.x - px, s.z - pz) <= 1.05)) return 'blocked';

    if (tt === 6 || tt === 8 || terrainH > rayH - 0.15) hindered = true;
  }
  return hindered ? 'hindered' : 'clear';
}
