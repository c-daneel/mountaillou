import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'qa_full_game');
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
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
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
  // === 1. DESKTOP FULL GAMEPLAY E2E ===
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: path.join(outDir, '01_party_select_desktop.png'), timeout: 60000 });
  results.partySelectOk = true;

  // Start game
  await page.click('#ps-begin-btn');
  await page.waitForSelector('.desktop-action-dock', { timeout: 8000 });
  await page.waitForTimeout(1800);

  // Open Blacksmith Dialogue -> Trade Shop -> Buy item
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.state.gold = 300;
    g.eventBus.emit('dialogue:open', { dialogueId: 'dlg_blacksmith_guilhem' });
  });
  await page.waitForSelector('#dlg-shop-btn', { timeout: 5000 });
  await page.click('#dlg-shop-btn');
  await page.waitForSelector('[data-buy-id="wpn_tempered_halberd"]', { timeout: 5000 });
  await page.screenshot({ path: path.join(outDir, '02_shop_blacksmith.png'), timeout: 60000 });
  await page.click('[data-buy-id="wpn_tempered_halberd"]');
  results.shopBuyGoldAfter = await page.evaluate(() => window.__MONT_GAME__.store.state.gold);
  await page.click('#modal-close-btn');

  // Open Journal -> Bestiary tab
  await page.click('[data-open-modal="journal"]');
  await page.waitForSelector('[data-jtab="bestiary"]', { timeout: 5000 });
  await page.click('[data-jtab="bestiary"]');
  results.bestiaryRendered = await page.locator('.modal-body .card').count();
  await page.click('#modal-close-btn');

  // Fast Travel to Watchtower Ridge -> Start Boss Combat -> Test 3-Band Clicks + Boss Telegraph
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.setZone('overworld', 203, 202, 'watchtower_ridge');
    g.streamer.forceStreamNow(203, 202);
  });
  await page.waitForTimeout(2000);
  await page.click('#desk-skirmish-btn');
  await page.waitForSelector('.combat-bar', { timeout: 8000 });
  await page.waitForTimeout(1000);

  // Verify 4 abilities in Stalwart band, then drop Alaric to Bloodied & Last Stand to verify dynamic band swap!
  const bandTest = await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    const h = g.store.state.party[0];
    const stalwartCount = document.querySelectorAll('.ability-btn').length;
    h.hp = Math.floor(h.maxHp * 0.5);
    g.store.state.combat.units[0].hp = h.hp;
    g.store.emitChange();
    const bloodiedNames = Array.from(document.querySelectorAll('.ability-btn')).map((b) => b.textContent.trim());
    h.hp = Math.floor(h.maxHp * 0.2);
    g.store.state.combat.units[0].hp = h.hp;
    g.store.emitChange();
    const lastStandNames = Array.from(document.querySelectorAll('.ability-btn')).map((b) => b.textContent.trim());
    return { stalwartCount, bloodiedHasRetribution: bloodiedNames.some((n) => n.includes('Retribution')), lastStandHasJudgment: lastStandNames.some((n) => n.includes('Judgment')) };
  });
  results.bandTest = bandTest;

  // End Turn and wait for Enemy Turn to resolve into Round 2 so Boss fires Telegraph warning!
  await page.click('#combat-end-turn-btn');
  await page.waitForFunction(
    () => {
      const c = window.__MONT_GAME__.store.state.combat;
      return Boolean(c && c.turn === 'party' && c.round >= 2);
    },
    null,
    { timeout: 20000 }
  );
  await page.waitForTimeout(500);
  results.telegraphCount = await page.evaluate(() => window.__MONT_GAME__.store.state.combat?.telegraphs?.length ?? 0);
  await page.screenshot({ path: path.join(outDir, '03_combat_3band_telegraph.png'), timeout: 60000 });

  // Use in-combat consumable
  await page.click('[data-combat-item="con_hearth_bread"]');
  results.combatConsumableOk = true;
  await page.click('#combat-retreat-btn');

  // Test Climax Dual-Ending Victory Modal
  await page.evaluate(() => {
    window.__MONT_GAME__.store.triggerVictory();
  });
  await page.waitForSelector('#ending-rekindle-btn', { timeout: 5000 });
  await page.screenshot({ path: path.join(outDir, '04_victory_dual_ending.png'), timeout: 60000 });
  await page.click('#ending-rekindle-btn');
  results.endingChosen = await page.evaluate(() => window.__MONT_GAME__.store.state.endingChoice);
  await page.click('#victory-explore-btn');

  // Test Save / Load
  results.saveOk = await page.evaluate(() => window.__MONT_GAME__.store.save() && window.__MONT_GAME__.store.hasSavedGame());

  await ctx.close();

  // === 2. MOBILE VIEWPORT VERIFICATION (390 x 844) ===
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const mpage = await mctx.newPage();
  mpage.on('console', (m) => { if (m.type() === 'error') errors.push(`MOBILE: ${m.text()}`); });
  mpage.on('pageerror', (e) => errors.push(`MOBILE: ${e.message}`));

  await mpage.goto(url, { waitUntil: 'networkidle' });
  await mpage.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  await mpage.click('#ps-begin-btn');
  await mpage.waitForSelector('#mobile-menu-toggle', { timeout: 8000 });
  await mpage.waitForTimeout(1600);
  await mpage.click('#mobile-menu-toggle');
  await mpage.waitForSelector('#mobile-menu-popover', { timeout: 5000 });

  const mobileLayout = await mpage.evaluate(() => {
    const toggle = document.getElementById('mobile-menu-toggle').getBoundingClientRect();
    const pop = document.getElementById('mobile-menu-popover').getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      toggleInBounds: toggle.right <= window.innerWidth + 1 && toggle.bottom <= window.innerHeight + 1,
      popoverInBounds: pop.left >= 0 && pop.right <= window.innerWidth + 1,
    };
  });
  results.mobileLayout = mobileLayout;
  await mpage.screenshot({ path: path.join(outDir, '05_mobile_hud_menu.png'), timeout: 60000 });
  await mctx.close();

  console.log('FULL_GAME_E2E_OK:', JSON.stringify({ results, errorCount: errors.length, errors }, null, 2));
} finally {
  await browser.close();
  server.close();
}
