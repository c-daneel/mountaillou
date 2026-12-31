import { gameStore } from '../core/gameState';
import { LANGUAGE_DEFS, localizeDom, trTrack } from '../core/i18n';
import type {
  CliffGeneratorParams, CliffRockPreset, CustomLightingSettings, GameLanguage, GraphicsQuality,
  GroundTexturePreset, HudDockSlot, LightingPreset, MountainRockMode, RockVisualStyle, ToneMappingMode, TreeStyleParams, TreeStylePreset, UIThemeId, WaterStyleParams, WaterStylePreset,
} from '../core/types';
import { getLightingPresetDef, LIGHTING_PRESET_ORDER, LIGHTING_PRESETS } from '../data/lightingPresets';
import {
  GROUND_PRESET_DEFS, GROUND_PRESET_MAP, GROUND_SURFACE_GROUPS,
  type GroundSurfaceGroup,
} from '../engine/GroundTextureStyles';
import { CLIFF_PRESET_DEFS, CLIFF_PRESET_MAP, MOUNTAIN_MODE_DEFS, ROCK_STYLE_DEFS, ROCK_STYLE_MAP } from '../engine/ProceduralCliffBuilder';
import { TREE_PRESET_DEFS, TREE_PRESET_MAP } from '../engine/TreeTextureStyles';
import { WATER_PRESET_DEFS, WATER_PRESET_MAP } from '../engine/WaterStyles';
import { audioSystem } from '../systems/AudioSystem';
type SettingsTab = 'lighting' | 'ground' | 'trees' | 'cliffs' | 'water' | 'display' | 'audio' | 'saves';

interface LightingSliderDef {
  key: Exclude<keyof CustomLightingSettings, 'toneMapping'>; label: string; hint: string;
  min: number; max: number; step: number; format: (v: number) => string;
}
const pctFmt = (v: number) => `${Math.round(v * 100)}%`, decFmt = (v: number) => v.toFixed(2), intPct = (v: number) => `${Math.round(v)}%`;

const LIGHTING_SLIDERS: LightingSliderDef[] = [
  { key: 'exposure', label: 'Brightness (Exposure)', hint: 'Overall image brightness & luminance', min: 0.65, max: 1.6, step: 0.02, format: pctFmt },
  { key: 'sunIntensity', label: 'Sun Key Strength', hint: 'Direct sunlight intensity & crispness', min: 0.5, max: 3.4, step: 0.05, format: decFmt },
  { key: 'ambientIntensity', label: 'Shadow Fill (Ambient)', hint: 'Lifts dark shadows on cloaks, roofs & forests', min: 0.3, max: 2.2, step: 0.05, format: decFmt },
  { key: 'fillIntensity', label: 'Cool Opposite Fill', hint: 'Skylight illuminating the shadow side', min: 0, max: 1.4, step: 0.05, format: decFmt },
  { key: 'rimIntensity', label: 'Rim Light (Edge Pop)', hint: '3-point studio edge light behind miniatures', min: 0, max: 1.3, step: 0.05, format: decFmt },
  { key: 'sunWarmth', label: 'Sun Warmth', hint: '0% crisp daylight → 100% golden amber', min: 0, max: 100, step: 1, format: intPct },
  { key: 'sunElevation', label: 'Sun Elevation', hint: 'Low dramatic shadows → high overhead tabletop', min: 32, max: 80, step: 1, format: (v) => `${Math.round(v)}°` },
  { key: 'heroBrightness', label: 'Miniature Pop (Heroes)', hint: 'Brightens party, NPCs & enemies off the floor', min: 0.85, max: 1.45, step: 0.02, format: pctFmt },
  { key: 'emissiveGlow', label: 'Lantern & Window Glow', hint: 'Glow strength on windows, lamps & braziers', min: 0.8, max: 2.6, step: 0.05, format: pctFmt },
  { key: 'fogAmount', label: 'Atmospheric Mist', hint: 'Distant Pyrenean horizon haze', min: 0, max: 100, step: 2, format: intPct },
];
const TONE_MODES: Array<{ id: ToneMappingMode; label: string }> = [
  { id: 'neutral', label: 'Neutral (Vivid)' }, { id: 'agx', label: 'AgX (Soft)' }, { id: 'aces', label: 'ACES (Contrast)' },
];
interface CliffSliderDef {
  key: keyof CliffGeneratorParams; label: string; hint: string;
  min: number; max: number; step: number; format: (v: number) => string;
}
const degFmt = (v: number) => `${Math.round((v * 180) / Math.PI)}°`;
const CLIFF_SLIDERS: CliffSliderDef[] = [
  { key: 'blockScale', label: 'Rock Mass Scale', hint: 'Overall size of primary cliff rock blocks', min: 0.5, max: 2.0, step: 0.05, format: pctFmt },
  { key: 'density', label: 'Packing Density', hint: 'Overlap & count of rock blocks across faces', min: 0.4, max: 1.75, step: 0.05, format: pctFmt },
  { key: 'protrusion', label: '3D Relief / Overhang', hint: 'How boldly rock crags jut out from cliff slopes', min: 0.3, max: 1.8, step: 0.05, format: pctFmt },
  { key: 'cleavageSharpness', label: 'Fracture Angularity', hint: 'Low = granite boulders → High = chiseled karst/slate', min: 0.2, max: 1.0, step: 0.02, format: pctFmt },
  { key: 'strataStepping', label: 'Strata Bedding Ledges', hint: 'Strength of continuous geological rock layers', min: 0.0, max: 1.0, step: 0.02, format: pctFmt },
  { key: 'strataTilt', label: 'Strata Dip Angle', hint: 'Tilts geological bedding planes across cliff walls', min: -0.6, max: 0.6, step: 0.02, format: degFmt },
  { key: 'fissureDepth', label: 'Vertical Fissures', hint: 'Depth of vertical joint cracks & cliff clefts', min: 0.0, max: 1.0, step: 0.02, format: pctFmt },
  { key: 'talusAmount', label: 'Cliff-Toe Talus Scree', hint: 'Fallen boulders nestled along the foot of cliffs', min: 0.0, max: 1.0, step: 0.02, format: pctFmt },
  { key: 'mossCap', label: 'Top-Shelf Moss & Snow', hint: 'Turf/moss/snow caps on upward rock ledges', min: 0.0, max: 1.0, step: 0.02, format: pctFmt },
  { key: 'slopeThreshold', label: 'Min Cliff Slope', hint: 'Slope cutoff for selecting terrain faces as rock cliffs', min: 0.52, max: 1.25, step: 0.02, format: decFmt },
];
const WATER_TOGGLES: Array<{ key: 'riverbedCobbles' | 'wetShoreline' | 'obstacleWakes' | 'curvedWaterfalls'; label: string }> = [
  { key: 'riverbedCobbles', label: 'Riverbed Cobbles' }, { key: 'wetShoreline', label: 'Wet Shoreline Collar' },
  { key: 'obstacleWakes', label: 'Bridge & Rock Wakes' }, { key: 'curvedWaterfalls', label: '3D Curved Waterfalls' },
];
const WATER_SLIDERS: Array<{ key: 'flowSpeed' | 'foamIntensity' | 'reflectionStrength' | 'shallowsClarity'; label: string; hint: string; min: number; max: number; step: number; format: (v: number) => string }> = [
  { key: 'flowSpeed', label: 'Current Flow Speed', hint: 'Speed of animated river ripples & stream currents', min: 0.4, max: 2.0, step: 0.05, format: pctFmt },
  { key: 'foamIntensity', label: 'Shore & Rapids Foam', hint: 'Strength of bank foam, rapids & waterfall froth', min: 0.0, max: 2.0, step: 0.05, format: pctFmt },
  { key: 'reflectionStrength', label: 'Sky & Sun Reflections', hint: 'Fresnel sky reflections & water specular glints', min: 0.0, max: 2.0, step: 0.05, format: pctFmt },
  { key: 'shallowsClarity', label: 'Shallows Clarity', hint: 'Transparency over riverbed cobbles near shallow banks', min: 0.05, max: 0.92, step: 0.02, format: pctFmt },
];
const TREE_SLIDERS: Array<{ key: keyof TreeStyleParams; label: string; hint: string; min: number; max: number; step: number; format: (v: number) => string }> = [
  { key: 'leafDetail', label: 'Leaf & Bough Contrast', hint: 'Crispness of leaf clusters, pine bough shingles & bark grain', min: 0.0, max: 1.8, step: 0.05, format: pctFmt },
  { key: 'macroScale', label: 'Cluster & Bough Scale', hint: 'Larger foliage clusters & pine tiers stay bold when zoomed out', min: 0.5, max: 1.8, step: 0.05, format: pctFmt },
  { key: 'paletteHarmony', label: 'Ground Palette Harmony', hint: '0% raw original colors → 100% harmonized Pyrenean/Autumn tones', min: 0.0, max: 1.5, step: 0.05, format: pctFmt },
  { key: 'canopyDepth', label: '3D Relief & Canopy AO', hint: 'Depth of leaf/facet bump relief, crown shadow & bark furrows', min: 0.0, max: 1.8, step: 0.05, format: pctFmt },
];
const THEMES: Array<{ id: UIThemeId; badge: string; title: string; desc: string; swatch: string }> = [
  { id: 'obsidian', badge: 'Variant B • Default', title: 'Obsidian & Hearth Ember', desc: 'Dark Pyrenean basalt glass panels with warm amber & ember gold highlights.', swatch: 'linear-gradient(135deg,#14131c 50%,#f59e0b 50%)' },
  { id: 'parchment', badge: 'Variant A', title: 'Illuminated Parchment & Brass', desc: 'Warm manuscript vellum panels with chestnut ink and burnished brass borders.', swatch: 'linear-gradient(135deg,#efe2c4 50%,#a15214 50%)' },
  { id: 'minimal', badge: 'Variant C', title: 'Minimalist Floating HUD', desc: 'Translucent slate-glass HUD maximizing the full-bleed 3D Pyrenean diorama.', swatch: 'linear-gradient(135deg,#11161d 50%,#38bdf8 50%)' },
];
const TOGGLE_DEFS = [
  { key: 'showGrid', id: 'toggle-grid-btn', label: 'Exploration Tile Grid' },
  { key: 'showMovementPath', id: 'toggle-move-path-btn', label: 'Show Movement Path' },
  { key: 'snowFlurries', id: 'toggle-snow-btn', label: 'Alpine Snow Flurries' },
  { key: 'streetView', id: 'toggle-street-btn', label: 'Street-View Camera' },
  { key: 'cameraFollowOnMove', id: 'toggle-cam-follow-btn', label: 'Recenter Camera on Move' },
  { key: 'highQualityShadows', id: 'toggle-shadows-btn', label: 'Dynamic Shadows' },
  { key: 'hideCooldownAbilities', id: 'toggle-hide-cd-btn', label: 'Hide Skills on Cooldown' },
  { key: 'ambientAudio', id: 'toggle-ambient-btn', label: 'Ambient Soundscapes' },
] as const;

export class SettingsView {
  private activeTab: SettingsTab = 'lighting';
  private mountedContainer: HTMLElement | null = null;
  private isDraggingSlider = false;
  private readonly handlePointerEnd = () => { this.isDraggingSlider = false; };
  public unmount(): void {
    this.mountedContainer = null; this.isDraggingSlider = false;
    window.removeEventListener('pointerup', this.handlePointerEnd);
    window.removeEventListener('pointercancel', this.handlePointerEnd);
  }
  public render(container: HTMLElement): void {
    if (this.mountedContainer === container && container.querySelector('#settings-modal-root')) { this.sync(container); return; }
    this.mount(container); this.sync(container);
  }
  private mount(container: HTMLElement): void {
    this.mountedContainer = container;
    window.addEventListener('pointerup', this.handlePointerEnd, { passive: true });
    window.addEventListener('pointercancel', this.handlePointerEnd, { passive: true });
    const tracks = audioSystem.getTracks();
    container.innerHTML = `<div class="wm-settings-wrap" id="modal-backdrop"><div class="wm-panel-inner" id="settings-modal-root">
      <div class="wm-subbar"><h2 class="font-display" style="font-size:13px;color:var(--accent)">⚙️ Settings & Chronicles</h2><div id="settings-header-sub" style="font-size:11px;color:var(--text-muted)">Live preview — middle-drag to rotate, Shift+drag to pan, scroll to zoom</div></div>
      <div class="settings-tab-bar">
        <button class="btn btn-sm" data-settings-tab="lighting">☀️ Lighting</button>
        <button class="btn btn-sm" data-settings-tab="ground">🌿 Ground</button>
        <button class="btn btn-sm" data-settings-tab="trees">🌲 Trees</button>
        <button class="btn btn-sm" data-settings-tab="cliffs">🪨 Rocks & Cliffs</button>
        <button class="btn btn-sm" data-settings-tab="water">🌊 Water</button>
        <button class="btn btn-sm" data-settings-tab="display">🎨 Display</button>
        <button class="btn btn-sm" data-settings-tab="audio">🎻 Audio</button>
        <button class="btn btn-sm" data-settings-tab="saves">💾 Saves</button>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:6px 14px;border-bottom:1px solid var(--border-muted);background:rgba(0,0,0,0.12)">
        <span style="font-size:11.5px;color:var(--text-secondary);font-weight:600">🌐 Tongue:</span>
        <div style="display:flex;gap:5px;flex-wrap:wrap">${LANGUAGE_DEFS.map((l) => `<button class="btn btn-sm" data-lang-bar="${l.id}" data-set-lang="${l.id}" data-no-i18n="1" title="${l.label}">${l.flag} ${l.short}</button>`).join('')}</div>
      </div>
      <div class="modal-body" id="settings-scroll-body">
        <div data-settings-pane="lighting" style="display:flex;flex-direction:column;gap:12px">
          <section><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap"><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><h3 class="font-display" style="font-size:14px;color:var(--accent)">☀️ Lighting Style</h3><span class="badge" id="lighting-active-badge"></span></div><button class="btn btn-sm" id="btn-lighting-reset" title="Reset sliders to selected preset">↺ Reset</button></div>
            <div class="lighting-preset-grid">${LIGHTING_PRESET_ORDER.map((id) => { const p = LIGHTING_PRESETS[id]; return `<button class="btn btn-sm lighting-preset-btn" data-set-lighting="${p.id}"><span>${p.icon} ${p.label}</span></button>`; }).join('')}</div>
            <div id="lighting-preset-desc" style="font-size:11px;color:var(--text-secondary);margin-top:6px;line-height:1.35;min-height:2.7em"></div></section>
          <section class="card" style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><span style="font-size:12px;font-weight:700;color:var(--text-primary)">Tone Mapping</span><div style="display:flex;gap:5px;flex-wrap:wrap">${TONE_MODES.map((tm) => `<button class="btn btn-sm" data-set-tonemap="${tm.id}">${tm.label}</button>`).join('')}</div></div>
            <div class="lighting-sliders-grid">${LIGHTING_SLIDERS.map((sl) => `<label class="lighting-slider-row"><div class="lighting-slider-head"><span class="lighting-slider-name">${sl.label}</span><strong class="lighting-slider-val" data-light-val="${sl.key}"></strong></div><input type="range" min="${sl.min}" max="${sl.max}" step="${sl.step}" data-light-slider="${sl.key}" class="lighting-range-input" /><span class="lighting-slider-hint">${sl.hint}</span></label>`).join('')}</div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--border-muted)"><button class="btn btn-sm" id="lighting-grid-toggle-btn"></button><span style="font-size:10.5px;color:var(--text-muted)">Tactical grid always shows during combat</span></div></section></div>
        <div data-settings-pane="ground" style="display:flex;flex-direction:column;gap:12px">
          <section><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><h3 class="font-display" style="font-size:14px;color:var(--accent)">🌿 Ground Textures (Debug)</h3><span class="badge" id="ground-active-badge"></span></div>
              <button class="btn btn-sm" id="btn-ground-reset" title="Restore default Golden Autumn Heath + Classic Cobbles ground styling">↺ Reset Default</button></div>
            <div class="lighting-preset-grid">${GROUND_PRESET_DEFS.map((p) => `<button class="btn btn-sm lighting-preset-btn" data-set-ground-preset="${p.id}"><span>${p.icon} ${p.label}</span></button>`).join('')}</div>
            <div id="ground-preset-desc" style="font-size:11px;color:var(--text-secondary);margin-top:6px;line-height:1.35;min-height:2.7em"></div></section>
          <section class="card" style="display:flex;flex-direction:column;gap:10px">
            ${GROUND_SURFACE_GROUPS.map((g) => `<div style="display:flex;flex-direction:column;gap:5px"><div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><span style="font-size:12px;font-weight:700;color:var(--text-primary)">${g.title}</span><span style="font-size:10.5px;color:var(--text-muted)">${g.hint}</span></div>
              <div style="display:flex;gap:5px;flex-wrap:wrap">${g.options.map((o) => `<button class="btn btn-sm" data-ground-surface="${g.key}" data-ground-style="${o.id}">${o.label}</button>`).join('')}</div></div>`).join('')}
            <label class="lighting-slider-row" style="padding-top:6px;border-top:1px solid var(--border-muted)"><div class="lighting-slider-head"><span class="lighting-slider-name">Surface Micro-Detail & Anti-Tiling</span><strong class="lighting-slider-val" id="val-ground-detail"></strong></div>
              <input type="range" min="0" max="1.6" step="0.05" id="slider-ground-detail" class="lighting-range-input" /><span class="lighting-slider-hint">Applies to procedural ground surfaces (Classic tiles stay unchanged)</span></label>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--border-muted)"><button class="btn btn-sm" id="ground-grid-toggle-btn"></button><span style="font-size:10.5px;color:var(--text-muted)">Changes hot-swap instantly on live terrain</span></div></section></div>
        <div data-settings-pane="trees" style="display:flex;flex-direction:column;gap:12px">
          <section><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><h3 class="font-display" style="font-size:14px;color:var(--accent)">🌲 Tree & Bark Texture Set</h3><span class="badge" id="tree-active-badge"></span></div>
              <button class="btn btn-sm" id="btn-tree-reset" title="Restore Pyrenean Pine & Oak default tree textures">↺ Reset Default</button></div>
            <div class="lighting-preset-grid">${TREE_PRESET_DEFS.map((p) => `<button class="btn btn-sm lighting-preset-btn" data-set-tree-preset="${p.id}"><span>${p.icon} ${p.label}</span></button>`).join('')}</div>
            <div id="tree-preset-desc" style="font-size:11px;color:var(--text-secondary);margin-top:6px;line-height:1.35;min-height:2.7em"></div></section>
          <section class="card" style="display:flex;flex-direction:column;gap:10px">
            <div class="lighting-sliders-grid">${TREE_SLIDERS.map((sl) => `<label class="lighting-slider-row"><div class="lighting-slider-head"><span class="lighting-slider-name">${sl.label}</span><strong class="lighting-slider-val" data-tree-val="${sl.key}"></strong></div><input type="range" min="${sl.min}" max="${sl.max}" step="${sl.step}" data-tree-slider="${sl.key}" class="lighting-range-input" /><span class="lighting-slider-hint">${sl.hint}</span></label>`).join('')}</div>
            <div style="font-size:10.5px;color:var(--text-muted);padding-top:4px;border-top:1px solid var(--border-muted)">Changes hot-swap live in 0 ms across all conifers, broadleaves & tree bark</div></section></div>
        <div data-settings-pane="cliffs" style="display:flex;flex-direction:column;gap:12px">
          <section><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><h3 class="font-display" style="font-size:14px;color:var(--accent)">🪨 Rock Shading & Blending Style</h3><span class="badge" id="cliff-active-badge"></span></div>
              <button class="btn btn-sm" id="btn-cliff-reset" title="Restore Textured Limestone rock cliffs & Regional Geology default">↺ Reset Default</button></div>
            <div class="lighting-preset-grid">${ROCK_STYLE_DEFS.map((r) => `<button class="btn btn-sm lighting-preset-btn" data-set-rock-style="${r.id}"><span>${r.icon} ${r.label}</span></button>`).join('')}</div>
            <div id="rock-style-desc" style="font-size:11px;color:var(--text-secondary);margin-top:6px;line-height:1.35;min-height:2.7em"></div></section>
          <section class="card" style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;flex-direction:column;gap:5px"><div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><span style="font-size:12px;font-weight:700;color:var(--text-primary)">🏔️ High Mountains & Foothills</span><span style="font-size:10.5px;color:var(--text-muted)">Altitude y ≥ 44m & pine slopes</span></div>
              <div style="display:flex;gap:5px;flex-wrap:wrap">${MOUNTAIN_MODE_DEFS.map((m) => `<button class="btn btn-sm" data-set-mountain-mode="${m.id}">${m.label}</button>`).join('')}</div></div>
            <div style="display:flex;flex-direction:column;gap:5px;padding-top:6px;border-top:1px solid var(--border-muted)"><div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap"><span style="font-size:12px;font-weight:700;color:var(--text-primary)">🗺️ Regional Geology & Stone Palette</span><span style="font-size:10.5px;color:var(--text-muted)">Stone color & fracture preset</span></div>
              <div class="lighting-preset-grid">${CLIFF_PRESET_DEFS.map((p) => `<button class="btn btn-sm lighting-preset-btn" data-set-cliff-preset="${p.id}"><span>${p.icon} ${p.label}</span></button>`).join('')}</div>
              <div id="cliff-preset-desc" style="font-size:11px;color:var(--text-secondary);line-height:1.35"></div></div>
            <div class="lighting-sliders-grid" style="padding-top:6px;border-top:1px solid var(--border-muted)">${CLIFF_SLIDERS.map((sl) => `<label class="lighting-slider-row"><div class="lighting-slider-head"><span class="lighting-slider-name">${sl.label}</span><strong class="lighting-slider-val" data-cliff-val="${sl.key}"></strong></div>
              <input type="range" min="${sl.min}" max="${sl.max}" step="${sl.step}" data-cliff-slider="${sl.key}" class="lighting-range-input" /><span class="lighting-slider-hint">${sl.hint}</span></label>`).join('')}</div></section></div>
        <div data-settings-pane="water" style="display:flex;flex-direction:column;gap:12px">
          <section><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><h3 class="font-display" style="font-size:14px;color:var(--accent)">🌊 Water & Rivers</h3><span class="badge" id="water-active-badge"></span></div>
              <button class="btn btn-sm" id="btn-water-reset" title="Restore Dark-Age Slate default water">↺ Reset Default</button></div>
            <div class="lighting-preset-grid">${WATER_PRESET_DEFS.map((p) => `<button class="btn btn-sm lighting-preset-btn" data-set-water-preset="${p.id}"><span>${p.icon} ${p.label}</span></button>`).join('')}</div>
            <div id="water-preset-desc" style="font-size:11px;color:var(--text-secondary);margin-top:6px;line-height:1.35;min-height:2.7em"></div></section>
          <section class="card" style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;gap:6px;flex-wrap:wrap">${WATER_TOGGLES.map((t) => `<button class="btn btn-sm" data-water-toggle="${t.key}"></button>`).join('')}</div>
            <div class="lighting-sliders-grid">${WATER_SLIDERS.map((sl) => `<label class="lighting-slider-row"><div class="lighting-slider-head"><span class="lighting-slider-name">${sl.label}</span><strong class="lighting-slider-val" data-water-val="${sl.key}"></strong></div><input type="range" min="${sl.min}" max="${sl.max}" step="${sl.step}" data-water-slider="${sl.key}" class="lighting-range-input" /><span class="lighting-slider-hint">${sl.hint}</span></label>`).join('')}</div>
            <div style="font-size:10.5px;color:var(--text-muted);padding-top:4px;border-top:1px solid var(--border-muted)">Changes hot-swap live in 0 ms across rivers, canals & waterfalls</div></section>
        </div>
        <div data-settings-pane="display" style="display:flex;flex-direction:column;gap:14px">
          <section><h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🌐 Language / Chronicle Tongue (c. 1300)</h3>
            <div class="grid-3">${LANGUAGE_DEFS.map((l) => `<button class="card" data-set-lang="${l.id}" style="text-align:left;cursor:pointer;color:var(--text-primary)">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px"><span class="badge" data-no-i18n="1">${l.era}</span><span style="font-size:18px">${l.flag}</span></div>
              <div style="font-size:13px;font-weight:700" data-no-i18n="1">${l.label}</div><div style="font-size:11px;color:var(--text-secondary);margin-top:3px;line-height:1.35" data-no-i18n="1">${l.desc}</div><div data-lang-status="${l.id}" style="font-size:11px;font-weight:700;margin-top:6px"></div></button>`).join('')}</div></section>
          <section><h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🎨 Interface Theme</h3>
            <div class="grid-3">${THEMES.map((t) => `<button class="card" data-set-theme="${t.id}" style="text-align:left;cursor:pointer;color:var(--text-primary)">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px"><span class="badge">${t.badge}</span><span style="width:18px;height:18px;border-radius:50%;background:${t.swatch};border:1px solid var(--border-strong);flex-shrink:0"></span></div>
              <div style="font-size:13px;font-weight:700">${t.title}</div><div style="font-size:11px;color:var(--text-secondary);margin-top:3px;line-height:1.35">${t.desc}</div><div data-theme-status="${t.id}" style="font-size:11px;font-weight:700;margin-top:6px"></div></button>`).join('')}</div></section>
          <section><h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🌄 World, Visuals & Combat</h3>
            <div class="card" style="display:flex;flex-direction:column;gap:10px">
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Graphics:</span>${(['performance', 'balanced', 'ultra'] as GraphicsQuality[]).map((q) => `<button class="btn btn-sm" data-set-quality="${q}">${q === 'performance' ? '⚡ Performance' : q === 'balanced' ? '⚖️ Balanced' : '✨ Ultra (GTAO + Bloom)'}</button>`).join('')}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Lighting:</span>${LIGHTING_PRESET_ORDER.slice(0, 6).map((id) => { const p = LIGHTING_PRESETS[id]; return `<button class="btn btn-sm" data-set-lighting="${p.id}">${p.icon} ${p.label}</button>`; }).join('')}<button class="btn btn-sm" id="btn-open-lighting-tab">🎛️ Custom Sliders →</button></div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Ground:</span>${GROUND_PRESET_DEFS.map((p) => `<button class="btn btn-sm" data-set-ground-preset="${p.id}">${p.icon} ${p.label}</button>`).join('')}<button class="btn btn-sm" id="btn-open-ground-tab">🌿 Mix Surfaces →</button></div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Water:</span>${WATER_PRESET_DEFS.map((p) => `<button class="btn btn-sm" data-set-water-preset="${p.id}">${p.icon} ${p.label}</button>`).join('')}<button class="btn btn-sm" id="btn-open-water-tab">🌊 Tune Water →</button></div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Rocks:</span>${ROCK_STYLE_DEFS.map((r) => `<button class="btn btn-sm" data-set-rock-style="${r.id}">${r.icon} ${r.label}</button>`).join('')}<button class="btn btn-sm" id="btn-open-cliffs-tab">🪨 Tune Rocks →</button></div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Trees:</span>${TREE_PRESET_DEFS.map((p) => `<button class="btn btn-sm" data-set-tree-preset="${p.id}">${p.icon} ${p.label}</button>`).join('')}<button class="btn btn-sm" id="btn-open-trees-tab">🌲 Tune Trees →</button></div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">${TOGGLE_DEFS.map((t) => `<button class="btn btn-sm" id="${t.id}" data-toggle-key="${t.key}"></button>`).join('')}</div></div></section>
          <section><h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🪟 Workspace Windows & HUD Layout</h3>
            <div class="card" style="display:flex;flex-direction:column;gap:9px">
              <div style="font-size:11.5px;color:var(--text-secondary)">Drag any menu titlebar to float or snap-dock it, drag any edge/corner to resize, and move HUD blocks or Notification Popups anywhere around the viewport.</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:12px;color:var(--text-secondary)">🔔 Notifications:</span>${(['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as HudDockSlot[]).map((z) => `<button class="btn btn-sm" data-notif-dock="${z}">${z.replace('-', ' ')}</button>`).join('')}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <button class="btn btn-sm btn-primary" id="btn-toggle-hud-edit">📐 Edit HUD Layout</button>
                <button class="btn btn-sm" id="btn-test-notif">🔔 Test Notification</button>
                <button class="btn btn-sm" id="btn-reset-ui-layout">↺ Reset Windows & HUD</button>
              </div></div></section></div>
        <div data-settings-pane="audio" style="display:flex;flex-direction:column;gap:14px">
          <section><div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px"><h3 class="font-display" style="font-size:14px;color:var(--accent)">🎻 Medieval Soundtrack (${tracks.length} Tracks)</h3>
              <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-sm" id="toggle-automusic-btn"></button><button class="btn btn-sm" id="toggle-mute-btn"></button></div></div>
            <div class="card" style="display:flex;flex-direction:column;gap:12px;margin-bottom:10px"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px">
                <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:6px"><span>Music Volume: <strong id="music-vol-pct" style="color:var(--accent)"></strong></span><input type="range" min="0" max="100" id="slider-music-vol" style="width:100%;accent-color:var(--accent);cursor:pointer" /></label>
                <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:6px"><span>SFX Volume: <strong id="sfx-vol-pct" style="color:var(--accent)"></strong></span><input type="range" min="0" max="100" id="slider-sfx-vol" style="width:100%;accent-color:var(--accent);cursor:pointer" /></label></div>
              <div id="active-track-banner" style="font-size:12px;color:var(--text-secondary)"></div></div>
            <div class="grid-2" id="settings-track-list">${tracks.map((tr) => `<button class="card" data-play-track="${tr.id}" style="text-align:left;cursor:pointer;color:var(--text-primary);display:flex;flex-direction:column;gap:3px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong style="font-size:12.5px" data-track-title="${tr.id}">${tr.title}</strong><span class="badge" style="text-transform:capitalize" data-track-cat="${tr.id}">${tr.category}</span></div>
              <div style="font-size:11px;color:var(--text-secondary)" data-track-where="${tr.id}">${tr.where}</div><div style="font-size:10.5px;color:var(--text-muted)" data-track-inst="${tr.id}">${tr.instruments.slice(0, 3).join(' • ')}</div></button>`).join('')}</div></section></div>
        <div data-settings-pane="saves" style="display:flex;flex-direction:column;gap:14px">
          <section><h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">💾 Chronicle Save Slots (Auto-Save Enabled)</h3>
            <div class="grid-3" id="settings-save-slots"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn btn-sm" id="btn-export-json">📤 Export Save JSON</button><button class="btn btn-sm" id="btn-import-json">📥 Import Save JSON</button><button class="btn btn-sm btn-danger" id="btn-party-select">🛡️ Return to Party Select</button></div></section></div>
      </div></div></div>`;
    this.bindEvents(container);
  }
  private bindEvents(container: HTMLElement): void {
    const switchTab = (tab: SettingsTab) => {
      this.activeTab = tab;
      const body = container.querySelector<HTMLElement>('#settings-scroll-body');
      if (body) body.scrollTop = 0;
      this.sync(container);
    };
    const onAll = (sel: string, fn: (el: HTMLElement) => void) => container.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', () => fn(el)));
    onAll('[data-settings-tab]', (b) => { switchTab(b.dataset.settingsTab as SettingsTab); });
    container.querySelector('#btn-toggle-hud-edit')?.addEventListener('click', () => { gameStore.setHudEditMode(!gameStore.state.hudEditMode); });
    container.querySelector('#btn-test-notif')?.addEventListener('click', () => { gameStore.notifyToast('🔔 Sample notification — drag or dock popups anywhere in the viewport!', 'quest'); });
    container.querySelector('#btn-reset-ui-layout')?.addEventListener('click', () => { gameStore.resetUiWorkspaceLayout(); });
    onAll('[data-notif-dock]', (el) => { gameStore.dockHudGroup('notifications', { zone: el.dataset.notifDock as HudDockSlot }); });
    container.querySelector('#btn-open-lighting-tab')?.addEventListener('click', () => { switchTab('lighting'); });
    container.querySelector('#btn-open-ground-tab')?.addEventListener('click', () => { switchTab('ground'); });
    container.querySelector('#btn-open-trees-tab')?.addEventListener('click', () => { switchTab('trees'); });
    container.querySelector('#btn-open-water-tab')?.addEventListener('click', () => { switchTab('water'); });
    container.querySelector('#btn-open-cliffs-tab')?.addEventListener('click', () => { switchTab('cliffs'); });
    onAll('[data-set-tree-preset]', (el) => { gameStore.selectTreePreset(el.dataset.setTreePreset as TreeStylePreset); });
    container.querySelector('#btn-tree-reset')?.addEventListener('click', () => { gameStore.resetTreeSettings(); });
    for (const def of TREE_SLIDERS) {
      const inp = container.querySelector<HTMLInputElement>(`[data-tree-slider="${def.key}"]`), valEl = container.querySelector<HTMLElement>(`[data-tree-val="${def.key}"]`);
      if (!inp) continue;
      inp.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
      inp.addEventListener('input', () => {
        const v = Number(inp.value); if (valEl) valEl.textContent = def.format(v);
        gameStore.updateTreeParams({ [def.key]: v }, { silentUi: true }); this.syncTreeSection(container);
      });
      inp.addEventListener('change', () => { this.isDraggingSlider = false; gameStore.emitChange(); });
    }
    onAll('[data-set-water-preset]', (el) => { gameStore.selectWaterPreset(el.dataset.setWaterPreset as WaterStylePreset); });
    container.querySelector('#btn-water-reset')?.addEventListener('click', () => { gameStore.resetWaterSettings(); });
    onAll('[data-water-toggle]', (el) => {
      const k = el.dataset.waterToggle as keyof Pick<WaterStyleParams, 'riverbedCobbles' | 'wetShoreline' | 'obstacleWakes' | 'curvedWaterfalls'>;
      gameStore.updateWaterParams({ [k]: !gameStore.state.settings.waterParams[k] });
    });
    for (const def of WATER_SLIDERS) {
      const inp = container.querySelector<HTMLInputElement>(`[data-water-slider="${def.key}"]`), valEl = container.querySelector<HTMLElement>(`[data-water-val="${def.key}"]`);
      if (!inp) continue;
      inp.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
      inp.addEventListener('input', () => {
        const v = Number(inp.value); if (valEl) valEl.textContent = def.format(v);
        gameStore.updateWaterParams({ [def.key]: v }, { silentUi: true }); this.syncWaterSection(container);
      });
      inp.addEventListener('change', () => { this.isDraggingSlider = false; gameStore.emitChange(); });
    }
    onAll('[data-set-ground-preset]', (el) => {
      gameStore.selectGroundTexturePreset(el.dataset.setGroundPreset as GroundTexturePreset);
    });
    onAll('[data-ground-surface]', (el) => {
      const key = el.dataset.groundSurface as GroundSurfaceGroup['key'];
      const val = el.dataset.groundStyle;
      if (key && val) gameStore.updateSettings({ [key]: val });
    });
    container.querySelector('#btn-ground-reset')?.addEventListener('click', () => {
      gameStore.resetGroundTexturesToDefault();
    });
    container.querySelector('#ground-grid-toggle-btn')?.addEventListener('click', () => {
      gameStore.updateSettings({ showGrid: !gameStore.state.settings.showGrid });
    });
    const detailInp = container.querySelector<HTMLInputElement>('#slider-ground-detail');
    const detailVal = container.querySelector<HTMLElement>('#val-ground-detail');
    if (detailInp) {
      detailInp.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
      detailInp.addEventListener('input', () => {
        const v = Number(detailInp.value);
        if (detailVal) detailVal.textContent = pctFmt(v);
        gameStore.updateSettings({ groundMicroDetail: v }, { silentUi: true });
        this.syncGroundSection(container);
      });
      detailInp.addEventListener('change', () => { this.isDraggingSlider = false; gameStore.emitChange(); });
    }
    onAll('[data-set-rock-style]', (el) => { gameStore.selectRockStyle(el.dataset.setRockStyle as RockVisualStyle); });
    onAll('[data-set-mountain-mode]', (el) => { gameStore.selectMountainRockMode(el.dataset.setMountainMode as MountainRockMode); });
    onAll('[data-set-cliff-preset]', (el) => { gameStore.selectCliffPreset(el.dataset.setCliffPreset as CliffRockPreset); });
    container.querySelector('#btn-cliff-reset')?.addEventListener('click', () => { gameStore.resetCliffSettings(); });
    let cliffRaf = 0;
    for (const def of CLIFF_SLIDERS) {
      const inp = container.querySelector<HTMLInputElement>(`[data-cliff-slider="${def.key}"]`);
      const valEl = container.querySelector<HTMLElement>(`[data-cliff-val="${def.key}"]`);
      if (!inp) continue;
      inp.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        if (valEl) valEl.textContent = def.format(v);
        if (cliffRaf) window.cancelAnimationFrame(cliffRaf);
        cliffRaf = window.requestAnimationFrame(() => {
          cliffRaf = 0;
          gameStore.updateCliffParams({ [def.key]: v }, { silentUi: true });
          this.syncCliffSection(container);
        });
      });
      inp.addEventListener('change', () => { this.isDraggingSlider = false; gameStore.emitChange(); });
    }
    onAll('[data-set-theme]', (el) => { gameStore.updateSettings({ theme: el.dataset.setTheme as UIThemeId }); });
    onAll('[data-set-lang]', (el) => { gameStore.setLanguage(el.dataset.setLang as GameLanguage); });
    onAll('[data-set-quality]', (el) => { const q = el.dataset.setQuality as GraphicsQuality; gameStore.updateSettings({ graphicsQuality: q, highQualityShadows: q !== 'performance' }); });
    onAll('[data-set-lighting]', (el) => { gameStore.selectLightingPreset(el.dataset.setLighting as LightingPreset); });
    onAll('[data-set-tonemap]', (el) => { gameStore.updateCustomLighting({ toneMapping: el.dataset.setTonemap as ToneMappingMode }); });
    container.querySelector('#btn-lighting-reset')?.addEventListener('click', () => { gameStore.resetLightingToPreset(); });
    container.querySelector('#lighting-grid-toggle-btn')?.addEventListener('click', () => { gameStore.updateSettings({ showGrid: !gameStore.state.settings.showGrid }); });
    for (const def of LIGHTING_SLIDERS) {
      const inp = container.querySelector<HTMLInputElement>(`[data-light-slider="${def.key}"]`), valEl = container.querySelector<HTMLElement>(`[data-light-val="${def.key}"]`);
      if (!inp) continue;
      inp.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
      inp.addEventListener('input', () => { const v = Number(inp.value); if (valEl) valEl.textContent = def.format(v); gameStore.updateCustomLighting({ [def.key]: v }, { silentUi: true }); this.syncLightingHeader(container); });
      inp.addEventListener('change', () => { this.isDraggingSlider = false; gameStore.emitChange(); });
    }
    onAll('[data-toggle-key]', (el) => { const k = el.dataset.toggleKey as (typeof TOGGLE_DEFS)[number]['key']; gameStore.updateSettings({ [k]: !gameStore.state.settings[k] }); });
    container.querySelector('#toggle-automusic-btn')?.addEventListener('click', () => { gameStore.updateSettings({ autoRegionMusic: !gameStore.state.settings.autoRegionMusic }); });
    container.querySelector('#toggle-mute-btn')?.addEventListener('click', () => gameStore.toggleMusicMute());
    const bindVol = (sel: string, pctSel: string, onInput: (v: number) => void, _unused = false) => {
      const inp = container.querySelector<HTMLInputElement>(sel), pct = container.querySelector<HTMLElement>(pctSel);
      if (!inp) return;
      inp.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
      inp.addEventListener('input', () => { const v = Number(inp.value); if (pct) pct.textContent = `${v}%`; onInput(v); });
      inp.addEventListener('change', () => { this.isDraggingSlider = false; void _unused; gameStore.emitChange(); });
    };
    bindVol('#slider-music-vol', '#music-vol-pct', (v) => { gameStore.updateSettings({ musicVolume: v / 100, musicMuted: v === 0 }, { silentUi: true }); this.syncAudioButtons(container); });
    bindVol('#slider-sfx-vol', '#sfx-vol-pct', (v) => gameStore.updateSettings({ sfxVolume: v / 100 }, { silentUi: true }), true);
    onAll('[data-play-track]', (el) => {
      const curVol = gameStore.state.settings.musicVolume;
      gameStore.updateSettings({ autoRegionMusic: false, preferredTrackOverride: el.dataset.playTrack!, musicMuted: false, musicVolume: curVol <= 0.01 ? 0.5 : curVol });
    });
    container.querySelector('#btn-export-json')?.addEventListener('click', () => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([gameStore.exportSaveJson()], { type: 'application/json' }));
      a.download = `montaillou_chronicle_slot${gameStore.state.activeSaveSlot}.json`; a.click(); gameStore.notifyToast('Exported Chronicle JSON!', 'info');
    });
    container.querySelector('#btn-import-json')?.addEventListener('click', () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = () => inp.files?.[0]?.text().then((txt) => { if (gameStore.importSaveJson(txt)) { gameStore.closeModal(); gameStore.setMode('exploration'); } });
      inp.click();
    });
    container.querySelector('#btn-party-select')?.addEventListener('click', () => { gameStore.closeModal(); gameStore.setMode('party_select'); });
  }
  private syncLightingHeader(container: HTMLElement): void {
    const s = gameStore.state.settings, def = getLightingPresetDef(s.lighting);
    const badge = container.querySelector<HTMLElement>('#lighting-active-badge'), desc = container.querySelector<HTMLElement>('#lighting-preset-desc');
    if (badge) badge.textContent = s.lightingCustomized ? `✨ Custom (${def.label})` : `${def.icon} ${def.label}`;
    if (desc) desc.textContent = s.lightingCustomized ? `Custom sliders based on ${def.label}. Click ↺ Reset to restore preset defaults.` : def.shortDesc;
    const resetBtn = container.querySelector<HTMLButtonElement>('#btn-lighting-reset');
    if (resetBtn) { resetBtn.disabled = !s.lightingCustomized; resetBtn.style.opacity = s.lightingCustomized ? '1' : '0.45'; }
  }
  private syncAudioButtons(container: HTMLElement): void {
    const s = gameStore.state.settings, autoBtn = container.querySelector('#toggle-automusic-btn'), muteBtn = container.querySelector('#toggle-mute-btn');
    if (autoBtn) { autoBtn.classList.toggle('btn-primary', s.autoRegionMusic); autoBtn.textContent = s.autoRegionMusic ? '✓ Auto-Region Music' : 'Manual Track Lock'; }
    if (muteBtn) { muteBtn.classList.toggle('btn-danger', s.musicMuted); muteBtn.textContent = s.musicMuted ? '🔇 Unmute Music' : '🔊 Mute Music'; }
  }
  private syncGroundSection(container: HTMLElement): void {
    const s = gameStore.state.settings;
    const def = GROUND_PRESET_MAP[s.groundTexturePreset] ?? GROUND_PRESET_MAP.default;
    const isMixed = s.groundGrassStyle !== 'preset' || s.groundRoadStyle !== 'preset' || s.groundPavedStyle !== 'preset' || s.groundRockStyle !== 'preset';
    const isPureDefault = s.groundTexturePreset === 'autumn_ochre' && s.groundGrassStyle === 'preset' && s.groundRoadStyle === 'preset' && s.groundPavedStyle === 'default' && s.groundRockStyle === 'preset' && Math.abs(s.groundMicroDetail - 1.0) < 0.01;
    const badge = container.querySelector<HTMLElement>('#ground-active-badge'), desc = container.querySelector<HTMLElement>('#ground-preset-desc');
    if (badge) badge.textContent = isPureDefault ? '🍂 Default (Autumn + Classic Cobbles)' : isMixed ? `✨ Custom Mix (${def.label})` : `${def.icon} ${def.label}`;
    if (desc) desc.textContent = isPureDefault
      ? 'Default Montaillou ground styling: Golden Autumn Heath turf, leaf-verge trails & harvest fields with Classic town cobbles & castle flagstones.'
      : isMixed ? `Custom per-surface mix over ${def.label}. Pick any pack above or click ↺ Reset Default.` : def.shortDesc;
    const resetBtn = container.querySelector<HTMLButtonElement>('#btn-ground-reset');
    if (resetBtn) { resetBtn.disabled = isPureDefault; resetBtn.style.opacity = isPureDefault ? '0.45' : '1'; }
    container.querySelectorAll<HTMLElement>('[data-set-ground-preset]').forEach((el) => {
      el.classList.toggle('btn-primary', el.dataset.setGroundPreset === s.groundTexturePreset);
    });
    container.querySelectorAll<HTMLElement>('[data-ground-surface]').forEach((el) => {
      const key = el.dataset.groundSurface as GroundSurfaceGroup['key'];
      el.classList.toggle('btn-primary', s[key] === el.dataset.groundStyle);
    });
    const detailVal = container.querySelector<HTMLElement>('#val-ground-detail');
    if (detailVal) detailVal.textContent = pctFmt(s.groundMicroDetail);
    if (!this.isDraggingSlider) {
      const detailInp = container.querySelector<HTMLInputElement>('#slider-ground-detail');
      if (detailInp) detailInp.value = String(s.groundMicroDetail);
    }
    const gGridBtn = container.querySelector<HTMLElement>('#ground-grid-toggle-btn');
    if (gGridBtn) {
      gGridBtn.classList.toggle('btn-primary', s.showGrid);
      gGridBtn.textContent = `${s.showGrid ? '✓' : '○'} Exploration Tile Grid`;
    }
  }
  private syncCliffSection(container: HTMLElement): void {
    const s = gameStore.state.settings, rDef = ROCK_STYLE_MAP[s.rockStyle] ?? ROCK_STYLE_MAP.textured_limestone, def = CLIFF_PRESET_MAP[s.cliffPreset] ?? CLIFF_PRESET_MAP.auto_regional;
    const badge = container.querySelector<HTMLElement>('#cliff-active-badge'), rDesc = container.querySelector<HTMLElement>('#rock-style-desc'), desc = container.querySelector<HTMLElement>('#cliff-preset-desc');
    const isDefault = s.rockStyle === 'textured_limestone' && s.mountainRockMode === 'style' && s.cliffPreset === 'auto_regional' && !s.cliffCustomized;
    if (badge) badge.textContent = isDefault ? `${rDef.icon} ${rDef.label} (Default)` : `${rDef.icon} ${rDef.label}${s.cliffPreset !== 'auto_regional' ? ` • ${def.label}` : ''}${s.cliffCustomized ? ' (Custom)' : ''}`;
    if (rDesc) rDesc.textContent = rDef.shortDesc;
    if (desc) desc.textContent = s.cliffCustomized ? `Custom Houdini-style cliff parameters based on ${def.label}. Click ↺ Reset Default to restore.` : def.shortDesc;
    const resetBtn = container.querySelector<HTMLButtonElement>('#btn-cliff-reset');
    if (resetBtn) { resetBtn.disabled = isDefault; resetBtn.style.opacity = isDefault ? '0.45' : '1'; }
    container.querySelectorAll<HTMLElement>('[data-set-rock-style]').forEach((el) => { el.classList.toggle('btn-primary', el.dataset.setRockStyle === s.rockStyle); });
    container.querySelectorAll<HTMLElement>('[data-set-mountain-mode]').forEach((el) => { el.classList.toggle('btn-primary', el.dataset.setMountainMode === s.mountainRockMode); });
    container.querySelectorAll<HTMLElement>('[data-set-cliff-preset]').forEach((el) => { el.classList.toggle('btn-primary', el.dataset.setCliffPreset === s.cliffPreset); });
    for (const sl of CLIFF_SLIDERS) {
      const val = s.cliffParams[sl.key], valEl = container.querySelector<HTMLElement>(`[data-cliff-val="${sl.key}"]`);
      if (valEl) valEl.textContent = sl.format(val);
      if (!this.isDraggingSlider) { const inp = container.querySelector<HTMLInputElement>(`[data-cliff-slider="${sl.key}"]`); if (inp) inp.value = String(val); }
    }
  }
  private syncWaterSection(container: HTMLElement): void {
    const s = gameStore.state.settings, def = WATER_PRESET_MAP[s.waterPreset] ?? WATER_PRESET_MAP.dark_age_slate;
    const badge = container.querySelector<HTMLElement>('#water-active-badge'), desc = container.querySelector<HTMLElement>('#water-preset-desc');
    const isDefault = s.waterPreset === 'dark_age_slate' && !s.waterCustomized, resetBtn = container.querySelector<HTMLButtonElement>('#btn-water-reset');
    if (badge) badge.textContent = s.waterCustomized ? `✨ Custom (${def.label})` : isDefault ? `${def.icon} ${def.label} (Default)` : `${def.icon} ${def.label}`;
    if (desc) desc.textContent = s.waterCustomized ? `Custom water parameters based on ${def.label}. Click ↺ Reset Default to restore Dark-Age Slate.` : def.shortDesc;
    if (resetBtn) { resetBtn.disabled = isDefault; resetBtn.style.opacity = isDefault ? '0.45' : '1'; }
    container.querySelectorAll<HTMLElement>('[data-set-water-preset]').forEach((el) => el.classList.toggle('btn-primary', el.dataset.setWaterPreset === s.waterPreset));
    for (const t of WATER_TOGGLES) {
      const el = container.querySelector<HTMLElement>(`[data-water-toggle="${t.key}"]`);
      if (el) { const on = Boolean(s.waterParams[t.key]); el.classList.toggle('btn-primary', on); el.textContent = `${on ? '✓' : '○'} ${t.label}`; }
    }
    for (const sl of WATER_SLIDERS) {
      const val = s.waterParams[sl.key], valEl = container.querySelector<HTMLElement>(`[data-water-val="${sl.key}"]`);
      if (valEl) valEl.textContent = sl.format(val);
      if (!this.isDraggingSlider) { const inp = container.querySelector<HTMLInputElement>(`[data-water-slider="${sl.key}"]`); if (inp) inp.value = String(val); }
    }
  }
  private syncTreeSection(container: HTMLElement): void {
    const s = gameStore.state.settings, def = TREE_PRESET_MAP[s.treePreset] ?? TREE_PRESET_MAP.pyrenean_pine_oak;
    const badge = container.querySelector<HTMLElement>('#tree-active-badge'), desc = container.querySelector<HTMLElement>('#tree-preset-desc');
    const isDefault = s.treePreset === 'pyrenean_pine_oak' && !s.treeCustomized, resetBtn = container.querySelector<HTMLButtonElement>('#btn-tree-reset');
    if (badge) badge.textContent = s.treeCustomized ? `✨ Custom (${def.label})` : isDefault ? `${def.icon} ${def.label} (Default)` : `${def.icon} ${def.label}`;
    if (desc) desc.textContent = s.treeCustomized ? `Custom tree texture parameters based on ${def.label}. Click ↺ Reset Default to restore Pyrenean Pine & Oak.` : def.shortDesc;
    if (resetBtn) { resetBtn.disabled = isDefault; resetBtn.style.opacity = isDefault ? '0.45' : '1'; }
    container.querySelectorAll<HTMLElement>('[data-set-tree-preset]').forEach((el) => el.classList.toggle('btn-primary', el.dataset.setTreePreset === s.treePreset));
    for (const sl of TREE_SLIDERS) {
      const val = s.treeParams[sl.key], valEl = container.querySelector<HTMLElement>(`[data-tree-val="${sl.key}"]`);
      if (valEl) valEl.textContent = sl.format(val);
      if (!this.isDraggingSlider) { const inp = container.querySelector<HTMLInputElement>(`[data-tree-slider="${sl.key}"]`); if (inp) inp.value = String(val); }
    }
  }
  private sync(container: HTMLElement): void {
    const s = gameStore.state.settings, custom = s.lightingCustom;
    const isLive = this.activeTab === 'lighting' || this.activeTab === 'ground' || this.activeTab === 'trees' || this.activeTab === 'cliffs' || this.activeTab === 'water';
    container.querySelector<HTMLElement>('#modal-backdrop')?.classList.toggle('lighting-live-mode', isLive);
    const sub = container.querySelector<HTMLElement>('#settings-header-sub');
    if (sub) sub.textContent = isLive ? 'Live preview — middle-drag to rotate, Shift+drag to pan, scroll to zoom' : 'Changes apply immediately and save automatically';
    container.querySelectorAll<HTMLElement>('[data-settings-tab]').forEach((b) => b.classList.toggle('btn-primary', b.dataset.settingsTab === this.activeTab));
    container.querySelectorAll<HTMLElement>('[data-settings-pane]').forEach((p) => { p.style.display = p.dataset.settingsPane === this.activeTab ? 'flex' : 'none'; });
    this.syncLightingHeader(container);
    this.syncGroundSection(container);
    this.syncTreeSection(container);
    this.syncCliffSection(container);
    this.syncWaterSection(container);
    container.querySelectorAll<HTMLElement>('[data-set-lighting]').forEach((el) => el.classList.toggle('btn-primary', el.dataset.setLighting === s.lighting));
    container.querySelectorAll<HTMLElement>('[data-set-tonemap]').forEach((el) => el.classList.toggle('btn-primary', el.dataset.setTonemap === custom.toneMapping));
    for (const def of LIGHTING_SLIDERS) {
      const val = custom[def.key], valEl = container.querySelector<HTMLElement>(`[data-light-val="${def.key}"]`);
      if (valEl) valEl.textContent = def.format(val);
      if (!this.isDraggingSlider) { const inp = container.querySelector<HTMLInputElement>(`[data-light-slider="${def.key}"]`); if (inp) inp.value = String(val); }
    }
    const gridBtn = container.querySelector<HTMLElement>('#lighting-grid-toggle-btn');
    if (gridBtn) { gridBtn.classList.toggle('btn-primary', s.showGrid); gridBtn.textContent = `${s.showGrid ? '✓' : '○'} Exploration Tile Grid`; }
    container.querySelectorAll<HTMLElement>('[data-set-theme]').forEach((el) => {
      const active = el.dataset.setTheme === s.theme; el.classList.toggle('highlight', active);
      const st = el.querySelector<HTMLElement>(`[data-theme-status="${el.dataset.setTheme}"]`);
      if (st) { st.style.color = active ? 'var(--accent)' : 'var(--text-muted)'; st.textContent = active ? '✓ Active Theme' : 'Click to Apply'; }
    });
    container.querySelectorAll<HTMLElement>('[data-set-lang]').forEach((el) => {
      const active = el.dataset.setLang === s.language;
      if (el.classList.contains('card')) {
        el.classList.toggle('highlight', active);
        const st = el.querySelector<HTMLElement>(`[data-lang-status="${el.dataset.setLang}"]`);
        if (st) { st.style.color = active ? 'var(--accent)' : 'var(--text-muted)'; st.textContent = active ? '✓ Active Tongue' : 'Click to Apply'; }
      } else el.classList.toggle('btn-primary', active);
    });
    container.querySelectorAll<HTMLElement>('[data-set-quality]').forEach((el) => el.classList.toggle('btn-primary', el.dataset.setQuality === s.graphicsQuality));
    for (const t of TOGGLE_DEFS) {
      const el = container.querySelector(`#${t.id}`);
      if (el) { const on = Boolean(s[t.key]); el.classList.toggle('btn-primary', on); el.textContent = `${on ? '✓' : '○'} ${t.label}`; }
    }
    const editHudBtn = container.querySelector<HTMLElement>('#btn-toggle-hud-edit');
    if (editHudBtn) { editHudBtn.classList.toggle('btn-primary', !gameStore.state.hudEditMode); editHudBtn.textContent = gameStore.state.hudEditMode ? '✓ Finish Editing HUD' : '📐 Edit HUD Layout'; }
    const notifZone = s.uiLayout.hud.notifications?.zone ?? 'bottom-center';
    container.querySelectorAll<HTMLElement>('[data-notif-dock]').forEach((el) => el.classList.toggle('btn-primary', el.dataset.notifDock === notifZone));
    this.syncAudioButtons(container);
    const mVal = Math.round(s.musicVolume * 100), sVal = Math.round(s.sfxVolume * 100);
    const mPct = container.querySelector<HTMLElement>('#music-vol-pct'), sPct = container.querySelector<HTMLElement>('#sfx-vol-pct');
    if (mPct) mPct.textContent = `${mVal}%`; if (sPct) sPct.textContent = `${sVal}%`;
    if (!this.isDraggingSlider) {
      const ms = container.querySelector<HTMLInputElement>('#slider-music-vol'), ss = container.querySelector<HTMLInputElement>('#slider-sfx-vol');
      if (ms) ms.value = String(mVal); if (ss) ss.value = String(sVal);
    }
    const activeTrackRaw = audioSystem.getCurrentTrack(), activeTrack = activeTrackRaw ? trTrack(activeTrackRaw) : null, banner = container.querySelector<HTMLElement>('#active-track-banner');
    if (banner) banner.innerHTML = activeTrack ? `Now Active: <strong style="color:var(--accent)" data-no-i18n="1">${activeTrack.title}</strong> (<span data-no-i18n="1">${activeTrack.mode}</span>) — <span data-no-i18n="1">${activeTrack.where}</span>` : 'Select any track below to audition, or enable Auto-Region Music.';
    for (const rawTr of audioSystem.getTracks()) {
      const tr = trTrack(rawTr), playing = activeTrack?.id === tr.id;
      container.querySelector<HTMLElement>(`[data-play-track="${tr.id}"]`)?.classList.toggle('highlight', playing);
      const tEl = container.querySelector<HTMLElement>(`[data-track-title="${tr.id}"]`); if (tEl) { tEl.dataset.noI18n = '1'; tEl.textContent = `${playing ? '▶ ' : ''}${tr.title}`; }
      const cEl = container.querySelector<HTMLElement>(`[data-track-cat="${tr.id}"]`); if (cEl) { cEl.dataset.noI18n = '1'; cEl.textContent = tr.category; }
      const wEl = container.querySelector<HTMLElement>(`[data-track-where="${tr.id}"]`); if (wEl) { wEl.dataset.noI18n = '1'; wEl.textContent = tr.where; }
      const iEl = container.querySelector<HTMLElement>(`[data-track-inst="${tr.id}"]`); if (iEl) { iEl.dataset.noI18n = '1'; iEl.textContent = tr.instruments.slice(0, 3).join(' • '); }
    }
    const slotsWrap = container.querySelector<HTMLElement>('#settings-save-slots');
    if (slotsWrap) {
      slotsWrap.innerHTML = gameStore.listSaveSlots().map((sl) => `<div class="card ${gameStore.state.activeSaveSlot === sl.slot ? 'highlight' : ''}" style="display:flex;flex-direction:column;gap:5px">
        <div style="display:flex;justify-content:space-between;align-items:center"><strong style="font-size:13px">Slot ${sl.slot}${sl.slot === 1 ? ' (Auto)' : ' (Manual)'}</strong><span class="badge">${sl.exists ? sl.savedAt : 'Empty'}</span></div>
        ${sl.exists ? `<div style="font-size:11px;color:var(--text-secondary)">${sl.partyNames} (Lv${sl.avgLevel})<br/>${sl.regionName} • Hearths ${sl.hearths}/7 • ${sl.gold}g</div>` : '<div style="font-size:11px;color:var(--text-muted)">No chronicle recorded yet.</div>'}
        <div style="display:flex;gap:5px;margin-top:auto;padding-top:4px;flex-wrap:wrap"><button class="btn btn-sm btn-primary" data-save-slot="${sl.slot}">💾 Save</button><button class="btn btn-sm" data-load-slot="${sl.slot}" ${sl.exists ? '' : 'disabled'}>📖 Load</button>${sl.exists ? `<button class="btn btn-sm btn-danger" data-del-slot="${sl.slot}">🗑️</button>` : ''}</div>
      </div>`).join('');
      slotsWrap.querySelectorAll<HTMLElement>('[data-save-slot]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('hearth'); gameStore.save(Number(el.dataset.saveSlot)); this.sync(container); }));
      slotsWrap.querySelectorAll<HTMLElement>('[data-load-slot]').forEach((el) => el.addEventListener('click', () => { if (gameStore.load(Number(el.dataset.loadSlot))) { gameStore.closeModal(); gameStore.setMode('exploration'); } }));
      slotsWrap.querySelectorAll<HTMLElement>('[data-del-slot]').forEach((el) => el.addEventListener('click', () => { gameStore.deleteSaveSlot(Number(el.dataset.delSlot)); this.sync(container); }));
    }
    localizeDom(container);
  }
}
