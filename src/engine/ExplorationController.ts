import * as THREE from 'three';
import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import { ITEM_REGISTRY, REGION_CHEST_LOOT } from '../data/items';
import { audioSystem } from '../systems/AudioSystem';
import { dialogueSystem } from '../systems/DialogueSystem';
import { getZonePhysics, HERO_NAV_RADIUS, HERO_RADIUS } from '../world/WorldPhysics';
import { characterAnimator } from './CharacterAnimator';
import { getInteriorMeta, isInteriorZone } from './InteriorZones';
import { clampDestinationOutsideObstacles, findNearestWalkable, findPathAStar, getZoneHeight, isTileWalkable, moveCircle, type GridPoint } from './Pathfinding';
import type { SceneManager } from './SceneManager';
import type { PickedWorldEntity, WorldStreamer } from './WorldStreamer';

interface PendingInteraction { pick: PickedWorldEntity; targetX: number; targetZ: number; interactRadius: number; }

const PAN_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const SPAWN_OFFSETS: Array<[number, number]> = [
  [-1.1, 1.1], [1.1, 1.1], [-1.2, 0], [1.2, 0], [0, 1.25], [0, -1.25],
  [-1.1, -1.1], [1.1, -1.1], [-1.8, 1.2], [1.8, 1.2], [0, 2.0], [0, -2.0],
];

function dampAngle(cur: number, target: number, lambda: number, dt: number): number {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * (1 - Math.exp(-lambda * dt));
}

export class ExplorationController {
  private readonly sceneMgr: SceneManager;
  private readonly streamer: WorldStreamer;
  private heroPaths: GridPoint[][] = [];
  private heroCursors: number[] = [];
  private heroSpeeds: number[] = [];
  private pendingInteraction: PendingInteraction | null = null;
  private markerMesh: THREE.Mesh;
  private markerLife = 0;
  private heldKeys = new Set<string>();
  private aggroCooldown = 0;

  constructor(sceneMgr: SceneManager, streamer: WorldStreamer) {
    this.sceneMgr = sceneMgr; this.streamer = streamer;
    this.markerMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.84, 0.84).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.34, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    );
    this.markerMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.88, 0.04, 0.88)), new THREE.LineBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.95 })));
    this.markerMesh.visible = false;
    this.sceneMgr.scene.add(this.markerMesh);

    eventBus.on('zone:changed', ({ zone, spawnX, spawnZ, regionId }) => {
      this.clearAllPaths(); this.pendingInteraction = null; this.aggroCooldown = 2.0;
      this.streamer.loadZone(zone);
      const zData = this.streamer.activeZone, placed = this.placePartySafely(zData, spawnX, spawnZ);
      this.streamer.rebuildPartyMiniatures();
      if (isInteriorZone(zone)) {
        this.sceneMgr.camState.desiredDist = window.innerWidth < 768 ? 16.2 : 13.4;
        this.sceneMgr.camState.desiredYaw = 0; this.sceneMgr.camState.desiredPitch = 0.62;
        this.sceneMgr.focusPoint(7.0, 0.7, 7.3, true);
      } else {
        if (gameStore.state.settings.streetView) { this.sceneMgr.camState.desiredDist = Math.min(this.sceneMgr.camState.desiredDist, 9.5); this.sceneMgr.camState.desiredPitch = 0.24; }
        else if (this.sceneMgr.camState.desiredPitch > 0.58) { this.sceneMgr.camState.desiredDist = 24; this.sceneMgr.camState.desiredPitch = 0.46; }
        this.sceneMgr.focusPoint(placed.x, getZoneHeight(zData, placed.x, placed.z), placed.z, true);
      }
      if (regionId) { const reg = this.streamer.worldData.regions.find((r) => r.id === regionId); if (reg) gameStore.setRegion(reg.id, reg.name); }
    });

    eventBus.on('party:teleported', ({ x, z }) => {
      this.clearAllPaths(); this.pendingInteraction = null; this.aggroCooldown = 2.0;
      const zData = this.streamer.activeZone, placed = this.placePartySafely(zData, x, z);
      this.sceneMgr.focusPoint(placed.x, getZoneHeight(zData, placed.x, placed.z), placed.z, false);
      const reg = this.streamer.findRegionForPoint(placed.x, placed.z);
      gameStore.setRegion(reg.id, reg.name); gameStore.emitChange();
    });

    eventBus.on('camera:focusHero', () => {
      const leader = gameStore.state.party[gameStore.state.selectedHeroIndex] ?? gameStore.state.party[0];
      if (leader) this.sceneMgr.focusPoint(leader.gridX, getZoneHeight(this.streamer.activeZone, leader.gridX, leader.gridZ), leader.gridZ, false);
    });

    eventBus.on('region:changed', ({ regionId }) => this.tryTriggerContextualBanter(regionId));
    eventBus.on('item:used', ({ itemId, heroIndex }) => {
      const kind = itemId === 'con_hearth_bread' ? 'food' : itemId === 'con_spiced_wine' ? 'wine' : itemId === 'con_elixir_saint' ? 'elixir' : 'potion';
      characterAnimator.playItemUse(`hero_${heroIndex}`, this.streamer.getHeroGroup(heroIndex), kind);
    });

    window.addEventListener('keydown', (e) => {
      if (gameStore.state.activeModal !== 'none' || gameStore.state.mode === 'party_select' || gameStore.state.mode === 'dialogue') return;
      const k = e.key.toLowerCase();
      if (PAN_KEYS.has(k)) this.heldKeys.add(k);
    });
    window.addEventListener('keyup', (e) => this.heldKeys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.heldKeys.clear());
  }

  public tryTriggerContextualBanter(regionId?: string, fromCamp = false): void {
    const story = getCachedGameData()?.story;
    if (!story?.banter) return;
    const match = story.banter.find((b) => {
      if (gameStore.state.seenBanterIds.includes(b.id)) return false;
      if (fromCamp) return true;
      if (!regionId) return false;
      const trig = b.trigger.toLowerCase();
      return (regionId === 'valfoix' && trig.includes('valfoix'))
        || ((regionId === 'silver_mines' || regionId === 'dungeon_mines') && trig.includes('silver mines'))
        || (regionId === 'sunken_abbey' && trig.includes('sunken abbey'))
        || (regionId === 'hamlet_switchback' && trig.includes('montaillou'));
    });
    if (!match || match.lines.length === 0) return;
    gameStore.state.seenBanterIds.push(match.id);
    const lines = match.lines as unknown as Array<{ who?: string; speaker?: string; text: string }>;
    const w1 = lines[0].who ?? lines[0].speaker ?? 'Companion';
    const text = lines[1] ? `${w1}: "${lines[0].text}"  —  ${lines[1].who ?? lines[1].speaker ?? 'Companion'}: "${lines[1].text}"` : `${w1}: "${lines[0].text}"`;
    eventBus.emit('banter:show', { speaker: match.title || match.trigger || 'Party Banter', text });
  }

  private showMarker(dest: GridPoint): void {
    this.markerMesh.position.set(dest.x, getZoneHeight(this.streamer.activeZone, dest.x, dest.z) + 0.08, dest.z);
    this.markerMesh.visible = true; this.markerLife = 1.6;
    audioSystem.playSfx('click');
  }

  public handleWorldPick(pick: PickedWorldEntity): void {
    if (gameStore.state.mode !== 'exploration') return;
    const party = gameStore.state.party;
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const leader = party[leadIdx] ?? party[0];
    if (!leader) return;

    if (pick.kind === 'ground') {
      this.pendingInteraction = null;
      const clamped = clampDestinationOutsideObstacles(this.streamer.activeZone, pick.point.x, pick.point.z, leader.gridX, leader.gridZ);
      const dest = this.planIndependentPartyPaths(clamped.x, clamped.z);
      if (dest) this.showMarker(dest);
      return;
    }

    const targetInfo = this.getInteractionTarget(pick);
    if (!targetInfo) { this.executeInteraction(pick); return; }

    const { tx, tz, interactRadius } = targetInfo, dist = Math.hypot(leader.gridX - tx, leader.gridZ - tz);
    if (dist <= interactRadius) {
      this.pendingInteraction = null; this.clearAllPaths();
      const leadMesh = this.streamer.getHeroGroup(leadIdx);
      if (leadMesh && dist > 0.15) leadMesh.rotation.y = Math.atan2(tx - leader.gridX, tz - leader.gridZ);
      this.executeInteraction(pick);
      return;
    }

    const approach = clampDestinationOutsideObstacles(this.streamer.activeZone, tx, tz, leader.gridX, leader.gridZ);
    const dest = this.planIndependentPartyPaths(approach.x, approach.z);
    if (dest) { this.pendingInteraction = { pick, targetX: tx, targetZ: tz, interactRadius }; this.showMarker(dest); }
    else gameStore.notifyToast('Cannot find a walkable path there.', 'info');
  }

  private getInteractionTarget(pick: PickedWorldEntity): { tx: number; tz: number; interactRadius: number } | null {
    if (pick.kind === 'pickup' && pick.pickup) return { tx: pick.pickup.x, tz: pick.pickup.z, interactRadius: 2.5 };
    if (pick.kind === 'npc' && pick.instance) return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 2.7 };
    if (pick.kind === 'chest' && pick.instance) return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 2.8 };
    if (pick.kind === 'hearth' && pick.instance) return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 3.4 };
    if (pick.kind === 'enemy' && pick.instance) return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 4.5 };
    if (pick.kind === 'portal') {
      if (pick.portalTargetZone && isInteriorZone(pick.portalTargetZone) && pick.instance) {
        const yaw = pick.instance.yaw || 0;
        return { tx: pick.instance.x + Math.sin(yaw) * 2.8, tz: pick.instance.z + Math.cos(yaw) * 2.8, interactRadius: 3.4 };
      }
      return { tx: pick.instance ? pick.instance.x : pick.point.x, tz: pick.instance ? pick.instance.z : pick.point.z, interactRadius: 4.2 };
    }
    return null;
  }

  private executeInteraction(pick: PickedWorldEntity): void {
    const leadIdx = Math.max(0, Math.min(gameStore.state.party.length - 1, gameStore.state.selectedHeroIndex));

    if (pick.kind === 'pickup' && pick.pickup) {
      const pk = pick.pickup, key = `${this.streamer.activeZone.id}:${pk.id}`;
      if (pk.kind === 'bounty') {
        audioSystem.playSfx('page');
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: 'bounty', regionId: pk.region });
        gameStore.notifyToast('📋 Valfoix Bounty Board read! Side Quests logged in Journal.', 'quest');
        return;
      }
      if (pk.kind === 'brazier') { audioSystem.playSfx('hearth'); gameStore.notifyToast('🔥 You kindle the ancient Crypt Brazier — warm hearth-light fills the nave!', 'quest'); return; }
      if (gameStore.state.collectedPickupKeys.includes(key)) return;
      gameStore.state.collectedPickupKeys.push(key);
      this.streamer.hideCollectedPickup(pk.id);
      characterAnimator.playItemUse(`hero_${leadIdx}`, this.streamer.getHeroGroup(leadIdx), 'pickup');
      if (pk.kind === 'book' && pk.bookId) {
        const book = getCachedGameData()?.story.books.find((b) => b.id === pk.bookId);
        audioSystem.playSfx('page'); gameStore.unlockBook(pk.bookId, book?.title ?? pk.label);
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: 'book', regionId: pk.region });
      } else if (pk.itemId) {
        const qty = pk.qty ?? 1;
        gameStore.addItem(pk.itemId, qty); audioSystem.playSfx('coin');
        gameStore.notifyToast(`Collected ${qty}× ${ITEM_REGISTRY[pk.itemId]?.name ?? pk.label}!`, 'quest');
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: pk.kind, regionId: pk.region });
      }
      return;
    }

    if (pick.kind === 'npc' && pick.instance) {
      if (pick.instanceIndex !== undefined) {
        const npcEntry = this.streamer.getPropEntry(pick.instanceIndex), leader = gameStore.state.party[leadIdx];
        if (npcEntry && leader) npcEntry.group.rotation.y = Math.atan2(leader.gridX - pick.instance.x, leader.gridZ - pick.instance.z);
        characterAnimator.playOneShot(`ent_${pick.instanceIndex}`, 'Talk');
      }
      const dlg = dialogueSystem.findDialogueForNpc(pick.instance.asset, pick.instance.label, pick.instance.region);
      if (dlg) { audioSystem.playSfx('click'); eventBus.emit('dialogue:open', { dialogueId: dlg.id }); }
      return;
    }

    if (pick.kind === 'enemy' && pick.instance && pick.instanceIndex !== undefined) {
      const nearby = this.streamer.findNearbyEnemies(pick.instance.x, pick.instance.z, 10.5);
      const enemies = (nearby.includes(pick.instanceIndex) ? nearby : [pick.instanceIndex, ...nearby]).slice(0, 4);
      const regionId = pick.instance.region || gameStore.state.currentRegionId;
      if (pick.instance.asset === 'enemy_coven_warlock' && !gameStore.state.moralFlags.met_corvin) {
        gameStore.state.moralFlags.met_corvin = 'seen'; dialogueSystem.queueBossCombatAfterDialogue(enemies, regionId);
        eventBus.emit('dialogue:open', { dialogueId: 'dlg_corvin_watchtower' }); return;
      }
      if (pick.instance.asset === 'enemy_wicker_fiend' && !gameStore.state.moralFlags.met_shepherd) {
        gameStore.state.moralFlags.met_shepherd = 'seen'; dialogueSystem.queueBossCombatAfterDialogue(enemies, regionId);
        eventBus.emit('dialogue:open', { dialogueId: 'dlg_hollow_shepherd' }); return;
      }
      audioSystem.playSfx('sword'); eventBus.emit('combat:start', { enemyInstanceIndices: enemies, regionId });
      return;
    }

    if (pick.kind === 'hearth' && pick.hearthNumber) {
      if (pick.hearthNumber === 99) {
        const guardians = pick.instance ? this.streamer.findNearbyEnemies(pick.instance.x, pick.instance.z, 12.0) : [];
        if (guardians.length > 0) {
          gameStore.notifyToast('The Hollow Shepherd guards the Convergence Obelisk! Vanquish it first!', 'combat');
          audioSystem.playSfx('sword'); eventBus.emit('combat:start', { enemyInstanceIndices: guardians.slice(0, 4), regionId: 'dungeon_crypt' });
        } else gameStore.triggerVictory();
        return;
      }
      if (gameStore.state.cleansedHearths.includes(pick.hearthNumber)) { gameStore.notifyToast(`Hearth-Stone #${pick.hearthNumber} already shines pure.`, 'info'); return; }
      const guardians = pick.instance ? this.streamer.findNearbyEnemies(pick.instance.x, pick.instance.z, 8.5) : [];
      if (guardians.length > 0) {
        gameStore.notifyToast(`Defeat the ${guardians.length} guardian(s) defending Hearth-Stone #${pick.hearthNumber} first!`, 'combat');
        audioSystem.playSfx('sword'); eventBus.emit('combat:start', { enemyInstanceIndices: guardians.slice(0, 4), regionId: pick.instance?.region || gameStore.state.currentRegionId });
        return;
      }
      audioSystem.playSfx('hearth'); gameStore.cleanseHearth(pick.hearthNumber);
      return;
    }

    if (pick.kind === 'chest' && pick.instanceIndex !== undefined) {
      const key = `${this.streamer.activeZone.id}:${pick.instanceIndex}`;
      if (gameStore.state.openedChestKeys.includes(key)) { gameStore.notifyToast('This strongbox has already been emptied.', 'info'); return; }
      gameStore.state.openedChestKeys.push(key);
      const curated = REGION_CHEST_LOOT[pick.instance?.region || gameStore.state.currentRegionId];
      const gold = curated ? curated.gold : 32 + Math.floor(Math.random() * 22);
      const rewardItemId = curated ? curated.itemId : 'con_rowan_tonic';
      gameStore.grantXpAndGold(40, gold); gameStore.addItem(rewardItemId, 1);
      if (curated?.bonusMat) gameStore.addItem(curated.bonusMat, 1);
      if (curated?.bookId) {
        const book = getCachedGameData()?.story.books.find((b) => b.id === curated.bookId);
        if (book) gameStore.unlockBook(book.id, book.title);
      }
      audioSystem.playSfx('coin');
      gameStore.notifyToast(`Looted ${pick.instance?.label || 'Strongbox'}: +${gold}g & ${ITEM_REGISTRY[rewardItemId]?.name ?? 'Rowan Tonic'}!`, 'quest');
      return;
    }

    if (pick.kind === 'portal' && pick.portalTargetZone) {
      const target = pick.portalTargetZone;
      if (isInteriorZone(target)) {
        const meta = getInteriorMeta(target, this.streamer.worldData);
        audioSystem.playSfx('click'); gameStore.setZone(target, 7, 9, meta?.parentRegion ?? gameStore.state.currentRegionId);
        gameStore.notifyToast(`🚪 Entered ${meta?.name ?? 'Building'}.`, 'info');
      } else if (target === 'dungeon_mines') {
        audioSystem.playSfx('magic'); gameStore.setZone('dungeon_mines', 14, 22, 'dungeon_mines');
        gameStore.notifyToast('Descended into the Roman Silver Mines Cavern.', 'info');
      } else if (target === 'dungeon_crypt') {
        if (!gameStore.isCryptUnlocked()) {
          audioSystem.playSfx('click');
          gameStore.notifyToast(`Collapsed dry-stone rubble chokes a cleft behind the Château. Cleanse all 7 Hearth-Stones to break its seal (${gameStore.state.cleansedHearths.length}/7).`, 'clue');
          return;
        }
        audioSystem.playSfx('magic'); gameStore.setZone('dungeon_crypt', 14, 22, 'dungeon_crypt');
        gameStore.notifyToast('Entered the Montaillou Sunken Crypt!', 'combat');
      } else {
        audioSystem.playSfx('click');
        const anchors = this.streamer.worldData.zones.overworld.poiAnchors;
        if (isInteriorZone(gameStore.state.zone)) {
          const meta = getInteriorMeta(gameStore.state.zone, this.streamer.worldData);
          const fallback = anchors?.montaillouSpawn ?? [168, 65], reg = meta?.parentRegion ?? 'montaillou';
          gameStore.setZone('overworld', meta ? meta.exitX : fallback[0], meta ? meta.exitZ : fallback[1], reg);
          gameStore.notifyToast(`Stepped back outside into ${reg.replace(/_/g, ' ')}.`, 'info');
        } else {
          const isMine = gameStore.state.zone === 'dungeon_mines';
          const pt = isMine ? anchors?.mineExit ?? [152, 198] : anchors?.cryptExit ?? [162, 37];
          gameStore.setZone('overworld', pt[0], pt[1], isMine ? 'silver_mines' : 'montaillou');
          gameStore.notifyToast('Returned to the Pyrenean surface.', 'info');
        }
      }
    }
  }

  public update(dt: number, timeSec: number): void {
    if (this.aggroCooldown > 0) this.aggroCooldown -= dt;

    if (this.heldKeys.size > 0 && gameStore.state.activeModal === 'none') {
      const cam = this.sceneMgr.camState, sinY = Math.sin(cam.yaw), cosY = Math.cos(cam.yaw);
      let mx = 0, mz = 0;
      if (this.heldKeys.has('w') || this.heldKeys.has('arrowup')) { mx -= sinY; mz -= cosY; }
      if (this.heldKeys.has('s') || this.heldKeys.has('arrowdown')) { mx += sinY; mz += cosY; }
      if (this.heldKeys.has('a') || this.heldKeys.has('arrowleft')) { mx -= cosY; mz += sinY; }
      if (this.heldKeys.has('d') || this.heldKeys.has('arrowright')) { mx += cosY; mz -= sinY; }
      if (mx !== 0 || mz !== 0) { const len = Math.hypot(mx, mz) || 1; cam.desiredTarget.x += (mx / len) * 16 * dt; cam.desiredTarget.z += (mz / len) * 16 * dt; }
      if (this.heldKeys.has('q')) cam.desiredYaw -= 1.45 * dt;
      if (this.heldKeys.has('e')) cam.desiredYaw += 1.45 * dt;
    }

    if (this.markerLife > 0) {
      this.markerLife -= dt;
      this.markerMesh.scale.setScalar(0.9 + Math.sin(timeSec * 8) * 0.10);
      if (this.markerLife <= 0) this.markerMesh.visible = false;
    }
    if (gameStore.state.mode !== 'exploration') return;

    const party = gameStore.state.party;
    if (party.length === 0) return;
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const leader = party[leadIdx] ?? party[0], zone = this.streamer.activeZone;

    let anyMoving = false, leaderMoving = false;
    const movingFlags = new Array<boolean>(party.length).fill(false);

    for (let i = 0; i < party.length; i++) {
      const path = this.heroPaths[i], cursor = this.heroCursors[i] ?? 0;
      if (!path || cursor >= path.length) { this.heroSpeeds[i] = Math.max(0, (this.heroSpeeds[i] ?? 0) - 18 * dt); continue; }
      const hero = party[i], target = path[cursor], dx = target.x - hero.gridX, dz = target.z - hero.gridZ, dist = Math.hypot(dx, dz);
      const maxSpeed = i === leadIdx ? 4.35 : 4.25;
      const desiredSpeed = cursor === path.length - 1 ? Math.min(maxSpeed, Math.max(1.3, dist * 3.8)) : maxSpeed;
      const curSpeed = (this.heroSpeeds[i] ?? 0) + (desiredSpeed - (this.heroSpeeds[i] ?? 0)) * Math.min(1, dt * 11);
      this.heroSpeeds[i] = curSpeed;
      const stepDist = curSpeed * dt;
      const rawX = dist <= stepDist + 0.02 ? target.x : hero.gridX + (dx / dist) * stepDist;
      const rawZ = dist <= stepDist + 0.02 ? target.z : hero.gridZ + (dz / dist) * stepDist;
      if (dist <= stepDist + 0.02) this.heroCursors[i] = cursor + 1;

      const resolved = moveCircle(zone, hero.gridX, hero.gridZ, rawX, rawZ, HERO_RADIUS);
      const moved = Math.hypot(resolved.x - hero.gridX, resolved.z - hero.gridZ);
      if (moved < 0.004 && dist > 0.25) this.heroCursors[i] = cursor + 1;
      else { hero.gridX = resolved.x; hero.gridZ = resolved.z; }

      if (moved > 0.002) {
        anyMoving = true; movingFlags[i] = true;
        if (i === leadIdx) leaderMoving = true;
        const heroMesh = this.streamer.getHeroGroup(i);
        if (heroMesh && dist > 0.04) heroMesh.rotation.y = dampAngle(heroMesh.rotation.y, Math.atan2(dx, dz), 13, dt);
      }
    }

    for (let i = 0; i < party.length; i++) for (let j = i + 1; j < party.length; j++) {
      const a = party[i], b = party[j], dx = b.gridX - a.gridX, dz = b.gridZ - a.gridZ, d = Math.hypot(dx, dz);
      if (d > 0.001 && d < 0.88) {
        const push = (0.88 - d) * 0.35, ux = dx / d, uz = dz / d;
        if (i !== leadIdx) { const ra = moveCircle(zone, a.gridX, a.gridZ, a.gridX - ux * push, a.gridZ - uz * push, HERO_RADIUS); a.gridX = ra.x; a.gridZ = ra.z; }
        if (j !== leadIdx) { const rb = moveCircle(zone, b.gridX, b.gridZ, b.gridX + ux * push, b.gridZ + uz * push, HERO_RADIUS); b.gridX = rb.x; b.gridZ = rb.z; }
      }
    }

    if (anyMoving) {
      if (leaderMoving) this.sceneMgr.focusPoint(leader.gridX, getZoneHeight(zone, leader.gridX, leader.gridZ), leader.gridZ, false);
      const reg = this.streamer.findRegionForPoint(leader.gridX, leader.gridZ);
      if (reg && reg.id !== gameStore.state.currentRegionId) gameStore.setRegion(reg.id, reg.name);
      if (this.aggroCooldown <= 0 && gameStore.state.activeModal === 'none') {
        const aggroRad = party.some((h) => h.classId === 'rogue') ? 2.1 : 3.4;
        if (this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, aggroRad).length > 0) {
          this.clearAllPaths(); this.pendingInteraction = null; this.aggroCooldown = 4.0;
          const pack = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, 10.0);
          gameStore.notifyToast('⚔️ Ambushed by nearby hostiles!', 'combat');
          audioSystem.playSfx('sword');
          eventBus.emit('combat:start', { enemyInstanceIndices: pack.slice(0, 4), regionId: gameStore.state.currentRegionId });
          return;
        }
      }
    }

    if (this.pendingInteraction) {
      const pi = this.pendingInteraction, d = Math.hypot(leader.gridX - pi.targetX, leader.gridZ - pi.targetZ);
      const leadDone = !this.heroPaths[leadIdx] || (this.heroCursors[leadIdx] ?? 0) >= this.heroPaths[leadIdx].length;
      if (d <= pi.interactRadius || (leadDone && d <= pi.interactRadius + 1.5)) {
        this.pendingInteraction = null; this.clearAllPaths(); this.markerMesh.visible = false;
        const leadMesh = this.streamer.getHeroGroup(leadIdx);
        if (leadMesh && d > 0.15) leadMesh.rotation.y = Math.atan2(pi.targetX - leader.gridX, pi.targetZ - leader.gridZ);
        this.executeInteraction(pi.pick);
      } else if (leadDone) this.pendingInteraction = null;
    }

    this.streamer.syncPartyPositions(timeSec);
    for (let idx = 0; idx < party.length; idx++) characterAnimator.setMoving(`hero_${idx}`, movingFlags[idx], 1.0);
  }

  private clearAllPaths(): void { this.heroPaths = []; this.heroCursors = []; this.heroSpeeds = []; }

  private placePartySafely(zone: WorldStreamer['activeZone'], anchorX: number, anchorZ: number): GridPoint {
    const party = gameStore.state.party;
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const safeLead = findNearestWalkable(zone, anchorX, anchorZ, 5), leadH = getZoneHeight(zone, safeLead.x, safeLead.z);
    const chosenSlots: GridPoint[] = [safeLead];
    if (party[leadIdx]) { party[leadIdx].gridX = safeLead.x; party[leadIdx].gridZ = safeLead.z; }

    for (let i = 0; i < party.length; i++) {
      if (i === leadIdx) continue;
      let chosen = safeLead;
      for (const [dx, dz] of SPAWN_OFFSETS) {
        const tx = safeLead.x + dx, tz = safeLead.z + dz;
        if (chosenSlots.some((p) => Math.hypot(p.x - tx, p.z - tz) < 0.95) || !isTileWalkable(zone, tx, tz)) continue;
        if (Math.abs(getZoneHeight(zone, tx, tz) - leadH) > 1.2) continue;
        const last = findPathAStar(zone, safeLead.x, safeLead.z, tx, tz, 160).at(-1);
        if (last && Math.hypot(last.x - tx, last.z - tz) < 0.65) { chosen = { x: tx, z: tz }; chosenSlots.push(chosen); break; }
      }
      party[i].gridX = chosen.x; party[i].gridZ = chosen.z;
    }
    return safeLead;
  }

  private planIndependentPartyPaths(destX: number, destZ: number): GridPoint | null {
    const party = gameStore.state.party;
    if (party.length === 0) return null;
    const zone = this.streamer.activeZone, zp = getZonePhysics(zone);
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const leadHero = party[leadIdx] ?? party[0];
    const startOf = (x: number, z: number) => zp.isPointWalkable(x, z, HERO_RADIUS * 0.9) ? { x, z } : zp.findNearestWalkablePoint(x, z, 3.5);
    const leadStart = startOf(leadHero.gridX, leadHero.gridZ);
    const leadPath = findPathAStar(zone, leadStart.x, leadStart.z, destX, destZ, 8500);
    if (leadPath.length === 0) return null;

    const leadDest = leadPath[leadPath.length - 1], leadDestH = zp.groundH(leadDest.x, leadDest.z);
    const prevPt = leadPath.length >= 2 ? leadPath[leadPath.length - 2] : leadStart;
    const dLen = Math.hypot(leadDest.x - prevPt.x, leadDest.z - prevPt.z) || 1;
    const fx = (leadDest.x - prevPt.x) / dLen, fz = (leadDest.z - prevPt.z) / dLen, rx = -fz, rz = fx;

    const reserved: GridPoint[] = [leadDest];
    const nextPaths: GridPoint[][] = new Array(party.length);
    nextPaths[leadIdx] = leadPath;

    let compSlotNum = 0;
    for (let i = 0; i < party.length; i++) {
      if (i === leadIdx) continue;
      const sideSign = compSlotNum++ % 2 === 0 ? -1 : 1, compStart = startOf(party[i].gridX, party[i].gridZ);
      const idealX = leadDest.x - fx * 1.25 + rx * sideSign * 1.1, idealZ = leadDest.z - fz * 1.25 + rz * sideSign * 1.1;
      const candidates: Array<{ x: number; z: number; score: number }> = [];
      for (let dz = -3.0; dz <= 3.0; dz += 0.5) for (let dx = -3.0; dx <= 3.0; dx += 0.5) {
        const distDest = Math.hypot(dx, dz);
        if (distDest < 1.0 || distDest > 3.2) continue;
        const tx = leadDest.x + dx, tz = leadDest.z + dz;
        if (reserved.some((p) => Math.hypot(p.x - tx, p.z - tz) < 0.95) || !zp.isPointWalkable(tx, tz, HERO_NAV_RADIUS)) continue;
        if (Math.abs(zp.groundH(tx, tz) - leadDestH) > 1.25) continue;
        candidates.push({ x: tx, z: tz, score: Math.hypot(tx - idealX, tz - idealZ) + distDest * 0.32 });
      }
      candidates.sort((a, b) => a.score - b.score);

      let chosenPath: GridPoint[] = [];
      for (const c of candidates.slice(0, 14)) {
        const lbLast = findPathAStar(zone, leadDest.x, leadDest.z, c.x, c.z, 200).at(-1);
        if (!lbLast || Math.hypot(lbLast.x - c.x, lbLast.z - c.z) > 0.65) continue;
        const cPath = findPathAStar(zone, compStart.x, compStart.z, c.x, c.z, 8500), cLast = cPath.at(-1);
        if (cPath.length > 0 && cLast && Math.hypot(cLast.x - c.x, cLast.z - c.z) <= 0.85) { chosenPath = cPath; reserved.push(cLast); break; }
      }
      if (chosenPath.length === 0) {
        const joinPath = findPathAStar(zone, compStart.x, compStart.z, leadStart.x, leadStart.z, 6500);
        const trailPt = { x: leadDest.x - fx * (1.1 * compSlotNum), z: leadDest.z - fz * (1.1 * compSlotNum) };
        chosenPath = zp.isPointWalkable(trailPt.x, trailPt.z, HERO_NAV_RADIUS)
          ? [...joinPath, ...leadPath.slice(0, -1), trailPt]
          : [...joinPath, ...leadPath.slice(0, Math.max(1, leadPath.length - 1))];
      }
      nextPaths[i] = chosenPath;
    }

    this.heroPaths = nextPaths;
    this.heroCursors = new Array(party.length).fill(0);
    return leadDest;
  }
}
