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
  blockScale: 1.0, density: 1.0, protrusion: 1.0, cleavageSharpness: 0.85,
  strataStepping: 0.58, strataTilt: 0.08, fissureDepth: 0.48,
  talusAmount: 0.58, mossCap: 0.52, slopeThreshold: 0.68,
};

const PAL_KARST: CliffPalette = { base: 0x9c9587, hi: 0xbcb5a6, lo: 0x736d61, crevice: 0x565148, accent: 0x9b8a6c, turf: 0x67793c, turfHi: 0x7d8f49 };
const PAL_SLATE: CliffPalette = { base: 0x777b82, hi: 0x989ca3, lo: 0x4e5258, crevice: 0x383b41, accent: 0x8b7559, turf: 0x5b6b3a, turfHi: 0x6e8047 };
const PAL_GORGE: CliffPalette = { base: 0x8c8a81, hi: 0xadaa9f, lo: 0x60625b, crevice: 0x464a44, accent: 0x7f7862, turf: 0x4e7135, turfHi: 0x658a42 };
const PAL_OCHRE: CliffPalette = { base: 0x9b8e78, hi: 0xbaa98e, lo: 0x716554, crevice: 0x544b3e, accent: 0xa88656, turf: 0x6c7b3b, turfHi: 0x829148 };
const PAL_GRANITE: CliffPalette = { base: 0x8f8e8c, hi: 0xb3b1ad, lo: 0x636362, crevice: 0x48494a, accent: 0x968c7d, turf: 0x62743b, turfHi: 0x778947 };
const PAL_ALPINE: CliffPalette = { base: 0x96948e, hi: 0xbab8b2, lo: 0x686762, crevice: 0x4d4d4a, accent: 0x8e8677, turf: 0x687644, turfHi: 0x84915b };

export const CLIFF_PRESET_DEFS: CliffPresetDef[] = [
  {
    id: 'auto_regional', icon: '🗺️', label: 'Regional Geology',
    shortDesc: 'Adapts rock geology per area: karst at Montaillou, mossy gorge crags, tilted slate at mines & alpine frost.',
    palette: PAL_KARST, params: { ...BASE_PARAMS },
  },
  {
    id: 'pyrenean_karst', icon: '🏔️', label: 'Pyrenean Karst',
    shortDesc: 'Sunlit warm-grey horizontally stratified limestone bluffs with crisp cleavage planes & olive shelf turf.',
    palette: PAL_KARST, params: { ...BASE_PARAMS, strataStepping: 0.68, strataTilt: 0.05 },
  },
  {
    id: 'craggy_slate', icon: '⛰️', label: 'Craggy Slate',
    shortDesc: 'Tilted dark Ariège schist & slate cleavage ridges with sharp fractures and iron-ochre mineral streaks.',
    palette: PAL_SLATE, params: { ...BASE_PARAMS, cleavageSharpness: 0.95, strataStepping: 0.72, strataTilt: 0.30, fissureDepth: 0.70, mossCap: 0.30 },
  },
  {
    id: 'mossy_gorge', icon: '🌿', label: 'Mossy Gorge',
    shortDesc: 'Damp deeply fissured canyon limestone draped in lush green shelf moss and mossy cliff-toe talus.',
    palette: PAL_GORGE, params: { ...BASE_PARAMS, protrusion: 1.15, fissureDepth: 0.68, talusAmount: 0.72, mossCap: 0.82 },
  },
  {
    id: 'layered_ochre', icon: '🧱', label: 'Layered Ochre',
    shortDesc: 'Bold warm ochre-sandstone terraced rock ledges with strong horizontal bedding steps.',
    palette: PAL_OCHRE, params: { ...BASE_PARAMS, blockScale: 1.12, strataStepping: 0.85, strataTilt: 0.02, fissureDepth: 0.38 },
  },
  {
    id: 'granite_boulders', icon: '🪨', label: 'Glacial Granite',
    shortDesc: 'Massive weathered granite tors & rounded-planar erratic monoliths with heavy boulder scree.',
    palette: PAL_GRANITE, params: { ...BASE_PARAMS, blockScale: 1.25, cleavageSharpness: 0.54, strataStepping: 0.22, talusAmount: 0.84 },
  },
  {
    id: 'alpine_frost', icon: '❄️', label: 'Alpine Frost Crag',
    shortDesc: 'High-contrast frost-shattered mountain crags with sharp angular faces & snow-dusted upper ledges.',
    palette: PAL_ALPINE, params: { ...BASE_PARAMS, protrusion: 1.18, cleavageSharpness: 0.94, fissureDepth: 0.62, mossCap: 0.65 },
  },
  {
    id: 'terrain_only', icon: '🚫', label: 'Off (Heightmap)',
    shortDesc: 'Disables 3D procedural rock cliff meshes to compare against the bare underlying heightmap.',
    palette: PAL_KARST, params: { ...BASE_PARAMS },
  },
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

const REGION_STYLE_MAP: Record<string, { pal: CliffPalette; tiltAdd: number; fissMul: number; mossMul: number; sharpMul: number }> = {
  montaillou: { pal: PAL_KARST, tiltAdd: 0.0, fissMul: 1.0, mossMul: 0.95, sharpMul: 1.04 },
  prades_village: { pal: PAL_KARST, tiltAdd: 0.02, fissMul: 0.95, mossMul: 1.05, sharpMul: 1.0 },
  comus_pastures: { pal: PAL_KARST, tiltAdd: 0.04, fissMul: 1.05, mossMul: 1.0, sharpMul: 1.04 },
  gorges_de_la_frau: { pal: PAL_GORGE, tiltAdd: -0.04, fissMul: 1.28, mossMul: 1.32, sharpMul: 1.06 },
  river_shrine: { pal: PAL_GORGE, tiltAdd: 0.0, fissMul: 1.22, mossMul: 1.35, sharpMul: 1.0 },
  sunken_abbey: { pal: PAL_GORGE, tiltAdd: 0.03, fissMul: 1.20, mossMul: 1.25, sharpMul: 1.04 },
  montsegur_crag: { pal: PAL_ALPINE, tiltAdd: 0.08, fissMul: 1.15, mossMul: 0.85, sharpMul: 1.10 },
  shepherd_passes: { pal: PAL_ALPINE, tiltAdd: 0.06, fissMul: 1.10, mossMul: 0.90, sharpMul: 1.08 },
  camurac_frontier: { pal: PAL_ALPINE, tiltAdd: -0.06, fissMul: 1.10, mossMul: 0.90, sharpMul: 1.06 },
  silver_mines: { pal: PAL_SLATE, tiltAdd: 0.24, fissMul: 1.25, mossMul: 0.65, sharpMul: 1.12 },
  watchtower_ridge: { pal: PAL_SLATE, tiltAdd: 0.20, fissMul: 1.20, mossMul: 0.60, sharpMul: 1.12 },
  hamlet_switchback: { pal: PAL_OCHRE, tiltAdd: -0.03, fissMul: 0.95, mossMul: 1.0, sharpMul: 0.98 },
  wheat_farms: { pal: PAL_OCHRE, tiltAdd: 0.0, fissMul: 0.90, mossMul: 1.15, sharpMul: 0.95 },
  pine_crossroads: { pal: PAL_OCHRE, tiltAdd: 0.02, fissMul: 0.95, mossMul: 1.20, sharpMul: 0.96 },
  valfoix: { pal: PAL_OCHRE, tiltAdd: 0.0, fissMul: 0.90, mossMul: 1.05, sharpMul: 0.96 },
  ax_les_thermes: { pal: PAL_GRANITE, tiltAdd: 0.04, fissMul: 1.0, mossMul: 1.10, sharpMul: 0.90 },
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

interface PolyTemplate { verts: Float32Array; tris: Uint16Array; vCount: number; tCount: number; }
function buildUnitPoly(kind: 'oct1' | 'ico0' | 'oct0'): PolyTemplate {
  const raw = kind === 'oct1'
    ? new THREE.OctahedronGeometry(1.0, 1)
    : kind === 'ico0' ? new THREE.IcosahedronGeometry(1.0, 0) : new THREE.OctahedronGeometry(1.0, 0);
  const pa = raw.getAttribute('position'), keyMap = new Map<string, number>();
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
const LOD0_POLY = buildUnitPoly('oct1'); // 18 unique verts, 32 angular rock facets
const LOD1_POLY = buildUnitPoly('ico0'); // 12 unique verts, 20 mid rock facets
const LOD2_POLY = buildUnitPoly('oct0'); // 6 unique verts, 8 far crag facets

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
  for (let z = 0; z < D; z++) {
    const r = z * W;
    for (let x = 0; x < W; x++) {
      let d = clearance[r + x]; if (!d) continue;
      if (x > 0) d = Math.min(d, clearance[r + x - 1] + 1);
      if (z > 0) d = Math.min(d, clearance[r - W + x] + 1);
      clearance[r + x] = d;
    }
  }
  for (let z = D - 1; z >= 0; z--) {
    const r = z * W;
    for (let x = W - 1; x >= 0; x--) {
      let d = clearance[r + x]; if (!d) continue;
      if (x < W - 1) d = Math.min(d, clearance[r + x + 1] + 1);
      if (z < D - 1) d = Math.min(d, clearance[r + W + x] + 1);
      clearance[r + x] = d;
    }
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
    let bestId = 'wild_mountains', bestD = 120 * 120;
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

export function selectCliffFaces(zone: WorldZoneData, filter: CliffSelectionFilter = {}): CliffFaceSample[] {
  if (filter.explicitFaces) return [...filter.explicitFaces];
  ensureZoneTerrainUnpacked(zone);
  const ctx = getZoneCliffContext(zone), { W, D, slope, snx, snz, clearance, regionGrid, regCols } = ctx;
  const H = zone.height, T = zone.tileType, minSl = filter.minSlope ?? 0.68;
  const x0 = Math.max(2, Math.floor(filter.bounds?.x0 ?? 2)), x1 = Math.min(W - 3, Math.ceil(filter.bounds?.x1 ?? W - 3));
  const z0 = Math.max(2, Math.floor(filter.bounds?.z0 ?? 2)), z1 = Math.min(D - 3, Math.ceil(filter.bounds?.z1 ?? D - 3));
  const out: CliffFaceSample[] = [];
  for (let gz = z0; gz <= z1; gz++) {
    const row = gz * W;
    for (let gx = x0; gx <= x1; gx++) {
      const i = row + gx;
      if (filter.faceMask) {
        if (!filter.faceMask[i]) continue;
      } else {
        const cl = clearance[i];
        if (cl < 0.75) continue;
        const sl = slope[i], tt = T[i];
        if (sl < minSl && !(tt === 7 && sl >= minSl * 0.72)) continue;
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
        isToe: slope[tz * W + tx] < minSl * 0.72,
        isCrest: slope[cz2 * W + cx2] < minSl * 0.68,
        clearance: clearance[i], ceilingY: ctx.ceilingY[i], regionId: regId, tileType: T[i],
      });
    }
  }
  return out;
}

interface PlaneCut { nx: number; ny: number; nz: number; d: number; flat: number; }
function makePlanes(seed: number, sharp: number, isTalus: boolean): PlaneCut[] {
  const planes: PlaneCut[] = [];
  const flatBase = lerp(0.55, 0.94, sharp), tight = lerp(0.76, 0.62, sharp);
  planes.push({ nx: (hash3(seed, 1, 2, 11) - 0.5) * 0.22, ny: 1, nz: (hash3(seed, 3, 4, 17) - 0.5) * 0.22, d: isTalus ? 0.78 : 0.80, flat: flatBase });
  if (!isTalus) planes.push({ nx: (hash3(seed, 5, 6, 23) - 0.5) * 0.26, ny: 0.14, nz: 1, d: 0.78, flat: flatBase });
  const cuts = isTalus ? 5 : 6;
  for (let c = 0; c < cuts; c++) {
    const th = hash3(seed, c, 7, 31) * Math.PI * 2;
    const u = hash3(seed, c, 13, 43) * 1.4 - 0.35;
    const s = Math.sqrt(Math.max(0.02, 1 - clamp(u, -0.9, 0.9) ** 2));
    const nx = Math.cos(th) * s, ny = clamp(u, -0.65, 0.88), nz = Math.sin(th) * s;
    const l = Math.hypot(nx, ny, nz) || 1;
    planes.push({ nx: nx / l, ny: ny / l, nz: nz / l, d: tight + hash3(seed, c, 19, 59) * 0.22, flat: flatBase });
  }
  return planes;
}

export function generateCliffGeometryFromSelection(
  faces: readonly CliffFaceSample[],
  params: CliffGeneratorParams,
  opts: { preset?: CliffRockPreset; lodTier?: 0 | 1 | 2; waterLevel?: number; snowLineY?: number; seed?: number } = {},
): CliffGeometryOutput {
  const preset = opts.preset ?? 'auto_regional';
  if (preset === 'terrain_only' || faces.length === 0) {
    return { geometry: new THREE.BufferGeometry(), rockCount: 0, triCount: 0 };
  }
  const lodTier = opts.lodTier ?? 0, baseSeed = opts.seed ?? 1310, snowY = opts.snowLineY ?? 68.0;
  const stride = clamp(2.38 * params.blockScale / Math.sqrt(Math.max(0.35, params.density)), 1.42, 4.2) * (lodTier === 2 ? 2.40 : lodTier === 1 ? 1.82 : 1.0);
  const invStride = 1 / stride;
  const buckets = new Map<number, CliffFaceSample>();
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    const bx = Math.floor(f.wx * invStride), bz = Math.floor(f.wz * invStride), k = bx * 4096 + bz;
    const prev = buckets.get(k);
    if (!prev || f.slope > prev.slope) buckets.set(k, f);
  }
  const anchors = [...buckets.values()];
  if (anchors.length === 0) return { geometry: new THREE.BufferGeometry(), rockCount: 0, triCount: 0 };

  interface BlockJob {
    poly: PolyTemplate; cx: number; cy: number; cz: number;
    rx: number; ry: number; rz: number; yaw: number; tiltZ: number;
    capY: number; seed: number; isTalus: boolean; regionId: string;
  }
  const jobs: BlockJob[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const f = anchors[i], ceil = f.ceilingY ?? 1e4;
    if (ceil <= f.yLow + 0.40) continue;
    const clScale = smoothstep(0.35, 2.2, f.clearance);
    const seed = (Math.imul(f.gx, 73856093) ^ Math.imul(f.gz, 19349663) ^ baseSeed) >>> 0;
    const r0 = hash3(f.gx, f.gz, 1, seed), r1 = hash3(f.gx, f.gz, 2, seed), r2 = hash3(f.gx, f.gz, 3, seed);
    const yaw = Math.atan2(f.nx, f.nz) + (r0 - 0.5) * 0.42;
    const spanY = Math.max(1.2, f.yHigh - f.yLow);
    const rx = stride * (0.76 + r1 * 0.34) * (0.85 + 0.15 * params.blockScale);
    const ry = Math.max(1.18 * params.blockScale, spanY * 0.74 + 0.94 * params.blockScale);
    const rz = (0.95 + 0.52 * params.protrusion * clScale) * params.blockScale;
    const capY = Math.min(ceil, f.yHigh + lerp(0.05, 0.46, clScale * (f.isCrest ? 0.32 : 1.0)));
    const pushOut = (-0.28 + 0.42 * params.protrusion * clScale) * rz;
    const tiers = lodTier === 0 && spanY > 3.2 ? 2 : 1;
    for (let ti = 0; ti < tiers; ti++) {
      const ty = tiers === 1 ? f.wy - 0.15 : lerp(f.yLow + 0.4, f.yHigh - 0.55, ti);
      jobs.push({
        poly: lodTier === 0 ? LOD0_POLY : lodTier === 1 ? LOD1_POLY : LOD2_POLY,
        cx: f.wx + f.nx * pushOut + (r2 - 0.5) * 0.35, cy: ty, cz: f.wz + f.nz * pushOut + (r1 - 0.5) * 0.35,
        rx, ry: tiers === 1 ? ry : ry * 0.68, rz, yaw: yaw + ti * 0.25, tiltZ: (r2 - 0.5) * 0.18,
        capY, seed: seed + ti * 997, isTalus: false, regionId: f.regionId,
      });
    }
    if (lodTier === 0 && f.slope > 1.02 && r2 < 0.42 * params.density) {
      const side = r0 < 0.5 ? 1 : -1;
      jobs.push({
        poly: LOD1_POLY,
        cx: f.wx - f.nz * side * stride * 0.34 + f.nx * (pushOut + 0.22 * clScale),
        cy: f.wy + (r1 - 0.5) * spanY * 0.45,
        cz: f.wz + f.nx * side * stride * 0.34 + f.nz * (pushOut + 0.22 * clScale),
        rx: rx * 0.62, ry: ry * 0.65, rz: rz * 0.78, yaw: yaw + side * 0.32, tiltZ: side * 0.14,
        capY, seed: seed + 4129, isTalus: false, regionId: f.regionId,
      });
    }
    if (lodTier === 0 && f.isToe && params.talusAmount > 0.05 && f.clearance >= 1.55 && r1 < params.talusAmount * 0.85) {
      const distOut = 0.75 + r2 * 0.85 * clScale, tr = (0.48 + r0 * 0.46) * params.blockScale;
      jobs.push({
        poly: LOD1_POLY,
        cx: f.wx + f.nx * distOut, cy: f.yLow - 0.08 + tr * 0.22, cz: f.wz + f.nz * distOut,
        rx: tr * 1.15, ry: tr * 0.74, rz: tr * 0.96, yaw: r2 * Math.PI * 2, tiltZ: (r0 - 0.5) * 0.3,
        capY: f.yLow + tr * 1.1, seed: seed + 7919, isTalus: true, regionId: f.regionId,
      });
    }
  }

  let totalVerts = 0, maxTris = 0;
  for (const j of jobs) { totalVerts += j.poly.vCount; maxTris += j.poly.tCount; }
  const posArr = new Float32Array(totalVerts * 3), nrmArr = new Float32Array(totalVerts * 3), colArr = new Float32Array(totalVerts * 3);
  const idxArr = totalVerts > 65535 ? new Uint32Array(maxTris * 3) : new Uint16Array(maxTris * 3);
  const defPal = (CLIFF_PRESET_MAP[preset] ?? CLIFF_PRESET_MAP.auto_regional).palette;
  const tmpN = new Float32Array(LOD0_POLY.vCount * 3);
  let vBase = 0, idxO = 0;

  for (let ji = 0; ji < jobs.length; ji++) {
    const j = jobs[ji], poly = j.poly;
    const regInfo = preset === 'auto_regional' ? (REGION_STYLE_MAP[j.regionId] ?? REGION_STYLE_MAP.hamlet_switchback) : null;
    const pal = regInfo ? regInfo.pal : defPal;
    const effSharp = clamp(params.cleavageSharpness * (regInfo ? regInfo.sharpMul : 1.0), 0.2, 1.0);
    const effTilt = params.strataTilt + (regInfo ? regInfo.tiltAdd : 0);
    const effFiss = clamp(params.fissureDepth * (regInfo ? regInfo.fissMul : 1.0), 0, 1.2);
    const effMoss = clamp(params.mossCap * (regInfo ? regInfo.mossMul : 1.0), 0, 1.15);
    const cBase = hexRgb(pal.base), cHi = hexRgb(pal.hi), cLo = hexRgb(pal.lo);
    const cCrev = hexRgb(pal.crevice), cAcc = hexRgb(pal.accent), cTurf = hexRgb(pal.turf), cTurfHi = hexRgb(pal.turfHi);
    const planes = makePlanes(j.seed, effSharp, j.isTalus);
    const cy = Math.cos(j.yaw), sy = Math.sin(j.yaw), ct = Math.cos(j.tiltZ), st = Math.sin(j.tiltZ);
    const sinTilt = Math.sin(effTilt), cosTilt = Math.cos(effTilt);

    for (let vi = 0; vi < poly.vCount; vi++) {
      let vx = poly.verts[vi * 3], vy = poly.verts[vi * 3 + 1], vz = poly.verts[vi * 3 + 2];
      for (let pi = 0; pi < planes.length; pi++) {
        const pl = planes[pi], dp = vx * pl.nx + vy * pl.ny + vz * pl.nz;
        if (dp > pl.d) { const ex = (dp - pl.d) * pl.flat; vx -= ex * pl.nx; vy -= ex * pl.ny; vz -= ex * pl.nz; }
      }
      const n = fbm3(vx * 1.45, vy * 1.45, vz * 1.45, j.seed + 37);
      const rm = 1 + n * 0.11;
      vx *= rm; vy *= rm; vz *= rm;
      if (!j.isTalus && vz < -0.15) vz -= 0.72 * (-vz - 0.15);
      if (j.isTalus && vy < -0.1) vy -= 0.55 * (-vy - 0.1);
      const rx0 = vx * j.rx, ry0 = vy * j.ry, rz0 = vz * j.rz;
      const rx1 = rx0 * ct - ry0 * st, ry1 = rx0 * st + ry0 * ct;
      let wx = j.cx + rx1 * cy + rz0 * sy;
      let wy = j.cy + ry1;
      let wz = j.cz - rx1 * sy + rz0 * cy;
      if (!j.isTalus && params.strataStepping > 0.02) {
        const sCoord = wy * 1.65 + (wx * 0.85 + wz * 0.52) * sinTilt * 1.5;
        const ledge = Math.tanh(Math.sin(sCoord + n * 0.65) * 2.1) * params.strataStepping * 0.22 * j.rz;
        wx += sy * ledge; wz += cy * ledge;
      }
      if (!j.isTalus && effFiss > 0.02) {
        const fz = Math.abs(Math.sin((wx * cosTilt - wz * sinTilt) * 0.95 + n * 0.55));
        const groove = (1 - smoothstep(0.0, 0.20, fz)) * effFiss * 0.24 * j.rz;
        wx -= sy * groove; wz -= cy * groove;
      }
      if (wy > j.capY) wy = j.capY;
      const o = (vBase + vi) * 3;
      posArr[o] = wx; posArr[o + 1] = wy; posArr[o + 2] = wz;
      tmpN[vi * 3] = 0; tmpN[vi * 3 + 1] = 0; tmpN[vi * 3 + 2] = 0;
    }

    for (let ti = 0; ti < poly.tCount; ti++) {
      const ia = poly.tris[ti * 3], ib = poly.tris[ti * 3 + 1], ic = poly.tris[ti * 3 + 2];
      const a = (vBase + ia) * 3, b = (vBase + ib) * 3, c = (vBase + ic) * 3;
      const e1x = posArr[b] - posArr[a], e1y = posArr[b + 1] - posArr[a + 1], e1z = posArr[b + 2] - posArr[a + 2];
      const e2x = posArr[c] - posArr[a], e2y = posArr[c + 1] - posArr[a + 1], e2z = posArr[c + 2] - posArr[a + 2];
      let fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
      const fl = Math.hypot(fnx, fny, fnz) || 1;
      fnx /= fl; fny /= fl; fnz /= fl;
      for (const iv of [ia * 3, ib * 3, ic * 3]) { tmpN[iv] += fnx; tmpN[iv + 1] += fny; tmpN[iv + 2] += fnz; }
      if (!j.isTalus && fnx * sy + fnz * cy < -0.35 && fny < 0.35) continue;
      idxArr[idxO++] = vBase + ia; idxArr[idxO++] = vBase + ib; idxArr[idxO++] = vBase + ic;
    }

    const stoneVar = (hash3(j.seed, 9, 17, 71) - 0.5) * 0.14;
    for (let vi = 0; vi < poly.vCount; vi++) {
      const o = (vBase + vi) * 3, wx = posArr[o], wy = posArr[o + 1], wz = posArr[o + 2];
      let vnx = tmpN[vi * 3], vny = tmpN[vi * 3 + 1], vnz = tmpN[vi * 3 + 2];
      const nl = Math.hypot(vnx, vny, vnz) || 1;
      vnx /= nl; vny /= nl; vnz /= nl;
      nrmArr[o] = vnx; nrmArr[o + 1] = vny; nrmArr[o + 2] = vnz;
      const fNoise = fbm3(wx * 0.38, wy * 0.38, wz * 0.38, j.seed + 311);
      const sunDot = vnx * 0.36 + vny * 0.62 + vnz * 0.56;
      const tHi = smoothstep(-0.22, 0.66, sunDot * 0.85 + fNoise * 0.18);
      const tLo = smoothstep(-0.92, 0.08, sunDot * 0.55 + vny * 0.42 + 0.32);
      let r = lerp(cLo[0], lerp(cBase[0], cHi[0], tHi), tLo);
      let g = lerp(cLo[1], lerp(cBase[1], cHi[1], tHi), tLo);
      let bl = lerp(cLo[2], lerp(cBase[2], cHi[2], tHi), tLo);
      const sPhase = wy * 1.65 + (wx * 0.85 + wz * 0.52) * sinTilt * 1.5 + fNoise * 0.6;
      const groove = (1 - smoothstep(0.0, 0.14, Math.abs(Math.sin(sPhase * 0.5)))) * (0.14 + params.strataStepping * 0.16);
      const vCrack = (1 - smoothstep(0.0, 0.11, Math.abs(Math.sin((wx * cosTilt - wz * sinTilt) * 0.95 + fNoise)))) * effFiss * 0.18;
      const crevW = clamp(groove + vCrack, 0, 0.34);
      r = lerp(r, cCrev[0], crevW); g = lerp(g, cCrev[1], crevW); bl = lerp(bl, cCrev[2], crevW);
      const accW = smoothstep(0.14, 0.72, fNoise + 0.2) * 0.22;
      r = lerp(r, cAcc[0], accW); g = lerp(g, cAcc[1], accW); bl = lerp(bl, cAcc[2], accW);
      if (vny > 0.62 && effMoss > 0.02) {
        const upW = smoothstep(0.62, 0.86, vny) * smoothstep(-0.35, 0.32, fNoise + 0.26);
        if (wy >= snowY) {
          const sW = clamp(upW * smoothstep(snowY, snowY + 14, wy) * 0.85, 0, 0.88);
          r = lerp(r, 0.91, sW); g = lerp(g, 0.93, sW); bl = lerp(bl, 0.96, sW);
        } else {
          const mW = clamp(upW * effMoss * 0.78, 0, 0.78);
          const tt = smoothstep(-0.25, 0.45, fNoise);
          r = lerp(r, lerp(cTurf[0], cTurfHi[0], tt), mW);
          g = lerp(g, lerp(cTurf[1], cTurfHi[1], tt), mW);
          bl = lerp(bl, lerp(cTurf[2], cTurfHi[2], tt), mW);
        }
      }
      const shadeMul = clamp((0.96 + stoneVar + fNoise * 0.06) * lerp(0.84, 1.04, clamp((wy - (j.cy - j.ry)) / Math.max(0.5, j.ry * 2), 0, 1)), 0.74, 1.12);
      colArr[o] = srgbLin(clamp(r * shadeMul, 0, 1));
      colArr[o + 1] = srgbLin(clamp(g * shadeMul, 0, 1));
      colArr[o + 2] = srgbLin(clamp(bl * shadeMul, 0, 1));
    }
    vBase += poly.vCount;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  geometry.setIndex(new THREE.BufferAttribute(idxArr.subarray(0, idxO), 1));
  geometry.computeBoundingSphere();
  return { geometry, rockCount: jobs.length, triCount: idxO / 3 };
}
