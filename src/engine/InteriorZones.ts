import type { WorldData, WorldInstance, WorldZoneData, ZoneId } from '../core/types';

export interface InteriorNpcSpec { asset: string; label: string; x: number; z: number; yaw: number; region: string; }
export interface InteriorLightSpec { hex: number; x: number; y: number; z: number; intensity: number; dist: number; flicker?: boolean; }
export interface InteriorMeta {
  zoneId: ZoneId; buildingIndex: number; name: string; modelAsset: string; parentRegion: string;
  exitX: number; exitZ: number; npcs: InteriorNpcSpec[]; lights: InteriorLightSpec[];
}

export const ENTERABLE_TERRAIN_BUILDINGS = new Set([
  'terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill', 'terrain_watchtower',
]);

export const isInteriorZone = (zoneId: ZoneId | string): boolean => typeof zoneId === 'string' && zoneId.startsWith('int_bldg_');
export const isEnterableBuildingAsset = (asset: string): boolean => asset.startsWith('bldg_') || ENTERABLE_TERRAIN_BUILDINGS.has(asset);
export const getInteriorIdForBuilding = (buildingIndex: number): ZoneId => `int_bldg_${buildingIndex}`;
export function getBuildingIndexFromInteriorId(zoneId: ZoneId): number | null {
  if (!isInteriorZone(zoneId)) return null;
  const n = Number(zoneId.slice('int_bldg_'.length));
  return Number.isFinite(n) ? n : null;
}

const MODEL_BY_ASSET: Record<string, string> = {
  terrain_tavern_inn: 'int_golden_fleece_tavern',
  terrain_smithy_forge: 'int_blacksmith_smithy', bldg_valfoix_armorer_house: 'int_blacksmith_smithy',
  bldg_parish_rectory: 'int_parish_rectory', bldg_valfoix_apothecary: 'int_valfoix_apothecary',
  bldg_valfoix_tribunal_courthouse: 'int_tribunal_courthouse', bldg_valfoix_chancellery: 'int_tribunal_courthouse',
  bldg_village_bakery: 'int_village_bakery', bldg_valfoix_south_bakery: 'int_village_bakery',
  terrain_watermill: 'int_watermill_interior', bldg_grain_barn: 'int_watermill_interior',
  bldg_upper_weaver_ostal: 'int_weaver_silk_house', bldg_valfoix_silk_weaver: 'int_weaver_silk_house',
  bldg_woodcutter_cottage: 'int_woodcutter_forester', bldg_forester_cabin: 'int_woodcutter_forester',
  bldg_miller_farmhouse: 'int_farmhouse_kitchen', bldg_tenant_farm_ostal: 'int_farmhouse_kitchen', bldg_west_field_farmhouse: 'int_farmhouse_kitchen',
  bldg_valfoix_carters_guildhall: 'int_merchant_guildhall', bldg_valfoix_counting_house: 'int_merchant_guildhall',
  bldg_valfoix_watch_barracks: 'int_watch_barracks_toll', bldg_tollkeeper_cottage: 'int_watch_barracks_toll',
  bldg_ferryman_tollhouse: 'int_watch_barracks_toll', terrain_watchtower: 'int_watch_barracks_toll',
  bldg_weeping_river_sanctum: 'int_river_sanctum',
};
const SHEPHERD_BUILDINGS = new Set(['bldg_maury_shepherd_ostal', 'bldg_switchback_ostal', 'bldg_abandoned_shepherd_hut', 'bldg_cheesemaker_bothy']);

export function resolveInteriorModelAsset(inst: WorldInstance): string {
  const lbl = (inst.label || '').toLowerCase();
  if (inst.asset === 'bldg_herbalist_ostal') return lbl.includes('scribe') ? 'int_merchant_guildhall' : 'int_herbalist_ostal';
  if (SHEPHERD_BUILDINGS.has(inst.asset)) return lbl.includes('merchant') ? 'int_merchant_guildhall' : 'int_shepherd_ostal';
  return MODEL_BY_ASSET[inst.asset] ?? 'int_peasant_ostal';
}

export function resolveIndoorNpcsForBuilding(inst: WorldInstance): InteriorNpcSpec[] {
  const a = inst.asset, reg = inst.region || '', lbl = (inst.label || '').toLowerCase();
  if (a === 'bldg_parish_rectory' && reg === 'montaillou') return [{ asset: 'npc_village_priest', label: 'Father Bernard Clergue', x: 7, z: 6, yaw: 0, region: 'montaillou' }];
  if (a === 'bldg_herbalist_ostal' && reg === 'montaillou') return [{ asset: 'npc_villager_woman', label: 'Beatrice de Planissoles', x: 7, z: 6, yaw: 0.15, region: 'montaillou' }];
  if (a === 'bldg_village_bakery' && reg === 'montaillou') return [{ asset: 'npc_villager_woman', label: 'Village Baker', x: 8, z: 7, yaw: -0.25, region: 'montaillou' }];
  if (a === 'bldg_forester_cabin') return [{ asset: 'npc_villager_man', label: 'Forest Woodcutter', x: 7, z: 7, yaw: 0, region: 'pine_crossroads' }];
  if (a === 'bldg_miller_farmhouse') return [{ asset: 'npc_villager_woman', label: "Miller's Wife", x: 7, z: 7, yaw: 0.1, region: 'wheat_farms' }];
  if (a === 'bldg_ferryman_tollhouse') return [{ asset: 'npc_villager_man', label: 'Old River Ferryman', x: 8, z: 7, yaw: -0.2, region: 'river_shrine' }];
  if (a === 'terrain_tavern_inn') return [
    { asset: 'npc_tavern_keeper', label: 'Gaston of the Golden Fleece', x: 8, z: 6, yaw: -0.25, region: 'valfoix' },
    { asset: 'npc_bard_troubadour', label: 'Occitan Tavern Troubadour', x: 9, z: 8, yaw: -1.1, region: 'valfoix' },
  ];
  if (a === 'terrain_smithy_forge') return [{ asset: 'npc_blacksmith', label: 'Master Guilhem the Smith', x: 7, z: 6, yaw: 0.1, region: 'valfoix' }];
  if (a === 'bldg_valfoix_apothecary' || (lbl.includes('apothecary') && reg === 'valfoix')) return [{ asset: 'npc_apothecary', label: 'Valfoix Master Apothecary', x: 7, z: 6, yaw: 0, region: 'valfoix' }];
  if (a === 'bldg_valfoix_tribunal_courthouse') return [{ asset: 'npc_inquisitor', label: 'Brother Matthieu (Inquisitor)', x: 7, z: 6, yaw: 0, region: 'valfoix' }];
  return [];
}

export const MOVED_INDOOR_NPC_LABELS = new Set<string>([
  'Father Bernard Clergue', 'Beatrice de Planissoles', 'Village Baker', 'Forest Woodcutter', "Miller's Wife",
  'Old River Ferryman', 'Gaston of the Golden Fleece', 'Occitan Tavern Troubadour', 'Master Guilhem the Smith',
  'Valfoix Master Apothecary', 'Brother Matthieu (Inquisitor)',
]);

const LIGHTS_BY_MODEL: Record<string, InteriorLightSpec[]> = {
  int_blacksmith_smithy: [{ hex: 0xff6b24, x: 7, y: 2.2, z: 4.2, intensity: 28, dist: 16, flicker: true }, { hex: 0xffb866, x: 7, y: 3.2, z: 8.2, intensity: 14, dist: 14, flicker: false }],
  int_valfoix_apothecary: [{ hex: 0x38e8ff, x: 5, y: 2.0, z: 5.5, intensity: 16, dist: 12, flicker: false }, { hex: 0xffb85c, x: 7.8, y: 2.9, z: 7.4, intensity: 18, dist: 15, flicker: true }],
  int_river_sanctum: [{ hex: 0x67e8f9, x: 7, y: 1.8, z: 5.4, intensity: 16, dist: 12, flicker: false }, { hex: 0xffb454, x: 7, y: 2.6, z: 8.0, intensity: 16, dist: 14, flicker: true }],
  int_tribunal_courthouse: [{ hex: 0xffb85c, x: 7, y: 2.8, z: 4.6, intensity: 22, dist: 15, flicker: true }, { hex: 0xffe4b5, x: 7, y: 3.4, z: 8.4, intensity: 15, dist: 14, flicker: false }],
  int_parish_rectory: [{ hex: 0xffb85c, x: 7, y: 2.8, z: 4.6, intensity: 22, dist: 15, flicker: true }, { hex: 0xffe4b5, x: 7, y: 3.4, z: 8.4, intensity: 15, dist: 14, flicker: false }],
};
const DEFAULT_LIGHTS: InteriorLightSpec[] = [
  { hex: 0xff9a3c, x: 6.4, y: 2.0, z: 4.5, intensity: 24, dist: 15, flicker: true },
  { hex: 0xffcf88, x: 7.4, y: 3.2, z: 8.2, intensity: 15, dist: 14, flicker: false },
];

export function getInteriorMeta(zoneId: ZoneId, worldData: WorldData): InteriorMeta | null {
  const idx = getBuildingIndexFromInteriorId(zoneId);
  const inst = idx !== null ? worldData.zones.overworld?.instances[idx] : undefined;
  if (idx === null || !inst) return null;
  const name = inst.label?.trim() || inst.asset.replace(/^(bldg_|terrain_)/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const modelAsset = resolveInteriorModelAsset(inst);
  return {
    zoneId, buildingIndex: idx, name, modelAsset, parentRegion: inst.region || 'montaillou',
    exitX: Math.round(inst.x + Math.sin(inst.yaw || 0) * 3.4), exitZ: Math.round(inst.z + Math.cos(inst.yaw || 0) * 3.4),
    npcs: resolveIndoorNpcsForBuilding(inst), lights: LIGHTS_BY_MODEL[modelAsset] ?? DEFAULT_LIGHTS,
  };
}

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

export function buildInteriorZoneData(zoneId: ZoneId, worldData: WorldData, extraNpcs: InteriorNpcSpec[] = []): WorldZoneData | null {
  const meta = getInteriorMeta(zoneId, worldData);
  if (!meta) return null;
  const W = 14, D = 14, height = new Array<number>(W * D).fill(0), tileType = new Array<number>(W * D).fill(12);
  const blockedSet = new Set<number>();
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const idx = z * W + x;
    if ((x >= 5 && x <= 9 && z >= 6 && z <= 10) || (x >= 6 && x <= 8 && z === 11)) tileType[idx] = 4;
    else blockedSet.add(idx);
  }
  const npcTiles = new Set(meta.npcs.map((n) => `${Math.round(n.x)},${Math.round(n.z)}`));
  for (const [fx, fz] of INTERIOR_FURNITURE_BLOCKS[meta.modelAsset] ?? []) {
    if (!npcTiles.has(`${fx},${fz}`)) blockedSet.add(fz * W + fx);
  }
  const placedExtras: InteriorNpcSpec[] = [];
  for (const ex of extraNpcs) {
    let chosen: [number, number] | null = null;
    for (const [tx, tz] of [[6, 7], [8, 7], [6, 8], [8, 8], [7, 7], [9, 8], [5, 7], [6, 6], [8, 6]] as const) {
      if (!blockedSet.has(tz * W + tx) && !npcTiles.has(`${tx},${tz}`)) { chosen = [tx, tz]; break; }
    }
    if (chosen) {
      npcTiles.add(`${chosen[0]},${chosen[1]}`);
      placedExtras.push({ ...ex, x: chosen[0], z: chosen[1], yaw: Math.atan2(7 - chosen[0], 9 - chosen[1]) });
    }
  }
  const exitName = meta.parentRegion.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const allNpcs = [...meta.npcs, ...placedExtras];
  const instances: WorldInstance[] = [
    { asset: meta.modelAsset, x: 7, y: 0, z: 7, yaw: 0, scale: 1, region: meta.parentRegion, label: meta.name },
    { asset: 'prop_stone_milestone_cairn', x: 7, y: -10, z: 11.15, yaw: 0, scale: 0.01, region: meta.parentRegion, label: `Exit to ${exitName}` },
    ...allNpcs.map((n) => ({ asset: n.asset, x: n.x, y: 0, z: n.z, yaw: n.yaw, scale: 1, region: n.region, label: n.label })),
  ];
  return { id: zoneId, name: meta.name, width: W, depth: D, chunkSize: 14, waterLevel: -10, height, tileType, blockedTiles: [...blockedSet], instances };
}
