import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { DialogueChoice, DialogueNode, DialogueTree, ShopId, StoryData } from '../core/types';
import { audioSystem } from './AudioSystem';

const SHOP_BY_DIALOGUE: Record<string, ShopId> = {
  dlg_blacksmith_guilhem: 'blacksmith',
  dlg_apothecary: 'apothecary',
  dlg_beatrice_herbalist: 'herbalist',
  dlg_gaston_tavern: 'tavern',
  dlg_caravan_peddler: 'peddler',
};

const DLG_BOOK_MAP: Record<string, string> = {
  dlg_inquisitor_matthieu: 'book_10_tribunal_dossier',
  dlg_gaston_tavern: 'book_11_valfoix_charter',
  dlg_blacksmith_guilhem: 'book_12_smith_treatise',
  dlg_millers_wife: 'book_16_millers_harvest_log',
  dlg_river_ferryman: 'book_17_ferryman_tollbook',
  dlg_apothecary: 'book_18_apothecary_compendium',
  dlg_bard_troubadour: 'book_19_troubadour_songbook',
  dlg_guard_arnaud: 'book_20_arnaud_watch_log',
  dlg_alpine_shepherd: 'book_15_shepherd_rubbing',
  dlg_corvin_watchtower: 'book_09_watchtower_chart',
};

const NPC_MATCH_RULES: Array<{ test: (asset: string, lbl: string, reg: string) => boolean; id: string }> = [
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
  private dialogues: DialogueTree[] = [];
  private story: StoryData | null = null;
  private pendingCombatAfterClose: { enemyIndices: number[]; regionId: string } | null = null;

  public init(story: StoryData): void {
    this.story = story;
    this.dialogues = story.dialogues;
    eventBus.on('dialogue:open', ({ dialogueId, startNode }) => this.openDialogue(dialogueId, startNode));
    eventBus.on('dialogue:close', () => this.closeDialogue());
  }

  public getAllDialogues(): DialogueTree[] { return this.dialogues; }
  public byId(id: string): DialogueTree | null { return this.dialogues.find((d) => d.id === id) ?? null; }
  public getShopForDialogue(dialogueId: string): ShopId | null { return SHOP_BY_DIALOGUE[dialogueId] ?? null; }

  public queueBossCombatAfterDialogue(enemyIndices: number[], regionId: string): void {
    this.pendingCombatAfterClose = { enemyIndices, regionId };
  }

  public findDialogueForNpc(asset: string, label: string | undefined, regionId: string): DialogueTree | null {
    const lbl = (label || '').toLowerCase();
    if (lbl.includes('bernard')) {
      const id = gameStore.state.cleansedHearths.length >= 4 || regionId === 'dungeon_crypt' ? 'dlg_bernard_climax' : 'dlg_bernard_act1';
      return this.byId(id) ?? this.dialogues[0] ?? null;
    }
    const rule = NPC_MATCH_RULES.find((r) => r.test(asset, lbl, regionId));
    if (rule) return this.byId(rule.id);
    return this.dialogues.find((d) => d.npcId === asset) ?? this.byId('dlg_pierre_shepherd');
  }

  public openDialogue(dialogueId: string, startNode?: string): void {
    const tree = this.byId(dialogueId);
    if (!tree) return;
    gameStore.state.activeDialogueId = tree.id;
    gameStore.state.activeDialogueNodeId = startNode || tree.startNode;
    gameStore.setMode('dialogue');
    this.processCurrentNodeRewards();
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
    const cur = this.getCurrent();
    const choice = cur?.node.choices[choiceIndex];
    if (!cur || !choice) return;

    if (choice.clue) gameStore.addClue(choice.clue);
    if (choice.reward) {
      gameStore.notifyToast(choice.reward, 'quest');
      this.grantDialogueRewardText(choice.reward);
    }
    this.evaluateMoralChoiceConsequence(cur.tree.id, choice.label, choice.tag);

    eventBus.emit('dialogue:choice', {
      dialogueId: cur.tree.id,
      nodeId: gameStore.state.activeDialogueNodeId || cur.tree.startNode,
      choiceLabel: choice.label,
      tag: choice.tag,
    });

    if (!choice.next || !cur.tree.nodes[choice.next]) {
      this.closeDialogue();
      return;
    }
    gameStore.state.activeDialogueNodeId = choice.next;
    this.processCurrentNodeRewards();
    gameStore.emitChange();
  }

  private grantDialogueRewardText(rewardText: string): void {
    const l = rewardText.toLowerCase();
    if (l.includes('tonic') || l.includes('herb')) gameStore.addItem('con_rowan_tonic', 1);
    else if (l.includes('wine') || l.includes('claret')) gameStore.addItem('con_spiced_wine', 1);
    else if (l.includes('oil')) gameStore.addItem('thr_pitch_oil', 1);
    else if (l.includes('holy')) gameStore.addItem('thr_holy_water', 1);
    else if (l.includes('silver') || l.includes('gold') || l.includes('denier')) {
      gameStore.grantXpAndGold(25, 30);
      audioSystem.playSfx('coin');
    }
  }

  private evaluateMoralChoiceConsequence(dialogueId: string, choiceLabel: string, choiceTag?: string): void {
    const l = choiceLabel.toLowerCase(), tag = (choiceTag || '').toLowerCase();
    const has = (...words: string[]) => words.some((w) => l.includes(w));
    if (dialogueId === 'dlg_inquisitor_matthieu') {
      if (has('expose', 'report', 'hand over', 'seal')) gameStore.recordMoralChoice('bernard_tribunal', 'exposed_to_matthieu', 'ring_inquisitor_seal');
      else if (has('shield', 'withhold', 'protect')) gameStore.recordMoralChoice('bernard_tribunal', 'shielded_bernard', 'wpn_penitent_censer');
    } else if (dialogueId === 'dlg_bernard_climax') {
      if (has('forgive', 'mercy', 'redeem', 'help')) gameStore.recordMoralChoice('bernard_fate', 'spared_penitent', 'wpn_penitent_censer');
      else if (has('condemn', 'justice', 'tribunal')) gameStore.recordMoralChoice('bernard_fate', 'condemned', 'ring_inquisitor_seal');
    } else if ((dialogueId === 'dlg_guard_arnaud' || dialogueId === 'dlg_caravan_peddler') && (has('spare', 'smuggle', 'deal') || tag === 'rogue')) {
      gameStore.recordMoralChoice('reynaud_choice', 'spared_reynaud', 'ring_smuggler_band');
      gameStore.addItem('qst_smuggler_key', 1);
    }
  }

  private processCurrentNodeRewards(): void {
    const cur = this.getCurrent();
    if (!cur) return;
    if (cur.node.clue) gameStore.addClue(cur.node.clue);
    const bookId = DLG_BOOK_MAP[cur.tree.id];
    const book = bookId ? this.story?.books.find((b) => b.id === bookId) : undefined;
    if (book && !gameStore.state.unlockedBooks.includes(book.id)) {
      audioSystem.playSfx('page');
      gameStore.unlockBook(book.id, book.title);
    }
  }

  public closeDialogue(): void {
    gameStore.state.activeDialogueId = null;
    gameStore.state.activeDialogueNodeId = null;
    if (gameStore.state.mode === 'dialogue') gameStore.setMode('exploration');
    gameStore.emitChange();
    if (this.pendingCombatAfterClose) {
      const { enemyIndices, regionId } = this.pendingCombatAfterClose;
      this.pendingCombatAfterClose = null;
      audioSystem.playSfx('sword');
      eventBus.emit('combat:start', { enemyInstanceIndices: enemyIndices, regionId });
    }
  }
}

export const dialogueSystem = new DialogueSystem();
