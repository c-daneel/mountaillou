import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import { trDialogueView } from '../core/i18n';
import type { DialogueLogTurn, DialogueTree, QuestDef, StoryData } from '../core/types';
import { audioSystem } from './AudioSystem';
import { dialogueSystem } from './DialogueSystem';
export const BOUNTY_BOARD_QUEST_IDS = ['mq_04_weeping_ford', 'sq_01_herbs_for_winter', 'sq_02_gastons_cask'] as const;
export interface QuestDialogueTurnView { nodeId: string; speaker: string; text: string; reply?: string; clue?: string; }
export interface QuestRecallEntry { dlgId: string; speaker: string; title: string; location: string; lines: string[]; turns: QuestDialogueTurnView[]; }
const QUEST_DIALOGUE_LINKS: Record<string, Array<{ dlgId: string; nodes?: string[] }>> = {
  mq_01_mountain_road: [{ dlgId: 'dlg_bernard_act1' }, { dlgId: 'dlg_pierre_shepherd' }, { dlgId: 'dlg_beatrice_herbalist', nodes: ['n1', 'n_thief', 'n_ledger'] }, { dlgId: 'dlg_caravan_peddler', nodes: ['n1', 'n_ambush', 'n_rogue', 'end_trade'] }, { dlgId: 'dlg_guard_arnaud', nodes: ['n1', 'n_pass', 'end_enter'] }, { dlgId: 'dlg_bg_toll_keeper_raimon' }, { dlgId: 'dlg_poi_05_cordon' }, { dlgId: 'dlg_poi_15_cellar' }],
  mq_02_shepherd_stone: [{ dlgId: 'dlg_pierre_shepherd' }, { dlgId: 'dlg_alpine_shepherd' }, { dlgId: 'dlg_bg_guillemette_maury' }, { dlgId: 'dlg_bg_guillaume_baille_shepherd_' }, { dlgId: 'dlg_poi_04_deadfall' }, { dlgId: 'dlg_poi_07_cart' }],
  mq_03_blighted_mill: [{ dlgId: 'dlg_gaston_tavern', nodes: ['n_bounties'] }, { dlgId: 'dlg_millers_wife' }, { dlgId: 'dlg_apothecary', nodes: ['n_science'] }, { dlgId: 'dlg_bg_wheat_harvester' }],
  mq_04_weeping_ford: [{ dlgId: 'dlg_guard_arnaud', nodes: ['n_watch'] }, { dlgId: 'dlg_gaston_tavern', nodes: ['n_bounties'] }, { dlgId: 'dlg_river_ferryman' }, { dlgId: 'dlg_bg_pilgrim_ermengarde' }],
  mq_05_silver_mines: [{ dlgId: 'dlg_blacksmith_guilhem' }, { dlgId: 'dlg_bg_apprentice_hugo' }],
  mq_06_sunken_abbey: [{ dlgId: 'dlg_inquisitor_matthieu', nodes: ['n1', 'n_why', 'n_tomas', 'n_oath', 'end_neutral'] }, { dlgId: 'dlg_gaston_tavern', nodes: ['n_inquisitor'] }],
  mq_07_beacon_ridge: [{ dlgId: 'dlg_pierre_shepherd', nodes: ['n_dogs'] }, { dlgId: 'dlg_bard_troubadour' }, { dlgId: 'dlg_arnaud_sicre_spy', nodes: ['n2'] }, { dlgId: 'dlg_corvin_watchtower' }],
  mq_08_hollow_shepherd: [{ dlgId: 'dlg_corvin_watchtower' }, { dlgId: 'dlg_beatrice_herbalist', nodes: ['n_ledger', 'end_proof'] }, { dlgId: 'dlg_inquisitor_matthieu', nodes: ['n_alliance'] }, { dlgId: 'dlg_bernard_climax' }, { dlgId: 'dlg_hollow_shepherd' }],
  sq_01_herbs_for_winter: [{ dlgId: 'dlg_beatrice_herbalist', nodes: ['n1', 'n_thief', 'end_side'] }, { dlgId: 'dlg_apothecary', nodes: ['n_herbs'] }],
  sq_02_gastons_cask: [{ dlgId: 'dlg_gaston_tavern', nodes: ['n_wagon'] }, { dlgId: 'dlg_caravan_peddler', nodes: ['n_ambush', 'n_rogue'] }, { dlgId: 'dlg_bg_ma_tre_est_ve_guild_carter_' }],
  sq_03_carnesses_vigil: [{ dlgId: 'dlg_carnesses_vigil' }, { dlgId: 'dlg_grazide_lizier', nodes: ['n0', 'n1'] }, { dlgId: 'dlg_beatrice_herbalist', nodes: ['n_ledger', 'end_proof'] }, { dlgId: 'dlg_bg_sybille_peyre_vigil_pilgrim_' }, { dlgId: 'dlg_poi_16_sacristy' }],
  sq_04_consolamentum_dawn: [{ dlgId: 'dlg_bg_guillaume_fort' }, { dlgId: 'dlg_grazide_lizier', nodes: ['n2'] }, { dlgId: 'dlg_prades_tavernier' }, { dlgId: 'dlg_bg_philippe_d_alayrac_guide_' }, { dlgId: 'dlg_belibaste_parfait' }, { dlgId: 'dlg_poi_02_beech' }, { dlgId: 'dlg_poi_14_solier' }],
  sq_05_sicre_cipher: [{ dlgId: 'dlg_bernard_bailiff' }, { dlgId: 'dlg_arnaud_sicre_spy' }, { dlgId: 'dlg_bg_sibille_d_ax_bath_attendant_' }, { dlgId: 'dlg_poi_05_cordon' }, { dlgId: 'dlg_poi_11_confiscated' }],
  sq_06_montsegur_flame: [{ dlgId: 'dlg_bg_hermit_of_the_pog' }, { dlgId: 'dlg_prades_tavernier', nodes: ['n0'] }, { dlgId: 'dlg_belibaste_parfait' }],
};
const REGION_QUEST_MAP: Record<string, string> = {
  shepherd_passes: 'mq_02_shepherd_stone', dungeon_pass_cavern: 'mq_02_shepherd_stone',
  dungeon_crossroads_hideout: 'mq_01_mountain_road', wheat_farms: 'mq_03_blighted_mill', dungeon_mill_cellars: 'mq_03_blighted_mill',
  river_shrine: 'mq_04_weeping_ford', dungeon_river_grotto: 'mq_04_weeping_ford',
  silver_mines: 'mq_05_silver_mines', dungeon_mines: 'mq_05_silver_mines',
  sunken_abbey: 'mq_06_sunken_abbey', dungeon_abbey_crypt: 'mq_06_sunken_abbey',
  watchtower_ridge: 'mq_07_beacon_ridge', dungeon_watchtower_vault: 'mq_07_beacon_ridge', dungeon_crypt: 'mq_08_hollow_shepherd',
  comus_pastures: 'sq_04_consolamentum_dawn', gorges_de_la_frau: 'sq_04_consolamentum_dawn',
  ax_les_thermes: 'sq_05_sicre_cipher', montsegur_crag: 'sq_06_montsegur_flame',
};
const HEARTH_QUEST_OBJ: Record<number, [string, number]> = {
  1: ['mq_02_shepherd_stone', 2], 2: ['mq_01_mountain_road', 1], 3: ['mq_03_blighted_mill', 2],
  4: ['mq_04_weeping_ford', 2], 5: ['mq_05_silver_mines', 2], 6: ['mq_06_sunken_abbey', 2],
  7: ['mq_07_beacon_ridge', 2],
};
const DLG_SIMPLE_TRIGGERS: Record<string, [string, number]> = {
  dlg_bernard_act1: ['mq_01_mountain_road', 0], dlg_pierre_shepherd: ['mq_01_mountain_road', 0],
  dlg_alpine_shepherd: ['mq_02_shepherd_stone', 0], dlg_millers_wife: ['mq_03_blighted_mill', 0],
  dlg_river_ferryman: ['mq_04_weeping_ford', 0], dlg_corvin_watchtower: ['mq_07_beacon_ridge', 0],
  dlg_bernard_climax: ['mq_08_hollow_shepherd', 0], dlg_hollow_shepherd: ['mq_08_hollow_shepherd', 0],
  dlg_carnesses_vigil: ['sq_03_carnesses_vigil', 0], dlg_prades_tavernier: ['sq_04_consolamentum_dawn', 0],
  dlg_bg_guillaume_fort: ['sq_04_consolamentum_dawn', 0], dlg_bg_hermit_of_the_pog: ['sq_06_montsegur_flame', 0],
  dlg_belibaste_parfait: ['sq_04_consolamentum_dawn', 2], dlg_arnaud_sicre_spy: ['sq_05_sicre_cipher', 2],
};
export class QuestSystem {
  private quests: QuestDef[] = [];
  private dialogueMap = new Map<string, DialogueTree>();
  public init(story: StoryData): void {
    this.quests = story.quests;
    this.dialogueMap = new Map(story.dialogues.map((d) => [d.id, d]));
    if (!gameStore.state.questProgress.mq_01_mountain_road) {
      gameStore.state.questProgress.mq_01_mountain_road = { status: 'active', completedObjectives: [] };
    }
    eventBus.on('region:changed', ({ regionId }) => {
      if (regionId === 'valfoix') this.completeObjective('mq_01_mountain_road', 2);
      else if (regionId === 'gorges_de_la_frau') { this.activateQuest('sq_04_consolamentum_dawn'); this.completeObjective('sq_04_consolamentum_dawn', 1); }
      else if (regionId === 'montsegur_crag') { this.activateQuest('sq_06_montsegur_flame'); this.completeObjective('sq_06_montsegur_flame', 0); }
      else if (regionId === 'ax_les_thermes') { this.activateQuest('sq_05_sicre_cipher'); this.completeObjective('sq_05_sicre_cipher', 0); }
      else if (REGION_QUEST_MAP[regionId]) this.activateQuest(REGION_QUEST_MAP[regionId]);
    });
    eventBus.on('dialogue:open', ({ dialogueId }) => {
      const simple = DLG_SIMPLE_TRIGGERS[dialogueId];
      if (simple) { this.activateQuest(simple[0]); this.completeObjective(simple[0], simple[1]); return; }
      if (dialogueId === 'dlg_guard_arnaud' || dialogueId === 'dlg_inquisitor_matthieu') {
        this.completeObjective('mq_01_mountain_road', 2);
        this.activateQuest('mq_02_shepherd_stone');
      } else if (dialogueId === 'dlg_grazide_lizier') {
        if (gameStore.state.unlockedBooks.includes('book_23_carnesses_altar_epitaph')) this.completeObjective('sq_03_carnesses_vigil', 2);
      } else if (dialogueId === 'dlg_beatrice_herbalist') {
        this.activateQuest('sq_01_herbs_for_winter');
        if (gameStore.state.unlockedBooks.includes('book_23_carnesses_altar_epitaph')) this.completeObjective('sq_03_carnesses_vigil', 2);
        if (gameStore.getItemQty('mat_frost_lavender') >= 1 && gameStore.getItemQty('mat_ironroot') >= 1) {
          [0, 1, 2].forEach((i) => this.completeObjective('sq_01_herbs_for_winter', i));
        }
      } else if (dialogueId === 'dlg_gaston_tavern') {
        this.activateQuest('sq_02_gastons_cask');
        if (gameStore.getItemQty('qst_gaston_cask') >= 1) {
          gameStore.consumeItem('qst_gaston_cask', 1);
          [0, 1, 2].forEach((i) => this.completeObjective('sq_02_gastons_cask', i));
          gameStore.addItem('con_spiced_wine', 2);
        }
      }
    });
    eventBus.on('pickup:collected', ({ kind }) => {
      if (kind === 'herb') {
        this.activateQuest('sq_01_herbs_for_winter');
        if (gameStore.getItemQty('mat_frost_lavender') >= 1) this.completeObjective('sq_01_herbs_for_winter', 0);
        if (gameStore.getItemQty('mat_ironroot') >= 1) this.completeObjective('sq_01_herbs_for_winter', 1);
      } else if (kind === 'cask') {
        this.activateQuest('sq_02_gastons_cask');
        this.completeObjective('sq_02_gastons_cask', 0);
        this.completeObjective('sq_02_gastons_cask', 1);
      } else if (kind === 'ore') {
        this.activateQuest('mq_05_silver_mines');
        this.completeObjective('mq_05_silver_mines', 0);
      } else if (kind === 'bounty') { this.collectBountyBoard(); }
    });
    eventBus.on('combat:end', ({ victory, defeatedAssets, regionId }) => {
      if (!victory) return;
      const has = (...ids: string[]) => ids.some((id) => defeatedAssets.includes(id));
      if (regionId === 'pine_crossroads' || regionId === 'dungeon_crossroads_hideout' || has('enemy_brigand')) {
        this.completeObjective('mq_01_mountain_road', 1);
        this.completeObjective('sq_02_gastons_cask', 0);
      }
      if (has('enemy_mountain_bear') || ((regionId === 'shepherd_passes' || regionId === 'dungeon_pass_cavern') && has('enemy_dire_wolf'))) {
        this.activateQuest('mq_02_shepherd_stone'); this.completeObjective('mq_02_shepherd_stone', 1);
      }
      if ((regionId === 'wheat_farms' || regionId === 'dungeon_mill_cellars') && has('enemy_coven_witch', 'enemy_coven_acolyte')) {
        this.activateQuest('mq_03_blighted_mill'); this.completeObjective('mq_03_blighted_mill', 1);
      }
      if ((regionId === 'river_shrine' || regionId === 'dungeon_river_grotto') && has('enemy_river_wraith')) {
        this.activateQuest('mq_04_weeping_ford'); this.completeObjective('mq_04_weeping_ford', 1);
      }
      if ((regionId === 'silver_mines' || regionId === 'dungeon_mines') && has('enemy_skeletal_miner')) {
        this.activateQuest('mq_05_silver_mines'); this.completeObjective('mq_05_silver_mines', 1);
      }
      if ((regionId === 'sunken_abbey' || regionId === 'dungeon_abbey_crypt') && has('enemy_stone_gargoyle', 'enemy_abbey_penitent')) {
        this.activateQuest('mq_06_sunken_abbey');
        this.completeObjective('mq_06_sunken_abbey', 0); this.completeObjective('mq_06_sunken_abbey', 1);
      }
      if ((regionId === 'watchtower_ridge' || regionId === 'dungeon_watchtower_vault') && has('enemy_coven_warlock')) {
        this.activateQuest('mq_07_beacon_ridge'); this.completeObjective('mq_07_beacon_ridge', 1);
        this.activateQuest('mq_08_hollow_shepherd');
      }
      if (has('enemy_wicker_fiend')) {
        this.activateQuest('mq_08_hollow_shepherd');
        this.completeObjective('mq_08_hollow_shepherd', 1); this.completeObjective('mq_08_hollow_shepherd', 2);
      }
      if (regionId === 'montsegur_crag') { this.activateQuest('sq_06_montsegur_flame'); this.completeObjective('sq_06_montsegur_flame', 2); }
    });
    eventBus.on('book:unlocked', ({ bookId }) => {
      if (bookId === 'book_23_carnesses_altar_epitaph') { this.activateQuest('sq_03_carnesses_vigil'); this.completeObjective('sq_03_carnesses_vigil', 1); }
      else if (bookId === 'book_24_authie_gospel_john') { this.activateQuest('sq_06_montsegur_flame'); this.completeObjective('sq_06_montsegur_flame', 1); }
      else if (bookId === 'book_26_sicre_cobbler_cipher') { this.activateQuest('sq_05_sicre_cipher'); this.completeObjective('sq_05_sicre_cipher', 1); }
    });
    eventBus.on('hearth:cleansed', ({ hearthNumber }) => {
      const m = HEARTH_QUEST_OBJ[hearthNumber];
      if (m) this.completeObjective(m[0], m[1]);
      if (hearthNumber === 7) this.activateQuest('mq_08_hollow_shepherd');
    });
  }
  public getAllQuests(): QuestDef[] { return this.quests; }
  public getQuestRecalls(questId: string): QuestRecallEntry[] {
    const links = QUEST_DIALOGUE_LINKS[questId] ?? [], histMap = gameStore.state.dialogueHistory ?? {}, seen = gameStore.state.seenDialogueNodes ?? {}, out: QuestRecallEntry[] = [];
    for (const link of links) {
      const tree = dialogueSystem.byId(link.dlgId) ?? this.dialogueMap.get(link.dlgId);
      if (!tree) continue;
      const rawHist: DialogueLogTurn[] = histMap[link.dlgId]?.length ? histMap[link.dlgId] : (seen[link.dlgId] ?? []).map((nodeId) => ({ nodeId }));
      const valid = rawHist.filter((t) => Boolean(tree.nodes[t.nodeId]));
      if (!valid.length) continue;
      const allow = link.nodes ? new Set(link.nodes) : null;
      if (allow && !valid.some((t) => allow.has(t.nodeId))) continue;
      const resolved = valid.map((t, idx) => {
        const rawNode = tree.nodes[t.nodeId], nxt = valid[idx + 1]?.nodeId;
        const inf = t.choiceIndex !== undefined ? t.choiceIndex : (nxt ? rawNode.choices.findIndex((c) => c.next === nxt) : -1);
        return { nodeId: t.nodeId, choiceIndex: inf >= 0 ? inf : undefined };
      });
      const scoped = allow
        ? resolved.filter((t) => {
            if (allow.has(t.nodeId)) return true;
            const nxt = t.choiceIndex !== undefined ? tree.nodes[t.nodeId].choices[t.choiceIndex]?.next : null;
            return Boolean(nxt && allow.has(nxt));
          })
        : resolved;
      const deduped: Array<{ nodeId: string; choiceIndex?: number }> = [];
      for (const t of scoped) {
        const prevIdx = deduped.findIndex((d) => d.nodeId === t.nodeId && (d.choiceIndex === t.choiceIndex || d.choiceIndex === undefined));
        if (prevIdx >= 0) { if (deduped[prevIdx].choiceIndex === undefined && t.choiceIndex !== undefined) deduped[prevIdx].choiceIndex = t.choiceIndex; continue; }
        if (t.choiceIndex === undefined && deduped.some((d) => d.nodeId === t.nodeId)) continue;
        deduped.push({ ...t });
      }
      if (!deduped.length) continue;
      let speaker = tree.npcName, title = tree.title, location = tree.location;
      const lines: string[] = [], turns: QuestDialogueTurnView[] = [];
      for (const t of deduped) {
        const rawNode = tree.nodes[t.nodeId], view = trDialogueView(tree, t.nodeId, rawNode);
        speaker = view.npcName; title = view.treeTitle; location = view.treeLocation;
        const reply = t.choiceIndex !== undefined ? view.choices[t.choiceIndex]?.label : undefined;
        if (view.text) {
          if (!lines.includes(view.text)) lines.push(view.text);
          turns.push({ nodeId: t.nodeId, speaker: view.speaker || view.npcName, text: view.text, reply, clue: view.clue });
        }
      }
      if (turns.length) out.push({ dlgId: link.dlgId, speaker, title, location, lines, turns });
    }
    return out;
  }
  public collectBountyBoard(): { addedIds: string[]; allBoardIds: string[] } {
    const addedIds: string[] = [];
    for (const qid of BOUNTY_BOARD_QUEST_IDS) if (this.activateQuest(qid, true)) addedIds.push(qid);
    gameStore.recordDialogueNode('dlg_gaston_tavern', 'n_bounties');
    gameStore.recordDialogueNode('dlg_gaston_tavern', 'n_wagon');
    gameStore.recordDialogueNode('dlg_beatrice_herbalist', 'end_side');
    if (addedIds.length > 0) gameStore.emitChange();
    return { addedIds, allBoardIds: [...BOUNTY_BOARD_QUEST_IDS] };
  }
  public activateQuest(questId: string, silent = false): boolean {
    if (gameStore.state.questProgress[questId]) return false;
    const def = this.quests.find((q) => q.id === questId);
    if (!def) return false;
    gameStore.state.questProgress[questId] = { status: 'active', completedObjectives: [] };
    if (!silent) { gameStore.notifyToast(`📜 Quest Started: ${def.title}`, 'quest'); gameStore.emitChange(); }
    return true;
  }
  public completeObjective(questId: string, objIndex: number): void {
    const def = this.quests.find((q) => q.id === questId);
    if (!def) return;
    const prog = (gameStore.state.questProgress[questId] ??= { status: 'active', completedObjectives: [] });
    if (prog.completedObjectives.includes(objIndex)) return;
    prog.completedObjectives.push(objIndex);
    if (prog.completedObjectives.length >= def.objectives.length && prog.status !== 'completed') {
      const qXp = questId.startsWith('sq_') ? 30 : 45, qGold = questId.startsWith('sq_') ? 45 : 65;
      prog.status = 'completed'; gameStore.grantXpAndGold(qXp, qGold); audioSystem.playSfx('victory');
      gameStore.notifyToast(`✅ Quest Completed: ${def.title} (+${qXp} XP, +${qGold}g)`, 'quest'); gameStore.autoSave();
    }
    gameStore.emitChange();
  }
}
export const questSystem = new QuestSystem();