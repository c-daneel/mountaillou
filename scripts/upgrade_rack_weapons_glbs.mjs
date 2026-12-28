/**
 * Montaillou — Rack Weapon & Smithy Bellows GLB Geometry Upgrader
 * ----------------------------------------------------------------
 * Replaces crude 12-triangle rectangular BoxGeometry halberd heads (and blocky
 * indoor rack sword blades) across the 4 blacksmith & watch-barracks GLBs with
 * sculpted Gothic crescent halberd heads (curved crescent axe blade with
 * armorer's cutout, curved rear fluke, forged socket/langets/brass rivets, and
 * 4-faceted diamond spear spike) and diamond-bevel longsword blades.
 * Also grounds the 6 floating bellows brass rivets and vertical iron bellows
 * pull-rod flush onto the sloping wooden bellows lid in terrain_smithy_forge.glb.
 *
 * Preserves all non-metal Draco primitives (VCol_emissive, VCol_matte, VCol_water)
 * byte-for-byte and rewrites only Merged_metal as clean uncompressed FLOAT32 VEC3
 * (POSITION, NORMAL, COLOR_0 linear RGB) + UINT16/UINT32 indices.
 * 100% idempotent — safe to run repeatedly.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import * as THREE from 'three';

const require = createRequire(import.meta.url);
const ROOT = 'D:/Montaillou';
const MODELS_DIR = path.join(ROOT, 'models');
const DRACO_JS = path.join(ROOT, 'node_modules/three/examples/jsm/libs/draco/draco_decoder.js');

async function loadDracoDecoder() {
  const ctx = {
    console, Math, Int8Array, Uint8Array, Int16Array, Uint16Array,
    Int32Array, Uint32Array, Float32Array, Float64Array, ArrayBuffer, DataView,
    WebAssembly, Promise, process, Buffer, require, __dirname: path.dirname(DRACO_JS),
  };
  vm.runInNewContext(fs.readFileSync(DRACO_JS, 'utf8'), ctx);
  return ctx.DracoDecoderModule({});
}

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546C67) throw new Error(`Not a GLB: ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binChunkStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binChunkStart);
  const bin = buf.subarray(binChunkStart + 8, binChunkStart + 8 + binLen);
  return { gltf, bin };
}

function readAccessorArray(gltf, bin, accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const numComps = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : 4;
  const byteOff = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const total = acc.count * numComps;
  if (acc.componentType === 5126) {
    const out = new Float32Array(total);
    for (let i = 0; i < total; i++) out[i] = bin.readFloatLE(byteOff + i * 4);
    return out;
  }
  if (acc.componentType === 5123) {
    const out = new Uint32Array(total);
    for (let i = 0; i < total; i++) out[i] = bin.readUInt16LE(byteOff + i * 2);
    return out;
  }
  if (acc.componentType === 5125) {
    const out = new Uint32Array(total);
    for (let i = 0; i < total; i++) out[i] = bin.readUInt32LE(byteOff + i * 4);
    return out;
  }
  throw new Error(`Unsupported accessor componentType ${acc.componentType}`);
}

function decodePrimitive(dm, gltf, bin, prim) {
  const ext = prim.extensions?.KHR_draco_mesh_compression;
  if (!ext) {
    const pos = readAccessorArray(gltf, bin, prim.attributes.POSITION);
    const nrm = readAccessorArray(gltf, bin, prim.attributes.NORMAL);
    const col = readAccessorArray(gltf, bin, prim.attributes.COLOR_0);
    const idx = readAccessorArray(gltf, bin, prim.indices);
    return { pos, nrm, col, idx };
  }
  const bv = gltf.bufferViews[ext.bufferView];
  const slice = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
  const decoder = new dm.Decoder();
  const dbuf = new dm.DecoderBuffer();
  const dracoGeom = new dm.Mesh();
  dbuf.Init(new Int8Array(slice.buffer, slice.byteOffset, slice.byteLength), slice.byteLength);
  const status = decoder.DecodeBufferToMesh(dbuf, dracoGeom);
  if (!status.ok()) throw new Error(`Draco decode failed: ${status.error_msg()}`);

  const numPts = dracoGeom.num_points();
  const numFaces = dracoGeom.num_faces();
  const readVec3 = (uid) => {
    const attr = decoder.GetAttributeByUniqueId(dracoGeom, uid);
    const arr = new dm.DracoFloat32Array();
    decoder.GetAttributeFloatForAllPoints(dracoGeom, attr, arr);
    const stride = attr.num_components();
    const out = new Float32Array(numPts * 3);
    for (let i = 0; i < numPts; i++) {
      out[i * 3] = arr.GetValue(i * stride);
      out[i * 3 + 1] = arr.GetValue(i * stride + 1);
      out[i * 3 + 2] = arr.GetValue(i * stride + 2);
    }
    dm.destroy(arr);
    return out;
  };
  const pos = readVec3(ext.attributes.POSITION);
  const nrm = readVec3(ext.attributes.NORMAL);
  const col = readVec3(ext.attributes.COLOR_0);
  const idx = new Uint32Array(numFaces * 3);
  const ia = new dm.DracoInt32Array();
  for (let f = 0; f < numFaces; f++) {
    decoder.GetFaceFromMesh(dracoGeom, f, ia);
    idx[f * 3] = ia.GetValue(0);
    idx[f * 3 + 1] = ia.GetValue(1);
    idx[f * 3 + 2] = ia.GetValue(2);
  }
  dm.destroy(ia);
  dm.destroy(dracoGeom);
  dm.destroy(dbuf);
  dm.destroy(decoder);
  return { pos, nrm, col, idx };
}

function extractWeldedIslands(mesh) {
  const { pos, idx } = mesh;
  const n = pos.length / 3;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[b] = a; };
  const weld = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 500)},${Math.round(pos[i * 3 + 1] * 500)},${Math.round(pos[i * 3 + 2] * 500)}`;
    const prev = weld.get(k);
    if (prev !== undefined) union(prev, i);
    else weld.set(k, i);
  }
  for (let t = 0; t + 2 < idx.length; t += 3) {
    union(idx[t], idx[t + 1]);
    union(idx[t + 1], idx[t + 2]);
  }
  const byRoot = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let isl = byRoot.get(r);
    if (!isl) {
      isl = {
        root: r, verts: [], tris: [],
        minX: Infinity, maxX: -Infinity,
        minY: Infinity, maxY: -Infinity,
        minZ: Infinity, maxZ: -Infinity,
      };
      byRoot.set(r, isl);
    }
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    isl.verts.push(i);
    if (x < isl.minX) isl.minX = x; if (x > isl.maxX) isl.maxX = x;
    if (y < isl.minY) isl.minY = y; if (y > isl.maxY) isl.maxY = y;
    if (z < isl.minZ) isl.minZ = z; if (z > isl.maxZ) isl.maxZ = z;
  }
  for (let t = 0; t + 2 < idx.length; t += 3) {
    byRoot.get(find(idx[t])).tris.push(t);
  }
  return Array.from(byRoot.values());
}

function rebuildMeshFromKeptIslands(mesh, keptIslands, extraParts) {
  const newPos = [];
  const newNrm = [];
  const newCol = [];
  const newIdx = [];
  const remap = new Int32Array(mesh.pos.length / 3).fill(-1);

  for (const isl of keptIslands) {
    for (const v of isl.verts) {
      remap[v] = newPos.length / 3;
      newPos.push(mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]);
      newNrm.push(mesh.nrm[v * 3], mesh.nrm[v * 3 + 1], mesh.nrm[v * 3 + 2]);
      newCol.push(mesh.col[v * 3], mesh.col[v * 3 + 1], mesh.col[v * 3 + 2]);
    }
    for (const t of isl.tris) {
      newIdx.push(remap[mesh.idx[t]], remap[mesh.idx[t + 1]], remap[mesh.idx[t + 2]]);
    }
  }

  for (const part of extraParts) {
    const base = newPos.length / 3;
    const { pos, nrm, col, idx } = part;
    for (let i = 0; i < pos.length; i++) newPos.push(pos[i]);
    for (let i = 0; i < nrm.length; i++) newNrm.push(nrm[i]);
    for (let i = 0; i < col.length; i++) newCol.push(col[i]);
    for (let i = 0; i < idx.length; i++) newIdx.push(base + idx[i]);
  }

  return {
    pos: new Float32Array(newPos),
    nrm: new Float32Array(newNrm),
    col: new Float32Array(newCol),
    idx: new Uint32Array(newIdx),
  };
}

function geoToPart(rawGeo, matrix, colorFn, forceFlat = true) {
  let g = rawGeo.clone();
  if (forceFlat && g.index) g = g.toNonIndexed();
  g.applyMatrix4(matrix);
  g.computeVertexNormals();
  const pa = g.getAttribute('position');
  const na = g.getAttribute('normal');
  const n = pa.count;
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const inv = matrix.clone().invert();
  const lv = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    nrm[i * 3] = na.getX(i); nrm[i * 3 + 1] = na.getY(i); nrm[i * 3 + 2] = na.getZ(i);
    lv.set(x, y, z).applyMatrix4(inv);
    const c = typeof colorFn === 'function' ? colorFn(lv.x, lv.y, lv.z) : colorFn;
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  let idx;
  if (g.index) {
    const ix = g.index;
    idx = new Uint32Array(ix.count);
    for (let i = 0; i < ix.count; i++) idx[i] = ix.getX(i);
  } else {
    idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
  }
  g.dispose();
  return { pos, nrm, col, idx };
}

function lerp3(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function buildDiamondSpikeGeo(yBase, yShoulder, yTip, halfW, halfT) {
  const b0 = [0, yBase, halfT], b1 = [halfW * 0.85, yBase, 0], b2 = [0, yBase, -halfT], b3 = [-halfW * 0.85, yBase, 0];
  const m0 = [0, yShoulder, halfT * 1.15], m1 = [halfW, yShoulder, 0], m2 = [0, yShoulder, -halfT * 1.15], m3 = [-halfW, yShoulder, 0];
  const tip = [0, yTip, 0];
  const p = [];
  const pushTri = (a, b, c) => { p.push(...a, ...b, ...c); };
  const rings = [[b0, b1, m0, m1], [b1, b2, m1, m2], [b2, b3, m2, m3], [b3, b0, m3, m0]];
  for (const [q0, q1, q2, q3] of rings) {
    pushTri(q0, q1, q3);
    pushTri(q0, q3, q2);
  }
  pushTri(m0, m1, tip);
  pushTri(m1, m2, tip);
  pushTri(m2, m3, tip);
  pushTri(m3, m0, tip);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return geo;
}

function buildGothicHalberdHead({
  shaftBot,
  shaftTop,
  axeDir,
  scale = 1.0,
  headOffsetY = -0.06,
  includeCollar = true,
  flukeScale = 1.0,
}) {
  const bot = new THREE.Vector3(...shaftBot);
  const top = new THREE.Vector3(...shaftTop);
  const u = top.clone().sub(bot).normalize();
  const rawF = new THREE.Vector3(...axeDir);
  const f = rawF.addScaledVector(u, -rawF.dot(u)).normalize();
  const n = new THREE.Vector3().crossVectors(f, u).normalize();
  const origin = top.clone().addScaledVector(u, headOffsetY);
  const basis = new THREE.Matrix4().makeBasis(f, u, n).setPosition(origin);

  const sc = scale;
  const parts = [];
  const colDarkSteel = [0.06, 0.07, 0.085];
  const colIron = [0.04, 0.045, 0.055];
  const colBrass = [0.68, 0.43, 0.065];
  const colForgedFlat = [0.24, 0.27, 0.31];
  const colKeenEdge = [0.56, 0.61, 0.68];

  // 1. Forged dark-steel socket sleeve wrapping the upper shaft
  const sockGeo = new THREE.CylinderGeometry(0.022 * sc, 0.025 * sc, 0.25 * sc, 8);
  sockGeo.translate(0, 0.0, 0);
  parts.push(geoToPart(sockGeo, basis, colDarkSteel, false));
  sockGeo.dispose();

  // 2. Side langet reinforcement straps + 4 brass rivets
  for (const s of [-1, 1]) {
    const langet = new THREE.BoxGeometry(0.015 * sc, 0.25 * sc, 0.007 * sc);
    langet.translate(0, -0.155 * sc, s * 0.022 * sc);
    parts.push(geoToPart(langet, basis, colIron, true));
    langet.dispose();
    for (const ry of [-0.095, -0.175, -0.245]) {
      const riv = new THREE.OctahedronGeometry(0.0055 * sc, 0);
      riv.translate(0, ry * sc, s * 0.026 * sc);
      parts.push(geoToPart(riv, basis, colBrass, true));
      riv.dispose();
    }
  }

  // 3. Upper brass collar ring at spear-spike base
  if (includeCollar) {
    const collar = new THREE.CylinderGeometry(0.024 * sc, 0.029 * sc, 0.036 * sc, 10);
    collar.translate(0, 0.132 * sc, 0);
    parts.push(geoToPart(collar, basis, colBrass, false));
    collar.dispose();
  }

  // 4. Curved Gothic Crescent Axe Blade (+f) with armorer's eyelet cutout
  const axeShape = new THREE.Shape();
  axeShape.moveTo(0.014 * sc, -0.092 * sc);
  axeShape.quadraticCurveTo(0.094 * sc, -0.104 * sc, 0.176 * sc, -0.174 * sc);
  axeShape.quadraticCurveTo(0.228 * sc, -0.026 * sc, 0.232 * sc,  0.162 * sc);
  axeShape.quadraticCurveTo(0.114 * sc,  0.094 * sc, 0.014 * sc,  0.090 * sc);
  axeShape.closePath();
  const eyelet = new THREE.Path();
  eyelet.absellipse(0.086 * sc, 0.002 * sc, 0.021 * sc, 0.031 * sc, 0, Math.PI * 2, false, 0);
  axeShape.holes.push(eyelet);

  const axeGeo = new THREE.ExtrudeGeometry(axeShape, {
    curveSegments: 14,
    depth: 0.011 * sc,
    bevelEnabled: true,
    bevelThickness: 0.0045 * sc,
    bevelSize: 0.0045 * sc,
    bevelSegments: 1,
  });
  axeGeo.translate(0, 0, -0.0055 * sc);
  parts.push(geoToPart(axeGeo, basis, (lx) => {
    const t = Math.max(0, Math.min(1, (lx - 0.03 * sc) / (0.19 * sc)));
    return lerp3(colForgedFlat, colKeenEdge, t * t * (3 - 2 * t));
  }, true));
  axeGeo.dispose();

  // 5. Curved Gothic Rear Fluke / Beak (-f)
  const fs = sc * flukeScale;
  const flukeShape = new THREE.Shape();
  flukeShape.moveTo(-0.014 * sc, 0.058 * sc);
  flukeShape.quadraticCurveTo(-0.106 * fs, 0.044 * sc, -0.168 * fs, -0.068 * sc);
  flukeShape.quadraticCurveTo(-0.088 * fs, -0.022 * sc, -0.014 * sc, -0.040 * sc);
  flukeShape.closePath();

  const flukeGeo = new THREE.ExtrudeGeometry(flukeShape, {
    curveSegments: 12,
    depth: 0.010 * sc,
    bevelEnabled: true,
    bevelThickness: 0.0035 * sc,
    bevelSize: 0.0035 * sc,
    bevelSegments: 1,
  });
  flukeGeo.translate(0, 0, -0.005 * sc);
  parts.push(geoToPart(flukeGeo, basis, (lx) => {
    const t = Math.max(0, Math.min(1, (-lx - 0.025 * fs) / (0.14 * fs)));
    return lerp3(colForgedFlat, [0.50, 0.55, 0.62], t);
  }, true));
  flukeGeo.dispose();

  // 6. Four-Faceted Diamond Spear Spike (+u)
  const spikeGeo = buildDiamondSpikeGeo(0.142 * sc, 0.228 * sc, 0.485 * sc, 0.024 * sc, 0.010 * sc);
  parts.push(geoToPart(spikeGeo, basis, (_lx, ly) => {
    const t = Math.max(0, Math.min(1, (ly - 0.14 * sc) / (0.34 * sc)));
    return lerp3([0.36, 0.40, 0.46], colKeenEdge, t);
  }, true));
  spikeGeo.dispose();

  return parts;
}

function buildDiamondSwordBlade({ basePos, tipPos, widthDir, width = 0.066, thick = 0.018 }) {
  const b = new THREE.Vector3(...basePos);
  const t = new THREE.Vector3(...tipPos);
  const len = b.distanceTo(t);
  const u = t.clone().sub(b).normalize();
  const rawW = new THREE.Vector3(...widthDir);
  const w = rawW.addScaledVector(u, -rawW.dot(u)).normalize();
  const n = new THREE.Vector3().crossVectors(w, u).normalize();
  const basis = new THREE.Matrix4().makeBasis(w, u, n).setPosition(b);

  const hw0 = width * 0.5;
  const hw1 = width * 0.40;
  const ht0 = thick * 0.5;
  const ht1 = thick * 0.38;
  const yMid = len * 0.80;

  const r0 = [[0, 0, ht0], [hw0, 0, 0], [0, 0, -ht0], [-hw0, 0, 0]];
  const r1 = [[0, yMid, ht1], [hw1, yMid, 0], [0, yMid, -ht1], [-hw1, yMid, 0]];
  const apex = [0, len, 0];
  const p = [];
  const pushTri = (q0, q1, q2) => { p.push(...q0, ...q1, ...q2); };
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    pushTri(r0[i], r0[j], r1[j]);
    pushTri(r0[i], r1[j], r1[i]);
    pushTri(r1[i], r1[j], apex);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const part = geoToPart(geo, basis, (lx, ly) => {
    const edge = Math.min(1, Math.abs(lx) / Math.max(0.001, hw0));
    const tipBoost = Math.max(0, (ly / len - 0.5) * 0.35);
    return lerp3([0.38, 0.41, 0.46], [0.64, 0.68, 0.74], Math.min(1, edge * 0.85 + tipBoost));
  }, true);
  geo.dispose();
  return [part];
}

function sampleSurfaceMaxY(matteMesh, x, z, regionFilter) {
  const { pos, idx } = matteMesh;
  let bestY = -Infinity;
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    const x0 = pos[i0 * 3], y0 = pos[i0 * 3 + 1], z0 = pos[i0 * 3 + 2];
    const x1 = pos[i1 * 3], y1 = pos[i1 * 3 + 1], z1 = pos[i1 * 3 + 2];
    const x2 = pos[i2 * 3], y2 = pos[i2 * 3 + 1], z2 = pos[i2 * 3 + 2];
    if (!regionFilter(x0, y0, z0, x1, y1, z1, x2, y2, z2)) continue;
    const minX = Math.min(x0, x1, x2) - 0.002, maxX = Math.max(x0, x1, x2) + 0.002;
    const minZ = Math.min(z0, z1, z2) - 0.002, maxZ = Math.max(z0, z1, z2) + 0.002;
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
    // Barycentric coordinates in XZ
    const denom = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
    if (Math.abs(denom) < 1e-8) continue;
    const a = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / denom;
    const b = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / denom;
    const c = 1 - a - b;
    if (a >= -0.01 && b >= -0.01 && c >= -0.01) {
      const y = a * y0 + b * y1 + c * y2;
      if (y > bestY) bestY = y;
    }
  }
  return bestY;
}

function writePatchedGlb(filePath, gltf, origBin, metalMeshIdx, newMetal) {
  // Compact & rebuild binary buffer: preserve all non-metal bufferViews untouched
  const outChunks = [];
  let byteCursor = 0;
  const pushBuf = (raw, target) => {
    const pad = (4 - (byteCursor % 4)) % 4;
    if (pad) { outChunks.push(Buffer.alloc(pad)); byteCursor += pad; }
    const byteOffset = byteCursor;
    outChunks.push(raw);
    byteCursor += raw.length;
    const bv = { buffer: 0, byteOffset, byteLength: raw.length };
    if (target) bv.target = target;
    return bv;
  };

  const metalPrim = gltf.meshes[metalMeshIdx].primitives[0];
  const oldMetalBv = metalPrim.extensions?.KHR_draco_mesh_compression?.bufferView;
  const oldMetalAccs = new Set([
    metalPrim.attributes.POSITION,
    metalPrim.attributes.NORMAL,
    metalPrim.attributes.COLOR_0,
    metalPrim.indices,
  ]);
  const oldMetalBvs = new Set();
  if (oldMetalBv !== undefined) oldMetalBvs.add(oldMetalBv);
  for (const ai of oldMetalAccs) {
    if (ai !== undefined && gltf.accessors[ai]?.bufferView !== undefined) {
      oldMetalBvs.add(gltf.accessors[ai].bufferView);
    }
  }

  const newBvs = [];
  const bvRemap = new Map();
  gltf.bufferViews.forEach((bv, idx) => {
    if (oldMetalBvs.has(idx)) return;
    const slice = origBin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const copied = Buffer.from(slice);
    const newBv = pushBuf(copied, bv.target);
    if (bv.byteStride !== undefined) newBv.byteStride = bv.byteStride;
    bvRemap.set(idx, newBvs.length);
    newBvs.push(newBv);
  });

  // Remap remaining Draco & accessor bufferView references
  gltf.meshes.forEach((m, mi) => {
    if (mi === metalMeshIdx) return;
    for (const pr of m.primitives) {
      const ext = pr.extensions?.KHR_draco_mesh_compression;
      if (ext && bvRemap.has(ext.bufferView)) ext.bufferView = bvRemap.get(ext.bufferView);
    }
  });
  gltf.accessors.forEach((acc, ai) => {
    if (oldMetalAccs.has(ai)) return;
    if (acc.bufferView !== undefined && bvRemap.has(acc.bufferView)) {
      acc.bufferView = bvRemap.get(acc.bufferView);
    }
  });

  // Append uncompressed FLOAT32 VEC3 buffers for Merged_metal
  const vCount = newMetal.pos.length / 3;
  const iCount = newMetal.idx.length;
  const useU16 = vCount < 65535;
  const idxTyped = useU16 ? Uint16Array.from(newMetal.idx) : newMetal.idx;

  const posBuf = Buffer.from(newMetal.pos.buffer, newMetal.pos.byteOffset, newMetal.pos.byteLength);
  const nrmBuf = Buffer.from(newMetal.nrm.buffer, newMetal.nrm.byteOffset, newMetal.nrm.byteLength);
  const colBuf = Buffer.from(newMetal.col.buffer, newMetal.col.byteOffset, newMetal.col.byteLength);
  const idxBuf = Buffer.from(idxTyped.buffer, idxTyped.byteOffset, idxTyped.byteLength);

  const bvPos = newBvs.length; newBvs.push(pushBuf(posBuf, 34962));
  const bvNrm = newBvs.length; newBvs.push(pushBuf(nrmBuf, 34962));
  const bvCol = newBvs.length; newBvs.push(pushBuf(colBuf, 34962));
  const bvIdx = newBvs.length; newBvs.push(pushBuf(idxBuf, 34963));

  const minP = [Infinity, Infinity, Infinity];
  const maxP = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vCount; i++) {
    for (let k = 0; k < 3; k++) {
      const v = newMetal.pos[i * 3 + k];
      if (v < minP[k]) minP[k] = v;
      if (v > maxP[k]) maxP[k] = v;
    }
  }

  gltf.accessors[metalPrim.attributes.POSITION] = {
    bufferView: bvPos, componentType: 5126, count: vCount, type: 'VEC3', min: minP, max: maxP,
  };
  gltf.accessors[metalPrim.attributes.NORMAL] = {
    bufferView: bvNrm, componentType: 5126, count: vCount, type: 'VEC3',
  };
  gltf.accessors[metalPrim.attributes.COLOR_0] = {
    bufferView: bvCol, componentType: 5126, count: vCount, type: 'VEC3',
  };
  gltf.accessors[metalPrim.indices] = {
    bufferView: bvIdx, componentType: useU16 ? 5123 : 5125, count: iCount, type: 'SCALAR',
  };

  if (metalPrim.extensions) {
    delete metalPrim.extensions.KHR_draco_mesh_compression;
    if (Object.keys(metalPrim.extensions).length === 0) delete metalPrim.extensions;
  }

  const endPad = (4 - (byteCursor % 4)) % 4;
  if (endPad) { outChunks.push(Buffer.alloc(endPad)); byteCursor += endPad; }
  const finalBin = Buffer.concat(outChunks);

  gltf.bufferViews = newBvs;
  gltf.buffers = [{ byteLength: finalBin.length }];

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + finalBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546C67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jHdr = Buffer.alloc(8);
  jHdr.writeUInt32LE(jsonBuf.length, 0);
  jHdr.writeUInt32LE(0x4E4F534A, 4);

  const bHdr = Buffer.alloc(8);
  bHdr.writeUInt32LE(finalBin.length, 0);
  bHdr.writeUInt32LE(0x004E4942, 4);

  fs.writeFileSync(filePath, Buffer.concat([header, jHdr, jsonBuf, bHdr, finalBin]));
  return { totalLen, vCount, tris: iCount / 3, minP, maxP };
}

function findMeshIndexByMat(gltf, matName) {
  return gltf.meshes.findIndex((m) => gltf.materials[m.primitives[0].material]?.name === matName);
}

async function upgradeTerrainSmithyForge(dm) {
  const filePath = path.join(MODELS_DIR, 'terrain_smithy_forge.glb');
  const { gltf, bin } = parseGlb(filePath);
  const matteIdx = findMeshIndexByMat(gltf, 'VCol_matte');
  const metalIdx = findMeshIndexByMat(gltf, 'VCol_metal');
  const matte = decodePrimitive(dm, gltf, bin, gltf.meshes[matteIdx].primitives[0]);
  const metal = decodePrimitive(dm, gltf, bin, gltf.meshes[metalIdx].primitives[0]);

  const bellowsTopY = (x, z) => sampleSurfaceMaxY(
    matte, x, z,
    (x0, y0, z0, x1, y1, z1, x2, y2, z2) =>
      Math.min(x0, x1, x2) > 0.04 && Math.max(x0, x1, x2) < 0.64 &&
      Math.min(y0, y1, y2) > 1.05 && Math.max(y0, y1, y2) < 1.24 &&
      Math.min(z0, z1, z2) > -0.60 && Math.max(z0, z1, z2) < -0.12
  );

  const islands = extractWeldedIslands(metal);
  let removedHalberd = 0;
  let groundedRivets = 0;
  let groundedRod = 0;
  const kept = [];

  for (const isl of islands) {
    // 1. Strip old blocky halberd head (or previous replacement) while preserving right sword pommel & rack bracket
    const isSwordPommel = isl.maxY < 1.165 && isl.maxX < 0.88;
    const isRackBracket = isl.maxY < 1.115 && isl.minY < 1.06 && isl.maxX > 1.03;
    const isHalberdHead = isl.minX > 0.74 && isl.minY > 1.05 && isl.minZ > 0.60 && !isSwordPommel && !isRackBracket;
    if (isHalberdHead) {
      removedHalberd++;
      continue;
    }

    // 2. Snap the 6 floating brass bellows rivets flush onto the sloping wooden bellows lid
    const isBellowsRivet =
      isl.maxZ < -0.10 && isl.minZ > -0.60 &&
      isl.minX > 0.10 && isl.maxX < 0.56 &&
      isl.minY > 1.02 && isl.maxY < 1.24 &&
      (isl.maxX - isl.minX) < 0.05 && (isl.maxZ - isl.minZ) < 0.05;
    if (isBellowsRivet) {
      const cx = (isl.minX + isl.maxX) * 0.5;
      const cz = (isl.minZ + isl.maxZ) * 0.5;
      const surfY = bellowsTopY(cx, cz);
      if (Number.isFinite(surfY)) {
        const targetMinY = surfY - 0.005;
        const dy = targetMinY - isl.minY;
        for (const v of isl.verts) metal.pos[v * 3 + 1] += dy;
        isl.minY += dy; isl.maxY += dy;
        groundedRivets++;
      }
    }

    // 3. Extend bottom of floating vertical iron bellows pull-rod down into the bellows lid
    const isBellowsRod =
      isl.minX > 0.34 && isl.maxX < 0.38 &&
      isl.minZ > -0.38 && isl.maxZ < -0.34 &&
      isl.maxY > 1.40 && isl.minY > 1.05 && isl.minY < 1.22;
    if (isBellowsRod) {
      const surfY = bellowsTopY(0.36, -0.36);
      if (Number.isFinite(surfY)) {
        const targetBotY = surfY - 0.012;
        const threshold = isl.minY + 0.02;
        for (const v of isl.verts) {
          if (metal.pos[v * 3 + 1] <= threshold) metal.pos[v * 3 + 1] = targetBotY;
        }
        groundedRod++;
      }
    }

    kept.push(isl);
  }

  // Sculpted Gothic halberd head seated cleanly on the leaning wooden shaft
  const halberdParts = buildGothicHalberdHead({
    shaftBot: [0.9640, 0.1899, 0.7495],
    shaftTop: [1.0086, 1.3962, 0.6707],
    axeDir: [-1, 0, 0],
    scale: 0.88,
    headOffsetY: -0.058,
    includeCollar: true,
  });

  const newMetal = rebuildMeshFromKeptIslands(metal, kept, halberdParts);
  const res = writePatchedGlb(filePath, gltf, bin, metalIdx, newMetal);
  console.log(`terrain_smithy_forge.glb: removed=${removedHalberd} halberd islands, groundedRivets=${groundedRivets}, groundedRod=${groundedRod} -> ${res.vCount} verts, ${res.tris} tris (${(res.totalLen / 1024).toFixed(1)} KB)`);
}

async function upgradeIntBlacksmithSmithy(dm) {
  const filePath = path.join(MODELS_DIR, 'int_blacksmith_smithy.glb');
  const { gltf, bin } = parseGlb(filePath);
  const metalIdx = findMeshIndexByMat(gltf, 'VCol_metal');
  const metal = decodePrimitive(dm, gltf, bin, gltf.meshes[metalIdx].primitives[0]);
  const islands = extractWeldedIslands(metal);

  let removedPolearms = 0;
  let removedSwords = 0;
  const kept = [];

  for (const isl of islands) {
    const isPolearmHead =
      isl.maxX < -3.82 && isl.minX > -4.38 &&
      isl.minY > 1.72 && isl.maxY < 2.68 &&
      isl.minZ > -1.32 && isl.maxZ < -0.94;
    if (isPolearmHead) {
      removedPolearms++;
      continue;
    }

    const isRackSwordBlade =
      isl.maxX < -3.88 && isl.minX > -4.15 &&
      isl.minY > 0.315 && isl.maxY < 1.44 &&
      isl.minZ > -0.78 && isl.maxZ < -0.06 &&
      (isl.maxZ - isl.minZ) < 0.12;
    if (isRackSwordBlade) {
      removedSwords++;
      continue;
    }

    kept.push(isl);
  }

  const extras = [];
  for (const z of [-1.240, -1.020]) {
    extras.push(...buildGothicHalberdHead({
      shaftBot: [-3.9161, 0.1052, z],
      shaftTop: [-4.1236, 2.1749, z],
      axeDir: [1, 0, 0],
      scale: 0.92,
      headOffsetY: -0.145,
      includeCollar: true,
      flukeScale: 0.85,
    }));
  }
  for (const z of [-0.720, -0.420, -0.120]) {
    extras.push(...buildDiamondSwordBlade({
      basePos: [-3.911, 0.335, z],
      tipPos: [-4.056, 1.385, z],
      widthDir: [0, 0, 1],
      width: 0.066,
      thick: 0.018,
    }));
  }

  const newMetal = rebuildMeshFromKeptIslands(metal, kept, extras);
  const res = writePatchedGlb(filePath, gltf, bin, metalIdx, newMetal);
  console.log(`int_blacksmith_smithy.glb: removed=${removedPolearms} polearm + ${removedSwords} sword islands -> ${res.vCount} verts, ${res.tris} tris (${(res.totalLen / 1024).toFixed(1)} KB)`);
}

async function upgradeValfoixWatchBarracks(dm) {
  const filePath = path.join(MODELS_DIR, 'bldg_valfoix_watch_barracks.glb');
  const { gltf, bin } = parseGlb(filePath);
  const metalIdx = findMeshIndexByMat(gltf, 'VCol_metal');
  const metal = decodePrimitive(dm, gltf, bin, gltf.meshes[metalIdx].primitives[0]);
  const islands = extractWeldedIslands(metal);

  let removedHalberds = 0;
  const kept = [];

  for (const isl of islands) {
    const cx = (isl.minX + isl.maxX) * 0.5;
    const isSpearTip =
      (Math.abs(cx + 1.16) < 0.032 || Math.abs(cx + 0.84) < 0.032) &&
      (isl.maxX - isl.minX) < 0.06 && isl.minY > 1.40;
    const isBarracksHalberd =
      isl.minZ > 1.24 && isl.maxZ < 1.38 &&
      isl.maxX < -0.50 && isl.minX > -1.32 &&
      isl.minY > 1.24 && isl.maxY < 1.88 &&
      !isSpearTip;
    if (isBarracksHalberd) {
      removedHalberds++;
      continue;
    }
    kept.push(isl);
  }

  const extras = [];
  for (const x of [-1.000, -0.680]) {
    extras.push(...buildGothicHalberdHead({
      shaftBot: [x, 0.3299, 1.4101],
      shaftTop: [x, 1.5400, 1.3000],
      axeDir: [1, 0, 0],
      scale: 0.52,
      headOffsetY: -0.055,
      includeCollar: true,
      flukeScale: 0.80,
    }));
  }

  const newMetal = rebuildMeshFromKeptIslands(metal, kept, extras);
  const res = writePatchedGlb(filePath, gltf, bin, metalIdx, newMetal);
  console.log(`bldg_valfoix_watch_barracks.glb: removed=${removedHalberds} halberd islands -> ${res.vCount} verts, ${res.tris} tris (${(res.totalLen / 1024).toFixed(1)} KB)`);
}

async function upgradeIntWatchBarracksToll(dm) {
  const filePath = path.join(MODELS_DIR, 'int_watch_barracks_toll.glb');
  const { gltf, bin } = parseGlb(filePath);
  const metalIdx = findMeshIndexByMat(gltf, 'VCol_metal');
  const metal = decodePrimitive(dm, gltf, bin, gltf.meshes[metalIdx].primitives[0]);
  const islands = extractWeldedIslands(metal);

  let removedHalberds = 0;
  const kept = [];

  for (const isl of islands) {
    const cx = (isl.minX + isl.maxX) * 0.5;
    const wx = isl.maxX - isl.minX;
    const isExistingBrassCollar = isl.minY < 2.075 && isl.maxY < 2.145 && wx > 0.045 && wx < 0.09;
    const isRackHalberd =
      isl.maxZ < -3.14 && isl.minZ > -3.34 &&
      isl.minY > 1.98 && isl.maxY < 2.82 &&
      Math.abs(cx) > 0.55 && Math.abs(cx) < 1.62 &&
      !isExistingBrassCollar;
    if (isRackHalberd) {
      removedHalberds++;
      continue;
    }
    kept.push(isl);
  }

  const extras = [];
  for (const x of [-1.350, -0.820, 0.820, 1.350]) {
    extras.push(...buildGothicHalberdHead({
      shaftBot: [x, 0.1756, -3.4508],
      shaftTop: [x, 2.3844, -3.2294],
      axeDir: [x < 0 ? 1 : -1, 0, 0],
      scale: 0.84,
      headOffsetY: -0.105,
      includeCollar: false,
      flukeScale: 0.86,
    }));
  }

  const newMetal = rebuildMeshFromKeptIslands(metal, kept, extras);
  const res = writePatchedGlb(filePath, gltf, bin, metalIdx, newMetal);
  console.log(`int_watch_barracks_toll.glb: removed=${removedHalberds} halberd islands -> ${res.vCount} verts, ${res.tris} tris (${(res.totalLen / 1024).toFixed(1)} KB)`);
}

async function main() {
  const dm = await loadDracoDecoder();
  await upgradeTerrainSmithyForge(dm);
  await upgradeIntBlacksmithSmithy(dm);
  await upgradeValfoixWatchBarracks(dm);
  await upgradeIntWatchBarracksToll(dm);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
