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
  const files = fs.readdirSync(srcDir).filter((f) => {
    const full = path.join(srcDir, f);
    if (!fs.statSync(full).isFile()) return false;
    return !extFilter || f.endsWith(extFilter);
  });
  let copied = 0;
  for (const f of files) {
    if (copyIfNewer(path.join(srcDir, f), path.join(dstDir, f))) copied++;
  }
  return { total: files.length, copied };
}

// Clean any legacy character/gear GLBs from public/models
const pubModels = path.join(pub, 'models');
ensureDir(pubModels);
for (const f of fs.readdirSync(pubModels)) {
  if (f.startsWith('fantasy_') || f.startsWith('enemy_') || f.startsWith('npc_')) {
    fs.rmSync(path.join(pubModels, f), { force: true });
  }
}
fs.rmSync(path.join(pubModels, 'gear'), { recursive: true, force: true });

// 1. Sync static world GLBs, clean neutral-pose character bundle, textures, portraits & audio
const modelsRes = syncDir(path.join(root, 'models'), pubModels, '.glb');
const charsRes = syncDir(path.join(root, 'chars'), path.join(pub, 'chars'), null);
const charTexRes = syncDir(path.join(root, 'chars', 'tex'), path.join(pub, 'chars', 'tex'), null);
const texRes = syncDir(path.join(root, 'textures'), path.join(pub, 'textures'), '.png');
const itemTexRes = syncDir(path.join(root, 'textures', 'items'), path.join(pub, 'textures', 'items'), '.png');
const portraitTexRes = syncDir(path.join(root, 'textures', 'portraits'), path.join(pub, 'textures', 'portraits'), '.png');
const audioRes = syncDir(path.join(root, 'audio', 'mp3'), path.join(pub, 'audio'), '.mp3');

// 2. Sync self-hosted Three.js Draco WASM decoders
const dracoSrc = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
const dracoDst = path.join(pub, 'draco');
const dracoRes = syncDir(dracoSrc, dracoDst, null);

// 3. Sync world, story & soundtrack data JSONs
ensureDir(path.join(pub, 'data'));
let dataCopied = 0;
const otherData = [
  [path.join(root, 'world', 'world_data.json'), path.join(pub, 'data', 'world_data.json')],
  [path.join(root, 'story', 'story_data.json'), path.join(pub, 'data', 'story_data.json')],
  [path.join(root, 'story', 'locales_data.json'), path.join(pub, 'data', 'locales_data.json')],
  [path.join(root, 'audio', 'tracks', 'soundtrack_manifest.json'), path.join(pub, 'data', 'soundtrack_manifest.json')],
];
for (const [src, dst] of otherData) {
  if (copyIfNewer(src, dst)) dataCopied++;
}

console.log(
  `SYNC_PUBLIC_OK: models=${modelsRes.total} (+${modelsRes.copied}) | chars=${charsRes.total + charTexRes.total} (+${charsRes.copied + charTexRes.copied}) | textures=${texRes.total} (+${texRes.copied}) | items=${itemTexRes.total} (+${itemTexRes.copied}) | portraits=${portraitTexRes.total} (+${portraitTexRes.copied}) | audio=${audioRes.total} (+${audioRes.copied}) | draco=${dracoRes.total} (+${dracoRes.copied}) | data=${otherData.length} (+${dataCopied})`
);
