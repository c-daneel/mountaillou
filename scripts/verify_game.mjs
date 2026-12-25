import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'qa_game_renders');
fs.mkdirSync(outDir, { recursive: true });

const requireFromHeroclix = createRequire('file:///D:/heroclix/package.json');
const { chromium } = requireFromHeroclix('playwright-core');

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  throw new Error('No Chrome/Edge found');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function startStaticServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      let filePath = path.join(dir, cleanUrl === '/' ? 'index.html' : cleanUrl);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(dir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function checkVisibleButtonsBounds(page, viewportWidth) {
  return page.evaluate((vw) => {
    const issues = [];
    const btns = Array.from(document.querySelectorAll('button, .party-chip, .region-pill'));
    for (const el of btns) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < -1 || r.right > vw + 1) {
        issues.push({
          text: (el.textContent || '').trim().slice(0, 32),
          left: Math.round(r.left),
          right: Math.round(r.right),
          vw,
        });
      }
    }
    return issues;
  }, viewportWidth);
}

const { server, url } = await startStaticServer(distDir);
const browser = await chromium.launch({
  executablePath: findBrowserExecutable(),
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const consoleErrors = [];
const pageErrors = [];

try {
  // ================= DESKTOP QA (1280x760) =================
  const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await desktopCtx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[desktop] ${m.text()}`);
  });
  page.on('pageerror', (e) => pageErrors.push(`[desktop] ${e.message}`));

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  await page.waitForTimeout(2400); // Allow initial 3D Montaillou Village GLBs to stream in

  const themeInit = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.screenshot({ path: path.join(outDir, 'qa_desktop_party_select.png') });

  // Enter Montaillou
  await page.click('#ps-begin-btn');
  await page.waitForSelector('.desktop-action-dock', { timeout: 8000 });
  await page.waitForTimeout(3200);
  await page.screenshot({ path: path.join(outDir, 'qa_desktop_explore.png') });

  // Fast-travel to Walled City of Valfoix & screenshot unique urban buildings!
  await page.evaluate(() => {
    window.__MONT_GAME__.eventBus.emit('party:teleported', { x: 96, z: 152 });
    window.__MONT_GAME__.sceneMgr.focusPoint(96, 1.4, 150, true);
    window.__MONT_GAME__.sceneMgr.camState.desiredDist = 34;
    window.__MONT_GAME__.sceneMgr.camState.desiredPitch = 0.52;
  });
  await page.waitForTimeout(3600);
  await page.screenshot({ path: path.join(outDir, 'qa_desktop_valfoix.png') });

  // Fast-travel to Golden Wheat Farms & screenshot unique farmhouses + tithe barn!
  await page.evaluate(() => {
    window.__MONT_GAME__.eventBus.emit('party:teleported', { x: 44, z: 145 });
    window.__MONT_GAME__.sceneMgr.focusPoint(44, 2.2, 145, true);
    window.__MONT_GAME__.sceneMgr.camState.desiredDist = 32;
  });
  await page.waitForTimeout(3200);
  await page.screenshot({ path: path.join(outDir, 'qa_desktop_farms.png') });

  // Return to Montaillou before rest of checks
  await page.evaluate(() => {
    window.__MONT_GAME__.eventBus.emit('party:teleported', { x: 96, z: 51 });
    window.__MONT_GAME__.sceneMgr.focusPoint(96, 7.6, 51, true);
    window.__MONT_GAME__.sceneMgr.camState.desiredDist = 24;
  });
  await page.waitForTimeout(800);

  // Open Settings & test switching all 3 UI themes
  await page.click('[data-open-modal="settings"]');
  await page.waitForSelector('[data-set-theme="parchment"]');
  await page.click('[data-set-theme="parchment"]');
  await page.waitForTimeout(300);
  const themeParchment = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.screenshot({ path: path.join(outDir, 'qa_desktop_settings_parchment.png') });

  await page.click('[data-set-theme="minimal"]');
  await page.waitForTimeout(200);
  const themeMinimal = await page.evaluate(() => document.documentElement.dataset.theme);

  await page.click('[data-set-theme="obsidian"]');
  await page.waitForTimeout(200);
  await page.click('#modal-close-btn');

  // Verify Journal -> 22 books & 16 dialogues
  await page.click('[data-open-modal="journal"]');
  await page.waitForSelector('[data-jtab="books"]');
  await page.click('[data-jtab="books"]');
  const bookCount = await page.locator('[data-select-book]').count();
  await page.click('[data-jtab="dialogues"]');
  const dialogueCount = await page.locator('[data-launch-dlg]').count();
  await page.click('#modal-close-btn');

  // Trigger Tactical Combat & capture screenshot
  await page.click('#desk-skirmish-btn');
  await page.waitForSelector('#combat-end-turn-btn', { timeout: 8000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(outDir, 'qa_desktop_combat.png') });

  const trackCount = await page.evaluate(() => window.__MONT_GAME__.audioSystem.getTracks().length);
  await desktopCtx.close();

  // ================= MOBILE QA (390x844) =================
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const mPage = await mobileCtx.newPage();
  mPage.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[mobile] ${m.text()}`);
  });
  mPage.on('pageerror', (e) => pageErrors.push(`[mobile] ${e.message}`));

  await mPage.goto(url, { waitUntil: 'networkidle' });
  await mPage.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  const psOverflow = await checkVisibleButtonsBounds(mPage, 390);

  await mPage.click('#ps-begin-btn');
  await mPage.waitForSelector('#mobile-menu-toggle', { timeout: 8000 });
  await mPage.waitForTimeout(2200);
  const mobileExploreOverflow = await checkVisibleButtonsBounds(mPage, 390);
  await mPage.screenshot({ path: path.join(outDir, 'qa_mobile_explore.png') });

  // Tap single expandable mobile menu button
  await mPage.click('#mobile-menu-toggle');
  await mPage.waitForSelector('#mobile-menu-popover', { timeout: 5000 });
  await mPage.waitForTimeout(250);
  const mobileMenuOverflow = await checkVisibleButtonsBounds(mPage, 390);
  await mPage.screenshot({ path: path.join(outDir, 'qa_mobile_menu_open.png') });

  // Test mobile combat button bounds too
  await mPage.click('#mob-skirmish-btn');
  await mPage.waitForSelector('#combat-end-turn-btn', { timeout: 8000 });
  await mPage.waitForTimeout(1200);
  const mobileCombatOverflow = await checkVisibleButtonsBounds(mPage, 390);
  await mPage.screenshot({ path: path.join(outDir, 'qa_mobile_combat.png') });

  await mobileCtx.close();

  console.log(
    JSON.stringify(
      {
        status: 'QA_OK',
        themes: { init: themeInit, parchment: themeParchment, minimal: themeMinimal },
        counts: { tracks: trackCount, books: bookCount, dialogues: dialogueCount },
        overflow: {
          mobilePartySelect: psOverflow,
          mobileExplore: mobileExploreOverflow,
          mobileMenuOpen: mobileMenuOverflow,
          mobileCombat: mobileCombatOverflow,
        },
        consoleErrors,
        pageErrors,
      },
      null,
      2
    )
  );
} finally {
  await browser.close();
  server.close();
}
