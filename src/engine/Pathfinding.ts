import type { GroundHazard, WorldZoneData } from '../core/types';
import { getTerrainHeightExact } from './TabletopTerrain';

export interface GridPoint {
  x: number;
  z: number;
}

// Cache bridge deck tiles per zone so stone bridges cleanly override river channel tileType === 8!
const bridgeTileCache = new WeakMap<WorldZoneData, Set<string>>();
const pillarTileCache = new WeakMap<WorldZoneData, Set<string>>();

function getBridgeTiles(zone: WorldZoneData): Set<string> {
  let set = bridgeTileCache.get(zone);
  if (set) return set;
  set = new Set<string>();
  for (const inst of zone.instances) {
    const a = inst.asset.toLowerCase();
    const l = (inst.label || '').toLowerCase();
    if (a.includes('bridge') || a.includes('ford') || l.includes('bridge')) {
      const rx = Math.round(inst.x);
      const rz = Math.round(inst.z);
      const rad = Math.max(3, Math.round((inst.scale || 1) * 3.2));
      for (let dz = -rad; dz <= rad; dz++) {
        for (let dx = -rad; dx <= rad; dx++) {
          set.add(`${rx + dx},${rz + dz}`);
        }
      }
    }
  }
  bridgeTileCache.set(zone, set);
  return set;
}

function getPillarTiles(zone: WorldZoneData): Set<string> {
  let set = pillarTileCache.get(zone);
  if (set) return set;
  set = new Set<string>();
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
      set.add(`${rx},${rz}`);
    }
  }
  pillarTileCache.set(zone, set);
  return set;
}

export function getZoneHeight(zone: WorldZoneData, x: number, z: number): number {
  const rx = Math.round(x);
  const rz = Math.round(z);
  const baseH = getTerrainHeightExact(zone, x, z);
  if (zone.id === 'overworld' && getBridgeTiles(zone).has(`${rx},${rz}`)) {
    return Math.max(baseH, zone.waterLevel + 0.55);
  }
  return baseH;
}

export function getZoneTileType(zone: WorldZoneData, x: number, z: number): number {
  const gx = Math.max(0, Math.min(zone.width - 1, Math.round(x)));
  const gz = Math.max(0, Math.min(zone.depth - 1, Math.round(z)));
  return zone.tileType[gz * zone.width + gx] ?? 0;
}

export function isTileWalkable(zone: WorldZoneData, gx: number, gz: number): boolean {
  if (gx < 1 || gz < 1 || gx >= zone.width - 1 || gz >= zone.depth - 1) return false;
  const rx = Math.round(gx);
  const rz = Math.round(gz);

  // Bridge decks always override river channel unwalkability!
  if (getBridgeTiles(zone).has(`${rx},${rz}`)) return true;

  const h = zone.height[rz * zone.width + rx];
  const tt = zone.tileType[rz * zone.width + rx];
  if (tt === 8) return false;
  if (zone.id === 'overworld' && (h < zone.waterLevel - 0.15 || h > 19.5)) return false;
  if (zone.id !== 'overworld' && (tt === 12 || tt === 13 || tt === 15 || h > 2.2)) return false;
  return true;
}

export function findPathAStar(
  zone: WorldZoneData,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  maxSteps = 900,
  blockedKeys?: Set<string>
): GridPoint[] {
  const sx = Math.max(1, Math.min(zone.width - 2, Math.round(startX)));
  const sz = Math.max(1, Math.min(zone.depth - 2, Math.round(startZ)));
  let gx = Math.max(1, Math.min(zone.width - 2, Math.round(goalX)));
  let gz = Math.max(1, Math.min(zone.depth - 2, Math.round(goalZ)));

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

  const key = (x: number, z: number) => `${x},${z}`;
  const open: Array<{ x: number; z: number; g: number; f: number }> = [
    { x: sx, z: sz, g: 0, f: Math.hypot(gx - sx, gz - sz) },
  ];
  const gScore = new Map<string, number>([[key(sx, sz), 0]]);
  const cameFrom = new Map<string, GridPoint>();
  const closed = new Set<string>();

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.41],
    [-1, 1, 1.41],
    [1, -1, 1.41],
    [-1, -1, 1.41],
  ];

  let iter = 0;
  let bestFallback = { x: sx, z: sz, dist: Math.hypot(gx - sx, gz - sz) };

  while (open.length > 0 && iter++ < maxSteps) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open.splice(bestIdx, 1)[0];
    const ck = key(cur.x, cur.z);
    if (closed.has(ck)) continue;
    closed.add(ck);

    const dToGoal = Math.hypot(gx - cur.x, gz - cur.z);
    if (dToGoal < bestFallback.dist) {
      bestFallback = { x: cur.x, z: cur.z, dist: dToGoal };
    }

    if (cur.x === gx && cur.z === gz) {
      return reconstruct(cameFrom, cur.x, cur.z);
    }

    const curH = getZoneHeight(zone, cur.x, cur.z);

    for (const [dx, dz, cost] of dirs) {
      const nx = cur.x + dx;
      const nz = cur.z + dz;
      const nk = key(nx, nz);
      if (closed.has(nk)) continue;
      if (!isTileWalkable(zone, nx, nz)) continue;
      if (blockedKeys?.has(nk) && !(nx === gx && nz === gz)) continue;

      const nextH = getZoneHeight(zone, nx, nz);
      const slope = Math.abs(nextH - curH);
      if (slope > 1.75) continue;

      const ng = cur.g + cost + slope * 0.35;
      if (ng < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, ng);
        cameFrom.set(nk, { x: cur.x, z: cur.z });
        open.push({ x: nx, z: nz, g: ng, f: ng + Math.hypot(gx - nx, gz - nz) });
      }
    }
  }

  if (bestFallback.x !== sx || bestFallback.z !== sz) {
    return reconstruct(cameFrom, bestFallback.x, bestFallback.z);
  }
  return [];
}

function reconstruct(cameFrom: Map<string, GridPoint>, x: number, z: number): GridPoint[] {
  const path: GridPoint[] = [{ x, z }];
  let curKey = `${x},${z}`;
  while (cameFrom.has(curKey)) {
    const prev = cameFrom.get(curKey)!;
    path.push(prev);
    curKey = `${prev.x},${prev.z}`;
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
  const pillars = getPillarTiles(zone);
  const smokeTiles = hazards.filter((h) => h.kind === 'smoke');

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
    if (pillars.has(`${rx},${rz}`)) return 'blocked';
    if (smokeTiles.some((s) => Math.hypot(s.x - px, s.z - pz) <= 1.05)) return 'blocked';

    if (tt === 6 || tt === 8 || terrainH > rayH - 0.15) hindered = true;
  }
  return hindered ? 'hindered' : 'clear';
}
