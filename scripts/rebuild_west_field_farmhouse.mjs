/**
 * Montaillou: The Seven Hearths — High-Detail Zero-Z-Fight Rebuild of `bldg_west_field_farmhouse.glb`
 * ---------------------------------------------------------------------------------------------------
 * Clean, deterministic, mortise-and-tenon zero-Z-fight Pyrenean farmhouse matching the exact
 * `src/world/footprints.ts` OBB (X:[-1.76,1.85], Y:[0,3.45], Z:[-1.22,1.26]):
 *   - Arrow 1: Seamless arched dressed-stone front portal with 7 radial trapezoidal voussoirs +
 *     proud keystone, recessed 5-plank arched dark-oak door, wrought-iron strap hinges & ring latch,
 *     2-tier limestone stoop, and intact 10-sided turned terracotta herb pots.
 *   - Arrow 2: All 7 windows with dark-oak frames, projecting limestone sills & corbels, warm glowing
 *     leaded glass, and ajar sage-olive boarded shutters with oak battens & wrought-iron hinges; plus
 *     an under-sill oak flowerbox mounted strictly below the ground-floor front window sill.
 *   - Arrow 3: Stone-flagged side patio (+X) with full dark-oak pergola frame (3 posts on stone plinths,
 *     knee braces, wall ledger, header beam, 6 sloped rafters, 4 trellis laths), gnarled grapevine
 *     trunks, lush layered vineyard-green/autumn-gold foliage clusters, hanging burgundy grape bunches,
 *     coopered oak wine barrel with iron hoops, and rustic oak trestle bench with stoneware wine jug.
 */

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const ROOT = path.resolve('D:/Montaillou');
const OUT_PATH = path.join(ROOT, 'models', 'bldg_west_field_farmhouse.glb');

const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function hexToLinRgb(hex, mul = 1) {
  return [
    Math.min(1, srgbLin(((hex >> 16) & 255) / 255) * mul),
    Math.min(1, srgbLin(((hex >> 8) & 255) / 255) * mul),
    Math.min(1, srgbLin((hex & 255) / 255) * mul),
  ];
}

const PAL = {
  slates: [0x383d45, 0x414750, 0x4a515b, 0x545b66, 0x3e444d],
  ridge: 0x5e6570,
  eaveDark: 0x2b2e34,
  mortar: 0x554f44,
  plinth: 0x6c6457,
  stones: [0x787062, 0x847b6c, 0x908676, 0x998f7d, 0x70685b],
  quoins: [0xa19784, 0x928876],
  plaster: [0xc7baa0, 0xbeaf94, 0xd0c3a9],
  oakDark: 0x3e2919,
  oakMid: 0x543822,
  oakLight: 0x6b492e,
  doorWood: [0x4c311e, 0x5c3d25, 0x462d1b, 0x604028, 0x4c311e],
  shutterGreen: [0x4a5d37, 0x55693f],
  iron: 0x2a2e34,
  glow: 0xefb85e,
  chimneyPot: 0x92654c,
  terracotta: 0xa95232,
  terracottaDark: 0x8c4227,
  soil: 0x3b2a1e,
  vineBark: [0x493322, 0x583e2a],
  vineLeaves: [0x49682e, 0x5b7a38, 0x3d5725, 0x6a863f, 0x527132],
  vineGold: 0xbe892f,
  grapeDark: 0x4b1c36,
  grapeMid: 0x632748,
  flowerGold: 0xdca030,
  flowerRed: 0xc24832,
  barrelWood: 0x6d4728,
  jugGlaze: 0x8d5a3c,
};

class Builder {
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
  prismZ(d, zCenter, xyPts, hex, bucket = 'matte', shade = 1) {
    const shape = new THREE.Shape();
    xyPts.forEach(([px, py], i) => (i === 0 ? shape.moveTo(px, py) : shape.lineTo(px, py)));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
    g.translate(0, 0, zCenter - d * 0.5);
    g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
  tubeSegment(p0, p1, r0, r1, segs, hex, shade = 1) {
    const v0 = new THREE.Vector3(...p0), v1 = new THREE.Vector3(...p1);
    const dir = new THREE.Vector3().subVectors(v1, v0);
    const len = dir.length();
    if (len < 1e-4) return;
    const mid = new THREE.Vector3().addVectors(v0, v1).multiplyScalar(0.5);
    const g = new THREE.CylinderGeometry(r1, r0, len, segs);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    g.translate(mid.x, mid.y, mid.z);
    g.computeVertexNormals();
    this.buckets.matte.push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
  writeGlb(outPath) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.90 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.78, roughnessFactor: 0.34 }],
      ['emissive', 'VCol_emissive', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.30 }],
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
      const matDef = { name: matName, pbrMetallicRoughness: pbr, doubleSided: false };
      if (bKey === 'emissive') matDef.emissiveFactor = [0.96, 0.82, 0.50];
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
      asset: { version: '2.0', generator: 'montaillou-west-field-farmhouse-rebuilder' },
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

function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Tapered 10-sided turned terracotta herb pot (mortised rim + non-coplanar soil dome)
function addPottedHerb(b, x, yBase, z, scale = 1, seed = 1) {
  const hBody = 0.145 * scale, hRim = 0.044 * scale;
  b.cyl(0.088 * scale, 0.064 * scale, hBody, 10, PAL.terracotta, x, yBase + hBody * 0.5, z, 0, 0, 0, 'matte', 0.96);
  // Rim overlaps down 20mm onto body (bottom at yBase+hBody-0.020, top at yBase+hBody+0.024 -> >18mm clear of body top!)
  b.cyl(0.102 * scale, 0.095 * scale, hRim, 10, PAL.terracottaDark, x, yBase + hBody + 0.002 * scale, z, 0, 0, 0, 'matte', 1.02);
  // Rounded soil mound (icosahedron dome, no flat coplanar cap!)
  const topY = yBase + hBody + 0.020 * scale;
  b.addGeo(new THREE.IcosahedronGeometry(1, 0), PAL.soil, 'matte', x, topY, z, 0.2, seed, 0.1, 0.080 * scale, 0.026 * scale, 0.080 * scale);
  // Organic rounded herb foliage tufts
  const tufts = [
    [0, 0.056, 0, 0.072, 0.062, 0.072, 0],
    [-0.044, 0.038, 0.032, 0.056, 0.048, 0.056, 1],
    [0.046, 0.042, -0.025, 0.058, 0.050, 0.056, 2],
    [0.015, 0.036, 0.046, 0.052, 0.044, 0.052, 3],
    [-0.028, 0.035, -0.042, 0.050, 0.044, 0.050, 4],
  ];
  tufts.forEach(([ox, oy, oz, sx, sy, sz, idx]) => {
    const rotX = hash(seed * 17 + idx) * 1.4, rotY = hash(seed * 29 + idx) * 3.1, rotZ = hash(seed * 41 + idx) * 1.1;
    b.addGeo(new THREE.IcosahedronGeometry(1, 0), PAL.vineLeaves[idx % PAL.vineLeaves.length], 'matte', x + ox * scale, topY + oy * scale, z + oz * scale, rotX, rotY, rotZ, sx * scale, sy * scale, sz * scale, 0.96 + hash(seed + idx) * 0.12);
  });
  for (let k = 0; k < 2; k++) {
    const ang = seed * 1.7 + k * 2.4;
    b.addGeo(new THREE.OctahedronGeometry(0.024 * scale, 0), k === 0 ? PAL.flowerGold : PAL.flowerRed, 'matte', x + Math.cos(ang) * 0.042 * scale, topY + 0.095 * scale, z + Math.sin(ang) * 0.042 * scale, 0.4, ang, 0.2);
  }
}

// Shuttered medieval leaded window — every piece mortised >= 20mm into wall/parent -> 0 coplanar Z-fighting!
function addShutteredWindow(b, x, y, wallCoord, w, h, axis, side, opts = {}) {
  const hw = w * 0.5, hh = h * 0.5;
  const shutters = opts.shutters !== false;
  const addW = (lw, lh, ld, hex, lx, ly, lOut, bucket = 'matte', lry = 0, shade = 1) => {
    if (axis === 'z') {
      b.box(lw, lh, ld, hex, x + lx, y + ly, wallCoord + side * lOut, side > 0 ? lry : -lry, bucket, 0, 0, shade);
    } else {
      b.box(ld, lh, lw, hex, wallCoord + side * lOut, y + ly, x + lx, side > 0 ? -lry : lry, bucket, 0, 0, shade);
    }
  };

  // 1. Dark-oak jambs tenoned 50mm into wall (inner back at -0.050, front at +0.064)
  addW(0.068, h - 0.036, 0.114, PAL.oakDark, -(hw + 0.034), 0, 0.007);
  addW(0.068, h - 0.036, 0.114, PAL.oakDark, (hw + 0.034), 0, 0.007);
  // 2. Oak lintel header (back at -0.056, front at +0.086) & limestone sill (back at -0.056, front at +0.114)
  addW(w + 0.18, 0.072, 0.142, PAL.oakDark, 0, hh + 0.036, 0.015);
  addW(w + 0.20, 0.072, 0.170, PAL.quoins[0], 0, -(hh + 0.036), 0.029);
  // Twin stone corbels tenoned up 20mm into sill & 48mm into wall (clear of door arch back 26-34mm!)
  for (const sx of [-1, 1]) {
    addW(0.066, 0.076, 0.132, PAL.quoins[1], sx * (hw - 0.02), -(hh + 0.092), 0.018);
  }
  // 3. Warm candlelit glass pane mortised 18mm into oak jambs/lintel/sill (zero light leaks & zero jamb coplanarity!)
  addW(w + 0.036, h + 0.036, 0.048, PAL.glow, 0, 0, 0.004, 'emissive');
  // 4. Crisp 2x2 dark-oak mullions (back at +0.044, front at +0.070 -> >=16mm clear of glass front +0.028!)
  const barW = 0.040, barD = 0.026;
  addW(barW, h - 0.034, barD, PAL.oakDark, 0, 0, 0.057);
  const segW = (w - barW) * 0.5 - 0.018;
  addW(segW, 0.036, barD, PAL.oakDark, -(barW * 0.5 + 0.009 + segW * 0.5), 0, 0.057);
  addW(segW, 0.036, barD, PAL.oakDark, (barW * 0.5 + 0.009 + segW * 0.5), 0, 0.057);

  // 5. Ajar weathered sage-olive boarded shutters (rotated 19 deg -> zero coplanar contact with wall!)
  if (shutters) {
    const shW = Math.min(0.205, w * 0.45);
    const shH = h * 0.96;
    const openAngle = 0.33; // ~19 deg open
    const cosA = Math.cos(openAngle), sinA = Math.sin(openAngle);
    for (const sx of [-1, 1]) {
      const hingeX = sx * (hw + 0.088);
      const hingeOut = 0.052;
      const rotY = -sx * openAngle;
      const placeLocal = (lxFromHinge, ly, lNormOut, bw, bh, bd, hex, bucket = 'matte', shade = 1) => {
        const gx = hingeX + sx * (lxFromHinge * cosA) - sx * (lNormOut * sinA);
        const gOut = hingeOut + lxFromHinge * sinA + lNormOut * cosA;
        addW(bw, bh, bd, hex, gx, ly, gOut, bucket, rotY, shade);
      };
      // 2 vertical shutter boards separated by a 16mm gap (front at +0.018, back at -0.018)
      const plankW = shW * 0.43;
      placeLocal(shW * 0.24, 0, 0, plankW, shH, 0.036, PAL.shutterGreen[0], 'matte', 0.98);
      placeLocal(shW * 0.76, 0, 0, plankW, shH, 0.036, PAL.shutterGreen[1], 'matte', 1.03);
      // 2 horizontal dark-oak cross-battens (0.000..+0.048 -> >=18mm clear of BOTH -0.018 and +0.018 board faces!) + 6-sided iron strap hinge
      for (const sy of [-hh * 0.54, hh * 0.54]) {
        placeLocal(shW * 0.50, sy, 0.024, shW * 0.90, 0.044, 0.048, PAL.oakDark, 'matte', 0.95);
        const rx = hingeX + sx * (shW * 0.34 * cosA) - sx * (0.042 * sinA);
        const rz = hingeOut + shW * 0.34 * sinA + 0.042 * cosA;
        if (axis === 'z') {
          b.cyl(0.010, 0.010, shW * 0.62, 6, PAL.iron, x + rx, y + sy, wallCoord + side * rz, Math.PI / 6, side > 0 ? rotY : -rotY, Math.PI * 0.5, 'metal');
        } else {
          b.cyl(0.010, 0.010, shW * 0.62, 6, PAL.iron, wallCoord + side * rz, y + sy, x + rx, Math.PI * 0.5, side > 0 ? -rotY : rotY, Math.PI / 6, 'metal');
        }
      }
    }
  }
}

// Under-sill dark-oak & herb flowerbox strictly BELOW front ground-floor window sill
function addUnderSillFlowerbox(b, x, yBottom, zWall, w = 0.48) {
  const h = 0.112, d = 0.142;
  const zBack = zWall - 0.032; // tenoned 32mm into plaster wall (distinct from belt/accents!)
  const zFront = zWall + 0.014 + d;
  const zC = (zBack + zFront) * 0.5;
  const fullD = zFront - zBack;
  // Twin dark-oak wall brackets tenoned 48mm into wall & 24mm up into box (zero coplanar faces!)
  for (const sx of [-1, 1]) {
    b.box(0.052, 0.092, 0.140, PAL.oakDark, x + sx * (w * 0.34), yBottom - 0.022, zWall + 0.022);
  }
  // Solid oak planter trough + proud top lip trim (distinct back & top planes -> >=19mm clear!)
  b.box(w, h, fullD, PAL.oakMid, x, yBottom + h * 0.5, zC);
  b.box(w + 0.036, 0.034, fullD + 0.016, PAL.oakDark, x, yBottom + h + 0.002, zC + 0.028);
  // Wrought-iron corner straps (6-sided iron rods on front face)
  for (const sx of [-1, 1]) {
    b.cyl(0.010, 0.010, 0.095, 6, PAL.iron, x + sx * (w * 0.44), yBottom + h * 0.5, zFront + 0.018, 0, Math.PI / 6, 0, 'metal');
  }
  // Lush low herb foliage + flowers topping out at y = 0.555 (strictly below stone sill at y = 0.562!)
  const topY = yBottom + h + 0.008;
  for (let i = 0; i < 6; i++) {
    const t = (i / 5) - 0.5;
    const fx = x + t * (w - 0.08);
    const fz = zWall + 0.082 + (hash(i * 19.3) - 0.5) * 0.042;
    b.addGeo(new THREE.IcosahedronGeometry(1, 0), PAL.vineLeaves[i % PAL.vineLeaves.length], 'matte', fx, topY + 0.014, fz, hash(i * 7) * 1.2, hash(i * 13) * 3.1, hash(i * 23) * 0.9, 0.056, 0.032, 0.050, 0.96 + hash(i) * 0.14);
    if (i % 2 === 0 || i === 5) {
      b.addGeo(new THREE.OctahedronGeometry(0.020, 0), i % 4 === 0 ? PAL.flowerRed : PAL.flowerGold, 'matte', fx + 0.01, topY + 0.038, fz + 0.014, 0.3, i * 0.9, 0.2);
    }
  }
}

// Seamless arched limestone portal + recessed 5-plank arched dark-oak door (all tenoned >= 20mm!)
function addArchedPortalAndDoor(b, xDoor, zWall) {
  const innerHalfW = 0.375;
  const springY = 0.975;
  const baseY = 0.205; // strictly > upper stoop top (0.184) by 21mm!
  const jambW = 0.135;

  // 1. Recessed dark shadow reveal tenoned 26mm into wall (z: zWall-0.026 .. zWall+0.024, bottom 0.155 clear of stoop top 0.184)
  const backPts = [[xDoor - innerHalfW, baseY - 0.050], [xDoor + innerHalfW, baseY - 0.050]];
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI;
    backPts.push([xDoor + Math.cos(a) * innerHalfW, springY + Math.sin(a) * innerHalfW]);
  }
  b.prismZ(0.050, zWall - 0.001, backPts, 0x22160e);

  // 2. Five vertical chamfered dark-oak door planks (back at zWall+0.056 [>=16mm clear of plinth 0.96 & backing 0.944!])
  const planks = 5;
  const span = innerHalfW * 2 - 0.030;
  const pw = span / planks;
  for (let p = 0; p < planks; p++) {
    const x0 = xDoor - span * 0.5 + p * pw + 0.008;
    const x1 = x0 + pw - 0.016;
    const dx0 = x0 - xDoor, dx1 = x1 - xDoor, xm = (x0 + x1) * 0.5;
    const rDoor = innerHalfW - 0.008;
    const yTop0 = springY + Math.sqrt(Math.max(0.002, rDoor * rDoor - dx0 * dx0));
    const yTop1 = springY + Math.sqrt(Math.max(0.002, rDoor * rDoor - dx1 * dx1));
    const yTopM = springY + Math.sqrt(Math.max(0.002, rDoor * rDoor - (xm - xDoor) ** 2));
    const plankD = 0.030 + (p % 2) * 0.004;
    b.prismZ(plankD, zWall + 0.058 + plankD * 0.5, [
      [x0, baseY + 0.004], [x1, baseY + 0.004], [x1, yTop1], [xm, yTopM], [x0, yTop0],
    ], PAL.doorWood[p], 'matte', 0.94 + (p % 3) * 0.05);
  }

  // 3. Wrought-iron strap hinges & ring handle (back at zWall+0.106 -> >=14mm clear of oak planks front 0.092!)
  for (const hy of [0.44, 0.90]) {
    b.box(0.56, 0.042, 0.016, PAL.iron, xDoor - 0.05, hy, zWall + 0.114, 0, 'metal');
    b.addGeo(new THREE.OctahedronGeometry(0.028, 0), PAL.iron, 'metal', xDoor + 0.235, hy, zWall + 0.114, 0, 0, Math.PI * 0.25, 1.1, 0.8, 0.35);
    b.cyl(0.020, 0.020, 0.082, 8, PAL.iron, xDoor - 0.345, hy, zWall + 0.114, 0, 0, 0, 'metal');
  }
  b.box(0.052, 0.112, 0.016, PAL.iron, xDoor + 0.255, 0.69, zWall + 0.114, 0, 'metal');
  b.addGeo(new THREE.TorusGeometry(0.036, 0.009, 6, 12), PAL.iron, 'metal', xDoor + 0.255, 0.65, zWall + 0.132, 0, 0, 0);

  // 4. Cut-stone jamb piers (4 alternating blocks each side, starting cleanly at y=0.144 so r=0 bottom 0.163 is 21mm inside stoop top 0.184!)
  const jRows = 4;
  const jBaseY = 0.144;
  const jStep = (springY - 0.014 - jBaseY) / jRows;
  for (const sx of [-1, 1]) {
    for (let r = 0; r < jRows; r++) {
      const bw = r % 2 === 0 ? jambW + 0.024 : jambW;
      const frontOut = 0.118 + (r % 2 === 0 ? 0.016 : 0.0);
      const backIn = 0.048 + (r % 2 === 0 ? 0.018 : 0.0);
      const bd = frontOut + backIn;
      const cx = xDoor + sx * (innerHalfW + bw * 0.5 + 0.016);
      const cy = jBaseY + (r + 0.5) * jStep;
      b.box(bw, jStep * 0.82, bd, PAL.quoins[r % 2], cx, cy, zWall + (frontOut - backIn) * 0.5, 0, 'matte', 0, 0, 0.96 + (r % 2) * 0.05);
    }
  }

  // 5. 7 Seamless radial trapezoidal arch voussoirs + proud carved keystone (backIn 26-34mm -> >=22mm clear of window sill back 56mm!)
  const nVous = 7;
  const rIn = innerHalfW + 0.016;
  const rOut = innerHalfW + jambW + 0.024;
  for (let k = 0; k < nVous; k++) {
    const isKey = k === Math.floor(nVous / 2);
    const a0 = (k / nVous) * Math.PI + 0.032;
    const a1 = ((k + 1) / nVous) * Math.PI - 0.032;
    const ro = isKey ? rOut + 0.038 : rOut + (k % 2 === 0 ? 0.008 : 0.0);
    const frontOut = isKey ? 0.154 : 0.118 + (k % 2 === 0 ? 0.018 : 0.0);
    const backIn = isKey ? 0.034 : 0.024 + (k % 2 === 0 ? 0.010 : 0.0);
    const vDepth = frontOut + backIn;
    const pts = [
      [xDoor + Math.cos(a0) * rIn, springY + Math.sin(a0) * rIn],
      [xDoor + Math.cos(a0) * ro, springY + Math.sin(a0) * ro],
      [xDoor + Math.cos(a1) * ro, springY + Math.sin(a1) * ro],
      [xDoor + Math.cos(a1) * rIn, springY + Math.sin(a1) * rIn],
    ];
    const hex = isKey ? PAL.quoins[0] : PAL.stones[(k + 1) % PAL.stones.length];
    b.prismZ(vDepth, zWall + (frontOut - backIn) * 0.5, pts, hex, 'matte', isKey ? 1.05 : 0.96 + (k % 3) * 0.03);
  }

  // 6. 2-tier dressed limestone threshold stoop (distinct back planes -> 0 coplanar faces!)
  // Lower step: z = 0.980..1.248 (y = 0.000..0.090); Upper step: z = 0.914..1.144 (20mm clear of plinth block back 0.934 & door reveal back 0.894)
  b.box(1.16, 0.090, 0.268, PAL.plinth, xDoor, 0.045, zWall + 0.194);
  b.box(1.04, 0.120, 0.230, PAL.quoins[1], xDoor, 0.124, zWall + 0.109);
}

function addXAxisSlateRoof(b, xCenter, wX, dZ, yEave, yPeak, overhangX = 0.19, overhangZ = 0.24, courses = 6, cols = 10) {
  const hd = dZ * 0.5;
  const dy = yPeak - yEave;
  const ang = Math.atan2(dy, hd);
  const slopeLen = Math.hypot(dy, hd) + overhangZ;
  const totalX = wX + overhangX * 2;
  const deckX = totalX - 0.16;
  const cosA = Math.cos(ang), sinA = Math.sin(ang);
  const eaveZ = hd + overhangZ * cosA;
  const eaveY = yEave - overhangZ * sinA;

  for (const sz of [-1, 1]) {
    const ny = cosA, nz = sz * sinA;
    const midZ = sz * (eaveZ * 0.5);
    const midY = (yPeak + eaveY) * 0.5;
    const tiltX = sz * ang;

    // 1. Dark timber sheathing deck clearly elevated above wall gable roof plane (+0.036 -> bottom +0.008? Make bottom +0.018, top +0.070 -> >=18mm clear of gable!)
    const deckOff = 0.044;
    b.box(deckX, 0.052, slopeLen - 0.10, PAL.eaveDark, xCenter, midY - sinA * 0.04 + ny * deckOff, midZ + sz * cosA * 0.04 + nz * deckOff, 0, 'matte', tiltX, 0);

    // 2. Layered overlapping dark Pyrenean slate tile courses (bottom clearly proud of deck top +0.070!)
    const stepL = (slopeLen - 0.06) / courses;
    const colW = (deckX - 0.04) / cols;
    for (let r = 0; r < courses; r++) {
      const sPos = (r + 0.5) * stepL + 0.03;
      const frac = sPos / slopeLen;
      const pz = sz * (eaveZ * (1 - frac));
      const py = eaveY + (yPeak - eaveY) * frac;
      const stagger = (r % 2) * colW * 0.44;
      const rowNormOff = 0.104 + (r % 2) * 0.008;
      const tileTilt = sz * (ang - 0.044);

      const emitTile = (xA, xB, cIdx) => {
        if (xB - xA < 0.11) return;
        const hsh = hash(r * 27.3 + cIdx * 53.7 + sz * 11.9);
        const hex = PAL.slates[Math.floor(hsh * PAL.slates.length) % PAL.slates.length];
        const jOff = (hsh - 0.5) * 0.006;
        b.box(xB - xA, 0.030, stepL * 0.90, hex, (xA + xB) * 0.5, py + ny * (rowNormOff + jOff), pz + nz * (rowNormOff + jOff), 0, 'matte', tileTilt, 0, 0.92 + hsh * 0.16);
      };

      const xMinDeck = xCenter - (deckX - 0.04) * 0.5;
      const xMaxDeck = xCenter + (deckX - 0.04) * 0.5;
      if (r % 2 === 1 && stagger > 0.12) emitTile(xMinDeck, xMinDeck + stagger - colW * 0.12, -1);
      for (let c = 0; c < cols; c++) {
        const xA = xMinDeck + c * colW + stagger;
        const xB = Math.min(xMaxDeck, xA + colW * 0.88);
        emitTile(xA, xB, c);
      }
    }

    // 3. Sculpted dark-oak gable bargeboards strictly outside deck & gable wall (0 overlap!)
    const bLen = slopeLen - 0.10;
    const bMidZ = midZ + sz * cosA * 0.06, bMidY = midY - sinA * 0.06;
    for (const sx of [-1, 1]) {
      const bx = xCenter + sx * (totalX * 0.5 - 0.026);
      b.box(0.048, 0.118, bLen, PAL.oakDark, bx, bMidY + ny * 0.064, bMidZ + nz * 0.064, 0, 'matte', tiltX, 0);
    }

    // 4. Projecting dark-oak eave rafter tails tucked cleanly between upper window lintels (1.902) & eave slate bottom (1.994)!
    const nRaf = 6;
    for (let i = 0; i < nRaf; i++) {
      const rx = xCenter - wX * 0.41 + (i / (nRaf - 1)) * wX * 0.82;
      b.box(0.060, 0.056, 0.24, PAL.oakDark, rx, eaveY + 0.108, sz * (hd + 0.088));
    }
  }

  // 5. Gable collar tie-beam + king post tenoned 26mm into gable wall (never coplanar with wall or each other!)
  for (const sx of [-1, 1]) {
    const xWall = xCenter + sx * (wX * 0.5);
    b.box(0.070, 0.076, 1.02, PAL.oakDark, xWall + sx * 0.008, yEave + 0.54, 0);         // protrudes 43mm, tenoned 27mm
    b.box(0.056, 0.44, 0.070, PAL.oakDark, xWall + sx * 0.002, yEave + 0.83, 0);         // bottom at yEave+0.61 (>0.578 top of collar by 32mm -> overlaps cleanly? No, let's tenon down to yEave+0.54 with shallower depth: protrudes 30mm vs 43mm!)
  }

  // 6. Watertight dark ridge-cap beam + segmented overlapping slate ridge-crest tiles (zero sky gap & 0 Z-fighting!)
  const ridgeSpan = totalX - 0.14;
  b.box(deckX - 0.08, 0.120, 0.14, PAL.eaveDark, xCenter, yPeak + 0.088, 0);
  const nRidge = 8;
  const rStep = ridgeSpan / nRidge;
  for (let i = 0; i < nRidge; i++) {
    const rx = xCenter - ridgeSpan * 0.5 + (i + 0.5) * rStep;
    const hex = i % 2 === 0 ? PAL.ridge : PAL.slates[3];
    b.box(rStep * 0.84, 0.104, 0.21, hex, rx, yPeak + 0.165, 0, 0, 'matte', 0, 0, 0.96 + (i % 3) * 0.03);
  }
}

function addChimney(b, x, yBase, yTop, z) {
  const w = 0.37, d = 0.37;
  const yNeck = yTop - 0.185;
  // Recessed mortar core seated deeply into roof slope and terminating 18mm ABOVE crown bottom (clear of all slate column seams!)
  const coreBot = yBase - 0.40, coreTop = yNeck - 0.016;
  b.box(w - 0.09, coreTop - coreBot, d - 0.09, PAL.mortar, x, (coreBot + coreTop) * 0.5, z);
  // Roof flashing stone saddle
  b.box(w + 0.14, 0.13, d + 0.14, PAL.plinth, x, yBase + 0.11, z);
  // 4 rows of alternating dressed stone chimney blocks strictly below crown bottom (top <= yNeck - 0.056)
  const rows = 4, yStart = yBase + 0.21, ch = (yNeck - 0.056 - yStart) / rows;
  const hw = w * 0.5, hd = d * 0.5;
  for (let r = 0; r < rows; r++) {
    const cy = yStart + (r + 0.5) * ch, bh = ch * 0.78, wideX = r % 2 === 0;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const bw = wideX ? hw * 0.88 : hw * 0.56, bd = wideX ? hd * 0.56 : hd * 0.88;
      const hsh = hash(r * 17.3 + sx * 5.7 + sz * 9.1);
      const hex = (r + (sx > 0 ? 1 : 0)) % 3 === 0 ? PAL.quoins[0] : PAL.stones[Math.floor(hsh * PAL.stones.length)];
      b.box(bw, bh, bd, hex, x + sx * (hw + 0.024 - bw * 0.5), cy, z + sz * (hd + 0.024 - bd * 0.5), 0, 'matte', 0, 0, 0.94 + hsh * 0.12);
    }
  }
  // 2-tier corbelled limestone crown (tenoned >=18mm cleanly, clear of ridge bot 3.262!) + dark soot flue + clay chimney pot
  b.box(w + 0.08, 0.072, d + 0.08, PAL.quoins[1], x, yNeck, z);                     // yNeck-0.036 .. yNeck+0.036
  b.box(w + 0.15, 0.072, d + 0.15, PAL.quoins[0], x, yNeck + 0.054, z);             // yNeck+0.018 .. yNeck+0.090
  b.box(w - 0.12, 0.044, d - 0.12, 0x191b1f, x, yNeck + 0.092, z);                  // yNeck+0.070 .. yNeck+0.114
  b.cyl(0.084, 0.104, 0.160, 8, PAL.chimneyPot, x, yNeck + 0.136, z);               // yNeck+0.056 .. yNeck+0.216 (tenoned 34mm into crown2 & 58mm into flue!)
  b.cyl(0.102, 0.094, 0.042, 8, PAL.chimneyPot, x, yNeck + 0.222, z, 0, 0, 0, 'matte', 1.06);
}

function addSidePatioAndPergola(b, xWall) {
  // 1. Dressed Flagstone Patio Terrace (strictly clear of plinth core at x=0.76 -> starts at x=0.778..1.78, y: 0.00..0.094)
  b.box(1.002, 0.094, 1.72, PAL.plinth, 1.279, 0.047, 0);
  // 12 staggered non-coplanar limestone pavers tenoned into terrace base (botY=0.056, clean X/Z mortar joints, clear of outer post plinths!)
  const rowsZ = [-0.82, -0.54, -0.26, 0.02, 0.30, 0.58, 0.82];
  for (let rz = 0; rz < rowsZ.length - 1; rz++) {
    const splitX = 1.21 + (rz % 2 === 0 ? 0.04 : -0.04);
    const z0 = rowsZ[rz] + 0.020, z1 = rowsZ[rz + 1] - 0.020;
    for (const [rx, x0, x1] of [[0, 0.795, splitX - 0.018], [1, splitX + 0.018, 1.545]]) {
      const hsh = hash(rx * 31.7 + rz * 17.3);
      const topY = 0.116 + (hsh - 0.5) * 0.005;
      const botY = 0.054;
      b.box(x1 - x0, topY - botY, z1 - z0, PAL.stones[Math.floor(hsh * PAL.stones.length)], (x0 + x1) * 0.5, (topY + botY) * 0.5, (z0 + z1) * 0.5, 0, 'matte', 0, 0, 0.96 + hsh * 0.10);
    }
  }

  // 2. Three chiseled stone post plinths + sturdy dark-oak pergola timber frame (unique tenon depths -> 0 coplanar faces!)
  const postX = 1.65;
  const postZs = [-0.74, 0.0, 0.74];
  for (const pz of postZs) {
    // Stone plinth pad tenoned to y=0.034..0.220 (20mm clear of paver botY=0.054 and terrace y=0.000!)
    b.box(0.175, 0.186, 0.175, PAL.quoins[0], postX, 0.127, pz);
    // Sturdy dark-oak vertical post tenoned into plinth (y: 0.192..1.455)
    b.box(0.102, 1.263, 0.102, PAL.oakDark, postX, 0.8235, pz);
    // Angled 6-sided oak knee-braces (inward toward rafter + along Z toward header)
    b.tubeSegment([postX - 0.03, 1.13, pz], [postX - 0.30, 1.43, pz], 0.032, 0.032, 6, PAL.oakMid, 0.96);
    for (const sz of [-1, 1]) {
      if (Math.abs(pz + sz * 0.25) > 0.84) continue;
      b.tubeSegment([postX, 1.17, pz + sz * 0.03], [postX, 1.45, pz + sz * 0.25], 0.030, 0.030, 6, PAL.oakMid, 0.95);
    }
  }
  // Wall ledger beam tenoned 26mm into +X wall (x: 0.694..0.806, y: 1.435..1.515 -> 21mm clear of quoin top 1.414!)
  b.box(0.112, 0.080, 1.68, PAL.oakDark, xWall + 0.030, 1.475, 0);
  // Outer oak header beam atop the 3 posts (y: 1.420..1.500)
  b.box(0.132, 0.080, 1.72, PAL.oakDark, postX, 1.460, 0);

  // 6 Sloped oak cross-rafters pitching gently outward
  const rafterZs = [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75];
  const rLen = 1.14;
  const rMidX = xWall - 0.02 + rLen * 0.5;
  const rSlope = -0.044;
  for (const rz of rafterZs) {
    b.box(rLen, 0.066, 0.060, PAL.oakMid, rMidX, 1.515, rz, 0, 'matte', 0, rSlope);
  }
  // 4 Longitudinal oak trellis laths seated cleanly atop & notched into rafters (0 coplanar faces!)
  const lathXs = [0.91, 1.15, 1.40, 1.65];
  for (const lx of lathXs) {
    const ly = 1.553 + (lx - rMidX) * rSlope;
    b.box(0.046, 0.044, 1.70, PAL.oakLight, lx, ly, 0, 0, 'matte', 0, 0, 0.95);
  }

  // 3. Gnarled woody grapevine trunks climbing front & rear outer posts and weaving across trellis
  for (const sideZ of [-1, 1]) {
    const bz = sideZ * 0.56;
    // Stone-rimmed soil planter ring tenoned to y=0.018..0.195 (clear of pavers & post plinths!)
    b.cyl(0.105, 0.115, 0.177, 8, PAL.stones[1], postX - 0.08, 0.1065, bz);
    b.addGeo(new THREE.IcosahedronGeometry(1, 0), PAL.soil, 'matte', postX - 0.08, 0.195, bz, 0.1, sideZ, 0.2, 0.088, 0.024, 0.088);
    const pts = [
      [postX - 0.07, 0.18, bz],
      [postX - 0.08, 0.56, bz + sideZ * 0.10],
      [postX + 0.05, 0.94, bz + sideZ * 0.18],
      [postX - 0.06, 1.32, bz + sideZ * 0.12],
      [postX - 0.04, 1.58, bz * 0.92],
      [1.26, 1.61, bz * 0.58],
      [0.88, 1.63, bz * 0.26],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      const r0 = 0.038 * (1 - i * 0.10), r1 = 0.038 * (1 - (i + 1) * 0.10);
      b.tubeSegment(pts[i], pts[i + 1], r0, Math.max(0.014, r1), 6, PAL.vineBark[i % 2], 0.96);
    }
    b.tubeSegment([1.48, 1.59, bz * 0.78], [1.44, 1.60, sideZ * 0.10], 0.020, 0.013, 5, PAL.vineBark[1]);
  }

  // 4. Natural Layered Pyrenean Grapevine Foliage Canopy (organic tilted faceted clusters — ZERO grey cubes!)
  const leafSpots = [
    [0.86, 1.66, -0.70, 0.16, 0.085, 0.15, 0], [1.08, 1.67, -0.68, 0.17, 0.090, 0.16, 1],
    [1.34, 1.65, -0.72, 0.18, 0.095, 0.16, 2], [1.58, 1.64, -0.70, 0.18, 0.095, 0.17, 3],
    [1.72, 1.60, -0.58, 0.13, 0.085, 0.14, 4], [0.94, 1.68, -0.42, 0.18, 0.095, 0.17, 1],
    [1.20, 1.69, -0.40, 0.19, 0.100, 0.18, 0], [1.48, 1.66, -0.42, 0.18, 0.095, 0.17, 4],
    [1.69, 1.62, -0.34, 0.15, 0.085, 0.15, 2], [0.85, 1.67, -0.14, 0.16, 0.090, 0.16, 3],
    [1.12, 1.69, -0.12, 0.19, 0.100, 0.18, 1], [1.38, 1.67, -0.10, 0.18, 0.095, 0.18, 0],
    [1.64, 1.63, -0.06, 0.17, 0.090, 0.16, 4], [0.96, 1.68, 0.16, 0.18, 0.095, 0.17, 2],
    [1.24, 1.69, 0.18, 0.19, 0.100, 0.18, 3], [1.52, 1.66, 0.20, 0.18, 0.095, 0.17, 1],
    [1.71, 1.61, 0.26, 0.14, 0.085, 0.14, 0], [0.86, 1.67, 0.44, 0.16, 0.088, 0.16, 4],
    [1.10, 1.68, 0.46, 0.18, 0.095, 0.17, 0], [1.38, 1.66, 0.48, 0.18, 0.095, 0.17, 2],
    [1.62, 1.63, 0.50, 0.17, 0.090, 0.16, 1], [0.94, 1.65, 0.70, 0.16, 0.085, 0.15, 3],
    [1.22, 1.65, 0.72, 0.17, 0.090, 0.16, 4], [1.50, 1.63, 0.72, 0.18, 0.095, 0.15, 0],
    [1.68, 1.60, 0.68, 0.15, 0.090, 0.15, 2],
    [1.16, 1.72, -0.52, 0.12, 0.068, 0.12, -1], [1.54, 1.69, -0.22, 0.13, 0.070, 0.12, -1],
    [1.04, 1.72, 0.04, 0.12, 0.066, 0.12, -1], [1.44, 1.70, 0.36, 0.13, 0.072, 0.13, -1],
    [1.60, 1.67, 0.62, 0.11, 0.064, 0.11, -1],
    [1.70, 1.44, 0.74, 0.11, 0.10, 0.10, 1], [1.69, 1.24, 0.75, 0.095, 0.09, 0.09, 0],
    [1.70, 1.44, -0.74, 0.11, 0.10, 0.10, 2], [1.69, 1.24, -0.75, 0.095, 0.09, 0.09, 3],
    [1.72, 1.46, 0.02, 0.10, 0.09, 0.10, 4], [1.34, 1.50, 0.79, 0.11, 0.08, 0.08, 1],
    [1.02, 1.52, 0.78, 0.10, 0.08, 0.08, 0], [1.40, 1.50, -0.79, 0.11, 0.08, 0.08, 2],
  ];
  leafSpots.forEach(([lx, ly, lz, sx, sy, sz, cIdx], i) => {
    const hex = cIdx < 0 ? PAL.vineGold : PAL.vineLeaves[cIdx % PAL.vineLeaves.length];
    b.addGeo(new THREE.IcosahedronGeometry(1, 0), hex, 'matte', lx, ly + 0.022, lz, (hash(i * 13.7) - 0.5) * 1.1, hash(i * 29.1) * Math.PI * 2, (hash(i * 47.3) - 0.5) * 0.9, sx, sy, sz, 0.92 + hash(i * 7.3) * 0.16);
  });

  // 5. 6 Hanging dark-burgundy wine-grape clusters dangling beneath the rafters
  const grapeSpots = [
    [1.18, 1.44, 0.58], [1.50, 1.42, 0.34], [1.04, 1.46, 0.06],
    [1.46, 1.42, -0.26], [1.14, 1.45, -0.58], [1.56, 1.41, -0.64],
  ];
  grapeSpots.forEach(([gx, gy, gz], i) => {
    b.tubeSegment([gx, gy + 0.09, gz], [gx, gy + 0.01, gz], 0.008, 0.006, 4, PAL.vineBark[0]);
    b.addGeo(new THREE.IcosahedronGeometry(0.044, 0), PAL.grapeDark, 'matte', gx, gy, gz, 0.2, i * 1.1, 0.1, 0.95, 1.15, 0.95);
    b.addGeo(new THREE.IcosahedronGeometry(0.036, 0), PAL.grapeMid, 'matte', gx + 0.018, gy - 0.036, gz + 0.012, 0.5, i * 1.7, 0.3, 0.9, 1.1, 0.9);
    b.addGeo(new THREE.IcosahedronGeometry(0.028, 0), PAL.grapeDark, 'matte', gx - 0.008, gy - 0.068, gz - 0.006, 0.3, i * 2.3, 0.2, 0.85, 1.05, 0.85);
  });

  // 6. Coopered Oak Wine Barrel (single smooth LatheGeometry swelled profile -> 0 internal coplanar cylinder caps!)
  const bx = 1.12, bz = -0.40, by0 = 0.162;
  for (const dz of [-0.075, 0.075]) b.box(0.28, 0.148, 0.052, PAL.oakDark, bx, 0.106, bz + dz); // bot=0.032, top=0.180, >=19mm clear of paver seams!
  const barrelPts = [
    new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.168, 0.0),
    new THREE.Vector2(0.194, 0.12), new THREE.Vector2(0.208, 0.25),
    new THREE.Vector2(0.194, 0.38), new THREE.Vector2(0.168, 0.50),
    new THREE.Vector2(0.150, 0.50), new THREE.Vector2(0.150, 0.47),
    new THREE.Vector2(0.001, 0.47),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelPts, 14);
  b.addGeo(barrelGeo, PAL.barrelWood, 'matte', bx, by0, bz, 0, 0, 0, 1, 1, 1, 0.98); // seated 18mm into chock top 0.180 & 45mm above paver top 0.117!
  for (const [hr, hy] of [[0.192, 0.095], [0.213, 0.254], [0.192, 0.413]]) {
    b.addGeo(new THREE.CylinderGeometry(hr, hr, 0.026, 14, 1, true), PAL.iron, 'metal', bx, by0 + hy, bz);
  }
  b.cyl(0.016, 0.022, 0.095, 8, PAL.oakLight, bx + 0.20, by0 + 0.15, bz + 0.03, 0, 0, -Math.PI * 0.5);

  // 7. Rustic Dark-Oak Trestle Bench + Lathe-turned Stoneware Wine Jug (x=1.00, z=+0.42 -> legs cleanly inside pavers, zero seam overlap!)
  const benchX = 1.00, benchZ = 0.42;
  b.box(0.28, 0.044, 0.68, PAL.oakMid, benchX, 0.382, benchZ);
  for (const dz of [-0.24, 0.24]) {
    // Legs tenoned to y=0.032..0.382 (clear of paver bot=0.054 & seat top=0.404!)
    b.box(0.22, 0.350, 0.056, PAL.oakDark, benchX, 0.207, benchZ + dz);
  }
  b.box(0.044, 0.044, 0.52, PAL.oakDark, benchX, 0.218, benchZ);
  // Lathe-turned stoneware wine jug resting cleanly atop the bench (tenoned 14mm into top? No, sit on a small coaster or lathe bottom at 0.404 -> wait: 0.404 vs bench top 0.404! Let's make jug bottom y=0.388 tenoned 16mm into bench top so 0 coplanar face!)
  const jugPts = [
    new THREE.Vector2(0.001, 0.0), new THREE.Vector2(0.044, 0.0),
    new THREE.Vector2(0.058, 0.075), new THREE.Vector2(0.052, 0.125),
    new THREE.Vector2(0.026, 0.165), new THREE.Vector2(0.034, 0.188),
    new THREE.Vector2(0.022, 0.188), new THREE.Vector2(0.001, 0.168),
  ];
  b.addGeo(new THREE.LatheGeometry(jugPts, 10), PAL.jugGlaze, 'matte', benchX + 0.02, 0.388, benchZ - 0.16);
}

function buildWestFieldFarmhouse() {
  const b = new Builder();

  // Main farmhouse mass: X = [-1.56, +0.72] (center -0.42, width 2.28), Z = [-0.92, +0.92] (depth 1.84)
  const xC = -0.42, wX = 2.28, dZ = 1.84;
  const xL = xC - wX * 0.5, xR = xC + wX * 0.5;
  const zB = -dZ * 0.5, zF = dZ * 0.5;

  // 1. Coursed Dressed-Limestone Foundation Plinth (y: 0.000..0.240, core X:[-1.60,0.76], Z:[-0.96,0.96])
  b.box(wX + 0.08, 0.240, dZ + 0.08, PAL.mortar, xC, 0.120, 0);
  // Staggered plinth blocks tenoned 26mm into core (y: 0.018..0.222 -> >=18mm clear of y=0 and y=0.240!)
  for (const sz of [-1, 1]) {
    const nCols = 6, cw = (wX + 0.08) / nCols;
    for (let c = 0; c < nCols; c++) {
      const cx = xL - 0.04 + (c + 0.5) * cw;
      if (sz > 0 && cx > -1.36 && cx < -0.16) continue;
      const hsh = hash(c * 21.7 + sz * 7.1);
      const outD = 0.036 + hsh * 0.016, inD = 0.026;
      b.box(cw * 0.88, 0.204, outD + inD, PAL.stones[Math.floor(hsh * PAL.stones.length)], cx, 0.120, sz * (zF + 0.040 + (outD - inD) * 0.5), 0, 'matte', 0, 0, 0.92 + hsh * 0.14);
    }
  }
  for (const sx of [-1, 1]) {
    const nCols = 5, cd = (dZ + 0.04) / nCols;
    for (let c = 0; c < nCols; c++) {
      const cz = zB - 0.02 + (c + 0.5) * cd;
      if (sx > 0) continue; // +X plinth face is covered by the flagstone patio terrace!
      const hsh = hash(c * 17.9 + sx * 13.3);
      const outW = 0.036 + hsh * 0.016, inW = 0.026;
      b.box(outW + inW, 0.204, cd * 0.88, PAL.stones[Math.floor(hsh * PAL.stones.length)], xL - 0.040 - (outW - inW) * 0.5, 0.120, cz, 0, 'matte', 0, 0, 0.92 + hsh * 0.14);
    }
  }

  // 2. Single Watertight Pentagon-Extruded Limewash Plaster Shell (bottom tenoned 26mm into plinth at y=0.214!)
  b.prismX(wX, xC, [
    [zB, 0.214], [zF, 0.214], [zF, 2.04], [0, 3.12], [zB, 2.04],
  ], PAL.plaster[0]);

  // Subtle proud fieldstone accent blocks tenoned 22mm into plaster walls (strictly clear of flowerbox/belt/quoins!)
  for (const [ax, ay, sz, aw, ah] of [
    [-1.24, 1.60, 1, 0.16, 0.09],
    [-0.18, 0.48, -1, 0.24, 0.12], [0.16, 0.82, -1, 0.22, 0.11],
    [-1.18, 1.48, -1, 0.20, 0.11], [-0.42, 1.42, -1, 0.18, 0.10],
  ]) {
    b.box(aw, ah, 0.044, PAL.stones[Math.abs(Math.round(ax * 10 + ay * 7)) % PAL.stones.length], ax, ay, sz * (zF - 0.001));
  }
  for (const [sx, gy, gz, gd, gh] of [
    [-1, 0.62, -0.34, 0.24, 0.12], [-1, 0.94, 0.28, 0.22, 0.11], [-1, 0.48, 0.18, 0.20, 0.11],
    [1, 0.82, 0.36, 0.22, 0.11], [1, 0.68, -0.32, 0.20, 0.11], [1, 1.12, 0.04, 0.24, 0.11],
  ]) {
    b.box(0.044, gh, gd, PAL.stones[Math.abs(Math.round(gz * 10 + gy * 7)) % PAL.stones.length], (sx < 0 ? xL + 0.001 : xR - 0.001), gy, gz);
  }

  // 3. Alternating-Length Dressed Limestone Corner Quoins (y: 0.262..1.905, 7 rows, clean mortar gaps & clear of eaves!)
  const qRows = 7, qY0 = 0.262, qY1 = 1.905, qH = (qY1 - qY0) / qRows, qPad = 0.046;
  for (let r = 0; r < qRows; r++) {
    const wideX = r % 2 === 0;
    const qw = wideX ? 0.26 : 0.18, qd = wideX ? 0.18 : 0.26;
    const cy = qY0 + (r + 0.5) * qH;
    const hex = PAL.quoins[r % 2];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const outerX = (sx < 0 ? xL - qPad : xR + qPad);
      const outerZ = sz * (zF + qPad);
      b.box(qw, qH * 0.82, qd, hex, outerX - sx * (qw * 0.5), cy, outerZ - sz * (qd * 0.5), 0, 'matte', 0, 0, 0.96 + (r % 3) * 0.03);
    }
  }

  // 4. Weathered-Oak Story Belt-Course (tenoned 42mm into wall, trimmed clear of quoins & door arch!)
  b.box(wX - 0.58, 0.068, 0.090, PAL.oakDark, xC, 1.245, zB - 0.003);
  b.box(0.090, 0.068, dZ - 0.58, PAL.oakDark, xL - 0.003, 1.245, 0);
  b.box(0.66, 0.068, 0.090, PAL.oakDark, 0.11, 1.245, zF + 0.003);

  // 5. Arrow 1 Fix — Arched Limestone Portal, Recessed 5-Plank Oak Door, Stoop & Flanking Herb Pots
  addArchedPortalAndDoor(b, -0.76, zF);
  addPottedHerb(b, -1.48, 0.0, zF + 0.16, 1.00, 11);
  addPottedHerb(b, -0.04, 0.0, zF + 0.16, 0.94, 23);

  // 6. Arrow 2 Fix — All 7 Shuttered Leaded Windows + Under-Sill Flowerbox (Zero Glass Clipping!)
  addShutteredWindow(b, 0.18, 0.83, zF, 0.40, 0.44, 'z', 1);
  addUnderSillFlowerbox(b, 0.18, 0.320, zF, 0.46);
  addShutteredWindow(b, -0.76, 1.65, zF, 0.42, 0.36, 'z', 1);
  addShutteredWindow(b, 0.18, 1.65, zF, 0.40, 0.36, 'z', 1);
  addShutteredWindow(b, -0.76, 0.86, zB, 0.44, 0.44, 'z', -1);
  addShutteredWindow(b, 0.18, 1.65, zB, 0.40, 0.36, 'z', -1);
  addShutteredWindow(b, 0.0, 1.64, xL, 0.42, 0.42, 'x', -1);
  addShutteredWindow(b, 0.0, 1.90, xR, 0.40, 0.38, 'x', 1);

  // 7. Hand-Laid Pyrenean Dark-Slate X-Ridge Gable Roof & Dressed Stone Chimney
  addXAxisSlateRoof(b, xC, wX, dZ, 2.02, 3.14, 0.19, 0.24, 6, 10);
  addChimney(b, -0.995, 2.40, 3.33, -0.34);

  // 8. Arrow 3 Fix — Side Flagstone Patio, Sturdy Oak Vintner's Pergola, Grapevine Canopy, Grapes, Barrel & Bench
  addSidePatioAndPergola(b, xR);

  const res = b.writeGlb(OUT_PATH);
  console.log(
    `REBUILT bldg_west_field_farmhouse.glb | ${res.tris} tris | ` +
    `X:[${res.min[0].toFixed(3)},${res.max[0].toFixed(3)}] ` +
    `Y:[${res.min[1].toFixed(3)},${res.max[1].toFixed(3)}] ` +
    `Z:[${res.min[2].toFixed(3)},${res.max[2].toFixed(3)}]`
  );
}

buildWestFieldFarmhouse();
