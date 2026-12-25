import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import { getActiveHeroAbilities, getHeroBand, HERO_CLASSES } from '../data/classes';
import { ITEM_REGISTRY } from '../data/items';
import { getRegionConfig } from '../data/regions';
import type { CombatController } from '../engine/CombatController';
import type { ExplorationController } from '../engine/ExplorationController';
import type { WorldStreamer } from '../engine/WorldStreamer';
import { audioSystem } from '../systems/AudioSystem';
import { questSystem } from '../systems/QuestSystem';
import { statusSystem } from '../systems/StatusSystem';

function shortHeroName(fullName: string): string {
  const parts = fullName.split(' ');
  if ((parts[0] === 'Ser' || parts[0] === 'Brother') && parts[1]) return parts[1];
  return parts[0];
}

export class HudView {
  private mobileMenuOpen = false;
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
          <div class="region-name font-display">${region?.name ?? 'Montaillou'}</div>
          <div class="region-meta">
            ${regionCfg.dangerLevel} • Hearths ${state.cleansedHearths.length}/7 • 💰 ${state.gold}g
          </div>
        </div>

        <div class="hud-top-right">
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
          <button class="btn btn-sm ui-interactive" id="hud-focus-btn" title="Center Camera on Party (Space)">🧭</button>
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
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;color:var(--text-secondary)">
                    <span>${h.hp}/${h.maxHp}</span>
                    <span style="color:${band.badgeColor};font-weight:700">${band.label}</span>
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
    container.querySelector('#hud-region-btn')?.addEventListener('click', () => {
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
      gameStore.updateSettings({ musicMuted: !gameStore.state.settings.musicMuted });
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

    container.innerHTML = `
      <div class="combat-top">
        <div class="panel combat-banner ui-interactive">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="badge">Round ${combat.round}</span>
            <strong class="font-display" style="font-size:14px;color:var(--accent)">
              ${combat.turn === 'party' ? 'Your Party Turn' : 'Enemy Turn…'}
            </strong>
            <span style="font-size:11.5px;color:var(--text-secondary)">
              ${enemiesAlive
                .map(
                  (e) =>
                    `${e.name.split(' ')[0]} ${e.hp}/${e.maxHp}${
                      e.statuses.length ? ' ' + statusSystem.renderBadgesHtml(e.statuses) : ''
                    }`
                )
                .join(' · ')}
            </span>
          </div>
          ${
            combat.telegraphs.length > 0
              ? `<div style="margin-top:4px;font-size:11.5px;font-weight:700;color:#fca5a5">
                  ⚠️ TELEGRAPH: ${combat.telegraphs
                    .map((t) => `${t.casterName} charging ${t.abilityName} — move off crimson tiles or Stagger!`)
                    .join(' • ')}
                </div>`
              : `<div class="combat-legend">
                  <span><i class="dot" style="background:#10b981"></i>Clear Combo</span>
                  <span><i class="dot" style="background:#f59e0b"></i>Hindered</span>
                  <span><i class="dot" style="background:#38bdf8"></i>Move</span>
                  <span><i class="dot" style="background:#ef4444"></i>Target/Danger</span>
                </div>`
          }
        </div>

        <div style="display:flex;gap:5px">
          <button class="btn btn-sm ui-interactive" id="combat-hide-cd-btn" title="Toggle Hiding Cooldown Skills">
            ${hideCd ? `👁️ Show All (${rechargingCount} ⏳)` : '⏳ Active Only'}
          </button>
          <button class="btn btn-sm ui-interactive" id="combat-settings-btn">⚙️</button>
        </div>
      </div>

      <div class="combat-bottom">
        <div class="panel combat-log-strip ui-interactive">
          ${combat.log[0] ?? 'Tap a highlighted tile to move or an enemy to strike.'}
        </div>

        <div class="panel combat-bar ui-interactive">
          <!-- Hero Selector Pills w/ 3-Band Resolve Badge & Statuses -->
          <div style="display:flex;gap:5px;width:100%;flex-wrap:wrap;justify-content:space-between;align-items:center">
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              ${combat.units
                .filter((u) => u.isHero)
                .map((u) => {
                  const isSel = u.heroIndex === combat.activeHeroIndex;
                  const done = u.hasMoved && u.hasActed;
                  const hero = u.heroIndex !== undefined ? gameStore.state.party[u.heroIndex] : undefined;
                  const uBand = getHeroBand(u.hp, u.maxHp, hero?.classId);
                  return `
                    <button
                      class="btn btn-sm ${isSel ? 'btn-primary' : ''}"
                      data-combat-hero="${u.heroIndex}"
                      ${u.hp <= 0 ? 'disabled' : ''}
                    >
                      ${shortHeroName(u.name)} (${u.hp}/${u.maxHp})
                      <span style="font-size:9.5px;padding:1px 6px;border-radius:99px;background:rgba(12,10,18,0.86);color:${uBand.badgeColor};font-weight:700">${uBand.label}</span>
                      ${statusSystem.renderBadgesHtml(u.statuses)}${done ? ' ✓' : ''}
                    </button>
                  `;
                })
                .join('')}
            </div>
            ${
              activeUnit && band
                ? `<span style="font-size:11px;color:var(--text-secondary)">
                    <strong style="color:${band.badgeColor}">${band.label}</strong> •
                    ${activeUnit.hasMoved ? 'Moved ✓' : 'Move Ready'} • ${
                    activeUnit.hasActed ? 'Acted ✓' : 'Action Ready'
                  }
                  </span>`
                : ''
            }
          </div>

          <!-- 4 Dynamic Resolve Band Abilities Row -->
          <div class="ability-row">
            ${visibleAbilities
              .map((ab, idx) => {
                const cd = activeHero.cooldowns[ab.id] ?? 0;
                const isSel = !shoveActive && !combat.selectedThrowableId && combat.selectedAbilityId === ab.id;
                const isBandSwap = ab.bandTag === 'bloodied' || ab.bandTag === 'last_stand';
                return `
                  <button
                    class="ability-btn ${isSel ? 'selected' : ''}"
                    data-ability-id="${ab.id}"
                    ${cd > 0 || !activeUnit || (activeUnit.hasActed && !ab.freeAction) ? 'disabled' : ''}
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
                      ${ab.healAmount && ab.damageMax === 0 ? `+${ab.healAmount} HP` : `${ab.damageMin}–${ab.damageMax} dmg`} • Rng ${ab.range}${ab.freeAction ? ' • FREE' : ''}
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>

          <!-- Universal Tabletop Actions (Shove / Guard / Braziers / Quick Satchel & Throwables) + Turn Controls -->
          <div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:6px;flex-wrap:wrap">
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
                  return `<button class="btn btn-sm" data-combat-item="${it.id}" title="${it.description}" ${
                    combat.turn !== 'party' ? 'disabled' : ''
                  }>${it.icon} ${it.name.split(' ')[0]} ×${c.qty}</button>`;
                })
                .join('')}
              ${throwables
                .slice(0, 2)
                .map((t) => {
                  const it = ITEM_REGISTRY[t.itemId];
                  if (!it) return '';
                  const sel = combat.selectedThrowableId === it.id;
                  return `<button class="btn btn-sm ${sel ? 'btn-primary' : ''}" data-combat-throw="${it.id}" title="${it.description}" ${
                    !activeUnit || activeUnit.hasActed || combat.turn !== 'party' ? 'disabled' : ''
                  }>${it.icon} ${it.name.split(' ')[0]} ×${t.qty}</button>`;
                })
                .join('')}
            </div>

            <div class="combat-controls-row" style="display:flex;gap:6px">
              <button class="btn btn-sm btn-danger" id="combat-retreat-btn">Retreat</button>
              <button class="btn btn-sm btn-primary" id="combat-end-turn-btn" ${
                combat.turn !== 'party' ? 'disabled' : ''
              }>
                End Turn →
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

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
