import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { QuestDef, StoryData } from '../core/types';
import { audioSystem } from './AudioSystem';

export const BOUNTY_BOARD_QUEST_IDS = ['mq_04_weeping_ford', 'sq_01_herbs_for_winter', 'sq_02_gastons_cask'] as const;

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
  dlg_belibaste_parfait: ['sq_04_consolamentum_dawn', 2], dlg_arnaud_sicre_spy: ['sq_05_sicre_cipher', 2],
};

export class QuestSystem {
  private quests: QuestDef[] = [];

  public init(story: StoryData): void {
    this.quests = story.quests;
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
      } else if (kind === 'bounty') {
        this.collectBountyBoard();
      }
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
      if (regionId === 'montsegur_crag') {
        this.activateQuest('sq_06_montsegur_flame'); this.completeObjective('sq_06_montsegur_flame', 2);
      }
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

  public collectBountyBoard(): { addedIds: string[]; allBoardIds: string[] } {
    const addedIds: string[] = [];
    for (const qid of BOUNTY_BOARD_QUEST_IDS) if (this.activateQuest(qid, true)) addedIds.push(qid);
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
