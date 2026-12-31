import type { GroundHazard, WorldInstance, WorldZoneData } from '../core/types';
import { bakeChunkProceduralRockMask, cloneCliffPresetParams, getCliffSettingsSignature, type CliffPhysicsConfig } from '../engine/ProceduralCliffBuilder';
import { getTerrainHeightExact } from '../engine/TabletopTerrain';
import { getAssetFootprint, type WalkSurfaceSpec } from './footprints';
import { ensureZoneTerrainUnpacked } from './worldMath';

let activeCliffPhysicsCfg: CliffPhysicsConfig = { preset: 'auto_regional', params: cloneCliffPresetParams('auto_regional'), rockStyle: 'classic', mountainMode: 'style' };
let activeCliffPhysicsSig = getCliffSettingsSignature(activeCliffPhysicsCfg.preset, activeCliffPhysicsCfg.params, activeCliffPhysicsCfg.rockStyle, activeCliffPhysicsCfg.mountainMode);
const liveOverworldPhysics = new Set<ZonePhysics>();
export function setActiveCliffPhysicsConfig(cfg: CliffPhysicsConfig): void {
  const sig = getCliffSettingsSignature(cfg.preset, cfg.params, cfg.rockStyle, cfg.mountainMode);
  if (sig === activeCliffPhysicsSig) return;
  activeCliffPhysicsCfg = { preset: cfg.preset, params: { ...cfg.params }, rockStyle: cfg.rockStyle, mountainMode: cfg.mountainMode };
  activeCliffPhysicsSig = sig;
  for (const zp of liveOverworldPhysics) zp.resetCliffNav();
}

export const HERO_RADIUS = 0.42, HERO_NAV_RADIUS = 0.44, TILE_NAV_RADIUS = 0.36;
export const MAX_WALKABLE_TERRAIN_SLOPE = 0.56, MAX_WALKABLE_ROCK_SLOPE = 0.46;
const HASH_CELL = 4.0;
export interface CircleCollider { kind: 'circle'; x: number; z: number; r: number; asset: string; instanceIndex: number; }
export interface ObbCollider { kind: 'obb'; cx: number; cz: number; hx: number; hz: number; cosY: number; sinY: number; boundR: number; asset: string; instanceIndex: number; }
export type SolidCollider = CircleCollider | ObbCollider;
export interface WalkSurfaceInstance {
  spec: WalkSurfaceSpec; x: number; y: number; z: number; yaw: number; cosY: number; sinY: number; scale: number; boundR: number; asset: string; instanceIndex: number;
  evalLocal(lx: number, lz: number, apron?: number): number | null;
}
export interface WorldPoint2D { x: number; z: number; }
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const SQRT2 = Math.SQRT2, DIAG_EXTRA = SQRT2 - 1, TURN_PENALTY = 0.045, SHARP_TURN_EXTRA = 0.025;
const ASTAR_DIRS: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQRT2], [-1, 1, SQRT2], [1, -1, SQRT2], [-1, -1, SQRT2]];
const STEP_DIR_LUT = [7, 3, 6, 1, -1, 0, 5, 2, 4];
const turnRemH = (dir: number, rx: number, rz: number): number => {
  const ax = Math.abs(rx), az = Math.abs(rz); if (!ax && !az) return 0;
  const sx = Math.sign(rx), sz = Math.sign(rz), [dx, dz] = ASTAR_DIRS[dir];
  if (dx === sx && dz === sz && (!ax || !az || ax === az)) return 0;
  return (ax && az && dx === sx && dz === sz) || (ax > az && dx === sx && !dz) || (az > ax && !dx && dz === sz) ? TURN_PENALTY : TURN_PENALTY + SHARP_TURN_EXTRA;
};
const EXPLICIT_Y_ASSETS = new Set([
  'kit_stone_staircase_wide', 'kit_retaining_wall_straight', 'terrain_stone_bridge', 'terrain_river_rowboat',
  'prop_wooden_dock_pier', 'terrain_watermill', 'kit_mill_waterfall_weir', 'kit_river_cascade_falls',
  'kit_stepping_stone_ford', 'foliage_river_reeds_lilies', 'terrain_mine_entrance', 'prop_mine_rail_track',
  'dng_mine_rail_curve_switch', 'kit_timber_trestle_bridge', 'kit_stone_millrace_flume',
  'kit_granary_cellar_portal', 'kit_city_watergate_arch', 'kit_river_quay_wall', 'kit_thermal_stepped_pool',
  'kit_canyon_natural_arch_bridge', 'kit_cliff_ledge_terrace', 'kit_cliff_stone_steps', 'kit_chasm_stone_bridge',
  'kit_mine_trestle_chute', 'kit_wooden_cliff_ladder', 'kit_cliff_wall_tall_a', 'kit_cliff_wall_tall_b',
  'kit_cliff_crag_buttress', 'kit_cliff_overhang_alcove', 'terrain_watchtower',
]);
const TREE_SNAP_ASSETS = new Set(['terrain_pine_cluster', 'terrain_autumn_birch', 'terrain_oak_wheat', 'kit_weeping_willow_tree']);

export function computeSnappedY(zone: WorldZoneData, inst: WorldInstance): number {
  ensureZoneTerrainUnpacked(zone);
  const a = inst.asset, keepExplicitY = zone.id !== 'overworld' || (a === 'npc_city_guard' && (inst.label || '').includes('Rampart')) || EXPLICIT_Y_ASSETS.has(a);
  let snappedY = keepExplicitY ? inst.y : getTerrainHeightExact(zone, inst.x, inst.z);
  if (keepExplicitY || a === 'prop_campfire_traveler') return snappedY;
  const sc = inst.scale || 1; let sr = 0, sinkExtra = 0, maxSink = 0, baseEmbed = 0;
  if (a === 'terrain_cliff_arch') { sr = 1.95 * sc; sinkExtra = 0.18; maxSink = 2.6; baseEmbed = 0.05; }
  else if (a === 'kit_limestone_cliff_face' || a === 'kit_limestone_cave_den') { sr = 2.05 * sc; sinkExtra = 0.12; maxSink = 2.5; baseEmbed = 0.06; }
  else if (a === 'kit_cliff_crypt_grate') { sr = 1.85 * sc; sinkExtra = 0.14; maxSink = 1.8; }
  else if (a === 'kit_retaining_wall_curved') { sr = 2.0 * sc; sinkExtra = 0.14; maxSink = 1.8; }
  else if (a === 'terrain_boulder_outcrop' || a.startsWith('rock_')) { sr = 1.55 * sc; sinkExtra = 0.16; maxSink = 2.4; baseEmbed = 0.04; }
  else if (a === 'prop_fallen_log_stump') { sr = 1.15 * sc; sinkExtra = 0.10; maxSink = 1.4; baseEmbed = 0.03; }
  else if (a === 'prop_laundry_garden_patch' || a === 'kit_wheat_field_patch') { sr = 1.85 * sc; sinkExtra = 0.08; maxSink = 1.1; }
  else if (a.startsWith('foliage_') || a === 'prop_wildflower_bush_cluster') { sr = 0.72 * sc; sinkExtra = 0.08; maxSink = 0.95; baseEmbed = 0.03; }
  else if (a.startsWith('tree_') || TREE_SNAP_ASSETS.has(a)) { sr = 0.80 * sc; sinkExtra = 0.10; maxSink = 1.15; baseEmbed = 0.06; }
  else if (a.startsWith('prop_') || a === 'terrain_stone_shrine_wayside' || a === 'terrain_camp_tent' || a === 'terrain_standing_stone') { sr = 0.95 * sc; sinkExtra = 0.06; maxSink = 0.65; }
  if (sr > 0) {
    const d = sr * 0.7071, minN = Math.min(getTerrainHeightExact(zone, inst.x - sr, inst.z), getTerrainHeightExact(zone, inst.x + sr, inst.z), getTerrainHeightExact(zone, inst.x, inst.z - sr), getTerrainHeightExact(zone, inst.x, inst.z + sr), getTerrainHeightExact(zone, inst.x - d, inst.z - d), getTerrainHeightExact(zone, inst.x + d, inst.z - d), getTerrainHeightExact(zone, inst.x - d, inst.z + d), getTerrainHeightExact(zone, inst.x + d, inst.z + d));
    const drop = Math.max(0, snappedY - minN); snappedY -= Math.min(maxSink, drop + (drop > 0.08 ? sinkExtra : baseEmbed));
  }
  return snappedY;
}
function createWalkSurface(inst: WorldInstance, instanceIndex: number, baseY: number, spec: WalkSurfaceSpec): WalkSurfaceInstance {
  const sc = inst.scale || 1, yaw = inst.yaw || 0, cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  if (spec.type === 'pyramid_dais') {
    const outer = spec.outerHalf * sc, deck = spec.deckHalf * sc, rise = spec.deckY * sc, boundR = Math.hypot(outer, outer) + 1.2;
    return { spec, x: inst.x, y: baseY, z: inst.z, yaw, cosY, sinY, scale: sc, boundR, asset: inst.asset, instanceIndex,
      evalLocal(lx: number, lz: number, apron = 0.35): number | null { const m = Math.max(Math.abs(lx), Math.abs(lz)); return m > outer + apron ? null : m <= deck ? baseY + rise : baseY + clamp((outer - m) / Math.max(0.05, outer - deck), 0, 1) * rise; } };
  }
  const x0 = spec.x0 * sc, x1 = spec.x1 * sc, z0 = spec.z0 * sc, z1 = spec.z1 * sc, boundR = Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))) + 1.2;
  return { spec, x: inst.x, y: baseY, z: inst.z, yaw, cosY, sinY, scale: sc, boundR, asset: inst.asset, instanceIndex,
    evalLocal(lx: number, lz: number, apron = 0.35): number | null {
      if (spec.type === 'arch_bridge') { if (lx < x0 - apron || lx > x1 + apron || lz < z0 || lz > z1) return null; const u = Math.min(1, Math.abs(lx - (x0 + x1) * 0.5) / Math.max(0.1, Math.max(0.1, (x1 - x0) * 0.5) * 0.96)); return baseY + (spec.endY + (spec.crownY - spec.endY) * (1 - u * u)) * sc; }
      if (spec.type === 'stair_ramp') {
        if (spec.axis === 'z') return lx < x0 || lx > x1 || lz < z0 - apron || lz > z1 + apron ? null : baseY + (spec.yLow + (spec.yHigh - spec.yLow) * clamp((lz - spec.lowPos * sc) / ((spec.highPos - spec.lowPos) * sc || 1e-5), 0, 1)) * sc;
        return lx < x0 - apron || lx > x1 + apron || lz < z0 || lz > z1 ? null : baseY + (spec.yLow + (spec.yHigh - spec.yLow) * clamp((lx - spec.lowPos * sc) / ((spec.highPos - spec.lowPos) * sc || 1e-5), 0, 1)) * sc;
      }
      return lx < x0 - apron || lx > x1 + apron || lz < z0 - apron || lz > z1 + apron ? null : baseY + spec.deckY * sc;
    } };
}

function makeWorldObb(inst: WorldInstance, instanceIndex: number, lx0: number, lx1: number, lz0: number, lz1: number): ObbCollider {
  const sc = inst.scale || 1, yaw = inst.yaw || 0, cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const lcx = 0.5 * (lx0 + lx1) * sc, lcz = 0.5 * (lz0 + lz1) * sc, hx = Math.max(0.18, 0.5 * (lx1 - lx0) * sc), hz = Math.max(0.18, 0.5 * (lz1 - lz0) * sc);
  return { kind: 'obb', cx: inst.x + lcx * cosY + lcz * sinY, cz: inst.z - lcx * sinY + lcz * cosY, hx, hz, cosY, sinY, boundR: Math.hypot(hx, hz), asset: inst.asset, instanceIndex };
}

export class ZonePhysics {
  public readonly zone: WorldZoneData; public readonly width: number; public readonly depth: number;
  public readonly colliders: SolidCollider[] = []; public readonly walkSurfaces: WalkSurfaceInstance[] = [];
  public readonly navMask: Uint8Array; public readonly surfaceMask: Uint8Array; public readonly navHeight: Float32Array;
  public readonly cliffSubMask: Uint8Array | null; private readonly subW: number; private readonly subD: number;
  private readonly stepMask: Uint8Array; private readonly bakedStepChunks: Uint8Array;
  private readonly hashW: number; private readonly hashD: number;
  private readonly colliderCells: SolidCollider[][]; private readonly surfaceCells: WalkSurfaceInstance[][];
  private readonly interiorBlocked: Uint8Array | null = null; private readonly isInterior: boolean;
  private readonly navChunkSize = 64; private readonly navChunkW: number; private readonly navChunkD: number; private readonly bakedChunks: Uint8Array;
  private aStarG: Float32Array | null = null; private aStarPrev: Int32Array | null = null; private aStarDir: Int8Array | null = null; private aStarStamp: Uint32Array | null = null; private aStarClosed: Uint32Array | null = null; private aStarRunId = 1;
  private readonly heapIdx: number[] = []; private readonly heapF: number[] = [];
  constructor(zone: WorldZoneData) {
    ensureZoneTerrainUnpacked(zone);
    this.zone = zone; this.width = zone.width; this.depth = zone.depth;
    this.subW = this.width * 2; this.subD = this.depth * 2;
    this.cliffSubMask = zone.id === 'overworld' ? new Uint8Array(this.subW * this.subD) : null;
    if (this.cliffSubMask) liveOverworldPhysics.add(this);
    this.isInterior = typeof zone.id === 'string' && zone.id.startsWith('int_bldg_');
    this.hashW = Math.ceil(this.width / HASH_CELL) + 1; this.hashD = Math.ceil(this.depth / HASH_CELL) + 1;
    const nHash = this.hashW * this.hashD, totalTiles = this.width * this.depth;
    this.colliderCells = Array.from({ length: nHash }, () => []); this.surfaceCells = Array.from({ length: nHash }, () => []);
    if (this.isInterior) {
      this.interiorBlocked = new Uint8Array(totalTiles);
      for (const idx of zone.blockedTiles ?? []) if (idx >= 0 && idx < this.interiorBlocked.length) this.interiorBlocked[idx] = 1;
    } else this.registerWorldInstances();
    this.navMask = new Uint8Array(totalTiles); this.surfaceMask = new Uint8Array(totalTiles); this.navHeight = new Float32Array(totalTiles);
    this.stepMask = new Uint8Array(totalTiles);
    this.navChunkW = Math.ceil(this.width / this.navChunkSize); this.navChunkD = Math.ceil(this.depth / this.navChunkSize);
    this.bakedChunks = new Uint8Array(this.navChunkW * this.navChunkD);
    this.bakedStepChunks = new Uint8Array(this.navChunkW * this.navChunkD);
    if (this.width <= 160 && this.depth <= 160) {
      for (let cz = 0; cz < this.navChunkD; cz++) for (let cx = 0; cx < this.navChunkW; cx++) this.bakeNavChunk(cx, cz);
    }
  }
  private registerWorldInstances(): void {
    const zone = this.zone;
    for (let idx = 0; idx < zone.instances.length; idx++) {
      const inst = zone.instances[idx], a = inst.asset;
      if (a.startsWith('npc_') || a.startsWith('enemy_') || a.startsWith('animal_') || a.startsWith('fantasy_') || a.startsWith('int_') || inst.label === 'Collapsed Château Masonry') continue;
      const sc = inst.scale || 1, baseY = EXPLICIT_Y_ASSETS.has(a) || zone.id !== 'overworld' ? inst.y : getTerrainHeightExact(zone, inst.x, inst.z);
      if (a === 'kit_stepping_stone_ford') { this.addWalkSurface(createWalkSurface(inst, idx, baseY, { type: 'flat_deck', x0: -2.15, x1: 2.15, z0: -0.95, z1: 0.95, deckY: 0.34 })); continue; }
      if (a === 'kit_city_wall_stairs') { this.addCollider(makeWorldObb(inst, idx, -2.1, 2.1, -1.65, 0.8)); continue; }
      const fp = getAssetFootprint(a);
      if (!fp || fp.kind === 'none') continue;
      if (fp.kind === 'circle') {
        const cosY = Math.cos(inst.yaw || 0), sinY = Math.sin(inst.yaw || 0), lcx = fp.cx * sc, lcz = fp.cz * sc;
        this.addCollider({ kind: 'circle', x: inst.x + lcx * cosY + lcz * sinY, z: inst.z - lcx * sinY + lcz * cosY, r: Math.max(0.35, fp.radius * sc), asset: a, instanceIndex: idx });
      } else if (fp.kind === 'obb') this.addCollider(makeWorldObb(inst, idx, fp.x0, fp.x1, fp.z0, fp.z1));
      else {
        if (fp.walkSurface) this.addWalkSurface(createWalkSurface(inst, idx, baseY, fp.walkSurface));
        for (const box of fp.boxes) this.addCollider(makeWorldObb(inst, idx, box.x0, box.x1, box.z0, box.z1));
      }
    }
  }
  private insertHash<T>(cells: T[][], cx: number, cz: number, br: number, item: T): void {
    const x0 = clamp(Math.floor((cx - br) / HASH_CELL), 0, this.hashW - 1), x1 = clamp(Math.floor((cx + br) / HASH_CELL), 0, this.hashW - 1);
    const z0 = clamp(Math.floor((cz - br) / HASH_CELL), 0, this.hashD - 1), z1 = clamp(Math.floor((cz + br) / HASH_CELL), 0, this.hashD - 1);
    for (let hz = z0; hz <= z1; hz++) for (let hx = x0; hx <= x1; hx++) cells[hz * this.hashW + hx].push(item);
  }
  private addCollider(col: SolidCollider): void {
    this.colliders.push(col);
    this.insertHash(this.colliderCells, col.kind === 'circle' ? col.x : col.cx, col.kind === 'circle' ? col.z : col.cz, (col.kind === 'circle' ? col.r : col.boundR) + 1.0, col);
  }
  private addWalkSurface(surf: WalkSurfaceInstance): void { this.walkSurfaces.push(surf); this.insertHash(this.surfaceCells, surf.x, surf.z, surf.boundR + 1.0, surf); }
  private cellOf<T>(cells: T[][], x: number, z: number): T[] { return cells[clamp(Math.floor(z / HASH_CELL), 0, this.hashD - 1) * this.hashW + clamp(Math.floor(x / HASH_CELL), 0, this.hashW - 1)]; }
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
    const baseH = getTerrainHeightExact(this.zone, x, z), surf = this.sampleWalkSurface(x, z, 0.38);
    return surf ? Math.max(baseH, surf.height) : baseH;
  }
  public hitsSolidCollider(x: number, z: number, radius: number): SolidCollider | null {
    if (this.isInterior && this.interiorBlocked) {
      const rx = Math.round(x), rz = Math.round(z);
      if (rx < 0 || rz < 0 || rx >= this.width || rz >= this.depth) return null;
      return this.interiorBlocked[rz * this.width + rx] ? { kind: 'circle', x: rx, z: rz, r: 0.5, asset: 'interior_wall', instanceIndex: -1 } : null;
    }
    const list = this.cellOf(this.colliderCells, x, z);
    for (let i = 0; i < list.length; i++) {
      const col = list[i];
      if (col.kind === 'circle') { const dx = x - col.x, dz = z - col.z, rr = col.r + radius; if (dx * dx + dz * dz < rr * rr) return col; }
      else {
        const dx = x - col.cx, dz = z - col.cz, lx = dx * col.cosY - dz * col.sinY, lz = dx * col.sinY + dz * col.cosY;
        const cr = col.asset.startsWith('rock_') || col.asset === 'terrain_boulder_outcrop' ? Math.min(0.24, col.hx * 0.45, col.hz * 0.45) : 0;
        const ihx = col.hx - cr, ihz = col.hz - cr, rr = radius + cr;
        const ex = lx - clamp(lx, -ihx, ihx), ez = lz - clamp(lz, -ihz, ihz);
        if (ex * ex + ez * ez < rr * rr) return col;
      }
    }
    return null;
  }
  public getTerrainSlopeAt(x: number, z: number): number { return this.zone.id !== 'overworld' ? 0 : Math.hypot(getTerrainHeightExact(this.zone, x + 0.5, z) - getTerrainHeightExact(this.zone, x - 0.5, z), getTerrainHeightExact(this.zone, x, z + 0.5) - getTerrainHeightExact(this.zone, x, z - 0.5)); }
  public isTerrainSlopeWalkable(x: number, z: number, slopeSlack = 0): boolean {
    if (this.zone.id !== 'overworld') return true;
    const tt = this.zone.tileType[clamp(Math.round(z), 0, this.depth - 1) * this.width + clamp(Math.round(x), 0, this.width - 1)];
    return this.getTerrainSlopeAt(x, z) <= (tt === 7 ? MAX_WALKABLE_ROCK_SLOPE : tt === 4 || tt === 5 || tt === 6 ? 0.58 : MAX_WALKABLE_TERRAIN_SLOPE) + slopeSlack;
  }
  private isTerrainDryAndLevel(x: number, z: number, waterMargin = 0.08, maxH = 190.0, slopeSlack = 0): boolean {
    const tt = this.zone.tileType[clamp(Math.round(z), 0, this.depth - 1) * this.width + clamp(Math.round(x), 0, this.width - 1)];
    if (tt === 8) return false;
    const h = getTerrainHeightExact(this.zone, x, z);
    return this.zone.id === 'overworld' ? h >= this.zone.waterLevel + waterMargin && h <= maxH && this.isTerrainSlopeWalkable(x, z, slopeSlack) : tt !== 12 && tt !== 13 && tt !== 15 && h <= (maxH > 5 ? 2.2 : maxH);
  }
  public resetCliffNav(): void {
    this.cliffSubMask?.fill(0); this.navMask.fill(0); this.surfaceMask.fill(0); this.stepMask.fill(0);
    this.bakedChunks.fill(0); this.bakedStepChunks.fill(0);
  }
  private ensureNavChunksBox(x: number, z: number, radius: number): void {
    const x0 = clamp(Math.floor(x - radius), 1, this.width - 2), x1 = clamp(Math.ceil(x + radius), 1, this.width - 2);
    const z0 = clamp(Math.floor(z - radius), 1, this.depth - 2), z1 = clamp(Math.ceil(z + radius), 1, this.depth - 2);
    this.ensureNavChunkAt(x0, z0); if ((x1 >> 6) !== (x0 >> 6)) this.ensureNavChunkAt(x1, z0);
    if ((z1 >> 6) !== (z0 >> 6)) { this.ensureNavChunkAt(x0, z1); if ((x1 >> 6) !== (x0 >> 6)) this.ensureNavChunkAt(x1, z1); }
  }
  public hitsProceduralRock(x: number, z: number, radius: number): boolean {
    const mask = this.cliffSubMask; if (!mask) return false;
    this.ensureNavChunksBox(x, z, radius);
    const sx0 = clamp(Math.floor((x - radius) * 2), 0, this.subW - 1), sx1 = clamp(Math.floor((x + radius) * 2), 0, this.subW - 1);
    const sz0 = clamp(Math.floor((z - radius) * 2), 0, this.subD - 1), sz1 = clamp(Math.floor((z + radius) * 2), 0, this.subD - 1), r2 = radius * radius;
    for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0, row = sz * this.subW; sx <= sx1; sx++) {
      if (!mask[row + sx]) continue;
      const ex = Math.max(0, Math.abs(x - (sx * 0.5 + 0.25)) - 0.25), ez = Math.max(0, Math.abs(z - (sz * 0.5 + 0.25)) - 0.25);
      if (ex * ex + ez * ez < r2) return true;
    }
    return false;
  }
  public isPointWalkable(x: number, z: number, radius = HERO_NAV_RADIUS, surfApron = 0.28): boolean {
    if (x < 1.0 || z < 1.0 || x >= this.width - 1.0 || z >= this.depth - 1.0) return false;
    if (this.isInterior && this.interiorBlocked) { const rx = Math.round(x), rz = Math.round(z); return rx >= 0 && rz >= 0 && rx < this.width && rz < this.depth && this.interiorBlocked[rz * this.width + rx] === 0; }
    if (this.hitsSolidCollider(x, z, radius)) return false;
    const surf = this.sampleWalkSurface(x, z, surfApron);
    const elevSurf = Boolean(surf && surf.height > getTerrainHeightExact(this.zone, x, z) + 0.25);
    if (!elevSurf && this.hitsProceduralRock(x, z, radius)) return false;
    return Boolean(surf) || this.isTerrainDryAndLevel(x, z, 0.08, 190.0);
  }
  private bakeNavChunk(cx: number, cz: number): void {
    const cIdx = cz * this.navChunkW + cx; if (this.bakedChunks[cIdx]) return; this.bakedChunks[cIdx] = 1;
    if (this.cliffSubMask) bakeChunkProceduralRockMask(this.zone, cx, cz, this.navChunkSize, this.cliffSubMask, this.subW, (x, z) => this.groundH(x, z), activeCliffPhysicsCfg);
    const W = this.width, D = this.depth, cs = this.navChunkSize, isOw = this.zone.id === 'overworld', wFloor = this.zone.waterLevel + 0.08;
    const x0 = Math.max(1, cx * cs), x1 = Math.min(W - 2, (cx + 1) * cs - 1), z0 = Math.max(1, cz * cs), z1 = Math.min(D - 2, (cz + 1) * cs - 1);
    for (let gz = z0; gz <= z1; gz++) for (let gx = x0, row = gz * W, hz = clamp(gz >> 2, 0, this.hashD - 1) * this.hashW; gx <= x1; gx++) {
      const idx = row + gx;
      if (this.isInterior && this.interiorBlocked) { this.navHeight[idx] = 0; this.navMask[idx] = this.interiorBlocked[idx] === 0 ? 1 : 0; continue; }
      const hCell = hz + clamp(gx >> 2, 0, this.hashW - 1), hasSurfCell = this.surfaceCells[hCell].length > 0, hasColCell = this.colliderCells[hCell].length > 0;
      if (!hasSurfCell && !hasColCell) {
        const tt = this.zone.tileType[idx], h = this.zone.height[idx] ?? 0; this.navHeight[idx] = h;
        let ok = tt !== 8 && (isOw ? h >= wFloor && h <= 190.0 : tt !== 12 && tt !== 13 && tt !== 15 && h <= 2.2);
        if (ok && isOw) {
          const sl = Math.hypot((this.zone.height[idx + 1] - this.zone.height[idx - 1]) * 0.5, (this.zone.height[idx + W] - this.zone.height[idx - W]) * 0.5);
          if (sl > (tt === 7 ? MAX_WALKABLE_ROCK_SLOPE : tt === 4 || tt === 5 || tt === 6 ? 0.58 : MAX_WALKABLE_TERRAIN_SLOPE) || this.hitsProceduralRock(gx, gz, TILE_NAV_RADIUS)) ok = false;
        }
        this.navMask[idx] = ok ? 1 : 0; continue;
      }
      const surf = hasSurfCell ? this.sampleWalkSurface(gx, gz, 0.28) : null, baseH = this.zone.height[idx] ?? 0;
      if (surf) this.surfaceMask[idx] = 1;
      this.navHeight[idx] = surf ? Math.max(baseH, surf.height) : baseH;
      const elevSurf = Boolean(surf && surf.height > baseH + 0.25);
      const hitCol = (hasColCell && Boolean(this.hitsSolidCollider(gx, gz, TILE_NAV_RADIUS))) || (!elevSurf && this.hitsProceduralRock(gx, gz, TILE_NAV_RADIUS));
      this.navMask[idx] = !hitCol && (Boolean(surf) || this.isTerrainDryAndLevel(gx, gz, 0.08, 190.0)) ? 1 : 0;
    }
  }
  private ensureNavChunkAt(gx: number, gz: number): void { const cx = clamp(gx >> 6, 0, this.navChunkW - 1), cz = clamp(gz >> 6, 0, this.navChunkD - 1); if (!this.bakedChunks[cz * this.navChunkW + cx]) this.bakeNavChunk(cx, cz); }
  public isTileWalkable(gx: number, gz: number): boolean { const rx = Math.round(gx), rz = Math.round(gz); if (rx < 1 || rz < 1 || rx >= this.width - 1 || rz >= this.depth - 1) return false; this.ensureNavChunkAt(rx, rz); return this.navMask[rz * this.width + rx] === 1; }
  private bakeStepChunk(cx: number, cz: number): void {
    const cIdx = cz * this.navChunkW + cx; if (this.bakedStepChunks[cIdx]) return; this.bakedStepChunks[cIdx] = 1;
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) { const ncx = clamp(cx + ox, 0, this.navChunkW - 1), ncz = clamp(cz + oz, 0, this.navChunkD - 1); if (!this.bakedChunks[ncz * this.navChunkW + ncx]) this.bakeNavChunk(ncx, ncz); }
    const W = this.width, cs = this.navChunkSize, x0 = Math.max(1, cx * cs), x1 = Math.min(W - 2, (cx + 1) * cs - 1), z0 = Math.max(1, cz * cs), z1 = Math.min(this.depth - 2, (cz + 1) * cs - 1);
    for (let gz = z0; gz <= z1; gz++) for (let gx = x0, row = gz * W; gx <= x1; gx++) {
      const idx = row + gx; if (!this.navMask[idx]) continue; let mask = 0;
      for (let d = 0; d < 8; d++) { const [dx, dz] = ASTAR_DIRS[d]; if (this.evalStepTileRaw(gx, gz, dx, dz)) mask |= 1 << d; }
      this.stepMask[idx] = mask;
    }
  }
  private ensureStepChunkAt(gx: number, gz: number): void { const cx = clamp(gx >> 6, 0, this.navChunkW - 1), cz = clamp(gz >> 6, 0, this.navChunkD - 1); if (!this.bakedStepChunks[cz * this.navChunkW + cx]) this.bakeStepChunk(cx, cz); }
  private evalStepTileRaw(x0: number, z0: number, dx: number, dz: number): boolean {
    const x1 = x0 + dx, z1 = z0 + dz, W = this.width;
    if (x1 < 1 || z1 < 1 || x1 >= W - 1 || z1 >= this.depth - 1) return false;
    this.ensureNavChunkAt(x0, z0); this.ensureNavChunkAt(x1, z1);
    const i0 = z0 * W + x0, i1 = z1 * W + x1; if (!this.navMask[i1]) return false;
    const onSurf = this.surfaceMask[i0] === 1 || this.surfaceMask[i1] === 1, isDiag = dx !== 0 && dz !== 0;
    if (isDiag && !onSurf) { this.ensureNavChunkAt(x1, z0); this.ensureNavChunkAt(x0, z1); if (!this.navMask[z0 * W + x1] || !this.navMask[z1 * W + x0]) return false; }
    const stepLen = isDiag ? SQRT2 : 1.0;
    if (!onSurf && Math.abs(this.navHeight[i1] - this.navHeight[i0]) > 0.56 * stepLen) return false;
    const maxStep = onSurf ? 0.65 : 0.17 * stepLen, edgeR = isDiag && onSurf ? TILE_NAV_RADIUS : 0.06, apr = onSurf ? 0.38 : 0.28;
    let py = this.navHeight[i0];
    for (let s = 1; s <= 4; s++) {
      const px = x0 + dx * s * 0.25, pz = z0 + dz * s * 0.25;
      if (s < 4 && !this.isPointWalkable(px, pz, edgeR, apr)) return false;
      const ny = this.groundH(px, pz); if (Math.abs(ny - py) > maxStep) return false; py = ny;
    }
    return true;
  }
  public canStepTile(x0: number, z0: number, dx: number, dz: number): boolean {
    if (x0 >= 1 && z0 >= 1 && x0 < this.width - 1 && z0 < this.depth - 1 && dx >= -1 && dx <= 1 && dz >= -1 && dz <= 1) {
      const d = STEP_DIR_LUT[(dz + 1) * 3 + (dx + 1)];
      if (d >= 0) { this.ensureStepChunkAt(x0, z0); const i0 = z0 * this.width + x0; if (this.navMask[i0]) return (this.stepMask[i0] & (1 << d)) !== 0; }
    }
    return this.evalStepTileRaw(x0, z0, dx, dz);
  }
  public moveCircle(prevX: number, prevZ: number, nextX: number, nextZ: number, radius = HERO_RADIUS): WorldPoint2D {
    const totalDx = nextX - prevX, totalDz = nextZ - prevZ, steps = Math.max(1, Math.ceil(Math.hypot(totalDx, totalDz) / 0.18)), stepDx = totalDx / steps, stepDz = totalDz / steps;
    let x = prevX, z = prevZ;
    for (let s = 1; s <= steps; s++) {
      const prevStepX = x, prevStepZ = z, prevY = this.groundH(prevStepX, prevStepZ);
      let nx = clamp(x + stepDx, 1.0, this.width - 1.0), nz = clamp(z + stepDz, 1.0, this.depth - 1.0);
      if (this.isInterior && this.interiorBlocked) {
        if (!this.isPointWalkable(nx, nz, radius)) { if (this.isPointWalkable(nx, prevStepZ, radius)) nz = prevStepZ; else if (this.isPointWalkable(prevStepX, nz, radius)) nx = prevStepX; else { nx = prevStepX; nz = prevStepZ; } }
        x = nx; z = nz; continue;
      }
      for (let iter = 0; iter < 3; iter++) {
        const list = this.cellOf(this.colliderCells, nx, nz);
        for (let i = 0; i < list.length; i++) {
          const col = list[i];
          if (col.kind === 'circle') {
            const dx = nx - col.x, dz = nz - col.z, d2 = dx * dx + dz * dz, minR = col.r + radius;
            if (d2 < minR * minR) { const d = Math.sqrt(d2); if (d > 1e-5) { nx = col.x + (dx / d) * minR; nz = col.z + (dz / d) * minR; } else { nx = prevStepX; nz = prevStepZ; } }
          } else {
            const dx = nx - col.cx, dz = nz - col.cz, lx = dx * col.cosY - dz * col.sinY, lz = dx * col.sinY + dz * col.cosY;
            const cr = col.asset.startsWith('rock_') || col.asset === 'terrain_boulder_outcrop' ? Math.min(0.24, col.hx * 0.45, col.hz * 0.45) : 0;
            const ihx = col.hx - cr, ihz = col.hz - cr, rr = radius + cr;
            const ex = lx - clamp(lx, -ihx, ihx), ez = lz - clamp(lz, -ihz, ihz), d2 = ex * ex + ez * ez;
            if (d2 < rr * rr) {
              let pushLx = 0, pushLz = 0;
              if (d2 > 1e-8) { const d = Math.sqrt(d2), pen = rr - d; pushLx = (ex / d) * pen; pushLz = (ez / d) * pen; }
              else { const penX = col.hx + radius - Math.abs(lx), penZ = col.hz + radius - Math.abs(lz); if (penX < penZ) pushLx = (lx >= 0 ? 1 : -1) * penX; else pushLz = (lz >= 0 ? 1 : -1) * penZ; }
              nx += pushLx * col.cosY + pushLz * col.sinY; nz += -pushLx * col.sinY + pushLz * col.cosY;
            }
          }
        }
        const mask = this.cliffSubMask, curSurf = this.sampleWalkSurface(nx, nz, 0.38);
        if (mask && !(curSurf && curSurf.height > getTerrainHeightExact(this.zone, nx, nz) + 0.25)) {
          this.ensureNavChunksBox(nx, nz, radius);
          const sx0 = clamp(Math.floor((nx - radius) * 2), 0, this.subW - 1), sx1 = clamp(Math.floor((nx + radius) * 2), 0, this.subW - 1);
          const sz0 = clamp(Math.floor((nz - radius) * 2), 0, this.subD - 1), sz1 = clamp(Math.floor((nz + radius) * 2), 0, this.subD - 1), r2 = radius * radius;
          for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0, row = sz * this.subW; sx <= sx1; sx++) {
            if (!mask[row + sx]) continue;
            const lx = nx - (sx * 0.5 + 0.25), lz = nz - (sz * 0.5 + 0.25), ex = lx - clamp(lx, -0.25, 0.25), ez = lz - clamp(lz, -0.25, 0.25), d2 = ex * ex + ez * ez;
            if (d2 < r2) {
              if (d2 > 1e-8) { const d = Math.sqrt(d2), pen = radius - d; nx += (ex / d) * pen; nz += (ez / d) * pen; }
              else { const penX = 0.25 + radius - Math.abs(lx), penZ = 0.25 + radius - Math.abs(lz); if (penX < penZ) nx += (lx >= 0 ? 1 : -1) * penX; else nz += (lz >= 0 ? 1 : -1) * penZ; }
            }
          }
        }
      }
      const okAt = (tx: number, tz: number) => {
        if (this.hitsSolidCollider(tx, tz, radius * 0.96)) return false;
        const surfT = this.sampleWalkSurface(tx, tz, 0.38), elevT = Boolean(surfT && surfT.height > getTerrainHeightExact(this.zone, tx, tz) + 0.25);
        if (!elevT && this.hitsProceduralRock(tx, tz, radius * 0.96)) return false;
        if (!surfT && !this.isTerrainDryAndLevel(tx, tz, 0.05, 190.2, 0.03)) return false;
        const maxDh = surfT || Boolean(this.sampleWalkSurface(prevStepX, prevStepZ, 0.38)) ? 0.65 : 0.17;
        return Math.abs(this.groundH(tx, tz) - prevY) <= maxDh;
      };
      if (!okAt(nx, nz)) { if (okAt(nx, prevStepZ)) nz = prevStepZ; else if (okAt(prevStepX, nz)) nx = prevStepX; else { nx = prevStepX; nz = prevStepZ; } }
      x = nx; z = nz;
    }
    return { x, z };
  }
  public clampDestinationOutsideObstacles(targetX: number, targetZ: number, fromX: number, fromZ: number): WorldPoint2D {
    const rx = clamp(Math.round(targetX), 1, this.width - 2), rz = clamp(Math.round(targetZ), 1, this.depth - 2);
    if (this.isTileWalkable(rx, rz)) return { x: rx, z: rz };
    const dx = fromX - targetX, dz = fromZ - targetZ, dist = Math.hypot(dx, dz);
    if (dist > 0.1) for (let d = 0.5, ux = dx / dist, uz = dz / dist, maxM = Math.min(dist, 2.0); d <= maxM; d += 0.5) {
      const mx = clamp(Math.round(targetX + ux * d), 1, this.width - 2), mz = clamp(Math.round(targetZ + uz * d), 1, this.depth - 2);
      if (this.isTileWalkable(mx, mz)) return { x: mx, z: mz };
    }
    const local = this.findNearestWalkablePoint(targetX, targetZ, 3);
    if (this.isTileWalkable(local.x, local.z)) return local;
    if (dist > 2.0) for (let d = 2.5, ux = dx / dist, uz = dz / dist, maxM = Math.min(dist, 8.0); d <= maxM; d += 0.5) {
      const mx = clamp(Math.round(targetX + ux * d), 1, this.width - 2), mz = clamp(Math.round(targetZ + uz * d), 1, this.depth - 2);
      if (this.isTileWalkable(mx, mz)) return { x: mx, z: mz };
    }
    const near = this.findNearestWalkablePoint(targetX, targetZ, 24);
    if (this.isTileWalkable(near.x, near.z)) return near;
    return this.findNearestWalkablePoint(fromX, fromZ, 24);
  }
  public findNearestWalkablePoint(x: number, z: number, maxRadius = 12): WorldPoint2D {
    const W = this.width, D = this.depth, rx = clamp(Math.round(x), 1, W - 2), rz = clamp(Math.round(z), 1, D - 2);
    if (this.isTileWalkable(rx, rz)) return { x: rx, z: rz };
    for (let r = 1, maxR = Math.max(1, Math.ceil(maxRadius)); r <= maxR; r++) {
      let bestX = rx, bestZ = rz, bestD = Infinity;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = rx + dx, tz = rz + dz;
        if (tx < 1 || tz < 1 || tx >= W - 1 || tz >= D - 1 || !this.isTileWalkable(tx, tz)) continue;
        const d = Math.hypot(tx - x, tz - z); if (d < bestD) { bestD = d; bestX = tx; bestZ = tz; }
      }
      if (bestD < Infinity) return { x: bestX, z: bestZ };
    }
    return { x: rx, z: rz };
  }
  private tryCanonicalOctile(ax: number, az: number, bx: number, bz: number, diagFirst: boolean, goalIdx: number, blocked?: Set<string>): WorldPoint2D[] | null {
    const W = this.width, dx = bx - ax, dz = bz - az, adx = Math.abs(dx), adz = Math.abs(dz), sx = Math.sign(dx), sz = Math.sign(dz);
    const diagN = Math.min(adx, adz), cardN = Math.abs(adx - adz), cdx = adx >= adz ? sx : 0, cdz = adx >= adz ? 0 : sz, out: WorldPoint2D[] = [];
    let x = ax, z = az;
    const run = (n: number, stepX: number, stepZ: number) => {
      for (let k = 0; k < n; k++) { if (!this.canStepTile(x, z, stepX, stepZ)) return false; x += stepX; z += stepZ; if (blocked && z * W + x !== goalIdx && blocked.has(`${x},${z}`)) return false; out.push({ x, z }); }
      return true;
    };
    return (diagFirst ? run(diagN, sx, sz) && run(cardN, cdx, cdz) : run(cardN, cdx, cdz) && run(diagN, sx, sz)) ? out : null;
  }
  private smoothGridTurns(pts: WorldPoint2D[], goalIdx: number, blocked?: Set<string>): WorldPoint2D[] {
    const segTurns = (prev: WorldPoint2D | null, a: WorldPoint2D, seg: WorldPoint2D[], next: WorldPoint2D | null) => {
      let t = 0, pDx = prev ? a.x - prev.x : 0, pDz = prev ? a.z - prev.z : 0, hasP = prev !== null, cx = a.x, cz = a.z;
      for (let k = 0; k < seg.length; k++) { const sDx = seg[k].x - cx, sDz = seg[k].z - cz; if (hasP && (sDx !== pDx || sDz !== pDz)) t++; pDx = sDx; pDz = sDz; hasP = true; cx = seg[k].x; cz = seg[k].z; }
      return next && hasP && (next.x - cx !== pDx || next.z - cz !== pDz) ? t + 1 : t;
    };
    for (let i = 0; i < pts.length - 2;) {
      let improved = false;
      for (let j = Math.min(pts.length - 1, i + 28); j >= i + 2; j--) {
        let curT = 0, curLen = 0;
        for (let k = Math.max(1, i); k <= Math.min(pts.length - 2, j); k++) if (pts[k].x - pts[k - 1].x !== pts[k + 1].x - pts[k].x || pts[k].z - pts[k - 1].z !== pts[k + 1].z - pts[k].z) curT++;
        if (curT === 0) continue;
        for (let k = i; k < j; k++) curLen += pts[k + 1].x !== pts[k].x && pts[k + 1].z !== pts[k].z ? SQRT2 : 1;
        const a = pts[i], b = pts[j], adx = Math.abs(b.x - a.x), adz = Math.abs(b.z - a.z);
        if (Math.max(adx, adz) + DIAG_EXTRA * Math.min(adx, adz) > curLen + 1e-4) continue;
        const prevPt = i > 0 ? pts[i - 1] : null, nextPt = j + 1 < pts.length ? pts[j + 1] : null, modes = !adx || !adz || adx === adz ? [false] : [false, true];
        let bestSeg: WorldPoint2D[] | null = null, bestT = curT;
        for (const df of modes) { const cand = this.tryCanonicalOctile(a.x, a.z, b.x, b.z, df, goalIdx, blocked); if (cand) { const ct = segTurns(prevPt, a, cand, nextPt); if (ct < bestT) { bestT = ct; bestSeg = cand; } } }
        if (bestSeg) { pts.splice(i + 1, j - i, ...bestSeg); i += Math.max(1, bestSeg.length - 1); improved = true; break; }
      }
      if (!improved) i++;
    }
    return pts;
  }
  public findWorldPath(startX: number, startZ: number, goalX: number, goalZ: number, maxExpansions = 12000, blockedTileKeys?: Set<string>): WorldPoint2D[] {
    const W = this.width, D = this.depth, st = this.isTileWalkable(startX, startZ) ? { x: Math.round(startX), z: Math.round(startZ) } : this.findNearestWalkablePoint(startX, startZ, 6);
    const gl = this.clampDestinationOutsideObstacles(goalX, goalZ, st.x, st.z);
    if (!this.isTileWalkable(gl.x, gl.z)) return [];
    if (st.x === gl.x && st.z === gl.z) return [gl];
    if (!this.aStarG) {
      const n = W * D;
      this.aStarG = new Float32Array(n); this.aStarPrev = new Int32Array(n); this.aStarDir = new Int8Array(n);
      this.aStarStamp = new Uint32Array(n); this.aStarClosed = new Uint32Array(n);
    }
    const aG = this.aStarG, aPrev = this.aStarPrev!, aDir = this.aStarDir!, aStamp = this.aStarStamp!, aClosed = this.aStarClosed!;
    const startIdx = st.z * W + st.x, goalIdx = gl.z * W + gl.x;
    if (++this.aStarRunId >= 0xfffffffe) { aStamp.fill(0); aClosed.fill(0); this.aStarRunId = 1; }
    const runId = this.aStarRunId, octH = (x: number, z: number) => { const ax = Math.abs(gl.x - x), az = Math.abs(gl.z - z); return ax >= az ? ax + DIAG_EXTRA * az : az + DIAG_EXTRA * ax; };
    const totalDist = octH(st.x, st.z);
    const longRange = !this.isInterior && totalDist > 64;
    const expCap = maxExpansions < 4000 ? maxExpansions
      : longRange ? Math.min(540000, Math.max(maxExpansions, 64000, Math.round(totalDist * 1400)))
      : Math.min(320000, Math.max(maxExpansions, 48000, Math.round(totalDist * 950)));
    const hWeight = longRange ? 0.92 : 1.005;
    aStamp[startIdx] = runId; aG[startIdx] = 0; aPrev[startIdx] = -1; aDir[startIdx] = -1;
    const heapIdx = this.heapIdx, heapF = this.heapF; heapIdx.length = 0; heapF.length = 0; heapIdx.push(startIdx); heapF.push(totalDist);
    const push = (idx: number, f: number) => { let pos = heapIdx.length; heapIdx.push(idx); heapF.push(f); while (pos > 0) { const par = (pos - 1) >> 1; if (heapF[par] <= f) break; heapIdx[pos] = heapIdx[par]; heapF[pos] = heapF[par]; pos = par; } heapIdx[pos] = idx; heapF[pos] = f; };
    const pop = (): number => {
      const top = heapIdx[0], lastIdx = heapIdx.pop()!, lastF = heapF.pop()!, len = heapIdx.length;
      if (len > 0) {
        let pos = 0;
        while (true) { const l = (pos << 1) + 1, r = l + 1; let sm = l < len && heapF[l] < lastF ? l : pos; if (r < len && heapF[r] < (sm === pos ? lastF : heapF[l])) sm = r; if (sm === pos) break; heapIdx[pos] = heapIdx[sm]; heapF[pos] = heapF[sm]; pos = sm; }
        heapIdx[pos] = lastIdx; heapF[pos] = lastF;
      }
      return top;
    };
    let bestIdx = startIdx, bestH = totalDist, expanded = 0;
    while (heapIdx.length > 0 && expanded < expCap) {
      const curIdx = pop(); if (aClosed[curIdx] === runId) continue;
      aClosed[curIdx] = runId; expanded++; if (curIdx === goalIdx) { bestIdx = curIdx; break; }
      const cx = curIdx % W, cz = (curIdx / W) | 0, curG = aG[curIdx], curDir = aDir[curIdx];
      this.ensureStepChunkAt(cx, cz);
      const curWalk = this.navMask[curIdx] === 1, sMask = curWalk ? this.stepMask[curIdx] : 0xff;
      if (sMask === 0) continue;
      for (let d = 0; d < 8; d++) {
        if ((sMask & (1 << d)) === 0) continue;
        const [dx, dz, stepC] = ASTAR_DIRS[d], nx = cx + dx, nz = cz + dz, nIdx = nz * W + nx;
        if (aClosed[nIdx] === runId || (blockedTileKeys && nIdx !== goalIdx && blockedTileKeys.has(`${nx},${nz}`)) || (!curWalk && !this.evalStepTileRaw(cx, cz, dx, dz))) continue;
        const tc = curDir < 0 || curDir === d ? 0 : (ASTAR_DIRS[curDir][0] * dx + ASTAR_DIRS[curDir][1] * dz > 0 ? TURN_PENALTY : TURN_PENALTY + SHARP_TURN_EXTRA);
        const tt = longRange ? this.zone.tileType[nIdx] : 0;
        const stepMul = longRange && ((tt >= 4 && tt <= 6) || this.surfaceMask[nIdx] === 1) ? 0.78 : 1.0;
        const ng = curG + stepC * stepMul + tc, hTurn = turnRemH(d, gl.x - nx, gl.z - nz), seen = aStamp[nIdx] === runId, prevG = aG[nIdx];
        if (!seen || ng < prevG - 1e-6 || (ng <= prevG + 1e-6 && aDir[nIdx] >= 0 && hTurn < turnRemH(aDir[nIdx], gl.x - nx, gl.z - nz))) {
          aStamp[nIdx] = runId; aG[nIdx] = ng; aPrev[nIdx] = curIdx; aDir[nIdx] = d;
          const h = octH(nx, nz); if (h < bestH) { bestH = h; bestIdx = nIdx; }
          push(nIdx, ng + (h + hTurn) * hWeight);
        }
      }
    }
    const raw: WorldPoint2D[] = [];
    for (let trace = bestIdx; trace !== -1 && trace !== startIdx; trace = aPrev[trace]) raw.push({ x: trace % W, z: (trace / W) | 0 });
    raw.reverse();
    return raw.length >= 3 ? this.smoothGridTurns([st, ...raw], goalIdx, blockedTileKeys).slice(1) : raw;
  }
  public checkLineOfSight(x0: number, z0: number, x1: number, z1: number, hazards?: GroundHazard[]): 'clear' | 'hindered' | 'blocked' {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    if (dist <= 1.2) return 'clear';
    const steps = Math.max(4, Math.ceil(dist * 3)), y0 = this.groundH(x0, z0) + 1.2, y1 = this.groundH(x1, z1) + 1.2;
    let hindered = false;
    for (let i = 1; i < steps; i++) {
      const t = i / steps, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
      if (hazards?.some((h) => h.kind === 'smoke' && Math.hypot(px - h.x, pz - h.z) <= 0.85)) return 'hindered';
      if (this.groundH(px, pz) > y0 + (y1 - y0) * t + 0.65) return 'blocked';
      const col = this.hitsSolidCollider(px, pz, 0.12);
      if (col) { if (col.asset.startsWith('bldg_') || /wall|tower|cottage|tavern|smithy|pillar|chateau/.test(col.asset)) return 'blocked'; hindered = true; }
    }
    return hindered ? 'hindered' : 'clear';
  }
}

const physicsCache = new WeakMap<WorldZoneData, ZonePhysics>();
export function getZonePhysics(zone: WorldZoneData): ZonePhysics { let zp = physicsCache.get(zone); if (!zp) { zp = new ZonePhysics(zone); physicsCache.set(zone, zp); } return zp; }
export function invalidateZonePhysics(zone: WorldZoneData): void { physicsCache.delete(zone); }
