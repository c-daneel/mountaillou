import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { DialogueChoice, DialogueNode, DialogueTree, ShopId, StoryData } from '../core/types';
import { audioSystem } from './AudioSystem';

const SHOP_BY_DIALOGUE: Record<string, ShopId> = {
  dlg_blacksmith_guilhem: 'blacksmith', dlg_apothecary: 'apothecary', dlg_beatrice_herbalist: 'herbalist', dlg_gaston_tavern: 'tavern', dlg_caravan_peddler: 'peddler',
  dlg_bg_alaza_s_az_ma: 'stall_montaillou_produce', dlg_bg_master_arnaut_the_draper: 'stall_valfoix_draper',
  dlg_bg_sibille_the_herb_wife: 'stall_valfoix_produce', dlg_bg_raimon_of_perpignan_spice_factor_: 'stall_valfoix_spice',
};
const DLG_BOOK_MAP: Record<string, string> = {
  dlg_inquisitor_matthieu: 'book_10_tribunal_dossier', dlg_gaston_tavern: 'book_11_valfoix_charter', dlg_blacksmith_guilhem: 'book_12_smith_treatise',
  dlg_millers_wife: 'book_16_millers_harvest_log', dlg_river_ferryman: 'book_17_ferryman_tollbook', dlg_apothecary: 'book_18_apothecary_compendium',
  dlg_bard_troubadour: 'book_19_troubadour_songbook', dlg_guard_arnaud: 'book_20_arnaud_watch_log', dlg_alpine_shepherd: 'book_15_shepherd_rubbing', dlg_corvin_watchtower: 'book_09_watchtower_chart',
};

type BgNpcLine = [string, string, string?, string?];
const REGION_LABEL: Record<string, string> = {
  montaillou: 'Montaillou Village', valfoix: 'Valfoix Bastide', hamlet_switchback: 'Hamlet Switchback',
  wheat_farms: 'Golden Wheat Farms', shepherd_passes: 'High Shepherd Passes', river_shrine: 'Weeping River Shrine', pine_crossroads: 'Pine Crossroads',
  prades_village: "Prades d'Aillou", comus_pastures: 'Comus High Pastures', camurac_frontier: 'Col de Camurac Frontier',
  gorges_de_la_frau: 'Gorges de la Frau', montsegur_crag: 'Pog de Montségur Crag', ax_les_thermes: 'Ax-les-Thermes',
};
const BG_NPC_DIALOGUES: Record<string, BgNpcLine> = {
  // Real historical Montaillou villagers (Jacques Fournier's Inquisition register, 1318–1325)
  'pons clergue': ['Patriarch of the Clergue Ostal', 'Four winters now the frost has lingered past Easter. Keep your voice low near the rectory—my son Bernard carries enough worry for ten parishes.', 'How fares the village?', 'Folks still trade rye and cheese on the terrace, yet every hearth burns colder than it did in my youth.'],
  'mengarde clergue': ['Matriarch of the Clergue Ostal', "An ostal's luck lives in its hearth-ash and roof-beams. Never scatter cold cinders before sunrise, traveller."],
  'guillemette maury': ['Maury Household', 'Pierre left his best ewes up by the sheepfold again. At least the white Patou dogs keep the grey wolves off the ridge.'],
  'jean maury': ['Young Mountain Shepherd', 'We used to drive the flocks all the way down to Catalonia when the snows came. Now even the low passes hum with that violet mist.'],
  'raymond maury (parish weaver)': ['Parish Weaver', 'Hear the shuttle clack? Good Montaillou wool keeps out Pyrenean sleet better than any lowland velvet from Foix.'],
  'fabrisse rives': ['Village Wine-Seller', 'Every whispered secret in Montaillou crosses my threshold sooner or later—usually over a jug of sour Ariège claret.', 'Heard any rumours?', 'Shepherds swear pale candles flicker behind the collapsed Château masonry whenever the wind drops.'],
  'grazide rives': ['Montaillou Villager', "When the sun breaks over the Château crag, you'd almost forget the inquisitors down in Valfoix ever wrote our names in their ledgers."],
  'brune pourcel': ['Village Spinner', 'Draw your water deep at the well, stranger. The mountain spring runs sweet so long as the high stones stay clean.'],
  'alazaïs azéma': ['Cheese-Seller', "Fresh ewe's-milk tomme, salted this week and aged on pine boards! Even the Bishop's clerks send mules up the switchback for a wheel."],
  'pierre azéma': ['Village Elder', 'I helped haul limestone when the old Châtelain patched the keep wall. Nobody dared dig beneath the north vault even then.'],
  'raymond belot': ['Belot Ostal Farmer', "Our hayloft is half empty and October isn't done. If your company clears Pine Crossroads, maybe the salt-peddlers will climb again."],
  'guillemette belot': ['Belot Household', "Turnip greens, winter leeks, and rowan sprigs above the lintel—that's how a mountain house endures."],
  'arnaud vital (village cobbler)': ['Village Cobbler', "Hobnails and greased ox-hide! Bring me boots chewed by scree and I'll sole them stout enough for Watchtower Ridge."],
  'alazaïs fauré': ['East Meadow Villager', "Watch the red squirrels in the beech boughs—they've hoarded twice their usual acorns. A hard winter is coming."],
  'bernard marty (highland drover)': ['Highland Drover', "Don't climb toward the Château crag unprepared. Strange lights dance behind the cliff cleft after dusk."],
  'castellan bailiff of foix': ['Castellan Garrison of Foix', "The Count of Foix keeps this hilltop keep garrisoned tight—not like that old Alion border fort down by Hamlet Switchback, which the Crusaders pulled down back in '44.", 'Heard anything beneath the keep?', 'Aye—strange humming rises through the north cellar stones when the mist rolls in, and dry-stone rubble blocks the old outer cliff cleft.'],
  'montaillou woodcutter': ['Village Woodcutter', 'Beechwood splits clean if you season it dry. Lately the timber up by the standing stones smells of burnt pitch.'],
  // Bustling Valfoix Bastide citizens
  'master arnaut the draper': ['Cloth Merchant', 'Scarlet broadcloth from Carcassonne and fine dyed wool! Though with brigands choking Pine Crossroads, this bolt may be my last for a month.'],
  'sibille the herb-wife': ['Market Herb-Wife', 'Garlic braids, dried thyme, and sweet winter apples—fresher than anything Master Anselme locks in his apothecary jars!'],
  'raimon of perpignan (spice factor)': ['Catalan Spice Factor', 'Saffron, cloves, and Catalan sea-salt! Half my mule-train turned back at the tollhouse when they heard wolves howling at noon.'],
  'notary peire de foix': ['Tribunal Notary', 'Parchment, wax seals, and depositions from dawn till vespers. Brother Matthieu demands every mountain rumour copied in triplicate.'],
  'brother guiraut (mendicant friar)': ['Mendicant Friar', 'Peace be upon your company, travellers. Pray the Seven Hearths burn clean again before fear turns neighbour against neighbour.'],
  'jacotte the laundress': ['West Quarter Laundress', "Three buckets drawn from the well and still the soot from Master Guilhem's forge settles on my linens!"],
  'apprentice hugo': ['Smithy Apprentice', "Pump the bellows, haul the charcoal, quench the tongs—Master Guilhem says I can't touch silver inlay till my wrists stop shaking."],
  'maître estève (guild carter)': ["Carters' Guild Master", 'Two axles cracked on the quarry road and an overturned wine wagon at the crossroads. A bad season for honest teamsters!'],
  'alix the silk-spinner': ['Silk-Spinner', 'Listen closely and you can hear three looms beating time down our lane. Valfoix dresses half the nobles of the Ariège.'],
  'pons the chandler': ['Wax Chandler', "Beeswax tapers for the chapel, tallow dips for the watch! Nobody wants to sit in the dark since the Hearth-blight began."],
  "marguerite the baker's daughter": ['South Gate Bakery', 'Warm rye loaves straight from the brick oven! Follow the smell down South Street before the watchmen buy the lot.'],
  'clerk bernat (counting-house)': ['Counting-House Clerk', 'Silver deniers from the old Roman veins still cross my counting-table—tarnished black until you rub them with vinegar.'],
  'old mason jordan': ['Master Stonemason', "Look at the fit of these bastide curtain-walls—dressed limestone blocks locked tight without a thumb's gap between them!"],
  'douce of valfoix': ['Tavern Regular', 'When Jaufre tunes his lute inside the Golden Fleece, even the sternest tribunal clerk forgets his inkhorn for an hour.'],
  'porter guillem': ['Market Porter', 'Mind your boots—casks of olive oil and quarry iron weigh heavier every trip across the cobbles.'],
  'esclarmonde (retired midwife)': ['Valfoix Elder', "I've delivered babes from here to Montaillou for forty years. Mountain folk are stubborn as slate, thank the saints."],
  "armorer's journeyman marc": ['Armorer Journeyman', "Riveting brigandine plates takes patience—one loose stud and a boar's tusk finds the gap."],
  'suburb cottager mateu': ['East Suburb Resident', "Rent's cheaper outside the east gate, though we bar the shutters tight whenever quarry rats stir at night."],
  'valfoix halberdier': ['Bastide Watch', 'Keep weapons peace-bonded inside the market square, friends. Sergeant Arnaud runs a strict watch.'],
  'south gate watchman': ['South Gate Watch', 'Road south to Foix is quiet today, though the quarry carts from the east gate have been late all week.'],
  'barracks patrol guard': ['Watch Barracks Patrol', "We've doubled the evening patrols around the apothecary and courthouse. Stay to the lantern-lit streets after dusk."],
  'valfoix townswoman': ['Valfoix Citizen', 'The fountain water sparkles bright today—my children spend half the morning chasing the market dogs around the basin.'],
  'market citizen': ['Valfoix Burgher', "Check the bounty board by the fountain if you're looking for silver. Plenty of trouble on the roads lately."],
  'bakery patron': ['Valfoix Citizen', 'Nothing beats honeyed rye bread warm off the hearth after walking in from the valley farms.'],
  // Hamlets, farms & countryside
  'prades tavernier (itinerant weaver)': ['Itinerant Montaillou Weaver', 'Down to Valfoix with woven wool, back up the switchback with salt and needles—my knees know every stone on this road.'],
  'toll-keeper raimon': ['Switchback Toll-Keeper', "No toll today, friends. Any armed company willing to clear brigands off the king's road walks free by me."],
  'guillaume baille (shepherd)': ['Highland Shepherd', 'Keep upwind of the limestone cave—an old bear with eyes like burning coals drove our flock off the scree.'],
  'mengarde buscailh (farmhand)': ['Wheat Farmhand', 'We stacked the dry sheaves early, yet barn rats still find every spilled ear of grain before the terrier does.'],
  'wheat harvester': ['Valley Harvester', 'The western furrows took that violet blight hard, though the cattle still graze well along the meadow bank.'],
  'pilgrim ermengarde': ['Shrine Pilgrim', 'I came to dip a ribbon at the river shrine for fever, only to find mist-spirits drifting over the stepping-ford.'],
  'sybille peyre (vigil pilgrim)': ['Carnesses Vigil Pilgrim', 'Lady Béatrice and the village women light beeswax tapers at Carnesses whenever the winter mist rises off la solane.'],
  'guillaume fort': ['Fort Ostal Keeper', 'Keep your lantern hooded after sunset, friend. Our solier floorboard hides honest neighbours when Fournier’s sergeants ride past Montaillou.'],
  'guillaume maury (shepherd kin)': ['Prades Shepherd Kin', 'From Montaillou to Prades and over the Col to Catalonia—Pierre’s flocks know every dry stone wall on the plateau.'],
  'raymonde tavernier': ['Prades Weaver Household', 'We dye our wool with woad and walnut husks. If a blue skein hangs in our window, take the high Comus track instead of Camurac.'],
  'jean benet (comus herdsman)': ['Comus High-Meadow Herdsman', 'Mountain rue and golden gentian grow thick along the Comus ridges—though wolves prowl the sheep-folds once dusk settles.'],
  'philippe d’alayrac (guide)': ['Gorges de la Frau Guide', 'Only trusted friends of the Montaillou ostals learn the narrow goat-ledge down to Bon Homme Bélibaste’s fire.'],
  'hermit of the pog': ['Montségur Crag Hermit', 'Two hundred souls walked into the flames of the Prat dels Cremats in 1244. Read the Authié Gospel on our lectern—peaceful believers never touched Corvin’s silver sorcery.'],
  'sibille d’ax (bath attendant)': ['Bassin des Ladres Attendant', 'The sulfur springs of Ax-les-Thermes mend chilled bones after a mountain march—though Arnaud Sicre sits by the notary house listening to every whisper.'],
};

const NPC_MATCH_RULES: Array<{ test: (asset: string, lbl: string, reg: string) => boolean; id: string }> = [
  { test: (_, l) => l.includes('sacristan') || l.includes('guilhem benet'), id: 'dlg_carnesses_vigil' },
  { test: (_, l) => l.includes('grazide lizier'), id: 'dlg_grazide_lizier' },
  { test: (_, l) => l.includes('bailiff bernard') || l.includes('gaillard'), id: 'dlg_bernard_bailiff' },
  { test: (_, l) => l.includes('belibaste') || l.includes('bélibaste'), id: 'dlg_belibaste_parfait' },
  { test: (_, l) => l.includes('arnaud sicre'), id: 'dlg_arnaud_sicre_spy' },
  { test: (_, l) => l.includes('prades tavernier'), id: 'dlg_prades_tavernier' },
  { test: (_, l) => l.includes('pierre'), id: 'dlg_pierre_shepherd' },
  { test: (_, l) => l.includes('beatrice'), id: 'dlg_beatrice_herbalist' },
  { test: (a, l) => l.includes('arnaud') || a === 'npc_city_guard', id: 'dlg_guard_arnaud' },
  { test: (a, l) => l.includes('gaston') || a === 'npc_tavern_keeper', id: 'dlg_gaston_tavern' },
  { test: (a, l) => l.includes('guilhem') || a === 'npc_blacksmith', id: 'dlg_blacksmith_guilhem' },
  { test: (a, l) => l.includes('matthieu') || a === 'npc_inquisitor', id: 'dlg_inquisitor_matthieu' },
  { test: (a, l) => l.includes('anselme') || a === 'npc_apothecary', id: 'dlg_apothecary' },
  { test: (a, l) => l.includes('jaufre') || a === 'npc_bard_troubadour', id: 'dlg_bard_troubadour' },
  { test: (a, l) => l.includes('peddler') || l.includes('bertran') || a === 'npc_merchant_peddler', id: 'dlg_caravan_peddler' },
  { test: (_, l, r) => l.includes('mill') || r === 'wheat_farms', id: 'dlg_millers_wife' },
  { test: (_, l, r) => l.includes('ferry') || r === 'river_shrine', id: 'dlg_river_ferryman' },
  { test: (_, l, r) => l.includes('raimond') || r === 'shepherd_passes' || r === 'hamlet_switchback', id: 'dlg_alpine_shepherd' },
  { test: (a) => a === 'enemy_coven_warlock', id: 'dlg_corvin_watchtower' },
  { test: (a) => a === 'enemy_wicker_fiend', id: 'dlg_hollow_shepherd' },
];

export class DialogueSystem {
  private dialogues: DialogueTree[] = []; private bgDialogues = new Map<string, DialogueTree>();
  private story: StoryData | null = null; private pendingCombatAfterClose: { enemyIndices: number[]; regionId: string } | null = null;
  public init(story: StoryData): void {
    this.story = story; this.dialogues = story.dialogues;
    eventBus.on('dialogue:open', ({ dialogueId, startNode }) => this.openDialogue(dialogueId, startNode));
    eventBus.on('dialogue:close', () => this.closeDialogue());
  }
  public getAllDialogues(): DialogueTree[] { return this.dialogues; }
  public byId(id: string): DialogueTree | null { return this.dialogues.find((d) => d.id === id) ?? this.bgDialogues.get(id) ?? null; }
  public getShopForDialogue(dialogueId: string): ShopId | null { return SHOP_BY_DIALOGUE[dialogueId] ?? null; }
  public queueBossCombatAfterDialogue(enemyIndices: number[], regionId: string): void { this.pendingCombatAfterClose = { enemyIndices, regionId }; }
  private getOrCreateBgDialogue(asset: string, label: string, regionId: string, spec: BgNpcLine): DialogueTree {
    const id = `dlg_bg_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    const existing = this.bgDialogues.get(id); if (existing) return existing;
    const [title, line1, qLabel, line2] = spec;
    const nodes: Record<string, DialogueNode> = {
      n0: { speaker: label, text: line1, choices: qLabel && line2 ? [{ label: qLabel, next: 'n1' }, { label: 'Safe travels.', next: null }] : [{ label: 'Good day to you.', next: null }] },
    };
    if (qLabel && line2) nodes.n1 = { speaker: label, text: line2, choices: [{ label: 'Thank you. Farewell.', next: null }] };
    const built: DialogueTree = { id, npcId: asset, npcName: label, title, location: REGION_LABEL[regionId] ?? 'Province of Foix', accent: '#d97706', startNode: 'n0', nodes };
    this.bgDialogues.set(id, built); return built;
  }
  public findDialogueForNpc(asset: string, label: string | undefined, regionId: string): DialogueTree | null {
    const lbl = (label || '').trim().toLowerCase();
    if (lbl.includes('father bernard') || (lbl.includes('bernard') && !lbl.includes('marty') && !lbl.includes('bailiff'))) {
      return this.byId(gameStore.state.cleansedHearths.length >= 4 || regionId === 'dungeon_crypt' ? 'dlg_bernard_climax' : 'dlg_bernard_act1') ?? this.dialogues[0] ?? null;
    }
    if (lbl && BG_NPC_DIALOGUES[lbl]) return this.getOrCreateBgDialogue(asset, label!.trim(), regionId, BG_NPC_DIALOGUES[lbl]);
    const rule = NPC_MATCH_RULES.find((r) => r.test(asset, lbl, regionId));
    return rule ? this.byId(rule.id) : (this.dialogues.find((d) => d.npcId === asset) ?? this.byId('dlg_pierre_shepherd'));
  }
  public openDialogue(dialogueId: string, startNode?: string): void {
    const tree = this.byId(dialogueId); if (!tree) return;
    gameStore.state.activeDialogueId = tree.id; gameStore.state.activeDialogueNodeId = startNode || tree.startNode;
    gameStore.setMode('dialogue'); this.processCurrentNodeRewards();
  }
  public getCurrent(): { tree: DialogueTree; node: DialogueNode } | null {
    const { activeDialogueId, activeDialogueNodeId } = gameStore.state;
    const tree = activeDialogueId ? this.byId(activeDialogueId) : null;
    const node = tree && activeDialogueNodeId ? tree.nodes[activeDialogueNodeId] : null;
    return tree && node ? { tree, node } : null;
  }
  public isChoiceTagMatched(choice: DialogueChoice): boolean {
    if (!choice.tag) return false;
    const lower = choice.tag.toLowerCase();
    return gameStore.state.party.some((h) => h.classTag.toLowerCase() === lower || h.classId.toLowerCase() === lower);
  }
  public selectChoice(choiceIndex: number): void {
    const cur = this.getCurrent(), choice = cur?.node.choices[choiceIndex];
    if (!cur || !choice) return;
    if (choice.clue) gameStore.addClue(choice.clue);
    if (choice.reward) { gameStore.notifyToast(choice.reward, 'quest'); this.grantDialogueRewardText(choice.reward); }
    this.evaluateMoralChoiceConsequence(cur.tree.id, choice.label, choice.tag);
    eventBus.emit('dialogue:choice', { dialogueId: cur.tree.id, nodeId: gameStore.state.activeDialogueNodeId || cur.tree.startNode, choiceLabel: choice.label, tag: choice.tag });
    if (!choice.next || !cur.tree.nodes[choice.next]) { this.closeDialogue(); return; }
    gameStore.state.activeDialogueNodeId = choice.next; this.processCurrentNodeRewards(); gameStore.emitChange();
  }
  private grantDialogueRewardText(rewardText: string): void {
    const l = rewardText.toLowerCase();
    if (l.includes('tonic') || l.includes('herb')) gameStore.addItem('con_rowan_tonic', 1);
    else if (l.includes('wine') || l.includes('claret')) gameStore.addItem('con_spiced_wine', 1);
    else if (l.includes('oil')) gameStore.addItem('thr_pitch_oil', 1);
    else if (l.includes('holy')) gameStore.addItem('thr_holy_water', 1);
    else if (l.includes('silver') || l.includes('gold') || l.includes('denier')) { gameStore.grantXpAndGold(10, 30); audioSystem.playSfx('coin'); }
  }
  private evaluateMoralChoiceConsequence(dialogueId: string, choiceLabel: string, choiceTag?: string): void {
    const l = choiceLabel.toLowerCase(), tag = (choiceTag || '').toLowerCase(), has = (...w: string[]) => w.some((s) => l.includes(s));
    if (dialogueId === 'dlg_inquisitor_matthieu') {
      if (has('expose', 'report', 'hand over', 'seal')) { gameStore.recordMoralChoice('bernard_tribunal', 'exposed_to_matthieu', 'ring_inquisitor_seal'); gameStore.adjustSuspicion(-14, 'Cooperated with Valfoix Tribunal'); gameStore.adjustOstalTrust('clergue', -12); }
      else if (has('shield', 'withhold', 'protect')) { gameStore.recordMoralChoice('bernard_tribunal', 'shielded_bernard', 'wpn_penitent_censer'); gameStore.adjustSuspicion(12, 'Withheld testimony from Tribunal'); gameStore.adjustOstalTrust('maury', 12); }
    } else if (dialogueId === 'dlg_bernard_climax') {
      if (has('forgive', 'mercy', 'redeem', 'help')) { gameStore.recordMoralChoice('bernard_fate', 'spared_penitent', 'wpn_penitent_censer'); gameStore.adjustOstalTrust('clergue', 14); }
      else if (has('condemn', 'justice', 'tribunal')) { gameStore.recordMoralChoice('bernard_fate', 'condemned', 'ring_inquisitor_seal'); gameStore.adjustSuspicion(-10, 'Delivered Rector Clergue to Tribunal'); }
    } else if ((dialogueId === 'dlg_guard_arnaud' || dialogueId === 'dlg_caravan_peddler') && (has('spare', 'smuggle', 'deal') || tag === 'rogue')) {
      gameStore.recordMoralChoice('reynaud_choice', 'spared_reynaud', 'ring_smuggler_band'); gameStore.addItem('qst_smuggler_key', 1); gameStore.adjustSuspicion(8, 'Smuggler pact drew watch eyes');
    } else if (dialogueId === 'dlg_carnesses_vigil') {
      if (has('promise', 'secret')) { gameStore.adjustOstalTrust('planissoles', 16); gameStore.adjustOstalTrust('lizier', 10); }
    } else if (dialogueId === 'dlg_grazide_lizier') {
      if (has('swear', 'defend')) { gameStore.adjustOstalTrust('lizier', 18); gameStore.adjustOstalTrust('maury', 8); }
    } else if (dialogueId === 'dlg_bernard_bailiff') {
      if (has('report', 'lower')) { gameStore.adjustSuspicion(-15, 'Reported smugglers at Camurac cordon'); gameStore.adjustOstalTrust('clergue', 10); }
      else if (has('refuse', 'defy')) { gameStore.adjustSuspicion(14, 'Defied Bailiff Bernard at Camurac'); gameStore.adjustOstalTrust('maury', 12); gameStore.adjustOstalTrust('lizier', 10); }
    } else if (dialogueId === 'dlg_belibaste_parfait') {
      if (has('warn', 'sicre')) { gameStore.adjustOstalTrust('authie', 22); gameStore.adjustOstalTrust('maury', 12); gameStore.adjustSuspicion(8, 'Warned Cathar Bon Homme'); }
      else if (has('truth', 'clear')) { gameStore.adjustOstalTrust('authie', 14); }
    } else if (dialogueId === 'dlg_arnaud_sicre_spy') {
      if (has('confront', 'burn')) { gameStore.adjustOstalTrust('authie', 18); gameStore.adjustSuspicion(12, 'Confronted Fournier informant'); }
      else if (has('truce', 'quiet')) { gameStore.adjustSuspicion(-10, 'Struck quiet truce with Arnaud Sicre'); }
    } else if (dialogueId === 'dlg_prades_tavernier' && has('trail', 'wool', 'secret')) {
      gameStore.adjustOstalTrust('maury', 12); gameStore.adjustOstalTrust('authie', 10);
    }
  }
  private processCurrentNodeRewards(): void {
    const cur = this.getCurrent(); if (!cur) return;
    if (cur.node.clue) gameStore.addClue(cur.node.clue);
    const bookId = DLG_BOOK_MAP[cur.tree.id], book = bookId ? this.story?.books.find((b) => b.id === bookId) : undefined;
    if (book && !gameStore.state.unlockedBooks.includes(book.id)) { audioSystem.playSfx('page'); gameStore.unlockBook(book.id, book.title); }
  }
  public closeDialogue(): void {
    gameStore.state.activeDialogueId = null; gameStore.state.activeDialogueNodeId = null;
    if (gameStore.state.mode === 'dialogue') gameStore.setMode('exploration');
    gameStore.emitChange();
    if (this.pendingCombatAfterClose) {
      const { enemyIndices, regionId } = this.pendingCombatAfterClose; this.pendingCombatAfterClose = null;
      audioSystem.playSfx('sword'); eventBus.emit('combat:start', { enemyInstanceIndices: enemyIndices, regionId, initiatorHeroIndex: gameStore.state.selectedHeroIndex, engagedEnemyInstanceIndex: enemyIndices[0] });
    }
  }
}
export const dialogueSystem = new DialogueSystem();
