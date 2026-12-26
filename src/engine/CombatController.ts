import * as THREE from 'three';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type {
  AbilityDef,
  BossTelegraph,
  CombatUnit,
  GroundHazard,
  GroundHazardKind,
  StatusEffectId,
} from '../core/types';
import { getActiveHeroAbilities, getHeroBand, HERO_CLASSES } from '../data/classes';
import { getEnemyDef } from '../data/enemies';
import { ITEM_REGISTRY } from '../data/items';
import { audioSystem } from '../systems/AudioSystem';
import { STATUS_META, statusSystem } from '../systems/StatusSystem';
import { shortUnitName } from '../ui/nameFormat';
import { checkLineOfSight, findNearestWalkable, findPathAStar, getZoneHeight, isTileWalkable } from './Pathfinding';
import type { SceneManager } from './SceneManager';
import type { WorldStreamer } from './WorldStreamer';

interface HighlightedTile {
  x: number;
  z: number;
  kind: 'move' | 'combo_clear' | 'combo_hindered' | 'attack_target' | 'telegraph' | 'throw_target' | 'shove_target';
  targetUid?: string;
}

interface ActiveVfx {
  mesh: THREE.Object3D;
  start: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  duration: number;
  kind: 'projectile' | 'ring' | 'slash' | 'spark';
  arcHeight?: number;
  velocity?: THREE.Vector3;
  color?: number;
  trailAccum?: number;
  onImpact?: () => void;
  impactFired?: boolean;
}

interface MiniAnim {
  obj: THREE.Object3D;
  heroIndex?: number;
  kind: 'hop_walk' | 'melee_lunge' | 'cast_recoil' | 'cast_rise' | 'hit_flinch' | 'topple';
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  waypoints?: THREE.Vector3[];
  baseRotY: number;
  targetYaw?: number;
  age: number;
  duration: number;
  hops?: number;
  impactFired?: boolean;
  onImpact?: () => void;
  onDone?: () => void;
}

type EnemyTurnStep =
  | { kind: 'telegraph'; tele: BossTelegraph }
  | { kind: 'enemy'; uid: string }
  | { kind: 'finish_round' };

export interface CombatScreenBadge {
  uid: string;
  name: string;
  isHero: boolean;
  hp: number;
  maxHp: number;
  statusesHtml: string;
  intentText?: string;
  bandLabel?: string;
  bandColor?: string;
  screenX: number;
  screenY: number;
  visible: boolean;
}

export class CombatController {
  private readonly sceneMgr: SceneManager;
  private readonly streamer: WorldStreamer;
  private highlights: HighlightedTile[] = [];
  private enemyTurnDueMs = 0;
  private enemyTurnQueue: EnemyTurnStep[] = [];
  private actingEnemyUid: string | null = null;
  private autoAdvanceTimer = 0;
  private vfxList: ActiveVfx[] = [];
  private animList: MiniAnim[] = [];
  private vfxGroup = new THREE.Group();
  private hazardGroup = new THREE.Group();
  private summonGroup = new THREE.Group();
  private statusCueGroup = new THREE.Group();
  private beaconGroup = new THREE.Group();
  private activeBeaconMesh: THREE.Group | null = null;
  private targetReticleMeshes: THREE.Mesh[] = [];
  private summonMeshes = new Map<string, THREE.Group>();
  private shoveMode = false;

  constructor(sceneMgr: SceneManager, streamer: WorldStreamer) {
    this.sceneMgr = sceneMgr;
    this.streamer = streamer;
    this.vfxGroup.name = 'CombatVfxGroup';
    this.hazardGroup.name = 'CombatHazardGroup';
    this.summonGroup.name = 'CombatSummonGroup';
    this.statusCueGroup.name = 'CombatStatusCueGroup';
    this.beaconGroup.name = 'CombatBeaconGroup';
    this.sceneMgr.scene.add(this.vfxGroup);
    this.sceneMgr.scene.add(this.hazardGroup);
    this.sceneMgr.scene.add(this.summonGroup);
    this.sceneMgr.scene.add(this.statusCueGroup);
    this.sceneMgr.scene.add(this.beaconGroup);

    eventBus.on('combat:start', ({ enemyInstanceIndices, regionId }) => {
      this.startCombat(enemyInstanceIndices, regionId);
    });

    eventBus.on('combat:selectAbility', ({ abilityId }) => {
      if (!gameStore.state.combat) return;
      this.shoveMode = false;
      gameStore.state.combat.selectedThrowableId = null;
      gameStore.state.combat.selectedAbilityId = abilityId;
      this.rebuildOverlays();
      gameStore.emitChange();
    });

    eventBus.on('combat:endTurn', () => {
      this.endPartyTurn();
    });
  }

  public isShoveMode(): boolean {
    return this.shoveMode;
  }

  public getCombatTargetSummary(): {
    attackTargets: number;
    comboTiles: number;
    moveTiles: number;
    healTargets: number;
    actingEnemyName: string | null;
  } {
    let attackTargets = 0;
    let comboTiles = 0;
    let moveTiles = 0;
    let healTargets = 0;
    for (const h of this.highlights) {
      if (h.kind === 'attack_target' || h.kind === 'shove_target') attackTargets++;
      else if (h.kind === 'combo_clear' && h.targetUid) healTargets++;
      else if (h.kind === 'combo_clear' || h.kind === 'combo_hindered') comboTiles++;
      else if (h.kind === 'move' || h.kind === 'throw_target') moveTiles++;
    }
    const combat = gameStore.state.combat;
    const actingEnemy =
      this.actingEnemyUid && combat
        ? combat.units.find((u) => u.uid === this.actingEnemyUid)?.name ?? null
        : null;
    return { attackTargets, comboTiles, moveTiles, healTargets, actingEnemyName: actingEnemy };
  }

  public toggleShoveMode(): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party') return;
    this.shoveMode = !this.shoveMode;
    if (this.shoveMode) combat.selectedThrowableId = null;
    audioSystem.playSfx('click');
    this.rebuildOverlays();
    gameStore.emitChange();
  }

  public selectThrowable(itemId: string | null): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party') return;
    this.shoveMode = false;
    combat.selectedThrowableId = combat.selectedThrowableId === itemId ? null : itemId;
    audioSystem.playSfx('click');
    this.rebuildOverlays();
    gameStore.emitChange();
  }

  public executeGuardAction(): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party') return;
    const unit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0);
    if (!unit || unit.hasActed) return;
    statusSystem.apply(unit, 'guarded', 2, 1);
    unit.hasActed = true;
    const y = getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ);
    this.triggerCastRiseAnim(unit);
    this.spawnRingVfx(unit.gridX, y + 0.16, unit.gridZ, 0x60a5fa, 1.35);
    this.spawnSparksVfx(unit.gridX, y + 0.8, unit.gridZ, 0x93c5fd, 8);
    this.emitPopup(unit.gridX, y + 1.5, unit.gridZ, '🛡️ GUARDED', 'status');
    this.emitCallout(`🛡️ ${shortUnitName(unit.name, true)} braces in Guard stance (-50% dmg)`, 'heal');
    audioSystem.playSfx('heal');
    combat.log.unshift(`🛡️ ${unit.name} braces in Guard stance (-50% incoming dmg & +3 DEF).`);
    this.scheduleAutoAdvance();
    this.rebuildOverlays();
    gameStore.emitChange();
  }

  public relightCryptBraziers(): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party' || combat.braziersLit) return;
    const unit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0);
    if (!unit || unit.hasActed) return;
    combat.braziersLit = true;
    unit.hasActed = true;
    audioSystem.playSfx('hearth');
    const y = getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ);
    this.spawnRingVfx(unit.gridX, y + 0.2, unit.gridZ, 0xf59e0b, 3.0);
    this.emitPopup(unit.gridX, y + 1.6, unit.gridZ, '🔥 BRAZIERS LIT!', 'heal');
    combat.log.unshift(`🔥 ${unit.name} relights the Crypt Braziers, banishing Hearth-Snuff Darkness!`);
    eventBus.emit('brazier:lit');
    this.autoAdvanceIfDone();
    this.rebuildOverlays();
    gameStore.emitChange();
  }

  public startCombat(enemyIndices: number[], regionId: string): void {
    const zone = this.streamer.activeZone;
    const units: CombatUnit[] = [];
    this.shoveMode = false;
    this.clearSummons();

    const hasSurefooted = gameStore.hasBlessing('surefooted');
    const hasBeaconsFury = gameStore.hasBlessing('beacons_fury');
    const hasEmberCrown = gameStore.partyHasPassive('ember_crown');

    // 1. Add player's 3 heroes with live 3-band modifiers
    gameStore.state.party.forEach((hero, idx) => {
      const band = getHeroBand(hero.hp, hero.maxHp, hero.classId);
      const cloakBonus = gameStore.heroHasPassive(hero, 'chill_immune') ? 1 : 0;
      const moveTurn1 = (hasSurefooted ? 1 : 0) + cloakBonus;

      // Reset / shorten cooldowns if Beacon's Fury blessing is active
      if (hasBeaconsFury) {
        for (const k of Object.keys(hero.cooldowns)) {
          hero.cooldowns[k] = Math.max(0, hero.cooldowns[k] - 1);
        }
      }

      hero.hp = Math.max(1, hero.hp);
      units.push({
        uid: `hero_${idx}`,
        isHero: true,
        heroIndex: idx,
        name: hero.name,
        asset: hero.modelAsset,
        hp: hero.hp,
        maxHp: hero.maxHp,
        moveRange: Math.max(2, hero.moveRange + band.moveDelta + moveTurn1),
        attackRange: hero.classId === 'ranger' ? 8 : hero.classId === 'mage' ? 7 : 1.8,
        damageMin: 6 + hero.attackBonus + band.atkDelta,
        damageMax: 12 + hero.attackBonus + band.atkDelta,
        defense: hero.defense + band.defDelta,
        gridX: Math.round(hero.gridX),
        gridZ: Math.round(hero.gridZ),
        hasMoved: false,
        hasActed: false,
        statuses: [],
        wineBuffTurns: hasEmberCrown ? 2 : 0,
        astrolabeUsed: false,
        rosaryUsed: false,
      });
    });

    // 2. Add engaged world enemies
    for (const idx of enemyIndices) {
      const prop = this.streamer.getPropEntry(idx);
      if (!prop || !prop.group.visible) continue;
      const def = getEnemyDef(prop.inst.asset, prop.inst.label);
      units.push({
        uid: `enemy_${idx}`,
        isHero: false,
        worldInstanceIndex: idx,
        name: def.name,
        asset: prop.inst.asset,
        hp: def.maxHp,
        maxHp: def.maxHp,
        moveRange: def.moveRange,
        attackRange: def.attackRange,
        damageMin: def.damageMin,
        damageMax: def.damageMax,
        defense: def.defense,
        gridX: Math.round(prop.inst.x),
        gridZ: Math.round(prop.inst.z),
        hasMoved: false,
        hasActed: false,
        statuses: [],
        isBoss: def.isBoss,
        def,
        harmonicWard: prop.inst.asset === 'enemy_coven_warlock',
        undyingGritUsed: false,
        petrifiedShell: false,
      });
    }

    if (units.filter((u) => !u.isHero).length === 0) {
      gameStore.notifyToast('No active hostiles nearby to engage.', 'info');
      return;
    }

    // Snap heroes close to engagement center if started remotely
    const firstEnemy = units.find((u) => !u.isHero)!;
    const distToFight = Math.hypot(units[0].gridX - firstEnemy.gridX, units[0].gridZ - firstEnemy.gridZ);
    if (distToFight > 14) {
      const offsets: Array<[number, number]> = [
        [0, 5],
        [-2, 6],
        [2, 6],
      ];
      units
        .filter((u) => u.isHero)
        .forEach((hu, i) => {
          const rawX = Math.max(2, Math.min(zone.width - 3, firstEnemy.gridX + offsets[i][0]));
          const rawZ = Math.max(2, Math.min(zone.depth - 3, firstEnemy.gridZ + offsets[i][1]));
          const safe = findNearestWalkable(zone, rawX, rawZ, 4);
          hu.gridX = safe.x;
          hu.gridZ = safe.z;
          const hState = gameStore.state.party[hu.heroIndex!];
          if (hState) {
            hState.gridX = safe.x;
            hState.gridZ = safe.z;
          }
        });
    }

    const firstHero = gameStore.state.party[0];
    const firstAbilities = getActiveHeroAbilities(firstHero);

    gameStore.state.combat = {
      active: true,
      round: 1,
      turn: 'party',
      activeHeroIndex: 0,
      selectedAbilityId: firstAbilities[0].id,
      selectedThrowableId: null,
      selectedTargetUid: null,
      units,
      telegraphs: [],
      hazards: [],
      braziersLit: true,
      log: [
        `⚔️ Tactical skirmish joined against ${units
          .filter((u) => !u.isHero)
          .map((e) => e.name)
          .join(', ')}!`,
      ],
      regionId,
    };

    if (hasEmberCrown) {
      gameStore.state.combat.log.unshift('🔥 Ember Crown of Montaillou: Warm Hearth (+3 ATK for 2 rounds)!');
    }

    this.refreshEnemyIntents();
    this.enemyTurnQueue = [];
    this.actingEnemyUid = null;
    this.autoAdvanceTimer = 0;
    gameStore.setMode('combat');
    const midX = (units[0].gridX + firstEnemy.gridX) * 0.5;
    const midZ = (units[0].gridZ + firstEnemy.gridZ) * 0.5;
    const midY = getZoneHeight(zone, midX, midZ);
    const isNarrowMobile = window.innerWidth < 768;
    if (isNarrowMobile) {
      // Zoom out slightly on portrait mobile so the whole tactical arena fits cleanly between the slim top bar & compact bottom tray
      this.sceneMgr.camState.desiredDist = Math.max(this.sceneMgr.camState.desiredDist, 20.5);
    }
    this.sceneMgr.focusPoint(midX, midY, midZ, false);
    this.rebuildOverlays();
    this.focusActiveHero(false);
    this.emitCallout(`⚔️ Round 1 — Your Turn!`, 'turn');
    gameStore.emitChange();
  }

  public focusActiveHero(snap = false): void {
    const combat = gameStore.state.combat;
    if (!combat || !combat.active) return;
    const unit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0);
    if (!unit) return;
    const zone = this.streamer.activeZone;
    // Frame 78% on active hero + 22% toward nearest enemy (clamped <= 2.4 tiles from hero)
    // so the active hero AND their blue move tiles are ALWAYS centered in view on mobile & desktop!
    let fx = unit.gridX;
    let fz = unit.gridZ;
    const enemies = combat.units.filter((u) => !u.isHero && u.hp > 0);
    if (enemies.length > 0) {
      let nearest = enemies[0];
      let bestD = Infinity;
      for (const e of enemies) {
        const d = Math.hypot(e.gridX - unit.gridX, e.gridZ - unit.gridZ);
        if (d < bestD) {
          bestD = d;
          nearest = e;
        }
      }
      const dx = nearest.gridX - unit.gridX;
      const dz = nearest.gridZ - unit.gridZ;
      const len = Math.hypot(dx, dz) || 1;
      const nudge = Math.min(2.2, len * 0.22);
      fx += (dx / len) * nudge;
      fz += (dz / len) * nudge;
    }
    const fy = getZoneHeight(zone, fx, fz);
    this.sceneMgr.focusPoint(fx, fy, fz, snap);
  }

  public selectActiveHero(heroIndex: number): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party') return;
    const unit = combat.units.find((u) => u.isHero && u.heroIndex === heroIndex && u.hp > 0);
    if (!unit) return;
    this.autoAdvanceTimer = 0;
    this.shoveMode = false;
    combat.selectedThrowableId = null;
    combat.activeHeroIndex = heroIndex;
    gameStore.selectHero(heroIndex);
    const hero = gameStore.state.party[heroIndex];
    const abilities = getActiveHeroAbilities(hero);
    combat.selectedAbilityId = abilities[0].id;
    this.rebuildOverlays();
    this.focusActiveHero(false);
    gameStore.emitChange();
  }

  public cycleReadyHero(): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party') return;
    const alive = combat.units.filter((u) => u.isHero && u.hp > 0);
    if (alive.length <= 1) return;
    const curPos = alive.findIndex((u) => u.heroIndex === combat.activeHeroIndex);
    const next = alive[(curPos + 1) % alive.length];
    if (next?.heroIndex !== undefined) {
      this.selectActiveHero(next.heroIndex);
    }
  }

  public useCombatConsumable(itemId: string): void {
    const combat = gameStore.state.combat;
    if (!combat || !combat.active || combat.turn !== 'party') return;
    const activeUnit = combat.units.find(
      (u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0
    );
    if (!activeUnit) return;
    const item = ITEM_REGISTRY[itemId];
    if (!item || item.slot !== 'consumable') return;
    const hero = gameStore.state.party[combat.activeHeroIndex];
    const hasNegStatus = activeUnit.statuses.some((s) => s.id !== 'guarded');
    if (hero.hp >= hero.maxHp && !item.buffAtk && !(item.cureBleed && statusSystem.has(activeUnit, 'bleeding')) && !(item.cleanseAll && hasNegStatus)) {
      gameStore.notifyToast(`${activeUnit.name} is already at full HP!`, 'info');
      return;
    }
    if (!gameStore.useConsumable(itemId, combat.activeHeroIndex)) return;

    activeUnit.hp = hero.hp;
    if (item.cureBleed) statusSystem.remove(activeUnit, 'bleeding');
    if (item.cleanseAll) statusSystem.cleanseNegative(activeUnit);
    if (item.buffAtk) activeUnit.wineBuffTurns = 3;
    this.syncUnitBandStats(activeUnit);

    const y = getZoneHeight(this.streamer.activeZone, activeUnit.gridX, activeUnit.gridZ);
    this.spawnRingVfx(activeUnit.gridX, y + 0.16, activeUnit.gridZ, 0x10b981, 1.3);
    this.emitPopup(
      activeUnit.gridX,
      y + 1.5,
      activeUnit.gridZ,
      item.buffAtk ? `+${item.healHp ?? 12} HP & +3 ATK!` : `+${item.healHp ?? 16} HP`,
      'heal'
    );
    audioSystem.playSfx('heal');
    combat.log.unshift(`🧪 ${activeUnit.name} uses ${item.name}.`);
    this.rebuildOverlays();
    gameStore.emitChange();
  }

  public handleWorldPick(pick: {
    kind: string;
    point: THREE.Vector3;
    instanceIndex?: number;
  }): void {
    const combat = gameStore.state.combat;
    if (!combat || !combat.active || combat.turn !== 'party') return;

    const activeUnit = combat.units.find(
      (u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0
    );
    if (!activeUnit) return;

    const hero = gameStore.state.party[combat.activeHeroIndex];
    const ability = this.getAbility(hero, combat.selectedAbilityId);
    if (!ability) return;

    const gx = Math.round(pick.point.x);
    const gz = Math.round(pick.point.z);

    // 0A. Universal Shove mode
    if (this.shoveMode && !activeUnit.hasActed) {
      const target = combat.units.find(
        (u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.2
      );
      if (target && Math.hypot(target.gridX - activeUnit.gridX, target.gridZ - activeUnit.gridZ) <= 2.1) {
        this.executeShoveOn(activeUnit, target);
        return;
      }
    }

    // 0B. Tactical Throwable mode (Range 5)
    if (combat.selectedThrowableId && !activeUnit.hasActed) {
      const dist = Math.hypot(gx - activeUnit.gridX, gz - activeUnit.gridZ);
      if (dist <= 5.4) {
        this.executeThrowableAt(activeUnit, combat.selectedThrowableId, gx, gz);
        return;
      } else {
        gameStore.notifyToast('Throwable target out of range (5 tiles).', 'combat');
        return;
      }
    }

    // 0C. Ground-target placement for Traps & ALL AoE spells (Leyline Nova, Volley, Starfall, Smoke, Frost, Banner!)
    if (
      (ability.kind === 'trap' || ability.kind === 'aoe') &&
      !activeUnit.hasActed
    ) {
      const dist = Math.hypot(gx - activeUnit.gridX, gz - activeUnit.gridZ);
      const enemyAtTile = combat.units.find(
        (u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.15
      );
      if (!enemyAtTile && dist <= ability.range + 0.45 && isTileWalkable(this.streamer.activeZone, gx, gz)) {
        const hasNearbyTarget =
          ability.kind === 'trap' ||
          Boolean(ability.groundHazard) ||
          ability.id === 'cleric_sanctify' ||
          combat.units.some((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= (ability.aoeRadius ?? 2.5));
        if (hasNearbyTarget) {
          const dummyTarget: CombatUnit = {
            uid: 'ground_pt',
            isHero: false,
            name: 'Ground',
            asset: '',
            hp: 1,
            maxHp: 1,
            moveRange: 0,
            attackRange: 0,
            damageMin: 0,
            damageMax: 0,
            defense: 0,
            gridX: gx,
            gridZ: gz,
            hasMoved: true,
            hasActed: true,
            statuses: [],
          };
          this.tryExecuteAbilityOnTarget(activeUnit, ability, dummyTarget);
          return;
        }
      }
    }

    // 1. Direct click on an enemy miniature or summon (within 1.15 tiles for effortless targeting)
    const clickedEnemy =
      (pick.kind === 'enemy' && pick.instanceIndex !== undefined
        ? combat.units.find((u) => !u.isHero && u.worldInstanceIndex === pick.instanceIndex && u.hp > 0)
        : undefined) ??
      combat.units.find((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.15);

    if (clickedEnemy && !activeUnit.hasActed) {
      combat.selectedTargetUid = clickedEnemy.uid;
      if (ability.kind === 'heal' || ability.kind === 'buff') {
        this.tryExecuteAbilityOnTarget(activeUnit, ability, activeUnit);
      } else {
        this.tryExecuteAbilityOnTarget(activeUnit, ability, clickedEnemy);
      }
      gameStore.emitChange();
      return;
    }

    // 1B. Direct click on an ally hero: heal/buff if casting support skill, OTHERWISE select that hero on the board!
    const clickedAlly = combat.units.find(
      (u) => u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.15
    );
    if (clickedAlly) {
      if ((ability.kind === 'heal' || ability.kind === 'buff') && !activeUnit.hasActed) {
        this.tryExecuteAbilityOnTarget(activeUnit, ability, clickedAlly);
        return;
      }
      if (clickedAlly.heroIndex !== undefined) {
        audioSystem.playSfx('click');
        this.selectActiveHero(clickedAlly.heroIndex);
        return;
      }
    }

    // 2. Clicking a highlighted tile (move, combo move+attack, or attack target)
    let tile = this.highlights.find((t) => t.x === gx && t.z === gz && t.kind !== 'telegraph');

    // 2B. Smart fallback: if player tapped walkable ground OUTSIDE the blue ring while Move is ready,
    // step to the closest highlighted move/combo tile in that direction instead of silently ignoring the tap!
    if (!tile && !activeUnit.hasMoved && !statusSystem.has(activeUnit, 'rooted')) {
      const moveTiles = this.highlights.filter(
        (t) => t.kind === 'move' || t.kind === 'combo_clear' || t.kind === 'combo_hindered'
      );
      if (moveTiles.length > 0) {
        let best = moveTiles[0];
        let bestDist = Infinity;
        for (const mt of moveTiles) {
          const d = Math.hypot(mt.x - gx, mt.z - gz);
          if (d < bestDist) {
            bestDist = d;
            best = mt;
          }
        }
        // Only smart-step if the best tile actually brings the hero closer to where they tapped
        const curDist = Math.hypot(activeUnit.gridX - gx, activeUnit.gridZ - gz);
        if (bestDist < curDist - 0.35) {
          tile = best;
        }
      }
    }

    if (!tile) {
      if (activeUnit.hasMoved && activeUnit.hasActed) {
        gameStore.notifyToast(`${shortUnitName(activeUnit.name, true)} already moved & attacked — tap another hero or End Turn.`, 'info');
      } else if (activeUnit.hasMoved) {
        gameStore.notifyToast(`${shortUnitName(activeUnit.name, true)} already moved this turn — tap a red-ringed foe to attack!`, 'info');
      }
      return;
    }

    if (tile.kind === 'attack_target' && tile.targetUid && !activeUnit.hasActed) {
      const target = combat.units.find((u) => u.uid === tile.targetUid && u.hp > 0);
      if (target) this.tryExecuteAbilityOnTarget(activeUnit, ability, target);
      return;
    }

    if (tile.kind === 'combo_clear' && tile.targetUid && (ability.kind === 'heal' || ability.kind === 'buff') && !activeUnit.hasActed) {
      const ally = combat.units.find((u) => u.uid === tile.targetUid && u.hp > 0);
      if (ally) this.tryExecuteAbilityOnTarget(activeUnit, ability, ally);
      return;
    }

    if (
      (tile.kind === 'move' || tile.kind === 'combo_clear' || tile.kind === 'combo_hindered') &&
      !activeUnit.hasMoved
    ) {
      if (statusSystem.has(activeUnit, 'rooted')) {
        gameStore.notifyToast(`${activeUnit.name} is Rooted and cannot move this turn!`, 'combat');
        return;
      }

      // Bleeding triggers on move!
      const bleedDmg = statusSystem.triggerBleedOnAction(activeUnit);
      if (bleedDmg > 0) {
        hero.hp = activeUnit.hp;
        const by = getZoneHeight(this.streamer.activeZone, activeUnit.gridX, activeUnit.gridZ);
        this.emitPopup(activeUnit.gridX, by + 1.5, activeUnit.gridZ, `🩸 -${bleedDmg}`, 'status');
        combat.log.unshift(`🩸 ${activeUnit.name} bleeds for ${bleedDmg} dmg while moving.`);
      }

      const oldX = activeUnit.gridX;
      const oldZ = activeUnit.gridZ;
      activeUnit.gridX = tile.x;
      activeUnit.gridZ = tile.z;
      activeUnit.hasMoved = true;
      hero.gridX = tile.x;
      hero.gridZ = tile.z;
      this.triggerHopWalkAnim(activeUnit, oldX, oldZ, tile.x, tile.z);
      audioSystem.playSfx('click');
      combat.log.unshift(`${activeUnit.name} repositions to (${tile.x}, ${tile.z}).`);

      this.applyHazardStepEffects(activeUnit);

      // Combo tile auto-strike (Shield Charge / Strafe Shot / Shadow Lunge / Coup de Grâce)
      if (
        (tile.kind === 'combo_clear' || tile.kind === 'combo_hindered') &&
        !activeUnit.hasActed &&
        ability.kind !== 'heal' &&
        ability.kind !== 'buff'
      ) {
        const enemies = combat.units.filter((u) => !u.isHero && u.hp > 0);
        const effRange = this.getEffectiveRange(activeUnit, ability, enemies[0]);
        const bestTarget = enemies.find(
          (e) => Math.hypot(e.gridX - tile.x, e.gridZ - tile.z) <= effRange + 0.35
        );
        if (bestTarget) {
          this.tryExecuteAbilityOnTarget(activeUnit, ability, bestTarget, tile.kind === 'combo_hindered');
        }
      }

      this.scheduleAutoAdvance();
      this.rebuildOverlays();
      this.checkCombatVictory();
      gameStore.emitChange();
    }
  }

  private executeShoveOn(attacker: CombatUnit, target: CombatUnit): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const zone = this.streamer.activeZone;
    const hero = gameStore.state.party[attacker.heroIndex!];
    this.shoveMode = false;
    attacker.hasActed = true;

    const ty = getZoneHeight(zone, target.gridX, target.gridZ);
    this.triggerMeleeLungeAnim(attacker, target.gridX, target.gridZ, () => {
      this.spawnSlashArcVfx(target.gridX, ty + 0.85, target.gridZ, attacker.gridX, attacker.gridZ, 0xfbbf24);
      this.spawnSparksVfx(target.gridX, ty + 0.8, target.gridZ, 0xfbbf24, 7);
      this.triggerHitFlinch(target, attacker.gridX, attacker.gridZ);
    });
    const pushed = this.pushUnitAwayFrom(target, attacker.gridX, attacker.gridZ, 1);

    // Ring of Soot & Sparks passive: Shove deals 4 fire dmg + Burning!
    if (gameStore.heroHasPassive(hero, 'shove_burn')) {
      target.hp = Math.max(0, target.hp - 4);
      statusSystem.apply(target, 'burning', 2, 4);
      this.spawnRingVfx(target.gridX, ty + 0.2, target.gridZ, 0xf97316, 1.3);
      this.emitPopup(target.gridX, ty + 1.6, target.gridZ, '🔥 SHOVE -4!', 'damage');
      this.emitCallout(`🔥 ${shortUnitName(attacker.name, true)} shoves ${shortUnitName(target.name, false)} (-4 Fire!)`, 'hero');
      audioSystem.playSfx('fire');
      combat.log.unshift(`💍 Ring of Soot & Sparks! ${attacker.name} shoves ${target.name} (-4 Fire & 🔥 Burning)!`);
      if (target.hp <= 0) this.markEnemySlain(target);
    } else {
      this.emitPopup(target.gridX, ty + 1.5, target.gridZ, pushed ? '🤲 SHOVED!' : 'BLOCKED', 'status');
      this.emitCallout(`🤲 ${shortUnitName(attacker.name, true)} shoves ${shortUnitName(target.name, false)}!`, 'hero');
      audioSystem.playSfx('sword');
      combat.log.unshift(`🤲 ${attacker.name} shoves ${target.name} ${pushed ? 'back 1 tile' : 'against terrain'}!`);
    }

    this.applyHazardStepEffects(target);
    this.scheduleAutoAdvance();
    this.rebuildOverlays();
    this.checkCombatVictory();
    gameStore.emitChange();
  }

  private executeThrowableAt(attacker: CombatUnit, itemId: string, tx: number, tz: number): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const item = ITEM_REGISTRY[itemId];
    if (!item || item.slot !== 'throwable' || !gameStore.consumeItem(itemId, 1)) return;

    const zone = this.streamer.activeZone;
    const ax = attacker.gridX;
    const az = attacker.gridZ;
    const ay = getZoneHeight(zone, ax, az) + 1.1;
    const ty = getZoneHeight(zone, tx, tz) + 0.3;

    combat.selectedThrowableId = null;
    attacker.hasActed = true;

    const colorMap = { oil: 0x78350f, holy_water: 0x38bdf8, frost_salt: 0x7dd3fc, ash_chalk: 0x94a3b8 };
    const col = colorMap[item.throwKind ?? 'oil'];
    this.triggerCastRecoilAnim(attacker, tx, tz);
    this.spawnProjectileVfx(ax, ay, az, tx, ty + 0.6, tz, col, 'orb', () => {
      this.spawnRingVfx(tx, ty, tz, col, 2.3);
      this.spawnSparksVfx(tx, ty + 0.5, tz, col, 10);
      this.sceneMgr.triggerCameraShake(0.11, 0.16);
    });
    this.emitCallout(`${item.icon} ${shortUnitName(attacker.name, true)} hurls ${item.name}!`, 'hero');

    if (item.throwKind === 'oil') {
      this.spawnHazardPatch('oil', tx, tz, 1, 3, true, 2);
      audioSystem.playSfx('smoke');
      combat.log.unshift(`🛢️ ${attacker.name} hurls Pitch Oil onto (${tx},${tz}) — ignite with Fire!`);
    } else if (item.throwKind === 'holy_water') {
      audioSystem.playSfx('bell');
      for (const u of combat.units) {
        if (u.hp <= 0) continue;
        if (Math.hypot(u.gridX - tx, u.gridZ - tz) > 2.4) continue;
        if (u.isHero) {
          statusSystem.remove(u, 'hexed');
        } else if (u.def?.tier === 'occult' || u.def?.tier === 'boss' || u.def?.tier === 'miniboss') {
          u.undyingGritUsed = true;
          u.hp = Math.max(0, u.hp - 12);
          this.triggerHitFlash(u);
          this.emitPopup(u.gridX, getZoneHeight(zone, u.gridX, u.gridZ) + 1.5, u.gridZ, '💧 -12 HOLY!', 'crit');
          if (u.hp <= 0) this.markEnemySlain(u);
        }
      }
      combat.log.unshift(`💧 ${attacker.name} shatters Sainte-Croix Holy Water! Undead & Coven seared!`);
    } else if (item.throwKind === 'frost_salt') {
      audioSystem.playSfx('frost');
      this.spawnHazardPatch('ice', tx, tz, 1, 2, true, 2);
      for (const u of combat.units) {
        if (!u.isHero && u.hp > 0 && Math.hypot(u.gridX - tx, u.gridZ - tz) <= 2.3) {
          statusSystem.apply(u, 'chilled', 2, 2);
          this.emitPopup(u.gridX, getZoneHeight(zone, u.gridX, u.gridZ) + 1.5, u.gridZ, '❄️ CHILLED', 'status');
        }
      }
      combat.log.unshift(`❄️ ${attacker.name} detonates Alpine Frost-Salt Bomb — foes Chilled!`);
    } else if (item.throwKind === 'ash_chalk') {
      audioSystem.playSfx('smoke');
      this.spawnHazardPatch('smoke', tx, tz, 1, 2, true, 1);
      combat.log.unshift(`💨 ${attacker.name} throws Smuggler's Ash-Chalk Bomb — LoS blocked!`);
    }

    this.autoAdvanceIfDone();
    this.rebuildOverlays();
    this.checkCombatVictory();
    gameStore.emitChange();
  }

  private getEffectiveRange(attacker: CombatUnit, ability: AbilityDef, target?: CombatUnit): number {
    const hero = attacker.heroIndex !== undefined ? gameStore.state.party[attacker.heroIndex] : undefined;
    let range = ability.range;
    if (hero) {
      const wpn = ITEM_REGISTRY[hero.weaponId];
      if (wpn?.rangeBonus && (ability.kind === 'ranged' || ability.kind === 'combo_strafe')) {
        range += wpn.rangeBonus;
      }
      // Benoit Passive: Alpine Vantage (+2 range from higher ground)
      if (hero.classId === 'ranger' && target) {
        const zone = this.streamer.activeZone;
        if (getZoneHeight(zone, attacker.gridX, attacker.gridZ) - getZoneHeight(zone, target.gridX, target.gridZ) > 0.65) {
          range += 2;
        }
      }
      // Corvin's Acoustic Astrolabe: once per combat +2 range
      if (!attacker.astrolabeUsed && gameStore.heroHasPassive(hero, 'corvin_astrolabe')) {
        range += 2;
      }
    }
    return range;
  }

  public tryExecuteAbilityOnTarget(
    attacker: CombatUnit,
    ability: AbilityDef,
    target: CombatUnit,
    hindered = false
  ): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const zone = this.streamer.activeZone;
    const hero = gameStore.state.party[attacker.heroIndex!];
    const band = getHeroBand(hero.hp, hero.maxHp, hero.classId);

    const cd = hero.cooldowns[ability.id] ?? 0;
    if (cd > 0) {
      gameStore.notifyToast(`${ability.name} is on cooldown (${cd}t left).`, 'combat');
      return;
    }

    const effRange = this.getEffectiveRange(attacker, ability, target);
    const dist = Math.hypot(target.gridX - attacker.gridX, target.gridZ - attacker.gridZ);
    if (dist > effRange + 0.45) {
      if (!attacker.hasMoved) {
        this.focusActiveHero(false);
        gameStore.notifyToast(
          `${shortUnitName(attacker.name, true)} is out of range (${effRange.toFixed(1)} tiles) — tap a blue tile to move closer!`,
          'combat'
        );
      } else {
        gameStore.notifyToast(`Target out of range (${effRange.toFixed(1)} tiles).`, 'combat');
      }
      return;
    }

    // Bleeding triggers when acting
    const bleedDmg = statusSystem.triggerBleedOnAction(attacker);
    if (bleedDmg > 0) {
      hero.hp = attacker.hp;
      const by = getZoneHeight(zone, attacker.gridX, attacker.gridZ);
      this.emitPopup(attacker.gridX, by + 1.5, attacker.gridZ, `🩸 -${bleedDmg}`, 'status');
    }

    const ax = attacker.gridX;
    const az = attacker.gridZ;
    const ay = getZoneHeight(zone, ax, az) + 1.1;
    const tx = target.gridX;
    const tz = target.gridZ;
    const ty = getZoneHeight(zone, tx, tz) + 1.0;

    // Astrolabe zero-cooldown proc check
    const useAstrolabe = !attacker.astrolabeUsed && ability.cooldown > 0 && gameStore.heroHasPassive(hero, 'corvin_astrolabe');

    // === HEAL / BUFF ABILITIES ===
    if (ability.kind === 'heal' || ability.kind === 'buff') {
      const benedictionMult = gameStore.hasBlessing('benediction') ? 1.25 : 1.0;
      const penitentBonus = gameStore.heroHasPassive(hero, 'monstrance_echo') ? 2 : 0;
      this.triggerCastRiseAnim(attacker);

      if (ability.reviveAllies) {
        // Miracle of the Warm Hearth: revive fallen + heal ALL allies + Guarded!
        for (const ally of combat.units.filter((u) => u.isHero)) {
          const wasDown = ally.hp <= 0;
          const amt = Math.round(((ability.healAmount ?? 24) + penitentBonus) * benedictionMult);
          ally.hp = Math.min(ally.maxHp, (wasDown ? 0 : ally.hp) + amt);
          const hS = gameStore.state.party[ally.heroIndex!];
          if (hS) hS.hp = ally.hp;
          statusSystem.cleanseNegative(ally);
          statusSystem.apply(ally, 'guarded', 2, 1);
          this.syncUnitBandStats(ally);
          const hy = getZoneHeight(zone, ally.gridX, ally.gridZ);
          this.spawnRingVfx(ally.gridX, hy + 0.18, ally.gridZ, 0xfacc15, 1.7);
          this.spawnSparksVfx(ally.gridX, hy + 0.9, ally.gridZ, 0xfde047, 9);
          this.emitPopup(ally.gridX, hy + 1.55, ally.gridZ, wasDown ? `🌅 REVIVED +${amt}` : `+${amt} HP`, 'heal');
        }
        this.emitCallout(`🌅 ${shortUnitName(attacker.name, true)} casts ${ability.name}!`, 'heal');
        combat.log.unshift(`🌅 ${attacker.name} invokes Miracle of the Warm Hearth — company restored & Guarded!`);
      } else {
        const healTarget = target.isHero ? target : attacker;
        const amt = Math.round(((ability.healAmount ?? 14) + penitentBonus) * benedictionMult);
        healTarget.hp = Math.min(healTarget.maxHp, healTarget.hp + amt);
        const hState = gameStore.state.party[healTarget.heroIndex!];
        if (hState) hState.hp = healTarget.hp;
        if (ability.statusEffect) {
          statusSystem.apply(healTarget, ability.statusEffect, ability.statusTurns ?? 2, ability.statusPotency ?? 1);
        }
        if (ability.cleanse || hero.classId === 'cleric') {
          statusSystem.cleanseNegative(healTarget);
        }
        if (ability.taunt) attacker.tauntTurns = 2;
        if (ability.riposte) attacker.riposteCharges = 2;
        if (ability.damageSplit && healTarget.uid !== attacker.uid) {
          healTarget.linkedWithUid = attacker.uid;
        }
        this.syncUnitBandStats(healTarget);
        const hy = getZoneHeight(zone, healTarget.gridX, healTarget.gridZ);
        this.spawnRingVfx(healTarget.gridX, hy + 0.16, healTarget.gridZ, 0x10b981, 1.45);
        this.spawnSparksVfx(healTarget.gridX, hy + 0.85, healTarget.gridZ, 0x6ee7b7, 8);
        this.emitPopup(healTarget.gridX, hy + 1.45, healTarget.gridZ, `+${amt} HP`, 'heal');
        this.emitCallout(
          `💚 ${shortUnitName(attacker.name, true)} → ${ability.name} (+${amt} HP on ${shortUnitName(healTarget.name, true)})`,
          'heal'
        );
        combat.log.unshift(
          `💚 ${attacker.name} casts ${ability.name} on ${healTarget.name} (+${amt} HP${
            ability.riposte ? ', Riposte ×2' : ability.taunt ? ', Taunting' : ''
          }).`
        );
      }

      if (!ability.freeAction) attacker.hasActed = true;
      if (ability.cooldown > 0) {
        if (useAstrolabe) {
          attacker.astrolabeUsed = true;
          combat.log.unshift(`🧭 Corvin's Astrolabe grants zero cooldown on ${ability.name}!`);
        } else {
          hero.cooldowns[ability.id] = ability.cooldown;
        }
      }
      this.applyMireilleLeyResonance(hero, attacker);
      audioSystem.playSfx(ability.sfx ?? 'heal');
      this.scheduleAutoAdvance();
      this.rebuildOverlays();
      gameStore.emitChange();
      return;
    }

    // === TRAP / GROUND HAZARD PLACEMENT ===
    if (ability.kind === 'trap' && target.uid === 'ground_pt') {
      const hazKind = ability.groundHazard ?? 'snare';
      this.spawnHazardPatch(hazKind, tx, tz, hazKind === 'caltrops' ? 1 : 0, 3, true, ability.damageMin);
      audioSystem.playSfx(ability.sfx ?? 'trap');
      combat.log.unshift(`${ability.icon} ${attacker.name} deploys ${ability.name} at (${tx}, ${tz})!`);
      if (!ability.freeAction) attacker.hasActed = true;
      if (ability.cooldown > 0 && !useAstrolabe) hero.cooldowns[ability.id] = ability.cooldown;
      else if (useAstrolabe) attacker.astrolabeUsed = true;
      this.autoAdvanceIfDone();
      this.rebuildOverlays();
      gameStore.emitChange();
      return;
    }

    // === LINE OF SIGHT CHECK ===
    const los = checkLineOfSight(zone, ax, az, tx, tz, combat.hazards);
    if (ability.kind !== 'melee' && ability.kind !== 'combo_charge' && ability.kind !== 'trap' && los === 'blocked') {
      gameStore.notifyToast('Line of sight is blocked by terrain, pillars, or smoke!', 'combat');
      return;
    }

    const elevDiff = getZoneHeight(zone, ax, az) - getZoneHeight(zone, tx, tz);
    const highGround = elevDiff > 0.65 ? (hero.classId === 'ranger' ? 3 : 2) : 0;
    const coverPenalty = hindered || los === 'hindered' ? -2 : 0;
    const isFireOrRadiant =
      ability.statusEffect === 'burning' ||
      ability.id === 'cleric_smite' ||
      ability.id === 'cleric_sanctify' ||
      ability.id === 'mage_bolt' ||
      ability.id === 'mage_flare' ||
      ability.id === 'mage_starfall';

    // Spawn 3D Tabletop Attack Choreography + Synchronized Impact VFX!
    const isPhysicalRanged = hero.classId === 'ranger' || hero.classId === 'rogue';
    const boltCol = isFireOrRadiant
      ? 0xf97316
      : ability.sfx === 'frost'
      ? 0x38bdf8
      : ability.sfx === 'bell'
      ? 0xfde047
      : 0xf1f5f9;
    const hitGroundY = getZoneHeight(zone, tx, tz);
    const pendingImpactEffects: Array<() => void> = [];
    const fireAllImpacts = () => {
      for (const fn of pendingImpactEffects) fn();
    };

    if (ability.kind === 'melee' || ability.kind === 'combo_charge') {
      const slashCol = isFireOrRadiant ? 0xfb923c : hero.classId === 'rogue' ? 0xc084fc : 0xfef08a;
      this.triggerMeleeLungeAnim(attacker, tx, tz, () => {
        this.spawnSlashArcVfx(tx, hitGroundY + 0.9, tz, ax, az, slashCol);
        this.spawnRingVfx(tx, hitGroundY + 0.16, tz, 0xef4444, 1.15);
        this.spawnSparksVfx(tx, hitGroundY + 0.85, tz, slashCol, 9);
        this.sceneMgr.triggerCameraShake(0.11, 0.16);
        fireAllImpacts();
      });
    } else if (ability.kind === 'ranged' || ability.kind === 'combo_strafe') {
      this.triggerCastRecoilAnim(attacker, tx, tz);
      this.spawnProjectileVfx(
        ax,
        ay,
        az,
        tx,
        ty,
        tz,
        boltCol,
        isPhysicalRanged ? 'arrow' : 'orb',
        () => {
          this.spawnRingVfx(tx, hitGroundY + 0.18, tz, boltCol, 1.25);
          this.spawnSparksVfx(tx, hitGroundY + 0.85, tz, boltCol, 10);
          this.sceneMgr.triggerCameraShake(0.09, 0.14);
          fireAllImpacts();
        }
      );
    } else if (ability.kind === 'aoe') {
      const ringCol =
        ability.groundHazard === 'ice'
          ? 0x38bdf8
          : ability.groundHazard === 'smoke'
          ? 0x94a3b8
          : ability.groundHazard === 'banner'
          ? 0xfacc15
          : 0xf97316;
      const rad =
        (ability.aoeRadius ?? 2.3) +
        (ability.id === 'cleric_sanctify' && gameStore.heroHasPassive(hero, 'monstrance_echo') ? 1.0 : 0);
      this.triggerCastRecoilAnim(attacker, tx, tz);
      this.spawnProjectileVfx(ax, ay, az, tx, hitGroundY + 0.4, tz, ringCol, 'orb', () => {
        this.spawnRingVfx(tx, hitGroundY + 0.18, tz, ringCol, rad);
        this.spawnSparksVfx(tx, hitGroundY + 0.6, tz, ringCol, 14);
        this.sceneMgr.triggerCameraShake(0.14, 0.20);
        fireAllImpacts();
      });
    }

    // Spawn any ground hazards attached to this ability
    if (ability.groundHazard) {
      this.spawnHazardPatch(
        ability.groundHazard,
        tx,
        tz,
        ability.groundHazard === 'banner' ? 0 : 1,
        3,
        true,
        4
      );
    }
    // Ignite Oil patch if Fire ability lands near oil!
    if (isFireOrRadiant) {
      this.igniteOilNear(tx, tz, 2.4);
      if (gameStore.heroHasPassive(hero, 'lantern_hearth_heal')) {
        this.spawnHazardPatch('hearth_tile', tx, tz, 0, 2, true, 3);
      }
    }

    // Dawn Consecration heals allies in radius; Smoke Bomb heals/guards Rogue
    if (ability.id === 'cleric_sanctify') {
      const rad = (ability.aoeRadius ?? 2.6) + (gameStore.heroHasPassive(hero, 'monstrance_echo') ? 1 : 0);
      for (const ally of combat.units.filter((u) => u.isHero && u.hp > 0)) {
        if (Math.hypot(ally.gridX - tx, ally.gridZ - tz) <= rad) {
          const heal = Math.round((ability.healAmount ?? 10) * (gameStore.hasBlessing('benediction') ? 1.25 : 1));
          ally.hp = Math.min(ally.maxHp, ally.hp + heal);
          const hS = gameStore.state.party[ally.heroIndex!];
          if (hS) hS.hp = ally.hp;
          statusSystem.remove(ally, 'hexed');
          this.emitPopup(ally.gridX, getZoneHeight(zone, ally.gridX, ally.gridZ) + 1.5, ally.gridZ, `+${heal} HP`, 'heal');
        }
      }
    }
    if (ability.id === 'rogue_smoke') {
      statusSystem.apply(attacker, 'guarded', 2, 1);
      if (ability.healAmount) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + ability.healAmount);
        hero.hp = attacker.hp;
      }
    }

    let scoredKill = false;
    let totalDmgSummary = 0;
    let hitCountSummary = 0;
    let lastVictimName = '';
    const bannerBuff = combat.hazards.some(
      (h) => h.kind === 'banner' && Math.hypot(h.x - attacker.gridX, h.z - attacker.gridZ) <= 3.2
    )
      ? 3
      : 0;
    const wineBuff = (attacker.wineBuffTurns ?? 0) > 0 ? 3 : 0;

    const applyDamage = (victim: CombatUnit) => {
      if (victim.uid === 'ground_pt' || victim.hp <= 0) return;

      const roll =
        ability.damageMin + Math.floor(Math.random() * (ability.damageMax - ability.damageMin + 1));

      // Status & Passive Combo Bonuses!
      let comboBonus = 0;
      let forceCrit = false;
      const comboNotes: string[] = [];

      // Knight Shatter vs Chilled
      if (ability.shatterChilled && statusSystem.has(victim, 'chilled')) {
        comboBonus += 4;
        statusSystem.remove(victim, 'chilled');
        comboNotes.push('SHATTER +4');
      }
      // Mireille Leyline Nova detonates Burning
      if (ability.detonateBurn && statusSystem.has(victim, 'burning')) {
        comboBonus += 5;
        comboNotes.push('DETONATE +5');
      }
      // Rogue Bonus vs Bleeding / Staggered
      if (ability.bonusVsBleed && (statusSystem.has(victim, 'bleeding') || statusSystem.has(victim, 'staggered'))) {
        comboBonus += 5;
        forceCrit = true;
        comboNotes.push('BLEED CRIT');
      }
      // Corinne Passive: Back-Alley Opportunist (+5 Flanking or Smoke)
      if (hero.classId === 'rogue') {
        const allyAdjacent = combat.units.some(
          (a) => a.isHero && a.uid !== attacker.uid && a.hp > 0 && Math.hypot(a.gridX - victim.gridX, a.gridZ - victim.gridZ) <= 1.9
        );
        const inSmoke = combat.hazards.some(
          (h) => h.kind === 'smoke' && Math.hypot(h.x - attacker.gridX, h.z - attacker.gridZ) <= 1.6
        );
        if (allyAdjacent || inSmoke) {
          comboBonus += 5;
          comboNotes.push('FLANK +5');
        }
      }
      // Brother Tomas Passive: Consecrated Censer (+4 vs Undead/Coven)
      const isOccultOrUndead = victim.def?.tier === 'occult' || victim.def?.tier === 'boss' || victim.def?.tier === 'miniboss';
      if (hero.classId === 'cleric' && isFireOrRadiant && isOccultOrUndead) {
        comboBonus += 4;
      }
      // Roman Silver-Vein Blade / Inquisitor Seal passive (+4 vs Undead/Coven, ignores Undying Grit)
      if (gameStore.heroHasPassive(hero, 'silver_bane') && isOccultOrUndead) {
        comboBonus += 4;
        victim.undyingGritUsed = true;
      }
      // Mark of the Quarry (+3 party damage)
      if ((victim.quarryMarkedTurns ?? 0) > 0) {
        comboBonus += 3;
      }
      // Hearth Blessings bonuses!
      if (gameStore.hasBlessing('hunters_blood') && victim.def?.tier === 'beast') comboBonus += 3;
      if (gameStore.hasBlessing('hearth_spark') && isFireOrRadiant) comboBonus += 2;
      if (
        gameStore.hasBlessing('winters_edge') &&
        (statusSystem.has(victim, 'chilled') || statusSystem.has(victim, 'bleeding'))
      ) {
        comboBonus += 2;
      }
      if (gameStore.hasBlessing('silver_tempered')) comboBonus += 2;

      const isCrit = forceCrit || Math.random() < (band.band === 'last_stand' ? 0.30 : 0.14);
      let rawDmg =
        roll +
        Math.floor((hero.attackBonus + band.atkDelta + bannerBuff + wineBuff) * 0.65) +
        highGround +
        coverPenalty +
        comboBonus;

      rawDmg = Math.round(rawDmg * statusSystem.getOutgoingDamageMultiplier(attacker));

      // Boss / Miniboss Damage Shields (Harmonic Ward & Petrified Shell)
      if (victim.harmonicWard && (ability.kind === 'ranged' || ability.kind === 'combo_strafe')) {
        if (ability.dispel) {
          victim.harmonicWard = false;
          comboNotes.push('WARD BROKEN!');
        } else {
          rawDmg = Math.max(2, Math.round(rawDmg * 0.5));
          comboNotes.push('WARDED');
        }
      } else if (victim.harmonicWard && (ability.kind === 'melee' || ability.kind === 'combo_charge')) {
        victim.harmonicWard = false;
        comboNotes.push('WARD SHATTERED!');
      }

      if (victim.petrifiedShell) {
        if (ability.statusEffect === 'staggered' || ability.dispel) {
          victim.petrifiedShell = false;
          comboNotes.push('SHELL CRACKED!');
        } else {
          rawDmg = Math.max(2, Math.round(rawDmg * 0.3));
        }
      }

      const preGuard = Math.max(3, isCrit ? Math.round(rawDmg * 1.45) : rawDmg);
      const { finalDamage } = statusSystem.filterIncomingDamage(victim, preGuard, isFireOrRadiant);
      let dmg = finalDamage;

      // Risen Roman Miner: Undying Grit (survives 1st fatal blow at 1 HP unless Radiant/Fire/Silver!)
      if (
        victim.asset === 'enemy_skeletal_miner' &&
        !victim.undyingGritUsed &&
        !isFireOrRadiant &&
        victim.hp - dmg <= 0
      ) {
        victim.undyingGritUsed = true;
        victim.hp = 1;
        this.emitPopup(victim.gridX, getZoneHeight(zone, victim.gridX, victim.gridZ) + 1.6, victim.gridZ, '💀 UNDYING GRIT!', 'status');
        combat.log.unshift(`💀 ${victim.name} defies death at 1 HP (use Fire/Radiant/Silver)!`);
        this.triggerHitFlash(victim);
        return;
      }

      victim.hp = Math.max(0, victim.hp - dmg);
      totalDmgSummary += dmg;
      hitCountSummary += 1;
      lastVictimName = shortUnitName(victim.name, false);

      // Bailiff's Shadow-Dirks: hitting Bleeding target refunds 1t on Shadow Lunge
      if (statusSystem.has(victim, 'bleeding') && gameStore.heroHasPassive(hero, 'bleed_refund_lunge')) {
        if ((hero.cooldowns.rogue_lunge ?? 0) > 0) hero.cooldowns.rogue_lunge -= 1;
      }

      // Yew Bow of the High Crag: high ground inflicts Chilled!
      if (highGround > 0 && gameStore.heroHasPassive(hero, 'high_crag_chill') && victim.hp > 0) {
        statusSystem.apply(victim, 'chilled', 1, 2);
      }

      const vy = getZoneHeight(zone, victim.gridX, victim.gridZ);
      const label =
        comboNotes.length > 0
          ? `${comboNotes[0]} -${dmg}`
          : highGround > 0
          ? `HIGH GROUND -${dmg}`
          : isCrit
          ? `CRIT -${dmg}!`
          : `-${dmg}`;
      const vxSnap = victim.gridX;
      const vzSnap = victim.gridZ;
      const tone = isCrit || comboNotes.length > 0 ? 'crit' : 'damage';
      pendingImpactEffects.push(() => {
        this.triggerHitFlinch(victim, ax, az);
        this.emitPopup(vxSnap, vy + 1.5, vzSnap, label, tone);
        if (isCrit) this.sceneMgr.triggerCameraShake(0.16, 0.22);
      });

      if (ability.markQuarry && victim.hp > 0) {
        victim.quarryMarkedTurns = 2;
        this.emitPopup(victim.gridX, vy + 1.95, victim.gridZ, '🎯 MARKED', 'status');
      }

      if (ability.knockback && victim.hp > 0) {
        this.pushUnitAwayFrom(victim, attacker.gridX, attacker.gridZ, ability.knockback);
        this.applyHazardStepEffects(victim);
      }

      if (ability.statusEffect && victim.hp > 0) {
        statusSystem.apply(victim, ability.statusEffect, ability.statusTurns ?? 2, ability.statusPotency ?? 3);
        if (ability.statusEffect === 'staggered') {
          victim.petrifiedShell = false;
          const hadTele = combat.telegraphs.some((t) => t.casterUid === victim.uid);
          if (hadTele) {
            combat.telegraphs = combat.telegraphs.filter((t) => t.casterUid !== victim.uid);
            combat.log.unshift(`⚡ ${attacker.name} STAGGERS ${victim.name} — telegraph INTERRUPTED!`);
            this.emitPopup(victim.gridX, vy + 1.95, victim.gridZ, '⚡ INTERRUPTED!', 'status');
          }
        }
      }

      combat.log.unshift(
        `${ability.icon} ${attacker.name} hits ${victim.name} with ${ability.name} for ${dmg} dmg${
          isCrit ? ' (CRIT!)' : ''
        }.`
      );

      if (victim.hp <= 0) {
        scoredKill = true;
        this.markEnemySlain(victim);
      }
    };

    // Execute across single target, piercing line, or AoE radius!
    if (ability.pierceLine) {
      // Heartseeker Draw: hits EVERY enemy near the 9-tile line segment from attacker through target!
      const dx = tx - ax;
      const dz = tz - az;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const hits = combat.units.filter((u) => {
        if (u.isHero || u.hp <= 0) return false;
        const proj = (u.gridX - ax) * ux + (u.gridZ - az) * uz;
        if (proj < 0.5 || proj > effRange + 0.5) return false;
        const perp = Math.abs((u.gridX - ax) * -uz + (u.gridZ - az) * ux);
        return perp <= 1.25;
      });
      hits.forEach(applyDamage);
    } else if (ability.kind === 'aoe') {
      const rad =
        (ability.aoeRadius ?? 2.5) +
        (ability.id === 'cleric_sanctify' && gameStore.heroHasPassive(hero, 'monstrance_echo') ? 1.0 : 0);
      const hits = combat.units.filter(
        (u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - tx, u.gridZ - tz) <= rad
      );
      hits.forEach(applyDamage);
    } else {
      applyDamage(target);
      // Bell-Bronze Monstrance: Tolling Bell hits 1 additional adjacent foe!
      if (ability.id === 'cleric_bell' && gameStore.heroHasPassive(hero, 'monstrance_echo')) {
        const extra = combat.units.find(
          (u) => !u.isHero && u.uid !== target.uid && u.hp > 0 && Math.hypot(u.gridX - target.gridX, u.gridZ - target.gridZ) <= 2.2
        );
        if (extra) applyDamage(extra);
      }
    }

    if (hitCountSummary > 0) {
      const targetDesc = hitCountSummary === 1 ? lastVictimName : `${hitCountSummary} foes`;
      this.emitCallout(
        `${ability.icon} ${shortUnitName(attacker.name, true)} → ${ability.name} (${targetDesc}: -${totalDmgSummary} DMG${scoredKill ? ' 💀' : ''})`,
        'hero'
      );
    }
    audioSystem.playSfx(ability.sfx ?? (ability.kind === 'ranged' ? 'magic' : 'sword'));

    // Cutpurse's Coup de Grâce: Reset cooldown & grant Free Move on kill!
    if (scoredKill && ability.resetOnKill) {
      hero.cooldowns[ability.id] = 0;
      attacker.hasMoved = false;
      combat.log.unshift(`💀 Coup de Grâce Reset! ${attacker.name} regains Move & resets cooldown!`);
    } else if (ability.cooldown > 0) {
      if (useAstrolabe) {
        attacker.astrolabeUsed = true;
        combat.log.unshift(`🧭 Corvin's Astrolabe grants zero cooldown on ${ability.name}!`);
      } else {
        hero.cooldowns[ability.id] = ability.cooldown;
      }
    }

    if (!ability.freeAction) attacker.hasActed = true;
    this.applyMireilleLeyResonance(hero, attacker);
    combat.log = combat.log.slice(0, 18);
    this.scheduleAutoAdvance();
    this.rebuildOverlays();
    this.checkCombatVictory();
    gameStore.emitChange();
  }

  private applyMireilleLeyResonance(hero: { classId: string; cooldowns: Record<string, number> }, unit: CombatUnit): void {
    if (hero.classId !== 'mage') return;
    const zone = this.streamer.activeZone;
    const h = getZoneHeight(zone, unit.gridX, unit.gridZ);
    const nearHearthOrHigh = h > 5.0 || zone.id === 'dungeon_crypt';
    if (!nearHearthOrHigh) return;
    for (const k of Object.keys(hero.cooldowns)) {
      if (hero.cooldowns[k] > 0) {
        hero.cooldowns[k] -= 1;
        break;
      }
    }
  }

  private markEnemySlain(victim: CombatUnit): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    combat.log.unshift(`💀 ${victim.name} is vanquished!`);
    gameStore.state.enemiesSlainCount += 1;

    // Torch-Acolyte: Fanatic Offering (heals nearby Witch/Warlock +10 HP on death!)
    if (victim.asset === 'enemy_coven_acolyte') {
      const bossAlly = combat.units.find(
        (u) =>
          !u.isHero &&
          u.hp > 0 &&
          (u.asset === 'enemy_coven_witch' || u.asset === 'enemy_coven_warlock')
      );
      if (bossAlly) {
        bossAlly.hp = Math.min(bossAlly.maxHp, bossAlly.hp + 10);
        combat.log.unshift(`🕯️ Fanatic Offering! ${victim.name}'s death heals ${bossAlly.name} (+10 HP)!`);
      }
    }

    if (victim.isSummon) {
      const sm = this.summonMeshes.get(victim.uid);
      if (sm) {
        this.triggerToppleAnim(sm, () => {
          this.summonGroup.remove(sm);
          this.summonMeshes.delete(victim.uid);
        });
      }
      return;
    }

    if (victim.worldInstanceIndex !== undefined) {
      const key = `${this.streamer.activeZone.id}:${victim.worldInstanceIndex}`;
      if (!gameStore.state.defeatedEnemyKeys.includes(key)) {
        gameStore.state.defeatedEnemyKeys.push(key);
      }
      const prop = this.streamer.getPropEntry(victim.worldInstanceIndex);
      const idx = victim.worldInstanceIndex;
      if (prop) {
        this.triggerToppleAnim(prop.group, () => this.streamer.hideDefeatedEnemy(idx));
      } else {
        this.streamer.hideDefeatedEnemy(idx);
      }
    }
  }

  private scheduleAutoAdvance(): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party') return;
    const cur = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex);
    if (!cur || !cur.hasActed) return;
    // Wait a crisp 0.55s beat so you WATCH your attack land before smoothly stepping to the next ready hero!
    const nextReady = combat.units.find(
      (u) => u.isHero && u.hp > 0 && !u.hasActed && u.heroIndex !== combat.activeHeroIndex
    );
    if (nextReady) {
      this.autoAdvanceTimer = 0.55;
    }
  }

  private autoAdvanceIfDone(): void {
    const combat = gameStore.state.combat;
    if (!combat || combat.turn !== 'party') return;
    const cur = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex);
    if (!cur || !cur.hasActed) return;
    const nextReady = combat.units.find(
      (u) => u.isHero && u.hp > 0 && !u.hasActed && u.heroIndex !== combat.activeHeroIndex
    );
    if (nextReady?.heroIndex !== undefined) {
      combat.activeHeroIndex = nextReady.heroIndex;
      gameStore.selectHero(nextReady.heroIndex);
      const hero = gameStore.state.party[nextReady.heroIndex];
      combat.selectedAbilityId = getActiveHeroAbilities(hero)[0].id;
      this.rebuildOverlays();
      this.focusActiveHero(false);
      gameStore.emitChange();
    }
  }

  public endPartyTurn(): void {
    const combat = gameStore.state.combat;
    if (!combat || !combat.active || combat.turn !== 'party') return;
    this.shoveMode = false;
    this.autoAdvanceTimer = 0;
    combat.selectedThrowableId = null;
    combat.turn = 'enemy';
    this.clearOverlays();

    // Build sequential enemy turn queue: telegraphs -> each living enemy one by one -> finish round!
    this.enemyTurnQueue = [];
    for (const tele of combat.telegraphs) {
      this.enemyTurnQueue.push({ kind: 'telegraph', tele });
    }
    combat.telegraphs = [];
    for (const e of combat.units) {
      if (!e.isHero && e.hp > 0) {
        this.enemyTurnQueue.push({ kind: 'enemy', uid: e.uid });
      }
    }
    this.enemyTurnQueue.push({ kind: 'finish_round' });
    this.actingEnemyUid = null;
    this.enemyTurnDueMs = performance.now() + 340;
    this.emitCallout(`🔴 Enemy Turn — Round ${combat.round}`, 'turn');
    combat.log.unshift(`--- Enemy Turn (Round ${combat.round}) ---`);
    gameStore.emitChange();
  }

  public retreatFromCombat(): void {
    if (!gameStore.state.combat) return;
    this.enemyTurnQueue = [];
    this.actingEnemyUid = null;
    this.autoAdvanceTimer = 0;
    this.clearOverlays();
    this.clearBeacons();
    this.clearHazardsAndSummons();
    gameStore.state.combat = null;
    gameStore.setMode('exploration');
    gameStore.notifyToast('Party disengaged from skirmish.', 'info');
  }

  public update(dt: number, timeSec: number): void {
    // 1. Active 3D Combat VFX (Projectiles w/ wake trails, Slash Arcs, Impact Sparks, Shockwave Rings)
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const fx = this.vfxList[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / fx.duration);
      if (fx.kind === 'projectile') {
        const arc = fx.arcHeight ?? 0.65;
        const prevPos = fx.mesh.position.clone();
        fx.mesh.position.lerpVectors(fx.start, fx.end, t);
        fx.mesh.position.y += Math.sin(t * Math.PI) * arc;
        // Orient arrow/bolt cleanly along its live velocity vector!
        const dir = fx.mesh.position.clone().sub(prevPos);
        if (dir.lengthSq() > 1e-6) {
          fx.mesh.lookAt(fx.mesh.position.clone().add(dir));
        }
        // Subtle glowing wake sparks along flight path
        fx.trailAccum = (fx.trailAccum ?? 0) + dt;
        if (fx.trailAccum >= 0.045 && t < 0.92) {
          fx.trailAccum = 0;
          this.spawnWakeMote(fx.mesh.position, fx.color ?? 0xf97316);
        }
        if (t >= 1 && !fx.impactFired) {
          fx.impactFired = true;
          fx.onImpact?.();
        }
      } else if (fx.kind === 'slash') {
        // Sweeping tabletop melee weapon arc!
        const ease = 1 - (1 - t) * (1 - t);
        fx.mesh.scale.setScalar(0.65 + ease * 0.72);
        fx.mesh.rotation.y += dt * 7.5;
        const mat = (fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (mat) mat.opacity = Math.max(0, 0.92 * (1 - t));
      } else if (fx.kind === 'spark') {
        if (fx.velocity) {
          fx.mesh.position.addScaledVector(fx.velocity, dt);
          fx.velocity.y -= 9.5 * dt;
        }
        const sc = Math.max(0.05, 1 - t);
        fx.mesh.scale.setScalar(sc);
        const mat = (fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (mat) mat.opacity = Math.max(0, 0.95 * (1 - t));
      } else {
        const sc = 0.3 + t * 1.25;
        fx.mesh.scale.set(sc, sc, sc);
        const mat = (fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial;
        if (mat) mat.opacity = Math.max(0, 0.78 * (1 - t));
      }
      if (t >= 1) {
        this.vfxGroup.remove(fx.mesh);
        fx.mesh.traverse((c) => {
          const m = c as THREE.Mesh;
          if (m.isMesh) {
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else (m.material as THREE.Material)?.dispose();
          }
        });
        this.vfxList.splice(i, 1);
      }
    }

    // 2. HeroClix-Style Tabletop Miniature Animations (Hop-Walk, Melee Windup-Lunge, Cast Recoil, Flinch, KO Topple)
    for (let i = this.animList.length - 1; i >= 0; i--) {
      const a = this.animList[i];
      a.age += dt;
      const t = Math.min(1, a.age / a.duration);

      if (a.kind === 'hop_walk') {
        const hops = a.hops ?? 2;
        if (a.waypoints && a.waypoints.length >= 2) {
          const segs = a.waypoints.length - 1;
          const f = t * segs;
          const idx = Math.min(segs - 1, Math.floor(f));
          const segT = f - idx;
          const p0 = a.waypoints[idx];
          const p1 = a.waypoints[idx + 1];
          a.obj.position.lerpVectors(p0, p1, segT);
          const sdx = p1.x - p0.x;
          const sdz = p1.z - p0.z;
          if (sdx * sdx + sdz * sdz > 0.001) {
            a.obj.rotation.y = Math.atan2(sdx, sdz);
          }
        } else {
          a.obj.position.lerpVectors(a.startPos, a.endPos, t);
          if (a.targetYaw !== undefined) a.obj.rotation.y = a.targetYaw;
        }
        const hopWave = Math.abs(Math.sin(t * Math.PI * hops));
        a.obj.position.y += hopWave * 0.24;
        a.obj.rotation.x = 0.14 * Math.sin(t * Math.PI);
        a.obj.rotation.z = Math.sin(t * Math.PI * hops * 2) * 0.08 * (1 - t * 0.3);
      } else if (a.kind === 'melee_lunge') {
        // 3-beat tabletop choreography: Windup (0..0.28) -> Slam Lunge (0.28..0.56) -> Spring Recover (0.56..1.0)
        const yaw = a.targetYaw ?? a.baseRotY;
        if (t < 0.28) {
          const u = t / 0.28;
          a.obj.position.copy(a.startPos);
          a.obj.rotation.x = -0.26 * u;
          a.obj.rotation.y = yaw - 0.30 * u;
          a.obj.rotation.z = 0;
        } else if (t < 0.58) {
          const u = (t - 0.28) / 0.30;
          const ease = u * (2 - u);
          a.obj.position.lerpVectors(a.startPos, a.endPos, ease);
          a.obj.position.y += Math.sin(u * Math.PI) * 0.28;
          a.obj.rotation.x = -0.26 + 0.60 * ease;
          a.obj.rotation.y = yaw - 0.30 + 0.66 * ease;
          if (t >= 0.48 && !a.impactFired) {
            a.impactFired = true;
            a.onImpact?.();
          }
        } else {
          if (!a.impactFired) {
            a.impactFired = true;
            a.onImpact?.();
          }
          const u = (t - 0.58) / 0.42;
          const ease = u * (2 - u);
          a.obj.position.lerpVectors(a.endPos, a.startPos, ease);
          a.obj.position.y += Math.sin(u * Math.PI) * 0.10;
          a.obj.rotation.x = 0.34 * (1 - ease);
          a.obj.rotation.y = yaw + 0.36 * (1 - ease);
          a.obj.rotation.z = 0;
        }
      } else if (a.kind === 'cast_recoil') {
        const yaw = a.targetYaw ?? a.baseRotY;
        a.obj.rotation.y = yaw;
        if (t < 0.30) {
          const u = t / 0.30;
          a.obj.rotation.x = 0.12 * u;
        } else if (t < 0.65) {
          const u = (t - 0.30) / 0.35;
          a.obj.rotation.x = 0.12 - 0.36 * u;
          a.obj.position.y = a.startPos.y + Math.sin(u * Math.PI) * 0.08;
        } else {
          const u = (t - 0.65) / 0.35;
          a.obj.rotation.x = -0.24 * (1 - u);
          a.obj.position.y = a.startPos.y;
        }
      } else if (a.kind === 'cast_rise') {
        const rise = Math.sin(t * Math.PI);
        a.obj.position.set(a.startPos.x, a.startPos.y + rise * 0.24, a.startPos.z);
        a.obj.rotation.x = -0.16 * rise;
      } else if (a.kind === 'hit_flinch') {
        const kick = Math.sin(t * Math.PI);
        a.obj.position.lerpVectors(a.startPos, a.endPos, kick);
        a.obj.position.y += kick * 0.14;
        a.obj.rotation.x = -0.34 * kick;
        a.obj.rotation.z = 0.16 * kick;
      } else if (a.kind === 'topple') {
        const ease = t * t;
        a.obj.rotation.x = -ease * 1.38;
        a.obj.position.y = a.startPos.y + Math.sin(t * Math.PI) * 0.12;
        if (t > 0.65) {
          const fade = (t - 0.65) / 0.35;
          a.obj.scale.setScalar(Math.max(0.05, 1 - fade * 0.85));
        }
      }

      if (t >= 1) {
        if (a.kind === 'topple') {
          a.obj.rotation.set(0, a.baseRotY, 0);
          a.obj.scale.setScalar(1);
        } else if (a.kind === 'hop_walk') {
          a.obj.position.copy(a.endPos);
          a.obj.rotation.x = 0;
          a.obj.rotation.z = 0;
        } else {
          a.obj.position.copy(a.startPos);
          a.obj.rotation.x = 0;
          a.obj.rotation.z = 0;
          if (a.targetYaw !== undefined) a.obj.rotation.y = a.targetYaw;
        }
        if (a.heroIndex !== undefined) {
          this.streamer.setHeroAnimLock(a.heroIndex, false, a.endPos.x, a.endPos.z);
        }
        a.onDone?.();
        this.animList.splice(i, 1);
      }
    }

    const combat = gameStore.state.combat;
    if (!combat || !combat.active) return;

    // 3. Animate 3D Active-Hero / Acting-Enemy Beacon & Pulsing Target Reticles!
    if (this.activeBeaconMesh) {
      const pulse = 1.0 + Math.sin(timeSec * 5.2) * 0.08;
      const ring = this.activeBeaconMesh.children[0];
      const arrow = this.activeBeaconMesh.children[1];
      if (ring) ring.scale.set(pulse, pulse, 1);
      if (arrow) {
        arrow.position.y = 2.05 + Math.sin(timeSec * 4.5) * 0.14;
        arrow.rotation.y = timeSec * 2.2;
      }
    }
    for (let i = 0; i < this.targetReticleMeshes.length; i++) {
      const rt = this.targetReticleMeshes[i];
      const sc = 1.0 + Math.sin(timeSec * 6.5 + i * 0.9) * 0.09;
      rt.scale.set(sc, sc, 1);
    }

    // Gentle hover on summons & floating status cues
    this.statusCueGroup.children.forEach((c, idx) => {
      c.position.y += Math.sin(timeSec * 4 + idx) * 0.002;
    });

    this.streamer.syncPartyPositions(timeSec);

    // Delayed auto-advance after player attack finishes landing
    if (combat.turn === 'party' && this.autoAdvanceTimer > 0) {
      this.autoAdvanceTimer -= dt;
      if (this.autoAdvanceTimer <= 0) {
        this.autoAdvanceTimer = 0;
        this.autoAdvanceIfDone();
      }
    }

    // Sequential Paced Enemy Turn Queue!
    if (combat.turn === 'enemy' && this.enemyTurnQueue.length > 0) {
      if (performance.now() >= this.enemyTurnDueMs) {
        this.stepEnemyTurnQueue();
      }
    }
  }

  private stepEnemyTurnQueue(): void {
    const combat = gameStore.state.combat;
    if (!combat || !combat.active || combat.turn !== 'enemy') return;
    const step = this.enemyTurnQueue.shift();
    if (!step) return;

    if (step.kind === 'telegraph') {
      const didDetonate = this.executeTelegraphStep(step.tele);
      this.enemyTurnDueMs = performance.now() + (didDetonate ? 560 : 80);
      gameStore.emitChange();
      return;
    }

    if (step.kind === 'enemy') {
      const enemy = combat.units.find((u) => u.uid === step.uid && !u.isHero && u.hp > 0);
      if (!enemy) {
        this.enemyTurnDueMs = performance.now() + 40;
        return;
      }
      this.actingEnemyUid = enemy.uid;
      this.rebuildBeacons();
      const didAct = this.executeSingleEnemyStep(enemy);
      this.checkCombatVictory();
      if (!gameStore.state.combat) return;
      this.enemyTurnDueMs = performance.now() + (didAct ? 680 : 280);
      gameStore.emitChange();
      return;
    }

    if (step.kind === 'finish_round') {
      this.actingEnemyUid = null;
      this.finishEnemyTurnRound();
    }
  }

  private executeTelegraphStep(tele: BossTelegraph): boolean {
    const combat = gameStore.state.combat;
    if (!combat) return false;
    const zone = this.streamer.activeZone;
    const heroes = combat.units.filter((u) => u.isHero && u.hp > 0);
    const caster = combat.units.find((u) => u.uid === tele.casterUid && u.hp > 0);
    if (!caster || statusSystem.has(caster, 'staggered')) return false;

    let hitAny = false;
    const mid = tele.tiles[Math.floor(tele.tiles.length / 2)];
    if (mid) {
      const my = getZoneHeight(zone, mid.x, mid.z);
      this.spawnRingVfx(mid.x, my + 0.2, mid.z, 0xdc2626, 3.0);
      this.spawnSparksVfx(mid.x, my + 0.7, mid.z, 0xf97316, 16);
      this.sceneMgr.triggerCameraShake(0.18, 0.24);
    }
    this.emitCallout(`💥 ${shortUnitName(tele.casterName, false)} unleashes ${tele.abilityName}!`, 'enemy');
    for (const h of heroes) {
      if (h.hp <= 0) continue;
      const inDanger = tele.tiles.some((pt) => Math.hypot(pt.x - h.gridX, pt.z - h.gridZ) <= 0.85);
      if (!inDanger) continue;
      if (tele.requiresLoS && tele.originX !== undefined && tele.originZ !== undefined) {
        const los = checkLineOfSight(zone, tele.originX, tele.originZ, h.gridX, h.gridZ, combat.hazards);
        if (los === 'blocked') {
          combat.log.unshift(`🏛️ ${h.name} shelters behind a crypt pillar from ${tele.abilityName}!`);
          this.emitPopup(h.gridX, getZoneHeight(zone, h.gridX, h.gridZ) + 1.6, h.gridZ, '🏛️ SHELTERED!', 'status');
          continue;
        }
      }
      hitAny = true;
      const raw = tele.damageMin + Math.floor(Math.random() * (tele.damageMax - tele.damageMin + 1));
      const mit = Math.max(0, Math.floor((h.defense + statusSystem.getDefenseDelta(h) - 10) * 0.42));
      const dmg = Math.max(4, raw - mit);
      this.damageHeroUnit(h, dmg, `${tele.casterName}'s ${tele.abilityName}`, true, caster.gridX, caster.gridZ);
      if (tele.statusEffect && h.hp > 0) {
        statusSystem.apply(h, tele.statusEffect, 2, 3, this.getHeroImmunities(h));
      }
      if (tele.knockback && h.hp > 0) {
        this.pushUnitAwayFrom(h, caster.gridX, caster.gridZ, tele.knockback);
      }
    }
    if (!hitAny) {
      combat.log.unshift(`🛡️ Your party evaded ${tele.casterName}'s ${tele.abilityName}!`);
    }
    audioSystem.playSfx('fire');
    return true;
  }

  private executeSingleEnemyStep(enemy: CombatUnit): boolean {
    const combat = gameStore.state.combat;
    if (!combat || enemy.hp <= 0) return false;
    const zone = this.streamer.activeZone;

    // Tick DoT statuses (Burning)
    const ticks = statusSystem.tickTurnStatuses(enemy);
    for (const tk of ticks) {
      this.emitPopup(enemy.gridX, getZoneHeight(zone, enemy.gridX, enemy.gridZ) + 1.5, enemy.gridZ, `🔥 -${tk.damage}`, 'status');
    }
    if (enemy.hp <= 0) {
      this.markEnemySlain(enemy);
      return true;
    }

    if (statusSystem.has(enemy, 'staggered')) {
      this.emitCallout(`⚡ ${shortUnitName(enemy.name, false)} is Staggered!`, 'enemy');
      combat.log.unshift(`⚡ ${enemy.name} is Staggered and loses its action!`);
      return false;
    }

    // Spectral Sheep-Wisp marches toward Hollow Shepherd to heal him!
    if (enemy.summonKind === 'sheep_wisp') {
      const shepherd = combat.units.find((u) => u.asset === 'enemy_wicker_fiend' && u.hp > 0);
      if (shepherd) {
        const d = Math.hypot(shepherd.gridX - enemy.gridX, shepherd.gridZ - enemy.gridZ);
        if (d <= 2.2) {
          shepherd.hp = Math.min(shepherd.maxHp, shepherd.hp + 12);
          enemy.hp = 0;
          this.markEnemySlain(enemy);
          this.emitCallout(`🐑 Sheep-Wisp heals Hollow Shepherd (+12 HP)!`, 'enemy');
          combat.log.unshift(`🐑 Spectral Sheep-Wisp merges into the Hollow Shepherd (+12 HP)!`);
          return true;
        } else {
          this.stepEnemyToward(enemy, shepherd.gridX, shepherd.gridZ, 3, true);
          return false;
        }
      }
    }

    const livingHeroes = combat.units.filter((u) => u.isHero && u.hp > 0);
    if (livingHeroes.length === 0) return false;

    const taunter = livingHeroes.find((h) => (h.tauntTurns ?? 0) > 0);
    let target = taunter ?? livingHeroes[0];
    if (!taunter) {
      let bestD = Infinity;
      for (const h of livingHeroes) {
        const d = Math.hypot(h.gridX - enemy.gridX, h.gridZ - enemy.gridZ);
        if (d < bestD) {
          bestD = d;
          target = h;
        }
      }
    }
    const bestD = Math.hypot(target.gridX - enemy.gridX, target.gridZ - enemy.gridZ);
    const hpRatio = enemy.hp / enemy.maxHp;

    // 13. MASTER CORVIN (3-Band Watchtower Boss)
    if (enemy.asset === 'enemy_coven_warlock') {
      if (hpRatio <= 0.66 && !enemy.phase2Triggered) {
        enemy.phase2Triggered = true;
        this.spawnCombatSummon('acolyte', enemy.gridX - 2, enemy.gridZ + 1, 'Beacon Torch-Acolyte');
        this.spawnCombatSummon('acolyte', enemy.gridX + 2, enemy.gridZ + 1, 'Beacon Torch-Acolyte');
        audioSystem.playSfx('telegraph');
        this.emitCallout(`🔥 Master Corvin summons 2 Torch-Acolytes!`, 'enemy');
        combat.log.unshift(`🔥 BAND II: Master Corvin ignites the Seventh Beacon — 2 Torch-Acolytes summoned!`);
      }
      if (combat.round % 2 === 1 && bestD <= 10.5) {
        const tiles = this.buildLineTiles(enemy.gridX, enemy.gridZ, target.gridX, target.gridZ, 8);
        if (hpRatio <= 0.33) {
          for (let k = -2; k <= 2; k++) {
            tiles.push({ x: target.gridX + k, z: target.gridZ });
            tiles.push({ x: target.gridX, z: target.gridZ + k });
          }
        }
        combat.telegraphs.push({
          casterUid: enemy.uid,
          casterName: enemy.name,
          abilityName: hpRatio <= 0.33 ? 'Overcharged Resonance Cross-Beam' : 'Acoustic Resonance Beam',
          tiles,
          damageMin: enemy.damageMin + 5,
          damageMax: enemy.damageMax + 7,
          statusEffect: 'burning',
        });
        this.triggerCastRiseAnim(enemy);
        audioSystem.playSfx('telegraph');
        this.emitCallout(`⚠️ ${shortUnitName(enemy.name, false)} charges Resonance Beam!`, 'enemy');
        combat.log.unshift(`⚠️ ${enemy.name} charges Acoustic Resonance Beam! Step off crimson tiles or Stagger!`);
        return true;
      }
    }

    // 14. THE HOLLOW SHEPHERD (3-Band Final Boss)
    if (enemy.asset === 'enemy_wicker_fiend') {
      if (hpRatio <= 0.66 && !enemy.phase2Triggered) {
        enemy.phase2Triggered = true;
        this.spawnCombatSummon('sheep_wisp', enemy.gridX - 4, enemy.gridZ + 3, 'Spectral Sheep-Wisp');
        this.spawnCombatSummon('sheep_wisp', enemy.gridX + 4, enemy.gridZ + 3, 'Spectral Sheep-Wisp');
        this.spawnCombatSummon('sheep_wisp', enemy.gridX, enemy.gridZ - 4, 'Spectral Sheep-Wisp');
        audioSystem.playSfx('telegraph');
        this.emitCallout(`🐑 Hollow Shepherd summons 3 Spectral Sheep-Wisps!`, 'enemy');
        combat.log.unshift(`🐑 BAND II — Call of the Thirty-Nine! Intercept the 3 Sheep-Wisps before they heal him!`);
      }
      if (hpRatio <= 0.33 && combat.round % 2 === 1) {
        const tiles: Array<{ x: number; z: number }> = [];
        for (let dz = -4; dz <= 4; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            if (Math.hypot(dx, dz) <= 4.3 && isTileWalkable(zone, enemy.gridX + dx, enemy.gridZ + dz)) {
              tiles.push({ x: enemy.gridX + dx, z: enemy.gridZ + dz });
            }
          }
        }
        combat.telegraphs.push({
          casterUid: enemy.uid,
          casterName: enemy.name,
          abilityName: 'Requiem of Ash (Hide Behind Pillars!)',
          tiles,
          damageMin: 18,
          damageMax: 26,
          statusEffect: 'hexed',
          requiresLoS: true,
          originX: enemy.gridX,
          originZ: enemy.gridZ,
        });
        this.triggerCastRiseAnim(enemy);
        audioSystem.playSfx('telegraph');
        this.emitCallout(`⚠️ Hollow Shepherd channels REQUIEM OF ASH!`, 'enemy');
        combat.log.unshift(`⚠️ BAND III: Hollow Shepherd channels REQUIEM OF ASH! Shelter behind Crypt Pillars!`);
        return true;
      }
      if (combat.round === 1) {
        combat.braziersLit = false;
        this.triggerCastRiseAnim(enemy);
        this.pullUnitToward(target, enemy.gridX, enemy.gridZ, 3);
        this.emitCallout(`🌑 Hollow Shepherd snuffs the Crypt Braziers!`, 'enemy');
        combat.log.unshift(`🌑 Hearth-Snuff Darkness! Crypt braziers extinguished & ${target.name} yanked by Crook!`);
        return true;
      }
    }

    // 3. CORRUPTED CAVE BEAR (Miniboss)
    if (enemy.asset === 'enemy_mountain_bear') {
      if (hpRatio <= 0.5 && !enemy.enragedTriggered) {
        enemy.enragedTriggered = true;
        enemy.moveRange += 2;
        enemy.damageMin += 4;
        enemy.damageMax += 4;
        combat.log.unshift(`🐻 ENRAGED ROAR! ${enemy.name} surges (+2 Move, +4 Dmg)!`);
      }
      if (combat.round % 2 === 1 && bestD <= 7.5) {
        const tiles = this.buildSquareTiles(target.gridX, target.gridZ, 1);
        combat.telegraphs.push({
          casterUid: enemy.uid,
          casterName: enemy.name,
          abilityName: 'Crag-Shaker Slam',
          tiles,
          damageMin: enemy.damageMin + 4,
          damageMax: enemy.damageMax + 6,
          statusEffect: 'bleeding',
          knockback: 1,
        });
        this.triggerCastRiseAnim(enemy);
        audioSystem.playSfx('telegraph');
        this.emitCallout(`⚠️ ${shortUnitName(enemy.name, false)} prepares Crag-Shaker Slam!`, 'enemy');
        combat.log.unshift(`⚠️ ${enemy.name} rears up for Crag-Shaker Slam! Clear the crimson tiles!`);
        return true;
      }
    }

    // 2. TUSKED MOUNTAIN BOAR
    if (enemy.asset === 'enemy_wild_boar' && combat.round % 2 === 1 && bestD <= 5.5) {
      const tiles = this.buildLineTiles(enemy.gridX, enemy.gridZ, target.gridX, target.gridZ, 4);
      combat.telegraphs.push({
        casterUid: enemy.uid,
        casterName: enemy.name,
        abilityName: 'Tusker Gore-Charge',
        tiles,
        damageMin: enemy.damageMin + 3,
        damageMax: enemy.damageMax + 5,
        statusEffect: 'staggered',
        knockback: 1,
      });
      this.triggerCastRiseAnim(enemy);
      audioSystem.playSfx('telegraph');
      this.emitCallout(`🐗 ${shortUnitName(enemy.name, false)} telegraphs Gore-Charge!`, 'enemy');
      combat.log.unshift(`🐗 ${enemy.name} paws the earth — Tusker Gore-Charge telegraphed!`);
      return true;
    }

    // 12. CLOISTER STONE GARGOYLE
    if (enemy.asset === 'enemy_stone_gargoyle') {
      if (enemy.petrifiedShell) {
        enemy.hp = Math.min(enemy.maxHp, enemy.hp + 8);
        enemy.petrifiedShell = false;
        this.emitCallout(`🗿 ${shortUnitName(enemy.name, false)} mends +8 HP!`, 'enemy');
        combat.log.unshift(`🗿 ${enemy.name} mends +8 HP inside its Petrified Shell!`);
      } else if (combat.round % 2 === 0) {
        enemy.petrifiedShell = true;
        this.triggerCastRiseAnim(enemy);
        this.emitCallout(`🗿 ${shortUnitName(enemy.name, false)} hardens into Stone Shell!`, 'enemy');
        combat.log.unshift(`🗿 ${enemy.name} hardens into Petrified Shell (70% resist — Stagger to break!)`);
        return true;
      } else if (livingHeroes.length > 1) {
        const backline = [...livingHeroes].sort((a, b) => a.defense - b.defense)[0];
        target = backline;
        this.stepEnemyToward(enemy, target.gridX, target.gridZ, 6, true);
      }
    }

    // 5. BRIGAND CROSSBOWMAN kite / general chase
    if (enemy.asset === 'enemy_brigand_archer' && bestD <= 2.4 && !statusSystem.has(enemy, 'rooted')) {
      const awayX = enemy.gridX + Math.sign(enemy.gridX - target.gridX) * 2;
      const awayZ = enemy.gridZ + Math.sign(enemy.gridZ - target.gridZ) * 2;
      this.stepEnemyToward(enemy, awayX, awayZ, 2, false);
    } else if (bestD > enemy.attackRange && !statusSystem.has(enemy, 'rooted')) {
      const ignoreTerrain = enemy.asset === 'enemy_river_wraith' || enemy.asset === 'enemy_crypt_ghoul';
      const effMove = Math.max(1, enemy.moveRange + statusSystem.getMovePenalty(enemy));
      const step = Math.min(effMove, Math.max(0, bestD - Math.max(1.4, enemy.attackRange - 0.5)));
      this.stepEnemyToward(enemy, target.gridX, target.gridZ, step, ignoreTerrain);
    }

    // === EXECUTE ENEMY ATTACK ===
    const newDist = Math.hypot(target.gridX - enemy.gridX, target.gridZ - enemy.gridZ);
    if (newDist <= enemy.attackRange + 0.65) {
      let raw = enemy.damageMin + Math.floor(Math.random() * (enemy.damageMax - enemy.damageMin + 1));
      if (enemy.asset === 'enemy_dire_wolf') {
        const pack = combat.units.some(
          (o) => o.uid !== enemy.uid && o.asset === 'enemy_dire_wolf' && o.hp > 0 && Math.hypot(o.gridX - target.gridX, o.gridZ - target.gridZ) <= 2.2
        );
        if (pack) raw += 2;
      }
      if (!combat.braziersLit) raw += 3;

      raw = Math.round(raw * statusSystem.getOutgoingDamageMultiplier(enemy));
      const armorPierce = enemy.asset === 'enemy_skeletal_miner' ? 4 : 0;
      const effDef = Math.max(8, target.defense + statusSystem.getDefenseDelta(target) - armorPierce);
      const mitigation = Math.max(0, Math.floor((effDef - 10) * 0.45));
      const dmg = Math.max(2, raw - mitigation);

      const dealt = this.damageHeroUnit(target, dmg, enemy.name, enemy.asset.includes('coven'), enemy.gridX, enemy.gridZ, true);
      const tx = target.gridX;
      const tz = target.gridZ;
      const ty = getZoneHeight(zone, tx, tz);
      const isRangedEnemy = enemy.attackRange > 2.5;
      const isArrowEnemy = enemy.asset === 'enemy_brigand_archer';
      const projCol = isArrowEnemy ? 0xe2e8f0 : enemy.asset.includes('acolyte') ? 0xf97316 : 0xc084fc;

      const onHitVisual = () => {
        this.triggerHitFlinch(target, enemy.gridX, enemy.gridZ);
        if (!isRangedEnemy) {
          this.spawnSlashArcVfx(tx, ty + 0.9, tz, enemy.gridX, enemy.gridZ, 0xef4444);
        } else {
          this.spawnRingVfx(tx, ty + 0.18, tz, projCol, 1.15);
        }
        this.spawnSparksVfx(tx, ty + 0.85, tz, isRangedEnemy ? projCol : 0xfca5a5, 8);
        this.sceneMgr.triggerCameraShake(0.10, 0.15);
        this.emitPopup(tx, ty + 1.5, tz, `-${dealt}`, 'damage');
        audioSystem.playSfx(isArrowEnemy ? 'bow' : isRangedEnemy ? 'magic' : 'sword');
      };

      if (isRangedEnemy) {
        this.triggerCastRecoilAnim(enemy, tx, tz);
        this.spawnProjectileVfx(
          enemy.gridX,
          getZoneHeight(zone, enemy.gridX, enemy.gridZ) + 1.1,
          enemy.gridZ,
          tx,
          ty + 1.0,
          tz,
          projCol,
          isArrowEnemy ? 'arrow' : 'orb',
          onHitVisual
        );
      } else {
        this.triggerMeleeLungeAnim(enemy, tx, tz, onHitVisual);
      }

      this.emitCallout(
        `${isArrowEnemy ? '🏹' : isRangedEnemy ? '🔮' : '⚔️'} ${shortUnitName(enemy.name, false)} hits ${shortUnitName(target.name, true)} (-${dealt} DMG)`,
        'enemy'
      );

      const imm = this.getHeroImmunities(target);
      if (enemy.asset === 'enemy_dire_wolf') statusSystem.apply(target, 'bleeding', 2, 3, imm);
      if (enemy.asset === 'enemy_brigand') this.pullUnitToward(target, enemy.gridX, enemy.gridZ, 1);
      if (enemy.asset === 'enemy_brigand_archer') statusSystem.apply(target, 'chilled', 2, 2, imm);
      if (enemy.asset === 'enemy_coven_acolyte') {
        this.spawnHazardPatch('fire', target.gridX, target.gridZ, 0, 2, false, 4);
        statusSystem.apply(target, 'burning', 2, 4, imm);
      }
      if (enemy.asset === 'enemy_coven_witch') {
        statusSystem.apply(target, 'hexed', 2, 1, imm);
        statusSystem.apply(target, 'rooted', 1, 1, imm);
        for (const adj of livingHeroes) {
          if (adj.uid !== target.uid && Math.hypot(adj.gridX - target.gridX, adj.gridZ - target.gridZ) <= 2.0) {
            statusSystem.apply(adj, 'hexed', 2, 1, this.getHeroImmunities(adj));
          }
        }
      }
      if (enemy.asset === 'enemy_river_wraith') statusSystem.apply(target, 'chilled', 2, 2, imm);
      if (enemy.asset === 'enemy_crypt_ghoul') {
        statusSystem.apply(target, 'bleeding', 2, 3, imm);
        enemy.hp = Math.min(enemy.maxHp, enemy.hp + Math.max(2, Math.round(dealt * 0.5)));
      }
      if (enemy.asset === 'enemy_abbey_penitent' && !gameStore.hasBlessing('unshaken')) {
        const hS = gameStore.state.party[target.heroIndex!];
        if (hS) {
          for (const k of Object.keys(hS.cooldowns)) {
            if (hS.cooldowns[k] > 0) hS.cooldowns[k] += 1;
          }
          combat.log.unshift(`🔔 Dirge Toll drains ${target.name}'s active cooldowns (+1t)!`);
        }
      }

      // Alaric's Iron Riposte counter-attack!
      if (!isRangedEnemy && (target.riposteCharges ?? 0) > 0 && target.hp > 0) {
        target.riposteCharges = (target.riposteCharges ?? 1) - 1;
        const counterDmg = 9 + Math.floor(Math.random() * 5);
        enemy.hp = Math.max(0, enemy.hp - counterDmg);
        this.triggerHitFlinch(enemy, target.gridX, target.gridZ);
        this.emitPopup(enemy.gridX, getZoneHeight(zone, enemy.gridX, enemy.gridZ) + 1.6, enemy.gridZ, `⚔️ RIPOSTE -${counterDmg}!`, 'crit');
        combat.log.unshift(`⚔️ ${target.name} counters ${enemy.name} with Iron Riposte for ${counterDmg} dmg!`);
        if (enemy.hp <= 0) this.markEnemySlain(enemy);
      }
      return true;
    }

    this.emitCallout(`🐾 ${shortUnitName(enemy.name, false)} closes in…`, 'enemy');
    return true;
  }

  private finishEnemyTurnRound(): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const zone = this.streamer.activeZone;

    this.checkCombatVictory();
    if (!gameStore.state.combat) return;

    // 3. Tick hazards & hero turn statuses + blessings/rings regen
    for (const h of combat.units.filter((u) => u.isHero && u.hp > 0)) {
      const hState = gameStore.state.party[h.heroIndex!];
      const ticks = statusSystem.tickTurnStatuses(h);
      for (const tk of ticks) {
        if (hState) hState.hp = h.hp;
        this.emitPopup(h.gridX, getZoneHeight(zone, h.gridX, h.gridZ) + 1.5, h.gridZ, `🔥 -${tk.damage}`, 'status');
      }
      this.applyHazardStepEffects(h);
      if (h.tauntTurns && h.tauntTurns > 0) h.tauntTurns -= 1;
      if (h.wineBuffTurns && h.wineBuffTurns > 0) h.wineBuffTurns -= 1;

      if (h.hp > 0 && hState) {
        let regen = gameStore.hasBlessing('warm_hearth_aura') ? 3 : 0;
        if (gameStore.heroHasPassive(hState, 'warm_ash_regen') && h.hp / h.maxHp <= 0.66) regen += 2;
        if (regen > 0) {
          h.hp = Math.min(h.maxHp, h.hp + regen);
          hState.hp = h.hp;
          this.emitPopup(h.gridX, getZoneHeight(zone, h.gridX, h.gridZ) + 1.5, h.gridZ, `+${regen} HP`, 'heal');
        }
      }
    }

    combat.hazards.forEach((hz) => (hz.turns -= 1));
    combat.hazards = combat.hazards.filter((hz) => hz.turns > 0);
    combat.units.forEach((u) => {
      if (u.quarryMarkedTurns && u.quarryMarkedTurns > 0) u.quarryMarkedTurns -= 1;
    });

    const anyAlive = combat.units.some((u) => u.isHero && u.hp > 0);
    if (!anyAlive) {
      this.enemyTurnQueue = [];
      this.clearOverlays();
      this.clearBeacons();
      this.clearHazardsAndSummons();
      gameStore.state.combat = null;
      gameStore.restAtCamp();
      gameStore.setZone('overworld', 96, 51, 'montaillou');
      gameStore.setMode('exploration');
      gameStore.notifyToast('Party fell back to Montaillou Village to recover.', 'combat');
      return;
    }

    // 4. Start next party round & tick cooldowns
    combat.round += 1;
    combat.turn = 'party';
    combat.units.forEach((u) => {
      if (u.isHero) {
        u.hasMoved = false;
        u.hasActed = false;
        this.syncUnitBandStats(u);
      }
    });
    gameStore.state.party.forEach((h) => {
      for (const k of Object.keys(h.cooldowns)) {
        if (h.cooldowns[k] > 0) h.cooldowns[k] -= 1;
      }
    });

    const firstAlive = combat.units.find((u) => u.isHero && u.hp > 0);
    if (firstAlive?.heroIndex !== undefined) {
      combat.activeHeroIndex = firstAlive.heroIndex;
      gameStore.selectHero(firstAlive.heroIndex);
      const activeHero = gameStore.state.party[firstAlive.heroIndex];
      const abilities = getActiveHeroAbilities(activeHero);
      if (!abilities.some((a) => a.id === combat.selectedAbilityId)) {
        combat.selectedAbilityId = abilities[0].id;
      }
    }

    this.refreshEnemyIntents();
    combat.log = combat.log.slice(0, 18);
    this.rebuildOverlays();
    this.focusActiveHero(false);
    this.emitCallout(`⚔️ Round ${combat.round} — Your Turn!`, 'turn');
    gameStore.emitChange();
  }

  private getHeroImmunities(unit: CombatUnit): StatusEffectId[] {
    const imm: StatusEffectId[] = [];
    const h = unit.heroIndex !== undefined ? gameStore.state.party[unit.heroIndex] : undefined;
    if (h && gameStore.heroHasPassive(h, 'chill_immune')) imm.push('chilled');
    if (gameStore.hasBlessing('clear_waters')) imm.push('chilled');
    if (gameStore.hasBlessing('unshaken')) imm.push('hexed');
    return imm;
  }

  private damageHeroUnit(
    target: CombatUnit,
    rawDmg: number,
    sourceName: string,
    isFireOrRadiant = false,
    fromX?: number,
    fromZ?: number,
    deferVisualPopup = false
  ): number {
    const combat = gameStore.state.combat;
    if (!combat) return 0;
    let dmg = rawDmg;

    // Ser Alaric Passive: Pyrenean Bulwark (adjacent allies take 25% less damage!)
    const nearAlaric = combat.units.some(
      (a) =>
        a.isHero &&
        a.uid !== target.uid &&
        a.hp > 0 &&
        a.heroIndex !== undefined &&
        gameStore.state.party[a.heroIndex]?.classId === 'knight' &&
        Math.hypot(a.gridX - target.gridX, a.gridZ - target.gridZ) <= 1.9
    );
    if (nearAlaric) dmg = Math.max(1, Math.round(dmg * 0.75));

    // Brother Tomas Sanctuary Chain (-30% damage split)
    if (target.linkedWithUid) {
      const partner = combat.units.find((u) => u.uid === target.linkedWithUid && u.hp > 0);
      if (partner) {
        const shared = Math.max(1, Math.round(dmg * 0.3));
        dmg = Math.max(1, Math.round(dmg * 0.7));
        partner.hp = Math.max(1, partner.hp - shared);
        const ph = gameStore.state.party[partner.heroIndex!];
        if (ph) ph.hp = partner.hp;
      }
    }

    const { finalDamage, guardedProc } = statusSystem.filterIncomingDamage(target, dmg, isFireOrRadiant);
    const hState = gameStore.state.party[target.heroIndex!];
    const prevBand = getHeroBand(target.hp, target.maxHp, hState?.classId).band;

    target.hp = Math.max(0, target.hp - finalDamage);
    if (hState) hState.hp = target.hp;
    if (!deferVisualPopup) {
      this.triggerHitFlinch(target, fromX ?? target.gridX, fromZ ?? target.gridZ - 1);
    }

    // Abbey Martyr's Rosary passive: first time dropping below 25% HP, auto-Guard + heal 12 HP!
    if (
      hState &&
      !target.rosaryUsed &&
      target.hp > 0 &&
      target.hp / target.maxHp <= 0.25 &&
      gameStore.heroHasPassive(hState, 'martyr_rosary')
    ) {
      target.rosaryUsed = true;
      target.hp = Math.min(target.maxHp, target.hp + 12);
      hState.hp = target.hp;
      statusSystem.apply(target, 'guarded', 2, 1);
      combat.log.unshift(`📿 Abbey Martyr's Rosary saves ${target.name} (+12 HP & 🛡️ Guarded)!`);
    }

    const newBandInfo = getHeroBand(target.hp, target.maxHp, hState?.classId);
    this.syncUnitBandStats(target);
    const ty = getZoneHeight(this.streamer.activeZone, target.gridX, target.gridZ);
    if (!deferVisualPopup) {
      this.emitPopup(
        target.gridX,
        ty + 1.45,
        target.gridZ,
        guardedProc ? `🛡️ -${finalDamage}` : `-${finalDamage}`,
        'damage'
      );
    }
    combat.log.unshift(`🩸 ${sourceName} hits ${target.name} for ${finalDamage} dmg${guardedProc ? ' (Guarded!)' : ''}!`);

    if (target.hp > 0 && newBandInfo.band !== prevBand) {
      combat.log.unshift(`⚡ ${target.name} shifts to ${newBandInfo.label.toUpperCase()} Band!`);
      this.emitPopup(target.gridX, ty + 1.95, target.gridZ, newBandInfo.label.toUpperCase(), 'status');
    }
    return finalDamage;
  }

  private syncUnitBandStats(unit: CombatUnit): void {
    if (!unit.isHero || unit.heroIndex === undefined) return;
    const h = gameStore.state.party[unit.heroIndex];
    if (!h) return;
    const band = getHeroBand(unit.hp, unit.maxHp, h.classId);
    const ignoreSlow = gameStore.hasBlessing('clear_waters') || gameStore.heroHasPassive(h, 'chill_immune');
    const slowPen = statusSystem.getMovePenalty(unit, ignoreSlow);
    const wineMove = (unit.wineBuffTurns ?? 0) > 0 ? 1 : 0;
    const bannerDef = gameStore.state.combat?.hazards.some(
      (hz) => hz.kind === 'banner' && Math.hypot(hz.x - unit.gridX, hz.z - unit.gridZ) <= 3.2
    )
      ? 2
      : 0;
    unit.moveRange = Math.max(2, h.moveRange + band.moveDelta + slowPen + wineMove);
    unit.defense = h.defense + band.defDelta + bannerDef;
    const combat = gameStore.state.combat;
    if (combat && combat.activeHeroIndex === unit.heroIndex) {
      const curAbs = getActiveHeroAbilities(h);
      if (!curAbs.some((a) => a.id === combat.selectedAbilityId)) {
        combat.selectedAbilityId = curAbs[0].id;
      }
    }
  }

  private checkCombatVictory(): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const aliveEnemies = combat.units.filter((u) => !u.isHero && u.hp > 0 && !u.isSummon);
    if (aliveEnemies.length > 0) return;

    let xp = 0;
    let gold = 0;
    const lootItemIds: string[] = [];
    const defeatedAssets: string[] = [];
    const defeatedNames: string[] = [];
    const regionId = combat.regionId;
    let defeatedHollowShepherd = false;

    for (const u of combat.units) {
      if (!u.isHero && !u.isSummon) {
        defeatedAssets.push(u.asset);
        defeatedNames.push(u.name);
        if (u.asset === 'enemy_wicker_fiend') defeatedHollowShepherd = true;
        if (u.def) {
          xp += u.def.xpReward;
          gold += u.def.goldReward;
          if (u.def.lootItemId) {
            gameStore.addItem(u.def.lootItemId, 1);
            lootItemIds.push(u.def.lootItemId);
          }
          // Bosses & silver miners also drop forging materials!
          if (u.asset === 'enemy_skeletal_miner') {
            gameStore.addItem('mat_roman_silver_ore', 1);
            lootItemIds.push('mat_roman_silver_ore');
          } else if (u.asset === 'enemy_coven_warlock' || u.asset === 'enemy_wicker_fiend') {
            gameStore.addItem('mat_black_hearth_ember', 1);
            lootItemIds.push('mat_black_hearth_ember');
          }
        }
      }
    }

    this.enemyTurnQueue = [];
    this.actingEnemyUid = null;
    this.autoAdvanceTimer = 0;
    this.clearOverlays();
    this.clearBeacons();
    this.clearHazardsAndSummons();
    gameStore.state.combat = null;
    const levelUps = gameStore.grantXpAndGold(xp, gold);
    if (levelUps.length > 0) audioSystem.playSfx('levelup');
    else audioSystem.playSfx('victory');

    gameStore.setMode('exploration');
    eventBus.emit('combat:end', { victory: true, xpGained: xp, goldGained: gold, defeatedAssets, regionId });

    if (defeatedHollowShepherd) {
      gameStore.triggerVictory();
    } else {
      gameStore.showCombatVictorySummary({
        xpGained: xp,
        goldGained: Math.round(gold * (gameStore.hasBlessing('prospectors_eye') ? 1.35 : 1)),
        lootItemIds,
        levelUps,
        defeatedNames,
      });
    }
  }

  private getAbility(
    hero: { classId: keyof typeof HERO_CLASSES; hp: number; maxHp: number },
    abilityId: string
  ): AbilityDef | undefined {
    const list = getActiveHeroAbilities(hero);
    return list.find((a) => a.id === abilityId) ?? list[0];
  }

  // === GROUND HAZARDS, SUMMONS, PUSH/PULL & ANIMATION HELPERS ===

  private spawnHazardPatch(
    kind: GroundHazardKind,
    cx: number,
    cz: number,
    radius: number,
    turns: number,
    ownerIsHero: boolean,
    potency: number
  ): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const zone = this.streamer.activeZone;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        const z = cz + dz;
        if (!isTileWalkable(zone, x, z)) continue;
        combat.hazards = combat.hazards.filter((h) => !(h.x === x && h.z === z && h.kind === kind));
        combat.hazards.push({
          id: `${kind}_${x}_${z}_${Math.random().toString(36).slice(2, 6)}`,
          kind,
          x,
          z,
          turns,
          ownerIsHero,
          potency,
        });
      }
    }
  }

  private igniteOilNear(cx: number, cz: number, radius: number): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    let ignited = 0;
    for (const h of combat.hazards) {
      if (h.kind === 'oil' && Math.hypot(h.x - cx, h.z - cz) <= radius) {
        h.kind = 'fire';
        h.turns = 3;
        h.potency = 5;
        ignited++;
      }
    }
    if (ignited > 0) {
      combat.log.unshift(`🔥 OIL IGNITED! ${ignited} tile(s) burst into roaring flames!`);
      audioSystem.playSfx('fire');
    }
  }

  private applyHazardStepEffects(unit: CombatUnit): void {
    const combat = gameStore.state.combat;
    if (!combat || unit.hp <= 0) return;
    const zone = this.streamer.activeZone;
    const matches = combat.hazards.filter((h) => Math.hypot(h.x - unit.gridX, h.z - unit.gridZ) <= 0.75);
    for (const h of matches) {
      const uy = getZoneHeight(zone, unit.gridX, unit.gridZ);
      if (h.kind === 'fire') {
        unit.hp = Math.max(0, unit.hp - 4);
        statusSystem.apply(unit, 'burning', 2, 4);
        this.emitPopup(unit.gridX, uy + 1.5, unit.gridZ, '🔥 -4 FIRE', 'damage');
      } else if (h.kind === 'ice') {
        statusSystem.apply(unit, 'chilled', 2, 2, unit.isHero ? this.getHeroImmunities(unit) : []);
      } else if (h.kind === 'snare' && !unit.isHero) {
        unit.hp = Math.max(0, unit.hp - 10);
        statusSystem.apply(unit, 'rooted', 2, 1);
        statusSystem.apply(unit, 'bleeding', 2, 3);
        this.emitPopup(unit.gridX, uy + 1.6, unit.gridZ, '🪤 SNARED -10!', 'crit');
        audioSystem.playSfx('trap');
        combat.hazards = combat.hazards.filter((x) => x.id !== h.id);
      } else if (h.kind === 'caltrops' && !unit.isHero) {
        unit.hp = Math.max(0, unit.hp - 6);
        statusSystem.apply(unit, 'bleeding', 2, 3);
        this.emitPopup(unit.gridX, uy + 1.5, unit.gridZ, '✴️ CALTROPS -6', 'damage');
      } else if (h.kind === 'hearth_tile' && unit.isHero) {
        unit.hp = Math.min(unit.maxHp, unit.hp + 3);
        const hs = gameStore.state.party[unit.heroIndex!];
        if (hs) hs.hp = unit.hp;
        this.emitPopup(unit.gridX, uy + 1.5, unit.gridZ, '🔥 +3 HP', 'heal');
      }
      if (unit.isHero && unit.heroIndex !== undefined) {
        gameStore.state.party[unit.heroIndex].hp = unit.hp;
      } else if (unit.hp <= 0) {
        this.markEnemySlain(unit);
      }
    }
  }

  private pushUnitAwayFrom(unit: CombatUnit, fromX: number, fromZ: number, tiles: number): boolean {
    const zone = this.streamer.activeZone;
    const dx = Math.sign(unit.gridX - fromX) || 1;
    const dz = Math.sign(unit.gridZ - fromZ);
    let moved = false;
    const oldX = unit.gridX;
    const oldZ = unit.gridZ;
    for (let s = 0; s < tiles; s++) {
      const nx = unit.gridX + dx;
      const nz = unit.gridZ + dz;
      if (isTileWalkable(zone, nx, nz)) {
        unit.gridX = nx;
        unit.gridZ = nz;
        moved = true;
      }
    }
    if (moved) this.syncUnitPositionWithSlide(unit, oldX, oldZ);
    return moved;
  }

  private pullUnitToward(unit: CombatUnit, toX: number, toZ: number, tiles: number): boolean {
    const zone = this.streamer.activeZone;
    const oldX = unit.gridX;
    const oldZ = unit.gridZ;
    let moved = false;
    for (let s = 0; s < tiles; s++) {
      const d = Math.hypot(toX - unit.gridX, toZ - unit.gridZ);
      if (d <= 1.6) break;
      const nx = unit.gridX + Math.sign(toX - unit.gridX);
      const nz = unit.gridZ + Math.sign(toZ - unit.gridZ);
      if (isTileWalkable(zone, nx, nz)) {
        unit.gridX = nx;
        unit.gridZ = nz;
        moved = true;
      }
    }
    if (moved) this.syncUnitPositionWithSlide(unit, oldX, oldZ);
    return moved;
  }

  private stepEnemyToward(enemy: CombatUnit, gx: number, gz: number, stepDist: number, ignoreTerrain: boolean): void {
    const zone = this.streamer.activeZone;
    const angle = Math.atan2(gz - enemy.gridZ, gx - enemy.gridX);
    const nx = Math.max(2, Math.min(zone.width - 3, Math.round(enemy.gridX + Math.cos(angle) * stepDist)));
    const nz = Math.max(2, Math.min(zone.depth - 3, Math.round(enemy.gridZ + Math.sin(angle) * stepDist)));
    if (ignoreTerrain || isTileWalkable(zone, nx, nz)) {
      const oldX = enemy.gridX;
      const oldZ = enemy.gridZ;
      enemy.gridX = nx;
      enemy.gridZ = nz;
      this.syncUnitPositionWithSlide(enemy, oldX, oldZ);
      this.applyHazardStepEffects(enemy);
    }
  }

  private syncUnitPositionWithSlide(unit: CombatUnit, oldX: number, oldZ: number): void {
    if (unit.isHero && unit.heroIndex !== undefined) {
      const h = gameStore.state.party[unit.heroIndex];
      if (h) {
        h.gridX = unit.gridX;
        h.gridZ = unit.gridZ;
      }
    }
    this.triggerHopWalkAnim(unit, oldX, oldZ, unit.gridX, unit.gridZ);
  }

  private getUnitObject3D(unit: CombatUnit): THREE.Object3D | undefined {
    if (unit.isHero && unit.heroIndex !== undefined) return this.streamer.getHeroGroup(unit.heroIndex);
    if (unit.isSummon) return this.summonMeshes.get(unit.uid);
    if (unit.worldInstanceIndex !== undefined) return this.streamer.getPropEntry(unit.worldInstanceIndex)?.group;
    return undefined;
  }

  private cancelUnitAnims(obj: THREE.Object3D): void {
    for (let i = this.animList.length - 1; i >= 0; i--) {
      if (this.animList[i].obj === obj) {
        const a = this.animList[i];
        if (a.kind === 'melee_lunge' && !a.impactFired) {
          a.impactFired = true;
          a.onImpact?.();
        }
        if (a.heroIndex !== undefined) {
          this.streamer.setHeroAnimLock(a.heroIndex, false, a.endPos.x, a.endPos.z);
        }
        this.animList.splice(i, 1);
      }
    }
  }

  private triggerHopWalkAnim(unit: CombatUnit, oldX: number, oldZ: number, newX: number, newZ: number): void {
    const obj = this.getUnitObject3D(unit);
    if (!obj) return;
    const zone = this.streamer.activeZone;
    this.cancelUnitAnims(obj);
    const startPos = new THREE.Vector3(oldX, getZoneHeight(zone, oldX, oldZ), oldZ);
    const endPos = new THREE.Vector3(newX, getZoneHeight(zone, newX, newZ), newZ);
    const astarPts = findPathAStar(zone, oldX, oldZ, newX, newZ, 120);
    const waypoints: THREE.Vector3[] = [startPos];
    if (astarPts.length > 0) {
      for (const pt of astarPts) {
        waypoints.push(new THREE.Vector3(pt.x, getZoneHeight(zone, pt.x, pt.z), pt.z));
      }
      waypoints[waypoints.length - 1].copy(endPos);
    } else {
      waypoints.push(endPos);
    }
    const dist = Math.max(Math.hypot(newX - oldX, newZ - oldZ), waypoints.length - 1);
    const targetYaw = dist > 0.05 ? Math.atan2(newX - oldX, newZ - oldZ) : obj.rotation.y;
    const hops = Math.max(1, Math.min(5, Math.round(dist)));
    const duration = Math.max(0.24, Math.min(0.52, 0.18 + dist * 0.06));
    if (unit.isHero && unit.heroIndex !== undefined) {
      this.streamer.setHeroAnimLock(unit.heroIndex, true);
    }
    this.animList.push({
      obj,
      heroIndex: unit.isHero ? unit.heroIndex : undefined,
      kind: 'hop_walk',
      startPos,
      endPos,
      waypoints,
      baseRotY: obj.rotation.y,
      targetYaw,
      hops,
      age: 0,
      duration,
    });
  }

  private triggerMeleeLungeAnim(unit: CombatUnit, tx: number, tz: number, onImpact?: () => void): void {
    const obj = this.getUnitObject3D(unit);
    if (!obj) {
      onImpact?.();
      return;
    }
    const zone = this.streamer.activeZone;
    this.cancelUnitAnims(obj);
    const startPos = new THREE.Vector3(unit.gridX, getZoneHeight(zone, unit.gridX, unit.gridZ), unit.gridZ);
    const dx = tx - startPos.x;
    const dz = tz - startPos.z;
    const len = Math.hypot(dx, dz) || 1;
    const step = Math.min(0.82, len * 0.58);
    const endPos = new THREE.Vector3(startPos.x + (dx / len) * step, startPos.y, startPos.z + (dz / len) * step);
    const targetYaw = Math.atan2(dx, dz);
    if (unit.isHero && unit.heroIndex !== undefined) {
      this.streamer.setHeroAnimLock(unit.heroIndex, true);
    }
    this.animList.push({
      obj,
      heroIndex: unit.isHero ? unit.heroIndex : undefined,
      kind: 'melee_lunge',
      startPos,
      endPos,
      baseRotY: obj.rotation.y,
      targetYaw,
      age: 0,
      duration: 0.44,
      onImpact,
    });
  }

  private triggerCastRecoilAnim(unit: CombatUnit, tx: number, tz: number): void {
    const obj = this.getUnitObject3D(unit);
    if (!obj) return;
    const zone = this.streamer.activeZone;
    this.cancelUnitAnims(obj);
    const startPos = new THREE.Vector3(unit.gridX, getZoneHeight(zone, unit.gridX, unit.gridZ), unit.gridZ);
    const targetYaw = Math.atan2(tx - startPos.x, tz - startPos.z);
    if (unit.isHero && unit.heroIndex !== undefined) {
      this.streamer.setHeroAnimLock(unit.heroIndex, true);
    }
    this.animList.push({
      obj,
      heroIndex: unit.isHero ? unit.heroIndex : undefined,
      kind: 'cast_recoil',
      startPos,
      endPos: startPos.clone(),
      baseRotY: obj.rotation.y,
      targetYaw,
      age: 0,
      duration: 0.34,
    });
  }

  private triggerCastRiseAnim(unit: CombatUnit): void {
    const obj = this.getUnitObject3D(unit);
    if (!obj) return;
    const zone = this.streamer.activeZone;
    this.cancelUnitAnims(obj);
    const startPos = new THREE.Vector3(unit.gridX, getZoneHeight(zone, unit.gridX, unit.gridZ), unit.gridZ);
    if (unit.isHero && unit.heroIndex !== undefined) {
      this.streamer.setHeroAnimLock(unit.heroIndex, true);
    }
    this.animList.push({
      obj,
      heroIndex: unit.isHero ? unit.heroIndex : undefined,
      kind: 'cast_rise',
      startPos,
      endPos: startPos.clone(),
      baseRotY: obj.rotation.y,
      age: 0,
      duration: 0.36,
    });
  }

  private triggerHitFlinch(unit: CombatUnit, fromX: number, fromZ: number): void {
    const obj = this.getUnitObject3D(unit);
    const zone = this.streamer.activeZone;
    const uy = getZoneHeight(zone, unit.gridX, unit.gridZ);
    // Crisp white/crimson tabletop impact ring (zero shared-material mutation!)
    this.spawnRingVfx(unit.gridX, uy + 0.16, unit.gridZ, 0xfef08a, 0.95);
    if (!obj || unit.hp <= 0) return;
    const startPos = new THREE.Vector3(unit.gridX, uy, unit.gridZ);
    const dx = unit.gridX - fromX;
    const dz = unit.gridZ - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const endPos = new THREE.Vector3(startPos.x + (dx / len) * 0.24, startPos.y, startPos.z + (dz / len) * 0.24);
    if (unit.isHero && unit.heroIndex !== undefined) {
      this.streamer.setHeroAnimLock(unit.heroIndex, true);
    }
    this.animList.push({
      obj,
      heroIndex: unit.isHero ? unit.heroIndex : undefined,
      kind: 'hit_flinch',
      startPos,
      endPos,
      baseRotY: obj.rotation.y,
      age: 0,
      duration: 0.28,
    });
  }

  private triggerHitFlash(unit: CombatUnit): void {
    this.triggerHitFlinch(unit, unit.gridX, unit.gridZ - 1);
  }

  private triggerToppleAnim(obj: THREE.Object3D, onDone: () => void): void {
    this.animList.push({
      obj,
      kind: 'topple',
      startPos: obj.position.clone(),
      endPos: obj.position.clone(),
      baseRotY: obj.rotation.y,
      age: 0,
      duration: 0.42,
      onDone,
    });
  }

  private spawnCombatSummon(kind: 'acolyte' | 'sheep_wisp', x: number, z: number, name: string): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const zone = this.streamer.activeZone;
    const sx = Math.max(2, Math.min(zone.width - 3, Math.round(x)));
    const sz = Math.max(2, Math.min(zone.depth - 3, Math.round(z)));
    const uid = `summon_${kind}_${Date.now()}_${Math.floor(Math.random() * 999)}`;

    const grp = new THREE.Group();
    const summonRing = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.64, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: kind === 'sheep_wisp' ? 0xc084fc : 0xef4444,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    summonRing.position.y = 0.03;
    grp.add(summonRing);

    if (kind === 'acolyte') {
      // Load the real sculpted Coven Acolyte miniature GLB!
      this.streamer.loadModelClone('enemy_coven_acolyte').then((clone) => {
        clone.scale.setScalar(0.95);
        grp.add(clone);
      });
    } else {
      // Sculpted spectral Pyrenean ram-wisp spirit (layered shroud, curling horns, glowing spirit eyes & dark tabletop plinth)
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.44, 0.48, 0.11, 20),
        new THREE.MeshStandardMaterial({ color: 0x1a1724, roughness: 0.45, metalness: 0.15 })
      );
      plinth.position.y = 0.055;
      const shroudMat = new THREE.MeshStandardMaterial({
        color: 0xc4b5fd,
        emissive: 0x9333ea,
        emissiveIntensity: 0.85,
        roughness: 0.32,
        transparent: true,
        opacity: 0.88,
      });
      const hornMat = new THREE.MeshStandardMaterial({
        color: 0xfde68a,
        emissive: 0xd97706,
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.5,
      });
      const bodyCore = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), shroudMat);
      bodyCore.scale.set(1.0, 1.15, 1.25);
      bodyCore.position.y = 0.68;
      const wispTail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 10), shroudMat);
      wispTail.rotation.x = Math.PI;
      wispTail.position.set(0, 0.38, -0.08);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), shroudMat);
      head.position.set(0, 0.88, 0.28);
      const hornL = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 8, 14, Math.PI * 1.45), hornMat);
      hornL.position.set(-0.15, 0.94, 0.22);
      hornL.rotation.set(0.3, -0.5, 0.4);
      const hornR = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 8, 14, Math.PI * 1.45), hornMat);
      hornR.position.set(0.15, 0.94, 0.22);
      hornR.rotation.set(0.3, Math.PI + 0.5, -0.4);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), eyeMat);
      eyeL.position.set(-0.07, 0.91, 0.43);
      const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), eyeMat);
      eyeR.position.set(0.07, 0.91, 0.43);
      grp.add(plinth, bodyCore, wispTail, head, hornL, hornR, eyeL, eyeR);
    }

    grp.position.set(sx, getZoneHeight(zone, sx, sz) + 0.02, sz);
    this.summonGroup.add(grp);
    this.summonMeshes.set(uid, grp);

    combat.units.push({
      uid,
      isHero: false,
      isSummon: true,
      summonKind: kind,
      name,
      asset: kind === 'acolyte' ? 'enemy_coven_acolyte' : 'enemy_wicker_fiend',
      hp: kind === 'sheep_wisp' ? 14 : 18,
      maxHp: kind === 'sheep_wisp' ? 14 : 18,
      moveRange: 4,
      attackRange: kind === 'sheep_wisp' ? 1.5 : 4.5,
      damageMin: 5,
      damageMax: 8,
      defense: 11,
      gridX: sx,
      gridZ: sz,
      hasMoved: false,
      hasActed: false,
      statuses: [],
    });
  }

  private clearSummons(): void {
    this.summonGroup.clear();
    this.summonMeshes.clear();
  }

  private clearHazardsAndSummons(): void {
    this.disposeGroupChildren(this.hazardGroup);
    this.disposeGroupChildren(this.statusCueGroup);
    this.clearSummons();
  }

  private buildLineTiles(x0: number, z0: number, x1: number, z1: number, maxLen: number): Array<{ x: number; z: number }> {
    const zone = this.streamer.activeZone;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const tiles: Array<{ x: number; z: number }> = [];
    const seen = new Set<string>();
    for (let s = 1; s <= maxLen; s++) {
      const rx = Math.round(x0 + (dx / len) * s);
      const rz = Math.round(z0 + (dz / len) * s);
      const k = `${rx},${rz}`;
      if (!seen.has(k) && isTileWalkable(zone, rx, rz)) {
        seen.add(k);
        tiles.push({ x: rx, z: rz });
      }
    }
    return tiles;
  }

  private buildSquareTiles(cx: number, cz: number, rad: number): Array<{ x: number; z: number }> {
    const zone = this.streamer.activeZone;
    const tiles: Array<{ x: number; z: number }> = [];
    for (let dz = -rad; dz <= rad; dz++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (isTileWalkable(zone, cx + dx, cz + dz)) tiles.push({ x: cx + dx, z: cz + dz });
      }
    }
    return tiles;
  }

  private refreshEnemyIntents(): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    for (const u of combat.units) {
      if (u.isHero || u.hp <= 0) continue;
      if (statusSystem.has(u, 'staggered')) {
        u.intentText = '⚡ Staggered';
      } else if (combat.telegraphs.some((t) => t.casterUid === u.uid)) {
        u.intentText = '🔴 Detonating!';
      } else if (u.summonKind === 'sheep_wisp') {
        u.intentText = '🐑 Healing Boss';
      } else if (u.asset === 'enemy_coven_warlock' && combat.round % 2 === 1) {
        u.intentText = '⚠️ Resonance Beam';
      } else if (u.asset === 'enemy_wicker_fiend') {
        u.intentText = u.hp / u.maxHp <= 0.33 ? '⚠️ Requiem of Ash' : '🌑 Crook & Hex';
      } else if (u.asset === 'enemy_mountain_bear' && combat.round % 2 === 1) {
        u.intentText = '⚠️ Crag Slam';
      } else if (u.asset === 'enemy_wild_boar' && combat.round % 2 === 1) {
        u.intentText = '⚠️ Gore-Charge';
      } else if (u.asset === 'enemy_stone_gargoyle') {
        u.intentText = u.petrifiedShell ? '🗿 Regen +8' : '🦅 Perch Dive';
      } else {
        u.intentText = `⚔️ ${u.damageMin}–${u.damageMax}`;
      }
    }
  }

  /**
   * Projects live 3D unit positions to 2D screen coordinates for floating Combat Nameplates & Enemy Intents!
   */
  public getUnitScreenBadges(): CombatScreenBadge[] {
    const combat = gameStore.state.combat;
    if (!combat || !combat.active) return [];
    const zone = this.streamer.activeZone;
    const out: CombatScreenBadge[] = [];

    for (const u of combat.units) {
      if (u.hp <= 0) continue;
      const y = getZoneHeight(zone, u.gridX, u.gridZ) + (u.isBoss ? 2.55 : 1.95);
      const p = new THREE.Vector3(u.gridX, y, u.gridZ).project(this.sceneMgr.camera);
      const visible = p.z > -1 && p.z < 1 && p.x >= -1.05 && p.x <= 1.05 && p.y >= -1.05 && p.y <= 1.05;
      const sx = (p.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-p.y * 0.5 + 0.5) * window.innerHeight;
      const hero = u.isHero && u.heroIndex !== undefined ? gameStore.state.party[u.heroIndex] : undefined;
      const band = hero ? getHeroBand(u.hp, u.maxHp, hero.classId) : undefined;
      out.push({
        uid: u.uid,
        name: shortUnitName(u.name, u.isHero),
        isHero: u.isHero,
        hp: u.hp,
        maxHp: u.maxHp,
        statusesHtml: statusSystem.renderBadgesHtml(u.statuses),
        intentText: u.intentText,
        bandLabel: band?.label,
        bandColor: band?.badgeColor,
        screenX: sx,
        screenY: sy,
        visible,
      });
    }
    return out;
  }

  private spawnProjectileVfx(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    color: number,
    style: 'arrow' | 'orb' = 'orb',
    onImpact?: () => void
  ): void {
    const grp = new THREE.Group();
    if (style === 'arrow') {
      // Sleek oriented tabletop arrow/crossbow bolt with glowing tip & feather tail
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.72, 6).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
      );
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.085, 0.22, 6).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color })
      );
      tip.position.z = 0.42;
      const tail = new THREE.Mesh(
        new THREE.ConeGeometry(0.075, 0.24, 5).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 })
      );
      tail.position.z = -0.38;
      grp.add(shaft, tip, tail);
    } else {
      // Bright tabletop magic bolt core + glowing outer halo
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.30, 10, 8),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, depthWrite: false })
      );
      grp.add(core, halo);
    }

    grp.position.set(x0, y0, z0);
    grp.lookAt(x1, y1, z1);
    this.vfxGroup.add(grp);
    const dist = Math.hypot(x1 - x0, z1 - z0);
    this.vfxList.push({
      mesh: grp,
      start: new THREE.Vector3(x0, y0, z0),
      end: new THREE.Vector3(x1, y1, z1),
      age: 0,
      duration: Math.max(0.24, Math.min(0.42, 0.16 + dist * 0.032)),
      kind: 'projectile',
      arcHeight: style === 'arrow' ? Math.min(1.15, 0.35 + dist * 0.10) : Math.min(0.85, 0.25 + dist * 0.06),
      color,
      onImpact,
    });
  }

  private spawnWakeMote(pos: THREE.Vector3, color: number): void {
    const mote = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78, depthWrite: false })
    );
    mote.position.copy(pos);
    this.vfxGroup.add(mote);
    this.vfxList.push({
      mesh: mote,
      start: pos.clone(),
      end: pos.clone(),
      age: 0,
      duration: 0.20,
      kind: 'spark',
      velocity: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4),
    });
  }

  private spawnSlashArcVfx(tx: number, ty: number, tz: number, fromX: number, fromZ: number, color: number): void {
    const slash = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.085, 6, 18, Math.PI * 0.85).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false })
    );
    slash.position.set(tx, ty, tz);
    slash.rotation.y = Math.atan2(tx - fromX, tz - fromZ) - 0.8;
    slash.rotation.z = 0.28;
    this.vfxGroup.add(slash);
    this.vfxList.push({
      mesh: slash,
      start: slash.position.clone(),
      end: slash.position.clone(),
      age: 0,
      duration: 0.24,
      kind: 'slash',
    });
  }

  private spawnSparksVfx(x: number, y: number, z: number, color: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const spd = 2.0 + Math.random() * 2.2;
      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.085, 0),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false })
      );
      spark.position.set(x, y, z);
      this.vfxGroup.add(spark);
      this.vfxList.push({
        mesh: spark,
        start: spark.position.clone(),
        end: spark.position.clone(),
        age: 0,
        duration: 0.28 + Math.random() * 0.14,
        kind: 'spark',
        velocity: new THREE.Vector3(Math.cos(ang) * spd, 2.2 + Math.random() * 2.1, Math.sin(ang) * spd),
      });
    }
  }

  private spawnRingVfx(x: number, y: number, z: number, color: number, radius: number): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.45, radius * 0.72, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.80, depthWrite: false })
    );
    ring.position.set(x, y, z);
    this.vfxGroup.add(ring);
    this.vfxList.push({
      mesh: ring,
      start: ring.position.clone(),
      end: ring.position.clone(),
      age: 0,
      duration: 0.42,
      kind: 'ring',
    });
  }

  private emitPopup(
    worldX: number,
    worldY: number,
    worldZ: number,
    text: string,
    tone: 'damage' | 'crit' | 'heal' | 'status'
  ): void {
    eventBus.emit('combat:popup', { worldX, worldY, worldZ, text, tone });
  }

  private emitCallout(text: string, tone: 'hero' | 'enemy' | 'heal' | 'turn' = 'hero'): void {
    eventBus.emit('combat:callout', { text, tone });
  }

  private clearBeacons(): void {
    this.disposeGroupChildren(this.beaconGroup);
    this.activeBeaconMesh = null;
    this.targetReticleMeshes = [];
  }

  private rebuildBeacons(): void {
    this.clearBeacons();
    const combat = gameStore.state.combat;
    if (!combat || !combat.active) return;
    const zone = this.streamer.activeZone;

    // 1. Active Hero (gold pulsing halo + bobbing diamond pointer) OR Acting Enemy (crimson beacon)
    const focusUnit =
      combat.turn === 'party'
        ? combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0)
        : this.actingEnemyUid
        ? combat.units.find((u) => u.uid === this.actingEnemyUid && u.hp > 0)
        : undefined;

    if (focusUnit) {
      const grp = new THREE.Group();
      const fy = getZoneHeight(zone, focusUnit.gridX, focusUnit.gridZ);
      const col = combat.turn === 'party' ? 0xfbbf24 : 0xef4444;
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.66, 0.86, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: col,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.90,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -5,
          polygonOffsetUnits: -5,
        })
      );
      halo.position.y = 0.05;
      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        new THREE.MeshBasicMaterial({ color: col })
      );
      diamond.scale.set(0.8, 1.35, 0.8);
      diamond.position.y = 2.05;
      grp.add(halo, diamond);
      grp.position.set(focusUnit.gridX, fy, focusUnit.gridZ);
      this.beaconGroup.add(grp);
      this.activeBeaconMesh = grp;
    }

    // 2. Pulsing 3D Target Reticles around EVERY attackable enemy or healable ally!
    if (combat.turn === 'party') {
      for (const h of this.highlights) {
        if ((h.kind !== 'attack_target' && h.kind !== 'shove_target' && !(h.kind === 'combo_clear' && h.targetUid)) || !h.targetUid) {
          continue;
        }
        const tgt = combat.units.find((u) => u.uid === h.targetUid && u.hp > 0);
        if (!tgt) continue;
        const ty = getZoneHeight(zone, tgt.gridX, tgt.gridZ);
        const col = h.kind === 'combo_clear' ? 0x22c55e : h.kind === 'shove_target' ? 0xf97316 : 0xef4444;
        const reticle = new THREE.Mesh(
          new THREE.RingGeometry(0.62, 0.84, 24).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({
            color: col,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -5,
            polygonOffsetUnits: -5,
          })
        );
        reticle.position.set(tgt.gridX, ty + 0.06, tgt.gridZ);
        this.beaconGroup.add(reticle);
        this.targetReticleMeshes.push(reticle);
      }
    }
  }

  public clearOverlays(): void {
    const grp = this.streamer.getCombatOverlayGroup();
    while (grp.children.length > 0) {
      const c = grp.children[0] as THREE.Mesh;
      if (c.userData?.disposeGeo) c.geometry?.dispose();
      if (c.userData?.disposeMat) (c.material as THREE.Material)?.dispose();
      grp.remove(c);
    }
    this.highlights = [];
  }

  private sharedTileGeo = new THREE.PlaneGeometry(0.88, 0.88).rotateX(-Math.PI / 2);
  private sharedTileMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.60,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  public rebuildOverlays(): void {
    this.clearOverlays();
    this.rebuildHazardsAndStatusCues();

    const combat = gameStore.state.combat;
    if (!combat || !combat.active) return;

    const zone = this.streamer.activeZone;
    const grp = this.streamer.getCombatOverlayGroup();
    const pendingTiles: Array<{ x: number; z: number; color: number; yOff: number }> = [];
    const addTileMesh = (x: number, z: number, color: number, _opacity: number, yOff = 0.05) => {
      pendingTiles.push({ x, z, color, yOff });
    };

    const flushTiles = () => {
      this.rebuildBeacons();
      if (pendingTiles.length === 0) return;
      // Single InstancedMesh draw call for ALL combat highlight tiles (150 draw calls -> 1 draw call!)
      const im = new THREE.InstancedMesh(this.sharedTileGeo, this.sharedTileMat, pendingTiles.length);
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      for (let i = 0; i < pendingTiles.length; i++) {
        const pt = pendingTiles[i];
        const h0 = getZoneHeight(zone, pt.x, pt.z);
        const hMax = Math.max(
          h0,
          getZoneHeight(zone, pt.x - 0.44, pt.z - 0.44),
          getZoneHeight(zone, pt.x + 0.44, pt.z - 0.44),
          getZoneHeight(zone, pt.x - 0.44, pt.z + 0.44),
          getZoneHeight(zone, pt.x + 0.44, pt.z + 0.44)
        );
        dummy.position.set(pt.x, hMax + pt.yOff, pt.z);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        col.setHex(pt.color);
        im.setColorAt(i, col);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      grp.add(im);
    };

    // 0. Always draw active Boss / Boar / Bear crimson Telegraph danger tiles!
    for (const tele of combat.telegraphs) {
      for (const pt of tele.tiles) {
        this.highlights.push({ x: pt.x, z: pt.z, kind: 'telegraph' });
        addTileMesh(pt.x, pt.z, 0xdc2626, 0.62, 0.13);
      }
    }

    if (combat.turn !== 'party') {
      flushTiles();
      return;
    }

    const activeUnit = combat.units.find(
      (u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0
    );
    if (!activeUnit) {
      flushTiles();
      return;
    }

    const hero = gameStore.state.party[combat.activeHeroIndex];
    const ability = this.getAbility(hero, combat.selectedAbilityId);
    if (!ability) {
      flushTiles();
      return;
    }

    const enemies = combat.units.filter((u) => !u.isHero && u.hp > 0);
    const occupied = new Set<string>(
      combat.units.filter((u) => u.hp > 0).map((u) => `${Math.round(u.gridX)},${Math.round(u.gridZ)}`)
    );

    // Throwable / Shove highlight modes
    if (this.shoveMode && !activeUnit.hasActed) {
      for (const e of enemies) {
        if (Math.hypot(e.gridX - activeUnit.gridX, e.gridZ - activeUnit.gridZ) <= 2.1) {
          this.highlights.push({ x: e.gridX, z: e.gridZ, kind: 'shove_target', targetUid: e.uid });
          addTileMesh(e.gridX, e.gridZ, 0xf97316, 0.65, 0.12);
        }
      }
      flushTiles();
      return;
    }

    if (combat.selectedThrowableId && !activeUnit.hasActed) {
      for (let dz = -5; dz <= 5; dz++) {
        for (let dx = -5; dx <= 5; dx++) {
          if (Math.hypot(dx, dz) > 5.2) continue;
          const x = Math.round(activeUnit.gridX) + dx;
          const z = Math.round(activeUnit.gridZ) + dz;
          if (!isTileWalkable(zone, x, z)) continue;
          this.highlights.push({ x, z, kind: 'throw_target' });
          addTileMesh(x, z, 0xf59e0b, 0.34, 0.1);
        }
      }
      flushTiles();
      return;
    }

    // 1. Movement & Combo Move+Attack preview tiles
    if (!activeUnit.hasMoved && !statusSystem.has(activeUnit, 'rooted')) {
      const isCombo = ability.kind === 'combo_charge' || ability.kind === 'combo_strafe';
      const maxSteps =
        ability.kind === 'combo_strafe' ? Math.max(2, Math.ceil(activeUnit.moveRange * 0.6)) : activeUnit.moveRange;
      const cx = Math.round(activeUnit.gridX);
      const cz = Math.round(activeUnit.gridZ);

      // Exact obstacle-respecting BFS/Dijkstra flood-fill so blue tiles NEVER appear across walls, carts, or stalls!
      const distMap = new Map<string, number>([[`${cx},${cz}`, 0]]);
      const queue: Array<{ x: number; z: number; cost: number }> = [{ x: cx, z: cz, cost: 0 }];
      const stepDirs: ReadonlyArray<readonly [number, number, number]> = [
        [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
        [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
      ];
      const reachableTiles: Array<{ x: number; z: number }> = [];
      for (let head = 0; head < queue.length; head++) {
        const cur = queue[head];
        const curH = getZoneHeight(zone, cur.x, cur.z);
        for (const [dx, dz, stepCost] of stepDirs) {
          const nx = cur.x + dx;
          const nz = cur.z + dz;
          const nCost = cur.cost + stepCost;
          if (nCost > maxSteps + 0.35) continue;
          if (!isTileWalkable(zone, nx, nz)) continue;
          if (dx !== 0 && dz !== 0 && (!isTileWalkable(zone, cur.x + dx, cur.z) || !isTileWalkable(zone, cur.x, cur.z + dz))) {
            continue;
          }
          if (Math.abs(getZoneHeight(zone, nx, nz) - curH) > 1.75) continue;
          const k = `${nx},${nz}`;
          const prevCost = distMap.get(k);
          if (prevCost !== undefined && prevCost <= nCost) continue;
          distMap.set(k, nCost);
          queue.push({ x: nx, z: nz, cost: nCost });
        }
      }
      for (const [k, cost] of distMap.entries()) {
        if (cost < 0.5) continue;
        if (occupied.has(k)) continue;
        const [xStr, zStr] = k.split(',');
        reachableTiles.push({ x: Number(xStr), z: Number(zStr) });
      }

      for (const { x, z } of reachableTiles) {
          let kind: HighlightedTile['kind'] = 'move';
          if (isCombo && !activeUnit.hasActed) {
            let bestLos: 'none' | 'hindered' | 'clear' = 'none';
            for (const e of enemies) {
              const ed = Math.hypot(e.gridX - x, e.gridZ - z);
              if (ed <= ability.range + 0.35) {
                if (ability.kind === 'combo_charge') {
                  bestLos = 'clear';
                  break;
                }
                const los = checkLineOfSight(zone, x, z, e.gridX, e.gridZ, combat.hazards);
                if (los === 'clear') {
                  bestLos = 'clear';
                  break;
                } else if (los === 'hindered') {
                  bestLos = 'hindered';
                }
              }
            }
            if (bestLos === 'clear') kind = 'combo_clear';
            else if (bestLos === 'hindered') kind = 'combo_hindered';
          }

          this.highlights.push({ x, z, kind });
          const color = kind === 'combo_clear' ? 0x10b981 : kind === 'combo_hindered' ? 0xf59e0b : 0x38bdf8;
          addTileMesh(x, z, color, kind === 'move' ? 0.35 : 0.54);
      }
    }

    // 2. Direct attack / heal target tiles
    if (!activeUnit.hasActed) {
      if (ability.kind === 'heal' || ability.kind === 'buff') {
        for (const ally of combat.units.filter((u) => u.isHero && u.hp > 0)) {
          if (Math.hypot(ally.gridX - activeUnit.gridX, ally.gridZ - activeUnit.gridZ) <= ability.range + 0.4) {
            this.highlights.push({ x: ally.gridX, z: ally.gridZ, kind: 'combo_clear', targetUid: ally.uid });
            addTileMesh(ally.gridX, ally.gridZ, 0x22c55e, 0.55);
          }
        }
      } else {
        for (const e of enemies) {
          const effR = this.getEffectiveRange(activeUnit, ability, e);
          const ed = Math.hypot(e.gridX - activeUnit.gridX, e.gridZ - activeUnit.gridZ);
          if (ed <= effR + 0.45) {
            const los =
              ability.kind === 'melee' || ability.kind === 'combo_charge'
                ? 'clear'
                : checkLineOfSight(zone, activeUnit.gridX, activeUnit.gridZ, e.gridX, e.gridZ, combat.hazards);
            if (los !== 'blocked') {
              this.highlights.push({ x: e.gridX, z: e.gridZ, kind: 'attack_target', targetUid: e.uid });
              addTileMesh(e.gridX, e.gridZ, 0xef4444, 0.58);
            }
          }
        }
      }
    }
    flushTiles();
  }

  private disposeGroupChildren(group: THREE.Group): void {
    while (group.children.length > 0) {
      const c = group.children[0] as THREE.Mesh;
      c.geometry?.dispose();
      if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
      else (c.material as THREE.Material | undefined)?.dispose();
      group.remove(c);
    }
  }

  private rebuildHazardsAndStatusCues(): void {
    this.disposeGroupChildren(this.hazardGroup);
    this.disposeGroupChildren(this.statusCueGroup);
    const combat = gameStore.state.combat;
    if (!combat || !combat.active) return;
    const zone = this.streamer.activeZone;

    // 1. Render 3D Ground Hazards, Traps & Banner of Foix!
    for (const h of combat.hazards) {
      const y = getZoneHeight(zone, h.x, h.z) + 0.07;
      if (h.kind === 'banner') {
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.04, 0.04, 1.9, 6),
          new THREE.MeshStandardMaterial({ color: 0x78350f })
        );
        pole.position.set(h.x, y + 0.95, h.z);
        const flag = new THREE.Mesh(
          new THREE.PlaneGeometry(0.75, 0.55),
          new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.45, side: THREE.DoubleSide })
        );
        flag.position.set(h.x + 0.38, y + 1.55, h.z);
        const aura = new THREE.Mesh(
          new THREE.RingGeometry(2.8, 3.05, 32).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
        );
        aura.position.set(h.x, y + 0.04, h.z);
        this.hazardGroup.add(pole, flag, aura);
      } else if (h.kind === 'smoke') {
        const puff = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.55, 1),
          new THREE.MeshStandardMaterial({ color: 0x64748b, transparent: true, opacity: 0.58, roughness: 1 })
        );
        puff.position.set(h.x, y + 0.6, h.z);
        this.hazardGroup.add(puff);
      } else if (h.kind === 'snare' || h.kind === 'caltrops') {
        const trap = new THREE.Mesh(
          new THREE.TorusGeometry(0.32, 0.05, 6, 12).rotateX(Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: h.kind === 'snare' ? 0x94a3b8 : 0xe11d48, metalness: 0.7, roughness: 0.3 })
        );
        trap.position.set(h.x, y + 0.06, h.z);
        this.hazardGroup.add(trap);
      } else {
        const col =
          h.kind === 'fire' ? 0xf97316 : h.kind === 'oil' ? 0x292524 : h.kind === 'ice' ? 0x38bdf8 : 0xfbbf24;
        const decal = new THREE.Mesh(
          new THREE.CircleGeometry(0.46, 14).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.56,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          })
        );
        decal.position.set(h.x, y + 0.04, h.z);
        this.hazardGroup.add(decal);
      }
    }

    // 2. Render Floating 3D Status Visual Cue Orbs on Afflicted Miniatures!
    for (const u of combat.units) {
      if (u.hp <= 0 || u.statuses.length === 0) continue;
      const uy = getZoneHeight(zone, u.gridX, u.gridZ) + 1.55;
      u.statuses.slice(0, 3).forEach((s, idx) => {
        const meta = STATUS_META[s.id];
        if (!meta) return;
        const angle = (idx / Math.max(1, u.statuses.length)) * Math.PI * 2;
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 8, 8),
          new THREE.MeshBasicMaterial({ color: meta.hexColor })
        );
        orb.position.set(u.gridX + Math.cos(angle) * 0.42, uy, u.gridZ + Math.sin(angle) * 0.42);
        this.statusCueGroup.add(orb);
      });
    }
  }
}
