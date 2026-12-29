import type { EnemyDef } from '../core/types';

const e = (
  asset: string, name: string, role: string, tier: EnemyDef['tier'],
  maxHp: number, moveRange: number, attackRange: number, damageMin: number, damageMax: number,
  defense: number, xpReward: number, goldReward: number, extra: Partial<EnemyDef> = {}
): EnemyDef => ({ asset, name, role, tier, maxHp, moveRange, attackRange, damageMin, damageMax, defense, xpReward, goldReward, ...extra });

export const ENEMY_REGISTRY: Record<string, EnemyDef> = Object.fromEntries(
  [
    e('enemy_dire_wolf', 'Pyrenean Dire Wolf', 'Fast Pack Stalker', 'beast', 36, 6, 1.8, 8, 13, 12, 14, 8),
    e('enemy_wild_boar', 'Tusked Mountain Boar', 'Charging Bruiser', 'beast', 42, 5, 1.8, 9, 14, 13, 16, 10),
    e('enemy_plague_rat', 'Blighted Cellar Rat', 'Scurrying Vermin', 'beast', 28, 6, 1.8, 7, 11, 11, 10, 6),
    e('enemy_giant_spider', 'Cavern Web-Spinner', 'Venomous Arachnid', 'beast', 44, 6, 2.0, 10, 15, 13, 20, 14),
    e('enemy_mountain_bear', 'Corrupted Cave Bear', 'Alpine Apex Miniboss', 'miniboss', 96, 5, 2.0, 14, 22, 15, 48, 42, { lootItemId: 'rel_shepherd_charm' }),
    e('enemy_brigand', 'Road Brigand', 'Ambush Footman', 'soldier', 44, 5, 1.8, 9, 15, 13, 18, 18),
    e('enemy_brigand_archer', 'Brigand Crossbowman', 'Ranged Skirmisher', 'soldier', 34, 5, 7.0, 9, 14, 12, 18, 16),
    e('enemy_coven_acolyte', 'Coven Torch-Acolyte', 'Hex Zealot', 'occult', 42, 5, 5.0, 10, 16, 13, 22, 20),
    e('enemy_coven_witch', 'Black Hearth Witch', 'Blight Hexweaver', 'miniboss', 78, 5, 6.5, 13, 20, 14, 42, 38, { lootItemId: 'con_rowan_tonic' }),
    e('enemy_river_wraith', 'Drowned River Wraith', 'Frost Apparition', 'occult', 52, 6, 4.5, 11, 17, 14, 28, 26),
    e('enemy_skeletal_miner', 'Risen Roman Miner', 'Silver-Vein Undead', 'occult', 50, 5, 1.8, 11, 17, 14, 25, 24),
    e('enemy_crypt_ghoul', 'Catacomb Ghoul', 'Crypt Stalker', 'occult', 48, 6, 1.8, 11, 18, 13, 26, 22),
    e('enemy_abbey_penitent', 'Hollow Abbey Penitent', 'Cursed Bell-Bearer', 'occult', 60, 5, 2.2, 12, 19, 16, 32, 30),
    e('enemy_stone_gargoyle', 'Cloister Stone Gargoyle', 'Winged Sentinel', 'miniboss', 92, 6, 2.0, 14, 22, 17, 52, 48, { lootItemId: 'rel_abbey_rosary' }),
    e('enemy_coven_warlock', 'Master Corvin of the Black Hearth', 'Watchtower Ritual Boss', 'boss', 145, 5, 7.0, 16, 24, 16, 95, 120, { lootItemId: 'rel_corvin_astrolabe', isBoss: true, bossTrackId: '11_seventh_beacon_burns' }),
    e('enemy_wicker_fiend', 'The Hollow Shepherd', 'Final Boss of Montaillou', 'boss', 210, 6, 4.0, 18, 28, 18, 180, 250, { lootItemId: 'rel_hearth_crown', isBoss: true, bossTrackId: '12_hollow_shepherd_requiem' }),
    e('animal_red_deer', 'Pyrenean Red Stag', 'Wildlife', 'beast', 36, 6, 1.7, 7, 12, 11, 9, 8, { lootItemId: 'con_hearth_bread' }),
    e('animal_mountain_goat', 'Pyrenean Izard', 'Wildlife', 'beast', 28, 6, 1.6, 7, 11, 11, 6, 6),
    e('animal_pasture_cow', 'Gascon Pasture Cow', 'Wildlife', 'beast', 44, 4, 1.7, 8, 13, 12, 8, 7, { lootItemId: 'con_hearth_bread' }),
    e('animal_shepherd_dog', 'Pyrenean Shepherd Dog', 'Wildlife', 'beast', 30, 6, 1.6, 8, 12, 11, 6, 5),
    e('npc_sheep_flock', 'Montaillou Ewe', 'Wildlife', 'beast', 20, 4, 1.5, 5, 8, 10, 4, 4, { lootItemId: 'con_hearth_bread' }),
    e('animal_red_squirrel', 'Pine Red Squirrel', 'Wildlife', 'beast', 12, 6, 1.4, 4, 7, 9, 2, 2),
    e('animal_town_rat', 'Town Rat', 'Wildlife', 'beast', 15, 6, 1.4, 5, 8, 9, 3, 3),
    e('animal_wood_spider', 'Forest Wood Spider', 'Wildlife', 'beast', 18, 5, 1.5, 6, 9, 10, 4, 4),
  ].map((x) => [x.asset, x])
);

export function getEnemyDef(asset: string, customLabel?: string): EnemyDef {
  const base = ENEMY_REGISTRY[asset] ?? e(asset, customLabel || 'Mountain Foe', 'Hostile', 'soldier', 42, 5, 1.8, 9, 14, 13, 18, 15);
  return customLabel ? { ...base, name: customLabel } : base;
}
