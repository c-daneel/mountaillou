import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PROJECT_ROOT = 'C:/Users/sicky/.gemini/antigravity/scratch/montaillou-rpg';
const MOBILE_DIR = path.join(PROJECT_ROOT, 'mobile_meshes');
const TEMPLATE_PATH = path.join(PROJECT_ROOT, 'viewer', 'viewer_template.html');
const OUT_ARTIFACT = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd/montaillou_miniatures_viewer.html';

const MAGIC_MTH2 = 0x3248544d; // 'MTH2'
const MESH_NAMES = [
  // Party Heroes (5)
  'fantasy_knight',
  'fantasy_mage',
  'fantasy_ranger',
  'fantasy_cleric',
  'fantasy_rogue',
  // Enemies (14)
  'enemy_wicker_fiend',
  'enemy_coven_witch',
  'enemy_brigand',
  'enemy_dire_wolf',
  'enemy_skeletal_miner',
  'enemy_coven_acolyte',
  'enemy_river_wraith',
  'enemy_abbey_penitent',
  'enemy_coven_warlock',
  'enemy_wild_boar',
  'enemy_mountain_bear',
  'enemy_brigand_archer',
  'enemy_crypt_ghoul',
  'enemy_stone_gargoyle',
  // Story NPCs, Townsfolk & Wildlife (11)
  'npc_villager_man',
  'npc_villager_woman',
  'npc_village_priest',
  'npc_inquisitor',
  'npc_blacksmith',
  'npc_city_guard',
  'npc_tavern_keeper',
  'npc_apothecary',
  'npc_bard_troubadour',
  'npc_merchant_peddler',
  'npc_sheep_flock',
  // Modular 3D World Terrain Pieces (32)
  'terrain_cottage',
  'terrain_watermill',
  'terrain_city_gate',
  'terrain_city_wall',
  'terrain_city_corner_tower',
  'terrain_tavern_inn',
  'terrain_stone_well',
  'terrain_market_stall',
  'terrain_smithy_forge',
  'terrain_bounty_board',
  'terrain_chateau_ruin',
  'terrain_abbey_cloister',
  'terrain_watchtower',
  'terrain_hearth_stone',
  'terrain_stone_bridge',
  'terrain_ruined_shrine',
  'terrain_merchant_wagon',
  'terrain_camp_tent',
  'terrain_hay_cart',
  'terrain_stone_shrine_wayside',
  'terrain_loot_chest',
  'terrain_abbey_graves',
  'terrain_mine_cart_crystals',
  'terrain_crypt_altar',
  'terrain_pine_cluster',
  'terrain_oak_wheat',
  'terrain_autumn_birch',
  'terrain_boulder_outcrop',
  'terrain_cliff_arch',
  'terrain_river_rowboat',
  'terrain_road_signpost',
  'terrain_mine_entrance',
];

const align4 = (n) => (n + 3) & ~3;

const prepared = MESH_NAMES.map((name) => {
  const fp = path.join(MOBILE_DIR, `${name}.json`);
  if (!fs.existsSync(fp)) throw new Error(`Missing mesh JSON: ${fp}`);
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

  // Partition triangles into opaque (matType != 4) and translucent (matType == 4)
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

  console.log(`  ${name.padEnd(20)} verts=${String(vCount).padStart(5)} tris=${String((opIdx.length + trIdx.length) / 3).padStart(5)} Y=[${minY.toFixed(2)}..${maxY.toFixed(2)}] r=${maxR.toFixed(2)}`);
  return { name, vCount, opIdxCount: opIdx.length, trIdxCount: trIdx.length, posScale, minY, maxY, maxR, posI16, normI8, colU8, idxU16 };
});

// Compute total binary size
let totalBytes = 8;
for (const m of prepared) {
  const nameBuf = Buffer.from(m.name, 'utf8');
  totalBytes += align4(2 + nameBuf.length);
  totalBytes += 28; // 3 u32 + 4 f32
  totalBytes += align4(m.posI16.byteLength);
  totalBytes += align4(m.normI8.byteLength);
  totalBytes += align4(m.colU8.byteLength);
  totalBytes += align4(m.idxU16.byteLength);
}

const outBuf = Buffer.alloc(totalBytes);
let off = 0;
outBuf.writeUInt32LE(MAGIC_MTH2, off); off += 4;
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
const html = tpl.replace('__PACKED_MESH_B64__', b64);
fs.writeFileSync(OUT_ARTIFACT, html, 'utf8');
console.log(`VIEWER_PACK_OK: ${prepared.length} minis | raw=${(outBuf.length / 1024).toFixed(1)} KB | gzip=${(gz.length / 1024).toFixed(1)} KB | html=${(html.length / 1024).toFixed(1)} KB -> ${OUT_ARTIFACT}`);
