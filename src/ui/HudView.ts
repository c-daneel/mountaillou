import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore, getXpForNextLevel } from '../core/gameState';
import { localizeDom, trQuest } from '../core/i18n';
import { getActiveHeroAbilities, getHeroBand, getHeroFreeAbility, HERO_CLASSES } from '../data/classes';
import { ITEM_REGISTRY } from '../data/items';
import { formatTimeOfDay, getSuspicionTier } from '../data/professions';
import { getRegionConfig } from '../data/regions';
import type { CombatController } from '../engine/CombatController';
import type { ExplorationController } from '../engine/ExplorationController';
import { getInteriorMeta, isInteriorZone } from '../engine/InteriorZones';
import type { WorldStreamer } from '../engine/WorldStreamer';
import { audioSystem } from '../systems/AudioSystem';
import { questSystem } from '../systems/QuestSystem';
import { statusSystem } from '../systems/StatusSystem';
import { renderInlineItemThumb } from './itemIcon';
import { shortItemName, shortUnitName } from './nameFormat';
import { HUD_DOCK_ZONES, type WorkspaceLayoutManager } from './WorkspaceLayout';
import type { HudDockSlot, HudGroupId } from '../core/types';

const shortHero = (name: string) => shortUnitName(name, true);
const onClick = (root: HTMLElement, sel: string, fn: (el: HTMLElement) => void) =>
  root.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', () => fn(el)));
const toggleCameraFollow = () => {
  const next = !gameStore.state.settings.cameraFollowOnMove;
  gameStore.updateSettings({ cameraFollowOnMove: next });
  gameStore.notifyToast(next ? '🎯 Recenter Camera on Move: ON' : '🔓 Free Camera: Move won’t recenter camera', 'info');
};

export class HudView {
  private mobileMenuOpen = false; private mobileCombatTab: 'skills' | 'items' | 'party' = 'skills';
  private mobileBoardPeek = false; private mobileFoesOpen = false;
  constructor(private readonly combatCtrl: CombatController, private readonly explorationCtrl: ExplorationController, private readonly streamer: WorldStreamer, private readonly workspace: WorkspaceLayoutManager) {}
  public closeMobileMenu(): void { this.mobileMenuOpen = false; }

  public renderExploration(container: HTMLElement): void {
    if (this.workspace.isDraggingHud()) return;
    const state = gameStore.state, data = getCachedGameData();
    const region = data?.world.regions.find((r) => r.id === state.currentRegionId), regionCfg = getRegionConfig(state.currentRegionId);
    const interior = data && isInteriorZone(state.zone) ? getInteriorMeta(state.zone, data.world) : null;
    const activeQuestId = Object.keys(state.questProgress).find((id) => state.questProgress[id].status === 'active');
    const activeQuestRaw = questSystem.getAllQuests().find((q) => q.id === activeQuestId);
    const activeQuest = activeQuestRaw ? trQuest(activeQuestRaw) : undefined;
    const escHud = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const questLead = (() => {
      if (!activeQuestRaw || !activeQuest) return '';
      const note = (state.questNotes[activeQuestRaw.id] || '').trim();
      if (note) { const ln = note.split(/\r?\n/)[0]; return `✒️ ${escHud(ln.length > 72 ? `${ln.slice(0, 71).trimEnd()}…` : ln)}`; }
      const recalls = questSystem.getQuestRecalls(activeQuestRaw.id), last = recalls[recalls.length - 1];
      if (last?.lines.length) {
        const clean = last.lines[last.lines.length - 1].replace(/^\*[^*]+\*\s*/, '').replace(/^["“]|["”]$/g, '');
        return `💬 ${escHud(last.speaker)}: ${escHud(clean.length > 58 ? `${clean.slice(0, 56).trimEnd()}…` : clean)}`;
      }
      return escHud(activeQuest.region);
    })();
    const track = audioSystem.getCurrentTrack();
    const timeInfo = formatTimeOfDay(state.timeOfDayHours);
    const disguised = state.party.some((h) => ITEM_REGISTRY[h.armorId]?.passiveId === 'yellow_cross_disguise');
    const suspTier = getSuspicionTier(state.inquisitionSuspicion, disguised);
    const openSet = new Set(state.openWindows);
    const partyHtml = state.party.map((h, i) => {
      const pct = Math.max(0, Math.min(100, Math.round((h.hp / h.maxHp) * 100))), band = getHeroBand(h.hp, h.maxHp, h.classId);
      const xpNext = getXpForNextLevel(h.level), xpPct = h.level >= 5 ? 100 : Math.max(0, Math.min(100, Math.round((h.xp / Math.max(1, xpNext)) * 100)));
      const xpTip = h.level >= 5 ? `Lv${h.level} (MAX)` : `Lv${h.level} • ${h.xp}/${xpNext} XP`;
      return `<div class="panel party-chip ${i === state.selectedHeroIndex ? 'active' : ''}" data-party-idx="${i}" title="${xpTip} • ${band.summary}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:4px"><span style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${HERO_CLASSES[h.classId].portraitEmoji} ${shortHero(h.name)}${h.wellFed ? '🍖' : ''}</span><span class="party-chip-lvl" title="${xpTip}"><b>Lv${h.level}</b><span class="party-chip-xp-track"><i class="party-chip-xp-fill" style="width:${xpPct}%"></i></span></span></div>
        <div class="hp-bar-track hp-bar-banded"><div class="hp-bar-fill" style="width:${pct}%;background:${band.badgeColor}"></div><i class="hp-notch" style="left:33.3%"></i><i class="hp-notch" style="left:66.6%"></i></div><div class="party-chip-meta"><span>${h.hp}/${h.maxHp}</span><span class="party-chip-vigor" style="color:${band.badgeColor};font-weight:700">${band.label}</span></div></div>`;
    }).join('');
    const wrapWidget = (id: HudGroupId, inner: string, extraCls = '') => {
      const place = state.settings.uiLayout.hud[id];
      const freeStyle = place?.zone === 'free' ? ` style="position:fixed;left:${Math.round((place.xPct ?? 0.5) * 1000) / 10}%;top:${Math.round((place.yPct ?? 0.5) * 1000) / 10}%"` : '';
      return `<div class="hud-widget ${extraCls} ui-interactive" data-hud-group="${id}"${freeStyle}><button type="button" class="hud-drag-grip" data-hud-grip="${id}" title="Drag to move or click to dock">⋮⋮</button>${inner}</div>`;
    };
    const widgets: Array<[HudGroupId, string]> = [
      ['region', wrapWidget('region', `<div style="display:flex;align-items:center;gap:6px"><div class="panel region-pill" id="hud-region-btn" title="Open World Map (M)">
        <div class="region-name font-display">${interior ? interior.name : region?.name ?? 'Montaillou'}</div>
        <div class="region-meta">${interior ? `Inside • ${region?.name ?? interior.parentRegion}` : regionCfg.dangerLevel} • Hearths ${state.cleansedHearths.length}/7 • 💰 ${state.gold}g</div></div>
        ${interior ? '<button class="btn btn-sm btn-primary" id="hud-exit-interior-btn" title="Step back outside">🚪 Exit</button>' : ''}</div>`)],
      ['quest', activeQuest ? wrapWidget('quest', `<div class="panel quest-tracker-box" id="hud-quest-box" title="Open Journal (J)">
        <div style="font-size:10px;text-transform:uppercase;color:var(--accent);font-weight:700">Active Quest</div>
        <div style="font-size:12.5px;font-weight:700;margin-top:2px" data-no-i18n="1">${activeQuest.title}</div>
        <div style="font-size:11px;color:var(--text-secondary);margin-top:2px;line-height:1.3" data-no-i18n="1">${questLead}</div></div>`)
        : (state.hudEditMode ? wrapWidget('quest', '<div class="panel quest-tracker-box" id="hud-quest-box"><div style="font-size:10px;text-transform:uppercase;color:var(--accent);font-weight:700">Active Quest</div><div style="font-size:11px;color:var(--text-muted)">No active quest</div></div>') : '')],
      ['status', wrapWidget('status', `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <button class="btn btn-sm ${openSet.has('camp') ? 'btn-primary' : ''}" id="hud-time-btn" title="${timeInfo.label}${timeInfo.curfew ? ' — Market stalls shuttered; secret foganhos active' : ''} (Click for Camp & Time)">${timeInfo.icon} ${timeInfo.clock}</button>
        <button class="btn btn-sm" id="hud-susp-btn" title="Inquisition Suspicion: ${suspTier.label} — ${suspTier.desc} (Click for Tribunal & Ostals)" style="border-color:${suspTier.color};color:${suspTier.color}">⚖️ ${state.inquisitionSuspicion}%</button>
        <button class="btn btn-sm ${openSet.has('map') ? 'btn-primary' : ''}" id="hud-map-btn" title="Open World Map (M)" aria-label="Open World Map">🗺️</button>
        <button class="btn btn-sm" id="hud-focus-btn" title="Center Camera on Party (Space)" aria-label="Center Camera on Party">🧭</button>
        <button class="btn btn-sm ${state.settings.cameraFollowOnMove ? 'btn-primary' : ''}" id="hud-cam-follow-btn" title="Recenter Camera on Move: ${state.settings.cameraFollowOnMove ? 'ON' : 'OFF'} (Click to toggle)" aria-label="Toggle Recenter Camera on Move" aria-pressed="${state.settings.cameraFollowOnMove ? 'true' : 'false'}">${state.settings.cameraFollowOnMove ? '🎯' : '🔓'}</button>
        <button class="btn btn-sm" id="hud-save-btn" title="Save Chronicle">💾</button>
        <button class="btn btn-sm" id="hud-mute-btn" title="${track ? `Now Playing: ${track.title}` : 'Toggle Music'}">${state.settings.musicMuted ? '🔇' : '🎵'}</button>
        <button class="btn btn-sm ${state.hudEditMode ? 'btn-primary' : ''}" id="hud-layout-edit-btn" title="Customize HUD & Notification Layout" aria-label="Edit HUD Layout">📐</button></div>`)],
      ['party', wrapWidget('party', `<div class="party-strip">${partyHtml}</div>`)],
      ['actions', wrapWidget('actions', `<div class="panel desktop-action-dock">
        <button class="btn btn-sm ${openSet.has('bag') ? 'btn-primary' : ''}" data-open-modal="bag" title="Bag & Party (I / B)">🎒 Bag</button>
        <button class="btn btn-sm ${openSet.has('journal') ? 'btn-primary' : ''}" data-open-modal="journal" title="Journal & Codex (J)">📜 Journal</button>
        <button class="btn btn-sm ${openSet.has('map') ? 'btn-primary' : ''}" data-open-modal="map" title="World Map (M)">🗺️ Map</button>
        <button class="btn btn-sm" id="desk-skirmish-btn" title="Start Nearest Skirmish">⚔️ Fight</button>
        <button class="btn btn-sm ${openSet.has('camp') ? 'btn-primary' : ''}" id="desk-camp-btn" title="Rest at Camp & Campfire Banter">🔥 Rest</button>
        <button class="btn btn-sm ${openSet.has('settings') ? 'btn-primary' : ''}" data-open-modal="settings" title="Settings & Themes">⚙️ Settings</button></div>`)],
    ];
    const zoneBuckets = Object.fromEntries(HUD_DOCK_ZONES.map((z) => [z, [] as string[]])) as Record<HudDockSlot, string[]>;
    const freeItems: string[] = [];
    for (const [id, html] of widgets) {
      if (!html) continue;
      const z = state.settings.uiLayout.hud[id]?.zone ?? 'top-left';
      if (z === 'free') freeItems.push(html); else (zoneBuckets[z] ?? zoneBuckets['top-left']).push(html);
    }
    const mobileMenuHtml = `<div class="mobile-menu-wrap ui-interactive">${this.mobileMenuOpen ? `<div class="panel mobile-menu-popover" id="mobile-menu-popover">
      <button class="btn" data-open-modal="bag">🎒 Party & Bag</button><button class="btn" data-open-modal="journal">📜 Journal, Bestiary & Books</button><button class="btn" data-open-modal="map">🗺️ World Map & Travel</button>
      <button class="btn" id="mob-skirmish-btn">⚔️ Engage Nearby Foe</button><button class="btn" id="mob-camp-btn">🔥 Camp & Rest</button><button class="btn" id="mob-save-btn">💾 Save Chronicle</button><button class="btn btn-primary" data-open-modal="settings">⚙️ Settings & Themes</button></div>` : ''}
      <button class="btn btn-primary mobile-menu-trigger" id="mobile-menu-toggle" aria-expanded="${this.mobileMenuOpen ? 'true' : 'false'}">${this.mobileMenuOpen ? '✕' : '☰ Menu'}</button></div>`;
    zoneBuckets['bottom-right'].push(mobileMenuHtml);
    const editBannerHtml = state.hudEditMode ? `<div class="panel hud-edit-banner ui-interactive" id="hud-edit-banner"><span>📐 <strong>HUD Layout Mode</strong> — Drag any block or click ⋮⋮ to dock (including 🔔 Notifications)</span>
      <div style="display:flex;gap:5px;flex-wrap:wrap"><button class="btn btn-sm" id="hud-edit-test-notif-btn">🔔 Test Popup</button><button class="btn btn-sm" id="hud-edit-reset-btn">↺ Reset All</button><button class="btn btn-sm btn-primary" id="hud-edit-done-btn">✓ Done</button></div></div>` : '';
    container.innerHTML = `<div class="hud-grid-root ${state.hudEditMode ? 'hud-edit-active' : ''}">${HUD_DOCK_ZONES.map((z) => `<div class="hud-dock-zone" data-hud-zone="${z}">${zoneBuckets[z].join('')}</div>`).join('')}<div class="hud-free-layer">${freeItems.join('')}</div>${editBannerHtml}</div>`;
    container.querySelectorAll<HTMLElement>('.hud-widget[data-hud-group]').forEach((el) => this.workspace.bindHudWidgetDrag(el, el.dataset.hudGroup as HudGroupId));
    onClick(container, '#hud-exit-interior-btn', () => { if (!interior) return; gameStore.setZone('overworld', interior.exitX, interior.exitZ, interior.parentRegion); gameStore.notifyToast('Stepped back outside.', 'info'); });
    onClick(container, '#hud-region-btn, #hud-map-btn', () => { gameStore.setModal('map'); });
    onClick(container, '#hud-time-btn', () => { gameStore.setModal('camp'); });
    onClick(container, '#hud-susp-btn', () => { eventBus.emit('journal:openTribunal'); });
    onClick(container, '#hud-quest-box', () => { gameStore.setModal('journal'); });
    onClick(container, '#hud-focus-btn', () => { eventBus.emit('camera:focusHero'); });
    onClick(container, '#hud-cam-follow-btn', toggleCameraFollow);
    onClick(container, '#hud-save-btn, #mob-save-btn', () => { this.mobileMenuOpen = false; audioSystem.playSfx('hearth'); gameStore.save(); });
    onClick(container, '#hud-mute-btn', () => gameStore.toggleMusicMute());
    onClick(container, '#hud-layout-edit-btn', () => gameStore.setHudEditMode(!gameStore.state.hudEditMode));
    onClick(container, '#hud-edit-done-btn', () => gameStore.setHudEditMode(false));
    onClick(container, '#hud-edit-reset-btn', () => gameStore.resetUiWorkspaceLayout());
    onClick(container, '#hud-edit-test-notif-btn', () => gameStore.notifyToast('🔔 Notification popup preview — dock anywhere!', 'quest'));
    onClick(container, '[data-party-idx]', (el) => { gameStore.selectHero(Number(el.dataset.partyIdx)); });
    onClick(container, '[data-open-modal]', (el) => { this.mobileMenuOpen = false; gameStore.setModal(el.dataset.openModal as 'bag' | 'journal' | 'map' | 'settings'); });
    onClick(container, '#desk-skirmish-btn, #mob-skirmish-btn', () => {
      this.mobileMenuOpen = false;
      const selIdx = Math.max(0, Math.min(gameStore.state.party.length - 1, gameStore.state.selectedHeroIndex));
      const leader = gameStore.state.party[selIdx] ?? gameStore.state.party[0]; if (!leader) return;
      const near = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, 28);
      if (!near.length) { gameStore.notifyToast('No hostiles nearby. Travel outside towns to skirmish!', 'info'); return; }
      audioSystem.playSfx('sword'); eventBus.emit('combat:start', { enemyInstanceIndices: near.slice(0, 3), regionId: gameStore.state.currentRegionId, initiatorHeroIndex: selIdx, engagedEnemyInstanceIndex: near[0] });
    });
    onClick(container, '#desk-camp-btn, #mob-camp-btn', () => { this.mobileMenuOpen = false; gameStore.setModal('camp'); });
    onClick(container, '#mobile-menu-toggle', () => { this.mobileMenuOpen = !this.mobileMenuOpen; this.renderExploration(container); });
    localizeDom(container);
  }

  public renderCombat(container: HTMLElement): void {
    const combat = gameStore.state.combat; if (!combat) return;
    const activeUnit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0);
    const activeHero = gameStore.state.party[combat.activeHeroIndex], band = activeHero ? getHeroBand(activeHero.hp, activeHero.maxHp, activeHero.classId) : null;
    const allAbilities = activeHero ? getActiveHeroAbilities(activeHero) : [], freeAbility = activeHero ? getHeroFreeAbility(activeHero) : null;
    const hideCd = gameStore.state.settings.hideCooldownAbilities, rechargingCount = allAbilities.filter((ab) => (activeHero?.cooldowns[ab.id] ?? 0) > 0).length;
    const visibleAbilities = hideCd ? allAbilities.filter((ab) => (activeHero?.cooldowns[ab.id] ?? 0) === 0) : allAbilities;
    const enemiesAlive = combat.units.filter((u) => !u.isHero && u.hp > 0);
    const consumables = gameStore.state.inventory.filter((e) => ITEM_REGISTRY[e.itemId]?.slot === 'consumable' && e.qty > 0);
    const throwables = gameStore.state.inventory.filter((e) => ITEM_REGISTRY[e.itemId]?.slot === 'throwable' && e.qty > 0);
    const shoveActive = this.combatCtrl.isShoveMode(), activeHeroShort = activeUnit ? shortHero(activeUnit.name) : '';
    const selAbility = (freeAbility && freeAbility.id === combat.selectedAbilityId ? freeAbility : undefined) ?? allAbilities.find((a) => a.id === combat.selectedAbilityId) ?? allAbilities[0];
    const summary = this.combatCtrl.getCombatTargetSummary(), aliveHeroes = combat.units.filter((u) => u.isHero && u.hp > 0);
    const allHeroesActed = aliveHeroes.length > 0 && aliveHeroes.every((u) => this.combatCtrl.isHeroAttackExhausted(u));
    let promptBanner = combat.log[0] ?? 'Tap a highlighted tile to move or an enemy to strike.';
    let promptTone: 'action' | 'move' | 'done' | 'enemy' = 'move';
    if (combat.turn !== 'party') { promptBanner = summary.actingEnemyName ? `🔴 Enemy Turn — ${shortUnitName(summary.actingEnemyName, false)} is acting…` : '🔴 Enemy Turn — watch foes act…'; promptTone = 'enemy'; }
    else if (combat.autoEndingTurn) { promptBanner = '✓ Party turn complete — passing to foes… (tap any hero to cancel)'; promptTone = 'done'; }
    else if (combat.comboPendingTarget && activeUnit) { promptBanner = `⚡ ${activeHeroShort} moved into strike range — tap a gold-ringed foe to finish ${selAbility?.name ?? 'Combo'}!`; promptTone = 'action'; }
    else if (activeUnit) {
      if (selAbility?.freeAction) {
        const allyFree = selAbility.tacticalTarget === 'ally' || selAbility.kind === 'buff' || selAbility.kind === 'heal';
        promptBanner = allyFree ? `⚡ FREE: Tap a green-ringed ally (or yourself) to cast ${selAbility.name} — keeps your main Attack!`
          : summary.attackTargets > 0 ? `⚡ FREE: Tap a red-ringed foe to cast ${selAbility.name} — keeps your main Attack!` : `⚡ FREE: Move closer first or pick another skill (${selAbility.name} range ${selAbility.range}).`;
        promptTone = 'action';
      } else if (activeUnit.hasActed) {
        const ready = aliveHeroes.filter((u) => !this.combatCtrl.isHeroAttackExhausted(u) && u.uid !== activeUnit.uid);
        if (ready.length) {
          promptBanner = `✓ ${activeHeroShort} finished attacking — advancing to ${shortHero(ready[0].name)}… (click ${activeHeroShort} anytime to move)`; promptTone = 'done';
        } else if (!activeUnit.hasMoved && !statusSystem.has(activeUnit, 'rooted')) {
          promptBanner = `✓ All attacks spent — tap a blue tile / any hero to move, or press Space / End Turn →`; promptTone = 'move';
        } else {
          promptBanner = '✓ Whole party has acted — End Turn →'; promptTone = 'done';
        }
      } else if (shoveActive) { promptBanner = summary.attackTargets > 0 ? '🤲 Tap an orange-ringed adjacent foe to Shove!' : '🤲 No adjacent foe to Shove — move closer or pick a skill.'; promptTone = summary.attackTargets > 0 ? 'action' : 'move'; }
      else if (combat.selectedThrowableId) { promptBanner = `🎯 Tap any amber tile within 5 spaces to hurl ${ITEM_REGISTRY[combat.selectedThrowableId]?.name ?? 'item'}!`; promptTone = 'action'; }
      else if (selAbility && (selAbility.kind === 'heal' || selAbility.kind === 'buff')) { promptBanner = `💚 Tap a green-ringed ally to cast ${selAbility.name}!`; promptTone = 'action'; }
      else if (selAbility?.kind === 'trap') { promptBanner = `🪤 Tap any amber tile within ${selAbility.range} spaces to deploy ${selAbility.name}!`; promptTone = 'action'; }
      else if (summary.attackTargets > 0) {
        const freeReady = !activeUnit.hasUsedFreeAction && freeAbility && (activeHero?.cooldowns[freeAbility.id] ?? 0) === 0;
        promptBanner = `🎯 ${summary.attackTargets} ${summary.attackTargets === 1 ? 'foe' : 'foes'} in range — tap a red-ringed foe for ${selAbility?.name ?? 'Attack'}${freeReady ? ` (or ⚡ ${freeAbility!.name} FREE!)` : '!'}`; promptTone = 'action';
      } else if (summary.comboTiles > 0) {
        const isCombo = selAbility?.kind === 'combo_charge' || selAbility?.kind === 'combo_strafe';
        promptBanner = isCombo ? `⚡ Tap a green tile to rush & strike with ${selAbility?.name ?? 'Combo'} (hover to preview targets)!` : `🟢 Green tiles put a foe in range of ${selAbility?.name ?? 'Attack'} — hover to preview targets!`; promptTone = 'action';
      } else if (!activeUnit.hasMoved && summary.moveTiles > 0) { promptBanner = `👟 Out of range (${selAbility?.range ?? 1} tiles) — tap a blue tile to close in!`; promptTone = 'move'; }
      else { promptBanner = '⚠️ No target in range — switch skill, Guard, or End Turn →'; promptTone = 'done'; }
    }
    const freeBtnHtml = freeAbility && activeHero ? (() => {
      const fCd = activeHero.cooldowns[freeAbility.id] ?? 0, used = Boolean(activeUnit?.hasUsedFreeAction);
      const isSel = !shoveActive && !combat.selectedThrowableId && combat.selectedAbilityId === freeAbility.id;
      const sub = freeAbility.tacticalTarget === 'ally'
        ? [freeAbility.atkMod ? `+${freeAbility.atkMod} ATK` : '', freeAbility.defMod ? `+${freeAbility.defMod} DEF` : '', freeAbility.moveMod ? `+${freeAbility.moveMod} Move` : ''].filter(Boolean).join('/')
        : freeAbility.markQuarry ? '+3 Party Dmg' : freeAbility.dispel ? 'Strip Ward • -3 DEF' : '-3 ATK • Smoke';
      return `<button class="ability-btn free-power-btn ${isSel ? 'selected' : ''}" data-ability-id="${freeAbility.id}" ${fCd > 0 || used || !activeUnit || combat.comboPendingTarget ? 'disabled' : ''} title="${freeAbility.description}">
        <div style="font-size:12px;font-weight:700;display:flex;justify-content:space-between;gap:4px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">⚡ ${freeAbility.name}</span><span class="free-power-badge">${used ? '✓' : fCd > 0 ? `${fCd}t` : 'FREE [F]'}</span></div>
        <div style="font-size:10px;color:var(--text-secondary)">${sub} • Rng ${freeAbility.range}</div></button>`;
    })() : '';
    const disabledAct = !activeUnit || activeUnit.hasActed || combat.turn !== 'party' ? 'disabled' : '';
    const endReadyCls = allHeroesActed && combat.turn === 'party' ? 'end-turn-ready' : '';
    container.innerHTML = `<div class="combat-top">
      <div class="panel combat-banner ui-interactive">
        <div class="combat-top-row"><span class="badge">R${combat.round}</span><strong class="font-display combat-turn-label">${combat.turn === 'party' ? 'Your Turn' : 'Enemy Turn…'}</strong><button class="btn btn-sm mobile-only-inline combat-foes-toggle" id="mob-foes-toggle">💀 ${enemiesAlive.length} ${enemiesAlive.length === 1 ? 'Foe' : 'Foes'} ${this.mobileFoesOpen ? '▴' : '▾'}</button>
          <span class="desktop-only-inline" style="font-size:11.5px;color:var(--text-secondary)">${enemiesAlive.map((e) => `${shortUnitName(e.name, false)} ${e.hp}/${e.maxHp}${e.statuses.length ? ' ' + statusSystem.renderBadgesHtml(e.statuses) : ''}`).join(' · ')}</span></div>
        ${combat.telegraphs.length > 0 ? `<div style="margin-top:4px;font-size:11px;font-weight:700;color:#fca5a5">⚠️ ${combat.telegraphs.map((t) => `${shortUnitName(t.casterName, false)}: ${t.abilityName} — move off red tiles!`).join(' • ')}</div>`
          : `<div class="combat-legend ${this.mobileFoesOpen ? 'mob-expanded' : ''}"><span><i class="dot" style="background:#10b981"></i>Move+Hit</span><span><i class="dot" style="background:#f59e0b"></i>Cover Hit</span><span><i class="dot" style="background:#38bdf8"></i>Move</span><span><i class="dot" style="background:#ef4444"></i>Target</span></div>`}
        ${this.mobileFoesOpen ? `<div class="mobile-foes-drawer">${enemiesAlive.map((e) => `<span class="mobile-foe-chip">${shortUnitName(e.name, false)} <strong>${e.hp}/${e.maxHp}</strong>${e.statuses.length ? ' ' + statusSystem.renderBadgesHtml(e.statuses) : ''}</span>`).join('')}</div>` : ''}
      </div>
      <div class="combat-top-actions">
        <button class="btn btn-sm ui-interactive" id="combat-focus-btn" title="Center Camera on Active Hero">🧭</button>
        <button class="btn btn-sm ${gameStore.state.settings.cameraFollowOnMove ? 'btn-primary' : ''} ui-interactive" id="combat-cam-follow-btn" title="Recenter Camera on Move: ${gameStore.state.settings.cameraFollowOnMove ? 'ON' : 'OFF'} (Click to toggle)" aria-label="Toggle Recenter Camera on Move" aria-pressed="${gameStore.state.settings.cameraFollowOnMove ? 'true' : 'false'}">${gameStore.state.settings.cameraFollowOnMove ? '🎯' : '🔓'}</button>
        <button class="btn btn-sm ui-interactive desktop-only-inline" id="combat-hide-cd-btn" title="Toggle Hiding Cooldown Skills">${hideCd ? `👁️ Show All (${rechargingCount} ⏳)` : '⏳ Active Only'}</button>
        <button class="btn btn-sm ui-interactive" id="combat-settings-btn" title="Settings">⚙️</button>
      </div></div>
      <div class="combat-bottom ${this.mobileBoardPeek ? 'board-peek' : ''}">
        <div class="panel combat-log-strip combat-prompt-${promptTone} ui-interactive">${promptBanner}</div>
        <div class="panel combat-bar ui-interactive" data-mob-tab="${this.mobileCombatTab}">
          <div class="mobile-combat-tabs">
            <div class="mobile-tab-pills">
              <button class="btn btn-sm ${!this.mobileBoardPeek && this.mobileCombatTab === 'skills' ? 'btn-primary' : ''}" data-mob-tab-btn="skills">⚔️ Skills</button>
              <button class="btn btn-sm ${!this.mobileBoardPeek && this.mobileCombatTab === 'items' ? 'btn-primary' : ''}" data-mob-tab-btn="items">🎒 Items</button>
              <button class="btn btn-sm ${!this.mobileBoardPeek && this.mobileCombatTab === 'party' ? 'btn-primary' : ''}" data-mob-tab-btn="party">👥 Party</button></div>
            <div class="mobile-tab-right"><button class="btn btn-sm ${this.mobileBoardPeek ? 'btn-primary' : ''}" id="mob-board-peek-btn" title="Collapse tray to view the 3D battlefield">${this.mobileBoardPeek ? '⚔️ Actions' : '👁️ Board'}</button><button class="btn btn-sm btn-primary ${endReadyCls}" id="mob-end-turn-btn" ${combat.turn !== 'party' ? 'disabled' : ''}>${allHeroesActed ? 'End ✓ →' : 'End →'}</button></div>
          </div>
          ${activeUnit && band ? `<div class="mobile-active-hero-line"><div class="mobile-quick-heroes">${combat.units.filter((u) => u.isHero).map((u) => { const isSel = u.heroIndex === combat.activeHeroIndex; return `<button class="btn btn-sm mobile-quick-hero-btn ${isSel ? 'btn-primary' : ''} ${u.hasActed && !isSel ? 'hero-acted' : ''}" data-combat-hero="${u.heroIndex}" ${u.hp <= 0 ? 'disabled' : ''}>${shortHero(u.name)} ${u.hasActed ? '✓' : '⚔️'}</button>`; }).join('')}</div>
            <span class="action-pips"><span class="action-pip ${activeUnit.hasMoved ? 'spent' : 'ready-move'}">${activeUnit.hasMoved ? '👟✓' : '👟 Move'}</span><span class="action-pip ${activeUnit.hasActed ? 'spent' : 'ready-act'}">${activeUnit.hasActed ? '⚔️✓' : '⚔️ Atk'}</span></span></div>` : ''}
          <div class="combat-hero-header mob-pane-party">
            <div class="combat-hero-strip">${combat.units.filter((u) => u.isHero).map((u) => {
              const isSel = u.heroIndex === combat.activeHeroIndex, hero = u.heroIndex !== undefined ? gameStore.state.party[u.heroIndex] : undefined, uBand = getHeroBand(u.hp, u.maxHp, hero?.classId);
              return `<button class="btn btn-sm combat-hero-pill ${isSel ? 'btn-primary' : ''} ${u.hasActed && !isSel ? 'hero-acted' : ''}" data-combat-hero="${u.heroIndex}" ${u.hp <= 0 ? 'disabled' : ''}>
                <span class="combat-hero-pill-name">${shortHero(u.name)}</span><span class="combat-hero-pill-hp">(${u.hp}/${u.maxHp})</span><span class="combat-hero-band" style="color:${uBand.badgeColor}">${uBand.label}</span>${statusSystem.renderBadgesHtml(u.statuses)}<span class="hero-pill-pip" title="${u.hasActed ? 'Already attacked this round' : 'Attack ready'}">${u.hasActed ? '✓' : '⚔️'}</span></button>`;
            }).join('')}</div>
            ${activeUnit && band ? `<span class="combat-turn-status action-pips"><strong style="color:${band.badgeColor}">${band.label}</strong><span class="action-pip ${activeUnit.hasMoved ? 'spent' : 'ready-move'}">${activeUnit.hasMoved ? '👟 Moved ✓' : '👟 Move Ready'}</span><span class="action-pip ${activeUnit.hasActed ? 'spent' : 'ready-act'}">${activeUnit.hasActed ? '⚔️ Attacked ✓' : '⚔️ Attack Ready'}</span></span>` : ''}
          </div>
          <div class="ability-row mob-pane-skills">
            ${combat.comboPendingTarget ? `<button class="ability-btn free-power-btn selected" id="combat-skip-combo-btn" title="Finish movement without attacking"><div style="font-size:12px;font-weight:700">⏭️ Skip Strike</div><div style="font-size:10px;color:var(--text-secondary)">Or tap a gold-ringed foe</div></button>` : ''}
            ${visibleAbilities.map((ab, idx) => {
              const cd = activeHero.cooldowns[ab.id] ?? 0, isSel = !shoveActive && !combat.selectedThrowableId && combat.selectedAbilityId === ab.id, isBand = ab.bandTag === 'bloodied' || ab.bandTag === 'last_stand';
              return `<button class="ability-btn ${isSel ? 'selected' : ''}" data-ability-id="${ab.id}" ${cd > 0 || !activeUnit || activeUnit.hasActed || combat.comboPendingTarget ? 'disabled' : ''} title="${ab.description}" style="${isBand ? `border-color:${band?.badgeColor ?? 'var(--accent)'}` : ''}">
                <div style="font-size:12px;font-weight:700;display:flex;justify-content:space-between;gap:4px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${ab.icon} ${ab.name}</span><span style="font-size:9.5px;color:${cd > 0 ? 'var(--danger)' : isBand ? band?.badgeColor : 'var(--text-muted)'}">${cd > 0 ? `${cd}t` : isBand ? `★${idx + 1}` : `[${idx + 1}]`}</span></div>
                <div style="font-size:10px;color:var(--text-secondary)">${ab.healAmount && ab.damageMax === 0 ? `+${ab.healAmount} HP` : `${ab.damageMin}–${ab.damageMax} dmg`} • Rng ${ab.range}</div></button>`;
            }).join('')}${freeBtnHtml}
          </div>
          <div class="combat-actions-footer mob-pane-items">
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
              <button class="btn btn-sm ${shoveActive ? 'btn-primary' : ''}" id="combat-shove-btn" ${disabledAct} title="Push an adjacent enemy 1 tile (primes hazards or ledges!)">🤲 Shove</button>
              <button class="btn btn-sm" id="combat-guard-btn" ${disabledAct} title="Brace: -50% next incoming hit & +3 DEF">🛡️ Guard</button>
              ${!combat.braziersLit ? `<button class="btn btn-sm btn-primary" id="combat-brazier-btn" ${disabledAct}>🔥 Relight Braziers</button>` : ''}
              ${consumables.slice(0, 2).map((c) => { const it = ITEM_REGISTRY[c.itemId]; return it ? `<button class="btn btn-sm" data-combat-item="${it.id}" title="${it.name}: ${it.description}" ${combat.turn !== 'party' ? 'disabled' : ''}>${renderInlineItemThumb(it, 18)} ${shortItemName(it.id, it.name)} ×${c.qty}</button>` : ''; }).join('')}
              ${throwables.slice(0, 2).map((t) => { const it = ITEM_REGISTRY[t.itemId]; return it ? `<button class="btn btn-sm ${combat.selectedThrowableId === it.id ? 'btn-primary' : ''}" data-combat-throw="${it.id}" title="${it.name}: ${it.description}" ${disabledAct}>${renderInlineItemThumb(it, 18)} ${shortItemName(it.id, it.name)} ×${t.qty}</button>` : ''; }).join('')}
              <button class="btn btn-sm mobile-only-inline" id="mob-hide-cd-btn">${hideCd ? `👁️ All (${rechargingCount})` : '⏳ Active Only'}</button>
            </div>
            <div class="combat-controls-row" style="display:flex;gap:6px"><button class="btn btn-sm btn-danger" id="combat-retreat-btn">Retreat</button><button class="btn btn-sm btn-primary desktop-only-inline ${endReadyCls}" id="combat-end-turn-btn" ${combat.turn !== 'party' ? 'disabled' : ''}>${allHeroesActed ? 'End Turn ✓ →' : 'End Turn →'}</button></div>
          </div>
        </div></div>`;
    onClick(container, '#mob-foes-toggle', () => { this.mobileFoesOpen = !this.mobileFoesOpen; this.renderCombat(container); });
    onClick(container, '#mob-board-peek-btn', () => { this.mobileBoardPeek = !this.mobileBoardPeek; this.renderCombat(container); });
    onClick(container, '[data-mob-tab-btn]', (el) => { this.mobileCombatTab = el.dataset.mobTabBtn as 'skills' | 'items' | 'party'; this.mobileBoardPeek = false; this.renderCombat(container); });
    onClick(container, '#combat-end-turn-btn, #mob-end-turn-btn', () => { eventBus.emit('combat:endTurn'); });
    onClick(container, '#combat-hide-cd-btn, #mob-hide-cd-btn', () => gameStore.updateSettings({ hideCooldownAbilities: !hideCd }));
    onClick(container, '#combat-skip-combo-btn', () => { this.combatCtrl.skipComboAttack(); });
    onClick(container, '#combat-focus-btn', () => { this.combatCtrl.focusActiveHero(false); });
    onClick(container, '#combat-cam-follow-btn', toggleCameraFollow);
    onClick(container, '#combat-settings-btn', () => gameStore.setModal('settings'));
    onClick(container, '#combat-shove-btn', () => this.combatCtrl.toggleShoveMode());
    onClick(container, '#combat-guard-btn', () => this.combatCtrl.executeGuardAction());
    onClick(container, '#combat-brazier-btn', () => this.combatCtrl.relightCryptBraziers());
    onClick(container, '[data-combat-hero]', (el) => { this.combatCtrl.selectActiveHero(Number(el.dataset.combatHero)); });
    onClick(container, '[data-ability-id]', (el) => { eventBus.emit('combat:selectAbility', { abilityId: el.dataset.abilityId! }); });
    onClick(container, '[data-combat-item]', (el) => this.combatCtrl.useCombatConsumable(el.dataset.combatItem!));
    onClick(container, '[data-combat-throw]', (el) => this.combatCtrl.selectThrowable(el.dataset.combatThrow!));
    onClick(container, '#combat-retreat-btn', () => { this.combatCtrl.retreatFromCombat(); });
    localizeDom(container);
  }
}
