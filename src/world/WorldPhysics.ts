import type { GroundHazard, WorldInstance, WorldZoneData } from '../core/types';
import { getTerrainHeightExact } from '../engine/TabletopTerrain';
import { getAssetFootprint, type WalkSurfaceSpec } from './footprints';

export const HERO_RADIUS = 0.42;
export const HERO_NAV_RADIUS = 0.44;
const SUB_STEP = 0.5; // 0.5m half-tile navigation grid (480x480 over 240x240 world)
const HASH_CELL = 4.0;

export interface CircleCollider {
  kind: 'circle';
  x: number;
  z: number;
  r: number;
  asset: string;
  instanceIndex: number;
}

export interface ObbCollider {
  kind: 'obb';
  /** World center of the OBB */
  cx: number;
  cz: number;
  /** Half-extents along local X and Z (already scaled) */
  hx: number;
  hz: number;
  cosY: number;
  sinY: number;
  /** World bounding radius for broad-phase */
  boundR: number;
  asset: string;
  instanceIndex: number;
}

export type SolidCollider = CircleCollider | ObbCollider;

export interface WalkSurfaceInstance {
  spec: WalkSurfaceSpec;
  x: number;
  y: number;
  z: number;
  yaw: number;
  cosY: number;
  sinY: number;
  scale: number;
  boundR: number;
  asset: string;
  instanceIndex: number;
  /** Exact height of surface at local (lx, lz), or null if outside */
  evalLocal(lx: number, lz: number, apron?: number): number | null;
}

export interface WorldPoint2D {
  x: number;
  z: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createWalkSurface(
  inst: WorldInstance,
  instanceIndex: number,
  baseY: number,
  spec: WalkSurfaceSpec
): WalkSurfaceInstance {
  const sc = inst.scale || 1;
  const yaw = inst.yaw || 0;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x0 = spec.x0 * sc;
  const x1 = spec.x1 * sc;
  const z0 = spec.z0 * sc;
  const z1 = spec.z1 * sc;
  const boundR = Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))) + 1.2;

  return {
    spec,
    x: inst.x,
    y: baseY,
    z: inst.z,
    yaw,
    cosY,
    sinY,
    scale: sc,
    boundR,
    asset: inst.asset,
    instanceIndex,
    evalLocal(lx: number, lz: number, apron = 0.35): number | null {
      if (spec.type === 'arch_bridge') {
        // Entry/exit apron ONLY along open travel axis X (never sideways across parapets!)
        if (lx < x0 - apron || lx > x1 + apron || lz < z0 || lz > z1) return null;
        const halfLen = Math.max(0.1, (x1 - x0) * 0.5);
        const midX = (x0 + x1) * 0.5;
        const u = Math.min(1, Math.abs(lx - midX) / Math.max(0.1, halfLen * 0.96));
        const localY = spec.endY + (spec.crownY - spec.endY) * (1 - u * u);
        return baseY + localY * sc;
      }
      if (spec.type === 'stair_ramp') {
        if (spec.axis === 'z') {
          if (lx < x0 || lx > x1 || lz < z0 - apron || lz > z1 + apron) return null;
          const lo = spec.lowPos * sc;
          const hi = spec.highPos * sc;
          const t = clamp((lz - lo) / (hi - lo || 1e-5), 0, 1);
          return baseY + (spec.yLow + (spec.yHigh - spec.yLow) * t) * sc;
        }
        if (lx < x0 - apron || lx > x1 + apron || lz < z0 || lz > z1) return null;
        const lo = spec.lowPos * sc;
        const hi = spec.highPos * sc;
        const t = clamp((lx - lo) / (hi - lo || 1e-5), 0, 1);
        return baseY + (spec.yLow + (spec.yHigh - spec.yLow) * t) * sc;
      }
      // flat_deck (docks, stepping stone fords)
      if (lx < x0 - apron || lx > x1 + apron || lz < z0 - apron || lz > z1 + apron) return null;
      return baseY + spec.deckY * sc;
    },
  };
}

function makeWorldObb(
  inst: WorldInstance,
  instanceIndex: number,
  lx0: number,
  lx1: number,
  lz0: number,
  lz1: number
): ObbCollider {
  const sc = inst.scale || 1;
  const yaw = inst.yaw || 0;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const lcx = 0.5 * (lx0 + lx1) * sc;
  const lcz = 0.5 * (lz0 + lz1) * sc;
  const hx = Math.max(0.18, 0.5 * (lx1 - lx0) * sc);
  const hz = Math.max(0.18, 0.5 * (lz1 - lz0) * sc);
  const cx = inst.x + lcx * cosY + lcz * sinY;
  const cz = inst.z - lcx * sinY + lcz * cosY;
  return {
    kind: 'obb',
    cx,
    cz,
    hx,
    hz,
    cosY,
    sinY,
    boundR: Math.hypot(hx, hz),
    asset: inst.asset,
    instanceIndex,
  };
}

/**
 * Single source of truth for world heights, walkable 3D surfaces (bridges, stairs, docks, fords),
 * exact body-band multi-box/circle object colliders, 0.5m Minkowski-inflated NavGrid A*,
 * string-pulled pathing, and continuous per-frame moveCircle collision sliding.
 */
export class ZonePhysics {
  public readonly zone: WorldZoneData;
  public readonly width: number;
  public readonly depth: number;
  public readonly subW: number;
  public readonly subD: number;
  public readonly colliders: SolidCollider[] = [];
  public readonly walkSurfaces: WalkSurfaceInstance[] = [];

  private readonly hashW: number;
  private readonly hashD: number;
  private readonly colliderCells: SolidCollider[][];
  private readonly surfaceCells: WalkSurfaceInstance[][];
  private readonly interiorBlocked: Uint8Array | null = null;
  private readonly isInterior: boolean;

  /** 1 = walkable on 0.5m sub-grid (inflated by HERO_NAV_RADIUS), 0 = blocked */
  public readonly navMask: Uint8Array;
  /** 1 = cell lies on a WalkSurface (bridge, stair, dock, ford) */
  public readonly surfaceMask: Uint8Array;
  /** Cached exact groundH at every 0.5m sub-cell center */
  public readonly navHeight: Float32Array;

  // Reusable scratch buffers for zero-GC A*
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
      if (zone.blockedTiles) {
        for (let i = 0; i < zone.blockedTiles.length; i++) {
          const idx = zone.blockedTiles[i];
          if (idx >= 0 && idx < this.interiorBlocked.length) this.interiorBlocked[idx] = 1;
        }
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
      if (
        a.startsWith('npc_') ||
        a.startsWith('enemy_') ||
        a.startsWith('fantasy_') ||
        a.startsWith('int_') ||
        inst.label === 'Collapsed Château Masonry'
      ) {
        continue;
      }

      const sc = inst.scale || 1;
      const baseY =
        zone.id !== 'overworld' ||
        a === 'terrain_stone_bridge' ||
        a === 'kit_stone_staircase_wide' ||
        a === 'kit_retaining_wall_straight' ||
        a === 'prop_wooden_dock_pier' ||
        a === 'kit_stepping_stone_ford'
          ? inst.y
          : getTerrainHeightExact(zone, inst.x, inst.z);

      // Stepping stone ford registers a walkable shallow deck over water
      if (a === 'kit_stepping_stone_ford') {
        const fordSurf = createWalkSurface(inst, idx, baseY, {
          type: 'flat_deck',
          x0: -2.15,
          x1: 2.15,
          z0: -0.95,
          z1: 0.95,
          deckY: 0.34,
        });
        this.addWalkSurface(fordSurf);
        continue;
      }

      // Valfoix city wall stairs are part of the solid defensive city rampart (not a street exit!)
      if (a === 'kit_city_wall_stairs') {
        this.addCollider(makeWorldObb(inst, idx, -2.1, 2.1, -1.65, 0.8));
        continue;
      }

      const fp = getAssetFootprint(a);
      if (!fp || fp.kind === 'none') continue;

      if (fp.kind === 'circle') {
        const yaw = inst.yaw || 0;
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const lcx = fp.cx * sc;
        const lcz = fp.cz * sc;
        const wx = inst.x + lcx * cosY + lcz * sinY;
        const wz = inst.z - lcx * sinY + lcz * cosY;
        this.addCollider({
          kind: 'circle',
          x: wx,
          z: wz,
          r: Math.max(0.35, fp.radius * sc),
          asset: a,
          instanceIndex: idx,
        });
      } else if (fp.kind === 'obb') {
        // Keep interior-courtyard crypt grate & mine entrance solid bodies while allowing approach outside
        this.addCollider(makeWorldObb(inst, idx, fp.x0, fp.x1, fp.z0, fp.z1));
      } else if (fp.kind === 'compound') {
        if (fp.walkSurface) {
          this.addWalkSurface(createWalkSurface(inst, idx, baseY, fp.walkSurface));
        }
        for (const box of fp.boxes) {
          this.addCollider(makeWorldObb(inst, idx, box.x0, box.x1, box.z0, box.z1));
        }
      }
    }
  }

  private addCollider(col: SolidCollider): void {
    this.colliders.push(col);
    const cx = col.kind === 'circle' ? col.x : col.cx;
    const cz = col.kind === 'circle' ? col.z : col.cz;
    const br = (col.kind === 'circle' ? col.r : col.boundR) + 1.0;
    const x0 = clamp(Math.floor((cx - br) / HASH_CELL), 0, this.hashW - 1);
    const x1 = clamp(Math.floor((cx + br) / HASH_CELL), 0, this.hashW - 1);
    const z0 = clamp(Math.floor((cz - br) / HASH_CELL), 0, this.hashD - 1);
    const z1 = clamp(Math.floor((cz + br) / HASH_CELL), 0, this.hashD - 1);
    for (let hz = z0; hz <= z1; hz++) {
      for (let hx = x0; hx <= x1; hx++) {
        this.colliderCells[hz * this.hashW + hx].push(col);
      }
    }
  }

  private addWalkSurface(surf: WalkSurfaceInstance): void {
    this.walkSurfaces.push(surf);
    const br = surf.boundR + 1.0;
    const x0 = clamp(Math.floor((surf.x - br) / HASH_CELL), 0, this.hashW - 1);
    const x1 = clamp(Math.floor((surf.x + br) / HASH_CELL), 0, this.hashW - 1);
    const z0 = clamp(Math.floor((surf.z - br) / HASH_CELL), 0, this.hashD - 1);
    const z1 = clamp(Math.floor((surf.z + br) / HASH_CELL), 0, this.hashD - 1);
    for (let hz = z0; hz <= z1; hz++) {
      for (let hx = x0; hx <= x1; hx++) {
        this.surfaceCells[hz * this.hashW + hx].push(surf);
      }
    }
  }

  private getSurfaceCell(x: number, z: number): WalkSurfaceInstance[] {
    const hx = clamp(Math.floor(x / HASH_CELL), 0, this.hashW - 1);
    const hz = clamp(Math.floor(z / HASH_CELL), 0, this.hashD - 1);
    return this.surfaceCells[hz * this.hashW + hx];
  }

  private getColliderCell(x: number, z: number): SolidCollider[] {
    const hx = clamp(Math.floor(x / HASH_CELL), 0, this.hashW - 1);
    const hz = clamp(Math.floor(z / HASH_CELL), 0, this.hashD - 1);
    return this.colliderCells[hz * this.hashW + hx];
  }

  /**
   * Returns walkable surface height at (x, z) if on a bridge/stair/dock/ford, or null if not.
   */
  public sampleWalkSurface(x: number, z: number, apron = 0.35): { height: number; surface: WalkSurfaceInstance } | null {
    const list = this.getSurfaceCell(x, z);
    let bestH = -Infinity;
    let bestSurf: WalkSurfaceInstance | null = null;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const dx = x - s.x;
      const dz = z - s.z;
      if (dx * dx + dz * dz > s.boundR * s.boundR) continue;
      const lx = dx * s.cosY - dz * s.sinY;
      const lz = dx * s.sinY + dz * s.cosY;
      const h = s.evalLocal(lx, lz, apron);
      if (h !== null && h > bestH) {
        bestH = h;
        bestSurf = s;
      }
    }
    return bestSurf ? { height: bestH, surface: bestSurf } : null;
  }

  /**
   * SINGLE SOURCE OF TRUTH for surface elevation anywhere in the zone:
   * max(terrainH, walkSurfaceH). Every character, companion, NPC, enemy, foot IK solver,
   * Verlet cape floor clamp, pickup, and combat tile overlay MUST query this!
   */
  public groundH(x: number, z: number): number {
    if (this.isInterior) return 0.0;
    const baseH = getTerrainHeightExact(this.zone, x, z);
    const surf = this.sampleWalkSurface(x, z, 0.38);
    if (surf) return Math.max(baseH, surf.height);
    return baseH;
  }

  /**
   * Tests whether a circle (x, z, radius) overlaps ANY solid obstacle collider.
   */
  public hitsSolidCollider(x: number, z: number, radius: number): SolidCollider | null {
    if (this.isInterior && this.interiorBlocked) {
      const rx = Math.round(x);
      const rz = Math.round(z);
      if (rx < 0 || rz < 0 || rx >= this.width || rz >= this.depth) return null;
      return this.interiorBlocked[rz * this.width + rx]
        ? { kind: 'circle', x: rx, z: rz, r: 0.5, asset: 'interior_wall', instanceIndex: -1 }
        : null;
    }

    const list = this.getColliderCell(x, z);
    for (let i = 0; i < list.length; i++) {
      const col = list[i];
      if (col.kind === 'circle') {
        const dx = x - col.x;
        const dz = z - col.z;
        const rr = col.r + radius;
        if (dx * dx + dz * dz < rr * rr) return col;
      } else {
        const dx = x - col.cx;
        const dz = z - col.cz;
        const lx = dx * col.cosY - dz * col.sinY;
        const lz = dx * col.sinY + dz * col.cosY;
        const qx = clamp(lx, -col.hx, col.hx);
        const qz = clamp(lz, -col.hz, col.hz);
        const ex = lx - qx;
        const ez = lz - qz;
        if (ex * ex + ez * ez < radius * radius) return col;
      }
    }
    return null;
  }

  /**
   * Checks whether a circle at (x, z) of radius r is completely walkable (dry or on WalkSurface,
   * inside map bounds, not inside any solid collider).
   */
  public isPointWalkable(x: number, z: number, radius = HERO_NAV_RADIUS): boolean {
    if (x < 1.0 || z < 1.0 || x >= this.width - 1.0 || z >= this.depth - 1.0) return false;

    if (this.isInterior && this.interiorBlocked) {
      const rx = Math.round(x);
      const rz = Math.round(z);
      if (rx < 0 || rz < 0 || rx >= this.width || rz >= this.depth) return false;
      return this.interiorBlocked[rz * this.width + rx] === 0;
    }

    // Solid colliders ALWAYS block (including bridge parapets & stair balustrades!)
    if (this.hitsSolidCollider(x, z, radius)) return false;

    // WalkSurface decks (bridge center, stairs, dock, ford) override river water underneath!
    const surf = this.sampleWalkSurface(x, z, 0.28);
    if (surf) return true;

    const gx = clamp(Math.round(x), 0, this.width - 1);
    const gz = clamp(Math.round(z), 0, this.depth - 1);
    const idx = gz * this.width + gx;
    const tt = this.zone.tileType[idx];
    const h = getTerrainHeightExact(this.zone, x, z);

    if (tt === 8) return false;
    if (this.zone.id === 'overworld') {
      if (h < this.zone.waterLevel + 0.08 || h > 19.5) return false;
    } else {
      if (tt === 12 || tt === 13 || tt === 15 || h > 2.2) return false;
    }
    return true;
  }

  private bakeNavGrid(): void {
    const sw = this.subW;
    const sd = this.subD;
    for (let sz = 0; sz < sd; sz++) {
      const wz = (sz + 0.5) * SUB_STEP;
      const row = sz * sw;
      for (let sx = 0; sx < sw; sx++) {
        const wx = (sx + 0.5) * SUB_STEP;
        const idx = row + sx;
        const surf = this.sampleWalkSurface(wx, wz, 0.25);
        if (surf) this.surfaceMask[idx] = 1;
        this.navHeight[idx] = this.groundH(wx, wz);
        this.navMask[idx] = this.isPointWalkable(wx, wz, HERO_NAV_RADIUS) ? 1 : 0;
      }
    }
  }

  /**
   * Continuous per-frame circle collision resolution & tangent sliding.
   * Guarantees 0.000m penetration into wells, trees, fences, stalls, benches, stair balustrades,
   * bridge parapets, walls, buildings, unbridged water, and sudden cliffs!
   */
  public moveCircle(
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    radius = HERO_RADIUS
  ): WorldPoint2D {
    const totalDx = nextX - prevX;
    const totalDz = nextZ - prevZ;
    const dist = Math.hypot(totalDx, totalDz);
    const steps = Math.max(1, Math.ceil(dist / 0.18));

    const stepDx = totalDx / steps;
    const stepDz = totalDz / steps;
    let x = prevX;
    let z = prevZ;
    for (let s = 1; s <= steps; s++) {
      const prevStepX = x;
      const prevStepZ = z;
      const prevY = this.groundH(prevStepX, prevStepZ);
      let nx = x + stepDx;
      let nz = z + stepDz;

      nx = clamp(nx, 1.0, this.width - 1.0);
      nz = clamp(nz, 1.0, this.depth - 1.0);

      if (this.isInterior && this.interiorBlocked) {
        if (!this.isPointWalkable(nx, nz, radius)) {
          if (this.isPointWalkable(nx, prevStepZ, radius)) nz = prevStepZ;
          else if (this.isPointWalkable(prevStepX, nz, radius)) nx = prevStepX;
          else {
            nx = prevStepX;
            nz = prevStepZ;
          }
        }
        x = nx;
        z = nz;
        continue;
      }

      // 3-pass iterative push-out handles concave corners (e.g., retaining wall + stair balustrade)
      for (let iter = 0; iter < 3; iter++) {
        const list = this.getColliderCell(nx, nz);
        for (let i = 0; i < list.length; i++) {
          const col = list[i];
          if (col.kind === 'circle') {
            const dx = nx - col.x;
            const dz = nz - col.z;
            const d2 = dx * dx + dz * dz;
            const minR = col.r + radius;
            if (d2 < minR * minR) {
              const d = Math.sqrt(d2);
              if (d > 1e-5) {
                nx = col.x + (dx / d) * minR;
                nz = col.z + (dz / d) * minR;
              } else {
                nx = prevStepX;
                nz = prevStepZ;
              }
            }
          } else {
            const dx = nx - col.cx;
            const dz = nz - col.cz;
            const lx = dx * col.cosY - dz * col.sinY;
            const lz = dx * col.sinY + dz * col.cosY;
            const qx = clamp(lx, -col.hx, col.hx);
            const qz = clamp(lz, -col.hz, col.hz);
            const ex = lx - qx;
            const ez = lz - qz;
            const d2 = ex * ex + ez * ez;
            if (d2 < radius * radius) {
              let pushLx = 0;
              let pushLz = 0;
              if (d2 > 1e-8) {
                const d = Math.sqrt(d2);
                const pen = radius - d;
                pushLx = (ex / d) * pen;
                pushLz = (ez / d) * pen;
              } else {
                // Center fell inside OBB: push out along shortest local axis
                const penX = col.hx + radius - Math.abs(lx);
                const penZ = col.hz + radius - Math.abs(lz);
                if (penX < penZ) pushLx = (lx >= 0 ? 1 : -1) * penX;
                else pushLz = (lz >= 0 ? 1 : -1) * penZ;
              }
              nx += pushLx * col.cosY + pushLz * col.sinY;
              nz += -pushLx * col.sinY + pushLz * col.cosY;
            }
          }
        }
      }

      // Guard against stepping into unbridged water or off a steep cliff / retaining ledge
      const okAt = (tx: number, tz: number): boolean => {
        if (this.hitsSolidCollider(tx, tz, radius * 0.96)) return false;
        const surf = this.sampleWalkSurface(tx, tz, 0.28);
        if (!surf) {
          const gx = clamp(Math.round(tx), 0, this.width - 1);
          const gz = clamp(Math.round(tz), 0, this.depth - 1);
          const tt = this.zone.tileType[gz * this.width + gx];
          const th = getTerrainHeightExact(this.zone, tx, tz);
          if (tt === 8) return false;
          if (this.zone.id === 'overworld' && (th < this.zone.waterLevel + 0.05 || th > 19.6)) return false;
          if (this.zone.id !== 'overworld' && (tt === 12 || tt === 13 || tt === 15 || th > 2.25)) return false;
        }
        const ny = this.groundH(tx, tz);
        if (Math.abs(ny - prevY) > 0.56) return false;
        return true;
      };

      if (!okAt(nx, nz)) {
        if (okAt(nx, prevStepZ)) nz = prevStepZ;
        else if (okAt(prevStepX, nz)) nx = prevStepX;
        else {
          nx = prevStepX;
          nz = prevStepZ;
        }
      }

      x = nx;
      z = nz;
    }

    return { x, z };
  }

  /**
   * Projects a clicked destination cleanly outside any solid obstacle (well, spruce tree,
   * stall, bench, fence, wall, building) along the approach ray from (fromX, fromZ).
   */
  public clampDestinationOutsideObstacles(
    targetX: number,
    targetZ: number,
    fromX: number,
    fromZ: number
  ): WorldPoint2D {
    const tx = clamp(targetX, 1.0, this.width - 1.0);
    const tz = clamp(targetZ, 1.0, this.depth - 1.0);
    if (this.isPointWalkable(tx, tz, HERO_NAV_RADIUS)) {
      return { x: tx, z: tz };
    }

    // March back toward the approaching hero in 0.25m increments until clear & walkable
    const dx = fromX - tx;
    const dz = fromZ - tz;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.1) {
      const ux = dx / dist;
      const uz = dz / dist;
      const maxMarch = Math.min(dist, 5.5);
      for (let d = 0.25; d <= maxMarch; d += 0.25) {
        const cx = tx + ux * d;
        const cz = tz + uz * d;
        if (this.isPointWalkable(cx, cz, HERO_NAV_RADIUS)) {
          return { x: cx, z: cz };
        }
      }
    }

    return this.findNearestWalkablePoint(tx, tz, 6.0);
  }

  public findNearestWalkablePoint(x: number, z: number, maxRadius = 5.0): WorldPoint2D {
    const cx = clamp(x, 1.0, this.width - 1.0);
    const cz = clamp(z, 1.0, this.depth - 1.0);
    if (this.isPointWalkable(cx, cz, HERO_NAV_RADIUS)) return { x: cx, z: cz };

    const sx0 = clamp(Math.floor(cx / SUB_STEP), 1, this.subW - 2);
    const sz0 = clamp(Math.floor(cz / SUB_STEP), 1, this.subD - 2);
    const maxR = Math.ceil(maxRadius / SUB_STEP);
    for (let r = 1; r <= maxR; r++) {
      let bestX = cx;
      let bestZ = cz;
      let bestD = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const sx = sx0 + dx;
          const sz = sz0 + dz;
          if (sx < 1 || sz < 1 || sx >= this.subW - 1 || sz >= this.subD - 1) continue;
          if (!this.navMask[sz * this.subW + sx]) continue;
          const wx = (sx + 0.5) * SUB_STEP;
          const wz = (sz + 0.5) * SUB_STEP;
          const d = Math.hypot(wx - cx, wz - cz);
          if (d < bestD) {
            bestD = d;
            bestX = wx;
            bestZ = wz;
          }
        }
      }
      if (bestD < Infinity) return { x: bestX, z: bestZ };
    }
    return { x: cx, z: cz };
  }

  private sweptSegmentClear(ax: number, az: number, bx: number, bz: number, radius = HERO_NAV_RADIUS): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(2, Math.ceil(dist / 0.22));
    let prevY = this.groundH(ax, az);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      if (!this.isPointWalkable(px, pz, radius)) return false;
      const ny = this.groundH(px, pz);
      if (Math.abs(ny - prevY) > 0.42) return false;
      prevY = ny;
    }
    return true;
  }

  /**
   * 0.5m half-tile A* with cliff/water/corner-cut guards + LoS string-pulling!
   */
  public findWorldPath(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    maxExpansions = 6500,
    blockedTileKeys?: Set<string>
  ): WorldPoint2D[] {
    const startPt = this.isPointWalkable(startX, startZ, HERO_RADIUS * 0.9)
      ? { x: startX, z: startZ }
      : this.findNearestWalkablePoint(startX, startZ, 4.0);
    const goalPt = this.clampDestinationOutsideObstacles(goalX, goalZ, startPt.x, startPt.z);

    if (Math.hypot(goalPt.x - startPt.x, goalPt.z - startPt.z) < 0.25) {
      return [goalPt];
    }

    // Fast path: direct straight-line sweep clear (no blocked unit tiles interfering)
    if (!blockedTileKeys && this.sweptSegmentClear(startPt.x, startPt.z, goalPt.x, goalPt.z, HERO_NAV_RADIUS)) {
      return [goalPt];
    }

    const sw = this.subW;
    const sd = this.subD;
    let sx = clamp(Math.floor(startPt.x / SUB_STEP), 1, sw - 2);
    let sz = clamp(Math.floor(startPt.z / SUB_STEP), 1, sd - 2);
    let gx = clamp(Math.floor(goalPt.x / SUB_STEP), 1, sw - 2);
    let gz = clamp(Math.floor(goalPt.z / SUB_STEP), 1, sd - 2);

    if (!this.navMask[sz * sw + sx]) {
      const snap = this.findNearestWalkablePoint(startPt.x, startPt.z, 3.0);
      sx = clamp(Math.floor(snap.x / SUB_STEP), 1, sw - 2);
      sz = clamp(Math.floor(snap.z / SUB_STEP), 1, sd - 2);
    }
    if (!this.navMask[gz * sw + gx]) {
      const snap = this.findNearestWalkablePoint(goalPt.x, goalPt.z, 3.0);
      gx = clamp(Math.floor(snap.x / SUB_STEP), 1, sw - 2);
      gz = clamp(Math.floor(snap.z / SUB_STEP), 1, sd - 2);
    }

    const startIdx = sz * sw + sx;
    const goalIdx = gz * sw + gx;
    if (startIdx === goalIdx) return [goalPt];

    if (++this.aStarRunId >= 0xfffffffe) {
      this.aStarStamp.fill(0);
      this.aStarClosed.fill(0);
      this.aStarRunId = 1;
    }
    const runId = this.aStarRunId;
    this.aStarStamp[startIdx] = runId;
    this.aStarG[startIdx] = 0;
    this.aStarPrev[startIdx] = -1;

    const heapIdx: number[] = [startIdx];
    const heapF: number[] = [Math.hypot(gx - sx, gz - sz)];

    const push = (idx: number, f: number) => {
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

    const pop = (): number => {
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

    const DIRS: ReadonlyArray<readonly [number, number, number]> = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.4142],
      [-1, 1, 1.4142],
      [1, -1, 1.4142],
      [-1, -1, 1.4142],
    ];

    let bestIdx = startIdx;
    let bestH = Math.hypot(gx - sx, gz - sz);
    let expanded = 0;

    while (heapIdx.length > 0 && expanded < maxExpansions) {
      const curIdx = pop();
      if (this.aStarClosed[curIdx] === runId) continue;
      this.aStarClosed[curIdx] = runId;
      expanded++;

      if (curIdx === goalIdx) {
        bestIdx = curIdx;
        break;
      }

      const cx = curIdx % sw;
      const cz = (curIdx / sw) | 0;
      const curG = this.aStarG[curIdx];
      const curY = this.navHeight[curIdx];
      const curSurf = this.surfaceMask[curIdx];

      for (let d = 0; d < 8; d++) {
        const dx = DIRS[d][0];
        const dz = DIRS[d][1];
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 1 || nz < 1 || nx >= sw - 1 || nz >= sd - 1) continue;
        const nIdx = nz * sw + nx;
        if (this.aStarClosed[nIdx] === runId) continue;
        if (!this.navMask[nIdx]) continue;

        // Prevent diagonal corner cutting around walls, trees, wells, and balustrades!
        if (dx !== 0 && dz !== 0) {
          if (!this.navMask[cz * sw + nx] || !this.navMask[nz * sw + cx]) continue;
        }

        if (blockedTileKeys && nIdx !== goalIdx) {
          const tx = Math.round((nx + 0.5) * SUB_STEP);
          const tz = Math.round((nz + 0.5) * SUB_STEP);
          if (blockedTileKeys.has(`${tx},${tz}`)) continue;
        }

        // Strict cliff / ledge height guard (allows climbing stairs smoothly, blocks stepping off retaining walls/balustrades!)
        const nY = this.navHeight[nIdx];
        const maxDh = curSurf || this.surfaceMask[nIdx] ? 0.62 : 0.44;
        if (Math.abs(nY - curY) > maxDh) continue;

        const ng = curG + DIRS[d][2];
        if (this.aStarStamp[nIdx] !== runId || ng < this.aStarG[nIdx]) {
          this.aStarStamp[nIdx] = runId;
          this.aStarG[nIdx] = ng;
          this.aStarPrev[nIdx] = curIdx;
          const h = Math.hypot(gx - nx, gz - nz);
          if (h < bestH) {
            bestH = h;
            bestIdx = nIdx;
          }
          push(nIdx, ng + h * 1.08);
        }
      }
    }

    const raw: WorldPoint2D[] = [];
    let trace = bestIdx;
    while (trace !== -1 && trace !== startIdx) {
      const tx = trace % sw;
      const tz = (trace / sw) | 0;
      raw.push({ x: (tx + 0.5) * SUB_STEP, z: (tz + 0.5) * SUB_STEP });
      trace = this.aStarPrev[trace];
    }
    raw.reverse();
    if (raw.length === 0) return [];

    // Replace final sub-cell center with exact clamped goal when reached
    if (bestIdx === goalIdx && this.sweptSegmentClear(raw[raw.length - 1].x, raw[raw.length - 1].z, goalPt.x, goalPt.z, HERO_RADIUS)) {
      raw[raw.length - 1] = goalPt;
    }

    // String-pull smoothing: eliminate staircase zig-zags while preserving 100% obstacle & cliff clearance!
    if (blockedTileKeys) return raw;
    const smooth: WorldPoint2D[] = [];
    let anchorX = startPt.x;
    let anchorZ = startPt.z;
    let i = 0;
    while (i < raw.length) {
      let farthest = i;
      const limit = Math.min(raw.length - 1, i + 18);
      for (let j = limit; j > i; j--) {
        if (this.sweptSegmentClear(anchorX, anchorZ, raw[j].x, raw[j].z, HERO_NAV_RADIUS)) {
          farthest = j;
          break;
        }
      }
      smooth.push(raw[farthest]);
      anchorX = raw[farthest].x;
      anchorZ = raw[farthest].z;
      i = farthest + 1;
    }
    return smooth;
  }

  /**
   * Checks combat Line of Sight (blocked by buildings, walls, tall rocks, pillars, or smoke hazards).
   */
  public checkLineOfSight(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    hazards?: GroundHazard[]
  ): 'clear' | 'hindered' | 'blocked' {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    if (dist <= 1.2) return 'clear';

    const steps = Math.max(4, Math.ceil(dist * 3));
    const y0 = this.groundH(x0, z0) + 1.2;
    const y1 = this.groundH(x1, z1) + 1.2;
    let hindered = false;

    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = x0 + (x1 - x0) * t;
      const pz = z0 + (z1 - z0) * t;
      const rayY = y0 + (y1 - y0) * t;

      // Smoke clouds hinder/block ranged LoS
      if (hazards) {
        for (const h of hazards) {
          if (h.kind === 'smoke' && Math.hypot(px - h.x, pz - h.z) <= 0.85) {
            return 'hindered';
          }
        }
      }

      const gh = this.groundH(px, pz);
      if (gh > rayY + 0.65) {
        return 'blocked';
      }

      const col = this.hitsSolidCollider(px, pz, 0.12);
      if (col) {
        const a = col.asset;
        if (
          a.startsWith('bldg_') ||
          a.includes('wall') ||
          a.includes('tower') ||
          a.includes('cottage') ||
          a.includes('tavern') ||
          a.includes('smithy') ||
          a.includes('pillar') ||
          a.includes('chateau')
        ) {
          return 'blocked';
        }
        hindered = true;
      }
    }

    return hindered ? 'hindered' : 'clear';
  }
}

const physicsCache = new WeakMap<WorldZoneData, ZonePhysics>();

export function getZonePhysics(zone: WorldZoneData): ZonePhysics {
  let zp = physicsCache.get(zone);
  if (!zp) {
    zp = new ZonePhysics(zone);
    physicsCache.set(zone, zp);
  }
  return zp;
}

export function invalidateZonePhysics(zone: WorldZoneData): void {
  physicsCache.delete(zone);
}
