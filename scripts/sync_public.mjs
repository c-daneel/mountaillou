import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyIfNewer(src, dst) {
  if (!fs.existsSync(src)) return false;
  if (fs.existsSync(dst)) {
    const sStat = fs.statSync(src);
    const dStat = fs.statSync(dst);
    if (sStat.size === dStat.size && sStat.mtimeMs <= dStat.mtimeMs) return false;
  }
  ensureDir(path.dirname(dst));
  fs.copyFileSync(src, dst);
  return true;
}

function syncDir(srcDir, dstDir, extFilter) {
  ensureDir(dstDir);
  if (!fs.existsSync(srcDir)) return { total: 0, copied: 0 };
  const files = fs.readdirSync(srcDir).filter((f) => !extFilter || f.endsWith(extFilter));
  let copied = 0;
  for (const f of files) {
    if (copyIfNewer(path.join(srcDir, f), path.join(dstDir, f))) copied++;
  }
  return { total: files.length, copied };
}

// 1. Sync Draco-compressed GLBs, modular 3D equipment gear GLBs, pre-baked procedural textures, item icons, hero portraits & 12 medieval MP3 tracks
const modelsRes = syncDir(path.join(root, 'models'), path.join(pub, 'models'), '.glb');
const gearRes = syncDir(path.join(root, 'models', 'gear'), path.join(pub, 'models', 'gear'), '.glb');
const texRes = syncDir(path.join(root, 'textures'), path.join(pub, 'textures'), '.png');
const itemTexRes = syncDir(path.join(root, 'textures', 'items'), path.join(pub, 'textures', 'items'), '.png');
const portraitTexRes = syncDir(path.join(root, 'textures', 'portraits'), path.join(pub, 'textures', 'portraits'), '.png');
const audioRes = syncDir(path.join(root, 'audio', 'mp3'), path.join(pub, 'audio'), '.mp3');

// 2. Sync self-hosted Three.js Draco WASM decoders (zero external CDN dependency!)
const dracoSrc = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
const dracoDst = path.join(pub, 'draco');
const dracoRes = syncDir(dracoSrc, dracoDst, null);

// 3. Sync data JSONs (rounding world_data.json floats to 2 decimals slashes download & parse size!)
ensureDir(path.join(pub, 'data'));
let dataCopied = 0;

const worldSrc = path.join(root, 'world', 'world_data.json');
const worldDst = path.join(pub, 'data', 'world_data.json');
if (fs.existsSync(worldSrc)) {
  const needCompact =
    !fs.existsSync(worldDst) || fs.statSync(worldSrc).mtimeMs > fs.statSync(worldDst).mtimeMs;
  if (needCompact) {
    const raw = JSON.parse(fs.readFileSync(worldSrc, 'utf8'));
    const compact = JSON.stringify(raw, (_k, v) =>
      typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v
    );
    fs.writeFileSync(worldDst, compact, 'utf8');
    dataCopied++;
  }
}

const otherData = [
  [path.join(root, 'story', 'story_data.json'), path.join(pub, 'data', 'story_data.json')],
  [path.join(root, 'audio', 'tracks', 'soundtrack_manifest.json'), path.join(pub, 'data', 'soundtrack_manifest.json')],
];
for (const [src, dst] of otherData) {
  if (copyIfNewer(src, dst)) dataCopied++;
}

console.log(
  `SYNC_PUBLIC_OK: models=${modelsRes.total} (+${modelsRes.copied}) | gear=${gearRes.total} (+${gearRes.copied}) | textures=${texRes.total} (+${texRes.copied}) | items=${itemTexRes.total} (+${itemTexRes.copied}) | portraits=${portraitTexRes.total} (+${portraitTexRes.copied}) | audio=${audioRes.total} (+${audioRes.copied}) | draco=${dracoRes.total} (+${dracoRes.copied}) | data=3 (+${dataCopied})`
);
