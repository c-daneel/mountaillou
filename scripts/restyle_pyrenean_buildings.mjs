/**
 * Montaillou: The Seven Hearths — Pyrenean Architectural Restyler & Landmark Rebuilder
 * ------------------------------------------------------------------------------------
 * 1. Rebuilds `models/bldg_carnesses_chapel.glb` to match concept art
 *    `ingame_01c_carnesses_angled` (exact OBB X=[-2.05,2.05], Z=[-2.75,2.55], Y=[-0.40,5.15]).
 * 2. Rebuilds `models/terrain_watchtower.glb` to match concept art
 *    `ingame_16_watchtower_angled` (exact OBB X=[-1.32,1.34], Z=[-1.41,1.10], Y=[-0.016,4.90]).
 * 3. Recolors all legacy mountain/village buildings, Valfoix townhouses, and legacy
 *    city wall/gate/stair pieces (preserving 100% of geometry, bounds, normals, footprints,
 *    and special nodes such as `Waterwheel_Rotor` on `terrain_watermill.glb` and
 *    `VCol_water` on `bldg_weeping_river_sanctum.glb`), decoding Draco if compressed and
 *    writing clean uncompressed GLBs.
 *
 * Strictly does NOT touch `bldg_montaillou_chateau.glb`, `terrain_city_corner_tower.glb`,
 * or any `kit_*` asset built by `build_world_redesign_assets.mjs`.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as THREE from 'three';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = path.join(ROOT, 'models');
const FOOTPRINTS_TS = path.join(ROOT, 'src', 'world', 'footprints.ts');
const DRACO_JS = path.join(ROOT, 'node_modules/three/examples/jsm/libs/draco/draco_decoder.js');

// ============================================================================
// DRACO DECODER LOADER
// ============================================================================
async function loadDracoDecoder() {
  const ctx = {
    console, Math, Int8Array, Uint8Array, Int16Array, Uint16Array,
    Int32Array, Uint32Array, Float32Array, Float64Array, ArrayBuffer, DataView,
    WebAssembly, Promise, process, Buffer, require, __dirname: path.dirname(DRACO_JS),
  };
  vm.runInNewContext(fs.readFileSync(DRACO_JS, 'utf8'), ctx);
  return ctx.DracoDecoderModule({});
}

// ============================================================================
// COLOR SPACE & HASH UTILITIES
// ============================================================================
const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linToSrgb = (c) => {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
};

function hexToLinRgb(hex, mul = 1) {
  return [
    Math.max(0, Math.min(1, srgbToLin(((hex >> 16) & 255) / 255) * mul)),
    Math.max(0, Math.min(1, srgbToLin(((hex >> 8) & 255) / 255) * mul)),
    Math.max(0, Math.min(1, srgbToLin((hex & 255) / 255) * mul)),
  ];
}

function srgbToHsl(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) * 0.5;
  let h = 0;
  let s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function lerp3(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function spatialHash(x, y, z) {
  const s = Math.sin(x * 13.73 + y * 29.17 + z * 17.41) * 43758.5453;
  return s - Math.floor(s);
}

// ============================================================================
// PROCEDURAL ARCHITECTURAL BUILDER (FOR CHAPEL & WATCHTOWER REBUILDS)
// ============================================================================
class AssetBuilder {
  constructor() {
    this.buckets = { matte: [], metal: [], emissive: [] };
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

  stoneWallCoursesZ(w, h, d, yBase, zCenter, cols, rows, pal, jitter = 0.032) {
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * cw * 0.44;
      for (let c = 0; c < cols; c++) {
        const bx = -w * 0.5 + (c + 0.5) * cw + (stagger > 0 && c === cols - 1 ? -cw * 0.22 : stagger * 0.32);
        const maxHalf = w * 0.5 - Math.abs(bx);
        const bw = Math.min(cw * 0.92, maxHalf * 2);
        if (bw < 0.14) continue;
        const hsh = Math.abs(Math.sin(r * 19.7 + c * 43.1 + yBase * 7.3 + zCenter * 5.1));
        const hex = pal[Math.floor(hsh * pal.length) % pal.length];
        const zOff = (hsh - 0.5) * jitter;
        this.box(bw, ch * 0.88, d + Math.abs(zOff) * 1.3, hex, bx, yBase + (r + 0.5) * ch, zCenter + zOff * 0.5, 0, 'matte', 0, 0, 0.92 + hsh * 0.15);
      }
    }
  }

  stoneWallCoursesX(d, h, w, yBase, xCenter, zCenter, cols, rows, pal, jitter = 0.032) {
    const cd = d / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * cd * 0.44;
      for (let c = 0; c < cols; c++) {
        const bz = zCenter - d * 0.5 + (c + 0.5) * cd + (stagger > 0 && c === cols - 1 ? -cd * 0.22 : stagger * 0.32);
        const maxHalf = d * 0.5 - Math.abs(bz - zCenter);
        const bd = Math.min(cd * 0.92, maxHalf * 2);
        if (bd < 0.14) continue;
        const hsh = Math.abs(Math.sin(r * 23.3 + c * 37.9 + yBase * 6.7 + xCenter * 11.3));
        const hex = pal[Math.floor(hsh * pal.length) % pal.length];
        const xOff = (hsh - 0.5) * jitter;
        this.box(w + Math.abs(xOff) * 1.3, ch * 0.88, bd, hex, xCenter + xOff * 0.5, yBase + (r + 0.5) * ch, bz, 0, 'matte', 0, 0, 0.92 + hsh * 0.15);
      }
    }
  }

  romanesqueWindow(x, y, z, w, h, d, axis = 'z', ry = 0, stoneHex = 0x6f6659, sillHex = 0x9b907c, glowHex = 0xe3a854) {
    const g = new THREE.Group();
    const parts = [];
    const addLocal = (geo, hex, bucket, lx, ly, lz, lrx = 0, lry = 0, lrz = 0) => {
      const c = geo.clone();
      if (lrx || lry || lrz) c.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(lrx, lry, lrz)));
      c.translate(lx, ly, lz);
      const totalRy = axis === 'x' ? Math.PI * 0.5 + ry : ry;
      if (totalRy) c.applyMatrix4(new THREE.Matrix4().makeRotationY(totalRy));
      c.translate(x, y, z);
      c.computeVertexNormals();
      this.buckets[bucket].push({ geo: c, rgb: hexToLinRgb(hex, 1) });
    };
    const rectH = h - w * 0.5;
    // Recessed dark stone jambs & sill
    addLocal(new THREE.BoxGeometry(w + 0.14, rectH + 0.08, d), stoneHex, 'matte', 0, -w * 0.25, 0);
    addLocal(new THREE.BoxGeometry(w + 0.20, 0.08, d + 0.07), sillHex, 'matte', 0, -h * 0.5 - 0.02, 0.02);
    // Semicircular arched voussoir hood
    addLocal(new THREE.CylinderGeometry(w * 0.5 + 0.075, w * 0.5 + 0.075, d + 0.02, 10, 1, false, 0, Math.PI), sillHex, 'matte', 0, rectH * 0.5 - w * 0.25, 0, Math.PI * 0.5, 0, 0);
    // Subtle warm glowing recessed pane + arched top
    addLocal(new THREE.BoxGeometry(w * 0.72, rectH * 0.92, d + 0.025), glowHex, 'emissive', 0, -w * 0.25, 0.01);
    addLocal(new THREE.CylinderGeometry(w * 0.36, w * 0.36, d + 0.025, 10, 1, false, 0, Math.PI), glowHex, 'emissive', 0, rectH * 0.5 - w * 0.25, 0.01, Math.PI * 0.5, 0, 0);
    // Slender dark iron mullion bar
    addLocal(new THREE.BoxGeometry(0.032, h * 0.88, d + 0.045), 0x30343a, 'metal', 0, -0.02, 0.015);
  }

  writeGlb(outPath, emissiveFactor = [0.92, 0.72, 0.42]) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.91 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.78, roughnessFactor: 0.34 }],
      ['emissive', 'VCol_emissive', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.32 }],
    ];
    const chunks = [], bufferViews = [], accessors = [], meshes = [], nodes = [], materials = [];
    let byteOffset = 0, totalTris = 0;
    const overallMin = [Infinity, Infinity, Infinity];
    const overallMax = [-Infinity, -Infinity, -Infinity];

    const pushBuf = (typed, target) => {
      const pad = (4 - (byteOffset % 4)) % 4;
      if (pad) { chunks.push(Buffer.alloc(pad)); byteOffset += pad; }
      const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
      const bv = bufferViews.length;
      bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.byteLength, target });
      chunks.push(raw);
      byteOffset += raw.byteLength;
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
      const posArr = new Float32Array(nv * 3);
      const nrmArr = new Float32Array(nv * 3);
      const colArr = new Uint8Array(nv * 4);
      const idxArr = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      let vo = 0, io = 0;
      for (const { geo, rgb } of parts) {
        const pa = geo.getAttribute('position');
        const na = geo.getAttribute('normal');
        const ix = geo.getIndex();
        const r8 = Math.round(rgb[0] * 255);
        const g8 = Math.round(rgb[1] * 255);
        const b8 = Math.round(rgb[2] * 255);
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const o = (vo + i) * 3, c = (vo + i) * 4;
          posArr[o] = x; posArr[o + 1] = y; posArr[o + 2] = z;
          if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
          if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
          if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
          if (x < overallMin[0]) overallMin[0] = x; if (x > overallMax[0]) overallMax[0] = x;
          if (y < overallMin[1]) overallMin[1] = y; if (y > overallMax[1]) overallMax[1] = y;
          if (z < overallMin[2]) overallMin[2] = z; if (z > overallMax[2]) overallMax[2] = z;
          nrmArr[o] = na.getX(i); nrmArr[o + 1] = na.getY(i); nrmArr[o + 2] = na.getZ(i);
          colArr[c] = r8; colArr[c + 1] = g8; colArr[c + 2] = b8; colArr[c + 3] = 255;
        }
        if (ix) for (let i = 0; i < ix.count; i++) idxArr[io + i] = ix.getX(i) + vo;
        else for (let i = 0; i < pa.count; i++) idxArr[io + i] = i + vo;
        vo += pa.count;
        io += ix ? ix.count : pa.count;
        geo.dispose();
      }
      totalTris += ni / 3;
      const matIdx = materials.length;
      const matDef = { name: matName, pbrMetallicRoughness: pbr, doubleSided: false };
      if (bKey === 'emissive') matDef.emissiveFactor = emissiveFactor;
      materials.push(matDef);

      const posBv = pushBuf(posArr, 34962);
      const nrmBv = pushBuf(nrmArr, 34962);
      const colBv = pushBuf(colArr, 34962);
      const idxBv = pushBuf(idxArr, 34963);
      const posAcc = accessors.length; accessors.push({ bufferView: posBv, componentType: 5126, count: nv, type: 'VEC3', min, max });
      const nrmAcc = accessors.length; accessors.push({ bufferView: nrmBv, componentType: 5126, count: nv, type: 'VEC3' });
      const colAcc = accessors.length; accessors.push({ bufferView: colBv, componentType: 5121, normalized: true, count: nv, type: 'VEC4' });
      const idxAcc = accessors.length; accessors.push({ bufferView: idxBv, componentType: nv > 65535 ? 5125 : 5123, count: ni, type: 'SCALAR' });

      const mIdx = meshes.length;
      meshes.push({
        name: `Merged_${bKey}`,
        primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc, COLOR_0: colAcc }, indices: idxAcc, material: matIdx }],
      });
      nodes.push({ name: `Merged_${bKey}`, mesh: mIdx });
    }

    const padEnd = (4 - (byteOffset % 4)) % 4;
    if (padEnd) { chunks.push(Buffer.alloc(padEnd)); byteOffset += padEnd; }
    const binBuf = Buffer.concat(chunks);
    const gltf = {
      asset: { version: '2.0', generator: 'montaillou-restyle-pyrenean-buildings' },
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      nodes, materials, meshes, accessors, bufferViews,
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

// ============================================================================
// 1. REBUILD CHAPELLE NOTRE-DAME-DE-CARNESSES (bldg_carnesses_chapel.glb)
// Exact OBB: X=[-2.05, 2.05], Z=[-2.75, 2.55], Y=[-0.40, 5.15]
// Matches concept art `ingame_01c_carnesses_angled_1798566600301.jpg`
// ============================================================================
function buildCarnessesChapel(outPath) {
  const b = new AssetBuilder();
  const stonePal = [0x9e9380, 0x8d8270, 0x7c7262, 0xaba08b, 0x6f6658];
  const stoneA = 0x988d7a;
  const stoneB = 0x867c6a;
  const stoneC = 0x706758;
  const quoin = 0xafa38d;
  const slateA = 0x464a4f;
  const slateB = 0x54585e;
  const slateDark = 0x393d43;
  const oakDark = 0x472d1b;
  const oakMid = 0x5f3e26;
  const bronzeA = 0x5b4b32;
  const bronzeB = 0x433623;
  const iron = 0x2d3138;

  // --- Slope-tolerant foundation plinth down to Y = -0.40 ---
  b.box(3.84, 0.62, 3.92, stoneC, 0, -0.09, 0.34); // X:[-1.92,1.92], Z:[-1.62,2.30], Y:[-0.40,0.22]
  b.cyl(1.19, 1.21, 0.62, 16, stoneC, 0, -0.09, -1.50); // Apse foundation Z down to -2.71

  // --- Main Romanesque Nave (X:[-1.74,1.74], Z:[-1.56,2.20], Y:[0.20,2.46]) ---
  b.box(3.48, 2.26, 3.76, stoneA, 0, 1.33, 0.32);

  // Rough coursed Pyrenean stone relief across both side walls & front/rear facades
  b.stoneWallCoursesX(3.56, 2.16, 0.07, 0.24, -1.75, 0.32, 9, 7, stonePal, 0.025);
  b.stoneWallCoursesX(3.56, 2.16, 0.07, 0.24, 1.75, 0.32, 9, 7, stonePal, 0.025);
  b.stoneWallCoursesZ(3.26, 2.16, 0.07, 0.24, 2.20, 8, 7, stonePal, 0.025);
  b.stoneWallCoursesZ(3.26, 2.16, 0.07, 0.24, -1.56, 8, 7, stonePal, 0.025);

  // Interlocking corner quoins at all 4 nave corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cz = sz > 0 ? 2.14 : -1.50;
      for (let q = 0; q < 7; q++) {
        const longX = q % 2 === 0;
        b.box(
          longX ? 0.34 : 0.22, 0.28, longX ? 0.22 : 0.34,
          q % 2 === 0 ? quoin : stoneB,
          sx * (1.76 - (longX ? 0.16 : 0.10)),
          0.36 + q * 0.31,
          cz - sz * (longX ? 0.05 : 0.11)
        );
      }
    }
  }

  // Moulded stone eaves cornice band
  b.box(3.64, 0.12, 3.84, quoin, 0, 2.46, 0.32);

  // --- 3 Tapered Stone Side Buttresses per Nave Side (strictly X <= 2.04) ---
  for (const sx of [-1, 1]) {
    for (const bz of [-1.24, 0.32, 1.84]) {
      // Lower buttress pier anchored to -0.40
      b.box(0.32, 1.96, 0.42, stoneB, sx * 1.88, 0.58, bz);
      // Upper stepped buttress tier
      b.box(0.24, 0.72, 0.36, stoneA, sx * 1.84, 1.86, bz);
      // Sloped stone weathering cap
      b.box(0.28, 0.12, 0.40, quoin, sx * 1.85, 2.24, bz, 0, 'matte', 0, sx * -0.42);
      // Mid buttress stone offset ledge
      b.box(0.34, 0.09, 0.44, quoin, sx * 1.87, 1.56, bz, 0, 'matte', 0, sx * -0.28);
    }
  }

  // --- Arched Dark-Oak South Doorway (+Z face, Z = 2.20..2.54) ---
  // Stone threshold step (reaches Z = 2.54)
  b.box(1.36, 0.18, 0.34, quoin, 0, 0.09, 2.37);
  b.box(1.16, 0.08, 0.24, stoneB, 0, 0.21, 2.32);
  // Recessed arched dark oak plank door
  b.box(0.84, 1.24, 0.10, oakDark, 0, 0.84, 2.22);
  b.cyl(0.42, 0.42, 0.10, 12, oakDark, 0, 1.46, 2.22, Math.PI * 0.5, 0, 0);
  // Vertical oak plank seams
  for (const px of [-0.28, -0.10, 0.10, 0.28]) {
    b.box(0.032, 1.42, 0.12, oakMid, px, 0.94, 2.23);
  }
  // Forged iron strap hinges & ring pull
  for (const hy of [0.58, 1.26]) {
    b.box(0.56, 0.055, 0.04, iron, -0.12, hy, 2.28, 0, 'metal');
  }
  b.cyl(0.06, 0.06, 0.03, 8, iron, 0.24, 0.96, 2.29, Math.PI * 0.5, 0, 0, 'metal');
  // Heavy stone door jambs & 9 radiating Romanesque arch voussoirs
  for (const sx of [-1, 1]) {
    b.box(0.18, 1.32, 0.22, quoin, sx * 0.51, 0.88, 2.28);
  }
  for (let v = 0; v < 9; v++) {
    const a = (v / 8) * Math.PI;
    const vx = Math.cos(a) * 0.51;
    const vy = 1.46 + Math.sin(a) * 0.51;
    b.box(0.18, 0.16, 0.24, v % 2 === 0 ? quoin : stoneB, vx, vy, 2.29, 0, 'matte', 0, a - Math.PI * 0.5);
  }

  // --- Narrow Romanesque Arched Windows (Side Walls + Front Lancet + Rear Oculus) ---
  for (const sx of [-1, 1]) {
    for (const wz of [-0.46, 1.08]) {
      b.romanesqueWindow(sx * 1.75, 1.48, wz, 0.34, 0.80, 0.12, 'x', 0, stoneC, quoin, 0xe4ab56);
    }
  }
  // Narrow lancet above the doorway on +Z gable
  b.romanesqueWindow(0, 2.74, 2.21, 0.24, 0.62, 0.12, 'z', 0, stoneC, quoin, 0xe4ab56);
  // Small arched window high on the east (-Z) gable above apse roof
  b.romanesqueWindow(0, 3.16, -1.56, 0.26, 0.50, 0.12, 'z', 0, stoneC, quoin, 0xe4ab56);

  // --- Semicircular Eastern Apse (-Z end, center Z = -1.50, radius = 1.18 -> Z = -2.68) ---
  b.cyl(1.15, 1.17, 1.94, 16, stoneA, 0, 1.17, -1.50);
  // Coursed stone ring bands around apse drum
  for (let r = 0; r < 5; r++) {
    const ry = 0.40 + r * 0.36;
    b.cyl(1.17 + (r % 2) * 0.015, 1.17 + (r % 2) * 0.015, 0.16, 16, r % 2 === 0 ? stoneB : quoin, 0, ry, -1.50);
  }
  // 4 slender vertical stone pilaster strips on apse curve
  for (const deg of [-68, -24, 24, 68]) {
    const rad = (deg * Math.PI) / 180;
    const px = Math.sin(rad) * 1.14;
    const pz = -1.50 - Math.cos(rad) * 1.14;
    b.box(0.15, 1.94, 0.15, quoin, px, 1.17, pz, -rad);
  }
  // Projecting apse cornice ring (r=1.20 -> Z=-2.70)
  b.cyl(1.20, 1.17, 0.14, 16, quoin, 0, 2.16, -1.50);
  // 3 narrow Romanesque arched windows around apse curve
  for (const deg of [-48, 0, 48]) {
    const rad = (deg * Math.PI) / 180;
    const wx = Math.sin(rad) * 1.13;
    const wz = -1.50 - Math.cos(rad) * 1.13;
    b.romanesqueWindow(wx, 1.24, wz, 0.28, 0.66, 0.12, 'z', -rad, stoneC, quoin, 0xe4ab56);
  }

  // Conical charcoal lause slate apse roof (5 stepped shingle tiers)
  const apseTiers = [
    { y: 2.30, rb: 1.21, rt: 0.98, h: 0.19, hex: slateDark },
    { y: 2.48, rb: 1.02, rt: 0.78, h: 0.19, hex: slateA },
    { y: 2.66, rb: 0.82, rt: 0.56, h: 0.19, hex: slateB },
    { y: 2.83, rb: 0.60, rt: 0.33, h: 0.18, hex: slateA },
    { y: 2.98, rb: 0.37, rt: 0.08, h: 0.17, hex: slateDark },
  ];
  for (const t of apseTiers) {
    b.cyl(t.rt, t.rb, t.h, 16, t.hex, 0, t.y, -1.50);
  }

  // --- Nave Gable Walls (front +Z and rear -Z) ---
  b.prismZ(0.32, 2.08, [[-1.76, 2.44], [1.76, 2.44], [0, 3.74]], stoneA);
  b.prismZ(0.30, -1.44, [[-1.76, 2.44], [1.76, 2.44], [0, 3.74]], stoneA);

  // --- Pitched Charcoal Lause Slate Nave Roof (layered staggered shingle courses!) ---
  const yEave = 2.44;
  const yPeak = 3.76;
  const halfSpan = 1.98;
  const dy = yPeak - yEave;
  const slopeAng = Math.atan2(dy, halfSpan);
  const slopeLen = Math.hypot(dy, halfSpan);
  const roofD = 3.96; // Z:[-1.66, 2.30]
  const roofZ = 0.32;

  // Solid base roof decks
  b.box(slopeLen, 0.14, roofD, slateDark, -halfSpan * 0.5, (yEave + yPeak) * 0.5, roofZ, 0, 'matte', 0, slopeAng);
  b.box(slopeLen, 0.14, roofD, slateDark, halfSpan * 0.5, (yEave + yPeak) * 0.5, roofZ, 0, 'matte', 0, -slopeAng);

  // 6 stepped overlapping courses of weathered charcoal lause slate shingles on both slopes
  const slatePal = [slateA, slateB, slateDark, 0x4d5258];
  const nCourses = 6;
  const courseLen = slopeLen / nCourses;
  for (const side of [-1, 1]) {
    for (let r = 0; r < nCourses; r++) {
      const frac = (r + 0.5) / nCourses;
      const sx = side * (halfSpan * (1 - frac));
      const sy = yEave + dy * frac + 0.065;
      // Split each course into 5 slightly shaded slate slabs along Z for authentic stonework roof texture
      const nSlabs = 5;
      const slabD = (roofD - 0.10) / nSlabs;
      for (let s = 0; s < nSlabs; s++) {
        const sz = roofZ - (roofD - 0.10) * 0.5 + (s + 0.5) * slabD;
        const hsh = Math.abs(Math.sin(r * 17.3 + s * 31.7 + side * 5.9));
        const hex = slatePal[Math.floor(hsh * slatePal.length) % slatePal.length];
        b.box(courseLen * 1.06, 0.065, slabD * 0.96, hex, sx, sy, sz, 0, 'matte', 0, -side * slopeAng, 0.90 + hsh * 0.18);
      }
    }
  }
  // Stone ridge cap along nave peak
  b.box(0.24, 0.16, roofD + 0.04, quoin, 0, yPeak + 0.07, roofZ);

  // Raised stone gable parapet coping stones along both gable rakes (classic Pyrenean stonework!)
  for (const gz of [-1.54, 2.18]) {
    for (const side of [-1, 1]) {
      b.box(slopeLen + 0.04, 0.16, 0.24, quoin, side * halfSpan * 0.5, (yEave + yPeak) * 0.5 + 0.09, gz, 0, 'matte', 0, -side * slopeAng);
    }
  }

  // --- Iconic Twin-Arched Occitan Clocher-Mur (Bell-Gable) at +Z (Y = 3.45..5.14) ---
  const bgZ = 2.08;
  // Base plinth & moulded stringcourse integrating clocher-mur into the +Z gable
  b.box(1.74, 0.34, 0.36, stoneB, 0, 3.52, bgZ);
  b.box(1.86, 0.11, 0.42, quoin, 0, 3.72, bgZ);

  // 3 stone piers framing 2 open bell-arch bays (bay centers at X = -0.37 and X = +0.37)
  b.box(0.32, 0.72, 0.34, stoneA, -0.70, 4.10, bgZ); // Left pier
  b.box(0.26, 0.72, 0.34, quoin, 0.00, 4.10, bgZ);   // Center mullion pier
  b.box(0.32, 0.72, 0.34, stoneA, 0.70, 4.10, bgZ);  // Right pier

  // Twin stone arch headers & spandrel masonry above the 2 openings
  for (const bx of [-0.36, 0.36]) {
    for (let v = 0; v < 7; v++) {
      const a = (v / 6) * Math.PI;
      const vx = bx + Math.cos(a) * 0.25;
      const vy = 4.40 + Math.sin(a) * 0.23;
      b.box(0.11, 0.11, 0.35, v % 2 === 0 ? quoin : stoneB, vx, vy, bgZ, 0, 'matte', 0, a - Math.PI * 0.5);
    }
    // Hang a sculpted weathered bronze bell + dark oak headstock inside each open arch!
    b.box(0.46, 0.075, 0.10, oakDark, bx, 4.41, bgZ);
    b.cyl(0.06, 0.11, 0.14, 10, bronzeA, bx, 4.28, bgZ, 0, 0, 0, 'metal');
    b.cyl(0.11, 0.165, 0.18, 10, bronzeB, bx, 4.14, bgZ, 0, 0, 0, 'metal');
    b.cyl(0.035, 0.045, 0.08, 6, iron, bx, 4.02, bgZ, 0, 0, 0, 'metal');
  }
  // Spandrel infill between twin arches and pediment
  b.box(1.66, 0.14, 0.33, stoneB, 0, 4.58, bgZ);
  // Triangular stone bell-gable pediment rising cleanly to Y = 5.04
  b.prismZ(0.32, bgZ, [[-0.86, 4.56], [0.86, 4.56], [0, 5.04]], stoneA);
  // Sloped pediment coping stones
  const pedAng = Math.atan2(0.48, 0.88);
  const pedLen = Math.hypot(0.48, 0.88) + 0.08;
  b.box(pedLen, 0.10, 0.38, quoin, -0.44, 4.82, bgZ, 0, 'matte', 0, pedAng);
  b.box(pedLen, 0.10, 0.38, quoin, 0.44, 4.82, bgZ, 0, 'matte', 0, -pedAng);
  // Small stone/iron cross finial on bell-gable apex (peak Y = 5.14 <= 5.15!)
  b.box(0.06, 0.14, 0.06, quoin, 0, 5.07, bgZ);
  b.box(0.18, 0.045, 0.05, quoin, 0, 5.08, bgZ);

  return b.writeGlb(outPath, [0.90, 0.68, 0.36]);
}

// ============================================================================
// 2. REBUILD SIGNAL WATCHTOWER (terrain_watchtower.glb)
// Exact OBB in footprints.ts: X=[-1.324, 1.346], Z=[-1.413, 1.104], Y=[-0.016, 4.904]
// Matches concept art `ingame_16_watchtower_angled_1798566680931.jpg`
// ============================================================================
function buildSignalWatchtower(outPath) {
  const b = new AssetBuilder();
  const cz = -0.15; // Centers overhanging 2.50x2.50 roof strictly inside X:[-1.25,1.25], Z:[-1.40,1.10]
  const stonePal = [0x7c756b, 0x6b655c, 0x8b8376, 0x5c574f, 0x736d63];
  const stoneDark = 0x56514a;
  const stoneMid = 0x756e64;
  const stoneQuoin = 0x91887a;
  const slateA = 0x44484e;
  const slateB = 0x52575e;
  const slateDark = 0x363a40;
  const oakDark = 0x442b18;
  const oakMid = 0x5e3e24;
  const oakLight = 0x744f30;
  const iron = 0x2b2f36;

  // --- Stepped Chamfered Stone Base Plinth (Y = -0.01..0.38) ---
  b.box(1.94, 0.24, 1.94, stoneDark, 0, 0.11, cz);
  b.box(1.86, 0.14, 1.86, stoneMid, 0, 0.30, cz);

  // --- Tapered Coursed Dark-Grey/Warm-Charcoal Square Tower Shaft (Y = 0.36..2.86) ---
  const shaftTiers = [
    { y0: 0.36, h: 0.66, w: 1.78, hex: stoneMid },
    { y0: 1.02, h: 0.64, w: 1.72, hex: 0x706a60 },
    { y0: 1.66, h: 0.62, w: 1.66, hex: stoneMid },
    { y0: 2.28, h: 0.58, w: 1.60, hex: 0x6a645b },
  ];
  for (const t of shaftTiers) {
    b.box(t.w, t.h, t.w, t.hex, 0, t.y0 + t.h * 0.5, cz);
  }

  // Coursed ashlar masonry relief on all 4 shaft faces
  b.stoneWallCoursesZ(1.52, 2.38, 0.06, 0.40, cz + 0.86, 5, 8, stonePal, 0.024);
  b.stoneWallCoursesZ(1.52, 2.38, 0.06, 0.40, cz - 0.86, 5, 8, stonePal, 0.024);
  b.stoneWallCoursesX(1.52, 2.38, 0.06, 0.40, -0.86, cz, 5, 8, stonePal, 0.024);
  b.stoneWallCoursesX(1.52, 2.38, 0.06, 0.40, 0.86, cz, 5, 8, stonePal, 0.024);

  // Interlocking corner quoin blocks on all 4 tower corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (let q = 0; q < 9; q++) {
        const y = 0.46 + q * 0.27;
        const taper = 0.88 - (q / 9) * 0.08;
        const longX = q % 2 === 0;
        b.box(
          longX ? 0.30 : 0.20, 0.24, longX ? 0.20 : 0.30,
          q % 2 === 0 ? stoneQuoin : stoneDark,
          sx * (taper - (longX ? 0.13 : 0.08)),
          y,
          cz + sz * (taper - (longX ? 0.08 : 0.13))
        );
      }
    }
  }

  // --- Arched Dark-Oak Doorway on +Z Face (Z <= 1.06) ---
  b.box(0.98, 0.14, 0.26, stoneQuoin, 0, 0.06, cz + 1.07); // Z max = 1.05 <= 1.104
  b.box(0.62, 0.96, 0.10, oakDark, 0, 0.62, cz + 0.90);
  b.cyl(0.31, 0.31, 0.10, 10, oakDark, 0, 1.10, cz + 0.90, Math.PI * 0.5, 0, 0);
  for (const px of [-0.18, 0, 0.18]) b.box(0.026, 1.10, 0.12, oakMid, px, 0.68, cz + 0.91);
  // Forged iron door hinges
  for (const hy of [0.44, 0.94]) b.box(0.42, 0.045, 0.035, iron, -0.08, hy, cz + 0.96, 0, 'metal');
  // Stone jambs & radiating voussoir arch
  for (const sx of [-1, 1]) b.box(0.15, 1.04, 0.18, stoneQuoin, sx * 0.38, 0.62, cz + 0.94);
  for (let v = 0; v < 7; v++) {
    const a = (v / 6) * Math.PI;
    b.box(0.14, 0.13, 0.19, v % 2 === 0 ? stoneQuoin : stoneDark, Math.cos(a) * 0.38, 1.10 + Math.sin(a) * 0.38, cz + 0.95, 0, 'matte', 0, a - Math.PI * 0.5);
  }

  // --- Narrow Arrow Slits & Upper Guardroom Windows ---
  // Mid-shaft narrow dark arrow slits (-X, +X, -Z)
  for (const sx of [-1, 1]) {
    b.box(0.10, 0.52, 0.16, stoneDark, sx * 0.86, 1.38, cz);
    b.box(0.12, 0.42, 0.07, 0x1e1b18, sx * 0.87, 1.38, cz);
  }
  b.box(0.16, 0.52, 0.10, stoneDark, 0, 1.38, cz - 0.86);
  b.box(0.07, 0.42, 0.12, 0x1e1b18, 0, 1.38, cz - 0.87);

  // Upper watch windows with dark stone frames & warm interior torchlight glow
  b.romanesqueWindow(0, 2.12, cz + 0.84, 0.24, 0.48, 0.10, 'z', 0, stoneDark, stoneQuoin, 0xffad42);
  b.romanesqueWindow(0, 2.12, cz - 0.84, 0.24, 0.48, 0.10, 'z', 0, stoneDark, stoneQuoin, 0xffad42);
  b.romanesqueWindow(-0.84, 2.12, cz, 0.24, 0.48, 0.10, 'x', 0, stoneDark, stoneQuoin, 0xffad42);
  b.romanesqueWindow(0.84, 2.12, cz, 0.24, 0.48, 0.10, 'x', 0, stoneDark, stoneQuoin, 0xffad42);

  // --- Corbeled Overhanging Dark-Oak Timber Watch Gallery (Y = 2.52..3.74) ---
  // Diagonal oak knee-brace corbels on all 4 walls
  for (const off of [-0.56, 0, 0.56]) {
    for (const sz of [-1, 1]) {
      b.box(0.11, 0.48, 0.12, oakDark, off, 2.70, cz + sz * 0.88, 0, 'matte', sz * 0.56, 0);
    }
    for (const sx of [-1, 1]) {
      b.box(0.12, 0.48, 0.11, oakDark, sx * 0.88, 2.70, cz + off, 0, 'matte', 0, -sx * 0.56);
    }
  }
  // Overhanging timber gallery deck & molded sill beams (2.20 x 2.20)
  b.box(2.20, 0.14, 2.20, oakDark, 0, 2.91, cz);
  b.box(2.24, 0.08, 2.24, oakMid, 0, 3.00, cz);

  // Recessed shadowed dark-timber inner core with warm watch-room lantern glow
  b.box(1.48, 0.72, 1.48, 0x2d1e13, 0, 3.36, cz);
  for (const sz of [-1, 1]) b.box(0.68, 0.24, 1.52, 0xff9e38, 0, 3.48, cz + sz * 0.01, 0, 'emissive');
  for (const sx of [-1, 1]) b.box(1.52, 0.24, 0.68, 0xff9e38, sx * 0.01, 3.48, cz, 0, 'emissive');

  // Lower timber plank parapet/breastwork (Y = 3.02..3.36) on all 4 sides
  for (const sz of [-1, 1]) {
    b.box(2.16, 0.34, 0.10, oakMid, 0, 3.19, cz + sz * 1.05);
    b.box(2.22, 0.06, 0.14, oakLight, 0, 3.36, cz + sz * 1.05); // Top handrail
    for (let p = -4; p <= 4; p++) {
      b.box(0.04, 0.33, 0.12, oakDark, p * 0.24, 3.19, cz + sz * 1.06);
    }
  }
  for (const sx of [-1, 1]) {
    b.box(0.10, 0.34, 2.16, oakMid, sx * 1.05, 3.19, cz);
    b.box(0.14, 0.06, 2.22, oakLight, sx * 1.05, 3.36, cz);
    for (let p = -4; p <= 4; p++) {
      b.box(0.12, 0.33, 0.04, oakDark, sx * 1.06, 3.19, cz + p * 0.24);
    }
  }

  // Vertical corner & intermediate gallery posts supporting roof eaves (Y = 3.00..3.72)
  for (const sx of [-1.04, -0.36, 0.36, 1.04]) {
    for (const sz of [-1.04, 1.04]) {
      b.box(0.11, 0.74, 0.11, oakDark, sx, 3.37, cz + sz);
    }
  }
  for (const sz of [-0.36, 0.36]) {
    for (const sx of [-1.04, 1.04]) {
      b.box(0.11, 0.74, 0.11, oakDark, sx, 3.37, cz + sz);
    }
  }
  // Eaves timber wall-plate header beam
  b.box(2.22, 0.10, 2.22, oakDark, 0, 3.72, cz);

  // --- Steep Hipped Dark Charcoal Lause Slate Roof (Y = 3.70..4.28, eaves 2.50x2.50) ---
  // Strictly inside X:[-1.25, 1.25], Z:[-1.40, 1.10]!
  const roofSteps = [
    { y: 3.76, rb: 1.76, rt: 1.54, h: 0.12, hex: slateDark },
    { y: 3.88, rb: 1.56, rt: 1.32, h: 0.12, hex: slateA },
    { y: 3.99, rb: 1.34, rt: 1.10, h: 0.12, hex: slateB },
    { y: 4.10, rb: 1.12, rt: 0.86, h: 0.12, hex: slateA },
    { y: 4.21, rb: 0.88, rt: 0.62, h: 0.12, hex: slateDark },
  ];
  for (const s of roofSteps) {
    b.cyl(s.rt, s.rb, s.h, 4, s.hex, 0, s.y, cz, 0, Math.PI * 0.25, 0);
  }
  // Diagonal slate hip ridge ribs along all 4 hip corners
  const hipAng = Math.atan2(0.52, 0.86 * Math.SQRT2);
  for (const [sx, sz, ry] of [[1, 1, Math.PI * 0.25], [-1, 1, -Math.PI * 0.25], [1, -1, Math.PI * 0.75], [-1, -1, -Math.PI * 0.75]]) {
    const g = new THREE.BoxGeometry(0.10, 0.08, 1.28);
    g.rotateX(hipAng);
    g.rotateY(ry);
    g.translate(sx * 0.68, 3.99, cz + sz * 0.68);
    g.computeVertexNormals();
    b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(slateB, 1) });
  }

  // --- Blazing Rooftop Iron Beacon Brazier (Y = 4.25..4.90) ---
  // Stone & iron beacon platform plinth crowning roof peak
  b.box(0.84, 0.14, 0.84, stoneDark, 0, 4.30, cz);
  b.box(0.72, 0.10, 0.72, stoneQuoin, 0, 4.40, cz);
  // Wrought-iron brazier fire-basket cage
  b.cyl(0.38, 0.28, 0.20, 8, iron, 0, 4.52, cz, 0, 0, 0, 'metal');
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    b.box(0.04, 0.24, 0.04, iron, Math.cos(a) * 0.34, 4.56, cz + Math.sin(a) * 0.34, a, 'metal');
  }
  b.cyl(0.39, 0.39, 0.04, 8, iron, 0, 4.66, cz, 0, 0, 0, 'metal');
  // Glowing charcoal ember bed + tall sculpted blazing orange-gold flames (peak Y = 4.90)
  b.cyl(0.32, 0.26, 0.10, 8, 0xff4c10, 0, 4.56, cz, 0, 0, 0, 'emissive');
  b.addGeo(new THREE.OctahedronGeometry(0.24, 0), 0xff6b16, 'emissive', 0, 4.69, cz, 0.12, 0.35, 0.08, 1.05, 0.90, 1.05);
  b.addGeo(new THREE.OctahedronGeometry(0.18, 0), 0xffad22, 'emissive', 0.08, 4.72, cz - 0.06, -0.15, 0.80, 0.12, 0.85, 0.95, 0.85);
  b.addGeo(new THREE.OctahedronGeometry(0.16, 0), 0xffcc3b, 'emissive', -0.09, 4.70, cz + 0.07, 0.18, 1.35, -0.10, 0.82, 0.92, 0.82);
  b.addGeo(new THREE.ConeGeometry(0.13, 0.26, 6), 0xffe46e, 'emissive', 0, 4.77, cz, 0.04, 0.4, -0.04);

  return b.writeGlb(outPath, [1.0, 0.72, 0.28]);
}

// ============================================================================
// 3. GLB READER / UNCOMPRESSED WRITER PRESERVING EXACT HIERARCHY & GEOMETRY
// ============================================================================
function readFullGlb(filePath, dracoMod) {
  const buf = fs.readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = buf.subarray(20 + jsonLen + 8);

  const readAcc = (idx) => {
    const a = gltf.accessors[idx];
    const bv = gltf.bufferViews[a.bufferView];
    const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const Ctor = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
    const ab = bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + a.count * comps * Ctor.BYTES_PER_ELEMENT);
    return { arr: new Ctor(ab), norm: Boolean(a.normalized), comps, count: a.count };
  };

  const meshes = [];
  for (const m of gltf.meshes || []) {
    const prims = [];
    for (const pr of m.primitives || []) {
      const matIdx = pr.material ?? 0;
      const matName = gltf.materials?.[matIdx]?.name || 'VCol_matte';
      const ext = pr.extensions?.KHR_draco_mesh_compression;
      let pos, nrm, col, idx;
      if (ext) {
        const bv = gltf.bufferViews[ext.bufferView];
        const sl = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
        const dec = new dracoMod.Decoder();
        const db = new dracoMod.DecoderBuffer();
        const dg = new dracoMod.Mesh();
        db.Init(new Int8Array(sl.buffer, sl.byteOffset, sl.byteLength), sl.byteLength);
        const st = dec.DecodeBufferToMesh(db, dg);
        if (!st.ok()) throw new Error(`Draco decode failed on ${filePath}: ${st.error_msg()}`);
        const np = dg.num_points();
        const nf = dg.num_faces();
        const readVec3 = (uid) => {
          const attr = dec.GetAttributeByUniqueId(dg, uid);
          const arr = new dracoMod.DracoFloat32Array();
          dec.GetAttributeFloatForAllPoints(dg, attr, arr);
          const stride = attr.num_components();
          const res = new Float32Array(np * 3);
          for (let i = 0; i < np; i++) {
            res[i * 3] = arr.GetValue(i * stride);
            res[i * 3 + 1] = arr.GetValue(i * stride + 1);
            res[i * 3 + 2] = arr.GetValue(i * stride + 2);
          }
          dracoMod.destroy(arr);
          return res;
        };
        pos = readVec3(ext.attributes.POSITION);
        nrm = ext.attributes.NORMAL !== undefined ? readVec3(ext.attributes.NORMAL) : null;
        col = ext.attributes.COLOR_0 !== undefined ? readVec3(ext.attributes.COLOR_0) : null;
        idx = new Uint32Array(nf * 3);
        const ia = new dracoMod.DracoInt32Array();
        for (let f = 0; f < nf; f++) {
          dec.GetFaceFromMesh(dg, f, ia);
          idx[f * 3] = ia.GetValue(0);
          idx[f * 3 + 1] = ia.GetValue(1);
          idx[f * 3 + 2] = ia.GetValue(2);
        }
        dracoMod.destroy(ia);
        dracoMod.destroy(dg);
        dracoMod.destroy(db);
        dracoMod.destroy(dec);
      } else {
        pos = new Float32Array(readAcc(pr.attributes.POSITION).arr);
        nrm = pr.attributes.NORMAL !== undefined ? new Float32Array(readAcc(pr.attributes.NORMAL).arr) : null;
        if (pr.attributes.COLOR_0 !== undefined) {
          const c = readAcc(pr.attributes.COLOR_0);
          const div = c.norm ? (c.arr instanceof Uint8Array ? 255 : 65535) : 1;
          col = new Float32Array(c.count * 3);
          for (let i = 0; i < c.count; i++) {
            col[i * 3] = c.arr[i * c.comps] / div;
            col[i * 3 + 1] = c.arr[i * c.comps + 1] / div;
            col[i * 3 + 2] = c.arr[i * c.comps + 2] / div;
          }
        }
        const ix = readAcc(pr.indices);
        idx = new Uint32Array(ix.arr);
      }
      if (!nrm) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setIndex(new THREE.BufferAttribute(idx, 1));
        g.computeVertexNormals();
        nrm = new Float32Array(g.getAttribute('normal').array);
        g.dispose();
      }
      if (!col) {
        col = new Float32Array(pos.length).fill(0.5);
      }
      prims.push({ matIdx, matName, pos, nrm, col, idx });
    }
    meshes.push({ name: m.name || 'Mesh', prims });
  }

  return {
    nodes: gltf.nodes || [],
    scenes: gltf.scenes || [{ nodes: (gltf.nodes || []).map((_, i) => i) }],
    scene: gltf.scene ?? 0,
    materials: gltf.materials || [],
    meshes,
  };
}

function writeFullGlb(doc, outPath) {
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  let byteOffset = 0;
  let totalTris = 0;
  const overallMin = [Infinity, Infinity, Infinity];
  const overallMax = [-Infinity, -Infinity, -Infinity];

  const pushBuf = (typed, target) => {
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); byteOffset += pad; }
    const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const bv = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.byteLength, target });
    chunks.push(raw);
    byteOffset += raw.byteLength;
    return bv;
  };

  // Compute node translation offsets for overall world-space AABB check
  const meshOffset = new Map();
  for (const n of doc.nodes) {
    if (n.mesh !== undefined) {
      meshOffset.set(n.mesh, n.translation || [0, 0, 0]);
    }
  }

  const outMeshes = [];
  for (let mi = 0; mi < doc.meshes.length; mi++) {
    const m = doc.meshes[mi];
    const [tx, ty, tz] = meshOffset.get(mi) || [0, 0, 0];
    const outPrims = [];
    for (const pr of m.prims) {
      const nv = pr.pos.length / 3;
      const ni = pr.idx.length;
      totalTris += ni / 3;

      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      const colU8 = new Uint8Array(nv * 4);
      for (let i = 0; i < nv; i++) {
        const x = pr.pos[i * 3], y = pr.pos[i * 3 + 1], z = pr.pos[i * 3 + 2];
        if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
        if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
        if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
        const wx = x + tx, wy = y + ty, wz = z + tz;
        if (wx < overallMin[0]) overallMin[0] = wx; if (wx > overallMax[0]) overallMax[0] = wx;
        if (wy < overallMin[1]) overallMin[1] = wy; if (wy > overallMax[1]) overallMax[1] = wy;
        if (wz < overallMin[2]) overallMin[2] = wz; if (wz > overallMax[2]) overallMax[2] = wz;

        colU8[i * 4] = Math.round(Math.max(0, Math.min(1, pr.col[i * 3])) * 255);
        colU8[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, pr.col[i * 3 + 1])) * 255);
        colU8[i * 4 + 2] = Math.round(Math.max(0, Math.min(1, pr.col[i * 3 + 2])) * 255);
        colU8[i * 4 + 3] = 255;
      }

      const useU16 = nv < 65535;
      const idxTyped = useU16 ? Uint16Array.from(pr.idx) : pr.idx;

      const posBv = pushBuf(pr.pos, 34962);
      const nrmBv = pushBuf(pr.nrm, 34962);
      const colBv = pushBuf(colU8, 34962);
      const idxBv = pushBuf(idxTyped, 34963);

      const posAcc = accessors.length;
      accessors.push({ bufferView: posBv, componentType: 5126, count: nv, type: 'VEC3', min, max });
      const nrmAcc = accessors.length;
      accessors.push({ bufferView: nrmBv, componentType: 5126, count: nv, type: 'VEC3' });
      const colAcc = accessors.length;
      accessors.push({ bufferView: colBv, componentType: 5121, normalized: true, count: nv, type: 'VEC4' });
      const idxAcc = accessors.length;
      accessors.push({ bufferView: idxBv, componentType: useU16 ? 5123 : 5125, count: ni, type: 'SCALAR' });

      outPrims.push({
        attributes: { POSITION: posAcc, NORMAL: nrmAcc, COLOR_0: colAcc },
        indices: idxAcc,
        material: pr.matIdx,
      });
    }
    outMeshes.push({ name: m.name, primitives: outPrims });
  }

  const padEnd = (4 - (byteOffset % 4)) % 4;
  if (padEnd) { chunks.push(Buffer.alloc(padEnd)); byteOffset += padEnd; }
  const binBuf = Buffer.concat(chunks);

  // Clean material definitions preserving exact names, emissiveFactor, and alphaMode
  const cleanMats = doc.materials.map((m) => {
    const nm = {
      name: m.name || 'VCol_matte',
      pbrMetallicRoughness: {
        baseColorFactor: m.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1],
        metallicFactor: m.pbrMetallicRoughness?.metallicFactor ?? (m.name === 'VCol_metal' ? 0.8 : 0),
        roughnessFactor: m.pbrMetallicRoughness?.roughnessFactor ?? (m.name === 'VCol_metal' ? 0.34 : 0.91),
      },
      doubleSided: Boolean(m.doubleSided || m.name === 'VCol_water'),
    };
    if (m.emissiveFactor) nm.emissiveFactor = m.emissiveFactor;
    if (m.alphaMode) nm.alphaMode = m.alphaMode;
    return nm;
  });

  const gltf = {
    asset: { version: '2.0', generator: 'montaillou-restyle-pyrenean-buildings' },
    scene: doc.scene,
    scenes: doc.scenes,
    nodes: doc.nodes,
    materials: cleanMats,
    meshes: outMeshes,
    accessors,
    bufferViews,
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

// ============================================================================
// 4. SURGICAL CONCEPT-ART RECOLORING PIPELINE
// ============================================================================
const SLATE_LOW = hexToLinRgb(0x42464c);
const SLATE_MID = hexToLinRgb(0x4c5056);
const SLATE_HI = hexToLinRgb(0x585d64);

const TERRA_LOW = hexToLinRgb(0x7c4128);
const TERRA_MID = hexToLinRgb(0x8e4e32);
const TERRA_HI = hexToLinRgb(0xa15c3d);

const LIME_STONE = hexToLinRgb(0x948a78);
const LIME_STONE_DARK = hexToLinRgb(0x766e60);
const LIME_PLASTER = hexToLinRgb(0xc8bba0);
const OAK_DARK = hexToLinRgb(0x442f1e);
const OAK_MID = hexToLinRgb(0x593d27);

const WALL_STONE_DARK = hexToLinRgb(0x766e61);
const WALL_STONE_MID = hexToLinRgb(0x8a8274);
const WALL_STONE_LIGHT = hexToLinRgb(0x9e9585);

function restyleBuildingDoc(doc, assetName, mode) {
  // mode: 'village_slate' | 'valfoix_slate' | 'valfoix_terracotta' | 'city_wall'
  const skipMeshIndices = new Set();
  if (assetName === 'terrain_watermill') {
    for (const n of doc.nodes) {
      if (n.name === 'Waterwheel_Rotor' && n.mesh !== undefined) {
        skipMeshIndices.add(n.mesh);
      }
    }
  }

  // Find max Y across matte meshes to set roof height thresholds accurately
  let maxY = 0;
  for (let mi = 0; mi < doc.meshes.length; mi++) {
    if (skipMeshIndices.has(mi)) continue;
    for (const pr of doc.meshes[mi].prims) {
      if (pr.matName !== 'VCol_matte') continue;
      for (let i = 1; i < pr.pos.length; i += 3) {
        if (pr.pos[i] > maxY) maxY = pr.pos[i];
      }
    }
  }

  let roofCount = 0;
  let wallTonedCount = 0;

  for (let mi = 0; mi < doc.meshes.length; mi++) {
    if (skipMeshIndices.has(mi)) continue;
    for (const pr of doc.meshes[mi].prims) {
      if (pr.matName !== 'VCol_matte') continue;
      const nv = pr.pos.length / 3;

      for (let i = 0; i < nv; i++) {
        const x = pr.pos[i * 3];
        const y = pr.pos[i * 3 + 1];
        const z = pr.pos[i * 3 + 2];
        const ny = pr.nrm[i * 3 + 1];
        const lr = pr.col[i * 3];
        const lg = pr.col[i * 3 + 1];
        const lb = pr.col[i * 3 + 2];
        const sr = linToSrgb(lr);
        const sg = linToSrgb(lg);
        const sb = linToSrgb(lb);
        const [hue, sat, lum] = srgbToHsl(sr, sg, sb);
        const hsh = spatialHash(x, y, z);

        if (mode === 'city_wall') {
          // Harmonize Valfoix city wall/stairs/gate stone masonry cleanly to 0x8a8274 / 0x766e61 / 0x9e9585
          // Preserve dark oak catwalk planks & timber rails (warm brown hue 16..34, sat >= 0.22, darker)
          const isWood = hue >= 14 && hue <= 35 && sat >= 0.20 && lum < 0.42;
          if (isWood) {
            const wt = Math.max(0, Math.min(1, (lum - 0.12) / 0.24));
            const out = lerp3(OAK_DARK, OAK_MID, wt * 0.85 + hsh * 0.15);
            pr.col[i * 3] = out[0];
            pr.col[i * 3 + 1] = out[1];
            pr.col[i * 3 + 2] = out[2];
          } else {
            // Map stone masonry smoothly across 0x766e61 -> 0x8a8274 -> 0x9e9585 preserving original AO contrast
            const st = Math.max(0, Math.min(1, (lum - 0.34) / 0.30));
            const base = st < 0.5
              ? lerp3(WALL_STONE_DARK, WALL_STONE_MID, st * 2)
              : lerp3(WALL_STONE_MID, WALL_STONE_LIGHT, (st - 0.5) * 2);
            const micro = 0.94 + hsh * 0.12;
            pr.col[i * 3] = Math.min(1, base[0] * micro);
            pr.col[i * 3 + 1] = Math.min(1, base[1] * micro);
            pr.col[i * 3 + 2] = Math.min(1, base[2] * micro);
            wallTonedCount++;
          }
          continue;
        }

        // --- Roof detection for village & Valfoix buildings ---
        const isCoolRoofHue = (hue >= 115 && hue <= 255) && lum < 0.44 && (sat >= 0.05 || y > maxY * 0.46);
        const isRedTileHue = (hue <= 22 || hue >= 345) && sat >= 0.30 && y > maxY * 0.28;
        const isThatchHue = (hue >= 34 && hue <= 54) && sat >= 0.34 && y > maxY * 0.36;
        const isPurpleWeird = (hue >= 280 && hue <= 345) && sat >= 0.16;
        const isUpperSlopeRoof = y > maxY * 0.48 && ny > 0.28 && (
          lum < 0.44 ||
          (sat > 0.22 && lum < 0.62) ||
          (assetName === 'bldg_valfoix_watch_barracks' && y > maxY * 0.72 && ny > 0.45)
        );
        // Also catch dark roof eaves/overhang edges & dormer slopes on upper building band
        const isDarkUpperEave = y > maxY * 0.52 && (isCoolRoofHue || (lum < 0.24 && ny > -0.15 && sat < 0.22));
        // Special case: bldg_valfoix_counting_house has bright reddish roof tiles + pale dormers
        const isCountingHouseRoof = assetName === 'bldg_valfoix_counting_house' && y > maxY * 0.54 && (isRedTileHue || (ny > 0.38 && lum > 0.62));
        // Special case: terrain_tavern_inn & terrain_smithy_forge dark brown/reddish shingled roofs
        const isForgeOrTavernRoof = (assetName === 'terrain_tavern_inn' || assetName === 'terrain_smithy_forge') && y > maxY * 0.44 && (
          (hue <= 24 && sat >= 0.20) || (ny > 0.30 && lum < 0.34)
        );

        const isRoof = (
          isUpperSlopeRoof ||
          (y > maxY * 0.34 && isCoolRoofHue) ||
          isRedTileHue ||
          isThatchHue ||
          isDarkUpperEave ||
          isCountingHouseRoof ||
          isForgeOrTavernRoof
        ) && !(assetName === 'bldg_weeping_river_sanctum' && y < maxY * 0.56);

        if (isRoof) {
          roofCount++;
          const lumNorm = Math.max(0, Math.min(1, (lum - 0.12) / 0.32));
          const varT = Math.max(0, Math.min(1, lumNorm * 0.55 + hsh * 0.45));
          let out;
          if (mode === 'valfoix_terracotta') {
            out = varT < 0.5
              ? lerp3(TERRA_LOW, TERRA_MID, varT * 2)
              : lerp3(TERRA_MID, TERRA_HI, (varT - 0.5) * 2);
          } else {
            out = varT < 0.5
              ? lerp3(SLATE_LOW, SLATE_MID, varT * 2)
              : lerp3(SLATE_MID, SLATE_HI, (varT - 0.5) * 2);
          }
          // Subtle shingle/tile luminance modulation so roofs look hand-laid, never flat plastic
          const shingle = 0.90 + hsh * 0.20;
          pr.col[i * 3] = Math.min(1, out[0] * shingle);
          pr.col[i * 3 + 1] = Math.min(1, out[1] * shingle);
          pr.col[i * 3 + 2] = Math.min(1, out[2] * shingle);
          continue;
        }

        // --- Wall / Stone / Plaster / Timber Harmonization ---
        // 1. Replace odd purple/teal wall tints (e.g., apothecary #482737, ferryman #22353a)
        if (isPurpleWeird || (hue >= 150 && hue <= 245 && sat >= 0.14)) {
          const base = lum > 0.34 ? LIME_PLASTER : LIME_STONE;
          const shade = 0.78 + Math.min(0.32, lum * 0.55) + (hsh - 0.5) * 0.08;
          pr.col[i * 3] = Math.min(1, base[0] * shade);
          pr.col[i * 3 + 1] = Math.min(1, base[1] * shade);
          pr.col[i * 3 + 2] = Math.min(1, base[2] * shade);
          wallTonedCount++;
          continue;
        }

        // 2. Warm-tone harsh stark-white or neon-yellow plaster into natural buff lime plaster (0xc8bba0)
        const isStarkOrNeonPlaster = lum > 0.68 || (hue >= 36 && hue <= 68 && sat > 0.28 && lum > 0.44);
        if (isStarkOrNeonPlaster) {
          const shade = 0.88 + Math.min(0.16, (lum - 0.55) * 0.35) + (hsh - 0.5) * 0.06;
          const out = lerp3([lr, lg, lb], [LIME_PLASTER[0] * shade, LIME_PLASTER[1] * shade, LIME_PLASTER[2] * shade], 0.76);
          pr.col[i * 3] = Math.min(1, out[0]);
          pr.col[i * 3 + 1] = Math.min(1, out[1]);
          pr.col[i * 3 + 2] = Math.min(1, out[2]);
          wallTonedCount++;
          continue;
        }

        // 3. Warm cold blue-grey / greenish stone walls into weathered Pyrenean limestone (0x948a78)
        const isColdStone = (hue >= 80 && hue <= 255) && lum >= 0.26 && lum <= 0.68;
        if (isColdStone) {
          const st = Math.max(0, Math.min(1, (lum - 0.28) / 0.36));
          const target = lerp3(LIME_STONE_DARK, LIME_STONE, st);
          const out = lerp3([lr, lg, lb], target, 0.72);
          pr.col[i * 3] = out[0];
          pr.col[i * 3 + 1] = out[1];
          pr.col[i * 3 + 2] = out[2];
          wallTonedCount++;
          continue;
        }

        // 4. Gently unify neutral stone masonry toward warm Pyrenean limestone while preserving dark oak timber beams
        const isNeutralStone = sat < 0.16 && lum >= 0.36 && lum <= 0.72;
        if (isNeutralStone) {
          const st = Math.max(0, Math.min(1, (lum - 0.36) / 0.34));
          const target = lerp3(LIME_STONE_DARK, LIME_STONE, st);
          const out = lerp3([lr, lg, lb], target, 0.38);
          pr.col[i * 3] = out[0];
          pr.col[i * 3 + 1] = out[1];
          pr.col[i * 3 + 2] = out[2];
          wallTonedCount++;
        }
      }
    }
  }

  return { roofCount, wallTonedCount };
}

// ============================================================================
// 5. FOOTPRINT VALIDATOR (PARSES src/world/footprints.ts READ-ONLY)
// ============================================================================
function loadFootprints() {
  const txt = fs.readFileSync(FOOTPRINTS_TS, 'utf8');
  const map = new Map();
  const reB = /^\s+([a-z0-9_]+):\s*B\(\s*([-\d.]+),\s*([-\d.]+),\s*([-\d.]+),\s*([-\d.]+),\s*([-\d.]+),\s*([-\d.]+)/gm;
  for (const m of txt.matchAll(reB)) {
    map.set(m[1], {
      kind: 'obb',
      x0: parseFloat(m[2]), x1: parseFloat(m[3]),
      z0: parseFloat(m[4]), z1: parseFloat(m[5]),
      minY: parseFloat(m[6]), maxY: parseFloat(m[7]),
    });
  }
  const reK = /^\s+([a-z0-9_]+):\s*K\(\s*([-\d.]+),\s*([-\d.]+)/gm;
  for (const m of txt.matchAll(reK)) {
    map.set(m[1], { kind: 'compound', minY: parseFloat(m[2]), maxY: parseFloat(m[3]) });
  }
  return map;
}

// ============================================================================
// MAIN EXECUTION
// ============================================================================
const VILLAGE_SLATE_BUILDINGS = [
  'bldg_parish_rectory',
  'terrain_cottage',
  'bldg_herbalist_ostal',
  'bldg_upper_weaver_ostal',
  'bldg_maury_shepherd_ostal',
  'bldg_woodcutter_cottage',
  'bldg_southwest_ostal',
  'bldg_west_pasture_ostal',
  'bldg_village_bakery',
  'bldg_east_lane_ostal',
  'bldg_southeast_ostal',
  'bldg_east_pasture_ostal',
  'bldg_switchback_ostal',
  'bldg_tollkeeper_cottage',
  'bldg_cheesemaker_bothy',
  'bldg_abandoned_shepherd_hut',
  'bldg_forester_cabin',
  'bldg_miller_farmhouse',
  'bldg_grain_barn',
  'bldg_tenant_farm_ostal',
  'bldg_west_field_farmhouse',
  'bldg_weeping_river_sanctum',
  'bldg_ferryman_tollhouse',
  'terrain_watermill',
];

const CITY_WALL_ASSETS = [
  'kit_city_wall_catwalk',
  'kit_city_wall_stairs',
  'terrain_city_gate',
];

const VALFOIX_SLATE_BUILDINGS = [
  'bldg_valfoix_tribunal_courthouse',
  'bldg_valfoix_chancellery',
  'bldg_valfoix_watch_barracks',
  'bldg_valfoix_armorer_house',
  'bldg_valfoix_counting_house',
];

const VALFOIX_TERRACOTTA_BUILDINGS = [
  'terrain_tavern_inn',
  'terrain_smithy_forge',
  'bldg_valfoix_south_bakery',
  'bldg_valfoix_silk_weaver',
  'bldg_valfoix_apothecary',
  'bldg_valfoix_carters_guildhall',
];

async function main() {
  const dracoMod = await loadDracoDecoder();
  const footprints = loadFootprints();
  let totalProcessed = 0;

  // --- 1. Rebuild Chapelle Notre-Dame-de-Carnesses ---
  {
    const outPath = path.join(MODELS_DIR, 'bldg_carnesses_chapel.glb');
    const res = buildCarnessesChapel(outPath);
    const [mn, mx] = [res.min, res.max];
    if (mn[0] < -2.055 || mx[0] > 2.055 || mn[2] < -2.755 || mx[2] > 2.555 || mn[1] < -0.41 || mx[1] > 5.16) {
      throw new Error(`bldg_carnesses_chapel exceeded exact OBB! min=${mn.map(v=>v.toFixed(3))} max=${mx.map(v=>v.toFixed(3))}`);
    }
    totalProcessed++;
    console.log(
      `REBUILT ${'bldg_carnesses_chapel'.padEnd(34)} | ${String(res.tris).padStart(5)} tris | ` +
      `X:[${mn[0].toFixed(2)},${mx[0].toFixed(2)}] Y:[${mn[1].toFixed(2)},${mx[1].toFixed(2)}] Z:[${mn[2].toFixed(2)},${mx[2].toFixed(2)}] | OBB_OK`
    );
  }

  // --- 2. Rebuild Signal Watchtower ---
  {
    const outPath = path.join(MODELS_DIR, 'terrain_watchtower.glb');
    const res = buildSignalWatchtower(outPath);
    const [mn, mx] = [res.min, res.max];
    const fp = footprints.get('terrain_watchtower');
    if (mn[0] < fp.x0 - 0.005 || mx[0] > fp.x1 + 0.005 || mn[2] < fp.z0 - 0.005 || mx[2] > fp.z1 + 0.005 || mn[1] < fp.minY - 0.005 || mx[1] > fp.maxY + 0.005) {
      throw new Error(`terrain_watchtower exceeded OBB! min=${mn.map(v=>v.toFixed(3))} max=${mx.map(v=>v.toFixed(3))} vs fp=${JSON.stringify(fp)}`);
    }
    totalProcessed++;
    console.log(
      `REBUILT ${'terrain_watchtower'.padEnd(34)} | ${String(res.tris).padStart(5)} tris | ` +
      `X:[${mn[0].toFixed(2)},${mx[0].toFixed(2)}] Y:[${mn[1].toFixed(2)},${mx[1].toFixed(2)}] Z:[${mn[2].toFixed(2)},${mx[2].toFixed(2)}] | OBB_OK`
    );
  }

  // --- 3. Recolor all legacy buildings & city walls ---
  const jobs = [
    ...VILLAGE_SLATE_BUILDINGS.map((name) => [name, 'village_slate']),
    ...CITY_WALL_ASSETS.map((name) => [name, 'city_wall']),
    ...VALFOIX_SLATE_BUILDINGS.map((name) => [name, 'valfoix_slate']),
    ...VALFOIX_TERRACOTTA_BUILDINGS.map((name) => [name, 'valfoix_terracotta']),
  ];

  for (const [name, mode] of jobs) {
    const filePath = path.join(MODELS_DIR, `${name}.glb`);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing model file: ${filePath}`);
    }
    const doc = readFullGlb(filePath, dracoMod);

    // Snapshot original bounds before recoloring to verify 0.000m geometry drift
    const origMin = [Infinity, Infinity, Infinity];
    const origMax = [-Infinity, -Infinity, -Infinity];
    const meshOffset = new Map();
    for (const n of doc.nodes) if (n.mesh !== undefined) meshOffset.set(n.mesh, n.translation || [0, 0, 0]);
    for (let mi = 0; mi < doc.meshes.length; mi++) {
      const [tx, ty, tz] = meshOffset.get(mi) || [0, 0, 0];
      for (const pr of doc.meshes[mi].prims) {
        for (let i = 0; i < pr.pos.length; i += 3) {
          const wx = pr.pos[i] + tx, wy = pr.pos[i + 1] + ty, wz = pr.pos[i + 2] + tz;
          if (wx < origMin[0]) origMin[0] = wx; if (wx > origMax[0]) origMax[0] = wx;
          if (wy < origMin[1]) origMin[1] = wy; if (wy > origMax[1]) origMax[1] = wy;
          if (wz < origMin[2]) origMin[2] = wz; if (wz > origMax[2]) origMax[2] = wz;
        }
      }
    }

    const stats = restyleBuildingDoc(doc, name, mode);
    const res = writeFullGlb(doc, filePath);

    // Verify exact geometry & node integrity
    for (let a = 0; a < 3; a++) {
      if (Math.abs(res.min[a] - origMin[a]) > 1e-4 || Math.abs(res.max[a] - origMax[a]) > 1e-4) {
        throw new Error(`Bounds drifted on ${name}!`);
      }
    }
    if (name === 'terrain_watermill') {
      const rotor = doc.nodes.find((n) => n.name === 'Waterwheel_Rotor');
      if (!rotor || !rotor.translation) throw new Error('Waterwheel_Rotor node or transform lost!');
    }

    totalProcessed++;
    const [mn, mx] = [res.min, res.max];
    console.log(
      `RESTYLED ${name.padEnd(33)} | ${mode.padEnd(18)} | ${String(res.tris).padStart(5)} tris | ` +
      `roofV=${String(stats.roofCount).padStart(5)} wallV=${String(stats.wallTonedCount).padStart(5)} | ` +
      `X:[${mn[0].toFixed(2)},${mx[0].toFixed(2)}] Y:[${mn[1].toFixed(2)},${mx[1].toFixed(2)}] Z:[${mn[2].toFixed(2)},${mx[2].toFixed(2)}]`
    );
  }

  console.log(`\nALL_OK: ${totalProcessed} Pyrenean architectural assets rebuilt/restyled with 0 errors and verified bounds.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
