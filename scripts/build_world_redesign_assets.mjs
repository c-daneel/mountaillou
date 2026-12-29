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

const ROOT = path.resolve('D:/Montaillou');
const MODELS_DIR = path.join(ROOT, 'models');

const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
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
  }
  addGeo(geo, hex, bucket = 'matte', x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shade = 1) {
    const g = geo.clone();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    if (x || y || z) g.translate(x, y, z);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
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
  gableRoof(w, d, yBase, yPeak, zCenter, hexA, hexB, ridgeHex, overhangX = 0.24, overhangZ = 0.22) {
    const hw = w * 0.5, dy = yPeak - yBase;
    const ang = Math.atan2(dy, hw), len = Math.hypot(dy, hw) + overhangX;
    const mx = hw * 0.5 + overhangX * 0.28, my = (yBase + yPeak) * 0.5;
    this.box(len, 0.14, d + overhangZ * 2, hexA, -mx, my, zCenter, 0, 'matte', 0, ang);
    this.box(len, 0.14, d + overhangZ * 2, hexB, mx, my, zCenter, 0, 'matte', 0, -ang);
    this.box(0.24, 0.16, d + overhangZ * 2 + 0.06, ridgeHex, 0, yPeak + 0.06, zCenter);
  }
  foixFlag(x, yBase, z, poleH = 1.8, dirX = 1) {
    const iron = 0x353a42, red = 0xb32025, gold = 0xdfa932;
    this.cyl(0.032, 0.042, poleH, 6, iron, x, yBase + poleH * 0.5, z, 0, 0, 0, 'metal');
    this.cyl(0.065, 0.035, 0.12, 6, gold, x, yBase + poleH + 0.05, z, 0, 0, 0, 'metal');
    for (let i = 0; i < 5; i++) {
      this.box(0.18, 0.58 - i * 0.02, 0.032, i % 2 === 0 ? gold : red, x + dirX * (0.12 + i * 0.175), yBase + poleH - 0.34, z + Math.sin(i * 0.7) * 0.025);
    }
  }
  brazierFire(x, yBase, z, scale = 1) {
    const stone = 0x676b72, iron = 0x2f343c, flameA = 0xff7b24, flameB = 0xffc84a;
    this.box(0.68 * scale, 0.34 * scale, 0.68 * scale, stone, x, yBase + 0.17 * scale, z);
    this.cyl(0.32 * scale, 0.20 * scale, 0.28 * scale, 8, iron, x, yBase + 0.46 * scale, z, 0, 0, 0, 'metal');
    this.addGeo(new THREE.OctahedronGeometry(0.24 * scale, 0), flameA, 'emissive', x, yBase + 0.70 * scale, z, 0.2, 0.4, 0, 0.9, 1.35, 0.9);
    this.addGeo(new THREE.OctahedronGeometry(0.16 * scale, 0), flameB, 'emissive', x, yBase + 0.84 * scale, z, -0.1, 0.9, 0.1, 0.75, 1.4, 0.75);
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
      for (const { geo, rgb } of parts) {
        const pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), ix = geo.getIndex();
        const r8 = Math.round(rgb[0] * 255), g8 = Math.round(rgb[1] * 255), b8 = Math.round(rgb[2] * 255);
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), o = (vo + i) * 3, c = (vo + i) * 4;
          posArr[o] = x; posArr[o + 1] = y; posArr[o + 2] = z;
          for (let a = 0; a < 3; a++) {
            const v = a === 0 ? x : a === 1 ? y : z;
            if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v;
            if (v < overallMin[a]) overallMin[a] = v; if (v > overallMax[a]) overallMax[a] = v;
          }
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
    return { tris: Math.round(totalTris), min: overallMin, max: overallMax };
  }
}

const PAL = {
  stoneA: 0xa49c8e, stoneB: 0x8f8779, stoneC: 0x787268, quoin: 0xb9b0a1,
  greyA: 0x8c8f94, greyB: 0x74787f, greyC: 0x5d626a, darkStone: 0x4b515a,
  slateA: 0x3b4450, slateB: 0x4b5563, slateDark: 0x2f3742,
  oakDark: 0x4c301c, oakMid: 0x6c4829, oakLight: 0x8a613c,
  plaster: 0xd8cdb6, plasterWarm: 0xcabca1, iron: 0x323740,
  foixRed: 0xb32025, foixGold: 0xdfa932, moss: 0x556c38,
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
    // Clean continuous crenellated castle curtain wall (x: -2.35..2.35, z: -0.52..0.52, deep skirt to -1.15)
    b.box(4.76, 1.35, 1.04, PAL.stoneC, 0, -0.48, 0);
    b.box(4.70, 2.55, 0.88, PAL.stoneA, 0, 1.44, 0);
    for (const mx of [-1.96, -0.98, 0, 0.98, 1.96]) b.box(0.56, 0.62, 0.36, PAL.quoin, mx, 3.02, 0.28);
    // Inner timber catwalk beam
    b.box(4.62, 0.14, 0.62, PAL.oakMid, 0, 2.26, -0.58);
    for (const px of [-1.65, 0, 1.65]) b.box(0.14, 2.35, 0.14, PAL.oakDark, px, 1.12, -0.80);
  },

  // === 2. MODULAR ZERO-GAP WALL, GATE & BRIDGE KITS ===
  kit_drystone_wall_seg(b) {
    b.box(4.32, 0.88, 0.72, PAL.stoneC, 0, -0.34, 0);
    b.box(4.28, 0.96, 0.62, PAL.stoneB, 0, 0.56, 0);
    for (let i = 0; i < 7; i++) {
      const sx = -1.86 + i * 0.62;
      b.box(0.56, 0.20, 0.68, i % 2 === 0 ? PAL.stoneA : PAL.quoin, sx, 1.10 + (i % 3) * 0.02, 0);
      b.box(0.48, 0.28, 0.66, i % 2 === 1 ? PAL.stoneA : PAL.stoneC, sx + 0.08, 0.44 + (i % 2) * 0.22, 0);
    }
    for (const sx of [-2.12, 2.12]) b.cyl(0.32, 0.36, 1.65, 8, PAL.stoneB, sx, 0.28, 0);
  },

  kit_drystone_corner_pier(b) {
    b.cyl(0.48, 0.56, 1.92, 10, PAL.stoneB, 0, 0.18, 0);
    b.cyl(0.54, 0.52, 0.20, 10, PAL.quoin, 0, 1.20, 0);
  },

  kit_drystone_paddock_gate(b) {
    // Left & right drystone piers + wings (x in [-2.16,-0.98] & [0.98,2.16]) leaving central 1.96m walkable!
    for (const sx of [-1, 1]) {
      b.box(1.16, 1.68, 0.68, PAL.stoneB, sx * 1.58, 0.18, 0);
      b.box(0.52, 1.96, 0.66, PAL.stoneA, sx * 1.18, 0.38, 0);
      b.box(0.58, 0.16, 0.72, PAL.quoin, sx * 1.18, 1.40, 0);
    }
    // Open wooden gate leaf swung inward on left pier
    b.box(0.10, 0.92, 1.22, PAL.oakMid, -0.96, 0.66, -0.66, 0.18);
    b.box(0.12, 0.12, 1.26, PAL.oakDark, -0.96, 0.38, -0.66, 0.18);
    b.box(0.12, 0.12, 1.26, PAL.oakDark, -0.96, 0.92, -0.66, 0.18);
  },

  kit_castrum_perimeter_wall(b) {
    b.box(4.56, 1.35, 0.96, PAL.stoneC, 0, -0.52, 0);
    b.box(4.52, 2.58, 0.84, PAL.stoneA, 0, 1.38, 0);
    b.box(4.58, 0.20, 0.98, PAL.slateA, 0, 2.74, 0);
    for (const bx of [-1.45, 0, 1.45]) b.box(0.38, 2.25, 0.22, PAL.stoneB, bx, 1.18, 0.48);
  },

  kit_castrum_round_turret(b) {
    b.cyl(1.06, 1.22, 1.45, 14, PAL.stoneC, 0, -0.45, 0);
    b.cyl(0.98, 1.08, 3.65, 14, PAL.stoneA, 0, 2.02, 0);
    b.cyl(1.12, 1.02, 0.28, 14, PAL.quoin, 0, 3.92, 0);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      b.box(0.42, 0.46, 0.28, PAL.quoin, Math.cos(a) * 0.96, 4.26, Math.sin(a) * 0.96, -a + Math.PI * 0.5);
    }
  },

  kit_castrum_arched_gate(b) {
    // Walkable central passage x in [-1.08..1.08], stone gable roof above y = 2.65
    for (const sx of [-1, 1]) {
      b.box(1.32, 3.85, 1.56, PAL.stoneA, sx * 1.78, 0.98, 0);
      b.box(1.42, 0.22, 1.66, PAL.quoin, sx * 1.78, 2.94, 0);
    }
    b.box(2.40, 1.05, 1.52, PAL.stoneB, 0, 3.10, 0);
    b.prismZ(1.50, 0, [[-2.44, 3.55], [2.44, 3.55], [0, 4.78]], PAL.stoneA);
    b.gableRoof(4.92, 1.56, 3.54, 4.82, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.28, 0.22);
    // Arch keystone & hanging lantern
    b.box(0.32, 0.42, 1.60, PAL.quoin, 0, 2.62, 0);
    b.box(0.18, 0.24, 0.18, 0xffc66e, 0.98, 2.18, 0.84, 0, 'emissive');
  },

  kit_castellas_gatehouse(b) {
    for (const sx of [-1, 1]) {
      b.box(1.38, 5.45, 2.18, PAL.stoneA, sx * 1.84, 1.65, 0);
      b.box(0.46, 4.85, 2.38, PAL.stoneB, sx * 1.44, 1.45, 0);
    }
    b.box(2.42, 2.15, 2.08, PAL.stoneA, 0, 3.68, 0);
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
    // Walkable oak trestle bridge spanning x in [-2.75..2.75], deckY = 0.22, deep bents down to -3.6
    b.box(5.54, 0.22, 1.98, PAL.oakMid, 0, 0.11, 0);
    for (let i = -8; i <= 8; i++) b.box(0.28, 0.04, 1.92, i % 2 === 0 ? PAL.oakLight : PAL.oakMid, i * 0.32, 0.23, 0);
    // Side railings
    for (const sz of [-0.94, 0.94]) {
      b.box(5.46, 0.10, 0.10, PAL.oakDark, 0, 0.98, sz);
      b.box(5.46, 0.08, 0.08, PAL.oakMid, 0, 0.58, sz);
      for (const px of [-2.55, -1.28, 0, 1.28, 2.55]) b.box(0.14, 1.08, 0.14, PAL.oakDark, px, 0.56, sz);
    }
    // Deep trestle legs & X-braces so bridge grounds cleanly across ditches/ravines
    for (const px of [-1.75, 0, 1.75]) {
      for (const sz of [-0.82, 0.82]) b.box(0.22, 3.80, 0.22, PAL.oakDark, px, -1.82, sz);
      b.box(0.14, 0.16, 1.80, PAL.oakMid, px, -1.10, 0);
      b.box(0.12, 2.40, 0.12, PAL.oakMid, px, -1.20, 0, 0, 'matte', 0.65);
      b.box(0.12, 2.40, 0.12, PAL.oakMid, px, -1.20, 0, 0, 'matte', -0.65);
    }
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
    b.box(4.56, 1.45, 1.12, PAL.greyC, 0, -0.58, 0);
    b.box(4.52, 2.68, 0.94, PAL.greyA, 0, 1.42, 0);
    b.box(4.52, 0.14, 0.72, PAL.oakMid, 0, 2.48, -0.62);
    for (const mx of [-1.90, -0.95, 0, 0.95, 1.90]) b.box(0.54, 0.62, 0.36, PAL.quoin, mx, 3.06, 0.28);
  },

  kit_city_round_watchtower(b) {
    b.cyl(1.36, 1.52, 1.55, 18, PAL.greyC, 0, -0.55, 0);
    b.cyl(1.24, 1.38, 3.85, 18, PAL.greyA, 0, 2.02, 0);
    b.cyl(1.42, 1.28, 0.42, 18, PAL.greyB, 0, 4.10, 0);
    b.cyl(1.48, 1.44, 0.68, 18, PAL.oakDark, 0, 4.62, 0);
    b.cone(1.84, 2.85, 18, PAL.slateA, 0, 6.32, 0);
    b.cyl(0.045, 0.065, 0.65, 6, PAL.iron, 0, 7.92, 0, 0, 0, 0, 'metal');
  },

  kit_city_watergate_arch(b) {
    // Fortified river watergate wall-bridge (x: -3.4..3.4) with twin flanking turrets & iron portcullis
    for (const sx of [-1, 1]) {
      b.box(1.56, 6.65, 2.15, PAL.greyA, sx * 2.65, 1.25, 0);
      b.box(1.68, 0.24, 2.26, PAL.quoin, sx * 2.65, 4.62, 0);
      for (const mx of [-0.55, 0.55]) {
        b.box(0.42, 0.46, 0.28, PAL.quoin, sx * 2.65 + mx, 4.95, 0.96);
        b.box(0.42, 0.46, 0.28, PAL.quoin, sx * 2.65 + mx, 4.95, -0.96);
      }
    }
    b.box(3.92, 1.75, 1.65, PAL.greyA, 0, 3.10, 0);
    for (const mx of [-1.45, -0.48, 0.48, 1.45]) {
      b.box(0.52, 0.55, 0.34, PAL.quoin, mx, 4.24, 0.65);
      b.box(0.52, 0.55, 0.34, PAL.quoin, mx, 4.24, -0.65);
    }
    // Iron river portcullis bars descending above the water surface
    for (let i = -5; i <= 5; i++) b.box(0.06, 2.25, 0.06, PAL.iron, i * 0.34, 1.38, 0, 0, 'metal');
    for (const hy of [0.55, 1.35, 2.05]) b.box(3.75, 0.08, 0.08, PAL.iron, 0, hy, 0, 0, 'metal');
  },

  kit_river_quay_wall(b) {
    b.box(4.52, 2.92, 0.92, PAL.greyB, 0, -0.68, 0);
    b.box(4.56, 0.26, 1.04, PAL.quoin, 0, 0.88, 0);
    for (const bx of [-1.45, 0, 1.45]) b.box(0.36, 2.40, 0.22, PAL.greyC, bx, -0.42, 0.50);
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
    // 2-story rough limestone Occitan ostal with dark lause slate roof, chimney & exterior timber stair
    b.box(3.72, 0.85, 3.04, PAL.stoneC, 0, -0.25, 0);
    b.box(3.54, 2.58, 2.86, PAL.stoneA, 0, 1.44, 0);
    b.prismZ(2.84, 0, [[-1.77, 2.72], [1.77, 2.72], [0, 3.92]], PAL.stoneB);
    b.gableRoof(3.58, 2.88, 2.70, 3.96, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.26, 0.24);
    // Stone chimney stack
    b.box(0.58, 1.65, 0.58, PAL.stoneB, 1.15, 3.85, -0.68);
    b.box(0.68, 0.14, 0.68, PAL.quoin, 1.15, 4.72, -0.68);
    // Door, stoop & warm glowing windows
    b.box(1.02, 1.48, 0.12, PAL.oakDark, -0.45, 0.90, 1.46);
    b.box(1.24, 0.16, 0.42, PAL.quoin, -0.45, 0.10, 1.62);
    b.windowLit(0.85, 1.32, 1.46, 0.52, 0.58, 0.08, 'z');
    b.windowLit(-0.65, 2.24, 1.46, 0.48, 0.48, 0.08, 'z');
    b.windowLit(0.85, 2.24, 1.46, 0.48, 0.48, 0.08, 'z');
    b.windowLit(1.80, 1.65, 0, 0.52, 0.56, 0.08, 'x');
    // Side lean-to wood porch / awning
    b.box(1.38, 0.10, 0.95, PAL.slateDark, -0.45, 1.96, 1.88, 0, 'matte', 0.28);
    for (const px of [-1.05, 0.15]) b.box(0.11, 1.82, 0.11, PAL.oakDark, px, 0.92, 2.24);
  },

  kit_occitan_ostal_b(b) {
    // Stone lower floor + cream half-timbered upper solier loft with dark slate roof
    b.box(3.84, 0.85, 3.12, PAL.stoneC, 0, -0.25, 0);
    b.box(3.58, 1.45, 2.86, PAL.stoneB, 0, 0.88, 0);
    b.box(3.78, 1.38, 3.06, PAL.plaster, 0, 2.28, 0);
    // Dark-oak half-timber framing beams on upper story
    for (const sz of [-1.55, 1.55]) {
      b.box(3.84, 0.12, 0.08, PAL.oakDark, 0, 1.64, sz);
      b.box(3.84, 0.12, 0.08, PAL.oakDark, 0, 2.92, sz);
      for (const px of [-1.85, -0.92, 0, 0.92, 1.85]) b.box(0.11, 1.36, 0.08, PAL.oakDark, px, 2.28, sz);
    }
    for (const sx of [-1.91, 1.91]) {
      b.box(0.08, 0.12, 3.12, PAL.oakDark, sx, 1.64, 0);
      b.box(0.08, 0.12, 3.12, PAL.oakDark, sx, 2.92, 0);
      for (const pz of [-1.48, 0, 1.48]) b.box(0.08, 1.36, 0.11, PAL.oakDark, sx, 2.28, pz);
    }
    b.prismZ(3.04, 0, [[-1.89, 2.96], [1.89, 2.96], [0, 4.22]], PAL.plasterWarm);
    b.gableRoof(3.82, 3.08, 2.94, 4.26, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.28, 0.24);
    b.box(0.56, 1.58, 0.56, PAL.stoneB, -1.20, 4.05, -0.75);
    b.box(0.98, 1.42, 0.12, PAL.oakDark, 0, 0.86, 1.46);
    b.windowLit(-1.15, 0.95, 1.46, 0.48, 0.50, 0.08, 'z');
    b.windowLit(1.15, 0.95, 1.46, 0.48, 0.50, 0.08, 'z');
    b.windowLit(-0.46, 2.30, 1.56, 0.50, 0.56, 0.08, 'z');
    b.windowLit(0.46, 2.30, 1.56, 0.50, 0.56, 0.08, 'z');
  },

  kit_alpine_buron_hut(b) {
    // Compact dry-stone highland shepherd/cheese buron hut
    b.box(3.02, 0.72, 2.48, PAL.stoneC, 0, -0.22, 0);
    b.box(2.86, 1.62, 2.32, PAL.stoneB, 0, 0.94, 0);
    b.prismZ(2.30, 0, [[-1.43, 1.74], [1.43, 1.74], [0, 2.68]], PAL.stoneA);
    b.gableRoof(2.90, 2.36, 1.72, 2.72, 0, PAL.slateDark, PAL.slateA, PAL.stoneC, 0.22, 0.22);
    b.box(0.46, 1.12, 0.46, PAL.stoneB, 0.95, 2.72, -0.45);
    b.box(0.84, 1.24, 0.10, PAL.oakDark, -0.35, 0.76, 1.18);
    b.windowLit(0.68, 1.04, 1.18, 0.42, 0.42, 0.08, 'z');
  },

  kit_comus_bell_chapel(b) {
    // Compact Romanesque stone chapel with semicircular apse & twin-arched clocher-mur bell gable
    b.box(3.52, 0.85, 4.18, PAL.stoneC, 0, -0.26, 0.10);
    b.box(3.26, 2.18, 3.48, PAL.stoneA, 0, 1.24, 0.16);
    b.cyl(1.06, 1.12, 1.92, 12, PAL.stoneB, 0, 1.06, -1.58);
    b.cone(1.22, 0.82, 12, PAL.slateA, 0, 2.42, -1.58);
    b.prismZ(3.46, 0.16, [[-1.63, 2.32], [1.63, 2.32], [0, 3.36]], PAL.stoneA);
    b.gableRoof(3.30, 3.50, 2.30, 3.40, 0.16, PAL.slateA, PAL.slateB, PAL.stoneC, 0.22, 0.20);
    // Front twin bell-gable
    for (const px of [-0.78, 0, 0.78]) b.box(0.28, 1.08, 0.34, PAL.quoin, px, 3.16, 1.84);
    b.box(1.92, 0.22, 0.38, PAL.quoin, 0, 3.78, 1.84);
    b.prismZ(0.34, 1.84, [[-0.96, 3.88], [0.96, 3.88], [0, 4.52]], PAL.stoneA);
    for (const bx of [-0.38, 0.38]) b.cyl(0.08, 0.16, 0.28, 8, 0xb08b46, bx, 3.34, 1.84, 0, 0, 0, 'metal');
    b.box(0.92, 1.44, 0.10, PAL.oakDark, 0, 0.88, 1.92);
    b.windowLit(-1.66, 1.38, 0.18, 0.30, 0.56, 0.08, 'x', PAL.stoneC);
    b.windowLit(1.66, 1.38, 0.18, 0.30, 0.56, 0.08, 'x', PAL.stoneC);
  },

  kit_valfoix_parish_church(b) {
    // Larger Valfoix Gothic/Romanesque parish church with tall slate-spired bell tower
    b.box(4.64, 0.90, 5.84, PAL.greyC, 0, -0.28, 0);
    b.box(4.32, 3.05, 5.20, PAL.stoneA, 0, 1.66, 0.12);
    for (const sx of [-1, 1]) for (const bz of [-1.8, 0.1, 2.0]) b.box(0.28, 2.85, 0.36, PAL.stoneB, sx * 2.26, 1.56, bz);
    b.prismZ(5.16, 0.12, [[-2.16, 3.18], [2.16, 3.18], [0, 4.55]], PAL.stoneA);
    b.gableRoof(4.36, 5.22, 3.16, 4.60, 0.12, PAL.slateA, PAL.slateB, PAL.stoneC, 0.26, 0.24);
    // Tall square western bell-tower & dark slate spire
    b.box(1.96, 5.45, 1.96, PAL.stoneB, 0, 2.85, -2.05);
    b.cone(1.52, 2.75, 4, PAL.slateDark, 0, 6.92, -2.05, 0, Math.PI * 0.25);
    b.box(0.06, 0.55, 0.06, PAL.iron, 0, 8.48, -2.05, 0, 'metal');
    b.box(0.32, 0.06, 0.06, PAL.iron, 0, 8.55, -2.05, 0, 'metal');
    b.box(1.18, 1.85, 0.14, PAL.oakDark, 0, 1.12, 2.74);
    for (const wz of [-0.85, 1.05]) {
      b.windowLit(-2.19, 1.85, wz, 0.42, 0.92, 0.08, 'x', PAL.stoneC);
      b.windowLit(2.19, 1.85, wz, 0.42, 0.92, 0.08, 'x', PAL.stoneC);
    }
  },

  kit_castellas_garrison_hall(b) {
    // Inner bailey rectangular stone hall/chapel
    b.box(4.86, 0.85, 3.24, PAL.stoneC, 0, -0.25, 0);
    b.box(4.62, 2.48, 2.98, PAL.stoneA, 0, 1.40, 0);
    for (const sx of [-1.5, 0, 1.5]) {
      b.box(0.34, 2.35, 0.24, PAL.stoneB, sx, 1.32, 1.56);
      b.box(0.34, 2.35, 0.24, PAL.stoneB, sx, 1.32, -1.56);
    }
    b.prismZ(2.96, 0, [[-2.31, 2.62], [2.31, 2.62], [0, 3.85]], PAL.stoneB);
    b.gableRoof(4.66, 3.00, 2.60, 3.88, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.26, 0.22);
    b.box(1.06, 1.56, 0.12, PAL.oakDark, 0, 0.92, 1.52);
    b.windowLit(-1.12, 1.56, 1.52, 0.42, 0.64, 0.08, 'z', PAL.stoneC);
    b.windowLit(1.12, 1.56, 1.52, 0.42, 0.64, 0.08, 'z', PAL.stoneC);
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
    b.foixFlag(-2.45, 0, 1.65, 2.15, 1);
    b.foixFlag(2.45, 0, 1.65, 2.15, -1);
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
    // 2-story 4-arch stone bathhouse hospice facing the Bassin des Ladres
    b.box(6.48, 0.85, 3.84, PAL.stoneC, 0, -0.26, 0);
    // Ground-floor vaulted 4-arch colonnade along +Z front + solid back/side stone walls
    b.box(6.24, 1.88, 0.42, PAL.stoneA, 0, 1.10, -1.58);
    for (const sx of [-1, 1]) b.box(0.44, 1.88, 3.56, PAL.stoneA, sx * 2.94, 1.10, 0);
    for (const px of [-2.94, -1.47, 0, 1.47, 2.94]) b.box(0.42, 1.82, 0.46, PAL.quoin, px, 1.06, 1.56);
    b.box(6.32, 0.34, 0.48, PAL.stoneB, 0, 2.02, 1.56);
    // Upper stone hospice floor & dark slate roof
    b.box(6.28, 1.62, 3.58, PAL.stoneA, 0, 2.94, 0);
    b.prismZ(3.56, 0, [[-3.14, 3.74], [3.14, 3.74], [0, 5.10]], PAL.stoneB);
    b.gableRoof(6.32, 3.60, 3.72, 5.14, 0, PAL.slateA, PAL.slateB, PAL.stoneC, 0.28, 0.24);
    for (const wx of [-2.05, -0.68, 0.68, 2.05]) b.windowLit(wx, 2.95, 1.82, 0.48, 0.64, 0.08, 'z', PAL.stoneC);
    b.box(0.62, 1.55, 0.62, PAL.stoneB, -2.2, 4.85, -0.85);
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
    // Multi-bay ruined Gothic Cistercian abbey nave arcade walls & broken pillars
    b.box(8.80, 0.42, 5.20, PAL.greyC, 0, -0.05, 0);
    for (const sz of [-2.42, 2.42]) {
      for (const px of [-3.9, -1.95, 0, 1.95, 3.9]) {
        const h = Math.abs(px) < 2.5 ? 4.35 : 3.45;
        b.box(0.62, h, 0.68, PAL.greyA, px, h * 0.5 + 0.12, sz);
      }
      // Upper ruined arcade lintels & broken clerestory merlons
      b.box(6.15, 0.68, 0.54, PAL.greyB, 0, 3.85, sz);
      b.box(1.45, 0.52, 0.54, PAL.quoin, -2.95, 2.92, sz);
      b.box(1.45, 0.52, 0.54, PAL.quoin, 2.95, 2.92, sz);
    }
    // Semicircular broken eastern apse wall
    for (let k = -2; k <= 2; k++) {
      const a = k * 0.42;
      b.box(0.68, 3.15 - Math.abs(k) * 0.25, 0.56, PAL.greyA, 4.4 + Math.cos(a) * 1.4, 1.52, Math.sin(a) * 2.2, -a);
    }
  },

  kit_watchtower_beacon_plinth(b) {
    // Stepped dark-stone pyramid dais with 4 blazing corner stone braziers for Watchtower Ridge
    b.box(6.60, 0.42, 6.60, PAL.darkStone, 0, 0.08, 0);
    b.box(5.60, 0.36, 5.60, PAL.greyC, 0, 0.46, 0);
    b.box(4.60, 0.34, 4.60, PAL.greyB, 0, 0.80, 0);
    for (const sx of [-2.45, 2.45]) for (const sz of [-2.45, 2.45]) b.brazierFire(sx, 0.64, sz, 1.05);
  },
};

let count = 0;
for (const [name, fn] of Object.entries(ASSETS)) {
  const b = new AssetBuilder();
  fn(b);
  const out = path.join(MODELS_DIR, `${name}.glb`);
  const info = b.writeGlb(out);
  count++;
  console.log(`[REDESIGN GLB] ${name}.glb -> ${info.tris} tris | X=[${info.min[0].toFixed(2)},${info.max[0].toFixed(2)}] Y=[${info.min[1].toFixed(2)},${info.max[1].toFixed(2)}] Z=[${info.min[2].toFixed(2)},${info.max[2].toFixed(2)}]`);
}
console.log(`BUILT ${count} REDESIGN GLB ASSETS OK.`);
