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

function makeLayer(root: HTMLElement, className?: string, hidden = false): HTMLDivElement {
  const el = document.createElement('div');
  if (className) el.className = className;
  if (hidden) el.style.display = 'none';
  root.appendChild(el);
  return el;
}

export class UIManager {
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

  private timers = { toast: 0, callout: 0, autosave: 0, banter: 0 };
  private lastNameplateMs = 0;
  private lastRenderedModal = 'none';
  private nameplateEls = new Map<string, { el: HTMLDivElement; sig: string }>();

  constructor(
    root: HTMLElement,
    combatCtrl: CombatController,
    explorationCtrl: ExplorationController,
    streamer: WorldStreamer,
    sceneMgr: SceneManager
  ) {
    this.sceneMgr = sceneMgr;
    this.combatCtrl = combatCtrl;
    this.hudView = new HudView(combatCtrl, explorationCtrl, streamer);

    this.nameplateLayer = makeLayer(root, 'combat-nameplate-layer');
    this.primaryLayer = makeLayer(root);
    this.popupLayer = makeLayer(root, 'combat-popup-layer');
    this.calloutLayer = makeLayer(root);
    this.banterLayer = makeLayer(root);
    this.modalLayer = makeLayer(root);
    this.toastLayer = makeLayer(root);
    this.autosaveBadge = makeLayer(root, 'panel autosave-pill', true);
    this.autosaveBadge.textContent = '💾 Saved';
    this.tooltipEl = makeLayer(root, 'panel world-hover-tooltip', true);

    eventBus.on('state:changed', () => this.render());
    eventBus.on('toast', ({ text }) => this.showToast(text));
    eventBus.on('autosave:flash', () => this.flashAutosave());
    eventBus.on('banter:show', ({ speaker, text }) => this.showBanter(speaker, text));
    eventBus.on('combat:popup', ({ worldX, worldY, worldZ, text, tone }) => this.spawnCombatPopup(worldX, worldY, worldZ, text, tone));
    eventBus.on('combat:callout', ({ text, tone }) => this.showCombatCallout(text, tone ?? 'hero'));

    window.addEventListener('keydown', (e) => this.handleKeydown(e));
    this.render();
  }

  private handleKeydown(e: KeyboardEvent): void {
    const st = gameStore.state;
    if (e.key === 'Escape') {
      if (st.activeModal !== 'none') gameStore.closeModal();
      else if (st.mode === 'dialogue') eventBus.emit('dialogue:close');
      return;
    }
    if (st.mode === 'party_select' || st.mode === 'dialogue') return;
    const k = e.key.toLowerCase();
    const modalMap: Record<string, 'bag' | 'journal' | 'map'> = { b: 'bag', i: 'bag', j: 'journal', m: 'map' };
    if (modalMap[k]) {
      audioSystem.playSfx('click');
      gameStore.setModal(modalMap[k]);
      return;
    }
    if (st.activeModal !== 'none') return;
    if (e.key === 'Tab') {
      e.preventDefault();
      audioSystem.playSfx('click');
      if (st.mode === 'combat') this.combatCtrl.cycleReadyHero();
      else gameStore.selectHero((st.selectedHeroIndex + 1) % st.party.length);
    } else if (k === ' ') {
      e.preventDefault();
      eventBus.emit(st.mode === 'combat' ? 'combat:endTurn' : 'camera:focusHero');
    } else if (k === 'enter' && st.mode === 'combat') {
      eventBus.emit('combat:endTurn');
    } else if (k === 'f' && st.mode === 'combat' && st.combat) {
      const hero = st.party[st.combat.activeHeroIndex];
      const freeAb = hero ? getHeroFreeAbility(hero) : null;
      if (freeAb) { audioSystem.playSfx('click'); eventBus.emit('combat:selectAbility', { abilityId: freeAb.id }); }
    } else if (k >= '1' && k <= '4') {
      const idx = Number(k) - 1;
      if (st.mode === 'combat' && st.combat) {
        const hero = st.party[st.combat.activeHeroIndex];
        const ab = hero ? getActiveHeroAbilities(hero)[idx] : undefined;
        if (ab) { audioSystem.playSfx('click'); eventBus.emit('combat:selectAbility', { abilityId: ab.id }); }
      } else if (idx < st.party.length) {
        gameStore.selectHero(idx);
      }
    }
  }

  public setHoverTooltip(text: string | null, clientX: number, clientY: number): void {
    if (!text) { this.tooltipEl.style.display = 'none'; return; }
    this.tooltipEl.textContent = text;
    this.tooltipEl.style.display = 'block';
    this.tooltipEl.style.left = `${Math.min(window.innerWidth - 240, clientX + 14)}px`;
    this.tooltipEl.style.top = `${Math.max(12, clientY - 34)}px`;
  }

  public updateCombatNameplates(nowMs: number): void {
    if (gameStore.state.mode !== 'combat' || !gameStore.state.combat?.active) {
      if (this.nameplateEls.size > 0) { this.nameplateLayer.innerHTML = ''; this.nameplateEls.clear(); }
      return;
    }
    if (nowMs - this.lastNameplateMs < 50) return;
    this.lastNameplateMs = nowMs;

    const badges = this.combatCtrl.getUnitScreenBadges();
    const seen = new Set<string>();
    const topEl = this.primaryLayer.querySelector<HTMLElement>('.combat-top');
    const botEl = this.primaryLayer.querySelector<HTMLElement>('.combat-bottom');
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
        Object.assign(el.style, { left: '0px', top: '0px', willChange: 'transform' });
        this.nameplateLayer.appendChild(el);
        entry = { el, sig: '' };
        this.nameplateEls.set(b.uid, entry);
      }
      if (entry.sig !== sig) {
        entry.sig = sig;
        const sub = b.intentText || b.statusesHtml
          ? `<div style="font-size:9.5px;margin-top:2px;display:flex;gap:4px;justify-content:space-between;white-space:nowrap">
              ${b.intentText ? `<span style="color:#fca5a5">${b.intentText}</span>` : ''}
              ${b.statusesHtml ? `<span>${b.statusesHtml}</span>` : ''}
            </div>`
          : '';
        entry.el.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:10px;font-weight:700">
            <span>${b.name}</span><span>${b.hp}/${b.maxHp}</span>
          </div>
          <div class="hp-bar-track hp-bar-banded" style="height:4px;margin-top:2px">
            <div class="hp-bar-fill" style="width:${pct}%;background:${barCol}"></div>
            <i class="hp-notch" style="left:33.3%"></i><i class="hp-notch" style="left:66.6%"></i>
          </div>${sub}`;
      }
      if (b.visible && b.screenY >= minSafeY && b.screenY <= maxSafeY) {
        entry.el.style.display = 'block';
        entry.el.style.transform = `translate3d(${Math.round(b.screenX)}px,${Math.round(b.screenY)}px,0) translate(-50%,-100%)`;
      } else {
        entry.el.style.display = 'none';
      }
    }
    for (const [uid, entry] of this.nameplateEls) {
      if (!seen.has(uid)) { entry.el.remove(); this.nameplateEls.delete(uid); }
    }
  }

  public render(): void {
    const { mode, activeModal } = gameStore.state;
    if (mode !== 'combat') {
      this.nameplateLayer.innerHTML = '';
      this.calloutLayer.innerHTML = '';
    }
    if (mode === 'party_select') this.partySelectView.render(this.primaryLayer);
    else if (mode === 'exploration') this.hudView.renderExploration(this.primaryLayer);
    else if (mode === 'combat') this.hudView.renderCombat(this.primaryLayer);
    else if (mode === 'dialogue') this.dialogueView.render(this.primaryLayer);

    const sameModal = activeModal === this.lastRenderedModal;
    const savedScroll = sameModal ? (this.modalLayer.querySelector<HTMLElement>('.modal-body')?.scrollTop ?? 0) : 0;
    if (activeModal !== 'settings') this.settingsView.unmount();
    if (activeModal !== 'bag') armoryPreview3D.unmount();

    const modalMap: Record<string, () => void> = {
      none: () => { this.modalLayer.innerHTML = ''; },
      settings: () => this.settingsView.render(this.modalLayer),
      bag: () => this.modalsView.renderBag(this.modalLayer),
      journal: () => this.modalsView.renderJournal(this.modalLayer),
      map: () => this.modalsView.renderWorldMap(this.modalLayer),
      shop: () => this.modalsView.renderShop(this.modalLayer),
      blessing: () => this.modalsView.renderHearthBlessing(this.modalLayer),
      combat_victory: () => this.modalsView.renderCombatVictory(this.modalLayer),
      victory: () => this.modalsView.renderVictory(this.modalLayer),
    };
    modalMap[activeModal]?.();

    if (sameModal && activeModal !== 'settings' && savedScroll > 0) {
      const nextScrollEl = this.modalLayer.querySelector<HTMLElement>('.modal-body');
      if (nextScrollEl) nextScrollEl.scrollTop = savedScroll;
    }
    this.lastRenderedModal = activeModal;
  }

  private spawnCombatPopup(wx: number, wy: number, wz: number, text: string, tone: 'damage' | 'crit' | 'heal' | 'status'): void {
    const p = new THREE.Vector3(wx, wy, wz).project(this.sceneMgr.camera);
    const el = document.createElement('div');
    el.className = `combat-float-popup tone-${tone}`;
    el.textContent = text;
    el.style.left = `${(p.x * 0.5 + 0.5) * window.innerWidth}px`;
    el.style.top = `${(-p.y * 0.5 + 0.5) * window.innerHeight}px`;
    this.popupLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 1150);
  }

  private showBanter(speaker: string, text: string): void {
    if (this.timers.banter) window.clearTimeout(this.timers.banter);
    const title = speaker && speaker !== 'undefined' ? speaker : 'Party Banter';
    const body = (text || '').replace(/\bundefined:\s*/g, '');
    this.banterLayer.innerHTML = `<div class="panel banter-ribbon ui-interactive" id="banter-dismiss-box" title="Tap to dismiss">
      <div class="banter-header">
        <strong style="color:var(--accent)">🔥 ${title}</strong>
        <button class="banter-close-btn" id="banter-close-btn" aria-label="Close">✕</button>
      </div>
      <div class="font-story banter-body">${body}</div>
    </div>`;
    const dismiss = () => { if (this.timers.banter) window.clearTimeout(this.timers.banter); this.timers.banter = 0; this.banterLayer.innerHTML = ''; };
    this.banterLayer.querySelector('#banter-close-btn')?.addEventListener('click', (e) => { e.stopPropagation(); dismiss(); });
    this.banterLayer.querySelector('#banter-dismiss-box')?.addEventListener('click', dismiss);
    this.timers.banter = window.setTimeout(dismiss, 6200);
  }

  private flashAutosave(): void {
    if (this.timers.autosave) window.clearTimeout(this.timers.autosave);
    this.autosaveBadge.style.display = 'block';
    this.timers.autosave = window.setTimeout(() => { this.autosaveBadge.style.display = 'none'; this.timers.autosave = 0; }, 1800);
  }

  private showCombatCallout(text: string, tone: 'hero' | 'enemy' | 'heal' | 'turn'): void {
    if (this.timers.callout) window.clearTimeout(this.timers.callout);
    this.calloutLayer.innerHTML = `<div class="panel combat-callout-pill callout-${tone}">${text}</div>`;
    this.timers.callout = window.setTimeout(() => { this.calloutLayer.innerHTML = ''; this.timers.callout = 0; }, 2600);
  }

  private showToast(text: string): void {
    if (this.timers.toast) window.clearTimeout(this.timers.toast);
    this.toastLayer.innerHTML = `<div class="panel toast-banner ui-interactive" id="toast-dismiss-pill" title="Tap to dismiss">${text}</div>`;
    const dismiss = () => { if (this.timers.toast) window.clearTimeout(this.timers.toast); this.timers.toast = 0; this.toastLayer.innerHTML = ''; };
    this.toastLayer.querySelector('#toast-dismiss-pill')?.addEventListener('click', dismiss);
    this.timers.toast = window.setTimeout(dismiss, 3600);
  }
}
