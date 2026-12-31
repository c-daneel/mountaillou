import * as THREE from 'three';
import type { GameSettings, TreeStyleParams, TreeStylePreset } from '../core/types';
import { clamp255, pFbm, pNoise, pNoiseXY, pVoronoi } from './GroundTextureStyles';

export interface TreePresetDef {
  id: TreeStylePreset; icon: string; label: string; shortDesc: string;
  coniferDark: number; coniferLit: number; broadDark: number; broadLit: number;
  goldDark: number; goldLit: number; russetDark: number; russetLit: number;
  barkDark: number; barkLit: number; birchCol: number;
  boughFreq: number; facetMix: number; stylizedMode: number; classicMode: number;
  params: TreeStyleParams;
}

export const isTreeAssetName = (a: string): boolean =>
  a.startsWith('tree_') || a === 'terrain_pine_cluster' || a === 'terrain_autumn_birch' || a === 'terrain_oak_wheat' || a === 'kit_weeping_willow_tree';

export function getTreeSpeciesKind(a: string): number {
  if (a === 'terrain_pine_cluster' || a === 'tree_alpine_cypress' || a === 'tree_windswept_crag_pine' || a === 'tree_snow_dusted_spruce' || a === 'tree_tall_larch_gold') return 0;
  if (a === 'terrain_autumn_birch' || a === 'tree_young_birch_sapling_grove') return 2;
  return 1;
}

export const TREE_PRESET_DEFS: TreePresetDef[] = [
  { id: 'classic', icon: '🌲', label: 'Classic Flock', shortDesc: 'Original Montaillou tabletop sponge-flock foliage & smooth trunks.',
    coniferDark: 0x17482c, coniferLit: 0x2f7d47, broadDark: 0x2f5f20, broadLit: 0x6ba638, goldDark: 0xb67d18, goldLit: 0xf4c830, russetDark: 0x8f3414, russetLit: 0xd96b27,
    barkDark: 0x3b2c20, barkLit: 0x6e543d, birchCol: 0xcfc4ad, boughFreq: 1.0, facetMix: 0.0, stylizedMode: 0.0, classicMode: 1.0,
    params: { leafDetail: 1.0, macroScale: 1.0, paletteHarmony: 0.0, canopyDepth: 1.0 } },
  { id: 'pyrenean_pine_oak', icon: '🏔️', label: 'Pyrenean Pine & Oak', shortDesc: 'Crisp layered conifer bough shingles, serrated oak leaf rosettes, furrowed bark & chalk birch lenticels (default).',
    coniferDark: 0x0e2218, coniferLit: 0x3b5e3a, broadDark: 0x223617, broadLit: 0x627834, goldDark: 0x7a4c14, goldLit: 0xd09a36, russetDark: 0x5a2212, russetLit: 0xab4c22,
    barkDark: 0x271e17, barkLit: 0x5d4b39, birchCol: 0xc9c0ab, boughFreq: 1.25, facetMix: 0.16, stylizedMode: 0.0, classicMode: 0.0,
    params: { leafDetail: 1.25, macroScale: 1.08, paletteHarmony: 1.0, canopyDepth: 1.28 } },
  { id: 'painterly_gouache', icon: '🎨', label: 'Painterly Gouache', shortDesc: 'Bold concept-art gouache leaf brushstrokes & scalloped pine tiers with warm honey tops and cool indigo shadows.',
    coniferDark: 0x162d38, coniferLit: 0x548556, broadDark: 0x274434, broadLit: 0x90a846, goldDark: 0x8a521c, goldLit: 0xe6ba48, russetDark: 0x6b2620, russetLit: 0xd1612e,
    barkDark: 0x33221a, barkLit: 0x75563b, birchCol: 0xd4c8ae, boughFreq: 0.88, facetMix: 0.05, stylizedMode: 1.0, classicMode: 0.0,
    params: { leafDetail: 1.32, macroScale: 1.30, paletteHarmony: 1.0, canopyDepth: 1.22 } },
  { id: 'chiseled_faceted', icon: '💎', label: 'Chiseled Faceted', shortDesc: 'Sharp angular Voronoi leaf plates & crisp geometric flat facets matching Montaillou’s chiseled karst rock cliffs.',
    coniferDark: 0x12281f, coniferLit: 0x4b7049, broadDark: 0x2c401d, broadLit: 0x7d9142, goldDark: 0x845418, goldLit: 0xdba940, russetDark: 0x662916, russetLit: 0xc25e2a,
    barkDark: 0x2c251f, barkLit: 0x6b5d4e, birchCol: 0xc4bca8, boughFreq: 0.96, facetMix: 0.96, stylizedMode: 0.0, classicMode: 0.0,
    params: { leafDetail: 1.38, macroScale: 1.24, paletteHarmony: 0.98, canopyDepth: 1.48 } },
  { id: 'autumn_tapestry', icon: '🍂', label: 'Autumn Tapestry', shortDesc: 'Harmonized with Golden Autumn Heath turf — russet-olive oaks, dry mountain pines & lichen-dappled bark.',
    coniferDark: 0x182b1b, coniferLit: 0x4d6033, broadDark: 0x483f16, broadLit: 0xa68730, goldDark: 0x884f14, goldLit: 0xdca032, russetDark: 0x5c2112, russetLit: 0xbc5022,
    barkDark: 0x2d231a, barkLit: 0x68543e, birchCol: 0xcabca0, boughFreq: 1.12, facetMix: 0.18, stylizedMode: 0.0, classicMode: 0.0,
    params: { leafDetail: 1.26, macroScale: 1.15, paletteHarmony: 1.05, canopyDepth: 1.25 } },
  { id: 'dark_age_chronicle', icon: '⚔️', label: 'Dark-Age Chronicle', shortDesc: 'Moody woodcut stippled canopies, deep charcoal-spruce & moss-bronze oaks pairing with Dark-Age Slate water.',
    coniferDark: 0x091613, coniferLit: 0x264034, broadDark: 0x1a2615, broadLit: 0x48572d, goldDark: 0x5e3a12, goldLit: 0x9e722a, russetDark: 0x451a10, russetLit: 0x873b1d,
    barkDark: 0x181412, barkLit: 0x40372f, birchCol: 0xa89f8c, boughFreq: 1.22, facetMix: 0.30, stylizedMode: 0.0, classicMode: 0.0,
    params: { leafDetail: 1.40, macroScale: 1.04, paletteHarmony: 1.0, canopyDepth: 1.45 } },
];

export const TREE_PRESET_MAP: Record<TreeStylePreset, TreePresetDef> = Object.fromEntries(TREE_PRESET_DEFS.map((d) => [d.id, d])) as Record<TreeStylePreset, TreePresetDef>;
export const VALID_TREE_PRESETS = new Set<string>(TREE_PRESET_DEFS.map((d) => d.id));
export const cloneTreePresetParams = (preset: TreeStylePreset): TreeStyleParams => ({ ...(TREE_PRESET_MAP[preset] ?? TREE_PRESET_MAP.pyrenean_pine_oak).params });

export function clampTreeParams(p: Partial<TreeStyleParams> | undefined, base: TreeStyleParams): TreeStyleParams {
  const num = (v: unknown, fb: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb;
  return {
    leafDetail: num(p?.leafDetail, base.leafDetail, 0.0, 1.8), macroScale: num(p?.macroScale, base.macroScale, 0.5, 1.8),
    paletteHarmony: num(p?.paletteHarmony, base.paletteHarmony, 0.0, 1.5), canopyDepth: num(p?.canopyDepth, base.canopyDepth, 0.0, 1.8),
  };
}

const TEX_SZ = 256;
const texCache = new Map<TreeStylePreset, { canopyTex: THREE.DataTexture; barkTex: THREE.DataTexture }>();
const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);

function makeRepeatDataTex(data: Uint8Array): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, TEX_SZ, TEX_SZ, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.flipY = false; tex.needsUpdate = true;
  return tex;
}

export function getTreeStyleTextures(preset: TreeStylePreset): { canopyTex: THREE.DataTexture; barkTex: THREE.DataTexture } {
  const hit = texCache.get(preset); if (hit) return hit;
  const canopy = new Uint8Array(TEX_SZ * TEX_SZ * 4), bark = new Uint8Array(TEX_SZ * TEX_SZ * 4);
  const seedOff = TREE_PRESET_DEFS.findIndex((d) => d.id === preset) * 97 + 19;
  for (let y = 0; y < TEX_SZ; y++) for (let x = 0, v = y / TEX_SZ; x < TEX_SZ; x++) {
    const u = x / TEX_SZ, o = (y * TEX_SZ + x) * 4, macro = pFbm(u, v, 4, 3, 101 + seedOff), fine = pNoise(u, v, 32, 173 + seedOff);
    const vorM = pVoronoi(u, v, preset === 'chiseled_faceted' ? 5 : preset === 'painterly_gouache' ? 5 : 7, preset === 'chiseled_faceted' ? 5 : preset === 'painterly_gouache' ? 5 : 7, preset === 'chiseled_faceted' ? 0.90 : 0.84, 211 + seedOff);
    const vorF = pVoronoi(u, v, 14, 14, 0.90, 257 + seedOff);
    let broad = 0.5, height = 0.5, tip = 0.0;
    if (preset === 'chiseled_faceted') {
      const bevel = clamp01(0.42 + (-vorM.dx * 1.15 - vorM.dy * 1.35)), plateEdge = clamp01(vorM.edge * 5.2);
      broad = clamp01((0.12 + vorM.id * 0.54 + bevel * 0.34) * (0.58 + 0.42 * plateEdge)); height = clamp01(plateEdge * 0.55 + bevel * 0.45); tip = clamp01((bevel - 0.52) * 3.0) * plateEdge;
    } else if (preset === 'painterly_gouache') {
      const dab = clamp01(0.18 + vorM.id * 0.44 + (1.0 - vorM.d1 * 1.15) * 0.42 + (macro - 0.5) * 0.28);
      broad = Math.floor(dab * 4.0) / 4.0 * 0.84 + (1.0 - vorF.d1) * 0.16; height = clamp01((1.0 - vorM.d1 * 1.2) * 0.68 + macro * 0.32); tip = clamp01((dab - 0.56) * 3.2);
    } else if (preset === 'dark_age_chronicle') {
      const hatch = Math.sin((u * 14 + v * 10 + macro * 1.6) * Math.PI * 2) * 0.5 + 0.5, pocket = clamp01((1.0 - vorM.d1 * 1.42) * 0.72 + (1.0 - vorF.d1 * 1.15) * 0.28);
      broad = clamp01(pocket * 0.84 + hatch * 0.14 + (vorM.id - 0.5) * 0.28 - 0.06); height = clamp01(pocket * 0.74 + macro * 0.26); tip = clamp01((pocket - 0.58) * 3.0) * (0.65 + 0.35 * hatch);
    } else {
      const rosette = clamp01((1.0 - vorM.d1 * 1.38) * 0.58 + (1.0 - vorF.d1 * 1.2) * 0.30 + (macro - 0.15) * 0.34 + (vorM.id - 0.5) * 0.30);
      broad = clamp01(rosette * 0.88 + Math.abs(Math.sin((u * 7 - v * 5 + vorM.id) * Math.PI * 2)) * 0.12 + (fine - 0.5) * 0.14);
      height = clamp01((1.0 - vorM.d1 * 1.2) * 0.58 + (1.0 - vorF.d1) * 0.26 + macro * 0.16); tip = clamp01((rosette - 0.52) * 2.8);
    }
    const boughTiers = preset === 'painterly_gouache' ? 4 : 5;
    const tierFrac = ((v * boughTiers + Math.sin(u * Math.PI * 2 * (boughTiers + 1) + Math.floor(v * boughTiers) * 1.7) * 0.22) % 1 + 1) % 1;
    const boughArch = clamp01(Math.pow(tierFrac, 0.82) * 0.94 + 0.04), needles = pNoiseXY((u + tierFrac * 0.10 + 1) % 1, v, 24, 6, 313 + seedOff);
    const conifer = preset === 'chiseled_faceted' ? clamp01((Math.floor(boughArch * 3.0) / 3.0) * 0.62 + (0.20 + vorM.id * 0.58) * 0.38) : clamp01(boughArch * 0.68 + needles * 0.28 + (macro - 0.5) * 0.22);
    canopy[o] = clamp255(broad * 255); canopy[o + 1] = clamp255(conifer * 255); canopy[o + 2] = clamp255(tip * 255); canopy[o + 3] = clamp255(clamp01(height * 0.55 + boughArch * 0.45) * 255);
    const warp = (pNoise(u, v, 8, 401 + seedOff) - 0.5) * 0.07, ridge = pNoiseXY((u + warp + 1) % 1, v, 16, 4, 431 + seedOff), fissure = pNoiseXY((u + warp * 1.4 + 1) % 1, v, 32, 8, 457 + seedOff);
    const barkV = preset === 'chiseled_faceted' ? clamp01(Math.floor((ridge * 0.65 + vorM.id * 0.35) * 4) / 4) : clamp01(ridge * 0.62 + fissure * 0.38);
    const lenticel = pNoiseXY(u, v, 4, 32, 509 + seedOff), birchV = clamp01(0.86 + (macro - 0.5) * 0.12 - (lenticel > 0.72 ? (lenticel - 0.72) * 2.5 : 0));
    bark[o] = clamp255(barkV * 255); bark[o + 1] = clamp255(birchV * 255); bark[o + 2] = clamp255(clamp01((pFbm(u, v, 8, 3, 563 + seedOff) - 0.44) * 2.4) * 255); bark[o + 3] = clamp255(clamp01(ridge * 0.7 + fissure * 0.3) * 255);
  }
  const bundle = { canopyTex: makeRepeatDataTex(canopy), barkTex: makeRepeatDataTex(bark) };
  texCache.set(preset, bundle); return bundle;
}

const init = TREE_PRESET_MAP.classic;
const initTex = getTreeStyleTextures('classic');
export const sharedTreeUniforms = {
  uTreeCanopyTex: { value: initTex.canopyTex }, uTreeBarkTex: { value: initTex.barkTex },
  uConiferDark: { value: new THREE.Color(init.coniferDark) }, uConiferLit: { value: new THREE.Color(init.coniferLit) },
  uBroadDark: { value: new THREE.Color(init.broadDark) }, uBroadLit: { value: new THREE.Color(init.broadLit) },
  uGoldDark: { value: new THREE.Color(init.goldDark) }, uGoldLit: { value: new THREE.Color(init.goldLit) },
  uRussetDark: { value: new THREE.Color(init.russetDark) }, uRussetLit: { value: new THREE.Color(init.russetLit) },
  uBarkDark: { value: new THREE.Color(init.barkDark) }, uBarkLit: { value: new THREE.Color(init.barkLit) },
  uBirchCol: { value: new THREE.Color(init.birchCol) },
  uTreeParamsA: { value: new THREE.Vector4(init.params.leafDetail, init.params.macroScale, init.params.paletteHarmony, init.params.canopyDepth) },
  uTreeParamsB: { value: new THREE.Vector4(init.boughFreq, init.facetMix, init.stylizedMode, init.classicMode) },
  uTreeSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
};

export function syncTreeStyle(settings: Pick<GameSettings, 'treePreset' | 'treeParams'>): TreePresetDef {
  const s = TREE_PRESET_MAP[settings.treePreset] ?? TREE_PRESET_MAP.classic, p = clampTreeParams(settings.treeParams, s.params), tex = getTreeStyleTextures(s.id);
  sharedTreeUniforms.uTreeCanopyTex.value = tex.canopyTex; sharedTreeUniforms.uTreeBarkTex.value = tex.barkTex;
  sharedTreeUniforms.uConiferDark.value.setHex(s.coniferDark); sharedTreeUniforms.uConiferLit.value.setHex(s.coniferLit);
  sharedTreeUniforms.uBroadDark.value.setHex(s.broadDark); sharedTreeUniforms.uBroadLit.value.setHex(s.broadLit);
  sharedTreeUniforms.uGoldDark.value.setHex(s.goldDark); sharedTreeUniforms.uGoldLit.value.setHex(s.goldLit);
  sharedTreeUniforms.uRussetDark.value.setHex(s.russetDark); sharedTreeUniforms.uRussetLit.value.setHex(s.russetLit);
  sharedTreeUniforms.uBarkDark.value.setHex(s.barkDark); sharedTreeUniforms.uBarkLit.value.setHex(s.barkLit); sharedTreeUniforms.uBirchCol.value.setHex(s.birchCol);
  sharedTreeUniforms.uTreeParamsA.value.set(p.leafDetail, p.macroScale, p.paletteHarmony, p.canopyDepth);
  sharedTreeUniforms.uTreeParamsB.value.set(s.boughFreq, s.facetMix, s.stylizedMode, s.classicMode);
  return s;
}
