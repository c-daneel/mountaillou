import type { ArmorEquipSlot, HeroClassId, HeroState } from '../core/types';
import { HERO_CLASSES } from '../data/classes';
import { ARMOR_SET_DEFS, ITEM_REGISTRY } from '../data/items';
import { buildProceduralAnimal, buildProceduralSpider, hasCachedAnimalGeo, hasCachedSpiderGeo } from './animalBuilder';
import type { CharAssetBundle } from './charAssets';
import {
  ArachnidActor, BipedActor, type BipedPresetConfig, type CharacterActorHandle, hasCachedBipedGeo, type PaletteColors,
  prewarmBipedGeo, QuadrupedActor, type QuadrupedPresetConfig, SpectralWraithActor, type SpiderPresetConfig, WingedGargoyleActor, WRAITH_BIPED_PRESET,
} from './characterActor';
import type { OutfitEquipment } from './outfitBuilder';
interface SetVisualSpec {
  bodyType: string; overType?: string; glovesType: string; legsType: string; feetType: string; cloakType: string;
  headType?: string | null; customHead?: string | null; shieldVariant?: 'foix' | 'castellan';
  beltAccessory?: BipedPresetConfig['beltAccessory'];
  c: Partial<PaletteColors>;
}
const SET_VISUALS: Record<string, SetVisualSpec> = {
  fluted: { bodyType: 'lightplate', overType: 'tabard', glovesType: 'platevambraces', legsType: 'heavygreaves', feetType: 'sabatons', cloakType: 'woolcloak', customHead: 'knight_helm', shieldVariant: 'foix',
    c: { body: [0.72, 0.76, 0.83], metal: [0.78, 0.82, 0.88], arms: [0.38, 0.41, 0.46], fore: [0.28, 0.30, 0.34], legs: [0.24, 0.22, 0.22], legs2: [0.38, 0.41, 0.46], legPlate: [0.78, 0.82, 0.88], feet: [0.22, 0.20, 0.19], bootMetal: [0.78, 0.82, 0.88], leather: [0.28, 0.17, 0.10], trim: [0.70, 0.13, 0.15], cloak: [0.62, 0.14, 0.16], cloak2: [0.86, 0.68, 0.20], brass: [0.88, 0.70, 0.24], glove: [0.78, 0.82, 0.88], gloveTrim: [0.88, 0.70, 0.24] } },
  sentinel: { bodyType: 'heavyplate', overType: 'surcoat', glovesType: 'heavygauntlets', legsType: 'heavygreaves', feetType: 'sabatons', cloakType: 'noblecloak', customHead: 'sentinel_helm', shieldVariant: 'castellan',
    c: { body: [0.78, 0.81, 0.88], metal: [0.84, 0.87, 0.93], arms: [0.40, 0.43, 0.49], fore: [0.28, 0.30, 0.35], legs: [0.22, 0.21, 0.23], legs2: [0.40, 0.43, 0.49], legPlate: [0.84, 0.87, 0.93], feet: [0.20, 0.19, 0.19], bootMetal: [0.84, 0.87, 0.93], leather: [0.26, 0.15, 0.10], trim: [0.74, 0.15, 0.17], cloak: [0.62, 0.11, 0.15], cloak2: [0.88, 0.70, 0.22], brass: [0.92, 0.74, 0.24], glove: [0.84, 0.87, 0.93], gloveTrim: [0.92, 0.74, 0.24] } },
  valfoix: { bodyType: 'brigandine', glovesType: 'leatherbracers', legsType: 'lightgreaves', feetType: 'boots', cloakType: 'woolcloak', customHead: 'barbute_helm',
    c: { body: [0.56, 0.15, 0.18], metal: [0.74, 0.78, 0.84], arms: [0.40, 0.42, 0.48], fore: [0.26, 0.17, 0.11], legs: [0.22, 0.19, 0.18], legs2: [0.40, 0.42, 0.48], legPlate: [0.74, 0.78, 0.84], leather: [0.26, 0.17, 0.11], feet: [0.26, 0.17, 0.11], cloak: [0.46, 0.14, 0.17], cloak2: [0.80, 0.62, 0.22], brass: [0.84, 0.66, 0.24], glove: [0.28, 0.18, 0.12], gloveTrim: [0.84, 0.66, 0.24] } },
  indigo: { bodyType: 'robe', glovesType: 'clothcuffs', legsType: 'hose', feetType: 'boots', headType: 'hood', cloakType: 'hoodedcloak', beltAccessory: 'scholar_satchel',
    c: { body: [0.15, 0.21, 0.46], arms: [0.15, 0.21, 0.46], legs: [0.34, 0.14, 0.20], hood: [0.14, 0.20, 0.44], cloak: [0.13, 0.18, 0.42], cloak2: [0.82, 0.62, 0.24], trim: [0.82, 0.62, 0.24], brass: [0.86, 0.66, 0.24], leather: [0.28, 0.18, 0.12], feet: [0.25, 0.17, 0.12], glove: [0.82, 0.62, 0.24], gloveTrim: [0.15, 0.21, 0.46] } },
  silverweave: { bodyType: 'robe', glovesType: 'clothcuffs', legsType: 'hose', feetType: 'boots', customHead: 'silver_circlet', cloakType: 'silkcloak', beltAccessory: 'scholar_satchel',
    c: { body: [0.20, 0.30, 0.58], arms: [0.20, 0.30, 0.58], legs: [0.14, 0.20, 0.38], hood: [0.22, 0.32, 0.60], cloak: [0.24, 0.34, 0.62], cloak2: [0.86, 0.90, 0.96], trim: [0.84, 0.89, 0.96], brass: [0.84, 0.88, 0.95], leather: [0.22, 0.18, 0.24], feet: [0.22, 0.18, 0.22], glove: [0.84, 0.89, 0.96], gloveTrim: [0.22, 0.32, 0.60] } },
  wolf: { bodyType: 'jerkin', glovesType: 'leatherbracers', legsType: 'leatherchausses', feetType: 'ridingboots', headType: 'hood', cloakType: 'furcloak', beltAccessory: 'ranger_pouch',
    c: { body: [0.40, 0.27, 0.16], arms: [0.20, 0.36, 0.21], fore: [0.26, 0.17, 0.10], hood: [0.21, 0.33, 0.19], legs: [0.22, 0.30, 0.19], legs2: [0.28, 0.20, 0.13], leather: [0.26, 0.17, 0.10], cloak: [0.21, 0.33, 0.19], cloak2: [0.54, 0.50, 0.44], cuff: [0.68, 0.62, 0.54], feet: [0.30, 0.19, 0.12], brass: [0.82, 0.64, 0.24], glove: [0.28, 0.18, 0.11], gloveTrim: [0.54, 0.46, 0.34] } },
  bearhide: { bodyType: 'gambeson', glovesType: 'leatherbracers', legsType: 'leatherchausses', feetType: 'ridingboots', headType: 'hood', cloakType: 'furcloak', beltAccessory: 'ranger_pouch',
    c: { body: [0.34, 0.22, 0.14], arms: [0.28, 0.19, 0.13], fore: [0.24, 0.16, 0.10], hood: [0.30, 0.20, 0.13], legs: [0.26, 0.20, 0.15], legs2: [0.44, 0.34, 0.24], leather: [0.24, 0.15, 0.10], cloak: [0.28, 0.19, 0.13], cloak2: [0.48, 0.36, 0.25], cuff: [0.64, 0.53, 0.40], feet: [0.26, 0.17, 0.11], brass: [0.84, 0.66, 0.26], glove: [0.26, 0.17, 0.11], gloveTrim: [0.58, 0.46, 0.34] } },
  abbey: { bodyType: 'robe', overType: 'tabard', glovesType: 'clothcuffs', legsType: 'hose', feetType: 'boots', headType: 'hood', cloakType: 'woolcloak', beltAccessory: 'monk_rosary',
    c: { body: [0.19, 0.17, 0.22], arms: [0.19, 0.17, 0.22], legs: [0.14, 0.13, 0.16], trim: [0.86, 0.80, 0.64], hood: [0.20, 0.18, 0.23], cloak: [0.22, 0.20, 0.25], cloak2: [0.86, 0.80, 0.64], brass: [0.88, 0.70, 0.24], leather: [0.28, 0.18, 0.11], feet: [0.24, 0.17, 0.12], glove: [0.86, 0.80, 0.64], gloveTrim: [0.22, 0.20, 0.25] } },
  shadow: { bodyType: 'jerkin', glovesType: 'leatherbracers', legsType: 'leatherchausses', feetType: 'boots', headType: 'hood', cloakType: 'oilcloak', beltAccessory: 'rogue_pouches',
    c: { body: [0.18, 0.19, 0.24], arms: [0.15, 0.16, 0.20], fore: [0.14, 0.13, 0.16], legs: [0.14, 0.15, 0.19], legs2: [0.24, 0.16, 0.20], hood: [0.16, 0.17, 0.22], cloak: [0.15, 0.15, 0.19], leather: [0.14, 0.13, 0.15], trim: [0.64, 0.16, 0.22], brass: [0.80, 0.64, 0.28], feet: [0.16, 0.15, 0.17], glove: [0.15, 0.14, 0.17], gloveTrim: [0.64, 0.16, 0.22] } },
  yellow_cross: { bodyType: 'robe', overType: 'tabard', glovesType: 'clothcuffs', legsType: 'hose', feetType: 'turnshoes', headType: 'hood', cloakType: 'woolcloak',
    c: { body: [0.24, 0.21, 0.19], arms: [0.24, 0.21, 0.19], legs: [0.17, 0.15, 0.14], hood: [0.25, 0.22, 0.19], trim: [0.88, 0.72, 0.16], cloak: [0.26, 0.22, 0.19], cloak2: [0.88, 0.72, 0.16], brass: [0.82, 0.66, 0.20], leather: [0.28, 0.18, 0.12], feet: [0.24, 0.17, 0.12], glove: [0.76, 0.68, 0.48], gloveTrim: [0.88, 0.72, 0.16] } },
  shepherd: { bodyType: 'gambeson', glovesType: 'leatherbracers', legsType: 'leatherchausses', feetType: 'ridingboots', headType: 'beret', cloakType: 'woolcloak', beltAccessory: 'ranger_pouch',
    c: { body: [0.76, 0.72, 0.63], arms: [0.46, 0.36, 0.26], fore: [0.30, 0.20, 0.13], hood: [0.48, 0.38, 0.26], legs: [0.28, 0.24, 0.20], legs2: [0.46, 0.38, 0.28], cloak: [0.84, 0.80, 0.72], cloak2: [0.58, 0.44, 0.28], leather: [0.30, 0.19, 0.12], feet: [0.28, 0.18, 0.12], brass: [0.80, 0.64, 0.24], glove: [0.78, 0.73, 0.64], gloveTrim: [0.46, 0.36, 0.26] } },
};
const HERO_BASE: Record<HeroClassId, Pick<BipedPresetConfig, 'scale' | 'look' | 'colors' | 'weaponId' | 'isRogue'>> = {
  knight: { scale: 1.03, look: { sex: 'm', build: 'average', hair: 'short', beard: 'short' }, colors: { skin: [0.87, 0.69, 0.56], hair: [0.26, 0.18, 0.12] }, weaponId: 'wpn_foix_broadsword' },
  mage: { scale: 0.98, look: { sex: 'f', build: 'slim', hair: 'long' }, colors: { skin: [0.90, 0.74, 0.62], hair: [0.22, 0.14, 0.10] }, weaponId: 'wpn_lantern_staff' },
  ranger: { scale: 1.0, look: { sex: 'm', build: 'average', hair: 'long', beard: 'full' }, colors: { skin: [0.84, 0.66, 0.52], hair: [0.30, 0.20, 0.12] }, weaponId: 'wpn_yew_longbow' },
  cleric: { scale: 1.0, look: { sex: 'm', build: 'average', hair: 'tonsure', beard: 'none' }, colors: { skin: [0.88, 0.72, 0.60], hair: [0.32, 0.24, 0.17] }, weaponId: 'wpn_sun_monstrance' },
  rogue: { scale: 0.96, look: { sex: 'f', build: 'slim', hair: 'ponytail' }, colors: { skin: [0.88, 0.72, 0.59], hair: [0.16, 0.12, 0.11] }, weaponId: 'wpn_twin_dirks', isRogue: true },
};
const pickCols = (src: Partial<PaletteColors>, keys: Array<keyof PaletteColors>): Partial<PaletteColors> => {
  const out: Partial<PaletteColors> = {}; for (const k of keys) if (src[k]) out[k] = src[k]; return out;
};
const setSpecFor = (id?: string | null): SetVisualSpec | undefined => {
  const sid = id ? ITEM_REGISTRY[id]?.setId : undefined; return sid ? SET_VISUALS[sid] : undefined;
};
export function resolveHeroPreset(classId: HeroClassId, hero?: Partial<HeroState> & { armorId?: string }, temperedLevels?: Record<string, number>): BipedPresetConfig {
  const base = HERO_BASE[classId] ?? HERO_BASE.knight;
  const preset: BipedPresetConfig = {
    scale: base.scale, look: structuredClone(base.look), isHero: true, isRogue: base.isRogue,
    eq: { body: { t: 'tunic' }, feet: { t: 'turnshoes' } },
    colors: {
      skin: base.colors.skin, hair: base.colors.hair, body: [0.66, 0.61, 0.52], arms: [0.66, 0.61, 0.52],
      fore: [0.64, 0.59, 0.50], legs: [0.27, 0.23, 0.19], legs2: [0.25, 0.21, 0.18],
      leather: [0.28, 0.18, 0.12], feet: [0.24, 0.16, 0.11], brass: [0.76, 0.60, 0.24],
    },
  };
  const wId = hero && 'weaponId' in hero ? hero.weaponId : base.weaponId;
  if (wId) {
    preset.weaponId = wId; preset.quiver = wId.includes('bow');
    preset.scabbard = wId.includes('sword') || wId.includes('blade') || wId === 'wpn_tempered_halberd';
    if (temperedLevels) preset.temperLevel = temperedLevels[wId] ?? 0;
  }
  const hasSlotFields = Boolean(hero && ('torsoId' in hero || 'headId' in hero || 'cloakId' in hero || 'glovesId' in hero || 'legsId' in hero || 'bootsId' in hero));
  const defItems = ARMOR_SET_DEFS[HERO_CLASSES[classId]?.startingArmorSet ?? 'fluted']?.items;
  let slots: Partial<Record<ArmorEquipSlot, string>>;
  if (hasSlotFields) {
    slots = { head: hero!.headId, torso: hero!.torsoId, cloak: hero!.cloakId, gloves: hero!.glovesId, legs: hero!.legsId, boots: hero!.bootsId };
  } else if (hero && 'armorId' in hero) {
    const legSet = hero.armorId ? ARMOR_SET_DEFS[ITEM_REGISTRY[hero.armorId]?.setId ?? '']?.items : undefined;
    slots = legSet ? { ...legSet } : {};
  } else {
    slots = defItems ? { ...defItems } : {};
  }
  const tSpec = setSpecFor(slots.torso);
  if (tSpec) {
    preset.eq.body = { t: tSpec.bodyType };
    if (tSpec.overType) preset.eq.over = { t: tSpec.overType };
    Object.assign(preset.colors, pickCols(tSpec.c, ['body', 'arms', 'fore', 'metal', 'leather', 'trim', 'brass']));
    if (tSpec.shieldVariant) preset.shieldVariant = tSpec.shieldVariant;
    if (tSpec.beltAccessory) preset.beltAccessory = tSpec.beltAccessory;
    if (classId === 'knight') preset.shield = true;
  }
  const hSpec = setSpecFor(slots.head);
  if (hSpec) {
    if (hSpec.headType) preset.eq.head = { t: hSpec.headType };
    if (hSpec.customHead) preset.customHead = hSpec.customHead;
    Object.assign(preset.colors, pickCols(hSpec.c, ['hood']));
  }
  const cSpec = setSpecFor(slots.cloak);
  if (cSpec) {
    preset.eq.cloak = { t: cSpec.cloakType };
    Object.assign(preset.colors, pickCols(cSpec.c, ['cloak', 'cloak2', 'cloak3', 'cuff']));
  }
  const gSpec = setSpecFor(slots.gloves);
  if (gSpec) {
    preset.eq.gloves = { t: gSpec.glovesType };
    Object.assign(preset.colors, pickCols(gSpec.c, ['glove', 'gloveTrim']));
  }
  const lSpec = setSpecFor(slots.legs);
  if (lSpec) {
    if (lSpec.legsType && lSpec.legsType !== 'hose') preset.eq.legs = { t: lSpec.legsType };
    Object.assign(preset.colors, pickCols(lSpec.c, ['legs', 'legs2', 'legPlate']));
  }
  const bSpec = setSpecFor(slots.boots);
  if (bSpec) {
    preset.eq.feet = { t: bSpec.feetType };
    Object.assign(preset.colors, pickCols(bSpec.c, ['feet', 'bootMetal', 'cuff']));
  }
  if (hero?.relicId) preset.relicId = hero.relicId;
  return preset;
}
const QUADRUPED_PRESETS: Record<string, QuadrupedPresetConfig> = {
  enemy_dire_wolf: { kind: 'wolf', scale: 0.96, main: [0.34, 0.33, 0.36], dark: [0.14, 0.14, 0.16], light: [0.68, 0.66, 0.64], eye: [0.95, 0.68, 0.12] },
  enemy_wild_boar: { kind: 'boar', scale: 0.94, main: [0.30, 0.21, 0.16], dark: [0.14, 0.10, 0.08], light: [0.46, 0.36, 0.28] },
  enemy_mountain_bear: { kind: 'bear', scale: 1.12, main: [0.30, 0.20, 0.14], dark: [0.12, 0.08, 0.06], light: [0.48, 0.36, 0.25], eye: [0.90, 0.32, 0.14], canRear: true },
  enemy_plague_rat: { kind: 'rat', scale: 0.68, main: [0.24, 0.22, 0.21], dark: [0.12, 0.11, 0.12], light: [0.42, 0.38, 0.35], eye: [0.76, 0.95, 0.22] },
  npc_sheep_flock: { kind: 'sheep', scale: 0.88, main: [0.92, 0.90, 0.84], dark: [0.18, 0.16, 0.15], light: [0.96, 0.94, 0.90] },
  animal_red_squirrel: { kind: 'squirrel', scale: 0.52, main: [0.72, 0.30, 0.12], dark: [0.40, 0.16, 0.07], light: [0.93, 0.89, 0.82] },
  animal_town_rat: { kind: 'rat', scale: 0.40, main: [0.38, 0.34, 0.31], dark: [0.20, 0.18, 0.17], light: [0.62, 0.58, 0.54] },
  animal_red_deer: { kind: 'deer', scale: 1.08, main: [0.62, 0.38, 0.20], dark: [0.34, 0.20, 0.12], light: [0.90, 0.85, 0.75] },
  animal_mountain_goat: { kind: 'goat', scale: 0.92, main: [0.58, 0.50, 0.40], dark: [0.20, 0.17, 0.15], light: [0.88, 0.85, 0.78] },
  animal_pasture_cow: { kind: 'cow', scale: 1.16, main: [0.55, 0.31, 0.17], dark: [0.26, 0.15, 0.10], light: [0.88, 0.82, 0.72] },
  animal_shepherd_dog: { kind: 'dog', scale: 0.86, main: [0.91, 0.88, 0.81], dark: [0.66, 0.55, 0.42], light: [0.97, 0.95, 0.90] },
};
const SPIDER_PRESETS: Record<string, SpiderPresetConfig> = {
  animal_wood_spider: { scale: 0.38, main: [0.24, 0.18, 0.13], dark: [0.13, 0.10, 0.08], mark: [0.74, 0.52, 0.18], eye: [0.06, 0.05, 0.05] },
  enemy_giant_spider: { scale: 0.82, main: [0.18, 0.14, 0.20], dark: [0.09, 0.07, 0.11], mark: [0.84, 0.18, 0.26], eye: [0.96, 0.28, 0.20] },
};
const BIPED_ENTITY_PRESETS: Record<string, BipedPresetConfig> = {
  enemy_brigand: { scale: 1.0, look: { sex: 'm', build: 'average', hair: 'crop', beard: 'short' }, eq: { body: { t: 'brigandine' }, gloves: { t: 'leatherbracers' }, feet: { t: 'boots' } }, weaponId: 'wpn_foix_broadsword', customHead: 'kettle_helm',
    colors: { skin: [0.80, 0.62, 0.48], body: [0.42, 0.24, 0.16], arms: [0.38, 0.40, 0.44], legs: [0.22, 0.20, 0.18], legs2: [0.38, 0.40, 0.44], metal: [0.58, 0.60, 0.66], leather: [0.26, 0.17, 0.11] } },
  enemy_brigand_archer: { scale: 0.98, look: { sex: 'm', build: 'slim', hair: 'crop', beard: 'goatee' }, eq: { body: { t: 'jerkin' }, gloves: { t: 'leatherbracers' }, feet: { t: 'boots' }, head: { t: 'hood' } }, weaponId: 'enemy_crossbow', beltAccessory: 'ranger_pouch',
    colors: { skin: [0.82, 0.64, 0.50], body: [0.34, 0.25, 0.16], arms: [0.26, 0.28, 0.20], hood: [0.26, 0.22, 0.17], legs: [0.20, 0.18, 0.16], leather: [0.24, 0.16, 0.10] } },
  enemy_coven_acolyte: { scale: 0.98, look: { sex: 'm', build: 'slim', hair: 'crop' }, eq: { body: { t: 'robe' }, feet: { t: 'boots' }, head: { t: 'hood' } }, weaponId: 'enemy_torch',
    colors: { skin: [0.78, 0.66, 0.58], body: [0.22, 0.14, 0.28], legs: [0.15, 0.10, 0.20], hood: [0.20, 0.12, 0.26], trim: [0.68, 0.26, 0.76], brass: [0.76, 0.58, 0.24] } },
  enemy_coven_witch: { scale: 1.02, look: { sex: 'f', build: 'slim', hair: 'wild' }, eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'hoodedcloak' } }, weaponId: 'enemy_warlock_staff', customHead: 'witch_antlers',
    colors: { skin: [0.76, 0.72, 0.68], hair: [0.16, 0.14, 0.18], body: [0.20, 0.14, 0.24], legs: [0.14, 0.09, 0.18], cloak: [0.18, 0.12, 0.22], cloak2: [0.62, 0.26, 0.72], trim: [0.62, 0.26, 0.72] } },
  enemy_skeletal_miner: { scale: 1.0, look: { kind: 'skeleton' }, eq: {}, weaponId: 'enemy_pickaxe', customHead: 'kettle_helm', creatureStance: 'undead',
    colors: { skin: [0.84, 0.80, 0.72], body: [0.34, 0.28, 0.22], leather: [0.28, 0.20, 0.14], eye: [0.35, 0.88, 1.0] } },
  enemy_crypt_ghoul: { scale: 1.04, look: { kind: 'goblin' }, eq: {}, creatureStance: 'feral',
    colors: { skin: [0.54, 0.58, 0.52], body: [0.25, 0.21, 0.18], legs: [0.18, 0.15, 0.14], leather: [0.26, 0.17, 0.12], metal: [0.38, 0.36, 0.40], hair: [0.13, 0.12, 0.11], mouth: [0.18, 0.08, 0.10], eyewhite: [0.80, 0.74, 0.58], eye: [0.98, 0.76, 0.18] } },
  enemy_abbey_penitent: { scale: 1.06, look: { sex: 'm', build: 'slim', hair: 'tonsure' }, eq: { body: { t: 'robe' }, feet: { t: 'boots' }, head: { t: 'hood' } }, weaponId: 'enemy_bell_flail',
    colors: { skin: [0.76, 0.70, 0.64], body: [0.24, 0.22, 0.26], legs: [0.16, 0.15, 0.18], hood: [0.20, 0.18, 0.22], trim: [0.76, 0.60, 0.26], brass: [0.80, 0.64, 0.26] } },
  enemy_coven_warlock: { scale: 1.16, look: { sex: 'm', build: 'average', hair: 'long' }, eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'noblecloak' }, over: { t: 'surcoat' } }, weaponId: 'enemy_warlock_staff', customHead: 'warlock_mask',
    colors: { skin: [0.78, 0.72, 0.68], body: [0.16, 0.12, 0.20], legs: [0.12, 0.08, 0.16], trim: [0.66, 0.14, 0.22], cloak: [0.18, 0.10, 0.22], cloak2: [0.78, 0.22, 0.32], brass: [0.84, 0.66, 0.26] } },
  enemy_wicker_fiend: { scale: 1.32, look: { sex: 'm', build: 'stout', hair: 'none' }, eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'oilcloak' }, over: { t: 'surcoat' } }, weaponId: 'boss_crook', customHead: 'stag_skull_boss', chestAttachment: 'hollow_shepherd',
    colors: { skin: [0.22, 0.18, 0.15], body: [0.16, 0.13, 0.11], legs: [0.12, 0.10, 0.09], trim: [0.54, 0.22, 0.10], cloak: [0.14, 0.11, 0.10], cloak2: [0.76, 0.34, 0.12], brass: [0.84, 0.44, 0.14], eye: [1.0, 0.55, 0.12] } },
  npc_village_priest: { scale: 1.0, look: { sex: 'm', build: 'average', age: 'old', hair: 'tonsure', beard: 'short' }, eq: { body: { t: 'robe' }, feet: { t: 'boots' }, over: { t: 'tabard' } }, weaponId: 'npc_tome', beltAccessory: 'monk_rosary', ambientWork: 'priest',
    colors: { skin: [0.86, 0.71, 0.58], hair: [0.68, 0.66, 0.64], body: [0.22, 0.20, 0.24], trim: [0.84, 0.78, 0.64], brass: [0.84, 0.66, 0.24] } },
  npc_villager_man: { scale: 0.99, look: { sex: 'm', build: 'average', hair: 'short', beard: 'short' }, eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, head: { t: 'beret' } }, weaponId: 'npc_crook',
    colors: { skin: [0.85, 0.68, 0.55], hair: [0.32, 0.22, 0.14], body: [0.46, 0.38, 0.26], legs: [0.28, 0.24, 0.20], hood: [0.36, 0.26, 0.18] } },
  npc_villager_woman: { scale: 0.95, look: { sex: 'f', build: 'average', hair: 'braid' }, eq: { body: { t: 'robe' }, feet: { t: 'turnshoes' }, head: { t: 'wimple' }, over: { t: 'apron' } }, weaponId: 'npc_basket',
    colors: { skin: [0.89, 0.74, 0.62], hair: [0.34, 0.22, 0.14], body: [0.48, 0.30, 0.24], trim: [0.76, 0.64, 0.44], hood: [0.88, 0.84, 0.76], leather: [0.82, 0.78, 0.70] } },
  npc_city_guard: { scale: 1.02, look: { sex: 'm', build: 'average', hair: 'crop', beard: 'moustache' }, eq: { body: { t: 'brigandine' }, gloves: { t: 'leatherbracers' }, legs: { t: 'lightgreaves' }, feet: { t: 'boots' }, over: { t: 'tabard' } }, weaponId: 'npc_halberd', customHead: 'kettle_helm', ambientWork: 'guard',
    colors: { skin: [0.84, 0.67, 0.54], body: [0.56, 0.16, 0.18], arms: [0.40, 0.42, 0.48], legs2: [0.40, 0.42, 0.48], trim: [0.68, 0.14, 0.16], cloak2: [0.84, 0.66, 0.22], brass: [0.86, 0.68, 0.24], metal: [0.72, 0.76, 0.82] } },
  npc_tavern_keeper: { scale: 1.0, look: { sex: 'm', build: 'stout', hair: 'short', beard: 'full' }, eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, over: { t: 'apron' } }, weaponId: 'npc_tankard',
    colors: { skin: [0.88, 0.68, 0.56], hair: [0.36, 0.22, 0.14], body: [0.68, 0.56, 0.40], leather: [0.42, 0.28, 0.18] } },
  npc_blacksmith: { scale: 1.05, look: { sex: 'm', build: 'stout', hair: 'crop', beard: 'full' }, eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, over: { t: 'apron' } }, weaponId: 'npc_hammer', ambientWork: 'smith',
    colors: { skin: [0.82, 0.64, 0.50], hair: [0.20, 0.16, 0.14], body: [0.36, 0.32, 0.30], leather: [0.28, 0.18, 0.12] } },
  npc_inquisitor: { scale: 1.02, look: { sex: 'm', build: 'slim', hair: 'crop', beard: 'goatee' }, eq: { body: { t: 'robe' }, feet: { t: 'boots' }, cloak: { t: 'noblecloak' } }, weaponId: 'npc_tome', customHead: 'inquisitor_hat', ambientWork: 'priest',
    colors: { skin: [0.86, 0.74, 0.64], body: [0.18, 0.15, 0.20], cloak: [0.46, 0.12, 0.16], cloak2: [0.82, 0.66, 0.24], trim: [0.76, 0.18, 0.20], brass: [0.86, 0.68, 0.24] } },
  npc_apothecary: { scale: 0.98, look: { sex: 'm', build: 'slim', age: 'old', hair: 'long', beard: 'full' }, eq: { body: { t: 'robe' }, feet: { t: 'turnshoes' }, head: { t: 'beret' } }, weaponId: 'npc_basket', beltAccessory: 'scholar_satchel',
    colors: { skin: [0.86, 0.72, 0.60], hair: [0.76, 0.74, 0.72], body: [0.22, 0.36, 0.34], legs: [0.16, 0.24, 0.24], hood: [0.22, 0.36, 0.34], trim: [0.78, 0.64, 0.30], brass: [0.82, 0.66, 0.28] } },
  npc_bard_troubadour: { scale: 0.98, look: { sex: 'm', build: 'slim', hair: 'curly', beard: 'moustache' }, eq: { body: { t: 'tunic' }, feet: { t: 'boots' }, head: { t: 'beret' }, cloak: { t: 'woolcloak' } }, weaponId: 'npc_lute', ambientWork: 'bard',
    colors: { skin: [0.88, 0.72, 0.58], hair: [0.42, 0.24, 0.12], body: [0.66, 0.22, 0.26], cloak: [0.20, 0.42, 0.36], hood: [0.76, 0.58, 0.22], legs: [0.24, 0.22, 0.34] } },
  npc_merchant_peddler: { scale: 1.0, look: { sex: 'm', build: 'stout', hair: 'short', beard: 'short' }, eq: { body: { t: 'gambeson' }, feet: { t: 'ridingboots' }, head: { t: 'straw' }, cloak: { t: 'wrapcloak' } }, weaponId: 'npc_crook', beltAccessory: 'ranger_pouch',
    colors: { skin: [0.84, 0.67, 0.53], body: [0.54, 0.38, 0.22], cloak: [0.28, 0.38, 0.26], hood: [0.78, 0.68, 0.42], leather: [0.30, 0.20, 0.12] } },
};
const OCCITAN_PALETTES: Array<[[number, number, number], [number, number, number], [number, number, number]]> = [
  [[0.52, 0.24, 0.18], [0.28, 0.22, 0.18], [0.76, 0.62, 0.38]], [[0.24, 0.34, 0.46], [0.22, 0.22, 0.26], [0.78, 0.72, 0.56]],
  [[0.58, 0.44, 0.22], [0.30, 0.24, 0.18], [0.44, 0.28, 0.16]], [[0.32, 0.40, 0.26], [0.24, 0.22, 0.18], [0.72, 0.62, 0.42]],
  [[0.46, 0.20, 0.26], [0.24, 0.18, 0.20], [0.82, 0.70, 0.46]], [[0.62, 0.56, 0.46], [0.32, 0.28, 0.24], [0.42, 0.30, 0.22]],
  [[0.34, 0.28, 0.38], [0.22, 0.20, 0.26], [0.78, 0.66, 0.44]], [[0.48, 0.34, 0.22], [0.26, 0.20, 0.16], [0.28, 0.38, 0.28]],
  [[0.26, 0.38, 0.36], [0.20, 0.22, 0.24], [0.80, 0.68, 0.42]], [[0.56, 0.32, 0.24], [0.28, 0.24, 0.22], [0.84, 0.78, 0.68]],
  [[0.38, 0.36, 0.28], [0.24, 0.22, 0.20], [0.64, 0.48, 0.26]], [[0.30, 0.26, 0.24], [0.20, 0.19, 0.19], [0.74, 0.58, 0.34]],
];
const HAIR_SHADES: Array<[number, number, number]> = [[0.14, 0.11, 0.09], [0.28, 0.18, 0.11], [0.44, 0.26, 0.14], [0.56, 0.42, 0.24], [0.22, 0.14, 0.10], [0.68, 0.65, 0.62]];
const SKIN_SHADES: Array<[number, number, number]> = [[0.89, 0.74, 0.61], [0.85, 0.68, 0.55], [0.81, 0.63, 0.49], [0.87, 0.71, 0.58]];
const FIXED_STORY_NPCS = ['father bernard', 'pierre maury', 'beatrice de planissoles', 'sergeant arnaud', 'gaston of the golden fleece', 'master guilhem', 'brother matthieu', 'valfoix master apothecary', 'occitan tavern troubadour'];
function hashLabel(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function customizeNpcPreset(base: BipedPresetConfig, assetName: string, label?: string): BipedPresetConfig {
  if (!label || !assetName.startsWith('npc_') || assetName === 'npc_city_guard') return base;
  const low = label.toLowerCase();
  if (FIXED_STORY_NPCS.some((k) => low.includes(k))) return base;
  const cfg = structuredClone(base), h = hashLabel(label), h2 = (h >>> 8) & 0xff, h3 = (h >>> 16) & 0xff;
  const [bodyCol, legCol, trimCol] = OCCITAN_PALETTES[h % OCCITAN_PALETTES.length];
  const isElder = /pons clergue|mengarde clergue|pierre azéma|old mason|retired midwife|old river|guillaume baille/.test(low);
  const isCleric = /friar|notary|clerk|pilgrim/.test(low);
  const isArtisan = /cobbler|mason|apprentice|journeyman|baker|chandler|porter|carter|smith|weaver|spinner/.test(low);
  const isShepherd = /shepherd|drover|farmhand|harvester|woodcutter/.test(low);
  cfg.colors.skin = SKIN_SHADES[h2 % SKIN_SHADES.length];
  cfg.colors.hair = isElder ? [0.72, 0.70, 0.68] : HAIR_SHADES[h3 % HAIR_SHADES.length];
  cfg.colors.body = bodyCol; cfg.colors.legs = legCol; cfg.colors.trim = trimCol;
  cfg.colors.hood = h % 3 === 0 ? [0.88, 0.84, 0.76] : trimCol;
  cfg.colors.cloak = legCol; cfg.colors.cloak2 = trimCol;
  cfg.look.age = isElder ? 'old' : undefined;
  cfg.look.build = (['slim', 'average', 'stout'] as const)[h2 % 3];
  cfg.scale = (cfg.scale ?? 0.98) + ((h % 7) - 3) * 0.012;
  if (assetName === 'npc_villager_man') {
    cfg.eq.body = { t: isCleric ? 'robe' : (['tunic', 'jerkin', 'tunic', 'gambeson'] as const)[h % 4] };
    cfg.look.hair = isCleric && low.includes('friar') ? 'tonsure' : (['short', 'crop', 'curly', 'long'] as const)[h2 % 4];
    cfg.look.beard = (['none', 'short', 'full', 'moustache', 'goatee'] as const)[h3 % 5];
    const headOpt = isCleric ? (low.includes('friar') ? 'hood' : 'beret') : (['beret', 'straw', undefined, 'hood', undefined] as const)[h % 5];
    if (headOpt) cfg.eq.head = { t: headOpt }; else delete cfg.eq.head;
    if (isArtisan && !isCleric) cfg.eq.over = { t: 'apron' };
    if ((isShepherd || h3 % 4 === 0) && !cfg.eq.over) cfg.eq.cloak = { t: 'woolcloak' };
    cfg.weaponId = isShepherd ? 'npc_crook' : isCleric ? 'npc_tome' : /mason|cobbler|apprentice|journeyman/.test(low) ? 'npc_hammer' : /vintner|tavern/.test(low) ? 'npc_tankard' : undefined;
  } else if (assetName === 'npc_villager_woman') {
    cfg.eq.body = { t: h % 4 === 0 ? 'tunic' : 'robe' };
    cfg.look.hair = (['braid', 'long', 'ponytail'] as const)[h2 % 3];
    const headOpt = (['wimple', 'wimple', undefined, 'hood', undefined] as const)[h % 5];
    if (headOpt) cfg.eq.head = { t: headOpt }; else delete cfg.eq.head;
    if (h3 % 2 === 0 || isArtisan) cfg.eq.over = { t: 'apron' }; else delete cfg.eq.over;
    if (h2 % 4 === 0 && !cfg.eq.over) cfg.eq.cloak = { t: 'woolcloak' };
    cfg.weaponId = /herb|laundress|baker|cheese|produce|spinner|patron/.test(low) ? 'npc_basket' : undefined;
  }
  return cfg;
}
const GARGOYLE_PRESET: BipedPresetConfig = {
  scale: 1.08, look: { kind: 'demon' }, eq: {}, creatureStance: 'gargoyle',
  colors: { skin: [0.46, 0.49, 0.54], body: [0.34, 0.37, 0.42], arms: [0.44, 0.47, 0.52], fore: [0.42, 0.45, 0.50], legs: [0.42, 0.45, 0.50], legs2: [0.40, 0.43, 0.48], feet: [0.38, 0.41, 0.46], rope: [0.30, 0.32, 0.36], eye: [1.0, 0.64, 0.14] },
};
function resolveEntityBipedPreset(assetName: string, label?: string): BipedPresetConfig {
  if (assetName === 'enemy_stone_gargoyle') return GARGOYLE_PRESET;
  if (assetName === 'enemy_river_wraith') return WRAITH_BIPED_PRESET;
  return customizeNpcPreset(BIPED_ENTITY_PRESETS[assetName] ?? BIPED_ENTITY_PRESETS.npc_villager_man, assetName, label);
}
export function isEntityGeometryCached(assetName: string, label?: string): boolean {
  if (QUADRUPED_PRESETS[assetName]) return hasCachedAnimalGeo(QUADRUPED_PRESETS[assetName]);
  if (SPIDER_PRESETS[assetName]) return hasCachedSpiderGeo(SPIDER_PRESETS[assetName]);
  return hasCachedBipedGeo(resolveEntityBipedPreset(assetName, label));
}
export function prewarmEntityGeometry(bundle: CharAssetBundle, assetName: string, label?: string): void {
  if (QUADRUPED_PRESETS[assetName]) { buildProceduralAnimal(QUADRUPED_PRESETS[assetName]); return; }
  if (SPIDER_PRESETS[assetName]) { buildProceduralSpider(SPIDER_PRESETS[assetName]); return; }
  prewarmBipedGeo(bundle, resolveEntityBipedPreset(assetName, label));
}
export function createCharacterActor(bundle: CharAssetBundle, assetName: string, hero?: Partial<HeroState>, temperedLevels?: Record<string, number>, label?: string): CharacterActorHandle {
  if (assetName.startsWith('fantasy_')) return new BipedActor(bundle, resolveHeroPreset(assetName.replace('fantasy_', '') as HeroClassId, hero, temperedLevels));
  if (QUADRUPED_PRESETS[assetName]) return new QuadrupedActor(QUADRUPED_PRESETS[assetName]);
  if (SPIDER_PRESETS[assetName]) return new ArachnidActor(SPIDER_PRESETS[assetName]);
  if (assetName === 'enemy_stone_gargoyle') return new WingedGargoyleActor(bundle, GARGOYLE_PRESET);
  if (assetName === 'enemy_river_wraith') return new SpectralWraithActor(bundle);
  return new BipedActor(bundle, resolveEntityBipedPreset(assetName, label));
}
