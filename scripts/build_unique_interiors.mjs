/**
 * Montaillou — Unique Purpose-Built Interior GLB Builder & 47-Room Geometry Auditor
 * ----------------------------------------------------------------------------------
 * Generates 31 purpose-built, architecturally distinct `models/int_*.glb` rooms
 * (paired with the 16 existing unique `int_*.glb` models => 47 unique 1-of-1 interiors)
 * with explicit wall-flush alcoves for every interactive fixture, non-coplanar geometry
 * (>= 12mm separation => 0% Z-fighting), and south doorway anchored at localZ = +4.0
 * (world x = 7, z = 11.0).
 *
 * Also decodes ALL 47 `models/int_*.glb` files (existing Draco + newly built), audits
 * wall-flush fixture clearance against real 3D triangles, and emits exact walkable row
 * bitmasks + verified slot coordinates into a ready-to-verify report.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import * as THREE from 'three';

const require = createRequire(import.meta.url);
const ROOT = path.resolve('D:/Montaillou');
const MODELS_DIR = path.join(ROOT, 'models');
const DRACO_JS = path.join(ROOT, 'node_modules/three/examples/jsm/libs/draco/draco_decoder.js');

const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function hexToLinRgb(hex, mul = 1) {
  const r = Math.min(1, srgbLin(((hex >> 16) & 255) / 255) * mul);
  const g = Math.min(1, srgbLin(((hex >> 8) & 255) / 255) * mul);
  const b = Math.min(1, srgbLin((hex & 255) / 255) * mul);
  return [r, g, b];
}

// ---------------------------------------------------------------------------
// 3D Geometry Builder (4 batched material buckets: matte, metal, emissive, water)
// ---------------------------------------------------------------------------
class RoomBuilder {
  constructor() {
    this.buckets = { matte: [], metal: [], emissive: [], water: [] };
  }
  addGeo(geo, hex, bucket = 'matte', x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shade = 1) {
    const g = geo.index ? geo.clone() : geo.clone();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    if (x || y || z) g.translate(x, y, z);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
  box(w, h, d, hex, x, y, z, ry = 0, bucket = 'matte', rx = 0, rz = 0) {
    this.addGeo(new THREE.BoxGeometry(w, h, d), hex, bucket, x, y, z, rx, ry, rz);
  }
  cyl(rt, rb, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte') {
    this.addGeo(new THREE.CylinderGeometry(rt, rb, h, segs), hex, bucket, x, y, z, rx, ry, rz);
  }
  cone(r, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte') {
    this.addGeo(new THREE.ConeGeometry(r, h, segs), hex, bucket, x, y, z, rx, ry, rz);
  }
  sphere(r, hex, x, y, z, sx = 1, sy = 1, sz = 1, bucket = 'matte', det = 1) {
    this.addGeo(new THREE.IcosahedronGeometry(r, det), hex, bucket, x, y, z, 0, 0, 0, sx, sy, sz);
  }
  torus(r, tube, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte') {
    this.addGeo(new THREE.TorusGeometry(r, tube, 7, 16), hex, bucket, x, y, z, rx, ry, rz);
  }
  prismX(w, x, yzPts, hex, bucket = 'matte') {
    const shape = new THREE.Shape();
    yzPts.forEach(([py, pz], idx) => (idx === 0 ? shape.moveTo(pz, py) : shape.lineTo(pz, py)));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
    g.translate(0, 0, -w / 2);
    g.rotateY(-Math.PI / 2);
    g.translate(x, 0, 0);
    g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, 1) });
  }
  // Base cutaway architectural shell anchored at south inner wall = localZ +4.0 (world z = 11.0)
  buildShell(opts) {
    const {
      W, D, H = 3.55,
      wallCol = 0xd9cbb4, dadoCol = 0x8f7a62, trimCol = 0x5c3c22,
      floorStyle = 'planks', floorColA = 0x8b623c, floorColB = 0x775130,
      stoneWall = false, logWall = false, ruined = false, chamfer = 0,
      hasDoor = true, doorGlow = false,
      windows = [], // Array of { wall: 'N'|'W'|'E', pos, y, w, h, lit, lancet }
    } = opts;
    const hw = W / 2, zS = 4.0, zN = zS - D, wt = 0.28;
    // Outer stone foundation plinth (top at y = -0.026 -> 26mm below floor top y = 0.000, 4mm below floor bottom)
    this.box(W + wt * 2 + 0.08, 0.24, D + wt * 2 + 0.08, 0x3b3530, 0, -0.146, (zN + zS) / 2);
    // Floor tiles / planks / flagstones (top surface strictly at y = 0.000, bottom at y = -0.022)
    if (floorStyle === 'planks') {
      const nPlanks = Math.max(8, Math.round(D / 0.44)), pD = D / nPlanks;
      for (let i = 0; i < nPlanks; i++) {
        const pz = zN + (i + 0.5) * pD;
        const c = i % 2 === 0 ? floorColA : floorColB;
        this.box(W - 0.02, 0.022, pD - 0.018, c, 0, -0.011, pz);
      }
    } else if (floorStyle === 'herringbone') {
      const nx = Math.max(6, Math.round(W / 0.85)), nz = Math.max(6, Math.round(D / 0.85));
      const tw = W / nx, td = D / nz;
      for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
        const c = (ix + iz) % 2 === 0 ? floorColA : floorColB;
        this.box(tw - 0.02, 0.022, td - 0.02, c, -hw + (ix + 0.5) * tw, -0.011, zN + (iz + 0.5) * td);
      }
    } else if (floorStyle === 'checker' || floorStyle === 'flagstone' || floorStyle === 'terracotta') {
      const step = floorStyle === 'terracotta' ? 0.65 : 0.82;
      const nx = Math.max(6, Math.round(W / step)), nz = Math.max(6, Math.round(D / step));
      const tw = W / nx, td = D / nz;
      for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
        const h = ((ix * 7 + iz * 13) % 3);
        const c = floorStyle === 'checker' ? ((ix + iz) % 2 === 0 ? floorColA : floorColB) : (h === 0 ? floorColA : h === 1 ? floorColB : 0x6f6860);
        this.box(tw - 0.028, 0.022, td - 0.028, c, -hw + (ix + 0.5) * tw, -0.011, zN + (iz + 0.5) * td);
      }
    } else { // beaten earth + scattered flagstones
      this.box(W - 0.02, 0.022, D - 0.02, floorColA, 0, -0.011, (zN + zS) / 2);
      for (let k = 0; k < 14; k++) {
        const fx = -hw + 0.8 + ((k * 1.93) % (W - 1.6));
        const fz = zN + 0.8 + ((k * 2.37) % (D - 1.6));
        this.box(0.55 + (k % 3) * 0.18, 0.016, 0.48 + ((k + 1) % 3) * 0.14, floorColB, fx, 0.011, fz, (k % 5) * 0.15);
      }
    }
    // Entry stone threshold mat at (0, zS - 0.36), y in [0.002, 0.016]
    this.box(1.75, 0.014, 0.82, 0x8e8679, 0, 0.009, zS - 0.36);

    const winClear = (wall, pos, halfSpan) => windows.every((w) => w.wall !== wall || Math.abs(w.pos - pos) >= (w.w ?? 1.05) / 2 + halfSpan + 0.18);
    const buildSideWall = (side) => { // side = -1 (West) or +1 (East)
      const wx = side * (hw + wt / 2), wTag = side < 0 ? 'W' : 'E';
      const lowH = ruined ? 0.52 : 0.68;
      if (ruined) {
        // Jagged collapsed dry-stone wall descending toward front & collapsed NE corner
        const segs = 6, segD = D / segs;
        for (let i = 0; i < segs; i++) {
          const sz = zN + (i + 0.5) * segD;
          const frac = i / (segs - 1);
          let sh = side === 1 && i <= 1 ? 0.85 + i * 0.35 : (H - 0.45) * (1 - frac * 0.72) + ((i % 2) * 0.22);
          sh = Math.max(0.55, sh);
          this.box(wt, sh, segD - 0.02, i % 2 === 0 ? wallCol : dadoCol, wx, sh / 2, sz);
        }
        return;
      }
      const rearD = D * 0.62, frontD = D - rearD;
      if (logWall) {
        const nLogs = Math.round(H / 0.28);
        for (let l = 0; l < nLogs; l++) {
          const ly = 0.14 + l * 0.28;
          const t = Math.max(0, Math.min(1, (ly - lowH) / Math.max(0.2, H - lowH)));
          const maxZ = ly <= lowH ? zS + wt : zS - t * frontD;
          const len = Math.max(1.2, maxZ - zN);
          this.cyl(0.142, 0.142, len, 8, l % 2 === 0 ? wallCol : dadoCol, wx, ly, zN + len / 2, Math.PI / 2);
        }
        return;
      }
      // Solid continuous cutaway wall profile (no floating triangular air hole under the sloped coping cap!)
      const topH = H - 0.02;
      this.prismX(wt, wx, [[0, zN], [0, zS + wt], [lowH, zS + wt], [lowH, zS], [topH, zN + rearD], [topH, zN]], wallCol);
      // Rear horizontal wall-plate cap (y in [H - 0.018, H + 0.062], strictly clear of North cap at zN + 0.036)
      const capZ0 = zN + 0.036, capLen = Math.max(0.4, rearD - 0.036);
      this.box(wt + 0.05, 0.08, capLen, trimCol, wx, H + 0.022, capZ0 + capLen / 2);
      // Sloped timber coping cap seated directly on top of the solid sloped cutaway edge
      const dZ = frontD, dY = topH - lowH, slopeLen = Math.hypot(dZ, dY), slopeAng = Math.atan2(dY, dZ);
      const ny = dZ / slopeLen, nz = dY / slopeLen, capT = 0.085;
      this.box(wt + 0.05, capT, slopeLen - 0.02, trimCol, wx, (topH + lowH) / 2 + ny * (capT / 2 + 0.004), zN + rearD + dZ / 2 + nz * (capT / 2 + 0.004), 0, 'matte', slopeAng);
      // Short horizontal cap over the corner stub z in [zS + 0.01, zS + wt + 0.02]
      this.box(wt + 0.05, 0.07, wt + 0.01, trimCol, wx, lowH + 0.039, zS + wt / 2 + 0.015);
      // Layered interior trim: dado [0.003..0.027], rail [0.003..0.045], vertical posts [0.048..0.105] -> 0 coplanar overlaps
      const dadoD = rearD - 0.24;
      this.box(0.024, 0.87, dadoD, dadoCol, side * (hw - 0.015), 0.455, zN + rearD / 2);
      this.box(0.042, 0.074, dadoD, trimCol, side * (hw - 0.024), 0.931, zN + rearD / 2);
      for (const pz of [zN + 0.16, zN + rearD * 0.5, zN + rearD - 0.12]) {
        if (winClear(wTag, pz, 0.08)) this.box(0.057, H - 0.044, 0.11, trimCol, side * (hw - 0.0765), (H - 0.004) / 2, pz);
      }
      if (stoneWall) {
        for (let r = 0; r < 5; r++) {
          const by = 1.18 + r * 0.42;
          if (by > H - 0.28) continue;
          for (let c = 0; c < 4; c++) {
            const bz = zN + 0.45 + c * (rearD - 0.9) / 3.5 + (r % 2) * 0.25;
            if (bz < zN + rearD - 0.28 && winClear(wTag, bz, 0.30)) {
              this.box(0.022, 0.24, 0.54, r % 2 === 0 ? dadoCol : 0x767067, side * (hw - 0.014), by, bz);
            }
          }
        }
      }
    };
    buildSideWall(-1);
    buildSideWall(1);

    // North back wall (z in [zN - wt, zN], cleanly separate from side walls at z >= zN)
    const nz = zN - wt / 2;
    if (ruined) {
      const segs = 6, segW = W / segs;
      for (let i = 0; i < segs; i++) {
        const sx = -hw + (i + 0.5) * segW;
        const sh = i >= 4 ? 0.95 + (5 - i) * 0.35 : H - 0.25 - (i % 2) * 0.32;
        this.box(segW - 0.02, sh, wt, i % 2 === 0 ? wallCol : dadoCol, sx, sh / 2, nz);
      }
    } else if (logWall) {
      const nLogs = Math.round(H / 0.28);
      for (let l = 0; l < nLogs; l++) {
        this.cyl(0.142, 0.142, W + wt * 2, 8, l % 2 === 0 ? wallCol : dadoCol, 0, 0.14 + l * 0.28, nz, 0, 0, Math.PI / 2);
      }
    } else {
      const topH = H - 0.02;
      this.box(W + wt * 2, topH, wt, wallCol, 0, topH / 2, nz);
      this.box(W - 0.24, 0.87, 0.024, dadoCol, 0, 0.455, zN + 0.015);
      this.box(W - 0.24, 0.074, 0.042, trimCol, 0, 0.931, zN + 0.024);
      this.box(W + wt * 2 + 0.05, 0.09, wt + 0.06, trimCol, 0, H + 0.027, nz);
      for (const px of [-hw + 0.16, -hw * 0.38, hw * 0.38, hw - 0.16]) {
        if (winClear('N', px, 0.08)) this.box(0.11, H - 0.044, 0.057, trimCol, px, (H - 0.004) / 2, zN + 0.0765);
      }
      if (stoneWall) {
        for (let r = 0; r < 5; r++) {
          const by = 1.18 + r * 0.42;
          if (by > H - 0.28) continue;
          for (let c = 0; c < 6; c++) {
            const bx = -hw + 0.65 + c * (W - 1.3) / 5 + (r % 2) * 0.22;
            if (Math.abs(bx) < hw - 0.40 && winClear('N', bx, 0.34)) {
              this.box(0.60, 0.24, 0.022, r % 2 === 0 ? dadoCol : 0x767067, bx, by, zN + 0.014);
            }
          }
        }
      }
    }

    // Optional chamfered octagonal corners (for Signal Watchtower, stopping cleanly below H - 0.024)
    if (chamfer > 0) {
      const cLen = chamfer * Math.SQRT2;
      for (const [cx, cz, ry] of [[-hw + chamfer / 2, zN + chamfer / 2, Math.PI / 4], [hw - chamfer / 2, zN + chamfer / 2, -Math.PI / 4]]) {
        this.box(cLen, H - 0.044, 0.30, dadoCol, cx, (H - 0.004) / 2, cz, ry);
      }
    }

    // South low cutaway parapet wall stopping at inner face of side walls (±hw) with 1.8m centered entrance gap
    const sz = zS + wt / 2, sH = ruined ? 0.48 : 0.64, wingW = Math.max(0.5, (W - 1.8) / 2);
    for (const side of [-1, 1]) {
      const wx = side * (0.9 + wingW / 2);
      this.box(wingW - 0.006, sH, wt, wallCol, wx, sH / 2, sz);
      this.box(wingW - 0.02, 0.068, wt + 0.05, trimCol, wx, sH + 0.038, sz);
      this.box(0.13, sH + 0.14, wt + 0.08, trimCol, side * 0.83, (sH + 0.14) / 2, sz);
    }

    // Exposed overhead roof beams (rear 58% so camera view stays clear; inset 12mm from ±hw walls)
    if (ruined) {
      this.box(W * 0.56, 0.13, 0.13, 0x4a3524, -hw * 0.35, H - 0.38, zN + 0.9, 0.08, 'matte', 0, -0.14);
      this.box(W * 0.42, 0.12, 0.12, 0x3f2d1e, -hw * 0.42, H - 0.55, zN + 2.0, -0.05, 'matte', 0, -0.22);
      // Fallen broken rafter resting diagonally on floor in NE corner
      this.box(2.1, 0.12, 0.12, 0x4a3524, hw - 1.25, 0.36, zN + 1.05, 0.42, 'matte', 0, -0.28);
    } else {
      for (const bz of [zN + 0.85, zN + D * 0.34, zN + D * 0.56]) {
        this.box(W - 0.024, 0.14, 0.14, trimCol, 0, H - 0.14, bz);
      }
    }

    // Recessed casement windows (4 distinct outer frame bars + recessed glass + non-coplanar muntins -> 0 overlaps)
    for (const win of windows) {
      const wy = win.y ?? 1.95, ww = win.w ?? 1.05, wh = win.h ?? 1.05, fT = 0.08;
      const glassCol = win.lit === false ? 0x263242 : 0xffe4a8, glassBkt = win.lit === false ? 'matte' : 'emissive';
      if (win.wall === 'N') {
        // 4 outer frame members at z in [zN+0.048, zN+0.102]
        this.box(ww + fT * 2, fT, 0.054, trimCol, win.pos, wy + wh / 2 + fT / 2, zN + 0.075);
        this.box(ww + fT * 2, fT, 0.054, trimCol, win.pos, wy - wh / 2 - fT / 2, zN + 0.075);
        this.box(fT, wh - 0.004, 0.054, trimCol, win.pos - ww / 2 - fT / 2, wy, zN + 0.075);
        this.box(fT, wh - 0.004, 0.054, trimCol, win.pos + ww / 2 + fT / 2, wy, zN + 0.075);
        this.box(ww - 0.006, wh - 0.006, 0.020, glassCol, win.pos, wy, zN + 0.062, 0, glassBkt);
        this.box(ww - 0.008, 0.046, 0.017, trimCol, win.pos, wy, zN + 0.0835);
        this.box(0.046, wh - 0.008, 0.017, trimCol, win.pos, wy, zN + 0.1035);
        this.box(ww + 0.24, 0.07, 0.16, dadoCol, win.pos, wy - wh / 2 - fT - 0.038, zN + 0.10);
      } else {
        const s = win.wall === 'W' ? -1 : 1;
        this.box(0.054, fT, ww + fT * 2, trimCol, s * (hw - 0.075), wy + wh / 2 + fT / 2, win.pos);
        this.box(0.054, fT, ww + fT * 2, trimCol, s * (hw - 0.075), wy - wh / 2 - fT / 2, win.pos);
        this.box(0.054, wh - 0.004, fT, trimCol, s * (hw - 0.075), wy, win.pos - ww / 2 - fT / 2);
        this.box(0.054, wh - 0.004, fT, trimCol, s * (hw - 0.075), wy, win.pos + ww / 2 + fT / 2);
        this.box(0.020, wh - 0.006, ww - 0.006, glassCol, s * (hw - 0.062), wy, win.pos, 0, glassBkt);
        this.box(0.017, 0.046, ww - 0.008, trimCol, s * (hw - 0.0835), wy, win.pos);
        this.box(0.017, wh - 0.008, 0.046, trimCol, s * (hw - 0.1035), wy, win.pos);
      }
    }
    if (hasDoor && doorGlow) this.box(1.5, 0.016, 0.12, 0xffd28a, 0, 0.026, zS - 0.02, 0, 'emissive');
    return { hw, zN, zS, H };
  }

  // Reusable rich medieval interior architectural/craft props (zero coplanar overlaps)
  addHearth(x, z, ry = 0, { lit = true, wide = 1.65, stoneCol = 0x7b756b, hoodH = 2.9, cauldron = true, violet = false } = {}) {
    const g = (fn) => {
      const c = Math.cos(ry), s = Math.sin(ry);
      return (lx, ly, lz, w, h, d, hex, bkt = 'matte', lry = 0) =>
        this.box(w, h, d, hex, x + lx * c + lz * s, ly, z - lx * s + lz * c, ry + lry, bkt);
    };
    const put = g();
    put(0, 0.052, 0.28, wide + 0.34, 0.096, 0.88, 0x625d55); // stone hearth slab y in [0.004, 0.10]
    put(-wide * 0.42, 0.6415, 0.14, 0.28, 1.077, 0.56, stoneCol); // left jamb y in [0.103, 1.18]
    put(wide * 0.42, 0.6415, 0.14, 0.28, 1.077, 0.56, stoneCol); // right jamb y in [0.103, 1.18]
    put(0, 0.6365, -0.06, Math.max(0.24, wide * 0.84 - 0.29), 1.067, 0.14, 0x2b2623); // soot fireback strictly between jambs
    put(0, 1.2615, 0.22, wide + 0.22, 0.157, 0.68, 0x5c3c22); // oak mantel beam y in [1.183, 1.34]
    const hoodSpan = Math.max(0.4, hoodH - 1.373);
    put(0, 1.343 + hoodSpan / 2, 0.06, wide * 0.86, hoodSpan, 0.44, stoneCol); // chimney breast y in [1.343, hoodH - 0.03]
    if (lit) {
      put(0, 0.165, 0.14, wide * 0.50, 0.11, 0.32, violet ? 0x9b4dff : 0xff6b24, 'emissive');
      put(-0.18, 0.275, 0.16, 0.46, 0.09, 0.11, 0x3b2617, 'matte', 0.22);
      put(0.16, 0.295, 0.14, 0.44, 0.09, 0.11, 0x3b2617, 'matte', -0.26);
      put(0, 0.44, 0.14, 0.24, 0.24, 0.18, violet ? 0xc084fc : 0xffb838, 'emissive', 0.35);
    } else {
      // Cold dead ash mound & charred stick
      put(0, 0.135, 0.14, wide * 0.48, 0.064, 0.34, 0x5a5855);
      put(0.14, 0.205, 0.24, 0.44, 0.068, 0.08, 0x24201d, 'matte', 0.45);
    }
    if (cauldron) {
      const c = Math.cos(ry), s = Math.sin(ry);
      const cx = x + (lit ? 0 : 0.22) * c + (lit ? 0.16 : 0.42) * s;
      const cz = z - (lit ? 0 : 0.22) * s + (lit ? 0.16 : 0.42) * c;
      if (lit) {
        this.sphere(0.24, 0x282a2e, cx, 0.56, cz, 1, 0.85, 1, 'metal', 1);
        this.cyl(0.018, 0.018, 0.62, 6, 0x282a2e, cx, 0.90, cz, 0, 0, 0, 'metal');
      } else {
        // Tipped-over rusted kettle on hearth edge
        this.sphere(0.22, 0x5c3828, cx, 0.22, cz, 0.9, 1.0, 0.85, 'metal', 1);
      }
    }
  }
  addRug(x, z, w, d, colA, colB, ry = 0) {
    this.box(w, 0.012, d, colA, x, 0.012, z, ry);
    this.box(w - 0.32, 0.014, d - 0.32, colB, x, 0.028, z, ry);
  }
  addBed(x, z, ry = 0, { wood = 0x5c3a20, blanket = 0x7d3228, canopy = false, broken = false } = {}) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (lx, ly, lz, w, h, d, hex, lrz = 0) => this.box(w, h, d, hex, x + lx * c + lz * s, ly, z - lx * s + lz * c, ry, 'matte', 0, lrz);
    P(0, 0.27, 0, 1.18, 0.14, 1.88, wood, broken ? 0.08 : 0);
    P(0, 0.422, 0.04, 1.06, 0.156, 1.72, broken ? 0x8f826a : 0xdccbb0, broken ? 0.08 : 0);
    P(0, 0.542, 0.26, 1.10, 0.076, 1.16, blanket, broken ? 0.08 : 0);
    P(0, 0.568, -0.60, 0.76, 0.124, 0.34, broken ? 0xb5a68e : 0xf0e6d2, broken ? -0.14 : 0);
    P(0, 0.49, -0.99, 1.22, 0.94, 0.09, wood);
    P(0, 0.30, 0.99, 1.22, 0.56, 0.09, wood);
    if (canopy) {
      for (const [px, pz] of [[-0.56, -0.99], [0.56, -0.99], [-0.56, 0.99], [0.56, 0.99]]) P(px, 1.16, pz, 0.09, 2.24, 0.09, wood);
      P(0, 2.34, 0, 1.24, 0.11, 2.08, blanket);
      P(-0.56, 1.65, -0.5, 0.06, 1.15, 0.42, blanket); P(0.56, 1.65, -0.5, 0.06, 1.15, 0.42, blanket);
    }
  }
  addTable(x, z, w, d, ry = 0, wood = 0x6b4528, propsFn) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (lx, ly, lz, bw, bh, bd, hex, bkt = 'matte') => this.box(bw, bh, bd, hex, x + lx * c + lz * s, ly, z - lx * s + lz * c, ry, bkt);
    P(0, 0.76, 0, w, 0.08, d, wood);
    for (const [lx, lz] of [[-w / 2 + 0.12, -d / 2 + 0.12], [w / 2 - 0.12, -d / 2 + 0.12], [-w / 2 + 0.12, d / 2 - 0.12], [w / 2 - 0.12, d / 2 - 0.12]]) {
      P(lx, 0.37, lz, 0.09, 0.74, 0.09, 0x4b2f1a);
    }
    if (propsFn) propsFn((lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c]);
  }
  addBarrel(x, z, r = 0.28, h = 0.72, wood = 0x6f4726) {
    this.cyl(r * 0.92, r * 0.92, h, 10, wood, x, h / 2, z);
    this.cyl(r, r, 0.05, 10, 0x353942, x, h * 0.24, z, 0, 0, 0, 'metal');
    this.cyl(r, r, 0.05, 10, 0x353942, x, h * 0.76, z, 0, 0, 0, 'metal');
  }
  addCrate(x, z, w = 0.64, h = 0.56, d = 0.56, ry = 0, wood = 0x7c5430) {
    this.box(w, h, d, wood, x, h / 2, z, ry);
    this.box(w + 0.03, 0.07, d + 0.03, 0x52341b, x, h - 0.05, z, ry);
    this.box(w + 0.03, 0.07, d + 0.03, 0x52341b, x, 0.06, z, ry);
  }
  addBanner(x, y, z, ry, colA, colB, w = 0.78, h = 1.65) {
    const c = Math.cos(ry), s = Math.sin(ry);
    this.box(w + 0.18, 0.06, 0.06, 0xc99c3c, x, y + h / 2 + 0.04, z, ry, 'metal');
    this.box(w, h, 0.036, colA, x, y, z, ry);
    this.box(w * 0.34, h - 0.14, 0.024, colB, x + 0.032 * s, y, z + 0.032 * c, ry);
  }
  addSconce(x, y, z, col = 0xffc668) {
    this.box(0.08, 0.22, 0.08, 0x30343c, x, y, z, 0, 'metal');
    this.sphere(0.065, col, x, y + 0.16, z, 1, 1.35, 1, 'emissive', 0);
  }
  addSack(x, z, col = 0xb89c6e, sc = 1) {
    this.sphere(0.28 * sc, col, x, 0.28 * sc, z, 1.0, 1.15, 0.92, 'matte', 1);
    this.cyl(0.09 * sc, 0.14 * sc, 0.16 * sc, 7, col, x, 0.56 * sc, z);
  }
  addWallRack(x, z, ry, w, h, shelves = 3, wood = 0x5c3c22, itemFn) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const P = (lx, ly, lz, bw, bh, bd, hex, bkt = 'matte') => this.box(bw, bh, bd, hex, x + lx * c + lz * s, ly, z - lx * s + lz * c, ry, bkt);
    P(-w / 2 + 0.04, h / 2, 0, 0.08, h, 0.42, wood);
    P(w / 2 - 0.04, h / 2, 0, 0.08, h, 0.42, wood);
    for (let k = 0; k < shelves; k++) {
      const sy = 0.36 + k * ((h - 0.48) / Math.max(1, shelves - 1));
      P(0, sy, 0, w - 0.08, 0.045, 0.38, 0x734b2a);
      if (itemFn) itemFn(k, sy + 0.025, (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c]);
    }
  }
  addWeaponStand(x, z, ry) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const toW = (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
    this.box(1.25, 0.10, 0.42, 0x4b2f1a, x, 0.05, z, ry);
    this.box(1.18, 0.08, 0.12, 0x4b2f1a, ...toW(0, 1.18, -0.10), ry);
    for (const sx of [-0.56, 0.56]) this.box(0.08, 1.38, 0.12, 0x4b2f1a, ...toW(sx, 0.69, -0.10), ry);
    for (const wx of [-0.36, 0, 0.36]) {
      this.cyl(0.025, 0.025, 1.85, 6, 0x624024, ...toW(wx, 0.98, 0));
      this.cone(0.075, 0.32, 4, 0xa8b2be, ...toW(wx, 2.02, 0), 0, ry, 0, 'metal');
    }
  }
  addArmorMannequin(x, z, ry, surcoatCol = 0x8c2424) {
    this.box(0.46, 0.076, 0.46, 0x4b2f1a, x, 0.042, z, ry);
    this.cyl(0.045, 0.055, 1.32, 8, 0x5c3c22, x, 0.74, z);
    this.box(0.56, 0.08, 0.10, 0x5c3c22, x, 1.38, z, ry);
    this.box(0.44, 0.56, 0.25, 0x9aa4b0, x, 1.18, z, ry, 'metal');
    this.box(0.32, 0.42, 0.304, surcoatCol, x, 1.12, z, ry);
    this.sphere(0.16, 0xaab4c0, x, 1.62, z, 0.95, 1.08, 1.0, 'metal', 1);
  }
  addStool(x, z, tipped = false) {
    if (tipped) {
      this.cyl(0.20, 0.20, 0.05, 8, 0x6e4728, x, 0.20, z, Math.PI / 2, 0.4, 0);
      this.cyl(0.028, 0.028, 0.36, 6, 0x52341b, x + 0.18, 0.14, z + 0.08, 0, 0, 1.25);
    } else {
      this.cyl(0.20, 0.20, 0.05, 8, 0x6e4728, x, 0.44, z);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        this.cyl(0.026, 0.024, 0.44, 6, 0x52341b, x + Math.cos(a) * 0.13, 0.22, z + Math.sin(a) * 0.13);
      }
    }
  }

  writeGlb(outPath) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.90 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.78, roughnessFactor: 0.34 }],
      ['emissive', 'VCol_emissive', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.40 }],
      ['water', 'VCol_water', { baseColorFactor: [1, 1, 1, 0.86], metallicFactor: 0.05, roughnessFactor: 0.18 }],
    ];
    const chunks = [], bufferViews = [], accessors = [], meshes = [], nodes = [], materials = [];
    let byteOffset = 0, totalTris = 0;
    const pushBuf = (typed, target) => {
      const pad = (4 - (byteOffset % 4)) % 4;
      if (pad) { chunks.push(Buffer.alloc(pad)); byteOffset += pad; }
      const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
      const bv = bufferViews.length;
      bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.byteLength, target });
      chunks.push(raw); byteOffset += raw.byteLength;
      return bv;
    };
    for (const [bKey, matName, pbr] of matOrder) {
      const parts = this.buckets[bKey];
      if (!parts.length) continue;
      let nv = 0, ni = 0;
      for (const p of parts) { nv += p.geo.getAttribute('position').count; ni += p.geo.getIndex() ? p.geo.getIndex().count : p.geo.getAttribute('position').count; }
      const posArr = new Float32Array(nv * 3), nrmArr = new Float32Array(nv * 3), colArr = new Uint8Array(nv * 4);
      const idxArr = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      let vo = 0, io = 0;
      for (const { geo, rgb } of parts) {
        const pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), ix = geo.getIndex();
        const r8 = Math.round(rgb[0] * 255), g8 = Math.round(rgb[1] * 255), b8 = Math.round(rgb[2] * 255);
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), o = (vo + i) * 3, c = (vo + i) * 4;
          posArr[o] = x; posArr[o + 1] = y; posArr[o + 2] = z;
          if (x < min[0]) min[0] = x; if (y < min[1]) min[1] = y; if (z < min[2]) min[2] = z;
          if (x > max[0]) max[0] = x; if (y > max[1]) max[1] = y; if (z > max[2]) max[2] = z;
          nrmArr[o] = na.getX(i); nrmArr[o + 1] = na.getY(i); nrmArr[o + 2] = na.getZ(i);
          colArr[c] = r8; colArr[c + 1] = g8; colArr[c + 2] = b8; colArr[c + 3] = 255;
        }
        if (ix) for (let i = 0; i < ix.count; i++) idxArr[io + i] = ix.getX(i) + vo;
        else for (let i = 0; i < pa.count; i++) idxArr[io + i] = i + vo;
        vo += pa.count; io += ix ? ix.count : pa.count;
        geo.dispose();
      }
      totalTris += ni / 3;
      const matIdx = materials.length;
      const matDef = { name: matName, pbrMetallicRoughness: pbr, doubleSided: bKey === 'water' };
      if (bKey === 'emissive') matDef.emissiveFactor = [0.95, 0.78, 0.52];
      if (bKey === 'water') matDef.alphaMode = 'BLEND';
      materials.push(matDef);
      const posBv = pushBuf(posArr, 34962), nrmBv = pushBuf(nrmArr, 34962), colBv = pushBuf(colArr, 34962), idxBv = pushBuf(idxArr, 34963);
      const posAcc = accessors.length; accessors.push({ bufferView: posBv, componentType: 5126, count: nv, type: 'VEC3', min, max });
      const nrmAcc = accessors.length; accessors.push({ bufferView: nrmBv, componentType: 5126, count: nv, type: 'VEC3' });
      const colAcc = accessors.length; accessors.push({ bufferView: colBv, componentType: 5121, normalized: true, count: nv, type: 'VEC4' });
      const idxAcc = accessors.length; accessors.push({ bufferView: idxBv, componentType: nv > 65535 ? 5125 : 5123, count: ni, type: 'SCALAR' });
      const mIdx = meshes.length;
      meshes.push({ name: `Merged_${bKey}`, primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc, COLOR_0: colAcc }, indices: idxAcc, material: matIdx }] });
      nodes.push({ name: `Merged_${bKey}`, mesh: mIdx });
    }
    const padEnd = (4 - (byteOffset % 4)) % 4;
    if (padEnd) { chunks.push(Buffer.alloc(padEnd)); byteOffset += padEnd; }
    const binBuf = Buffer.concat(chunks);
    const gltf = { asset: { version: '2.0', generator: 'montaillou-unique-interiors' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, materials, meshes, accessors, bufferViews, buffers: [{ byteLength: binBuf.byteLength }] };
    let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
    const jPad = (4 - (jsonBuf.byteLength % 4)) % 4;
    if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);
    const totalLen = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
    const hdr = Buffer.alloc(12); hdr.writeUInt32LE(0x46546c67, 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(totalLen, 8);
    const jHdr = Buffer.alloc(8); jHdr.writeUInt32LE(jsonBuf.byteLength, 0); jHdr.writeUInt32LE(0x4e4f534a, 4);
    const bHdr = Buffer.alloc(8); bHdr.writeUInt32LE(binBuf.byteLength, 0); bHdr.writeUInt32LE(0x004e4942, 4);
    fs.writeFileSync(outPath, Buffer.concat([hdr, jHdr, jsonBuf, bHdr, binBuf]));
    return Math.round(totalTris);
  }
}

// ---------------------------------------------------------------------------
// All 31 New Purpose-Built Unique Interior Specifications
// Note: local coords -> world = (lx + 7, ly, lz + 7). South wall inner face = localZ +4.0 (world z = 11.0).
// Wall-flush helper: returns [worldX, worldZ, yaw, style] anchored flush to North/West/East/South wall.
// ---------------------------------------------------------------------------
const DEPTH_HALF = { bookshelf: 0.24, larder: 0.25, shrine_cabinet: 0.26, alchemy_table: 0.37, study_table: 0.38, workbench: 0.37, chest_coffer: 0.32, lectern: 0.32 };
function wallSlot(W, D, wall, alongLocal, style) {
  const hw = W / 2, zN = 4.0 - D, zS = 4.0, off = (DEPTH_HALF[style] ?? 0.34) + 0.10;
  if (wall === 'N') return [+(7 + alongLocal).toFixed(2), +(7 + zN + off).toFixed(2), 0, style];
  if (wall === 'W') return [+(7 - hw + off).toFixed(2), +(7 + alongLocal).toFixed(2), 1.57, style];
  if (wall === 'E') return [+(7 + hw - off).toFixed(2), +(7 + alongLocal).toFixed(2), -1.57, style];
  return [+(7 + alongLocal).toFixed(2), +(7 + zS - off).toFixed(2), 3.14, style];
}

const NEW_INTERIORS = {
  // 1. Abandoned Shepherd Hut — ruined, cold, collapsed dry-stone mountain hut (ZERO fire, ZERO bookshelf!)
  int_abandoned_shepherd_hut: {
    W: 6.8, D: 6.0, H: 3.1, cam: 11.6,
    slots: [wallSlot(6.8, 6.0, 'W', 0.2, 'study_table'), wallSlot(6.8, 6.0, 'N', -1.8, 'workbench'), wallSlot(6.8, 6.0, 'S', 1.9, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 6.8, D: 6.0, H: 3.1, wallCol: 0x747068, dadoCol: 0x5c5850, trimCol: 0x453526, floorStyle: 'earth', floorColA: 0x5a5043, floorColB: 0x6f6a61, stoneWall: true, ruined: true });
      b.addHearth(0.2, zN + 0.26, 0, { lit: false, wide: 1.45, stoneCol: 0x68645c, hoodH: 2.35, cauldron: true });
      // Collapsed masonry rubble & fallen slate shingles in NE corner
      for (const [rx, rz, r, c] of [[2.2, zN + 0.7, 0.34, 0x6c6860], [2.6, zN + 1.15, 0.28, 0x57544d], [1.75, zN + 1.05, 0.22, 0x7a756c], [2.45, zN + 1.65, 0.24, 0x484d54], [2.0, zN + 0.45, 0.30, 0x615d56], [1.3, zN + 0.55, 0.18, 0x4d5259]]) {
        b.sphere(r, c, rx, r * 0.55, rz, 1.25, 0.65, 1.1, 'matte', 0);
      }
      // Broken sagging bunk against East wall
      b.addBed(hw - 0.68, zN + 3.05, 0, { wood: 0x4a3423, blanket: 0x686054, broken: true });
      b.addStool(-0.85, zN + 2.25, true);
      // Tattered dusty sheepskin & cracked wooden milk bucket
      b.addRug(0.0, zN + 2.55, 1.45, 1.05, 0x8d8272, 0x756b5d, 0.12);
      b.cyl(0.18, 0.15, 0.34, 8, 0x5d4531, -2.05, 0.16, 2.45, 0.9, 0.3, 0);
    },
  },

  // 2. Summer Cheese-Maker's Bothy — compact dark alpine slate buron with copper curd kettle & cheese press
  int_cheesemaker_bothy: {
    W: 7.4, D: 6.4, H: 3.15, cam: 11.8,
    slots: [wallSlot(7.4, 6.4, 'N', 1.85, 'study_table'), wallSlot(7.4, 6.4, 'E', -0.95, 'larder'), wallSlot(7.4, 6.4, 'S', -2.1, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 7.4, D: 6.4, H: 3.15, wallCol: 0x676b70, dadoCol: 0x52565b, trimCol: 0x47301c, floorStyle: 'flagstone', floorColA: 0x6a6760, floorColB: 0x5a5751, stoneWall: true, windows: [{ wall: 'N', pos: 1.85, y: 1.9, w: 0.88, h: 0.88, lit: true }] });
      b.addHearth(-0.35, zN + 0.28, 0, { lit: true, wide: 1.5, stoneCol: 0x5a5e63, hoodH: 2.65, cauldron: true });
      // Copper curd cauldron & oak screw cheese press on West wall
      b.addWallRack(-hw + 0.24, zN + 1.45, Math.PI / 2, 2.2, 1.75, 4, 0x5a3b20, (_k, sy, toW) => {
        for (const lx of [-0.72, -0.24, 0.24, 0.72]) b.cyl(0.18, 0.18, 0.12, 10, 0xd9b35a, ...toW(lx, sy + 0.06, 0));
      });
      b.addTable(-hw + 0.56, 1.35, 0.96, 1.55, 0, 0x6b4528, (toW) => {
        b.cyl(0.24, 0.24, 0.22, 10, 0xd9b35a, ...toW(0, 0.91, -0.2));
        b.box(0.54, 0.08, 0.54, 0x4c2f19, ...toW(0, 1.06, -0.2));
        b.cyl(0.05, 0.05, 0.45, 8, 0x4c2f19, ...toW(0, 1.28, -0.2));
        b.cyl(0.18, 0.15, 0.30, 10, 0xb86d3b, ...toW(0, 0.94, 0.42), 0, 0, 0, 'metal');
      });
      b.addBed(hw - 0.72, 1.55, 0, { wood: 0x4f331c, blanket: 0x4c6b48 });
      b.addStool(-hw + 1.35, 1.35);
      b.addRug(0, zN + 3.2, 1.9, 1.3, 0xb8a384, 0x8f7556);
    },
  },

  // 3. Château de Montaillou (Castellan Keep) — grand vaulted stone Great Hall with Foix banners & dais
  int_montaillou_chateau: {
    W: 11.2, D: 9.2, H: 4.15, cam: 14.6,
    slots: [wallSlot(11.2, 9.2, 'W', -1.8, 'bookshelf'), wallSlot(11.2, 9.2, 'E', -1.8, 'study_table'), wallSlot(11.2, 9.2, 'S', 3.4, 'chest_coffer')],
    build(b) {
      const { hw, zN, H } = b.buildShell({ W: 11.2, D: 9.2, H: 4.15, wallCol: 0x8e9296, dadoCol: 0x6c7075, trimCol: 0x493524, floorStyle: 'flagstone', floorColA: 0x7e7a72, floorColB: 0x6b675f, stoneWall: true, windows: [{ wall: 'N', pos: -3.2, y: 2.35, w: 0.78, h: 1.45, lit: true }, { wall: 'N', pos: 3.2, y: 2.35, w: 0.78, h: 1.45, lit: true }] });
      // Stone pilasters & Foix crimson-and-gold banners (proud of dado/posts, 0 shared planes)
      for (const sx of [-1, 1]) {
        for (const bz of [zN + 1.5, zN + 5.0]) b.box(0.26, H - 0.05, 0.30, 0x73777c, sx * (hw - 0.18), (H - 0.01) / 2, bz);
        b.addBanner(sx * (hw - 0.13), 2.35, zN + 3.3, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0x9e1f24, 0xe2b13c, 0.85, 1.55);
      }
      b.addBanner(-1.85, 2.25, zN + 0.13, 0, 0x9e1f24, 0xe2b13c, 0.82, 1.75);
      b.addBanner(1.85, 2.25, zN + 0.13, 0, 0x9e1f24, 0xe2b13c, 0.82, 1.75);
      // Grand hooded fireplace on North wall + raised Castellan dais & high table
      b.addHearth(0, zN + 0.32, 0, { lit: true, wide: 2.35, stoneCol: 0x73777c, hoodH: 3.7, cauldron: false });
      b.box(4.6, 0.156, 2.2, 0x6d6961, 0, 0.082, zN + 2.3);
      b.addTable(0, zN + 2.35, 3.0, 1.05, 0, 0x4d3019, (toW) => {
        b.box(1.6, 0.02, 0.96, 0x9e1f24, ...toW(0, 0.812, 0));
        b.cyl(0.08, 0.06, 0.20, 8, 0xd8b146, ...toW(-0.6, 0.92, 0), 0, 0, 0, 'metal');
        b.cyl(0.08, 0.06, 0.20, 8, 0xd8b146, ...toW(0.6, 0.92, 0), 0, 0, 0, 'metal');
      });
      // Crimson carpet runner down the Great Hall (cleanly south of dais)
      b.addRug(0, 0.95, 2.2, 4.3, 0x8e1f24, 0xc99c3c);
      // Guard weapon stands & armor mannequins framing the walls
      b.addWeaponStand(-hw + 0.45, 1.45, Math.PI / 2);
      b.addArmorMannequin(-hw + 0.75, zN + 0.85, 0.4, 0x9e1f24);
      b.addArmorMannequin(hw - 0.75, zN + 0.85, -0.4, 0x9e1f24);
      b.addWeaponStand(hw - 0.45, 1.45, -Math.PI / 2);
      b.addSconce(-hw + 0.12, 2.35, zN + 1.4); b.addSconce(hw - 0.12, 2.35, zN + 1.4);
    },
  },

  // 4. Clergue Family Ostal — wealthy Bailiff Pierre Clergue's walnut-paneled domus with canopy bed & bookcase
  int_clergue_ostal: {
    W: 10.2, D: 8.6, H: 3.7, cam: 13.8,
    slots: [wallSlot(10.2, 8.6, 'N', -2.8, 'bookshelf'), wallSlot(10.2, 8.6, 'W', 0.6, 'study_table'), wallSlot(10.2, 8.6, 'S', 3.0, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 10.2, D: 8.6, H: 3.7, wallCol: 0xe6dcc8, dadoCol: 0x4f321e, trimCol: 0x3c2414, floorStyle: 'herringbone', floorColA: 0x7d5330, floorColB: 0x654022, windows: [{ wall: 'N', pos: 2.6, y: 2.05, w: 1.15, h: 1.15, lit: true }] });
      b.addHearth(0, zN + 0.28, 0, { lit: true, wide: 1.85, stoneCol: 0x8a8275, hoodH: 3.25, cauldron: false });
      b.addBanner(0, 2.25, zN + 0.56, 0, 0x7a1e24, 0xd8a83e, 0.88, 1.15);
      // Four-poster canopied bailiff bed on East wall
      b.addBed(hw - 0.95, zN + 2.35, 0, { wood: 0x422614, blanket: 0x7e2228, canopy: true });
      // Fine walnut dining table + chairs on burgundy carpet
      b.addRug(-0.2, 0.45, 3.2, 2.4, 0x782026, 0xc99c3c);
      b.addTable(-0.2, 0.45, 2.2, 1.05, 0, 0x4e301c, (toW) => {
        b.cyl(0.10, 0.08, 0.24, 8, 0xc5ccd4, ...toW(-0.45, 0.92, 0), 0, 0, 0, 'metal');
        b.cyl(0.06, 0.05, 0.14, 8, 0xc5ccd4, ...toW(0.35, 0.87, 0.18), 0, 0, 0, 'metal');
        b.cyl(0.14, 0.14, 0.04, 10, 0xc5ccd4, ...toW(0.0, 0.82, -0.05), 0, 0, 0, 'metal');
      });
      b.addStool(-0.7, 1.25); b.addStool(0.35, 1.25);
      b.addBarrel(hw - 0.55, 2.15, 0.30, 0.78, 0x5c371d);
      b.addSconce(-hw + 0.12, 2.15, zN + 1.8); b.addSconce(hw - 0.12, 2.15, zN + 1.8);
    },
  },

  // 5. Black Hearth Signal Watchtower — chamfered basalt tower with spiral stairs, occult resonance ring & brazier
  int_signal_watchtower: {
    W: 8.2, D: 8.2, H: 4.0, cam: 13.0,
    slots: [wallSlot(8.2, 8.2, 'E', -0.4, 'study_table'), wallSlot(8.2, 8.2, 'N', 0.2, 'bookshelf'), wallSlot(8.2, 8.2, 'S', -2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.2, D: 8.2, H: 4.0, wallCol: 0x4c4f57, dadoCol: 0x3b3e45, trimCol: 0x2a2420, floorStyle: 'flagstone', floorColA: 0x4c4e52, floorColB: 0x3e4044, stoneWall: true, chamfer: 1.55, windows: [{ wall: 'E', pos: -1.8, y: 2.35, w: 0.45, h: 1.25, lit: false }] });
      // Curved corner spiral stone steps hugging NW corner
      for (let i = 0; i < 8; i++) {
        const a = i * 0.22;
        b.box(1.15, 0.24, 0.52, 0x62666e, -hw + 1.15 + Math.sin(a) * 0.32, 0.12 + i * 0.24, zN + 2.6 - i * 0.24, -a * 0.6);
      }
      // Occult chalk acoustic resonance circle & brass tuning horns in center
      b.torus(1.45, 0.032, 0xc084fc, 0, 0.024, zN + 4.0, Math.PI / 2, 0, 0, 'emissive');
      b.torus(0.92, 0.024, 0xa855f7, 0, 0.024, zN + 4.0, Math.PI / 2, 0, 0, 'emissive');
      // Black Hearth violet-ember brazier near West wall
      b.cyl(0.42, 0.28, 0.58, 8, 0x2c2f36, -hw + 0.85, 0.29, 1.15, 0, 0, 0, 'metal');
      b.sphere(0.28, 0xb05cff, -hw + 0.85, 0.68, 1.15, 1.1, 0.65, 1.1, 'emissive', 1);
      // Brass resonance trumpet / acoustic tripod on East corner
      b.cyl(0.04, 0.04, 1.35, 6, 0xc99c3c, hw - 0.9, 0.68, zN + 1.4, 0, 0, 0, 'metal');
      b.cone(0.26, 0.62, 10, 0xd4a948, hw - 1.15, 1.42, zN + 1.55, 0, 0, 1.35, 'metal');
      b.addSconce(-hw + 0.16, 2.25, 1.1, 0xc084fc); b.addSconce(hw - 0.16, 2.25, 1.1, 0xffb85c);
    },
  },

  // 6. Abbey Scriptorium & Sacristy — Gothic vaulted limestone hall with copyist desks & wall armarium
  int_abbey_scriptorium: {
    W: 10.4, D: 8.6, H: 4.1, cam: 14.2,
    slots: [wallSlot(10.4, 8.6, 'N', 0, 'lectern'), wallSlot(10.4, 8.6, 'N', -2.6, 'bookshelf'), wallSlot(10.4, 8.6, 'E', -2.55, 'shrine_cabinet')],
    build(b) {
      const { hw, zN, H } = b.buildShell({ W: 10.4, D: 8.6, H: 4.1, wallCol: 0x898a82, dadoCol: 0x676b60, trimCol: 0x4d4a42, floorStyle: 'flagstone', floorColA: 0x73746b, floorColB: 0x61635b, stoneWall: true, windows: [{ wall: 'N', pos: 2.5, y: 2.25, w: 0.72, h: 1.55, lit: true }] });
      // Mossy Gothic stone pilasters along side walls + arched stone frame around armarium bookcase
      for (const sx of [-1, 1]) for (const pz of [zN + 1.2, zN + 3.6]) {
        b.box(0.24, H - 0.05, 0.30, 0x6f7368, sx * (hw - 0.19), (H - 0.01) / 2, pz);
        b.box(0.32, 0.22, 0.38, 0x5c6652, sx * (hw - 0.245), H - 0.45, pz);
      }
      // Two rows of angled monastic copyist scriptorium desks along West & East nave
      for (const dz of [zN + 3.2, zN + 5.2]) {
        b.addTable(-hw + 1.25, dz, 1.35, 0.74, 0, 0x5c3c22, (toW) => {
          b.box(0.65, 0.04, 0.46, 0xe8d9be, ...toW(0, 0.84, 0));
          b.cyl(0.04, 0.05, 0.14, 8, 0xd8a83e, ...toW(0.45, 0.87, -0.2), 0, 0, 0, 'metal');
        });
        b.addStool(-hw + 1.25, dz + 0.65);
        b.addTable(hw - 1.25, dz, 1.35, 0.74, 0, 0x5c3c22, (toW) => {
          b.box(0.65, 0.04, 0.46, 0xe8d9be, ...toW(0, 0.84, 0));
        });
        b.addStool(hw - 1.25, dz + 0.65);
      }
      b.addRug(0, zN + 4.3, 1.85, 4.4, 0x3b4d66, 0xc2a45c);
      b.addSconce(-hw + 0.16, 2.2, zN + 2.4); b.addSconce(hw - 0.16, 2.2, zN + 2.4);
    },
  },

  // 7. Roman Quarry Assay Hut — mine-timber & quarry stone shack with cupellation furnace & silver ore bins
  int_quarry_assay_hut: {
    W: 8.0, D: 7.0, H: 3.35, cam: 12.2,
    slots: [wallSlot(8.0, 7.0, 'E', -0.4, 'study_table'), wallSlot(8.0, 7.0, 'N', 1.8, 'workbench'), wallSlot(8.0, 7.0, 'S', -2.2, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.0, D: 7.0, H: 3.35, wallCol: 0x6f6a64, dadoCol: 0x534f4a, trimCol: 0x4a3420, floorStyle: 'flagstone', floorColA: 0x5f5c57, floorColB: 0x4f4c48, stoneWall: true, windows: [{ wall: 'N', pos: 1.8, y: 1.95, w: 0.92, h: 0.88, lit: true }] });
      // Brick cupellation assay furnace in NW corner
      b.box(1.55, 1.85, 1.35, 0x8f4832, -hw + 0.82, 0.925, zN + 0.72);
      b.box(1.05, 1.25, 0.95, 0x7c3e2a, -hw + 0.82, 2.45, zN + 0.56);
      b.box(0.68, 0.42, 0.12, 0xff7b29, -hw + 0.82, 0.88, zN + 1.42, 0, 'emissive');
      // Silver-ore sorting trough & glinting galena chunks along West wall
      b.box(0.92, 0.64, 2.6, 0x5c3c22, -hw + 0.54, 0.32, zN + 3.6);
      for (let i = 0; i < 6; i++) {
        b.sphere(0.18, 0x4a505a, -hw + 0.54 + (i % 2) * 0.16 - 0.08, 0.72, zN + 2.65 + i * 0.38, 1.2, 0.75, 1.0, 'matte', 0);
        b.sphere(0.09, 0x9bd3f0, -hw + 0.54, 0.82, zN + 2.65 + i * 0.38, 0.8, 1.3, 0.8, 'metal', 0);
      }
      b.addBarrel(hw - 0.52, 2.1, 0.28, 0.72, 0x5a3b22);
      b.addCrate(hw - 0.65, 2.95, 0.68, 0.52, 0.56, 0.1);
    },
  },

  // 8. Ferryman's Tollhouse — riverbank cobble & tarred pine cottage with oars, nets, rope coils & stove
  int_ferryman_tollhouse: {
    W: 8.4, D: 7.2, H: 3.35, cam: 12.4,
    slots: [wallSlot(8.4, 7.2, 'E', -0.4, 'study_table'), wallSlot(8.4, 7.2, 'N', 2.0, 'larder'), wallSlot(8.4, 7.2, 'S', -2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.4, D: 7.2, H: 3.35, wallCol: 0x7b756a, dadoCol: 0x4d463c, trimCol: 0x3b2818, floorStyle: 'planks', floorColA: 0x6e543b, floorColB: 0x5d452f, windows: [{ wall: 'N', pos: -0.2, y: 1.95, w: 1.1, h: 0.95, lit: true }] });
      // Cast-iron ferry stove on NW corner
      b.box(0.88, 0.08, 0.88, 0x5b5853, -hw + 0.68, 0.04, zN + 0.68);
      b.cyl(0.32, 0.36, 0.92, 10, 0x2e3238, -hw + 0.68, 0.54, zN + 0.68, 0, 0, 0, 'metal');
      b.cyl(0.09, 0.09, 2.35, 8, 0x2e3238, -hw + 0.68, 2.15, zN + 0.68, 0, 0, 0, 'metal');
      b.box(0.24, 0.20, 0.06, 0xff7c2e, -hw + 0.68, 0.45, zN + 1.02, 0, 'emissive');
      // Mounted wooden oars & woven river fish-traps on West wall + coiled hemp hawsers
      for (const oy of [1.25, 1.65, 2.05]) {
        b.cyl(0.032, 0.032, 2.4, 6, 0x8a623a, -hw + 0.14, oy, zN + 3.4, Math.PI / 2);
        b.box(0.04, 0.22, 0.68, 0x9c7246, -hw + 0.14, oy, zN + 4.5);
      }
      for (const rz of [zN + 2.4, zN + 3.35]) {
        b.torus(0.32, 0.085, 0xb89c68, -hw + 0.68, 0.09, rz, Math.PI / 2);
        b.torus(0.28, 0.08, 0xa88c58, -hw + 0.68, 0.24, rz, Math.PI / 2);
      }
      b.addBarrel(hw - 0.55, 2.1, 0.28, 0.70, 0x453526);
      b.addRug(0.1, zN + 3.8, 2.0, 1.4, 0x3b5868, 0x7c93a0);
    },
  },

  // 9. Toll-Keeper's Cottage — mountain pass customs post with iron-grilled counter & wool scale
  int_tollkeeper_cottage: {
    W: 8.2, D: 7.0, H: 3.35, cam: 12.2,
    slots: [wallSlot(8.2, 7.0, 'N', 1.9, 'study_table'), wallSlot(8.2, 7.0, 'E', 1.0, 'workbench'), wallSlot(8.2, 7.0, 'S', -2.3, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.2, D: 7.0, H: 3.35, wallCol: 0xcabca4, dadoCol: 0x6b6359, trimCol: 0x4c341f, floorStyle: 'planks', floorColA: 0x7a5634, floorColB: 0x674729, windows: [{ wall: 'N', pos: 1.9, y: 1.95, w: 0.98, h: 0.92, lit: true }] });
      b.addHearth(-0.8, zN + 0.28, 0, { lit: true, wide: 1.5, stoneCol: 0x756f66, hoodH: 2.85, cauldron: true });
      // Customs counter & hanging brass steelyard scale on West wall
      b.box(0.76, 0.96, 2.5, 0x5c3c22, -hw + 0.52, 0.48, zN + 3.4);
      b.box(0.84, 0.08, 2.58, 0x78502e, -hw + 0.52, 0.98, zN + 3.4);
      for (let i = 0; i < 5; i++) b.cyl(0.02, 0.02, 0.95, 6, 0x353942, -hw + 0.86, 1.48, zN + 2.35 + i * 0.52, 0, 0, 0, 'metal');
      b.box(0.06, 0.06, 0.82, 0xc99c3c, -hw + 0.52, 1.72, zN + 3.4, 0, 'metal');
      b.cyl(0.18, 0.12, 0.08, 10, 0xc99c3c, -hw + 0.52, 1.24, zN + 3.05, 0, 0, 0, 'metal');
      b.addWeaponStand(-hw + 0.45, zN + 0.95, Math.PI / 2);
      b.addSack(hw - 0.72, 2.55, 0xb89c6e, 1.0);
      b.addRug(0.2, zN + 3.6, 2.1, 1.5, 0x7d4c32, 0xb88b54);
    },
  },

  // 10. Forester's Cabin — notched pine log cabin with stag antlers, river-rock hearth & hunting rack
  int_forester_cabin: {
    W: 8.2, D: 7.2, H: 3.35, cam: 12.4,
    slots: [wallSlot(8.2, 7.2, 'N', 1.8, 'study_table'), wallSlot(8.2, 7.2, 'E', 1.0, 'workbench'), wallSlot(8.2, 7.2, 'S', -2.3, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.2, D: 7.2, H: 3.35, wallCol: 0x6b472a, dadoCol: 0x573820, trimCol: 0x422915, floorStyle: 'planks', floorColA: 0x7a5534, floorColB: 0x684628, logWall: true, windows: [{ wall: 'N', pos: 1.8, y: 1.95, w: 0.95, h: 0.92, lit: true }] });
      b.addHearth(-1.2, zN + 0.30, 0, { lit: true, wide: 1.6, stoneCol: 0x6e6a62, hoodH: 2.9, cauldron: true });
      // Mounted stag antler plaque above hearth
      b.box(0.46, 0.40, 0.08, 0x422915, -1.2, 2.18, zN + 0.48);
      for (const s of [-1, 1]) {
        b.cyl(0.025, 0.032, 0.56, 6, 0xd8cbb0, -1.2 + s * 0.26, 2.42, zN + 0.56, 0.2, 0, -s * 0.72);
        b.cyl(0.018, 0.022, 0.28, 6, 0xd8cbb0, -1.2 + s * 0.42, 2.58, zN + 0.56, 0.1, 0, -s * 0.22);
      }
      // Fur-covered hunter bunk on West wall + firewood stack + bear-pelt hearth rug
      b.addBed(-hw + 0.76, zN + 3.4, 0, { wood: 0x4a2e18, blanket: 0x5c4632 });
      b.addRug(0.0, zN + 3.2, 2.1, 1.5, 0x6e4f34, 0x4d3522, 0.08);
      for (let i = 0; i < 4; i++) b.cyl(0.11, 0.11, 0.65, 7, 0x5a3b20, hw - 0.55, 0.11 + (i >= 2 ? 0.19 : 0), 2.45 + (i % 2) * 0.24, 0, 0, Math.PI / 2);
      b.cyl(0.24, 0.28, 0.48, 8, 0x6b4728, hw - 0.72, 0.24, 3.15);
    },
  },

  // 11. Grain Barn Cottage — tall timber barn with back hayloft, ladder, wheat cribs & straw bales
  int_grain_barn: {
    W: 10.2, D: 8.6, H: 4.0, cam: 14.0,
    slots: [wallSlot(10.2, 8.6, 'W', 0.8, 'workbench'), wallSlot(10.2, 8.6, 'E', -0.9, 'larder'), wallSlot(10.2, 8.6, 'S', -3.0, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 10.2, D: 8.6, H: 4.0, wallCol: 0x735234, dadoCol: 0x5b3f26, trimCol: 0x462f1b, floorStyle: 'planks', floorColA: 0x856442, floorColB: 0x735434 });
      // Raised wooden hayloft across North 2.2m + vertical timber support posts + ladder
      b.box(10.0, 0.16, 2.15, 0x5c3c22, 0, 2.15, zN + 1.08);
      for (const px of [-3.4, 0, 3.4]) b.box(0.18, 2.15, 0.18, 0x4a2f1a, px, 1.075, zN + 2.06);
      // Golden hay bales up on loft + ground wheat cribs beneath loft
      for (const [hx, hz, hy] of [[-3.6, zN + 0.9, 2.55], [-2.2, zN + 1.0, 2.55], [2.4, zN + 0.9, 2.55], [3.7, zN + 1.0, 2.55], [-2.9, zN + 0.85, 3.15]]) {
        b.box(1.12, 0.62, 0.78, 0xd8b24c, hx, hy, hz, 0.08);
      }
      for (const cx of [-2.4, 2.4]) {
        b.box(2.2, 0.88, 1.35, 0x6b4726, cx, 0.44, zN + 0.82);
        b.box(2.04, 0.12, 1.18, 0xe0be5c, cx, 0.86, zN + 0.82);
      }
      // Barn loft wooden ladder
      for (const lx of [-0.28, 0.28]) b.box(0.06, 2.65, 0.06, 0x5c3c22, lx, 1.28, zN + 2.38, 0, 'matte', -0.22);
      for (let r = 0; r < 6; r++) b.box(0.56, 0.05, 0.05, 0x6e492a, 0, 0.35 + r * 0.36, zN + 2.62 - r * 0.08);
      for (const [sx, sz] of [[-hw + 0.85, zN + 2.8], [-hw + 1.45, zN + 3.0], [hw - 1.45, zN + 2.6], [hw - 0.75, 2.65]]) b.addSack(sx, sz, 0xc8a972, 1.1);
    },
  },

  // 12. Armorer's Townhouse — charcoal-slate showroom with armor mannequins, shields & fitting counter
  int_armorer_townhouse: {
    W: 9.4, D: 8.0, H: 3.65, cam: 13.2,
    slots: [wallSlot(9.4, 8.0, 'W', 0.4, 'workbench'), wallSlot(9.4, 8.0, 'E', 0.4, 'study_table'), wallSlot(9.4, 8.0, 'S', 2.8, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 9.4, D: 8.0, H: 3.65, wallCol: 0xcec6b8, dadoCol: 0x4b4e54, trimCol: 0x35383e, floorStyle: 'checker', floorColA: 0x8e8a82, floorColB: 0x5a5d62, windows: [{ wall: 'N', pos: 0, y: 2.1, w: 1.25, h: 1.15, lit: true }] });
      // Three showcased armor mannequins along the North showcase plinth
      b.box(5.4, 0.14, 1.25, 0x4a311e, 0, 0.07, zN + 0.82);
      b.addArmorMannequin(-1.85, zN + 0.82, 0.15, 0x9e1f24);
      b.addArmorMannequin(0, zN + 0.82, 0, 0x264b7c);
      b.addArmorMannequin(1.85, zN + 0.82, -0.15, 0x2d5a3b);
      b.addWeaponStand(-hw + 0.45, zN + 1.7, Math.PI / 2);
      b.addWeaponStand(hw - 0.45, zN + 1.7, -Math.PI / 2);
      // Heraldic wall shields
      for (const sx of [-3.3, 3.3]) {
        b.box(0.56, 0.72, 0.08, sx < 0 ? 0x9e1f24 : 0x264b7c, sx, 1.95, zN + 0.08);
        b.box(0.14, 0.68, 0.04, 0xe0b23c, sx, 1.95, zN + 0.13, 0, 'metal');
      }
      b.addRug(0, zN + 4.2, 2.4, 2.2, 0x38455a, 0xc8a448);
      b.addSconce(-2.6, 2.25, zN + 0.12); b.addSconce(2.6, 2.25, zN + 0.12);
    },
  },

  // 13. Carters' Guildhall — teamsters & wagoners hall with mounted cartwheels, harnesses & trade crates
  int_carters_guildhall: {
    W: 10.4, D: 8.6, H: 3.75, cam: 14.0,
    slots: [wallSlot(10.4, 8.6, 'N', 2.8, 'study_table'), wallSlot(10.4, 8.6, 'W', 0.8, 'workbench'), wallSlot(10.4, 8.6, 'S', 3.1, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 10.4, D: 8.6, H: 3.75, wallCol: 0xd9c8ae, dadoCol: 0x6b4829, trimCol: 0x4d3019, floorStyle: 'planks', floorColA: 0x825c39, floorColB: 0x6e4d2e, windows: [{ wall: 'N', pos: 2.8, y: 2.05, w: 1.15, h: 1.05, lit: true }] });
      b.addHearth(-2.2, zN + 0.28, 0, { lit: true, wide: 1.75, stoneCol: 0x7b756a, hoodH: 3.25, cauldron: false });
      // Mounted spoked wagon wheels on North & East walls
      for (const [wx, wy, wz, ry] of [[0.4, 1.95, zN + 0.12, 0], [hw - 0.12, 1.85, zN + 2.2, Math.PI / 2]]) {
        b.torus(0.56, 0.055, 0x5c3c22, wx, wy, wz, 0, ry);
        b.torus(0.61, 0.022, 0x353942, wx, wy, wz, 0, ry, 0, 'metal');
        for (let k = 0; k < 4; k++) b.box(1.06, 0.045, 0.045, 0x6b4528, wx, wy, wz, ry, 'matte', 0, k * Math.PI / 4);
      }
      // Long guild trestle table & trade freight crates/barrels along East wall
      b.addTable(-0.3, zN + 4.3, 2.8, 1.05, 0, 0x664224);
      b.box(2.4, 0.44, 0.36, 0x59391e, -0.3, 0.22, zN + 5.15);
      b.addCrate(hw - 0.65, zN + 3.4, 0.85, 0.72, 0.78, 0.06);
      b.addCrate(hw - 0.68, zN + 4.35, 0.72, 0.58, 0.68, -0.08);
      b.addBarrel(hw - 0.58, zN + 5.3, 0.30, 0.76);
      b.addBarrel(-hw + 0.58, zN + 1.5, 0.30, 0.76);
    },
  },

  // 14. Magistrate's Chancellery — dressed ashlar civic archive with green council table & wall bookcases
  int_valfoix_chancellery: {
    W: 9.6, D: 8.2, H: 3.75, cam: 13.5,
    slots: [wallSlot(9.6, 8.2, 'N', 0, 'study_table'), wallSlot(9.6, 8.2, 'W', -0.8, 'bookshelf'), wallSlot(9.6, 8.2, 'E', -0.8, 'bookshelf')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 9.6, D: 8.2, H: 3.75, wallCol: 0xded6c6, dadoCol: 0x5c4734, trimCol: 0x423122, floorStyle: 'checker', floorColA: 0xc2b8a4, floorColB: 0x867e70, windows: [{ wall: 'N', pos: -2.6, y: 2.15, w: 0.96, h: 1.25, lit: true }, { wall: 'N', pos: 2.6, y: 2.15, w: 0.96, h: 1.25, lit: true }] });
      b.addBanner(0, 2.25, zN + 0.13, 0, 0x224278, 0xd8a83e, 0.92, 1.65);
      // Green-baize Magistrate's council table with wax-seal press & brass candelabra
      b.addRug(0, zN + 4.1, 3.6, 2.6, 0x224278, 0xc8a448);
      b.addTable(0, zN + 4.1, 2.5, 1.18, 0, 0x4c2f1b, (toW) => {
        b.box(2.32, 0.024, 1.02, 0x24543c, ...toW(0, 0.812, 0));
        b.box(0.42, 0.03, 0.34, 0xeee2c8, ...toW(-0.55, 0.835, 0.05));
        b.cyl(0.08, 0.09, 0.24, 8, 0xc99c3c, ...toW(0.55, 0.93, -0.1), 0, 0, 0, 'metal');
        b.cyl(0.04, 0.04, 0.03, 8, 0xa82020, ...toW(-0.25, 0.835, 0.14));
      });
      b.addWallRack(-hw + 0.24, zN + 5.2, Math.PI / 2, 1.6, 1.55, 3, 0x4d3019, (_k, sy, toW) => {
        for (const lx of [-0.45, 0, 0.45]) b.cyl(0.05, 0.05, 0.28, 7, 0xe8d9be, ...toW(lx, sy + 0.05, 0), Math.PI / 2);
      });
      b.addSconce(-1.6, 2.25, zN + 0.1); b.addSconce(1.6, 2.25, zN + 0.1);
    },
  },

  // 15. SE Rampart Scribe's House — illuminator's atelier with parchment frames, pigments & wall bookcase
  int_scribe_house: {
    W: 8.8, D: 7.6, H: 3.5, cam: 12.8,
    slots: [wallSlot(8.8, 7.6, 'N', -2.0, 'bookshelf'), wallSlot(8.8, 7.6, 'E', -0.4, 'study_table'), wallSlot(8.8, 7.6, 'S', -2.5, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.8, D: 7.6, H: 3.5, wallCol: 0xebe1ce, dadoCol: 0x7a5c3e, trimCol: 0x523821, floorStyle: 'planks', floorColA: 0x8f6942, floorColB: 0x7b5835, windows: [{ wall: 'N', pos: 1.9, y: 2.0, w: 1.25, h: 1.12, lit: true }] });
      b.addHearth(0.1, zN + 0.26, 0, { lit: true, wide: 1.4, stoneCol: 0x887f72, hoodH: 2.95, cauldron: false });
      // Wooden vellum-stretching frame & pigment shelf along West wall
      b.box(0.10, 1.65, 1.25, 0x5c3c22, -hw + 0.35, 0.85, zN + 3.2);
      b.box(0.04, 1.15, 0.88, 0xf2e6cc, -hw + 0.36, 0.95, zN + 3.2);
      b.addWallRack(-hw + 0.24, zN + 1.4, Math.PI / 2, 1.5, 1.45, 3, 0x5c3c22, (k, sy, toW) => {
        const cols = [0x264b8c, 0xa82820, 0xd8a832, 0x2c6b42];
        for (let i = 0; i < 4; i++) b.cyl(0.06, 0.065, 0.14, 8, cols[(i + k) % 4], ...toW(-0.45 + i * 0.30, sy + 0.07, 0));
      });
      b.addBed(hw - 0.78, zN + 5.2, 0, { wood: 0x52341b, blanket: 0x2b4a6f });
      b.addRug(-0.2, zN + 4.1, 2.2, 1.6, 0x2b4a6f, 0xd8b25a);
    },
  },

  // 16. NE Rampart Chandler House — beeswax & tallow candle-maker's workshop with hanging taper racks
  int_chandler_house: {
    W: 8.8, D: 7.6, H: 3.5, cam: 12.8,
    slots: [wallSlot(8.8, 7.6, 'E', -0.6, 'workbench'), wallSlot(8.8, 7.6, 'N', 2.2, 'larder'), wallSlot(8.8, 7.6, 'S', -2.5, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.8, D: 7.6, H: 3.5, wallCol: 0xead4a8, dadoCol: 0x8e6b3c, trimCol: 0x5a3b20, floorStyle: 'terracotta', floorColA: 0xa46242, floorColB: 0x8e5236, windows: [{ wall: 'N', pos: -2.2, y: 2.0, w: 1.05, h: 1.0, lit: true }] });
      // Brick wax-melting vat hearth on North wall
      b.box(1.75, 0.92, 1.05, 0x9b4d36, -0.2, 0.46, zN + 0.56);
      b.cyl(0.42, 0.36, 0.42, 12, 0xc27038, -0.2, 1.04, zN + 0.56, 0, 0, 0, 'metal');
      b.cyl(0.38, 0.38, 0.04, 12, 0xf2d16b, -0.2, 1.24, zN + 0.56);
      b.box(0.55, 0.32, 0.08, 0xff842e, -0.2, 0.34, zN + 1.10, 0, 'emissive');
      // Hanging dipping-frame with dozens of beeswax tapers along West wall
      b.box(0.10, 1.85, 2.4, 0x5c3c22, -hw + 0.65, 0.925, zN + 3.2);
      for (const ry of [1.15, 1.72]) {
        b.box(0.58, 0.06, 2.32, 0x6e492a, -hw + 0.65, ry, zN + 3.2);
        for (let i = 0; i < 8; i++) {
          b.cyl(0.025, 0.032, 0.36, 6, i % 2 === 0 ? 0xf5ecd4 : 0xe8c45e, -hw + 0.65, ry - 0.20, zN + 2.25 + i * 0.27);
        }
      }
      b.addCrate(-hw + 0.62, zN + 5.2, 0.72, 0.52, 0.62);
      b.addSconce(-1.8, 2.2, zN + 0.12); b.addSconce(1.4, 2.2, zN + 0.12);
    },
  },

  // 17. South Gate Bakery — urban Valfoix stone patisserie with twin brick ovens & marble pastry bench
  int_valfoix_south_bakery: {
    W: 9.2, D: 7.8, H: 3.55, cam: 13.0,
    slots: [wallSlot(9.2, 7.8, 'E', -0.4, 'larder'), wallSlot(9.2, 7.8, 'W', 0.8, 'workbench'), wallSlot(9.2, 7.8, 'S', 2.6, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 9.2, D: 7.8, H: 3.55, wallCol: 0xebd9be, dadoCol: 0x9b5a3c, trimCol: 0x5a3820, floorStyle: 'terracotta', floorColA: 0xad6948, floorColB: 0x94573a, windows: [{ wall: 'N', pos: 2.7, y: 2.0, w: 1.05, h: 1.0, lit: true }] });
      // Twin arched red-brick ovens on North wall
      for (const ox of [-2.2, -0.2]) {
        b.box(1.75, 1.55, 1.15, 0xa24e35, ox, 0.775, zN + 0.62);
        b.cyl(0.84, 0.84, 1.12, 12, 0x92442e, ox, 1.55, zN + 0.62, Math.PI / 2);
        b.box(0.74, 0.48, 0.10, 0xff7c24, ox, 0.92, zN + 1.20, 0, 'emissive');
      }
      // Marble-topped pastry & bread counter along West north bay
      b.addTable(-hw + 0.78, zN + 2.4, 0.92, 2.2, 0, 0x6b4528, (toW) => {
        b.box(0.88, 0.06, 2.14, 0xe8e2d8, ...toW(0, 0.81, 0));
        for (const lz of [-0.65, -0.1, 0.45]) b.sphere(0.18, 0xc9883c, ...toW(0, 0.90, lz), 1.2, 0.55, 0.9, 'matte', 1);
      });
      for (const sx of [hw - 0.72, hw - 1.32]) b.addSack(sx, zN + 5.6, 0xe8dcc4, 1.05);
    },
  },

  // 18. Upper Weaver's Ostal (Montaillou) — highland wool-carding & horizontal timber treadle-loom
  int_montaillou_weaver: {
    W: 8.8, D: 7.6, H: 3.45, cam: 12.8,
    slots: [wallSlot(8.8, 7.6, 'N', 2.1, 'study_table'), wallSlot(8.8, 7.6, 'E', 1.0, 'workbench'), wallSlot(8.8, 7.6, 'S', -2.5, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.8, D: 7.6, H: 3.45, wallCol: 0xc9c0ae, dadoCol: 0x766e62, trimCol: 0x4f3520, floorStyle: 'planks', floorColA: 0x7f5c3a, floorColB: 0x6c4c2e, stoneWall: true, windows: [{ wall: 'N', pos: 2.1, y: 1.98, w: 1.0, h: 0.95, lit: true }] });
      b.addHearth(-0.6, zN + 0.28, 0, { lit: true, wide: 1.55, stoneCol: 0x767067, hoodH: 2.95, cauldron: true });
      // Rustic timber horizontal treadle loom on West wall
      for (const [lx, lz] of [[-hw + 0.45, zN + 2.2], [-hw + 0.45, zN + 4.4], [-hw + 1.65, zN + 2.2], [-hw + 1.65, zN + 4.4]]) {
        b.box(0.10, 1.75, 0.10, 0x5c3c22, lx, 0.875, lz);
      }
      b.box(1.26, 0.10, 2.26, 0x6b4528, -hw + 1.05, 1.72, zN + 3.3);
      b.box(1.12, 0.05, 2.05, 0x8e322a, -hw + 1.05, 0.92, zN + 3.3);
      b.box(1.15, 0.036, 0.45, 0xd8c398, -hw + 1.05, 0.966, zN + 3.3);
      // Raw highland fleece baskets
      for (const [fx, fz] of [[hw - 0.65, zN + 1.4], [hw - 0.65, zN + 2.15]]) {
        b.cyl(0.28, 0.22, 0.36, 9, 0x7c5430, fx, 0.18, fz);
        b.sphere(0.26, 0xe8e0cf, fx, 0.42, fz, 1.0, 0.75, 1.0, 'matte', 1);
      }
      b.addRug(0.2, zN + 4.2, 2.1, 1.5, 0x8e322a, 0xd8c398);
    },
  },

  // 19. Switchback Shepherd Ostal — granite mountain drover's ostal with central hearth-pit & sheep-bell wall
  int_switchback_ostal: {
    W: 8.4, D: 7.2, H: 3.35, cam: 12.4,
    slots: [wallSlot(8.4, 7.2, 'N', -2.0, 'larder'), wallSlot(8.4, 7.2, 'E', -0.4, 'study_table'), wallSlot(8.4, 7.2, 'S', -2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.4, D: 7.2, H: 3.35, wallCol: 0x827e75, dadoCol: 0x636058, trimCol: 0x4b331f, floorStyle: 'flagstone', floorColA: 0x726e65, floorColB: 0x605c54, stoneWall: true, windows: [{ wall: 'N', pos: 1.8, y: 1.95, w: 0.92, h: 0.90, lit: true }] });
      b.addHearth(0.0, zN + 0.28, 0, { lit: true, wide: 1.65, stoneCol: 0x6a675f, hoodH: 2.85, cauldron: true });
      b.addBed(-hw + 0.74, zN + 3.2, 0, { wood: 0x4f321c, blanket: 0x7b5634 });
      // Sheepskin cloaks, wooden shepherd crooks & brass sheep-bells on walls
      for (let i = 0; i < 4; i++) {
        b.cyl(0.025, 0.025, 1.55, 6, 0x6e4726, hw - 0.14, 0.85, zN + 0.8 + i * 0.26);
        b.cyl(0.06, 0.08, 0.12, 8, 0xc99c3c, hw - 0.16, 1.72, zN + 0.8 + i * 0.26, 0, 0, 0, 'metal');
      }
      b.addRug(0, zN + 3.4, 2.0, 1.5, 0xd8cbb6, 0x9c8870);
      b.addStool(0.65, zN + 2.5); b.addStool(-0.75, zN + 2.5);
    },
  },

  // 20. West Pasture Ostal — dairy cowherd & butter-churn ostal
  int_ostal_dairy_pasture: {
    W: 8.4, D: 7.2, H: 3.35, cam: 12.4,
    slots: [wallSlot(8.4, 7.2, 'N', 2.0, 'larder'), wallSlot(8.4, 7.2, 'W', 0.4, 'study_table'), wallSlot(8.4, 7.2, 'S', 2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.4, D: 7.2, H: 3.35, wallCol: 0xd8d2be, dadoCol: 0x8e8670, trimCol: 0x593d24, floorStyle: 'planks', floorColA: 0x8c6844, floorColB: 0x775637, windows: [{ wall: 'N', pos: -2.0, y: 1.95, w: 0.96, h: 0.92, lit: true }] });
      b.addHearth(-0.4, zN + 0.28, 0, { lit: true, wide: 1.55, stoneCol: 0x7c766c, hoodH: 2.85, cauldron: true });
      // Upright butter churns & copper milk pans along East wall
      b.addTable(hw - 0.65, zN + 3.4, 0.88, 2.1, 0, 0x734b2a, (toW) => {
        for (const lz of [-0.6, 0.1, 0.7]) b.cyl(0.22, 0.18, 0.12, 10, 0xc27038, ...toW(0, 0.85, lz), 0, 0, 0, 'metal');
      });
      b.cyl(0.16, 0.22, 0.72, 10, 0x7d5530, hw - 1.35, 0.36, zN + 2.6);
      b.cyl(0.025, 0.025, 1.15, 6, 0x5c3c22, hw - 1.35, 0.72, zN + 2.6);
      b.addBed(-hw + 0.76, zN + 1.5, 0, { wood: 0x5c3c22, blanket: 0x4d6b44 });
      b.addRug(0, zN + 3.7, 2.0, 1.4, 0x4d6b44, 0xc9b488);
    },
  },

  // 21. East Lane Ostal — village cooper & wine-cask maker's workshop ostal
  int_ostal_cooper_cellar: {
    W: 8.6, D: 7.4, H: 3.4, cam: 12.6,
    slots: [wallSlot(8.6, 7.4, 'N', 2.1, 'study_table'), wallSlot(8.6, 7.4, 'E', 0.8, 'workbench'), wallSlot(8.6, 7.4, 'S', -2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.6, D: 7.4, H: 3.4, wallCol: 0xe2c79a, dadoCol: 0x7c5432, trimCol: 0x4d3019, floorStyle: 'planks', floorColA: 0x7b5230, floorColB: 0x674325, windows: [{ wall: 'N', pos: 2.1, y: 1.95, w: 0.96, h: 0.94, lit: true }] });
      b.addHearth(-0.5, zN + 0.28, 0, { lit: true, wide: 1.5, stoneCol: 0x7a7168, hoodH: 2.9, cauldron: false });
      // Stacked oak wine barrels & iron hoops along West wall
      for (const bz of [zN + 1.5, zN + 2.35, zN + 3.2, zN + 4.1]) b.addBarrel(-hw + 0.56, bz, 0.30, 0.78, 0x6f4524);
      b.addBarrel(-hw + 1.24, zN + 2.35, 0.26, 0.68, 0x7c502c);
      for (const hz of [zN + 1.6, zN + 2.4]) b.torus(0.28, 0.025, 0x353942, -hw + 0.10, 1.85, hz, 0, Math.PI / 2, 0, 'metal');
      b.addRug(0.2, zN + 3.9, 2.0, 1.4, 0x782c26, 0xb88948);
    },
  },

  // 22. South-East Ostal — earthenware potter's wheel & corner kiln ostal
  int_ostal_potter_kiln: {
    W: 8.6, D: 7.4, H: 3.4, cam: 12.6,
    slots: [wallSlot(8.6, 7.4, 'E', -0.6, 'workbench'), wallSlot(8.6, 7.4, 'N', 2.1, 'larder'), wallSlot(8.6, 7.4, 'S', -2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.6, D: 7.4, H: 3.4, wallCol: 0xdecbb5, dadoCol: 0x8f664b, trimCol: 0x5a3b24, floorStyle: 'terracotta', floorColA: 0x9b6446, floorColB: 0x845338, windows: [{ wall: 'N', pos: -0.2, y: 1.98, w: 1.0, h: 0.94, lit: true }] });
      // Domed terracotta brick pottery kiln in NW corner (12-seg hemisphere flush with 12-seg cylinder -> 0 rim gaps)
      b.cyl(0.86, 0.96, 1.15, 12, 0x9e5238, -hw + 1.02, 0.575, zN + 1.02);
      b.addGeo(new THREE.SphereGeometry(0.86, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), 0x924a32, 'matte', -hw + 1.02, 1.145, zN + 1.02, 0, 0, 0, 1, 0.85, 1);
      b.box(0.42, 0.36, 0.12, 0xff7a26, -hw + 1.02, 0.42, zN + 1.92, 0, 'emissive');
      // Potter's kick-wheel & terracotta pitcher shelves on West wall
      b.addWallRack(-hw + 0.24, zN + 3.8, Math.PI / 2, 2.2, 1.65, 3, 0x5c3c22, (k, sy, toW) => {
        for (const lx of [-0.72, -0.24, 0.24, 0.72]) b.cyl(0.10, 0.13, 0.24, 9, k === 0 ? 0xb86842 : 0x945034, ...toW(lx, sy + 0.12, 0));
      });
      b.cyl(0.32, 0.32, 0.08, 12, 0x734b2a, -1.35, 0.24, zN + 3.9);
      b.cyl(0.05, 0.05, 0.72, 8, 0x4a2f1a, -1.35, 0.42, zN + 3.9);
      b.cyl(0.24, 0.24, 0.06, 12, 0x8a603a, -1.35, 0.76, zN + 3.9);
      b.cyl(0.11, 0.14, 0.22, 10, 0xa86446, -1.35, 0.89, zN + 3.9);
      b.addStool(-0.65, zN + 3.9);
    },
  },

  // 23. East Pasture Ostal — beekeeper's skeps, honey jars & apple cider press ostal
  int_ostal_beekeeper_orchard: {
    W: 8.4, D: 7.2, H: 3.35, cam: 12.4,
    slots: [wallSlot(8.4, 7.2, 'N', 2.0, 'larder'), wallSlot(8.4, 7.2, 'W', 0.4, 'workbench'), wallSlot(8.4, 7.2, 'S', 2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.4, D: 7.2, H: 3.35, wallCol: 0xddd2b6, dadoCol: 0x7a6c4e, trimCol: 0x523b22, floorStyle: 'planks', floorColA: 0x8a663e, floorColB: 0x755532, windows: [{ wall: 'N', pos: -2.0, y: 1.95, w: 0.95, h: 0.92, lit: true }] });
      b.addHearth(-0.4, zN + 0.28, 0, { lit: true, wide: 1.5, stoneCol: 0x7a7368, hoodH: 2.85, cauldron: true });
      // Woven straw beehive skeps & golden honey crocks along East wall
      b.addWallRack(hw - 0.24, zN + 3.2, -Math.PI / 2, 2.2, 1.65, 3, 0x5c3c22, (k, sy, toW) => {
        for (const lx of [-0.68, 0, 0.68]) {
          if (k === 2) b.cone(0.20, 0.34, 10, 0xd8b45c, ...toW(lx, sy + 0.17, 0));
          else b.cyl(0.10, 0.12, 0.22, 8, 0xd99228, ...toW(lx, sy + 0.11, 0));
        }
      });
      b.addBed(-hw + 0.76, zN + 1.5, 0, { wood: 0x5c3c22, blanket: 0xc28a32 });
      b.addBarrel(hw - 0.58, 2.25, 0.28, 0.72, 0x6b4528);
      b.addRug(0, zN + 3.7, 2.0, 1.4, 0xc28a32, 0x5a7042);
    },
  },

  // 24. North Gate Weaver Townhouse — urban Valfoix draper & tailor with broadcloth bolts & cutting table
  int_townhouse_draper_tailor: {
    W: 9.0, D: 7.8, H: 3.55, cam: 13.0,
    slots: [wallSlot(9.0, 7.8, 'N', 2.2, 'study_table'), wallSlot(9.0, 7.8, 'E', 0.8, 'workbench'), wallSlot(9.0, 7.8, 'S', -2.6, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 9.0, D: 7.8, H: 3.55, wallCol: 0xe6ddd0, dadoCol: 0x5b4658, trimCol: 0x453022, floorStyle: 'herringbone', floorColA: 0x85603e, floorColB: 0x704f32, windows: [{ wall: 'N', pos: 2.2, y: 2.0, w: 1.05, h: 1.0, lit: true }] });
      b.addHearth(-0.6, zN + 0.28, 0, { lit: true, wide: 1.5, stoneCol: 0x857f78, hoodH: 3.05, cauldron: false });
      // Wall cubbies of rolled scarlet, azure, emerald & gold broadcloth bolts on West wall
      b.addWallRack(-hw + 0.24, zN + 2.8, Math.PI / 2, 2.6, 1.85, 4, 0x4d3019, (k, sy, toW) => {
        const cols = [0x9e242a, 0x244a7c, 0x2a6646, 0xd4a438, 0x6b325c];
        for (let i = 0; i < 4; i++) b.cyl(0.10, 0.10, 0.34, 8, cols[(i + k * 2) % cols.length], ...toW(-0.9 + i * 0.6, sy + 0.10, 0), Math.PI / 2);
      });
      // Tailor's central-offset cutting table & mannequin
      b.addTable(-0.6, zN + 4.3, 1.95, 0.96, 0, 0x664224, (toW) => {
        b.box(1.15, 0.03, 0.72, 0x244a7c, ...toW(-0.1, 0.815, 0));
      });
      b.addArmorMannequin(hw - 0.82, zN + 1.5, -0.4, 0x6b325c);
      b.addRug(0.2, zN + 4.3, 2.8, 2.0, 0x5b304c, 0xd4a438);
    },
  },

  // 25. West Rampart Merchant House — wainscoted saffron & spice merchant salon with wall bookcase
  int_townhouse_spice_merchant: {
    W: 9.2, D: 8.0, H: 3.6, cam: 13.2,
    slots: [wallSlot(9.2, 8.0, 'N', -2.4, 'bookshelf'), wallSlot(9.2, 8.0, 'E', -0.4, 'study_table'), wallSlot(9.2, 8.0, 'S', 2.7, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 9.2, D: 8.0, H: 3.6, wallCol: 0xe8d9be, dadoCol: 0x5e3c24, trimCol: 0x442a18, floorStyle: 'herringbone', floorColA: 0x7c5331, floorColB: 0x674325, windows: [{ wall: 'N', pos: 2.3, y: 2.05, w: 1.12, h: 1.05, lit: true }] });
      b.addHearth(0, zN + 0.28, 0, { lit: true, wide: 1.65, stoneCol: 0x8c8070, hoodH: 3.1, cauldron: false });
      // Brass spice canisters sideboard along West wall
      b.addWallRack(-hw + 0.24, zN + 3.4, Math.PI / 2, 2.2, 1.55, 3, 0x4d3019, (k, sy, toW) => {
        for (const lx of [-0.72, -0.24, 0.24, 0.72]) b.cyl(0.09, 0.10, 0.22, 8, k % 2 === 0 ? 0xd4a438 : 0xb86b35, ...toW(lx, sy + 0.11, 0), 0, 0, 0, 'metal');
      });
      b.addRug(0, zN + 4.2, 3.2, 2.4, 0x942c24, 0xd8a83e);
      b.addTable(0, zN + 4.2, 1.85, 0.96, 0, 0x54341c, (toW) => {
        b.cyl(0.11, 0.08, 0.22, 8, 0xd4a438, ...toW(0, 0.90, 0), 0, 0, 0, 'metal');
      });
      b.addStool(-0.5, zN + 4.95); b.addStool(0.5, zN + 4.95);
    },
  },

  // 26. SW Quarter Weaver Ostal — woad & madder cloth-dyer's house with dye vats & hanging indigo drapes
  int_townhouse_dyer_fuller: {
    W: 8.8, D: 7.6, H: 3.5, cam: 12.8,
    slots: [wallSlot(8.8, 7.6, 'N', 2.2, 'study_table'), wallSlot(8.8, 7.6, 'E', 0.8, 'alchemy_table'), wallSlot(8.8, 7.6, 'S', -2.5, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.8, D: 7.6, H: 3.5, wallCol: 0xd4d0c4, dadoCol: 0x4f5a68, trimCol: 0x453222, floorStyle: 'flagstone', floorColA: 0x707276, floorColB: 0x5c6066, windows: [{ wall: 'N', pos: 2.2, y: 2.0, w: 1.0, h: 0.95, lit: true }] });
      // Twin copper woad-indigo & madder-crimson dye vats over stone fireboxes along West wall
      for (const [vz, dCol] of [[zN + 1.8, 0x244684], [zN + 3.4, 0x8e242c]]) {
        b.box(1.15, 0.65, 1.15, 0x6e6a64, -hw + 0.72, 0.325, vz);
        b.cyl(0.46, 0.42, 0.44, 12, 0xb86d38, -hw + 0.72, 0.82, vz, 0, 0, 0, 'metal');
        b.cyl(0.42, 0.42, 0.04, 12, dCol, -hw + 0.72, 1.04, vz, 0, 0, 0, 'water');
      }
      // Overhead drying poles with hanging indigo & madder-red cloth banners
      b.addBanner(-1.3, 2.0, zN + 0.13, 0, 0x244684, 0x3b68a8, 0.92, 1.55);
      b.addBanner(0.1, 2.0, zN + 0.13, 0, 0x8e242c, 0xc24844, 0.92, 1.55);
      b.addBarrel(-hw + 0.56, zN + 4.9, 0.28, 0.70, 0x4f3520);
      b.addSack(hw - 0.65, 2.55, 0x587296, 0.95);
    },
  },

  // 27. East Gate Suburb Cottage — cobbler & saddler's cottage with tanned hides & wooden boot-lasts
  int_suburb_cobbler_leather: {
    W: 8.2, D: 7.0, H: 3.35, cam: 12.2,
    slots: [wallSlot(8.2, 7.0, 'E', -0.4, 'workbench'), wallSlot(8.2, 7.0, 'N', 1.9, 'study_table'), wallSlot(8.2, 7.0, 'S', -2.3, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.2, D: 7.0, H: 3.35, wallCol: 0xd8c6a8, dadoCol: 0x735234, trimCol: 0x4b301b, floorStyle: 'planks', floorColA: 0x7d5836, floorColB: 0x6a492c, windows: [{ wall: 'N', pos: 1.9, y: 1.95, w: 0.95, h: 0.92, lit: true }] });
      b.addHearth(-0.8, zN + 0.28, 0, { lit: true, wide: 1.45, stoneCol: 0x787066, hoodH: 2.85, cauldron: true });
      // Boot-lasts & leather shelves on West wall + hanging tanned leather hides
      b.addWallRack(-hw + 0.24, zN + 2.6, Math.PI / 2, 2.2, 1.65, 3, 0x5a3b20, (_k, sy, toW) => {
        for (const lx of [-0.7, -0.25, 0.25, 0.7]) {
          b.box(0.14, 0.16, 0.24, 0x5c361e, ...toW(lx, sy + 0.08, 0));
          b.box(0.12, 0.18, 0.12, 0x4a2a16, ...toW(lx, sy + 0.22, -0.05));
        }
      });
      b.addBanner(-hw + 0.13, 1.65, zN + 4.5, Math.PI / 2, 0x8a542c, 0x6b3e1e, 0.75, 1.15);
      b.addBed(hw - 0.74, zN + 4.8, 0, { wood: 0x52341b, blanket: 0x7d4c2c });
      b.addRug(0, zN + 3.6, 1.9, 1.4, 0x7c502c, 0xb88b54);
    },
  },

  // 28. Quarry Road Suburb Ostal — stonemason's cottage with dressed ashlar blocks & carved corbel trestle
  int_suburb_stonemason: {
    W: 8.4, D: 7.2, H: 3.4, cam: 12.4,
    slots: [wallSlot(8.4, 7.2, 'E', -0.4, 'workbench'), wallSlot(8.4, 7.2, 'N', 2.0, 'study_table'), wallSlot(8.4, 7.2, 'S', -2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.4, D: 7.2, H: 3.4, wallCol: 0x9c988e, dadoCol: 0x78746c, trimCol: 0x4f4940, floorStyle: 'flagstone', floorColA: 0x827e76, floorColB: 0x6f6b63, stoneWall: true, windows: [{ wall: 'N', pos: 2.0, y: 1.95, w: 0.96, h: 0.92, lit: true }] });
      b.addHearth(-0.7, zN + 0.28, 0, { lit: true, wide: 1.55, stoneCol: 0x747068, hoodH: 2.9, cauldron: true });
      // Mason's carving trestle & dressed limestone blocks along West wall
      b.addTable(-hw + 0.72, zN + 3.0, 0.92, 1.95, 0, 0x5c3c22, (toW) => {
        b.box(0.56, 0.42, 0.52, 0xb5b0a4, ...toW(0, 1.0, -0.35));
        b.box(0.38, 0.28, 0.36, 0xa8a397, ...toW(0, 0.93, 0.45));
      });
      b.box(0.68, 0.46, 0.56, 0xa8a397, -hw + 0.65, 0.23, zN + 4.8);
      b.box(0.54, 0.38, 0.48, 0xb5b0a4, -hw + 0.65, 0.65, zN + 4.8, 0.14);
      b.addStool(-hw + 1.45, zN + 3.0);
    },
  },

  // 29. West Gate Suburb Cottage — market-gardener's cottage with produce baskets, pumpkins & seed shelves
  int_suburb_market_gardener: {
    W: 8.2, D: 7.0, H: 3.35, cam: 12.2,
    slots: [wallSlot(8.2, 7.0, 'N', 1.9, 'larder'), wallSlot(8.2, 7.0, 'E', 1.4, 'workbench'), wallSlot(8.2, 7.0, 'S', -2.3, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.2, D: 7.0, H: 3.35, wallCol: 0xd8dcc4, dadoCol: 0x6f7c54, trimCol: 0x4f3822, floorStyle: 'planks', floorColA: 0x84623e, floorColB: 0x705132, windows: [{ wall: 'N', pos: -1.9, y: 1.95, w: 0.96, h: 0.92, lit: true }] });
      b.addHearth(-0.2, zN + 0.28, 0, { lit: true, wide: 1.45, stoneCol: 0x7a756b, hoodH: 2.85, cauldron: true });
      // Produce baskets filled with pumpkins, cabbages & root crops along West wall
      for (const [pz, col] of [[zN + 2.0, 0xd87424], [zN + 2.85, 0x4f7d3a], [zN + 3.7, 0xa83834], [zN + 4.55, 0xd8a83c]]) {
        b.cyl(0.32, 0.25, 0.36, 9, 0x8c6236, -hw + 0.56, 0.18, pz);
        b.sphere(0.18, col, -hw + 0.56, 0.42, pz, 1.15, 0.85, 1.15, 'matte', 1);
      }
      b.addBed(hw - 0.74, zN + 2.35, 0, { wood: 0x5c3c22, blanket: 0x4f7a3e });
      b.addRug(0, zN + 3.6, 1.9, 1.4, 0x567a44, 0xc8a962);
    },
  },

  // 30. Tenant Farm Ostal — humble whitewashed cob & beaten-earth sharecropper cottage
  int_tenant_farm_ostal: {
    W: 7.8, D: 6.6, H: 3.2, cam: 12.0,
    slots: [wallSlot(7.8, 6.6, 'N', 1.8, 'larder'), wallSlot(7.8, 6.6, 'W', 0.4, 'study_table'), wallSlot(7.8, 6.6, 'S', 2.2, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 7.8, D: 6.6, H: 3.2, wallCol: 0xd8cebc, dadoCol: 0x8e816b, trimCol: 0x583c24, floorStyle: 'earth', floorColA: 0x7a6852, floorColB: 0x8b8274, windows: [{ wall: 'N', pos: -1.8, y: 1.85, w: 0.82, h: 0.82, lit: true }] });
      b.addHearth(-0.2, zN + 0.26, 0, { lit: true, wide: 1.4, stoneCol: 0x7a7368, hoodH: 2.7, cauldron: true });
      b.addBed(hw - 0.72, zN + 2.8, 0, { wood: 0x5c3c22, blanket: 0x8a7456 });
      for (const sz of [zN + 1.2, zN + 1.9]) b.addSack(-hw + 0.58, sz, 0xc2a878, 0.95);
      // Scythe & wooden pitchfork leaning in NE corner
      b.cyl(0.025, 0.025, 1.65, 6, 0x6b4728, hw - 0.25, 0.82, zN + 0.55, 0.14);
      b.box(0.55, 0.05, 0.09, 0x9aa4b0, hw - 0.50, 1.56, zN + 0.62, 0.3, 'metal');
      b.addStool(-0.4, zN + 2.8); b.addStool(0.5, zN + 3.2);
    },
  },

  // 31. West Field Farmhouse — timber cider-orchard & harvest farmhouse
  int_west_field_farmhouse: {
    W: 8.8, D: 7.4, H: 3.45, cam: 12.6,
    slots: [wallSlot(8.8, 7.4, 'N', 2.2, 'larder'), wallSlot(8.8, 7.4, 'E', 0.8, 'study_table'), wallSlot(8.8, 7.4, 'S', -2.5, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.8, D: 7.4, H: 3.45, wallCol: 0xd9c6a4, dadoCol: 0x6e4f32, trimCol: 0x4f341c, floorStyle: 'planks', floorColA: 0x845e3a, floorColB: 0x704e2e, windows: [{ wall: 'N', pos: -2.2, y: 1.98, w: 1.0, h: 0.95, lit: true }] });
      b.addHearth(-0.4, zN + 0.28, 0, { lit: true, wide: 1.6, stoneCol: 0x7b7368, hoodH: 2.95, cauldron: true });
      // Harvest oak trestle table & cider barrels along West wall
      b.addBarrel(-hw + 0.56, zN + 1.6, 0.30, 0.76, 0x6e4524);
      b.addBarrel(-hw + 0.56, zN + 2.45, 0.30, 0.76, 0x6e4524);
      b.addTable(-hw + 1.15, zN + 4.3, 1.35, 1.05, 0, 0x6b4528, (toW) => {
        b.sphere(0.16, 0xc8863c, ...toW(-0.22, 0.86, 0), 1.2, 0.6, 0.9, 'matte', 1);
        b.cyl(0.08, 0.10, 0.22, 8, 0x9e5638, ...toW(0.28, 0.90, -0.1));
      });
      b.addStool(-hw + 1.15, zN + 5.1);
      b.addRug(0.4, zN + 3.8, 2.2, 1.6, 0x8e4c2e, 0xd4a448);
    },
  },

  // 32. Chapelle Notre-Dame-de-Carnesses — austere Romanesque nave, Mengarde Clergue's altar burial slab, priest-hole & oak pews
  int_carnesses_chapel: {
    W: 9.6, D: 9.0, H: 4.15, cam: 14.2,
    slots: [wallSlot(9.6, 9.0, 'E', -2.2, 'shrine_cabinet'), wallSlot(9.6, 9.0, 'N', 2.8, 'lectern'), wallSlot(9.6, 9.0, 'S', -2.8, 'chest_coffer')],
    build(b) {
      const { hw, zN, H } = b.buildShell({ W: 9.6, D: 9.0, H: 4.15, wallCol: 0x9b9588, dadoCol: 0x767166, trimCol: 0x4b3b2c, floorStyle: 'flagstone', floorColA: 0x7e796f, floorColB: 0x6b675e, stoneWall: true, windows: [{ wall: 'N', pos: -2.4, y: 2.35, w: 0.62, h: 1.48, lit: true }, { wall: 'W', pos: -1.8, y: 2.35, w: 0.62, h: 1.38, lit: true }] });
      // Romanesque pilasters framing the sanctuary apse
      for (const sx of [-1, 1]) {
        b.box(0.26, H - 0.05, 0.30, 0x837e72, sx * (hw - 0.19), (H - 0.01) / 2, zN + 2.1);
        b.box(0.26, H - 0.05, 0.30, 0x837e72, sx * (hw - 0.19), (H - 0.01) / 2, zN + 4.7);
      }
      // Raised sanctuary stone dais + dressed limestone altar with linen altar cloth, gilt cross & beeswax tapers
      b.box(3.8, 0.156, 1.55, 0x7a756b, -0.2, 0.082, zN + 0.90);
      b.box(2.15, 0.92, 0.86, 0xaba598, -0.2, 0.62, zN + 0.78);
      b.box(2.22, 0.05, 0.92, 0xede5d4, -0.2, 1.11, zN + 0.78);
      // Gilt Occitan cross & twin beeswax tapers on altar
      b.box(0.06, 0.56, 0.06, 0xd4a438, -0.2, 1.43, zN + 0.66, 0, 'metal');
      b.box(0.32, 0.06, 0.06, 0xd4a438, -0.2, 1.52, zN + 0.66, 0, 'metal');
      for (const tx of [-0.95, 0.55]) {
        b.cyl(0.04, 0.055, 0.24, 8, 0xd4a438, tx, 1.26, zN + 0.76, 0, 0, 0, 'metal');
        b.cyl(0.025, 0.028, 0.26, 8, 0xf5ecd4, tx, 1.51, zN + 0.76);
        b.sphere(0.036, 0xffd27a, tx, 1.67, zN + 0.76, 1, 1.4, 1, 'emissive', 0);
      }
      // Mengarde Clergue's inscribed slate altar burial slab (strictly >= 16mm above flagstones, walkable!)
      b.box(1.18, 0.020, 1.82, 0x454950, -0.2, 0.026, zN + 2.75);
      b.box(0.94, 0.016, 1.56, 0x626770, -0.2, 0.046, zN + 2.75);
      // Secret NE priest-hole timber partition & velvet tapestry beside the altar
      b.addBanner(hw - 0.14, 2.25, zN + 1.25, -Math.PI / 2, 0x6b242c, 0xd4a438, 0.92, 1.65);
      // Two sittable Romanesque oak prayer pews on the West nave (local x=-2.35, z=0.35 & z=1.65 => world x=4.65, z=7.35 & z=8.65)
      for (const pz of [0.35, 1.65]) {
        b.box(2.1, 0.07, 0.42, 0x6b4528, -2.35, 0.46, pz);
        b.box(2.1, 0.44, 0.07, 0x5c3a20, -2.35, 0.72, pz + 0.18);
        for (const lx of [-3.25, -1.45]) b.box(0.10, 0.46, 0.44, 0x4c2f19, lx, 0.23, pz);
      }
      // Carved stone holy-water stoup near south entrance east jamb
      b.cyl(0.24, 0.16, 0.78, 10, 0x8a8478, 2.15, 0.39, 3.15);
      b.cyl(0.20, 0.20, 0.03, 10, 0x64a8c8, 2.15, 0.80, 3.15, 0, 0, 0, 'water');
      b.addSconce(-hw + 0.14, 2.25, zN + 3.4); b.addSconce(hw - 0.14, 2.25, zN + 3.4);
    },
  },

  // 33. Grazide Lizier's Ostal (Montaillou) — terraced sunlit limewash cottage with spinning wheel & alpine herbs
  int_montaillou_lizier_ostal: {
    W: 8.6, D: 7.4, H: 3.4, cam: 12.6,
    slots: [wallSlot(8.6, 7.4, 'N', 2.0, 'larder'), wallSlot(8.6, 7.4, 'E', 0.6, 'study_table'), wallSlot(8.6, 7.4, 'S', -2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.6, D: 7.4, H: 3.4, wallCol: 0xe6dac4, dadoCol: 0x8a6d52, trimCol: 0x543822, floorStyle: 'planks', floorColA: 0x8d6741, floorColB: 0x795634, windows: [{ wall: 'N', pos: 2.0, y: 1.98, w: 1.0, h: 0.94, lit: true }] });
      b.addHearth(-0.5, zN + 0.28, 0, { lit: true, wide: 1.55, stoneCol: 0x82796e, hoodH: 2.9, cauldron: true });
      b.addBed(-hw + 0.78, zN + 2.0, 0, { wood: 0x5c3c22, blanket: 0x9c4838 });
      // Wooden spinning wheel & flax basket on West mid-wall
      b.box(0.42, 0.08, 0.86, 0x6b4528, -hw + 0.85, 0.44, zN + 4.4);
      b.torus(0.32, 0.032, 0x54341c, -hw + 0.85, 0.84, zN + 4.15, 0, Math.PI / 2, 0);
      b.cyl(0.24, 0.18, 0.34, 9, 0x8a6236, -hw + 0.72, 0.17, zN + 5.25);
      b.sphere(0.22, 0xe8ddc8, -hw + 0.72, 0.40, zN + 5.25, 1, 0.7, 1, 'matte', 1);
      b.addRug(0.2, zN + 3.9, 2.2, 1.5, 0x9c4838, 0xd8b468);
      b.addStool(0.6, zN + 2.8);
    },
  },

  // 34. Guillaume Fort's Ostal (Montaillou) — stone Cathar foganha gathering house with secret solier floor hatch
  int_montaillou_fort_ostal: {
    W: 8.6, D: 7.4, H: 3.4, cam: 12.6,
    slots: [wallSlot(8.6, 7.4, 'N', -2.0, 'study_table'), wallSlot(8.6, 7.4, 'E', -0.5, 'workbench'), wallSlot(8.6, 7.4, 'S', 2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.6, D: 7.4, H: 3.4, wallCol: 0xc8c0b0, dadoCol: 0x6f685c, trimCol: 0x4b321d, floorStyle: 'planks', floorColA: 0x7a5634, floorColB: 0x664628, stoneWall: true, windows: [{ wall: 'N', pos: 2.0, y: 1.98, w: 0.96, h: 0.92, lit: true }] });
      b.addHearth(0.1, zN + 0.28, 0, { lit: true, wide: 1.65, stoneCol: 0x756f66, hoodH: 2.9, cauldron: true });
      // Secret raised solier cellar trapdoor ring near West wall (y in [0.008, 0.026])
      b.box(1.15, 0.018, 1.15, 0x563920, -hw + 1.15, 0.017, zN + 2.9);
      b.torus(0.08, 0.018, 0x353942, -hw + 1.15, 0.044, zN + 3.25, Math.PI / 2, 0, 0, 'metal');
      // Cathar foganha fellowship bench & stools around hearth
      b.box(1.75, 0.07, 0.40, 0x6b4528, 0.1, 0.44, zN + 2.55);
      for (const lx of [-0.62, 0.82]) b.box(0.09, 0.44, 0.38, 0x4d3019, lx, 0.22, zN + 2.55);
      b.addSack(-hw + 0.62, zN + 4.8, 0xc4aa78, 1.0);
      b.addBarrel(-hw + 0.62, zN + 5.6, 0.28, 0.72, 0x634022);
      b.addRug(0.1, zN + 4.1, 2.2, 1.4, 0x485c44, 0xc8a962);
    },
  },

  // 35. Prades Tavernier's Weaver Ostal (Prades d'Aillou) — upright Cathar weaver loom & walnut dye tub
  int_prades_tavernier_loom: {
    W: 8.8, D: 7.6, H: 3.45, cam: 12.8,
    slots: [wallSlot(8.8, 7.6, 'N', 2.1, 'bookshelf'), wallSlot(8.8, 7.6, 'E', 0.8, 'workbench'), wallSlot(8.8, 7.6, 'S', -2.5, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.8, D: 7.6, H: 3.45, wallCol: 0xd8d0be, dadoCol: 0x6d6458, trimCol: 0x4b331e, floorStyle: 'planks', floorColA: 0x825e3b, floorColB: 0x6e4e30, stoneWall: true, windows: [{ wall: 'N', pos: -2.1, y: 2.0, w: 1.0, h: 0.94, lit: true }] });
      b.addHearth(-0.3, zN + 0.28, 0, { lit: true, wide: 1.55, stoneCol: 0x767067, hoodH: 2.95, cauldron: true });
      // Upright vertical tapestry loom against West wall
      for (const lz of [zN + 2.0, zN + 4.1]) b.box(0.12, 2.35, 0.12, 0x52341b, -hw + 0.56, 1.175, lz);
      b.box(0.14, 0.12, 2.24, 0x6b4528, -hw + 0.56, 2.32, zN + 3.05);
      b.box(0.05, 1.65, 1.92, 0x2f4d6c, -hw + 0.56, 1.32, zN + 3.05);
      b.box(0.07, 0.42, 1.94, 0xd4a438, -hw + 0.58, 1.48, zN + 3.05);
      // Indigo dye vat & wool sacks (water cleanly inside tub rim & 22mm above top)
      b.cyl(0.40, 0.36, 0.56, 12, 0x5c3c22, -hw + 0.72, 0.28, zN + 5.15);
      b.cyl(0.33, 0.33, 0.036, 12, 0x244684, -hw + 0.72, 0.598, zN + 5.15, 0, 0, 0, 'water');
      b.addRug(0.2, zN + 4.0, 2.2, 1.6, 0x2f4d6c, 0xd4a438);
      b.addStool(-hw + 1.35, zN + 3.05);
    },
  },

  // 36. Maury Kin Transhumance Ostal (Prades d'Aillou) — Pyrenean shepherd kin house with salt tubs & flock tallies
  int_prades_maury_kin: {
    W: 8.4, D: 7.2, H: 3.35, cam: 12.4,
    slots: [wallSlot(8.4, 7.2, 'N', 2.0, 'larder'), wallSlot(8.4, 7.2, 'W', 0.6, 'study_table'), wallSlot(8.4, 7.2, 'S', 2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.4, D: 7.2, H: 3.35, wallCol: 0xcdc4b2, dadoCol: 0x766c5c, trimCol: 0x523720, floorStyle: 'flagstone', floorColA: 0x78736a, floorColB: 0x646058, stoneWall: true, windows: [{ wall: 'N', pos: -2.0, y: 1.95, w: 0.96, h: 0.92, lit: true }] });
      b.addHearth(-0.3, zN + 0.28, 0, { lit: true, wide: 1.55, stoneCol: 0x706c64, hoodH: 2.85, cauldron: true });
      b.addBed(hw - 0.74, zN + 2.8, 0, { wood: 0x52341b, blanket: 0x7e5a38 });
      // Shearing table & salt-block tubs on East south corner
      b.addCrate(hw - 0.68, zN + 4.7, 0.74, 0.56, 0.64, 0.05, 0x78502e);
      b.addSack(-hw + 0.65, zN + 1.5, 0xe2d8c4, 1.05);
      b.addBarrel(-hw + 0.65, zN + 2.35, 0.28, 0.70, 0x694324);
      b.addRug(0, zN + 3.6, 2.0, 1.4, 0xc8b48e, 0x7c5c3c);
      b.addStool(0.4, zN + 2.4);
    },
  },

  // 37. Comus High-Meadow Borde (Comus Pastures) — alpine timber-and-slate shepherd shelter with drying herbs
  int_comus_shepherd_borde: {
    W: 8.0, D: 6.8, H: 3.25, cam: 12.2,
    slots: [wallSlot(8.0, 6.8, 'N', 1.9, 'larder'), wallSlot(8.0, 6.8, 'E', 0.6, 'alchemy_table'), wallSlot(8.0, 6.8, 'S', -2.2, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.0, D: 6.8, H: 3.25, wallCol: 0x726d64, dadoCol: 0x58534c, trimCol: 0x45301c, floorStyle: 'flagstone', floorColA: 0x68655e, floorColB: 0x57544e, stoneWall: true, windows: [{ wall: 'N', pos: -2.0, y: 1.92, w: 0.90, h: 0.88, lit: true }] });
      b.addHearth(-0.5, zN + 0.28, 0, { lit: true, wide: 1.48, stoneCol: 0x646058, hoodH: 2.75, cauldron: true });
      // Drying alpine gentian & mountain rue herb bundles + copper milk pails along West wall
      b.addWallRack(-hw + 0.24, zN + 2.5, Math.PI / 2, 2.2, 1.68, 3, 0x52341b, (k, sy, toW) => {
        for (const lx of [-0.68, 0, 0.68]) {
          b.sphere(0.14, k === 1 ? 0xd4a438 : 0x487a44, ...toW(lx, sy + 0.14, 0), 1.1, 0.8, 0.9, 'matte', 1);
        }
      });
      b.cyl(0.20, 0.16, 0.36, 10, 0xb86d3b, -hw + 0.72, 0.18, zN + 4.4, 0, 0, 0, 'metal');
      b.cyl(0.20, 0.16, 0.36, 10, 0xb86d3b, -hw + 0.72, 0.18, zN + 5.05, 0, 0, 0, 'metal');
      b.addRug(0, zN + 3.5, 1.9, 1.3, 0x567248, 0xb89c68);
    },
  },

  // 38. Col de Camurac Frontier Post (Camurac Frontier) — royal/Foix border garrison & Inquisition checkpoint
  int_camurac_frontier_post: {
    W: 9.0, D: 7.6, H: 3.55, cam: 13.0,
    slots: [wallSlot(9.0, 7.6, 'N', 2.2, 'study_table'), wallSlot(9.0, 7.6, 'W', 0.8, 'bookshelf'), wallSlot(9.0, 7.6, 'S', 2.6, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 9.0, D: 7.6, H: 3.55, wallCol: 0x8a8b8e, dadoCol: 0x62656a, trimCol: 0x433020, floorStyle: 'flagstone', floorColA: 0x76787c, floorColB: 0x626468, stoneWall: true, windows: [{ wall: 'N', pos: -2.2, y: 2.02, w: 0.92, h: 1.0, lit: true }] });
      b.addHearth(-0.4, zN + 0.28, 0, { lit: true, wide: 1.6, stoneCol: 0x6e7074, hoodH: 3.05, cauldron: false });
      b.addBanner(-2.1, 2.25, zN + 0.13, 0, 0x9e1f24, 0xe2b13c, 0.80, 1.55);
      b.addBanner(hw - 0.13, 2.25, zN + 2.2, -Math.PI / 2, 0x224278, 0xe2b13c, 0.80, 1.55);
      b.addWeaponStand(hw - 0.48, zN + 4.0, -Math.PI / 2);
      b.addArmorMannequin(hw - 0.82, zN + 1.15, -0.4, 0x9e1f24);
      b.addBed(-hw + 0.78, zN + 1.75, 0, { wood: 0x4c2f1a, blanket: 0x7c2628 });
      b.addRug(0.2, zN + 4.0, 2.4, 1.6, 0x7c2628, 0xd4a438);
      b.addSconce(-hw + 0.14, 2.15, zN + 3.2); b.addSconce(hw - 0.14, 2.15, zN + 3.2);
    },
  },

  // 39. Authié Brothers' Former Notary House (Ax-les-Thermes) — walnut notarial archive & secret Cathar ledger room
  int_ax_authie_notary: {
    W: 9.4, D: 8.0, H: 3.65, cam: 13.4,
    slots: [wallSlot(9.4, 8.0, 'N', -2.2, 'bookshelf'), wallSlot(9.4, 8.0, 'E', -0.4, 'study_table'), wallSlot(9.4, 8.0, 'S', 2.8, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 9.4, D: 8.0, H: 3.65, wallCol: 0xe6dac2, dadoCol: 0x543824, trimCol: 0x3e2616, floorStyle: 'herringbone', floorColA: 0x7d5532, floorColB: 0x674325, windows: [{ wall: 'N', pos: 2.3, y: 2.08, w: 1.12, h: 1.12, lit: true }] });
      b.addHearth(0.2, zN + 0.28, 0, { lit: true, wide: 1.65, stoneCol: 0x867e70, hoodH: 3.15, cauldron: false });
      // Notarial deed pigeonholes along West wall + scholar's reading table
      b.addWallRack(-hw + 0.24, zN + 3.2, Math.PI / 2, 2.4, 1.75, 4, 0x4a2e18, (_k, sy, toW) => {
        for (const lx of [-0.75, -0.25, 0.25, 0.75]) b.cyl(0.048, 0.048, 0.28, 7, 0xefe3c8, ...toW(lx, sy + 0.05, 0), Math.PI / 2);
      });
      b.addRug(0, zN + 4.2, 3.0, 2.2, 0x2a486e, 0xd4a438);
      b.addTable(0, zN + 4.2, 1.9, 0.96, 0, 0x4e301c, (toW) => {
        b.box(0.56, 0.036, 0.40, 0xf0e4ca, ...toW(-0.25, 0.822, 0));
        b.cyl(0.05, 0.06, 0.14, 8, 0xc99c3c, ...toW(0.45, 0.87, -0.14), 0, 0, 0, 'metal');
      });
      b.addStool(0, zN + 5.05);
      b.addSconce(-hw + 0.14, 2.2, zN + 1.4); b.addSconce(hw - 0.14, 2.2, zN + 1.4);
    },
  },

  // 40. Bassin des Ladres Thermal Bathhouse (Ax-les-Thermes) — Romanesque sulfur-spring pool with raised stone curb
  int_ax_thermal_bathhouse: {
    W: 9.6, D: 8.2, H: 3.7, cam: 13.6,
    slots: [wallSlot(9.6, 8.2, 'W', -1.6, 'larder'), wallSlot(9.6, 8.2, 'E', -1.6, 'alchemy_table'), wallSlot(9.6, 8.2, 'S', 2.8, 'chest_coffer')],
    build(b) {
      const { hw, zN, H } = b.buildShell({ W: 9.6, D: 8.2, H: 3.7, wallCol: 0x9c988e, dadoCol: 0x6f7578, trimCol: 0x4b4740, floorStyle: 'checker', floorColA: 0x9b968a, floorColB: 0x76746c, stoneWall: true, windows: [{ wall: 'N', pos: -2.4, y: 2.15, w: 0.86, h: 1.15, lit: true }, { wall: 'N', pos: 2.4, y: 2.15, w: 0.86, h: 1.15, lit: true }] });
      // Central raised stone coping curb surrounding steaming turquoise thermal spring water (strictly >= 24mm separation)
      const pz = zN + 3.6;
      b.box(3.4, 0.36, 0.28, 0x8a867c, 0, 0.18, pz - 1.16);
      b.box(3.4, 0.36, 0.28, 0x8a867c, 0, 0.18, pz + 1.16);
      b.box(0.28, 0.36, 2.02, 0x8a867c, -1.56, 0.18, pz);
      b.box(0.28, 0.36, 2.02, 0x8a867c, 1.56, 0.18, pz);
      b.box(2.82, 0.04, 2.02, 0x3ac6cc, 0, 0.26, pz, 0, 'water');
      // Brass sulfur-spring lion-spout fountain head on north curb + warming braziers
      b.box(0.56, 0.72, 0.38, 0x7e7a70, 0, 0.72, pz - 1.18);
      b.cyl(0.06, 0.08, 0.26, 8, 0xd4a438, 0, 0.76, pz - 0.94, Math.PI / 2, 0, 0, 'metal');
      for (const bx of [-hw + 0.82, hw - 0.82]) {
        b.cyl(0.32, 0.22, 0.56, 8, 0x353942, bx, 0.28, zN + 1.0, 0, 0, 0, 'metal');
        b.sphere(0.20, 0xff9238, bx, 0.62, zN + 1.0, 1.1, 0.6, 1.1, 'emissive', 0);
      }
      // Linen towel benches along rear corners
      b.box(0.46, 0.44, 1.65, 0x6b4528, -hw + 0.52, 0.22, zN + 5.2);
      b.box(0.38, 0.06, 0.56, 0xf2ead8, -hw + 0.52, 0.48, zN + 5.2);
      b.addSconce(-1.8, 2.25, zN + 0.14); b.addSconce(1.8, 2.25, zN + 0.14);
      for (const sx of [-1, 1]) b.box(0.24, H - 0.05, 0.26, 0x7e7a70, sx * (hw - 0.18), (H - 0.01) / 2, zN + 3.6);
    },
  },

  // 41. Pog de Montségur Pilgrim Hermitage (Montségur Crag) — austere limestone mountain cell & 1244 memorial stele
  int_montsegur_hermitage: {
    W: 8.4, D: 7.4, H: 3.5, cam: 12.6,
    slots: [wallSlot(8.4, 7.4, 'N', 0, 'lectern'), wallSlot(8.4, 7.4, 'W', -0.4, 'shrine_cabinet'), wallSlot(8.4, 7.4, 'S', 2.4, 'chest_coffer')],
    build(b) {
      const { hw, zN } = b.buildShell({ W: 8.4, D: 7.4, H: 3.5, wallCol: 0x8b8982, dadoCol: 0x66655f, trimCol: 0x453b30, floorStyle: 'flagstone', floorColA: 0x74726b, floorColB: 0x626059, stoneWall: true, windows: [{ wall: 'N', pos: -2.1, y: 2.05, w: 0.65, h: 1.25, lit: true }, { wall: 'N', pos: 2.1, y: 2.05, w: 0.65, h: 1.25, lit: true }] });
      // Stone memorial stele to the 1244 Prat dels Cremats martyrs on East wall
      b.box(0.42, 1.75, 0.92, 0x9c9990, hw - 0.42, 0.875, zN + 2.4);
      b.box(0.08, 0.46, 0.08, 0xd8d2c4, hw - 0.66, 1.18, zN + 2.4);
      b.box(0.08, 0.08, 0.36, 0xd8d2c4, hw - 0.66, 1.24, zN + 2.4);
      // Simple straw pallet of a Bon Homme hermit & stone hearth bowl
      b.addBed(hw - 0.78, zN + 5.0, 0, { wood: 0x4f3520, blanket: 0x3b4858 });
      b.cyl(0.38, 0.28, 0.44, 10, 0x5c5a54, -hw + 1.05, 0.22, zN + 1.25);
      b.sphere(0.22, 0xffa842, -hw + 1.05, 0.50, zN + 1.25, 1.1, 0.65, 1.1, 'emissive', 0);
      b.addRug(0, zN + 3.6, 1.8, 1.8, 0x364456, 0xc8b272);
      b.addSconce(-1.4, 2.15, zN + 0.14); b.addSconce(1.4, 2.15, zN + 0.14);
    },
  },
};

// Wall-flush verified slots for the 16 existing unique int_*.glb models (inner walls: W=2.55, E=11.45, N=3.10, S=10.85)
const EXISTING_SLOTS = {
  int_parish_rectory: [[4.15, 3.70, 0, 'bookshelf'], [8.75, 5.15, -0.35, 'lectern'], [4.55, 10.48, 3.14, 'chest_coffer']],
  int_golden_fleece_tavern: [[4.50, 10.42, 3.14, 'study_table'], [9.35, 10.48, 3.14, 'chest_coffer'], [3.35, 10.48, 3.14, 'chest_coffer']],
  int_blacksmith_smithy: [[4.55, 10.42, 3.14, 'workbench'], [8.55, 10.42, 3.14, 'study_table'], [3.15, 10.48, 3.14, 'chest_coffer']],
  int_valfoix_apothecary: [[10.75, 4.65, -1.57, 'bookshelf'], [4.85, 10.42, 3.14, 'study_table'], [9.30, 10.48, 3.14, 'chest_coffer']],
  int_tribunal_courthouse: [[4.75, 10.42, 3.14, 'study_table'], [8.85, 5.85, -0.35, 'lectern'], [9.05, 10.48, 3.14, 'chest_coffer']],
  int_watch_barracks_toll: [[4.75, 10.42, 3.14, 'study_table'], [10.10, 10.48, 3.14, 'chest_coffer'], [3.45, 10.48, 3.14, 'chest_coffer']],
  int_woodcutter_forester: [[4.80, 10.42, 3.14, 'study_table'], [11.04, 7.80, -1.57, 'workbench'], [9.00, 10.48, 3.14, 'chest_coffer']],
  int_shepherd_ostal: [[4.80, 10.42, 3.14, 'study_table'], [3.45, 10.48, 3.14, 'chest_coffer'], [9.00, 10.48, 3.14, 'chest_coffer']],
  int_farmhouse_kitchen: [[4.95, 10.42, 3.14, 'study_table'], [9.00, 10.48, 3.14, 'chest_coffer'], [9.95, 7.80, -1.57, 'chest_coffer']],
  int_watermill_interior: [[5.10, 10.42, 3.14, 'study_table'], [3.55, 10.48, 3.14, 'chest_coffer'], [9.15, 10.42, 3.14, 'workbench']],
  int_river_sanctum: [[5.25, 5.15, 0.35, 'lectern'], [8.75, 5.15, -0.35, 'lectern'], [8.95, 10.48, 3.14, 'chest_coffer']],
  int_herbalist_ostal: [[2.84, 4.75, 1.57, 'bookshelf'], [4.95, 10.42, 3.14, 'study_table'], [9.65, 10.48, 3.14, 'chest_coffer']],
  int_merchant_guildhall: [[8.35, 4.10, 0, 'bookshelf'], [4.90, 10.42, 3.14, 'study_table'], [9.15, 10.48, 3.14, 'chest_coffer']],
  int_village_bakery: [[4.95, 10.42, 3.14, 'study_table'], [9.15, 10.48, 3.14, 'chest_coffer'], [10.20, 5.05, -1.57, 'workbench']],
  int_weaver_silk_house: [[4.95, 10.42, 3.14, 'study_table'], [9.10, 10.48, 3.14, 'chest_coffer'], [4.35, 7.60, 1.57, 'workbench']],
  int_peasant_ostal: [[4.75, 10.42, 3.14, 'study_table'], [9.75, 10.48, 3.14, 'chest_coffer'], [3.35, 10.48, 3.14, 'chest_coffer']],
};

async function loadDraco() {
  const ctx = { console, Math, Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, ArrayBuffer, DataView, WebAssembly, Promise, process, Buffer, require, __dirname: path.dirname(DRACO_JS) };
  vm.runInNewContext(fs.readFileSync(DRACO_JS, 'utf8'), ctx);
  return ctx.DracoDecoderModule({});
}

function decodeGlbTriangles(dm, filePath) {
  const buf = fs.readFileSync(filePath), jLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8')), bin = buf.subarray(20 + jLen + 8);
  const tris = [];
  for (const m of gltf.meshes || []) for (const p of m.primitives) {
    const ext = p.extensions?.KHR_draco_mesh_compression;
    if (!ext) {
      const pa = gltf.accessors[p.attributes.POSITION], pbv = gltf.bufferViews[pa.bufferView], poff = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
      const pos = new Float32Array(pa.count * 3);
      for (let i = 0; i < pos.length; i++) pos[i] = bin.readFloatLE(poff + i * 4);
      const ia = gltf.accessors[p.indices], ibv = gltf.bufferViews[ia.bufferView], ioff = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
      for (let t = 0; t < ia.count; t += 3) {
        const a = (ia.componentType === 5123 ? bin.readUInt16LE(ioff + t * 2) : bin.readUInt32LE(ioff + t * 4)) * 3;
        const b = (ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 1) * 2) : bin.readUInt32LE(ioff + (t + 1) * 4)) * 3;
        const c = (ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 2) * 2) : bin.readUInt32LE(ioff + (t + 2) * 4)) * 3;
        tris.push([pos[a] + 7, pos[a + 1], pos[a + 2] + 7, pos[b] + 7, pos[b + 1], pos[b + 2] + 7, pos[c] + 7, pos[c + 1], pos[c + 2] + 7]);
      }
    } else {
      const bv = gltf.bufferViews[ext.bufferView], sl = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
      const dec = new dm.Decoder(), db = new dm.DecoderBuffer(), dg = new dm.Mesh();
      db.Init(new Int8Array(sl.buffer, sl.byteOffset, sl.byteLength), sl.byteLength);
      dec.DecodeBufferToMesh(db, dg);
      const pa = dec.GetAttributeByUniqueId(dg, ext.attributes.POSITION), n = dg.num_points(), nf = dg.num_faces();
      const df = new dm.DracoFloat32Array(), ia = new dm.DracoInt32Array();
      dec.GetAttributeFloatForAllPoints(dg, pa, df);
      const pos = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) pos[i] = df.GetValue(i);
      for (let t = 0; t < nf; t++) {
        dec.GetFaceFromMesh(dg, t, ia);
        const a = ia.GetValue(0) * 3, b = ia.GetValue(1) * 3, c = ia.GetValue(2) * 3;
        tris.push([pos[a] + 7, pos[a + 1], pos[a + 2] + 7, pos[b] + 7, pos[b + 1], pos[b + 2] + 7, pos[c] + 7, pos[c + 1], pos[c + 2] + 7]);
      }
      dm.destroy(ia); dm.destroy(df); dm.destroy(dg); dm.destroy(db); dm.destroy(dec);
    }
  }
  return tris;
}

function computeWalkRowsAndAudit(tris, W, D, slots) {
  const xMin = 7 - W / 2 + 0.42, xMax = 7 + W / 2 - 0.42, zMin = 11.0 - D + 0.42, zMax = 10.65;
  // Build 0.25m horizontal obstacle samples for walkability (y in [0.14, 1.85]) and low fixtures (y in [0.14, 0.96])
  const occ = new Set(), occLow = new Set();
  for (const t of tris) {
    const mnY = Math.min(t[1], t[4], t[7]), mxY = Math.max(t[1], t[4], t[7]);
    if (mxY < 0.14 || mnY > 1.85) continue;
    for (let u = 0; u <= 6; u++) for (let v = 0; v <= 6 - u; v++) {
      const w = 6 - u - v;
      const x = (t[0] * u + t[3] * v + t[6] * w) / 6;
      const y = (t[1] * u + t[4] * v + t[7] * w) / 6;
      const z = (t[2] * u + t[5] * v + t[8] * w) / 6;
      const key = `${Math.round(x * 4)},${Math.round(z * 4)}`;
      if (y >= 0.14 && y <= 1.85) occ.add(key);
      if (y >= 0.14 && y <= 0.96) occLow.add(key);
    }
  }
  const tileClear = (tx, tz) => {
    if (tx < xMin || tx > xMax || tz < zMin || tz > zMax) return false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (occ.has(`${tx * 4 + dx},${tz * 4 + dz}`)) return false;
    }
    return true;
  };
  // Flood-fill walkable integer tiles from (7, 10)
  const rawOpen = new Set();
  for (let z = 2; z <= 10; z++) for (let x = 2; x <= 12; x++) if (tileClear(x, z)) rawOpen.add(`${x},${z}`);
  rawOpen.add('7,10'); rawOpen.add('7,9');
  // Remove fixture tiles from walkability for reachability check
  const fixBlocked = new Set();
  for (const [fx, fz] of slots) fixBlocked.add(`${Math.round(fx)},${Math.round(fz)}`);
  const reach = new Set(['7,10']), q = [[7, 10]];
  for (let h = 0; h < q.length; h++) {
    const [cx, cz] = q[h];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, nz = cz + dz, k = `${nx},${nz}`;
      if (!reach.has(k) && rawOpen.has(k) && !fixBlocked.has(k)) { reach.add(k); q.push([nx, nz]); }
    }
  }
  // Encode rows z = 2..11 (10 integers, bit x = walkable at (x, z))
  const rows = [];
  for (let z = 2; z <= 11; z++) {
    let mask = 0;
    for (let x = 1; x <= 12; x++) if (rawOpen.has(`${x},${z}`)) mask |= (1 << x);
    if (z === 11) mask |= (1 << 6) | (1 << 7) | (1 << 8);
    rows.push(mask);
  }
  // Verify every slot has a reachable approach tile <= 2.25m & no 3D overlap with baked furniture
  const issues = [];
  const halfSize = { bookshelf: [0.58, 0.19], larder: [0.56, 0.20], shrine_cabinet: [0.52, 0.21], alchemy_table: [0.58, 0.31], study_table: [0.58, 0.32], workbench: [0.59, 0.31], chest_coffer: [0.44, 0.26], lectern: [0.27, 0.24] };
  const isTall = new Set(['bookshelf', 'larder', 'shrine_cabinet', 'lectern']);
  slots.forEach(([fx, fz, fyaw, style], si) => {
    let hasApp = false;
    for (const k of reach) { const [rx, rz] = k.split(',').map(Number); if (Math.hypot(rx - fx, rz - fz) <= 2.25) { hasApp = true; break; } }
    if (!hasApp) issues.push(`slot${si}(${style}@${fx},${fz}) UNREACHABLE`);
    // Check interior core of fixture OBB against baked geometry at matching height band
    const [hx, hz] = halfSize[style] ?? [0.45, 0.26], c = Math.cos(fyaw), s = Math.sin(fyaw);
    const grid = isTall.has(style) ? occ : occLow;
    let hits = 0;
    for (let lx = -hx + 0.14; lx <= hx - 0.14; lx += 0.22) {
      for (let lz = -hz + 0.18; lz <= hz - 0.08; lz += 0.22) {
        const wx = fx + lx * c + lz * s, wz = fz - lx * s + lz * c;
        if (grid.has(`${Math.round(wx * 4)},${Math.round(wz * 4)}`)) hits++;
      }
    }
    if (hits > 1) issues.push(`slot${si}(${style}@${fx},${fz}) overlaps baked mesh (${hits} samples)`);
  });
  return { rows, openCount: reach.size, issues };
}

// ---------------------------------------------------------------------------
// Main: Generate 31 New GLBs + Audit All 47 Interior GLBs
// ---------------------------------------------------------------------------
console.log(`=== Building ${Object.keys(NEW_INTERIORS).length} Purpose-Built Unique Interior GLBs ===`);
let newTotalKb = 0;
for (const [name, spec] of Object.entries(NEW_INTERIORS)) {
  const b = new RoomBuilder();
  spec.build(b);
  const outPath = path.join(MODELS_DIR, `${name}.glb`);
  const tris = b.writeGlb(outPath);
  const kb = fs.statSync(outPath).size / 1024;
  newTotalKb += kb;
  console.log(`  [BUILT] ${name.padEnd(32)} ${spec.W}×${spec.D}m | ${String(tris).padStart(4)} tris | ${kb.toFixed(1)} KB`);
}
console.log(`Built ${Object.keys(NEW_INTERIORS).length} new interior GLBs (${(newTotalKb / 1024).toFixed(2)} MB total).\n`);

console.log(`=== Auditing All ${Object.keys(EXISTING_SLOTS).length + Object.keys(NEW_INTERIORS).length} Interior GLBs (Walkability + Wall-Flush Fixtures) ===`);
const dm = await loadDraco();
const auditReport = {};
let totalIssues = 0;
const allNames = [...Object.keys(EXISTING_SLOTS), ...Object.keys(NEW_INTERIORS)].sort();
for (const name of allNames) {
  const isNew = Boolean(NEW_INTERIORS[name]);
  const W = isNew ? NEW_INTERIORS[name].W : 9.1, D = isNew ? NEW_INTERIORS[name].D : 7.9;
  const cam = isNew ? NEW_INTERIORS[name].cam : 13.4;
  const slots = isNew ? NEW_INTERIORS[name].slots : EXISTING_SLOTS[name];
  const tris = decodeGlbTriangles(dm, path.join(MODELS_DIR, `${name}.glb`));
  const res = computeWalkRowsAndAudit(tris, W, D, slots);
  auditReport[name] = { W, D, cam, rows: res.rows, slots, openCount: res.openCount, issues: res.issues };
  if (res.issues.length > 0) { totalIssues += res.issues.length; console.log(`  [WARN] ${name}: ${res.issues.join(' | ')}`); }
  else console.log(`  [OK]   ${name.padEnd(32)} openTiles=${String(res.openCount).padStart(2)} slots=${slots.map((s) => `${s[3]}@${s[0]},${s[1]}`).join(' ; ')}`);
}
const reportPath = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd/scratch/interior_audit.json';
fs.writeFileSync(reportPath, JSON.stringify(auditReport, null, 2));
console.log(`\nAudit complete: ${allNames.length} interiors checked, ${totalIssues} issues. Report -> ${reportPath}`);

// Coplanar Z-fighting self-audit across all 31 newly generated interior GLBs (sep < 12mm, ny >= -0.3)
function tri2DOverlapArea(ax0, ay0, ax1, ay1, ax2, ay2, bx0, by0, bx1, by1, bx2, by2) {
  let poly = [[ax0, ay0], [ax1, ay1], [ax2, ay2]];
  const areaA = 0.5 * ((ax1 - ax0) * (ay2 - ay0) - (ax2 - ax0) * (ay1 - ay0));
  if (Math.abs(areaA) < 1e-6) return 0; if (areaA < 0) poly.reverse();
  let clip = [[bx0, by0], [bx1, by1], [bx2, by2]];
  const areaB = 0.5 * ((bx1 - bx0) * (by2 - by0) - (bx2 - bx0) * (by1 - by0));
  if (Math.abs(areaB) < 1e-6) return 0; if (areaB < 0) clip.reverse();
  for (let e = 0; e < 3; e++) {
    const p1 = clip[e], p2 = clip[(e + 1) % 3], ex = p2[0] - p1[0], ey = p2[1] - p1[1], next = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
      const dCur = ex * (cur[1] - p1[1]) - ey * (cur[0] - p1[0]), dPrev = ex * (prev[1] - p1[1]) - ey * (prev[0] - p1[0]);
      if (dCur >= -1e-6) {
        if (dPrev < -1e-6) { const t = dPrev / (dPrev - dCur); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]); }
        next.push(cur);
      } else if (dPrev >= -1e-6) {
        const t = dPrev / (dPrev - dCur); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
    }
    poly = next; if (poly.length < 3) return 0;
  }
  let a = 0;
  for (let i = 1; i + 1 < poly.length; i++) a += 0.5 * Math.abs((poly[i][0] - poly[0][0]) * (poly[i + 1][1] - poly[0][1]) - (poly[i + 1][0] - poly[0][0]) * (poly[i][1] - poly[0][1]));
  return a;
}
console.log(`\n=== Coplanar Z-Fighting Self-Audit (${Object.keys(NEW_INTERIORS).length} New Interiors, sep < 12mm, ny >= -0.3) ===`);
let totalCoplanarPairs = 0;
for (const name of Object.keys(NEW_INTERIORS).sort()) {
  const buf = fs.readFileSync(path.join(MODELS_DIR, `${name}.glb`)), jLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8')), bin = buf.subarray(20 + jLen + 8);
  const tris = [];
  for (const m of gltf.meshes || []) for (const p of m.primitives) {
    const mName = gltf.materials?.[p.material]?.name || 'm';
    const pa = gltf.accessors[p.attributes.POSITION], pbv = gltf.bufferViews[pa.bufferView], poff = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
    const ca = gltf.accessors[p.attributes.COLOR_0], cbv = gltf.bufferViews[ca.bufferView], coff = (cbv.byteOffset || 0) + (ca.byteOffset || 0);
    const ia = gltf.accessors[p.indices], ibv = gltf.bufferViews[ia.bufferView], ioff = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
    const pos = new Float32Array(pa.count * 3); for (let i = 0; i < pos.length; i++) pos[i] = bin.readFloatLE(poff + i * 4);
    for (let t = 0; t < ia.count; t += 3) {
      const i0 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + t * 2) : bin.readUInt32LE(ioff + t * 4);
      const i1 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 1) * 2) : bin.readUInt32LE(ioff + (t + 1) * 4);
      const i2 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 2) * 2) : bin.readUInt32LE(ioff + (t + 2) * 4);
      const x0 = pos[i0 * 3], y0 = pos[i0 * 3 + 1], z0 = pos[i0 * 3 + 2], x1 = pos[i1 * 3], y1 = pos[i1 * 3 + 1], z1 = pos[i1 * 3 + 2], x2 = pos[i2 * 3], y2 = pos[i2 * 3 + 1], z2 = pos[i2 * 3 + 2];
      const cx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), cz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0), len = Math.hypot(cx, cy, cz);
      if (len < 1e-6) continue;
      const nx = cx / len, ny = cy / len, nz = cz / len, d = nx * x0 + ny * y0 + nz * z0;
      if (ny < -0.3) continue;
      const colSig = `${mName}:${bin[coff + i0 * 4]},${bin[coff + i0 * 4 + 1]},${bin[coff + i0 * 4 + 2]}`;
      tris.push({ x0, y0, z0, x1, y1, z1, x2, y2, z2, nx, ny, nz, d, colSig, minX: Math.min(x0, x1, x2), maxX: Math.max(x0, x1, x2), minY: Math.min(y0, y1, y2), maxY: Math.max(y0, y1, y2), minZ: Math.min(z0, z1, z2), maxZ: Math.max(z0, z1, z2) });
    }
  }
  const hits = [];
  for (let i = 0; i < tris.length; i++) {
    const A = tris[i];
    for (let j = i + 1; j < tris.length; j++) {
      const B = tris[j];
      if (A.colSig === B.colSig || Math.abs(A.d - B.d) > 0.012) continue;
      if (A.maxX < B.minX || B.maxX < A.minX || A.maxY < B.minY || B.maxY < A.minY || A.maxZ < B.minZ || B.maxZ < A.minZ) continue;
      if (A.nx * B.nx + A.ny * B.ny + A.nz * B.nz < 0.96) continue;
      const ax = Math.abs(A.nx), ay = Math.abs(A.ny), az = Math.abs(A.nz);
      const ov = ay >= ax && ay >= az ? tri2DOverlapArea(A.x0, A.z0, A.x1, A.z1, A.x2, A.z2, B.x0, B.z0, B.x1, B.z1, B.x2, B.z2) : ax >= az ? tri2DOverlapArea(A.y0, A.z0, A.y1, A.z1, A.y2, A.z2, B.y0, B.z0, B.y1, B.z1, B.y2, B.z2) : tri2DOverlapArea(A.x0, A.y0, A.x1, A.y1, A.x2, A.y2, B.x0, B.y0, B.x1, B.y1, B.x2, B.y2);
      if (ov > 0.0005) hits.push(`sep=${(Math.abs(A.d - B.d) * 1000).toFixed(1)}mm a=${ov.toFixed(3)} n=(${A.nx.toFixed(1)},${A.ny.toFixed(1)},${A.nz.toFixed(1)})@(${((A.minX + A.maxX) / 2).toFixed(2)},${((A.minY + A.maxY) / 2).toFixed(2)},${((A.minZ + A.maxZ) / 2).toFixed(2)})`);
    }
  }
  totalCoplanarPairs += hits.length;
  if (hits.length) console.log(`  [ZFIGHT] ${name.padEnd(32)} pairs=${hits.length} | ${hits.slice(0, 3).join(' ; ')}`);
}
if (totalCoplanarPairs > 0) { console.error(`FAILED: ${totalCoplanarPairs} coplanar overlap pairs remain across ${Object.keys(NEW_INTERIORS).length} new interiors.`); process.exit(1); }
console.log(`  [PASS] All ${Object.keys(NEW_INTERIORS).length} new interiors have 0 coplanar overlaps (sep < 12mm).`);
