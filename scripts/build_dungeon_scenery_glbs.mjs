/**
 * Montaillou — Bespoke Subterranean Dungeon Scenery GLB Builder
 * -------------------------------------------------------------
 * Generates 8 purpose-built, high-craft vertex-colored 3D GLB assets in `models/`
 * for the 168×168 Hearth & Convergence dungeons using the exact 4 batched material
 * buckets (`VCol_matte`, `VCol_metal`, `VCol_emissive`, `VCol_water`) recognized by
 * WorldStreamer.ts (zero extra draw calls via THREE.BatchedMesh, >= 12mm non-coplanar
 * separation for 0% Z-fighting, and grounded bases so zero floating props).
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

class PropBuilder {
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
  sphere(r, hex, x, y, z, sx = 1, sy = 1, sz = 1, bucket = 'matte', det = 1, shade = 1) {
    this.addGeo(new THREE.IcosahedronGeometry(r, det), hex, bucket, x, y, z, 0, 0, 0, sx, sy, sz, shade);
  }
  octa(r, hex, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.OctahedronGeometry(r, 0), hex, bucket, x, y, z, rx, ry, rz, sx, sy, sz, shade);
  }
  torus(r, tube, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.TorusGeometry(r, tube, 7, 14), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }

  writeGlb(outPath) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.90 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.78, roughnessFactor: 0.34 }],
      ['emissive', 'VCol_emissive', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.38 }],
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
          if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error('Non-finite vertex');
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
      if (bKey === 'emissive') matDef.emissiveFactor = [0.95, 0.85, 0.65];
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
      asset: { version: '2.0', generator: 'montaillou-dungeon-scenery' },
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

const PROPS = {
  // 1. Multi-tiered sculpted karst limestone stalagmite spire cluster
  dng_prop_stalagmite_spire(b) {
    const stoneA = 0x676b74, stoneB = 0x7c8087, stoneC = 0x52565f, calcite = 0x9aa2ab;
    // Grounded broad karst pedestal mound
    b.cyl(0.56, 0.72, 0.36, 9, stoneC, 0, 0.14, 0);
    // Main tall spire (3 stacked tapered segments + tip to ~3.32m)
    b.cyl(0.34, 0.48, 1.05, 8, stoneA, -0.02, 0.68, 0.02, 0.02, 0.2, -0.02);
    b.cyl(0.22, 0.35, 1.08, 8, stoneB, -0.04, 1.66, 0.01, -0.02, 0.5, 0.02);
    b.cyl(0.11, 0.23, 0.82, 7, calcite, -0.05, 2.52, 0.0, 0.01, 0.8, -0.01);
    b.cone(0.12, 0.44, 7, calcite, -0.05, 3.10, 0.0);
    // Stepped travertine drip-rings on main shaft
    for (const [ry, r0, r1] of [[0.78, 0.46, 0.49], [1.45, 0.35, 0.39], [2.12, 0.24, 0.28]]) {
      b.cyl(r0, r1, 0.14, 8, calcite, -0.03, ry, 0.01, 0, ry * 0.6, 0);
    }
    // Secondary flanking spires
    b.cyl(0.18, 0.30, 1.35, 7, stoneB, 0.36, 0.74, -0.18, -0.06, 0.4, -0.09);
    b.cone(0.19, 0.88, 7, calcite, 0.42, 1.80, -0.22, -0.06, 0.4, -0.09);
    b.cyl(0.14, 0.26, 1.05, 7, stoneA, -0.34, 0.60, 0.26, 0.07, -0.3, 0.08);
    b.cone(0.15, 0.72, 7, stoneB, -0.40, 1.44, 0.31, 0.07, -0.3, 0.08);
    b.cone(0.18, 0.96, 6, stoneC, 0.24, 0.52, 0.36, 0.09, 0.2, -0.05);
    b.cone(0.15, 0.76, 6, stoneA, -0.30, 0.42, -0.32, -0.08, -0.5, 0.06);
    // Basal scree stones
    for (const [sx, sz, r, col] of [[0.54, 0.22, 0.20, stoneC], [-0.52, -0.12, 0.22, stoneA], [0.06, -0.54, 0.18, stoneB], [-0.14, 0.54, 0.19, stoneC]]) {
      b.sphere(r, col, sx, r * 0.48, sz, 1.15, 0.68, 1.05, 'matte', 0);
    }
  },

  // 2. Mossy cave boulder cluster with bioluminescent cyan-amber cave mushrooms
  dng_prop_glow_fungi_cluster(b) {
    const rock = 0x4b5158, moss = 0x355c44, stem = 0xc5cbbd;
    b.sphere(0.46, rock, 0, 0.18, 0, 1.28, 0.56, 1.20, 'matte', 1);
    b.sphere(0.32, moss, -0.22, 0.28, 0.16, 1.15, 0.48, 1.05, 'matte', 1);
    b.sphere(0.28, rock, 0.34, 0.15, -0.20, 1.10, 0.54, 1.08, 'matte', 0);
    // 6 sculpted glowing subterranean mushrooms
    const caps = [
      [0.02, 0.32, 0.0, 0.68, 0.28, 0.06, -0.05, 0x2de2e6, 0x168a9c],
      [-0.28, 0.26, 0.20, 0.48, 0.22, -0.14, 0.12, 0x38f2c8, 0x1b9984],
      [0.30, 0.22, 0.16, 0.42, 0.19, 0.14, 0.10, 0x2de2e6, 0x168a9c],
      [0.14, 0.24, -0.28, 0.52, 0.21, -0.12, -0.14, 0x67e8f9, 0x2299b8],
      [-0.18, 0.20, -0.24, 0.34, 0.15, -0.10, 0.14, 0xfbbf24, 0xd97706],
      [0.42, 0.16, -0.10, 0.28, 0.13, 0.16, -0.08, 0x38f2c8, 0x1b9984],
    ];
    for (const [mx, my, mz, sh, cr, rx, rz, glowCol, capTop] of caps) {
      b.cyl(cr * 0.22, cr * 0.32, sh, 7, stem, mx, my + sh * 0.5, mz, rx, 0, rz);
      const tx = mx - Math.sin(rz) * sh * 0.92, ty = my + sh * 0.96, tz = mz + Math.sin(rx) * sh * 0.92;
      // Glowing gill underside
      b.cyl(cr * 0.92, cr * 0.26, cr * 0.24, 9, glowCol, tx, ty - cr * 0.04, tz, rx, 0, rz, 'emissive');
      // Sculpted dome cap
      b.sphere(cr, capTop, tx, ty + cr * 0.16, tz, 1.05, 0.54, 1.05, 'matte', 1);
      // Glowing bioluminescent rim spots
      b.torus(cr * 0.86, cr * 0.075, glowCol, tx, ty + cr * 0.06, tz, Math.PI / 2 + rx, 0, rz, 'emissive');
    }
  },

  // 3. Heavy Roman oak mine/tunnel timber shoring arch (clear central opening x in [-1.68, +1.68])
  dng_prop_timber_shoring_arch(b) {
    const oak = 0x6b4728, darkOak = 0x4b3019, plank = 0x7c5432, stone = 0x5c5b59, iron = 0x2f343c;
    // Twin vertical posts at x = ±1.96 (leaving 3.44m clear center span!)
    for (const sx of [-1.96, 1.96]) {
      b.box(0.50, 0.28, 0.62, stone, sx, 0.12, 0); // grounded stone plinth footing
      b.box(0.36, 2.76, 0.38, oak, sx, 1.62, 0);
      // Horizontal iron binding straps + bolt studs
      for (const sy of [0.68, 1.68, 2.66]) {
        b.box(0.40, 0.07, 0.42, iron, sx, sy, 0, 0, 'metal');
      }
      // Diagonal knee-brace above y = 2.15 (well above head clearance!)
      const dir = sx < 0 ? 1 : -1;
      b.box(0.22, 0.92, 0.24, darkOak, sx + dir * 0.42, 2.52, 0, 0, 'matte', 0, dir * 0.72);
      b.box(0.26, 0.08, 0.28, iron, sx + dir * 0.14, 2.24, 0, 0, 'metal', 0, dir * 0.72);
    }
    // Heavy overhead cap-beam (y = 2.90..3.24)
    b.box(4.46, 0.34, 0.44, darkOak, 0, 3.07, 0);
    // Overhead lagging timber joists resting atop the cap-beam
    for (const lx of [-1.65, -0.98, -0.32, 0.32, 0.98, 1.65]) {
      b.box(0.36, 0.11, 0.78, plank, lx, 3.29, 0);
    }
    // Iron central join plate
    b.box(0.32, 0.38, 0.48, iron, 0, 3.07, 0, 0, 'metal');
    // Hanging warm miner's iron lantern tucked safely under West knee-brace (x = -1.42, y = 2.28)
    b.cyl(0.018, 0.018, 0.44, 6, iron, -1.42, 2.66, 0.18, 0, 0, 0, 'metal');
    b.cone(0.16, 0.14, 6, iron, -1.42, 2.42, 0.18, 0, 0, 0, 'metal');
    b.cyl(0.10, 0.09, 0.22, 6, 0xffbe55, -1.42, 2.26, 0.18, 0, 0, 0, 'emissive');
    b.cyl(0.13, 0.11, 0.05, 6, iron, -1.42, 2.13, 0.18, 0, 0, 0, 'metal');
  },

  // 4. Fluted Roman/Gothic weathered subterranean stone column
  dng_prop_ruined_stone_pillar(b) {
    const s1 = 0x7b7870, s2 = 0x6a6760, s3 = 0x8b877d, dark = 0x52504c;
    // Stepped square plinth
    b.box(1.32, 0.24, 1.32, dark, 0, 0.10, 0);
    b.box(1.08, 0.22, 1.08, s2, 0, 0.33, 0);
    b.torus(0.46, 0.08, s3, 0, 0.48, 0, Math.PI / 2);
    // 4 stacked slightly weathered fluted column drums
    const drums = [
      [0.42, 0.44, 0.72, 0.86, s1, 0, 0],
      [0.40, 0.42, 0.72, 1.56, s3, 0.01, -0.01],
      [0.39, 0.40, 0.72, 2.26, s1, -0.01, 0.01],
      [0.38, 0.39, 0.52, 2.86, s2, 0.01, 0],
    ];
    for (const [rt, rb, h, cy, col, ox, oz] of drums) {
      b.cyl(rt, rb, h, 10, col, ox, cy, oz);
      b.torus((rt + rb) * 0.49, 0.025, dark, ox, cy - h * 0.48, oz, Math.PI / 2);
    }
    // Carved flared capital & abacus (top at ~3.52m)
    b.cyl(0.56, 0.39, 0.28, 8, s3, 0, 3.24, 0);
    b.box(1.22, 0.16, 1.22, s1, 0, 3.45, 0);
    // Fallen cracked masonry chunk at base
    b.box(0.36, 0.18, 0.28, s2, 0.52, 0.08, 0.42, 0.45);
    b.box(0.24, 0.14, 0.22, s3, -0.48, 0.06, 0.46, -0.32);
  },

  // 5. Recessed Gothic limestone ossuary niche wall (3.40m wide × 0.92m deep × 3.15m tall)
  dng_prop_ossuary_niche_wall(b) {
    const stone = 0x666460, trim = 0x7c7972, dark = 0x3b3a38, bone = 0xd9cfb8, boneDark = 0xbeb39b, iron = 0x2c3037;
    // Solid rear ashlar wall & stepped base plinth
    b.box(3.38, 0.34, 0.90, dark, 0, 0.15, 0);
    b.box(3.32, 2.52, 0.40, stone, 0, 1.56, -0.22);
    // Top cornice & parapet cap (top at 3.14m)
    b.box(3.40, 0.22, 0.92, trim, 0, 2.94, 0);
    b.box(3.26, 0.10, 0.80, dark, 0, 3.09, 0);
    // 4 vertical Gothic pilasters creating 3 deep recessed ossuary bays
    for (const px of [-1.52, -0.52, 0.52, 1.52]) {
      b.box(0.32, 2.52, 0.46, trim, px, 1.56, 0.18);
      b.box(0.38, 0.14, 0.52, dark, px, 2.74, 0.18);
    }
    // 3 arched ossuary niches filled with stacked skulls, femurs, iron grilles & votive candles
    for (const nx of [-1.02, 0.0, 1.02]) {
      b.box(0.76, 0.12, 0.42, trim, nx, 0.68, 0.16); // lower altar shelf
      b.box(0.76, 0.10, 0.38, trim, nx, 1.62, 0.14); // mid bone shelf
      b.box(0.76, 0.18, 0.42, trim, nx, 2.58, 0.16); // lintel arch header
      // Stacked skulls & femurs on lower & upper shelves
      for (const [sy, row] of [[0.84, 0], [1.78, 1]]) {
        for (let k = -1; k <= 1; k++) {
          b.sphere(0.105, k === 0 ? bone : boneDark, nx + k * 0.22, sy + 0.08, 0.08, 0.92, 1.05, 0.95, 'matte', 0);
          b.cyl(0.025, 0.025, 0.26, 5, boneDark, nx + k * 0.20, sy + 0.22, 0.06, 0, 0.3 * k, Math.PI / 2);
        }
        if (row === 0) {
          b.sphere(0.098, bone, nx - 0.11, sy + 0.28, 0.08, 0.92, 1.02, 0.94, 'matte', 0);
          b.sphere(0.098, boneDark, nx + 0.11, sy + 0.28, 0.08, 0.92, 1.02, 0.94, 'matte', 0);
        }
      }
      // Vertical iron grille bars across upper niche
      for (const gx of [-0.22, 0.0, 0.22]) {
        b.cyl(0.016, 0.016, 0.88, 5, iron, nx + gx, 2.10, 0.32, 0, 0, 0, 'metal');
      }
      // Glowing votive wax candle on the lower shelf front edge
      b.cyl(0.032, 0.036, 0.16, 6, 0xf2e8cf, nx, 0.82, 0.31);
      b.octa(0.044, 0xffae34, nx, 0.94, 0.31, 0, 0, 0, 0.72, 1.45, 0.72, 'emissive');
    }
  },

  // 6. Carved octagonal stone pedestal & wrought-iron blazing brazier pillar
  dng_prop_brazier_pillar(b) {
    const stone = 0x6b6862, trim = 0x827e76, dark = 0x4b4844, iron = 0x2c3038;
    // Octagonal stone base & pedestal shaft
    b.cyl(0.46, 0.52, 0.22, 8, dark, 0, 0.10, 0);
    b.cyl(0.36, 0.42, 0.20, 8, trim, 0, 0.30, 0);
    b.cyl(0.28, 0.32, 0.68, 8, stone, 0, 0.74, 0);
    b.cyl(0.42, 0.28, 0.20, 8, trim, 0, 1.16, 0);
    // Wrought-iron fire bowl & cage ribs
    b.cyl(0.44, 0.26, 0.24, 8, iron, 0, 1.36, 0, 0, 0, 0, 'metal');
    b.torus(0.44, 0.036, iron, 0, 1.48, 0, Math.PI / 2, 0, 0, 'metal');
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      b.box(0.036, 0.30, 0.036, iron, Math.cos(a) * 0.42, 1.42, Math.sin(a) * 0.42, -a, 'metal', 0, 0.22);
    }
    // Glowing coal bed & multi-tongue flame cluster (top ~1.86m)
    b.sphere(0.34, 0xe8481c, 0, 1.48, 0, 1.0, 0.45, 1.0, 'emissive', 0);
    b.octa(0.20, 0xff8c24, 0, 1.66, 0, 0, 0.3, 0, 0.82, 1.28, 0.82, 'emissive');
    b.octa(0.13, 0xffd24c, 0.10, 1.63, -0.06, 0.1, 0, -0.15, 0.72, 1.35, 0.72, 'emissive');
    b.octa(0.12, 0xffb838, -0.10, 1.61, 0.08, -0.1, 0.5, 0.14, 0.72, 1.25, 0.72, 'emissive');
  },

  // 7. Heavy oak-plank chasm/water catwalk footbridge (5.2m span X × 2.54m wide Z, deckY = 0.24 exact, 0 Z-fighting!)
  dng_prop_wooden_catwalk(b) {
    const oak = 0x6f4a2a, darkOak = 0x4d311a, plankA = 0x7e5633, plankB = 0x6b4728, iron = 0x30353d, rope = 0x9c8258;
    // 6 submerged timber pilings extending down to y = -1.65 (top at y = 0.10, embedded in cross-bearers)
    for (const px of [-2.10, 0.0, 2.10]) {
      for (const pz of [-1.02, 1.02]) {
        b.cyl(0.11, 0.12, 1.75, 7, darkOak, px, -0.775, pz);
      }
      // Cross-bearer beam under stringers (y in [-0.06, +0.12], 30mm below plank bottom 0.15)
      b.box(0.24, 0.18, 2.44, darkOak, px, 0.03, 0);
    }
    // Twin longitudinal stringers (y in [0.00, +0.18], 30mm above plank bottom 0.15)
    for (const sz of [-0.86, 0.86]) {
      b.box(5.16, 0.18, 0.18, darkOak, 0, 0.09, sz);
    }
    // 16 individually bevel-spaced deck planks (y in [0.15, 0.24], |z| <= 1.11, 36mm X gaps!)
    const nPlanks = 16, pW = 5.14 / nPlanks;
    for (let i = 0; i < nPlanks; i++) {
      const px = -2.57 + (i + 0.5) * pW;
      const col = i % 2 === 0 ? plankA : plankB;
      b.box(pW - 0.036, 0.09, 2.22, col, px, 0.195, 0);
    }
    // Side balustrade posts & handrails at z = ±1.20 (|z| in [1.13, 1.27], >= 20mm clear of planks 1.11)
    for (const sz of [-1.20, 1.20]) {
      for (const px of [-2.38, -0.82, 0.82, 2.38]) {
        b.box(0.14, 0.98, 0.14, darkOak, px, 0.65, sz);
        b.box(0.19, 0.08, 0.19, iron, px, 0.30, sz, 0, 'metal');
      }
      b.box(5.06, 0.08, 0.08, oak, 0, 1.04, sz);
      b.box(4.92, 0.05, 0.06, rope, 0, 0.68, sz);
    }
    // Warm end-post lanterns firmly socketed onto opposite diagonal post tops (y in [1.11, 1.39])
    for (const [lx, lz] of [[-2.38, -1.20], [2.38, 1.20]]) {
      b.box(0.18, 0.06, 0.18, iron, lx, 1.14, lz, 0, 'metal');
      b.cyl(0.06, 0.06, 0.16, 6, 0xffbe55, lx, 1.23, lz, 0, 0, 0, 'emissive');
      b.cone(0.11, 0.10, 6, iron, lx, 1.34, lz, 0, 0, 0, 'metal');
    }
  },

  // 8. Terraced travertine rimstone grotto dripstone pool (2.20×2.20m, VCol_water + calcite glow)
  dng_prop_dripstone_pool(b) {
    const rimA = 0x7d807c, rimB = 0x676b69, wetBed = 0x2c3c44, calcite = 0x9aa6ad;
    // Stepped outer travertine terrace rings
    b.cyl(1.02, 1.10, 0.18, 10, rimB, 0, 0.08, 0);
    b.cyl(0.88, 0.98, 0.22, 10, rimA, 0, 0.24, 0);
    // Darkened wet basin floor at y = 0.14 (well below water at y = 0.34 => zero Z-fighting!)
    b.cyl(0.76, 0.76, 0.06, 10, wetBed, 0, 0.14, 0);
    // Rim wall torus lip
    b.torus(0.82, 0.11, rimA, 0, 0.36, 0, Math.PI / 2);
    // Translucent mineral-turquoise water surface at y = 0.34
    b.cyl(0.78, 0.78, 0.03, 10, 0x22c4d4, 0, 0.34, 0, 0, 0, 0, 'water');
    // Rear rim wet stalagmites
    b.cone(0.18, 0.88, 7, calcite, -0.56, 0.60, -0.58, -0.06, 0.3, 0.05);
    b.cone(0.15, 0.68, 7, rimA, 0.48, 0.50, -0.64, -0.05, -0.4, -0.06);
    b.cone(0.13, 0.52, 6, rimB, -0.14, 0.44, -0.78, -0.04, 0.1, 0.03);
    // Subtle glowing pale-cyan calcite mineral pearls around the rim
    for (const [cx, cy, cz, sc] of [[-0.44, 0.44, -0.52, 0.11], [0.42, 0.42, -0.54, 0.10], [0.06, 0.42, -0.74, 0.09], [0.68, 0.38, 0.22, 0.08]]) {
      b.octa(sc, 0x5eead4, cx, cy, cz, 0.12, cx * 2, -0.1, 0.72, 1.55, 0.72, 'emissive');
    }
  },
};

console.log('=== Building 8 Subterranean Dungeon Scenery GLBs ===');
let totalKb = 0;
for (const [name, fn] of Object.entries(PROPS)) {
  const b = new PropBuilder();
  fn(b);
  const outPath = path.join(MODELS_DIR, `${name}.glb`);
  const { tris, min, max } = b.writeGlb(outPath);
  const kb = fs.statSync(outPath).size / 1024;
  totalKb += kb;
  console.log(
    `  [BUILT] ${name.padEnd(30)} tris=${String(tris).padStart(4)} | ${kb.toFixed(1).padStart(5)} KB | X[${min[0].toFixed(2)},${max[0].toFixed(2)}] Y[${min[1].toFixed(2)},${max[1].toFixed(2)}] Z[${min[2].toFixed(2)},${max[2].toFixed(2)}]`
  );
}
console.log(`Done: 8 dungeon scenery GLBs built (${totalKb.toFixed(1)} KB total).`);
