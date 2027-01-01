import type { ArmorEquipSlot, EquipSlot, HearthBlessingId, HeroClassId, HeroState, InventoryEntry, ItemDef, ShopId } from '../core/types';
export const BAG_GRID_COLS = 8, BAG_GRID_ROWS = 4, BAG_GRID_SLOTS = BAG_GRID_COLS * BAG_GRID_ROWS;
export const ARMOR_EQUIP_SLOTS: readonly ArmorEquipSlot[] = ['head', 'torso', 'cloak', 'gloves', 'legs', 'boots'];
export const ALL_EQUIP_SLOTS: readonly EquipSlot[] = ['weapon', 'head', 'torso', 'cloak', 'gloves', 'legs', 'boots', 'relic', 'ring'];
const ARMOR_SLOT_SET = new Set<string>(ARMOR_EQUIP_SLOTS), EQUIP_SLOT_SET = new Set<string>(ALL_EQUIP_SLOTS);
export const isArmorSlot = (s: string): s is ArmorEquipSlot => ARMOR_SLOT_SET.has(s);
export const isEquipSlot = (s: string): s is EquipSlot => EQUIP_SLOT_SET.has(s);
export type HeroGearSlots = Pick<HeroState, 'weaponId' | 'headId' | 'torsoId' | 'cloakId' | 'glovesId' | 'legsId' | 'bootsId' | 'relicId' | 'ringId'>;
export function getHeroSlotId(h: Partial<HeroGearSlots>, slot: EquipSlot): string {
  const k = `${slot}Id` as keyof HeroGearSlots; return (h[k] as string | null | undefined) ?? '';
}
export function setHeroSlotId(h: HeroState, slot: EquipSlot, itemId: string | null): void {
  const val = slot === 'relic' || slot === 'ring' ? (itemId || null) : (itemId || '');
  (h as unknown as Record<string, string | null>)[`${slot}Id`] = val;
}
export const getHeroEquippedIds = (h: Partial<HeroGearSlots>): string[] =>
  ALL_EQUIP_SLOTS.map((s) => getHeroSlotId(h, s)).filter(Boolean);
export function getHeroEquipSignature(h: Pick<HeroState, 'classId'> & Partial<HeroGearSlots>, t: Record<string, number> = {}): string {
  return `${h.classId}|${ALL_EQUIP_SLOTS.map((s) => { const id = getHeroSlotId(h, s); return `${s[0]}:${id}:${id ? (t[id] ?? 0) : 0}`; }).join('|')}`;
}
const it = (
  id: string, name: string, slot: ItemDef['slot'], rarity: ItemDef['rarity'],
  icon: string, value: number, description: string, extra: Partial<ItemDef> = {}
): ItemDef => ({ id, name, slot, rarity, icon, value, description, ...extra });
type PieceTuple = [id: string, name: string, value: number, weight: number, desc: string, extra?: Partial<ItemDef>];
export interface ArmorSetDef { id: string; name: string; rarity: ItemDef['rarity']; items: Record<ArmorEquipSlot, string>; }
const SLOT_ICON: Record<ArmorEquipSlot, string> = { head: '🪖', torso: '🛡️', cloak: '🧥', gloves: '🧤', legs: '👖', boots: '🥾' };
const ARMOR_SET_SPEC: Array<[string, string, ItemDef['rarity'], Record<ArmorEquipSlot, PieceTuple>]> = [
  ['fluted', 'Fluted Half-Plate', 'common', {
    head: ['arm_fluted_helm', 'Fluted Foix Armet', 22, 3.5, 'Visored Foix steel armet lined with quilted linen.', { defBonus: 1, hpBonus: 2 }],
    torso: ['arm_fluted_cuirass', 'Fluted Half-Plate', 44, 9.5, 'Weathered steel breastplate over mail.', { defBonus: 2, hpBonus: 4 }],
    cloak: ['arm_fluted_cloak', 'Foix Marcher Mantle', 16, 1.5, 'Crimson wool half-cloak trimmed in golden border braid.', { hpBonus: 2 }],
    gloves: ['arm_fluted_gloves', 'Fluted Steel Gauntlets', 16, 1.5, 'Articulated border steel gauntlets over buff leather.', { hpBonus: 2 }],
    legs: ['arm_fluted_legs', 'Fluted Cuisse & Greaves', 24, 5.0, 'Steel thigh plates and hinged knee poleyns.', { defBonus: 1, hpBonus: 2 }],
    boots: ['arm_fluted_boots', 'Fluted Iron Sabatons', 18, 3.0, 'Laminated iron foot-plates riveted over march boots.', { hpBonus: 2 }],
  }],
  ['indigo', 'Indigo Scholar', 'common', {
    head: ['arm_indigo_hood', 'Indigo Ley-Scribe Cowl', 14, 0.6, 'Deep Toulouse-dyed wool hood shielding against mountain winds.', { hpBonus: 1, hpRegen: 0.03 }],
    torso: ['arm_indigo_robe', 'Indigo Scholar Houppelande', 26, 1.8, 'Long woad-dyed academic robe stitched with copper thread.', { defBonus: 1, hpBonus: 2 }],
    cloak: ['arm_indigo_mantle', 'Indigo Scholar Mantle', 24, 1.1, 'Heavy wool cloak stitched with copper sigil thread.', { defBonus: 1, hpBonus: 2 }],
    gloves: ['arm_indigo_gloves', 'Copper-Sigil Cuffs', 16, 0.4, 'Embroidered wrist-cuffs traced with ley-line copper wire.', { atkBonus: 1 }],
    legs: ['arm_indigo_legs', 'Toulouse Scholar Chausses', 14, 0.8, 'Tailored madder-burgundy wool hose worn beneath scholar robes.', { hpBonus: 2 }],
    boots: ['arm_indigo_boots', 'Indigo Cordovan Boots', 15, 0.9, 'Supple waxed leather boots stitched for library cobbles and mountain trails.', { hpBonus: 1, hpRegen: 0.03 }],
  }],
  ['wolf', 'Wolf-Pelt Huntsman', 'common', {
    head: ['arm_wolf_hood', 'Crag-Stalker Felt Hood', 15, 0.9, 'Pine-green fulled wool hood sewn for stalking high ridges.', { hpBonus: 2 }],
    torso: ['arm_wolf_fur_jerkin', 'Wolf-Pelt Jerkin', 30, 3.6, 'Warm mountain leather lined with thick grey fur.', { defBonus: 1, hpBonus: 3 }],
    cloak: ['arm_wolf_cloak', 'Grey-Wolf Pelt Cloak', 22, 1.8, 'Thick wolf-fur mantle pinned at the throat with a brass ring.', { defBonus: 1, hpBonus: 2 }],
    gloves: ['arm_wolf_gloves', 'Rawhide Bowyer Bracers', 16, 0.8, 'Stiffened leather archery bracers that guard against bowstring slap.', { atkBonus: 1 }],
    legs: ['arm_wolf_legs', 'Pine-Tanned Hunting Hose', 16, 1.3, 'Briar-proof forest wool breeches reinforced at the knees.', { hpBonus: 2 }],
    boots: ['arm_wolf_boots', 'Crag-Walker Riding Boots', 18, 1.4, 'Tall fur-cuffed mountain boots strapped for scree and snow.', { hpBonus: 2, hpRegen: 0.03 }],
  }],
  ['abbey', 'Blessed Abbey', 'uncommon', {
    head: ['arm_abbey_hood', 'Sainte-Croix Monastic Cowl', 20, 0.7, 'Dark serge hood blessed with abbey frankincense.', { hpBonus: 2, hpRegen: 0.04 }],
    torso: ['arm_abbey_vestments', 'Blessed Abbey Cassock', 38, 2.4, 'Reinforced wool vestments worn by traveling monks.', { defBonus: 1, hpBonus: 3, hpRegen: 0.06 }],
    cloak: ['arm_abbey_cloak', 'Cloister Pilgrim Scapular', 26, 1.1, 'Heavy ash-grey pilgrimage cloak bordered in gilded linen.', { defBonus: 1, hpBonus: 2, hpRegen: 0.04 }],
    gloves: ['arm_abbey_gloves', 'Consecrated Linen Wraps', 18, 0.5, 'Blessed cloth wrist-wraps worn when handling hot censers.', { hpBonus: 2, hpRegen: 0.03 }],
    legs: ['arm_abbey_legs', 'Abbey Wool Chausses', 18, 0.9, 'Warm dark-dyed monastic hose woven at Sainte-Croix.', { hpBonus: 2 }],
    boots: ['arm_abbey_boots', 'Cloister Cobbler Boots', 20, 1.1, 'Thick-soled leather boots built for long Pyrenean pilgrimages.', { hpBonus: 2, hpRegen: 0.03 }],
  }],
  ['shadow', 'Ash-Step Leathers', 'common', {
    head: ['arm_shadow_hood', 'Soot-Dyed Cutpurse Cowl', 16, 0.8, 'Close-fitting dark hood that hides a scout in alley shadow.', { hpBonus: 2 }],
    torso: ['arm_shadow_leathers', 'Ash-Step Leathers', 32, 3.0, 'Silent boiled leather dyed with chimney soot.', { defBonus: 1, hpBonus: 2 }],
    cloak: ['arm_shadow_cloak', 'Oiled Alleyway Cloak', 22, 1.4, 'Weatherproof oilskin cloak shedding rain and lantern glare.', { defBonus: 1, hpBonus: 1 }],
    gloves: ['arm_shadow_gloves', 'Lockpick Leather Bracers', 18, 0.7, 'Supple blackened leather bracers fitted for nimble knife work.', { atkBonus: 1 }],
    legs: ['arm_shadow_legs', 'Ash-Step Soft Chausses', 16, 1.1, 'Charcoal-dyed riding breeches stitched with silent leather knee-pads.', { hpBonus: 2 }],
    boots: ['arm_shadow_boots', 'Crepe-Sole Night Boots', 18, 1.0, 'Soft-soled Valfoix roof-runner boots that muffle every footstep.', { hpBonus: 2 }],
  }],
  ['valfoix', 'Valfoix Studded Brigandine', 'uncommon', {
    head: ['arm_valfoix_helm', 'Valfoix Steel Barbute', 48, 2.8, 'Open-faced steel barbute forged in Master Guilhem’s Valfoix smithy.', { defBonus: 1, hpBonus: 3 }],
    torso: ['arm_valfoix_brigandine', 'Valfoix Studded Brigandine', 82, 6.8, 'Crimson velvet lined with riveted steel plates from Master Guilhem.', { defBonus: 2, hpBonus: 6 }],
    cloak: ['arm_valfoix_cloak', 'Crimson Guild Mantle', 38, 1.4, 'Heavy scarlet wool cloak bearing the brass trim of the Foix watch.', { hpBonus: 3, hpRegen: 0.05 }],
    gloves: ['arm_valfoix_gloves', 'Riveted Brigandine Bracers', 42, 1.3, 'Leather vambraces studded with overlapping steel splints.', { atkBonus: 1, hpBonus: 2 }],
    legs: ['arm_valfoix_legs', 'Valfoix Studded Greaves', 52, 3.2, 'Light steel shin-plates strapped over thick crimson hose.', { defBonus: 1, hpBonus: 4 }],
    boots: ['arm_valfoix_boots', 'Iron-Shod Watch Boots', 40, 2.0, 'Reinforced leather garrison boots with iron toe-caps.', { defBonus: 1, hpBonus: 2 }],
  }],
  ['silverweave', 'Silver-Thread Arcane', 'rare', {
    head: ['arm_silverweave_head', 'Occitan Silver Circlet', 78, 0.5, 'Filigree silver brow-band inset with an azure ley-crystal.', { atkBonus: 1, hpBonus: 3, hpRegen: 0.06 }],
    torso: ['arm_silverweave_robe', 'Silver-Thread Arcane Robe', 115, 1.9, 'Cobalt scholar robe woven with fine Occitan silver wire.', { defBonus: 2, atkBonus: 1, hpBonus: 5 }],
    cloak: ['arm_silverweave_cloak', 'Silver-Thread Arcane Mantle', 96, 1.1, 'Woven with fine Occitan silver wire that deflects hexes.', { defBonus: 1, atkBonus: 1, hpBonus: 4 }],
    gloves: ['arm_silverweave_gloves', 'Silver-Wire Spellgloves', 68, 0.4, 'Silk-lined cuffs braided with silver thread to channel ley sparks.', { atkBonus: 1, hpBonus: 2 }],
    legs: ['arm_silverweave_legs', 'Astral Silk Chausses', 64, 0.7, 'Deep cerulean hose hemmed with protective silver runes.', { defBonus: 1, hpBonus: 3 }],
    boots: ['arm_silverweave_boots', 'Silver-Buckled Scholar Boots', 62, 0.9, 'Fine midnight-dyed boots clasped with etched silver buckles.', { hpBonus: 3, hpRegen: 0.06 }],
  }],
  ['bearhide', 'Alpine Bearhide', 'rare', {
    head: ['arm_bearhide_hood', 'Fur-Trimmed Crag Hood', 68, 1.2, 'Thick cured bear-pelt cowl guarding against high-col frost.', { defBonus: 1, hpBonus: 3 }],
    torso: ['arm_bearhide_hauberk', 'Alpine Bearhide Gambeson', 120, 4.6, 'Heavy quilted hide gambeson lined with thick alpine bear fur.', { defBonus: 2, hpBonus: 6, passiveId: 'chill_immune', passiveText: 'Immune to Chilled; +1 Move on Turn 1 of every combat.' }],
    cloak: ['arm_bearhide_cloak', 'Wolf-Alpha Pelt Cloak', 110, 2.2, 'Thick alpine fur cloak taken from the corrupted beast of the High Pass.', { defBonus: 1, hpBonus: 4, hpRegen: 0.08, passiveId: 'chill_immune', passiveText: 'Immune to Chilled; +1 Move on Turn 1 of every combat.' }],
    gloves: ['arm_bearhide_gloves', 'Fur-Lined Hide Bracers', 66, 1.0, 'Heavy bear-leather bracers keeping fingers warm in alpine gales.', { atkBonus: 1, hpBonus: 3 }],
    legs: ['arm_bearhide_legs', 'Quilted Bearhide Breeches', 72, 1.6, 'Padded rawhide trousers built to shrug off snowdrifts and claws.', { defBonus: 1, hpBonus: 4 }],
    boots: ['arm_bearhide_boots', 'Snowline Fur Riding Boots', 88, 1.4, 'Fleece-lined alpine boots that stride effortlessly over mountain ice.', { hpBonus: 3, moveBonus: 1 }],
  }],
  ['sentinel', 'Château Castellan Plate', 'relic', {
    head: ['arm_sentinel_helm', 'Winged Castellan Great-Armet', 135, 4.2, 'Gilded great-armet crowned with the crimson crest of Montaillou’s watch.', { defBonus: 2, hpBonus: 5 }],
    torso: ['arm_sentinel_plate', 'Château Castellan Plate', 210, 11.5, 'Heirloom armor of Montaillou’s ancient mountain watch.', { defBonus: 3, hpBonus: 10, hpRegen: 0.10 }],
    cloak: ['arm_sentinel_cloak', 'Royal Foix Velvet Mantle', 115, 1.8, 'Floor-length crimson velvet cloak trimmed in burnished gold thread.', { defBonus: 1, hpBonus: 4, hpRegen: 0.08 }],
    gloves: ['arm_sentinel_gloves', 'Gilded Castellan Gauntlets', 120, 2.0, 'Heavy fluted plate gauntlets inlaid with brass knuckle-bars.', { atkBonus: 1, defBonus: 1, hpBonus: 3 }],
    legs: ['arm_sentinel_legs', 'Castellan Fluted Greaves', 145, 6.0, 'Full articulated plate cuisses and gilded poleyns of the Château guard.', { defBonus: 2, hpBonus: 6 }],
    boots: ['arm_sentinel_boots', 'Gilded Castellan Sabatons', 118, 3.5, 'Polished steel sabatons riveted with brass lames.', { defBonus: 1, hpBonus: 4 }],
  }],
  ['yellow_cross', "Penitent's Yellow-Cross", 'uncommon', {
    head: ['arm_yellow_cross_hood', 'Pamiers Penitent Cowl', 34, 0.7, 'Undyed penitent wool hood worn low before Bishop Fournier’s clerks.', { hpBonus: 3, hpRegen: 0.04 }],
    torso: ['arm_yellow_cross_robe', "Penitent's Yellow-Cross Tunic", 68, 2.2, 'Coarse Occitan tunic sewn front and back with the yellow felt cross of Pamiers.', { defBonus: 2, hpBonus: 6, hpRegen: 0.08, passiveId: 'yellow_cross_disguise', passiveText: 'Halves Inquisition Suspicion gains and calms nighttime Tribunal patrols.' }],
    cloak: ['arm_yellow_cross_mantle', "Penitent's Yellow-Cross Mantle", 64, 1.2, 'Coarse Occitan wool stitched with the double yellow felt cross of Pamiers penitents.', { defBonus: 1, hpBonus: 5, hpRegen: 0.08, passiveId: 'yellow_cross_disguise', passiveText: 'Halves Inquisition Suspicion gains and calms nighttime Tribunal patrols.' }],
    gloves: ['arm_yellow_cross_gloves', 'Hemp-Cord Penitent Wraps', 28, 0.4, 'Humble woven hemp cuffs bound around the wrists of pilgrims.', { hpBonus: 2, hpRegen: 0.04 }],
    legs: ['arm_yellow_cross_legs', 'Coarse Sackcloth Hose', 32, 0.8, 'Sturdy homespun wool hose stitched by Montaillou villagers.', { defBonus: 1, hpBonus: 3 }],
    boots: ['arm_yellow_cross_boots', 'Pilgrim Turnshoes', 30, 0.8, 'Simple stitched-leather pilgrim turnshoes worn along the Pamiers road.', { hpBonus: 3, hpRegen: 0.04 }],
  }],
  ['shepherd', 'Pyrenean Patou-Wool', 'rare', {
    head: ['arm_shepherd_hood', 'Transhumance Felt Beret', 62, 0.7, 'Dense boiled-wool Pyrenean beret shedding sleet on high pastures.', { defBonus: 1, hpBonus: 4, hpRegen: 0.06 }],
    torso: ['arm_shepherd_wool_mail', 'Pyrenean Patou-Wool Gambeson', 108, 2.8, 'Quilted unbleached Montaillou fleece padded thick enough to turn wolf fangs.', { defBonus: 2, hpBonus: 8, hpRegen: 0.12 }],
    cloak: ['arm_shepherd_wool_cloak', 'Pyrenean Patou-Wool Cloak', 98, 1.5, 'Thick unbleached Montaillou fleece spun for transhumance crossings over snowbound cols.', { defBonus: 2, hpBonus: 6, hpRegen: 0.12 }],
    gloves: ['arm_shepherd_gloves', 'Lanolin Fleece Mittens', 58, 0.6, 'Natural lanolin-rich shepherd bracers and wool gloves that stay warm when wet.', { hpBonus: 4, hpRegen: 0.06 }],
    legs: ['arm_shepherd_legs', 'Spun-Fleece Mountain Breeches', 66, 1.0, 'Heavy felted shepherd trousers spun from Comus transhumance flocks.', { defBonus: 1, hpBonus: 5, hpRegen: 0.05 }],
    boots: ['arm_shepherd_boots', 'Hobnailed Drover Boots', 64, 1.2, 'Sturdy leather mountain boots hobnailed for limestone trails.', { defBonus: 1, hpBonus: 4, hpRegen: 0.05 }],
  }],
];
export const ARMOR_SET_DEFS: Record<string, ArmorSetDef> = {};
export const ARMOR_SET_LIST: ArmorSetDef[] = [];
const ARMOR_ITEMS: ItemDef[] = [];
for (const [setId, setName, rarity, pieces] of ARMOR_SET_SPEC) {
  const itemsMap = {} as Record<ArmorEquipSlot, string>;
  for (const slot of ARMOR_EQUIP_SLOTS) {
    const [id, name, value, weight, desc, extra] = pieces[slot];
    itemsMap[slot] = id;
    ARMOR_ITEMS.push(it(id, name, slot, rarity, SLOT_ICON[slot], value, desc, { ...extra, weight, setId }));
  }
  const def: ArmorSetDef = { id: setId, name: setName, rarity, items: itemsMap };
  ARMOR_SET_DEFS[setId] = def; ARMOR_SET_LIST.push(def);
}
const RAW_ITEMS: ItemDef[] = [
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
  ...ARMOR_ITEMS,
  it('rel_shepherd_charm', 'Carved Rowan Shepherd Charm', 'relic', 'uncommon', '🪵', 75, 'Old Pyrenean ward against winter spirits and wolves.', { defBonus: 2, hpBonus: 6, hpRegen: 0.12, weight: 0.4 }),
  it('rel_locket_drowned', "Drowned Penitent's Locket", 'relic', 'rare', '💧', 115, 'Cool silver reliquary recovered at the Weeping River Sanctum.', { defBonus: 2, atkBonus: 2, hpBonus: 6, hpRegen: 0.16, weight: 0.5 }),
  it('rel_abbey_rosary', "Abbey Martyr's Rosary", 'relic', 'rare', '📿', 145, 'Cast from the melted bell of Sainte-Croix.', { atkBonus: 2, defBonus: 2, hpBonus: 8, hpRegen: 0.18, passiveId: 'martyr_rosary', passiveText: 'First time dropping below 25% HP per combat, auto-gain Guarded & heal 12 HP.', weight: 0.8 }),
  it('rel_corvin_astrolabe', "Corvin's Acoustic Astrolabe", 'relic', 'relic', '🧭', 220, 'Seven-pointed brass instrument resonating with all seven Hearth-Stones.', { atkBonus: 5, defBonus: 2, passiveId: 'corvin_astrolabe', passiveText: 'Once per combat, first skill costs zero cooldown and gains +2 Range.', weight: 1.8 }),
  it('rel_hearth_crown', 'Ember Crown of Montaillou', 'relic', 'relic', '🔥', 350, 'Cleansed warmth of Montaillou, reclaimed from the Hollow Shepherd.', { atkBonus: 6, defBonus: 4, hpBonus: 14, hpRegen: 0.35, passiveId: 'ember_crown', passiveText: 'Party starts every combat blessed with Warm Hearth (+3 ATK for 2 rounds).', weight: 1.6 }),
  it('ring_soot_sparks', 'Ring of Soot & Sparks', 'ring', 'rare', '💍', 120, 'Blacksmith’s iron band inset with flint and Pyrenean ember-quartz.', { atkBonus: 1, passiveId: 'shove_burn', passiveText: 'Shove deals 4 fire damage and inflicts Burning (primes Leyline Nova!).', weight: 0.2 }),
  it('ring_karst_signet', 'Karst Silver Signet', 'ring', 'uncommon', '💍', 80, 'Roman-era silver band mined beneath the Ariège cliffs.', { defBonus: 1, hpBonus: 5, weight: 0.2 }),
  it('ring_warm_ash', 'Ring of Warm Ash', 'ring', 'rare', '💍', 130, 'Forged from hearth-cinders sealed inside hammered copper.', { atkBonus: 2, hpBonus: 6, hpRegen: 0.22, passiveId: 'warm_ash_regen', passiveText: 'Heal +2 HP at the start of each combat round while Bloodied or Last Stand.', weight: 0.2 }),
  it('ring_inquisitor_seal', "Inquisitor's Silver Seal", 'ring', 'relic', '💍', 180, 'Heavy tribunal signet stamped with seven flames.', { atkBonus: 3, defBonus: 2, hpBonus: 6, passiveId: 'silver_bane', passiveText: 'Moral reward from Inquisitor Matthieu: +4 Radiant damage to Coven & Undead.', weight: 0.2 }),
  it('ring_smuggler_band', "Reynaud's Smuggler Signet", 'ring', 'rare', '💍', 140, 'Awarded for sparing Captain Reynaud; grants +1 Move and agile flanking.', { atkBonus: 2, moveBonus: 1, weight: 0.1 }),
  it('ring_good_christian_cord', 'Braided Good-Christian Cord', 'ring', 'rare', '📿', 125, 'Humble braided linen cord blessed beside an ostal foganha hearth.', { defBonus: 2, hpBonus: 10, hpRegen: 0.20, weight: 0.1 }),
  it('ring_parfait_consolamentum', 'Consolamentum Silver Band', 'ring', 'relic', '🕊️', 195, 'Hidden Parfait keepsake from a Montaillou false-wall solier: steadies both blade and conscience.', { atkBonus: 2, defBonus: 2, hpBonus: 8, hpRegen: 0.22, passiveId: 'parfait_consolamentum', passiveText: 'Reduces Tribunal Suspicion gains and wards against Hexed.', weight: 0.1 }),
  it('con_hearth_bread', 'Warm Rye Loaf & Cheese', 'consumable', 'common', '🍞', 10, 'Restores 16 HP to the selected hero.', { healHp: 16, weight: 0.8 }),
  it('con_rowan_tonic', "Beatrice's Rowan & Honey Tonic", 'consumable', 'uncommon', '🧪', 24, 'Restores 28 HP and cures Bleeding immediately.', { healHp: 28, cureBleed: true, weight: 0.6 }),
  it('con_spiced_wine', "Gaston's Spiced Mulled Wine", 'consumable', 'uncommon', '🍷', 30, 'Restores 12 HP and grants +3 Attack & +1 Move for 3 combat turns!', { healHp: 12, buffAtk: 3, buffMove: 1, weight: 1.2 }),
  it('con_elixir_saint', "Anselme's Purifying Elixir", 'consumable', 'rare', '✨', 45, 'Restores 32 HP and cleanses ALL negative statuses (Hexed, Burning, Chilled, Bleeding).', { healHp: 32, cleanseAll: true, weight: 0.5 }),
  it('con_rue_poultice', "Béatrice's Rue Poultice", 'consumable', 'uncommon', '🌿', 28, 'Mountain rue & honey compress: restores 28 HP and cleanses Bleeding & Hexed.', { healHp: 28, cureBleed: true, cleanseAll: true, weight: 0.4 }),
  it('con_gentian_draught', 'Gentian Clarity Draught', 'consumable', 'uncommon', '🧪', 34, 'Bitter alpine gentian tonic: restores 22 HP and grants +2 Attack for combat.', { healHp: 22, buffAtk: 2, weight: 0.5 }),
  it('con_mutton_chestnut_stew', 'Montaillou Hearth Stew', 'consumable', 'uncommon', '🍲', 32, 'Hot mutton & chestnut potage: restores 35 HP and grants hearty Well-Fed vigor.', { healHp: 35, hpRegen: 0.35, weight: 1.0 }),
  it('con_trout_herb_broth', 'Hers-Vif Herb Broth', 'consumable', 'uncommon', '🥣', 26, 'Mountain trout & thyme broth: restores 24 HP and grants +1 Move in combat.', { healHp: 24, buffMove: 1, weight: 0.8 }),
  it('con_beeswax_votive', 'Pyrenean Beeswax Votive', 'consumable', 'uncommon', '🕯️', 22, 'Pure mountain beeswax taper: offer at any Wayside Oratoire (-14% Suspicion) or burn to heal 18 HP & cleanse Hexed.', { healHp: 18, cleanseAll: true, weight: 0.3 }),
  it('con_salted_transhumance_ration', 'Salted Transhumance Ration', 'consumable', 'uncommon', '🥩', 34, 'Aragon-salted mountain mutton & rye journey pack: restores 32 HP, +1 Move, and hearty vigor.', { healHp: 32, buffMove: 1, hpRegen: 0.25, weight: 0.9 }),
  it('con_honeyed_hearth_cake', 'Honeyed Hearth-Cake', 'consumable', 'uncommon', '🍯', 36, 'Warm communal-oven rye cake glazed with Pyrenean honey: restores 28 HP & +2 Attack.', { healHp: 28, buffAtk: 2, hpRegen: 0.30, weight: 0.7 }),
  it('con_fadas_dew_draught', "Fadas' Moss-Dew Draught", 'consumable', 'rare', '✨', 48, 'Luminous spring-moss philter brewed from a Font de las Fadas: restores 38 HP, cleanses all statuses & +1 Move.', { healHp: 38, cleanseAll: true, buffMove: 1, weight: 0.5 }),
  it('thr_pitch_oil', 'Pitch Oil Flask', 'throwable', 'common', '🛢️', 18, 'Throw (Rng 5): Coats a 2×2 patch in slippery oil (-2 Move). Any Fire spell ignites the entire patch!', { throwKind: 'oil', weight: 1.0 }),
  it('thr_holy_water', 'Vial of Sainte-Croix Holy Water', 'throwable', 'uncommon', '💧', 28, 'Throw (Rng 5): Radiant splash (12 dmg vs Undead/Coven, cleanses Hexed, strips Undying Grit).', { throwKind: 'holy_water', weight: 0.7 }),
  it('thr_frost_salt', 'Alpine Frost-Salt Bomb', 'throwable', 'uncommon', '❄️', 24, 'Throw (Rng 5): Chills all foes in a 2-tile radius (primes Knight Shatter Cleave!).', { throwKind: 'frost_salt', weight: 1.1 }),
  it('thr_ash_chalk', "Smuggler's Ash-Chalk Bomb", 'throwable', 'uncommon', '💨', 22, 'Throw (Rng 5): Drops a LoS-blocking smoke cloud for 2 turns for a clutch rescue or Rogue ambush.', { throwKind: 'ash_chalk', weight: 0.6 }),
  it('thr_poacher_snare', "Poacher's Weighted Snare", 'throwable', 'uncommon', '🪤', 26, 'Throw (Rng 5): Springs a barbed deadfall snare dealing 8 dmg and Rooting foes in place for 2 turns!', { throwKind: 'snare', weight: 1.2 }),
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
  it('mat_black_pine_charcoal', 'Black-Pine Kiln Charcoal', 'material', 'common', '🪵', 14, 'Dense smokeless charcoal raked from forest carbonièra turf kilns; prized for refined pitch and traps.', { weight: 1.1 }),
  it('mat_aragon_rock_salt', 'Aragon Rock-Salt Block', 'material', 'uncommon', '🧂', 18, 'Crystalline Pyrenean trade salt smuggled over the high passes for curing rations and fulling indigo wool.', { weight: 1.2 }),
  it('mat_pyrenean_beeswax', 'Pyrenean Honeycomb & Beeswax', 'material', 'uncommon', '🍯', 19, 'Fragrant lavender-blossom wax harvested from village bee-bole skeps for votives and glazed hearth cakes.', { weight: 0.6 }),
  it('mat_fadas_spring_moss', "Fadas' Spring-Moss", 'material', 'rare', '🌿', 26, 'Dew-pearled moss gathered at pre-Christian dolmen springs; core reagent of Fadas’ Dew Draughts.', { weight: 0.3 }),
  it('qst_parish_pass', 'Montaillou Parish Safe-Conduct', 'quest', 'uncommon', '📜', 0, 'Wax-sealed parchment signed by Father Bernard Clergue for the Valfoix gate.', { weight: 0.1 }),
  it('qst_parish_key', 'Tarnished Silver Parish Key', 'quest', 'rare', '🗝️', 0, 'Found wedged in Hearth-Stone #1; fits the Château crypt grate.', { weight: 0.3 }),
  it('qst_smuggler_key', "Reynaud's Smuggler Vault Key", 'quest', 'rare', '🔑', 0, 'Brass key to a hidden smuggler cache beneath Valfoix.', { weight: 0.4 }),
  it('qst_gaston_cask', "Gaston's Spiced Wine Cask", 'quest', 'uncommon', '🛢️', 0, 'Intact oak barrel of Valfoix mulled claret recovered from the Crossroads brigands.', { weight: 8.0 }),
  it('qst_smuggler_seal_ring', "Salt-Factor's Silver Seal-Ring", 'quest', 'rare', '💍', 0, 'Dropped beside a sabotaged Aragon salt cart; stamped with a shepherd-crook and Pyrenean bell.', { weight: 0.1 }),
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
    stock: ['wpn_tempered_halberd', 'wpn_recurve_horn_bow', 'wpn_silver_blade', 'wpn_nightshade_stiletto', 'arm_valfoix_helm', 'arm_valfoix_brigandine', 'arm_valfoix_gloves', 'arm_valfoix_legs', 'arm_valfoix_boots', 'arm_bearhide_hauberk', 'arm_bearhide_legs', 'arm_sentinel_helm', 'arm_sentinel_plate', 'arm_sentinel_gloves', 'arm_sentinel_legs', 'arm_sentinel_boots', 'ring_karst_signet'] },
  apothecary: { id: 'apothecary', name: "Anselme's Apothecary & Alchemy", keeper: 'Master Anselme', location: 'Valfoix SW Quarter', hasBrewing: true,
    greeting: 'Tinctures, tactical throwable flasks, and silver-woven wards—or bring mountain herbs to brew fresh elixirs.',
    stock: ['con_rowan_tonic', 'con_elixir_saint', 'thr_pitch_oil', 'thr_holy_water', 'thr_frost_salt', 'thr_ash_chalk', 'wpn_ley_crystal_rod', 'arm_silverweave_head', 'arm_silverweave_cloak', 'arm_silverweave_gloves', 'arm_silverweave_boots', 'ring_warm_ash'] },
  herbalist: { id: 'herbalist', name: "Beatrice's Mountain Herbary", keeper: 'Beatrice de Planissoles', location: 'Montaillou Village', hasBrewing: true,
    greeting: 'Take rowan tonic and frost-salt before descending the switchbacks—and bring me Frost-Lavender & Ironroot!',
    stock: ['con_hearth_bread', 'con_rowan_tonic', 'thr_pitch_oil', 'thr_frost_salt', 'arm_abbey_gloves', 'arm_indigo_hood', 'rel_shepherd_charm'] },
  tavern: { id: 'tavern', name: 'The Golden Fleece Tavern & Kitchen', keeper: 'Gaston of Valfoix', location: 'Valfoix NW Square', hasFeast: true,
    greeting: 'Sit by the hearth for a hot Pyrenean Hearth-Feast (+6 Max HP & +1 ATK!) or stock up on mulled claret!',
    stock: ['con_hearth_bread', 'con_spiced_wine', 'con_rowan_tonic', 'thr_pitch_oil', 'arm_wolf_fur_jerkin', 'arm_wolf_boots', 'arm_wolf_cloak'] },
  peddler: { id: 'peddler', name: "Bertran's Mountain Caravan", keeper: 'Bertran the Peddler', location: 'Switchback Road & Market', hasBulkSell: true,
    greeting: 'Rare rings, road relics, and quick coin for any surplus gear weighing down your pack!',
    stock: ['ring_soot_sparks', 'ring_warm_ash', 'ring_karst_signet', 'thr_ash_chalk', 'thr_holy_water', 'wpn_tempered_halberd', 'arm_shadow_hood', 'arm_shadow_gloves', 'arm_shadow_boots', 'arm_bearhide_boots', 'arm_yellow_cross_boots', 'rel_shepherd_charm'] },
  stall_montaillou_produce: { id: 'stall_montaillou_produce', name: 'Montaillou Village Produce Stall', keeper: 'Alazaïs Azéma', location: 'Montaillou Village Square',
    greeting: "Fresh ewe's-milk tomme, warm rye loaves, rowan tonics, and mountain herbs gathered above the pastures!",
    stock: ['con_hearth_bread', 'con_rowan_tonic', 'mat_ewe_tomme', 'mat_pyrenean_fleece', 'mat_raw_venison', 'mat_frost_lavender', 'mat_ironroot', 'thr_pitch_oil', 'rel_shepherd_charm'] },
  stall_valfoix_draper: { id: 'stall_valfoix_draper', name: "Master Arnaut's Crimson Cloth Stall", keeper: 'Master Arnaut the Draper', location: 'Valfoix Market Square (NW)',
    greeting: 'Scarlet broadcloth from Carcassonne, fur-lined mountain jerkins, and silver-stitched mantles woven for the winter passes!',
    stock: ['arm_indigo_robe', 'arm_indigo_mantle', 'arm_indigo_legs', 'arm_wolf_fur_jerkin', 'arm_wolf_legs', 'arm_abbey_hood', 'arm_abbey_vestments', 'arm_abbey_cloak', 'arm_abbey_legs', 'arm_shadow_leathers', 'arm_shadow_cloak', 'arm_shadow_legs', 'arm_valfoix_cloak', 'arm_silverweave_robe', 'arm_silverweave_legs', 'arm_sentinel_cloak'] },
  stall_valfoix_produce: { id: 'stall_valfoix_produce', name: "Sibille's Green Herb & Produce Stall", keeper: 'Sibille the Herb-Wife', location: 'Valfoix Market Square (NE)',
    greeting: 'Garlic braids, warm loaves, mountain roots, and fresh frost-lavender—fresher than anything locked in an apothecary jar!',
    stock: ['con_hearth_bread', 'con_spiced_wine', 'con_rowan_tonic', 'mat_frost_lavender', 'mat_ironroot', 'thr_frost_salt', 'arm_yellow_cross_gloves', 'arm_yellow_cross_legs'] },
  stall_valfoix_spice: { id: 'stall_valfoix_spice', name: "Raimon's Azure Spice & Trade Stall", keeper: 'Raimon of Perpignan', location: 'Valfoix Market Square (SE)', hasBulkSell: true,
    greeting: 'Catalan spices, mulled claret, alchemical flasks, and silver trade rings hauled over the Pyrenees—plus fair coin for your surplus gear!',
    stock: ['con_spiced_wine', 'con_elixir_saint', 'thr_pitch_oil', 'thr_holy_water', 'thr_ash_chalk', 'arm_indigo_gloves', 'arm_indigo_boots', 'arm_abbey_boots', 'ring_karst_signet', 'ring_warm_ash'] },
  stall_montaillou_wool: { id: 'stall_montaillou_wool', name: 'Montaillou Wool & Linen Stall', keeper: 'Guillemette Maury', location: 'Montaillou Village Square',
    greeting: 'Carded Pyrenean fleece, warm shepherd cloaks, and linen bolts spun along the la solane terraces!',
    stock: ['mat_pyrenean_fleece', 'arm_shepherd_hood', 'arm_shepherd_wool_cloak', 'arm_shepherd_gloves', 'arm_shepherd_legs', 'arm_indigo_mantle', 'arm_wolf_hood', 'arm_wolf_gloves', 'arm_yellow_cross_hood', 'rel_shepherd_charm', 'con_hearth_bread'] },
  stall_montaillou_herbs: { id: 'stall_montaillou_herbs', name: 'Alpine Herb & Cheese Stall', keeper: 'Grazide Lizier', location: 'Montaillou Upper Square',
    greeting: 'High-pasture gentian, mountain rue, fresh tomme wheels, and cooling frost-salt from the col!',
    stock: ['mat_ewe_tomme', 'mat_golden_gentian', 'mat_mountain_rue', 'mat_frost_lavender', 'mat_pyrenean_beeswax', 'con_gentian_draught', 'thr_frost_salt'] },
  stall_valfoix_cheese: { id: 'stall_valfoix_cheese', name: 'Pyrenean Cheese & Grain Stall', keeper: 'Béranger the Cheesemonger', location: 'Valfoix Market Square (SW)',
    greeting: 'Aged Ariège tomme, warm rye loaves, venison cuts, and hearty chestnut stews straight from the valley farms!',
    stock: ['mat_ewe_tomme', 'mat_raw_venison', 'mat_aragon_rock_salt', 'con_hearth_bread', 'con_mutton_chestnut_stew', 'con_spiced_wine', 'con_rowan_tonic'] },
  stall_valfoix_iron: { id: 'stall_valfoix_iron', name: 'Ariège Ironmonger Stall', keeper: 'Ramon the Tinker', location: 'Valfoix Market Square (E)',
    greeting: 'Tempered blades, hunting bows, oil flasks, and ash chalk forged for mountain roads!',
    stock: ['wpn_tempered_halberd', 'wpn_recurve_horn_bow', 'wpn_nightshade_stiletto', 'arm_fluted_helm', 'arm_fluted_cuirass', 'arm_fluted_cloak', 'arm_fluted_gloves', 'arm_fluted_legs', 'arm_fluted_boots', 'mat_black_pine_charcoal', 'thr_pitch_oil', 'thr_ash_chalk', 'ring_soot_sparks'] },
  stall_ax_wool_spice: { id: 'stall_ax_wool_spice', name: 'Ax Thermal Wool & Remedies Stall', keeper: 'Ax Thermal Draper', location: 'Ax-les-Thermes Bath Square',
    greeting: 'Combed mountain fleece, alpine gentian draughts, and hot hearth stews for travelers crossing from Foix to Andorra!',
    stock: ['mat_pyrenean_fleece', 'mat_golden_gentian', 'mat_mountain_rue', 'mat_aragon_rock_salt', 'mat_pyrenean_beeswax', 'con_gentian_draught', 'con_mutton_chestnut_stew', 'arm_shepherd_wool_mail', 'arm_shepherd_wool_cloak', 'arm_shepherd_boots', 'arm_bearhide_hood', 'arm_bearhide_cloak', 'arm_bearhide_gloves', 'arm_yellow_cross_robe', 'arm_yellow_cross_mantle'] },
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
export const REGION_CHEST_LOOT: Record<string, { itemId: string; extraItems?: string[]; gold: number; bookId?: string; bonusMat?: string }> = {
  shepherd_passes: { itemId: 'wpn_recurve_horn_bow', extraItems: ['arm_bearhide_hood', 'arm_bearhide_boots'], gold: 45, bookId: 'book_02_seven_warm_stones', bonusMat: 'mat_frost_lavender' },
  pine_crossroads: { itemId: 'ring_soot_sparks', extraItems: ['arm_shadow_gloves', 'arm_wolf_cloak'], gold: 52, bookId: 'book_03_brigand_orders' },
  wheat_farms: { itemId: 'arm_valfoix_brigandine', extraItems: ['arm_valfoix_gloves', 'arm_valfoix_boots'], gold: 48, bookId: 'book_16_millers_harvest_log' },
  river_shrine: { itemId: 'rel_locket_drowned', extraItems: ['arm_silverweave_gloves', 'arm_silverweave_boots'], gold: 58, bookId: 'book_05_drowned_locket' },
  sunken_abbey: { itemId: 'wpn_abbey_censer_flail', extraItems: ['arm_abbey_cloak', 'arm_abbey_hood'], gold: 75, bookId: 'book_08_abbey_chronicle' },
  silver_mines: { itemId: 'ring_karst_signet', extraItems: ['arm_valfoix_helm', 'arm_silverweave_head'], gold: 65, bookId: 'book_06_roman_quarry_tablet', bonusMat: 'mat_roman_silver_ore' },
  watchtower_ridge: { itemId: 'arm_sentinel_plate', extraItems: ['arm_sentinel_legs', 'arm_sentinel_gloves'], gold: 90, bookId: 'book_21_corvin_ritual_notes', bonusMat: 'mat_black_hearth_ember' },
  prades_village: { itemId: 'arm_shepherd_wool_cloak', extraItems: ['arm_shepherd_hood', 'arm_shepherd_legs'], gold: 42, bonusMat: 'mat_pyrenean_fleece' },
  camurac_frontier: { itemId: 'arm_yellow_cross_mantle', extraItems: ['arm_yellow_cross_robe', 'arm_yellow_cross_hood'], gold: 54, bonusMat: 'mat_ariege_iron_ore' },
  comus_pastures: { itemId: 'con_mutton_chestnut_stew', extraItems: ['arm_shepherd_gloves', 'arm_shepherd_boots'], gold: 38, bonusMat: 'mat_ewe_tomme' },
  gorges_de_la_frau: { itemId: 'ring_good_christian_cord', extraItems: ['arm_bearhide_cloak', 'arm_bearhide_gloves'], gold: 66, bonusMat: 'mat_golden_gentian' },
  montsegur_crag: { itemId: 'wpn_authie_silver_blade', extraItems: ['arm_silverweave_robe', 'arm_sentinel_boots'], gold: 85, bookId: 'book_24_authie_gospel_john', bonusMat: 'mat_roman_silver_ore' },
  ax_les_thermes: { itemId: 'con_gentian_draught', extraItems: ['arm_silverweave_legs', 'arm_valfoix_cloak'], gold: 58, bookId: 'book_26_sicre_cobbler_cipher', bonusMat: 'mat_mountain_rue' },
  dungeon_pass_cavern: { itemId: 'arm_shepherd_wool_mail', extraItems: ['arm_bearhide_cloak', 'arm_bearhide_legs'], gold: 55, bonusMat: 'mat_frost_lavender' },
  dungeon_crossroads_hideout: { itemId: 'ring_soot_sparks', extraItems: ['arm_shadow_cloak', 'arm_valfoix_boots'], gold: 62, bonusMat: 'mat_ironroot' },
  dungeon_mill_cellars: { itemId: 'arm_valfoix_legs', extraItems: ['arm_valfoix_helm', 'arm_valfoix_gloves'], gold: 68, bonusMat: 'mat_frost_lavender' },
  dungeon_river_grotto: { itemId: 'rel_locket_drowned', extraItems: ['arm_silverweave_cloak', 'arm_silverweave_legs'], gold: 74, bonusMat: 'mat_ironroot' },
  dungeon_mines: { itemId: 'wpn_silver_blade', extraItems: ['arm_sentinel_gloves', 'arm_bearhide_hauberk'], gold: 95, bookId: 'book_07_miner_confession', bonusMat: 'mat_roman_silver_ore' },
  dungeon_abbey_crypt: { itemId: 'wpn_abbey_censer_flail', extraItems: ['arm_sentinel_boots', 'arm_silverweave_head'], gold: 105, bonusMat: 'mat_black_hearth_ember' },
  dungeon_watchtower_vault: { itemId: 'arm_sentinel_helm', extraItems: ['arm_sentinel_cloak', 'arm_sentinel_legs'], gold: 118, bonusMat: 'mat_black_hearth_ember' },
  dungeon_crypt: { itemId: 'wpn_cathar_greatsword', extraItems: ['arm_sentinel_plate', 'arm_sentinel_helm'], gold: 140, bookId: 'book_14_bernards_confession', bonusMat: 'mat_black_hearth_ember' },
};
export const HERO_EQUIP_CAPACITY: Record<HeroClassId, number> = { knight: 45, cleric: 36, ranger: 34, rogue: 28, mage: 26 };
export const getItemImagePath = (itemId: string): string => `./textures/items/${itemId}.png`;
export const getItemWeight = (itemId: string): number => ITEM_WEIGHTS[itemId] ?? 1.0;
export interface HeroEquipLoadInfo { current: number; max: number; pct: number; tier: 'Light' | 'Balanced' | 'Heavy'; color: string; }
export function computeHeroEquipLoad(hero: HeroState): HeroEquipLoadInfo {
  const max = HERO_EQUIP_CAPACITY[hero.classId] ?? 32;
  const ids = getHeroEquippedIds(hero);
  const current = Math.round(ids.reduce((acc, id) => acc + getItemWeight(id), 0) * 10) / 10;
  const pct = Math.min(100, Math.round((current / max) * 100));
  const tier: HeroEquipLoadInfo['tier'] = pct <= 45 ? 'Light' : pct <= 78 ? 'Balanced' : 'Heavy';
  return { current, max, pct, tier, color: tier === 'Light' ? '#34d399' : tier === 'Balanced' ? '#f59e0b' : '#f87171' };
}
export const computePartyPackWeight = (inventory: InventoryEntry[]): number =>
  Math.round(inventory.reduce((sum, e) => sum + getItemWeight(e.itemId) * e.qty, 0) * 10) / 10;