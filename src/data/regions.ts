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
  montaillou: r('01_woodsmoke_montaillou', '02_thirty_nine_hearths', '10_shieldwall_valfoix', 'golden', 'Safe Hub', 695, 544),
  prades_village: r('02_thirty_nine_hearths', '01_woodsmoke_montaillou', '09_steel_on_crossroads', 'golden', 'Safe Hamlet', 535, 555),
  comus_pastures: r('05_high_shepherd_passes', '01_woodsmoke_montaillou', '09_steel_on_crossroads', 'golden', 'Lv 2', 675, 385),
  camurac_frontier: r('06_whispering_pine_road', '05_high_shepherd_passes', '10_shieldwall_valfoix', 'golden', 'Lv 2–3', 855, 525),
  gorges_de_la_frau: r('06_whispering_pine_road', '08_vespers_sainte_croix', '09_steel_on_crossroads', 'twilight', 'Lv 3–4', 665, 235),
  montsegur_crag: r('08_vespers_sainte_croix', '05_high_shepherd_passes', '11_seventh_beacon_burns', 'twilight', 'Lv 4', 485, 145),
  ax_les_thermes: r('03_market_day_valfoix', '04_golden_fleece_tavern', '10_shieldwall_valfoix', 'golden', 'Safe Town', 455, 815),
  hamlet_switchback: r('02_thirty_nine_hearths', '01_woodsmoke_montaillou', '09_steel_on_crossroads', 'golden', 'Low', 495, 670),
  shepherd_passes: r('05_high_shepherd_passes', '06_whispering_pine_road', '09_steel_on_crossroads', 'golden', 'Lv 1–2', 515, 340),
  pine_crossroads: r('06_whispering_pine_road', '05_high_shepherd_passes', '09_steel_on_crossroads', 'golden', 'Lv 1–3', 375, 525),
  valfoix: r('03_market_day_valfoix', '04_golden_fleece_tavern', '10_shieldwall_valfoix', 'golden', 'Safe City', 205, 219),
  wheat_farms: r('05_high_shepherd_passes', '01_woodsmoke_montaillou', '10_shieldwall_valfoix', 'golden', 'Lv 2–3', 260, 435),
  river_shrine: r('08_vespers_sainte_croix', '06_whispering_pine_road', '09_steel_on_crossroads', 'twilight', 'Lv 3', 575, 445),
  silver_mines: r('07_roman_silver_vein', '06_whispering_pine_road', '10_shieldwall_valfoix', 'twilight', 'Lv 3–4', 765, 795),
  sunken_abbey: r('08_vespers_sainte_croix', '02_thirty_nine_hearths', '10_shieldwall_valfoix', 'twilight', 'Lv 4', 825, 215),
  watchtower_ridge: r('06_whispering_pine_road', '11_seventh_beacon_burns', '11_seventh_beacon_burns', 'twilight', 'Boss (Lv 4–5)', 850, 675),
  dungeon_pass_cavern: r('05_high_shepherd_passes', '08_vespers_sainte_croix', '09_steel_on_crossroads', 'crypt', 'Dungeon Lv 1–2', 84, 150),
  dungeon_crossroads_hideout: r('06_whispering_pine_road', '08_vespers_sainte_croix', '09_steel_on_crossroads', 'crypt', 'Dungeon Lv 1–3', 84, 150),
  dungeon_mill_cellars: r('07_roman_silver_vein', '08_vespers_sainte_croix', '10_shieldwall_valfoix', 'crypt', 'Dungeon Lv 2–3', 84, 150),
  dungeon_river_grotto: r('08_vespers_sainte_croix', '07_roman_silver_vein', '09_steel_on_crossroads', 'crypt', 'Dungeon Lv 3', 84, 150),
  dungeon_mines: r('07_roman_silver_vein', '08_vespers_sainte_croix', '10_shieldwall_valfoix', 'crypt', 'Dungeon Lv 3–4', 84, 152),
  dungeon_abbey_crypt: r('08_vespers_sainte_croix', '02_thirty_nine_hearths', '10_shieldwall_valfoix', 'crypt', 'Dungeon Lv 4', 84, 150),
  dungeon_watchtower_vault: r('06_whispering_pine_road', '11_seventh_beacon_burns', '11_seventh_beacon_burns', 'crypt', 'Dungeon Boss (Lv 4–5)', 84, 150),
  dungeon_crypt: r('08_vespers_sainte_croix', '12_hollow_shepherd_requiem', '12_hollow_shepherd_requiem', 'crypt', 'Final Boss (Lv 5)', 84, 152),
};

export const OVERWORLD_REGION_DUNGEON: Record<string, string> = {
  shepherd_passes: 'dungeon_pass_cavern', pine_crossroads: 'dungeon_crossroads_hideout', wheat_farms: 'dungeon_mill_cellars',
  river_shrine: 'dungeon_river_grotto', silver_mines: 'dungeon_mines', sunken_abbey: 'dungeon_abbey_crypt',
  watchtower_ridge: 'dungeon_watchtower_vault', montaillou: 'dungeon_crypt',
};
export const DUNGEON_PARENT_REGION: Record<string, string> = Object.fromEntries(Object.entries(OVERWORLD_REGION_DUNGEON).map(([k, v]) => [v, k]));
export const isDungeonZone = (zoneId: string): boolean => zoneId.startsWith('dungeon_');

export const getRegionConfig = (regionId: string): RegionMusicConfig => REGION_CONFIG[regionId] ?? REGION_CONFIG.montaillou;

export function syncRegionSpawnsFromWorld(regions: Array<{ id: string; zone: string; spawnX?: number; spawnZ?: number; cam?: { x: number; z: number } }>): void {
  for (const reg of regions) {
    const cfg = REGION_CONFIG[reg.id]; if (!cfg) continue;
    const sx = reg.spawnX ?? (reg.zone === 'overworld' ? reg.cam?.x : undefined), sz = reg.spawnZ ?? (reg.zone === 'overworld' ? reg.cam?.z : undefined);
    if (typeof sx === 'number' && Number.isFinite(sx)) cfg.spawnX = sx;
    if (typeof sz === 'number' && Number.isFinite(sz)) cfg.spawnZ = sz;
  }
}
