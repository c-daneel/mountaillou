import * as THREE from 'three';
import type {
  GameSettings, GroundGrassStyle, GroundPavedStyle,
  GroundRoadStyle, GroundRockStyle, GroundTexturePreset,
} from '../core/types';

export interface GroundPresetDef {
  id: GroundTexturePreset; icon: string; label: string; shortDesc: string;
  grass: Exclude<GroundGrassStyle, 'preset'>;
  road: Exclude<GroundRoadStyle, 'preset'>;
  paved: Exclude<GroundPavedStyle, 'preset'>;
  rock: Exclude<GroundRockStyle, 'preset'>;
}

export interface GroundSurfaceOption { id: string; label: string; }
export interface GroundSurfaceGroup {
  key: 'groundGrassStyle' | 'groundRoadStyle' | 'groundPavedStyle' | 'groundRockStyle';
  title: string; hint: string; options: GroundSurfaceOption[];
}

export const GROUND_PRESET_DEFS: GroundPresetDef[] = [
  {
    id: 'default', icon: '🗺️', label: 'Classic (Default)',
    shortDesc: 'Original soft-blended Montaillou ground textures (default).',
    grass: 'default', road: 'default', paved: 'default', rock: 'default',
  },
  {
    id: 'pyrenean_detailed', icon: '🏔️', label: 'Pyrenean Realism',
    shortDesc: 'Crisp fescue & clover turf, wagon-rutted gravel roads, irregular river-cobbles & stratified karst.',
    grass: 'alpine_clover', road: 'rutted_gravel', paved: 'river_cobble_lause', rock: 'stratified_karst',
  },
  {
    id: 'handpainted_storybook', icon: '🎨', label: 'Painterly Storybook',
    shortDesc: 'Gouache brushstroke grass tufts, warm ochre stepping-stone paths & beveled fieldstone cobbles.',
    grass: 'painterly_tufts', road: 'ochre_stepping', paved: 'storybook_fieldstone', rock: 'painterly_crag',
  },
  {
    id: 'lush_wildflower', icon: '🌼', label: 'Wildflower Meadow',
    shortDesc: 'Emerald spring pasture with daisies, buttercups & thyme, mossy loam trails & moss-jointed Roman stone.',
    grass: 'wildflower_meadow', road: 'mossy_loam', paved: 'mossy_roman', rock: 'sprouting_terrace',
  },
  {
    id: 'autumn_ochre', icon: '🍂', label: 'Golden Autumn Heath',
    shortDesc: 'Russet-gold transhumance turf with fallen beech leaves, leaf-verge cartways & honey-sandstone cobbles.',
    grass: 'autumn_heath', road: 'autumn_leaf_track', paved: 'honey_sandstone', rock: 'harvest_stubble',
  },
  {
    id: 'gritty_dark_age', icon: '⚔️', label: 'Weathered Dark-Age',
    shortDesc: 'Muted moorland sedge, dark muddy tracks with crushed slate grit, soot-worn basalt & stark slate crags.',
    grass: 'moorland_sedge', road: 'muddy_slate', paved: 'dark_basalt', rock: 'weathered_slate',
  },
];

export const GROUND_PRESET_MAP: Record<GroundTexturePreset, GroundPresetDef> = Object.fromEntries(
  GROUND_PRESET_DEFS.map((d) => [d.id, d]),
) as Record<GroundTexturePreset, GroundPresetDef>;

export const GROUND_SURFACE_GROUPS: GroundSurfaceGroup[] = [
  {
    key: 'groundGrassStyle', title: '🌿 Grass, Meadow & Forest Turf', hint: 'Slots 0–2 (Meadow, Pasture, Forest)',
    options: [
      { id: 'preset', label: 'Follow Pack' }, { id: 'default', label: 'Classic' },
      { id: 'alpine_clover', label: 'Fescue & Clover' }, { id: 'painterly_tufts', label: 'Painterly Tufts' },
      { id: 'wildflower_meadow', label: 'Wildflowers' }, { id: 'autumn_heath', label: 'Autumn Leaves' },
      { id: 'moorland_sedge', label: 'Moorland Sedge' },
    ],
  },
  {
    key: 'groundRoadStyle', title: '🛤️ Dirt Roads & Woodland Trails', hint: 'Slot 5 (Country Dirt Roads)',
    options: [
      { id: 'preset', label: 'Follow Pack' }, { id: 'default', label: 'Classic' },
      { id: 'rutted_gravel', label: 'Rutted Gravel' }, { id: 'ochre_stepping', label: 'Ochre Stepping' },
      { id: 'mossy_loam', label: 'Mossy Loam' }, { id: 'autumn_leaf_track', label: 'Autumn Track' },
      { id: 'muddy_slate', label: 'Mud & Slate' },
    ],
  },
  {
    key: 'groundPavedStyle', title: '🧱 Town Cobbles & Castle Flagstones', hint: 'Slots 4, 6, 11 (Streets & Courtyards)',
    options: [
      { id: 'preset', label: 'Follow Pack' }, { id: 'default', label: 'Classic' },
      { id: 'river_cobble_lause', label: 'River Cobbles' }, { id: 'storybook_fieldstone', label: 'Fieldstone' },
      { id: 'mossy_roman', label: 'Mossy Roman' }, { id: 'honey_sandstone', label: 'Honey Setts' },
      { id: 'dark_basalt', label: 'Dark Basalt' },
    ],
  },
  {
    key: 'groundRockStyle', title: '🪨 Cliff Karst, Farmland & Riverbed', hint: 'Slots 3, 7–10 (Soil, Rock, Silt, Snow)',
    options: [
      { id: 'preset', label: 'Follow Pack' }, { id: 'default', label: 'Classic' },
      { id: 'stratified_karst', label: 'Bedded Karst' }, { id: 'painterly_crag', label: 'Painterly Crag' },
      { id: 'sprouting_terrace', label: 'Sprouting Rows' }, { id: 'harvest_stubble', label: 'Golden Stubble' },
      { id: 'weathered_slate', label: 'Dark Slate' },
    ],
  },
];

export const VALID_GROUND_PRESETS = new Set<string>(GROUND_PRESET_DEFS.map((d) => d.id));
export const VALID_SURFACE_STYLES: Record<GroundSurfaceGroup['key'], Set<string>> = {
  groundGrassStyle: new Set(GROUND_SURFACE_GROUPS[0].options.map((o) => o.id)),
  groundRoadStyle: new Set(GROUND_SURFACE_GROUPS[1].options.map((o) => o.id)),
  groundPavedStyle: new Set(GROUND_SURFACE_GROUPS[2].options.map((o) => o.id)),
  groundRockStyle: new Set(GROUND_SURFACE_GROUPS[3].options.map((o) => o.id)),
};

export function resolveEffectiveSlotVariants(settings: GameSettings): {
  slots: string[]; customSlotBits: number; signature: string;
} {
  const def = GROUND_PRESET_MAP[settings.groundTexturePreset] ?? GROUND_PRESET_MAP.default;
  const grass = settings.groundGrassStyle === 'preset' ? def.grass : settings.groundGrassStyle;
  const road = settings.groundRoadStyle === 'preset' ? def.road : settings.groundRoadStyle;
  const paved = settings.groundPavedStyle === 'preset' ? def.paved : settings.groundPavedStyle;
  const rock = settings.groundRockStyle === 'preset' ? def.rock : settings.groundRockStyle;
  const slots = [grass, grass, grass, rock, paved, road, paved, rock, rock, rock, rock, paved];
  let customSlotBits = 0;
  for (let i = 0; i < 12; i++) if (slots[i] !== 'default') customSlotBits += 2 ** i;
  return { slots, customSlotBits, signature: slots.join('|') };
}

const TILE = 512;
const ATLAS_W = TILE * 4;
const ATLAS_H = TILE * 3;
const tileCache = new Map<string, Uint8ClampedArray>();
let defaultAtlasImage: CanvasImageSource | null = null;
let compositeCanvas: HTMLCanvasElement | null = null;
let compositeCtx: CanvasRenderingContext2D | null = null;
let compositeTex: THREE.CanvasTexture | null = null;
let compositeSig = '';
let compositeHasDefaultImg = false;
let fallbackDataTex: THREE.DataTexture | null = null;

export function setDefaultBiomeAtlasImage(img: CanvasImageSource | null): void {
  if (!img) return;
  defaultAtlasImage = img;
  compositeHasDefaultImg = false;
}

function hash2i(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pNoiseXY(u: number, v: number, px: number, py: number, seed: number): number {
  const mx = px - 1, my = py - 1;
  const fx = u * px, fy = v * py;
  const x0 = Math.floor(fx) & mx, y0 = Math.floor(fy) & my;
  const x1 = (x0 + 1) & mx, y1 = (y0 + 1) & my;
  const tx = fx - Math.floor(fx), ty = fy - Math.floor(fy);
  const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
  const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
  const a = hash2i(x0, y0, seed), b = hash2i(x1, y0, seed);
  const c = hash2i(x0, y1, seed), d = hash2i(x1, y1, seed);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

function pNoise(u: number, v: number, period: number, seed: number): number {
  return pNoiseXY(u, v, period, period, seed);
}

function pFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += pNoise(u, v, p, seed + o * 31) * amp;
    norm += amp; amp *= 0.5; p <<= 1;
  }
  return sum / norm;
}

const _vor = { d1: 0, d2: 0, edge: 0, id: 0, dx: 0, dy: 0 };
function pVoronoi(u: number, v: number, cx: number, cy: number, jitter: number, seed: number) {
  const mx = cx - 1, my = cy - 1;
  const gx = u * cx, gy = v * cy;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  let d1 = 9, d2 = 9, id = 0, bdx = 0, bdy = 0;
  for (let oy = -1; oy <= 1; oy++) {
    const ny = (iy + oy) & my;
    for (let ox = -1; ox <= 1; ox++) {
      const nx = (ix + ox) & mx;
      const rx = 0.5 + (hash2i(nx, ny, seed) - 0.5) * jitter;
      const ry = 0.5 + (hash2i(nx, ny, seed + 17) - 0.5) * jitter;
      const dx = (ix + ox + rx) - gx, dy = (iy + oy + ry) - gy;
      const dd = dx * dx + dy * dy;
      if (dd < d1) {
        d2 = d1; d1 = dd; bdx = dx; bdy = dy; id = hash2i(nx, ny, seed + 53);
      } else if (dd < d2) {
        d2 = dd;
      }
    }
  }
  const s1 = Math.sqrt(d1), s2 = Math.sqrt(d2);
  _vor.d1 = s1; _vor.d2 = s2; _vor.edge = s2 - s1; _vor.id = id; _vor.dx = bdx; _vor.dy = bdy;
  return _vor;
}

const clamp255 = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : v | 0);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function setPx(buf: Uint8ClampedArray, idx: number, r: number, g: number, b: number): void {
  buf[idx] = clamp255(r); buf[idx + 1] = clamp255(g); buf[idx + 2] = clamp255(b); buf[idx + 3] = 255;
}

function paintGrassTile(buf: Uint8ClampedArray, slot: number, style: string): void {
  const pal: Record<string, [number, number, number, number, number, number]> = {
    alpine_clover: [72, 118, 46, 128, 162, 66],
    painterly_tufts: [64, 126, 52, 146, 178, 68],
    wildflower_meadow: [52, 128, 52, 112, 176, 68],
    autumn_heath: [118, 108, 44, 174, 134, 52],
    moorland_sedge: [68, 82, 54, 110, 116, 76],
  };
  const c = pal[style] ?? pal.alpine_clover;
  const dryShift = slot === 1 ? 1 : 0, forestShift = slot === 2 ? 1 : 0;
  for (let y = 0; y < TILE; y++) {
    const v = y / TILE;
    for (let x = 0; x < TILE; x++) {
      const u = x / TILE;
      const macro = pFbm(u, v, 8, 3, 11 + slot * 7);
      const warp = (pNoise(u, v, 16, 41) - 0.5) * 0.04;
      const blades = pNoiseXY((u + warp + 1) % 1, v, 64, 16, 73);
      const fine = pNoise(u, v, 128, 97);
      let t = macro * 0.52 + blades * 0.34 + fine * 0.14;
      if (style === 'painterly_tufts') {
        const stroke = pVoronoi(u, v, 16, 16, 0.85, 131);
        t = Math.floor((macro * 0.65 + stroke.id * 0.35) * 5) / 5 + blades * 0.16;
      }
      let r = lerp(c[0], c[3], t), g = lerp(c[1], c[4], t), b = lerp(c[2], c[5], t);
      if (dryShift) { r = lerp(r, 152, 0.28); g = lerp(g, 138, 0.20); b = lerp(b, 78, 0.22); }
      if (forestShift) {
        const duff = smooth(0.46, 0.72, pFbm(u, v, 16, 3, 211));
        r = lerp(r * 0.74, 88, duff * 0.48); g = lerp(g * 0.78, 72, duff * 0.48); b = lerp(b * 0.74, 46, duff * 0.44);
      }
      const bladeTip = smooth(0.68, 0.94, blades * 0.65 + fine * 0.35);
      r += bladeTip * 22; g += bladeTip * 28; b += bladeTip * 10;
      const shadow = smooth(0.32, 0.06, blades * 0.6 + macro * 0.4);
      r *= 1 - shadow * 0.24; g *= 1 - shadow * 0.22; b *= 1 - shadow * 0.20;
      if (style === 'wildflower_meadow' && !forestShift) {
        const fl = pVoronoi(u, v, 32, 32, 0.92, 307);
        if (fl.d1 < 0.15 && fl.id > 0.72) {
          if (fl.id > 0.90) { r = 246; g = 244; b = 228; if (fl.d1 < 0.06) { r = 242; g = 196; b = 46; } }
          else if (fl.id > 0.81) { r = 245; g = 204; b = 58; }
          else { r = 176; g = 132; b = 222; }
        }
      } else if (style === 'autumn_heath') {
        const lf = pVoronoi(u, v, 32, 32, 0.9, 349);
        if (lf.d1 < 0.20 && lf.id > (forestShift ? 0.42 : 0.62)) {
          const leafPick = (lf.id * 13) % 1;
          if (leafPick > 0.5) { r = 198; g = 104; b = 34; } else { r = 166; g = 62; b = 28; }
        }
      } else if (style === 'alpine_clover') {
        const cl = pVoronoi(u, v, 32, 32, 0.85, 389);
        if (cl.d1 < 0.16 && cl.id > 0.76) { r = lerp(r, 94, 0.5); g = lerp(g, 152, 0.55); b = lerp(b, 64, 0.5); }
      }
      setPx(buf, (y * TILE + x) * 4, r, g, b);
    }
  }
}

function paintRoadTile(buf: Uint8ClampedArray, style: string): void {
  const pal: Record<string, [number, number, number, number, number, number]> = {
    rutted_gravel: [116, 94, 68, 166, 140, 106],
    ochre_stepping: [138, 104, 64, 186, 148, 96],
    mossy_loam: [96, 80, 58, 138, 118, 86],
    autumn_leaf_track: [112, 84, 56, 158, 122, 82],
    muddy_slate: [74, 68, 60, 112, 104, 92],
  };
  const c = pal[style] ?? pal.rutted_gravel;
  for (let y = 0; y < TILE; y++) {
    const v = y / TILE;
    for (let x = 0; x < TILE; x++) {
      const u = x / TILE;
      const macro = pFbm(u, v, 8, 3, 503);
      const grain = pNoise(u, v, 128, 521);
      const rutWave = Math.sin((u + (macro - 0.5) * 0.08) * Math.PI * 4) * 0.5 + 0.5;
      const rutShade = style === 'rutted_gravel' || style === 'muddy_slate' ? smooth(0.18, 0.75, rutWave) : 0.5;
      const baseT = macro * 0.55 + grain * 0.25 + rutShade * 0.20;
      let r = lerp(c[0], c[3], baseT), g = lerp(c[1], c[4], baseT), b = lerp(c[2], c[5], baseT);
      const peb = pVoronoi(u, v, 32, 32, 0.92, 563);
      if (peb.d1 < 0.24 && peb.id > (style === 'muddy_slate' ? 0.52 : 0.62)) {
        const bev = 0.84 + Math.max(-0.2, Math.min(0.28, (-peb.dx - peb.dy) * 1.1));
        const st = style === 'muddy_slate' ? 128 : 172;
        const tone = st + (peb.id - 0.5) * 56;
        r = lerp(r, tone * bev, 0.76); g = lerp(g, (tone - 6) * bev, 0.76); b = lerp(b, (tone - 14) * bev, 0.76);
      }
      if (style === 'ochre_stepping') {
        const st = pVoronoi(u, v, 8, 8, 0.78, 601);
        if (st.d1 < 0.28 && st.id > 0.45) {
          const edgeFade = smooth(0.28, 0.21, st.d1);
          const lit = 0.90 + (-st.dx - st.dy) * 0.45;
          r = lerp(r, 178 * lit, edgeFade * 0.82); g = lerp(g, 166 * lit, edgeFade * 0.82); b = lerp(b, 144 * lit, edgeFade * 0.82);
        }
      } else if (style === 'mossy_loam') {
        const moss = smooth(0.58, 0.82, pFbm(u, v, 16, 3, 631));
        r = lerp(r, 78, moss * 0.58); g = lerp(g, 118, moss * 0.62); b = lerp(b, 54, moss * 0.52);
      } else if (style === 'autumn_leaf_track') {
        const lf = pVoronoi(u, v, 32, 32, 0.92, 653);
        if (lf.d1 < 0.20 && lf.id > 0.68) {
          r = lf.id > 0.84 ? 196 : 162; g = lf.id > 0.84 ? 114 : 68; b = 34;
        }
      } else if (style === 'muddy_slate') {
        const wet = smooth(0.60, 0.84, macro * 0.7 + (1 - rutShade) * 0.3);
        r *= 1 - wet * 0.26; g *= 1 - wet * 0.24; b *= 1 - wet * 0.18;
      }
      setPx(buf, (y * TILE + x) * 4, r, g, b);
    }
  }
}

function paintPavedTile(buf: Uint8ClampedArray, slot: number, style: string): void {
  const isFlag = slot === 6 || slot === 11, isCrypt = slot === 11;
  const pal: Record<string, [number, number, number, number, number, number]> = {
    river_cobble_lause: [132, 126, 114, 92, 84, 72],
    storybook_fieldstone: [158, 148, 128, 116, 102, 82],
    mossy_roman: [136, 134, 120, 70, 96, 54],
    honey_sandstone: [176, 152, 112, 112, 94, 68],
    dark_basalt: [86, 88, 94, 44, 46, 50],
  };
  const c = pal[style] ?? pal.river_cobble_lause;
  const darken = isCrypt ? 0.56 : 1.0;
  for (let y = 0; y < TILE; y++) {
    const v = y / TILE;
    for (let x = 0; x < TILE; x++) {
      const u = x / TILE;
      const grain = pFbm(u, v, 32, 2, 701 + slot * 13);
      let mortar = 0, tone = 0.5, bev = 1.0;
      if (!isFlag) {
        const cells = style === 'storybook_fieldstone' ? 8 : 16;
        const vor = pVoronoi(u, v, cells, cells, style === 'honey_sandstone' ? 0.42 : 0.82, 733);
        mortar = 1 - smooth(0.04, 0.11, vor.edge);
        tone = vor.id;
        bev = 0.88 + Math.max(-0.22, Math.min(0.24, (-vor.dx - vor.dy) * 0.72));
      } else {
        const rows = 8, cols = 4;
        const gy = v * rows, rowIdx = Math.floor(gy) & (rows - 1), fy = gy - Math.floor(gy);
        const shift = (rowIdx & 1) * 0.5 + (hash2i(rowIdx, 3, 761) - 0.5) * 0.18;
        const gx = ((u + shift + 1) % 1) * cols, colIdx = Math.floor(gx) & (cols - 1), fx = gx - Math.floor(gx);
        const edgeD = Math.min(Math.min(fx, 1 - fx) * 1.4, Math.min(fy, 1 - fy));
        mortar = 1 - smooth(0.03, 0.085, edgeD);
        tone = hash2i(colIdx, rowIdx, 787);
        bev = 0.90 + (0.5 - fx) * 0.16 + (0.5 - fy) * 0.22;
      }
      const varMul = (0.82 + tone * 0.34) * (0.90 + grain * 0.20) * bev * darken;
      let r = lerp(c[0] * varMul, c[3] * darken, mortar);
      let g = lerp(c[1] * varMul, c[4] * darken, mortar);
      let b = lerp(c[2] * varMul, c[5] * darken, mortar);
      if (style === 'mossy_roman' && mortar > 0.25 && !isCrypt) {
        const m = smooth(0.35, 0.75, pNoise(u, v, 32, 811));
        r = lerp(r, 64, m * 0.55); g = lerp(g, 114, m * 0.65); b = lerp(b, 48, m * 0.55);
      }
      setPx(buf, (y * TILE + x) * 4, r, g, b);
    }
  }
}

function paintRockSoilTile(buf: Uint8ClampedArray, slot: number, style: string): void {
  for (let y = 0; y < TILE; y++) {
    const v = y / TILE;
    for (let x = 0; x < TILE; x++) {
      const u = x / TILE;
      let r = 128, g = 124, b = 116;
      if (slot === 3) {
        const furrow = Math.sin(v * Math.PI * 16 + (pNoise(u, v, 16, 853) - 0.5) * 0.8) * 0.5 + 0.5;
        const clod = pFbm(u, v, 32, 2, 863);
        const dark = style === 'weathered_slate' ? 0.74 : 1.0;
        r = lerp(66, 126, furrow * 0.65 + clod * 0.35) * dark;
        g = lerp(48, 92, furrow * 0.65 + clod * 0.35) * dark;
        b = lerp(34, 62, furrow * 0.65 + clod * 0.35) * dark;
        if (style === 'sprouting_terrace' && furrow > 0.68 && clod > 0.42) {
          r = lerp(r, 74, 0.62); g = lerp(g, 146, 0.68); b = lerp(b, 48, 0.58);
        } else if (style === 'harvest_stubble' && furrow > 0.58) {
          r = lerp(r, 198, 0.58); g = lerp(g, 164, 0.56); b = lerp(b, 78, 0.52);
        }
      } else if (slot === 7) {
        const vor = pVoronoi(u, v, 8, 8, 0.88, 907);
        const bed = Math.sin((v * 6 + pFbm(u, v, 8, 2, 919) * 1.4) * Math.PI * 2) * 0.5 + 0.5;
        const crack = 1 - smooth(0.02, 0.09, vor.edge);
        const grit = pNoise(u, v, 64, 937);
        const base = style === 'weathered_slate' ? [76, 82, 90] : style === 'harvest_stubble' ? [154, 138, 114] : [146, 142, 132];
        const shade = (0.76 + bed * 0.24 + vor.id * 0.16 + grit * 0.10) * (1 - crack * 0.42);
        r = base[0] * shade; g = base[1] * shade; b = base[2] * shade;
        if (style === 'sprouting_terrace' && bed > 0.72 && grit > 0.56) { r = lerp(r, 92, 0.45); g = lerp(g, 126, 0.48); b = lerp(b, 68, 0.42); }
      } else if (slot === 8) {
        const st = pVoronoi(u, v, 16, 16, 0.9, 953);
        const silt = pFbm(u, v, 16, 2, 967);
        const inStone = smooth(0.42, 0.26, st.d1);
        const tone = 88 + st.id * 62;
        r = lerp(84 + silt * 30, tone, inStone); g = lerp(90 + silt * 28, tone + 2, inStone); b = lerp(86 + silt * 24, tone - 2, inStone);
      } else if (slot === 9) {
        const vor = pVoronoi(u, v, 8, 8, 0.75, 983);
        const seam = 1 - smooth(0.02, 0.07, vor.edge);
        const vein = smooth(0.76, 0.94, pFbm(u, v, 16, 3, 991));
        r = 62 + vor.id * 22 + vein * 88 - seam * 26;
        g = 58 + vor.id * 18 + vein * 54 - seam * 24;
        b = 68 + vor.id * 24 + vein * 34 - seam * 22;
      } else {
        const drift = pFbm(u, v, 8, 3, 1009), sparkle = pNoise(u, v, 128, 1019);
        r = 216 + drift * 28 + sparkle * 10; g = 224 + drift * 24 + sparkle * 8; b = 236 + drift * 18 + sparkle * 6;
      }
      setPx(buf, (y * TILE + x) * 4, r, g, b);
    }
  }
}

function getOrBuildTilePixels(slot: number, style: string): Uint8ClampedArray {
  const key = `${slot}:${style}`;
  const cached = tileCache.get(key);
  if (cached) return cached;
  const buf = new Uint8ClampedArray(TILE * TILE * 4);
  if (slot <= 2) paintGrassTile(buf, slot, style);
  else if (slot === 5) paintRoadTile(buf, style);
  else if (slot === 4 || slot === 6 || slot === 11) paintPavedTile(buf, slot, style);
  else paintRockSoilTile(buf, slot, style);
  tileCache.set(key, buf);
  return buf;
}

export function resolveGroundAtlas(
  settings: GameSettings,
  defaultAtlasTex: THREE.Texture,
): { texture: THREE.Texture; customSlotBits: number; microDetail: number } {
  const { slots, customSlotBits, signature } = resolveEffectiveSlotVariants(settings);
  const microDetail = Math.max(0, Math.min(1.6, Number.isFinite(settings.groundMicroDetail) ? settings.groundMicroDetail : 1.0));
  if (customSlotBits === 0) return { texture: defaultAtlasTex, customSlotBits: 0, microDetail };
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    if (!fallbackDataTex) {
      fallbackDataTex = new THREE.DataTexture(new Uint8Array(4 * 3 * 4).fill(140), 4, 3, THREE.RGBAFormat);
      fallbackDataTex.needsUpdate = true;
    }
    return { texture: fallbackDataTex, customSlotBits, microDetail };
  }
  if (!compositeCanvas) {
    compositeCanvas = document.createElement('canvas');
    compositeCanvas.width = ATLAS_W; compositeCanvas.height = ATLAS_H;
    compositeCtx = compositeCanvas.getContext('2d');
    compositeTex = new THREE.CanvasTexture(compositeCanvas);
    compositeTex.colorSpace = THREE.SRGBColorSpace;
    compositeTex.minFilter = compositeTex.magFilter = THREE.LinearFilter;
    compositeTex.wrapS = compositeTex.wrapT = THREE.ClampToEdgeWrapping;
    compositeTex.generateMipmaps = false;
    compositeTex.flipY = true;
  }
  const hasDefImg = Boolean(defaultAtlasImage);
  if (compositeCtx && compositeTex && (compositeSig !== signature || (hasDefImg && !compositeHasDefaultImg))) {
    const srcW = (defaultAtlasImage as HTMLImageElement | null)?.width || 1280;
    const srcH = (defaultAtlasImage as HTMLImageElement | null)?.height || 960;
    const srcTileW = srcW / 4, srcTileH = srcH / 3;
    for (let slot = 0; slot < 12; slot++) {
      const col = slot % 4, row = Math.floor(slot / 4), dx = col * TILE, dy = row * TILE;
      if (slots[slot] === 'default') {
        if (defaultAtlasImage) {
          compositeCtx.drawImage(defaultAtlasImage, col * srcTileW, row * srcTileH, srcTileW, srcTileH, dx, dy, TILE, TILE);
        } else {
          compositeCtx.fillStyle = '#6f7c4f';
          compositeCtx.fillRect(dx, dy, TILE, TILE);
        }
      } else {
        const px = getOrBuildTilePixels(slot, slots[slot]);
        const imgData = compositeCtx.createImageData(TILE, TILE);
        imgData.data.set(px);
        compositeCtx.putImageData(imgData, dx, dy);
      }
    }
    compositeSig = signature;
    compositeHasDefaultImg = hasDefImg;
    compositeTex.needsUpdate = true;
  }
  return { texture: compositeTex ?? defaultAtlasTex, customSlotBits, microDetail };
}
