import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHAR_LEGS_GLSL, type CharAssetBundle, type CharMaterialUniforms, getCharAssetsSync, preloadCharacterAssets } from '../char/charAssets';
import type { CharacterActorHandle } from '../char/characterActor';
import { createCharacterActor, isEntityGeometryCached, prewarmEntityGeometry } from '../char/characterPresets';
import { assetUrl } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { FurnitureStyle, PoiTarget, SignpostTarget, StallTarget, WellTarget, WorldData, WorldInstance, WorldPickupData, WorldRegionData, WorldZoneData, ZoneId } from '../core/types';
import { getHeroEquipSignature, MARKET_STALL_ASSETS, resolveStallShopId } from '../data/items';
import { isPoiAsset, POI_META } from '../data/poiMechanics';
import { OVERWORLD_REGION_DUNGEON } from '../data/regions';
import { DEFAULT_WORLD_SEED } from '../world/worldMath';
import { getAssetFootprint } from '../world/footprints';
import { buildRiverSystem } from '../world/worldMath';
import { computeSnappedY, getZonePhysics, type WalkSurfaceInstance } from '../world/WorldPhysics';
import { characterAnimator } from './CharacterAnimator';
import { heroEquipmentVisuals } from './HeroEquipmentVisuals';
import { buildInteriorZoneData, getBuildingIndexFromInteriorId, getInteriorIdForBuilding, getInteriorMeta, isEnterableBuildingAsset, isInteriorZone, MOVED_INDOOR_NPC_LABELS } from './InteriorZones';
import { livingWorld } from './LivingWorldSystem';
import {
  classifyMaterialBucket, enhanceModelMaterials, getBatchedWorldMaterials, getDetailTexture,
  MAX_WORLD_FIELD_LIGHTS, rebuildWorldLightClusterGrid, setBatchedWaterTime, shouldAssetCastShadow,
  WORLD_LIGHT_FIELD_PARS_GLSL, worldLightFieldData, worldLightFieldTex, worldLightFieldUniforms,
} from './MaterialEnhancer';
import { findNearestWalkable, getZoneHeight, isTileWalkable } from './Pathfinding';
import { buildBatchedMicroFlora, buildTabletopTerrainChunks, getTerrainHeightExact, type MicroFloraBundle, syncTerrainCliffStyle, syncTerrainGroundStyle, type TerrainChunkLOD } from './TabletopTerrain';
import { getTreeSpeciesKind, syncTreeStyle } from './TreeTextureStyles';
import { buildCurvedWaterfallGeometry, sharedWaterUniforms, syncWaterAtmosphere, syncWaterStyle } from './WaterStyles';
export type WorldPickupDef = WorldPickupData;
export interface BenchSeatTarget {
  seatKey: string; label: string; instanceIndex: number; seatIndex: number;
  seatX: number; groundY: number; seatSurfaceY: number; seatZ: number; seatYaw: number; baseY: number;
}
export interface PickedWorldEntity {
  kind: 'ground' | 'hero' | 'npc' | 'enemy' | 'wildlife' | 'hearth' | 'chest' | 'portal' | 'pickup' | 'bench' | 'well' | 'stall' | 'signpost' | 'poi';
  point: THREE.Vector3; instanceIndex?: number; instance?: WorldInstance;
  hearthNumber?: number; portalTargetZone?: ZoneId; pickup?: WorldPickupDef; heroIndex?: number; bench?: BenchSeatTarget; well?: WellTarget; stall?: StallTarget; signpost?: SignpostTarget; poi?: PoiTarget;
}
interface BenchSeatSpec { seatIndex: number; label: string; lx: number; ly: number; lz: number; localYaw: number; hx: number; hy: number; hz: number; hw: number; hh: number; hd: number; }
const BENCH_SEATS_BY_ASSET: Record<string, BenchSeatSpec[]> = {
  prop_street_lantern_bench: [{ seatIndex: 0, label: 'Carved Oak Street Bench', lx: 0.08, ly: 0.486, lz: 0.02, localYaw: 0, hx: 0.08, hy: 0.50, hz: -0.05, hw: 1.00, hh: 0.96, hd: 0.58 }],
  prop_tavern_tables_patio: [{ seatIndex: 0, label: 'Tavern Patio Bench', lx: -0.18, ly: 0.433, lz: 0.60, localYaw: Math.PI, hx: 0, hy: 0.25, hz: 0.56, hw: 1.44, hh: 0.52, hd: 0.36 }, { seatIndex: 1, label: 'Tavern Patio Bench', lx: 0.18, ly: 0.433, lz: -0.60, localYaw: 0, hx: 0, hy: 0.25, hz: -0.56, hw: 1.44, hh: 0.52, hd: 0.36 }],
  prop_campfire_traveler: [{ seatIndex: 0, label: 'Campfire Oak Bench', lx: -0.58, ly: 0.36, lz: -0.63, localYaw: 0.74, hx: -0.65, hy: 0.23, hz: -0.55, hw: 0.84, hh: 0.46, hd: 0.34 }, { seatIndex: 1, label: 'Campfire Oak Bench', lx: 0.65, ly: 0.36, lz: -0.55, localYaw: -0.78, hx: 0.67, hy: 0.23, hz: -0.52, hw: 0.84, hh: 0.46, hd: 0.34 }],
  int_parish_rectory: [{ seatIndex: 0, label: 'Chapel Oak Pew', lx: -2.55, ly: 0.45, lz: 0.36, localYaw: Math.PI, hx: -3.09, hy: 0.50, hz: 0.43, hw: 2.06, hh: 1.00, hd: 0.66 }, { seatIndex: 1, label: 'Chapel Oak Pew', lx: -2.55, ly: 0.45, lz: 1.56, localYaw: Math.PI, hx: -3.09, hy: 0.50, hz: 1.63, hw: 2.06, hh: 1.00, hd: 0.66 }],
  int_peasant_ostal: [{ seatIndex: 0, label: 'Ostal Hearth Bench', lx: -2.46, ly: 0.45, lz: 0.40, localYaw: -Math.PI / 2, hx: -2.50, hy: 0.25, hz: 0.40, hw: 0.42, hh: 0.50, hd: 2.00 }],
  int_river_sanctum: [{ seatIndex: 0, label: 'Sanctuary Prayer Bench', lx: -2.15, ly: 0.45, lz: 0.15, localYaw: Math.PI, hx: -2.40, hy: 0.26, hz: 0.15, hw: 1.60, hh: 0.52, hd: 0.55 }, { seatIndex: 1, label: 'Sanctuary Prayer Bench', lx: 2.15, ly: 0.45, lz: 0.15, localYaw: Math.PI, hx: 2.40, hy: 0.26, hz: 0.15, hw: 1.60, hh: 0.52, hd: 0.55 }],
  int_weaver_silk_house: [{ seatIndex: 0, label: "Weaver's Loom Bench", lx: 0, ly: 0.47, lz: -2.28, localYaw: Math.PI, hx: 0, hy: 0.28, hz: -2.28, hw: 1.80, hh: 0.56, hd: 0.44 }],
  int_tribunal_courthouse: [{ seatIndex: 0, label: 'Tribunal Witness Bench', lx: 2.75, ly: 0.46, lz: 1.25, localYaw: -Math.PI / 2, hx: 3.10, hy: 0.42, hz: 1.35, hw: 1.10, hh: 0.84, hd: 1.20 }],
  int_carnesses_chapel: [{ seatIndex: 0, label: 'Carnesses Oak Pew', lx: -2.35, ly: 0.495, lz: 0.35, localYaw: Math.PI, hx: -2.35, hy: 0.46, hz: 0.35, hw: 2.10, hh: 0.88, hd: 0.56 }, { seatIndex: 1, label: 'Carnesses Oak Pew', lx: -2.35, ly: 0.495, lz: 1.65, localYaw: Math.PI, hx: -2.35, hy: 0.46, hz: 1.65, hw: 2.10, hh: 0.88, hd: 0.56 }],
};
interface SpawnedProp {
  index: number; inst: WorldInstance; group: THREE.Group; hitProxy: THREE.Mesh; baseY: number;
  loaded: boolean; loading: boolean; kind: 'prop' | 'npc' | 'enemy' | 'wildlife' | 'hearth' | 'chest' | 'portal';
  batchedHandles?: BatchedHandle[]; batchedVis?: boolean;
}
interface CachedModelTemplate { scene: THREE.Group; animations: THREE.AnimationClip[]; }
interface StaticPlacement { x: number; y: number; z: number; yaw: number; scale: number; }
type BatchPoolKey = 'matteShadow' | 'matteNoShadow' | 'bark' | 'flock' | 'flockNoShadow' | 'flag' | 'metal' | 'emissive' | 'water';
interface BatchedPool {
  key: BatchPoolKey; mesh: THREE.BatchedMesh; fast?: FastStaticBatchedMesh; geoIds: Map<string, number>;
  capInstances: number; capVerts: number; capIndices: number; usedInstances: number; usedVerts: number; usedIndices: number;
}
type BatchedHandle = { pool: BatchedPool; instIds: number[] };
interface InstancedPropBucket {
  key: string; asset: string; cx: number; cz: number; radius: number; placements: StaticPlacement[];
  loaded: boolean; loading: boolean; visible: boolean;
  batchedHandles: BatchedHandle[]; fallbackMeshes: THREE.InstancedMesh[];
}
interface ExtractedSubmesh {
  subKey: string; geometry: THREE.BufferGeometry; batchedGeo: THREE.BufferGeometry | null;
  material: THREE.Material | THREE.Material[]; bucket: 'matte' | 'bark' | 'flock' | 'flag' | 'metal' | 'emissive' | 'water' | 'special';
  localMatrix: THREE.Matrix4; castShadow: boolean; receiveShadow: boolean;
}
interface LightAnchor {
  hex: number; x: number; y: number; z: number; baseIntensity: number; dist: number; flicker: boolean; phase: number;
  dayScale?: number; hearthNumber?: number; pickupId?: string; priorityBoost?: number;
  heroIndex?: number; entityEntry?: SpawnedProp; fwdOff?: number; sideOff?: number; yOff?: number; envScale?: number; edgeFade?: number;
}
const LIGHT_POOL_SIZE = 8;
type StaticLightSpec = [number, number, number, number, number, number, boolean, number];
const STATIC_ASSET_LIGHTS: Record<string, StaticLightSpec> = {
  prop_street_lantern_bench: [-0.23, 1.76, 0.02, 0xffad48, 8.2, 14.5, true, 0.04],
  kit_stone_staircase_wide: [0.66, 1.52, -0.62, 0xffad48, 6.2, 11.5, true, 0.04],
  prop_campfire_traveler: [0, 0.75, 0, 0xff7e28, 11.0, 16.0, true, 0.30],
  terrain_smithy_forge: [-0.92, 1.34, 0.48, 0xff6e24, 10.5, 16.0, true, 0.32],
  bldg_village_bakery: [0.55, 1.38, 1.68, 0xff8a34, 8.4, 14.0, true, 0.16], bldg_valfoix_south_bakery: [0.55, 1.38, 1.68, 0xff8a34, 8.4, 14.0, true, 0.16],
  terrain_bounty_board: [0.64, 1.42, 0.28, 0xffb454, 5.8, 11.0, true, 0.04], terrain_road_signpost: [0.28, 1.42, 0.28, 0xffb454, 6.0, 11.5, true, 0.04],
  prop_wooden_dock_pier: [0.96, 0.90, -0.22, 0xffb04c, 6.8, 12.5, true, 0.04], prop_tavern_tables_patio: [-0.14, 1.05, -0.08, 0xffb85c, 5.6, 10.0, true, 0.05],
  terrain_camp_tent: [0.56, 0.54, 0.44, 0xff9c3c, 6.2, 11.0, true, 0.10], terrain_market_stall: [0.72, 1.85, 0.48, 0xffb658, 6.4, 12.0, true, 0.03],
  kit_market_stall_blue: [0.72, 1.85, 0.48, 0xffb658, 6.4, 12.0, true, 0.03], kit_market_stall_green: [0.72, 1.85, 0.48, 0xffb658, 6.4, 12.0, true, 0.03],
  terrain_city_gate: [0, 2.25, 1.45, 0xff9838, 9.2, 16.5, true, 0.08], kit_toll_gatehouse_arch: [1.79, 1.56, 1.15, 0xff9e40, 7.6, 14.0, true, 0.08],
  kit_castellas_gatehouse: [0, 2.65, 1.45, 0xffa444, 9.0, 16.5, true, 0.06], kit_bastion_gatehouse: [0, 2.65, 1.45, 0xff9838, 8.8, 16.0, true, 0.06],
  kit_abbey_gatehouse: [0, 2.45, 1.25, 0xffa84c, 7.8, 14.5, true, 0.06], kit_camurac_wooden_gatehouse: [0, 2.45, 1.25, 0xffa244, 8.6, 15.5, true, 0.06],
  kit_churchyard_lich_gate: [0.65, 1.85, 0.45, 0xffbe68, 6.0, 11.5, true, 0.04], terrain_city_corner_tower: [0, 3.45, 1.15, 0xff9e42, 7.2, 15.0, true, 0.06],
  terrain_watchtower: [-0.18, 3.15, 1.15, 0xff9e42, 9.2, 17.5, true, 0.08], terrain_mine_entrance: [0, 1.48, 1.25, 0xff9234, 8.2, 14.5, true, 0.18],
  terrain_stone_shrine_wayside: [0, 1.62, 0.34, 0xffc468, 6.2, 11.5, true, 0.12], terrain_ruined_shrine: [-0.30, 1.24, 0.18, 0xffb054, 6.0, 11.0, true, 0.12],
  terrain_chateau_ruin: [0.22, 1.26, 1.05, 0xff9438, 6.8, 13.0, true, 0.12], terrain_watermill: [0, 1.65, 1.95, 0xffb052, 7.6, 14.0, true, 0.04],
  prop_town_fountain_plaza: [0, 1.65, 0, 0xffbe68, 6.8, 13.5, true, 0.04], kit_standing_stone_ring: [0, 1.15, 0, 0x7dd3fc, 6.4, 12.5, false, 0.18],
  kit_limestone_cave_den: [0, 1.65, 1.65, 0x7dd3fc, 6.8, 12.5, true, 0.12], kit_granary_cellar_portal: [0, 1.65, 1.15, 0xffa84c, 6.4, 11.5, true, 0.06],
  kit_inquisition_pavilion: [0, 1.85, 1.65, 0xff9e3e, 7.6, 14.0, true, 0.08], kit_smuggler_cliff_shelter: [0, 1.55, 1.25, 0xffa03e, 7.4, 13.5, true, 0.12],
  dng_prop_brazier_pillar: [0, 1.88, 0, 0xff882e, 13.5, 17.5, true, 1.0], prop_crypt_pillar_brazier: [-0.02, 2.16, 0.72, 0xff882e, 12.8, 16.5, true, 1.0],
  prop_crypt_chandelier_brazier: [0, 1.58, 0, 0xff9a3c, 15.0, 19.5, true, 1.0], prop_mine_timber_support: [0.76, 1.86, 0.36, 0xffa844, 9.2, 14.0, true, 1.0],
  dng_prop_timber_shoring_arch: [-1.36, 2.20, 0.24, 0xffa844, 9.6, 14.5, true, 1.0], dng_prop_glow_fungi_cluster: [0.01, 0.88, -0.05, 0x38e8d8, 8.2, 12.5, false, 1.0],
  dng_prop_dripstone_pool: [0, 0.55, 0, 0x2dd4bf, 5.8, 10.0, false, 1.0], terrain_mine_cart_crystals: [-0.09, 1.10, -0.09, 0x60c8ff, 8.8, 13.0, false, 1.0],
  dng_crypt_south_gate_wall: [0, 2.25, -0.85, 0xff9638, 11.5, 16.5, true, 1.0], dng_crypt_rose_apse: [0, 3.10, 1.15, 0x9b7cff, 12.0, 18.0, false, 1.0],
  prop_mine_ore_vein: [0.08, 1.48, 0.45, 0x7cc4f8, 4.4, 8.5, false, 0.08], rock_silver_vein_quarry_crag: [0.08, 1.48, 0.45, 0x7cc4f8, 3.6, 7.5, false, 0.08],
  terrain_crypt_altar: [0, 1.55, 0.25, 0xc064ff, 11.5, 16.0, true, 1.0], dng_prop_ossuary_niche_wall: [0, 1.04, 0.55, 0xff9e44, 5.4, 9.5, true, 1.0],
  prop_crypt_wall_alcove: [0, 1.04, 0.55, 0xff9e44, 5.4, 9.5, true, 1.0], kit_stone_signal_brazier: [0, 2.05, 0, 0xff8424, 12.5, 18.0, true, 0.42],
  kit_watchtower_beacon_plinth: [0, 1.65, 0, 0xff8c28, 13.0, 19.5, true, 0.42], kit_smelting_furnace_kiln: [0, 0.95, 1.35, 0xff6e1f, 10.8, 16.0, true, 0.36],
  kit_castrum_arched_gate: [0.98, 2.18, 0.95, 0xffb454, 7.4, 13.5, true, 0.06], kit_palisade_wall_gate: [1.02, 1.66, 0.26, 0xffa444, 6.8, 12.5, true, 0.08],
  kit_occitan_ostal_a: [0, 1.65, 2.10, 0xffb258, 7.4, 13.8, true, 0.02], kit_occitan_ostal_b: [0, 1.75, 2.10, 0xffb258, 7.6, 14.0, true, 0.02],
  kit_comus_bell_chapel: [0, 1.75, 2.25, 0xffc872, 8.2, 15.0, true, 0.04], kit_valfoix_parish_church: [0, 2.35, 3.05, 0xffca78, 9.6, 17.5, true, 0.04],
  kit_castellas_garrison_hall: [0, 1.95, 2.20, 0xffb054, 8.2, 15.0, true, 0.04], kit_thermal_arcaded_hospice: [0, 2.45, 2.35, 0xffb85c, 9.2, 16.5, true, 0.04],
  kit_thermal_stepped_pool: [0, 0.85, 0, 0x38d8e0, 6.8, 13.0, false, 0.16],
};
const GRAND_LIGHT_BUILDINGS = new Set([
  'terrain_tavern_inn', 'bldg_montaillou_chateau', 'bldg_carnesses_chapel',
  'bldg_valfoix_tribunal_courthouse', 'bldg_valfoix_carters_guildhall', 'bldg_valfoix_counting_house',
]);
const HERO_WEAPON_LIGHTS: Record<string, [number, number, number, boolean, number]> = {
  wpn_lantern_staff: [0xffaa3c, 8.2, 12.5, true, 0.14], wpn_ley_crystal_rod: [0x5cc8ff, 6.4, 10.5, false, 0.16],
  wpn_sun_monstrance: [0xffcf60, 6.6, 10.5, true, 0.16], wpn_abbey_censer_flail: [0xff8e34, 5.6, 9.5, true, 0.14],
  wpn_penitent_censer: [0xff8e34, 5.6, 9.5, true, 0.14], wpn_cathar_greatsword: [0xff7e28, 5.4, 9.0, true, 0.14],
  wpn_silver_blade: [0x8ccbff, 3.8, 7.5, false, 0.06], wpn_authie_silver_blade: [0x8ccbff, 3.8, 7.5, false, 0.06],
};
const ENTITY_DYNAMIC_LIGHTS: Record<string, [number, number, number, boolean, number, number, number, number, boolean]> = {
  enemy_coven_acolyte: [0xff7c24, 7.0, 11.2, true, 0.22, 0.34, 0.24, 1.48, false], enemy_coven_witch: [0xc850ff, 6.8, 11.0, true, 0.22, 0.34, 0.24, 1.52, false],
  enemy_coven_warlock: [0xc850ff, 6.8, 11.0, true, 0.22, 0.34, 0.24, 1.52, false], enemy_wicker_fiend: [0xff681c, 9.8, 14.5, true, 0.35, 0.25, 0.0, 1.45, false],
  enemy_river_wraith: [0x6ee7ff, 5.6, 9.5, true, 0.18, 0.0, 0.0, 1.25, false], npc_city_guard: [0xffa844, 5.8, 10.0, true, 0.0, 0.32, -0.22, 1.32, true],
};
function computeOverworldDarkness(hours: number): number {
  const h = ((hours % 24) + 24) % 24;
  let duskT = 0, nightT = 0;
  if (h >= 17.0 && h < 20.5) { duskT = Math.sin(((h - 17.0) / 3.5) * Math.PI); nightT = THREE.MathUtils.smoothstep(h, 18.2, 20.5); }
  else if (h >= 20.5 || h < 5.5) { nightT = 1; }
  else if (h >= 5.5 && h < 8.0) { duskT = Math.sin(((h - 5.5) / 2.5) * Math.PI); nightT = 1 - THREE.MathUtils.smoothstep(h, 5.5, 7.6); }
  return THREE.MathUtils.clamp(nightT + duskT * 0.62, 0, 1);
}
interface ZoneSceneCacheEntry {
  zoneId: ZoneId; zone: WorldZoneData; visitorSig: string; disposed: boolean; needsMicroFlora: boolean;
  zoneContainer: THREE.Group; terrainGroup: THREE.Group | null; terrainChunks: TerrainChunkLOD[];
  microFlora: MicroFloraBundle | null; terrainMaterial: THREE.MeshLambertMaterial | null; setTerrainGridVisible: ((v: boolean) => void) | null;
  entityRingsInstanced: THREE.InstancedMesh | null; entityRingEntries: Array<{ idx: number; x: number; y: number; z: number; scale: number; color: number; isPickup: boolean; entity?: SpawnedProp; pickupId?: string }>;
  waterGroup: THREE.Group; waterUniforms: { uTime: { value: number } } | null; waterMaterial: THREE.ShaderMaterial | null;
  classicFallsGroup: THREE.Group | null; curvedFallsGroup: THREE.Group | null;
  lightAnchors: LightAnchor[]; smokeGroup: THREE.Group; smokeInstanced: THREE.InstancedMesh | null; smokePuffs: Array<{ baseX: number; baseY: number; baseZ: number; phase: number; speed: number }>;
  pickupsGroup: THREE.Group; pickupMeshes: Map<string, { def: WorldPickupDef; group: THREE.Group; visualRoot: THREE.Group; removableMesh?: THREE.Mesh; hitProxy: THREE.Mesh; baseY: number }>;
  snowGroup: THREE.Group; snowInstanced: THREE.InstancedMesh | null; snowMotes: Array<{ baseX: number; baseY: number; baseZ: number; phase: number; speed: number }>;
  instancedPropsGroup: THREE.Group; waterwheelGroup: THREE.Group; waterwheels: Array<{ mesh: THREE.Object3D; speed: number }>;
  batchedPools: Map<BatchPoolKey, BatchedPool>; propsGroup: THREE.Group; spawnedProps: SpawnedProp[]; instancedBuckets: InstancedPropBucket[];
  walkSurfaceProxies: THREE.Mesh[]; buildingHitProxies: THREE.Mesh[]; benchHitProxies: THREE.Mesh[]; wellHitProxies: THREE.Mesh[]; stallHitProxies: THREE.Mesh[]; signpostHitProxies: THREE.Mesh[]; poiHitProxies: THREE.Mesh[]; interiorFloorPickMesh: THREE.Mesh | null;
}
const _bProj = new THREE.Matrix4(), _bFrus = new THREE.Frustum(), _bPlanes = new Float32Array(24), _bSph = new THREE.Sphere(), _bVec = new THREE.Vector3();
const _mainCamPlanes = new Float32Array(24), _mainSunDir = new THREE.Vector3(0, 1, 0), _shadowSweep = new Float32Array(6);
let _hasMainCamPlanes = false;
type BatchedInternal = { _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _indirectTexture: THREE.DataTexture };
interface StaticCellBatch { cx: number; cy: number; cz: number; r: number; ids: Int32Array; }
class FastStaticBatchedMesh extends THREE.BatchedMesh {
  private ws: Float32Array; private dStarts: Int32Array; private dCounts: Int32Array; private vis: Uint8Array;
  private mainStarts: Int32Array; private mainCounts: Int32Array; private mainInd: Uint32Array; private mainMc = 0;
  private cells: StaticCellBatch[] = []; private visGen = 0; private lastMainVisGen = -1;
  private lastMainMe = new Float32Array(16).fill(NaN); private lastMainP0 = NaN; private lastMainP5 = NaN;
  private activeUploaded: 'none' | 'main' | 'shadow' = 'none';
  constructor(maxInst: number, maxVerts: number, maxIdx: number, mat: THREE.Material) {
    super(maxInst, maxVerts, maxIdx, mat);
    this.ws = new Float32Array(maxInst * 4); this.dStarts = new Int32Array(maxInst); this.dCounts = new Int32Array(maxInst); this.vis = new Uint8Array(maxInst);
    this.mainStarts = new Int32Array(maxInst); this.mainCounts = new Int32Array(maxInst); this.mainInd = new Uint32Array(maxInst);
  }
  public override setInstanceCount(maxInst: number): void {
    super.setInstanceCount(maxInst);
    const nW = new Float32Array(maxInst * 4), nS = new Int32Array(maxInst), nC = new Int32Array(maxInst), nV = new Uint8Array(maxInst);
    nW.set(this.ws); nS.set(this.dStarts); nC.set(this.dCounts); nV.set(this.vis);
    this.ws = nW; this.dStarts = nS; this.dCounts = nC; this.vis = nV;
    this.mainStarts = new Int32Array(maxInst); this.mainCounts = new Int32Array(maxInst); this.mainInd = new Uint32Array(maxInst);
    this.lastMainVisGen = -1; this.activeUploaded = 'none';
  }
  public registerCellBatch(ids: number[], geoId: number, spheres: Float32Array): void {
    const rng = this.getGeometryRangeAt(geoId)!, n = ids.length;
    let sx = 0, sy = 0, sz = 0, maxR = 0.5;
    for (let i = 0; i < n; i++) {
      const id = ids[i], o = id * 4, so = i * 4;
      this.dStarts[id] = rng.start; this.dCounts[id] = rng.count; this.vis[id] = 1;
      this.ws[o] = spheres[so]; this.ws[o + 1] = spheres[so + 1]; this.ws[o + 2] = spheres[so + 2]; this.ws[o + 3] = spheres[so + 3];
      sx += spheres[so]; sy += spheres[so + 1]; sz += spheres[so + 2];
    }
    const cx = sx / n, cy = sy / n, cz = sz / n;
    for (let i = 0; i < n; i++) maxR = Math.max(maxR, Math.hypot(spheres[i * 4] - cx, spheres[i * 4 + 1] - cy, spheres[i * 4 + 2] - cz) + spheres[i * 4 + 3]);
    this.cells.push({ cx, cy, cz, r: maxR, ids: Int32Array.from(ids) }); this.visGen++;
  }
  public override setVisibleAt(id: number, value: boolean): this {
    super.setVisibleAt(id, value);
    const b = value ? 1 : 0; if (this.vis[id] !== b) { this.vis[id] = b; this.visGen++; }
    return this;
  }
  private buildCullList(camera: THREE.Camera, renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry, pad: number, useMain: boolean, saveMain: boolean): void {
    _bProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _bFrus.setFromProjectionMatrix(_bProj, renderer.coordinateSystem);
    for (let i = 0; i < 6; i++) { const pl = _bFrus.planes[i], o = i * 4; _bPlanes[o] = pl.normal.x; _bPlanes[o + 1] = pl.normal.y; _bPlanes[o + 2] = pl.normal.z; _bPlanes[o + 3] = pl.constant; }
    if (useMain) for (let p = 0; p < 6; p++) { const po = p * 4, dot = _mainCamPlanes[po] * _mainSunDir.x + _mainCamPlanes[po + 1] * _mainSunDir.y + _mainCamPlanes[po + 2] * _mainSunDir.z; _shadowSweep[p] = dot < 0 ? -dot * 56.0 : 0; }
    const idx = geometry.getIndex(), bpe = idx ? idx.array.BYTES_PER_ELEMENT : 1, bi = this as unknown as BatchedInternal;
    const starts = bi._multiDrawStarts, counts = bi._multiDrawCounts, ind = bi._indirectTexture.image.data as Uint32Array, ws = this.ws, ds = this.dStarts, dc = this.dCounts, vis = this.vis;
    const mS = this.mainStarts, mC = this.mainCounts, mI = this.mainInd;
    let mc = 0;
    for (let ci = 0; ci < this.cells.length; ci++) {
      const c = this.cells[ci], cx = c.cx, cy = c.cy, cz = c.cz, cr = c.r + pad; let cross = 0, mCross = 0, out = false;
      for (let p = 0; p < 6; p++) { const po = p * 4, d = _bPlanes[po] * cx + _bPlanes[po + 1] * cy + _bPlanes[po + 2] * cz + _bPlanes[po + 3]; if (d < -cr) { out = true; break; } if (d < cr) cross |= 1 << p; }
      if (out) continue;
      if (useMain) {
        for (let p = 0; p < 6; p++) { const po = p * 4, reach = c.r + 2.0 + _shadowSweep[p], dm = _mainCamPlanes[po] * cx + _mainCamPlanes[po + 1] * cy + _mainCamPlanes[po + 2] * cz + _mainCamPlanes[po + 3]; if (dm < -reach) { out = true; break; } if (dm < reach) mCross |= 1 << p; }
        if (out) continue;
      }
      const ids = c.ids;
      for (let k = 0; k < ids.length; k++) {
        const id = ids[k]; if (!vis[id]) continue;
        if (cross !== 0 || mCross !== 0) {
          const o = id * 4, wx = ws[o], wy = ws[o + 1], wz = ws[o + 2], wr = ws[o + 3]; let cul = false;
          for (let p = 0; p < 6; p++) {
            const po = p * 4;
            if ((cross & (1 << p)) && _bPlanes[po] * wx + _bPlanes[po + 1] * wy + _bPlanes[po + 2] * wz + _bPlanes[po + 3] < -(wr + pad)) { cul = true; break; }
            if ((mCross & (1 << p)) && _mainCamPlanes[po] * wx + _mainCamPlanes[po + 1] * wy + _mainCamPlanes[po + 2] * wz + _mainCamPlanes[po + 3] < -(wr + 2.0 + _shadowSweep[p])) { cul = true; break; }
          }
          if (cul) continue;
        }
        const st = ds[id] * bpe, ct = dc[id]; starts[mc] = st; counts[mc] = ct; ind[mc] = id;
        if (saveMain) { mS[mc] = st; mC[mc] = ct; mI[mc] = id; }
        mc++;
      }
    }
    if (saveMain) this.mainMc = mc;
    bi._multiDrawCount = mc; bi._indirectTexture.needsUpdate = true;
  }
  public override onBeforeRender(renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera, geometry: THREE.BufferGeometry, _material: THREE.Material): void {
    const pe = camera.projectionMatrix.elements, me = camera.matrixWorld.elements, lm = this.lastMainMe, bi = this as unknown as BatchedInternal;
    const fresh = this.visGen === this.lastMainVisGen && Math.abs(pe[0] - this.lastMainP0) < 0.01 && Math.abs(pe[5] - this.lastMainP5) < 0.01
      && (me[12] - lm[12]) ** 2 + (me[13] - lm[13]) ** 2 + (me[14] - lm[14]) ** 2 < 9
      && Math.abs(me[0] - lm[0]) + Math.abs(me[2] - lm[2]) + Math.abs(me[8] - lm[8]) + Math.abs(me[9] - lm[9]) + Math.abs(me[10] - lm[10]) < 0.05;
    if (fresh) {
      if (this.activeUploaded === 'main') return;
      const mc = this.mainMc;
      if (mc > 0) { bi._multiDrawStarts.set(this.mainStarts.subarray(0, mc)); bi._multiDrawCounts.set(this.mainCounts.subarray(0, mc)); (bi._indirectTexture.image.data as Uint32Array).set(this.mainInd.subarray(0, mc)); }
      bi._multiDrawCount = mc; bi._indirectTexture.needsUpdate = true; this.activeUploaded = 'main'; return;
    }
    lm.set(me); this.lastMainP0 = pe[0]; this.lastMainP5 = pe[5]; this.lastMainVisGen = this.visGen;
    this.buildCullList(camera, renderer, geometry, 5, false, true); this.activeUploaded = 'main';
  }
  public override onBeforeShadow(renderer: THREE.WebGLRenderer, _obj: THREE.Object3D, _cam: THREE.Camera, shadowCam: THREE.Camera, geometry: THREE.BufferGeometry, _depthMat: THREE.Material): void {
    this.buildCullList(shadowCam, renderer, geometry, 1, _hasMainCamPlanes, false); this.activeUploaded = 'shadow';
  }
}
function freezeStaticGroup(grp: THREE.Object3D): void {
  grp.matrixAutoUpdate = false; grp.updateMatrix();
  grp.updateMatrixWorld = function (force?: boolean) { if (this.matrixWorldNeedsUpdate || force) THREE.Object3D.prototype.updateMatrixWorld.call(this, true); };
}
function freezePropsGroup(grp: THREE.Group): void {
  grp.matrixAutoUpdate = false; grp.updateMatrix();
  grp.updateMatrixWorld = function (force?: boolean) {
    if (this.matrixWorldNeedsUpdate || force) { this.matrixWorld.copy(this.matrix); this.matrixWorldNeedsUpdate = false; }
    for (const ch of this.children) if (ch.visible && ch.userData._inRender !== false) ch.updateMatrixWorld(force);
  };
}
function tagHitSphere(mesh: THREE.Mesh, pad = 0.18): void {
  mesh.updateMatrixWorld(true); if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  _bSph.copy(mesh.geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld);
  const r = _bSph.radius + pad; mesh.userData._hs = [_bSph.center.x, _bSph.center.y, _bSph.center.z, r, r * r];
}
function rayHitsSphere(ray: THREE.Ray, x: number, y: number, z: number, r: number, r2: number): boolean {
  const rx = x - ray.origin.x, ry = y - ray.origin.y, rz = z - ray.origin.z, t = rx * ray.direction.x + ry * ray.direction.y + rz * ray.direction.z;
  if (t < -r) return false;
  const px = rx - ray.direction.x * t, py = ry - ray.direction.y * t, pz = rz - ray.direction.z * t;
  return px * px + py * py + pz * pz <= r2;
}
function mergeWaterGeos(geos: THREE.BufferGeometry[], withNorm = false): THREE.BufferGeometry {
  let tv = 0, ti = 0;
  for (const g of geos) { tv += g.getAttribute('position').count; ti += g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count; }
  const pos = new Float32Array(tv * 3), uv = new Float32Array(tv * 2), nrm = withNorm ? new Float32Array(tv * 3) : null, idx = new Uint32Array(ti);
  let vo = 0, io = 0;
  for (const g of geos) {
    const pa = g.getAttribute('position'), ua = g.getAttribute('uv'), na = withNorm ? g.getAttribute('normal') : null, gi = g.getIndex(), n = pa.count;
    pos.set(pa.array as Float32Array, vo * 3);
    if (ua) uv.set(ua.array as Float32Array, vo * 2);
    if (nrm && na) nrm.set(na.array as Float32Array, vo * 3);
    if (gi) { for (let k = 0; k < gi.count; k++) idx[io++] = gi.getX(k) + vo; } else { for (let k = 0; k < n; k++) idx[io++] = vo + k; }
    vo += n; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (nrm) out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1)); out.computeBoundingSphere(); return out;
}
function normalizeGeometryForBatch(src: THREE.BufferGeometry, treeMeta?: { species: number; minY: number; invH: number }): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position'); if (!posAttr || posAttr.count === 0) return null;
  const vCount = posAttr.count, out = new THREE.BufferGeometry(), posArr = new Float32Array(vCount * 3), normArr = new Float32Array(vCount * 3), colArr = new Float32Array(vCount * 3);
  const normAttr = src.getAttribute('normal'), colAttr = src.getAttribute('color'), hasNorm = Boolean(normAttr && normAttr.count === vCount), hasCol = Boolean(colAttr && colAttr.count === vCount);
  const metaArr = treeMeta ? new Float32Array(vCount * 2) : null;
  if (!hasCol) colArr.fill(1.0);
  for (let i = 0; i < vCount; i++) {
    const o = i * 3, py = posAttr.getY(i); posArr[o] = posAttr.getX(i); posArr[o + 1] = py; posArr[o + 2] = posAttr.getZ(i);
    if (hasNorm) { normArr[o] = normAttr.getX(i); normArr[o + 1] = normAttr.getY(i); normArr[o + 2] = normAttr.getZ(i); }
    if (hasCol) { colArr[o] = colAttr.getX(i); colArr[o + 1] = colAttr.getY(i); colArr[o + 2] = colAttr.getZ(i); }
    if (metaArr && treeMeta) { metaArr[i * 2] = treeMeta.species; metaArr[i * 2 + 1] = Math.max(0, Math.min(1, (py - treeMeta.minY) * treeMeta.invH)); }
  }
  out.setAttribute('position', new THREE.BufferAttribute(posArr, 3)); if (hasNorm) out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  if (metaArr) out.setAttribute('aTreeMeta', new THREE.BufferAttribute(metaArr, 2));
  const srcIdx = src.getIndex(), idxArr = srcIdx ? Uint32Array.from({ length: srcIdx.count }, (_, i) => srcIdx.getX(i)) : Uint32Array.from({ length: vCount }, (_, i) => i);
  out.setIndex(new THREE.BufferAttribute(idxArr, 1)); if (!hasNorm) out.computeVertexNormals();
  out.computeBoundingBox(); out.computeBoundingSphere(); return out;
}
function mergeColoredParts(parts: Array<{ geo: THREE.BufferGeometry; colorHex?: number; shade?: [number, number, number] }>): THREE.BufferGeometry {
  let totalV = 0, totalI = 0;
  const prep = parts.map((p) => {
    const vCount = p.geo.getAttribute('position').count, idx = p.geo.getIndex(), iCount = idx ? idx.count : vCount;
    totalV += vCount; totalI += iCount;
    const c = p.shade ?? (() => { const col = new THREE.Color(p.colorHex ?? 0xffffff); return [col.r, col.g, col.b] as [number, number, number]; })();
    return { g: p.geo, vCount, iCount, c };
  });
  const posOut = new Float32Array(totalV * 3), normOut = new Float32Array(totalV * 3), colOut = new Float32Array(totalV * 3);
  const idxOut = totalV > 65535 ? new Uint32Array(totalI) : new Uint16Array(totalI);
  let vOff = 0, iOff = 0;
  for (const { g, vCount, iCount, c } of prep) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position'), norm = g.getAttribute('normal'), idx = g.getIndex();
    for (let i = 0; i < vCount; i++) {
      const o = (vOff + i) * 3;
      posOut[o] = pos.getX(i); posOut[o + 1] = pos.getY(i); posOut[o + 2] = pos.getZ(i);
      normOut[o] = norm.getX(i); normOut[o + 1] = norm.getY(i); normOut[o + 2] = norm.getZ(i);
      colOut[o] = c[0]; colOut[o + 1] = c[1]; colOut[o + 2] = c[2];
    }
    for (let i = 0; i < iCount; i++) idxOut[iOff + i] = (idx ? idx.getX(i) : i) + vOff;
    vOff += vCount; iOff += iCount; g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3)); merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colOut, 3)); merged.setIndex(new THREE.BufferAttribute(idxOut, 1));
  merged.computeBoundingSphere(); return merged;
}
export function createTerrainTileOutlineMesh(colorHex: number, opacity: number): THREE.Mesh {
  const N = 16, pos = new Float32Array(N * 2 * 3), idx: number[] = [];
  for (let i = 0; i < N; i++) { const j = (i + 1) % N, a = i * 2, b = a + 1, c = j * 2, d = c + 1; idx.push(a, c, b, b, c, d); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 18; return mesh;
}
export function updateTerrainTileOutline(mesh: THREE.Mesh, zone: WorldZoneData, gx: number, gz: number, halfExt = 0.485, width = 0.062): void {
  const pa = mesh.geometry.getAttribute('position') as THREE.BufferAttribute, isInt = isInteriorZone(zone.id), inExt = halfExt - width, segs = 4;
  const yAt = (x: number, z: number) => (isInt ? 0.018 : getZoneHeight(zone, x, z) + 0.062), corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  let vi = 0;
  for (let e = 0; e < 4; e++) {
    const [ax, az] = corners[e], [bx, bz] = corners[(e + 1) & 3];
    for (let s = 0; s < segs; s++) {
      const t = s / segs, dx = ax + (bx - ax) * t, dz = az + (bz - az) * t, ox = gx + dx * halfExt, oz = gz + dz * halfExt, ix = gx + dx * inExt, iz = gz + dz * inExt;
      pa.setXYZ(vi++, ox, yAt(ox, oz), oz); pa.setXYZ(vi++, ix, yAt(ix, iz), iz);
    }
  }
  pa.needsUpdate = true; mesh.geometry.computeBoundingSphere();
}
function buildProceduralVehicleGeo(isWagon: boolean): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
  const add = (g: THREE.BufferGeometry, colorHex: number, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    if (tx || ty || tz) g.translate(tx, ty, tz);
    parts.push({ geo: g, colorHex });
  };
  const addWheel = (wx: number, wy: number, wz: number, r: number) => {
    add(new THREE.TorusGeometry(r - 0.03, 0.036, 7, 16), 0x5c3a21, wx, wy, wz); add(new THREE.TorusGeometry(r, 0.014, 6, 16), 0x2f333a, wx, wy, wz);
    add(new THREE.CylinderGeometry(0.065, 0.065, 0.11, 10), 0x472c18, wx, wy, wz, Math.PI / 2); add(new THREE.CylinderGeometry(0.036, 0.036, 0.13, 8), 0x383c44, wx, wy, wz, Math.PI / 2);
    for (let s = 0; s < 4; s++) add(new THREE.BoxGeometry(0.034, (r - 0.04) * 2, 0.026), 0x6b4528, wx, wy, wz, 0, 0, (s * Math.PI) / 4);
  };
  const oak = 0x734b2a, darkOak = 0x4f321c, iron = 0x353942;
  if (isWagon) {
    for (const [wx, r] of [[-0.78, 0.43], [0.76, 0.37]] as const) {
      for (const sz of [-0.74, 0.74]) addWheel(wx, r, sz, r);
      add(new THREE.CylinderGeometry(0.045, 0.045, 1.56, 8), darkOak, wx, r, 0, Math.PI / 2);
    }
    add(new THREE.BoxGeometry(2.26, 0.09, 1.28), darkOak, -0.02, 0.56, 0);
    for (let p = -2; p <= 2; p++) add(new THREE.BoxGeometry(2.24, 0.03, 0.22), oak, -0.02, 0.62, p * 0.245);
    for (const sz of [-0.63, 0.63]) {
      add(new THREE.BoxGeometry(2.26, 0.12, 0.055), oak, -0.02, 0.74, sz); add(new THREE.BoxGeometry(2.26, 0.12, 0.055), oak, -0.02, 0.92, sz);
      for (const px of [-1.08, -0.36, 0.36, 1.06]) add(new THREE.BoxGeometry(0.07, 0.44, 0.07), darkOak, px, 0.80, sz);
    }
    add(new THREE.BoxGeometry(0.06, 0.38, 1.26), darkOak, -1.12, 0.80, 0); add(new THREE.BoxGeometry(0.32, 0.07, 1.24), darkOak, 0.96, 0.98, 0);
    for (const sz of [-0.36, 0.36]) add(new THREE.BoxGeometry(0.62, 0.055, 0.055), darkOak, 1.38, 0.56, sz);
    for (const bx of [-1.06, -0.50, 0.06, 0.62]) add(new THREE.TorusGeometry(0.64, 0.026, 6, 14, Math.PI), darkOak, bx, 0.98, 0, 0, Math.PI / 2);
    const tiltGeo = new THREE.CylinderGeometry(0.66, 0.66, 1.72, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
    add(tiltGeo, 0xe2d8c5, -0.22, 0.98, 0);
    const innerTilt = new THREE.CylinderGeometry(0.642, 0.642, 1.70, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
    const itIdx = innerTilt.getIndex();
    if (itIdx) { for (let i = 0; i < itIdx.count; i += 3) { const b = itIdx.getX(i + 1); itIdx.setX(i + 1, itIdx.getX(i + 2)); itIdx.setX(i + 2, b); } innerTilt.computeVertexNormals(); }
    add(innerTilt, 0xc9beaa, -0.22, 0.98, 0); add(new THREE.BoxGeometry(1.74, 0.04, 0.18), 0x8e2424, -0.22, 1.65, 0);
    add(new THREE.BoxGeometry(0.56, 0.44, 0.48), 0x8a5c34, -0.68, 0.85, -0.24); add(new THREE.BoxGeometry(0.58, 0.05, 0.50), iron, -0.68, 0.85, -0.24);
    add(new THREE.CylinderGeometry(0.24, 0.24, 0.54, 10), 0x6b4222, -0.58, 0.88, 0.28, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.252, 0.252, 0.05, 10), iron, -0.72, 0.88, 0.28, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.252, 0.252, 0.05, 10), iron, -0.44, 0.88, 0.28, 0, 0, Math.PI / 2);
    add(new THREE.IcosahedronGeometry(0.28, 1), 0xd2c4a3, 0.08, 0.84, 0.18, 0, 0, 0, 1.25, 0.82, 0.95);
    add(new THREE.IcosahedronGeometry(0.25, 1), 0xc7b793, 0.26, 0.82, -0.20, 0, 0, 0, 1.15, 0.78, 0.95);
  } else {
    for (const sz of [-0.70, 0.70]) addWheel(-0.14, 0.48, sz, 0.48);
    add(new THREE.CylinderGeometry(0.048, 0.048, 1.48, 8), darkOak, -0.14, 0.48, 0, Math.PI / 2);
    add(new THREE.BoxGeometry(1.76, 0.08, 1.18), darkOak, -0.14, 0.56, 0);
    for (const sz of [-0.57, 0.57]) {
      add(new THREE.BoxGeometry(1.78, 0.11, 0.05), oak, -0.14, 0.72, sz); add(new THREE.BoxGeometry(1.78, 0.11, 0.05), oak, -0.14, 0.92, sz);
      for (const px of [-0.96, -0.42, 0.14, 0.68]) add(new THREE.BoxGeometry(0.065, 0.46, 0.065), darkOak, px, 0.80, sz);
    }
    add(new THREE.BoxGeometry(0.06, 0.44, 1.18), darkOak, -1.00, 0.80, 0); add(new THREE.BoxGeometry(0.06, 0.44, 1.18), darkOak, 0.72, 0.80, 0);
    for (const sz of [-0.34, 0.34]) add(new THREE.BoxGeometry(0.86, 0.055, 0.055), darkOak, 1.02, 0.48, sz, 0, 0, -0.20);
    add(new THREE.BoxGeometry(0.05, 0.46, 0.05), darkOak, 0.88, 0.23, 0);
    for (const [r, c, x, y, z, rx, ry, rz, sx, sy, sz] of [
      [0.62, 0xc79a38, -0.14, 1.02, 0, 0, 0.2, 0, 1.32, 0.72, 0.88], [0.46, 0xdcb44e, -0.52, 1.18, 0.14, 0.1, 0.6, 0, 1.05, 0.74, 0.85],
      [0.44, 0xd2a642, -0.44, 1.16, -0.22, -0.1, -0.4, 0, 1.08, 0.72, 0.82], [0.48, 0xe2be5a, 0.02, 1.24, -0.02, 0, 0.5, 0.1, 1.15, 0.76, 0.88],
      [0.40, 0xbd8e30, 0.34, 1.12, 0.16, 0.1, -0.3, 0, 0.95, 0.68, 0.80], [0.38, 0xd8b04a, 0.30, 1.10, -0.18, -0.1, 0.4, 0, 0.95, 0.66, 0.78],
    ] as const) add(new THREE.IcosahedronGeometry(r, 1), c, x, y, z, rx, ry, rz, sx, sy, sz);
    add(new THREE.TorusGeometry(0.56, 0.018, 5, 14, Math.PI), 0x8a6d43, -0.34, 0.96, 0, 0, Math.PI / 2);
    add(new THREE.TorusGeometry(0.54, 0.018, 5, 14, Math.PI), 0x8a6d43, 0.14, 0.96, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.022, 0.024, 1.15, 6), 0x6b4728, 0.24, 1.56, 0.24, 0.25, 0, -0.42);
  }
  return mergeColoredParts(parts);
}
const SCENERY_EXTRA = new Set(['terrain_pine_cluster', 'terrain_oak_wheat', 'terrain_autumn_birch', 'kit_weeping_willow_tree', 'prop_wildflower_bush_cluster', 'prop_fallen_log_stump', 'terrain_boulder_outcrop']);
const isSceneryAsset = (a: string): boolean => a.startsWith('tree_') || a.startsWith('foliage_') || a.startsWith('rock_') || SCENERY_EXTRA.has(a);
const CRITTER_ASSETS = new Set(['animal_town_rat', 'animal_red_squirrel', 'animal_wood_spider', 'enemy_plague_rat']);
const PICKUP_RING_COLORS: Record<WorldPickupDef['kind'], number> = {
  book: 0xeab308, ore: 0x38bdf8, herb: 0xa855f7, fleece: 0xf5f0e1, cask: 0xd97706, bounty: 0xf59e0b, brazier: 0xf97316, loot: 0x34d399, inspect: 0x93c5fd,
};
const FIXTURE_HIT_BOXES: Record<FurnitureStyle, [number, number, number]> = {
  bookshelf: [1.32, 1.88, 0.56], larder: [1.32, 1.84, 0.56], shrine_cabinet: [1.24, 1.84, 0.56],
  study_table: [1.30, 0.96, 0.76], alchemy_table: [1.30, 1.12, 0.76], workbench: [1.32, 0.98, 0.76],
  chest_coffer: [1.02, 0.68, 0.64], lectern: [0.68, 1.18, 0.62],
};
export class WorldStreamer {
  private readonly scene: THREE.Scene; private readonly loader = new GLTFLoader(); private readonly dracoLoader = new DRACOLoader();
  private readonly modelCache = new Map<string, Promise<CachedModelTemplate>>(); private readonly resolvedModels = new Map<string, CachedModelTemplate>();
  private readonly submeshCache = new Map<string, Promise<ExtractedSubmesh[]>>(); private readonly resolvedSubmeshes = new Map<string, ExtractedSubmesh[]>();
  private readonly zoneCache = new Map<ZoneId, ZoneSceneCacheEntry>(); private interiorLru: ZoneId[] = [];
  private prefetchedZones = new Set<string>(); private charPrewarmQueue: Array<[string, string | undefined]> = [];
  private charPrewarmSeen = new Set<string>(); private charPrewarmTimer = 0;
  public worldData!: WorldData; public activeZone!: WorldZoneData; private activeVisitorSig = '';
  private worldRoot = new THREE.Group(); private zoneContainer = new THREE.Group();
  private terrainGroup: THREE.Group | null = null; private terrainChunks: TerrainChunkLOD[] = [];
  private microFlora: MicroFloraBundle | null = null; private microFloraTimer = 0; private terrainMaterial: THREE.MeshLambertMaterial | null = null;
  private entityRingsInstanced: THREE.InstancedMesh | null = null; private entityRingEntries: ZoneSceneCacheEntry['entityRingEntries'] = [];
  private setTerrainGridVisible: ((v: boolean) => void) | null = null;
  private waterGroup = new THREE.Group(); private waterUniforms: { uTime: { value: number } } | null = null; private waterMaterial: THREE.ShaderMaterial | null = null;
  private classicFallsGroup: THREE.Group | null = null; private curvedFallsGroup: THREE.Group | null = null;
  public getWaterfallGroups(): { classic: THREE.Group | null; curved: THREE.Group | null } { return { classic: this.classicFallsGroup, curved: this.curvedFallsGroup }; }
  private syncWaterfallMode(): void {
    const curved = gameStore.state.settings.waterParams.curvedWaterfalls;
    if (this.classicFallsGroup) this.classicFallsGroup.visible = !curved;
    if (this.curvedFallsGroup) this.curvedFallsGroup.visible = curved;
    this.waterGroup.matrixWorldNeedsUpdate = true;
  }
  private readonly sharedPointLights: THREE.PointLight[] = Array.from({ length: LIGHT_POOL_SIZE }, () => new THREE.PointLight(0xffb454, 0, 16, 1.65));
  private readonly activeLightAnchors: Array<LightAnchor | null> = Array.from({ length: LIGHT_POOL_SIZE }, () => null);
  private activeFieldLights: LightAnchor[] = []; private readonly lightTmpCol = new THREE.Color();
  private lightAnchors: LightAnchor[] = []; private dynamicLightAnchors: LightAnchor[] = []; private lastCamDist = 24;
  private lastLightRankSec = -1e9; private lastLightRankX = -1e9; private lastLightRankZ = -1e9; private lastLightRankHour = -1;
  private lastLightFlickerSec = -1e9; private lastPackedLightCount = -1;
  public get activeWorldLightCount(): number { return worldLightFieldUniforms.uWorldLightRange.value.y; }
  private smokeGroup = new THREE.Group(); private smokeInstanced: THREE.InstancedMesh | null = null; private smokePuffs: ZoneSceneCacheEntry['smokePuffs'] = [];
  private pickupsGroup = new THREE.Group(); private pickupMeshes: ZoneSceneCacheEntry['pickupMeshes'] = new Map();
  private snowGroup = new THREE.Group(); private snowInstanced: THREE.InstancedMesh | null = null; private snowMotes: ZoneSceneCacheEntry['snowMotes'] = [];
  private readonly animDummy = new THREE.Object3D(); private readonly batchDummy = new THREE.Object3D(); private readonly batchFinalMat = new THREE.Matrix4();
  private hoverTileMesh: THREE.Mesh; private lastHoverTileKey = ''; private hoverStencilMesh: THREE.Mesh;
  private hoverOutlineMesh: THREE.Mesh; private hoverOutlineMat: THREE.ShaderMaterial; private hoverOutlineCache = new Map<string, THREE.BufferGeometry>();
  private readonly smoothOutlineGeos = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  private hoverLiveGroup = new THREE.Group(); private liveStencilMat!: THREE.MeshBasicMaterial; private liveOutlineMat!: THREE.MeshBasicMaterial;
  private hoverLiveProxies: Array<{ src: THREE.Mesh; srcGeo: THREE.BufferGeometry; stencil: THREE.Mesh; outline: THREE.Mesh; charUniforms: CharMaterialUniforms | null }> = [];
  private readonly liveSrcBuf: THREE.Mesh[] = [];
  private readonly liveCharUniforms = {
    uColor: { value: new THREE.Color(0xfbbf24) }, uOpacity: { value: 0.94 }, uOutlineWidth: { value: 0.048 },
    uFist: { value: new THREE.Vector2(0, 0) }, uLegP: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -9, 0)) }, uLegR: { value: new THREE.Vector4(0.11, 0.09, 0.07, 0.03) },
  };
  private hoverOutlineFollowObj: THREE.Object3D | null = null; private hoverOutlineReqId = 0; private hoverDoorFrameMesh: THREE.LineSegments;
  private instancedPropsGroup = new THREE.Group(); private waterwheelGroup = new THREE.Group(); private waterwheels: Array<{ mesh: THREE.Object3D; speed: number }> = [];
  private batchedPools = new Map<BatchPoolKey, BatchedPool>();
  private propsGroup = new THREE.Group(); private partyGroup = new THREE.Group(); private combatOverlayGroup = new THREE.Group();
  private spawnedProps: SpawnedProp[] = []; private instancedBuckets: InstancedPropBucket[] = [];
  private heroMeshes: THREE.Group[] = []; private heroVisualRoots: Array<THREE.Group | null> = [];
  private heroRings: THREE.Mesh[] = []; private heroHitProxies: THREE.Mesh[] = [];
  private lastHeroCoords: Array<{ x: number; z: number }> = []; private lastHeroShadowCoords: Array<{ x: number; z: number }> = []; private spawnedPartySig = '';
  private heroAnimLocks = new Set<number>(); private partyRebuildGen = 0; private walkSurfaceProxies: THREE.Mesh[] = [];
  private lastFocusX = 182; private lastFocusZ = 58; private raycaster = new THREE.Raycaster();
  private readonly pickNdc = new THREE.Vector2(); private readonly pickProxyBuf: THREE.Object3D[] = [];
  private lastStreamCheck = 0; private lastAmbientAnimMs = 0; private lastRingVisSig = '';
  private lastBucketScanX = -1e9; private lastBucketScanZ = -1e9; private lastBucketScanDist = -1e9; private hadPendingBuckets = true;
  private readonly cullFrustum = new THREE.Frustum(); private readonly cullProj = new THREE.Matrix4(); private readonly cullSph = new THREE.Sphere();
  private readonly hitProxyMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  private readonly entityHitGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.85, 8);
  private readonly heroHitGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.72, 8);
  private readonly pickupHitGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.05, 8);
  private readonly buildingHitGeo = new THREE.BoxGeometry(3.2, 2.8, 3.2);
  private readonly benchUnitBoxGeo = new THREE.BoxGeometry(1, 1, 1); private benchOutlineGeo: THREE.BufferGeometry | null = null;
  private readonly wellHitGeo = new THREE.CylinderGeometry(0.86, 0.96, 2.35, 10);
  private readonly stallHitGeo = new THREE.BoxGeometry(2.22, 2.28, 1.46);
  private readonly signpostHitGeo = new THREE.CylinderGeometry(0.55, 0.55, 2.25, 8);
  private readonly poiHitGeo = new THREE.CylinderGeometry(1.38, 1.48, 2.6, 10);
  private buildingHitProxies: THREE.Mesh[] = []; private benchHitProxies: THREE.Mesh[] = []; private wellHitProxies: THREE.Mesh[] = []; private stallHitProxies: THREE.Mesh[] = []; private signpostHitProxies: THREE.Mesh[] = []; private poiHitProxies: THREE.Mesh[] = []; private interiorFloorPickMesh: THREE.Mesh | null = null;
  private readonly seatedHeroes = new Map<number, BenchSeatTarget>();
  private readonly cachedPickupGeos = new Map<string, THREE.BufferGeometry>();
  private readonly cachedFixtureGeos = new Map<string, { base: THREE.BufferGeometry; removable?: THREE.BufferGeometry }>();
  private readonly cachedFixtureHitGeos = new Map<FurnitureStyle, THREE.BufferGeometry>();
  private readonly sharedPickupMat = getBatchedWorldMaterials().matte;
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.dracoLoader.setDecoderPath('./draco/'); this.dracoLoader.setDecoderConfig({ type: 'wasm' });
    this.dracoLoader.setWorkerLimit(4); this.dracoLoader.preload(); this.loader.setDRACOLoader(this.dracoLoader);
    this.raycaster.layers.enable(2);
    this.entityHitGeo.translate(0, 0.92, 0); this.heroHitGeo.translate(0, 0.86, 0); this.pickupHitGeo.translate(0, 0.48, 0); this.buildingHitGeo.translate(0, 1.4, 0); this.wellHitGeo.translate(0, 1.175, 0); this.stallHitGeo.translate(0, 1.14, 0.08); this.signpostHitGeo.translate(0, 1.12, 0); this.poiHitGeo.translate(0, 1.3, 0);
    this.zoneContainer.add(this.smokeGroup, this.snowGroup, this.pickupsGroup, this.instancedPropsGroup, this.waterwheelGroup, this.propsGroup, this.waterGroup);
    freezeStaticGroup(this.instancedPropsGroup); freezeStaticGroup(this.waterGroup); freezeStaticGroup(this.pickupsGroup); freezePropsGroup(this.propsGroup);
    this.worldRoot.add(this.zoneContainer, this.partyGroup, this.combatOverlayGroup, ...this.sharedPointLights);
    this.hoverTileMesh = createTerrainTileOutlineMesh(0xfbbf24, 0.92);
    this.worldRoot.add(this.hoverTileMesh);
    const stencilOpts = { transparent: true, colorWrite: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp } as const;
    this.hoverStencilMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(stencilOpts));
    this.hoverStencilMesh.visible = false; this.hoverStencilMesh.frustumCulled = false; this.hoverStencilMesh.renderOrder = 24;
    this.hoverOutlineMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthTest: true, depthWrite: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp,
      uniforms: { uColor: { value: new THREE.Color(0xfbbf24) }, uOpacity: { value: 0.94 }, uOutlineWidth: { value: 0.048 } },
      vertexShader: `uniform float uOutlineWidth; void main() { vec3 n = length(normal) > 1e-4 ? normalize(normal) : vec3(0.0, 1.0, 0.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position + n * uOutlineWidth, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; void main() { gl_FragColor = vec4(uColor, uOpacity); }`,
    });
    this.hoverOutlineMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.hoverOutlineMat);
    this.hoverOutlineMesh.visible = false; this.hoverOutlineMesh.frustumCulled = false; this.hoverOutlineMesh.renderOrder = 25;
    this.liveStencilMat = new THREE.MeshBasicMaterial(stencilOpts);
    this.liveStencilMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.liveCharUniforms);
      sh.vertexShader = (`attribute float aCol; attribute vec4 aFist; uniform vec2 uFist;\n` + sh.vertexShader)
        .replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>\n' + CHAR_LEGS_GLSL)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fistK = aFist.w > 0.5 ? uFist.x : aFist.w < -0.5 ? uFist.y : 0.0;\ntransformed += aFist.xyz * fistK;')
        .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nif (aCol > 0.0) transformed = mix(transformed, legPush(transformed), aCol);');
    };
    this.liveStencilMat.customProgramCacheKey = () => 'montaillou_live_stencil_v1';
    this.liveOutlineMat = new THREE.MeshBasicMaterial({
      side: THREE.BackSide, transparent: true, depthTest: true, depthWrite: false, fog: false, toneMapped: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    });
    this.liveOutlineMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.liveCharUniforms);
      sh.vertexShader = (`attribute float aCol; attribute vec4 aFist; attribute vec3 aFistN; uniform vec2 uFist; uniform float uOutlineWidth;\n` + sh.vertexShader)
        .replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>\n' + CHAR_LEGS_GLSL)
        .replace('#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )', '#if 1')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nfloat fistK = aFist.w > 0.5 ? uFist.x : aFist.w < -0.5 ? uFist.y : 0.0;\nobjectNormal = length(objectNormal + aFistN * fistK) > 1e-4 ? normalize(objectNormal + aFistN * fistK) : vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += aFist.xyz * fistK;')
        .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nif (aCol > 0.0) transformed = mix(transformed, legPush(transformed), aCol);')
        .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);\nvec3 outN = normalMatrix * objectNormal; float tnL = length(outN);\nmvPosition.xyz += (tnL > 1e-5 ? outN / tnL : vec3(0.0, 1.0, 0.0)) * uOutlineWidth;\ngl_Position = projectionMatrix * mvPosition;`);
      sh.fragmentShader = 'uniform vec3 uColor; uniform float uOpacity; void main() { gl_FragColor = vec4(uColor, uOpacity); }';
    };
    this.liveOutlineMat.customProgramCacheKey = () => 'montaillou_live_outline_v1';
    this.hoverLiveGroup.visible = false;
    this.hoverDoorFrameMesh = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2.1, 2.2, 0.45)), new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95 }));
    this.hoverDoorFrameMesh.visible = false; this.hoverDoorFrameMesh.renderOrder = 26;
    this.worldRoot.add(this.hoverStencilMesh, this.hoverOutlineMesh, this.hoverLiveGroup, this.hoverDoorFrameMesh);
    this.scene.add(this.worldRoot);
    characterAnimator.attachScene(this.scene);
    syncTerrainGroundStyle(gameStore.state.settings);
    syncTerrainCliffStyle(gameStore.state.settings);
    syncWaterStyle(gameStore.state.settings);
    syncTreeStyle(gameStore.state.settings);
    eventBus.on('world:settingsChanged', () => {
      syncTerrainGroundStyle(gameStore.state.settings);
      if (syncTerrainCliffStyle(gameStore.state.settings)) eventBus.emit('scene:shadowsDirty');
      syncWaterStyle(gameStore.state.settings);
      syncTreeStyle(gameStore.state.settings);
      this.syncWaterfallMode();
      this.setTerrainGridVisible?.(gameStore.state.mode === 'combat' || gameStore.state.settings.showGrid);
      this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    });
    eventBus.on('mode:changed', ({ mode }) => {
      this.setTerrainGridVisible?.(mode === 'combat' || gameStore.state.settings.showGrid);
      if (mode !== 'combat') characterAnimator.setCombatParticipants(null);
    });
    eventBus.on('equipment:changed', ({ heroIndex }) => this.syncHeroEquipment(heroIndex));
    eventBus.on('hearth:cleansed', ({ hearthNumber }) => {
      for (const a of this.lightAnchors) if (a.hearthNumber === hearthNumber) { a.hex = 0xffb848; a.baseIntensity = 11.5; a.dist = 15.5; a.dayScale = 0.38; }
      this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ, performance.now() * 0.001, this.lastCamDist, true);
    });
    eventBus.on('brazier:lit', () => {
      if (!this.activeZone) return;
      for (const a of this.lightAnchors) {
        if (a.pickupId && gameStore.state.collectedPickupKeys.includes(`${this.activeZone.id}:${a.pickupId}`)) { a.hex = 0xff9636; a.baseIntensity = 11.5; a.dist = 15.5; }
      }
      this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ, performance.now() * 0.001, this.lastCamDist, true);
    });
    eventBus.on('time:changed', () => this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ, performance.now() * 0.001, this.lastCamDist, true));
    eventBus.on('lighting:changed', () => this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ, performance.now() * 0.001, this.lastCamDist, true));
    eventBus.on('crypt:unsealed', () => {
      if (this.activeZone?.id !== 'overworld') return;
      if (!this.lightAnchors.some((a) => a.hex === 0xc048ff)) {
        const cc = this.activeZone.poiAnchors?.cryptCleft ?? [160, 14, 34];
        this.lightAnchors.push({ hex: 0xc048ff, x: cc[0], y: cc[1], z: cc[2], baseIntensity: 18, dist: 15, flicker: false, phase: 1.4 });
      }
      this.forceStreamNow(this.lastFocusX, this.lastFocusZ);
    });
  }
  private getBaseClearedY(zone: WorldZoneData, x: number, z: number, r = 0.48): number {
    if (isInteriorZone(zone.id)) return 0.018;
    return Math.max(getZoneHeight(zone, x, z), getZoneHeight(zone, x - r, z), getZoneHeight(zone, x + r, z), getZoneHeight(zone, x, z - r), getZoneHeight(zone, x, z + r)) + 0.018;
  }
  public setHoverTile(gx: number | null, gz: number | null): void {
    if (gx === null || gz === null || !this.activeZone) { this.hoverTileMesh.visible = false; this.lastHoverTileKey = ''; return; }
    const rx = Math.round(gx), rz = Math.round(gz);
    if (rx < 1 || rz < 1 || rx >= this.activeZone.width - 1 || rz >= this.activeZone.depth - 1) { this.hoverTileMesh.visible = false; this.lastHoverTileKey = ''; return; }
    const ok = isTileWalkable(this.activeZone, rx, rz);
    const mat = this.hoverTileMesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(ok ? 0xfbbf24 : 0xf87171); mat.opacity = ok ? 0.92 : 0.45;
    const key = `${this.activeZone.id}:${rx},${rz}`;
    if (key !== this.lastHoverTileKey) {
      this.lastHoverTileKey = key;
      updateTerrainTileOutline(this.hoverTileMesh, this.activeZone, rx, rz, 0.485, 0.058);
    }
    this.hoverTileMesh.visible = true;
  }
  public clearHoverHighlight(): void {
    this.hoverTileMesh.visible = this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = this.hoverDoorFrameMesh.visible = this.hoverLiveGroup.visible = false;
    this.hoverOutlineFollowObj = null; this.hoverOutlineReqId++; this.lastHoverTileKey = '';
  }
  public setHoverPick(pick: PickedWorldEntity | null): void {
    if (!pick || !this.activeZone) { this.clearHoverHighlight(); return; }
    if (pick.kind === 'ground') {
      this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = this.hoverDoorFrameMesh.visible = this.hoverLiveGroup.visible = false;
      this.hoverOutlineFollowObj = null; this.hoverOutlineReqId++; this.setHoverTile(pick.point.x, pick.point.z); return;
    }
    if (pick.kind === 'portal' && pick.portalTargetZone && pick.portalTargetZone !== 'overworld') this.prefetchZoneAssets(pick.portalTargetZone);
    this.hoverTileMesh.visible = this.hoverDoorFrameMesh.visible = false;
    const styleMap: Record<string, [number, number]> = {
      enemy: [0xf87171, 0.046], wildlife: [0xf97316, 0.044], npc: [0xfbbf24, 0.042], portal: [0x38bdf8, 0.068],
      hearth: [0xfb923c, 0.056], chest: [0xfde047, 0.048], bench: [0xfbbf24, 0.042], well: [0x38bdf8, 0.046], stall: [0xfbbf24, 0.046], signpost: [0x38bdf8, 0.044],
    };
    let [outlineColor, outlineWidth] = styleMap[pick.kind] ?? [0xfbbf24, 0.048];
    const setStyle = (c: number, w: number) => {
      this.hoverOutlineMat.uniforms.uColor.value.setHex(c); this.hoverOutlineMat.uniforms.uOutlineWidth.value = w;
      this.liveCharUniforms.uColor.value.setHex(c); this.liveCharUniforms.uOutlineWidth.value = w;
    };
    if (pick.kind === 'hero' && pick.heroIndex !== undefined) {
      const hero = gameStore.state.party[pick.heroIndex], heroRoot = this.heroVisualRoots[pick.heroIndex];
      setStyle(hero?.accentColor ? new THREE.Color(hero.accentColor).getHex() : 0x38bdf8, 0.042);
      if (heroRoot) this.applyLiveObjectOutline(heroRoot); else this.clearHoverHighlight();
      return;
    }
    if (pick.kind === 'pickup' && pick.pickup) {
      const def = pick.pickup, done = gameStore.state.collectedPickupKeys.includes(`${this.activeZone.id}:${def.id}`) || Boolean(def.bookId && gameStore.state.unlockedBooks.includes(def.bookId));
      outlineColor = def.kind === 'book' ? (done ? 0x93c5fd : 0xfde047) : def.kind === 'loot' ? (done ? 0x93c5fd : 0x34d399) : def.kind === 'inspect' ? 0x93c5fd : def.kind === 'herb' ? 0x34d399 : def.kind === 'ore' ? 0x38bdf8 : 0xfbbf24;
      outlineWidth = def.kind === 'bounty' ? 0.052 : 0.036;
    }
    setStyle(outlineColor, outlineWidth);
    if (pick.kind === 'pickup' && pick.pickup) {
      const def = pick.pickup;
      if (def.kind === 'bounty') {
        const b = this.activeZone.instances.filter((i) => i.asset === 'terrain_bounty_board').sort((a, c) => Math.hypot(a.x - def.x, a.z - def.z) - Math.hypot(c.x - def.x, c.z - def.z))[0];
        if (b) { this.applyStaticAssetOutline('asset:terrain_bounty_board', 'terrain_bounty_board', b.x, computeSnappedY(this.activeZone, b), b.z, b.yaw || 0, b.scale || 1); return; }
      }
      const entry = this.pickupMeshes.get(def.id);
      if (entry?.group.visible) { this.applyLiveObjectOutline(entry.visualRoot); return; }
      this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = this.hoverLiveGroup.visible = false; return;
    }
    if (pick.kind === 'well' && pick.well && pick.instance) { this.applyStaticAssetOutline(`asset:${pick.instance.asset}`, pick.instance.asset, pick.instance.x, pick.well.baseY, pick.instance.z, pick.instance.yaw || 0, pick.instance.scale || 1); return; }
    if (pick.kind === 'stall' && pick.stall && pick.instance) { this.applyStaticAssetOutline(`asset:${pick.instance.asset}`, pick.instance.asset, pick.instance.x, pick.stall.baseY, pick.instance.z, pick.instance.yaw || 0, pick.instance.scale || 1); return; }
    if (pick.kind === 'signpost' && pick.signpost && pick.instance) { this.applyStaticAssetOutline(`asset:${pick.instance.asset}`, pick.instance.asset, pick.instance.x, pick.signpost.baseY, pick.instance.z, pick.instance.yaw || 0, pick.instance.scale || 1); return; }
    if (pick.kind === 'bench' && pick.bench && pick.instance) {
      if (!pick.instance.asset.startsWith('int_')) { this.applyStaticAssetOutline(`asset:${pick.instance.asset}`, pick.instance.asset, pick.instance.x, pick.bench.baseY, pick.instance.z, pick.instance.yaw || 0, pick.instance.scale || 1); return; }
      const bProxy = this.benchHitProxies.find((bp) => bp.userData?.benchTarget?.seatKey === pick.bench!.seatKey);
      if (bProxy) {
        this.hoverOutlineReqId++; this.hoverOutlineFollowObj = null; this.hoverLiveGroup.visible = false;
        if (!this.benchOutlineGeo) this.benchOutlineGeo = this.buildSmoothOutlineGeometry(new THREE.Mesh(this.benchUnitBoxGeo));
        if (this.hoverOutlineMesh.geometry !== this.benchOutlineGeo) this.hoverOutlineMesh.geometry = this.hoverStencilMesh.geometry = this.benchOutlineGeo;
        for (const m of [this.hoverStencilMesh, this.hoverOutlineMesh]) { m.position.copy(bProxy.position); m.rotation.copy(bProxy.rotation); m.scale.copy(bProxy.scale); m.updateMatrixWorld(true); m.visible = true; }
        return;
      }
    }
    if (pick.instanceIndex !== undefined) {
      const sp = this.spawnedProps.find((p) => p.index === pick.instanceIndex);
      if (sp && this.isSpawnedEntityActive(sp)) {
        if (sp.kind === 'portal' && sp.inst.y < -5) {
          this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = this.hoverLiveGroup.visible = false; this.hoverOutlineFollowObj = null;
          this.hoverDoorFrameMesh.position.set(sp.inst.x, 1.1, sp.inst.z); this.hoverDoorFrameMesh.visible = true; return;
        }
        if (sp.kind === 'npc' || sp.kind === 'enemy' || sp.kind === 'wildlife') { if (sp.loaded && sp.group.visible) { this.applyLiveObjectOutline(sp.group); return; } }
        else { this.applyStaticAssetOutline(`asset:${sp.inst.asset}`, sp.inst.asset, sp.group.position.x, sp.group.position.y, sp.group.position.z, sp.group.rotation.y, sp.inst.scale || 1); return; }
      }
      const bProxy = this.buildingHitProxies.find((bp) => bp.userData?.instanceIndex === pick.instanceIndex);
      if (bProxy && pick.instance) { this.applyStaticAssetOutline(`asset:${pick.instance.asset}`, pick.instance.asset, bProxy.position.x, bProxy.position.y, bProxy.position.z, bProxy.rotation.y, pick.instance.scale || 1); return; }
    }
    this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = this.hoverLiveGroup.visible = false;
  }
  private computeWeldedSmoothNormals(posArr: ArrayLike<number>, vertCount: number, idxGet: (i: number) => number, idxCount: number): Float32Array {
    const normArr = new Float32Array(vertCount * 3), sums = new Map<string, [number, number, number]>(), keys = new Array<string>(vertCount);
    for (let i = 0; i < vertCount; i++) { const o = i * 3, k = `${Math.round(posArr[o] * 1000)},${Math.round(posArr[o + 1] * 1000)},${Math.round(posArr[o + 2] * 1000)}`; keys[i] = k; if (!sums.has(k)) sums.set(k, [0, 0, 0]); }
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
    for (let i = 0; i + 2 < idxCount; i += 3) {
      const ia = idxGet(i), ib = idxGet(i + 1), ic = idxGet(i + 2);
      pA.set(posArr[ia * 3], posArr[ia * 3 + 1], posArr[ia * 3 + 2]); pB.set(posArr[ib * 3], posArr[ib * 3 + 1], posArr[ib * 3 + 2]); pC.set(posArr[ic * 3], posArr[ic * 3 + 1], posArr[ic * 3 + 2]);
      fn.crossVectors(ab.subVectors(pB, pA), ac.subVectors(pC, pA)); if (fn.lengthSq() < 1e-12) continue; fn.normalize();
      for (const id of [ia, ib, ic]) { const s = sums.get(keys[id])!; s[0] += fn.x; s[1] += fn.y; s[2] += fn.z; }
    }
    for (let i = 0; i < vertCount; i++) {
      const s = sums.get(keys[i])!, len = Math.hypot(s[0], s[1], s[2]), o = i * 3;
      if (len > 1e-5) { normArr[o] = s[0] / len; normArr[o + 1] = s[1] / len; normArr[o + 2] = s[2] / len; } else { normArr[o] = 0; normArr[o + 1] = 1; normArr[o + 2] = 0; }
    }
    return normArr;
  }
  private getSmoothOutlineGeo(srcGeo: THREE.BufferGeometry): THREE.BufferGeometry {
    const hit = this.smoothOutlineGeos.get(srcGeo); if (hit) return hit;
    const posAttr = srcGeo.getAttribute('position') as THREE.BufferAttribute, idx = srcGeo.getIndex(), out = new THREE.BufferGeometry();
    if (!posAttr || posAttr.count === 0) return out;
    const posArr = posAttr.array as Float32Array;
    const normArr = this.computeWeldedSmoothNormals(posArr, posAttr.count, idx ? (i) => idx.getX(i) : (i) => i, idx ? idx.count : posAttr.count);
    out.setAttribute('position', posAttr); out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    if (idx) out.setIndex(idx);
    for (const k of ['skinIndex', 'skinWeight', 'aFist', 'aFistN', 'aCol']) { const a = srcGeo.getAttribute(k); if (a) out.setAttribute(k, a); }
    out.boundingSphere = srcGeo.boundingSphere;
    this.smoothOutlineGeos.set(srcGeo, out); return out;
  }
  private buildSmoothOutlineGeometry(root: THREE.Object3D): THREE.BufferGeometry {
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert(), relMat = new THREE.Matrix4(), vTmp = new THREE.Vector3(), posChunks: number[] = [], idxChunks: number[] = [];
    let vertOffset = 0;
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry || (mesh.layers.mask & 1) === 0 || mesh === this.hoverOutlineMesh || mesh === this.hoverStencilMesh) return;
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined; if (!mat || (!Array.isArray(mat) && mat.visible === false)) return;
      const posAttr = mesh.geometry.getAttribute('position'); if (!posAttr || posAttr.count === 0) return;
      relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      for (let i = 0; i < posAttr.count; i++) { vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(relMat); posChunks.push(vTmp.x, vTmp.y, vTmp.z); }
      const index = mesh.geometry.getIndex();
      for (let i = 0; i < (index ? index.count : posAttr.count); i++) idxChunks.push((index ? index.getX(i) : i) + vertOffset);
      vertOffset += posAttr.count;
    });
    const out = new THREE.BufferGeometry(); if (vertOffset === 0) return out;
    const posArr = new Float32Array(posChunks);
    out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(this.computeWeldedSmoothNormals(posArr, vertOffset, (i) => idxChunks[i], idxChunks.length), 3));
    out.setIndex(vertOffset > 65535 ? new THREE.Uint32BufferAttribute(idxChunks, 1) : new THREE.Uint16BufferAttribute(idxChunks, 1)); out.computeBoundingSphere(); return out;
  }
  private collectVisibleMeshes(node: THREE.Object3D, out: THREE.Mesh[]): void {
    if (!node.visible) return;
    const m = node as THREE.Mesh;
    if (m.isMesh && m.geometry && (m.layers.mask & 1) !== 0 && m !== this.hoverOutlineMesh && m !== this.hoverStencilMesh) {
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (mat && (Array.isArray(mat) || mat.visible !== false)) out.push(m);
    }
    for (const c of node.children) this.collectVisibleMeshes(c, out);
  }
  private rebuildLiveOutlineProxies(sources: THREE.Mesh[]): void {
    this.hoverLiveGroup.clear(); this.hoverLiveProxies = [];
    for (const src of sources) {
      const geo = this.getSmoothOutlineGeo(src.geometry), sm = (src as THREE.SkinnedMesh).isSkinnedMesh ? (src as THREE.SkinnedMesh) : null;
      const mk = (mat: THREE.Material, ro: number): THREE.Mesh => {
        const p = sm?.skeleton ? new THREE.SkinnedMesh(geo, mat) : new THREE.Mesh(geo, mat);
        if (sm?.skeleton) { (p as THREE.SkinnedMesh).bindMode = sm.bindMode; (p as THREE.SkinnedMesh).bind(sm.skeleton, sm.bindMatrix); }
        p.frustumCulled = false; p.matrixAutoUpdate = false; p.renderOrder = ro; return p;
      };
      const stencil = mk(this.liveStencilMat, 24), outline = mk(this.liveOutlineMat, 25);
      const charUniforms = (!Array.isArray(src.material) && (src.material as { charUniforms?: CharMaterialUniforms }).charUniforms) || null;
      this.hoverLiveGroup.add(stencil, outline); this.hoverLiveProxies.push({ src, srcGeo: src.geometry, stencil, outline, charUniforms });
    }
  }
  private applyLiveObjectOutline(targetObj: THREE.Object3D): void {
    this.hoverOutlineReqId++; this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = false;
    if (this.hoverOutlineFollowObj !== targetObj) {
      this.hoverOutlineFollowObj = targetObj; this.liveSrcBuf.length = 0; this.collectVisibleMeshes(targetObj, this.liveSrcBuf);
      this.rebuildLiveOutlineProxies(this.liveSrcBuf);
    }
    this.syncHoverOutline(performance.now() * 0.001);
  }
  private applyStaticAssetOutline(cacheKey: string, assetName: string, x: number, y: number, z: number, yaw: number, scale: number): void {
    const reqId = ++this.hoverOutlineReqId; this.hoverOutlineFollowObj = null; this.hoverLiveGroup.visible = false;
    const showGeo = (geo: THREE.BufferGeometry) => {
      if (reqId !== this.hoverOutlineReqId) return;
      if (this.hoverOutlineMesh.geometry !== geo) this.hoverOutlineMesh.geometry = this.hoverStencilMesh.geometry = geo;
      for (const m of [this.hoverStencilMesh, this.hoverOutlineMesh]) { m.position.set(x, y, z); m.rotation.set(0, yaw, 0); m.scale.setScalar(scale); m.updateMatrixWorld(true); m.visible = true; }
    };
    const cached = this.hoverOutlineCache.get(cacheKey); if (cached) { showGeo(cached); return; }
    this.loadModelTemplate(assetName).then((tpl) => {
      let geo = this.hoverOutlineCache.get(cacheKey); if (!geo) { geo = this.buildSmoothOutlineGeometry(tpl.scene); this.hoverOutlineCache.set(cacheKey, geo); } showGeo(geo);
    }).catch(() => { if (reqId === this.hoverOutlineReqId) this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = false; });
  }
  public syncHoverOutline(timeSec: number): void {
    const pulse = 0.84 + Math.sin(timeSec * 5.2) * 0.14;
    if (this.hoverOutlineMesh.visible) this.hoverOutlineMat.uniforms.uOpacity.value = pulse;
    const target = this.hoverOutlineFollowObj;
    if (!target) { this.hoverLiveGroup.visible = false; return; }
    for (let o: THREE.Object3D | null = target; o; o = o.parent) if (!o.visible) { this.hoverLiveGroup.visible = false; return; }
    this.liveSrcBuf.length = 0; this.collectVisibleMeshes(target, this.liveSrcBuf);
    if (this.liveSrcBuf.length !== this.hoverLiveProxies.length || this.hoverLiveProxies.some((p, i) => p.src !== this.liveSrcBuf[i] || p.srcGeo !== this.liveSrcBuf[i].geometry)) {
      this.rebuildLiveOutlineProxies(this.liveSrcBuf);
    }
    if (this.hoverLiveProxies.length === 0) { this.hoverLiveGroup.visible = false; return; }
    target.updateWorldMatrix(true, true);
    const cu = this.hoverLiveProxies.find((p) => p.charUniforms)?.charUniforms;
    this.liveCharUniforms.uOpacity.value = pulse;
    if (cu) {
      this.liveCharUniforms.uFist.value.copy(cu.uFist.value); this.liveCharUniforms.uLegR.value.copy(cu.uLegR.value);
      for (let i = 0; i < 6; i++) this.liveCharUniforms.uLegP.value[i].copy(cu.uLegP.value[i]);
    } else { this.liveCharUniforms.uFist.value.set(0, 0); for (let i = 0; i < 6; i++) this.liveCharUniforms.uLegP.value[i].set(0, -9, 0); }
    for (const p of this.hoverLiveProxies) {
      p.stencil.matrix.copy(p.src.matrixWorld); p.stencil.updateMatrixWorld(true);
      p.outline.matrix.copy(p.src.matrixWorld); p.outline.updateMatrixWorld(true);
    }
    this.hoverLiveGroup.visible = true;
  }
  public getCombatOverlayGroup(): THREE.Group { return this.combatOverlayGroup; }
  public getHeroGroup(index: number): THREE.Group | undefined { return this.heroMeshes[index]; }
  public getPropEntry(instanceIndex: number): SpawnedProp | undefined { return this.spawnedProps.find((p) => p.index === instanceIndex); }
  private initWithWorld(worldData: WorldData, batchLimit: number, radius: number): void {
    this.worldData = worldData; const montSpawn = worldData.zones.overworld.poiAnchors?.montaillouSpawn, leader = gameStore.state.party[0];
    this.lastFocusX = leader?.gridX ?? montSpawn?.[0] ?? 168; this.lastFocusZ = leader?.gridZ ?? montSpawn?.[1] ?? 65;
    this.loadZone(gameStore.state.zone, undefined, undefined, true); this.rebuildPartyMiniatures();
    this.lastStreamCheck = -1e9; this.updateStreaming(this.lastFocusX, this.lastFocusZ, performance.now(), batchLimit, radius);
  }
  public init(worldData: WorldData): void { this.initWithWorld(worldData, 64, 68); }
  public reloadWorld(worldData: WorldData): void { this.clearAllZoneCaches(); this.initWithWorld(worldData, 96, 80); }
  private enqueueCharPrewarm(asset: string, label?: string): void {
    const k = `${asset}|${label || ''}`; if (this.charPrewarmSeen.has(k) || isEntityGeometryCached(asset, label)) return;
    this.charPrewarmSeen.add(k); this.charPrewarmQueue.push([asset, label]);
    if (!this.charPrewarmTimer) this.charPrewarmTimer = window.setTimeout(() => this.drainCharPrewarm(), 140);
  }
  private drainCharPrewarm(): void {
    this.charPrewarmTimer = 0; const bundle = getCharAssetsSync();
    if (!bundle) { if (this.charPrewarmQueue.length) preloadCharacterAssets().then(() => { if (!this.charPrewarmTimer && this.charPrewarmQueue.length) this.charPrewarmTimer = window.setTimeout(() => this.drainCharPrewarm(), 140); }); return; }
    if (gameStore.state.party.some((h) => Math.abs(h.gridX - Math.round(h.gridX)) > 1e-3 || Math.abs(h.gridZ - Math.round(h.gridZ)) > 1e-3)) {
      if (this.charPrewarmQueue.length > 0) this.charPrewarmTimer = window.setTimeout(() => this.drainCharPrewarm(), 180);
      return;
    }
    while (this.charPrewarmQueue.length > 0) { const [asset, label] = this.charPrewarmQueue.shift()!; if (!isEntityGeometryCached(asset, label)) { prewarmEntityGeometry(bundle, asset, label); break; } }
    if (this.charPrewarmQueue.length > 0) this.charPrewarmTimer = window.setTimeout(() => this.drainCharPrewarm(), 140);
  }
  public prefetchZoneAssets(zoneId: ZoneId): void {
    if (this.prefetchedZones.has(zoneId) || !this.worldData) return;
    if (isInteriorZone(zoneId)) {
      const meta = getInteriorMeta(zoneId, this.worldData); if (!meta) return;
      this.prefetchedZones.add(zoneId); void this.loadAssetSubmeshes(meta.modelAsset);
      for (const n of meta.npcs) this.enqueueCharPrewarm(n.asset, n.label);
      const bIdx = getBuildingIndexFromInteriorId(zoneId);
      if (bIdx !== null) for (const v of livingWorld.getIndoorVisitorsForBuilding(bIdx, meta)) this.enqueueCharPrewarm(v.asset, v.label);
      return;
    }
    const z = this.worldData.zones[zoneId]; if (!z) return;
    this.prefetchedZones.add(zoneId); const seen = new Set<string>();
    for (const inst of z.instances) {
      if (inst.asset.startsWith('fantasy_')) continue;
      if (inst.asset.startsWith('npc_') || inst.asset.startsWith('enemy_') || inst.asset.startsWith('animal_')) { this.enqueueCharPrewarm(inst.asset, inst.label); continue; }
      if (!seen.has(inst.asset)) { seen.add(inst.asset); void this.loadAssetSubmeshes(inst.asset); }
    }
  }
  private snapshotCurrentZone(): ZoneSceneCacheEntry {
    return {
      zoneId: this.activeZone.id, zone: this.activeZone, visitorSig: this.activeVisitorSig, disposed: false,
      needsMicroFlora: !this.microFlora && !isInteriorZone(this.activeZone.id), zoneContainer: this.zoneContainer,
      terrainGroup: this.terrainGroup, terrainChunks: this.terrainChunks,
      microFlora: this.microFlora, terrainMaterial: this.terrainMaterial, setTerrainGridVisible: this.setTerrainGridVisible,
      entityRingsInstanced: this.entityRingsInstanced, entityRingEntries: this.entityRingEntries, waterGroup: this.waterGroup,
      waterUniforms: this.waterUniforms, waterMaterial: this.waterMaterial, classicFallsGroup: this.classicFallsGroup, curvedFallsGroup: this.curvedFallsGroup, lightAnchors: this.lightAnchors,
      smokeGroup: this.smokeGroup, smokeInstanced: this.smokeInstanced, smokePuffs: this.smokePuffs, pickupsGroup: this.pickupsGroup, pickupMeshes: this.pickupMeshes, snowGroup: this.snowGroup,
      snowInstanced: this.snowInstanced, snowMotes: this.snowMotes, instancedPropsGroup: this.instancedPropsGroup,
      waterwheelGroup: this.waterwheelGroup, waterwheels: this.waterwheels, batchedPools: this.batchedPools, propsGroup: this.propsGroup,
      spawnedProps: this.spawnedProps, instancedBuckets: this.instancedBuckets, walkSurfaceProxies: this.walkSurfaceProxies,
      buildingHitProxies: this.buildingHitProxies, benchHitProxies: this.benchHitProxies, wellHitProxies: this.wellHitProxies, stallHitProxies: this.stallHitProxies, signpostHitProxies: this.signpostHitProxies, poiHitProxies: this.poiHitProxies, interiorFloorPickMesh: this.interiorFloorPickMesh,
    };
  }
  private restoreZoneEntry(e: ZoneSceneCacheEntry): void {
    this.activeZone = e.zone; this.activeVisitorSig = e.visitorSig; this.zoneContainer = e.zoneContainer;
    this.terrainGroup = e.terrainGroup; this.terrainChunks = e.terrainChunks;
    this.microFlora = e.microFlora; this.terrainMaterial = e.terrainMaterial; this.setTerrainGridVisible = e.setTerrainGridVisible;
    this.entityRingsInstanced = e.entityRingsInstanced; this.entityRingEntries = e.entityRingEntries; this.waterGroup = e.waterGroup;
    this.waterUniforms = e.waterUniforms; this.waterMaterial = e.waterMaterial; this.classicFallsGroup = e.classicFallsGroup; this.curvedFallsGroup = e.curvedFallsGroup; this.lightAnchors = e.lightAnchors;
    this.smokeGroup = e.smokeGroup; this.smokeInstanced = e.smokeInstanced; this.smokePuffs = e.smokePuffs; this.pickupsGroup = e.pickupsGroup; this.pickupMeshes = e.pickupMeshes; this.snowGroup = e.snowGroup;
    this.snowInstanced = e.snowInstanced; this.snowMotes = e.snowMotes; this.instancedPropsGroup = e.instancedPropsGroup;
    this.waterwheelGroup = e.waterwheelGroup; this.waterwheels = e.waterwheels; this.batchedPools = e.batchedPools; this.propsGroup = e.propsGroup;
    this.spawnedProps = e.spawnedProps; this.instancedBuckets = e.instancedBuckets; this.walkSurfaceProxies = e.walkSurfaceProxies;
    this.buildingHitProxies = e.buildingHitProxies; this.benchHitProxies = e.benchHitProxies; this.wellHitProxies = e.wellHitProxies; this.stallHitProxies = e.stallHitProxies; this.signpostHitProxies = e.signpostHitProxies; this.poiHitProxies = e.poiHitProxies; this.interiorFloorPickMesh = e.interiorFloorPickMesh;
    this.worldRoot.add(this.zoneContainer);
    this.syncWaterfallMode();
  }
  private allocateFreshZoneContainer(): void {
    this.zoneContainer = new THREE.Group();
    this.terrainGroup = null; this.terrainChunks = []; this.microFlora = null; this.terrainMaterial = null; this.setTerrainGridVisible = null;
    this.entityRingsInstanced = null; this.entityRingEntries = []; this.waterGroup = new THREE.Group(); this.waterUniforms = null; this.waterMaterial = null;
    this.classicFallsGroup = null; this.curvedFallsGroup = null;
    this.lightAnchors = []; this.smokeGroup = new THREE.Group(); this.smokeInstanced = null; this.smokePuffs = [];
    this.pickupsGroup = new THREE.Group(); this.pickupMeshes = new Map(); this.snowGroup = new THREE.Group(); this.snowInstanced = null; this.snowMotes = [];
    this.instancedPropsGroup = new THREE.Group(); this.waterwheelGroup = new THREE.Group(); this.waterwheels = [];
    this.batchedPools = new Map(); this.propsGroup = new THREE.Group(); this.spawnedProps = []; this.instancedBuckets = [];
    this.walkSurfaceProxies = []; this.buildingHitProxies = []; this.benchHitProxies = []; this.wellHitProxies = []; this.stallHitProxies = []; this.signpostHitProxies = []; this.poiHitProxies = []; this.interiorFloorPickMesh = null;
    this.lastRingVisSig = ''; this.lastBucketScanX = -1e9; this.hadPendingBuckets = true;
    freezeStaticGroup(this.instancedPropsGroup); freezeStaticGroup(this.waterGroup); freezeStaticGroup(this.pickupsGroup); freezePropsGroup(this.propsGroup);
    this.zoneContainer.add(this.smokeGroup, this.snowGroup, this.pickupsGroup, this.instancedPropsGroup, this.waterwheelGroup, this.propsGroup, this.waterGroup);
    this.worldRoot.add(this.zoneContainer);
  }
  private suspendCurrentZone(): void {
    if (!this.activeZone) return;
    if (this.microFloraTimer) { window.clearTimeout(this.microFloraTimer); this.microFloraTimer = 0; }
    this.zoneCache.set(this.activeZone.id, this.snapshotCurrentZone());
    this.worldRoot.remove(this.zoneContainer);
  }
  private disposeZoneEntry(e: ZoneSceneCacheEntry): void {
    if (e.disposed) return;
    e.disposed = true; this.worldRoot.remove(e.zoneContainer); e.microFlora?.dispose();
    if (e.entityRingsInstanced) { e.entityRingsInstanced.geometry.dispose(); (e.entityRingsInstanced.material as THREE.Material).dispose(); }
    for (const tc of e.terrainChunks) tc.dispose();
    e.terrainMaterial?.dispose();
    const seenWaterMats = new Set<THREE.Material>();
    e.waterGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mt of mats) if (mt !== e.waterMaterial && !seenWaterMats.has(mt)) { seenWaterMats.add(mt); mt.dispose(); }
      }
    });
    e.waterGroup.clear();
    (e.waterMaterial?.userData?.waterSdfTex as THREE.Texture | undefined)?.dispose();
    e.waterMaterial?.dispose();
    for (const pool of e.batchedPools.values()) pool.mesh.dispose();
    for (const wp of e.walkSurfaceProxies) wp.geometry.dispose();
    e.interiorFloorPickMesh?.geometry.dispose(); e.zoneContainer.clear();
    characterAnimator.disposeZone(e.zoneId); livingWorld.evictZone(e.zoneId);
  }
  public clearAllZoneCaches(): void {
    if (this.charPrewarmTimer) { window.clearTimeout(this.charPrewarmTimer); this.charPrewarmTimer = 0; }
    this.charPrewarmQueue = []; this.charPrewarmSeen.clear();
    if (this.activeZone) this.suspendCurrentZone();
    for (const e of this.zoneCache.values()) this.disposeZoneEntry(e);
    this.zoneCache.clear(); this.interiorLru = []; this.prefetchedZones.clear();
    characterAnimator.clearAllZones(); livingWorld.clearCache(); this.activeZone = undefined as unknown as WorldZoneData;
  }
  private touchInteriorLru(zoneId: ZoneId): void {
    this.interiorLru = this.interiorLru.filter((id) => id !== zoneId); this.interiorLru.push(zoneId);
    while (this.interiorLru.length > 8) {
      const evictId = this.interiorLru.shift()!; if (evictId === this.activeZone?.id) { this.interiorLru.push(evictId); break; }
      const old = this.zoneCache.get(evictId); if (old) { this.zoneCache.delete(evictId); this.disposeZoneEntry(old); }
    }
  }
  private scheduleOverworldMicroFlora(zoneRef: WorldZoneData): void {
    if (this.microFlora || this.microFloraTimer || isInteriorZone(zoneRef.id)) return;
    this.microFloraTimer = window.setTimeout(() => {
      this.microFloraTimer = 0; if (this.activeZone !== zoneRef || this.microFlora) return;
      const flora = buildBatchedMicroFlora(zoneRef); freezeStaticGroup(flora.group);
      this.microFlora = flora; this.zoneContainer.add(flora.group); this.updateMicroFloraVisibility(this.lastFocusX, this.lastFocusZ, this.lastCamDist);
    }, 180);
  }
  private disposeBatchedPools(): void { for (const pool of this.batchedPools.values()) { this.instancedPropsGroup.remove(pool.mesh); pool.mesh.dispose(); } this.batchedPools.clear(); }
  private initBatchedPools(zoneKind: 'overworld' | 'dungeon' | 'interior'): void {
    this.disposeBatchedPools();
    const mats = getBatchedWorldMaterials();
    const caps: Record<typeof zoneKind, Array<[BatchPoolKey, THREE.Material, boolean, boolean, number, number, number]>> = {
      overworld: [
        ['matteShadow', mats.matte, true, true, 24576, 524288, 1048576], ['matteNoShadow', mats.matte, false, true, 24576, 262144, 524288],
        ['bark', mats.bark, true, true, 24576, 262144, 524288],
        ['flock', mats.flock, true, true, 24576, 327680, 786432], ['flockNoShadow', mats.flock, false, true, 16384, 131072, 327680],
        ['flag', mats.flag, false, true, 64, 32768, 65536], ['metal', mats.metal, true, true, 1024, 65536, 131072],
        ['emissive', mats.emissive, false, false, 1024, 49152, 98304], ['water', mats.water, false, true, 192, 32768, 65536],
      ],
      interior: [
        ['matteShadow', mats.matte, true, true, 32, 32768, 65536], ['matteNoShadow', mats.matte, false, true, 16, 8192, 16384],
        ['bark', mats.bark, false, true, 8, 4096, 8192],
        ['flock', mats.flock, false, true, 8, 4096, 8192], ['flag', mats.flag, false, true, 16, 8192, 16384], ['metal', mats.metal, true, true, 16, 16384, 32768],
        ['emissive', mats.emissive, false, false, 16, 8192, 16384], ['water', mats.water, false, true, 8, 4096, 8192],
      ],
      dungeon: [
        ['matteShadow', mats.matte, true, true, 1200, 262144, 524288], ['matteNoShadow', mats.matte, false, true, 320, 65536, 131072],
        ['bark', mats.bark, true, true, 160, 32768, 65536],
        ['flock', mats.flock, true, true, 160, 32768, 65536], ['flag', mats.flag, false, true, 16, 8192, 16384], ['metal', mats.metal, true, true, 320, 65536, 131072],
        ['emissive', mats.emissive, false, false, 320, 49152, 98304], ['water', mats.water, false, true, 64, 16384, 32768],
      ],
    };
    for (const [key, material, castShadow, receiveShadow, capInstances, capVerts, capIndices] of caps[zoneKind]) {
      const fast = key === 'water' ? undefined : new FastStaticBatchedMesh(capInstances, capVerts, capIndices, material);
      const bm: THREE.BatchedMesh = (fast as unknown as THREE.BatchedMesh) ?? new THREE.BatchedMesh(capInstances, capVerts, capIndices, material);
      bm.castShadow = castShadow; bm.receiveShadow = receiveShadow; bm.perObjectFrustumCulled = true; bm.sortObjects = key === 'water';
      bm.frustumCulled = bm.visible = bm.matrixAutoUpdate = false; bm.updateMatrix();
      this.instancedPropsGroup.add(bm); this.instancedPropsGroup.matrixWorldNeedsUpdate = true;
      this.batchedPools.set(key, { key, mesh: bm, fast, geoIds: new Map(), capInstances, capVerts, capIndices, usedInstances: 0, usedVerts: 0, usedIndices: 0 });
    }
  }
  private getOrAddBatchedGeometry(pool: BatchedPool, subKey: string, geo: THREE.BufferGeometry): number {
    const existing = pool.geoIds.get(subKey); if (existing !== undefined) return existing;
    const vCount = geo.getAttribute('position').count, iCount = geo.getIndex()!.count;
    if (pool.usedVerts + vCount > pool.capVerts || pool.usedIndices + iCount > pool.capIndices) {
      pool.capVerts = Math.max(pool.capVerts * 2, pool.usedVerts + vCount + 16384); pool.capIndices = Math.max(pool.capIndices * 2, pool.usedIndices + iCount + 32768);
      pool.mesh.setGeometrySize(pool.capVerts, pool.capIndices);
    }
    const geoId = pool.mesh.addGeometry(geo); pool.usedVerts += vCount; pool.usedIndices += iCount; pool.geoIds.set(subKey, geoId); return geoId;
  }
  private addBatchedInstances(pool: BatchedPool, geoId: number, placements: StaticPlacement[], localMatrix: THREE.Matrix4): number[] {
    const count = placements.length;
    if (pool.usedInstances + count > pool.capInstances) { pool.capInstances = Math.max(pool.capInstances * 2, pool.usedInstances + count + 128); pool.mesh.setInstanceCount(pool.capInstances); }
    const ids = new Array<number>(count), dummy = this.batchDummy, finalMat = this.batchFinalMat, fast = pool.fast;
    const spheres = fast ? new Float32Array(count * 4) : null;
    if (fast) { pool.mesh.getBoundingSphereAt(geoId, _bSph); if (pool.key === 'flag') { _bSph.center.set(0, 0, 0); _bSph.radius += 1.15; } }
    for (let i = 0; i < count; i++) {
      const p = placements[i]; dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.yaw, 0); dummy.scale.setScalar(p.scale); dummy.updateMatrix();
      finalMat.multiplyMatrices(dummy.matrix, localMatrix); const id = pool.mesh.addInstance(geoId);
      pool.mesh.setMatrixAt(id, finalMat); pool.mesh.setVisibleAt(id, true); ids[i] = id;
      if (spheres) {
        _bVec.copy(_bSph.center).applyMatrix4(finalMat); const o = i * 4;
        spheres[o] = _bVec.x; spheres[o + 1] = _bVec.y; spheres[o + 2] = _bVec.z; spheres[o + 3] = _bSph.radius * finalMat.getMaxScaleOnAxis();
      }
    }
    if (fast && spheres) fast.registerCellBatch(ids, geoId, spheres);
    pool.usedInstances += count; if (pool.usedInstances > 0) pool.mesh.visible = true; return ids;
  }
  public loadZone(zoneId: ZoneId, focusX?: number, focusZ?: number, deferStream = false): void {
    if (focusX !== undefined && focusZ !== undefined) { this.lastFocusX = focusX; this.lastFocusZ = focusZ; }
    const bIdx = getBuildingIndexFromInteriorId(zoneId), isInt = isInteriorZone(zoneId);
    const intMeta = bIdx !== null ? getInteriorMeta(zoneId, this.worldData) : null;
    const extraIndoor = bIdx !== null && intMeta ? livingWorld.getIndoorVisitorsForBuilding(bIdx, intMeta) : [];
    const visitorSig = extraIndoor.map((v) => v.label).sort().join('|');
    if (this.activeZone) {
      if (this.activeZone.id === zoneId && (!isInt || this.activeVisitorSig === visitorSig)) {
        this.clearHoverHighlight(); this.combatOverlayGroup.clear(); this.lastHeroCoords = []; this.lastHeroShadowCoords = [];
        if (!deferStream) this.forceStreamNow(this.lastFocusX, this.lastFocusZ);
        eventBus.emit('scene:shadowsDirty');
        return;
      }
      this.suspendCurrentZone();
    }
    this.clearHoverHighlight(); this.combatOverlayGroup.clear(); this.lastHeroCoords = []; this.lastHeroShadowCoords = [];
    const cached = this.zoneCache.get(zoneId);
    if (cached && (!isInt || cached.visitorSig === visitorSig)) {
      this.restoreZoneEntry(cached);
      if (isInt) this.touchInteriorLru(zoneId);
      characterAnimator.setActiveZone(zoneId);
      this.setTerrainGridVisible?.(gameStore.state.mode === 'combat' || gameStore.state.settings.showGrid);
      this.snowGroup.visible = gameStore.state.settings.snowFlurries;
      if (zoneId === 'overworld' && gameStore.isCryptUnlocked() && !this.lightAnchors.some((a) => a.hex === 0xc048ff)) {
        const cc = this.activeZone.poiAnchors?.cryptCleft ?? [160, 14, 34];
        this.lightAnchors.push({ hex: 0xc048ff, x: cc[0], y: cc[1], z: cc[2], baseIntensity: 18, dist: 15, flicker: false, phase: 1.4 });
      }
      if (cached.needsMicroFlora && !this.microFlora) this.scheduleOverworldMicroFlora(this.activeZone);
      livingWorld.initZone(this.activeZone, this.worldData, this.spawnedProps);
      if (!deferStream) this.forceStreamNow(this.lastFocusX, this.lastFocusZ);
      eventBus.emit('scene:shadowsDirty');
      return;
    }
    if (cached) { this.zoneCache.delete(zoneId); this.interiorLru = this.interiorLru.filter((id) => id !== zoneId); this.disposeZoneEntry(cached); }
    const zone = this.worldData.zones[zoneId] ?? buildInteriorZoneData(zoneId, this.worldData, extraIndoor);
    if (!zone) return;
    this.allocateFreshZoneContainer();
    this.activeZone = zone; this.activeVisitorSig = visitorSig;
    characterAnimator.setActiveZone(zoneId);
    if (isInt) {
      const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 10.8).rotateX(-Math.PI / 2), this.hitProxyMat);
      floorPlane.layers.set(2); floorPlane.position.set(7.0, 0, 6.2); floorPlane.updateMatrixWorld(true);
      this.interiorFloorPickMesh = floorPlane;
    } else {
      const built = buildTabletopTerrainChunks(zone, gameStore.state.settings.showGrid, this.lastFocusX, this.lastFocusZ);
      freezeStaticGroup(built.group);
      this.terrainGroup = built.group; this.terrainChunks = built.terrainChunks; this.terrainMaterial = built.material;
      this.setTerrainGridVisible = built.setGridVisible; this.zoneContainer.add(this.terrainGroup);
      this.buildWalkSurfaceProxies(zone);
    }
    if (!isInt) this.scheduleOverworldMicroFlora(zone);
    this.buildChunkedWater(zone); this.buildZoneLights(zone); this.buildChimneySmoke(zone); this.buildAlpineSnow(zone); this.buildInteractivePickups(zone);
    this.initBatchedPools(zone.id === 'overworld' ? 'overworld' : isInt ? 'interior' : 'dungeon');
    const bucketMap = new Map<string, InstancedPropBucket>(), QUAD = 32, usedEntityTiles = new Set<string>();
    const ringColors: Record<string, number> = { enemy: 0xef4444, npc: 0xf59e0b, hearth: 0x38bdf8, portal: 0xa855f7, chest: 0xfacc15 };
    const pendingRings: Array<{ x: number; y: number; z: number; scale: number; color: number; isPickup: boolean; entity?: SpawnedProp; pickupId?: string }> = [];
    for (const [pid, pEntry] of this.pickupMeshes.entries()) {
      const def = pEntry.def;
      if (def.fixture) continue;
      pendingRings.push({ x: def.x, y: pEntry.baseY + 0.02, z: def.z, scale: 0.70, color: PICKUP_RING_COLORS[def.kind], isPickup: true, pickupId: pid });
    }
    zone.instances.forEach((inst, idx) => {
      if (inst.asset.startsWith('fantasy_')) return;
      if (zone.id === 'overworld' && inst.asset.startsWith('npc_') && inst.label && MOVED_INDOOR_NPC_LABELS.has(inst.label)) return;
      const kind = this.classifyInstance(inst), snappedY = computeSnappedY(zone, inst);
      if (kind === 'prop') {
        const bKey = `${inst.asset}|${!isInt ? Math.floor(inst.x / QUAD) : 0}_${!isInt ? Math.floor(inst.z / QUAD) : 0}`;
        let bucket = bucketMap.get(bKey);
        if (!bucket) { bucket = { key: bKey, asset: inst.asset, cx: 0, cz: 0, radius: 0, placements: [], loaded: false, loading: false, visible: false, batchedHandles: [], fallbackMeshes: [] }; bucketMap.set(bKey, bucket); }
        bucket.placements.push({ x: inst.x, y: snappedY, z: inst.z, yaw: inst.yaw, scale: inst.scale || 1 });
        if (zone.id === 'overworld' && isEnterableBuildingAsset(inst.asset)) {
          const proxy = new THREE.Mesh(this.buildingHitGeo, this.hitProxyMat), psc = inst.scale || 1;
          proxy.layers.set(2); proxy.position.set(inst.x, snappedY, inst.z); proxy.rotation.y = inst.yaw || 0;
          if (inst.asset === 'bldg_montaillou_chateau') proxy.scale.set(psc * 1.15, psc * 1.65, psc * 1.15);
          else if (inst.asset === 'bldg_carnesses_chapel') proxy.scale.set(psc * 1.15, psc * 1.35, psc * 1.25);
          else if (inst.asset === 'kit_valfoix_parish_church') proxy.scale.set(psc * 1.22, psc * 1.65, psc * 1.62);
          else if (inst.asset === 'kit_thermal_arcaded_hospice') proxy.scale.set(psc * 1.72, psc * 1.35, psc * 1.10);
          else if (inst.asset === 'kit_castellas_garrison_hall') proxy.scale.set(psc * 1.32, psc * 1.15, psc * 1.05);
          else if (inst.asset === 'kit_comus_bell_chapel') proxy.scale.set(psc * 1.05, psc * 1.25, psc * 1.32);
          else proxy.scale.setScalar(psc);
          proxy.userData = { entityKind: 'portal', instanceIndex: idx, instance: inst, portalTargetZone: getInteriorIdForBuilding(idx) };
          tagHitSphere(proxy, 0.35); this.buildingHitProxies.push(proxy);
        }
        if (inst.asset === 'terrain_stone_well') {
          const sc = inst.scale || 1, yaw = inst.yaw || 0, cY = Math.cos(yaw), sY = Math.sin(yaw);
          const wx = inst.x + (0.055 * cY + 0.095 * sY) * sc, wz = inst.z + (-0.055 * sY + 0.095 * cY) * sc;
          const wellTarget: WellTarget = { wellKey: `${zone.id}:${idx}`, label: inst.label || 'Stone Village Well', region: inst.region || zone.id, instanceIndex: idx, x: wx, baseY: snappedY, z: wz };
          const wp = new THREE.Mesh(this.wellHitGeo, this.hitProxyMat);
          wp.layers.set(2); wp.position.set(wx, snappedY, wz); wp.scale.setScalar(sc);
          wp.userData = { entityKind: 'well', instanceIndex: idx, instance: inst, wellTarget };
          tagHitSphere(wp, 0.25); this.wellHitProxies.push(wp);
        }
        if (MARKET_STALL_ASSETS.has(inst.asset)) {
          const sc = inst.scale || 1, yaw = inst.yaw || 0;
          const stallTarget: StallTarget = {
            stallKey: `${zone.id}:${idx}`, label: inst.label || 'Market Stall', shopId: resolveStallShopId(inst),
            region: inst.region || zone.id, instanceIndex: idx, x: inst.x, baseY: snappedY, z: inst.z, yaw,
            frontX: inst.x + Math.sin(yaw) * 1.12 * sc, frontZ: inst.z + Math.cos(yaw) * 1.12 * sc,
          };
          const sp = new THREE.Mesh(this.stallHitGeo, this.hitProxyMat);
          sp.layers.set(2); sp.position.set(inst.x, snappedY, inst.z); sp.rotation.y = yaw; sp.scale.setScalar(sc);
          sp.userData = { entityKind: 'stall', instanceIndex: idx, instance: inst, stallTarget };
          tagHitSphere(sp, 0.25); this.stallHitProxies.push(sp);
        }
        if (inst.asset === 'terrain_road_signpost') {
          const sc = inst.scale || 1;
          const signpostTarget: SignpostTarget = { key: `${zone.id}:${idx}`, label: inst.label || 'Pyrenean Road Signpost', region: inst.region || zone.id, instanceIndex: idx, x: inst.x, baseY: snappedY, z: inst.z };
          const sgp = new THREE.Mesh(this.signpostHitGeo, this.hitProxyMat);
          sgp.layers.set(2); sgp.position.set(inst.x, snappedY, inst.z); sgp.scale.setScalar(sc);
          sgp.userData = { entityKind: 'signpost', instanceIndex: idx, instance: inst, signpostTarget };
          tagHitSphere(sgp, 0.25); this.signpostHitProxies.push(sgp);
        }
        if (isPoiAsset(inst.asset)) {
          const sc = inst.scale || 1, meta = POI_META[inst.asset];
          const poiTarget: PoiTarget = { poiKey: `${zone.id}:${idx}`, asset: inst.asset, label: inst.label || meta.title, region: inst.region || zone.id, zone: zone.id, instanceIndex: idx, x: inst.x, baseY: snappedY, z: inst.z, yaw: inst.yaw || 0 };
          const pp = new THREE.Mesh(this.poiHitGeo, this.hitProxyMat);
          pp.layers.set(2); pp.position.set(inst.x, snappedY, inst.z); pp.scale.setScalar(inst.asset === 'poi_inquisition_cordon' ? sc * 1.35 : sc);
          pp.userData = { entityKind: 'poi', instanceIndex: idx, instance: inst, poiTarget };
          tagHitSphere(pp, 0.35); this.poiHitProxies.push(pp);
        }
        const benchSeats = BENCH_SEATS_BY_ASSET[inst.asset];
        if (benchSeats) {
          const sc = inst.scale || 1, yaw = inst.yaw || 0, cY = Math.cos(yaw), sY = Math.sin(yaw);
          for (const s of benchSeats) {
            const seatX = inst.x + (s.lx * cY + s.lz * sY) * sc, seatZ = inst.z + (-s.lx * sY + s.lz * cY) * sc;
            const groundY = isInt ? 0 : getZoneHeight(zone, seatX, seatZ), seatSurfaceY = snappedY + s.ly * sc, seatYaw = yaw + s.localYaw;
            const benchTarget: BenchSeatTarget = { seatKey: `${zone.id}:${idx}:${s.seatIndex}`, label: s.label, instanceIndex: idx, seatIndex: s.seatIndex, seatX, groundY, seatSurfaceY, seatZ, seatYaw, baseY: snappedY };
            const bp = new THREE.Mesh(this.benchUnitBoxGeo, this.hitProxyMat);
            bp.layers.set(2); bp.position.set(inst.x + (s.hx * cY + s.hz * sY) * sc, snappedY + s.hy * sc, inst.z + (-s.hx * sY + s.hz * cY) * sc);
            bp.rotation.y = yaw + (inst.asset === 'prop_campfire_traveler' ? s.localYaw : 0); bp.scale.set(s.hw * sc, s.hh * sc, s.hd * sc);
            bp.userData = { entityKind: 'bench', instanceIndex: idx, instance: inst, benchTarget };
            tagHitSphere(bp, 0.25); this.benchHitProxies.push(bp);
          }
        }
        return;
      }
      const isInteriorDoor = isInt && kind === 'portal' && inst.y < -5, isRampart = inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart');
      let placedInst = inst;
      if ((kind === 'npc' || kind === 'enemy' || kind === 'wildlife') && !isRampart) {
        let pt = findNearestWalkable(zone, Math.round(inst.x), Math.round(inst.z), 3);
        if (usedEntityTiles.has(`${pt.x},${pt.z}`)) {
          outer: for (let r = 1; r <= 2; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
            if (!usedEntityTiles.has(`${pt.x + dx},${pt.z + dz}`) && isTileWalkable(zone, pt.x + dx, pt.z + dz)) { pt = { x: pt.x + dx, z: pt.z + dz }; break outer; }
          }
        }
        usedEntityTiles.add(`${pt.x},${pt.z}`);
        if (pt.x !== inst.x || pt.z !== inst.z) placedInst = { ...inst, x: pt.x, z: pt.z };
      }
      const entityY = isInteriorDoor ? 0 : (kind === 'npc' || kind === 'enemy' || kind === 'wildlife') ? (isRampart ? snappedY : isInt ? 0 : getZoneHeight(zone, placedInst.x, placedInst.z)) : snappedY;
      const holder = new THREE.Group();
      holder.position.set(placedInst.x, isInteriorDoor ? 0 : entityY, placedInst.z); holder.rotation.y = placedInst.yaw;
      holder.userData = { entityKind: kind, instanceIndex: idx, instance: placedInst };
      const hitProxy = new THREE.Mesh(this.entityHitGeo, this.hitProxyMat);
      hitProxy.layers.set(2); hitProxy.userData = { entityKind: kind, instanceIndex: idx, instance: placedInst };
      if (kind === 'portal' || kind === 'hearth') hitProxy.scale.set(1.6, 1.4, 1.6);
      else if (kind === 'wildlife') {
        const a = placedInst.asset, lg = a === 'animal_red_deer' || a === 'animal_pasture_cow', md = a === 'animal_mountain_goat' || a === 'npc_sheep_flock' || a === 'animal_shepherd_dog';
        hitProxy.scale.set(lg ? 1.55 : md ? 1.25 : 1.05, lg ? 1.05 : md ? 0.72 : 0.45, lg ? 1.55 : md ? 1.25 : 1.05);
      }
      this.propsGroup.add(holder);
      const spEntry: SpawnedProp = { index: idx, inst: placedInst, group: holder, hitProxy, baseY: entityY, loaded: isInteriorDoor, loading: false, kind };
      this.spawnedProps.push(spEntry);
      if (inst.label !== 'Collapsed Château Masonry' && kind !== 'npc' && kind !== 'enemy' && kind !== 'wildlife') {
        pendingRings.push({ x: inst.x, y: entityY + 0.035, z: inst.z, scale: isInteriorDoor ? 1.15 : 1.0, color: isInteriorDoor ? 0xf59e0b : ringColors[kind] ?? 0xfacc15, isPickup: false, entity: spEntry });
      }
    });
    if (pendingRings.length > 0) {
      const im = new THREE.InstancedMesh(new THREE.RingGeometry(0.46, 0.63, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.68, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), pendingRings.length);
      im.frustumCulled = im.matrixAutoUpdate = false; im.updateMatrix();
      const dummy = new THREE.Object3D(), col = new THREE.Color();
      for (let i = 0; i < pendingRings.length; i++) {
        const pr = pendingRings[i];
        dummy.position.set(pr.x, pr.y, pr.z); dummy.scale.setScalar(pr.scale); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix); col.setHex(pr.color); im.setColorAt(i, col); this.entityRingEntries.push({ idx: i, ...pr });
      }
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.zoneContainer.add(im); this.entityRingsInstanced = im;
    }
    for (const b of bucketMap.values()) {
      let sx = 0, sz = 0, maxR = 4;
      for (const p of b.placements) { sx += p.x; sz += p.z; }
      b.cx = sx / b.placements.length; b.cz = sz / b.placements.length;
      for (const p of b.placements) maxR = Math.max(maxR, Math.hypot(p.x - b.cx, p.z - b.cz));
      b.radius = maxR + 3; this.instancedBuckets.push(b);
    }
    livingWorld.initZone(zone, this.worldData, this.spawnedProps);
    if (isInt) this.touchInteriorLru(zoneId);
    if (!deferStream) this.forceStreamNow(this.lastFocusX, this.lastFocusZ);
    eventBus.emit('scene:shadowsDirty');
  }
  private buildChunkedWater(zone: WorldZoneData): void {
    if (isInteriorZone(zone.id) || zone.waterLevel <= -1.5) return;
    const isSub = zone.id !== 'overworld', waterY = zone.waterLevel, uTime = { value: 0 };
    this.waterUniforms = { uTime };
    const W = zone.width, D = zone.depth, WCELL = isSub || W < 400 ? Math.max(W, D) : Math.ceil(W / 2);
    const rivers = isSub ? null : buildRiverSystem(this.worldData.seed || DEFAULT_WORLD_SEED, W, D);
    const useSdf = !isSub && !!rivers;
    let waterSdfTex: THREE.DataTexture;
    if (useSdf && rivers) {
      const N = W * D, eff = new Float32Array(N), obsWake = new Float32Array(N);
      for (let i = 0; i < N; i++) { let d = rivers.waterDistGrid[i]; if (zone.tileType[i] === 8 && d > -0.65) d = -0.65; eff[i] = d; }
      const stampWake = (wx: number, wz: number, rad: number, strength = 1.0) => {
        const ri = Math.ceil(rad + 1);
        for (let zz = Math.max(0, Math.floor(wz - ri)); zz <= Math.min(D - 1, Math.ceil(wz + ri)); zz++)
          for (let xx = Math.max(0, Math.floor(wx - ri)), row = zz * W, dz = zz - wz; xx <= Math.min(W - 1, Math.ceil(wx + ri)); xx++) {
            const dist = Math.hypot(xx - wx, dz);
            if (dist < rad) { const v = (1 - dist / rad) * strength; if (v > obsWake[row + xx]) obsWake[row + xx] = v; }
          }
      };
      for (const inst of zone.instances) {
        const a = inst.asset, sc = inst.scale || 1;
        if (a === 'terrain_stone_bridge') {
          const c = Math.cos(inst.yaw || 0), s = Math.sin(inst.yaw || 0);
          stampWake(inst.x, inst.z, 2.35 * sc, 0.95); stampWake(inst.x + c * 2.1 * sc, inst.z - s * 2.1 * sc, 1.9 * sc, 0.85); stampWake(inst.x - c * 2.1 * sc, inst.z + s * 2.1 * sc, 1.9 * sc, 0.85);
        } else if (a === 'kit_city_watergate_arch' || a === 'terrain_watermill') stampWake(inst.x, inst.z, 3.2 * sc, 1.0);
        else if (a === 'kit_stepping_stone_ford' || a === 'prop_wooden_dock_pier' || a === 'terrain_river_rowboat') stampWake(inst.x, inst.z, 2.2 * sc, 0.92);
        else if (a.includes('rock_river') || a.includes('rock_waterworn') || a.includes('boulder')) {
          const idx = Math.max(0, Math.min(D - 1, Math.round(inst.z))) * W + Math.max(0, Math.min(W - 1, Math.round(inst.x)));
          if (rivers.waterDistGrid[idx] < 2.2) stampWake(inst.x, inst.z, 2.1 * sc, 0.95);
        }
      }
      const sdfBytes = new Uint8Array(N * 4);
      for (let z = 0; z < D; z++) for (let x = 0, row = z * W; x < W; x++) {
        const i = row + x; let d = eff[i];
        if (rivers.waterDistGrid[i] > 0.25 && x > 0 && x < W - 1 && z > 0 && z < D - 1 && (zone.tileType[i] === 8 || zone.tileType[i - 1] === 8 || zone.tileType[i + 1] === 8 || zone.tileType[i - W] === 8 || zone.tileType[i + W] === 8)) d = (eff[i] * 4 + eff[i - 1] + eff[i + 1] + eff[i - W] + eff[i + W]) * 0.125;
        const b = Math.max(0, Math.min(255, Math.round(((d + 4.0) / 8.0) * 255))), g = Math.max(0, Math.min(255, Math.round(Math.min(1, obsWake[i]) * 255))), o = i * 4;
        sdfBytes[o] = b; sdfBytes[o + 1] = g; sdfBytes[o + 2] = b; sdfBytes[o + 3] = 255;
      }
      waterSdfTex = new THREE.DataTexture(sdfBytes, W, D, THREE.RGBAFormat, THREE.UnsignedByteType);
      waterSdfTex.minFilter = waterSdfTex.magFilter = THREE.LinearFilter; waterSdfTex.wrapS = waterSdfTex.wrapT = THREE.ClampToEdgeWrapping; waterSdfTex.flipY = false; waterSdfTex.needsUpdate = true;
    } else { waterSdfTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); waterSdfTex.needsUpdate = true; }
    const wMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      uniforms: {
        uZoneSize: { value: new THREE.Vector2(W, D) }, uUseSdf: { value: useSdf ? 1.0 : 0.0 }, uIsSub: { value: isSub ? 1.0 : 0.0 },
        uClassicDeepCol: { value: new THREE.Color(isSub ? 0x062030 : 0x125a6e) },
        uClassicShallowCol: { value: new THREE.Color(isSub ? 0x0e4258 : 0x359ea8) },
        uClassicFoamCol: { value: new THREE.Color(isSub ? 0x358296 : 0xf0fbff) },
        uClassicAlpha: { value: isSub ? 0.88 : 0.91 }, uClassicGlowScale: { value: isSub ? 0.52 : 0.42 }, uGlowScale: { value: isSub ? 0.65 : 0.58 },
      },
      vertexShader: `attribute vec2 aFlow; attribute float aDepth; varying vec3 vWPos; varying vec2 vFlow; varying float vDepth;
        void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWPos = wp.xyz; vFlow = aFlow; vDepth = aDepth; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `uniform float uTime, uUseSdf, uIsSub, uClassicAlpha, uClassicGlowScale, uGlowScale;
        uniform sampler2D uNoiseTex, uWaterSdfTex; uniform vec2 uZoneSize;
        uniform vec3 uClassicDeepCol, uClassicShallowCol, uClassicFoamCol, uShallowCol, uMidCol, uDeepCol, uFoamCol, uCausticCol, uSkyHorizonCol, uSkyZenithCol, uSunSpecCol, uSunDir;
        uniform vec4 uWaterParamsA, uWaterParamsB, uWaterParamsC, uWaterParamsD, uWaterParamsE, uClassicScales;
        varying vec3 vWPos; varying vec2 vFlow; varying float vDepth;
        ${WORLD_LIGHT_FIELD_PARS_GLSL}
        vec3 evalWaterLightField(vec3 wPos, vec3 waterCol, vec3 waterN, vec3 viewDir, float specPow, float specMul, float radScale) {
          if (uWorldLightRange.y <= 0.5) return vec3(0.0);
          ivec4 cell = sampleLightCell(wPos); int count = cell.a + cell.b; if (count <= 0) return vec3(0.0);
          int base = cell.r + (cell.g << 8); vec3 acc = vec3(0.0);
          for (int k = 0; k < 36; k++) {
            if (k >= count) break;
            int li = fetchClusterLightIdx(base + k);
            vec4 posRad = texelFetch(uWorldLightTex, ivec2(li, 0), 0); vec3 dVec = posRad.xyz - wPos;
            float rad = posRad.w * radScale, d2 = dot(dVec, dVec); if (d2 >= rad * rad) continue;
            float d = sqrt(d2), t = 1.0 - d / max(rad, 0.1); vec3 H = normalize(dVec / max(d, 0.001) + viewDir);
            acc += (waterCol * 0.46 + vec3(pow(max(dot(waterN, H), 0.0), specPow) * specMul)) * texelFetch(uWorldLightTex, ivec2(li, 1), 0).rgb * ((t * t) / (1.0 + 0.23 * d + 0.085 * d2));
          }
          return acc;
        }
        void main() {
          vec2 fl = length(vFlow) > 0.01 ? normalize(vFlow) : vec2(1.0, 0.0);
          vec3 viewDir = normalize(cameraPosition - vWPos);
          vec4 classicOut = vec4(0.0);
          if (uWaterParamsE.w > 0.5) {
            float cyc = uTime * 0.40 * uClassicScales.x, ph0 = fract(cyc), ph1 = fract(cyc + 0.5), wBlend = abs(2.0 * ph0 - 1.0);
            vec2 p = vWPos.xz * 0.145;
            vec4 n1 = mix(textureLod(uNoiseTex, p - fl * (ph0 * 0.62), 0.0), textureLod(uNoiseTex, p - fl * (ph1 * 0.62) + vec2(0.37, 0.61), 0.0), wBlend);
            vec2 p2 = p * 2.0 + (n1.rg - 0.5) * 0.11;
            vec4 n2 = mix(textureLod(uNoiseTex, p2 - fl * (ph0 * 0.92), 0.0), textureLod(uNoiseTex, p2 - fl * (ph1 * 0.92) + vec2(0.53, 0.29), 0.0), wBlend);
            float effDepth = vDepth, obsWake = 0.0;
            if (uUseSdf > 0.5) {
              vec2 sUv = (clamp(vWPos.xz, vec2(0.5), uZoneSize - vec2(1.5)) + 0.5) / uZoneSize;
              vec4 sdfS = textureLod(uWaterSdfTex, sUv, 0.0);
              float sdf = (sdfS.r - 0.5) * 8.0; obsWake = sdfS.g;
              float inCanal = step(abs(vWPos.x - 237.0), 4.2) * step(196.0, vWPos.z) * step(vWPos.z, 236.0);
              float bankWob = ((n1.r - 0.5) * 0.26 + (n2.g - 0.5) * 0.11) * (1.0 - inCanal);
              effDepth = clamp(-(sdf + bankWob * 0.65) / 1.75, 0.0, 1.0);
              if (effDepth <= 0.002) discard;
            }
            float ripple = clamp(n1.b * 0.50 + n2.r * 0.50, 0.0, 1.0);
            vec3 col = mix(uClassicShallowCol, uClassicDeepCol, smoothstep(0.08, 0.84, effDepth));
            col = mix(col * 0.94, col * 1.18, smoothstep(0.22, 0.78, ripple));
            float fSc = uClassicScales.y;
            float highlandRapids = smoothstep(0.3, 4.5, vWPos.y) * smoothstep(0.46, 0.78, n2.g * 0.55 + n1.b * 0.45) * 0.58 * fSc;
            float bankFoam = smoothstep(0.30, 0.02, effDepth) * smoothstep(0.34, 0.70, n2.g * 0.6 + n1.r * 0.4) * 0.70 * fSc;
            float crestSparkle = smoothstep(0.64, 0.86, n2.g * 0.55 + n1.b * 0.45) * 0.36 * fSc;
            float obsFoam = uWaterParamsD.x > 0.01 ? smoothstep(0.24, 0.78, obsWake) * smoothstep(0.28, 0.80, n2.g * 0.6 + n1.r * 0.4 + obsWake * 0.24) * uWaterParamsD.x : 0.0;
            vec3 waterCol = mix(col, uClassicFoamCol, clamp(bankFoam + crestSparkle + highlandRapids + obsFoam, 0.0, 0.88));
            vec3 waterN = normalize(vec3((n2.r - 0.5) * 0.26, 1.0, (n2.g - 0.5) * 0.26));
            waterCol += evalWaterLightField(vWPos, waterCol, waterN, viewDir, 26.0, 0.437 * uClassicScales.z, 1.35) * uClassicGlowScale;
            classicOut = vec4(waterCol, mix(0.0, clamp(uClassicAlpha * uClassicScales.w, 0.25, 0.96), smoothstep(0.0, 0.18, effDepth)));
            gl_FragColor = classicOut;
          } else {
            float minAlpha = uWaterParamsA.x, deepAlpha = uWaterParamsA.y, depthCurve = uWaterParamsA.z, flowSpd = uWaterParamsA.w;
            float ripScale = uWaterParamsB.x, normStr = uWaterParamsB.y, fresPow = uWaterParamsB.z, fresStr = uWaterParamsB.w;
            float specPow = uWaterParamsC.x, specStr = uWaterParamsC.y, shoreW = uWaterParamsC.z, shoreStr = uWaterParamsC.w;
            float obsStr = uWaterParamsD.x, rapidsStr = uWaterParamsD.y, causticStr = uWaterParamsD.z, styleMode = uWaterParamsD.w;
            vec2 perp = vec2(-fl.y, fl.x);
            float cyc = uTime * flowSpd, ph0 = fract(cyc), ph1 = fract(cyc + 0.5), wBlend = abs(2.0 * ph0 - 1.0);
            vec2 pFlow = vec2(dot(vWPos.xz, fl) * 0.78, dot(vWPos.xz, perp) * 1.18) * ripScale;
            vec4 n1 = mix(textureLod(uNoiseTex, pFlow - vec2(ph0 * 0.85, 0.0), 0.0), textureLod(uNoiseTex, pFlow - vec2(ph1 * 0.85, 0.0) + vec2(0.37, 0.61), 0.0), wBlend);
            vec2 p2 = pFlow * 2.15 + (n1.rg - 0.5) * 0.14;
            vec4 n2 = mix(textureLod(uNoiseTex, p2 - vec2(ph0 * 1.25, 0.0), 0.0), textureLod(uNoiseTex, p2 - vec2(ph1 * 1.25, 0.0) + vec2(0.53, 0.29), 0.0), wBlend);
            vec4 n3 = textureLod(uNoiseTex, vWPos.xz * (ripScale * 3.4) - fl * (uTime * flowSpd * 0.55), 0.0);
            float effDepth = vDepth, obsWake = 0.0;
            if (uUseSdf > 0.5) {
              vec2 sUv = (clamp(vWPos.xz, vec2(0.5), uZoneSize - vec2(1.5)) + 0.5) / uZoneSize;
              vec4 sdfS = textureLod(uWaterSdfTex, sUv, 0.0);
              float sdfRaw = (sdfS.r - 0.5) * 8.0; obsWake = sdfS.g;
              float inCanal = step(abs(vWPos.x - 237.0), 4.2) * step(196.0, vWPos.z) * step(vWPos.z, 236.0);
              float bankWob = ((n1.r - 0.5) * 0.24 + (n2.g - 0.5) * 0.10) * (1.0 - inCanal);
              float sdfDepth = clamp(-(sdfRaw + bankWob * 0.55) / 2.2, 0.0, 1.0);
              effDepth = mix(sdfDepth, min(1.0, max(sdfDepth, vDepth * 0.82)), 0.35);
              if (sdfDepth <= 0.002) discard;
            }
            float dPow = pow(clamp(effDepth, 0.0, 1.0), depthCurve);
            vec3 col = mix(mix(uShallowCol, uMidCol, smoothstep(0.0, 0.48, dPow)), uDeepCol, smoothstep(0.42, 0.96, dPow));
            if (uIsSub > 0.5) col *= 0.62;
            float nx = (n1.r - 0.5) * 0.55 + (n2.r - 0.5) * 0.35 + (n3.r - 0.5) * 0.22;
            float nz = (n1.g - 0.5) * 0.55 + (n2.g - 0.5) * 0.35 + (n3.g - 0.5) * 0.22;
            vec3 waterN = normalize(vec3(nx * normStr, 1.0, nz * normStr));
            float ndv = clamp(dot(waterN, viewDir), 0.0, 1.0);
            float caustNet = pow(clamp(1.0 - abs(n1.b - n2.r) * 2.4, 0.0, 1.0), 3.0);
            col += uCausticCol * caustNet * (1.0 - smoothstep(0.08, 0.68, effDepth)) * (1.0 - uIsSub * 0.6) * causticStr * 0.48;
            col = mix(col * 0.92, col * 1.14, smoothstep(0.32, 0.82, n1.b * 0.55 + n2.g * 0.45) * (styleMode > 0.5 ? 0.55 : 0.85));
            vec3 reflDir = reflect(-viewDir, waterN);
            vec3 skyCol = mix(uSkyHorizonCol, uSkyZenithCol, pow(clamp(reflDir.y * 0.85 + 0.15, 0.0, 1.0), 0.72));
            if (styleMode > 0.5) skyCol = mix(skyCol, mix(uSkyHorizonCol, vec3(1.0), 0.25), smoothstep(0.35, 0.78, sin(pFlow.x * 5.0 + n1.r * 4.0) * 0.5 + 0.5) * 0.22);
            float fresnel = pow(1.0 - ndv, fresPow);
            vec3 waterCol = mix(col, skyCol, clamp(fresnel * fresStr * (0.35 + 0.65 * effDepth), 0.0, 0.82));
            float sunSpec = pow(max(dot(waterN, normalize(normalize(uSunDir) + viewDir)), 0.0), specPow) * specStr;
            if (styleMode > 0.5) sunSpec = smoothstep(0.28, 0.55, sunSpec) * 0.75;
            waterCol += uSunSpecCol * sunSpec * (1.0 - uIsSub * 0.85);
            float foamNoise = n2.g * 0.55 + n1.r * 0.30 + n3.b * 0.15, shoreFoam = 0.0;
            if (styleMode > 0.5) {
              float wRip = 0.5 + 0.5 * sin(effDepth * 26.0 - uTime * 3.8 + n1.r * 4.2);
              shoreFoam = clamp(smoothstep(shoreW * 0.42, 0.01, effDepth) * 0.92 + smoothstep(shoreW, shoreW * 0.32, effDepth) * smoothstep(0.56, 0.76, wRip) * 0.68, 0.0, 1.0) * shoreStr;
            } else {
              float sg = smoothstep(shoreW, 0.01, effDepth);
              shoreFoam = sg * smoothstep(0.24, 0.68, foamNoise + sg * 0.34) * shoreStr;
            }
            float wakeWave = 0.5 + 0.5 * sin(obsWake * 12.0 - uTime * 4.6 + foamNoise * 5.2 + pFlow.x * 3.5);
            float obsFoam = smoothstep(0.22, 0.78, obsWake) * (styleMode > 0.5 ? smoothstep(0.46, 0.72, wakeWave * 0.65 + obsWake * 0.42) : smoothstep(0.28, 0.80, foamNoise * 0.72 + wakeWave * 0.28 + obsWake * 0.22)) * obsStr;
            float highlandRapids = smoothstep(0.35, 5.2, vWPos.y) * smoothstep(0.44, 0.80, n2.g * 0.58 + n1.b * 0.42) * rapidsStr;
            float crestSparkle = smoothstep(0.68, 0.90, n2.g * 0.52 + n3.r * 0.48) * (0.24 + 0.20 * rapidsStr);
            float totalFoam = clamp(shoreFoam + obsFoam + highlandRapids + crestSparkle, 0.0, 0.94);
            waterCol = mix(waterCol, uFoamCol, totalFoam);
            waterCol += evalWaterLightField(vWPos, waterCol, waterN, viewDir, 34.0, 0.837, 1.45) * uGlowScale;
            float baseAlpha = mix(minAlpha, deepAlpha, smoothstep(0.04, 0.78, dPow));
            gl_FragColor = vec4(waterCol, clamp(max(baseAlpha, totalFoam * 0.92 + fresnel * 0.28), 0.0, 0.97) * smoothstep(0.0, 0.08, effDepth));
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          if (uWaterParamsE.w > 0.5) gl_FragColor = classicOut;
        }`,
    });
    wMat.uniforms.uTime = uTime;
    wMat.uniforms.uNoiseTex = { value: getDetailTexture() };
    wMat.uniforms.uWaterSdfTex = { value: waterSdfTex };
    Object.assign(wMat.uniforms, worldLightFieldUniforms, sharedWaterUniforms);
    wMat.userData.waterSdfTex = waterSdfTex;
    this.waterMaterial = wMat;
    const step = useSdf ? 1 : 2;
    for (let bz = 0; bz < D - 1; bz += WCELL) for (let bx = 0; bx < W - 1; bx += WCELL) {
      const pos: number[] = [], flow: number[] = [], depth: number[] = [], idxArr: number[] = [];
      const pushV = (vx: number, vz: number, fx: number, fz: number) => {
        const gIdx = Math.min(D - 1, Math.max(0, vz)) * W + Math.min(W - 1, Math.max(0, vx));
        const wy = rivers ? rivers.waterYGrid[gIdx] : waterY;
        pos.push(vx, wy + (useSdf ? 0.03 : 0), vz);
        flow.push(fx, fz);
        const h = zone.height[gIdx];
        depth.push(Math.max(0, Math.min(1, (wy - Math.max(wy - 1.6, h)) / 1.45)));
      };
      let vBase = 0;
      const maxZ = Math.min(D - 1, bz + WCELL), maxX = Math.min(W - 1, bx + WCELL);
      for (let cz = bz; cz < maxZ; cz += step) for (let cx = bx; cx < maxX; cx += step) {
        const xEnd = Math.min(W - 1, cx + step), zEnd = Math.min(D - 1, cz + step);
        let hasWater = false;
        if (useSdf && rivers) {
          const i00 = cz * W + cx, i10 = cz * W + xEnd, i01 = zEnd * W + cx, i11 = zEnd * W + xEnd;
          hasWater = Math.min(rivers.waterDistGrid[i00], rivers.waterDistGrid[i10], rivers.waterDistGrid[i01], rivers.waterDistGrid[i11]) < 1.6
            || zone.tileType[i00] === 8 || zone.tileType[i10] === 8 || zone.tileType[i01] === 8 || zone.tileType[i11] === 8;
        } else {
          for (let z = Math.max(0, cz - 1); z <= Math.min(D - 1, zEnd + 1) && !hasWater; z++) {
            for (let x = Math.max(0, cx - 1); x <= Math.min(W - 1, xEnd + 1); x++) {
              const idx = z * W + x, tt = zone.tileType[idx], h = zone.height[idx];
              if (tt === 8 || tt === 13 || (isSub && h > -1.6 && h < waterY + 0.04)) { hasWater = true; break; }
            }
          }
        }
        if (!hasWater) continue;
        const sFlow = rivers ? rivers.nearestSample(cx + step * 0.5, cz + step * 0.5).sample : null;
        const fx = sFlow ? sFlow.tx : 0.25, fz = sFlow ? sFlow.tz : 0.97;
        pushV(cx, cz, fx, fz); pushV(xEnd, cz, fx, fz); pushV(cx, zEnd, fx, fz); pushV(xEnd, zEnd, fx, fz);
        idxArr.push(vBase, vBase + 2, vBase + 1, vBase + 1, vBase + 2, vBase + 3); vBase += 4;
      }
      if (vBase > 0) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
        geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
        geo.setIndex(new THREE.Uint32BufferAttribute(idxArr, 1)); geo.computeBoundingSphere();
        const m = new THREE.Mesh(geo, wMat); m.matrixAutoUpdate = false; m.updateMatrix(); this.waterGroup.add(m);
      }
    }
    this.waterGroup.matrixWorldNeedsUpdate = true;
    if (isSub) return;
    if (rivers && rivers.waterfallDrops.length > 0) {
      const classicGroup = new THREE.Group(), curvedGroup = new THREE.Group();
      classicGroup.matrixAutoUpdate = false; classicGroup.updateMatrix();
      curvedGroup.matrixAutoUpdate = false; curvedGroup.updateMatrix();
      const classicFallMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime; varying vec2 vUv; void main() {
          float s1 = 0.5 + 0.5 * sin(vUv.y * 24.0 + uTime * 9.5 + sin(vUv.x * 16.0) * 1.4), s2 = 0.5 + 0.5 * sin(vUv.y * 40.0 + uTime * 14.5 - vUv.x * 10.0);
          float foam = clamp(s1 * 0.55 + s2 * 0.45 + smoothstep(0.24, 0.0, vUv.y) * 0.72 + smoothstep(0.84, 1.0, vUv.y) * 0.48, 0.0, 1.0);
          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          gl_FragColor = vec4(mix(vec3(0.24, 0.74, 0.84), vec3(0.95, 0.99, 1.0), smoothstep(0.28, 0.82, foam)), edge * (0.72 + 0.26 * foam));
        }`,
      });
      const classicMistMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { uTime },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime; varying vec2 vUv; void main() {
          vec2 p = vUv * 2.0 - 1.0; float r = length(p), w = 0.5 + 0.5 * sin(r * 18.0 - uTime * 7.5 + atan(p.y, p.x) * 3.0);
          gl_FragColor = vec4(mix(vec3(0.68, 0.93, 0.98), vec3(0.96, 0.99, 1.0), w), smoothstep(1.0, 0.18, r) * (0.45 + 0.42 * w) * 0.78);
        }`,
      });
      const curvedFallMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime, uNoiseTex: { value: getDetailTexture() }, ...sharedWaterUniforms },
        vertexShader: `varying vec2 vUv; varying vec3 vWNorm; void main() { vUv = uv; vWNorm = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime; uniform sampler2D uNoiseTex; uniform vec3 uWaterfallCoreCol, uFoamCol, uSkyHorizonCol; uniform vec4 uWaterParamsD, uWaterParamsE; varying vec2 vUv; varying vec3 vWNorm;
          void main() {
            float styleMode = uWaterParamsD.w, foamBoost = uWaterParamsE.x, lipWarp = (texture2D(uNoiseTex, vec2(vUv.x * 2.4, 0.25)).r - 0.5) * 0.18, vW = clamp(vUv.y + lipWarp * (1.0 - vUv.y), 0.0, 1.0);
            float n1 = texture2D(uNoiseTex, vec2(vUv.x * 5.2, vW * 0.9 - uTime * 1.45)).r, n2 = texture2D(uNoiseTex, vec2(vUv.x * 11.5 + 0.37, vW * 1.7 - uTime * 2.35)).g;
            float ribbons = smoothstep(0.24, 0.76, n1 * 0.55 + n2 * 0.45), chutes = smoothstep(0.18, 0.85, 0.55 + 0.45 * sin(vUv.x * 26.0 + n1 * 3.8));
            float rawFoam = clamp((ribbons * (0.55 + 0.45 * chutes) * 0.84 + smoothstep(0.16, 0.0, vW) * (0.45 + 0.45 * n2) + smoothstep(0.66, 1.0, vW) * (0.65 + 0.35 * n1)) * foamBoost, 0.0, 1.0);
            float foam = styleMode > 0.5 ? smoothstep(0.30, 0.62, rawFoam) : smoothstep(0.22, 0.84, rawFoam);
            float alpha = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x) * smoothstep(0.0, 0.08, vW) * clamp(0.45 + 0.52 * foam, 0.0, 0.96);
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(mix(mix(uWaterfallCoreCol, uSkyHorizonCol, 0.14 + 0.24 * max(0.0, vWNorm.y)), uFoamCol, foam), alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const curvedMistMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uTime, uNoiseTex: { value: getDetailTexture() }, ...sharedWaterUniforms },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime; uniform sampler2D uNoiseTex; uniform vec3 uShallowCol, uFoamCol; uniform vec4 uWaterParamsD, uWaterParamsE; varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
            float n = texture2D(uNoiseTex, vUv * 3.0 + vec2(0.0, -uTime * 0.65)).r, ripple = 0.5 + 0.5 * sin(r * 14.0 - uTime * 5.2 + n * 4.5);
            float foam = clamp((smoothstep(0.72, 0.06, r) * (0.65 + 0.35 * n) * 0.85 + ripple * 0.38 * (1.0 - r)) * uWaterParamsE.x, 0.0, 1.0);
            if (uWaterParamsD.w > 0.5) foam = smoothstep(0.32, 0.62, foam);
            gl_FragColor = vec4(mix(uShallowCol * 1.1, uFoamCol, smoothstep(0.20, 0.72, foam)), smoothstep(1.0, 0.14, r) * clamp(0.22 + 0.72 * foam, 0.0, 0.92));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const cFallGs: THREE.BufferGeometry[] = [], cMistGs: THREE.BufferGeometry[] = [], uFallGs: THREE.BufferGeometry[] = [], uMistGs: THREE.BufferGeometry[] = [];
      const wMat4 = new THREE.Matrix4(), wObj = new THREE.Object3D();
      for (const drop of rivers.waterfallDrops) {
        const hDrop = Math.max(1.8, drop.yTop - drop.yBot + 0.7), wDrop = Math.max(5.0, drop.w * 1.15);
        for (const [zOff, tilt] of [[0, -0.34], [0.42, -0.46]] as const) {
          wObj.position.set(drop.x + Math.sin(drop.yaw) * zOff, (drop.yTop + drop.yBot) * 0.5, drop.z + Math.cos(drop.yaw) * zOff);
          wObj.rotation.set(tilt, drop.yaw, 0, 'YXZ'); wObj.scale.setScalar(1); wObj.updateMatrix();
          cFallGs.push(new THREE.PlaneGeometry(wDrop, hDrop).applyMatrix4(wObj.matrix));
        }
        wObj.position.set(drop.x + Math.sin(drop.yaw) * (hDrop * 0.25), drop.yBot + 0.06, drop.z + Math.cos(drop.yaw) * (hDrop * 0.25));
        wObj.rotation.set(0, drop.yaw, 0, 'XYZ'); wObj.updateMatrix();
        cMistGs.push(new THREE.PlaneGeometry(wDrop * 1.35, wDrop * 0.95).rotateX(-Math.PI / 2).applyMatrix4(wObj.matrix));
        const hCurv = Math.max(1.6, drop.yTop - drop.yBot + 0.35), wCurv = Math.max(4.6, drop.w * 0.94), runFwd = Math.max(2.0, hCurv * 0.85);
        wObj.position.set(drop.x - Math.sin(drop.yaw) * (runFwd * 0.42), (drop.yTop + drop.yBot) * 0.5, drop.z - Math.cos(drop.yaw) * (runFwd * 0.42));
        wObj.rotation.set(0, drop.yaw, 0, 'XYZ'); wObj.updateMatrix();
        uFallGs.push(buildCurvedWaterfallGeometry(wCurv, hCurv, runFwd).applyMatrix4(wObj.matrix));
        wObj.position.set(drop.x + Math.sin(drop.yaw) * (runFwd * 0.58), drop.yBot + 0.07, drop.z + Math.cos(drop.yaw) * (runFwd * 0.58));
        wObj.updateMatrix(); wMat4.copy(wObj.matrix);
        uMistGs.push(new THREE.PlaneGeometry(wCurv * 1.42, wCurv * 1.08).rotateX(-Math.PI / 2).applyMatrix4(wMat4));
      }
      for (const [grp, gs, mat, wn] of [[classicGroup, cFallGs, classicFallMat, false], [classicGroup, cMistGs, classicMistMat, false], [curvedGroup, uFallGs, curvedFallMat, true], [curvedGroup, uMistGs, curvedMistMat, false]] as const) {
        const m = new THREE.Mesh(mergeWaterGeos([...gs], wn), mat); m.matrixAutoUpdate = false; m.updateMatrix(); grp.add(m);
      }
      this.classicFallsGroup = classicGroup; this.curvedFallsGroup = curvedGroup;
      this.waterGroup.add(classicGroup, curvedGroup);
      this.syncWaterfallMode();
    }
    const fountains = zone.instances.filter((i) => i.asset === 'prop_town_fountain_plaza');
    if (fountains.length > 0) {
      const poolMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uTime },
        vertexShader: `varying vec2 vP; void main() { vP = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime; varying vec2 vP; void main() {
          float r = length(vP), ring = 0.5 + 0.5 * sin(r * 24.0 - uTime * 5.2), sp = 0.0;
          for (int k = 0; k < 4; k++) { float a = float(k) * 1.5707963, d = length(vP - vec2(cos(a), sin(a)) * 0.56), w = fract(d * 4.5 - uTime * 1.45); sp += smoothstep(0.28, 0.0, d) * (smoothstep(0.65, 0.92, w) * 0.65 + smoothstep(0.11, 0.0, d) * 0.85); }
          vec3 col = mix(mix(vec3(0.10, 0.52, 0.64), vec3(0.32, 0.78, 0.88), ring * 0.55), vec3(0.92, 0.98, 1.0), clamp(sp, 0.0, 0.9));
          gl_FragColor = vec4(col, 0.86);
        }`,
      });
      const jetMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime; varying vec2 vUv; void main() {
          float flow = 0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 11.5), froth = smoothstep(0.35, 0.88, flow) * 0.65 + smoothstep(0.75, 1.0, vUv.x) * 0.45;
          gl_FragColor = vec4(mix(vec3(0.38, 0.82, 0.94), vec3(0.95, 0.99, 1.0), clamp(froth, 0.0, 0.95)), 0.88);
        }`,
      });
      const basePool = new THREE.CircleGeometry(0.82, 8).rotateX(-Math.PI / 2).rotateY(Math.PI / 8);
      const bpa = basePool.getAttribute('position'), buv = basePool.getAttribute('uv');
      for (let i = 0; i < bpa.count; i++) buv.setXY(i, bpa.getX(i), bpa.getZ(i));
      basePool.translate(0, 0.72, 0);
      const jetCurves = [0, 1, 2, 3].map((k) => {
        const a = (k * Math.PI) / 2, ca = Math.cos(a), sa = Math.sin(a);
        return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(ca * 0.25, 1.38, sa * 0.25), new THREE.Vector3(ca * 0.46, 1.32, sa * 0.46), new THREE.Vector3(ca * 0.56, 0.70, sa * 0.56)), 12, 0.028, 6, false);
      });
      const fPoolGs: THREE.BufferGeometry[] = [], fJetGs: THREE.BufferGeometry[] = [], fObj = new THREE.Object3D();
      for (const fi of fountains) {
        fObj.position.set(fi.x, computeSnappedY(zone, fi), fi.z); fObj.rotation.set(0, fi.yaw || 0, 0); fObj.scale.setScalar(fi.scale || 1); fObj.updateMatrix();
        fPoolGs.push(basePool.clone().applyMatrix4(fObj.matrix));
        for (const jg of jetCurves) fJetGs.push(jg.clone().applyMatrix4(fObj.matrix));
      }
      basePool.dispose(); for (const jg of jetCurves) jg.dispose();
      const pm = new THREE.Mesh(mergeWaterGeos(fPoolGs), poolMat), jm = new THREE.Mesh(mergeWaterGeos(fJetGs), jetMat);
      pm.matrixAutoUpdate = jm.matrixAutoUpdate = false; pm.updateMatrix(); jm.updateMatrix(); this.waterGroup.add(pm, jm);
    }
    const mills = zone.instances.filter((i) => i.asset === 'terrain_watermill');
    for (const mi of mills) {
      const sc = mi.scale || 1, my = computeSnappedY(zone, mi), s = rivers!.nearestSample(mi.x, mi.z).sample;
      const dir = s.tx * Math.sin(mi.yaw) + s.tz * Math.cos(mi.yaw) >= 0 ? 1 : -1, speed = -dir * 1.25;
      const splashMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { uTime, uDir: { value: dir } },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime, uDir; varying vec2 vUv; void main() {
          vec2 p = vUv * 2.0 - 1.0; float env = smoothstep(1.0, 0.2, abs(p.x)) * smoothstep(1.0, 0.15, abs(p.y));
          float wake = 0.5 + 0.5 * sin(p.y * 14.0 - uTime * 8.2 * uDir + sin(p.x * 6.0) * 1.2);
          float churn = smoothstep(0.55, 0.0, length(vec2(p.x * 1.3, p.y * 1.7))) * (0.55 + 0.45 * sin(uTime * 11.0 + p.y * 18.0));
          float a = env * clamp(churn * 0.95 + smoothstep(0.32, 0.92, wake) * 0.52 * smoothstep(-0.9, 0.5, p.y * uDir), 0.0, 0.9);
          gl_FragColor = vec4(mix(vec3(0.45, 0.82, 0.92), vec3(0.95, 0.99, 1.0), clamp(churn + 0.35, 0.0, 1.0)), a * 0.85);
        }`,
      });
      const sg = new THREE.Group(); sg.position.set(mi.x, waterY + 0.024, mi.z); sg.rotation.y = mi.yaw; sg.matrixAutoUpdate = false; sg.updateMatrix();
      const sm = new THREE.Mesh(new THREE.PlaneGeometry(0.88 * sc, 2.35 * sc).rotateX(-Math.PI / 2), splashMat);
      sm.position.set(1.08 * sc, 0, -0.02 * sc); sm.matrixAutoUpdate = false; sm.updateMatrix(); sg.add(sm); this.waterGroup.add(sg);
      const targetGroup = this.waterwheelGroup, targetWheels = this.waterwheels;
      this.loadModelTemplate('terrain_watermill').then(({ scene }) => {
        const rotorSrc = scene.getObjectByName('Waterwheel_Rotor');
        if (!rotorSrc) return;
        const rotor = rotorSrc.clone(true), holder = new THREE.Group();
        rotor.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = m.receiveShadow = true; });
        holder.position.set(mi.x, my, mi.z); holder.rotation.y = mi.yaw; holder.scale.setScalar(sc);
        holder.add(rotor); targetGroup.add(holder); targetWheels.push({ mesh: rotor, speed }); eventBus.emit('scene:shadowsDirty');
      });
    }
    this.waterGroup.matrixWorldNeedsUpdate = true;
  }
  public getHeroSeat(heroIndex: number): BenchSeatTarget | undefined { return this.seatedHeroes.get(heroIndex); }
  public setHeroSeated(heroIndex: number, seat: BenchSeatTarget | null): void {
    const holder = this.heroMeshes[heroIndex], hero = gameStore.state.party[heroIndex];
    if (seat) {
      this.seatedHeroes.set(heroIndex, seat);
      if (holder) { holder.position.set(seat.seatX, seat.groundY, seat.seatZ); holder.rotation.y = seat.seatYaw; }
      characterAnimator.setMoving(`hero_${heroIndex}`, false); characterAnimator.setSeated(`hero_${heroIndex}`, true, Math.max(0.26, seat.seatSurfaceY - seat.groundY));
    } else {
      this.seatedHeroes.delete(heroIndex); characterAnimator.setSeated(`hero_${heroIndex}`, false);
      if (holder && hero && this.activeZone) {
        holder.position.set(hero.gridX, isInteriorZone(this.activeZone.id) ? 0 : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ), hero.gridZ);
        this.lastHeroCoords[heroIndex] = { x: hero.gridX, z: hero.gridZ };
      }
    }
    eventBus.emit('scene:shadowsDirty');
  }
  public clearAllSeatedHeroes(): void { for (const idx of Array.from(this.seatedHeroes.keys())) this.setHeroSeated(idx, null); }
  public syncPartyForZoneChange(): void {
    this.seatedHeroes.clear();
    const party = gameStore.state.party, sig = party.map((h) => `${h.classId}:${h.modelAsset}`).join('|');
    if (!this.activeZone || this.heroMeshes.length !== party.length || sig !== this.spawnedPartySig) { this.rebuildPartyMiniatures(); return; }
    const isInt = isInteriorZone(this.activeZone.id), selIdx = gameStore.state.selectedHeroIndex;
    for (let idx = 0; idx < party.length; idx++) {
      const hero = party[idx], holder = this.heroMeshes[idx]; if (!holder) continue;
      holder.position.set(hero.gridX, isInt ? 0 : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ), hero.gridZ);
      this.lastHeroCoords[idx] = { x: hero.gridX, z: hero.gridZ }; characterAnimator.setMoving(`hero_${idx}`, false); characterAnimator.setSeated(`hero_${idx}`, false);
      const ring = this.heroRings[idx]; if (ring) { ring.position.z = 0; ring.visible = idx === selIdx; (ring.material as THREE.MeshBasicMaterial).opacity = idx === selIdx ? 0.58 : 0; }
    }
    this.syncHeroEquipment(); eventBus.emit('scene:shadowsDirty');
  }
  public rebuildPartyMiniatures(): void {
    const gen = ++this.partyRebuildGen; this.spawnedPartySig = gameStore.state.party.map((h) => `${h.classId}:${h.modelAsset}`).join('|');
    characterAnimator.clearByPrefix('hero_'); for (const vr of this.heroVisualRoots) if (vr) heroEquipmentVisuals.disposeHero(vr);
    this.partyGroup.clear(); this.heroMeshes = []; this.heroVisualRoots = []; this.heroRings = []; this.heroHitProxies = []; this.lastHeroCoords = []; this.lastHeroShadowCoords = [];
    const syncBundle = getCharAssetsSync();
    gameStore.state.party.forEach((hero, idx) => {
      const holder = new THREE.Group(), y = this.activeZone ? (isInteriorZone(this.activeZone.id) ? 0 : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ)) : 7.5;
      holder.position.set(hero.gridX, y, hero.gridZ);
      const hitProxy = new THREE.Mesh(this.heroHitGeo, this.hitProxyMat); hitProxy.layers.set(2); hitProxy.userData = { entityKind: 'hero', heroIndex: idx };
      this.heroHitProxies.push(hitProxy);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(hero.accentColor), side: THREE.DoubleSide, transparent: true, opacity: idx === gameStore.state.selectedHeroIndex ? 0.58 : 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.025; holder.add(ring); this.heroRings.push(ring);
      this.partyGroup.add(holder); this.heroMeshes.push(holder); this.heroVisualRoots.push(null); this.lastHeroCoords.push({ x: hero.gridX, z: hero.gridZ });
      const attach = (bundle: CharAssetBundle) => {
        if (gen !== this.partyRebuildGen) return;
        const liveHero = gameStore.state.party[idx] ?? hero, actor = createCharacterActor(bundle, liveHero.modelAsset, liveHero, gameStore.state.temperedLevels);
        holder.add(actor.root); this.heroVisualRoots[idx] = actor.root;
        characterAnimator.registerActor(`hero_${idx}`, actor, { worldAnchor: holder, inCombat: gameStore.state.mode === 'combat' });
        heroEquipmentVisuals.registerHeroActor(actor.root, actor, getHeroEquipSignature(liveHero, gameStore.state.temperedLevels));
        eventBus.emit('scene:shadowsDirty');
      };
      if (syncBundle) attach(syncBundle); else preloadCharacterAssets().then(attach);
    });
  }
  public syncHeroEquipment(heroIndex?: number): void {
    const party = gameStore.state.party;
    for (const idx of heroIndex !== undefined ? [heroIndex] : party.map((_, i) => i)) {
      const hero = party[idx], root = this.heroVisualRoots[idx]; if (hero && root) heroEquipmentVisuals.syncHero(root, hero, gameStore.state.temperedLevels, () => eventBus.emit('scene:shadowsDirty'));
    }
  }
  public setHeroAnimLock(heroIndex: number, locked: boolean, finalX?: number, finalZ?: number): void {
    if (locked) this.heroAnimLocks.add(heroIndex);
    else { this.heroAnimLocks.delete(heroIndex); if (finalX !== undefined && finalZ !== undefined) this.lastHeroCoords[heroIndex] = { x: finalX, z: finalZ }; }
  }
  public syncPartyPositions(timeSec: number): void {
    if (!this.activeZone) return;
    if (this.waterUniforms) this.waterUniforms.uTime.value = timeSec;
    syncWaterAtmosphere(gameStore.state.timeOfDayHours ?? 10.5, this.activeZone.id !== 'overworld');
    setBatchedWaterTime(timeSec);
    for (const ww of this.waterwheels) ww.mesh.rotation.x = timeSec * ww.speed;
    this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ, timeSec, this.lastCamDist);
    const nowMs = timeSec * 1000;
    if (nowMs - this.lastAmbientAnimMs >= 32) {
      this.lastAmbientAnimMs = nowMs;
      if (this.smokeInstanced && this.smokePuffs.length > 0) {
        const chimneys = this.activeZone.poiAnchors?.chimneys;
        const smokeVis = !chimneys?.length || chimneys.some(([x, , z]) => Math.hypot(this.lastFocusX - x, this.lastFocusZ - z) < 62);
        this.smokeGroup.visible = smokeVis;
        if (smokeVis) {
          this.animDummy.rotation.set(0, 0, 0);
          for (let i = 0; i < this.smokePuffs.length; i++) {
            const sp = this.smokePuffs[i], cyc = (timeSec * sp.speed + sp.phase) % 1;
            this.animDummy.position.set(sp.baseX + Math.sin(cyc * 3.2 + sp.phase) * 0.35 + cyc * 0.65, sp.baseY + cyc * 2.8, sp.baseZ - cyc * 0.35);
            this.animDummy.scale.setScalar(Math.max(0.01, (0.24 + cyc * 0.72) * Math.sin(cyc * Math.PI)));
            this.animDummy.updateMatrix(); this.smokeInstanced.setMatrixAt(i, this.animDummy.matrix);
          }
          this.smokeInstanced.instanceMatrix.needsUpdate = true;
        }
      }
      if (this.snowInstanced && this.snowMotes.length > 0 && gameStore.state.settings.snowFlurries) {
        const sZones = this.activeZone.poiAnchors?.snowZones;
        const nearSnow = !sZones || sZones.some(([sx, sz, rad]) => Math.hypot(this.lastFocusX - sx, this.lastFocusZ - sz) < rad + 48);
        this.snowGroup.visible = nearSnow;
        if (nearSnow) {
          this.animDummy.scale.setScalar(1); this.animDummy.rotation.set(0, 0, 0);
          for (let i = 0; i < this.snowMotes.length; i++) {
            const sm = this.snowMotes[i], cyc = (timeSec * sm.speed + sm.phase) % 1;
            this.animDummy.position.set(sm.baseX + Math.sin(timeSec * 1.1 + sm.phase * 6.28) * 1.4, sm.baseY + (1 - cyc) * 10.5, sm.baseZ + Math.cos(timeSec * 0.9 + sm.phase * 6.28) * 1.1);
            this.animDummy.updateMatrix(); this.snowInstanced.setMatrixAt(i, this.animDummy.matrix);
          }
          this.snowInstanced.instanceMatrix.needsUpdate = true;
        }
      }
    }
    const party = gameStore.state.party, selIdx = gameStore.state.selectedHeroIndex, inCombat = gameStore.state.mode === 'combat';
    for (let idx = 0; idx < party.length; idx++) {
      const hero = party[idx], holder = this.heroMeshes[idx];
      if (!holder) continue;
      const seat = !inCombat ? this.seatedHeroes.get(idx) : undefined;
      if (seat) {
        holder.position.set(seat.seatX, seat.groundY, seat.seatZ); holder.rotation.y = seat.seatYaw;
        characterAnimator.setSeated(`hero_${idx}`, true, Math.max(0.26, seat.seatSurfaceY - seat.groundY));
      } else if (!this.heroAnimLocks.has(idx)) {
        const last = this.lastHeroCoords[idx];
        if (!last || Math.abs(last.x - hero.gridX) > 1e-5 || Math.abs(last.z - hero.gridZ) > 1e-5) {
          holder.position.set(hero.gridX, isInteriorZone(this.activeZone.id) ? 0 : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ), hero.gridZ);
          this.lastHeroCoords[idx] = { x: hero.gridX, z: hero.gridZ };
          const sh = this.lastHeroShadowCoords[idx], atTile = hero.gridX === Math.round(hero.gridX) && hero.gridZ === Math.round(hero.gridZ);
          if (!sh || Math.hypot(hero.gridX - sh.x, hero.gridZ - sh.z) >= 0.14 || (atTile && (sh.x !== hero.gridX || sh.z !== hero.gridZ))) {
            this.lastHeroShadowCoords[idx] = { x: hero.gridX, z: hero.gridZ };
            eventBus.emit('scene:shadowsDirty');
          }
        }
      }
      const ring = this.heroRings[idx];
      if (ring) {
        ring.position.z = seat ? 0.16 : 0;
        ring.visible = idx === selIdx || inCombat;
        (ring.material as THREE.MeshBasicMaterial).opacity = idx === selIdx ? 0.52 + Math.sin(timeSec * 3.8) * 0.14 : 0.24;
      }
    }
  }
  public hideCollectedPickup(pickupId: string): void {
    const e = this.pickupMeshes.get(pickupId);
    if (!e) return;
    if (e.def.fixture) { if (e.removableMesh) e.removableMesh.visible = false; eventBus.emit('scene:shadowsDirty'); }
    else e.group.visible = false;
  }
  public hideDefeatedEnemy(instanceIndex: number): void { const e = this.spawnedProps.find((p) => p.index === instanceIndex); if (e) e.group.visible = false; }
  public forceStreamNow(focusX: number, focusZ: number, camDist = 24): void { this.lastStreamCheck = -1e9; this.updateStreaming(focusX, focusZ, performance.now(), 256, undefined, camDist, true); }
  private resolveBatchPool(sub: ExtractedSubmesh, castShadow: boolean): BatchedPool | undefined {
    if (sub.bucket === 'special' || !sub.batchedGeo) return undefined;
    const poolKey: BatchPoolKey = sub.bucket === 'matte' ? (castShadow && sub.castShadow ? 'matteShadow' : 'matteNoShadow')
      : sub.bucket === 'flock' && !(castShadow && sub.castShadow) && this.batchedPools.has('flockNoShadow') ? 'flockNoShadow' : sub.bucket;
    return this.batchedPools.get(poolKey);
  }
  private mountBucketSubmeshes(bucket: InstancedPropBucket, submeshes: ExtractedSubmesh[]): void {
    const castShadow = shouldAssetCastShadow(bucket.asset), handles: BatchedHandle[] = [], fallbacks: THREE.InstancedMesh[] = [];
    for (const sub of submeshes) {
      const pool = this.resolveBatchPool(sub, castShadow);
      if (pool && sub.batchedGeo) { handles.push({ pool, instIds: this.addBatchedInstances(pool, this.getOrAddBatchedGeometry(pool, sub.subKey, sub.batchedGeo), bucket.placements, sub.localMatrix) }); continue; }
      const im = new THREE.InstancedMesh(sub.geometry, sub.material, bucket.placements.length);
      im.castShadow = castShadow && sub.castShadow; im.receiveShadow = im.frustumCulled = true; im.matrixAutoUpdate = false;
      bucket.placements.forEach((p, i) => {
        this.batchDummy.position.set(p.x, p.y, p.z); this.batchDummy.rotation.set(0, p.yaw, 0); this.batchDummy.scale.setScalar(p.scale); this.batchDummy.updateMatrix();
        im.setMatrixAt(i, this.batchFinalMat.multiplyMatrices(this.batchDummy.matrix, sub.localMatrix));
      });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.updateMatrix();
      this.instancedPropsGroup.add(im); this.instancedPropsGroup.matrixWorldNeedsUpdate = true; fallbacks.push(im);
    }
    bucket.batchedHandles = handles; bucket.fallbackMeshes = fallbacks; bucket.loaded = bucket.visible = true; bucket.loading = false;
    eventBus.emit('scene:shadowsDirty');
  }
  private setPoiBatchedVisible(entry: SpawnedProp, vis: boolean): void {
    if (!entry.batchedHandles || entry.batchedVis === vis) return;
    entry.batchedVis = vis;
    for (const h of entry.batchedHandles) for (const id of h.instIds) h.pool.mesh.setVisibleAt(id, vis);
  }
  private mountStaticPoi(entry: SpawnedProp, submeshes: ExtractedSubmesh[]): void {
    const castShadow = shouldAssetCastShadow(entry.inst.asset), sc = entry.inst.scale || 1, handles: BatchedHandle[] = [];
    const place: StaticPlacement[] = [{ x: entry.group.position.x, y: entry.group.position.y, z: entry.group.position.z, yaw: entry.group.rotation.y, scale: sc }];
    for (const sub of submeshes) {
      const pool = this.resolveBatchPool(sub, castShadow);
      if (pool && sub.batchedGeo) { handles.push({ pool, instIds: this.addBatchedInstances(pool, this.getOrAddBatchedGeometry(pool, sub.subKey, sub.batchedGeo), place, sub.localMatrix) }); continue; }
      const m = new THREE.Mesh(sub.geometry, sub.material); m.applyMatrix4(sub.localMatrix); m.scale.multiplyScalar(sc);
      m.castShadow = castShadow && sub.castShadow; m.receiveShadow = sub.receiveShadow; entry.group.add(m);
    }
    entry.batchedHandles = handles; entry.batchedVis = true; entry.loaded = true; entry.loading = false;
    this.setPoiBatchedVisible(entry, entry.group.visible); eventBus.emit('scene:shadowsDirty');
  }
  private mountSpawnedEntity(entry: SpawnedProp, bundle: CharAssetBundle): void {
    const actor = createCharacterActor(bundle, entry.inst.asset, undefined, undefined, entry.inst.label), s = entry.inst.scale || 1;
    if (Math.abs(s - 1) > 0.01) actor.root.scale.multiplyScalar(s);
    entry.group.add(actor.root); entry.loaded = true; entry.loading = false;
    const inCombat = gameStore.state.mode === 'combat' && Boolean(gameStore.state.combat?.units.some((u) => !u.isHero && u.worldInstanceIndex === entry.index));
    characterAnimator.registerActor(`ent_${entry.index}`, actor, { worldAnchor: entry.group, inCombat });
    eventBus.emit('scene:shadowsDirty');
  }
  public updateStreaming(focusX: number, focusZ: number, nowMs: number, batchLimit = 28, radiusOverride?: number, camDist = 24, isSyncTransition = false): void {
    if (!this.activeZone || nowMs - this.lastStreamCheck < 160) return;
    this.lastStreamCheck = nowMs; this.lastFocusX = focusX; this.lastFocusZ = focusZ; this.lastCamDist = camDist;
    const streamStart = performance.now(), isOverworld = this.activeZone.id === 'overworld';
    const perfMode = gameStore.state.settings.graphicsQuality === 'performance';
    const isPartySelect = gameStore.state.mode === 'party_select', zoomOut = Math.max(0, camDist - 24), zoomBoost = zoomOut * 3.4;
    const isInt = isInteriorZone(this.activeZone.id);
    const loadRadius = radiusOverride ?? (isOverworld ? (isPartySelect ? 52 : (perfMode ? 72 : 88) + zoomOut * 3.8) : isInt ? 48 : 84 + zoomOut * 2.5);
    const hideRadius = isOverworld ? loadRadius + 22 : isInt ? 56 : 102 + zoomOut * 2.5;
    let queued = 0, moreWork = false;
    this.updateActiveLightPool(focusX, focusZ, nowMs * 0.001, camDist, true); this.updateMicroFloraVisibility(focusX, focusZ, camDist);
    const setBVis = (b: InstancedPropBucket, vis: boolean) => {
      b.visible = vis;
      for (const h of b.batchedHandles) for (const id of h.instIds) h.pool.mesh.setVisibleAt(id, vis);
      for (const im of b.fallbackMeshes) im.visible = vis;
    };
    const sceneryMaxR = (perfMode ? 82 : 98) + zoomOut * 5.6;
    if (isOverworld) {
      const tCamH = Math.max(0, (camDist - 16) * 0.95), t0 = (perfMode ? 52 : 76) + zoomOut * 1.5, t1 = (perfMode ? 120 : 156) + zoomOut * 3.5;
      const t2 = 230 + zoomOut * 5.0, t3 = Math.max(460, sceneryMaxR + 220, 380 + zoomOut * 8.5);
      const chunkSwap: Array<{ tc: TerrainChunkLOD; want: -1 | 0 | 1 | 2 | 3; d: number }> = [];
      for (const tc of this.terrainChunks) {
        const d = Math.hypot(tc.cx - focusX, tc.cz - focusZ, tCamH);
        const want: -1 | 0 | 1 | 2 | 3 = d <= t0 ? 0 : d <= t1 ? 1 : d <= t2 ? 2 : d <= t3 ? 3 : -1;
        if (want !== tc.tier) chunkSwap.push({ tc, want, d });
      }
      if (chunkSwap.length > 1) chunkSwap.sort((a, b) => a.d - b.d);
      let builtChunks = 0;
      const chunkLim = isSyncTransition ? 64 : 14;
      for (const { tc, want } of chunkSwap) {
        if (want >= 0 && builtChunks >= chunkLim && performance.now() - streamStart > (isSyncTransition ? 18 : 8)) { moreWork = true; break; }
        tc.setTier(want);
        if (want >= 0) builtChunks++;
      }
      if (builtChunks > 0 && this.terrainGroup) this.terrainGroup.matrixWorldNeedsUpdate = true;
    }
    const activeZoneRef = this.activeZone, pendingBuckets: Array<{ bucket: InstancedPropBucket; dist: number }> = [];
    const needBucketScan = isSyncTransition || this.hadPendingBuckets || Math.hypot(focusX - this.lastBucketScanX, focusZ - this.lastBucketScanZ) >= 2.5 || Math.abs(camDist - this.lastBucketScanDist) >= 1.5;
    if (needBucketScan) {
      this.lastBucketScanX = focusX; this.lastBucketScanZ = focusZ; this.lastBucketScanDist = camDist;
      for (const bucket of this.instancedBuckets) {
        const centerDist = Math.hypot(bucket.cx - focusX, bucket.cz - focusZ);
        const distToEdge = Math.max(0, centerDist - bucket.radius), a = bucket.asset;
        const isScenery = isSceneryAsset(a);
        const bLoad = isOverworld && !isPartySelect && !radiusOverride
          ? (isScenery ? sceneryMaxR : a === 'terrain_stone_bridge' || a.startsWith('kit_cliff_') || a.startsWith('kit_canyon_') ? Math.max(135, loadRadius * 1.22) : loadRadius)
          : loadRadius;
        const bHide = Math.max(hideRadius, bLoad + 22);
        if (distToEdge <= bLoad) {
          if (bucket.loaded) { if (!bucket.visible) setBVis(bucket, true); }
          else if (!bucket.loading) pendingBuckets.push({ bucket, dist: distToEdge });
        } else if (distToEdge > bHide && bucket.loaded && bucket.visible) setBVis(bucket, false);
      }
      pendingBuckets.sort((a, b) => a.dist - b.dist);
      let hadUnfinished = false;
      for (const { bucket } of pendingBuckets) {
        const syncSub = this.resolvedSubmeshes.get(bucket.asset);
        if (syncSub) {
          if (isSyncTransition && isOverworld && performance.now() - streamStart > 14) { moreWork = true; hadUnfinished = true; break; }
          this.mountBucketSubmeshes(bucket, syncSub); continue;
        }
        if (queued >= batchLimit) { moreWork = true; hadUnfinished = true; break; }
        bucket.loading = true; queued++; hadUnfinished = true;
        this.loadAssetSubmeshes(bucket.asset).then((submeshes) => {
          if (this.activeZone !== activeZoneRef) { bucket.loading = false; return; }
          this.mountBucketSubmeshes(bucket, submeshes);
        }).catch(() => { bucket.loading = false; });
      }
      this.hadPendingBuckets = hadUnfinished;
    }
    const entLoad = isOverworld && !radiusOverride ? (isPartySelect ? 38 : (perfMode ? 58 : 74) + zoomBoost * 1.15) : loadRadius;
    const entHide = isOverworld && !radiusOverride ? entLoad + 14 : hideRadius;
    const wildLoad = entLoad;
    const critLoad = entLoad;
    const poiLoad = isOverworld && !radiusOverride ? (perfMode ? 96 : 128) + zoomBoost * 1.15 : loadRadius;
    const pendingEntities: Array<{ entry: SpawnedProp; prio: number }> = [];
    for (const entry of this.spawnedProps) {
      if (!this.isSpawnedEntityActive(entry)) { entry.group.visible = false; this.setPoiBatchedVisible(entry, false); continue; }
      const d = Math.hypot(entry.group.position.x - focusX, entry.group.position.z - focusZ);
      const isPoi = entry.kind === 'portal' || entry.kind === 'hearth' || entry.kind === 'chest', isCrit = CRITTER_ASSETS.has(entry.inst.asset);
      const eLoad = isPoi ? poiLoad : isCrit ? critLoad : entry.kind === 'wildlife' ? wildLoad : entLoad;
      const eHide = isPoi ? poiLoad + 16 : isCrit ? critLoad + 12 : entry.kind === 'wildlife' ? wildLoad + 12 : entHide;
      if (d <= eLoad) {
        entry.group.visible = true; this.setPoiBatchedVisible(entry, true);
        if (!entry.loaded && !entry.loading) pendingEntities.push({ entry, prio: isPoi ? -100 + d : entry.kind === 'wildlife' ? d + 15 : d });
      } else if (d > eHide) { entry.group.visible = false; this.setPoiBatchedVisible(entry, false); }
    }
    pendingEntities.sort((a, b) => a.prio - b.prio);
    const syncBundle = getCharAssetsSync(), charDeadline = performance.now() + (isSyncTransition ? 9 : 12);
    let coldSpawned = 0;
    for (const { entry } of pendingEntities) {
      if (queued >= batchLimit) { moreWork = true; break; }
      if (entry.kind === 'npc' || entry.kind === 'enemy' || entry.kind === 'wildlife') {
        if (syncBundle) {
          const cachedGeo = isEntityGeometryCached(entry.inst.asset, entry.inst.label);
          if (isSyncTransition) {
            const nearFocus = Math.hypot(entry.group.position.x - focusX, entry.group.position.z - focusZ) <= 18;
            if (!cachedGeo && (!nearFocus || coldSpawned >= 2)) { this.enqueueCharPrewarm(entry.inst.asset, entry.inst.label); moreWork = true; continue; }
            if (performance.now() >= charDeadline && (cachedGeo || coldSpawned >= 1)) { moreWork = true; break; }
            if (!cachedGeo) coldSpawned++;
          } else {
            if (!cachedGeo && coldSpawned >= 1) { moreWork = true; continue; }
            if (performance.now() >= charDeadline && (cachedGeo || coldSpawned >= 1)) { moreWork = true; break; }
            if (!cachedGeo) coldSpawned++;
          }
          entry.loading = true; queued++; this.mountSpawnedEntity(entry, syncBundle);
        } else {
          entry.loading = true; queued++;
          preloadCharacterAssets().then((b) => { if (this.activeZone !== activeZoneRef) { entry.loading = false; return; } this.mountSpawnedEntity(entry, b); }).catch(() => { entry.loading = false; });
        }
      } else {
        entry.loading = true; queued++;
        const syncSub = this.resolvedSubmeshes.get(entry.inst.asset);
        if (syncSub) this.mountStaticPoi(entry, syncSub);
        else {
          this.loadAssetSubmeshes(entry.inst.asset).then((submeshes) => {
            if (this.activeZone !== activeZoneRef) { entry.loading = false; return; }
            this.mountStaticPoi(entry, submeshes);
          }).catch(() => { entry.loading = false; });
        }
      }
    }
    if (moreWork) this.lastStreamCheck = nowMs - 148;
    for (const entry of this.pickupMeshes.values()) {
      const key = `${this.activeZone.id}:${entry.def.id}`;
      const done = gameStore.state.collectedPickupKeys.includes(key) || Boolean(entry.def.bookId && gameStore.state.unlockedBooks.includes(entry.def.bookId));
      if (entry.def.fixture) {
        if (entry.removableMesh) entry.removableMesh.visible = !done;
        entry.group.visible = Math.hypot(entry.def.x - focusX, entry.def.z - focusZ) <= hideRadius;
      } else {
        if (entry.def.kind !== 'bounty' && entry.def.kind !== 'brazier' && done) { entry.group.visible = false; continue; }
        entry.group.visible = Math.hypot(entry.def.x - focusX, entry.def.z - focusZ) <= hideRadius;
      }
    }
    if (this.entityRingsInstanced && this.entityRingEntries.length > 0) {
      let sig = '';
      for (const re of this.entityRingEntries) if (re.isPickup && re.pickupId ? this.pickupMeshes.get(re.pickupId)?.group.visible : re.entity?.group.visible) sig += `${re.idx},`;
      if (sig !== this.lastRingVisSig) {
        this.lastRingVisSig = sig; const dummy = this.batchDummy, col = this.lightTmpCol; dummy.rotation.set(0, 0, 0); let visCount = 0;
        for (const re of this.entityRingEntries) {
          const vis = re.isPickup && re.pickupId ? Boolean(this.pickupMeshes.get(re.pickupId)?.group.visible) : Boolean(re.entity?.group.visible);
          if (!vis) continue;
          dummy.position.set(re.entity ? re.entity.group.position.x : re.x, re.entity ? re.entity.group.position.y + 0.025 : re.y, re.entity ? re.entity.group.position.z : re.z);
          dummy.scale.setScalar(re.scale); dummy.updateMatrix(); this.entityRingsInstanced.setMatrixAt(visCount, dummy.matrix); col.setHex(re.color); this.entityRingsInstanced.setColorAt(visCount++, col);
        }
        this.entityRingsInstanced.count = visCount; this.entityRingsInstanced.visible = visCount > 0;
        this.entityRingsInstanced.instanceMatrix.needsUpdate = true; if (this.entityRingsInstanced.instanceColor) this.entityRingsInstanced.instanceColor.needsUpdate = true;
      }
    }
    if (isOverworld && gameStore.state.mode === 'exploration' && queued === 0) {
      const nearBldgs: Array<{ tz: ZoneId; d: number }> = [];
      for (const bp of this.buildingHitProxies) {
        const tz = bp.userData?.portalTargetZone as ZoneId | undefined, d = Math.hypot(bp.position.x - focusX, bp.position.z - focusZ);
        if (tz && !this.prefetchedZones.has(tz) && d <= 34) nearBldgs.push({ tz, d });
      }
      nearBldgs.sort((a, b) => a.d - b.d);
      for (let i = 0; i < Math.min(2, nearBldgs.length); i++) this.prefetchZoneAssets(nearBldgs[i].tz);
      for (const sp of this.spawnedProps) {
        if (sp.kind === 'portal' && sp.group.visible && Math.hypot(sp.group.position.x - focusX, sp.group.position.z - focusZ) <= 35) {
          const tz = this.extractPortalZone(sp.inst);
          if (tz && tz !== 'overworld' && !this.prefetchedZones.has(tz)) { this.prefetchZoneAssets(tz); break; }
        }
      }
    }
  }
  private isSpawnedEntityActive(entry: SpawnedProp): boolean {
    if (!this.activeZone) return false;
    if ((entry.inst.asset === 'kit_cliff_crypt_grate' && entry.inst.region === 'montaillou' && !gameStore.isCryptUnlocked())
      || (entry.inst.label === 'Collapsed Château Masonry' && gameStore.isCryptUnlocked())
      || ((entry.kind === 'enemy' || entry.kind === 'wildlife') && gameStore.state.defeatedEnemyKeys.includes(`${this.activeZone.id}:${entry.index}`))
      || livingWorld.isEntityInsideBuilding(entry.index)) return false;
    return true;
  }
  private isPickupActive(entry: { def: WorldPickupDef }): boolean {
    if (!this.activeZone) return false;
    if (entry.def.fixture || entry.def.kind === 'bounty' || entry.def.kind === 'brazier') return true;
    const key = `${this.activeZone.id}:${entry.def.id}`;
    return !gameStore.state.collectedPickupKeys.includes(key) && !(entry.def.bookId && gameStore.state.unlockedBooks.includes(entry.def.bookId));
  }
  public cullSceneToCamera(camera: THREE.Camera, sunDir?: THREE.Vector3, timeSec = 0): void {
    if (!this.activeZone) return;
    this.cullProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.cullFrustum.setFromProjectionMatrix(this.cullProj);
    for (let i = 0; i < 6; i++) { const pl = this.cullFrustum.planes[i], o = i * 4; _mainCamPlanes[o] = pl.normal.x; _mainCamPlanes[o + 1] = pl.normal.y; _mainCamPlanes[o + 2] = pl.normal.z; _mainCamPlanes[o + 3] = pl.constant; }
    _hasMainCamPlanes = true;
    const inCombat = gameStore.state.mode === 'combat', hasSun = Boolean(sunDir && sunDir.lengthSq() > 0.1);
    if (hasSun) _mainSunDir.copy(sunDir!).normalize();
    const sx = hasSun ? -sunDir!.x * 8 : 0, sy = hasSun ? -sunDir!.y * 8 : 0, sz = hasSun ? -sunDir!.z * 8 : 0, fx = this.lastFocusX, fz = this.lastFocusZ;
    for (const sp of this.spawnedProps) {
      if (!sp.loaded || sp.group.children.length === 0) continue;
      if (!sp.group.visible) { sp.group.userData._inRender = false; continue; }
      const p = sp.group.position, r = sp.kind === 'portal' || sp.kind === 'hearth' ? 6.0 : 4.2;
      let inRender = inCombat || sp.group === this.hoverOutlineFollowObj || this.cullFrustum.intersectsSphere(this.cullSph.set(this.cullSph.center.set(p.x, p.y + 1.1, p.z), r));
      if (!inRender && hasSun && Math.hypot(p.x - fx, p.z - fz) <= 135) inRender = this.cullFrustum.intersectsSphere(this.cullSph.set(this.cullSph.center.set(p.x + sx, p.y + 1.1 + sy, p.z + sz), 5.2));
      const wasIn = sp.group.userData._inRender !== false; sp.group.userData._inRender = inRender;
      const visChild = sp.group.children[0]; if (visChild) visChild.visible = inRender;
      if (inRender && !wasIn && (sp.kind === 'npc' || sp.kind === 'enemy' || sp.kind === 'wildlife')) characterAnimator.syncActorNow(`ent_${sp.index}`, timeSec);
    }
    for (const pm of this.pickupMeshes.values()) {
      if (!pm.group.visible) continue;
      const p = pm.group.position;
      pm.visualRoot.visible = inCombat || pm.visualRoot === this.hoverOutlineFollowObj || this.cullFrustum.intersectsSphere(this.cullSph.set(this.cullSph.center.set(p.x, p.y + 0.8, p.z), 2.4));
    }
  }
  public pickAtNDC(ndcX: number, ndcY: number, camera: THREE.Camera): PickedWorldEntity | null {
    this.pickNdc.set(ndcX, ndcY); this.raycaster.setFromCamera(this.pickNdc, camera);
    const ray = this.raycaster.ray;
    const filterStatic = (list: THREE.Mesh[]) => {
      this.pickProxyBuf.length = 0;
      for (const m of list) { const hs = m.userData._hs as number[] | undefined; if (!hs || rayHitsSphere(ray, hs[0], hs[1], hs[2], hs[3], hs[4])) this.pickProxyBuf.push(m); }
      return this.pickProxyBuf.length > 0 ? this.raycaster.intersectObjects(this.pickProxyBuf, false)[0] : undefined;
    };
    this.pickProxyBuf.length = 0;
    for (const p of this.pickupMeshes.values()) if (this.isPickupActive(p)) {
      const g = p.group.position; if (!rayHitsSphere(ray, g.x, g.y + 0.9, g.z, 1.85, 3.4225)) continue;
      p.hitProxy.position.copy(g); p.hitProxy.rotation.copy(p.group.rotation); p.hitProxy.updateMatrixWorld(true); this.pickProxyBuf.push(p.hitProxy);
    }
    if (this.pickProxyBuf.length > 0) { const hits = this.raycaster.intersectObjects(this.pickProxyBuf, false), def = hits[0]?.object.userData?.pickupDef as WorldPickupDef | undefined; if (def) return { kind: 'pickup', point: hits[0].point, pickup: def }; }
    this.pickProxyBuf.length = 0;
    for (const p of this.spawnedProps) if (p.kind !== 'prop' && this.isSpawnedEntityActive(p)) {
      const g = p.group.position, r = p.kind === 'portal' || p.kind === 'hearth' ? 3.2 : 1.9;
      if (!rayHitsSphere(ray, g.x, g.y + 1.0, g.z, r, r * r)) continue;
      p.hitProxy.position.copy(g); p.hitProxy.rotation.copy(p.group.rotation); p.hitProxy.updateMatrixWorld(true); this.pickProxyBuf.push(p.hitProxy);
    }
    const combat = gameStore.state.mode === 'combat' ? gameStore.state.combat : null;
    for (let i = 0; i < this.heroHitProxies.length; i++) if (this.heroMeshes[i]?.visible && (!combat?.active || (combat.units.find((u) => u.isHero && u.heroIndex === i)?.hp ?? 0) > 0)) {
      const g = this.heroMeshes[i].position; if (!rayHitsSphere(ray, g.x, g.y + 0.9, g.z, 1.6, 2.56)) continue;
      this.heroHitProxies[i].position.copy(g); this.heroHitProxies[i].rotation.copy(this.heroMeshes[i].rotation); this.heroHitProxies[i].updateMatrixWorld(true); this.pickProxyBuf.push(this.heroHitProxies[i]);
    }
    if (this.pickProxyBuf.length > 0) {
      const hit = this.raycaster.intersectObjects(this.pickProxyBuf, false)[0];
      if (hit?.object.userData?.entityKind) {
        const ud = hit.object.userData; if (ud.entityKind === 'hero') return { kind: 'hero', point: hit.point, heroIndex: ud.heroIndex };
        const inst = ud.instance as WorldInstance;
        return { kind: ud.entityKind, point: hit.point, instanceIndex: ud.instanceIndex, instance: inst, hearthNumber: this.extractHearthNumber(inst), portalTargetZone: this.extractPortalZone(inst) };
      }
    }
    if (gameStore.state.mode === 'exploration' || gameStore.state.mode === 'dialogue') {
      for (const [list, kind, field, key] of [
        [this.benchHitProxies, 'bench', 'bench', 'benchTarget'], [this.wellHitProxies, 'well', 'well', 'wellTarget'],
        [this.stallHitProxies, 'stall', 'stall', 'stallTarget'], [this.signpostHitProxies, 'signpost', 'signpost', 'signpostTarget'],
        [this.poiHitProxies, 'poi', 'poi', 'poiTarget'],
      ] as const) {
        if (!list.length) continue;
        const hit = filterStatic(list);
        if (hit?.object.userData?.[key]) { const ud = hit.object.userData; return { kind, point: hit.point, instanceIndex: ud.instanceIndex, instance: ud.instance, [field]: ud[key] } as PickedWorldEntity; }
      }
    }
    if (this.buildingHitProxies.length > 0) {
      const hit = filterStatic(this.buildingHitProxies);
      if (hit?.object.userData?.portalTargetZone) { const ud = hit.object.userData; return { kind: 'portal', point: hit.point, instanceIndex: ud.instanceIndex, instance: ud.instance, portalTargetZone: ud.portalTargetZone }; }
    }
    if (this.activeZone && isInteriorZone(this.activeZone.id)) {
      const hit = this.interiorFloorPickMesh ? this.raycaster.intersectObject(this.interiorFloorPickMesh, false)[0] : undefined;
      return hit ? { kind: 'ground', point: hit.point } : null;
    }
    const walkHit = this.walkSurfaceProxies.length > 0 ? filterStatic(this.walkSurfaceProxies) : undefined;
    const z = this.activeZone;
    if (z) {
      const { origin: o, direction: d } = ray, W = z.width, D = z.depth, isOw = z.id === 'overworld';
      const slab = (ov: number, dv: number, lo: number, hi: number): [number, number] => Math.abs(dv) < 1e-6 ? (ov >= lo && ov <= hi ? [-1e9, 1e9] : [1, 0]) : [Math.min((lo - ov) / dv, (hi - ov) / dv), Math.max((lo - ov) / dv, (hi - ov) / dv)];
      const [tx0, tx1] = slab(o.x, d.x, -0.5, W - 0.5), [ty0, ty1] = slab(o.y, d.y, -3.5, 260), [tz0, tz1] = slab(o.z, d.z, -0.5, D - 0.5);
      let t = Math.max(0.4, tx0, ty0, tz0), tMax = Math.min(walkHit ? walkHit.distance : 950, tx1, ty1, tz1), prevT = t;
      while (t <= tMax) {
        const px = o.x + d.x * t, py = o.y + d.y * t, pz = o.z + d.z * t;
        if (px < 0 || px > W - 1 || pz < 0 || pz > D - 1) { prevT = t; t += 1.0; continue; }
        const hy = getTerrainHeightExact(z, px, pz);
        if ((isOw || hy >= -1.8) && py <= hy) {
          let lo = prevT, hi = t;
          for (let k = 0; k < 8; k++) { const mid = (lo + hi) * 0.5, mx = o.x + d.x * mid, mz = o.z + d.z * mid; if (o.y + d.y * mid <= getTerrainHeightExact(z, mx, mz)) hi = mid; else lo = mid; }
          const rx = o.x + d.x * hi, rz = o.z + d.z * hi;
          return { kind: 'ground', point: new THREE.Vector3(rx, getTerrainHeightExact(z, rx, rz), rz) };
        }
        prevT = t;
        const diff = py - hy;
        t += diff > 6.0 ? Math.min(8.0, diff * 0.42) : 0.40;
      }
    }
    return walkHit ? { kind: 'ground', point: walkHit.point } : null;
  }
  public findRegionForPoint(x: number, z: number): WorldRegionData {
    const zoneRegions = this.worldData.regions.filter((r) => r.zone === this.activeZone.id);
    if (zoneRegions.length === 1) return zoneRegions[0];
    let best = zoneRegions[0] ?? this.worldData.regions[0], bestD = Infinity;
    for (const r of zoneRegions) { const d = Math.hypot(r.cam.x - x, r.cam.z - z); if (d < bestD) { bestD = d; best = r; } }
    return best;
  }
  public findNearbyEnemies(centerX: number, centerZ: number, radius: number, wildlifeAsset?: string): number[] {
    const res: number[] = [], kind = wildlifeAsset ? 'wildlife' : 'enemy';
    for (const e of this.spawnedProps) {
      if (e.kind === kind && (!wildlifeAsset || e.inst.asset === wildlifeAsset) && this.isSpawnedEntityActive(e) && Math.hypot(e.group.position.x - centerX, e.group.position.z - centerZ) <= radius) res.push(e.index);
    }
    return res;
  }
  private classifyInstance(inst: WorldInstance): SpawnedProp['kind'] {
    if (inst.asset === 'npc_sheep_flock' || inst.asset.startsWith('animal_')) return 'wildlife';
    if (inst.asset.startsWith('npc_')) return 'npc'; if (inst.asset.startsWith('enemy_')) return 'enemy';
    if (inst.asset === 'terrain_hearth_stone') return 'hearth'; if (inst.asset === 'terrain_loot_chest') return 'chest';
    const lbl = (inst.label || '').toLowerCase();
    if (inst.asset === 'terrain_mine_entrance' || (inst.asset === 'kit_cliff_crypt_grate' && inst.region === 'montaillou') || inst.asset === 'dng_crypt_south_gate_wall' || inst.label === 'Collapsed Château Masonry' || (inst.asset === 'terrain_chateau_ruin' && lbl.includes('crypt')) || lbl.includes('(dungeon)') || lbl.includes('(dungeon exit)') || lbl.includes('dungeon portal') || lbl.includes('exit')) return 'portal';
    return 'prop';
  }
  private extractHearthNumber(inst: WorldInstance): number | undefined { const m = (inst.label || '').match(/#(\d+)/); return m ? Number(m[1]) : undefined; }
  private extractPortalZone(inst: WorldInstance): ZoneId | undefined {
    if (this.activeZone.id !== 'overworld') return 'overworld';
    return OVERWORLD_REGION_DUNGEON[inst.region || ''] ?? (inst.asset === 'terrain_mine_entrance' ? 'dungeon_mines' : undefined);
  }
  private loadModelTemplate(assetName: string): Promise<CachedModelTemplate> {
    let p = this.modelCache.get(assetName);
    if (!p) {
      p = new Promise<CachedModelTemplate>((resolve, reject) => this.loader.load(assetUrl(`./models/${assetName}.glb`), (gltf) => {
        gltf.scene.updateMatrixWorld(true); this.fixGlbGeometryDefects(gltf.scene, assetName); enhanceModelMaterials(gltf.scene, assetName);
        const tpl = { scene: gltf.scene, animations: gltf.animations ?? [] }; this.resolvedModels.set(assetName, tpl); resolve(tpl);
      }, undefined, reject));
      this.modelCache.set(assetName, p);
    }
    return p;
  }
  public loadModelClone(assetName: string): Promise<THREE.Group> { return this.loadModelTemplate(assetName).then((t) => t.scene.clone(true)); }
  public spawnCharacterActor(assetName: string): Promise<CharacterActorHandle> { return preloadCharacterAssets().then((b) => createCharacterActor(b, assetName)); }
  private fixGlbGeometryDefects(root: THREE.Object3D, assetName: string): void {
    if (assetName === 'terrain_merchant_wagon' || assetName === 'terrain_hay_cart') {
      root.clear(); const mesh = new THREE.Mesh(buildProceduralVehicleGeo(assetName === 'terrain_merchant_wagon'), getBatchedWorldMaterials().matte);
      mesh.castShadow = mesh.receiveShadow = true; root.add(mesh); return;
    }
    if (assetName === 'terrain_market_stall' || assetName === 'kit_market_stall_blue' || assetName === 'kit_market_stall_green') {
      root.traverse((o) => {
        const m = o as THREE.Mesh; const pa = m.isMesh && m.geometry ? m.geometry.getAttribute('position') : null; if (!pa) return;
        for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); if (y > 1.40) { const t = Math.min(1, (y - 1.40) / 0.14); pa.setY(i, y + pa.getZ(i) * 0.64 * t * t * (3 - 2 * t)); } }
        pa.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere();
      });
      return;
    }
    if (assetName.startsWith('rock_') || assetName === 'terrain_boulder_outcrop' || assetName === 'kit_spike_barricade') {
      const isBarricade = assetName === 'kit_spike_barricade', dirtyMeshes = new Set<THREE.Mesh>();
      interface RockIsl { mesh: THREE.Mesh; pa: THREE.BufferAttribute; isOverlay: boolean; verts: number[]; tris: number[]; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; }
      const all: RockIsl[] = [];
      root.traverse((o) => {
        const m = o as THREE.Mesh, pa = m.isMesh && m.geometry ? m.geometry.getAttribute('position') as THREE.BufferAttribute : null; if (!pa || !pa.count) return;
        const n = pa.count, parent = new Int32Array(n).map((_, i) => i), weldMap = new Map<string, number>(), ix = m.geometry.getIndex(), tLen = ix ? ix.count : n;
        const find = (a: number): number => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
        const unite = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
        for (let i = 0; i < n; i++) { const k = `${Math.round(pa.getX(i) * 40)},${Math.round(pa.getY(i) * 40)},${Math.round(pa.getZ(i) * 40)}`, prev = weldMap.get(k); if (prev !== undefined) unite(prev, i); else weldMap.set(k, i); }
        const isOverlay = /flock|metal|emissive/i.test(!Array.isArray(m.material) && m.material?.name || '');
        for (let t = 0; t + 2 < tLen; t += 3) { const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, c = ix ? ix.getX(t + 2) : t + 2; unite(a, b); unite(b, c); }
        const byRoot = new Map<number, RockIsl>();
        for (let i = 0; i < n; i++) {
          const r = find(i); let isl = byRoot.get(r); if (!isl) { isl = { mesh: m, pa, isOverlay, verts: [], tris: [], minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, minZ: 1e9, maxZ: -1e9 }; byRoot.set(r, isl); all.push(isl); }
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); isl.verts.push(i);
          if (x < isl.minX) isl.minX = x; if (x > isl.maxX) isl.maxX = x; if (y < isl.minY) isl.minY = y; if (y > isl.maxY) isl.maxY = y; if (z < isl.minZ) isl.minZ = z; if (z > isl.maxZ) isl.maxZ = z;
        }
        for (let t = 0; t + 2 < tLen; t += 3) { const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, c = ix ? ix.getX(t + 2) : t + 2; byRoot.get(find(a))?.tris.push(a, b, c); }
      });
      if (isBarricade) { for (const isl of all) if (isl.minY > 0.95 && isl.verts.length < 180) { const sh = isl.minY - 0.86; for (const vi of isl.verts) isl.pa.setY(vi, isl.pa.getY(vi) - sh); dirtyMeshes.add(isl.mesh); } }
      else if (all.length > 0) {
        const tri = new THREE.Triangle(), pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), pt = new THREE.Vector3(), cl = new THREE.Vector3();
        const touch3D = (A: RockIsl, B: RockIsl, tol: number): boolean => {
          if (A.minX > B.maxX + tol || B.minX > A.maxX + tol || A.minY > B.maxY + tol || B.minY > A.maxY + tol || A.minZ > B.maxZ + tol || B.minZ > A.maxZ + tol) return false;
          for (const [src, dst] of [[A, B], [B, A]] as const) for (const vi of src.verts) {
            pt.set(src.pa.getX(vi), src.pa.getY(vi), src.pa.getZ(vi));
            if (pt.x < dst.minX - tol || pt.x > dst.maxX + tol || pt.y < dst.minY - tol || pt.y > dst.maxY + tol || pt.z < dst.minZ - tol || pt.z > dst.maxZ + tol) continue;
            for (let t = 0; t + 2 < dst.tris.length; t += 3) {
              const ia = dst.tris[t], ib = dst.tris[t + 1], ic = dst.tris[t + 2];
              tri.set(pA.set(dst.pa.getX(ia), dst.pa.getY(ia), dst.pa.getZ(ia)), pB.set(dst.pa.getX(ib), dst.pa.getY(ib), dst.pa.getZ(ib)), pC.set(dst.pa.getX(ic), dst.pa.getY(ic), dst.pa.getZ(ic)));
              if (tri.closestPointToPoint(pt, cl).distanceToSquared(pt) <= tol * tol) return true;
            }
          }
          return false;
        };
        const cp = new Int32Array(all.length).map((_, i) => i), cf = (a: number): number => { while (cp[a] !== a) a = cp[a] = cp[cp[a]]; return a; }, clusters = new Map<number, RockIsl[]>();
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (cf(i) !== cf(j) && touch3D(all[i], all[j], 0.11)) cp[cf(j)] = cf(i);
        for (let i = 0; i < all.length; i++) { const r = cf(i); let arr = clusters.get(r); if (!arr) { arr = []; clusters.set(r, arr); } arr.push(all[i]); }
        const shiftIsl = (isl: RockIsl, dx: number, dy: number, dz: number) => { for (const vi of isl.verts) isl.pa.setXYZ(vi, isl.pa.getX(vi) + dx, isl.pa.getY(vi) + dy, isl.pa.getZ(vi) + dz); isl.minX += dx; isl.maxX += dx; isl.minY += dy; isl.maxY += dy; isl.minZ += dz; isl.maxZ += dz; dirtyMeshes.add(isl.mesh); };
        const rockClusters: RockIsl[][] = [], overlayOnly: RockIsl[][] = [], rocks = all.filter((x) => !x.isOverlay);
        for (const clu of clusters.values()) { if (clu.some((x) => !x.isOverlay)) rockClusters.push(clu); else overlayOnly.push(clu); }
        for (const clu of rockClusters) { let minRY = 1e9; for (const isl of clu) if (!isl.isOverlay && isl.minY < minRY) minRY = isl.minY; if (minRY > 0.03) for (const isl of clu) shiftIsl(isl, 0, -(minRY + 0.06), 0); }
        for (const clu of overlayOnly) if (rocks.length) {
          let bestD2 = 1e9, bdx = 0, bdy = 0, bdz = 0;
          for (const isl of clu) for (const vi of isl.verts) {
            pt.set(isl.pa.getX(vi), isl.pa.getY(vi), isl.pa.getZ(vi));
            for (const r of rocks) for (let t = 0; t + 2 < r.tris.length; t += 3) {
              const ia = r.tris[t], ib = r.tris[t + 1], ic = r.tris[t + 2];
              tri.set(pA.set(r.pa.getX(ia), r.pa.getY(ia), r.pa.getZ(ia)), pB.set(r.pa.getX(ib), r.pa.getY(ib), r.pa.getZ(ib)), pC.set(r.pa.getX(ic), r.pa.getY(ic), r.pa.getZ(ic)));
              const d2 = tri.closestPointToPoint(pt, cl).distanceToSquared(pt); if (d2 < bestD2) { bestD2 = d2; bdx = cl.x - pt.x; bdy = cl.y - pt.y; bdz = cl.z - pt.z; }
            }
          }
          if (bestD2 < 9) for (const isl of clu) shiftIsl(isl, bdx, bdy, bdz);
        }
        for (const isl of rocks) {
          if (isl.minY > 0.05 && isl.minY <= 0.65) {
            if (isl.maxY - isl.minY < 0.55) shiftIsl(isl, 0, -(isl.minY + 0.06), 0);
            else { const rimY = isl.minY + 0.14; for (const vi of isl.verts) if (isl.pa.getY(vi) <= rimY) { isl.pa.setY(vi, -0.60); dirtyMeshes.add(isl.mesh); } isl.minY = -0.60; }
          }
          if (isl.minY <= 0.05) { const rimY = isl.minY + 0.06; for (const vi of isl.verts) if (isl.pa.getY(vi) <= rimY) { isl.pa.setY(vi, -0.60); dirtyMeshes.add(isl.mesh); } }
        }
      }
      for (const m of dirtyMeshes) { m.geometry.getAttribute('position').needsUpdate = true; m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere(); }
      return;
    }
    if (assetName === 'tree_windswept_crag_pine' || assetName === 'tree_snow_dusted_spruce') {
      const bands = [0, 1, 2, 3, 4].map(() => ({ sx: 0, sz: 0, n: 0 })), barkMeshes: THREE.Mesh[] = []; let crownTopY = 0;
      root.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
        const pa = m.geometry.getAttribute('position'), ca = m.geometry.getAttribute('color'); if (!pa) return;
        const isFlock = (!Array.isArray(m.material) && m.material?.name || '').toLowerCase().includes('flock'); let hasBark = false;
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), r = ca ? ca.getX(i) : 0, g = ca ? ca.getY(i) : 1;
          if (isFlock || g > r * 1.08) { if (y > crownTopY) crownTopY = y; const bi = Math.max(0, Math.min(4, Math.floor((y - 0.6) / 0.95))); bands[bi].sx += x; bands[bi].sz += z; bands[bi].n++; } else hasBark = true;
        }
        if (hasBark) barkMeshes.push(m);
      });
      const spine = bands.map((b, i) => (b.n ? [b.sx / b.n, b.sz / b.n] : i > 0 && bands[i - 1].n ? [bands[i - 1].sx / bands[i - 1].n, bands[i - 1].sz / bands[i - 1].n] : [0, 0]));
      for (const m of barkMeshes) {
        const pa = m.geometry.getAttribute('position'), ca = m.geometry.getAttribute('color'), trBands = [0, 1, 2, 3, 4].map(() => ({ sx: 0, sz: 0, n: 0 }));
        for (let i = 0; i < pa.count; i++) { if (ca && ca.getY(i) > ca.getX(i) * 1.08) continue; const bi = Math.max(0, Math.min(4, Math.floor((pa.getY(i) - 0.6) / 0.95))); trBands[bi].sx += pa.getX(i); trBands[bi].sz += pa.getZ(i); trBands[bi].n++; }
        for (let i = 0; i < pa.count; i++) {
          if (ca && ca.getY(i) > ca.getX(i) * 1.08) continue;
          const y = pa.getY(i); if (y < 0.55) continue;
          const bf = Math.max(0, Math.min(3.999, (y - 0.6) / 0.95)), b0 = Math.floor(bf), b1 = Math.min(4, b0 + 1), fr = bf - b0;
          const tx = trBands[b0].n ? trBands[b0].sx / trBands[b0].n : 0, tz = trBands[b0].n ? trBands[b0].sz / trBands[b0].n : 0;
          const lx = spine[b0][0] * (1 - fr) + spine[b1][0] * fr, lz = spine[b0][1] * (1 - fr) + spine[b1][1] * fr, t = Math.min(1, (y - 0.55) / 1.25), blend = t * t * (3 - 2 * t);
          pa.setXYZ(i, pa.getX(i) + (lx - tx) * blend, crownTopY > 1.5 && y > crownTopY - 0.25 ? crownTopY - 0.25 : y, pa.getZ(i) + (lz - tz) * blend);
        }
        pa.needsUpdate = true; m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere();
      }
      return;
    }
    if (!assetName.startsWith('int_') && !assetName.startsWith('dng_')) return;
    root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
      const mName = (!Array.isArray(m.material) && m.material?.name || '').toLowerCase();
      if (mName.includes('emissive') || mName.includes('metal') || mName.includes('water')) return;
      if (m.geometry.index) m.geometry = m.geometry.toNonIndexed();
      const pa = m.geometry.getAttribute('position'), ca = m.geometry.getAttribute('color'); if (!pa || !ca) return;
      type Box6 = [number, number, number, number, number, number];
      interface Patch { nx: number; ny: number; nz: number; d: number; cKey: string; area: number; b: Box6; tris: number[]; boxes: Box6[]; }
      const byNorm = new Map<string, Map<string, Patch>>(), qC = (v: number) => Math.round(Math.sqrt(Math.max(0, v)) * 36);
      for (let i = 0; i + 2 < pa.count; i += 3) {
        const x0 = pa.getX(i), y0 = pa.getY(i), z0 = pa.getZ(i), x1 = pa.getX(i + 1), y1 = pa.getY(i + 1), z1 = pa.getZ(i + 1), x2 = pa.getX(i + 2), y2 = pa.getY(i + 2), z2 = pa.getZ(i + 2);
        const cx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), cz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0), len = Math.hypot(cx, cy, cz); if (len < 1e-6) continue;
        const nx = cx / len, ny = cy / len, nz = cz / len, d = nx * x0 + ny * y0 + nz * z0, nKey = `${Math.round(nx * 8)},${Math.round(ny * 8)},${Math.round(nz * 8)}`;
        const cKey = `${qC(ca.getX(i))},${qC(ca.getY(i))},${qC(ca.getZ(i))}`, pKey = `${Math.round(d * 200)}|${cKey}`;
        let group = byNorm.get(nKey); if (!group) { group = new Map(); byNorm.set(nKey, group); }
        const tb: Box6 = [Math.min(x0, x1, x2), Math.max(x0, x1, x2), Math.min(y0, y1, y2), Math.max(y0, y1, y2), Math.min(z0, z1, z2), Math.max(z0, z1, z2)];
        let p = group.get(pKey); if (!p) { p = { nx, ny, nz, d, cKey, area: 0, b: [...tb] as Box6, tris: [], boxes: [] }; group.set(pKey, p); }
        p.area += 0.5 * len; p.tris.push(i); p.boxes.push(tb);
        for (let a = 0; a < 6; a += 2) { if (tb[a] < p.b[a]) p.b[a] = tb[a]; if (tb[a + 1] > p.b[a + 1]) p.b[a + 1] = tb[a + 1]; }
      }
      let dirty = false;
      for (const group of byNorm.values()) {
        const list = Array.from(group.values()).sort((a, b) => b.area - a.area), ax = Math.abs(list[0].nx), ay = Math.abs(list[0].ny), az = Math.abs(list[0].nz);
        const u = ay >= ax && ay >= az ? 0 : ax >= az ? 2 : 0, v = az > ax && az > ay ? 2 : 4;
        for (let bi = 1; bi < list.length; bi++) {
          const B = list[bi], conflicts: number[] = [];
          for (let ai = 0; ai < bi; ai++) {
            const A = list[ai]; if (A.cKey === B.cKey || Math.abs(A.d - B.d) > 0.045) continue;
            if (Math.min(A.b[u + 1], B.b[u + 1]) - Math.max(A.b[u], B.b[u]) <= 0.008 || Math.min(A.b[v + 1], B.b[v + 1]) - Math.max(A.b[v], B.b[v]) <= 0.008) continue;
            if (A.boxes.some((ba) => B.boxes.some((bb) => Math.min(ba[u + 1], bb[u + 1]) - Math.max(ba[u], bb[u]) > 0.006 && Math.min(ba[v + 1], bb[v + 1]) - Math.max(ba[v], bb[v]) > 0.006))) conflicts.push(A.d);
          }
          if (!conflicts.length) continue;
          for (let step = 0; step <= 8; step++) {
            const off = step * 0.009; if (!conflicts.every((ad) => Math.abs(ad - (B.d + off)) >= 0.0085)) continue;
            if (off > 0) { B.d += off; for (const t of B.tris) for (let k = 0; k < 3; k++) pa.setXYZ(t + k, pa.getX(t + k) + B.nx * off, pa.getY(t + k) + B.ny * off, pa.getZ(t + k) + B.nz * off); dirty = true; }
            break;
          }
        }
      }
      if (dirty) { pa.needsUpdate = true; m.geometry.computeBoundingSphere(); }
    });
  }
  private buildWalkSurfaceProxies(zone: WorldZoneData): void {
    for (const ws of getZonePhysics(zone).walkSurfaces) {
      const geo = this.createWalkSurfaceProxyGeometry(ws); if (!geo) continue;
      const mesh = new THREE.Mesh(geo, this.hitProxyMat); mesh.layers.set(2); mesh.position.set(ws.x, ws.y, ws.z); mesh.rotation.y = ws.yaw;
      tagHitSphere(mesh, 0.35); this.walkSurfaceProxies.push(mesh);
    }
  }
  private createWalkSurfaceProxyGeometry(ws: WalkSurfaceInstance): THREE.BufferGeometry | null {
    const spec = ws.spec, sc = ws.scale, pos: number[] = [], idx: number[] = [];
    if (spec.type === 'pyramid_dais') {
      const o = spec.outerHalf * sc, d = spec.deckHalf * sc, yTop = spec.deckY * sc + 0.04, yBot = 0.04;
      pos.push(-d, yTop, -d, d, yTop, -d, d, yTop, d, -d, yTop, d, -o, yBot, -o, o, yBot, -o, o, yBot, o, -o, yBot, o);
      idx.push(0, 3, 1, 1, 3, 2, 0, 1, 4, 1, 5, 4, 1, 2, 5, 2, 6, 5, 2, 3, 6, 3, 7, 6, 3, 0, 7, 0, 4, 7);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeBoundingSphere(); return geo;
    }
    const x0 = spec.x0 * sc, x1 = spec.x1 * sc, z0 = spec.z0 * sc, z1 = spec.z1 * sc;
    if (spec.type === 'arch_bridge') {
      const segs = 8, halfLen = Math.max(0.1, (x1 - x0) * 0.5), midX = (x0 + x1) * 0.5;
      for (let i = 0; i <= segs; i++) {
        const lx = x0 + (x1 - x0) * (i / segs), u = Math.min(1, Math.abs(lx - midX) / Math.max(0.1, halfLen * 0.96)), ly = (spec.endY + (spec.crownY - spec.endY) * (1 - u * u)) * sc + 0.04;
        pos.push(lx, ly, z0, lx, ly, z1); if (i < segs) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
    } else if (spec.type === 'stair_ramp') {
      const lo = spec.lowPos * sc, hi = spec.highPos * sc, yAt = (v: number) => (spec.yLow + (spec.yHigh - spec.yLow) * Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1e-5)))) * sc + 0.04;
      if (spec.axis === 'z') pos.push(x0, yAt(z0), z0, x1, yAt(z0), z0, x0, yAt(z1), z1, x1, yAt(z1), z1); else pos.push(x0, yAt(x0), z0, x1, yAt(x1), z0, x0, yAt(x0), z1, x1, yAt(x1), z1);
      idx.push(0, 2, 1, 1, 2, 3);
    } else { const ly = spec.deckY * sc + 0.04; pos.push(x0, ly, z0, x1, ly, z0, x0, ly, z1, x1, ly, z1); idx.push(0, 2, 1, 1, 2, 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeBoundingSphere(); return geo;
  }
  private loadAssetSubmeshes(assetName: string): Promise<ExtractedSubmesh[]> {
    let p = this.submeshCache.get(assetName);
    if (!p) {
      p = this.loadModelTemplate(assetName).then(({ scene: root }) => {
        root.updateMatrixWorld(true); const list: ExtractedSubmesh[] = []; let subIdx = 0, minY = 1e9, maxY = -1e9;
        root.traverse((child) => {
          const m = child as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          if (m.geometry.boundingBox) { minY = Math.min(minY, m.geometry.boundingBox.min.y); maxY = Math.max(maxY, m.geometry.boundingBox.max.y); }
        });
        const treeMeta = { species: getTreeSpeciesKind(assetName), minY: minY < 1e8 ? minY : 0, invH: 1 / Math.max(0.8, maxY - minY) };
        root.traverse((child) => {
          const m = child as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
          if (assetName === 'terrain_watermill' && (m.name.includes('Waterwheel_Rotor') || m.parent?.name === 'Waterwheel_Rotor')) return;
          const bucket = classifyMaterialBucket(m.material);
          list.push({ subKey: `${assetName}#${subIdx++}`, geometry: m.geometry, batchedGeo: bucket !== 'special' ? normalizeGeometryForBatch(m.geometry, bucket === 'flock' || bucket === 'bark' ? treeMeta : undefined) : null, material: m.material, bucket, localMatrix: m.matrixWorld.clone(), castShadow: m.castShadow, receiveShadow: m.receiveShadow });
        });
        this.resolvedSubmeshes.set(assetName, list); return list;
      });
      this.submeshCache.set(assetName, p);
    }
    return p;
  }
  private buildAlpineSnow(zone: WorldZoneData): void {
    this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    if (zone.id !== 'overworld') return;
    const snowZones = zone.poiAnchors?.snowZones ?? [[74, 42, 22], [182, 34, 18], [205, 200, 16]];
    for (const [cx, cz, rad] of snowZones) for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + i * 0.7, r = (((i * 37) % 100) / 100) * rad;
      const bx = cx + Math.cos(a) * r, bz = cz + Math.sin(a) * r;
      this.snowMotes.push({ baseX: bx, baseY: getZoneHeight(zone, bx, bz), baseZ: bz, phase: (i * 0.19) % 1, speed: 0.09 + (i % 4) * 0.02 });
    }
    const im = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 }), this.snowMotes.length);
    im.frustumCulled = false; this.snowGroup.add(im); this.snowInstanced = im;
  }
  private getMergedPickupGeometry(kind: WorldPickupDef['kind']): THREE.BufferGeometry {
    const cached = this.cachedPickupGeos.get(kind); if (cached) return cached;
    const parts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
    const add = (g: THREE.BufferGeometry, colorHex: number, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
      if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
      if (tx || ty || tz) g.translate(tx, ty, tz);
      parts.push({ geo: g, colorHex });
    };
    if (kind === 'book') {
      add(new THREE.BoxGeometry(0.36, 0.025, 0.46), 0x5c231c); add(new THREE.BoxGeometry(0.32, 0.075, 0.42), 0xeadbc0, 0.012, 0.05, 0);
      add(new THREE.BoxGeometry(0.36, 0.025, 0.46), 0x5c231c, 0, 0.10, 0); add(new THREE.BoxGeometry(0.04, 0.125, 0.46), 0x5c231c, -0.165, 0.05, 0);
      add(new THREE.BoxGeometry(0.04, 0.09, 0.08), 0xd4a246, 0.175, 0.05, 0); add(new THREE.CylinderGeometry(0.055, 0.055, 0.016, 10), 0xd4a246, 0.01, 0.118, 0);
    } else if (kind === 'ore') {
      add(new THREE.IcosahedronGeometry(0.28, 0), 0x484d57, 0, 0, 0, 0, 0, 0, 1.2, 0.72, 1.0);
      add(new THREE.OctahedronGeometry(0.14, 0), 0x9bd3f0, 0.08, 0.16, 0.04, 0, 0, -0.25, 0.7, 1.5, 0.7);
      add(new THREE.OctahedronGeometry(0.11, 0), 0x9bd3f0, -0.10, 0.14, -0.05, 0, 0, 0.35, 0.7, 1.35, 0.7);
    } else if (kind === 'herb') {
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; add(new THREE.CylinderGeometry(0.018, 0.024, 0.34, 6), 0x3b5e36, Math.cos(a) * 0.06, 0.14, Math.sin(a) * 0.06, Math.sin(a) * 0.28, 0, -Math.cos(a) * 0.28); add(new THREE.OctahedronGeometry(0.068, 0), 0x9b66d4, Math.cos(a) * 0.12, 0.30, Math.sin(a) * 0.12); }
    } else if (kind === 'fleece') {
      add(new THREE.IcosahedronGeometry(0.24, 1), 0xf0e8d6, 0, 0.22, 0, 0, 0, 0, 1.25, 0.85, 1.05);
      add(new THREE.IcosahedronGeometry(0.18, 1), 0xe6dcc6, 0.14, 0.30, 0.06, 0, 0.4, 0, 1.0, 0.85, 0.95);
      add(new THREE.TorusGeometry(0.24, 0.022, 6, 12), 0x7c5430, 0, 0.22, 0, 0, Math.PI / 2, 0);
    } else if (kind === 'cask') {
      add(new THREE.CylinderGeometry(0.24, 0.24, 0.50, 10), 0x6b4426, 0, 0.25, 0); add(new THREE.CylinderGeometry(0.252, 0.252, 0.045, 10), 0x3b3d42, 0, 0.12, 0); add(new THREE.CylinderGeometry(0.252, 0.252, 0.045, 10), 0x3b3d42, 0, 0.38, 0);
    } else if (kind === 'bounty') add(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 12), 0xd4a246, 0, 1.38, 0.22, Math.PI / 2, 0, 0);
    else { add(new THREE.CylinderGeometry(0.14, 0.26, 0.36, 8), 0x3b3d42, 0, 0.18, 0); add(new THREE.CylinderGeometry(0.34, 0.18, 0.22, 10), 0x3b3d42, 0, 0.42, 0); add(new THREE.OctahedronGeometry(0.22, 0), 0xff6b24, 0, 0.52, 0, 0, 0, 0, 1.1, 0.48, 1.1); }
    const merged = mergeColoredParts(parts); if (kind === 'book') merged.rotateZ(0.14);
    this.cachedPickupGeos.set(kind, merged); return merged;
  }
  private getFixtureGeometries(style: FurnitureStyle, kind: WorldPickupDef['kind']): { base: THREE.BufferGeometry; removable?: THREE.BufferGeometry } {
    const k = `${style}:${kind === 'book' || kind === 'loot' ? kind : 'base'}`;
    const cached = this.cachedFixtureGeos.get(k); if (cached) return cached;
    const baseParts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [], remParts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
    const push = (arr: typeof baseParts, g: THREE.BufferGeometry, c: number, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) => {
      if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
      if (tx || ty || tz) g.translate(tx, ty, tz); arr.push({ geo: g, colorHex: c });
    };
    const b = (g: THREE.BufferGeometry, c: number, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) => push(baseParts, g, c, tx, ty, tz, rx, ry, rz);
    const r = (g: THREE.BufferGeometry, c: number, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) => push(remParts, g, c, tx, ty, tz, rx, ry, rz);
    const addTome = (arr: typeof baseParts, tx: number, ty: number, tz: number, rx = 0, ry = 0, cover = 0x7a241c) => {
      push(arr, new THREE.BoxGeometry(0.32, 0.024, 0.40), cover, tx, ty + 0.012, tz, rx, ry);
      push(arr, new THREE.BoxGeometry(0.28, 0.056, 0.36), 0xeadbc0, tx, ty + 0.052, tz, rx, ry);
      push(arr, new THREE.BoxGeometry(0.32, 0.024, 0.40), cover, tx, ty + 0.092, tz, rx, ry);
      push(arr, new THREE.BoxGeometry(0.05, 0.08, 0.07), 0xd4a246, tx + Math.cos(ry) * 0.16, ty + 0.052, tz - Math.sin(ry) * 0.16, rx, ry);
    };
    const oak = 0x6f4a2b, dOak = 0x4b2f1a, wal = 0x5c3a20, iron = 0x353942, brass = 0xd4a246, parch = 0xe9dbc2;
    if (style === 'bookshelf') {
      b(new THREE.BoxGeometry(1.24, 0.12, 0.44), dOak, 0, 0.044, 0); b(new THREE.BoxGeometry(1.09, 1.72, 0.05), wal, 0, 0.90, -0.19);
      for (const sx of [-0.58, 0.58]) b(new THREE.BoxGeometry(0.07, 1.78, 0.42), oak, sx, 0.874, 0);
      b(new THREE.BoxGeometry(1.28, 0.08, 0.46), dOak, 0, 1.78, 0.01);
      for (const sy of [0.46, 0.88, 1.30, 1.70]) b(new THREE.BoxGeometry(1.10, 0.04, 0.36), oak, 0, sy, 0.01);
      const cols = [0x6e261e, 0x4a321f, 0xcbbfa3, 0x7d5628, 0x2f3b4c, 0x59442e];
      for (const [sy, row] of [[0.48, 0], [0.90, 1], [1.32, 2]] as const) {
        for (let i = 0; i < 8; i++) {
          if (row === 1 && (i === 3 || i === 4)) continue;
          if (row === 2 && (i === 5 || i === 6)) { b(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8), parch, -0.45 + i * 0.125, sy + 0.04, 0.02, Math.PI / 2); continue; }
          const h = 0.24 + ((i * 3 + row) % 3) * 0.04, bx = -0.45 + i * 0.125;
          b(new THREE.BoxGeometry(0.08, h, 0.24), cols[(i + row * 2) % cols.length], bx, sy + h * 0.5, 0.02);
        }
      }
      if (kind === 'book') {
        r(new THREE.BoxGeometry(0.11, 0.30, 0.28), 0x8c231c, 0, 1.05, 0.07, 0, 0.14);
        r(new THREE.BoxGeometry(0.07, 0.27, 0.24), parch, 0.02, 1.05, 0.09, 0, 0.14);
        r(new THREE.BoxGeometry(0.125, 0.05, 0.05), brass, 0, 1.05, 0.21, 0, 0.14);
      } else if (kind === 'loot') { r(new THREE.BoxGeometry(0.24, 0.16, 0.22), 0x8a5628, 0, 0.98, 0.06); r(new THREE.BoxGeometry(0.08, 0.07, 0.04), brass, 0, 0.99, 0.18); }
    } else if (style === 'study_table') {
      for (const [lx, lz] of [[-0.53, -0.27], [0.53, -0.27], [-0.53, 0.27], [0.53, 0.27]]) b(new THREE.BoxGeometry(0.08, 0.74, 0.08), dOak, lx, 0.354, lz);
      b(new THREE.BoxGeometry(1.00, 0.05, 0.05), wal, 0, 0.22, -0.27); b(new THREE.BoxGeometry(1.24, 0.07, 0.72), oak, 0, 0.75, 0);
      b(new THREE.CylinderGeometry(0.07, 0.09, 0.03, 10), brass, -0.44, 0.80, -0.18); b(new THREE.CylinderGeometry(0.025, 0.028, 0.16, 8), 0xf3ead8, -0.44, 0.89, -0.18);
      b(new THREE.OctahedronGeometry(0.032, 0), 0xf59e0b, -0.44, 1.00, -0.18); b(new THREE.CylinderGeometry(0.04, 0.045, 0.08, 8), iron, 0.42, 0.825, -0.16);
      b(new THREE.CylinderGeometry(0.028, 0.028, 0.28, 8), parch, -0.34, 0.815, 0.14, 0, 0.3, Math.PI / 2);
      if (kind === 'book') addTome(remParts, 0.04, 0.788, 0.04, 0, 0.18);
      else if (kind === 'loot') { r(new THREE.BoxGeometry(0.34, 0.14, 0.24), dOak, 0.04, 0.855, 0.04); r(new THREE.BoxGeometry(0.36, 0.04, 0.26), brass, 0.04, 0.86, 0.04); }
    } else if (style === 'lectern') {
      b(new THREE.BoxGeometry(0.58, 0.10, 0.54), dOak, 0, 0.034, 0); b(new THREE.BoxGeometry(0.40, 0.07, 0.38), wal, 0, 0.119, 0);
      b(new THREE.BoxGeometry(0.14, 0.82, 0.14), oak, 0, 0.56, -0.02); b(new THREE.BoxGeometry(0.28, 0.07, 0.28), dOak, 0, 0.99, -0.02);
      b(new THREE.BoxGeometry(0.60, 0.045, 0.48), oak, 0, 1.06, 0.03, 0.34); b(new THREE.BoxGeometry(0.60, 0.055, 0.04), dOak, 0, 1.00, 0.25, 0.34);
      if (kind === 'book') {
        r(new THREE.BoxGeometry(0.46, 0.035, 0.34), 0x7a241c, 0, 1.105, 0.04, 0.34);
        r(new THREE.BoxGeometry(0.42, 0.035, 0.30), parch, 0, 1.132, 0.05, 0.34);
        r(new THREE.BoxGeometry(0.03, 0.042, 0.31), brass, 0, 1.135, 0.05, 0.34);
      } else if (kind === 'loot') r(new THREE.CylinderGeometry(0.055, 0.055, 0.38, 10), brass, 0, 1.12, 0.06, 0.34, 0, Math.PI / 2);
    } else if (style === 'chest_coffer') {
      for (const [fx, fz] of [[-0.41, -0.22], [0.41, -0.22], [-0.41, 0.22], [0.41, 0.22]]) b(new THREE.BoxGeometry(0.09, 0.08, 0.09), dOak, fx, 0.024, fz);
      b(new THREE.BoxGeometry(0.94, 0.38, 0.56), oak, 0, 0.254, 0); b(new THREE.BoxGeometry(0.96, 0.12, 0.58), wal, 0, 0.504, 0); b(new THREE.BoxGeometry(0.90, 0.07, 0.40), wal, 0, 0.59, 0);
      for (const sx of [-0.34, 0.34]) { b(new THREE.BoxGeometry(0.06, 0.37, 0.59), iron, sx, 0.250, 0); b(new THREE.BoxGeometry(0.06, 0.15, 0.61), iron, sx, 0.51, 0); }
      b(new THREE.BoxGeometry(0.14, 0.12, 0.03), iron, 0, 0.40, 0.295);
      if (kind === 'book') addTome(remParts, 0, 0.628, 0.02, 0, -0.14);
      else if (kind === 'loot') { r(new THREE.BoxGeometry(0.10, 0.12, 0.05), brass, 0, 0.36, 0.325); r(new THREE.CylinderGeometry(0.10, 0.12, 0.14, 8), 0x9c6e2f, 0.22, 0.69, 0.02); }
    } else if (style === 'larder') {
      b(new THREE.BoxGeometry(1.20, 0.12, 0.46), dOak, 0, 0.044, 0); b(new THREE.BoxGeometry(1.05, 1.62, 0.05), wal, 0, 0.87, -0.20);
      for (const sx of [-0.56, 0.56]) b(new THREE.BoxGeometry(0.07, 1.68, 0.46), oak, sx, 0.824, 0);
      b(new THREE.BoxGeometry(1.24, 0.06, 0.50), dOak, 0, 1.68, 0.01);
      for (const sy of [0.52, 0.98, 1.42]) b(new THREE.BoxGeometry(1.06, 0.04, 0.40), oak, 0, sy, 0.01);
      b(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 10), 0x9e5e3c, -0.34, 0.67, 0.02); b(new THREE.CylinderGeometry(0.14, 0.14, 0.11, 10), 0xd9a84e, 0.28, 0.60, 0.04);
      b(new THREE.CylinderGeometry(0.05, 0.07, 0.24, 8), 0x2f5a38, -0.34, 1.12, 0.02); b(new THREE.CylinderGeometry(0.05, 0.07, 0.24, 8), 0x5c2b28, 0.34, 1.12, 0.02);
      if (kind === 'loot') { r(new THREE.CylinderGeometry(0.19, 0.15, 0.16, 10), 0xb88c4a, 0, 1.08, 0.04); r(new THREE.BoxGeometry(0.20, 0.09, 0.14), 0xd9b36c, -0.02, 1.19, 0.04); r(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 8), 0x8c2d2d, 0.09, 1.21, 0.05); }
    } else if (style === 'alchemy_table') {
      for (const [lx, lz] of [[-0.53, -0.26], [0.53, -0.26], [-0.53, 0.26], [0.53, 0.26]]) b(new THREE.BoxGeometry(0.08, 0.76, 0.08), dOak, lx, 0.364, lz);
      b(new THREE.BoxGeometry(1.04, 0.04, 0.48), wal, 0, 0.24, 0); b(new THREE.BoxGeometry(1.24, 0.07, 0.70), oak, 0, 0.765, 0);
      b(new THREE.BoxGeometry(1.16, 0.04, 0.16), dOak, 0, 1.00, -0.25); for (const sx of [-0.54, 0.54]) b(new THREE.BoxGeometry(0.05, 0.24, 0.14), dOak, sx, 0.90, -0.25);
      b(new THREE.CylinderGeometry(0.11, 0.08, 0.12, 10), 0x6c6862, -0.38, 0.86, 0.10); b(new THREE.CylinderGeometry(0.09, 0.11, 0.20, 10), 0xb86b35, -0.32, 0.90, -0.10);
      b(new THREE.CylinderGeometry(0.04, 0.055, 0.16, 8), 0x3f8f6b, -0.34, 1.10, -0.25); b(new THREE.CylinderGeometry(0.04, 0.055, 0.15, 8), 0xc97b2c, 0.34, 1.10, -0.25);
      if (kind === 'book') addTome(remParts, 0.10, 0.802, 0.06, 0, -0.2, 0x2f5a38);
      else if (kind === 'loot') { r(new THREE.CylinderGeometry(0.05, 0.08, 0.18, 8), 0x38bdf8, 0.08, 0.89, 0.06); r(new THREE.CylinderGeometry(0.045, 0.07, 0.15, 8), 0x34d399, 0.24, 0.88, 0.04); }
    } else if (style === 'workbench') {
      for (const [lx, lz] of [[-0.53, -0.25], [0.53, -0.25], [-0.53, 0.25], [0.53, 0.25]]) b(new THREE.BoxGeometry(0.10, 0.76, 0.10), dOak, lx, 0.364, lz);
      b(new THREE.BoxGeometry(1.02, 0.06, 0.08), wal, 0, 0.22, 0); b(new THREE.BoxGeometry(1.26, 0.09, 0.70), oak, 0, 0.775, 0);
      b(new THREE.BoxGeometry(0.28, 0.14, 0.16), iron, -0.38, 0.89, -0.06); b(new THREE.BoxGeometry(0.26, 0.04, 0.04), dOak, 0.36, 0.84, 0.12, 0, 0.4); b(new THREE.BoxGeometry(0.10, 0.08, 0.08), iron, 0.45, 0.86, 0.08, 0, 0.4);
      if (kind === 'book') addTome(remParts, 0.04, 0.822, 0.05, 0, 0.12, 0x5c3a20);
      else if (kind === 'loot') { r(new THREE.BoxGeometry(0.30, 0.12, 0.20), 0x8a5628, 0.04, 0.88, 0.06); r(new THREE.BoxGeometry(0.18, 0.07, 0.10), 0x9bd3f0, 0.04, 0.96, 0.06); }
    } else {
      b(new THREE.BoxGeometry(1.10, 0.84, 0.46), wal, 0, 0.404, 0); b(new THREE.BoxGeometry(1.04, 0.03, 0.48), 0x7c2d2d, 0, 0.84, 0.02);
      b(new THREE.BoxGeometry(0.94, 0.88, 0.06), dOak, 0, 1.30, -0.18); b(new THREE.BoxGeometry(1.08, 0.10, 0.24), dOak, 0, 1.74, -0.12);
      for (const sx of [-0.46, 0.46]) b(new THREE.BoxGeometry(0.09, 0.86, 0.12), oak, sx, 1.29, -0.12);
      for (const sx of [-0.34, 0.34]) { b(new THREE.CylinderGeometry(0.03, 0.05, 0.22, 8), brass, sx, 0.96, 0.08); b(new THREE.OctahedronGeometry(0.032, 0), 0xf59e0b, sx, 1.10, 0.08); }
      if (kind === 'book') addTome(remParts, 0, 0.858, 0.03, 0, 0, 0x7a241c);
      else if (kind === 'loot') { r(new THREE.BoxGeometry(0.30, 0.18, 0.20), brass, 0, 0.945, 0.02); r(new THREE.BoxGeometry(0.24, 0.06, 0.16), 0x7c2d2d, 0, 1.06, 0.02); }
    }
    const res = { base: mergeColoredParts(baseParts), removable: remParts.length ? mergeColoredParts(remParts) : undefined };
    this.cachedFixtureGeos.set(k, res); return res;
  }
  private buildInteractivePickups(zone: WorldZoneData): void {
    const list: WorldPickupDef[] = (zone.pickups ?? []) as WorldPickupDef[];
    for (const def of list) {
      if (def.zone !== zone.id) continue;
      const grp = new THREE.Group(), visualRoot = new THREE.Group();
      const baseY = def.y ?? (isInteriorZone(zone.id) ? 0 : this.getBaseClearedY(zone, def.x, def.z, 0.35));
      const done = gameStore.state.collectedPickupKeys.includes(`${zone.id}:${def.id}`) || Boolean(def.bookId && gameStore.state.unlockedBooks.includes(def.bookId));
      let removableMesh: THREE.Mesh | undefined, hitProxy: THREE.Mesh;
      if (def.fixture) {
        const geos = this.getFixtureGeometries(def.fixture, def.kind);
        const baseMesh = new THREE.Mesh(geos.base, this.sharedPickupMat); baseMesh.castShadow = baseMesh.receiveShadow = true; visualRoot.add(baseMesh);
        if (geos.removable) { removableMesh = new THREE.Mesh(geos.removable, this.sharedPickupMat); removableMesh.castShadow = removableMesh.receiveShadow = true; removableMesh.visible = !done; visualRoot.add(removableMesh); }
        let hitGeo = this.cachedFixtureHitGeos.get(def.fixture);
        if (!hitGeo) { const [w, h, d] = FIXTURE_HIT_BOXES[def.fixture]; hitGeo = new THREE.BoxGeometry(w, h, d); hitGeo.translate(0, h * 0.5, 0); this.cachedFixtureHitGeos.set(def.fixture, hitGeo); }
        hitProxy = new THREE.Mesh(hitGeo, this.hitProxyMat);
        grp.rotation.y = def.yaw ?? 0;
      } else {
        const propMesh = new THREE.Mesh(this.getMergedPickupGeometry(def.kind), this.sharedPickupMat); propMesh.castShadow = def.kind !== 'bounty'; propMesh.receiveShadow = true; visualRoot.add(propMesh);
        hitProxy = new THREE.Mesh(this.pickupHitGeo, this.hitProxyMat); if (def.kind === 'bounty') hitProxy.scale.set(1.6, 1.8, 1.4);
        if (def.kind !== 'bounty' && def.kind !== 'brazier' && done) grp.visible = false;
      }
      hitProxy.layers.set(2); hitProxy.userData = { pickupDef: def };
      visualRoot.matrixAutoUpdate = false; visualRoot.updateMatrix();
      for (const ch of visualRoot.children) { ch.matrixAutoUpdate = false; ch.updateMatrix(); }
      grp.add(visualRoot); grp.position.set(def.x, baseY, def.z); grp.userData = { pickupDef: def }; grp.matrixAutoUpdate = false; grp.updateMatrix();
      this.pickupsGroup.add(grp); this.pickupMeshes.set(def.id, { def, group: grp, visualRoot, removableMesh, hitProxy, baseY });
    }
    this.pickupsGroup.matrixWorldNeedsUpdate = true;
  }
  private buildChimneySmoke(zone: WorldZoneData): void {
    const chimneys = zone.id === 'overworld' ? zone.poiAnchors?.chimneys : undefined; if (!chimneys?.length) return;
    chimneys.forEach(([bx, by, bz], c) => { for (let k = 0; k < 3; k++) this.smokePuffs.push({ baseX: bx, baseY: by, baseZ: bz, phase: k / 3 + c * 0.17, speed: 0.14 + (c % 3) * 0.02 }); });
    const im = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.40, 0), new THREE.MeshBasicMaterial({ color: 0xe6dfd4, transparent: true, opacity: 0.22, depthWrite: false }), this.smokePuffs.length);
    im.frustumCulled = false; this.smokeGroup.add(im); this.smokeInstanced = im;
  }
  private buildZoneLights(zone: WorldZoneData): void {
    const addA = (hex: number, x: number, y: number, z: number, baseIntensity: number, dist: number, flicker = true, dayScale = 0.12, extra?: Partial<LightAnchor>) =>
      this.lightAnchors.push({ hex, x, y, z, baseIntensity, dist, flicker, phase: x * 0.73 + z * 1.13, dayScale, ...extra });
    if (isInteriorZone(zone.id)) {
      for (const l of getInteriorMeta(zone.id, this.worldData)?.lights ?? []) addA(l.hex, l.x, l.y, l.z, l.intensity, l.dist, l.flicker ?? true, 1.0);
    } else {
      for (const inst of zone.instances) {
        const sc = inst.scale || 1, yaw = inst.yaw || 0, cY = Math.cos(yaw), sY = Math.sin(yaw);
        const spec = STATIC_ASSET_LIGHTS[inst.asset];
        if (spec) {
          const [lx, ly, lz, hex, baseInt, dist, flick, dayS] = spec, sy = computeSnappedY(zone, inst);
          addA(hex, inst.x + (lx * cY + lz * sY) * sc, sy + ly * sc, inst.z + (-lx * sY + lz * cY) * sc, baseInt, dist, flick, dayS, { priorityBoost: 5 });
          if (inst.asset === 'kit_occitan_ostal_a' || inst.asset === 'kit_occitan_ostal_b' || inst.asset === 'kit_valfoix_parish_church' || inst.asset === 'kit_thermal_arcaded_hospice') {
            addA(hex, inst.x + (-lx * cY - lz * 0.85 * sY) * sc, sy + ly * sc, inst.z + (lx * sY - lz * 0.85 * cY) * sc, baseInt * 0.82, dist * 0.92, flick, dayS, { priorityBoost: 2 });
          }
        } else if (inst.asset === 'terrain_hearth_stone') {
          const sy = computeSnappedY(zone, inst), hNum = this.extractHearthNumber(inst), isSubZ = zone.id !== 'overworld';
          const clean = Boolean(hNum !== undefined && gameStore.state.cleansedHearths.includes(hNum));
          addA(clean ? 0xffb848 : 0xc850ff, inst.x, sy + 1.48 * sc, inst.z, isSubZ ? (clean ? 16.0 : 13.5) : (clean ? 11.5 : 8.8), isSubZ ? (clean ? 20.0 : 18.0) : (clean ? 15.5 : 13.5), true, clean ? 0.38 : 0.34, { hearthNumber: hNum, priorityBoost: 6 });
        } else if (zone.id === 'overworld' && isEnterableBuildingAsset(inst.asset) && inst.asset !== 'bldg_abandoned_shepherd_hut' && inst.asset !== 'bldg_grain_barn') {
          const sy = computeSnappedY(zone, inst), fp = getAssetFootprint(inst.asset), isGrand = GRAND_LIGHT_BUILDINGS.has(inst.asset);
          const frontZ = (fp && fp.kind === 'obb' ? fp.z1 : 1.55) + 0.72, wy = sy + (isGrand ? 2.15 : 1.62) * sc;
          const hex = inst.asset === 'bldg_carnesses_chapel' ? 0xffd284 : 0xffb258;
          addA(hex, inst.x + frontZ * sY * sc, wy, inst.z + frontZ * cY * sc, isGrand ? 10.2 : 7.8, isGrand ? 17.5 : 14.0, true, 0.02, { priorityBoost: isGrand ? 5 : 3 });
          const rearZ = (fp && fp.kind === 'obb' ? fp.z0 : -1.45) - 0.65;
          addA(hex, inst.x + rearZ * sY * sc, wy, inst.z + rearZ * cY * sc, isGrand ? 8.2 : 6.2, isGrand ? 15.5 : 12.2, true, 0.02, { priorityBoost: isGrand ? 3 : 1 });
        }
      }
      for (const pk of (zone.pickups ?? []) as WorldPickupDef[]) {
        if (pk.zone !== zone.id || pk.kind !== 'brazier') continue;
        const baseY = pk.y ?? this.getBaseClearedY(zone, pk.x, pk.z, 0.35), lit = gameStore.state.collectedPickupKeys.includes(`${zone.id}:${pk.id}`);
        addA(lit ? 0xff9636 : 0xff6b24, pk.x, baseY + 0.90, pk.z, lit ? 11.5 : 3.6, lit ? 15.5 : 7.5, true, 1.0, { pickupId: pk.id, priorityBoost: 6 });
      }
      for (const a of zone.poiAnchors?.lightAnchors ?? []) {
        if (this.lightAnchors.some((ex) => Math.hypot(ex.x - a.x, ex.z - a.z) < 5.0)) continue;
        addA(a.hex, a.x, a.y, a.z, a.intensity, a.dist, a.flicker ?? true, zone.id === 'overworld' ? (a.hex === 0x9b6be8 ? 0.05 : 0.14) : 1.0);
      }
      if (zone.id === 'overworld' && gameStore.isCryptUnlocked()) {
        const cc = zone.poiAnchors?.cryptCleft ?? [160, 14, 34];
        addA(0x9b6be8, cc[0], cc[1] - 0.5, cc[2], 3.2, 6.4, true, 0.06, { priorityBoost: 4 });
      }
    }
    this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ, performance.now() * 0.001, this.lastCamDist, true);
  }
  private updateMicroFloraVisibility(focusX: number, focusZ: number, camDist = 24): void {
    if (!this.microFlora) return;
    const maxHorizD = (gameStore.state.settings.graphicsQuality === 'performance' ? 115 : 148) + Math.max(0, (camDist - 24) * 2.45);
    this.microFlora.ensureFloraNear?.(focusX, focusZ, maxHorizD + 24);
    for (const ch of this.microFlora.chunks) {
      const vis = Math.hypot(ch.cx - focusX, ch.cz - focusZ) <= maxHorizD;
      if (this.microFlora.setChunkVisible) this.microFlora.setChunkVisible(ch, vis);
      else { ch.visible = vis; for (const m of ch.meshes) m.visible = vis; }
    }
  }
  private refreshDynamicLightAnchors(focusX: number, focusZ: number, isOverworld: boolean, darkness: number): void {
    const dyn = this.dynamicLightAnchors; dyn.length = 0;
    const party = gameStore.state.party;
    for (let i = 0; i < party.length; i++) {
      const hero = party[i], holder = this.heroMeshes[i];
      if (!hero || !holder || !holder.visible) continue;
      const spec = hero.weaponId ? HERO_WEAPON_LIGHTS[hero.weaponId] : undefined;
      if (!spec) continue;
      const yaw = holder.rotation.y, sY = Math.sin(yaw), cY = Math.cos(yaw);
      const [hex, baseIntensity, dist, flicker, dayScale] = spec;
      dyn.push({ hex, x: holder.position.x + sY * 0.38 + cY * 0.24, y: holder.position.y + 1.44, z: holder.position.z + cY * 0.38 - sY * 0.24, baseIntensity, dist, flicker, phase: 1.7 * i + 0.9, dayScale, priorityBoost: 12, heroIndex: i, fwdOff: 0.38, sideOff: 0.24, yOff: 1.44 });
    }
    for (const entry of this.spawnedProps) {
      if (!entry.group.visible) continue;
      const spec = ENTITY_DYNAMIC_LIGHTS[entry.inst.asset];
      if (!spec) continue;
      const [hex, baseIntensity, dist, flicker, dayScale, fwdOff, sideOff, yOff, nightOnly] = spec;
      if (nightOnly && isOverworld && darkness <= 0.20) continue;
      const p = entry.group.position;
      const dynMaxR = Math.min(260, 88 + Math.max(0, this.lastCamDist - 24) * 3.2);
      if (Math.hypot(p.x - focusX, p.z - focusZ) > dynMaxR) continue;
      const yaw = entry.group.rotation.y, sY = Math.sin(yaw), cY = Math.cos(yaw);
      dyn.push({ hex, x: p.x + sY * fwdOff + cY * sideOff, y: p.y + yOff, z: p.z + cY * fwdOff - sY * sideOff, baseIntensity, dist, flicker, phase: entry.index * 1.31, dayScale, priorityBoost: nightOnly ? 5 : 6, entityEntry: entry, fwdOff, sideOff, yOff });
    }
  }
  private updateActiveLightPool(focusX: number, focusZ: number, timeSec = 0, camDist = 24, forceRank = false): void {
    if (!this.activeZone) return;
    const hr = gameStore.state.timeOfDayHours ?? 10.5;
    const needRank = forceRank || Math.abs(timeSec - this.lastLightRankSec) >= 0.08 || Math.hypot(focusX - this.lastLightRankX, focusZ - this.lastLightRankZ) >= 0.65 || Math.abs(hr - this.lastLightRankHour) >= 0.04;
    if (needRank) {
      this.lastLightRankSec = timeSec; this.lastLightRankX = focusX; this.lastLightRankZ = focusZ; this.lastLightRankHour = hr;
      const isOverworld = this.activeZone.id === 'overworld', perfMode = gameStore.state.settings.graphicsQuality === 'performance';
      const darkness = isOverworld ? computeOverworldDarkness(hr) : 1.0;
      const glowScale = THREE.MathUtils.clamp((gameStore.state.settings.lightingCustom?.emissiveGlow ?? 1.55) / 1.55, 0.35, 2.2);
      this.refreshDynamicLightAnchors(focusX, focusZ, isOverworld, darkness);
      const cap = perfMode ? 6 : LIGHT_POOL_SIZE;
      const fieldCutoff = isOverworld ? ((perfMode ? 155 : 225) + Math.max(0, (camDist - 24) * 3.8)) : 145;
      const cands: Array<{ a: LightAnchor; rawDist: number; score: number }> = [];
      const pushCand = (a: LightAnchor) => {
        if (isOverworld && darkness < 0.01 && (a.dayScale ?? 0.12) < 0.08) return;
        const rawDist = Math.hypot(a.x - focusX, a.z - focusZ);
        if (rawDist <= fieldCutoff + a.dist * 0.5) cands.push({ a, rawDist, score: rawDist - (a.priorityBoost ?? 0) });
      };
      for (const a of this.lightAnchors) pushCand(a);
      for (const a of this.dynamicLightAnchors) pushCand(a);
      cands.sort((u, v) => u.score - v.score);
      const fieldMax = Math.min(MAX_WORLD_FIELD_LIGHTS, cands.length);
      this.activeFieldLights.length = 0;
      for (let i = 0; i < fieldMax; i++) {
        const pick = cands[i], a = pick.a, edgeLim = fieldCutoff + a.dist * 0.5;
        a.envScale = (isOverworld ? THREE.MathUtils.lerp(a.dayScale ?? 0.12, 1.0, darkness) : 1.0) * glowScale;
        a.edgeFade = 1 - THREE.MathUtils.smoothstep(pick.rawDist, edgeLim * 0.72, edgeLim);
        this.activeFieldLights.push(a);
      }
      for (let i = 0; i < this.sharedPointLights.length; i++) {
        const a = i < cap ? this.activeFieldLights[i] : undefined, l = this.sharedPointLights[i];
        if (a) { this.activeLightAnchors[i] = a; l.color.setHex(a.hex); l.distance = a.dist; }
        else { this.activeLightAnchors[i] = null; l.intensity = 0; }
      }
    }
    const syncPos = (a: LightAnchor): boolean => {
      if (a.heroIndex !== undefined) {
        const holder = this.heroMeshes[a.heroIndex];
        if (!holder || !holder.visible) return false;
        const yaw = holder.rotation.y, sY = Math.sin(yaw), cY = Math.cos(yaw), fo = a.fwdOff ?? 0.38, so = a.sideOff ?? 0.24;
        a.x = holder.position.x + sY * fo + cY * so; a.y = holder.position.y + (a.yOff ?? 1.44); a.z = holder.position.z + cY * fo - sY * so;
      } else if (a.entityEntry) {
        const grp = a.entityEntry.group;
        if (!grp.visible) return false;
        const yaw = grp.rotation.y, sY = Math.sin(yaw), cY = Math.cos(yaw), fo = a.fwdOff ?? 0, so = a.sideOff ?? 0;
        a.x = grp.position.x + sY * fo + cY * so; a.y = grp.position.y + (a.yOff ?? 1.4); a.z = grp.position.z + cY * fo - sY * so;
      }
      return true;
    };
    const perfModeNow = gameStore.state.settings.graphicsQuality === 'performance';
    const pointCap = perfModeNow ? 6 : LIGHT_POOL_SIZE;
    let activePointCount = 0;
    for (let i = 0; i < this.sharedPointLights.length; i++) {
      const a = this.activeLightAnchors[i], l = this.sharedPointLights[i];
      if (!a || !syncPos(a)) { l.intensity = 0; continue; }
      l.position.set(a.x, a.y, a.z);
      const flick = a.flicker ? 1.0 + 0.065 * Math.sin(timeSec * 5.4 + a.phase) + 0.035 * Math.sin(timeSec * 12.7 + a.phase * 2.13) : 1.0;
      l.intensity = a.baseIntensity * (a.envScale ?? 1) * (a.edgeFade ?? 1) * flick;
      if (i < pointCap) activePointCount = i + 1;
    }
    const isOwNow = this.activeZone.id === 'overworld';
    const darkNow = isOwNow ? computeOverworldDarkness(hr) : 1.0;
    if (isOwNow && darkNow < 0.08) {
      worldLightFieldUniforms.uWorldLightRange.value.set(0, 0);
      if (this.lastPackedLightCount !== 0) { this.lastPackedLightCount = 0; rebuildWorldLightClusterGrid(focusX, focusZ, 0, 0); }
      return;
    }
    const needFlicker = needRank || Math.abs(timeSec - this.lastLightFlickerSec) >= 0.033 || this.dynamicLightAnchors.length > 0;
    if (!needFlicker && this.lastPackedLightCount > 0) return;
    this.lastLightFlickerSec = timeSec;
    const row1Base = MAX_WORLD_FIELD_LIGHTS * 4;
    let packed = 0;
    for (let i = 0; i < this.activeFieldLights.length && packed < MAX_WORLD_FIELD_LIGHTS; i++) {
      const a = this.activeFieldLights[i];
      const ok = i < pointCap ? Boolean(this.activeLightAnchors[i] && this.sharedPointLights[i].intensity > 0.02) : syncPos(a);
      const flick = a.flicker ? 1.0 + 0.065 * Math.sin(timeSec * 5.4 + a.phase) + 0.035 * Math.sin(timeSec * 12.7 + a.phase * 2.13) : 1.0;
      const effInt = ok ? a.baseIntensity * (a.envScale ?? 1) * (a.edgeFade ?? 1) * flick : 0;
      if (i >= pointCap && effInt < 0.05) continue;
      const o0 = packed * 4, o1 = row1Base + o0;
      worldLightFieldData[o0] = a.x; worldLightFieldData[o0 + 1] = a.y; worldLightFieldData[o0 + 2] = a.z; worldLightFieldData[o0 + 3] = a.dist;
      this.lightTmpCol.setHex(a.hex);
      worldLightFieldData[o1] = this.lightTmpCol.r * effInt; worldLightFieldData[o1 + 1] = this.lightTmpCol.g * effInt; worldLightFieldData[o1 + 2] = this.lightTmpCol.b * effInt; worldLightFieldData[o1 + 3] = 1.0;
      packed++;
    }
    const splitIdx = Math.min(activePointCount, packed);
    worldLightFieldUniforms.uWorldLightRange.value.set(splitIdx, packed);
    if (packed > 0) worldLightFieldTex.needsUpdate = true;
    if (needRank || packed !== this.lastPackedLightCount) { this.lastPackedLightCount = packed; rebuildWorldLightClusterGrid(focusX, focusZ, splitIdx, packed); }
  }
}