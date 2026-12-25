import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'qa_region_sweep');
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
      const a = server.address();
      resolve({ server, url: `http://127.0.0.1:${a.port}` });
    });
  });
}

const SHOTS = [
  { id: '00_watermill_closeup', zone: 'overworld', x: 37.2, y: 1.0, z: 146.5, dist: 15.5, yaw: 0.35, pitch: 0.42 },
  { id: '01_montaillou', zone: 'overworld', x: 96, y: 7.4, z: 48, dist: 28, yaw: 0.18, pitch: 0.48 },
  { id: '01b_montaillou_closeup', zone: 'overworld', x: 96, y: 7.4, z: 48.5, dist: 15.5, yaw: 0.32, pitch: 0.40 },
  { id: '02_hamlet_switchback', zone: 'overworld', x: 95, y: 5.5, z: 70, dist: 24, yaw: 0.25, pitch: 0.48 },
  { id: '03_shepherd_passes', zone: 'overworld', x: 36, y: 9.8, z: 34, dist: 32, yaw: 0.25, pitch: 0.48 },
  { id: '04_pine_crossroads', zone: 'overworld', x: 96, y: 3.5, z: 89, dist: 30, yaw: 0.22, pitch: 0.48 },
  { id: '05_valfoix', zone: 'overworld', x: 96, y: 1.2, z: 149, dist: 36, yaw: 0.15, pitch: 0.52 },
  { id: '05b_valfoix_closeup', zone: 'overworld', x: 96, y: 1.1, z: 149.2, dist: 16.5, yaw: 0.28, pitch: 0.42 },
  { id: '06_wheat_farms', zone: 'overworld', x: 45, y: 1.2, z: 146, dist: 28, yaw: 0.2, pitch: 0.46 },
  { id: '07_river_shrine', zone: 'overworld', x: 35, y: 2.0, z: 89, dist: 34, yaw: 0.22, pitch: 0.5 },
  { id: '08_silver_mines', zone: 'overworld', x: 158, y: 4.0, z: 158, dist: 28, yaw: -0.35, pitch: 0.48 },
  { id: '09_sunken_abbey', zone: 'overworld', x: 162, y: 7.4, z: 92, dist: 28, yaw: -0.45, pitch: 0.48 },
  { id: '10_watchtower_ridge', zone: 'overworld', x: 161, y: 12.0, z: 34, dist: 28, yaw: -0.3, pitch: 0.48 },
  { id: '11_dungeon_mines', zone: 'dungeon_mines', x: 14, y: 0.5, z: 14, dist: 23, yaw: 0.3, pitch: 0.58 },
  { id: '11b_dungeon_mines_closeup', zone: 'dungeon_mines', x: 14, y: 0.5, z: 16.5, dist: 13.5, yaw: 0.38, pitch: 0.44 },
  { id: '12_dungeon_crypt', zone: 'dungeon_crypt', x: 14, y: 0.6, z: 13, dist: 23, yaw: 0.28, pitch: 0.58 },
  { id: '12b_dungeon_crypt_closeup', zone: 'dungeon_crypt', x: 14, y: 0.6, z: 13.5, dist: 13.5, yaw: 0.34, pitch: 0.42 },
];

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

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 15000 });
  await page.click('#ps-begin-btn');
  await page.waitForSelector('.desktop-action-dock', { timeout: 8000 });

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;
  const targets = onlySet ? SHOTS.filter((s) => onlySet.has(s.id)) : SHOTS;

  for (const s of targets) {
    await page.evaluate((shot) => {
      const g = window.__MONT_GAME__;
      if (g.store.state.zone !== shot.zone) {
        g.store.setZone(shot.zone, shot.x, shot.z, shot.zone === 'overworld' ? 'montaillou' : shot.zone);
      } else {
        g.eventBus.emit('party:teleported', { x: shot.x, z: shot.z });
      }
      g.store.updateSettings({ lighting: shot.zone === 'overworld' ? 'golden' : 'crypt' });
      g.sceneMgr.focusPoint(shot.x, shot.y, shot.z, true);
      g.sceneMgr.camState.dist = shot.dist;
      g.sceneMgr.camState.desiredDist = shot.dist;
      g.sceneMgr.camState.yaw = shot.yaw;
      g.sceneMgr.camState.desiredYaw = shot.yaw;
      g.sceneMgr.camState.pitch = shot.pitch;
      g.sceneMgr.camState.desiredPitch = shot.pitch;
      // Stream nearby models in chunks
      g.streamer.forceStreamNow(shot.x, shot.z);
    }, s);

    // Let async GLB loads settle cleanly
    await page.waitForTimeout(3200);
    await page.evaluate((shot) => {
      window.__MONT_GAME__.streamer.forceStreamNow(shot.x, shot.z);
    }, s);
    await page.waitForTimeout(1400);
    await page.screenshot({ path: path.join(outDir, `${s.id}.png`), timeout: 90000 });
    console.log('CAPTURED:', s.id);
  }

  console.log('SWEEP_DONE | errors:', errors.length, errors);
} finally {
  await browser.close();
  server.close();
}
