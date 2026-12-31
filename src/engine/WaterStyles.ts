import * as THREE from 'three';
import type { GameSettings, WaterStyleParams, WaterStylePreset } from '../core/types';

export interface WaterPresetDef {
  id: WaterStylePreset; icon: string; label: string; shortDesc: string;
  shallowCol: number; midCol: number; deepCol: number; foamCol: number; causticCol: number;
  minAlpha: number; deepAlpha: number; depthCurve: number; flowSpeed: number;
  rippleScale: number; normalStrength: number; fresnelPower: number; fresnelStrength: number;
  specPower: number; specStrength: number; shoreFoamWidth: number; shoreFoamStrength: number;
  obstacleFoamStrength: number; rapidsStrength: number; causticStrength: number; stylizedMode: number;
  waterfallCoreCol: number; waterfallFoamBoost: number; wetBankDarken: number; bedTint: number;
  params: WaterStyleParams;
}

const UPGRADED_BASE = { riverbedCobbles: true, wetShoreline: true, obstacleWakes: true, curvedWaterfalls: true, flowSpeed: 1.0, foamIntensity: 1.0, reflectionStrength: 1.0 };

export const WATER_PRESET_DEFS: WaterPresetDef[] = [
  { id: 'classic', icon: '🌊', label: 'Classic', shortDesc: 'Original Montaillou mountain-teal rivers, soft shore foam & double-plane waterfalls.',
    shallowCol: 0x359ea8, midCol: 0x227c8c, deepCol: 0x125a6e, foamCol: 0xf0fbff, causticCol: 0x9decf0, minAlpha: 0.65, deepAlpha: 0.91, depthCurve: 1.0, flowSpeed: 0.40,
    rippleScale: 0.145, normalStrength: 0.26, fresnelPower: 3.4, fresnelStrength: 0.35, specPower: 48.0, specStrength: 0.85, shoreFoamWidth: 0.30, shoreFoamStrength: 0.70,
    obstacleFoamStrength: 0.75, rapidsStrength: 0.58, causticStrength: 0.0, stylizedMode: 0.0, waterfallCoreCol: 0x3dbdd6, waterfallFoamBoost: 1.0, wetBankDarken: 0.42, bedTint: 0x9b927c,
    params: { riverbedCobbles: false, wetShoreline: false, obstacleWakes: false, curvedWaterfalls: false, flowSpeed: 1.0, foamIntensity: 1.0, reflectionStrength: 1.0, shallowsClarity: 0.35 } },
  { id: 'crystal_jade', icon: '💎', label: 'Crystal Jade', shortDesc: 'Translucent Pyrenean jade-emerald shallows, visible riverbed cobbles, wet shoreline collar & sunlit caustics.',
    shallowCol: 0x5cc4ae, midCol: 0x268878, deepCol: 0x135354, foamCol: 0xf4fbfc, causticCol: 0xbefae9, minAlpha: 0.24, deepAlpha: 0.87, depthCurve: 1.05, flowSpeed: 0.44,
    rippleScale: 0.17, normalStrength: 0.34, fresnelPower: 3.4, fresnelStrength: 0.48, specPower: 72.0, specStrength: 1.25, shoreFoamWidth: 0.30, shoreFoamStrength: 0.68,
    obstacleFoamStrength: 0.82, rapidsStrength: 0.56, causticStrength: 0.62, stylizedMode: 0.0, waterfallCoreCol: 0x4cb5a4, waterfallFoamBoost: 1.02, wetBankDarken: 0.44, bedTint: 0x9b927c,
    params: { ...UPGRADED_BASE, shallowsClarity: 0.76 } },
  { id: 'glacial_turquoise', icon: '❄️', label: 'Glacial Turquoise', shortDesc: 'Sunlit alpine snowmelt aquamarine-to-sapphire currents with brisk flow and frothy whitewater rapids.',
    shallowCol: 0x74e4ec, midCol: 0x23a6c8, deepCol: 0x115880, foamCol: 0xffffff, causticCol: 0xd8fcff, minAlpha: 0.32, deepAlpha: 0.90, depthCurve: 0.92, flowSpeed: 0.64,
    rippleScale: 0.21, normalStrength: 0.44, fresnelPower: 3.0, fresnelStrength: 0.54, specPower: 52.0, specStrength: 1.55, shoreFoamWidth: 0.38, shoreFoamStrength: 0.86,
    obstacleFoamStrength: 0.96, rapidsStrength: 0.88, causticStrength: 0.72, stylizedMode: 0.0, waterfallCoreCol: 0x5ad4e6, waterfallFoamBoost: 1.24, wetBankDarken: 0.38, bedTint: 0xa4b0b4,
    params: { ...UPGRADED_BASE, shallowsClarity: 0.68 } },
  { id: 'painterly_storybook', icon: '🎨', label: 'Painterly Storybook', shortDesc: 'Stylized viridian-ultramarine water with concentric double cel-foam shore ribbons and silky reflections.',
    shallowCol: 0x4cc2c4, midCol: 0x2682ad, deepCol: 0x164470, foamCol: 0xf7feff, causticCol: 0xa8f4f6, minAlpha: 0.44, deepAlpha: 0.92, depthCurve: 0.84, flowSpeed: 0.36,
    rippleScale: 0.13, normalStrength: 0.24, fresnelPower: 2.7, fresnelStrength: 0.60, specPower: 30.0, specStrength: 1.0, shoreFoamWidth: 0.42, shoreFoamStrength: 0.90,
    obstacleFoamStrength: 0.84, rapidsStrength: 0.50, causticStrength: 0.52, stylizedMode: 1.0, waterfallCoreCol: 0x48b0d4, waterfallFoamBoost: 1.08, wetBankDarken: 0.32, bedTint: 0xa4997d,
    params: { ...UPGRADED_BASE, shallowsClarity: 0.56 } },
  { id: 'dark_age_slate', icon: '🪨', label: 'Dark-Age Slate', shortDesc: 'Moody olive-slate Pyrenean rivers with high Fresnel sky/lantern mirror reflections and dark wet banks (default).',
    shallowCol: 0x567a6c, midCol: 0x254d4c, deepCol: 0x10292f, foamCol: 0xdce7e5, causticCol: 0x90b6aa, minAlpha: 0.32, deepAlpha: 0.93, depthCurve: 1.22, flowSpeed: 0.38,
    rippleScale: 0.22, normalStrength: 0.40, fresnelPower: 2.4, fresnelStrength: 0.78, specPower: 92.0, specStrength: 1.4, shoreFoamWidth: 0.26, shoreFoamStrength: 0.52,
    obstacleFoamStrength: 0.70, rapidsStrength: 0.44, causticStrength: 0.30, stylizedMode: 0.0, waterfallCoreCol: 0x3b6c6a, waterfallFoamBoost: 0.88, wetBankDarken: 0.58, bedTint: 0x6b6860,
    params: { ...UPGRADED_BASE, shallowsClarity: 0.68 } },
];

export const WATER_PRESET_MAP: Record<WaterStylePreset, WaterPresetDef> = Object.fromEntries(
  WATER_PRESET_DEFS.map((d) => [d.id, d]),
) as Record<WaterStylePreset, WaterPresetDef>;
export const VALID_WATER_PRESETS = new Set<string>(WATER_PRESET_DEFS.map((d) => d.id));
export const cloneWaterPresetParams = (preset: WaterStylePreset): WaterStyleParams => ({ ...(WATER_PRESET_MAP[preset] ?? WATER_PRESET_MAP.dark_age_slate).params });

export function clampWaterParams(p: Partial<WaterStyleParams> | undefined, base: WaterStyleParams): WaterStyleParams {
  const num = (v: unknown, fb: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb;
  const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  return {
    riverbedCobbles: bool(p?.riverbedCobbles, base.riverbedCobbles), wetShoreline: bool(p?.wetShoreline, base.wetShoreline),
    obstacleWakes: bool(p?.obstacleWakes, base.obstacleWakes), curvedWaterfalls: bool(p?.curvedWaterfalls, base.curvedWaterfalls),
    flowSpeed: num(p?.flowSpeed, base.flowSpeed, 0.4, 2.0), foamIntensity: num(p?.foamIntensity, base.foamIntensity, 0.0, 2.0),
    reflectionStrength: num(p?.reflectionStrength, base.reflectionStrength, 0.0, 2.0), shallowsClarity: num(p?.shallowsClarity, base.shallowsClarity, 0.05, 0.92),
  };
}

const init = WATER_PRESET_MAP.dark_age_slate;
export const sharedWaterUniforms = {
  uShallowCol: { value: new THREE.Color(init.shallowCol) }, uMidCol: { value: new THREE.Color(init.midCol) },
  uDeepCol: { value: new THREE.Color(init.deepCol) }, uFoamCol: { value: new THREE.Color(init.foamCol) },
  uCausticCol: { value: new THREE.Color(init.causticCol) }, uWaterfallCoreCol: { value: new THREE.Color(init.waterfallCoreCol) },
  uSkyHorizonCol: { value: new THREE.Color(0xc5dff5) }, uSkyZenithCol: { value: new THREE.Color(0x4b89c8) },
  uSunSpecCol: { value: new THREE.Color(0xfff1cc) }, uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
  uWaterParamsA: { value: new THREE.Vector4(init.minAlpha, init.deepAlpha, init.depthCurve, init.flowSpeed) },
  uWaterParamsB: { value: new THREE.Vector4(init.rippleScale, init.normalStrength, init.fresnelPower, init.fresnelStrength) },
  uWaterParamsC: { value: new THREE.Vector4(init.specPower, init.specStrength, init.shoreFoamWidth, init.shoreFoamStrength) },
  uWaterParamsD: { value: new THREE.Vector4(init.obstacleFoamStrength, init.rapidsStrength, init.causticStrength, init.stylizedMode) },
  // (waterfallFoamBoost, wetBankDarken, riverbedCobblesMask, classicModeFlag)
  uWaterParamsE: { value: new THREE.Vector4(init.waterfallFoamBoost, init.wetBankDarken, 1, 0) },
  // (flowScale, foamScale, reflectionScale, classicAlphaMul)
  uClassicScales: { value: new THREE.Vector4(1, 1, 1, 1) },
  uBedTintCol: { value: new THREE.Color(init.bedTint) },
};

export function syncWaterStyle(settings: Pick<GameSettings, 'waterPreset' | 'waterParams'>): WaterPresetDef {
  const s = WATER_PRESET_MAP[settings.waterPreset] ?? WATER_PRESET_MAP.dark_age_slate;
  const p = clampWaterParams(settings.waterParams, s.params);
  const isClassic = s.id === 'classic';
  const effMinAlpha = Math.min(s.deepAlpha - 0.05, Math.max(0.08, 1.0 - p.shallowsClarity));
  sharedWaterUniforms.uShallowCol.value.setHex(s.shallowCol);
  sharedWaterUniforms.uMidCol.value.setHex(s.midCol);
  sharedWaterUniforms.uDeepCol.value.setHex(s.deepCol);
  sharedWaterUniforms.uFoamCol.value.setHex(s.foamCol);
  sharedWaterUniforms.uCausticCol.value.setHex(s.causticCol);
  sharedWaterUniforms.uWaterfallCoreCol.value.setHex(s.waterfallCoreCol);
  sharedWaterUniforms.uWaterParamsA.value.set(effMinAlpha, s.deepAlpha, s.depthCurve, s.flowSpeed * p.flowSpeed);
  sharedWaterUniforms.uWaterParamsB.value.set(s.rippleScale, s.normalStrength, s.fresnelPower, s.fresnelStrength * p.reflectionStrength);
  sharedWaterUniforms.uWaterParamsC.value.set(s.specPower, s.specStrength * p.reflectionStrength, s.shoreFoamWidth, s.shoreFoamStrength * p.foamIntensity);
  sharedWaterUniforms.uWaterParamsD.value.set(p.obstacleWakes ? s.obstacleFoamStrength * p.foamIntensity : 0, s.rapidsStrength * p.foamIntensity, s.causticStrength, s.stylizedMode);
  sharedWaterUniforms.uWaterParamsE.value.set(s.waterfallFoamBoost * p.foamIntensity, p.wetShoreline ? s.wetBankDarken : 0, p.riverbedCobbles ? 1 : 0, isClassic ? 1 : 0);
  sharedWaterUniforms.uClassicScales.value.set(p.flowSpeed, p.foamIntensity, p.reflectionStrength, Math.max(0.35, Math.min(1.12, 1.0 - (p.shallowsClarity - 0.35) * 0.65)));
  sharedWaterUniforms.uBedTintCol.value.setHex(s.bedTint);
  return s;
}

const _cNightHor = new THREE.Color(0x18253d), _cDayHor = new THREE.Color(0xcce4f8), _cGoldHor = new THREE.Color(0xffb470);
const _cNightZen = new THREE.Color(0x0c162b), _cDayZen = new THREE.Color(0x4a89c9), _cGoldZen = new THREE.Color(0x4c5884);
const _cNightSpec = new THREE.Color(0x93c5fd), _cDaySpec = new THREE.Color(0xfff4d4), _cGoldSpec = new THREE.Color(0xffb357);

export function syncWaterAtmosphere(hours: number, isSubterranean = false): void {
  if (isSubterranean) {
    sharedWaterUniforms.uSkyHorizonCol.value.setHex(0x163442); sharedWaterUniforms.uSkyZenithCol.value.setHex(0x071520);
    sharedWaterUniforms.uSunSpecCol.value.setHex(0x7dd3fc); sharedWaterUniforms.uSunDir.value.set(0.2, 0.95, 0.25).normalize();
    return;
  }
  const h = ((hours % 24) + 24) % 24, dayK = Math.max(0, Math.min(1, Math.sin(((h - 6.0) / 12.0) * Math.PI) * 1.35));
  const gClamp = Math.min(1, Math.max(0, 1 - Math.abs(h - 18.1) / 2.2) + Math.max(0, 1 - Math.abs(h - 6.6) / 2.0));
  sharedWaterUniforms.uSkyHorizonCol.value.copy(_cNightHor).lerp(_cDayHor, dayK).lerp(_cGoldHor, gClamp * 0.78);
  sharedWaterUniforms.uSkyZenithCol.value.copy(_cNightZen).lerp(_cDayZen, dayK).lerp(_cGoldZen, gClamp * 0.55);
  sharedWaterUniforms.uSunSpecCol.value.copy(_cNightSpec).lerp(_cDaySpec, dayK).lerp(_cGoldSpec, gClamp * 0.85);
  const azim = ((h - 6.0) / 12.0) * Math.PI, elev = Math.max(0.24, Math.sin(Math.max(0.12, Math.min(Math.PI - 0.12, azim))) * 0.86);
  sharedWaterUniforms.uSunDir.value.set(Math.cos(azim) * 0.65, elev, 0.52).normalize();
}

export function buildCurvedWaterfallGeometry(width: number, heightDrop: number, runForward = Math.max(1.8, heightDrop * 0.56)): THREE.BufferGeometry {
  const segU = 26, segV = 18, positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV, yBase = (1.0 - Math.pow(v, 1.75)) * heightDrop - heightDrop * 0.5, zBase = Math.sin(v * Math.PI * 0.5) * runForward, wSc = 0.90 + 0.22 * v;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU, uc = u - 0.5, sV = Math.sin(v * Math.PI);
      const bow = (1.0 - 4.0 * uc * uc) * 0.36 * sV + (Math.sin(u * Math.PI * 5.0) * 0.11 + Math.sin(u * Math.PI * 11.0 + 0.8) * 0.05) * sV;
      positions.push(uc * width * wSc, yBase - Math.pow(Math.abs(uc) * 2.0, 2.2) * 0.18 * (1.0 - v), zBase + bow);
      uvs.push(u, v); normals.push(0, 0.5, 0.86);
    }
  }
  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) for (let iu = 0; iu < segU; iu++) {
    const a = iv * stride + iu, b = a + 1, c = (iv + 1) * stride + iu, d = c + 1;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices); geo.computeVertexNormals();
  return geo;
}
