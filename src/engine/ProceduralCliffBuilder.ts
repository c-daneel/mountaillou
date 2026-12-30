import * as THREE from 'three';
import type { CliffGeneratorParams, CliffRockPreset, WorldZoneData } from '../core/types';
import { getAssetFootprint } from '../world/footprints';
import { ensureZoneTerrainUnpacked } from '../world/worldMath';

export interface CliffPalette {
  base: number; hi: number; lo: number; crevice: number; accent: number; turf: number; turfHi: number;
}
export interface CliffPresetDef {
  id: CliffRockPreset; icon: string; label: string; shortDesc: string;
  palette: CliffPalette; params: CliffGeneratorParams;
}
export interface CliffFaceSample {
  gx: number; gz: number; wx: number; wy: number; wz: number;
  nx: number; ny: number; nz: number; slope: number;
  yLow: number; yHigh: number; isToe: boolean; isCrest: boolean;
  clearance: number; ceilingY?: number; regionId: string; tileType: number;
  h00?: number; h10?: number; h01?: number; h11?: number;
  w00?: number; w10?: number; w01?: number; w11?: number;
}
export interface CliffSelectionFilter {
  bounds?: { x0: number; z0: number; x1: number; z1: number };
  faceMask?: Uint8Array;
  explicitFaces?: CliffFaceSample[];
  regionIds?: Set<string>;
  minSlope?: number;
}
export interface CliffGeometryOutput {
  geometry: THREE.BufferGeometry; rockCount: number; triCount: number;
}

const BASE_PARAMS: CliffGeneratorParams = {
  blockScale: 1.0, density: 1.0, protrusion: 1.0, cleavageSharpness: 0.86,
  strataStepping: 0.62, strataTilt: 0.08, fissureDepth: 0.56,
  talusAmount: 0.52, mossCap: 0.50, slopeThreshold: 0.68,
};

const PAL_KARST: CliffPalette = { base: 0xa29b8d, hi: 0xc5beb0, lo: 0x736d62, crevice: 0x4b463e, accent: 0xa39274, turf: 0x67793c, turfHi: 0x7e904a };
const PAL_SLATE: CliffPalette = { base: 0x737880, hi: 0x979da6, lo: 0x494d54, crevice: 0x30343a, accent: 0x897458, turf: 0x5a6b3a, turfHi: 0x6f8148 };
const PAL_GORGE: CliffPalette = { base: 0x949187, hi: 0xb7b4a8, lo: 0x62645d, crevice: 0x40443e, accent: 0x847c66, turf: 0x4e7235, turfHi: 0x668b43 };
const PAL_OCHRE: CliffPalette = { base: 0xa0927c, hi: 0xc2b195, lo: 0x726554, crevice: 0x4d4438, accent: 0xaf8b5a, turf: 0x6b7b3c, turfHi: 0x829249 };
const PAL_GRANITE: CliffPalette = { base: 0x92918e, hi: 0xb8b6b1, lo: 0x646463, crevice: 0x444547, accent: 0x998f80, turf: 0x61733b, turfHi: 0x778947 };
const PAL_ALPINE: CliffPalette = { base: 0x9a9891, hi: 0xc1bfb8, lo: 0x676661, crevice: 0x454542, accent: 0x908777, turf: 0x687644, turfHi: 0x84915b };

export const CLIFF_PRESET_DEFS: CliffPresetDef[] = [
  { id: 'auto_regional', icon: '🗺️', label: 'Regional Geology', shortDesc: 'Adapts continuous rock geology per region: vertical karst bluffs, mossy gorges, tilted slate & alpine arêtes.', palette: PAL_KARST, params: { ...BASE_PARAMS } },
  { id: 'pyrenean_karst', icon: '🏔️', label: 'Pyrenean Karst', shortDesc: 'Sunlit warm-grey limestone cliff sheets with crisp planar cleavage, faulted ledges & olive shelf turf.', palette: PAL_KARST, params: { ...BASE_PARAMS, strataStepping: 0.72, strataTilt: 0.05 } },
  { id: 'craggy_slate', icon: '⛰️', label: 'Craggy Slate', shortDesc: 'Tilted dark Ariège schist & slate cleavage ridges with sharp fractures and deep vertical clefts.', palette: PAL_SLATE, params: { ...BASE_PARAMS, cleavageSharpness: 0.95, strataStepping: 0.70, strataTilt: 0.28, fissureDepth: 0.74, mossCap: 0.28 } },
  { id: 'mossy_gorge', icon: '🌿', label: 'Mossy Gorge', shortDesc: 'Damp deeply fissured canyon limestone columns draped in lush green shelf moss and cliff-toe scree.', palette: PAL_GORGE, params: { ...BASE_PARAMS, protrusion: 1.15, fissureDepth: 0.72, talusAmount: 0.68, mossCap: 0.82 } },
  { id: 'layered_ochre', icon: '🧱', label: 'Layered Ochre', shortDesc: 'Bold warm ochre-sandstone terraced cliff walls with deep fault-broken bedding shelves.', palette: PAL_OCHRE, params: { ...BASE_PARAMS, blockScale: 1.12, strataStepping: 0.88, strataTilt: 0.02, fissureDepth: 0.44 } },
  { id: 'granite_boulders', icon: '🪨', label: 'Glacial Granite', shortDesc: 'Massive broad weathered granite rock plates & monolith flanks with heavy base scree.', palette: PAL_GRANITE, params: { ...BASE_PARAMS, blockScale: 1.28, cleavageSharpness: 0.56, strataStepping: 0.24, talusAmount: 0.80 } },
  { id: 'alpine_frost', icon: '❄️', label: 'Alpine Frost Crag', shortDesc: 'Soaring frost-shattered mountain arêtes with tall vertical fins, deep chimneys & snow-dusted ledges.', palette: PAL_ALPINE, params: { ...BASE_PARAMS, protrusion: 1.18, cleavageSharpness: 0.94, strataStepping: 0.44, fissureDepth: 0.68, mossCap: 0.62 } },
  { id: 'terrain_only', icon: '🚫', label: 'Off (Heightmap)', shortDesc: 'Disables 3D procedural rock cliff meshes to compare against the bare underlying heightmap.', palette: PAL_KARST, params: { ...BASE_PARAMS } },
];

export const CLIFF_PRESET_MAP: Record<CliffRockPreset, CliffPresetDef> = Object.fromEntries(
  CLIFF_PRESET_DEFS.map((d) => [d.id, d]),
) as Record<CliffRockPreset, CliffPresetDef>;

export const VALID_CLIFF_PRESETS = new Set<string>(CLIFF_PRESET_DEFS.map((d) => d.id));

export function cloneCliffPresetParams(preset: CliffRockPreset): CliffGeneratorParams {
  return { ...(CLIFF_PRESET_MAP[preset] ?? CLIFF_PRESET_MAP.auto_regional).params };
}

export function clampCliffParams(p: Partial<CliffGeneratorParams> | undefined, base: CliffGeneratorParams): CliffGeneratorParams {
  const num = (v: unknown, fb: number, lo: number, hi: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb;
  return {
    blockScale: num(p?.blockScale, base.blockScale, 0.5, 2.0),
    density: num(p?.density, base.density, 0.4, 1.75),
    protrusion: num(p?.protrusion, base.protrusion, 0.3, 1.8),
    cleavageSharpness: num(p?.cleavageSharpness, base.cleavageSharpness, 0.2, 1.0),
    strataStepping: num(p?.strataStepping, base.strataStepping, 0.0, 1.0),
    strataTilt: num(p?.strataTilt, base.strataTilt, -0.6, 0.6),
    fissureDepth: num(p?.fissureDepth, base.fissureDepth, 0.0, 1.0),
    talusAmount: num(p?.talusAmount, base.talusAmount, 0.0, 1.0),
    mossCap: num(p?.mossCap, base.mossCap, 0.0, 1.0),
    slopeThreshold: num(p?.slopeThreshold, base.slopeThreshold, 0.52, 1.25),
  };
}

export function getCliffSettingsSignature(preset: CliffRockPreset, params: CliffGeneratorParams): string {
  return `${preset}:${Object.values(params).map((v) => v.toFixed(2)).join(',')}`;
}

interface RegionGeoStyle {
  pal: CliffPalette; tiltAdd: number; fissMul: number; mossMul: number; sharpMul: number;
  pillarAspect: number; strataMul: number; blockScaleMul: number;
}
const REGION_STYLE_MAP: Record<string, RegionGeoStyle> = {
  montaillou: { pal: PAL_KARST, tiltAdd: 0.0, fissMul: 1.05, mossMul: 0.92, sharpMul: 1.06, pillarAspect: 2.35, strataMul: 1.15, blockScaleMul: 1.02 },
  prades_village: { pal: PAL_KARST, tiltAdd: 0.02, fissMul: 0.95, mossMul: 1.02, sharpMul: 1.0, pillarAspect: 2.2, strataMul: 1.10, blockScaleMul: 1.0 },
  comus_pastures: { pal: PAL_KARST, tiltAdd: 0.04, fissMul: 1.08, mossMul: 0.96, sharpMul: 1.06, pillarAspect: 2.5, strataMul: 1.12, blockScaleMul: 1.05 },
  gorges_de_la_frau: { pal: PAL_GORGE, tiltAdd: -0.03, fissMul: 1.32, mossMul: 1.25, sharpMul: 1.12, pillarAspect: 2.4, strataMul: 1.28, blockScaleMul: 1.12 },
  river_shrine: { pal: PAL_GORGE, tiltAdd: 0.0, fissMul: 1.22, mossMul: 1.32, sharpMul: 1.04, pillarAspect: 2.2, strataMul: 1.18, blockScaleMul: 1.05 },
  sunken_abbey: { pal: PAL_GORGE, tiltAdd: 0.02, fissMul: 1.20, mossMul: 1.22, sharpMul: 1.08, pillarAspect: 2.15, strataMul: 1.24, blockScaleMul: 1.08 },
  montsegur_crag: { pal: PAL_ALPINE, tiltAdd: 0.10, fissMul: 1.22, mossMul: 0.72, sharpMul: 1.15, pillarAspect: 3.15, strataMul: 0.56, blockScaleMul: 1.08 },
  shepherd_passes: { pal: PAL_ALPINE, tiltAdd: 0.06, fissMul: 1.18, mossMul: 0.78, sharpMul: 1.14, pillarAspect: 3.05, strataMul: 0.62, blockScaleMul: 1.12 },
  camurac_frontier: { pal: PAL_ALPINE, tiltAdd: -0.05, fissMul: 1.16, mossMul: 0.84, sharpMul: 1.10, pillarAspect: 2.55, strataMul: 1.05, blockScaleMul: 1.14 },
  silver_mines: { pal: PAL_SLATE, tiltAdd: 0.24, fissMul: 1.28, mossMul: 0.58, sharpMul: 1.16, pillarAspect: 2.55, strataMul: 1.08, blockScaleMul: 0.94 },
  watchtower_ridge: { pal: PAL_SLATE, tiltAdd: 0.20, fissMul: 1.26, mossMul: 0.54, sharpMul: 1.16, pillarAspect: 2.75, strataMul: 0.92, blockScaleMul: 0.94 },
  hamlet_switchback: { pal: PAL_OCHRE, tiltAdd: -0.02, fissMul: 1.0, mossMul: 0.95, sharpMul: 1.02, pillarAspect: 2.15, strataMul: 1.22, blockScaleMul: 1.0 },
  wheat_farms: { pal: PAL_OCHRE, tiltAdd: 0.0, fissMul: 0.92, mossMul: 1.10, sharpMul: 0.96, pillarAspect: 2.0, strataMul: 1.12, blockScaleMul: 1.02 },
  pine_crossroads: { pal: PAL_OCHRE, tiltAdd: 0.02, fissMul: 0.95, mossMul: 1.15, sharpMul: 0.98, pillarAspect: 2.0, strataMul: 1.10, blockScaleMul: 1.0 },
  valfoix: { pal: PAL_OCHRE, tiltAdd: 0.0, fissMul: 0.92, mossMul: 1.04, sharpMul: 0.96, pillarAspect: 2.0, strataMul: 1.10, blockScaleMul: 1.0 },
  ax_les_thermes: { pal: PAL_GRANITE, tiltAdd: 0.04, fissMul: 1.02, mossMul: 1.05, sharpMul: 0.86, pillarAspect: 1.85, strataMul: 0.48, blockScaleMul: 1.26 },
  wild_mountains: { pal: PAL_ALPINE, tiltAdd: 0.05, fissMul: 1.16, mossMul: 0.76, sharpMul: 1.12, pillarAspect: 3.10, strataMul: 0.68, blockScaleMul: 1.16 },
};

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};
const srgbLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hexRgb = (h: number): [number, number, number] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

function hash3(x: number, y: number, z: number, s: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647) + Math.imul(s | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function hashInt(id: number, salt: number): number {
  let h = (Math.imul(id | 0, 2246822519) + Math.imul(salt | 0, 3266489917)) | 0;
  h = Math.imul(h ^ (h >>> 15), 668265263);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
function noise3(x: number, y: number, z: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const x00 = lerp(hash3(ix, iy, iz, s), hash3(ix + 1, iy, iz, s), ux);
  const x10 = lerp(hash3(ix, iy + 1, iz, s), hash3(ix + 1, iy + 1, iz, s), ux);
  const x01 = lerp(hash3(ix, iy, iz + 1, s), hash3(ix + 1, iy, iz + 1, s), ux);
  const x11 = lerp(hash3(ix, iy + 1, iz + 1, s), hash3(ix + 1, iy + 1, iz + 1, s), ux);
  return lerp(lerp(x00, x10, uy), lerp(x01, x11, uy), uz) * 2 - 1;
}
function fbm3(x: number, y: number, z: number, s: number): number {
  return noise3(x, y, z, s) * 0.65 + noise3(x * 2.07, y * 2.07, z * 2.07, s + 97) * 0.35;
}

interface VoronoiRes { d1: number; d2: number; id1: number; cx: number; cy: number; cz: number; }
const _vOutA: VoronoiRes = { d1: 0, d2: 0, id1: 0, cx: 0, cy: 0, cz: 0 };
const _vOutB: VoronoiRes = { d1: 0, d2: 0, id1: 0, cx: 0, cy: 0, cz: 0 };
function voronoi3(x: number, y: number, z: number, seed: number, out: VoronoiRes): VoronoiRes {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let d1Sq = 1e9, d2Sq = 1e9, id1 = 0, cx = x, cy = y, cz = z;
  for (let dz = -1; dz <= 1; dz++) {
    const kz = iz + dz;
    for (let dy = -1; dy <= 1; dy++) {
      const ky = iy + dy;
      for (let dx = -1; dx <= 1; dx++) {
        const kx = ix + dx;
        const cid = (Math.imul(kx, 73856093) ^ Math.imul(ky, 19349663) ^ Math.imul(kz, 83492791) ^ seed) >>> 0;
        const sx = kx + 0.11 + hashInt(cid, 1) * 0.78;
        const sy = ky + 0.11 + hashInt(cid, 2) * 0.78;
        const sz = kz + 0.11 + hashInt(cid, 3) * 0.78;
        const ddx = x - sx, ddy = y - sy, ddz = z - sz;
        const dSq = ddx * ddx + ddy * ddy + ddz * ddz;
        if (dSq < d1Sq) { d2Sq = d1Sq; d1Sq = dSq; id1 = cid; cx = sx; cy = sy; cz = sz; }
        else if (dSq < d2Sq) { d2Sq = dSq; }
      }
    }
  }
  out.d1 = Math.sqrt(d1Sq); out.d2 = Math.sqrt(d2Sq); out.id1 = id1; out.cx = cx; out.cy = cy; out.cz = cz;
  return out;
}

interface PolyTemplate { verts: Float32Array; tris: Uint16Array; vCount: number; tCount: number; }
function buildTalusPoly(): PolyTemplate {
  const raw = new THREE.IcosahedronGeometry(1.0, 0), pa = raw.getAttribute('position'), keyMap = new Map<string, number>();
  const uniq: number[] = [], tris: number[] = [];
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let vi = keyMap.get(k);
    if (vi === undefined) { vi = uniq.length / 3; keyMap.set(k, vi); uniq.push(x, y, z); }
    tris.push(vi);
  }
  raw.dispose();
  return { verts: new Float32Array(uniq), tris: new Uint16Array(tris), vCount: uniq.length / 3, tCount: tris.length / 3 };
}
const TALUS_POLY = buildTalusPoly();

const BRIDGE_ARCH_SET = new Set([
  'kit_timber_trestle_bridge', 'kit_chasm_stone_bridge', 'terrain_stone_bridge',
  'kit_canyon_natural_arch', 'terrain_cliff_arch', 'kit_cliff_overhang',
]);
const WALL_CREST_PREFIXES = [
  'kit_castellas_bailey_wall', 'kit_castrum_perimeter_wall', 'kit_castrum_round_turret',
  'kit_bastion_dark_wall', 'kit_montsegur_ruin_wall', 'kit_abbey_precinct_wall',
  'kit_drystone_wall', 'kit_drystone_corner', 'kit_palisade_wall', 'kit_city_wall',
  'terrain_city_corner_tower', 'kit_river_quay',
];
const CLEAR_PREFIXES = [
  'bldg_', 'kit_occitan_', 'kit_alpine_', 'kit_comus_', 'kit_valfoix_', 'kit_castellas_', 'kit_thermal_',
  'kit_abbey_', 'kit_castrum_', 'kit_drystone_', 'kit_palisade_', 'kit_bastion_', 'kit_montsegur_',
  'kit_city_', 'kit_churchyard_', 'kit_camurac_', 'kit_cliff_ledge', 'kit_cliff_stone_steps',
  'kit_stone_staircase', 'kit_retaining_wall', 'kit_limestone_cave', 'kit_cliff_crypt', 'kit_granary_cellar',
  'kit_smuggler_cliff', 'kit_mine_', 'kit_quarry_', 'kit_smelting_', 'kit_watchtower_', 'kit_stone_millrace',
  'kit_toll_gatehouse', 'kit_inquisition_', 'kit_border_watch',
];
const CLEAR_EXACT = new Set([
  'terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill', 'terrain_watchtower',
  'terrain_chateau_ruin', 'terrain_mine_entrance', 'terrain_city_gate', 'terrain_stone_well',
  'prop_town_fountain_plaza', 'kit_watch_chapel_knoll', 'kit_standing_stone_ring',
  'prop_wooden_dock_pier', 'kit_stepping_stone_ford',
]);

export interface ZoneCliffContext {
  W: number; D: number;
  slope: Float32Array; snx: Float32Array; snz: Float32Array;
  clearance: Float32Array; ceilingY: Float32Array; regionGrid: string[]; regCols: number; regRows: number;
}
const zoneContextCache = new WeakMap<WorldZoneData, ZoneCliffContext>();

function resolveInstLocalBox(asset: string, sc: number): [number, number, number, number] {
  const fp = getAssetFootprint(asset);
  if (!fp || fp.kind === 'none') return [-1.6 * sc, 1.6 * sc, -1.6 * sc, 1.6 * sc];
  if (fp.kind === 'obb') return [fp.x0 * sc, fp.x1 * sc, fp.z0 * sc, fp.z1 * sc];
  if (fp.kind === 'circle') {
    const r = fp.radius * sc;
    return [(fp.cx * sc) - r, (fp.cx * sc) + r, (fp.cz * sc) - r, (fp.cz * sc) + r];
  }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const b of fp.boxes) {
    if (b.x0 < x0) x0 = b.x0; if (b.x1 > x1) x1 = b.x1;
    if (b.z0 < z0) z0 = b.z0; if (b.z1 > z1) z1 = b.z1;
  }
  const ws = fp.walkSurface;
  if (ws && ws.type !== 'pyramid_dais') {
    if (ws.x0 < x0) x0 = ws.x0; if (ws.x1 > x1) x1 = ws.x1;
    if (ws.z0 < z0) z0 = ws.z0; if (ws.z1 > z1) z1 = ws.z1;
  }
  return Number.isFinite(x0) ? [x0 * sc, x1 * sc, z0 * sc, z1 * sc] : [-1.6 * sc, 1.6 * sc, -1.6 * sc, 1.6 * sc];
}

export function getZoneCliffContext(zone: WorldZoneData): ZoneCliffContext {
  const hit = zoneContextCache.get(zone);
  if (hit) return hit;
  ensureZoneTerrainUnpacked(zone);
  const W = zone.width, D = zone.depth, N = W * D, H = zone.height, T = zone.tileType;
  const slope = new Float32Array(N), gnx = new Float32Array(N), gnz = new Float32Array(N);
  for (let z = 1; z < D - 1; z++) {
    const r = z * W;
    for (let x = 1; x < W - 1; x++) {
      const i = r + x, dx = (H[i + 1] - H[i - 1]) * 0.5, dz = (H[i + W] - H[i - W]) * 0.5;
      const sl = Math.hypot(dx, dz), inv = 1 / Math.sqrt(dx * dx + dz * dz + 1);
      slope[i] = sl; gnx[i] = -dx * inv; gnz[i] = -dz * inv;
    }
  }
  const snx = new Float32Array(N), snz = new Float32Array(N);
  for (let z = 2; z < D - 2; z++) {
    const r = z * W;
    for (let x = 2; x < W - 2; x++) {
      const i = r + x;
      const ax = (gnx[i] * 2 + gnx[i - 1] + gnx[i + 1] + gnx[i - W] + gnx[i + W]) / 6;
      const az = (gnz[i] * 2 + gnz[i - 1] + gnz[i + 1] + gnz[i - W] + gnz[i + W]) / 6;
      const len = Math.hypot(ax, az) || 1;
      snx[i] = ax / len; snz[i] = az / len;
    }
  }
  const blocked = new Uint8Array(N), ceilingY = new Float32Array(N).fill(1e4);
  for (let i = 0; i < N; i++) {
    const tt = T[i];
    if (tt === 3 || tt === 8 || tt === 13) blocked[i] = 1;
    else if ((tt === 4 || tt === 5 || tt === 6) && slope[i] < 0.72) blocked[i] = 1;
  }
  for (const inst of zone.instances) {
    const a = inst.asset, isBridge = BRIDGE_ARCH_SET.has(a);
    const isWallCrest = !isBridge && WALL_CREST_PREFIXES.some((p) => a.startsWith(p));
    const isBlock = !isBridge && !isWallCrest && (CLEAR_EXACT.has(a) || CLEAR_PREFIXES.some((p) => a.startsWith(p)));
    if (!isBridge && !isWallCrest && !isBlock) continue;
    const sc = inst.scale || 1, yaw = inst.yaw || 0, cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const [bx0, bx1, bz0, bz1] = resolveInstLocalBox(a, sc);
    const isRetain = a.startsWith('kit_retaining_wall'), isGate = isBlock && a.includes('gate');
    const pad = isBridge ? 0.60 : isWallCrest ? 1.45 : isRetain ? 0.70 : 0.28;
    const x0 = bx0 - pad, x1 = bx1 + pad, z0 = bz0 - pad, z1 = bz1 + pad;
    const ri = Math.ceil(Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))));
    const instY = inst.y ?? H[clamp(Math.round(inst.z), 0, D - 1) * W + clamp(Math.round(inst.x), 0, W - 1)];
    for (let z = Math.max(0, Math.floor(inst.z - ri)); z <= Math.min(D - 1, Math.ceil(inst.z + ri)); z++) {
      const row = z * W, dz = z - inst.z;
      for (let x = Math.max(0, Math.floor(inst.x - ri)); x <= Math.min(W - 1, Math.ceil(inst.x + ri)); x++) {
        const dx = x - inst.x, lx = dx * cosY - dz * sinY, lz = dx * sinY + dz * cosY;
        if (lx < x0 || lx > x1 || lz < z0 || lz > z1) continue;
        const idx = row + x;
        if (isBridge) {
          const cap = instY - 0.18;
          if (cap < ceilingY[idx]) ceilingY[idx] = cap;
        } else if (isWallCrest) {
          const cap = instY + 0.08;
          if (cap < ceilingY[idx]) ceilingY[idx] = cap;
          if (slope[idx] < 0.62 && H[idx] >= instY - 0.65) blocked[idx] = 1;
        } else if (isGate) {
          if (H[idx] >= instY - 0.85) blocked[idx] = 1;
          else if (instY + 0.05 < ceilingY[idx]) ceilingY[idx] = instY + 0.05;
        } else {
          blocked[idx] = 1;
        }
      }
    }
  }
  const clearance = new Float32Array(N);
  for (let i = 0; i < N; i++) clearance[i] = blocked[i] ? 0 : 12;
  for (let z = 0; z < D; z++) for (let x = 0, r = z * W; x < W; x++) {
    let d = clearance[r + x]; if (!d) continue;
    if (x > 0) d = Math.min(d, clearance[r + x - 1] + 1);
    if (z > 0) d = Math.min(d, clearance[r - W + x] + 1);
    clearance[r + x] = d;
  }
  for (let z = D - 1; z >= 0; z--) for (let x = W - 1, r = z * W; x >= 0; x--) {
    let d = clearance[r + x]; if (!d) continue;
    if (x < W - 1) d = Math.min(d, clearance[r + x + 1] + 1);
    if (z < D - 1) d = Math.min(d, clearance[r + W + x] + 1);
    clearance[r + x] = d;
  }
  const regSums = new Map<string, { sx: number; sz: number; n: number }>();
  for (const inst of zone.instances) {
    if (!inst.region || inst.region.startsWith('wild_')) continue;
    const e = regSums.get(inst.region) ?? { sx: 0, sz: 0, n: 0 };
    e.sx += inst.x; e.sz += inst.z; e.n++; regSums.set(inst.region, e);
  }
  const regCenters = [...regSums.entries()].map(([id, v]) => ({ id, x: v.sx / v.n, z: v.sz / v.n }));
  const regCols = Math.ceil(W / 16), regRows = Math.ceil(D / 16), regionGrid = new Array<string>(regCols * regRows);
  for (let rz = 0; rz < regRows; rz++) for (let rx = 0; rx < regCols; rx++) {
    const wx = rx * 16 + 8, wz = rz * 16 + 8;
    let bestId = 'wild_mountains', bestD = 115 * 115;
    for (const rc of regCenters) {
      const dd = (rc.x - wx) ** 2 + (rc.z - wz) ** 2;
      if (dd < bestD) { bestD = dd; bestId = rc.id; }
    }
    regionGrid[rz * regCols + rx] = bestId;
  }
  const ctx: ZoneCliffContext = { W, D, slope, snx, snz, clearance, ceilingY, regionGrid, regCols, regRows };
  zoneContextCache.set(zone, ctx);
  return ctx;
}

function evalCornerWeight(idx: number, slope: Float32Array, T: Uint8Array | number[], clearance: Float32Array, minSl: number): number {
  const sl = slope[idx], tt = T[idx];
  const effSl = tt === 7 ? Math.max(sl, minSl * 1.14 * smoothstep(minSl * 0.50, minSl * 0.80, sl)) : sl;
  return smoothstep(minSl * 0.72, minSl * 1.06, effSl) * smoothstep(0.38, 1.75, clearance[idx]);
}

export function selectCliffFaces(zone: WorldZoneData, filter: CliffSelectionFilter = {}): CliffFaceSample[] {
  if (filter.explicitFaces) return [...filter.explicitFaces];
  ensureZoneTerrainUnpacked(zone);
  const ctx = getZoneCliffContext(zone), { W, D, slope, snx, snz, clearance, ceilingY, regionGrid, regCols } = ctx;
  const H = zone.height, T = zone.tileType, minSl = filter.minSlope ?? 0.68;
  const x0 = Math.max(2, Math.floor(filter.bounds?.x0 ?? 2)), x1 = Math.min(W - 3, Math.ceil(filter.bounds?.x1 ?? W - 3));
  const z0 = Math.max(2, Math.floor(filter.bounds?.z0 ?? 2)), z1 = Math.min(D - 3, Math.ceil(filter.bounds?.z1 ?? D - 3));
  const out: CliffFaceSample[] = [];
  for (let gz = z0; gz <= z1; gz++) {
    const row = gz * W;
    for (let gx = x0; gx <= x1; gx++) {
      const i = row + gx;
      const w00 = evalCornerWeight(i, slope, T, clearance, minSl);
      const w10 = evalCornerWeight(i + 1, slope, T, clearance, minSl);
      const w01 = evalCornerWeight(i + W, slope, T, clearance, minSl);
      const w11 = evalCornerWeight(i + W + 1, slope, T, clearance, minSl);
      if (filter.faceMask) {
        if (!filter.faceMask[i]) continue;
      } else {
        if (Math.max(w00, w10, w01, w11) < 0.08) continue;
        if (clearance[i] < 0.45 && Math.max(clearance[i + 1], clearance[i + W], clearance[i + W + 1]) < 0.95) continue;
      }
      const regId = regionGrid[(gz >> 4) * regCols + (gx >> 4)] ?? 'wild_mountains';
      if (filter.regionIds && !filter.regionIds.has(regId)) continue;
      const nx = snx[i], nz = snz[i], sl = slope[i], ny = 1 / Math.sqrt(sl * sl + 1);
      const h00 = H[i], h10 = H[i + 1], h01 = H[i + W], h11 = H[i + W + 1];
      const yLow = Math.min(h00, h10, h01, h11), yHigh = Math.max(h00, h10, h01, h11);
      const tx = clamp(Math.round(gx + nx * 1.6), 1, W - 2), tz = clamp(Math.round(gz + nz * 1.6), 1, D - 2);
      const cx2 = clamp(Math.round(gx - nx * 1.5), 1, W - 2), cz2 = clamp(Math.round(gz - nz * 1.5), 1, D - 2);
      out.push({
        gx, gz, wx: gx + 0.5, wy: (h00 + h10 + h01 + h11) * 0.25, wz: gz + 0.5,
        nx, ny, nz, slope: sl, yLow, yHigh,
        isToe: slope[tz * W + tx] < minSl * 0.65 && sl >= minSl * 0.9,
        isCrest: slope[cz2 * W + cx2] < minSl * 0.65,
        clearance: clearance[i], ceilingY: ceilingY[i], regionId: regId, tileType: T[i],
        h00, h10, h01, h11, w00, w10, w01, w11,
      });
    }
  }
  return out;
}

interface SheetVert {
  wx: number; wz: number; baseY: number; nx: number; nz: number; slope: number;
  w: number; ceilY: number; regId: string; blkId: number; macEdge: number; blkEdge: number; uBed: number;
  px: number; py: number; pz: number;
}

export function generateCliffGeometryFromSelection(
  faces: readonly CliffFaceSample[],
  params: CliffGeneratorParams,
  opts: { preset?: CliffRockPreset; lodTier?: 0 | 1 | 2 | 3; waterLevel?: number; snowLineY?: number; seed?: number; zone?: WorldZoneData } = {},
): CliffGeometryOutput {
  const preset = opts.preset ?? 'auto_regional';
  if (preset === 'terrain_only' || faces.length === 0) {
    return { geometry: new THREE.BufferGeometry(), rockCount: 0, triCount: 0 };
  }
  const lodTier = opts.lodTier ?? 0, baseSeed = opts.seed ?? 1310, snowY = opts.snowLineY ?? 68.5;
  const zone = opts.zone, zCtx = zone ? getZoneCliffContext(zone) : null;
  const minSl = params.slopeThreshold;
  const defPal = (CLIFF_PRESET_MAP[preset] ?? CLIFF_PRESET_MAP.auto_regional).palette;

  // Bold stylized facet grid: LOD0=1.0m (clean chiseled rock planes, zero 0.5m micro-crumple), LOD1=1.0m, LOD2=2.0m, LOD3=4.0m
  const step = lodTier <= 1 ? 1.0 : lodTier === 2 ? 2.0 : 4.0;
  const quadMap = new Map<number, { qx: number; qz: number; f: CliffFaceSample }>();
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    if (lodTier <= 1) {
      quadMap.set(f.gz * 131072 + f.gx, { qx: f.gx, qz: f.gz, f });
    } else {
      const shift = lodTier === 2 ? 1 : 2, qx = f.gx >> shift, qz = f.gz >> shift, k = qz * 131072 + qx;
      const prev = quadMap.get(k);
      if (!prev || f.slope > prev.f.slope) quadMap.set(k, { qx, qz, f });
    }
  }

  // Synthesize or sample shared vertices directly from zone-global grid (bit-exact across 64x64 chunk seams!)
  const vertMap = new Map<number, number>();
  const verts: SheetVert[] = [];
  const sampleFallback = (wx: number, wz: number, f: CliffFaceSample): SheetVert => {
    const u = clamp(wx - f.gx, 0, 1), v = clamp(wz - f.gz, 0, 1);
    let h00 = f.h00, h10 = f.h10, h01 = f.h01, h11 = f.h11;
    if (h00 === undefined || h10 === undefined || h01 === undefined || h11 === undefined) {
      const dhx = -f.nx * f.slope, dhz = -f.nz * f.slope;
      h00 = f.wy - 0.5 * (dhx + dhz); h10 = f.wy + 0.5 * (dhx - dhz);
      h01 = f.wy + 0.5 * (-dhx + dhz); h11 = f.wy + 0.5 * (dhx + dhz);
    }
    const baseY = lerp(lerp(h00, h10, u), lerp(h01, h11, u), v);
    const w00 = f.w00 ?? 0.95, w10 = f.w10 ?? 0.95, w01 = f.w01 ?? 0.95, w11 = f.w11 ?? 0.95;
    const w = lerp(lerp(w00, w10, u), lerp(w01, w11, u), v);
    return { wx, wz, baseY, nx: f.nx, nz: f.nz, slope: f.slope, w, ceilY: f.ceilingY ?? 1e4, regId: f.regionId, blkId: 0, macEdge: 1, blkEdge: 1, uBed: 0, px: wx, py: baseY, pz: wz };
  };

  const getOrCreateVert = (vx: number, vz: number, f: CliffFaceSample): number => {
    const key = vz * 131072 + vx;
    const ex = vertMap.get(key);
    if (ex !== undefined) return ex;
    const wx = vx * step, wz = vz * step;
    let sv: SheetVert;
    if (zone && zCtx) {
      const W = zCtx.W, D = zCtx.D, H = zone.height, T = zone.tileType;
      const gx = clamp(Math.floor(wx), 1, W - 2), gz = clamp(Math.floor(wz), 1, D - 2);
      const u = wx - gx, v = wz - gz, i00 = gz * W + gx;
      const i10 = i00 + 1, i01 = i00 + W, i11 = i00 + W + 1;
      const baseY = lerp(lerp(H[i00], H[i10], u), lerp(H[i01], H[i11], u), v);
      const nxRaw = lerp(lerp(zCtx.snx[i00], zCtx.snx[i10], u), lerp(zCtx.snx[i01], zCtx.snx[i11], u), v);
      const nzRaw = lerp(lerp(zCtx.snz[i00], zCtx.snz[i10], u), lerp(zCtx.snz[i01], zCtx.snz[i11], u), v);
      const nLen = Math.hypot(nxRaw, nzRaw) || 1;
      const sl = lerp(lerp(zCtx.slope[i00], zCtx.slope[i10], u), lerp(zCtx.slope[i01], zCtx.slope[i11], u), v);
      const w00 = evalCornerWeight(i00, zCtx.slope, T, zCtx.clearance, minSl);
      const w10 = evalCornerWeight(i10, zCtx.slope, T, zCtx.clearance, minSl);
      const w01 = evalCornerWeight(i01, zCtx.slope, T, zCtx.clearance, minSl);
      const w11 = evalCornerWeight(i11, zCtx.slope, T, zCtx.clearance, minSl);
      const w = lerp(lerp(w00, w10, u), lerp(w01, w11, u), v);
      const ceilY = Math.min(zCtx.ceilingY[i00], u > 0 ? zCtx.ceilingY[i10] : 1e4, v > 0 ? zCtx.ceilingY[i01] : 1e4, u > 0 && v > 0 ? zCtx.ceilingY[i11] : 1e4);
      const regId = zCtx.regionGrid[(gz >> 4) * zCtx.regCols + (gx >> 4)] ?? f.regionId;
      sv = { wx, wz, baseY, nx: nxRaw / nLen, nz: nzRaw / nLen, slope: sl, w, ceilY, regId, blkId: 0, macEdge: 1, blkEdge: 1, uBed: 0, px: wx, py: baseY, pz: wz };
    } else {
      sv = sampleFallback(wx, wz, f);
    }
    const id = verts.length;
    verts.push(sv);
    vertMap.set(key, id);
    return id;
  };

  interface QuadRec { a: number; b: number; c: number; d: number; qx: number; qz: number; }
  const quads: QuadRec[] = [];
  for (const q of quadMap.values()) {
    const a = getOrCreateVert(q.qx, q.qz, q.f);
    const b = getOrCreateVert(q.qx + 1, q.qz, q.f);
    const c = getOrCreateVert(q.qx, q.qz + 1, q.f);
    const d = getOrCreateVert(q.qx + 1, q.qz + 1, q.f);
    quads.push({ a, b, c, d, qx: q.qx, qz: q.qz });
  }

  // Displace every shared vertex with continuous 3D Voronoi-Planar & Faulted-Strata displacement
  const visitedBlocks = new Set<number>();
  const densSqrt = Math.sqrt(Math.max(0.35, params.density));
  for (let i = 0; i < verts.length; i++) {
    const sv = verts[i];
    const regInfo = preset === 'auto_regional' ? (REGION_STYLE_MAP[sv.regId] ?? REGION_STYLE_MAP.wild_mountains) : null;
    const effScale = params.blockScale * (regInfo ? regInfo.blockScaleMul : 1.0);
    const effSharp = clamp(params.cleavageSharpness * (regInfo ? regInfo.sharpMul : 1.0), 0.2, 1.0);
    const effTilt = params.strataTilt + (regInfo ? regInfo.tiltAdd : 0);
    const effFiss = clamp(params.fissureDepth * (regInfo ? regInfo.fissMul : 1.0), 0, 1.35);
    const effStrata = clamp(params.strataStepping * (regInfo ? regInfo.strataMul : 1.0), 0, 1.15);
    const pAsp = regInfo ? regInfo.pillarAspect : (preset === 'alpine_frost' ? 3.1 : preset === 'granite_boulders' ? 1.7 : 2.35);

    const { wx, baseY, wz, nx, nz, w } = sv;
    const tx = -nz, tz = nx;
    const lowW = fbm3(wx * 0.042, baseY * 0.036, wz * 0.042, baseSeed + 17);
    const wxW = wx + lowW * 1.65;
    const wyW = baseY + fbm3(wx * 0.04, baseY * 0.04, wz * 0.04, baseSeed + 61) * 1.25;
    const wzW = wz + fbm3(wx * 0.042, baseY * 0.036, wz * 0.042, baseSeed + 109) * 1.65;

    // 1. Macro soaring vertical buttress pillars & deep vertical chimneys (monumental alpine rock ribs!)
    const sMacH = 8.4 * effScale, sMacV = sMacH * pAsp;
    const vMac = voronoi3(wxW / sMacH, wyW / sMacV, wzW / sMacH, baseSeed + 313, _vOutA);
    const macEdge = clamp((vMac.d2 - vMac.d1) * 1.75, 0, 1);
    const macRelief = 0.28 + hashInt(vMac.id1, 11) * 0.92;
    const macFault = (hashInt(vMac.id1, 19) - 0.5) * 5.2;

    // 2. Broad chiseled planar cleavage rock slabs (3.6m x 5.8m slabs for clean flat low-poly planes, zero micro-crumple!)
    const dSc = effScale / densSqrt;
    const sBlkH = 3.65 * dSc, sBlkV = 5.75 * dSc;
    const vBlk = voronoi3(wxW / sBlkH, wyW / sBlkV, wzW / sBlkH, baseSeed + 733, _vOutB);
    visitedBlocks.add(vBlk.id1);
    const blkEdge = clamp((vBlk.d2 - vBlk.d1) * 2.25, 0, 1);
    const blkDepth = (hashInt(vBlk.id1, 23) - 0.26) * 0.96;
    const tiltTang = (hashInt(vBlk.id1, 29) - 0.5) * 0.72 * effSharp;
    const tiltVert = (hashInt(vBlk.id1, 37) - 0.36) * 0.44 * effSharp;
    const relX = wxW - vBlk.cx * sBlkH, relY = wyW - vBlk.cy * sBlkV, relZ = wzW - vBlk.cz * sBlkH;
    const relTang = clamp(relX * tx + relZ * tz, -3.2 * dSc, 3.2 * dSc);
    const relVert = clamp(relY, -4.0 * dSc, 4.0 * dSc);
    const inBlk = smoothstep(0.0, 0.22, blkEdge);
    const planarSlab = (blkDepth + relTang * tiltTang + relVert * tiltVert) * inBlk;
    const buttressPush = 0.36 + 1.05 * macRelief * smoothstep(0.06, 0.76, macEdge);

    // 3. Monumental fault-broken stepped strata courses (4.2m benches: sheer rock risers + clean mossy/snowy ledges)
    const bedH = 4.20 * effScale;
    const bedCoord = (baseY + (wx * 0.82 + wz * 0.57) * effTilt + macFault + lowW * 2.2) / bedH;
    const uBed = bedCoord - Math.floor(bedCoord);
    const riser = uBed < 0.80 ? (uBed / 0.80) : 1.0 - smoothstep(0.82, 0.98, uBed);
    const strataOut = (riser - 0.34) * effStrata * 1.08 * effScale;
    const strataY = (0.5 - uBed) * smoothstep(0.76, 0.94, uBed) * effStrata * 0.62 * effScale;

    // 4. Deep vertical chimney gullies, clean block joint cracks & undercut bedding seams
    const gullyCut = Math.pow(1 - smoothstep(0.0, 0.28, macEdge), 1.50) * effFiss * 1.15;
    const crackCut = Math.pow(1 - smoothstep(0.0, 0.21, blkEdge), 1.55) * effFiss * 0.58;
    const seamCut = smoothstep(0.87, 0.96, uBed) * (1 - smoothstep(0.96, 1.0, uBed)) * effStrata * 0.42;

    const slopeGain = clamp(0.80 + sv.slope * 0.22, 0.84, 1.52);
    const rawOut = Math.max(0.10, (0.42 + (buttressPush + planarSlab * 0.90 + strataOut - gullyCut - crackCut - seamCut) * params.protrusion) * slopeGain);
    const finalOut = lerp(-0.08, rawOut, w);
    const rawY = baseY + (strataY + planarSlab * 0.20 * effSharp) * w - (1 - w) * 0.05;
    sv.px = wx + nx * finalOut;
    sv.py = Math.min(sv.ceilY, rawY);
    sv.pz = wz + nz * finalOut;
    sv.blkId = vBlk.id1; sv.macEdge = macEdge; sv.blkEdge = blkEdge; sv.uBed = uBed;
  }

  // Detect open perimeter & chunk boundary edges for buried root skirts (zero floating edges or LOD seams!)
  const skirtEdges: Array<[number, number]> = [];
  for (let i = 0; i < quads.length; i++) {
    const q = quads[i], qx = q.qx, qz = q.qz;
    if (!quadMap.has((qz - 1) * 131072 + qx)) skirtEdges.push([q.b, q.a]);
    if (!quadMap.has((qz + 1) * 131072 + qx)) skirtEdges.push([q.c, q.d]);
    if (!quadMap.has(qz * 131072 + (qx - 1))) skirtEdges.push([q.a, q.c]);
    if (!quadMap.has(qz * 131072 + (qx + 1))) skirtEdges.push([q.d, q.b]);
  }
  const skirtVertMap = new Map<number, number>();
  const skirtBase = verts.length;
  const skirtOrigIdx: number[] = [];
  const getSkirtVert = (vi: number): number => {
    let si = skirtVertMap.get(vi);
    if (si !== undefined) return si;
    si = skirtBase + skirtOrigIdx.length;
    skirtOrigIdx.push(vi);
    skirtVertMap.set(vi, si);
    return si;
  };
  for (let i = 0; i < skirtEdges.length; i++) { getSkirtVert(skirtEdges[i][0]); getSkirtVert(skirtEdges[i][1]); }

  // Sparse grounded cliff-toe talus scree (LOD0 only, clustered at genuine flat cliff bases!)
  interface TalusJob { cx: number; cy: number; cz: number; rx: number; ry: number; rz: number; yaw: number; seed: number; regId: string; }
  const talusJobs: TalusJob[] = [];
  if (lodTier === 0 && params.talusAmount > 0.05) {
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      if (!f.isToe || f.clearance < 1.75 || ((f.gx + f.gz) & 1) !== 0) continue;
      const cluster = noise3(f.wx * 0.14, f.wy * 0.14, f.wz * 0.14, baseSeed + 911);
      if (cluster < 0.08) continue;
      const seed = (Math.imul(f.gx, 73856093) ^ Math.imul(f.gz, 19349663) ^ baseSeed ^ 7919) >>> 0;
      const r0 = hashInt(seed, 1), r1 = hashInt(seed, 2), r2 = hashInt(seed, 3);
      if (r1 >= params.talusAmount * 0.58) continue;
      const tr = (0.42 + r0 * 0.44) * params.blockScale;
      const distOut = 0.65 + r2 * 0.78;
      talusJobs.push({
        cx: f.wx + f.nx * distOut, cy: f.yLow - 0.10 + tr * 0.20, cz: f.wz + f.nz * distOut,
        rx: tr * 1.18, ry: tr * 0.70, rz: tr * 0.94, yaw: r2 * Math.PI * 2, seed, regId: f.regionId,
      });
    }
  }

  const sheetVertCount = verts.length + skirtOrigIdx.length;
  const totalVerts = sheetVertCount + talusJobs.length * TALUS_POLY.vCount;
  const totalTris = quads.length * 2 + skirtEdges.length * 2 + talusJobs.length * TALUS_POLY.tCount;
  const posArr = new Float32Array(totalVerts * 3), nrmArr = new Float32Array(totalVerts * 3), colArr = new Float32Array(totalVerts * 3);
  const idxArr = totalVerts > 65535 ? new Uint32Array(totalTris * 3) : new Uint16Array(totalTris * 3);
  for (let i = 0; i < verts.length; i++) { const sv = verts[i], o = i * 3; posArr[o] = sv.px; posArr[o + 1] = sv.py; posArr[o + 2] = sv.pz; }
  const skirtInset = step >= 2 ? 0.65 : 0.42, skirtDrop = step >= 2 ? 0.62 : 0.36;
  for (let i = 0; i < skirtOrigIdx.length; i++) {
    const sv = verts[skirtOrigIdx[i]], o = (skirtBase + i) * 3;
    posArr[o] = sv.px - sv.nx * skirtInset; posArr[o + 1] = sv.py - skirtDrop; posArr[o + 2] = sv.pz - sv.nz * skirtInset;
  }

  let idxO = 0;
  const accumTriNormal = (ia: number, ib: number, ic: number) => {
    const a = ia * 3, b = ib * 3, c = ic * 3;
    const e1x = posArr[b] - posArr[a], e1y = posArr[b + 1] - posArr[a + 1], e1z = posArr[b + 2] - posArr[a + 2];
    const e2x = posArr[c] - posArr[a], e2y = posArr[c + 1] - posArr[a + 1], e2z = posArr[c + 2] - posArr[a + 2];
    const fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
    nrmArr[a] += fnx; nrmArr[a + 1] += fny; nrmArr[a + 2] += fnz;
    nrmArr[b] += fnx; nrmArr[b + 1] += fny; nrmArr[b + 2] += fnz;
    nrmArr[c] += fnx; nrmArr[c + 1] += fny; nrmArr[c + 2] += fnz;
  };

  for (let i = 0; i < quads.length; i++) {
    const q = quads[i], va = verts[q.a], vb = verts[q.b], vc = verts[q.c], vd = verts[q.d];
    const sameAD = va.blkId === vd.blkId ? 1 : 0, sameBC = vb.blkId === vc.blkId ? 1 : 0;
    if (sameAD !== sameBC ? sameAD > sameBC : Math.abs(va.py - vd.py) <= Math.abs(vb.py - vc.py)) {
      idxArr[idxO++] = q.a; idxArr[idxO++] = q.c; idxArr[idxO++] = q.d; accumTriNormal(q.a, q.c, q.d);
      idxArr[idxO++] = q.a; idxArr[idxO++] = q.d; idxArr[idxO++] = q.b; accumTriNormal(q.a, q.d, q.b);
    } else {
      idxArr[idxO++] = q.a; idxArr[idxO++] = q.c; idxArr[idxO++] = q.b; accumTriNormal(q.a, q.c, q.b);
      idxArr[idxO++] = q.b; idxArr[idxO++] = q.c; idxArr[idxO++] = q.d; accumTriNormal(q.b, q.c, q.d);
    }
  }
  for (let i = 0; i < skirtEdges.length; i++) {
    const [a, b] = skirtEdges[i], sa = skirtVertMap.get(a)!, sb = skirtVertMap.get(b)!;
    idxArr[idxO++] = a; idxArr[idxO++] = sa; idxArr[idxO++] = sb;
    idxArr[idxO++] = a; idxArr[idxO++] = sb; idxArr[idxO++] = b;
  }

  // Normalize sheet vertex normals & compute geological facet/crevice/ledge vertex colors
  for (let i = 0; i < verts.length; i++) {
    const sv = verts[i], o = i * 3;
    let vnx = nrmArr[o], vny = nrmArr[o + 1], vnz = nrmArr[o + 2];
    const nl = Math.hypot(vnx, vny, vnz) || 1;
    vnx /= nl; vny /= nl; vnz /= nl;
    nrmArr[o] = vnx; nrmArr[o + 1] = vny; nrmArr[o + 2] = vnz;

    const regInfo = preset === 'auto_regional' ? (REGION_STYLE_MAP[sv.regId] ?? REGION_STYLE_MAP.wild_mountains) : null;
    const pal = regInfo ? regInfo.pal : defPal;
    const effFiss = clamp(params.fissureDepth * (regInfo ? regInfo.fissMul : 1.0), 0, 1.35);
    const effMoss = clamp(params.mossCap * (regInfo ? regInfo.mossMul : 1.0), 0, 1.15);
    const effStrata = clamp(params.strataStepping * (regInfo ? regInfo.strataMul : 1.0), 0, 1.15);
    const cBase = hexRgb(pal.base), cHi = hexRgb(pal.hi), cLo = hexRgb(pal.lo);
    const cCrev = hexRgb(pal.crevice), cAcc = hexRgb(pal.accent), cTurf = hexRgb(pal.turf), cTurfHi = hexRgb(pal.turfHi);

    const fNoise = fbm3(sv.px * 0.11, sv.py * 0.11, sv.pz * 0.11, baseSeed + 311);
    const blkTone = (hashInt(sv.blkId, 47) - 0.5) * 0.16;
    const sunDot = vnx * 0.36 + vny * 0.62 + vnz * 0.56;
    const tHi = smoothstep(-0.18, 0.66, sunDot * 0.88 + fNoise * 0.09 + blkTone);
    const tLo = smoothstep(-0.88, 0.12, sunDot * 0.58 + vny * 0.38 + 0.28);
    let r = lerp(cLo[0], lerp(cBase[0], cHi[0], tHi), tLo);
    let g = lerp(cLo[1], lerp(cBase[1], cHi[1], tHi), tLo);
    let bl = lerp(cLo[2], lerp(cBase[2], cHi[2], tHi), tLo);

    const gullyAO = (1 - smoothstep(0.0, 0.30, sv.macEdge)) * (0.26 + effFiss * 0.26);
    const crackAO = (1 - smoothstep(0.0, 0.22, sv.blkEdge)) * (0.16 + effFiss * 0.22);
    const seamAO = smoothstep(0.86, 0.96, sv.uBed) * (0.14 + effStrata * 0.20);
    const crevW = clamp(gullyAO + crackAO + seamAO, 0, 0.56);
    r = lerp(r, cCrev[0], crevW); g = lerp(g, cCrev[1], crevW); bl = lerp(bl, cCrev[2], crevW);

    const accW = smoothstep(0.16, 0.76, fNoise + 0.18) * 0.20;
    r = lerp(r, cAcc[0], accW); g = lerp(g, cAcc[1], accW); bl = lerp(bl, cAcc[2], accW);

    // Olive turf/moss or alpine snow ONLY on genuinely flat upward shelves & gentle-slope turf transitions (NEVER on steep walls beside stairs/rivers!)
    const upShelf = smoothstep(0.73, 0.90, vny);
    const rimTurf = (1 - smoothstep(minSl * 0.72, minSl * 1.04, sv.slope)) * smoothstep(0.45, 0.85, vny) * 0.78;
    if ((upShelf > 0.01 && effMoss > 0.02) || rimTurf > 0.02) {
      if (sv.py >= snowY) {
        const sW = clamp(Math.max(upShelf * 0.92, rimTurf * 0.55) * smoothstep(snowY - 2, snowY + 13, sv.py), 0, 0.88);
        r = lerp(r, 0.92, sW); g = lerp(g, 0.94, sW); bl = lerp(bl, 0.97, sW);
      } else {
        const mW = clamp(Math.max(upShelf * effMoss * smoothstep(-0.32, 0.32, fNoise + 0.22) * 0.80, rimTurf), 0, 0.82);
        const tt = smoothstep(-0.25, 0.45, fNoise);
        r = lerp(r, lerp(cTurf[0], cTurfHi[0], tt), mW);
        g = lerp(g, lerp(cTurf[1], cTurfHi[1], tt), mW);
        bl = lerp(bl, lerp(cTurf[2], cTurfHi[2], tt), mW);
      }
    }
    const shadeMul = clamp(0.97 + blkTone * 0.60 + fNoise * 0.04, 0.76, 1.12);
    colArr[o] = srgbLin(clamp(r * shadeMul, 0, 1));
    colArr[o + 1] = srgbLin(clamp(g * shadeMul, 0, 1));
    colArr[o + 2] = srgbLin(clamp(bl * shadeMul, 0, 1));
  }
  for (let i = 0; i < skirtOrigIdx.length; i++) {
    const srcO = skirtOrigIdx[i] * 3, dstO = (skirtBase + i) * 3;
    nrmArr[dstO] = nrmArr[srcO]; nrmArr[dstO + 1] = nrmArr[srcO + 1]; nrmArr[dstO + 2] = nrmArr[srcO + 2];
    colArr[dstO] = colArr[srcO] * 0.78; colArr[dstO + 1] = colArr[srcO + 1] * 0.78; colArr[dstO + 2] = colArr[srcO + 2] * 0.78;
  }

  // Append sparse grounded cliff-toe talus scree stones
  let vBase = sheetVertCount;
  for (let ji = 0; ji < talusJobs.length; ji++) {
    const j = talusJobs[ji], cy = Math.cos(j.yaw), sy = Math.sin(j.yaw);
    const regInfo = preset === 'auto_regional' ? (REGION_STYLE_MAP[j.regId] ?? REGION_STYLE_MAP.wild_mountains) : null;
    const pal = regInfo ? regInfo.pal : defPal;
    const cBase = hexRgb(pal.base), cHi = hexRgb(pal.hi), cLo = hexRgb(pal.lo);
    for (let vi = 0; vi < TALUS_POLY.vCount; vi++) {
      let vx = TALUS_POLY.verts[vi * 3], vy = TALUS_POLY.verts[vi * 3 + 1], vz = TALUS_POLY.verts[vi * 3 + 2];
      const n = noise3(vx * 1.4, vy * 1.4, vz * 1.4, j.seed + 37);
      const rm = 1 + n * 0.16;
      vx *= rm; vy *= rm; vz *= rm;
      if (vy > 0.62) vy = 0.62 + (vy - 0.62) * 0.25;
      if (vy < -0.15) vy -= 0.45 * (-vy - 0.15);
      const rx = vx * j.rx, ry = vy * j.ry, rz = vz * j.rz;
      const o = (vBase + vi) * 3;
      posArr[o] = j.cx + rx * cy + rz * sy; posArr[o + 1] = j.cy + ry; posArr[o + 2] = j.cz - rx * sy + rz * cy;
      const nl = Math.hypot(vx, vy, vz) || 1;
      nrmArr[o] = (vx * cy + vz * sy) / nl; nrmArr[o + 1] = vy / nl; nrmArr[o + 2] = (-vx * sy + vz * cy) / nl;
      const t = smoothstep(-0.4, 0.7, vy + n * 0.25);
      const sr = lerp(cLo[0], lerp(cBase[0], cHi[0], t), 0.75 + t * 0.25);
      const sg = lerp(cLo[1], lerp(cBase[1], cHi[1], t), 0.75 + t * 0.25);
      const sb = lerp(cLo[2], lerp(cBase[2], cHi[2], t), 0.75 + t * 0.25);
      colArr[o] = srgbLin(clamp(sr, 0, 1)); colArr[o + 1] = srgbLin(clamp(sg, 0, 1)); colArr[o + 2] = srgbLin(clamp(sb, 0, 1));
    }
    for (let ti = 0; ti < TALUS_POLY.tCount; ti++) {
      idxArr[idxO++] = vBase + TALUS_POLY.tris[ti * 3];
      idxArr[idxO++] = vBase + TALUS_POLY.tris[ti * 3 + 1];
      idxArr[idxO++] = vBase + TALUS_POLY.tris[ti * 3 + 2];
    }
    vBase += TALUS_POLY.vCount;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  geometry.setIndex(new THREE.BufferAttribute(idxArr.subarray(0, idxO), 1));
  geometry.computeBoundingSphere();
  return { geometry, rockCount: visitedBlocks.size + talusJobs.length, triCount: idxO / 3 };
}
