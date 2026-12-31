/**
 * Montaillou: The Seven Hearths — World Redesign 3D GLB Asset Suite
 * ------------------------------------------------------------------
 * Builds all purpose-built vertex-colored 3D GLB architectural, zero-gap wall-ring,
 * castle, chapel, town, watergate, thermal-bath, quarry, and bastion assets in `models/`
 * using exact WorldStreamer BatchedMesh material buckets (`VCol_matte`, `VCol_metal`,
 * `VCol_emissive`, `VCol_water`), deep slope-tolerant foundation skirts, and zero
 * coplanar Z-fighting faces.
 */

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { KarstCluster, KARST_PAL } from './rockSculptHelper.mjs';

const ROOT = path.resolve('D:/Montaillou');
const MODELS_DIR = path.join(ROOT, 'models');

const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055);
function hexToLinRgb(hex, mul = 1) {
  return [
    Math.min(1, srgbLin(((hex >> 16) & 255) / 255) * mul),
    Math.min(1, srgbLin(((hex >> 8) & 255) / 255) * mul),
    Math.min(1, srgbLin((hex & 255) / 255) * mul),
  ];
}

class AssetBuilder {
  constructor() {
    this.buckets = { matte: [], metal: [], emissive: [], water: [] };
    this.flagNodes = [];
  }
  addGeo(geo, hex, bucket = 'matte', x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shade = 1) {
    const g = geo.clone();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    if (x || y || z) g.translate(x, y, z);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
  addVColGeo(geo, colors, bucket = 'matte') {
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    this.buckets[bucket].push({ geo, colors });
  }
  box(w, h, d, hex, x, y, z, ry = 0, bucket = 'matte', rx = 0, rz = 0, shade = 1) {
    this.addGeo(new THREE.BoxGeometry(w, h, d), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }
  cyl(rt, rb, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.CylinderGeometry(rt, rb, h, segs), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }
  cone(r, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.ConeGeometry(r, h, segs), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }
  prismZ(d, z, xyPts, hex, bucket = 'matte', shade = 1) {
    const shape = new THREE.Shape();
    xyPts.forEach(([px, py], i) => (i === 0 ? shape.moveTo(px, py) : shape.lineTo(px, py)));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
    g.translate(0, 0, z - d * 0.5);
    g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
  prismX(w, xCenter, zyPts, hex, bucket = 'matte', shade = 1) {
    const shape = new THREE.Shape();
    zyPts.forEach(([pz, py], i) => (i === 0 ? shape.moveTo(-pz, py) : shape.lineTo(-pz, py)));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI * 0.5));
    g.translate(xCenter - w * 0.5, 0, 0);
    g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
  gableRoof(w, d, yBase, yPeak, zCenter, hexA, hexB, ridgeHex, overhangX = 0.24, overhangZ = 0.22) {
    const hw = w * 0.5, dy = yPeak - yBase;
    const ang = Math.atan2(dy, hw), len = Math.hypot(dy, hw) + overhangX;
    const mx = hw * 0.5 + overhangX * 0.28, my = (yBase + yPeak) * 0.5;
    this.box(len, 0.14, d + overhangZ * 2, hexA, -mx, my, zCenter, 0, 'matte', 0, ang);
    this.box(len, 0.14, d + overhangZ * 2, hexB, mx, my, zCenter, 0, 'matte', 0, -ang);
    this.box(0.24, 0.16, d + overhangZ * 2 + 0.06, ridgeHex, 0, yPeak + 0.06, zCenter);
  }
  foixFlag(x, yBase, z, poleH = 1.8, _dirX = 1) {
    const iron = 0x353a42, red = 0xb32025, gold = 0xdfa932;
    this.cyl(0.032, 0.042, poleH, 8, iron, x, yBase + poleH * 0.5, z, 0, 0, 0, 'metal');
    this.cyl(0.065, 0.035, 0.12, 8, gold, x, yBase + poleH + 0.05, z, 0, 0, 0, 'metal');
    this.cyl(0.045, 0.045, 0.026, 8, gold, x, yBase + poleH - 0.06, z, 0, 0, 0, 'metal');
    this.cyl(0.045, 0.045, 0.026, 8, gold, x, yBase + poleH - 0.62, z, 0, 0, 0, 'metal');

    // Subdivided watertight 2-sided 5-bar Count of Foix cloth mesh (flag-local hoist at x=0.036..0.996, 20x4 quads, razor-sharp stripe seams)
    const xStart = 0.036, flagLen = 0.96, stripes = 5, colsPer = 4, totalCols = stripes * colsPer, rows = 4, hz = 0.009;
    const xAt = (gc) => xStart + (gc / totalCols) * flagLen;
    const yAt = (gc, r) => (-1 + (r / rows) * 2) * (0.292 - 0.034 * (gc / totalCols));
    const pos = [], nrm = [], col = [], idx = [];
    const addV = (px, py, pz, nx, ny, nz, rgb) => {
      const vi = pos.length / 3;
      pos.push(px, py, pz); nrm.push(nx, ny, nz);
      col.push(Math.round(rgb[0] * 255), Math.round(rgb[1] * 255), Math.round(rgb[2] * 255), 255);
      return vi;
    };
    for (let s = 0; s < stripes; s++) {
      const hex = s % 2 === 0 ? gold : red, midRgb = hexToLinRgb(hex, 1.0), hemRgb = hexToLinRgb(hex, 0.91);
      const fGrid = [], bGrid = [];
      for (let c = 0; c <= colsPer; c++) {
        const gc = s * colsPer + c, px = xAt(gc);
        const fCol = [], bCol = [];
        for (let r = 0; r <= rows; r++) {
          const py = yAt(gc, r), cRgb = r === 0 || r === rows ? hemRgb : midRgb;
          fCol.push(addV(px, py, hz, 0, 0, 1, cRgb));
          bCol.push(addV(px, py, -hz, 0, 0, -1, cRgb));
        }
        fGrid.push(fCol); bGrid.push(bCol);
      }
      for (let c = 0; c < colsPer; c++) for (let r = 0; r < rows; r++) {
        idx.push(fGrid[c][r], fGrid[c + 1][r], fGrid[c + 1][r + 1], fGrid[c][r], fGrid[c + 1][r + 1], fGrid[c][r + 1]);
        idx.push(bGrid[c][r], bGrid[c + 1][r + 1], bGrid[c + 1][r], bGrid[c][r], bGrid[c][r + 1], bGrid[c + 1][r + 1]);
      }
      // Top & bottom cloth edge strips (connecting z=+hz and z=-hz cleanly)
      const tF = [], tB = [], botF = [], botB = [];
      for (let c = 0; c <= colsPer; c++) {
        const gc = s * colsPer + c, px = xAt(gc);
        tF.push(addV(px, yAt(gc, rows), hz, 0, 1, 0, hemRgb)); tB.push(addV(px, yAt(gc, rows), -hz, 0, 1, 0, hemRgb));
        botF.push(addV(px, yAt(gc, 0), hz, 0, -1, 0, hemRgb)); botB.push(addV(px, yAt(gc, 0), -hz, 0, -1, 0, hemRgb));
      }
      for (let c = 0; c < colsPer; c++) {
        idx.push(tF[c], tF[c + 1], tB[c + 1], tF[c], tB[c + 1], tB[c]);
        idx.push(botB[c], botB[c + 1], botF[c + 1], botB[c], botF[c + 1], botF[c]);
      }
      if (s === 0) {
        const hF = [], hB = [];
        for (let r = 0; r <= rows; r++) {
          const py = yAt(0, r), cRgb = r === 0 || r === rows ? hemRgb : midRgb;
          hF.push(addV(xAt(0), py, hz, -1, 0, 0, cRgb)); hB.push(addV(xAt(0), py, -hz, -1, 0, 0, cRgb));
        }
        for (let r = 0; r < rows; r++) idx.push(hB[r], hF[r], hF[r + 1], hB[r], hF[r + 1], hB[r + 1]);
      }
      if (s === stripes - 1) {
        const eF = [], eB = [];
        for (let r = 0; r <= rows; r++) {
          const py = yAt(totalCols, r), cRgb = r === 0 || r === rows ? hemRgb : midRgb;
          eF.push(addV(xAt(totalCols), py, hz, 1, 0, 0, cRgb)); eB.push(addV(xAt(totalCols), py, -hz, 1, 0, 0, cRgb));
        }
        for (let r = 0; r < rows; r++) idx.push(eF[r], eB[r], eB[r + 1], eF[r], eB[r + 1], eF[r + 1]);
      }
    }
    this.flagNodes.push({
      posArr: new Float32Array(pos), nrmArr: new Float32Array(nrm), colArr: new Uint8Array(col),
      idxArr: new Uint16Array(idx), translation: [+x.toFixed(4), +(yBase + poleH - 0.34).toFixed(4), +z.toFixed(4)],
    });
  }
  brazierFire(x, yBase, z, scale = 1) {
    const stone = 0x676b72, iron = 0x2f343c, flameA = 0xff7b24, flameB = 0xffc84a;
    this.box(0.68 * scale, 0.34 * scale, 0.68 * scale, stone, x, yBase + 0.17 * scale, z);
    this.cyl(0.32 * scale, 0.20 * scale, 0.28 * scale, 8, iron, x, yBase + 0.46 * scale, z, 0, 0, 0, 'metal');
    this.addGeo(new THREE.OctahedronGeometry(0.24 * scale, 0), flameA, 'emissive', x, yBase + 0.70 * scale, z, 0.2, 0.4, 0, 0.9, 1.35, 0.9);
    this.addGeo(new THREE.OctahedronGeometry(0.16 * scale, 0), flameB, 'emissive', x, yBase + 0.84 * scale, z, -0.1, 0.9, 0.1, 0.75, 1.4, 0.75);
  }
  stoneCourse(w, h, d, yBase, zCenter, cols, rows, pal = [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin], jitter = 0.035, xCenter = 0) {
    const cw = w / cols, ch = h / rows;
    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * cw * 0.42;
      for (let c = 0; c < cols; c++) {
        const bx = -w * 0.5 + (c + 0.5) * cw + (stagger > 0 && c === cols - 1 ? -cw * 0.25 : stagger * 0.35);
        const bw = Math.min(cw * 0.94, w * 0.5 - Math.abs(bx) + cw * 0.45);
        if (bw < 0.14) continue;
        const hash = Math.abs(Math.sin(r * 19.7 + c * 43.1 + yBase * 7.3));
        const hex = pal[Math.floor(hash * pal.length) % pal.length];
        const zOff = (hash - 0.5) * jitter;
        this.box(bw, ch * 0.90, d + Math.abs(zOff) * 1.4, hex, xCenter + bx, yBase + (r + 0.5) * ch, zCenter + zOff * 0.5, 0, 'matte', 0, 0, 0.92 + hash * 0.14);
      }
    }
  }
  stoneCourseX(d, h, w, yBase, xCenter, zCenter, cols, rows, pal = [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin], jitter = 0.035) {
    const cd = d / cols, ch = h / rows;
    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * cd * 0.42;
      for (let c = 0; c < cols; c++) {
        const bz = -d * 0.5 + (c + 0.5) * cd + (stagger > 0 && c === cols - 1 ? -cd * 0.25 : stagger * 0.35);
        const bd = Math.min(cd * 0.94, d * 0.5 - Math.abs(bz) + cd * 0.45);
        if (bd < 0.14) continue;
        const hash = Math.abs(Math.sin(r * 23.1 + c * 37.7 + yBase * 6.9));
        const hex = pal[Math.floor(hash * pal.length) % pal.length];
        const xOff = (hash - 0.5) * jitter;
        this.box(w + Math.abs(xOff) * 1.4, ch * 0.90, bd, hex, xCenter + xOff * 0.5, yBase + (r + 0.5) * ch, zCenter + bz, 0, 'matte', 0, 0, 0.92 + hash * 0.14);
      }
    }
  }
  cornerQuoins(hx, hz, yBase, h, rows, pal = [PAL.quoin, PAL.stoneA]) {
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      const wideX = r % 2 === 0;
      const qw = wideX ? 0.34 : 0.22, qd = wideX ? 0.22 : 0.34;
      const hex = pal[r % pal.length];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        this.box(qw, ch * 0.92, qd, hex, sx * (hx - qw * 0.42), yBase + (r + 0.5) * ch, sz * (hz - qd * 0.42));
      }
    }
  }
  windowLit(x, y, z, w, h, d, axis = 'z', frameHex = 0x482d1a) {
    const glow = 0xffc86b;
    if (axis === 'z') {
      this.box(w + 0.14, h + 0.14, d, frameHex, x, y, z);
      this.box(w, h, d + 0.03, glow, x, y, z, 0, 'emissive');
      this.box(w + 0.04, 0.045, d + 0.055, frameHex, x, y, z);
      this.box(0.045, h + 0.04, d + 0.055, frameHex, x, y, z);
    } else {
      this.box(d, h + 0.14, w + 0.14, frameHex, x, y, z);
      this.box(d + 0.03, h, w, glow, x, y, z, 0, 'emissive');
      this.box(d + 0.055, 0.045, w + 0.04, frameHex, x, y, z);
      this.box(d + 0.055, h + 0.04, 0.045, frameHex, x, y, z);
    }
  }
  writeGlb(outPath) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.90 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.78, roughnessFactor: 0.34 }],
      ['emissive', 'VCol_emissive', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.30 }],
      ['water', 'VCol_water', { baseColorFactor: [1, 1, 1, 0.86], metallicFactor: 0.04, roughnessFactor: 0.15 }],
    ];
    const chunks = [], bufferViews = [], accessors = [], meshes = [], nodes = [], materials = [];
    let byteOffset = 0, totalTris = 0;
    const overallMin = [Infinity, Infinity, Infinity], overallMax = [-Infinity, -Infinity, -Infinity];
    const matteLums = [];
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
      for (const p of parts) {
        nv += p.geo.getAttribute('position').count;
        ni += p.geo.getIndex() ? p.geo.getIndex().count : p.geo.getAttribute('position').count;
      }
      const posArr = new Float32Array(nv * 3), nrmArr = new Float32Array(nv * 3), colArr = new Uint8Array(nv * 4);
      const idxArr = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      let vo = 0, io = 0;
      for (const { geo, rgb, colors } of parts) {
        const pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), ix = geo.getIndex();
        const r8 = rgb ? Math.round(rgb[0] * 255) : 255;
        const g8 = rgb ? Math.round(rgb[1] * 255) : 255;
        const b8 = rgb ? Math.round(rgb[2] * 255) : 255;
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), o = (vo + i) * 3, c = (vo + i) * 4;
          posArr[o] = x; posArr[o + 1] = y; posArr[o + 2] = z;
          for (let a = 0; a < 3; a++) {
            const v = a === 0 ? x : a === 1 ? y : z;
            if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
            if (v < overallMin[a]) overallMin[a] = v; if (v > overallMax[a]) overallMax[a] = v;
          }
          nrmArr[o] = na.getX(i); nrmArr[o + 1] = na.getY(i); nrmArr[o + 2] = na.getZ(i);
          if (colors) {
            const sc = i * 4;
            colArr[c] = colors[sc]; colArr[c + 1] = colors[sc + 1]; colArr[c + 2] = colors[sc + 2]; colArr[c + 3] = colors[sc + 3];
          } else {
            colArr[c] = r8; colArr[c + 1] = g8; colArr[c + 2] = b8; colArr[c + 3] = 255;
          }
          if (bKey === 'matte') {
            const sr = linSrgb(colArr[c] / 255) * 255;
            const sg = linSrgb(colArr[c + 1] / 255) * 255;
            const sb = linSrgb(colArr[c + 2] / 255) * 255;
            matteLums.push(0.2126 * sr + 0.7152 * sg + 0.0722 * sb);
          }
        }
        if (ix) for (let i = 0; i < ix.count; i++) idxArr[io + i] = ix.getX(i) + vo;
        else for (let i = 0; i < pa.count; i++) idxArr[io + i] = i + vo;
        vo += pa.count; io += ix ? ix.count : pa.count;
        geo.dispose();
      }
      totalTris += ni / 3;
      const matIdx = materials.length;
      const matDef = { name: matName, pbrMetallicRoughness: pbr, doubleSided: bKey === 'water' };
      if (bKey === 'emissive') matDef.emissiveFactor = [0.96, 0.84, 0.56];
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
    if (this.flagNodes.length > 0) {
      const flagMatIdx = materials.length;
      materials.push({ name: 'VCol_flag', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.86 }, doubleSided: false });
      this.flagNodes.forEach((fn, k) => {
        const nv = fn.posArr.length / 3, ni = fn.idxArr.length;
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < nv; i++) {
          for (let a = 0; a < 3; a++) {
            const v = fn.posArr[i * 3 + a], wv = v + fn.translation[a];
            if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
            if (wv < overallMin[a]) overallMin[a] = wv; if (wv > overallMax[a]) overallMax[a] = wv;
          }
        }
        totalTris += ni / 3;
        const posBv = pushBuf(fn.posArr, 34962), nrmBv = pushBuf(fn.nrmArr, 34962), colBv = pushBuf(fn.colArr, 34962), idxBv = pushBuf(fn.idxArr, 34963);
        const posAcc = accessors.length; accessors.push({ bufferView: posBv, componentType: 5126, count: nv, type: 'VEC3', min, max });
        const nrmAcc = accessors.length; accessors.push({ bufferView: nrmBv, componentType: 5126, count: nv, type: 'VEC3' });
        const colAcc = accessors.length; accessors.push({ bufferView: colBv, componentType: 5121, normalized: true, count: nv, type: 'VEC4' });
        const idxAcc = accessors.length; accessors.push({ bufferView: idxBv, componentType: 5123, count: ni, type: 'SCALAR' });
        const mIdx = meshes.length;
        meshes.push({ name: `FlagCloth_${k}`, primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc, COLOR_0: colAcc }, indices: idxAcc, material: flagMatIdx }] });
        nodes.push({ name: `FlagCloth_${k}`, mesh: mIdx, translation: fn.translation });
      });
    }
    const padEnd = (4 - (byteOffset % 4)) % 4;
    if (padEnd) { chunks.push(Buffer.alloc(padEnd)); byteOffset += padEnd; }
    const binBuf = Buffer.concat(chunks);
    const gltf = {
      asset: { version: '2.0', generator: 'montaillou-world-redesign-assets' },
      scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, materials, meshes, accessors, bufferViews,
      buffers: [{ byteLength: binBuf.byteLength }],
    };
    let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
    const jPad = (4 - (jsonBuf.byteLength % 4)) % 4;
    if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);
    const totalLen = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
    const hdr = Buffer.alloc(12); hdr.writeUInt32LE(0x46546c67, 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(totalLen, 8);
    const jHdr = Buffer.alloc(8); jHdr.writeUInt32LE(jsonBuf.byteLength, 0); jHdr.writeUInt32LE(0x4e4f534a, 4);
    const bHdr = Buffer.alloc(8); bHdr.writeUInt32LE(binBuf.byteLength, 0); bHdr.writeUInt32LE(0x004e4942, 4);
    fs.writeFileSync(outPath, Buffer.concat([hdr, jHdr, jsonBuf, bHdr, binBuf]));
    let medLum = 0, p10Lum = 0, p90Lum = 0;
    if (matteLums.length) {
      matteLums.sort((a, b) => a - b);
      medLum = matteLums[Math.floor(matteLums.length * 0.5)];
      p10Lum = matteLums[Math.floor(matteLums.length * 0.1)];
      p90Lum = matteLums[Math.floor(matteLums.length * 0.9)];
    }
    return { tris: Math.round(totalTris), min: overallMin, max: overallMax, medLum, p10Lum, p90Lum };
  }
}

const PAL = {
  stoneA: 0x918775, stoneB: 0x7e7463, stoneC: 0x675f51, quoin: 0xa49986,
  greyA: 0x8a8274, greyB: 0x766e61, greyC: 0x625b4f, darkStone: 0x4c4740,
  slateA: 0x484a4d, slateB: 0x56585b, slateDark: 0x393b3e,
  oakDark: 0x482d1a, oakMid: 0x6a4628, oakLight: 0x885f3a,
  plaster: 0xd4c6ab, plasterWarm: 0xc2b294, iron: 0x32363c,
  foixRed: 0xb32025, foixGold: 0xdfa932, moss: 0x566935,
  dirtA: 0xa89472, dirtB: 0x9a8665, dirtDark: 0x7e6c50,
  karstHi: KARST_PAL.hi, karstMid: KARST_PAL.base, karstLo: KARST_PAL.lo,
  turfOlive: KARST_PAL.turf,
  ashlarA: 0xb5aea0, ashlarB: 0x9d9689, ashlarC: 0x7e786c,
  slateMasonryA: 0x67696d, slateMasonryB: 0x55575b,
  abbeyA: 0xb4ab9b, abbeyB: 0x9b9282, abbeyC: 0x7c7568, abbeyDark: 0x383635,
};

const ASSETS = {
  // === 1. UPGRADED CORE LANDMARKS ===
  bldg_montaillou_chateau(b) {
    // Intact 1310 Le Castellas SW Donjon Keep with timber hoarding (hourds) & Foix banner (footprint [-1.92..1.92, -1.76..1.88])
    b.box(3.84, 1.35, 3.64, PAL.stoneC, 0, -0.35, 0.06);
    b.box(3.56, 4.75, 3.36, PAL.stoneA, 0, 2.55, 0.06);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      for (let q = 0; q < 10; q++) {
        const lx = q % 2 === 0;
        b.box(lx ? 0.44 : 0.28, 0.34, lx ? 0.28 : 0.44, q % 2 === 0 ? PAL.quoin : PAL.stoneB, sx * (1.82 - (lx ? 0.22 : 0.14)), 0.50 + q * 0.44, 0.06 + sz * (1.72 - (lx ? 0.14 : 0.22)));
      }
    }
    // Arched entry doorway (+Z face) + stone stoop + narrow arrow-slit windows
    b.box(1.42, 0.18, 0.46, PAL.stoneB, 0, 0.09, 1.88);
    b.box(1.16, 1.72, 0.14, PAL.oakDark, 0, 1.02, 1.74);
    for (const sx of [-1, 1]) b.box(0.22, 1.78, 0.22, PAL.quoin, sx * 0.64, 1.02, 1.76);
    b.box(1.50, 0.26, 0.26, PAL.quoin, 0, 1.98, 1.77);
    for (const wx of [-0.95, 0.95]) b.windowLit(wx, 3.15, 1.75, 0.32, 0.68, 0.08, 'z', PAL.stoneC);
    for (const wz of [-0.65, 0.78]) {
      b.windowLit(-1.79, 3.15, wz, 0.32, 0.68, 0.08, 'x', PAL.stoneC);
      b.windowLit(1.79, 3.15, wz, 0.32, 0.68, 0.08, 'x', PAL.stoneC);
    }
    // Overhanging wooden hoarding gallery (hourds) around y = 4.92..5.95
    for (let i = -3; i <= 3; i++) {
      b.box(0.16, 0.42, 3.92, PAL.oakDark, i * 0.52, 4.78, 0.06);
      b.box(4.12, 0.42, 0.16, PAL.oakDark, 0, 4.78, 0.06 + i * 0.48);
    }
    b.box(4.18, 1.02, 3.96, PAL.oakMid, 0, 5.42, 0.06);
    for (const sx of [-1, 1]) {
      for (let i = -3; i <= 3; i++) b.box(0.08, 1.04, 0.08, PAL.oakDark, sx * 2.11, 5.42, 0.06 + i * 0.58);
      for (const wz of [-1.05, 0.06, 1.15]) b.box(0.06, 0.32, 0.24, PAL.slateDark, sx * 2.11, 5.48, wz);
    }
    for (const sz of [-1, 1]) {
      for (let i = -3; i <= 3; i++) b.box(0.08, 1.04, 0.08, PAL.oakDark, i * 0.62, 5.42, 0.06 + sz * 2.00);
      for (const wx of [-1.15, 0, 1.15]) b.box(0.24, 0.32, 0.06, PAL.slateDark, wx, 5.48, 0.06 + sz * 2.00);
    }
    // Sloped dark slate hoarding skirt roof + upper stone battlement parapet
    b.box(4.56, 0.14, 4.34, PAL.slateA, 0, 5.98, 0.06);
    b.box(3.48, 0.62, 3.28, PAL.stoneB, 0, 6.26, 0.06);
    for (const sx of [-1.45, -0.50, 0.50, 1.45]) {
      b.box(0.56, 0.52, 0.34, PAL.quoin, sx, 6.78, 1.56);
      b.box(0.56, 0.52, 0.34, PAL.quoin, sx, 6.78, -1.44);
    }
    for (const sz of [-0.60, 0.66]) {
      b.box(0.34, 0.52, 0.56, PAL.quoin, -1.58, 6.78, sz);
      b.box(0.34, 0.52, 0.56, PAL.quoin, 1.58, 6.78, sz);
    }
    // Corner stair turret + flying Count of Foix red-and-gold banner
    b.box(1.18, 1.55, 1.18, PAL.stoneA, -1.10, 6.95, -0.92);
    b.box(1.30, 0.22, 1.30, PAL.slateA, -1.10, 7.78, -0.92);
    b.foixFlag(-1.10, 7.82, -0.92, 2.05, 1);
  },

  terrain_city_corner_tower(b) {
    // Preserves battered ashlar cylinder r >= 0.87 (> 0.842 lock!) for y <= 3.55, adds conical dark-slate roof!
    b.cyl(1.12, 1.24, 1.10, 16, PAL.greyC, 0, -0.35, 0);
    b.cyl(0.92, 1.12, 3.55, 16, PAL.greyA, 0, 1.78, 0);
    b.cyl(1.06, 0.94, 0.38, 16, PAL.greyB, 0, 3.68, 0);
    // Corbeled timber machicolation gallery
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      b.box(0.18, 0.36, 0.32, PAL.greyC, Math.cos(a) * 1.04, 3.74, Math.sin(a) * 1.04, -a);
    }
    b.cyl(1.22, 1.16, 0.72, 16, PAL.oakDark, 0, 4.22, 0);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.box(0.22, 0.42, 0.08, PAL.slateDark, Math.cos(a) * 1.20, 4.24, Math.sin(a) * 1.20, -a + Math.PI * 0.5);
    }
    // Tall pointed dark-slate conical watchtower roof + finial
    b.cone(1.52, 2.45, 16, PAL.slateA, 0, 5.75, 0);
    b.cyl(0.04, 0.06, 0.55, 6, PAL.iron, 0, 7.12, 0, 0, 0, 0, 'metal');
  },

  kit_castellas_bailey_wall(b) {
    // Clean continuous weathered limestone crenellated castle curtain wall (x: -2.35..2.35, deep skirt to -1.65)
    b.box(4.76, 1.85, 1.08, PAL.stoneC, 0, -0.72, 0);
    b.box(4.70, 2.55, 0.88, PAL.stoneB, 0, 1.44, 0);
    b.stoneCourse(4.66, 2.40, 0.92, 0.18, 0, 6, 4);
    b.box(4.76, 0.16, 1.00, PAL.quoin, 0, 2.74, 0);
    for (const mx of [-1.96, -0.98, 0, 0.98, 1.96]) b.box(0.56, 0.62, 0.36, PAL.quoin, mx, 3.10, 0.28);
    // Inner timber catwalk beam
    b.box(4.62, 0.14, 0.62, PAL.oakMid, 0, 2.26, -0.58);
    for (const px of [-1.65, 0, 1.65]) b.box(0.14, 2.35, 0.14, PAL.oakDark, px, 1.12, -0.80);
  },

  // === 2. MODULAR ZERO-GAP WALL, GATE & BRIDGE KITS ===
  kit_drystone_wall_seg(b) {
    b.box(4.32, 1.18, 0.72, PAL.stoneC, 0, -0.48, 0);
    b.box(4.28, 0.96, 0.60, PAL.stoneC, 0, 0.56, 0);
    b.stoneCourse(4.24, 0.94, 0.66, 0.08, 0, 7, 3);
    for (let i = 0; i < 7; i++) {
      const sx = -1.86 + i * 0.62;
      b.box(0.56, 0.20, 0.68, i % 2 === 0 ? PAL.stoneA : PAL.quoin, sx, 1.10 + (i % 3) * 0.02, 0);
    }
    for (const sx of [-2.12, 2.12]) b.cyl(0.32, 0.36, 1.75, 8, PAL.stoneB, sx, 0.24, 0);
  },

  kit_drystone_corner_pier(b) {
    b.cyl(0.48, 0.56, 2.02, 10, PAL.stoneB, 0, 0.14, 0);
    b.cyl(0.54, 0.52, 0.20, 10, PAL.quoin, 0, 1.20, 0);
  },

  kit_drystone_paddock_gate(b) {
    // Left & right drystone piers + wings (x in [-2.16,-0.98] & [0.98,2.16]) leaving central 1.96m walkable!
    for (const sx of [-1, 1]) {
      b.box(1.16, 1.88, 0.68, PAL.stoneB, sx * 1.58, 0.10, 0);
      b.box(0.52, 2.06, 0.66, PAL.stoneA, sx * 1.18, 0.34, 0);
      b.box(0.58, 0.16, 0.72, PAL.quoin, sx * 1.18, 1.40, 0);
    }
    // Open wooden gate leaf swung inward on left pier
    b.box(0.10, 0.92, 1.22, PAL.oakMid, -0.96, 0.66, -0.66, 0.18);
    b.box(0.12, 0.12, 1.26, PAL.oakDark, -0.96, 0.38, -0.66, 0.18);
    b.box(0.12, 0.12, 1.26, PAL.oakDark, -0.96, 0.92, -0.66, 0.18);
  },

  kit_castrum_perimeter_wall(b) {
    // Rich warm Pyrenean crenellated rubble-stone village curtain wall with deep slope-tolerant skirt (-2.65m), buttresses & rear wall-walk
    b.box(4.56, 2.75, 1.04, PAL.stoneC, 0, -1.26, 0);
    b.box(4.52, 2.40, 0.86, PAL.stoneB, 0, 1.24, 0);
    b.stoneCourse(4.48, 2.30, 0.92, 0.08, 0, 6, 4);
    b.box(4.58, 0.16, 0.98, PAL.quoin, 0, 2.48, 0);
    for (const mx of [-1.86, -0.93, 0, 0.93, 1.86]) {
      b.box(0.54, 0.44, 0.34, PAL.stoneA, mx, 2.74, 0.24);
      b.box(0.58, 0.08, 0.38, PAL.quoin, mx, 2.98, 0.24);
    }
    for (const bx of [-1.45, 0, 1.45]) {
      b.box(0.38, 2.45, 0.24, PAL.stoneC, bx, 1.04, 0.48);
      b.box(0.42, 0.12, 0.28, PAL.quoin, bx, 2.28, 0.48);
    }
    // Rear oak wall-walk & timber brackets
    b.box(4.46, 0.12, 0.50, PAL.oakMid, 0, 1.98, -0.56);
    for (const px of [-1.55, 0, 1.55]) b.box(0.14, 0.44, 0.48, PAL.oakDark, px, 1.72, -0.54);
  },

  kit_castrum_round_turret(b) {
    // Coursed cylindrical castrum bastion turret with deep -2.65m foundation skirt, arrow-slits & machicolated battlements
    b.cyl(1.08, 1.26, 2.85, 16, PAL.stoneC, 0, -1.25, 0);
    b.cyl(0.98, 1.08, 3.68, 16, PAL.stoneA, 0, 2.00, 0);
    // Coursed stone ring relief bands & arrow-slits
    for (const ry of [0.85, 1.95, 3.05]) b.cyl(1.04, 1.06, 0.14, 16, PAL.quoin, 0, ry, 0);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
      b.box(0.14, 0.68, 0.16, PAL.slateDark, Math.cos(a) * 1.02, 2.52, Math.sin(a) * 1.02, -a + Math.PI * 0.5);
    }
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      b.box(0.16, 0.30, 0.24, PAL.stoneC, Math.cos(a) * 1.02, 3.74, Math.sin(a) * 1.02, -a);
    }
    b.cyl(1.12, 1.04, 0.28, 16, PAL.quoin, 0, 3.96, 0);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      b.box(0.42, 0.44, 0.28, PAL.quoin, Math.cos(a) * 0.96, 4.28, Math.sin(a) * 0.96, -a + Math.PI * 0.5);
    }
  },

  kit_castrum_arched_gate(b) {
    // Detailed arched castrum gatehouse with coursed masonry, stone voussoirs, portcullis, timber bargeboards & slate gable
    for (const sx of [-1, 1]) {
      b.box(1.34, 3.95, 1.56, PAL.stoneB, sx * 1.78, 0.92, 0);
      b.stoneCourse(1.30, 2.86, 1.62, 0.06, 0, 3, 5, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin], 0.03, sx * 1.78);
      b.box(1.42, 0.22, 1.68, PAL.quoin, sx * 1.78, 2.94, 0);
      b.box(0.28, 2.88, 1.66, PAL.quoin, sx * 1.24, 1.48, 0);
    }
    b.box(2.42, 1.05, 1.52, PAL.stoneA, 0, 3.12, 0);
    b.stoneCourse(2.38, 0.95, 1.58, 2.66, 0, 4, 2);
    // Cut-stone semicircular arch voussoirs + raised iron portcullis
    for (let k = -4; k <= 4; k++) {
      const a = (k / 4) * 1.22;
      b.box(0.28, 0.26, 1.64, k === 0 ? PAL.quoin : PAL.stoneA, Math.sin(a) * 1.06, 1.68 + Math.cos(a) * 0.94, 0, 0, 'matte', 0, -a);
    }
    for (let i = -3; i <= 3; i++) b.box(0.055, 0.48, 0.055, PAL.iron, i * 0.27, 2.40, 0.36, 0, 'metal');
    b.box(2.10, 0.06, 0.06, PAL.iron, 0, 2.26, 0.36, 0, 'metal');
    b.prismZ(1.50, 0, [[-2.44, 3.55], [2.44, 3.55], [0, 4.78]], PAL.stoneA);
    b.gableRoof(4.92, 1.56, 3.54, 4.82, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.28, 0.24);
    for (const sz of [-0.88, 0.88]) {
      b.box(0.14, 0.14, 0.24, PAL.oakDark, -2.35, 3.56, sz);
      b.box(0.14, 0.14, 0.24, PAL.oakDark, 2.35, 3.56, sz);
    }
    b.box(0.10, 0.28, 0.16, PAL.iron, 1.10, 2.34, 0.84, 0, 'metal');
    b.box(0.18, 0.24, 0.18, 0xffc66e, 1.10, 2.16, 0.86, 0, 'emissive');
  },

  kit_castellas_gatehouse(b) {
    for (const sx of [-1, 1]) {
      b.box(1.38, 5.45, 2.18, PAL.stoneB, sx * 1.84, 1.65, 0);
      b.stoneCourse(1.34, 4.40, 2.24, 0.15, 0, 3, 7, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin], 0.04, sx * 1.84);
      b.box(0.46, 4.85, 2.38, PAL.stoneB, sx * 1.44, 1.45, 0);
      // Recessed arrow slits & warm gateway torch sconces
      b.box(0.14, 0.72, 0.16, PAL.slateDark, sx * 1.92, 2.95, 1.12);
      b.box(0.16, 0.22, 0.16, 0xffb854, sx * 1.24, 2.28, 1.14, 0, 'emissive');
      b.box(0.16, 0.22, 0.16, 0xffb854, sx * 1.24, 2.28, -1.14, 0, 'emissive');
    }
    b.box(2.42, 2.15, 2.08, PAL.stoneA, 0, 3.68, 0);
    b.stoneCourse(2.38, 1.95, 2.14, 2.65, 0, 4, 3);
    // Portcullis iron teeth under arch
    for (let i = -3; i <= 3; i++) b.box(0.06, 0.48, 0.06, PAL.iron, i * 0.26, 2.48, 0.52, 0, 'metal');
    // Crenellated battlements & twin Foix flags
    b.box(5.32, 0.28, 2.36, PAL.quoin, 0, 4.72, 0);
    for (const mx of [-2.25, -1.35, -0.45, 0.45, 1.35, 2.25]) {
      b.box(0.54, 0.58, 0.34, PAL.quoin, mx, 5.14, 1.00);
      b.box(0.54, 0.58, 0.34, PAL.quoin, mx, 5.14, -1.00);
    }
    b.foixFlag(-2.15, 5.38, 0.85, 1.7, 1);
    b.foixFlag(2.15, 5.38, 0.85, 1.7, -1);
  },

  kit_timber_trestle_bridge(b) {
    // Walkable oak trestle bridge spanning x in [-2.77..2.77], deckY = 0.24 exact, battered central stone pier to -5.88m (0 coplanar Z-fighting!)
    // Twin longitudinal oak girders under deck planks (y in [0.00, 0.18], |z| in [0.55, 0.77])
    for (const sz of [-0.66, 0.66]) {
      b.box(5.50, 0.18, 0.22, PAL.oakDark, 0, 0.09, sz);
    }
    // 17 bevel-spaced heavy oak deck planks (top = 0.24 exact, 39mm gaps, 30mm embedded below girder top)
    for (let i = -8; i <= 8; i++) {
      b.box(0.285, 0.09, 1.94, i % 2 === 0 ? PAL.oakLight : PAL.oakMid, i * 0.324, 0.195, 0);
    }
    // Side railings at z = ±0.95 (stepped >= 30mm from posts/rails/girders)
    for (const sz of [-1, 1]) {
      b.box(5.46, 0.09, 0.08, PAL.oakDark, 0, 0.98, sz * 0.95);
      b.box(5.46, 0.08, 0.08, PAL.oakMid, 0, 0.58, sz * 0.95);
      for (const px of [-2.55, -1.28, 0, 1.28, 2.55]) {
        b.box(0.14, 1.06, 0.14, PAL.oakDark, px, 0.57, sz * 0.95);
      }
      for (const bx of [-1.92, -0.64, 0.64, 1.92]) {
        b.box(1.06, 0.07, 0.06, PAL.oakMid, bx, 0.58, sz * 0.82, 0, 'matte', 0, bx < 0 ? 0.42 : -0.42);
      }
    }
    // 3 deep timber trestle bents with bolted lap-joint X-braces (offset ±55mm in X => 30mm clearance!)
    for (const px of [-1.75, 0, 1.75]) {
      const legH = px === 0 ? 2.50 : 3.84;
      const legCY = px === 0 ? -1.13 : -1.80;
      for (const sz of [-0.80, 0.80]) b.box(0.28, legH, 0.24, PAL.oakDark, px, legCY, sz);
      b.box(0.24, 0.16, 1.32, PAL.oakMid, px, -1.08, 0);
      b.box(0.08, 2.25, 0.10, PAL.oakMid, px - 0.055, -1.20, 0, 0, 'matte', 0.65);
      b.box(0.08, 2.25, 0.10, PAL.oakMid, px + 0.055, -1.20, 0, 0, 'matte', -0.65);
    }
    // Battered central stone ditch pier supporting the middle timber bent (stepped ashlar courses, 0 Z-fighting)
    b.box(1.44, 0.20, 2.32, PAL.quoin, 0, -2.40, 0);
    b.box(1.22, 1.50, 2.10, PAL.stoneB, 0, -3.20, 0);
    b.box(1.54, 2.02, 2.42, PAL.stoneC, 0, -4.87, 0);
    b.box(1.32, 0.34, 2.20, PAL.stoneA, 0, -2.86, 0);
    b.box(1.32, 0.34, 2.20, PAL.quoin, 0, -3.48, 0);
  },

  kit_churchyard_lich_gate(b) {
    // Dry-stone wings + roofed oak & split-slate lich-gate (walkable center x in [-0.92..0.92])
    for (const sx of [-1, 1]) {
      b.box(1.02, 1.65, 0.62, PAL.stoneB, sx * 1.48, 0.18, 0);
      b.box(0.20, 2.25, 0.20, PAL.oakDark, sx * 1.00, 1.12, -0.45);
      b.box(0.20, 2.25, 0.20, PAL.oakDark, sx * 1.00, 1.12, 0.45);
      b.box(0.16, 0.16, 1.08, PAL.oakMid, sx * 1.00, 2.18, 0);
    }
    b.box(2.38, 0.18, 0.18, PAL.oakDark, 0, 2.20, -0.45);
    b.box(2.38, 0.18, 0.18, PAL.oakDark, 0, 2.20, 0.45);
    b.gableRoof(2.58, 1.32, 2.22, 3.18, 0, PAL.slateA, PAL.slateB, PAL.oakDark, 0.26, 0.24);
  },

  kit_valfoix_bastion_wall(b) {
    // Detailed Valfoix coursed ashlar rampart wall with buttresses, arrow-slits, oak catwalk & parapet railing
    b.box(4.56, 2.15, 1.14, PAL.greyC, 0, -0.92, 0);
    b.box(4.52, 2.68, 0.94, PAL.greyB, 0, 1.42, 0);
    b.stoneCourse(4.48, 2.52, 1.00, 0.14, 0, 6, 4, [PAL.greyA, PAL.greyB, PAL.greyC, PAL.quoin]);
    b.box(4.56, 0.16, 1.04, PAL.quoin, 0, 2.74, 0);
    for (const bx of [-1.52, 0, 1.52]) b.box(0.36, 2.50, 0.22, PAL.greyC, bx, 1.32, 0.50);
    for (const ax of [-0.76, 0.76]) b.box(0.12, 0.62, 0.14, PAL.slateDark, ax, 1.92, 0.48);
    // Rear timber catwalk planks, support posts & inner handrail
    b.box(4.52, 0.14, 0.76, PAL.oakMid, 0, 2.48, -0.62);
    b.box(4.52, 0.08, 0.08, PAL.oakDark, 0, 3.06, -0.96);
    for (const px of [-1.80, -0.60, 0.60, 1.80]) {
      b.box(0.14, 2.56, 0.14, PAL.oakDark, px, 1.24, -0.88);
      b.box(0.10, 0.62, 0.10, PAL.oakDark, px, 2.78, -0.96);
    }
    for (const mx of [-1.90, -0.95, 0, 0.95, 1.90]) {
      b.box(0.54, 0.56, 0.36, PAL.greyA, mx, 3.04, 0.28);
      b.box(0.58, 0.09, 0.40, PAL.quoin, mx, 3.34, 0.28);
    }
  },

  kit_city_round_watchtower(b) {
    // Richly detailed Valfoix round bastion watchtower with battered plinth, stone courses, arrow-slits, stone corbels, timber hoarding gallery & dormer slate spire
    b.cyl(1.36, 1.52, 1.85, 18, PAL.greyC, 0, -0.70, 0);
    b.cyl(1.24, 1.38, 3.85, 18, PAL.greyB, 0, 2.02, 0);
    // Alternating ashlar masonry stringcourses & vertical quoin ribs around the drum
    for (const ry of [0.35, 1.15, 2.05, 2.95, 3.78]) b.cyl(1.36 - ry * 0.032, 1.38 - ry * 0.032, 0.15, 18, ry === 3.78 ? PAL.quoin : PAL.greyA, 0, ry, 0);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const sx = Math.cos(a) * 1.30, sz = Math.sin(a) * 1.30;
      b.box(0.16, 0.72, 0.16, PAL.slateDark, sx, 2.48, sz, -a + Math.PI * 0.5);
      b.box(0.28, 0.12, 0.20, PAL.quoin, sx, 2.86, sz, -a + Math.PI * 0.5);
      b.box(0.28, 0.12, 0.20, PAL.quoin, sx, 2.10, sz, -a + Math.PI * 0.5);
    }
    // 12 radial stepped stone machicolation corbels
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      b.box(0.20, 0.44, 0.36, PAL.greyC, Math.cos(a) * 1.32, 4.02, Math.sin(a) * 1.32, -a + Math.PI * 0.5);
    }
    b.cyl(1.44, 1.30, 0.38, 18, PAL.quoin, 0, 4.18, 0);
    // Overhanging half-timbered oak watch gallery with warm glowing watch-slits & timber framing
    b.cyl(1.46, 1.44, 0.74, 18, PAL.oakMid, 0, 4.66, 0);
    b.cyl(1.50, 1.50, 0.10, 18, PAL.oakDark, 0, 4.32, 0);
    b.cyl(1.50, 1.50, 0.10, 18, PAL.oakDark, 0, 5.00, 0);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      b.box(0.11, 0.76, 0.11, PAL.oakDark, Math.cos(a) * 1.47, 4.66, Math.sin(a) * 1.47, -a);
      if (k % 2 === 0) {
        const wa = a + Math.PI / 12;
        b.box(0.26, 0.38, 0.08, 0xffc86b, Math.cos(wa) * 1.46, 4.68, Math.sin(wa) * 1.46, -wa + Math.PI * 0.5, 'emissive');
      }
    }
    // Layered dark-slate conical roof with hip ribs, small dormer lucarne & wrought-iron finial
    b.cone(1.86, 2.86, 18, PAL.slateA, 0, 6.36, 0);
    b.cyl(1.58, 1.72, 0.12, 18, PAL.slateDark, 0, 5.42, 0);
    b.cyl(1.12, 1.24, 0.12, 18, PAL.slateB, 0, 6.18, 0);
    b.box(0.46, 0.52, 0.42, PAL.oakDark, 0, 5.82, 1.38);
    b.box(0.54, 0.12, 0.48, PAL.slateDark, 0, 6.10, 1.40, 0, 'matte', 0.25);
    b.cyl(0.045, 0.065, 0.65, 6, PAL.iron, 0, 7.92, 0, 0, 0, 0, 'metal');
    b.box(0.32, 0.12, 0.03, PAL.foixGold, 0.16, 8.06, 0, 0, 'metal');
  },

  kit_city_watergate_arch(b) {
    // Fortified river watergate wall-bridge (x: -3.4..3.4) with twin flanking turrets & iron portcullis (0 Z-fighting!)
    for (const sx of [-1, 1]) {
      b.box(1.56, 6.65, 2.15, PAL.greyA, sx * 2.65, 1.25, 0);
      b.box(1.68, 0.24, 2.26, PAL.quoin, sx * 2.65, 4.65, 0);
      for (const mx of [-0.55, 0.55]) {
        b.box(0.42, 0.46, 0.28, PAL.quoin, sx * 2.65 + mx, 4.95, 0.93);
        b.box(0.42, 0.46, 0.28, PAL.quoin, sx * 2.65 + mx, 4.95, -0.93);
      }
    }
    b.box(3.82, 1.76, 1.65, PAL.greyA, 0, 3.10, 0);
    for (const mx of [-1.45, -0.48, 0.48, 1.45]) {
      b.box(0.52, 0.56, 0.32, PAL.quoin, mx, 4.22, 0.61);
      b.box(0.52, 0.56, 0.32, PAL.quoin, mx, 4.22, -0.61);
    }
    // Iron river portcullis bars descending above the water surface (horizontal bars 30mm proud in Z of verticals)
    for (let i = -5; i <= 5; i++) b.box(0.06, 2.24, 0.06, PAL.iron, i * 0.34, 1.26, 0, 0, 'metal');
    for (const hy of [0.55, 1.35, 2.00]) b.box(3.78, 0.08, 0.12, PAL.iron, 0, hy, 0, 0, 'metal');
  },

  kit_river_quay_wall(b) {
    // Deep watertight dressed-stone canal quay wall (skirt to -3.60m!) with ashlar courses, moss waterline, coping & iron mooring rings
    b.box(4.54, 4.38, 0.94, PAL.greyC, 0, -1.42, 0);
    b.stoneCourse(4.50, 2.65, 0.98, -1.85, 0, 6, 4, [PAL.greyA, PAL.greyB, PAL.greyC, PAL.quoin], 0.025);
    b.box(4.52, 0.32, 1.00, PAL.moss, 0, -2.25, 0);
    b.box(4.58, 0.24, 1.08, PAL.quoin, 0, 0.89, 0);
    for (const bx of [-1.48, 0, 1.48]) {
      b.box(0.36, 3.60, 0.24, PAL.greyB, bx, -1.04, 0.50);
      b.box(0.42, 0.14, 0.28, PAL.quoin, bx, 0.78, 0.50);
    }
    for (const rx of [-1.10, 1.10]) {
      b.box(0.14, 0.14, 0.08, PAL.iron, rx, 0.35, 0.50, 0, 'metal');
      b.addGeo(new THREE.TorusGeometry(0.12, 0.028, 6, 10), PAL.iron, 'metal', rx, 0.25, 0.54);
    }
  },

  kit_abbey_precinct_wall(b) {
    b.box(4.52, 1.12, 0.76, PAL.greyC, 0, -0.48, 0);
    b.box(4.48, 1.24, 0.64, PAL.greyA, 0, 0.64, 0);
    b.box(4.54, 0.16, 0.74, PAL.quoin, 0, 1.32, 0);
    // Wrought-iron spear railing atop the stone wall + square stone piers at ends
    b.box(4.36, 0.06, 0.06, PAL.iron, 0, 1.56, 0, 0, 'metal');
    b.box(4.36, 0.06, 0.06, PAL.iron, 0, 2.18, 0, 0, 'metal');
    for (let i = -8; i <= 8; i++) b.box(0.05, 0.96, 0.05, PAL.iron, i * 0.24, 1.88, 0, 0, 'metal');
    for (const sx of [-2.12, 2.12]) {
      b.box(0.56, 2.65, 0.78, PAL.greyB, sx, 0.95, 0);
      b.box(0.66, 0.18, 0.88, PAL.quoin, sx, 2.34, 0);
    }
  },

  kit_abbey_gatehouse(b) {
    for (const sx of [-1, 1]) {
      b.cyl(0.84, 0.94, 5.45, 8, PAL.greyA, sx * 2.02, 1.72, 0);
      b.cyl(0.96, 0.88, 0.28, 8, PAL.quoin, sx * 2.02, 4.52, 0);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        b.box(0.36, 0.44, 0.24, PAL.quoin, sx * 2.02 + Math.cos(a) * 0.82, 4.86, Math.sin(a) * 0.82, -a);
      }
    }
    b.box(2.75, 1.55, 1.65, PAL.greyB, 0, 3.48, 0);
    for (const mx of [-0.95, 0, 0.95]) b.box(0.46, 0.48, 0.30, PAL.quoin, mx, 4.48, 0.66);
    for (let i = -3; i <= 3; i++) b.box(0.05, 0.45, 0.05, PAL.iron, i * 0.28, 2.52, 0, 0, 'metal');
  },

  kit_bastion_dark_wall(b) {
    b.box(4.54, 1.65, 1.16, PAL.darkStone, 0, -0.68, 0);
    b.box(4.50, 2.68, 0.98, PAL.greyC, 0, 1.46, 0);
    b.box(4.52, 0.16, 0.68, PAL.darkStone, 0, 2.48, -0.62);
    for (const mx of [-1.88, -0.94, 0, 0.94, 1.88]) b.box(0.54, 0.64, 0.38, PAL.greyB, mx, 3.12, 0.28);
    for (const bx of [-1.5, 0, 1.5]) b.box(0.42, 2.45, 0.28, PAL.darkStone, bx, 1.24, 0.56);
  },

  kit_bastion_gatehouse(b) {
    for (const sx of [-1, 1]) b.box(1.42, 5.85, 2.35, PAL.darkStone, sx * 1.92, 1.55, 0);
    b.box(2.52, 2.15, 2.25, PAL.greyC, 0, 3.55, 0);
    b.box(5.42, 0.28, 2.52, PAL.greyB, 0, 4.68, 0);
    for (const mx of [-2.25, -1.35, -0.45, 0.45, 1.35, 2.25]) {
      b.box(0.52, 0.58, 0.34, PAL.greyB, mx, 5.10, 1.08);
      b.box(0.52, 0.58, 0.34, PAL.greyB, mx, 5.10, -1.08);
    }
    for (let i = -3; i <= 3; i++) b.box(0.06, 0.52, 0.06, PAL.iron, i * 0.28, 2.38, 0.55, 0, 'metal');
  },

  kit_montsegur_ruin_wall(b) {
    b.box(4.72, 1.55, 1.06, PAL.stoneC, 0, -0.62, 0);
    // Jagged broken stepped limestone curtain wall silhouette
    const cols = [[-1.92, 2.85], [-1.15, 2.45], [-0.38, 2.95], [0.38, 2.10], [1.15, 2.68], [1.92, 2.55]];
    for (const [cx, h] of cols) {
      b.box(0.84, h, 0.90, cx > 0 ? PAL.stoneA : PAL.stoneB, cx, h * 0.5 + 0.10, 0);
    }
    b.box(0.62, 0.34, 0.42, PAL.quoin, -1.92, 3.10, 0.24);
    b.box(0.58, 0.38, 0.42, PAL.quoin, -0.38, 3.22, 0.24);
    b.box(0.62, 0.32, 0.42, PAL.quoin, 1.92, 2.78, 0.24);
  },

  // === 3. SECONDARY OCCITAN BUILDINGS & REGIONAL LANDMARKS ===
  kit_occitan_ostal_a(b) {
    // Detailed 2-story coursed-stone Occitan ostal with corner quoins, shutters, lause slate roof, rafters, chimney & porch
    b.box(3.74, 0.90, 3.06, PAL.stoneC, 0, -0.28, 0);
    b.box(3.52, 2.56, 2.84, PAL.stoneB, 0, 1.44, 0);
    // Coursed multi-tone Pyrenean rubble masonry on all 4 walls + corner ashlar quoins
    b.stoneCourse(3.48, 2.48, 0.14, 0.16, 1.40, 6, 5);
    b.stoneCourse(3.48, 2.48, 0.14, 0.16, -1.40, 6, 5);
    b.stoneCourseX(2.80, 2.48, 0.14, 0.16, -1.74, 0, 5, 5);
    b.stoneCourseX(2.80, 2.48, 0.14, 0.16, 1.74, 0, 5, 5);
    b.cornerQuoins(1.80, 1.46, 0.16, 2.52, 6);
    b.prismZ(2.84, 0, [[-1.77, 2.72], [1.77, 2.72], [0, 3.94]], PAL.stoneA);
    // Overhanging dark lause slate roof with ridge cap & exposed oak eaves beams
    b.gableRoof(3.60, 2.90, 2.70, 3.98, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.30, 0.26);
    for (const bz of [-1.25, -0.42, 0.42, 1.25]) b.box(4.02, 0.10, 0.10, PAL.oakDark, 0, 2.66, bz);
    // Stone chimney stack with corbelled cap
    b.box(0.58, 1.68, 0.58, PAL.stoneB, 1.15, 3.86, -0.68);
    b.box(0.70, 0.14, 0.70, PAL.quoin, 1.15, 4.74, -0.68);
    // Recessed arched oak door with stone surround, iron hinges & stoop
    b.box(1.22, 1.66, 0.18, PAL.quoin, -0.45, 0.96, 1.44);
    b.box(0.98, 1.48, 0.14, PAL.oakDark, -0.45, 0.90, 1.48);
    for (const hy of [0.58, 1.24]) b.box(0.86, 0.06, 0.04, PAL.iron, -0.45, hy, 1.56, 0, 'metal');
    b.box(1.28, 0.16, 0.44, PAL.quoin, -0.45, 0.10, 1.64);
    // Warm glowing front, side & rear windows with timber shutters & stone sills
    for (const [wx, wy] of [[0.85, 1.32], [-0.65, 2.24], [0.85, 2.24]]) {
      b.windowLit(wx, wy, 1.48, 0.48, 0.52, 0.08, 'z');
      b.box(0.68, 0.08, 0.16, PAL.quoin, wx, wy - 0.32, 1.50);
      for (const sx of [-0.36, 0.36]) b.box(0.14, 0.52, 0.05, PAL.oakMid, wx + sx, wy, 1.50);
    }
    b.windowLit(0.0, 2.18, -1.48, 0.50, 0.52, 0.08, 'z');
    b.windowLit(1.82, 1.65, 0, 0.50, 0.54, 0.08, 'x');
    b.windowLit(-1.82, 1.65, 0, 0.50, 0.54, 0.08, 'x');
    // Timber lean-to entrance porch awning
    b.box(1.42, 0.10, 0.96, PAL.slateDark, -0.45, 1.98, 1.90, 0, 'matte', 0.28);
    for (const px of [-1.05, 0.15]) b.box(0.11, 1.84, 0.11, PAL.oakDark, px, 0.94, 2.26);
  },

  kit_occitan_ostal_b(b) {
    // Detailed coursed stone lower floor + half-timbered upper solier loft with diagonal oak braces, shutters & dark slate roof
    b.box(3.84, 0.90, 3.12, PAL.stoneC, 0, -0.28, 0);
    b.box(3.56, 1.44, 2.84, PAL.stoneB, 0, 0.88, 0);
    b.stoneCourse(3.52, 1.40, 0.14, 0.16, 1.40, 6, 3);
    b.stoneCourse(3.52, 1.40, 0.14, 0.16, -1.40, 6, 3);
    b.stoneCourseX(2.80, 1.40, 0.14, 0.16, -1.76, 0, 5, 3);
    b.stoneCourseX(2.80, 1.40, 0.14, 0.16, 1.76, 0, 5, 3);
    b.cornerQuoins(1.82, 1.46, 0.16, 1.42, 4);
    // Corbeled oak jetty beams supporting overhanging half-timbered upper solier
    for (const bx of [-1.62, -0.82, 0, 0.82, 1.62]) b.box(0.14, 0.16, 3.24, PAL.oakDark, bx, 1.56, 0);
    b.box(3.78, 1.38, 3.06, PAL.plaster, 0, 2.28, 0);
    for (const sz of [-1.55, 1.55]) {
      b.box(3.86, 0.13, 0.09, PAL.oakDark, 0, 1.64, sz);
      b.box(3.86, 0.13, 0.09, PAL.oakDark, 0, 2.92, sz);
      for (const px of [-1.85, -0.92, 0, 0.92, 1.85]) b.box(0.11, 1.36, 0.09, PAL.oakDark, px, 2.28, sz);
      // Diagonal half-timber oak braces in outer bays
      b.box(0.09, 1.38, 0.07, PAL.oakMid, -1.38, 2.28, sz, 0, 'matte', 0, 0.56);
      b.box(0.09, 1.38, 0.07, PAL.oakMid, 1.38, 2.28, sz, 0, 'matte', 0, -0.56);
    }
    for (const sx of [-1.91, 1.91]) {
      b.box(0.09, 0.13, 3.14, PAL.oakDark, sx, 1.64, 0);
      b.box(0.09, 0.13, 3.14, PAL.oakDark, sx, 2.92, 0);
      for (const pz of [-1.48, 0, 1.48]) b.box(0.09, 1.36, 0.11, PAL.oakDark, sx, 2.28, pz);
      b.box(0.07, 1.38, 0.09, PAL.oakMid, sx, 2.28, -0.74, 0, 'matte', 0.58, 0);
      b.box(0.07, 1.38, 0.09, PAL.oakMid, sx, 2.28, 0.74, 0, 'matte', -0.58, 0);
    }
    b.prismZ(3.04, 0, [[-1.89, 2.96], [1.89, 2.96], [0, 4.24]], PAL.plasterWarm);
    b.gableRoof(3.84, 3.10, 2.94, 4.28, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.30, 0.26);
    b.box(0.56, 1.60, 0.56, PAL.stoneB, -1.20, 4.06, -0.75);
    b.box(0.68, 0.14, 0.68, PAL.quoin, -1.20, 4.90, -0.75);
    b.box(1.18, 1.56, 0.16, PAL.quoin, 0, 0.90, 1.44);
    b.box(0.96, 1.42, 0.14, PAL.oakDark, 0, 0.86, 1.48);
    b.windowLit(-1.15, 0.95, 1.48, 0.46, 0.48, 0.08, 'z');
    b.windowLit(1.15, 0.95, 1.48, 0.46, 0.48, 0.08, 'z');
    for (const wx of [-0.46, 0.46]) {
      b.windowLit(wx, 2.30, 1.58, 0.48, 0.54, 0.08, 'z');
      b.windowLit(wx, 2.30, -1.58, 0.48, 0.54, 0.08, 'z');
    }
    b.windowLit(1.94, 2.30, 0, 0.48, 0.54, 0.08, 'x');
    b.windowLit(-1.94, 2.30, 0, 0.48, 0.54, 0.08, 'x');
  },

  kit_alpine_buron_hut(b) {
    // Detailed coursed dry-stone highland shepherd/cheese buron hut
    b.box(3.04, 0.76, 2.50, PAL.stoneC, 0, -0.24, 0);
    b.box(2.86, 1.62, 2.32, PAL.stoneB, 0, 0.94, 0);
    b.stoneCourse(2.82, 1.56, 0.12, 0.14, 1.14, 5, 4);
    b.stoneCourse(2.82, 1.56, 0.12, 0.14, -1.14, 5, 4);
    b.stoneCourseX(2.28, 1.56, 0.12, 0.14, -1.41, 0, 4, 4);
    b.stoneCourseX(2.28, 1.56, 0.12, 0.14, 1.41, 0, 4, 4);
    b.cornerQuoins(1.46, 1.19, 0.14, 1.58, 4);
    b.prismZ(2.30, 0, [[-1.43, 1.74], [1.43, 1.74], [0, 2.68]], PAL.stoneA);
    b.gableRoof(2.92, 2.38, 1.72, 2.72, 0, PAL.slateDark, PAL.slateA, PAL.stoneC, 0.24, 0.24);
    b.box(0.46, 1.12, 0.46, PAL.stoneB, 0.95, 2.72, -0.45);
    b.box(0.84, 1.24, 0.12, PAL.oakDark, -0.35, 0.76, 1.19);
    b.box(0.98, 0.14, 0.18, PAL.quoin, -0.35, 1.42, 1.20);
    b.windowLit(0.68, 1.04, 1.19, 0.42, 0.42, 0.08, 'z');
  },

  kit_comus_bell_chapel(b) {
    // Richly detailed Romanesque stone chapel with coursed rubble masonry, corner quoins, buttresses, semicircular apse & twin clocher-mur bell-gable
    b.box(3.52, 0.95, 4.18, PAL.stoneC, 0, -0.30, 0.10);
    b.box(3.26, 2.18, 3.48, PAL.stoneB, 0, 1.24, 0.16);
    b.stoneCourse(3.22, 2.12, 0.12, 0.16, 1.88, 5, 4);
    b.stoneCourseX(3.42, 2.12, 0.12, 0.16, -1.61, 0.16, 6, 4);
    b.stoneCourseX(3.42, 2.12, 0.12, 0.16, 1.61, 0.16, 6, 4);
    b.cornerQuoins(1.66, 1.88, 0.16, 2.14, 5);
    for (const sx of [-1, 1]) for (const bz of [-0.90, 0.16, 1.22]) {
      b.box(0.24, 2.02, 0.30, PAL.stoneC, sx * 1.66, 1.15, bz);
      b.box(0.28, 0.14, 0.34, PAL.quoin, sx * 1.66, 2.18, bz);
    }
    // Semicircular apse with vertical pilasters & lancet window
    b.cyl(1.06, 1.12, 1.94, 14, PAL.stoneB, 0, 1.06, -1.58);
    b.cyl(1.12, 1.12, 0.14, 14, PAL.quoin, 0, 1.98, -1.58);
    b.cone(1.24, 0.84, 14, PAL.slateA, 0, 2.44, -1.58);
    b.windowLit(0, 1.18, -2.52, 0.24, 0.56, 0.10, 'z', PAL.quoin);
    b.prismZ(3.46, 0.16, [[-1.63, 2.32], [1.63, 2.32], [0, 3.36]], PAL.stoneA);
    b.gableRoof(3.30, 3.50, 2.30, 3.40, 0.16, PAL.slateA, PAL.slateB, PAL.stoneC, 0.24, 0.22);
    for (const bz of [-1.2, -0.3, 0.6, 1.5]) b.box(3.72, 0.09, 0.09, PAL.oakDark, 0, 2.26, bz);
    // Front twin clocher-mur bell-gable with arched recesses & bronze bells
    for (const px of [-0.78, 0, 0.78]) b.box(0.28, 1.12, 0.34, PAL.quoin, px, 3.18, 1.84);
    b.box(1.94, 0.22, 0.38, PAL.quoin, 0, 3.80, 1.84);
    b.prismZ(0.34, 1.84, [[-0.96, 3.88], [0.96, 3.88], [0, 4.52]], PAL.stoneA);
    for (const bx of [-0.38, 0.38]) {
      b.cyl(0.08, 0.17, 0.30, 8, 0xb08b46, bx, 3.34, 1.84, 0, 0, 0, 'metal');
      b.box(0.46, 0.12, 0.38, PAL.stoneA, bx, 3.68, 1.84);
    }
    // Recessed arched oak portal with cut-stone voussoirs & iron hinges on +Z
    b.box(1.22, 1.62, 0.16, PAL.quoin, 0, 0.94, 1.88);
    b.box(0.94, 1.46, 0.12, PAL.oakDark, 0, 0.88, 1.92);
    for (const hy of [0.56, 1.24]) b.box(0.84, 0.05, 0.04, PAL.iron, 0, hy, 1.99, 0, 'metal');
    b.box(1.36, 0.14, 0.36, PAL.quoin, 0, 0.08, 1.92);
    for (const wz of [-0.35, 0.68]) {
      b.windowLit(-1.66, 1.38, wz, 0.30, 0.62, 0.08, 'x', PAL.quoin);
      b.windowLit(1.66, 1.38, wz, 0.30, 0.62, 0.08, 'x', PAL.quoin);
    }
  },

  kit_valfoix_parish_church(b) {
    // Masterpiece Occitan Gothic/Romanesque parish church matching older bldg_* detail (X=[-2.18,2.18], Z=[-2.96,2.74], Y=[-0.8,8.76])
    b.box(4.36, 0.95, 5.60, PAL.greyC, 0, -0.32, -0.06);
    b.box(4.22, 3.06, 5.04, PAL.stoneB, 0, 1.66, 0.12);
    // Coursed multi-tone Pyrenean ashlar & rubble stone blocks on all 4 nave faces + alternating corner quoins
    b.stoneCourse(4.16, 2.94, 0.14, 0.18, 2.62, 6, 5, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin]);
    b.stoneCourse(4.16, 2.94, 0.14, 0.18, -2.38, 6, 5, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin]);
    b.stoneCourseX(4.96, 2.94, 0.14, 0.18, -2.09, 0.12, 7, 5, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin]);
    b.stoneCourseX(4.96, 2.94, 0.14, 0.18, 2.09, 0.12, 7, 5, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin]);
    b.cornerQuoins(2.14, 2.64, 0.18, 2.96, 7);
    // Moulded base plinth & eaves cornice + stepped Gothic side buttresses with sloped stone weatherings
    b.box(4.34, 0.24, 5.18, PAL.quoin, 0, 0.22, 0.12);
    b.box(4.34, 0.16, 5.18, PAL.quoin, 0, 3.16, 0.12);
    for (const sx of [-1, 1]) for (const bz of [-1.72, 0.12, 1.96]) {
      b.box(0.28, 2.86, 0.40, PAL.stoneA, sx * 2.06, 1.56, bz);
      b.box(0.32, 0.16, 0.44, PAL.quoin, sx * 2.06, 1.52, bz);
      b.box(0.32, 0.18, 0.44, PAL.quoin, sx * 2.06, 3.04, bz);
    }
    b.prismZ(5.02, 0.12, [[-2.12, 3.18], [2.12, 3.18], [0, 4.55]], PAL.stoneA);
    b.gableRoof(4.24, 5.06, 3.16, 4.60, 0.12, PAL.slateA, PAL.slateB, PAL.stoneC, 0.22, 0.20);
    for (const bz of [-2.0, -1.0, 0.0, 1.0, 2.0]) b.box(4.36, 0.10, 0.10, PAL.oakDark, 0, 3.10, bz);
    // Recessed arched front portal (+Z face) with cut-stone voussoirs, double oak doors, wrought-iron hinges & circular oculus rose window!
    b.box(1.56, 2.02, 0.20, PAL.quoin, 0, 1.12, 2.62);
    b.box(1.16, 1.80, 0.16, PAL.oakDark, 0, 1.02, 2.66);
    b.box(0.06, 1.80, 0.04, PAL.oakMid, 0, 1.02, 2.74);
    for (const hy of [0.58, 1.10, 1.60]) b.box(1.06, 0.055, 0.04, PAL.iron, 0, hy, 2.74, 0, 'metal');
    for (let k = -3; k <= 3; k++) {
      const a = (k / 3) * 1.18;
      b.box(0.24, 0.22, 0.24, k === 0 ? PAL.quoin : PAL.stoneA, Math.sin(a) * 0.72, 1.72 + Math.cos(a) * 0.56, 2.64, 0, 'matte', 0, -a);
    }
    b.box(1.86, 0.14, 0.24, PAL.quoin, 0, 0.08, 2.64);
    // Front circular stained-glass oculus window above portal
    b.cyl(0.50, 0.50, 0.16, 12, PAL.quoin, 0, 3.24, 2.64, Math.PI * 0.5);
    b.cyl(0.38, 0.38, 0.18, 12, 0xffcc70, 0, 3.24, 2.65, Math.PI * 0.5, 0, 0, 'emissive');
    b.box(0.76, 0.06, 0.22, PAL.stoneC, 0, 3.24, 2.65);
    b.box(0.06, 0.76, 0.22, PAL.stoneC, 0, 3.24, 2.65);
    // Tall arched Gothic side lancet windows with stone surrounds, mullions & sills
    for (const wz of [-0.82, 1.04]) {
      for (const sx of [-1, 1]) {
        b.box(0.14, 1.18, 0.66, PAL.quoin, sx * 2.12, 1.88, wz);
        b.windowLit(sx * 2.14, 1.88, wz, 0.44, 0.96, 0.08, 'x', PAL.stoneC);
        b.box(0.22, 0.10, 0.74, PAL.quoin, sx * 2.14, 1.28, wz);
      }
    }
    // 3-Stage Square Bell-Tower (-Z end) with coursed masonry, quoins, twin arched belfry louvres, bronze bells, cornice & dormer spire!
    b.box(1.94, 5.46, 1.94, PAL.stoneB, 0, 2.86, -1.96);
    b.stoneCourse(1.90, 4.10, 0.12, 0.20, -2.90, 4, 6, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin]);
    b.stoneCourseX(1.90, 4.10, 0.12, 0.20, -0.95, -1.96, 4, 6, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin]);
    b.stoneCourseX(1.90, 4.10, 0.12, 0.20, 0.95, -1.96, 4, 6, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin]);
    for (const ry of [3.20, 4.35, 5.56]) b.box(2.08, 0.16, 2.08, PAL.quoin, 0, ry, -1.96);
    // Twin arched belfry bell openings on all 4 tower faces + bronze bell inside
    for (const sz of [-1, 1]) for (const bx of [-0.42, 0.42]) {
      b.box(0.36, 0.88, 0.16, PAL.slateDark, bx, 4.95, -1.96 + sz * 0.94);
      b.box(0.42, 0.10, 0.18, PAL.quoin, bx, 4.48, -1.96 + sz * 0.95);
    }
    for (const sx of [-1, 1]) for (const bz of [-0.42, 0.42]) {
      b.box(0.16, 0.88, 0.36, PAL.slateDark, sx * 0.94, 4.95, -1.96 + bz);
      b.box(0.18, 0.10, 0.42, PAL.quoin, sx * 0.95, 4.48, -1.96 + bz);
    }
    b.cyl(0.16, 0.28, 0.44, 10, 0xb89048, 0, 4.86, -1.96, 0, 0, 0, 'metal');
    // Stepped dark-slate bell spire with small gable lucarnes & iron cross finial
    b.cone(1.50, 2.75, 4, PAL.slateDark, 0, 6.96, -1.96, 0, Math.PI * 0.25);
    b.box(0.46, 0.48, 0.42, PAL.slateB, 0, 6.32, -1.16);
    b.box(0.46, 0.48, 0.42, PAL.slateB, 0, 6.32, -2.76);
    b.box(0.06, 0.56, 0.06, PAL.iron, 0, 8.48, -1.96, 0, 'metal');
    b.box(0.34, 0.06, 0.06, PAL.iron, 0, 8.56, -1.96, 0, 'metal');
  },

  kit_castellas_garrison_hall(b) {
    // Inner bailey rectangular coursed-stone hall/chapel with quoins & rear windows
    b.box(4.86, 0.85, 3.24, PAL.stoneC, 0, -0.25, 0);
    b.box(4.62, 2.48, 2.98, PAL.stoneB, 0, 1.40, 0);
    b.stoneCourse(4.56, 2.42, 0.14, 0.18, 1.48, 7, 5);
    b.stoneCourse(4.56, 2.42, 0.14, 0.18, -1.48, 7, 5);
    b.cornerQuoins(2.34, 1.52, 0.18, 2.44, 6);
    for (const sx of [-1.5, 0, 1.5]) {
      b.box(0.34, 2.35, 0.24, PAL.stoneB, sx, 1.32, 1.56);
      b.box(0.34, 2.35, 0.24, PAL.stoneB, sx, 1.32, -1.56);
    }
    b.prismZ(2.96, 0, [[-2.31, 2.62], [2.31, 2.62], [0, 3.85]], PAL.stoneA);
    b.gableRoof(4.66, 3.00, 2.60, 3.88, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.28, 0.24);
    b.box(1.06, 1.56, 0.14, PAL.oakDark, 0, 0.92, 1.53);
    b.windowLit(-1.12, 1.56, 1.54, 0.42, 0.64, 0.08, 'z', PAL.stoneC);
    b.windowLit(1.12, 1.56, 1.54, 0.42, 0.64, 0.08, 'z', PAL.stoneC);
    b.windowLit(-0.85, 1.56, -1.54, 0.42, 0.64, 0.08, 'z', PAL.stoneC);
    b.windowLit(0.85, 1.56, -1.54, 0.42, 0.64, 0.08, 'z', PAL.stoneC);
  },

  kit_castellas_timber_stables(b) {
    // Open-fronted timber lean-to castle stables & supply shed
    b.box(4.52, 0.45, 2.32, PAL.stoneC, 0, -0.14, 0);
    b.box(4.40, 2.15, 0.18, PAL.oakDark, 0, 1.15, -1.04);
    for (const sx of [-2.12, 2.12]) b.box(0.18, 1.95, 2.16, PAL.oakDark, sx, 1.05, 0);
    for (const px of [-2.08, -0.70, 0.70, 2.08]) b.box(0.16, 1.85, 0.16, PAL.oakMid, px, 0.96, 1.02);
    b.box(4.78, 0.14, 2.68, PAL.oakMid, 0, 2.12, 0.02, 0, 'matte', 0.24);
    // Hay bales & barrels tucked inside
    b.box(0.95, 0.68, 0.85, 0xc79e44, -1.25, 0.42, -0.35);
    b.cyl(0.28, 0.28, 0.66, 10, PAL.oakLight, 1.25, 0.42, -0.45);
    b.cyl(0.28, 0.28, 0.66, 10, PAL.oakLight, 1.68, 0.42, -0.25);
  },

  kit_castellas_cistern(b) {
    // Vaulted semicircular limestone rainwater cistern in castle bailey
    b.box(2.24, 0.56, 1.82, PAL.stoneC, 0, -0.12, 0);
    b.box(2.04, 0.82, 1.62, PAL.stoneA, 0, 0.56, 0);
    b.cyl(0.80, 0.80, 1.98, 12, PAL.stoneB, 0, 0.98, 0, 0, 0, Math.PI * 0.5);
    b.box(0.76, 0.78, 0.16, PAL.oakDark, 0, 0.58, 0.84);
    b.box(0.92, 0.14, 0.24, PAL.quoin, 0, 1.02, 0.86);
  },

  kit_foix_banner_pole(b) {
    b.cyl(0.18, 0.24, 0.42, 8, PAL.stoneB, 0, 0.15, 0);
    b.foixFlag(0, 0.30, 0, 3.35, 1);
  },

  kit_wool_dye_vats(b) {
    // 4 round stone Pyrenean wool-dyeing vats filled with indigo, madder, saffron & woad
    const specs = [[-0.82, -0.42, 0.52, 0x30508c], [0.76, -0.48, 0.48, 0x9e323c], [-0.22, 0.68, 0.56, 0xd49c30], [0.92, 0.58, 0.44, 0x457c68]];
    for (const [vx, vz, r, col] of specs) {
      b.cyl(r + 0.08, r + 0.12, 0.68, 12, PAL.stoneB, vx, 0.28, vz);
      b.cyl(r, r, 0.58, 12, PAL.stoneC, vx, 0.30, vz);
      b.cyl(r - 0.05, r - 0.05, 0.08, 12, col, vx, 0.56, vz, 0, 0, 0, 'water');
    }
  },

  kit_wool_drying_rack(b) {
    for (const sx of [-1.15, 1.15]) {
      b.box(0.10, 1.56, 0.10, PAL.oakDark, sx, 0.72, -0.26, 0, 'matte', 0.22);
      b.box(0.10, 1.56, 0.10, PAL.oakDark, sx, 0.72, 0.26, 0, 'matte', -0.22);
    }
    b.box(2.58, 0.10, 0.10, PAL.oakMid, 0, 1.42, 0);
    // Colorful dyed wool blankets draped over the rail
    const cloths = [[-0.72, 0xb33834], [0, 0xd4a438], [0.72, 0x385e96]];
    for (const [cx, col] of cloths) {
      b.box(0.58, 0.92, 0.16, col, cx, 0.98, 0);
    }
  },

  kit_parish_stone_cross(b) {
    b.box(1.92, 0.24, 1.92, PAL.stoneC, 0, 0.08, 0);
    b.box(1.42, 0.26, 1.42, PAL.stoneB, 0, 0.32, 0);
    b.box(0.92, 0.28, 0.92, PAL.stoneA, 0, 0.58, 0);
    b.box(0.28, 2.25, 0.28, PAL.quoin, 0, 1.82, 0);
    b.box(1.06, 0.24, 0.24, PAL.quoin, 0, 2.48, 0);
    // Low weathered stone burial ledger slab beside the churchyard cross (media_1798584396571_80e2574f.jpg!)
    b.box(0.88, 0.22, 1.72, PAL.stoneB, 1.15, 0.09, 0.45, 0.08);
    b.box(0.76, 0.08, 1.58, PAL.quoin, 1.15, 0.22, 0.45, 0.08);
  },

  kit_cliff_watch_cairn(b) {
    b.cyl(1.12, 1.38, 0.62, 9, PAL.stoneC, 0, 0.22, 0);
    b.cyl(0.84, 1.08, 0.64, 9, PAL.stoneB, 0, 0.82, 0);
    b.cyl(0.56, 0.80, 0.60, 8, PAL.stoneA, 0, 1.42, 0);
    b.cyl(0.26, 0.52, 0.52, 8, PAL.quoin, 0, 1.96, 0);
  },

  kit_prat_cremats_stele(b) {
    // Carved Occitan discoidal stele of Prat dels Cremats (1244)
    b.box(1.16, 0.26, 0.92, PAL.stoneC, 0, 0.08, 0);
    b.box(0.62, 1.38, 0.34, PAL.stoneA, 0, 0.88, 0);
    b.cyl(0.52, 0.52, 0.32, 12, PAL.quoin, 0, 1.72, 0, Math.PI * 0.5);
    b.box(0.58, 0.10, 0.38, PAL.stoneC, 0, 1.72, 0);
    b.box(0.10, 0.58, 0.38, PAL.stoneC, 0, 1.72, 0);
  },

  kit_inquisition_pavilion(b) {
    // Large cream-and-crimson striped Inquisition command pavilion with Foix banners
    b.cyl(2.26, 2.38, 1.88, 12, PAL.plaster, 0, 0.92, 0);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.box(0.58, 1.90, 0.12, PAL.foixRed, Math.cos(a) * 2.30, 0.92, Math.sin(a) * 2.30, -a + Math.PI * 0.5);
    }
    b.cone(2.68, 1.95, 12, PAL.plasterWarm, 0, 2.82, 0);
    b.cone(1.42, 1.05, 12, PAL.foixRed, 0, 3.28, 0);
    b.foixFlag(0, 3.65, 0, 1.15, 1);
    b.foixFlag(-2.45, 0, 1.65, 3.15, 1);
    b.foixFlag(2.45, 0, 1.65, 3.15, -1);
  },

  kit_stone_signal_brazier(b) {
    b.box(1.62, 0.36, 1.62, PAL.stoneC, 0, 0.14, 0);
    b.box(1.16, 0.96, 1.16, PAL.stoneA, 0, 0.78, 0);
    b.brazierFire(0, 1.24, 0, 1.35);
  },

  kit_smuggler_cliff_shelter(b) {
    // Recessed timber shelter awning + supply crates for Gorges de la Frau
    b.box(3.38, 0.24, 2.12, PAL.stoneC, 0, 0.04, 0);
    for (const px of [-1.45, 1.45]) {
      b.box(0.14, 2.12, 0.14, PAL.oakDark, px, 1.06, -0.82);
      b.box(0.14, 1.72, 0.14, PAL.oakDark, px, 0.86, 0.82);
    }
    b.box(3.56, 0.12, 2.28, PAL.oakMid, 0, 1.94, 0, 0, 'matte', 0.24);
    b.box(0.76, 0.62, 0.68, PAL.oakLight, -0.88, 0.44, -0.22, 0.15);
    b.cyl(0.28, 0.28, 0.72, 10, PAL.oakMid, 0.86, 0.48, -0.28);
    b.cyl(0.26, 0.26, 0.68, 10, PAL.oakDark, 0.38, 0.46, -0.45);
  },

  kit_thermal_stepped_pool(b) {
    // Stepped stone Bassin des Ladres thermal pool filled with glowing turquoise steaming spring water!
    const sz = 5.4;
    b.box(sz + 0.8, 0.56, sz + 0.8, PAL.stoneC, 0, -0.18, 0);
    // Four perimeter stone rims with stepped inward stairs
    for (const s of [-1, 1]) {
      b.box(sz + 0.6, 0.58, 0.78, PAL.stoneA, 0, 0.26, s * (sz * 0.5));
      b.box(0.78, 0.58, sz - 0.8, PAL.stoneA, s * (sz * 0.5), 0.26, 0);
      b.box(sz - 0.8, 0.32, 0.46, PAL.quoin, 0, 0.14, s * (sz * 0.5 - 0.62));
      b.box(0.46, 0.32, sz - 1.6, PAL.quoin, s * (sz * 0.5 - 0.62), 0.14, 0);
    }
    b.box(sz - 1.2, 0.12, sz - 1.2, 0x1d6870, 0, 0.02, 0);
    b.box(sz - 1.1, 0.10, sz - 1.1, 0x3ec8cf, 0, 0.28, 0, 0, 'water');
  },

  kit_thermal_arcaded_hospice(b) {
    // Rich 2-story 4-arch vaulted stone bathhouse hospice facing the Bassin des Ladres (X=[-3.16,3.16], Z=[-1.82,1.82])
    b.box(6.32, 0.92, 3.64, PAL.stoneC, 0, -0.30, 0);
    // Ground-floor vaulted 4-arch colonnade along +Z + recessed inner bathhouse wall with oak portal & glowing arcade windows
    b.box(6.18, 2.02, 0.46, PAL.stoneB, 0, 1.12, -1.52);
    b.box(5.92, 2.00, 0.24, PAL.stoneB, 0, 1.10, 0.42);
    b.box(1.06, 1.62, 0.14, PAL.oakDark, 0, 0.92, 0.56);
    for (const hy of [0.58, 1.28]) b.box(0.94, 0.05, 0.04, PAL.iron, 0, hy, 0.64, 0, 'metal');
    for (const wx of [-2.12, -1.04, 1.04, 2.12]) b.windowLit(wx, 1.18, 0.56, 0.46, 0.56, 0.08, 'z', PAL.quoin);
    for (const sx of [-1, 1]) {
      b.box(0.44, 2.02, 3.46, PAL.stoneA, sx * 2.90, 1.12, 0);
      b.stoneCourseX(3.38, 1.94, 0.12, 0.14, sx * 3.10, 0, 5, 4);
    }
    // 5 ashlar arcade piers with molded bases & capitals + 4 true semicircular stone voussoir arches!
    for (const px of [-2.90, -1.45, 0, 1.45, 2.90]) {
      b.box(0.42, 1.68, 0.46, PAL.quoin, px, 0.94, 1.54);
      b.box(0.50, 0.16, 0.54, PAL.stoneA, px, 0.16, 1.54);
      b.box(0.52, 0.16, 0.54, PAL.quoin, px, 1.76, 1.54);
    }
    for (const bayX of [-2.175, -0.725, 0.725, 2.175]) {
      for (let k = -3; k <= 3; k++) {
        const a = (k / 3) * 1.22;
        b.box(0.24, 0.22, 0.46, k === 0 ? PAL.quoin : PAL.stoneA, bayX + Math.sin(a) * 0.56, 1.62 + Math.cos(a) * 0.48, 1.54, 0, 'matte', 0, -a);
      }
    }
    b.box(6.28, 0.22, 0.52, PAL.quoin, 0, 2.14, 1.54);
    // Coursed stone upper hospice floor with corner quoins, timber-shuttered windows & dark slate roof
    b.box(6.20, 1.58, 3.48, PAL.stoneB, 0, 2.96, 0);
    b.stoneCourse(6.14, 1.50, 0.12, 2.22, 1.72, 9, 3);
    b.stoneCourse(6.14, 1.50, 0.12, 2.22, -1.72, 9, 3);
    b.stoneCourseX(3.42, 1.50, 0.12, 2.22, -3.08, 0, 5, 3);
    b.stoneCourseX(3.42, 1.50, 0.12, 2.22, 3.08, 0, 5, 3);
    b.cornerQuoins(3.12, 1.76, 2.20, 1.56, 4);
    b.prismZ(3.46, 0, [[-3.10, 3.74], [3.10, 3.74], [0, 5.10]], PAL.stoneA);
    b.gableRoof(6.24, 3.52, 3.72, 5.14, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.24, 0.22);
    for (const bx of [-2.4, -1.2, 0, 1.2, 2.4]) b.box(0.11, 0.11, 3.82, PAL.oakDark, bx, 3.68, 0);
    for (const wx of [-2.10, -0.70, 0.70, 2.10]) {
      b.windowLit(wx, 2.96, 1.78, 0.48, 0.64, 0.08, 'z', PAL.stoneC);
      b.box(0.66, 0.08, 0.16, PAL.quoin, wx, 2.58, 1.80);
      for (const sx of [-0.36, 0.36]) b.box(0.14, 0.62, 0.05, PAL.oakMid, wx + sx, 2.96, 1.80);
    }
    b.box(0.64, 1.58, 0.64, PAL.stoneB, -2.2, 4.86, -0.82);
    b.box(0.76, 0.14, 0.76, PAL.quoin, -2.2, 5.66, -0.82);
  },

  kit_stone_millrace_flume(b) {
    // Twin stone retaining channel walls & stone weir framing the waterwheel millstream
    for (const sx of [-1.15, 1.15]) b.box(0.58, 1.85, 5.60, PAL.greyB, sx, 0.12, 0);
    for (const sx of [-1.15, 1.15]) b.box(0.66, 0.16, 5.66, PAL.quoin, sx, 1.08, 0);
    b.box(2.15, 0.56, 0.44, PAL.greyC, 0, -0.18, -2.52);
    b.box(1.92, 0.08, 5.45, 0x76d6e2, 0, 0.14, 0, 0, 'water');
  },

  kit_granary_cellar_portal(b) {
    // Curved/stepped stone retaining portal wall with heavy arched oak cellar doorway (Hearth #3)
    b.box(4.65, 2.85, 1.65, PAL.stoneB, 0, 1.15, -0.35);
    b.box(4.78, 0.24, 1.76, PAL.quoin, 0, 2.64, -0.35);
    for (const sx of [-1, 1]) b.box(0.42, 1.98, 0.46, PAL.quoin, sx * 0.88, 1.00, 0.54);
    b.box(2.24, 0.36, 0.48, PAL.quoin, 0, 2.12, 0.54);
    b.box(1.38, 1.92, 0.16, PAL.oakDark, 0, 0.98, 0.44);
    for (const hy of [0.55, 1.38]) b.box(1.30, 0.08, 0.04, PAL.iron, 0, hy, 0.54, 0, 'metal');
  },

  kit_smelting_furnace_kiln(b) {
    // Roman silver-smelting stone bloomery furnace with glowing orange coals & chimney
    b.box(2.35, 1.65, 2.12, PAL.greyB, 0, 0.68, 0);
    b.cyl(0.58, 0.88, 2.25, 8, PAL.greyC, 0, 2.48, -0.12);
    b.box(0.92, 0.82, 0.22, 0xff6e1f, 0, 0.52, 1.04, 0, 'emissive');
    b.box(1.24, 0.22, 0.42, PAL.quoin, 0, 1.02, 1.06);
    b.box(1.42, 0.24, 0.72, PAL.darkStone, 0, 0.12, 1.34);
  },

  kit_abbey_ruined_nave(b) {
    // Soaring Gothic Cistercian abbey ruined nave matching 15_sunken_abbey_angled.jpg
    // Preserves exact footprint X=[-4.35..5.85], Z=[-2.72..2.72], deep plinth to -0.85
    // Foundation & nave floor slab
    b.box(9.85, 1.00, 5.24, PAL.abbeyC, 0.72, -0.35, 0);
    b.box(8.10, 0.14, 3.60, PAL.abbeyB, 0.05, 0.08, 0);

    // === TALL INTACT WEST GABLE FACADE ON -X END (x = -3.86) ===
    // Flanking stepped Gothic corner buttress piers (staying strictly inside [-4.35..5.85, -2.72..2.72])
    for (const sz of [-1, 1]) {
      b.box(0.68, 5.55, 0.54, PAL.abbeyA, -3.86, 2.75, sz * 2.38);
      b.box(0.84, 3.20, 0.60, PAL.abbeyB, -3.90, 1.60, sz * 2.36);
      b.box(0.74, 0.24, 0.62, PAL.quoin, -3.88, 3.24, sz * 2.36);
      b.box(0.62, 0.22, 0.56, PAL.quoin, -3.86, 5.58, sz * 2.38);
      // Corner pinnacle spires
      b.cone(0.28, 0.92, 4, PAL.abbeyA, -3.86, 6.14, sz * 2.38, 0, Math.PI * 0.25);
    }
    // Lower west facade flanking portal jamb walls + pointed Gothic doorway arch
    for (const sz of [-1, 1]) {
      b.box(0.56, 5.45, 1.48, PAL.abbeyA, -3.84, 2.72, sz * 1.62);
      b.box(0.68, 2.35, 0.34, PAL.quoin, -3.88, 1.18, sz * 0.92);
    }
    // Recessed dark portal opening + pointed arch hoodmould
    b.box(0.36, 2.25, 1.56, PAL.abbeyDark, -3.76, 1.12, 0);
    b.box(0.76, 0.22, 2.15, PAL.abbeyB, -3.90, 0.08, 0);
    for (let k = -4; k <= 4; k++) {
      const a = (k / 4) * 1.15;
      const py = 2.02 + Math.cos(a) * 0.52 + (1 - Math.abs(k) / 4) * 0.24;
      const pz = Math.sin(a) * 0.86;
      b.box(0.66, 0.26, 0.28, k === 0 ? PAL.quoin : PAL.abbeyA, -3.88, py, pz, 0, 'matte', a * 0.8);
    }
    // Mid-spandrel masonry around & above the Rose Window
    b.box(0.54, 0.58, 4.40, PAL.abbeyA, -3.84, 2.86, 0);
    b.box(0.54, 0.48, 4.40, PAL.abbeyB, -3.84, 5.42, 0);
    for (const sz of [-1, 1]) {
      b.box(0.54, 2.15, 0.95, PAL.abbeyA, -3.84, 4.18, sz * 1.72);
    }
    // === CIRCULAR STONE TRACERIED ROSE WINDOW (center x=-3.84, y=4.18, z=0, R=1.12) ===
    const roseY = 4.18, roseR = 1.12;
    // Recessed dark window backdrop disc so tracery reads sharply from both sides
    b.cyl(roseR - 0.06, roseR - 0.06, 0.16, 16, PAL.abbeyDark, -3.84, roseY, 0, 0, 0, Math.PI * 0.5);
    // Outer stone circular ring (16 segments)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const cy = roseY + Math.cos(a) * roseR;
      const cz = Math.sin(a) * roseR;
      b.box(0.62, 0.24, 0.46, k % 2 === 0 ? PAL.quoin : PAL.abbeyA, -3.84, cy, cz, 0, 'matte', a);
    }
    // Inner circular tracery ring & central stone hub
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const midR = roseR * 0.56;
      b.box(0.36, 0.09, 0.34, PAL.quoin, -3.84, roseY + Math.cos(a) * midR, Math.sin(a) * midR, 0, 'matte', a);
      // 12 radial stone wheel spokes
      const spR = roseR * 0.54;
      b.box(0.34, roseR * 0.92, 0.085, PAL.abbeyA, -3.84, roseY + Math.cos(a) * spR * 0.96, Math.sin(a) * spR * 0.96, 0, 'matte', a);
    }
    b.cyl(0.24, 0.24, 0.44, 12, PAL.quoin, -3.84, roseY, 0, 0, 0, Math.PI * 0.5);

    // Tall triangular West Gable peak (y = 5.45 .. 8.48) with stone coping & upper lancet window
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-2.34, 5.45);
    gableShape.lineTo(2.34, 5.45);
    gableShape.lineTo(0, 8.48);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.52, bevelEnabled: false });
    gableGeo.rotateY(Math.PI * 0.5);
    gableGeo.translate(-4.10, 0, 0);
    gableGeo.computeVertexNormals();
    b.buckets.matte.push({ geo: gableGeo, rgb: hexToLinRgb(PAL.abbeyA) });
    // Upper gable lancet opening & stone coping rafters + apex finial
    b.box(0.60, 0.92, 0.44, PAL.abbeyDark, -3.84, 6.62, 0);
    b.box(0.66, 0.14, 0.62, PAL.quoin, -3.84, 6.12, 0);
    const gSlope = Math.atan2(3.03, 2.34);
    const gLen = Math.hypot(3.03, 2.34) + 0.22;
    b.box(0.68, 0.22, gLen, PAL.quoin, -3.84, 7.02, -1.18, 0, 'matte', gSlope);
    b.box(0.68, 0.22, gLen, PAL.quoin, -3.84, 7.02, 1.18, 0, 'matte', -gSlope);
    b.box(0.32, 0.46, 0.32, PAL.quoin, -3.84, 8.60, 0);

    // === NAVE CLERESTORY WALLS, POINTED LANCETS & SOARING FLYING BUTTRESSES ===
    const bayX = [-2.25, -0.55, 1.15, 2.85];
    for (const sz of [-1, 1]) {
      // Lower side-aisle outer wall
      b.box(7.55, 2.38, 0.42, PAL.abbeyB, 0.15, 1.22, sz * 2.34);
      // Low dark-slate pitched side-aisle roof connecting outer aisle wall to clerestory
      b.box(7.40, 0.14, 0.88, PAL.slateA, 0.15, 2.66, sz * 2.02, 0, 'matte', sz * 0.42);
      // Inner nave clerestory piers & arched clerestory bays
      for (let bi = 0; bi < bayX.length; bi++) {
        const px = bayX[bi];
        const colH = bi < 3 ? 5.25 : 4.65;
        // Inner clerestory pier
        b.box(0.54, colH, 0.48, PAL.abbeyA, px, colH * 0.5 + 0.05, sz * 1.66);
        // Outer Gothic buttress pier (z = ±2.40 -> edge ±2.69 <= 2.72)
        const bH = bi < 3 ? 4.35 : 3.75;
        b.box(0.52, bH, 0.50, PAL.abbeyA, px, bH * 0.5 + 0.05, sz * 2.40);
        b.box(0.58, 0.18, 0.56, PAL.quoin, px, bH + 0.10, sz * 2.40);
        b.cone(0.24, 0.72, 4, PAL.abbeyA, px, bH + 0.54, sz * 2.40, 0, Math.PI * 0.25);
        // Soaring Gothic flying buttress arch leaping inward from outer pier to clerestory wall!
        const flyY = bH - 0.52;
        b.box(0.32, 0.34, 1.12, PAL.quoin, px, flyY + 0.44, sz * 2.06, 0, 'matte', sz * 0.64);
        b.box(0.26, 0.20, 0.96, PAL.abbeyB, px, flyY + 0.12, sz * 2.08, 0, 'matte', sz * 0.46);
        // Ruined transverse nave vault rib stubs curving upward into open sky
        if (bi < 3) {
          b.box(0.26, 0.32, 1.25, PAL.abbeyB, px, colH + 0.25, sz * 1.28, 0, 'matte', -sz * 0.62);
        }
      }
      // Upper clerestory spandrels & pointed window arches between piers
      const midX = [-3.10, -1.40, 0.30, 2.00];
      for (let mi = 0; mi < midX.length; mi++) {
        const mx = midX[mi];
        const topH = mi < 3 ? 5.18 : 4.25;
        // Lower sill wall & upper pointed arch lintel leaving tall Gothic lancet openings
        b.box(1.22, 2.55, 0.40, PAL.abbeyB, mx, 1.32, sz * 1.66);
        b.box(1.24, 0.56, 0.42, PAL.abbeyA, mx, topH - 0.24, sz * 1.66);
        // Pointed arch haunches inside each clerestory window
        b.box(0.56, 0.24, 0.44, PAL.quoin, mx - 0.26, topH - 0.68, sz * 1.66, 0, 'matte', 0, 0.62);
        b.box(0.56, 0.24, 0.44, PAL.quoin, mx + 0.26, topH - 0.68, sz * 1.66, 0, 'matte', 0, -0.62);
        // Side-aisle pointed lancet dark recess
        b.box(0.68, 1.35, 0.46, PAL.abbeyDark, mx, 1.28, sz * 2.36);
      }
      // Jagged broken masonry teeth along clerestory parapet
      for (let ti = 0; ti < 6; ti++) {
        const tx = -3.2 + ti * 1.25;
        const th = 0.25 + ((ti * 37) % 5) * 0.10;
        b.box(0.68, th, 0.44, ti % 2 === 0 ? PAL.quoin : PAL.abbeyB, tx, 5.28 + th * 0.45 - (ti > 4 ? 0.55 : 0), sz * 1.66);
      }
    }

    // === BROKEN RUINED EASTERN APSE CHANCEL (x = 3.85..5.78, z in [-2.35..2.35]) ===
    for (let k = -3; k <= 3; k++) {
      const a = k * 0.44;
      const ax = 4.05 + Math.cos(a) * 1.48;
      const az = Math.sin(a) * 2.02;
      const ah = 3.45 - Math.abs(k) * 0.34 + (k === 0 ? 0.55 : 0);
      b.box(0.56, ah, 0.68, k % 2 === 0 ? PAL.abbeyA : PAL.abbeyB, ax, ah * 0.5 + 0.04, az, -a);
      if (Math.abs(k) <= 2) {
        b.box(0.32, 0.42, 0.38, PAL.quoin, ax, ah + 0.18, az, -a);
      }
    }
    // Fallen stone masonry blocks inside ruined east choir
    b.box(0.75, 0.42, 0.58, PAL.abbeyB, 3.65, 0.24, -0.55, 0.42);
    b.box(0.64, 0.36, 0.52, PAL.abbeyC, 4.15, 0.20, 0.72, -0.35);
  },

  kit_watchtower_beacon_plinth(b) {
    // Stepped dark-stone pyramid dais with 4 cardinal carved stone stair flights & 4 blazing corner braziers
    b.box(6.60, 0.42, 6.60, PAL.darkStone, 0, 0.08, 0);
    b.box(5.60, 0.36, 5.60, PAL.greyC, 0, 0.46, 0);
    b.box(4.60, 0.34, 4.60, PAL.greyB, 0, 0.80, 0);
    // 4 cardinal 5-step carved ashlar stair flights (+Z, -Z, +X, -X) nestled between corner braziers
    const stepW = 2.40;
    for (let s = 0; s < 5; s++) {
      const u = (s + 1) / 5;
      const topY = 0.20 + (0.97 - 0.20) * (s / 4);
      const botY = -0.14;
      const h = topY - botY;
      const cy = (topY + botY) * 0.5;
      const d = 3.34 - s * 0.26;
      const tread = 0.34;
      const col = s % 2 === 0 ? PAL.greyB : PAL.greyC;
      b.box(stepW, h, tread, col, 0, cy, d);
      b.box(stepW, h, tread, col, 0, cy, -d);
      b.box(tread, h, stepW, col, d, cy, 0);
      b.box(tread, h, stepW, col, -d, cy, 0);
    }
    // Low stone stair cheek-curbs framing all 4 flights
    for (const side of [-1, 1]) {
      for (const sgn of [-1, 1]) {
        b.box(0.18, 0.62, 1.30, PAL.quoin, side * (stepW * 0.5 + 0.09), 0.38, sgn * 2.86);
        b.box(1.30, 0.62, 0.18, PAL.quoin, sgn * 2.86, 0.38, side * (stepW * 0.5 + 0.09));
      }
    }
    for (const sx of [-2.45, 2.45]) for (const sz of [-2.45, 2.45]) b.brazierFire(sx, 0.64, sz, 1.05);
  },

  // === 4. SCULPTED WEATHERED BLOCKY STRATIFIED PYRENEAN LIMESTONE CLIFFS, CANYONS, ARCH & WALKABLE TIERS ===
  kit_limestone_cliff_face(b) {
    // Chiseled angular weathered warm-grey limestone bluff outcrop (Montaillou bluffs, Crossroads, Abbey)
    // ZERO pointed cones, ZERO floating green strips! Flush olive-turf ONLY on top horizontal bench faces.
    // Bounds: X=[-2.80, 2.80], Z=[-1.80, 1.80], Y=[-3.20, 3.60] | Budget: <= 550 tris
    const bounds = { minX: -2.80, maxX: 2.80, minY: -3.20, maxY: 3.60, minZ: -1.80, maxZ: 1.80 };
    const k = new KarstCluster(3101, { bounds, turfBlend: 0.62, turfMinY: 1.85, ochre: 0.18, strataFreq: 2.05 });

    // Deep continuous battered limestone rear anchor slab (broad blunt stepped top)
    k.slab({ x: 0.0, y: 0.15, z: -0.78, w: 5.45, h: 6.70, d: 2.02, segX: 3, segY: 2, segZ: 2, taperTopX: 0.92, taperTopZ: 0.84, shearZ: -0.09, topSlopeX: 0.04, topSlopeZ: -0.08, chisel: 0.14, turfBlend: 0.56, turfMinY: 2.7 });
    // 3 broad vertically-cleaved blocky weathered limestone bluff shoulders (varied flat-stepped tops: 2.75 / 3.55 / 2.95)
    k.slab({ x: -1.68, y: -0.22, z: 0.16, w: 2.35, h: 5.95, d: 2.15, segX: 3, segY: 2, segZ: 2, rotY: 0.08, taperTopX: 0.88, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: 0.08, topSlopeZ: -0.09, strataStep: 0.09, fissure: 0.08, chisel: 0.16, turfBlend: 0.50, turfMinY: 2.3 });
    k.slab({ x: 0.06, y: 0.18, z: 0.28, w: 2.48, h: 6.75, d: 2.25, segX: 3, segY: 2, segZ: 2, rotY: -0.05, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: -0.05, topSlopeZ: -0.10, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.58, turfMinY: 2.9 });
    k.slab({ x: 1.72, y: -0.12, z: 0.10, w: 2.28, h: 6.15, d: 2.08, segX: 3, segY: 2, segZ: 2, rotY: -0.09, taperTopX: 0.88, taperTopZ: 0.84, shearZ: -0.09, topSlopeX: -0.09, topSlopeZ: -0.08, strataStep: 0.09, fissure: 0.08, chisel: 0.16, turfBlend: 0.50, turfMinY: 2.4 });
    // 3 lower jutting angular bedrock ledges rooting the bluff cleanly into hillsides (+Z)
    k.slab({ x: -1.38, y: -0.82, z: 1.06, w: 2.25, h: 4.75, d: 1.48, segX: 2, segY: 2, segZ: 1, rotY: 0.12, taperTopX: 0.86, taperTopZ: 0.78, shearZ: -0.14, topSlopeX: 0.10, topSlopeZ: -0.12, chisel: 0.18, turfBlend: 0.25, turfMinY: 1.3 });
    k.slab({ x: 0.14, y: -0.68, z: 1.16, w: 2.05, h: 5.05, d: 1.38, segX: 2, segY: 2, segZ: 1, rotY: -0.06, taperTopX: 0.86, taperTopZ: 0.76, shearZ: -0.14, topSlopeX: -0.06, topSlopeZ: -0.12, chisel: 0.18, turfBlend: 0.25, turfMinY: 1.4 });
    k.slab({ x: 1.42, y: -0.92, z: 1.04, w: 2.18, h: 4.55, d: 1.44, segX: 2, segY: 2, segZ: 1, rotY: -0.13, taperTopX: 0.86, taperTopZ: 0.78, shearZ: -0.14, topSlopeX: -0.10, topSlopeZ: -0.11, chisel: 0.18, turfBlend: 0.22, turfMinY: 1.2 });
    k.emitTo(b, 'matte');
  },

  kit_cliff_wall_tall_a(b) {
    // Weathered blocky horizontally-stratified Pyrenean limestone escarpment massif (Variant A)
    // 3 receding terraced blocky limestone tiers, crisp vertical cleavage joints, blunt stepped plateau shoulders!
    // ZERO pointed cone spikes! ZERO floating green diving-boards! Flush olive-turf ONLY on top benches (ny > 0.72).
    // Bounds: X=[-4.60, 4.60], Z=[-3.20, 3.20], Y=[-3.80, 9.20] | Budget: <= 1,300 tris
    const bounds = { minX: -4.60, maxX: 4.60, minY: -3.80, maxY: 9.20, minZ: -3.20, maxZ: 3.20 };
    const k = new KarstCluster(4101, { bounds, turfBlend: 0.64, turfMinY: 2.4, ochre: 0.19, strataFreq: 1.65 });

    // Solid deep receding backing massif core (zero see-through gaps from any angle)
    k.slab({ x: -2.12, y: 2.15, z: -1.85, w: 4.95, h: 11.90, d: 2.65, segX: 2, segY: 2, segZ: 2, taperTopX: 0.94, taperTopZ: 0.86, shearZ: -0.06, topSlopeX: 0.05, topSlopeZ: -0.07, chisel: 0.12, turfBlend: 0.75, turfMinY: 7.4 });
    k.slab({ x: 2.12, y: 2.40, z: -1.90, w: 4.95, h: 12.40, d: 2.58, segX: 2, segY: 2, segZ: 2, taperTopX: 0.94, taperTopZ: 0.86, shearZ: -0.06, topSlopeX: -0.05, topSlopeZ: -0.07, chisel: 0.12, turfBlend: 0.75, turfMinY: 7.8 });

    // TIER 0: Lower forward-projecting vertically-cleaved limestone cliff wall (Y: -3.80 .. +2.75..3.25, Z: +0.1 .. +3.10)
    k.slab({ x: -3.22, y: -0.45, z: 1.38, w: 2.85, h: 6.70, d: 2.95, segX: 3, segY: 2, segZ: 2, rotY: 0.05, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: 0.06, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.50, turfMinY: 2.5 });
    k.slab({ x: -0.95, y: -0.25, z: 1.72, w: 2.75, h: 7.10, d: 2.88, segX: 3, segY: 2, segZ: 2, rotY: -0.04, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: -0.04, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.09, chisel: 0.15, turfBlend: 0.52, turfMinY: 2.8 });
    k.slab({ x: 1.28, y: -0.52, z: 1.35, w: 2.68, h: 6.55, d: 2.85, segX: 3, segY: 2, segZ: 2, rotY: 0.06, taperTopX: 0.91, taperTopZ: 0.85, shearZ: -0.08, topSlopeX: 0.05, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.48, turfMinY: 2.3 });
    k.slab({ x: 3.30, y: -0.35, z: 1.56, w: 2.65, h: 6.90, d: 2.90, segX: 3, segY: 2, segZ: 2, rotY: -0.06, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: -0.06, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.50, turfMinY: 2.6 });
    // Basal blocky talus plinths grounding cliff toe into valley grass
    k.slab({ x: -1.92, y: -1.25, z: 2.45, w: 2.75, h: 5.10, d: 1.50, segX: 2, segY: 2, segZ: 1, rotY: 0.10, taperTopX: 0.86, taperTopZ: 0.76, shearZ: -0.14, topSlopeX: 0.08, topSlopeZ: -0.12, chisel: 0.18, turfBlend: 0.25, turfMinY: 0.9 });
    k.slab({ x: 2.05, y: -1.35, z: 2.42, w: 2.70, h: 4.90, d: 1.48, segX: 2, segY: 2, segZ: 1, rotY: -0.11, taperTopX: 0.86, taperTopZ: 0.76, shearZ: -0.14, topSlopeX: -0.08, topSlopeZ: -0.12, chisel: 0.18, turfBlend: 0.25, turfMinY: 0.8 });

    // TIER 1: Mid receding horizontally-bedded limestone wall (Y: +1.60 .. +5.65..6.35, Z: -1.4 .. +1.75)
    k.slab({ x: -3.15, y: 3.78, z: 0.15, w: 2.95, h: 4.35, d: 2.75, segX: 3, segY: 2, segZ: 2, rotY: -0.05, taperTopX: 0.91, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: 0.06, topSlopeZ: -0.09, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.56, turfMinY: 5.4 });
    k.slab({ x: -0.82, y: 3.98, z: 0.48, w: 2.85, h: 4.75, d: 2.70, segX: 3, segY: 2, segZ: 2, rotY: 0.04, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: -0.04, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.09, chisel: 0.16, turfBlend: 0.58, turfMinY: 5.8 });
    k.slab({ x: 1.36, y: 3.65, z: 0.08, w: 2.78, h: 4.20, d: 2.68, segX: 3, segY: 2, segZ: 2, rotY: -0.05, taperTopX: 0.91, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: 0.05, topSlopeZ: -0.09, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.54, turfMinY: 5.2 });
    k.slab({ x: 3.25, y: 3.88, z: 0.36, w: 2.70, h: 4.55, d: 2.65, segX: 3, segY: 2, segZ: 2, rotY: 0.06, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: -0.07, topSlopeZ: -0.09, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.56, turfMinY: 5.6 });
    // Chiseled mid-cliff projecting vertical rock buttress ribs (broad blunt shoulders, ZERO cones!)
    k.slab({ x: -2.05, y: 3.35, z: 1.15, w: 1.85, h: 3.65, d: 1.42, segX: 2, segY: 2, segZ: 1, rotY: 0.10, taperTopX: 0.88, taperTopZ: 0.80, shearZ: -0.12, topSlopeX: 0.08, topSlopeZ: -0.10, chisel: 0.18, turfBlend: 0.42, turfMinY: 4.6 });
    k.slab({ x: 2.28, y: 3.25, z: 1.08, w: 1.82, h: 3.50, d: 1.38, segX: 2, segY: 2, segZ: 1, rotY: -0.10, taperTopX: 0.88, taperTopZ: 0.80, shearZ: -0.12, topSlopeX: -0.08, topSlopeZ: -0.10, chisel: 0.18, turfBlend: 0.42, turfMinY: 4.5 });

    // TIER 2: Upper broad blunt chiseled plateau shoulders (stepped across X: 8.15 / 9.15 / 8.70 / 7.95 — ZERO cones!)
    k.slab({ x: -3.22, y: 6.42, z: -1.18, w: 2.85, h: 3.45, d: 2.85, segX: 3, segY: 2, segZ: 2, rotY: 0.05, taperTopX: 0.88, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: 0.08, topSlopeZ: -0.08, topBevel: 0.08, strataStep: 0.09, fissure: 0.08, chisel: 0.16, turfBlend: 0.78, turfMinY: 7.5 });
    k.slab({ x: -0.92, y: 6.95, z: -1.35, w: 3.05, h: 4.40, d: 2.95, segX: 3, segY: 2, segZ: 2, rotY: -0.04, taperTopX: 0.87, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: -0.05, topSlopeZ: -0.09, topBevel: 0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.80, turfMinY: 8.4 });
    k.slab({ x: 1.48, y: 6.72, z: -1.15, w: 2.95, h: 3.95, d: 2.88, segX: 3, segY: 2, segZ: 2, rotY: 0.04, taperTopX: 0.88, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: 0.06, topSlopeZ: -0.08, topBevel: 0.08, strataStep: 0.09, fissure: 0.08, chisel: 0.16, turfBlend: 0.78, turfMinY: 8.0 });
    k.slab({ x: 3.35, y: 6.28, z: -1.05, w: 2.65, h: 3.35, d: 2.75, segX: 3, segY: 2, segZ: 2, rotY: -0.06, taperTopX: 0.88, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: -0.08, topSlopeZ: -0.08, topBevel: 0.08, strataStep: 0.09, fissure: 0.08, chisel: 0.16, turfBlend: 0.76, turfMinY: 7.3 });

    k.emitTo(b, 'matte');
  },

  kit_cliff_wall_tall_b(b) {
    // Weathered blocky horizontally-stratified Pyrenean limestone escarpment massif (Variant B)
    // Distinct asymmetric stepped plateau shoulders (9.45 / 8.35 / 9.10 / 8.40) interlocking seamlessly with Variant A!
    // Bounds: X=[-4.60, 4.60], Z=[-3.20, 3.20], Y=[-3.80, 9.50] | Budget: <= 1,300 tris
    const bounds = { minX: -4.60, maxX: 4.60, minY: -3.80, maxY: 9.50, minZ: -3.20, maxZ: 3.20 };
    const k = new KarstCluster(4207, { bounds, turfBlend: 0.64, turfMinY: 2.4, ochre: 0.20, strataFreq: 1.72 });

    // Solid deep receding backing massif core (offset slightly in Z from Variant A for zero-Z-fight interlocking)
    k.slab({ x: -2.10, y: 2.45, z: -1.92, w: 4.95, h: 12.50, d: 2.55, segX: 2, segY: 2, segZ: 2, taperTopX: 0.94, taperTopZ: 0.86, shearZ: -0.06, topSlopeX: 0.04, topSlopeZ: -0.07, chisel: 0.12, turfBlend: 0.76, turfMinY: 7.9 });
    k.slab({ x: 2.10, y: 2.20, z: -1.80, w: 4.95, h: 12.00, d: 2.65, segX: 2, segY: 2, segZ: 2, taperTopX: 0.94, taperTopZ: 0.86, shearZ: -0.06, topSlopeX: -0.05, topSlopeZ: -0.07, chisel: 0.12, turfBlend: 0.76, turfMinY: 7.4 });

    // TIER 0: Lower vertically-cleaved limestone strata blocks
    k.slab({ x: -3.28, y: -0.32, z: 1.54, w: 2.75, h: 6.95, d: 2.92, segX: 3, segY: 2, segZ: 2, rotY: -0.05, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: 0.05, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.50, turfMinY: 2.6 });
    k.slab({ x: -1.12, y: -0.58, z: 1.32, w: 2.70, h: 6.45, d: 2.82, segX: 3, segY: 2, segZ: 2, rotY: 0.06, taperTopX: 0.91, taperTopZ: 0.85, shearZ: -0.08, topSlopeX: 0.04, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.48, turfMinY: 2.2 });
    k.slab({ x: 1.15, y: -0.22, z: 1.68, w: 2.82, h: 7.15, d: 2.95, segX: 3, segY: 2, segZ: 2, rotY: -0.04, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: -0.05, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.09, chisel: 0.15, turfBlend: 0.52, turfMinY: 2.8 });
    k.slab({ x: 3.25, y: -0.48, z: 1.38, w: 2.70, h: 6.65, d: 2.85, segX: 3, segY: 2, segZ: 2, rotY: 0.05, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: -0.06, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.50, turfMinY: 2.4 });
    // Basal blocky talus rock plinths
    k.slab({ x: -2.15, y: -1.32, z: 2.40, w: 2.68, h: 4.95, d: 1.48, segX: 2, segY: 2, segZ: 1, rotY: -0.10, taperTopX: 0.86, taperTopZ: 0.76, shearZ: -0.14, topSlopeX: 0.08, topSlopeZ: -0.12, chisel: 0.18, turfBlend: 0.25, turfMinY: 0.8 });
    k.slab({ x: 1.82, y: -1.20, z: 2.48, w: 2.78, h: 5.20, d: 1.50, segX: 2, segY: 2, segZ: 1, rotY: 0.09, taperTopX: 0.86, taperTopZ: 0.76, shearZ: -0.14, topSlopeX: -0.08, topSlopeZ: -0.12, chisel: 0.18, turfBlend: 0.26, turfMinY: 1.0 });

    // TIER 1: Mid receding horizontally-bedded limestone wall
    k.slab({ x: -3.22, y: 3.95, z: 0.40, w: 2.85, h: 4.70, d: 2.70, segX: 3, segY: 2, segZ: 2, rotY: 0.05, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: 0.06, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.09, chisel: 0.16, turfBlend: 0.58, turfMinY: 5.7 });
    k.slab({ x: -1.02, y: 3.62, z: 0.06, w: 2.82, h: 4.15, d: 2.68, segX: 3, segY: 2, segZ: 2, rotY: -0.05, taperTopX: 0.91, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: 0.05, topSlopeZ: -0.09, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.54, turfMinY: 5.1 });
    k.slab({ x: 1.22, y: 4.02, z: 0.45, w: 2.90, h: 4.85, d: 2.75, segX: 3, segY: 2, segZ: 2, rotY: 0.04, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: -0.05, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.09, chisel: 0.16, turfBlend: 0.58, turfMinY: 5.9 });
    k.slab({ x: 3.22, y: 3.72, z: 0.14, w: 2.75, h: 4.30, d: 2.65, segX: 3, segY: 2, segZ: 2, rotY: -0.06, taperTopX: 0.91, taperTopZ: 0.84, shearZ: -0.10, topSlopeX: -0.06, topSlopeZ: -0.09, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.55, turfMinY: 5.3 });
    // Chiseled mid-cliff projecting vertical rock buttress ribs (broad blunt shoulders, ZERO cones!)
    k.slab({ x: -2.18, y: 3.45, z: 1.12, w: 1.80, h: 3.75, d: 1.40, segX: 2, segY: 2, segZ: 1, rotY: -0.09, taperTopX: 0.88, taperTopZ: 0.80, shearZ: -0.12, topSlopeX: 0.08, topSlopeZ: -0.10, chisel: 0.18, turfBlend: 0.42, turfMinY: 4.7 });
    k.slab({ x: 0.15, y: 3.30, z: 1.18, w: 1.88, h: 3.55, d: 1.42, segX: 2, segY: 2, segZ: 1, rotY: 0.08, taperTopX: 0.88, taperTopZ: 0.80, shearZ: -0.12, topSlopeX: -0.06, topSlopeZ: -0.10, chisel: 0.18, turfBlend: 0.42, turfMinY: 4.5 });

    // TIER 2: Upper broad blunt chiseled plateau shoulders (stepped across X: 9.45 / 8.35 / 9.10 / 8.40 — ZERO cones!)
    k.slab({ x: -3.10, y: 7.08, z: -1.32, w: 3.00, h: 4.65, d: 2.92, segX: 3, segY: 2, segZ: 2, rotY: -0.04, taperTopX: 0.87, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: 0.06, topSlopeZ: -0.08, topBevel: 0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.80, turfMinY: 8.6 });
    k.slab({ x: -0.85, y: 6.55, z: -1.12, w: 2.85, h: 3.65, d: 2.82, segX: 3, segY: 2, segZ: 2, rotY: 0.05, taperTopX: 0.88, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: 0.05, topSlopeZ: -0.08, topBevel: 0.08, strataStep: 0.09, fissure: 0.08, chisel: 0.16, turfBlend: 0.78, turfMinY: 7.7 });
    k.slab({ x: 1.42, y: 6.92, z: -1.30, w: 2.95, h: 4.35, d: 2.90, segX: 3, segY: 2, segZ: 2, rotY: -0.05, taperTopX: 0.87, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: -0.05, topSlopeZ: -0.09, topBevel: 0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.80, turfMinY: 8.4 });
    k.slab({ x: 3.30, y: 6.58, z: -1.15, w: 2.65, h: 3.70, d: 2.78, segX: 3, segY: 2, segZ: 2, rotY: 0.06, taperTopX: 0.88, taperTopZ: 0.82, shearZ: -0.10, topSlopeX: -0.07, topSlopeZ: -0.08, topBevel: 0.08, strataStep: 0.09, fissure: 0.08, chisel: 0.16, turfBlend: 0.78, turfMinY: 7.8 });

    k.emitTo(b, 'matte');
  },

  kit_cliff_crag_buttress(b) {
    // Broad stratified blocky weathered limestone canyon wall (Gorges de la Frau walls & Montaillou escarpments)
    // Crisp flat-stepped horizontal strata ledges descending cleanly to -5.5m, flush olive-turf ONLY on top plateau faces!
    // ZERO pointed cones! ZERO floating green diving-boards!
    // Bounds: X=[-3.60, 3.60], Z=[-3.00, 3.00], Y=[-5.50, 5.20] | Budget: <= 950 tris
    const bounds = { minX: -3.60, maxX: 3.60, minY: -5.50, maxY: 5.20, minZ: -3.00, maxZ: 3.00 };
    const k = new KarstCluster(4309, { bounds, turfBlend: 0.62, turfMinY: 2.2, ochre: 0.18, strataFreq: 1.75 });

    // TIER 0: Massive vertically-cleaved lower canyon limestone wall descending cleanly to Y = -5.50
    k.slab({ x: -2.05, y: -1.65, z: -0.08, w: 3.15, h: 7.70, d: 4.75, segX: 3, segY: 3, segZ: 2, rotY: 0.04, taperTopX: 0.93, taperTopZ: 0.88, shearZ: -0.06, topSlopeX: 0.05, topSlopeZ: -0.07, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.35, turfMinY: 1.8 });
    k.slab({ x: 0.08, y: -1.55, z: 0.28, w: 3.18, h: 7.90, d: 4.82, segX: 3, segY: 3, segZ: 2, rotY: -0.04, taperTopX: 0.92, taperTopZ: 0.88, shearZ: -0.06, topSlopeX: -0.04, topSlopeZ: -0.08, strataStep: 0.11, fissure: 0.09, chisel: 0.15, turfBlend: 0.38, turfMinY: 2.0 });
    k.slab({ x: 2.08, y: -1.72, z: -0.12, w: 3.08, h: 7.55, d: 4.65, segX: 3, segY: 3, segZ: 2, rotY: 0.05, taperTopX: 0.93, taperTopZ: 0.88, shearZ: -0.06, topSlopeX: -0.05, topSlopeZ: -0.07, strataStep: 0.10, fissure: 0.08, chisel: 0.15, turfBlend: 0.35, turfMinY: 1.7 });
    // Lower canyon base rock steps jutting cleanly into river/talus (+Z)
    k.slab({ x: -1.55, y: -3.05, z: 2.15, w: 2.65, h: 4.90, d: 1.65, segX: 2, segY: 2, segZ: 1, rotY: 0.08, taperTopX: 0.88, taperTopZ: 0.80, shearZ: -0.10, topSlopeX: 0.07, topSlopeZ: -0.10, chisel: 0.17, turfBlend: 0.0 });
    k.slab({ x: 1.52, y: -3.15, z: 2.12, w: 2.60, h: 4.70, d: 1.62, segX: 2, segY: 2, segZ: 1, rotY: -0.09, taperTopX: 0.88, taperTopZ: 0.80, shearZ: -0.10, topSlopeX: -0.07, topSlopeZ: -0.10, chisel: 0.17, turfBlend: 0.0 });

    // TIER 1: Mid receding horizontally-stratified canyon ledge wall (Y: +1.20 .. +3.85..4.25)
    k.slab({ x: -1.85, y: 2.62, z: -0.62, w: 3.35, h: 2.85, d: 3.65, segX: 3, segY: 2, segZ: 2, rotY: -0.05, taperTopX: 0.91, taperTopZ: 0.84, shearZ: -0.09, topSlopeX: 0.06, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.55, turfMinY: 3.6 });
    k.slab({ x: 0.12, y: 2.75, z: -0.35, w: 3.15, h: 3.05, d: 3.55, segX: 3, segY: 2, segZ: 2, rotY: 0.03, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.09, topSlopeX: 0.03, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.58, turfMinY: 3.8 });
    k.slab({ x: 1.92, y: 2.52, z: -0.58, w: 3.25, h: 2.75, d: 3.58, segX: 3, segY: 2, segZ: 2, rotY: 0.06, taperTopX: 0.91, taperTopZ: 0.84, shearZ: -0.09, topSlopeX: -0.06, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.16, turfBlend: 0.55, turfMinY: 3.5 });

    // TIER 2: Broad blunt chiseled upper canyon rim plateau blocks (varied flat shoulders: 4.75 / 5.18 / 4.55 — ZERO spikes!)
    k.slab({ x: -1.88, y: 3.92, z: -1.48, w: 3.15, h: 1.75, d: 2.95, segX: 2, segY: 1, segZ: 2, rotY: 0.04, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.08, topSlopeX: 0.06, topSlopeZ: -0.07, topBevel: 0.07, chisel: 0.16, turfBlend: 0.78, turfMinY: 4.3 });
    k.slab({ x: 0.15, y: 4.18, z: -1.58, w: 3.25, h: 2.02, d: 2.85, segX: 2, segY: 1, segZ: 2, rotY: -0.03, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.08, topSlopeX: -0.04, topSlopeZ: -0.07, topBevel: 0.07, chisel: 0.16, turfBlend: 0.80, turfMinY: 4.7 });
    k.slab({ x: 1.98, y: 3.78, z: -1.45, w: 3.05, h: 1.62, d: 2.92, segX: 2, segY: 1, segZ: 2, rotY: -0.05, taperTopX: 0.90, taperTopZ: 0.84, shearZ: -0.08, topSlopeX: -0.06, topSlopeZ: -0.07, topBevel: 0.07, chisel: 0.16, turfBlend: 0.76, turfMinY: 4.2 });

    k.emitTo(b, 'matte');
  },

  kit_canyon_natural_arch_bridge(b) {
    // Hero Gorges de la Frau weathered warm-grey limestone natural rock arch bridge (05_gorges_frau_angled.jpg)
    // ZERO castle-battlement teeth, ZERO coplanar clamp planes or overlapping roadway segments!
    // Visual bounds: X=[-10.80, 10.80], Z=[-3.25, 3.25], Y=[-12.50, 1.86]
    // PRESERVES EXACT WalkSurfaceSpec: arch_bridge x0=-8.0, x1=8.0, z0=-1.35, z1=1.35, endY=0.10, crownY=1.35
    const bounds = { minX: -10.80, maxX: 10.80, minY: -12.50, maxY: 1.86, minZ: -3.25, maxZ: 3.25 };
    const evalDeckY = (lx) => {
      const u = Math.min(1, Math.abs(lx) / (8.0 * 0.96));
      return 0.10 + (1.35 - 0.10) * (1 - u * u);
    };
    const mkUnderBounds = (yOff, minY, zPad = 0, xPad = 0) => ({
      minX: -10.80 + xPad, maxX: 10.80 - xPad,
      minY, maxY: 1.86,
      minZ: -3.25 + zPad, maxZ: 3.25 - zPad,
      maxYFn: (vx) => evalDeckY(vx) - yOff,
    });
    const k = new KarstCluster(4411, { bounds, turfBlend: 0.55, turfMinY: 0.55, ochre: 0.18, strataFreq: 1.65 });

    // MASSIVE FLARING WEATHERED BLOCKY LIMESTONE CANYON ABUTMENTS (all rock strictly <= evalDeckY - 0.44 => 0 roadway collisions!)
    for (const sx of [-1, 1]) {
      const si = sx > 0 ? 0.06 : 0;
      // Outer deep cliff-wall anchor massif descending cleanly to y = -12.50 (d = 5.20 clear of outer cheek shelves!)
      k.slab({
        x: sx * 9.05, y: -6.30, z: 0.0,
        w: 3.65, h: 12.40, d: 5.20,
        segX: 2, segY: 4, segZ: 2,
        taperBotX: 1.08, taperBotZ: 1.06, taperTopX: 0.96, taperTopZ: 0.94,
        shearX: sx * 0.04, shearZ: 0.0, topSlopeX: 0, topSlopeZ: 0,
        strataStep: 0.10, fissure: 0.08, chisel: 0.14,
        turfBlend: 0.0,
        bounds: mkUnderBounds(0.46 + si, -12.50, 0.28, 0.0),
      });
      // Inner massive canyon buttress pier flaring downward & outward into gorge walls (x ~ ±6.90)
      k.slab({
        x: sx * 6.90, y: -6.30, z: 0.08 * sx,
        w: 3.15, h: 12.40, d: 5.10,
        segX: 2, segY: 4, segZ: 2,
        taperBotX: 1.16, taperBotZ: 1.10, taperTopX: 0.93, taperTopZ: 0.90,
        shearX: -sx * 0.05, shearZ: 0.0, topSlopeX: 0, topSlopeZ: 0,
        strataStep: 0.11, fissure: 0.09, chisel: 0.15,
        turfBlend: 0.0,
        bounds: mkUnderBounds(0.56 + si, -12.34, 0.36, 0.10),
      });
      // Layered overhanging haunch ledges clinging organically beneath the arch springers (d=3.85 inset inside inner pier!)
      k.slab({
        x: sx * 5.35, y: -2.90, z: 0.0,
        w: 2.75, h: 3.90, d: 3.85,
        segX: 2, segY: 2, segZ: 2,
        rotZ: sx * 0.30,
        taperTopX: 0.92, taperTopZ: 0.92, shearZ: 0, topSlopeZ: 0,
        strataStep: 0.09, fissure: 0.07, chisel: 0.15,
        turfBlend: 0.0,
        bounds: mkUnderBounds(0.68 + si, -12.18, 0.44, 0.20),
      });
      // Flanking rocky canyon-rim cheek shelves outside walkable roadway (|z| >= 1.54, flush top olive-turf tint)
      for (const sz of [-1, 1]) {
        k.slab({
          x: sx * 9.25, y: 0.30, z: sz * 2.42,
          w: 3.10, h: 2.05, d: 1.54,
          segX: 2, segY: 1, segZ: 2,
          taperTopX: 0.88, taperTopZ: 0.84, shearZ: 0, topSlopeZ: -sz * 0.10, chisel: 0.16,
          turfBlend: 0.68, turfMinY: 0.85,
          bounds: { minX: -10.72, maxX: 10.72, minY: -2.0, maxY: 1.55, minZ: sz > 0 ? 1.56 : -3.22, maxZ: sz > 0 ? 3.22 : -1.56 },
        });
      }
    }

    // CONTINUOUS ORGANICALLY SCULPTED NATURAL LIMESTONE ARCH VAULT SPAN (top <= evalDeckY - 0.38 => >= 180mm clear of deck/curb bottoms!)
    const evalVaultDeckY = (lx) => evalDeckY(lx) - 0.30;
    k.archVault({
      seed: 4421,
      x0: -7.15,
      x1: 7.15,
      depth: 3.96,
      segX: 16,
      segY: 2,
      segZ: 2,
      evalDeckY: evalVaultDeckY,
      crownThick: 1.80,
      midThick: 1.02,
      springerThick: 3.55,
      depthFlare: 0.24,
      noiseAmp: 0.30,
      bounds: mkUnderBounds(0.38, -12.02, 0.20, 0.35),
    });
    // 8 asymmetric craggy grey limestone arch ribs & haunch boulders across both +Z/-Z faces (stepped proud of vault!)
    const archCrags = [
      { ax: -5.45, sz: 1, w: 2.15, h: 2.55, d: 1.58, yOff: 1.85, rotZ: -0.22, rotY: 0.14 },
      { ax: -5.15, sz: -1, w: 2.25, h: 2.75, d: 1.52, yOff: 1.95, rotZ: -0.26, rotY: -0.11 },
      { ax: -2.85, sz: 1, w: 2.05, h: 1.42, d: 1.48, yOff: 1.28, rotZ: -0.14, rotY: -0.09 },
      { ax: -2.55, sz: -1, w: 1.98, h: 1.36, d: 1.52, yOff: 1.24, rotZ: -0.12, rotY: 0.12 },
      { ax: 0.18, sz: 1, w: 2.25, h: 1.32, d: 1.44, yOff: 1.20, rotZ: 0.04, rotY: 0.08 },
      { ax: -0.35, sz: -1, w: 2.10, h: 1.28, d: 1.48, yOff: 1.16, rotZ: -0.05, rotY: -0.10 },
      { ax: 2.95, sz: 1, w: 2.08, h: 1.52, d: 1.54, yOff: 1.34, rotZ: 0.16, rotY: -0.13 },
      { ax: 5.20, sz: -1, w: 2.35, h: 2.85, d: 1.62, yOff: 1.98, rotZ: 0.25, rotY: 0.10 },
    ];
    for (let ci = 0; ci < archCrags.length; ci++) {
      const c = archCrags[ci];
      const dy = evalDeckY(c.ax);
      k.slab({
        x: c.ax,
        y: dy - c.yOff,
        z: c.sz * 2.18,
        w: c.w,
        h: c.h,
        d: c.d,
        segX: 2, segY: 2, segZ: 2,
        rotY: c.rotY,
        rotZ: c.rotZ,
        taperTopX: 0.86, taperTopZ: 0.84, shearZ: -c.sz * 0.12, topSlopeZ: -c.sz * 0.10,
        strataStep: 0.14, fissure: 0.14, chisel: 0.24,
        turfBlend: 0.0,
        bounds: mkUnderBounds(0.72 + ci * 0.05, -11.90 + ci * 0.08, 0.08 + (ci % 3) * 0.05, 0.45),
      });
    }

    // CONTINUOUS, LOW, UNBROKEN ORGANIC RUGGED LIMESTONE RIM CURBS ALONG BOTH EDGES (depthBelow = 0.22 => >= 140mm above archVault!)
    for (const sz of [-1, 1]) {
      k.archCurb({
        seed: sz > 0 ? 4461 : 4483,
        x0: -8.35,
        x1: 8.35,
        zCenter: sz * 1.84,
        zSign: sz,
        width: 0.62,
        segX: 16,
        evalDeckY,
        minAbove: 0.20,
        maxAbove: 0.40,
        depthBelow: 0.22,
        turfBlend: 0.24,
        turfMinY: 0.25,
        bounds: {
          minX: -8.40, maxX: 8.40,
          minY: -1.0, maxY: 1.84,
          minZ: sz > 0 ? 1.50 : -2.24,
          maxZ: sz > 0 ? 2.24 : -1.50,
        },
      });
    }
    k.emitTo(b, 'matte');

    // 6 olive-moss & autumn scrub cushions perched along the outer craggy limestone curbs (|z| >= 1.55)
    const scrubTufts = [
      [-6.8, 1.86, 0.56, 0.36, 0.52, 0x566935],
      [-4.1, -1.82, 0.48, 0.32, 0.46, 0x9c5a28],
      [-1.4, 1.78, 0.44, 0.28, 0.42, 0x6b7c3e],
      [2.2, -1.84, 0.52, 0.34, 0.48, 0x566935],
      [5.4, 1.88, 0.58, 0.38, 0.54, 0xb26d2a],
      [7.1, -1.94, 0.54, 0.36, 0.52, 0x607338],
    ];
    for (let i = 0; i < scrubTufts.length; i++) {
      const [sx, sz, rx, ry, rz, hex] = scrubTufts[i];
      const sy = evalDeckY(sx) + 0.26;
      b.addGeo(new THREE.DodecahedronGeometry(0.46, 0), hex, 'matte', sx, sy, sz, 0.2 * i, 0.6 * i, 0.1 * i, rx * 1.9, ry * 1.8, rz * 1.8);
      b.addGeo(new THREE.DodecahedronGeometry(0.32, 0), i % 2 === 0 ? 0x6c7d3c : 0x8d4c24, 'matte', sx + 0.28, sy - 0.04, sz + (sz > 0 ? 0.12 : -0.12), 0.4, 0.9 * i, 0, rx * 1.4, ry * 1.4, rz * 1.4);
    }

    // Monolithic continuous alpine dirt goat-path (bottom -0.14) + stepped limestone rock shoulders (bottom -0.20, x in [-8.08..8.08]) + proud flagstones
    const nDeck = 24;
    const dirtPts = [];
    const shPts = [];
    for (let i = 0; i <= nDeck; i++) {
      const lx = -8.22 + (16.44 * i) / nDeck;
      dirtPts.push([lx, evalDeckY(lx) - 0.032]);
      const sx = -8.08 + (16.16 * i) / nDeck;
      shPts.push([sx, evalDeckY(sx) - 0.068]);
    }
    for (let i = nDeck; i >= 0; i--) {
      const lx = -8.22 + (16.44 * i) / nDeck;
      dirtPts.push([lx, evalDeckY(lx) - 0.14]);
      const sx = -8.08 + (16.16 * i) / nDeck;
      shPts.push([sx, evalDeckY(sx) - 0.22]);
    }
    b.prismZ(2.24, 0, dirtPts, PAL.dirtA);
    for (const sz of [-1, 1]) {
      b.prismZ(0.42, sz * 1.24, shPts, sz > 0 ? PAL.karstMid : PAL.karstLo);
    }
    // 12 non-overlapping proud bedrock flagstones aligned strictly within single dirtPts segments (Δnx=0 => >=34mm plane sep!)
    const segW = 16.44 / nDeck;
    for (let kIdx = 0; kIdx < 12; kIdx++) {
      const s = 1 + kIdx * 2;
      const lx0 = -8.22 + s * segW, lx1 = lx0 + segW;
      const xm = (lx0 + lx1) * 0.5;
      const y0 = evalDeckY(lx0) - 0.032, y1 = evalDeckY(lx1) - 0.032;
      const ym = (y0 + y1) * 0.5;
      const ang = Math.atan2(y1 - y0, lx1 - lx0);
      const segLen = Math.hypot(lx1 - lx0, y1 - y0);
      const nx = -(y1 - y0) / segLen, ny = (lx1 - lx0) / segLen;
      const fz = ((kIdx % 3) - 1) * 0.40;
      b.box(segW - 0.14, 0.072, 0.52, kIdx % 2 === 0 ? PAL.karstHi : PAL.dirtDark, xm - nx * 0.002, ym - ny * 0.002, fz, 0, 'matte', 0, ang);
    }
  },

  kit_cliff_ledge_terrace(b) {
    // Carved 4.9m walkable cliffside ledge pathway + blocky weathered warm-grey limestone cliff base + dry-stone parapet (0 Z-fighting!)
    // Exact bounds: X=[-2.45, 2.45], Z=[-1.45, 1.55], Y=[-6.80, 1.15]
    // Matches WalkSurfaceSpec: flat_deck x0=-2.45, x1=2.45, z0=-1.10, z1=1.10, deckY=0.18
    const mkRockB = (maxY, minY, padX, padZ) => ({
      minX: -2.45 + padX, maxX: 2.45 - padX, minY, maxY, minZ: -1.45 + padZ, maxZ: 1.54 - padZ,
    });
    const k = new KarstCluster(4513, { bounds: mkRockB(-0.08, -6.80, 0, 0), turfBlend: 0.0, ochre: 0.16, strataFreq: 1.85 });
    // Massive horizontally-stratified weathered warm-grey limestone cliff blocks under the ledge (distinct non-overlapping Z/X planes!)
    k.slab({ x: 0.0, y: -3.45, z: -0.35, w: 4.90, h: 6.75, d: 2.15, taperTopX: 0.99, taperTopZ: 0.96, shearZ: -0.04, topSlopeZ: 0, strataStep: 0.10, fissure: 0.08, chisel: 0.12, bounds: mkRockB(-0.08, -6.80, 0.00, 0.00) });
    k.slab({ x: -1.32, y: -1.72, z: 0.96, w: 2.25, h: 3.35, d: 1.16, taperTopX: 0.96, taperTopZ: 0.92, shearZ: -0.06, topSlopeZ: 0, strataStep: 0.11, fissure: 0.09, chisel: 0.15, bounds: mkRockB(-0.12, -6.68, 0.04, 0.03) });
    k.slab({ x: 1.32, y: -1.78, z: 0.94, w: 2.25, h: 3.45, d: 1.14, taperTopX: 0.96, taperTopZ: 0.92, shearZ: -0.06, topSlopeZ: 0, strataStep: 0.11, fissure: 0.08, chisel: 0.15, bounds: mkRockB(-0.16, -6.56, 0.08, 0.06) });
    k.slab({ x: -1.25, y: -5.02, z: 0.92, w: 2.35, h: 3.55, d: 1.18, taperTopX: 0.96, taperTopZ: 0.90, shearZ: -0.05, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, bounds: mkRockB(-0.20, -6.44, 0.12, 0.09) });
    k.slab({ x: 1.25, y: -5.08, z: 0.90, w: 2.35, h: 3.45, d: 1.16, taperTopX: 0.95, taperTopZ: 0.90, shearZ: -0.05, topSlopeZ: -0.08, strataStep: 0.10, fissure: 0.08, chisel: 0.15, bounds: mkRockB(-0.24, -6.32, 0.16, 0.12) });
    k.emitTo(b, 'matte');

    // Walkable compacted warm dusty-tan trail bed (y in [-0.065, 0.155]) + 7 proud flagstones (top = 0.18 exact!)
    b.box(4.88, 0.22, 2.56, PAL.dirtA, 0, 0.045, -0.06);
    for (let i = -3; i <= 3; i++) {
      const fx = i * 0.68;
      const fz = ((i * 3) % 2 === 0 ? 0.24 : -0.28);
      b.box(0.54, 0.06, 0.52, i % 2 === 0 ? PAL.karstHi : PAL.karstMid, fx, 0.15, fz, (i % 3 - 1) * 0.08);
    }
    // Inner trail-edge weathered limestone curb stones (z in [-1.41..-1.15], 100mm X gaps!)
    for (let i = 0; i < 6; i++) {
      b.box(0.72, 0.22, 0.26, i % 2 === 0 ? PAL.karstMid : PAL.karstLo, -2.05 + i * 0.82, 0.21, -1.28);
    }
    // Coursed weathered warm-grey dry-stone limestone parapet wall along outer +Z canyon edge (z in [1.13..1.55], 0 Z-fighting!)
    b.box(4.86, 0.915, 0.28, PAL.karstLo, 0, 0.5575, 1.34);
    const paraPal = [PAL.karstHi, PAL.karstMid, PAL.ashlarA, PAL.ashlarB];
    for (let r = 0; r < 2; r++) {
      const ry = r === 0 ? 0.36 : 0.74;
      const cols = r === 0 ? 7 : 6;
      const pitch = 4.68 / cols;
      for (let c = 0; c < cols; c++) {
        const bx = -2.34 + (c + 0.5) * pitch;
        b.box(pitch - 0.045, 0.30, 0.36, paraPal[(r * 3 + c) % paraPal.length], bx, ry, 1.34);
      }
    }
    for (let i = 0; i < 8; i++) {
      const sx = -2.1175 + i * 0.605;
      b.box(0.55, 0.16, 0.42, i % 2 === 0 ? PAL.karstHi : PAL.karstMid, sx, 1.03 + (i % 3) * 0.015, 1.34);
    }
  },

  kit_cliff_stone_steps(b) {
    // Modular 12-step dressed Pyrenean limestone staircase rising uniformly from z=+1.80 (y=0) to z=-1.80 (y=1.85)
    // Strict modular bounds: X=[-1.348, 1.348], Z=[-1.797, 1.797], Y=[-2.78, 2.25] (zero coplanar faces, seamless multi-flight chaining!)
    // Matches WalkSurfaceSpec: stair_ramp axis='z', x0=-0.92, x1=0.92, z0=-1.80, z1=1.80, lowPos=1.80, highPos=-1.80, yLow=0, yHigh=1.85
    const nSteps = 12, dz = 3.60 / nSteps, dy = 1.85 / nSteps, treadH = 0.048;

    // 1. Watertight monolithic stepped riser core & deep sloped foundation skirt (strictly below every tread surface)
    const riserPts = [[1.780, -2.78], [1.780, 0]];
    for (let i = 0; i < nSteps; i++) {
      const zF = i === 0 ? 1.780 : +(1.80 - i * dz).toFixed(4);
      const zB = i === nSteps - 1 ? -1.780 : +(1.80 - (i + 1) * dz).toFixed(4);
      const rTop = +((i + 1) * dy - 0.026).toFixed(4);
      riserPts.push([zF, rTop], [zB, rTop]);
    }
    riserPts.push([-1.780, -2.78]);
    b.prismX(1.790, 0, riserPts, PAL.stoneB);

    // 2. 12 uniform courses of dressed ashlar stone tread slabs (alternating 3 & 4 stones, 10mm mortar joints, 22mm embedded in riser core)
    const treadPal = [PAL.ashlarA, PAL.karstHi, PAL.ashlarB, PAL.quoin];
    const totalW = 1.832, gapX = 0.010;
    for (let i = 0; i < nSteps; i++) {
      const topY = (i + 1) * dy;
      const zBack = i === nSteps - 1 ? -1.796 : 1.80 - (i + 1) * dz - 0.015;
      const zFront = i === 0 ? 1.797 : 1.80 - i * dz + 0.016;
      const d = zFront - zBack, zMid = (zFront + zBack) * 0.5;
      const nCols = i % 2 === 0 ? 3 : 4;
      const stoneW = (totalW - (nCols - 1) * gapX) / nCols;
      for (let c = 0; c < nCols; c++) {
        const cx = -totalW * 0.5 + stoneW * 0.5 + c * (stoneW + gapX);
        const hIdx = (i * 3 + c * 5) % treadPal.length;
        const shade = 0.96 + ((i * 7 + c * 11) % 5) * 0.018;
        b.box(stoneW, treadH, d, treadPal[hIdx], cx, topY - treadH * 0.5, zMid, 0, 'matte', 0, 0, shade);
      }
    }

    // 3. Seamless stepped stone side cheek/parapet walls (exact stair pitch 1.85/3.60, zero end-drop notch for multi-flight chaining!)
    const pSegs = 6, pdz = 3.60 / pSegs, pdy = 1.85 / pSegs;
    const flankPal = [PAL.karstMid, PAL.stoneB, PAL.karstLo, PAL.quoin];
    for (const sx of [-1, 1]) {
      const cheekPts = [[1.778, -2.78]];
      for (let p = 0; p < pSegs; p++) {
        const pzF = p === 0 ? 1.778 : +(1.80 - p * pdz).toFixed(4);
        const pzB = p === pSegs - 1 ? -1.778 : +(1.80 - (p + 1) * pdz).toFixed(4);
        const wTop = +((p + 1) * pdy + 0.34).toFixed(4);
        cheekPts.push([pzF, wTop], [pzB, wTop]);
      }
      cheekPts.push([-1.778, -2.78]);
      b.prismX(0.388, sx * 1.124, cheekPts, PAL.stoneA);

      // 6 dressed coping capstones (embedded 22mm into cheek wall, 12mm mortar gap between caps)
      for (let p = 0; p < pSegs; p++) {
        const pzMid = 1.80 - (p + 0.5) * pdz;
        const wTop = (p + 1) * pdy + 0.34;
        b.box(0.432, 0.076, pdz - 0.012, p % 2 === 0 ? PAL.quoin : PAL.ashlarA, sx * 1.124, wTop + 0.016, pzMid);
      }

      // Coursed outer flank masonry relief blocks embedded 22mm into cheek wall outer face (|x| in [1.302, 1.346])
      for (let r = 0; r < 4; r++) {
        const yCenter = -2.10 + r * 0.54;
        for (let c = 0; c < 4; c++) {
          const zCenter = -1.32 + c * 0.88 + (r % 2 === 0 ? 0.04 : -0.04);
          const pIdx = Math.min(pSegs - 1, Math.max(0, Math.floor((1.80 - zCenter) / pdz)));
          const maxAllowedY = (pIdx + 1) * pdy + 0.10;
          if (yCenter + 0.22 > maxAllowedY) continue;
          const hex = flankPal[(r * 3 + c + (sx > 0 ? 1 : 0)) % flankPal.length];
          b.box(0.044, 0.44, 0.76, hex, sx * 1.324, yCenter, zCenter, 0, 'matte', 0, 0, 0.94 + ((r + c) % 3) * 0.04);
        }
      }
    }
  },

  kit_cliff_overhang_alcove(b) {
    // Deep carved weathered warm-grey limestone cave overhang alcove (05_gorges_frau_angled.jpg)
    // ZERO floating turf strips! Flush olive-turf ONLY on top plateau brow faces (ny > 0.72).
    // Exact bounds: X=[-3.60, 3.60], Z=[-2.40, 1.60], Y=[-3.50, 6.80]
    // Central alcove x in [-2.10, 2.10], z in [-1.02, 1.55], y in [0.05..3.55] completely open!
    const allBounds = { minX: -3.60, maxX: 3.60, minY: -3.50, maxY: 6.80, minZ: -2.40, maxZ: 1.60 };
    const k = new KarstCluster(4723, { bounds: allBounds, turfBlend: 0.68, turfMinY: 5.8, ochre: 0.17, strataFreq: 1.75 });

    // Solid horizontally-stratified rear cave wall (z strictly <= -1.08)
    const rearBounds = { ...allBounds, maxZ: -1.08 };
    k.slab({ x: -1.78, y: 1.65, z: -1.75, w: 3.70, h: 10.20, d: 1.38, taperTopX: 0.96, taperTopZ: 0.94, shearZ: 0, topSlopeZ: -0.06, strataStep: 0.10, fissure: 0.08, chisel: 0.14, turfBlend: 0.72, turfMinY: 6.0, bounds: rearBounds });
    k.slab({ x: 1.78, y: 1.65, z: -1.75, w: 3.70, h: 10.20, d: 1.38, taperTopX: 0.96, taperTopZ: 0.94, shearZ: 0, topSlopeZ: -0.06, strataStep: 0.10, fissure: 0.08, chisel: 0.14, turfBlend: 0.72, turfMinY: 6.0, bounds: rearBounds });

    // Massive blocky stratified limestone cave-mouth buttresses (x <= -2.18 and x >= 2.18, z in [-1.25..1.12])
    const leftBounds = { ...allBounds, maxX: -2.18, maxZ: 1.12 };
    const rightBounds = { ...allBounds, minX: 2.18, maxZ: 1.12 };
    k.slab({ x: -2.88, y: 1.55, z: -0.10, w: 1.48, h: 10.10, d: 2.42, taperTopX: 0.94, taperTopZ: 0.90, shearZ: -0.04, topSlopeZ: -0.08, strataStep: 0.11, fissure: 0.09, chisel: 0.15, turfBlend: 0.65, turfMinY: 5.9, bounds: leftBounds });
    k.slab({ x: 2.88, y: 1.55, z: -0.10, w: 1.48, h: 10.10, d: 2.42, taperTopX: 0.94, taperTopZ: 0.90, shearZ: -0.04, topSlopeZ: -0.08, strataStep: 0.11, fissure: 0.09, chisel: 0.15, turfBlend: 0.65, turfMinY: 5.9, bounds: rightBounds });

    // Massive projecting horizontally-stratified blocky limestone overhang brow overhead (y in [3.62..6.80])
    const roofBounds = { ...allBounds, minY: 3.62 };
    k.slab({ x: -1.90, y: 5.08, z: 0.14, w: 3.45, h: 2.90, d: 3.05, segX: 2, segY: 2, segZ: 2, rotY: 0.04, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: 0.06, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.08, chisel: 0.16, turfBlend: 0.76, turfMinY: 5.8, bounds: roofBounds });
    k.slab({ x: 0.08, y: 5.22, z: 0.28, w: 3.35, h: 3.12, d: 2.96, segX: 2, segY: 2, segZ: 2, rotY: -0.03, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: -0.04, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.09, chisel: 0.16, turfBlend: 0.78, turfMinY: 6.0, bounds: roofBounds });
    k.slab({ x: 1.95, y: 5.02, z: 0.12, w: 3.35, h: 2.80, d: 3.00, segX: 2, segY: 2, segZ: 2, rotY: 0.05, taperTopX: 0.92, taperTopZ: 0.86, shearZ: -0.08, topSlopeX: -0.07, topSlopeZ: -0.09, strataStep: 0.11, fissure: 0.08, chisel: 0.16, turfBlend: 0.76, turfMinY: 5.7, bounds: roofBounds });

    // Deep blocky limestone apron below alcove floor (y in [-3.50..0.02]) so cave never floats
    const floorBounds = { ...allBounds, maxY: 0.02 };
    k.slab({ x: 0.0, y: -1.75, z: -0.28, w: 7.10, h: 3.54, d: 3.45, taperTopX: 0.98, taperTopZ: 0.96, shearZ: 0, topSlopeZ: 0, strataStep: 0.09, chisel: 0.12, turfBlend: 0.0, bounds: floorBounds });
    k.emitTo(b, 'matte');
  },

  kit_wooden_cliff_ladder(b) {
    // Rustic weathered oak cliffside ladder with 11 rungs (media_1798578870435_a292d0bb.jpg)
    // Exact bounds: X=[-0.42, 0.42], Z=[-0.35, 0.35], Y=[-0.20, 3.80]
    const tiltX = -0.135; // gentle cliff lean: bottom at z=+0.27, top at z=-0.27
    const railLen = 4.02;
    const yMid = 1.80;
    for (const sx of [-0.34, 0.34]) {
      b.cyl(0.052, 0.062, railLen, 7, PAL.oakDark, sx, yMid, 0, tiltX, 0, 0);
    }
    const rungs = 11;
    for (let i = 0; i < rungs; i++) {
      const t = (i + 0.5) / rungs;
      const ry = 0.04 + t * 3.52;
      const rz = (ry - yMid) * Math.tan(tiltX);
      b.cyl(0.036, 0.038, 0.78, 6, i % 2 === 0 ? PAL.oakMid : PAL.oakLight, 0, ry, rz + 0.02, 0, 0, Math.PI * 0.5);
      // Hemp/iron lashing knots at side rails
      for (const sx of [-0.34, 0.34]) {
        b.box(0.11, 0.09, 0.11, PAL.iron, sx, ry, rz, 0, 'matte');
      }
    }
  },

  kit_chasm_stone_bridge(b) {
    // Bright sunlit karst-limestone & dark-grey slate medieval arch stone viaduct bridge (Watchtower Ridge)
    // Monolithic extruded profiles + strictly stepped Z/Y planes (>= 25mm separation everywhere => 0 Z-fighting!)
    // Exact bounds: X=[-5.60, 5.60], Z=[-1.85, 1.85], Y=[-7.50, 1.45]
    // Matches WalkSurfaceSpec: arch_bridge x0=-5.5, x1=5.5, z0=-1.25, z1=1.25, endY=0.12, crownY=0.68
    const evalDeckY = (lx) => {
      const u = Math.min(1, Math.abs(lx) / (5.5 * 0.96));
      return 0.12 + (0.68 - 0.12) * (1 - u * u);
    };

    const archCY = -3.78;
    const archRIn = 3.16;
    const archROut = 3.56;
    const archSpanAng = 1.12;

    // 1. Massive tall battered sunlit karst-limestone piers descending to -7.50 (|x| in [3.56, 5.52], z in [-1.78, +1.78])
    for (const sx of [-1, 1]) {
      b.box(1.96, 7.40, 3.56, PAL.ashlarB, sx * 4.54, -3.80, 0);
      b.box(2.08, 0.24, 3.68, PAL.slateMasonryA, sx * 4.54, -1.65, 0);
      b.box(2.08, 0.24, 3.68, PAL.slateMasonryB, sx * 4.54, -4.25, 0);
      for (const sz of [-1, 1]) {
        // Sunlit karst pier pilaster (|z| in [1.74, 1.81], 30mm proud of pier 1.78 & 30mm inset from stringcourse 1.84)
        b.box(0.82, 7.24, 0.07, PAL.ashlarA, sx * 4.20, -3.80, sz * 1.775);
        // Clean olive-moss stringcourse ledge tuft embedded 20mm into stringcourse top -1.53 (0 floating islands!)
        b.box(0.74, 0.16, 0.065, PAL.turfOlive, sx * 5.05, -1.47, sz * 1.7825);
      }
    }

    // 2. Monolithic watertight arched spandrel core (d = 3.32, z in [-1.66, +1.66], bottom at r=3.40 well inside arch barrel [3.16,3.56])
    const nSp = 22;
    const spPts = [];
    for (let i = 0; i <= nSp; i++) {
      const a = -archSpanAng + (2 * archSpanAng * i) / nSp;
      const sx = Math.max(-3.66, Math.min(3.66, Math.sin(a) * 3.80));
      spPts.push([sx, evalDeckY(sx) - 0.16]);
    }
    for (let i = nSp; i >= 0; i--) {
      const a = -archSpanAng + (2 * archSpanAng * i) / nSp;
      const sx = Math.max(-3.66, Math.min(3.66, Math.sin(a) * 3.40));
      const sy = archCY + Math.cos(a) * 3.40;
      spPts.push([sx, sy]);
    }
    b.prismZ(3.32, 0, spPts, PAL.ashlarB);

    // Non-overlapping proud dressed-stone vertical spandrel courses on ±Z (|z| in [1.62, 1.69], >= 80mm X gaps)
    for (let i = -3; i <= 3; i++) {
      const vx = i * 0.96;
      const archY = archCY + Math.sqrt(Math.max(0.01, archROut * archROut - vx * vx));
      const topY = evalDeckY(vx) - 0.24;
      const botY = archY + 0.16;
      if (topY - botY >= 0.22) {
        for (const sz of [-1, 1]) {
          b.box(0.68, topY - botY, 0.07, i % 2 === 0 ? PAL.ashlarA : PAL.karstMid, vx, (topY + botY) * 0.5, sz * 1.655);
        }
      }
    }

    // 3. Monolithic semicircular stone arch barrel (d = 3.44, z in [-1.72, +1.72]) + 13 non-overlapping proud radial voussoirs (r in [3.08, 3.64]!)
    const archPts = [];
    for (let i = 0; i <= nSp; i++) {
      const a = -archSpanAng + (2 * archSpanAng * i) / nSp;
      archPts.push([Math.sin(a) * archROut, archCY + Math.cos(a) * archROut]);
    }
    for (let i = nSp; i >= 0; i--) {
      const a = -archSpanAng + (2 * archSpanAng * i) / nSp;
      archPts.push([Math.sin(a) * archRIn, archCY + Math.cos(a) * archRIn]);
    }
    b.prismZ(3.44, 0, archPts, PAL.ashlarC);

    const vCount = 13;
    const vRad = (archRIn + archROut) * 0.5;
    for (let i = 0; i < vCount; i++) {
      const a = -0.96 + (1.92 * i) / (vCount - 1);
      const vx = Math.sin(a) * vRad;
      const vy = archCY + Math.cos(a) * vRad;
      const vCol = i === 6 ? PAL.karstHi : (i % 2 === 0 ? PAL.ashlarA : PAL.slateMasonryA);
      for (const sz of [-1, 1]) {
        b.box(0.36, 0.56, 0.09, vCol, vx, vy, sz * 1.725, 0, 'matte', 0, -a);
      }
    }

    // 4. Monolithic arched roadway bed (d = 2.64, flat horizontal bottom y = -0.35 well below paraPts lowest Y -0.10!) + 11×3 proud flagstones
    const nDk = 24;
    const deckPts = [];
    for (let i = 0; i <= nDk; i++) {
      const lx = -5.54 + (11.08 * i) / nDk;
      deckPts.push([lx, evalDeckY(lx) - 0.032]);
    }
    deckPts.push([5.54, -0.35], [-5.54, -0.35]);
    b.prismZ(2.64, 0, deckPts, PAL.dirtA);

    for (let i = 0; i < 11; i++) {
      const xm = -4.90 + i * 0.98;
      const y0 = evalDeckY(xm - 0.31), y1 = evalDeckY(xm + 0.31), ym = (y0 + y1) * 0.5;
      const ang = Math.atan2(y1 - y0, 0.62);
      for (const fz of [-0.66, 0.0, 0.66]) {
        const col = (i + Math.round(fz * 3)) % 2 === 0 ? PAL.karstHi : PAL.ashlarA;
        b.box(0.62, 0.072, 0.48, col, xm, ym - 0.036, fz, 0, 'matte', 0, ang);
      }
    }

    // 5. Monolithic arched parapet walls (x in [-5.36, 5.36] embedded cleanly inside end newels ±5.48!) & continuous dark-slate coping
    const paraPts = [];
    const copePts = [];
    for (let i = 0; i <= nDk; i++) {
      const lx = -5.36 + (10.72 * i) / nDk;
      const dy = evalDeckY(lx);
      paraPts.push([lx, dy + 0.54]);
      const cx = -5.42 + (10.84 * i) / nDk;
      const cdy = evalDeckY(cx);
      copePts.push([cx, cdy + 0.64]);
    }
    for (let i = nDk; i >= 0; i--) {
      const lx = -5.36 + (10.72 * i) / nDk;
      const dy = evalDeckY(lx);
      paraPts.push([lx, dy - 0.22]);
      const cx = -5.42 + (10.84 * i) / nDk;
      const cdy = evalDeckY(cx);
      copePts.push([cx, cdy + 0.50]);
    }
    for (const sz of [-1, 1]) {
      b.prismZ(0.44, sz * 1.50, paraPts, PAL.ashlarA);
      b.prismZ(0.54, sz * 1.50, copePts, PAL.slateMasonryA);
      // 4 subtle outer olive-moss ledge accents cleanly inside each bay between newel piers (|z| in [1.68, 1.745])
      for (const mx of [-3.92, -1.31, 1.31, 3.92]) {
        const y0 = evalDeckY(mx - 0.35), y1 = evalDeckY(mx + 0.35), ym = (y0 + y1) * 0.5;
        const ang = Math.atan2(y1 - y0, 0.70);
        b.box(0.70, 0.09, 0.065, PAL.turfOlive, mx, ym + 0.08, sz * 1.7125, 0, 'matte', 0, ang);
      }
    }

    // 6. Five proud vertical newel piers (|z| in [1.21, 1.79]) & overhanging dark-slate caps (|z| in [1.18, 1.82], maxY <= 1.445)
    for (const px of [-5.22, -2.62, 0, 2.62, 5.22]) {
      const py = evalDeckY(px);
      const shaftBot = py - 0.18;
      const shaftTop = py + 0.695;
      const capBot = py + 0.665;
      const capTop = py + 0.765;
      for (const sz of [-1, 1]) {
        b.box(0.52, shaftTop - shaftBot, 0.58, PAL.karstHi, px, (shaftTop + shaftBot) * 0.5, sz * 1.50);
        b.box(0.60, capTop - capBot, 0.64, PAL.slateMasonryA, px, (capTop + capBot) * 0.5, sz * 1.50);
      }
    }
  },

  kit_palisade_stone_wall_seg(b) {
    // Coursed grey-stone masonry base (0..1.05m) topped with pointed oak palisade logs (14_silver_mines_angled.jpg)
    // Exact bounds: X=[-2.20, 2.20], Z=[-0.45, 0.45], Y=[-0.85, 2.35]
    b.box(4.40, 1.88, 0.86, PAL.greyC, 0, 0.09, 0);
    b.stoneCourse(4.36, 1.02, 0.88, 0.02, 0, 7, 3, [PAL.greyA, PAL.greyB, PAL.greyC, PAL.quoin], 0.025);
    b.box(4.40, 0.10, 0.90, PAL.quoin, 0, 1.02, 0);
    // 15 vertical pointed weathered oak palisade logs
    const nLogs = 15;
    for (let i = 0; i < nLogs; i++) {
      const lx = -2.02 + (i / (nLogs - 1)) * 4.04;
      const hVar = ((i * 37) % 5) * 0.028;
      const shaftH = 1.00 + hVar;
      const col = i % 3 === 0 ? PAL.oakMid : (i % 3 === 1 ? PAL.oakLight : PAL.oakDark);
      b.cyl(0.115, 0.128, shaftH, 7, col, lx, 0.94 + shaftH * 0.5, 0);
      b.cone(0.118, 0.28, 7, PAL.oakLight, lx, 0.94 + shaftH + 0.14, 0);
    }
    // Horizontal timber cross-rails & iron bands
    for (const ry of [1.30, 1.78]) {
      b.box(4.38, 0.11, 0.10, PAL.oakDark, 0, ry, 0.16);
      b.box(4.38, 0.11, 0.10, PAL.oakDark, 0, ry, -0.16);
    }
    for (const px of [-1.55, 0, 1.55]) {
      b.box(0.16, 1.15, 0.18, PAL.oakDark, px, 1.48, -0.26);
      b.box(0.06, 0.14, 0.42, PAL.iron, px, 1.78, 0, 0, 'metal');
    }
  },

  kit_palisade_wall_gate(b) {
    // Matching stone-plinth & pointed-oak palisade gate with twin iron-strapped gate doors swung wide OPEN (+Z)
    // Center passage X=[-0.95, 0.95] is 100% visually & physically open!
    for (const sgn of [-1, 1]) {
      const wx = sgn * 1.60;
      // Coursed grey-stone flanking wing base matching kit_palisade_stone_wall_seg
      b.box(1.20, 1.88, 0.86, PAL.greyC, wx, 0.09, 0);
      b.box(1.16, 1.02, 0.88, PAL.greyB, wx, 0.52, 0);
      b.box(1.20, 0.10, 0.90, PAL.quoin, wx, 1.02, 0);
      // 4 pointed oak palisade logs on each flanking wing
      for (let i = 0; i < 4; i++) {
        const lx = sgn * (1.16 + i * 0.30);
        const hVar = ((i * 29) % 4) * 0.026;
        const shaftH = 1.00 + hVar;
        const col = i % 2 === 0 ? PAL.oakMid : PAL.oakLight;
        b.cyl(0.112, 0.125, shaftH, 7, col, lx, 0.94 + shaftH * 0.5, 0);
        b.cone(0.115, 0.28, 7, PAL.oakLight, lx, 0.94 + shaftH + 0.14, 0);
      }
      // Flanking horizontal timber cross-rails
      for (const ry of [1.30, 1.78]) {
        b.box(1.18, 0.11, 0.10, PAL.oakDark, wx, ry, 0.16);
        b.box(1.18, 0.11, 0.10, PAL.oakDark, wx, ry, -0.16);
      }
      // Heavy iron-banded square oak gatepost at X = ±1.00
      const gx = sgn * 1.00;
      b.box(0.26, 2.52, 0.30, PAL.oakDark, gx, 1.08, 0);
      b.box(0.30, 0.10, 0.34, PAL.iron, gx, 0.65, 0, 0, 'metal');
      b.box(0.30, 0.10, 0.34, PAL.iron, gx, 1.76, 0, 0, 'metal');
      b.box(0.32, 0.08, 0.36, PAL.quoin, gx, 2.34, 0);
      // Swung-open pointed-oak gate leaf pivoted ~84° outward along +Z (leaving X=[-0.94, +0.94] completely clear!)
      const leafX = sgn * 1.06;
      for (let k = 0; k < 5; k++) {
        const lz = 0.20 + k * 0.195;
        const lh = 1.66 + (k === 2 ? 0.06 : 0);
        const col = k % 2 === 0 ? PAL.oakMid : PAL.oakDark;
        b.cyl(0.082, 0.090, lh, 7, col, leafX, 0.14 + lh * 0.5, lz);
        b.cone(0.086, 0.22, 7, PAL.oakLight, leafX, 0.14 + lh + 0.11, lz);
      }
      // Gate leaf horizontal bracing rails + diagonal brace + forged iron strap hinges
      for (const ry of [0.58, 1.48]) {
        b.box(0.22, 0.11, 0.92, PAL.oakDark, leafX, ry, 0.59);
        b.box(0.25, 0.07, 0.52, PAL.iron, leafX, ry, 0.32, 0, 'metal');
      }
      b.box(0.18, 0.09, 0.98, PAL.oakDark, leafX, 1.03, 0.59, 0, 'matte', 0.68);
    }
    // Wrought-iron gatepost lantern on the right gatepost (+X, +Z)
    b.box(0.06, 0.06, 0.28, PAL.iron, 1.02, 1.88, 0.16, 0, 'metal');
    b.box(0.18, 0.05, 0.18, PAL.iron, 1.02, 1.80, 0.26, 0, 'metal');
    b.box(0.18, 0.05, 0.18, PAL.iron, 1.02, 1.54, 0.26, 0, 'metal');
    b.box(0.13, 0.22, 0.13, 0xffb347, 1.02, 1.67, 0.26, 0, 'emissive');
  },

  kit_mine_trestle_chute(b) {
    // Sloped wooden ore-chute trough resting on tall X-braced timber trestle bents (14_silver_mines_angled.jpg)
    // Exact bounds: X=[-1.10, 1.10], Z=[-2.80, 2.80], Y=[-2.60, 2.40]
    const zTop = -2.65, yTop = 2.02;
    const zBot = 2.65, yBot = 0.44;
    const slopeAng = Math.atan2(yBot - yTop, zBot - zTop); // negative slope descending along +Z
    const chuteLen = Math.hypot(zBot - zTop, yBot - yTop);
    const ym = (yTop + yBot) * 0.5;

    // Sloped chute plank floor & twin raised oak sideboards
    b.box(1.16, 0.12, chuteLen, PAL.oakMid, 0, ym, 0, 0, 'matte', -slopeAng);
    for (const sx of [-0.56, 0.56]) {
      b.box(0.10, 0.38, chuteLen, PAL.oakDark, sx, ym + 0.18, 0, 0, 'matte', -slopeAng);
      b.box(0.12, 0.08, chuteLen, PAL.oakLight, sx, ym + 0.36, 0, 0, 'matte', -slopeAng);
    }
    // Cross-cleats & silver ore chunks inside the chute
    for (let i = -3; i <= 3; i++) {
      const cz = i * 0.72;
      const cy = ym + (cz / 5.30) * (yBot - yTop);
      b.box(1.26, 0.08, 0.12, PAL.oakDark, 0, cy - 0.08, cz, 0, 'matte', -slopeAng);
      if (i % 2 === 0) {
        b.addGeo(new THREE.OctahedronGeometry(0.18, 0), PAL.greyB, 'matte', (i * 0.12) % 0.3, cy + 0.15, cz, 0.4, 0.7, 0.2, 1.1, 0.75, 1.0);
        b.addGeo(new THREE.OctahedronGeometry(0.14, 0), PAL.ashlarA, 'matte', -0.22, cy + 0.13, cz + 0.22, 0.2, 0.3, 0.5, 1.0, 0.7, 1.1);
      }
    }
    // Upper timber loading hopper frame at -Z intake
    for (const sx of [-0.72, 0.72]) b.box(0.14, 0.48, 0.14, PAL.oakDark, sx, 2.12, -2.55);
    b.box(1.62, 0.14, 0.16, PAL.oakMid, 0, 2.31, -2.55);

    // 3 tall X-braced timber trestle bents descending down to -2.60
    const bents = [[-2.05, 1.84], [0.0, 1.23], [2.05, 0.62]];
    for (const [bz, topY] of bents) {
      const legH = topY - (-2.60);
      const legMid = (topY - 2.60) * 0.5;
      for (const sx of [-0.76, 0.76]) {
        b.box(0.18, legH, 0.18, PAL.oakDark, sx, legMid, bz);
      }
      // Cap timber beam & mid cross-beams
      b.box(1.88, 0.18, 0.22, PAL.oakMid, 0, topY - 0.14, bz);
      b.box(1.64, 0.14, 0.14, PAL.oakMid, 0, topY - 1.45, bz);
      b.box(1.64, 0.14, 0.14, PAL.oakMid, 0, -1.65, bz);
      // Diagonal X-bracing
      const brY = topY - 0.80;
      b.box(1.85, 0.10, 0.10, PAL.oakLight, 0, brY, bz + 0.10, 0, 'matte', 0, 0.62);
      b.box(1.85, 0.10, 0.10, PAL.oakLight, 0, brY, bz - 0.10, 0, 'matte', 0, -0.62);
    }
    // Longitudinal sway braces between bents
    for (const sx of [-0.76, 0.76]) {
      b.box(0.12, 0.14, 4.24, PAL.oakMid, sx, -0.65, 0);
    }
  },

  kit_camurac_wooden_gatehouse(b) {
    // Stone masonry lower arched portcullis gatehouse + overhanging dark-oak guard gallery + slate gable roof (04_camurac_angled.jpg)
    // Exact bounds: X=[-2.70, 2.70], Z=[-1.25, 1.25], Y=[-0.80, 5.65]
    // Central passage x in [-1.18..1.18] completely clear & walkable!
    for (const sx of [-1, 1]) {
      // Solid battered stone gatehouse piers (x in [-2.68,-1.18] & [1.18,2.68])
      b.box(1.48, 3.76, 2.24, PAL.stoneB, sx * 1.93, 1.08, 0);
      b.stoneCourse(1.46, 2.84, 2.28, 0.04, 0, 3, 5, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin], 0.02, sx * 1.93);
      b.box(1.56, 0.18, 2.34, PAL.quoin, sx * 1.93, 2.94, 0);
      // Front pier iron wall torch brackets with warm flame glow
      b.box(0.08, 0.34, 0.16, PAL.iron, sx * 1.44, 1.92, 1.18, 0, 'metal');
      b.addGeo(new THREE.OctahedronGeometry(0.10, 0), 0xffa638, 'emissive', sx * 1.44, 2.15, 1.20, 0, 0.4, 0, 0.85, 1.35, 0.85);
    }
    // Semicircular cut-stone arch vault & voussoirs over central passage (y = 2.15..3.02)
    b.box(2.46, 0.62, 2.18, PAL.stoneA, 0, 2.72, 0);
    for (let k = -4; k <= 4; k++) {
      const a = (k / 4) * 1.30;
      const vx = Math.sin(a) * 1.16;
      const vy = 1.62 + Math.cos(a) * 0.94;
      b.box(0.32, 0.30, 2.30, k === 0 ? PAL.quoin : PAL.stoneA, vx, vy, 0, 0, 'matte', 0, -a);
    }
    // Raised iron portcullis grille & teeth visible under arch
    for (let i = -3; i <= 3; i++) {
      b.box(0.055, 0.64, 0.055, PAL.iron, i * 0.30, 2.36, 0.42, 0, 'metal');
    }
    for (const hy of [2.22, 2.52]) b.box(2.26, 0.06, 0.06, PAL.iron, 0, hy, 0.42, 0, 'metal');

    // Heavy overhanging dark-oak timber corbel brackets supporting upper guard gallery
    for (let i = -4; i <= 4; i++) {
      b.box(0.16, 0.34, 2.48, PAL.oakDark, i * 0.62, 2.94, 0);
    }
    // Overhanging dark-oak half-timbered guard gallery (y = 3.06..4.34, x in [-2.68..2.68], z in [-1.24..1.24])
    b.box(5.32, 1.24, 2.40, PAL.oakMid, 0, 3.70, 0);
    for (const sz of [-1, 1]) {
      // Sill, lintel & vertical half-timber framing posts
      b.box(5.38, 0.14, 0.08, PAL.oakDark, 0, 3.12, sz * 1.21);
      b.box(5.38, 0.14, 0.08, PAL.oakDark, 0, 4.28, sz * 1.21);
      for (let i = -4; i <= 4; i++) {
        b.box(0.12, 1.24, 0.09, PAL.oakDark, i * 0.65, 3.70, sz * 1.21);
      }
      // 4 recessed dark watch-gallery shutter slits on front & back
      for (const wx of [-1.62, -0.54, 0.54, 1.62]) {
        b.box(0.36, 0.46, 0.08, PAL.slateDark, wx, 3.72, sz * 1.20);
        b.box(0.42, 0.06, 0.10, PAL.oakLight, wx, 3.47, sz * 1.21);
      }
    }
    // End walls & triangular timber-framed gables (x = ±2.66)
    const gShape = new THREE.Shape();
    gShape.moveTo(-1.18, 4.30);
    gShape.lineTo(1.18, 4.30);
    gShape.lineTo(0, 5.56);
    gShape.closePath();
    const gGeo = new THREE.ExtrudeGeometry(gShape, { depth: 5.26, bevelEnabled: false });
    gGeo.rotateY(Math.PI * 0.5);
    gGeo.translate(-2.63, 0, 0);
    gGeo.computeVertexNormals();
    b.buckets.matte.push({ geo: gGeo, rgb: hexToLinRgb(PAL.plasterWarm) });
    for (const sx of [-1, 1]) {
      b.box(0.10, 1.24, 2.42, PAL.oakDark, sx * 2.66, 3.70, 0);
      b.box(0.12, 1.22, 0.12, PAL.oakDark, sx * 2.66, 4.92, 0);
    }
    // Steep pitched charcoal-slate gable roof (ridge along X, slopes down along ±Z, bounded strictly in Z=[-1.25..1.25])
    const rDy = 1.24, rHz = 1.15;
    const rAng = Math.atan2(rDy, rHz);
    const rLen = Math.hypot(rDy, rHz) + 0.02;
    b.box(5.38, 0.12, rLen, PAL.slateA, 0, 4.94, -0.58, 0, 'matte', rAng);
    b.box(5.38, 0.12, rLen, PAL.slateB, 0, 4.94, 0.58, 0, 'matte', -rAng);
    b.box(5.38, 0.14, 0.20, PAL.slateDark, 0, 5.58, 0);
  },

  kit_border_watch_ruin(b) {
    // Jagged ruined 1244 limestone watch-keep tower on rock cliff (08_switchback_angled.jpg)
    // Exact bounds: X=[-2.40, 2.40], Z=[-2.20, 2.20], Y=[-0.90, 6.20]
    // Deep weathered foundation base (extends to -2.48m so hilltop slopes never expose an underside gap)
    b.box(4.72, 2.60, 3.55, PAL.stoneC, -0.02, -1.18, -0.25);

    // Main tall jagged ruined watch-keep tower (x in [-2.28, 0.56], z in [-1.96, 1.08])
    // Built from 4 corner piers + stepped jagged curtain walls so broken silhouette reads sharply!
    b.box(2.76, 4.85, 2.94, PAL.stoneB, -0.86, 2.45, -0.44);
    b.stoneCourse(2.80, 4.45, 2.98, 0.12, -0.44, 5, 7, [PAL.stoneA, PAL.stoneB, PAL.stoneC, PAL.quoin], 0.028, -0.86);
    // Jagged broken upper battlement towers/merlons peaking at y = 6.20
    const crownCols = [
      [-1.92, -1.56, 0.72, 1.38, 0.72, PAL.stoneA], // tallest NW broken corner -> y=6.20
      [-1.92, -0.48, 0.64, 0.86, 0.76, PAL.quoin],
      [-1.92, 0.68, 0.72, 1.15, 0.72, PAL.stoneA],
      [-0.86, -1.56, 0.88, 0.76, 0.56, PAL.stoneB],
      [-0.86, 0.72, 0.82, 0.62, 0.56, PAL.stoneB],
      [0.18, -1.56, 0.74, 1.02, 0.72, PAL.quoin],
      [0.18, 0.68, 0.72, 0.54, 0.72, PAL.stoneC],
    ];
    for (const [cx, cz, w, h, d, hex] of crownCols) {
      b.box(w, h, d, hex, cx, 4.82 + h * 0.5, cz);
    }
    // Recessed arched stone doorway on +Z face (x = -0.86) + weathered stone steps
    b.box(1.06, 1.72, 0.36, PAL.abbeyDark, -0.86, 0.88, 0.96);
    for (const sx of [-0.62, 0.62]) b.box(0.24, 1.78, 0.28, PAL.quoin, -0.86 + sx, 0.90, 1.04);
    for (let k = -2; k <= 2; k++) {
      const a = k * 0.55;
      b.box(0.28, 0.24, 0.32, k === 0 ? PAL.quoin : PAL.stoneA, -0.86 + Math.sin(a) * 0.56, 1.66 + Math.cos(a) * 0.32, 1.06, 0, 'matte', 0, -a);
    }
    b.box(1.52, 0.20, 0.52, PAL.stoneA, -0.86, 0.08, 1.32);
    b.box(1.68, 0.14, 0.38, PAL.stoneB, -0.86, 0.02, 1.68);
    // Recessed arrow-slit windows
    b.box(0.24, 0.68, 0.22, PAL.abbeyDark, -0.86, 3.45, 1.02);
    b.box(0.22, 0.62, 0.22, PAL.abbeyDark, -1.55, 4.25, 1.02);
    b.box(0.22, 0.66, 0.24, PAL.abbeyDark, -2.24, 3.65, -0.44);

    // Ruined lower eastern wing with open ruined window arch (x in [0.56, 2.34], z in [-1.62, 0.98])
    b.box(1.76, 1.25, 2.48, PAL.stoneB, 1.44, 0.64, -0.32);
    // Rear & east jagged wing walls
    b.box(1.78, 2.85, 0.52, PAL.stoneA, 1.44, 2.15, -1.32);
    b.box(0.56, 3.35, 2.42, PAL.stoneB, 2.08, 1.92, -0.32);
    b.box(0.58, 0.54, 0.72, PAL.quoin, 2.08, 3.82, -1.16);
    b.box(0.58, 0.42, 0.66, PAL.stoneA, 2.08, 3.52, 0.48);
    // Front (+Z) wing piers framing a dramatic open ruined stone window arch
    b.box(0.52, 2.45, 0.52, PAL.stoneA, 0.82, 1.95, 0.72);
    b.box(0.52, 2.72, 0.52, PAL.stoneA, 2.06, 2.08, 0.72);
    for (let k = -2; k <= 2; k++) {
      const a = k * 0.58;
      b.box(0.26, 0.22, 0.54, PAL.quoin, 1.44 + Math.sin(a) * 0.52, 2.46 + Math.cos(a) * 0.34, 0.72, 0, 'matte', 0, -a);
    }

    // Angular faceted limestone rubble pile around the ruin base
    const rubbleBounds = { minX: -2.38, maxX: 2.38, minY: -0.60, maxY: 1.05, minZ: -2.18, maxZ: 2.18 };
    const rk = new KarstCluster(4831, { bounds: rubbleBounds, moss: 0.04, ochre: 0.14 });
    rk.block({ x: 1.35, y: 0.32, z: 1.52, rx: 0.68, ry: 0.48, rz: 0.58, rotY: 0.35, detail: 1, cuts: 6 });
    rk.block({ x: 0.52, y: 0.22, z: 1.72, rx: 0.54, ry: 0.38, rz: 0.46, rotY: -0.25, detail: 1, cuts: 6 });
    rk.block({ x: -1.85, y: 0.26, z: 1.62, rx: 0.56, ry: 0.42, rz: 0.48, rotY: 0.48, detail: 1, cuts: 6 });
    rk.block({ x: 1.82, y: 0.28, z: -1.82, rx: 0.52, ry: 0.40, rz: 0.42, rotY: -0.40, detail: 1, cuts: 6 });
    rk.emitTo(b, 'matte');
  },

  // === 5. LUSH GOLDEN 3D WHEAT CROP PATCH (ZERO dark ground planks!) ===
  kit_wheat_field_patch(b) {
    // Soft rounded warm golden-harvest loam furrow mounds + 160+ lush golden 3D wheat stalks, nodding ripe ears & poppies
    // Non-colliding patch matching footprints.ts N(0, 0.85, [2.08, 2.09, 0.85, 2.95])
    const wheatP = [0xe8c458, 0xdcb040, 0xcda034, 0xf2d26e, 0xc0922e];
    const stalkP = [0xc9a03b, 0xb89032, 0xd8b24a];
    const rows = [-1.44, -0.72, 0.0, 0.72, 1.44];
    let seed = 8813;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let r = 0; r < rows.length; r++) {
      const rz = rows[r];
      // Soft low golden-earth tilled furrow ridge blending invisibly into crop soil splat
      b.cyl(0.20, 0.30, 3.68, 6, r % 2 === 0 ? 0x9b8248 : 0x8d753e, 0, -0.02, rz, 0, 0, Math.PI * 0.5);
      // Dense golden wheat sheaves (10 clumps per row = 50 multi-stalk clumps = 150 golden stalks + plump nodding grain ears!)
      for (let c = 0; c < 10; c++) {
        const cx = -1.68 + (c / 9) * 3.36 + (rnd() - 0.5) * 0.22;
        const cz = rz + (rnd() - 0.5) * 0.24;
        const sheafLeanX = 0.08 + (rnd() - 0.5) * 0.14;
        const sheafLeanZ = (rnd() - 0.5) * 0.16;
        for (let s = 0; s < 3; s++) {
          const ang = (s / 3) * Math.PI * 2 + rnd() * 0.9;
          const offR = 0.04 + rnd() * 0.11;
          const sx = cx + Math.cos(ang) * offR;
          const sz = cz + Math.sin(ang) * offR;
          const h = 0.54 + rnd() * 0.30;
          const tiltX = sheafLeanX + Math.cos(ang) * 0.16;
          const tiltZ = sheafLeanZ + Math.sin(ang) * 0.16;
          const sCol = stalkP[(r + c + s) % stalkP.length];
          const eCol = wheatP[(r * 3 + c + s) % wheatP.length];
          // Golden wheat straw stalk (3-sided prism with upward-bright lighting)
          const stalkGeo = new THREE.CylinderGeometry(0.018, 0.032, h, 3);
          const sn = stalkGeo.getAttribute('normal');
          for (let i = 0; i < sn.count; i++) sn.setXYZ(i, sn.getX(i) * 0.45, Math.max(0.75, sn.getY(i) * 0.5 + 0.8), sn.getZ(i) * 0.45);
          b.addGeo(stalkGeo, sCol, 'matte', sx, h * 0.48, sz, tiltZ, ang, -tiltX);
          stalkGeo.dispose();
          // Plump golden wheat ear head nodding gently at the top
          const tipX = sx + Math.sin(tiltX) * (h * 0.48);
          const tipZ = sz + Math.sin(tiltZ) * (h * 0.48);
          const earGeo = new THREE.OctahedronGeometry(0.072, 0);
          earGeo.scale(0.68, 2.05, 0.68);
          const en = earGeo.getAttribute('normal');
          for (let i = 0; i < en.count; i++) en.setXYZ(i, en.getX(i) * 0.55, Math.max(0.65, en.getY(i) * 0.5 + 0.72), en.getZ(i) * 0.55);
          b.addGeo(earGeo, eCol, 'matte', tipX, h * 0.86, tipZ, tiltZ * 1.45, ang, -tiltX * 1.45);
          earGeo.dispose();
        }
        // Occasional scarlet corn-poppy or azure cornflower woven among the golden wheat
        if ((r * 10 + c) % 9 === 4) {
          const isPoppy = (r + c) % 2 === 0;
          b.addGeo(new THREE.OctahedronGeometry(0.068, 0), isPoppy ? 0xd4382c : 0x4b74c8, 'matte', cx + 0.14, 0.46 + rnd() * 0.12, cz - 0.10, 0.2, rnd() * 3, 0.1, 1.15, 0.65, 1.15);
        }
      }
    }
  },

  // === 6. FOUR BESPOKE NON-REPEATING SCULPTED 3D KARST CRAG MASSIFS FOR LE CASTELLAS ===
  kit_castellas_crag_west(b) {
    // Sharp angular stepped Pyrenean limestone cliff strata wrapping Le Castellas SW & West ramparts (zero round boulders!)
    const bounds = { minX: -8.6, maxX: 5.8, minY: -13.0, maxY: 1.4, minZ: -8.4, maxZ: 8.4 };
    const k = new KarstCluster(7101, { bounds, turfBlend: 0.16, turfMinY: -9.5, ochre: 0.22, strataFreq: 1.75 });
    k.slab({ x: -1.0, y: -5.4, z: -3.2, w: 6.8, h: 13.6, d: 6.4, segX: 3, segY: 5, segZ: 2, rotY: 0.12, taperTopX: 0.86, taperTopZ: 0.84, shearX: 0.15, topSlopeX: 0.10, strataStep: 0.22, fissure: 0.16, chisel: 0.25, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: -1.4, y: -5.6, z: 3.2, w: 6.6, h: 13.2, d: 6.8, segX: 3, segY: 5, segZ: 2, rotY: -0.14, taperTopX: 0.85, taperTopZ: 0.84, shearX: 0.16, topSlopeZ: -0.08, strataStep: 0.23, fissure: 0.16, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: -4.0, y: -7.4, z: 0.2, w: 5.8, h: 10.6, d: 9.6, segX: 3, segY: 4, segZ: 2, rotY: 0.08, taperTopX: 0.80, taperTopZ: 0.82, shearX: 0.19, topSlopeX: 0.16, strataStep: 0.24, fissure: 0.17, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: -5.8, y: -9.4, z: 4.2, w: 4.6, h: 6.8, d: 6.0, segX: 2, segY: 3, segZ: 2, rotY: -0.18, taperTopX: 0.78, taperTopZ: 0.78, shearX: 0.20, topSlopeX: 0.18, strataStep: 0.20, fissure: 0.15, chisel: 0.25, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: -4.6, y: -8.6, z: -4.6, w: 4.8, h: 8.2, d: 5.2, segX: 2, segY: 3, segZ: 2, rotY: 0.22, taperTopX: 0.80, taperTopZ: 0.80, shearX: 0.18, topSlopeX: 0.15, strataStep: 0.22, fissure: 0.15, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.emitTo(b, 'matte');
  },

  kit_castellas_crag_south(b) {
    // Sharp angular stratified limestone cliff buttresses framing Le Castellas south ramparts
    const bounds = { minX: -6.8, maxX: 6.8, minY: -13.0, maxY: 1.4, minZ: -5.0, maxZ: 7.4 };
    const k = new KarstCluster(7209, { bounds, turfBlend: 0.16, turfMinY: -9.5, ochre: 0.23, strataFreq: 1.80 });
    k.slab({ x: -2.2, y: -5.4, z: 0.8, w: 6.4, h: 13.4, d: 5.8, segX: 3, segY: 5, segZ: 2, rotY: 0.10, taperTopX: 0.86, taperTopZ: 0.82, shearZ: -0.16, topSlopeZ: -0.11, strataStep: 0.22, fissure: 0.16, chisel: 0.25, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: 2.4, y: -5.8, z: 1.2, w: 6.2, h: 12.8, d: 5.6, segX: 3, segY: 5, segZ: 2, rotY: -0.12, taperTopX: 0.84, taperTopZ: 0.82, shearZ: -0.17, topSlopeZ: -0.12, strataStep: 0.23, fissure: 0.17, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: 0.2, y: -8.2, z: 4.0, w: 9.2, h: 8.8, d: 5.2, segX: 3, segY: 4, segZ: 2, rotY: -0.05, taperTopX: 0.80, taperTopZ: 0.74, shearZ: -0.20, topSlopeZ: -0.16, strataStep: 0.22, fissure: 0.16, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: -3.2, y: -9.4, z: 5.4, w: 4.6, h: 6.4, d: 3.8, segX: 2, segY: 3, segZ: 2, rotY: 0.18, taperTopX: 0.78, taperTopZ: 0.74, shearZ: -0.22, topSlopeZ: -0.18, strataStep: 0.20, fissure: 0.15, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.emitTo(b, 'matte');
  },

  kit_castellas_crag_north(b) {
    // Sheer stratified limestone escarpment plunging below Le Castellas northern curtain wall
    const bounds = { minX: -10.2, maxX: 10.2, minY: -13.0, maxY: 1.4, minZ: -8.2, maxZ: 5.0 };
    const k = new KarstCluster(7317, { bounds, turfBlend: 0.16, turfMinY: -9.5, ochre: 0.21, strataFreq: 1.70 });
    k.slab({ x: -5.4, y: -5.5, z: -1.4, w: 7.0, h: 13.4, d: 6.0, segX: 3, segY: 5, segZ: 2, rotY: -0.10, taperTopX: 0.86, taperTopZ: 0.82, shearZ: 0.16, topSlopeZ: 0.10, strataStep: 0.22, fissure: 0.16, chisel: 0.25, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: 0.4, y: -5.3, z: -1.8, w: 7.6, h: 13.6, d: 6.0, segX: 3, segY: 5, segZ: 2, rotY: 0.08, taperTopX: 0.86, taperTopZ: 0.82, shearZ: 0.16, topSlopeZ: 0.10, strataStep: 0.23, fissure: 0.16, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: 5.8, y: -5.7, z: -1.2, w: 6.8, h: 13.0, d: 5.8, segX: 3, segY: 5, segZ: 2, rotY: 0.12, taperTopX: 0.84, taperTopZ: 0.80, shearZ: 0.17, topSlopeZ: 0.11, strataStep: 0.22, fissure: 0.16, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: -1.4, y: -8.2, z: -4.6, w: 11.4, h: 8.8, d: 5.0, segX: 3, segY: 4, segZ: 2, rotY: -0.05, taperTopX: 0.80, taperTopZ: 0.74, shearZ: 0.20, topSlopeZ: 0.16, strataStep: 0.22, fissure: 0.16, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.emitTo(b, 'matte');
  },

  kit_castellas_crag_east(b) {
    // Stratified rock-cut limestone shoulders framing Le Castellas NE dry ditch & eastern escarpment
    const bounds = { minX: -5.4, maxX: 8.0, minY: -13.0, maxY: 1.4, minZ: -7.2, maxZ: 7.2 };
    const k = new KarstCluster(7423, { bounds, turfBlend: 0.16, turfMinY: -9.5, ochre: 0.22, strataFreq: 1.76 });
    k.slab({ x: 1.2, y: -5.5, z: -3.0, w: 6.4, h: 13.2, d: 5.8, segX: 3, segY: 5, segZ: 2, rotY: -0.12, taperTopX: 0.86, taperTopZ: 0.82, shearX: -0.16, topSlopeX: -0.10, strataStep: 0.22, fissure: 0.16, chisel: 0.25, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: 1.4, y: -5.6, z: 3.2, w: 6.4, h: 13.0, d: 6.0, segX: 3, segY: 5, segZ: 2, rotY: 0.14, taperTopX: 0.84, taperTopZ: 0.82, shearX: -0.17, topSlopeX: -0.11, strataStep: 0.22, fissure: 0.16, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.slab({ x: 4.4, y: -8.0, z: 0.4, w: 5.6, h: 9.0, d: 9.0, segX: 2, segY: 4, segZ: 2, rotY: -0.08, taperTopX: 0.80, taperTopZ: 0.78, shearX: -0.19, topSlopeX: -0.16, strataStep: 0.22, fissure: 0.16, chisel: 0.26, turfBlend: 0.16, turfMinY: -9.5 });
    k.emitTo(b, 'matte');
  },
};

const onlyAssets = new Set(process.argv.slice(2));
let count = 0;
for (const [name, fn] of Object.entries(ASSETS)) {
  if (onlyAssets.size > 0 && !onlyAssets.has(name)) continue;
  const b = new AssetBuilder();
  fn(b);
  const out = path.join(MODELS_DIR, `${name}.glb`);
  const info = b.writeGlb(out);
  count++;
  console.log(`[REDESIGN GLB] ${name}.glb -> ${info.tris} tris | X=[${info.min[0].toFixed(2)},${info.max[0].toFixed(2)}] Y=[${info.min[1].toFixed(2)},${info.max[1].toFixed(2)}] Z=[${info.min[2].toFixed(2)},${info.max[2].toFixed(2)}] | sRGB Lum med=${info.medLum.toFixed(1)} (p10=${info.p10Lum.toFixed(1)}, p90=${info.p90Lum.toFixed(1)})`);
}
console.log(`BUILT ${count} REDESIGN GLB ASSETS OK.`);
