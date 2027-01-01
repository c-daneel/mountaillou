import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const ARTIFACT_DIR = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd';
const CHROME_CANDIDATES = [
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const CHROME_PATH = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
assert.ok(CHROME_PATH, `No Chromium/Chrome/Edge executable found in: ${CHROME_CANDIDATES.join(', ')}`);

const require = createRequire(import.meta.url);
const { chromium } = require('D:/heroclix/node_modules/playwright-core');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.join(DIST, rel);
      if (!full.startsWith(DIST) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

const { server, url } = await startStaticServer();
let browser;
const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
const requestedUrls = [];

const totalCores = Math.max(1, os.cpus().length);
const reservedCores = Math.max(2, Math.floor(totalCores / 3));
const allowedCores = Math.max(1, totalCores - reservedCores);
const affinityMask = (1 << Math.min(30, allowedCores)) - 1;

function applyLowCpuLimits(launchStartMs = 0) {
  try { os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  if (process.platform !== 'win32') return;
  try {
    if (launchStartMs <= 0) {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `$p = Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue; if ($p) { $p.PriorityClass = 'BelowNormal'; $p.ProcessorAffinity = [IntPtr]${affinityMask} }`],
        { stdio: 'ignore' },
      );
    } else {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `$cut = [DateTimeOffset]::FromUnixTimeMilliseconds(${launchStartMs}).LocalDateTime; Get-Process -Name chrome,msedge -ErrorAction SilentlyContinue | Where-Object { try { $_.StartTime -ge $cut } catch { $false } } | ForEach-Object { try { $_.PriorityClass = 'BelowNormal'; $_.ProcessorAffinity = [IntPtr]${affinityMask} } catch {} }`],
        { stdio: 'ignore' },
      );
    }
  } catch {}
}

async function launchE2EBrowser() {
  applyLowCpuLimits(0);
  const hwArgs = [
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=d3d11',
    '--enable-gpu-rasterization',
    '--num-raster-threads=2',
    '--renderer-process-limit=2',
    '--js-flags=--max-old-space-size=2048',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--no-sandbox',
  ];
  const launchWithArgs = async (args) => {
    const startMs = Date.now() - 500;
    const b = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args });
    applyLowCpuLimits(startMs);
    return b;
  };
  let b = await launchWithArgs(hwArgs);
  const probePage = await b.newPage();
  const glInfo = await probePage.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return { ok: false, renderer: 'none' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { ok: true, renderer };
  });
  await probePage.close();
  if (!glInfo.ok) {
    await b.close();
    b = await launchWithArgs([
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--num-raster-threads=2',
      '--renderer-process-limit=2',
      '--no-sandbox',
    ]);
    console.log(`  [E2E] CPU guard: BelowNormal priority, ${allowedCores}/${totalCores} cores (reserved ${reservedCores}) | WebGL2: SwiftShader fallback`);
    return b;
  }
  console.log(`  [E2E] CPU guard: BelowNormal priority, ${allowedCores}/${totalCores} cores (reserved ${reservedCores}) | WebGL2: ${glInfo.renderer}`);
  return b;
}

try {
  assert.ok(fs.existsSync(path.join(DIST, 'index.html')), 'dist/index.html missing — run npm run build first');
  browser = await launchE2EBrowser();

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    const origRaf = window.requestAnimationFrame.bind(window);
    const origCaf = window.cancelAnimationFrame.bind(window);
    let lastFrameTime = 0;
    let nextId = 1;
    const timers = new Map();
    window.requestAnimationFrame = (cb) => {
      const id = nextId++;
      const now = performance.now();
      const delay = Math.max(0, 33 - (now - lastFrameTime));
      if (delay <= 1) {
        const rafId = origRaf((ts) => { timers.delete(id); lastFrameTime = ts; cb(ts); });
        timers.set(id, { kind: 'raf', handle: rafId });
      } else {
        const tId = window.setTimeout(() => {
          const rafId = origRaf((ts) => { timers.delete(id); lastFrameTime = ts; cb(ts); });
          timers.set(id, { kind: 'raf', handle: rafId });
        }, delay);
        timers.set(id, { kind: 'timeout', handle: tId });
      }
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      const entry = timers.get(id);
      if (!entry) return;
      timers.delete(id);
      if (entry.kind === 'timeout') window.clearTimeout(entry.handle);
      else origCaf(entry.handle);
    };
  });
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('request', (req) => requestedUrls.push(req.url()));
  page.on('response', (res) => {
    if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`);
  });

  console.log(`▶ Running E2E Browser Suite against ${url}...`);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 25000 });
  await page.waitForTimeout(800);

  // 1. Party Select Screen: Logo + Settings Persistence from Start Screen into Gameplay
  await check('Party Select logo loads & Settings audio change persists into gameplay', async () => {
    const logoOk = await page.evaluate(() => {
      const img = document.querySelector('.ps-studio-logo');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    });
    assert.equal(logoOk, true, 'Ichthyosaur Studios logo failed to load');

    await page.click('#ps-settings-btn');
    await page.waitForSelector('[data-settings-tab="audio"]');
    await page.click('[data-settings-tab="audio"]');
    await page.evaluate(() => {
      const sl = document.querySelector('#slider-music-vol');
      sl.value = '35';
      sl.dispatchEvent(new Event('input', { bubbles: true }));
      sl.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.click('#modal-close-btn');
    await page.click('#ps-begin-btn');
    await page.waitForSelector('#hud-region-btn', { timeout: 15000 });
    await page.waitForTimeout(1800);

    const volPct = await page.evaluate(() => Math.round(window.__MONT_GAME__.store.state.settings.musicVolume * 100));
    assert.equal(volPct, 35, `Expected musicVolume 35% to persist after entering game, got ${volPct}%`);
  });

  // 2. Exploration Shot #1 (Montaillou) + Notification Stack + Walk + Well + Bench + Interior Enter/Exit + Save Slot 3
  await check('Exploration movement, notification stack, well, bench, interior enter/exit, save slot 3 & Montaillou QA screenshot', async () => {
    // Wait for initial world shaders & streaming to settle, then verify center-screen notifications stack upward and shift down on dismiss
    await page.waitForSelector('#controls-hint-pill', { timeout: 10000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      g.eventBus.emit('banter:show', { speaker: 'Alaric', text: 'Watch the square ahead.' });
      g.eventBus.emit('banter:show', { speaker: 'Mireille', text: 'Keep your eyes on the well and stalls.' });
      g.store.notifyToast('Stacked toast notice', 'info');
    });
    const stacked = await page.evaluate(() => {
      const r = (el) => el ? { top: Math.round(el.getBoundingClientRect().top), bottom: Math.round(el.getBoundingClientRect().bottom) } : null;
      const banters = Array.from(document.querySelectorAll('.banter-ribbon'));
      return { hint: r(document.querySelector('#controls-hint-pill')), b0: r(banters[0]), b1: r(banters[1]), t0: r(document.querySelector('.toast-banner')) };
    });
    assert.ok(stacked.hint && stacked.b0 && stacked.b1 && stacked.t0, `Expected 4 stacked center notifications: ${JSON.stringify(stacked)}`);
    assert.ok(stacked.b0.bottom <= stacked.hint.top - 4 && stacked.b1.bottom <= stacked.b0.top - 4 && stacked.t0.bottom <= stacked.b1.top - 4, `Center notifications overlapped: ${JSON.stringify(stacked)}`);
    await page.click('#dismiss-hint-btn', { force: true });
    await page.locator('.banter-ribbon .banter-close-btn').first().click({ force: true });
    await page.waitForFunction(() => {
      const b = document.querySelector('.banter-ribbon');
      return Boolean(b && b.getBoundingClientRect().bottom >= window.innerHeight - 84);
    }, null, { timeout: 5500 });
    const shifted = await page.evaluate(() => {
      const b = document.querySelector('.banter-ribbon');
      return { top: b ? Math.round(b.getBoundingClientRect().top) : null, count: document.querySelectorAll('.banter-ribbon').length };
    });
    assert.equal(shifted.count, 1, 'Expected remaining upper banter after dismissing lower items');
    assert.ok(shifted.top !== null && shifted.top > stacked.b1.top + 60, `Upper banter failed to shift down cleanly: ${JSON.stringify(shifted)}`);
    await page.evaluate(() => {
      document.querySelectorAll('.banter-ribbon, .toast-banner').forEach((el) => el.click());
      window.__MONT_GAME__.eventBus.emit('camera:focusHero');
    });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'refactor_qa_01_montaillou.png') });

    // Verify RuneScape-style arrow-key camera rotation (ArrowLeft/Right yaw, ArrowUp/Down pitch, 0 target pan)
    const waitFrames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))));
    const camBefore = await page.evaluate(() => {
      const cs = window.__MONT_GAME__.sceneMgr.camState;
      return { yaw: cs.desiredYaw, pitch: cs.desiredPitch, tx: cs.desiredTarget.x, tz: cs.desiredTarget.z };
    });
    await page.keyboard.down('ArrowLeft'); await waitFrames(); await page.keyboard.up('ArrowLeft');
    const camAfterLeft = await page.evaluate(() => {
      const cs = window.__MONT_GAME__.sceneMgr.camState;
      return { yaw: cs.desiredYaw, pitch: cs.desiredPitch, tx: cs.desiredTarget.x, tz: cs.desiredTarget.z };
    });
    await page.keyboard.down('ArrowUp'); await waitFrames(); await page.keyboard.up('ArrowUp');
    const camAfterUp = await page.evaluate(() => {
      const cs = window.__MONT_GAME__.sceneMgr.camState;
      return { yaw: cs.desiredYaw, pitch: cs.desiredPitch, tx: cs.desiredTarget.x, tz: cs.desiredTarget.z };
    });
    assert.ok(camAfterLeft.yaw < camBefore.yaw - 0.08, `ArrowLeft did not rotate yaw clockwise: ${camBefore.yaw} -> ${camAfterLeft.yaw}`);
    assert.ok(camAfterUp.pitch > camAfterLeft.pitch + 0.05, `ArrowUp did not raise camera pitch: ${camAfterLeft.pitch} -> ${camAfterUp.pitch}`);
    assert.ok(Math.hypot(camAfterUp.tx - camBefore.tx, camAfterUp.tz - camBefore.tz) < 0.01, `Arrow keys unexpectedly panned camera target: (${camBefore.tx},${camBefore.tz}) -> (${camAfterUp.tx},${camAfterUp.tz})`);
    await page.evaluate(({ yaw, pitch }) => {
      const cs = window.__MONT_GAME__.sceneMgr.camState;
      cs.desiredYaw = cs.yaw = yaw; cs.desiredPitch = cs.pitch = pitch;
    }, camBefore);

    // Verify Château hover outline uses exact building scale (not 1.15x hit-proxy scale)
    const chateauOutline = await page.evaluate(async () => {
      const g = window.__MONT_GAME__, ow = g.streamer.activeZone;
      const idx = ow.instances.findIndex((i) => i.asset === 'bldg_montaillou_chateau');
      if (idx < 0) return null;
      const inst = ow.instances[idx];
      g.streamer.setHoverPick({ kind: 'portal', point: { x: inst.x, y: inst.y, z: inst.z }, instanceIndex: idx, instance: inst });
      await new Promise((r) => setTimeout(r, 200));
      const res = { instScale: inst.scale || 1, outlineScale: g.streamer.hoverOutlineMesh.scale.x, visible: g.streamer.hoverOutlineMesh.visible };
      g.streamer.clearHoverHighlight();
      return res;
    });
    assert.ok(chateauOutline && chateauOutline.visible && Math.abs(chateauOutline.outlineScale - chateauOutline.instScale) < 1e-4, `Château outline scale mismatch: ${JSON.stringify(chateauOutline)}`);

    // Verify fixed 16-light pool, static prop/window light anchors, dynamic handheld lantern, and day->night intensity boost
    const nightLightCheck = await page.evaluate(async () => {
      const g = window.__MONT_GAME__, wait2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const setHour = async (h) => { g.store.state.timeOfDayHours = h; g.eventBus.emit('time:changed', { hours: h }); await wait2(); };
      const origH = g.store.state.timeOfDayHours;
      await setHour(12.0);
      const daySum = g.streamer.sharedPointLights.reduce((s, l) => s + l.intensity, 0);
      const daySun = g.sceneMgr.sunLight.intensity;
      await setHour(22.0);
      const nightActive = g.streamer.sharedPointLights.filter((l) => l.intensity > 0.5).length;
      const nightSum = g.streamer.sharedPointLights.reduce((s, l) => s + l.intensity, 0);
      const nightSun = g.sceneMgr.sunLight.intensity;
      const poolLen = g.streamer.sharedPointLights.length;
      const anchorCount = g.streamer.lightAnchors.length;
      const dynCount = g.streamer.dynamicLightAnchors.length;
      const origDist = g.sceneMgr.camState.dist;
      g.streamer.updateActiveLightPool(g.sceneMgr.camState.target.x, g.sceneMgr.camState.target.z, performance.now() * 0.001, 95, true);
      const zoomedOutWorldLights = g.streamer.activeWorldLightCount;
      g.streamer.updateActiveLightPool(g.sceneMgr.camState.target.x, g.sceneMgr.camState.target.z, performance.now() * 0.001, origDist, true);
      await setHour(origH);
      return { poolLen, anchorCount, dynCount, daySum, nightSum, nightActive, daySun, nightSun, zoomedOutWorldLights };
    });
    assert.equal(nightLightCheck.poolLen, 8, `Expected fixed 8-light pool, got ${nightLightCheck.poolLen}`);
    assert.ok(nightLightCheck.anchorCount >= 40, `Expected >=40 overworld static light anchors, got ${nightLightCheck.anchorCount}`);
    assert.ok(nightLightCheck.dynCount >= 1, `Expected >=1 dynamic character light (Mireille lantern staff), got ${nightLightCheck.dynCount}`);
    assert.ok(nightLightCheck.nightActive >= 6, `Expected >=6 active point lights in Montaillou at night, got ${nightLightCheck.nightActive}`);
    assert.ok(nightLightCheck.zoomedOutWorldLights >= 28, `Expected >=28 zoomed-out GPU world lights in Montaillou at night, got ${nightLightCheck.zoomedOutWorldLights}`);
    assert.ok(nightLightCheck.nightSum > nightLightCheck.daySum * 4, `Expected night point-light total (${nightLightCheck.nightSum.toFixed(1)}) > 4x midday (${nightLightCheck.daySum.toFixed(1)})`);
    assert.ok(nightLightCheck.nightSun < nightLightCheck.daySun * 0.4, `Expected night moon directional light (${nightLightCheck.nightSun.toFixed(2)}) < 40% of midday sun (${nightLightCheck.daySun.toFixed(2)})`);

    // Verify character plate tiny XP bars render directly under Lv and reflect XP progress
    const xpBarCheck = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      g.store.state.party[0].xp = 90;
      g.store.emitChange();
      const chips = Array.from(document.querySelectorAll('.party-chip')).map((chip) => {
        const b = chip.querySelector('.party-chip-lvl b')?.getBoundingClientRect();
        const tr = chip.querySelector('.party-chip-xp-track')?.getBoundingClientRect();
        const hp = chip.querySelector('.hp-bar-track')?.getBoundingClientRect();
        const fillW = chip.querySelector('.party-chip-xp-fill')?.style.width || '';
        return { okPos: Boolean(b && tr && hp && tr.top >= b.bottom - 1 && tr.bottom <= hp.top && tr.width >= 20), fillW };
      });
      g.store.state.party[0].xp = 0;
      g.store.emitChange();
      return chips;
    });
    assert.equal(xpBarCheck.length, 3, 'Expected 3 party character plates');
    assert.ok(xpBarCheck.every((c) => c.okPos), `Character plate XP bar positioning failed: ${JSON.stringify(xpBarCheck)}`);
    assert.equal(xpBarCheck[0].fillW, '50%', `Expected 90/180 XP to render 50% width, got ${xpBarCheck[0].fillW}`);

    // Save clean exploration state to Slot 3 for Bug #2 test later
    const saved = await page.evaluate(() => window.__MONT_GAME__.store.save(3, true));
    assert.equal(saved, true);

    // Project a fractional sub-tile point near an open cobblestone tile to prove clicks snap strictly to the 1x1 grid
    const walkTarget = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      g.sceneMgr.updateCamera(0.016);
      const h = g.store.state.party[0], z = g.streamer.activeZone;
      const cands = [[0.37, 3.62], [-1.37, 3.62], [1.37, 3.62], [0.37, 4.62], [-1.63, 2.62], [1.63, 2.62]];
      for (const [ox, oz] of cands) {
        const gx = Math.round(h.gridX) + ox, gz = Math.round(h.gridZ) + oz;
        const gy = z ? z.height[Math.round(gz) * z.width + Math.round(gx)] : 0;
        const p = g.sceneMgr.camera.position.clone().set(gx, gy, gz).project(g.sceneMgr.camera);
        const pick = g.streamer.pickAtNDC(p.x, p.y, g.sceneMgr.camera);
        if (pick?.kind === 'ground') {
          return {
            x: h.gridX, z: h.gridZ,
            sx: Math.round((p.x * 0.5 + 0.5) * window.innerWidth),
            sy: Math.round((-p.y * 0.5 + 0.5) * window.innerHeight),
          };
        }
      }
      const gx = Math.round(h.gridX) + 0.37, gz = Math.round(h.gridZ) + 3.62;
      const gy = z ? z.height[Math.round(gz) * z.width + Math.round(gx)] : 0;
      const p = g.sceneMgr.camera.position.clone().set(gx, gy, gz).project(g.sceneMgr.camera);
      return { x: h.gridX, z: h.gridZ, sx: Math.round((p.x * 0.5 + 0.5) * window.innerWidth), sy: Math.round((-p.y * 0.5 + 0.5) * window.innerHeight) };
    });
    await page.mouse.click(walkTarget.sx, walkTarget.sy);
    await page.waitForFunction(() => {
      const g = window.__MONT_GAME__;
      const paths = g.explorationCtrl.heroPaths, cursors = g.explorationCtrl.heroCursors;
      if (!paths || paths.length === 0) return false;
      for (let i = 0; i < g.store.state.party.length; i++) {
        if (paths[i] && (cursors[i] ?? 0) < paths[i].length) return false;
      }
      return true;
    }, null, { timeout: 25000 });
    await page.waitForTimeout(250);
    const afterParty = await page.evaluate(() => window.__MONT_GAME__.store.state.party.map((h) => ({ x: h.gridX, z: h.gridZ })));
    assert.ok(Math.hypot(afterParty[0].x - walkTarget.x, afterParty[0].z - walkTarget.z) > 0.5, 'Party leader did not move on ground click');
    for (let i = 0; i < afterParty.length; i++) {
      assert.ok(Math.abs(afterParty[i].x - Math.round(afterParty[i].x)) < 1e-4 && Math.abs(afterParty[i].z - Math.round(afterParty[i].z)) < 1e-4, `Party[${i}] off-grid at (${afterParty[i].x},${afterParty[i].z})`);
    }
    assert.equal(new Set(afterParty.map((p) => `${p.x},${p.z}`)).size, afterParty.length, `Party members stacked on duplicate tiles: ${JSON.stringify(afterParty)}`);

    // Hover & click nearest Montaillou street bench (southern street) -> verify selected hero walks over and sits, keeps integer grid, then stands cleanly
    const benchPt = await page.evaluate(() => {
      const g = window.__MONT_GAME__, h = g.store.state.party[0];
      const proxies = g.streamer.benchHitProxies.filter((p) => p.userData?.instance?.asset === 'prop_street_lantern_bench');
      proxies.sort((a, b) => Math.hypot(a.position.x - h.gridX, a.position.z - h.gridZ) - Math.hypot(b.position.x - h.gridX, b.position.z - h.gridZ));
      const bp = proxies[0];
      if (!bp) return null;
      const s = bp.userData.benchTarget;
      g.sceneMgr.focusPoint(s.seatX, s.groundY - 0.35, s.seatZ, true);
      g.sceneMgr.camState.yaw = g.sceneMgr.camState.desiredYaw = s.seatYaw + 0.55;
      g.sceneMgr.camState.pitch = g.sceneMgr.camState.desiredPitch = 0.48;
      g.sceneMgr.camState.dist = g.sceneMgr.camState.desiredDist = 5.5;
      g.sceneMgr.update(0.016);
      const v = g.sceneMgr.camera.position.clone().copy(bp.position).project(g.sceneMgr.camera);
      return { seatKey: s.seatKey, sx: Math.round((v.x * 0.5 + 0.5) * window.innerWidth), sy: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight) };
    });
    assert.ok(benchPt, 'No Montaillou street bench proxy found for E2E sitting check');
    await page.waitForTimeout(200);
    await page.mouse.move(benchPt.sx, benchPt.sy);
    await page.waitForTimeout(180);
    const benchTip = await page.evaluate(() => document.querySelector('.world-hover-tooltip')?.textContent || '');
    assert.ok(benchTip.includes('Click to Sit'), `Expected bench hover tooltip to include "Click to Sit", got "${benchTip}"`);
    await page.mouse.click(benchPt.sx, benchPt.sy);
    await page.waitForFunction(() => Boolean(window.__MONT_GAME__.streamer.getHeroSeat(0)), null, { timeout: 30000 });
    const seatedGrid = await page.evaluate(() => ({ x: window.__MONT_GAME__.store.state.party[0].gridX, z: window.__MONT_GAME__.store.state.party[0].gridZ }));
    assert.ok(Number.isInteger(seatedGrid.x) && Number.isInteger(seatedGrid.z), `Seated hero off-grid: ${JSON.stringify(seatedGrid)}`);
    await page.waitForTimeout(250);
    await page.mouse.click(benchPt.sx, benchPt.sy);
    await page.waitForFunction(() => !window.__MONT_GAME__.streamer.getHeroSeat(0), null, { timeout: 8000 });
    await page.evaluate(() => document.querySelectorAll('.toast-banner').forEach((el) => el.click()));

    // Hover & click Montaillou Village Well -> verify Well Interaction Card opens & Drink restores HP
    const wellPt = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const wp = g.streamer.wellHitProxies.find((p) => p.userData?.wellTarget?.region === 'montaillou');
      if (!wp) return null;
      const w = wp.userData.wellTarget;
      g.store.state.party[0].hp = Math.max(10, g.store.state.party[0].maxHp - 18);
      g.store.emitChange();
      g.sceneMgr.focusPoint(w.x, w.baseY + 0.85, w.z, true);
      g.sceneMgr.camState.yaw = g.sceneMgr.camState.desiredYaw = 0.55;
      g.sceneMgr.camState.pitch = g.sceneMgr.camState.desiredPitch = 0.48;
      g.sceneMgr.camState.dist = g.sceneMgr.camState.desiredDist = 5.4;
      g.sceneMgr.update(0.016);
      const v = g.sceneMgr.camera.position.clone().set(w.x, w.baseY + 1.35, w.z).project(g.sceneMgr.camera);
      return { preHp: g.store.state.party[0].hp, sx: Math.round((v.x * 0.5 + 0.5) * window.innerWidth), sy: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight) };
    });
    assert.ok(wellPt, 'No Montaillou Village Well proxy found for E2E check');
    await page.waitForTimeout(200);
    await page.mouse.move(wellPt.sx, wellPt.sy);
    await page.waitForTimeout(180);
    const wellTip = await page.evaluate(() => document.querySelector('.world-hover-tooltip')?.textContent || '');
    assert.ok(wellTip.includes('Montaillou Village Well') && wellTip.includes('Click to Drink'), `Unexpected well tooltip: "${wellTip}"`);
    await page.mouse.click(wellPt.sx, wellPt.sy);
    await page.waitForSelector('[data-well-action="drink"]', { timeout: 35000 });
    await page.click('[data-well-action="drink"]');
    await page.waitForTimeout(250);
    const postWell = await page.evaluate(() => ({ modal: window.__MONT_GAME__.store.state.activeModal, hp: window.__MONT_GAME__.store.state.party[0].hp, maxHp: window.__MONT_GAME__.store.state.party[0].maxHp }));
    assert.equal(postWell.modal, 'none', 'Well card did not close after drinking');
    assert.ok(postWell.hp > wellPt.preHp && postWell.hp <= postWell.maxHp, `Expected well drink to heal hero (${wellPt.preHp} -> ${postWell.hp})`);
    await page.evaluate(() => document.querySelectorAll('.toast-banner').forEach((el) => el.click()));

    // Hover & click Montaillou Village Produce Stall -> verify stall shop opens & buying Warm Rye Loaf works
    const stallPt = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const sp = g.streamer.stallHitProxies.find((p) => p.userData?.stallTarget?.region === 'montaillou');
      if (!sp) return null;
      const s = sp.userData.stallTarget;
      g.sceneMgr.focusPoint(s.x, s.baseY - 0.1, s.z, true);
      g.sceneMgr.camState.yaw = g.sceneMgr.camState.desiredYaw = s.yaw - 0.38;
      g.sceneMgr.camState.pitch = g.sceneMgr.camState.desiredPitch = 0.52;
      g.sceneMgr.camState.dist = g.sceneMgr.camState.desiredDist = 4.6;
      g.sceneMgr.update(0.016);
      const cosY = Math.cos(s.yaw), sinY = Math.sin(s.yaw);
      let chosen = null;
      for (const dy of [2.02, 1.65, 1.25]) {
        for (const lx of [0, -0.7, 0.7, -0.4, 0.4]) {
          const v = g.sceneMgr.camera.position.clone().set(s.x + lx * cosY, s.baseY + dy, s.z - lx * sinY).project(g.sceneMgr.camera);
          if (g.streamer.pickAtNDC(v.x, v.y, g.sceneMgr.camera)?.kind === 'stall') { chosen = v; break; }
        }
        if (chosen) break;
      }
      const v = chosen ?? g.sceneMgr.camera.position.clone().set(s.x, s.baseY + 2.0, s.z).project(g.sceneMgr.camera);
      return {
        preGold: g.store.state.gold, preQty: g.store.getItemQty('con_hearth_bread'),
        sx: Math.round((v.x * 0.5 + 0.5) * window.innerWidth), sy: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight),
      };
    });
    assert.ok(stallPt, 'No Montaillou Village Produce Stall proxy found for E2E check');
    await page.waitForTimeout(200);
    await page.mouse.move(stallPt.sx, stallPt.sy);
    await page.waitForTimeout(180);
    const stallTip = await page.evaluate(() => document.querySelector('.world-hover-tooltip')?.textContent || '');
    assert.ok(stallTip.includes('Village Produce Stall') && stallTip.includes('Click to Browse Wares'), `Unexpected stall tooltip: "${stallTip}"`);
    await page.mouse.click(stallPt.sx, stallPt.sy);
    await page.waitForSelector('[data-buy-id="con_hearth_bread"]', { timeout: 45000 });
    await page.click('[data-buy-id="con_hearth_bread"]');
    await page.waitForTimeout(200);
    const postStall = await page.evaluate(() => ({
      shopId: window.__MONT_GAME__.store.state.activeShopId,
      gold: window.__MONT_GAME__.store.state.gold,
      breadQty: window.__MONT_GAME__.store.getItemQty('con_hearth_bread'),
    }));
    assert.equal(postStall.shopId, 'stall_montaillou_produce');
    assert.equal(postStall.gold, stallPt.preGold - 10, `Expected stall purchase to spend 10g (${stallPt.preGold} -> ${postStall.gold})`);
    assert.equal(postStall.breadQty, stallPt.preQty + 1);
    await page.click('#modal-close-btn');
    await page.evaluate(() => {
      document.querySelectorAll('.toast-banner').forEach((el) => el.click());
      window.__MONT_GAME__.eventBus.emit('camera:focusHero');
    });
    await page.waitForTimeout(200);

    // Enter a Montaillou building interior -> verify Exit button -> click Exit back to overworld
    const intInfo = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const ow = g.streamer.worldData.zones.overworld;
      const idx = ow.instances.findIndex((i) => i.asset === 'bldg_parish_rectory' && i.region === 'montaillou');
      if (idx < 0) return null;
      g.store.setZone(`int_bldg_${idx}`, 7, 10, 'montaillou');
      return { idx, zone: g.store.state.zone };
    });
    assert.ok(intInfo && intInfo.zone.startsWith('int_bldg_'), 'Failed to enter Parish Rectory interior');
    await page.waitForSelector('#hud-exit-interior-btn', { timeout: 8000 });
    await page.waitForTimeout(600);
    await page.click('#hud-exit-interior-btn');
    await page.waitForTimeout(800);
    const backZone = await page.evaluate(() => window.__MONT_GAME__.store.state.zone);
    assert.equal(backZone, 'overworld', 'Exit button did not return to overworld');
  });

  // 3. Dialogue -> Shop -> 3-Tier Smithy Tempering (Bug #3) -> Bag & 3D Paper-Doll Armory Shot #4
  await check('Dialogue -> Smithy Forge Tempering (+2 ATK) -> Bag 3D Paper-Doll & Armory QA screenshot', async () => {
    // Verify clicking on walkable ground outside dialogue card implicitly leaves dialogue and starts walking
    await page.evaluate(() => {
      window.__MONT_GAME__.eventBus.emit('dialogue:open', { dialogueId: 'dlg_pierre_shepherd' });
    });
    await page.waitForSelector('.dialogue-card', { timeout: 5000 });
    const clickTarget = await page.evaluate(() => {
      const g = window.__MONT_GAME__, h = g.store.state.party[0], rect = document.querySelector('.dialogue-card')?.getBoundingClientRect();
      const cam = g.sceneMgr.camera, cw = window.innerWidth, ch = window.innerHeight;
      const maxY = rect ? Math.min(ch * 0.48, rect.top - 40) : ch * 0.42;
      for (const fx of [0.5, 0.38, 0.62, 0.28, 0.72]) {
        for (const fy of [0.36, 0.28, 0.44, 0.22]) {
          const sx = Math.round(cw * fx), sy = Math.round(Math.min(maxY, ch * fy));
          if (sy < 96) continue;
          const ndcX = (sx / cw) * 2 - 1, ndcY = -(sy / ch) * 2 + 1;
          const pick = g.streamer.pickAtNDC(ndcX, ndcY, cam);
          if (pick?.kind === 'ground' && Math.hypot(pick.point.x - h.gridX, pick.point.z - h.gridZ) >= 1.8) {
            return { sx, sy, startX: h.gridX, startZ: h.gridZ };
          }
        }
      }
      return null;
    });
    assert.ok(clickTarget, 'Could not find clickable ground tile above dialogue card');
    await page.mouse.click(clickTarget.sx, clickTarget.sy);
    await page.waitForTimeout(300);
    const afterDlgMove = await page.evaluate(({ startX, startZ }) => {
      const g = window.__MONT_GAME__, h = g.store.state.party[0];
      const moved = Math.hypot(h.gridX - startX, h.gridZ - startZ);
      const hasPath = (g.explorationCtrl?.heroPaths?.[0]?.length ?? 0) > 0;
      return { mode: g.store.state.mode, activeDialogueId: g.store.state.activeDialogueId, hasCard: Boolean(document.querySelector('.dialogue-card')), moved, hasPath };
    }, clickTarget);
    assert.equal(afterDlgMove.mode, 'exploration', `Expected click-to-move to leave dialogue, got mode=${afterDlgMove.mode}`);
    assert.equal(afterDlgMove.activeDialogueId, null, 'activeDialogueId must clear on implicit click-to-move leave');
    assert.equal(afterDlgMove.hasCard, false, 'Dialogue card must close on implicit click-to-move leave');
    assert.ok(afterDlgMove.moved > 0.05 || afterDlgMove.hasPath, `Expected hero to move after clicking ground out of dialogue (moved=${afterDlgMove.moved.toFixed(3)})`);

    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      g.store.state.gold = 500;
      g.eventBus.emit('dialogue:open', { dialogueId: 'dlg_blacksmith_guilhem' });
    });
    await page.waitForSelector('#dlg-shop-btn', { timeout: 5000 });
    await page.click('#dlg-shop-btn');
    await page.waitForSelector('[data-stab="forge"]', { timeout: 5000 });
    await page.click('[data-stab="forge"]');
    await page.waitForSelector('[data-temper-id]', { timeout: 5000 });

    const preAtk = await page.evaluate(() => window.__MONT_GAME__.store.state.party[0].attackBonus);
    await page.locator('[data-temper-id]').first().click();
    await page.waitForTimeout(300);
    const postAtk = await page.evaluate(() => window.__MONT_GAME__.store.state.party[0].attackBonus);
    assert.equal(postAtk, preAtk + 2, `Expected +1 weapon temper to grant +2 ATK (${preAtk} -> ${postAtk})`);

    await page.click('#modal-close-btn');
    await page.click('[data-open-modal="bag"]');
    await page.waitForSelector('#paperdoll-3d-host canvas', { timeout: 10000 });
    await page.click('[data-equip-slot="weapon"]');
    await page.waitForTimeout(800);

    // Verify tempered weapon pill reflects +2 ATK in UI and stance toggle works
    const uiCheck = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const h = g.store.state.party[0];
      const tier = g.store.state.temperedLevels[h.weaponId] || 0;
      const pills = document.querySelector('.rpg-inspector-stats')?.textContent || '';
      const canvas = document.querySelector('#paperdoll-3d-host canvas');
      return { tier, pills, hasCanvas: Boolean(canvas && canvas.width > 0) };
    });
    assert.equal(uiCheck.tier, 1);
    assert.equal(uiCheck.hasCanvas, true, '3D Armory Paper-Doll canvas not active');
    assert.ok(uiCheck.pills.includes('ATK'), `Inspector pills missing ATK: ${uiCheck.pills}`);

    await page.click('#paperdoll-stance-btn');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'refactor_qa_04_armory.png') });

    // Verify drag-to-unequip weapon into satchel cell, quick-unequip armor, grid-gap drag-to-unequip, and clean re-equip
    const dragBetween = async (srcSel, dstSel) => {
      const a = await page.locator(srcSel).boundingBox();
      const b = await page.locator(dstSel).boundingBox();
      assert.ok(a && b, `Missing drag boxes for ${srcSel} -> ${dstSel}`);
      await page.mouse.move(a.x + a.width * 0.5, a.y + a.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.5, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(160);
    };
    const origGear = await page.evaluate(() => ({ w: window.__MONT_GAME__.store.state.party[0].weaponId, a: window.__MONT_GAME__.store.state.party[0].torsoId }));
    await dragBetween('[data-equip-slot="weapon"]', '[data-bag-slot="30"]');
    const afterDragWpn = await page.evaluate(() => ({ w: window.__MONT_GAME__.store.state.party[0].weaponId, slot30: window.__MONT_GAME__.store.state.bagSlots[30] }));
    assert.equal(afterDragWpn.w, '', 'Dragging weapon to satchel slot 30 failed to unequip weapon');
    assert.equal(afterDragWpn.slot30, origGear.w, `Expected unequipped weapon in slot 30, got ${afterDragWpn.slot30}`);

    await page.click('[data-quick-unequip="torso"]');
    await page.waitForTimeout(160);
    const afterClickArm = await page.evaluate(() => ({ a: window.__MONT_GAME__.store.state.party[0].torsoId, inBag: window.__MONT_GAME__.store.state.bagSlots.includes(window.__MONT_GAME__.store.state.inventory.find((e) => e.itemId === 'arm_fluted_cuirass')?.itemId ?? '') }));
    assert.equal(afterClickArm.a, '', 'Clicking quick-unequip X on torso failed to unequip torso');
    assert.equal(afterClickArm.inBag, true, 'Unequipped torso missing from satchel');

    // Re-equip weapon by dragging back onto weapon slot, then drag onto #rpg-item-grid padding to verify grid-container unequip
    await dragBetween('[data-bag-slot="30"]', '[data-equip-slot="weapon"]');
    const reEqWpn = await page.evaluate(() => window.__MONT_GAME__.store.state.party[0].weaponId);
    assert.equal(reEqWpn, origGear.w, 'Dragging weapon back onto weapon slot failed to re-equip');
    const wBox = await page.locator('[data-equip-slot="weapon"]').boundingBox();
    const gBox = await page.locator('#rpg-item-grid').boundingBox();
    assert.ok(wBox && gBox, 'Missing weapon or grid bounding box');
    await page.mouse.move(wBox.x + wBox.width * 0.5, wBox.y + wBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(gBox.x + 3, gBox.y + 3, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(160);
    const afterPadDrop = await page.evaluate(() => window.__MONT_GAME__.store.state.party[0].weaponId);
    assert.equal(afterPadDrop, '', 'Dragging weapon onto satchel grid padding failed to unequip');

    // Restore Alaric's weapon & armor so combat check starts with full loadout
    await page.evaluate(({ w, a }) => {
      window.__MONT_GAME__.store.equipItem(w, 0);
      window.__MONT_GAME__.store.equipItem(a, 0);
    }, origGear);
    await page.waitForTimeout(200);
    await page.click('#modal-close-btn');
  });

  // 4. World Map Fast Travel to Valfoix + Bridge View Shot #2 + Draw Call Performance Check
  await check('World Map fast travel to Valfoix, draw calls < 250 & Valfoix/Bridge QA screenshot', async () => {
    await page.click('#hud-map-btn');
    await page.waitForSelector('#world-map-canvas', { timeout: 5000 });
    await page.click('[data-travel-region="valfoix"]');
    await page.waitForTimeout(2200);

    // Focus camera near the main stone bridge outside Valfoix gate for clear visual verification
    const perfInfo = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const ow = g.streamer.worldData.zones.overworld;
      const bridges = ow.instances.filter((i) => i.asset === 'terrain_stone_bridge');
      const valReg = g.streamer.worldData.regions.find((r) => r.id === 'valfoix');
      let best = bridges[0];
      let bestD = Infinity;
      for (const b of bridges) {
        const d = Math.hypot(b.x - (valReg?.cam.x ?? 120), b.z - (valReg?.cam.z ?? 120));
        if (d < bestD) { bestD = d; best = b; }
      }
      if (best) {
        g.sceneMgr.focusPoint(best.x, best.y + 1.0, best.z, true);
        g.sceneMgr.camState.desiredDist = 22;
      }
      const valStallIds = g.streamer.stallHitProxies
        .map((p) => p.userData?.stallTarget)
        .filter((s) => s && s.region === 'valfoix')
        .map((s) => s.shopId);
      return { region: g.store.state.currentRegionId, calls: g.sceneMgr.renderer.info.render.calls, bridgeFound: Boolean(best), valStallIds };
    });
    assert.equal(perfInfo.region, 'valfoix');
    assert.ok(new Set(perfInfo.valStallIds).size >= 5, `Expected >= 5 distinct Valfoix market stalls, got ${JSON.stringify(perfInfo.valStallIds)}`);
    assert.ok(perfInfo.calls < 250, `Expected draw calls < 250, got ${perfInfo.calls}`);
    await page.waitForTimeout(1600);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'refactor_qa_02_valfoix_bridge.png') });
    console.log(`         Valfoix draw calls = ${perfInfo.calls}`);

    // Read Valfoix Market Bounty Board -> verify Journal opens automatically highlighting newly added contracts
    const bountyPt = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      document.querySelectorAll('.toast-banner, .banter-ribbon').forEach((el) => el.click());
      const b = g.streamer.activeZone.instances.find((i) => i.asset === 'terrain_bounty_board');
      const pk = g.streamer.activeZone.pickups?.find((p) => p.kind === 'bounty');
      if (!b || !pk) return null;
      const by = g.streamer.activeZone.height[Math.round(b.z) * g.streamer.activeZone.width + Math.round(b.x)] ?? b.y ?? 0;
      g.sceneMgr.focusPoint(b.x, by - 0.1, b.z, true);
      g.sceneMgr.camState.yaw = g.sceneMgr.camState.desiredYaw = (b.yaw || 0) - 0.3;
      g.sceneMgr.camState.pitch = g.sceneMgr.camState.desiredPitch = 0.52;
      g.sceneMgr.camState.dist = g.sceneMgr.camState.desiredDist = 4.6;
      g.sceneMgr.update(0.016);
      let chosen = null;
      for (const dy of [0.85, 0.55, 0.3]) {
        for (const ox of [0, -0.3, 0.3]) {
          const v = g.sceneMgr.camera.position.clone().set(pk.x + ox, by + dy, pk.z).project(g.sceneMgr.camera);
          if (g.streamer.pickAtNDC(v.x, v.y, g.sceneMgr.camera)?.pickup?.kind === 'bounty') { chosen = v; break; }
        }
        if (chosen) break;
      }
      const v = chosen ?? g.sceneMgr.camera.position.clone().set(pk.x, by + 0.55, pk.z).project(g.sceneMgr.camera);
      return { sx: Math.round((v.x * 0.5 + 0.5) * window.innerWidth), sy: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight) };
    });
    assert.ok(bountyPt, 'Valfoix Market Bounty Board not found for E2E check');
    await page.waitForTimeout(200);
    await page.mouse.move(bountyPt.sx, bountyPt.sy);
    await page.waitForTimeout(180);
    const bountyTip = await page.evaluate(() => document.querySelector('.world-hover-tooltip')?.textContent || '');
    assert.ok(bountyTip.includes('Valfoix Market Bounty Board') && bountyTip.includes('Click to Read Bounties'), `Unexpected bounty tooltip: "${bountyTip}"`);
    await page.mouse.click(bountyPt.sx, bountyPt.sy);
    await page.waitForSelector('.bounty-journal-banner', { timeout: 30000 });
    const bountyRes = await page.evaluate(() => ({
      modal: window.__MONT_GAME__.store.state.activeModal,
      banner: document.querySelector('.bounty-journal-banner')?.textContent || '',
      spotIds: Array.from(document.querySelectorAll('.quest-card-spotlight')).map((el) => el.getAttribute('data-quest-id')),
      badges: Array.from(document.querySelectorAll('.quest-card-spotlight .quest-new-badge')).map((el) => el.textContent?.trim()),
    }));
    assert.equal(bountyRes.modal, 'journal', 'Reading Bounty Board did not open Journal');
    assert.ok(bountyRes.banner.includes('New Contract'), `Expected Bounty Board banner to announce added contracts, got "${bountyRes.banner}"`);
    assert.equal(bountyRes.spotIds.length, 3, `Expected 3 spotlighted Bounty Board quests, got ${JSON.stringify(bountyRes.spotIds)}`);
    assert.ok(bountyRes.badges.every((b) => b === '✨ New Bounty'), `Expected New Bounty badges, got ${JSON.stringify(bountyRes.badges)}`);
    await page.click('#modal-close-btn');
    await page.waitForTimeout(200);

    // Blacksmith anvil-station AI + forging strike & Tavern Keeper upright tankard + Troubadour chest-cradled lute IK regression locks
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const idx = g.streamer.worldData.zones.overworld.instances.findIndex((i) => i.asset === 'terrain_smithy_forge');
      g.store.setZone(`int_bldg_${idx}`, 7, 10, 'valfoix');
    });
    await page.waitForFunction(() => {
      const sp = Array.from(window.__MONT_GAME__.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_blacksmith');
      if (!sp) return false;
      let ok = false; sp.group.traverse((o) => { if (o.isBone && o.name === 'rHand' && o.children.length > 0) ok = true; });
      return ok;
    }, null, { timeout: 15000 });
    await page.waitForTimeout(700);
    const smithCycle = await page.evaluate(() => new Promise((resolve) => {
      const t0 = performance.now();
      let smithMinY = Infinity, smithMaxY = -Infinity, bestStrike = null, sawHigh = false;
      const step = () => {
        const sp = Array.from(window.__MONT_GAME__.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_blacksmith');
        if (sp) {
          sp.group.updateMatrixWorld(true);
          const bones = {}; sp.group.traverse((o) => { if (o.isBone) bones[o.name] = o; });
          const wMesh = bones.rHand?.children?.[0];
          if (wMesh) {
            let minY = Infinity, maxY = -Infinity, sx = 0, sz = 0, cnt = 0;
            const v = sp.group.position.clone();
            wMesh.traverse((o) => {
              if (!o.isMesh || !o.geometry) return;
              const pa = o.geometry.getAttribute('position');
              for (let i = 0; i < pa.count; i++) {
                const lz = pa.getZ(i);
                if (lz > 0.22) {
                  v.set(pa.getX(i), pa.getY(i), lz).applyMatrix4(o.matrixWorld);
                  if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
                  sx += v.x; sz += v.z; cnt++;
                }
              }
            });
            const st = { index: sp.index, x: sp.group.position.x, z: sp.group.position.z, yaw: sp.group.rotation.y, minY, maxY, cx: sx / (cnt || 1), cz: sz / (cnt || 1) };
            if (maxY > smithMaxY) smithMaxY = maxY;
            if (maxY > 1.55) sawHigh = true;
            if (sawHigh && minY < smithMinY) { smithMinY = minY; bestStrike = st; }
          }
        }
        if ((sawHigh && bestStrike && smithMinY < 1.15) || performance.now() - t0 > 3600) {
          resolve({ smithMinY, smithMaxY, bestStrike, sawHigh });
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }));
    const { smithMinY, smithMaxY, bestStrike: smithStrike } = smithCycle;
    assert.ok(smithStrike && Math.cos(smithStrike.yaw) < -0.85, `Blacksmith not facing anvil at workstation: ${JSON.stringify(smithCycle)}`);
    assert.ok(smithStrike.cx >= 6.65 && smithStrike.cx <= 7.40 && smithStrike.cz >= 4.80 && smithStrike.cz <= 5.38 && smithMinY >= 0.88 && smithMinY <= 1.28, `Blacksmith hammer strike missed anvil face: ${JSON.stringify(smithCycle)}`);
    assert.ok(smithMaxY > 1.50, `Blacksmith forging cycle lacks high wind-up (maxY=${smithMaxY.toFixed(2)})`);
    // Verify dialogue stops hammering & turns toward hero in resting stance
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const sp = Array.from(g.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_blacksmith');
      if (sp) g.livingWorld?.setDialogueNpc?.(sp.index);
      g.store.state.mode = 'dialogue';
    });
    await page.waitForFunction(() => {
      const sp = Array.from(window.__MONT_GAME__.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_blacksmith');
      if (!sp) return false;
      sp.group.updateMatrixWorld(true);
      const bones = {}; sp.group.traverse((o) => { if (o.isBone) bones[o.name] = o; });
      const wMesh = bones.rHand?.children?.[0];
      let maxY = -Infinity; const v = sp.group.position.clone();
      wMesh?.traverse((o) => { if (!o.isMesh || !o.geometry) return; const pa = o.geometry.getAttribute('position'); for (let i = 0; i < pa.count; i++) { v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(o.matrixWorld); if (v.y > maxY) maxY = v.y; } });
      return Math.cos(sp.group.rotation.y) > 0.35 && maxY < 1.18;
    }, null, { timeout: 5000 });
    const smithRest = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const sp = Array.from(g.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_blacksmith');
      sp.group.updateMatrixWorld(true);
      const bones = {}; sp.group.traverse((o) => { if (o.isBone) bones[o.name] = o; });
      const wMesh = bones.rHand?.children?.[0];
      let maxY = -Infinity; const v = sp.group.position.clone();
      wMesh?.traverse((o) => { if (!o.isMesh || !o.geometry) return; const pa = o.geometry.getAttribute('position'); for (let i = 0; i < pa.count; i++) { v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(o.matrixWorld); if (v.y > maxY) maxY = v.y; } });
      g.store.state.mode = 'exploration'; g.livingWorld?.setDialogueNpc?.(null);
      return { yaw: sp.group.rotation.y, maxY };
    });
    assert.ok(Math.cos(smithRest.yaw) > 0.35 && smithRest.maxY < 1.18, `Blacksmith did not settle into resting pose facing hero during dialogue: ${JSON.stringify(smithRest)}`);

    // Golden Fleece Tavern: verify upright tankard & chest-cradled two-hand IK lute
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const idx = g.streamer.worldData.zones.overworld.instances.findIndex((i) => i.asset === 'terrain_tavern_inn');
      g.store.setZone(`int_bldg_${idx}`, 7, 10, 'valfoix');
    });
    await page.waitForFunction(() => {
      const g = window.__MONT_GAME__;
      const gsp = Array.from(g.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_tavern_keeper');
      const bsp = Array.from(g.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_bard_troubadour');
      if (!gsp || !bsp) return false;
      let okG = false, okB = false;
      gsp.group.traverse((o) => { if (o.isBone && o.name === 'rHand' && o.children.length > 0) okG = true; });
      bsp.group.traverse((o) => { if (o.isBone && o.name === 'chest' && o.children.some((c) => c.type === 'Group')) okB = true; });
      return okG && okB;
    }, null, { timeout: 15000 });
    await page.waitForTimeout(300);
    const tavernPropDiag = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const gsp = Array.from(g.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_tavern_keeper');
      const bsp = Array.from(g.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'npc_bard_troubadour');
      gsp.group.updateMatrixWorld(true); bsp.group.updateMatrixWorld(true);
      const gb = {}, bb = {};
      gsp.group.traverse((o) => { if (o.isBone) gb[o.name] = o; });
      bsp.group.traverse((o) => { if (o.isBone) bb[o.name] = o; });
      const tankUp = gsp.group.position.clone().set(0, 0, 1).transformDirection(gb.rHand.children[0].matrixWorld);
      const lute = bb.chest.children.find((c) => c.type === 'Group');
      const posOf = (o) => { const m = o.matrixWorld.elements; return { x: m[12], y: m[13], z: m[14] }; };
      const pChest = posOf(bb.chest), pLute = posOf(lute);
      const nrm = bsp.group.position.clone().set(0, 0, 1).transformDirection(lute.matrixWorld);
      const fwd = { x: Math.sin(bsp.group.rotation.y), z: Math.cos(bsp.group.rotation.y) };
      const neckPt = bsp.group.position.clone().set(0.24, -0.008, 0.016).applyMatrix4(lute.matrixWorld);
      const lGrip = bsp.group.position.clone().set(-0.034, -0.098, 0).applyMatrix4(bb.lHand.matrixWorld);
      return {
        tankUpY: tankUp.y,
        luteY: pLute.y,
        distToChest: Math.hypot(pLute.x - pChest.x, pLute.y - pChest.y, pLute.z - pChest.z),
        soundboardFwdDot: nrm.x * fwd.x + nrm.z * fwd.z,
        lHandToNeck: lGrip.distanceTo(neckPt),
      };
    });
    assert.ok(tavernPropDiag.tankUpY > 0.94, `Tavern keeper tankard not upright (upY=${tavernPropDiag.tankUpY.toFixed(3)})`);
    assert.ok(tavernPropDiag.luteY >= 1.02 && tavernPropDiag.luteY <= 1.35 && tavernPropDiag.distToChest < 0.28, `Bard lute not cradled at chest: ${JSON.stringify(tavernPropDiag)}`);
    assert.ok(tavernPropDiag.soundboardFwdDot > 0.75 && tavernPropDiag.lHandToNeck < 0.08, `Bard lute facing/fretting IK regressed: ${JSON.stringify(tavernPropDiag)}`);
    await page.click('#hud-exit-interior-btn');
    await page.waitForFunction(() => window.__MONT_GAME__.store.state.zone === 'overworld', null, { timeout: 10000 });
    await page.waitForTimeout(450);

    // Contrapposto idle stance & natural negative-space arm hang regression lock across party heroes
    const heroStances = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      return g.streamer.heroMeshes.map((hm) => {
        hm.updateMatrixWorld(true);
        const b = {}; hm.traverse((o) => { if (o.isBone) b[o.name] = o; });
        const posOf = (o) => { const m = o.matrixWorld.elements; return { x: m[12], y: m[13], z: m[14] }; };
        const pL = posOf(b.lFoot), pR = posOf(b.rFoot);
        return {
          footDist: Math.hypot(pL.x - pR.x, pL.z - pR.z),
          armAsym: Math.abs(b.lUA.rotation.x - b.rUA.rotation.x) + Math.abs(b.lFA.rotation.x - b.rFA.rotation.x),
          lUAz: b.lUA.rotation.z, rUAz: b.rUA.rotation.z,
          lThy: b.lTh.rotation.y, rThy: b.rTh.rotation.y,
        };
      });
    });
    for (const hs of heroStances) {
      assert.ok(hs.footDist >= 0.22, `Hero stance feet too narrow/parallel: ${JSON.stringify(hs)}`);
      assert.ok(hs.armAsym > 0.05, `Hero idle arms mirrored/symmetric: ${JSON.stringify(hs)}`);
      assert.ok(hs.lUAz >= 0.06 && hs.lUAz <= 0.28 && hs.rUAz <= -0.06 && hs.rUAz >= -0.28, `Hero arm abduction outside natural range: ${JSON.stringify(hs)}`);
      assert.ok(hs.lThy > 0.08 && hs.rThy < -0.08, `Hero feet missing external turnout: ${JSON.stringify(hs)}`);
    }

    // Rebuilt anatomical skeleton mesh & undead pickaxe clearance regression lock
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const sk = g.streamer.worldData.zones.overworld.instances.find((i) => i.asset === 'enemy_skeletal_miner');
      if (sk) g.eventBus.emit('party:teleported', { x: Math.round(sk.x), z: Math.round(sk.z) + 4 });
    });
    await page.waitForFunction(() => {
      const sp = Array.from(window.__MONT_GAME__.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'enemy_skeletal_miner');
      if (!sp) return false;
      let ok = false; sp.group.traverse((o) => { if (o.isBone && o.name === 'rHand' && o.children.length > 0) ok = true; });
      return ok;
    }, null, { timeout: 15000 });
    const skelCheck = await page.evaluate(() => {
      const sp = Array.from(window.__MONT_GAME__.streamer.spawnedProps.values()).find((p) => p.inst?.asset === 'enemy_skeletal_miner');
      sp.group.updateMatrixWorld(true);
      const b = {}; sp.group.traverse((o) => { if (o.isBone) b[o.name] = o; });
      let skelVerts = 0, strayPubic = 0;
      sp.group.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        const pa = o.geometry.getAttribute('position');
        skelVerts = pa.count;
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          if (Math.abs(x) < 0.05 && y > 0.78 && y < 0.87 && z > 0.025) strayPubic++;
        }
      });
      let wMinY = Infinity; const v = sp.group.position.clone();
      b.rHand?.children?.[0]?.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const pa = o.geometry.getAttribute('position');
        for (let i = 0; i < pa.count; i++) { v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(o.matrixWorld); if (v.y < wMinY) wMinY = v.y; }
      });
      return { skelVerts, strayPubic, pickaxeMinRelY: wMinY - sp.group.position.y };
    });
    assert.ok(skelCheck.skelVerts >= 2600 && skelCheck.strayPubic === 0, `Skeleton mesh regressed: ${JSON.stringify(skelCheck)}`);
    assert.ok(skelCheck.pickaxeMinRelY > 0.25, `Skeleton pickaxe clipping foot/ground: ${JSON.stringify(skelCheck)}`);
  });

  // 5. Tactical Combat Flow + Shot #3 + Bug #2 (mid-combat save reload scrub) + Bug #1 (wipe spawn)
  await check('Tactical combat, Free Power, Guard, End Turn, Bug #2 overlay scrub & Bug #1 wipe spawn', async () => {
    // Fast-travel to Pine Crossroads where enemies patrol, start skirmish
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const reg = g.streamer.worldData.regions.find((r) => r.id === 'pine_crossroads');
      const sx = reg?.spawnX ?? reg?.cam.x ?? 120;
      const sz = reg?.spawnZ ?? reg?.cam.z ?? 120;
      g.eventBus.emit('party:teleported', { x: sx, z: sz });
    });
    await page.waitForTimeout(1400);

    // Crossbow orientation, two-handed fore-stock grip & anatomical wrist regression lock
    await page.waitForFunction(() => {
      const g = window.__MONT_GAME__;
      const list = Array.from(g.streamer.spawnedProps.values());
      const sp = list.find((p) => p.inst?.asset === 'enemy_brigand_archer' && p.inst?.region === 'pine_crossroads')
        ?? list.find((p) => p.inst?.asset === 'enemy_brigand_archer');
      if (!sp) return false;
      if (!sp.loaded) g.streamer.forceStreamNow(sp.group.position.x, sp.group.position.z);
      let rHand = null;
      sp.group.traverse((o) => { if (o.isBone && o.name === 'rHand') rHand = o; });
      return Boolean(sp.loaded && rHand?.children?.[0]);
    }, null, { timeout: 12000 });
    const xbowDiag = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const list = Array.from(g.streamer.spawnedProps.values());
      const sp = list.find((p) => p.inst?.asset === 'enemy_brigand_archer' && p.inst?.region === 'pine_crossroads')
        ?? list.find((p) => p.inst?.asset === 'enemy_brigand_archer');
      if (!sp) return null;
      g.streamer.forceStreamNow(sp.group.position.x, sp.group.position.z);
      sp.group.updateMatrixWorld(true);
      const bones = {};
      sp.group.traverse((o) => { if (o.isBone) bones[o.name] = o; });
      const wMesh = bones.rHand?.children?.[0];
      if (!wMesh || !bones.lHand || !bones.lFA || !bones.rFA) return { waiting: true };
      const yaw = sp.group.rotation.y, fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      const posOf = (o) => { const m = o.matrixWorld.elements; return { x: m[12], y: m[13], z: m[14] }; };
      const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
      const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
      const len = (a) => Math.hypot(a.x, a.y, a.z);
      const pRoot = posOf(sp.group), pRH = posOf(bones.rHand), pLH = posOf(bones.lHand);
      let minFwdRoot = Infinity, maxFwdRoot = -Infinity, maxFwdRH = -Infinity;
      const vTmp = sp.group.position.clone();
      wMesh.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        const pa = o.geometry.getAttribute('position');
        for (let i = 0; i < pa.count; i++) {
          vTmp.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(o.matrixWorld);
          const fr = dot(sub(vTmp, pRoot), fwd), fh = dot(sub(vTmp, pRH), fwd);
          if (fr < minFwdRoot) minFwdRoot = fr;
          if (fr > maxFwdRoot) maxFwdRoot = fr;
          if (fh > maxFwdRH) maxFwdRH = fh;
        }
      });
      const ikTgt = sp.group.position.clone().set(0.014, -0.16, 0.014).applyMatrix4(wMesh.matrixWorld);
      const lPalm = sp.group.position.clone().set(-0.032, -0.088, 0).applyMatrix4(bones.lHand.matrixWorld);
      const wristDeg = (fa, hd) => {
        const d = sub(posOf(hd), posOf(fa)), dl = len(d) || 1;
        const m = hd.matrixWorld.elements, hl = Math.hypot(m[4], m[5], m[6]) || 1;
        return Math.acos(Math.max(-1, Math.min(1, ((d.x / dl) * (-m[4] / hl) + (d.y / dl) * (-m[5] / hl) + (d.z / dl) * (-m[6] / hl))))) * 180 / Math.PI;
      };
      const out = {
        minFwdRoot, maxFwdRoot, maxFwdRH,
        distLPalm: len(sub(ikTgt, lPalm)),
        rWristDeg: wristDeg(bones.rFA, bones.rHand),
        lWristDeg: wristDeg(bones.lFA, bones.lHand),
      };
      g.streamer.forceStreamNow(g.sceneMgr.camState.target.x, g.sceneMgr.camState.target.z);
      return out;
    });
    assert.ok(xbowDiag && !xbowDiag.waiting, `Brigand Crossbowman rig/weapon did not load in pine_crossroads: ${JSON.stringify(xbowDiag)}`);
    assert.ok(xbowDiag.minFwdRoot > 0.08 && xbowDiag.maxFwdRoot > 0.65 && xbowDiag.maxFwdRH > 0.40, `Crossbow not pointing forward clear of hip: ${JSON.stringify(xbowDiag)}`);
    assert.ok(xbowDiag.distLPalm < 0.08, `Left hand not gripping crossbow fore-stock (gap=${xbowDiag.distLPalm.toFixed(3)}m)`);
    assert.ok(xbowDiag.rWristDeg < 28 && xbowDiag.lWristDeg < 55, `Contorted crossbow wrist angle: ${JSON.stringify(xbowDiag)}`);

    // 11-asset zero-floating-rock regression lock: every loaded rock/outcrop island must be grounded or touch a grounded cluster
    const floatingRocks = await page.evaluate(async () => {
      const s = window.__MONT_GAME__.streamer;
      const names = [
        'rock_limestone_spire_crag', 'rock_flat_stepping_outcrop', 'rock_jagged_slate_ridge', 'rock_mossy_forest_boulders',
        'rock_overhanging_ledge_shelter', 'rock_river_gorge_slabs', 'rock_scree_talus_pile', 'rock_silver_vein_quarry_crag',
        'rock_snow_capped_alpine_tor', 'rock_split_cleft_boulder', 'terrain_boulder_outcrop',
      ];
      const bad = [];
      for (const nm of names) {
        const tpl = await s.loadModelTemplate(nm);
        const all = [];
        tpl.scene.traverse((o) => {
          if (!o.isMesh || !o.geometry) return;
          const pa = o.geometry.getAttribute('position'); if (!pa || !pa.count) return;
          const n = pa.count, p = new Int32Array(n).map((_, i) => i), wm = new Map();
          const fn = (a) => { while (p[a] !== a) a = p[a] = p[p[a]]; return a; };
          const un = (a, b) => { const ra = fn(a), rb = fn(b); if (ra !== rb) p[rb] = ra; };
          for (let i = 0; i < n; i++) { const k = `${Math.round(pa.getX(i) * 40)},${Math.round(pa.getY(i) * 40)},${Math.round(pa.getZ(i) * 40)}`; if (wm.has(k)) un(wm.get(k), i); else wm.set(k, i); }
          const ix = o.geometry.getIndex(), tl = ix ? ix.count : n;
          for (let t = 0; t + 2 < tl; t += 3) { const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, c = ix ? ix.getX(t + 2) : t + 2; un(a, b); un(b, c); }
          const mp = new Map(), isOverlay = /flock|metal|emissive/i.test(o.material?.name || '');
          for (let i = 0; i < n; i++) {
            const r = fn(i); let u = mp.get(r);
            if (!u) { u = { isOverlay, minY: 1e9, maxY: -1e9, minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9, v: 0 }; mp.set(r, u); all.push(u); }
            const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); u.v++;
            if (x < u.minX) u.minX = x; if (x > u.maxX) u.maxX = x; if (y < u.minY) u.minY = y; if (y > u.maxY) u.maxY = y; if (z < u.minZ) u.minZ = z; if (z > u.maxZ) u.maxZ = z;
          }
        });
        for (const u of all) if (!u.isOverlay && u.minY > 0.05 && u.minY <= 0.65) bad.push({ nm, minY: +u.minY.toFixed(3), maxY: +u.maxY.toFixed(3), v: u.v });
      }
      return bad;
    });
    assert.deepEqual(floatingRocks, [], `Found floating low-elevation rock shards: ${JSON.stringify(floatingRocks)}`);

    // Sculpted blacksmith & interior weapon-rack halberd + flush bellows rivet regression lock
    const rackDiag = await page.evaluate(async () => {
      const s = window.__MONT_GAME__.streamer;
      const scanMetal = async (assetName) => {
        const tpl = await s.loadModelTemplate(assetName);
        const islands = [];
        tpl.scene.traverse((o) => {
          if (!o.isMesh || !o.geometry || !/metal/i.test(o.material?.name || '')) return;
          const pa = o.geometry.getAttribute('position'); if (!pa || !pa.count) return;
          const n = pa.count, p = new Int32Array(n).map((_, i) => i), wm = new Map();
          const fn = (a) => { while (p[a] !== a) a = p[a] = p[p[a]]; return a; };
          const un = (a, b) => { const ra = fn(a), rb = fn(b); if (ra !== rb) p[rb] = ra; };
          for (let i = 0; i < n; i++) { const k = `${Math.round(pa.getX(i) * 500)},${Math.round(pa.getY(i) * 500)},${Math.round(pa.getZ(i) * 500)}`; if (wm.has(k)) un(wm.get(k), i); else wm.set(k, i); }
          const ix = o.geometry.getIndex(), tl = ix ? ix.count : n;
          for (let t = 0; t + 2 < tl; t += 3) { const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, c = ix ? ix.getX(t + 2) : t + 2; un(a, b); un(b, c); }
          const mp = new Map();
          for (let i = 0; i < n; i++) {
            const r = fn(i); let u = mp.get(r);
            if (!u) { u = { minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, minZ: 1e9, maxZ: -1e9, tris: 0 }; mp.set(r, u); islands.push(u); }
            const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
            if (x < u.minX) u.minX = x; if (x > u.maxX) u.maxX = x; if (y < u.minY) u.minY = y; if (y > u.maxY) u.maxY = y; if (z < u.minZ) u.minZ = z; if (z > u.maxZ) u.maxZ = z;
          }
          for (let t = 0; t + 2 < tl; t += 3) mp.get(fn(ix ? ix.getX(t) : t)).tris++;
        });
        return islands;
      };
      const extIsl = await scanMetal('terrain_smithy_forge');
      const extHalb = extIsl.filter((u) => u.minX > 0.78 && u.minY > 1.18 && u.minZ > 0.62);
      const extRivets = extIsl.filter((u) => u.maxZ < -0.10 && u.minZ > -0.60 && u.minX > 0.10 && u.maxX < 0.56 && (u.maxX - u.minX) < 0.05 && (u.maxY - u.minY) < 0.05);
      const intIsl = await scanMetal('int_blacksmith_smithy');
      const intHalb = intIsl.filter((u) => u.maxX < -3.85 && u.minY > 1.80 && u.minZ > -1.30 && u.maxZ < -0.95);
      const barIsl = await scanMetal('bldg_valfoix_watch_barracks');
      const barLeftBlade = barIsl.filter((u) => u.minZ > 1.24 && u.minX < -0.95 && u.maxX > -1.05 && (u.maxX - u.minX) > 0.10);
      return {
        extTris: extHalb.reduce((a, u) => a + u.tris, 0),
        extBoxes: extHalb.filter((u) => u.tris === 12 && (u.maxX - u.minX) > 0.08).length,
        extRivetCount: extRivets.length,
        extRivetMaxY: Math.max(...extRivets.map((u) => u.maxY)),
        extInnerRivetMinY: Math.min(...extRivets.filter((u) => u.maxX < 0.25).map((u) => u.minY)),
        extOuterRivetY: Math.max(...extRivets.filter((u) => u.minX > 0.45).map((u) => u.minY)),
        intTris: intHalb.reduce((a, u) => a + u.tris, 0),
        intBoxes: intHalb.filter((u) => u.tris === 12 && (u.maxX - u.minX) > 0.10).length,
        barLeftMaxX: barLeftBlade.length ? Math.max(...barLeftBlade.map((u) => u.maxX)) : 0,
      };
    });
    assert.ok(rackDiag.extTris >= 120 && rackDiag.extBoxes === 0, `Smithy exterior rack halberd still blocky: ${JSON.stringify(rackDiag)}`);
    assert.ok(rackDiag.extRivetCount === 6 && rackDiag.extRivetMaxY <= 1.23 && rackDiag.extOuterRivetY <= 1.13 && rackDiag.extInnerRivetMinY > rackDiag.extOuterRivetY + 0.05, `Smithy bellows rivets floating: ${JSON.stringify(rackDiag)}`);
    assert.ok(rackDiag.intTris >= 240 && rackDiag.intBoxes === 0, `Smithy interior rack polearms still blocky: ${JSON.stringify(rackDiag)}`);
    assert.ok(rackDiag.barLeftMaxX < -0.865 && rackDiag.barLeftMaxX > -1.00, `Barracks left halberd touches adjacent spearhead: ${JSON.stringify(rackDiag)}`);

    const started = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const leader = g.store.state.party[0];
      const near = g.streamer.findNearbyEnemies(leader.gridX, leader.gridZ, 50);
      if (near.length === 0) return false;
      g.eventBus.emit('combat:start', { enemyInstanceIndices: near.slice(0, 3), regionId: 'pine_crossroads' });
      return true;
    });
    assert.equal(started, true, 'Could not find nearby enemies in pine_crossroads to start combat');
    await page.waitForSelector('#combat-end-turn-btn', { timeout: 10000 });
    await page.waitForTimeout(1200);

    // Capture crisp active combat screenshot
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'refactor_qa_03_combat.png') });

    // Select Free Power via [F] key and verify selection, then use Guard & End Turn
    await page.keyboard.press('f');
    await page.waitForTimeout(250);
    const hasFreeSelected = await page.evaluate(() => {
      const btn = document.querySelector('.free-power-btn.selected');
      return Boolean(btn);
    });
    assert.equal(hasFreeSelected, true, 'Pressing [F] should select Free Power');

    // Auto-advance lock: finishing an attack WITHOUT moving (hasActed=true, hasMoved=false) auto-advances to next hero while keeping the attacker clickable to move!
    const atkFired = await page.evaluate(() => {
      const g = window.__MONT_GAME__, c = g.store.state.combat;
      g.combatCtrl.selectActiveHero(1); // Mireille (ranged mage)
      const h1 = c.units.find((u) => u.isHero && u.heroIndex === 1 && u.hp > 0);
      let hl = g.combatCtrl.highlights.find((t) => t.kind === 'attack_target' && t.targetUid);
      let tgt = hl ? c.units.find((u) => u.uid === hl.targetUid && u.hp > 0) : c.units.find((u) => !u.isHero && u.hp > 0);
      if (!h1 || !tgt) return null;
      if (!hl) {
        tgt.gridX = h1.gridX; tgt.gridZ = h1.gridZ - 2;
        g.combatCtrl.rebuildOverlays();
      }
      g.combatCtrl.handleWorldPick({ kind: 'enemy', point: { x: tgt.gridX, y: 0, z: tgt.gridZ }, instanceIndex: tgt.worldInstanceIndex });
      return { h1Acted: h1.hasActed, h1Moved: h1.hasMoved, activeNow: c.activeHeroIndex, turn: c.turn, timer: g.combatCtrl.autoAdvanceTimer };
    });
    assert.ok(atkFired && atkFired.h1Acted === true && atkFired.h1Moved === false && atkFired.timer > 0, `Mireille attack without moving failed: ${JSON.stringify(atkFired)}`);
    await page.waitForFunction(() => {
      const c = window.__MONT_GAME__.store.state.combat;
      return !c || c.activeHeroIndex !== 1;
    }, null, { timeout: 12000 });
    const afterAdv = await page.evaluate(() => {
      const c = window.__MONT_GAME__.store.state.combat;
      const h1 = c?.units.find((u) => u.isHero && u.heroIndex === 1);
      return { active: c?.activeHeroIndex, turn: c?.turn, h1Acted: h1?.hasActed, h1Moved: h1?.hasMoved };
    });
    assert.equal(afterAdv.active, 2, `Expected auto-advance from Mireille (1) to Benoit (2) after attacking without moving: ${JSON.stringify(afterAdv)}`);
    assert.equal(afterAdv.turn, 'party');
    assert.equal(afterAdv.h1Moved, false);
    // Clicking back on Mireille reactivates her so remaining ground movement is still usable!
    await page.click('.combat-hero-pill[data-combat-hero="1"]');
    const backSel = await page.evaluate(() => {
      const c = window.__MONT_GAME__.store.state.combat;
      const h1 = c?.units.find((u) => u.isHero && u.heroIndex === 1);
      return { active: c?.activeHeroIndex, h1Moved: h1?.hasMoved };
    });
    assert.equal(backSel.active, 1, 'Should be able to click back on Mireille to use remaining movement');
    assert.equal(backSel.h1Moved, false);

    // Guard on Hero 2 & verify always-LOD0 at dist=95
    await page.click('.combat-hero-pill[data-combat-hero="2"]');
    await page.click('#combat-guard-btn');
    await page.waitForTimeout(400);
    const lodZoomCheck = await page.evaluate(() => {
      const g = window.__MONT_GAME__, ca = g.characterAnimator;
      ca.update(0.016, g.sceneMgr.camState.target.x, g.sceneMgr.camState.target.z, performance.now() * 0.001, undefined, 95);
      let lowCount = 0;
      for (const e of ca.globalRigs.values()) if (e.lowLod || e.actor?.lowLod) lowCount++;
      const zm = ca.zoneRigs.get(ca.activeZoneId);
      if (zm) for (const e of zm.values()) if (e.lowLod || e.actor?.lowLod) lowCount++;
      return lowCount;
    });
    assert.equal(lodZoomCheck, 0, `Expected 0 low-LOD actors when zoomed out to dist=95, got ${lodZoomCheck}`);

    await page.click('#combat-end-turn-btn');
    await page.waitForTimeout(2200);

    // Bug #2 Regression Lock: reload Slot 3 mid-combat -> verify 0 orphaned combat overlay children!
    const scrubResult = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      g.store.load(3);
      const getLen = (name) => g.sceneMgr.scene.getObjectByName(name)?.children.length ?? 0;
      return {
        mode: g.store.state.mode,
        combat: g.store.state.combat,
        tiles: g.streamer.getCombatOverlayGroup().children.length,
        beacons: getLen('CombatBeaconGroup'),
        hazards: getLen('CombatHazardGroup'),
        summons: getLen('CombatSummonGroup'),
        statusCues: getLen('CombatStatusCueGroup'),
        hoverPreviews: getLen('CombatHoverPreviewGroup'),
      };
    });
    assert.equal(scrubResult.mode, 'exploration');
    assert.equal(scrubResult.combat, null);
    assert.equal(scrubResult.tiles, 0, 'Orphaned combat tile overlays after mid-combat save reload');
    assert.equal(scrubResult.beacons, 0, 'Orphaned combat beacons after mid-combat save reload');
    assert.equal(scrubResult.hazards, 0, 'Orphaned combat hazards after mid-combat save reload');
    assert.equal(scrubResult.summons, 0, 'Orphaned combat summons after mid-combat save reload');
    assert.equal(scrubResult.statusCues, 0, 'Orphaned combat status cues after mid-combat save reload');
    assert.equal(scrubResult.hoverPreviews, 0, 'Orphaned combat hover previews after mid-combat save reload');

    // Bug #1 Regression Lock: simulated party wipe returns party to procedural Montaillou spawn (NOT stale 96,51)
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const reg = g.streamer.worldData.regions.find((r) => r.id === 'pine_crossroads');
      const sx = reg?.spawnX ?? reg?.cam.x ?? 120;
      const sz = reg?.spawnZ ?? reg?.cam.z ?? 120;
      g.eventBus.emit('party:teleported', { x: sx, z: sz });
      const near = g.streamer.findNearbyEnemies(sx, sz, 50);
      g.eventBus.emit('combat:start', { enemyInstanceIndices: near.slice(0, 2), regionId: 'pine_crossroads' });
      const combat = g.store.state.combat;
      for (const u of combat.units) {
        if (u.isHero) u.hp = 0;
      }
      g.eventBus.emit('combat:endTurn');
    });
    await page.waitForFunction(() => window.__MONT_GAME__.store.state.mode === 'exploration', { timeout: 10000 });
    const wipeResult = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const mont = g.streamer.worldData.regions.find((r) => r.id === 'montaillou');
      const leader = g.store.state.party[0];
      return {
        mode: g.store.state.mode,
        region: g.store.state.currentRegionId,
        distToMontSpawn: Math.hypot(leader.gridX - mont.spawnX, leader.gridZ - mont.spawnZ),
        leaderHp: leader.hp,
      };
    });
    assert.equal(wipeResult.mode, 'exploration');
    assert.equal(wipeResult.region, 'montaillou');
    assert.ok(wipeResult.distToMontSpawn <= 4.0, `Party wipe landed ${wipeResult.distToMontSpawn.toFixed(1)}m from procedural Montaillou spawn`);
    assert.ok(wipeResult.leaderHp > 0, 'Party wipe should revive heroes with positive HP');

    // Passive wildlife attackability lock: non-aggressive on proximity, directly pickable/hoverable, enters beast combat on click
    const wildPt = await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      const deer = g.streamer.spawnedProps.find((p) => p.kind === 'wildlife' && p.inst.asset === 'animal_red_deer');
      if (!deer) return null;
      const dx = deer.group.position.x, dz = deer.group.position.z;
      g.eventBus.emit('party:teleported', { x: Math.round(dx) + 3, z: Math.round(dz) + 2 });
      g.streamer.forceStreamNow(dx, dz, 10);
      return { idx: deer.index };
    });
    assert.ok(wildPt, 'No animal_red_deer spawned in overworld for wildlife E2E check');
    await page.waitForFunction((idx) => {
      const p = window.__MONT_GAME__.streamer.getPropEntry(idx);
      return Boolean(p && p.loaded && p.group.visible);
    }, wildPt.idx, { timeout: 15000 });
    await page.waitForTimeout(300);
    const wildHover = await page.evaluate((idx) => {
      const g = window.__MONT_GAME__;
      const p = g.streamer.getPropEntry(idx), pos = p.group.position;
      g.sceneMgr.focusPoint(pos.x, pos.y + 0.85, pos.z, true);
      g.sceneMgr.camState.pitch = g.sceneMgr.camState.desiredPitch = 0.44;
      g.sceneMgr.camState.dist = g.sceneMgr.camState.desiredDist = 7.2;
      let v = null, pick = null;
      for (const yaw of [0.65, -0.65, 2.35, -2.35, Math.PI, 0]) {
        g.sceneMgr.camState.yaw = g.sceneMgr.camState.desiredYaw = yaw;
        g.sceneMgr.update(0.016);
        v = g.sceneMgr.camera.position.clone().set(pos.x, pos.y + 0.9, pos.z).project(g.sceneMgr.camera);
        pick = g.streamer.pickAtNDC(v.x, v.y, g.sceneMgr.camera);
        if (pick?.kind === 'wildlife' && pick.instanceIndex === idx) break;
      }
      return {
        modeBeforeClick: g.store.state.mode,
        pickKind: pick?.kind, pickIdx: pick?.instanceIndex,
        sx: Math.round((v.x * 0.5 + 0.5) * window.innerWidth), sy: Math.round((-v.y * 0.5 + 0.5) * window.innerHeight),
      };
    }, wildPt.idx);
    assert.equal(wildHover.modeBeforeClick, 'exploration', 'Passive wildlife should not auto-ambush on proximity');
    assert.equal(wildHover.pickKind, 'wildlife', `Expected pickAtNDC to return wildlife, got ${wildHover.pickKind}`);
    assert.equal(wildHover.pickIdx, wildPt.idx);
    await page.mouse.move(wildHover.sx, wildHover.sy);
    await page.waitForTimeout(220);
    const wildTip = await page.evaluate(() => document.querySelector('.world-hover-tooltip')?.textContent || '');
    assert.ok(wildTip.includes('Click to Attack'), `Unexpected wildlife hover tooltip: "${wildTip}"`);
    await page.mouse.click(wildHover.sx, wildHover.sy);
    await page.waitForFunction(() => window.__MONT_GAME__.store.state.mode === 'combat', null, { timeout: 15000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    const animStopCheck = await page.evaluate(() => {
      const g = window.__MONT_GAME__, ca = g.characterAnimator;
      const heroes = [];
      for (let i = 0; i < g.store.state.party.length; i++) {
        const e = ca.globalRigs.get(`hero_${i}`);
        heroes.push({ idx: i, moving: Boolean(e?.moving), actorMoving: Boolean(e?.actor?.moving), moveBlend: Number((e?.actor?.moveBlend ?? 0).toFixed(4)) });
      }
      const bgMoving = [];
      const zm = ca.zoneRigs.get(ca.activeZoneId);
      if (zm) for (const [k, e] of zm.entries()) if (e.moving) bgMoving.push(k);
      return { heroes, bgMoving };
    });
    for (const h of animStopCheck.heroes) {
      assert.equal(h.moving, false, `Hero ${h.idx} stayed moving=true in combat before attacking: ${JSON.stringify(animStopCheck)}`);
      assert.equal(h.actorMoving, false, `Hero ${h.idx} actor.moving=true in combat before attacking: ${JSON.stringify(animStopCheck)}`);
      assert.ok(h.moveBlend < 0.01, `Hero ${h.idx} retained moveBlend=${h.moveBlend} on combat start`);
    }
    assert.equal(animStopCheck.bgMoving.length, 0, `Background actors stayed stuck running in combat: ${JSON.stringify(animStopCheck.bgMoving)}`);
    const wildCombat = await page.evaluate((idx) => {
      const g = window.__MONT_GAME__;
      const stag = g.store.state.combat?.units.find((u) => !u.isHero && u.worldInstanceIndex === idx);
      const res = stag ? { asset: stag.asset, maxHp: stag.maxHp, tier: stag.def?.tier, role: stag.def?.role } : null;
      g.combatCtrl.retreatFromCombat();
      return res;
    }, wildPt.idx);
    // Regression lock: pendingInteraction entering combat inside ExplorationController.update() while companions are mid-stride must never re-enable moving=true
    const midStrideLock = await page.evaluate((idx) => {
      const g = window.__MONT_GAME__, ca = g.characterAnimator, p = g.streamer.getPropEntry(idx);
      if (!p) return null;
      const party = g.store.state.party;
      g.explorationCtrl.heroPaths = party.map((h, i) => (i === 0 ? [] : [{ x: h.gridX + 1, z: h.gridZ }]));
      g.explorationCtrl.heroCursors = party.map(() => 0);
      g.explorationCtrl.pendingInteraction = {
        pick: { kind: 'wildlife', point: p.group.position.clone(), instance: p.inst, instanceIndex: idx },
        targetX: p.group.position.x, targetZ: p.group.position.z, interactRadius: 6.0,
      };
      g.explorationCtrl.update(0.016, performance.now() * 0.001);
      const states = party.map((_, i) => {
        const e = ca.globalRigs.get(`hero_${i}`);
        return { i, moving: Boolean(e?.moving), actorMoving: Boolean(e?.actor?.moving), moveBlend: Number((e?.actor?.moveBlend ?? 0).toFixed(4)) };
      });
      const mode = g.store.state.mode;
      g.combatCtrl.retreatFromCombat();
      return { mode, states };
    }, wildPt.idx);
    assert.ok(midStrideLock && midStrideLock.mode === 'combat', `Mid-stride pendingInteraction failed to start combat: ${JSON.stringify(midStrideLock)}`);
    for (const s of midStrideLock.states) {
      assert.equal(s.moving, false, `Companion ${s.i} left running in combat after mid-stride pendingInteraction: ${JSON.stringify(midStrideLock)}`);
      assert.equal(s.actorMoving, false, `Companion ${s.i} actor left running in combat after mid-stride pendingInteraction: ${JSON.stringify(midStrideLock)}`);
    }
    assert.ok(wildCombat, 'Clicked wildlife did not join combat units');
    assert.equal(wildCombat.asset, 'animal_red_deer');
    assert.equal(wildCombat.maxHp, 36);
    assert.equal(wildCombat.tier, 'beast');
    assert.equal(wildCombat.role, 'Wildlife');

    // Building doorway entry/exit scale lock: villagers never shrink/grow (scale stays strictly 1.0) and exit from the doorstep threshold
    const doorCheck = await page.evaluate(() => {
      const g = window.__MONT_GAME__, lw = g.livingWorld;
      const heroTiles = new Set(g.store.state.party.map((h) => `${Math.round(h.gridX)},${Math.round(h.gridZ)}`));
      let ag = null, d = null;
      for (const a of lw.agents) {
        if (!a.canVisitBuildings || !a.assignedDoors.length) continue;
        const freeDoor = a.assignedDoors.find((dr) => !heroTiles.has(`${dr.doorX},${dr.doorZ}`));
        if (freeDoor) { ag = a; d = freeDoor; break; }
      }
      if (!ag || !d) return null;
      const scales = [];
      ag.curX = d.doorX; ag.curZ = d.doorZ; ag.path = []; ag.pathIdx = 0;
      ag.activeDoor = d; ag.pendingDoor = null; ag.state = 'entering_door'; ag.doorT = 0;
      let steps = 0;
      while (ag.state !== 'inside_building' && steps < 60) {
        lw.update(0.05, steps * 0.05, d.threshX, d.threshZ);
        scales.push(ag.prop.group.scale.x, ag.prop.group.scale.y, ag.prop.group.scale.z);
        steps++;
      }
      const insideVis = ag.prop.group.visible;
      const moved = [];
      for (const o of lw.agents) if (o !== ag && o.curX === d.doorX && o.curZ === d.doorZ) { moved.push([o, o.curX]); o.curX += 200; }
      ag.timer = 0.01;
      lw.update(0.05, 10, d.threshX + 120, d.threshZ + 120); // even off-camera (>74m) must stay scale 1 and not freeze!
      scales.push(ag.prop.group.scale.x, ag.prop.group.scale.y, ag.prop.group.scale.z);
      const startExitDist = Math.hypot(ag.prop.group.position.x - d.threshX, ag.prop.group.position.z - d.threshZ);
      steps = 0;
      while (ag.state === 'exiting_door' && steps < 60) {
        lw.update(0.05, 11 + steps * 0.05, d.threshX + 120, d.threshZ + 120);
        scales.push(ag.prop.group.scale.x, ag.prop.group.scale.y, ag.prop.group.scale.z);
        steps++;
      }
      for (const [o, ox] of moved) o.curX = ox;
      return { insideVis, finalState: ag.state, finalVis: ag.prop.group.visible, startExitDist, minScale: Math.min(...scales), maxScale: Math.max(...scales) };
    });
    assert.ok(doorCheck, 'No building-visiting town villager found for doorway scale lock');
    assert.equal(doorCheck.insideVis, false, 'Villager stayed visible while inside building');
    assert.equal(doorCheck.finalState, 'idle', `Off-camera villager froze in doorway state: ${doorCheck.finalState}`);
    assert.equal(doorCheck.finalVis, true, 'Villager not visible after exiting building');
    assert.ok(doorCheck.startExitDist <= 0.05, `Villager exited ${doorCheck.startExitDist.toFixed(2)}m away from doorstep threshold`);
    assert.equal(doorCheck.minScale, 1, `Villager shrank below 1.0 during building transition (${doorCheck.minScale})`);
    assert.equal(doorCheck.maxScale, 1, `Villager scaled above 1.0 during building transition (${doorCheck.maxScale})`);

    // Foot-locked walking gait regression lock: 60-frame town NPC stride at 1.55 m/s must keep planted feet within <= 0.025m world drift
    const footSlipCheck = await page.evaluate(() => {
      const g = window.__MONT_GAME__, ca = g.characterAnimator, zm = ca.zoneRigs.get(ca.activeZoneId);
      if (!zm) return null;
      let targetEntry = null;
      for (const [k, e] of zm.entries()) {
        if (k.startsWith('ent_') && e.actor?.boneMap?.lFoot && typeof e.actor?.phase === 'number' && e.worldAnchor) { targetEntry = e; break; }
      }
      if (!targetEntry) return null;
      const actor = targetEntry.actor, grp = targetEntry.worldAnchor;
      const origPos = grp.position.clone(), origRotY = grp.rotation.y, origVis = grp.visible, origLow = Boolean(actor.lowLod);
      grp.visible = true; actor.setLowLod?.(false); actor.setCombatMode(false); actor.setSeated?.(false); actor.setWorking?.(false);
      grp.position.set(0, 0, 0); grp.rotation.y = 0;
      const dt = 1 / 60, spd = 1.55;
      actor.setMoving(true, spd / 3.8);
      for (let f = 0; f < 24; f++) { grp.position.z += spd * dt; actor.update(dt, f * dt, grp); }
      const zStart = grp.position.z;
      const st = {
        l: { on: false, minZ: 0, maxZ: 0, minY: 0, maxY: 0, frames: 0 },
        r: { on: false, minZ: 0, maxZ: 0, minY: 0, maxY: 0, frames: 0 },
      };
      let maxDrift = 0, maxYSpread = 0, stanceCount = 0, minStanceY = Infinity, maxSwingY = -Infinity;
      const flush = (s) => {
        if (s.on && s.frames >= 8) {
          stanceCount++;
          maxDrift = Math.max(maxDrift, s.maxZ - s.minZ);
          maxYSpread = Math.max(maxYSpread, s.maxY - s.minY);
        }
        s.on = false; s.frames = 0;
      };
      for (let f = 0; f < 60; f++) {
        grp.position.z += spd * dt;
        actor.update(dt, (24 + f) * dt, grp);
        const uBase = (actor.phase - Math.PI / 2) / (2 * Math.PI);
        for (const [side, bName, off] of [['l', 'lFoot', 0], ['r', 'rFoot', 0.5]]) {
          const uRaw = uBase + off, u = uRaw - Math.floor(uRaw);
          const e = actor.boneMap[bName].matrixWorld.elements;
          const fy = e[13], fz = e[14], s = st[side];
          if (u >= 0.02 && u <= 0.40) {
            if (fy < minStanceY) minStanceY = fy;
            if (!s.on) { s.on = true; s.minZ = s.maxZ = fz; s.minY = s.maxY = fy; s.frames = 1; }
            else {
              if (fz < s.minZ) s.minZ = fz; if (fz > s.maxZ) s.maxZ = fz;
              if (fy < s.minY) s.minY = fy; if (fy > s.maxY) s.maxY = fy;
              s.frames++;
            }
          } else {
            flush(s);
            if (u >= 0.65 && u <= 0.85 && fy > maxSwingY) maxSwingY = fy;
          }
        }
      }
      flush(st.l); flush(st.r);
      const res = {
        rootTravel: grp.position.z - zStart, maxDrift, maxYSpread,
        swingLift: maxSwingY - minStanceY, stanceCount, moveBlend: actor.moveBlend,
      };
      actor.setMoving(false); grp.position.copy(origPos); grp.rotation.y = origRotY; grp.visible = origVis; actor.setLowLod?.(origLow);
      actor.setCombatMode(false); actor.update(0.016, 0, grp);
      return res;
    });
    assert.ok(footSlipCheck, 'No biped town NPC actor found for foot-slip regression check');
    assert.ok(footSlipCheck.rootTravel >= 1.50, `Expected NPC to walk >= 1.50m over 60 frames, got ${footSlipCheck.rootTravel.toFixed(3)}m`);
    assert.ok(footSlipCheck.moveBlend >= 0.99, `Expected walking NPC moveBlend >= 0.99 at 1.55 m/s, got ${footSlipCheck.moveBlend.toFixed(3)}`);
    assert.ok(footSlipCheck.stanceCount >= 2, `Expected >= 2 planted stance windows over 60 frames, got ${footSlipCheck.stanceCount}`);
    assert.ok(footSlipCheck.maxDrift <= 0.025, `Walking NPC foot slid ${footSlipCheck.maxDrift.toFixed(4)}m during stance (limit 0.025m)`);
    assert.ok(footSlipCheck.maxYSpread <= 0.020, `Planted NPC foot bounced ${footSlipCheck.maxYSpread.toFixed(4)}m vertically during stance (limit 0.020m)`);
    assert.ok(footSlipCheck.swingLift >= 0.040, `Swinging NPC foot lifted only ${footSlipCheck.swingLift.toFixed(4)}m above stance (min 0.040m)`);

    // Rebuilt Catacomb Ghoul (goblin slot) manifold geometry & 8-dungeon Hearth relocation lock
    const ghoulMeshDiag = await page.evaluate(async () => {
      const g = window.__MONT_GAME__;
      const owHearths = g.streamer.worldData.zones.overworld.instances.filter((i) => i.asset === 'terrain_hearth_stone').length;
      const dngCount = Object.keys(g.streamer.worldData.zones).filter((k) => k.startsWith('dungeon_')).length;
      const mReg = g.streamer.worldData.regions.find((r) => r.id === 'dungeon_mines');
      g.store.setZone('dungeon_mines', mReg?.spawnX ?? 45, mReg?.spawnZ ?? 79, 'dungeon_mines');
      const sp = g.streamer.spawnedProps.find((p) => p.inst.asset === 'enemy_crypt_ghoul');
      if (!sp) return null;
      g.streamer.forceStreamNow(sp.group.position.x, sp.group.position.z, 12);
      let mesh = null;
      sp.group.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
      if (!mesh) return null;
      const pos = mesh.geometry.getAttribute('position').array, nrm = mesh.geometry.getAttribute('normal').array;
      let bad = 0;
      for (let i = 0; i < pos.length; i++) if (!Number.isFinite(pos[i])) bad++;
      for (let i = 0; i < nrm.length; i++) if (!Number.isFinite(nrm[i])) bad++;
      return { verts: pos.length / 3, tris: mesh.geometry.index.count / 3, bad, owHearths, dngCount };
    });
    assert.ok(ghoulMeshDiag && ghoulMeshDiag.verts >= 3000 && ghoulMeshDiag.tris >= 5500 && ghoulMeshDiag.bad === 0 && ghoulMeshDiag.owHearths === 0 && ghoulMeshDiag.dngCount === 8, `Bad dungeon/Ghoul check: ${JSON.stringify(ghoulMeshDiag)}`);
  });

  // 6. Ground Texture Debug Switcher (live preview mode, presets, per-surface overrides, reset to default)
  await check('Settings Ground Debug Switcher toggles presets, per-surface mixes & resets to default with 0 errors', async () => {
    await page.evaluate(() => { window.__MONT_GAME__.store.setModal('settings'); });
    await page.waitForSelector('[data-settings-tab="ground"]', { timeout: 6000 });
    await page.click('[data-settings-tab="ground"]');
    const liveActive = await page.evaluate(() => document.querySelector('#modal-backdrop')?.classList.contains('lighting-live-mode'));
    assert.equal(liveActive, true, 'Ground tab must enable live-preview backdrop (.lighting-live-mode)');

    const initialGround = await page.evaluate(() => {
      const s = window.__MONT_GAME__.store.state.settings;
      return { preset: s.groundTexturePreset, grass: s.groundGrassStyle, road: s.groundRoadStyle, paved: s.groundPavedStyle, rock: s.groundRockStyle };
    });
    assert.deepEqual(initialGround, { preset: 'autumn_ochre', grass: 'preset', road: 'preset', paved: 'default', rock: 'preset' }, `Unexpected initial ground styling: ${JSON.stringify(initialGround)}`);

    await page.click('[data-settings-pane="ground"] [data-set-ground-preset="pyrenean_detailed"]');
    await page.waitForTimeout(180);
    await page.click('[data-settings-pane="ground"] [data-set-ground-preset="lush_wildflower"]');
    await page.waitForTimeout(180);
    await page.click('[data-ground-surface="groundRoadStyle"][data-ground-style="ochre_stepping"]');
    await page.waitForTimeout(180);

    const mixState = await page.evaluate(() => {
      const s = window.__MONT_GAME__.store.state.settings;
      const badge = document.querySelector('#ground-active-badge')?.textContent || '';
      return { preset: s.groundTexturePreset, road: s.groundRoadStyle, badge };
    });
    assert.equal(mixState.preset, 'lush_wildflower');
    assert.equal(mixState.road, 'ochre_stepping');
    assert.ok(mixState.badge.includes('Custom Mix'), `Expected Custom Mix badge, got "${mixState.badge}"`);

    await page.click('#btn-ground-reset');
    await page.waitForTimeout(150);
    const resetState = await page.evaluate(() => {
      const s = window.__MONT_GAME__.store.state.settings;
      return { preset: s.groundTexturePreset, grass: s.groundGrassStyle, road: s.groundRoadStyle, paved: s.groundPavedStyle, rock: s.groundRockStyle };
    });
    assert.deepEqual(resetState, { preset: 'autumn_ochre', grass: 'preset', road: 'preset', paved: 'default', rock: 'preset' });

    // Switch to Rocks & Cliffs Tab -> verify live-preview mode, 5 rock styles, mountain mode, geology presets & reset
    await page.click('[data-settings-tab="cliffs"]');
    const cliffLive = await page.evaluate(() => document.querySelector('#modal-backdrop')?.classList.contains('lighting-live-mode'));
    assert.equal(cliffLive, true, 'Cliffs tab must enable live-preview backdrop (.lighting-live-mode)');
    const cliffInit = await page.evaluate(() => {
      const s = window.__MONT_GAME__.store.state.settings;
      return { rockStyle: s.rockStyle, mtn: s.mountainRockMode, preset: s.cliffPreset };
    });
    assert.deepEqual(cliffInit, { rockStyle: 'textured_limestone', mtn: 'style', preset: 'auto_regional' });
    for (const stId of ['classic', 'stratified_karst', 'chiseled_slabs', 'painterly_gouache']) {
      await page.click(`[data-settings-pane="cliffs"] [data-set-rock-style="${stId}"]`);
      await page.waitForTimeout(160);
    }
    await page.click('[data-settings-pane="cliffs"] [data-set-mountain-mode="pure_terrain"]');
    await page.waitForTimeout(160);
    await page.click('[data-set-cliff-preset="craggy_slate"]');
    await page.waitForTimeout(160);
    await page.click('[data-set-cliff-preset="mossy_gorge"]');
    await page.waitForTimeout(180);
    const cliffState = await page.evaluate(() => ({
      rockStyle: window.__MONT_GAME__.store.state.settings.rockStyle,
      mtn: window.__MONT_GAME__.store.state.settings.mountainRockMode,
      preset: window.__MONT_GAME__.store.state.settings.cliffPreset,
      cliffMeshes: window.__MONT_GAME__.streamer.terrainGroup?.children?.length ?? 0,
    }));
    assert.deepEqual({ rockStyle: cliffState.rockStyle, mtn: cliffState.mtn, preset: cliffState.preset }, { rockStyle: 'painterly_gouache', mtn: 'pure_terrain', preset: 'mossy_gorge' });
    assert.ok(cliffState.cliffMeshes > 0, 'Expected procedural cliff meshes inside terrainGroup');
    await page.click('#btn-cliff-reset');
    await page.waitForTimeout(160);
    const cliffReset = await page.evaluate(() => {
      const s = window.__MONT_GAME__.store.state.settings;
      return { rockStyle: s.rockStyle, mtn: s.mountainRockMode, preset: s.cliffPreset, customized: s.cliffCustomized };
    });
    assert.deepEqual(cliffReset, { rockStyle: 'textured_limestone', mtn: 'style', preset: 'auto_regional', customized: false });

    // Switch to Water Style Switcher Tab on overworld -> verify live-preview mode, 5 presets, waterfall toggle & reset
    await page.evaluate(() => {
      const g = window.__MONT_GAME__;
      if (g.store.state.zone !== 'overworld') {
        const reg = g.streamer.worldData.regions.find((r) => r.id === 'valfoix');
        g.store.setZone('overworld', reg?.spawnX ?? 237, reg?.spawnZ ?? 215, 'valfoix');
      }
      if (g.store.state.activeModal !== 'settings') g.store.setModal('settings');
    });
    await page.waitForSelector('[data-settings-tab="water"]', { timeout: 6000 });
    await page.click('[data-settings-tab="water"]');
    const waterLive = await page.evaluate(() => document.querySelector('#modal-backdrop')?.classList.contains('lighting-live-mode'));
    assert.equal(waterLive, true, 'Water tab must enable live-preview backdrop (.lighting-live-mode)');
    const waterInit = await page.evaluate(() => {
      const g = window.__MONT_GAME__, wf = g.streamer.getWaterfallGroups();
      return { preset: g.getWaterPreset(), classicVis: wf.classic?.visible, curvedVis: wf.curved?.visible };
    });
    assert.equal(waterInit.preset, 'dark_age_slate', `Expected default water preset dark_age_slate, got ${waterInit.preset}`);
    assert.equal(waterInit.classicVis, false, 'Classic waterfalls must be hidden under Dark-Age Slate default');
    assert.equal(waterInit.curvedVis, true, '3D curved waterfalls must be visible under Dark-Age Slate default');

    await page.click('[data-settings-pane="water"] [data-set-water-preset="classic"]');
    await page.waitForTimeout(120);
    const classicState = await page.evaluate(() => {
      const g = window.__MONT_GAME__, wf = g.streamer.getWaterfallGroups();
      return { preset: g.getWaterPreset(), classicVis: wf.classic?.visible, curvedVis: wf.curved?.visible };
    });
    assert.equal(classicState.preset, 'classic');
    assert.equal(classicState.classicVis, true, 'Classic waterfalls must show under Classic');
    assert.equal(classicState.curvedVis, false, 'Curved waterfalls must hide under Classic');

    await page.click('[data-settings-pane="water"] [data-set-water-preset="crystal_jade"]');
    await page.waitForTimeout(120);
    const jadeState = await page.evaluate(() => {
      const g = window.__MONT_GAME__, wf = g.streamer.getWaterfallGroups();
      return { preset: g.getWaterPreset(), classicVis: wf.classic?.visible, curvedVis: wf.curved?.visible };
    });
    assert.equal(jadeState.preset, 'crystal_jade');
    assert.equal(jadeState.classicVis, false, 'Classic waterfalls must hide under Crystal Jade');
    assert.equal(jadeState.curvedVis, true, '3D curved waterfalls must show under Crystal Jade');

    await page.click('[data-settings-pane="water"] [data-set-water-preset="painterly_storybook"]');
    await page.waitForTimeout(100);
    await page.click('[data-water-toggle="obstacleWakes"]');
    await page.waitForTimeout(100);
    const customWater = await page.evaluate(() => ({
      preset: window.__MONT_GAME__.store.state.settings.waterPreset,
      wakes: window.__MONT_GAME__.store.state.settings.waterParams.obstacleWakes,
      badge: document.querySelector('#water-active-badge')?.textContent || '',
    }));
    assert.equal(customWater.preset, 'painterly_storybook');
    assert.equal(customWater.wakes, false);
    assert.ok(customWater.badge.includes('Custom'), `Expected Custom water badge, got "${customWater.badge}"`);

    await page.click('#btn-water-reset');
    await page.waitForTimeout(120);
    const waterReset = await page.evaluate(() => {
      const g = window.__MONT_GAME__, wf = g.streamer.getWaterfallGroups();
      return { preset: g.getWaterPreset(), customized: g.store.state.settings.waterCustomized, classicVis: wf.classic?.visible, curvedVis: wf.curved?.visible };
    });
    assert.deepEqual(waterReset, { preset: 'dark_age_slate', customized: false, classicVis: false, curvedVis: true });

    // Also verify the Trees Texture Set Switcher tab live in-game
    await page.waitForSelector('[data-settings-tab="trees"]', { timeout: 6000 });
    await page.click('[data-settings-tab="trees"]');
    const treeLive = await page.evaluate(() => document.querySelector('#modal-backdrop')?.classList.contains('lighting-live-mode'));
    assert.equal(treeLive, true, 'Trees tab must enable live-preview backdrop (.lighting-live-mode)');
    assert.equal(await page.evaluate(() => window.__MONT_GAME__.getTreePreset()), 'pyrenean_pine_oak');
    for (const id of ['classic', 'chiseled_faceted', 'autumn_tapestry']) {
      await page.click(`[data-settings-pane="trees"] [data-set-tree-preset="${id}"]`);
      await page.waitForTimeout(80);
      assert.equal(await page.evaluate(() => window.__MONT_GAME__.getTreePreset()), id);
    }
    await page.evaluate(() => { window.__MONT_GAME__.store.updateTreeParams({ macroScale: 1.45 }); });
    await page.waitForTimeout(80);
    const customTreeBadge = await page.evaluate(() => document.querySelector('#tree-active-badge')?.textContent || '');
    assert.ok(customTreeBadge.includes('Custom'), `Expected Custom tree badge, got "${customTreeBadge}"`);
    await page.click('#btn-tree-reset');
    await page.waitForTimeout(80);
    const treeReset = await page.evaluate(() => ({
      preset: window.__MONT_GAME__.getTreePreset(),
      customized: window.__MONT_GAME__.store.state.settings.treeCustomized,
    }));
    assert.deepEqual(treeReset, { preset: 'pyrenean_pine_oak', customized: false });

    // Live Language Switcher E2E check (while Settings is already open in dungeon_mines before overworld stream)
    await page.waitForSelector('[data-settings-tab="display"]', { timeout: 6000 });
    await page.click('[data-settings-tab="display"]');
    await page.waitForSelector('[data-lang-bar="enm"]', { timeout: 5000 });
    await page.click('[data-lang-bar="enm"]');
    await page.waitForTimeout(220);
    const enmDom = await page.evaluate(() => ({
      lang: window.__MONT_GAME__.getLanguage(),
      htmlLang: document.documentElement.lang,
      settingsTitle: document.querySelector('#settings-modal-root h2')?.textContent || '',
      hudBag: document.querySelector('[data-open-modal="bag"]')?.textContent || '',
    }));
    assert.equal(enmDom.lang, 'enm');
    assert.equal(enmDom.htmlLang, 'enm');
    assert.ok(enmDom.settingsTitle.includes('Ordeynaunce'), `Expected Middle English Settings title, got "${enmDom.settingsTitle}"`);
    assert.ok(enmDom.hudBag.includes('Sachel'), `Expected Middle English HUD Bag button, got "${enmDom.hudBag}"`);

    await page.click('[data-settings-pane="display"] [data-set-lang="oci"]');
    await page.waitForTimeout(220);
    const ociDom = await page.evaluate(() => ({
      lang: window.__MONT_GAME__.getLanguage(),
      htmlLang: document.documentElement.lang,
      settingsTitle: document.querySelector('#settings-modal-root h2')?.textContent || '',
      hudBag: document.querySelector('[data-open-modal="bag"]')?.textContent || '',
    }));
    assert.equal(ociDom.lang, 'oci');
    assert.equal(ociDom.htmlLang, 'oci');
    assert.ok(ociDom.settingsTitle.includes('Reglatges'), `Expected Occitan Settings title, got "${ociDom.settingsTitle}"`);
    assert.ok(ociDom.hudBag.includes('Saquet'), `Expected Occitan HUD Bag button, got "${ociDom.hudBag}"`);

    await page.click('#modal-close-btn');
    await page.click('[data-open-modal="journal"]');
    await page.waitForSelector('[data-jtab="books"]', { timeout: 5000 });
    const jrnDlgCheck = await page.evaluate(() => {
      const hasLegacyDlgTab = Boolean(document.querySelector('[data-jtab="dialogues"]'));
      const hasLaunchDlg = Boolean(document.querySelector('[data-launch-dlg]'));
      const pill = document.querySelector('[data-quest-dlg]');
      const hadLogBefore = Boolean(document.querySelector('.quest-dlg-log'));
      if (pill) pill.click();
      const hasLogAfterToggle = Boolean(document.querySelector('.quest-dlg-log'));
      if (!hasLogAfterToggle && pill) document.querySelector('[data-quest-dlg]')?.click();
      return { hasLegacyDlgTab, hasLaunchDlg, hasPill: Boolean(pill), hadLogBefore, hasLogAfterReopen: Boolean(document.querySelector('.quest-dlg-log')), mode: window.__MONT_GAME__.store.state.mode };
    });
    assert.equal(jrnDlgCheck.hasLegacyDlgTab, false, 'Journal must not have legacy Dialogues replay tab');
    assert.equal(jrnDlgCheck.hasLaunchDlg, false, 'Journal must not launch regular Dialogue modal');
    assert.equal(jrnDlgCheck.hasPill, true, 'Active quest must render linked NPC dialogue pill');
    assert.equal(jrnDlgCheck.hasLogAfterReopen, true, 'Clicking quest dialogue pill must display in-Journal dialogue log');
    assert.equal(jrnDlgCheck.mode, 'exploration', 'Opening quest dialogue log must stay inside Journal without entering dialogue mode');
    await page.click('[data-jtab="books"]');
    await page.waitForTimeout(200);
    const ociBookText = await page.evaluate(() => document.querySelector('.modal-body .font-story')?.textContent || '');
    assert.ok(ociBookText.length > 60 && !/Winter of 1318|This codex entry has not yet/i.test(ociBookText), `Expected Occitan book text, got "${ociBookText.slice(0, 90)}"`);
    await page.click('#modal-close-btn');

    await page.evaluate(() => { window.__MONT_GAME__.store.setModal('settings'); });
    await page.waitForSelector('[data-lang-bar="nl"]', { timeout: 5000 });
    await page.click('[data-lang-bar="nl"]');
    await page.waitForTimeout(200);
    const nlDom = await page.evaluate(() => ({
      lang: window.__MONT_GAME__.getLanguage(),
      htmlLang: document.documentElement.lang,
      settingsTitle: document.querySelector('#settings-modal-root h2')?.textContent || '',
      hudBag: document.querySelector('[data-open-modal="bag"]')?.textContent || '',
    }));
    assert.equal(nlDom.lang, 'nl');
    assert.equal(nlDom.htmlLang, 'nl');
    assert.ok(nlDom.settingsTitle.includes('Instellingen & Kronieken'), `Expected Modern Dutch Settings title, got "${nlDom.settingsTitle}"`);
    assert.ok(nlDom.hudBag.includes('Tas'), `Expected Modern Dutch HUD Bag button, got "${nlDom.hudBag}"`);

    await page.waitForSelector('[data-lang-bar="en"]', { timeout: 5000 });
    await page.click('[data-lang-bar="en"]');
    await page.waitForTimeout(200);
    const restoredEn = await page.evaluate(() => ({
      lang: window.__MONT_GAME__.getLanguage(),
      settingsTitle: document.querySelector('#settings-modal-root h2')?.textContent || '',
      hudBag: document.querySelector('[data-open-modal="bag"]')?.textContent || '',
    }));
    assert.equal(restoredEn.lang, 'en');
    assert.ok(restoredEn.settingsTitle.includes('Settings & Chronicles'), `Expected restored English Settings title, got "${restoredEn.settingsTitle}"`);
    assert.ok(restoredEn.hudBag.includes('Bag'), `Expected restored English HUD Bag button, got "${restoredEn.hudBag}"`);
    await page.evaluate(() => { window.__MONT_GAME__.store.closeModal(); });

    // Verify 60Hz & 144Hz running boneTexture & equipment attachment sync across throttled shadowMap true->false transitions
    const runSyncCheck = await page.evaluate(() => {
      const g = window.__MONT_GAME__, { store, explorationCtrl, streamer, characterAnimator, sceneMgr, livingWorld } = g;
      const reg = streamer.worldData.regions.find((r) => r.id === 'montaillou');
      store.setZone('overworld', reg?.spawnX ?? 695, reg?.spawnZ ?? 540, 'montaillou');
      const gy0 = streamer.getHeroGroup(0)?.position.y ?? 34;
      sceneMgr.focusPoint(reg?.spawnX ?? 695, gy0 + 0.9, reg?.spawnZ ?? 540, true);
      streamer.forceStreamNow(reg?.spawnX ?? 695, reg?.spawnZ ?? 540, 24);
      const runBatch = (hz, frames, shadowStride) => {
        const p0 = store.state.party[0];
        let pathLen = 0;
        for (const [dx, dz] of [[0, 10], [0, -10], [10, 0], [-10, 0], [8, 8], [-8, -8]]) {
          explorationCtrl.handleWorldPick({ kind: 'ground', point: { x: Math.round(p0.gridX) + dx, y: 0, z: Math.round(p0.gridZ) + dz } });
          pathLen = explorationCtrl.heroPaths?.[0]?.length ?? 0;
          if (pathLen >= 6) break;
        }
        const dt = 1 / hz;
        let t = performance.now() * 0.001, maxBoneErr = 0, maxCapeErr = 0, maxWpnLag = 0, staleFrames = 0, shTransitions = 0, prevSh = false, backJumps = 0;
        let prevPos = null, prevDir = null;
        for (let f = 0; f < frames; f++) {
          t += dt;
          explorationCtrl.update(dt, t);
          livingWorld.update(dt, t, sceneMgr.camState.target.x, sceneMgr.camState.target.z);
          streamer.syncPartyPositions(t);
          characterAnimator.update(dt, sceneMgr.camState.target.x, sceneMgr.camState.target.z, t, undefined, sceneMgr.camState.dist);
          sceneMgr.updateCamera(dt);
          streamer.cullSceneToCamera(sceneMgr.camera, sceneMgr.getSunDirection(), t);
          const wantSh = (f % shadowStride) === 0;
          sceneMgr.renderer.shadowMap.needsUpdate = wantSh;
          if (prevSh && !wantSh) shTransitions++;
          prevSh = wantSh;
          sceneMgr.render();
          let frameStale = false;
          for (let i = 0; i < store.state.party.length; i++) {
            const act = characterAnimator.getActor(`hero_${i}`), bt = act?.mesh?.skeleton?.boneTexture?.image?.data;
            if (!act || !bt) continue;
            for (let b = 0; b < act.bones.length; b++) {
              const exp = act.bones[b].matrixWorld.clone().multiply(act.mesh.skeleton.boneInverses[b]).elements;
              for (let m = 0; m < 16; m++) {
                const err = Math.abs(bt[b * 16 + m] - exp[m]);
                if (b < (act.capeBase || 999)) { if (err > maxBoneErr) maxBoneErr = err; }
                else if (err > maxCapeErr) maxCapeErr = err;
                if (err > 1e-3) frameStale = true;
              }
            }
            if (act.weapon?.mesh?.parent) {
              const expW = act.weapon.mesh.parent.matrixWorld.clone().multiply(act.weapon.mesh.matrix).elements;
              const wPos = act.weapon.mesh.matrixWorld.elements;
              const lag = Math.hypot(wPos[12] - expW[12], wPos[13] - expW[13], wPos[14] - expW[14]);
              if (lag > maxWpnLag) maxWpnLag = lag;
            }
          }
          if (frameStale) staleFrames++;
          const h0 = streamer.getHeroGroup(0);
          if (h0 && (explorationCtrl.heroCursors?.[0] ?? 0) < (explorationCtrl.heroPaths?.[0]?.length ?? 0)) {
            const cur = { x: h0.position.x, z: h0.position.z };
            if (prevPos) {
              const vx = cur.x - prevPos.x, vz = cur.z - prevPos.z, vLen = Math.hypot(vx, vz);
              if (vLen > 1e-4) {
                const dir = { x: vx / vLen, z: vz / vLen };
                if (prevDir && dir.x * prevDir.x + dir.z * prevDir.z < -0.25) backJumps++;
                prevDir = dir;
              }
            }
            prevPos = cur;
          }
        }
        return { hz, pathLen, frames, shTransitions, staleFrames, maxBoneErr, maxCapeErr, maxWpnLag, backJumps };
      };
      const r60 = runBatch(60, 28, 2);
      const r144 = runBatch(144, 39, 3);
      return { r60, r144 };
    });
    for (const r of [runSyncCheck.r60, runSyncCheck.r144]) {
      assert.ok(r.pathLen >= 6, `Running sync test (${r.hz}Hz) expected >=6 tile path, got ${r.pathLen}`);
      assert.ok(r.shTransitions >= 12, `Running sync test (${r.hz}Hz) expected >=12 shadow true->false transitions, got ${r.shTransitions}`);
      assert.equal(r.staleFrames, 0, `Detected ${r.staleFrames} stale boneTexture frames at ${r.hz}Hz (maxBoneErr=${r.maxBoneErr.toFixed(5)}, maxCapeErr=${r.maxCapeErr.toFixed(5)})`);
      assert.ok(r.maxBoneErr < 1e-3, `Max body boneTexture error too high at ${r.hz}Hz: ${r.maxBoneErr}`);
      assert.ok(r.maxCapeErr < 1e-3, `Max cape boneTexture error too high at ${r.hz}Hz: ${r.maxCapeErr}`);
      assert.ok(r.maxWpnLag < 1e-3, `Weapon matrixWorld lagged parent bone at ${r.hz}Hz: ${r.maxWpnLag}`);
      assert.equal(r.backJumps, 0, `Detected ${r.backJumps} backward hero position jumps while running at ${r.hz}Hz`);
    }

    // Multi-window movable/dockable/resizable gameplay + customizable HUD & Notification Popups E2E verification
    await page.evaluate(() => {
      const s = window.__MONT_GAME__.store;
      s.closeModal();
      s.resetUiWorkspaceLayout();
      s.openWindow('map');
      s.openWindow('journal');
      s.openWindow('camp');
      s.openWindow('bag');
      s.updateWindowLayout('map', { dock: 'left', w: 360, h: 500, pinned: true });
      s.updateWindowLayout('journal', { dock: 'right', w: 360, h: 500 });
      s.updateWindowLayout('camp', { dock: 'bottom-left', w: 360, h: 280 });
      s.updateWindowLayout('bag', { dock: 'float', x: 0.30, y: 0.14, w: 460, h: 380 });
    });
    await page.waitForTimeout(180);
    const wmSnap = await page.evaluate(() => {
      const wins = Array.from(document.querySelectorAll('.wm-window'));
      const mapEl = document.querySelector('.wm-window[data-win-id="map"]');
      const jrnEl = document.querySelector('.wm-window[data-win-id="journal"]');
      const bagEl = document.querySelector('.wm-window[data-win-id="bag"]');
      return {
        count: wins.length,
        mapLeft: mapEl?.getBoundingClientRect().left ?? -1,
        jrnRight: jrnEl?.getBoundingClientRect().right ?? -1,
        bagW: Math.round(bagEl?.getBoundingClientRect().width ?? 0),
        vw: window.innerWidth,
        blocked: window.__MONT_GAME__.store.isWorldInputBlocked(),
      };
    });
    assert.equal(wmSnap.count, 4, `Expected 4 simultaneous open windows, got ${wmSnap.count}`);
    assert.ok(wmSnap.mapLeft <= 24, `Left-docked Map should sit near left edge, got ${wmSnap.mapLeft}`);
    assert.ok(wmSnap.jrnRight >= wmSnap.vw - 24, `Right-docked Journal should sit near right edge, got ${wmSnap.jrnRight}/${wmSnap.vw}`);
    assert.ok(Math.abs(wmSnap.bagW - 460) <= 6, `Resized Bag width should match ~460px, got ${wmSnap.bagW}`);
    assert.equal(wmSnap.blocked, false, 'Open docked/floating windows must not block 3D world interaction');

    // Verify player can walk in 3D world while windows stay open!
    const walkWhileOpen = await page.evaluate(() => {
      const g = window.__MONT_GAME__, p0 = g.store.state.party[0], startX = p0.gridX, startZ = p0.gridZ;
      for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
        g.explorationCtrl.handleWorldPick({ kind: 'ground', point: { x: Math.round(startX) + dx, y: 0, z: Math.round(startZ) + dz } });
        if ((g.explorationCtrl.heroPaths?.[0]?.length ?? 0) >= 2) break;
      }
      for (let i = 0; i < 20; i++) g.explorationCtrl.update(0.05, performance.now() * 0.001 + i * 0.05);
      return { moved: Math.hypot(p0.gridX - startX, p0.gridZ - startZ), openCount: g.store.state.openWindows.length };
    });
    assert.ok(walkWhileOpen.moved > 0.5, `Hero must walk in 3D world while windows stay open (moved=${walkWhileOpen.moved.toFixed(2)})`);
    assert.equal(walkWhileOpen.openCount, 4, 'Walking in 3D world must keep all 4 open windows visible');

    // Verify HUD Layout Editor + moving HUD groups & Notification Popups
    await page.evaluate(() => { window.__MONT_GAME__.store.closeModal(); });
    await page.click('#hud-layout-edit-btn');
    await page.waitForSelector('#hud-edit-banner', { timeout: 5000 });
    await page.waitForSelector('#hud-notif-anchor', { timeout: 5000 });
    await page.evaluate(() => {
      const s = window.__MONT_GAME__.store;
      s.dockHudGroup('region', { zone: 'bottom-center' });
      s.dockHudGroup('party', { zone: 'top-left' });
      s.dockHudGroup('notifications', { zone: 'top-right' });
      s.notifyToast('Dock test notification', 'quest');
    });
    await page.waitForTimeout(160);
    const hudSnap = await page.evaluate(() => {
      const reg = document.querySelector('.hud-widget[data-hud-group="region"]')?.getBoundingClientRect();
      const party = document.querySelector('.hud-widget[data-hud-group="party"]')?.getBoundingClientRect();
      const notif = document.querySelector('.center-notif-stack')?.getBoundingClientRect();
      return {
        regTop: reg?.top ?? -1, partyTop: party?.top ?? -1, notifTop: notif?.top ?? -1, notifRight: notif?.right ?? -1,
        notifZone: document.querySelector('.center-notif-stack')?.getAttribute('data-hud-zone'),
        vw: window.innerWidth, vh: window.innerHeight,
      };
    });
    assert.ok(hudSnap.regTop > hudSnap.vh * 0.65, `Region docked to bottom-center must move to bottom half (top=${hudSnap.regTop})`);
    assert.ok(hudSnap.partyTop < hudSnap.vh * 0.30, `Party docked to top-left must move to top half (top=${hudSnap.partyTop})`);
    assert.equal(hudSnap.notifZone, 'top-right');
    assert.ok(hudSnap.notifTop < hudSnap.vh * 0.35 && hudSnap.notifRight > hudSnap.vw * 0.65, `Notifications docked top-right must appear in top-right (top=${hudSnap.notifTop}, right=${hudSnap.notifRight})`);

    await page.click('#hud-edit-reset-btn');
    await page.waitForTimeout(120);
    const resetCheck = await page.evaluate(() => ({
      editMode: window.__MONT_GAME__.store.state.hudEditMode,
      notifZone: window.__MONT_GAME__.store.state.settings.uiLayout.hud.notifications.zone,
      regionZone: window.__MONT_GAME__.store.state.settings.uiLayout.hud.region.zone,
    }));
    assert.deepEqual(resetCheck, { editMode: false, notifZone: 'bottom-center', regionZone: 'top-left' });
  });

  // 7. Zero errors & Bug #7 Lock (no wasted foe_dwarf/foe_imp/foe_ogre HTTP requests)
  await check('0 console errors, 0 page errors, 0 HTTP >= 400 & 0 unused foe texture requests (Bug #7)', async () => {
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `HTTP >= 400 responses: ${badResponses.join(' | ')}`);
    const wastedFoes = requestedUrls.filter((u) => /foe_(dwarf|imp|ogre)\.png/i.test(u));
    assert.deepEqual(wastedFoes, [], `Unused foe textures were fetched: ${wastedFoes.join(', ')}`);
  });

  console.log(`\n=== E2E BROWSER SUITE PASSED (${passed}/7 checks) ===`);
} finally {
  if (browser) await browser.close();
  server.close();
}
