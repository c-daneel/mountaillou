import type { OstalId, ProfessionId, TimePhase } from '../core/types';
export interface ProfessionDef { id: ProfessionId; name: string; icon: string; subtitle: string; }
export interface CraftRecipeDef {
  id: string; profession: ProfessionId; minLevel: number; name: string; resultItemId: string; qty: number;
  goldCost: number; xpReward: number; materials: Array<{ itemId: string; qty: number }>;
}
export interface OstalDef { id: OstalId; name: string; leader: string; location: string; perkDesc: string; }
export const PROFESSION_DEFS: ProfessionDef[] = [
  { id: 'herbalism', name: 'Alpine Herbalism', icon: '🌿', subtitle: 'Poultices & mountain tinctures inspired by Béatrice de Planissoles' },
  { id: 'cooking', name: 'Hearth Cooking', icon: '🍲', subtitle: 'Pyrenean foganha meals restoring vigor & out-of-combat regen' },
  { id: 'woolcraft', name: 'Shepherding & Woolcraft', icon: '🧶', subtitle: 'Transhumance fleece cloaks & Yellow-Cross Inquisition disguises' },
  { id: 'smithing', name: 'Silver-Smithing', icon: '⚒️', subtitle: 'Ariège iron & Roman silver wards forged against the Black Hearth' },
];
export const CRAFT_RECIPES: CraftRecipeDef[] = [
  { id: 'rec_rue_poultice', profession: 'herbalism', minLevel: 1, name: 'Mountain Rue Poultice', resultItemId: 'con_rue_poultice', qty: 1, goldCost: 5, xpReward: 24, materials: [{ itemId: 'mat_mountain_rue', qty: 1 }] },
  { id: 'rec_rowan_tonic', profession: 'herbalism', minLevel: 1, name: 'Rowanberry Healing Tonic', resultItemId: 'con_rowan_tonic', qty: 1, goldCost: 8, xpReward: 26, materials: [{ itemId: 'mat_frost_lavender', qty: 1 }] },
  { id: 'rec_gentian_draught', profession: 'herbalism', minLevel: 2, name: 'Golden Gentian Draught', resultItemId: 'con_gentian_draught', qty: 1, goldCost: 12, xpReward: 34, materials: [{ itemId: 'mat_golden_gentian', qty: 1 }, { itemId: 'mat_ironroot', qty: 1 }] },
  { id: 'rec_beeswax_votive', profession: 'herbalism', minLevel: 1, name: 'Pyrenean Beeswax Votives', resultItemId: 'con_beeswax_votive', qty: 2, goldCost: 6, xpReward: 28, materials: [{ itemId: 'mat_pyrenean_beeswax', qty: 1 }] },
  { id: 'rec_fadas_dew_draught', profession: 'herbalism', minLevel: 2, name: "Fadas' Moss-Dew Draught", resultItemId: 'con_fadas_dew_draught', qty: 1, goldCost: 16, xpReward: 44, materials: [{ itemId: 'mat_fadas_spring_moss', qty: 1 }, { itemId: 'mat_frost_lavender', qty: 1 }] },
  { id: 'rec_hearth_bread', profession: 'cooking', minLevel: 1, name: 'Warm Rye Hearth-Loaf', resultItemId: 'con_hearth_bread', qty: 2, goldCost: 4, xpReward: 20, materials: [{ itemId: 'mat_ewe_tomme', qty: 1 }] },
  { id: 'rec_mutton_stew', profession: 'cooking', minLevel: 1, name: 'Foganha Venison & Chestnut Stew', resultItemId: 'con_mutton_chestnut_stew', qty: 1, goldCost: 8, xpReward: 28, materials: [{ itemId: 'mat_raw_venison', qty: 1 }, { itemId: 'mat_ewe_tomme', qty: 1 }] },
  { id: 'rec_trout_broth', profession: 'cooking', minLevel: 2, name: 'Ariège Herb & Gentian Broth', resultItemId: 'con_trout_herb_broth', qty: 1, goldCost: 10, xpReward: 34, materials: [{ itemId: 'mat_raw_venison', qty: 1 }, { itemId: 'mat_golden_gentian', qty: 1 }] },
  { id: 'rec_salted_ration', profession: 'cooking', minLevel: 1, name: 'Salted Transhumance Rations', resultItemId: 'con_salted_transhumance_ration', qty: 2, goldCost: 8, xpReward: 32, materials: [{ itemId: 'mat_raw_venison', qty: 1 }, { itemId: 'mat_aragon_rock_salt', qty: 1 }] },
  { id: 'rec_honeyed_hearth_cake', profession: 'cooking', minLevel: 2, name: 'Honeyed Communal Hearth-Cake', resultItemId: 'con_honeyed_hearth_cake', qty: 2, goldCost: 10, xpReward: 38, materials: [{ itemId: 'mat_ewe_tomme', qty: 1 }, { itemId: 'mat_pyrenean_beeswax', qty: 1 }] },
  { id: 'rec_yellow_cross_hood', profession: 'woolcraft', minLevel: 1, name: 'Pamiers Penitent Cowl', resultItemId: 'arm_yellow_cross_hood', qty: 1, goldCost: 12, xpReward: 26, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 1 }] },
  { id: 'rec_yellow_cross', profession: 'woolcraft', minLevel: 1, name: 'Yellow-Cross Penitent Mantle', resultItemId: 'arm_yellow_cross_mantle', qty: 1, goldCost: 18, xpReward: 36, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 2 }] },
  { id: 'rec_yellow_cross_robe', profession: 'woolcraft', minLevel: 1, name: 'Yellow-Cross Penitent Tunic', resultItemId: 'arm_yellow_cross_robe', qty: 1, goldCost: 22, xpReward: 38, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 2 }] },
  { id: 'rec_indigo_fulled_cloak', profession: 'woolcraft', minLevel: 2, name: 'Indigo-Fulled Lavoir Mantle', resultItemId: 'arm_indigo_mantle', qty: 1, goldCost: 20, xpReward: 42, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 2 }, { itemId: 'mat_aragon_rock_salt', qty: 1 }] },
  { id: 'rec_waxed_bearhide_cloak', profession: 'woolcraft', minLevel: 3, name: 'Waxed Mountain Bearhide Cloak', resultItemId: 'arm_bearhide_cloak', qty: 1, goldCost: 28, xpReward: 48, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 2 }, { itemId: 'mat_pyrenean_beeswax', qty: 1 }] },
  { id: 'rec_shepherd_gloves', profession: 'woolcraft', minLevel: 2, name: 'Lanolin Fleece Mittens', resultItemId: 'arm_shepherd_gloves', qty: 1, goldCost: 16, xpReward: 32, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 1 }, { itemId: 'mat_mountain_rue', qty: 1 }] },
  { id: 'rec_shepherd_cloak', profession: 'woolcraft', minLevel: 2, name: 'Montaillou Shepherd Wool Cloak', resultItemId: 'arm_shepherd_wool_cloak', qty: 1, goldCost: 26, xpReward: 42, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 2 }, { itemId: 'mat_mountain_rue', qty: 1 }] },
  { id: 'rec_shepherd_mail', profession: 'woolcraft', minLevel: 3, name: 'Pyrenean Patou-Wool Gambeson', resultItemId: 'arm_shepherd_wool_mail', qty: 1, goldCost: 34, xpReward: 48, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 3 }, { itemId: 'mat_frost_lavender', qty: 1 }] },
  { id: 'rec_good_christian_cord', profession: 'woolcraft', minLevel: 3, name: 'Good Christian Woven Cord', resultItemId: 'ring_good_christian_cord', qty: 1, goldCost: 34, xpReward: 50, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 2 }, { itemId: 'mat_golden_gentian', qty: 1 }] },
  { id: 'rec_silverweave_robe', profession: 'woolcraft', minLevel: 4, name: 'Silver-Thread Arcane Robe', resultItemId: 'arm_silverweave_robe', qty: 1, goldCost: 48, xpReward: 62, materials: [{ itemId: 'mat_pyrenean_fleece', qty: 2 }, { itemId: 'mat_roman_silver_ore', qty: 1 }] },
  { id: 'rec_pitch_oil', profession: 'smithing', minLevel: 1, name: 'Refined Pitch-Oil Flask', resultItemId: 'thr_pitch_oil', qty: 2, goldCost: 8, xpReward: 24, materials: [{ itemId: 'mat_ariege_iron_ore', qty: 1 }] },
  { id: 'rec_charcoal_pitch', profession: 'smithing', minLevel: 1, name: 'Kiln-Refined Charcoal Pitch', resultItemId: 'thr_pitch_oil', qty: 3, goldCost: 6, xpReward: 30, materials: [{ itemId: 'mat_black_pine_charcoal', qty: 1 }] },
  { id: 'rec_poacher_snare', profession: 'smithing', minLevel: 2, name: "Barbed Poacher's Snare", resultItemId: 'thr_poacher_snare', qty: 2, goldCost: 10, xpReward: 36, materials: [{ itemId: 'mat_ariege_iron_ore', qty: 1 }, { itemId: 'mat_black_pine_charcoal', qty: 1 }] },
  { id: 'rec_holy_water', profession: 'smithing', minLevel: 1, name: 'Silver-Capped Holy Phial', resultItemId: 'thr_holy_water', qty: 1, goldCost: 12, xpReward: 28, materials: [{ itemId: 'mat_roman_silver_ore', qty: 1 }] },
  { id: 'rec_valfoix_helm', profession: 'smithing', minLevel: 1, name: 'Valfoix Steel Barbute', resultItemId: 'arm_valfoix_helm', qty: 1, goldCost: 22, xpReward: 36, materials: [{ itemId: 'mat_ariege_iron_ore', qty: 2 }] },
  { id: 'rec_valfoix_legs', profession: 'smithing', minLevel: 2, name: 'Valfoix Studded Greaves', resultItemId: 'arm_valfoix_legs', qty: 1, goldCost: 26, xpReward: 42, materials: [{ itemId: 'mat_ariege_iron_ore', qty: 2 }] },
  { id: 'rec_authie_blade', profession: 'smithing', minLevel: 2, name: 'Authié Silver-Inlaid Blade', resultItemId: 'wpn_authie_silver_blade', qty: 1, goldCost: 42, xpReward: 55, materials: [{ itemId: 'mat_ariege_iron_ore', qty: 2 }, { itemId: 'mat_roman_silver_ore', qty: 1 }] },
  { id: 'rec_silverweave_circlet', profession: 'smithing', minLevel: 3, name: 'Occitan Silver Circlet', resultItemId: 'arm_silverweave_head', qty: 1, goldCost: 36, xpReward: 54, materials: [{ itemId: 'mat_roman_silver_ore', qty: 2 }] },
  { id: 'rec_sentinel_gauntlets', profession: 'smithing', minLevel: 4, name: 'Gilded Castellan Gauntlets', resultItemId: 'arm_sentinel_gloves', qty: 1, goldCost: 58, xpReward: 68, materials: [{ itemId: 'mat_ariege_iron_ore', qty: 2 }, { itemId: 'mat_roman_silver_ore', qty: 1 }] },
];
export const OSTAL_DEFS: OstalDef[] = [
  { id: 'maury', name: 'Ostal Maury', leader: 'Pierre & Guillaume Maury', location: 'Montaillou & Prades', perkDesc: 'Reveals transhumance mountain tracks & woolcraft tips' },
  { id: 'planissoles', name: 'Ostal de Planissoles', leader: 'Béatrice de Planissoles', location: 'Montaillou Upper Terrace', perkDesc: 'Alpine herbal lore & Carnesses vigil secrets' },
  { id: 'lizier', name: 'Ostal Lizier & Fort', leader: 'Grazide Lizier & Guillaume Fort', location: 'Montaillou Lower Slope', perkDesc: 'Access to hidden night foganha gatherings & solier whispers' },
  { id: 'clergue', name: 'Ostal Clergue', leader: 'Pons, Bernard & Rector Pierre', location: 'Montaillou & Camurac', perkDesc: 'Parish influence & softening Inquisition cordon checks' },
  { id: 'authie', name: 'Authié & Bons Hommes', leader: 'Guillaume Bélibaste & Prades Tavernier', location: 'Gorges de la Frau & Ax', perkDesc: 'Cathar sanctuary clues & peaceful proof against the Black Hearth' },
];
export const getProfessionXpThreshold = (level: number): number => level * 60;
export function getOstalTierLabel(trust: number): { label: string; color: string } {
  if (trust >= 75) return { label: 'Hearth-Sworn', color: '#34d399' };
  if (trust >= 50) return { label: 'Trusted Kin', color: '#38bdf8' };
  if (trust >= 25) return { label: 'Welcomed', color: '#fbbf24' };
  return { label: 'Wary', color: '#94a3b8' };
}
export function getSuspicionTier(suspicion: number, disguised: boolean): { label: string; color: string; desc: string } {
  const eff = disguised ? Math.max(0, suspicion - 25) : suspicion;
  if (eff >= 80) return { label: 'Summoned to Pamiers', color: '#ef4444', desc: 'Inquisition patrols challenge you on sight after curfew.' };
  if (eff >= 55) return { label: 'Yellow-Cross Suspect', color: '#f97316', desc: 'Fournier’s clerks scrutinize your party at border cordons.' };
  if (eff >= 25) return { label: 'Watched by Clerks', color: '#fbbf24', desc: 'Tribunal informants note your movements across Pays d’Aillou.' };
  return { label: 'Unnoticed', color: '#34d399', desc: 'You pass quietly beneath Bishop Fournier’s gaze.' };
}
export function getTimePhase(hours: number): TimePhase {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 5.5 && h < 8.0) return 'dawn';
  if (h >= 8.0 && h < 17.5) return 'day';
  if (h >= 17.5 && h < 20.5) return 'dusk';
  return 'night';
}
export const isNightCurfew = (hours: number): boolean => getTimePhase(hours) === 'night';
export function formatTimeOfDay(hours: number): { clock: string; icon: string; label: string; curfew: boolean } {
  const h = ((hours % 24) + 24) % 24, hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  const clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const phase = getTimePhase(h);
  if (phase === 'dawn') return { clock, icon: '🌅', label: 'Dawn', curfew: false };
  if (phase === 'day') return { clock, icon: '☀️', label: 'Day', curfew: false };
  if (phase === 'dusk') return { clock, icon: '🌇', label: 'Dusk', curfew: false };
  return { clock, icon: '🌙', label: 'Curfew', curfew: true };
}