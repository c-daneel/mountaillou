import type { HearthBlessingId, HeroClassId, HeroState, InventoryEntry, ItemDef, ShopId } from '../core/types';

export const BAG_GRID_COLS = 8, BAG_GRID_ROWS = 4, BAG_GRID_SLOTS = BAG_GRID_COLS * BAG_GRID_ROWS;
const it = (
  id: string, name: string, slot: ItemDef['slot'], rarity: ItemDef['rarity'],
  icon: string, value: number, description: string, extra: Partial<ItemDef> = {}
): ItemDef => ({ id, name, slot, rarity, icon, value, description, ...extra });

const RAW_ITEMS: ItemDef[] = [
  // Weapons
  it('wpn_foix_broadsword', 'Foix Border Broadsword', 'weapon', 'common', '⚔️', 35, 'Balanced Pyrenean steel forged at Valfoix.', { atkBonus: 2, weight: 4.5 }),
  it('wpn_lantern_staff', 'Toulouse Lantern Stave', 'weapon', 'uncommon', '🪄', 45, 'Oak focus topped with a brass ember-lantern that hums near ley-lines.', { atkBonus: 3, weight: 3.5 }),
  it('wpn_yew_longbow', 'Pyrenean Yew Longbow', 'weapon', 'common', '🏹', 38, 'Seasoned alpine yew strung with waxed linen.', { atkBonus: 2, weight: 2.5 }),
  it('wpn_sun_monstrance', 'Sainte-Croix Monstrance', 'weapon', 'uncommon', '☀️', 52, 'Silver reliquary radiant against shadow and blight.', { atkBonus: 2, hpBonus: 4, hpRegen: 0.08, weight: 3.0 }),
  it('wpn_twin_dirks', 'Valfoix Twin Dirks', 'weapon', 'common', '🗡️', 40, 'Narrow blackened blades balanced for quick thrusts.', { atkBonus: 3, weight: 2.0 }),
  it('wpn_tempered_halberd', "Guilhem's Tempered Longsword", 'weapon', 'uncommon', '⚔️', 85, 'Master-forged Valfoix blade with etched Occitan fuller.', { atkBonus: 4, defBonus: 1, weight: 5.0 }),
  it('wpn_recurve_horn_bow', 'Yew Bow of the High Crag', 'weapon', 'rare', '🏹', 115, 'High-tension alpine shepherd bow carved from mountain ibex horn and yew.', { atkBonus: 4, rangeBonus: 1, passiveId: 'high_crag_chill', passiveText: 'Shots from high ground automatically inflict Chilled (1t).', weight: 2.8 }),
  it('wpn_ley_crystal_rod', 'Lantern of the First Hearth', 'weapon', 'relic', '🪄', 195, 'Ancient hearth-glass focus burning with pre-Roman Montaillou flame.', { atkBonus: 5, hpBonus: 4, hpRegen: 0.18, passiveId: 'lantern_hearth_heal', passiveText: 'Fire spells leave a warm hearth-tile healing allies +3 HP.', weight: 3.2 }),
  it('wpn_silver_blade', 'Roman Silver-Vein Blade', 'weapon', 'relic', '⚔️', 185, 'Quenched in cold alpine snow from pure Roman mine silver.', { atkBonus: 6, passiveId: 'silver_bane', passiveText: 'Ignores Undead Undying Grit and deals +4 Radiant damage to Undead & Coven.', weight: 4.2 }),
  it('wpn_abbey_censer_flail', 'Bell-Bronze Monstrance', 'weapon', 'relic', '☀️', 175, 'Consecrated bell-bronze thurible recovered from Sainte-Croix Reliquary.', { atkBonus: 4, hpBonus: 6, defBonus: 1, hpRegen: 0.15, passiveId: 'monstrance_echo', passiveText: 'Dawn Consecration gains +1 tile radius; Tolling Bell hits 2 adjacent foes.', weight: 4.8 }),
  it('wpn_nightshade_stiletto', "Bailiff's Shadow-Dirks", 'weapon', 'rare', '🗡️', 148, 'Twin razor-fluted blades favored by Valfoix border scouts.', { atkBonus: 5, passiveId: 'bleed_refund_lunge', passiveText: 'Attacks against Bleeding foes refund 1 turn cooldown on Shadow Lunge.', weight: 1.8 }),
  it('wpn_cathar_greatsword', 'Sword of the Seventh Hearth', 'weapon', 'relic', '🔥', 280, 'Ancient Pyrenean blade pulsing with warm amber hearth-light.', { atkBonus: 8, defBonus: 2, hpBonus: 8, passiveId: 'silver_bane', passiveText: 'Deals +4 Hearth-Fire damage to Coven & Undead and ignites critical hits.', weight: 6.5 }),
  it('wpn_penitent_censer', "Penitent's Warm Censer", 'weapon', 'relic', '🕯️', 210, 'Father Bernard’s personal brass censer, warm with forgiven ember.', { atkBonus: 5, hpBonus: 8, hpRegen: 0.24, passiveId: 'monstrance_echo', passiveText: 'Moral reward for shielding Father Bernard: heals grant +2 bonus HP.', weight: 3.5 }),
  it('wpn_authie_silver_blade', 'Sabarthès Silver-Inlaid Blade', 'weapon', 'rare', '⚔️', 165, 'Crafted from Ariège bog-iron and Roman silver; gleams brightly against dark rituals.', { atkBonus: 7, hpBonus: 4, passiveId: 'silver_bane', passiveText: 'Crafted Silver-Smithing blade: deals +4 bonus damage to Occult & Undead.', weight: 4.0 }),
  // Armors
  it('arm_fluted_cuirass', 'Fluted Half-Plate', 'armor', 'common', '🛡️', 50, 'Weathered steel breastplate over mail.', { defBonus: 2, hpBonus: 6, weight: 24.0 }),
  it('arm_indigo_mantle', 'Indigo Scholar Mantle', 'armor', 'common', '🧥', 32, 'Heavy wool cloak stitched with copper sigil thread.', { defBonus: 1, hpBonus: 3, weight: 4.5 }),
  it('arm_wolf_fur_jerkin', 'Wolf-Pelt Jerkin', 'armor', 'common', '🦺', 36, 'Warm mountain leather lined with thick grey fur.', { defBonus: 1, hpBonus: 4, weight: 9.5 }),
  it('arm_abbey_vestments', 'Blessed Abbey Cassock', 'armor', 'uncommon', '👘', 48, 'Reinforced wool vestments worn by traveling monks.', { defBonus: 2, hpBonus: 4, hpRegen: 0.10, weight: 6.5 }),
  it('arm_shadow_leathers', 'Ash-Step Leathers', 'armor', 'common', '🥋', 42, 'Silent boiled leather dyed with chimney soot.', { defBonus: 2, weight: 8.0 }),
  it('arm_valfoix_brigandine', 'Valfoix Studded Brigandine', 'armor', 'uncommon', '🛡️', 95, 'Crimson velvet lined with riveted steel plates from Master Guilhem.', { defBonus: 3, hpBonus: 8, weight: 17.5 }),
  it('arm_silverweave_cloak', 'Silver-Thread Arcane Mantle', 'armor', 'rare', '🧥', 140, 'Woven with fine Occitan silver wire that deflects hexes.', { defBonus: 3, atkBonus: 2, hpBonus: 6, weight: 5.0 }),
  it('arm_bearhide_hauberk', 'Wolf-Alpha Pelt Cloak', 'armor', 'rare', '🐻', 155, 'Thick alpine fur cloak taken from the corrupted beast of the High Pass.', { defBonus: 3, hpBonus: 8, moveBonus: 1, passiveId: 'chill_immune', passiveText: 'Immune to Chilled; +1 Move on Turn 1 of every combat.', weight: 12.0 }),
  it('arm_sentinel_plate', 'Château Castellan Plate', 'armor', 'relic', '🏰', 240, 'Heirloom armor of Montaillou’s ancient mountain watch.', { defBonus: 5, hpBonus: 16, hpRegen: 0.15, weight: 29.0 }),
  it('arm_yellow_cross_mantle', "Penitent's Yellow-Cross Mantle", 'armor', 'uncommon', '🧥', 88, 'Coarse Occitan wool stitched with the double yellow felt cross of Pamiers penitents.', { defBonus: 3, hpBonus: 10, hpRegen: 0.15, passiveId: 'yellow_cross_disguise', passiveText: 'Halves Inquisition Suspicion gains and calms nighttime Tribunal patrols.', weight: 6.0 }),
  it('arm_shepherd_wool_cloak', 'Pyrenean Patou-Wool Cloak', 'armor', 'rare', '🧥', 135, 'Thick unbleached Montaillou fleece spun for transhumance crossings over snowbound cols.', { defBonus: 4, hpBonus: 16, hpRegen: 0.25, weight: 7.5 }),
  // Relics
  it('rel_shepherd_charm', 'Carved Rowan Shepherd Charm', 'relic', 'uncommon', '🪵', 75, 'Old Pyrenean ward against winter spirits and wolves.', { defBonus: 2, hpBonus: 6, hpRegen: 0.12, weight: 0.4 }),
  it('rel_locket_drowned', "Drowned Penitent's Locket", 'relic', 'rare', '💧', 115, 'Cool silver reliquary recovered at the Weeping River Sanctum.', { defBonus: 2, atkBonus: 2, hpBonus: 6, hpRegen: 0.16, weight: 0.5 }),
  it('rel_abbey_rosary', "Abbey Martyr's Rosary", 'relic', 'rare', '📿', 145, 'Cast from the melted bell of Sainte-Croix.', { atkBonus: 2, defBonus: 2, hpBonus: 8, hpRegen: 0.18, passiveId: 'martyr_rosary', passiveText: 'First time dropping below 25% HP per combat, auto-gain Guarded & heal 12 HP.', weight: 0.8 }),
  it('rel_corvin_astrolabe', "Corvin's Acoustic Astrolabe", 'relic', 'relic', '🧭', 220, 'Seven-pointed brass instrument resonating with all seven Hearth-Stones.', { atkBonus: 5, defBonus: 2, passiveId: 'corvin_astrolabe', passiveText: 'Once per combat, first skill costs zero cooldown and gains +2 Range.', weight: 1.8 }),
  it('rel_hearth_crown', 'Ember Crown of Montaillou', 'relic', 'relic', '🔥', 350, 'Cleansed warmth of Montaillou, reclaimed from the Hollow Shepherd.', { atkBonus: 6, defBonus: 4, hpBonus: 14, hpRegen: 0.35, passiveId: 'ember_crown', passiveText: 'Party starts every combat blessed with Warm Hearth (+3 ATK for 2 rounds).', weight: 1.6 }),
  // Rings
  it('ring_soot_sparks', 'Ring of Soot & Sparks', 'ring', 'rare', '💍', 120, 'Blacksmith’s iron band inset with flint and Pyrenean ember-quartz.', { atkBonus: 1, passiveId: 'shove_burn', passiveText: 'Shove deals 4 fire damage and inflicts Burning (primes Leyline Nova!).', weight: 0.2 }),
  it('ring_karst_signet', 'Karst Silver Signet', 'ring', 'uncommon', '💍', 80, 'Roman-era silver band mined beneath the Ariège cliffs.', { defBonus: 1, hpBonus: 5, weight: 0.2 }),
  it('ring_warm_ash', 'Ring of Warm Ash', 'ring', 'rare', '💍', 130, 'Forged from hearth-cinders sealed inside hammered copper.', { atkBonus: 2, hpBonus: 6, hpRegen: 0.22, passiveId: 'warm_ash_regen', passiveText: 'Heal +2 HP at the start of each combat round while Bloodied or Last Stand.', weight: 0.2 }),
  it('ring_inquisitor_seal', "Inquisitor's Silver Seal", 'ring', 'relic', '💍', 180, 'Heavy tribunal signet stamped with seven flames.', { atkBonus: 3, defBonus: 2, hpBonus: 6, passiveId: 'silver_bane', passiveText: 'Moral reward from Inquisitor Matthieu: +4 Radiant damage to Coven & Undead.', weight: 0.2 }),
  it('ring_smuggler_band', "Reynaud's Smuggler Signet", 'ring', 'rare', '💍', 140, 'Awarded for sparing Captain Reynaud; grants +1 Move and agile flanking.', { atkBonus: 2, moveBonus: 1, weight: 0.1 }),
  it('ring_good_christian_cord', 'Braided Good-Christian Cord', 'ring', 'rare', '📿', 125, 'Humble braided linen cord blessed beside an ostal foganha hearth.', { defBonus: 2, hpBonus: 10, hpRegen: 0.20, weight: 0.1 }),
  // Consumables
  it('con_hearth_bread', 'Warm Rye Loaf & Cheese', 'consumable', 'common', '🍞', 10, 'Restores 16 HP to the selected hero.', { healHp: 16, weight: 0.8 }),
  it('con_rowan_tonic', "Beatrice's Rowan & Honey Tonic", 'consumable', 'uncommon', '🧪', 24, 'Restores 28 HP and cures Bleeding immediately.', { healHp: 28, cureBleed: true, weight: 0.6 }),
  it('con_spiced_wine', "Gaston's Spiced Mulled Wine", 'consumable', 'uncommon', '🍷', 30, 'Restores 12 HP and grants +3 Attack & +1 Move for 3 combat turns!', { healHp: 12, buffAtk: 3, buffMove: 1, weight: 1.2 }),
  it('con_elixir_saint', "Anselme's Purifying Elixir", 'consumable', 'rare', '✨', 45, 'Restores 32 HP and cleanses ALL negative statuses (Hexed, Burning, Chilled, Bleeding).', { healHp: 32, cleanseAll: true, weight: 0.5 }),
  it('con_rue_poultice', "Béatrice's Rue Poultice", 'consumable', 'uncommon', '🌿', 28, 'Mountain rue & honey compress: restores 28 HP and cleanses Bleeding & Hexed.', { healHp: 28, cureBleed: true, cleanseAll: true, weight: 0.4 }),
  it('con_gentian_draught', 'Gentian Clarity Draught', 'consumable', 'uncommon', '🧪', 34, 'Bitter alpine gentian tonic: restores 22 HP and grants +2 Attack for combat.', { healHp: 22, buffAtk: 2, weight: 0.5 }),
  it('con_mutton_chestnut_stew', 'Montaillou Hearth Stew', 'consumable', 'uncommon', '🍲', 32, 'Hot mutton & chestnut potage: restores 35 HP and grants hearty Well-Fed vigor.', { healHp: 35, hpRegen: 0.35, weight: 1.0 }),
  it('con_trout_herb_broth', 'Hers-Vif Herb Broth', 'consumable', 'uncommon', '🥣', 26, 'Mountain trout & thyme broth: restores 24 HP and grants +1 Move in combat.', { healHp: 24, buffMove: 1, weight: 0.8 }),
  // Throwables
  it('thr_pitch_oil', 'Pitch Oil Flask', 'throwable', 'common', '🛢️', 18, 'Throw (Rng 5): Coats a 2×2 patch in slippery oil (-2 Move). Any Fire spell ignites the entire patch!', { throwKind: 'oil', weight: 1.0 }),
  it('thr_holy_water', 'Vial of Sainte-Croix Holy Water', 'throwable', 'uncommon', '💧', 28, 'Throw (Rng 5): Radiant splash (12 dmg vs Undead/Coven, cleanses Hexed, strips Undying Grit).', { throwKind: 'holy_water', weight: 0.7 }),
  it('thr_frost_salt', 'Alpine Frost-Salt Bomb', 'throwable', 'uncommon', '❄️', 24, 'Throw (Rng 5): Chills all foes in a 2-tile radius (primes Knight Shatter Cleave!).', { throwKind: 'frost_salt', weight: 1.1 }),
  it('thr_ash_chalk', "Smuggler's Ash-Chalk Bomb", 'throwable', 'uncommon', '💨', 22, 'Throw (Rng 5): Drops a LoS-blocking smoke cloud for 2 turns for a clutch rescue or Rogue ambush.', { throwKind: 'ash_chalk', weight: 0.6 }),
  // Materials
  it('mat_roman_silver_ore', 'Roman Silver Ore', 'material', 'rare', '⛏️', 35, 'Pure argentite vein mined from the Old Roman Silver Mines. Used for +2 Silver-Inlaid Tempering.', { weight: 2.5 }),
  it('mat_black_hearth_ember', 'Black Hearth Ember', 'material', 'relic', '🔥', 80, 'Purified core cinder from cleansed Hearth-Stones or bosses. Used for +3 Hearth-Blessed Tempering.', { weight: 1.5 }),
  it('mat_frost_lavender', 'Pyrenean Frost-Lavender', 'material', 'uncommon', '🌿', 14, 'High-altitude healing herb prized by Beatrice and Master Anselme for brewing tonics.', { weight: 0.2 }),
  it('mat_ironroot', 'Alpine Ironroot', 'material', 'uncommon', '🌱', 16, 'Tough bitter mountain root used in Purifying Elixirs and Frost-Salt alchemy.', { weight: 0.4 }),
  it('mat_mountain_rue', 'Pyrenean Mountain Rue', 'material', 'uncommon', '🌿', 15, 'Aromatic bitter herb kept in Béatrice de Planissoles’s purse for poultices and wards.', { weight: 0.2 }),
  it('mat_golden_gentian', 'Highland Golden Gentian', 'material', 'uncommon', '🌼', 18, 'Tall yellow alpine flower root prized for clarity tonics across the Pays d’Aillou.', { weight: 0.3 }),
  it('mat_pyrenean_fleece', 'Combed Montaillou Fleece', 'material', 'common', '🧶', 12, 'Dense mountain ewe fleece sheared in Comus and Prades for Woolcraft cloaks.', { weight: 0.9 }),
  it('mat_ewe_tomme', "Aged Ewe's-Milk Tomme", 'material', 'common', '🧀', 14, 'Salted Pays d’Aillou mountain cheese aged on pine boards for Hearth Cooking.', { weight: 0.8 }),
  it('mat_raw_venison', 'Pyrenean Game Cut', 'material', 'common', '🍖', 14, 'Lean mountain venison & mutton cuts ready for a simmering ostal cauldron.', { weight: 1.0 }),
  it('mat_ariege_iron_ore', 'Ariège Bog-Iron Ore', 'material', 'common', '🪨', 16, 'Heavy dark ironstone chipped from Gorges de la Frau and quarry cliffs for Smithing.', { weight: 1.8 }),
  // Quest
  it('qst_parish_pass', 'Montaillou Parish Safe-Conduct', 'quest', 'uncommon', '📜', 0, 'Wax-sealed parchment signed by Father Bernard Clergue for the Valfoix gate.', { weight: 0.1 }),
  it('qst_parish_key', 'Tarnished Silver Parish Key', 'quest', 'rare', '🗝️', 0, 'Found wedged in Hearth-Stone #1; fits the Château crypt grate.', { weight: 0.3 }),
  it('qst_smuggler_key', "Reynaud's Smuggler Vault Key", 'quest', 'rare', '🔑', 0, 'Brass key to a hidden smuggler cache beneath Valfoix.', { weight: 0.4 }),
  it('qst_gaston_cask', "Gaston's Spiced Wine Cask", 'quest', 'uncommon', '🛢️', 0, 'Intact oak barrel of Valfoix mulled claret recovered from the Crossroads brigands.', { weight: 8.0 }),
];

export const ITEM_REGISTRY: Record<string, ItemDef> = {};
export const ITEM_WEIGHTS: Record<string, number> = {};
for (const entry of RAW_ITEMS) {
  entry.image = `./textures/items/${entry.id}.png`;
  ITEM_REGISTRY[entry.id] = entry;
  ITEM_WEIGHTS[entry.id] = entry.weight ?? 1.0;
}

export interface ShopDef {
  id: ShopId; name: string; keeper: string; location: string; greeting: string; stock: string[];
  hasForge?: boolean; hasBrewing?: boolean; hasFeast?: boolean; hasBulkSell?: boolean;
}
export const MARKET_STALL_ASSETS = new Set(['terrain_market_stall', 'kit_market_stall_green', 'kit_market_stall_blue']);
export function resolveStallShopId(inst: { asset: string; region?: string; label?: string }): ShopId {
  const lbl = (inst.label || '').toLowerCase();
  if (lbl.includes('wool & linen')) return 'stall_montaillou_wool';
  if (lbl.includes('alpine herb & cheese')) return 'stall_montaillou_herbs';
  if (inst.region === 'montaillou' || lbl.includes('village produce')) return 'stall_montaillou_produce';
  if (inst.region === 'ax_les_thermes' || lbl.includes('ax wool')) return 'stall_ax_wool_spice';
  if (lbl.includes('cheese & grain')) return 'stall_valfoix_cheese';
  if (lbl.includes('ironmonger')) return 'stall_valfoix_iron';
  if (inst.asset === 'kit_market_stall_green' || lbl.includes('green herb')) return 'stall_valfoix_produce';
  if (inst.asset === 'kit_market_stall_blue' || lbl.includes('azure') || lbl.includes('spice')) return 'stall_valfoix_spice';
  return 'stall_valfoix_draper';
}
export const SHOP_REGISTRY: Record<ShopId, ShopDef> = {
  blacksmith: { id: 'blacksmith', name: "Master Guilhem's Forge & Armory", keeper: 'Master Guilhem', location: 'Valfoix NE Quarter', hasForge: true,
    greeting: 'Fine Pyrenean steel, silver-quenched blades, and 3-tier tempering. Bring Roman Silver Ore for +2 Silver-Inlaid work!',
    stock: ['wpn_tempered_halberd', 'wpn_recurve_horn_bow', 'wpn_silver_blade', 'wpn_nightshade_stiletto', 'arm_valfoix_brigandine', 'arm_bearhide_hauberk', 'arm_sentinel_plate', 'ring_karst_signet'] },
  apothecary: { id: 'apothecary', name: "Anselme's Apothecary & Alchemy", keeper: 'Master Anselme', location: 'Valfoix SW Quarter', hasBrewing: true,
    greeting: 'Tinctures, tactical throwable flasks, and silver-woven wards—or bring mountain herbs to brew fresh elixirs.',
    stock: ['con_rowan_tonic', 'con_elixir_saint', 'thr_pitch_oil', 'thr_holy_water', 'thr_frost_salt', 'thr_ash_chalk', 'wpn_ley_crystal_rod', 'arm_silverweave_cloak', 'ring_warm_ash'] },
  herbalist: { id: 'herbalist', name: "Beatrice's Mountain Herbary", keeper: 'Beatrice de Planissoles', location: 'Montaillou Village', hasBrewing: true,
    greeting: 'Take rowan tonic and frost-salt before descending the switchbacks—and bring me Frost-Lavender & Ironroot!',
    stock: ['con_hearth_bread', 'con_rowan_tonic', 'thr_pitch_oil', 'thr_frost_salt', 'rel_shepherd_charm'] },
  tavern: { id: 'tavern', name: 'The Golden Fleece Tavern & Kitchen', keeper: 'Gaston of Valfoix', location: 'Valfoix NW Square', hasFeast: true,
    greeting: 'Sit by the hearth for a hot Pyrenean Hearth-Feast (+6 Max HP & +1 ATK!) or stock up on mulled claret!',
    stock: ['con_hearth_bread', 'con_spiced_wine', 'con_rowan_tonic', 'thr_pitch_oil', 'arm_wolf_fur_jerkin'] },
  peddler: { id: 'peddler', name: "Bertran's Mountain Caravan", keeper: 'Bertran the Peddler', location: 'Switchback Road & Market', hasBulkSell: true,
    greeting: 'Rare rings, road relics, and quick coin for any surplus gear weighing down your pack!',
    stock: ['ring_soot_sparks', 'ring_warm_ash', 'ring_karst_signet', 'thr_ash_chalk', 'thr_holy_water', 'wpn_tempered_halberd', 'rel_shepherd_charm'] },
  stall_montaillou_produce: { id: 'stall_montaillou_produce', name: 'Montaillou Village Produce Stall', keeper: 'Alazaïs Azéma', location: 'Montaillou Village Square',
    greeting: "Fresh ewe's-milk tomme, warm rye loaves, rowan tonics, and mountain herbs gathered above the pastures!",
    stock: ['con_hearth_bread', 'con_rowan_tonic', 'mat_ewe_tomme', 'mat_pyrenean_fleece', 'mat_raw_venison', 'mat_frost_lavender', 'mat_ironroot', 'thr_pitch_oil', 'rel_shepherd_charm'] },
  stall_valfoix_draper: { id: 'stall_valfoix_draper', name: "Master Arnaut's Crimson Cloth Stall", keeper: 'Master Arnaut the Draper', location: 'Valfoix Market Square (NW)',
    greeting: 'Scarlet broadcloth from Carcassonne, fur-lined mountain jerkins, and silver-stitched mantles woven for the winter passes!',
    stock: ['arm_indigo_mantle', 'arm_wolf_fur_jerkin', 'arm_abbey_vestments', 'arm_shadow_leathers', 'arm_valfoix_brigandine', 'arm_silverweave_cloak'] },
  stall_valfoix_produce: { id: 'stall_valfoix_produce', name: "Sibille's Green Herb & Produce Stall", keeper: 'Sibille the Herb-Wife', location: 'Valfoix Market Square (NE)',
    greeting: 'Garlic braids, warm loaves, mountain roots, and fresh frost-lavender—fresher than anything locked in an apothecary jar!',
    stock: ['con_hearth_bread', 'con_spiced_wine', 'con_rowan_tonic', 'mat_frost_lavender', 'mat_ironroot', 'thr_frost_salt'] },
  stall_valfoix_spice: { id: 'stall_valfoix_spice', name: "Raimon's Azure Spice & Trade Stall", keeper: 'Raimon of Perpignan', location: 'Valfoix Market Square (SE)', hasBulkSell: true,
    greeting: 'Catalan spices, mulled claret, alchemical flasks, and silver trade rings hauled over the Pyrenees—plus fair coin for your surplus gear!',
    stock: ['con_spiced_wine', 'con_elixir_saint', 'thr_pitch_oil', 'thr_holy_water', 'thr_ash_chalk', 'ring_karst_signet', 'ring_warm_ash'] },
  stall_montaillou_wool: { id: 'stall_montaillou_wool', name: 'Montaillou Wool & Linen Stall', keeper: 'Guillemette Maury', location: 'Montaillou Village Square',
    greeting: 'Carded Pyrenean fleece, warm shepherd cloaks, and linen bolts spun along the la solane terraces!',
    stock: ['mat_pyrenean_fleece', 'arm_shepherd_wool_cloak', 'arm_indigo_mantle', 'arm_wolf_fur_jerkin', 'rel_shepherd_charm', 'con_hearth_bread'] },
  stall_montaillou_herbs: { id: 'stall_montaillou_herbs', name: 'Alpine Herb & Cheese Stall', keeper: 'Grazide Lizier', location: 'Montaillou Upper Square',
    greeting: 'High-pasture gentian, mountain rue, fresh tomme wheels, and cooling frost-salt from the col!',
    stock: ['mat_ewe_tomme', 'mat_golden_gentian', 'mat_mountain_rue', 'mat_frost_lavender', 'con_gentian_draught', 'thr_frost_salt'] },
  stall_valfoix_cheese: { id: 'stall_valfoix_cheese', name: 'Pyrenean Cheese & Grain Stall', keeper: 'Béranger the Cheesemonger', location: 'Valfoix Market Square (SW)',
    greeting: 'Aged Ariège tomme, warm rye loaves, venison cuts, and hearty chestnut stews straight from the valley farms!',
    stock: ['mat_ewe_tomme', 'mat_raw_venison', 'con_hearth_bread', 'con_mutton_chestnut_stew', 'con_spiced_wine', 'con_rowan_tonic'] },
  stall_valfoix_iron: { id: 'stall_valfoix_iron', name: 'Ariège Ironmonger Stall', keeper: 'Ramon the Tinker', location: 'Valfoix Market Square (E)',
    greeting: 'Tempered blades, hunting bows, oil flasks, and ash chalk forged for mountain roads!',
    stock: ['wpn_tempered_halberd', 'wpn_recurve_horn_bow', 'wpn_nightshade_stiletto', 'thr_pitch_oil', 'thr_ash_chalk', 'ring_soot_sparks'] },
  stall_ax_wool_spice: { id: 'stall_ax_wool_spice', name: 'Ax Thermal Wool & Remedies Stall', keeper: 'Ax Thermal Draper', location: 'Ax-les-Thermes Bath Square',
    greeting: 'Combed mountain fleece, alpine gentian draughts, and hot hearth stews for travelers crossing from Foix to Andorra!',
    stock: ['mat_pyrenean_fleece', 'mat_golden_gentian', 'mat_mountain_rue', 'con_gentian_draught', 'con_mutton_chestnut_stew', 'arm_shepherd_wool_cloak'] },
};
export interface BrewRecipe { id: string; resultItemId: string; qty: number; goldCost: number; materials: Array<{ itemId: string; qty: number }>; }
export const BREW_RECIPES: BrewRecipe[] = [
  { id: 'brew_rowan_tonic', resultItemId: 'con_rowan_tonic', qty: 2, goldCost: 12, materials: [{ itemId: 'mat_frost_lavender', qty: 1 }] },
  { id: 'brew_purifying_elixir', resultItemId: 'con_elixir_saint', qty: 1, goldCost: 20, materials: [{ itemId: 'mat_frost_lavender', qty: 1 }, { itemId: 'mat_ironroot', qty: 1 }] },
  { id: 'brew_frost_salt', resultItemId: 'thr_frost_salt', qty: 2, goldCost: 15, materials: [{ itemId: 'mat_ironroot', qty: 1 }] },
  { id: 'brew_holy_water', resultItemId: 'thr_holy_water', qty: 2, goldCost: 18, materials: [{ itemId: 'mat_frost_lavender', qty: 1 }] },
];
export interface HearthBlessingOption { id: HearthBlessingId; icon: string; name: string; effect: string; }
export const HEARTH_BLESSING_CHOICES: Record<number, { regionName: string; options: [HearthBlessingOption, HearthBlessingOption] }> = {
  1: { regionName: 'High Shepherd Passes (Hearth #1)', options: [{ id: 'surefooted', icon: '🏔️', name: 'Surefooted', effect: '+1 Move on Turn 1 of every combat for all heroes.' }, { id: 'hunters_blood', icon: '🐺', name: "Hunter's Blood", effect: '+3 bonus damage against Beasts (Wolves, Boars, Bears).' }] },
  2: { regionName: 'Whispering Pine Crossroads (Hearth #2)', options: [{ id: 'hearth_spark', icon: '🔥', name: 'Hearth-Spark', effect: '+2 bonus damage on all Fire & Radiant abilities.' }, { id: 'trail_craft', icon: '🌲', name: 'Trail-Craft', effect: 'Resting at Camp brews +1 free Rowan & Honey Tonic.' }] },
  3: { regionName: 'Golden Wheat Farms (Hearth #3)', options: [{ id: 'harvest_vigor', icon: '🌾', name: 'Harvest Vigor', effect: '+8 permanent Max HP to every hero in your company.' }, { id: 'iron_reap', icon: '🛡️', name: 'Iron Reap', effect: '+1 permanent Defense to every hero in your company.' }] },
  4: { regionName: 'Weeping River Shrine (Hearth #4)', options: [{ id: 'clear_waters', icon: '💧', name: 'Clear Waters', effect: 'Party ignores Chilled and Oil movement slows.' }, { id: 'winters_edge', icon: '❄️', name: "Winter's Edge", effect: '+2 bonus damage against Chilled or Bleeding foes.' }] },
  5: { regionName: 'Old Roman Silver Mines (Hearth #5)', options: [{ id: 'silver_tempered', icon: '⛏️', name: 'Silver-Tempered', effect: '+2 Armor Penetration (bonus damage) on all attacks.' }, { id: 'prospectors_eye', icon: '💰', name: "Prospector's Eye", effect: '+35% Silver Deniers earned from fights and chests.' }] },
  6: { regionName: 'Sunken Abbey of Sainte-Croix (Hearth #6)', options: [{ id: 'benediction', icon: '☀️', name: 'Benediction', effect: '+25% Healing received from all spells and tonics.' }, { id: 'unshaken', icon: '🔔', name: 'Unshaken', effect: 'Party becomes immune to Hexed and cooldown drain.' }] },
  7: { regionName: 'Watchtower Ridge (Hearth #7)', options: [{ id: 'beacons_fury', icon: '⚡', name: "Beacon's Fury", effect: 'All abilities start with -1 Cooldown (minimum 0) in the Crypt!' }, { id: 'warm_hearth_aura', icon: '🔥', name: 'Seventh Flame', effect: 'All heroes regenerate +3 HP at the start of every combat round.' }] },
};
export const REGION_CHEST_LOOT: Record<string, { itemId: string; gold: number; bookId?: string; bonusMat?: string }> = {
  shepherd_passes: { itemId: 'wpn_recurve_horn_bow', gold: 45, bookId: 'book_02_seven_warm_stones', bonusMat: 'mat_frost_lavender' },
  pine_crossroads: { itemId: 'ring_soot_sparks', gold: 52, bookId: 'book_03_brigand_orders' },
  wheat_farms: { itemId: 'arm_valfoix_brigandine', gold: 48, bookId: 'book_16_millers_harvest_log' },
  river_shrine: { itemId: 'rel_locket_drowned', gold: 58, bookId: 'book_05_drowned_locket' },
  sunken_abbey: { itemId: 'wpn_abbey_censer_flail', gold: 75, bookId: 'book_08_abbey_chronicle' },
  silver_mines: { itemId: 'ring_karst_signet', gold: 65, bookId: 'book_06_roman_quarry_tablet', bonusMat: 'mat_roman_silver_ore' },
  watchtower_ridge: { itemId: 'arm_sentinel_plate', gold: 90, bookId: 'book_21_corvin_ritual_notes', bonusMat: 'mat_black_hearth_ember' },
  prades_village: { itemId: 'arm_shepherd_wool_cloak', gold: 42, bonusMat: 'mat_pyrenean_fleece' },
  camurac_frontier: { itemId: 'arm_yellow_cross_mantle', gold: 54, bonusMat: 'mat_ariege_iron_ore' },
  comus_pastures: { itemId: 'con_mutton_chestnut_stew', gold: 38, bonusMat: 'mat_ewe_tomme' },
  gorges_de_la_frau: { itemId: 'ring_good_christian_cord', gold: 66, bonusMat: 'mat_golden_gentian' },
  montsegur_crag: { itemId: 'wpn_authie_silver_blade', gold: 85, bookId: 'book_24_authie_gospel_john', bonusMat: 'mat_roman_silver_ore' },
  ax_les_thermes: { itemId: 'con_gentian_draught', gold: 58, bookId: 'book_26_sicre_cobbler_cipher', bonusMat: 'mat_mountain_rue' },
  dungeon_pass_cavern: { itemId: 'arm_shepherd_wool_mail', gold: 55, bonusMat: 'mat_frost_lavender' },
  dungeon_crossroads_hideout: { itemId: 'ring_soot_sparks', gold: 62, bonusMat: 'mat_ironroot' },
  dungeon_mill_cellars: { itemId: 'arm_valfoix_brigandine', gold: 68, bonusMat: 'mat_frost_lavender' },
  dungeon_river_grotto: { itemId: 'rel_locket_drowned', gold: 74, bonusMat: 'mat_ironroot' },
  dungeon_mines: { itemId: 'wpn_silver_blade', gold: 95, bookId: 'book_07_miner_confession', bonusMat: 'mat_roman_silver_ore' },
  dungeon_abbey_crypt: { itemId: 'wpn_abbey_censer_flail', gold: 105, bonusMat: 'mat_black_hearth_ember' },
  dungeon_watchtower_vault: { itemId: 'arm_sentinel_plate', gold: 118, bonusMat: 'mat_black_hearth_ember' },
  dungeon_crypt: { itemId: 'wpn_cathar_greatsword', gold: 140, bookId: 'book_14_bernards_confession', bonusMat: 'mat_black_hearth_ember' },
};
export const HERO_EQUIP_CAPACITY: Record<HeroClassId, number> = { knight: 45, cleric: 36, ranger: 34, rogue: 28, mage: 26 };
export const getItemImagePath = (itemId: string): string => `./textures/items/${itemId}.png`;
export const getItemWeight = (itemId: string): number => ITEM_WEIGHTS[itemId] ?? 1.0;
export interface HeroEquipLoadInfo { current: number; max: number; pct: number; tier: 'Light' | 'Balanced' | 'Heavy'; color: string; }
export function computeHeroEquipLoad(hero: HeroState): HeroEquipLoadInfo {
  const max = HERO_EQUIP_CAPACITY[hero.classId] ?? 32;
  const ids = [hero.weaponId, hero.armorId, hero.relicId, hero.ringId].filter((x): x is string => Boolean(x));
  const current = Math.round(ids.reduce((acc, id) => acc + getItemWeight(id), 0) * 10) / 10;
  const pct = Math.min(100, Math.round((current / max) * 100));
  const tier: HeroEquipLoadInfo['tier'] = pct <= 45 ? 'Light' : pct <= 78 ? 'Balanced' : 'Heavy';
  return { current, max, pct, tier, color: tier === 'Light' ? '#34d399' : tier === 'Balanced' ? '#f59e0b' : '#f87171' };
}
export const computePartyPackWeight = (inventory: InventoryEntry[]): number =>
  Math.round(inventory.reduce((sum, e) => sum + getItemWeight(e.itemId) * e.qty, 0) * 10) / 10;
