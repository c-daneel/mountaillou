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
    this.story = story; this.dialogues = story.dialogues; this.bgDialogues.clear();
    for (const [rawKey, spec] of Object.entries(story.bgDialogues ?? {})) {
      const pretty = rawKey.replace(/\b\w/g, (c) => c.toUpperCase());
      this.getOrCreateBgDialogue('npc_villager_man', pretty, 'montaillou', spec);
    }
    eventBus.on('dialogue:open', ({ dialogueId, startNode }) => this.openDialogue(dialogueId, startNode));
    eventBus.on('dialogue:close', () => this.closeDialogue());
  }
  public getAllDialogues(): DialogueTree[] { return this.dialogues; }
  public byId(id: string): DialogueTree | null { return this.dialogues.find((d) => d.id === id) ?? this.bgDialogues.get(id) ?? null; }
  public getShopForDialogue(dialogueId: string): ShopId | null { return SHOP_BY_DIALOGUE[dialogueId] ?? null; }
  public queueBossCombatAfterDialogue(enemyIndices: number[], regionId: string): void { this.pendingCombatAfterClose = { enemyIndices, regionId }; }
  private getOrCreateBgDialogue(asset: string, label: string, regionId: string, spec: BgNpcLine): DialogueTree {
    const id = `dlg_bg_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    const existing = this.bgDialogues.get(id);
    if (existing) {
      existing.npcId = asset; existing.npcName = label;
      if (REGION_LABEL[regionId]) existing.location = REGION_LABEL[regionId];
      for (const n of Object.values(existing.nodes)) n.speaker = label;
      return existing;
    }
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
    const bgSpec = lbl ? this.story?.bgDialogues?.[lbl] : undefined;
    if (bgSpec) return this.getOrCreateBgDialogue(asset, label!.trim(), regionId, bgSpec);
    const rule = NPC_MATCH_RULES.find((r) => r.test(asset, lbl, regionId));
    return rule ? this.byId(rule.id) : (this.dialogues.find((d) => d.npcId === asset) ?? this.byId('dlg_pierre_shepherd'));
  }
  public openDialogue(dialogueId: string, startNode?: string): void {
    const tree = this.byId(dialogueId); if (!tree) return;
    const nodeId = startNode || tree.startNode;
    gameStore.state.activeDialogueId = tree.id; gameStore.state.activeDialogueNodeId = nodeId;
    gameStore.recordDialogueNode(tree.id, nodeId);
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
    const curNodeId = gameStore.state.activeDialogueNodeId || cur.tree.startNode;
    gameStore.recordDialogueChoice(cur.tree.id, curNodeId, choiceIndex);
    if (choice.clue) gameStore.addClue(choice.clue);
    if (choice.reward) { gameStore.notifyToast(choice.reward, 'quest'); this.grantDialogueRewardText(choice.reward); }
    this.evaluateMoralChoiceConsequence(cur.tree.id, choice.label, choice.tag);
    eventBus.emit('dialogue:choice', { dialogueId: cur.tree.id, nodeId: curNodeId, choiceLabel: choice.label, tag: choice.tag });
    if (!choice.next || !cur.tree.nodes[choice.next]) { this.closeDialogue(); return; }
    gameStore.state.activeDialogueNodeId = choice.next; gameStore.recordDialogueNode(cur.tree.id, choice.next); this.processCurrentNodeRewards(); gameStore.emitChange();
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
