import * as THREE from 'three';
import { eventBus } from '../core/eventBus';
import { gameStore, isWindowPanel } from '../core/gameState';
import { getLang, localizeDom, trText } from '../core/i18n';
import type { WindowPanelId } from '../core/types';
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
import { WorkspaceLayoutManager } from './WorkspaceLayout';
function makeLayer(root: HTMLElement, className?: string, hidden = false): HTMLDivElement {
  const el = document.createElement('div');
  if (className) el.className = className;
  if (hidden) el.style.display = 'none';
  root.appendChild(el);
  return el;
}
export class UIManager {
  private readonly sceneMgr: SceneManager; private readonly combatCtrl: CombatController; private readonly explorationCtrl: ExplorationController;
  private readonly primaryLayer: HTMLDivElement; private readonly nameplateLayer: HTMLDivElement;
  private readonly modalLayer: HTMLDivElement; private readonly notifStackLayer: HTMLDivElement;
  private readonly autosaveBadge: HTMLDivElement; private readonly popupLayer: HTMLDivElement;
  private readonly calloutLayer: HTMLDivElement; private readonly tooltipEl: HTMLDivElement;
  private readonly partySelectView = new PartySelectView(); private readonly hudView: HudView;
  private readonly workspace: WorkspaceLayoutManager;
  private readonly dialogueView = new DialogueView(); private readonly modalsView = new ModalsView();
  private readonly settingsView = new SettingsView(); private timers = { callout: 0, autosave: 0 };
  private notifTimers = new Map<HTMLElement, number>(); private hintPillEl: HTMLDivElement | null = null;
  private lastNameplateMs = 0; private lastMapSyncMs = 0; private lastMapHeroKey = '';
  private nameplateEls = new Map<string, { el: HTMLDivElement; sig: string }>();
  constructor(root: HTMLElement, combatCtrl: CombatController, explorationCtrl: ExplorationController, streamer: WorldStreamer, sceneMgr: SceneManager) {
    this.sceneMgr = sceneMgr; this.combatCtrl = combatCtrl; this.explorationCtrl = explorationCtrl;
    this.nameplateLayer = makeLayer(root, 'combat-nameplate-layer'); this.primaryLayer = makeLayer(root);
    this.popupLayer = makeLayer(root, 'combat-popup-layer'); this.calloutLayer = makeLayer(root);
    this.workspace = new WorkspaceLayoutManager(root);
    this.hudView = new HudView(combatCtrl, explorationCtrl, streamer, this.workspace);
    this.modalLayer = makeLayer(root); this.notifStackLayer = makeLayer(root, 'center-notif-stack');
    this.autosaveBadge = makeLayer(root, 'panel autosave-pill', true); this.autosaveBadge.textContent = '💾 Saved';
    this.tooltipEl = makeLayer(root, 'panel world-hover-tooltip', true);
    eventBus.on('state:changed', () => this.render());
    eventBus.on('mode:changed', ({ mode }) => { if (mode === 'exploration') window.setTimeout(() => armoryPreview3D.prewarmParty(gameStore.state.party, gameStore.state.temperedLevels), 150); });
    eventBus.on('toast', ({ text }) => this.showToast(text));
    eventBus.on('autosave:flash', () => this.flashAutosave());
    eventBus.on('banter:show', ({ speaker, text }) => this.showBanter(speaker, text));
    eventBus.on('combat:popup', ({ worldX, worldY, worldZ, text, tone }) => this.spawnCombatPopup(worldX, worldY, worldZ, text, tone));
    eventBus.on('combat:callout', ({ text, tone }) => this.showCombatCallout(text, tone ?? 'hero'));
    eventBus.on('journal:openBook', ({ bookId }) => { this.modalsView.openJournalBook(bookId); gameStore.openWindow('journal'); });
    eventBus.on('journal:openTribunal', () => { this.modalsView.openJournalTribunal(); gameStore.openWindow('journal'); });
    eventBus.on('time:changed', () => { if (gameStore.state.mode === 'exploration') this.render(); });
    eventBus.on('journal:openQuests', ({ questIds, newlyAdded, sourceLabel }) => { this.modalsView.openJournalQuests(questIds, newlyAdded, sourceLabel); gameStore.openWindow('journal'); });
    window.addEventListener('keydown', (e) => this.handleKeydown(e));
    this.render();
  }
  private handleKeydown(e: KeyboardEvent): void {
    const st = gameStore.state;
    if (e.key === 'Escape') {
      if ((e.target as HTMLElement | null)?.matches?.('input,textarea,select')) { (e.target as HTMLElement).blur(); return; }
      if (gameStore.closeTopEscapeTarget()) return;
      if (st.mode === 'dialogue') eventBus.emit('dialogue:close');
      return;
    }
    if (st.mode === 'party_select' || st.mode === 'dialogue' || (e.target as HTMLElement | null)?.matches?.('input,textarea,select')) return;
    const k = e.key.toLowerCase(), modalMap: Record<string, 'bag' | 'journal' | 'map'> = { b: 'bag', i: 'bag', j: 'journal', m: 'map' };
    if (st.activeModal === 'loot' && (k === ' ' || k === 'e')) { e.preventDefault(); audioSystem.playSfx('coin'); gameStore.takeAllLoot(); return; }
    if (modalMap[k]) { gameStore.setModal(modalMap[k]); return; }
    if (gameStore.isWorldInputBlocked()) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (st.mode === 'combat') this.combatCtrl.cycleReadyHero(); else gameStore.selectHero((st.selectedHeroIndex + 1) % st.party.length);
    } else if (k === ' ') { e.preventDefault(); eventBus.emit(st.mode === 'combat' ? 'combat:endTurn' : 'camera:focusHero'); }
    else if (k === 'enter' && st.mode === 'combat') eventBus.emit('combat:endTurn');
    else if (k === 'f' && st.mode === 'combat' && st.combat) {
      const hero = st.party[st.combat.activeHeroIndex], freeAb = hero ? getHeroFreeAbility(hero) : null;
      if (freeAb) { eventBus.emit('combat:selectAbility', { abilityId: freeAb.id }); }
    } else if (k >= '1' && k <= '4') {
      const idx = Number(k) - 1;
      if (st.mode === 'combat' && st.combat) {
        const hero = st.party[st.combat.activeHeroIndex], ab = hero ? getActiveHeroAbilities(hero)[idx] : undefined;
        if (ab) { eventBus.emit('combat:selectAbility', { abilityId: ab.id }); }
      } else if (idx < st.party.length) gameStore.selectHero(idx);
    }
  }
  public setHoverTooltip(text: string | null, clientX: number, clientY: number): void {
    if (!text) { this.tooltipEl.style.display = 'none'; this.tooltipEl.textContent = ''; return; }
    this.tooltipEl.textContent = trText(text); this.tooltipEl.style.display = 'block';
    const w = this.tooltipEl.offsetWidth || 260;
    this.tooltipEl.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 14, clientX + 14))}px`;
    this.tooltipEl.style.top = `${Math.max(12, clientY - 34)}px`;
  }
  public updateCombatNameplates(nowMs: number): void {
    if (gameStore.isWindowOpen('map') && nowMs - this.lastMapSyncMs >= 160) {
      const lead = gameStore.state.party[0], key = lead ? `${gameStore.state.zone}:${Math.round(lead.gridX * 2)},${Math.round(lead.gridZ * 2)}` : '';
      if (key && key !== this.lastMapHeroKey) {
        this.lastMapHeroKey = key; this.lastMapSyncMs = nowMs;
        this.modalsView.refreshWorldMapLive(this.workspace.getOrCreateWindow('map'));
      }
    }
    if (gameStore.state.mode !== 'combat' || !gameStore.state.combat?.active) {
      if (this.nameplateEls.size > 0) { this.nameplateLayer.innerHTML = ''; this.nameplateEls.clear(); }
      return;
    }
    if (nowMs - this.lastNameplateMs < 50) return;
    this.lastNameplateMs = nowMs;
    const badges = this.combatCtrl.getUnitScreenBadges(), seen = new Set<string>();
    const topEl = this.primaryLayer.querySelector<HTMLElement>('.combat-top'), botEl = this.primaryLayer.querySelector<HTMLElement>('.combat-bottom');
    const minSafeY = topEl ? topEl.getBoundingClientRect().bottom + 26 : 56, maxSafeY = botEl ? botEl.getBoundingClientRect().top - 6 : window.innerHeight - 120;
    for (const b of badges) {
      seen.add(b.uid);
      let entry = this.nameplateEls.get(b.uid);
      const pct = Math.max(0, Math.min(100, Math.round((b.hp / b.maxHp) * 100))), barCol = b.isHero ? b.bandColor || '#10b981' : '#ef4444';
      const sig = `${getLang()}|${b.hp}|${b.maxHp}|${barCol}|${b.intentText || ''}|${b.statusesHtml || ''}`;
      if (!entry) {
        const el = document.createElement('div');
        el.className = `combat-unit-plate ${b.isHero ? 'plate-hero' : 'plate-enemy'}`;
        Object.assign(el.style, { left: '0px', top: '0px', willChange: 'transform' });
        this.nameplateLayer.appendChild(el); entry = { el, sig: '' }; this.nameplateEls.set(b.uid, entry);
      }
      if (entry.sig !== sig) {
        entry.sig = sig;
        const sub = b.intentText || b.statusesHtml ? `<div style="font-size:9.5px;margin-top:2px;display:flex;gap:4px;justify-content:space-between;white-space:nowrap">${b.intentText ? `<span style="color:#fca5a5">${trText(b.intentText)}</span>` : ''}${b.statusesHtml ? `<span>${b.statusesHtml}</span>` : ''}</div>` : '';
        entry.el.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:10px;font-weight:700"><span>${trText(b.name)}</span><span>${b.hp}/${b.maxHp}</span></div><div class="hp-bar-track hp-bar-banded" style="height:4px;margin-top:2px"><div class="hp-bar-fill" style="width:${pct}%;background:${barCol}"></div><i class="hp-notch" style="left:33.3%"></i><i class="hp-notch" style="left:66.6%"></i></div>${sub}`;
        localizeDom(entry.el);
      }
      if (b.visible && b.screenY >= minSafeY && b.screenY <= maxSafeY) {
        entry.el.style.display = 'block'; entry.el.style.transform = `translate3d(${Math.round(b.screenX)}px,${Math.round(b.screenY)}px,0) translate(-50%,-100%)`;
      } else entry.el.style.display = 'none';
    }
    for (const [uid, entry] of this.nameplateEls) if (!seen.has(uid)) { entry.el.remove(); this.nameplateEls.delete(uid); }
  }
  public render(): void {
    const { mode, activeModal, openWindows } = gameStore.state, lang = getLang();
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.title = trText('Montaillou: The Seven Hearths — 3D Tabletop RPG', lang);
    }
    this.autosaveBadge.textContent = trText('💾 Saved', lang);
    if (mode !== 'combat') { this.nameplateLayer.innerHTML = ''; this.calloutLayer.innerHTML = ''; }
    if (mode === 'party_select') this.partySelectView.render(this.primaryLayer);
    else if (mode === 'exploration') this.hudView.renderExploration(this.primaryLayer);
    else if (mode === 'combat') this.hudView.renderCombat(this.primaryLayer);
    else if (mode === 'dialogue') this.dialogueView.render(this.primaryLayer);
    const visibleWins: WindowPanelId[] = mode === 'party_select' ? openWindows.filter((w) => w === 'settings') : openWindows;
    if (!visibleWins.includes('settings')) this.settingsView.unmount();
    if (!visibleWins.includes('bag')) armoryPreview3D.unmount();
    if (!visibleWins.includes('shop')) this.modalsView.resetShopSession();
    if (!visibleWins.includes('journal')) this.modalsView.resetQuestSpotlight();
    const blockingModal = activeModal !== 'none' && !isWindowPanel(activeModal) ? activeModal : 'none';
    const winRenderers: Record<WindowPanelId, (c: HTMLElement) => void> = {
      settings: (c) => this.settingsView.render(c), bag: (c) => this.modalsView.renderBag(c),
      loot: (c) => this.modalsView.renderLoot(c), journal: (c) => this.modalsView.renderJournal(c),
      map: (c) => this.modalsView.renderWorldMap(c), shop: (c) => this.modalsView.renderShop(c),
      camp: (c) => this.modalsView.renderCamp(c, () => this.explorationCtrl.tryTriggerContextualBanter(undefined, true)),
    };
    const scrollSels = ['.modal-body', '.rpg-satchel-pane', '.rpg-loadout-pane', '.loot-container-pane'];
    for (const id of visibleWins) {
      const contentEl = this.workspace.getOrCreateWindow(id);
      if (this.workspace.isInteractingWindow(id)) continue;
      if (id === 'journal' && document.activeElement instanceof HTMLElement && contentEl.contains(document.activeElement) && document.activeElement.matches('textarea[data-quest-note]')) continue;
      const savedScrolls = id !== 'settings' ? scrollSels.map((s) => contentEl.querySelector<HTMLElement>(s)?.scrollTop ?? 0) : [];
      winRenderers[id](contentEl);
      if (id !== 'settings') scrollSels.forEach((s, i) => { if (savedScrolls[i] > 0) { const el = contentEl.querySelector<HTMLElement>(s); if (el) el.scrollTop = savedScrolls[i]; } });
    }
    this.workspace.syncWindows(visibleWins, blockingModal !== 'none');
    const blockMap: Record<string, () => void> = {
      none: () => { this.modalLayer.innerHTML = ''; }, well: () => this.modalsView.renderWell(this.modalLayer),
      poi: () => this.modalsView.renderPoi(this.modalLayer),
      blessing: () => this.modalsView.renderHearthBlessing(this.modalLayer),
      combat_victory: () => this.modalsView.renderCombatVictory(this.modalLayer),
      victory: () => this.modalsView.renderVictory(this.modalLayer),
    };
    blockMap[blockingModal]?.();
    this.workspace.applyNotificationPlacement(this.notifStackLayer, mode, activeModal);
    const wantHint = mode === 'exploration' && !gameStore.isWorldInputBlocked() && activeModal !== 'poi' && activeModal !== 'well' && !gameStore.state.dismissedControlsHint;
    if (wantHint && !this.hintPillEl) {
      const el = document.createElement('div');
      el.className = 'panel controls-hint-pill ui-interactive'; el.id = 'controls-hint-pill';
      el.innerHTML = '<span>🧭 Click ground/party/NPCs • Arrow Keys / Middle-Drag to rotate • WASD / Shift+Drag to pan • Scroll to zoom</span><button class="btn btn-sm" id="dismiss-hint-btn" style="padding:2px 7px;font-size:11px" aria-label="Dismiss controls hint">✕</button>';
      el.querySelector('#dismiss-hint-btn')?.addEventListener('click', () => { gameStore.state.dismissedControlsHint = true; const h = this.hintPillEl; this.hintPillEl = null; if (h) this.removeNotifEl(h); });
      this.hintPillEl = el; this.notifStackLayer.prepend(el);
    } else if (!wantHint && this.hintPillEl) { const h = this.hintPillEl; this.hintPillEl = null; this.removeNotifEl(h); }
    localizeDom(this.notifStackLayer, lang);
  }
  private removeNotifEl(el: HTMLDivElement): void {
    const tid = this.notifTimers.get(el);
    if (tid) { window.clearTimeout(tid); this.notifTimers.delete(el); }
    if (!el.isConnected) return;
    const beforeTop = new Map<HTMLElement, number>();
    for (const child of Array.from(this.notifStackLayer.children) as HTMLElement[]) if (child !== el) beforeTop.set(child, child.getBoundingClientRect().top);
    el.remove();
    for (const [child, oldTop] of beforeTop) {
      const prevFlip = Number(child.dataset.flipTid || 0);
      if (prevFlip) { window.clearTimeout(prevFlip); delete child.dataset.flipTid; }
      child.style.transition = 'none'; child.style.transform = '';
      const dy = oldTop - child.getBoundingClientRect().top;
      if (Math.abs(dy) > 0.5) {
        child.style.transform = `translateY(${dy}px)`; void child.offsetHeight;
        child.style.transition = 'transform 0.18s cubic-bezier(0.22, 1, 0.36, 1)'; child.style.transform = 'translateY(0px)';
        child.dataset.flipTid = String(window.setTimeout(() => { child.style.transition = ''; child.style.transform = ''; delete child.dataset.flipTid; }, 220));
      }
    }
  }
  private pushNotifEl(el: HTMLDivElement, ttlMs: number): void {
    const transients = (Array.from(this.notifStackLayer.children) as HTMLDivElement[]).filter((c) => c !== this.hintPillEl);
    if (transients.length >= 6) this.removeNotifEl(transients[0]);
    this.notifStackLayer.appendChild(el);
    this.notifTimers.set(el, window.setTimeout(() => this.removeNotifEl(el), ttlMs));
  }
  private spawnCombatPopup(wx: number, wy: number, wz: number, text: string, tone: 'damage' | 'crit' | 'heal' | 'status'): void {
    const p = new THREE.Vector3(wx, wy, wz).project(this.sceneMgr.camera), el = document.createElement('div');
    el.className = `combat-float-popup tone-${tone}`; el.textContent = trText(text);
    el.style.left = `${(p.x * 0.5 + 0.5) * window.innerWidth}px`; el.style.top = `${(-p.y * 0.5 + 0.5) * window.innerHeight}px`;
    this.popupLayer.appendChild(el); window.setTimeout(() => el.remove(), 1150);
  }
  private showBanter(speaker: string, text: string): void {
    const title = trText(speaker && speaker !== 'undefined' ? speaker : 'Party Banter'), body = trText((text || '').replace(/\bundefined:\s*/g, ''));
    const el = document.createElement('div');
    el.className = 'panel banter-ribbon ui-interactive'; el.title = trText('Tap to dismiss');
    el.innerHTML = `<div class="banter-header"><strong style="color:var(--accent)" data-no-i18n="1">🔥 ${title}</strong><button class="banter-close-btn" aria-label="Close">✕</button></div><div class="font-story banter-body" data-no-i18n="1">${body}</div>`;
    el.querySelector('.banter-close-btn')?.addEventListener('click', (e) => { e.stopPropagation(); this.removeNotifEl(el); });
    el.addEventListener('click', () => this.removeNotifEl(el));
    this.pushNotifEl(el, 6400);
  }
  private flashAutosave(): void {
    if (this.timers.autosave) window.clearTimeout(this.timers.autosave);
    this.autosaveBadge.style.display = 'block';
    this.timers.autosave = window.setTimeout(() => { this.autosaveBadge.style.display = 'none'; this.timers.autosave = 0; }, 1800);
  }
  private showCombatCallout(text: string, tone: 'hero' | 'enemy' | 'heal' | 'turn'): void {
    if (this.timers.callout) window.clearTimeout(this.timers.callout);
    this.calloutLayer.innerHTML = `<div class="panel combat-callout-pill callout-${tone}">${trText(text)}</div>`;
    this.timers.callout = window.setTimeout(() => { this.calloutLayer.innerHTML = ''; this.timers.callout = 0; }, 2600);
  }
  private showToast(text: string): void {
    const el = document.createElement('div');
    el.className = 'panel toast-banner ui-interactive'; el.title = trText('Click to dismiss');
    el.innerHTML = `<span data-no-i18n="1">${trText(text)}</span><button class="banter-close-btn" aria-label="Close">✕</button>`;
    el.querySelector('.banter-close-btn')?.addEventListener('click', (e) => { e.stopPropagation(); this.removeNotifEl(el); });
    el.addEventListener('click', () => this.removeNotifEl(el));
    this.pushNotifEl(el, 3800);
  }
}