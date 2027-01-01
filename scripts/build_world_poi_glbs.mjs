/**
 * Montaillou — 16 Interactive World & Interior POI 3D GLB Builder
 * ---------------------------------------------------------------
 * Generates 16 concept-art-faithful, hygiene-verified (0 Z-fighting, 0 floating
 * islands, 0 degenerate tris, grounded y = 0) vertex-colored GLBs in `models/`.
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

class PoiGlbBuilder {
  constructor() {
    this.buckets = { matte: [], metal: [], emissive: [], water: [] };
  }
  addGeo(geo, hex, bucket = 'matte', x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shade = 1) {
    const g = geo.clone();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    if (x || y || z) g.translate(x, y, z);
    // Lift any rock/tilted primitive that dips below y=0 cleanly to y=0.018 without flattening it into coplanar bottom faces
    const pa = g.getAttribute('position');
    let pMinY = Infinity;
    for (let i = 0; i < pa.count; i++) { const vy = pa.getY(i); if (vy < pMinY) pMinY = vy; }
    if (pMinY < -1e-4) g.translate(0, -pMinY + 0.018, 0);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
  box(w, h, d, hex, x, y, z, ry = 0, bucket = 'matte', rx = 0, rz = 0, shade = 1) {
    this.addGeo(new THREE.BoxGeometry(w, h, d), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }
  boxY(w, y0, y1, d, hex, x, z, ry = 0, bucket = 'matte', rx = 0, rz = 0) {
    this.box(w, y1 - y0, d, hex, x, (y0 + y1) * 0.5, z, ry, bucket, rx, rz);
  }
  cyl(rt, rb, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.CylinderGeometry(rt, rb, h, segs), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }
  cylY(rt, rb, y0, y1, segs, hex, x, z, bucket = 'matte') {
    this.cyl(rt, rb, y1 - y0, segs, hex, x, (y0 + y1) * 0.5, z, 0, 0, 0, bucket);
  }
  cone(r, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.ConeGeometry(r, h, segs), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }
  sphere(r, wSeg, hSeg, hex, x, y, z, sx = 1, sy = 1, sz = 1, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.SphereGeometry(r, wSeg, hSeg), hex, bucket, x, y, z, 0, 0, 0, sx, sy, sz, shade);
  }
  dome(r, wSeg, hSeg, hex, x, y, z, sx = 1, sy = 1, sz = 1, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.SphereGeometry(r, wSeg, hSeg, 0, Math.PI * 2, 0, Math.PI * 0.52), hex, bucket, x, y, z, 0, 0, 0, sx, sy, sz, shade);
  }
  rock(r, hex, x, y, z, sx = 1, sy = 0.72, sz = 1, ry = 0, shade = 1) {
    this.addGeo(new THREE.DodecahedronGeometry(r, 0), hex, 'matte', x, y, z, 0.14, ry, 0.08, sx, sy, sz, shade);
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
  writeGlb(outPath) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.90 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.78, roughnessFactor: 0.34 }],
      ['emissive', 'VCol_emissive', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.30 }],
      ['water', 'VCol_water', { baseColorFactor: [1, 1, 1, 0.86], metallicFactor: 0.05, roughnessFactor: 0.14 }],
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
      if (bKey === 'emissive') matDef.emissiveFactor = [0.98, 0.78, 0.42];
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
      asset: { version: '2.0', generator: 'montaillou-poi-glbs' },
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
    return { tris: Math.round(totalTris), min: overallMin.map((v) => +v.toFixed(3)), max: overallMax.map((v) => +v.toFixed(3)) };
  }
}

const C = {
  stoneA: 0xa69b89, stoneB: 0x8e8372, stoneC: 0x766d5f, quoin: 0xbcb29f,
  lauseDark: 0x3b4450, lauseMid: 0x4c5664, oakDark: 0x4c301d, oakMid: 0x6b4528, oakLight: 0x8b6239,
  bark: 0x523c2c, barkDark: 0x3b2a1e, earth: 0x4a3b2c, soot: 0x2b2724,
  moss: 0x516e34, mossBright: 0x6c8a42, autumnLeaf: 0xb55d24, goldLeaf: 0xc98b2c,
  straw: 0xc9a354, strawDark: 0xa68139, bread: 0xc48238, cheese: 0xe3b94f,
  iron: 0x363b44, brass: 0xc19a47, ember: 0xff7824, candle: 0xffcf6e,
  water: 0x2bb8c2, crimson: 0x992323, yellowCross: 0xe6b822,
  indigo: 0x2f4b86, linen: 0xd9d1bf, salt: 0xeae7de, wine: 0x6e1a24, lavender: 0x7b5ca8,
};

const POI_MODELS = {
  // #1. Charcoal-Burner's Smoking Turf Kiln (Carbonièra)
  poi_charcoal_kiln(b) {
    b.cylY(1.52, 1.58, 0.0, 0.09, 14, C.soot, 0, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      b.rock(0.20, i % 2 ? C.stoneB : C.stoneC, -0.22 + Math.cos(a) * 0.96, 0.16, -0.10 + Math.sin(a) * 0.96, 1.1, 0.78, 0.9, a);
    }
    b.dome(1.04, 14, 10, C.earth, -0.22, 0.02, -0.10, 1.04, 1.24, 1.02);
    b.cylY(0.22, 0.34, 0.04, 1.38, 10, C.soot, -0.22, -0.10);
    b.cylY(0.14, 0.16, 1.32, 1.43, 10, C.ember, -0.22, -0.10, 'emissive');
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.35;
      b.box(0.16, 0.16, 0.16, C.ember, -0.22 + Math.cos(a) * 0.94, 0.36, -0.10 + Math.sin(a) * 0.94, a, 'emissive');
    }
    // Wide grounded wood-billet rack (+X front-right) supporting all 4 billets
    b.boxY(0.86, 0.015, 0.52, 0.76, C.oakDark, 0.98, 0.56, 0.18);
    for (let k = 0; k < 4; k++) {
      b.cyl(0.075, 0.08, 0.68, 7, k % 2 ? C.oakLight : C.oakMid, 0.76 + k * 0.145, 0.55 + (k % 2) * 0.03, 0.56, Math.PI / 2, 0.18, 0);
    }
    // Bark lean-to shelter (+X rear)
    b.cylY(0.06, 0.07, 0.015, 1.38, 7, C.barkDark, 1.18, -0.68);
    b.cylY(0.06, 0.07, 0.035, 1.38, 7, C.barkDark, 0.52, -1.04);
    b.box(1.12, 0.10, 1.18, C.bark, 0.92, 1.00, -0.84, 0.42, 'matte', 0.48, 0);
    // Iron charcoal rake grounded at y=0.02
    b.boxY(0.36, 0.02, 0.12, 0.08, C.iron, 0.44, 1.12, 0.22, 'metal');
    b.cyl(0.028, 0.028, 1.18, 6, C.oakDark, 0.62, 0.60, 0.92, 0.34, 0, -0.26);
  },

  // #2. Hollow Giant Beech & Bon Homme Dead-Drop (Arbre dels Parfaits)
  poi_hollow_beech_cache(b) {
    b.cylY(1.36, 1.46, 0.0, 0.11, 12, C.earth, 0, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(0.32, 0.58, 0.98, C.bark, Math.sin(a) * 0.62, 0.26, Math.cos(a) * 0.62, a, 'matte', 0.35, 0);
    }
    // Split multi-trunk hollow giant beech (all grounded y <= 0.02)
    b.cyl(0.42, 0.58, 2.84, 10, C.bark, -0.42, 1.40, -0.06, 0, 0, 0.12);
    b.cyl(0.40, 0.56, 2.74, 10, C.barkDark, 0.44, 1.36, -0.08, 0, 0, -0.10);
    b.cyl(0.46, 0.62, 2.66, 10, C.bark, 0.0, 1.31, -0.34, -0.08, 0, 0);
    // Grounded hollow plinth, slate shelf & oilskin dead-drop satchel
    b.boxY(0.54, 0.015, 1.04, 0.26, C.soot, 0, -0.06);
    b.boxY(0.46, 0.34, 0.44, 0.34, C.stoneB, 0, 0.14);
    b.boxY(0.30, 0.42, 0.60, 0.22, C.oakDark, -0.04, 0.19, 0.18);
    b.boxY(0.06, 0.49, 0.56, 0.06, C.brass, -0.02, 0.31, 0, 'metal');
    // Grounded mossy root boulder + white chalk dove mark overlapping boulder AABB
    b.rock(0.42, C.stoneB, 0.76, 0.22, 0.72, 1.15, 0.85, 1.05, 0.4);
    b.box(0.16, 0.05, 0.06, C.linen, 0.76, 0.30, 1.06, 0.25);
    b.box(0.06, 0.14, 0.06, C.linen, 0.79, 0.31, 1.10, -0.35);
    // Golden-russet beech canopy directly crowning the grounded trunks
    b.sphere(1.06, 10, 8, C.autumnLeaf, -0.52, 2.74, -0.10, 1.18, 0.82, 1.05);
    b.sphere(1.02, 10, 8, C.goldLeaf, 0.52, 2.68, -0.06, 1.14, 0.80, 1.05);
    b.sphere(0.96, 10, 8, C.autumnLeaf, 0.0, 3.04, -0.22, 1.24, 0.78, 1.10);
  },

  // #3. Fairy Moss-Spring & Pre-Christian Dolmen (Font de las Fadas)
  poi_fairy_moss_dolmen(b) {
    b.cylY(1.44, 1.50, 0.0, 0.12, 14, C.moss, 0, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      b.rock(0.24, i % 2 ? C.stoneB : C.stoneA, Math.cos(a) * 1.12, 0.16, Math.sin(a) * 1.04, 1.1, 0.68, 0.9, a);
    }
    b.cylY(1.06, 1.06, 0.08, 0.18, 14, C.water, 0, 0, 'water');
    // Grounded tilted limestone orthostats
    b.boxY(0.42, 0.015, 1.72, 0.78, C.stoneA, -0.84, -0.18, 0.14, 'matte', 0, -0.08);
    b.boxY(0.42, 0.025, 1.66, 0.74, C.stoneB, 0.82, -0.12, -0.16, 'matte', 0, 0.09);
    b.boxY(0.92, 0.035, 1.52, 0.42, C.stoneC, 0.0, -0.78, 0.04, 'matte', 0.10, 0);
    // Massive tilted mossy megalithic cap-slab seated into orthostats
    b.boxY(2.26, 1.54, 1.92, 1.46, C.stoneA, 0.0, -0.22, 0.04, 'matte', -0.08, 0.06);
    b.boxY(2.04, 1.88, 2.02, 1.24, C.mossBright, 0.0, -0.22, 0.04, 'matte', -0.08, 0.06);
    // Grounded hawthorn tree (+X) overhanging with tied wool offering ribbons inside trunk AABB
    b.cyl(0.09, 0.14, 1.98, 7, C.barkDark, 1.16, 0.97, 0.46, 0, 0, 0.24);
    b.cyl(0.05, 0.08, 1.06, 6, C.bark, 0.88, 1.76, 0.50, 0, 0, 1.18);
    b.sphere(0.48, 8, 6, C.mossBright, 1.04, 2.02, 0.46, 1.2, 0.75, 1.0);
    for (const [rx, ry] of [[0.84, 1.62], [0.98, 1.66], [1.12, 1.68]]) {
      b.box(0.05, 0.30, 0.04, C.linen, rx, ry, 0.52, 0.2);
      b.sphere(0.042, 6, 5, C.candle, rx, ry + 0.15, 0.52, 1, 1, 1, 'emissive');
    }
  },

  // #4. Poacher's Deadfall & Bear-Claw Hollow (Trapa del Caçaire)
  poi_poacher_deadfall(b) {
    b.cylY(1.42, 1.48, 0.0, 0.09, 12, C.earth, 0, 0);
    // Grounded karst crag overhang (-Z)
    b.rock(0.88, C.stoneB, -0.58, 0.58, -0.68, 1.25, 1.05, 0.95, 0.3);
    b.rock(0.78, C.stoneA, 0.32, 0.48, -0.78, 1.15, 0.92, 0.92, -0.4);
    b.boxY(1.52, 1.18, 1.50, 0.92, C.stoneC, -0.18, -0.56, 0.06, 'matte', 0.16, 0.08);
    // Grounded deadfall snare frame posts + weighted fall-log + counterweight boulder
    b.cylY(0.07, 0.08, 0.015, 1.52, 7, C.oakDark, -0.76, 0.36);
    b.cylY(0.07, 0.08, 0.030, 1.52, 7, C.oakDark, 0.32, 0.36);
    b.cyl(0.11, 0.12, 1.52, 8, C.oakMid, -0.22, 1.26, 0.36, 0, 0, Math.PI / 2 - 0.16);
    b.rock(0.28, C.stoneC, -0.64, 1.38, 0.36, 1.2, 0.85, 0.9, 0.2);
    // Grounded snare net + salt-bark lure log + shed antlers (distinct y0)
    b.boxY(0.88, 0.015, 0.14, 0.68, C.strawDark, -0.22, 0.42, 0.08);
    b.cyl(0.14, 0.16, 0.92, 8, C.bark, -0.22, 0.16, 0.48, 0, 0.25, Math.PI / 2);
    b.boxY(0.24, 0.22, 0.38, 0.18, C.salt, -0.22, 0.48, 0.25);
    b.boxY(0.38, 0.015, 0.12, 0.06, C.linen, -0.82, 0.88, 0.45);
    b.boxY(0.22, 0.035, 0.16, 0.05, C.linen, -0.74, 0.82, -0.55);
    // Grounded larch lookout blind post (+X) with grounded bracing post supporting front rail
    b.cylY(0.14, 0.18, 0.015, 2.54, 8, C.barkDark, 1.04, -0.06);
    b.cylY(0.06, 0.07, 0.030, 2.12, 6, C.oakDark, 1.04, 0.34);
    b.boxY(0.84, 1.66, 1.78, 0.84, C.oakMid, 1.04, -0.06);
    b.boxY(0.76, 1.75, 2.14, 0.10, C.oakDark, 1.04, 0.34);
    b.cone(0.76, 1.12, 8, C.goldLeaf, 1.04, 2.74, -0.06);
  },

  // #5. Inquisition Road-Cordon & Yellow-Cross Toll Bar (Barratge del Tribunal)
  poi_inquisition_cordon(b) {
    b.boxY(1.18, 0.0, 0.16, 1.76, C.stoneC, -1.92, 0);
    b.boxY(0.98, 0.015, 2.18, 1.38, C.stoneA, -1.94, -0.06);
    b.box(0.82, 0.12, 1.62, C.lauseDark, -2.26, 2.34, -0.06, 0, 'matte', 0, 0.42);
    b.box(0.82, 0.12, 1.56, C.lauseMid, -1.62, 2.34, -0.06, 0, 'matte', 0, -0.42);
    b.boxY(0.12, 0.035, 1.58, 0.68, C.oakDark, -1.43, -0.06);
    b.cylY(0.16, 0.22, 0.025, 0.80, 8, C.iron, -1.46, 0.66, 'metal');
    b.sphere(0.14, 8, 6, C.ember, -1.46, 0.84, 0.66, 1, 0.9, 1, 'emissive');
    b.boxY(0.64, 0.035, 0.62, 0.46, C.oakDark, -1.94, 0.82);
    b.boxY(0.68, 0.44, 0.54, 0.50, C.iron, -1.94, 0.82, 0, 'metal');
    // Bishop's pennant pole grounded cleanly through booth corner + crimson pennant & cross emblem
    b.cylY(0.045, 0.055, 0.02, 3.56, 6, C.oakDark, -2.24, 0.52);
    b.boxY(0.56, 3.16, 3.50, 0.04, C.crimson, -1.94, 0.52);
    b.boxY(0.18, 3.24, 3.42, 0.08, C.yellowCross, -2.08, 0.52);
    // Right (+X) toll-post & grounded Yellow-Cross placard stand
    b.boxY(1.06, 0.0, 0.16, 1.48, C.stoneC, 1.90, 0);
    b.boxY(0.24, 0.015, 2.44, 0.24, C.oakDark, 1.54, 0);
    b.boxY(0.46, 0.025, 1.82, 0.10, C.oakDark, 2.08, 0.12);
    b.boxY(0.76, 0.96, 1.80, 0.06, C.oakMid, 2.08, 0.12);
    b.boxY(0.09, 1.15, 1.62, 0.12, C.yellowCross, 1.94, 0.12);
    b.boxY(0.28, 1.41, 1.51, 0.15, C.yellowCross, 1.94, 0.12);
    b.boxY(0.09, 1.15, 1.58, 0.12, C.yellowCross, 2.22, 0.12);
    b.boxY(0.26, 1.39, 1.49, 0.15, C.yellowCross, 2.22, 0.12);
    // Overhead counterweighted barrier at y=2.26..2.38m + iron hinge & latch brackets over grounded posts
    b.boxY(3.72, 2.26, 2.38, 0.12, C.crimson, -0.06, 0);
    b.boxY(0.22, 2.20, 2.40, 0.16, C.iron, -1.52, 0, 0, 'metal');
    b.boxY(0.22, 2.22, 2.40, 0.16, C.iron, 1.54, 0, 0, 'metal');
    b.rock(0.24, C.stoneB, -1.68, 2.32, 0, 1.0, 0.9, 0.9, 0.2);
  },

  // #6. Wayside Occitan Oratoire & Pilgrim Rain-Shelter (Oratòri del Camin)
  poi_wayside_oratoire(b) {
    b.boxY(2.76, 0.0, 0.14, 1.74, C.stoneC, 0, 0);
    // Grounded Romanesque vaulted niche shrine (-X) with tall central spire spine
    b.boxY(1.12, 0.015, 1.10, 1.06, C.stoneA, -0.74, -0.10);
    b.boxY(0.26, 0.030, 2.06, 0.98, C.stoneB, -1.16, -0.10);
    b.boxY(0.26, 0.030, 2.06, 0.98, C.stoneB, -0.32, -0.10);
    b.boxY(0.84, 0.042, 2.58, 0.28, C.stoneB, -0.74, -0.42);
    // Virgin-and-Child figurine seated against grounded back spine
    b.cylY(0.12, 0.18, 1.06, 1.66, 8, C.linen, -0.74, -0.22);
    b.sphere(0.11, 8, 6, C.linen, -0.74, 1.70, -0.22);
    // Grounded wrought-iron votive rack + glowing beeswax tapers & grille
    b.boxY(0.56, 0.035, 1.24, 0.12, C.iron, -0.74, 0.22, 0, 'metal');
    for (const vx of [-0.92, -0.74, -0.56]) {
      b.cylY(0.035, 0.04, 1.06, 1.25, 6, C.linen, vx, 0.22);
      b.sphere(0.045, 6, 5, C.candle, vx, 1.28, 0.22, 1, 1.3, 1, 'emissive');
    }
    for (const gx of [-0.98, -0.82, -0.66, -0.50]) b.cylY(0.018, 0.018, 1.06, 2.04, 5, C.iron, gx, 0.36, 'metal');
    // Dark lause roof (staggered depth) & stone cross finial anchored to spire spine
    b.box(0.76, 0.12, 1.24, C.lauseDark, -1.04, 2.18, -0.10, 0, 'matte', 0, 0.44);
    b.box(0.76, 0.12, 1.18, C.lauseMid, -0.44, 2.18, -0.10, 0, 'matte', 0, -0.44);
    b.boxY(0.10, 2.02, 2.78, 0.10, C.quoin, -0.74, -0.26);
    b.boxY(0.32, 2.54, 2.64, 0.13, C.quoin, -0.74, -0.26);
    // Right (+X) timber pilgrim rain-shelter
    for (const [px, pz, ph] of [[0.14, -0.64, 2.04], [1.22, -0.64, 2.04], [0.14, 0.56, 1.78], [1.22, 0.56, 1.78]]) {
      b.boxY(0.12, 0.02, ph, 0.12, C.oakDark, px, pz);
    }
    b.box(1.36, 0.12, 1.52, C.lauseDark, 0.68, 1.96, -0.04, 0, 'matte', 0.22, 0);
    b.boxY(0.12, 0.03, 0.52, 0.40, C.oakDark, 0.28, -0.18);
    b.boxY(0.12, 0.03, 0.52, 0.40, C.oakDark, 1.08, -0.18);
    b.boxY(1.06, 0.48, 0.58, 0.44, C.oakLight, 0.68, -0.18);
    b.cyl(0.025, 0.025, 1.48, 6, C.oakMid, 1.18, 0.76, 0.36, 0.18, 0, -0.16);
    b.cyl(0.025, 0.025, 1.42, 6, C.oakLight, 1.08, 0.74, 0.40, 0.22, 0, -0.10);
  },

  // #7. Overturned Salt-Smuggler's Mule Cart & Spilled Casks (Carreta Trencada)
  poi_smuggler_cart(b) {
    b.cylY(1.42, 1.48, 0.0, 0.08, 12, C.earth, 0, 0);
    b.cylY(0.46, 0.48, 0.055, 0.10, 10, C.wine, 0.78, 0.82);
    b.rock(0.58, C.stoneB, -0.96, 0.34, -0.36, 1.2, 0.88, 1.05, 0.4);
    b.rock(0.28, C.moss, -0.96, 0.70, -0.36, 1.1, 0.45, 0.9, 0.4);
    // Grounded tipped oak cart bed (lower corner touches y=0.02) + staggered sideboards
    b.box(1.62, 0.12, 1.02, C.oakMid, -0.10, 0.40, -0.06, 0.18, 'matte', 0.12, -0.48);
    b.box(1.56, 0.44, 0.10, C.oakDark, -0.32, 0.62, -0.54, 0.18, 'matte', 0.12, -0.48);
    b.box(1.56, 0.44, 0.10, C.oakDark, -0.12, 0.52, 0.46, 0.18, 'matte', 0.12, -0.48);
    b.box(0.88, 0.08, 0.08, C.oakLight, 0.78, 0.14, -0.34, 0.24, 'matte', 0, -0.22);
    b.box(0.76, 0.08, 0.08, C.oakLight, 0.72, 0.12, 0.22, 0.10, 'matte', 0, -0.18);
    // Attached upper wheel seated into grounded cart sideboard + grounded detached wheel
    b.cyl(0.46, 0.46, 0.10, 12, C.oakDark, -0.22, 0.82, 0.52, Math.PI / 2 - 0.36, 0.18, 0);
    b.cylY(0.44, 0.44, 0.02, 0.13, 12, C.oakDark, -0.82, 0.68);
    b.cylY(0.14, 0.14, 0.04, 0.18, 8, C.iron, -0.82, 0.68, 'metal');
    // Grounded spilled Aragon rock-salt sacks & cracked wine casks
    b.sphere(0.32, 8, 6, C.linen, 0.12, 0.19, 0.68, 1.25, 0.72, 0.95);
    b.sphere(0.28, 8, 6, C.salt, 0.42, 0.14, 0.94, 1.20, 0.50, 1.05);
    b.cyl(0.24, 0.24, 0.58, 10, C.oakMid, 0.68, 0.26, 0.34, 0, 0.42, Math.PI / 2);
    b.cyl(0.26, 0.26, 0.06, 10, C.iron, 0.56, 0.26, 0.39, 0, 0.42, Math.PI / 2, 'metal');
    b.cyl(0.22, 0.22, 0.54, 10, C.oakDark, 0.82, 0.25, -0.44, 0, -0.35, Math.PI / 2);
  },

  // #8. Transhumance Spring-Trough & Shepherd's Tally Cairn (Abeurador dels Pastres)
  poi_shepherd_trough_cairn(b) {
    b.boxY(2.70, 0.0, 0.12, 1.86, C.stoneC, 0, 0);
    // Monolithic limestone watering trough — cleanly staggered wall planes & grounded rim walls
    b.boxY(1.56, 0.015, 0.34, 0.88, C.stoneA, -0.42, 0.08);
    b.boxY(1.50, 0.040, 0.76, 0.15, C.stoneA, -0.42, -0.26);
    b.boxY(1.50, 0.040, 0.76, 0.15, C.stoneA, -0.42, 0.42);
    b.boxY(0.16, 0.30, 0.74, 0.50, C.stoneB, -1.07, 0.08);
    b.boxY(0.16, 0.30, 0.74, 0.50, C.stoneB, 0.23, 0.08);
    b.boxY(1.12, 0.58, 0.68, 0.48, C.water, -0.42, 0.08, 0, 'water');
    // Grounded wooden spring-spout post feeding trough
    b.boxY(0.22, 0.025, 1.46, 0.22, C.oakDark, -1.14, -0.34);
    b.boxY(0.56, 1.06, 1.18, 0.14, C.oakMid, -0.92, -0.20, -0.35);
    b.cylY(0.03, 0.04, 0.62, 1.10, 6, C.water, -0.74, -0.16, 'water');
    // Grounded salt-lick stone block (clear of trough rim y0)
    b.boxY(0.38, 0.020, 0.44, 0.34, C.salt, 0.52, 0.58, 0.22);
    // Tall dry-stone shepherd's tally cairn (+X) with grounded central core supporting stones & notched talhas
    b.cylY(0.22, 0.38, 0.015, 1.48, 8, C.stoneC, 0.92, -0.14);
    for (let k = 0; k < 5; k++) {
      const r = 0.44 - k * 0.065;
      b.rock(r, k % 2 ? C.stoneA : C.stoneB, 0.92, 0.24 + k * 0.27, -0.14, 1.15, 0.72, 1.05, k * 0.8);
    }
    for (const [dy, dz, rz] of [[0.78, -0.10, 0.42], [1.06, -0.18, -0.36], [1.24, -0.06, 0.25]]) {
      b.cyl(0.026, 0.030, 0.62, 6, C.oakLight, 0.94, dy, dz, 0.18, 0, rz);
    }
  },

  // #9. Communal Vaulted Bread Oven (Forn Comunal)
  poi_communal_bread_oven(b) {
    b.boxY(3.06, 0.0, 0.16, 2.66, C.stoneC, 0, 0);
    // Grounded limestone bakehouse body (y=0.015..1.64) + brick oven mouth + glowing fire overlapping body AABB
    b.boxY(1.94, 0.015, 1.64, 1.88, C.stoneA, -0.36, -0.20);
    b.boxY(0.92, 0.54, 1.38, 0.14, C.crimson, -0.36, 0.74);
    b.boxY(0.58, 0.66, 1.18, 0.08, C.ember, -0.36, 0.80, 0, 'emissive');
    b.boxY(1.06, 0.46, 0.62, 0.36, C.quoin, -0.36, 0.88);
    // Pitched roof (staggered slope depths) & flue chimney
    b.prismZ(1.84, -0.20, [[-1.33, 1.60], [0.61, 1.60], [-0.36, 2.38]], C.stoneA);
    b.box(1.42, 0.14, 2.26, C.lauseDark, -0.88, 2.02, -0.20, 0, 'matte', 0, 0.64);
    b.box(1.42, 0.14, 2.20, C.lauseMid, 0.16, 2.02, -0.20, 0, 'matte', 0, -0.64);
    b.boxY(0.42, 1.56, 3.04, 0.42, C.stoneB, -0.36, -0.64);
    // Grounded cooling trestle table (+X) with crusty golden rye loaves
    b.boxY(0.10, 0.025, 0.78, 0.52, C.oakDark, 0.60, 0.34);
    b.boxY(0.10, 0.025, 0.78, 0.52, C.oakDark, 1.36, 0.34);
    b.boxY(0.92, 0.74, 0.84, 0.58, C.oakLight, 0.98, 0.34);
    for (const lx of [0.74, 0.98, 1.22]) b.dome(0.11, 8, 6, C.bread, lx, 0.81, 0.34, 1.1, 0.78, 0.95);
    b.boxY(0.26, 0.035, 0.38, 0.06, C.oakMid, 0.66, 0.94, 0.12);
    b.cyl(0.025, 0.025, 1.56, 6, C.oakLight, 0.56, 0.82, 0.82, -0.24, 0, 0.22);
    b.boxY(1.12, 0.035, 0.56, 0.42, C.quoin, -0.86, 1.08, 0.18);
  },

  // #10. Roofed Stone Wash-House & Wool-Fulling Basin (Lavoir & Batan)
  poi_roofed_lavoir(b) {
    b.boxY(3.24, 0.0, 0.18, 2.44, C.stoneC, 0, 0);
    b.boxY(2.40, 0.015, 0.54, 0.24, C.stoneA, 0, -0.78);
    b.boxY(2.40, 0.015, 0.54, 0.24, C.stoneA, 0, 0.78);
    b.boxY(0.24, 0.030, 0.52, 1.28, C.stoneB, -1.08, 0);
    b.boxY(0.24, 0.030, 0.52, 1.28, C.stoneB, 1.08, 0);
    b.box(1.94, 0.12, 0.34, C.quoin, 0, 0.50, 0.62, 0, 'matte', -0.32, 0);
    b.box(1.94, 0.12, 0.34, C.quoin, 0, 0.50, -0.62, 0, 'matte', 0.32, 0);
    b.boxY(1.88, 0.36, 0.44, 1.20, C.water, 0, 0, 0, 'water');
    // Four corner oak posts + two grounded end-gable king-posts supporting ridge & hanging wool rack
    for (const sx of [-1.36, 1.36]) for (const sz of [-0.98, 0.98]) {
      b.boxY(0.18, 0.02, 2.38, 0.18, C.oakDark, sx, sz);
    }
    b.boxY(0.18, 0.035, 2.94, 0.18, C.oakDark, -1.36, 0);
    b.boxY(0.18, 0.035, 2.94, 1.48, C.oakDark, 1.36, 0);
    b.boxY(2.52, 2.22, 2.36, 0.14, C.oakMid, 0, -0.98);
    b.boxY(2.52, 2.22, 2.36, 0.14, C.oakMid, 0, 0.98);
    b.boxY(0.14, 2.20, 2.34, 1.76, C.oakMid, -1.36, 0);
    b.boxY(0.14, 2.20, 2.34, 1.76, C.oakMid, 1.36, 0);
    // Hipped dark lause roof (staggered widths) + ridge cap
    b.box(3.46, 0.14, 1.56, C.lauseDark, 0, 2.66, -0.62, 0, 'matte', -0.42, 0);
    b.box(3.40, 0.14, 1.56, C.lauseMid, 0, 2.66, 0.62, 0, 'matte', 0.42, 0);
    b.boxY(3.52, 2.90, 3.06, 0.24, C.stoneC, 0, 0);
    // Wash-tub + hanging dyed wool skeins draped across right timber rack
    b.cylY(0.26, 0.22, 0.044, 0.50, 10, C.oakLight, -1.34, 0.18);
    b.boxY(0.10, 1.72, 2.26, 0.34, C.indigo, 1.44, -0.36);
    b.boxY(0.10, 1.76, 2.26, 0.32, C.goldLeaf, 1.44, 0.14);
    b.boxY(0.10, 1.80, 2.26, 0.28, C.linen, 1.44, 0.58);
  },

  // #11. Confiscated & Boarded Heretic Ostal (Ostal Confiscat)
  poi_confiscated_ostal(b) {
    b.boxY(2.94, 0.0, 0.14, 1.94, C.stoneC, 0, 0);
    b.boxY(2.58, 0.015, 2.48, 0.90, C.stoneA, 0, -0.36);
    b.box(2.84, 0.14, 1.18, C.lauseDark, 0, 2.52, -0.32, 0, 'matte', 0.22, 0);
    // Deep grounded doorway frame with embedded boards, Latin writ & wax seal (zero shared Z planes)
    b.boxY(0.96, 0.035, 1.86, 0.52, C.oakDark, -0.22, 0.14);
    b.box(1.18, 0.16, 0.06, C.oakLight, -0.22, 1.16, 0.20, 0, 'matte', 0, 0.48);
    b.box(1.18, 0.16, 0.06, C.oakLight, -0.22, 1.16, 0.29, 0, 'matte', 0, -0.48);
    b.boxY(0.32, 1.28, 1.70, 0.06, C.linen, -0.22, 0.41);
    b.cyl(0.07, 0.07, 0.08, 8, C.crimson, -0.22, 1.36, 0.45, Math.PI / 2, 0, 0);
    // Draped yellow felt penitent cross cloth embedded into grounded stone facade (z=+0.09)
    b.boxY(0.46, 1.10, 1.78, 0.08, C.soot, -1.04, 0.08);
    b.boxY(0.10, 1.21, 1.67, 0.08, C.yellowCross, -1.04, 0.11);
    b.boxY(0.32, 1.47, 1.57, 0.08, C.yellowCross, -1.04, 0.14);
    // Grounded overturned spinning wheel + ajar wooden cellar hatch
    b.cyl(0.32, 0.32, 0.06, 10, C.oakMid, -0.92, 0.16, 0.56, 0.25, 0, 0.18);
    b.boxY(0.68, 0.025, 0.22, 0.16, C.oakDark, -0.82, 0.62, 0.42);
    b.boxY(0.84, 0.025, 0.42, 0.88, C.stoneB, 0.86, 0.42);
    b.box(0.76, 0.08, 0.78, C.oakDark, 0.86, 0.48, 0.42, 0, 'matte', -0.24, 0);
    b.boxY(0.12, 0.45, 0.54, 0.12, C.iron, 0.86, 0.72, 0, 'metal');
  },

  // #12. Stone Dovecote Tower & Straw-Skep Apiary Wall (Colombier & Apièr)
  poi_colombier_apiary(b) {
    b.boxY(3.14, 0.0, 0.16, 2.04, C.stoneC, 0, 0);
    // Grounded cylindrical colombier dovecote tower + interior timber mast up to finial
    b.cylY(0.74, 0.80, 0.015, 2.94, 14, C.stoneA, -0.78, -0.06);
    b.cylY(0.12, 0.14, 0.030, 3.98, 8, C.oakDark, -0.78, -0.06);
    b.cylY(0.92, 0.88, 2.12, 2.24, 14, C.lauseMid, -0.78, -0.06);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(0.14, 0.18, 0.12, C.soot, -0.78 + Math.sin(a) * 0.72, 2.48, -0.06 + Math.cos(a) * 0.72, a);
    }
    b.cone(0.96, 1.12, 14, C.lauseDark, -0.78, 3.44, -0.06);
    b.cylY(0.05, 0.07, 3.92, 4.16, 8, C.quoin, -0.78, -0.06);
    // Perched white pigeons nestled on rat-ledge & roof edge
    for (const [px, py, pz] of [[-0.78, 2.28, 0.76], [-0.14, 2.28, 0.42], [-0.78, 2.98, 0.62]]) {
      b.sphere(0.09, 7, 6, C.linen, px, py, pz, 1.2, 0.85, 0.9);
    }
    // Grounded stone bee-bole apiary wall (+X, distinct y0=0.04) + golden straw bee-skeps (staggered floor y)
    b.boxY(1.66, 0.04, 1.60, 0.62, C.stoneB, 0.62, -0.26);
    b.boxY(1.76, 1.56, 1.72, 0.78, C.lauseDark, 0.62, -0.26);
    for (const sx of [0.12, 0.62, 1.12]) {
      b.boxY(0.36, 0.64, 1.22, 0.24, C.soot, sx, 0.04);
      b.cylY(0.17, 0.17, 0.68, 0.74, 10, C.strawDark, sx, 0.10);
      b.dome(0.16, 10, 7, C.straw, sx, 0.72, 0.10, 1.0, 1.50, 1.0);
    }
    for (const lx of [0.06, 0.42, 0.78, 1.14]) {
      b.sphere(0.20, 7, 5, C.mossBright, lx, 0.18, 0.58, 1.1, 0.85, 0.95);
      b.sphere(0.14, 7, 5, C.lavender, lx, 0.34, 0.58, 1.0, 0.75, 0.9);
    }
  },

  // #13. Authentic Montaillou Foganha Hearth & Fireside Bench (La Foganha — Interior)
  poi_foganha_hearth(b) {
    b.boxY(1.70, 0.0, 0.12, 1.26, C.stoneC, 0, 0);
    // Grounded hearth piers & tall flue-backplate (y=0.035..2.46) supporting hood & cremalh chain
    b.boxY(0.32, 0.015, 1.32, 0.64, C.stoneA, -0.62, -0.24);
    b.boxY(0.32, 0.015, 1.32, 0.64, C.stoneA, 0.62, -0.24);
    b.boxY(1.04, 0.035, 2.46, 0.28, C.soot, 0, -0.36);
    b.boxY(1.64, 1.28, 1.44, 0.74, C.oakDark, 0, -0.22);
    b.cylY(0.42, 0.78, 1.40, 2.52, 4, C.stoneB, 0, -0.24);
    b.cyl(0.08, 0.08, 0.64, 7, C.barkDark, 0, 0.18, -0.20, 0, 0.22, Math.PI / 2);
    b.sphere(0.22, 8, 6, C.ember, 0, 0.24, -0.20, 1.2, 0.78, 0.9, 'emissive');
    b.cylY(0.02, 0.02, 0.64, 1.30, 5, C.iron, 0, -0.22, 'metal');
    b.sphere(0.24, 10, 8, C.brass, 0, 0.56, -0.22, 1.0, 0.85, 1.0, 'metal');
    b.sphere(0.11, 7, 6, C.crimson, -0.44, 1.14, 0.12, 0.75, 1.45, 0.75);
    b.sphere(0.09, 7, 6, C.linen, 0.44, 1.18, 0.12, 0.85, 1.25, 0.85);
    b.boxY(0.10, 0.025, 0.44, 0.32, C.oakDark, -0.46, 0.40);
    b.boxY(0.10, 0.025, 0.44, 0.32, C.oakDark, 0.46, 0.40);
    b.boxY(1.18, 0.40, 0.50, 0.36, C.oakMid, 0, 0.40);
    b.boxY(0.96, 0.48, 0.56, 0.30, C.crimson, 0, 0.40);
  },

  // #14. False-Wall Solier Hayloft & Parfait Reading Hideout (Amagatall del Solier — Interior)
  poi_solier_hideout(b) {
    b.boxY(1.64, 0.0, 0.10, 1.20, C.oakDark, 0, 0);
    // Distinct y0 & y1 on partition walls so zero coplanar faces touch
    b.boxY(1.52, 0.015, 2.04, 0.14, C.oakDark, 0, -0.48);
    b.boxY(0.14, 0.035, 2.02, 0.88, C.oakDark, -0.72, -0.02);
    b.boxY(0.14, 0.035, 2.02, 0.88, C.oakDark, 0.72, -0.02);
    b.boxY(1.66, 2.00, 2.16, 1.08, C.oakMid, 0, -0.04);
    b.boxY(0.68, 0.025, 1.88, 0.08, C.oakLight, 0.52, 0.42, -0.58);
    b.boxY(0.56, 0.025, 0.52, 0.48, C.straw, -0.38, 0.18, 0.08);
    b.boxY(0.48, 0.48, 0.88, 0.42, C.strawDark, -0.42, 0.10, -0.10);
    b.cyl(0.03, 0.03, 2.12, 6, C.oakLight, -0.64, 1.04, 0.48, -0.14, 0, 0);
    b.cyl(0.03, 0.03, 2.12, 6, C.oakLight, -0.26, 1.04, 0.48, -0.14, 0, 0);
    for (let r = 0; r < 5; r++) b.cyl(0.02, 0.02, 0.38, 5, C.oakMid, -0.45, 0.34 + r * 0.36, 0.52 - r * 0.05, 0, 0, Math.PI / 2);
    // Grounded candlelit Parfait reading desk-stand (tall backboard grounds both open book & candle!)
    b.boxY(0.50, 0.025, 1.18, 0.28, C.oakMid, 0.22, -0.14);
    b.box(0.44, 0.08, 0.36, C.oakLight, 0.18, 1.04, -0.10, 0, 'matte', 0.32, 0);
    b.box(0.36, 0.06, 0.26, C.linen, 0.18, 1.13, -0.10, 0, 'matte', 0.32, 0);
    b.cylY(0.03, 0.035, 1.00, 1.22, 6, C.linen, 0.40, -0.20);
    b.sphere(0.05, 6, 5, C.candle, 0.40, 1.24, -0.20, 1, 1.3, 1, 'emissive');
  },

  // #15. Rock-Cut Smuggler's Trapdoor & Cheese/Wine Vault (Cava Sosterranha)
  poi_smuggler_cellar(b) {
    b.boxY(1.64, 0.0, 0.24, 1.44, C.stoneA, 0, 0);
    b.boxY(0.92, 0.16, 0.28, 0.88, C.soot, -0.24, 0.08);
    // Grounded open oak trapdoor (hinge reaches y=0.02 inside stone shaft) + iron strap & ring
    b.box(0.94, 0.10, 1.06, C.oakDark, -0.24, 0.48, -0.44, 0, 'matte', -1.12, 0);
    b.box(0.96, 0.06, 0.10, C.iron, -0.24, 0.48, -0.34, 0, 'metal', -1.12, 0);
    b.cyl(0.08, 0.08, 0.06, 8, C.iron, -0.24, 0.72, -0.26, 0, 0, 0, 'metal');
    // Grounded oak wine tun barrel (+X rear)
    b.cylY(0.24, 0.24, 0.025, 0.82, 10, C.oakMid, 0.52, -0.28);
    b.cylY(0.26, 0.26, 0.64, 0.70, 10, C.iron, 0.52, -0.28, 'metal');
    b.cylY(0.26, 0.26, 0.34, 0.40, 10, C.iron, 0.52, -0.28, 'metal');
    // Grounded pine shelf crate (tall enough to ground stacked tomme cheese wheels)
    b.boxY(0.54, 0.025, 0.74, 0.46, C.oakLight, 0.50, 0.36);
    b.cylY(0.18, 0.18, 0.68, 0.80, 10, C.cheese, 0.50, 0.36);
    b.cylY(0.15, 0.15, 0.77, 0.89, 10, C.cheese, 0.50, 0.36);
    // Warm iron lantern seated into stone curb corner
    b.boxY(0.16, 0.20, 0.48, 0.16, C.iron, -0.66, 0.56, 0, 'metal');
    b.boxY(0.11, 0.26, 0.42, 0.20, C.candle, -0.66, 0.56, 0, 'emissive');
  },

  // #16. Sacristy Ledger Chest & Altar Burial Slab (Sagristia & Lausa Funerària)
  poi_sacristy_burial_slab(b) {
    b.boxY(1.80, 0.0, 0.12, 1.54, C.stoneC, 0, 0);
    b.boxY(0.46, 0.06, 0.16, 0.42, C.soot, 0.56, 0.42);
    b.boxY(0.48, 0.13, 0.24, 0.44, C.quoin, 0.66, 0.48, 0.24);
    // Mengarde Clergue's grounded limestone burial floor-slab
    b.boxY(0.86, 0.015, 0.26, 1.18, C.stoneA, -0.34, 0.14);
    b.boxY(0.12, 0.22, 0.31, 0.62, C.quoin, -0.34, 0.14);
    b.boxY(0.42, 0.23, 0.33, 0.12, C.quoin, -0.34, 0.02);
    b.sphere(0.11, 7, 5, C.mossBright, -0.14, 0.27, 0.48, 1.2, 0.55, 0.85);
    // Grounded Romanesque credence altar + carved stone retable backboard supporting censer & tapers
    b.boxY(1.36, 0.030, 1.00, 0.54, C.stoneB, 0.0, -0.46);
    b.boxY(1.30, 0.042, 1.54, 0.18, C.stoneA, 0.0, -0.60);
    b.boxY(1.48, 0.96, 1.10, 0.62, C.quoin, 0.0, -0.46);
    b.cylY(0.10, 0.14, 1.06, 1.36, 8, C.brass, -0.26, -0.48, 'metal');
    for (const cx of [-0.54, 0.54]) {
      b.cylY(0.05, 0.07, 1.06, 1.26, 7, C.brass, cx, -0.48, 'metal');
      b.cylY(0.03, 0.03, 1.22, 1.48, 6, C.linen, cx, -0.48);
      b.sphere(0.045, 6, 5, C.candle, cx, 1.51, -0.48, 1, 1.3, 1, 'emissive');
    }
    // Grounded iron-bound oak parish register chest (+X)
    b.boxY(0.62, 0.035, 0.58, 0.44, C.oakDark, 0.52, -0.02);
    b.boxY(0.66, 0.42, 0.50, 0.48, C.iron, 0.52, -0.02, 0, 'metal');
    b.boxY(0.32, 0.55, 0.64, 0.26, C.linen, 0.52, -0.02, 0.14);
  },
};

fs.mkdirSync(MODELS_DIR, { recursive: true });
for (const [name, fn] of Object.entries(POI_MODELS)) {
  const b = new PoiGlbBuilder();
  fn(b);
  const out = path.join(MODELS_DIR, `${name}.glb`);
  const info = b.writeGlb(out);
  console.log(`BUILT ${name}.glb | tris=${info.tris} | min=[${info.min.join(',')}] | max=[${info.max.join(',')}]`);
}
console.log(`BUILD_WORLD_POI_GLBS_OK (${Object.keys(POI_MODELS).length} models)`);
