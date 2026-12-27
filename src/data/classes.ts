import type { AbilityDef, HeroClassDef, HeroClassId, HeroState, VitalityBand } from '../core/types';

export interface BandInfo {
  band: VitalityBand; label: string; badgeColor: string;
  atkDelta: number; defDelta: number; moveDelta: number; summary: string;
}

export function getHeroBand(hp: number, maxHp: number, classId?: HeroClassId): BandInfo {
  const ratio = maxHp > 0 ? hp / maxHp : 1;
  const band: VitalityBand = ratio > 0.66 ? 'stalwart' : ratio > 0.33 ? 'bloodied' : 'last_stand';
  const spec = classId ? HERO_CLASSES[classId]?.bands[band] : undefined;
  const meta: Record<VitalityBand, [string, string, number, number, number, string]> = {
    stalwart: ['High Vigor', '#10b981', 0, 0, 0, 'I. High Vigor (100–67%): Opening mobility, setups & tactical control.'],
    bloodied: ['Bloodied', '#f59e0b', 1, 1, 0, 'II. Bloodied (66–34%): Mid-fight grit, counters, wards & snares unlocked!'],
    last_stand: ['Last Stand', '#ef4444', 3, 2, -1, 'III. Last Stand (33–1%): Desperate surge — Signature Ultimate unlocked!'],
  };
  const [label, badgeColor, da, dd, dm, summary] = meta[band];
  return {
    band, label, badgeColor, summary,
    atkDelta: spec?.atkDelta ?? da, defDelta: spec?.defDelta ?? dd, moveDelta: spec?.moveDelta ?? dm,
  };
}

export function getActiveHeroAbilities(hero: Pick<HeroState, 'classId' | 'hp' | 'maxHp'>): AbilityDef[] {
  return HERO_CLASSES[hero.classId].bands[getHeroBand(hero.hp, hero.maxHp, hero.classId).band].abilities;
}

export function getHeroFreeAbility(hero: Pick<HeroState, 'classId'>): AbilityDef {
  return HERO_CLASSES[hero.classId].freeAbility;
}

const ab = (
  id: string, name: string, icon: string, kind: AbilityDef['kind'], range: number,
  damageMin: number, damageMax: number, cooldown: number, description: string,
  extra: Partial<AbilityDef> = {}
): AbilityDef => ({ id, name, icon, kind, range, damageMin, damageMax, cooldown, description, ...extra });

// Signature Free Tactical Powers (1/Round, Never Costs Main Action)
const ALARIC_FREE = ab('knight_free_oath', 'Oath of Challenge', '🛡️', 'buff', 5.5, 0, 0, 1,
  'FREE ACTION: Grant an ally (or self) +2 ATK & +2 DEF for 2 turns while Alaric Taunts enemies!',
  { tacticalTarget: 'ally', freeAction: true, atkMod: 2, defMod: 2, modTurns: 2, taunt: true, sfx: 'bell' });
const MIREILLE_FREE = ab('mage_free_shatter', 'Shatter Ward', '🔮', 'ranged', 7.5, 0, 0, 1,
  'FREE ACTION: Strip enemy Wards/Shells/Guard, interrupt Telegraphs & inflict -3 DEF for 2 turns!',
  { tacticalTarget: 'enemy', freeAction: true, dispel: true, interruptTelegraph: true, defMod: -3, modTurns: 2, sfx: 'magic' });
const BENOIT_FREE = ab('ranger_mark', 'Mark of the Quarry', '🎯', 'ranged', 9.5, 2, 4, 0,
  'FREE ACTION: Mark a foe so ALL party hits deal +3 bonus dmg & ignore cover for 2 turns!',
  { tacticalTarget: 'enemy', freeAction: true, markQuarry: true, defMod: -1, modTurns: 2, sfx: 'bow' });
const TOMAS_FREE = ab('cleric_free_valor', 'Word of Valor', '✨', 'buff', 6.5, 0, 0, 1,
  'FREE ACTION: Cleanse an ally, restore +5 HP, and bless them with +3 ATK & +1 Move!',
  { tacticalTarget: 'ally', healAmount: 5, freeAction: true, cleanse: true, atkMod: 3, moveMod: 1, modTurns: 2, sfx: 'heal' });
const CORINNE_FREE = ab('rogue_free_flash', 'Alchemical Flash', '💨', 'ranged', 5.5, 3, 4, 1,
  'FREE ACTION: Blind foe (-3 ATK, -2 DEF, 3–4 dmg) & drop a Smoke Veil at your feet for +5 Stealth Flank!',
  { tacticalTarget: 'enemy', freeAction: true, atkMod: -3, defMod: -2, modTurns: 2, selfSmoke: true, sfx: 'smoke' });

// Ser Alaric
const ALARIC_CLEAVE = ab('knight_strike', 'Steel Cleave', '⚔️', 'melee', 1.8, 8, 13, 0,
  'Measured broadsword slash. Shatters ❄️ Chilled targets for +4 bonus damage!', { shatterChilled: true, sfx: 'sword' });
const ALARIC_CLEAVE_GRIT: AbilityDef = { ...ALARIC_CLEAVE, damageMin: 11, damageMax: 16, description: '[Last Stand] +3 grit damage broadsword slash. Shatters ❄️ Chilled foes for +4 bonus!' };
const ALARIC_CHARGE = ab('knight_charge', 'Shield Charge', '🛡️', 'combo_charge', 1.8, 10, 16, 2,
  'Combo Move + Slam: Knockback 1 tile and ⚡ Stagger foe (breaks Boss Telegraphs!).', { knockback: 1, statusEffect: 'staggered', statusTurns: 1, statusPotency: 1, sfx: 'sword' });
const ALARIC_BASTION = ab('knight_bulwark', 'Bastion Vow', '🏰', 'heal', 2.5, 0, 0, 3,
  'Restore 14 HP, gain 🛡️ Guarded (50% dmg cut), and Taunt nearby enemies.', { healAmount: 14, taunt: true, statusEffect: 'guarded', statusTurns: 1, statusPotency: 1, sfx: 'heal' });
const ALARIC_POMMEL = ab('knight_pommel', 'Pommel Strike', '💫', 'melee', 1.8, 7, 11, 2,
  'Crushing hilt blow that ⚡ Staggers the target and interrupts Boss Telegraphs & Gargoyle Shell!', { statusEffect: 'staggered', statusTurns: 1, statusPotency: 1, sfx: 'sword' });
const ALARIC_RIPOSTE = ab('knight_riposte', 'Iron Riposte', '⚔️', 'buff', 1.5, 0, 0, 2,
  '[Bloodied] Counter-stance: Gain 🛡️ Guarded, +6 HP, and automatically counter the next 2 melee attacks!', { healAmount: 6, riposte: true, statusEffect: 'guarded', statusTurns: 1, statusPotency: 1, bandTag: 'bloodied', sfx: 'sword' });
const ALARIC_UNBREAKABLE = ab('knight_unbreakable', 'Unbreakable Bulwark', '🛡️', 'heal', 2.5, 0, 0, 3,
  '[Last Stand] Emergency rally: +18 HP, 🛡️ Guarded, and Taunt all foes in 4 tiles.', { healAmount: 18, taunt: true, statusEffect: 'guarded', statusTurns: 2, statusPotency: 1, bandTag: 'last_stand', sfx: 'heal' });
const ALARIC_BANNER = ab('knight_banner', 'Banner of Foix', '🚩', 'aoe', 3.0, 16, 24, 3,
  '[Last Stand Ultimate] Plant the 3D Banner of Foix: slams foes, ⚡ Staggers them, and grants allies +3 ATK & +2 DEF aura!', { aoeRadius: 3.0, groundHazard: 'banner', statusEffect: 'staggered', statusTurns: 1, statusPotency: 1, bandTag: 'last_stand', sfx: 'bell' });

// Mireille
const MIREILLE_BOLT = ab('mage_bolt', 'Ember Bolt', '🔥', 'ranged', 7, 8, 14, 0,
  'Hurl a focused bolt of hearth-fire that inflicts 🔥 Burning (4 dmg/t) and ignites Oil patches!', { statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'fire' });
const MIREILLE_NOVA = ab('mage_flare', 'Leyline Nova', '✨', 'aoe', 6, 11, 17, 2,
  'Detonate a resonant sigil across 2.5 tiles. Detonates 🔥 Burning foes for +5 burst damage!', { aoeRadius: 2.5, detonateBurn: true, statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'fire' });
const MIREILLE_FROST = ab('mage_frost', 'Rime-Frost Snare', '❄️', 'aoe', 6.5, 8, 12, 2,
  'Freeze a 2.2-tile ground zone into Alpine Ice, inflicting ❄️ Chilled (-2 Move, -2 DEF — primes Knight Shatter!).', { aoeRadius: 2.2, groundHazard: 'ice', statusEffect: 'chilled', statusTurns: 2, statusPotency: 2, sfx: 'frost' });
const MIREILLE_WARD = ab('mage_ward', 'Aegis Ward', '🔷', 'heal', 6, 0, 0, 2,
  'Weave protective lantern light onto an ally (+12 HP, 🛡️ Guarded, cleanses 1 affliction).', { healAmount: 12, cleanse: true, statusEffect: 'guarded', statusTurns: 1, statusPotency: 1, sfx: 'heal' });
const MIREILLE_GALE = ab('mage_gale', 'Gale of the Passes', '🌬️', 'aoe', 5.5, 11, 16, 2,
  '[Bloodied] Howling mountain gale blasting all foes back 2 tiles off ridges or into hazards!', { aoeRadius: 2.4, knockback: 2, bandTag: 'bloodied', sfx: 'magic' });
const MIREILLE_STARFALL = ab('mage_starfall', 'Lantern Starfall', '☄️', 'aoe', 7.5, 20, 29, 3,
  '[Last Stand Ultimate] Call down a 3-tile meteor bombard leaving blazing hearth-fire tiles!', { aoeRadius: 3.2, detonateBurn: true, groundHazard: 'fire', statusEffect: 'burning', statusTurns: 2, statusPotency: 5, bandTag: 'last_stand', sfx: 'fire' });

// Benoit
const BENOIT_ARROW = ab('ranger_shot', 'Crag Arrow', '🏹', 'ranged', 8, 8, 13, 0,
  'High-velocity yew shaft. Passive Alpine Vantage adds +3 dmg & +2 range from higher ground!', { sfx: 'bow' });
const BENOIT_ARROW_CRIT: AbilityDef = { ...BENOIT_ARROW, damageMin: 10, damageMax: 16, description: '[Last Stand] Deadeye yew shaft (+2 crit dmg) with Alpine Vantage high-ground mastery.' };
const BENOIT_STRAFE = ab('ranger_strafe', 'Strafe Shot', '💨', 'combo_strafe', 7.5, 9, 15, 2,
  'Combo Move + Shot: Emerald tiles show clear LoS stops, Amber tiles show hindered cover.', { sfx: 'bow' });
const BENOIT_PINNING = ab('ranger_pin', 'Pinning Shot', '📌', 'ranged', 8, 7, 11, 2,
  'Skewer a foe’s boots to the earth — deals piercing damage and Roots them in place for 1 turn!', { statusEffect: 'rooted', statusTurns: 1, statusPotency: 1, sfx: 'bow' });
const BENOIT_VOLLEY = ab('ranger_volley', 'Pine-Needle Volley', '🌲', 'aoe', 7.5, 9, 14, 3,
  'Rain barbed arrows across a cluster of foes, inflicting 🩸 Bleeding (3 dmg on move/act).', { aoeRadius: 2.3, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'bow' });
const BENOIT_SNARE = ab('ranger_snare', 'Bear-Iron Snare', '🪤', 'trap', 6.5, 10, 15, 2,
  '[Bloodied] Place a 3D Bear-Iron Snare trap that Roots and Bleeds any enemy stepping near it!', { aoeRadius: 1.5, groundHazard: 'snare', statusEffect: 'rooted', statusTurns: 2, statusPotency: 3, bandTag: 'bloodied', sfx: 'trap' });
const BENOIT_HEARTSEEKER = ab('ranger_heartseeker', 'Heartseeker Draw', '⚡', 'ranged', 9.5, 21, 30, 3,
  '[Last Stand Ultimate] 9-tile piercing broadhead that skewers every foe along its flight line!', { pierceLine: true, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 5, bandTag: 'last_stand', sfx: 'bow' });

// Brother Tomas
const TOMAS_CENSER = ab('cleric_smite', 'Radiant Censer', '☀️', 'ranged', 5.5, 7, 12, 0,
  'Solar radiance dealing +4 bonus damage to Undead & Coven (Passive Consecrated Censer).', { sfx: 'bell' });
const TOMAS_BENEDICTION = ab('cleric_mend', 'Hearth Benediction', '💚', 'heal', 6.5, 0, 0, 1,
  'Restore 18 HP and cleanse 🌑 Hexed & negative afflictions from an ally within 6.5 tiles.', { healAmount: 18, cleanse: true, sfx: 'heal' });
const TOMAS_DAWN = ab('cleric_sanctify', 'Dawn Consecration', '🔔', 'aoe', 5.5, 10, 16, 3,
  'Sacred wave that heals allies inside (+10 HP) while searing and 🔥 Burning all enemies!', { aoeRadius: 2.6, healAmount: 10, statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'bell' });
const TOMAS_BELL = ab('cleric_bell', 'Tolling Bell', '🔊', 'ranged', 6.0, 8, 13, 2,
  'Resonant abbey chime that ⚡ Staggers target and shatters Corvin’s Harmonic Ward & Gargoyle Shell!', { dispel: true, statusEffect: 'staggered', statusTurns: 1, statusPotency: 1, sfx: 'bell' });
const TOMAS_CHAIN = ab('cleric_chain', 'Sanctuary Chain', '⛓️', 'heal', 6.5, 0, 0, 3,
  '[Bloodied] Link target ally with Tomas: +12 HP, 🛡️ Guarded, and splits incoming damage (-30%).', { healAmount: 12, damageSplit: true, statusEffect: 'guarded', statusTurns: 2, statusPotency: 1, bandTag: 'bloodied', sfx: 'heal' });
const TOMAS_MIRACLE = ab('cleric_miracle', 'Miracle of the Warm Hearth', '🌅', 'heal', 9, 0, 0, 4,
  '[Last Stand Ultimate] Revives fallen allies, heals the ENTIRE party +24 HP, cleanses all hexes, and grants 🛡️ Guarded!', { healAmount: 24, reviveAllies: true, cleanse: true, statusEffect: 'guarded', statusTurns: 2, statusPotency: 1, bandTag: 'last_stand', sfx: 'bell' });

// Corinne
const CORINNE_DIRKS = ab('rogue_stab', 'Twin Dirks', '🗡️', 'melee', 1.8, 9, 15, 0,
  'Lightning double-cut inflicting 🩸 Bleeding (+5 dmg when flanking or attacking from Smoke!).', { statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'sword' });
const CORINNE_LUNGE = ab('rogue_lunge', 'Shadow Lunge', '⚡', 'combo_charge', 1.8, 12, 18, 2,
  'Combo Dash + Flank Strike dealing heavy damage and 🩸 Bleeding.', { statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'sword' });
const CORINNE_BODKIN = ab('rogue_knife', 'Throwing Bodkin', '🎯', 'ranged', 6.0, 8, 13, 1,
  'Weighted iron bodkin — guaranteed CRIT & +5 bonus damage vs 🩸 Bleeding or ⚡ Staggered foes!', { bonusVsBleed: true, sfx: 'bow' });
const CORINNE_CALTROPS = ab('rogue_caltrops', 'Caltrop Scatter', '✴️', 'trap', 5.0, 7, 11, 2,
  'Scatter a 3-tile spike strip that 🩸 Bleeds & slows enemies crossing through it.', { aoeRadius: 2.0, groundHazard: 'caltrops', statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'trap' });
const CORINNE_SMOKE = ab('rogue_smoke', 'Chimney Smoke Bomb', '💨', 'aoe', 5.0, 4, 6, 2,
  '[Bloodied] Drop a LoS-blocking Smoke Cloud (2t) enabling Stealth Flanking (+5 dmg) & 🛡️ Guarded!', { aoeRadius: 2.0, healAmount: 8, groundHazard: 'smoke', statusEffect: 'guarded', statusTurns: 1, statusPotency: 1, bandTag: 'bloodied', sfx: 'smoke' });
const CORINNE_COUP = ab('rogue_execute', "Cutpurse's Coup de Grâce", '💀', 'combo_charge', 2.2, 22, 32, 3,
  '[Last Stand Ultimate] Lethal shadowstep strike — scoring a kill RESETS cooldown & grants a Free Move!', { bonusVsBleed: true, resetOnKill: true, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 5, bandTag: 'last_stand', sfx: 'sword' });

export const HERO_CLASSES: Record<HeroClassId, HeroClassDef> = {
  knight: {
    id: 'knight', name: 'Ser Alaric', title: 'Oathsworn Knight of Foix', classTag: 'Knight',
    modelAsset: 'fantasy_knight', portraitEmoji: '🛡️', accentColor: '#d97706',
    baseHp: 48, baseMove: 5, baseDef: 15, baseAtk: 4,
    lore: 'Veteran of the Pyrenean border marches. Holds the line with kite shield and broadsword.',
    passiveName: 'Pyrenean Bulwark', passiveDesc: 'Adjacent allies take 25% less damage from all attacks.',
    startingWeapon: 'wpn_foix_broadsword', startingArmor: 'arm_fluted_cuirass',
    abilities: [ALARIC_CLEAVE, ALARIC_CHARGE, ALARIC_BASTION, ALARIC_POMMEL],
    freeAbility: ALARIC_FREE, bloodiedAbility: ALARIC_RIPOSTE, lastStandAbility: ALARIC_BANNER,
    bands: {
      stalwart: { moveDelta: 0, atkDelta: 0, defDelta: 0, abilities: [ALARIC_CLEAVE, ALARIC_CHARGE, ALARIC_BASTION, ALARIC_POMMEL] },
      bloodied: { moveDelta: -1, atkDelta: 1, defDelta: 2, abilities: [ALARIC_CLEAVE, ALARIC_RIPOSTE, ALARIC_POMMEL, ALARIC_BASTION] },
      last_stand: { moveDelta: -1, atkDelta: 3, defDelta: 3, abilities: [ALARIC_CLEAVE_GRIT, ALARIC_RIPOSTE, ALARIC_UNBREAKABLE, ALARIC_BANNER] },
    },
  },
  mage: {
    id: 'mage', name: 'Mireille of Toulouse', title: 'Lantern Arcanist', classTag: 'Arcanist',
    modelAsset: 'fantasy_mage', portraitEmoji: '🔮', accentColor: '#6366f1',
    baseHp: 34, baseMove: 5, baseDef: 12, baseAtk: 5,
    lore: 'Scholar expelled from Toulouse for studying the pre-Roman ley geometry carved into Montaillou stone.',
    passiveName: 'Ley-Resonance', passiveDesc: 'Casting on high ground or near a Hearth-Stone/brazier ticks 1 active cooldown down by 1.',
    startingWeapon: 'wpn_lantern_staff', startingArmor: 'arm_indigo_mantle',
    abilities: [MIREILLE_BOLT, MIREILLE_NOVA, MIREILLE_FROST, MIREILLE_WARD],
    freeAbility: MIREILLE_FREE, bloodiedAbility: MIREILLE_GALE, lastStandAbility: MIREILLE_STARFALL,
    bands: {
      stalwart: { moveDelta: 0, atkDelta: 0, defDelta: 0, abilities: [MIREILLE_BOLT, MIREILLE_NOVA, MIREILLE_FROST, MIREILLE_WARD] },
      bloodied: { moveDelta: -1, atkDelta: 1, defDelta: 1, abilities: [MIREILLE_BOLT, MIREILLE_GALE, MIREILLE_FROST, MIREILLE_WARD] },
      last_stand: { moveDelta: 0, atkDelta: 3, defDelta: 0, abilities: [MIREILLE_BOLT, MIREILLE_GALE, MIREILLE_NOVA, MIREILLE_STARFALL] },
    },
  },
  ranger: {
    id: 'ranger', name: 'Benoit the Crag-Walker', title: 'Pyrenean Longbowman', classTag: 'Ranger',
    modelAsset: 'fantasy_ranger', portraitEmoji: '🏹', accentColor: '#16a34a',
    baseHp: 40, baseMove: 6, baseDef: 13, baseAtk: 5,
    lore: 'Shepherd-turned-tracker who knows every wolf trail and smuggler cleft between Valfoix and the high snowline.',
    passiveName: 'Alpine Vantage', passiveDesc: 'Shooting from higher elevation grants +3 damage and +2 tile range.',
    startingWeapon: 'wpn_yew_longbow', startingArmor: 'arm_wolf_fur_jerkin',
    abilities: [BENOIT_ARROW, BENOIT_STRAFE, BENOIT_PINNING, BENOIT_VOLLEY],
    freeAbility: BENOIT_FREE, bloodiedAbility: BENOIT_SNARE, lastStandAbility: BENOIT_HEARTSEEKER,
    bands: {
      stalwart: { moveDelta: 0, atkDelta: 0, defDelta: 0, abilities: [BENOIT_ARROW, BENOIT_STRAFE, BENOIT_PINNING, BENOIT_VOLLEY] },
      bloodied: { moveDelta: 0, atkDelta: 1, defDelta: 1, abilities: [BENOIT_ARROW, BENOIT_STRAFE, BENOIT_SNARE, BENOIT_VOLLEY] },
      last_stand: { moveDelta: -1, atkDelta: 3, defDelta: 0, abilities: [BENOIT_ARROW_CRIT, BENOIT_SNARE, BENOIT_STRAFE, BENOIT_HEARTSEEKER] },
    },
  },
  cleric: {
    id: 'cleric', name: 'Brother Tomas', title: 'Censer Cleric of Sainte-Croix', classTag: 'Cleric',
    modelAsset: 'fantasy_cleric', portraitEmoji: '☀️', accentColor: '#eab308',
    baseHp: 42, baseMove: 5, baseDef: 14, baseAtk: 3,
    lore: 'Relic-keeper carrying a consecrated sun-monstrance and silver incense censer against the Black Hearth.',
    passiveName: 'Consecrated Censer', passiveDesc: 'Radiant hits deal +4 bonus damage to Undead & Coven; heals always cleanse 🌑 Hexed.',
    startingWeapon: 'wpn_sun_monstrance', startingArmor: 'arm_abbey_vestments',
    abilities: [TOMAS_CENSER, TOMAS_BENEDICTION, TOMAS_DAWN, TOMAS_BELL],
    freeAbility: TOMAS_FREE, bloodiedAbility: TOMAS_CHAIN, lastStandAbility: TOMAS_MIRACLE,
    bands: {
      stalwart: { moveDelta: 0, atkDelta: 0, defDelta: 0, abilities: [TOMAS_CENSER, TOMAS_BENEDICTION, TOMAS_DAWN, TOMAS_BELL] },
      bloodied: { moveDelta: -1, atkDelta: 1, defDelta: 2, abilities: [TOMAS_CENSER, TOMAS_BENEDICTION, TOMAS_CHAIN, TOMAS_BELL] },
      last_stand: { moveDelta: -1, atkDelta: 2, defDelta: 2, abilities: [TOMAS_CENSER, TOMAS_BENEDICTION, TOMAS_DAWN, TOMAS_MIRACLE] },
    },
  },
  rogue: {
    id: 'rogue', name: 'Corinne Ash-Step', title: 'Valfoix Cutpurse & Scout', classTag: 'Rogue',
    modelAsset: 'fantasy_rogue', portraitEmoji: '🗡️', accentColor: '#e11d48',
    baseHp: 37, baseMove: 7, baseDef: 14, baseAtk: 6,
    lore: 'Former lockpick of Valfoix market square who slipped into the hills ahead of the bailiff’s men.',
    passiveName: 'Back-Alley Opportunist', passiveDesc: '+5 Flanking damage when an ally is adjacent to target OR striking from Smoke/Stealth.',
    startingWeapon: 'wpn_twin_dirks', startingArmor: 'arm_shadow_leathers',
    abilities: [CORINNE_DIRKS, CORINNE_LUNGE, CORINNE_BODKIN, CORINNE_CALTROPS],
    freeAbility: CORINNE_FREE, bloodiedAbility: CORINNE_SMOKE, lastStandAbility: CORINNE_COUP,
    bands: {
      stalwart: { moveDelta: 0, atkDelta: 0, defDelta: 0, abilities: [CORINNE_DIRKS, CORINNE_LUNGE, CORINNE_BODKIN, CORINNE_CALTROPS] },
      bloodied: { moveDelta: 0, atkDelta: 1, defDelta: 1, abilities: [CORINNE_DIRKS, CORINNE_SMOKE, CORINNE_BODKIN, CORINNE_CALTROPS] },
      last_stand: { moveDelta: -1, atkDelta: 3, defDelta: 1, abilities: [CORINNE_DIRKS, CORINNE_SMOKE, CORINNE_LUNGE, CORINNE_COUP] },
    },
  },
};

export const HERO_CLASS_LIST: HeroClassDef[] = [
  HERO_CLASSES.knight, HERO_CLASSES.mage, HERO_CLASSES.ranger, HERO_CLASSES.cleric, HERO_CLASSES.rogue,
];
