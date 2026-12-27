import * as THREE from 'three';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import { getActiveHeroAbilities, getHeroFreeAbility } from '../data/classes';
import type { CombatController } from '../engine/CombatController';
import type { ExplorationController } from '../engine/ExplorationController';
import type { SceneManager } from '../engine/SceneManager';
import type { WorldStreamer } from '../engine/WorldStreamer';
import { audioSystem } from '../systems/AudioSystem';
import { armoryPreview3D } from './ArmoryPreview3D';
import { DialogueView } from './DialogueView';
import { HudView } from './HudView';
import { ModalsView } from './ModalsView';
import { PartySelectView } from './PartySelectView';
import { SettingsView } from './SettingsView';

export class UIManager {
  private readonly root: HTMLElement;
  private readonly sceneMgr: SceneManager;
  private readonly combatCtrl: CombatController;
  private readonly primaryLayer: HTMLDivElement;
  private readonly nameplateLayer: HTMLDivElement;
  private readonly modalLayer: HTMLDivElement;
  private readonly toastLayer: HTMLDivElement;
  private readonly autosaveBadge: HTMLDivElement;
  private readonly banterLayer: HTMLDivElement;
  private readonly popupLayer: HTMLDivElement;
  private readonly calloutLayer: HTMLDivElement;
  private readonly tooltipEl: HTMLDivElement;

  private readonly partySelectView = new PartySelectView();
  private readonly hudView: HudView;
  private readonly dialogueView = new DialogueView();
  private readonly modalsView = new ModalsView();
  private readonly settingsView = new SettingsView();

  private toastTimer = 0;
  private calloutTimer = 0;
  private autosaveTimer = 0;
  private banterTimer = 0;
  private lastNameplateMs = 0;
  private lastRenderedModal: string = 'none';
  private nameplateEls = new Map<string, { el: HTMLDivElement; sig: string }>();

  constructor(
    root: HTMLElement,
    combatCtrl: CombatController,
    explorationCtrl: ExplorationController,
    streamer: WorldStreamer,
    sceneMgr: SceneManager
  ) {
    this.root = root;
    this.sceneMgr = sceneMgr;
    this.combatCtrl = combatCtrl;
    this.hudView = new HudView(combatCtrl, explorationCtrl, streamer);

    this.primaryLayer = document.createElement('div');
    this.nameplateLayer = document.createElement('div');
    this.nameplateLayer.className = 'combat-nameplate-layer';
    this.modalLayer = document.createElement('div');
    this.toastLayer = document.createElement('div');
    this.autosaveBadge = document.createElement('div');
    this.autosaveBadge.className = 'panel autosave-pill';
    this.autosaveBadge.textContent = '💾 Saved';
    this.autosaveBadge.style.display = 'none';
    this.banterLayer = document.createElement('div');
    this.popupLayer = document.createElement('div');
    this.popupLayer.className = 'combat-popup-layer';
    this.calloutLayer = document.createElement('div');
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'panel world-hover-tooltip';
    this.tooltipEl.style.display = 'none';

    this.root.appendChild(this.nameplateLayer);
    this.root.appendChild(this.primaryLayer);
    this.root.appendChild(this.popupLayer);
    this.root.appendChild(this.calloutLayer);
    this.root.appendChild(this.banterLayer);
    this.root.appendChild(this.modalLayer);
    this.root.appendChild(this.toastLayer);
    this.root.appendChild(this.autosaveBadge);
    this.root.appendChild(this.tooltipEl);

    eventBus.on('state:changed', () => this.render());
    eventBus.on('toast', ({ text }) => this.showToast(text));
    eventBus.on('autosave:flash', () => this.flashAutosave());
    eventBus.on('banter:show', ({ speaker, text }) => this.showBanter(speaker, text));
    eventBus.on('combat:popup', ({ worldX, worldY, worldZ, text, tone }) => {
      this.spawnCombatPopup(worldX, worldY, worldZ, text, tone);
    });
    eventBus.on('combat:callout', ({ text, tone }) => {
      this.showCombatCallout(text, tone ?? 'hero');
    });

    // Global Desktop RPG Keyboard Shortcuts (1–4 skills, Tab switch hero, Space/Enter, I/B/J/M, Esc)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (gameStore.state.activeModal !== 'none') {
          gameStore.closeModal();
        } else if (gameStore.state.mode === 'dialogue') {
          eventBus.emit('dialogue:close');
        }
        return;
      }
      if (gameStore.state.mode === 'party_select' || gameStore.state.mode === 'dialogue') return;
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i') {
        audioSystem.playSfx('click');
        gameStore.setModal('bag');
      } else if (k === 'j') {
        audioSystem.playSfx('click');
        gameStore.setModal('journal');
      } else if (k === 'm') {
        audioSystem.playSfx('click');
        gameStore.setModal('map');
      } else if (e.key === 'Tab' && gameStore.state.activeModal === 'none') {
        e.preventDefault();
        audioSystem.playSfx('click');
        if (gameStore.state.mode === 'combat') {
          combatCtrl.cycleReadyHero();
        } else {
          const next = (gameStore.state.selectedHeroIndex + 1) % gameStore.state.party.length;
          gameStore.selectHero(next);
        }
      } else if (k === ' ' && gameStore.state.activeModal === 'none') {
        e.preventDefault();
        if (gameStore.state.mode === 'combat') {
          eventBus.emit('combat:endTurn');
        } else {
          eventBus.emit('camera:focusHero');
        }
      } else if (k === 'enter' && gameStore.state.mode === 'combat' && gameStore.state.activeModal === 'none') {
        eventBus.emit('combat:endTurn');
      } else if (k === 'f' && gameStore.state.mode === 'combat' && gameStore.state.combat && gameStore.state.activeModal === 'none') {
        const hero = gameStore.state.party[gameStore.state.combat.activeHeroIndex];
        const freeAb = hero ? getHeroFreeAbility(hero) : null;
        if (freeAb) {
          audioSystem.playSfx('click');
          eventBus.emit('combat:selectAbility', { abilityId: freeAb.id });
        }
      } else if (['1', '2', '3', '4'].includes(k) && gameStore.state.activeModal === 'none') {
        const idx = Number(k) - 1;
        if (gameStore.state.mode === 'combat' && gameStore.state.combat) {
          const hero = gameStore.state.party[gameStore.state.combat.activeHeroIndex];
          const abs = hero ? getActiveHeroAbilities(hero) : [];
          if (abs[idx]) {
            audioSystem.playSfx('click');
            eventBus.emit('combat:selectAbility', { abilityId: abs[idx].id });
          }
        } else if (idx < gameStore.state.party.length) {
          gameStore.selectHero(idx);
        }
      }
    });

    this.render();
  }

  public setHoverTooltip(text: string | null, clientX: number, clientY: number): void {
    if (!text) {
      this.tooltipEl.style.display = 'none';
      return;
    }
    this.tooltipEl.textContent = text;
    this.tooltipEl.style.display = 'block';
    this.tooltipEl.style.left = `${Math.min(window.innerWidth - 240, clientX + 14)}px`;
    this.tooltipEl.style.top = `${Math.max(12, clientY - 34)}px`;
  }

  /**
   * Projects live floating HP / Status / Enemy Intent badges over miniatures during COMBAT ONLY
   * using persistent GPU-composited translate3d DOM nodes (zero innerHTML teardown / layout thrash!).
   */
  public updateCombatNameplates(nowMs: number): void {
    if (gameStore.state.mode !== 'combat' || !gameStore.state.combat?.active) {
      if (this.nameplateEls.size > 0) {
        this.nameplateLayer.innerHTML = '';
        this.nameplateEls.clear();
      }
      return;
    }
    if (nowMs - this.lastNameplateMs < 50) return;
    this.lastNameplateMs = nowMs;

    const badges = this.combatCtrl.getUnitScreenBadges();
    const seen = new Set<string>();
    // Compute live HUD safe bounds so floating nameplates NEVER overlap top/bottom combat panels!
    const topEl = this.primaryLayer.querySelector('.combat-top') as HTMLElement | null;
    const botEl = this.primaryLayer.querySelector('.combat-bottom') as HTMLElement | null;
    const minSafeY = topEl ? topEl.getBoundingClientRect().bottom + 26 : 56;
    const maxSafeY = botEl ? botEl.getBoundingClientRect().top - 6 : window.innerHeight - 120;

    for (const b of badges) {
      seen.add(b.uid);
      let entry = this.nameplateEls.get(b.uid);
      const pct = Math.max(0, Math.min(100, Math.round((b.hp / b.maxHp) * 100)));
      const barCol = b.isHero ? b.bandColor || '#10b981' : '#ef4444';
      const sig = `${b.hp}|${b.maxHp}|${barCol}|${b.intentText || ''}|${b.statusesHtml || ''}`;

      if (!entry) {
        const el = document.createElement('div');
        el.className = `combat-unit-plate ${b.isHero ? 'plate-hero' : 'plate-enemy'}`;
        el.style.left = '0px';
        el.style.top = '0px';
        el.style.willChange = 'transform';
        this.nameplateLayer.appendChild(el);
        entry = { el, sig: '' };
        this.nameplateEls.set(b.uid, entry);
      }

      if (entry.sig !== sig) {
        entry.sig = sig;
        entry.el.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:10px;font-weight:700">
            <span>${b.name}</span>
            <span>${b.hp}/${b.maxHp}</span>
          </div>
          <div class="hp-bar-track hp-bar-banded" style="height:4px;margin-top:2px">
            <div class="hp-bar-fill" style="width:${pct}%;background:${barCol}"></div>
            <i class="hp-notch" style="left:33.3%"></i>
            <i class="hp-notch" style="left:66.6%"></i>
          </div>
          ${
            b.intentText || b.statusesHtml
              ? `<div style="font-size:9.5px;margin-top:2px;display:flex;gap:4px;justify-content:space-between;white-space:nowrap">
                  ${b.intentText ? `<span style="color:#fca5a5">${b.intentText}</span>` : ''}
                  ${b.statusesHtml ? `<span>${b.statusesHtml}</span>` : ''}
                </div>`
              : ''
          }
        `;
      }

      const inSafeViewport = b.visible && b.screenY >= minSafeY && b.screenY <= maxSafeY;
      if (inSafeViewport) {
        entry.el.style.display = 'block';
        entry.el.style.transform = `translate3d(${Math.round(b.screenX)}px,${Math.round(b.screenY)}px,0) translate(-50%,-100%)`;
      } else {
        entry.el.style.display = 'none';
      }
    }

    for (const [uid, entry] of this.nameplateEls) {
      if (!seen.has(uid)) {
        entry.el.remove();
        this.nameplateEls.delete(uid);
      }
    }
  }

  public render(): void {
    const { mode, activeModal } = gameStore.state;

    if (mode !== 'combat') {
      this.nameplateLayer.innerHTML = '';
      this.calloutLayer.innerHTML = '';
    }

    if (mode === 'party_select') {
      this.partySelectView.render(this.primaryLayer);
    } else if (mode === 'exploration') {
      this.hudView.renderExploration(this.primaryLayer);
    } else if (mode === 'combat') {
      this.hudView.renderCombat(this.primaryLayer);
    } else if (mode === 'dialogue') {
      this.dialogueView.render(this.primaryLayer);
    }

    const sameModal = activeModal === this.lastRenderedModal;
    const prevScrollEl = sameModal ? (this.modalLayer.querySelector('.modal-body') as HTMLElement | null) : null;
    const savedScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;

    if (activeModal !== 'settings') {
      this.settingsView.unmount();
    }

    if (activeModal !== 'bag') {
      armoryPreview3D.unmount();
    }
    if (activeModal === 'none') {
      this.modalLayer.innerHTML = '';
    } else if (activeModal === 'settings') {
      this.settingsView.render(this.modalLayer);
    } else if (activeModal === 'bag') {
      this.modalsView.renderBag(this.modalLayer);
    } else if (activeModal === 'journal') {
      this.modalsView.renderJournal(this.modalLayer);
    } else if (activeModal === 'map') {
      this.modalsView.renderWorldMap(this.modalLayer);
    } else if (activeModal === 'shop') {
      this.modalsView.renderShop(this.modalLayer);
    } else if (activeModal === 'blessing') {
      this.modalsView.renderHearthBlessing(this.modalLayer);
    } else if (activeModal === 'combat_victory') {
      this.modalsView.renderCombatVictory(this.modalLayer);
    } else if (activeModal === 'victory') {
      this.modalsView.renderVictory(this.modalLayer);
    }

    if (sameModal && activeModal !== 'settings' && savedScrollTop > 0) {
      const nextScrollEl = this.modalLayer.querySelector('.modal-body') as HTMLElement | null;
      if (nextScrollEl) nextScrollEl.scrollTop = savedScrollTop;
    }
    this.lastRenderedModal = activeModal;
  }

  private spawnCombatPopup(
    wx: number,
    wy: number,
    wz: number,
    text: string,
    tone: 'damage' | 'crit' | 'heal' | 'status'
  ): void {
    const p = new THREE.Vector3(wx, wy, wz);
    p.project(this.sceneMgr.camera);
    const sx = (p.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-p.y * 0.5 + 0.5) * window.innerHeight;
    const el = document.createElement('div');
    el.className = `combat-float-popup tone-${tone}`;
    el.textContent = text;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    this.popupLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 1150);
  }

  private showBanter(speaker: string, text: string): void {
    if (this.banterTimer) window.clearTimeout(this.banterTimer);
    const title = speaker && speaker !== 'undefined' ? speaker : 'Party Banter';
    const body = (text || '').replace(/\bundefined:\s*/g, '');
    this.banterLayer.innerHTML = `
      <div class="panel banter-ribbon ui-interactive" id="banter-dismiss-box" title="Tap to dismiss">
        <div class="banter-header">
          <strong style="color:var(--accent)">🔥 ${title}</strong>
          <button class="banter-close-btn" id="banter-close-btn" aria-label="Close">✕</button>
        </div>
        <div class="font-story banter-body">${body}</div>
      </div>
    `;
    const dismiss = () => {
      if (this.banterTimer) {
        window.clearTimeout(this.banterTimer);
        this.banterTimer = 0;
      }
      this.banterLayer.innerHTML = '';
    };
    this.banterLayer.querySelector('#banter-close-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      dismiss();
    });
    this.banterLayer.querySelector('#banter-dismiss-box')?.addEventListener('click', dismiss);
    this.banterTimer = window.setTimeout(dismiss, 6200);
  }

  private flashAutosave(): void {
    if (this.autosaveTimer) window.clearTimeout(this.autosaveTimer);
    this.autosaveBadge.style.display = 'block';
    this.autosaveTimer = window.setTimeout(() => {
      this.autosaveBadge.style.display = 'none';
      this.autosaveTimer = 0;
    }, 1800);
  }

  private showCombatCallout(text: string, tone: 'hero' | 'enemy' | 'heal' | 'turn'): void {
    if (this.calloutTimer) window.clearTimeout(this.calloutTimer);
    this.calloutLayer.innerHTML = `<div class="panel combat-callout-pill callout-${tone}">${text}</div>`;
    this.calloutTimer = window.setTimeout(() => {
      this.calloutLayer.innerHTML = '';
      this.calloutTimer = 0;
    }, 2600);
  }

  private showToast(text: string): void {
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastLayer.innerHTML = `<div class="panel toast-banner ui-interactive" id="toast-dismiss-pill" title="Tap to dismiss">${text}</div>`;
    const dismiss = () => {
      if (this.toastTimer) {
        window.clearTimeout(this.toastTimer);
        this.toastTimer = 0;
      }
      this.toastLayer.innerHTML = '';
    };
    this.toastLayer.querySelector('#toast-dismiss-pill')?.addEventListener('click', dismiss);
    this.toastTimer = window.setTimeout(dismiss, 3600);
  }
}
