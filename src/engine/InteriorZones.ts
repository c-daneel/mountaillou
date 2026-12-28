import type { FurnitureStyle, WorldData, WorldInstance, WorldPickupData, WorldZoneData, ZoneId } from '../core/types';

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

type SlotSpec = [number, number, number, FurnitureStyle];
const INTERIOR_SLOTS: Record<string, [SlotSpec, SlotSpec, SlotSpec]> = {
  int_parish_rectory: [[4.5, 4.5, 0.15, 'bookshelf'], [8.8, 5.4, -0.4, 'lectern'], [5.3, 9.7, 0.25, 'chest_coffer']],
  int_golden_fleece_tavern: [[5.2, 9.8, 0.1, 'study_table'], [7.15, 4.45, 0, 'bookshelf'], [9.2, 9.8, -0.4, 'chest_coffer']],
  int_blacksmith_smithy: [[9.1, 6.2, -1.57, 'study_table'], [5.0, 5.5, 0.3, 'workbench'], [5.0, 9.6, 0.35, 'chest_coffer']],
  int_valfoix_apothecary: [[9.2, 4.9, -0.3, 'bookshelf'], [5.0, 7.6, 1.57, 'alchemy_table'], [9.1, 8.8, -0.7, 'chest_coffer']],
  int_tribunal_courthouse: [[5.0, 9.2, 0.3, 'study_table'], [5.0, 6.4, 1.57, 'bookshelf'], [9.1, 9.6, -0.6, 'chest_coffer']],
  int_watch_barracks_toll: [[6.2, 5.2, 0, 'study_table'], [8.6, 5.1, -0.2, 'bookshelf'], [9.1, 8.8, -0.7, 'chest_coffer']],
  int_woodcutter_forester: [[5.3, 5.3, 0.3, 'study_table'], [9.0, 6.4, -1.57, 'workbench'], [5.1, 8.8, 0.4, 'chest_coffer']],
  int_shepherd_ostal: [[8.9, 5.3, -0.25, 'study_table'], [5.0, 6.2, 1.57, 'bookshelf'], [9.0, 8.8, -0.6, 'chest_coffer']],
  int_farmhouse_kitchen: [[9.0, 7.4, -1.57, 'study_table'], [9.0, 5.2, -0.2, 'larder'], [5.1, 9.4, 0.4, 'chest_coffer']],
  int_watermill_interior: [[7.8, 5.4, 0, 'study_table'], [5.1, 8.2, 1.57, 'workbench'], [8.9, 8.6, -0.6, 'chest_coffer']],
  int_river_sanctum: [[5.3, 5.3, 0.35, 'lectern'], [8.7, 5.2, -0.35, 'shrine_cabinet'], [9.0, 8.4, -0.6, 'chest_coffer']],
  int_herbalist_ostal: [[9.0, 6.3, -1.57, 'bookshelf'], [5.1, 6.8, 1.57, 'alchemy_table'], [9.0, 9.2, -0.6, 'chest_coffer']],
  int_merchant_guildhall: [[8.6, 5.0, -0.15, 'bookshelf'], [5.1, 6.6, 1.57, 'study_table'], [9.0, 8.8, -0.6, 'chest_coffer']],
  int_village_bakery: [[5.1, 7.2, 1.57, 'study_table'], [5.1, 9.4, 0.35, 'workbench'], [8.8, 9.6, -0.5, 'chest_coffer']],
  int_weaver_silk_house: [[9.0, 5.4, -0.35, 'bookshelf'], [5.1, 6.6, 1.57, 'workbench'], [9.0, 8.6, -0.6, 'chest_coffer']],
  int_peasant_ostal: [[8.9, 5.2, -0.25, 'bookshelf'], [5.1, 9.4, 0.35, 'chest_coffer'], [9.0, 7.6, -1.57, 'study_table']],
};

interface BookPlacement { slot: 0 | 1; bookId: string; label: string; }
function resolveHouseBooks(inst: WorldInstance): BookPlacement[] {
  const a = inst.asset, r = inst.region || '', lbl = (inst.label || '').toLowerCase();
  if (a === 'bldg_parish_rectory' && r === 'montaillou') return [{ slot: 0, bookId: 'book_01_parish_register', label: 'Parish Bookshelf — Montaillou Parish Register' }];
  if (a === 'terrain_cottage' && r === 'montaillou') return [{ slot: 0, bookId: 'book_13_hearth_craft', label: 'Clergue Bookshelf — Treatise on Hearth-Craft' }];
  if (a === 'bldg_abandoned_shepherd_hut') return [{ slot: 0, bookId: 'book_02_seven_warm_stones', label: "Shepherd's Table — Seven Warm Stones Ballad" }];
  if (a === 'bldg_cheesemaker_bothy') return [{ slot: 0, bookId: 'book_15_shepherd_rubbing', label: 'Bothy Table — Charcoal Rubbing of Stone #1' }];
  if (a === 'bldg_forester_cabin') return [{ slot: 0, bookId: 'book_03_brigand_orders', label: 'Cabin Desk — Sealed Brigand Orders' }];
  if (a === 'bldg_miller_farmhouse') return [{ slot: 0, bookId: 'book_04_coven_herbal_ledger', label: 'Farmhouse Table — Coven Herbal Ledger' }];
  if (a === 'terrain_watermill') return [{ slot: 0, bookId: 'book_16_millers_harvest_log', label: "Mill Tally Desk — Miller's Harvest Log" }];
  if (a === 'bldg_weeping_river_sanctum' && r === 'river_shrine') return [{ slot: 0, bookId: 'book_05_drowned_locket', label: 'Sanctum Lectern — Drowned Locket Inscription' }];
  if (a === 'bldg_ferryman_tollhouse') return [{ slot: 0, bookId: 'book_17_ferryman_tollbook', label: "Tollhouse Desk — Ferryman's Tollbook" }];
  if (a === 'bldg_tollkeeper_cottage' && (r === 'silver_mines' || lbl.includes('assay'))) return [{ slot: 0, bookId: 'book_06_roman_quarry_tablet', label: 'Assay Table — Roman Quarry Survey Tablet' }];
  if (a === 'bldg_weeping_river_sanctum' && (r === 'sunken_abbey' || lbl.includes('abbey'))) return [{ slot: 0, bookId: 'book_08_abbey_chronicle', label: 'Scriptorium Lectern — Chronicle of Sainte-Croix' }];
  if (a === 'terrain_watchtower') return [
    { slot: 0, bookId: 'book_09_watchtower_chart', label: 'Beacon Table — Watchtower Acoustic Chart' },
    { slot: 1, bookId: 'book_21_corvin_ritual_notes', label: "Watchtower Shelf — Corvin's Ritual Notes" },
  ];
  if (a === 'bldg_valfoix_tribunal_courthouse') return [{ slot: 0, bookId: 'book_10_tribunal_dossier', label: 'Tribunal Desk — Inquisitor Tribunal Dossier' }];
  if (a === 'bldg_valfoix_chancellery') return [{ slot: 0, bookId: 'book_11_valfoix_charter', label: 'Chancellery Desk — Charter of Valfoix' }];
  if (a === 'terrain_smithy_forge') return [{ slot: 0, bookId: 'book_12_smith_treatise', label: "Forge Workbench — Master Guilhem's Smithing Treatise" }];
  if (a === 'bldg_valfoix_apothecary') return [{ slot: 0, bookId: 'book_18_apothecary_compendium', label: "Apothecary Bookshelf — Anselme's Compendium" }];
  if (a === 'terrain_tavern_inn') return [{ slot: 0, bookId: 'book_19_troubadour_songbook', label: "Tavern Table — Jaufre's Troubadour Songbook" }];
  if (a === 'bldg_valfoix_watch_barracks') return [{ slot: 0, bookId: 'book_20_arnaud_watch_log', label: "Guard Desk — Sergeant Arnaud's Watch Log" }];
  return [];
}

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

const LOOT_BY_STYLE: Record<FurnitureStyle, Array<{ itemId?: string; qty?: number; gold: number; label: string; after: string }>> = {
  larder: [
    { itemId: 'con_hearth_bread', qty: 1, gold: 8, label: 'Pantry & Provision Cupboard', after: 'Only clay crocks of coarse salt, dried thyme, and empty flour sacks remain on the oak shelves.' },
    { itemId: 'con_spiced_wine', qty: 1, gold: 10, label: 'Cellar Spice & Wine Hutch', after: 'The remaining stoppered jugs hold vinegar and tallow wax.' },
    { itemId: 'con_hearth_bread', qty: 2, gold: 6, label: 'Oak Bread & Cheese Larder', after: 'A rind of mountain ewe-cheese and a linen crumb cloth sit neatly folded inside.' },
  ],
  alchemy_table: [
    { itemId: 'mat_frost_lavender', qty: 1, gold: 10, label: 'Herb-Drying & Mortar Bench', after: 'Crushed lavender petals and mortar dust scent the warm timber tabletop.' },
    { itemId: 'con_rowan_tonic', qty: 1, gold: 12, label: 'Apothecary Distillation Table', after: 'Clean glass phials and brass balance weights stand in orderly rows.' },
    { itemId: 'mat_ironroot', qty: 1, gold: 10, label: 'Tincture & Root Workbench', after: 'Only bitter ironroot peelings and beeswax corks remain.' },
  ],
  workbench: [
    { itemId: 'thr_pitch_oil', qty: 1, gold: 14, label: 'Artisan Tool & Supply Bench', after: 'Chisels, linen twine, and wood-shavings litter the scarred worktable.' },
    { itemId: 'mat_roman_silver_ore', qty: 1, gold: 12, label: 'Craftsman’s Ingot & Fitting Bench', after: 'Tongs, iron nails, and charcoal dust rest beside the vise.' },
    { itemId: 'con_rowan_tonic', qty: 1, gold: 14, label: 'Weaver & Artisan Worktable', after: 'Spindles of undyed Pyrenean wool and bone needles sit neatly coiled.' },
  ],
  chest_coffer: [
    { itemId: 'con_rowan_tonic', qty: 1, gold: 16, label: 'Iron-Strapped Oak Coffer', after: 'Neatly folded homespun blankets and lavender sachets line the cedar bottom.' },
    { itemId: 'thr_holy_water', qty: 1, gold: 18, label: 'Family Hope-Chest', after: 'A tarnished silver baptismal spoon and linen shifts rest undisturbed inside.' },
    { itemId: 'thr_ash_chalk', qty: 1, gold: 15, label: 'Locked Household Strongbox', after: 'Only wax seals, old quit-rent receipts, and iron hinges remain.' },
    { itemId: 'thr_frost_salt', qty: 1, gold: 14, label: 'Cedar Dowry Coffer', after: 'Scented pine shavings and folded woolen cloaks fill the chest.' },
  ],
  shrine_cabinet: [
    { itemId: 'thr_holy_water', qty: 1, gold: 16, label: 'Consecrated Reliquary Ambry', after: 'Beeswax tapers burn softly beside a carved wooden Pyrenean sun-cross.' },
    { itemId: 'con_elixir_saint', qty: 1, gold: 12, label: 'Sanctuary Credence Cabinet', after: 'Linen altar cloths and bronze censers rest reverently inside.' },
  ],
  bookshelf: [{ itemId: 'con_hearth_bread', qty: 1, gold: 10, label: 'Oak Bookshelf', after: 'Rows of stitched parchment folios and parish tax rolls.' }],
  study_table: [{ itemId: 'thr_ash_chalk', qty: 1, gold: 14, label: 'Writing & Ledger Desk', after: 'Quill nibs, dried oak-gall ink, and blotter sand cover the desk.' }],
  lectern: [{ itemId: 'thr_holy_water', qty: 1, gold: 12, label: 'Carved Reading Lectern', after: 'Smoothly worn oak desk bearing Latin marginalia.' }],
};

function buildInteriorPickups(meta: InteriorMeta, inst: WorldInstance): WorldPickupData[] {
  const slots = INTERIOR_SLOTS[meta.modelAsset] ?? INTERIOR_SLOTS.int_peasant_ostal;
  const books = resolveHouseBooks(inst), bIdx = meta.buildingIndex, pickups: WorldPickupData[] = [];
  slots.forEach(([x, z, yaw, style], si) => {
    const book = books.find((b) => b.slot === si);
    const id = `int_${bIdx}_slot_${si}`;
    if (book) {
      pickups.push({
        id, zone: meta.zoneId, region: meta.parentRegion, kind: 'book', x, z, yaw, fixture: style,
        label: book.label, bookId: book.bookId,
        inspectText: `You already collected this volume from ${meta.name}. Opening it in your Parish Journal.`,
      });
      return;
    }
    const isInspectSlot = si === 0 || (si === 1 && (style === 'bookshelf' || style === 'lectern'));
    if (isInspectSlot) {
      const [loreTitle, loreBody] = HOUSE_LORE_POOL[(bIdx * 3 + si * 5) % HOUSE_LORE_POOL.length];
      pickups.push({
        id, zone: meta.zoneId, region: meta.parentRegion, kind: 'inspect', x, z, yaw, fixture: style,
        label: `${loreTitle} (${style === 'bookshelf' ? 'Bookshelf' : style === 'lectern' ? 'Lectern' : 'Table'})`,
        inspectText: loreBody, clueText: si === 0 && bIdx % 4 === 0 ? `${meta.name}: ${loreBody}` : undefined,
      });
      return;
    }
    const pool = LOOT_BY_STYLE[style] ?? LOOT_BY_STYLE.chest_coffer;
    const pick = pool[(bIdx + si * 2) % pool.length];
    pickups.push({
      id, zone: meta.zoneId, region: meta.parentRegion, kind: 'loot', x, z, yaw, fixture: style,
      label: pick.label, itemId: pick.itemId, qty: pick.qty ?? 1, gold: pick.gold, inspectText: pick.after,
    });
  });
  return pickups;
}

export function buildInteriorZoneData(zoneId: ZoneId, worldData: WorldData, extraNpcs: InteriorNpcSpec[] = []): WorldZoneData | null {
  const meta = getInteriorMeta(zoneId, worldData);
  const bInst = meta ? worldData.zones.overworld?.instances[meta.buildingIndex] : undefined;
  if (!meta || !bInst) return null;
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
  const pickups = buildInteriorPickups(meta, bInst);
  for (const pk of pickups) {
    const fx = Math.round(pk.x), fz = Math.round(pk.z);
    if (fx >= 5 && fx <= 9 && fz >= 6 && fz <= 10 && !npcTiles.has(`${fx},${fz}`)) blockedSet.add(fz * W + fx);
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
  return { id: zoneId, name: meta.name, width: W, depth: D, chunkSize: 14, waterLevel: -10, height, tileType, blockedTiles: [...blockedSet], instances, pickups };
}
