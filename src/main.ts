import './styles/themes.css';
import './styles/app.css';
import { preloadCharacterAssets } from './char/charAssets';
import { getActiveQuadrupedWalkCycle, QUADRUPED_WALK_CYCLES, setActiveQuadrupedWalkCycle } from './char/characterActor';
import { getCachedGameData, loadAllGameData } from './core/dataLoader';
import { eventBus } from './core/eventBus';
import { gameStore } from './core/gameState';
import type { GameLanguage, RockVisualStyle, TreeStylePreset, WaterStylePreset } from './core/types';
import { getRegionConfig } from './data/regions';
import { POI_META } from './data/poiMechanics';
import { CharacterAnimator, characterAnimator } from './engine/CharacterAnimator';
import { CombatController } from './engine/CombatController';
import { ExplorationController } from './engine/ExplorationController';
import { heroEquipmentVisuals } from './engine/HeroEquipmentVisuals';
import { livingWorld } from './engine/LivingWorldSystem';
import { getZoneHeight } from './engine/Pathfinding';
import { ROCK_STYLE_MAP } from './engine/ProceduralCliffBuilder';
import { SceneManager } from './engine/SceneManager';
import { TREE_PRESET_MAP } from './engine/TreeTextureStyles';
import { WATER_PRESET_MAP } from './engine/WaterStyles';
import { WorldStreamer, type PickedWorldEntity } from './engine/WorldStreamer';
import { audioSystem } from './systems/AudioSystem';
import { dialogueSystem } from './systems/DialogueSystem';
import { questSystem } from './systems/QuestSystem';
import { UIManager } from './ui/UIManager';
void CharacterAnimator;
const PICKUP_ICONS = { book: '📖', ore: '⛏️', herb: '🌿', fleece: '🐑', cask: '🛢️', bounty: '📋', brazier: '🔥', loot: '🔍', inspect: '🕯️' } as const;
function formatHoverTooltip(pick: PickedWorldEntity, streamer: WorldStreamer): string | null {
  const activeZoneId = streamer.activeZone?.id;
  if (pick.kind === 'hero' && pick.heroIndex !== undefined) {
    const h = gameStore.state.party[pick.heroIndex];
    const isSel = gameStore.state.mode === 'combat' ? gameStore.state.combat?.activeHeroIndex === pick.heroIndex : gameStore.state.selectedHeroIndex === pick.heroIndex;
    const isSat = gameStore.state.mode === 'exploration' && Boolean(streamer.getHeroSeat(pick.heroIndex));
    return h ? `🛡️ ${h.name}${isSat ? (isSel ? ' (Sitting — Click to Stand)' : ' (Sitting — Click to Select)') : (isSel ? ' (Selected)' : ' — Click to Select')}` : null;
  }
  if (pick.kind === 'bench' && pick.bench) {
    const selIdx = gameStore.state.selectedHeroIndex, selHero = gameStore.state.party[selIdx];
    const satHere = streamer.getHeroSeat(selIdx)?.seatKey === pick.bench.seatKey;
    return satHere ? `🪑 ${pick.bench.label} (Sitting — Click to Stand)` : `🪑 ${pick.bench.label} (${selHero?.name ?? 'Hero'} — Click to Sit)`;
  }
  if (pick.kind === 'well' && pick.well) return `🪣 ${pick.well.label} — Click to Drink / Interact`;
  if (pick.kind === 'stall' && pick.stall) return `🛒 ${pick.stall.label} — Click to Browse Wares`;
  if (pick.kind === 'signpost' && pick.signpost) return `🪧 ${pick.signpost.label} — Click to Chart Routes / Fast Travel`;
  if (pick.kind === 'poi' && pick.poi) { const m = POI_META[pick.poi.asset]; return `${m?.icon ?? '✨'} ${pick.poi.label} — Click to ${m?.mode === 'vignette' ? 'Investigate' : 'Use Station'}`; }
  if (pick.kind === 'pickup' && pick.pickup) {
    const pk = pick.pickup, done = (activeZoneId ? gameStore.state.collectedPickupKeys.includes(`${activeZoneId}:${pk.id}`) : false) || Boolean(pk.bookId && gameStore.state.unlockedBooks.includes(pk.bookId));
    if (pk.kind === 'book') return done ? `📖 ${pk.label} (Read — Click to Open in Journal)` : `📖 ${pk.label} — Click to Take Book`;
    if (pk.kind === 'loot') {
      const rem = activeZoneId ? Boolean(gameStore.state.lootContainers[`pickup:${activeZoneId}:${pk.id}`]) : false;
      return done ? `🔍 ${pk.label} (Searched — Click to Inspect)` : rem ? `🔍 ${pk.label} (Items Remaining — Click to Loot)` : `🔍 ${pk.label} — Click to Search`;
    }
    if (pk.kind === 'inspect') return `🕯️ ${pk.label} — Click to Inspect`;
    if (pk.kind === 'bounty') return `📋 ${pk.label} — Click to Read Bounties`;
    return `${PICKUP_ICONS[pk.kind]} ${pk.label} — Click to Interact`;
  }
  if (pick.kind === 'npc' && pick.instance) return `💬 ${pick.instance.label || 'Villager'} — Click to Speak`;
  if (pick.kind === 'enemy' && pick.instance) return `⚔️ ${pick.instance.label || 'Hostile'} — Click to Engage`;
  if (pick.kind === 'wildlife' && pick.instance) return `⚔️ ${pick.instance.label || 'Wildlife'} — Click to Attack`;
  if (pick.kind === 'hearth' && pick.hearthNumber) {
    const clean = gameStore.state.cleansedHearths.includes(pick.hearthNumber);
    return `🔥 Hearth-Stone #${pick.hearthNumber} (${clean ? 'Cleansed' : 'Click to Cleanse'})`;
  }
  if (pick.kind === 'chest' && pick.instance) {
    const ck = activeZoneId && pick.instanceIndex !== undefined ? `${activeZoneId}:${pick.instanceIndex}` : '';
    const empty = Boolean(ck && gameStore.state.openedChestKeys.includes(ck));
    const rem = Boolean(ck && gameStore.state.lootContainers[`chest:${ck}`]);
    return `📦 ${pick.instance.label || 'Strongbox'}${empty ? ' (Empty)' : rem ? ' (Items Remaining — Click to Loot)' : ' — Click to Loot'}`;
  }
  if (pick.kind === 'portal' && pick.instance) {
    if (pick.instance.label === 'Collapsed Château Masonry') return '🪨 Collapsed Château Masonry — Click to Inspect';
    return pick.portalTargetZone === 'overworld'
      ? `🚪 ${pick.instance.label || 'Exit Outside'} — Click to Exit`
      : `🚪 ${pick.instance.label || 'Building'} — Click to Enter`;
  }
  return null;
}
async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;
  uiRoot.innerHTML = `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0d0c12;color:#f5efe6;pointer-events:auto"><div class="panel" style="padding:20px 26px;text-align:center"><div class="font-display" style="font-size:20px;color:#f59e0b">Montaillou: The Seven Hearths</div><div style="font-size:13px;color:#c9bfb0;margin-top:6px">Loading Pyrenean world, lore & soundtrack…</div></div></div>`;
  const [data] = await Promise.all([loadAllGameData(), preloadCharacterAssets()]);
  const montCfg = getRegionConfig('montaillou');
  const startOffsets: Array<[number, number]> = [[0, 0], [-1, 1], [1, 1]];
  gameStore.state.worldSeed = data.world.seed ?? gameStore.state.worldSeed;
  gameStore.state.party.forEach((h, i) => { h.gridX = Math.round(montCfg.spawnX) + (startOffsets[i]?.[0] ?? 0); h.gridZ = Math.round(montCfg.spawnZ) + (startOffsets[i]?.[1] ?? 0); });
  audioSystem.init(data.soundtrack);
  dialogueSystem.init(data.story);
  questSystem.init(data.story);
  let lastHoverMs = 0, lastMouseX = 0, lastMouseY = 0, hasPointer = false, lastNdcX = 0, lastNdcY = 0, hoverDirty = false;
  let lastCamX = NaN, lastCamY = NaN, lastCamZ = NaN, lastCamQx = NaN, lastCamQy = NaN;
  canvas.addEventListener('pointermove', (e) => { lastMouseX = e.clientX; lastMouseY = e.clientY; });
  const sceneMgr = new SceneManager(canvas);
  sceneMgr.focusPoint(montCfg.spawnX, getZoneHeight(data.world.zones.overworld, montCfg.spawnX, montCfg.spawnZ) + 0.9, montCfg.spawnZ, true);
  const streamer = new WorldStreamer(sceneMgr.scene); streamer.worldData = data.world;
  const explorationCtrl = new ExplorationController(sceneMgr, streamer), combatCtrl = new CombatController(sceneMgr, streamer);
  let worldInited = false;
  const ensureWorldInit = () => { if (worldInited) return; worldInited = true; streamer.init(getCachedGameData()?.world ?? data.world); };
  eventBus.on('zone:changed', () => ensureWorldInit());
  sceneMgr.onTapWorld = (ndcX, ndcY) => {
    if (!worldInited || gameStore.isWorldInputBlocked()) return;
    const pick = streamer.pickAtNDC(ndcX, ndcY, sceneMgr.camera); if (!pick) return;
    if (gameStore.state.mode === 'dialogue') {
      const prevNpcIdx = livingWorld.getDialogueNpc(); dialogueSystem.closeDialogue();
      if ((gameStore.state.mode as string) === 'exploration' && !(pick.kind === 'npc' && pick.instanceIndex !== undefined && pick.instanceIndex === prevNpcIdx)) explorationCtrl.handleWorldPick(pick);
      return;
    }
    if (gameStore.state.mode === 'exploration') explorationCtrl.handleWorldPick(pick); else if (gameStore.state.mode === 'combat') combatCtrl.handleWorldPick(pick);
  };
  uiRoot.innerHTML = ''; const uiMgr = new UIManager(uiRoot, combatCtrl, explorationCtrl, streamer, sceneMgr);
  const clearHover = (resetPointer = false) => { if (resetPointer) hasPointer = false; streamer.clearHoverHighlight(); combatCtrl.clearHoverPreview(); canvas.style.cursor = 'default'; uiMgr.setHoverTooltip(null, 0, 0); };
  const runHoverPick = (ndcX: number, ndcY: number) => {
    if (!worldInited || gameStore.isWorldInputBlocked()) { clearHover(); return; }
    const pick = streamer.pickAtNDC(ndcX, ndcY, sceneMgr.camera);
    if (gameStore.state.mode === 'combat') combatCtrl.handleWorldHover(pick); else combatCtrl.clearHoverPreview();
    if (pick) { streamer.setHoverPick(pick); canvas.style.cursor = pick.kind === 'ground' ? 'default' : 'pointer'; uiMgr.setHoverTooltip(formatHoverTooltip(pick, streamer), lastMouseX, lastMouseY); } else clearHover();
  };
  eventBus.on('zone:changed', () => clearHover()); eventBus.on('combat:start', () => clearHover());
  sceneMgr.onHoverWorld = (ndcX, ndcY) => { hasPointer = true; lastNdcX = ndcX; lastNdcY = ndcY; hoverDirty = true; const now = performance.now(); if (now - lastHoverMs < 40) return; hoverDirty = false; lastHoverMs = now; runHoverPick(ndcX, ndcY); };
  canvas.addEventListener('pointerleave', () => clearHover(true));
  (window as unknown as Record<string, unknown>).__MONT_GAME__ = {
    store: gameStore, eventBus, audioSystem, dialogueSystem, questSystem,
    streamer, sceneMgr, explorationCtrl, combatCtrl, uiMgr, livingWorld, characterAnimator,
    animalWalkCycles: QUADRUPED_WALK_CYCLES, getAnimalWalkCycle: getActiveQuadrupedWalkCycle, setAnimalWalkCycle: setActiveQuadrupedWalkCycle,
    waterPresets: WATER_PRESET_MAP, getWaterPreset: () => gameStore.state.settings.waterPreset, setWaterPreset: (id: WaterStylePreset) => gameStore.selectWaterPreset(id),
    rockStyles: ROCK_STYLE_MAP, getRockStyle: () => gameStore.state.settings.rockStyle, setRockStyle: (id: RockVisualStyle) => gameStore.selectRockStyle(id),
    treePresets: TREE_PRESET_MAP, getTreePreset: () => gameStore.state.settings.treePreset, setTreePreset: (id: TreeStylePreset) => gameStore.selectTreePreset(id),
    getLanguage: () => gameStore.state.settings.language, setLanguage: (id: GameLanguage) => gameStore.setLanguage(id),
  };
  let lastNow = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(sceneMgr.isSoftwareGl ? 0.15 : 0.05, (now - lastNow) / 1000), timeSec = now * 0.001; lastNow = now;
    if (gameStore.state.mode === 'party_select') sceneMgr.camState.desiredYaw += dt * 0.06;
    explorationCtrl.update(dt, timeSec); combatCtrl.update(dt, timeSec);
    livingWorld.update(dt, timeSec, sceneMgr.camState.target.x, sceneMgr.camState.target.z); streamer.syncPartyPositions(timeSec);
    characterAnimator.update(dt, sceneMgr.camState.target.x, sceneMgr.camState.target.z, timeSec, (x, z) => (streamer.activeZone ? getZoneHeight(streamer.activeZone, x, z) : 0), sceneMgr.camState.dist);
    heroEquipmentVisuals.update(timeSec); streamer.updateStreaming(sceneMgr.camState.target.x, sceneMgr.camState.target.z, now, 28, undefined, sceneMgr.camState.dist);
    sceneMgr.updateCamera(dt); streamer.cullSceneToCamera(sceneMgr.camera, sceneMgr.getSunDirection(), timeSec);
    const cp = sceneMgr.camera.position, cq = sceneMgr.camera.quaternion;
    if (Math.abs(cp.x - lastCamX) > 1e-4 || Math.abs(cp.y - lastCamY) > 1e-4 || Math.abs(cp.z - lastCamZ) > 1e-4 || Math.abs(cq.x - lastCamQx) > 1e-4 || Math.abs(cq.y - lastCamQy) > 1e-4) { lastCamX = cp.x; lastCamY = cp.y; lastCamZ = cp.z; lastCamQx = cq.x; lastCamQy = cq.y; hoverDirty = true; }
    if (hasPointer && worldInited && !sceneMgr.isDraggingCamera() && !gameStore.isWorldInputBlocked() && now - lastHoverMs >= (hoverDirty ? 40 : 240)) { hoverDirty = false; lastHoverMs = now; runHoverPick(lastNdcX, lastNdcY); }
    streamer.syncHoverOutline(timeSec); sceneMgr.render(); uiMgr.updateCombatNameplates(now); requestAnimationFrame(loop);
  };
  window.setTimeout(() => { ensureWorldInit(); lastNow = performance.now(); requestAnimationFrame(loop); }, 16);
}
bootstrap().catch((err) => { console.error('Montaillou bootstrap error:', err); const uiRoot = document.getElementById('ui-root'); if (uiRoot) uiRoot.innerHTML = `<div style="padding:24px;color:#fecaca;background:#1f1215;font-family:monospace">Failed to boot Montaillou: ${String(err)}</div>`; });