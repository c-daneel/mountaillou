import type { GroundHazard, WorldInstance, WorldZoneData } from '../core/types';
import { getTerrainHeightExact } from '../engine/TabletopTerrain';
import { getAssetFootprint, type WalkSurfaceSpec } from './footprints';

export const HERO_RADIUS = 0.42;
export const HERO_NAV_RADIUS = 0.44;
const SUB_STEP = 0.5;
const HASH_CELL = 4.0;

export interface CircleCollider { kind: 'circle'; x: number; z: number; r: number; asset: string; instanceIndex: number; }
export interface ObbCollider {
  kind: 'obb'; cx: number; cz: number; hx: number; hz: number;
  cosY: number; sinY: number; boundR: number; asset: string; instanceIndex: number;
}
export type SolidCollider = CircleCollider | ObbCollider;

export interface WalkSurfaceInstance {
  spec: WalkSurfaceSpec; x: number; y: number; z: number; yaw: number;
  cosY: number; sinY: number; scale: number; boundR: number; asset: string; instanceIndex: number;
  evalLocal(lx: number, lz: number, apron?: number): number | null;
}

export interface WorldPoint2D { x: number; z: number; }

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const EXPLICIT_Y_ASSETS = new Set([
  'kit_stone_staircase_wide', 'kit_retaining_wall_straight', 'terrain_stone_bridge',
  'terrain_river_rowboat', 'prop_wooden_dock_pier', 'kit_mill_waterfall_weir',
  'kit_river_cascade_falls', 'kit_stepping_stone_ford', 'foliage_river_reeds_lilies',
]);

const TREE_SNAP_ASSETS = new Set([
  'terrain_pine_cluster', 'terrain_autumn_birch', 'terrain_oak_wheat', 'kit_weeping_willow_tree',
]);

/** Single source of truth for snapping placed 3D instances cleanly into sloped terrain. */
export function computeSnappedY(zone: WorldZoneData, inst: WorldInstance): number {
  const a = inst.asset;
  const keepExplicitY =
    zone.id !== 'overworld' ||
    (a === 'npc_city_guard' && (inst.label || '').includes('Rampart')) ||
    EXPLICIT_Y_ASSETS.has(a);
  let snappedY = keepExplicitY ? inst.y : getTerrainHeightExact(zone, inst.x, inst.z);
  if (keepExplicitY) return snappedY;

  const sc = inst.scale || 1;
  let sr = 0, sinkExtra = 0, maxSink = 0;
  if (a === 'terrain_cliff_arch') { sr = 1.95 * sc; sinkExtra = 0.18; maxSink = 2.6; }
  else if (a === 'kit_cliff_crypt_grate') { sr = 1.85 * sc; sinkExtra = 0.14; maxSink = 1.8; }
  else if (a === 'kit_retaining_wall_curved') { sr = 2.0 * sc; sinkExtra = 0.14; maxSink = 1.8; }
  else if (a === 'terrain_boulder_outcrop' || a.startsWith('rock_')) { sr = 1.55 * sc; sinkExtra = 0.15; maxSink = 2.4; }
  else if (a === 'prop_fallen_log_stump') { sr = 1.15 * sc; sinkExtra = 0.10; maxSink = 1.4; }
  else if (a === 'prop_laundry_garden_patch' || a === 'kit_wheat_field_patch') { sr = 1.85 * sc; sinkExtra = 0.08; maxSink = 1.1; }
  else if (a.startsWith('foliage_') || a === 'prop_wildflower_bush_cluster') { sr = 0.72 * sc; sinkExtra = 0.08; maxSink = 0.95; }
  else if (a.startsWith('tree_') || TREE_SNAP_ASSETS.has(a)) { sr = 0.80 * sc; sinkExtra = 0.10; maxSink = 1.15; }
  else if (a.startsWith('prop_') || a === 'terrain_stone_shrine_wayside' || a === 'terrain_camp_tent' || a === 'terrain_standing_stone') {
    sr = 0.95 * sc; sinkExtra = 0.06; maxSink = 0.65;
  }

  if (sr > 0) {
    const d = sr * 0.7071;
    const minN = Math.min(
      getTerrainHeightExact(zone, inst.x - sr, inst.z), getTerrainHeightExact(zone, inst.x + sr, inst.z),
      getTerrainHeightExact(zone, inst.x, inst.z - sr), getTerrainHeightExact(zone, inst.x, inst.z + sr),
      getTerrainHeightExact(zone, inst.x - d, inst.z - d), getTerrainHeightExact(zone, inst.x + d, inst.z - d),
      getTerrainHeightExact(zone, inst.x - d, inst.z + d), getTerrainHeightExact(zone, inst.x + d, inst.z + d)
    );
    const drop = Math.max(0, snappedY - minN);
    snappedY -= Math.min(maxSink, drop + (drop > 0.08 ? sinkExtra : 0));
  }
  return snappedY;
}

function createWalkSurface(inst: WorldInstance, instanceIndex: number, baseY: number, spec: WalkSurfaceSpec): WalkSurfaceInstance {
  const sc = inst.scale || 1, yaw = inst.yaw || 0, cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const x0 = spec.x0 * sc, x1 = spec.x1 * sc, z0 = spec.z0 * sc, z1 = spec.z1 * sc;
  const boundR = Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))) + 1.2;

  return {
    spec, x: inst.x, y: baseY, z: inst.z, yaw, cosY, sinY, scale: sc, boundR, asset: inst.asset, instanceIndex,
    evalLocal(lx: number, lz: number, apron = 0.35): number | null {
      if (spec.type === 'arch_bridge') {
        if (lx < x0 - apron || lx > x1 + apron || lz < z0 || lz > z1) return null;
        const halfLen = Math.max(0.1, (x1 - x0) * 0.5);
        const u = Math.min(1, Math.abs(lx - (x0 + x1) * 0.5) / Math.max(0.1, halfLen * 0.96));
        return baseY + (spec.endY + (spec.crownY - spec.endY) * (1 - u * u)) * sc;
      }
      if (spec.type === 'stair_ramp') {
        if (spec.axis === 'z') {
          if (lx < x0 || lx > x1 || lz < z0 - apron || lz > z1 + apron) return null;
          const t = clamp((lz - spec.lowPos * sc) / ((spec.highPos - spec.lowPos) * sc || 1e-5), 0, 1);
          return baseY + (spec.yLow + (spec.yHigh - spec.yLow) * t) * sc;
        }
        if (lx < x0 - apron || lx > x1 + apron || lz < z0 || lz > z1) return null;
        const t = clamp((lx - spec.lowPos * sc) / ((spec.highPos - spec.lowPos) * sc || 1e-5), 0, 1);
        return baseY + (spec.yLow + (spec.yHigh - spec.yLow) * t) * sc;
      }
      if (lx < x0 - apron || lx > x1 + apron || lz < z0 - apron || lz > z1 + apron) return null;
      return baseY + spec.deckY * sc;
    },
  };
}

function makeWorldObb(inst: WorldInstance, instanceIndex: number, lx0: number, lx1: number, lz0: number, lz1: number): ObbCollider {
  const sc = inst.scale || 1, yaw = inst.yaw || 0, cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const lcx = 0.5 * (lx0 + lx1) * sc, lcz = 0.5 * (lz0 + lz1) * sc;
  const hx = Math.max(0.18, 0.5 * (lx1 - lx0) * sc), hz = Math.max(0.18, 0.5 * (lz1 - lz0) * sc);
  return {
    kind: 'obb', cx: inst.x + lcx * cosY + lcz * sinY, cz: inst.z - lcx * sinY + lcz * cosY,
    hx, hz, cosY, sinY, boundR: Math.hypot(hx, hz), asset: inst.asset, instanceIndex,
  };
}

export class ZonePhysics {
  public readonly zone: WorldZoneData;
  public readonly width: number;
  public readonly depth: number;
  public readonly subW: number;
  public readonly subD: number;
  public readonly colliders: SolidCollider[] = [];
  public readonly walkSurfaces: WalkSurfaceInstance[] = [];
  public readonly navMask: Uint8Array;
  public readonly surfaceMask: Uint8Array;
  public readonly navHeight: Float32Array;

  private readonly hashW: number;
  private readonly hashD: number;
  private readonly colliderCells: SolidCollider[][];
  private readonly surfaceCells: WalkSurfaceInstance[][];
  private readonly interiorBlocked: Uint8Array | null = null;
  private readonly isInterior: boolean;
  private aStarG: Float32Array;
  private aStarPrev: Int32Array;
  private aStarStamp: Uint32Array;
  private aStarClosed: Uint32Array;
  private aStarRunId = 1;

  constructor(zone: WorldZoneData) {
    this.zone = zone;
    this.width = zone.width;
    this.depth = zone.depth;
    this.subW = zone.width * 2;
    this.subD = zone.depth * 2;
    this.isInterior = typeof zone.id === 'string' && zone.id.startsWith('int_bldg_');
    this.hashW = Math.ceil(this.width / HASH_CELL) + 1;
    this.hashD = Math.ceil(this.depth / HASH_CELL) + 1;
    const nHash = this.hashW * this.hashD;
    this.colliderCells = Array.from({ length: nHash }, () => []);
    this.surfaceCells = Array.from({ length: nHash }, () => []);

    if (this.isInterior) {
      this.interiorBlocked = new Uint8Array(this.width * this.depth);
      for (const idx of zone.blockedTiles ?? []) {
        if (idx >= 0 && idx < this.interiorBlocked.length) this.interiorBlocked[idx] = 1;
      }
    } else {
      this.registerWorldInstances();
    }

    const totalSub = this.subW * this.subD;
    this.navMask = new Uint8Array(totalSub);
    this.surfaceMask = new Uint8Array(totalSub);
    this.navHeight = new Float32Array(totalSub);
    this.aStarG = new Float32Array(totalSub);
    this.aStarPrev = new Int32Array(totalSub);
    this.aStarStamp = new Uint32Array(totalSub);
    this.aStarClosed = new Uint32Array(totalSub);
    this.bakeNavGrid();
  }

  private registerWorldInstances(): void {
    const zone = this.zone;
    for (let idx = 0; idx < zone.instances.length; idx++) {
      const inst = zone.instances[idx];
      const a = inst.asset;
      if (a.startsWith('npc_') || a.startsWith('enemy_') || a.startsWith('fantasy_') || a.startsWith('int_') || inst.label === 'Collapsed Château Masonry') {
        continue;
      }
      const sc = inst.scale || 1;
      const baseY = EXPLICIT_Y_ASSETS.has(a) || zone.id !== 'overworld' ? inst.y : getTerrainHeightExact(zone, inst.x, inst.z);

      if (a === 'kit_stepping_stone_ford') {
        this.addWalkSurface(createWalkSurface(inst, idx, baseY, { type: 'flat_deck', x0: -2.15, x1: 2.15, z0: -0.95, z1: 0.95, deckY: 0.34 }));
        continue;
      }
      if (a === 'kit_city_wall_stairs') {
        this.addCollider(makeWorldObb(inst, idx, -2.1, 2.1, -1.65, 0.8));
        continue;
      }
      const fp = getAssetFootprint(a);
      if (!fp || fp.kind === 'none') continue;

      if (fp.kind === 'circle') {
        const cosY = Math.cos(inst.yaw || 0), sinY = Math.sin(inst.yaw || 0);
        const lcx = fp.cx * sc, lcz = fp.cz * sc;
        this.addCollider({
          kind: 'circle', x: inst.x + lcx * cosY + lcz * sinY, z: inst.z - lcx * sinY + lcz * cosY,
          r: Math.max(0.35, fp.radius * sc), asset: a, instanceIndex: idx,
        });
      } else if (fp.kind === 'obb') {
        this.addCollider(makeWorldObb(inst, idx, fp.x0, fp.x1, fp.z0, fp.z1));
      } else {
        if (fp.walkSurface) this.addWalkSurface(createWalkSurface(inst, idx, baseY, fp.walkSurface));
        for (const box of fp.boxes) this.addCollider(makeWorldObb(inst, idx, box.x0, box.x1, box.z0, box.z1));
      }
    }
  }

  private insertHash<T>(cells: T[][], cx: number, cz: number, br: number, item: T): void {
    const x0 = clamp(Math.floor((cx - br) / HASH_CELL), 0, this.hashW - 1);
    const x1 = clamp(Math.floor((cx + br) / HASH_CELL), 0, this.hashW - 1);
    const z0 = clamp(Math.floor((cz - br) / HASH_CELL), 0, this.hashD - 1);
    const z1 = clamp(Math.floor((cz + br) / HASH_CELL), 0, this.hashD - 1);
    for (let hz = z0; hz <= z1; hz++) for (let hx = x0; hx <= x1; hx++) cells[hz * this.hashW + hx].push(item);
  }

  private addCollider(col: SolidCollider): void {
    this.colliders.push(col);
    const cx = col.kind === 'circle' ? col.x : col.cx;
    const cz = col.kind === 'circle' ? col.z : col.cz;
    this.insertHash(this.colliderCells, cx, cz, (col.kind === 'circle' ? col.r : col.boundR) + 1.0, col);
  }

  private addWalkSurface(surf: WalkSurfaceInstance): void {
    this.walkSurfaces.push(surf);
    this.insertHash(this.surfaceCells, surf.x, surf.z, surf.boundR + 1.0, surf);
  }

  private cellOf<T>(cells: T[][], x: number, z: number): T[] {
    return cells[clamp(Math.floor(z / HASH_CELL), 0, this.hashD - 1) * this.hashW + clamp(Math.floor(x / HASH_CELL), 0, this.hashW - 1)];
  }

  public sampleWalkSurface(x: number, z: number, apron = 0.35): { height: number; surface: WalkSurfaceInstance } | null {
    const list = this.cellOf(this.surfaceCells, x, z);
    let bestH = -Infinity, bestSurf: WalkSurfaceInstance | null = null;
    for (let i = 0; i < list.length; i++) {
      const s = list[i], dx = x - s.x, dz = z - s.z;
      if (dx * dx + dz * dz > s.boundR * s.boundR) continue;
      const h = s.evalLocal(dx * s.cosY - dz * s.sinY, dx * s.sinY + dz * s.cosY, apron);
      if (h !== null && h > bestH) { bestH = h; bestSurf = s; }
    }
    return bestSurf ? { height: bestH, surface: bestSurf } : null;
  }

  public groundH(x: number, z: number): number {
    if (this.isInterior) return 0.0;
    const baseH = getTerrainHeightExact(this.zone, x, z);
    const surf = this.sampleWalkSurface(x, z, 0.38);
    return surf ? Math.max(baseH, surf.height) : baseH;
  }

  public hitsSolidCollider(x: number, z: number, radius: number): SolidCollider | null {
    if (this.isInterior && this.interiorBlocked) {
      const rx = Math.round(x), rz = Math.round(z);
      if (rx < 0 || rz < 0 || rx >= this.width || rz >= this.depth) return null;
      return this.interiorBlocked[rz * this.width + rx]
        ? { kind: 'circle', x: rx, z: rz, r: 0.5, asset: 'interior_wall', instanceIndex: -1 }
        : null;
    }
    const list = this.cellOf(this.colliderCells, x, z);
    for (let i = 0; i < list.length; i++) {
      const col = list[i];
      if (col.kind === 'circle') {
        const dx = x - col.x, dz = z - col.z, rr = col.r + radius;
        if (dx * dx + dz * dz < rr * rr) return col;
      } else {
        const dx = x - col.cx, dz = z - col.cz;
        const lx = dx * col.cosY - dz * col.sinY, lz = dx * col.sinY + dz * col.cosY;
        const ex = lx - clamp(lx, -col.hx, col.hx), ez = lz - clamp(lz, -col.hz, col.hz);
        if (ex * ex + ez * ez < radius * radius) return col;
      }
    }
    return null;
  }

  private isTerrainDryAndLevel(x: number, z: number, waterMargin = 0.08, maxH = 19.5): boolean {
    const gx = clamp(Math.round(x), 0, this.width - 1), gz = clamp(Math.round(z), 0, this.depth - 1);
    const tt = this.zone.tileType[gz * this.width + gx];
    if (tt === 8) return false;
    const h = getTerrainHeightExact(this.zone, x, z);
    if (this.zone.id === 'overworld') return h >= this.zone.waterLevel + waterMargin && h <= maxH;
    return tt !== 12 && tt !== 13 && tt !== 15 && h <= (maxH > 5 ? 2.2 : maxH);
  }

  public isPointWalkable(x: number, z: number, radius = HERO_NAV_RADIUS): boolean {
    if (x < 1.0 || z < 1.0 || x >= this.width - 1.0 || z >= this.depth - 1.0) return false;
    if (this.isInterior && this.interiorBlocked) {
      const rx = Math.round(x), rz = Math.round(z);
      return rx >= 0 && rz >= 0 && rx < this.width && rz < this.depth && this.interiorBlocked[rz * this.width + rx] === 0;
    }
    if (this.hitsSolidCollider(x, z, radius)) return false;
    if (this.sampleWalkSurface(x, z, 0.28)) return true;
    return this.isTerrainDryAndLevel(x, z, 0.08, 19.5);
  }

  private bakeNavGrid(): void {
    for (let sz = 0; sz < this.subD; sz++) {
      const wz = (sz + 0.5) * SUB_STEP, row = sz * this.subW;
      for (let sx = 0; sx < this.subW; sx++) {
        const wx = (sx + 0.5) * SUB_STEP, idx = row + sx;
        if (this.sampleWalkSurface(wx, wz, 0.25)) this.surfaceMask[idx] = 1;
        this.navHeight[idx] = this.groundH(wx, wz);
        this.navMask[idx] = this.isPointWalkable(wx, wz, HERO_NAV_RADIUS) ? 1 : 0;
      }
    }
  }

  public moveCircle(prevX: number, prevZ: number, nextX: number, nextZ: number, radius = HERO_RADIUS): WorldPoint2D {
    const totalDx = nextX - prevX, totalDz = nextZ - prevZ;
    const steps = Math.max(1, Math.ceil(Math.hypot(totalDx, totalDz) / 0.18));
    const stepDx = totalDx / steps, stepDz = totalDz / steps;
    let x = prevX, z = prevZ;

    for (let s = 1; s <= steps; s++) {
      const prevStepX = x, prevStepZ = z, prevY = this.groundH(prevStepX, prevStepZ);
      let nx = clamp(x + stepDx, 1.0, this.width - 1.0);
      let nz = clamp(z + stepDz, 1.0, this.depth - 1.0);

      if (this.isInterior && this.interiorBlocked) {
        if (!this.isPointWalkable(nx, nz, radius)) {
          if (this.isPointWalkable(nx, prevStepZ, radius)) nz = prevStepZ;
          else if (this.isPointWalkable(prevStepX, nz, radius)) nx = prevStepX;
          else { nx = prevStepX; nz = prevStepZ; }
        }
        x = nx; z = nz; continue;
      }

      for (let iter = 0; iter < 3; iter++) {
        const list = this.cellOf(this.colliderCells, nx, nz);
        for (let i = 0; i < list.length; i++) {
          const col = list[i];
          if (col.kind === 'circle') {
            const dx = nx - col.x, dz = nz - col.z, d2 = dx * dx + dz * dz, minR = col.r + radius;
            if (d2 < minR * minR) {
              const d = Math.sqrt(d2);
              if (d > 1e-5) { nx = col.x + (dx / d) * minR; nz = col.z + (dz / d) * minR; }
              else { nx = prevStepX; nz = prevStepZ; }
            }
          } else {
            const dx = nx - col.cx, dz = nz - col.cz;
            const lx = dx * col.cosY - dz * col.sinY, lz = dx * col.sinY + dz * col.cosY;
            const ex = lx - clamp(lx, -col.hx, col.hx), ez = lz - clamp(lz, -col.hz, col.hz);
            const d2 = ex * ex + ez * ez;
            if (d2 < radius * radius) {
              let pushLx = 0, pushLz = 0;
              if (d2 > 1e-8) {
                const d = Math.sqrt(d2), pen = radius - d;
                pushLx = (ex / d) * pen; pushLz = (ez / d) * pen;
              } else {
                const penX = col.hx + radius - Math.abs(lx), penZ = col.hz + radius - Math.abs(lz);
                if (penX < penZ) pushLx = (lx >= 0 ? 1 : -1) * penX;
                else pushLz = (lz >= 0 ? 1 : -1) * penZ;
              }
              nx += pushLx * col.cosY + pushLz * col.sinY;
              nz += -pushLx * col.sinY + pushLz * col.cosY;
            }
          }
        }
      }

      const okAt = (tx: number, tz: number): boolean => {
        if (this.hitsSolidCollider(tx, tz, radius * 0.96)) return false;
        if (!this.sampleWalkSurface(tx, tz, 0.28) && !this.isTerrainDryAndLevel(tx, tz, 0.05, 19.6)) return false;
        return Math.abs(this.groundH(tx, tz) - prevY) <= 0.56;
      };
      if (!okAt(nx, nz)) {
        if (okAt(nx, prevStepZ)) nz = prevStepZ;
        else if (okAt(prevStepX, nz)) nx = prevStepX;
        else { nx = prevStepX; nz = prevStepZ; }
      }
      x = nx; z = nz;
    }
    return { x, z };
  }

  public clampDestinationOutsideObstacles(targetX: number, targetZ: number, fromX: number, fromZ: number): WorldPoint2D {
    const tx = clamp(targetX, 1.0, this.width - 1.0), tz = clamp(targetZ, 1.0, this.depth - 1.0);
    if (this.isPointWalkable(tx, tz, HERO_NAV_RADIUS)) return { x: tx, z: tz };
    const dx = fromX - tx, dz = fromZ - tz, dist = Math.hypot(dx, dz);
    if (dist > 0.1) {
      const ux = dx / dist, uz = dz / dist, maxMarch = Math.min(dist, 5.5);
      for (let d = 0.25; d <= maxMarch; d += 0.25) {
        const cx = tx + ux * d, cz = tz + uz * d;
        if (this.isPointWalkable(cx, cz, HERO_NAV_RADIUS)) return { x: cx, z: cz };
      }
    }
    return this.findNearestWalkablePoint(tx, tz, 6.0);
  }

  public findNearestWalkablePoint(x: number, z: number, maxRadius = 5.0): WorldPoint2D {
    const cx = clamp(x, 1.0, this.width - 1.0), cz = clamp(z, 1.0, this.depth - 1.0);
    if (this.isPointWalkable(cx, cz, HERO_NAV_RADIUS)) return { x: cx, z: cz };
    const sx0 = clamp(Math.floor(cx / SUB_STEP), 1, this.subW - 2);
    const sz0 = clamp(Math.floor(cz / SUB_STEP), 1, this.subD - 2);
    const maxR = Math.ceil(maxRadius / SUB_STEP);
    for (let r = 1; r <= maxR; r++) {
      let bestX = cx, bestZ = cz, bestD = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const sx = sx0 + dx, sz = sz0 + dz;
          if (sx < 1 || sz < 1 || sx >= this.subW - 1 || sz >= this.subD - 1 || !this.navMask[sz * this.subW + sx]) continue;
          const wx = (sx + 0.5) * SUB_STEP, wz = (sz + 0.5) * SUB_STEP, d = Math.hypot(wx - cx, wz - cz);
          if (d < bestD) { bestD = d; bestX = wx; bestZ = wz; }
        }
      }
      if (bestD < Infinity) return { x: bestX, z: bestZ };
    }
    return { x: cx, z: cz };
  }

  private sweptSegmentClear(ax: number, az: number, bx: number, bz: number, radius = HERO_NAV_RADIUS): boolean {
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.22));
    let prevY = this.groundH(ax, az);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      if (!this.isPointWalkable(px, pz, radius)) return false;
      const ny = this.groundH(px, pz);
      if (Math.abs(ny - prevY) > 0.42) return false;
      prevY = ny;
    }
    return true;
  }

  public findWorldPath(
    startX: number, startZ: number, goalX: number, goalZ: number,
    maxExpansions = 6500, blockedTileKeys?: Set<string>
  ): WorldPoint2D[] {
    const startPt = this.isPointWalkable(startX, startZ, HERO_RADIUS * 0.9)
      ? { x: startX, z: startZ } : this.findNearestWalkablePoint(startX, startZ, 4.0);
    const goalPt = this.clampDestinationOutsideObstacles(goalX, goalZ, startPt.x, startPt.z);
    if (Math.hypot(goalPt.x - startPt.x, goalPt.z - startPt.z) < 0.25) return [goalPt];
    if (!blockedTileKeys && this.sweptSegmentClear(startPt.x, startPt.z, goalPt.x, goalPt.z, HERO_NAV_RADIUS)) return [goalPt];

    const sw = this.subW, sd = this.subD;
    const toSub = (pt: WorldPoint2D): [number, number] => {
      let sx = clamp(Math.floor(pt.x / SUB_STEP), 1, sw - 2), sz = clamp(Math.floor(pt.z / SUB_STEP), 1, sd - 2);
      if (!this.navMask[sz * sw + sx]) {
        const snap = this.findNearestWalkablePoint(pt.x, pt.z, 3.0);
        sx = clamp(Math.floor(snap.x / SUB_STEP), 1, sw - 2);
        sz = clamp(Math.floor(snap.z / SUB_STEP), 1, sd - 2);
      }
      return [sx, sz];
    };
    const [sx, sz] = toSub(startPt), [gx, gz] = toSub(goalPt);
    const startIdx = sz * sw + sx, goalIdx = gz * sw + gx;
    if (startIdx === goalIdx) return [goalPt];

    if (++this.aStarRunId >= 0xfffffffe) { this.aStarStamp.fill(0); this.aStarClosed.fill(0); this.aStarRunId = 1; }
    const runId = this.aStarRunId;
    this.aStarStamp[startIdx] = runId; this.aStarG[startIdx] = 0; this.aStarPrev[startIdx] = -1;

    const heapIdx = [startIdx], heapF = [Math.hypot(gx - sx, gz - sz)];
    const push = (idx: number, f: number) => {
      let pos = heapIdx.length; heapIdx.push(idx); heapF.push(f);
      while (pos > 0) {
        const par = (pos - 1) >> 1;
        if (heapF[par] <= f) break;
        heapIdx[pos] = heapIdx[par]; heapF[pos] = heapF[par]; pos = par;
      }
      heapIdx[pos] = idx; heapF[pos] = f;
    };
    const pop = (): number => {
      const top = heapIdx[0], lastIdx = heapIdx.pop()!, lastF = heapF.pop()!, len = heapIdx.length;
      if (len > 0) {
        let pos = 0;
        while (true) {
          const l = (pos << 1) + 1, r = l + 1;
          let sm = pos;
          if (l < len && heapF[l] < lastF) sm = l;
          if (r < len && heapF[r] < (sm === pos ? lastF : heapF[l])) sm = r;
          if (sm === pos) break;
          heapIdx[pos] = heapIdx[sm]; heapF[pos] = heapF[sm]; pos = sm;
        }
        heapIdx[pos] = lastIdx; heapF[pos] = lastF;
      }
      return top;
    };

    const DIRS: ReadonlyArray<readonly [number, number, number]> = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [-1, 1, 1.4142], [1, -1, 1.4142], [-1, -1, 1.4142],
    ];
    let bestIdx = startIdx, bestH = Math.hypot(gx - sx, gz - sz), expanded = 0;

    while (heapIdx.length > 0 && expanded < maxExpansions) {
      const curIdx = pop();
      if (this.aStarClosed[curIdx] === runId) continue;
      this.aStarClosed[curIdx] = runId;
      expanded++;
      if (curIdx === goalIdx) { bestIdx = curIdx; break; }

      const cx = curIdx % sw, cz = (curIdx / sw) | 0, curG = this.aStarG[curIdx];
      const curY = this.navHeight[curIdx], curSurf = this.surfaceMask[curIdx];
      for (let d = 0; d < 8; d++) {
        const dx = DIRS[d][0], dz = DIRS[d][1], nx = cx + dx, nz = cz + dz;
        if (nx < 1 || nz < 1 || nx >= sw - 1 || nz >= sd - 1) continue;
        const nIdx = nz * sw + nx;
        if (this.aStarClosed[nIdx] === runId || !this.navMask[nIdx]) continue;
        if (dx !== 0 && dz !== 0 && (!this.navMask[cz * sw + nx] || !this.navMask[nz * sw + cx])) continue;
        if (blockedTileKeys && nIdx !== goalIdx && blockedTileKeys.has(`${Math.round((nx + 0.5) * SUB_STEP)},${Math.round((nz + 0.5) * SUB_STEP)}`)) continue;
        if (Math.abs(this.navHeight[nIdx] - curY) > (curSurf || this.surfaceMask[nIdx] ? 0.62 : 0.44)) continue;

        const ng = curG + DIRS[d][2];
        if (this.aStarStamp[nIdx] !== runId || ng < this.aStarG[nIdx]) {
          this.aStarStamp[nIdx] = runId; this.aStarG[nIdx] = ng; this.aStarPrev[nIdx] = curIdx;
          const h = Math.hypot(gx - nx, gz - nz);
          if (h < bestH) { bestH = h; bestIdx = nIdx; }
          push(nIdx, ng + h * 1.08);
        }
      }
    }

    const raw: WorldPoint2D[] = [];
    for (let trace = bestIdx; trace !== -1 && trace !== startIdx; trace = this.aStarPrev[trace]) {
      raw.push({ x: ((trace % sw) + 0.5) * SUB_STEP, z: (((trace / sw) | 0) + 0.5) * SUB_STEP });
    }
    raw.reverse();
    if (raw.length === 0) return [];
    if (bestIdx === goalIdx && this.sweptSegmentClear(raw[raw.length - 1].x, raw[raw.length - 1].z, goalPt.x, goalPt.z, HERO_RADIUS)) {
      raw[raw.length - 1] = goalPt;
    }
    if (blockedTileKeys) return raw;

    const smooth: WorldPoint2D[] = [];
    let anchorX = startPt.x, anchorZ = startPt.z, i = 0;
    while (i < raw.length) {
      let farthest = i;
      for (let j = Math.min(raw.length - 1, i + 18); j > i; j--) {
        if (this.sweptSegmentClear(anchorX, anchorZ, raw[j].x, raw[j].z, HERO_NAV_RADIUS)) { farthest = j; break; }
      }
      smooth.push(raw[farthest]);
      anchorX = raw[farthest].x; anchorZ = raw[farthest].z;
      i = farthest + 1;
    }
    return smooth;
  }

  public checkLineOfSight(x0: number, z0: number, x1: number, z1: number, hazards?: GroundHazard[]): 'clear' | 'hindered' | 'blocked' {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    if (dist <= 1.2) return 'clear';
    const steps = Math.max(4, Math.ceil(dist * 3));
    const y0 = this.groundH(x0, z0) + 1.2, y1 = this.groundH(x1, z1) + 1.2;
    let hindered = false;

    for (let i = 1; i < steps; i++) {
      const t = i / steps, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
      if (hazards?.some((h) => h.kind === 'smoke' && Math.hypot(px - h.x, pz - h.z) <= 0.85)) return 'hindered';
      if (this.groundH(px, pz) > y0 + (y1 - y0) * t + 0.65) return 'blocked';
      const col = this.hitsSolidCollider(px, pz, 0.12);
      if (col) {
        const a = col.asset;
        if (a.startsWith('bldg_') || /wall|tower|cottage|tavern|smithy|pillar|chateau/.test(a)) return 'blocked';
        hindered = true;
      }
    }
    return hindered ? 'hindered' : 'clear';
  }
}

const physicsCache = new WeakMap<WorldZoneData, ZonePhysics>();
export function getZonePhysics(zone: WorldZoneData): ZonePhysics {
  let zp = physicsCache.get(zone);
  if (!zp) { zp = new ZonePhysics(zone); physicsCache.set(zone, zp); }
  return zp;
}
export function invalidateZonePhysics(zone: WorldZoneData): void { physicsCache.delete(zone); }
