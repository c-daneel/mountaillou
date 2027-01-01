/**
 * Montaillou — Shared Artisanal 3D Geometry Helpers for All 16 POI GLBs
 * ---------------------------------------------------------------------
 * Zero-Z-fight mortise-and-tenon architectural & natural geometry toolkit
 * harmonized with `bldg_west_field_farmhouse.glb` and `rockSculptHelper.mjs`.
 */

import fs from 'node:fs';
import * as THREE from 'three';

const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export function hexToLinRgb(hex, mul = 1) {
  return [
    Math.min(1, srgbLin(((hex >> 16) & 255) / 255) * mul),
    Math.min(1, srgbLin(((hex >> 8) & 255) / 255) * mul),
    Math.min(1, srgbLin((hex & 255) / 255) * mul),
  ];
}

export function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export const PAL = {
  slates: [0x383d45, 0x414750, 0x4a515b, 0x545b66, 0x3e444d],
  ridge: 0x5e6570,
  eaveDark: 0x2a2e35,
  mortar: 0x595247,
  plinth: 0x6f6759,
  stones: [0x7c7466, 0x898071, 0x968c7c, 0xa29785, 0x736b5e],
  quoins: [0xaca28f, 0x9d9381],
  karst: [0x9f988a, 0xb3ab9c, 0x878073, 0xa89f90, 0x767065],
  plaster: [0xc8bba1, 0xbfb095, 0xd1c4aa],
  oakDark: 0x3e2919,
  oakMid: 0x573a23,
  oakLight: 0x734e30,
  oakWeathered: 0x6a5540,
  bark: [0x4c3728, 0x5b4230, 0x3d2b1f],
  earth: 0x4f3e2d,
  earthDark: 0x3b2d20,
  soot: 0x24201e,
  moss: [0x4d6b31, 0x5f7d3a, 0x6e8c44, 0x415c29],
  autumn: [0xb45a22, 0xc77726, 0xd6962e, 0x9c461c, 0xbe6a24],
  pineLeaf: [0x2f4d28, 0x3a5c30, 0x486b38],
  straw: [0xc9a354, 0xb89042, 0xd4b264],
  bread: [0xc48238, 0xb3712c, 0xd19044],
  brick: [0x8f4331, 0x9e4d38, 0x7d3828],
  cheese: [0xe3b84b, 0xd4a53d],
  iron: 0x2e333b,
  brass: 0xc29b48,
  copper: 0xa6613a,
  ember: 0xff7b26,
  candle: 0xffd272,
  water: 0x2eb9c4,
  crimson: 0x962424,
  yellowCross: 0xe6b922,
  indigo: 0x2f4c88,
  saffron: 0xc88d28,
  linen: 0xdcd4c2,
  parchment: 0xe5d8ba,
  salt: 0xf0ede6,
  wine: 0x651824,
  lavender: [0x7858a6, 0x8a6ab8, 0x664992],
  leather: 0x6a3c22,
  terracotta: 0xa85232,
  rope: 0xa98d60,
  bone: 0xd8d0be,
};

export class PoiGlbBuilder {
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

  boxY(w, y0, y1, d, hex, x, z, ry = 0, bucket = 'matte', rx = 0, rz = 0, shade = 1) {
    const g = new THREE.BoxGeometry(w, y1 - y0, d);
    // Strip buried bottom cap inside ground plinth (y0 in [0.015, 0.044]) so adjacent grounded masonry/posts never Z-fight underground!
    if (y0 >= 0.015 && y0 <= 0.044 && rx === 0 && rz === 0) {
      const idx = g.getIndex();
      if (idx) {
        // In Three.js BoxGeometry, face group 3 (triangles 6..7, indices 18..23) is -Y bottom cap
        const arr = Array.from(idx.array);
        arr.splice(18, 6);
        g.setIndex(arr);
      }
    }
    this.addGeo(g, hex, bucket, x, (y0 + y1) * 0.5, z, rx, ry, rz, 1, 1, 1, shade);
  }

  cyl(rt, rb, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1, openEnded = false) {
    this.addGeo(new THREE.CylinderGeometry(rt, rb, h, segs, 1, openEnded), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }

  cylY(rt, rb, y0, y1, segs, hex, x, z, bucket = 'matte', shade = 1, openEnded = false) {
    const g = new THREE.CylinderGeometry(rt, rb, y1 - y0, segs, 1, openEnded);
    // Strip buried bottom cap inside ground plinth (y0 in [0.015, 0.044]) so concentric grounded cylinders never Z-fight underground!
    if (!openEnded && y0 >= 0.015 && y0 <= 0.044) {
      const pos = g.getAttribute('position');
      const nrm = g.getAttribute('normal');
      const idx = g.getIndex();
      if (idx && nrm) {
        const keep = [];
        for (let i = 0; i < idx.count; i += 3) {
          const ia = idx.getX(i), ib = idx.getX(i + 1), ic = idx.getX(i + 2);
          const avgNy = (nrm.getY(ia) + nrm.getY(ib) + nrm.getY(ic)) / 3;
          const avgY = (pos.getY(ia) + pos.getY(ib) + pos.getY(ic)) / 3;
          if (avgNy < -0.95 && avgY < -(y1 - y0) * 0.45) continue;
          keep.push(ia, ib, ic);
        }
        g.setIndex(keep);
      }
    }
    this.addGeo(g, hex, bucket, x, (y0 + y1) * 0.5, z, 0, 0, 0, 1, 1, 1, shade);
  }

  cone(r, h, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1) {
    this.addGeo(new THREE.ConeGeometry(r, h, segs), hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
  }

  ico(r, hex, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1, detail = 0) {
    this.addGeo(new THREE.IcosahedronGeometry(r, detail), hex, bucket, x, y, z, rx, ry, rz, sx, sy, sz, shade);
  }

  lathe(pts2d, segs, hex, x, y, z, rx = 0, ry = 0, rz = 0, bucket = 'matte', shade = 1) {
    const g = new THREE.LatheGeometry(pts2d.map(([r, py]) => new THREE.Vector2(r, py)), segs);
    this.addGeo(g, hex, bucket, x, y, z, rx, ry, rz, 1, 1, 1, shade);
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

  tubeSegment(p0, p1, r0, r1, segs, hex, bucket = 'matte', shade = 1) {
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
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }

  /**
   * Builds a smooth, continuous, single-mesh vertex-welded tapered organic tube along `pts`
   * (ideal for gnarled tree trunks/boughs/roots, curved spouts, ropes, and antlers — zero gaps & 1 connected component!).
   */
  tubeChain(pts, radii, segs, hex, bucket = 'matte', shade = 1) {
    if (pts.length < 2) return;
    const vecs = pts.map((p) => new THREE.Vector3(...p));
    const nRings = vecs.length;
    const positions = [];
    const indices = [];
    let prevX = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < nRings; i++) {
      const tangent = i === 0
        ? new THREE.Vector3().subVectors(vecs[1], vecs[0]).normalize()
        : i === nRings - 1
          ? new THREE.Vector3().subVectors(vecs[i], vecs[i - 1]).normalize()
          : new THREE.Vector3().subVectors(vecs[i + 1], vecs[i - 1]).normalize();
      if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0);
      let nx = prevX.clone().addScaledVector(tangent, -prevX.dot(tangent));
      if (nx.lengthSq() < 1e-5) {
        const ref = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        nx = new THREE.Vector3().crossVectors(ref, tangent);
      }
      nx.normalize();
      prevX = nx;
      const nz = new THREE.Vector3().crossVectors(tangent, nx).normalize();
      const r = radii[Math.min(i, radii.length - 1)];
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
        positions.push(
          vecs[i].x + nx.x * ca + nz.x * sa,
          vecs[i].y + nx.y * ca + nz.y * sa,
          vecs[i].z + nx.z * ca + nz.z * sa,
        );
      }
    }
    for (let i = 0; i < nRings - 1; i++) {
      const r0 = i * segs, r1 = (i + 1) * segs;
      for (let s = 0; s < segs; s++) {
        const sn = (s + 1) % segs;
        indices.push(r0 + s, r0 + sn, r1 + sn, r0 + s, r1 + sn, r1 + s);
      }
    }
    // Cap start & end
    const cStart = positions.length / 3;
    positions.push(vecs[0].x, vecs[0].y, vecs[0].z);
    for (let s = 0; s < segs; s++) indices.push(cStart, (s + 1) % segs, s);
    const cEnd = positions.length / 3;
    const last = vecs[nRings - 1];
    positions.push(last.x, last.y, last.z);
    const offLast = (nRings - 1) * segs;
    for (let s = 0; s < segs; s++) indices.push(cEnd, offLast + s, offLast + ((s + 1) % segs));

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    this.buckets[bucket].push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }

  writeGlb(outPath) {
    const matOrder = [
      ['matte', 'VCol_matte', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.90 }],
      ['metal', 'VCol_metal', { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.80, roughnessFactor: 0.34 }],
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
      asset: { version: '2.0', generator: 'montaillou-poi-glbs-v2' },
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

/**
 * Chiseled stratified flat-faceted Pyrenean karst limestone block (zero smooth spheres!).
 * Bottom cleanly anchored at yBase.
 */
export function addKarstRock(b, opts) {
  const {
    seed = 101, x = 0, yBase = 0, z = 0, w = 0.8, h = 0.6, d = 0.7,
    rotY = 0, rotX = 0, rotZ = 0, mossy = false, palette = PAL.karst,
  } = opts;
  const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
  const pa = g.getAttribute('position');
  for (let i = 0; i < pa.count; i++) {
    let vx = pa.getX(i), vy = pa.getY(i), vz = pa.getZ(i);
    // Key displacement strictly by quantized spatial grid coordinate (NEVER buffer index i!)
    // so coincident edge/corner vertices across all 6 BoxGeometry faces stay 100% watertight!
    const qx = Math.round((vx / Math.max(1e-4, w)) * 4); // -2..+2
    const qy = Math.round((vy / Math.max(1e-4, h)) * 4); // -2..+2
    const qz = Math.round((vz / Math.max(1e-4, d)) * 4); // -2..+2
    const pKey = seed * 59.3 + qx * 17.7 + qy * 43.1 + qz * 89.9;
    const u = (vy + h * 0.5) / Math.max(0.01, h); // 0 bottom -> 1 top
    const taper = 1.04 - u * 0.18;
    const n1 = hash(pKey + 13.7) - 0.5;
    const n2 = hash(pKey + 29.3) - 0.5;
    const ny = hash(pKey + 41.1) - 0.48;
    const strata = Math.sin(u * Math.PI * 3.0 + seed) * 0.038;
    vx = vx * taper + n1 * w * 0.11 + strata * w;
    vz = vz * taper + n2 * d * 0.11 - strata * d * 0.6;
    if (qy > -2) vy += ny * h * 0.10;
    pa.setXYZ(i, vx, vy, vz);
  }
  if (rotX || rotY || rotZ) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ)));
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pa.count; i++) {
    const py = pa.getY(i);
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  g.translate(x, yBase - minY, z);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  // Strip buried bottom triangles ONLY when flat-grounded strictly inside the base pad (never exposing open undersides!)
  if (yBase >= 0.015 && yBase <= 0.044 && rotX === 0 && rotZ === 0) {
    const fp = flat.getAttribute('position');
    const fn = flat.getAttribute('normal');
    const keepPos = [];
    for (let i = 0; i < fp.count; i += 3) {
      const avgNy = (fn.getY(i) + fn.getY(i + 1) + fn.getY(i + 2)) / 3;
      const maxTy = Math.max(fp.getY(i), fp.getY(i + 1), fp.getY(i + 2));
      const maxR = Math.max(
        Math.hypot(fp.getX(i), fp.getZ(i)),
        Math.hypot(fp.getX(i + 1), fp.getZ(i + 1)),
        Math.hypot(fp.getX(i + 2), fp.getZ(i + 2)),
      );
      if (avgNy < -0.92 && maxTy < 0.055 && maxR < 1.24) continue;
      for (let k = 0; k < 3; k++) keepPos.push(fp.getX(i + k), fp.getY(i + k), fp.getZ(i + k));
    }
    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', new THREE.Float32BufferAttribute(keepPos, 3));
    clean.computeVertexNormals();
    flat.dispose();
    const hex = palette[Math.floor(hash(seed * 5.3) * palette.length)];
    b.buckets.matte.push({ geo: clean, rgb: hexToLinRgb(hex, 0.94 + hash(seed * 9.7) * 0.14) });
  } else {
    const hex = palette[Math.floor(hash(seed * 5.3) * palette.length)];
    b.buckets.matte.push({ geo: flat, rgb: hexToLinRgb(hex, 0.94 + hash(seed * 9.7) * 0.14) });
  }
  g.dispose();

  if (mossy) {
    const topY = yBase + (maxY - minY);
    b.ico(1, PAL.moss[Math.floor(hash(seed * 17) * PAL.moss.length)], x, topY - h * 0.05, z, w * 0.34, h * 0.11, d * 0.32, 0.1, rotY + 0.5, -0.1, 'matte', 1.0);
  }
}

/**
 * Coursed limestone masonry shell: recessed mortar core (grounded from y=0.032..y1 so all
 * quoins, windows, arches & roof sit 1-hop on a grounded component!) + staggered proud
 * corner quoins + centered fieldstone wall accents with >= 22mm separation (0 Z-fighting).
 */
export function addCoursedMasonryBox(b, xC, y0, y1, zC, wX, dZ, opts = {}) {
  const {
    quoinRows = 6,
    coreColor = PAL.stones[1],
    quoinPad = 0.038,
    skipFrontQuoins = false,
    seed = 7,
    groundCore = true,
  } = opts;
  const coreY0 = groundCore ? Math.min(y0, 0.032) : y0;
  b.boxY(wX, coreY0, y1, dZ, coreColor, xC, zC);
  const h = y1 - y0;
  const qY0 = y0 + 0.06, qY1 = y1 - 0.06;
  const qH = (qY1 - qY0) / quoinRows;
  const xL = xC - wX * 0.5, xR = xC + wX * 0.5;
  const zB = zC - dZ * 0.5, zF = zC + dZ * 0.5;
  for (let r = 0; r < quoinRows; r++) {
    const wideX = r % 2 === 0;
    const qw = wideX ? Math.min(0.22, wX * 0.22) : Math.min(0.15, wX * 0.15);
    const qd = wideX ? Math.min(0.15, dZ * 0.18) : Math.min(0.22, dZ * 0.24);
    const cy = qY0 + (r + 0.5) * qH;
    const hex = PAL.quoins[r % 2];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      if (skipFrontQuoins && sz > 0) continue;
      const ox = sx < 0 ? xL - quoinPad : xR + quoinPad;
      const oz = sz < 0 ? zB - quoinPad : zF + quoinPad;
      b.box(qw, qH * 0.72, qd, hex, ox - sx * qw * 0.5, cy, oz - sz * qd * 0.5, 0, 'matte', 0, 0, 0.96 + (r % 3) * 0.03);
    }
  }
  // Subtle proud fieldstone accent blocks strictly in central span (never touching quoins -> 0 Z-fighting)
  const usableZ = dZ - 0.68;
  if (usableZ > 0.24) {
    const sideCount = Math.max(2, Math.floor(h / 0.48));
    for (let i = 0; i < sideCount; i++) {
      const cy = y0 + 0.28 + (i / Math.max(1, sideCount)) * (h - 0.56);
      for (const sx of [-1, 1]) {
        const hsh = hash(seed * 19 + i * 11 + sx * 5);
        const cz = zC + (hsh - 0.5) * (usableZ - 0.22);
        b.box(0.056, 0.10, 0.18 + hsh * 0.08, PAL.stones[Math.floor(hsh * PAL.stones.length)], (sx < 0 ? xL : xR), cy, cz, 0, 'matte', 0, 0, 0.94 + hsh * 0.12);
      }
    }
  }
}

/**
 * Radial trapezoidal stone or brick arch voussoirs + proud keystone (mortised >= 28mm into wall).
 */
export function addRadialArch(b, xC, springY, zWall, rIn, rOut, depth, nVous = 7, axis = 'z', palette = PAL.stones, keyColor = PAL.quoins[0]) {
  for (let k = 0; k < nVous; k++) {
    const isKey = k === Math.floor(nVous / 2);
    const a0 = (k / nVous) * Math.PI + 0.044;
    const a1 = ((k + 1) / nVous) * Math.PI - 0.044;
    const ro = isKey ? rOut + 0.036 : rOut + (k % 2 === 0 ? 0.012 : 0);
    const dUse = isKey ? depth + 0.040 : depth + (k % 2 === 0 ? 0.022 : 0);
    const pts = [
      [xC + Math.cos(a0) * rIn, springY + Math.sin(a0) * rIn],
      [xC + Math.cos(a0) * ro, springY + Math.sin(a0) * ro],
      [xC + Math.cos(a1) * ro, springY + Math.sin(a1) * ro],
      [xC + Math.cos(a1) * rIn, springY + Math.sin(a1) * rIn],
    ];
    const hex = isKey ? keyColor : palette[k % palette.length];
    if (axis === 'z') b.prismZ(dUse, zWall, pts, hex, 'matte', isKey ? 1.05 : 0.95 + (k % 3) * 0.03);
    else b.prismX(dUse, zWall, pts, hex, 'matte', isKey ? 1.05 : 0.95 + (k % 3) * 0.03);
  }
}

/**
 * Helper: emit a single continuous vertex-welded stepped slate roof mesh with per-shingle vertex color!
 * Zero overlapping parallel planes (0 Z-fighting) and 1 connected component (0 floating islands).
 */
function pushColoredSteppedMesh(b, posArr, colArr, bucket = 'matte') {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  g.computeVertexNormals();
  // Store as individual per-triangle-group color? PoiGlbBuilder expects uniform rgb per part,
  // EXCEPT we can add a tiny custom support or group by palette bucket?
  // Wait: if we split by palette into separate buffers, they still vertex-weld in GeometryHygiene (qKey at 6mm)!!
  // YES!! Splitting quads by palette color keeps 100% vertex welding in GeometryHygiene AND uses PoiGlbBuilder cleanly!
  return g;
}

/**
 * Emit a single continuous, vertex-welded stepped-slate gable roof (ridge along Z or X).
 * Every shingle course steps cleanly outward by 24mm with a shadow riser and per-tile slate variation.
 * Zero overlapping planes (0 Z-fighting) + 1 welded connected shell (0 floating islands).
 */
export function addSlateGableRoof(b, opts) {
  const {
    xC = 0, zC = 0, wX, dZ, yEave, yPeak,
    ridgeAxis = 'z', overhangSide = 0.16, overhangGable = 0.16,
    courses = 5, cols = 6, tilePalette = PAL.slates, ridgeColor = PAL.ridge,
  } = opts;

  const thickness = 0.068;
  const stepLift = 0.022;
  // Collect quads grouped by palette index so PoiGlbBuilder renders varied slate tones while vertices weld seamlessly
  const groups = new Map();
  const pushTri = (hex, shade, a, c, d) => {
    const key = `${hex}_${Math.round(shade * 100)}`;
    let arr = groups.get(key);
    if (!arr) { arr = { hex, shade, pos: [] }; groups.set(key, arr); }
    arr.pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  };
  const pushQuad = (hex, shade, a, c, d, e) => {
    pushTri(hex, shade, a, c, d);
    pushTri(hex, shade, a, d, e);
  };

  if (ridgeAxis === 'z') {
    const hw = wX * 0.5;
    const dy = yPeak - yEave;
    const ang = Math.atan2(dy, hw);
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    const eaveX = hw + overhangSide * cosA;
    const eaveY = yEave - overhangSide * sinA;
    const z0 = zC - (dZ * 0.5 + overhangGable);
    const z1 = zC + (dZ * 0.5 + overhangGable);
    const zSpan = z1 - z0;

    for (const sx of [-1, 1]) {
      const nx = sx * sinA, ny = cosA;
      // Compute stepped surface points P(r, u) from eave (r=0) to ridge (r=courses)
      const pt = (frac, lift, z) => [
        xC + sx * eaveX * (1 - frac) + nx * lift,
        eaveY + (yPeak - eaveY) * frac + ny * lift,
        z,
      ];
      // Stepped outer slate courses + risers (welded at every edge!)
      for (let r = 0; r < courses; r++) {
        const f0 = r / courses, f1 = (r + 1) / courses;
        const lBot = thickness + stepLift;
        const lTop = thickness;
        for (let c = 0; c < cols; c++) {
          const za = z0 + (c / cols) * zSpan;
          const zb = z0 + ((c + 1) / cols) * zSpan;
          const hsh = hash(r * 23.1 + c * 47.3 + sx * 13.7);
          const hex = tilePalette[Math.floor(hsh * tilePalette.length)];
          const sh = 0.90 + hsh * 0.18;
          const a = pt(f0, lBot, za), cP = pt(f0, lBot, zb), dP = pt(f1, lTop, zb), eP = pt(f1, lTop, za);
          // For sx > 0: tangent along +Z = (0,0,1), tangent up slope = (-cosA, +sinA, 0).
          // Cross(up, +Z) = (+sinA, +cosA, 0) = outward normal!
          if (sx > 0) pushQuad(hex, sh, a, eP, dP, cP);
          else pushQuad(hex, sh, a, cP, dP, eP);

          // Step riser lip connecting this row's bottom edge (lBot) down to previous row's top (lTop) or eave soffit (0)
          const lPrev = r === 0 ? 0 : lTop;
          const rA = pt(f0, lPrev, za), rB = pt(f0, lPrev, zb);
          if (sx > 0) pushQuad(PAL.eaveDark, 0.85, rA, a, cP, rB);
          else pushQuad(PAL.eaveDark, 0.85, rA, rB, cP, a);
        }
        // Gable end caps (front z1 & back z0) welded to stepped edge & soffit!
        const s0B = pt(f0, 0, z0), s1B = pt(f1, 0, z0), t0B = pt(f0, lBot, z0), t1B = pt(f1, lTop, z0);
        const s0F = pt(f0, 0, z1), s1F = pt(f1, 0, z1), t0F = pt(f0, lBot, z1), t1F = pt(f1, lTop, z1);
        if (sx > 0) {
          pushQuad(PAL.oakDark, 0.92, s0B, t0B, t1B, s1B);
          pushQuad(PAL.oakDark, 0.92, s0F, s1F, t1F, t0F);
        } else {
          pushQuad(PAL.oakDark, 0.92, s0B, s1B, t1B, t0B);
          pushQuad(PAL.oakDark, 0.92, s0F, t0F, t1F, s1F);
        }
      }
      // Clean underside soffit (single welded quad per slope, >= 68mm below outer slates!)
      const u0 = pt(0, 0, z0), u1 = pt(0, 0, z1), u2 = pt(1, 0, z1), u3 = pt(1, 0, z0);
      if (sx > 0) pushQuad(PAL.oakDark, 0.78, u0, u1, u2, u3);
      else pushQuad(PAL.oakDark, 0.78, u0, u3, u2, u1);
    }
    // Welded stone ridge crest strip crowning the peak (meets both slopes at frac=1, lift=thickness!)
    const rL0 = [xC - sinA * thickness, yPeak + cosA * thickness, z0];
    const rR0 = [xC + sinA * thickness, yPeak + cosA * thickness, z0];
    const rL1 = [xC - sinA * thickness, yPeak + cosA * thickness, z1];
    const rR1 = [xC + sinA * thickness, yPeak + cosA * thickness, z1];
    const rT0 = [xC, yPeak + cosA * thickness + 0.085, z0];
    const rT1 = [xC, yPeak + cosA * thickness + 0.085, z1];
    const nR = Math.max(4, cols);
    for (let i = 0; i < nR; i++) {
      const tA = i / nR, tB = (i + 1) / nR;
      const za = z0 + tA * zSpan, zb = z0 + tB * zSpan;
      const hex = i % 2 === 0 ? ridgeColor : tilePalette[2];
      const sh = 0.96 + (i % 2) * 0.08;
      pushQuad(hex, sh, [rL0[0], rL0[1], za], [rL0[0], rL0[1], zb], [rT0[0], rT0[1], zb], [rT0[0], rT0[1], za]);
      pushQuad(hex, sh, [rR0[0], rR0[1], za], [rT0[0], rT0[1], za], [rT0[0], rT0[1], zb], [rR0[0], rR0[1], zb]);
    }
    pushTri(ridgeColor, 0.92, rL0, rT0, rR0);
    pushTri(ridgeColor, 0.92, rL1, rR1, rT1);
  } else {
    // Ridge along X
    const hd = dZ * 0.5;
    const dy = yPeak - yEave;
    const ang = Math.atan2(dy, hd);
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    const eaveZ = hd + overhangSide * cosA;
    const eaveY = yEave - overhangSide * sinA;
    const x0 = xC - (wX * 0.5 + overhangGable);
    const x1 = xC + (wX * 0.5 + overhangGable);
    const xSpan = x1 - x0;

    for (const sz of [-1, 1]) {
      const nz = sz * sinA, ny = cosA;
      const pt = (frac, lift, x) => [
        x,
        eaveY + (yPeak - eaveY) * frac + ny * lift,
        zC + sz * eaveZ * (1 - frac) + nz * lift,
      ];
      for (let r = 0; r < courses; r++) {
        const f0 = r / courses, f1 = (r + 1) / courses;
        const lBot = thickness + stepLift, lTop = thickness;
        for (let c = 0; c < cols; c++) {
          const xa = x0 + (c / cols) * xSpan;
          const xb = x0 + ((c + 1) / cols) * xSpan;
          const hsh = hash(r * 27.3 + c * 53.7 + sz * 11.9);
          const hex = tilePalette[Math.floor(hsh * tilePalette.length)];
          const sh = 0.90 + hsh * 0.18;
          const a = pt(f0, lBot, xa), cP = pt(f0, lBot, xb), dP = pt(f1, lTop, xb), eP = pt(f1, lTop, xa);
          // For sz > 0: +X=(1,0,0), up=(0,+sinA,-cosA) -> Cross(+X, up)=(0,+cosA,+sinA) = outward!
          if (sz > 0) pushQuad(hex, sh, a, cP, dP, eP);
          else pushQuad(hex, sh, a, eP, dP, cP);

          const lPrev = r === 0 ? 0 : lTop;
          const rA = pt(f0, lPrev, xa), rB = pt(f0, lPrev, xb);
          if (sz > 0) pushQuad(PAL.eaveDark, 0.85, rA, rB, cP, a);
          else pushQuad(PAL.eaveDark, 0.85, rA, a, cP, rB);
        }
        const s0L = pt(f0, 0, x0), s1L = pt(f1, 0, x0), t0L = pt(f0, lBot, x0), t1L = pt(f1, lTop, x0);
        const s0R = pt(f0, 0, x1), s1R = pt(f1, 0, x1), t0R = pt(f0, lBot, x1), t1R = pt(f1, lTop, x1);
        if (sz > 0) {
          pushQuad(PAL.oakDark, 0.92, s0L, s1L, t1L, t0L);
          pushQuad(PAL.oakDark, 0.92, s0R, t0R, t1R, s1R);
        } else {
          pushQuad(PAL.oakDark, 0.92, s0L, t0L, t1L, s1L);
          pushQuad(PAL.oakDark, 0.92, s0R, s1R, t1R, t0R);
        }
      }
      const u0 = pt(0, 0, x0), u1 = pt(0, 0, x1), u2 = pt(1, 0, x1), u3 = pt(1, 0, x0);
      if (sz > 0) pushQuad(PAL.oakDark, 0.78, u0, u3, u2, u1);
      else pushQuad(PAL.oakDark, 0.78, u0, u1, u2, u3);
    }
    const rB0 = [x0, yPeak + cosA * thickness, zC - sinA * thickness];
    const rF0 = [x0, yPeak + cosA * thickness, zC + sinA * thickness];
    const rB1 = [x1, yPeak + cosA * thickness, zC - sinA * thickness];
    const rF1 = [x1, yPeak + cosA * thickness, zC + sinA * thickness];
    const rT0 = [x0, yPeak + cosA * thickness + 0.085, zC];
    const rT1 = [x1, yPeak + cosA * thickness + 0.085, zC];
    const nR = Math.max(4, cols);
    for (let i = 0; i < nR; i++) {
      const xa = x0 + (i / nR) * xSpan, xb = x0 + ((i + 1) / nR) * xSpan;
      const hex = i % 2 === 0 ? ridgeColor : tilePalette[2];
      const sh = 0.96 + (i % 2) * 0.08;
      pushQuad(hex, sh, [xa, rF0[1], rF0[2]], [xb, rF0[1], rF0[2]], [xb, rT0[1], rT0[2]], [xa, rT0[1], rT0[2]]);
      pushQuad(hex, sh, [xa, rB0[1], rB0[2]], [xa, rT0[1], rT0[2]], [xb, rT0[1], rT0[2]], [xb, rB0[1], rB0[2]]);
    }
    pushTri(ridgeColor, 0.92, rF0, rT0, rB0);
    pushTri(ridgeColor, 0.92, rB1, rT1, rF1);
  }

  for (const { hex, shade, pos } of groups.values()) {
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
}

/**
 * 4-Slope Continuous Stepped Hipped Pyrenean Slate Roof (for Roofed Lavoir Pavilion).
 * Single watertight vertex-welded roof shell: zero gable poke-through, 0 Z-fighting, 0 floating islands!
 */
export function addHippedSlateRoof(b, xC, zC, wX, dZ, yEave, yPeak, ridgeLenX, courses = 5) {
  const hw = wX * 0.5, hd = dZ * 0.5, hr = ridgeLenX * 0.5;
  const dy = yPeak - yEave;
  const stepOut = 0.022;
  const groups = new Map();
  const pushTri = (hex, shade, a, c, d) => {
    const key = `${hex}_${Math.round(shade * 100)}`;
    let arr = groups.get(key);
    if (!arr) { arr = { hex, shade, pos: [] }; groups.set(key, arr); }
    arr.pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  };
  const pushQuad = (hex, shade, a, c, d, e) => { pushTri(hex, shade, a, c, d); pushTri(hex, shade, a, d, e); };

  // Ring corners at fraction f (0=eave, 1=ridge) with outward step offset `out`
  const ring = (f, out) => {
    const rx = hw - (hw - hr) * f + out;
    const rz = Math.max(0.03, hd * (1 - f) + out);
    const py = yEave + dy * f + out * 0.45;
    return [
      [xC - rx, py, zC + rz], // 0: FL
      [xC + rx, py, zC + rz], // 1: FR
      [xC + rx, py, zC - rz], // 2: BR
      [xC - rx, py, zC - rz], // 3: BL
    ];
  };
  const lerp3 = (a, c, t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];

  for (let r = 0; r < courses; r++) {
    const f0 = r / courses, f1 = (r + 1) / courses;
    const botOut = ring(f0, stepOut);
    const topIn = ring(f1, 0);
    const prevIn = r === 0 ? ring(0, -0.045) : ring(f0, 0);
    for (let side = 0; side < 4; side++) {
      const sn = (side + 1) % 4;
      const nCols = side % 2 === 0 ? Math.max(3, Math.round((wX * (1 - f0 * 0.45)) / 0.42)) : Math.max(2, Math.round((dZ * (1 - f0)) / 0.42));
      for (let c = 0; c < nCols; c++) {
        const t0 = c / nCols, t1 = (c + 1) / nCols;
        const hsh = hash(r * 19.3 + c * 37.7 + side * 11.1);
        const hex = PAL.slates[Math.floor(hsh * PAL.slates.length)];
        const sh = 0.90 + hsh * 0.18;
        const a = lerp3(botOut[side], botOut[sn], t0);
        const cP = lerp3(botOut[side], botOut[sn], t1);
        const dP = lerp3(topIn[side], topIn[sn], t1);
        const eP = lerp3(topIn[side], topIn[sn], t0);
        pushQuad(hex, sh, a, cP, dP, eP);
        // Step riser
        const rA = lerp3(prevIn[side], prevIn[sn], t0);
        const rB = lerp3(prevIn[side], prevIn[sn], t1);
        pushQuad(PAL.eaveDark, 0.84, rA, rB, cP, a);
      }
    }
  }
  // Soffit underside welded to bottom inner ring
  const sof = ring(0, -0.045);
  pushQuad(PAL.oakDark, 0.78, sof[0], sof[3], sof[2], sof[1]);
  // Ridge crest cap welded to top ring
  const topR = ring(1, 0);
  const crestL = [xC - hr, yPeak + 0.085, zC];
  const crestR = [xC + hr, yPeak + 0.085, zC];
  pushQuad(PAL.ridge, 1.02, topR[0], topR[1], crestR, crestL);
  pushQuad(PAL.ridge, 0.96, topR[2], topR[3], crestL, crestR);
  pushTri(PAL.ridge, 0.92, topR[3], topR[0], crestL);
  pushTri(PAL.ridge, 0.92, topR[1], topR[2], crestR);

  for (const { hex, shade, pos } of groups.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
}

/**
 * Continuous Stepped Conical Pyrenean Slate Roof (Colombier dovecote tower — 0 Z-fighting, 0 floating!).
 */
export function addConicalSlateRoof(b, xC, zC, rBase, yEave, hRoof, rings = 5, nSeg = 16) {
  const stepOut = 0.024;
  const groups = new Map();
  const pushTri = (hex, shade, a, c, d) => {
    const key = `${hex}_${Math.round(shade * 100)}`;
    let arr = groups.get(key);
    if (!arr) { arr = { hex, shade, pos: [] }; groups.set(key, arr); }
    arr.pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  };
  const pushQuad = (hex, shade, a, c, d, e) => { pushTri(hex, shade, a, c, d); pushTri(hex, shade, a, d, e); };
  const cPt = (rad, py, s) => {
    const a = (s / nSeg) * Math.PI * 2;
    return [xC + Math.sin(a) * rad, py, zC + Math.cos(a) * rad];
  };
  for (let r = 0; r < rings; r++) {
    const f0 = r / rings, f1 = (r + 1) / rings;
    const rad0 = rBase * (1 - f0) + stepOut;
    const rad1 = Math.max(0.025, rBase * (1 - f1));
    const radPrev = r === 0 ? Math.max(0.05, rBase - 0.06) : rBase * (1 - f0);
    const py0 = yEave + hRoof * f0;
    const py1 = yEave + hRoof * f1;
    for (let s = 0; s < nSeg; s++) {
      const sn = (s + 1) % nSeg;
      const hsh = hash(r * 31 + s * 17);
      const hex = PAL.slates[Math.floor(hsh * PAL.slates.length)];
      const sh = 0.90 + hsh * 0.18;
      const a = cPt(rad0, py0, s), cP = cPt(rad0, py0, sn);
      const dP = cPt(rad1, py1, sn), eP = cPt(rad1, py1, s);
      pushQuad(hex, sh, a, cP, dP, eP);
      const rA = cPt(radPrev, py0, s), rB = cPt(radPrev, py0, sn);
      pushQuad(PAL.eaveDark, 0.84, rA, rB, cP, a);
    }
  }
  // Underside soffit & tip cone cap
  const botCenter = [xC, yEave, zC];
  const tip = [xC, yEave + hRoof + 0.06, zC];
  for (let s = 0; s < nSeg; s++) {
    const sn = (s + 1) % nSeg;
    pushTri(PAL.oakDark, 0.78, botCenter, cPt(rBase - 0.06, yEave, sn), cPt(rBase - 0.06, yEave, s));
    pushTri(PAL.ridge, 1.0, cPt(0.025, yEave + hRoof, s), cPt(0.025, yEave + hRoof, sn), tip);
  }
  for (const { hex, shade, pos } of groups.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(hex, shade) });
  }
}

/**
 * Real medieval 10-spoked wooden cart / spinning wheel with continuous closed wooden felloe
 * and wrought-iron tire rings (ZERO overlapping segments -> 0 Z-fighting!).
 */
export function addSpokedWheel(b, cx, cy, cz, radius = 0.44, nSpokes = 10, rx = 0, ry = 0, rz = 0) {
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(cx, cy, cz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  const pushLocal = (geo, hex, bucket = 'matte', shade = 1) => {
    geo.applyMatrix4(mat);
    geo.computeVertexNormals();
    b.buckets[bucket].push({ geo, rgb: hexToLinRgb(hex, shade) });
  };
  const makeAnnulus = (rIn, rOut, depthZ, segs) => {
    const hz = depthZ * 0.5;
    const pos = [];
    const quad = (a, c, d, e) => {
      pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], a[0], a[1], a[2], d[0], d[1], d[2], e[0], e[1], e[2]);
    };
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const i0F = [c0 * rIn, s0 * rIn, hz], i1F = [c1 * rIn, s1 * rIn, hz];
      const o0F = [c0 * rOut, s0 * rOut, hz], o1F = [c1 * rOut, s1 * rOut, hz];
      const i0B = [c0 * rIn, s0 * rIn, -hz], i1B = [c1 * rIn, s1 * rIn, -hz];
      const o0B = [c0 * rOut, s0 * rOut, -hz], o1B = [c1 * rOut, s1 * rOut, -hz];
      quad(i0F, o0F, o1F, i1F); // front (+Z)
      quad(i0B, i1B, o1B, o0B); // back (-Z)
      quad(o0B, o1B, o1F, o0F); // outer rim
      quad(i0F, i1F, i1B, i0B); // inner rim
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };

  // Turned wooden hub (axis along local Z)
  const hub = new THREE.CylinderGeometry(radius * 0.17, radius * 0.19, radius * 0.34, 10);
  hub.rotateX(Math.PI * 0.5);
  pushLocal(hub, PAL.oakDark);
  for (const dz of [-radius * 0.11, radius * 0.11]) {
    const band = new THREE.CylinderGeometry(radius * 0.215, radius * 0.215, radius * 0.052, 10, 1, true);
    band.rotateX(Math.PI * 0.5);
    band.translate(0, 0, dz);
    pushLocal(band, PAL.iron, 'metal');
  }
  // Tapered radial oak spokes (tenoned cleanly into hub and felloe, no coplanar overlap)
  const rInner = radius * 0.14, rOuter = radius * 0.87;
  const spLen = rOuter - rInner;
  for (let i = 0; i < nSpokes; i++) {
    const a = (i / nSpokes) * Math.PI * 2;
    const sp = new THREE.CylinderGeometry(radius * 0.030, radius * 0.042, spLen, 6);
    sp.rotateZ(a - Math.PI * 0.5);
    sp.translate(Math.cos(a) * (rInner + spLen * 0.5), Math.sin(a) * (rInner + spLen * 0.5), 0);
    pushLocal(sp, i % 2 === 0 ? PAL.oakMid : PAL.oakLight);
  }
  // Continuous closed wooden felloe rim + shrunk-on outer wrought-iron tire ring (depth half-diff >= 17mm -> 0 Z-fighting!)
  pushLocal(makeAnnulus(radius * 0.82, radius * 0.96, radius * 0.120, 20), PAL.oakDark, 'matte', 0.96);
  pushLocal(makeAnnulus(radius * 0.91, radius * 1.015, radius * 0.215, 20), PAL.iron, 'metal');
}

/**
 * Coopered Lathe-swelled oak wine barrel with 3 open-ended iron hoops (>= 16mm clear -> 0 Z-fighting).
 */
export function addCooperedBarrel(b, bx, by0, bz, radius = 0.21, height = 0.54, rx = 0, ry = 0, rz = 0) {
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(bx, by0, bz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  const pushL = (geo, hex, bucket = 'matte', shade = 1) => {
    geo.applyMatrix4(mat);
    geo.computeVertexNormals();
    b.buckets[bucket].push({ geo, rgb: hexToLinRgb(hex, shade) });
  };
  const rEnd = radius * 0.80, rMid = radius;
  const pts = [
    [0.001, 0], [rEnd, 0], [radius * 0.94, height * 0.24], [rMid, height * 0.50],
    [radius * 0.94, height * 0.76], [rEnd, height], [rEnd * 0.88, height],
    [rEnd * 0.88, height * 0.94], [0.001, height * 0.94],
  ].map(([r, py]) => new THREE.Vector2(r, py));
  pushL(new THREE.LatheGeometry(pts, 14), PAL.oakMid, 'matte', 0.96);
  for (const [hr, hy] of [[radius * 0.96 + 0.012, height * 0.18], [radius * 1.0 + 0.016, height * 0.50], [radius * 0.96 + 0.012, height * 0.82]]) {
    const hGeo = new THREE.CylinderGeometry(hr, hr, height * 0.055, 14, 1, true);
    hGeo.translate(0, hy, 0);
    pushL(hGeo, PAL.iron, 'metal');
  }
}

/**
 * Sculpted cinched burlap sack with neck tie & flared cloth ears (+ optional faceted salt spill!).
 */
export function addBurlapSack(b, x, y0, z, scale = 1, opts = {}) {
  const { hex = PAL.linen, rotY = 0, tipped = false, spillHex = null } = opts;
  const pts = [
    [0.001, 0], [0.16, 0.01], [0.22, 0.12], [0.20, 0.28],
    [0.14, 0.40], [0.075, 0.46], [0.13, 0.55], [0.06, 0.56], [0.001, 0.48],
  ].map(([r, py]) => new THREE.Vector2(r * scale, py * scale));
  const rx = tipped ? Math.PI * 0.44 : 0;
  const yPos = tipped ? y0 + 0.18 * scale : y0;
  b.addGeo(new THREE.LatheGeometry(pts, 10), hex, 'matte', x, yPos, z, rx, rotY, 0, 1.05, 1.0, 0.94);
  if (!tipped) {
    b.cyl(0.088 * scale, 0.088 * scale, 0.032 * scale, 10, PAL.rope, x, y0 + 0.455 * scale, z, 0, rotY, 0, 'matte', 0.92, true);
  }
  if (spillHex) {
    const dx = Math.sin(rotY) * 0.48 * scale, dz = Math.cos(rotY) * 0.48 * scale;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rotY;
      const rr = (0.04 + hash(i * 13.7) * 0.16) * scale;
      const cr = (0.055 + hash(i * 23.1) * 0.045) * scale;
      b.ico(cr, spillHex, x + dx + Math.cos(a) * rr, y0 + cr * 0.45, z + dz + Math.sin(a) * rr, 1.25, 0.55, 1.1, 0.2, a, 0.1);
    }
  }
}

/**
 * Multi-tiered rotated faceted Pyrenean leaf clusters (zero smooth intersecting balls!).
 */
export function addFacetedCanopy(b, centers, palette, seed = 1) {
  centers.forEach(([cx, cy, cz, rx, ry, rz], i) => {
    const hsh = hash(seed * 31.7 + i * 17.3);
    const hex = palette[Math.floor(hsh * palette.length)];
    b.ico(1, hex, cx, cy, cz, rx, ry, rz, (hsh - 0.5) * 0.9, hash(i * 43 + seed) * Math.PI * 2, (hash(i * 19 + seed) - 0.5) * 0.8, 'matte', 0.90 + hsh * 0.20, 0);
  });
}

/**
 * Sculpted white dove / pigeon perched on a ledge.
 */
export function addDove(b, x, y, z, yaw = 0) {
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  const put = (geo, hex, shade = 1) => {
    geo.applyMatrix4(mat);
    geo.computeVertexNormals();
    b.buckets.matte.push({ geo, rgb: hexToLinRgb(hex, shade) });
  };
  const body = new THREE.IcosahedronGeometry(0.068, 1);
  body.scale(0.85, 0.78, 1.35);
  body.translate(0, 0.055, 0);
  put(body, PAL.salt, 0.98);
  const head = new THREE.IcosahedronGeometry(0.038, 1);
  head.translate(0, 0.112, 0.072);
  put(head, PAL.salt, 1.02);
  const tail = new THREE.BoxGeometry(0.052, 0.018, 0.095);
  tail.rotateX(0.32);
  tail.translate(0, 0.044, -0.098);
  put(tail, PAL.linen, 0.92);
  const beak = new THREE.ConeGeometry(0.012, 0.032, 5);
  beak.rotateX(Math.PI * 0.5);
  beak.translate(0, 0.106, 0.112);
  put(beak, PAL.saffron, 1.0);
}

/**
 * Stacked split firewood billets resting cleanly inside a frame or ground pile.
 */
export function addLogPile(b, xC, y0, zC, cols = 4, rows = 3, logLen = 0.62, rLog = 0.058, rotY = 0) {
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(xC, y0, zC),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  for (let row = 0; row < rows; row++) {
    const n = cols - row;
    for (let c = 0; c < n; c++) {
      const lx = (c - (n - 1) * 0.5) * (rLog * 2.04);
      const ly = rLog + row * (rLog * 1.72);
      const g = new THREE.CylinderGeometry(rLog * 0.94, rLog, logLen, 7);
      g.rotateX(Math.PI * 0.5);
      g.translate(lx, ly, (hash(row * 13 + c * 7) - 0.5) * 0.04);
      g.applyMatrix4(mat);
      g.computeVertexNormals();
      const hex = (row + c) % 2 === 0 ? PAL.oakLight : PAL.oakMid;
      b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(hex, 0.94 + hash(row * 5 + c) * 0.12) });
    }
  }
}

/**
 * Wrought-iron glowing lantern seated on a wall bracket or plinth.
 */
export function addIronLantern(b, x, y0, z, scale = 1) {
  b.boxY(0.14 * scale, y0, y0 + 0.032 * scale, 0.14 * scale, PAL.iron, x, z, 0, 'metal');
  b.boxY(0.088 * scale, y0 + 0.052 * scale, y0 + 0.21 * scale, 0.088 * scale, PAL.candle, x, z, 0, 'emissive');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.boxY(0.022 * scale, y0 + 0.015 * scale, y0 + 0.23 * scale, 0.022 * scale, PAL.iron, x + sx * 0.062 * scale, z + sz * 0.062 * scale, 0, 'metal');
  }
  b.cone(0.115 * scale, 0.09 * scale, 4, PAL.iron, x, y0 + 0.275 * scale, z, 0, Math.PI * 0.25, 0, 'metal');
}

/**
 * Lathe-turned brass candlestick + tall wax taper + glowing flame tear.
 */
export function addCandlestick(b, x, y0, z, scale = 1) {
  const pts = [
    [0.001, 0], [0.056, 0], [0.048, 0.025], [0.018, 0.06],
    [0.028, 0.11], [0.016, 0.15], [0.042, 0.18], [0.022, 0.19], [0.001, 0.17],
  ].map(([r, py]) => [r * scale, py * scale]);
  b.lathe(pts, 10, PAL.brass, x, y0, z, 0, 0, 0, 'metal');
  b.cylY(0.018 * scale, 0.020 * scale, y0 + 0.14 * scale, y0 + 0.34 * scale, 7, PAL.linen, x, z);
  b.ico(0.026 * scale, PAL.candle, x, y0 + 0.375 * scale, z, 0.8, 1.45, 0.8, 0, 0, 0, 'emissive');
}

/**
 * Shuttered medieval leaded window (zero Z-fighting: split flush cross-mullions, >= 16mm clear of glass!).
 */
export function addSmallWindow(b, x, y, zWall, w, h, side = 1, axis = 'z') {
  const hw = w * 0.5, hh = h * 0.5;
  const put = (lw, lh, ld, hex, lx, ly, lOut, bucket = 'matte') => {
    if (axis === 'z') b.box(lw, lh, ld, hex, x + lx, y + ly, zWall + side * lOut, 0, bucket);
    else b.box(ld, lh, lw, hex, zWall + side * lOut, y + ly, x + lx, 0, bucket);
  };
  put(0.06, h - 0.04, 0.11, PAL.oakDark, -(hw + 0.03), 0, 0.020);
  put(0.06, h - 0.04, 0.11, PAL.oakDark, hw + 0.03, 0, 0.020);
  put(w + 0.16, 0.065, 0.13, PAL.oakDark, 0, hh + 0.038, 0.024);
  put(w + 0.18, 0.065, 0.15, PAL.quoins[0], 0, -(hh + 0.038), 0.030);
  put(w - 0.05, h - 0.05, 0.030, PAL.candle, 0, 0, 0.008, 'emissive');
  // Flush non-overlapping vertical & split-left/right horizontal mullions (depth [-0.042, +0.062]: >= 22mm clear of glass/walls & 1-hop grounded!)
  put(0.032, h - 0.06, 0.104, PAL.oakDark, 0, 0, 0.010);
  const segW = Math.max(0.04, hw - 0.055);
  put(segW, 0.030, 0.104, PAL.oakDark, -(0.024 + segW * 0.5), 0, 0.010);
  put(segW, 0.030, 0.104, PAL.oakDark, 0.024 + segW * 0.5, 0, 0.010);
}
