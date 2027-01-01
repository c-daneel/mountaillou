import type { AbilityDef, EnemyDef } from '../core/types';

const eab = (
  id: string, name: string, icon: string, kind: AbilityDef['kind'], range: number,
  damageMin: number, damageMax: number, cooldown: number, description: string, extra: Partial<AbilityDef> = {}
): AbilityDef => ({ id, name, icon, kind, range, damageMin, damageMax, cooldown, description, ...extra });

const e = (
  asset: string, name: string, role: string, tier: EnemyDef['tier'],
  maxHp: number, moveRange: number, attackRange: number, damageMin: number, damageMax: number,
  defense: number, xpReward: number, goldReward: number, extra: Partial<EnemyDef> = {}
): EnemyDef => ({ asset, name, role, tier, maxHp, moveRange, attackRange, damageMin, damageMax, defense, xpReward, goldReward, ...extra });

export const ENEMY_REGISTRY: Record<string, EnemyDef> = Object.fromEntries(
  [
    e('enemy_dire_wolf', 'Pyrenean Dire Wolf', 'Fast Pack Stalker', 'beast', 36, 6, 1.8, 8, 13, 12, 14, 8, {
      lootPool: ['arm_wolf_hood', 'arm_wolf_gloves', 'arm_wolf_boots'], lootChance: 0.35,
      freeAbility: eab('wolf_howl', 'Pack Howl', '🐺', 'buff', 5.5, 0, 0, 2, 'FREE: Rally self or packmate with +2 ATK & +1 Move.', { freeAction: true, tacticalTarget: 'ally', atkMod: 2, moveMod: 1, modTurns: 2, sfx: 'bell' }),
      abilities: [eab('wolf_fang', 'Hamstring Bite', '🦷', 'melee', 1.8, 8, 13, 0, 'Snapping lunge inflicting Bleeding (+3 pack flank).', { statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'sword' }), eab('wolf_pounce', 'Throat Pounce', '🩸', 'melee', 2.2, 10, 15, 2, 'Ferocious leap — crits Bleeding targets.', { bonusVsBleed: true, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'sword' })],
    }),
    e('enemy_wild_boar', 'Tusked Mountain Boar', 'Charging Bruiser', 'beast', 42, 5, 1.8, 9, 14, 13, 16, 10, {
      freeAbility: eab('boar_bristle', 'Bristle Hide', '🐗', 'buff', 1.5, 0, 0, 2, 'FREE: Harden hide for +2 DEF & +2 ATK.', { freeAction: true, tacticalTarget: 'ally', atkMod: 2, defMod: 2, modTurns: 2, sfx: 'bell' }),
      abilities: [eab('boar_tusk', 'Tusk Thrust', '🐗', 'melee', 1.8, 9, 14, 0, 'Upward tusk gore that knocks foes back 1 tile.', { knockback: 1, sfx: 'sword' }), eab('boar_bash', 'Earth-Shaker Bash', '💥', 'melee', 1.8, 10, 15, 2, 'Headlong slam that Staggers the target.', { statusEffect: 'staggered', statusTurns: 1, statusPotency: 1, knockback: 1, sfx: 'sword' })],
    }),
    e('enemy_plague_rat', 'Blighted Cellar Rat', 'Scurrying Vermin', 'beast', 28, 6, 1.8, 7, 11, 11, 10, 6, {
      freeAbility: eab('rat_scurry', 'Scurrying Dodge', '🐀', 'buff', 1.5, 0, 0, 2, 'FREE: Dart low for +2 Move & +2 DEF.', { freeAction: true, tacticalTarget: 'ally', moveMod: 2, defMod: 2, modTurns: 2, sfx: 'smoke' }),
      abilities: [eab('rat_gnaw', 'Septic Gnaw', '🦷', 'melee', 1.8, 7, 11, 0, 'Filthy bite causing Bleeding.', { statusEffect: 'bleeding', statusTurns: 2, statusPotency: 2, sfx: 'sword' }), eab('rat_spittle', 'Blight Spittle', '☠️', 'ranged', 3.8, 6, 10, 2, 'Spit noxious bile inflicting Hexed & Bleeding.', { statusEffect: 'hexed', statusTurns: 2, statusPotency: 2, sfx: 'magic' })],
    }),
    e('enemy_giant_spider', 'Cavern Web-Spinner', 'Venomous Arachnid', 'beast', 44, 6, 2.0, 10, 15, 13, 20, 14, {
      freeAbility: eab('spider_silk', 'Silk Spit', '🕸️', 'ranged', 5.5, 2, 3, 2, 'FREE: Gum up a foe (-2 DEF, -2 ATK).', { freeAction: true, tacticalTarget: 'enemy', atkMod: -2, defMod: -2, modTurns: 2, sfx: 'smoke' }),
      abilities: [eab('spider_fang', 'Venom Fang', '🕷️', 'melee', 2.0, 10, 15, 0, 'Paralytic bite inflicting Rooted & Bleeding.', { bonusVsBleed: true, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'sword' }), eab('spider_web_trap', 'Spinneret Web-Trap', '🕸️', 'trap', 5.5, 8, 12, 2, 'Spin a sticky snare trap that Roots & Bleeds heroes.', { groundHazard: 'snare', statusEffect: 'rooted', statusTurns: 2, statusPotency: 3, sfx: 'trap' })],
    }),
    e('enemy_mountain_bear', 'Corrupted Cave Bear', 'Alpine Apex Miniboss', 'miniboss', 96, 5, 2.0, 14, 22, 15, 48, 42, {
      lootItemId: 'rel_shepherd_charm', freeAbility: eab('bear_roar', 'Bone-Rattling Roar', '🐻', 'ranged', 4.5, 0, 0, 2, 'FREE: Shake foe resolve (-2 ATK, -2 DEF).', { freeAction: true, tacticalTarget: 'enemy', atkMod: -2, defMod: -2, modTurns: 2, sfx: 'bell' }),
      abilities: [eab('bear_maul', 'Rending Maul', '🐻', 'melee', 2.0, 14, 22, 0, 'Crushing claws that Bleed & shatter Chilled foes.', { shatterChilled: true, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'sword' }), eab('bear_sweep', 'Cleaving Sweep', '💥', 'aoe', 2.2, 13, 20, 2, 'Wide paw arc striking nearby heroes with knockback.', { aoeRadius: 2.2, knockback: 1, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'sword' })],
    }),
    e('enemy_brigand', 'Road Brigand', 'Ambush Footman', 'soldier', 44, 5, 1.8, 9, 15, 13, 18, 18, {
      lootPool: ['arm_valfoix_gloves', 'arm_valfoix_boots', 'arm_valfoix_helm'], lootChance: 0.35,
      freeAbility: eab('brig_sand', 'Dirty Sand & Smoke', '💨', 'ranged', 4.5, 2, 3, 2, 'FREE: Blind foe (-2 ATK, -2 DEF) & drop Smoke cover.', { freeAction: true, tacticalTarget: 'enemy', atkMod: -2, defMod: -2, modTurns: 2, selfSmoke: true, sfx: 'smoke' }),
      abilities: [
        eab('brig_hook', 'Billhook Slash', '⚔️', 'melee', 1.8, 9, 15, 0, 'Hooked polearm cut that yanks target 1 tile closer.', { pull: 1, sfx: 'sword' }),
        eab('brig_caltrops', 'Caltrop Scatter', '✴️', 'trap', 4.5, 6, 9, 2, 'Scatter rusted caltrops that Bleed heroes stepping on them.', { groundHazard: 'caltrops', statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, sfx: 'trap' }),
        eab('brig_riposte', 'Buckler Riposte', '🛡️', 'buff', 1.5, 0, 0, 3, 'Heal +8 HP, gain Guarded & counter the next melee strike.', { healAmount: 8, riposte: true, statusEffect: 'guarded', statusTurns: 1, statusPotency: 1, sfx: 'sword' }),
      ],
    }),
    e('enemy_brigand_archer', 'Brigand Crossbowman', 'Ranged Skirmisher', 'soldier', 34, 5, 7.0, 9, 14, 12, 18, 16, {
      lootPool: ['arm_shadow_hood', 'arm_shadow_gloves', 'arm_wolf_legs'], lootChance: 0.35,
      freeAbility: eab('arch_mark', 'Quarrel Mark', '🎯', 'ranged', 8.5, 2, 3, 1, 'FREE: Mark hero (+3 enemy team dmg, ignores cover, -1 DEF).', { freeAction: true, tacticalTarget: 'enemy', markQuarry: true, defMod: -1, modTurns: 2, sfx: 'bow' }),
      abilities: [
        eab('arch_bolt', 'Pavise Quarrel', '🏹', 'ranged', 7.0, 9, 14, 0, 'Heavy crossbow bolt chilling target (+3 high-ground dmg).', { statusEffect: 'chilled', statusTurns: 2, statusPotency: 2, sfx: 'bow' }),
        eab('arch_pin', 'Pinning Quarrel', '📌', 'ranged', 7.5, 8, 12, 2, 'Iron bolt that Roots the hero in place for 1 turn.', { statusEffect: 'rooted', statusTurns: 1, statusPotency: 1, sfx: 'bow' }),
        eab('arch_snare', "Poacher's Snare", '🪤', 'trap', 5.5, 8, 11, 3, 'Deploy a concealed iron snare along the hero approach.', { groundHazard: 'snare', statusEffect: 'rooted', statusTurns: 2, statusPotency: 3, sfx: 'trap' }),
      ],
    }),
    e('enemy_coven_acolyte', 'Coven Torch-Acolyte', 'Hex Zealot', 'occult', 42, 5, 5.0, 10, 16, 13, 22, 20, {
      lootPool: ['arm_indigo_gloves', 'arm_silverweave_gloves', 'arm_yellow_cross_hood'], lootChance: 0.35,
      freeAbility: eab('acol_oil', 'Pitch-Oil Flask', '🛢️', 'ranged', 5.5, 0, 0, 2, 'FREE: Coat foe tile in Oil (-2 DEF) to ignite with fire!', { freeAction: true, tacticalTarget: 'enemy', defMod: -2, modTurns: 2, groundHazard: 'oil', sfx: 'smoke' }),
      abilities: [eab('acol_brand', 'Hearth-Fire Brand', '🔥', 'ranged', 5.0, 10, 16, 0, 'Searing flame bolt that Burns & ignites Oil patches.', { statusEffect: 'burning', statusTurns: 2, statusPotency: 4, groundHazard: 'fire', sfx: 'fire' }), eab('acol_zeal', 'Ashen Zeal', '💚', 'heal', 5.5, 0, 0, 2, 'Mend a wounded ally (+12 HP) & cleanse afflictions.', { healAmount: 12, cleanse: true, sfx: 'heal' })],
    }),
    e('enemy_coven_witch', 'Black Hearth Witch', 'Blight Hexweaver', 'miniboss', 78, 5, 6.5, 13, 20, 14, 42, 38, {
      lootItemId: 'con_rowan_tonic', freeAbility: eab('witch_shatter', 'Unweave Ward', '🔮', 'ranged', 6.5, 0, 0, 1, 'FREE: Strip Guarded ward from hero & inflict -3 DEF.', { freeAction: true, tacticalTarget: 'enemy', dispel: true, defMod: -3, modTurns: 2, sfx: 'magic' }),
      abilities: [
        eab('witch_hex', 'Blight-Thorn Hex', '🌑', 'ranged', 6.5, 13, 20, 0, 'Curse target with Hexed & Rooted (splashes Hex nearby).', { statusEffect: 'hexed', statusTurns: 2, statusPotency: 1, sfx: 'magic' }),
        eab('witch_nova', 'Black-Ember Nova', '✨', 'aoe', 6.0, 12, 18, 2, 'Detonate Burning foes (+5) & leave blazing hearth-fire.', { aoeRadius: 2.4, detonateBurn: true, groundHazard: 'fire', statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'fire' }),
        eab('witch_mend', 'Siphon Mend', '🔷', 'heal', 5.5, 0, 0, 3, 'Restore +15 HP & weave Guarded onto self or ally.', { healAmount: 15, cleanse: true, statusEffect: 'guarded', statusTurns: 1, statusPotency: 1, sfx: 'heal' }),
      ],
    }),
    e('enemy_river_wraith', 'Drowned River Wraith', 'Frost Apparition', 'occult', 52, 6, 4.5, 11, 17, 14, 28, 26, {
      freeAbility: eab('wraith_mist', 'Drowning Mist', '🌫️', 'ranged', 5.5, 0, 0, 2, 'FREE: Foggy chill sap (-2 ATK, -2 DEF).', { freeAction: true, tacticalTarget: 'enemy', atkMod: -2, defMod: -2, modTurns: 2, sfx: 'frost' }),
      abilities: [eab('wraith_grasp', 'Glacial Grasp', '❄️', 'ranged', 4.5, 11, 17, 0, 'Freezing torrent inflicting Chilled (-2 Move, -2 DEF).', { statusEffect: 'chilled', statusTurns: 2, statusPotency: 2, sfx: 'frost' }), eab('wraith_squall', 'Rime-Frost Squall', '🌊', 'aoe', 5.0, 10, 15, 2, 'Freeze a 2.2-tile zone into Alpine Ice with knockback.', { aoeRadius: 2.2, groundHazard: 'ice', knockback: 1, statusEffect: 'chilled', statusTurns: 2, statusPotency: 2, sfx: 'frost' })],
    }),
    e('enemy_skeletal_miner', 'Risen Roman Miner', 'Silver-Vein Undead', 'occult', 50, 5, 1.8, 11, 17, 14, 25, 24, {
      lootPool: ['arm_fluted_boots', 'arm_valfoix_legs', 'arm_sentinel_boots'], lootChance: 0.35,
      freeAbility: eab('miner_wall', 'Legion Shield-Wall', '🛡️', 'buff', 4.5, 0, 0, 2, 'FREE: Bolster self or ally with +3 DEF & +2 ATK.', { freeAction: true, tacticalTarget: 'ally', atkMod: 2, defMod: 3, modTurns: 2, sfx: 'bell' }),
      abilities: [eab('miner_pick', 'Armor-Piercing Pick', '⛏️', 'melee', 1.8, 11, 17, 0, 'Heavy Roman iron pick ignoring 4 DEF.', { ignoreDef: 4, sfx: 'sword' }), eab('miner_slam', 'Vein-Cracker Slam', '💫', 'melee', 1.8, 12, 18, 2, 'Shatters Chilled foes (+4) & Staggers target.', { shatterChilled: true, statusEffect: 'staggered', statusTurns: 1, statusPotency: 1, ignoreDef: 3, sfx: 'sword' })],
    }),
    e('enemy_crypt_ghoul', 'Catacomb Ghoul', 'Crypt Stalker', 'occult', 48, 6, 1.8, 11, 18, 13, 26, 22, {
      lootPool: ['arm_shadow_boots', 'arm_bearhide_gloves', 'arm_silverweave_boots'], lootChance: 0.35,
      freeAbility: eab('ghoul_scent', 'Blood-Frenzy Stalk', '🩸', 'buff', 1.5, 0, 0, 2, 'FREE: Surge with +3 ATK & +2 Move to hunt wounded prey.', { freeAction: true, tacticalTarget: 'ally', atkMod: 3, moveMod: 2, modTurns: 2, sfx: 'sword' }),
      abilities: [eab('ghoul_claw', 'Ravenous Claw', '🩸', 'melee', 1.8, 11, 18, 0, 'Infectious rend inflicting Bleeding & draining 50% HP.', { statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, lifesteal: 0.5, sfx: 'sword' }), eab('ghoul_feast', 'Carrion Feast', '💀', 'melee', 2.2, 13, 20, 2, 'Guaranteed crit vs Bleeding heroes; drains 65% HP.', { bonusVsBleed: true, statusEffect: 'bleeding', statusTurns: 2, statusPotency: 3, lifesteal: 0.65, sfx: 'sword' })],
    }),
    e('enemy_abbey_penitent', 'Hollow Abbey Penitent', 'Cursed Bell-Bearer', 'occult', 60, 5, 2.2, 12, 19, 16, 32, 30, {
      lootPool: ['arm_abbey_hood', 'arm_abbey_cloak', 'arm_abbey_gloves'], lootChance: 0.35,
      freeAbility: eab('pen_dirge', 'Dirge Benediction', '✨', 'buff', 6.0, 0, 0, 1, 'FREE: Cleanse an ally, restore +7 HP & grant +2 ATK.', { freeAction: true, tacticalTarget: 'ally', healAmount: 7, cleanse: true, atkMod: 2, modTurns: 2, sfx: 'bell' }),
      abilities: [eab('pen_censer', 'Ashen Censer', '🔔', 'melee', 2.2, 12, 19, 0, 'Tolling blow extending active hero cooldowns (+1t).', { drainCooldowns: 1, sfx: 'bell' }), eab('pen_vespers', 'Corrupted Vespers', '🔥', 'aoe', 5.0, 11, 16, 2, 'Dark chant searing heroes while healing nearby allies (+9 HP).', { aoeRadius: 2.5, healAmount: 9, statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'bell' })],
    }),
    e('enemy_stone_gargoyle', 'Cloister Stone Gargoyle', 'Winged Sentinel', 'miniboss', 92, 6, 2.0, 14, 22, 17, 52, 48, {
      lootItemId: 'rel_abbey_rosary', freeAbility: eab('garg_glare', 'Petrifying Glare', '🗿', 'ranged', 5.5, 0, 0, 2, 'FREE: Heavy stone gaze (-2 DEF, -1 Move).', { freeAction: true, tacticalTarget: 'enemy', defMod: -2, moveMod: -1, modTurns: 2, sfx: 'magic' }),
      abilities: [eab('garg_talon', 'Granite Talon', '🗿', 'melee', 2.0, 14, 22, 0, 'Swooping stone claw shattering Chilled foes (+4).', { shatterChilled: true, sfx: 'sword' }), eab('garg_gale', 'Cloister Wing-Gale', '🌬️', 'aoe', 2.6, 13, 19, 2, 'Thunderous wingblast hurling heroes back 2 tiles.', { aoeRadius: 2.3, knockback: 2, sfx: 'magic' })],
    }),
    e('enemy_coven_warlock', 'Master Corvin of the Black Hearth', 'Watchtower Ritual Boss', 'boss', 145, 5, 7.0, 16, 24, 16, 95, 120, {
      lootItemId: 'rel_corvin_astrolabe', isBoss: true, bossTrackId: '11_seventh_beacon_burns',
      freeAbility: eab('corvin_breach', 'Astrolabe Breach', '🔮', 'ranged', 7.5, 0, 0, 1, 'FREE: Strip Guarded, Mark Quarry (+3 dmg) & -2 DEF.', { freeAction: true, tacticalTarget: 'enemy', dispel: true, markQuarry: true, defMod: -2, modTurns: 2, sfx: 'magic' }),
      abilities: [
        eab('corvin_bolt', 'Hearth-Pyre Bolt', '🔥', 'ranged', 7.0, 16, 24, 0, 'Blazing bolt inflicting Burning & igniting Oil.', { statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'fire' }),
        eab('corvin_flare', 'Seventh-Beacon Flare', '☄️', 'aoe', 6.5, 15, 22, 2, 'Detonate Burning heroes (+5) across 2.5 tiles in flame.', { aoeRadius: 2.5, detonateBurn: true, groundHazard: 'fire', statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'fire' }),
        eab('corvin_ward', 'Harmonic Re-Ward', '🔷', 'heal', 2.0, 0, 0, 3, 'Restore +14 HP & weave a fresh Harmonic Ward.', { healAmount: 14, cleanse: true, sfx: 'magic' }),
      ],
    }),
    e('enemy_wicker_fiend', 'The Hollow Shepherd', 'Final Boss of Montaillou', 'boss', 210, 6, 4.0, 18, 28, 18, 180, 250, {
      lootItemId: 'rel_hearth_crown', isBoss: true, bossTrackId: '12_hollow_shepherd_requiem',
      freeAbility: eab('shep_crook', 'Crook Snare', '🌑', 'ranged', 6.5, 0, 0, 1, 'FREE: Yank hero 2 tiles closer & strip -2 DEF.', { freeAction: true, tacticalTarget: 'enemy', pull: 2, defMod: -2, modTurns: 2, sfx: 'magic' }),
      abilities: [eab('shep_reap', 'Ashen Crook Reap', '🌑', 'ranged', 4.0, 18, 28, 0, 'Cursed sweep inflicting Hexed.', { statusEffect: 'hexed', statusTurns: 2, statusPotency: 1, sfx: 'magic' }), eab('shep_tempest', 'Black-Hearth Tempest', '🔥', 'aoe', 5.0, 17, 25, 2, 'Detonate Burning foes (+5) in an ash storm with knockback.', { aoeRadius: 2.6, detonateBurn: true, knockback: 1, statusEffect: 'burning', statusTurns: 2, statusPotency: 4, sfx: 'fire' })],
    }),
    e('animal_red_deer', 'Pyrenean Red Stag', 'Wildlife', 'beast', 36, 6, 1.7, 7, 12, 11, 9, 8, { lootItemId: 'con_hearth_bread', abilities: [eab('stag_horn', 'Antler Gore', '🦌', 'melee', 1.7, 7, 12, 0, 'Sharp antler strike with knockback.', { knockback: 1, sfx: 'sword' })] }),
    e('animal_mountain_goat', 'Pyrenean Izard', 'Wildlife', 'beast', 28, 6, 1.6, 7, 11, 11, 6, 6, { abilities: [eab('goat_butt', 'Crag Headbutt', '🐐', 'melee', 1.6, 7, 11, 0, 'Nimble horn butt with knockback.', { knockback: 1, sfx: 'sword' })] }),
    e('animal_pasture_cow', 'Gascon Pasture Cow', 'Wildlife', 'beast', 44, 4, 1.7, 8, 13, 12, 8, 7, { lootItemId: 'con_hearth_bread' }),
    e('animal_shepherd_dog', 'Pyrenean Shepherd Dog', 'Wildlife', 'beast', 30, 6, 1.6, 8, 12, 11, 6, 5, {
      freeAbility: eab('dog_bark', 'Flock Bark', '🐕', 'buff', 5.0, 0, 0, 2, 'FREE: Rally nearby ally (+2 ATK).', { freeAction: true, tacticalTarget: 'ally', atkMod: 2, modTurns: 2, sfx: 'bell' }),
      abilities: [eab('dog_nip', 'Heel Nip', '🦷', 'melee', 1.6, 8, 12, 0, 'Swift nip causing Bleeding.', { statusEffect: 'bleeding', statusTurns: 2, statusPotency: 2, sfx: 'sword' })],
    }),
    e('npc_sheep_flock', 'Montaillou Ewe', 'Wildlife', 'beast', 20, 4, 1.5, 5, 8, 10, 4, 4, { lootItemId: 'con_hearth_bread' }),
    e('animal_red_squirrel', 'Pine Red Squirrel', 'Wildlife', 'beast', 12, 6, 1.4, 4, 7, 9, 2, 2),
    e('animal_town_rat', 'Town Rat', 'Wildlife', 'beast', 15, 6, 1.4, 5, 8, 9, 3, 3),
    e('animal_wood_spider', 'Forest Wood Spider', 'Wildlife', 'beast', 18, 5, 1.5, 6, 9, 10, 4, 4, { abilities: [eab('wspider_bite', 'Woodland Bite', '🕷️', 'melee', 1.5, 6, 9, 0, 'Venomous nip inflicting Bleeding.', { statusEffect: 'bleeding', statusTurns: 2, statusPotency: 2, sfx: 'sword' })] }),
  ].map((x) => [x.asset, x])
);

export function getEnemyDef(asset: string, customLabel?: string): EnemyDef {
  const base = ENEMY_REGISTRY[asset] ?? e(asset, customLabel || 'Mountain Foe', 'Hostile', 'soldier', 42, 5, 1.8, 9, 14, 13, 18, 15);
  return customLabel ? { ...base, name: customLabel } : base;
}

export function getEnemyAbilities(def?: EnemyDef): AbilityDef[] {
  if (def?.abilities?.length) return def.abilities;
  const rng = def?.attackRange ?? 1.8, dMin = def?.damageMin ?? 8, dMax = def?.damageMax ?? 13;
  return [eab('enemy_basic', rng > 2.5 ? 'Hostile Shot' : 'Hostile Strike', rng > 2.5 ? '🏹' : '⚔️', rng > 2.5 ? 'ranged' : 'melee', rng, dMin, dMax, 0, 'Standard hostile attack.', { sfx: rng > 2.5 ? 'bow' : 'sword' })];
}
