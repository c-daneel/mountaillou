import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import { getActiveHeroAbilities, getHeroBand, getHeroFreeAbility, HERO_CLASSES } from '../data/classes';
import { ITEM_REGISTRY } from '../data/items';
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

function shortHeroName(fullName: string): string {
  return shortUnitName(fullName, true);
}

export class HudView {
  private mobileMenuOpen = false;
  private mobileCombatTab: 'skills' | 'items' | 'party' = 'skills';
  private mobileBoardPeek = false;
  private mobileFoesOpen = false;
  private combatCtrl: CombatController;
  private explorationCtrl: ExplorationController;
  private streamer: WorldStreamer;

  constructor(combatCtrl: CombatController, explorationCtrl: ExplorationController, streamer: WorldStreamer) {
    this.combatCtrl = combatCtrl;
    this.explorationCtrl = explorationCtrl;
    this.streamer = streamer;
  }

  public closeMobileMenu(): void {
    this.mobileMenuOpen = false;
  }

  public renderExploration(container: HTMLElement): void {
    const state = gameStore.state;
    const data = getCachedGameData();
    const region = data?.world.regions.find((r) => r.id === state.currentRegionId);
    const regionCfg = getRegionConfig(state.currentRegionId);
    const interiorMeta =
      data && isInteriorZone(state.zone) ? getInteriorMeta(state.zone, data.world) : null;
    const activeQuestId = Object.keys(state.questProgress).find(
      (id) => state.questProgress[id].status === 'active'
    );
    const activeQuest = questSystem.getAllQuests().find((q) => q.id === activeQuestId);
    const activeProg = activeQuestId ? state.questProgress[activeQuestId] : undefined;
    const nextObj = activeQuest
      ? activeQuest.objectives.find((_, idx) => !activeProg?.completedObjectives.includes(idx)) ??
        activeQuest.objectives[0]
      : '';
    const track = audioSystem.getCurrentTrack();

    container.innerHTML = `
      <!-- TOP HUD -->
      <div class="hud-top">
        <div class="panel region-pill ui-interactive" id="hud-region-btn" title="Open World Map (M)">
          <div class="region-name font-display">${interiorMeta ? interiorMeta.name : region?.name ?? 'Montaillou'}</div>
          <div class="region-meta">
            ${interiorMeta ? `Inside • ${region?.name ?? interiorMeta.parentRegion}` : regionCfg.dangerLevel} • Hearths ${state.cleansedHearths.length}/7 • 💰 ${state.gold}g
          </div>
        </div>

        <div class="hud-top-right">
          ${
            interiorMeta
              ? `<button class="btn btn-sm btn-primary ui-interactive" id="hud-exit-interior-btn" title="Step back outside">🚪 Exit</button>`
              : ''
          }
          ${
            activeQuest
              ? `
                <div class="panel quest-tracker-box ui-interactive" id="hud-quest-box" title="Open Journal (J)">
                  <div style="font-size:10px;text-transform:uppercase;color:var(--accent);font-weight:700">Active Quest</div>
                  <div style="font-size:12.5px;font-weight:700;margin-top:2px">${activeQuest.title}</div>
                  <div style="font-size:11px;color:var(--text-secondary);margin-top:2px;line-height:1.3">
                    ${nextObj || activeQuest.summary.slice(0, 65)}
                  </div>
                </div>
              `
              : ''
          }
          <button class="btn btn-sm ui-interactive" id="hud-map-btn" title="Open World Map (M)" aria-label="Open World Map">🗺️</button>
          <button class="btn btn-sm ui-interactive" id="hud-focus-btn" title="Center Camera on Party (Space)" aria-label="Center Camera on Party">🧭</button>
          <button class="btn btn-sm ui-interactive" id="hud-save-btn" title="Save Chronicle">💾</button>
          <button class="btn btn-sm ui-interactive" id="hud-mute-btn" title="${
            track ? `Now Playing: ${track.title}` : 'Toggle Music'
          }">
            ${state.settings.musicMuted ? '🔇' : '🎵'}
          </button>
        </div>
      </div>

      <!-- FIRST-TIME DISMISSIBLE QUICK-START CONTROLS HINT -->
      ${
        !state.dismissedControlsHint
          ? `
            <div class="panel controls-hint-pill ui-interactive" id="controls-hint-pill">
              <span>🧭 Click/Tap ground to walk • Tap NPCs, Books & Herbs • Drag to orbit • Pinch/Scroll to zoom</span>
              <button class="btn btn-sm" id="dismiss-hint-btn" style="padding:2px 7px;font-size:11px">✕</button>
            </div>
          `
          : ''
      }

      <!-- BOTTOM HUD -->
      <div class="hud-bottom">
        <!-- 3-Hero Party Strip with Segmented 3-Band HP Notches -->
        <div class="party-strip ui-interactive">
          ${state.party
            .map((h, i) => {
              const pct = Math.max(0, Math.min(100, Math.round((h.hp / h.maxHp) * 100)));
              const def = HERO_CLASSES[h.classId];
              const band = getHeroBand(h.hp, h.maxHp, h.classId);
              return `
                <div class="panel party-chip ${i === state.selectedHeroIndex ? 'active' : ''}" data-party-idx="${i}" title="${band.summary}">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:4px">
                    <span style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                      ${def.portraitEmoji} ${shortHeroName(h.name)}${h.wellFed ? '🍖' : ''}
                    </span>
                    <span style="font-size:10px;color:var(--accent);font-weight:700">Lv${h.level}</span>
                  </div>
                  <div class="hp-bar-track hp-bar-banded">
                    <div class="hp-bar-fill" style="width:${pct}%;background:${band.badgeColor}"></div>
                    <i class="hp-notch" style="left:33.3%"></i>
                    <i class="hp-notch" style="left:66.6%"></i>
                  </div>
                  <div class="party-chip-meta">
                    <span>${h.hp}/${h.maxHp}</span>
                    <span class="party-chip-vigor" style="color:${band.badgeColor};font-weight:700">${band.label}</span>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>

        <!-- DESKTOP Bottom-Right Action Dock (>= 768px) -->
        <div class="panel desktop-action-dock ui-interactive">
          <button class="btn btn-sm" data-open-modal="bag" title="Bag & Party (I / B)">🎒 Bag</button>
          <button class="btn btn-sm" data-open-modal="journal" title="Journal & Codex (J)">📜 Journal</button>
          <button class="btn btn-sm" data-open-modal="map" title="World Map (M)">🗺️ Map</button>
          <button class="btn btn-sm" id="desk-skirmish-btn" title="Start Nearest Skirmish">⚔️ Fight</button>
          <button class="btn btn-sm" id="desk-camp-btn" title="Rest at Camp & Campfire Banter">🔥 Rest</button>
          <button class="btn btn-sm" data-open-modal="settings" title="Settings & Themes">⚙️ Settings</button>
        </div>

        <!-- MOBILE Single Expandable Menu Button (< 768px, ZERO overflow!) -->
        <div class="mobile-menu-wrap ui-interactive">
          ${
            this.mobileMenuOpen
              ? `
                <div class="panel mobile-menu-popover" id="mobile-menu-popover">
                  <button class="btn" data-open-modal="bag">🎒 Party & Bag</button>
                  <button class="btn" data-open-modal="journal">📜 Journal, Bestiary & Books</button>
                  <button class="btn" data-open-modal="map">🗺️ World Map & Travel</button>
                  <button class="btn" id="mob-skirmish-btn">⚔️ Engage Nearby Foe</button>
                  <button class="btn" id="mob-camp-btn">🔥 Camp & Rest</button>
                  <button class="btn" id="mob-save-btn">💾 Save Chronicle</button>
                  <button class="btn btn-primary" data-open-modal="settings">⚙️ Settings & Themes</button>
                </div>
              `
              : ''
          }
          <button
            class="btn btn-primary mobile-menu-trigger"
            id="mobile-menu-toggle"
            aria-expanded="${this.mobileMenuOpen ? 'true' : 'false'}"
          >
            ${this.mobileMenuOpen ? '✕' : '☰ Menu'}
          </button>
        </div>
      </div>
    `;

    // Bind Exploration Handlers
    container.querySelector('#hud-exit-interior-btn')?.addEventListener('click', () => {
      if (!interiorMeta) return;
      audioSystem.playSfx('click');
      gameStore.setZone('overworld', interiorMeta.exitX, interiorMeta.exitZ, interiorMeta.parentRegion);
      gameStore.notifyToast(`Stepped back outside.`, 'info');
    });
    container.querySelector('#hud-region-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.setModal('map');
    });
    container.querySelector('#hud-map-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.setModal('map');
    });
    container.querySelector('#hud-quest-box')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      gameStore.setModal('journal');
    });
    container.querySelector('#hud-focus-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      eventBus.emit('camera:focusHero');
    });
    container.querySelector('#hud-save-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('hearth');
      gameStore.save();
    });
    container.querySelector('#hud-mute-btn')?.addEventListener('click', () => {
      gameStore.toggleMusicMute();
    });
    container.querySelector('#dismiss-hint-btn')?.addEventListener('click', () => {
      gameStore.state.dismissedControlsHint = true;
      gameStore.emitChange();
    });

    container.querySelectorAll<HTMLElement>('[data-party-idx]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        gameStore.selectHero(Number(el.dataset.partyIdx));
      });
    });

    container.querySelectorAll<HTMLElement>('[data-open-modal]').forEach((el) => {
      el.addEventListener('click', () => {
        this.mobileMenuOpen = false;
        audioSystem.playSfx('click');
        gameStore.setModal(el.dataset.openModal as 'bag' | 'journal' | 'map' | 'settings');
      });
    });

    const triggerNearestSkirmish = () => {
      this.mobileMenuOpen = false;
      const leader = gameStore.state.party[0];
      if (!leader) return;
      const near = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, 28);
      if (near.length === 0) {
        gameStore.notifyToast('No hostiles nearby. Travel outside towns to skirmish!', 'info');
        return;
      }
      audioSystem.playSfx('sword');
      eventBus.emit('combat:start', {
        enemyInstanceIndices: near.slice(0, 3),
        regionId: gameStore.state.currentRegionId,
      });
    };

    const doCampRest = () => {
      this.mobileMenuOpen = false;
      audioSystem.playSfx('hearth');
      gameStore.restAtCamp();
      this.explorationCtrl.tryTriggerContextualBanter(undefined, true);
    };

    container.querySelector('#desk-skirmish-btn')?.addEventListener('click', triggerNearestSkirmish);
    container.querySelector('#mob-skirmish-btn')?.addEventListener('click', triggerNearestSkirmish);
    container.querySelector('#desk-camp-btn')?.addEventListener('click', doCampRest);
    container.querySelector('#mob-camp-btn')?.addEventListener('click', doCampRest);
    container.querySelector('#mob-save-btn')?.addEventListener('click', () => {
      this.mobileMenuOpen = false;
      audioSystem.playSfx('hearth');
      gameStore.save();
    });

    container.querySelector('#mobile-menu-toggle')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      this.mobileMenuOpen = !this.mobileMenuOpen;
      this.renderExploration(container);
    });
  }

  public renderCombat(container: HTMLElement): void {
    const combat = gameStore.state.combat;
    if (!combat) return;

    const activeUnit = combat.units.find(
      (u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0
    );
    const activeHero = gameStore.state.party[combat.activeHeroIndex];
    const band = activeHero ? getHeroBand(activeHero.hp, activeHero.maxHp, activeHero.classId) : null;
    const allAbilities = activeHero ? getActiveHeroAbilities(activeHero) : [];
    const freeAbility = activeHero ? getHeroFreeAbility(activeHero) : null;
    const hideCd = gameStore.state.settings.hideCooldownAbilities;
    const rechargingCount = allAbilities.filter((ab) => (activeHero?.cooldowns[ab.id] ?? 0) > 0).length;
    const visibleAbilities = hideCd
      ? allAbilities.filter((ab) => (activeHero?.cooldowns[ab.id] ?? 0) === 0)
      : allAbilities;
    const enemiesAlive = combat.units.filter((u) => !u.isHero && u.hp > 0);
    const consumables = gameStore.state.inventory.filter(
      (e) => ITEM_REGISTRY[e.itemId]?.slot === 'consumable' && e.qty > 0
    );
    const throwables = gameStore.state.inventory.filter(
      (e) => ITEM_REGISTRY[e.itemId]?.slot === 'throwable' && e.qty > 0
    );
    const shoveActive = this.combatCtrl.isShoveMode();
    const activeHeroShort = activeUnit ? shortHeroName(activeUnit.name) : '';
    const selAbility =
      (freeAbility && freeAbility.id === combat.selectedAbilityId ? freeAbility : undefined) ??
      allAbilities.find((a) => a.id === combat.selectedAbilityId) ??
      allAbilities[0];
    const targetSummary = this.combatCtrl.getCombatTargetSummary();
    const aliveHeroes = combat.units.filter((u) => u.isHero && u.hp > 0);
    const allHeroesActed = aliveHeroes.length > 0 && aliveHeroes.every((u) => this.combatCtrl.isHeroTurnExhausted(u));

    let promptBanner = combat.log[0] ?? 'Tap a highlighted tile to move or an enemy to strike.';
    let promptTone: 'action' | 'move' | 'done' | 'enemy' = 'move';
    if (combat.turn !== 'party') {
      promptBanner = targetSummary.actingEnemyName
        ? `🔴 Enemy Turn — ${shortUnitName(targetSummary.actingEnemyName, false)} is acting…`
        : '🔴 Enemy Turn — watch foes act…';
      promptTone = 'enemy';
    } else if (combat.autoEndingTurn) {
      promptBanner = `✓ Party turn complete — passing to foes… (tap any hero to cancel)`;
      promptTone = 'done';
    } else if (combat.comboPendingTarget && activeUnit) {
      promptBanner = `⚡ ${activeHeroShort} moved into strike range — tap a gold-ringed foe to finish ${selAbility?.name ?? 'Combo'}!`;
      promptTone = 'action';
    } else if (activeUnit) {
      if (selAbility?.freeAction) {
        const isAllyFree = selAbility.tacticalTarget === 'ally' || selAbility.kind === 'buff' || selAbility.kind === 'heal';
        promptBanner = isAllyFree
          ? `⚡ FREE: Tap a green-ringed ally (or yourself) to cast ${selAbility.name} — keeps your main Attack!`
          : targetSummary.attackTargets > 0
          ? `⚡ FREE: Tap a red-ringed foe to cast ${selAbility.name} — keeps your main Attack!`
          : `⚡ FREE: Move closer first or pick another skill (${selAbility.name} range ${selAbility.range}).`;
        promptTone = 'action';
      } else if (activeUnit.hasActed) {
        const readyOthers = aliveHeroes.filter((u) => !this.combatCtrl.isHeroTurnExhausted(u) && u.uid !== activeUnit.uid);
        if (readyOthers.length > 0) {
          promptBanner = `✓ ${activeHeroShort} acted! Advancing to ${shortHeroName(readyOthers[0].name)}…`;
        } else {
          promptBanner = `✓ Whole party has acted — End Turn →`;
        }
        promptTone = 'done';
      } else if (shoveActive) {
        promptBanner =
          targetSummary.attackTargets > 0
            ? `🤲 Tap an orange-ringed adjacent foe to Shove!`
            : `🤲 No adjacent foe to Shove — move closer or pick a skill.`;
        promptTone = targetSummary.attackTargets > 0 ? 'action' : 'move';
      } else if (combat.selectedThrowableId) {
        const it = ITEM_REGISTRY[combat.selectedThrowableId];
        promptBanner = `🎯 Tap any amber tile within 5 spaces to hurl ${it?.name ?? 'item'}!`;
        promptTone = 'action';
      } else if (selAbility && (selAbility.kind === 'heal' || selAbility.kind === 'buff')) {
        promptBanner = `💚 Tap a green-ringed ally to cast ${selAbility.name}!`;
        promptTone = 'action';
      } else if (selAbility?.kind === 'trap') {
        promptBanner = `🪤 Tap any amber tile within ${selAbility.range} spaces to deploy ${selAbility.name}!`;
        promptTone = 'action';
      } else if (targetSummary.attackTargets > 0) {
        promptBanner = `🎯 ${targetSummary.attackTargets} ${
          targetSummary.attackTargets === 1 ? 'foe' : 'foes'
        } in range — tap a red-ringed foe for ${selAbility?.name ?? 'Attack'}${
          !activeUnit.hasUsedFreeAction && freeAbility && (activeHero?.cooldowns[freeAbility.id] ?? 0) === 0
            ? ` (or ⚡ ${freeAbility.name} FREE!)`
            : '!'
        }`;
        promptTone = 'action';
      } else if (targetSummary.comboTiles > 0) {
        const isCombo = selAbility?.kind === 'combo_charge' || selAbility?.kind === 'combo_strafe';
        promptBanner = isCombo
          ? `⚡ Tap a green tile to rush & strike with ${selAbility?.name ?? 'Combo'} (hover to preview targets)!`
          : `🟢 Green tiles put a foe in range of ${selAbility?.name ?? 'Attack'} — hover to preview targets!`;
        promptTone = 'action';
      } else if (!activeUnit.hasMoved && targetSummary.moveTiles > 0) {
        promptBanner = `👟 Out of range (${selAbility?.range ?? 1} tiles) — tap a blue tile to close in!`;
        promptTone = 'move';
      } else {
        promptBanner = `⚠️ No target in range — switch skill, Guard, or End Turn →`;
        promptTone = 'done';
      }
    }

    container.innerHTML = `
      <div class="combat-top">
        <div class="panel combat-banner ui-interactive">
          <div class="combat-top-row">
            <span class="badge">R${combat.round}</span>
            <strong class="font-display combat-turn-label">
              ${combat.turn === 'party' ? 'Your Turn' : 'Enemy Turn…'}
            </strong>
            <button class="btn btn-sm mobile-only-inline combat-foes-toggle" id="mob-foes-toggle">
              💀 ${enemiesAlive.length} ${enemiesAlive.length === 1 ? 'Foe' : 'Foes'} ${this.mobileFoesOpen ? '▴' : '▾'}
            </button>
            <span class="desktop-only-inline" style="font-size:11.5px;color:var(--text-secondary)">
              ${enemiesAlive
                .map(
                  (e) =>
                    `${shortUnitName(e.name, false)} ${e.hp}/${e.maxHp}${
                      e.statuses.length ? ' ' + statusSystem.renderBadgesHtml(e.statuses) : ''
                    }`
                )
                .join(' · ')}
            </span>
          </div>
          ${
            combat.telegraphs.length > 0
              ? `<div style="margin-top:4px;font-size:11px;font-weight:700;color:#fca5a5">
                  ⚠️ ${combat.telegraphs
                    .map((t) => `${shortUnitName(t.casterName, false)}: ${t.abilityName} — move off red tiles!`)
                    .join(' • ')}
                </div>`
              : `<div class="combat-legend ${this.mobileFoesOpen ? 'mob-expanded' : ''}">
                  <span><i class="dot" style="background:#10b981"></i>Move+Hit</span>
                  <span><i class="dot" style="background:#f59e0b"></i>Cover Hit</span>
                  <span><i class="dot" style="background:#38bdf8"></i>Move</span>
                  <span><i class="dot" style="background:#ef4444"></i>Target</span>
                </div>`
          }
          ${
            this.mobileFoesOpen
              ? `<div class="mobile-foes-drawer">
                  ${enemiesAlive
                    .map(
                      (e) =>
                        `<span class="mobile-foe-chip">${shortUnitName(e.name, false)} <strong>${e.hp}/${e.maxHp}</strong>${
                          e.statuses.length ? ' ' + statusSystem.renderBadgesHtml(e.statuses) : ''
                        }</span>`
                    )
                    .join('')}
                </div>`
              : ''
          }
        </div>

        <div class="combat-top-actions">
          <button class="btn btn-sm ui-interactive" id="combat-focus-btn" title="Center Camera on Active Hero">🧭</button>
          <button class="btn btn-sm ui-interactive desktop-only-inline" id="combat-hide-cd-btn" title="Toggle Hiding Cooldown Skills">
            ${hideCd ? `👁️ Show All (${rechargingCount} ⏳)` : '⏳ Active Only'}
          </button>
          <button class="btn btn-sm ui-interactive" id="combat-settings-btn" title="Settings">⚙️</button>
        </div>
      </div>

      <div class="combat-bottom ${this.mobileBoardPeek ? 'board-peek' : ''}">
        <div class="panel combat-log-strip combat-prompt-${promptTone} ui-interactive">
          ${promptBanner}
        </div>

        <div class="panel combat-bar ui-interactive" data-mob-tab="${this.mobileCombatTab}">
          <!-- MOBILE Compact Tab Header + One-Tap View Board Collapse + Always-Accessible End Turn -->
          <div class="mobile-combat-tabs">
            <div class="mobile-tab-pills">
              <button class="btn btn-sm ${!this.mobileBoardPeek && this.mobileCombatTab === 'skills' ? 'btn-primary' : ''}" data-mob-tab-btn="skills">⚔️ Skills</button>
              <button class="btn btn-sm ${!this.mobileBoardPeek && this.mobileCombatTab === 'items' ? 'btn-primary' : ''}" data-mob-tab-btn="items">🎒 Items</button>
              <button class="btn btn-sm ${!this.mobileBoardPeek && this.mobileCombatTab === 'party' ? 'btn-primary' : ''}" data-mob-tab-btn="party">👥 Party</button>
            </div>
            <div class="mobile-tab-right">
              <button class="btn btn-sm ${this.mobileBoardPeek ? 'btn-primary' : ''}" id="mob-board-peek-btn" title="Collapse tray to view the 3D battlefield">
                ${this.mobileBoardPeek ? '⚔️ Actions' : '👁️ Board'}
              </button>
              <button class="btn btn-sm btn-primary ${allHeroesActed && combat.turn === 'party' ? 'end-turn-ready' : ''}" id="mob-end-turn-btn" ${combat.turn !== 'party' ? 'disabled' : ''}>
                ${allHeroesActed ? 'End ✓ →' : 'End →'}
              </button>
            </div>
          </div>

          <!-- Always-Visible Compact Mobile Hero Switcher + Active Action Pips (1-tap switch & camera focus!) -->
          ${
            activeUnit && band
              ? `<div class="mobile-active-hero-line">
                  <div class="mobile-quick-heroes">
                    ${combat.units
                      .filter((u) => u.isHero)
                      .map((u) => {
                        const isSel = u.heroIndex === combat.activeHeroIndex;
                        return `<button class="btn btn-sm mobile-quick-hero-btn ${isSel ? 'btn-primary' : ''} ${
                          u.hasActed && !isSel ? 'hero-acted' : ''
                        }" data-combat-hero="${u.heroIndex}" ${u.hp <= 0 ? 'disabled' : ''}>
                          ${shortHeroName(u.name)} ${u.hasActed ? '✓' : '⚔️'}
                        </button>`;
                      })
                      .join('')}
                  </div>
                  <span class="action-pips">
                    <span class="action-pip ${activeUnit.hasMoved ? 'spent' : 'ready-move'}">${activeUnit.hasMoved ? '👟✓' : '👟 Move'}</span>
                    <span class="action-pip ${activeUnit.hasActed ? 'spent' : 'ready-act'}">${activeUnit.hasActed ? '⚔️✓' : '⚔️ Atk'}</span>
                  </span>
                </div>`
              : ''
          }

          <!-- Hero Selector Pills w/ 3-Band Resolve Badge & Action Pips (Desktop always; Mobile under Party tab) -->
          <div class="combat-hero-header mob-pane-party">
            <div class="combat-hero-strip">
              ${combat.units
                .filter((u) => u.isHero)
                .map((u) => {
                  const isSel = u.heroIndex === combat.activeHeroIndex;
                  const hero = u.heroIndex !== undefined ? gameStore.state.party[u.heroIndex] : undefined;
                  const uBand = getHeroBand(u.hp, u.maxHp, hero?.classId);
                  return `
                    <button
                      class="btn btn-sm combat-hero-pill ${isSel ? 'btn-primary' : ''} ${u.hasActed && !isSel ? 'hero-acted' : ''}"
                      data-combat-hero="${u.heroIndex}"
                      ${u.hp <= 0 ? 'disabled' : ''}
                    >
                      <span class="combat-hero-pill-name">${shortHeroName(u.name)}</span>
                      <span class="combat-hero-pill-hp">(${u.hp}/${u.maxHp})</span>
                      <span class="combat-hero-band" style="color:${uBand.badgeColor}">${uBand.label}</span>
                      ${statusSystem.renderBadgesHtml(u.statuses)}
                      <span class="hero-pill-pip" title="${u.hasActed ? 'Already attacked this round' : 'Attack ready'}">${u.hasActed ? '✓' : '⚔️'}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
            ${
              activeUnit && band
                ? `<span class="combat-turn-status action-pips">
                    <strong style="color:${band.badgeColor}">${band.label}</strong>
                    <span class="action-pip ${activeUnit.hasMoved ? 'spent' : 'ready-move'}">${activeUnit.hasMoved ? '👟 Moved ✓' : '👟 Move Ready'}</span>
                    <span class="action-pip ${activeUnit.hasActed ? 'spent' : 'ready-act'}">${activeUnit.hasActed ? '⚔️ Attacked ✓' : '⚔️ Attack Ready'}</span>
                  </span>`
                : ''
            }
          </div>

          <!-- 4 Dynamic Resolve Band Abilities + Signature FREE Tactical Power Row -->
          <div class="ability-row mob-pane-skills">
            ${
              combat.comboPendingTarget
                ? `<button class="ability-btn free-power-btn selected" id="combat-skip-combo-btn" title="Finish movement without attacking">
                    <div style="font-size:12px;font-weight:700">⏭️ Skip Strike</div>
                    <div style="font-size:10px;color:var(--text-secondary)">Or tap a gold-ringed foe</div>
                  </button>`
                : ''
            }
            ${visibleAbilities
              .map((ab, idx) => {
                const cd = activeHero.cooldowns[ab.id] ?? 0;
                const isSel = !shoveActive && !combat.selectedThrowableId && combat.selectedAbilityId === ab.id;
                const isBandSwap = ab.bandTag === 'bloodied' || ab.bandTag === 'last_stand';
                return `
                  <button
                    class="ability-btn ${isSel ? 'selected' : ''}"
                    data-ability-id="${ab.id}"
                    ${cd > 0 || !activeUnit || activeUnit.hasActed || combat.comboPendingTarget ? 'disabled' : ''}
                    title="${ab.description}"
                    style="${isBandSwap ? `border-color:${band?.badgeColor ?? 'var(--accent)'}` : ''}"
                  >
                    <div style="font-size:12px;font-weight:700;display:flex;justify-content:space-between;gap:4px">
                      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${ab.icon} ${ab.name}</span>
                      <span style="font-size:9.5px;color:${cd > 0 ? 'var(--danger)' : isBandSwap ? band?.badgeColor : 'var(--text-muted)'}">
                        ${cd > 0 ? `${cd}t` : isBandSwap ? `★${idx + 1}` : `[${idx + 1}]`}
                      </span>
                    </div>
                    <div style="font-size:10px;color:var(--text-secondary)">
                      ${ab.healAmount && ab.damageMax === 0 ? `+${ab.healAmount} HP` : `${ab.damageMin}–${ab.damageMax} dmg`} • Rng ${ab.range}
                    </div>
                  </button>
                `;
              })
              .join('')}
            ${
              freeAbility && activeHero
                ? (() => {
                    const fCd = activeHero.cooldowns[freeAbility.id] ?? 0;
                    const used = Boolean(activeUnit?.hasUsedFreeAction);
                    const isSel = !shoveActive && !combat.selectedThrowableId && combat.selectedAbilityId === freeAbility.id;
                    const subSummary =
                      freeAbility.tacticalTarget === 'ally'
                        ? [
                            freeAbility.atkMod ? `+${freeAbility.atkMod} ATK` : '',
                            freeAbility.defMod ? `+${freeAbility.defMod} DEF` : '',
                            freeAbility.moveMod ? `+${freeAbility.moveMod} Move` : '',
                          ]
                            .filter(Boolean)
                            .join('/')
                        : freeAbility.markQuarry
                        ? '+3 Party Dmg'
                        : freeAbility.dispel
                        ? 'Strip Ward • -3 DEF'
                        : '-3 ATK • Smoke';
                    return `
                      <button
                        class="ability-btn free-power-btn ${isSel ? 'selected' : ''}"
                        data-ability-id="${freeAbility.id}"
                        ${fCd > 0 || used || !activeUnit || combat.comboPendingTarget ? 'disabled' : ''}
                        title="${freeAbility.description}"
                      >
                        <div style="font-size:12px;font-weight:700;display:flex;justify-content:space-between;gap:4px">
                          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">⚡ ${freeAbility.name}</span>
                          <span class="free-power-badge">${used ? '✓' : fCd > 0 ? `${fCd}t` : 'FREE [F]'}</span>
                        </div>
                        <div style="font-size:10px;color:var(--text-secondary)">
                          ${subSummary} • Rng ${freeAbility.range}
                        </div>
                      </button>
                    `;
                  })()
                : ''
            }
          </div>

          <!-- Universal Tabletop Actions & Satchel (Desktop always; Mobile under Items tab) -->
          <div class="combat-actions-footer mob-pane-items">
            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
              <button class="btn btn-sm ${shoveActive ? 'btn-primary' : ''}" id="combat-shove-btn" ${
                !activeUnit || activeUnit.hasActed || combat.turn !== 'party' ? 'disabled' : ''
              } title="Push an adjacent enemy 1 tile (primes hazards or ledges!)">🤲 Shove</button>
              <button class="btn btn-sm" id="combat-guard-btn" ${
                !activeUnit || activeUnit.hasActed || combat.turn !== 'party' ? 'disabled' : ''
              } title="Brace: -50% next incoming hit & +3 DEF">🛡️ Guard</button>
              ${
                !combat.braziersLit
                  ? `<button class="btn btn-sm btn-primary" id="combat-brazier-btn" ${
                      !activeUnit || activeUnit.hasActed || combat.turn !== 'party' ? 'disabled' : ''
                    }>🔥 Relight Braziers</button>`
                  : ''
              }
              ${consumables
                .slice(0, 2)
                .map((c) => {
                  const it = ITEM_REGISTRY[c.itemId];
                  if (!it) return '';
                  return `<button class="btn btn-sm" data-combat-item="${it.id}" title="${it.name}: ${it.description}" ${
                    combat.turn !== 'party' ? 'disabled' : ''
                  }>${renderInlineItemThumb(it, 18)} ${shortItemName(it.id, it.name)} ×${c.qty}</button>`;
                })
                .join('')}
              ${throwables
                .slice(0, 2)
                .map((t) => {
                  const it = ITEM_REGISTRY[t.itemId];
                  if (!it) return '';
                  const sel = combat.selectedThrowableId === it.id;
                  return `<button class="btn btn-sm ${sel ? 'btn-primary' : ''}" data-combat-throw="${it.id}" title="${it.name}: ${it.description}" ${
                    !activeUnit || activeUnit.hasActed || combat.turn !== 'party' ? 'disabled' : ''
                  }>${renderInlineItemThumb(it, 18)} ${shortItemName(it.id, it.name)} ×${t.qty}</button>`;
                })
                .join('')}
              <button class="btn btn-sm mobile-only-inline" id="mob-hide-cd-btn">
                ${hideCd ? `👁️ All (${rechargingCount})` : '⏳ Active Only'}
              </button>
            </div>

            <div class="combat-controls-row" style="display:flex;gap:6px">
              <button class="btn btn-sm btn-danger" id="combat-retreat-btn">Retreat</button>
              <button class="btn btn-sm btn-primary desktop-only-inline ${allHeroesActed && combat.turn === 'party' ? 'end-turn-ready' : ''}" id="combat-end-turn-btn" ${
                combat.turn !== 'party' ? 'disabled' : ''
              }>
                ${allHeroesActed ? 'End Turn ✓ →' : 'End Turn →'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#mob-foes-toggle')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      this.mobileFoesOpen = !this.mobileFoesOpen;
      this.renderCombat(container);
    });
    container.querySelector('#mob-board-peek-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      this.mobileBoardPeek = !this.mobileBoardPeek;
      this.renderCombat(container);
    });
    container.querySelectorAll<HTMLElement>('[data-mob-tab-btn]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        const nextTab = el.dataset.mobTabBtn as 'skills' | 'items' | 'party';
        this.mobileCombatTab = nextTab;
        this.mobileBoardPeek = false;
        this.renderCombat(container);
      });
    });
    container.querySelector('#mob-end-turn-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      eventBus.emit('combat:endTurn');
    });
    container.querySelector('#mob-hide-cd-btn')?.addEventListener('click', () => {
      gameStore.updateSettings({ hideCooldownAbilities: !hideCd });
    });

    container.querySelector('#combat-skip-combo-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      this.combatCtrl.skipComboAttack();
    });
    container.querySelector('#combat-focus-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      this.combatCtrl.focusActiveHero(false);
    });
    container.querySelector('#combat-settings-btn')?.addEventListener('click', () => {
      gameStore.setModal('settings');
    });
    container.querySelector('#combat-hide-cd-btn')?.addEventListener('click', () => {
      gameStore.updateSettings({ hideCooldownAbilities: !hideCd });
    });
    container.querySelector('#combat-shove-btn')?.addEventListener('click', () => {
      this.combatCtrl.toggleShoveMode();
    });
    container.querySelector('#combat-guard-btn')?.addEventListener('click', () => {
      this.combatCtrl.executeGuardAction();
    });
    container.querySelector('#combat-brazier-btn')?.addEventListener('click', () => {
      this.combatCtrl.relightCryptBraziers();
    });
    container.querySelectorAll<HTMLElement>('[data-combat-hero]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        this.combatCtrl.selectActiveHero(Number(el.dataset.combatHero));
      });
    });
    container.querySelectorAll<HTMLElement>('[data-ability-id]').forEach((el) => {
      el.addEventListener('click', () => {
        audioSystem.playSfx('click');
        eventBus.emit('combat:selectAbility', { abilityId: el.dataset.abilityId! });
      });
    });
    container.querySelectorAll<HTMLElement>('[data-combat-item]').forEach((el) => {
      el.addEventListener('click', () => {
        this.combatCtrl.useCombatConsumable(el.dataset.combatItem!);
      });
    });
    container.querySelectorAll<HTMLElement>('[data-combat-throw]').forEach((el) => {
      el.addEventListener('click', () => {
        this.combatCtrl.selectThrowable(el.dataset.combatThrow!);
      });
    });
    container.querySelector('#combat-end-turn-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      eventBus.emit('combat:endTurn');
    });
    container.querySelector('#combat-retreat-btn')?.addEventListener('click', () => {
      audioSystem.playSfx('click');
      this.combatCtrl.retreatFromCombat();
    });
  }
}
