import type * as THREE from 'three';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { WorldData, WorldInstance, WorldZoneData } from '../core/types';
import { characterAnimator } from './CharacterAnimator';
import { isEnterableBuildingAsset, isInteriorZone, type InteriorMeta, type InteriorNpcSpec } from './InteriorZones';
import { findNearestWalkable, findPathAStar, getZoneHeight, isTileWalkable, type GridPoint } from './Pathfinding';
import { getAssetFootprint } from '../world/footprints';

export interface LivingEntityRef {
  index: number; inst: WorldInstance; group: THREE.Group;
  kind: 'prop' | 'npc' | 'enemy' | 'wildlife' | 'hearth' | 'chest' | 'portal';
}

interface BuildingDoorway { buildingIndex: number; doorX: number; doorZ: number; threshX: number; threshZ: number; bldgX: number; bldgZ: number; name: string; }
interface TownPoi { x: number; z: number; kind: string; }
interface ActiveVisitor { instanceIndex: number; asset: string; label: string; region: string; buildingIndex: number; untilTimeSec: number; }
interface WanderAgent {
  prop: LivingEntityRef; homeX: number; homeZ: number; curX: number; curZ: number;
  wanderRadius: number; moveSpeed: number; canVisitBuildings: boolean; isTownNpc: boolean;
  state: 'idle' | 'walking' | 'interacting' | 'working' | 'entering_door' | 'inside_building' | 'exiting_door';
  timer: number; path: GridPoint[]; pathIdx: number; faceX: number; faceZ: number; hasFace: boolean; gestureTimer: number;
  assignedDoors: BuildingDoorway[]; nearPois: TownPoi[]; pendingDoor: BuildingDoorway | null; activeDoor: BuildingDoorway | null;
  doorT: number; visitCooldown: number; interactTarget: 'poi' | 'npc' | null; partnerIdx: number | null;
  workStation: { tileX: number; tileZ: number; faceX: number; faceZ: number } | null;
}

const POI_ASSETS = new Set([
  'prop_town_fountain_plaza', 'terrain_stone_well', 'terrain_market_stall', 'kit_market_stall_green',
  'kit_market_stall_blue', 'terrain_bounty_board', 'prop_tavern_tables_patio', 'prop_street_lantern_bench',
  'prop_laundry_garden_patch', 'prop_crates_barrels_cluster', 'prop_woodpile_shed', 'terrain_hay_cart', 'terrain_merchant_wagon',
]);
const ANCHOR_NPC_KEYWORDS = ['pierre maury', 'sergeant arnaud', 'caravan silk trader', 'traveling mountain peddler', 'stranded alpine shepherd', 'north gate', 'south gate'];
const TOWN_REGIONS = new Set(['montaillou', 'valfoix', 'hamlet_switchback', 'wheat_farms']);

const tileKey = (x: number, z: number): number => ((x + 4096) << 14) | ((z + 4096) & 0x3fff);
function dampYaw(cur: number, target: number, lambda: number, dt: number): number {
  let d = target - cur; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * (1 - Math.exp(-lambda * dt));
}
function hashId(n: number): number {
  let h = (Math.imul(n | 0, 2654435761) ^ 0x9e3779b9) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0; return (h >>> 0) / 4294967296;
}

function resolveWanderSpec(inst: WorldInstance, kind: LivingEntityRef['kind'], isInterior: boolean): { radius: number; speed: number; canVisit: boolean; isTown: boolean } {
  const a = inst.asset, lbl = (inst.label || '').toLowerCase(), reg = inst.region || '';
  if (lbl.includes('rampart') || a === 'enemy_wicker_fiend' || a === 'enemy_coven_warlock') return { radius: 0, speed: 0, canVisit: false, isTown: false };
  if (isInterior) {
    const isShopkeeper = /gaston|apothecary|matthieu|bernard|beatrice|baker/.test(lbl);
    return { radius: isShopkeeper ? 1 : 2, speed: 1.35, canVisit: false, isTown: true };
  }
  if (kind === 'wildlife') {
    const wMap: Record<string, [number, number]> = { animal_pasture_cow: [4, 1.12], npc_sheep_flock: [5, 1.32], animal_shepherd_dog: [6, 2.05], animal_mountain_goat: [6, 1.95], animal_red_deer: [7, 2.20], animal_red_squirrel: [6, 2.65], animal_town_rat: [5, 2.55] };
    const [radius, speed] = wMap[a] ?? [4, 2.40]; return { radius, speed, canVisit: false, isTown: false };
  }
  if (kind === 'enemy') {
    const eMap: Record<string, [number, number]> = { enemy_coven_acolyte: [2, 1.45], enemy_coven_witch: [2, 1.45], enemy_stone_gargoyle: [2, 1.45], enemy_brigand_archer: [3, 1.55], enemy_mountain_bear: [4, 1.55], enemy_skeletal_miner: [4, 1.55], enemy_abbey_penitent: [4, 1.55], enemy_dire_wolf: [6, 2.15], enemy_giant_spider: [5, 2.35], enemy_plague_rat: [5, 2.35] };
    const [radius, speed] = eMap[a] ?? [5, 1.75]; return { radius, speed, canVisit: false, isTown: false };
  }
  // NPCs
  if (ANCHOR_NPC_KEYWORDS.some((k) => lbl.includes(k))) return { radius: 2, speed: 1.55, canVisit: false, isTown: TOWN_REGIONS.has(reg) };
  if (a === 'npc_city_guard') return { radius: 6, speed: 1.65, canVisit: false, isTown: true };
  const isTown = TOWN_REGIONS.has(reg);
  const isElder = /clergue|azéma|old mason|midwife|friar/.test(lbl);
  return { radius: isTown ? 7 : 5, speed: isElder ? 1.42 : 1.68, canVisit: isTown && (a === 'npc_villager_man' || a === 'npc_villager_woman'), isTown };
}

interface CachedLivingZone {
  zone: WorldZoneData; agents: WanderAgent[]; agentByIndex: Map<number, WanderAgent>;
  doorways: BuildingDoorway[]; pois: TownPoi[]; safeSpawns: Array<[number, number]>;
}
export class LivingWorldSystem {
  private zone: WorldZoneData | null = null; private zoneCache = new Map<string, CachedLivingZone>();
  private agents: WanderAgent[] = []; private agentByIndex = new Map<number, WanderAgent>();
  private doorways: BuildingDoorway[] = []; private pois: TownPoi[] = []; private safeSpawns: Array<[number, number]> = [];
  private activeVisitors = new Map<number, ActiveVisitor>();
  private dialogueNpcIdx: number | null = null; private approachingNpcIdx: number | null = null; private approachingUntil = 0;
  private totalDoorVisits = 0; private totalInteractions = 0; private wasInCombat = false; private clockSec = 0;
  private readonly occupiedTiles = new Set<number>();
  private defeatedZoneId = ''; private defeatedLen = -1; private readonly defeatedIndices = new Set<number>();

  constructor() {
    eventBus.on('dialogue:close', () => { this.dialogueNpcIdx = null; });
    eventBus.on('mode:changed', ({ mode }) => {
      if (mode !== 'dialogue') this.dialogueNpcIdx = null;
      if (mode === 'combat') {
        this.wasInCombat = true;
        for (const ag of this.agents) {
          ag.path = []; ag.pathIdx = 0; ag.prop.group.scale.setScalar(1);
          if (ag.state === 'entering_door' || ag.state === 'exiting_door') { ag.prop.group.position.set(ag.curX, getZoneHeight(this.zone!, ag.curX, ag.curZ), ag.curZ); ag.prop.group.visible = true; ag.activeDoor = null; ag.state = 'idle'; }
          else if (ag.state === 'walking' || ag.state === 'working') ag.state = 'idle';
          characterAnimator.setMoving(`ent_${ag.prop.index}`, false); characterAnimator.setWorking(`ent_${ag.prop.index}`, false);
        }
      } else if (this.wasInCombat) {
        this.wasInCombat = false;
        for (const ag of this.agents) {
          ag.curX = Math.round(ag.prop.group.position.x); ag.curZ = Math.round(ag.prop.group.position.z);
          ag.path = []; ag.pathIdx = 0;
          if (ag.state !== 'inside_building') { ag.state = 'idle'; ag.timer = 1.2 + Math.random() * 2.5; }
        }
      }
    });
  }

  public evictZone(zoneId: string): void { this.zoneCache.delete(zoneId); }
  public clearCache(): void { this.zoneCache.clear(); this.activeVisitors.clear(); }

  public initZone(zone: WorldZoneData, worldData: WorldData, spawnedProps: LivingEntityRef[]): void {
    this.dialogueNpcIdx = null; this.approachingNpcIdx = null;
    const cached = this.zoneCache.get(zone.id);
    if (cached && cached.zone === zone) {
      this.zone = cached.zone; this.agents = cached.agents; this.agentByIndex = cached.agentByIndex;
      this.doorways = cached.doorways; this.pois = cached.pois; this.safeSpawns = cached.safeSpawns;
      const nowSec = this.clockSec;
      for (const ag of this.agents) {
        ag.prop.group.scale.setScalar(1);
        if (ag.state === 'walking' || ag.state === 'entering_door' || ag.state === 'exiting_door') { ag.path = []; ag.pathIdx = 0; ag.activeDoor = null; ag.state = 'idle'; ag.prop.group.position.set(ag.curX, isInteriorZone(zone.id) ? 0 : getZoneHeight(zone, ag.curX, ag.curZ), ag.curZ); ag.prop.group.visible = true; characterAnimator.setMoving(`ent_${ag.prop.index}`, false); }
        characterAnimator.setWorking(`ent_${ag.prop.index}`, ag.state === 'working');
        if (zone.id === 'overworld') {
          const vis = this.activeVisitors.get(ag.prop.index);
          if (ag.state === 'inside_building' && (!vis || vis.untilTimeSec <= nowSec)) {
            this.activeVisitors.delete(ag.prop.index);
            ag.state = 'idle'; ag.activeDoor = null; ag.prop.group.visible = true; ag.timer = 1.5;
          }
        }
      }
      return;
    }
    this.zone = zone;
    this.agents = []; this.agentByIndex = new Map(); this.doorways = []; this.pois = []; this.safeSpawns = [];
    const isInt = isInteriorZone(zone.id);
    if (zone.id === 'overworld') {
      for (const r of worldData.regions) if (r.zone === 'overworld') this.safeSpawns.push([r.spawnX ?? r.cam.x, r.spawnZ ?? r.cam.z]);
      zone.instances.forEach((inst, idx) => {
        if (isEnterableBuildingAsset(inst.asset)) {
          const fp = getAssetFootprint(inst.asset), sc = inst.scale || 1, yaw = inst.yaw || 0, fz = (fp && fp.kind === 'obb' ? fp.z1 : 1.55) * sc;
          const threshX = inst.x + Math.sin(yaw) * (fz + 0.34), threshZ = inst.z + Math.cos(yaw) * (fz + 0.34);
          const pt = findNearestWalkable(zone, Math.round(inst.x + Math.sin(yaw) * (fz + 1.15)), Math.round(inst.z + Math.cos(yaw) * (fz + 1.15)), 2);
          if (isTileWalkable(zone, pt.x, pt.z) && Math.hypot(pt.x - threshX, pt.z - threshZ) <= 2.4) this.doorways.push({ buildingIndex: idx, doorX: pt.x, doorZ: pt.z, threshX, threshZ, bldgX: inst.x, bldgZ: inst.z, name: inst.label || inst.asset });
        }
        if (POI_ASSETS.has(inst.asset)) this.pois.push({ x: inst.x, z: inst.z, kind: inst.asset });
      });
    } else if (!isInt) this.safeSpawns.push([14, 22]);
    const nowSec = this.clockSec;
    for (const sp of spawnedProps) {
      if (sp.kind !== 'npc' && sp.kind !== 'enemy' && sp.kind !== 'wildlife') continue;
      const spec = resolveWanderSpec(sp.inst, sp.kind, isInt);
      const hx = Math.round(sp.group.position.x), hz = Math.round(sp.group.position.z);
      const assignedDoors = spec.canVisit
        ? this.doorways.map((d) => ({ d, dist: Math.hypot(d.doorX - hx, d.doorZ - hz) })).filter((x) => x.dist <= spec.radius + 7.5).sort((a, b) => a.dist - b.dist).slice(0, 3).map((x) => x.d) : [];
      const nearPois = !isInt && spec.isTown && spec.radius >= 4 ? this.pois.filter((p) => Math.hypot(p.x - hx, p.z - hz) <= spec.radius + 3) : [];
      const h0 = hashId(sp.index + 17);
      const existingVis = zone.id === 'overworld' ? this.activeVisitors.get(sp.index) : undefined;
      const startInside = Boolean(existingVis && existingVis.untilTimeSec > nowSec);
      const activeDoor = startInside ? assignedDoors.find((d) => d.buildingIndex === existingVis!.buildingIndex) ?? this.doorways.find((d) => d.buildingIndex === existingVis!.buildingIndex) ?? null : null;
      const workStation = isInt && sp.inst.asset === 'npc_blacksmith' ? { tileX: 7, tileZ: 6, faceX: 7.0, faceZ: 5.05 } : null;
      const startWorking = Boolean(workStation && hx === workStation.tileX && hz === workStation.tileZ);
      const ag: WanderAgent = {
        prop: sp, homeX: hx, homeZ: hz, curX: hx, curZ: hz,
        wanderRadius: spec.radius, moveSpeed: spec.speed, canVisitBuildings: spec.canVisit, isTownNpc: spec.isTown,
        state: startInside && activeDoor ? 'inside_building' : startWorking ? 'working' : 'idle',
        timer: startInside && existingVis ? Math.max(2, existingVis.untilTimeSec - nowSec) : startWorking ? 7.5 + h0 * 5.0 : 0.6 + h0 * 4.2,
        path: [], pathIdx: 0, faceX: 0, faceZ: 0, hasFace: false, gestureTimer: 1.5, assignedDoors, nearPois, pendingDoor: null, activeDoor,
        doorT: 0, visitCooldown: 6 + h0 * 14, interactTarget: null, partnerIdx: null, workStation,
      };
      if (ag.state === 'inside_building') sp.group.visible = false;
      if (startWorking) characterAnimator.setWorking(`ent_${sp.index}`, true);
      this.agents.push(ag); this.agentByIndex.set(sp.index, ag);
    }
    this.zoneCache.set(zone.id, { zone, agents: this.agents, agentByIndex: this.agentByIndex, doorways: this.doorways, pois: this.pois, safeSpawns: this.safeSpawns });
  }

  public isEntityInsideBuilding(instanceIndex: number): boolean { return this.agentByIndex.get(instanceIndex)?.state === 'inside_building'; }
  public getDialogueNpc(): number | null { return this.dialogueNpcIdx; }
  public setDialogueNpc(instanceIndex: number | null): void {
    this.dialogueNpcIdx = instanceIndex;
    const ag = instanceIndex !== null ? this.agentByIndex.get(instanceIndex) : undefined;
    if (ag) { characterAnimator.setWorking(`ent_${instanceIndex}`, false); if (ag.state === 'walking') { ag.path = []; ag.pathIdx = 0; ag.state = 'idle'; ag.timer = 2.0; characterAnimator.setMoving(`ent_${instanceIndex}`, false); } }
  }
  public notifyPlayerApproaching(instanceIndex: number): void {
    this.approachingNpcIdx = instanceIndex; this.approachingUntil = this.clockSec + 12.0;
    const ag = this.agentByIndex.get(instanceIndex);
    if (ag) { characterAnimator.setWorking(`ent_${instanceIndex}`, false); if (ag.state === 'walking') { ag.path = []; ag.pathIdx = 0; ag.state = 'idle'; ag.timer = Math.max(ag.timer, 5.0); characterAnimator.setMoving(`ent_${instanceIndex}`, false); } }
  }
  public getIndoorVisitorsForBuilding(buildingIndex: number, meta: InteriorMeta): InteriorNpcSpec[] {
    const now = this.clockSec, result: InteriorNpcSpec[] = [];
    for (const [k, v] of this.activeVisitors.entries()) {
      if (v.untilTimeSec <= now) { this.activeVisitors.delete(k); continue; }
      if (v.buildingIndex === buildingIndex && !meta.npcs.some((n) => n.label === v.label)) result.push({ asset: v.asset, label: v.label, x: 7, z: 7, yaw: 0, region: v.region });
    }
    return result;
  }

  public getDebugStats() {
    let walking = 0, interacting = 0, inside = 0, movedFromHome = 0;
    for (const a of this.agents) {
      if (a.state === 'walking') walking++; else if (a.state === 'interacting') interacting++; else if (a.state === 'inside_building') inside++;
      if (Math.hypot(a.prop.group.position.x - a.homeX, a.prop.group.position.z - a.homeZ) > 0.35) movedFromHome++;
    }
    return { total: this.agents.length, walking, interacting, inside, movedFromHome, totalDoorVisits: this.totalDoorVisits, totalInteractions: this.totalInteractions, activeVisitors: this.activeVisitors.size };
  }

  public forceVisitNearestBuilding(instanceIndex: number): boolean {
    const ag = this.agentByIndex.get(instanceIndex);
    if (!ag || !this.zone || ag.assignedDoors.length === 0) return false;
    for (const door of ag.assignedDoors) {
      if (ag.curX === door.doorX && ag.curZ === door.doorZ) {
        ag.pendingDoor = door; ag.activeDoor = door; ag.path = []; ag.pathIdx = 0; ag.state = 'entering_door'; ag.doorT = 0; return true;
      }
      const path = findPathAStar(this.zone, ag.curX, ag.curZ, door.doorX, door.doorZ, 180);
      if (path.length > 0 && path[path.length - 1].x === door.doorX && path[path.length - 1].z === door.doorZ) {
        ag.pendingDoor = door; ag.activeDoor = door; ag.path = path; ag.pathIdx = 0; ag.state = 'walking'; ag.doorT = 0; return true;
      }
    }
    return false;
  }

  public update(dt: number, _timeSec: number, focusX: number, focusZ: number): void {
    const zone = this.zone;
    if (!zone || this.agents.length === 0 || gameStore.state.mode === 'combat' || gameStore.state.mode === 'party_select') return;
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.clockSec += safeDt;
    const isInt = isInteriorZone(zone.id);
    const leader = gameStore.state.party[gameStore.state.selectedHeroIndex] ?? gameStore.state.party[0];
    if (this.approachingNpcIdx !== null && this.clockSec > this.approachingUntil) this.approachingNpcIdx = null;
    let goalPicksLeft = 1;
    const occupied = this.occupiedTiles;
    occupied.clear();
    const defeated = gameStore.state.defeatedEnemyKeys, defeatedLen = defeated.length;
    if (defeatedLen !== this.defeatedLen || zone.id !== this.defeatedZoneId) {
      this.defeatedIndices.clear(); this.defeatedZoneId = zone.id; this.defeatedLen = defeatedLen;
      const pref = `${zone.id}:`;
      for (let i = 0; i < defeatedLen; i++) if (defeated[i].startsWith(pref)) this.defeatedIndices.add(Number(defeated[i].slice(pref.length)));
    }
    const defSet = this.defeatedIndices, hasDef = defSet.size > 0;
    for (const h of gameStore.state.party) occupied.add(tileKey(Math.round(h.gridX), Math.round(h.gridZ)));
    for (const ag of this.agents) {
      if (ag.state === 'inside_building' || (hasDef && (ag.prop.kind === 'enemy' || ag.prop.kind === 'wildlife') && defSet.has(ag.prop.index))) continue;
      occupied.add(tileKey(ag.curX, ag.curZ));
    }
    for (const ag of this.agents) {
      if (ag.wanderRadius <= 0) continue;
      if (hasDef && (ag.prop.kind === 'enemy' || ag.prop.kind === 'wildlife') && defSet.has(ag.prop.index)) continue;
      if (ag.visitCooldown > 0) ag.visitCooldown -= safeDt;
      const pos = ag.prop.group.position;
      // Handle NPCs currently inside a house/shop or crossing a doorway (always full 1.0 scale, never frozen by distance cull)
      if (ag.state === 'inside_building') {
        ag.timer -= safeDt;
        if (ag.timer <= 0 && ag.activeDoor) {
          const d = ag.activeDoor, dk = tileKey(d.doorX, d.doorZ);
          if (!occupied.has(dk)) {
            this.activeVisitors.delete(ag.prop.index);
            ag.curX = d.doorX; ag.curZ = d.doorZ; occupied.add(dk);
            pos.set(d.threshX, getZoneHeight(zone, d.threshX, d.threshZ), d.threshZ);
            ag.prop.group.rotation.y = Math.atan2(d.doorX - d.bldgX, d.doorZ - d.bldgZ);
            ag.prop.group.scale.setScalar(1); ag.prop.group.visible = true;
            ag.state = 'exiting_door'; ag.doorT = 0; ag.visitCooldown = 22 + Math.random() * 14;
          } else ag.timer = 1.5;
        }
        continue;
      }
      if (ag.state === 'entering_door' && ag.activeDoor) {
        const d = ag.activeDoor, dur = Math.max(0.35, Math.hypot(d.threshX - d.doorX, d.threshZ - d.doorZ) / ag.moveSpeed);
        ag.doorT += safeDt / dur; const u = Math.min(1, ag.doorT);
        ag.prop.group.rotation.y = dampYaw(ag.prop.group.rotation.y, Math.atan2(d.bldgX - d.doorX, d.bldgZ - d.doorZ), 14, safeDt);
        const lx = d.doorX + (d.threshX - d.doorX) * u, lz = d.doorZ + (d.threshZ - d.doorZ) * u;
        pos.set(lx, getZoneHeight(zone, lx, lz), lz); ag.prop.group.scale.setScalar(1);
        characterAnimator.setMoving(`ent_${ag.prop.index}`, true, ag.moveSpeed / 3.8);
        if (u >= 1) {
          occupied.delete(tileKey(ag.curX, ag.curZ)); ag.prop.group.visible = false;
          characterAnimator.setMoving(`ent_${ag.prop.index}`, false);
          const dwell = 13 + Math.random() * 10; ag.state = 'inside_building'; ag.timer = dwell; this.totalDoorVisits++;
          this.activeVisitors.set(ag.prop.index, { instanceIndex: ag.prop.index, asset: ag.prop.inst.asset, label: ag.prop.inst.label || 'Villager', region: ag.prop.inst.region || 'montaillou', buildingIndex: d.buildingIndex, untilTimeSec: this.clockSec + dwell });
        }
        continue;
      }
      if (ag.state === 'exiting_door' && ag.activeDoor) {
        const d = ag.activeDoor, dur = Math.max(0.35, Math.hypot(d.doorX - d.threshX, d.doorZ - d.threshZ) / ag.moveSpeed);
        ag.doorT += safeDt / dur; const u = Math.min(1, ag.doorT);
        ag.prop.group.rotation.y = dampYaw(ag.prop.group.rotation.y, Math.atan2(d.doorX - d.bldgX, d.doorZ - d.bldgZ), 14, safeDt);
        const lx = d.threshX + (d.doorX - d.threshX) * u, lz = d.threshZ + (d.doorZ - d.threshZ) * u;
        pos.set(lx, getZoneHeight(zone, lx, lz), lz); ag.prop.group.scale.setScalar(1);
        characterAnimator.setMoving(`ent_${ag.prop.index}`, u < 1, ag.moveSpeed / 3.8);
        if (u >= 1) { ag.activeDoor = null; ag.state = 'idle'; ag.timer = 0.8 + Math.random() * 1.4; }
        continue;
      }
      if (Math.hypot(pos.x - focusX, pos.z - focusZ) > 74) {
        if (ag.state === 'walking') { ag.path = []; ag.pathIdx = 0; ag.state = 'idle'; characterAnimator.setMoving(`ent_${ag.prop.index}`, false); }
        continue;
      }
      // Pause speaking or player-targeted NPC and gently face the hero
      const isPausedForPlayer = (gameStore.state.mode === 'dialogue' && ag.prop.index === this.dialogueNpcIdx) || ag.prop.index === this.approachingNpcIdx;
      if (isPausedForPlayer && leader) {
        characterAnimator.setMoving(`ent_${ag.prop.index}`, false); characterAnimator.setWorking(`ent_${ag.prop.index}`, false);
        ag.prop.group.rotation.y = dampYaw(ag.prop.group.rotation.y, Math.atan2(leader.gridX - pos.x, leader.gridZ - pos.z), 10, safeDt);
        continue;
      }
      if (ag.state === 'walking') {
        let rem = ag.moveSpeed * safeDt, lastDx = 0, lastDz = 0;
        while (rem > 1e-4 && ag.state === 'walking') {
          const target = ag.path[ag.pathIdx];
          if (!target) { this.finishWalk(ag, zone, isInt); break; }
          const curKey = tileKey(ag.curX, ag.curZ), nextKey = tileKey(target.x, target.z);
          if (curKey !== nextKey) {
            if (occupied.has(nextKey)) { ag.path = []; ag.pathIdx = 0; ag.pendingDoor = null; ag.state = 'idle'; ag.timer = 1.2 + Math.random() * 2.0; characterAnimator.setMoving(`ent_${ag.prop.index}`, false); break; }
            occupied.delete(curKey); occupied.add(nextKey); ag.curX = target.x; ag.curZ = target.z;
          }
          const dx = target.x - pos.x, dz = target.z - pos.z, dist = Math.hypot(dx, dz);
          if (dist > 1e-4) { lastDx = dx; lastDz = dz; }
          if (dist <= rem + 1e-4) {
            pos.set(target.x, isInt ? 0 : getZoneHeight(zone, target.x, target.z), target.z);
            rem -= dist; ag.pathIdx++;
            if (ag.pathIdx >= ag.path.length) { this.finishWalk(ag, zone, isInt); break; }
          } else {
            const nx = pos.x + (dx / dist) * rem, nz = pos.z + (dz / dist) * rem;
            pos.set(nx, isInt ? 0 : getZoneHeight(zone, nx, nz), nz); rem = 0;
          }
        }
        if (ag.state === 'walking') {
          if (lastDx * lastDx + lastDz * lastDz > 1e-8) ag.prop.group.rotation.y = dampYaw(ag.prop.group.rotation.y, Math.atan2(lastDx, lastDz), 11, safeDt);
          characterAnimator.setMoving(`ent_${ag.prop.index}`, true, ag.moveSpeed / 3.8);
        }
        continue;
      }
      if (ag.state === 'working' && ag.workStation) {
        const wantYaw = Math.atan2(ag.workStation.faceX - pos.x, ag.workStation.faceZ - pos.z);
        ag.prop.group.rotation.y = dampYaw(ag.prop.group.rotation.y, wantYaw, 9, safeDt);
        let dYaw = wantYaw - ag.prop.group.rotation.y; while (dYaw > Math.PI) dYaw -= Math.PI * 2; while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        characterAnimator.setWorking(`ent_${ag.prop.index}`, Math.abs(dYaw) < 0.30);
        ag.timer -= safeDt;
        if (ag.timer <= 0) { characterAnimator.setWorking(`ent_${ag.prop.index}`, false); ag.state = 'idle'; ag.timer = 2.4 + Math.random() * 2.6; }
        continue;
      }
      if (ag.state === 'interacting') {
        if (ag.hasFace) ag.prop.group.rotation.y = dampYaw(ag.prop.group.rotation.y, Math.atan2(ag.faceX - pos.x, ag.faceZ - pos.z), 8, safeDt);
        ag.gestureTimer -= safeDt;
        if (ag.gestureTimer <= 0) {
          ag.gestureTimer = 2.4 + Math.random() * 2.0;
          characterAnimator.playOneShot(`ent_${ag.prop.index}`, ag.interactTarget === 'poi' && Math.random() < 0.45 ? 'UseItem' : 'Talk');
        }
        ag.timer -= safeDt;
        if (ag.timer <= 0) { ag.state = 'idle'; ag.interactTarget = null; ag.partnerIdx = null; ag.timer = 1.5 + Math.random() * 3.0; }
        continue;
      }
      // Idle state -> pick next activity when timer expires
      ag.timer -= safeDt;
      if (ag.timer > 0 || goalPicksLeft <= 0) continue;
      goalPicksLeft--;
      this.pickNextGoal(ag, zone, occupied, isInt);
    }
  }

  private finishWalk(ag: WanderAgent, zone: WorldZoneData, isInt: boolean): void {
    ag.path = []; ag.pathIdx = 0;
    ag.prop.group.position.set(ag.curX, isInt ? 0 : getZoneHeight(zone, ag.curX, ag.curZ), ag.curZ);
    characterAnimator.setMoving(`ent_${ag.prop.index}`, false);
    if (ag.pendingDoor && Math.hypot(ag.curX - ag.pendingDoor.doorX, ag.curZ - ag.pendingDoor.doorZ) <= 1.2) {
      ag.activeDoor = ag.pendingDoor; ag.pendingDoor = null; ag.state = 'entering_door'; ag.doorT = 0; return;
    }
    ag.pendingDoor = null;
    if (ag.interactTarget) {
      ag.state = 'interacting'; ag.timer = 4.2 + Math.random() * 3.4; ag.gestureTimer = 0.5; this.totalInteractions++;
      if (ag.interactTarget === 'npc' && ag.partnerIdx !== null) {
        const partner = this.agentByIndex.get(ag.partnerIdx);
        if (partner && partner.state === 'idle' && Math.hypot(partner.curX - ag.curX, partner.curZ - ag.curZ) <= 2.2) {
          partner.state = 'interacting'; partner.interactTarget = 'npc'; partner.faceX = ag.curX; partner.faceZ = ag.curZ; partner.hasFace = true;
          partner.timer = ag.timer; partner.gestureTimer = 1.4;
        }
      }
      return;
    }
    if (ag.workStation && ag.curX === ag.workStation.tileX && ag.curZ === ag.workStation.tileZ) {
      ag.state = 'working'; ag.timer = 8.0 + Math.random() * 6.0; return;
    }
    ag.state = 'idle'; ag.timer = ag.prop.kind === 'wildlife' ? 2.0 + Math.random() * 4.5 : 2.6 + Math.random() * 5.0;
  }

  private pickNextGoal(ag: WanderAgent, zone: WorldZoneData, occupied: Set<number>, isInt: boolean): void {
    ag.pendingDoor = null; ag.interactTarget = null; ag.partnerIdx = null; ag.hasFace = false;
    const roll = Math.random();
    if (ag.workStation) {
      const ws = ag.workStation, atWs = ag.curX === ws.tileX && ag.curZ === ws.tileZ;
      if (atWs && roll < 0.55) { ag.state = 'working'; ag.timer = 8.0 + Math.random() * 6.0; return; }
      if (!atWs && roll < 0.72 && !occupied.has(tileKey(ws.tileX, ws.tileZ))) {
        const path = findPathAStar(zone, ag.curX, ag.curZ, ws.tileX, ws.tileZ, 80);
        if (path.length > 0 && path[path.length - 1].x === ws.tileX && path[path.length - 1].z === ws.tileZ) { ag.path = path; ag.pathIdx = 0; ag.state = 'walking'; return; }
      }
    }
    // 1. Town NPC visiting a house or shop doorway
    if (!isInt && ag.canVisitBuildings && ag.assignedDoors.length > 0 && ag.visitCooldown <= 0 && roll < 0.24) {
      const door = ag.assignedDoors[Math.floor(Math.random() * ag.assignedDoors.length)];
      if (!occupied.has(tileKey(door.doorX, door.doorZ)) || (ag.curX === door.doorX && ag.curZ === door.doorZ)) {
        const path = findPathAStar(zone, ag.curX, ag.curZ, door.doorX, door.doorZ, 160);
        if (path.length > 0 && path[path.length - 1].x === door.doorX && path[path.length - 1].z === door.doorZ) {
          ag.pendingDoor = door; ag.path = path; ag.pathIdx = 0; ag.state = 'walking'; return;
        }
      }
    }
    // 2. Town NPC browsing a nearby stall, well, fountain, bench, or garden
    if (!isInt && ag.isTownNpc && ag.nearPois.length > 0 && roll < 0.60) {
      const poi = ag.nearPois[Math.floor(Math.random() * ag.nearPois.length)];
      const spot = this.findAdjacentFreeTile(zone, Math.round(poi.x), Math.round(poi.z), occupied, 2);
      if (spot && (spot.x !== ag.curX || spot.z !== ag.curZ)) {
        const path = findPathAStar(zone, ag.curX, ag.curZ, spot.x, spot.z, 120);
        if (path.length > 0) { ag.path = path; ag.pathIdx = 0; ag.state = 'walking'; ag.interactTarget = 'poi'; ag.faceX = poi.x; ag.faceZ = poi.z; ag.hasFace = true; return; }
      }
    }
    // 3. Town NPC walking over to converse with a nearby idle villager
    if (ag.isTownNpc && ag.wanderRadius >= 2 && roll < 0.80) {
      const peers: WanderAgent[] = [];
      for (const o of this.agents) {
        if (o !== ag && o.isTownNpc && o.state === 'idle' && Math.hypot(o.curX - ag.homeX, o.curZ - ag.homeZ) <= ag.wanderRadius && Math.hypot(o.curX - ag.curX, o.curZ - ag.curZ) >= 1.5) peers.push(o);
      }
      if (peers.length > 0) {
        const peer = peers[Math.floor(Math.random() * peers.length)];
        const spot = this.findAdjacentFreeTile(zone, peer.curX, peer.curZ, occupied, 1);
        if (spot) {
          const path = findPathAStar(zone, ag.curX, ag.curZ, spot.x, spot.z, 110);
          if (path.length > 0 && Math.hypot(path[path.length - 1].x - peer.curX, path[path.length - 1].z - peer.curZ) <= 1.6) {
            ag.path = path; ag.pathIdx = 0; ag.state = 'walking'; ag.interactTarget = 'npc'; ag.partnerIdx = peer.prop.index;
            ag.faceX = peer.curX; ag.faceZ = peer.curZ; ag.hasFace = true; return;
          }
        }
      }
    }
    // 4. Classic RuneScape predefined-range tile stroll
    for (let tries = 0; tries < 4; tries++) {
      const ang = Math.random() * Math.PI * 2, rad = 1 + Math.random() * ag.wanderRadius;
      const tx = Math.round(ag.homeX + Math.cos(ang) * rad), tz = Math.round(ag.homeZ + Math.sin(ang) * rad);
      if ((tx === ag.curX && tz === ag.curZ) || occupied.has(tileKey(tx, tz)) || !isTileWalkable(zone, tx, tz)) continue;
      if (ag.prop.kind === 'enemy' && this.safeSpawns.some(([sx, sz]) => Math.hypot(tx - sx, tz - sz) < 5.5)) continue;
      const path = findPathAStar(zone, ag.curX, ag.curZ, tx, tz, 96);
      if (path.length > 0 && path.length <= ag.wanderRadius * 2 + 4) { ag.path = path; ag.pathIdx = 0; ag.state = 'walking'; return; }
    }
    ag.timer = 2.0 + Math.random() * 3.0;
  }

  private findAdjacentFreeTile(zone: WorldZoneData, cx: number, cz: number, occupied: Set<number>, maxR: number): GridPoint | null {
    const cands: GridPoint[] = [];
    for (let dz = -maxR; dz <= maxR; dz++) for (let dx = -maxR; dx <= maxR; dx++) {
      const d = Math.hypot(dx, dz);
      if (d < 0.9 || d > maxR + 0.45) continue;
      const tx = cx + dx, tz = cz + dz;
      if (!occupied.has(tileKey(tx, tz)) && isTileWalkable(zone, tx, tz)) cands.push({ x: tx, z: tz });
    }
    return cands.length > 0 ? cands[Math.floor(Math.random() * cands.length)] : null;
  }
}

export const livingWorld = new LivingWorldSystem();
