import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PROJECT_ROOT = 'C:/Users/sicky/.gemini/antigravity/scratch/montaillou-rpg';
const MOBILE_DIR = path.join(PROJECT_ROOT, 'mobile_meshes');
const WORLD_DATA_PATH = path.join(PROJECT_ROOT, 'world', 'world_data.json');
const TEMPLATE_PATH = path.join(PROJECT_ROOT, 'viewer', 'world_atlas_template.html');
const OUT_ARTIFACT = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd/montaillou_world_atlas.html';

const MAGIC_MTHW = 0x5748544d; // 'MTHW'
const align4 = (n) => (n + 3) & ~3;

const worldJsonStr = fs.readFileSync(WORLD_DATA_PATH, 'utf8');
const worldData = JSON.parse(worldJsonStr);

// Collect every unique asset referenced in all zones
const usedAssets = new Set();
for (const z of Object.values(worldData.zones)) {
  for (const inst of z.instances) usedAssets.add(inst.asset);
}

const meshNames = [...usedAssets].sort();
const missing = meshNames.filter((name) => !fs.existsSync(path.join(MOBILE_DIR, `${name}.json`)));
if (missing.length) {
  console.error('MISSING_MESH_JSON:', missing.join(', '));
  process.exit(1);
}

const prepared = meshNames.map((name) => {
  const fp = path.join(MOBILE_DIR, `${name}.json`);
  const data = JSON.parse(fs.readFileSync(fp, 'utf8'));
  const vCount = data.vCount;
  const iCount = data.idx.length;
  if (vCount > 65535) throw new Error(`${name} exceeds Uint16 vCount: ${vCount}`);

  const posF = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount * 3; i++) posF[i] = data.pos[i] / 1000.0;

  let minY = Infinity, maxY = -Infinity, maxR = 0, maxAbs = 1e-4;
  for (let i = 0; i < vCount; i++) {
    const x = posF[i * 3], y = posF[i * 3 + 1], z = posF[i * 3 + 2];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    const r = Math.hypot(x, z);
    if (r > maxR) maxR = r;
    maxAbs = Math.max(maxAbs, Math.abs(x), Math.abs(y), Math.abs(z));
  }

  const opIdx = [];
  const trIdx = [];
  for (let t = 0; t < iCount; t += 3) {
    const a = data.idx[t], b = data.idx[t + 1], c = data.idx[t + 2];
    const mA = data.col[a * 4 + 3], mB = data.col[b * 4 + 3], mC = data.col[c * 4 + 3];
    if (mA === 4 || mB === 4 || mC === 4) trIdx.push(a, b, c);
    else opIdx.push(a, b, c);
  }

  const posScale = maxAbs / 32760.0;
  const posI16 = new Int16Array(vCount * 3);
  for (let i = 0; i < vCount * 3; i++) {
    posI16[i] = Math.max(-32767, Math.min(32767, Math.round(posF[i] / posScale)));
  }

  const normI8 = new Int8Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const nx = data.norm[i * 3], ny = data.norm[i * 3 + 1], nz = data.norm[i * 3 + 2];
    const nl = Math.hypot(nx, ny, nz) || 1;
    normI8[i * 3]     = Math.max(-127, Math.min(127, Math.round((nx / nl) * 127)));
    normI8[i * 3 + 1] = Math.max(-127, Math.min(127, Math.round((ny / nl) * 127)));
    normI8[i * 3 + 2] = Math.max(-127, Math.min(127, Math.round((nz / nl) * 127)));
  }

  const colU8 = new Uint8Array(data.col);
  const idxU16 = new Uint16Array(opIdx.length + trIdx.length);
  idxU16.set(opIdx, 0);
  idxU16.set(trIdx, opIdx.length);

  return { name, vCount, opIdxCount: opIdx.length, trIdxCount: trIdx.length, posScale, minY, maxY, maxR, posI16, normI8, colU8, idxU16 };
});

const jsonBuf = Buffer.from(worldJsonStr, 'utf8');
let totalBytes = 8 + align4(jsonBuf.length) + 4;
for (const m of prepared) {
  const nameBuf = Buffer.from(m.name, 'utf8');
  totalBytes += align4(2 + nameBuf.length) + 28;
  totalBytes += align4(m.posI16.byteLength);
  totalBytes += align4(m.normI8.byteLength);
  totalBytes += align4(m.colU8.byteLength);
  totalBytes += align4(m.idxU16.byteLength);
}

const outBuf = Buffer.alloc(totalBytes);
let off = 0;
outBuf.writeUInt32LE(MAGIC_MTHW, off); off += 4;
outBuf.writeUInt32LE(jsonBuf.length, off); off += 4;
jsonBuf.copy(outBuf, off); off = align4(off + jsonBuf.length);
outBuf.writeUInt32LE(prepared.length, off); off += 4;

for (const m of prepared) {
  const nameBuf = Buffer.from(m.name, 'utf8');
  outBuf.writeUInt16LE(nameBuf.length, off); off += 2;
  nameBuf.copy(outBuf, off); off += nameBuf.length;
  off = align4(off);

  outBuf.writeUInt32LE(m.vCount, off); off += 4;
  outBuf.writeUInt32LE(m.opIdxCount, off); off += 4;
  outBuf.writeUInt32LE(m.trIdxCount, off); off += 4;
  outBuf.writeFloatLE(m.posScale, off); off += 4;
  outBuf.writeFloatLE(m.minY, off); off += 4;
  outBuf.writeFloatLE(m.maxY, off); off += 4;
  outBuf.writeFloatLE(m.maxR, off); off += 4;

  Buffer.from(m.posI16.buffer).copy(outBuf, off); off += align4(m.posI16.byteLength);
  Buffer.from(m.normI8.buffer).copy(outBuf, off); off += align4(m.normI8.byteLength);
  Buffer.from(m.colU8.buffer).copy(outBuf, off); off += align4(m.colU8.byteLength);
  Buffer.from(m.idxU16.buffer).copy(outBuf, off); off += align4(m.idxU16.byteLength);
}

const gz = zlib.gzipSync(outBuf, { level: 9 });
const b64 = gz.toString('base64');
const tpl = fs.readFileSync(TEMPLATE_PATH, 'utf8');
const html = tpl.replace('__PACKED_ATLAS_B64__', b64);
fs.writeFileSync(OUT_ARTIFACT, html, 'utf8');
console.log(`WORLD_ATLAS_PACK_OK: ${prepared.length} unique 3D meshes + 3 zones | raw=${(outBuf.length / 1024).toFixed(1)} KB | gzip=${(gz.length / 1024).toFixed(1)} KB | html=${(html.length / 1024).toFixed(1)} KB -> ${OUT_ARTIFACT}`);
