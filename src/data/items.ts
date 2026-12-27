import type { HearthBlessingId, HeroClassId, HeroState, InventoryEntry, ItemDef, ShopId } from '../core/types';

export const ITEM_REGISTRY: Record<string, ItemDef> = {
  // === WEAPONS ===
  wpn_foix_broadsword: {
    id: 'wpn_foix_broadsword',
    name: 'Foix Border Broadsword',
    slot: 'weapon',
    rarity: 'common',
    icon: '⚔️',
    atkBonus: 2,
    value: 35,
    description: 'Balanced Pyrenean steel forged at Valfoix.',
  },
  wpn_lantern_staff: {
    id: 'wpn_lantern_staff',
    name: 'Toulouse Lantern Stave',
    slot: 'weapon',
    rarity: 'uncommon',
    icon: '🪄',
    atkBonus: 3,
    value: 45,
    description: 'Oak focus topped with a brass ember-lantern that hums near ley-lines.',
  },
  wpn_yew_longbow: {
    id: 'wpn_yew_longbow',
    name: 'Pyrenean Yew Longbow',
    slot: 'weapon',
    rarity: 'common',
    icon: '🏹',
    atkBonus: 2,
    value: 38,
    description: 'Seasoned alpine yew strung with waxed linen.',
  },
  wpn_sun_monstrance: {
    id: 'wpn_sun_monstrance',
    name: 'Sainte-Croix Monstrance',
    slot: 'weapon',
    rarity: 'uncommon',
    icon: '☀️',
    atkBonus: 2,
    hpBonus: 4,
    value: 52,
    description: 'Silver reliquary radiant against shadow and blight.',
  },
  wpn_twin_dirks: {
    id: 'wpn_twin_dirks',
    name: 'Valfoix Twin Dirks',
    slot: 'weapon',
    rarity: 'common',
    icon: '🗡️',
    atkBonus: 3,
    value: 40,
    description: 'Narrow blackened blades balanced for quick thrusts.',
  },
  wpn_tempered_halberd: {
    id: 'wpn_tempered_halberd',
    name: "Guilhem's Tempered Longsword",
    slot: 'weapon',
    rarity: 'uncommon',
    icon: '⚔️',
    atkBonus: 4,
    defBonus: 1,
    value: 85,
    description: 'Master-forged Valfoix blade with etched Occitan fuller.',
  },
  wpn_recurve_horn_bow: {
    id: 'wpn_recurve_horn_bow',
    name: 'Yew Bow of the High Crag',
    slot: 'weapon',
    rarity: 'rare',
    icon: '🏹',
    atkBonus: 4,
    rangeBonus: 1,
    passiveId: 'high_crag_chill',
    passiveText: 'Shots from high ground automatically inflict Chilled (1t).',
    value: 115,
    description: 'High-tension alpine shepherd bow carved from mountain ibex horn and yew.',
  },
  wpn_ley_crystal_rod: {
    id: 'wpn_ley_crystal_rod',
    name: 'Lantern of the First Hearth',
    slot: 'weapon',
    rarity: 'relic',
    icon: '🪄',
    atkBonus: 5,
    hpBonus: 4,
    passiveId: 'lantern_hearth_heal',
    passiveText: 'Fire spells leave a warm hearth-tile healing allies +3 HP.',
    value: 195,
    description: 'Ancient hearth-glass focus burning with pre-Roman Montaillou flame.',
  },
  wpn_silver_blade: {
    id: 'wpn_silver_blade',
    name: 'Roman Silver-Vein Blade',
    slot: 'weapon',
    rarity: 'relic',
    icon: '⚔️',
    atkBonus: 6,
    passiveId: 'silver_bane',
    passiveText: 'Ignores Undead Undying Grit and deals +4 Radiant damage to Undead & Coven.',
    value: 185,
    description: 'Quenched in cold alpine snow from pure Roman mine silver.',
  },
  wpn_abbey_censer_flail: {
    id: 'wpn_abbey_censer_flail',
    name: 'Bell-Bronze Monstrance',
    slot: 'weapon',
    rarity: 'relic',
    icon: '☀️',
    atkBonus: 4,
    hpBonus: 6,
    defBonus: 1,
    passiveId: 'monstrance_echo',
    passiveText: 'Dawn Consecration gains +1 tile radius; Tolling Bell hits 2 adjacent foes.',
    value: 175,
    description: 'Consecrated bell-bronze thurible recovered from Sainte-Croix Reliquary.',
  },
  wpn_nightshade_stiletto: {
    id: 'wpn_nightshade_stiletto',
    name: "Bailiff's Shadow-Dirks",
    slot: 'weapon',
    rarity: 'rare',
    icon: '🗡️',
    atkBonus: 5,
    passiveId: 'bleed_refund_lunge',
    passiveText: 'Attacks against Bleeding foes refund 1 turn cooldown on Shadow Lunge.',
    value: 148,
    description: 'Twin razor-fluted blades favored by Valfoix border scouts.',
  },
  wpn_cathar_greatsword: {
    id: 'wpn_cathar_greatsword',
    name: 'Sword of the Seventh Hearth',
    slot: 'weapon',
    rarity: 'relic',
    icon: '🔥',
    atkBonus: 8,
    defBonus: 2,
    hpBonus: 8,
    passiveId: 'silver_bane',
    passiveText: 'Deals +4 Hearth-Fire damage to Coven & Undead and ignites critical hits.',
    value: 280,
    description: 'Ancient Pyrenean blade pulsing with warm amber hearth-light.',
  },
  wpn_penitent_censer: {
    id: 'wpn_penitent_censer',
    name: "Penitent's Warm Censer",
    slot: 'weapon',
    rarity: 'relic',
    icon: '🕯️',
    atkBonus: 5,
    hpBonus: 8,
    passiveId: 'monstrance_echo',
    passiveText: 'Moral reward for shielding Father Bernard: heals grant +2 bonus HP.',
    value: 210,
    description: 'Father Bernard’s personal brass censer, warm with forgiven ember.',
  },

  // === ARMORS ===
  arm_fluted_cuirass: {
    id: 'arm_fluted_cuirass',
    name: 'Fluted Half-Plate',
    slot: 'armor',
    rarity: 'common',
    icon: '🛡️',
    defBonus: 2,
    hpBonus: 6,
    value: 50,
    description: 'Weathered steel breastplate over mail.',
  },
  arm_indigo_mantle: {
    id: 'arm_indigo_mantle',
    name: 'Indigo Scholar Mantle',
    slot: 'armor',
    rarity: 'common',
    icon: '🧥',
    defBonus: 1,
    hpBonus: 3,
    value: 32,
    description: 'Heavy wool cloak stitched with copper sigil thread.',
  },
  arm_wolf_fur_jerkin: {
    id: 'arm_wolf_fur_jerkin',
    name: 'Wolf-Pelt Jerkin',
    slot: 'armor',
    rarity: 'common',
    icon: '🦺',
    defBonus: 1,
    hpBonus: 4,
    value: 36,
    description: 'Warm mountain leather lined with thick grey fur.',
  },
  arm_abbey_vestments: {
    id: 'arm_abbey_vestments',
    name: 'Blessed Abbey Cassock',
    slot: 'armor',
    rarity: 'uncommon',
    icon: '👘',
    defBonus: 2,
    hpBonus: 4,
    value: 48,
    description: 'Reinforced wool vestments worn by traveling monks.',
  },
  arm_shadow_leathers: {
    id: 'arm_shadow_leathers',
    name: 'Ash-Step Leathers',
    slot: 'armor',
    rarity: 'common',
    icon: '🥋',
    defBonus: 2,
    value: 42,
    description: 'Silent boiled leather dyed with chimney soot.',
  },
  arm_valfoix_brigandine: {
    id: 'arm_valfoix_brigandine',
    name: 'Valfoix Studded Brigandine',
    slot: 'armor',
    rarity: 'uncommon',
    icon: '🛡️',
    defBonus: 3,
    hpBonus: 8,
    value: 95,
    description: 'Crimson velvet lined with riveted steel plates from Master Guilhem.',
  },
  arm_silverweave_cloak: {
    id: 'arm_silverweave_cloak',
    name: 'Silver-Thread Arcane Mantle',
    slot: 'armor',
    rarity: 'rare',
    icon: '🧥',
    defBonus: 3,
    atkBonus: 2,
    hpBonus: 6,
    value: 140,
    description: 'Woven with fine Occitan silver wire that deflects hexes.',
  },
  arm_bearhide_hauberk: {
    id: 'arm_bearhide_hauberk',
    name: 'Wolf-Alpha Pelt Cloak',
    slot: 'armor',
    rarity: 'rare',
    icon: '🐻',
    defBonus: 3,
    hpBonus: 8,
    moveBonus: 1,
    passiveId: 'chill_immune',
    passiveText: 'Immune to Chilled; +1 Move on Turn 1 of every combat.',
    value: 155,
    description: 'Thick alpine fur cloak taken from the corrupted beast of the High Pass.',
  },
  arm_sentinel_plate: {
    id: 'arm_sentinel_plate',
    name: 'Château Castellan Plate',
    slot: 'armor',
    rarity: 'relic',
    icon: '🏰',
    defBonus: 5,
    hpBonus: 16,
    value: 240,
    description: 'Heirloom armor of Montaillou’s ancient mountain watch.',
  },

  // === RELICS / CHARMS ===
  rel_shepherd_charm: {
    id: 'rel_shepherd_charm',
    name: 'Carved Rowan Shepherd Charm',
    slot: 'relic',
    rarity: 'uncommon',
    icon: '🪵',
    defBonus: 2,
    hpBonus: 6,
    value: 75,
    description: 'Old Pyrenean ward against winter spirits and wolves.',
  },
  rel_locket_drowned: {
    id: 'rel_locket_drowned',
    name: "Drowned Penitent's Locket",
    slot: 'relic',
    rarity: 'rare',
    icon: '💧',
    defBonus: 2,
    atkBonus: 2,
    hpBonus: 6,
    value: 115,
    description: 'Cool silver reliquary recovered at the Weeping River Sanctum.',
  },
  rel_abbey_rosary: {
    id: 'rel_abbey_rosary',
    name: "Abbey Martyr's Rosary",
    slot: 'relic',
    rarity: 'rare',
    icon: '📿',
    atkBonus: 2,
    defBonus: 2,
    hpBonus: 8,
    passiveId: 'martyr_rosary',
    passiveText: 'First time dropping below 25% HP per combat, auto-gain Guarded & heal 12 HP.',
    value: 145,
    description: 'Cast from the melted bell of Sainte-Croix.',
  },
  rel_corvin_astrolabe: {
    id: 'rel_corvin_astrolabe',
    name: "Corvin's Acoustic Astrolabe",
    slot: 'relic',
    rarity: 'relic',
    icon: '🧭',
    atkBonus: 5,
    defBonus: 2,
    passiveId: 'corvin_astrolabe',
    passiveText: 'Once per combat, first skill costs zero cooldown and gains +2 Range.',
    value: 220,
    description: 'Seven-pointed brass instrument resonating with all seven Hearth-Stones.',
  },
  rel_hearth_crown: {
    id: 'rel_hearth_crown',
    name: 'Ember Crown of Montaillou',
    slot: 'relic',
    rarity: 'relic',
    icon: '🔥',
    atkBonus: 6,
    defBonus: 4,
    hpBonus: 14,
    passiveId: 'ember_crown',
    passiveText: 'Party starts every combat blessed with Warm Hearth (+3 ATK for 2 rounds).',
    value: 350,
    description: 'Cleansed warmth of Montaillou, reclaimed from the Hollow Shepherd.',
  },

  // === RINGS / SEALS (4th Equipment Slot!) ===
  ring_soot_sparks: {
    id: 'ring_soot_sparks',
    name: 'Ring of Soot & Sparks',
    slot: 'ring',
    rarity: 'rare',
    icon: '💍',
    atkBonus: 1,
    passiveId: 'shove_burn',
    passiveText: 'Shove deals 4 fire damage and inflicts Burning (primes Leyline Nova!).',
    value: 120,
    description: 'Blacksmith’s iron band inset with flint and Pyrenean ember-quartz.',
  },
  ring_karst_signet: {
    id: 'ring_karst_signet',
    name: 'Karst Silver Signet',
    slot: 'ring',
    rarity: 'uncommon',
    icon: '💍',
    defBonus: 1,
    hpBonus: 5,
    value: 80,
    description: 'Roman-era silver band mined beneath the Ariège cliffs.',
  },
  ring_warm_ash: {
    id: 'ring_warm_ash',
    name: 'Ring of Warm Ash',
    slot: 'ring',
    rarity: 'rare',
    icon: '💍',
    atkBonus: 2,
    hpBonus: 6,
    passiveId: 'warm_ash_regen',
    passiveText: 'Heal +2 HP at the start of each combat round while Bloodied or Last Stand.',
    value: 130,
    description: 'Forged from hearth-cinders sealed inside hammered copper.',
  },
  ring_inquisitor_seal: {
    id: 'ring_inquisitor_seal',
    name: "Inquisitor's Silver Seal",
    slot: 'ring',
    rarity: 'relic',
    icon: '💍',
    atkBonus: 3,
    defBonus: 2,
    hpBonus: 6,
    passiveId: 'silver_bane',
    passiveText: 'Moral reward from Inquisitor Matthieu: +4 Radiant damage to Coven & Undead.',
    value: 180,
    description: 'Heavy tribunal signet stamped with seven flames.',
  },
  ring_smuggler_band: {
    id: 'ring_smuggler_band',
    name: "Reynaud's Smuggler Signet",
    slot: 'ring',
    rarity: 'rare',
    icon: '💍',
    atkBonus: 2,
    moveBonus: 1,
    value: 140,
    description: 'Awarded for sparing Captain Reynaud; grants +1 Move and agile flanking.',
  },

  // === PROVISIONS & TONICS (Consumables) ===
  con_hearth_bread: {
    id: 'con_hearth_bread',
    name: 'Warm Rye Loaf & Cheese',
    slot: 'consumable',
    rarity: 'common',
    icon: '🍞',
    healHp: 16,
    value: 10,
    description: 'Restores 16 HP to the selected hero.',
  },
  con_rowan_tonic: {
    id: 'con_rowan_tonic',
    name: "Beatrice's Rowan & Honey Tonic",
    slot: 'consumable',
    rarity: 'uncommon',
    icon: '🧪',
    healHp: 28,
    cureBleed: true,
    value: 24,
    description: 'Restores 28 HP and cures Bleeding immediately.',
  },
  con_spiced_wine: {
    id: 'con_spiced_wine',
    name: "Gaston's Spiced Mulled Wine",
    slot: 'consumable',
    rarity: 'uncommon',
    icon: '🍷',
    healHp: 12,
    buffAtk: 3,
    buffMove: 1,
    value: 30,
    description: 'Restores 12 HP and grants +3 Attack & +1 Move for 3 combat turns!',
  },
  con_elixir_saint: {
    id: 'con_elixir_saint',
    name: "Anselme's Purifying Elixir",
    slot: 'consumable',
    rarity: 'rare',
    icon: '✨',
    healHp: 32,
    cleanseAll: true,
    value: 45,
    description: 'Restores 32 HP and cleanses ALL negative statuses (Hexed, Burning, Chilled, Bleeding).',
  },

  // === TACTICAL THROWABLES (Range 5 in Combat!) ===
  thr_pitch_oil: {
    id: 'thr_pitch_oil',
    name: 'Pitch Oil Flask',
    slot: 'throwable',
    rarity: 'common',
    icon: '🛢️',
    throwKind: 'oil',
    value: 18,
    description: 'Throw (Rng 5): Coats a 2×2 patch in slippery oil (-2 Move). Any Fire spell ignites the entire patch!',
  },
  thr_holy_water: {
    id: 'thr_holy_water',
    name: 'Vial of Sainte-Croix Holy Water',
    slot: 'throwable',
    rarity: 'uncommon',
    icon: '💧',
    throwKind: 'holy_water',
    value: 28,
    description: 'Throw (Rng 5): Radiant splash (12 dmg vs Undead/Coven, cleanses Hexed, strips Undying Grit).',
  },
  thr_frost_salt: {
    id: 'thr_frost_salt',
    name: 'Alpine Frost-Salt Bomb',
    slot: 'throwable',
    rarity: 'uncommon',
    icon: '❄️',
    throwKind: 'frost_salt',
    value: 24,
    description: 'Throw (Rng 5): Chills all foes in a 2-tile radius (primes Knight Shatter Cleave!).',
  },
  thr_ash_chalk: {
    id: 'thr_ash_chalk',
    name: "Smuggler's Ash-Chalk Bomb",
    slot: 'throwable',
    rarity: 'uncommon',
    icon: '💨',
    throwKind: 'ash_chalk',
    value: 22,
    description: 'Throw (Rng 5): Drops a LoS-blocking smoke cloud for 2 turns for a clutch rescue or Rogue ambush.',
  },

  // === FORGING & HERBAL MATERIALS ===
  mat_roman_silver_ore: {
    id: 'mat_roman_silver_ore',
    name: 'Roman Silver Ore',
    slot: 'material',
    rarity: 'rare',
    icon: '⛏️',
    value: 35,
    description: 'Pure argentite vein mined from the Old Roman Silver Mines. Used for +2 Silver-Inlaid Tempering.',
  },
  mat_black_hearth_ember: {
    id: 'mat_black_hearth_ember',
    name: 'Black Hearth Ember',
    slot: 'material',
    rarity: 'relic',
    icon: '🔥',
    value: 80,
    description: 'Purified core cinder from cleansed Hearth-Stones or bosses. Used for +3 Hearth-Blessed Tempering.',
  },
  mat_frost_lavender: {
    id: 'mat_frost_lavender',
    name: 'Pyrenean Frost-Lavender',
    slot: 'material',
    rarity: 'uncommon',
    icon: '🌿',
    value: 14,
    description: 'High-altitude healing herb prized by Beatrice and Master Anselme for brewing tonics.',
  },
  mat_ironroot: {
    id: 'mat_ironroot',
    name: 'Alpine Ironroot',
    slot: 'material',
    rarity: 'uncommon',
    icon: '🌱',
    value: 16,
    description: 'Tough bitter mountain root used in Purifying Elixirs and Frost-Salt alchemy.',
  },

  // === QUEST ITEMS ===
  qst_parish_pass: {
    id: 'qst_parish_pass',
    name: 'Montaillou Parish Safe-Conduct',
    slot: 'quest',
    rarity: 'uncommon',
    icon: '📜',
    value: 0,
    description: 'Wax-sealed parchment signed by Father Bernard Clergue for the Valfoix gate.',
  },
  qst_parish_key: {
    id: 'qst_parish_key',
    name: 'Tarnished Silver Parish Key',
    slot: 'quest',
    rarity: 'rare',
    icon: '🗝️',
    value: 0,
    description: 'Found wedged in Hearth-Stone #1; fits the Château crypt grate.',
  },
  qst_smuggler_key: {
    id: 'qst_smuggler_key',
    name: "Reynaud's Smuggler Vault Key",
    slot: 'quest',
    rarity: 'rare',
    icon: '🔑',
    value: 0,
    description: 'Brass key to a hidden smuggler cache beneath Valfoix.',
  },
  qst_gaston_cask: {
    id: 'qst_gaston_cask',
    name: "Gaston's Spiced Wine Cask",
    slot: 'quest',
    rarity: 'uncommon',
    icon: '🛢️',
    value: 0,
    description: 'Intact oak barrel of Valfoix mulled claret recovered from the Crossroads brigands.',
  },
};

export interface ShopDef {
  id: ShopId;
  name: string;
  keeper: string;
  location: string;
  greeting: string;
  stock: string[];
  hasForge?: boolean;
  hasBrewing?: boolean;
  hasFeast?: boolean;
  hasBulkSell?: boolean;
}

export const SHOP_REGISTRY: Record<ShopId, ShopDef> = {
  blacksmith: {
    id: 'blacksmith',
    name: "Master Guilhem's Forge & Armory",
    keeper: 'Master Guilhem',
    location: 'Valfoix NE Quarter',
    greeting: 'Fine Pyrenean steel, silver-quenched blades, and 3-tier tempering. Bring Roman Silver Ore for +2 Silver-Inlaid work!',
    stock: [
      'wpn_tempered_halberd',
      'wpn_recurve_horn_bow',
      'wpn_silver_blade',
      'wpn_nightshade_stiletto',
      'arm_valfoix_brigandine',
      'arm_bearhide_hauberk',
      'arm_sentinel_plate',
      'ring_karst_signet',
    ],
    hasForge: true,
  },
  apothecary: {
    id: 'apothecary',
    name: "Anselme's Apothecary & Alchemy",
    keeper: 'Master Anselme',
    location: 'Valfoix SW Quarter',
    greeting: 'Tinctures, tactical throwable flasks, and silver-woven wards—or bring mountain herbs to brew fresh elixirs.',
    stock: [
      'con_rowan_tonic',
      'con_elixir_saint',
      'thr_pitch_oil',
      'thr_holy_water',
      'thr_frost_salt',
      'thr_ash_chalk',
      'wpn_ley_crystal_rod',
      'arm_silverweave_cloak',
      'ring_warm_ash',
    ],
    hasBrewing: true,
  },
  herbalist: {
    id: 'herbalist',
    name: "Beatrice's Mountain Herbary",
    keeper: 'Beatrice de Planissoles',
    location: 'Montaillou Village',
    greeting: 'Take rowan tonic and frost-salt before descending the switchbacks—and bring me Frost-Lavender & Ironroot!',
    stock: [
      'con_hearth_bread',
      'con_rowan_tonic',
      'thr_pitch_oil',
      'thr_frost_salt',
      'rel_shepherd_charm',
    ],
    hasBrewing: true,
  },
  tavern: {
    id: 'tavern',
    name: 'The Golden Fleece Tavern & Kitchen',
    keeper: 'Gaston of Valfoix',
    location: 'Valfoix NW Square',
    greeting: 'Sit by the hearth for a hot Pyrenean Hearth-Feast (+6 Max HP & +1 ATK!) or stock up on mulled claret!',
    stock: [
      'con_hearth_bread',
      'con_spiced_wine',
      'con_rowan_tonic',
      'thr_pitch_oil',
      'arm_wolf_fur_jerkin',
    ],
    hasFeast: true,
  },
  peddler: {
    id: 'peddler',
    name: "Bertran's Mountain Caravan",
    keeper: 'Bertran the Peddler',
    location: 'Switchback Road & Market',
    greeting: 'Rare rings, road relics, and quick coin for any surplus gear weighing down your pack!',
    stock: [
      'ring_soot_sparks',
      'ring_warm_ash',
      'ring_karst_signet',
      'thr_ash_chalk',
      'thr_holy_water',
      'wpn_tempered_halberd',
      'rel_shepherd_charm',
    ],
    hasBulkSell: true,
  },
};

export interface BrewRecipe {
  id: string;
  resultItemId: string;
  qty: number;
  goldCost: number;
  materials: Array<{ itemId: string; qty: number }>;
}

export const BREW_RECIPES: BrewRecipe[] = [
  {
    id: 'brew_rowan_tonic',
    resultItemId: 'con_rowan_tonic',
    qty: 2,
    goldCost: 12,
    materials: [{ itemId: 'mat_frost_lavender', qty: 1 }],
  },
  {
    id: 'brew_purifying_elixir',
    resultItemId: 'con_elixir_saint',
    qty: 1,
    goldCost: 20,
    materials: [
      { itemId: 'mat_frost_lavender', qty: 1 },
      { itemId: 'mat_ironroot', qty: 1 },
    ],
  },
  {
    id: 'brew_frost_salt',
    resultItemId: 'thr_frost_salt',
    qty: 2,
    goldCost: 15,
    materials: [{ itemId: 'mat_ironroot', qty: 1 }],
  },
  {
    id: 'brew_holy_water',
    resultItemId: 'thr_holy_water',
    qty: 2,
    goldCost: 18,
    materials: [{ itemId: 'mat_frost_lavender', qty: 1 }],
  },
];

export interface HearthBlessingOption {
  id: HearthBlessingId;
  icon: string;
  name: string;
  effect: string;
}

export const HEARTH_BLESSING_CHOICES: Record<number, { regionName: string; options: [HearthBlessingOption, HearthBlessingOption] }> = {
  1: {
    regionName: 'High Shepherd Passes (Hearth #1)',
    options: [
      { id: 'surefooted', icon: '🏔️', name: 'Surefooted', effect: '+1 Move on Turn 1 of every combat for all heroes.' },
      { id: 'hunters_blood', icon: '🐺', name: "Hunter's Blood", effect: '+3 bonus damage against Beasts (Wolves, Boars, Bears).' },
    ],
  },
  2: {
    regionName: 'Whispering Pine Crossroads (Hearth #2)',
    options: [
      { id: 'hearth_spark', icon: '🔥', name: 'Hearth-Spark', effect: '+2 bonus damage on all Fire & Radiant abilities.' },
      { id: 'trail_craft', icon: '🌲', name: 'Trail-Craft', effect: 'Resting at Camp brews +1 free Rowan & Honey Tonic.' },
    ],
  },
  3: {
    regionName: 'Golden Wheat Farms (Hearth #3)',
    options: [
      { id: 'harvest_vigor', icon: '🌾', name: 'Harvest Vigor', effect: '+8 permanent Max HP to every hero in your company.' },
      { id: 'iron_reap', icon: '🛡️', name: 'Iron Reap', effect: '+1 permanent Defense to every hero in your company.' },
    ],
  },
  4: {
    regionName: 'Weeping River Shrine (Hearth #4)',
    options: [
      { id: 'clear_waters', icon: '💧', name: 'Clear Waters', effect: 'Party ignores Chilled and Oil movement slows.' },
      { id: 'winters_edge', icon: '❄️', name: "Winter's Edge", effect: '+2 bonus damage against Chilled or Bleeding foes.' },
    ],
  },
  5: {
    regionName: 'Old Roman Silver Mines (Hearth #5)',
    options: [
      { id: 'silver_tempered', icon: '⛏️', name: 'Silver-Tempered', effect: '+2 Armor Penetration (bonus damage) on all attacks.' },
      { id: 'prospectors_eye', icon: '💰', name: "Prospector's Eye", effect: '+35% Silver Deniers earned from fights and chests.' },
    ],
  },
  6: {
    regionName: 'Sunken Abbey of Sainte-Croix (Hearth #6)',
    options: [
      { id: 'benediction', icon: '☀️', name: 'Benediction', effect: '+25% Healing received from all spells and tonics.' },
      { id: 'unshaken', icon: '🔔', name: 'Unshaken', effect: 'Party becomes immune to Hexed and cooldown drain.' },
    ],
  },
  7: {
    regionName: 'Watchtower Ridge (Hearth #7)',
    options: [
      { id: 'beacons_fury', icon: '⚡', name: "Beacon's Fury", effect: 'All abilities start with -1 Cooldown (minimum 0) in the Crypt!' },
      { id: 'warm_hearth_aura', icon: '🔥', name: 'Seventh Flame', effect: 'All heroes regenerate +3 HP at the start of every combat round.' },
    ],
  },
};

// Curated chest loot aligned with exact story_data.json book IDs!
export const REGION_CHEST_LOOT: Record<string, { itemId: string; gold: number; bookId?: string; bonusMat?: string }> = {
  shepherd_passes: { itemId: 'wpn_recurve_horn_bow', gold: 45, bookId: 'book_02_seven_warm_stones', bonusMat: 'mat_frost_lavender' },
  pine_crossroads: { itemId: 'ring_soot_sparks', gold: 52, bookId: 'book_03_brigand_orders' },
  wheat_farms: { itemId: 'arm_valfoix_brigandine', gold: 48, bookId: 'book_16_millers_harvest_log' },
  river_shrine: { itemId: 'rel_locket_drowned', gold: 58, bookId: 'book_05_drowned_locket' },
  sunken_abbey: { itemId: 'wpn_abbey_censer_flail', gold: 75, bookId: 'book_08_abbey_chronicle' },
  silver_mines: { itemId: 'ring_karst_signet', gold: 65, bookId: 'book_06_roman_quarry_tablet', bonusMat: 'mat_roman_silver_ore' },
  watchtower_ridge: { itemId: 'arm_sentinel_plate', gold: 90, bookId: 'book_21_corvin_ritual_notes', bonusMat: 'mat_black_hearth_ember' },
  dungeon_mines: { itemId: 'wpn_silver_blade', gold: 95, bookId: 'book_07_miner_confession', bonusMat: 'mat_roman_silver_ore' },
  dungeon_crypt: { itemId: 'wpn_cathar_greatsword', gold: 140, bookId: 'book_14_bernards_confession', bonusMat: 'mat_black_hearth_ember' },
};

// Realistic medieval RPG item weights (in pounds / lb) for Equipment Load & Satchel Weight
export const ITEM_WEIGHTS: Record<string, number> = {
  // Weapons
  wpn_foix_broadsword: 4.5,
  wpn_lantern_staff: 3.5,
  wpn_yew_longbow: 2.5,
  wpn_sun_monstrance: 3.0,
  wpn_twin_dirks: 2.0,
  wpn_tempered_halberd: 5.0,
  wpn_recurve_horn_bow: 2.8,
  wpn_ley_crystal_rod: 3.2,
  wpn_silver_blade: 4.2,
  wpn_abbey_censer_flail: 4.8,
  wpn_nightshade_stiletto: 1.8,
  wpn_cathar_greatsword: 6.5,
  wpn_penitent_censer: 3.5,
  // Armors
  arm_fluted_cuirass: 24.0,
  arm_indigo_mantle: 4.5,
  arm_wolf_fur_jerkin: 9.5,
  arm_abbey_vestments: 6.5,
  arm_shadow_leathers: 8.0,
  arm_valfoix_brigandine: 17.5,
  arm_silverweave_cloak: 5.0,
  arm_bearhide_hauberk: 12.0,
  arm_sentinel_plate: 29.0,
  // Relics
  rel_shepherd_charm: 0.4,
  rel_locket_drowned: 0.5,
  rel_abbey_rosary: 0.8,
  rel_corvin_astrolabe: 1.8,
  rel_hearth_crown: 1.6,
  // Rings
  ring_soot_sparks: 0.2,
  ring_karst_signet: 0.2,
  ring_warm_ash: 0.2,
  ring_inquisitor_seal: 0.2,
  ring_smuggler_band: 0.1,
  // Consumables
  con_hearth_bread: 0.8,
  con_rowan_tonic: 0.6,
  con_spiced_wine: 1.2,
  con_elixir_saint: 0.5,
  // Throwables
  thr_pitch_oil: 1.0,
  thr_holy_water: 0.7,
  thr_frost_salt: 1.1,
  thr_ash_chalk: 0.6,
  // Materials
  mat_roman_silver_ore: 2.5,
  mat_black_hearth_ember: 1.5,
  mat_frost_lavender: 0.2,
  mat_ironroot: 0.4,
  // Quest
  qst_parish_pass: 0.1,
  qst_parish_key: 0.3,
  qst_smuggler_key: 0.4,
  qst_gaston_cask: 8.0,
};

export const HERO_EQUIP_CAPACITY: Record<HeroClassId, number> = {
  knight: 45,
  cleric: 36,
  ranger: 34,
  rogue: 28,
  mage: 26,
};

export function getItemImagePath(itemId: string): string {
  return `./textures/items/${itemId}.png`;
}

export function getItemWeight(itemId: string): number {
  return ITEM_WEIGHTS[itemId] ?? 1.0;
}

// Hydrate every registry item with its illustrated image path and RPG weight
for (const [id, item] of Object.entries(ITEM_REGISTRY)) {
  item.image = getItemImagePath(id);
  item.weight = getItemWeight(id);
}

export interface HeroEquipLoadInfo {
  current: number;
  max: number;
  pct: number;
  tier: 'Light' | 'Balanced' | 'Heavy';
  color: string;
}

export function computeHeroEquipLoad(hero: HeroState): HeroEquipLoadInfo {
  const max = HERO_EQUIP_CAPACITY[hero.classId] ?? 32;
  const ids = [hero.weaponId, hero.armorId, hero.relicId, hero.ringId].filter(
    (x): x is string => Boolean(x)
  );
  const current = Math.round(ids.reduce((acc, id) => acc + getItemWeight(id), 0) * 10) / 10;
  const pct = Math.min(100, Math.round((current / max) * 100));
  const tier: HeroEquipLoadInfo['tier'] =
    pct <= 45 ? 'Light' : pct <= 78 ? 'Balanced' : 'Heavy';
  const color = tier === 'Light' ? '#34d399' : tier === 'Balanced' ? '#f59e0b' : '#f87171';
  return { current, max, pct, tier, color };
}

export function computePartyPackWeight(inventory: InventoryEntry[]): number {
  const total = inventory.reduce((sum, entry) => sum + getItemWeight(entry.itemId) * entry.qty, 0);
  return Math.round(total * 10) / 10;
}
