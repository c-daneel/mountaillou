import type { GameStateStore } from '../core/gameState';
import type { OstalId, PoiTarget, ProfessionId, WorldData, ZoneId } from '../core/types';
import { getInteriorIdForBuilding, isInteriorZone, resolveInteriorModelAsset } from '../engine/InteriorZones';
import { getOstalTierLabel, isNightCurfew } from './professions';
export interface PoiMetaDef {
  asset: string; number: number; title: string; icon: string; badge: string; mode: 'card' | 'vignette'; dialogueId?: string; profession?: ProfessionId; desc: string;
}
export interface PoiCardAction {
  id: string; icon: string; label: string; detail: string; tag?: string; disabled?: boolean; closeOnRun?: boolean;
  run: (store: GameStateStore, poi: PoiTarget) => void;
}
export const POI_META: Record<string, PoiMetaDef> = {
  poi_charcoal_kiln: { asset: 'poi_charcoal_kiln', number: 1, title: 'Charcoal-Burner’s Turf Kiln', icon: '🔥', badge: 'Smithing Station', mode: 'card', profession: 'smithing', desc: 'A smoldering beechwood carbonièra tended in the mountain woods. Its smokeless black-pine charcoal feeds fine ironwork and shelters midnight travelers outside parish walls.' },
  poi_hollow_beech_cache: { asset: 'poi_hollow_beech_cache', number: 2, title: 'Hollow Giant Beech Dead-Drop', icon: '🌳', badge: 'Ostal / Ranger Mystery', mode: 'vignette', dialogueId: 'dlg_poi_02_beech', desc: 'A split ancient beech bearing a faint white chalk dove above a mossy slate shelf.' },
  poi_fairy_moss_dolmen: { asset: 'poi_fairy_moss_dolmen', number: 3, title: 'Font de las Fadas Dolmen', icon: '✨', badge: 'Herbalism & Blessing', mode: 'card', profession: 'herbalism', desc: 'Pre-Christian limestone orthostats arching over a luminous mossy spring draped in tied wool ribbons.' },
  poi_poacher_deadfall: { asset: 'poi_poacher_deadfall', number: 4, title: 'Poacher’s Deadfall & Bear Hollow', icon: '🪤', badge: 'Tactical Hunt', mode: 'vignette', dialogueId: 'dlg_poi_04_deadfall', desc: 'A weighted timber snare strung before a bear-clawed karst overhang, baited with rock-salt.' },
  poi_inquisition_cordon: { asset: 'poi_inquisition_cordon', number: 5, title: 'Inquisition Road-Cordon', icon: '⚖️', badge: 'Tribunal Checkpoint', mode: 'vignette', dialogueId: 'dlg_poi_05_cordon', desc: 'Bishop Fournier’s toll barrier, red sentinel booth, and nailed yellow-cross placards spanning the highway.' },
  poi_wayside_oratoire: { asset: 'poi_wayside_oratoire', number: 6, title: 'Wayside Oratoire & Shelter', icon: '🕯️', badge: 'Votive Sanctuary', mode: 'card', desc: 'A vaulted Romanesque wayside niche glowing with beeswax tapers beside a timber pilgrim rain-shelter.' },
  poi_smuggler_cart: { asset: 'poi_smuggler_cart', number: 7, title: 'Overturned Salt-Smuggler Cart', icon: '🧂', badge: 'Unmarked Mystery', mode: 'vignette', dialogueId: 'dlg_poi_07_cart', desc: 'A broken-axled Aragon mule cart surrounded by spilled rock-salt sacks and cracked claret casks.' },
  poi_shepherd_trough_cairn: { asset: 'poi_shepherd_trough_cairn', number: 8, title: 'Transhumance Trough & Tally Cairn', icon: '🐑', badge: 'Shepherd Waystation', mode: 'card', desc: 'A spring-fed limestone watering trough beside a dry-stone cairn bristling with notched juniper tally-sticks.' },
  poi_communal_bread_oven: { asset: 'poi_communal_bread_oven', number: 9, title: 'Communal Vaulted Bread Oven', icon: '🍞', badge: 'Cooking Station', mode: 'card', profession: 'cooking', desc: 'The warm village forn comunal where neighbors trade loaves, honeyed cakes, and whispered Tribunal rumors.' },
  poi_roofed_lavoir: { asset: 'poi_roofed_lavoir', number: 10, title: 'Roofed Stone Wash-House & Lavoir', icon: '🧺', badge: 'Woolcraft Station', mode: 'card', profession: 'woolcraft', desc: 'A timber-roofed fulling basin where laundresses beat indigo-dyed wool and trade news of night patrols.' },
  poi_confiscated_ostal: { asset: 'poi_confiscated_ostal', number: 11, title: 'Confiscated Heretic Ostal', icon: '🔒', badge: 'Curfew Heist', mode: 'vignette', dialogueId: 'dlg_poi_11_confiscated', desc: 'Cross-boarded oak shutters stamped with Bishop Fournier’s crimson wax writ and a draped penitent yellow cross.' },
  poi_colombier_apiary: { asset: 'poi_colombier_apiary', number: 12, title: 'Stone Colombier & Straw Apiary', icon: '🍯', badge: 'Herbalism & Counter-Play', mode: 'card', profession: 'herbalism', desc: 'A cylindrical dovecote tower overlooking straw bee-skeps tucked into warm limestone bee-boles.' },
  poi_foganha_hearth: { asset: 'poi_foganha_hearth', number: 13, title: 'Montaillou Foganha Hearth', icon: '🍲', badge: 'Ostal Hearth Station', mode: 'card', profession: 'cooking', desc: 'The blazing heart of an Occitan ostal—iron cremalh chain, simmering brass cauldron, and fireside bench.' },
  poi_solier_hideout: { asset: 'poi_solier_hideout', number: 14, title: 'False-Wall Solier Hayloft', icon: '🕯️', badge: 'Hearth-Sworn Hideout', mode: 'vignette', dialogueId: 'dlg_poi_14_solier', desc: 'A hinged oak plank wall concealing hay bales and a candlelit Parfait reading lectern.' },
  poi_smuggler_cellar: { asset: 'poi_smuggler_cellar', number: 15, title: 'Smuggler’s Bypass Cellar', icon: '🗝️', badge: 'Two-Way Tunnel', mode: 'vignette', dialogueId: 'dlg_poi_15_cellar', desc: 'A propped rock-cut trapdoor smelling of pine tomme, claret, and cold subterranean air bypassing town walls.' },
  poi_sacristy_burial_slab: { asset: 'poi_sacristy_burial_slab', number: 16, title: 'Sacristy Ledger & Burial Slab', icon: '📜', badge: 'Sanctuary Mystery', mode: 'vignette', dialogueId: 'dlg_poi_16_sacristy', desc: 'Mengarde Clergue’s carved burial slab beside an iron-bound parish register chest and a shifted priest-hole flagstone.' },
};
export const isPoiAsset = (asset: string): boolean => Boolean(POI_META[asset]);
export function getRegionalOstal(regionId: string, label = ''): OstalId {
  const l = label.toLowerCase(); if (l.includes('lizier') || l.includes('fort')) return 'lizier';
  if (l.includes('planissoles') || l.includes('herbalist')) return 'planissoles'; if (l.includes('clergue') || l.includes('rectory') || l.includes('camurac')) return 'clergue';
  if (l.includes('prades') || l.includes('maury') || regionId === 'comus_pastures' || regionId === 'shepherd_passes' || regionId === 'prades_village') return 'maury';
  if (regionId === 'gorges_de_la_frau' || regionId === 'montsegur_crag' || regionId === 'ax_les_thermes') return 'authie'; return 'lizier';
}
export function getPoiCardActions(store: GameStateStore, poi: PoiTarget): PoiCardAction[] {
  const st = store.state, curfew = isNightCurfew(st.timeOfDayHours); const used = (actId: string) => st.usedPoiActionKeys.includes(`${poi.poiKey}:${actId}`);
  const mark = (actId: string) => { const k = `${poi.poiKey}:${actId}`; if (!st.usedPoiActionKeys.includes(k)) st.usedPoiActionKeys.push(k); };
  const craftBtn = (prof: ProfessionId, title: string): PoiCardAction => ({
    id: `craft_${prof}`, icon: '🔨', label: title, tag: 'Station Bonus', closeOnRun: true,
    detail: '0g station fee • +50% Profession XP • +1 bonus yield on consumables & throwables!',
    run: (s, p) => { s.openCraftStation(prof, p.label, p.poiKey); },
  });
  if (poi.asset === 'poi_charcoal_kiln') return [
    { id: 'rake', icon: '🪵', label: 'Rake Black-Pine Charcoal', tag: used('rake') ? 'Claimed' : '+2 Material', disabled: used('rake'), closeOnRun: false,
      detail: used('rake') ? 'This kiln’s finished charcoal batch has already been raked.' : 'Gather 2× Black-Pine Kiln Charcoal and +15 Silver-Smithing XP.',
      run: (s) => { mark('rake'); s.addItem('mat_black_pine_charcoal', 2); s.grantProfessionXp('smithing', 15); s.notifyToast('🪵 Raked 2× Black-Pine Kiln Charcoal (+15 Smithing XP).', 'quest'); } },
    craftBtn('smithing', 'Use Kiln-Side Smithing Hearth'),
    { id: 'wait_time', icon: curfew ? '🌅' : '🌙', label: curfew ? 'Wait Safely Until Dawn (07:30)' : 'Wait for Nightfall / Curfew (21:30)', tag: 'Time Shift', closeOnRun: true,
      detail: 'Pass time safely outside parish walls before attempting a Curfew heist or dawn road march.',
      run: (s) => { s.advanceTimeTo(curfew ? 7.5 : 21.5, false); } },
    ...(curfew ? [{ id: 'shelter', icon: '🕊️', label: 'Shelter a Passing Bon Homme', tag: used('shelter') ? 'Done' : 'Night Curfew', disabled: used('shelter'), closeOnRun: false,
      detail: used('shelter') ? 'The wandering Parfait has slipped onward toward the high passes.' : 'Share kiln warmth after curfew: +12 Authié Trust, +1 Beeswax Votive & whispered mountain lore.',
      run: (s: GameStateStore) => { mark('shelter'); s.adjustOstalTrust('authie', 12); s.addItem('con_beeswax_votive', 1); s.addClue('Charcoal-Burner’s Night Word: Smuggler hatches outside Montaillou, Valfoix, and Camurac bypass Fournier’s road cordons.'); } }] : []),
  ];
  if (poi.asset === 'poi_fairy_moss_dolmen') return [
    { id: 'ribbon', icon: '✨', label: 'Tie Offering Ribbon — Fadas’ Grace', tag: st.fadasGraceActive ? 'Active' : '+1 Move', closeOnRun: true,
      detail: st.fadasGraceActive ? 'Fadas’ Grace (+1 Move until next Camp rest) is active; spring water still heals +14 HP.' : 'Grants Fadas’ Grace (+1 Move to all heroes until next Camp rest) & +14 HP.',
      run: (s) => { s.state.fadasGraceActive = true; for (const h of s.state.party) { s.recomputeHeroStats(h); h.hp = Math.min(h.maxHp, h.hp + 14); } s.notifyToast('✨ Fadas’ Grace bound! All heroes gain +1 Move until next Camp rest (+14 HP).', 'quest'); s.emitChange(); } },
    { id: 'moss', icon: '🌿', label: 'Harvest Fadas’ Spring-Moss', tag: used('moss') ? 'Claimed' : '+2 Rare Reagent', disabled: used('moss'), closeOnRun: false,
      detail: used('moss') ? 'You have already harvested the luminous moss from this dolmen spring.' : 'Gather 2× Fadas’ Spring-Moss & +20 Alpine Herbalism XP.',
      run: (s) => { mark('moss'); s.addItem('mat_fadas_spring_moss', 2); s.grantProfessionXp('herbalism', 20); s.notifyToast('🌿 Harvested 2× Fadas’ Spring-Moss (+20 Herbalism XP).', 'quest'); } },
    craftBtn('herbalism', 'Brew at the Dolmen Spring'),
  ];
  if (poi.asset === 'poi_wayside_oratoire') {
    const hasVotive = store.getItemQty('con_beeswax_votive') >= 1;
    return [
      { id: 'votive', icon: '🕯️', label: hasVotive ? 'Light Pyrenean Beeswax Votive (-14% Suspicion)' : 'Leave 6g Candle Alms (-8% Suspicion)', tag: hasVotive ? 'Beeswax Votive' : '6g Alms', disabled: !hasVotive && st.gold < 6, closeOnRun: false,
        detail: hasVotive ? 'Consumes 1× Beeswax Votive: lowers Tribunal Suspicion by -14% and heals party +15 HP.' : 'Pay 6g for a wayside taper: lowers Tribunal Suspicion by -8% and heals party +10 HP.',
        run: (s) => { if (s.getItemQty('con_beeswax_votive') >= 1) { s.consumeItem('con_beeswax_votive', 1); s.adjustSuspicion(-14, 'Beeswax votive offered at wayside oratoire'); for (const h of s.state.party) h.hp = Math.min(h.maxHp, h.hp + 15); } else if (s.state.gold >= 6) { s.state.gold -= 6; s.adjustSuspicion(-8, 'Pilgrim taper alms at wayside oratoire'); for (const h of s.state.party) h.hp = Math.min(h.maxHp, h.hp + 10); } s.emitChange(); } },
      { id: 'shelter_rest', icon: '⛺', label: 'Rest Under Pilgrim Eaves', tag: '+20 HP', closeOnRun: true,
        detail: 'Catch your breath beneath the dry timber shelter: restores +20 HP to every hero.',
        run: (s) => { for (const h of s.state.party) h.hp = Math.min(h.maxHp, h.hp + 20); s.notifyToast('⛺ The company rests under the pilgrim shelter (+20 HP).', 'info'); s.emitChange(); } },
      { id: 'scratches', icon: '🔍', label: 'Inspect Carved Pilgrim Marks', tag: used('scratches') ? 'Logged' : 'Mystery Clue', disabled: used('scratches'), closeOnRun: false,
        detail: 'Study the tiny Occitan charcoal scratches tucked behind the iron grille.',
        run: (s) => { mark('scratches'); s.addClue('Oratoire Pilgrim Scratches: "When the road bar drops at Camurac, look in the outer ravine for the cellar ring."'); } },
    ];
  }
  if (poi.asset === 'poi_shepherd_trough_cairn') return [
    { id: 'salt', icon: '🧂', label: 'Chip Aragon Rock-Salt', tag: used('salt') ? 'Claimed' : '+2 Material', disabled: used('salt'), closeOnRun: false,
      detail: used('salt') ? 'Only weathered limestone remains around the salt-lick block.' : 'Break off 2× Aragon Rock-Salt Blocks for curing rations or indigo wool fulling.',
      run: (s) => { mark('salt'); s.addItem('mat_aragon_rock_salt', 2); s.grantProfessionXp('cooking', 12); s.notifyToast('🧂 Chipped 2× Aragon Rock-Salt Blocks (+12 Cooking XP).', 'quest'); } },
    { id: 'trough_drink', icon: '💧', label: 'Drink Cold Mountain Spring', tag: '+18 HP', closeOnRun: true,
      detail: 'Wash trail dust and drink fresh snowmelt from the spout (+18 HP all heroes).',
      run: (s) => { for (const h of s.state.party) h.hp = Math.min(h.maxHp, h.hp + 18); s.notifyToast('💧 Refreshed at the mountain spring-trough (+18 HP).', 'info'); s.emitChange(); } },
    { id: 'tallies', icon: '🪵', label: 'Read Shepherd Tally-Sticks (Talhas)', tag: used('tallies') ? 'Logged' : '+8 Maury Trust', disabled: used('tallies'), closeOnRun: false,
      detail: 'Decipher the notched juniper transhumance tallies wedged into the dry-stone cairn.',
      run: (s) => { mark('tallies'); s.adjustOstalTrust('maury', 8); s.addClue('Shepherd Talhas at Cairn: Pierre Maury’s drove marks match the silver bell-and-crook seal dropped near the sabotaged salt cart.'); } },
  ];
  if (poi.asset === 'poi_communal_bread_oven') return [
    craftBtn('cooking', 'Bake at the Communal Bread Oven'),
    { id: 'loaf', icon: '🍞', label: 'Share Warm Rye Loaf', tag: used('loaf') ? 'Claimed' : '+1 Loaf & Trust', disabled: used('loaf'), closeOnRun: false,
      detail: used('loaf') ? 'The morning batch is already cooling in village baskets.' : 'Take 1× Warm Rye Loaf and earn +10 Trust with the local Ostal.',
      run: (s, p) => { mark('loaf'); s.addItem('con_hearth_bread', 1); s.adjustOstalTrust(getRegionalOstal(p.region, p.label), 10); } },
    { id: 'gossip', icon: '🗣️', label: 'Listen to Oven-Bench Gossip', tag: used('gossip') ? 'Logged' : 'Testimony', disabled: used('gossip'), closeOnRun: false,
      detail: 'Hear what neighbors whisper while waiting for their sourdough crust to turn.',
      run: (s) => { mark('gossip'); s.addClue('Communal Oven Gossip: "Mengarde Clergue’s slab in Carnesses Chapel sits right beside a loose priest-hole flagstone—nobody dares lift it by daylight."'); } },
  ];
  if (poi.asset === 'poi_roofed_lavoir') return [
    craftBtn('woolcraft', 'Full & Stitch at the Stone Lavoir'),
    { id: 'fleece', icon: '🧶', label: 'Gather Washed Pyrenean Fleece', tag: used('fleece') ? 'Claimed' : '+2 Fleece', disabled: used('fleece'), closeOnRun: false,
      detail: used('fleece') ? 'The drying rails are bare for now.' : 'Collect 2× Combed Montaillou Fleece & +14 Woolcraft XP.',
      run: (s) => { mark('fleece'); s.addItem('mat_pyrenean_fleece', 2); s.grantProfessionXp('woolcraft', 14); s.notifyToast('🧶 Gathered 2× Combed Montaillou Fleece (+14 Woolcraft XP).', 'quest'); } },
    { id: 'whispers', icon: '🗣️', label: 'Overhear Laundress Whispers', tag: used('whispers') ? 'Logged' : '+8 Lizier Trust', disabled: used('whispers'), closeOnRun: false,
      detail: 'Laundresses notice every patrol shift and every sealed door in town.',
      run: (s) => { mark('whispers'); s.adjustOstalTrust('lizier', 8); s.addClue('Lavoir Laundress Testimony: "The town watch rotates slowly during Night Curfew (20:30–05:30)—that’s when families slip into confiscated ostals to rescue their heirlooms."'); } },
  ];
  if (poi.asset === 'poi_colombier_apiary') return [
    { id: 'wax', icon: '🍯', label: 'Harvest Honeycomb & Beeswax', tag: used('wax') ? 'Claimed' : '+2 Material', disabled: used('wax'), closeOnRun: false,
      detail: used('wax') ? 'The straw skeps need time to refill with mountain lavender honey.' : 'Gather 2× Pyrenean Honeycomb & Beeswax & +16 Herbalism XP.',
      run: (s) => { mark('wax'); s.addItem('mat_pyrenean_beeswax', 2); s.grantProfessionXp('herbalism', 16); s.notifyToast('🍯 Harvested 2× Pyrenean Honeycomb & Beeswax (+16 Herbalism XP).', 'quest'); } },
    craftBtn('herbalism', 'Prepare Beeswax Votives & Tinctures'),
    { id: 'pigeon', icon: '🕊️', label: 'Intercept Pamiers Carrier Pigeon', tag: used('pigeon') ? 'Intercepted' : '-15% Suspicion', disabled: used('pigeon'), closeOnRun: false,
      detail: used('pigeon') ? 'The tribunal courier bird has already been diverted.' : 'Swap the wax-sealed Pamiers dispatch tube: lowers Tribunal Suspicion by -15%!',
      run: (s) => { mark('pigeon'); s.adjustSuspicion(-15, 'Intercepted Pamiers courier pigeon at colombier'); s.addClue('Intercepted Colombier Dispatch: Fournier’s clerks only drop road-cordon toll bars once Suspicion reaches 55% or after Night Curfew.'); } },
  ]; const ostal = getRegionalOstal(poi.region, poi.label), trust = st.ostalTrust[ostal] ?? 0, tier = getOstalTierLabel(trust);
  return [
    craftBtn('cooking', 'Cook Over the Foganha Cauldron'),
    { id: 'warmth', icon: '🔥', label: `Warm Hands & Hear Ostal ${ostal[0].toUpperCase() + ostal.slice(1)} Gossip`, tag: trust >= 25 ? `Welcomed (${tier.label})` : `Needs Trust 25 (${trust})`, disabled: trust < 25, closeOnRun: false,
      detail: trust >= 25 ? 'Restores +22 HP to your party and logs quiet fireside testimony.' : `Raise Ostal ${ostal[0].toUpperCase() + ostal.slice(1)} Trust to 25 (Welcomed) to be invited to the bench.`,
      run: (s) => { for (const h of s.state.party) h.hp = Math.min(h.maxHp, h.hp + 22); if (!used('warmth')) { mark('warmth'); s.addClue(`Foganha Testimony (Ostal ${ostal[0].toUpperCase() + ostal.slice(1)}): "When an ostal trusts you like kin (Trust 50+), check the Hollow Beech trees in the woods—and at Hearth-Sworn (75+), knock on the solier planks after curfew."`); } s.notifyToast('🔥 Warmed by the foganha hearth (+22 HP).', 'info'); s.emitChange(); } },
    { id: 'supper', icon: '🍲', label: 'Free Fireside Supper (Well-Fed)', tag: trust >= 50 ? 'Trusted Kin' : `Needs Trust 50 (${trust})`, disabled: trust < 50, closeOnRun: true,
      detail: trust >= 50 ? 'Full heal + Well-Fed (+6 Max HP & +1 ATK) for the entire party at zero gold cost!' : `Raise Ostal ${ostal[0].toUpperCase() + ostal.slice(1)} Trust to 50 (Trusted Kin) for free hearth suppers.`,
      run: (s) => { for (const h of s.state.party) { h.wellFed = true; s.recomputeHeroStats(h); h.hp = h.maxHp; } if (!used('supper')) { mark('supper'); s.adjustOstalTrust(ostal, 6); } s.notifyToast('🍲 Shared a free Fireside Supper! Entire company is Well-Fed (+6 Max HP, +1 ATK).', 'quest'); s.emitChange(); } },
  ];
}
const TUNNEL_PAIRS: Array<{ key: string; region: string; interiorModel: string; hatchLabel: string; indoorLabel: string }> = [
  { key: 'valfoix', region: 'valfoix', interiorModel: 'int_golden_fleece_tavern', hatchLabel: 'Valfoix Ravine Smuggler Hatch', indoorLabel: 'Valfoix Tavern Smuggler Trapdoor' },
  { key: 'montaillou', region: 'montaillou', interiorModel: 'int_montaillou_fort_ostal', hatchLabel: 'Montaillou Ravine Smuggler Hatch', indoorLabel: 'Montaillou Ostal Smuggler Trapdoor' },
  { key: 'camurac_frontier', region: 'camurac_frontier', interiorModel: 'int_camurac_frontier_post', hatchLabel: 'Camurac Frontier Smuggler Hatch', indoorLabel: 'Camurac Post Smuggler Trapdoor' },
];
export function resolveSmugglerTunnelDestination(poi: PoiTarget, worldData: WorldData): { zone: ZoneId; spawnX: number; spawnZ: number; regionId: string; destLabel: string } | null {
  const lbl = poi.label.toLowerCase(); const pair = TUNNEL_PAIRS.find((p) => lbl.includes(p.key.split('_')[0]) || p.region === poi.region) ?? TUNNEL_PAIRS[0];
  const ow = worldData.zones.overworld; if (!ow) return null;
  if (isInteriorZone(poi.zone)) {
    const hatch = ow.instances.find((i) => i.asset === 'poi_smuggler_cellar' && ((i.label || '').toLowerCase().includes(pair.key.split('_')[0]) || i.region === pair.region));
    if (!hatch) return null;
    return { zone: 'overworld', spawnX: Math.round(hatch.x + Math.sin(hatch.yaw || 0) * 2.2), spawnZ: Math.round(hatch.z + Math.cos(hatch.yaw || 0) * 2.2), regionId: pair.region, destLabel: pair.hatchLabel };
  }
  const bIdx = ow.instances.findIndex((i) => resolveInteriorModelAsset(i) === pair.interiorModel && (i.region === pair.region || pair.interiorModel === 'int_golden_fleece_tavern'));
  if (bIdx < 0) return null; return { zone: getInteriorIdForBuilding(bIdx), spawnX: 7, spawnZ: 9, regionId: pair.region, destLabel: pair.indoorLabel };
}