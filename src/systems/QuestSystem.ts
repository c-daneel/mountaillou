import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { QuestDef, StoryData } from '../core/types';
import { audioSystem } from './AudioSystem';

/**
 * 100% aligned with exact quest IDs in public/data/story_data.json:
 *  mq_01_mountain_road    — Down the Mountain Road
 *  mq_02_shepherd_stone   — Wolves of the High Pass
 *  mq_03_blighted_mill    — Bitter Flour & Black Stalks
 *  mq_04_weeping_ford     — Waters That Remember
 *  mq_05_silver_mines     — The Roman Vein
 *  mq_06_sunken_abbey     — Chronicle of Sainte-Croix
 *  mq_07_beacon_ridge     — The Seventh Beacon
 *  mq_08_hollow_shepherd  — The Hearth Beneath Home
 *  sq_01_herbs_for_winter — Frost-Lavender & Ironroot
 *  sq_02_gastons_cask     — The Missing Mulled-Wine Wagon
 */
export class QuestSystem {
  private quests: QuestDef[] = [];

  public init(story: StoryData): void {
    this.quests = story.quests;

    if (!gameStore.state.questProgress.mq_01_mountain_road) {
      gameStore.state.questProgress.mq_01_mountain_road = {
        status: 'active',
        completedObjectives: [],
      };
    }

    eventBus.on('region:changed', ({ regionId }) => {
      if (regionId === 'valfoix') {
        this.completeObjective('mq_01_mountain_road', 2);
      } else if (regionId === 'shepherd_passes') {
        this.activateQuest('mq_02_shepherd_stone');
      } else if (regionId === 'wheat_farms') {
        this.activateQuest('mq_03_blighted_mill');
      } else if (regionId === 'river_shrine') {
        this.activateQuest('mq_04_weeping_ford');
      } else if (regionId === 'silver_mines' || regionId === 'dungeon_mines') {
        this.activateQuest('mq_05_silver_mines');
      } else if (regionId === 'sunken_abbey') {
        this.activateQuest('mq_06_sunken_abbey');
      } else if (regionId === 'watchtower_ridge') {
        this.activateQuest('mq_07_beacon_ridge');
      } else if (regionId === 'dungeon_crypt') {
        this.activateQuest('mq_08_hollow_shepherd');
      }
    });

    eventBus.on('dialogue:open', ({ dialogueId }) => {
      if (dialogueId === 'dlg_bernard_act1' || dialogueId === 'dlg_pierre_shepherd') {
        this.completeObjective('mq_01_mountain_road', 0);
      } else if (dialogueId === 'dlg_beatrice_herbalist') {
        this.activateQuest('sq_01_herbs_for_winter');
        if (gameStore.getItemQty('mat_frost_lavender') >= 1 && gameStore.getItemQty('mat_ironroot') >= 1) {
          this.completeObjective('sq_01_herbs_for_winter', 0);
          this.completeObjective('sq_01_herbs_for_winter', 1);
          this.completeObjective('sq_01_herbs_for_winter', 2);
        }
      } else if (dialogueId === 'dlg_gaston_tavern') {
        this.activateQuest('sq_02_gastons_cask');
        if (gameStore.getItemQty('qst_gaston_cask') >= 1) {
          gameStore.consumeItem('qst_gaston_cask', 1);
          this.completeObjective('sq_02_gastons_cask', 0);
          this.completeObjective('sq_02_gastons_cask', 1);
          this.completeObjective('sq_02_gastons_cask', 2);
          gameStore.addItem('con_spiced_wine', 2);
        }
      } else if (dialogueId === 'dlg_guard_arnaud' || dialogueId === 'dlg_inquisitor_matthieu') {
        this.completeObjective('mq_01_mountain_road', 2);
        this.activateQuest('mq_02_shepherd_stone');
      } else if (dialogueId === 'dlg_alpine_shepherd') {
        this.activateQuest('mq_02_shepherd_stone');
        this.completeObjective('mq_02_shepherd_stone', 0);
      } else if (dialogueId === 'dlg_millers_wife') {
        this.activateQuest('mq_03_blighted_mill');
        this.completeObjective('mq_03_blighted_mill', 0);
      } else if (dialogueId === 'dlg_river_ferryman') {
        this.activateQuest('mq_04_weeping_ford');
        this.completeObjective('mq_04_weeping_ford', 0);
      } else if (dialogueId === 'dlg_corvin_watchtower') {
        this.activateQuest('mq_07_beacon_ridge');
        this.completeObjective('mq_07_beacon_ridge', 0);
      } else if (dialogueId === 'dlg_bernard_climax' || dialogueId === 'dlg_hollow_shepherd') {
        this.activateQuest('mq_08_hollow_shepherd');
        this.completeObjective('mq_08_hollow_shepherd', 0);
      }
    });

    eventBus.on('pickup:collected', ({ kind }) => {
      if (kind === 'herb') {
        this.activateQuest('sq_01_herbs_for_winter');
        if (gameStore.getItemQty('mat_frost_lavender') >= 1) {
          this.completeObjective('sq_01_herbs_for_winter', 0);
        }
        if (gameStore.getItemQty('mat_ironroot') >= 1) {
          this.completeObjective('sq_01_herbs_for_winter', 1);
        }
      } else if (kind === 'cask') {
        this.activateQuest('sq_02_gastons_cask');
        this.completeObjective('sq_02_gastons_cask', 0);
        this.completeObjective('sq_02_gastons_cask', 1);
      } else if (kind === 'ore') {
        this.activateQuest('mq_05_silver_mines');
        this.completeObjective('mq_05_silver_mines', 0);
      } else if (kind === 'bounty') {
        this.activateQuest('sq_01_herbs_for_winter');
        this.activateQuest('sq_02_gastons_cask');
      }
    });

    eventBus.on('combat:end', ({ victory, defeatedAssets, regionId }) => {
      if (!victory) return;
      if (regionId === 'pine_crossroads' || defeatedAssets.includes('enemy_brigand')) {
        this.completeObjective('mq_01_mountain_road', 1);
        this.completeObjective('sq_02_gastons_cask', 0);
      }
      if (defeatedAssets.includes('enemy_mountain_bear') || (regionId === 'shepherd_passes' && defeatedAssets.includes('enemy_dire_wolf'))) {
        this.activateQuest('mq_02_shepherd_stone');
        this.completeObjective('mq_02_shepherd_stone', 1);
      }
      if (regionId === 'wheat_farms' && (defeatedAssets.includes('enemy_coven_witch') || defeatedAssets.includes('enemy_coven_acolyte'))) {
        this.activateQuest('mq_03_blighted_mill');
        this.completeObjective('mq_03_blighted_mill', 1);
      }
      if (regionId === 'river_shrine' && defeatedAssets.includes('enemy_river_wraith')) {
        this.activateQuest('mq_04_weeping_ford');
        this.completeObjective('mq_04_weeping_ford', 1);
      }
      if ((regionId === 'silver_mines' || regionId === 'dungeon_mines') && defeatedAssets.includes('enemy_skeletal_miner')) {
        this.activateQuest('mq_05_silver_mines');
        this.completeObjective('mq_05_silver_mines', 1);
      }
      if (regionId === 'sunken_abbey' && (defeatedAssets.includes('enemy_stone_gargoyle') || defeatedAssets.includes('enemy_abbey_penitent'))) {
        this.activateQuest('mq_06_sunken_abbey');
        this.completeObjective('mq_06_sunken_abbey', 0);
        this.completeObjective('mq_06_sunken_abbey', 1);
      }
      if (regionId === 'watchtower_ridge' && defeatedAssets.includes('enemy_coven_warlock')) {
        this.activateQuest('mq_07_beacon_ridge');
        this.completeObjective('mq_07_beacon_ridge', 1);
        this.activateQuest('mq_08_hollow_shepherd');
      }
      if (defeatedAssets.includes('enemy_wicker_fiend')) {
        this.activateQuest('mq_08_hollow_shepherd');
        this.completeObjective('mq_08_hollow_shepherd', 1);
        this.completeObjective('mq_08_hollow_shepherd', 2);
      }
    });

    eventBus.on('hearth:cleansed', ({ hearthNumber }) => {
      if (hearthNumber === 1) this.completeObjective('mq_02_shepherd_stone', 2);
      if (hearthNumber === 2) this.completeObjective('mq_01_mountain_road', 1);
      if (hearthNumber === 3) this.completeObjective('mq_03_blighted_mill', 2);
      if (hearthNumber === 4) this.completeObjective('mq_04_weeping_ford', 2);
      if (hearthNumber === 5) this.completeObjective('mq_05_silver_mines', 2);
      if (hearthNumber === 6) this.completeObjective('mq_06_sunken_abbey', 2);
      if (hearthNumber === 7) {
        this.completeObjective('mq_07_beacon_ridge', 2);
        this.activateQuest('mq_08_hollow_shepherd');
      }
    });
  }

  public getAllQuests(): QuestDef[] {
    return this.quests;
  }

  public activateQuest(questId: string): void {
    if (gameStore.state.questProgress[questId]) return;
    const def = this.quests.find((q) => q.id === questId);
    if (!def) return;
    gameStore.state.questProgress[questId] = { status: 'active', completedObjectives: [] };
    gameStore.notifyToast(`📜 Quest Started: ${def.title}`, 'quest');
    gameStore.emitChange();
  }

  public completeObjective(questId: string, objIndex: number): void {
    const def = this.quests.find((q) => q.id === questId);
    if (!def) return;
    if (!gameStore.state.questProgress[questId]) {
      gameStore.state.questProgress[questId] = { status: 'active', completedObjectives: [] };
    }
    const prog = gameStore.state.questProgress[questId];
    if (!prog.completedObjectives.includes(objIndex)) {
      prog.completedObjectives.push(objIndex);
      if (prog.completedObjectives.length >= def.objectives.length && prog.status !== 'completed') {
        prog.status = 'completed';
        gameStore.grantXpAndGold(120, 65);
        audioSystem.playSfx('victory');
        gameStore.notifyToast(`✅ Quest Completed: ${def.title} (+120 XP, +65g)`, 'quest');
        gameStore.autoSave();
      }
      gameStore.emitChange();
    }
  }
}

export const questSystem = new QuestSystem();
