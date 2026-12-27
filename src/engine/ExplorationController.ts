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
import {
  clampDestinationOutsideObstacles,
  findNearestWalkable,
  findPathAStar,
  getZoneHeight,
  isTileWalkable,
  moveCircle,
  type GridPoint,
} from './Pathfinding';
import type { SceneManager } from './SceneManager';
import type { PickedWorldEntity, WorldStreamer } from './WorldStreamer';

interface PendingInteraction {
  pick: PickedWorldEntity;
  targetX: number;
  targetZ: number;
  interactRadius: number;
}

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
    this.sceneMgr = sceneMgr;
    this.streamer = streamer;

    const squareFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.84, 0.84).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    const squareFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.88, 0.04, 0.88)),
      new THREE.LineBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.95 })
    );
    squareFill.add(squareFrame);
    this.markerMesh = squareFill;
    this.markerMesh.visible = false;
    this.sceneMgr.scene.add(this.markerMesh);

    eventBus.on('zone:changed', ({ zone, spawnX, spawnZ, regionId }) => {
      this.clearAllPaths();
      this.pendingInteraction = null;
      this.aggroCooldown = 2.0;
      this.streamer.loadZone(zone);
      const zData = this.streamer.activeZone;
      const placed = this.placePartySafely(zData, spawnX, spawnZ);
      this.streamer.rebuildPartyMiniatures();
      if (isInteriorZone(zone)) {
        const isMobile = window.innerWidth < 768;
        this.sceneMgr.camState.desiredDist = isMobile ? 16.2 : 13.4;
        this.sceneMgr.camState.desiredYaw = 0;
        this.sceneMgr.camState.desiredPitch = 0.62;
        this.sceneMgr.focusPoint(7.0, 0.7, 7.3, true);
      } else {
        if (gameStore.state.settings.streetView) {
          this.sceneMgr.camState.desiredDist = Math.min(this.sceneMgr.camState.desiredDist, 9.5);
          this.sceneMgr.camState.desiredPitch = 0.24;
        } else if (this.sceneMgr.camState.desiredPitch > 0.58) {
          this.sceneMgr.camState.desiredDist = 24;
          this.sceneMgr.camState.desiredPitch = 0.46;
        }
        const y = getZoneHeight(zData, placed.x, placed.z);
        this.sceneMgr.focusPoint(placed.x, y, placed.z, true);
      }
      if (regionId) {
        const reg = this.streamer.worldData.regions.find((r) => r.id === regionId);
        if (reg) gameStore.setRegion(reg.id, reg.name);
      }
    });

    eventBus.on('party:teleported', ({ x, z }) => {
      this.clearAllPaths();
      this.pendingInteraction = null;
      this.aggroCooldown = 2.0;
      const zData = this.streamer.activeZone;
      const placed = this.placePartySafely(zData, x, z);
      const y = getZoneHeight(zData, placed.x, placed.z);
      this.sceneMgr.focusPoint(placed.x, y, placed.z, false);
      const reg = this.streamer.findRegionForPoint(placed.x, placed.z);
      gameStore.setRegion(reg.id, reg.name);
      gameStore.emitChange();
    });

    eventBus.on('camera:focusHero', () => {
      const leader = gameStore.state.party[gameStore.state.selectedHeroIndex] ?? gameStore.state.party[0];
      if (!leader) return;
      const y = getZoneHeight(this.streamer.activeZone, leader.gridX, leader.gridZ);
      this.sceneMgr.focusPoint(leader.gridX, y, leader.gridZ, false);
    });

    eventBus.on('region:changed', ({ regionId }) => {
      this.tryTriggerContextualBanter(regionId);
    });

    eventBus.on('item:used', ({ itemId, heroIndex }) => {
      const heroMesh = this.streamer.getHeroGroup(heroIndex);
      const kind =
        itemId === 'con_hearth_bread'
          ? 'food'
          : itemId === 'con_spiced_wine'
          ? 'wine'
          : itemId === 'con_elixir_saint'
          ? 'elixir'
          : 'potion';
      characterAnimator.playItemUse(`hero_${heroIndex}`, heroMesh, kind);
    });

    window.addEventListener('keydown', (e) => {
      if (
        gameStore.state.activeModal !== 'none' ||
        gameStore.state.mode === 'party_select' ||
        gameStore.state.mode === 'dialogue'
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.heldKeys.add(k);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.heldKeys.delete(e.key.toLowerCase());
    });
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
      if (regionId === 'valfoix' && trig.includes('valfoix')) return true;
      if ((regionId === 'silver_mines' || regionId === 'dungeon_mines') && trig.includes('silver mines')) return true;
      if (regionId === 'sunken_abbey' && trig.includes('sunken abbey')) return true;
      if (regionId === 'hamlet_switchback' && trig.includes('montaillou')) return true;
      return false;
    });
    if (match && match.lines.length > 0) {
      gameStore.state.seenBanterIds.push(match.id);
      type RawBanterLine = { who?: string; speaker?: string; text: string };
      const lines = match.lines as unknown as RawBanterLine[];
      const first = lines[0];
      const second = lines[1];
      const who1 = first.who ?? first.speaker ?? 'Companion';
      const who2 = second ? second.who ?? second.speaker ?? 'Companion' : '';
      const header = match.title || match.trigger || 'Party Banter';
      const formatted = second
        ? `${who1}: "${first.text}"  —  ${who2}: "${second.text}"`
        : `${who1}: "${first.text}"`;
      eventBus.emit('banter:show', { speaker: header, text: formatted });
    }
  }

  public handleWorldPick(pick: PickedWorldEntity): void {
    if (gameStore.state.mode !== 'exploration') return;

    const party = gameStore.state.party;
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const leader = party[leadIdx] ?? party[0];
    if (!leader) return;

    if (pick.kind === 'ground') {
      this.pendingInteraction = null;
      const clamped = clampDestinationOutsideObstacles(
        this.streamer.activeZone,
        pick.point.x,
        pick.point.z,
        leader.gridX,
        leader.gridZ
      );
      const dest = this.planIndependentPartyPaths(clamped.x, clamped.z);
      if (dest) {
        this.markerMesh.position.set(
          dest.x,
          getZoneHeight(this.streamer.activeZone, dest.x, dest.z) + 0.08,
          dest.z
        );
        this.markerMesh.visible = true;
        this.markerLife = 1.6;
        audioSystem.playSfx('click');
      }
      return;
    }

    const targetInfo = this.getInteractionTarget(pick);
    if (!targetInfo) {
      this.executeInteraction(pick);
      return;
    }

    const { tx, tz, interactRadius } = targetInfo;
    const dist = Math.hypot(leader.gridX - tx, leader.gridZ - tz);
    if (dist <= interactRadius) {
      this.pendingInteraction = null;
      this.clearAllPaths();
      const leadMesh = this.streamer.getHeroGroup(leadIdx);
      if (leadMesh && dist > 0.15) {
        leadMesh.rotation.y = Math.atan2(tx - leader.gridX, tz - leader.gridZ);
      }
      this.executeInteraction(pick);
      return;
    }

    // Walk up cleanly outside the target object before interacting!
    const approach = clampDestinationOutsideObstacles(
      this.streamer.activeZone,
      tx,
      tz,
      leader.gridX,
      leader.gridZ
    );
    const dest = this.planIndependentPartyPaths(approach.x, approach.z);
    if (dest) {
      this.pendingInteraction = { pick, targetX: tx, targetZ: tz, interactRadius };
      this.markerMesh.position.set(
        dest.x,
        getZoneHeight(this.streamer.activeZone, dest.x, dest.z) + 0.08,
        dest.z
      );
      this.markerMesh.visible = true;
      this.markerLife = 1.6;
      audioSystem.playSfx('click');
    } else {
      gameStore.notifyToast('Cannot find a walkable path there.', 'info');
    }
  }

  private getInteractionTarget(
    pick: PickedWorldEntity
  ): { tx: number; tz: number; interactRadius: number } | null {
    if (pick.kind === 'pickup' && pick.pickup) {
      return { tx: pick.pickup.x, tz: pick.pickup.z, interactRadius: 2.5 };
    }
    if (pick.kind === 'npc' && pick.instance) {
      return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 2.7 };
    }
    if (pick.kind === 'chest' && pick.instance) {
      return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 2.8 };
    }
    if (pick.kind === 'hearth' && pick.instance) {
      return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 3.4 };
    }
    if (pick.kind === 'portal') {
      if (pick.portalTargetZone && isInteriorZone(pick.portalTargetZone) && pick.instance) {
        const yaw = pick.instance.yaw || 0;
        const doorX = pick.instance.x + Math.sin(yaw) * 2.8;
        const doorZ = pick.instance.z + Math.cos(yaw) * 2.8;
        return { tx: doorX, tz: doorZ, interactRadius: 3.4 };
      }
      const tx = pick.instance ? pick.instance.x : pick.point.x;
      const tz = pick.instance ? pick.instance.z : pick.point.z;
      return { tx, tz, interactRadius: 4.2 };
    }
    if (pick.kind === 'enemy' && pick.instance) {
      return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 4.5 };
    }
    return null;
  }

  private executeInteraction(pick: PickedWorldEntity): void {
    if (pick.kind === 'pickup' && pick.pickup) {
      const pk = pick.pickup;
      const key = `${this.streamer.activeZone.id}:${pk.id}`;

      if (pk.kind === 'bounty') {
        audioSystem.playSfx('page');
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: 'bounty', regionId: pk.region });
        gameStore.notifyToast('📋 Valfoix Bounty Board read! Side Quests logged in Journal.', 'quest');
        return;
      }

      if (pk.kind === 'brazier') {
        audioSystem.playSfx('hearth');
        gameStore.notifyToast('🔥 You kindle the ancient Crypt Brazier — warm hearth-light fills the nave!', 'quest');
        return;
      }

      if (gameStore.state.collectedPickupKeys.includes(key)) return;
      gameStore.state.collectedPickupKeys.push(key);
      this.streamer.hideCollectedPickup(pk.id);
      const leadIdx = Math.max(0, Math.min(gameStore.state.party.length - 1, gameStore.state.selectedHeroIndex));
      characterAnimator.playItemUse(`hero_${leadIdx}`, this.streamer.getHeroGroup(leadIdx), 'pickup');

      if (pk.kind === 'book' && pk.bookId) {
        const book = getCachedGameData()?.story.books.find((b) => b.id === pk.bookId);
        audioSystem.playSfx('page');
        gameStore.unlockBook(pk.bookId, book?.title ?? pk.label);
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: 'book', regionId: pk.region });
        return;
      }

      if (pk.itemId) {
        const qty = pk.qty ?? 1;
        gameStore.addItem(pk.itemId, qty);
        audioSystem.playSfx('coin');
        const it = ITEM_REGISTRY[pk.itemId];
        gameStore.notifyToast(`Collected ${qty}× ${it?.name ?? pk.label}!`, 'quest');
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: pk.kind, regionId: pk.region });
      }
      return;
    }

    if (pick.kind === 'npc' && pick.instance) {
      if (pick.instanceIndex !== undefined) {
        const npcEntry = this.streamer.getPropEntry(pick.instanceIndex);
        const leadIdx = Math.max(0, Math.min(gameStore.state.party.length - 1, gameStore.state.selectedHeroIndex));
        const leader = gameStore.state.party[leadIdx];
        if (npcEntry && leader) {
          npcEntry.group.rotation.y = Math.atan2(
            leader.gridX - pick.instance.x,
            leader.gridZ - pick.instance.z
          );
        }
        characterAnimator.playOneShot(`ent_${pick.instanceIndex}`, 'Talk');
      }
      const dlg = dialogueSystem.findDialogueForNpc(
        pick.instance.asset,
        pick.instance.label,
        pick.instance.region
      );
      if (dlg) {
        audioSystem.playSfx('click');
        eventBus.emit('dialogue:open', { dialogueId: dlg.id });
      }
      return;
    }

    if (pick.kind === 'enemy' && pick.instance && pick.instanceIndex !== undefined) {
      const nearby = this.streamer.findNearbyEnemies(pick.instance.x, pick.instance.z, 10.5);
      const enemies = nearby.includes(pick.instanceIndex) ? nearby : [pick.instanceIndex, ...nearby];
      const regionId = pick.instance.region || gameStore.state.currentRegionId;

      if (pick.instance.asset === 'enemy_coven_warlock' && !gameStore.state.moralFlags.met_corvin) {
        gameStore.state.moralFlags.met_corvin = 'seen';
        dialogueSystem.queueBossCombatAfterDialogue(enemies.slice(0, 4), regionId);
        eventBus.emit('dialogue:open', { dialogueId: 'dlg_corvin_watchtower' });
        return;
      }
      if (pick.instance.asset === 'enemy_wicker_fiend' && !gameStore.state.moralFlags.met_shepherd) {
        gameStore.state.moralFlags.met_shepherd = 'seen';
        dialogueSystem.queueBossCombatAfterDialogue(enemies.slice(0, 4), regionId);
        eventBus.emit('dialogue:open', { dialogueId: 'dlg_hollow_shepherd' });
        return;
      }

      audioSystem.playSfx('sword');
      eventBus.emit('combat:start', { enemyInstanceIndices: enemies.slice(0, 4), regionId });
      return;
    }

    if (pick.kind === 'hearth' && pick.hearthNumber) {
      if (pick.hearthNumber === 99) {
        const guardians = pick.instance
          ? this.streamer.findNearbyEnemies(pick.instance.x, pick.instance.z, 12.0)
          : [];
        if (guardians.length > 0) {
          gameStore.notifyToast('The Hollow Shepherd guards the Convergence Obelisk! Vanquish it first!', 'combat');
          audioSystem.playSfx('sword');
          eventBus.emit('combat:start', {
            enemyInstanceIndices: guardians.slice(0, 4),
            regionId: 'dungeon_crypt',
          });
        } else {
          gameStore.triggerVictory();
        }
        return;
      }
      if (gameStore.state.cleansedHearths.includes(pick.hearthNumber)) {
        gameStore.notifyToast(`Hearth-Stone #${pick.hearthNumber} already shines pure.`, 'info');
      } else {
        const guardians = pick.instance
          ? this.streamer.findNearbyEnemies(pick.instance.x, pick.instance.z, 8.5)
          : [];
        if (guardians.length > 0) {
          gameStore.notifyToast(
            `Defeat the ${guardians.length} guardian(s) defending Hearth-Stone #${pick.hearthNumber} first!`,
            'combat'
          );
          audioSystem.playSfx('sword');
          eventBus.emit('combat:start', {
            enemyInstanceIndices: guardians.slice(0, 4),
            regionId: pick.instance?.region || gameStore.state.currentRegionId,
          });
          return;
        }
        audioSystem.playSfx('hearth');
        gameStore.cleanseHearth(pick.hearthNumber);
      }
      return;
    }

    if (pick.kind === 'chest' && pick.instanceIndex !== undefined) {
      const key = `${this.streamer.activeZone.id}:${pick.instanceIndex}`;
      if (gameStore.state.openedChestKeys.includes(key)) {
        gameStore.notifyToast('This strongbox has already been emptied.', 'info');
        return;
      }
      gameStore.state.openedChestKeys.push(key);
      const regionKey = pick.instance?.region || gameStore.state.currentRegionId;
      const curated = REGION_CHEST_LOOT[regionKey];
      const gold = curated ? curated.gold : 32 + Math.floor(Math.random() * 22);
      const rewardItemId = curated ? curated.itemId : 'con_rowan_tonic';
      const rewardItem = ITEM_REGISTRY[rewardItemId];
      gameStore.grantXpAndGold(40, gold);
      gameStore.addItem(rewardItemId, 1);
      if (curated?.bonusMat) gameStore.addItem(curated.bonusMat, 1);
      if (curated?.bookId) {
        const book = getCachedGameData()?.story.books.find((b) => b.id === curated.bookId);
        if (book) gameStore.unlockBook(book.id, book.title);
      }
      audioSystem.playSfx('coin');
      gameStore.notifyToast(
        `Looted ${pick.instance?.label || 'Strongbox'}: +${gold}g & ${rewardItem?.name ?? 'Rowan Tonic'}!`,
        'quest'
      );
      return;
    }

    if (pick.kind === 'portal' && pick.portalTargetZone) {
      if (isInteriorZone(pick.portalTargetZone)) {
        const meta = getInteriorMeta(pick.portalTargetZone, this.streamer.worldData);
        audioSystem.playSfx('click');
        gameStore.setZone(pick.portalTargetZone, 7, 9, meta?.parentRegion ?? gameStore.state.currentRegionId);
        gameStore.notifyToast(`🚪 Entered ${meta?.name ?? 'Building'}.`, 'info');
      } else if (pick.portalTargetZone === 'dungeon_mines') {
        audioSystem.playSfx('magic');
        gameStore.setZone('dungeon_mines', 14, 22, 'dungeon_mines');
        gameStore.notifyToast('Descended into the Roman Silver Mines Cavern.', 'info');
      } else if (pick.portalTargetZone === 'dungeon_crypt') {
        if (!gameStore.isCryptUnlocked()) {
          audioSystem.playSfx('click');
          const count = gameStore.state.cleansedHearths.length;
          gameStore.notifyToast(
            `Collapsed dry-stone rubble chokes a cleft behind the Château. Cleanse all 7 Hearth-Stones to break its seal (${count}/7).`,
            'clue'
          );
          return;
        }
        audioSystem.playSfx('magic');
        gameStore.setZone('dungeon_crypt', 14, 22, 'dungeon_crypt');
        gameStore.notifyToast('Entered the Montaillou Sunken Crypt!', 'combat');
      } else {
        audioSystem.playSfx('click');
        if (isInteriorZone(gameStore.state.zone)) {
          const meta = getInteriorMeta(gameStore.state.zone, this.streamer.worldData);
          const fallbackMont = this.streamer.worldData.zones.overworld.poiAnchors?.montaillouSpawn ?? [168, 65];
          const sx = meta ? meta.exitX : fallbackMont[0];
          const sz = meta ? meta.exitZ : fallbackMont[1];
          const reg = meta ? meta.parentRegion : 'montaillou';
          gameStore.setZone('overworld', sx, sz, reg);
          gameStore.notifyToast(`Stepped back outside into ${reg.replace(/_/g, ' ')}.`, 'info');
        } else {
          const anchors = this.streamer.worldData.zones.overworld.poiAnchors;
          const backRegion = gameStore.state.zone === 'dungeon_mines' ? 'silver_mines' : 'montaillou';
          const sx =
            backRegion === 'silver_mines'
              ? anchors?.mineExit[0] ?? 152
              : anchors?.cryptExit[0] ?? 162;
          const sz =
            backRegion === 'silver_mines'
              ? anchors?.mineExit[1] ?? 198
              : anchors?.cryptExit[1] ?? 37;
          gameStore.setZone('overworld', sx, sz, backRegion);
          gameStore.notifyToast('Returned to the Pyrenean surface.', 'info');
        }
      }
    }
  }

  public update(dt: number, timeSec: number): void {
    if (this.aggroCooldown > 0) this.aggroCooldown -= dt;

    if (this.heldKeys.size > 0 && gameStore.state.activeModal === 'none') {
      const cam = this.sceneMgr.camState;
      const panSpeed = 16.0 * dt;
      const sinY = Math.sin(cam.yaw);
      const cosY = Math.cos(cam.yaw);
      let mx = 0;
      let mz = 0;
      if (this.heldKeys.has('w') || this.heldKeys.has('arrowup')) { mx -= sinY; mz -= cosY; }
      if (this.heldKeys.has('s') || this.heldKeys.has('arrowdown')) { mx += sinY; mz += cosY; }
      if (this.heldKeys.has('a') || this.heldKeys.has('arrowleft')) { mx -= cosY; mz += sinY; }
      if (this.heldKeys.has('d') || this.heldKeys.has('arrowright')) { mx += cosY; mz -= sinY; }
      if (mx !== 0 || mz !== 0) {
        const len = Math.hypot(mx, mz) || 1;
        cam.desiredTarget.x += (mx / len) * panSpeed;
        cam.desiredTarget.z += (mz / len) * panSpeed;
      }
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
    const leader = party[leadIdx] ?? party[0];
    const zone = this.streamer.activeZone;

    let anyMoving = false;
    let leaderMoving = false;
    const movingFlags = new Array<boolean>(party.length).fill(false);

    // Step EVERY party member continuously along its own string-pulled path with per-frame moveCircle collision!
    for (let i = 0; i < party.length; i++) {
      const path = this.heroPaths[i];
      const cursor = this.heroCursors[i] ?? 0;
      if (!path || cursor >= path.length) {
        this.heroSpeeds[i] = Math.max(0, (this.heroSpeeds[i] ?? 0) - 18 * dt);
        continue;
      }

      const hero = party[i];
      const target = path[cursor];
      const dx = target.x - hero.gridX;
      const dz = target.z - hero.gridZ;
      const dist = Math.hypot(dx, dz);

      const isFinalWp = cursor === path.length - 1;
      const maxSpeed = i === leadIdx ? 4.35 : 4.25;
      const desiredSpeed = isFinalWp ? Math.min(maxSpeed, Math.max(1.3, dist * 3.8)) : maxSpeed;
      const curSpeed = (this.heroSpeeds[i] ?? 0) + (desiredSpeed - (this.heroSpeeds[i] ?? 0)) * Math.min(1, dt * 11);
      this.heroSpeeds[i] = curSpeed;

      const stepDist = curSpeed * dt;
      let rawX: number;
      let rawZ: number;
      if (dist <= stepDist + 0.02) {
        rawX = target.x;
        rawZ = target.z;
        this.heroCursors[i] = cursor + 1;
      } else {
        rawX = hero.gridX + (dx / dist) * stepDist;
        rawZ = hero.gridZ + (dz / dist) * stepDist;
      }

      // Mandatory continuous collision & water/cliff resolution EVERY frame!
      const resolved = moveCircle(zone, hero.gridX, hero.gridZ, rawX, rawZ, HERO_RADIUS);
      const moved = Math.hypot(resolved.x - hero.gridX, resolved.z - hero.gridZ);

      if (moved < 0.004 && dist > 0.25) {
        // Blocked against a dynamic corner: skip waypoint or stop cleanly without sliding into walls
        this.heroCursors[i] = cursor + 1;
      } else {
        hero.gridX = resolved.x;
        hero.gridZ = resolved.z;
      }

      if (moved > 0.002) {
        anyMoving = true;
        movingFlags[i] = true;
        if (i === leadIdx) leaderMoving = true;
        const heroMesh = this.streamer.getHeroGroup(i);
        if (heroMesh && dist > 0.04) {
          const wantYaw = Math.atan2(dx, dz);
          heroMesh.rotation.y = dampAngle(heroMesh.rotation.y, wantYaw, 13.0, dt);
        }
      }
    }

    // Gentle hero-to-hero separation so companions never overlap each other, ALWAYS validated via moveCircle!
    for (let i = 0; i < party.length; i++) {
      for (let j = i + 1; j < party.length; j++) {
        const a = party[i];
        const b = party[j];
        const dx = b.gridX - a.gridX;
        const dz = b.gridZ - a.gridZ;
        const d = Math.hypot(dx, dz);
        const minSep = 0.88;
        if (d > 0.001 && d < minSep) {
          const push = (minSep - d) * 0.35;
          const ux = dx / d;
          const uz = dz / d;
          if (i !== leadIdx) {
            const ra = moveCircle(zone, a.gridX, a.gridZ, a.gridX - ux * push, a.gridZ - uz * push, HERO_RADIUS);
            a.gridX = ra.x;
            a.gridZ = ra.z;
          }
          if (j !== leadIdx) {
            const rb = moveCircle(zone, b.gridX, b.gridZ, b.gridX + ux * push, b.gridZ + uz * push, HERO_RADIUS);
            b.gridX = rb.x;
            b.gridZ = rb.z;
          }
        }
      }
    }

    if (anyMoving) {
      if (leaderMoving) {
        const ly = getZoneHeight(zone, leader.gridX, leader.gridZ);
        this.sceneMgr.focusPoint(leader.gridX, ly, leader.gridZ, false);
      }

      const reg = this.streamer.findRegionForPoint(leader.gridX, leader.gridZ);
      if (reg && reg.id !== gameStore.state.currentRegionId) {
        gameStore.setRegion(reg.id, reg.name);
      }

      if (this.aggroCooldown <= 0 && gameStore.state.activeModal === 'none') {
        const hasRogue = party.some((h) => h.classId === 'rogue');
        const aggroRad = hasRogue ? 2.1 : 3.4;
        const closeHostiles = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, aggroRad);
        if (closeHostiles.length > 0) {
          this.clearAllPaths();
          this.pendingInteraction = null;
          this.aggroCooldown = 4.0;
          const pack = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, 10.0);
          gameStore.notifyToast('⚔️ Ambushed by nearby hostiles!', 'combat');
          audioSystem.playSfx('sword');
          eventBus.emit('combat:start', {
            enemyInstanceIndices: pack.slice(0, 4),
            regionId: gameStore.state.currentRegionId,
          });
          return;
        }
      }
    }

    if (this.pendingInteraction) {
      const pi = this.pendingInteraction;
      const d = Math.hypot(leader.gridX - pi.targetX, leader.gridZ - pi.targetZ);
      const leadPath = this.heroPaths[leadIdx];
      const leadDone = !leadPath || (this.heroCursors[leadIdx] ?? 0) >= leadPath.length;
      if (d <= pi.interactRadius || (leadDone && d <= pi.interactRadius + 1.5)) {
        this.pendingInteraction = null;
        this.clearAllPaths();
        this.markerMesh.visible = false;
        const leadMesh = this.streamer.getHeroGroup(leadIdx);
        if (leadMesh && d > 0.15) {
          leadMesh.rotation.y = Math.atan2(pi.targetX - leader.gridX, pi.targetZ - leader.gridZ);
        }
        this.executeInteraction(pi.pick);
      } else if (leadDone) {
        this.pendingInteraction = null;
      }
    }

    this.streamer.syncPartyPositions(timeSec);

    for (let idx = 0; idx < party.length; idx++) {
      characterAnimator.setMoving(`hero_${idx}`, movingFlags[idx], 1.0);
    }
  }

  private clearAllPaths(): void {
    this.heroPaths = [];
    this.heroCursors = [];
    this.heroSpeeds = [];
  }

  private placePartySafely(zone: WorldStreamer['activeZone'], anchorX: number, anchorZ: number): GridPoint {
    const party = gameStore.state.party;
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const safeLead = findNearestWalkable(zone, anchorX, anchorZ, 5);
    const leadH = getZoneHeight(zone, safeLead.x, safeLead.z);
    const chosenSlots: GridPoint[] = [safeLead];

    if (party[leadIdx]) {
      party[leadIdx].gridX = safeLead.x;
      party[leadIdx].gridZ = safeLead.z;
    }

    const offsets: Array<[number, number]> = [
      [-1.1, 1.1], [1.1, 1.1], [-1.2, 0], [1.2, 0], [0, 1.25], [0, -1.25],
      [-1.1, -1.1], [1.1, -1.1], [-1.8, 1.2], [1.8, 1.2], [0, 2.0], [0, -2.0],
    ];

    for (let i = 0; i < party.length; i++) {
      if (i === leadIdx) continue;
      let chosen = safeLead;
      for (const [dx, dz] of offsets) {
        const tx = safeLead.x + dx;
        const tz = safeLead.z + dz;
        if (chosenSlots.some((p) => Math.hypot(p.x - tx, p.z - tz) < 0.95)) continue;
        if (!isTileWalkable(zone, tx, tz)) continue;
        const th = getZoneHeight(zone, tx, tz);
        if (Math.abs(th - leadH) > 1.2) continue;
        const check = findPathAStar(zone, safeLead.x, safeLead.z, tx, tz, 160);
        const last = check[check.length - 1];
        if (last && Math.hypot(last.x - tx, last.z - tz) < 0.65) {
          chosen = { x: tx, z: tz };
          chosenSlots.push(chosen);
          break;
        }
      }
      party[i].gridX = chosen.x;
      party[i].gridZ = chosen.z;
    }

    return safeLead;
  }

  /**
   * Computes independent, validated 0.5m string-pulled A* paths for every party member.
   * On narrow bridges & staircases, companions naturally queue cleanly behind the leader on the surface!
   */
  private planIndependentPartyPaths(destX: number, destZ: number): GridPoint | null {
    const party = gameStore.state.party;
    if (party.length === 0) return null;
    const zone = this.streamer.activeZone;
    const zp = getZonePhysics(zone);
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const leadHero = party[leadIdx] ?? party[0];

    const leadStart = zp.isPointWalkable(leadHero.gridX, leadHero.gridZ, HERO_RADIUS * 0.9)
      ? { x: leadHero.gridX, z: leadHero.gridZ }
      : zp.findNearestWalkablePoint(leadHero.gridX, leadHero.gridZ, 3.5);

    const leadPath = findPathAStar(zone, leadStart.x, leadStart.z, destX, destZ, 8500);
    if (leadPath.length === 0) return null;

    const leadDest = leadPath[leadPath.length - 1];
    const leadDestH = zp.groundH(leadDest.x, leadDest.z);

    const prevPt = leadPath.length >= 2 ? leadPath[leadPath.length - 2] : leadStart;
    const dirRawX = leadDest.x - prevPt.x;
    const dirRawZ = leadDest.z - prevPt.z;
    const dirLen = Math.hypot(dirRawX, dirRawZ) || 1;
    const fx = dirRawX / dirLen;
    const fz = dirRawZ / dirLen;
    const rx = -fz;
    const rz = fx;

    const reserved: GridPoint[] = [leadDest];
    const nextPaths: GridPoint[][] = new Array(party.length);
    const nextCursors: number[] = new Array(party.length).fill(0);
    nextPaths[leadIdx] = leadPath;

    let compSlotNum = 0;
    for (let i = 0; i < party.length; i++) {
      if (i === leadIdx) continue;
      const comp = party[i];
      const sideSign = compSlotNum % 2 === 0 ? -1 : 1;
      compSlotNum++;

      const compStart = zp.isPointWalkable(comp.gridX, comp.gridZ, HERO_RADIUS * 0.9)
        ? { x: comp.gridX, z: comp.gridZ }
        : zp.findNearestWalkablePoint(comp.gridX, comp.gridZ, 3.5);

      const idealX = leadDest.x - fx * 1.25 + rx * sideSign * 1.1;
      const idealZ = leadDest.z - fz * 1.25 + rz * sideSign * 1.1;
      const candidates: Array<{ x: number; z: number; score: number }> = [];

      // Sample clean 0.5m formation grid around leadDest
      for (let dz = -3.0; dz <= 3.0; dz += 0.5) {
        for (let dx = -3.0; dx <= 3.0; dx += 0.5) {
          const distDest = Math.hypot(dx, dz);
          if (distDest < 1.0 || distDest > 3.2) continue;
          const tx = leadDest.x + dx;
          const tz = leadDest.z + dz;
          if (reserved.some((p) => Math.hypot(p.x - tx, p.z - tz) < 0.95)) continue;
          if (!zp.isPointWalkable(tx, tz, HERO_NAV_RADIUS)) continue;
          const th = zp.groundH(tx, tz);
          if (Math.abs(th - leadDestH) > 1.25) continue;
          const distIdeal = Math.hypot(tx - idealX, tz - idealZ);
          candidates.push({ x: tx, z: tz, score: distIdeal + distDest * 0.32 });
        }
      }
      candidates.sort((a, b) => a.score - b.score);

      let chosenPath: GridPoint[] = [];
      for (const c of candidates.slice(0, 14)) {
        const localCheck = findPathAStar(zone, leadDest.x, leadDest.z, c.x, c.z, 200);
        const lbLast = localCheck[localCheck.length - 1];
        if (!lbLast || Math.hypot(lbLast.x - c.x, lbLast.z - c.z) > 0.65) continue;

        const cPath = findPathAStar(zone, compStart.x, compStart.z, c.x, c.z, 8500);
        const cLast = cPath[cPath.length - 1];
        if (cPath.length > 0 && cLast && Math.hypot(cLast.x - c.x, cLast.z - c.z) <= 0.85) {
          chosenPath = cPath;
          reserved.push(cLast);
          break;
        }
      }

      if (chosenPath.length === 0) {
        const joinPath = findPathAStar(zone, compStart.x, compStart.z, leadStart.x, leadStart.z, 6500);
        const trailPt = { x: leadDest.x - fx * (1.1 * compSlotNum), z: leadDest.z - fz * (1.1 * compSlotNum) };
        if (zp.isPointWalkable(trailPt.x, trailPt.z, HERO_NAV_RADIUS)) {
          chosenPath = [...joinPath, ...leadPath.slice(0, -1), trailPt];
        } else {
          chosenPath = [...joinPath, ...leadPath.slice(0, Math.max(1, leadPath.length - 1))];
        }
      }

      nextPaths[i] = chosenPath;
    }

    this.heroPaths = nextPaths;
    this.heroCursors = nextCursors;
    return leadDest;
  }
}
