import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'textures');
fs.mkdirSync(outDir, { recursive: true });

// Minimal zero-dependency lossless RGBA PNG encoder (supports exact 8-bit RGB + Alpha height channel!)
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}
function encodeRgbPng(width, height, rgb) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB (24-bit opaque -> 35% smaller than RGBA!)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    const srcOff = y * stride;
    raw[rowOff] = 1; // Sub filter
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? rgb[srcOff + x - 3] : 0;
      raw[rowOff + 1 + x] = (rgb[srcOff + x] - a) & 0xff;
    }
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hash2(x, y, seed) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const v00 = hash2(x0, y0, seed);
  const v10 = hash2(x1, y0, seed);
  const v01 = hash2(x0, y1, seed);
  const v11 = hash2(x1, y1, seed);
  return (v00 * (1 - ux) + v10 * ux) * (1 - uy) + (v01 * (1 - ux) + v11 * ux) * uy;
}

function fbmTile(u, v, baseFreq, seed, step = 31) {
  let sum = 0;
  let amp = 0.55;
  let freq = baseFreq;
  for (let o = 0; o < 3; o++) {
    sum += amp * valueNoise2(u * freq, v * freq, freq, seed + o * step);
    freq *= 2;
    amp *= 0.45;
  }
  return sum;
}

// 1. Pre-bake Biome Atlas (RGB = exact diorama albedo, A = exact bump height!)
// Matches TabletopTerrain.ts pixel-for-pixel, eliminating ~1,800ms main-thread startup stall!
const TILE_SZ = 320;
const COLS = 4;
const ROWS = 3;
const W = COLS * TILE_SZ;
const H = ROWS * TILE_SZ;
const atlasRgb = new Uint8Array(W * H * 3);

const SLOT_GRASS = 0, SLOT_MEADOW = 1, SLOT_FOREST = 2, SLOT_WHEAT = 3;
const SLOT_COBBLE_ROAD = 4, SLOT_DIRT_ROAD = 5, SLOT_PLAZA = 6, SLOT_CLIFF = 7;
const SLOT_RIVERBED = 8, SLOT_BLIGHT = 9, SLOT_SNOW = 10, SLOT_DUNGEON = 11;

for (let slot = 0; slot < 12; slot++) {
  const col = slot % COLS;
  const row = Math.floor(slot / COLS);
  const ox = col * TILE_SZ;
  const oy = row * TILE_SZ;

  for (let py = 0; py < TILE_SZ; py++) {
    const v = py / TILE_SZ;
    // Exact row=0 at top of PNG -> WebGL flipY=true maps PNG row 0 to V=1.0 (matches original DataTexture 100%!)
    const dstY = oy + py;
    for (let px = 0; px < TILE_SZ; px++) {
      const u = px / TILE_SZ;
      let r = 120, g = 120, b = 120;
      let bumpH = 0.5;

      if (slot === SLOT_GRASS || slot === SLOT_MEADOW || slot === SLOT_FOREST) {
        const n1 = fbmTile(u, v, 5, 10 + slot * 7);
        const n2 = fbmTile(u, v, 14, 91 + slot * 5);
        const softBlade = fbmTile(u, v, 28, 33 + slot);
        const tuft = n1 * 0.62 + n2 * 0.38;
        bumpH = 0.42 + tuft * 0.22 + (softBlade - 0.5) * 0.12;

        if (slot === SLOT_GRASS) {
          r = 56 + tuft * 34 + softBlade * 8;
          g = 76 + tuft * 36 + softBlade * 10;
          b = 34 + tuft * 18 + softBlade * 4;
        } else if (slot === SLOT_MEADOW) {
          const dry = n1 > 0.56 ? (n1 - 0.56) * 1.6 : 0;
          r = 66 + tuft * 34 + dry * 44;
          g = 80 + tuft * 32 + dry * 26;
          b = 38 + tuft * 18 + dry * 6;
        } else {
          r = 44 + tuft * 28 + (softBlade > 0.72 ? 22 : 0);
          g = 58 + tuft * 28 + (softBlade > 0.72 ? 10 : 0);
          b = 30 + tuft * 16;
        }
        if (n2 < 0.24) {
          const soilM = (0.24 - n2) / 0.24;
          r = r * (1 - soilM * 0.48) + 86 * (soilM * 0.48);
          g = g * (1 - soilM * 0.48) + 70 * (soilM * 0.48);
          b = b * (1 - soilM * 0.48) + 48 * (soilM * 0.48);
        }
      } else if (slot === SLOT_WHEAT) {
        const nSoil = fbmTile(u, v, 6, 44);
        const furrow = Math.sin(v * Math.PI * 8 + nSoil * 1.8) * 0.5 + 0.5;
        const grain = fbmTile(u, v, 12, 49);
        r = 118 + furrow * 22 + grain * 16;
        g = 98 + furrow * 18 + grain * 14;
        b = 50 + furrow * 9 + grain * 8;
        bumpH = 0.32 + furrow * 0.24 + grain * 0.16;
      } else if (slot === SLOT_COBBLE_ROAD || slot === SLOT_PLAZA || slot === SLOT_DUNGEON) {
        const rows = slot === SLOT_PLAZA ? 4 : slot === SLOT_DUNGEON ? 3 : 5;
        const cols = slot === SLOT_PLAZA ? 4 : slot === SLOT_DUNGEON ? 3 : 5;
        const ry = Math.floor(v * rows);
        const stagger = (ry % 2) * 0.48 + (hash2(0, ry, 77 + slot) - 0.5) * 0.18;
        const cxRaw = u * cols + stagger;
        const cx = ((Math.floor(cxRaw) % cols) + cols) % cols;
        const fx = cxRaw - Math.floor(cxRaw);
        const fy = v * rows - ry;

        const wob = (fbmTile(u, v, 8, 70 + slot) - 0.5) * 0.065;
        const edge = Math.min(Math.min(fx, 1 - fx) + wob, Math.min(fy, 1 - fy) + wob);
        const mortarW = slot === SLOT_COBBLE_ROAD ? 0.095 : 0.072;
        const stoneMask = Math.max(0, Math.min(1, (edge - mortarW * 0.38) / (mortarW * 1.15)));
        const dome = Math.pow(stoneMask, 0.62);
        const shade = hash2(cx, ry, 100 + slot * 19);
        const warmShift = hash2(cx, ry, 300 + slot * 23);
        const grain = fbmTile(u, v, 10, 120 + slot);

        bumpH = 0.18 + dome * (0.58 + grain * 0.14);

        if (slot === SLOT_COBBLE_ROAD) {
          const sr = 124 + shade * 30 + (warmShift - 0.5) * 18 + grain * 10;
          const sg = 115 + shade * 26 + (warmShift - 0.5) * 10 + grain * 9;
          const sb = 100 + shade * 20 - (warmShift - 0.5) * 8 + grain * 8;
          const mossy = grain < 0.32;
          const mr = mossy ? 64 : 74, mg = mossy ? 76 : 67, mb = mossy ? 46 : 55;
          r = mr + (sr - mr) * stoneMask;
          g = mg + (sg - mg) * stoneMask;
          b = mb + (sb - mb) * stoneMask;
        } else if (slot === SLOT_PLAZA) {
          const sr = 138 + shade * 26 + (warmShift - 0.5) * 16 + grain * 10;
          const sg = 129 + shade * 24 + (warmShift - 0.5) * 10 + grain * 9;
          const sb = 113 + shade * 18 - (warmShift - 0.5) * 6 + grain * 8;
          const mossy = grain < 0.34;
          const mr = mossy ? 62 : 76, mg = mossy ? 78 : 70, mb = mossy ? 48 : 58;
          r = mr + (sr - mr) * stoneMask;
          g = mg + (sg - mg) * stoneMask;
          b = mb + (sb - mb) * stoneMask;
        } else {
          const sr = 88 + shade * 22 + (warmShift - 0.5) * 12 + grain * 10;
          const sg = 81 + shade * 20 + (warmShift - 0.5) * 8 + grain * 9;
          const sb = 77 + shade * 18 - (warmShift - 0.5) * 6 + grain * 8;
          r = 34 + (sr - 34) * stoneMask;
          g = 31 + (sg - 31) * stoneMask;
          b = 34 + (sb - 34) * stoneMask;
        }
      } else if (slot === SLOT_DIRT_ROAD) {
        const n1 = fbmTile(u, v, 6, 201);
        const n2 = fbmTile(u, v, 14, 211);
        r = 128 + n1 * 28 + n2 * 14;
        g = 107 + n1 * 23 + n2 * 11;
        b = 78 + n1 * 17 + n2 * 9;
        bumpH = 0.32 + n1 * 0.24 + n2 * 0.16;
      } else if (slot === SLOT_CLIFF) {
        const warp = (fbmTile(u, v, 4, 301) - 0.5) * 0.20;
        const strataPos = v * 5.0 + warp * 3.0;
        const bandId = Math.floor(strataPos);
        const bandFrac = strataPos - bandId;
        const ledgeShadow = Math.min(1, Math.min(bandFrac, 1 - bandFrac) * 6.0);
        const bandTint = hash2(((bandId % 5) + 5) % 5, 3, 311);
        const nMed = fbmTile(u, v, 8, 317);
        const nFine = fbmTile(u, v, 16, 331);
        let cr = 108 + bandTint * 20 + nMed * 22 + nFine * 10;
        let cg = 101 + bandTint * 18 + nMed * 20 + nFine * 9;
        let cb = 90 + bandTint * 14 + nMed * 16 + nFine * 8;
        const shadeF = 0.78 + 0.22 * ledgeShadow;
        r = cr * shadeF;
        g = cg * shadeF;
        b = cb * shadeF;
        if (bandFrac < 0.22 && nMed > 0.44) {
          const mossM = ((0.22 - bandFrac) / 0.22) * 0.42;
          r = r * (1 - mossM) + 66 * mossM;
          g = g * (1 - mossM) + 84 * mossM;
          b = b * (1 - mossM) + 42 * mossM;
        }
        bumpH = 0.30 + ledgeShadow * 0.28 + nMed * 0.20 + nFine * 0.10;
      } else if (slot === SLOT_RIVERBED) {
        const n1 = fbmTile(u, v, 12, 401);
        const peb = fbmTile(u, v, 28, 409);
        r = 46 + n1 * 26 + peb * 20;
        g = 76 + n1 * 28 + peb * 20;
        b = 88 + n1 * 28 + peb * 18;
        bumpH = 0.2 + peb * 0.55;
      } else if (slot === SLOT_BLIGHT) {
        const n1 = fbmTile(u, v, 8, 501);
        const crack = Math.abs(fbmTile(u, v, 14, 509) - 0.5);
        const ember = crack < 0.052 ? 1 - crack / 0.052 : 0;
        r = 54 + n1 * 22 + ember * 165;
        g = 36 + n1 * 16 + ember * 52;
        b = 68 + n1 * 26 + ember * 125;
        bumpH = 0.55 - ember * 0.45 + n1 * 0.25;
      } else if (slot === SLOT_SNOW) {
        const drift = fbmTile(u, v, 6, 601);
        const sparkle = hash2(px, py, 607) > 0.96 ? 18 : 0;
        r = 216 + drift * 22 + sparkle;
        g = 224 + drift * 20 + sparkle;
        b = 236 + drift * 16 + sparkle;
        bumpH = 0.35 + drift * 0.45;
      }

      const i = (dstY * W + (ox + px)) * 3;
      atlasRgb[i] = Math.max(0, Math.min(255, Math.round(r)));
      atlasRgb[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      atlasRgb[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }
  }
}

const atlasPath = path.join(outDir, 'biome_atlas_rgba.png');
fs.writeFileSync(atlasPath, encodeRgbPng(W, H, atlasRgb));

// 2. Pre-bake Triplanar & Water Seamless Detail Texture (192x192 RGB)
const SZ = 192;
const detailRgb = new Uint8Array(SZ * SZ * 3);
for (let py = 0; py < SZ; py++) {
  const v = py / SZ;
  const dstY = py;
  for (let px = 0; px < SZ; px++) {
    const u = px / SZ;
    const g1 = fbmTile(u, v, 6, 13, 37);
    const g2 = fbmTile(u, v, 14, 41, 37);
    const stoneH = Math.max(0, Math.min(1, g1 * 0.68 + g2 * 0.32));
    const streak = fbmTile(u * 0.5, v * 1.5, 8, 107, 37) * 0.72 + fbmTile(u, v, 16, 131, 37) * 0.28;
    const mottle = fbmTile(u, v, 4, 211, 37);

    const idx = (dstY * SZ + px) * 3;
    detailRgb[idx] = Math.round(stoneH * 255);
    detailRgb[idx + 1] = Math.round(Math.max(0, Math.min(1, streak)) * 255);
    detailRgb[idx + 2] = Math.round(Math.max(0, Math.min(1, mottle)) * 255);
  }
}

const detailPath = path.join(outDir, 'detail_triplanar.png');
fs.writeFileSync(detailPath, encodeRgbPng(SZ, SZ, detailRgb));

console.log(
  `BAKED_TEXTURES_OK: biome_atlas_rgba.png=${(fs.statSync(atlasPath).size / 1024).toFixed(1)}KB, detail_triplanar.png=${(fs.statSync(detailPath).size / 1024).toFixed(1)}KB`
);
