import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const outDir = path.join(root, 'qa_perf');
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

let bytesServed = 0;
let requestsServed = 0;

function startServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const clean = (req.url || '/').split('?')[0];
      let fp = path.join(dir, clean === '/' ? 'index.html' : clean);
      if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) fp = path.join(dir, 'index.html');
      const ext = path.extname(fp).toLowerCase();
      const stat = fs.statSync(fp);
      bytesServed += stat.size;
      requestsServed++;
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

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ps-begin-btn', { timeout: 20000 });
  const interactiveMs = Date.now() - t0;

  // Wait briefly for Montaillou Draco models + instanced props to settle
  await page.waitForTimeout(1800);
  const bootDownloadMB = +(bytesServed / 1048576).toFixed(2);
  const bootRequests = requestsServed;

  const montaillouStats = await page.evaluate(async () => {
    const g = window.__MONT_GAME__;
    const times = [];
    for (let i = 0; i < 12; i++) {
      const s = performance.now();
      await new Promise((r) => requestAnimationFrame(r));
      times.push(performance.now() - s);
    }
    const avgFrameMs = +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1);
    return { ...g.sceneMgr.getPerfStats(), avgFrameMs };
  });

  await page.screenshot({ path: path.join(outDir, '01_montaillou_balanced_optimized.png'), timeout: 60000 });

  // Enter game & travel to densest region: Valfoix Walled City!
  await page.click('#ps-begin-btn');
  await page.waitForSelector('.desktop-action-dock', { timeout: 8000 });
  await page.evaluate(() => {
    const g = window.__MONT_GAME__;
    g.store.setZone('overworld', 96, 148, 'valfoix');
    g.streamer.forceStreamNow(96, 148);
  });
  await page.waitForTimeout(1800);

  const valfoixStats = await page.evaluate(async () => {
    const g = window.__MONT_GAME__;
    const times = [];
    for (let i = 0; i < 12; i++) {
      const s = performance.now();
      await new Promise((r) => requestAnimationFrame(r));
      times.push(performance.now() - s);
    }
    const avgFrameMs = +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1);
    return { ...g.sceneMgr.getPerfStats(), avgFrameMs };
  });
  await page.screenshot({ path: path.join(outDir, '02_valfoix_instanced_optimized.png'), timeout: 60000 });

  // Test switching to Ultra (Half-Res GTAO + Bloom) & back to Balanced
  await page.evaluate(() => {
    window.__MONT_GAME__.store.updateSettings({ graphicsQuality: 'ultra' });
  });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: path.join(outDir, '03_valfoix_ultra_halfres_gtao.png'), timeout: 60000 });

  const totalDownloadMB = +(bytesServed / 1048576).toFixed(2);
  console.log('PERF_BENCHMARK_OK:', JSON.stringify({
    interactiveMs,
    bootDownloadMB,
    bootRequests,
    totalDownloadMB,
    montaillouStats,
    valfoixStats,
    errorCount: errors.length,
    errors,
  }, null, 2));

  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
