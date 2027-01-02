import type { FurnitureStyle, WorldData, WorldInstance, WorldPickupData, WorldZoneData, ZoneId } from '../core/types';
import { getAssetFootprint } from '../world/footprints';
export interface InteriorNpcSpec { asset: string; label: string; x: number; z: number; yaw: number; region: string; }
export interface InteriorLightSpec { hex: number; x: number; y: number; z: number; intensity: number; dist: number; flicker?: boolean; }
export interface InteriorMeta {
  zoneId: ZoneId; buildingIndex: number; name: string; modelAsset: string; parentRegion: string;
  camDist: number; exitX: number; exitZ: number; npcs: InteriorNpcSpec[]; lights: InteriorLightSpec[];
}
export const ENTERABLE_TERRAIN_BUILDINGS = new Set([
  'terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill', 'terrain_watchtower',
  'kit_occitan_ostal_a', 'kit_occitan_ostal_b', 'kit_alpine_buron_hut', 'kit_comus_bell_chapel',
  'kit_valfoix_parish_church', 'kit_castellas_garrison_hall', 'kit_thermal_arcaded_hospice',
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
  terrain_cottage: 'int_clergue_ostal', terrain_tavern_inn: 'int_golden_fleece_tavern', terrain_smithy_forge: 'int_blacksmith_smithy',
  terrain_watermill: 'int_watermill_interior', terrain_watchtower: 'int_signal_watchtower', bldg_parish_rectory: 'int_parish_rectory',
  bldg_woodcutter_cottage: 'int_woodcutter_forester', bldg_east_pasture_ostal: 'int_ostal_beekeeper_orchard', bldg_montaillou_chateau: 'int_montaillou_chateau',
  bldg_valfoix_carters_guildhall: 'int_carters_guildhall', bldg_valfoix_armorer_house: 'int_armorer_townhouse', bldg_valfoix_counting_house: 'int_merchant_guildhall',
  bldg_valfoix_apothecary: 'int_valfoix_apothecary', bldg_valfoix_silk_weaver: 'int_weaver_silk_house', bldg_valfoix_south_bakery: 'int_valfoix_south_bakery',
  bldg_valfoix_tribunal_courthouse: 'int_tribunal_courthouse', bldg_valfoix_chancellery: 'int_valfoix_chancellery', bldg_valfoix_watch_barracks: 'int_watch_barracks_toll',
  bldg_miller_farmhouse: 'int_farmhouse_kitchen', bldg_grain_barn: 'int_grain_barn', bldg_tenant_farm_ostal: 'int_tenant_farm_ostal',
  bldg_west_field_farmhouse: 'int_west_field_farmhouse', bldg_switchback_ostal: 'int_switchback_ostal', bldg_abandoned_shepherd_hut: 'int_abandoned_shepherd_hut',
  bldg_cheesemaker_bothy: 'int_cheesemaker_bothy', bldg_forester_cabin: 'int_forester_cabin', bldg_ferryman_tollhouse: 'int_ferryman_tollhouse',
  bldg_carnesses_chapel: 'int_carnesses_chapel',
  kit_valfoix_parish_church: 'int_carnesses_chapel', kit_comus_bell_chapel: 'int_carnesses_chapel',
  kit_castellas_garrison_hall: 'int_watch_barracks_toll', kit_thermal_arcaded_hospice: 'int_ax_thermal_bathhouse',
  kit_alpine_buron_hut: 'int_comus_shepherd_borde', kit_occitan_ostal_a: 'int_peasant_ostal', kit_occitan_ostal_b: 'int_montaillou_weaver',
};
const KIT_OSTAL_POOLS: Record<string, string[]> = {
  montaillou: ['int_montaillou_weaver', 'int_ostal_dairy_pasture', 'int_ostal_cooper_cellar', 'int_ostal_potter_kiln', 'int_ostal_beekeeper_orchard', 'int_peasant_ostal'],
  valfoix: ['int_townhouse_draper_tailor', 'int_townhouse_dyer_fuller', 'int_townhouse_spice_merchant', 'int_suburb_cobbler_leather', 'int_suburb_stonemason'],
  prades_village: ['int_prades_tavernier_loom', 'int_prades_maury_kin', 'int_montaillou_weaver', 'int_ostal_dairy_pasture'],
  ax_les_thermes: ['int_townhouse_draper_tailor', 'int_townhouse_spice_merchant', 'int_suburb_cobbler_leather', 'int_suburb_stonemason'],
  comus_pastures: ['int_comus_shepherd_borde', 'int_cheesemaker_bothy', 'int_shepherd_ostal'],
  camurac_frontier: ['int_camurac_frontier_post'],
  hamlet_switchback: ['int_switchback_ostal'],
};
export function resolveInteriorModelAsset(inst: WorldInstance): string {
  const a = inst.asset, r = inst.region || '', lbl = (inst.label || '').toLowerCase();
  if (a === 'bldg_carnesses_chapel' || a === 'kit_valfoix_parish_church' || a === 'kit_comus_bell_chapel') return 'int_carnesses_chapel';
  if (a === 'kit_castellas_garrison_hall') return 'int_watch_barracks_toll';
  if (a === 'kit_thermal_arcaded_hospice') return 'int_ax_thermal_bathhouse';
  if (a === 'kit_alpine_buron_hut') {
    const bp = ['int_comus_shepherd_borde', 'int_cheesemaker_bothy', 'int_shepherd_ostal'];
    return bp[Math.abs(Math.round(inst.x * 3 + inst.z * 7)) % bp.length];
  }
  if (a === 'kit_occitan_ostal_a' || a === 'kit_occitan_ostal_b') {
    const pool = KIT_OSTAL_POOLS[r] ?? ['int_peasant_ostal', 'int_shepherd_ostal', 'int_ostal_cooper_cellar'];
    return pool[Math.abs(Math.round(inst.x * 5 + inst.z * 11)) % pool.length];
  }
  if (r === 'montaillou' && lbl.includes('lizier')) return 'int_montaillou_lizier_ostal';
  if (r === 'montaillou' && lbl.includes('fort')) return 'int_montaillou_fort_ostal';
  if (r === 'prades_village') return lbl.includes('maury') ? 'int_prades_maury_kin' : 'int_prades_tavernier_loom';
  if (r === 'comus_pastures') return 'int_comus_shepherd_borde';
  if (r === 'camurac_frontier') return 'int_camurac_frontier_post';
  if (r === 'ax_les_thermes') return lbl.includes('bath') || lbl.includes('thermal') ? 'int_ax_thermal_bathhouse' : 'int_ax_authie_notary';
  if (r === 'montsegur_crag') return 'int_montsegur_hermitage';
  if (a === 'bldg_herbalist_ostal') return r === 'valfoix' || lbl.includes('scribe') ? 'int_scribe_house' : 'int_herbalist_ostal';
  if (a === 'bldg_upper_weaver_ostal') return r === 'valfoix' ? 'int_townhouse_draper_tailor' : 'int_montaillou_weaver';
  if (a === 'bldg_maury_shepherd_ostal') return r === 'valfoix' || lbl.includes('merchant') ? 'int_townhouse_spice_merchant' : 'int_shepherd_ostal';
  if (a === 'bldg_southwest_ostal') return r === 'valfoix' ? 'int_townhouse_dyer_fuller' : 'int_peasant_ostal';
  if (a === 'bldg_west_pasture_ostal') return r === 'valfoix' ? 'int_suburb_market_gardener' : 'int_ostal_dairy_pasture';
  if (a === 'bldg_village_bakery') return r === 'valfoix' || lbl.includes('chandler') ? 'int_chandler_house' : 'int_village_bakery';
  if (a === 'bldg_east_lane_ostal') return r === 'valfoix' ? 'int_suburb_cobbler_leather' : 'int_ostal_cooper_cellar';
  if (a === 'bldg_southeast_ostal') return r === 'valfoix' ? 'int_suburb_stonemason' : 'int_ostal_potter_kiln';
  if (a === 'bldg_tollkeeper_cottage') return r === 'silver_mines' || lbl.includes('assay') ? 'int_quarry_assay_hut' : 'int_tollkeeper_cottage';
  if (a === 'bldg_weeping_river_sanctum') return r === 'sunken_abbey' || lbl.includes('abbey') ? 'int_abbey_scriptorium' : 'int_river_sanctum';
  return MODEL_BY_ASSET[a] ?? 'int_peasant_ostal';
}
export function resolveIndoorNpcsForBuilding(inst: WorldInstance): InteriorNpcSpec[] {
  const a = inst.asset, reg = inst.region || '', lbl = (inst.label || '').toLowerCase();
  if (a === 'bldg_parish_rectory' && reg === 'montaillou') return [{ asset: 'npc_village_priest', label: 'Father Bernard Clergue', x: 7, z: 6, yaw: 0, region: 'montaillou' }];
  if (a === 'bldg_herbalist_ostal' && reg === 'montaillou') return [{ asset: 'npc_villager_woman', label: 'Beatrice de Planissoles', x: 7, z: 6, yaw: 0.15, region: 'montaillou' }];
  if (a === 'bldg_village_bakery' && reg === 'montaillou') return [{ asset: 'npc_villager_woman', label: 'Village Baker', x: 8, z: 7, yaw: -0.25, region: 'montaillou' }];
  if (a === 'bldg_forester_cabin') return [{ asset: 'npc_villager_man', label: 'Forest Woodcutter', x: 7, z: 7, yaw: 0, region: 'pine_crossroads' }];
  if (a === 'bldg_miller_farmhouse') return [{ asset: 'npc_villager_woman', label: "Miller's Wife", x: 7, z: 7, yaw: 0.1, region: 'wheat_farms' }];
  if (a === 'bldg_ferryman_tollhouse') return [{ asset: 'npc_villager_man', label: 'Old River Ferryman', x: 8, z: 7, yaw: -0.2, region: 'river_shrine' }];
  if (a === 'terrain_tavern_inn') return [{ asset: 'npc_tavern_keeper', label: 'Gaston of the Golden Fleece', x: 8, z: 6, yaw: -0.25, region: 'valfoix' }, { asset: 'npc_bard_troubadour', label: 'Occitan Tavern Troubadour', x: 9, z: 8, yaw: -1.1, region: 'valfoix' }];
  if (a === 'terrain_smithy_forge') return [{ asset: 'npc_blacksmith', label: 'Master Guilhem the Smith', x: 7, z: 6, yaw: Math.PI, region: 'valfoix' }];
  if (a === 'bldg_valfoix_apothecary' || (lbl.includes('apothecary') && reg === 'valfoix')) return [{ asset: 'npc_apothecary', label: 'Valfoix Master Apothecary', x: 7, z: 6, yaw: 0, region: 'valfoix' }];
  if (a === 'bldg_valfoix_tribunal_courthouse') return [{ asset: 'npc_inquisitor', label: 'Brother Matthieu (Inquisitor)', x: 7, z: 6, yaw: 0, region: 'valfoix' }];
  if (a === 'bldg_montaillou_chateau') return [{ asset: 'npc_city_guard', label: 'Castellan Bailiff of Foix', x: 7, z: 6, yaw: 0, region: 'montaillou' }];
  if (a === 'bldg_carnesses_chapel') return [{ asset: 'npc_village_priest', label: 'Sacristan Guilhem Benet', x: 7, z: 6, yaw: 0, region: 'montaillou' }];
  if (reg === 'montaillou' && lbl.includes('lizier')) return [{ asset: 'npc_villager_woman', label: 'Grazide Lizier', x: 7, z: 7, yaw: 0, region: 'montaillou' }];
  if (reg === 'montaillou' && lbl.includes('fort')) return [{ asset: 'npc_villager_man', label: 'Guillaume Fort', x: 7, z: 7, yaw: 0, region: 'montaillou' }];
  if (reg === 'prades_village' && !lbl.includes('maury')) return [{ asset: 'npc_villager_man', label: 'Prades Tavernier', x: 7, z: 7, yaw: 0, region: 'prades_village' }];
  if (reg === 'camurac_frontier') return [{ asset: 'npc_inquisitor', label: 'Gaillard de Pomies (Sub-Inquisitor)', x: 7, z: 7, yaw: 0, region: 'camurac_frontier' }];
  if (reg === 'ax_les_thermes' && !lbl.includes('bath') && !lbl.includes('thermal')) return [{ asset: 'npc_merchant', label: 'Arnaud Sicre (Cobbler Spy)', x: 7, z: 7, yaw: 0, region: 'ax_les_thermes' }];
  if (reg === 'montsegur_crag') return [{ asset: 'npc_village_priest', label: 'Hermit of the Pog', x: 7, z: 7, yaw: 0, region: 'montsegur_crag' }];
  return [];
}
export const MOVED_INDOOR_NPC_LABELS = new Set<string>([
  'Father Bernard Clergue', 'Beatrice de Planissoles', 'Village Baker', 'Forest Woodcutter', "Miller's Wife", 'Old River Ferryman',
  'Gaston of the Golden Fleece', 'Occitan Tavern Troubadour', 'Master Guilhem the Smith', 'Valfoix Master Apothecary', 'Brother Matthieu (Inquisitor)',
]);
const mkL = (hex: number, x: number, y: number, z: number, intensity: number, dist: number, flicker = false): InteriorLightSpec => ({ hex, x, y, z, intensity, dist, flicker });
const LIGHTS_BY_MODEL: Record<string, InteriorLightSpec[]> = {
  int_abandoned_shepherd_hut: [mkL(0x8fb8d8, 7.4, 3.1, 6.4, 16, 14), mkL(0x6b849e, 6.2, 2.2, 9.2, 10, 12)],
  int_signal_watchtower: [mkL(0xa855f7, 4.5, 2.1, 7.6, 22, 14, true), mkL(0xffb85c, 8.6, 3.0, 5.5, 14, 14)],
  int_abbey_scriptorium: [mkL(0xa6c4d8, 9.2, 3.4, 4.0, 14, 14), mkL(0xffc66e, 6.4, 2.6, 6.8, 18, 15, true)],
  int_montaillou_chateau: [mkL(0xff9436, 7, 2.4, 3.2, 28, 18, true), mkL(0xffe0a8, 7, 3.7, 7.6, 18, 17)],
  int_blacksmith_smithy: [mkL(0xff6b24, 7, 2.2, 4.2, 28, 16, true), mkL(0xffb866, 7, 3.2, 8.2, 14, 14)],
  int_quarry_assay_hut: [mkL(0xff6f24, 4.4, 2.0, 5.0, 24, 15, true), mkL(0xcfe2f0, 8.4, 3.0, 8.2, 13, 13)],
  int_valfoix_apothecary: [mkL(0x38e8ff, 5, 2.0, 5.5, 16, 12), mkL(0xffb85c, 7.8, 2.9, 7.4, 18, 15, true)],
  int_river_sanctum: [mkL(0x67e8f9, 7, 1.8, 5.4, 16, 12), mkL(0xffb454, 7, 2.6, 8.0, 16, 14, true)],
  int_chandler_house: [mkL(0xffc858, 6.6, 2.2, 4.6, 26, 15, true), mkL(0xffe2a0, 7.2, 3.1, 8.0, 16, 14)],
  int_ostal_potter_kiln: [mkL(0xff6e28, 4.4, 2.0, 5.2, 24, 15, true), mkL(0xffd292, 7.8, 3.0, 8.0, 15, 14)],
  int_valfoix_south_bakery: [mkL(0xff7828, 5.8, 2.2, 4.6, 26, 16, true), mkL(0xffd89c, 7.4, 3.2, 8.2, 15, 14)],
  int_tribunal_courthouse: [mkL(0xffb85c, 7, 2.8, 4.6, 22, 15, true), mkL(0xffe4b5, 7, 3.4, 8.4, 15, 14)],
  int_parish_rectory: [mkL(0xffb85c, 7, 2.8, 4.6, 22, 15, true), mkL(0xffe4b5, 7, 3.4, 8.4, 15, 14)],
  int_carnesses_chapel: [mkL(0xffcb74, 6.8, 2.6, 3.8, 24, 16, true), mkL(0xd8e4f0, 7.2, 3.5, 8.2, 16, 16)],
  int_ax_thermal_bathhouse: [mkL(0x4be6ee, 7, 1.9, 6.4, 20, 14), mkL(0xffaa4c, 4.2, 2.2, 4.6, 18, 14, true)],
  int_montsegur_hermitage: [mkL(0xffb858, 5.2, 2.2, 5.0, 20, 14, true), mkL(0xc6d8ec, 7.4, 3.2, 7.8, 14, 14)],
  int_camurac_frontier_post: [mkL(0xff9c44, 6.6, 2.3, 4.6, 22, 15, true), mkL(0xdce6f2, 7.4, 3.2, 8.2, 15, 14)],
};
const DEFAULT_LIGHTS: InteriorLightSpec[] = [mkL(0xff9a3c, 6.4, 2.0, 4.5, 24, 15, true), mkL(0xffcf88, 7.4, 3.2, 8.2, 15, 14)];
type SlotSpec = [number, number, number, FurnitureStyle];
type InteriorDef = [number, number[], [SlotSpec, SlotSpec, SlotSpec]];
const INTERIOR_DEFS: Record<string, InteriorDef> = {
  int_abandoned_shepherd_hut: [11.6, [0,0,0,0,0x20,0x1a0,0x1e0,0x1c0,0x3c0,0x1c0], [[4.08,7.2,1.57,'study_table'],[5.2,5.47,0,'workbench'],[8.9,10.58,3.14,'chest_coffer']]],
  int_abbey_scriptorium: [14.2, [0,0xff8,0xff8,0x3e0,0x3e0,0x3e0,0x3e0,0xff8,0xff8,0x1c0], [[7,2.82,0,'lectern'],[4.4,2.74,0,'bookshelf'],[11.84,4.45,-1.57,'shrine_cabinet']]],
  int_armorer_townhouse: [13.2, [0,0,0,0x7f0,0xff8,0xff8,0xff8,0xff8,0xff8,0x1c0], [[2.77,7.4,1.57,'workbench'],[11.22,7.4,-1.57,'study_table'],[9.8,10.58,3.14,'chest_coffer']]],
  int_blacksmith_smithy: [13.4, [0,0,0x200,0x230,0x3f0,0x3f0,0x3e0,0x3f0,0x3f0,0x1c0], [[4.55,10.42,3.14,'workbench'],[8.55,10.42,3.14,'study_table'],[3.15,10.48,3.14,'chest_coffer']]],
  int_carters_guildhall: [14, [0,0xf88,0xff0,0xff8,0x618,0x618,0x638,0xff8,0xff8,0x1c0], [[9.8,2.88,0,'study_table'],[2.27,7.8,1.57,'workbench'],[10.1,10.58,3.14,'chest_coffer']]],
  int_chandler_house: [12.8, [0,0,0x630,0x7f0,0x7f0,0x7f0,0x7f0,0x7f0,0x7f0,0x1c0], [[10.93,6.4,-1.57,'workbench'],[9.2,3.75,0,'larder'],[4.5,10.58,3.14,'chest_coffer']]],
  int_cheesemaker_bothy: [11.8, [0,0,0,0,0x7e0,0x7e0,0x1c0,0x3e0,0x7f0,0x1c0], [[8.85,5.08,0,'study_table'],[10.35,6.05,-1.57,'larder'],[4.9,10.58,3.14,'chest_coffer']]],
  int_clergue_ostal: [13.8, [0,0xe38,0x7f8,0x7f8,0x7f8,0xe38,0xe38,0x7f8,0xff8,0x1c0], [[4.2,2.74,0,'bookshelf'],[2.38,7.6,1.57,'study_table'],[10,10.58,3.14,'chest_coffer']]],
  int_farmhouse_kitchen: [13.4, [0,0,0,0x3e0,0x3e0,0x7e0,0x7e0,0x3e0,0x3e0,0x1c0], [[4.95,10.42,3.14,'study_table'],[9,10.48,3.14,'chest_coffer'],[9.95,7.8,-1.57,'chest_coffer']]],
  int_ferryman_tollhouse: [12.4, [0,0,0,0x7e0,0x7e0,0x7e0,0x7f0,0x7f0,0x7f0,0x1c0], [[10.72,6.6,-1.57,'study_table'],[9,4.15,0,'larder'],[4.6,10.58,3.14,'chest_coffer']]],
  int_forester_cabin: [12.4, [0,0,0,0x710,0x7e0,0x7e0,0x7e0,0x3f0,0x3f0,0x1c0], [[8.8,4.28,0,'study_table'],[10.63,8,-1.57,'workbench'],[4.7,10.58,3.14,'chest_coffer']]],
  int_golden_fleece_tavern: [13.4, [0,0,0,0xe0,0x7e0,0x3e0,0x3e0,0x7e0,0x3f0,0x1c0], [[4.5,10.42,3.14,'study_table'],[9.35,10.48,3.14,'chest_coffer'],[3.35,10.48,3.14,'chest_coffer']]],
  int_grain_barn: [14, [0,0x888,0x808,0x360,0xff0,0xff8,0xff8,0x7f8,0x7f8,0x1c0], [[2.37,7.8,1.57,'workbench'],[11.75,6.1,-1.57,'larder'],[4,10.58,3.14,'chest_coffer']]],
  int_herbalist_ostal: [13.4, [0,0,0,0x3e0,0x3e0,0x3e0,0x7e0,0x3e0,0x3e8,0x1c0], [[2.84,4.75,1.57,'bookshelf'],[4.95,10.42,3.14,'study_table'],[9.65,10.48,3.14,'chest_coffer']]],
  int_merchant_guildhall: [13.4, [0,0,0x308,0x308,0x3e0,0x3e0,0x3e0,0x7e0,0x3e0,0x1c0], [[8.35,4.1,0,'bookshelf'],[4.9,10.42,3.14,'study_table'],[9.15,10.48,3.14,'chest_coffer']]],
  int_montaillou_chateau: [14.6, [0,0xc18,0x1c1c,0x1c1c,0x1ffc,0xff8,0xff8,0xff8,0x1ffc,0x1c0], [[1.74,5.2,1.57,'bookshelf'],[12.12,5.2,-1.57,'study_table'],[10.4,10.58,3.14,'chest_coffer']]],
  int_montaillou_weaver: [12.8, [0,0,0x730,0x7f0,0x7e0,0x7e0,0x7e0,0x7f0,0x7f0,0x1c0], [[9.1,3.88,0,'study_table'],[10.93,8,-1.57,'workbench'],[4.5,10.58,3.14,'chest_coffer']]],
  int_ostal_beekeeper_orchard: [12.4, [0,0,0,0x720,0x7e0,0x7f0,0x7f0,0x3f0,0x7f0,0x1c0], [[9,4.15,0,'larder'],[3.27,7.4,1.57,'workbench'],[9.4,10.58,3.14,'chest_coffer']]],
  int_ostal_cooper_cellar: [12.6, [0,0,0,0x7f0,0x7e0,0x7f0,0x7f0,0x7f0,0x7f0,0x1c0], [[9.1,4.08,0,'study_table'],[10.83,7.8,-1.57,'workbench'],[4.6,10.58,3.14,'chest_coffer']]],
  int_ostal_dairy_pasture: [12.4, [0,0,0,0x720,0x3e0,0x3f0,0x3f0,0x7f0,0x7f0,0x1c0], [[9,4.15,0,'larder'],[3.28,7.4,1.57,'study_table'],[9.4,10.58,3.14,'chest_coffer']]],
  int_ostal_potter_kiln: [12.6, [0,0,0,0x7c0,0x7f0,0x790,0x790,0x7f0,0x7f0,0x1c0], [[10.83,6.4,-1.57,'workbench'],[9.1,3.95,0,'larder'],[4.6,10.58,3.14,'chest_coffer']]],
  int_parish_rectory: [13.4, [0,0,0x638,0x678,0x7c0,0x9c0,0x1c0,0x9c0,0xbe0,0x1c0], [[4.15,3.7,0,'bookshelf'],[8.75,5.15,-0.35,'lectern'],[4.55,10.48,3.14,'chest_coffer']]],
  int_peasant_ostal: [13.4, [0,0,0x210,0x3f0,0x3c0,0x3c0,0x7c0,0x3e0,0x7f8,0x1c0], [[4.75,10.42,3.14,'study_table'],[9.75,10.48,3.14,'chest_coffer'],[3.35,10.48,3.14,'chest_coffer']]],
  int_quarry_assay_hut: [12.2, [0,0,0,0x7e0,0x7e0,0x7e0,0x7e0,0x3e0,0x3f0,0x1c0], [[10.52,6.6,-1.57,'study_table'],[8.8,4.47,0,'workbench'],[4.8,10.58,3.14,'chest_coffer']]],
  int_river_sanctum: [13.4, [0,0,0x220,0x770,0x3e0,0x3e0,0x3e0,0x7f0,0x3e0,0x1c0], [[5.25,5.15,0.35,'lectern'],[8.75,5.15,-0.35,'lectern'],[8.95,10.48,3.14,'chest_coffer']]],
  int_scribe_house: [12.8, [0,0,0x630,0x7f0,0x7f0,0x7f0,0x3f0,0x3f0,0x7f0,0x1c0], [[5,3.74,0,'bookshelf'],[10.92,6.6,-1.57,'study_table'],[4.5,10.58,3.14,'chest_coffer']]],
  int_shepherd_ostal: [13.4, [0,0,0x210,0x3f0,0x3f0,0x3f0,0x3e0,0x3e0,0x3f0,0x1c0], [[4.8,10.42,3.14,'study_table'],[3.45,10.48,3.14,'chest_coffer'],[9,10.48,3.14,'chest_coffer']]],
  int_signal_watchtower: [13, [0,0,0x3c0,0x7c0,0x7c0,0x7f0,0x7e0,0x7f0,0x7f0,0x1c0], [[10.62,6.6,-1.57,'study_table'],[7.2,3.14,0,'bookshelf'],[4.6,10.58,3.14,'chest_coffer']]],
  int_suburb_cobbler_leather: [12.2, [0,0,0,0x710,0x7f0,0x7f0,0x3f0,0x3f0,0x3f0,0x1c0], [[10.63,6.6,-1.57,'workbench'],[8.9,4.48,0,'study_table'],[4.7,10.58,3.14,'chest_coffer']]],
  int_suburb_market_gardener: [12.2, [0,0,0,0x230,0x3e0,0x3e0,0x7e0,0x7e0,0x7f0,0x1c0], [[8.9,4.35,0,'larder'],[10.63,8.4,-1.57,'workbench'],[4.7,10.58,3.14,'chest_coffer']]],
  int_suburb_stonemason: [12.4, [0,0,0,0x730,0x7e0,0x7e0,0x7e0,0x7e0,0x7f0,0x1c0], [[10.73,6.6,-1.57,'workbench'],[9,4.28,0,'study_table'],[4.6,10.58,3.14,'chest_coffer']]],
  int_switchback_ostal: [12.4, [0,0,0,0x630,0x6a0,0x7e0,0x7e0,0x7f0,0x7f0,0x1c0], [[5,4.15,0,'larder'],[10.72,6.6,-1.57,'study_table'],[4.6,10.58,3.14,'chest_coffer']]],
  int_tenant_farm_ostal: [12, [0,0,0,0x320,0x3e0,0x370,0x270,0x7f0,0x7f0,0x1c0], [[8.8,4.75,0,'larder'],[3.58,7.4,1.57,'study_table'],[9.2,10.58,3.14,'chest_coffer']]],
  int_tollkeeper_cottage: [12.2, [0,0,0,0x710,0x7e0,0x7e0,0x7e0,0x3e0,0x3f0,0x1c0], [[8.9,4.48,0,'study_table'],[10.63,8,-1.57,'workbench'],[4.7,10.58,3.14,'chest_coffer']]],
  int_townhouse_draper_tailor: [13, [0,0,0xf38,0x7f0,0xff0,0xf30,0xf38,0xff8,0xff8,0x1c0], [[9.2,3.68,0,'study_table'],[11.03,7.8,-1.57,'workbench'],[4.4,10.58,3.14,'chest_coffer']]],
  int_townhouse_dyer_fuller: [12.8, [0,0,0x7f0,0x7e0,0x7e0,0x7e0,0x7f0,0x7f0,0x7f0,0x1c0], [[9.2,3.88,0,'study_table'],[10.93,7.8,-1.57,'alchemy_table'],[4.5,10.58,3.14,'chest_coffer']]],
  int_townhouse_spice_merchant: [13.2, [0,0,0xe38,0xff0,0xff0,0xe30,0xe38,0xff8,0xff8,0x1c0], [[4.6,3.34,0,'bookshelf'],[11.12,6.6,-1.57,'study_table'],[9.7,10.58,3.14,'chest_coffer']]],
  int_tribunal_courthouse: [13.4, [0,0,0x800,0,0x1f0,0x1f0,0x3f0,0x3e0,0x3e0,0x1c0], [[4.75,10.42,3.14,'study_table'],[8.85,5.85,-0.35,'lectern'],[9.05,10.48,3.14,'chest_coffer']]],
  int_valfoix_apothecary: [13.4, [0,0,0x600,0x200,0x3e0,0x3f0,0x7e0,0x3e0,0x7e0,0x1c0], [[10.75,4.65,-1.57,'bookshelf'],[4.85,10.42,3.14,'study_table'],[9.3,10.48,3.14,'chest_coffer']]],
  int_valfoix_chancellery: [13.5, [0,0,0xff8,0xff8,0xe38,0xe30,0xff0,0xff0,0xff8,0x1c0], [[7,3.28,0,'study_table'],[2.54,6.2,1.57,'bookshelf'],[11.46,6.2,-1.57,'bookshelf']]],
  int_valfoix_south_bakery: [13, [0,0,0xe08,0xfe0,0xfe0,0xfe0,0xff8,0x3f8,0xff8,0x1c0], [[11.25,6.6,-1.57,'larder'],[2.87,7.8,1.57,'workbench'],[9.6,10.58,3.14,'chest_coffer']]],
  int_village_bakery: [13.4, [0,0,0x400,0x400,0x3e0,0x3e0,0x3e0,0x3f0,0x3e0,0x1c0], [[4.95,10.42,3.14,'study_table'],[9.15,10.48,3.14,'chest_coffer'],[10.2,5.05,-1.57,'workbench']]],
  int_watch_barracks_toll: [13.4, [0,0,0,0x7e0,0x3e0,0x1e0,0x3e0,0x3e0,0x7f0,0x1c0], [[4.75,10.42,3.14,'study_table'],[10.1,10.48,3.14,'chest_coffer'],[3.45,10.48,3.14,'chest_coffer']]],
  int_watermill_interior: [13.4, [0,0,0x200,0x380,0x380,0x3e0,0x3e0,0x3e0,0x3e0,0x1c0], [[5.1,10.42,3.14,'study_table'],[3.55,10.48,3.14,'chest_coffer'],[9.15,10.42,3.14,'workbench']]],
  int_weaver_silk_house: [13.4, [0,0,0x8,0x230,0x3f0,0x3e0,0x3e0,0x3e0,0x3e0,0x1c0], [[4.95,10.42,3.14,'study_table'],[9.1,10.48,3.14,'chest_coffer'],[4.35,7.6,1.57,'workbench']]],
  int_west_field_farmhouse: [12.6, [0,0,0,0x7f0,0x7f0,0x7f0,0x7e0,0x7e0,0x7f0,0x1c0], [[9.2,3.95,0,'larder'],[10.92,7.8,-1.57,'study_table'],[4.5,10.58,3.14,'chest_coffer']]],
  int_woodcutter_forester: [13.4, [0,0,0x208,0x220,0x3e0,0x3e0,0xbe8,0x3e0,0x3f0,0x1c0], [[4.8,10.42,3.14,'study_table'],[11.04,7.8,-1.57,'workbench'],[9,10.48,3.14,'chest_coffer']]],
  int_carnesses_chapel: [14.2, [0,0xc18,0xc18,0xff8,0xff8,0xf88,0xff8,0xf88,0xdf8,0x1c0], [[11.44,4.8,-1.57,'shrine_cabinet'],[9.8,2.42,0,'lectern'],[4.2,10.58,3.14,'chest_coffer']]],
  int_montaillou_lizier_ostal: [12.6, [0,0,0,0x7e0,0x6e0,0x7e0,0x7e0,0x7e0,0x7f0,0x1c0], [[9,3.95,0,'larder'],[10.82,7.6,-1.57,'study_table'],[4.6,10.58,3.14,'chest_coffer']]],
  int_montaillou_fort_ostal: [12.6, [0,0,0,0x7f0,0x630,0x7f0,0x7f0,0x7f0,0x7f0,0x1c0], [[5,4.08,0,'study_table'],[10.83,6.5,-1.57,'workbench'],[9.4,10.58,3.14,'chest_coffer']]],
  int_prades_tavernier_loom: [12.8, [0,0,0x730,0x7f0,0x7e0,0x7e0,0x7e0,0x7e0,0x7f0,0x1c0], [[9.1,3.74,0,'bookshelf'],[10.93,7.8,-1.57,'workbench'],[4.5,10.58,3.14,'chest_coffer']]],
  int_prades_maury_kin: [12.4, [0,0,0,0x720,0x360,0x3f0,0x3f0,0x3f0,0x7f0,0x1c0], [[9,4.15,0,'larder'],[3.28,7.6,1.57,'study_table'],[9.4,10.58,3.14,'chest_coffer']]],
  int_comus_shepherd_borde: [12.2, [0,0,0,0x730,0x7f0,0x7f0,0x7f0,0x7e0,0x7f0,0x1c0], [[8.9,4.55,0,'larder'],[10.53,7.6,-1.57,'alchemy_table'],[4.8,10.58,3.14,'chest_coffer']]],
  int_camurac_frontier_post: [13, [0,0,0x720,0x7e0,0x7e0,0x7f8,0x7f8,0xff8,0xff8,0x1c0], [[9.2,3.88,0,'study_table'],[2.84,7.8,1.57,'bookshelf'],[9.6,10.58,3.14,'chest_coffer']]],
  int_ax_authie_notary: [13.4, [0,0,0xe38,0xff0,0xff0,0xe30,0xe38,0xff8,0xff8,0x1c0], [[4.8,3.34,0,'bookshelf'],[11.22,6.6,-1.57,'study_table'],[9.8,10.58,3.14,'chest_coffer']]],
  int_ax_thermal_bathhouse: [13.6, [0,0,0x7f0,0xc18,0xc18,0xc10,0xc10,0xff0,0xff8,0x1c0], [[2.55,5.4,1.57,'larder'],[11.33,5.4,-1.57,'alchemy_table'],[9.8,10.58,3.14,'chest_coffer']]],
  int_montsegur_hermitage: [12.6, [0,0,0,0x7e0,0x7f0,0x7f0,0x3f0,0x3f0,0x3f0,0x1c0], [[7,4.02,0,'lectern'],[3.16,6.6,1.57,'shrine_cabinet'],[9.4,10.58,3.14,'chest_coffer']]],
};
export function getInteriorMeta(zoneId: ZoneId, worldData: WorldData): InteriorMeta | null {
  const idx = getBuildingIndexFromInteriorId(zoneId), inst = idx !== null ? worldData.zones.overworld?.instances[idx] : undefined;
  if (idx === null || !inst) return null;
  const name = inst.label?.trim() || inst.asset.replace(/^(bldg_|terrain_|kit_)/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const modelAsset = resolveInteriorModelAsset(inst);
  const spec = getAssetFootprint(inst.asset), sc = inst.scale || 1;
  const exitDist = spec?.kind === 'obb' ? Math.max(3.2, spec.z1 * sc + 1.55) : 3.4;
  return { zoneId, buildingIndex: idx, name, modelAsset, parentRegion: inst.region || 'montaillou', camDist: INTERIOR_DEFS[modelAsset]?.[0] ?? 13.4, exitX: Math.round(inst.x + Math.sin(inst.yaw || 0) * exitDist), exitZ: Math.round(inst.z + Math.cos(inst.yaw || 0) * exitDist), npcs: resolveIndoorNpcsForBuilding(inst), lights: LIGHTS_BY_MODEL[modelAsset] ?? DEFAULT_LIGHTS };
}
type BookPlacement = [0 | 1, string, string];
const BOOKS_BY_MODEL: Record<string, BookPlacement[]> = {
  int_parish_rectory: [[0, 'book_01_parish_register', 'Parish Bookshelf — Montaillou Parish Register']], int_clergue_ostal: [[0, 'book_13_hearth_craft', 'Clergue Bookshelf — Treatise on Hearth-Craft']],
  int_abandoned_shepherd_hut: [[0, 'book_02_seven_warm_stones', "Shepherd's Table — Seven Warm Stones Ballad"]], int_cheesemaker_bothy: [[0, 'book_15_shepherd_rubbing', 'Bothy Table — Charcoal Rubbing of Stone #1']],
  int_forester_cabin: [[0, 'book_03_brigand_orders', 'Cabin Desk — Sealed Brigand Orders']], int_farmhouse_kitchen: [[0, 'book_04_coven_herbal_ledger', 'Farmhouse Table — Coven Herbal Ledger']],
  int_watermill_interior: [[0, 'book_16_millers_harvest_log', "Mill Tally Desk — Miller's Harvest Log"]], int_river_sanctum: [[0, 'book_05_drowned_locket', 'Sanctum Lectern — Drowned Locket Inscription']],
  int_ferryman_tollhouse: [[0, 'book_17_ferryman_tollbook', "Tollhouse Desk — Ferryman's Tollbook"]], int_quarry_assay_hut: [[0, 'book_06_roman_quarry_tablet', 'Assay Table — Roman Quarry Survey Tablet']],
  int_abbey_scriptorium: [[0, 'book_08_abbey_chronicle', 'Scriptorium Lectern — Chronicle of Sainte-Croix']], int_tribunal_courthouse: [[0, 'book_10_tribunal_dossier', 'Tribunal Desk — Inquisitor Tribunal Dossier']],
  int_signal_watchtower: [[0, 'book_09_watchtower_chart', 'Beacon Table — Watchtower Acoustic Chart'], [1, 'book_21_corvin_ritual_notes', "Watchtower Shelf — Corvin's Ritual Notes"]],
  int_valfoix_chancellery: [[0, 'book_11_valfoix_charter', 'Chancellery Desk — Charter of Valfoix']], int_blacksmith_smithy: [[0, 'book_12_smith_treatise', "Forge Workbench — Master Guilhem's Smithing Treatise"]],
  int_valfoix_apothecary: [[0, 'book_18_apothecary_compendium', "Apothecary Bookshelf — Anselme's Compendium"]], int_golden_fleece_tavern: [[0, 'book_19_troubadour_songbook', "Tavern Table — Jaufre's Troubadour Songbook"]],
  int_watch_barracks_toll: [[0, 'book_20_arnaud_watch_log', "Guard Desk — Sergeant Arnaud's Watch Log"]],
  int_carnesses_chapel: [[0, 'book_23_carnesses_altar_epitaph', 'Priest-Hole Ambry — Mengarde Clergue Altar Epitaph']],
  int_montsegur_hermitage: [[0, 'book_24_authie_gospel_john', 'Hermit Lectern — Authié Gospel of John Fragment']],
  int_camurac_frontier_post: [[0, 'book_25_fournier_interrogation_roll', 'Checkpoint Desk — Fournier Interrogation Roll']],
  int_ax_authie_notary: [[0, 'book_26_sicre_cobbler_cipher', 'Notary Bookshelf — Arnaud Sicre Cobbler Cipher']],
};
const HOUSE_LORE_POOL: Array<[string, string]> = [
  ['Ostal Hearth Ledger', 'Charcoal tallies mark sheep sheared on Saint-Jean’s Eve and salt owed to the bailiff of Foix.'],
  ['Transhumance Route Roll', 'A grease-stained parchment traces Pierre Maury’s summer drove-roads from Montaillou over the high col to Catalonia.'],
  ['Occitan Recipe & Almanac', 'Pressed juniper sprigs sit between notes on rye sourdough, chestnut porridge, and frost-warning phases of the moon.'],
  ['Guild Toll & Weight Ledger', 'Columns of deniers record wool bales weighed at Valfoix East Gate and iron bars hauled from the Ariège forges.'],
  ['Parish Deposition Copies', 'Carefully hidden marginalia whisper of neighbors summoned before Bishop Fournier’s tribunal in Pamiers.'],
  ['Woad-Dye & Loom Pattern Book', 'Swatches of deep Languedoc indigo and madder-red thread are pinned beside knot diagrams for fine worsted cloth.'],
  ['Pyrenean Herbary Notes', 'Ink sketches of mountain frost-lavender and ironroot warn never to gather roots near a blackened hearth-stone.'],
  ['Watchman’s Signal Roster', 'Chalk marks count bell-watches along the Valfoix ramparts and note strange violet mist drifting down from the watchtower ridge.'],
];
type LootTuple = [string, number, number, string, string];
const LOOT_BY_STYLE: Record<FurnitureStyle, LootTuple[]> = {
  larder: [['con_hearth_bread', 1, 8, 'Pantry & Provision Cupboard', 'Only clay crocks of coarse salt, dried thyme, and empty flour sacks remain on the oak shelves.'], ['con_spiced_wine', 1, 10, 'Cellar Spice & Wine Hutch', 'The remaining stoppered jugs hold vinegar and tallow wax.'], ['con_hearth_bread', 2, 6, 'Oak Bread & Cheese Larder', 'A rind of mountain ewe-cheese and a linen crumb cloth sit neatly folded inside.']],
  alchemy_table: [['mat_frost_lavender', 1, 10, 'Herb-Drying & Mortar Bench', 'Crushed lavender petals and mortar dust scent the warm timber tabletop.'], ['con_rowan_tonic', 1, 12, 'Apothecary Distillation Table', 'Clean glass phials and brass balance weights stand in orderly rows.'], ['mat_ironroot', 1, 10, 'Tincture & Root Workbench', 'Only bitter ironroot peelings and beeswax corks remain.']],
  workbench: [['thr_pitch_oil', 1, 14, 'Artisan Tool & Supply Bench', 'Chisels, linen twine, and wood-shavings litter the scarred worktable.'], ['mat_roman_silver_ore', 1, 12, 'Craftsman’s Ingot & Fitting Bench', 'Tongs, iron nails, and charcoal dust rest beside the vise.'], ['con_rowan_tonic', 1, 14, 'Weaver & Artisan Worktable', 'Spindles of undyed Pyrenean wool and bone needles sit neatly coiled.']],
  chest_coffer: [
    ['con_rowan_tonic', 1, 16, 'Iron-Strapped Oak Coffer', 'Neatly folded homespun blankets and lavender sachets line the cedar bottom.'], ['thr_holy_water', 1, 18, 'Family Hope-Chest', 'A tarnished silver baptismal spoon and linen shifts rest undisturbed inside.'],
    ['thr_ash_chalk', 1, 15, 'Locked Household Strongbox', 'Only wax seals, old quit-rent receipts, and iron hinges remain.'], ['thr_frost_salt', 1, 14, 'Cedar Dowry Coffer', 'Scented pine shavings and folded woolen cloaks fill the chest.'],
  ],
  shrine_cabinet: [['thr_holy_water', 1, 16, 'Consecrated Reliquary Ambry', 'Beeswax tapers burn softly beside a carved wooden Pyrenean sun-cross.'], ['con_elixir_saint', 1, 12, 'Sanctuary Credence Cabinet', 'Linen altar cloths and bronze censers rest reverently inside.']],
  bookshelf: [['con_hearth_bread', 1, 10, 'Oak Bookshelf', 'Rows of stitched parchment folios and parish tax rolls.']],
  study_table: [['thr_ash_chalk', 1, 14, 'Writing & Ledger Desk', 'Quill nibs, dried oak-gall ink, and blotter sand cover the desk.']],
  lectern: [['thr_holy_water', 1, 12, 'Carved Reading Lectern', 'Smoothly worn oak desk bearing Latin marginalia.']],
};
const STYLE_TAG: Record<FurnitureStyle, string> = { bookshelf: 'Bookshelf', lectern: 'Lectern', larder: 'Larder', workbench: 'Workbench', alchemy_table: 'Bench', shrine_cabinet: 'Cabinet', chest_coffer: 'Coffer', study_table: 'Table' };
function buildInteriorPickups(meta: InteriorMeta, instAsset: string): WorldPickupData[] {
  const slots = (INTERIOR_DEFS[meta.modelAsset] ?? INTERIOR_DEFS.int_peasant_ostal)[2];
  const isKitExtra = instAsset.startsWith('kit_');
  const books = isKitExtra ? [] : (BOOKS_BY_MODEL[meta.modelAsset] ?? []);
  const bIdx = meta.buildingIndex, pickups: WorldPickupData[] = [];
  slots.forEach(([x, z, yaw, style], si) => {
    const book = books.find((b) => b[0] === si), id = `int_${bIdx}_slot_${si}`;
    if (book) { pickups.push({ id, zone: meta.zoneId, region: meta.parentRegion, kind: 'book', x, z, yaw, fixture: style, label: book[2], bookId: book[1], inspectText: `You already collected this volume from ${meta.name}. Opening it in your Parish Journal.` }); return; }
    if (si === 0 || (si === 1 && (style === 'bookshelf' || style === 'lectern'))) {
      const [loreTitle, loreBody] = HOUSE_LORE_POOL[(bIdx * 3 + si * 5) % HOUSE_LORE_POOL.length];
      pickups.push({ id, zone: meta.zoneId, region: meta.parentRegion, kind: 'inspect', x, z, yaw, fixture: style, label: `${loreTitle} (${STYLE_TAG[style]})`, inspectText: loreBody, clueText: si === 0 && bIdx % 4 === 0 ? `${meta.name}: ${loreBody}` : undefined });
      return;
    }
    const pool = LOOT_BY_STYLE[style] ?? LOOT_BY_STYLE.chest_coffer, [itemId, qty, gold, label, after] = pool[(bIdx + si * 2) % pool.length];
    pickups.push({ id, zone: meta.zoneId, region: meta.parentRegion, kind: 'loot', x, z, yaw, fixture: style, label, itemId, qty, gold, inspectText: after });
  });
  return pickups;
}
const FOGANHA_MODELS = new Set(['int_peasant_ostal', 'int_shepherd_ostal', 'int_montaillou_lizier_ostal', 'int_montaillou_fort_ostal', 'int_clergue_ostal', 'int_prades_maury_kin', 'int_prades_tavernier_loom', 'int_herbalist_ostal', 'int_golden_fleece_tavern', 'int_farmhouse_kitchen']);
const SOLIER_MODELS = new Set(['int_montaillou_lizier_ostal', 'int_montaillou_fort_ostal', 'int_prades_tavernier_loom', 'int_prades_maury_kin', 'int_ax_authie_notary', 'int_montsegur_hermitage']);
const CELLAR_LABELS: Record<string, string> = { int_golden_fleece_tavern: 'Valfoix Tavern Smuggler Trapdoor', int_montaillou_fort_ostal: 'Montaillou Ostal Smuggler Trapdoor', int_camurac_frontier_post: 'Camurac Post Smuggler Trapdoor' };
const SACRISTY_MODELS = new Set(['int_carnesses_chapel', 'int_parish_rectory', 'int_abbey_scriptorium']);
export const ENABLE_INTERIOR_POI_PLACEMENTS = false;
function buildInteriorPoiInstances(meta: InteriorMeta, W: number, blockedSet: Set<number>, npcTiles: Set<string>, pickups: WorldPickupData[]): WorldInstance[] {
  if (!ENABLE_INTERIOR_POI_PLACEMENTS) return [];
  const wanted: Array<{ asset: string; label: string }> = [];
  if (FOGANHA_MODELS.has(meta.modelAsset)) wanted.push({ asset: 'poi_foganha_hearth', label: `${meta.name} — Foganha Hearth` });
  if (SOLIER_MODELS.has(meta.modelAsset)) wanted.push({ asset: 'poi_solier_hideout', label: `${meta.name} — False-Wall Solier` });
  if (CELLAR_LABELS[meta.modelAsset]) wanted.push({ asset: 'poi_smuggler_cellar', label: CELLAR_LABELS[meta.modelAsset] });
  if (SACRISTY_MODELS.has(meta.modelAsset)) wanted.push({ asset: 'poi_sacristy_burial_slab', label: `${meta.name} — Sacristy Ledger & Burial Slab` });
  if (!wanted.length) return [];
  const used: Array<[number, number]> = pickups.map((p) => [p.x, p.z]);
  const out: WorldInstance[] = [];
  const cands: Array<[number, number, number]> = [[4, 4, 0], [10, 4, 0], [5, 4, 0], [9, 4, 0], [4, 5, Math.PI / 2], [10, 5, -Math.PI / 2], [4, 6, Math.PI / 2], [10, 6, -Math.PI / 2], [4, 7, Math.PI / 2], [10, 7, -Math.PI / 2], [4, 8, Math.PI / 2], [10, 8, -Math.PI / 2], [3, 6, Math.PI / 2], [11, 6, -Math.PI / 2], [5, 9, Math.PI], [9, 9, Math.PI]];
  const keepsReachable = (tx: number, tz: number): boolean => {
    const blocked = new Set(blockedSet); blocked.add(tz * W + tx);
    const vis = new Set<number>([10 * W + 7]), q: Array<[number, number]> = [[7, 10]];
    while (q.length) {
      const [cx, cz] = q.shift()!;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cx + dx, nz = cz + dz, k = nz * W + nx;
        if (nx < 1 || nx >= W - 1 || nz < 1 || nz >= W - 1 || vis.has(k) || blocked.has(k)) continue;
        vis.add(k); q.push([nx, nz]);
      }
    }
    const nearReach = (px: number, pz: number) => {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (vis.has((Math.round(pz) + dz) * W + (Math.round(px) + dx))) return true;
      return false;
    };
    if (!nearReach(tx, tz)) return false;
    for (const pk of pickups) if (!nearReach(pk.x, pk.z)) return false;
    for (const nt of npcTiles) { const [nx, nz] = nt.split(',').map(Number); if (!vis.has(nz * W + nx)) return false; }
    return true;
  };
  for (const w of wanted) {
    const slot = cands.find(([tx, tz]) => {
      if (blockedSet.has(tz * W + tx) || npcTiles.has(`${tx},${tz}`)) return false;
      if (tx >= 6 && tx <= 8 && tz >= 8) return false;
      if (used.some(([ux, uz]) => Math.hypot(tx - ux, tz - uz) < 2.1)) return false;
      return keepsReachable(tx, tz);
    });
    if (!slot) continue;
    used.push([slot[0], slot[1]]);
    blockedSet.add(slot[1] * W + slot[0]);
    out.push({ asset: w.asset, x: slot[0], y: 0, z: slot[1], yaw: +slot[2].toFixed(3), scale: 0.88, region: meta.parentRegion, label: w.label });
  }
  return out;
}
export function buildInteriorZoneData(zoneId: ZoneId, worldData: WorldData, extraNpcs: InteriorNpcSpec[] = []): WorldZoneData | null {
  const meta = getInteriorMeta(zoneId, worldData);
  if (!meta) return null;
  const W = 14, D = 14, height = new Array<number>(W * D).fill(0), tileType = new Array<number>(W * D).fill(12), blockedSet = new Set<number>();
  const rows = (INTERIOR_DEFS[meta.modelAsset] ?? INTERIOR_DEFS.int_peasant_ostal)[1];
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    if ((z >= 2 && z <= 11 && (((rows[z - 2] ?? 0) >> x) & 1) === 1) || (x === 7 && (z === 9 || z === 10)) || (z === 11 && x >= 6 && x <= 8)) tileType[z * W + x] = 4; else blockedSet.add(z * W + x);
  }
  const npcTiles = new Set(meta.npcs.map((n) => `${Math.round(n.x)},${Math.round(n.z)}`));
  for (const n of meta.npcs) { const nx = Math.round(n.x), nz = Math.round(n.z); blockedSet.delete(nz * W + nx); tileType[nz * W + nx] = 4; }
  const instAsset = worldData.zones.overworld?.instances[meta.buildingIndex]?.asset ?? '';
  const pickups = buildInteriorPickups(meta, instAsset);
  for (const pk of pickups) { const fx = Math.round(pk.x), fz = Math.round(pk.z); if (fx >= 1 && fx <= 12 && fz >= 1 && fz <= 12 && !npcTiles.has(`${fx},${fz}`)) blockedSet.add(fz * W + fx); }
  const interiorPois = buildInteriorPoiInstances(meta, W, blockedSet, npcTiles, pickups);
  const placedExtras: InteriorNpcSpec[] = [];
  for (const ex of extraNpcs) {
    const chosen = ([[6, 7], [8, 7], [6, 8], [8, 8], [7, 7], [9, 8], [5, 7], [6, 6], [8, 6], [5, 8], [9, 7], [7, 8]] as const).find(([tx, tz]) => !blockedSet.has(tz * W + tx) && !npcTiles.has(`${tx},${tz}`));
    if (chosen) { npcTiles.add(`${chosen[0]},${chosen[1]}`); placedExtras.push({ ...ex, x: chosen[0], z: chosen[1], yaw: Math.atan2(7 - chosen[0], 9 - chosen[1]) }); }
  }
  const exitName = meta.parentRegion.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), allNpcs = [...meta.npcs, ...placedExtras];
  const instances: WorldInstance[] = [
    { asset: meta.modelAsset, x: 7, y: 0, z: 7, yaw: 0, scale: 1, region: meta.parentRegion, label: meta.name },
    { asset: 'prop_stone_milestone_cairn', x: 7, y: -10, z: 11.15, yaw: 0, scale: 0.01, region: meta.parentRegion, label: `Exit to ${exitName}` },
    ...allNpcs.map((n) => ({ asset: n.asset, x: n.x, y: 0, z: n.z, yaw: n.yaw, scale: 1, region: n.region, label: n.label })),
    ...interiorPois,
  ];
  return { id: zoneId, name: meta.name, width: W, depth: D, chunkSize: 14, waterLevel: -10, height, tileType, blockedTiles: [...blockedSet], instances, pickups };
}