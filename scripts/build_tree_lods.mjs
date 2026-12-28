import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = path.join(ROOT, 'models');
const OUT_GLB = path.join(MODELS_DIR, 'trees_lod_pack.glb');

const TREE_ASSETS = [
  'terrain_pine_cluster', 'tree_alpine_cypress', 'tree_tall_larch_gold', 'tree_snow_dusted_spruce',
  'tree_windswept_crag_pine', 'tree_blighted_deadwood', 'tree_beech_canopy', 'tree_ancient_gnarled_oak',
  'terrain_oak_wheat', 'tree_crimson_maple', 'terrain_autumn_birch', 'tree_young_birch_sapling_grove',
  'tree_blossoming_apple_orchard', 'kit_weeping_willow_tree',
];

const simplifyMod = new SimplifyModifier();

function readGlbPrimitives(filePath) {
  const buf = fs.readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = buf.subarray(20 + jsonLen + 8);
  const readAcc = (idx) => {
    const a = json.accessors[idx], bv = json.bufferViews[a.bufferView];
    const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const Ctor = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
    const ab = bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + a.count * comps * Ctor.BYTES_PER_ELEMENT);
    return { arr: new Ctor(ab), norm: Boolean(a.normalized), comps, count: a.count };
  };
  const out = [];
  for (const m of json.meshes || []) {
    for (const pr of m.primitives || []) {
      const matName = pr.material !== undefined ? (json.materials[pr.material]?.name || 'VCol_matte') : 'VCol_matte';
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(readAcc(pr.attributes.POSITION).arr, 3));
      if (pr.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(readAcc(pr.attributes.NORMAL).arr, 3));
      if (pr.attributes.COLOR_0 !== undefined) {
        const { arr, norm, comps, count } = readAcc(pr.attributes.COLOR_0), div = norm ? 255 : 1;
        const c3 = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) { c3[i * 3] = arr[i * comps] / div; c3[i * 3 + 1] = arr[i * comps + 1] / div; c3[i * 3 + 2] = arr[i * comps + 2] / div; }
        g.setAttribute('color', new THREE.BufferAttribute(c3, 3));
      }
      g.setIndex(new THREE.BufferAttribute(readAcc(pr.indices).arr, 1));
      out.push({ matName, geo: g });
    }
  }
  return out;
}

// Match WorldStreamer.fixGlbGeometryDefects trunk-to-crown alignment so LOD0/LOD1/LOD2 trunks sit identically
function alignConiferTrunk(prims, assetName) {
  if (assetName !== 'tree_windswept_crag_pine' && assetName !== 'tree_snow_dusted_spruce') return;
  const bands = [0, 1, 2, 3, 4].map(() => ({ sx: 0, sz: 0, n: 0 }));
  const barkGeos = [];
  let crownTopY = 0;
  for (const pr of prims) {
    const pa = pr.geo.getAttribute('position'), ca = pr.geo.getAttribute('color');
    const isFlock = pr.matName.toLowerCase().includes('flock');
    let hasBark = false;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), r = ca ? ca.getX(i) : 0, g = ca ? ca.getY(i) : 1;
      if (isFlock || g > r * 1.08) {
        if (y > crownTopY) crownTopY = y;
        const bi = Math.max(0, Math.min(4, Math.floor((y - 0.6) / 0.95)));
        bands[bi].sx += x; bands[bi].sz += z; bands[bi].n++;
      } else hasBark = true;
    }
    if (hasBark) barkGeos.push(pr.geo);
  }
  const spine = bands.map((b, i) => (b.n ? [b.sx / b.n, b.sz / b.n] : i > 0 && bands[i - 1].n ? [bands[i - 1].sx / bands[i - 1].n, bands[i - 1].sz / bands[i - 1].n] : [0, 0]));
  for (const geo of barkGeos) {
    const pa = geo.getAttribute('position'), ca = geo.getAttribute('color');
    const trBands = [0, 1, 2, 3, 4].map(() => ({ sx: 0, sz: 0, n: 0 }));
    for (let i = 0; i < pa.count; i++) {
      if (ca && ca.getY(i) > ca.getX(i) * 1.08) continue;
      const bi = Math.max(0, Math.min(4, Math.floor((pa.getY(i) - 0.6) / 0.95)));
      trBands[bi].sx += pa.getX(i); trBands[bi].sz += pa.getZ(i); trBands[bi].n++;
    }
    for (let i = 0; i < pa.count; i++) {
      if (ca && ca.getY(i) > ca.getX(i) * 1.08) continue;
      const y = pa.getY(i); if (y < 0.55) continue;
      const bf = Math.max(0, Math.min(3.999, (y - 0.6) / 0.95)), b0 = Math.floor(bf), b1 = Math.min(4, b0 + 1), fr = bf - b0;
      const tx = trBands[b0].n ? trBands[b0].sx / trBands[b0].n : 0, tz = trBands[b0].n ? trBands[b0].sz / trBands[b0].n : 0;
      const lx = spine[b0][0] * (1 - fr) + spine[b1][0] * fr, lz = spine[b0][1] * (1 - fr) + spine[b1][1] * fr;
      const t = Math.min(1, (y - 0.55) / 1.25), blend = t * t * (3 - 2 * t);
      pa.setXYZ(i, pa.getX(i) + (lx - tx) * blend, crownTopY > 1.5 && y > crownTopY - 0.25 ? crownTopY - 0.25 : y, pa.getZ(i) + (lz - tz) * blend);
    }
  }
}

function simplifyPerShell(srcGeo, keepRatio, minShellVerts) {
  const w = BufferGeometryUtils.mergeVertices(srcGeo.clone());
  const pa = w.getAttribute('position'), na = w.getAttribute('normal'), ca = w.getAttribute('color'), ix = w.getIndex();
  const n = pa.count, par = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let i = 0; i < ix.count; i += 3) {
    const a = find(ix.getX(i)), b = find(ix.getX(i + 1)), c = find(ix.getX(i + 2));
    par[b] = a; par[c] = a;
  }
  const shells = new Map();
  for (let i = 0; i < ix.count; i += 3) {
    const r = find(ix.getX(i));
    let s = shells.get(r); if (!s) { s = []; shells.set(r, s); }
    s.push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2));
  }
  const parts = [];
  for (const tris of shells.values()) {
    const map = new Map(), p = [], nm = [], cl = [], id = [];
    for (const vi of tris) {
      let ni = map.get(vi);
      if (ni === undefined) {
        ni = map.size; map.set(vi, ni);
        p.push(pa.getX(vi), pa.getY(vi), pa.getZ(vi));
        if (na) nm.push(na.getX(vi), na.getY(vi), na.getZ(vi));
        if (ca) cl.push(ca.getX(vi), ca.getY(vi), ca.getZ(vi));
      }
      id.push(ni);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    if (nm.length) sg.setAttribute('normal', new THREE.Float32BufferAttribute(nm, 3));
    if (cl.length) sg.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    sg.setIndex(id);
    sg.computeBoundingBox();
    const bb0 = sg.boundingBox.clone();
    const vc = map.size, target = Math.max(Math.min(vc, minShellVerts), Math.ceil(vc * keepRatio)), rem = Math.max(0, vc - target);
    const out = rem > 0 ? simplifyMod.modify(sg, rem) : sg;
    out.computeBoundingBox();
    const bb1 = out.boundingBox, opa = out.getAttribute('position');
    const sx = bb1.max.x - bb1.min.x, sy = bb1.max.y - bb1.min.y, sz = bb1.max.z - bb1.min.z;
    for (let k = 0; k < opa.count; k++) {
      const x = opa.getX(k), y = opa.getY(k), z = opa.getZ(k);
      const rx = sx > 1e-4 ? bb0.min.x + ((x - bb1.min.x) * (bb0.max.x - bb0.min.x)) / sx : x;
      const ry = sy > 1e-4 ? bb0.min.y + ((y - bb1.min.y) * (bb0.max.y - bb0.min.y)) / sy : y;
      const rz = sz > 1e-4 ? bb0.min.z + ((z - bb1.min.z) * (bb0.max.z - bb0.min.z)) / sz : z;
      opa.setXYZ(k, rx, ry, rz);
    }
    const keptNorm = out.getAttribute('normal') ? new Float32Array(out.getAttribute('normal').array) : null;
    out.computeVertexNormals();
    if (keptNorm) {
      const cna = out.getAttribute('normal');
      for (let k = 0; k < cna.count; k++) {
        const bx = cna.getX(k) * 0.5 + keptNorm[k * 3] * 0.5;
        const by = cna.getY(k) * 0.5 + keptNorm[k * 3 + 1] * 0.5;
        const bz = cna.getZ(k) * 0.5 + keptNorm[k * 3 + 2] * 0.5;
        const len = Math.hypot(bx, by, bz) || 1;
        cna.setXYZ(k, bx / len, by / len, bz / len);
      }
    }
    parts.push(out);
  }
  return BufferGeometryUtils.mergeGeometries(parts, false);
}

function writeGlbPack(entries, outPath) {
  const chunks = [];
  let byteOffset = 0;
  const bufferViews = [], accessors = [], meshes = [], nodes = [];
  const pushBuffer = (typedArr, target) => {
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); byteOffset += pad; }
    const raw = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
    const bvIdx = bufferViews.length;
    const bv = { buffer: 0, byteOffset, byteLength: raw.byteLength };
    if (target) bv.target = target;
    bufferViews.push(bv);
    chunks.push(raw);
    byteOffset += raw.byteLength;
    return bvIdx;
  };
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  for (const { name, prims } of entries) {
    const meshPrims = [];
    for (const { matIndex, geo } of prims) {
      const pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), ca = geo.getAttribute('color'), ix = geo.getIndex();
      const vCount = pa.count;
      const posArr = new Float32Array(vCount * 3), nrmArr = new Float32Array(vCount * 3), colArr = new Uint8Array(vCount * 4);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < vCount; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        posArr[i * 3] = x; posArr[i * 3 + 1] = y; posArr[i * 3 + 2] = z;
        if (x < min[0]) min[0] = x; if (y < min[1]) min[1] = y; if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x; if (y > max[1]) max[1] = y; if (z > max[2]) max[2] = z;
        nrmArr[i * 3] = na.getX(i); nrmArr[i * 3 + 1] = na.getY(i); nrmArr[i * 3 + 2] = na.getZ(i);
        colArr[i * 4] = Math.round(clamp01(ca ? ca.getX(i) : 1) * 255);
        colArr[i * 4 + 1] = Math.round(clamp01(ca ? ca.getY(i) : 1) * 255);
        colArr[i * 4 + 2] = Math.round(clamp01(ca ? ca.getZ(i) : 1) * 255);
        colArr[i * 4 + 3] = 255;
      }
      const idxArr = new Uint16Array(ix.count);
      for (let i = 0; i < ix.count; i++) idxArr[i] = ix.getX(i);
      const posBv = pushBuffer(posArr, 34962), nrmBv = pushBuffer(nrmArr, 34962), colBv = pushBuffer(colArr, 34962), idxBv = pushBuffer(idxArr, 34963);
      const posAcc = accessors.length; accessors.push({ bufferView: posBv, componentType: 5126, count: vCount, type: 'VEC3', min, max });
      const nrmAcc = accessors.length; accessors.push({ bufferView: nrmBv, componentType: 5126, count: vCount, type: 'VEC3' });
      const colAcc = accessors.length; accessors.push({ bufferView: colBv, componentType: 5121, normalized: true, count: vCount, type: 'VEC4' });
      const idxAcc = accessors.length; accessors.push({ bufferView: idxBv, componentType: 5123, count: idxArr.length, type: 'SCALAR' });
      meshPrims.push({ attributes: { POSITION: posAcc, NORMAL: nrmAcc, COLOR_0: colAcc }, indices: idxAcc, material: matIndex });
    }
    const mIdx = meshes.length;
    meshes.push({ name, primitives: meshPrims });
    nodes.push({ name, mesh: mIdx });
  }
  const padEnd = (4 - (byteOffset % 4)) % 4;
  if (padEnd) { chunks.push(Buffer.alloc(padEnd)); byteOffset += padEnd; }
  const binBuf = Buffer.concat(chunks);
  const gltf = {
    asset: { version: '2.0', generator: 'montaillou-build-tree-lods' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    materials: [
      { name: 'VCol_matte', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.92 }, doubleSided: false },
      { name: 'VCol_flock', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.96 }, doubleSided: false },
    ],
    meshes,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuf.byteLength }],
  };
  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jPad = (4 - (jsonBuf.byteLength % 4)) % 4;
  if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);
  const totalLen = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(totalLen, 8);
  const jHdr = Buffer.alloc(8); jHdr.writeUInt32LE(jsonBuf.byteLength, 0); jHdr.writeUInt32LE(0x4e4f534a, 4);
  const bHdr = Buffer.alloc(8); bHdr.writeUInt32LE(binBuf.byteLength, 0); bHdr.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(outPath, Buffer.concat([header, jHdr, jsonBuf, bHdr, binBuf]));
}

const entries = [];
let sum0 = 0, sum1 = 0, sum2 = 0;
for (const asset of TREE_ASSETS) {
  const prims = readGlbPrimitives(path.join(MODELS_DIR, `${asset}.glb`));
  alignConiferTrunk(prims, asset);
  const lod1Prims = [], lod2Prims = [];
  let t0 = 0, t1 = 0, t2 = 0;
  for (const pr of prims) {
    const isFlock = pr.matName.toLowerCase().includes('flock'), matIndex = isFlock ? 1 : 0;
    const g1 = simplifyPerShell(pr.geo, isFlock ? 0.34 : 0.44, isFlock ? 12 : 8);
    const g2 = simplifyPerShell(pr.geo, isFlock ? 0.16 : 0.24, isFlock ? 8 : 6);
    t0 += pr.geo.getIndex().count / 3; t1 += g1.getIndex().count / 3; t2 += g2.getIndex().count / 3;
    lod1Prims.push({ matIndex, geo: g1 }); lod2Prims.push({ matIndex, geo: g2 });
  }
  sum0 += t0; sum1 += t1; sum2 += t2;
  entries.push({ name: `${asset}__lod1`, prims: lod1Prims }, { name: `${asset}__lod2`, prims: lod2Prims });
  console.log(`  ${asset.padEnd(32)} LOD0:${String(t0).padStart(4)} -> LOD1:${String(t1).padStart(4)} -> LOD2:${String(t2).padStart(4)}`);
}
writeGlbPack(entries, OUT_GLB);
const kb = (fs.statSync(OUT_GLB).size / 1024).toFixed(1);
console.log(`Wrote ${OUT_GLB} (${kb} KB) | Total 14-species tris: LOD0=${sum0} -> LOD1=${sum1} (${((1 - sum1 / sum0) * 100).toFixed(1)}% cut) -> LOD2=${sum2} (${((1 - sum2 / sum0) * 100).toFixed(1)}% cut)`);
