import * as THREE from 'three';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { AbilityDef, BossTelegraph, CombatUnit, GroundHazardKind, StatusEffectId } from '../core/types';
import { getActiveHeroAbilities, getHeroBand, getHeroFreeAbility, HERO_CLASSES } from '../data/classes';
import { getEnemyAbilities, getEnemyDef } from '../data/enemies';
import { ITEM_REGISTRY } from '../data/items';
import { getRegionConfig } from '../data/regions';
import { audioSystem } from '../systems/AudioSystem';
import { statusSystem } from '../systems/StatusSystem';
import { shortUnitName } from '../ui/nameFormat';
import { characterAnimator } from './CharacterAnimator';
import { CombatGeos, CombatVfxManager, createSheepWispVisual, disposeGroupUnshared, rebuildHazardsAndStatusVisuals } from './combatVfx';
import { canStepTile, checkLineOfSight, findNearestWalkable, findPathAStar, getZoneHeight, isTileWalkable } from './Pathfinding';
import type { SceneManager } from './SceneManager';
import type { WorldStreamer } from './WorldStreamer';
interface HighlightedTile {
  x: number; z: number;
  kind: 'move' | 'combo_clear' | 'combo_hindered' | 'attack_target' | 'telegraph' | 'throw_target' | 'shove_target';
  targetUid?: string;
}
interface MiniAnim {
  obj: THREE.Object3D; animKey?: string; heroIndex?: number;
  kind: 'hop_walk' | 'melee_lunge' | 'cast_recoil' | 'cast_rise' | 'hit_flinch' | 'topple';
  startPos: THREE.Vector3; endPos: THREE.Vector3; waypoints?: THREE.Vector3[];
  baseRotY: number; targetYaw?: number; age: number; duration: number;
  impactFired?: boolean; onImpact?: () => void; onDone?: () => void;
}
type EnemyTurnStep = { kind: 'telegraph'; tele: BossTelegraph } | { kind: 'enemy'; uid: string } | { kind: 'finish_round' };
export interface CombatScreenBadge {
  uid: string; name: string; isHero: boolean; hp: number; maxHp: number;
  statusesHtml: string; intentText?: string; bandLabel?: string; bandColor?: string;
  screenX: number; screenY: number; visible: boolean;
}
const FIRE_OR_RADIANT_IDS = new Set(['cleric_smite', 'cleric_sanctify', 'mage_bolt', 'mage_flare', 'mage_starfall']);
const STEP_DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
];
export class CombatController {
  private readonly sceneMgr: SceneManager; private readonly streamer: WorldStreamer; private readonly vfx: CombatVfxManager;
  private highlights: HighlightedTile[] = []; private enemyTurnDueMs = 0; private enemyTurnQueue: EnemyTurnStep[] = [];
  private actingEnemyUid: string | null = null; private autoAdvanceTimer = 0; private autoEndTimer = 0; private lastWallMs = 0;
  private comboMoving = false; private animList: MiniAnim[] = [];
  private hazardGroup = new THREE.Group(); private summonGroup = new THREE.Group(); private statusCueGroup = new THREE.Group();
  private beaconGroup = new THREE.Group(); private hoverPreviewGroup = new THREE.Group(); private lastHoverKey = '';
  private tilePreviewTargets = new Map<string, Array<{ targetUid: string; hindered: boolean }>>();
  private activeBeaconMesh: THREE.Group | null = null; private targetReticleMeshes: THREE.Mesh[] = [];
  private summonMeshes = new Map<string, THREE.Group>(); private shoveMode = false;
  private readonly sharedTileMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.60, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  private activePoiAmbush: { kind: 'alpha_bear' | 'cordon_garrison'; poiKey: string } | null = null;
  constructor(sceneMgr: SceneManager, streamer: WorldStreamer) {
    this.sceneMgr = sceneMgr; this.streamer = streamer;
    this.vfx = new CombatVfxManager(sceneMgr.scene);
    this.hazardGroup.name = 'CombatHazardGroup'; this.summonGroup.name = 'CombatSummonGroup';
    this.statusCueGroup.name = 'CombatStatusCueGroup'; this.beaconGroup.name = 'CombatBeaconGroup';
    this.hoverPreviewGroup.name = 'CombatHoverPreviewGroup';
    this.sceneMgr.scene.add(this.hazardGroup, this.summonGroup, this.statusCueGroup, this.beaconGroup, this.hoverPreviewGroup);
    eventBus.on('combat:start', ({ enemyInstanceIndices, regionId, initiatorHeroIndex, engagedEnemyInstanceIndex }) => this.startCombat(enemyInstanceIndices, regionId, initiatorHeroIndex, engagedEnemyInstanceIndex));
    eventBus.on('combat:poiAmbush', (amb) => this.startPoiAmbush(amb));
    eventBus.on('combat:selectAbility', ({ abilityId }) => {
      const combat = gameStore.state.combat;
      if (!combat || this.comboMoving || combat.comboPendingTarget) return;
      this.cancelAutoTimers(); this.shoveMode = false; combat.selectedThrowableId = null; combat.selectedAbilityId = abilityId;
      this.clearHoverPreview(); this.rebuildOverlays(); gameStore.emitChange();
    });
    eventBus.on('combat:endTurn', () => this.endPartyTurn());
    eventBus.on('mode:changed', ({ mode }) => { if (mode !== 'combat') this.abortCombatScene(); });
    eventBus.on('zone:changed', () => { if (gameStore.state.mode !== 'combat' || !gameStore.state.combat?.active) this.abortCombatScene(); });
  }
  public abortCombatScene(): void {
    this.enemyTurnQueue = []; this.actingEnemyUid = null; this.comboMoving = false; this.shoveMode = false; this.cancelAutoTimers();
    for (const a of this.animList) { if (a.kind === 'hop_walk' && a.animKey) characterAnimator.setMoving(a.animKey, false); if (a.heroIndex !== undefined) this.streamer.setHeroAnimLock(a.heroIndex, false, a.endPos.x, a.endPos.z); }
    this.animList = []; this.vfx.clear(); this.clearHoverPreview(); this.clearOverlays(); this.clearBeacons(); this.clearHazardsAndSummons();
    characterAnimator.setCombatParticipants(null);
  }
  private cancelAutoTimers(): void { this.autoAdvanceTimer = 0; this.autoEndTimer = 0; if (gameStore.state.combat) gameStore.state.combat.autoEndingTurn = false; }
  public skipComboAttack(): void {
    const combat = gameStore.state.combat; if (!combat?.comboPendingTarget) return;
    combat.comboPendingTarget = combat.comboPendingHindered = false; this.clearHoverPreview(); this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); gameStore.emitChange();
  }
  public isShoveMode(): boolean { return this.shoveMode; }
  public getCombatTargetSummary() {
    let attackTargets = 0, comboTiles = 0, moveTiles = 0, healTargets = 0;
    for (const h of this.highlights) {
      if (h.kind === 'attack_target' || h.kind === 'shove_target') attackTargets++;
      else if (h.kind === 'combo_clear' && h.targetUid) healTargets++;
      else if (h.kind === 'combo_clear' || h.kind === 'combo_hindered') comboTiles++;
      else if (h.kind === 'move' || h.kind === 'throw_target') moveTiles++;
    }
    const actingEnemyName = this.actingEnemyUid && gameStore.state.combat ? gameStore.state.combat.units.find((u) => u.uid === this.actingEnemyUid)?.name ?? null : null;
    return { attackTargets, comboTiles, moveTiles, healTargets, actingEnemyName };
  }
  public toggleShoveMode(): void {
    const combat = gameStore.state.combat; if (!combat || combat.turn !== 'party' || this.comboMoving || combat.comboPendingTarget) return;
    this.cancelAutoTimers(); this.shoveMode = !this.shoveMode; if (this.shoveMode) combat.selectedThrowableId = null; this.clearHoverPreview(); this.rebuildOverlays(); gameStore.emitChange();
  }
  public selectThrowable(itemId: string | null): void {
    const combat = gameStore.state.combat; if (!combat || combat.turn !== 'party' || this.comboMoving || combat.comboPendingTarget) return;
    this.cancelAutoTimers(); this.shoveMode = false; combat.selectedThrowableId = combat.selectedThrowableId === itemId ? null : itemId; this.clearHoverPreview(); this.rebuildOverlays(); gameStore.emitChange();
  }
  public executeGuardAction(): void {
    const combat = gameStore.state.combat; if (!combat || combat.turn !== 'party' || this.comboMoving || combat.comboPendingTarget) return;
    const unit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0); if (!unit || unit.hasActed) return;
    this.cancelAutoTimers(); statusSystem.apply(unit, 'guarded', 2, 1); unit.hasActed = true; unit.hasMoved = true;
    const y = getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ); this.triggerCastRiseAnim(unit);
    this.vfx.spawnRing(unit.gridX, y + 0.16, unit.gridZ, 0x60a5fa, 1.35); this.vfx.spawnSparks(unit.gridX, y + 0.8, unit.gridZ, 0x93c5fd, 8);
    this.emitPopup(unit.gridX, y + 1.5, unit.gridZ, '🛡️ GUARDED', 'status'); this.emitCallout(`🛡️ ${shortUnitName(unit.name, true)} braces in Guard stance (-50% dmg)`, 'heal');
    audioSystem.playSfx('heal'); combat.log.unshift(`🛡️ ${unit.name} braces in Guard stance (-50% incoming dmg & +3 DEF).`);
    this.clearHoverPreview(); this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); gameStore.emitChange();
  }
  public relightCryptBraziers(): void {
    const combat = gameStore.state.combat; if (!combat || combat.turn !== 'party' || combat.braziersLit || this.comboMoving || combat.comboPendingTarget) return;
    const unit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0); if (!unit || unit.hasActed) return;
    this.cancelAutoTimers(); combat.braziersLit = true; unit.hasActed = true; audioSystem.playSfx('hearth');
    const y = getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ); this.vfx.spawnRing(unit.gridX, y + 0.2, unit.gridZ, 0xf59e0b, 3.0);
    this.emitPopup(unit.gridX, y + 1.6, unit.gridZ, '🔥 BRAZIERS LIT!', 'heal'); combat.log.unshift(`🔥 ${unit.name} relights the Crypt Braziers, banishing Hearth-Snuff Darkness!`);
    eventBus.emit('brazier:lit'); this.clearHoverPreview(); this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); gameStore.emitChange();
  }
  public startCombat(enemyIndices: number[], regionId: string, initiatorHeroIndex?: number, engagedEnemyInstanceIndex?: number): void {
    const zone = this.streamer.activeZone, units: CombatUnit[] = []; this.abortCombatScene();
    const hasSurefooted = gameStore.hasBlessing('surefooted'), hasBeaconsFury = gameStore.hasBlessing('beacons_fury'), hasEmberCrown = gameStore.partyHasPassive('ember_crown'), occupiedStart = new Set<string>();
    gameStore.state.party.forEach((hero, idx) => {
      const band = getHeroBand(hero.hp, hero.maxHp, hero.classId), moveTurn1 = (hasSurefooted ? 1 : 0) + (gameStore.heroHasPassive(hero, 'chill_immune') ? 1 : 0);
      if (hasBeaconsFury) for (const k of Object.keys(hero.cooldowns)) hero.cooldowns[k] = Math.max(0, hero.cooldowns[k] - 1);
      hero.hp = Math.max(1, hero.hp); let gx = Math.round(hero.gridX), gz = Math.round(hero.gridZ);
      if (!isTileWalkable(zone, gx, gz) || occupiedStart.has(`${gx},${gz}`)) {
        const pt = findNearestWalkable(zone, gx, gz, 3); gx = pt.x; gz = pt.z;
        if (occupiedStart.has(`${gx},${gz}`)) outer: for (let r = 1; r <= 2; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (!occupiedStart.has(`${gx + dx},${gz + dz}`) && isTileWalkable(zone, gx + dx, gz + dz)) { gx += dx; gz += dz; break outer; }
      }
      occupiedStart.add(`${gx},${gz}`); hero.gridX = gx; hero.gridZ = gz;
      units.push({
        uid: `hero_${idx}`, isHero: true, heroIndex: idx, name: hero.name, asset: hero.modelAsset, hp: hero.hp, maxHp: hero.maxHp,
        moveRange: Math.max(2, hero.moveRange + band.moveDelta + moveTurn1), attackRange: hero.classId === 'ranger' ? 8 : hero.classId === 'mage' ? 7 : 1.8,
        damageMin: 6 + hero.attackBonus + band.atkDelta, damageMax: 12 + hero.attackBonus + band.atkDelta, defense: hero.defense + band.defDelta,
        gridX: gx, gridZ: gz, hasMoved: false, hasActed: false, hasUsedFreeAction: false, tacticalAtkMod: 0, tacticalDefMod: 0, tacticalMoveMod: 0, tacticalModTurns: 0,
        statuses: [], wineBuffTurns: hasEmberCrown ? 2 : 0, astrolabeUsed: false, rosaryUsed: false,
      });
    });
    for (const idx of enemyIndices) {
      const prop = this.streamer.getPropEntry(idx); if (!prop || !prop.group.visible) continue;
      const def = getEnemyDef(prop.inst.asset, prop.inst.label); let ex = Math.round(prop.group.position.x), ez = Math.round(prop.group.position.z);
      if (!isTileWalkable(zone, ex, ez) || occupiedStart.has(`${ex},${ez}`)) { const pt = findNearestWalkable(zone, ex, ez, 3); ex = pt.x; ez = pt.z; }
      occupiedStart.add(`${ex},${ez}`); prop.group.position.set(ex, getZoneHeight(zone, ex, ez), ez);
      units.push({
        uid: `enemy_${idx}`, isHero: false, worldInstanceIndex: idx, name: def.name, asset: prop.inst.asset, hp: def.maxHp, maxHp: def.maxHp,
        moveRange: def.moveRange, attackRange: def.attackRange, damageMin: def.damageMin, damageMax: def.damageMax, defense: def.defense,
        gridX: ex, gridZ: ez, hasMoved: false, hasActed: false, hasUsedFreeAction: false, cooldowns: {}, tacticalAtkMod: 0, tacticalDefMod: 0, tacticalMoveMod: 0, tacticalModTurns: 0,
        statuses: [], isBoss: def.isBoss, def, harmonicWard: prop.inst.asset === 'enemy_coven_warlock', undyingGritUsed: false, petrifiedShell: false,
      });
    }
    const firstEnemy = units.find((u) => !u.isHero); if (!firstEnemy) { gameStore.notifyToast('No active hostiles nearby to engage.', 'info'); return; }
    const prefIdx = initiatorHeroIndex ?? gameStore.state.selectedHeroIndex;
    const openingHeroUnit = units.find((u) => u.isHero && u.heroIndex === prefIdx && u.hp > 0) ?? units.find((u) => u.isHero && u.hp > 0) ?? units[0], startHeroIdx = openingHeroUnit?.heroIndex ?? 0;
    const engagedEnemy = (engagedEnemyInstanceIndex !== undefined ? units.find((u) => !u.isHero && u.worldInstanceIndex === engagedEnemyInstanceIndex) : undefined) ?? firstEnemy;
    if (Math.hypot(openingHeroUnit.gridX - engagedEnemy.gridX, openingHeroUnit.gridZ - engagedEnemy.gridZ) > 14) {
      const offsets: Array<[number, number]> = [[0, 5], [-2, 6], [2, 6]];
      units.filter((u) => u.isHero).forEach((hu, i) => {
        const safe = findNearestWalkable(zone, Math.max(2, Math.min(zone.width - 3, engagedEnemy.gridX + offsets[i][0])), Math.max(2, Math.min(zone.depth - 3, engagedEnemy.gridZ + offsets[i][1])), 4);
        hu.gridX = safe.x; hu.gridZ = safe.z; const hState = gameStore.state.party[hu.heroIndex!]; if (hState) { hState.gridX = safe.x; hState.gridZ = safe.z; }
      });
    }
    gameStore.selectHero(startHeroIdx);
    gameStore.state.combat = {
      active: true, round: 1, turn: 'party', activeHeroIndex: startHeroIdx, selectedAbilityId: getActiveHeroAbilities(gameStore.state.party[startHeroIdx])[0].id,
      selectedThrowableId: null, selectedTargetUid: engagedEnemy.uid, comboPendingTarget: false, comboPendingHindered: false, autoEndingTurn: false,
      units, telegraphs: [], hazards: [], braziersLit: true, log: [`⚔️ Tactical skirmish joined against ${units.filter((u) => !u.isHero).map((e) => e.name).join(', ')}!`], regionId,
    };
    if (hasEmberCrown) gameStore.state.combat.log.unshift('🔥 Ember Crown of Montaillou: Warm Hearth (+3 ATK for 2 rounds)!');
    this.refreshEnemyIntents(); gameStore.setMode('combat');
    const rigKeys = new Set<string>();
    for (const u of units) { const k = u.isHero && u.heroIndex !== undefined ? `hero_${u.heroIndex}` : !u.isHero && u.worldInstanceIndex !== undefined ? `ent_${u.worldInstanceIndex}` : null; if (k) { rigKeys.add(k); characterAnimator.setMoving(k, false); } }
    this.streamer.syncPartyPositions(performance.now() * 0.001); characterAnimator.setCombatParticipants(rigKeys);
    if (window.innerWidth < 768) this.sceneMgr.camState.desiredDist = Math.max(this.sceneMgr.camState.desiredDist, 20.5);
    const midX = (openingHeroUnit.gridX + engagedEnemy.gridX) * 0.5, midZ = (openingHeroUnit.gridZ + engagedEnemy.gridZ) * 0.5;
    this.sceneMgr.focusPoint(midX, getZoneHeight(zone, midX, midZ), midZ, false); this.rebuildOverlays(); this.focusActiveHero(false);
    this.emitCallout(`⚔️ Round 1 — ${shortUnitName(openingHeroUnit.name, true)}'s Turn!`, 'turn'); gameStore.emitChange();
  }
  public focusActiveHero(snap = false): void {
    const combat = gameStore.state.combat;
    const unit = combat?.active ? combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0) : undefined;
    if (!unit || !combat) return;
    let fx = unit.gridX, fz = unit.gridZ;
    const enemies = combat.units.filter((u) => !u.isHero && u.hp > 0);
    if (enemies.length > 0) {
      const nearest = enemies.reduce((b, e) => (Math.hypot(e.gridX - fx, e.gridZ - fz) < Math.hypot(b.gridX - fx, b.gridZ - fz) ? e : b));
      const dx = nearest.gridX - fx, dz = nearest.gridZ - fz, len = Math.hypot(dx, dz) || 1, nudge = Math.min(2.2, len * 0.22);
      fx += (dx / len) * nudge; fz += (dz / len) * nudge;
    }
    this.sceneMgr.focusPoint(fx, getZoneHeight(this.streamer.activeZone, fx, fz), fz, snap);
  }
  private autoFocusHero(): void { if (gameStore.state.settings.cameraFollowOnMove) this.focusActiveHero(false); }
  public selectActiveHero(heroIndex: number): void {
    const combat = gameStore.state.combat; if (!combat || combat.turn !== 'party' || this.comboMoving || combat.comboPendingTarget) return;
    if (!combat.units.some((u) => u.isHero && u.heroIndex === heroIndex && u.hp > 0)) return;
    this.cancelAutoTimers(); this.shoveMode = false; combat.selectedThrowableId = null; combat.activeHeroIndex = heroIndex;
    gameStore.selectHero(heroIndex); combat.selectedAbilityId = getActiveHeroAbilities(gameStore.state.party[heroIndex])[0].id;
    this.clearHoverPreview(); this.rebuildOverlays(); this.autoFocusHero(); gameStore.emitChange();
  }
  public cycleReadyHero(): void {
    const combat = gameStore.state.combat; if (!combat || combat.turn !== 'party') return;
    const alive = combat.units.filter((u) => u.isHero && u.hp > 0); if (alive.length <= 1) return;
    const next = alive[(alive.findIndex((u) => u.heroIndex === combat.activeHeroIndex) + 1) % alive.length];
    if (next?.heroIndex !== undefined) this.selectActiveHero(next.heroIndex);
  }
  public useCombatConsumable(itemId: string): void {
    const combat = gameStore.state.combat; if (!combat?.active || combat.turn !== 'party') return;
    const activeUnit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0), item = ITEM_REGISTRY[itemId];
    if (!activeUnit || !item || item.slot !== 'consumable') return;
    const hero = gameStore.state.party[combat.activeHeroIndex], hasNeg = activeUnit.statuses.some((s) => s.id !== 'guarded');
    if (hero.hp >= hero.maxHp && !item.buffAtk && !(item.cureBleed && statusSystem.has(activeUnit, 'bleeding')) && !(item.cleanseAll && hasNeg)) { gameStore.notifyToast(`${activeUnit.name} is already at full HP!`, 'info'); return; }
    if (!gameStore.useConsumable(itemId, combat.activeHeroIndex)) return;
    activeUnit.hp = hero.hp; if (item.cureBleed) statusSystem.remove(activeUnit, 'bleeding'); if (item.cleanseAll) statusSystem.cleanseNegative(activeUnit);
    if (item.buffAtk) activeUnit.wineBuffTurns = 3; this.syncUnitBandStats(activeUnit);
    const y = getZoneHeight(this.streamer.activeZone, activeUnit.gridX, activeUnit.gridZ); this.vfx.spawnRing(activeUnit.gridX, y + 0.16, activeUnit.gridZ, 0x10b981, 1.3);
    this.emitPopup(activeUnit.gridX, y + 1.5, activeUnit.gridZ, item.buffAtk ? `+${item.healHp ?? 12} HP & +3 ATK!` : `+${item.healHp ?? 16} HP`, 'heal');
    audioSystem.playSfx('heal'); combat.log.unshift(`🧪 ${activeUnit.name} uses ${item.name}.`); this.rebuildOverlays(); gameStore.emitChange();
  }
  public handleWorldPick(pick: { kind: string; point: THREE.Vector3; instanceIndex?: number; heroIndex?: number }): void {
    const combat = gameStore.state.combat;
    if (!combat?.active || combat.turn !== 'party' || this.comboMoving) return;
    const activeUnit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0);
    if (!activeUnit) return;
    const hero = gameStore.state.party[combat.activeHeroIndex];
    const ability = this.getAbility(hero, combat.selectedAbilityId);
    if (!ability) return;
    const directHero = pick.kind === 'hero' && pick.heroIndex !== undefined ? combat.units.find((u) => u.isHero && u.heroIndex === pick.heroIndex) : undefined;
    const gx = directHero ? directHero.gridX : Math.round(pick.point.x), gz = directHero ? directHero.gridZ : Math.round(pick.point.z);
    const canCastCurrent = ability.freeAction ? !activeUnit.hasUsedFreeAction : !activeUnit.hasActed, isAllySkill = ability.tacticalTarget === 'ally' || ability.kind === 'heal' || ability.kind === 'buff';
    if (combat.comboPendingTarget) {
      const clickedEnemy = ((pick.kind === 'enemy' || pick.kind === 'wildlife') && pick.instanceIndex !== undefined ? combat.units.find((u) => !u.isHero && u.worldInstanceIndex === pick.instanceIndex && u.hp > 0) : undefined)
        ?? combat.units.find((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.2);
      if (clickedEnemy && this.highlights.some((h) => h.kind === 'attack_target' && h.targetUid === clickedEnemy.uid)) {
        const hindered = Boolean(combat.comboPendingHindered); combat.comboPendingTarget = combat.comboPendingHindered = false;
        this.clearHoverPreview(); this.tryExecuteAbilityOnTarget(activeUnit, ability, clickedEnemy, hindered); gameStore.emitChange();
      } else gameStore.notifyToast('Tap a gold-ringed foe to finish your strike, or tap Skip Strike.', 'info');
      return;
    }
    if (this.shoveMode && !activeUnit.hasActed) {
      const target = combat.units.find((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.2);
      if (target && Math.hypot(target.gridX - activeUnit.gridX, target.gridZ - activeUnit.gridZ) <= 2.1) { this.cancelAutoTimers(); this.executeShoveOn(activeUnit, target); return; }
    }
    if (combat.selectedThrowableId && !activeUnit.hasActed) {
      if (Math.hypot(gx - activeUnit.gridX, gz - activeUnit.gridZ) <= 5.4) { this.cancelAutoTimers(); this.executeThrowableAt(activeUnit, combat.selectedThrowableId, gx, gz); }
      else gameStore.notifyToast('Throwable target out of range (5 tiles).', 'combat');
      return;
    }
    if ((ability.kind === 'trap' || ability.kind === 'aoe') && canCastCurrent) {
      const enemyAtTile = combat.units.find((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.15);
      if ((ability.kind === 'trap' || !enemyAtTile) && Math.hypot(gx - activeUnit.gridX, gz - activeUnit.gridZ) <= ability.range + 0.45 && isTileWalkable(this.streamer.activeZone, gx, gz)) {
        const hasNearby = ability.kind === 'trap' || Boolean(ability.groundHazard) || ability.id === 'cleric_sanctify' || combat.units.some((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= (ability.aoeRadius ?? 2.5));
        if (hasNearby) {
          this.cancelAutoTimers(); this.clearHoverPreview();
          this.tryExecuteAbilityOnTarget(activeUnit, ability, { uid: 'ground_pt', isHero: false, name: 'Ground', asset: '', hp: 1, maxHp: 1, moveRange: 0, attackRange: 0, damageMin: 0, damageMax: 0, defense: 0, gridX: gx, gridZ: gz, hasMoved: true, hasActed: true, statuses: [] });
          return;
        }
      }
    }
    const nearestUnit = (list: CombatUnit[], maxD = 0.72) => { let best: CombatUnit | undefined, bestD = Infinity; for (const u of list) { const d = Math.hypot(u.gridX - pick.point.x, u.gridZ - pick.point.z); if (d <= maxD && d < bestD) { bestD = d; best = u; } } return best; };
    const clickedEnemy = ((pick.kind === 'enemy' || pick.kind === 'wildlife') && pick.instanceIndex !== undefined ? combat.units.find((u) => !u.isHero && u.worldInstanceIndex === pick.instanceIndex && u.hp > 0) : undefined) ?? nearestUnit(combat.units.filter((u) => !u.isHero && u.hp > 0));
    const clickedAlly = (directHero && (directHero.hp > 0 || Boolean(ability.reviveAllies)) ? directHero : undefined) ?? nearestUnit(combat.units.filter((u) => u.isHero && (u.hp > 0 || Boolean(ability.reviveAllies))));
    if (isAllySkill && canCastCurrent && clickedAlly) { this.cancelAutoTimers(); this.clearHoverPreview(); this.tryExecuteAbilityOnTarget(activeUnit, ability, clickedAlly); return; }
    if (!isAllySkill && canCastCurrent && clickedEnemy) { combat.selectedTargetUid = clickedEnemy.uid; this.cancelAutoTimers(); this.clearHoverPreview(); this.tryExecuteAbilityOnTarget(activeUnit, ability, clickedEnemy); gameStore.emitChange(); return; }
    if (clickedAlly && clickedAlly.hp > 0 && clickedAlly.heroIndex !== undefined && clickedAlly.heroIndex !== combat.activeHeroIndex) { this.selectActiveHero(clickedAlly.heroIndex); return; }
    if (directHero && directHero.heroIndex === combat.activeHeroIndex) return;
    if (isAllySkill && canCastCurrent && clickedEnemy) { gameStore.notifyToast(`Tap a green-ringed ally (or yourself) to cast ${ability.name}!`, 'info'); return; }
    let tile = this.highlights.find((t) => t.x === gx && t.z === gz && t.kind !== 'telegraph');
    if (!tile && !activeUnit.hasMoved && !statusSystem.has(activeUnit, 'rooted')) {
      const moveTiles = this.highlights.filter((t) => t.kind === 'move' || t.kind === 'combo_clear' || t.kind === 'combo_hindered');
      if (moveTiles.length > 0) { const best = moveTiles.reduce((b, mt) => (Math.hypot(mt.x - gx, mt.z - gz) < Math.hypot(b.x - gx, b.z - gz) ? mt : b)); if (Math.hypot(best.x - gx, best.z - gz) < Math.hypot(activeUnit.gridX - gx, activeUnit.gridZ - gz) - 0.35) tile = best; }
    }
    if (!tile) {
      if (activeUnit.hasMoved && activeUnit.hasActed) gameStore.notifyToast(`${shortUnitName(activeUnit.name, true)} already moved & attacked — tap another hero or End Turn.`, 'info');
      else if (activeUnit.hasMoved) gameStore.notifyToast(`${shortUnitName(activeUnit.name, true)} already moved this turn — tap a red-ringed foe to attack!`, 'info');
      return;
    }
    if (tile.kind === 'attack_target' && tile.targetUid && canCastCurrent) { const tgt = combat.units.find((u) => u.uid === tile.targetUid && u.hp > 0); if (tgt) { this.cancelAutoTimers(); this.clearHoverPreview(); this.tryExecuteAbilityOnTarget(activeUnit, ability, tgt); } return; }
    if (tile.kind === 'combo_clear' && tile.targetUid && isAllySkill && canCastCurrent) { const ally = combat.units.find((u) => u.uid === tile.targetUid && u.hp > 0); if (ally) { this.cancelAutoTimers(); this.clearHoverPreview(); this.tryExecuteAbilityOnTarget(activeUnit, ability, ally); } return; }
    if ((tile.kind === 'move' || tile.kind === 'combo_clear' || tile.kind === 'combo_hindered') && !activeUnit.hasMoved) {
      if (statusSystem.has(activeUnit, 'rooted')) { gameStore.notifyToast(`${activeUnit.name} is Rooted and cannot move this turn!`, 'combat'); return; }
      this.cancelAutoTimers(); this.clearHoverPreview();
      const bleedDmg = statusSystem.triggerBleedOnAction(activeUnit);
      if (bleedDmg > 0) { hero.hp = activeUnit.hp; this.emitPopup(activeUnit.gridX, getZoneHeight(this.streamer.activeZone, activeUnit.gridX, activeUnit.gridZ) + 1.5, activeUnit.gridZ, `🩸 -${bleedDmg}`, 'status'); combat.log.unshift(`🩸 ${activeUnit.name} bleeds for ${bleedDmg} dmg while moving.`); }
      const oldX = activeUnit.gridX, oldZ = activeUnit.gridZ, destX = tile.x, destZ = tile.z;
      activeUnit.gridX = hero.gridX = destX; activeUnit.gridZ = hero.gridZ = destZ; activeUnit.hasMoved = true;
      combat.log.unshift(`${activeUnit.name} repositions to (${destX}, ${destZ}).`);
      if ((ability.kind === 'combo_charge' || ability.kind === 'combo_strafe') && (tile.kind === 'combo_clear' || tile.kind === 'combo_hindered') && !activeUnit.hasActed) {
        this.comboMoving = true; this.clearOverlays(); const zone = this.streamer.activeZone, tileKind = tile.kind;
        const onArrive = () => {
          this.comboMoving = false; if (!gameStore.state.combat?.active) return;
          this.applyHazardStepEffects(activeUnit);
          if (activeUnit.hp <= 0) { this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); this.checkCombatVictory(); gameStore.emitChange(); return; }
          const valid = combat.units.filter((e) => !e.isHero && e.hp > 0 && Math.hypot(e.gridX - destX, e.gridZ - destZ) <= this.getEffectiveRangeFrom(activeUnit, ability, destX, destZ, e) + 0.45 && (ability.kind === 'combo_charge' || checkLineOfSight(zone, destX, destZ, e.gridX, e.gridZ, combat.hazards) !== 'blocked'));
          if (valid.length === 1) { const t = valid[0], los = ability.kind === 'combo_charge' ? 'clear' : checkLineOfSight(zone, destX, destZ, t.gridX, t.gridZ, combat.hazards); this.tryExecuteAbilityOnTarget(activeUnit, ability, t, los === 'hindered'); }
          else if (valid.length > 1) { combat.comboPendingTarget = true; combat.comboPendingHindered = tileKind === 'combo_hindered'; this.emitCallout(`⚡ ${shortUnitName(activeUnit.name, true)} ready — pick your strike target!`, 'hero'); this.rebuildOverlays(); gameStore.emitChange(); }
          else { this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); this.checkCombatVictory(); gameStore.emitChange(); }
        };
        if (!this.triggerHopWalkAnim(activeUnit, oldX, oldZ, destX, destZ, onArrive)) onArrive();
        gameStore.emitChange(); return;
      }
      this.triggerHopWalkAnim(activeUnit, oldX, oldZ, destX, destZ); this.applyHazardStepEffects(activeUnit);
      this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); this.checkCombatVictory(); gameStore.emitChange();
    }
  }
  private executeShoveOn(attacker: CombatUnit, target: CombatUnit): void {
    const combat = gameStore.state.combat; if (!combat) return;
    const zone = this.streamer.activeZone, hero = gameStore.state.party[attacker.heroIndex!], ty = getZoneHeight(zone, target.gridX, target.gridZ);
    this.shoveMode = false; attacker.hasActed = true;
    this.triggerMeleeLungeAnim(attacker, target.gridX, target.gridZ, () => { this.vfx.spawnSlashArc(target.gridX, ty + 0.85, target.gridZ, attacker.gridX, attacker.gridZ, 0xfbbf24); this.vfx.spawnSparks(target.gridX, ty + 0.8, target.gridZ, 0xfbbf24, 7); this.triggerHitFlinch(target, attacker.gridX, attacker.gridZ); });
    const pushed = this.pushUnitAwayFrom(target, attacker.gridX, attacker.gridZ, 1);
    if (gameStore.heroHasPassive(hero, 'shove_burn')) {
      target.hp = Math.max(0, target.hp - 4); statusSystem.apply(target, 'burning', 2, 4); this.vfx.spawnRing(target.gridX, ty + 0.2, target.gridZ, 0xf97316, 1.3);
      this.emitPopup(target.gridX, ty + 1.6, target.gridZ, '🔥 SHOVE -4!', 'damage'); this.emitCallout(`🔥 ${shortUnitName(attacker.name, true)} shoves ${shortUnitName(target.name, false)} (-4 Fire!)`, 'hero');
      audioSystem.playSfx('fire'); combat.log.unshift(`💍 Ring of Soot & Sparks! ${attacker.name} shoves ${target.name} (-4 Fire & 🔥 Burning)!`);
      if (target.hp <= 0) this.markEnemySlain(target);
    } else {
      this.emitPopup(target.gridX, ty + 1.5, target.gridZ, pushed ? '🤲 SHOVED!' : 'BLOCKED', 'status'); this.emitCallout(`🤲 ${shortUnitName(attacker.name, true)} shoves ${shortUnitName(target.name, false)}!`, 'hero');
      audioSystem.playSfx('sword'); combat.log.unshift(`🤲 ${attacker.name} shoves ${target.name} ${pushed ? 'back 1 tile' : 'against terrain'}!`);
    }
    this.applyHazardStepEffects(target); this.clearHoverPreview(); this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); this.checkCombatVictory(); gameStore.emitChange();
  }
  private executeThrowableAt(attacker: CombatUnit, itemId: string, tx: number, tz: number): void {
    const combat = gameStore.state.combat, item = ITEM_REGISTRY[itemId];
    if (!combat || !item || item.slot !== 'throwable' || !gameStore.consumeItem(itemId, 1)) return;
    const zone = this.streamer.activeZone, ax = attacker.gridX, az = attacker.gridZ, ay = getZoneHeight(zone, ax, az) + 1.1, ty = getZoneHeight(zone, tx, tz) + 0.3;
    combat.selectedThrowableId = null; attacker.hasActed = true;
    const col = ({ oil: 0x78350f, holy_water: 0x38bdf8, frost_salt: 0x7dd3fc, ash_chalk: 0x94a3b8, snare: 0xd97706 })[item.throwKind ?? 'oil'];
    this.triggerThrowAnim(attacker, tx, tz);
    this.vfx.spawnProjectile(ax, ay, az, tx, ty + 0.6, tz, col, 'orb', () => { this.vfx.spawnRing(tx, ty, tz, col, 2.3); this.vfx.spawnSparks(tx, ty + 0.5, tz, col, 10); this.sceneMgr.triggerCameraShake(0.11, 0.16); });
    this.emitCallout(`${item.icon} ${shortUnitName(attacker.name, true)} hurls ${item.name}!`, 'hero');
    if (item.throwKind === 'oil') { this.spawnHazardPatch('oil', tx, tz, 1, 3, true, 2); audioSystem.playSfx('smoke'); combat.log.unshift(`🛢️ ${attacker.name} hurls Pitch Oil onto (${tx},${tz}) — ignite with Fire!`); }
    else if (item.throwKind === 'snare') {
      audioSystem.playSfx('trap'); this.spawnHazardPatch('snare', tx, tz, 1, 3, true, 8);
      for (const u of combat.units) if (!u.isHero && u.hp > 0 && Math.hypot(u.gridX - tx, u.gridZ - tz) <= 1.8) { u.hp = Math.max(0, u.hp - 8); statusSystem.apply(u, 'rooted', 2, 1); this.triggerHitFlinch(u, tx, tz); this.emitPopup(u.gridX, getZoneHeight(zone, u.gridX, u.gridZ) + 1.5, u.gridZ, '🪤 -8 ROOTED!', 'status'); if (u.hp <= 0) this.markEnemySlain(u); }
      combat.log.unshift(`🪤 ${attacker.name} springs a Poacher's Weighted Snare at (${tx},${tz}) — foes Rooted!`);
    } else if (item.throwKind === 'holy_water') {
      audioSystem.playSfx('bell');
      for (const u of combat.units) {
        if (u.hp <= 0 || Math.hypot(u.gridX - tx, u.gridZ - tz) > 2.4) continue;
        if (u.isHero) statusSystem.remove(u, 'hexed');
        else if (u.def?.tier === 'occult' || u.def?.tier === 'boss' || u.def?.tier === 'miniboss') { u.undyingGritUsed = true; u.hp = Math.max(0, u.hp - 12); this.triggerHitFlinch(u, u.gridX, u.gridZ - 1); this.emitPopup(u.gridX, getZoneHeight(zone, u.gridX, u.gridZ) + 1.5, u.gridZ, '💧 -12 HOLY!', 'crit'); if (u.hp <= 0) this.markEnemySlain(u); }
      }
      combat.log.unshift(`💧 ${attacker.name} shatters Sainte-Croix Holy Water! Undead & Coven seared!`);
    } else if (item.throwKind === 'frost_salt') {
      audioSystem.playSfx('frost'); this.spawnHazardPatch('ice', tx, tz, 1, 2, true, 2);
      for (const u of combat.units) if (!u.isHero && u.hp > 0 && Math.hypot(u.gridX - tx, u.gridZ - tz) <= 2.3) { statusSystem.apply(u, 'chilled', 2, 2); this.emitPopup(u.gridX, getZoneHeight(zone, u.gridX, u.gridZ) + 1.5, u.gridZ, '❄️ CHILLED', 'status'); }
      combat.log.unshift(`❄️ ${attacker.name} detonates Alpine Frost-Salt Bomb — foes Chilled!`);
    } else if (item.throwKind === 'ash_chalk') { audioSystem.playSfx('smoke'); this.spawnHazardPatch('smoke', tx, tz, 1, 2, true, 1); combat.log.unshift(`💨 ${attacker.name} throws Smuggler's Ash-Chalk Bomb — LoS blocked!`); }
    this.clearHoverPreview(); this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); this.checkCombatVictory(); gameStore.emitChange();
  }
  private getEffectiveRangeFrom(attacker: CombatUnit, ability: AbilityDef, fromX: number, fromZ: number, target?: CombatUnit): number {
    const hero = attacker.heroIndex !== undefined ? gameStore.state.party[attacker.heroIndex] : undefined;
    let range = ability.range;
    if (hero) {
      const wpn = ITEM_REGISTRY[hero.weaponId];
      if (wpn?.rangeBonus && (ability.kind === 'ranged' || ability.kind === 'combo_strafe')) range += wpn.rangeBonus;
      if (hero.classId === 'ranger' && target && getZoneHeight(this.streamer.activeZone, fromX, fromZ) - getZoneHeight(this.streamer.activeZone, target.gridX, target.gridZ) > 0.65) range += 2;
      if (!attacker.astrolabeUsed && gameStore.heroHasPassive(hero, 'corvin_astrolabe')) range += 2;
    }
    return range;
  }
  private getEffectiveRange(attacker: CombatUnit, ability: AbilityDef, target?: CombatUnit): number {
    return this.getEffectiveRangeFrom(attacker, ability, attacker.gridX, attacker.gridZ, target);
  }
  public tryExecuteAbilityOnTarget(attacker: CombatUnit, ability: AbilityDef, target: CombatUnit, hindered = false): void {
    const combat = gameStore.state.combat; if (!combat) return;
    const zone = this.streamer.activeZone, hero = gameStore.state.party[attacker.heroIndex!], band = getHeroBand(hero.hp, hero.maxHp, hero.classId), cd = hero.cooldowns[ability.id] ?? 0;
    if (cd > 0) { gameStore.notifyToast(`${ability.name} is on cooldown (${cd}t left).`, 'combat'); return; }
    if (ability.freeAction && attacker.hasUsedFreeAction) { gameStore.notifyToast(`${shortUnitName(attacker.name, true)} already used a Free Power this round.`, 'info'); return; }
    const effRange = this.getEffectiveRange(attacker, ability, target);
    if (Math.hypot(target.gridX - attacker.gridX, target.gridZ - attacker.gridZ) > effRange + 0.45) {
      if (!attacker.hasMoved) { this.autoFocusHero(); gameStore.notifyToast(`${shortUnitName(attacker.name, true)} is out of range (${effRange.toFixed(1)} tiles) — tap a green or blue tile to move closer!`, 'combat'); }
      else gameStore.notifyToast(`Target out of range (${effRange.toFixed(1)} tiles).`, 'combat'); return;
    }
    const ax = attacker.gridX, az = attacker.gridZ, ay = getZoneHeight(zone, ax, az) + 1.1, tx = target.gridX, tz = target.gridZ, tyGround = getZoneHeight(zone, tx, tz), ty = tyGround + 1.0;
    if (ability.freeAction) { this.executeFreeAbility(attacker, hero, ability, target, ax, ay, az, tx, tyGround, tz); return; }
    const bleedDmg = statusSystem.triggerBleedOnAction(attacker);
    if (bleedDmg > 0) { hero.hp = attacker.hp; this.emitPopup(ax, getZoneHeight(zone, ax, az) + 1.5, az, `🩸 -${bleedDmg}`, 'status'); }
    const useAstrolabe = !attacker.astrolabeUsed && ability.cooldown > 0 && gameStore.heroHasPassive(hero, 'corvin_astrolabe');
    const spendCd = () => { if (ability.cooldown > 0) { if (useAstrolabe) { attacker.astrolabeUsed = true; combat.log.unshift(`🧭 Corvin's Astrolabe grants zero cooldown on ${ability.name}!`); } else hero.cooldowns[ability.id] = ability.cooldown; } };
    if (ability.kind === 'heal' || ability.kind === 'buff') {
      const mult = gameStore.hasBlessing('benediction') ? 1.25 : 1.0, pen = gameStore.heroHasPassive(hero, 'monstrance_echo') ? 2 : 0; this.triggerCastRiseAnim(attacker);
      if (ability.reviveAllies) {
        for (const ally of combat.units.filter((u) => u.isHero)) {
          const wasDown = ally.hp <= 0, amt = Math.round(((ability.healAmount ?? 24) + pen) * mult); ally.hp = Math.min(ally.maxHp, (wasDown ? 0 : ally.hp) + amt);
          if (gameStore.state.party[ally.heroIndex!]) gameStore.state.party[ally.heroIndex!].hp = ally.hp;
          statusSystem.cleanseNegative(ally); statusSystem.apply(ally, 'guarded', 2, 1); this.syncUnitBandStats(ally);
          const hy = getZoneHeight(zone, ally.gridX, ally.gridZ); this.vfx.spawnRing(ally.gridX, hy + 0.18, ally.gridZ, 0xfacc15, 1.7); this.vfx.spawnSparks(ally.gridX, hy + 0.9, ally.gridZ, 0xfde047, 9);
          this.emitPopup(ally.gridX, hy + 1.55, ally.gridZ, wasDown ? `🌅 REVIVED +${amt}` : `+${amt} HP`, 'heal');
        }
        this.emitCallout(`🌅 ${shortUnitName(attacker.name, true)} casts ${ability.name}!`, 'heal'); combat.log.unshift(`🌅 ${attacker.name} invokes Miracle of the Warm Hearth — company restored & Guarded!`);
      } else {
        const healTarget = target.isHero ? target : attacker, amt = Math.round(((ability.healAmount ?? 14) + pen) * mult); healTarget.hp = Math.min(healTarget.maxHp, healTarget.hp + amt);
        if (gameStore.state.party[healTarget.heroIndex!]) gameStore.state.party[healTarget.heroIndex!].hp = healTarget.hp;
        if (ability.statusEffect) statusSystem.apply(healTarget, ability.statusEffect, ability.statusTurns ?? 2, ability.statusPotency ?? 1);
        if (ability.cleanse || hero.classId === 'cleric') statusSystem.cleanseNegative(healTarget);
        if (ability.taunt) attacker.tauntTurns = 2; if (ability.riposte) attacker.riposteCharges = 2; if (ability.damageSplit && healTarget.uid !== attacker.uid) healTarget.linkedWithUid = attacker.uid;
        this.syncUnitBandStats(healTarget); const hy = getZoneHeight(zone, healTarget.gridX, healTarget.gridZ);
        this.vfx.spawnRing(healTarget.gridX, hy + 0.16, healTarget.gridZ, 0x10b981, 1.45); this.vfx.spawnSparks(healTarget.gridX, hy + 0.85, healTarget.gridZ, 0x6ee7b7, 8);
        this.emitPopup(healTarget.gridX, hy + 1.45, healTarget.gridZ, `+${amt} HP`, 'heal');
        this.emitCallout(`💚 ${shortUnitName(attacker.name, true)} → ${ability.name} (+${amt} HP on ${shortUnitName(healTarget.name, true)})`, 'heal');
        combat.log.unshift(`💚 ${attacker.name} casts ${ability.name} on ${healTarget.name} (+${amt} HP${ability.riposte ? ', Riposte ×2' : ability.taunt ? ', Taunting' : ''}).`);
      }
      attacker.hasActed = true; spendCd(); this.applyMireilleLeyResonance(hero, attacker); audioSystem.playSfx(ability.sfx ?? 'heal');
      this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); gameStore.emitChange(); return;
    }
    if (ability.kind === 'trap') {
      const hazKind = ability.groundHazard ?? 'snare', trapCol = hazKind === 'caltrops' ? 0xe11d48 : 0x94a3b8; this.triggerCastRecoilAnim(attacker, tx, tz);
      this.vfx.spawnProjectile(ax, ay, az, tx, tyGround + 0.3, tz, trapCol, 'orb', () => { this.vfx.spawnRing(tx, tyGround + 0.16, tz, trapCol, 1.5); this.vfx.spawnSparks(tx, tyGround + 0.5, tz, trapCol, 8); });
      this.spawnHazardPatch(hazKind, tx, tz, hazKind === 'caltrops' ? 1 : 0, 3, true, ability.damageMin); audioSystem.playSfx(ability.sfx ?? 'trap');
      this.emitCallout(`${ability.icon} ${shortUnitName(attacker.name, true)} deploys ${ability.name}!`, 'hero'); combat.log.unshift(`${ability.icon} ${attacker.name} deploys ${ability.name} at (${tx}, ${tz})!`);
      const under = combat.units.find((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - tx, u.gridZ - tz) <= (hazKind === 'caltrops' ? 1.45 : 0.85)); if (under) this.applyHazardStepEffects(under);
      attacker.hasActed = true; spendCd(); this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); this.checkCombatVictory(); gameStore.emitChange(); return;
    }
    const los = checkLineOfSight(zone, ax, az, tx, tz, combat.hazards);
    if (ability.kind !== 'melee' && ability.kind !== 'combo_charge' && los === 'blocked') { gameStore.notifyToast('Line of sight is blocked by terrain, pillars, or smoke!', 'combat'); return; }
    const highGround = getZoneHeight(zone, ax, az) - tyGround > 0.65 ? (hero.classId === 'ranger' ? 3 : 2) : 0, coverPenalty = hindered || los === 'hindered' ? -2 : 0;
    const isFireOrRadiant = ability.statusEffect === 'burning' || FIRE_OR_RADIANT_IDS.has(ability.id), boltCol = isFireOrRadiant ? 0xf97316 : ability.sfx === 'frost' ? 0x38bdf8 : ability.sfx === 'bell' ? 0xfde047 : 0xf1f5f9;
    const pendingImpacts: Array<() => void> = [], fireImpacts = () => pendingImpacts.forEach((fn) => fn());
    if (ability.kind === 'melee' || ability.kind === 'combo_charge') {
      const slashCol = isFireOrRadiant ? 0xfb923c : hero.classId === 'rogue' ? 0xc084fc : 0xfef08a;
      this.triggerMeleeLungeAnim(attacker, tx, tz, () => { this.vfx.spawnSlashArc(tx, tyGround + 0.9, tz, ax, az, slashCol); this.vfx.spawnRing(tx, tyGround + 0.16, tz, 0xef4444, 1.15); this.vfx.spawnSparks(tx, tyGround + 0.85, tz, slashCol, 9); this.sceneMgr.triggerCameraShake(0.11, 0.16); fireImpacts(); });
    } else if (ability.kind === 'ranged' || ability.kind === 'combo_strafe') {
      this.triggerCastRecoilAnim(attacker, tx, tz);
      this.vfx.spawnProjectile(ax, ay, az, tx, ty, tz, boltCol, hero.classId === 'ranger' || hero.classId === 'rogue' ? 'arrow' : 'orb', () => { this.vfx.spawnRing(tx, tyGround + 0.18, tz, boltCol, 1.25); this.vfx.spawnSparks(tx, tyGround + 0.85, tz, boltCol, 10); this.sceneMgr.triggerCameraShake(0.09, 0.14); fireImpacts(); });
    } else if (ability.kind === 'aoe') {
      const ringCol = ability.groundHazard === 'ice' ? 0x38bdf8 : ability.groundHazard === 'smoke' ? 0x94a3b8 : ability.groundHazard === 'banner' ? 0xfacc15 : 0xf97316, rad = (ability.aoeRadius ?? 2.3) + (ability.id === 'cleric_sanctify' && gameStore.heroHasPassive(hero, 'monstrance_echo') ? 1 : 0);
      this.triggerCastRecoilAnim(attacker, tx, tz);
      this.vfx.spawnProjectile(ax, ay, az, tx, tyGround + 0.4, tz, ringCol, 'orb', () => { this.vfx.spawnRing(tx, tyGround + 0.18, tz, ringCol, rad); this.vfx.spawnSparks(tx, tyGround + 0.6, tz, ringCol, 14); this.sceneMgr.triggerCameraShake(0.14, 0.20); fireImpacts(); });
    }
    if (ability.groundHazard) this.spawnHazardPatch(ability.groundHazard, tx, tz, ability.groundHazard === 'banner' ? 0 : 1, 3, true, 4);
    if (isFireOrRadiant) { this.igniteOilNear(tx, tz, 2.4); if (gameStore.heroHasPassive(hero, 'lantern_hearth_heal')) this.spawnHazardPatch('hearth_tile', tx, tz, 0, 2, true, 3); }
    if (ability.id === 'cleric_sanctify') {
      const rad = (ability.aoeRadius ?? 2.6) + (gameStore.heroHasPassive(hero, 'monstrance_echo') ? 1 : 0);
      for (const ally of combat.units.filter((u) => u.isHero && u.hp > 0 && Math.hypot(u.gridX - tx, u.gridZ - tz) <= rad)) {
        const heal = Math.round((ability.healAmount ?? 10) * (gameStore.hasBlessing('benediction') ? 1.25 : 1)); ally.hp = Math.min(ally.maxHp, ally.hp + heal);
        if (gameStore.state.party[ally.heroIndex!]) gameStore.state.party[ally.heroIndex!].hp = ally.hp; statusSystem.remove(ally, 'hexed');
        this.emitPopup(ally.gridX, getZoneHeight(zone, ally.gridX, ally.gridZ) + 1.5, ally.gridZ, `+${heal} HP`, 'heal');
      }
    }
    if (ability.id === 'rogue_smoke') { statusSystem.apply(attacker, 'guarded', 2, 1); if (ability.healAmount) { attacker.hp = Math.min(attacker.maxHp, attacker.hp + ability.healAmount); hero.hp = attacker.hp; } }
    let scoredKill = false, totalDmg = 0, hitCount = 0, lastVictimName = '';
    const bannerBuff = combat.hazards.some((h) => h.kind === 'banner' && h.ownerIsHero && Math.hypot(h.x - ax, h.z - az) <= 3.2) ? 3 : 0;
    const wineBuff = (attacker.wineBuffTurns ?? 0) > 0 ? 3 : 0;
    const applyDamage = (victim: CombatUnit) => {
      if (victim.uid === 'ground_pt' || victim.hp <= 0) return;
      const roll = ability.damageMin + Math.floor(Math.random() * (ability.damageMax - ability.damageMin + 1));
      let comboBonus = 0, forceCrit = false;
      const comboNotes: string[] = [];
      if (ability.shatterChilled && statusSystem.has(victim, 'chilled')) { comboBonus += 4; statusSystem.remove(victim, 'chilled'); comboNotes.push('SHATTER +4'); }
      if (ability.detonateBurn && statusSystem.has(victim, 'burning')) { comboBonus += 5; comboNotes.push('DETONATE +5'); }
      if (ability.bonusVsBleed && (statusSystem.has(victim, 'bleeding') || statusSystem.has(victim, 'staggered'))) { comboBonus += 5; forceCrit = true; comboNotes.push('BLEED CRIT'); }
      if (hero.classId === 'rogue') {
        const flank = combat.units.some((a) => a.isHero && a.uid !== attacker.uid && a.hp > 0 && Math.hypot(a.gridX - victim.gridX, a.gridZ - victim.gridZ) <= 1.9);
        const inSmoke = combat.hazards.some((h) => h.kind === 'smoke' && Math.hypot(h.x - ax, h.z - az) <= 1.6);
        if (flank || inSmoke) { comboBonus += 5; comboNotes.push('FLANK +5'); }
      }
      const isOccult = victim.def?.tier === 'occult' || victim.def?.tier === 'boss' || victim.def?.tier === 'miniboss';
      if (hero.classId === 'cleric' && isFireOrRadiant && isOccult) comboBonus += 4;
      if (gameStore.heroHasPassive(hero, 'silver_bane') && isOccult) { comboBonus += 4; victim.undyingGritUsed = true; }
      if ((victim.quarryMarkedTurns ?? 0) > 0) comboBonus += 3;
      if ((victim.tacticalDefMod ?? 0) < 0) comboBonus += Math.abs(victim.tacticalDefMod!);
      if (gameStore.hasBlessing('hunters_blood') && victim.def?.tier === 'beast') comboBonus += 3;
      if (gameStore.hasBlessing('hearth_spark') && isFireOrRadiant) comboBonus += 2;
      if (gameStore.hasBlessing('winters_edge') && (statusSystem.has(victim, 'chilled') || statusSystem.has(victim, 'bleeding'))) comboBonus += 2;
      if (gameStore.hasBlessing('silver_tempered')) comboBonus += 2;
      const isCrit = forceCrit || Math.random() < (band.band === 'last_stand' ? 0.30 : 0.14);
      const eMit = Math.max(0, Math.floor((victim.defense + statusSystem.getDefenseDelta(victim) - 10) * (isFireOrRadiant ? 0.25 : 0.45)));
      let rawDmg = Math.max(3, Math.round((roll + Math.floor((hero.attackBonus + band.atkDelta + bannerBuff + wineBuff) * 0.65) + (attacker.tacticalAtkMod ?? 0) + highGround + ((victim.quarryMarkedTurns ?? 0) > 0 ? 0 : coverPenalty) + comboBonus) * statusSystem.getOutgoingDamageMultiplier(attacker)) - eMit);
      if (victim.harmonicWard && (ability.kind === 'ranged' || ability.kind === 'combo_strafe')) {
        if (ability.dispel) { victim.harmonicWard = false; comboNotes.push('WARD BROKEN!'); }
        else { rawDmg = Math.max(2, Math.round(rawDmg * 0.5)); comboNotes.push('WARDED'); }
      } else if (victim.harmonicWard && (ability.kind === 'melee' || ability.kind === 'combo_charge')) { victim.harmonicWard = false; comboNotes.push('WARD SHATTERED!'); }
      if (victim.petrifiedShell) {
        if (ability.statusEffect === 'staggered' || ability.dispel) { victim.petrifiedShell = false; comboNotes.push('SHELL CRACKED!'); }
        else rawDmg = Math.max(2, Math.round(rawDmg * 0.3));
      }
      const dmg = statusSystem.filterIncomingDamage(victim, Math.max(3, isCrit ? Math.round(rawDmg * 1.45) : rawDmg), isFireOrRadiant).finalDamage;
      if (victim.asset === 'enemy_skeletal_miner' && !victim.undyingGritUsed && !isFireOrRadiant && victim.hp - dmg <= 0) {
        victim.undyingGritUsed = true; victim.hp = 1;
        this.emitPopup(victim.gridX, getZoneHeight(zone, victim.gridX, victim.gridZ) + 1.6, victim.gridZ, '💀 UNDYING GRIT!', 'status');
        combat.log.unshift(`💀 ${victim.name} defies death at 1 HP (use Fire/Radiant/Silver)!`);
        this.triggerHitFlinch(victim, victim.gridX, victim.gridZ - 1); return;
      }
      victim.hp = Math.max(0, victim.hp - dmg); totalDmg += dmg; hitCount++; lastVictimName = shortUnitName(victim.name, false);
      if (statusSystem.has(victim, 'bleeding') && gameStore.heroHasPassive(hero, 'bleed_refund_lunge') && (hero.cooldowns.rogue_lunge ?? 0) > 0) hero.cooldowns.rogue_lunge -= 1;
      if (highGround > 0 && gameStore.heroHasPassive(hero, 'high_crag_chill') && victim.hp > 0) statusSystem.apply(victim, 'chilled', 1, 2);
      const vy = getZoneHeight(zone, victim.gridX, victim.gridZ), vxSnap = victim.gridX, vzSnap = victim.gridZ;
      const label = comboNotes.length > 0 ? `${comboNotes[0]} -${dmg}` : highGround > 0 ? `HIGH GROUND -${dmg}` : isCrit ? `CRIT -${dmg}!` : `-${dmg}`;
      const tone = isCrit || comboNotes.length > 0 ? 'crit' : 'damage';
      pendingImpacts.push(() => { this.triggerHitFlinch(victim, ax, az); this.emitPopup(vxSnap, vy + 1.5, vzSnap, label, tone); if (isCrit) this.sceneMgr.triggerCameraShake(0.16, 0.22); });
      if (ability.markQuarry && victim.hp > 0) { victim.quarryMarkedTurns = 2; this.emitPopup(victim.gridX, vy + 1.95, victim.gridZ, '🎯 MARKED', 'status'); }
      if (ability.knockback && victim.hp > 0) { this.pushUnitAwayFrom(victim, ax, az, ability.knockback); this.applyHazardStepEffects(victim); }
      if (ability.statusEffect && victim.hp > 0) {
        statusSystem.apply(victim, ability.statusEffect, ability.statusTurns ?? 2, ability.statusPotency ?? 3);
        if (ability.statusEffect === 'staggered') {
          victim.petrifiedShell = false;
          if (combat.telegraphs.some((t) => t.casterUid === victim.uid)) {
            combat.telegraphs = combat.telegraphs.filter((t) => t.casterUid !== victim.uid);
            combat.log.unshift(`⚡ ${attacker.name} STAGGERS ${victim.name} — telegraph INTERRUPTED!`);
            this.emitPopup(victim.gridX, vy + 1.95, victim.gridZ, '⚡ INTERRUPTED!', 'status');
          }
        }
      }
      combat.log.unshift(`${ability.icon} ${attacker.name} hits ${victim.name} with ${ability.name} for ${dmg} dmg${isCrit ? ' (CRIT!)' : ''}.`);
      if (victim.hp <= 0) { scoredKill = true; this.markEnemySlain(victim); }
      else if ((ability.kind === 'melee' || ability.kind === 'combo_charge') && (victim.riposteCharges ?? 0) > 0 && attacker.hp > 0) {
        victim.riposteCharges!--;
        const cDmg = Math.max(4, Math.round((victim.damageMin + Math.random() * (victim.damageMax - victim.damageMin)) * 0.72));
        const dealtR = this.damageHeroUnit(attacker, cDmg, `${victim.name}'s Buckler Riposte`, false, victim.gridX, victim.gridZ);
        this.emitCallout(`🛡️ ${shortUnitName(victim.name, false)} Ripostes ${shortUnitName(attacker.name, true)} (-${dealtR})!`, 'enemy');
      }
    };
    if (ability.pierceLine) {
      const len = Math.hypot(tx - ax, tz - az) || 1, ux = (tx - ax) / len, uz = (tz - az) / len;
      combat.units.filter((u) => !u.isHero && u.hp > 0 && ((u.gridX - ax) * ux + (u.gridZ - az) * uz) >= 0.5 && ((u.gridX - ax) * ux + (u.gridZ - az) * uz) <= effRange + 0.5 && Math.abs((u.gridX - ax) * -uz + (u.gridZ - az) * ux) <= 1.25).forEach(applyDamage);
    } else if (ability.kind === 'aoe') {
      const rad = (ability.aoeRadius ?? 2.5) + (ability.id === 'cleric_sanctify' && gameStore.heroHasPassive(hero, 'monstrance_echo') ? 1 : 0);
      combat.units.filter((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - tx, u.gridZ - tz) <= rad).forEach(applyDamage);
    } else {
      applyDamage(target);
      if (ability.id === 'cleric_bell' && gameStore.heroHasPassive(hero, 'monstrance_echo')) {
        const extra = combat.units.find((u) => !u.isHero && u.uid !== target.uid && u.hp > 0 && Math.hypot(u.gridX - target.gridX, u.gridZ - target.gridZ) <= 2.2);
        if (extra) applyDamage(extra);
      }
    }
    if (hitCount > 0) this.emitCallout(`${ability.icon} ${shortUnitName(attacker.name, true)} → ${ability.name} (${hitCount === 1 ? lastVictimName : `${hitCount} foes`}: -${totalDmg} DMG${scoredKill ? ' 💀' : ''})`, 'hero');
    audioSystem.playSfx(ability.sfx ?? (ability.kind === 'ranged' ? 'magic' : 'sword'));
    if (scoredKill && ability.resetOnKill) {
      hero.cooldowns[ability.id] = 0; attacker.hasMoved = false;
      combat.log.unshift(`💀 Coup de Grâce Reset! ${attacker.name} regains Move & resets cooldown!`);
    } else spendCd();
    attacker.hasActed = true; this.applyMireilleLeyResonance(hero, attacker);
    combat.log = combat.log.slice(0, 18);
    this.scheduleAutoAdvanceOrEnd(); this.rebuildOverlays(); this.checkCombatVictory(); gameStore.emitChange();
  }
  private executeFreeAbility(attacker: CombatUnit, hero: typeof gameStore.state.party[number], ability: AbilityDef, target: CombatUnit, ax: number, ay: number, az: number, tx: number, ty: number, tz: number): void {
    const combat = gameStore.state.combat!, zone = this.streamer.activeZone, isEnemyFree = ability.tacticalTarget === 'enemy' || (!target.isHero && ability.kind !== 'buff' && ability.kind !== 'heal');
    if (isEnemyFree && checkLineOfSight(zone, ax, az, tx, tz, combat.hazards) === 'blocked') { gameStore.notifyToast('Line of sight is blocked by terrain, pillars, or smoke!', 'combat'); return; }
    const modTurns = ability.modTurns ?? 2, notes: string[] = [];
    if (isEnemyFree) {
      this.triggerCastRecoilAnim(attacker, tx, tz); const col = ability.dispel ? 0xa855f7 : ability.selfSmoke ? 0x94a3b8 : 0x22c55e;
      this.vfx.spawnProjectile(ax, ay, az, tx, ty + 0.9, tz, col, ability.markQuarry ? 'arrow' : 'orb', () => { this.vfx.spawnRing(tx, ty + 0.18, tz, col, 1.45); this.vfx.spawnSparks(tx, ty + 0.85, tz, col, 10); this.triggerHitFlinch(target, ax, az); });
      if (ability.dispel) { if (target.harmonicWard) { target.harmonicWard = false; notes.push('WARD STRIPPED'); } if (target.petrifiedShell) { target.petrifiedShell = false; notes.push('SHELL CRACKED'); } if (statusSystem.has(target, 'guarded')) { statusSystem.remove(target, 'guarded'); notes.push('GUARD BROKEN'); } }
      if (ability.interruptTelegraph && combat.telegraphs.some((t) => t.casterUid === target.uid)) { combat.telegraphs = combat.telegraphs.filter((t) => t.casterUid !== target.uid); notes.push('INTERRUPTED'); }
      if (ability.markQuarry) { target.quarryMarkedTurns = modTurns; notes.push('MARKED +3 DMG'); }
      if (ability.atkMod) { target.tacticalAtkMod = (target.tacticalAtkMod ?? 0) + ability.atkMod; target.tacticalModTurns = Math.max(target.tacticalModTurns ?? 0, modTurns); notes.push(`${ability.atkMod} ATK`); }
      if (ability.defMod) { target.tacticalDefMod = (target.tacticalDefMod ?? 0) + ability.defMod; target.tacticalModTurns = Math.max(target.tacticalModTurns ?? 0, modTurns); notes.push(`${ability.defMod} DEF`); }
      if (ability.selfSmoke) { this.spawnHazardPatch('smoke', ax, az, 0, 2, true, 1); notes.push('SMOKE VEIL'); }
      if (ability.damageMax > 0) { const chip = ability.damageMin + Math.floor(Math.random() * (ability.damageMax - ability.damageMin + 1)); target.hp = Math.max(0, target.hp - chip); notes.unshift(`-${chip}`); if (target.hp <= 0) this.markEnemySlain(target); }
      this.emitPopup(tx, ty + 1.65, tz, notes.length ? `⚡ ${notes.slice(0, 2).join(' • ')}` : `⚡ ${ability.name}`, 'status');
      this.emitCallout(`⚡ FREE ${ability.icon} ${shortUnitName(attacker.name, true)} → ${ability.name} on ${shortUnitName(target.name, false)} (${notes.join(', ')})`, 'hero');
      combat.log.unshift(`⚡ [FREE] ${attacker.name} casts ${ability.name} on ${target.name} (${notes.join(', ')}).`);
    } else {
      const allyTarget = target.isHero ? target : attacker, hy = getZoneHeight(zone, allyTarget.gridX, allyTarget.gridZ); this.triggerCastRiseAnim(attacker);
      this.vfx.spawnRing(allyTarget.gridX, hy + 0.18, allyTarget.gridZ, 0x34d399, 1.55); this.vfx.spawnSparks(allyTarget.gridX, hy + 0.9, allyTarget.gridZ, 0xa7f3d0, 10);
      if (ability.healAmount) { const amt = Math.round(ability.healAmount * (gameStore.hasBlessing('benediction') ? 1.25 : 1)); allyTarget.hp = Math.min(allyTarget.maxHp, allyTarget.hp + amt); if (gameStore.state.party[allyTarget.heroIndex!]) gameStore.state.party[allyTarget.heroIndex!].hp = allyTarget.hp; notes.push(`+${amt} HP`); }
      if (ability.cleanse) { statusSystem.cleanseNegative(allyTarget); notes.push('CLEANSED'); }
      if (ability.atkMod) { allyTarget.tacticalAtkMod = (allyTarget.tacticalAtkMod ?? 0) + ability.atkMod; allyTarget.tacticalModTurns = Math.max(allyTarget.tacticalModTurns ?? 0, modTurns); notes.push(`+${ability.atkMod} ATK`); }
      if (ability.defMod) { allyTarget.tacticalDefMod = (allyTarget.tacticalDefMod ?? 0) + ability.defMod; allyTarget.tacticalModTurns = Math.max(allyTarget.tacticalModTurns ?? 0, modTurns); notes.push(`+${ability.defMod} DEF`); }
      if (ability.moveMod) { allyTarget.tacticalMoveMod = (allyTarget.tacticalMoveMod ?? 0) + ability.moveMod; allyTarget.tacticalModTurns = Math.max(allyTarget.tacticalModTurns ?? 0, modTurns); notes.push(`+${ability.moveMod} MOVE`); }
      if (ability.taunt) { attacker.tauntTurns = Math.max(attacker.tauntTurns ?? 0, modTurns); notes.push('TAUNT'); }
      this.syncUnitBandStats(allyTarget); this.emitPopup(allyTarget.gridX, hy + 1.65, allyTarget.gridZ, `⚡ ${notes.slice(0, 2).join(' ')}`, 'heal');
      this.emitCallout(`⚡ FREE ${ability.icon} ${shortUnitName(attacker.name, true)} → ${ability.name} on ${shortUnitName(allyTarget.name, true)} (${notes.join(', ')})`, 'heal');
      combat.log.unshift(`⚡ [FREE] ${attacker.name} casts ${ability.name} on ${allyTarget.name} (${notes.join(', ')}).`);
    }
    attacker.hasUsedFreeAction = true; if (ability.cooldown > 0) hero.cooldowns[ability.id] = ability.cooldown;
    combat.selectedAbilityId = getActiveHeroAbilities(hero)[0].id; audioSystem.playSfx(ability.sfx ?? 'magic');
    this.refreshEnemyIntents(); combat.log = combat.log.slice(0, 18); this.clearHoverPreview(); this.rebuildOverlays(); this.checkCombatVictory();
    if (attacker.hasActed) this.scheduleAutoAdvanceOrEnd(); gameStore.emitChange();
  }
  private applyMireilleLeyResonance(hero: { classId: string; cooldowns: Record<string, number> }, unit: CombatUnit): void {
    if (hero.classId !== 'mage') return;
    const zone = this.streamer.activeZone;
    if (getZoneHeight(zone, unit.gridX, unit.gridZ) <= 5.0 && !zone.id.startsWith('dungeon_')) return;
    for (const k of Object.keys(hero.cooldowns)) if (hero.cooldowns[k] > 0) { hero.cooldowns[k] -= 1; break; }
  }
  private markEnemySlain(victim: CombatUnit): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    combat.log.unshift(`💀 ${victim.name} is vanquished!`);
    gameStore.state.enemiesSlainCount += 1;
    if (victim.asset === 'enemy_coven_acolyte') {
      const bossAlly = combat.units.find((u) => !u.isHero && u.hp > 0 && (u.asset === 'enemy_coven_witch' || u.asset === 'enemy_coven_warlock'));
      if (bossAlly) { bossAlly.hp = Math.min(bossAlly.maxHp, bossAlly.hp + 16); combat.log.unshift(`🕯️ Fanatic Offering! ${victim.name}'s death heals ${bossAlly.name} (+16 HP)!`); }
    }
    if (victim.isSummon || this.summonMeshes.has(victim.uid)) {
      const sm = this.summonMeshes.get(victim.uid);
      if (sm) this.triggerToppleAnim(sm, () => { characterAnimator.unregister(`sum_${victim.uid}`); this.summonGroup.remove(sm); this.summonMeshes.delete(victim.uid); }, this.getUnitAnimKey(victim));
      return;
    }
    if (victim.worldInstanceIndex !== undefined) {
      const key = `${this.streamer.activeZone.id}:${victim.worldInstanceIndex}`;
      if (!gameStore.state.defeatedEnemyKeys.includes(key)) gameStore.state.defeatedEnemyKeys.push(key);
      const idx = victim.worldInstanceIndex, prop = this.streamer.getPropEntry(idx);
      if (prop) this.triggerToppleAnim(prop.group, () => this.streamer.hideDefeatedEnemy(idx), this.getUnitAnimKey(victim));
      else this.streamer.hideDefeatedEnemy(idx);
    }
  }
  public isHeroAttackExhausted(unit: CombatUnit): boolean {
    const combat = gameStore.state.combat;
    if (!combat || !unit.isHero || unit.hp <= 0) return true;
    if (combat.comboPendingTarget && unit.heroIndex === combat.activeHeroIndex) return false;
    if (unit.hasActed) return true;
    const cantMove = unit.hasMoved || statusSystem.has(unit, 'rooted');
    if (!cantMove) return false;
    const hero = unit.heroIndex !== undefined ? gameStore.state.party[unit.heroIndex] : undefined;
    if (!hero) return true;
    const zone = this.streamer.activeZone, enemies = combat.units.filter((u) => !u.isHero && u.hp > 0), allies = combat.units.filter((u) => u.isHero && u.hp > 0);
    for (const ab of getActiveHeroAbilities(hero)) {
      if ((hero.cooldowns[ab.id] ?? 0) > 0 || ab.kind === 'buff') continue;
      if (ab.kind === 'heal') {
        if (allies.some((a) => a.hp / a.maxHp < 0.85 && Math.hypot(a.gridX - unit.gridX, a.gridZ - unit.gridZ) <= ab.range + 0.45)) return false;
      } else if (enemies.some((e) => Math.hypot(e.gridX - unit.gridX, e.gridZ - unit.gridZ) <= this.getEffectiveRange(unit, ab, e) + 0.45
        && (ab.kind === 'melee' || ab.kind === 'combo_charge' || ab.kind === 'trap' || checkLineOfSight(zone, unit.gridX, unit.gridZ, e.gridX, e.gridZ, combat.hazards) !== 'blocked'))) return false;
    }
    return true;
  }
  public isHeroTurnExhausted(unit: CombatUnit): boolean {
    const combat = gameStore.state.combat;
    if (!combat || !unit.isHero || unit.hp <= 0) return true;
    if (combat.comboPendingTarget && unit.heroIndex === combat.activeHeroIndex) return false;
    const cantMove = unit.hasMoved || statusSystem.has(unit, 'rooted');
    if (unit.hasActed) return cantMove;
    return this.isHeroAttackExhausted(unit);
  }
  private findNextReadyHero(afterHeroIndex: number): CombatUnit | undefined {
    const heroes = gameStore.state.combat?.units.filter((u) => u.isHero && u.hp > 0) ?? [];
    if (heroes.length === 0) return undefined;
    const start = Math.max(0, heroes.findIndex((u) => u.heroIndex === afterHeroIndex) + 1) % heroes.length;
    for (let i = 0; i < heroes.length; i++) {
      const cand = heroes[(start + i) % heroes.length];
      if (cand.heroIndex !== afterHeroIndex && !this.isHeroAttackExhausted(cand)) return cand;
    }
    return undefined;
  }
  private scheduleAutoAdvanceOrEnd(): void {
    const combat = gameStore.state.combat;
    if (!combat?.active || combat.turn !== 'party' || this.comboMoving || combat.comboPendingTarget) return;
    if (!combat.units.some((u) => !u.isHero && u.hp > 0 && !u.isSummon)) return;
    const cur = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex);
    if (!cur || !this.isHeroAttackExhausted(cur)) return;
    if (this.findNextReadyHero(combat.activeHeroIndex)) { this.autoEndTimer = 0; combat.autoEndingTurn = false; this.autoAdvanceTimer = 0.48; return; }
    if (combat.units.filter((u) => u.isHero && u.hp > 0).every((u) => this.isHeroTurnExhausted(u))) {
      this.autoAdvanceTimer = 0; this.autoEndTimer = 0.72; combat.autoEndingTurn = true;
      this.emitCallout(`✓ Party turn complete — Enemy Turn…`, 'turn');
    }
  }
  private autoAdvanceIfDone(): void {
    const combat = gameStore.state.combat;
    if (!combat?.active || combat.turn !== 'party' || this.comboMoving || combat.comboPendingTarget) return;
    const cur = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex);
    if (!cur || !this.isHeroAttackExhausted(cur)) return;
    const nextReady = this.findNextReadyHero(combat.activeHeroIndex);
    if (nextReady?.heroIndex !== undefined) {
      combat.activeHeroIndex = nextReady.heroIndex; gameStore.selectHero(nextReady.heroIndex);
      combat.selectedAbilityId = getActiveHeroAbilities(gameStore.state.party[nextReady.heroIndex])[0].id;
      this.clearHoverPreview(); this.rebuildOverlays(); this.autoFocusHero(); gameStore.emitChange();
    } else this.scheduleAutoAdvanceOrEnd();
  }
  public endPartyTurn(): void {
    const combat = gameStore.state.combat;
    if (!combat?.active || combat.turn !== 'party') return;
    this.shoveMode = this.comboMoving = false;
    combat.comboPendingTarget = combat.comboPendingHindered = false; combat.selectedThrowableId = null;
    this.cancelAutoTimers(); this.clearHoverPreview(); combat.turn = 'enemy'; this.clearOverlays();
    this.enemyTurnQueue = [
      ...combat.telegraphs.map((tele): EnemyTurnStep => ({ kind: 'telegraph', tele })),
      ...combat.units.filter((e) => !e.isHero && e.hp > 0).map((e): EnemyTurnStep => ({ kind: 'enemy', uid: e.uid })),
      { kind: 'finish_round' },
    ];
    combat.telegraphs = []; this.actingEnemyUid = null; this.enemyTurnDueMs = performance.now() + 340;
    this.emitCallout(`🔴 Enemy Turn — Round ${combat.round}`, 'turn');
    combat.log.unshift(`--- Enemy Turn (Round ${combat.round}) ---`);
    gameStore.emitChange();
  }
  public retreatFromCombat(): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    for (const u of combat.units) {
      if (u.isHero && u.heroIndex !== undefined && gameStore.state.party[u.heroIndex]) {
        const h = gameStore.state.party[u.heroIndex];
        h.hp = Math.max(1, Math.min(h.maxHp, u.hp));
      }
    }
    this.abortCombatScene();
    gameStore.state.combat = null;
    gameStore.setMode('exploration');
    gameStore.notifyToast('Party disengaged from skirmish.', 'info');
  }
  public update(dt: number, timeSec: number): void {
    this.vfx.update(dt);
    for (let i = this.animList.length - 1; i >= 0; i--) {
      const a = this.animList[i];
      a.age += dt;
      const t = Math.min(1, a.age / a.duration);
      if (a.kind === 'hop_walk') {
        if (a.waypoints && a.waypoints.length >= 2) {
          const segs = a.waypoints.length - 1, f = t * segs, idx = Math.min(segs - 1, Math.floor(f));
          const p0 = a.waypoints[idx], p1 = a.waypoints[idx + 1];
          a.obj.position.lerpVectors(p0, p1, f - idx);
          if ((p1.x - p0.x) ** 2 + (p1.z - p0.z) ** 2 > 0.001) a.obj.rotation.y = Math.atan2(p1.x - p0.x, p1.z - p0.z);
        } else { a.obj.position.lerpVectors(a.startPos, a.endPos, t); if (a.targetYaw !== undefined) a.obj.rotation.y = a.targetYaw; }
        a.obj.rotation.x = a.obj.rotation.z = 0;
      } else if (a.kind === 'melee_lunge') {
        a.obj.rotation.set(0, a.targetYaw ?? a.baseRotY, 0);
        if (t < 0.25) a.obj.position.copy(a.startPos);
        else if (t < 0.56) {
          const u = (t - 0.25) / 0.31; a.obj.position.lerpVectors(a.startPos, a.endPos, u * (2 - u));
          if (t >= 0.45 && !a.impactFired) { a.impactFired = true; a.onImpact?.(); }
        } else {
          if (!a.impactFired) { a.impactFired = true; a.onImpact?.(); }
          const u = (t - 0.56) / 0.44; a.obj.position.lerpVectors(a.endPos, a.startPos, u * (2 - u));
        }
      } else if (a.kind === 'cast_recoil' || a.kind === 'cast_rise') {
        if (a.targetYaw !== undefined) a.obj.rotation.y = a.targetYaw;
        a.obj.rotation.x = a.obj.rotation.z = 0;
      } else if (a.kind === 'hit_flinch') {
        a.obj.position.lerpVectors(a.startPos, a.endPos, Math.sin(t * Math.PI) * 0.65); a.obj.rotation.x = a.obj.rotation.z = 0;
      } else if (a.kind === 'topple') {
        const hasRig = Boolean(a.animKey && characterAnimator.hasRig(a.animKey));
        if (!hasRig && t > 0.35) a.obj.scale.setScalar(Math.max(0.05, 1 - ((t - 0.35) / 0.65) * 0.9));
        else if (hasRig && t > 0.78) a.obj.scale.setScalar(Math.max(0.05, 1 - ((t - 0.78) / 0.22) * 0.92));
      }
      if (t >= 1) {
        this.animList.splice(i, 1);
        if (a.kind === 'hop_walk') { a.obj.position.copy(a.endPos); a.obj.rotation.x = a.obj.rotation.z = 0; if (a.animKey) characterAnimator.setMoving(a.animKey, false); }
        else if (a.kind === 'topple') { a.obj.rotation.set(0, a.baseRotY, 0); a.obj.scale.setScalar(1); }
        else { a.obj.position.copy(a.startPos); a.obj.rotation.x = a.obj.rotation.z = 0; if (a.targetYaw !== undefined) a.obj.rotation.y = a.targetYaw; }
        if (a.heroIndex !== undefined) this.streamer.setHeroAnimLock(a.heroIndex, false, a.endPos.x, a.endPos.z);
        a.onDone?.();
      }
    }
    const combat = gameStore.state.combat;
    if (!combat?.active) return;
    if (this.activeBeaconMesh) {
      const [ring, arrow] = this.activeBeaconMesh.children;
      if (ring) ring.scale.set(1 + Math.sin(timeSec * 5.2) * 0.08, 1 + Math.sin(timeSec * 5.2) * 0.08, 1);
      if (arrow) { arrow.position.y = 2.05 + Math.sin(timeSec * 4.5) * 0.14; arrow.rotation.y = timeSec * 2.2; }
    }
    this.targetReticleMeshes.forEach((rt, i) => { const sc = 1 + Math.sin(timeSec * 6.5 + i * 0.9) * 0.09; rt.scale.set(sc, sc, 1); });
    this.statusCueGroup.children.forEach((c, idx) => { c.position.y += Math.sin(timeSec * 4 + idx) * 0.002; });
    this.streamer.syncPartyPositions(timeSec);
    const nowMs = performance.now();
    const timerDt = this.lastWallMs > 0 ? Math.min(0.35, Math.max(dt, (nowMs - this.lastWallMs) * 0.001)) : dt;
    this.lastWallMs = nowMs;
    if (combat.turn === 'party' && !this.comboMoving && !combat.comboPendingTarget) {
      if (this.autoAdvanceTimer > 0 && (this.autoAdvanceTimer -= timerDt) <= 0) { this.autoAdvanceTimer = 0; this.autoAdvanceIfDone(); }
      else if (this.autoEndTimer > 0 && (this.autoEndTimer -= timerDt) <= 0) { this.autoEndTimer = 0; combat.autoEndingTurn = false; this.endPartyTurn(); }
    }
    if (combat.turn === 'enemy' && this.enemyTurnQueue.length > 0 && performance.now() >= this.enemyTurnDueMs) this.stepEnemyTurnQueue();
  }
  private stepEnemyTurnQueue(): void {
    const combat = gameStore.state.combat;
    if (!combat?.active || combat.turn !== 'enemy') return;
    const step = this.enemyTurnQueue.shift();
    if (!step) return;
    if (step.kind === 'telegraph') { this.enemyTurnDueMs = performance.now() + (this.executeTelegraphStep(step.tele) ? 560 : 80); gameStore.emitChange(); return; }
    if (step.kind === 'enemy') {
      const enemy = combat.units.find((u) => u.uid === step.uid && !u.isHero && u.hp > 0);
      if (!enemy) { this.enemyTurnDueMs = performance.now() + 40; return; }
      this.actingEnemyUid = enemy.uid; this.rebuildBeacons();
      const res = this.executeSingleEnemyStep(enemy);
      this.checkCombatVictory();
      if (!gameStore.state.combat) return;
      this.enemyTurnDueMs = performance.now() + (res.multi ? 820 : res.acted ? 680 : 280); gameStore.emitChange(); return;
    }
    this.actingEnemyUid = null; this.finishEnemyTurnRound();
  }
  private executeTelegraphStep(tele: BossTelegraph): boolean {
    const combat = gameStore.state.combat;
    if (!combat) return false;
    const zone = this.streamer.activeZone, caster = combat.units.find((u) => u.uid === tele.casterUid && u.hp > 0);
    if (!caster || statusSystem.has(caster, 'staggered')) return false;
    let hitAny = false;
    const mid = tele.tiles[Math.floor(tele.tiles.length / 2)];
    if (mid) {
      const my = getZoneHeight(zone, mid.x, mid.z);
      this.vfx.spawnRing(mid.x, my + 0.2, mid.z, 0xdc2626, 3.0); this.vfx.spawnSparks(mid.x, my + 0.7, mid.z, 0xf97316, 16);
      this.sceneMgr.triggerCameraShake(0.18, 0.24);
    }
    this.emitCallout(`💥 ${shortUnitName(tele.casterName, false)} unleashes ${tele.abilityName}!`, 'enemy');
    for (const h of combat.units.filter((u) => u.isHero && u.hp > 0)) {
      if (!tele.tiles.some((pt) => Math.hypot(pt.x - h.gridX, pt.z - h.gridZ) <= 0.85)) continue;
      if (tele.requiresLoS && tele.originX !== undefined && tele.originZ !== undefined && checkLineOfSight(zone, tele.originX, tele.originZ, h.gridX, h.gridZ, combat.hazards) === 'blocked') {
        combat.log.unshift(`🏛️ ${h.name} shelters behind a crypt pillar from ${tele.abilityName}!`);
        this.emitPopup(h.gridX, getZoneHeight(zone, h.gridX, h.gridZ) + 1.6, h.gridZ, '🏛️ SHELTERED!', 'status'); continue;
      }
      hitAny = true;
      const raw = tele.damageMin + Math.floor(Math.random() * (tele.damageMax - tele.damageMin + 1));
      const dmg = Math.max(5, raw - Math.max(0, Math.floor((h.defense + statusSystem.getDefenseDelta(h) - 10) * 0.38)));
      this.damageHeroUnit(h, dmg, `${tele.casterName}'s ${tele.abilityName}`, true, caster.gridX, caster.gridZ);
      if (tele.statusEffect && h.hp > 0) statusSystem.apply(h, tele.statusEffect, 2, 3, this.getHeroImmunities(h));
      if (tele.knockback && h.hp > 0) this.pushUnitAwayFrom(h, caster.gridX, caster.gridZ, tele.knockback);
    }
    if (!hitAny) combat.log.unshift(`🛡️ Your party evaded ${tele.casterName}'s ${tele.abilityName}!`);
    audioSystem.playSfx('fire');
    return true;
  }
  private computeEnemyReachableTiles(enemy: CombatUnit, ignoreTerrain: boolean): Map<string, { x: number; z: number; cost: number; hazRisk: number }> {
    const combat = gameStore.state.combat!, zone = this.streamer.activeZone, out = new Map<string, { x: number; z: number; cost: number; hazRisk: number }>();
    const sx = Math.round(enemy.gridX), sz = Math.round(enemy.gridZ), isRanged = enemy.attackRange >= 3.8;
    const tileRisk = (x: number, z: number) => {
      let r = 0;
      for (const h of combat.hazards) {
        if (Math.hypot(h.x - x, h.z - z) > 0.75) continue;
        if (h.kind === 'fire') r += 9; else if (h.kind === 'snare' && h.ownerIsHero) r += 13;
        else if (h.kind === 'caltrops' && h.ownerIsHero) r += 7; else if (h.kind === 'ice') r += 3;
        else if (h.kind === 'smoke') r += isRanged ? 4.5 : -1.5;
      }
      return r;
    };
    out.set(`${sx},${sz}`, { x: sx, z: sz, cost: 0, hazRisk: tileRisk(sx, sz) });
    if (statusSystem.has(enemy, 'rooted')) return out;
    const maxMove = Math.max(1, enemy.moveRange + statusSystem.getMovePenalty(enemy) + (enemy.tacticalMoveMod ?? 0));
    const occ = new Set(combat.units.filter((u) => u.hp > 0 && u.uid !== enemy.uid).map((u) => `${Math.round(u.gridX)},${Math.round(u.gridZ)}`));
    const pq: Array<{ x: number; z: number; steps: number; cost: number }> = [{ x: sx, z: sz, steps: 0, cost: 0 }];
    while (pq.length > 0) {
      let bi = 0; for (let i = 1; i < pq.length; i++) if (pq[i].cost < pq[bi].cost) bi = i;
      const cur = pq.splice(bi, 1)[0], ck = `${cur.x},${cur.z}`;
      if (cur.cost > (out.get(ck)?.cost ?? Infinity) + 0.001) continue;
      for (const [dx, dz, stepC] of STEP_DIRS) {
        const nx = cur.x + dx, nz = cur.z + dz, nk = `${nx},${nz}`, nSteps = cur.steps + stepC;
        if (nSteps > maxMove + 0.35 || nx < 2 || nz < 2 || nx >= zone.width - 2 || nz >= zone.depth - 2 || occ.has(nk)) continue;
        if (ignoreTerrain ? !isTileWalkable(zone, nx, nz) : !canStepTile(zone, cur.x, cur.z, dx, dz)) continue;
        const hr = tileRisk(nx, nz), nCost = cur.cost + stepC + Math.max(0, hr * 0.35);
        if (nCost >= (out.get(nk)?.cost ?? Infinity)) continue;
        out.set(nk, { x: nx, z: nz, cost: nCost, hazRisk: hr }); pq.push({ x: nx, z: nz, steps: nSteps, cost: nCost });
      }
    }
    return out;
  }
  private executeEnemyFreeAbility(enemy: CombatUnit, livingHeroes: CombatUnit[], livingEnemies: CombatUnit[]): boolean {
    const combat = gameStore.state.combat, free = enemy.def?.freeAbility;
    if (!combat || !free || enemy.hasUsedFreeAction || (enemy.cooldowns?.[free.id] ?? 0) > 0) return false;
    const zone = this.streamer.activeZone, ax = enemy.gridX, az = enemy.gridZ, ay = getZoneHeight(zone, ax, az) + 1.05;
    const modTurns = free.modTurns ?? 2, notes: string[] = [];
    if (free.tacticalTarget === 'ally' || free.kind === 'buff' || free.kind === 'heal') {
      const cands = livingEnemies.filter((a) => Math.hypot(a.gridX - ax, a.gridZ - az) <= free.range + 0.45);
      if (!cands.length) return false;
      const pick = cands.reduce((b, a) => {
        const sc = (u: CombatUnit) => (free.cleanse && u.statuses.some((s) => s.id !== 'guarded') ? 14 : 0) + (free.healAmount ? (1 - u.hp / u.maxHp) * 20 : 0)
          + (u.isBoss ? 6 : 0) + (u.uid === enemy.uid && free.range <= 2 ? 4 : 0) + u.damageMax * 0.35 - (u.tacticalModTurns ? 3 : 0);
        return sc(a) > sc(b) ? a : b;
      });
      if (free.healAmount && pick.hp / pick.maxHp > 0.85 && !free.atkMod && !free.defMod && !free.moveMod && !pick.statuses.some((s) => s.id !== 'guarded')) return false;
      this.triggerCastRiseAnim(enemy);
      const hy = getZoneHeight(zone, pick.gridX, pick.gridZ);
      this.vfx.spawnRing(pick.gridX, hy + 0.18, pick.gridZ, 0xf59e0b, 1.45); this.vfx.spawnSparks(pick.gridX, hy + 0.85, pick.gridZ, 0xfde68a, 8);
      if (free.healAmount) { pick.hp = Math.min(pick.maxHp, pick.hp + free.healAmount); notes.push(`+${free.healAmount} HP`); }
      if (free.cleanse && statusSystem.cleanseNegative(pick) > 0) notes.push('CLEANSED');
      if (free.atkMod) { pick.tacticalAtkMod = (pick.tacticalAtkMod ?? 0) + free.atkMod; pick.tacticalModTurns = Math.max(pick.tacticalModTurns ?? 0, modTurns); notes.push(`+${free.atkMod} ATK`); }
      if (free.defMod) { pick.tacticalDefMod = (pick.tacticalDefMod ?? 0) + free.defMod; pick.tacticalModTurns = Math.max(pick.tacticalModTurns ?? 0, modTurns); notes.push(`+${free.defMod} DEF`); }
      if (free.moveMod) { pick.tacticalMoveMod = (pick.tacticalMoveMod ?? 0) + free.moveMod; pick.tacticalModTurns = Math.max(pick.tacticalModTurns ?? 0, modTurns); notes.push(`+${free.moveMod} MOVE`); }
      this.emitPopup(pick.gridX, hy + 1.65, pick.gridZ, `⚡ ${notes.slice(0, 2).join(' ')}`, 'status');
      this.emitCallout(`⚡ ${free.icon} ${shortUnitName(enemy.name, false)} → ${free.name} (${notes.join(', ')})`, 'enemy');
      combat.log.unshift(`⚡ [FREE] ${enemy.name} uses ${free.name} on ${pick.name} (${notes.join(', ')}).`);
    } else {
      const cands = livingHeroes.filter((h) => Math.hypot(h.gridX - ax, h.gridZ - az) <= free.range + 0.45 && checkLineOfSight(zone, ax, az, h.gridX, h.gridZ, combat.hazards) !== 'blocked');
      if (!cands.length) return false;
      const pick = cands.reduce((b, h) => {
        const sc = (u: CombatUnit) => ((u.tauntTurns ?? 0) > 0 ? 10 : 0) + (free.dispel && statusSystem.has(u, 'guarded') ? 16 : 0) + (free.markQuarry && !(u.quarryMarkedTurns ?? 0) ? 9 : 0)
          + (free.groundHazard === 'oil' ? 7 : 0) + (free.pull && Math.hypot(u.gridX - ax, u.gridZ - az) > 2.2 ? 6 : 0) + (1 - u.hp / u.maxHp) * 8 - (u.defense - 12) * 0.45;
        return sc(h) > sc(b) ? h : b;
      });
      const tx = pick.gridX, tz = pick.gridZ, ty = getZoneHeight(zone, tx, tz);
      this.triggerCastRecoilAnim(enemy, tx, tz);
      const col = free.dispel ? 0xa855f7 : free.groundHazard === 'oil' ? 0xf97316 : free.selfSmoke ? 0x94a3b8 : 0xef4444;
      this.vfx.spawnProjectile(ax, ay, az, tx, ty + 0.9, tz, col, free.markQuarry ? 'arrow' : 'orb', () => {
        this.vfx.spawnRing(tx, ty + 0.18, tz, col, 1.35); this.vfx.spawnSparks(tx, ty + 0.85, tz, col, 8);
      });
      if (free.dispel && statusSystem.remove(pick, 'guarded')) notes.push('GUARD STRIPPED');
      if (free.markQuarry) { pick.quarryMarkedTurns = modTurns; notes.push('MARKED +3 DMG'); }
      if (free.atkMod) { pick.tacticalAtkMod = (pick.tacticalAtkMod ?? 0) + free.atkMod; pick.tacticalModTurns = Math.max(pick.tacticalModTurns ?? 0, modTurns); notes.push(`${free.atkMod} ATK`); }
      if (free.defMod) { pick.tacticalDefMod = (pick.tacticalDefMod ?? 0) + free.defMod; pick.tacticalModTurns = Math.max(pick.tacticalModTurns ?? 0, modTurns); notes.push(`${free.defMod} DEF`); }
      if (free.moveMod) { pick.tacticalMoveMod = (pick.tacticalMoveMod ?? 0) + free.moveMod; pick.tacticalModTurns = Math.max(pick.tacticalModTurns ?? 0, modTurns); notes.push(`${free.moveMod} MOVE`); }
      if (free.groundHazard) { this.spawnHazardPatch(free.groundHazard, tx, tz, 0, 2, false, 2); notes.push(free.groundHazard.toUpperCase()); }
      if (free.selfSmoke) { this.spawnHazardPatch('smoke', ax, az, 0, 2, false, 1); notes.push('SMOKE VEIL'); }
      if (free.pull && pick.hp > 0 && this.pullUnitToward(pick, ax, az, free.pull)) notes.push('PULLED');
      if (free.damageMax > 0 && pick.hp > 0) {
        const chip = free.damageMin + Math.floor(Math.random() * (free.damageMax - free.damageMin + 1));
        notes.unshift(`-${this.damageHeroUnit(pick, chip, `${enemy.name}'s ${free.name}`, false, ax, az, true)}`);
      }
      this.syncUnitBandStats(pick);
      this.emitPopup(pick.gridX, getZoneHeight(zone, pick.gridX, pick.gridZ) + 1.65, pick.gridZ, notes.length ? `⚡ ${notes.slice(0, 2).join(' ')}` : `⚡ ${free.name}`, 'status');
      this.emitCallout(`⚡ ${free.icon} ${shortUnitName(enemy.name, false)} → ${free.name} on ${shortUnitName(pick.name, true)} (${notes.join(', ')})`, 'enemy');
      combat.log.unshift(`⚡ [FREE] ${enemy.name} uses ${free.name} on ${pick.name} (${notes.join(', ')}).`);
    }
    enemy.hasUsedFreeAction = true; enemy.cooldowns = enemy.cooldowns ?? {};
    if (free.cooldown > 0) enemy.cooldowns[free.id] = free.cooldown;
    audioSystem.playSfx(free.sfx ?? 'magic');
    return true;
  }
  private pickBestEnemyAction(enemy: CombatUnit, tx: number, tz: number, livingHeroes: CombatUnit[], livingEnemies: CombatUnit[]): { ab: AbilityDef; target?: CombatUnit; aimX: number; aimZ: number; score: number } | null {
    const combat = gameStore.state.combat!, zone = this.streamer.activeZone, cds = enemy.cooldowns ?? {};
    const abs = getEnemyAbilities(enemy.def).filter((a) => (cds[a.id] ?? 0) === 0);
    const ty = getZoneHeight(zone, tx, tz), hpRatio = enemy.hp / Math.max(1, enemy.maxHp);
    let best: { ab: AbilityDef; target?: CombatUnit; aimX: number; aimZ: number; score: number } | null = null;
    const consider = (cand: { ab: AbilityDef; target?: CombatUnit; aimX: number; aimZ: number; score: number }) => { if (!best || cand.score > best.score) best = cand; };
    for (const ab of abs) {
      if (ab.kind === 'heal' || ab.kind === 'buff') {
        if (ab.id === 'corvin_ward' && !enemy.harmonicWard && hpRatio < 0.88) { consider({ ab, target: enemy, aimX: tx, aimZ: tz, score: 26 + (1 - hpRatio) * 18 }); continue; }
        if (ab.riposte) {
          const adjHero = livingHeroes.some((h) => Math.hypot(h.gridX - tx, h.gridZ - tz) <= 2.4);
          if ((adjHero || hpRatio < 0.72) && !statusSystem.has(enemy, 'guarded') && !(enemy.riposteCharges ?? 0)) consider({ ab, target: enemy, aimX: tx, aimZ: tz, score: 20 + (1 - hpRatio) * 15 });
          continue;
        }
        const allies = livingEnemies.filter((a) => Math.hypot(a.gridX - tx, a.gridZ - tz) <= ab.range + 0.45 && (a.hp / a.maxHp < 0.74 || (ab.cleanse && a.statuses.some((s) => s.id !== 'guarded'))));
        for (const a of allies) consider({ ab, target: a, aimX: a.gridX, aimZ: a.gridZ, score: 20 + (1 - a.hp / a.maxHp) * 26 + (a.isBoss ? 10 : 0) + (ab.cleanse && a.statuses.some((s) => s.id !== 'guarded') ? 6 : 0) });
      } else if (ab.kind === 'trap') {
        const hazKind = ab.groundHazard ?? 'snare';
        for (const h of livingHeroes) {
          const d = Math.hypot(h.gridX - tx, h.gridZ - tz);
          const aimX = Math.round(h.gridX - Math.sign(h.gridX - tx) * (d > 2.4 ? 1 : 0)), aimZ = Math.round(h.gridZ - Math.sign(h.gridZ - tz) * (d > 2.4 ? 1 : 0));
          const px = isTileWalkable(zone, aimX, aimZ) && Math.hypot(aimX - tx, aimZ - tz) <= ab.range + 0.4 ? aimX : Math.round(h.gridX);
          const pz = px === aimX ? aimZ : Math.round(h.gridZ);
          if (Math.hypot(px - tx, pz - tz) > ab.range + 0.45 || combat.hazards.some((hz) => (hz.kind === 'snare' || hz.kind === 'caltrops') && Math.hypot(hz.x - px, hz.z - pz) <= 1.1)) continue;
          const direct = Math.hypot(h.gridX - px, h.gridZ - pz) <= 0.75;
          consider({ ab, target: h, aimX: px, aimZ: pz, score: 17 + (direct ? 6 : 2) + (hazKind === 'snare' && !statusSystem.has(h, 'rooted') ? 5 : 0) + (h.attackRange <= 2.2 ? 3 : 0) });
        }
      } else if (ab.kind === 'aoe') {
        const rad = ab.aoeRadius ?? 2.3;
        for (const h of livingHeroes) {
          if (Math.hypot(h.gridX - tx, h.gridZ - tz) > ab.range + 0.45) continue;
          if (ab.range > 2.6 && checkLineOfSight(zone, tx, tz, h.gridX, h.gridZ, combat.hazards) === 'blocked') continue;
          const hits = livingHeroes.filter((o) => Math.hypot(o.gridX - h.gridX, o.gridZ - h.gridZ) <= rad);
          const allyHeals = ab.healAmount ? livingEnemies.filter((a) => a.hp < a.maxHp * 0.9 && Math.hypot(a.gridX - h.gridX, a.gridZ - h.gridZ) <= rad).length : 0;
          const burnDet = ab.detonateBurn ? hits.filter((o) => statusSystem.has(o, 'burning')).length : 0;
          const sc = hits.length * ((ab.damageMin + ab.damageMax) * 0.5 + 3.5) + burnDet * 8 + allyHeals * 8 + (hits.length >= 2 ? 7 : 0);
          consider({ ab, target: h, aimX: h.gridX, aimZ: h.gridZ, score: sc });
        }
      } else {
        for (const h of livingHeroes) {
          const hy = getZoneHeight(zone, h.gridX, h.gridZ), hg = ty - hy > 0.65;
          const effRng = ab.range + (ab.kind === 'ranged' && hg ? 2 : 0), d = Math.hypot(h.gridX - tx, h.gridZ - tz);
          if (d > effRng + 0.55) continue;
          const los = ab.kind === 'ranged' ? checkLineOfSight(zone, tx, tz, h.gridX, h.gridZ, combat.hazards) : 'clear';
          if (los === 'blocked') continue;
          const avg = (ab.damageMin + ab.damageMax) * 0.5 + (hg ? (enemy.asset === 'enemy_brigand_archer' ? 3 : 2) : 0) + ((h.quarryMarkedTurns ?? 0) > 0 ? 3 : 0)
            + (ab.shatterChilled && statusSystem.has(h, 'chilled') ? 6 : 0) + (ab.bonusVsBleed && (statusSystem.has(h, 'bleeding') || statusSystem.has(h, 'staggered')) ? 7 : 0)
            + (ab.statusEffect === 'staggered' ? 5 : 0) + (ab.statusEffect === 'rooted' && !statusSystem.has(h, 'rooted') && h.attackRange <= 2.2 ? 5 : 0)
            + (ab.statusEffect === 'burning' && combat.hazards.some((hz) => hz.kind === 'oil' && Math.hypot(hz.x - h.gridX, hz.z - h.gridZ) <= 2.2) ? 8 : 0)
            + (ab.cooldown > 0 ? 2.5 : 0) + ((h.tauntTurns ?? 0) > 0 ? 12 : 0) + (h.hp <= ab.damageMax + 2 ? 15 : 0)
            + (1 - h.hp / Math.max(1, h.maxHp)) * 5 - (h.defense - 12) * 0.45 - (los === 'hindered' && !(h.quarryMarkedTurns ?? 0) ? 2 : 0)
            - (ab.kind === 'melee' && (h.riposteCharges ?? 0) > 0 && livingHeroes.length > 1 ? 8 : 0);
          consider({ ab, target: h, aimX: h.gridX, aimZ: h.gridZ, score: avg });
        }
      }
    }
    return best;
  }
  private executeEnemyAbility(enemy: CombatUnit, plan: { ab: AbilityDef; target?: CombatUnit; aimX: number; aimZ: number }, livingHeroes: CombatUnit[], livingEnemies: CombatUnit[]): void {
    const combat = gameStore.state.combat!, zone = this.streamer.activeZone, ab = plan.ab;
    const ax = enemy.gridX, az = enemy.gridZ, ay = getZoneHeight(zone, ax, az) + 1.05, tx = plan.aimX, tz = plan.aimZ, ty = getZoneHeight(zone, tx, tz);
    enemy.hasActed = true; enemy.cooldowns = enemy.cooldowns ?? {}; if (ab.cooldown > 0) enemy.cooldowns[ab.id] = ab.cooldown;
    if (ab.kind === 'heal' || ab.kind === 'buff') {
      const ally = plan.target ?? enemy, hy = getZoneHeight(zone, ally.gridX, ally.gridZ);
      this.triggerCastRiseAnim(enemy);
      if (ab.healAmount) ally.hp = Math.min(ally.maxHp, ally.hp + ab.healAmount);
      if (ab.cleanse) statusSystem.cleanseNegative(ally);
      if (ab.statusEffect) statusSystem.apply(ally, ab.statusEffect, ab.statusTurns ?? 2, ab.statusPotency ?? 1);
      if (ab.riposte) enemy.riposteCharges = 1;
      if (ab.id === 'corvin_ward') enemy.harmonicWard = true;
      this.vfx.spawnRing(ally.gridX, hy + 0.18, ally.gridZ, 0x34d399, 1.45); this.vfx.spawnSparks(ally.gridX, hy + 0.85, ally.gridZ, 0x6ee7b7, 8);
      this.emitPopup(ally.gridX, hy + 1.5, ally.gridZ, ab.healAmount ? `+${ab.healAmount} HP` : `${ab.icon} ${ab.name}`, 'heal');
      this.emitCallout(`${ab.icon} ${shortUnitName(enemy.name, false)} casts ${ab.name}!`, 'enemy');
      combat.log.unshift(`${ab.icon} ${enemy.name} uses ${ab.name} on ${ally.name}${ab.healAmount ? ` (+${ab.healAmount} HP)` : ''}${ab.riposte ? ' (Riposte ready!)' : ''}!`);
      audioSystem.playSfx(ab.sfx ?? 'heal'); return;
    }
    if (ab.kind === 'trap') {
      const hazKind = ab.groundHazard ?? 'snare', col = hazKind === 'caltrops' ? 0xe11d48 : 0x94a3b8;
      this.triggerCastRecoilAnim(enemy, tx, tz);
      this.vfx.spawnProjectile(ax, ay, az, tx, ty + 0.3, tz, col, 'orb', () => { this.vfx.spawnRing(tx, ty + 0.16, tz, col, 1.45); this.vfx.spawnSparks(tx, ty + 0.5, tz, col, 8); });
      this.spawnHazardPatch(hazKind, tx, tz, hazKind === 'caltrops' ? 1 : 0, 3, false, ab.damageMin);
      audioSystem.playSfx(ab.sfx ?? 'trap');
      this.emitCallout(`${ab.icon} ${shortUnitName(enemy.name, false)} deploys ${ab.name}!`, 'enemy');
      combat.log.unshift(`${ab.icon} ${enemy.name} deploys ${ab.name} at (${tx}, ${tz})!`);
      const under = livingHeroes.find((h) => h.hp > 0 && Math.hypot(h.gridX - tx, h.gridZ - tz) <= (hazKind === 'caltrops' ? 1.45 : 0.85));
      if (under) this.applyHazardStepEffects(under);
      return;
    }
    const isFireOrRadiant = ab.statusEffect === 'burning' || ab.sfx === 'fire' || enemy.asset.includes('coven');
    const isRanged = ab.kind === 'ranged' || ab.kind === 'aoe', isArrow = ab.sfx === 'bow';
    const col = isArrow ? 0xe2e8f0 : ab.sfx === 'frost' ? 0x38bdf8 : isFireOrRadiant ? 0xf97316 : 0xc084fc;
    if (ab.groundHazard) this.spawnHazardPatch(ab.groundHazard, tx, tz, ab.kind === 'aoe' ? 1 : 0, 2, false, 4);
    if (isFireOrRadiant) this.igniteOilNear(tx, tz, 2.4);
    if (ab.kind === 'aoe' && ab.healAmount) {
      for (const a of livingEnemies.filter((u) => Math.hypot(u.gridX - tx, u.gridZ - tz) <= (ab.aoeRadius ?? 2.5))) {
        a.hp = Math.min(a.maxHp, a.hp + ab.healAmount);
        this.emitPopup(a.gridX, getZoneHeight(zone, a.gridX, a.gridZ) + 1.5, a.gridZ, `+${ab.healAmount} HP`, 'heal');
      }
    }
    const victims = ab.kind === 'aoe' ? livingHeroes.filter((h) => Math.hypot(h.gridX - tx, h.gridZ - tz) <= (ab.aoeRadius ?? 2.4)) : (plan.target ? [plan.target] : []);
    let totalDealt = 0; const pendingPopups: Array<() => void> = [];
    for (const target of victims) {
      if (target.hp <= 0) continue;
      const hg = getZoneHeight(zone, ax, az) - getZoneHeight(zone, target.gridX, target.gridZ) > 0.65 ? (enemy.asset === 'enemy_brigand_archer' ? 3 : 2) : 0;
      const los = isRanged ? checkLineOfSight(zone, ax, az, target.gridX, target.gridZ, combat.hazards) : 'clear';
      let raw = ab.damageMin + Math.floor(Math.random() * (ab.damageMax - ab.damageMin + 1)) + hg;
      if (enemy.asset === 'enemy_dire_wolf' && livingEnemies.some((o) => o.uid !== enemy.uid && o.asset === 'enemy_dire_wolf' && Math.hypot(o.gridX - target.gridX, o.gridZ - target.gridZ) <= 2.4)) raw += 3;
      if (!combat.braziersLit) raw += 4;
      if ((target.quarryMarkedTurns ?? 0) > 0) raw += 3;
      else if (los === 'hindered') raw = Math.max(2, raw - 2);
      if (ab.shatterChilled && statusSystem.has(target, 'chilled')) { raw += 4; statusSystem.remove(target, 'chilled'); }
      if (ab.detonateBurn && statusSystem.has(target, 'burning')) raw += 5;
      const bleedCrit = Boolean(ab.bonusVsBleed && (statusSystem.has(target, 'bleeding') || statusSystem.has(target, 'staggered')));
      if (bleedCrit) raw = Math.round((raw + 4) * 1.25);
      if (enemy.tacticalAtkMod) raw = Math.max(2, raw + enemy.tacticalAtkMod);
      raw = Math.round(raw * statusSystem.getOutgoingDamageMultiplier(enemy));
      const effDef = Math.max(8, target.defense + statusSystem.getDefenseDelta(target) - (ab.ignoreDef ?? 0));
      const dmg = Math.max(3, raw - Math.max(0, Math.floor((effDef - 10) * 0.40)));
      const dealt = this.damageHeroUnit(target, dmg, `${enemy.name}'s ${ab.name}`, isFireOrRadiant, ax, az, true);
      totalDealt += dealt;
      const vx = target.gridX, vz = target.gridZ, vy = getZoneHeight(zone, vx, vz);
      pendingPopups.push(() => { this.triggerHitFlinch(target, ax, az); this.emitPopup(vx, vy + 1.5, vz, bleedCrit ? `CRIT -${dealt}!` : hg > 0 ? `HIGH -${dealt}` : `-${dealt}`, bleedCrit ? 'crit' : 'damage'); });
      const imm = this.getHeroImmunities(target);
      if (ab.statusEffect && target.hp > 0) statusSystem.apply(target, ab.statusEffect, ab.statusTurns ?? 2, ab.statusPotency ?? 3, imm);
      if (enemy.asset === 'enemy_giant_spider' && ab.id === 'spider_fang' && target.hp > 0) statusSystem.apply(target, 'rooted', 1, 1, imm);
      if (enemy.asset === 'enemy_plague_rat' && ab.id === 'rat_spittle' && target.hp > 0) statusSystem.apply(target, 'bleeding', 2, 2, imm);
      if (enemy.asset === 'enemy_coven_witch' && ab.id === 'witch_hex' && target.hp > 0) {
        statusSystem.apply(target, 'rooted', 1, 1, imm);
        for (const adj of livingHeroes) if (adj.uid !== target.uid && Math.hypot(adj.gridX - vx, adj.gridZ - vz) <= 2) statusSystem.apply(adj, 'hexed', 2, 1, this.getHeroImmunities(adj));
      }
      if (ab.pull && target.hp > 0) this.pullUnitToward(target, ax, az, ab.pull);
      if (ab.knockback && target.hp > 0) { this.pushUnitAwayFrom(target, ax, az, ab.knockback); this.applyHazardStepEffects(target); }
      if (ab.lifesteal && enemy.hp > 0) enemy.hp = Math.min(enemy.maxHp, enemy.hp + Math.max(2, Math.round(dealt * ab.lifesteal)));
      if (ab.drainCooldowns && !gameStore.hasBlessing('unshaken') && target.heroIndex !== undefined) {
        const hS = gameStore.state.party[target.heroIndex];
        if (hS) { for (const k of Object.keys(hS.cooldowns)) if (hS.cooldowns[k] > 0) hS.cooldowns[k] += ab.drainCooldowns; combat.log.unshift(`🔔 Dirge Toll drains ${target.name}'s active cooldowns (+${ab.drainCooldowns}t)!`); }
      }
      if (!isRanged && (target.riposteCharges ?? 0) > 0 && target.hp > 0 && enemy.hp > 0) {
        target.riposteCharges!--; const cDmg = 9 + Math.floor(Math.random() * 5); enemy.hp = Math.max(0, enemy.hp - cDmg);
        this.triggerHitFlinch(enemy, target.gridX, target.gridZ);
        this.emitPopup(enemy.gridX, getZoneHeight(zone, enemy.gridX, enemy.gridZ) + 1.6, enemy.gridZ, `⚔️ RIPOSTE -${cDmg}!`, 'crit');
        combat.log.unshift(`⚔️ ${target.name} counters ${enemy.name} with Iron Riposte for ${cDmg} dmg!`);
        if (enemy.hp <= 0) this.markEnemySlain(enemy);
      }
    }
    const onHitVis = () => {
      pendingPopups.forEach((fn) => fn());
      if (!isRanged) this.vfx.spawnSlashArc(tx, ty + 0.9, tz, ax, az, 0xef4444); else this.vfx.spawnRing(tx, ty + 0.18, tz, col, ab.kind === 'aoe' ? (ab.aoeRadius ?? 2.3) : 1.15);
      this.vfx.spawnSparks(tx, ty + 0.85, tz, isRanged ? col : 0xfca5a5, ab.kind === 'aoe' ? 14 : 8);
      this.sceneMgr.triggerCameraShake(ab.kind === 'aoe' ? 0.14 : 0.10, 0.16);
      audioSystem.playSfx(ab.sfx ?? (isArrow ? 'bow' : isRanged ? 'magic' : 'sword'));
    };
    if (isRanged) { this.triggerCastRecoilAnim(enemy, tx, tz); this.vfx.spawnProjectile(ax, ay, az, tx, ty + 1, tz, col, isArrow ? 'arrow' : 'orb', onHitVis); }
    else this.triggerMeleeLungeAnim(enemy, tx, tz, onHitVis);
    this.emitCallout(`${ab.icon} ${shortUnitName(enemy.name, false)} → ${ab.name} (${victims.length === 1 ? shortUnitName(victims[0].name, true) : `${victims.length} heroes`}: -${totalDealt} DMG)`, 'enemy');
  }
  private executeSingleEnemyStep(enemy: CombatUnit): { acted: boolean; multi: boolean } {
    const combat = gameStore.state.combat;
    if (!combat || enemy.hp <= 0) return { acted: false, multi: false };
    const zone = this.streamer.activeZone;
    for (const tk of statusSystem.tickTurnStatuses(enemy)) this.emitPopup(enemy.gridX, getZoneHeight(zone, enemy.gridX, enemy.gridZ) + 1.5, enemy.gridZ, `🔥 -${tk.damage}`, 'status');
    if (enemy.hp <= 0) { this.markEnemySlain(enemy); return { acted: true, multi: false }; }
    if (statusSystem.has(enemy, 'staggered')) { this.emitCallout(`⚡ ${shortUnitName(enemy.name, false)} is Staggered!`, 'enemy'); combat.log.unshift(`⚡ ${enemy.name} is Staggered and loses its action!`); return { acted: false, multi: false }; }
    if (enemy.summonKind === 'sheep_wisp') {
      const sh = combat.units.find((u) => u.asset === 'enemy_wicker_fiend' && u.hp > 0);
      if (sh) {
        if (Math.hypot(sh.gridX - enemy.gridX, sh.gridZ - enemy.gridZ) <= 2.2) {
          sh.hp = Math.min(sh.maxHp, sh.hp + 20); enemy.hp = 0; this.markEnemySlain(enemy);
          this.emitCallout(`🐑 Sheep-Wisp heals Hollow Shepherd (+20 HP)!`, 'enemy');
          combat.log.unshift(`🐑 Spectral Sheep-Wisp merges into the Hollow Shepherd (+20 HP)!`); return { acted: true, multi: false };
        }
        this.stepEnemyToward(enemy, sh.gridX, sh.gridZ, 3, true); return { acted: false, multi: false };
      }
    }
    const livingHeroes = combat.units.filter((u) => u.isHero && u.hp > 0), livingEnemies = combat.units.filter((u) => !u.isHero && u.hp > 0);
    if (livingHeroes.length === 0) return { acted: false, multi: false };
    const scoreTarget = (h: CombatUnit) => Math.hypot(h.gridX - enemy.gridX, h.gridZ - enemy.gridZ) + (h.defense - 12) * 0.35 + (h.hp / Math.max(1, h.maxHp)) * 2.4;
    let target = livingHeroes.find((h) => (h.tauntTurns ?? 0) > 0) ?? livingHeroes.reduce((b, h) => (scoreTarget(h) < scoreTarget(b) ? h : b));
    const bestD = Math.hypot(target.gridX - enemy.gridX, target.gridZ - enemy.gridZ), hpRatio = enemy.hp / enemy.maxHp;
    let usedFree = false;
    if (enemy.asset === 'enemy_coven_warlock') {
      if (hpRatio <= 0.66 && !enemy.phase2Triggered) {
        enemy.phase2Triggered = true;
        this.spawnCombatSummon('acolyte', enemy.gridX - 2, enemy.gridZ + 1, 'Beacon Torch-Acolyte');
        this.spawnCombatSummon('acolyte', enemy.gridX + 2, enemy.gridZ + 1, 'Beacon Torch-Acolyte');
        audioSystem.playSfx('telegraph'); this.emitCallout(`🔥 Master Corvin summons 2 Torch-Acolytes!`, 'enemy');
        combat.log.unshift(`🔥 BAND II: Master Corvin ignites the Seventh Beacon — 2 Torch-Acolytes summoned!`);
      }
      if (combat.round % 2 === 1 && bestD <= 10.5) {
        usedFree = this.executeEnemyFreeAbility(enemy, livingHeroes, livingEnemies);
        const tiles = this.buildLineTiles(enemy.gridX, enemy.gridZ, target.gridX, target.gridZ, 8);
        if (hpRatio <= 0.33) for (let k = -2; k <= 2; k++) tiles.push({ x: target.gridX + k, z: target.gridZ }, { x: target.gridX, z: target.gridZ + k });
        combat.telegraphs.push({ casterUid: enemy.uid, casterName: enemy.name, abilityName: hpRatio <= 0.33 ? 'Overcharged Resonance Cross-Beam' : 'Acoustic Resonance Beam', tiles, damageMin: enemy.damageMin + 5, damageMax: enemy.damageMax + 7, statusEffect: 'burning' });
        this.triggerCastRiseAnim(enemy); audioSystem.playSfx('telegraph');
        this.emitCallout(`⚠️ ${shortUnitName(enemy.name, false)} charges Resonance Beam!`, 'enemy');
        combat.log.unshift(`⚠️ ${enemy.name} charges Acoustic Resonance Beam! Step off crimson tiles or Stagger!`); return { acted: true, multi: usedFree };
      }
    }
    if (enemy.asset === 'enemy_wicker_fiend') {
      if (hpRatio <= 0.66 && !enemy.phase2Triggered) {
        enemy.phase2Triggered = true;
        this.spawnCombatSummon('sheep_wisp', enemy.gridX - 4, enemy.gridZ + 3, 'Spectral Sheep-Wisp');
        this.spawnCombatSummon('sheep_wisp', enemy.gridX + 4, enemy.gridZ + 3, 'Spectral Sheep-Wisp');
        this.spawnCombatSummon('sheep_wisp', enemy.gridX, enemy.gridZ - 4, 'Spectral Sheep-Wisp');
        audioSystem.playSfx('telegraph'); this.emitCallout(`🐑 Hollow Shepherd summons 3 Spectral Sheep-Wisps!`, 'enemy');
        combat.log.unshift(`🐑 BAND II — Call of the Thirty-Nine! Intercept the 3 Sheep-Wisps before they heal him!`);
      }
      if (hpRatio <= 0.33 && combat.round % 2 === 1) {
        usedFree = this.executeEnemyFreeAbility(enemy, livingHeroes, livingEnemies);
        const tiles: Array<{ x: number; z: number }> = [];
        for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (Math.hypot(dx, dz) <= 4.3 && isTileWalkable(zone, enemy.gridX + dx, enemy.gridZ + dz)) tiles.push({ x: enemy.gridX + dx, z: enemy.gridZ + dz });
        combat.telegraphs.push({ casterUid: enemy.uid, casterName: enemy.name, abilityName: 'Requiem of Ash (Hide Behind Pillars!)', tiles, damageMin: 24, damageMax: 34, statusEffect: 'hexed', requiresLoS: true, originX: enemy.gridX, originZ: enemy.gridZ });
        this.triggerCastRiseAnim(enemy); audioSystem.playSfx('telegraph');
        this.emitCallout(`⚠️ Hollow Shepherd channels REQUIEM OF ASH!`, 'enemy');
        combat.log.unshift(`⚠️ BAND III: Hollow Shepherd channels REQUIEM OF ASH! Shelter behind Crypt Pillars!`); return { acted: true, multi: usedFree };
      }
      if (combat.round === 1) {
        combat.braziersLit = false; this.triggerCastRiseAnim(enemy); this.pullUnitToward(target, enemy.gridX, enemy.gridZ, 3);
        this.emitCallout(`🌑 Hollow Shepherd snuffs the Crypt Braziers!`, 'enemy');
        combat.log.unshift(`🌑 Hearth-Snuff Darkness! Crypt braziers extinguished & ${target.name} yanked by Crook!`); return { acted: true, multi: false };
      }
    }
    if (enemy.asset === 'enemy_mountain_bear') {
      if (hpRatio <= 0.55 && !enemy.enragedTriggered) {
        enemy.enragedTriggered = true; enemy.moveRange += 2; enemy.damageMin += 5; enemy.damageMax += 5;
        combat.log.unshift(`🐻 ENRAGED ROAR! ${enemy.name} surges (+2 Move, +5 Dmg)!`);
      }
      if (combat.round % 2 === 1 && bestD <= 7.5) {
        usedFree = this.executeEnemyFreeAbility(enemy, livingHeroes, livingEnemies);
        combat.telegraphs.push({ casterUid: enemy.uid, casterName: enemy.name, abilityName: 'Crag-Shaker Slam', tiles: this.buildSquareTiles(target.gridX, target.gridZ, 1), damageMin: enemy.damageMin + 5, damageMax: enemy.damageMax + 7, statusEffect: 'bleeding', knockback: 1 });
        this.triggerCastRiseAnim(enemy); audioSystem.playSfx('telegraph');
        this.emitCallout(`⚠️ ${shortUnitName(enemy.name, false)} prepares Crag-Shaker Slam!`, 'enemy');
        combat.log.unshift(`⚠️ ${enemy.name} rears up for Crag-Shaker Slam! Clear the crimson tiles!`); return { acted: true, multi: usedFree };
      }
    }
    if (enemy.asset === 'enemy_wild_boar' && combat.round % 2 === 1 && bestD <= 5.5) {
      usedFree = this.executeEnemyFreeAbility(enemy, livingHeroes, livingEnemies);
      combat.telegraphs.push({ casterUid: enemy.uid, casterName: enemy.name, abilityName: 'Tusker Gore-Charge', tiles: this.buildLineTiles(enemy.gridX, enemy.gridZ, target.gridX, target.gridZ, 4), damageMin: enemy.damageMin + 4, damageMax: enemy.damageMax + 6, statusEffect: 'staggered', knockback: 1 });
      this.triggerCastRiseAnim(enemy); audioSystem.playSfx('telegraph');
      this.emitCallout(`🐗 ${shortUnitName(enemy.name, false)} telegraphs Gore-Charge!`, 'enemy');
      combat.log.unshift(`🐗 ${enemy.name} paws the earth — Tusker Gore-Charge telegraphed!`); return { acted: true, multi: usedFree };
    }
    if (enemy.asset === 'enemy_stone_gargoyle') {
      if (enemy.petrifiedShell) { enemy.hp = Math.min(enemy.maxHp, enemy.hp + 14); enemy.petrifiedShell = false; this.emitCallout(`🗿 ${shortUnitName(enemy.name, false)} mends +14 HP!`, 'enemy'); combat.log.unshift(`🗿 ${enemy.name} mends +14 HP inside its Petrified Shell!`); }
      else if (combat.round % 2 === 0 && hpRatio < 0.85) { enemy.petrifiedShell = true; this.triggerCastRiseAnim(enemy); this.emitCallout(`🗿 ${shortUnitName(enemy.name, false)} hardens into Stone Shell!`, 'enemy'); combat.log.unshift(`🗿 ${enemy.name} hardens into Petrified Shell (70% resist — Stagger to break!)`); return { acted: true, multi: false }; }
    }
    const ignoreTerrain = enemy.asset === 'enemy_river_wraith' || enemy.asset === 'enemy_crypt_ghoul' || enemy.asset === 'enemy_stone_gargoyle';
    const isRanged = enemy.attackRange >= 3.8, startKey = `${Math.round(enemy.gridX)},${Math.round(enemy.gridZ)}`;
    const preFree = enemy.def?.freeAbility;
    if (preFree && (preFree.moveMod ?? 0) > 0 && preFree.tacticalTarget === 'ally') usedFree = this.executeEnemyFreeAbility(enemy, livingHeroes, livingEnemies) || usedFree;
    const reachable = this.computeEnemyReachableTiles(enemy, ignoreTerrain);
    const posScore = (x: number, z: number, hazRisk: number) => {
      const nearestD = Math.min(...livingHeroes.map((h) => Math.hypot(h.gridX - x, h.gridZ - z))), y = getZoneHeight(zone, x, z);
      const spacing = isRanged ? (nearestD < 2.6 ? -6 : nearestD <= enemy.attackRange ? 3.5 : -nearestD * 0.4) : -Math.hypot(target.gridX - x, target.gridZ - z) * 0.7;
      return spacing + (y - getZoneHeight(zone, target.gridX, target.gridZ)) * 1.4 - hazRisk * 1.25;
    };
    let bestTile = reachable.get(startKey)!, bestAction = this.pickBestEnemyAction(enemy, bestTile.x, bestTile.z, livingHeroes, livingEnemies);
    let bestTotal = (bestAction?.score ?? -12) + posScore(bestTile.x, bestTile.z, bestTile.hazRisk);
    const stayAction = bestAction, stayTotal = bestTotal;
    for (const tile of reachable.values()) {
      const act = this.pickBestEnemyAction(enemy, tile.x, tile.z, livingHeroes, livingEnemies);
      const tot = (act?.score ?? -12) + posScore(tile.x, tile.z, tile.hazRisk);
      if (tot > bestTotal + 0.15) { bestTotal = tot; bestTile = tile; bestAction = act; }
    }
    const wantPostKite = isRanged && Boolean(stayAction) && bestTotal <= stayTotal + 2.5 && Math.min(...livingHeroes.map((h) => Math.hypot(h.gridX - enemy.gridX, h.gridZ - enemy.gridZ))) <= 3.2;
    if (!wantPostKite && (bestTile.x !== Math.round(enemy.gridX) || bestTile.z !== Math.round(enemy.gridZ))) {
      const ox = enemy.gridX, oz = enemy.gridZ; enemy.gridX = bestTile.x; enemy.gridZ = bestTile.z; enemy.hasMoved = true;
      this.syncUnitPositionWithSlide(enemy, ox, oz); this.applyHazardStepEffects(enemy);
      if (enemy.hp <= 0) return { acted: true, multi: usedFree };
    }
    const aliveHNow = combat.units.filter((u) => u.isHero && u.hp > 0), aliveENow = combat.units.filter((u) => !u.isHero && u.hp > 0);
    if (!usedFree && aliveHNow.length > 0) usedFree = this.executeEnemyFreeAbility(enemy, aliveHNow, aliveENow);
    const finalPlan = this.pickBestEnemyAction(enemy, enemy.gridX, enemy.gridZ, combat.units.filter((u) => u.isHero && u.hp > 0), combat.units.filter((u) => !u.isHero && u.hp > 0));
    if (finalPlan && enemy.hp > 0) {
      this.executeEnemyAbility(enemy, finalPlan, combat.units.filter((u) => u.isHero && u.hp > 0), combat.units.filter((u) => !u.isHero && u.hp > 0));
    } else if (!enemy.hasMoved && !statusSystem.has(enemy, 'rooted') && aliveHNow.length > 0) {
      const effMove = Math.max(1, enemy.moveRange + statusSystem.getMovePenalty(enemy) + (enemy.tacticalMoveMod ?? 0));
      this.stepEnemyToward(enemy, target.gridX, target.gridZ, effMove, ignoreTerrain); enemy.hasMoved = true;
      this.emitCallout(`🐾 ${shortUnitName(enemy.name, false)} repositions…`, 'enemy');
    }
    if (isRanged && !enemy.hasMoved && enemy.hp > 0 && !statusSystem.has(enemy, 'rooted')) {
      const curH = combat.units.filter((u) => u.isHero && u.hp > 0);
      if (curH.length > 0 && Math.min(...curH.map((h) => Math.hypot(h.gridX - enemy.gridX, h.gridZ - enemy.gridZ))) <= 3.2) {
        const kiteTiles = this.computeEnemyReachableTiles(enemy, ignoreTerrain);
        let bestK = { x: Math.round(enemy.gridX), z: Math.round(enemy.gridZ), sc: -999 };
        for (const kt of kiteTiles.values()) {
          const minD = Math.min(...curH.map((h) => Math.hypot(h.gridX - kt.x, h.gridZ - kt.z)));
          const sc = Math.min(minD, enemy.attackRange) * 2.1 + getZoneHeight(zone, kt.x, kt.z) * 0.9 - kt.hazRisk * 1.5;
          if (sc > bestK.sc) bestK = { x: kt.x, z: kt.z, sc };
        }
        if (bestK.x !== Math.round(enemy.gridX) || bestK.z !== Math.round(enemy.gridZ)) {
          const ox = enemy.gridX, oz = enemy.gridZ; enemy.gridX = bestK.x; enemy.gridZ = bestK.z; enemy.hasMoved = true;
          this.syncUnitPositionWithSlide(enemy, ox, oz); this.applyHazardStepEffects(enemy);
        }
      }
    }
    return { acted: Boolean(finalPlan || usedFree || enemy.hasMoved), multi: Boolean(usedFree && finalPlan) };
  }
  private finishEnemyTurnRound(): void {
    const combat = gameStore.state.combat; if (!combat) return;
    const zone = this.streamer.activeZone; this.checkCombatVictory(); if (!gameStore.state.combat) return;
    for (const h of combat.units.filter((u) => u.isHero && u.hp > 0)) {
      const hState = gameStore.state.party[h.heroIndex!];
      for (const tk of statusSystem.tickTurnStatuses(h)) { if (hState) hState.hp = h.hp; this.emitPopup(h.gridX, getZoneHeight(zone, h.gridX, h.gridZ) + 1.5, h.gridZ, `🔥 -${tk.damage}`, 'status'); }
      this.applyHazardStepEffects(h);
      if (h.tauntTurns && h.tauntTurns > 0) h.tauntTurns--; if (h.wineBuffTurns && h.wineBuffTurns > 0) h.wineBuffTurns--;
      if (h.hp > 0 && hState) {
        const regen = (gameStore.hasBlessing('warm_hearth_aura') ? 3 : 0) + (gameStore.heroHasPassive(hState, 'warm_ash_regen') && h.hp / h.maxHp <= 0.66 ? 2 : 0);
        if (regen > 0) { h.hp = Math.min(h.maxHp, h.hp + regen); hState.hp = h.hp; this.emitPopup(h.gridX, getZoneHeight(zone, h.gridX, h.gridZ) + 1.5, h.gridZ, `+${regen} HP`, 'heal'); }
      }
    }
    combat.hazards.forEach((hz) => hz.turns--); combat.hazards = combat.hazards.filter((hz) => hz.turns > 0);
    combat.units.forEach((u) => {
      if (u.quarryMarkedTurns && u.quarryMarkedTurns > 0) u.quarryMarkedTurns--;
      if (u.tacticalModTurns && u.tacticalModTurns > 0 && --u.tacticalModTurns <= 0) u.tacticalAtkMod = u.tacticalDefMod = u.tacticalMoveMod = 0;
    });
    if (!combat.units.some((u) => u.isHero && u.hp > 0)) {
      this.abortCombatScene(); gameStore.state.combat = null; gameStore.restAtCamp();
      const mont = getRegionConfig('montaillou'); gameStore.setZone('overworld', mont.spawnX, mont.spawnZ, 'montaillou');
      gameStore.setMode('exploration'); gameStore.notifyToast('Party fell back to Montaillou Village to recover.', 'combat'); return;
    }
    combat.round += 1; combat.turn = 'party'; combat.comboPendingTarget = combat.comboPendingHindered = combat.autoEndingTurn = false; this.autoAdvanceTimer = this.autoEndTimer = 0;
    combat.units.forEach((u) => { u.hasMoved = u.hasActed = u.hasUsedFreeAction = false; if (u.isHero) this.syncUnitBandStats(u); else if (u.cooldowns) for (const k of Object.keys(u.cooldowns)) if (u.cooldowns[k] > 0) u.cooldowns[k]--; });
    gameStore.state.party.forEach((h) => { for (const k of Object.keys(h.cooldowns)) if (h.cooldowns[k] > 0) h.cooldowns[k]--; });
    const firstAlive = combat.units.find((u) => u.isHero && u.hp > 0);
    if (firstAlive?.heroIndex !== undefined) {
      combat.activeHeroIndex = firstAlive.heroIndex; gameStore.selectHero(firstAlive.heroIndex);
      const abs = getActiveHeroAbilities(gameStore.state.party[firstAlive.heroIndex]); if (!abs.some((a) => a.id === combat.selectedAbilityId)) combat.selectedAbilityId = abs[0].id;
    }
    this.refreshEnemyIntents(); combat.log = combat.log.slice(0, 18); this.rebuildOverlays(); this.autoFocusHero();
    this.emitCallout(`⚔️ Round ${combat.round} — Your Turn!`, 'turn'); gameStore.emitChange();
  }
  private getHeroImmunities(unit: CombatUnit): StatusEffectId[] {
    const imm: StatusEffectId[] = [], h = unit.heroIndex !== undefined ? gameStore.state.party[unit.heroIndex] : undefined;
    if ((h && gameStore.heroHasPassive(h, 'chill_immune')) || gameStore.hasBlessing('clear_waters')) imm.push('chilled');
    if (gameStore.hasBlessing('unshaken')) imm.push('hexed'); return imm;
  }
  private damageHeroUnit(target: CombatUnit, rawDmg: number, sourceName: string, isFireOrRadiant = false, fromX?: number, fromZ?: number, deferPopup = false): number {
    const combat = gameStore.state.combat; if (!combat) return 0;
    let dmg = rawDmg;
    if (combat.units.some((a) => a.isHero && a.uid !== target.uid && a.hp > 0 && a.heroIndex !== undefined && gameStore.state.party[a.heroIndex]?.classId === 'knight' && Math.hypot(a.gridX - target.gridX, a.gridZ - target.gridZ) <= 1.9)) dmg = Math.max(1, Math.round(dmg * 0.75));
    if (target.linkedWithUid) {
      const partner = combat.units.find((u) => u.uid === target.linkedWithUid && u.hp > 0);
      if (partner) { const shared = Math.max(1, Math.round(dmg * 0.3)); dmg = Math.max(1, Math.round(dmg * 0.7)); partner.hp = Math.max(1, partner.hp - shared); if (gameStore.state.party[partner.heroIndex!]) gameStore.state.party[partner.heroIndex!].hp = partner.hp; }
    }
    const { finalDamage, guardedProc } = statusSystem.filterIncomingDamage(target, dmg, isFireOrRadiant);
    const hState = gameStore.state.party[target.heroIndex!], prevBand = getHeroBand(target.hp, target.maxHp, hState?.classId).band;
    target.hp = Math.max(0, target.hp - finalDamage); if (hState) hState.hp = target.hp;
    if (!deferPopup) this.triggerHitFlinch(target, fromX ?? target.gridX, fromZ ?? target.gridZ - 1);
    if (hState && !target.rosaryUsed && target.hp > 0 && target.hp / target.maxHp <= 0.25 && gameStore.heroHasPassive(hState, 'martyr_rosary')) {
      target.rosaryUsed = true; target.hp = Math.min(target.maxHp, target.hp + 12); hState.hp = target.hp; statusSystem.apply(target, 'guarded', 2, 1);
      combat.log.unshift(`📿 Abbey Martyr's Rosary saves ${target.name} (+12 HP & 🛡️ Guarded)!`);
    }
    const newBand = getHeroBand(target.hp, target.maxHp, hState?.classId); this.syncUnitBandStats(target);
    const ty = getZoneHeight(this.streamer.activeZone, target.gridX, target.gridZ);
    if (!deferPopup) this.emitPopup(target.gridX, ty + 1.45, target.gridZ, guardedProc ? `🛡️ -${finalDamage}` : `-${finalDamage}`, 'damage');
    combat.log.unshift(`🩸 ${sourceName} hits ${target.name} for ${finalDamage} dmg${guardedProc ? ' (Guarded!)' : ''}!`);
    if (target.hp > 0 && newBand.band !== prevBand) { combat.log.unshift(`⚡ ${target.name} shifts to ${newBand.label.toUpperCase()} Band!`); this.emitPopup(target.gridX, ty + 1.95, target.gridZ, newBand.label.toUpperCase(), 'status'); }
    return finalDamage;
  }
  private syncUnitBandStats(unit: CombatUnit): void {
    if (!unit.isHero || unit.heroIndex === undefined) return;
    const h = gameStore.state.party[unit.heroIndex]; if (!h) return;
    const band = getHeroBand(unit.hp, unit.maxHp, h.classId), slowPen = statusSystem.getMovePenalty(unit, gameStore.hasBlessing('clear_waters') || gameStore.heroHasPassive(h, 'chill_immune'));
    const bannerDef = gameStore.state.combat?.hazards.some((hz) => hz.kind === 'banner' && hz.ownerIsHero && Math.hypot(hz.x - unit.gridX, hz.z - unit.gridZ) <= 3.2) ? 2 : 0;
    unit.moveRange = Math.max(2, h.moveRange + band.moveDelta + slowPen + ((unit.wineBuffTurns ?? 0) > 0 ? 1 : 0) + (unit.tacticalMoveMod ?? 0));
    unit.defense = Math.max(8, h.defense + band.defDelta + bannerDef + (unit.tacticalDefMod ?? 0));
    const combat = gameStore.state.combat;
    if (combat && combat.activeHeroIndex === unit.heroIndex) { const curAbs = getActiveHeroAbilities(h); if (!curAbs.some((a) => a.id === combat.selectedAbilityId) && getHeroFreeAbility(h).id !== combat.selectedAbilityId) combat.selectedAbilityId = curAbs[0].id; }
  }
  private checkCombatVictory(): void {
    const combat = gameStore.state.combat; if (!combat || combat.units.some((u) => !u.isHero && u.hp > 0 && !u.isSummon)) return;
    let xp = 0, gold = 0, defeatedHollowShepherd = false; const lootItemIds: string[] = [], defeatedAssets: string[] = [], defeatedNames: string[] = [], regionId = combat.regionId;
    for (const u of combat.units) {
      if (u.isHero || u.isSummon) continue;
      defeatedAssets.push(u.asset); defeatedNames.push(u.name); if (u.asset === 'enemy_wicker_fiend') defeatedHollowShepherd = true;
      if (u.def) {
        xp += u.def.xpReward; gold += u.def.goldReward; if (u.def.lootItemId) { gameStore.addItem(u.def.lootItemId, 1); lootItemIds.push(u.def.lootItemId); }
        else if (u.def.lootPool?.length && Math.random() < (u.def.lootChance ?? 0.35)) {
          const dropId = u.def.lootPool[Math.floor(Math.random() * u.def.lootPool.length)];
          gameStore.addItem(dropId, 1); lootItemIds.push(dropId);
        }
        if (u.asset === 'enemy_skeletal_miner') { gameStore.addItem('mat_roman_silver_ore', 1); lootItemIds.push('mat_roman_silver_ore'); }
        else if (u.asset === 'enemy_coven_warlock' || u.asset === 'enemy_wicker_fiend') { gameStore.addItem('mat_black_hearth_ember', 1); lootItemIds.push('mat_black_hearth_ember'); }
      }
    }
    for (const u of combat.units) if (u.isHero && u.heroIndex !== undefined && gameStore.state.party[u.heroIndex]) { const h = gameStore.state.party[u.heroIndex]; h.hp = Math.max(1, Math.min(h.maxHp, u.hp)); }
    this.abortCombatScene(); gameStore.state.combat = null;
    if (this.activePoiAmbush) {
      const amb = this.activePoiAmbush; this.activePoiAmbush = null;
      if (amb.kind === 'alpha_bear') {
        const drops = ['arm_bearhide_hauberk', 'arm_bearhide_hood', 'arm_bearhide_gloves'];
        const pick = drops.find((d) => gameStore.getItemQty(d) === 0) ?? 'arm_bearhide_hauberk';
        gameStore.addItem(pick, 1); lootItemIds.push(pick); xp += 45; gold += 35;
        gameStore.notifyToast('🐻 Alpha Crag-Bear slain! Claimed modular Bearhide armor.', 'quest');
      } else {
        if (!gameStore.state.clearedCordonKeys.includes(amb.poiKey)) gameStore.state.clearedCordonKeys.push(amb.poiKey);
        gameStore.adjustSuspicion(25, 'Overran Inquisition Road-Cordon');
        gameStore.addItem('mat_pyrenean_fleece', 3); gameStore.addItem('arm_yellow_cross_mantle', 1);
        lootItemIds.push('arm_yellow_cross_mantle'); xp += 55; gold += 60;
        gameStore.notifyToast('⚖️ Cordon permanently opened! Confiscation Chest looted (+25% Suspicion).', 'quest');
      }
    }
    const levelUps = gameStore.grantXpAndGold(xp, gold); audioSystem.playSfx(levelUps.length > 0 ? 'levelup' : 'victory'); gameStore.setMode('exploration');
    eventBus.emit('combat:end', { victory: true, xpGained: xp, goldGained: gold, defeatedAssets, regionId });
    if (defeatedHollowShepherd) gameStore.triggerVictory();
    else gameStore.showCombatVictorySummary({ xpGained: xp, goldGained: Math.round(gold * (gameStore.hasBlessing('prospectors_eye') ? 1.35 : 1)), lootItemIds, levelUps, defeatedNames });
  }
  private getAbility(hero: { classId: keyof typeof HERO_CLASSES; hp: number; maxHp: number }, abilityId: string): AbilityDef | undefined {
    const freeAb = getHeroFreeAbility(hero);
    if (freeAb.id === abilityId) return freeAb;
    const list = getActiveHeroAbilities(hero);
    return list.find((a) => a.id === abilityId) ?? list[0];
  }
  private spawnHazardPatch(kind: GroundHazardKind, cx: number, cz: number, radius: number, turns: number, ownerIsHero: boolean, potency: number): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
      const x = cx + dx, z = cz + dz;
      if (radius > 0 && !isTileWalkable(this.streamer.activeZone, x, z)) continue;
      combat.hazards = combat.hazards.filter((h) => !(h.x === x && h.z === z && h.kind === kind));
      combat.hazards.push({ id: `${kind}_${x}_${z}_${Math.random().toString(36).slice(2, 6)}`, kind, x, z, turns, ownerIsHero, potency });
    }
  }
  private igniteOilNear(cx: number, cz: number, radius: number): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    let ignited = 0;
    for (const h of combat.hazards) if (h.kind === 'oil' && Math.hypot(h.x - cx, h.z - cz) <= radius) { h.kind = 'fire'; h.turns = 3; h.potency = 5; ignited++; }
    if (ignited > 0) { combat.log.unshift(`🔥 OIL IGNITED! ${ignited} tile(s) burst into roaring flames!`); audioSystem.playSfx('fire'); }
  }
  private applyHazardStepEffects(unit: CombatUnit): void {
    const combat = gameStore.state.combat;
    if (!combat || unit.hp <= 0) return;
    const uy = getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ);
    for (const h of combat.hazards.filter((hz) => Math.hypot(hz.x - unit.gridX, hz.z - unit.gridZ) <= 0.75)) {
      const imm = unit.isHero ? this.getHeroImmunities(unit) : [];
      if (h.kind === 'fire') {
        if (unit.isHero) this.damageHeroUnit(unit, 4, 'Blazing Fire', true); else unit.hp = Math.max(0, unit.hp - 4);
        statusSystem.apply(unit, 'burning', 2, 4, imm); this.emitPopup(unit.gridX, uy + 1.5, unit.gridZ, '🔥 -4 FIRE', 'damage');
      } else if (h.kind === 'ice') statusSystem.apply(unit, 'chilled', 2, 2, imm);
      else if (h.kind === 'snare' && h.ownerIsHero !== unit.isHero) {
        const sDmg = Math.max(6, h.potency || 10);
        if (unit.isHero) this.damageHeroUnit(unit, sDmg, 'Snare Trap', false); else unit.hp = Math.max(0, unit.hp - sDmg);
        statusSystem.apply(unit, 'rooted', 2, 1, imm); statusSystem.apply(unit, 'bleeding', 2, 3, imm);
        this.emitPopup(unit.gridX, uy + 1.6, unit.gridZ, `🪤 SNARED -${sDmg}!`, 'crit'); audioSystem.playSfx('trap');
        combat.hazards = combat.hazards.filter((x) => x.id !== h.id);
      } else if (h.kind === 'caltrops' && h.ownerIsHero !== unit.isHero) {
        const cDmg = Math.max(5, h.potency || 6);
        if (unit.isHero) this.damageHeroUnit(unit, cDmg, 'Caltrops', false); else unit.hp = Math.max(0, unit.hp - cDmg);
        statusSystem.apply(unit, 'bleeding', 2, 3, imm); this.emitPopup(unit.gridX, uy + 1.5, unit.gridZ, `✴️ CALTROPS -${cDmg}`, 'damage');
      } else if (h.kind === 'hearth_tile' && unit.isHero) {
        unit.hp = Math.min(unit.maxHp, unit.hp + 3);
        if (gameStore.state.party[unit.heroIndex!]) gameStore.state.party[unit.heroIndex!].hp = unit.hp;
        this.emitPopup(unit.gridX, uy + 1.5, unit.gridZ, '🔥 +3 HP', 'heal');
      }
      if (!unit.isHero && unit.hp <= 0) this.markEnemySlain(unit);
    }
  }
  private pushUnitAwayFrom(unit: CombatUnit, fromX: number, fromZ: number, tiles: number): boolean {
    const dx = Math.sign(unit.gridX - fromX) || 1, dz = Math.sign(unit.gridZ - fromZ), oldX = unit.gridX, oldZ = unit.gridZ;
    let moved = false;
    for (let s = 0; s < tiles; s++) {
      if (isTileWalkable(this.streamer.activeZone, unit.gridX + dx, unit.gridZ + dz)) { unit.gridX += dx; unit.gridZ += dz; moved = true; }
    }
    if (moved) this.syncUnitPositionWithSlide(unit, oldX, oldZ);
    return moved;
  }
  private pullUnitToward(unit: CombatUnit, toX: number, toZ: number, tiles: number): boolean {
    const oldX = unit.gridX, oldZ = unit.gridZ;
    let moved = false;
    for (let s = 0; s < tiles && Math.hypot(toX - unit.gridX, toZ - unit.gridZ) > 1.6; s++) {
      const nx = unit.gridX + Math.sign(toX - unit.gridX), nz = unit.gridZ + Math.sign(toZ - unit.gridZ);
      if (isTileWalkable(this.streamer.activeZone, nx, nz)) { unit.gridX = nx; unit.gridZ = nz; moved = true; }
    }
    if (moved) this.syncUnitPositionWithSlide(unit, oldX, oldZ);
    return moved;
  }
  private stepEnemyToward(enemy: CombatUnit, gx: number, gz: number, stepDist: number, ignoreTerrain: boolean): void {
    const zone = this.streamer.activeZone, occupied = new Set(gameStore.state.combat?.units.filter((u) => u.hp > 0 && u.uid !== enemy.uid).map((u) => `${Math.round(u.gridX)},${Math.round(u.gridZ)}`) ?? []);
    let dest: { x: number; z: number } | null = null;
    if (!ignoreTerrain) {
      const path = findPathAStar(zone, enemy.gridX, enemy.gridZ, gx, gz, 320, occupied);
      for (let i = Math.min(path.length, Math.max(1, Math.floor(stepDist))) - 1; i >= 0; i--) { if (!occupied.has(`${path[i].x},${path[i].z}`)) { dest = path[i]; break; } }
    } else {
      const ang = Math.atan2(gz - enemy.gridZ, gx - enemy.gridX), nx = Math.max(2, Math.min(zone.width - 3, Math.round(enemy.gridX + Math.cos(ang) * stepDist))), nz = Math.max(2, Math.min(zone.depth - 3, Math.round(enemy.gridZ + Math.sin(ang) * stepDist)));
      if (!occupied.has(`${nx},${nz}`)) dest = { x: nx, z: nz };
    }
    if (dest && (dest.x !== enemy.gridX || dest.z !== enemy.gridZ)) {
      const oldX = enemy.gridX, oldZ = enemy.gridZ; enemy.gridX = dest.x; enemy.gridZ = dest.z;
      this.syncUnitPositionWithSlide(enemy, oldX, oldZ); this.applyHazardStepEffects(enemy);
    }
  }
  private syncUnitPositionWithSlide(unit: CombatUnit, oldX: number, oldZ: number): void {
    if (unit.isHero && unit.heroIndex !== undefined && gameStore.state.party[unit.heroIndex]) {
      gameStore.state.party[unit.heroIndex].gridX = unit.gridX; gameStore.state.party[unit.heroIndex].gridZ = unit.gridZ;
    }
    this.triggerHopWalkAnim(unit, oldX, oldZ, unit.gridX, unit.gridZ);
  }
  private getUnitAnimKey(u: CombatUnit): string | undefined {
    return u.isHero && u.heroIndex !== undefined ? `hero_${u.heroIndex}` : (u.isSummon || this.summonMeshes.has(u.uid)) ? `sum_${u.uid}` : u.worldInstanceIndex !== undefined ? `ent_${u.worldInstanceIndex}` : undefined;
  }
  private getUnitObject3D(u: CombatUnit): THREE.Object3D | undefined {
    return u.isHero && u.heroIndex !== undefined ? this.streamer.getHeroGroup(u.heroIndex) : (u.isSummon || this.summonMeshes.has(u.uid)) ? this.summonMeshes.get(u.uid) : u.worldInstanceIndex !== undefined ? this.streamer.getPropEntry(u.worldInstanceIndex)?.group : undefined;
  }
  private cancelUnitAnims(obj: THREE.Object3D): void {
    for (let i = this.animList.length - 1; i >= 0; i--) {
      const a = this.animList[i];
      if (a.obj !== obj) continue;
      if (a.kind === 'hop_walk' && a.animKey) characterAnimator.setMoving(a.animKey, false);
      if (a.kind === 'melee_lunge' && !a.impactFired) { a.impactFired = true; a.onImpact?.(); }
      if (a.heroIndex !== undefined) this.streamer.setHeroAnimLock(a.heroIndex, false, a.endPos.x, a.endPos.z);
      this.animList.splice(i, 1);
    }
  }
  private triggerHopWalkAnim(unit: CombatUnit, oldX: number, oldZ: number, newX: number, newZ: number, onDone?: () => void): boolean {
    const obj = this.getUnitObject3D(unit);
    if (!obj) return false;
    const zone = this.streamer.activeZone;
    this.cancelUnitAnims(obj);
    const startPos = new THREE.Vector3(oldX, getZoneHeight(zone, oldX, oldZ), oldZ), endPos = new THREE.Vector3(newX, getZoneHeight(zone, newX, newZ), newZ);
    const pts = findPathAStar(zone, oldX, oldZ, newX, newZ, 120);
    const waypoints = [startPos, ...(pts.length ? pts.map((p) => new THREE.Vector3(p.x, getZoneHeight(zone, p.x, p.z), p.z)) : [endPos])];
    waypoints[waypoints.length - 1].copy(endPos);
    const dist = Math.max(Math.hypot(newX - oldX, newZ - oldZ), waypoints.length - 1), animKey = this.getUnitAnimKey(unit);
    const isAnimal = !unit.isHero && /^(animal_|npc_sheep|enemy_(dire_wolf|wild_boar|mountain_bear|plague_rat|giant_spider))/.test(unit.asset);
    if (animKey) characterAnimator.setMoving(animKey, true, isAnimal ? 0.55 : 1.35);
    if (unit.isHero && unit.heroIndex !== undefined) this.streamer.setHeroAnimLock(unit.heroIndex, true);
    const dur = isAnimal ? Math.max(0.42, Math.min(0.96, 0.28 + dist * 0.145)) : Math.max(0.28, Math.min(0.72, 0.20 + dist * 0.095));
    this.animList.push({ obj, animKey, heroIndex: unit.isHero ? unit.heroIndex : undefined, kind: 'hop_walk', startPos, endPos, waypoints, baseRotY: obj.rotation.y, targetYaw: dist > 0.05 ? Math.atan2(newX - oldX, newZ - oldZ) : obj.rotation.y, age: 0, duration: dur, onDone });
    return true;
  }
  private triggerMeleeLungeAnim(unit: CombatUnit, tx: number, tz: number, onImpact?: () => void): void {
    const obj = this.getUnitObject3D(unit);
    if (!obj) { onImpact?.(); return; }
    this.cancelUnitAnims(obj);
    const startPos = new THREE.Vector3(unit.gridX, getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ), unit.gridZ);
    const dx = tx - startPos.x, dz = tz - startPos.z, len = Math.hypot(dx, dz) || 1, step = Math.min(0.62, len * 0.42);
    const animKey = this.getUnitAnimKey(unit);
    if (animKey) characterAnimator.playOneShot(animKey, 'Attack', { timeScale: 1.15 });
    if (unit.isHero && unit.heroIndex !== undefined) this.streamer.setHeroAnimLock(unit.heroIndex, true);
    this.animList.push({ obj, animKey, heroIndex: unit.isHero ? unit.heroIndex : undefined, kind: 'melee_lunge', startPos, endPos: new THREE.Vector3(startPos.x + (dx / len) * step, startPos.y, startPos.z + (dz / len) * step), baseRotY: obj.rotation.y, targetYaw: Math.atan2(dx, dz), age: 0, duration: 0.62, onImpact });
  }
  private triggerOneShotAnim(unit: CombatUnit, clip: 'Throw' | 'Cast' | 'Attack', kind: 'cast_recoil' | 'cast_rise', duration: number, tx?: number, tz?: number): void {
    const obj = this.getUnitObject3D(unit);
    if (!obj) return;
    this.cancelUnitAnims(obj);
    const startPos = new THREE.Vector3(unit.gridX, getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ), unit.gridZ);
    const animKey = this.getUnitAnimKey(unit);
    if (animKey) characterAnimator.playOneShot(animKey, clip, { timeScale: 1.15 });
    if (unit.isHero && unit.heroIndex !== undefined) this.streamer.setHeroAnimLock(unit.heroIndex, true);
    this.animList.push({ obj, animKey, heroIndex: unit.isHero ? unit.heroIndex : undefined, kind, startPos, endPos: startPos.clone(), baseRotY: obj.rotation.y, targetYaw: tx !== undefined && tz !== undefined ? Math.atan2(tx - startPos.x, tz - startPos.z) : undefined, age: 0, duration });
  }
  private triggerThrowAnim(u: CombatUnit, tx: number, tz: number): void { this.triggerOneShotAnim(u, 'Throw', 'cast_recoil', 0.56, tx, tz); }
  private triggerCastRecoilAnim(u: CombatUnit, tx: number, tz: number): void {
    const isArcher = u.asset === 'fantasy_ranger' || u.asset === 'enemy_brigand_archer';
    this.triggerOneShotAnim(u, isArcher ? 'Attack' : 'Cast', 'cast_recoil', 0.58, tx, tz);
  }
  private triggerCastRiseAnim(u: CombatUnit): void { this.triggerOneShotAnim(u, 'Cast', 'cast_rise', 0.58); }
  private triggerHitFlinch(unit: CombatUnit, fromX: number, fromZ: number): void {
    const obj = this.getUnitObject3D(unit), uy = getZoneHeight(this.streamer.activeZone, unit.gridX, unit.gridZ);
    this.vfx.spawnRing(unit.gridX, uy + 0.16, unit.gridZ, 0xfef08a, 0.95);
    if (!obj || unit.hp <= 0) return;
    const startPos = new THREE.Vector3(unit.gridX, uy, unit.gridZ), dx = unit.gridX - fromX, dz = unit.gridZ - fromZ, len = Math.hypot(dx, dz) || 1;
    const animKey = this.getUnitAnimKey(unit);
    if (animKey) characterAnimator.playOneShot(animKey, 'Hit', { timeScale: 1.1 });
    if (unit.isHero && unit.heroIndex !== undefined) this.streamer.setHeroAnimLock(unit.heroIndex, true);
    this.animList.push({ obj, animKey, heroIndex: unit.isHero ? unit.heroIndex : undefined, kind: 'hit_flinch', startPos, endPos: new THREE.Vector3(startPos.x + (dx / len) * 0.22, uy, startPos.z + (dz / len) * 0.22), baseRotY: obj.rotation.y, age: 0, duration: 0.38 });
  }
  private triggerToppleAnim(obj: THREE.Object3D, onDone: () => void, animKey?: string): void {
    if (animKey && characterAnimator.hasRig(animKey)) characterAnimator.playOneShot(animKey, 'Death', { timeScale: 1.05, holdFinalFrame: true });
    this.animList.push({ obj, animKey, kind: 'topple', startPos: obj.position.clone(), endPos: obj.position.clone(), baseRotY: obj.rotation.y, age: 0, duration: 0.92, onDone });
  }
  private startPoiAmbush(amb: { kind: 'alpha_bear' | 'cordon_garrison'; poiKey: string; regionId: string; x: number; z: number }): void {
    const zone = this.streamer.activeZone, party = gameStore.state.party;
    if (!zone || party.length === 0) return;
    this.abortCombatScene(); this.activePoiAmbush = { kind: amb.kind, poiKey: amb.poiKey };
    const units: CombatUnit[] = [], occupied = new Set<string>();
    const hasSurefooted = gameStore.hasBlessing('surefooted'), hasEmberCrown = gameStore.partyHasPassive('ember_crown');
    party.forEach((hero, idx) => {
      const band = getHeroBand(hero.hp, hero.maxHp, hero.classId), moveTurn1 = (hasSurefooted ? 1 : 0) + (gameStore.heroHasPassive(hero, 'chill_immune') ? 1 : 0);
      hero.hp = Math.max(1, hero.hp); let gx = Math.round(hero.gridX), gz = Math.round(hero.gridZ);
      if (!isTileWalkable(zone, gx, gz) || occupied.has(`${gx},${gz}`)) { const pt = findNearestWalkable(zone, gx, gz, 3); gx = pt.x; gz = pt.z; }
      occupied.add(`${gx},${gz}`); hero.gridX = gx; hero.gridZ = gz;
      units.push({
        uid: `hero_${idx}`, isHero: true, heroIndex: idx, name: hero.name, asset: hero.modelAsset, hp: hero.hp, maxHp: hero.maxHp,
        moveRange: Math.max(2, hero.moveRange + band.moveDelta + moveTurn1), attackRange: hero.classId === 'ranger' ? 8 : hero.classId === 'mage' ? 7 : 1.8,
        damageMin: 6 + hero.attackBonus + band.atkDelta, damageMax: 12 + hero.attackBonus + band.atkDelta, defense: hero.defense + band.defDelta,
        gridX: gx, gridZ: gz, hasMoved: false, hasActed: false, hasUsedFreeAction: false, tacticalAtkMod: 0, tacticalDefMod: 0, tacticalMoveMod: 0, tacticalModTurns: 0,
        statuses: [], wineBuffTurns: hasEmberCrown ? 2 : 0, astrolabeUsed: false, rosaryUsed: false,
      });
    });
    const specs = amb.kind === 'alpha_bear'
      ? [{ asset: 'enemy_mountain_bear', name: 'Alpha Crag-Bear', hpMul: 1.45, scale: 1.22, ox: 2, oz: -2 }]
      : [{ asset: 'enemy_brigand', name: 'Cordon Sergeant', hpMul: 1.2, scale: 1.06, ox: 2, oz: -2 }, { asset: 'enemy_brigand_archer', name: 'Tribunal Crossbowman', hpMul: 1.0, scale: 1.0, ox: -2, oz: -3 }];
    specs.forEach((sp, si) => {
      const def = getEnemyDef(sp.asset, sp.name), pt = findNearestWalkable(zone, Math.round(amb.x + sp.ox), Math.round(amb.z + sp.oz), 5);
      const uid = `poi_amb_${si}_${Date.now()}`, grp = new THREE.Group(), hp = Math.round(def.maxHp * sp.hpMul);
      this.streamer.spawnCharacterActor(sp.asset).then((actor) => { actor.root.scale.multiplyScalar(sp.scale); grp.add(actor.root); characterAnimator.registerActor(`sum_${uid}`, actor, { worldAnchor: grp, inCombat: true }); });
      grp.position.set(pt.x, getZoneHeight(zone, pt.x, pt.z) + 0.02, pt.z); this.summonGroup.add(grp); this.summonMeshes.set(uid, grp);
      units.push({
        uid, isHero: false, name: sp.name, asset: sp.asset, def: { ...def, name: sp.name, maxHp: hp }, hp, maxHp: hp,
        moveRange: def.moveRange, attackRange: def.attackRange, damageMin: def.damageMin, damageMax: def.damageMax, defense: def.defense,
        gridX: pt.x, gridZ: pt.z, hasMoved: false, hasActed: false, hasUsedFreeAction: false, cooldowns: {}, tacticalAtkMod: 0, tacticalDefMod: 0, tacticalMoveMod: 0, tacticalModTurns: 0,
        statuses: [], isBoss: amb.kind === 'alpha_bear',
      });
    });
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    gameStore.state.combat = {
      active: true, round: 1, turn: 'party', activeHeroIndex: leadIdx, selectedAbilityId: getActiveHeroAbilities(party[leadIdx])[0].id,
      selectedThrowableId: null, selectedTargetUid: units.find((u) => !u.isHero)?.uid ?? null, comboPendingTarget: false, comboPendingHindered: false, autoEndingTurn: false,
      units, telegraphs: [], hazards: [], braziersLit: true,
      log: [`⚔️ ${amb.kind === 'alpha_bear' ? 'Alpha Crag-Bear Ambush' : 'Inquisition Road-Cordon Battle'} begun!`], regionId: amb.regionId,
    };
    this.refreshEnemyIntents(); gameStore.setMode('combat'); this.streamer.syncPartyPositions(performance.now() * 0.001); this.rebuildOverlays(); this.focusActiveHero(false); gameStore.emitChange();
  }
  private spawnCombatSummon(kind: 'acolyte' | 'sheep_wisp', x: number, z: number, name: string): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    const zone = this.streamer.activeZone;
    const sx = Math.max(2, Math.min(zone.width - 3, Math.round(x))), sz = Math.max(2, Math.min(zone.depth - 3, Math.round(z)));
    const uid = `summon_${kind}_${Date.now()}_${Math.floor(Math.random() * 999)}`, grp = new THREE.Group();
    const ring = new THREE.Mesh(CombatGeos.summonRing(), new THREE.MeshBasicMaterial({ color: kind === 'sheep_wisp' ? 0xc084fc : 0xef4444, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    ring.position.y = 0.03; grp.add(ring);
    if (kind === 'acolyte') {
      this.streamer.spawnCharacterActor('enemy_coven_acolyte').then((actor) => {
        actor.root.scale.multiplyScalar(0.95); grp.add(actor.root);
        characterAnimator.registerActor(`sum_${uid}`, actor, { worldAnchor: grp, inCombat: true });
      });
    } else grp.add(createSheepWispVisual());
    grp.position.set(sx, getZoneHeight(zone, sx, sz) + 0.02, sz);
    this.summonGroup.add(grp); this.summonMeshes.set(uid, grp);
    const sumDef = kind === 'acolyte' ? getEnemyDef('enemy_coven_acolyte', name) : undefined;
    combat.units.push({
      uid, isHero: false, isSummon: true, summonKind: kind, name, asset: kind === 'acolyte' ? 'enemy_coven_acolyte' : 'enemy_wicker_fiend', def: sumDef,
      hp: kind === 'sheep_wisp' ? 24 : 30, maxHp: kind === 'sheep_wisp' ? 24 : 30, moveRange: 4, attackRange: kind === 'sheep_wisp' ? 1.5 : 5.0,
      damageMin: kind === 'sheep_wisp' ? 6 : 9, damageMax: kind === 'sheep_wisp' ? 9 : 14, defense: kind === 'sheep_wisp' ? 11 : 12,
      gridX: sx, gridZ: sz, hasMoved: false, hasActed: false, hasUsedFreeAction: false, cooldowns: {},
      tacticalAtkMod: 0, tacticalDefMod: 0, tacticalMoveMod: 0, tacticalModTurns: 0, statuses: [],
    });
  }
  private clearHazardsAndSummons(): void {
    disposeGroupUnshared(this.hazardGroup); disposeGroupUnshared(this.statusCueGroup);
    characterAnimator.clearByPrefix('sum_'); disposeGroupUnshared(this.summonGroup); this.summonMeshes.clear();
  }
  private buildLineTiles(x0: number, z0: number, x1: number, z1: number, maxLen: number): Array<{ x: number; z: number }> {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1, tiles: Array<{ x: number; z: number }> = [], seen = new Set<string>();
    for (let s = 1; s <= maxLen; s++) {
      const rx = Math.round(x0 + ((x1 - x0) / len) * s), rz = Math.round(z0 + ((z1 - z0) / len) * s), k = `${rx},${rz}`;
      if (!seen.has(k) && isTileWalkable(this.streamer.activeZone, rx, rz)) { seen.add(k); tiles.push({ x: rx, z: rz }); }
    }
    return tiles;
  }
  private buildSquareTiles(cx: number, cz: number, rad: number): Array<{ x: number; z: number }> {
    const tiles: Array<{ x: number; z: number }> = [];
    for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) if (isTileWalkable(this.streamer.activeZone, cx + dx, cz + dz)) tiles.push({ x: cx + dx, z: cz + dz });
    return tiles;
  }
  private refreshEnemyIntents(): void {
    const combat = gameStore.state.combat;
    if (!combat) return;
    for (const u of combat.units) {
      if (u.isHero || u.hp <= 0) continue;
      const cds = u.cooldowns ?? {}, readySpecial = getEnemyAbilities(u.def).find((a) => a.cooldown > 0 && (cds[a.id] ?? 0) === 0);
      u.intentText = statusSystem.has(u, 'staggered') ? '⚡ Staggered'
        : combat.telegraphs.some((t) => t.casterUid === u.uid) ? '🔴 Detonating!'
        : u.summonKind === 'sheep_wisp' ? '🐑 Healing Boss'
        : u.asset === 'enemy_coven_warlock' && combat.round % 2 === 1 ? '⚠️ Resonance Beam'
        : u.asset === 'enemy_wicker_fiend' ? (u.hp / u.maxHp <= 0.33 ? '⚠️ Requiem of Ash' : '🌑 Crook & Tempest')
        : u.asset === 'enemy_mountain_bear' && combat.round % 2 === 1 ? '⚠️ Crag Slam'
        : u.asset === 'enemy_wild_boar' && combat.round % 2 === 1 ? '⚠️ Gore-Charge'
        : u.asset === 'enemy_stone_gargoyle' ? (u.petrifiedShell ? '🗿 Regen +14' : readySpecial ? `${readySpecial.icon} ${readySpecial.name}` : '🦅 Perch Dive')
        : readySpecial ? `${readySpecial.icon} ${readySpecial.name}` : `⚔️ ${u.damageMin}–${u.damageMax}`;
    }
  }
  public getUnitScreenBadges(): CombatScreenBadge[] {
    const combat = gameStore.state.combat;
    if (!combat?.active) return [];
    const zone = this.streamer.activeZone, out: CombatScreenBadge[] = [];
    for (const u of combat.units) {
      if (u.hp <= 0) continue;
      const p = new THREE.Vector3(u.gridX, getZoneHeight(zone, u.gridX, u.gridZ) + (u.isBoss ? 2.55 : 1.95), u.gridZ).project(this.sceneMgr.camera);
      const hero = u.isHero && u.heroIndex !== undefined ? gameStore.state.party[u.heroIndex] : undefined;
      const band = hero ? getHeroBand(u.hp, u.maxHp, hero.classId) : undefined;
      out.push({
        uid: u.uid, name: shortUnitName(u.name, u.isHero), isHero: u.isHero, hp: u.hp, maxHp: u.maxHp,
        statusesHtml: statusSystem.renderBadgesHtml(u.statuses), intentText: u.intentText,
        bandLabel: band?.label, bandColor: band?.badgeColor,
        screenX: (p.x * 0.5 + 0.5) * window.innerWidth, screenY: (-p.y * 0.5 + 0.5) * window.innerHeight,
        visible: p.z > -1 && p.z < 1 && Math.abs(p.x) <= 1.05 && Math.abs(p.y) <= 1.05,
      });
    }
    return out;
  }
  private emitPopup(worldX: number, worldY: number, worldZ: number, text: string, tone: 'damage' | 'crit' | 'heal' | 'status'): void { eventBus.emit('combat:popup', { worldX, worldY, worldZ, text, tone }); }
  private emitCallout(text: string, tone: 'hero' | 'enemy' | 'heal' | 'turn' = 'hero'): void { eventBus.emit('combat:callout', { text, tone }); }
  private clearBeacons(): void { disposeGroupUnshared(this.beaconGroup); this.activeBeaconMesh = null; this.targetReticleMeshes = []; }
  private rebuildBeacons(): void {
    this.clearBeacons(); const combat = gameStore.state.combat; if (!combat?.active) return;
    const zone = this.streamer.activeZone;
    const focusUnit = combat.turn === 'party' ? combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0) : this.actingEnemyUid ? combat.units.find((u) => u.uid === this.actingEnemyUid && u.hp > 0) : undefined;
    if (focusUnit) {
      const grp = new THREE.Group(), col = combat.turn === 'party' ? 0xfbbf24 : 0xef4444;
      const halo = new THREE.Mesh(CombatGeos.beaconHalo(), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.90, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
      halo.position.y = 0.05; const diamond = new THREE.Mesh(CombatGeos.beaconDiamond(), new THREE.MeshBasicMaterial({ color: col }));
      diamond.scale.set(0.8, 1.35, 0.8); diamond.position.y = 2.05; grp.add(halo, diamond);
      grp.position.set(focusUnit.gridX, getZoneHeight(zone, focusUnit.gridX, focusUnit.gridZ), focusUnit.gridZ); this.beaconGroup.add(grp); this.activeBeaconMesh = grp;
    }
    if (combat.turn === 'party') {
      for (const h of this.highlights) {
        if (!h.targetUid || (h.kind !== 'attack_target' && h.kind !== 'shove_target' && h.kind !== 'combo_clear')) continue;
        const tgt = combat.units.find((u) => u.uid === h.targetUid && u.hp > 0); if (!tgt) continue;
        const col = combat.comboPendingTarget ? 0xfacc15 : h.kind === 'combo_clear' ? 0x22c55e : h.kind === 'shove_target' ? 0xf97316 : 0xef4444;
        const reticle = new THREE.Mesh(CombatGeos.reticle(), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
        reticle.position.set(tgt.gridX, getZoneHeight(zone, tgt.gridX, tgt.gridZ) + 0.06, tgt.gridZ); this.beaconGroup.add(reticle); this.targetReticleMeshes.push(reticle);
      }
    }
  }
  public clearHoverPreview(): void { disposeGroupUnshared(this.hoverPreviewGroup); this.lastHoverKey = ''; }
  public handleWorldHover(pick: { kind: string; point: THREE.Vector3; instanceIndex?: number; heroIndex?: number } | null): void {
    const combat = gameStore.state.combat; if (!combat?.active || combat.turn !== 'party' || this.comboMoving || !pick) { if (this.lastHoverKey) this.clearHoverPreview(); return; }
    const activeUnit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0); if (!activeUnit) { if (this.lastHoverKey) this.clearHoverPreview(); return; }
    const directHero = pick.kind === 'hero' && pick.heroIndex !== undefined ? combat.units.find((u) => u.isHero && u.heroIndex === pick.heroIndex && u.hp > 0) : undefined;
    const gx = directHero ? directHero.gridX : Math.round(pick.point.x), gz = directHero ? directHero.gridZ : Math.round(pick.point.z);
    const hoverKey = `${pick.kind}:${pick.heroIndex ?? ''}:${gx},${gz},${combat.selectedAbilityId},${activeUnit.gridX},${activeUnit.gridZ},${combat.comboPendingTarget ? 1 : 0}`;
    if (hoverKey === this.lastHoverKey) return;
    this.clearHoverPreview(); this.lastHoverKey = hoverKey;
    const zone = this.streamer.activeZone, ability = this.getAbility(gameStore.state.party[combat.activeHeroIndex], combat.selectedAbilityId); if (!ability) return;
    const addSightline = (x0: number, z0: number, x1: number, z1: number, color: number) => {
      const y0 = getZoneHeight(zone, x0, z0) + 0.55, y1 = getZoneHeight(zone, x1, z1) + 0.72;
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3((x0 + x1) * 0.5, Math.max(y0, y1) + 0.42, (z0 + z1) * 0.5), new THREE.Vector3(x1, y1, z1));
      this.hoverPreviewGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.048, 5, false), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.90, depthWrite: false })));
    };
    const addTargetRing = (x: number, z: number, color: number, inner = 0.54, outer = 0.78) => {
      const ring = new THREE.Mesh(CombatGeos.ringCached(inner, outer), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
      ring.position.set(x, getZoneHeight(zone, x, z) + 0.09, z); this.hoverPreviewGroup.add(ring);
    };
    const tile = this.highlights.find((t) => t.x === gx && t.z === gz && t.kind !== 'telegraph');
    if (tile && (tile.kind === 'move' || tile.kind === 'combo_clear' || tile.kind === 'combo_hindered') && !tile.targetUid) {
      const pathColor = tile.kind === 'combo_clear' ? 0x22c55e : tile.kind === 'combo_hindered' ? 0xf59e0b : 0x38bdf8;
      const fullPts = [{ x: activeUnit.gridX, z: activeUnit.gridZ }, ...findPathAStar(zone, activeUnit.gridX, activeUnit.gridZ, tile.x, tile.z, 120)];
      for (let i = 1; i < fullPts.length; i++) { const p = fullPts[i], dot = new THREE.Mesh(i === fullPts.length - 1 ? CombatGeos.dotLarge() : CombatGeos.dotSmall(), new THREE.MeshBasicMaterial({ color: pathColor, transparent: true, opacity: 0.92 })); dot.position.set(p.x, getZoneHeight(zone, p.x, p.z) + 0.14, p.z); this.hoverPreviewGroup.add(dot); }
      addTargetRing(tile.x, tile.z, pathColor, 0.36, 0.50);
      const isAllySkill = ability.tacticalTarget === 'ally' || ability.kind === 'heal' || ability.kind === 'buff';
      for (const pt of this.tilePreviewTargets.get(`${tile.x},${tile.z}`) ?? []) { const tgt = combat.units.find((u) => u.uid === pt.targetUid && u.hp > 0); if (!tgt) continue; addSightline(tile.x, tile.z, tgt.gridX, tgt.gridZ, isAllySkill ? 0x34d399 : pt.hindered ? 0xf59e0b : 0x22c55e); addTargetRing(tgt.gridX, tgt.gridZ, isAllySkill ? 0x34d399 : 0xfacc15, 0.68, 0.94); }
      return;
    }
    const hoveredEnemy = ((pick.kind === 'enemy' || pick.kind === 'wildlife') && pick.instanceIndex !== undefined ? combat.units.find((u) => !u.isHero && u.worldInstanceIndex === pick.instanceIndex && u.hp > 0) : undefined) ?? combat.units.find((u) => !u.isHero && u.hp > 0 && Math.hypot(u.gridX - gx, u.gridZ - gz) <= 1.1);
    if (directHero && (ability.tacticalTarget === 'ally' || ability.kind === 'heal' || ability.kind === 'buff') && (ability.freeAction ? !activeUnit.hasUsedFreeAction : !activeUnit.hasActed) && Math.hypot(directHero.gridX - activeUnit.gridX, directHero.gridZ - activeUnit.gridZ) <= ability.range + 0.45) {
      if (directHero.uid !== activeUnit.uid) addSightline(activeUnit.gridX, activeUnit.gridZ, directHero.gridX, directHero.gridZ, 0x34d399);
      addTargetRing(directHero.gridX, directHero.gridZ, 0x34d399, 0.68, 0.94); return;
    }
    if (hoveredEnemy && !activeUnit.hasActed && this.highlights.some((h) => (h.kind === 'attack_target' || h.kind === 'shove_target') && h.targetUid === hoveredEnemy.uid)) {
      const los = ability.kind === 'melee' || ability.kind === 'combo_charge' ? 'clear' : checkLineOfSight(zone, activeUnit.gridX, activeUnit.gridZ, hoveredEnemy.gridX, hoveredEnemy.gridZ, combat.hazards);
      addSightline(activeUnit.gridX, activeUnit.gridZ, hoveredEnemy.gridX, hoveredEnemy.gridZ, los === 'hindered' ? 0xf59e0b : 0xef4444);
      addTargetRing(hoveredEnemy.gridX, hoveredEnemy.gridZ, 0xfacc15, 0.68, 0.94);
      if (ability.kind === 'aoe') { const rad = ability.aoeRadius ?? 2.4; addTargetRing(hoveredEnemy.gridX, hoveredEnemy.gridZ, 0xf97316, rad - 0.14, rad); }
      return;
    }
    if (tile && tile.kind === 'throw_target') { const rad = ability.kind === 'trap' ? (ability.groundHazard === 'caltrops' ? 1.5 : 0.9) : 2.2; addTargetRing(tile.x, tile.z, 0xf59e0b, Math.max(0.35, rad - 0.16), rad); }
  }
  public clearOverlays(): void {
    const grp = this.streamer.getCombatOverlayGroup();
    while (grp.children.length > 0) grp.remove(grp.children[0]);
    this.highlights = []; this.tilePreviewTargets.clear();
  }
  public rebuildOverlays(): void {
    this.clearOverlays();
    const combat = gameStore.state.combat, zone = this.streamer.activeZone;
    rebuildHazardsAndStatusVisuals(this.hazardGroup, this.statusCueGroup, combat, zone);
    if (!combat?.active) return;
    const grp = this.streamer.getCombatOverlayGroup();
    const pendingTiles: Array<{ x: number; z: number; color: number; yOff: number }> = [];
    const addTile = (x: number, z: number, color: number, yOff = 0.05) => pendingTiles.push({ x, z, color, yOff });
    const flush = () => {
      this.rebuildBeacons();
      if (pendingTiles.length === 0) return;
      const im = new THREE.InstancedMesh(CombatGeos.tile(), this.sharedTileMat, pendingTiles.length);
      const dummy = new THREE.Object3D(), col = new THREE.Color();
      pendingTiles.forEach((pt, i) => {
        const hMax = Math.max(getZoneHeight(zone, pt.x, pt.z), getZoneHeight(zone, pt.x - 0.44, pt.z - 0.44), getZoneHeight(zone, pt.x + 0.44, pt.z - 0.44), getZoneHeight(zone, pt.x - 0.44, pt.z + 0.44), getZoneHeight(zone, pt.x + 0.44, pt.z + 0.44));
        dummy.position.set(pt.x, hMax + pt.yOff, pt.z); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix); col.setHex(pt.color); im.setColorAt(i, col);
      });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere(); im.matrixAutoUpdate = false; im.updateMatrix(); grp.add(im);
    };
    for (const tele of combat.telegraphs) for (const pt of tele.tiles) { this.highlights.push({ x: pt.x, z: pt.z, kind: 'telegraph' }); addTile(pt.x, pt.z, 0xdc2626, 0.13); }
    if (combat.turn !== 'party') { flush(); return; }
    const activeUnit = combat.units.find((u) => u.isHero && u.heroIndex === combat.activeHeroIndex && u.hp > 0);
    const hero = activeUnit ? gameStore.state.party[combat.activeHeroIndex] : undefined;
    const ability = hero ? this.getAbility(hero, combat.selectedAbilityId) : undefined;
    if (!activeUnit || !hero || !ability) { flush(); return; }
    const enemies = combat.units.filter((u) => !u.isHero && u.hp > 0);
    const occupied = new Set(combat.units.filter((u) => u.hp > 0).map((u) => `${Math.round(u.gridX)},${Math.round(u.gridZ)}`));
    if (this.shoveMode && !activeUnit.hasActed) {
      for (const e of enemies) if (Math.hypot(e.gridX - activeUnit.gridX, e.gridZ - activeUnit.gridZ) <= 2.1) { this.highlights.push({ x: e.gridX, z: e.gridZ, kind: 'shove_target', targetUid: e.uid }); addTile(e.gridX, e.gridZ, 0xf97316, 0.12); }
      flush(); return;
    }
    if (combat.selectedThrowableId && !activeUnit.hasActed) {
      for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
        const x = Math.round(activeUnit.gridX) + dx, z = Math.round(activeUnit.gridZ) + dz;
        if (Math.hypot(dx, dz) <= 5.2 && isTileWalkable(zone, x, z)) { this.highlights.push({ x, z, kind: 'throw_target' }); addTile(x, z, 0xf59e0b, 0.1); }
      }
      flush(); return;
    }
    const canCastCurrent = ability.freeAction ? !activeUnit.hasUsedFreeAction : !activeUnit.hasActed;
    const isAllySkill = ability.tacticalTarget === 'ally' || ability.kind === 'heal' || ability.kind === 'buff';
    const allies = combat.units.filter((u) => u.isHero && u.hp > 0);
    const abilityReady = canCastCurrent && (hero.cooldowns[ability.id] ?? 0) === 0;
    if (!activeUnit.hasMoved && !statusSystem.has(activeUnit, 'rooted') && !combat.comboPendingTarget) {
      const maxSteps = ability.kind === 'combo_strafe' ? Math.max(2, Math.ceil(activeUnit.moveRange * 0.6)) : activeUnit.moveRange;
      const cx = Math.round(activeUnit.gridX), cz = Math.round(activeUnit.gridZ);
      const distMap = new Map<string, number>([[`${cx},${cz}`, 0]]), queue = [{ x: cx, z: cz, cost: 0 }];
      for (let head = 0; head < queue.length; head++) {
        const cur = queue[head];
        for (const [dx, dz, stepCost] of STEP_DIRS) {
          const nx = cur.x + dx, nz = cur.z + dz, nCost = cur.cost + stepCost;
          if (nCost > maxSteps + 0.35 || !canStepTile(zone, cur.x, cur.z, dx, dz)) continue;
          const k = `${nx},${nz}`, prev = distMap.get(k);
          if (prev !== undefined && prev <= nCost) continue;
          distMap.set(k, nCost); queue.push({ x: nx, z: nz, cost: nCost });
        }
      }
      for (const [k, cost] of distMap.entries()) {
        if (cost < 0.5 || occupied.has(k)) continue;
        const [x, z] = k.split(',').map(Number);
        let kind: HighlightedTile['kind'] = 'move';
        const previewList: Array<{ targetUid: string; hindered: boolean }> = [];
        if (abilityReady && ability.kind !== 'trap') {
          if (isAllySkill) {
            for (const ally of allies) if (ally.uid !== activeUnit.uid && Math.hypot(ally.gridX - x, ally.gridZ - z) <= ability.range + 0.4) previewList.push({ targetUid: ally.uid, hindered: false });
            if (previewList.length > 0) kind = 'combo_clear';
          } else {
            let bestLos: 'none' | 'hindered' | 'clear' = 'none';
            for (const e of enemies) {
              if (Math.hypot(e.gridX - x, e.gridZ - z) > this.getEffectiveRangeFrom(activeUnit, ability, x, z, e) + 0.45) continue;
              const los = ability.kind === 'melee' || ability.kind === 'combo_charge' ? 'clear' : checkLineOfSight(zone, x, z, e.gridX, e.gridZ, combat.hazards);
              if (los === 'clear') { bestLos = 'clear'; previewList.push({ targetUid: e.uid, hindered: false }); }
              else if (los === 'hindered') { if (bestLos === 'none') bestLos = 'hindered'; previewList.push({ targetUid: e.uid, hindered: true }); }
            }
            if (bestLos === 'clear') kind = 'combo_clear'; else if (bestLos === 'hindered') kind = 'combo_hindered';
          }
        }
        if (previewList.length > 0) this.tilePreviewTargets.set(k, previewList);
        this.highlights.push({ x, z, kind });
        addTile(x, z, kind === 'combo_clear' ? 0x10b981 : kind === 'combo_hindered' ? 0xf59e0b : 0x38bdf8);
      }
    }
    if (abilityReady) {
      if (ability.kind === 'trap' && !combat.comboPendingTarget) {
        const rad = Math.ceil(ability.range);
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
          const d = Math.hypot(dx, dz), x = Math.round(activeUnit.gridX) + dx, z = Math.round(activeUnit.gridZ) + dz;
          if (d >= 0.8 && d <= ability.range + 0.35 && isTileWalkable(zone, x, z) && !this.highlights.some((h) => h.x === x && h.z === z)) {
            this.highlights.push({ x, z, kind: 'throw_target' }); addTile(x, z, 0xf59e0b, 0.08);
          }
        }
      } else if (isAllySkill && !combat.comboPendingTarget) {
        for (const ally of allies) if (Math.hypot(ally.gridX - activeUnit.gridX, ally.gridZ - activeUnit.gridZ) <= ability.range + 0.4) {
          this.highlights.push({ x: ally.gridX, z: ally.gridZ, kind: 'combo_clear', targetUid: ally.uid }); addTile(ally.gridX, ally.gridZ, 0x22c55e);
        }
      } else {
        for (const e of enemies) {
          if (Math.hypot(e.gridX - activeUnit.gridX, e.gridZ - activeUnit.gridZ) > this.getEffectiveRange(activeUnit, ability, e) + 0.45) continue;
          if (ability.kind === 'melee' || ability.kind === 'combo_charge' || checkLineOfSight(zone, activeUnit.gridX, activeUnit.gridZ, e.gridX, e.gridZ, combat.hazards) !== 'blocked') {
            this.highlights.push({ x: e.gridX, z: e.gridZ, kind: 'attack_target', targetUid: e.uid }); addTile(e.gridX, e.gridZ, combat.comboPendingTarget ? 0xfacc15 : 0xef4444);
          }
        }
      }
    }
    flush();
  }
}