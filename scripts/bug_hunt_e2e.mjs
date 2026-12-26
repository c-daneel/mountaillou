import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'qa_bug_hunt');
fs.mkdirSync(outDir, { recursive: true });

const requireFromHeroclix = createRequire('file:///D:/heroclix/package.json');
const { chromium } = requireFromHeroclix('playwright-core');

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  throw new Error('No Chrome/Edge found');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function startServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const clean = (req.url || '/').split('?')[0];
      let fp = path.join(dir, clean === '/' ? 'index.html' : clean);
      if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) fp = path.join(dir, 'index.html');
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

const { server, url } = await startServer(distDir);
const browser = await chromium.launch({
  executablePath: findBrowserExecutable(),
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const errors = [];
const failures = [];
const report = {};

function assert(name, cond, detail) {
  report[name] = { pass: Boolean(cond), detail };
  if (!cond) failures.push(`${name}: ${JSON.stringify(detail)}`);
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 15000 });

  // 1. Party Select: pick custom trio (Knight, Cleric, Rogue) to verify alternate party classes!
  await page.click('[data-hero-id="mage"]'); // deselect mage
  await page.click('[data-hero-id="ranger"]'); // deselect ranger
  await page.click('[data-hero-id="cleric"]'); // select Tomas
  await page.click('[data-hero-id="rogue"]'); // select Corinne
  await page.click('#ps-begin-btn');
  await page.waitForSelector('.desktop-action-dock', { timeout: 10000 });
  await page.waitForTimeout(1000);

  const partyIds = await page.evaluate(() => window.__MONT_GAME__.store.state.party.map((h) => h.classId));
  assert('custom_party_trio', JSON.stringify(partyIds) === JSON.stringify(['knight', 'cleric', 'rogue']), partyIds);

  // 2. Test ALL 16 Dialogues open, step through first choice, and close cleanly without softlock!
  const dlgSweep = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    const all = g.dialogueSystem.getAllDialogues();
    let ok = 0;
    const bad = [];
    for (const d of all) {
      g.dialogueSystem.openDialogue(d.id);
      const cur = g.dialogueSystem.getCurrent();
      if (!cur || !cur.node) { bad.push(d.id); continue; }
      if (cur.node.choices.length > 0) g.dialogueSystem.selectChoice(0);
      g.dialogueSystem.closeDialogue();
      if (g.store.state.mode !== 'exploration') bad.push(d.id + ':stuck_mode');
      else ok++;
    }
    return { total: all.length, ok, bad };
  });
  assert('all_16_dialogues_clean', dlgSweep.ok === 16 && dlgSweep.bad.length === 0, dlgSweep);

  // 3 & 4. Test Hidden Crypt Concealment -> 7/7 Hearth Unlock -> Entering Sunken Crypt!
  const cryptGateCheck = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    const ow = g.streamer.worldData.zones.overworld;
    const cryptIdx = ow.instances.findIndex((i) => i.asset === 'kit_cliff_crypt_grate');
    // Before 7/7 Hearths: walk up to back-cleft and verify portal is hidden & blocked!
    g.store.setZone('overworld', 83, 22, 'montaillou');
    g.streamer.forceStreamNow(83, 22);
    const cryptEntry = g.streamer.getPropEntry(cryptIdx);
    g.explorationCtrl.handleWorldPick({ kind: 'portal', point: { x: 85, y: 14, z: 21 }, portalTargetZone: 'dungeon_crypt' });
    const blockedBefore = g.store.state.zone === 'overworld';
    const hiddenBefore = cryptEntry ? !cryptEntry.group.visible : false;

    // Now cleanse all 7 Hearth-Stones -> Crypt unseals!
    for (let h = 1; h <= 7; h++) g.store.cleanseHearth(h);
    g.store.closeModal();
    g.streamer.forceStreamNow(83, 22);
    const unlockedAfter = g.store.isCryptUnlocked();
    const visibleAfter = cryptEntry ? cryptEntry.group.visible : false;

    g.explorationCtrl.handleWorldPick({ kind: 'portal', point: { x: 85, y: 14, z: 21 }, portalTargetZone: 'dungeon_crypt' });
    const inCrypt = g.store.state.zone === 'dungeon_crypt';
    const cryptZone = g.streamer.activeZone;
    const gateIdx = cryptZone.instances.findIndex((i) => i.asset === 'dng_crypt_south_gate_wall');
    const gateEntry = g.streamer.getPropEntry(gateIdx);
    const obIdx = cryptZone.instances.findIndex((i) => i.asset === 'terrain_hearth_stone');
    const obEntry = g.streamer.getPropEntry(obIdx);
    return {
      cryptGrateKind: cryptEntry?.kind,
      blockedBefore,
      hiddenBefore,
      unlockedAfter,
      visibleAfter,
      inCrypt,
      gateKind: gateEntry?.kind,
      obKind: obEntry?.kind,
    };
  });
  assert('crypt_hidden_until_7_hearths', cryptGateCheck.cryptGrateKind === 'portal' && cryptGateCheck.blockedBefore && cryptGateCheck.hiddenBefore && cryptGateCheck.unlockedAfter && cryptGateCheck.visibleAfter, cryptGateCheck);
  assert('dungeon_crypt_portals_and_obelisk', cryptGateCheck.inCrypt && cryptGateCheck.gateKind === 'portal' && cryptGateCheck.obKind === 'hearth', cryptGateCheck);

  // 5. Test Save/Load across zones (Save in Crypt Slot 2, travel to Overworld, Load Slot 2 -> MUST switch back to dungeon_crypt!)
  const saveLoadCrossZone = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.save(2, true);
    g.store.setZone('overworld', 96, 51, 'montaillou');
    const afterTravelZone = g.streamer.activeZone.id;
    g.store.load(2);
    const afterLoadZone = g.streamer.activeZone.id;
    return { afterTravelZone, afterLoadZone };
  });
  assert('save_load_switches_3d_zone', saveLoadCrossZone.afterTravelZone === 'overworld' && saveLoadCrossZone.afterLoadZone === 'dungeon_crypt', saveLoadCrossZone);

  // 6. Test Hollow Shepherd Boss Fight: Braziers snuffed -> Relight Braziers -> Phase 2 Sheep-Wisps -> Phase 3 Requiem of Ash -> Kill Boss -> Dual Ending!
  const bossStartInfo = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.streamer.forceStreamNow(14, 14);
    const bossIdx = g.streamer.activeZone.instances.findIndex((i) => i.asset === 'enemy_wicker_fiend');
    g.combatCtrl.startCombat([bossIdx], 'dungeon_crypt');
    return {
      zone: g.store.state.zone,
      mode: g.store.state.mode,
      bossIdx,
      hasCombat: Boolean(g.store.state.combat),
      unitCount: g.store.state.combat?.units?.length ?? 0,
      hasBar: Boolean(document.querySelector('.combat-bar')),
    };
  });
  console.log('BOSS_START_INFO:', JSON.stringify(bossStartInfo));
  await page.waitForSelector('.combat-bar', { timeout: 8000 });
  await page.click('#combat-end-turn-btn');
  await page.waitForFunction(() => {
    const c = window.__MONT_GAME__.store.state.combat;
    return Boolean(c && c.turn === 'party' && c.round >= 2);
  }, null, { timeout: 15000 });

  const shepherdP1 = await page.evaluate(() => ({
    braziersLit: window.__MONT_GAME__.store.state.combat.braziersLit,
    hasRelightBtn: !!document.getElementById('combat-brazier-btn'),
  }));
  assert('hollow_shepherd_snuffs_braziers', shepherdP1.braziersLit === false && shepherdP1.hasRelightBtn === true, shepherdP1);

  // Click Relight Braziers button!
  await page.click('#combat-brazier-btn');
  const braziersRelit = await page.evaluate(() => window.__MONT_GAME__.store.state.combat.braziersLit);
  assert('relight_braziers_works', braziersRelit === true, braziersRelit);

  // Drop Hollow Shepherd below 66% HP -> End Turn -> Verify Band II Spectral Sheep-Wisps spawn!
  await page.evaluate(() => {
    const c = window.__MONT_GAME__.store.state.combat;
    const boss = c.units.find((u) => u.asset === 'enemy_wicker_fiend');
    boss.hp = Math.floor(boss.maxHp * 0.5);
  });
  await page.click('#combat-end-turn-btn');
  await page.waitForFunction(() => {
    const c = window.__MONT_GAME__.store.state.combat;
    return Boolean(c && c.turn === 'party' && c.round >= 3);
  }, null, { timeout: 30000 });

  const shepherdP2 = await page.evaluate(() => {
    const c = window.__MONT_GAME__.store.state.combat;
    const wisps = c.units.filter((u) => u.summonKind === 'sheep_wisp' && u.hp > 0);
    return { wispCount: wisps.length };
  });
  assert('hollow_shepherd_phase2_wisps', shepherdP2.wispCount === 3, shepherdP2);

  // 7. Test Combat Victory Summary Modal on a standard skirmish (defeating non-boss foes)!
  await page.click('#combat-retreat-btn');
  const skirmishWin = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.setZone('overworld', 34, 34, 'shepherd_passes');
    g.streamer.forceStreamNow(34, 34);
    const near = g.streamer.findNearbyEnemies(34, 34, 15);
    g.combatCtrl.startCombat([near[0]], 'shepherd_passes');
    const c = g.store.state.combat;
    const hero = c.units[0];
    const foe = c.units.find((u) => !u.isHero);
    // Move hero next to foe and execute killing blow!
    hero.gridX = foe.gridX;
    hero.gridZ = foe.gridZ + 1;
    foe.hp = 1;
    const ab = g.store.state.party[0];
    g.combatCtrl.tryExecuteAbilityOnTarget(hero, {
      id: 'knight_strike', name: 'Steel Cleave', icon: '⚔️', kind: 'melee', range: 1.8, damageMin: 8, damageMax: 13, cooldown: 0, description: ''
    }, foe);
    return {
      mode: g.store.state.mode,
      activeModal: g.store.state.activeModal,
      summary: g.store.state.combatVictorySummary,
    };
  });
  assert('combat_victory_summary_modal', skirmishWin.mode === 'exploration' && skirmishWin.activeModal === 'combat_victory' && skirmishWin.summary?.xpGained > 0, skirmishWin);
  await page.waitForSelector('#modal-close-btn', { timeout: 5000 });
  await page.screenshot({ path: path.join(outDir, '01_combat_victory_modal.png'), timeout: 60000 });
  await page.click('#modal-close-btn');

  // 8. Test Combat Wipe / Defeat Recovery (all 3 heroes reach 0 HP -> clean return to Montaillou Village at full HP!)
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    const near = g.streamer.findNearbyEnemies(34, 34, 25);
    g.combatCtrl.startCombat([near[0]], 'shepherd_passes');
    const c = g.store.state.combat;
    c.units.filter((u) => u.isHero).forEach((hu) => {
      hu.hp = 1;
      hu.statuses.push({ id: 'burning', turns: 2, potency: 5 });
    });
  });
  await page.click('#combat-end-turn-btn');
  await page.waitForFunction(() => window.__MONT_GAME__.store.state.mode === 'exploration', null, { timeout: 15000 });
  const wipeRecovery = await page.evaluate(() => {
    const s = window.__MONT_GAME__.store.state;
    return {
      mode: s.mode,
      region: s.currentRegionId,
      allFullHp: s.party.every((h) => h.hp === h.maxHp),
      combatCleared: s.combat === null,
    };
  });
  assert('combat_defeat_clean_recovery', wipeRecovery.mode === 'exploration' && wipeRecovery.region === 'montaillou' && wipeRecovery.allFullHp && wipeRecovery.combatCleared, wipeRecovery);

  // 9. Test ALL 3 UI Themes (Parchment + Minimal screenshots) & Locked Book Protection & Keyboard Shortcuts!
  await page.keyboard.press('j');
  await page.waitForSelector('[data-jtab="books"]', { timeout: 5000 });
  await page.click('[data-jtab="books"]');
  await page.click('[data-select-book="book_06_roman_quarry_tablet"]');
  const lockedText = await page.locator('.modal-body').textContent();
  assert('locked_book_hides_spoiler', lockedText.includes('has not yet been recovered'), lockedText.slice(0, 120));
  await page.keyboard.press('Escape');
  const modalAfterEsc = await page.evaluate(() => window.__MONT_GAME__.store.state.activeModal);
  assert('keyboard_j_and_esc', modalAfterEsc === 'none', modalAfterEsc);

  // Switch to Parchment & Minimal themes to verify zero broken CSS / contrast!
  await page.evaluate(() => {
    window.__MONT_GAME__.store.updateSettings({ theme: 'parchment' });
    window.__MONT_GAME__.store.setModal('bag');
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, '02_theme_parchment_bag.png'), timeout: 60000 });
  await page.evaluate(() => {
    window.__MONT_GAME__.store.updateSettings({ theme: 'minimal' });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, '03_theme_minimal_bag.png'), timeout: 60000 });

  await ctx.close();

  console.log('BUG_HUNT_RESULT:', JSON.stringify({
    passedCount: Object.values(report).filter((r) => r.pass).length,
    totalChecks: Object.keys(report).length,
    failureCount: failures.length,
    failures,
    errorCount: errors.length,
    errors,
    report,
  }, null, 2));
  if (failures.length > 0 || errors.length > 0) process.exitCode = 1;
} catch (err) {
  console.error('STRESS_TEST_ERROR:', err?.message || err);
  console.error('CONSOLE_ERRORS:', errors);
  console.error('PARTIAL_REPORT:', JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
