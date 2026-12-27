import type { HeroClassId, HeroState } from '../core/types';
import type { CharAssetBundle } from './charAssets';
import {
  BipedActor,
  type BipedPresetConfig,
  type CharacterActorHandle,
  type PaletteColors,
  QuadrupedActor,
  type QuadrupedPresetConfig,
  SpectralWraithActor,
  WingedGargoyleActor,
} from './characterActor';
import type { OutfitEquipment } from './outfitBuilder';

// ─── Armor Visual Presets (live RPG paper-doll gear swaps!) ──────────────

interface ArmorStyleOverride {
  bodyType: string;
  legsType?: string;
  feetType?: string;
  cloakType?: string;
  overType?: string;
  customHead?: string;
  colors: Partial<PaletteColors>;
}

const ARMOR_STYLE_MAP: Record<string, ArmorStyleOverride> = {
  arm_fluted_cuirass: {
    bodyType: 'lightplate',
    legsType: 'heavygreaves',
    feetType: 'sabatons',
    overType: 'tabard',
    customHead: 'knight_helm',
    colors: { body: [0.68, 0.72, 0.78], metal: [0.74, 0.78, 0.84], trim: [0.68, 0.15, 0.16], cloak: [0.62, 0.14, 0.16], brass: [0.82, 0.64, 0.24] },
  },
  arm_sentinel_plate: {
    bodyType: 'heavyplate',
    legsType: 'heavygreaves',
    feetType: 'sabatons',
    cloakType: 'noblecloak',
    overType: 'surcoat',
    customHead: 'sentinel_helm',
    colors: { body: [0.76, 0.79, 0.85], metal: [0.82, 0.85, 0.90], trim: [0.74, 0.16, 0.18], cloak: [0.64, 0.12, 0.16], cloak2: [0.86, 0.68, 0.22], brass: [0.90, 0.72, 0.24] },
  },
  arm_valfoix_brigandine: {
    bodyType: 'brigandine',
    legsType: 'lightgreaves',
    feetType: 'boots',
    cloakType: 'woolcloak',
    colors: { body: [0.54, 0.16, 0.18], metal: [0.72, 0.74, 0.78], legs: [0.22, 0.19, 0.18], cloak: [0.36, 0.14, 0.16] },
  },
  arm_indigo_mantle: {
    bodyType: 'robe',
    feetType: 'boots',
    cloakType: 'hoodedcloak',
    colors: { body: [0.16, 0.22, 0.48], hood: [0.15, 0.20, 0.45], cloak: [0.14, 0.19, 0.44], cloak2: [0.78, 0.58, 0.24], trim: [0.76, 0.56, 0.24] },
  },
  arm_silverweave_cloak: {
    bodyType: 'robe',
    feetType: 'boots',
    cloakType: 'silkcloak',
    colors: { body: [0.22, 0.30, 0.56], hood: [0.24, 0.34, 0.60], cloak: [0.26, 0.36, 0.62], cloak2: [0.80, 0.86, 0.94], trim: [0.82, 0.86, 0.92] },
  },
  arm_wolf_fur_jerkin: {
    bodyType: 'jerkin',
    feetType: 'ridingboots',
    cloakType: 'furcloak',
    colors: { body: [0.36, 0.27, 0.17], arms: [0.22, 0.34, 0.20], fore: [0.34, 0.24, 0.15], legs: [0.24, 0.30, 0.19], cloak: [0.24, 0.34, 0.20], cloak2: [0.46, 0.41, 0.35], feet: [0.32, 0.21, 0.13] },
  },
  arm_bearhide_hauberk: {
    bodyType: 'gambeson',
    feetType: 'ridingboots',
    cloakType: 'furcloak',
    colors: { body: [0.34, 0.23, 0.15], arms: [0.28, 0.20, 0.14], legs: [0.25, 0.20, 0.16], cloak: [0.30, 0.21, 0.14], cloak2: [0.54, 0.44, 0.34], feet: [0.26, 0.17, 0.11] },
  },
  arm_abbey_vestments: {
    bodyType: 'robe',
    feetType: 'boots',
    overType: 'tabard',
    colors: { body: [0.20, 0.18, 0.22], trim: [0.84, 0.66, 0.24], hood: [0.22, 0.19, 0.24], brass: [0.88, 0.70, 0.26], feet: [0.24, 0.17, 0.12] },
  },
  arm_shadow_leathers: {
    bodyType: 'jerkin',
    feetType: 'boots',
    cloakType: 'oilcloak',
    colors: { body: [0.18, 0.19, 0.23], arms: [0.16, 0.17, 0.21], fore: [0.15, 0.14, 0.16], legs: [0.15, 0.16, 0.20], hood: [0.17, 0.18, 0.22], cloak: [0.16, 0.16, 0.20], trim: [0.58, 0.16, 0.24] },
  },
};

export function resolveHeroPreset(
  classId: HeroClassId,
  hero?: Partial<HeroState>,
  temperedLevels?: Record<string, number>
): BipedPresetConfig {
  const base: Record<HeroClassId, BipedPresetConfig> = {
    knight: {
      scale: 1.03,
      look: { sex: 'm', build: 'average', hair: 'short', beard: 'short' },
      eq: { body: { t: 'lightplate' }, legs: { t: 'heavygreaves' }, feet: { t: 'sabatons' }, over: { t: 'tabard' } },
      colors: { skin: [0.87, 0.69, 0.56], hair: [0.26, 0.18, 0.12], body: [0.70, 0.74, 0.80], metal: [0.74, 0.78, 0.84], trim: [0.72, 0.15, 0.16], brass: [0.84, 0.66, 0.24] },
      weaponId: 'wpn_foix_broadsword',
      shield: true,
      scabbard: true,
      customHead: 'knight_helm',
    },
    mage: {
      scale: 0.98,
      look: { sex: 'f', build: 'slim', hair: 'long' },
      eq: { body: { t: 'robe' }, feet: { t: 'boots' }, head: { t: 'hood' }, cloak: { t: 'hoodedcloak' } },
      colors: { skin: [0.90, 0.74, 0.62], hair: [0.22, 0.14, 0.10], body: [0.16, 0.22, 0.48], hood: [0.15, 0.20, 0.45], cloak: [0.14, 0.19, 0.44], cloak2: [0.80, 0.60, 0.24], trim: [0.78, 0.58, 0.24] },
      weaponId: 'wpn_lantern_staff',
    },
    ranger: {
      scale: 1.0,
      look: { sex: 'm', build: 'average', hair: 'long', beard: 'full' },
      eq: { body: { t: 'jerkin' }, feet: { t: 'ridingboots' }, cloak: { t: 'furcloak' } },
      colors: { skin: [0.84, 0.66, 0.52], hair: [0.30, 0.20, 0.12], body: [0.36, 0.27, 0.17], arms: [0.22, 0.34, 0.20], fore: [0.34, 0.24, 0.15], legs: [0.24, 0.30, 0.19], cloak: [0.24, 0.34, 0.20], cloak2: [0.48, 0.42, 0.35], feet: [0.32, 0.21, 0.13] },
      weaponId: 'wpn_yew_longbow',
      quiver: true,
    },
    cleric: {
      scale: 1.0,
      look: { sex: 'm', build: 'average', hair: 'tonsure', beard: 'none' },
      eq: { body: { t: 'robe' }, feet: { t: 'boots' }, over: { t: 'tabard' } },
      colors: { skin: [0.88, 0.72, 0.60], hair: [0.32, 0.24, 0.17], body: [0.20, 0.18, 0.22], trim: [0.84, 0.66, 0.24], brass: [0.88, 0.70, 0.26] },
      weaponId: 'wpn_sun_monstrance',
    },
    rogue: {
      scale: 0.96,
      look: { sex: 'f', build: 'slim', hair: 'ponytail' },
      eq: { body: { t: 'jerkin' }, feet: { t: 'boots' }, head: { t: 'hood' }, cloak: { t: 'oilcloak' } },
      colors: { skin: [0.88, 0.72, 0.59], hair: [0.16, 0.12, 0.11], body: [0.18, 0.19, 0.23], hood: [0.17, 0.18, 0.22], cloak: [0.16, 0.16, 0.20], legs: [0.15, 0.16, 0.20], trim: [0.58, 0.16, 0.24] },
      weaponId: 'wpn_twin_dirks',
      isRogue: true,
    },
  };

  const preset = structuredClone(base[classId] ?? base.knight);
  if (hero?.weaponId) {
    preset.weaponId = hero.weaponId;
    preset.quiver = hero.weaponId.includes('bow');
    preset.scabbard = hero.weaponId.includes('sword') || hero.weaponId.includes('blade');
  }
  if (hero?.armorId && ARMOR_STYLE_MAP[hero.armorId]) {
    const ov = ARMOR_STYLE_MAP[hero.armorId];
    const nextEq: OutfitEquipment = { ...preset.eq, body: { t: ov.bodyType } };
    if (ov.legsType) nextEq.legs = { t: ov.legsType };
    else delete nextEq.legs;
    if (ov.feetType) nextEq.feet = { t: ov.feetType };
    if (ov.cloakType) nextEq.cloak = { t: ov.cloakType };
    else if (classId !== 'mage' && classId !== 'ranger') delete nextEq.cloak;
    if (ov.overType) nextEq.over = { t: ov.overType };
    else delete nextEq.over;
    preset.eq = nextEq;
    preset.colors = { ...preset.colors, ...ov.colors };
    if (ov.customHead && classId === 'knight') preset.customHead = ov.customHead;
  }
  if (hero?.relicId) preset.relicId = hero.relicId;
  if (hero?.weaponId && temperedLevels) {
    preset.temperLevel = temperedLevels[hero.weaponId] ?? 0;
  }
  return preset;
}

// ─── All 14 Enemies & Bosses + 11 Town NPC Archetypes ────────────────────

const QUADRUPED_PRESETS: Record<string, QuadrupedPresetConfig> = {
  enemy_dire_wolf: { kind: 'wolf', scale: 0.96, main: [0.34, 0.33, 0.36], dark: [0.14, 0.14, 0.16], light: [0.68, 0.66, 0.64], eye: [0.95, 0.68, 0.12] },
  enemy_wild_boar: { kind: 'boar', scale: 0.94, main: [0.30, 0.21, 0.16], dark: [0.14, 0.10, 0.08], light: [0.46, 0.36, 0.28] },
  enemy_mountain_bear: { kind: 'bear', scale: 1.12, main: [0.30, 0.20, 0.14], dark: [0.12, 0.08, 0.06], light: [0.48, 0.36, 0.25], eye: [0.90, 0.32, 0.14], canRear: true },
  npc_sheep_flock: { kind: 'sheep', scale: 0.88, main: [0.92, 0.90, 0.84], dark: [0.18, 0.16, 0.15], light: [0.96, 0.94, 0.90] },
};

const BIPED_ENTITY_PRESETS: Record<string, BipedPresetConfig> = {
  // === HUMANOID ENEMIES & BOSSES ===
  enemy_brigand: {
    scale: 1.0,
    look: { sex: 'm', build: 'average', hair: 'crop', beard: 'short' },
    eq: { body: { t: 'brigandine' }, feet: { t: 'boots' } },
    colors: { skin: [0.80, 0.62, 0.48], body: [0.38, 0.24, 0.17], legs: [0.22, 0.20, 0.18], metal: [0.52, 0.54, 0.58] },
    weaponId: 'wpn_foix_broadsword',
    customHead: 'kettle_helm',
  },
  enemy_brigand_archer: {
    scale: 0.98,
    look: { sex: 'm', build: 'slim', hair: 'crop', beard: 'goatee' },
    eq: { body: { t: 'jerkin' }, feet: { t: 'boots' }, head: { t: 'hood' } },
    colors: { skin: [0.82, 0.64, 0.50], body: [0.32, 0.26, 0.18], hood: [0.26, 0.22, 0.17], legs: [0.20, 0.18, 0.16] },
    weaponId: 'enemy_crossbow',
  },
  enemy_coven_acolyte: {
    scale: 0.98,
    look: { sex: 'm', build: 'slim', hair: 'crop' },
    eq: { body: { t: 'robe' }, feet: { t: 'boots' }, head: { t: 'hood' } },
    colors: { skin: [0.78, 0.66, 0.58], body: [0.22, 0.14, 0.28], hood: [0.20, 0.12, 0.26], trim: [0.64, 0.24, 0.72] },
    weaponId: 'enemy_torch',
  },
  enemy_coven_witch: {
    scale: 1.02,
    look: { sex: 'f', build: 'slim', hair: 'wild' },
    eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'hoodedcloak' } },
    colors: { skin: [0.76, 0.72, 0.68], hair: [0.16, 0.14, 0.18], body: [0.20, 0.14, 0.24], cloak: [0.18, 0.12, 0.22], cloak2: [0.58, 0.26, 0.68] },
    weaponId: 'enemy_warlock_staff',
    customHead: 'witch_antlers',
  },
  enemy_skeletal_miner: {
    scale: 1.0,
    look: { kind: 'skeleton' },
    eq: { body: { t: 'ragtunic' }, feet: { t: 'boots' } },
    colors: { skin: [0.84, 0.80, 0.72], body: [0.32, 0.28, 0.24], leather: [0.28, 0.20, 0.14], eye: [0.35, 0.88, 1.0] },
    weaponId: 'enemy_pickaxe',
    customHead: 'kettle_helm',
  },
  enemy_crypt_ghoul: {
    scale: 1.02,
    look: { kind: 'goblin' },
    eq: { body: { t: 'ragtunic' } },
    colors: { skin: [0.56, 0.62, 0.52], body: [0.24, 0.22, 0.20], eye: [0.92, 0.82, 0.24] },
  },
  enemy_abbey_penitent: {
    scale: 1.06,
    look: { sex: 'm', build: 'slim', hair: 'tonsure' },
    eq: { body: { t: 'robe' }, feet: { t: 'boots' }, head: { t: 'hood' } },
    colors: { skin: [0.76, 0.70, 0.64], body: [0.24, 0.22, 0.26], hood: [0.20, 0.18, 0.22], trim: [0.72, 0.58, 0.26] },
    weaponId: 'enemy_bell_flail',
  },
  enemy_coven_warlock: {
    scale: 1.16,
    look: { sex: 'm', build: 'average', hair: 'long' },
    eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'noblecloak' }, over: { t: 'surcoat' } },
    colors: { skin: [0.78, 0.72, 0.68], body: [0.16, 0.12, 0.20], trim: [0.64, 0.14, 0.22], cloak: [0.18, 0.10, 0.22], cloak2: [0.76, 0.20, 0.30] },
    weaponId: 'enemy_warlock_staff',
    customHead: 'warlock_mask',
  },
  enemy_wicker_fiend: {
    scale: 1.32,
    look: { sex: 'm', build: 'stout', hair: 'none' },
    eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'oilcloak' }, over: { t: 'surcoat' } },
    colors: { skin: [0.22, 0.18, 0.15], body: [0.16, 0.13, 0.11], trim: [0.48, 0.20, 0.10], cloak: [0.14, 0.11, 0.10], cloak2: [0.68, 0.28, 0.10], eye: [1.0, 0.55, 0.12] },
    weaponId: 'boss_crook',
    customHead: 'stag_skull_boss',
  },

  // === TOWN NPCS ===
  npc_village_priest: {
    scale: 1.0,
    look: { sex: 'm', build: 'average', age: 'old', hair: 'tonsure', beard: 'short' },
    eq: { body: { t: 'robe' }, feet: { t: 'boots' }, over: { t: 'tabard' } },
    colors: { skin: [0.86, 0.71, 0.58], hair: [0.68, 0.66, 0.64], body: [0.22, 0.20, 0.24], trim: [0.76, 0.60, 0.24] },
    weaponId: 'npc_tome',
    ambientWork: 'priest',
  },
  npc_villager_man: {
    scale: 0.99,
    look: { sex: 'm', build: 'average', hair: 'short', beard: 'short' },
    eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, head: { t: 'beret' } },
    colors: { skin: [0.85, 0.68, 0.55], hair: [0.32, 0.22, 0.14], body: [0.46, 0.38, 0.26], legs: [0.28, 0.24, 0.20], hood: [0.36, 0.26, 0.18] },
    weaponId: 'npc_crook',
  },
  npc_villager_woman: {
    scale: 0.95,
    look: { sex: 'f', build: 'average', hair: 'braid' },
    eq: { body: { t: 'robe' }, feet: { t: 'turnshoes' }, head: { t: 'wimple' }, over: { t: 'apron' } },
    colors: { skin: [0.89, 0.74, 0.62], hair: [0.34, 0.22, 0.14], body: [0.48, 0.30, 0.24], hood: [0.88, 0.84, 0.76], leather: [0.82, 0.78, 0.70] },
    weaponId: 'npc_basket',
  },
  npc_city_guard: {
    scale: 1.02,
    look: { sex: 'm', build: 'average', hair: 'crop', beard: 'moustache' },
    eq: { body: { t: 'brigandine' }, legs: { t: 'lightgreaves' }, feet: { t: 'boots' }, over: { t: 'tabard' } },
    colors: { skin: [0.84, 0.67, 0.54], body: [0.56, 0.16, 0.18], trim: [0.80, 0.62, 0.20], metal: [0.68, 0.72, 0.78] },
    weaponId: 'npc_halberd',
    customHead: 'kettle_helm',
    ambientWork: 'guard',
  },
  npc_tavern_keeper: {
    scale: 1.0,
    look: { sex: 'm', build: 'stout', hair: 'short', beard: 'full' },
    eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, over: { t: 'apron' } },
    colors: { skin: [0.88, 0.68, 0.56], hair: [0.36, 0.22, 0.14], body: [0.68, 0.56, 0.40], leather: [0.42, 0.28, 0.18] },
    weaponId: 'npc_tankard',
  },
  npc_blacksmith: {
    scale: 1.05,
    look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'full' },
    eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, over: { t: 'apron' } },
    colors: { skin: [0.82, 0.64, 0.50], hair: [0.20, 0.16, 0.14], body: [0.36, 0.32, 0.30], leather: [0.28, 0.18, 0.12] },
    weaponId: 'npc_hammer',
    ambientWork: 'smith',
  },
  npc_inquisitor: {
    scale: 1.02,
    look: { sex: 'm', build: 'slim', hair: 'crop', beard: 'goatee' },
    eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'noblecloak' } },
    colors: { skin: [0.86, 0.74, 0.64], body: [0.18, 0.15, 0.20], cloak: [0.46, 0.12, 0.16], cloak2: [0.82, 0.66, 0.24], trim: [0.76, 0.18, 0.20] },
    weaponId: 'npc_tome',
    customHead: 'inquisitor_hat',
  },
  npc_apothecary: {
    scale: 0.98,
    look: { sex: 'm', build: 'slim', age: 'old', hair: 'long', beard: 'full' },
    eq: { body: { t: 'robe' }, feet: { t: 'turnshoes' }, head: { t: 'beret' } },
    colors: { skin: [0.86, 0.72, 0.60], hair: [0.76, 0.74, 0.72], body: [0.22, 0.36, 0.34], hood: [0.22, 0.36, 0.34], trim: [0.74, 0.60, 0.30] },
    weaponId: 'npc_basket',
  },
  npc_bard_troubadour: {
    scale: 0.98,
    look: { sex: 'm', build: 'slim', hair: 'curly', beard: 'moustache' },
    eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, head: { t: 'beret' }, cloak: { t: 'woolcloak' } },
    colors: { skin: [0.88, 0.72, 0.58], hair: [0.42, 0.24, 0.12], body: [0.66, 0.22, 0.26], cloak: [0.20, 0.42, 0.36], hood: [0.76, 0.58, 0.22], legs: [0.24, 0.22, 0.34] },
    weaponId: 'npc_lute',
    ambientWork: 'bard',
  },
  npc_merchant_peddler: {
    scale: 1.0,
    look: { sex: 'm', build: 'stout', hair: 'short', beard: 'short' },
    eq: { body: { t: 'gambeson' }, feet: { t: 'ridingboots' }, head: { t: 'straw' }, cloak: { t: 'wrapcloak' } },
    colors: { skin: [0.84, 0.67, 0.53], body: [0.54, 0.38, 0.22], cloak: [0.28, 0.38, 0.26], hood: [0.78, 0.68, 0.42] },
    weaponId: 'npc_crook',
  },
};

export function createCharacterActor(
  bundle: CharAssetBundle,
  assetName: string,
  hero?: Partial<HeroState>,
  temperedLevels?: Record<string, number>
): CharacterActorHandle {
  // 1. Hero classes
  if (assetName.startsWith('fantasy_')) {
    const classId = assetName.replace('fantasy_', '') as HeroClassId;
    return new BipedActor(bundle, resolveHeroPreset(classId, hero, temperedLevels));
  }

  // 2. Quadrupeds (Wolf, Boar, Bear, Sheep)
  if (QUADRUPED_PRESETS[assetName]) {
    return new QuadrupedActor(bundle, QUADRUPED_PRESETS[assetName]);
  }

  // 3. Winged Stone Gargoyle
  if (assetName === 'enemy_stone_gargoyle') {
    return new WingedGargoyleActor(bundle, {
      scale: 1.15,
      look: { kind: 'demon' },
      eq: {},
      colors: { skin: [0.52, 0.55, 0.58], body: [0.46, 0.48, 0.52], eye: [0.95, 0.62, 0.14] },
    });
  }

  // 4. Spectral River Wraith
  if (assetName === 'enemy_river_wraith') {
    return new SpectralWraithActor(bundle);
  }

  // 5. All other Humanoid Enemies, Bosses & Town NPCs
  const preset = BIPED_ENTITY_PRESETS[assetName] ?? BIPED_ENTITY_PRESETS.npc_villager_man;
  return new BipedActor(bundle, preset);
}
