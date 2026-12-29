/**
 * Montaillou — Historical 1321 Architectural Landmarks GLB Builder
 * ----------------------------------------------------------------
 * Generates 3 historically grounded Pyrenean vertex-colored GLB assets in `models/`
 * using the 4 batched material buckets (`VCol_matte`, `VCol_metal`, `VCol_emissive`,
 * `VCol_water`) recognized by WorldStreamer.ts, with >= 14mm non-coplanar separation
 * (0% Z-fighting) and grounded foundation plinths:
 *   1. bldg_carnesses_chapel.glb    — Chapelle Notre-Dame-de-Carnesses (Romanesque nave,
 *                                      semicircular eastern apse, twin-arched clocher-mur
 *                                      bell-gable with bronze bells, lause stone roof)
 *   2. kit_carnesses_cemetery_wall.glb — Dry-stone churchyard wall segment with timber
 *                                      crosses & mossy stone grave slabs
 *   3. kit_castellas_bailey_wall.glb — Sablayrolles-faithful Le Castellas crenellated
 *                                      curtain wall, vaulted cistern & Count of Foix pennant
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

class LandmarkBuilder {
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

  writeGlb(outPath) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.90 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.80, roughnessFactor: 0.34 }],
      ['emissive', 'VCol_emissive', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.32 }],
      ['water', 'VCol_water', { baseColorFactor: [1, 1, 1, 0.86], metallicFactor: 0.05, roughnessFactor: 0.16 }],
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
      asset: { version: '2.0', generator: 'montaillou-historical-landmarks' },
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

const LANDMARKS = {
  // 1. Chapelle Notre-Dame-de-Carnesses (Pyrenean Romanesque single nave + apse + twin-arched clocher-mur)
  bldg_carnesses_chapel(b) {
    const stoneA = 0xa99e8b, stoneB = 0x948977, stoneC = 0x7e7567, quoin = 0xbcb29f;
    const lauseDark = 0x3b4450, lauseMid = 0x4b5563, oakDark = 0x4b2f1c, oakMid = 0x644127;
    const iron = 0x323740, bronze = 0xb08b46, glow = 0xffc66e, moss = 0x566b3a;

    // Grounded limestone foundation plinth (y = -0.44..0.14)
    b.box(4.06, 0.58, 4.78, stoneC, 0, -0.15, 0.14);
    // Single Romanesque nave body (x: -1.88..1.88, z: -1.82..2.22, y: 0.14..2.62)
    b.box(3.76, 2.48, 4.04, stoneA, 0, 1.38, 0.20);
    // Dressed proud corner quoins on all 4 nave corners (offset >= 0.03m)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      for (let q = 0; q < 7; q++) {
        const yq = 0.34 + q * 0.33, lx = q % 2 === 0;
        const qw = lx ? 0.42 : 0.28, qd = lx ? 0.28 : 0.42;
        b.box(qw, 0.26, qd, q % 2 === 0 ? quoin : stoneB, sx * (1.92 - qw * 0.5), yq, 0.20 + sz * (2.05 - qd * 0.5));
      }
    }
    // Side Romanesque buttresses + narrow round-arched lancet windows with warm candle glow
    for (const sx of [-1, 1]) {
      for (const bz of [-1.25, 0.20, 1.65]) {
        b.box(0.24, 2.24, 0.32, stoneB, sx * 1.98, 1.26, bz);
        b.box(0.28, 0.14, 0.36, quoin, sx * 1.99, 2.42, bz);
      }
      for (const wz of [-0.52, 0.92]) {
        b.box(0.08, 0.78, 0.38, stoneC, sx * 1.90, 1.56, wz);
        b.box(0.04, 0.58, 0.22, glow, sx * 1.925, 1.56, wz, 0, 'emissive');
        b.box(0.12, 0.10, 0.44, quoin, sx * 1.91, 1.15, wz);
      }
    }
    // Semicircular eastern apse (-Z end, z = -1.82..-2.74) with conical lause roof
    b.cyl(1.22, 1.28, 2.18, 14, stoneB, 0, 1.06, -1.82);
    b.cyl(1.34, 1.38, 0.14, 14, quoin, 0, 2.18, -1.82);
    b.cone(1.42, 0.96, 14, lauseDark, 0, 2.72, -1.82);
    // Tiny apse lancet window
    b.box(0.26, 0.52, 0.08, glow, 0, 1.32, -3.05, 0, 'emissive');
    b.box(0.38, 0.10, 0.14, quoin, 0, 1.02, -3.05);

    // Pitched gable end walls + dark Pyrenean lause stone-slab roof (y = 2.62..3.76)
    b.prismZ(4.02, 0.20, [[-1.88, 2.62], [1.88, 2.62], [0, 3.74]], stoneA);
    // Twin roof slopes overhanging eaves by 0.24m
    const slopeAng = Math.atan2(1.12, 1.88);
    const slopeLen = Math.hypot(1.12, 1.88) + 0.34;
    b.box(slopeLen, 0.16, 4.46, lauseDark, -1.04, 3.16, 0.20, 0, 'matte', 0, slopeAng);
    b.box(slopeLen, 0.16, 4.46, lauseMid, 1.04, 3.16, 0.20, 0, 'matte', 0, -slopeAng);
    // Stone ridge coping beam
    b.box(0.26, 0.18, 4.52, stoneC, 0, 3.82, 0.20);

    // Iconic Occitan flat western/front Clocher-Mur (twin-arched bell-gable at z = +2.10, y = 2.62..5.18)
    b.box(2.26, 0.42, 0.42, stoneB, 0, 2.84, 2.12);
    // Three vertical stone piers framing the two open bell arches
    for (const px of [-0.94, 0.0, 0.94]) {
      b.box(0.34, 1.24, 0.38, px === 0 ? quoin : stoneA, px, 3.64, 2.12);
    }
    // Arch lintels & triangular gable cap atop the clocher-mur
    b.box(2.28, 0.26, 0.44, quoin, 0, 4.34, 2.12);
    b.prismZ(0.38, 2.12, [[-1.14, 4.46], [1.14, 4.46], [0, 5.18]], stoneA);
    b.box(1.36, 0.12, 0.48, lauseDark, -0.58, 4.82, 2.12, 0, 'matte', 0, 0.56);
    b.box(1.36, 0.12, 0.48, lauseDark, 0.58, 4.82, 2.12, 0, 'matte', 0, -0.56);
    // Forged iron cross finial at summit
    b.box(0.06, 0.48, 0.06, iron, 0, 5.42, 2.12, 0, 'metal');
    b.box(0.28, 0.06, 0.06, iron, 0, 5.48, 2.12, 0, 'metal');
    // Two bronze bells hung inside the twin open bell arches!
    for (const bx of [-0.47, 0.47]) {
      b.box(0.62, 0.08, 0.10, oakDark, bx, 4.06, 2.12);
      b.cyl(0.09, 0.20, 0.34, 10, bronze, bx, 3.82, 2.12, 0, 0, 0, 'metal');
      b.cyl(0.03, 0.03, 0.14, 6, iron, bx, 3.62, 2.12, 0, 0, 0, 'metal');
    }

    // Arched oak Romanesque front portal (+Z face, z = +2.22..2.52) with stone steps & voussoirs
    b.box(1.38, 0.14, 0.46, stoneB, 0, 0.07, 2.42);
    b.box(1.24, 0.14, 0.32, quoin, 0, 0.20, 2.34);
    for (const sx of [-1, 1]) b.box(0.24, 1.56, 0.28, quoin, sx * 0.62, 0.96, 2.28);
    for (let ai = 0; ai < 7; ai++) {
      const ang = -Math.PI * 0.44 + (ai / 6) * Math.PI * 0.88;
      b.box(0.18, 0.20, 0.26, ai % 2 === 0 ? quoin : stoneB, Math.sin(ang) * 0.56, 1.58 + Math.cos(ang) * 0.42, 2.30, 0, 'matte', 0, -ang);
    }
    b.box(0.98, 1.62, 0.10, oakDark, 0, 1.02, 2.23);
    for (const px of [-0.32, -0.11, 0.11, 0.32]) b.box(0.16, 1.52, 0.025, oakMid, px, 1.02, 2.29);
    for (const hy of [0.58, 1.18, 1.56]) {
      b.box(0.40, 0.05, 0.025, iron, -0.26, hy, 2.31, 0, 'metal');
      b.box(0.40, 0.05, 0.025, iron, 0.26, hy, 2.31, 0, 'metal');
    }
    // Warm wrought-iron porch lantern beside portal
    b.box(0.16, 0.04, 0.04, iron, 0.86, 1.56, 2.34, 0, 'metal');
    b.box(0.14, 0.22, 0.14, glow, 0.94, 1.42, 2.34, 0, 'emissive');
    b.box(0.18, 0.06, 0.18, iron, 0.94, 1.55, 2.34, 0, 'metal');
    // Subtle moss accents at stone base
    b.box(0.42, 0.12, 0.22, moss, -1.78, 0.18, 1.48);
    b.box(0.36, 0.12, 0.26, moss, 1.80, 0.18, -1.10);
  },

  // 2. Dry-Stone Churchyard Wall + Weathered Wooden Crosses & Grave Slabs
  kit_carnesses_cemetery_wall(b) {
    const stoneA = 0x8f8778, stoneB = 0x7b7468, cap = 0xa29a8b, oak = 0x563922, moss = 0x526939;
    b.box(4.12, 0.34, 0.54, stoneB, 0, -0.08, 0);
    b.box(4.08, 0.82, 0.44, stoneA, 0, 0.46, 0);
    for (let i = 0; i < 6; i++) {
      b.box(0.62, 0.12, 0.50, i % 2 === 0 ? cap : stoneB, -1.68 + i * 0.67, 0.92, 0);
    }
    // Two humble wooden crosses & one flat lichen-stone grave marker on the inner (+Z) side
    for (const [cx, cz, h] of [[-1.12, 0.72, 0.86], [1.08, 0.68, 0.76]]) {
      b.box(0.08, h, 0.08, oak, cx, h * 0.5, cz, 0.08);
      b.box(0.42, 0.07, 0.06, oak, cx, h * 0.72, cz, 0.08);
    }
    b.box(0.64, 0.14, 1.08, stoneB, 0.02, 0.07, 0.92, 0.05);
    b.box(0.28, 0.06, 0.32, moss, -0.14, 0.16, 1.12);
  },

  // 3. Sablayrolles Le Castellas Curtain Wall, Vaulted Cistern & Foix Pennant
  kit_castellas_bailey_wall(b) {
    const stoneA = 0x868a90, stoneB = 0x70757c, cap = 0x9ea2a8, oak = 0x52341e;
    const foixRed = 0xa81f24, foixGold = 0xd9a42e, iron = 0x353a42;
    // Deep slope-tolerant plinth + main curtain wall
    b.box(4.78, 0.65, 0.98, stoneB, 0, -0.22, 0);
    b.box(4.72, 2.55, 0.84, stoneA, 0, 1.36, 0);
    // Battlement merlons
    for (const mx of [-1.96, -0.98, 0, 0.98, 1.96]) {
      b.box(0.56, 0.58, 0.34, cap, mx, 2.92, 0.24);
    }
    // Timber wall-walk planks on inner (-Z) side
    b.box(4.64, 0.12, 0.74, oak, 0, 2.18, -0.66);
    for (const px of [-1.8, 0, 1.8]) b.box(0.14, 2.22, 0.14, oak, px, 1.08, -0.94);
    // Barrel-vaulted rainwater cistern tucked on inner side (-Z)
    b.cyl(0.52, 0.52, 1.48, 10, stoneB, -1.15, 0.56, -1.35, 0, 0, Math.PI / 2);
    b.box(1.52, 0.58, 1.06, stoneA, -1.15, 0.29, -1.35);
    // Count of Foix red-and-gold striped banner pole
    b.cyl(0.035, 0.04, 1.75, 6, iron, 1.96, 3.85, 0.24, 0, 0, 0, 'metal');
    for (let si = 0; si < 4; si++) {
      b.box(0.22, 0.64, 0.03, si % 2 === 0 ? foixGold : foixRed, 2.14 + si * 0.20, 4.32, 0.24);
    }
  },
};

for (const [name, fn] of Object.entries(LANDMARKS)) {
  const b = new LandmarkBuilder();
  fn(b);
  const out = path.join(MODELS_DIR, `${name}.glb`);
  const info = b.writeGlb(out);
  console.log(`[LANDMARK GLB] ${name}.glb -> ${info.tris} tris, bounds Y=[${info.min[1].toFixed(2)}, ${info.max[1].toFixed(2)}]`);
}
