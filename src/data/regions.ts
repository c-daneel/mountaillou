import type { LightingPreset } from '../core/types';

export interface RegionMusicConfig {
  defaultTrackId: string; altTrackId: string; combatTrackId: string;
  lighting: LightingPreset; dangerLevel: string; spawnX: number; spawnZ: number;
}

const r = (
  defaultTrackId: string, altTrackId: string, combatTrackId: string,
  lighting: LightingPreset, dangerLevel: string, spawnX: number, spawnZ: number
): RegionMusicConfig => ({ defaultTrackId, altTrackId, combatTrackId, lighting, dangerLevel, spawnX, spawnZ });

export const REGION_CONFIG: Record<string, RegionMusicConfig> = {
  montaillou: r('01_woodsmoke_montaillou', '02_thirty_nine_hearths', '10_shieldwall_valfoix', 'golden', 'Safe Hub', 182, 58),
  hamlet_switchback: r('02_thirty_nine_hearths', '01_woodsmoke_montaillou', '09_steel_on_crossroads', 'golden', 'Low', 167, 84),
  shepherd_passes: r('05_high_shepherd_passes', '06_whispering_pine_road', '09_steel_on_crossroads', 'golden', 'Lv 1–2', 74, 44),
  pine_crossroads: r('06_whispering_pine_road', '05_high_shepherd_passes', '09_steel_on_crossroads', 'golden', 'Lv 1–3', 121, 121),
  valfoix: r('03_market_day_valfoix', '04_golden_fleece_tavern', '10_shieldwall_valfoix', 'golden', 'Safe City', 74, 204),
  wheat_farms: r('05_high_shepherd_passes', '01_woodsmoke_montaillou', '10_shieldwall_valfoix', 'golden', 'Lv 2–3', 40, 156),
  river_shrine: r('08_vespers_sainte_croix', '06_whispering_pine_road', '09_steel_on_crossroads', 'twilight', 'Lv 3', 36, 97),
  silver_mines: r('07_roman_silver_vein', '06_whispering_pine_road', '10_shieldwall_valfoix', 'twilight', 'Lv 3–4', 138, 192),
  sunken_abbey: r('08_vespers_sainte_croix', '02_thirty_nine_hearths', '10_shieldwall_valfoix', 'twilight', 'Lv 4', 188, 144),
  watchtower_ridge: r('06_whispering_pine_road', '11_seventh_beacon_burns', '11_seventh_beacon_burns', 'twilight', 'Boss (Lv 4–5)', 198, 210),
  dungeon_mines: r('07_roman_silver_vein', '08_vespers_sainte_croix', '10_shieldwall_valfoix', 'crypt', 'Dungeon Lv 3–4', 14, 22),
  dungeon_crypt: r('08_vespers_sainte_croix', '12_hollow_shepherd_requiem', '12_hollow_shepherd_requiem', 'crypt', 'Final Boss (Lv 5)', 14, 22),
};

export const getRegionConfig = (regionId: string): RegionMusicConfig =>
  REGION_CONFIG[regionId] ?? REGION_CONFIG.montaillou;

export function syncRegionSpawnsFromWorld(
  regions: Array<{ id: string; zone: string; spawnX?: number; spawnZ?: number; cam?: { x: number; z: number } }>
): void {
  for (const reg of regions) {
    const cfg = REGION_CONFIG[reg.id];
    if (!cfg || reg.zone !== 'overworld') continue;
    const sx = reg.spawnX ?? reg.cam?.x;
    const sz = reg.spawnZ ?? reg.cam?.z;
    if (typeof sx === 'number' && Number.isFinite(sx)) cfg.spawnX = sx;
    if (typeof sz === 'number' && Number.isFinite(sz)) cfg.spawnZ = sz;
  }
}
