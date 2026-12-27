import './styles/themes.css';
import './styles/app.css';

import { preloadCharacterAssets } from './char/charAssets';
import { getCachedGameData, loadAllGameData } from './core/dataLoader';
import { eventBus } from './core/eventBus';
import { gameStore } from './core/gameState';
import { getRegionConfig } from './data/regions';
import { CombatController } from './engine/CombatController';
import { characterAnimator } from './engine/CharacterAnimator';
import { heroEquipmentVisuals } from './engine/HeroEquipmentVisuals';
import { ExplorationController } from './engine/ExplorationController';
import { getZoneHeight } from './engine/Pathfinding';
import { SceneManager } from './engine/SceneManager';
import { WorldStreamer } from './engine/WorldStreamer';
import { audioSystem } from './systems/AudioSystem';
import { dialogueSystem } from './systems/DialogueSystem';
import { questSystem } from './systems/QuestSystem';
import { UIManager } from './ui/UIManager';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLElement;

  uiRoot.innerHTML = `
    <div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0d0c12;color:#f5efe6;pointer-events:auto">
      <div class="panel" style="padding:20px 26px;text-align:center">
        <div class="font-display" style="font-size:20px;color:#f59e0b">Montaillou: The Seven Hearths</div>
        <div style="font-size:13px;color:#c9bfb0;margin-top:6px">Loading Pyrenean world, lore & soundtrack…</div>
      </div>
    </div>
  `;

  const [data] = await Promise.all([loadAllGameData(), preloadCharacterAssets()]);

  // Sync initial party spawn & camera cleanly onto the loaded procedural world's Montaillou spawn!
  const montCfg = getRegionConfig('montaillou');
  const startOffsets: Array<[number, number]> = [[0, 0], [-1.4, 1.1], [1.4, 1.1]];
  gameStore.state.worldSeed = data.world.seed ?? gameStore.state.worldSeed;
  gameStore.state.party.forEach((h, i) => {
    h.gridX = montCfg.spawnX + (startOffsets[i]?.[0] ?? 0);
    h.gridZ = montCfg.spawnZ + (startOffsets[i]?.[1] ?? 0);
  });

  audioSystem.init(data.soundtrack);
  dialogueSystem.init(data.story);
  questSystem.init(data.story);

  const sceneMgr = new SceneManager(canvas);
  const startY = getZoneHeight(data.world.zones.overworld, montCfg.spawnX, montCfg.spawnZ);
  sceneMgr.camState.target.set(montCfg.spawnX, startY + 0.9, montCfg.spawnZ);
  sceneMgr.camState.desiredTarget.set(montCfg.spawnX, startY + 0.9, montCfg.spawnZ);

  const streamer = new WorldStreamer(sceneMgr.scene);
  streamer.worldData = data.world;

  const explorationCtrl = new ExplorationController(sceneMgr, streamer);
  const combatCtrl = new CombatController(sceneMgr, streamer);

  let worldInited = false;
  const ensureWorldInit = () => {
    if (worldInited) return;
    worldInited = true;
    const latest = getCachedGameData()?.world ?? data.world;
    streamer.init(latest);
  };
  eventBus.on('zone:changed', () => ensureWorldInit());
  eventBus.on('world:regenerated', () => {
    const latest = getCachedGameData()?.world;
    if (!latest) return;
    const mCfg = getRegionConfig('montaillou');
    const my = getZoneHeight(latest.zones.overworld, mCfg.spawnX, mCfg.spawnZ);
    sceneMgr.camState.target.set(mCfg.spawnX, my + 0.9, mCfg.spawnZ);
    sceneMgr.camState.desiredTarget.set(mCfg.spawnX, my + 0.9, mCfg.spawnZ);
    if (worldInited) {
      streamer.reloadWorld(latest);
    } else {
      streamer.worldData = latest;
    }
  });

  sceneMgr.onTapWorld = (ndcX, ndcY) => {
    if (!worldInited || gameStore.state.activeModal !== 'none') return;
    const pick = streamer.pickAtNDC(ndcX, ndcY, sceneMgr.camera);
    if (!pick) return;
    if (gameStore.state.mode === 'exploration') {
      explorationCtrl.handleWorldPick(pick);
    } else if (gameStore.state.mode === 'combat') {
      combatCtrl.handleWorldPick(pick);
    }
  };

  let lastHoverMs = 0;
  let lastMouseX = 0;
  let lastMouseY = 0;
  canvas.addEventListener('pointermove', (e) => {
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });

  uiRoot.innerHTML = '';
  const uiMgr = new UIManager(uiRoot, combatCtrl, explorationCtrl, streamer, sceneMgr);

  sceneMgr.onHoverWorld = (ndcX, ndcY) => {
    if (!worldInited || gameStore.state.activeModal !== 'none' || gameStore.state.mode === 'party_select') {
      streamer.clearHoverHighlight();
      combatCtrl.clearHoverPreview();
      canvas.style.cursor = 'default';
      uiMgr.setHoverTooltip(null, 0, 0);
      return;
    }
    const now = performance.now();
    if (now - lastHoverMs < 40) return;
    lastHoverMs = now;
    const pick = streamer.pickAtNDC(ndcX, ndcY, sceneMgr.camera);
    if (gameStore.state.mode === 'combat') {
      combatCtrl.handleWorldHover(pick);
    } else {
      combatCtrl.clearHoverPreview();
    }
    if (pick) {
      streamer.setHoverPick(pick);
      canvas.style.cursor = pick.kind === 'ground' ? 'default' : 'pointer';
      if (pick.kind === 'pickup' && pick.pickup) {
        const iconMap = { book: '📖', ore: '⛏️', herb: '🌿', cask: '🛢️', bounty: '📋', brazier: '🔥' };
        uiMgr.setHoverTooltip(`${iconMap[pick.pickup.kind]} ${pick.pickup.label} — Click to Interact`, lastMouseX, lastMouseY);
      } else if (pick.kind === 'npc' && pick.instance) {
        uiMgr.setHoverTooltip(`💬 ${pick.instance.label || 'Villager'} — Click to Speak`, lastMouseX, lastMouseY);
      } else if (pick.kind === 'enemy' && pick.instance) {
        uiMgr.setHoverTooltip(`⚔️ ${pick.instance.label || 'Hostile'} — Click to Engage`, lastMouseX, lastMouseY);
      } else if (pick.kind === 'hearth' && pick.hearthNumber) {
        const clean = gameStore.state.cleansedHearths.includes(pick.hearthNumber);
        uiMgr.setHoverTooltip(
          `🔥 Hearth-Stone #${pick.hearthNumber} (${clean ? 'Cleansed' : 'Click to Cleanse'})`,
          lastMouseX,
          lastMouseY
        );
      } else if (pick.kind === 'chest' && pick.instance) {
        uiMgr.setHoverTooltip(`📦 ${pick.instance.label || 'Strongbox'} — Click to Loot`, lastMouseX, lastMouseY);
      } else if (pick.kind === 'portal' && pick.instance) {
        if (pick.instance.label === 'Collapsed Château Masonry') {
          uiMgr.setHoverTooltip('🪨 Collapsed Château Masonry — Click to Inspect', lastMouseX, lastMouseY);
        } else if (pick.portalTargetZone === 'overworld') {
          uiMgr.setHoverTooltip(`🚪 ${pick.instance.label || 'Exit Outside'} — Click to Exit`, lastMouseX, lastMouseY);
        } else {
          uiMgr.setHoverTooltip(`🚪 ${pick.instance.label || 'Building'} — Click to Enter`, lastMouseX, lastMouseY);
        }
      } else {
        uiMgr.setHoverTooltip(null, 0, 0);
      }
    } else {
      streamer.clearHoverHighlight();
      canvas.style.cursor = 'default';
      uiMgr.setHoverTooltip(null, 0, 0);
    }
  };

  canvas.addEventListener('pointerleave', () => {
    streamer.clearHoverHighlight();
    combatCtrl.clearHoverPreview();
    canvas.style.cursor = 'default';
    uiMgr.setHoverTooltip(null, 0, 0);
  });

  (window as unknown as Record<string, unknown>).__MONT_GAME__ = {
    store: gameStore,
    eventBus,
    audioSystem,
    dialogueSystem,
    questSystem,
    streamer,
    sceneMgr,
    explorationCtrl,
    combatCtrl,
    uiMgr,
  };

  let lastNow = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    const timeSec = now * 0.001;

    if (gameStore.state.mode === 'party_select') {
      sceneMgr.camState.desiredYaw += dt * 0.06;
    }

    explorationCtrl.update(dt, timeSec);
    combatCtrl.update(dt, timeSec);
    characterAnimator.update(
      dt,
      sceneMgr.camState.target.x,
      sceneMgr.camState.target.z,
      timeSec,
      (x, z) => (streamer.activeZone ? getZoneHeight(streamer.activeZone, x, z) : 0)
    );
    heroEquipmentVisuals.update(timeSec);

    streamer.updateStreaming(
      sceneMgr.camState.target.x,
      sceneMgr.camState.target.z,
      now,
      28,
      undefined,
      sceneMgr.camState.dist
    );
    sceneMgr.update(dt);
    uiMgr.updateCombatNameplates(now);

    requestAnimationFrame(loop);
  };
  // Yield 1 macrotask so the browser paints the interactive Party Select UI BEFORE terrain/shader warmup!
  window.setTimeout(() => {
    ensureWorldInit();
    lastNow = performance.now();
    requestAnimationFrame(loop);
  }, 16);
}

bootstrap().catch((err) => {
  console.error('Montaillou bootstrap error:', err);
  const uiRoot = document.getElementById('ui-root');
  if (uiRoot) {
    uiRoot.innerHTML = `<div style="padding:24px;color:#fecaca;background:#1f1215;font-family:monospace">Failed to boot Montaillou: ${String(err)}</div>`;
  }
});
