import * as THREE from 'three';
import type { CliffGeneratorParams, CliffRockPreset, MountainRockMode, RockVisualStyle, WorldZoneData } from '../core/types';
import { getAssetFootprint } from '../world/footprints';
import { ensureZoneTerrainUnpacked } from '../world/worldMath';

export interface RockStyleDef { id: RockVisualStyle; icon: string; label: string; shortDesc: string; }
export interface MountainModeDef { id: MountainRockMode; label: string; }
export interface CliffPalette { base: number; hi: number; lo: number; crevice: number; accent: number; turf: number; turfHi: number; }
export interface CliffPresetDef { id: CliffRockPreset; icon: string; label: string; shortDesc: string; palette: CliffPalette; params: CliffGeneratorParams; }
export interface CliffFaceSample { gx: number; gz: number; wx: number; wy: number; wz: number; nx: number; ny: number; nz: number; slope: number; yLow: number; yHigh: number; isToe: boolean; isCrest: boolean; clearance: number; ceilingY?: number; regionId: string; tileType: number; isWallSupport?: boolean; h00?: number; h10?: number; h01?: number; h11?: number; w00?: number; w10?: number; w01?: number; w11?: number; }
export interface CliffSelectionFilter { bounds?: { x0: number; z0: number; x1: number; z1: number }; faceMask?: Uint8Array; explicitFaces?: CliffFaceSample[]; regionIds?: Set<string>; minSlope?: number; rockStyle?: RockVisualStyle; mountainMode?: MountainRockMode; }
export interface CliffGeometryOutput { geometry: THREE.BufferGeometry; rockCount: number; triCount: number; nearCliffTris?: number; highMountainTris?: number; }
export const ROCK_STYLE_DEFS: RockStyleDef[] = [
  { id: 'classic', icon: '🪨', label: 'Classic Faceted (Current)', shortDesc: 'Original untextured 1m flat-shaded Voronoi rock cliffs & full-detail mountain crust (default).' },
  { id: 'textured_limestone', icon: '🏔️', label: 'Textured Limestone', shortDesc: 'Crisp 1m flat facets with triplanar stone grain, warm ochre tint, soil toe AO, ground-matched grass rims & 4m planar peaks.' },
  { id: 'stratified_karst', icon: '⛰️', label: 'Stratified Karst', shortDesc: 'Smooth welded limestone with horizontal bedding normal strata, rich stone grain, feathered grass caps & calm sculpted terrain peaks.' },
  { id: 'chiseled_slabs', icon: '📐', label: 'Chiseled 2m Slabs', shortDesc: 'Bold chiseled 2m flat-shaded tabletop rock slabs (-48% cliff tris) with subtle stone grain, crisp grass collar & 6m alpine ridges.' },
  { id: 'painterly_gouache', icon: '🎨', label: 'Painterly Gouache', shortDesc: 'Hybrid soft-faceted gouache strata ribbons with cool sky crevice shadows, grass-blended shelves & slate-blue atmospheric peaks.' },
];
export const ROCK_STYLE_MAP: Record<RockVisualStyle, RockStyleDef> = Object.fromEntries(ROCK_STYLE_DEFS.map((d) => [d.id, d])) as Record<RockVisualStyle, RockStyleDef>;
export const VALID_ROCK_STYLES = new Set<string>(ROCK_STYLE_DEFS.map((d) => d.id));
export const MOUNTAIN_MODE_DEFS: MountainModeDef[] = [{ id: 'style', label: 'Follow Style' }, { id: 'broad_planar', label: 'Broad Planar Peaks' }, { id: 'pure_terrain', label: 'Pure Terrain Peaks' }, { id: 'full_voronoi', label: 'Full Voronoi Crust' }];
export const VALID_MOUNTAIN_MODES = new Set<string>(MOUNTAIN_MODE_DEFS.map((d) => d.id));
export function resolveEffectiveMountainMode(rockStyle: RockVisualStyle, mountainMode: MountainRockMode = 'style'): 'broad_planar' | 'pure_terrain' | 'full_voronoi' {
  return mountainMode !== 'style' ? mountainMode : rockStyle === 'classic' ? 'full_voronoi' : rockStyle === 'stratified_karst' ? 'pure_terrain' : 'broad_planar';
}
const BASE_PARAMS: CliffGeneratorParams = { blockScale: 1.0, density: 1.0, protrusion: 1.0, cleavageSharpness: 0.86, strataStepping: 0.62, strataTilt: 0.08, fissureDepth: 0.56, talusAmount: 0.52, mossCap: 0.50, slopeThreshold: 0.68 };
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
export const CLIFF_PRESET_MAP: Record<CliffRockPreset, CliffPresetDef> = Object.fromEntries(CLIFF_PRESET_DEFS.map((d) => [d.id, d])) as Record<CliffRockPreset, CliffPresetDef>;
export const VALID_CLIFF_PRESETS = new Set<string>(CLIFF_PRESET_DEFS.map((d) => d.id));
export const cloneCliffPresetParams = (preset: CliffRockPreset): CliffGeneratorParams => ({ ...(CLIFF_PRESET_MAP[preset] ?? CLIFF_PRESET_MAP.auto_regional).params });
export function clampCliffParams(p: Partial<CliffGeneratorParams> | undefined, base: CliffGeneratorParams): CliffGeneratorParams {
  const n = (v: unknown, fb: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb;
  return {
    blockScale: n(p?.blockScale, base.blockScale, 0.5, 2.0), density: n(p?.density, base.density, 0.4, 1.75), protrusion: n(p?.protrusion, base.protrusion, 0.3, 1.8), cleavageSharpness: n(p?.cleavageSharpness, base.cleavageSharpness, 0.2, 1.0), strataStepping: n(p?.strataStepping, base.strataStepping, 0.0, 1.0),
    strataTilt: n(p?.strataTilt, base.strataTilt, -0.6, 0.6), fissureDepth: n(p?.fissureDepth, base.fissureDepth, 0.0, 1.0), talusAmount: n(p?.talusAmount, base.talusAmount, 0.0, 1.0), mossCap: n(p?.mossCap, base.mossCap, 0.0, 1.0), slopeThreshold: n(p?.slopeThreshold, base.slopeThreshold, 0.52, 1.25),
  };
}
export const getCliffSettingsSignature = (preset: CliffRockPreset, params: CliffGeneratorParams, rockStyle: RockVisualStyle = 'classic', mountainMode: MountainRockMode = 'style'): string => `${rockStyle}:${mountainMode}:${preset}:${Object.values(params).map((v) => v.toFixed(2)).join(',')}`;
interface RegionGeoStyle { pal: CliffPalette; tiltAdd: number; fissMul: number; mossMul: number; sharpMul: number; pillarAspect: number; strataMul: number; blockScaleMul: number; }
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
const smoothstep = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
const srgbLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hexRgb = (h: number): [number, number, number] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

function hash3(x: number, y: number, z: number, s: number): number { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647) + Math.imul(s | 0, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function hashInt(id: number, salt: number): number { let h = (Math.imul(id | 0, 2246822519) + Math.imul(salt | 0, 3266489917)) | 0; h = Math.imul(h ^ (h >>> 15), 668265263); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }
function noise3(x: number, y: number, z: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const x00 = lerp(hash3(ix, iy, iz, s), hash3(ix + 1, iy, iz, s), ux), x10 = lerp(hash3(ix, iy + 1, iz, s), hash3(ix + 1, iy + 1, iz, s), ux);
  const x01 = lerp(hash3(ix, iy, iz + 1, s), hash3(ix + 1, iy, iz + 1, s), ux), x11 = lerp(hash3(ix, iy + 1, iz + 1, s), hash3(ix + 1, iy + 1, iz + 1, s), ux);
  return lerp(lerp(x00, x10, uy), lerp(x01, x11, uy), uz) * 2 - 1;
}
const fbm3 = (x: number, y: number, z: number, s: number) => noise3(x, y, z, s) * 0.65 + noise3(x * 2.07, y * 2.07, z * 2.07, s + 97) * 0.35;
interface VoronoiRes { d1: number; d2: number; id1: number; cx: number; cy: number; cz: number; }
const _vOutA: VoronoiRes = { d1: 0, d2: 0, id1: 0, cx: 0, cy: 0, cz: 0 }, _vOutB: VoronoiRes = { d1: 0, d2: 0, id1: 0, cx: 0, cy: 0, cz: 0 };
function voronoi3(x: number, y: number, z: number, seed: number, out: VoronoiRes): VoronoiRes {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let d1Sq = 1e9, d2Sq = 1e9, id1 = 0, cx = x, cy = y, cz = z;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1, kz = iz + dz; dy <= 1; dy++) for (let dx = -1, ky = iy + dy; dx <= 1; dx++) {
    const kx = ix + dx, cid = (Math.imul(kx, 73856093) ^ Math.imul(ky, 19349663) ^ Math.imul(kz, 83492791) ^ seed) >>> 0;
    const sx = kx + 0.11 + hashInt(cid, 1) * 0.78, sy = ky + 0.11 + hashInt(cid, 2) * 0.78, sz = kz + 0.11 + hashInt(cid, 3) * 0.78;
    const ddx = x - sx, ddy = y - sy, ddz = z - sz, dSq = ddx * ddx + ddy * ddy + ddz * ddz;
    if (dSq < d1Sq) { d2Sq = d1Sq; d1Sq = dSq; id1 = cid; cx = sx; cy = sy; cz = sz; } else if (dSq < d2Sq) d2Sq = dSq;
  }
  out.d1 = Math.sqrt(d1Sq); out.d2 = Math.sqrt(d2Sq); out.id1 = id1; out.cx = cx; out.cy = cy; out.cz = cz; return out;
}
interface PolyTemplate { verts: Float32Array; tris: Uint16Array; vCount: number; tCount: number; }
function buildTalusPoly(): PolyTemplate {
  const raw = new THREE.IcosahedronGeometry(1.0, 0), pa = raw.getAttribute('position'), keyMap = new Map<string, number>(), uniq: number[] = [], tris: number[] = [];
  for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`; let vi = keyMap.get(k); if (vi === undefined) { vi = uniq.length / 3; keyMap.set(k, vi); uniq.push(x, y, z); } tris.push(vi); }
  raw.dispose(); return { verts: new Float32Array(uniq), tris: new Uint16Array(tris), vCount: uniq.length / 3, tCount: tris.length / 3 };
}
const TALUS_POLY = buildTalusPoly();

const BRIDGE_ARCH_SET = new Set(['kit_timber_trestle_bridge', 'kit_chasm_stone_bridge', 'terrain_stone_bridge', 'kit_canyon_natural_arch_bridge', 'terrain_cliff_arch', 'kit_cliff_overhang_alcove']);
const WALL_CREST_PREFIXES = ['kit_castellas_bailey_wall', 'kit_castrum_perimeter_wall', 'kit_castrum_round_turret', 'kit_bastion_dark_wall', 'kit_montsegur_ruin_wall', 'kit_abbey_precinct_wall', 'kit_drystone_wall', 'kit_drystone_corner', 'kit_palisade_wall', 'kit_city_wall', 'terrain_city_corner_tower', 'kit_river_quay'];
const CLEAR_PREFIXES = [
  'bldg_', 'kit_occitan_', 'kit_alpine_', 'kit_comus_', 'kit_valfoix_', 'kit_castellas_', 'kit_thermal_', 'kit_abbey_', 'kit_castrum_', 'kit_drystone_', 'kit_palisade_', 'kit_bastion_', 'kit_montsegur_', 'kit_city_', 'kit_churchyard_', 'kit_camurac_',
  'kit_cliff_ledge', 'kit_cliff_stone_steps', 'kit_stone_staircase', 'kit_retaining_wall', 'kit_limestone_cave', 'kit_cliff_crypt', 'kit_granary_cellar', 'kit_smuggler_cliff', 'kit_mine_', 'kit_quarry_', 'kit_smelting_', 'kit_watchtower_', 'kit_stone_millrace', 'kit_toll_gatehouse', 'kit_inquisition_', 'kit_border_watch',
];
const CLEAR_EXACT = new Set(['terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill', 'terrain_watchtower', 'terrain_chateau_ruin', 'terrain_mine_entrance', 'terrain_city_gate', 'terrain_stone_well', 'prop_town_fountain_plaza', 'kit_watch_chapel_knoll', 'kit_standing_stone_ring', 'prop_wooden_dock_pier', 'kit_stepping_stone_ford']);

export interface ZoneCliffContext {
  W: number; D: number; slope: Float32Array; snx: Float32Array; snz: Float32Array;
  clearance: Float32Array; ceilingY: Float32Array; wallSupport: Uint8Array; regionGrid: string[]; regCols: number; regRows: number;
}
const zoneContextCache = new WeakMap<WorldZoneData, ZoneCliffContext>();

function resolveInstLocalBox(asset: string, sc: number): [number, number, number, number] {
  const fp = getAssetFootprint(asset);
  if (!fp || fp.kind === 'none') return [-1.6 * sc, 1.6 * sc, -1.6 * sc, 1.6 * sc];
  if (fp.kind === 'obb') return [fp.x0 * sc, fp.x1 * sc, fp.z0 * sc, fp.z1 * sc];
  if (fp.kind === 'circle') { const r = fp.radius * sc; return [fp.cx * sc - r, fp.cx * sc + r, fp.cz * sc - r, fp.cz * sc + r]; }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const b of fp.boxes) { if (b.x0 < x0) x0 = b.x0; if (b.x1 > x1) x1 = b.x1; if (b.z0 < z0) z0 = b.z0; if (b.z1 > z1) z1 = b.z1; }
  const ws = fp.walkSurface;
  if (ws && ws.type !== 'pyramid_dais') { if (ws.x0 < x0) x0 = ws.x0; if (ws.x1 > x1) x1 = ws.x1; if (ws.z0 < z0) z0 = ws.z0; if (ws.z1 > z1) z1 = ws.z1; }
  return Number.isFinite(x0) ? [x0 * sc, x1 * sc, z0 * sc, z1 * sc] : [-1.6 * sc, 1.6 * sc, -1.6 * sc, 1.6 * sc];
}

export function getZoneCliffContext(zone: WorldZoneData): ZoneCliffContext {
  const hit = zoneContextCache.get(zone);
  if (hit) return hit;
  ensureZoneTerrainUnpacked(zone);
  const W = zone.width, D = zone.depth, N = W * D, H = zone.height, T = zone.tileType;
  const slope = new Float32Array(N), gnx = new Float32Array(N), gnz = new Float32Array(N);
  for (let z = 1; z < D - 1; z++) for (let x = 1, r = z * W; x < W - 1; x++) {
    const i = r + x, dx = (H[i + 1] - H[i - 1]) * 0.5, dz = (H[i + W] - H[i - W]) * 0.5, inv = 1 / Math.sqrt(dx * dx + dz * dz + 1);
    slope[i] = Math.hypot(dx, dz); gnx[i] = -dx * inv; gnz[i] = -dz * inv;
  }
  const snx = new Float32Array(N), snz = new Float32Array(N);
  for (let z = 2; z < D - 2; z++) for (let x = 2, r = z * W; x < W - 2; x++) {
    const i = r + x, ax = (gnx[i] * 2 + gnx[i - 1] + gnx[i + 1] + gnx[i - W] + gnx[i + W]) / 6;
    const az = (gnz[i] * 2 + gnz[i - 1] + gnz[i + 1] + gnz[i - W] + gnz[i + W]) / 6, len = Math.hypot(ax, az) || 1;
    snx[i] = ax / len; snz[i] = az / len;
  }
  const blocked = new Uint8Array(N), wallSupport = new Uint8Array(N), ceilingY = new Float32Array(N).fill(1e4);
  for (let i = 0; i < N; i++) { const tt = T[i]; if (tt === 3 || tt === 8 || tt === 13 || ((tt === 4 || tt === 5 || tt === 6) && slope[i] < 0.72)) blocked[i] = 1; }
  for (const inst of zone.instances) {
    const a = inst.asset, isBridge = BRIDGE_ARCH_SET.has(a), isWallCrest = !isBridge && WALL_CREST_PREFIXES.some((p) => a.startsWith(p));
    const isBlock = !isBridge && !isWallCrest && (CLEAR_EXACT.has(a) || CLEAR_PREFIXES.some((p) => a.startsWith(p)));
    if (isWallCrest || a === 'bldg_montaillou_chateau' || a.startsWith('kit_castellas_') || a.startsWith('kit_montsegur_') || a.startsWith('kit_bastion_') || a.startsWith('kit_watchtower_')) {
      for (let z = Math.max(0, Math.floor(inst.z - 8)); z <= Math.min(D - 1, Math.ceil(inst.z + 8)); z++)
        for (let x = Math.max(0, Math.floor(inst.x - 8)), row = z * W; x <= Math.min(W - 1, Math.ceil(inst.x + 8)); x++)
          if ((x - inst.x) ** 2 + (z - inst.z) ** 2 <= 64) wallSupport[row + x] = 1;
    }
    if (!isBridge && !isWallCrest && !isBlock) continue;
    const sc = inst.scale || 1, yaw = inst.yaw || 0, cosY = Math.cos(yaw), sinY = Math.sin(yaw), [bx0, bx1, bz0, bz1] = resolveInstLocalBox(a, sc);
    const isRetain = a.startsWith('kit_retaining_wall'), isGate = isBlock && a.includes('gate');
    const isBldg = isBlock && (a.startsWith('bldg_') || a.startsWith('kit_occitan_') || a.startsWith('kit_alpine_') || a.startsWith('kit_comus_') || a.startsWith('kit_abbey_') || a === 'terrain_cottage' || a === 'terrain_tavern_inn' || a === 'terrain_smithy_forge');
    const pad = isBridge ? 0.60 : isWallCrest ? 1.45 : isRetain ? 1.65 : isBldg ? 0.70 : 0.28;
    const x0 = bx0 - pad, x1 = bx1 + pad, z0 = bz0 - pad, z1 = isBldg ? bz1 + 1.65 : bz1 + pad;
    const ri = Math.ceil(Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))));
    const instY = inst.y ?? H[clamp(Math.round(inst.z), 0, D - 1) * W + clamp(Math.round(inst.x), 0, W - 1)];
    for (let z = Math.max(0, Math.floor(inst.z - ri)); z <= Math.min(D - 1, Math.ceil(inst.z + ri)); z++) {
      for (let x = Math.max(0, Math.floor(inst.x - ri)), row = z * W, dz = z - inst.z; x <= Math.min(W - 1, Math.ceil(inst.x + ri)); x++) {
        const dx = x - inst.x, lx = dx * cosY - dz * sinY, lz = dx * sinY + dz * cosY;
        if (lx < x0 || lx > x1 || lz < z0 || lz > z1) continue;
        const idx = row + x;
        if (a === 'kit_cliff_overhang_alcove') { if (H[idx] <= instY + 1.2) blocked[idx] = 1; if (instY - 0.18 < ceilingY[idx]) ceilingY[idx] = instY - 0.18; }
        else if (isBridge) { if (instY - 0.18 < ceilingY[idx]) ceilingY[idx] = instY - 0.18; }
        else if (isWallCrest) { if (instY + 0.08 < ceilingY[idx]) ceilingY[idx] = instY + 0.08; if (slope[idx] < 0.62 && H[idx] >= instY - 0.65) blocked[idx] = 1; }
        else if (isGate) { if (H[idx] >= instY - 0.85) blocked[idx] = 1; else if (instY + 0.05 < ceilingY[idx]) ceilingY[idx] = instY + 0.05; }
        else blocked[idx] = 1;
      }
    }
  }
  const clearance = new Float32Array(N);
  for (let i = 0; i < N; i++) clearance[i] = blocked[i] ? 0 : 12;
  for (let z = 0; z < D; z++) for (let x = 0, r = z * W; x < W; x++) {
    let d = clearance[r + x]; if (!d) continue;
    if (x > 0) d = Math.min(d, clearance[r + x - 1] + 1); if (z > 0) d = Math.min(d, clearance[r - W + x] + 1); clearance[r + x] = d;
  }
  for (let z = D - 1; z >= 0; z--) for (let x = W - 1, r = z * W; x >= 0; x--) {
    let d = clearance[r + x]; if (!d) continue;
    if (x < W - 1) d = Math.min(d, clearance[r + x + 1] + 1); if (z < D - 1) d = Math.min(d, clearance[r + W + x] + 1); clearance[r + x] = d;
  }
  const regSums = new Map<string, { sx: number; sz: number; n: number }>();
  for (const inst of zone.instances) {
    if (!inst.region || inst.region.startsWith('wild_')) continue;
    const e = regSums.get(inst.region) ?? { sx: 0, sz: 0, n: 0 }; e.sx += inst.x; e.sz += inst.z; e.n++; regSums.set(inst.region, e);
  }
  const regCenters = [...regSums.entries()].map(([id, v]) => ({ id, x: v.sx / v.n, z: v.sz / v.n }));
  const regCols = Math.ceil(W / 16), regRows = Math.ceil(D / 16), regionGrid = new Array<string>(regCols * regRows);
  for (let rz = 0; rz < regRows; rz++) for (let rx = 0; rx < regCols; rx++) {
    const wx = rx * 16 + 8, wz = rz * 16 + 8; let bestId = 'wild_mountains', bestD = 115 * 115;
    for (const rc of regCenters) { const dd = (rc.x - wx) ** 2 + (rc.z - wz) ** 2; if (dd < bestD) { bestD = dd; bestId = rc.id; } }
    regionGrid[rz * regCols + rx] = bestId;
  }
  const ctx: ZoneCliffContext = { W, D, slope, snx, snz, clearance, ceilingY, wallSupport, regionGrid, regCols, regRows };
  zoneContextCache.set(zone, ctx);
  return ctx;
}

function evalCornerWeight(
  idx: number, slope: Float32Array, T: Uint8Array | number[], clearance: Float32Array, minSl: number,
  H?: Float32Array | number[], wallSupport?: Uint8Array, rockStyle: RockVisualStyle = 'classic', effMtn: 'broad_planar' | 'pure_terrain' | 'full_voronoi' = 'full_voronoi',
): number {
  const sl = slope[idx];
  if (!H || Boolean(wallSupport && wallSupport[idx]) || effMtn === 'full_voronoi') {
    const effSl = T[idx] === 7 ? Math.max(sl, minSl * 1.14 * smoothstep(minSl * 0.50, minSl * 0.80, sl)) : sl;
    return smoothstep(minSl * 0.72, minSl * 1.06, effSl) * smoothstep(0.38, 1.75, clearance[idx]);
  }
  const h = H[idx] ?? 0, lowBoost = (1 - smoothstep(24, 33, h)) * (T[idx] === 7 ? 1 : 0);
  const effSl = lowBoost > 0.01 ? Math.max(sl, minSl * 1.06 * smoothstep(minSl * 0.64, minSl * 0.90, sl) * lowBoost) : sl;
  const foothillHump = smoothstep(28, 38, h) * (1 - smoothstep(46, 56, h)), hiTargetSl = rockStyle === 'chiseled_slabs' ? 0.72 : 0.76;
  const altMinSl = lerp(minSl, hiTargetSl, smoothstep(42, 56, h)) + foothillHump * 0.18;
  let w = smoothstep(altMinSl * 0.76, altMinSl * 1.08, effSl) * smoothstep(0.38, 1.75, clearance[idx]);
  if (effMtn === 'pure_terrain') w *= 1 - smoothstep(38, 52, h);
  return w;
}

export function selectCliffFaces(zone: WorldZoneData, filter: CliffSelectionFilter = {}): CliffFaceSample[] {
  if (filter.explicitFaces) return [...filter.explicitFaces];
  ensureZoneTerrainUnpacked(zone);
  const { W, D, slope, snx, snz, clearance, ceilingY, wallSupport, regionGrid, regCols } = getZoneCliffContext(zone);
  const H = zone.height, T = zone.tileType, minSl = filter.minSlope ?? 0.68, rockStyle = filter.rockStyle ?? 'classic', effMtn = resolveEffectiveMountainMode(rockStyle, filter.mountainMode ?? 'style');
  const x0 = Math.max(2, Math.floor(filter.bounds?.x0 ?? 2)), x1 = Math.min(W - 3, Math.ceil(filter.bounds?.x1 ?? W - 3)), z0 = Math.max(2, Math.floor(filter.bounds?.z0 ?? 2)), z1 = Math.min(D - 3, Math.ceil(filter.bounds?.z1 ?? D - 3)), out: CliffFaceSample[] = [];
  for (let gz = z0; gz <= z1; gz++) for (let gx = x0, row = gz * W; gx <= x1; gx++) {
    const i = row + gx, w00 = evalCornerWeight(i, slope, T, clearance, minSl, H, wallSupport, rockStyle, effMtn), w10 = evalCornerWeight(i + 1, slope, T, clearance, minSl, H, wallSupport, rockStyle, effMtn), w01 = evalCornerWeight(i + W, slope, T, clearance, minSl, H, wallSupport, rockStyle, effMtn), w11 = evalCornerWeight(i + W + 1, slope, T, clearance, minSl, H, wallSupport, rockStyle, effMtn);
    if (filter.faceMask) { if (!filter.faceMask[i]) continue; } else if (Math.max(w00, w10, w01, w11) < 0.08 || (clearance[i] < 0.45 && Math.max(clearance[i + 1], clearance[i + W], clearance[i + W + 1]) < 0.95)) continue;
    const regId = regionGrid[(gz >> 4) * regCols + (gx >> 4)] ?? 'wild_mountains'; if (filter.regionIds && !filter.regionIds.has(regId)) continue;
    const nx = snx[i], nz = snz[i], sl = slope[i], ny = 1 / Math.sqrt(sl * sl + 1), h00 = H[i], h10 = H[i + 1], h01 = H[i + W], h11 = H[i + W + 1];
    const tx = clamp(Math.round(gx + nx * 1.6), 1, W - 2), tz = clamp(Math.round(gz + nz * 1.6), 1, D - 2), cx2 = clamp(Math.round(gx - nx * 1.5), 1, W - 2), cz2 = clamp(Math.round(gz - nz * 1.5), 1, D - 2);
    const isWallSupport = Boolean(wallSupport[i] || wallSupport[i + 1] || wallSupport[i + W] || wallSupport[i + W + 1]);
    out.push({ gx, gz, wx: gx + 0.5, wy: (h00 + h10 + h01 + h11) * 0.25, wz: gz + 0.5, nx, ny, nz, slope: sl, yLow: Math.min(h00, h10, h01, h11), yHigh: Math.max(h00, h10, h01, h11), isToe: slope[tz * W + tx] < minSl * 0.65 && sl >= minSl * 0.9, isCrest: slope[cz2 * W + cx2] < minSl * 0.65, clearance: clearance[i], ceilingY: ceilingY[i], regionId: regId, tileType: T[i], isWallSupport, h00, h10, h01, h11, w00, w10, w01, w11 });
  }
  return out;
}

interface SheetVert { wx: number; wz: number; baseY: number; nx: number; nz: number; tnx: number; tny: number; tnz: number; slope: number; w: number; clearance: number; ceilY: number; regId: string; blkId: number; macEdge: number; blkEdge: number; uBed: number; px: number; py: number; pz: number; }
interface SheetQuad { a: number; b: number; c: number; d: number; qx: number; qz: number; }
interface TalusJob { cx: number; cy: number; cz: number; rx: number; ry: number; rz: number; yaw: number; seed: number; regId: string; }
interface SheetLayout { verts: SheetVert[]; quads: SheetQuad[]; skirtEdges: Array<[number, number]>; perimKind: Uint8Array; nearCrest: Uint8Array; nearToe: Uint8Array; talusJobs: TalusJob[]; rockCount: number; }
interface SheetBuffers { pos: Float32Array; nrm: Float32Array; tNrm: Float32Array; col: Float32Array; meta: Float32Array; idx: Uint32Array; vCount: number; tCount: number; rockCount: number; }

function buildCliffSheetLayout(
  faces: readonly CliffFaceSample[], params: CliffGeneratorParams, step: number, isHighMtn: boolean,
  rockStyle: RockVisualStyle, effMtn: 'broad_planar' | 'pure_terrain' | 'full_voronoi', preset: CliffRockPreset,
  lodTier: 0 | 1 | 2 | 3, baseSeed: number, zone: WorldZoneData | undefined, zCtx: ZoneCliffContext | null,
): SheetLayout {
  const minSl = params.slopeThreshold, stepInt = Math.max(1, Math.round(step)), isClassic = rockStyle === 'classic';
  const isChis = rockStyle === 'chiseled_slabs', isStrat = rockStyle === 'stratified_karst', isPaint = rockStyle === 'painterly_gouache';
  const quadMap = new Map<number, { qx: number; qz: number; f: CliffFaceSample }>();
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    if (stepInt <= 1) quadMap.set(f.gz * 131072 + f.gx, { qx: f.gx, qz: f.gz, f });
    else { const qx = Math.floor(f.gx / stepInt), qz = Math.floor(f.gz / stepInt), k = qz * 131072 + qx, prev = quadMap.get(k); if (!prev || f.slope > prev.f.slope) quadMap.set(k, { qx, qz, f }); }
  }
  const vertMap = new Map<number, number>(), verts: SheetVert[] = [];
  const sampleFallback = (wx: number, wz: number, f: CliffFaceSample): SheetVert => {
    const u = clamp(wx - f.gx, 0, 1), v = clamp(wz - f.gz, 0, 1);
    let h00 = f.h00, h10 = f.h10, h01 = f.h01, h11 = f.h11;
    if (h00 === undefined || h10 === undefined || h01 === undefined || h11 === undefined) {
      const dhx = -f.nx * f.slope, dhz = -f.nz * f.slope;
      h00 = f.wy - 0.5 * (dhx + dhz); h10 = f.wy + 0.5 * (dhx - dhz); h01 = f.wy + 0.5 * (-dhx + dhz); h11 = f.wy + 0.5 * (dhx + dhz);
    }
    const baseY = lerp(lerp(h00, h10, u), lerp(h01, h11, u), v), w = lerp(lerp(f.w00 ?? 0.95, f.w10 ?? 0.95, u), lerp(f.w01 ?? 0.95, f.w11 ?? 0.95, u), v);
    const invT = 1 / Math.sqrt(f.slope * f.slope + 1), hLen = Math.hypot(f.nx, f.nz) || 1, fnx = f.nx / hLen, fnz = f.nz / hLen;
    return { wx, wz, baseY, nx: fnx, nz: fnz, tnx: fnx * f.slope * invT, tny: invT, tnz: fnz * f.slope * invT, slope: f.slope, w, clearance: f.clearance, ceilY: f.ceilingY ?? 1e4, regId: f.regionId, blkId: 0, macEdge: 1, blkEdge: 1, uBed: 0, px: wx, py: baseY, pz: wz };
  };
  const getOrCreateVert = (vx: number, vz: number, f: CliffFaceSample): number => {
    const key = vz * 131072 + vx, ex = vertMap.get(key); if (ex !== undefined) return ex;
    const wx = vx * stepInt, wz = vz * stepInt; let sv: SheetVert;
    if (zone && zCtx) {
      const W = zCtx.W, D = zCtx.D, H = zone.height, T = zone.tileType, gx = clamp(Math.floor(wx), 1, W - 2), gz = clamp(Math.floor(wz), 1, D - 2), u = wx - gx, v = wz - gz, i00 = gz * W + gx, i10 = i00 + 1, i01 = i00 + W, i11 = i00 + W + 1;
      const baseY = lerp(lerp(H[i00], H[i10], u), lerp(H[i01], H[i11], u), v), nxRaw = lerp(lerp(zCtx.snx[i00], zCtx.snx[i10], u), lerp(zCtx.snx[i01], zCtx.snx[i11], u), v);
      const nzRaw = lerp(lerp(zCtx.snz[i00], zCtx.snz[i10], u), lerp(zCtx.snz[i01], zCtx.snz[i11], u), v), nLen = Math.hypot(nxRaw, nzRaw) || 1;
      const sl = lerp(lerp(zCtx.slope[i00], zCtx.slope[i10], u), lerp(zCtx.slope[i01], zCtx.slope[i11], u), v), invT = 1 / Math.sqrt(sl * sl + 1), cl = lerp(lerp(zCtx.clearance[i00], zCtx.clearance[i10], u), lerp(zCtx.clearance[i01], zCtx.clearance[i11], u), v);
      const cw = (k: number) => evalCornerWeight(k, zCtx.slope, T, zCtx.clearance, minSl, H, zCtx.wallSupport, rockStyle, effMtn);
      const w = lerp(lerp(cw(i00), cw(i10), u), lerp(cw(i01), cw(i11), u), v);
      const ceilY = Math.min(zCtx.ceilingY[i00], u > 0 ? zCtx.ceilingY[i10] : 1e4, v > 0 ? zCtx.ceilingY[i01] : 1e4, u > 0 && v > 0 ? zCtx.ceilingY[i11] : 1e4), nx = nxRaw / nLen, nz = nzRaw / nLen;
      sv = { wx, wz, baseY, nx, nz, tnx: nx * sl * invT, tny: invT, tnz: nz * sl * invT, slope: sl, w, clearance: cl, ceilY, regId: zCtx.regionGrid[(gz >> 4) * zCtx.regCols + (gx >> 4)] ?? f.regionId, blkId: 0, macEdge: 1, blkEdge: 1, uBed: 0, px: wx, py: baseY, pz: wz };
    } else sv = sampleFallback(wx, wz, f);
    const id = verts.length; verts.push(sv); vertMap.set(key, id); return id;
  };
  const quads: SheetQuad[] = []; for (const q of quadMap.values()) quads.push({ a: getOrCreateVert(q.qx, q.qz, q.f), b: getOrCreateVert(q.qx + 1, q.qz, q.f), c: getOrCreateVert(q.qx, q.qz + 1, q.f), d: getOrCreateVert(q.qx + 1, q.qz + 1, q.f), qx: q.qx, qz: q.qz });
  const splitY = isChis ? 42 : 44, perimKind = new Uint8Array(verts.length), nearCrest = new Uint8Array(verts.length), nearToe = new Uint8Array(verts.length), skirtEdges: Array<[number, number]> = [];
  const hasWorldQuad = (nqx: number, nqz: number): boolean => {
    if (!zone || !zCtx) return false;
    const W = zCtx.W, D = zCtx.D, H = zone.height, T = zone.tileType, cw = (k: number) => evalCornerWeight(k, zCtx.slope, T, zCtx.clearance, minSl, H, zCtx.wallSupport, rockStyle, effMtn);
    for (let dz = 0; dz < stepInt; dz++) for (let dx = 0; dx < stepInt; dx++) {
      const gx = nqx * stepInt + dx, gz = nqz * stepInt + dz; if (gx < 2 || gx > W - 3 || gz < 2 || gz > D - 3) continue;
      const i = gz * W + gx; if (zCtx.clearance[i] < 0.45 && Math.max(zCtx.clearance[i + 1], zCtx.clearance[i + W], zCtx.clearance[i + W + 1]) < 0.95) continue;
      if (Math.max(cw(i), cw(i + 1), cw(i + W), cw(i + W + 1)) < 0.08) continue;
      if (effMtn === 'full_voronoi') return true;
      const ws = Boolean(zCtx.wallSupport[i] || zCtx.wallSupport[i + 1] || zCtx.wallSupport[i + W] || zCtx.wallSupport[i + W + 1]), wy = (H[i] + H[i + 1] + H[i + W] + H[i + W + 1]) * 0.25;
      if (isHighMtn ? (!ws && wy >= splitY) : (ws || wy < splitY)) return true;
    }
    return false;
  };
  for (let i = 0; i < quads.length; i++) {
    const q = quads[i], qx = q.qx, qz = q.qz, nbrs: Array<[number, number, number, number, number, number]> = [[qx, qz - 1, q.b, q.a, 0, -1], [qx, qz + 1, q.c, q.d, 0, 1], [qx - 1, qz, q.a, q.c, -1, 0], [qx + 1, qz, q.d, q.b, 1, 0]];
    for (let k = 0; k < 4; k++) {
      const [nqx, nqz, v0, v1, edx, edz] = nbrs[k]; if (quadMap.has(nqz * 131072 + nqx)) continue;
      const seam = hasWorldQuad(nqx, nqz); if (!seam || stepInt >= 2) skirtEdges.push([v0, v1]);
      if (!seam) { const downDot = edx * ((verts[v0].nx + verts[v1].nx) * 0.5) + edz * ((verts[v0].nz + verts[v1].nz) * 0.5), kind = downDot > 0.34 ? 1 : 2; if (kind > perimKind[v0]) perimKind[v0] = kind; if (kind > perimKind[v1]) perimKind[v1] = kind; }
    }
  }
  for (let i = 0; i < quads.length; i++) {
    const q = quads[i], vs = [q.a, q.b, q.c, q.d], hasC = perimKind[q.a] === 2 || perimKind[q.b] === 2 || perimKind[q.c] === 2 || perimKind[q.d] === 2, hasT = perimKind[q.a] === 1 || perimKind[q.b] === 1 || perimKind[q.c] === 1 || perimKind[q.d] === 1;
    if (hasC || hasT) for (let k = 0; k < 4; k++) if (perimKind[vs[k]] === 0) { if (hasC) nearCrest[vs[k]] = 1; if (hasT) nearToe[vs[k]] = 1; }
  }

  const visitedBlocks = new Set<number>(), densSqrt = Math.sqrt(Math.max(0.35, params.density));
  const slabScaleMul = isHighMtn ? (isChis ? 4.2 : isPaint ? 3.4 : 3.2) : (isChis ? 1.65 : 1.0);
  const protMul = isHighMtn ? (isChis ? 0.22 : isPaint ? 0.24 : 0.26) : (isClassic ? 1.0 : rockStyle === 'textured_limestone' ? 0.90 : isStrat ? 0.86 : isChis ? 0.84 : 0.88);
  const fissOptMul = isHighMtn ? (isChis ? 0.14 : isPaint ? 0.16 : 0.18) : (isStrat ? 0.70 : isChis ? 0.34 : isPaint ? 0.62 : rockStyle === 'textured_limestone' ? 0.86 : 1.0);
  const strataOptMul = isHighMtn ? (isChis ? 0.22 : isPaint ? 0.46 : 0.38) : (isStrat ? 1.18 : isPaint ? 1.12 : isChis ? 0.72 : 1.0);
  const basePushOffset = isHighMtn ? 0.14 : 0.42;
  for (let i = 0; i < verts.length; i++) {
    const sv = verts[i], regInfo = preset === 'auto_regional' ? (REGION_STYLE_MAP[sv.regId] ?? REGION_STYLE_MAP.wild_mountains) : null;
    const effScale = params.blockScale * (regInfo ? regInfo.blockScaleMul : 1.0) * slabScaleMul;
    const effSharp = clamp(params.cleavageSharpness * (regInfo ? regInfo.sharpMul : 1.0) * (isChis ? 1.12 : isStrat ? 0.72 : 1.0), 0.2, 1.0);
    const effTilt = params.strataTilt + (regInfo ? regInfo.tiltAdd : 0);
    const effFiss = clamp(params.fissureDepth * (regInfo ? regInfo.fissMul : 1.0) * fissOptMul, 0, 1.35);
    const effStrata = clamp(params.strataStepping * (regInfo ? regInfo.strataMul : 1.0) * strataOptMul, 0, 1.15);
    const pAsp = regInfo ? regInfo.pillarAspect : (preset === 'alpine_frost' ? 3.1 : preset === 'granite_boulders' ? 1.7 : 2.35);
    const { wx, baseY, wz, nx, nz, w } = sv, tx = -nz, tz = nx, lowW = fbm3(wx * 0.042, baseY * 0.036, wz * 0.042, baseSeed + 17), warpAmp = isHighMtn ? 0.65 : 1.65;
    const wxW = wx + lowW * warpAmp, wyW = baseY + fbm3(wx * 0.04, baseY * 0.04, wz * 0.04, baseSeed + 61) * (isHighMtn ? 0.55 : 1.25), wzW = wz + fbm3(wx * 0.042, baseY * 0.036, wz * 0.042, baseSeed + 109) * warpAmp;
    const sMacH = 8.4 * effScale, sMacV = sMacH * pAsp, vMac = voronoi3(wxW / sMacH, wyW / sMacV, wzW / sMacH, baseSeed + 313, _vOutA);
    const macEdge = clamp((vMac.d2 - vMac.d1) * 1.75, 0, 1), macRelief = 0.28 + hashInt(vMac.id1, 11) * 0.92, macFault = (hashInt(vMac.id1, 19) - 0.5) * (isHighMtn ? 2.4 : 5.2);
    const dSc = effScale / densSqrt, sBlkH = 3.65 * dSc, sBlkV = 5.75 * dSc, vBlk = voronoi3(wxW / sBlkH, wyW / sBlkV, wzW / sBlkH, baseSeed + 733, _vOutB);
    visitedBlocks.add(vBlk.id1);
    const blkEdge = clamp((vBlk.d2 - vBlk.d1) * 2.25, 0, 1), blkDepth = (hashInt(vBlk.id1, 23) - 0.26) * 0.96;
    const tiltTang = (hashInt(vBlk.id1, 29) - 0.5) * 0.72 * effSharp, tiltVert = (hashInt(vBlk.id1, 37) - 0.36) * 0.44 * effSharp;
    const relTang = clamp((wxW - vBlk.cx * sBlkH) * tx + (wzW - vBlk.cz * sBlkH) * tz, -3.2 * dSc, 3.2 * dSc), relVert = clamp(wyW - vBlk.cy * sBlkV, -4.0 * dSc, 4.0 * dSc);
    const planarSlab = (blkDepth + relTang * tiltTang + relVert * tiltVert) * smoothstep(0.0, 0.22, blkEdge);
    const buttressPush = 0.36 + 1.05 * macRelief * smoothstep(0.06, 0.76, macEdge);
    const bedH = 4.20 * (isHighMtn ? params.blockScale * 2.1 : params.blockScale), bedCoord = (baseY + (wx * 0.82 + wz * 0.57) * effTilt + macFault + lowW * 2.2) / bedH, uBed = bedCoord - Math.floor(bedCoord);
    const riser = uBed < 0.80 ? (uBed / 0.80) : 1.0 - smoothstep(0.82, 0.98, uBed), strataOut = (riser - 0.34) * effStrata * 1.08 * (isHighMtn ? 0.55 : params.blockScale);
    const strataY = (0.5 - uBed) * smoothstep(0.76, 0.94, uBed) * effStrata * 0.62 * (isHighMtn ? 0.35 : params.blockScale);
    const gullyCut = Math.pow(1 - smoothstep(0.0, 0.28, macEdge), 1.50) * effFiss * 1.15, crackCut = Math.pow(1 - smoothstep(0.0, 0.21, blkEdge), 1.55) * effFiss * 0.58;
    const seamCut = smoothstep(0.87, 0.96, uBed) * (1 - smoothstep(0.96, 1.0, uBed)) * effStrata * 0.42;
    const rawOut = Math.max(isHighMtn ? 0.06 : 0.10, (basePushOffset + (buttressPush + planarSlab * (isHighMtn ? 0.45 : 0.90) + strataOut - gullyCut - crackCut - seamCut) * params.protrusion * protMul) * clamp(0.80 + sv.slope * 0.22, 0.84, 1.52));
    const safeOut = sv.clearance < 3.0 ? Math.min(rawOut, Math.max(0.08, sv.clearance - 0.55)) : rawOut, pk = perimKind[i];
    if (isClassic) { const fo = lerp(-0.08, safeOut, w); sv.px = wx + nx * fo; sv.py = Math.min(sv.ceilY, baseY + (strataY + planarSlab * (isHighMtn ? 0.08 : 0.20) * effSharp) * w - (1 - w) * 0.05); sv.pz = wz + nz * fo; }
    else if (pk === 2) { const fo = 0.015 + safeOut * Math.min(w, 0.06) * 0.35; sv.px = wx + nx * fo; sv.py = Math.min(sv.ceilY, baseY + 0.015); sv.pz = wz + nz * fo; }
    else if (pk === 1) { const eW = Math.min(w, isChis ? 0.28 : 0.36), fo = lerp(0.02, safeOut, eW); sv.px = wx + nx * fo; sv.py = Math.min(sv.ceilY, baseY + (strataY + planarSlab * 0.12 * effSharp) * eW); sv.pz = wz + nz * fo; }
    else { const eW = nearCrest[i] ? w * (isChis ? 0.72 : 0.82) : w, fo = lerp(-0.06, safeOut, eW); sv.px = wx + nx * fo; sv.py = Math.min(sv.ceilY, baseY + (strataY + planarSlab * (isHighMtn ? 0.08 : 0.20) * effSharp) * eW - (1 - eW) * 0.04); sv.pz = wz + nz * fo; }
    sv.blkId = vBlk.id1; sv.macEdge = macEdge; sv.blkEdge = blkEdge; sv.uBed = uBed;
  }
  const talusJobs: TalusJob[] = [], talusScale = isHighMtn ? 0 : (isChis ? 0.35 : isPaint ? 0.45 : isStrat ? 0.55 : rockStyle === 'textured_limestone' ? 0.65 : 1.0);
  if (lodTier === 0 && params.talusAmount * talusScale > 0.05) {
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i]; if (!f.isToe || f.clearance < 1.75 || ((f.gx + f.gz) & 1) !== 0 || noise3(f.wx * 0.14, f.wy * 0.14, f.wz * 0.14, baseSeed + 911) < 0.08) continue;
      const seed = (Math.imul(f.gx, 73856093) ^ Math.imul(f.gz, 19349663) ^ baseSeed ^ 7919) >>> 0, r0 = hashInt(seed, 1), r1 = hashInt(seed, 2), r2 = hashInt(seed, 3);
      if (r1 >= params.talusAmount * talusScale * 0.58) continue;
      const tr = (0.42 + r0 * 0.44) * params.blockScale, distOut = 0.65 + r2 * 0.78;
      talusJobs.push({ cx: f.wx + f.nx * distOut, cy: f.yLow - 0.10 + tr * 0.20, cz: f.wz + f.nz * distOut, rx: tr * 1.18, ry: tr * 0.70, rz: tr * 0.94, yaw: r2 * Math.PI * 2, seed, regId: f.regionId });
    }
  }
  return { verts, quads, skirtEdges, perimKind, nearCrest, nearToe, talusJobs, rockCount: visitedBlocks.size + talusJobs.length };
}

function buildCliffSheetBuffers(
  faces: readonly CliffFaceSample[], params: CliffGeneratorParams, step: number, isHighMtn: boolean,
  rockStyle: RockVisualStyle, effMtn: 'broad_planar' | 'pure_terrain' | 'full_voronoi', preset: CliffRockPreset,
  lodTier: 0 | 1 | 2 | 3, baseSeed: number, snowY: number, zone: WorldZoneData | undefined, zCtx: ZoneCliffContext | null, defPal: CliffPalette,
): SheetBuffers {
  const minSl = params.slopeThreshold, stepInt = Math.max(1, Math.round(step)), isClassic = rockStyle === 'classic';
  const isChis = rockStyle === 'chiseled_slabs', isStrat = rockStyle === 'stratified_karst', isPaint = rockStyle === 'painterly_gouache';
  const fissOptMul = isHighMtn ? (isChis ? 0.14 : isPaint ? 0.16 : 0.18) : (isStrat ? 0.70 : isChis ? 0.34 : isPaint ? 0.62 : rockStyle === 'textured_limestone' ? 0.86 : 1.0);
  const strataOptMul = isHighMtn ? (isChis ? 0.22 : isPaint ? 0.46 : 0.38) : (isStrat ? 1.18 : isPaint ? 1.12 : isChis ? 0.72 : 1.0);
  const { verts, quads, skirtEdges, perimKind, nearCrest, nearToe, talusJobs, rockCount } = buildCliffSheetLayout(faces, params, step, isHighMtn, rockStyle, effMtn, preset, lodTier, baseSeed, zone, zCtx);
  const skirtVertMap = new Map<number, number>(), skirtBase = verts.length, skirtOrigIdx: number[] = [];
  const getSkirtVert = (vi: number): number => { let si = skirtVertMap.get(vi); if (si === undefined) { si = skirtBase + skirtOrigIdx.length; skirtOrigIdx.push(vi); skirtVertMap.set(vi, si); } return si; };
  for (let i = 0; i < skirtEdges.length; i++) { getSkirtVert(skirtEdges[i][0]); getSkirtVert(skirtEdges[i][1]); }
  const sheetVertCount = verts.length + skirtOrigIdx.length, totalVerts = sheetVertCount + talusJobs.length * TALUS_POLY.vCount;
  const totalTris = quads.length * 2 + skirtEdges.length * 2 + talusJobs.length * TALUS_POLY.tCount;
  const posArr = new Float32Array(totalVerts * 3), nrmArr = new Float32Array(totalVerts * 3), tNrmArr = new Float32Array(totalVerts * 3), colArr = new Float32Array(totalVerts * 3);
  const metaArr = new Float32Array(totalVerts * 4), idxArr = new Uint32Array(totalTris * 3);
  for (let i = 0; i < verts.length; i++) { const sv = verts[i], o = i * 3; posArr[o] = sv.px; posArr[o + 1] = sv.py; posArr[o + 2] = sv.pz; tNrmArr[o] = sv.tnx; tNrmArr[o + 1] = sv.tny; tNrmArr[o + 2] = sv.tnz; }
  const skirtInset = stepInt >= 2 ? 0.65 : 0.42, skirtDrop = stepInt >= 2 ? 0.62 : 0.36;
  for (let i = 0; i < skirtOrigIdx.length; i++) {
    const srcI = skirtOrigIdx[i], sv = verts[srcI], pk = perimKind[srcI], o = (skirtBase + i) * 3;
    if (!isClassic && pk === 2) { posArr[o] = sv.wx - sv.nx * 0.24; posArr[o + 1] = sv.baseY - 0.18; posArr[o + 2] = sv.wz - sv.nz * 0.24; }
    else if (!isClassic && pk === 1) { posArr[o] = sv.wx + sv.nx * 0.06; posArr[o + 1] = sv.baseY - 0.22; posArr[o + 2] = sv.wz + sv.nz * 0.06; }
    else { posArr[o] = sv.px - sv.nx * skirtInset; posArr[o + 1] = sv.py - skirtDrop; posArr[o + 2] = sv.pz - sv.nz * skirtInset; }
    tNrmArr[o] = sv.tnx; tNrmArr[o + 1] = sv.tny; tNrmArr[o + 2] = sv.tnz;
  }
  let idxO = 0;
  const accumTriNormal = (ia: number, ib: number, ic: number) => {
    const a = ia * 3, b = ib * 3, c = ic * 3, e1x = posArr[b] - posArr[a], e1y = posArr[b + 1] - posArr[a + 1], e1z = posArr[b + 2] - posArr[a + 2];
    const e2x = posArr[c] - posArr[a], e2y = posArr[c + 1] - posArr[a + 1], e2z = posArr[c + 2] - posArr[a + 2];
    const fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
    nrmArr[a] += fnx; nrmArr[a + 1] += fny; nrmArr[a + 2] += fnz; nrmArr[b] += fnx; nrmArr[b + 1] += fny; nrmArr[b + 2] += fnz; nrmArr[c] += fnx; nrmArr[c + 1] += fny; nrmArr[c + 2] += fnz;
  };
  for (let i = 0; i < quads.length; i++) {
    const q = quads[i], va = verts[q.a], vb = verts[q.b], vc = verts[q.c], vd = verts[q.d], sameAD = va.blkId === vd.blkId ? 1 : 0, sameBC = vb.blkId === vc.blkId ? 1 : 0;
    if (sameAD !== sameBC ? sameAD > sameBC : Math.abs(va.py - vd.py) <= Math.abs(vb.py - vc.py)) {
      idxArr[idxO++] = q.a; idxArr[idxO++] = q.c; idxArr[idxO++] = q.d; accumTriNormal(q.a, q.c, q.d);
      idxArr[idxO++] = q.a; idxArr[idxO++] = q.d; idxArr[idxO++] = q.b; accumTriNormal(q.a, q.d, q.b);
    } else {
      idxArr[idxO++] = q.a; idxArr[idxO++] = q.c; idxArr[idxO++] = q.b; accumTriNormal(q.a, q.c, q.b);
      idxArr[idxO++] = q.b; idxArr[idxO++] = q.c; idxArr[idxO++] = q.d; accumTriNormal(q.b, q.c, q.d);
    }
  }
  for (let i = 0; i < skirtEdges.length; i++) { const [a, b] = skirtEdges[i], sa = skirtVertMap.get(a)!, sb = skirtVertMap.get(b)!; idxArr[idxO++] = a; idxArr[idxO++] = sa; idxArr[idxO++] = sb; idxArr[idxO++] = a; idxArr[idxO++] = sb; idxArr[idxO++] = b; }
  for (let i = 0; i < verts.length; i++) {
    const sv = verts[i], o = i * 3, mo = i * 4, nl = Math.hypot(nrmArr[o], nrmArr[o + 1], nrmArr[o + 2]) || 1;
    const vnx = nrmArr[o] / nl, vny = nrmArr[o + 1] / nl, vnz = nrmArr[o + 2] / nl; nrmArr[o] = vnx; nrmArr[o + 1] = vny; nrmArr[o + 2] = vnz;
    const regInfo = preset === 'auto_regional' ? (REGION_STYLE_MAP[sv.regId] ?? REGION_STYLE_MAP.wild_mountains) : null, pal = regInfo ? regInfo.pal : defPal;
    const effFiss = clamp(params.fissureDepth * (regInfo ? regInfo.fissMul : 1.0) * fissOptMul, 0, 1.35), effMoss = clamp(params.mossCap * (regInfo ? regInfo.mossMul : 1.0), 0, 1.15);
    const effStrata = clamp(params.strataStepping * (regInfo ? regInfo.strataMul : 1.0) * strataOptMul, 0, 1.15);
    const cBase = hexRgb(pal.base), cHi = hexRgb(pal.hi), cLo = hexRgb(pal.lo), cCrev = hexRgb(pal.crevice), cAcc = hexRgb(pal.accent), cTurf = hexRgb(pal.turf), cTurfHi = hexRgb(pal.turfHi);
    const fNoise = fbm3(sv.px * 0.11, sv.py * 0.11, sv.pz * 0.11, baseSeed + 311), blkTone = (hashInt(sv.blkId, 47) - 0.5) * (isHighMtn ? 0.09 : 0.16);
    const sunDot = vnx * 0.36 + vny * 0.62 + vnz * 0.56, tHi = smoothstep(-0.18, 0.66, sunDot * 0.88 + fNoise * 0.09 + blkTone), tLo = smoothstep(-0.88, 0.12, sunDot * 0.58 + vny * 0.38 + 0.28);
    let r = lerp(cLo[0], lerp(cBase[0], cHi[0], tHi), tLo), g = lerp(cLo[1], lerp(cBase[1], cHi[1], tHi), tLo), bl = lerp(cLo[2], lerp(cBase[2], cHi[2], tHi), tLo);
    const crevW = clamp((1 - smoothstep(0.0, 0.30, sv.macEdge)) * (0.26 + effFiss * 0.26) + (1 - smoothstep(0.0, 0.22, sv.blkEdge)) * (0.16 + effFiss * 0.22) + smoothstep(0.86, 0.96, sv.uBed) * (0.14 + effStrata * 0.20), 0, isHighMtn ? 0.28 : 0.56);
    const accW = smoothstep(0.16, 0.76, fNoise + 0.18) * (isClassic ? 0.20 : 0.26);
    r = lerp(lerp(r, cCrev[0], crevW), cAcc[0], accW); g = lerp(lerp(g, cCrev[1], crevW), cAcc[1], accW); bl = lerp(lerp(bl, cCrev[2], crevW), cAcc[2], accW);
    const upShelf = smoothstep(isClassic ? 0.73 : 0.70, isClassic ? 0.90 : 0.89, vny), rimTurf = (1 - smoothstep(minSl * 0.72, minSl * 1.04, sv.slope)) * smoothstep(isClassic ? 0.45 : 0.42, isClassic ? 0.85 : 0.84, vny) * (isClassic ? 0.78 : 0.82);
    let groundBlend = 0, toeAO = 0; const snowFade = 1 - smoothstep(snowY - 6, snowY + 4, sv.py);
    if (isClassic) {
      if ((upShelf > 0.01 && effMoss > 0.02) || rimTurf > 0.02) {
        if (sv.py >= snowY) { const sW = clamp(Math.max(upShelf * 0.92, rimTurf * 0.55) * smoothstep(snowY - 2, snowY + 13, sv.py), 0, 0.88); r = lerp(r, 0.92, sW); g = lerp(g, 0.94, sW); bl = lerp(bl, 0.97, sW); }
        else { const mW = clamp(Math.max(upShelf * effMoss * smoothstep(-0.32, 0.32, fNoise + 0.22) * 0.80, rimTurf), 0, 0.82), tt = smoothstep(-0.25, 0.45, fNoise); r = lerp(r, lerp(cTurf[0], cTurfHi[0], tt), mW); g = lerp(g, lerp(cTurf[1], cTurfHi[1], tt), mW); bl = lerp(bl, lerp(cTurf[2], cTurfHi[2], tt), mW); }
      }
    } else {
      if (sv.py >= snowY - 4) { const sW = clamp(Math.max(upShelf * 0.94, rimTurf * 0.55, smoothstep(0.48, 0.82, vny) * 0.72) * smoothstep(snowY - 4, snowY + 14, sv.py), 0, 0.90); r = lerp(r, 0.91, sW); g = lerp(g, 0.93, sW); bl = lerp(bl, 0.97, sW); }
      const pk = perimKind[i], shelfTurf = upShelf * effMoss * smoothstep(-0.36, 0.28, fNoise + 0.26) * 0.92;
      const lowWeightFade = (1 - smoothstep(0.06, 0.56, sv.w)) * smoothstep(-0.05, 0.55, vny);
      const perimGrass = pk === 2 ? 0.96 : pk === 1 ? (isPaint ? 0.74 : 0.68) : nearCrest[i] ? (isChis ? 0.34 : 0.42) * smoothstep(-0.12, 0.62, vny) + 0.12 : nearToe[i] ? 0.18 * smoothstep(-0.25, 0.45, fNoise) : 0;
      groundBlend = clamp(Math.max(shelfTurf, rimTurf * 1.06, lowWeightFade * 0.88, perimGrass) * snowFade, 0, 0.98);
      toeAO = clamp(Math.max((1 - smoothstep(0.06, 0.50, sv.w)) * (1 - smoothstep(0.55, 0.88, vny)) * 0.72, pk === 1 ? 0.80 : nearToe[i] ? 0.34 : 0) * snowFade, 0, 0.86);
    }
    const sm = clamp(0.97 + blkTone * 0.60 + fNoise * 0.04, 0.76, 1.12);
    colArr[o] = srgbLin(clamp(r * sm, 0, 1)); colArr[o + 1] = srgbLin(clamp(g * sm, 0, 1)); colArr[o + 2] = srgbLin(clamp(bl * sm, 0, 1));
    metaArr[mo] = groundBlend; metaArr[mo + 1] = toeAO; metaArr[mo + 2] = sv.uBed; metaArr[mo + 3] = smoothstep(38, 92, sv.py);
  }
  for (let i = 0; i < skirtOrigIdx.length; i++) {
    const srcI = skirtOrigIdx[i], sv = verts[srcI], pk = perimKind[srcI], srcO = srcI * 3, dstO = (skirtBase + i) * 3, dstM = (skirtBase + i) * 4;
    nrmArr[dstO] = nrmArr[srcO]; nrmArr[dstO + 1] = nrmArr[srcO + 1]; nrmArr[dstO + 2] = nrmArr[srcO + 2];
    const skDim = !isClassic && pk > 0 ? 1.0 : 0.78;
    colArr[dstO] = colArr[srcO] * skDim; colArr[dstO + 1] = colArr[srcO + 1] * skDim; colArr[dstO + 2] = colArr[srcO + 2] * skDim;
    const snowFade = 1 - smoothstep(snowY - 6, snowY + 4, sv.py);
    metaArr[dstM] = isClassic ? 0 : pk > 0 ? 0.98 * snowFade : metaArr[srcI * 4];
    metaArr[dstM + 1] = isClassic ? 0 : pk > 0 ? (pk === 1 ? 0.45 : 0.08) * snowFade : metaArr[srcI * 4 + 1];
    metaArr[dstM + 2] = metaArr[srcI * 4 + 2]; metaArr[dstM + 3] = metaArr[srcI * 4 + 3];
  }
  let vBase = sheetVertCount;
  for (let ji = 0; ji < talusJobs.length; ji++) {
    const j = talusJobs[ji], cy = Math.cos(j.yaw), sy = Math.sin(j.yaw), pal = preset === 'auto_regional' ? (REGION_STYLE_MAP[j.regId] ?? REGION_STYLE_MAP.wild_mountains).pal : defPal;
    const cBase = hexRgb(pal.base), cHi = hexRgb(pal.hi), cLo = hexRgb(pal.lo);
    for (let vi = 0; vi < TALUS_POLY.vCount; vi++) {
      let vx = TALUS_POLY.verts[vi * 3], vy = TALUS_POLY.verts[vi * 3 + 1], vz = TALUS_POLY.verts[vi * 3 + 2];
      const n = noise3(vx * 1.4, vy * 1.4, vz * 1.4, j.seed + 37), rm = 1 + n * 0.16; vx *= rm; vy *= rm; vz *= rm;
      if (vy > 0.62) vy = 0.62 + (vy - 0.62) * 0.25; if (vy < -0.15) vy -= 0.45 * (-vy - 0.15);
      const rx = vx * j.rx, ry = vy * j.ry, rz = vz * j.rz, o = (vBase + vi) * 3, mo = (vBase + vi) * 4, nl = Math.hypot(vx, vy, vz) || 1;
      posArr[o] = j.cx + rx * cy + rz * sy; posArr[o + 1] = j.cy + ry; posArr[o + 2] = j.cz - rx * sy + rz * cy;
      nrmArr[o] = (vx * cy + vz * sy) / nl; nrmArr[o + 1] = vy / nl; nrmArr[o + 2] = (-vx * sy + vz * cy) / nl;
      tNrmArr[o] = 0; tNrmArr[o + 1] = 1; tNrmArr[o + 2] = 0;
      const t = smoothstep(-0.4, 0.7, vy + n * 0.25), tm = 0.75 + t * 0.25;
      colArr[o] = srgbLin(clamp(lerp(cLo[0], lerp(cBase[0], cHi[0], t), tm), 0, 1)); colArr[o + 1] = srgbLin(clamp(lerp(cLo[1], lerp(cBase[1], cHi[1], t), tm), 0, 1)); colArr[o + 2] = srgbLin(clamp(lerp(cLo[2], lerp(cBase[2], cHi[2], t), tm), 0, 1));
      metaArr[mo] = isClassic ? 0 : smoothstep(0.18, -0.35, vy) * 0.45; metaArr[mo + 1] = isClassic ? 0 : smoothstep(0.25, -0.45, vy) * 0.65;
      metaArr[mo + 2] = 0.5; metaArr[mo + 3] = smoothstep(38, 92, j.cy);
    }
    for (let ti = 0; ti < TALUS_POLY.tCount; ti++) { idxArr[idxO++] = vBase + TALUS_POLY.tris[ti * 3]; idxArr[idxO++] = vBase + TALUS_POLY.tris[ti * 3 + 1]; idxArr[idxO++] = vBase + TALUS_POLY.tris[ti * 3 + 2]; }
    vBase += TALUS_POLY.vCount;
  }
  return { pos: posArr, nrm: nrmArr, tNrm: tNrmArr, col: colArr, meta: metaArr, idx: idxArr.subarray(0, idxO), vCount: totalVerts, tCount: idxO / 3, rockCount };
}

export interface CliffPhysicsConfig { preset: CliffRockPreset; params: CliffGeneratorParams; rockStyle: RockVisualStyle; mountainMode: MountainRockMode; }

export function bakeChunkProceduralRockMask(
  zone: WorldZoneData, cx: number, cz: number, chunkSize: number, subMask: Uint8Array, subW: number,
  groundH: (x: number, z: number) => number, cfg: CliffPhysicsConfig,
): void {
  if (zone.id !== 'overworld' || cfg.preset === 'terrain_only') return;
  const W = zone.width, D = zone.depth, subD = D * 2;
  const cSx0 = cx * chunkSize * 2, cSx1 = Math.min(subW - 1, (cx + 1) * chunkSize * 2 - 1);
  const cSz0 = cz * chunkSize * 2, cSz1 = Math.min(subD - 1, (cz + 1) * chunkSize * 2 - 1);
  const faces = selectCliffFaces(zone, { bounds: { x0: Math.max(2, cx * chunkSize - 3), z0: Math.max(2, cz * chunkSize - 3), x1: Math.min(W - 3, (cx + 1) * chunkSize + 2), z1: Math.min(D - 3, (cz + 1) * chunkSize + 2) }, minSlope: cfg.params.slopeThreshold, rockStyle: cfg.rockStyle, mountainMode: cfg.mountainMode });
  if (faces.length === 0) return;
  const zCtx = getZoneCliffContext(zone), effMtn = resolveEffectiveMountainMode(cfg.rockStyle, cfg.mountainMode), lowStep = cfg.rockStyle === 'chiseled_slabs' ? 2.0 : 1.0;
  const layouts: SheetLayout[] = [];
  if (effMtn === 'full_voronoi') layouts.push(buildCliffSheetLayout(faces, cfg.params, lowStep, false, cfg.rockStyle, effMtn, cfg.preset, 0, 1310, zone, zCtx));
  else {
    const splitY = cfg.rockStyle === 'chiseled_slabs' ? 42 : 44, lowFaces: CliffFaceSample[] = [], highFaces: CliffFaceSample[] = [];
    for (let i = 0; i < faces.length; i++) { const f = faces[i]; if (f.isWallSupport || f.wy < splitY) lowFaces.push(f); else if (effMtn === 'broad_planar') highFaces.push(f); }
    if (lowFaces.length > 0) layouts.push(buildCliffSheetLayout(lowFaces, cfg.params, lowStep, false, cfg.rockStyle, effMtn, cfg.preset, 0, 1310, zone, zCtx));
    if (highFaces.length > 0) layouts.push(buildCliffSheetLayout(highFaces, cfg.params, cfg.rockStyle === 'chiseled_slabs' ? 6.0 : 4.0, true, cfg.rockStyle, effMtn, cfg.preset, 0, 1310, zone, zCtx));
  }
  const rasterTri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx2: number, cy2: number, cz2: number) => {
    const sx0 = Math.max(cSx0, Math.floor(Math.min(ax, bx, cx2) * 2)), sx1 = Math.min(cSx1, Math.floor(Math.max(ax, bx, cx2) * 2));
    const sz0 = Math.max(cSz0, Math.floor(Math.min(az, bz, cz2) * 2)), sz1 = Math.min(cSz1, Math.floor(Math.max(az, bz, cz2) * 2));
    if (sx0 > sx1 || sz0 > sz1) return;
    const det = (bz - cz2) * (ax - cx2) + (cx2 - bx) * (az - cz2);
    if (Math.abs(det) < 1e-6) return;
    const invDet = 1 / det;
    for (let sz = sz0; sz <= sz1; sz++) {
      const pz = sz * 0.5 + 0.25, row = sz * subW;
      for (let sx = sx0; sx <= sx1; sx++) {
        if (subMask[row + sx]) continue;
        const px = sx * 0.5 + 0.25, l1 = ((bz - cz2) * (px - cx2) + (cx2 - bx) * (pz - cz2)) * invDet, l2 = ((cz2 - az) * (px - cx2) + (ax - cx2) * (pz - cz2)) * invDet;
        if (l1 >= -1e-4 && l2 >= -1e-4 && l1 + l2 <= 1.0001 && l1 * ay + l2 * by + (1 - l1 - l2) * cy2 - groundH(px, pz) > 0.22) subMask[row + sx] = 1;
      }
    }
  };
  for (const { verts, quads, skirtEdges, talusJobs } of layouts) {
    for (let i = 0; i < quads.length; i++) {
      const q = quads[i], va = verts[q.a], vb = verts[q.b], vc = verts[q.c], vd = verts[q.d], sameAD = va.blkId === vd.blkId ? 1 : 0, sameBC = vb.blkId === vc.blkId ? 1 : 0;
      if (sameAD !== sameBC ? sameAD > sameBC : Math.abs(va.py - vd.py) <= Math.abs(vb.py - vc.py)) {
        rasterTri(va.px, va.py, va.pz, vc.px, vc.py, vc.pz, vd.px, vd.py, vd.pz); rasterTri(va.px, va.py, va.pz, vd.px, vd.py, vd.pz, vb.px, vb.py, vb.pz);
      } else {
        rasterTri(va.px, va.py, va.pz, vc.px, vc.py, vc.pz, vb.px, vb.py, vb.pz); rasterTri(vb.px, vb.py, vb.pz, vc.px, vc.py, vc.pz, vd.px, vd.py, vd.pz);
      }
    }
    for (let i = 0; i < skirtEdges.length; i++) {
      const va = verts[skirtEdges[i][0]], vb = verts[skirtEdges[i][1]];
      if (Math.max(va.py - va.baseY, vb.py - vb.baseY) <= 0.22 && Math.hypot(va.px - va.wx, va.pz - va.wz) <= 0.35 && Math.hypot(vb.px - vb.wx, vb.pz - vb.wz) <= 0.35) continue;
      rasterTri(va.px, va.py, va.pz, vb.px, vb.py, vb.pz, vb.wx, vb.py, vb.wz); rasterTri(va.px, va.py, va.pz, vb.wx, vb.py, vb.wz, va.wx, va.py, va.wz);
    }
    for (let i = 0; i < talusJobs.length; i++) {
      const j = talusJobs[i], rMax = Math.max(j.rx, j.rz), cosY = Math.cos(j.yaw), sinY = Math.sin(j.yaw);
      const sx0 = Math.max(cSx0, Math.floor((j.cx - rMax) * 2)), sx1 = Math.min(cSx1, Math.floor((j.cx + rMax) * 2));
      const sz0 = Math.max(cSz0, Math.floor((j.cz - rMax) * 2)), sz1 = Math.min(cSz1, Math.floor((j.cz + rMax) * 2));
      for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0, pz = sz * 0.5 + 0.25, row = sz * subW; sx <= sx1; sx++) {
        if (subMask[row + sx]) continue;
        const px = sx * 0.5 + 0.25, dx = px - j.cx, dz = pz - j.cz, lx = (dx * cosY - dz * sinY) / j.rx, lz = (dx * sinY + dz * cosY) / j.rz, u2 = lx * lx + lz * lz;
        if (u2 <= 1.0 && j.cy + j.ry * 0.62 * Math.sqrt(1 - u2) - groundH(px, pz) > 0.22) subMask[row + sx] = 1;
      }
    }
  }
}

export function generateCliffGeometryFromSelection(
  faces: readonly CliffFaceSample[], params: CliffGeneratorParams,
  opts: { preset?: CliffRockPreset; lodTier?: 0 | 1 | 2 | 3; waterLevel?: number; snowLineY?: number; seed?: number; zone?: WorldZoneData; rockStyle?: RockVisualStyle; mountainMode?: MountainRockMode } = {},
): CliffGeometryOutput {
  const preset = opts.preset ?? 'auto_regional';
  if (preset === 'terrain_only' || faces.length === 0) return { geometry: new THREE.BufferGeometry(), rockCount: 0, triCount: 0, nearCliffTris: 0, highMountainTris: 0 };
  const lodTier = opts.lodTier ?? 0, baseSeed = opts.seed ?? 1310, snowY = opts.snowLineY ?? 68.5, rockStyle = opts.rockStyle ?? 'classic', effMtn = resolveEffectiveMountainMode(rockStyle, opts.mountainMode ?? 'style');
  const zone = opts.zone, zCtx = zone ? getZoneCliffContext(zone) : null, defPal = (CLIFF_PRESET_MAP[preset] ?? CLIFF_PRESET_MAP.auto_regional).palette;
  const lodStep = lodTier <= 1 ? 1.0 : lodTier === 2 ? 2.0 : 4.0, lowStep = rockStyle === 'chiseled_slabs' ? Math.max(2.0, lodStep) : lodStep;
  const sheets: SheetBuffers[] = []; let nearCliffTris = 0, highMountainTris = 0;
  if (effMtn === 'full_voronoi') {
    const s = buildCliffSheetBuffers(faces, params, lowStep, false, rockStyle, effMtn, preset, lodTier, baseSeed, snowY, zone, zCtx, defPal); sheets.push(s);
    let hiC = 0; for (let i = 0; i < faces.length; i++) if (faces[i].wy >= 44 && !faces[i].isWallSupport) hiC++;
    highMountainTris = Math.round(s.tCount * (hiC / faces.length)); nearCliffTris = s.tCount - highMountainTris;
  } else {
    const splitY = rockStyle === 'chiseled_slabs' ? 42 : 44, lowFaces: CliffFaceSample[] = [], highFaces: CliffFaceSample[] = [];
    for (let i = 0; i < faces.length; i++) { const f = faces[i]; if (f.isWallSupport || f.wy < splitY) lowFaces.push(f); else if (effMtn === 'broad_planar') highFaces.push(f); }
    if (lowFaces.length > 0) { const s = buildCliffSheetBuffers(lowFaces, params, lowStep, false, rockStyle, effMtn, preset, lodTier, baseSeed, snowY, zone, zCtx, defPal); sheets.push(s); nearCliffTris += s.tCount; }
    if (highFaces.length > 0) { const s = buildCliffSheetBuffers(highFaces, params, rockStyle === 'chiseled_slabs' ? Math.max(6.0, lodStep) : Math.max(4.0, lodStep), true, rockStyle, effMtn, preset, lodTier, baseSeed, snowY, zone, zCtx, defPal); sheets.push(s); highMountainTris += s.tCount; }
  }
  let totalV = 0, totalI = 0, totalRocks = 0; for (const s of sheets) { totalV += s.vCount; totalI += s.idx.length; totalRocks += s.rockCount; }
  if (totalV === 0 || totalI === 0) return { geometry: new THREE.BufferGeometry(), rockCount: 0, triCount: 0, nearCliffTris: 0, highMountainTris: 0 };
  let posOut: Float32Array, nrmOut: Float32Array, tNrmOut: Float32Array, colOut: Float32Array, metaOut: Float32Array, idxOut: Uint32Array;
  if (sheets.length === 1) ({ pos: posOut, nrm: nrmOut, tNrm: tNrmOut, col: colOut, meta: metaOut, idx: idxOut } = sheets[0]);
  else {
    posOut = new Float32Array(totalV * 3); nrmOut = new Float32Array(totalV * 3); tNrmOut = new Float32Array(totalV * 3); colOut = new Float32Array(totalV * 3); metaOut = new Float32Array(totalV * 4); idxOut = new Uint32Array(totalI);
    let vOff = 0, iOff = 0;
    for (const s of sheets) { posOut.set(s.pos, vOff * 3); nrmOut.set(s.nrm, vOff * 3); tNrmOut.set(s.tNrm, vOff * 3); colOut.set(s.col, vOff * 3); metaOut.set(s.meta, vOff * 4); for (let k = 0; k < s.idx.length; k++) idxOut[iOff + k] = s.idx[k] + vOff; vOff += s.vCount; iOff += s.idx.length; }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(posOut, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(nrmOut, 3)); geometry.setAttribute('aCliffTerrN', new THREE.BufferAttribute(tNrmOut, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colOut, 3)); geometry.setAttribute('aCliffMeta', new THREE.BufferAttribute(metaOut, 4));
  geometry.setIndex(new THREE.BufferAttribute(idxOut, 1)); geometry.computeBoundingSphere();
  return { geometry, rockCount: totalRocks, triCount: idxOut.length / 3, nearCliffTris, highMountainTris };
}
