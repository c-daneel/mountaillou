import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { GraphicsQuality, LightingPreset, UIThemeId } from '../core/types';
import { audioSystem } from '../systems/AudioSystem';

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

export class SettingsView {
  public render(container: HTMLElement): void {
    const s = gameStore.state.settings;
    const tracks = audioSystem.getTracks();
    const activeTrack = audioSystem.getCurrentTrack();
    const slots = gameStore.listSaveSlots();

    container.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="panel modal-box">
          <div class="modal-header">
            <div>
              <h2 class="font-display" style="font-size:18px;color:var(--accent)">⚙️ Settings, Soundtrack & Chronicles</h2>
              <div style="font-size:11.5px;color:var(--text-muted)">
                Swap UI theme live, manage 3 Chronicle save slots, export/import JSON, or audition all 12 medieval tracks
              </div>
            </div>
            <button class="btn btn-sm" id="modal-close-btn">✕ Close</button>
          </div>

          <div class="modal-body">
            <!-- 1. UI Theme Switcher -->
            <section>
              <h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🎨 Interface Theme</h3>
              <div class="grid-3">
                ${THEMES.map(
                  (t) => `
                    <button
                      class="card ${s.theme === t.id ? 'highlight' : ''}"
                      data-set-theme="${t.id}"
                      style="text-align:left;cursor:pointer;color:var(--text-primary)"
                    >
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
                        <span class="badge">${t.badge}</span>
                        <span style="width:18px;height:18px;border-radius:50%;background:${t.swatch};border:1px solid var(--border-strong);flex-shrink:0"></span>
                      </div>
                      <div style="font-size:13px;font-weight:700">${t.title}</div>
                      <div style="font-size:11px;color:var(--text-secondary);margin-top:3px;line-height:1.35">${t.desc}</div>
                      <div style="font-size:11px;font-weight:700;margin-top:6px;color:${
                        s.theme === t.id ? 'var(--accent)' : 'var(--text-muted)'
                      }">
                        ${s.theme === t.id ? '✓ Active Theme' : 'Click to Apply'}
                      </div>
                    </button>
                  `
                ).join('')}
              </div>
            </section>

            <!-- 2. World Atmosphere, Combat & Display -->
            <section>
              <h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">🌄 World, Visuals & Combat</h3>
              <div class="card" style="display:flex;flex-direction:column;gap:10px">
                <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                  <span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Graphics:</span>
                  ${(['performance', 'balanced', 'ultra'] as GraphicsQuality[])
                    .map(
                      (q) => `
                        <button class="btn btn-sm ${s.graphicsQuality === q ? 'btn-primary' : ''}" data-set-quality="${q}">
                          ${q === 'performance' ? '⚡ Performance' : q === 'balanced' ? '⚖️ Balanced' : '✨ Ultra (GTAO + Bloom)'}
                        </button>
                      `
                    )
                    .join('')}
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                  <span style="font-size:12px;color:var(--text-secondary);margin-right:4px">Lighting:</span>
                  ${(['golden', 'twilight', 'crypt'] as LightingPreset[])
                    .map(
                      (p) => `
                        <button class="btn btn-sm ${s.lighting === p ? 'btn-primary' : ''}" data-set-lighting="${p}">
                          ${p === 'golden' ? '☀️ Golden Hour' : p === 'twilight' ? '🌇 Twilight' : '🕯️ Crypt'}
                        </button>
                      `
                    )
                    .join('')}
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button class="btn btn-sm ${s.showGrid ? 'btn-primary' : ''}" id="toggle-grid-btn">
                    ${s.showGrid ? '✓' : '○'} Tactical Grid
                  </button>
                  <button class="btn btn-sm ${s.showLeyLines ? 'btn-primary' : ''}" id="toggle-ley-btn">
                    ${s.showLeyLines ? '✓' : '○'} Seven Hearths Ley-Lines
                  </button>
                  <button class="btn btn-sm ${s.snowFlurries ? 'btn-primary' : ''}" id="toggle-snow-btn">
                    ${s.snowFlurries ? '✓' : '○'} Alpine Snow Flurries
                  </button>
                  <button class="btn btn-sm ${s.streetView ? 'btn-primary' : ''}" id="toggle-street-btn">
                    ${s.streetView ? '✓' : '○'} Street-View Camera
                  </button>
                  <button class="btn btn-sm ${s.highQualityShadows ? 'btn-primary' : ''}" id="toggle-shadows-btn">
                    ${s.highQualityShadows ? '✓' : '○'} Dynamic Shadows
                  </button>
                  <button class="btn btn-sm ${s.hideCooldownAbilities ? 'btn-primary' : ''}" id="toggle-hide-cd-btn">
                    ${s.hideCooldownAbilities ? '✓' : '○'} Hide Skills on Cooldown
                  </button>
                  <button class="btn btn-sm ${s.ambientAudio ? 'btn-primary' : ''}" id="toggle-ambient-btn">
                    ${s.ambientAudio ? '✓' : '○'} Ambient Soundscapes
                  </button>
                </div>
              </div>
            </section>

            <!-- 3. 3-Slot Chronicle Save Manager + Export/Import JSON -->
            <section>
              <h3 class="font-display" style="font-size:14px;margin-bottom:8px;color:var(--accent)">💾 Chronicle Save Slots (Auto-Save Enabled)</h3>
              <div class="grid-3">
                ${slots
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
                  .join('')}
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
                <button class="btn btn-sm" id="btn-export-json">📤 Export Save JSON</button>
                <button class="btn btn-sm" id="btn-import-json">📥 Import Save JSON</button>
                <button class="btn btn-sm btn-danger" id="btn-party-select">🛡️ Return to Party Select</button>
              </div>
            </section>

            <!-- 4. 12-Track Medieval Soundtrack Mixer -->
            <section>
              <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
                <h3 class="font-display" style="font-size:14px;color:var(--accent)">
                  🎻 Medieval Soundtrack (${tracks.length} Tracks Included)
                </h3>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  <button class="btn btn-sm ${s.autoRegionMusic ? 'btn-primary' : ''}" id="toggle-automusic-btn">
                    ${s.autoRegionMusic ? '✓ Auto-Region Music' : 'Manual Track Lock'}
                  </button>
                  <button class="btn btn-sm" id="toggle-mute-btn">
                    ${s.musicMuted ? '🔇 Unmute' : '🔊 Mute'}
                  </button>
                </div>
              </div>

              <div class="card" style="display:flex;flex-direction:column;gap:10px;margin-bottom:10px">
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
                  <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:4px">
                    Music Volume: ${Math.round(s.musicVolume * 100)}%
                    <input type="range" min="0" max="100" value="${Math.round(s.musicVolume * 100)}" id="slider-music-vol" />
                  </label>
                  <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:4px">
                    SFX Volume: ${Math.round(s.sfxVolume * 100)}%
                    <input type="range" min="0" max="100" value="${Math.round(s.sfxVolume * 100)}" id="slider-sfx-vol" />
                  </label>
                </div>
                ${
                  activeTrack
                    ? `<div style="font-size:12px;color:var(--text-secondary)">
                        Now Active: <strong style="color:var(--accent)">${activeTrack.title}</strong> (${activeTrack.mode}) — ${activeTrack.where}
                      </div>`
                    : ''
                }
              </div>

              <div class="grid-2">
                ${tracks
                  .map((tr) => {
                    const isPlaying = activeTrack?.id === tr.id;
                    return `
                      <button
                        class="card ${isPlaying ? 'highlight' : ''}"
                        data-play-track="${tr.id}"
                        style="text-align:left;cursor:pointer;color:var(--text-primary);display:flex;flex-direction:column;gap:3px"
                      >
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                          <strong style="font-size:12.5px">${isPlaying ? '▶ ' : ''}${tr.title}</strong>
                          <span class="badge" style="text-transform:capitalize">${tr.category}</span>
                        </div>
                        <div style="font-size:11px;color:var(--text-secondary)">${tr.where}</div>
                        <div style="font-size:10.5px;color:var(--text-muted)">${tr.instruments.slice(0, 3).join(' • ')}</div>
                      </button>
                    `;
                  })
                  .join('')}
              </div>
            </section>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#modal-close-btn')?.addEventListener('click', () => gameStore.closeModal());
    container.querySelector('#modal-backdrop')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'modal-backdrop') gameStore.closeModal();
    });

    container.querySelectorAll<HTMLElement>('[data-set-theme]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        gameStore.updateSettings({ theme: el.dataset.setTheme as UIThemeId });
      });
    });

    container.querySelectorAll<HTMLElement>('[data-set-quality]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        gameStore.updateSettings({ graphicsQuality: el.dataset.setQuality as GraphicsQuality });
      });
    });

    container.querySelectorAll<HTMLElement>('[data-set-lighting]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        gameStore.updateSettings({ lighting: el.dataset.setLighting as LightingPreset });
      });
    });

    container.querySelector('#toggle-grid-btn')?.addEventListener('click', () => gameStore.updateSettings({ showGrid: !s.showGrid }));
    container.querySelector('#toggle-ley-btn')?.addEventListener('click', () => gameStore.updateSettings({ showLeyLines: !s.showLeyLines }));
    container.querySelector('#toggle-snow-btn')?.addEventListener('click', () => gameStore.updateSettings({ snowFlurries: !s.snowFlurries }));
    container.querySelector('#toggle-street-btn')?.addEventListener('click', () => gameStore.updateSettings({ streetView: !s.streetView }));
    container.querySelector('#toggle-shadows-btn')?.addEventListener('click', () => gameStore.updateSettings({ highQualityShadows: !s.highQualityShadows }));
    container.querySelector('#toggle-hide-cd-btn')?.addEventListener('click', () => gameStore.updateSettings({ hideCooldownAbilities: !s.hideCooldownAbilities }));
    container.querySelector('#toggle-ambient-btn')?.addEventListener('click', () => gameStore.updateSettings({ ambientAudio: !s.ambientAudio }));
    container.querySelector('#toggle-automusic-btn')?.addEventListener('click', () => gameStore.updateSettings({ autoRegionMusic: !s.autoRegionMusic }));
    container.querySelector('#toggle-mute-btn')?.addEventListener('click', () => gameStore.updateSettings({ musicMuted: !s.musicMuted }));

    container.querySelector<HTMLInputElement>('#slider-music-vol')?.addEventListener('input', (e) => {
      gameStore.updateSettings({ musicVolume: Number((e.target as HTMLInputElement).value) / 100, musicMuted: false });
    });
    container.querySelector<HTMLInputElement>('#slider-sfx-vol')?.addEventListener('input', (e) => {
      gameStore.updateSettings({ sfxVolume: Number((e.target as HTMLInputElement).value) / 100 });
    });

    container.querySelectorAll<HTMLElement>('[data-play-track]').forEach((el) => {
      el.addEventListener('click', () => {
        const trackId = el.dataset.playTrack!;
        gameStore.updateSettings({ autoRegionMusic: false, preferredTrackOverride: trackId, musicMuted: false });
        eventBus.emit('audio:playTrack', { trackId, manual: true });
      });
    });

    container.querySelectorAll<HTMLElement>('[data-save-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('hearth');
        gameStore.save(Number(el.dataset.saveSlot));
        this.render(container);
      });
    });
    container.querySelectorAll<HTMLElement>('[data-load-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        if (gameStore.load(Number(el.dataset.loadSlot))) {
          gameStore.closeModal();
          gameStore.setMode('exploration');
        }
      });
    });
    container.querySelectorAll<HTMLElement>('[data-del-slot]').forEach((el) => {
      el.addEventListener('click', () => {
        gameStore.deleteSaveSlot(Number(el.dataset.delSlot));
        this.render(container);
      });
    });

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
      gameStore.closeModal();
      gameStore.setMode('party_select');
    });
  }
}
