import { gameStore } from '../core/gameState';
import type { HeroClassId } from '../core/types';
import { HERO_CLASS_LIST } from '../data/classes';
import { audioSystem } from '../systems/AudioSystem';

export class PartySelectView {
  private selected: HeroClassId[] = ['knight', 'mage', 'ranger'];

  public render(container: HTMLElement): void {
    const hasSave = gameStore.hasSavedGame();

    container.innerHTML = `
      <div class="party-select-overlay">
        <div class="ps-header">
          <div>
            <div class="badge">Alpha 0.1 • Original Pyrenean Tabletop RPG</div>
            <h1 class="ps-title font-display" style="margin-top:6px">Montaillou: The Seven Hearths</h1>
            <p class="ps-subtitle font-story">
              Assemble your 3-hero company beneath the ruined Château de Montaillou and uncover the secret of the seven cursed Hearth-Stones.
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-shrink:0">
            <button class="btn ui-interactive" id="ps-settings-btn">⚙️ Settings</button>
          </div>
        </div>

        <div class="ps-body">
          <div class="ps-grid">
            ${HERO_CLASS_LIST.map((h) => {
              const isSel = this.selected.includes(h.id);
              return `
                <div class="hero-pick-card ${isSel ? 'selected' : ''}" data-hero-id="${h.id}">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                    <span style="font-size:20px">${h.portraitEmoji}</span>
                    <span class="badge" style="border-color:${h.accentColor};color:${h.accentColor}">${h.classTag}</span>
                  </div>
                  <div class="font-display" style="font-size:14px;font-weight:700">${h.name}</div>
                  <div style="font-size:11px;color:var(--text-muted)">${h.title}</div>
                  <div style="display:flex;gap:8px;font-size:11px;color:var(--text-secondary);margin-top:2px">
                    <span>❤️ ${h.baseHp}</span>
                    <span>🛡️ ${h.baseDef}</span>
                    <span>👟 ${h.baseMove}</span>
                  </div>
                  <div style="font-size:10.5px;color:var(--accent);margin-top:2px">
                    ★ ${h.passiveName}
                  </div>
                  <div style="font-size:11px;color:var(--text-secondary);line-height:1.35;margin-top:2px">
                    ${h.abilities.map((a) => `${a.icon} ${a.name}`).join(' · ')}
                  </div>
                  <div style="font-size:10.5px;color:#6ee7b7;margin-top:2px">
                    ⚡ FREE: ${h.freeAbility.name}
                  </div>
                  <div style="margin-top:auto;padding-top:6px;font-size:11px;font-weight:700;color:${
                    isSel ? 'var(--accent)' : 'var(--text-muted)'
                  }">
                    ${isSel ? '✓ In Your Company' : '+ Click to Select'}
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <div class="panel ps-footer">
            <div>
              <div style="font-size:13px;font-weight:700">
                Selected Company (${this.selected.length}/3):
                <span style="color:var(--accent)">
                  ${this.selected
                    .map((id) => HERO_CLASS_LIST.find((x) => x.id === id)?.name ?? id)
                    .join(' • ')}
                </span>
              </div>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">
                World Seed <strong>#${gameStore.state.worldSeed}</strong> • Theme: ${gameStore.state.settings.theme.toUpperCase()} • Procedural 240×240 Pyrenees
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn" id="ps-new-world-btn" title="Generate a brand-new procedural Pyrenean valley with unique rivers, towns & roads">🎲 New World</button>
              ${
                hasSave
                  ? `<button class="btn" id="ps-continue-btn">📖 Continue Chronicle</button>`
                  : ''
              }
              <button class="btn btn-primary" id="ps-begin-btn" ${
                this.selected.length !== 3 ? 'disabled' : ''
              }>
                ⚔️ Enter Montaillou →
              </button>
            </div>
          </div>
        </div>

        <img
          class="ps-studio-logo"
          src="./textures/ichthyosaur_studios_logo.png"
          alt="Ichthyosaur Studios"
          draggable="false"
        />
      </div>
    `;

    container.querySelectorAll<HTMLElement>('[data-hero-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.heroId as HeroClassId;
        audioSystem.playSfx('click');
        if (this.selected.includes(id)) {
          this.selected = this.selected.filter((x) => x !== id);
        } else if (this.selected.length < 3) {
          this.selected = [...this.selected, id];
        } else {
          this.selected = [...this.selected.slice(1), id];
        }
        this.render(container);
      });
    });

    container.querySelector('#ps-settings-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.setModal('settings');
    });

    container.querySelector('#ps-new-world-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('magic');
      const nextSeed = gameStore.rollNewWorldSeed();
      gameStore.notifyToast(`Generated fresh Pyrenean Valley (Seed #${nextSeed})!`, 'info');
      this.render(container);
    });

    container.querySelector('#ps-continue-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      if (gameStore.load()) {
        gameStore.setMode('exploration');
      }
    });

    container.querySelector('#ps-begin-btn')?.addEventListener('click', () => {
      if (this.selected.length !== 3) return;
      audioSystem.playSfx('hearth');
      gameStore.resetNewGame(this.selected);
    });
  }
}
