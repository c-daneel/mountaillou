import * as THREE from 'three';
import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore, resolveDungeonEntranceExit } from '../core/gameState';
import { trBanter } from '../core/i18n';
import type { HeroState } from '../core/types';
import { getActiveHeroAbilities } from '../data/classes';
import { ITEM_REGISTRY, REGION_CHEST_LOOT } from '../data/items';
import { POI_META } from '../data/poiMechanics';
import { isNightCurfew } from '../data/professions';
import { DUNGEON_PARENT_REGION, getRegionConfig, isDungeonZone } from '../data/regions';
import { audioSystem } from '../systems/AudioSystem';
import { dialogueSystem } from '../systems/DialogueSystem';
import { questSystem } from '../systems/QuestSystem';
import { getZonePhysics } from '../world/WorldPhysics';
import { characterAnimator } from './CharacterAnimator';
import { getInteriorMeta, isInteriorZone } from './InteriorZones';
import { livingWorld } from './LivingWorldSystem';
import { checkLineOfSight, clampDestinationOutsideObstacles, findNearestWalkable, findPathAStar, getZoneHeight, isTileWalkable, type GridPoint } from './Pathfinding';
import type { SceneManager } from './SceneManager';
import { createTerrainTileOutlineMesh, updateTerrainTileOutline, type BenchSeatTarget, type PickedWorldEntity, type WorldStreamer } from './WorldStreamer';
interface PendingInteraction { pick: PickedWorldEntity; targetX: number; targetZ: number; interactRadius: number; plannedTargetX?: number; plannedTargetZ?: number; repathCooldown?: number; }
const MAX_PATH_PTS = 768, PARTY_RUN_SPEED = 4.3, PAN_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const SPAWN_OFFSETS: Array<[number, number]> = [[-1, 1], [1, 1], [-1, 0], [1, 0], [0, 1], [0, -1], [-1, -1], [1, -1], [-2, 1], [2, 1], [0, 2], [0, -2], [-2, 0], [2, 0]];
function dampAngle(cur: number, target: number, lambda: number, dt: number): number {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * (1 - Math.exp(-lambda * dt));
}
export class ExplorationController {
  private readonly sceneMgr: SceneManager; private readonly streamer: WorldStreamer;
  private heroPaths: GridPoint[][] = []; private heroCursors: number[] = []; private pendingInteraction: PendingInteraction | null = null;
  private markerMesh: THREE.Mesh; private pathMesh: THREE.Mesh; private markerDest: GridPoint | null = null; private markerLife = 0;
  private lastPathRef: GridPoint[] | null = null; private lastPathCur = -1; private lastPathDestX = NaN; private lastPathDestZ = NaN; private lastPathX = NaN; private lastPathZ = NaN;
  private savedOverworldCam: { dist: number; yaw: number; pitch: number } | null = null;
  private heldKeys = new Set<string>(); private aggroCooldown = 0; private followingMove = false;
  constructor(sceneMgr: SceneManager, streamer: WorldStreamer) {
    this.sceneMgr = sceneMgr; this.streamer = streamer;
    this.sceneMgr.onManualPan = () => { this.followingMove = false; };
    this.markerMesh = createTerrainTileOutlineMesh(0xfde68a, 0.95); this.markerMesh.renderOrder = 19;
    const pGeo = new THREE.BufferGeometry(), pIdx = new Uint16Array((MAX_PATH_PTS - 1) * 6);
    for (let i = 0; i < MAX_PATH_PTS - 1; i++) { const a = i * 2, o = i * 6; pIdx[o] = a; pIdx[o + 1] = a + 2; pIdx[o + 2] = a + 1; pIdx[o + 3] = a + 1; pIdx[o + 4] = a + 2; pIdx[o + 5] = a + 3; }
    pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PATH_PTS * 6), 3)); pGeo.setIndex(new THREE.BufferAttribute(pIdx, 1)); pGeo.setDrawRange(0, 0);
    this.pathMesh = new THREE.Mesh(pGeo, new THREE.MeshBasicMaterial({ color: 0xfde68a, side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.pathMesh.visible = false; this.pathMesh.frustumCulled = false; this.pathMesh.renderOrder = 18;
    this.sceneMgr.scene.add(this.markerMesh, this.pathMesh);
    eventBus.on('combat:start', () => { this.pendingInteraction = null; this.clearAllPaths(true); this.streamer.clearAllSeatedHeroes(); });
    eventBus.on('time:changed', ({ hours }) => this.sceneMgr.syncTimeOfDay(hours));
    this.sceneMgr.syncTimeOfDay(gameStore.state.timeOfDayHours);
    eventBus.on('loot:emptied', ({ container }) => { if (container.pickupId) this.streamer.hideCollectedPickup(container.pickupId); });
    eventBus.on('mode:changed', ({ mode }) => { if (mode !== 'dialogue') livingWorld.setDialogueNpc(null); });
    eventBus.on('zone:changed', ({ zone, spawnX, spawnZ, regionId }) => {
      this.streamer.clearAllSeatedHeroes();
      if (this.streamer.activeZone?.id === 'overworld' && zone !== 'overworld') {
        const cs = this.sceneMgr.camState; this.savedOverworldCam = { dist: cs.desiredDist, yaw: cs.desiredYaw, pitch: cs.desiredPitch };
      }
      this.clearAllPaths(); this.pendingInteraction = null; this.aggroCooldown = 2.0; this.followingMove = false;
      this.streamer.loadZone(zone, spawnX, spawnZ, true);
      const zData = this.streamer.activeZone, placed = this.placePartySafely(zData, spawnX, spawnZ), cs = this.sceneMgr.camState;
      this.streamer.syncPartyForZoneChange();
      if (isInteriorZone(zone)) {
        const baseDist = getInteriorMeta(zone, this.streamer.worldData)?.camDist ?? 13.4;
        const focusZ = baseDist < 12.2 ? 8.0 : baseDist > 14.0 ? 6.6 : 7.3;
        cs.desiredDist = window.innerWidth < 768 ? baseDist + 2.6 : baseDist; cs.desiredYaw = 0; cs.desiredPitch = 0.62;
        this.sceneMgr.focusPoint(7.0, 0.7, focusZ, true); this.streamer.forceStreamNow(7.0, focusZ, cs.dist);
      } else {
        if (zone === 'overworld' && this.savedOverworldCam) { cs.desiredDist = this.savedOverworldCam.dist; cs.desiredYaw = this.savedOverworldCam.yaw; cs.desiredPitch = this.savedOverworldCam.pitch; this.savedOverworldCam = null; }
        else if (gameStore.state.settings.streetView) { cs.desiredDist = Math.min(cs.desiredDist, 9.5); cs.desiredPitch = 0.24; }
        else if (cs.desiredPitch > 0.58) { cs.desiredDist = 24; cs.desiredPitch = 0.46; }
        this.sceneMgr.focusPoint(placed.x, getZoneHeight(zData, placed.x, placed.z), placed.z, true); this.streamer.forceStreamNow(placed.x, placed.z, cs.dist);
      }
      if (regionId) { const reg = this.streamer.worldData.regions.find((r) => r.id === regionId); if (reg) gameStore.setRegion(reg.id, reg.name); }
    });
    eventBus.on('party:teleported', ({ x, z }) => {
      this.clearAllPaths(); this.pendingInteraction = null; this.aggroCooldown = 2.0; this.followingMove = false; this.streamer.clearAllSeatedHeroes();
      const zData = this.streamer.activeZone, placed = this.placePartySafely(zData, x, z);
      this.streamer.syncPartyForZoneChange(); this.sceneMgr.focusPoint(placed.x, getZoneHeight(zData, placed.x, placed.z), placed.z, true);
      this.streamer.forceStreamNow(placed.x, placed.z, this.sceneMgr.camState.dist);
      const reg = this.streamer.findRegionForPoint(placed.x, placed.z); gameStore.setRegion(reg.id, reg.name); gameStore.emitChange();
    });
    eventBus.on('camera:focusHero', () => {
      const leader = gameStore.state.party[gameStore.state.selectedHeroIndex] ?? gameStore.state.party[0];
      this.followingMove = gameStore.state.settings.cameraFollowOnMove;
      if (leader) this.sceneMgr.focusPoint(leader.gridX, getZoneHeight(this.streamer.activeZone, leader.gridX, leader.gridZ), leader.gridZ, false);
    });
    eventBus.on('world:settingsChanged', () => { if (!gameStore.state.settings.cameraFollowOnMove) this.followingMove = false; this.syncPathVisual(); });
    eventBus.on('region:changed', ({ regionId }) => this.tryTriggerContextualBanter(regionId));
    eventBus.on('item:used', ({ itemId, heroIndex }) => {
      const kind = itemId === 'con_hearth_bread' ? 'food' : itemId === 'con_spiced_wine' ? 'wine' : itemId === 'con_elixir_saint' ? 'elixir' : 'potion';
      characterAnimator.playItemUse(`hero_${heroIndex}`, this.streamer.getHeroGroup(heroIndex), kind);
    });
    eventBus.on('well:action', ({ actionId, heroIndex, well }) => {
      const h = gameStore.state.party[heroIndex], hm = this.streamer.getHeroGroup(heroIndex);
      if (h && hm) hm.rotation.y = Math.atan2(well.x - h.gridX, well.z - h.gridZ);
      if (actionId === 'drink') audioSystem.playSfx('heal');
      characterAnimator.playItemUse(`hero_${heroIndex}`, hm, actionId === 'drink' ? 'water' : 'pickup');
    });
    window.addEventListener('keydown', (e) => {
      if (gameStore.isWorldInputBlocked() || (e.target as HTMLElement | null)?.matches?.('input,textarea,select')) return;
      const k = e.key.toLowerCase(); if (PAN_KEYS.has(k)) { if (k.startsWith('arrow')) e.preventDefault(); this.heldKeys.add(k); }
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
      return (regionId === 'valfoix' && trig.includes('valfoix')) || ((regionId === 'silver_mines' || regionId === 'dungeon_mines') && trig.includes('silver mines'))
        || ((regionId === 'sunken_abbey' || regionId === 'dungeon_abbey_crypt') && trig.includes('sunken abbey')) || (regionId === 'hamlet_switchback' && trig.includes('montaillou'));
    });
    if (!match || match.lines.length === 0) return;
    gameStore.state.seenBanterIds.push(match.id);
    const locMatch = trBanter(match), lines = locMatch.lines as unknown as Array<{ who?: string; speaker?: string; text: string }>, w1 = lines[0].who ?? lines[0].speaker ?? 'Companion';
    const text = lines[1] ? `${w1}: "${lines[0].text}"  —  ${lines[1].who ?? lines[1].speaker ?? 'Companion'}: "${lines[1].text}"` : `${w1}: "${lines[0].text}"`;
    eventBus.emit('banter:show', { speaker: locMatch.title || match.trigger || 'Party Banter', text });
  }
  private showMarker(dest: GridPoint): void {
    updateTerrainTileOutline(this.markerMesh, this.streamer.activeZone, dest.x, dest.z, 0.485, 0.072);
    this.markerMesh.visible = true; this.markerLife = 0.45; this.markerDest = { x: dest.x, z: dest.z };
    this.syncPathVisual();
  }
  private syncPathVisual(): void {
    const party = gameStore.state.party, leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const leader = party[leadIdx], lPath = this.heroPaths[leadIdx], lCur = this.heroCursors[leadIdx] ?? 0, zone = this.streamer.activeZone;
    if (!gameStore.state.settings.showMovementPath || gameStore.state.mode !== 'exploration' || !leader || !zone || !lPath || lCur >= lPath.length) { this.pathMesh.visible = false; this.lastPathRef = null; return; }
    const dest = lPath[lPath.length - 1];
    if (this.pathMesh.visible && this.lastPathRef === lPath && this.lastPathCur === lCur && this.lastPathDestX === dest.x && this.lastPathDestZ === dest.z && Math.hypot(leader.gridX - this.lastPathX, leader.gridZ - this.lastPathZ) < 0.08) return;
    if (!this.markerDest || this.markerDest.x !== dest.x || this.markerDest.z !== dest.z) {
      updateTerrainTileOutline(this.markerMesh, zone, dest.x, dest.z, 0.485, 0.072); this.markerDest = { x: dest.x, z: dest.z };
    }
    const raw: Array<[number, number]> = [[leader.gridX, leader.gridZ]];
    for (let k = lCur; k < lPath.length; k++) { const pr = raw[raw.length - 1]; if (Math.hypot(lPath[k].x - pr[0], lPath[k].z - pr[1]) > 0.04) raw.push([lPath[k].x, lPath[k].z]); }
    while (raw.length >= 2) {
      const pr = raw[raw.length - 2], cheb = Math.max(Math.abs(pr[0] - dest.x), Math.abs(pr[1] - dest.z));
      if (cheb <= 0.45) { raw.pop(); continue; }
      const cur = raw[raw.length - 1];
      if (Math.max(Math.abs(cur[0] - dest.x), Math.abs(cur[1] - dest.z)) < 0.45) {
        const t = 1 - 0.45 / cheb; raw[raw.length - 1] = [pr[0] + (cur[0] - pr[0]) * t, pr[1] + (cur[1] - pr[1]) * t];
      }
      break;
    }
    let trim = 0.22;
    while (raw.length >= 2 && trim > 0) {
      const dx = raw[1][0] - raw[0][0], dz = raw[1][1] - raw[0][1], seg = Math.hypot(dx, dz);
      if (seg <= trim + 0.01) { trim -= seg; raw.shift(); } else { raw[0] = [raw[0][0] + (dx / seg) * trim, raw[0][1] + (dz / seg) * trim]; trim = 0; }
    }
    if (raw.length < 2) { this.pathMesh.visible = false; return; }
    const poly: Array<[number, number]> = [raw[0]];
    for (let i = 1; i < raw.length - 1; i++) {
      const a = raw[i - 1], b = raw[i], c = raw[i + 1], l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const u1x = (b[0] - a[0]) / (l1 || 1), u1z = (b[1] - a[1]) / (l1 || 1), u2x = (c[0] - b[0]) / (l2 || 1), u2z = (c[1] - b[1]) / (l2 || 1);
      const ch = u1x * u2x + u1z * u2z < 0.99 ? Math.min(0.22, l1 * 0.35, l2 * 0.35) : 0;
      if (ch > 0.02) poly.push([b[0] - u1x * ch, b[1] - u1z * ch], [b[0] + u2x * ch, b[1] + u2z * ch]); else poly.push(b);
    }
    poly.push(raw[raw.length - 1]);
    let totalLen = 0;
    for (let i = 1; i < poly.length; i++) totalLen += Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
    if (totalLen < 0.08) { this.pathMesh.visible = false; return; }
    const stepLen = Math.max(0.25, totalLen / (MAX_PATH_PTS - 24)), pts: Array<[number, number]> = [poly[0]];
    for (let i = 1; i < poly.length && pts.length < MAX_PATH_PTS; i++) {
      const a = poly[i - 1], b = poly[i], steps = Math.max(1, Math.min(MAX_PATH_PTS - pts.length, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / stepLen)));
      for (let s = 1; s <= steps; s++) pts.push([a[0] + (b[0] - a[0]) * (s / steps), a[1] + (b[1] - a[1]) * (s / steps)]);
    }
    if (pts.length < 2) { this.pathMesh.visible = false; return; }
    const pa = this.pathMesh.geometry.getAttribute('position') as THREE.BufferAttribute, isInt = isInteriorZone(zone.id), hw = 0.046;
    const yAt = (x: number, z: number) => (isInt ? 0.020 : getZoneHeight(zone, x, z) + 0.066);
    for (let k = 0; k < pts.length; k++) {
      const p0 = pts[Math.max(0, k - 1)], p1 = pts[Math.min(pts.length - 1, k + 1)], dx = p1[0] - p0[0], dz = p1[1] - p0[1], len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * hw, nz = (dx / len) * hw, lx = pts[k][0] - nx, lz = pts[k][1] - nz, rx = pts[k][0] + nx, rz = pts[k][1] + nz;
      pa.setXYZ(k * 2, lx, yAt(lx, lz), lz); pa.setXYZ(k * 2 + 1, rx, yAt(rx, rz), rz);
    }
    pa.needsUpdate = true; this.pathMesh.geometry.setDrawRange(0, (pts.length - 1) * 6); this.pathMesh.visible = true;
    this.lastPathRef = lPath; this.lastPathCur = lCur; this.lastPathDestX = dest.x; this.lastPathDestZ = dest.z; this.lastPathX = leader.gridX; this.lastPathZ = leader.gridZ;
  }
  private findApproachTile(tx: number, tz: number, fromX: number, fromZ: number, interactRadius: number, avoidCenter: boolean): GridPoint {
    const zone = this.streamer.activeZone, cx = Math.round(tx), cz = Math.round(tz), r = Math.ceil(interactRadius), targetY = getZoneHeight(zone, tx, tz);
    let best: GridPoint | null = null, bestScore = Infinity;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const gx = cx + dx, gz = cz + dz, dTarget = Math.hypot(gx - tx, gz - tz);
      if (dTarget > interactRadius - 0.1 || (avoidCenter && dTarget < 0.95) || !isTileWalkable(zone, gx, gz) || Math.abs(getZoneHeight(zone, gx, gz) - targetY) > 1.85) continue;
      const score = Math.hypot(gx - fromX, gz - fromZ) * 0.35 + Math.abs(dTarget - (avoidCenter ? 1.3 : 0.4));
      if (score < bestScore) { bestScore = score; best = { x: gx, z: gz }; }
    }
    return best ?? clampDestinationOutsideObstacles(zone, cx, cz, Math.round(fromX), Math.round(fromZ));
  }
  private standHeroUp(idx: number): void {
    if (!this.streamer.getHeroSeat(idx)) return;
    const h = gameStore.state.party[idx], zone = this.streamer.activeZone;
    if (h && zone) { const rx = Math.round(h.gridX), rz = Math.round(h.gridZ), pt = isTileWalkable(zone, rx, rz) ? { x: rx, z: rz } : findNearestWalkable(zone, rx, rz, 3); h.gridX = pt.x; h.gridZ = pt.z; }
    this.streamer.setHeroSeated(idx, null);
  }
  private findBenchApproachTile(seat: BenchSeatTarget, heroIdx: number): GridPoint {
    const zone = this.streamer.activeZone, px = seat.seatX + Math.sin(seat.seatYaw) * 0.9, pz = seat.seatZ + Math.cos(seat.seatYaw) * 0.9;
    const cx = Math.round(seat.seatX), cz = Math.round(seat.seatZ), occ = new Set(gameStore.state.party.map((h, i) => (i !== heroIdx && !this.streamer.getHeroSeat(i) ? `${Math.round(h.gridX)},${Math.round(h.gridZ)}` : '')));
    let best: GridPoint | null = null, bestScore = Infinity;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const gx = cx + dx, gz = cz + dz, dSeat = Math.hypot(gx - seat.seatX, gz - seat.seatZ);
      if (dSeat > 2.45 || !isTileWalkable(zone, gx, gz) || Math.abs(getZoneHeight(zone, gx, gz) - seat.groundY) > 1.2) continue;
      const sc = Math.hypot(gx - px, gz - pz) + (occ.has(`${gx},${gz}`) ? 1.5 : 0);
      if (sc < bestScore) { bestScore = sc; best = { x: gx, z: gz }; }
    }
    return best ?? findNearestWalkable(zone, Math.round(px), Math.round(pz), 3);
  }
  private planSingleHeroPath(heroIdx: number, destX: number, destZ: number): GridPoint | null {
    const h = gameStore.state.party[heroIdx], zone = this.streamer.activeZone;
    if (!h || !zone) return null;
    const rx = Math.round(h.gridX), rz = Math.round(h.gridZ), walkHere = isTileWalkable(zone, rx, rz), st = walkHere ? { x: rx, z: rz } : findNearestWalkable(zone, rx, rz, 4);
    if (!walkHere) { h.gridX = st.x; h.gridZ = st.z; }
    const path = findPathAStar(zone, st.x, st.z, Math.round(destX), Math.round(destZ), 12000);
    if (path.length === 0) return null;
    while (this.heroPaths.length < gameStore.state.party.length) { this.heroPaths.push([]); this.heroCursors.push(0); }
    this.heroPaths[heroIdx] = path; this.heroCursors[heroIdx] = 0;
    return path[path.length - 1];
  }
  public handleWorldPick(pick: PickedWorldEntity): void {
    if (gameStore.state.mode !== 'exploration') return;
    const party = gameStore.state.party;
    const leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const leader = party[leadIdx] ?? party[0];
    if (!leader) return;
    if (pick.kind === 'hero' && pick.heroIndex !== undefined && party[pick.heroIndex]) {
      if (pick.heroIndex === gameStore.state.selectedHeroIndex && this.streamer.getHeroSeat(leadIdx)) {
        this.standHeroUp(leadIdx); gameStore.notifyToast(`${leader.name} stands up.`, 'info'); return;
      }
      if (pick.heroIndex !== gameStore.state.selectedHeroIndex) { gameStore.selectHero(pick.heroIndex); gameStore.notifyToast(`${party[pick.heroIndex].name} selected.`, 'info'); }
      return;
    }
    if (pick.kind === 'bench' && pick.bench) {
      const seat = pick.bench;
      this.pendingInteraction = null;
      if (this.streamer.getHeroSeat(leadIdx)?.seatKey === seat.seatKey) { this.standHeroUp(leadIdx); gameStore.notifyToast(`${leader.name} stands up.`, 'info'); return; }
      if (this.streamer.getHeroSeat(leadIdx)) this.standHeroUp(leadIdx);
      const approach = this.findBenchApproachTile(seat, leadIdx);
      if (Math.hypot(leader.gridX - seat.seatX, leader.gridZ - seat.seatZ) <= 2.45 && Math.hypot(leader.gridX - approach.x, leader.gridZ - approach.z) <= 1.65) {
        if (this.heroPaths[leadIdx]) { this.heroPaths[leadIdx] = []; this.heroCursors[leadIdx] = 0; }
        leader.gridX = approach.x; leader.gridZ = approach.z;
        this.executeInteraction(pick); return;
      }
      const dest = this.planSingleHeroPath(leadIdx, approach.x, approach.z);
      if (dest) { this.followingMove = gameStore.state.settings.cameraFollowOnMove; this.pendingInteraction = { pick, targetX: seat.seatX, targetZ: seat.seatZ, interactRadius: 2.5 }; this.showMarker(dest); }
      else gameStore.notifyToast('Cannot find a walkable path to that bench.', 'info');
      return;
    }
    if (pick.kind === 'ground') {
      this.pendingInteraction = null;
      const gx = Math.round(pick.point.x), gz = Math.round(pick.point.z);
      const clamped = clampDestinationOutsideObstacles(this.streamer.activeZone, gx, gz, Math.round(leader.gridX), Math.round(leader.gridZ));
      const dest = this.planIndependentPartyPaths(clamped.x, clamped.z);
      if (dest) { this.followingMove = gameStore.state.settings.cameraFollowOnMove; this.showMarker(dest); }
      return;
    }
    const targetInfo = this.getInteractionTarget(pick);
    if (!targetInfo) { this.executeInteraction(pick); return; }
    const { tx, tz, interactRadius } = targetInfo, dist = Math.hypot(leader.gridX - tx, leader.gridZ - tz);
    if (dist <= interactRadius) {
      this.pendingInteraction = null; this.clearAllPaths(true);
      const leadMesh = this.streamer.getHeroGroup(leadIdx), fx = pick.stall ? pick.stall.x : tx, fz = pick.stall ? pick.stall.z : tz;
      if (leadMesh && dist > 0.15) leadMesh.rotation.y = Math.atan2(fx - leader.gridX, fz - leader.gridZ);
      this.executeInteraction(pick);
      return;
    }
    if (pick.kind === 'portal' && pick.portalTargetZone && pick.portalTargetZone !== 'overworld') this.streamer.prefetchZoneAssets(pick.portalTargetZone);
    if (pick.kind === 'npc' && pick.instanceIndex !== undefined) livingWorld.notifyPlayerApproaching(pick.instanceIndex);
    const approach = this.findApproachTile(tx, tz, leader.gridX, leader.gridZ, interactRadius, pick.kind === 'npc' || pick.kind === 'enemy' || pick.kind === 'wildlife' || pick.kind === 'well' || pick.kind === 'poi' || Boolean(pick.pickup?.fixture));
    const otherSeated = (pick.kind === 'well' || pick.kind === 'stall' || pick.kind === 'poi') && party.some((_, i) => i !== leadIdx && Boolean(this.streamer.getHeroSeat(i)));
    if (otherSeated) this.standHeroUp(leadIdx);
    const dest = otherSeated ? this.planSingleHeroPath(leadIdx, approach.x, approach.z) : this.planIndependentPartyPaths(approach.x, approach.z);
    if (dest) { this.followingMove = gameStore.state.settings.cameraFollowOnMove; this.pendingInteraction = { pick, targetX: tx, targetZ: tz, interactRadius, plannedTargetX: tx, plannedTargetZ: tz, repathCooldown: 0.65 }; this.showMarker(dest); }
    else gameStore.notifyToast('Cannot find a walkable path there.', 'info');
  }
  private getSelectedHeroEngageRadius(leader: HeroState, tx: number, tz: number): number {
    const primary = getActiveHeroAbilities(leader)[0], wRng = ITEM_REGISTRY[leader.weaponId]?.rangeBonus ?? 0;
    const eff = primary.range + (primary.kind === 'ranged' || primary.kind === 'combo_strafe' ? wRng : 0);
    if (eff > 4.5 && checkLineOfSight(this.streamer.activeZone, Math.round(leader.gridX), Math.round(leader.gridZ), Math.round(tx), Math.round(tz), []) !== 'blocked') return eff + 0.35;
    return 4.5;
  }
  private getInteractionTarget(pick: PickedWorldEntity): { tx: number; tz: number; interactRadius: number } | null {
    const liveProp = pick.instanceIndex !== undefined ? this.streamer.getPropEntry(pick.instanceIndex) : undefined;
    const lx = liveProp ? liveProp.group.position.x : pick.instance?.x;
    const lz = liveProp ? liveProp.group.position.z : pick.instance?.z;
    if (pick.kind === 'well' && pick.well) return { tx: pick.well.x, tz: pick.well.z, interactRadius: 2.55 };
    if (pick.kind === 'poi' && pick.poi) return { tx: pick.poi.x, tz: pick.poi.z, interactRadius: pick.poi.asset === 'poi_inquisition_cordon' ? 3.8 : 2.95 };
    if (pick.kind === 'stall' && pick.stall) return { tx: pick.stall.frontX, tz: pick.stall.frontZ, interactRadius: 2.25 };
    if (pick.kind === 'signpost' && pick.signpost) return { tx: pick.signpost.x, tz: pick.signpost.z, interactRadius: 2.8 };
    if (pick.kind === 'pickup' && pick.pickup) return { tx: pick.pickup.x, tz: pick.pickup.z, interactRadius: 2.5 };
    if (pick.kind === 'npc' && lx !== undefined && lz !== undefined) return { tx: lx, tz: lz, interactRadius: 2.7 };
    if (pick.kind === 'chest' && pick.instance) return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 2.8 };
    if (pick.kind === 'hearth' && pick.instance) return { tx: pick.instance.x, tz: pick.instance.z, interactRadius: 3.4 };
    if ((pick.kind === 'enemy' || pick.kind === 'wildlife') && lx !== undefined && lz !== undefined) {
      const party = gameStore.state.party, lead = party[Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex))] ?? party[0];
      return { tx: lx, tz: lz, interactRadius: lead ? this.getSelectedHeroEngageRadius(lead, lx, lz) : 4.5 };
    }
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
    if (pick.kind === 'bench' && pick.bench) {
      const seat = pick.bench, leader = gameStore.state.party[leadIdx];
      if (!leader) return;
      for (let i = 0; i < gameStore.state.party.length; i++) if (i !== leadIdx && this.streamer.getHeroSeat(i)?.seatKey === seat.seatKey) this.standHeroUp(i);
      const dismount = this.findBenchApproachTile(seat, leadIdx);
      leader.gridX = dismount.x; leader.gridZ = dismount.z; this.streamer.setHeroSeated(leadIdx, seat);
      gameStore.notifyToast(`🪑 ${leader.name} sits on the ${seat.label}.`, 'info'); return;
    }
    this.standHeroUp(leadIdx);
    if (pick.kind === 'well' && pick.well) {
      const leader = gameStore.state.party[leadIdx], leadMesh = this.streamer.getHeroGroup(leadIdx);
      if (leader && leadMesh) leadMesh.rotation.y = Math.atan2(pick.well.x - leader.gridX, pick.well.z - leader.gridZ);
      gameStore.openWell(pick.well); return;
    }
    if (pick.kind === 'poi' && pick.poi) {
      const poi = pick.poi, meta = POI_META[poi.asset], leader = gameStore.state.party[leadIdx], leadMesh = this.streamer.getHeroGroup(leadIdx);
      if (leader && leadMesh) leadMesh.rotation.y = Math.atan2(poi.x - leader.gridX, poi.z - leader.gridZ);
      if (!meta) return;
      if (meta.mode === 'vignette' && meta.dialogueId) { audioSystem.playSfx('page'); dialogueSystem.openPoiVignette(meta.dialogueId, poi); }
      else { audioSystem.playSfx('hearth'); gameStore.openPoi(poi); }
      return;
    }
    if (pick.kind === 'stall' && pick.stall) {
      const leader = gameStore.state.party[leadIdx], leadMesh = this.streamer.getHeroGroup(leadIdx);
      if (leader && leadMesh) leadMesh.rotation.y = Math.atan2(pick.stall.x - leader.gridX, pick.stall.z - leader.gridZ);
      if (isNightCurfew(gameStore.state.timeOfDayHours)) {
        gameStore.notifyToast(`🌙 ${pick.stall.label} is shuttered for night curfew (until 06:00). Rest until dawn or seek indoor hearths!`, 'info');
        return;
      }
      gameStore.openShop(pick.stall.shopId); return;
    }
    if (pick.kind === 'signpost' && pick.signpost) {
      const sp = pick.signpost;
      if (sp.region && sp.region !== 'wild_roads' && !gameStore.state.discoveredRegions.includes(sp.region)) gameStore.state.discoveredRegions.push(sp.region);
      gameStore.notifyToast(`🪧 Read ${sp.label} — Pyrenean routes charted on your World Map.`, 'info');
      gameStore.setModal('map');
      return;
    }
    if (pick.kind === 'pickup' && pick.pickup) {
      const pk = pick.pickup, key = `${this.streamer.activeZone.id}:${pk.id}`;
      const alreadyDone = gameStore.state.collectedPickupKeys.includes(key) || Boolean(pk.bookId && gameStore.state.unlockedBooks.includes(pk.bookId));
      if (pk.kind === 'bounty') {
        characterAnimator.playItemUse(`hero_${leadIdx}`, this.streamer.getHeroGroup(leadIdx), 'pickup'); audioSystem.playSfx('page');
        const { addedIds, allBoardIds } = questSystem.collectBountyBoard();
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: 'bounty', regionId: pk.region });
        eventBus.emit('journal:openQuests', { questIds: addedIds.length > 0 ? addedIds : allBoardIds, newlyAdded: addedIds.length > 0, sourceLabel: pk.label || 'Valfoix Market Bounty Board' }); return;
      }
      if (pk.kind === 'brazier') {
        if (!alreadyDone) gameStore.state.collectedPickupKeys.push(key);
        audioSystem.playSfx('hearth'); eventBus.emit('brazier:lit');
        gameStore.notifyToast('🔥 You kindle the ancient Crypt Brazier — warm hearth-light fills the nave!', 'quest'); return;
      }
      if (pk.kind === 'book' && pk.bookId) {
        if (alreadyDone) {
          if (!gameStore.state.collectedPickupKeys.includes(key)) gameStore.state.collectedPickupKeys.push(key);
          this.streamer.hideCollectedPickup(pk.id); audioSystem.playSfx('page'); eventBus.emit('journal:openBook', { bookId: pk.bookId }); return;
        }
        gameStore.state.collectedPickupKeys.push(key); this.streamer.hideCollectedPickup(pk.id);
        characterAnimator.playItemUse(`hero_${leadIdx}`, this.streamer.getHeroGroup(leadIdx), 'pickup');
        const book = getCachedGameData()?.story.books.find((b) => b.id === pk.bookId);
        audioSystem.playSfx('page'); gameStore.unlockBook(pk.bookId, book?.title ?? pk.label);
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: 'book', regionId: pk.region }); return;
      }
      if (pk.kind === 'loot' || pk.kind === 'cask' || pk.kind === 'ore' || pk.kind === 'herb' || pk.kind === 'fleece') {
        if (alreadyDone) { gameStore.notifyToast(pk.inspectText || `You already searched the ${pk.label}.`, 'info'); return; }
        characterAnimator.playItemUse(`hero_${leadIdx}`, this.streamer.getHeroGroup(leadIdx), 'pickup');
        if (pk.clueText) gameStore.addClue(pk.clueText);
        const items = pk.itemId ? [{ itemId: pk.itemId, qty: pk.qty ?? 1 }] : [], gold = pk.gold ?? 0;
        if (items.length === 0 && gold <= 0) {
          gameStore.state.collectedPickupKeys.push(key); this.streamer.hideCollectedPickup(pk.id);
          gameStore.notifyToast(`🔍 Searched ${pk.label}: empty.`, 'info'); return;
        }
        gameStore.openLootContainer({
          key: `pickup:${key}`, kind: 'pickup', title: pk.label, subtitle: pk.inspectText || 'Searchable Container',
          zoneId: this.streamer.activeZone.id, regionId: pk.region, pickupId: pk.id, pickupKind: pk.kind, gold, items,
        });
        return;
      }
      if (pk.kind === 'inspect') {
        if (!alreadyDone) gameStore.state.collectedPickupKeys.push(key);
        if (pk.clueText) gameStore.addClue(pk.clueText);
        audioSystem.playSfx('page'); gameStore.notifyToast(`🕯️ ${pk.label}: ${pk.inspectText || 'Nothing further of note.'}`, 'clue');
        eventBus.emit('pickup:collected', { pickupId: pk.id, kind: 'inspect', regionId: pk.region }); return;
      }
      return;
    }
    if (pick.kind === 'npc' && pick.instance) {
      if (pick.instanceIndex !== undefined) {
        const npcEntry = this.streamer.getPropEntry(pick.instanceIndex), leader = gameStore.state.party[leadIdx];
        if (npcEntry && leader) npcEntry.group.rotation.y = Math.atan2(leader.gridX - npcEntry.group.position.x, leader.gridZ - npcEntry.group.position.z);
        livingWorld.setDialogueNpc(pick.instanceIndex);
        characterAnimator.playOneShot(`ent_${pick.instanceIndex}`, 'Talk');
      }
      const dlg = dialogueSystem.findDialogueForNpc(pick.instance.asset, pick.instance.label, pick.instance.region);
      if (dlg) { eventBus.emit('dialogue:open', { dialogueId: dlg.id }); }
      return;
    }
    if (pick.kind === 'wildlife' && pick.instance && pick.instanceIndex !== undefined) {
      const wProp = this.streamer.getPropEntry(pick.instanceIndex), wx = wProp ? wProp.group.position.x : pick.instance.x, wz = wProp ? wProp.group.position.z : pick.instance.z;
      const targets = [pick.instanceIndex, ...this.streamer.findNearbyEnemies(wx, wz, 5.0, pick.instance.asset).filter((i) => i !== pick.instanceIndex).slice(0, 2), ...this.streamer.findNearbyEnemies(wx, wz, 6.5)].slice(0, 4);
      audioSystem.playSfx('sword'); eventBus.emit('combat:start', { enemyInstanceIndices: targets, regionId: pick.instance.region || gameStore.state.currentRegionId, initiatorHeroIndex: leadIdx, engagedEnemyInstanceIndex: pick.instanceIndex }); return;
    }
    if (pick.kind === 'enemy' && pick.instance && pick.instanceIndex !== undefined) {
      const eProp = this.streamer.getPropEntry(pick.instanceIndex);
      const ex = eProp ? eProp.group.position.x : pick.instance.x, ez = eProp ? eProp.group.position.z : pick.instance.z;
      const nearby = this.streamer.findNearbyEnemies(ex, ez, 10.5);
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
      audioSystem.playSfx('sword'); eventBus.emit('combat:start', { enemyInstanceIndices: enemies, regionId, initiatorHeroIndex: leadIdx, engagedEnemyInstanceIndex: pick.instanceIndex });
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
      const regId = pick.instance?.region || gameStore.state.currentRegionId, curated = REGION_CHEST_LOOT[regId];
      const gold = curated ? curated.gold : 32 + Math.floor(Math.random() * 22);
      const items = [{ itemId: curated ? curated.itemId : 'con_rowan_tonic', qty: 1 }];
      if (curated?.extraItems?.length) items.push({ itemId: curated.extraItems[pick.instanceIndex % curated.extraItems.length], qty: 1 });
      if (curated?.bonusMat) items.push({ itemId: curated.bonusMat, qty: 1 });
      characterAnimator.playItemUse(`hero_${leadIdx}`, this.streamer.getHeroGroup(leadIdx), 'pickup');
      gameStore.openLootContainer({
        key: `chest:${key}`, kind: 'chest', title: pick.instance?.label || 'Iron-Bound Strongbox',
        subtitle: getCachedGameData()?.world.regions.find((r) => r.id === regId)?.name ?? regId.replace(/_/g, ' '),
        zoneId: this.streamer.activeZone.id, regionId: regId, instanceIndex: pick.instanceIndex,
        gold, bookId: curated?.bookId, items, discoveryXp: 10,
      });
      return;
    }
    if (pick.kind === 'portal' && pick.portalTargetZone) {
      const target = pick.portalTargetZone;
      if (isInteriorZone(target)) {
        const meta = getInteriorMeta(target, this.streamer.worldData);
        gameStore.setZone(target, 7, 9, meta?.parentRegion ?? gameStore.state.currentRegionId);
        gameStore.notifyToast(`🚪 Entered ${meta?.name ?? 'Building'}.`, 'info');
      } else if (isDungeonZone(target)) {
        if (target === 'dungeon_crypt' && !gameStore.isCryptUnlocked()) {
          gameStore.notifyToast(`Collapsed dry-stone rubble chokes a cleft behind the Château. Cleanse all 7 Hearth-Stones to break its seal (${gameStore.state.cleansedHearths.length}/7).`, 'clue');
          return;
        }
        const cfg = getRegionConfig(target), dReg = this.streamer.worldData.regions.find((r) => r.id === target);
        audioSystem.playSfx('magic'); gameStore.setZone(target, cfg.spawnX, cfg.spawnZ, target);
        gameStore.notifyToast(`Descended into ${dReg?.name ?? target}.`, target === 'dungeon_crypt' ? 'combat' : 'info');
      } else {
        const ow = this.streamer.worldData.zones.overworld, anchors = ow.poiAnchors;
        if (isInteriorZone(gameStore.state.zone)) {
          const meta = getInteriorMeta(gameStore.state.zone, this.streamer.worldData);
          const fallback = anchors?.montaillouSpawn ?? [168, 65], reg = meta?.parentRegion ?? 'montaillou';
          gameStore.setZone('overworld', meta ? meta.exitX : fallback[0], meta ? meta.exitZ : fallback[1], reg);
          gameStore.notifyToast(`Stepped back outside into ${reg.replace(/_/g, ' ')}.`, 'info');
        } else {
          const { x, z, parentRegion } = resolveDungeonEntranceExit(ow, gameStore.state.zone);
          gameStore.setZone('overworld', x, z, parentRegion);
          gameStore.notifyToast('Returned to the Pyrenean surface.', 'info');
        }
      }
    }
  }
  public update(dt: number, timeSec: number): void {
    if (this.aggroCooldown > 0) this.aggroCooldown -= dt;
    if (this.heldKeys.size > 0 && !gameStore.isWorldInputBlocked()) {
      const cam = this.sceneMgr.camState, sinY = Math.sin(cam.yaw), cosY = Math.cos(cam.yaw);
      let mx = 0, mz = 0;
      if (this.heldKeys.has('w')) { mx -= sinY; mz -= cosY; }
      if (this.heldKeys.has('s')) { mx += sinY; mz += cosY; }
      if (this.heldKeys.has('a')) { mx -= cosY; mz += sinY; }
      if (this.heldKeys.has('d')) { mx += cosY; mz -= sinY; }
      if (mx !== 0 || mz !== 0) { const len = Math.hypot(mx, mz) || 1; cam.desiredTarget.x += (mx / len) * 16 * dt; cam.desiredTarget.z += (mz / len) * 16 * dt; this.followingMove = false; }
      if (this.heldKeys.has('q') || this.heldKeys.has('arrowleft')) cam.desiredYaw -= 1.85 * dt;
      if (this.heldKeys.has('e') || this.heldKeys.has('arrowright')) cam.desiredYaw += 1.85 * dt;
      if (this.heldKeys.has('arrowup')) cam.desiredPitch = THREE.MathUtils.clamp(cam.desiredPitch + 1.15 * dt, 0.16, 1.28);
      if (this.heldKeys.has('arrowdown')) cam.desiredPitch = THREE.MathUtils.clamp(cam.desiredPitch - 1.15 * dt, 0.16, 1.28);
    }
    const party = gameStore.state.party, leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    if (this.markerLife > 0) {
      const lPath = this.heroPaths[leadIdx], lCur = this.heroCursors[leadIdx] ?? 0;
      if (lPath && lCur < lPath.length) this.markerLife = 0.35; else this.markerLife -= dt;
      if (this.markerLife <= 0) this.markerMesh.visible = false;
    }
    if (gameStore.state.mode !== 'exploration' || party.length === 0) { this.pathMesh.visible = false; return; }
    gameStore.tickOutOfCombatRegen(dt);
    gameStore.tickTimeOfDay(dt);
    const leader = party[leadIdx] ?? party[0], zone = this.streamer.activeZone;
    let anyMoving = false, leaderMoving = false;
    const movingFlags = new Array<boolean>(party.length).fill(false);
    for (let i = 0; i < party.length; i++) {
      const hero = party[i], path = this.heroPaths[i];
      let cursor = this.heroCursors[i] ?? 0;
      if (!path || cursor >= path.length) {
        if (hero.gridX !== Math.round(hero.gridX) || hero.gridZ !== Math.round(hero.gridZ)) { hero.gridX = Math.round(hero.gridX); hero.gridZ = Math.round(hero.gridZ); }
        continue;
      }
      let rem = PARTY_RUN_SPEED * dt, moved = 0, lastDx = 0, lastDz = 0;
      while (rem > 1e-6 && cursor < path.length) {
        const target = path[cursor], dx = target.x - hero.gridX, dz = target.z - hero.gridZ, dist = Math.hypot(dx, dz);
        if (dist <= 1e-6) { hero.gridX = target.x; hero.gridZ = target.z; cursor++; continue; }
        lastDx = dx; lastDz = dz;
        if (dist <= rem) {
          hero.gridX = target.x; hero.gridZ = target.z;
          rem -= dist; moved += dist; cursor++;
        } else {
          const inv = rem / dist;
          hero.gridX += dx * inv; hero.gridZ += dz * inv;
          moved += rem; rem = 0;
        }
      }
      this.heroCursors[i] = cursor;
      if (moved > 1e-5) {
        anyMoving = true; if (i === leadIdx) leaderMoving = true;
        const heroMesh = this.streamer.getHeroGroup(i);
        if (heroMesh && lastDx * lastDx + lastDz * lastDz > 1e-6) heroMesh.rotation.y = dampAngle(heroMesh.rotation.y, Math.atan2(lastDx, lastDz), 14, dt);
      }
      movingFlags[i] = cursor < path.length;
    }
    if (anyMoving) {
      if (leaderMoving && this.followingMove && gameStore.state.settings.cameraFollowOnMove) this.sceneMgr.focusPoint(leader.gridX, getZoneHeight(zone, leader.gridX, leader.gridZ), leader.gridZ, false);
      const reg = this.streamer.findRegionForPoint(leader.gridX, leader.gridZ);
      if (reg && reg.id !== gameStore.state.currentRegionId) gameStore.setRegion(reg.id, reg.name);
      if (this.aggroCooldown <= 0 && !gameStore.isWorldInputBlocked()) {
        if (zone.id === 'overworld') {
          const st = gameStore.state, disguised = gameStore.partyHasPassive('yellow_cross_disguise');
          const effSusp = disguised ? Math.max(0, st.inquisitionSuspicion - 25) : st.inquisitionSuspicion;
          if (!disguised && (effSusp >= 55 || isNightCurfew(st.timeOfDayHours))) {
            for (let ci = 0; ci < zone.instances.length; ci++) {
              const inst = zone.instances[ci];
              if (inst.asset !== 'poi_inquisition_cordon') continue;
              const ck = `overworld:${ci}`;
              if (st.clearedCordonKeys.includes(ck) || Math.hypot(leader.gridX - inst.x, leader.gridZ - inst.z) > 4.0) continue;
              this.clearAllPaths(true); this.pendingInteraction = null; this.aggroCooldown = 5.0;
              audioSystem.playSfx('bell');
              dialogueSystem.openPoiVignette('dlg_poi_05_cordon', { poiKey: ck, asset: inst.asset, label: inst.label || 'Inquisition Road-Cordon', region: inst.region || st.currentRegionId, zone: 'overworld', instanceIndex: ci, x: inst.x, baseY: inst.y, z: inst.z, yaw: inst.yaw || 0 });
              return;
            }
          }
        }
        const aggroRad = party.some((h) => h.classId === 'rogue') ? 2.1 : 3.4;
        if (this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, aggroRad).length > 0) {
          this.clearAllPaths(true); this.pendingInteraction = null; this.aggroCooldown = 4.0;
          const pack = this.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, 10.0);
          gameStore.notifyToast('⚔️ Ambushed by nearby hostiles!', 'combat'); audioSystem.playSfx('sword');
          eventBus.emit('combat:start', { enemyInstanceIndices: pack.slice(0, 4), regionId: gameStore.state.currentRegionId }); return;
        }
      }
    } else this.followingMove = false;
    if (this.pendingInteraction) {
      const pi = this.pendingInteraction;
      pi.repathCooldown = Math.max(0, (pi.repathCooldown ?? 0) - dt);
      const isMovingTarget = pi.pick.instanceIndex !== undefined && (pi.pick.kind === 'npc' || pi.pick.kind === 'enemy' || pi.pick.kind === 'wildlife');
      let liveTarget: ReturnType<WorldStreamer['getPropEntry']> | undefined;
      if (isMovingTarget) {
        if (livingWorld.isEntityInsideBuilding(pi.pick.instanceIndex!)) { this.pendingInteraction = null; }
        else {
          liveTarget = this.streamer.getPropEntry(pi.pick.instanceIndex!);
          if (liveTarget) { pi.targetX = liveTarget.group.position.x; pi.targetZ = liveTarget.group.position.z; }
        }
      }
      if (this.pendingInteraction) {
        const d = Math.hypot(leader.gridX - pi.targetX, leader.gridZ - pi.targetZ);
        if (pi.pick.kind === 'npc' && pi.pick.instanceIndex !== undefined && d <= 28 && (pi.repathCooldown ?? 0) <= 0) livingWorld.notifyPlayerApproaching(pi.pick.instanceIndex);
        const leadDone = !this.heroPaths[leadIdx] || (this.heroCursors[leadIdx] ?? 0) >= this.heroPaths[leadIdx].length;
        const inRangeNow = (pi.pick.kind === 'enemy' || pi.pick.kind === 'wildlife') && d <= this.getSelectedHeroEngageRadius(leader, pi.targetX, pi.targetZ);
        if (inRangeNow || (leadDone && d <= pi.interactRadius + 1.5)) {
          this.pendingInteraction = null; this.clearAllPaths(true);
          const leadMesh = this.streamer.getHeroGroup(leadIdx);
          if (leadMesh && d > 0.15) leadMesh.rotation.y = Math.atan2(pi.targetX - leader.gridX, pi.targetZ - leader.gridZ);
          this.executeInteraction(pi.pick);
        } else if (isMovingTarget && ((Math.hypot(pi.targetX - (pi.plannedTargetX ?? pi.targetX), pi.targetZ - (pi.plannedTargetZ ?? pi.targetZ)) > 1.8 && (pi.repathCooldown ?? 0) <= 0) || leadDone)) {
          const approach = this.findApproachTile(pi.targetX, pi.targetZ, leader.gridX, leader.gridZ, pi.interactRadius, true);
          const dest = this.planIndependentPartyPaths(approach.x, approach.z);
          if (dest) { pi.plannedTargetX = pi.targetX; pi.plannedTargetZ = pi.targetZ; pi.repathCooldown = 0.75; this.showMarker(dest); }
          else if (leadDone) this.pendingInteraction = null;
        } else if (leadDone) this.pendingInteraction = null;
      }
    }
    if (gameStore.state.mode !== 'exploration') { this.pathMesh.visible = false; return; }
    this.syncPathVisual();
    for (let idx = 0; idx < party.length; idx++) characterAnimator.setMoving(`hero_${idx}`, movingFlags[idx], PARTY_RUN_SPEED / 3.8);
  }
  private clearAllPaths(snapHeroes = false): void {
    this.heroPaths = []; this.heroCursors = []; this.markerMesh.visible = false; this.pathMesh.visible = false; this.markerDest = null; this.markerLife = 0; this.lastPathRef = null;
    for (let i = 0; i < gameStore.state.party.length; i++) characterAnimator.setMoving(`hero_${i}`, false);
    if (!snapHeroes || !this.streamer.activeZone) return;
    const zone = this.streamer.activeZone;
    for (const h of gameStore.state.party) {
      const rx = Math.round(h.gridX), rz = Math.round(h.gridZ);
      const pt = isTileWalkable(zone, rx, rz) ? { x: rx, z: rz } : findNearestWalkable(zone, rx, rz, 3);
      h.gridX = pt.x; h.gridZ = pt.z;
    }
  }
  private placePartySafely(zone: WorldStreamer['activeZone'], anchorX: number, anchorZ: number): GridPoint {
    const party = gameStore.state.party, leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const safeLead = findNearestWalkable(zone, Math.round(anchorX), Math.round(anchorZ), 6), leadH = getZoneHeight(zone, safeLead.x, safeLead.z);
    const reserved = new Set<string>([`${safeLead.x},${safeLead.z}`]);
    if (party[leadIdx]) { party[leadIdx].gridX = safeLead.x; party[leadIdx].gridZ = safeLead.z; }
    for (let i = 0; i < party.length; i++) {
      if (i === leadIdx) continue;
      let chosen = safeLead;
      for (const [dx, dz] of SPAWN_OFFSETS) {
        const tx = safeLead.x + dx, tz = safeLead.z + dz, key = `${tx},${tz}`;
        if (reserved.has(key) || !isTileWalkable(zone, tx, tz) || Math.abs(getZoneHeight(zone, tx, tz) - leadH) > 1.3) continue;
        const last = findPathAStar(zone, safeLead.x, safeLead.z, tx, tz, 160).at(-1);
        if (last && last.x === tx && last.z === tz) { chosen = { x: tx, z: tz }; reserved.add(key); break; }
      }
      party[i].gridX = chosen.x; party[i].gridZ = chosen.z;
    }
    return safeLead;
  }
  private planIndependentPartyPaths(destX: number, destZ: number): GridPoint | null {
    const party = gameStore.state.party;
    if (party.length === 0) return null;
    this.streamer.clearAllSeatedHeroes();
    const zone = this.streamer.activeZone, zp = getZonePhysics(zone), leadIdx = Math.max(0, Math.min(party.length - 1, gameStore.state.selectedHeroIndex));
    const resolveStart = (i: number): { start: GridPoint; commit: GridPoint | null } => {
      const h = party[i], wp = this.heroPaths[i]?.[this.heroCursors[i] ?? 0];
      if (wp && Math.hypot(h.gridX - Math.round(h.gridX), h.gridZ - Math.round(h.gridZ)) > 1e-3 && Math.hypot(h.gridX - wp.x, h.gridZ - wp.z) <= 1.5 && isTileWalkable(zone, wp.x, wp.z)) {
        return { start: { x: wp.x, z: wp.z }, commit: { x: wp.x, z: wp.z } };
      }
      const rx = Math.round(h.gridX), rz = Math.round(h.gridZ), walkHere = isTileWalkable(zone, rx, rz), pt = walkHere ? { x: rx, z: rz } : findNearestWalkable(zone, rx, rz, 4);
      if (!walkHere) { h.gridX = pt.x; h.gridZ = pt.z; }
      return { start: pt, commit: null };
    };
    const withCommit = (c: GridPoint | null, p: GridPoint[]) => (!c ? p : p.length === 0 ? [c] : p[0].x === c.x && p[0].z === c.z ? p : [c, ...p]);
    const leadInit = resolveStart(leadIdx), leadPath = withCommit(leadInit.commit, findPathAStar(zone, leadInit.start.x, leadInit.start.z, Math.round(destX), Math.round(destZ), 12000));
    if (leadPath.length === 0) return null;
    const leadDest = leadPath[leadPath.length - 1], leadDestH = zp.groundH(leadDest.x, leadDest.z);
    const prevPt = leadPath.length >= 2 ? leadPath[leadPath.length - 2] : leadInit.start, dLen = Math.hypot(leadDest.x - prevPt.x, leadDest.z - prevPt.z) || 1;
    const fx = (leadDest.x - prevPt.x) / dLen, fz = (leadDest.z - prevPt.z) / dLen, rx = -fz, rz = fx;
    const reserved = new Set<string>([`${leadDest.x},${leadDest.z}`]), nextPaths: GridPoint[][] = new Array(party.length);
    nextPaths[leadIdx] = leadPath;
    let compSlotNum = 0;
    for (let i = 0; i < party.length; i++) {
      if (i === leadIdx) continue;
      const sideSign = compSlotNum++ % 2 === 0 ? -1 : 1, compInit = resolveStart(i);
      const idealX = leadDest.x - fx * 1.2 + rx * sideSign, idealZ = leadDest.z - fz * 1.2 + rz * sideSign;
      const candidates: Array<{ x: number; z: number; score: number }> = [];
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        const distDest = Math.hypot(dx, dz), tx = leadDest.x + dx, tz = leadDest.z + dz;
        if ((dx === 0 && dz === 0) || distDest > 3.2 || reserved.has(`${tx},${tz}`) || !isTileWalkable(zone, tx, tz) || Math.abs(zp.groundH(tx, tz) - leadDestH) > 1.3) continue;
        candidates.push({ x: tx, z: tz, score: Math.hypot(tx - idealX, tz - idealZ) + distDest * 0.28 });
      }
      candidates.sort((a, b) => a.score - b.score);
      let chosenPath: GridPoint[] = [];
      for (const c of candidates.slice(0, 14)) {
        const lbLast = findPathAStar(zone, leadDest.x, leadDest.z, c.x, c.z, 160).at(-1);
        if (!lbLast || lbLast.x !== c.x || lbLast.z !== c.z) continue;
        const cPath = findPathAStar(zone, compInit.start.x, compInit.start.z, c.x, c.z, 12000), cLast = cPath.at(-1);
        if (cPath.length > 0 && cLast && cLast.x === c.x && cLast.z === c.z) { chosenPath = cPath; reserved.add(`${c.x},${c.z}`); break; }
      }
      if (chosenPath.length === 0) {
        let ft = leadInit.start;
        for (let k = leadPath.length - 2; k >= 0; k--) {
          const p = leadPath[k], pk = `${p.x},${p.z}`;
          if (!reserved.has(pk) && isTileWalkable(zone, p.x, p.z)) { ft = p; reserved.add(pk); break; }
        }
        chosenPath = findPathAStar(zone, compInit.start.x, compInit.start.z, ft.x, ft.z, 12000);
      }
      nextPaths[i] = withCommit(compInit.commit, chosenPath);
    }
    this.heroPaths = nextPaths; this.heroCursors = new Array(party.length).fill(0);
    return leadDest;
  }
}