import type { CustomLightingSettings, LightingPreset, ToneMappingMode } from '../core/types';

export interface LightingPresetDef {
  id: LightingPreset; icon: string; label: string; shortDesc: string; toneMapping: ToneMappingMode;
  skyTop: number; skyMid: number; skyBot: number; mountainLow: number; mountainPeak: number;
  fogColor: number; baseFogDensity: number; hemiSky: number; hemiGroundDark: number; hemiGroundLight: number;
  fillColor: number; fillPos: [number, number, number]; rimColor: number; rimPos: [number, number, number];
  sunAzimuthDeg: number; bloomStrength: number; gtaoIntensity: number;
  hideHorizon?: boolean; suggestGrid?: boolean; sliders: CustomLightingSettings;
}

export const LIGHTING_PRESET_ORDER: LightingPreset[] = [
  'tabletop', 'alpine', 'golden', 'soft', 'twilight', 'clean_tabletop', 'classic', 'crypt',
];

const mkSliders = (
  toneMapping: ToneMappingMode, exposure: number, sunIntensity: number, ambientIntensity: number,
  fillIntensity: number, rimIntensity: number, sunWarmth: number, sunElevation: number,
  heroBrightness: number, emissiveGlow: number, fogAmount: number
): CustomLightingSettings => ({
  toneMapping, exposure, sunIntensity, ambientIntensity, fillIntensity, rimIntensity,
  sunWarmth, sunElevation, heroBrightness, emissiveGlow, fogAmount,
});

const TABLETOP_BASE = {
  toneMapping: 'neutral' as ToneMappingMode,
  skyTop: 0x3b72ad, skyMid: 0x98c6e8, skyBot: 0xebe8df, mountainLow: 0xc8d0d6, mountainPeak: 0x7694b0,
  fogColor: 0xd8e0e6, baseFogDensity: 0.0022, hemiSky: 0xf2f8ff, hemiGroundDark: 0x6b6558, hemiGroundLight: 0xa69d8b,
  fillColor: 0xa8d0fa, fillPos: [-65, 48, 35] as [number, number, number], rimColor: 0xfff4d6, rimPos: [-26, 38, -78] as [number, number, number],
  sunAzimuthDeg: 38, bloomStrength: 0.22, gtaoIntensity: 0.68,
};

export const LIGHTING_PRESETS: Record<LightingPreset, LightingPresetDef> = {
  tabletop: {
    ...TABLETOP_BASE, id: 'tabletop', icon: '🎲', label: 'Tabletop Studio',
    shortDesc: '3-point diorama lamp, crisp rim light & vivid painted miniatures (Default)', suggestGrid: true,
    sliders: mkSliders('neutral', 1.08, 2.22, 1.30, 0.80, 0.58, 44, 58, 1.14, 1.50, 42),
  },
  alpine: {
    id: 'alpine', icon: '🏔️', label: 'Alpine Daylight', shortDesc: 'Crisp sunlit Pyrenean morning with cool sky shadow fill & true colors',
    toneMapping: 'neutral', skyTop: 0x2f6cb0, skyMid: 0x8bc2e8, skyBot: 0xe6eff5, mountainLow: 0xc8d4de, mountainPeak: 0x6589b0,
    fogColor: 0xd4e2ec, baseFogDensity: 0.0032, hemiSky: 0xe2f1ff, hemiGroundDark: 0x45433c, hemiGroundLight: 0x848072,
    fillColor: 0xa8d0ff, fillPos: [-60, 55, -50], rimColor: 0xffffff, rimPos: [-30, 42, -75],
    sunAzimuthDeg: 49, bloomStrength: 0.2, gtaoIntensity: 0.66, suggestGrid: true,
    sliders: mkSliders('neutral', 1.08, 2.3, 1.32, 0.72, 0.0, 30, 56, 1.04, 1.48, 52),
  },
  golden: {
    id: 'golden', icon: '🌅', label: 'Luminous Golden', shortDesc: 'Rich warm afternoon sun balanced by luminous cool blue-violet shadows',
    toneMapping: 'neutral', skyTop: 0x2c5286, skyMid: 0x86a3c7, skyBot: 0xe8cda5, mountainLow: 0xc9bea9, mountainPeak: 0x6f83a0,
    fogColor: 0xd6c7b0, baseFogDensity: 0.0034, hemiSky: 0xbfd8ff, hemiGroundDark: 0x42362c, hemiGroundLight: 0x7c6854,
    fillColor: 0x7ab0f5, fillPos: [-65, 50, -30], rimColor: 0xaed0ff, rimPos: [-35, 38, -72],
    sunAzimuthDeg: 55, bloomStrength: 0.26, gtaoIntensity: 0.7, suggestGrid: true,
    sliders: mkSliders('neutral', 1.04, 2.48, 1.14, 0.78, 0.42, 82, 44, 1.08, 1.65, 56),
  },
  soft: {
    id: 'soft', icon: '☁️', label: 'Soft Daylight', shortDesc: 'High-readability even softbox lighting with minimal harsh shadows',
    toneMapping: 'neutral', skyTop: 0x4b77a6, skyMid: 0xa2c6e0, skyBot: 0xe9eef2, mountainLow: 0xd0d8df, mountainPeak: 0x7b96b0,
    fogColor: 0xdbe4ec, baseFogDensity: 0.003, hemiSky: 0xf2f7ff, hemiGroundDark: 0x5c5b56, hemiGroundLight: 0x98978f,
    fillColor: 0xc4dcfa, fillPos: [-60, 58, 22], rimColor: 0xfff8e8, rimPos: [-25, 45, -70],
    sunAzimuthDeg: 42, bloomStrength: 0.18, gtaoIntensity: 0.56, suggestGrid: true,
    sliders: mkSliders('neutral', 1.1, 1.48, 1.62, 0.78, 0.35, 24, 66, 1.06, 1.48, 48),
  },
  twilight: {
    id: 'twilight', icon: '🌌', label: 'Readable Dusk', shortDesc: 'Atmospheric indigo twilight with silver rim light & glowing lanterns',
    toneMapping: 'neutral', skyTop: 0x101a36, skyMid: 0x2e3f6b, skyBot: 0x916354, mountainLow: 0x3b3d57, mountainPeak: 0x1f2847,
    fogColor: 0x262e47, baseFogDensity: 0.0044, hemiSky: 0x85a9eb, hemiGroundDark: 0x262436, hemiGroundLight: 0x534f6e,
    fillColor: 0x6f9ef2, fillPos: [-62, 46, 32], rimColor: 0xb8d4ff, rimPos: [-20, 38, -76],
    sunAzimuthDeg: 50, bloomStrength: 0.36, gtaoIntensity: 0.74, suggestGrid: true,
    sliders: mkSliders('neutral', 1.04, 1.55, 1.08, 0.72, 0.72, 92, 43, 1.18, 2.15, 60),
  },
  clean_tabletop: {
    ...TABLETOP_BASE, id: 'clean_tabletop', icon: '🧼', label: 'Tabletop (No Grid)',
    shortDesc: 'Tabletop Studio lighting with uncluttered floor (grid off while exploring)', suggestGrid: false,
    sliders: mkSliders('neutral', 1.08, 2.22, 1.30, 0.80, 0.58, 44, 58, 1.14, 1.50, 42),
  },
  classic: {
    id: 'classic', icon: '🕯️', label: 'Classic Golden', shortDesc: 'Original high-contrast ACESFilmic golden preset with deep dramatic shadows',
    toneMapping: 'aces', skyTop: 0x3a628f, skyMid: 0x88aec9, skyBot: 0xdfd3bc, mountainLow: 0xc8c5b8, mountainPeak: 0x758ca6,
    fogColor: 0xc7c3b6, baseFogDensity: 0.0042, hemiSky: 0xdcebff, hemiGroundDark: 0x261e16, hemiGroundLight: 0x524232,
    fillColor: 0x8bb8e8, fillPos: [-70, 50, -60], rimColor: 0xffffff, rimPos: [-30, 42, -75],
    sunAzimuthDeg: 56, bloomStrength: 0.24, gtaoIntensity: 0.74, suggestGrid: true,
    sliders: mkSliders('aces', 0.98, 2.38, 0.68, 0.28, 0.0, 78, 50, 1.0, 1.48, 58),
  },
  crypt: {
    id: 'crypt', icon: '🔥', label: 'Torchlit Crypt', shortDesc: 'Dim night-like subterranean ambiance where torches, braziers & glowing fungi provide the primary light',
    toneMapping: 'neutral', skyTop: 0x04050a, skyMid: 0x06070d, skyBot: 0x090912, mountainLow: 0x0c0c15, mountainPeak: 0x07070c,
    fogColor: 0x070810, baseFogDensity: 0.0095, hemiSky: 0x4a5b82, hemiGroundDark: 0x10111a, hemiGroundLight: 0x1e2232,
    fillColor: 0x3b4d78, fillPos: [-65, 48, -50], rimColor: 0x8b7ad6, rimPos: [-25, 40, -72],
    sunAzimuthDeg: 52, bloomStrength: 0.34, gtaoIntensity: 0.78, hideHorizon: true,
    sliders: mkSliders('neutral', 1.02, 0.24, 0.34, 0.15, 0.22, 18, 52, 1.18, 2.25, 82),
  },
};

export const getLightingPresetDef = (preset: LightingPreset | string): LightingPresetDef =>
  LIGHTING_PRESETS[preset as LightingPreset] ?? LIGHTING_PRESETS.tabletop;

export const clonePresetSliders = (preset: LightingPreset | string): CustomLightingSettings =>
  ({ ...getLightingPresetDef(preset).sliders });
