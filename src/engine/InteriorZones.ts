import type { WorldData, WorldInstance, WorldZoneData, ZoneId } from '../core/types';

export interface InteriorNpcSpec {
  asset: string;
  label: string;
  x: number;
  z: number;
  yaw: number;
  region: string;
}

export interface InteriorLightSpec {
  hex: number;
  x: number;
  y: number;
  z: number;
  intensity: number;
  dist: number;
  flicker?: boolean;
}

export interface InteriorMeta {
  zoneId: ZoneId;
  buildingIndex: number;
  name: string;
  modelAsset: string;
  parentRegion: string;
  exitX: number;
  exitZ: number;
  npcs: InteriorNpcSpec[];
  lights: InteriorLightSpec[];
}

export const ENTERABLE_TERRAIN_BUILDINGS = new Set([
  'terrain_cottage',
  'terrain_tavern_inn',
  'terrain_smithy_forge',
  'terrain_watermill',
  'terrain_watchtower',
]);

export function isInteriorZone(zoneId: ZoneId | string): boolean {
  return typeof zoneId === 'string' && zoneId.startsWith('int_bldg_');
}

export function isEnterableBuildingAsset(asset: string): boolean {
  return asset.startsWith('bldg_') || ENTERABLE_TERRAIN_BUILDINGS.has(asset);
}

export function getInteriorIdForBuilding(buildingIndex: number): ZoneId {
  return `int_bldg_${buildingIndex}`;
}

export function getBuildingIndexFromInteriorId(zoneId: ZoneId): number | null {
  if (!isInteriorZone(zoneId)) return null;
  const n = Number(zoneId.slice('int_bldg_'.length));
  return Number.isFinite(n) ? n : null;
}

/**
 * Maps every one of the 45 enterable overworld buildings to its handcrafted bespoke cutaway interior diorama GLB!
 */
export function resolveInteriorModelAsset(inst: WorldInstance): string {
  const a = inst.asset;
  const lbl = (inst.label || '').toLowerCase();

  if (a === 'terrain_tavern_inn') return 'int_golden_fleece_tavern';
  if (a === 'terrain_smithy_forge' || a === 'bldg_valfoix_armorer_house') return 'int_blacksmith_smithy';
  if (a === 'bldg_parish_rectory') return 'int_parish_rectory';
  if (a === 'bldg_herbalist_ostal') {
    return lbl.includes('scribe') ? 'int_merchant_guildhall' : 'int_herbalist_ostal';
  }
  if (a === 'bldg_valfoix_apothecary') return 'int_valfoix_apothecary';
  if (a === 'bldg_valfoix_tribunal_courthouse' || a === 'bldg_valfoix_chancellery') return 'int_tribunal_courthouse';
  if (a === 'bldg_village_bakery' || a === 'bldg_valfoix_south_bakery') return 'int_village_bakery';
  if (a === 'terrain_watermill' || a === 'bldg_grain_barn') return 'int_watermill_interior';
  if (
    a === 'bldg_maury_shepherd_ostal' ||
    a === 'bldg_switchback_ostal' ||
    a === 'bldg_abandoned_shepherd_hut' ||
    a === 'bldg_cheesemaker_bothy'
  ) {
    return lbl.includes('merchant') ? 'int_merchant_guildhall' : 'int_shepherd_ostal';
  }
  if (a === 'bldg_upper_weaver_ostal' || a === 'bldg_valfoix_silk_weaver') return 'int_weaver_silk_house';
  if (a === 'bldg_woodcutter_cottage' || a === 'bldg_forester_cabin') return 'int_woodcutter_forester';
  if (a === 'bldg_miller_farmhouse' || a === 'bldg_tenant_farm_ostal' || a === 'bldg_west_field_farmhouse') {
    return 'int_farmhouse_kitchen';
  }
  if (a === 'bldg_valfoix_carters_guildhall' || a === 'bldg_valfoix_counting_house') {
    return 'int_merchant_guildhall';
  }
  if (
    a === 'bldg_valfoix_watch_barracks' ||
    a === 'bldg_tollkeeper_cottage' ||
    a === 'bldg_ferryman_tollhouse' ||
    a === 'terrain_watchtower'
  ) {
    return 'int_watch_barracks_toll';
  }
  if (a === 'bldg_weeping_river_sanctum') return 'int_river_sanctum';
  return 'int_peasant_ostal';
}

/**
 * Resolves curated iconic townsfolk & shopkeepers who live and work INSIDE their bespoke building interiors!
 * Matches dynamically by building asset + region + label so EVERY procedurally generated world seed works 100%!
 */
export function resolveIndoorNpcsForBuilding(inst: WorldInstance): InteriorNpcSpec[] {
  const a = inst.asset;
  const reg = inst.region || '';
  const lbl = (inst.label || '').toLowerCase();

  if (a === 'bldg_parish_rectory' && reg === 'montaillou') {
    return [{ asset: 'npc_village_priest', label: 'Father Bernard Clergue', x: 7.0, z: 6.2, yaw: 0, region: 'montaillou' }];
  }
  if (a === 'bldg_herbalist_ostal' && reg === 'montaillou') {
    return [{ asset: 'npc_villager_woman', label: 'Beatrice de Planissoles', x: 6.6, z: 6.4, yaw: 0.15, region: 'montaillou' }];
  }
  if (a === 'bldg_village_bakery' && reg === 'montaillou') {
    return [{ asset: 'npc_villager_woman', label: 'Village Baker', x: 7.8, z: 6.6, yaw: -0.25, region: 'montaillou' }];
  }
  if (a === 'bldg_forester_cabin') {
    return [{ asset: 'npc_villager_man', label: 'Forest Woodcutter', x: 7.0, z: 6.7, yaw: 0, region: 'pine_crossroads' }];
  }
  if (a === 'bldg_miller_farmhouse') {
    return [{ asset: 'npc_villager_woman', label: "Miller's Wife", x: 6.8, z: 6.6, yaw: 0.1, region: 'wheat_farms' }];
  }
  if (a === 'bldg_ferryman_tollhouse') {
    return [{ asset: 'npc_villager_man', label: 'Old River Ferryman', x: 7.6, z: 6.7, yaw: -0.2, region: 'river_shrine' }];
  }
  if (a === 'terrain_tavern_inn') {
    return [
      { asset: 'npc_tavern_keeper', label: 'Gaston of the Golden Fleece', x: 8.2, z: 6.4, yaw: -0.25, region: 'valfoix' },
      { asset: 'npc_bard_troubadour', label: 'Occitan Tavern Troubadour', x: 8.8, z: 8.2, yaw: -1.1, region: 'valfoix' },
    ];
  }
  if (a === 'terrain_smithy_forge') {
    return [{ asset: 'npc_blacksmith', label: 'Master Guilhem the Smith', x: 7.4, z: 6.5, yaw: 0.1, region: 'valfoix' }];
  }
  if (a === 'bldg_valfoix_apothecary' || (lbl.includes('apothecary') && reg === 'valfoix')) {
    return [{ asset: 'npc_apothecary', label: 'Valfoix Master Apothecary', x: 7.0, z: 6.4, yaw: 0, region: 'valfoix' }];
  }
  if (a === 'bldg_valfoix_tribunal_courthouse') {
    return [{ asset: 'npc_inquisitor', label: 'Brother Matthieu (Inquisitor)', x: 7.0, z: 6.4, yaw: 0, region: 'valfoix' }];
  }
  return [];
}

/**
 * Overworld NPC labels that have been moved indoors (kept out of outdoor street streaming if still present).
 */
export const MOVED_INDOOR_NPC_LABELS = new Set<string>([
  'Father Bernard Clergue',
  'Beatrice de Planissoles',
  'Village Baker',
  'Forest Woodcutter',
  "Miller's Wife",
  'Old River Ferryman',
  'Gaston of the Golden Fleece',
  'Occitan Tavern Troubadour',
  'Master Guilhem the Smith',
  'Valfoix Master Apothecary',
  'Brother Matthieu (Inquisitor)',
]);

function getInteriorLightsForModel(modelAsset: string): InteriorLightSpec[] {
  if (modelAsset === 'int_blacksmith_smithy') {
    return [
      { hex: 0xff6b24, x: 7.0, y: 2.2, z: 4.2, intensity: 28, dist: 16, flicker: true },
      { hex: 0xffb866, x: 7.0, y: 3.2, z: 8.2, intensity: 14, dist: 14, flicker: false },
    ];
  }
  if (modelAsset === 'int_valfoix_apothecary') {
    return [
      { hex: 0x38e8ff, x: 5.0, y: 2.0, z: 5.5, intensity: 16, dist: 12, flicker: false },
      { hex: 0xffb85c, x: 7.8, y: 2.9, z: 7.4, intensity: 18, dist: 15, flicker: true },
    ];
  }
  if (modelAsset === 'int_river_sanctum') {
    return [
      { hex: 0x67e8f9, x: 7.0, y: 1.8, z: 5.4, intensity: 16, dist: 12, flicker: false },
      { hex: 0xffb454, x: 7.0, y: 2.6, z: 8.0, intensity: 16, dist: 14, flicker: true },
    ];
  }
  if (modelAsset === 'int_tribunal_courthouse' || modelAsset === 'int_parish_rectory') {
    return [
      { hex: 0xffb85c, x: 7.0, y: 2.8, z: 4.6, intensity: 22, dist: 15, flicker: true },
      { hex: 0xffe4b5, x: 7.0, y: 3.4, z: 8.4, intensity: 15, dist: 14, flicker: false },
    ];
  }
  return [
    { hex: 0xff9a3c, x: 6.4, y: 2.0, z: 4.5, intensity: 24, dist: 15, flicker: true },
    { hex: 0xffcf88, x: 7.4, y: 3.2, z: 8.2, intensity: 15, dist: 14, flicker: false },
  ];
}

export function getInteriorMeta(zoneId: ZoneId, worldData: WorldData): InteriorMeta | null {
  const idx = getBuildingIndexFromInteriorId(zoneId);
  if (idx === null) return null;
  const ow = worldData.zones.overworld;
  const inst = ow?.instances[idx];
  if (!inst) return null;

  const name =
    inst.label && inst.label.trim().length > 0
      ? inst.label
      : inst.asset
          .replace(/^(bldg_|terrain_)/, '')
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());

  const modelAsset = resolveInteriorModelAsset(inst);
  // Front doorstep directly outside the building's local +Z facade
  const exitX = inst.x + Math.sin(inst.yaw || 0) * 3.4;
  const exitZ = inst.z + Math.cos(inst.yaw || 0) * 3.4;

  return {
    zoneId,
    buildingIndex: idx,
    name,
    modelAsset,
    parentRegion: inst.region || 'montaillou',
    exitX,
    exitZ,
    npcs: resolveIndoorNpcsForBuilding(inst),
    lights: getInteriorLightsForModel(modelAsset),
  };
}

/**
 * Solid furniture footprints inside each cutaway interior diorama GLB (x in 5..9, z in 6..10),
 * measured directly from the 3D vertices so heroes never walk through pews, tables, counters, or millstones!
 */
const INTERIOR_FURNITURE_BLOCKS: Record<string, Array<[number, number]>> = {
  int_farmhouse_kitchen: [[5, 6], [5, 8]],
  int_golden_fleece_tavern: [[5, 7], [5, 8], [5, 9]],
  int_parish_rectory: [[5, 6], [5, 7], [5, 8], [5, 9], [9, 7], [9, 9]],
  int_peasant_ostal: [[5, 6], [5, 7], [5, 8]],
  int_tribunal_courthouse: [[9, 6], [9, 7], [9, 8]],
  int_valfoix_apothecary: [[9, 6]],
  int_village_bakery: [[9, 6], [9, 10]],
  int_watch_barracks_toll: [[5, 6], [5, 8], [5, 9], [9, 7]],
  int_watermill_interior: [[5, 6], [6, 6]],
};

/**
 * Generates a lightweight, walkable 14x14 cutaway tabletop interior WorldZoneData on the fly
 * (zero JSON bloat, 100% compatible with Pathfinding, WorldStreamer, Dialogue, Shops & Save/Load!).
 */
export function buildInteriorZoneData(zoneId: ZoneId, worldData: WorldData): WorldZoneData | null {
  const meta = getInteriorMeta(zoneId, worldData);
  if (!meta) return null;

  const W = 14;
  const D = 14;
  const height = new Array<number>(W * D).fill(0);
  const tileType = new Array<number>(W * D).fill(12); // outer void unwalkable
  const blockedSet = new Set<number>();

  // Room interior centered at (7, 7):
  // Open walkable center: x in [5..9], z in [6..10], plus south doorway x in [6..8], z = 11!
  for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) {
      const idx = z * W + x;
      const inFloor = x >= 5 && x <= 9 && z >= 6 && z <= 10;
      const inDoor = x >= 6 && x <= 8 && z === 11;
      if (inFloor || inDoor) {
        tileType[idx] = 4; // warm stone/plank interior floor
      } else {
        blockedSet.add(idx);
      }
    }
  }

  // Block solid interior furniture (pews, tables, counters, shelves, millstones) without ever blocking NPCs or doorway
  const npcTiles = new Set(meta.npcs.map((n) => `${Math.round(n.x)},${Math.round(n.z)}`));
  for (const [fx, fz] of INTERIOR_FURNITURE_BLOCKS[meta.modelAsset] ?? []) {
    if (npcTiles.has(`${fx},${fz}`)) continue;
    blockedSet.add(fz * W + fx);
  }
  const blockedTiles = [...blockedSet];

  const instances: WorldInstance[] = [
    // 1. Handcrafted cutaway interior room diorama centered at (7, 0, 7)
    {
      asset: meta.modelAsset,
      x: 7.0,
      y: 0.0,
      z: 7.0,
      yaw: 0,
      scale: 1.0,
      region: meta.parentRegion,
      label: meta.name,
    },
    // 2. Interactive South Doorway Exit Portal (invisible proxy / warm threshold marker at 7, 11.1)
    {
      asset: 'prop_stone_milestone_cairn',
      x: 7.0,
      y: -10.0, // Hidden underground mesh; WorldStreamer renders warm exit threshold beacon ring at y=0.04!
      z: 11.15,
      yaw: 0,
      scale: 0.01,
      region: meta.parentRegion,
      label: `Exit to ${meta.parentRegion.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}`,
    },
  ];

  // 3. Add any NPCs who live & work inside this building!
  for (const npc of meta.npcs) {
    instances.push({
      asset: npc.asset,
      x: npc.x,
      y: 0.0,
      z: npc.z,
      yaw: npc.yaw,
      scale: 1.0,
      region: npc.region,
      label: npc.label,
    });
  }

  return {
    id: zoneId,
    name: meta.name,
    width: W,
    depth: D,
    chunkSize: 14,
    waterLevel: -10,
    height,
    tileType,
    blockedTiles,
    instances,
  };
}
