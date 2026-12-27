import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'qa_checklist_100');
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
  '.mp3': 'audio/mpeg',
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
const results = {};

try {
  // === 1. DESKTOP FULL ACT I -> ACT III CHECKLIST VERIFICATION (1280 x 760) ===
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`DESK: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`DESK: ${e.message}`));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  await page.click('#ps-begin-btn');
  await page.waitForSelector('.desktop-action-dock', { timeout: 10000 });
  await page.waitForTimeout(1400);

  // Verify exact story_data.json ID alignment for starting books & quests
  results.storyAlignment = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    const qs = g.questSystem.getAllQuests().map((q) => q.id);
    return {
      startingBooks: g.store.state.unlockedBooks,
      questCount: qs.length,
      hasMq01: qs.includes('mq_01_mountain_road'),
      hasMq08: qs.includes('mq_08_hollow_shepherd'),
      hasSq02: qs.includes('sq_02_gastons_cask'),
      controlsHintShown: !!document.getElementById('controls-hint-pill'),
    };
  });

  // Open 4-Slot Bag Modal + verify Ring slot, comparison delta, and 3-Band readout
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.addItem('ring_soot_sparks', 1);
    g.store.addItem('mat_roman_silver_ore', 2);
    g.store.addItem('mat_frost_lavender', 2);
    g.store.addItem('mat_ironroot', 2);
    g.store.gold = 400;
    g.store.state.gold = 400;
    g.store.setModal('bag');
  });
  await page.waitForSelector('[data-equip-item="ring_soot_sparks"]', { timeout: 5000 });
  await page.click('[data-equip-item="ring_soot_sparks"]');
  results.ringEquipped = await page.evaluate(() => window.__MONT_GAME__.store.state.party[0].ringId);
  await page.screenshot({ path: path.join(outDir, '01_bag_4slot_rings.png'), timeout: 60000 });
  await page.click('#modal-close-btn');

  // Test Illustrated 2D Canvas World Map Modal
  await page.click('[data-open-modal="map"]');
  await page.waitForSelector('#world-map-canvas', { timeout: 5000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, '02_world_map_2d_canvas.png'), timeout: 60000 });
  results.mapCanvasOk = await page.evaluate(() => {
    const c = document.getElementById('world-map-canvas');
    return Boolean(c && c.width === 384 && c.height === 384);
  });
  await page.click('#modal-close-btn');

  // Test Master Guilhem's 3-Tier Forge Tempering (+1 Steel & +2 Silver-Inlaid)
  await page.evaluate(() => window.__MONT_GAME__.store.openShop('blacksmith'));
  await page.waitForSelector('[data-stab="forge"]', { timeout: 5000 });
  await page.click('[data-stab="forge"]');
  await page.waitForSelector('[data-temper-id="wpn_foix_broadsword"]', { timeout: 5000 });
  await page.click('[data-temper-id="wpn_foix_broadsword"]'); // +1 Steel
  await page.click('[data-temper-id="wpn_foix_broadsword"]'); // +2 Silver-Inlaid
  await page.screenshot({ path: path.join(outDir, '03_forge_3tier_tempering.png'), timeout: 60000 });
  results.temperTier = await page.evaluate(() => window.__MONT_GAME__.store.state.temperedLevels['wpn_foix_broadsword']);
  await page.click('#modal-close-btn');

  // Test Apothecary Herbal Brewing + Gaston Tavern Feast
  results.townServices = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    const brewed = g.store.brewRecipe('brew_purifying_elixir');
    const feasted = g.store.buyTavernFeast();
    return {
      brewed,
      feasted,
      wellFed: g.store.state.party[0].wellFed,
      elixirQty: g.store.getItemQty('con_elixir_saint'),
    };
  });

  // Test Hearth-Stone #1 Cleansing -> Permanent Party Blessing Modal!
  await page.evaluate(() => window.__MONT_GAME__.store.cleanseHearth(1));
  await page.waitForSelector('[data-choose-blessing="surefooted"]', { timeout: 5000 });
  await page.screenshot({ path: path.join(outDir, '04_hearth_blessing_modal.png'), timeout: 60000 });
  await page.click('[data-choose-blessing="surefooted"]');
  results.blessingChosen = await page.evaluate(() => window.__MONT_GAME__.store.state.hearthBlessings[1]);

  // Test Watchtower Boss Combat: 3-Band Resolve Swap + Universal Shove/Guard + Throwables + Nameplates + Boss Telegraph!
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.setZone('overworld', 203, 202, 'watchtower_ridge');
    g.streamer.forceStreamNow(203, 202);
  });
  await page.waitForTimeout(1800);
  await page.click('#desk-skirmish-btn');
  await page.waitForSelector('.combat-bar', { timeout: 8000 });
  await page.waitForTimeout(800);

  // Verify 3 Resolve Bands + Guard action + Boss Telegraph + Floating Nameplates
  results.combatChecklist = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    const h = g.store.state.party[0];
    const vigorCount = document.querySelectorAll('.ability-btn').length;
    h.hp = Math.floor(h.maxHp * 0.5);
    g.store.state.combat.units[0].hp = h.hp;
    g.store.emitChange();
    const bloodiedHasRiposte = Array.from(document.querySelectorAll('.ability-btn')).some((b) => b.textContent.includes('Riposte'));
    h.hp = Math.floor(h.maxHp * 0.2);
    g.store.state.combat.units[0].hp = h.hp;
    g.store.emitChange();
    const lastStandHasBanner = Array.from(document.querySelectorAll('.ability-btn')).some((b) => b.textContent.includes('Banner'));
    return {
      vigorCount,
      bloodiedHasRiposte,
      lastStandHasBanner,
      hasShoveBtn: !!document.getElementById('combat-shove-btn'),
      hasGuardBtn: !!document.getElementById('combat-guard-btn'),
      hasThrowableBtn: !!document.querySelector('[data-combat-throw]'),
    };
  });

  await page.click('#combat-guard-btn');
  await page.click('#combat-end-turn-btn');
  await page.waitForFunction(
    () => {
      const c = window.__MONT_GAME__.store.state.combat;
      return Boolean(c && c.turn === 'party' && c.round >= 2);
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(500);
  results.telegraphAndPlates = await page.evaluate(() => ({
    telegraphs: window.__MONT_GAME__.store.state.combat?.telegraphs?.length ?? 0,
    combatPlates: document.querySelectorAll('.combat-unit-plate').length,
  }));
  await page.screenshot({ path: path.join(outDir, '05_combat_full_nameplates_telegraph.png'), timeout: 60000 });
  await page.click('#combat-retreat-btn');

  // Test 3-Slot Save System + Export/Import JSON + Dungeon Crypt + Act III Ending & Charter Book #22!
  results.progressionAndSaves = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.save(1, true);
    g.store.save(2, true);
    const slots = g.store.listSaveSlots();
    const exported = g.store.exportSaveJson();
    g.store.setZone('dungeon_crypt', 14, 22, 'dungeon_crypt');
    g.store.triggerVictory();
    g.store.chooseEnding('rekindle');
    return {
      slot1Exists: slots[0].exists,
      slot2Exists: slots[1].exists,
      exportLen: exported.length,
      inCrypt: g.store.state.zone === 'dungeon_crypt',
      epilogueBookUnlocked: g.store.state.unlockedBooks.includes('book_22_epilogue_decree'),
      endingChoice: g.store.state.endingChoice,
    };
  });
  await page.waitForSelector('#victory-explore-btn', { timeout: 5000 });
  await page.click('#victory-explore-btn');

  // Test Settings 3-Slot Save UI & Theme Switcher
  await page.evaluate(() => window.__MONT_GAME__.store.setModal('settings'));
  await page.waitForSelector('[data-save-slot="3"]', { timeout: 5000 });
  await page.screenshot({ path: path.join(outDir, '06_settings_3slot_saves.png'), timeout: 60000 });
  await page.click('#modal-close-btn');
  await ctx.close();

  // === 2. NARROW PHONE SWEEP (360 x 740) ===
  const pCtx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const pPage = await pCtx.newPage();
  pPage.on('console', (m) => { if (m.type() === 'error') errors.push(`PHONE360: ${m.text()}`); });
  pPage.on('pageerror', (e) => errors.push(`PHONE360: ${e.message}`));
  await pPage.goto(url, { waitUntil: 'networkidle' });
  await pPage.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  await pPage.click('#ps-begin-btn');
  await pPage.waitForSelector('#mobile-menu-toggle', { timeout: 8000 });
  await pPage.waitForTimeout(1200);
  await pPage.click('#mobile-menu-toggle');
  await pPage.waitForSelector('#mobile-menu-popover', { timeout: 5000 });
  results.phone360 = await pPage.evaluate(() => {
    const t = document.getElementById('mobile-menu-toggle').getBoundingClientRect();
    const p = document.getElementById('mobile-menu-popover').getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      toggleInBounds: t.right <= window.innerWidth + 1 && t.bottom <= window.innerHeight + 1,
      popoverInBounds: p.left >= 0 && p.right <= window.innerWidth + 1,
    };
  });
  await pPage.screenshot({ path: path.join(outDir, '07_narrow_phone_360x740.png'), timeout: 60000 });
  await pCtx.close();

  // === 3. TABLET SWEEP (768 x 1024) ===
  const tCtx = await browser.newContext({ viewport: { width: 768, height: 1024 }, hasTouch: true });
  const tPage = await tCtx.newPage();
  tPage.on('console', (m) => { if (m.type() === 'error') errors.push(`TABLET: ${m.text()}`); });
  tPage.on('pageerror', (e) => errors.push(`TABLET: ${e.message}`));
  await tPage.goto(url, { waitUntil: 'networkidle' });
  await tPage.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  await tPage.click('#ps-begin-btn');
  await tPage.waitForSelector('#mobile-menu-toggle', { timeout: 8000 });
  await tPage.waitForTimeout(1200);
  results.tablet768 = await tPage.evaluate(() => {
    const t = document.getElementById('mobile-menu-toggle').getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      toggleInBounds: t.right <= window.innerWidth + 1 && t.bottom <= window.innerHeight + 1,
    };
  });
  await tPage.screenshot({ path: path.join(outDir, '08_tablet_768x1024.png'), timeout: 60000 });
  await tCtx.close();

  console.log('CHECKLIST_100_E2E_OK:', JSON.stringify({ results, errorCount: errors.length, errors }, null, 2));
} finally {
  await browser.close();
  server.close();
}
