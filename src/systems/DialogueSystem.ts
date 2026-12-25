import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { DialogueChoice, DialogueNode, DialogueTree, ShopId, StoryData } from '../core/types';
import { audioSystem } from './AudioSystem';

export class DialogueSystem {
  private dialogues: DialogueTree[] = [];
  private story: StoryData | null = null;
  private pendingCombatAfterClose: { enemyIndices: number[]; regionId: string } | null = null;

  public init(story: StoryData): void {
    this.story = story;
    this.dialogues = story.dialogues;

    eventBus.on('dialogue:open', ({ dialogueId, startNode }) => {
      this.openDialogue(dialogueId, startNode);
    });
    eventBus.on('dialogue:close', () => {
      this.closeDialogue();
    });
  }

  public getAllDialogues(): DialogueTree[] {
    return this.dialogues;
  }

  public queueBossCombatAfterDialogue(enemyIndices: number[], regionId: string): void {
    this.pendingCombatAfterClose = { enemyIndices, regionId };
  }

  /**
   * Matches any clicked 3D NPC instance (by label, asset, and region) to all 16 written dialogues.
   */
  public findDialogueForNpc(asset: string, label: string | undefined, regionId: string): DialogueTree | null {
    const lbl = (label || '').toLowerCase();

    if (lbl.includes('bernard')) {
      return (
        this.dialogues.find((d) =>
          gameStore.state.cleansedHearths.length >= 4 || regionId === 'dungeon_crypt'
            ? d.id === 'dlg_bernard_climax'
            : d.id === 'dlg_bernard_act1'
        ) ?? this.dialogues[0] ?? null
      );
    }
    if (lbl.includes('pierre')) return this.byId('dlg_pierre_shepherd');
    if (lbl.includes('beatrice')) return this.byId('dlg_beatrice_herbalist');
    if (lbl.includes('arnaud') || asset === 'npc_city_guard') return this.byId('dlg_guard_arnaud');
    if (lbl.includes('gaston') || asset === 'npc_tavern_keeper') return this.byId('dlg_gaston_tavern');
    if (lbl.includes('guilhem') || asset === 'npc_blacksmith') return this.byId('dlg_blacksmith_guilhem');
    if (lbl.includes('matthieu') || asset === 'npc_inquisitor') return this.byId('dlg_inquisitor_matthieu');
    if (lbl.includes('anselme') || asset === 'npc_apothecary') return this.byId('dlg_apothecary');
    if (lbl.includes('jaufre') || asset === 'npc_bard_troubadour') return this.byId('dlg_bard_troubadour');
    if (lbl.includes('peddler') || lbl.includes('bertran') || asset === 'npc_merchant_peddler')
      return this.byId('dlg_caravan_peddler');
    if (lbl.includes('mill') || regionId === 'wheat_farms') return this.byId('dlg_millers_wife');
    if (lbl.includes('ferry') || regionId === 'river_shrine') return this.byId('dlg_river_ferryman');
    if (lbl.includes('raimond') || regionId === 'shepherd_passes' || regionId === 'hamlet_switchback')
      return this.byId('dlg_alpine_shepherd');
    if (asset === 'enemy_coven_warlock') return this.byId('dlg_corvin_watchtower');
    if (asset === 'enemy_wicker_fiend') return this.byId('dlg_hollow_shepherd');

    return this.dialogues.find((d) => d.npcId === asset) ?? this.byId('dlg_pierre_shepherd');
  }

  public byId(id: string): DialogueTree | null {
    return this.dialogues.find((d) => d.id === id) ?? null;
  }

  public getShopForDialogue(dialogueId: string): ShopId | null {
    if (dialogueId === 'dlg_blacksmith_guilhem') return 'blacksmith';
    if (dialogueId === 'dlg_apothecary') return 'apothecary';
    if (dialogueId === 'dlg_beatrice_herbalist') return 'herbalist';
    if (dialogueId === 'dlg_gaston_tavern') return 'tavern';
    if (dialogueId === 'dlg_caravan_peddler') return 'peddler';
    return null;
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
    if (!activeDialogueId || !activeDialogueNodeId) return null;
    const tree = this.byId(activeDialogueId);
    if (!tree) return null;
    const node = tree.nodes[activeDialogueNodeId];
    if (!node) return null;
    return { tree, node };
  }

  public isChoiceTagMatched(choice: DialogueChoice): boolean {
    if (!choice.tag) return false;
    const lower = choice.tag.toLowerCase();
    return gameStore.state.party.some(
      (h) => h.classTag.toLowerCase() === lower || h.classId.toLowerCase() === lower
    );
  }

  public selectChoice(choiceIndex: number): void {
    const cur = this.getCurrent();
    if (!cur) return;
    const choice = cur.node.choices[choiceIndex];
    if (!choice) return;

    if (choice.clue) gameStore.addClue(choice.clue);
    if (choice.reward) {
      gameStore.notifyToast(choice.reward, 'quest');
      this.grantDialogueRewardText(choice.reward);
    }

    // Record Moral Choice Flags & Exclusive Rewards!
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
    const lower = rewardText.toLowerCase();
    if (lower.includes('tonic') || lower.includes('herb')) gameStore.addItem('con_rowan_tonic', 1);
    else if (lower.includes('wine') || lower.includes('claret')) gameStore.addItem('con_spiced_wine', 1);
    else if (lower.includes('oil')) gameStore.addItem('thr_pitch_oil', 1);
    else if (lower.includes('holy')) gameStore.addItem('thr_holy_water', 1);
    else if (lower.includes('silver') || lower.includes('gold') || lower.includes('denier')) {
      gameStore.grantXpAndGold(25, 30);
      audioSystem.playSfx('coin');
    }
  }

  private evaluateMoralChoiceConsequence(dialogueId: string, choiceLabel: string, choiceTag?: string): void {
    const lower = choiceLabel.toLowerCase();
    const tagLower = (choiceTag || '').toLowerCase();
    if (dialogueId === 'dlg_inquisitor_matthieu') {
      if (lower.includes('expose') || lower.includes('report') || lower.includes('hand over') || lower.includes('seal')) {
        gameStore.recordMoralChoice('bernard_tribunal', 'exposed_to_matthieu', 'ring_inquisitor_seal');
      } else if (lower.includes('shield') || lower.includes('withhold') || lower.includes('protect')) {
        gameStore.recordMoralChoice('bernard_tribunal', 'shielded_bernard', 'wpn_penitent_censer');
      }
    } else if (dialogueId === 'dlg_bernard_climax') {
      if (lower.includes('forgive') || lower.includes('mercy') || lower.includes('redeem') || lower.includes('help')) {
        gameStore.recordMoralChoice('bernard_fate', 'spared_penitent', 'wpn_penitent_censer');
      } else if (lower.includes('condemn') || lower.includes('justice') || lower.includes('tribunal')) {
        gameStore.recordMoralChoice('bernard_fate', 'condemned', 'ring_inquisitor_seal');
      }
    } else if (dialogueId === 'dlg_guard_arnaud' || dialogueId === 'dlg_caravan_peddler') {
      if (lower.includes('spare') || lower.includes('smuggle') || lower.includes('deal') || tagLower === 'rogue') {
        gameStore.recordMoralChoice('reynaud_choice', 'spared_reynaud', 'ring_smuggler_band');
        gameStore.addItem('qst_smuggler_key', 1);
      }
    }
  }

  private processCurrentNodeRewards(): void {
    const cur = this.getCurrent();
    if (!cur) return;
    if (cur.node.clue) gameStore.addClue(cur.node.clue);

    // Exact mapping of dialogue trees to thematic codex books in story_data.json!
    const dlgBookMap: Record<string, string> = {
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
    const bookId = dlgBookMap[cur.tree.id];
    if (bookId && this.story) {
      const book = this.story.books.find((b) => b.id === bookId);
      if (book && !gameStore.state.unlockedBooks.includes(book.id)) {
        audioSystem.playSfx('page');
        gameStore.unlockBook(book.id, book.title);
      }
    }
  }

  public closeDialogue(): void {
    gameStore.state.activeDialogueId = null;
    gameStore.state.activeDialogueNodeId = null;
    if (gameStore.state.mode === 'dialogue') {
      gameStore.setMode('exploration');
    }
    gameStore.emitChange();

    // Launch queued Boss Combat cleanly right after pre-boss showdown dialogue finishes!
    if (this.pendingCombatAfterClose) {
      const { enemyIndices, regionId } = this.pendingCombatAfterClose;
      this.pendingCombatAfterClose = null;
      audioSystem.playSfx('sword');
      eventBus.emit('combat:start', { enemyInstanceIndices: enemyIndices, regionId });
    }
  }
}

export const dialogueSystem = new DialogueSystem();
