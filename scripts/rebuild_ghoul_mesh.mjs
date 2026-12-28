/**
 * Rebuilds the `goblin` (Catacomb Ghoul — `enemy_crypt_ghoul`) mesh inside
 * `chars/foes.bin` & `chars/foes.json` and stamps clean multi-material palette
 * swatches into `chars/foe_goblin.png`.
 *
 * Iteration 3 — Dark-Fantasy Polish:
 *  - High-res continuous sculpted head with wider fierce brow/cheekbones/jaw,
 *    deep shadowy orbital sockets, luminous amber predator eyes, skull-like
 *    recessed nasal bridge, full snarling fang-lined maw, sculpted swept-back
 *    feral ears, and layered matted corpse-hair locks hugging the cranium flush.
 *  - Dramatic sculpted emaciated torso (deeper subcutaneous rib arches, sunken
 *    abdomen, sternum valley, prominent clavicles/scapulae, ridged dorsal spine
 *    crest with strong AO contrast).
 *  - Full tattered burial collar/mantle draped naturally over both shoulders
 *    with uneven jagged hems, inner burial loin-wrap + layered ragged shroud
 *    panels (zero peek-through gaps), flush leather waist cord, shin bindings,
 *    and snug rusted iron dungeon manacles with dangling broken chain links.
 *  - Sinewy anatomical limbs with blended deltoids, 5-clawed predatory hands
 *    (<160 verts/hand, separate ivory talons), and 4-taloned grounded feet.
 *
 * Idempotent: preserves dwarf, imp, demon, ogre, and skeleton byte-for-byte.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FOES_JSON = path.join(ROOT, 'chars', 'foes.json');
const FOES_BIN = path.join(ROOT, 'chars', 'foes.bin');
const FOE_PNG = path.join(ROOT, 'chars', 'foe_goblin.png');

const BI = {
  root: 0, hips: 1, spine: 2, chest: 3, head: 4,
  lUA: 5, lFA: 6, lHand: 7, rUA: 8, rFA: 9, rHand: 10,
  lTh: 11, lSh: 12, rTh: 13, rSh: 14,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const gauss = (x, s) => Math.exp(-(x * x) / (2 * s * s));
const gByteForReg = (id) => Math.min(255, Math.round(((id + 0.5) * 255) / 15.9375));

// Single-material 24x24 swatches stamped in unused bottom-right region of foe_goblin.png.
const SWATCHES = {
  skin:     { x: 756, y: 856, r: 134, reg: 0,  b: 40 },  // ashy corpse ghoul flesh
  darkMaw:  { x: 788, y: 856, r: 68,  reg: 11, b: 84 },  // deep dark oral cavity & orbital liners
  eyeGlow:  { x: 820, y: 856, r: 235, reg: 14, b: 228 }, // luminous catacomb-amber eyes
  fangClaw: { x: 852, y: 856, r: 152, reg: 15, b: 120 }, // aged bone-ivory fangs & talons
  ragMain:  { x: 756, y: 888, r: 130, reg: 2,  b: 14 },  // tattered grave-shroud outer cloth
  ragDark:  { x: 788, y: 888, r: 102, reg: 5,  b: 12 },  // soiled inner burial wraps & mantle
  leather:  { x: 820, y: 888, r: 124, reg: 8,  b: 60 },  // frayed leather waist cord
  iron:     { x: 852, y: 888, r: 140, reg: 9,  b: 192 }, // rusted forged iron shackles & chains
  hairWisp: { x: 884, y: 888, r: 110, reg: 1,  b: 22 },  // dark matted corpse hair locks
};
const UV = Object.fromEntries(
  Object.entries(SWATCHES).map(([k, s]) => [k, [(s.x + 12) / 1024, 1 - (s.y + 12) / 1024]])
);

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function stampSwatchesIntoPng() {
  const buf = fs.readFileSync(FOE_PNG);
  let off = 8, w = 0, h = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'IHDR') { w = buf.readUInt32BE(off + 8); h = buf.readUInt32BE(off + 12); }
    else if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  if (w !== 1024 || h !== 1024) throw new Error(`Expected 1024x1024 foe_goblin.png, got ${w}x${h}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      let v = raw[src + x];
      if (f === 1 && x >= bpp) v = (v + px[dst + x - bpp]) & 255;
      else if (f === 2 && y > 0) v = (v + px[dst - stride + x]) & 255;
      else if (f === 3) v = (v + (((x >= bpp ? px[dst + x - bpp] : 0) + (y > 0 ? px[dst - stride + x] : 0)) >> 1)) & 255;
      else if (f === 4) {
        const a = x >= bpp ? px[dst + x - bpp] : 0, b = y > 0 ? px[dst - stride + x] : 0;
        const c = (x >= bpp && y > 0) ? px[dst - stride + x - bpp] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      px[dst + x] = v;
    }
  }
  for (const s of Object.values(SWATCHES)) {
    const gByte = gByteForReg(s.reg);
    for (let dy = 0; dy < 24; dy++) {
      for (let dx = 0; dx < 24; dx++) {
        const o = ((s.y + dy) * w + (s.x + dx)) * 4;
        px[o] = s.r; px[o + 1] = gByte; px[o + 2] = s.b; px[o + 3] = 255;
      }
    }
  }
  const enc = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const src = y * stride, dst = y * (stride + 1);
    enc[dst] = 1;
    for (let x = 0; x < stride; x++) enc[dst + 1 + x] = (px[src + x] - (x >= bpp ? px[src + x - bpp] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const outPng = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(enc, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(FOE_PNG, outPng);
  console.log(`Stamped ${Object.keys(SWATCHES).length} swatches into chars/foe_goblin.png (${outPng.byteLength} bytes)`);
}

class MeshBuilder {
  constructor() {
    this.pos = []; this.uv = []; this.ao = []; this.idx = [];
    this.si = []; this.sw = []; this.src = []; this.nextSrc = 0;
  }
  v(x, y, z, uv, ao, bA, wA = 255, bB = 0, wB = 0, srcId = -1) {
    const vi = this.pos.length / 3;
    const sum = wA + wB;
    let nA = wA, nB = wB;
    if (sum > 0 && sum !== 255) { nA = Math.round((wA / sum) * 255); nB = 255 - nA; }
    this.pos.push(x, y, z);
    this.uv.push(uv[0], uv[1]);
    this.ao.push(Math.max(0, Math.min(255, Math.round(ao))));
    this.si.push(bA, bB, 0, 0);
    this.sw.push(nA, nB, 0, 0);
    this.src.push(srcId >= 0 ? srcId : this.nextSrc++);
    return vi;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }

  addEllipsoid(cx, cy, cz, rx, ry, rz, segU, segV, uv, ao, bA, wA = 255, bB = 0, wB = 0, rot = null) {
    const tx = (px, py, pz) => {
      let x = px, y = py, z = pz;
      if (rot) {
        if (rot[0]) { const c = Math.cos(rot[0]), s = Math.sin(rot[0]), ny = y * c - z * s, nz = y * s + z * c; y = ny; z = nz; }
        if (rot[1]) { const c = Math.cos(rot[1]), s = Math.sin(rot[1]), nx = x * c + z * s, nz = -x * s + z * c; x = nx; z = nz; }
        if (rot[2]) { const c = Math.cos(rot[2]), s = Math.sin(rot[2]), nx = x * c - y * s, ny = x * s + y * c; x = nx; y = ny; }
      }
      return [cx + x, cy + y, cz + z];
    };
    const topP = tx(0, ry, 0), topV = this.v(topP[0], topP[1], topP[2], uv, ao, bA, wA, bB, wB);
    const rings = [];
    for (let iv = 1; iv < segV; iv++) {
      const phi = (iv / segV) * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi);
      const ring = [];
      for (let iu = 0; iu < segU; iu++) {
        const th = (iu / segU) * Math.PI * 2;
        const p = tx(rx * sp * Math.cos(th), ry * cp, rz * sp * Math.sin(th));
        ring.push(this.v(p[0], p[1], p[2], uv, ao * (0.86 + 0.14 * cp), bA, wA, bB, wB));
      }
      rings.push(ring);
    }
    const botP = tx(0, -ry, 0), botV = this.v(botP[0], botP[1], botP[2], uv, ao * 0.78, bA, wA, bB, wB);
    for (let iu = 0; iu < segU; iu++) { const n = (iu + 1) % segU; this.tri(topV, rings[0][n], rings[0][iu]); }
    for (let iv = 0; iv < rings.length - 1; iv++) {
      const r0 = rings[iv], r1 = rings[iv + 1];
      for (let iu = 0; iu < segU; iu++) { const n = (iu + 1) % segU; this.tri(r0[iu], r0[n], r1[n]); this.tri(r0[iu], r1[n], r1[iu]); }
    }
    const last = rings[rings.length - 1];
    for (let iu = 0; iu < segU; iu++) { const n = (iu + 1) % segU; this.tri(botV, last[iu], last[n]); }
  }

  addRingLoft(ringSpecs, segs, capBot = true, capTop = true) {
    const rings = ringSpecs.map((rs) => rs.map((p) => this.v(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8])));
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i], r1 = rings[i + 1];
      for (let k = 0; k < segs; k++) { const n = (k + 1) % segs; this.tri(r0[k], r1[k], r1[n]); this.tri(r0[k], r1[n], r0[n]); }
    }
    if (capBot) {
      const r0 = ringSpecs[0], rv = rings[0];
      let cx = 0, cy = 0, cz = 0;
      for (const p of r0) { cx += p[0]; cy += p[1]; cz += p[2]; }
      const cv = this.v(cx / segs, cy / segs, cz / segs, r0[0][3], r0[0][4] * 0.85, r0[0][5], r0[0][6], r0[0][7], r0[0][8]);
      for (let k = 0; k < segs; k++) this.tri(cv, rv[k], rv[(k + 1) % segs]);
    }
    if (capTop) {
      const rL = ringSpecs[ringSpecs.length - 1], rv = rings[rings.length - 1];
      let cx = 0, cy = 0, cz = 0;
      for (const p of rL) { cx += p[0]; cy += p[1]; cz += p[2]; }
      const cv = this.v(cx / segs, cy / segs, cz / segs, rL[0][3], rL[0][4], rL[0][5], rL[0][6], rL[0][7], rL[0][8]);
      for (let k = 0; k < segs; k++) this.tri(cv, rv[(k + 1) % segs], rv[k]);
    }
  }

  /** Closed cylindrical cloth shell with thickness (outer + inner + top/bottom rims) */
  addHollowShell(ringSpecs, segs, thickness) {
    const nR = ringSpecs.length;
    const outer = [], inner = [];
    for (let i = 0; i < nR; i++) {
      const rs = ringSpecs[i], oR = [], iR = [];
      let cx = 0, cz = 0;
      for (const p of rs) { cx += p[0]; cz += p[2]; }
      cx /= segs; cz /= segs;
      for (let k = 0; k < segs; k++) {
        const p = rs[k];
        let nx = p[0] - cx, nz = p[2] - cz;
        const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
        oR.push(this.v(p[0] + nx * thickness, p[1], p[2] + nz * thickness, p[3], p[4], p[5], p[6], p[7], p[8]));
        iR.push(this.v(p[0] - nx * thickness * 0.4, p[1], p[2] - nz * thickness * 0.4, p[3], p[4] * 0.68, p[5], p[6], p[7], p[8]));
      }
      outer.push(oR); inner.push(iR);
    }
    for (let i = 0; i < nR - 1; i++) {
      for (let k = 0; k < segs; k++) {
        const n = (k + 1) % segs;
        this.tri(outer[i][k], outer[i + 1][k], outer[i + 1][n]);
        this.tri(outer[i][k], outer[i + 1][n], outer[i][n]);
        this.tri(inner[i][k], inner[i + 1][n], inner[i + 1][k]);
        this.tri(inner[i][k], inner[i][n], inner[i + 1][n]);
      }
    }
    // Bottom & top rims
    const L = nR - 1;
    for (let k = 0; k < segs; k++) {
      const n = (k + 1) % segs;
      this.tri(outer[0][k], outer[0][n], inner[0][n]); this.tri(outer[0][k], inner[0][n], inner[0][k]);
      this.tri(outer[L][k], inner[L][n], outer[L][n]); this.tri(outer[L][k], inner[L][k], inner[L][n]);
    }
  }

  addTube(pts, segs, uv, capStart = true, capEnd = true) {
    const rings = [];
    let prevN = null;
    for (let i = 0; i < pts.length; i++) {
      const pPrev = pts[Math.max(0, i - 1)].p, pNext = pts[Math.min(pts.length - 1, i + 1)].p;
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      let nx, ny, nz;
      if (!prevN) {
        const ax = Math.abs(ty) < 0.9 ? 0 : 1, ay = Math.abs(ty) < 0.9 ? 1 : 0, az = 0;
        nx = ty * az - tz * ay; ny = tz * ax - tx * az; nz = tx * ay - ty * ax;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      } else {
        const d = prevN[0] * tx + prevN[1] * ty + prevN[2] * tz;
        nx = prevN[0] - tx * d; ny = prevN[1] - ty * d; nz = prevN[2] - tz * d;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      }
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      prevN = [nx, ny, nz];
      const c = pts[i], rx = c.rx ?? c.r ?? 0.015, ry = c.ry ?? c.r ?? 0.015;
      const ring = [];
      for (let k = 0; k < segs; k++) {
        const a = (k / segs) * Math.PI * 2, ca = Math.cos(a) * rx, sa = Math.sin(a) * ry;
        ring.push(this.v(c.p[0] + nx * ca + bx * sa, c.p[1] + ny * ca + by * sa, c.p[2] + nz * ca + bz * sa, uv, c.ao ?? 225, c.bA, c.wA ?? 255, c.bB ?? 0, c.wB ?? 0));
      }
      rings.push(ring);
    }
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i], r1 = rings[i + 1];
      for (let k = 0; k < segs; k++) { const n = (k + 1) % segs; this.tri(r0[k], r1[k], r1[n]); this.tri(r0[k], r1[n], r0[n]); }
    }
    if (capStart) {
      const c0 = pts[0], cv = this.v(c0.p[0], c0.p[1], c0.p[2], uv, (c0.ao ?? 225) * 0.9, c0.bA, c0.wA ?? 255, c0.bB ?? 0, c0.wB ?? 0);
      for (let k = 0; k < segs; k++) this.tri(cv, rings[0][k], rings[0][(k + 1) % segs]);
    }
    if (capEnd) {
      const cL = pts[pts.length - 1], rL = rings[rings.length - 1];
      const cv = this.v(cL.p[0], cL.p[1], cL.p[2], uv, (cL.ao ?? 225) * 0.9, cL.bA, cL.wA ?? 255, cL.bB ?? 0, cL.wB ?? 0);
      for (let k = 0; k < segs; k++) this.tri(cv, rL[(k + 1) % segs], rL[k]);
    }
  }

  addClothStrip(rows, thickness, uv, ao, bA, wA = 255, bB = 0, wB = 0) {
    const front = [], back = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], nRow = row.length, fRow = [], bRow = [];
      const nextR = rows[Math.min(rows.length - 1, i + 1)], prevR = rows[Math.max(0, i - 1)];
      for (let j = 0; j < nRow; j++) {
        const p = row[j], pL = row[Math.max(0, j - 1)], pR = row[Math.min(nRow - 1, j + 1)];
        const ux = pR[0] - pL[0], uy = pR[1] - pL[1], uz = pR[2] - pL[2];
        const vx = nextR[j][0] - prevR[j][0], vy = nextR[j][1] - prevR[j][1], vz = nextR[j][2] - prevR[j][2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        if (nx * p[0] + nz * p[2] < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const rAo = ao * (0.84 + 0.16 * (1 - i / Math.max(1, rows.length - 1)));
        const wb = p[3] ?? bA, wwA = p[4] ?? wA, wbB = p[5] ?? bB, wwB = p[6] ?? wB;
        fRow.push(this.v(p[0] + nx * thickness, p[1] + ny * thickness, p[2] + nz * thickness, uv, rAo, wb, wwA, wbB, wwB));
        bRow.push(this.v(p[0] - nx * thickness * 0.45, p[1] - ny * thickness * 0.45, p[2] - nz * thickness * 0.45, uv, rAo * 0.72, wb, wwA, wbB, wwB));
      }
      front.push(fRow); back.push(bRow);
    }
    const cols = rows[0].length, L = rows.length - 1;
    for (let i = 0; i < L; i++) {
      for (let j = 0; j < cols - 1; j++) {
        this.tri(front[i][j], front[i + 1][j], front[i + 1][j + 1]);
        this.tri(front[i][j], front[i + 1][j + 1], front[i][j + 1]);
        this.tri(back[i][j], back[i][j + 1], back[i + 1][j + 1]);
        this.tri(back[i][j], back[i + 1][j + 1], back[i + 1][j]);
      }
      this.tri(front[i][0], back[i][0], back[i + 1][0]); this.tri(front[i][0], back[i + 1][0], front[i + 1][0]);
      const e = cols - 1;
      this.tri(front[i][e], front[i + 1][e], back[i + 1][e]); this.tri(front[i][e], back[i + 1][e], back[i][e]);
    }
    for (let j = 0; j < cols - 1; j++) {
      this.tri(front[0][j], front[0][j + 1], back[0][j + 1]); this.tri(front[0][j], back[0][j + 1], back[0][j]);
      this.tri(front[L][j], back[L][j], back[L][j + 1]); this.tri(front[L][j], back[L][j + 1], front[L][j + 1]);
    }
  }

  addTorus(cx, cy, cz, R, r, segMaj, segMin, uv, ao, bA, wA = 255, bB = 0, wB = 0, rot = null) {
    const tx = (px, py, pz) => {
      let x = px, y = py, z = pz;
      if (rot) {
        if (rot[0]) { const c = Math.cos(rot[0]), s = Math.sin(rot[0]), ny = y * c - z * s, nz = y * s + z * c; y = ny; z = nz; }
        if (rot[1]) { const c = Math.cos(rot[1]), s = Math.sin(rot[1]), nx = x * c + z * s, nz = -x * s + z * c; x = nx; z = nz; }
        if (rot[2]) { const c = Math.cos(rot[2]), s = Math.sin(rot[2]), nx = x * c - y * s, ny = x * s + y * c; x = nx; y = ny; }
      }
      return [cx + x, cy + y, cz + z];
    };
    const rings = [];
    for (let i = 0; i < segMaj; i++) {
      const th = (i / segMaj) * Math.PI * 2, ct = Math.cos(th), st = Math.sin(th);
      const ring = [];
      for (let j = 0; j < segMin; j++) {
        const ph = (j / segMin) * Math.PI * 2, cp = Math.cos(ph), sp = Math.sin(ph);
        const rad = R + r * cp;
        const p = tx(rad * ct, r * sp, rad * st);
        ring.push(this.v(p[0], p[1], p[2], uv, ao * (0.85 + 0.15 * sp), bA, wA, bB, wB));
      }
      rings.push(ring);
    }
    for (let i = 0; i < segMaj; i++) {
      const r0 = rings[i], r1 = rings[(i + 1) % segMaj];
      for (let j = 0; j < segMin; j++) { const jn = (j + 1) % segMin; this.tri(r0[j], r1[j], r1[jn]); this.tri(r0[j], r1[jn], r0[jn]); }
    }
  }

  computeNormals() {
    const nv = this.pos.length / 3;
    const acc = new Float32Array(nv * 3);
    for (let t = 0; t < this.idx.length; t += 3) {
      const ia = this.idx[t], ib = this.idx[t + 1], ic = this.idx[t + 2];
      const a = ia * 3, b = ib * 3, c = ic * 3;
      const ux = this.pos[b] - this.pos[a], uy = this.pos[b + 1] - this.pos[a + 1], uz = this.pos[b + 2] - this.pos[a + 2];
      const vx = this.pos[c] - this.pos[a], vy = this.pos[c + 1] - this.pos[a + 1], vz = this.pos[c + 2] - this.pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { acc[k] += nx; acc[k + 1] += ny; acc[k + 2] += nz; }
    }
    for (let i = 0; i < nv; i++) {
      const k = i * 3, l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1;
      acc[k] /= l; acc[k + 1] /= l; acc[k + 2] /= l;
    }
    return acc;
  }
}

function torsoRadiusAt(y) {
  const stops = [
    [0.67, 0.100, 0.074, -0.004],
    [0.74, 0.132, 0.090, -0.004],
    [0.80, 0.136, 0.092, -0.002],
    [0.87, 0.104, 0.068, -0.006],
    [0.95, 0.108, 0.076, -0.003],
    [1.03, 0.138, 0.100,  0.004],
    [1.12, 0.156, 0.110,  0.006],
    [1.20, 0.172, 0.112,  0.004],
    [1.26, 0.176, 0.098,  0.000],
    [1.30, 0.098, 0.072,  0.008],
    [1.34, 0.058, 0.056,  0.020],
    [1.38, 0.056, 0.055,  0.028],
  ];
  if (y <= stops[0][0]) return stops[0].slice(1);
  for (let i = 1; i < stops.length; i++) {
    if (y <= stops[i][0]) {
      const a = stops[i - 1], b = stops[i], t = (y - a[0]) / (b[0] - a[0]);
      const s = t * t * (3 - 2 * t);
      return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
    }
  }
  return stops[stops.length - 1].slice(1);
}

function buildGhoul() {
  const M = new MeshBuilder();

  // =========================================================================
  // 1. CONTINUOUS SCULPTED EMACIATED TORSO + NECK (24x24 loft, strong rib/spine AO!)
  // =========================================================================
  const torsoSegs = 24, torsoSteps = 24;
  const torsoRings = [];
  for (let iy = 0; iy <= torsoSteps; iy++) {
    const t = iy / torsoSteps, y = 0.67 + t * (1.38 - 0.67);
    const [rx, rz, zOff] = torsoRadiusAt(y);
    let bA = BI.chest, wA = 255, bB = BI.spine, wB = 0;
    if (y < 0.80) { bA = BI.hips; wA = 255; bB = BI.spine; wB = 0; }
    else if (y < 0.90) { const f = (y - 0.80) / 0.10; bA = BI.hips; wA = Math.round((1 - f) * 255); bB = BI.spine; wB = 255 - wA; }
    else if (y < 1.04) { const f = (y - 0.90) / 0.14; bA = BI.spine; wA = Math.round((1 - f) * 255); bB = BI.chest; wB = 255 - wA; }
    else if (y < 1.29) { bA = BI.chest; wA = 255; bB = BI.head; wB = 0; }
    else { const f = clamp((y - 1.29) / 0.08, 0, 1); bA = BI.chest; wA = Math.round((1 - f) * 255); bB = BI.head; wB = 255 - wA; }

    const ring = [];
    for (let k = 0; k < torsoSegs; k++) {
      const th = (k / torsoSegs) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      let rX = rx, rZ = rz, ao = 228;

      // Sunken emaciated abdomen
      const bellyEnv = gauss(y - 0.90, 0.062) * Math.pow(Math.max(0, s), 1.35) * (1 - 0.52 * Math.abs(c));
      rZ -= 0.025 * bellyEnv; ao -= 85 * bellyEnv;

      // Deeply sculpted subcutaneous ribcage arches (5 organic rib waves across y = 0.98..1.20)
      const ribZone = gauss(y - 1.085, 0.085) * clamp((s + 0.30) / 0.72, 0, 1) * (1 - 0.74 * gauss(c, 0.17));
      if (ribZone > 0.02) {
        const ribY = y + Math.abs(c) * 0.018;
        const wave = Math.sin((ribY - 0.97) * Math.PI * 2 * 22.5);
        const disp = wave * 0.0115 * ribZone;
        rX += disp; rZ += disp;
        ao += (wave > 0 ? 28 : -88) * ribZone;
      }

      // Deep sternum valley
      const sternEnv = gauss(y - 1.10, 0.08) * Math.max(0, s) * gauss(c, 0.15);
      rZ -= 0.014 * sternEnv; ao -= 65 * sternEnv;

      // Prominent collarbones
      const clavEnv = gauss(y - 1.255, 0.018) * Math.max(0, s) * (1 - gauss(c, 0.12)) * (1 - gauss(Math.abs(c) - 1, 0.16));
      rZ += 0.013 * clavEnv; ao += 26 * clavEnv;

      // Angular shoulder blades on upper back
      const scapEnv = gauss(y - 1.175, 0.055) * Math.max(0, -s) * gauss(Math.abs(c) - 0.50, 0.22);
      rZ += 0.017 * scapEnv; ao += 24 * scapEnv;

      // Pronounced continuous dorsal vertebral spine ridge down back centerline
      const spineMask = gauss(c, 0.14) * Math.pow(Math.max(0, -s), 3.0) * clamp((y - 0.78) / 0.07, 0, 1) * clamp((1.32 - y) / 0.05, 0, 1);
      if (spineMask > 0.01) {
        const knob = 0.50 + 0.50 * Math.sin((y - 0.78) * Math.PI * 2 * 15.5);
        rZ += (0.017 + 0.016 * knob) * spineMask;
        ao += (knob > 0.5 ? 28 : -48) * spineMask;
      }
      // Deep paraspinal grooves flanking the dorsal ridge
      const paraEnv = gauss(Math.abs(c) - 0.23, 0.11) * Math.pow(Math.max(0, -s), 2.4) * clamp((y - 0.80) / 0.08, 0, 1) * clamp((1.28 - y) / 0.06, 0, 1);
      rZ -= 0.010 * paraEnv; ao -= 64 * paraEnv;

      // Corded neck tendons
      const neckEnv = gauss(y - 1.335, 0.032) * gauss(Math.abs(c) - 0.54, 0.20) * Math.max(0, s + 0.2);
      rX += 0.007 * neckEnv; rZ += 0.006 * neckEnv; ao += 18 * neckEnv;

      ring.push([rX * c, y, rZ * s + zOff, UV.skin, clamp(ao, 48, 255), bA, wA, bB, wB]);
    }
    torsoRings.push(ring);
  }
  M.addRingLoft(torsoRings, torsoSegs, true, true);

  // =========================================================================
  // 2. FIERCE CONTINUOUS SCULPTED GHOUL HEAD (wider brow/jaw, deep shadowy sockets!)
  // =========================================================================
  const hcY = 1.460, hcZ = 0.044;
  const hSegU = 24, hSegV = 16;
  const headRings = [];
  for (let iv = 1; iv < hSegV; iv++) {
    const phi = (iv / hSegV) * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi);
    const ring = [];
    for (let iu = 0; iu < hSegU; iu++) {
      const th = (iu / hSegU) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      // Broader, lower predatory cranium + stronger gaunt jaw (not a tall narrow egg!)
      const rx = 0.095 * (cp < 0 ? 1 + cp * 0.22 : 1 - cp * 0.06);
      const ry = 0.118;
      const rz = 0.108 * (cp > 0.1 ? 1 + cp * 0.06 : 1 - Math.abs(cp) * 0.04);
      let lx = rx * sp * c, ly = ry * cp, lz = rz * sp * s, ao = 230 + cp * 10;

      if (s < 0 && cp > -0.2) lz -= 0.016 * Math.abs(s) * clamp((cp + 0.2) / 0.8, 0, 1);
      if (s > 0 && cp < -0.15) lz += 0.025 * Math.pow(s, 1.35) * clamp((-cp - 0.15) / 0.55, 0, 1);

      // Heavy furious supraorbital brow overhang
      const browEnv = gauss(cp - 0.25, 0.12) * Math.pow(Math.max(0, s), 1.5) * (0.80 + 0.20 * Math.cos(c * 2.5));
      lz += 0.028 * browEnv; ly -= 0.007 * browEnv * gauss(c, 0.24); ao += 24 * browEnv;

      // Deep dark orbital eye hollows
      const eyeSocket = gauss(cp - 0.04, 0.125) * gauss(Math.abs(c) - 0.39, 0.18) * Math.pow(Math.max(0, s), 1.9);
      lz -= 0.036 * eyeSocket; ao -= 175 * eyeSocket;

      // Sharp protruding cheekbones
      const cheekBone = gauss(cp + 0.18, 0.12) * gauss(Math.abs(c) - 0.60, 0.18) * clamp((s + 0.15) / 0.75, 0, 1);
      lx += Math.sign(c) * 0.016 * cheekBone; lz += 0.014 * cheekBone; ao += 24 * cheekBone;

      // Starved sunken hollow cheeks
      const hollowCheek = gauss(cp + 0.44, 0.16) * gauss(Math.abs(c) - 0.64, 0.22) * clamp((s + 0.20) / 0.80, 0, 1);
      lx -= Math.sign(c) * 0.018 * hollowCheek; ao -= 95 * hollowCheek;

      // Recessed temples
      const temple = gauss(cp - 0.22, 0.14) * gauss(Math.abs(c) - 0.88, 0.16) * clamp((s + 0.35) / 0.8, 0, 1);
      lx -= Math.sign(c) * 0.011 * temple; ao -= 50 * temple;

      // Recessed skull-like nasal bridge + dark dual nostrils
      const noseBridge = gauss(cp + 0.08, 0.14) * gauss(c, 0.12) * Math.pow(Math.max(0, s), 3.0);
      lz += 0.015 * noseBridge; ao += 18 * noseBridge;
      const nostril = gauss(cp + 0.24, 0.065) * gauss(Math.abs(c) - 0.11, 0.065) * Math.pow(Math.max(0, s), 3.5);
      lz -= 0.016 * nostril; ao -= 150 * nostril;

      // Wide snarling open mouth recess
      const mawRecess = gauss(cp + 0.49, 0.125) * gauss(c, 0.42) * Math.pow(Math.max(0, s), 2.3);
      lz -= 0.030 * mawRecess; ao -= 175 * mawRecess;

      // Broader jutting gaunt chin/mandible
      const chin = gauss(cp + 0.78, 0.14) * gauss(c, 0.36) * Math.pow(Math.max(0, s), 1.9);
      lz += 0.020 * chin; ly -= 0.010 * chin; ao += 20 * chin;

      ring.push([lx, hcY + ly, hcZ + lz, UV.skin, clamp(ao, 40, 255), BI.head, 255, 0, 0]);
    }
    headRings.push(ring);
  }
  headRings.reverse();
  M.addRingLoft(headRings, hSegU, true, true);

  // Dark socket liners & luminous amber eyes glowing out of deep hollows
  for (const s of [-1, 1]) {
    M.addEllipsoid(s * 0.038, hcY + 0.006, hcZ + 0.078, 0.023, 0.017, 0.013, 8, 6, UV.darkMaw, 75, BI.head);
    M.addEllipsoid(s * 0.037, hcY + 0.007, hcZ + 0.088, 0.014, 0.0095, 0.009, 8, 6, UV.eyeGlow, 255, BI.head, 255, 0, 0, [0, -s * 0.24, -s * 0.22]);
  }

  // Dark inner maw & full snarling row of sharp bone-ivory fangs
  M.addEllipsoid(0, hcY - 0.058, hcZ + 0.074, 0.044, 0.020, 0.026, 8, 6, UV.darkMaw, 70, BI.head);
  for (const [fx, isCanine] of [[-0.034, false], [-0.021, true], [-0.007, false], [0.007, false], [0.021, true], [0.034, false]]) {
    const fz = hcZ + 0.096 - Math.abs(fx) * 0.42, fl = isCanine ? 0.024 : 0.015;
    M.addTube([
      { p: [fx, hcY - 0.040, fz], r: isCanine ? 0.0050 : 0.0038, bA: BI.head, ao: 245 },
      { p: [fx * 0.96, hcY - 0.040 - fl, fz - 0.002], r: 0.0011, bA: BI.head, ao: 255 },
    ], 4, UV.fangClaw, true, true);
  }
  for (const [fx, isCanine] of [[-0.025, true], [-0.008, false], [0.008, false], [0.025, true]]) {
    const fz = hcZ + 0.092 - Math.abs(fx) * 0.42, fl = isCanine ? 0.019 : 0.013;
    M.addTube([
      { p: [fx, hcY - 0.078, fz], r: isCanine ? 0.0046 : 0.0035, bA: BI.head, ao: 240 },
      { p: [fx * 0.96, hcY - 0.078 + fl, fz - 0.002], r: 0.0010, bA: BI.head, ao: 255 },
    ], 4, UV.fangClaw, true, true);
  }

  // Compact swept-back feral bat-ghoul ears hugging close to the skull
  for (const s of [-1, 1]) {
    M.addTube([
      { p: [s * 0.082, hcY + 0.002, hcZ - 0.004], rx: 0.013, ry: 0.027, bA: BI.head, ao: 205 },
      { p: [s * 0.102, hcY + 0.018, hcZ - 0.038], rx: 0.010, ry: 0.022, bA: BI.head, ao: 222 },
      { p: [s * 0.114, hcY + 0.036, hcZ - 0.076], rx: 0.006, ry: 0.013, bA: BI.head, ao: 232 },
      { p: [s * 0.119, hcY + 0.048, hcZ - 0.100], rx: 0.0025, ry: 0.0035, bA: BI.head, ao: 222 },
    ], 5, UV.skin, true, true);
  }

  // Matted corpse-hair locks sculpted flush against the back cranium contour (ZERO side-profile air gap!)
  const hairLockAngs = [-0.72, -0.44, -0.18, 0.10, 0.38, 0.68];
  for (let hi = 0; hi < hairLockAngs.length; hi++) {
    const a = hairLockAngs[hi], pts = [];
    const lenT = 0.78 + (hi % 3) * 0.12;
    for (let j = 0; j <= 4; j++) {
      const u = j / 4; // 0 = upper crown, 1 = nape/upper back
      const phi = 0.55 + u * 1.85 * lenT; // hugs exact skull spherical contour!
      const sp = Math.sin(Math.min(Math.PI * 0.92, phi)), cp = Math.cos(Math.min(Math.PI * 0.92, phi));
      const rX = 0.095 * sp + 0.005, rZ = 0.110 * sp + 0.010;
      const px = Math.sin(a) * rX * (1 + u * 0.08);
      const py = hcY + 0.118 * cp - Math.max(0, u - 0.65) * 0.08;
      const pz = hcZ - Math.cos(a) * rZ - Math.max(0, u - 0.55) * 0.015;
      const rTube = (1 - u * 0.68) * 0.017;
      const wHead = u > 0.75 ? 195 : 255;
      pts.push({ p: [px, py, pz], rx: rTube * 1.25, ry: rTube * 0.65, bA: BI.head, wA: wHead, bB: BI.chest, wB: 255 - wHead, ao: 175 + (1 - u) * 30 });
    }
    M.addTube(pts, 5, UV.hairWisp, true, true);
  }

  // =========================================================================
  // 3. FULL TATTERED BURIAL COLLAR/MANTLE, LAYERED GRAVE-SHROUD LOINCLOTH & CORD
  // =========================================================================
  // 3a. Full ragged burial collar & torn shoulder-mantle wrapping cleanly around BOTH shoulders & neck base
  const mantleSegs = 20;
  const mantleRings = [];
  for (let i = 0; i <= 4; i++) {
    const t = i / 4; // 0 = lower jagged hem, 1 = snug collar around base of neck
    const ring = [];
    for (let k = 0; k < mantleSegs; k++) {
      const th = (k / mantleSegs) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th); // s > 0 front, s < 0 back
      // Jagged uneven torn hem: shorter across center chest (revealing ribs!), longer tattered drapes over shoulders & upper back
      const shoulderDrap = 0.085 * Math.pow(Math.abs(c), 1.4);
      const backDrap = 0.075 * Math.max(0, -s);
      const tatterJag = (Math.sin(th * 5 + 0.6) * 0.024 + Math.cos(th * 9) * 0.012);
      const yHem = 1.225 - shoulderDrap - backDrap + tatterJag;
      const yTop = 1.312 - 0.014 * Math.max(0, s); // dips slightly in front of throat
      const y = yHem + (yTop - yHem) * t;
      const [trX, trZ, trZOff] = torsoRadiusAt(clamp(y, 1.04, 1.33));
      const pad = 0.016 + (1 - t) * 0.020 + 0.012 * Math.pow(Math.abs(c), 2) * (1 - t);
      const bB = Math.abs(c) > 0.65 ? (c > 0 ? BI.lUA : BI.rUA) : BI.chest;
      const wB = Math.abs(c) > 0.65 ? Math.round((1 - t) * 95) : 0;
      const ao = 188 + t * 30 - (1 - t) * 18 * Math.max(0, Math.sin(th * 5));
      ring.push([(trX + pad) * c, y, (trZ + pad) * s + trZOff, UV.ragDark, clamp(ao, 140, 225), BI.chest, 255 - wB, bB, wB]);
    }
    mantleRings.push(ring);
  }
  M.addHollowShell(mantleRings, mantleSegs, 0.006);

  // 3b. Inner soiled burial loin-wrap hugging pelvis (y=0.67..0.81 -> ZERO peek-through gaps!)
  const wrapSegs = 18;
  const wrapRings = [];
  for (let i = 0; i <= 3; i++) {
    const t = i / 3, y = 0.675 + t * 0.135;
    const [trX, trZ, trZOff] = torsoRadiusAt(y);
    const ring = [];
    for (let k = 0; k < wrapSegs; k++) {
      const th = (k / wrapSegs) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      ring.push([(trX + 0.012) * c, y, (trZ + 0.012) * s + trZOff, UV.ragDark, 182 + t * 22, BI.hips, 255, 0, 0]);
    }
    wrapRings.push(ring);
  }
  M.addHollowShell(wrapRings, wrapSegs, 0.005);

  // 3c. Flush twisted leather waist cord
  const beltSegs = 20, [bRx, bRz, bZ] = torsoRadiusAt(0.805), beltPts = [];
  for (let i = 0; i <= beltSegs; i++) {
    const a = (i / beltSegs) * Math.PI * 2;
    beltPts.push({ p: [Math.cos(a) * (bRx + 0.014), 0.808 + Math.sin(a * 2) * 0.004, Math.sin(a) * (bRz + 0.014) + bZ], rx: 0.012, ry: 0.015, bA: BI.hips, wA: 235, bB: BI.spine, wB: 20, ao: 208 });
  }
  M.addTube(beltPts, 5, UV.leather, false, false);

  // 3d. Overlapping tattered burial loincloth panels hanging from waist cord
  const addLoinPanel = (angCenter, angSpan, yTop, yBot, flare, uv, bLeg) => {
    const rows = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4, y = yTop + (yBot - yTop) * t;
      const [trX, trZ, trZOff] = torsoRadiusAt(Math.max(0.67, y));
      const rx = trX + 0.017 + t * flare, rz = trZ + 0.017 + t * flare;
      const taper = 1 - t * 0.34, wLeg = bLeg ? Math.round(t * t * 140) : 0, wHip = 255 - wLeg;
      const row = [];
      for (let j = 0; j < 3; j++) {
        const u = (j - 1) * taper, a = angCenter + u * angSpan * 0.5;
        const tipDrop = (j === 1 ? -0.044 : 0.014) * t * t;
        row.push([Math.sin(a) * rx, y + tipDrop, Math.cos(a) * rz + trZOff, BI.hips, wHip, bLeg || BI.hips, wLeg]);
      }
      rows.push(row);
    }
    M.addClothStrip(rows, 0.0075, uv, 212, BI.hips, 255);
  };
  addLoinPanel(0.04, 0.92, 0.812, 0.440, 0.038, UV.ragMain, 0);
  addLoinPanel(-0.28, 0.60, 0.808, 0.520, 0.032, UV.ragDark, BI.rTh);
  addLoinPanel(Math.PI - 0.04, 1.00, 0.812, 0.420, 0.042, UV.ragMain, 0);
  addLoinPanel(Math.PI * 0.52, 0.82, 0.810, 0.530, 0.032, UV.ragDark, BI.lTh);
  addLoinPanel(-Math.PI * 0.50, 0.82, 0.810, 0.500, 0.034, UV.ragMain, BI.rTh);

  // =========================================================================
  // 4. SINEWY ARMS (BLENDED DELTOIDS), SNUG IRON MANACLES & 5-CLAWED HANDS (<160 verts/hand)
  // =========================================================================
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const bUA = side === 'l' ? BI.lUA : BI.rUA, bFA = side === 'l' ? BI.lFA : BI.rFA, bH = side === 'l' ? BI.lHand : BI.rHand;
    const ax = s * 0.185;
    M.addEllipsoid(s * 0.158, 1.254, -0.002, 0.060, 0.054, 0.052, 10, 6, UV.skin, 224, BI.chest, 125, bUA, 130);
    M.addTube([
      { p: [ax - s * 0.024, 1.264,  0.000], rx: 0.050, ry: 0.048, bA: bUA, wA: 190, bB: BI.chest, wB: 65, ao: 218 },
      { p: [ax + s * 0.004, 1.185,  0.005], rx: 0.041, ry: 0.044, bA: bUA, ao: 232 },
      { p: [ax + s * 0.002, 1.095,  0.002], rx: 0.036, ry: 0.037, bA: bUA, ao: 224 },
      { p: [ax + s * 0.001, 1.035, -0.004], rx: 0.033, ry: 0.036, bA: bUA, wA: 200, bB: bFA, wB: 55, ao: 222 },
      { p: [ax,             1.005, -0.008], rx: 0.035, ry: 0.038, bA: bUA, wA: 120, bB: bFA, wB: 135, ao: 236 },
      { p: [ax,             0.935,  0.005], rx: 0.036, ry: 0.038, bA: bFA, ao: 232 },
      { p: [ax,             0.840,  0.004], rx: 0.027, ry: 0.029, bA: bFA, ao: 224 },
      { p: [ax,             0.750,  0.002], rx: 0.023, ry: 0.022, bA: bFA, wA: 190, bB: bH, wB: 65, ao: 214 },
    ], 10, UV.skin, true, true);
    M.addEllipsoid(ax, 1.004, -0.036, 0.014, 0.017, 0.014, 6, 4, UV.skin, 240, bFA);

    if (side === 'r') {
      M.addTorus(ax, 0.875, 0.004, 0.029, 0.0085, 12, 5, UV.ragMain, 204, bFA);
      M.addTorus(ax, 0.854, 0.004, 0.028, 0.0080, 12, 5, UV.ragDark, 196, bFA);
    }
    M.addTorus(ax, 0.774, 0.002, 0.026, 0.0095, 12, 6, UV.iron, 234, bFA);
    M.addTorus(ax + s * 0.033, 0.758, -0.004, 0.014, 0.0042, 8, 5, UV.iron, 226, bFA, 255, 0, 0, [0.3, 0, 0.25]);
    M.addTorus(ax + s * 0.040, 0.736, -0.006, 0.013, 0.0040, 8, 5, UV.iron, 218, bFA, 255, 0, 0, [0.3, Math.PI * 0.5, 0.15]);

    // 5-clawed predatory hand (140 verts < 160)
    M.addEllipsoid(ax, 0.706, 0.004, 0.023, 0.042, 0.032, 6, 4, UV.skin, 224, bH);
    const palmIn = -s;
    for (let fi = 0; fi < 4; fi++) {
      const fz = 0.024 - fi * 0.0155, fl = fi === 1 ? 0.096 : fi === 2 ? 0.092 : fi === 0 ? 0.084 : 0.072;
      const spreadX = (fi - 1.5) * 0.004;
      const p0 = [ax + spreadX, 0.674, fz], p1 = [ax + palmIn * 0.012 + spreadX, 0.674 - fl * 0.44, fz + 0.005];
      const p2 = [ax + palmIn * 0.028 + spreadX, 0.674 - fl * 0.76, fz + 0.003], p3 = [ax + palmIn * 0.048 + spreadX, 0.674 - fl * 1.18, fz - 0.006];
      M.addTube([{ p: p0, r: 0.0068, bA: bH, ao: 222 }, { p: p1, r: 0.0058, bA: bH, ao: 234 }, { p: p2, r: 0.0046, bA: bH, ao: 230 }], 4, UV.skin, true, true);
      M.addTube([{ p: p2, r: 0.0048, bA: bH, ao: 242 }, { p: p3, r: 0.0012, bA: bH, ao: 255 }], 4, UV.fangClaw, true, true);
    }
    const t0 = [ax + palmIn * 0.006, 0.720, 0.026], t1 = [ax + palmIn * 0.020, 0.692, 0.040];
    const t2 = [ax + palmIn * 0.030, 0.670, 0.036], t3 = [ax + palmIn * 0.040, 0.646, 0.022];
    M.addTube([{ p: t0, r: 0.0072, bA: bH, ao: 222 }, { p: t1, r: 0.0060, bA: bH, ao: 234 }, { p: t2, r: 0.0048, bA: bH, ao: 232 }], 4, UV.skin, true, true);
    M.addTube([{ p: t2, r: 0.0050, bA: bH, ao: 244 }, { p: t3, r: 0.0013, bA: bH, ao: 255 }], 4, UV.fangClaw, true, true);
  }

  // =========================================================================
  // 5. SINEWY LEGS, WRAPS, ANKLE SHACKLE & 4-TALONED GROUNDED FEET
  // =========================================================================
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1, bTh = side === 'l' ? BI.lTh : BI.rTh, bSh = side === 'l' ? BI.lSh : BI.rSh;
    const lx = s * 0.100;
    M.addTube([
      { p: [lx - s * 0.010, 0.765,  0.000], rx: 0.070, ry: 0.070, bA: BI.hips, wA: 120, bB: bTh, wB: 135, ao: 204 },
      { p: [lx + s * 0.008, 0.660,  0.006], rx: 0.062, ry: 0.064, bA: bTh, ao: 224 },
      { p: [lx + s * 0.005, 0.530,  0.010], rx: 0.051, ry: 0.054, bA: bTh, ao: 228 },
      { p: [lx,             0.420,  0.012], rx: 0.044, ry: 0.048, bA: bTh, wA: 165, bB: bSh, wB: 90, ao: 236 },
      { p: [lx,             0.355, -0.004], rx: 0.044, ry: 0.048, bA: bSh, ao: 228 },
      { p: [lx,             0.260, -0.012], rx: 0.045, ry: 0.051, bA: bSh, ao: 234 },
      { p: [lx,             0.145, -0.004], rx: 0.029, ry: 0.032, bA: bSh, ao: 218 },
      { p: [lx,             0.072,  0.002], rx: 0.027, ry: 0.028, bA: bSh, ao: 212 },
    ], 10, UV.skin, true, true);
    M.addEllipsoid(lx, 0.415, 0.046, 0.020, 0.023, 0.013, 7, 5, UV.skin, 244, bTh, 175, bSh, 80);

    if (side === 'r') {
      M.addTorus(lx, 0.215, -0.008, 0.039, 0.0095, 12, 5, UV.ragDark, 198, bSh);
      M.addTorus(lx, 0.186, -0.006, 0.035, 0.0090, 12, 5, UV.ragMain, 204, bSh);
    } else {
      M.addTorus(lx, 0.105, 0.000, 0.031, 0.0095, 12, 6, UV.iron, 230, bSh);
    }

    M.addTube([
      { p: [lx, 0.034, -0.052], rx: 0.024, ry: 0.028, bA: bSh, ao: 198 },
      { p: [lx, 0.042, -0.005], rx: 0.028, ry: 0.032, bA: bSh, ao: 216 },
      { p: [lx, 0.036,  0.045], rx: 0.035, ry: 0.022, bA: bSh, ao: 226 },
      { p: [lx, 0.024,  0.092], rx: 0.038, ry: 0.016, bA: bSh, ao: 224 },
    ], 7, UV.skin, true, true);
    for (let ti = 0; ti < 4; ti++) {
      const ox = s * (-0.024 + ti * 0.017), len = ti === 1 ? 0.070 : ti === 2 ? 0.066 : ti === 0 ? 0.058 : 0.050;
      const p0 = [lx + ox * 0.85, 0.023, 0.088], p1 = [lx + ox * 1.02, 0.017, 0.088 + len * 0.56], p2 = [lx + ox * 1.14, 0.008, 0.088 + len];
      M.addTube([{ p: p0, r: 0.0082, bA: bSh, ao: 220 }, { p: p1, r: 0.0066, bA: bSh, ao: 230 }], 4, UV.skin, true, true);
      M.addTube([{ p: p1, r: 0.0062, bA: bSh, ao: 242 }, { p: p2, r: 0.0018, bA: bSh, ao: 252 }], 4, UV.fangClaw, true, true);
    }
  }

  const count = M.pos.length / 3;
  const nrm = M.computeNormals();
  let cntL = 0, cntR = 0, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const b = M.si[i * 4];
    if (b === BI.lHand) cntL++; else if (b === BI.rHand) cntR++;
    const y = M.pos[i * 3 + 1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  console.log(`Built Catacomb Ghoul v3: verts=${count}, tris=${M.idx.length / 3}, lHandVerts=${cntL}, rHandVerts=${cntR}, y=[${minY.toFixed(3)}, ${maxY.toFixed(3)}]`);
  if (cntL >= 160 || cntR >= 160) throw new Error(`Hand vertex count must stay < 160 (got L=${cntL}, R=${cntR})`);
  if (count >= 65535) throw new Error(`Ghoul exceeds uint16 vertex limit (${count})`);

  return {
    count,
    pos: new Float32Array(M.pos),
    uv: new Float32Array(M.uv),
    ao: new Uint8Array(M.ao),
    index: new Uint16Array(M.idx),
    src: new Uint16Array(M.src),
    si: new Uint8Array(M.si),
    sw: new Uint8Array(M.sw),
    nrm,
  };
}

function repackFoesWithGhoul(ghoul) {
  const foesJson = JSON.parse(fs.readFileSync(FOES_JSON, 'utf8'));
  const oldBin = fs.readFileSync(FOES_BIN);
  const BYTES = { float32: 4, uint8: 1, uint16: 2, uint32: 4, int8: 1, int16: 2 };
  const ORDER = ['goblin', 'dwarf', 'imp', 'demon', 'ogre', 'skeleton'];

  const rawMeshes = {};
  for (const name of ORDER) {
    if (name === 'goblin') continue;
    const entry = foesJson.meshes[name];
    if (!entry) continue;
    const rec = { count: entry.count, arrays: {} };
    for (const [k, val] of Object.entries(entry)) {
      if (k === 'count') continue;
      const [off, len, kind] = val;
      rec.arrays[k] = { buf: Buffer.from(oldBin.subarray(off, off + len * BYTES[kind])), len, kind };
    }
    rawMeshes[name] = rec;
  }

  foesJson.bones.goblin = [
    ['root', -1, [0, 0, 0]],
    ['hips', 0, [0, 0.78, 0]],
    ['spine', 1, [0, 0.10, 0]],
    ['chest', 2, [0, 0.21, 0]],
    ['head', 3, [0, 0.24, 0]],
    ['lUA', 3, [0.185, 0.185, 0]],
    ['lFA', 5, [0, -0.27, 0]],
    ['lHand', 6, [0, -0.26, 0]],
    ['rUA', 3, [-0.185, 0.185, 0]],
    ['rFA', 8, [0, -0.27, 0]],
    ['rHand', 9, [0, -0.26, 0]],
    ['lTh', 1, [0.10, -0.03, 0]],
    ['lSh', 11, [0, -0.35, 0]],
    ['rTh', 1, [-0.10, -0.03, 0]],
    ['rSh', 13, [0, -0.35, 0]],
  ];
  foesJson.info.goblin = { scale: 0.74, height: 1.60, hipsY: 0.78 };

  const chunks = [];
  let cursor = 0;
  const appendRaw = (entry, key, buf, len, kind) => {
    const pad = (4 - (cursor & 3)) & 3;
    if (pad > 0) { chunks.push(Buffer.alloc(pad)); cursor += pad; }
    entry[key] = [cursor, len, kind];
    chunks.push(buf);
    cursor += buf.byteLength;
  };
  const appendTyped = (entry, key, arr, kind) => {
    appendRaw(entry, key, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), arr.length, kind);
  };

  for (const name of ORDER) {
    if (name === 'goblin') {
      const entry = { count: ghoul.count };
      appendTyped(entry, 'pos', ghoul.pos, 'float32');
      appendTyped(entry, 'uv', ghoul.uv, 'float32');
      appendTyped(entry, 'ao', ghoul.ao, 'uint8');
      appendTyped(entry, 'index', ghoul.index, 'uint16');
      appendTyped(entry, 'src', ghoul.src, 'uint16');
      appendTyped(entry, 'si', ghoul.si, 'uint8');
      appendTyped(entry, 'sw', ghoul.sw, 'uint8');
      appendTyped(entry, 'nrm', ghoul.nrm, 'float32');
      foesJson.meshes.goblin = entry;
    } else if (rawMeshes[name]) {
      const rec = rawMeshes[name], entry = { count: rec.count };
      for (const [k, a] of Object.entries(rec.arrays)) appendRaw(entry, k, a.buf, a.len, a.kind);
      foesJson.meshes[name] = entry;
    }
  }

  const newBin = Buffer.concat(chunks);
  fs.writeFileSync(FOES_BIN, newBin);
  fs.writeFileSync(FOES_JSON, JSON.stringify(foesJson));
  console.log(`Repacked chars/foes.bin (${oldBin.byteLength} -> ${newBin.byteLength} bytes)`);
}

stampSwatchesIntoPng();
repackFoesWithGhoul(buildGhoul());
