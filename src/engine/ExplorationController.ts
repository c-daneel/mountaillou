import * as THREE from 'three';
import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import { ITEM_REGISTRY, REGION_CHEST_LOOT } from '../data/items';
import { audioSystem } from '../systems/AudioSystem';
import { dialogueSystem } from '../systems/DialogueSystem';
import { findPathAStar, getZoneHeight, type GridPoint } from './Pathfinding';
import type { SceneManager } from './SceneManager';
import type { PickedWorldEntity, WorldStreamer } from './WorldStreamer';

export class ExplorationController {
  private readonly sceneMgr: SceneManager;
  private readonly streamer: WorldStreamer;

  private currentPath: GridPoint[] = [];
  private pathCursor = 0;
  private markerMesh: THREE.Mesh;
  private markerLife = 0;
  private walkPhase = 0;
  private heldKeys = new Set<string>();
  private aggroCooldown = 0;

  constructor(sceneMgr: SceneManager, streamer: WorldStreamer) {
    this.sceneMgr = sceneMgr;
    this.streamer = streamer;

    const squareFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2),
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
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.04, 0.96)),
      new THREE.LineBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.95 })
    );
    squareFill.add(squareFrame);
    this.markerMesh = squareFill;
    this.markerMesh.visible = false;
    this.sceneMgr.scene.add(this.markerMesh);

    eventBus.on('zone:changed', ({ zone, spawnX, spawnZ, regionId }) => {
      this.currentPath = [];
      this.aggroCooldown = 2.0;
      this.streamer.loadZone(zone);
      this.streamer.rebuildPartyMiniatures();
      const y = getZoneHeight(this.streamer.activeZone, spawnX, spawnZ);
      this.sceneMgr.focusPoint(spawnX, y, spawnZ, true);
      if (regionId) {
        const reg = this.streamer.worldData.regions.find((r) => r.id === regionId);
        if (reg) gameStore.setRegion(reg.id, reg.name);
      }
    });

    eventBus.on('party:teleported', ({ x, z }) => {
      this.currentPath = [];
      this.aggroCooldown = 2.0;
      const offsets: Array<[number, number]> = [
        [0, 0],
        [-1.3, 1.1],
        [1.3, 1.1],
      ];
      gameStore.state.party.forEach((h, i) => {
        h.gridX = x + (offsets[i]?.[0] ?? 0);
        h.gridZ = z + (offsets[i]?.[1] ?? 0);
      });
      const y = getZoneHeight(this.streamer.activeZone, x, z);
      this.sceneMgr.focusPoint(x, y, z, false);
      const reg = this.streamer.findRegionForPoint(x, z);
      gameStore.setRegion(reg.id, reg.name);
      gameStore.emitChange();
    });

    eventBus.on('camera:focusHero', () => {
      const leader = gameStore.state.party[gameStore.state.selectedHeroIndex] ?? gameStore.state.party[0];
      if (!leader) return;
      const y = getZoneHeight(this.streamer.activeZone, leader.gridX, leader.gridZ);
      this.sceneMgr.focusPoint(leader.gridX, y, leader.gridZ, false);
    });

    // Trigger atmospheric companion banter from story_data.json when entering milestone regions!
    eventBus.on('region:changed', ({ regionId }) => {
      this.tryTriggerContextualBanter(regionId);
    });

    // Smooth WASD / Arrow / Q-E desktop camera controls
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
      const summaryLine = match.lines.slice(0, 2).map((l) => `${l.speaker}: "${l.text}"`).join('  —  ');
      eventBus.emit('banter:show', { speaker: match.title, text: summaryLine });
    }
  }

  public handleWorldPick(pick: PickedWorldEntity): void {
    if (gameStore.state.mode !== 'exploration') return;

    const leader = gameStore.state.party[0];
    if (!leader) return;

    // 0. Physical Interactive World Pickups (Lore Books, Ore, Herbs, Cask, Bounty Board, Crypt Braziers!)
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

    if (pick.kind === 'ground') {
      const path = findPathAStar(
        this.streamer.activeZone,
        leader.gridX,
        leader.gridZ,
        pick.point.x,
        pick.point.z
      );
      if (path.length > 0) {
        this.currentPath = path;
        this.pathCursor = 0;
        const last = path[path.length - 1];
        this.markerMesh.position.set(
          last.x,
          getZoneHeight(this.streamer.activeZone, last.x, last.z) + 0.1,
          last.z
        );
        this.markerMesh.visible = true;
        this.markerLife = 1.6;
        audioSystem.playSfx('click');
      }
      return;
    }

    if (pick.kind === 'npc' && pick.instance) {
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

      // Pre-Boss Showdown Dialogues for Master Corvin & The Hollow Shepherd!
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
        // Sunken Crypt Seventh-Hearth Convergence Obelisk!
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
        // Lightweight ley-line recolor without destroying & re-streaming the entire zone!
        this.streamer.refreshLeyLines();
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
      audioSystem.playSfx('magic');
      if (pick.portalTargetZone === 'dungeon_mines') {
        gameStore.setZone('dungeon_mines', 14, 22, 'dungeon_mines');
        gameStore.notifyToast('Descended into the Roman Silver Mines Cavern.', 'info');
      } else if (pick.portalTargetZone === 'dungeon_crypt') {
        gameStore.setZone('dungeon_crypt', 14, 22, 'dungeon_crypt');
        gameStore.notifyToast('Entered the Montaillou Sunken Crypt!', 'combat');
      } else {
        const backRegion = gameStore.state.zone === 'dungeon_mines' ? 'silver_mines' : 'montaillou';
        const sx = backRegion === 'silver_mines' ? 152 : 96;
        const sz = backRegion === 'silver_mines' ? 152 : 34;
        gameStore.setZone('overworld', sx, sz, backRegion);
        gameStore.notifyToast('Returned to the Pyrenean surface.', 'info');
      }
    }
  }

  public update(dt: number, timeSec: number): void {
    if (this.aggroCooldown > 0) this.aggroCooldown -= dt;

    // Keyboard camera pan & rotation (WASD / Arrows / Q-E)
    if (this.heldKeys.size > 0 && gameStore.state.activeModal === 'none') {
      const cam = this.sceneMgr.camState;
      const panSpeed = 16.0 * dt;
      const sinY = Math.sin(cam.yaw);
      const cosY = Math.cos(cam.yaw);
      let mx = 0, mz = 0;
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
      this.markerMesh.scale.setScalar(0.9 + Math.sin(timeSec * 8) * 0.12);
      if (this.markerLife <= 0) this.markerMesh.visible = false;
    }

    if (gameStore.state.mode !== 'exploration') return;

    const party = gameStore.state.party;
    const leader = party[0];
    if (!leader) return;

    // Move leader along active A* path
    if (this.pathCursor < this.currentPath.length) {
      const target = this.currentPath[this.pathCursor];
      const dx = target.x - leader.gridX;
      const dz = target.z - leader.gridZ;
      const dist = Math.hypot(dx, dz);
      const speed = 6.2;

      if (dist <= speed * dt) {
        leader.gridX = target.x;
        leader.gridZ = target.z;
        this.pathCursor++;
      } else {
        leader.gridX += (dx / dist) * speed * dt;
        leader.gridZ += (dz / dist) * speed * dt;
        const leaderMesh = this.streamer.getHeroGroup(0);
        if (leaderMesh) leaderMesh.rotation.y = Math.atan2(dx, dz);
      }

      this.walkPhase += dt * 12;

      const followOffsets = [
        { dx: -1.35, dz: 1.15 },
        { dx: 1.35, dz: 1.15 },
      ];
      for (let i = 1; i < party.length; i++) {
        const comp = party[i];
        const off = followOffsets[i - 1] ?? { dx: 0, dz: 1.5 };
        const tx = leader.gridX + off.dx;
        const tz = leader.gridZ + off.dz;
        const cdx = tx - comp.gridX;
        const cdz = tz - comp.gridZ;
        const cdist = Math.hypot(cdx, cdz);
        if (cdist > 0.15) {
          const step = Math.min(cdist, speed * 0.96 * dt);
          comp.gridX += (cdx / cdist) * step;
          comp.gridZ += (cdz / cdist) * step;
          const compMesh = this.streamer.getHeroGroup(i);
          if (compMesh) compMesh.rotation.y = Math.atan2(cdx, cdz);
        }
      }

      const ly = getZoneHeight(this.streamer.activeZone, leader.gridX, leader.gridZ);
      this.sceneMgr.focusPoint(leader.gridX, ly, leader.gridZ, false);

      const reg = this.streamer.findRegionForPoint(leader.gridX, leader.gridZ);
      if (reg && reg.id !== gameStore.state.currentRegionId) {
        gameStore.setRegion(reg.id, reg.name);
      }

      // Auto-Aggro Radius when walking right into hostile packs (Corinne Rogue shrinks radius via Stealth!)
      if (this.aggroCooldown <= 0 && gameStore.state.activeModal === 'none') {
        const hasRogue = party.some((h) => h.classId === 'rogue');
        const aggroRad = hasRogue ? 2.1 : 3.4;
        const closeHostiles = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, aggroRad);
        if (closeHostiles.length > 0) {
          this.currentPath = [];
          this.aggroCooldown = 4.0;
          const pack = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, 10.0);
          gameStore.notifyToast('⚔️ Ambushed by nearby hostiles!', 'combat');
          audioSystem.playSfx('sword');
          eventBus.emit('combat:start', {
            enemyInstanceIndices: pack.slice(0, 4),
            regionId: gameStore.state.currentRegionId,
          });
        }
      }
    }

    this.streamer.syncPartyPositions(timeSec);

    if (this.pathCursor < this.currentPath.length) {
      party.forEach((_, idx) => {
        const g = this.streamer.getHeroGroup(idx);
        if (g) {
          g.position.y += Math.abs(Math.sin(this.walkPhase + idx * 1.1)) * 0.16;
        }
      });
    }
  }
}
