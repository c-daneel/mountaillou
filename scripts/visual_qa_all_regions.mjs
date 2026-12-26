import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'qa_visual_audit');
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

const ONLY_FILTER = process.argv[2] ? process.argv[2].split(',') : null;
const SHOTS = [
  { file: '01a_montaillou_square_closeup.png', zone: 'overworld', region: 'montaillou', x: 95.5, z: 50.2, dist: 11.5, yaw: 0.12, pitch: 0.62 },
  { file: '01b_montaillou_overview.png', zone: 'overworld', region: 'montaillou', x: 96, z: 42, dist: 28, yaw: 0.08, pitch: 0.56 },
  { file: '02_switchback_hamlet.png', zone: 'overworld', region: 'hamlet_switchback', x: 94.5, z: 68.5, dist: 22, yaw: 0.25, pitch: 0.55 },
  { file: '03_shepherd_passes.png', zone: 'overworld', region: 'shepherd_passes', x: 32, z: 33, dist: 26, yaw: 0.22, pitch: 0.55 },
  { file: '04_pine_crossroads.png', zone: 'overworld', region: 'pine_crossroads', x: 91, z: 89, dist: 24, yaw: 0.18, pitch: 0.54 },
  { file: '05_river_shrine.png', zone: 'overworld', region: 'river_shrine', x: 29, z: 89, dist: 23, yaw: -0.22, pitch: 0.54 },
  { file: '06_wheat_farms.png', zone: 'overworld', region: 'wheat_farms', x: 43.5, z: 143.5, dist: 26, yaw: 0.28, pitch: 0.52 },
  { file: '07a_valfoix_plaza_closeup.png', zone: 'overworld', region: 'valfoix', x: 96, z: 145, dist: 14.5, yaw: 0.05, pitch: 0.56 },
  { file: '07b_valfoix_gate_walls.png', zone: 'overworld', region: 'valfoix', x: 96, z: 145, dist: 30, yaw: 0.15, pitch: 0.52 },
  { file: '08_sunken_abbey.png', zone: 'overworld', region: 'sunken_abbey', x: 161.2, z: 97.2, dist: 26, yaw: -0.35, pitch: 0.55 },
  { file: '09_silver_mines_surface.png', zone: 'overworld', region: 'silver_mines', x: 160, z: 155, dist: 24, yaw: -0.35, pitch: 0.54 },
  { file: '10_watchtower_ridge.png', zone: 'overworld', region: 'watchtower_ridge', x: 163, z: 32, dist: 25, yaw: -0.32, pitch: 0.54 },
  { file: '11_dungeon_mines.png', zone: 'dungeon_mines', region: 'dungeon_mines', x: 14, z: 15, dist: 20, yaw: 0.12, pitch: 0.62 },
  { file: '12_dungeon_crypt.png', zone: 'dungeon_crypt', region: 'dungeon_crypt', x: 14, z: 14, dist: 20, yaw: 0.12, pitch: 0.62 },
].filter((s) => !ONLY_FILTER || ONLY_FILTER.some((k) => s.file.startsWith(k)));

const { server, url } = await startServer(distDir);
const browser = await chromium.launch({
  executablePath: findBrowserExecutable(),
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 25000 });
  await page.click('#ps-begin-btn');
  await page.waitForSelector('.desktop-action-dock', { timeout: 25000 });

  for (const s of SHOTS) {
    await page.evaluate((shot) => {
      const g = window.__MONT_GAME__;
      g.store.setZone(shot.zone, shot.x, shot.z, shot.region);
      const z = g.streamer.activeZone;
      const h = z ? (z.height[Math.round(shot.z) * z.width + Math.round(shot.x)] ?? 1) : 1;
      g.sceneMgr.camState.target.set(shot.x, h + 0.6, shot.z);
      g.sceneMgr.camState.desiredTarget.set(shot.x, h + 0.6, shot.z);
      g.sceneMgr.camState.dist = shot.dist;
      g.sceneMgr.camState.desiredDist = shot.dist;
      g.sceneMgr.camState.yaw = shot.yaw;
      g.sceneMgr.camState.desiredYaw = shot.yaw;
      g.sceneMgr.camState.pitch = shot.pitch;
      g.sceneMgr.camState.desiredPitch = shot.pitch;
      g.streamer.forceStreamNow(shot.x, shot.z);
      g.eventBus.emit('scene:shadowsDirty');
    }, s);
    await page.waitForTimeout(2200);
    // Render 2 clean frames so shadows + streamed instanced buckets settle
    await page.evaluate(async () => {
      window.__MONT_GAME__.eventBus.emit('scene:shadowsDirty');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await page.screenshot({ path: path.join(outDir, s.file), timeout: 60000 });
    console.log('CAPTURED:', s.file);
  }

  console.log('VISUAL_AUDIT_CAPTURE_DONE:', SHOTS.length, 'errors:', errors.length, errors);
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
