import type { EnemyDef } from '../core/types';

const e = (
  asset: string, name: string, role: string, tier: EnemyDef['tier'],
  maxHp: number, moveRange: number, attackRange: number, damageMin: number, damageMax: number,
  defense: number, xpReward: number, goldReward: number, extra: Partial<EnemyDef> = {}
): EnemyDef => ({ asset, name, role, tier, maxHp, moveRange, attackRange, damageMin, damageMax, defense, xpReward, goldReward, ...extra });

export const ENEMY_REGISTRY: Record<string, EnemyDef> = Object.fromEntries(
  [
    e('enemy_dire_wolf', 'Pyrenean Dire Wolf', 'Fast Pack Stalker', 'beast', 22, 6, 1.8, 5, 9, 11, 35, 8),
    e('enemy_wild_boar', 'Tusked Mountain Boar', 'Charging Bruiser', 'beast', 26, 5, 1.8, 6, 10, 12, 40, 10),
    e('enemy_plague_rat', 'Blighted Cellar Rat', 'Scurrying Vermin', 'beast', 18, 6, 1.8, 5, 8, 10, 26, 6),
    e('enemy_giant_spider', 'Cavern Web-Spinner', 'Venomous Arachnid', 'beast', 28, 6, 2.0, 7, 12, 12, 46, 14),
    e('enemy_mountain_bear', 'Corrupted Cave Bear', 'Alpine Apex Miniboss', 'miniboss', 56, 5, 2.0, 10, 16, 13, 110, 42, { lootItemId: 'rel_shepherd_charm' }),
    e('enemy_brigand', 'Road Brigand', 'Ambush Footman', 'soldier', 28, 5, 1.8, 6, 11, 12, 45, 18),
    e('enemy_brigand_archer', 'Brigand Crossbowman', 'Ranged Skirmisher', 'soldier', 22, 4, 6.5, 6, 10, 11, 45, 16),
    e('enemy_coven_acolyte', 'Coven Torch-Acolyte', 'Hex Zealot', 'occult', 26, 5, 4.5, 7, 11, 12, 55, 20),
    e('enemy_coven_witch', 'Black Hearth Witch', 'Blight Hexweaver', 'miniboss', 44, 4, 6.5, 9, 15, 13, 95, 38, { lootItemId: 'con_rowan_tonic' }),
    e('enemy_river_wraith', 'Drowned River Wraith', 'Frost Apparition', 'occult', 34, 6, 4.0, 8, 13, 13, 70, 26),
    e('enemy_skeletal_miner', 'Risen Roman Miner', 'Silver-Vein Undead', 'occult', 32, 4, 1.8, 8, 13, 13, 65, 24),
    e('enemy_crypt_ghoul', 'Catacomb Ghoul', 'Crypt Stalker', 'occult', 30, 6, 1.8, 8, 14, 12, 68, 22),
    e('enemy_abbey_penitent', 'Hollow Abbey Penitent', 'Cursed Bell-Bearer', 'occult', 38, 4, 2.2, 9, 14, 14, 78, 30),
    e('enemy_stone_gargoyle', 'Cloister Stone Gargoyle', 'Winged Sentinel', 'miniboss', 52, 6, 2.0, 10, 16, 15, 115, 48, { lootItemId: 'rel_abbey_rosary' }),
    e('enemy_coven_warlock', 'Master Corvin of the Black Hearth', 'Watchtower Ritual Boss', 'boss', 82, 5, 7.0, 12, 19, 15, 240, 120, { lootItemId: 'rel_corvin_astrolabe', isBoss: true, bossTrackId: '11_seventh_beacon_burns' }),
    e('enemy_wicker_fiend', 'The Hollow Shepherd', 'Final Boss of Montaillou', 'boss', 115, 5, 3.5, 14, 22, 16, 500, 250, { lootItemId: 'rel_hearth_crown', isBoss: true, bossTrackId: '12_hollow_shepherd_requiem' }),
    e('animal_red_deer', 'Pyrenean Red Stag', 'Wildlife', 'beast', 24, 6, 1.7, 5, 8, 10, 26, 8, { lootItemId: 'con_hearth_bread' }),
    e('animal_mountain_goat', 'Pyrenean Izard', 'Wildlife', 'beast', 18, 6, 1.6, 4, 7, 10, 20, 6),
    e('animal_pasture_cow', 'Gascon Pasture Cow', 'Wildlife', 'beast', 30, 4, 1.7, 5, 9, 11, 24, 7, { lootItemId: 'con_hearth_bread' }),
    e('animal_shepherd_dog', 'Pyrenean Shepherd Dog', 'Wildlife', 'beast', 20, 6, 1.6, 5, 8, 10, 20, 5),
    e('npc_sheep_flock', 'Montaillou Ewe', 'Wildlife', 'beast', 14, 4, 1.5, 3, 5, 9, 14, 4, { lootItemId: 'con_hearth_bread' }),
    e('animal_red_squirrel', 'Pine Red Squirrel', 'Wildlife', 'beast', 7, 6, 1.4, 2, 4, 8, 8, 2),
    e('animal_town_rat', 'Town Rat', 'Wildlife', 'beast', 9, 6, 1.4, 2, 5, 8, 10, 3),
    e('animal_wood_spider', 'Forest Wood Spider', 'Wildlife', 'beast', 11, 5, 1.5, 3, 6, 9, 12, 4),
  ].map((x) => [x.asset, x])
);

export function getEnemyDef(asset: string, customLabel?: string): EnemyDef {
  const base = ENEMY_REGISTRY[asset] ?? e(asset, customLabel || 'Mountain Foe', 'Hostile', 'soldier', 28, 5, 1.8, 6, 10, 12, 40, 15);
  return customLabel ? { ...base, name: customLabel } : base;
}
