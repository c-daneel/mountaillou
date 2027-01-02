import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal browser storage/window polyfill for running TS game modules in Node
const memStorage = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: (k, v) => { memStorage.set(k, String(v)); },
  removeItem: (k) => { memStorage.delete(k); },
  clear: () => { memStorage.clear(); },
};
globalThis.window = globalThis;
globalThis.document = {
  documentElement: { dataset: {} },
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
};

const tmpBundle = path.join(os.tmpdir(), `mont_systems_${process.pid}_${Date.now()}.mjs`);
const entryCode = `
  export { gameStore, WELL_ACTIONS, BASE_OOC_HP_REGEN, getXpForNextLevel } from './src/core/gameState.ts';
  export { eventBus } from './src/core/eventBus.ts';
  export { getCachedGameData, loadAllGameData } from './src/core/dataLoader.ts';
  export { LANGUAGE_DEFS, initLocales, trText, trQuest, trBook, trDialogueView, trTrack, trMapPin } from './src/core/i18n.ts';
  export { HERO_CLASSES, HERO_CLASS_LIST, getHeroBand, getActiveHeroAbilities, getHeroFreeAbility } from './src/data/classes.ts';
  export { BAG_GRID_SLOTS, ITEM_REGISTRY, SHOP_REGISTRY, MARKET_STALL_ASSETS, resolveStallShopId, BREW_RECIPES, HEARTH_BLESSING_CHOICES, computeHeroEquipLoad } from './src/data/items.ts';
  export { CRAFT_RECIPES, OSTAL_DEFS, PROFESSION_DEFS, getOstalTierLabel, getSuspicionTier, isNightCurfew } from './src/data/professions.ts';
  export { POI_META, getPoiCardActions, resolveSmugglerTunnelDestination } from './src/data/poiMechanics.ts';
  export { buildInteriorZoneData, isEnterableBuildingAsset, getInteriorIdForBuilding } from './src/engine/InteriorZones.ts';
  export { ENEMY_REGISTRY, getEnemyAbilities } from './src/data/enemies.ts';
  export { statusSystem, STATUS_META } from './src/systems/StatusSystem.ts';
  export { dialogueSystem } from './src/systems/DialogueSystem.ts';
  export { questSystem, BOUNTY_BOARD_QUEST_IDS } from './src/systems/QuestSystem.ts';
  export { getEffectiveItemStats, formatItemStatPills, getUpgradeState, formatComparisonDelta } from './src/ui/ModalsView.ts';
  export { WINDOW_SPECS, HUD_GROUP_META, HUD_DOCK_ZONES, computeWindowRect } from './src/ui/WorkspaceLayout.ts';
  export { buildProceduralAnimal, buildProceduralSpider } from './src/char/animalBuilder.ts';
  export { buildMorphedBody, femaleHeightMap, maleHeightMap, mapY } from './src/char/charAssets.ts';
  export { buildOutfitPieces } from './src/char/outfitBuilder.ts';
  export { BI } from './src/char/rigDefs.ts';
  export { resolveHeroPreset } from './src/char/characterPresets.ts';
  export { QuadrupedActor, QUADRUPED_WALK_CYCLES, QUADRUPED_WALK_CYCLE_ORDER, getActiveQuadrupedWalkCycle, setActiveQuadrupedWalkCycle } from './src/char/characterActor.ts';
  export { GROUND_PRESET_DEFS, GROUND_SURFACE_GROUPS, resolveEffectiveSlotVariants, resolveGroundAtlas } from './src/engine/GroundTextureStyles.ts';
  export {
    CLIFF_PRESET_DEFS, ROCK_STYLE_DEFS, MOUNTAIN_MODE_DEFS, cloneCliffPresetParams, selectCliffFaces, generateCliffGeometryFromSelection,
  } from './src/engine/ProceduralCliffBuilder.ts';
  export {
    WATER_PRESET_DEFS, sharedWaterUniforms, syncWaterStyle, syncWaterAtmosphere, buildCurvedWaterfallGeometry,
  } from './src/engine/WaterStyles.ts';
  export {
    TREE_PRESET_DEFS, getTreeStyleTextures, sharedTreeUniforms, syncTreeStyle, isTreeAssetName, getTreeSpeciesKind,
  } from './src/engine/TreeTextureStyles.ts';
  export {
    getBatchedWorldMaterials, classifyMaterialBucket, setBatchedWaterTime, getFlagWindDisplacementSample,
  } from './src/engine/MaterialEnhancer.ts';
  export * as THREE from 'three';
`;

await esbuild.build({
  stdin: { contents: entryCode, resolveDir: ROOT, loader: 'ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: tmpBundle,
  logLevel: 'silent',
});

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

try {
  // Stub fetch so dataLoader.loadAllGameData() reads local JSON directly (skipping DOM canvas textures)
  const worldJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'world/world_data.json'), 'utf8'));
  const storyJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'story/story_data.json'), 'utf8'));
  const soundJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/soundtrack_manifest.json'), 'utf8'));
  const localesJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'story/locales_data.json'), 'utf8'));
  globalThis.fetch = async (url) => {
    const u = String(url);
    const body = u.includes('world_data') ? worldJson : u.includes('story_data') ? storyJson : u.includes('locales_data') ? localesJson : soundJson;
    return { ok: true, status: 200, json: async () => body };
  };

  const mod = await import(pathToFileURL(tmpBundle).href);
  const {
    gameStore, WELL_ACTIONS, BASE_OOC_HP_REGEN, getXpForNextLevel, eventBus, loadAllGameData, getCachedGameData,
    LANGUAGE_DEFS, initLocales, trText, trQuest, trBook, trDialogueView, trTrack, trMapPin,
    HERO_CLASS_LIST, getHeroBand, getActiveHeroAbilities, getHeroFreeAbility,
    BAG_GRID_SLOTS, ITEM_REGISTRY, SHOP_REGISTRY, MARKET_STALL_ASSETS, resolveStallShopId, BREW_RECIPES, HEARTH_BLESSING_CHOICES, computeHeroEquipLoad, ENEMY_REGISTRY, getEnemyAbilities,
    CRAFT_RECIPES, OSTAL_DEFS, PROFESSION_DEFS, getOstalTierLabel, getSuspicionTier, isNightCurfew,
    POI_META, getPoiCardActions, resolveSmugglerTunnelDestination,
    buildInteriorZoneData, isEnterableBuildingAsset, getInteriorIdForBuilding,
    statusSystem, STATUS_META, dialogueSystem, questSystem, BOUNTY_BOARD_QUEST_IDS,
    getEffectiveItemStats, formatItemStatPills, getUpgradeState, formatComparisonDelta,
    WINDOW_SPECS, HUD_GROUP_META, HUD_DOCK_ZONES, computeWindowRect,
    buildProceduralAnimal, buildProceduralSpider, buildMorphedBody, femaleHeightMap, maleHeightMap, mapY, buildOutfitPieces, BI, resolveHeroPreset,
    QuadrupedActor, QUADRUPED_WALK_CYCLES, QUADRUPED_WALK_CYCLE_ORDER, getActiveQuadrupedWalkCycle, setActiveQuadrupedWalkCycle,
    GROUND_PRESET_DEFS, GROUND_SURFACE_GROUPS, resolveEffectiveSlotVariants, resolveGroundAtlas,
    CLIFF_PRESET_DEFS, ROCK_STYLE_DEFS, MOUNTAIN_MODE_DEFS, cloneCliffPresetParams, selectCliffFaces, generateCliffGeometryFromSelection,
    WATER_PRESET_DEFS, sharedWaterUniforms, syncWaterStyle, syncWaterAtmosphere, buildCurvedWaterfallGeometry,
    TREE_PRESET_DEFS, getTreeStyleTextures, sharedTreeUniforms, syncTreeStyle, isTreeAssetName, getTreeSpeciesKind,
    getBatchedWorldMaterials, classifyMaterialBucket, setBatchedWaterTime, getFlagWindDisplacementSample, THREE,
  } = mod;

  await loadAllGameData();
  dialogueSystem.init(storyJson);
  questSystem.init(storyJson);

  // 1. All 5 hero classes × 3 Vitality Bands + Free Powers
  check('All 5 hero classes have 3 Vitality Bands (4 skills each) and a signature FREE power', () => {
    assert.equal(HERO_CLASS_LIST.length, 5);
    for (const cls of HERO_CLASS_LIST) {
      assert.equal(cls.abilities.length, 4, `${cls.id} base abilities`);
      assert.equal(cls.bands.stalwart.abilities.length, 4);
      assert.equal(cls.bands.bloodied.abilities.length, 4);
      assert.equal(cls.bands.last_stand.abilities.length, 4);
      assert.ok(cls.freeAbility && cls.freeAbility.freeAction === true, `${cls.id} freeAbility`);
      assert.equal(getHeroBand(100, 100, cls.id).band, 'stalwart');
      assert.equal(getHeroBand(50, 100, cls.id).band, 'bloodied');
      assert.equal(getHeroBand(20, 100, cls.id).band, 'last_stand');
    }
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    const hero = gameStore.state.party[0];
    assert.equal(getActiveHeroAbilities(hero).length, 4);
    assert.ok(getHeroFreeAbility(hero)?.freeAction);
  });

  // 2. Equipment Load, Buy/Sell/Bulk-Sell, Herbal Brewing, Tavern Feast, Camp Rest
  check('Equipment load tiers, buy/sell/bulk-sell, 4 brew recipes, tavern feast & camp rest', () => {
    gameStore.resetNewGame(['knight', 'cleric', 'rogue']);
    const hero = gameStore.state.party[0];
    const load = computeHeroEquipLoad(hero);
    assert.ok(load.current > 0 && load.max === 45 && ['Light', 'Balanced', 'Heavy'].includes(load.tier));

    gameStore.state.gold = 500;
    const beforeGold = gameStore.state.gold;
    assert.equal(gameStore.buyItem('wpn_foix_broadsword'), true);
    assert.equal(gameStore.state.gold, beforeGold - ITEM_REGISTRY.wpn_foix_broadsword.value);
    assert.equal(gameStore.sellItem('wpn_foix_broadsword'), true);

    gameStore.addItem('wpn_foix_broadsword', 2);
    const earned = gameStore.sellAllSurplusCommonGear();
    assert.ok(earned > 0, 'Bulk sell should earn gold for common gear');

    // All 4 herbal brew recipes
    assert.equal(BREW_RECIPES.length, 4);
    gameStore.state.gold = 1000;
    for (const rec of BREW_RECIPES) {
      for (const m of rec.materials) gameStore.addItem(m.itemId, m.qty);
      const prevQty = gameStore.getItemQty(rec.resultItemId);
      assert.equal(gameStore.brewRecipe(rec.id), true, `Brew failed for ${rec.id}`);
      assert.equal(gameStore.getItemQty(rec.resultItemId), prevQty + rec.qty);
    }

    // Tavern feast -> wellFed (+6 Max HP, +1 ATK); Camp rest clears wellFed & restores HP
    const preMaxHp = hero.maxHp;
    const preAtk = hero.attackBonus;
    assert.equal(gameStore.buyTavernFeast(), true);
    assert.equal(hero.wellFed, true);
    assert.equal(hero.maxHp, preMaxHp + 6);
    assert.equal(hero.attackBonus, preAtk + 1);
    hero.hp = 5;
    gameStore.restAtCamp();
    assert.equal(hero.wellFed, false);
    assert.equal(hero.maxHp, preMaxHp);
    assert.equal(hero.hp, hero.maxHp);
  });

  // 3. Bug #3 Regression Lock: 3-Tier Smithy Tempering stats match ModalsView UI 100%
  check('Bug #3 lock: Smithy Tempering +0..+3 matches getEffectiveItemStats, formatItemStatPills & comparisons', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    const hero = gameStore.state.party[0];
    const wpn = ITEM_REGISTRY[hero.weaponId];
    const arm = ITEM_REGISTRY[hero.torsoId];
    const helm = ITEM_REGISTRY[hero.headId];
    gameStore.state.gold = 2000;
    gameStore.addItem('mat_roman_silver_ore', 10);
    gameStore.addItem('mat_black_hearth_ember', 10);

    for (let tier = 0; tier <= 3; tier++) {
      if (tier > 0) {
        assert.equal(gameStore.temperItem(wpn.id), true);
        assert.equal(gameStore.temperItem(arm.id), true);
        assert.equal(gameStore.temperItem(helm.id), true);
      }
      const wb = gameStore.getTemperBonus(wpn.id);
      const ab = gameStore.getTemperBonus(arm.id);
      const hb = gameStore.getTemperBonus(helm.id);
      assert.deepEqual(wb, { atk: tier * 2, def: 0, hp: 0, tier });
      assert.deepEqual(ab, { atk: 0, def: tier, hp: tier * 4, tier });
      assert.deepEqual(hb, { atk: 0, def: Math.ceil(tier * 0.5), hp: tier * 2, tier });

      const we = getEffectiveItemStats(wpn);
      const ae = getEffectiveItemStats(arm);
      assert.equal(we.atk, (wpn.atkBonus ?? 0) + tier * 2);
      assert.equal(ae.def, (arm.defBonus ?? 0) + tier);
      assert.equal(ae.hp, (arm.hpBonus ?? 0) + tier * 4);

      const wPills = formatItemStatPills(wpn);
      const aPills = formatItemStatPills(arm);
      assert.ok(wPills.includes(`+${we.atk} ATK`), `Weapon pills missing +${we.atk} ATK: ${wPills}`);
      assert.ok(aPills.includes(`+${ae.def} DEF`), `Armor pills missing +${ae.def} DEF: ${aPills}`);
      assert.ok(aPills.includes(`+${ae.hp} HP`), `Armor pills missing +${ae.hp} HP: ${aPills}`);
    }

    // Tempered tier +3 starter weapon (+6 ATK bonus) must beat untempered +4 ATK weapon in upgrade comparison!
    const weakCandidate = ITEM_REGISTRY.wpn_tempered_halberd;
    assert.ok(weakCandidate && weakCandidate.id !== wpn.id);
    assert.equal(getUpgradeState(hero, weakCandidate), 'down', 'Untempered sword must compare down vs +3 tempered starter weapon');
    const cmp = formatComparisonDelta(hero, weakCandidate);
    assert.ok(cmp.includes('+3'), `Comparison delta should display +3 tier on equipped weapon: ${cmp}`);
  });

  // 4. All 7 Hearths + 14 permanent blessings
  check('All 7 Hearth-Stones cleanse and all 14 permanent blessings apply cleanly', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    assert.equal(Object.keys(HEARTH_BLESSING_CHOICES).length, 7);
    let totalOpts = 0;
    for (let h = 1; h <= 7; h++) {
      const cfg = HEARTH_BLESSING_CHOICES[h];
      assert.equal(cfg.options.length, 2);
      totalOpts += cfg.options.length;
      gameStore.cleanseHearth(h);
      assert.ok(gameStore.state.cleansedHearths.includes(h));
      gameStore.chooseHearthBlessing(h, cfg.options[0].id);
      assert.equal(gameStore.hasBlessing(cfg.options[0].id), true);
    }
    assert.equal(totalOpts, 14);
    assert.equal(gameStore.isCryptUnlocked(), true);

    // Inside a dungeon, choosing a Hearth-Stone blessing keeps modal open with Return-to-Entrance fast-travel prompt
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    gameStore.setZone('dungeon_mines', 84, 15, 'dungeon_mines');
    gameStore.cleanseHearth(5);
    assert.equal(gameStore.state.activeModal, 'blessing');
    gameStore.chooseHearthBlessing(5, HEARTH_BLESSING_CHOICES[5].options[0].id);
    assert.equal(gameStore.state.activeModal, 'blessing', 'Blessing modal should stay open in dungeon to offer Return to Entrance');
    assert.equal(gameStore.state.pendingBlessingHearth, null);
    assert.equal(gameStore.state.pendingDungeonExitPrompt?.hearthNumber, 5);
    assert.equal(gameStore.returnToDungeonEntrance(), true);
    assert.equal(gameStore.state.zone, 'overworld');
    assert.equal(gameStore.state.currentRegionId, 'silver_mines');
    assert.equal(gameStore.state.activeModal, 'none');
    assert.equal(gameStore.state.pendingDungeonExitPrompt, null);
  });

  // 5. Bug #4 Regression Lock: Save/Load & Export/Import across custom procedural seeds #4242 & #7777
  // 5. Bug #4 Lock: Save/Load & JSON Export/Import migrate legacy saves onto canonical handcrafted world & scrub combat state
  check('Bug #4 lock: Save/Load and JSON Export/Import migrate legacy saves onto handcrafted world & scrub combat state', () => {
    let modeEvents = 0, zoneEvents = 0, equipEvents = 0;
    const u1 = eventBus.on('mode:changed', () => { modeEvents++; });
    const u2 = eventBus.on('zone:changed', () => { zoneEvents++; });
    const u3 = eventBus.on('equipment:changed', () => { equipEvents++; });

    gameStore.resetNewGame(['knight', 'cleric', 'ranger']);
    const canonicalSeed = gameStore.state.worldSeed;
    gameStore.state.gold = 777;
    assert.equal(gameStore.save(2), true);
    const exported = gameStore.exportSaveJson();

    // Simulate dirty mid-combat state
    gameStore.resetNewGame(['rogue', 'mage', 'knight']);
    gameStore.state.mode = 'combat';
    gameStore.state.combat = { active: true, round: 3, turn: 'party', activeHeroIndex: 0, selectedAbilityId: '', units: [], hazards: [], telegraphs: [], log: [], regionId: 'montaillou', braziersLit: true };

    // Load Slot 2 mid-combat -> must restore gold/party, scrub combat, emit events
    modeEvents = 0; zoneEvents = 0; equipEvents = 0;
    assert.equal(gameStore.load(2), true);
    assert.equal(gameStore.state.worldSeed, canonicalSeed);
    assert.equal(gameStore.state.gold, 777);
    assert.equal(gameStore.state.combat, null);
    assert.equal(gameStore.state.mode, 'exploration');
    assert.ok(modeEvents >= 1 && zoneEvents >= 1 && equipEvents >= 1, 'Load must emit mode/zone/equipment events');

    // Import legacy procedural save JSON (different seed + missing ringId/wellFed fields) -> migrates safely onto canonical handcrafted map
    const parsed = JSON.parse(exported);
    parsed.worldSeed = 7777;
    delete parsed.party[0].ringId;
    delete parsed.party[0].wellFed;
    assert.equal(gameStore.importSaveJson(JSON.stringify(parsed)), true);
    assert.equal(gameStore.state.worldSeed, canonicalSeed);
    assert.equal(gameStore.state.party[0].ringId, null);
    assert.equal(gameStore.state.party[0].wellFed, false);
    assert.equal(gameStore.state.combat, null);

    u1(); u2(); u3();
  });

  // 6. StatusSystem (all 7 statuses, Guarded -50%, Bleed, Burning DoT, cleanse, immunities)
  check('StatusSystem covers all 7 statuses, Guarded -50%, Bleed, Burning DoT, cleanse & immunities', () => {
    assert.equal(Object.keys(STATUS_META).length, 7);
    const unit = { uid: 'u1', isHero: true, name: 'Alaric', asset: 'fantasy_knight', gridX: 0, gridZ: 0, hp: 40, maxHp: 40, attackBonus: 5, defense: 14, moveRange: 4, hasMoved: false, hasActed: false, statuses: [] };

    assert.equal(statusSystem.apply(unit, 'hexed', 2, 3, ['hexed']), false, 'Immune status should not apply');
    assert.equal(statusSystem.apply(unit, 'guarded', 2, 0), true);
    assert.equal(statusSystem.getDefenseDelta(unit), 3);
    const { finalDamage, guardedProc } = statusSystem.filterIncomingDamage(unit, 10, false);
    assert.equal(guardedProc, true);
    assert.equal(finalDamage, 5);
    assert.equal(statusSystem.has(unit, 'guarded'), false, 'Guarded consumes on proc');

    statusSystem.apply(unit, 'bleeding', 2, 3);
    const bleedDmg = statusSystem.triggerBleedOnAction(unit);
    assert.equal(bleedDmg, 3);
    assert.equal(unit.hp, 37);

    statusSystem.apply(unit, 'burning', 2, 4);
    statusSystem.apply(unit, 'chilled', 2, 0);
    statusSystem.apply(unit, 'hexed', 2, 0);
    statusSystem.apply(unit, 'staggered', 1, 0);
    statusSystem.apply(unit, 'rooted', 1, 0);
    assert.equal(statusSystem.getMovePenalty(unit), -2);
    assert.equal(statusSystem.getOutgoingDamageMultiplier(unit), 0.75);

    const tick = statusSystem.tickTurnStatuses(unit);
    assert.equal(tick.length, 1);
    assert.equal(tick[0].id, 'burning');
    assert.equal(unit.hp, 33);

    const cleansed = statusSystem.cleanseNegative(unit);
    assert.ok(cleansed >= 3);
    assert.equal(unit.statuses.length, 0);
  });

  // 7. DialogueSystem (all 16 dialogues, tag matching, moral flags, rewards, boss combat queue)
  check('DialogueSystem opens all 16 dialogues, matches class tags, logs moral flags & queues boss combat', () => {
    gameStore.resetNewGame(['knight', 'mage', 'rogue']);
    const all = dialogueSystem.getAllDialogues();
    assert.ok(all.length >= 16);
    for (const d of all) {
      dialogueSystem.openDialogue(d.id);
      const cur = dialogueSystem.getCurrent();
      assert.equal(cur?.tree.id, d.id);
      dialogueSystem.closeDialogue();
    }
    assert.equal(dialogueSystem.isChoiceTagMatched({ label: 'Pick lock', tag: 'Rogue' }), true);
    assert.equal(dialogueSystem.isChoiceTagMatched({ label: 'Track beast', tag: 'Ranger' }), false);

    // Moral flag & reward
    dialogueSystem.openDialogue('dlg_inquisitor_matthieu');
    gameStore.recordMoralChoice('bernard_tribunal', 'shielded_bernard', 'wpn_penitent_censer');
    assert.equal(gameStore.state.moralFlags.bernard_tribunal, 'shielded_bernard');
    assert.ok(gameStore.getItemQty('wpn_penitent_censer') >= 1);

    // Historical Montaillou & Valfoix background NPC dialogues + new spider/rat enemies
    assert.ok(ENEMY_REGISTRY.enemy_giant_spider && ENEMY_REGISTRY.enemy_plague_rat, 'Missing giant spider / plague rat enemy defs');
    const bgPons = dialogueSystem.findDialogueForNpc('npc_villager_man', 'Pons Clergue', 'montaillou');
    assert.ok(bgPons && bgPons.id.startsWith('dlg_bg_') && bgPons.npcName === 'Pons Clergue');
    dialogueSystem.openDialogue(bgPons.id);
    assert.equal(dialogueSystem.getCurrent()?.tree.id, bgPons.id);
    dialogueSystem.closeDialogue();
    const bgDraper = dialogueSystem.findDialogueForNpc('npc_villager_man', 'Master Arnaut the Draper', 'valfoix');
    assert.ok(bgDraper && bgDraper.id.startsWith('dlg_bg_'));
    const storyBernard = dialogueSystem.findDialogueForNpc('npc_village_priest', 'Father Bernard Clergue', 'montaillou');
    assert.equal(storyBernard?.id, 'dlg_bernard_act1');
    const bgMarty = dialogueSystem.findDialogueForNpc('npc_villager_man', 'Bernard Marty (Highland Drover)', 'montaillou');
    assert.ok(bgMarty && bgMarty.id.startsWith('dlg_bg_'));

    // Boss combat queue triggers combat:start on closeDialogue
    let startedBoss = false;
    const unsub = eventBus.on('combat:start', () => { startedBoss = true; });
    dialogueSystem.queueBossCombatAfterDialogue([1], 'watchtower_ridge');
    dialogueSystem.closeDialogue();
    unsub();
    assert.equal(startedBoss, true);
  });

  // 8. QuestSystem (full 14-quest campaign simulation)
  check('QuestSystem simulates full 14-quest campaign progression cleanly', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    const quests = questSystem.getAllQuests();
    assert.equal(quests.length, 14);
    for (const q of quests) {
      questSystem.activateQuest(q.id);
      q.objectives.forEach((_, idx) => questSystem.completeObjective(q.id, idx));
      assert.equal(gameStore.state.questProgress[q.id]?.status, 'completed', `Quest ${q.id} failed to complete`);
    }
  });

  // 9. Extensible Well Interactions (openWell, drink healing, benediction bonus, full-HP drink, closeOnRun)
  check('Well interactions support drinking HP recovery, Benediction bonus, full-HP draught & extensible WELL_ACTIONS', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    assert.ok(WELL_ACTIONS.some((a) => a.id === 'drink'), 'WELL_ACTIONS missing drink action');
    const well = { wellKey: 'overworld:10', label: 'Montaillou Village Well', region: 'montaillou', instanceIndex: 10, x: 168, baseY: 8, z: 68 };
    const ranger = gameStore.state.party[2];
    ranger.hp = 10;
    let lastEvent = null;
    const unsub = eventBus.on('well:action', (ev) => { lastEvent = ev; });

    gameStore.openWell(well);
    assert.equal(gameStore.state.activeModal, 'well');
    assert.equal(gameStore.state.activeWell?.wellKey, well.wellKey);
    const baseHeal = gameStore.getWellDrinkHeal(ranger);
    assert.ok(baseHeal >= 10, `Expected base well heal >= 10, got ${baseHeal}`);
    assert.equal(gameStore.runWellAction('drink', 2), true);
    assert.equal(gameStore.state.activeModal, 'none', 'Drink action should close well card');
    assert.equal(ranger.hp, 10 + baseHeal);
    assert.equal(lastEvent?.actionId, 'drink');
    assert.equal(lastEvent?.heroIndex, 2);

    // Benediction (+25%) bonus & no overheal past maxHp
    gameStore.state.hearthBlessings[6] = 'benediction';
    const blessedHeal = gameStore.getWellDrinkHeal(ranger);
    assert.ok(blessedHeal > baseHeal, `Expected Benediction to boost well heal (${baseHeal} -> ${blessedHeal})`);
    ranger.hp = ranger.maxHp;
    gameStore.openWell(well);
    assert.equal(gameStore.runWellAction('drink', 2), true);
    assert.equal(ranger.hp, ranger.maxHp, 'Well drink must not overheal past maxHp');
    unsub();
  });

  // 10. Market Stalls (Montaillou + Valfoix) resolve to distinct shops, support buy/sell & link keeper dialogues
  check('Market stalls in Montaillou & Valfoix map to distinct valid shops, support buy/sell & link stall-keeper dialogues', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    gameStore.state.gold = 400;
    const stalls = worldJson.zones.overworld.instances.filter((i) => MARKET_STALL_ASSETS.has(i.asset));
    assert.ok(stalls.length >= 9, `Expected >= 9 town market stalls in overworld, got ${stalls.length}`);
    const resolvedIds = stalls.map((s) => resolveStallShopId(s));
    assert.equal(new Set(resolvedIds).size, stalls.length, `Expected ${stalls.length} distinct stall shop IDs, got ${JSON.stringify(resolvedIds)}`);
    for (const sid of resolvedIds) {
      const shop = SHOP_REGISTRY[sid];
      assert.ok(shop && shop.stock.length >= 5, `Stall shop ${sid} missing valid stock`);
      for (const itemId of shop.stock) {
        assert.ok(ITEM_REGISTRY[itemId] && ITEM_REGISTRY[itemId].value > 0, `Invalid stall stock item ${itemId} in ${sid}`);
      }
      gameStore.openShop(sid);
      assert.equal(gameStore.state.activeModal, 'shop');
      assert.equal(gameStore.state.activeShopId, sid);
      const firstId = shop.stock[0], preGold = gameStore.state.gold, preQty = gameStore.getItemQty(firstId);
      assert.equal(gameStore.buyItem(firstId), true, `Failed to buy ${firstId} from ${sid}`);
      assert.equal(gameStore.state.gold, preGold - ITEM_REGISTRY[firstId].value);
      assert.equal(gameStore.getItemQty(firstId), preQty + 1);
      assert.equal(gameStore.sellItem(firstId), true, `Failed to sell ${firstId} back at ${sid}`);
      assert.equal(gameStore.getItemQty(firstId), preQty);
      gameStore.closeModal();
    }
    const keeperLinks = [
      ['Alazaïs Azéma', 'montaillou', 'stall_montaillou_produce'],
      ['Master Arnaut the Draper', 'valfoix', 'stall_valfoix_draper'],
      ['Sibille the Herb-Wife', 'valfoix', 'stall_valfoix_produce'],
      ['Raimon of Perpignan (Spice Factor)', 'valfoix', 'stall_valfoix_spice'],
    ];
    for (const [name, reg, expectedShop] of keeperLinks) {
      const dlg = dialogueSystem.findDialogueForNpc('npc_villager_man', name, reg);
      assert.ok(dlg, `Missing dialogue for stall keeper ${name}`);
      assert.equal(dialogueSystem.getShopForDialogue(dlg.id), expectedShop, `Dialogue ${dlg.id} for ${name} should link to ${expectedShop}`);
    }
  });

  // 11. Valfoix Bounty Board activates posted contracts & distinguishes newly added vs repeat reads
  check('Valfoix Bounty Board activates posted contracts and distinguishes newly added vs repeat reads', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    assert.deepEqual([...BOUNTY_BOARD_QUEST_IDS], ['mq_04_weeping_ford', 'sq_01_herbs_for_winter', 'sq_02_gastons_cask']);
    // Pre-activate one side quest to verify partial overlap reporting
    assert.equal(questSystem.activateQuest('sq_01_herbs_for_winter', true), true);
    assert.equal(questSystem.activateQuest('sq_01_herbs_for_winter', true), false);
    const firstRead = questSystem.collectBountyBoard();
    assert.deepEqual(firstRead.addedIds, ['mq_04_weeping_ford', 'sq_02_gastons_cask']);
    assert.deepEqual(firstRead.allBoardIds, [...BOUNTY_BOARD_QUEST_IDS]);
    for (const qid of BOUNTY_BOARD_QUEST_IDS) {
      assert.equal(gameStore.state.questProgress[qid]?.status, 'active', `Bounty quest ${qid} should be active`);
    }
    const repeatRead = questSystem.collectBountyBoard();
    assert.deepEqual(repeatRead.addedIds, [], 'Repeat read should report 0 newly added quests');
    assert.deepEqual(repeatRead.allBoardIds, [...BOUNTY_BOARD_QUEST_IDS]);
  });

  // 12. Procedural animal outward triangle winding & normal sanity lock across all 11 species
  check('All 11 procedural animal meshes have finite normals and outward-facing CCW winding on every shell', () => {
    const quadSpecs = [
      { kind: 'wolf', scale: 1, main: [0.48, 0.47, 0.48], dark: [0.22, 0.22, 0.25], light: [0.78, 0.76, 0.72] },
      { kind: 'bear', scale: 1, main: [0.42, 0.28, 0.18], dark: [0.22, 0.14, 0.09], light: [0.62, 0.48, 0.34] },
      { kind: 'boar', scale: 1, main: [0.40, 0.28, 0.20], dark: [0.18, 0.13, 0.10], light: [0.56, 0.44, 0.34] },
      { kind: 'sheep', scale: 0.88, main: [0.92, 0.90, 0.84], dark: [0.18, 0.16, 0.15], light: [0.96, 0.94, 0.90] },
      { kind: 'squirrel', scale: 0.52, main: [0.72, 0.30, 0.12], dark: [0.40, 0.16, 0.07], light: [0.93, 0.89, 0.82] },
      { kind: 'rat', scale: 0.40, main: [0.38, 0.34, 0.31], dark: [0.20, 0.18, 0.17], light: [0.62, 0.58, 0.54] },
      { kind: 'deer', scale: 1.08, main: [0.62, 0.38, 0.20], dark: [0.34, 0.20, 0.12], light: [0.90, 0.85, 0.75] },
      { kind: 'goat', scale: 0.92, main: [0.58, 0.50, 0.40], dark: [0.20, 0.17, 0.15], light: [0.88, 0.85, 0.78] },
      { kind: 'cow', scale: 1.16, main: [0.55, 0.31, 0.17], dark: [0.26, 0.15, 0.10], light: [0.88, 0.82, 0.72] },
      { kind: 'dog', scale: 0.86, main: [0.91, 0.88, 0.81], dark: [0.66, 0.55, 0.42], light: [0.97, 0.95, 0.90] },
    ];
    const animals = [
      ...quadSpecs.map((cfg) => [cfg.kind, buildProceduralAnimal(cfg).geometry]),
      ['spider', buildProceduralSpider({ scale: 0.38, main: [0.24, 0.18, 0.13], dark: [0.13, 0.10, 0.08], mark: [0.74, 0.52, 0.18], eye: [0.06, 0.05, 0.05] }).geometry],
    ];
    for (const [name, geo] of animals) {
      const pos = geo.getAttribute('position').array, nrm = geo.getAttribute('normal').array, idx = geo.getIndex().array;
      const vCount = pos.length / 3;
      assert.ok(vCount > 200 && idx.length > 300, `${name} mesh unexpectedly tiny`);
      for (let i = 0; i < pos.length; i++) assert.ok(Number.isFinite(pos[i]) && Number.isFinite(nrm[i]), `${name} non-finite vertex/normal`);
      // Union-find connected sub-shells so even a single inside-out blob/cone fails immediately
      const parent = Int32Array.from({ length: vCount }, (_, i) => i);
      const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
      const unite = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
      for (let t = 0; t < idx.length; t += 3) { unite(idx[t], idx[t + 1]); unite(idx[t + 1], idx[t + 2]); }
      const shells = new Map();
      for (let v = 0; v < vCount; v++) {
        const r = find(v);
        let s = shells.get(r);
        if (!s) { s = { cx: 0, cy: 0, cz: 0, n: 0, orient: 0 }; shells.set(r, s); }
        s.cx += pos[v * 3]; s.cy += pos[v * 3 + 1]; s.cz += pos[v * 3 + 2]; s.n++;
      }
      for (const s of shells.values()) { s.cx /= s.n; s.cy /= s.n; s.cz /= s.n; }
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t], b = idx[t + 1], c = idx[t + 2], s = shells.get(find(a));
        const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
        const e1x = pos[b * 3] - ax, e1y = pos[b * 3 + 1] - ay, e1z = pos[b * 3 + 2] - az;
        const e2x = pos[c * 3] - ax, e2y = pos[c * 3 + 1] - ay, e2z = pos[c * 3 + 2] - az;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const rx = (ax + pos[b * 3] + pos[c * 3]) / 3 - s.cx, ry = (ay + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3 - s.cy, rz = (az + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3 - s.cz;
        s.orient += rx * nx + ry * ny + rz * nz;
      }
      let badShells = 0;
      for (const s of shells.values()) if (s.n >= 6 && s.orient <= 0) badShells++;
      assert.equal(badShells, 0, `${name} has ${badShells} inside-out (inverted winding) sub-shells!`);
    }
  });

  // 13. Victory Spoils Take & Quick Equip remove only the claimed entry without duplicating inventory
  check('Victory Spoils Take and Quick Equip remove claimed items cleanly without duplicating inventory', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    const preOre = gameStore.getItemQty('mat_roman_silver_ore');
    gameStore.addItem('rel_shepherd_charm', 2);
    gameStore.addItem('mat_roman_silver_ore', 1);
    gameStore.showCombatVictorySummary({
      xpGained: 145, goldGained: 50,
      lootItemIds: ['rel_shepherd_charm', 'rel_shepherd_charm', 'mat_roman_silver_ore'],
      levelUps: [], defeatedNames: ['Corrupted Cave Bear'],
    });
    assert.equal(gameStore.claimVictoryLoot(0, 'equip', 0), true);
    assert.equal(gameStore.state.party[0].relicId, 'rel_shepherd_charm');
    assert.deepEqual(gameStore.state.combatVictorySummary?.lootItemIds, ['rel_shepherd_charm', 'mat_roman_silver_ore']);
    assert.equal(gameStore.getItemQty('rel_shepherd_charm'), 1);

    assert.equal(gameStore.claimVictoryLoot(1, 'take'), true);
    assert.deepEqual(gameStore.state.combatVictorySummary?.lootItemIds, ['rel_shepherd_charm']);
    assert.equal(gameStore.getItemQty('mat_roman_silver_ore'), preOre + 1);

    assert.equal(gameStore.claimVictoryLoot(0, 'take'), true);
    assert.deepEqual(gameStore.state.combatVictorySummary?.lootItemIds, []);
    assert.equal(gameStore.getItemQty('rel_shepherd_charm'), 1);
    assert.equal(gameStore.claimVictoryLoot(0, 'take'), false);
    gameStore.closeModal();
  });

  // 14. showMovementPath setting defaults to true, persists, and emits world:settingsChanged
  check('showMovementPath setting defaults to true, toggles cleanly, and emits world:settingsChanged', () => {
    assert.equal(gameStore.state.settings.showMovementPath, true);
    let settingsEvents = 0;
    const unsub = eventBus.on('world:settingsChanged', () => { settingsEvents++; });
    gameStore.updateSettings({ showMovementPath: false });
    assert.equal(gameStore.state.settings.showMovementPath, false);
    assert.equal(settingsEvents, 1);
    const persisted = JSON.parse(localStorage.getItem('montaillou_settings_v1') || '{}');
    assert.equal(persisted.showMovementPath, false);
    gameStore.updateSettings({ showMovementPath: true });
    assert.equal(gameStore.state.settings.showMovementPath, true);
    assert.equal(settingsEvents, 2);
    unsub();
  });

  // 15. Out-of-combat slow HP regen, item hpRegen stat, and no full-heal reset on level-up
  check('Post-combat level-up preserves wounds & slow out-of-combat regen scales with item hpRegen', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    const hero = gameStore.state.party[0];
    assert.equal(hero.hpRegen, BASE_OOC_HP_REGEN);
    const startMax = hero.maxHp;
    hero.hp = 20;
    // Leveling up requires 180 XP (not 120!) and adds only the +MaxHP delta (+6), NOT full heal!
    assert.equal(getXpForNextLevel(1), 180);
    gameStore.grantXpAndGold(120, 0);
    assert.equal(hero.level, 1, '120 XP should not level up under the steeper 180 XP curve');
    gameStore.grantXpAndGold(60, 0);
    assert.equal(hero.level, 2);
    assert.equal(hero.maxHp, startMax + 6);
    assert.equal(hero.hp, 26, `Level-up should preserve wounds (+6 delta -> 26), got ${hero.hp}`);

    // Base regen is slow/punishing: 0.20 HP/s -> 4.0s gives 0 HP, 5.0s gives +1 HP
    for (let i = 0; i < 16; i++) gameStore.tickOutOfCombatRegen(0.25);
    assert.equal(hero.hp, 26, 'Should not regenerate 1 HP in only 4.0s at 0.20 HP/s');
    for (let i = 0; i < 4; i++) gameStore.tickOutOfCombatRegen(0.25);
    assert.equal(hero.hp, 27, 'Should regenerate +1 HP after 5.0s at 0.20 HP/s');

    // Equipping hpRegen gear accelerates out-of-combat regen and shows in pills
    gameStore.addItem('ring_warm_ash', 1);
    gameStore.addItem('rel_shepherd_charm', 1);
    assert.ok(formatItemStatPills(ITEM_REGISTRY.ring_warm_ash).includes('HP/s'));
    assert.equal(gameStore.equipItem('ring_warm_ash', 0), true);
    assert.equal(gameStore.equipItem('rel_shepherd_charm', 0), true);
    assert.equal(hero.hpRegen, Math.round((BASE_OOC_HP_REGEN + 0.22 + 0.12) * 100) / 100);
    const preHp = hero.hp;
    for (let i = 0; i < 8; i++) gameStore.tickOutOfCombatRegen(0.25); // 2.0s * 0.54 = 1.08 -> +1 HP
    assert.equal(hero.hp, preHp + 1, 'Regen gear should recover +1 HP within 2.0s');
  });

  // 16. 4x8 (32-slot) bagSlots rearrangement, swap-in-place equip, and interactive partial Loot Container
  check('4x8 (32-slot) bagSlots move/swap & interactive Loot Container partial persistence and Take All', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    assert.equal(BAG_GRID_SLOTS, 32);
    assert.equal(gameStore.state.bagSlots.length, 32);
    const firstId = gameStore.state.bagSlots[0];
    assert.ok(firstId && gameStore.state.bagSlots[20] === null);
    assert.equal(gameStore.moveBagSlot(0, 20), true);
    assert.equal(gameStore.state.bagSlots[0], null);
    assert.equal(gameStore.state.bagSlots[20], firstId);

    // Unequip relic directly into a chosen 4x8 bag slot
    gameStore.addItem('rel_shepherd_charm', 1);
    assert.equal(gameStore.equipItem('rel_shepherd_charm', 0), true);
    assert.equal(gameStore.unequipItem('relic', 0, 15), true);
    assert.equal(gameStore.state.bagSlots[15], 'rel_shepherd_charm');

    // Unequip weapon into an empty bag slot and torso/head/cloak/gloves/legs/boots onto bag slots cleanly
    const h0 = gameStore.state.party[0], startWpn = h0.weaponId, startTorso = h0.torsoId;
    const preAtk = h0.attackBonus, preDef = h0.defense;
    assert.equal(gameStore.unequipItem('weapon', 0, 28), true);
    assert.equal(h0.weaponId, '');
    assert.equal(gameStore.state.bagSlots[28], startWpn);
    assert.ok(h0.attackBonus < preAtk, 'Unequipping weapon must reduce hero ATK');
    assert.equal(gameStore.unequipItem('torso', 0, 20), true);
    assert.equal(h0.torsoId, '');
    assert.equal(gameStore.state.bagSlots[20], startTorso, 'Dropping torso on occupied slot must place armor there');
    assert.ok(gameStore.state.bagSlots.includes(firstId), 'Displaced item must remain safely in satchel');
    assert.ok(h0.defense < preDef, 'Unequipping torso must reduce hero DEF');
    for (const sl of ['head', 'cloak', 'gloves', 'legs', 'boots']) {
      const k = `${sl}Id`, orig = h0[k];
      assert.ok(orig, `Starter knight missing ${sl} piece`);
      assert.equal(gameStore.unequipItem(sl, 0), true, `Failed to unequip ${sl}`);
      assert.equal(h0[k], '');
      assert.equal(gameStore.equipItem(orig, 0), true, `Failed to re-equip ${sl}`);
      assert.equal(h0[k], orig);
    }
    assert.equal(gameStore.equipItem(startWpn, 0), true);
    assert.equal(gameStore.equipItem(startTorso, 0), true);
    assert.equal(h0.weaponId, startWpn);
    assert.equal(h0.torsoId, startTorso);

    // Open interactive chest loot container, take 1 item, verify partial persistence & not yet marked opened
    const preGold = gameStore.state.gold;
    gameStore.openLootContainer({
      key: 'chest:overworld:99', kind: 'chest', title: 'Test Strongbox', subtitle: 'Montaillou',
      zoneId: 'overworld', regionId: 'montaillou', instanceIndex: 99,
      gold: 40, items: [{ itemId: 'ring_karst_signet', qty: 1 }, { itemId: 'mat_ironroot', qty: 2 }], discoveryXp: 40,
    });
    assert.equal(gameStore.state.activeModal, 'loot');
    assert.equal(gameStore.takeLootItem('mat_ironroot', { targetBagSlot: 25 }), true);
    assert.equal(gameStore.state.bagSlots[25], 'mat_ironroot');
    assert.equal(gameStore.state.openedChestKeys.includes('overworld:99'), false, 'Partially looted chest must not be marked empty');
    gameStore.closeModal();
    assert.ok(gameStore.state.lootContainers['chest:overworld:99'], 'Unclaimed spoils must persist after closing loot modal');

    // Reopen and Take All -> claims remaining gold & ring, marks chest empty, closes modal
    gameStore.openLootContainer({
      key: 'chest:overworld:99', kind: 'chest', title: 'Test Strongbox', subtitle: 'Montaillou',
      zoneId: 'overworld', regionId: 'montaillou', instanceIndex: 99,
      gold: 40, items: [{ itemId: 'ring_karst_signet', qty: 1 }],
    });
    assert.equal(gameStore.takeAllLoot(), true);
    assert.equal(gameStore.state.gold, preGold + 40);
    assert.equal(gameStore.getItemQty('ring_karst_signet'), 1);
    assert.equal(gameStore.state.openedChestKeys.includes('overworld:99'), true);
    assert.equal(gameStore.state.lootContainers['chest:overworld:99'], undefined);
    assert.equal(gameStore.state.activeModal, 'none');
  });

  // 17. Rebalanced enemy difficulty tiers & reduced XP economy across combat, quests, and hearths
  check('Enemies are scaled harder across all tiers and XP payouts/thresholds keep leveling paced', () => {
    assert.deepEqual([1, 2, 3, 4].map((lv) => getXpForNextLevel(lv)), [180, 380, 640, 960]);
    // Verify boosted enemy durability/offense and cut XP payouts across tiers
    assert.ok(ENEMY_REGISTRY.enemy_dire_wolf.maxHp >= 34 && ENEMY_REGISTRY.enemy_dire_wolf.xpReward <= 15);
    assert.ok(ENEMY_REGISTRY.enemy_brigand.maxHp >= 42 && ENEMY_REGISTRY.enemy_brigand.xpReward <= 20);
    assert.ok(ENEMY_REGISTRY.enemy_giant_spider.maxHp >= 42 && ENEMY_REGISTRY.enemy_giant_spider.xpReward <= 22);
    assert.ok(ENEMY_REGISTRY.enemy_mountain_bear.maxHp >= 90 && ENEMY_REGISTRY.enemy_mountain_bear.xpReward <= 50);
    assert.ok(ENEMY_REGISTRY.enemy_stone_gargoyle.maxHp >= 88 && ENEMY_REGISTRY.enemy_stone_gargoyle.defense >= 16);
    assert.ok(ENEMY_REGISTRY.enemy_coven_warlock.maxHp >= 140 && ENEMY_REGISTRY.enemy_coven_warlock.xpReward <= 100);
    assert.ok(ENEMY_REGISTRY.enemy_wicker_fiend.maxHp >= 200 && ENEMY_REGISTRY.enemy_wicker_fiend.xpReward <= 185);
    for (const def of Object.values(ENEMY_REGISTRY)) {
      if (def.role === 'Wildlife') assert.ok(def.xpReward <= 9, `Wildlife ${def.asset} XP too high: ${def.xpReward}`);
    }
    // Verify reduced Hearth-Stone & Quest XP awards
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    gameStore.cleanseHearth(1);
    assert.equal(gameStore.state.party[0].xp, 35, 'Hearth cleansing should grant 35 XP');
    questSystem.activateQuest('mq_02_shepherd_stone', true);
    const mq2 = questSystem.getAllQuests().find((q) => q.id === 'mq_02_shepherd_stone');
    mq2.objectives.forEach((_, idx) => questSystem.completeObjective('mq_02_shepherd_stone', idx));
    assert.equal(gameStore.state.party[0].xp, 80, 'Main quest completion should grant +45 XP (35 + 45 = 80)');
    questSystem.activateQuest('sq_01_herbs_for_winter', true);
    const sq1 = questSystem.getAllQuests().find((q) => q.id === 'sq_01_herbs_for_winter');
    sq1.objectives.forEach((_, idx) => questSystem.completeObjective('sq_01_herbs_for_winter', idx));
    assert.equal(gameStore.state.party[0].xp, 110, 'Side quest completion should grant +30 XP (80 + 30 = 110)');
  });

  // 18. Inquisition Suspicion, Yellow-Cross Disguise, 5 Ostals Trust, 4 Professions Crafting & Day/Night Curfew
  check('Inquisition Suspicion, Yellow-Cross Disguise, Ostal Trust, 4 Professions & Day/Night Curfew work cleanly', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    assert.equal(PROFESSION_DEFS.length, 4);
    assert.equal(OSTAL_DEFS.length, 5);
    assert.ok(CRAFT_RECIPES.length >= 20, `Expected >= 20 craft recipes with modular armor, got ${CRAFT_RECIPES.length}`);
    // Suspicion & Yellow-Cross Disguise (-50% suspicion gain)
    const baseSusp = gameStore.state.inquisitionSuspicion;
    gameStore.adjustSuspicion(20, 'Test Testimony');
    assert.equal(gameStore.state.inquisitionSuspicion, baseSusp + 20);
    gameStore.addItem('arm_yellow_cross_mantle', 1);
    assert.equal(gameStore.equipItem('arm_yellow_cross_mantle', 0), true);
    gameStore.adjustSuspicion(20, 'Disguised Cordon');
    assert.equal(gameStore.state.inquisitionSuspicion, baseSusp + 30, 'Yellow-Cross Mantle must halve positive suspicion gains');
    assert.equal(getSuspicionTier(gameStore.state.inquisitionSuspicion, true).label, 'Unnoticed');

    // Ostal Hearth Trust across 5 households
    gameStore.adjustOstalTrust('maury', 50, 'Sheltered Pierre Maury');
    assert.ok(gameStore.state.ostalTrust.maury >= 65);
    assert.ok(['Trusted Kin', 'Hearth-Sworn'].includes(getOstalTierLabel(gameStore.state.ostalTrust.maury).label));

    // All 4 Pyrenean Professions XP & Crafting
    gameStore.state.gold = 900;
    for (const rec of CRAFT_RECIPES) {
      while (gameStore.state.professions[rec.profession].level < rec.minLevel) gameStore.grantProfessionXp(rec.profession, 60);
      for (const m of rec.materials) gameStore.addItem(m.itemId, m.qty);
      const before = gameStore.getItemQty(rec.resultItemId);
      assert.equal(gameStore.craftProfessionRecipe(rec.id), true, `Profession recipe ${rec.id} failed to craft`);
      assert.equal(gameStore.getItemQty(rec.resultItemId), before + rec.qty);
    }

    // Day/Night Cycle & Curfew
    assert.equal(isNightCurfew(gameStore.state.timeOfDayHours), false, 'Default morning start must not be curfew');
    gameStore.advanceTimeTo(21.5);
    assert.equal(isNightCurfew(gameStore.state.timeOfDayHours), true, '21:30 must trigger night curfew');
    gameStore.advanceTimeTo(7.5);
    assert.equal(isNightCurfew(gameStore.state.timeOfDayHours), false, '07:30 dawn must end curfew');
  });

  // 19. 2-Bone Quadruped IK Walk Cycles (5 selectable cycles articulate both upper & lower leg bones)
  check('All 5 quadruped 2-bone walk cycles articulate upper & lower front/hind legs cleanly', () => {
    assert.equal(QUADRUPED_WALK_CYCLE_ORDER.length, 5);
    assert.equal(getActiveQuadrupedWalkCycle(), 'natural_4beat');
    const samples = [
      { kind: 'cow', scale: 1.16, main: [0.55, 0.31, 0.17], dark: [0.26, 0.15, 0.10], light: [0.88, 0.82, 0.72] },
      { kind: 'wolf', scale: 0.96, main: [0.34, 0.33, 0.36], dark: [0.14, 0.14, 0.16], light: [0.68, 0.66, 0.64] },
    ];
    for (const cycleId of QUADRUPED_WALK_CYCLE_ORDER) {
      assert.ok(QUADRUPED_WALK_CYCLES[cycleId], `Missing walk cycle ${cycleId}`);
      setActiveQuadrupedWalkCycle(cycleId);
      for (const cfg of samples) {
        const actor = new QuadrupedActor(cfg);
        actor.setMoving(true, 0.75);
        const anchor = new THREE.Object3D();
        const mins = { lf: Infinity, lf2: Infinity, lb: Infinity, lb2: Infinity };
        const maxs = { lf: -Infinity, lf2: -Infinity, lb: -Infinity, lb2: -Infinity };
        for (let step = 0; step < 90; step++) {
          anchor.position.z += 0.032;
          actor.update(0.025, step * 0.025, anchor);
          if (step < 18) continue;
          for (const k of ['lf', 'lf2', 'lb', 'lb2']) {
            const rx = actor.B[k].rotation.x;
            assert.ok(Number.isFinite(rx), `${cfg.kind}/${cycleId} ${k} non-finite rotX`);
            if (rx < mins[k]) mins[k] = rx;
            if (rx > maxs[k]) maxs[k] = rx;
          }
        }
        for (const k of ['lf', 'lf2', 'lb', 'lb2']) {
          const span = maxs[k] - mins[k];
          assert.ok(span >= 0.45, `${cfg.kind}/${cycleId} ${k} 2-bone bend range too small: ${(span * 57.3).toFixed(1)} deg`);
        }
        actor.dispose();
      }
    }
    setActiveQuadrupedWalkCycle('natural_4beat');
    // Verify unhurried overworld gait cadences (cycles/sec) at real LivingWorldSystem animal walk speeds
    const cadenceCases = [
      { cfg: { kind: 'cow', scale: 1.16, main: [0.55, 0.31, 0.17], dark: [0.26, 0.15, 0.10], light: [0.88, 0.82, 0.72] }, speed: 0.54, minHz: 0.70, maxHz: 1.55 },
      { cfg: { kind: 'sheep', scale: 0.88, main: [0.92, 0.90, 0.84], dark: [0.18, 0.16, 0.15], light: [0.96, 0.94, 0.90] }, speed: 0.42, minHz: 0.85, maxHz: 1.65 },
      { cfg: { kind: 'dog', scale: 0.86, main: [0.91, 0.88, 0.81], dark: [0.66, 0.55, 0.42], light: [0.97, 0.95, 0.90] }, speed: 0.58, minHz: 0.90, maxHz: 1.65 },
      { cfg: { kind: 'deer', scale: 1.08, main: [0.62, 0.38, 0.20], dark: [0.34, 0.20, 0.12], light: [0.90, 0.85, 0.75] }, speed: 0.88, minHz: 0.85, maxHz: 1.65 },
      { cfg: { kind: 'wolf', scale: 0.96, main: [0.34, 0.33, 0.36], dark: [0.14, 0.14, 0.16], light: [0.68, 0.66, 0.64] }, speed: 0.68, minHz: 0.90, maxHz: 1.65 },
      { cfg: { kind: 'rat', scale: 0.40, main: [0.38, 0.34, 0.31], dark: [0.20, 0.18, 0.17], light: [0.62, 0.58, 0.54] }, speed: 0.40, minHz: 1.50, maxHz: 2.70 },
    ];
    for (const c of cadenceCases) {
      const actor = new QuadrupedActor(c.cfg);
      actor.setMoving(true, c.speed / 3.8);
      const anchor = new THREE.Object3D();
      let prevP = actor.phase, totalPhase = 0;
      const dt = 0.025, steps = 80;
      for (let i = 0; i < steps; i++) {
        anchor.position.z += c.speed * dt;
        actor.update(dt, i * dt, anchor);
        if (i >= 16) {
          let dp = actor.phase - prevP;
          if (dp < 0) dp += 1;
          totalPhase += dp;
        }
        prevP = actor.phase;
      }
      const hz = totalPhase / ((steps - 16) * dt);
      assert.ok(hz >= c.minHz && hz <= c.maxHz, `${c.cfg.kind} @ ${c.speed} m/s cadence ${hz.toFixed(2)} Hz outside [${c.minHz}, ${c.maxHz}]`);
      actor.dispose();
    }
  });

  // 20. Ground Texture Debug Switcher presets, per-surface mix bitmasks & default Golden Autumn + Classic Cobbles
  check('Ground Texture Debug Switcher defaults to Golden Autumn + Classic Cobbles, resolves custom slot bitmasks & emits settings events', () => {
    assert.equal(GROUND_PRESET_DEFS.length, 6);
    assert.equal(GROUND_SURFACE_GROUPS.length, 4);
    gameStore.resetGroundTexturesToDefault();
    assert.equal(gameStore.state.settings.groundTexturePreset, 'autumn_ochre');
    assert.equal(gameStore.state.settings.groundGrassStyle, 'preset');
    assert.equal(gameStore.state.settings.groundRoadStyle, 'preset');
    assert.equal(gameStore.state.settings.groundPavedStyle, 'default');
    assert.equal(gameStore.state.settings.groundRockStyle, 'preset');
    assert.equal(gameStore.state.settings.groundMicroDetail, 1.0);
    const defSlots = resolveEffectiveSlotVariants(gameStore.state.settings);
    const expectedDefaultBits = 4095 - ((1 << 4) | (1 << 6) | (1 << 11));
    assert.equal(defSlots.customSlotBits, expectedDefaultBits);
    assert.equal(defSlots.slots[0], 'autumn_heath');
    assert.equal(defSlots.slots[5], 'autumn_leaf_track');
    assert.equal(defSlots.slots[4], 'default');
    assert.equal(defSlots.slots[6], 'default');
    assert.equal(defSlots.slots[7], 'harvest_stubble');

    let settingsEvents = 0;
    const unsub = eventBus.on('world:settingsChanged', () => { settingsEvents++; });
    gameStore.selectGroundTexturePreset('pyrenean_detailed');
    assert.equal(gameStore.state.settings.groundTexturePreset, 'pyrenean_detailed');
    assert.equal(resolveEffectiveSlotVariants(gameStore.state.settings).customSlotBits, 4095);
    assert.ok(settingsEvents >= 1, 'Selecting ground texture preset must emit world:settingsChanged');

    // Classic Original preset returns original default texture untouched
    const dummyDefault = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    gameStore.selectGroundTexturePreset('default');
    const classicRes = resolveGroundAtlas(gameStore.state.settings, dummyDefault);
    assert.equal(classicRes.customSlotBits, 0);
    assert.equal(classicRes.texture, dummyDefault, 'Classic Original preset must return original default texture untouched');

    // Mix Classic Original preset with ONLY Dirt Road override -> only slot 5 bit set
    gameStore.updateSettings({ groundRoadStyle: 'rutted_gravel' });
    const mixed = resolveEffectiveSlotVariants(gameStore.state.settings);
    assert.equal(mixed.customSlotBits, 1 << 5, `Expected only slot 5 custom bit (32), got ${mixed.customSlotBits}`);
    assert.equal(mixed.slots[0], 'default');
    assert.equal(mixed.slots[5], 'rutted_gravel');
    const atlasRes = resolveGroundAtlas(gameStore.state.settings, dummyDefault);
    assert.equal(atlasRes.customSlotBits, 1 << 5);
    assert.notEqual(atlasRes.texture, dummyDefault, 'Custom mix should return composite/stub texture instead of default');

    gameStore.resetGroundTexturesToDefault();
    assert.equal(resolveGroundAtlas(gameStore.state.settings, dummyDefault).customSlotBits, expectedDefaultBits);
    unsub();
  });

  // 21. Houdini-Style Procedural Rock Cliff Generator & Live Rock Style Switcher
  check('ProceduralCliffBuilder converts selected cliff faces across all 5 rock styles & 4 mountain modes with aCliffMeta', () => {
    assert.equal(CLIFF_PRESET_DEFS.length, 8);
    assert.equal(ROCK_STYLE_DEFS.length, 5);
    assert.equal(MOUNTAIN_MODE_DEFS.length, 4);
    gameStore.resetCliffSettings();
    assert.equal(gameStore.state.settings.rockStyle, 'textured_limestone');
    assert.equal(gameStore.state.settings.mountainRockMode, 'style');
    assert.equal(gameStore.state.settings.cliffPreset, 'auto_regional');
    assert.equal(gameStore.state.settings.cliffCustomized, false);

    // Explicit synthetic cliff face selection (Houdini face-group workflow: 10x10 continuous cliff patch)
    const explicitFaces = [];
    for (let z = 0; z < 10; z++) for (let x = 0; x < 10; x++) {
      explicitFaces.push({
        gx: 100 + x, gz: 100 + z, wx: 100.5 + x, wy: 20 + z * 1.4, wz: 100.5 + z,
        nx: 0, ny: 0.55, nz: -0.835, slope: 1.5, yLow: 19 + z * 1.4, yHigh: 21 + z * 1.4,
        isToe: z === 0, isCrest: z === 9, clearance: 4.0, regionId: 'montaillou', tileType: 7,
      });
    }
    const baseP = cloneCliffPresetParams('pyrenean_karst');
    const outBase = generateCliffGeometryFromSelection(explicitFaces, baseP, { preset: 'pyrenean_karst', lodTier: 0, rockStyle: 'classic' });
    assert.ok(outBase.rockCount >= 4 && outBase.triCount >= 200, `Expected rock cliff mesh, got rocks=${outBase.rockCount} tris=${outBase.triCount}`);
    for (const styleDef of ROCK_STYLE_DEFS) {
      const outS = generateCliffGeometryFromSelection(explicitFaces, baseP, { preset: 'pyrenean_karst', lodTier: 0, rockStyle: styleDef.id });
      const pos = outS.geometry.getAttribute('position').array, nrm = outS.geometry.getAttribute('normal').array;
      const tNrm = outS.geometry.getAttribute('aCliffTerrN').array, col = outS.geometry.getAttribute('color').array, meta = outS.geometry.getAttribute('aCliffMeta').array;
      assert.ok(outS.geometry.getIndex().array instanceof Uint32Array, `${styleDef.id} must use Uint32Array indices for BatchedMesh`);
      assert.equal(meta.length, (pos.length / 3) * 4, `${styleDef.id} must attach vec4 aCliffMeta`);
      assert.equal(tNrm.length, pos.length, `${styleDef.id} must attach vec3 aCliffTerrN for seamless grass lighting`);
      for (let i = 0; i < pos.length; i++) assert.ok(Number.isFinite(pos[i]) && Number.isFinite(nrm[i]) && Number.isFinite(tNrm[i]) && Number.isFinite(col[i]));
      for (let i = 0; i < pos.length; i += 3) assert.ok(Math.abs(Math.hypot(tNrm[i], tNrm[i + 1], tNrm[i + 2]) - 1) < 1e-3, `${styleDef.id} non-unit aCliffTerrN`);
      for (let i = 0; i < meta.length; i++) assert.ok(Number.isFinite(meta[i]));
      let sideOrSteepBlended = 0, totalBlended = 0;
      for (let vi = 0; vi < pos.length / 3; vi++) {
        if (meta[vi * 4] >= 0.90) {
          totalBlended++;
          if (nrm[vi * 3 + 1] < 0.68 || pos[vi * 3] <= 100.05 || pos[vi * 3] >= 109.95) sideOrSteepBlended++;
        }
      }
      assert.ok(totalBlended >= 60, `${styleDef.id} must blend perimeter/skirt vertices into grass (got ${totalBlended})`);
      assert.ok(sideOrSteepBlended >= 20, `${styleDef.id} must blend steep/side perimeter vertices into grass (got ${sideOrSteepBlended})`);
      if (styleDef.id === 'chiseled_slabs') assert.ok(outS.triCount <= outBase.triCount && outS.triCount >= outBase.triCount * 0.85, `chiseled_slabs must preserve unified 1m sheet coverage (${outS.triCount} vs ${outBase.triCount})`);
      outS.geometry.dispose();
    }
    const highFaces = explicitFaces.map((f) => ({ ...f, wy: 60 + (f.gz - 100) * 1.4, yLow: 59, yHigh: 61 }));
    const pureMtn = generateCliffGeometryFromSelection(highFaces, baseP, { preset: 'pyrenean_karst', lodTier: 0, rockStyle: 'textured_limestone', mountainMode: 'pure_terrain' });
    assert.equal(pureMtn.triCount, 0, 'pure_terrain mountainMode must emit 0 high-mountain cliff tris for wy >= 56');
    pureMtn.geometry.dispose();

    const denseOut = generateCliffGeometryFromSelection(explicitFaces, { ...baseP, density: 1.65, talusAmount: 0.95 }, { preset: 'craggy_slate', lodTier: 0 });
    assert.ok(denseOut.rockCount > outBase.rockCount, `Higher density must spawn more rock blocks (${denseOut.rockCount} vs ${outBase.rockCount})`);
    const offOut = generateCliffGeometryFromSelection(explicitFaces, baseP, { preset: 'terrain_only', lodTier: 0 });
    assert.equal(offOut.triCount, 0, 'terrain_only preset must output 0 cliff triangles');

    let cliffEvents = 0;
    const unsub = eventBus.on('world:settingsChanged', () => { cliffEvents++; });
    gameStore.selectRockStyle('chiseled_slabs');
    assert.equal(gameStore.state.settings.rockStyle, 'chiseled_slabs');
    gameStore.selectMountainRockMode('pure_terrain');
    assert.equal(gameStore.state.settings.mountainRockMode, 'pure_terrain');
    gameStore.selectCliffPreset('craggy_slate');
    assert.equal(gameStore.state.settings.cliffPreset, 'craggy_slate');
    gameStore.updateCliffParams({ strataStepping: 0.92, talusAmount: 0.85 });
    assert.equal(gameStore.state.settings.cliffCustomized, true);
    assert.ok(Math.abs(gameStore.state.settings.cliffParams.strataStepping - 0.92) < 1e-6);
    assert.ok(cliffEvents >= 4, 'Rock style, mountain mode, cliff preset & param changes must emit world:settingsChanged');
    gameStore.resetCliffSettings();
    assert.equal(gameStore.state.settings.rockStyle, 'textured_limestone');
    assert.equal(gameStore.state.settings.mountainRockMode, 'style');
    assert.equal(gameStore.state.settings.cliffPreset, 'auto_regional');
    outBase.geometry.dispose(); denseOut.geometry.dispose(); offOut.geometry.dispose();
    unsub();
  });

  // 22. Water Style Switcher (5 presets, Dark-Age Slate default, uniform sync, clamping & 3D curved waterfall mesh)
  check('Water Style Switcher defaults to dark_age_slate, syncs all 5 presets, clamps params & builds curved waterfalls', () => {
    assert.equal(WATER_PRESET_DEFS.length, 5);
    gameStore.resetWaterSettings();
    assert.equal(gameStore.state.settings.waterPreset, 'dark_age_slate');
    assert.equal(gameStore.state.settings.waterCustomized, false);
    assert.equal(gameStore.state.settings.waterParams.curvedWaterfalls, true);
    assert.ok(Math.abs(gameStore.state.settings.waterParams.shallowsClarity - 0.68) < 1e-6);
    syncWaterStyle(gameStore.state.settings);
    assert.equal(sharedWaterUniforms.uWaterParamsE.value.w, 0, 'Dark-Age Slate default must set classicModeFlag = 0');
    assert.ok(sharedWaterUniforms.uWaterParamsE.value.y > 0.5, 'Dark-Age Slate default must enable wetShoreline darken');
    assert.equal(sharedWaterUniforms.uWaterParamsE.value.z, 1, 'Dark-Age Slate default must enable riverbedCobbles');

    let waterEvents = 0;
    const unsub = eventBus.on('world:settingsChanged', () => { waterEvents++; });
    gameStore.selectWaterPreset('classic');
    assert.equal(gameStore.state.settings.waterPreset, 'classic');
    assert.equal(gameStore.state.settings.waterParams.curvedWaterfalls, false);
    syncWaterStyle(gameStore.state.settings);
    assert.equal(sharedWaterUniforms.uWaterParamsE.value.w, 1, 'Classic preset must set classicModeFlag = 1');
    assert.equal(sharedWaterUniforms.uWaterParamsE.value.y, 0, 'Classic preset must keep wetShoreline disabled (0)');
    assert.equal(sharedWaterUniforms.uWaterParamsE.value.z, 0, 'Classic preset must keep riverbedCobbles disabled (0)');

    for (const id of ['crystal_jade', 'glacial_turquoise', 'painterly_storybook', 'dark_age_slate']) {
      gameStore.selectWaterPreset(id);
      assert.equal(gameStore.state.settings.waterPreset, id);
      assert.equal(gameStore.state.settings.waterParams.curvedWaterfalls, true);
      syncWaterStyle(gameStore.state.settings);
      assert.equal(sharedWaterUniforms.uWaterParamsE.value.w, 0, `${id} must set classicModeFlag = 0`);
      assert.equal(sharedWaterUniforms.uWaterParamsE.value.z, 1, `${id} must enable riverbedCobbles`);
      assert.ok(sharedWaterUniforms.uWaterParamsE.value.y > 0.2, `${id} must enable wetShoreline darken`);
    }
    gameStore.selectWaterPreset('painterly_storybook');
    syncWaterStyle(gameStore.state.settings);
    assert.equal(sharedWaterUniforms.uWaterParamsD.value.w, 1, 'Painterly Storybook must set stylizedMode = 1');

    gameStore.updateWaterParams({ flowSpeed: 9.9, foamIntensity: -2, obstacleWakes: false });
    assert.equal(gameStore.state.settings.waterCustomized, true);
    assert.equal(gameStore.state.settings.waterParams.flowSpeed, 2.0);
    assert.equal(gameStore.state.settings.waterParams.foamIntensity, 0.0);
    assert.equal(gameStore.state.settings.waterParams.obstacleWakes, false);
    syncWaterStyle(gameStore.state.settings);
    assert.equal(sharedWaterUniforms.uWaterParamsD.value.x, 0, 'Disabling obstacleWakes must zero obstacleFoamStrength');

    syncWaterAtmosphere(18.1, false);
    assert.ok(Number.isFinite(sharedWaterUniforms.uSunDir.value.y) && sharedWaterUniforms.uSunDir.value.length() > 0.99);
    const wfGeo = buildCurvedWaterfallGeometry(6.0, 3.2);
    const wfPos = wfGeo.getAttribute('position').array;
    assert.ok(wfPos.length > 300 && wfGeo.getIndex().count > 600, 'Curved waterfall geometry unexpectedly small');
    for (let i = 0; i < wfPos.length; i++) assert.ok(Number.isFinite(wfPos[i]), 'Non-finite waterfall vertex');
    wfGeo.dispose();

    gameStore.resetWaterSettings();
    syncWaterStyle(gameStore.state.settings);
    assert.equal(gameStore.state.settings.waterPreset, 'dark_age_slate');
    assert.equal(gameStore.state.settings.waterCustomized, false);
    assert.equal(sharedWaterUniforms.uWaterParamsE.value.w, 0);
    assert.ok(waterEvents >= 8, 'Water preset/param updates must emit world:settingsChanged');
    unsub();
  });

  // 23. GPU Flag Wind Material, Batched Bucket Classification & Traveling Cloth Wave Physics
  check('GPU flag wind shader classifies VCol_flag cleanly, pins hoist at u=0, and ripples fly tip over time', () => {
    const mats = getBatchedWorldMaterials();
    assert.ok(mats.flag && mats.flag.userData.shared === true, 'Batched_Flag_Lambert must exist and be marked shared');
    assert.equal(classifyMaterialBucket(mats.flag), 'flag');
    assert.equal(classifyMaterialBucket(new THREE.MeshStandardMaterial({ name: 'VCol_flag', vertexColors: true })), 'flag');
    setBatchedWaterTime(12.5);
    for (const t of [0, 0.25, 0.7, 2.4, 9.8]) {
      const hoist = getFlagWindDisplacementSample(0, 0, t, 1.2);
      assert.equal(hoist.lat, 0, `Flag hoist (u=0) must stay pinned laterally at t=${t}`);
      assert.equal(hoist.lift, 0, `Flag hoist (u=0) must stay pinned vertically at t=${t}`);
      assert.ok(Math.abs(hoist.along - 0.036) < 1e-6, 'Flag hoist must sit flush at x=0.036m outside pole');
    }
    const tipSamples = [0.0, 0.22, 0.45, 0.72].map((t) => getFlagWindDisplacementSample(1, 0, t, 0.5));
    const minLat = Math.min(...tipSamples.map((s) => s.lat)), maxLat = Math.max(...tipSamples.map((s) => s.lat));
    assert.ok(maxLat - minLat > 0.14, `Expected visible traveling cloth wave oscillation at fly tip, got span ${(maxLat - minLat).toFixed(4)}`);
    for (const s of tipSamples) {
      assert.ok(Math.abs(s.lat) <= 0.32 && Number.isFinite(s.lift), `Unrealistic flag tip amplitude: lat=${s.lat}`);
      if (Math.abs(s.lat) > 0.05) assert.ok(s.along < 0.996, `Curved flag must foreshorten slightly instead of stretching (along=${s.along})`);
    }
  });

  // 24. Alternate Tree & Bark Texture Sets Switcher (6 presets, procedural 256x256 textures, uniform sync & clamping)
  check('Tree Texture Switcher defaults to pyrenean_pine_oak, generates all 6 canopy/bark texture sets, syncs uniforms & classifies bark pool', () => {
    assert.equal(TREE_PRESET_DEFS.length, 6);
    assert.equal(isTreeAssetName('terrain_pine_cluster'), true);
    assert.equal(isTreeAssetName('tree_ancient_gnarled_oak'), true);
    assert.equal(isTreeAssetName('bldg_montaillou_chateau'), false);
    assert.equal(getTreeSpeciesKind('terrain_pine_cluster'), 0);
    assert.equal(getTreeSpeciesKind('terrain_oak_wheat'), 1);
    assert.equal(getTreeSpeciesKind('terrain_autumn_birch'), 2);
    const mats = getBatchedWorldMaterials();
    assert.equal(classifyMaterialBucket(mats.bark), 'bark');
    assert.equal(classifyMaterialBucket(mats.flock), 'flock');

    gameStore.resetTreeSettings();
    assert.equal(gameStore.state.settings.treePreset, 'pyrenean_pine_oak');
    assert.equal(gameStore.state.settings.treeCustomized, false);
    assert.deepEqual(gameStore.state.settings.treeParams, { leafDetail: 1.25, macroScale: 1.08, paletteHarmony: 1.0, canopyDepth: 1.28 });
    syncTreeStyle(gameStore.state.settings);
    assert.equal(sharedTreeUniforms.uTreeParamsB.value.w, 0, 'Pyrenean Pine & Oak default must set classicMode = 0');

    let treeEvents = 0;
    const unsub = eventBus.on('world:settingsChanged', () => { treeEvents++; });
    for (const def of TREE_PRESET_DEFS) {
      gameStore.selectTreePreset(def.id);
      assert.equal(gameStore.state.settings.treePreset, def.id);
      syncTreeStyle(gameStore.state.settings);
      const { canopyTex, barkTex } = getTreeStyleTextures(def.id);
      assert.equal(canopyTex.image.width, 256);
      assert.equal(barkTex.image.width, 256);
      assert.equal(sharedTreeUniforms.uTreeCanopyTex.value, canopyTex);
      assert.equal(sharedTreeUniforms.uTreeBarkTex.value, barkTex);
      assert.equal(sharedTreeUniforms.uTreeParamsB.value.w, def.id === 'classic' ? 1 : 0);
    }
    gameStore.selectTreePreset('chiseled_faceted');
    syncTreeStyle(gameStore.state.settings);
    assert.ok(sharedTreeUniforms.uTreeParamsB.value.y >= 0.75, 'Chiseled Faceted must enable strong facetMix');

    gameStore.updateTreeParams({ leafDetail: 9.9, macroScale: 0.1, paletteHarmony: -2, canopyDepth: 5.0 });
    assert.equal(gameStore.state.settings.treeCustomized, true);
    assert.equal(gameStore.state.settings.treeParams.leafDetail, 1.8);
    assert.equal(gameStore.state.settings.treeParams.macroScale, 0.5);
    assert.equal(gameStore.state.settings.treeParams.paletteHarmony, 0.0);
    assert.equal(gameStore.state.settings.treeParams.canopyDepth, 1.8);

    gameStore.resetTreeSettings();
    syncTreeStyle(gameStore.state.settings);
    assert.equal(gameStore.state.settings.treePreset, 'pyrenean_pine_oak');
    assert.equal(gameStore.state.settings.treeCustomized, false);
    assert.ok(treeEvents >= 8, 'Tree preset/param updates must emit world:settingsChanged');
    unsub();
  });

  // 25. c. 1300 Middle English (enm), Medieval Occitan (oci) & Modern Dutch (nl) full localization coverage & live switcher
  check('c. 1300 Middle English (enm), Occitan (oci) & Modern Dutch (nl) cover 100% of game data, switch cleanly & keep gameplay logic intact', () => {
    initLocales(localesJson);
    assert.deepEqual(LANGUAGE_DEFS.map((d) => d.id), ['en', 'nl', 'enm', 'oci']);
    assert.equal(gameStore.state.settings.language, 'en', 'Default language must remain Modern English (en)');

    for (const lang of ['enm', 'oci', 'nl']) {
      const b = localesJson[lang];
      assert.ok(b, `Missing locale bundle ${lang}`);
      for (const q of storyJson.quests) {
        const tq = b.quests[q.id];
        assert.ok(tq && tq.title && tq.summary && tq.objectives.length === q.objectives.length, `${lang}: missing/mismatched quest ${q.id}`);
        assert.notEqual(tq.summary, q.summary, `${lang}: quest ${q.id} summary untranslated`);
      }
      for (const d of storyJson.dialogues) {
        const td = b.dialogues[d.id];
        assert.ok(td, `${lang}: missing dialogue ${d.id}`);
        for (const [nid, node] of Object.entries(d.nodes)) {
          const tn = td.nodes[nid];
          assert.ok(tn && tn.text && tn.choices.length === node.choices.length, `${lang}: missing/mismatched dialogue ${d.id}.${nid}`);
          assert.notEqual(tn.text, node.text, `${lang}: dialogue ${d.id}.${nid} text untranslated`);
        }
      }
      assert.equal(Object.keys(b.bgDialogues).length, Object.keys(storyJson.bgDialogues).length, `${lang}: bgDialogues count mismatch`);
      for (const bk of storyJson.books) {
        const tb = b.books[bk.id];
        assert.ok(tb && tb.title && tb.body && tb.body.length > 60, `${lang}: missing/short book ${bk.id}`);
        assert.notEqual(tb.body, bk.body, `${lang}: book ${bk.id} body untranslated`);
      }
      for (const be of storyJson.bestiary) assert.ok(b.bestiary[be.id]?.lore && b.bestiary[be.id].lore !== be.lore, `${lang}: bestiary ${be.id}`);
      for (const bn of storyJson.banter) assert.equal(b.banter[bn.id]?.lines.length, bn.lines.length, `${lang}: banter ${bn.id}`);
      for (const tr of soundJson.tracks) assert.ok(b.tracks[tr.id]?.title && b.tracks[tr.id].where, `${lang}: track ${tr.id}`);
      for (const hc of HERO_CLASS_LIST) {
        assert.ok(b.exact[hc.title] && b.exact[hc.passiveDesc], `${lang}: hero class ${hc.id}`);
        for (const ab of [...hc.abilities, hc.freeAbility, hc.bloodiedAbility, hc.lastStandAbility]) {
          assert.ok(b.exact[ab.name] && b.exact[ab.description], `${lang}: ability ${ab.id}`);
        }
      }
      for (const it of Object.values(ITEM_REGISTRY)) assert.ok(b.exact[it.name] && b.exact[it.description], `${lang}: item ${it.id}`);
      for (const sh of Object.values(SHOP_REGISTRY)) assert.ok(b.exact[sh.name] && b.exact[sh.greeting], `${lang}: shop ${sh.id}`);
      for (const hb of Object.values(HEARTH_BLESSING_CHOICES)) for (const o of hb.options) assert.ok(b.exact[o.name] && b.exact[o.effect], `${lang}: blessing ${o.id}`);
      for (const en of Object.values(ENEMY_REGISTRY)) {
        assert.ok(b.exact[en.name] && b.exact[en.role], `${lang}: enemy ${en.asset}`);
        if (en.freeAbility) assert.ok(b.exact[en.freeAbility.name], `${lang}: enemy freeAbility ${en.freeAbility.name}`);
        for (const ab of en.abilities ?? []) assert.ok(b.exact[ab.name], `${lang}: enemy ability ${ab.name}`);
      }
      for (const pr of PROFESSION_DEFS) assert.ok(b.exact[pr.name] && b.exact[pr.subtitle], `${lang}: profession ${pr.id}`);
      for (const os of OSTAL_DEFS) assert.ok(b.exact[os.name] && b.exact[os.perkDesc], `${lang}: ostal ${os.id}`);
      for (const r of worldJson.regions) assert.ok(b.exact[r.name] && b.exact[r.summary] && b.mapShortLabels[r.id], `${lang}: region ${r.id}`);
      for (const z of Object.values(worldJson.zones)) {
        if (z.name) assert.ok(b.exact[z.name], `${lang}: zone ${z.id}`);
        for (const inst of z.instances || []) if (inst.label?.trim()) assert.ok(b.exact[inst.label.trim()], `${lang}: instance "${inst.label}"`);
        for (const pk of z.pickups || []) if (pk.label?.trim()) assert.ok(b.exact[pk.label.trim()], `${lang}: pickup "${pk.label}"`);
      }
    }

    // Historical & Modern Dutch authenticity checks
    const enmSample = Object.values(localesJson.enm.books).map((x) => x.body).join('\n');
    const ociSample = Object.values(localesJson.oci.books).map((x) => x.body).join('\n');
    const nlSample = Object.values(localesJson.nl.books).map((x) => x.body).join('\n');
    assert.ok((enmSample.match(/[þÞ]/g) || []).length >= 100, 'enm books must authentically use c. 1300 thorn (þ/Þ)');
    assert.ok(/ostal|foganha|Bons Òmes|denièrs/i.test(ociSample), 'oci books must use authentic c. 1300 Foix/Languedocian Occitan lexicon');
    assert.ok(/haard|herder|zilver|dorp|steen|bergen/i.test(nlSample), 'nl books must use natural Modern Dutch vocabulary');

    // Runtime switching, dynamic patterns, structured views, and canonical moral-choice preservation
    gameStore.setLanguage('enm');
    assert.equal(gameStore.state.settings.language, 'enm');
    assert.ok(trText('Montaillou: The Seven Hearths').includes('þ') || trText('Montaillou: The Seven Hearths').includes('Þ'));
    assert.ok(trText('💬 Father Bernard Clergue — Click to Speak').includes('Speke'));
    assert.notEqual(trQuest(storyJson.quests[0]).title, storyJson.quests[0].title);
    assert.notEqual(trBook(storyJson.books[0]).title, storyJson.books[0].title);
    assert.notEqual(trTrack(soundJson.tracks[0]).title, soundJson.tracks[0].title);
    assert.ok(trMapPin('silver_mines', 'Silver Mines').length > 0);

    // Exhaustive workspace window chrome, HUD dock labels, tooltips, quotes & multi-line sweep in enm & oci
    const sampleItem = ITEM_REGISTRY.wpn_foix_broadsword;
    const sampleShop = SHOP_REGISTRY.blacksmith;
    const uiTooltipChecks = [
      ...Object.values(WINDOW_SPECS).map((s) => s.title),
      ...Object.values(HUD_GROUP_META).flatMap((m) => [m.label, `${m.icon} Dock ${m.label}`]),
      ...HUD_DOCK_ZONES.flatMap((z) => [z, z.replace('-', ' '), `Dock: ${z.replace('-', ' ')}`]),
      'Empty', 'Float', 'Dock Window',
      'Pin window (stays open during fast travel)', 'Dock or Float Window', 'Collapse / Expand Window', 'Close Window',
      'Drag to move or click to dock', 'Drag or click to dock Notification Popups', 'Customize HUD & Notification Layout',
      'Drag to satchel or equipment slot, or click Take', 'Higher stats than currently equipped', 'Lower stats than currently equipped', 'Drag to rotate hero',
      'Reset sliders to selected preset', 'Restore default Golden Autumn Heath + Classic Cobbles ground styling',
      'Restore Pyrenean Pine & Oak default tree textures', 'Restore Textured Limestone rock cliffs & Regional Geology default',
      'Restore Dark-Age Slate default water',
      `${sampleItem.name} (Common Weapon • 2.5 lb) — Drag to equip/move, double-click to equip/use`,
      `${sampleItem.name} (2.5 lb) — Click to inspect, double-click or drag to satchel to unequip`,
      'Empty Relic slot — Drag a relic here',
      `"${sampleShop.greeting}"`,
      'Common\nDrag to satchel or equipment slot, or click Take',
      '📦 Iron-Bound Strongbox (Empty)',
      '💬 Father Bernard Clergue — Click to Speak',
      '💬 Recalled Testimony (2)',
      'No spoken testimony recorded yet — speak with folk nearby to gather leads.',
      '✒️ Field Notes',
      '✓ Saved in chronicle',
      'Write your own clues, names, directions, or reminders…',
      'You have already logged these posted contracts — review the recalled testimony & your notes below:',
    ];
    for (const lang of ['enm', 'oci', 'nl']) {
      for (const s of uiTooltipChecks) {
        const out = trText(s, lang);
        assert.notEqual(out, s, `${lang}: untranslated UI/tooltip string: ${JSON.stringify(s)}`);
      }
      const gridTip = trText(`${sampleItem.name} (Common Weapon • 2.5 lb) — Drag to equip/move, double-click to equip/use`, lang);
      assert.ok(!/Drag to equip\/move|double-click to equip\/use/.test(gridTip), `${lang}: satchel tooltip suffix untranslated: ${gridTip}`);
      const eqTip = trText(`${sampleItem.name} (2.5 lb) — Click to inspect, double-click or drag to satchel to unequip`, lang);
      assert.ok(!/Click to inspect|double-click or drag/.test(eqTip), `${lang}: equip slot tooltip suffix untranslated: ${eqTip}`);
    }

    // Verify Modern Dutch runtime switching & canonical gameplay preservation
    gameStore.setLanguage('nl');
    assert.equal(gameStore.state.settings.language, 'nl');
    assert.equal(trText('Montaillou: The Seven Hearths'), 'Montaillou: De Zeven Haarden');
    assert.notEqual(trQuest(storyJson.quests[0]).title, storyJson.quests[0].title);
    assert.notEqual(trBook(storyJson.books[0]).title, storyJson.books[0].title);
    assert.notEqual(trTrack(soundJson.tracks[0]).title, soundJson.tracks[0].title);
    const nlDlgTree = dialogueSystem.byId('dlg_inquisitor_matthieu');
    assert.ok(nlDlgTree);
    const nlView = trDialogueView(nlDlgTree, nlDlgTree.startNode, nlDlgTree.nodes[nlDlgTree.startNode]);
    assert.notEqual(nlView.text, nlDlgTree.nodes[nlDlgTree.startNode].text);

    // Ensure dialogue moral choices still trigger canonical flags while in Occitan mode!
    gameStore.setLanguage('oci');
    assert.equal(gameStore.state.settings.language, 'oci');
    const dlgTree = dialogueSystem.byId('dlg_inquisitor_matthieu');
    assert.ok(dlgTree);
    const ociView = trDialogueView(dlgTree, dlgTree.startNode, dlgTree.nodes[dlgTree.startNode]);
    assert.notEqual(ociView.text, dlgTree.nodes[dlgTree.startNode].text);
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    assert.equal(gameStore.state.settings.language, 'oci', 'resetNewGame must preserve selected language');
    dialogueSystem.openDialogue('dlg_grazide_lizier', 'n0');
    const preLizier = gameStore.state.ostalTrust.lizier;
    const swearIdx = dialogueSystem.getCurrent().node.choices.findIndex((c) => /swear|defend/i.test(c.label));
    if (swearIdx >= 0) {
      dialogueSystem.selectChoice(swearIdx);
      assert.ok(gameStore.state.ostalTrust.lizier > preLizier, 'Canonical moral choice must still work when language is oci');
    }
    dialogueSystem.closeDialogue();

    gameStore.setLanguage('en');
    assert.equal(gameStore.state.settings.language, 'en');
    assert.equal(trText('Montaillou: The Seven Hearths'), 'Montaillou: The Seven Hearths');
  });

  // 26. Multi-window workspace, docking/resizing, non-blocking input & customizable 6-group HUD/notification layout
  check('Multi-window gameplay menus, non-blocking input & 6-group HUD/notification docking persist and reset cleanly', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    gameStore.resetUiWorkspaceLayout();
    assert.deepEqual(gameStore.state.openWindows, []);
    assert.equal(gameStore.isWorldInputBlocked(), false);

    // Open 4 gameplay windows simultaneously without closing one another
    gameStore.openWindow('bag');
    gameStore.openWindow('journal');
    gameStore.openWindow('map');
    gameStore.openWindow('camp');
    assert.deepEqual(gameStore.state.openWindows, ['bag', 'journal', 'map', 'camp']);
    assert.equal(gameStore.state.activeModal, 'camp');
    assert.equal(gameStore.isWorldInputBlocked(), false, 'Open gameplay windows must not block 3D world input');

    // Focus order, single-window close, and top-escape close
    gameStore.focusWindow('journal');
    assert.equal(gameStore.state.activeModal, 'journal');
    assert.equal(gameStore.state.openWindows[gameStore.state.openWindows.length - 1], 'journal');
    gameStore.closeWindow('map');
    assert.deepEqual(gameStore.state.openWindows, ['bag', 'camp', 'journal']);
    assert.equal(gameStore.closeTopEscapeTarget(), true);
    assert.deepEqual(gameStore.state.openWindows, ['bag', 'camp']);
    assert.equal(gameStore.state.activeModal, 'camp');

    // Blocking modal blocks 3D world input and closes back to remaining windows
    gameStore.setModal('blessing');
    assert.equal(gameStore.isWorldInputBlocked(), true);
    gameStore.closeModal();
    assert.equal(gameStore.isWorldInputBlocked(), false);
    assert.equal(gameStore.state.activeModal, 'camp');

    // Window docking, resizing, pinning & collapsing — docking must NEVER change window dimensions
    const allDockSlots = ['center', 'left', 'right', 'top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'float'];
    for (const slot of allDockSlots) {
      const rDef = computeWindowRect('journal', { dock: slot, x: 0.15, y: 0.15, w: 780, h: 600 }, 1440, 900);
      assert.equal(rDef.w, 780, `Docking journal to ${slot} must preserve default width 780, got ${rDef.w}`);
      assert.equal(rDef.h, 600, `Docking journal to ${slot} must preserve default height 600, got ${rDef.h}`);
      const rRes = computeWindowRect('bag', { dock: slot, x: 0.15, y: 0.15, w: 520, h: 440 }, 1440, 900);
      assert.equal(rRes.w, 520, `Docking resized bag to ${slot} must preserve width 520, got ${rRes.w}`);
      assert.equal(rRes.h, 440, `Docking resized bag to ${slot} must preserve height 440, got ${rRes.h}`);
    }
    // Pinning/docking a fresh untouched window via updateWindowLayout must keep its spec size (not 540x480)
    gameStore.updateWindowLayout('settings', { pinned: true });
    assert.equal(gameStore.state.settings.uiLayout.windows.settings?.w, 420);
    assert.equal(gameStore.state.settings.uiLayout.windows.settings?.h, 680);
    gameStore.updateWindowLayout('map', { dock: 'left', w: 420, h: 520, pinned: true, collapsed: false });
    gameStore.updateWindowLayout('bag', { dock: 'float', x: 0.18, y: 0.15, w: 680, h: 480, collapsed: true });
    assert.equal(gameStore.state.settings.uiLayout.windows.map?.dock, 'left');
    assert.equal(gameStore.state.settings.uiLayout.windows.map?.pinned, true);
    assert.equal(gameStore.state.settings.uiLayout.windows.bag?.dock, 'float');
    assert.equal(gameStore.state.settings.uiLayout.windows.bag?.collapsed, true);

    // Dock all 6 HUD groups including notification popups (both perimeter zones and free coordinates)
    gameStore.setHudEditMode(true);
    assert.equal(gameStore.state.hudEditMode, true);
    gameStore.dockHudGroup('region', { zone: 'bottom-center' });
    gameStore.dockHudGroup('quest', { zone: 'left-center' });
    gameStore.dockHudGroup('status', { zone: 'top-left' });
    gameStore.dockHudGroup('party', { zone: 'top-right' });
    gameStore.dockHudGroup('actions', { zone: 'right-center' });
    gameStore.dockHudGroup('notifications', { zone: 'top-center' });
    assert.equal(gameStore.state.settings.uiLayout.hud.region.zone, 'bottom-center');
    assert.equal(gameStore.state.settings.uiLayout.hud.notifications.zone, 'top-center');
    gameStore.dockHudGroup('notifications', { zone: 'free', xPct: 0.72, yPct: 0.18 });
    assert.equal(gameStore.state.settings.uiLayout.hud.notifications.zone, 'free');
    assert.ok(Math.abs((gameStore.state.settings.uiLayout.hud.notifications.xPct ?? 0) - 0.72) < 1e-6);

    // Escape exits HUD edit mode first, and reset restores defaults
    assert.equal(gameStore.closeTopEscapeTarget(), true);
    assert.equal(gameStore.state.hudEditMode, false);
    gameStore.resetUiWorkspaceLayout();
    assert.equal(gameStore.state.settings.uiLayout.hud.region.zone, 'top-left');
    assert.equal(gameStore.state.settings.uiLayout.hud.notifications.zone, 'bottom-center');
    assert.deepEqual(gameStore.state.settings.uiLayout.windows, {});
    gameStore.closeModal();
    assert.deepEqual(gameStore.state.openWindows, []);
  });

  // 27. Journal hides undiscovered quests, recalls relevant NPC testimony (en/enm/oci) & persists player quest notes
  check('Journal hides undiscovered quests, recalls spoken NPC testimony in all languages & persists player Field Notes', () => {
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    const discoveredStart = Object.keys(gameStore.state.questProgress);
    assert.deepEqual(discoveredStart, ['mq_01_mountain_road'], 'New game should only have initial quest discovered');
    const bernardRecalls = questSystem.getQuestRecalls('mq_01_mountain_road');
    assert.equal(bernardRecalls.length, 1, 'Initial quest should recall Father Bernard opening words');
    assert.ok(bernardRecalls[0].speaker.includes('Bernard') && bernardRecalls[0].lines[0].includes('Valfoix'));
    assert.deepEqual(questSystem.getQuestRecalls('mq_02_shepherd_stone'), [], 'Undiscovered quest should have no heard testimony yet');

    // Speaking with Pierre Maury & Beatrice links their conversations to mq_01_mountain_road & mq_02_shepherd_stone with exact chosen replies
    dialogueSystem.openDialogue('dlg_pierre_shepherd');
    questSystem.activateQuest('mq_02_shepherd_stone');
    dialogueSystem.selectChoice(0);
    dialogueSystem.closeDialogue();
    dialogueSystem.openDialogue('dlg_beatrice_herbalist');
    dialogueSystem.selectChoice(0);
    dialogueSystem.closeDialogue();
    const pierreRecalls = questSystem.getQuestRecalls('mq_02_shepherd_stone');
    assert.equal(pierreRecalls.length, 1);
    assert.ok(pierreRecalls[0].lines.length >= 2, 'Multiple visited dialogue nodes should be recalled for Pierre');
    assert.ok(pierreRecalls[0].turns.length >= 2 && Boolean(pierreRecalls[0].turns[0].reply), 'Quest dialogue log must record player chosen reply');
    assert.ok(!pierreRecalls[0].turns.some((t) => t.nodeId === 'n_dogs'), 'Unvisited dialogue branches must not appear in the Journal log');
    const mq01Recalls = questSystem.getQuestRecalls('mq_01_mountain_road');
    assert.ok(mq01Recalls.some((r) => r.dlgId === 'dlg_bernard_act1') && mq01Recalls.some((r) => r.dlgId === 'dlg_pierre_shepherd') && mq01Recalls.some((r) => r.dlgId === 'dlg_beatrice_herbalist'), 'Down the Mountain Road must link Bernard, Pierre, and Beatrice once spoken with');

    // Both NPC lines and player replies localize cleanly into c. 1300 Middle English & Occitan
    const enText = pierreRecalls[0].lines[0], enReply = pierreRecalls[0].turns[0].reply;
    gameStore.setLanguage('enm');
    const enmPierre = questSystem.getQuestRecalls('mq_02_shepherd_stone')[0];
    assert.notEqual(enmPierre.lines[0], enText, 'Recalled NPC testimony must localize in enm');
    assert.notEqual(enmPierre.turns[0].reply, enReply, 'Recalled player reply must localize in enm');
    gameStore.setLanguage('oci');
    const ociPierre = questSystem.getQuestRecalls('mq_02_shepherd_stone')[0];
    assert.notEqual(ociPierre.lines[0], enText, 'Recalled NPC testimony must localize in oci');
    assert.notEqual(ociPierre.turns[0].reply, enReply, 'Recalled player reply must localize in oci');
    gameStore.setLanguage('nl');
    const nlPierre = questSystem.getQuestRecalls('mq_02_shepherd_stone')[0];
    assert.notEqual(nlPierre.lines[0], enText, 'Recalled NPC testimony must localize in nl');
    assert.notEqual(nlPierre.turns[0].reply, enReply, 'Recalled player reply must localize in nl');
    gameStore.setLanguage('en');

    // Bounty board seeds petitioners' pleas so posted contracts have authentic recalled words
    questSystem.collectBountyBoard();
    assert.ok(questSystem.getQuestRecalls('mq_04_weeping_ford').length >= 1, 'Bounty board quest should recall Gaston testimony');
    assert.ok(questSystem.getQuestRecalls('sq_01_herbs_for_winter').length >= 1, 'Bounty board herb quest should recall Beatrice testimony');
    assert.ok(questSystem.getQuestRecalls('sq_02_gastons_cask').length >= 1, 'Bounty board cask quest should recall Gaston testimony');

    // Per-quest player notes & dialogueHistory persist verbatim across save/load and legacy seenDialogueNodes-only migration
    const noteText = 'Meet Pierre sheepfold NW; watch for wolves & silver key';
    gameStore.setQuestNote('mq_02_shepherd_stone', noteText);
    assert.equal(gameStore.state.questNotes.mq_02_shepherd_stone, noteText);
    const json = gameStore.exportSaveJson();
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);
    assert.equal(gameStore.state.questNotes.mq_02_shepherd_stone, undefined);
    assert.equal(gameStore.importSaveJson(json), true);
    assert.equal(gameStore.state.questNotes.mq_02_shepherd_stone, noteText, 'Quest notes must persist across save/import');
    assert.ok((gameStore.state.seenDialogueNodes.dlg_pierre_shepherd?.length ?? 0) >= 2, 'Seen dialogue nodes must persist across save/import');
    assert.ok((gameStore.state.dialogueHistory.dlg_pierre_shepherd?.length ?? 0) >= 2, 'dialogueHistory must persist across save/import');
    const legacyObj = JSON.parse(json); delete legacyObj.dialogueHistory;
    assert.equal(gameStore.importSaveJson(JSON.stringify(legacyObj)), true);
    assert.ok(Boolean(questSystem.getQuestRecalls('mq_02_shepherd_stone')[0]?.turns[0]?.reply), 'Legacy seenDialogueNodes-only save must reconstruct inferred player reply');
  });

  // 28. Enemy Tactical AI Skill Parity (all 16 combat enemies have Free Action + >= 2 active skills + fallback)
  check('All 16 combat enemies have a Signature Free Tactical Ability and >= 2 active skills with valid cooldowns & fallback', () => {
    const combatEnemies = Object.values(ENEMY_REGISTRY).filter((en) => en.asset.startsWith('enemy_'));
    assert.equal(combatEnemies.length, 16, `Expected 16 combat enemies in ENEMY_REGISTRY, got ${combatEnemies.length}`);
    for (const en of combatEnemies) {
      assert.ok(en.freeAbility && en.freeAbility.freeAction === true, `${en.asset} must have a freeAbility with freeAction: true`);
      assert.ok(en.freeAbility.range >= 1.5 && en.freeAbility.cooldown >= 1, `${en.asset}.freeAbility must have valid range & cooldown`);
      assert.ok(Array.isArray(en.abilities) && en.abilities.length >= 2, `${en.asset} must have >= 2 active abilities`);
      assert.ok(en.abilities.some((a) => a.cooldown === 0), `${en.asset} must have at least one 0-cooldown basic attack`);
      assert.ok(en.abilities.some((a) => a.cooldown > 0), `${en.asset} must have at least one special cooldown skill`);
      for (const ab of [en.freeAbility, ...en.abilities]) {
        assert.ok(ab.id && ab.name && ab.icon && ab.description, `${en.asset}.${ab.id} missing metadata`);
        assert.ok(ab.range >= 1.4 && ab.damageMin >= 0 && ab.damageMax >= ab.damageMin, `${en.asset}.${ab.id} invalid range/damage`);
      }
      assert.deepEqual(getEnemyAbilities(en), en.abilities);
    }
    const fallback = getEnemyAbilities(ENEMY_REGISTRY.animal_pasture_cow);
    assert.equal(fallback.length, 1);
    assert.equal(fallback[0].cooldown, 0);
    assert.ok(fallback[0].damageMin === ENEMY_REGISTRY.animal_pasture_cow.damageMin);
  });

  // 29. All 11 equippable armors (male & female) have zero coplanar Z-fighting on sleeves/bracers/cuffs
  check('All 11 hero armors (male & female) have zero coplanar Z-fighting across forearm sleeves, bracers & rerebraces', () => {
    const charJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'chars/chars.json'), 'utf8'));
    const charBinBuf = fs.readFileSync(path.join(ROOT, 'chars/chars.bin'));
    const charBin = charBinBuf.buffer.slice(charBinBuf.byteOffset, charBinBuf.byteOffset + charBinBuf.byteLength);
    const TYPED = { float32: Float32Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, int8: Int8Array, int16: Int16Array };
    const humanMeshes = {};
    for (const [name, e] of Object.entries(charJson.meshes)) {
      const out = { count: e.count };
      for (const k in e) if (k !== 'count') out[k] = new TYPED[e[k][2]](charBin, e[k][0], e[k][1]);
      humanMeshes[name] = out;
    }
    const bundle = { humanMeshes, jointsF: charJson.jointsF || null, neckCache: {}, bodyCache: {}, foeMeshes: {}, foeBones: {}, foeTex: {}, foeInfo: {} };
    const proj2D = (p, ax) => (ax === 0 ? [p[1], p[2]] : ax === 1 ? [p[0], p[2]] : [p[0], p[1]]);
    const clipPoly = (poly, a, b) => {
      const out = [], ex = b[0] - a[0], ey = b[1] - a[1];
      const inside = (p) => ex * (p[1] - a[1]) - ey * (p[0] - a[0]) >= -1e-7;
      for (let i = 0; i < poly.length; i++) {
        const s = poly[i], e = poly[(i + 1) % poly.length], si = inside(s), ei = inside(e);
        if (si && ei) out.push(e);
        else if (si !== ei) {
          const dx = e[0] - s[0], dy = e[1] - s[1], den = ex * dy - ey * dx;
          if (Math.abs(den) > 1e-10) { const t = (ex * (a[1] - s[1]) - ey * (a[0] - s[0])) / den; out.push([s[0] + t * dx, s[1] + t * dy]); }
          if (ei) out.push(e);
        }
      }
      return out;
    };
    const overlapArea = (A, B) => {
      const anx = Math.abs(A.n[0]), any = Math.abs(A.n[1]), anz = Math.abs(A.n[2]);
      const ax = anx >= any && anx >= anz ? 0 : any >= anz ? 1 : 2;
      let p1 = [proj2D(A.a, ax), proj2D(A.b, ax), proj2D(A.c, ax)];
      let p2 = [proj2D(B.a, ax), proj2D(B.b, ax), proj2D(B.c, ax)];
      const sa = (p) => (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
      if (sa(p1) < 0) p1 = [p1[0], p1[2], p1[1]];
      if (sa(p2) < 0) p2 = [p2[0], p2[2], p2[1]];
      let poly = p1;
      for (let i = 0; i < 3; i++) { poly = clipPoly(poly, p2[i], p2[(i + 1) % 3]); if (poly.length < 3) return 0; }
      let a = 0;
      for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
      return Math.abs(a) * 0.5;
    };
    const armBones = new Set([BI.lUA, BI.rUA, BI.lFA, BI.rFA]);
    const armorSlots = new Set(['head', 'torso', 'cloak', 'gloves', 'legs', 'boots']);
    const armors = Object.values(ITEM_REGISTRY).filter((it) => armorSlots.has(it.slot));
    assert.equal(armors.length, 66, `Expected 66 modular armor items (11 sets x 6 slots), got ${armors.length}`);
    const setsById = {};
    for (const a of armors) (setsById[a.setId] ??= {})[a.slot] = a.id;
    assert.equal(Object.keys(setsById).length, 11, 'Expected 11 complete armor sets');
    const outfitsToCheck = [
      ...Object.entries(setsById).map(([sid, m]) => ({ label: `set:${sid}`, hero: { headId: m.head, torsoId: m.torso, cloakId: m.cloak, glovesId: m.gloves, legsId: m.legs, bootsId: m.boots } })),
      { label: 'mix:sentinel_torso+shadow_gloves', hero: { headId: 'arm_valfoix_helm', torsoId: 'arm_sentinel_plate', cloakId: 'arm_wolf_cloak', glovesId: 'arm_shadow_gloves', legsId: 'arm_fluted_legs', bootsId: 'arm_bearhide_boots' } },
      { label: 'mix:sentinel_torso+wrap_cloak', hero: { headId: 'arm_sentinel_helm', torsoId: 'arm_sentinel_plate', cloakId: 'arm_shadow_cloak', glovesId: 'arm_wolf_gloves', legsId: 'arm_abbey_legs', bootsId: 'arm_indigo_boots' } },
      { label: 'mix:indigo_robe+sentinel_gloves', hero: { headId: 'arm_silverweave_head', torsoId: 'arm_indigo_robe', cloakId: 'arm_yellow_cross_mantle', glovesId: 'arm_sentinel_gloves', legsId: 'arm_sentinel_legs', bootsId: 'arm_fluted_boots' } },
      { label: 'mix:shepherd_gamb+fluted_gloves', hero: { headId: 'arm_shepherd_hood', torsoId: 'arm_shepherd_wool_mail', cloakId: 'arm_silverweave_cloak', glovesId: 'arm_fluted_gloves', legsId: 'arm_valfoix_legs', bootsId: 'arm_shadow_boots' } },
      { label: 'mix:unequipped_all', hero: { headId: '', torsoId: '', cloakId: '', glovesId: '', legsId: '', bootsId: '' } },
    ];
    // Also verify legacy armorId save migration expands cleanly onto all 6 slots
    const legacySave = JSON.stringify({
      party: [{ ...gameStore.state.party[0], armorId: 'arm_valfoix_brigandine', headId: undefined, torsoId: undefined, cloakId: undefined, glovesId: undefined, legsId: undefined, bootsId: undefined }],
    });
    const parsedLegacy = JSON.parse(legacySave);
    for (const k of ['headId', 'torsoId', 'cloakId', 'glovesId', 'legsId', 'bootsId']) delete parsedLegacy.party[0][k];
    assert.equal(gameStore.importSaveJson(JSON.stringify(parsedLegacy)), true);
    assert.equal(gameStore.state.party[0].torsoId, 'arm_valfoix_brigandine');
    assert.equal(gameStore.state.party[0].headId, 'arm_valfoix_helm');
    assert.equal(gameStore.state.party[0].glovesId, 'arm_valfoix_gloves');
    assert.equal(gameStore.state.party[0].legsId, 'arm_valfoix_legs');
    assert.equal(gameStore.state.party[0].bootsId, 'arm_valfoix_boots');
    assert.equal(gameStore.state.party[0].cloakId, 'arm_valfoix_cloak');
    for (const cls of ['knight', 'rogue']) {
      for (const entry of outfitsToCheck) {
        const preset = resolveHeroPreset(cls, entry.hero);
        const body = buildMorphedBody(bundle, preset.look);
        const bm = preset.look.sex === 'f' ? femaleHeightMap(bundle) : maleHeightMap();
        const cBody = bm ? { ...body, pos: body.canonPos || mapY(body.pos, bm.toM) } : body;
        const out = buildOutfitPieces(cBody, 0.21, 0.10, preset.look, preset.eq, 17);
        const armTris = [];
        for (const p of out.parts) {
          for (let t = 0; t < p.index.length / 3; t++) {
            const i0 = p.index[t * 3], i1 = p.index[t * 3 + 1], i2 = p.index[t * 3 + 2];
            if (!armBones.has(p.si[i0 * 4]) && !armBones.has(p.si[i1 * 4]) && !armBones.has(p.si[i2 * 4])) continue;
            const ax = p.pos[i0 * 3], ay = p.pos[i0 * 3 + 1], az = p.pos[i0 * 3 + 2];
            const bx = p.pos[i1 * 3], by = p.pos[i1 * 3 + 1], bz = p.pos[i1 * 3 + 2];
            const cx = p.pos[i2 * 3], cy = p.pos[i2 * 3 + 1], cz = p.pos[i2 * 3 + 2];
            const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
            if (my < 0.95 || my > 1.48) continue;
            let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
            let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
            let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
            const l = Math.hypot(nx, ny, nz); if (l < 1e-8) continue;
            nx /= l; ny /= l; nz /= l;
            armTris.push({
              r: Math.round(p.reg[i0]), a: [ax, ay, az], b: [bx, by, bz], c: [cx, cy, cz], n: [nx, ny, nz], cen: [mx, my, mz],
              min: [Math.min(ax, bx, cx), Math.min(ay, by, cy), Math.min(az, bz, cz)],
              max: [Math.max(ax, bx, cx), Math.max(ay, by, cy), Math.max(az, bz, cz)],
            });
          }
        }
        let zf = 0;
        for (let i = 0; i < armTris.length; i++) {
          const A = armTris[i];
          for (let j = i + 1; j < armTris.length; j++) {
            const B = armTris[j];
            if (A.r === B.r) continue;
            if (A.max[0] + 0.004 < B.min[0] || B.max[0] + 0.004 < A.min[0]) continue;
            if (A.max[1] + 0.004 < B.min[1] || B.max[1] + 0.004 < A.min[1]) continue;
            if (A.max[2] + 0.004 < B.min[2] || B.max[2] + 0.004 < A.min[2]) continue;
            const dot = A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2];
            if (dot < 0.97) continue;
            const distA = Math.abs((B.cen[0] - A.cen[0]) * A.n[0] + (B.cen[1] - A.cen[1]) * A.n[1] + (B.cen[2] - A.cen[2]) * A.n[2]);
            const distB = Math.abs((A.cen[0] - B.cen[0]) * B.n[0] + (A.cen[1] - B.cen[1]) * B.n[1] + (A.cen[2] - B.cen[2]) * B.n[2]);
            if (Math.max(distA, distB) >= 0.0035) continue;
            if (overlapArea(A, B) > 0.00003) zf++;
          }
        }
        assert.equal(zf, 0, `${cls}/${entry.label} has ${zf} coplanar Z-fighting arm triangle pairs`);
      }
    }
    const loc = JSON.parse(fs.readFileSync(path.join(ROOT, 'story/locales_data.json'), 'utf8'));
    for (const a of armors) {
      for (const lg of ['enm', 'oci', 'nl']) {
        assert.ok(loc[lg].exact[a.name], `Missing ${lg} translation for item name: ${a.name}`);
        assert.ok(loc[lg].exact[a.description], `Missing ${lg} translation for item desc: ${a.description}`);
      }
    }
  });

  // 30. All 16 Interactive World & Interior POIs & 8 Approved Phase 2 RPG Mechanics
  check('All 16 interactive POIs, workstation crafting perks, reactive cordons, Ostal Trust, two-way tunnels, Fadas Grace & c.1300 translations work end-to-end', () => {
    const metas = Object.values(POI_META);
    assert.equal(metas.length, 16, `Expected 16 POI_META entries, got ${metas.length}`);
    assert.equal(metas.filter((m) => m.mode === 'card').length, 8, 'Expected 8 diegetic POI station cards');
    assert.equal(metas.filter((m) => m.mode === 'vignette').length, 8, 'Expected 8 branching POI dialogue vignettes');
    assert.equal(CRAFT_RECIPES.length, 29, `Expected 29 recipes (21 + 8 signature POI recipes), got ${CRAFT_RECIPES.length}`);
    const newItemIds = [
      'mat_black_pine_charcoal', 'mat_aragon_rock_salt', 'mat_pyrenean_beeswax', 'mat_fadas_spring_moss',
      'con_beeswax_votive', 'con_salted_transhumance_ration', 'con_honeyed_hearth_cake', 'con_fadas_dew_draught',
      'thr_poacher_snare', 'qst_smuggler_seal_ring', 'ring_parfait_consolamentum',
    ];
    for (const id of newItemIds) assert.ok(ITEM_REGISTRY[id], `Missing POI item ${id}`);
    assert.equal(ITEM_REGISTRY.thr_poacher_snare.throwKind, 'snare');

    const worldData = JSON.parse(fs.readFileSync(path.join(ROOT, 'world/world_data.json'), 'utf8'));
    const storyData = JSON.parse(fs.readFileSync(path.join(ROOT, 'story/story_data.json'), 'utf8'));
    const loc = JSON.parse(fs.readFileSync(path.join(ROOT, 'story/locales_data.json'), 'utf8'));
    dialogueSystem.init(storyData);
    gameStore.resetNewGame(['knight', 'mage', 'ranger']);

    // Workstation bonus: 0g fee, +50% XP, +1 bonus yield on non-equipment
    gameStore.addItem('mat_pyrenean_beeswax', 1);
    const goldBefore = gameStore.state.gold;
    gameStore.openCraftStation('herbalism', 'Montaillou Colombier & Apiary', 'overworld:test_apiary');
    assert.equal(gameStore.craftProfessionRecipe('rec_beeswax_votive'), true);
    assert.equal(gameStore.state.gold, goldBefore, 'Matching world workstation must waive gold fee');
    assert.equal(gameStore.getItemQty('con_beeswax_votive'), 3, 'Matching workstation must grant +1 bonus yield (2 -> 3)');
    assert.equal(gameStore.state.professions.herbalism.xp, 42, 'Matching workstation must grant +50% XP (28 -> 42)');

    // #3 Fadas' Grace (+1 Move until next Camp rest)
    const baseMove = gameStore.state.party[0].moveRange;
    gameStore.openPoi({ poiKey: 'overworld:test_dolmen', asset: 'poi_fairy_moss_dolmen', label: 'Font de las Fadas Dolmen', region: 'river_shrine', zone: 'overworld', instanceIndex: 0, x: 10, baseY: 0, z: 10, yaw: 0 });
    assert.equal(gameStore.runPoiAction('ribbon'), true);
    assert.equal(gameStore.state.fadasGraceActive, true);
    assert.equal(gameStore.state.party[0].moveRange, baseMove + 1);
    gameStore.restAtCamp();
    assert.equal(gameStore.state.fadasGraceActive, false);
    assert.equal(gameStore.state.party[0].moveRange, baseMove);

    // #6 Wayside Oratoire votive (-14% Suspicion) & #12 Colombier pigeon (-15% Suspicion)
    gameStore.state.inquisitionSuspicion = 60;
    gameStore.openPoi({ poiKey: 'overworld:test_oratoire', asset: 'poi_wayside_oratoire', label: 'Prades Pilgrim Oratoire', region: 'prades_village', zone: 'overworld', instanceIndex: 0, x: 10, baseY: 0, z: 10, yaw: 0 });
    assert.equal(gameStore.runPoiAction('votive'), true);
    assert.equal(gameStore.state.inquisitionSuspicion, 46);
    gameStore.openPoi({ poiKey: 'overworld:test_colombier', asset: 'poi_colombier_apiary', label: 'Montaillou Colombier & Apiary', region: 'montaillou', zone: 'overworld', instanceIndex: 0, x: 10, baseY: 0, z: 10, yaw: 0 });
    assert.equal(gameStore.runPoiAction('pigeon'), true);
    assert.equal(gameStore.state.inquisitionSuspicion, 31);

    // #13 Foganha Hearth 3-tier Ostal Trust unlocks
    gameStore.state.ostalTrust.lizier = 20;
    const fogPoi = { poiKey: 'int_bldg_1:test_foganha', asset: 'poi_foganha_hearth', label: 'Lizier Ostal — Foganha Hearth', region: 'montaillou', zone: 'int_bldg_1', instanceIndex: 0, x: 4, baseY: 0, z: 4, yaw: 0 };
    assert.equal(getPoiCardActions(gameStore, fogPoi).find((a) => a.id === 'warmth')?.disabled, true);
    gameStore.state.ostalTrust.lizier = 55;
    gameStore.openPoi(fogPoi);
    assert.equal(gameStore.runPoiAction('supper'), true);
    assert.equal(gameStore.state.party[0].wellFed, true);

    // Verify all 16 POIs are currently unplaced in overworld & interiors (models & systems kept dormant)
    const placedOwPois = worldData.zones.overworld.instances.filter((i) => i.asset.startsWith('poi_'));
    assert.equal(placedOwPois.length, 0, `Expected 0 placed overworld POIs, found ${placedOwPois.length}`);
    let placedIntPois = 0;
    for (let idx = 0; idx < worldData.zones.overworld.instances.length; idx++) {
      const inst = worldData.zones.overworld.instances[idx];
      if (!isEnterableBuildingAsset(inst.asset)) continue;
      const iz = buildInteriorZoneData(getInteriorIdForBuilding(idx), worldData);
      if (iz) placedIntPois += iz.instances.filter((i) => i.asset.startsWith('poi_')).length;
    }
    assert.equal(placedIntPois, 0, `Expected 0 placed interior POIs, found ${placedIntPois}`);

    // #15 Dormant Two-Way Smuggler Tunnels still resolve cleanly against synthetic ravine hatches across Valfoix, Montaillou & Camurac
    for (const [region, hatchLbl, indoorLbl] of [
      ['valfoix', 'Valfoix Ravine Smuggler Hatch', 'Valfoix Tavern Smuggler Trapdoor'],
      ['montaillou', 'Montaillou Ravine Smuggler Hatch', 'Montaillou Ostal Smuggler Trapdoor'],
      ['camurac_frontier', 'Camurac Frontier Smuggler Hatch', 'Camurac Post Smuggler Trapdoor'],
    ]) {
      const mockWorldWithHatch = {
        ...worldData,
        zones: {
          ...worldData.zones,
          overworld: {
            ...worldData.zones.overworld,
            instances: [
              ...worldData.zones.overworld.instances,
              { asset: 'poi_smuggler_cellar', x: 100, y: 10, z: 100, yaw: 0, region, label: hatchLbl },
            ],
          },
        },
      };
      const toIndoor = resolveSmugglerTunnelDestination({ poiKey: `ow:${region}`, asset: 'poi_smuggler_cellar', label: hatchLbl, region, zone: 'overworld', instanceIndex: 0, x: 0, baseY: 0, z: 0, yaw: 0 }, mockWorldWithHatch);
      assert.ok(toIndoor && toIndoor.zone.startsWith('int_bldg_'), `Expected exterior ${region} hatch to link to an interior zone`);
      const toOutdoor = resolveSmugglerTunnelDestination({ poiKey: `in:${region}`, asset: 'poi_smuggler_cellar', label: indoorLbl, region, zone: toIndoor.zone, instanceIndex: 0, x: 4, baseY: 0, z: 4, yaw: 0 }, mockWorldWithHatch);
      assert.ok(toOutdoor && toOutdoor.zone === 'overworld', `Expected interior ${region} trapdoor to link back to overworld ravine hatch`);
    }

    // #4 Deadfall snare salvage + hound trust, #5 Cordon pass, #7 Seal-Ring turn-in, #16 Sacristy register edit
    dialogueSystem.openPoiVignette('dlg_poi_04_deadfall', { poiKey: 'ow:deadfall_1', asset: 'poi_poacher_deadfall', label: 'High-Pass Poacher Deadfall', region: 'shepherd_passes', zone: 'overworld', instanceIndex: 0, x: 10, baseY: 0, z: 10, yaw: 0 });
    dialogueSystem.selectChoice(0); dialogueSystem.selectChoice(0);
    assert.equal(gameStore.getItemQty('thr_poacher_snare'), 2);
    const mauryPre = gameStore.state.ostalTrust.maury;
    dialogueSystem.openPoiVignette('dlg_poi_04_deadfall', { poiKey: 'ow:deadfall_1', asset: 'poi_poacher_deadfall', label: 'High-Pass Poacher Deadfall', region: 'shepherd_passes', zone: 'overworld', instanceIndex: 0, x: 10, baseY: 0, z: 10, yaw: 0 });
    dialogueSystem.selectChoice(1); dialogueSystem.selectChoice(0);
    assert.equal(gameStore.state.ostalTrust.maury, mauryPre + 15);
    dialogueSystem.openPoiVignette('dlg_poi_05_cordon', { poiKey: 'ow:cordon_1', asset: 'poi_inquisition_cordon', label: 'Valfoix East Road-Cordon', region: 'valfoix', zone: 'overworld', instanceIndex: 0, x: 10, baseY: 0, z: 10, yaw: 0 });
    dialogueSystem.selectChoice(0); dialogueSystem.selectChoice(0);
    assert.ok(gameStore.state.clearedCordonKeys.includes('ow:cordon_1'));
    dialogueSystem.openPoiVignette('dlg_poi_07_cart', { poiKey: 'ow:cart_1', asset: 'poi_smuggler_cart', label: 'Camurac Overturned Salt Cart', region: 'camurac_frontier', zone: 'overworld', instanceIndex: 0, x: 10, baseY: 0, z: 10, yaw: 0 });
    dialogueSystem.selectChoice(0); dialogueSystem.selectChoice(0);
    assert.equal(gameStore.getItemQty('qst_smuggler_seal_ring'), 1);
    const mauryPreTurnIn = gameStore.state.ostalTrust.maury;
    dialogueSystem.openDialogue('dlg_pierre_shepherd');
    assert.equal(gameStore.getItemQty('qst_smuggler_seal_ring'), 0);
    assert.equal(gameStore.state.ostalTrust.maury, mauryPreTurnIn + 18);
    dialogueSystem.closeDialogue();
    gameStore.state.inquisitionSuspicion = 40;
    dialogueSystem.openPoiVignette('dlg_poi_16_sacristy', { poiKey: 'int:sac_1', asset: 'poi_sacristy_burial_slab', label: 'Sacristy Ledger & Burial Slab', region: 'montaillou', zone: 'int_bldg_2', instanceIndex: 0, x: 4, baseY: 0, z: 4, yaw: 0 });
    dialogueSystem.selectChoice(0); dialogueSystem.selectChoice(0);
    assert.equal(gameStore.state.inquisitionSuspicion, 25);

    // 100% c.1300 enm, oci & Modern Dutch nl coverage for all 8 dlg_poi_* vignettes and 11 new items
    for (const lg of ['enm', 'oci', 'nl']) {
      for (const id of newItemIds) {
        const it = ITEM_REGISTRY[id];
        assert.ok(loc[lg].exact[it.name], `Missing ${lg} item name: ${it.name}`);
        assert.ok(loc[lg].exact[it.description], `Missing ${lg} item desc: ${it.description}`);
      }
      for (const m of metas.filter((x) => x.dialogueId)) {
        assert.ok(loc[lg].dialogues[m.dialogueId], `Missing ${lg} POI dialogue: ${m.dialogueId}`);
      }
    }
  });

  console.log(`  Summary: ${passed} systems & data regression tests passed.`);
} finally {
  if (fs.existsSync(tmpBundle)) fs.unlinkSync(tmpBundle);
}
