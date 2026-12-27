import { gameStore } from '../core/gameState';
import type {
  CustomLightingSettings,
  GraphicsQuality,
  LightingPreset,
  ToneMappingMode,
  UIThemeId,
} from '../core/types';
import { getLightingPresetDef, LIGHTING_PRESET_ORDER, LIGHTING_PRESETS } from '../data/lightingPresets';
import { audioSystem } from '../systems/AudioSystem';

type SettingsTab = 'lighting' | 'display' | 'audio' | 'saves';

interface LightingSliderDef {
  key: Exclude<keyof CustomLightingSettings, 'toneMapping'>;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const LIGHTING_SLIDERS: LightingSliderDef[] = [
  {
    key: 'exposure',
    label: 'Brightness (Exposure)',
    hint: 'Overall image brightness & luminance',
    min: 0.65,
    max: 1.6,
    step: 0.02,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'sunIntensity',
    label: 'Sun Key Strength',
    hint: 'Direct sunlight intensity & crispness',
    min: 0.5,
    max: 3.4,
    step: 0.05,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'ambientIntensity',
    label: 'Shadow Fill (Ambient)',
    hint: 'Lifts dark shadows on cloaks, roofs & forests',
    min: 0.3,
    max: 2.2,
    step: 0.05,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'fillIntensity',
    label: 'Cool Opposite Fill',
    hint: 'Skylight illuminating the shadow side',
    min: 0,
    max: 1.4,
    step: 0.05,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'rimIntensity',
    label: 'Rim Light (Edge Pop)',
    hint: '3-point studio edge light behind miniatures',
    min: 0,
    max: 1.3,
    step: 0.05,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'sunWarmth',
    label: 'Sun Warmth',
    hint: '0% crisp daylight → 100% golden amber',
    min: 0,
    max: 100,
    step: 1,
    format: (v) => `${Math.round(v)}%`,
  },
  {
    key: 'sunElevation',
    label: 'Sun Elevation',
    hint: 'Low dramatic shadows → high overhead tabletop',
    min: 32,
    max: 80,
    step: 1,
    format: (v) => `${Math.round(v)}°`,
  },
  {
    key: 'heroBrightness',
    label: 'Miniature Pop (Heroes)',
    hint: 'Brightens party, NPCs & enemies off the floor',
    min: 0.85,
    max: 1.45,
    step: 0.02,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'emissiveGlow',
    label: 'Lantern & Window Glow',
    hint: 'Glow strength on windows, lamps & braziers',
    min: 0.8,
    max: 2.6,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'fogAmount',
    label: 'Atmospheric Mist',
    hint: 'Distant Pyrenean horizon haze',
    min: 0,
    max: 100,
    step: 2,
    format: (v) => `${Math.round(v)}%`,
  },
];

const TONE_MODES: Array<{ id: ToneMappingMode; label: string }> = [
  { id: 'neutral', label: 'Neutral (Vivid)' },
  { id: 'agx', label: 'AgX (Soft)' },
  { id: 'aces', label: 'ACES (Contrast)' },
];

const THEMES: Array<{ id: UIThemeId; badge: string; title: string; desc: string; swatch: string }> = [
  {
    id: 'obsidian',
    badge: 'Variant B • Default',
    title: 'Obsidian & Hearth Ember',
    desc: 'Dark Pyrenean basalt glass panels with warm amber & ember gold highlights.',
    swatch: 'linear-gradient(135deg,#14131c 50%,#f59e0b 50%)',
  },
  {
    id: 'parchment',
    badge: 'Variant A',
    title: 'Illuminated Parchment & Brass',
    desc: 'Warm manuscript vellum panels with chestnut ink and burnished brass borders.',
    swatch: 'linear-gradient(135deg,#efe2c4 50%,#a15214 50%)',
  },
  {
    id: 'minimal',
    badge: 'Variant C',
    title: 'Minimalist Floating HUD',
    desc: 'Translucent slate-glass HUD maximizing the full-bleed 3D Pyrenean diorama.',
    swatch: 'linear-gradient(135deg,#11161d 50%,#38bdf8 50%)',
  },
];

const TOGGLE_DEFS = [
  { key: 'showGrid', id: 'toggle-grid-btn', label: 'Exploration Tile Grid' },
  { key: 'snowFlurries', id: 'toggle-snow-btn', label: 'Alpine Snow Flurries' },
  { key: 'streetView', id: 'toggle-street-btn', label: 'Street-View Camera' },
  { key: 'highQualityShadows', id: 'toggle-shadows-btn', label: 'Dynamic Shadows' },
  { key: 'hideCooldownAbilities', id: 'toggle-hide-cd-btn', label: 'Hide Skills on Cooldown' },
  { key: 'ambientAudio', id: 'toggle-ambient-btn', label: 'Ambient Soundscapes' },
] as const;

export class SettingsView {
  private activeTab: SettingsTab = 'lighting';
  private mountedContainer: HTMLElement | null = null;
  private isDraggingSlider = false;
  private readonly handlePointerEnd = () => {
    this.isDraggingSlider = false;
  };

  public unmount(): void {
    this.mountedContainer = null;
    this.isDraggingSlider = false;
    window.removeEventListener('pointerup', this.handlePointerEnd);
    window.removeEventListener('pointercancel', this.handlePointerEnd);
  }

  public render(container: HTMLElement): void {
    // Persistent DOM mount: never destroy elements or jump scrollTop while Settings stays open!
    if (this.mountedContainer === container && container.querySelector('#settings-modal-root')) {
      this.sync(container);
      return;
    }
    this.mount(container);
    this.sync(container);
  }

  private mount(container: HTMLElement): void {
    this.mountedContainer = container;
    window.addEventListener('pointerup', this.handlePointerEnd, { passive: true });
    window.addEventListener('pointercancel', this.handlePointerEnd, { passive: true });
    const tracks = audioSystem.getTracks();

    container.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="panel modal-box" id="settings-modal-root">
          <div class="modal-header">
            <div>
              <h2 class="font-display" style="font-size:17px;color:var(--accent)">⚙️ Settings & Chronicles</h2>
              <div id="settings-header-sub" style="font-size:11px;color:var(--text-muted)">
                Live preview — orbit & zoom the world while adjusting lighting
              </div>
            </div>
            <button class="btn btn-sm" id="modal-close-btn">✕ Close</button>
          </div>

          <div class="settings-tab-bar">
            <button class="btn btn-sm" data-settings-tab="lighting">☀️ Lighting</button>
            <button class="btn btn-sm" data-settings-tab="display">🎨 Display</button>
            <button class="btn btn-sm" data-settings-tab="audio">🎻 Audio</button>
            <button class="btn btn-sm" data-settings-tab="saves">💾 Saves</button>
          </div>

          <div class="modal-body" id="settings-scroll-body">
            <!-- TAB 1: LIVE LIGHTING STUDIO -->
            <div data-settings-pane="lighting" style="display:flex;flex-direction:column;gap:12px">
              <section>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <h3 class="font-display" style="font-size:14px;color:var(--accent)">☀️ Lighting Style</h3>
                    <span class="badge" id="lighting-active-badge"></span>
                  </div>
                  <button class="btn btn-sm" id="btn-lighting-reset" title="Reset sliders to selected preset">↺ Reset</button>
                </div>

                <div class="lighting-preset-grid">
                  ${LIGHTING_PRESET_ORDER.map((id) => {
                    const p = LIGHTING_PRESETS[id];
                    return `
                      <button class="btn btn-sm lighting-preset-btn" data-set-lighting="${p.id}">
                        <span>${p.icon} ${p.label}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
                <div id="lighting-preset-desc" style="font-size:11px;color:var(--text-secondary);margin-top:6px;line-height:1.35;min-height:2.7em"></div>
              </section>

              <section class="card" style="display:flex;flex-direction:column;gap:10px">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
                  <span style="font-size:12px;font-weight:700;color:var(--text-primary)">Tone Mapping</span>
                  <div style="display:flex;gap:5px;flex-wrap:wrap">
                    ${TONE_MODES.map(
                      (tm) => `<button class="btn btn-sm" data-set-tonemap="${tm.id}">${tm.label}</button>`
                    ).join('')}
                  </div>
                </div>

                <div class="lighting-sliders-grid">
                  ${LIGHTING_SLIDERS.map(
                    (sl) => `
                      <label class="lighting-slider-row">
                        <div class="lighting-slider-head">
                          <span class="lighting-slider-name">${sl.label}</span>
                          <strong class="lighting-slider-val" data-light-val="${sl.key}"></strong>
                        </div>
                        <input
                          type="range"
                          min="${sl.min}"
                          max="${sl.max}"
                          step="${sl.step}"
                          data-light-slider="${sl.key}"
                          class="lighting-range-input"
                        />
                        <span class="lighting-slider-hint">${sl.hint}</span>
                      </label>
                    `
                  ).join('')}
                </div>

                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--border-muted)">
                  <button class="btn btn-sm" id="lighting-grid-toggle-btn"></button>
                  <span style="font-size:10.5px;color:var(--text-muted)">Tactical grid always shows during combat</span>
                </div>
              </section>
            </div>

            <!-- TAB 2: DISPLAY & WORLD -->
            <div data-settings-pane="display" style="display:flex;flex-direction:column;gap:14px">
              <section>
                <h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🎨 Interface Theme</h3>
                <div class="grid-3">
                  ${THEMES.map(
                    (t) => `
                      <button
                        class="card"
                        data-set-theme="${t.id}"
                        style="text-align:left;cursor:pointer;color:var(--text-primary)"
                      >
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
                          <span class="badge">${t.badge}</span>
                          <span style="width:18px;height:18px;border-radius:50%;background:${t.swatch};border:1px solid var(--border-strong);flex-shrink:0"></span>
                        </div>
                        <div style="font-size:13px;font-weight:700">${t.title}</div>
                        <div style="font-size:11px;color:var(--text-secondary);margin-top:3px;line-height:1.35">${t.desc}</div>
                        <div data-theme-status="${t.id}" style="font-size:11px;font-weight:700;margin-top:6px"></div>
                      </button>
                    `
                  ).join('')}
                </div>
              </section>

              <section>
                <h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🌄 World, Visuals & Combat</h3>
                <div class="card" style="display:flex;flex-direction:column;gap:10px">
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                    <span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Graphics:</span>
                    ${(['performance', 'balanced', 'ultra'] as GraphicsQuality[])
                      .map(
                        (q) => `
                          <button class="btn btn-sm" data-set-quality="${q}">
                            ${q === 'performance' ? '⚡ Performance' : q === 'balanced' ? '⚖️ Balanced' : '✨ Ultra (GTAO + Bloom)'}
                          </button>
                        `
                      )
                      .join('')}
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                    <span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Lighting:</span>
                    ${LIGHTING_PRESET_ORDER.slice(0, 6)
                      .map((id) => {
                        const p = LIGHTING_PRESETS[id];
                        return `<button class="btn btn-sm" data-set-lighting="${p.id}">${p.icon} ${p.label}</button>`;
                      })
                      .join('')}
                    <button class="btn btn-sm" id="btn-open-lighting-tab">🎛️ Custom Sliders →</button>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    ${TOGGLE_DEFS.map(
                      (t) => `<button class="btn btn-sm" id="${t.id}" data-toggle-key="${t.key}"></button>`
                    ).join('')}
                  </div>
                </div>
              </section>
            </div>

            <!-- TAB 3: AUDIO & SOUNDTRACK -->
            <div data-settings-pane="audio" style="display:flex;flex-direction:column;gap:14px">
              <section>
                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
                  <h3 class="font-display" style="font-size:14px;color:var(--accent)">
                    🎻 Medieval Soundtrack (${tracks.length} Tracks)
                  </h3>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button class="btn btn-sm" id="toggle-automusic-btn"></button>
                    <button class="btn btn-sm" id="toggle-mute-btn"></button>
                  </div>
                </div>

                <div class="card" style="display:flex;flex-direction:column;gap:12px;margin-bottom:10px">
                  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px">
                    <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:6px">
                      <span>Music Volume: <strong id="music-vol-pct" style="color:var(--accent)"></strong></span>
                      <input type="range" min="0" max="100" id="slider-music-vol" style="width:100%;accent-color:var(--accent);cursor:pointer" />
                    </label>
                    <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:6px">
                      <span>SFX Volume: <strong id="sfx-vol-pct" style="color:var(--accent)"></strong></span>
                      <input type="range" min="0" max="100" id="slider-sfx-vol" style="width:100%;accent-color:var(--accent);cursor:pointer" />
                    </label>
                  </div>
                  <div id="active-track-banner" style="font-size:12px;color:var(--text-secondary)"></div>
                </div>

                <div class="grid-2" id="settings-track-list">
                  ${tracks
                    .map(
                      (tr) => `
                        <button
                          class="card"
                          data-play-track="${tr.id}"
                          style="text-align:left;cursor:pointer;color:var(--text-primary);display:flex;flex-direction:column;gap:3px"
                        >
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                            <strong style="font-size:12.5px" data-track-title="${tr.id}">${tr.title}</strong>
                            <span class="badge" style="text-transform:capitalize">${tr.category}</span>
                          </div>
                          <div style="font-size:11px;color:var(--text-secondary)">${tr.where}</div>
                          <div style="font-size:10.5px;color:var(--text-muted)">${tr.instruments.slice(0, 3).join(' • ')}</div>
                        </button>
                      `
                    )
                    .join('')}
                </div>
              </section>
            </div>

            <!-- TAB 4: SAVES & PARTY -->
            <div data-settings-pane="saves" style="display:flex;flex-direction:column;gap:14px">
              <section>
                <h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">💾 Chronicle Save Slots (Auto-Save Enabled)</h3>
                <div class="grid-3" id="settings-save-slots"></div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
                  <button class="btn btn-sm" id="btn-export-json">📤 Export Save JSON</button>
                  <button class="btn btn-sm" id="btn-import-json">📥 Import Save JSON</button>
                  <button class="btn btn-sm btn-danger" id="btn-party-select">🛡️ Return to Party Select</button>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    `;

    // Close handlers
    container.querySelector('#modal-close-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.closeModal();
    });
    container.querySelector('#modal-backdrop')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'modal-backdrop') gameStore.closeModal();
    });

    // Tab switching
    const switchTab = (tab: SettingsTab) => {
      this.activeTab = tab;
      const body = container.querySelector('#settings-scroll-body') as HTMLElement | null;
      if (body) body.scrollTop = 0;
      this.sync(container);
    };
    container.querySelectorAll<HTMLElement>('[data-settings-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioSystem.playSfx('click');
        switchTab(btn.dataset.settingsTab as SettingsTab);
      });
    });
    container.querySelector('#btn-open-lighting-tab')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      switchTab('lighting');
    });

    // Theme, Quality, Lighting Presets
    container.querySelectorAll<HTMLElement>('[data-set-theme]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        gameStore.updateSettings({ theme: el.dataset.setTheme as UIThemeId });
      });
    });
    container.querySelectorAll<HTMLElement>('[data-set-quality]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        const quality = el.dataset.setQuality as GraphicsQuality;
        gameStore.updateSettings({
          graphicsQuality: quality,
          highQualityShadows: quality !== 'performance',
        });
      });
    });
    container.querySelectorAll<HTMLElement>('[data-set-lighting]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        gameStore.selectLightingPreset(el.dataset.setLighting as LightingPreset);
      });
    });

    // Tone mapping pills
    container.querySelectorAll<HTMLElement>('[data-set-tonemap]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        gameStore.updateCustomLighting({ toneMapping: el.dataset.setTonemap as ToneMappingMode });
      });
    });

    // Reset lighting sliders to selected preset
    container.querySelector('#btn-lighting-reset')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.resetLightingToPreset();
    });

    // Exploration grid quick toggle inside Lighting tab
    container.querySelector('#lighting-grid-toggle-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.updateSettings({ showGrid: !gameStore.state.settings.showGrid });
    });

    // Explicit real-time custom lighting sliders (60fps silentUi during drag, zero scroll jump!)
    for (const def of LIGHTING_SLIDERS) {
      const inp = container.querySelector<HTMLInputElement>(`[data-light-slider="${def.key}"]`);
      const valEl = container.querySelector<HTMLElement>(`[data-light-val="${def.key}"]`);
      if (!inp) continue;

      inp.addEventListener('pointerdown', () => {
        this.isDraggingSlider = true;
      });
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        if (valEl) valEl.textContent = def.format(v);
        gameStore.updateCustomLighting({ [def.key]: v }, { silentUi: true });
        this.syncLightingHeader(container);
      });
      inp.addEventListener('change', () => {
        this.isDraggingSlider = false;
        gameStore.emitChange();
      });
    }

    // Boolean toggles (always read live store state, never stale closure!)
    container.querySelectorAll<HTMLElement>('[data-toggle-key]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.dataset.toggleKey as (typeof TOGGLE_DEFS)[number]['key'];
        audioSystem.playSfx('click');
        gameStore.updateSettings({ [key]: !gameStore.state.settings[key] });
      });
    });

    container.querySelector('#toggle-automusic-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.updateSettings({ autoRegionMusic: !gameStore.state.settings.autoRegionMusic });
    });
    container.querySelector('#toggle-mute-btn')?.addEventListener('click', () => {
      gameStore.toggleMusicMute();
    });

    // Smooth continuous volume sliders (silentUi during drag so DOM/HUD never churns mid-slide!)
    const musicSlider = container.querySelector<HTMLInputElement>('#slider-music-vol');
    const sfxSlider = container.querySelector<HTMLInputElement>('#slider-sfx-vol');
    const musicPct = container.querySelector<HTMLElement>('#music-vol-pct');
    const sfxPct = container.querySelector<HTMLElement>('#sfx-vol-pct');

    musicSlider?.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
    musicSlider?.addEventListener('input', () => {
      const val = Number(musicSlider.value);
      if (musicPct) musicPct.textContent = `${val}%`;
      gameStore.updateSettings({ musicVolume: val / 100, musicMuted: val === 0 }, { silentUi: true });
      this.syncAudioButtons(container);
    });
    musicSlider?.addEventListener('change', () => {
      this.isDraggingSlider = false;
      gameStore.emitChange();
    });

    sfxSlider?.addEventListener('pointerdown', () => { this.isDraggingSlider = true; });
    sfxSlider?.addEventListener('input', () => {
      const val = Number(sfxSlider.value);
      if (sfxPct) sfxPct.textContent = `${val}%`;
      gameStore.updateSettings({ sfxVolume: val / 100 }, { silentUi: true });
    });
    sfxSlider?.addEventListener('change', () => {
      this.isDraggingSlider = false;
      audioSystem.playSfx('click');
      gameStore.emitChange();
    });

    // Soundtrack selection (single atomic updateSettings persists + triggers AudioSystem once without double crossfade!)
    container.querySelectorAll<HTMLElement>('[data-play-track]').forEach((el) => {
      el.addEventListener('click', () => {
        const trackId = el.dataset.playTrack!;
        const curVol = gameStore.state.settings.musicVolume;
        gameStore.updateSettings({
          autoRegionMusic: false,
          preferredTrackOverride: trackId,
          musicMuted: false,
          musicVolume: curVol <= 0.01 ? 0.5 : curVol,
        });
      });
    });

    // Export / Import / Party Select
    container.querySelector('#btn-export-json')?.addEventListener('click', () => {
      const json = gameStore.exportSaveJson();
      const blob = new Blob([json], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `montaillou_chronicle_slot${gameStore.state.activeSaveSlot}.json`;
      a.click();
      gameStore.notifyToast('Exported Chronicle JSON!', 'info');
    });

    container.querySelector('#btn-import-json')?.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.json,application/json';
      inp.onchange = () => {
        const f = inp.files?.[0];
        if (!f) return;
        f.text().then((txt) => {
          if (gameStore.importSaveJson(txt)) {
            gameStore.closeModal();
            gameStore.setMode('exploration');
          }
        });
      };
      inp.click();
    });

    container.querySelector('#btn-party-select')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.closeModal();
      gameStore.setMode('party_select');
    });
  }

  private syncLightingHeader(container: HTMLElement): void {
    const s = gameStore.state.settings;
    const def = getLightingPresetDef(s.lighting);
    const badge = container.querySelector<HTMLElement>('#lighting-active-badge');
    if (badge) {
      badge.textContent = s.lightingCustomized
        ? `✨ Custom (${def.label})`
        : `${def.icon} ${def.label}`;
    }
    const desc = container.querySelector<HTMLElement>('#lighting-preset-desc');
    if (desc) {
      desc.textContent = s.lightingCustomized
        ? `Custom sliders based on ${def.label}. Click ↺ Reset to restore preset defaults.`
        : def.shortDesc;
    }
    const resetBtn = container.querySelector<HTMLButtonElement>('#btn-lighting-reset');
    if (resetBtn) {
      resetBtn.disabled = !s.lightingCustomized;
      resetBtn.style.opacity = s.lightingCustomized ? '1' : '0.45';
    }
  }

  private syncAudioButtons(container: HTMLElement): void {
    const s = gameStore.state.settings;
    const autoBtn = container.querySelector('#toggle-automusic-btn');
    if (autoBtn) {
      autoBtn.classList.toggle('btn-primary', s.autoRegionMusic);
      autoBtn.textContent = s.autoRegionMusic ? '✓ Auto-Region Music' : 'Manual Track Lock';
    }
    const muteBtn = container.querySelector('#toggle-mute-btn');
    if (muteBtn) {
      muteBtn.classList.toggle('btn-danger', s.musicMuted);
      muteBtn.textContent = s.musicMuted ? '🔇 Unmute Music' : '🔊 Mute Music';
    }
  }

  private sync(container: HTMLElement): void {
    const s = gameStore.state.settings;
    const custom = s.lightingCustom;

    // 0. Live Preview Drawer mode when on Lighting tab (unobstructed live 3D world!)
    const backdrop = container.querySelector<HTMLElement>('#modal-backdrop');
    const isLive = this.activeTab === 'lighting';
    backdrop?.classList.toggle('lighting-live-mode', isLive);
    const headerSub = container.querySelector<HTMLElement>('#settings-header-sub');
    if (headerSub) {
      headerSub.textContent = isLive
        ? 'Live preview — drag the world to orbit/zoom while tweaking'
        : 'Changes apply immediately and save automatically';
    }

    // 1. Active tab buttons & panes
    container.querySelectorAll<HTMLElement>('[data-settings-tab]').forEach((btn) => {
      btn.classList.toggle('btn-primary', btn.dataset.settingsTab === this.activeTab);
    });
    container.querySelectorAll<HTMLElement>('[data-settings-pane]').forEach((pane) => {
      pane.style.display = pane.dataset.settingsPane === this.activeTab ? 'flex' : 'none';
    });

    // 2. Lighting Presets, Tone Mapping & Custom Sliders
    this.syncLightingHeader(container);
    container.querySelectorAll<HTMLElement>('[data-set-lighting]').forEach((el) => {
      el.classList.toggle('btn-primary', el.dataset.setLighting === s.lighting);
    });
    container.querySelectorAll<HTMLElement>('[data-set-tonemap]').forEach((el) => {
      el.classList.toggle('btn-primary', el.dataset.setTonemap === custom.toneMapping);
    });
    for (const def of LIGHTING_SLIDERS) {
      const val = custom[def.key];
      const valEl = container.querySelector<HTMLElement>(`[data-light-val="${def.key}"]`);
      if (valEl) valEl.textContent = def.format(val);
      if (!this.isDraggingSlider) {
        const inp = container.querySelector<HTMLInputElement>(`[data-light-slider="${def.key}"]`);
        if (inp) inp.value = String(val);
      }
    }
    const gridBtn = container.querySelector<HTMLElement>('#lighting-grid-toggle-btn');
    if (gridBtn) {
      gridBtn.classList.toggle('btn-primary', s.showGrid);
      gridBtn.textContent = `${s.showGrid ? '✓' : '○'} Exploration Tile Grid`;
    }

    // 3. Themes & Quality
    container.querySelectorAll<HTMLElement>('[data-set-theme]').forEach((el) => {
      const active = el.dataset.setTheme === s.theme;
      el.classList.toggle('highlight', active);
      const st = el.querySelector<HTMLElement>(`[data-theme-status="${el.dataset.setTheme}"]`);
      if (st) {
        st.style.color = active ? 'var(--accent)' : 'var(--text-muted)';
        st.textContent = active ? '✓ Active Theme' : 'Click to Apply';
      }
    });
    container.querySelectorAll<HTMLElement>('[data-set-quality]').forEach((el) => {
      el.classList.toggle('btn-primary', el.dataset.setQuality === s.graphicsQuality);
    });

    // 4. Boolean Toggles
    for (const t of TOGGLE_DEFS) {
      const el = container.querySelector(`#${t.id}`);
      if (!el) continue;
      const on = Boolean(s[t.key]);
      el.classList.toggle('btn-primary', on);
      el.textContent = `${on ? '✓' : '○'} ${t.label}`;
    }

    // 5. Audio Sliders, Mute & Track Highlights (never overwrite slider mid-drag!)
    this.syncAudioButtons(container);
    const musicVal = Math.round(s.musicVolume * 100);
    const sfxVal = Math.round(s.sfxVolume * 100);
    const musicPct = container.querySelector<HTMLElement>('#music-vol-pct');
    const sfxPct = container.querySelector<HTMLElement>('#sfx-vol-pct');
    if (musicPct) musicPct.textContent = `${musicVal}%`;
    if (sfxPct) sfxPct.textContent = `${sfxVal}%`;
    if (!this.isDraggingSlider) {
      const ms = container.querySelector<HTMLInputElement>('#slider-music-vol');
      const ss = container.querySelector<HTMLInputElement>('#slider-sfx-vol');
      if (ms) ms.value = String(musicVal);
      if (ss) ss.value = String(sfxVal);
    }

    const activeTrack = audioSystem.getCurrentTrack();
    const banner = container.querySelector<HTMLElement>('#active-track-banner');
    if (banner) {
      banner.innerHTML = activeTrack
        ? `Now Active: <strong style="color:var(--accent)">${activeTrack.title}</strong> (${activeTrack.mode}) — ${activeTrack.where}`
        : `Select any track below to audition, or enable Auto-Region Music.`;
    }
    for (const tr of audioSystem.getTracks()) {
      const card = container.querySelector<HTMLElement>(`[data-play-track="${tr.id}"]`);
      const titleEl = container.querySelector<HTMLElement>(`[data-track-title="${tr.id}"]`);
      const isPlaying = activeTrack?.id === tr.id;
      card?.classList.toggle('highlight', isPlaying);
      if (titleEl) titleEl.textContent = `${isPlaying ? '▶ ' : ''}${tr.title}`;
    }

    // 6. Save Slots (only re-render the lightweight 3-card slot container)
    const slotsWrap = container.querySelector<HTMLElement>('#settings-save-slots');
    if (slotsWrap) {
      const slots = gameStore.listSaveSlots();
      slotsWrap.innerHTML = slots
        .map(
          (sl) => `
            <div class="card ${gameStore.state.activeSaveSlot === sl.slot ? 'highlight' : ''}" style="display:flex;flex-direction:column;gap:5px">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong style="font-size:13px">Slot ${sl.slot}${sl.slot === 1 ? ' (Auto)' : ' (Manual)'}</strong>
                <span class="badge">${sl.exists ? sl.savedAt : 'Empty'}</span>
              </div>
              ${
                sl.exists
                  ? `<div style="font-size:11px;color:var(--text-secondary)">
                      ${sl.partyNames} (Lv${sl.avgLevel})<br/>
                      ${sl.regionName} • Hearths ${sl.hearths}/7 • ${sl.gold}g
                    </div>`
                  : `<div style="font-size:11px;color:var(--text-muted)">No chronicle recorded yet.</div>`
              }
              <div style="display:flex;gap:5px;margin-top:auto;padding-top:4px;flex-wrap:wrap">
                <button class="btn btn-sm btn-primary" data-save-slot="${sl.slot}">💾 Save</button>
                <button class="btn btn-sm" data-load-slot="${sl.slot}" ${sl.exists ? '' : 'disabled'}>📖 Load</button>
                ${sl.exists ? `<button class="btn btn-sm btn-danger" data-del-slot="${sl.slot}">🗑️</button>` : ''}
              </div>
            </div>
          `
        )
        .join('');

      slotsWrap.querySelectorAll<HTMLElement>('[data-save-slot]').forEach((el) => {
        el.addEventListener('click', () => {
          audioSystem.playSfx('hearth');
          gameStore.save(Number(el.dataset.saveSlot));
          this.sync(container);
        });
      });
      slotsWrap.querySelectorAll<HTMLElement>('[data-load-slot]').forEach((el) => {
        el.addEventListener('click', () => {
          if (gameStore.load(Number(el.dataset.loadSlot))) {
            gameStore.closeModal();
            gameStore.setMode('exploration');
          }
        });
      });
      slotsWrap.querySelectorAll<HTMLElement>('[data-del-slot]').forEach((el) => {
        el.addEventListener('click', () => {
          gameStore.deleteSaveSlot(Number(el.dataset.delSlot));
          this.sync(container);
        });
      });
    }
  }
}
