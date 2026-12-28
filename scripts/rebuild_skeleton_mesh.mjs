/**
 * Rebuilds the `skeleton` mesh inside `chars/foes.bin` & `chars/foes.json` with a
 * clean, manifold, anatomically sculpted 3D human skeleton (skull + jaw + teeth,
 * continuous vertebral column, hollow 9-pair curved ribcage + sternum, clavicles +
 * scapulae, connected pelvis + sacrum, humerus + twin radius/ulna + 5-fingered hands,
 * femur + patella + twin tibia/fibula + 5-toed skeletal feet).
 *
 * Idempotent: preserves goblin, dwarf, imp, demon, and ogre byte-for-byte.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FOES_JSON = path.join(ROOT, 'chars', 'foes.json');
const FOES_BIN = path.join(ROOT, 'chars', 'foes.bin');

// Bone indices matching foes.json bones.skeleton
const BI = {
  root: 0, hips: 1, spine: 2, chest: 3, head: 4,
  lUA: 5, lFA: 6, lHand: 7, rUA: 8, rFA: 9, rHand: 10,
  lTh: 11, lSh: 12, rTh: 13, rSh: 14,
};

// Verified UVs in chars/foe_skeleton.png (flipY=true -> v = 1 - y/1024)
const UV_BONE = [0.066, 0.965];   // bright aged ivory bone (REG.skin)
const UV_SHADE = [0.754, 0.980];  // weathered shaded bone (joints/crevices)
const UV_DARK = [0.223, 0.840];   // deep dark orbital/nasal cavity
const UV_TEETH = [0.223, 0.715];  // enamel white teeth (REG.eyewhite)

class SkelBuilder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.ao = [];
    this.idx = [];
    this.si = [];
    this.sw = [];
    this.src = [];
    this.nextSrc = 0;
  }

  _pushVert(x, y, z, uv, ao, boneA, wA = 255, boneB = 0, wB = 0, srcId = -1) {
    const vi = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.uv.push(uv[0], uv[1]);
    this.ao.push(Math.max(0, Math.min(255, Math.round(ao))));
    this.si.push(boneA, boneB, 0, 0);
    this.sw.push(wA, wB, 0, 0);
    this.src.push(srcId >= 0 ? srcId : this.nextSrc++);
    return vi;
  }

  _addTri(a, b, c) {
    this.idx.push(a, b, c);
  }

  /** Closed ellipsoid centered at (cx,cy,cz) with radii (rx,ry,rz) and optional XYZ Euler rotation */
  addEllipsoid(cx, cy, cz, rx, ry, rz, segU, segV, uv, ao, bA, wA = 255, bB = 0, wB = 0, rot = null) {
    const startV = this.pos.length / 3;
    const tx = (px, py, pz) => {
      if (!rot) return [cx + px, cy + py, cz + pz];
      let x = px, y = py, z = pz;
      if (rot[0]) { const c = Math.cos(rot[0]), s = Math.sin(rot[0]), ny = y * c - z * s, nz = y * s + z * c; y = ny; z = nz; }
      if (rot[1]) { const c = Math.cos(rot[1]), s = Math.sin(rot[1]), nx = x * c + z * s, nz = -x * s + z * c; x = nx; z = nz; }
      if (rot[2]) { const c = Math.cos(rot[2]), s = Math.sin(rot[2]), nx = x * c - y * s, ny = x * s + y * c; x = nx; y = ny; }
      return [cx + x, cy + y, cz + z];
    };
    const rings = [];
    const topSrc = this.nextSrc++;
    const topPt = tx(0, ry, 0);
    const topV = this._pushVert(topPt[0], topPt[1], topPt[2], uv, ao, bA, wA, bB, wB, topSrc);
    for (let iv = 1; iv < segV; iv++) {
      const phi = (iv / segV) * Math.PI;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      const ring = [];
      for (let iu = 0; iu < segU; iu++) {
        const th = (iu / segU) * Math.PI * 2;
        const pt = tx(rx * sp * Math.cos(th), ry * cp, rz * sp * Math.sin(th));
        const vertAo = ao * (0.86 + 0.14 * cp);
        ring.push(this._pushVert(pt[0], pt[1], pt[2], uv, vertAo, bA, wA, bB, wB));
      }
      rings.push(ring);
    }
    const botSrc = this.nextSrc++;
    const botPt = tx(0, -ry, 0);
    const botV = this._pushVert(botPt[0], botPt[1], botPt[2], uv, ao * 0.78, bA, wA, bB, wB, botSrc);
    // Top cap (CCW looking from outside +Y: topV -> r[i+1] -> r[i])
    for (let iu = 0; iu < segU; iu++) {
      const n = (iu + 1) % segU;
      this._addTri(topV, rings[0][n], rings[0][iu]);
    }
    // Middle quads
    for (let iv = 0; iv < rings.length - 1; iv++) {
      const r0 = rings[iv], r1 = rings[iv + 1];
      for (let iu = 0; iu < segU; iu++) {
        const n = (iu + 1) % segU;
        this._addTri(r0[iu], r0[n], r1[n]);
        this._addTri(r0[iu], r1[n], r1[iu]);
      }
    }
    // Bottom cap
    const last = rings[rings.length - 1];
    for (let iu = 0; iu < segU; iu++) {
      const n = (iu + 1) % segU;
      this._addTri(botV, last[iu], last[n]);
    }
    return this.pos.length / 3 - startV;
  }

  /** Smooth swept closed tube along array of control rings: [{ p:[x,y,z], rx, ry, bA, wA, bB, wB, ao }] */
  addTube(pts, segs, uv, capStart = true, capEnd = true) {
    const rings = [];
    // Compute stable parallel-transport frames along polyline
    let prevT = null, prevN = null;
    for (let i = 0; i < pts.length; i++) {
      const pPrev = pts[Math.max(0, i - 1)].p;
      const pNext = pts[Math.min(pts.length - 1, i + 1)].p;
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      let nx, ny, nz;
      if (!prevN) {
        const ax = Math.abs(ty) < 0.9 ? 0 : 1, ay = Math.abs(ty) < 0.9 ? 1 : 0, az = 0;
        nx = ty * az - tz * ay; ny = tz * ax - tx * az; nz = tx * ay - ty * ax;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
      } else {
        // Project previous normal orthogonal to new tangent
        const d = prevN[0] * tx + prevN[1] * ty + prevN[2] * tz;
        nx = prevN[0] - tx * d; ny = prevN[1] - ty * d; nz = prevN[2] - tz * d;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
      }
      // Binormal B = T x N
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      prevT = [tx, ty, tz]; prevN = [nx, ny, nz];
      const c = pts[i];
      const rx = c.rx ?? c.r ?? 0.015, ry = c.ry ?? c.r ?? 0.015;
      const bA = c.bA, wA = c.wA ?? 255, bB = c.bB ?? 0, wB = c.wB ?? 0;
      const ao = c.ao ?? 228;
      const ring = [];
      for (let k = 0; k < segs; k++) {
        const a = (k / segs) * Math.PI * 2;
        const ca = Math.cos(a) * rx, sa = Math.sin(a) * ry;
        const vx = c.p[0] + nx * ca + bx * sa;
        const vy = c.p[1] + ny * ca + by * sa;
        const vz = c.p[2] + nz * ca + bz * sa;
        ring.push(this._pushVert(vx, vy, vz, c.uv ?? uv, ao, bA, wA, bB, wB));
      }
      rings.push(ring);
    }
    // Check winding direction: B = T x N => as k increases (N -> B), (r0[k+1]-r0[k]) x (r1[k]-r0[k]) points along B x T = -N (inward)!
    // Therefore outward CCW triangles are (r0[k], r1[k], r1[n]) and (r0[k], r1[n], r0[n]).
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i], r1 = rings[i + 1];
      for (let k = 0; k < segs; k++) {
        const n = (k + 1) % segs;
        this._addTri(r0[k], r1[k], r1[n]);
        this._addTri(r0[k], r1[n], r0[n]);
      }
    }
    if (capStart) {
      const c0 = pts[0], r0 = rings[0];
      const cv = this._pushVert(c0.p[0], c0.p[1], c0.p[2], c0.uv ?? uv, (c0.ao ?? 220) * 0.9, c0.bA, c0.wA ?? 255, c0.bB ?? 0, c0.wB ?? 0);
      for (let k = 0; k < segs; k++) this._addTri(cv, r0[k], r0[(k + 1) % segs]);
    }
    if (capEnd) {
      const c1 = pts[pts.length - 1], r1 = rings[rings.length - 1];
      const cv = this._pushVert(c1.p[0], c1.p[1], c1.p[2], c1.uv ?? uv, (c1.ao ?? 220) * 0.9, c1.bA, c1.wA ?? 255, c1.bB ?? 0, c1.wB ?? 0);
      for (let k = 0; k < segs; k++) this._addTri(cv, r1[(k + 1) % segs], r1[k]);
    }
  }

  /** Sculpted anatomical long bone between p0 and p1 with flared epiphyses/condyles */
  addLongBone(p0, p1, rMid, rEnd0, rEnd1, segs, uv, bA, ao = 232) {
    const L = (t) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
    this.addTube([
      { p: L(0.00), r: rEnd0 * 0.65, bA, ao: ao * 0.85 },
      { p: L(0.06), r: rEnd0, bA, ao: ao * 0.95 },
      { p: L(0.18), r: rMid * 1.08, bA, ao },
      { p: L(0.50), r: rMid, bA, ao },
      { p: L(0.82), r: rMid * 1.08, bA, ao },
      { p: L(0.94), r: rEnd1, bA, ao: ao * 0.95 },
      { p: L(1.00), r: rEnd1 * 0.65, bA, ao: ao * 0.85 },
    ], segs, uv, true, true);
  }

  /** Clean closed box centered at (cx,cy,cz) with dimensions (sx,sy,sz) */
  addBox(cx, cy, cz, sx, sy, sz, uv, ao, bA, wA = 255, bB = 0, wB = 0) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const corners = [
      [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz],
      [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
    ];
    const faces = [
      [0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0],
    ];
    const baseSrc = this.nextSrc;
    this.nextSrc += 8;
    for (const [a, b, c, d] of faces) {
      const va = this._pushVert(...corners[a], uv, ao, bA, wA, bB, wB, baseSrc + a);
      const vb = this._pushVert(...corners[b], uv, ao, bA, wA, bB, wB, baseSrc + b);
      const vc = this._pushVert(...corners[c], uv, ao, bA, wA, bB, wB, baseSrc + c);
      const vd = this._pushVert(...corners[d], uv, ao, bA, wA, bB, wB, baseSrc + d);
      this._addTri(va, vb, vc);
      this._addTri(va, vc, vd);
    }
  }

  computeNormals() {
    const nv = this.pos.length / 3;
    const acc = new Float32Array(this.nextSrc * 3);
    for (let t = 0; t < this.idx.length; t += 3) {
      const ia = this.idx[t], ib = this.idx[t + 1], ic = this.idx[t + 2];
      const a = ia * 3, b = ib * 3, c = ic * 3;
      const ux = this.pos[b] - this.pos[a], uy = this.pos[b + 1] - this.pos[a + 1], uz = this.pos[b + 2] - this.pos[a + 2];
      const vx = this.pos[c] - this.pos[a], vy = this.pos[c + 1] - this.pos[a + 1], vz = this.pos[c + 2] - this.pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const vi of [ia, ib, ic]) {
        const k = this.src[vi] * 3;
        acc[k] += nx; acc[k + 1] += ny; acc[k + 2] += nz;
      }
    }
    const nrm = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) {
      const k = this.src[i] * 3;
      const l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1;
      nrm[i * 3] = acc[k] / l;
      nrm[i * 3 + 1] = acc[k + 1] / l;
      nrm[i * 3 + 2] = acc[k + 2] / l;
    }
    return nrm;
  }
}

function buildSkeleton() {
  const S = new SkelBuilder();

  // =========================================================================
  // 1. SKULL, CHEEKBONES, DARK ORBITS, TEETH, JAW & CERVICAL SPINE (BI.head=4)
  // =========================================================================
  // Cervical spine (C7..C2) connecting chest top (y=1.55) cleanly into occipital skull base (y=1.66)
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const y = 1.560 + t * 0.095, z = -0.022 + t * 0.008;
    const bA = i < 2 ? BI.chest : BI.head, wA = i === 1 ? 128 : 255, bB = i === 1 ? BI.head : 0, wB = i === 1 ? 127 : 0;
    S.addEllipsoid(0, y, z, 0.022, 0.011, 0.020, 8, 5, UV_SHADE, 195, bA, wA, bB, wB);
    S.addEllipsoid(0, y - 0.004, z - 0.020, 0.007, 0.007, 0.015, 5, 4, UV_SHADE, 175, bA, wA, bB, wB);
  }
  // Cranium dome (top at y=1.838 so kettle_helm fits snugly over brow!)
  S.addEllipsoid(0, 1.748, -0.010, 0.078, 0.090, 0.096, 14, 10, UV_BONE, 240, BI.head);
  // Supraorbital brow ridge & glabella
  S.addTube([
    { p: [-0.064, 1.726, 0.056], r: 0.011, bA: BI.head, ao: 225 },
    { p: [-0.036, 1.734, 0.079], r: 0.013, bA: BI.head, ao: 245 },
    { p: [0.000, 1.730, 0.083], r: 0.012, bA: BI.head, ao: 235 },
    { p: [0.036, 1.734, 0.079], r: 0.013, bA: BI.head, ao: 245 },
    { p: [0.064, 1.726, 0.056], r: 0.011, bA: BI.head, ao: 225 },
  ], 7, UV_BONE);
  // Dark recessed orbital sockets (left & right) + nasal piriform cavity
  for (const s of [-1, 1]) {
    S.addEllipsoid(s * 0.032, 1.714, 0.072, 0.022, 0.018, 0.018, 8, 6, UV_DARK, 28, BI.head);
    // Orbital rim cheekbone (zygomatic arch) curving cleanly from under eye back to temple
    S.addTube([
      { p: [s * 0.014, 1.696, 0.082], r: 0.009, bA: BI.head, ao: 235 },
      { p: [s * 0.048, 1.694, 0.072], r: 0.013, bA: BI.head, ao: 242 },
      { p: [s * 0.070, 1.698, 0.044], r: 0.011, bA: BI.head, ao: 220 },
      { p: [s * 0.074, 1.706, 0.002], r: 0.009, bA: BI.head, ao: 205 },
    ], 6, UV_BONE);
  }
  // Nasal bridge & dark triangular nasal aperture
  S.addEllipsoid(0, 1.712, 0.085, 0.009, 0.016, 0.010, 6, 5, UV_BONE, 240, BI.head);
  S.addEllipsoid(0, 1.690, 0.080, 0.012, 0.016, 0.012, 6, 5, UV_DARK, 26, BI.head);
  // Upper maxilla + upper tooth row (bright enamel)
  S.addEllipsoid(0, 1.674, 0.064, 0.042, 0.019, 0.032, 10, 6, UV_BONE, 225, BI.head);
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.25;
    S.addBox(Math.sin(a) * 0.035, 1.656, 0.052 + Math.cos(a) * 0.034, 0.010, 0.014, 0.009, UV_TEETH, 245, BI.head);
    S.addBox(Math.sin(a) * 0.032, 1.640, 0.049 + Math.cos(a) * 0.032, 0.009, 0.012, 0.008, UV_TEETH, 230, BI.head);
  }
  // Articulated U-shaped mandible (jawbone + ascending rami to temporomandibular joint)
  S.addTube([
    { p: [-0.062, 1.694, 0.006], r: 0.009, bA: BI.head, ao: 195 },
    { p: [-0.056, 1.644, 0.014], r: 0.012, bA: BI.head, ao: 210 },
    { p: [-0.034, 1.628, 0.058], r: 0.013, bA: BI.head, ao: 232 },
    { p: [0.000, 1.624, 0.075], r: 0.014, bA: BI.head, ao: 242 },
    { p: [0.034, 1.628, 0.058], r: 0.013, bA: BI.head, ao: 232 },
    { p: [0.056, 1.644, 0.014], r: 0.012, bA: BI.head, ao: 210 },
    { p: [0.062, 1.694, 0.006], r: 0.009, bA: BI.head, ao: 195 },
  ], 7, UV_BONE);

  // =========================================================================
  // 2. CONTINUOUS VERTEBRAL COLUMN (L5..T1), HOLLOW RIBCAGE, STERNUM, CLAVICLES & SCAPULAE
  // =========================================================================
  // 13 distinct vertebrae running continuously from sacrum (y=0.98) up to C7 (y=1.54)
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const y = 0.985 + t * 0.555;
    const z = -0.044 + Math.sin(t * Math.PI * 1.15) * -0.016 + (t < 0.35 ? 0.016 * (1 - t / 0.35) : 0);
    const bA = y < 1.06 ? BI.hips : y < 1.24 ? BI.spine : BI.chest;
    const rad = 0.029 - t * 0.007;
    S.addEllipsoid(0, y, z, rad, 0.017, rad * 0.88, 8, 5, UV_BONE, 215, bA);
    // Dorsal spinous process ridge down the back
    S.addEllipsoid(0, y - 0.008, z - rad * 1.15, 0.008, 0.011, 0.022, 6, 4, UV_SHADE, 185, bA);
    // Transverse processes
    if (i >= 1 && i <= 11) {
      S.addTube([
        { p: [-rad * 1.45, y, z - 0.008], r: 0.007, bA, ao: 190 },
        { p: [rad * 1.45, y, z - 0.008], r: 0.007, bA, ao: 190 },
      ], 5, UV_SHADE);
    }
  }
  // Sternum (manubrium + body + xiphoid tip) down front midline of ribcage
  S.addTube([
    { p: [0, 1.495, 0.072], rx: 0.032, ry: 0.011, bA: BI.chest, ao: 242 },
    { p: [0, 1.445, 0.086], rx: 0.022, ry: 0.010, bA: BI.chest, ao: 245 },
    { p: [0, 1.360, 0.095], rx: 0.020, ry: 0.010, bA: BI.chest, ao: 242 },
    { p: [0, 1.285, 0.092], rx: 0.016, ry: 0.009, bA: BI.chest, ao: 230 },
    { p: [0, 1.245, 0.084], rx: 0.009, ry: 0.006, bA: BI.chest, ao: 210 },
  ], 8, UV_BONE);

  // 9 pairs of clean curved 3D tubular ribs (hollow daylight gaps between every rib!)
  const ribSpecs = [
    // [yBack, yFront, widthX, depthFwd, joinsSternum]
    [1.505, 1.482, 0.104, 0.074, true],
    [1.468, 1.442, 0.124, 0.088, true],
    [1.430, 1.402, 0.136, 0.095, true],
    [1.392, 1.362, 0.142, 0.098, true],
    [1.354, 1.324, 0.142, 0.096, true],
    [1.316, 1.288, 0.138, 0.092, true],
    [1.278, 1.258, 0.132, 0.084, false], // costal arch rib 7
    [1.242, 1.236, 0.122, 0.068, false], // costal arch rib 8
    [1.206, 1.214, 0.106, 0.044, false], // floating rib 9
  ];
  for (let ri = 0; ri < ribSpecs.length; ri++) {
    const [yB, yF, wx, zF, joins] = ribSpecs[ri];
    const bA = ri >= 7 ? BI.spine : BI.chest;
    const zB = -0.056;
    for (const s of [-1, 1]) {
      const pts = [
        { p: [s * 0.020, yB, zB], rx: 0.0085, ry: 0.0095, bA, ao: 185 },
        { p: [s * wx * 0.56, yB - 0.006, zB - 0.016], rx: 0.0085, ry: 0.010, bA, ao: 205 },
        { p: [s * wx * 0.96, (yB + yF) * 0.50, -0.014], rx: 0.008, ry: 0.0105, bA, ao: 235 },
        { p: [s * wx * 0.92, yF - 0.006, zF * 0.52], rx: 0.008, ry: 0.010, bA, ao: 242 },
      ];
      if (joins) {
        pts.push({ p: [s * wx * 0.45, yF, zF * 0.95], rx: 0.0075, ry: 0.0095, bA, ao: 240 });
        pts.push({ p: [s * 0.016, yF + 0.004, zF], rx: 0.007, ry: 0.0085, bA, ao: 225 });
      } else if (ri <= 7) {
        pts.push({ p: [s * wx * 0.52, yF + 0.010, zF * 0.90], rx: 0.0075, ry: 0.009, bA, ao: 230 });
        pts.push({ p: [s * (0.032 + (ri - 6) * 0.022), 1.258 - (ri - 6) * 0.016, 0.080 - (ri - 6) * 0.012], rx: 0.0065, ry: 0.008, bA, ao: 215 });
      }
      S.addTube(pts, 6, UV_BONE);
    }
  }

  // S-curved Clavicles (collarbones) & rear Scapulae (shoulder blades with glenoid sockets)
  for (const s of [-1, 1]) {
    S.addTube([
      { p: [s * 0.022, 1.498, 0.072], r: 0.0105, bA: BI.chest, ao: 238 },
      { p: [s * 0.075, 1.514, 0.074], r: 0.010, bA: BI.chest, ao: 245 },
      { p: [s * 0.140, 1.526, 0.044], r: 0.010, bA: BI.chest, ao: 240 },
      { p: [s * 0.194, 1.536, 0.004], r: 0.013, bA: BI.chest, ao: 235 },
    ], 7, UV_BONE);
    // Triangular scapula plate on upper back + acromion ridge
    S.addEllipsoid(s * 0.112, 1.425, -0.074, 0.046, 0.072, 0.013, 8, 6, UV_SHADE, 205, BI.chest, 255, 0, 0, [0.12, -s * 0.25, s * 0.18]);
    // Scapular spine ridge running out to acromion cap over humeral head
    S.addTube([
      { p: [s * 0.072, 1.468, -0.082], r: 0.009, bA: BI.chest, ao: 215 },
      { p: [s * 0.145, 1.498, -0.068], r: 0.011, bA: BI.chest, ao: 228 },
      { p: [s * 0.196, 1.532, -0.016], r: 0.013, bA: BI.chest, ao: 235 },
    ], 6, UV_BONE);
  }

  // =========================================================================
  // 3. CONNECTED PELVIS & SACRUM (BI.hips = 1) — ZERO FLOATING PUBIC BARS!
  // =========================================================================
  // Triangular sacrum + coccyx
  S.addTube([
    { p: [0, 0.995, -0.042], rx: 0.056, ry: 0.022, bA: BI.hips, ao: 222 },
    { p: [0, 0.945, -0.052], rx: 0.042, ry: 0.018, bA: BI.hips, ao: 212 },
    { p: [0, 0.892, -0.048], rx: 0.018, ry: 0.012, bA: BI.hips, ao: 190 },
  ], 8, UV_BONE);
  // Left & right flared iliac crest wings + acetabular hip sockets + connected pubic arch!
  for (const s of [-1, 1]) {
    // Iliac wing blade curving smoothly from sacrum out to iliac crest & down into hip socket
    S.addTube([
      { p: [s * 0.044, 0.980, -0.044], rx: 0.016, ry: 0.028, bA: BI.hips, ao: 205 },
      { p: [s * 0.105, 1.008, -0.024], rx: 0.016, ry: 0.036, bA: BI.hips, ao: 238 },
      { p: [s * 0.134, 0.992, 0.022], rx: 0.015, ry: 0.034, bA: BI.hips, ao: 242 },
      { p: [s * 0.114, 0.928, 0.012], rx: 0.022, ry: 0.026, bA: BI.hips, ao: 225 },
    ], 8, UV_BONE);
    // Acetabular socket cup right around [s*0.10, 0.91, 0]
    S.addEllipsoid(s * 0.098, 0.918, 0.004, 0.030, 0.030, 0.028, 8, 6, UV_SHADE, 200, BI.hips);
    // Superior & inferior pubic rami connecting hip socket directly into central pubic symphysis!
    S.addTube([
      { p: [s * 0.098, 0.918, 0.008], r: 0.014, bA: BI.hips, ao: 215 },
      { p: [s * 0.052, 0.902, 0.040], r: 0.013, bA: BI.hips, ao: 230 },
      { p: [0.000, 0.898, 0.046], r: 0.014, bA: BI.hips, ao: 232 },
    ], 7, UV_BONE);
    // Lower ischial loop connecting back up to acetabulum
    S.addTube([
      { p: [s * 0.008, 0.888, 0.040], r: 0.010, bA: BI.hips, ao: 195 },
      { p: [s * 0.064, 0.866, 0.004], r: 0.013, bA: BI.hips, ao: 195 },
      { p: [s * 0.094, 0.906, -0.010], r: 0.014, bA: BI.hips, ao: 205 },
    ], 6, UV_SHADE);
  }

  // =========================================================================
  // 4. ARMS: HUMERUS, TWIN RADIUS+ULNA, AND 5-FINGERED SKELETAL HANDS
  // =========================================================================
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const bUA = side === 'l' ? BI.lUA : BI.rUA;
    const bFA = side === 'l' ? BI.lFA : BI.rFA;
    const bH = side === 'l' ? BI.lHand : BI.rHand;
    const sx = s * 0.20;
    // Humeral ball head inside shoulder joint (y=1.52)
    S.addEllipsoid(sx, 1.515, 0, 0.025, 0.027, 0.025, 8, 6, UV_BONE, 232, bUA);
    // Humerus shaft down to elbow condyles (y=1.23)
    S.addLongBone([sx, 1.505, 0], [sx, 1.235, 0], 0.0155, 0.023, 0.022, 8, UV_BONE, bUA, 236);
    // Flared medial & lateral elbow epicondyles
    S.addEllipsoid(sx, 1.232, 0.002, 0.027, 0.016, 0.018, 8, 5, UV_SHADE, 220, bUA);

    // Elbow olecranon process + TWIN FOREARM BONES (Ulna medial + Radius lateral with real daylight gap!)
    S.addEllipsoid(sx - s * 0.005, 1.234, -0.014, 0.014, 0.016, 0.016, 7, 5, UV_SHADE, 210, bFA);
    // Ulna (medial-rear: x = sx - s*0.008)
    S.addLongBone([sx - s * 0.008, 1.230, -0.006], [sx - s * 0.009, 0.974, -0.008], 0.0095, 0.014, 0.011, 7, UV_BONE, bFA, 228);
    // Radius (lateral-front: x = sx + s*0.011 -> ~1.9cm center spacing leaving visible bone gap!)
    S.addLongBone([sx + s * 0.010, 1.226, 0.008], [sx + s * 0.011, 0.974, 0.010], 0.0095, 0.012, 0.014, 7, UV_BONE, bFA, 236);

    // 5-FINGERED SKELETAL HAND (< 150 vertices per hand so buildFistMorph preserves fingers & sets exact grip centroid!)
    // Wrist joint is at [sx, 0.97, 0]. Palm inward is -s*X (right hand palm faces +X, left hand palm faces -X).
    // Right hand fingers curl cleanly around a +Z cylindrical bore centered at [sx + 0.024, 0.888, 0] for the pickaxe shaft!
    const palmDir = -s; // +1 for right hand, -1 for left hand
    // Carpal wrist cluster (box = 24 verts)
    S.addBox(sx, 0.958, 0.002, 0.022, 0.024, 0.044, UV_SHADE, 218, bH);
    // 4 finger rays (index -> pinky along +Z -> -Z), each a crisp 4-sided 3-segment curved bone tube (~22 verts each * 4 = 88 verts)
    const fingerZs = [0.022, 0.007, -0.008, -0.022];
    const fingerLens = [0.095, 0.104, 0.098, 0.082];
    const curlAmt = side === 'r' ? 1.0 : 0.42; // right hand grips pickaxe bore; left hand naturally curved!
    for (let fi = 0; fi < 4; fi++) {
      const fz = fingerZs[fi], fl = fingerLens[fi];
      const p0 = [sx, 0.946, fz]; // knuckle base
      const p1 = [sx - palmDir * 0.008 * curlAmt, 0.946 - fl * 0.45, fz * 1.08]; // proximal knuckle
      const p2 = [sx + palmDir * (0.012 + 0.018 * curlAmt), 0.946 - fl * (0.86 - 0.14 * curlAmt), fz * 1.05]; // mid phalanx
      const p3 = [sx + palmDir * (0.022 + 0.026 * curlAmt), 0.946 - fl * (1.02 - 0.42 * curlAmt), fz * 0.98]; // fingertip curled around bore!
      S.addTube([
        { p: p0, r: 0.0062, bA: bH, ao: 225 },
        { p: p1, r: 0.0056, bA: bH, ao: 235 },
        { p: p2, r: 0.0048, bA: bH, ao: 230 },
        { p: p3, r: 0.0038, bA: bH, ao: 220 },
      ], 4, UV_BONE, true, true);
    }
    // Opposable thumb on +Z side (22 verts -> total per hand = 24 + 88 + 22 = 134 verts < 160!)
    S.addTube([
      { p: [sx + palmDir * 0.006, 0.948, 0.022], r: 0.0070, bA: bH, ao: 225 },
      { p: [sx + palmDir * (0.016 + 0.012 * curlAmt), 0.920, 0.036], r: 0.0062, bA: bH, ao: 235 },
      { p: [sx + palmDir * (0.020 + 0.022 * curlAmt), 0.896, 0.032 - 0.012 * curlAmt], r: 0.0052, bA: bH, ao: 232 },
      { p: [sx + palmDir * (0.016 + 0.018 * curlAmt), 0.880, 0.018 - 0.014 * curlAmt], r: 0.0042, bA: bH, ao: 222 },
    ], 4, UV_BONE, true, true);
  }

  // =========================================================================
  // 5. LEGS: FEMUR + PATELLA, TWIN TIBIA+FIBULA, AND 5-TOED SKELETAL FEET
  // =========================================================================
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? 1 : -1;
    const bTh = side === 'l' ? BI.lTh : BI.rTh;
    const bSh = side === 'l' ? BI.lSh : BI.rSh;
    const lx = s * 0.10;
    // Femoral head inside acetabular socket [lx, 0.91, 0] + angled femoral neck out to greater trochanter
    S.addEllipsoid(lx - s * 0.006, 0.912, 0, 0.025, 0.025, 0.025, 8, 6, UV_BONE, 225, bTh);
    S.addTube([
      { p: [lx - s * 0.004, 0.910, 0], r: 0.016, bA: bTh, ao: 220 },
      { p: [lx + s * 0.028, 0.892, 0], r: 0.023, bA: bTh, ao: 238 },
      { p: [lx + s * 0.020, 0.840, 0.004], r: 0.021, bA: bTh, ao: 238 },
      { p: [lx + s * 0.008, 0.680, 0.008], r: 0.0195, bA: bTh, ao: 240 },
      { p: [lx, 0.520, 0.002], r: 0.023, bA: bTh, ao: 236 },
      { p: [lx, 0.484, 0], r: 0.028, bA: bTh, ao: 225 },
    ], 8, UV_BONE, true, true);
    // Double femoral knee condyles + distinct rounded Patella (kneecap) in front!
    S.addEllipsoid(lx - s * 0.014, 0.485, -0.004, 0.017, 0.020, 0.022, 7, 5, UV_SHADE, 222, bTh);
    S.addEllipsoid(lx + s * 0.014, 0.485, -0.004, 0.017, 0.020, 0.022, 7, 5, UV_SHADE, 222, bTh);
    S.addEllipsoid(lx, 0.492, 0.032, 0.019, 0.021, 0.011, 8, 6, UV_BONE, 248, bTh);

    // Tibial plateau + TWIN SHIN BONES (sturdy medial Tibia + slender lateral Fibula with real gap!)
    S.addEllipsoid(lx, 0.468, 0, 0.029, 0.016, 0.022, 8, 5, UV_SHADE, 218, bSh);
    // Tibia (main anterior shinbone)
    S.addLongBone([lx - s * 0.004, 0.466, 0.004], [lx - s * 0.004, 0.090, 0.002], 0.016, 0.024, 0.020, 8, UV_BONE, bSh, 236);
    // Fibula (slender lateral strut with visible daylight gap from tibia!)
    S.addLongBone([lx + s * 0.024, 0.456, -0.010], [lx + s * 0.020, 0.088, -0.008], 0.0075, 0.011, 0.011, 6, UV_BONE, bSh, 225);

    // SKELETAL FOOT (y < 0.085 automatically re-bound to lFoot/rFoot by mergeSkinnedParts!)
    // Talus ankle dome + Calcaneus heel bone resting cleanly on ground (y=0.005..0.055)
    S.addEllipsoid(lx, 0.072, 0.002, 0.024, 0.019, 0.025, 8, 6, UV_SHADE, 218, bSh);
    S.addTube([
      { p: [lx, 0.032, -0.048], rx: 0.020, ry: 0.022, bA: bSh, ao: 205 },
      { p: [lx, 0.038, -0.012], rx: 0.022, ry: 0.024, bA: bSh, ao: 215 },
      { p: [lx, 0.044, 0.026], rx: 0.026, ry: 0.020, bA: bSh, ao: 225 },
    ], 7, UV_BONE, true, true);
    // 5 distinct metatarsal + toe phalanx rays fanning forward flat on ground!
    for (let ti = 0; ti < 5; ti++) {
      // ti=0 is big toe (medial: -s*0.022), ti=4 is pinky toe (lateral: +s*0.028)
      const ox = s * (-0.022 + ti * 0.0125);
      const len = ti === 0 ? 0.132 : ti === 1 ? 0.136 : ti === 2 ? 0.128 : ti === 3 ? 0.116 : 0.100;
      const r0 = ti === 0 ? 0.0078 : 0.0056;
      S.addTube([
        { p: [lx + ox * 0.72, 0.038, 0.022], r: r0 * 1.15, bA: bSh, ao: 218 },
        { p: [lx + ox * 0.95, 0.020, 0.022 + len * 0.56], r: r0, bA: bSh, ao: 232 },
        { p: [lx + ox * 1.04, 0.011, 0.022 + len * 0.85], r: r0 * 0.90, bA: bSh, ao: 235 },
        { p: [lx + ox * 1.08, 0.009, 0.022 + len], r: r0 * 0.72, bA: bSh, ao: 225 },
      ], 5, UV_BONE, true, true);
    }
  }

  const count = S.pos.length / 3;
  const nrm = S.computeNormals();
  // Verify hand vertex counts (< 160 so buildFistMorph uses centroid grip & skips flesh-hand morph!)
  let cntL = 0, cntR = 0, sumRX = 0, sumRY = 0, sumRZ = 0;
  for (let i = 0; i < count; i++) {
    const b = S.si[i * 4];
    if (b === BI.lHand) cntL++;
    else if (b === BI.rHand) { cntR++; sumRX += S.pos[i * 3]; sumRY += S.pos[i * 3 + 1]; sumRZ += S.pos[i * 3 + 2]; }
  }
  console.log(`Built anatomical skeleton: verts=${count}, tris=${S.idx.length / 3}, lHandVerts=${cntL}, rHandVerts=${cntR}, rGripLocal=(${(sumRX / cntR + 0.20).toFixed(3)}, ${(sumRY / cntR - 0.97).toFixed(3)}, ${(sumRZ / cntR).toFixed(3)})`);
  if (cntL >= 160 || cntR >= 160) throw new Error(`Hand vertex count must stay < 160 (got L=${cntL}, R=${cntR})`);
  if (count >= 65535) throw new Error(`Skeleton exceeds uint16 vertex limit (${count})`);

  return {
    count,
    pos: new Float32Array(S.pos),
    uv: new Float32Array(S.uv),
    ao: new Uint8Array(S.ao),
    index: new Uint16Array(S.idx),
    src: new Uint16Array(S.src),
    si: new Uint8Array(S.si),
    sw: new Uint8Array(S.sw),
    nrm,
  };
}

function packIntoFoes(skel) {
  const foesJson = JSON.parse(fs.readFileSync(FOES_JSON, 'utf8'));
  const oldBin = fs.readFileSync(FOES_BIN);
  const BYTES = { float32: 4, uint8: 1, uint16: 2, uint32: 4, int8: 1, int16: 2 };
  // Compute exact byte end of all non-skeleton meshes so script is 100% idempotent
  let prefixEnd = 0;
  for (const [name, entry] of Object.entries(foesJson.meshes)) {
    if (name === 'skeleton') continue;
    for (const [k, val] of Object.entries(entry)) {
      if (k === 'count') continue;
      const [off, len, kind] = val;
      const end = off + len * BYTES[kind];
      if (end > prefixEnd) prefixEnd = end;
    }
  }
  // 4-byte align
  prefixEnd = (prefixEnd + 3) & ~3;
  const chunks = [oldBin.subarray(0, prefixEnd)];
  let cursor = prefixEnd;
  const entry = { count: skel.count };
  const append = (key, typedArr, kind) => {
    const pad = (4 - (cursor & 3)) & 3;
    if (pad > 0) { chunks.push(Buffer.alloc(pad)); cursor += pad; }
    const buf = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
    entry[key] = [cursor, typedArr.length, kind];
    chunks.push(buf);
    cursor += buf.byteLength;
  };
  append('pos', skel.pos, 'float32');
  append('uv', skel.uv, 'float32');
  append('ao', skel.ao, 'uint8');
  append('index', skel.index, 'uint16');
  append('src', skel.src, 'uint16');
  append('si', skel.si, 'uint8');
  append('sw', skel.sw, 'uint8');
  append('nrm', skel.nrm, 'float32');

  foesJson.meshes.skeleton = entry;
  const newBin = Buffer.concat(chunks);
  fs.writeFileSync(FOES_BIN, newBin);
  fs.writeFileSync(FOES_JSON, JSON.stringify(foesJson));
  console.log(`Packed skeleton into chars/foes.bin (${oldBin.byteLength} -> ${newBin.byteLength} bytes, prefixEnd=${prefixEnd})`);
}

packIntoFoes(buildSkeleton());
