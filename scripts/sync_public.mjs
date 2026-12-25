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

const modelsRes = syncDir(path.join(root, 'models'), path.join(pub, 'models'), '.glb');
const audioRes = syncDir(path.join(root, 'audio', 'mp3'), path.join(pub, 'audio'), '.mp3');

ensureDir(path.join(pub, 'data'));
let dataCopied = 0;
const dataFiles = [
  [path.join(root, 'world', 'world_data.json'), path.join(pub, 'data', 'world_data.json')],
  [path.join(root, 'story', 'story_data.json'), path.join(pub, 'data', 'story_data.json')],
  [path.join(root, 'audio', 'tracks', 'soundtrack_manifest.json'), path.join(pub, 'data', 'soundtrack_manifest.json')],
];
for (const [src, dst] of dataFiles) {
  if (copyIfNewer(src, dst)) dataCopied++;
}

console.log(
  `SYNC_PUBLIC_OK: models=${modelsRes.total} (+${modelsRes.copied}) | audio=${audioRes.total} (+${audioRes.copied}) | data=${dataFiles.length} (+${dataCopied})`
);
