/**
 * Full-Map Visual QA Capture Suite for Procedural Montaillou (17 High-Res Shots)
 * Covers EVERY single region, town, bridge, watermill, connected mine railway,
 * low-angle eye-level trees, zoomed-out horizon/sky/water-edge stress test,
 * new dual-stance character animations, and live in-browser New World seed roll!
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('D:/heroclix/node_modules/playwright-core');

const DIST = 'D:/Montaillou/dist';
const OUT_DIR = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd/scratch/world_qa';
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}/`;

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

const browser = await chromium.launch({
  executablePath: findBrowserExecutable(),
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
  ],
});

const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('CONSOLE: ' + m.text());
});
page.on('response', (res) => {
  if (res.status() >= 400) errors.push(`HTTP_${res.status()}: ${res.url()}`);
});
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));

async function waitStream(ms = 1400) {
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    if (g?.streamer && g?.sceneMgr) {
      const t = g.sceneMgr.camState.target;
      g.streamer.forceStreamNow(t.x, t.z);
    }
  });
  await page.waitForTimeout(ms);
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    if (g?.streamer && g?.sceneMgr) {
      const t = g.sceneMgr.camState.target;
      g.streamer.forceStreamNow(t.x, t.z);
      g.sceneMgr.renderer.shadowMap.needsUpdate = true;
    }
  });
  await page.waitForTimeout(450);
}

async function setCam(x, z, dist, yaw, pitch, yOffset = 0.8) {
  await page.evaluate(
    ({ x, z, dist, yaw, pitch, yOffset }) => {
      const g = window.__MONT_GAME__;
      const ow = g.streamer.activeZone;
      const W = ow.width;
      const D = ow.depth;
      const ix = Math.max(0, Math.min(W - 1, Math.round(x)));
      const iz = Math.max(0, Math.min(D - 1, Math.round(z)));
      const h = ow.height[iz * W + ix] || 0;
      const cs = g.sceneMgr.camState;
      cs.target.set(x, h + yOffset, z);
      cs.desiredTarget.set(x, h + yOffset, z);
      cs.dist = dist;
      cs.desiredDist = dist;
      cs.yaw = yaw;
      cs.desiredYaw = yaw;
      cs.pitch = pitch;
      cs.desiredPitch = pitch;
      g.streamer.forceStreamNow(x, z);
    },
    { x, z, dist, yaw, pitch, yOffset }
  );
  await waitStream(1500);
}

await page.goto(baseUrl, { waitUntil: 'networkidle' });
await page.waitForSelector('#ps-begin-btn', { timeout: 20000 });
await waitStream(1800);

// 1. Title Screen
await page.screenshot({ path: path.join(OUT_DIR, 'qa_01_title_screen.png') });

// Enter Montaillou
await page.click('#ps-begin-btn');
await page.waitForTimeout(1000);
// Dismiss hint bar if present
await page.evaluate(() => {
  const g = window.__MONT_GAME__;
  g.store.state.dismissedControlsHint = true;
  g.store.emitChange();
});
await waitStream(1600);

// Extract dynamic anchors & region centers directly from live game world!
const meta = await page.evaluate(() => {
  const g = window.__MONT_GAME__;
  const w = g.streamer.worldData;
  const ow = w.zones.overworld;
  const regs = {};
  for (const r of w.regions) if (r.zone === 'overworld') regs[r.id] = { x: r.spawnX ?? r.cam.x, z: r.spawnZ ?? r.cam.z };
  const mineEnt = ow.instances.find((i) => i.asset === 'terrain_mine_entrance');
  const sw = ow.instances.find((i) => i.asset === 'dng_mine_rail_curve_switch');
  const deadwood = ow.instances.find((i) => i.asset === 'tree_blighted_deadwood');
  return {
    seed: w.seed,
    regs,
    bridges: ow.poiAnchors?.bridges || [],
    watermill: ow.poiAnchors?.watermill || null,
    mineEnt,
    sw,
    deadwood,
  };
});
console.log('LIVE_META:', JSON.stringify({ seed: meta.seed, bridges: meta.bridges.length, watermill: meta.watermill, regs: meta.regs }));

// 2. Illustrated 2D Province Map (Seed #1308)
await page.evaluate(() => window.__MONT_GAME__.store.setModal('map'));
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_02_world_map_2d.png') });
await page.evaluate(() => window.__MONT_GAME__.store.closeModal());
await page.waitForTimeout(300);

// 3. Montaillou Village Overview
await setCam(meta.regs.montaillou.x, meta.regs.montaillou.z - 6, 42, 0.15, 0.72);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_03_montaillou_overview.png') });

// 4. Montaillou Street-Level Heroes in Relaxed ExploreIdle + Well + Stairs
await setCam(meta.regs.montaillou.x, meta.regs.montaillou.z, 13.5, 0.25, 0.34, 1.0);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_04_montaillou_street_heroes.png') });

// 5. Valfoix Walled Bastide Overview
await setCam(meta.regs.valfoix.x, meta.regs.valfoix.z - 3, 46, 0.08, 0.82);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_05_valfoix_overview.png') });

// 6. Valfoix Street-Level Market & Tavern Quarter Close-up
await setCam(meta.regs.valfoix.x - 2, meta.regs.valfoix.z - 2, 18, 0.32, 0.44);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_06_valfoix_market_closeup.png') });

// 7. Bridge #1 Close-up (L'Hers Main River)
if (meta.bridges[0]) {
  await setCam(meta.bridges[0].x, meta.bridges[0].z, 24, 0.45, 0.62);
  await page.screenshot({ path: path.join(OUT_DIR, 'qa_07_bridge1_river.png') });
}

// 8. Watermill + Wheat Farms Close-up (verifying ONLY wheel in water, house on dry bank!)
if (meta.watermill) {
  await setCam(meta.watermill.x, meta.watermill.z, 19, 0.45, 0.56);
  await page.screenshot({ path: path.join(OUT_DIR, 'qa_08_watermill_closeup.png') });
}
await setCam(meta.regs.wheat_farms.x, meta.regs.wheat_farms.z, 34, 0.2, 0.7);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_09_wheat_farms_overview.png') });

// 10. Bridge #2 Close-up (if present)
if (meta.bridges[1]) {
  await setCam(meta.bridges[1].x, meta.bridges[1].z, 24, 0.45, 0.62);
  await page.screenshot({ path: path.join(OUT_DIR, 'qa_10_bridge2_river.png') });
}

// 11. Roman Silver Mines Connected Rail Network Close-up!
if (meta.sw) {
  await setCam(meta.sw.x, meta.sw.z, 21, 0.35, 0.68);
  await page.screenshot({ path: path.join(OUT_DIR, 'qa_11_silver_mines_rails.png') });
}

// 12. Whispering Pine Crossroads & Valley Roads
await setCam(meta.regs.pine_crossroads.x, meta.regs.pine_crossroads.z, 30, 0.25, 0.68);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_12_pine_crossroads.png') });

// 13. Weeping River Shrine (Waterfall, Pier, Rowboat, Sanctum)
await setCam(meta.regs.river_shrine.x, meta.regs.river_shrine.z, 28, 0.35, 0.62);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_13_river_shrine.png') });

// 14. Sunken Abbey of Sainte-Croix
await setCam(meta.regs.sunken_abbey.x, meta.regs.sunken_abbey.z - 4, 28, 0.22, 0.62);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_14_sunken_abbey.png') });

// 15. High Shepherd Passes & Watchtower Ridge
await setCam(meta.regs.shepherd_passes.x, meta.regs.shepherd_passes.z - 2, 30, 0.2, 0.65);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_15_shepherd_passes.png') });
await setCam(meta.regs.watchtower_ridge.x + 2, meta.regs.watchtower_ridge.z - 2, 28, 0.35, 0.62);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_16_watchtower_ridge.png') });

// 17. KILLER TEST: Zoomed-Out Low-Pitch Horizon / Sky / Water-Edge Check (replicates broken sky/water screenshot!)
await setCam(meta.regs.valfoix.x, meta.regs.valfoix.z - 26, 62, 0.42, 0.16, 2.0);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_17_horizon_sky_edge.png') });

// 18. KILLER TEST: Low-Angle Eye-Level Trees Check (blighted deadwood + valley broadleaf + pines!)
if (meta.deadwood) {
  await setCam(meta.deadwood.x, meta.deadwood.z, 11.5, 0.6, 0.22, 1.8);
  await page.screenshot({ path: path.join(OUT_DIR, 'qa_18_trees_eye_level.png') });
}

// 19. Live In-Browser Procedural Regeneration Test (Roll Seed #7777 and render 2D map!)
await page.evaluate(() => {
  window.__MONT_GAME__.store.rollNewWorldSeed(7777);
  window.__MONT_GAME__.store.setModal('map');
});
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT_DIR, 'qa_19_seed_7777_map.png') });

console.log('QA_CAPTURE_COMPLETE: 19 shots saved to', OUT_DIR, '| ERRORS:', errors.length);
if (errors.length > 0) console.error(errors.join('\n'));

await browser.close();
server.close();
process.exit(errors.length > 0 ? 1 : 0);
