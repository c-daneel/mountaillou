import type { LightingPreset } from '../core/types';

export interface RegionMusicConfig {
  defaultTrackId: string;
  altTrackId: string;
  combatTrackId: string;
  lighting: LightingPreset;
  dangerLevel: string;
  spawnX: number;
  spawnZ: number;
}

/**
 * Maps all 12 world regions to ALL 12 medieval soundtrack tracks so every song
 * plays naturally across exploration, cities, taverns, dungeons, skirmishes, and bosses.
 */
export const REGION_CONFIG: Record<string, RegionMusicConfig> = {
  montaillou: {
    defaultTrackId: '01_woodsmoke_montaillou',
    altTrackId: '02_thirty_nine_hearths',
    combatTrackId: '10_shieldwall_valfoix',
    lighting: 'golden',
    dangerLevel: 'Safe Hub',
    spawnX: 182,
    spawnZ: 58,
  },
  hamlet_switchback: {
    defaultTrackId: '02_thirty_nine_hearths',
    altTrackId: '01_woodsmoke_montaillou',
    combatTrackId: '09_steel_on_crossroads',
    lighting: 'golden',
    dangerLevel: 'Low',
    spawnX: 167,
    spawnZ: 84,
  },
  shepherd_passes: {
    defaultTrackId: '05_high_shepherd_passes',
    altTrackId: '06_whispering_pine_road',
    combatTrackId: '09_steel_on_crossroads',
    lighting: 'golden',
    dangerLevel: 'Lv 1–2',
    spawnX: 74,
    spawnZ: 44,
  },
  pine_crossroads: {
    defaultTrackId: '06_whispering_pine_road',
    altTrackId: '05_high_shepherd_passes',
    combatTrackId: '09_steel_on_crossroads',
    lighting: 'golden',
    dangerLevel: 'Lv 1–3',
    spawnX: 121,
    spawnZ: 121,
  },
  valfoix: {
    defaultTrackId: '03_market_day_valfoix',
    altTrackId: '04_golden_fleece_tavern',
    combatTrackId: '10_shieldwall_valfoix',
    lighting: 'golden',
    dangerLevel: 'Safe City',
    spawnX: 74,
    spawnZ: 204,
  },
  wheat_farms: {
    defaultTrackId: '05_high_shepherd_passes',
    altTrackId: '01_woodsmoke_montaillou',
    combatTrackId: '10_shieldwall_valfoix',
    lighting: 'golden',
    dangerLevel: 'Lv 2–3',
    spawnX: 40,
    spawnZ: 156,
  },
  river_shrine: {
    defaultTrackId: '08_vespers_sainte_croix',
    altTrackId: '06_whispering_pine_road',
    combatTrackId: '09_steel_on_crossroads',
    lighting: 'twilight',
    dangerLevel: 'Lv 3',
    spawnX: 36,
    spawnZ: 97,
  },
  silver_mines: {
    defaultTrackId: '07_roman_silver_vein',
    altTrackId: '06_whispering_pine_road',
    combatTrackId: '10_shieldwall_valfoix',
    lighting: 'twilight',
    dangerLevel: 'Lv 3–4',
    spawnX: 138,
    spawnZ: 192,
  },
  sunken_abbey: {
    defaultTrackId: '08_vespers_sainte_croix',
    altTrackId: '02_thirty_nine_hearths',
    combatTrackId: '10_shieldwall_valfoix',
    lighting: 'twilight',
    dangerLevel: 'Lv 4',
    spawnX: 188,
    spawnZ: 144,
  },
  watchtower_ridge: {
    defaultTrackId: '06_whispering_pine_road',
    altTrackId: '11_seventh_beacon_burns',
    combatTrackId: '11_seventh_beacon_burns',
    lighting: 'twilight',
    dangerLevel: 'Boss (Lv 4–5)',
    spawnX: 198,
    spawnZ: 210,
  },
  dungeon_mines: {
    defaultTrackId: '07_roman_silver_vein',
    altTrackId: '08_vespers_sainte_croix',
    combatTrackId: '10_shieldwall_valfoix',
    lighting: 'crypt',
    dangerLevel: 'Dungeon Lv 3–4',
    spawnX: 14,
    spawnZ: 22,
  },
  dungeon_crypt: {
    defaultTrackId: '08_vespers_sainte_croix',
    altTrackId: '12_hollow_shepherd_requiem',
    combatTrackId: '12_hollow_shepherd_requiem',
    lighting: 'crypt',
    dangerLevel: 'Final Boss (Lv 5)',
    spawnX: 14,
    spawnZ: 22,
  },
};

export function getRegionConfig(regionId: string): RegionMusicConfig {
  return REGION_CONFIG[regionId] ?? REGION_CONFIG.montaillou;
}

export function syncRegionSpawnsFromWorld(
  regions: Array<{ id: string; zone: string; spawnX?: number; spawnZ?: number; cam?: { x: number; z: number } }>
): void {
  for (const r of regions) {
    const cfg = REGION_CONFIG[r.id];
    if (!cfg || r.zone !== 'overworld') continue;
    const sx = r.spawnX ?? r.cam?.x;
    const sz = r.spawnZ ?? r.cam?.z;
    if (typeof sx === 'number' && Number.isFinite(sx)) cfg.spawnX = sx;
    if (typeof sz === 'number' && Number.isFinite(sz)) cfg.spawnZ = sz;
  }
}
