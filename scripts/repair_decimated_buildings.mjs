/**
 * Montaillou — Repair Decimated Building GLBs
 * -------------------------------------------
 * Fixes architectural shells, climbing vines, foliage, mossy slates, log ends,
 * roof snow, and emissive window panes (`*_Glow`) that were damaged by Blender's
 * `DECIMATE (COLLAPSE)` pass in commit c095a57 (`scripts/merge_bake_glbs.py`).
 *
 * Specifically:
 * - `bldg_east_lane_ostal.glb`: restores watertight 2nd-story & dormer ochre
 *   plaster shell (`EL_OchreGold`, 32t), climbing autumn vine (`EL_VineStem` +
 *   `EL_AutumnGold/Org/Red`), and intact multi-pane glowing windows (`EL_Glow`).
 * - `bldg_valfoix_apothecary.glb`: eliminates 240 1–3 tri confetti shards from
 *   crushed `AP_MossSlateA/B`, `AP_HerbRosemary/Sage`, `AP_Lavender`, `AP_Soil`,
 *   and restores `AP_GlowAmber`, `AP_GlowEmerald`, `AP_PotCobalt`, `AP_PotRuby`.
 * - 10 sibling buildings: restores intact `Merged_emissive` (`*_Glow`) window
 *   panes and eliminates shredded foliage/log-end/snow confetti shards while
 *   strictly preserving `5462a4b` radial stone archways and `1e1245f` rack gear.
 *
 * 100% deterministic & idempotent — safe to run repeatedly.
 */

import { execFileSync } from 'node:child_process';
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

function parseGlbBuffer(buf, label = 'buffer') {
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546C67) throw new Error(`Not a GLB: ${label}`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binChunkStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binChunkStart);
  const bin = buf.subarray(binChunkStart + 8, binChunkStart + 8 + binLen);
  return { gltf, bin };
}

function loadGitC06860eGlb(fname) {
  const buf = execFileSync('git', ['-C', ROOT, 'show', `c06860e:models/${fname}`], {
    maxBuffer: 40 * 1024 * 1024,
  });
  return parseGlbBuffer(buf, `c06860e:models/${fname}`);
}

function readAccessorFloats(gltf, bin, accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const numComps = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : 4;
  const byteOff = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const compSize = acc.componentType === 5126 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const stride = bv.byteStride || (numComps * compSize);
  const out = new Float32Array(acc.count * numComps);
  for (let i = 0; i < acc.count; i++) {
    const base = byteOff + i * stride;
    for (let c = 0; c < numComps; c++) {
      const o = base + c * compSize;
      if (acc.componentType === 5126) out[i * numComps + c] = bin.readFloatLE(o);
      else if (acc.componentType === 5123) out[i * numComps + c] = bin.readUInt16LE(o) / 65535;
      else if (acc.componentType === 5121) out[i * numComps + c] = bin.readUInt8(o) / 255;
      else throw new Error(`Unsupported float accessor componentType ${acc.componentType}`);
    }
  }
  return { data: out, numComps, count: acc.count };
}

function readIndices(gltf, bin, accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const byteOff = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Uint32Array(acc.count);
  if (acc.componentType === 5123) {
    for (let i = 0; i < acc.count; i++) out[i] = bin.readUInt16LE(byteOff + i * 2);
  } else if (acc.componentType === 5125) {
    for (let i = 0; i < acc.count; i++) out[i] = bin.readUInt32LE(byteOff + i * 4);
  } else if (acc.componentType === 5121) {
    for (let i = 0; i < acc.count; i++) out[i] = bin.readUInt8(byteOff + i);
  } else {
    throw new Error(`Unsupported index componentType ${acc.componentType}`);
  }
  return out;
}

function computeNodeWorldMatrices(gltf) {
  const mats = new Array(gltf.nodes.length);
  const localMat = (n) => {
    const m = new THREE.Matrix4();
    if (n.matrix) { m.fromArray(n.matrix); return m; }
    const t = n.translation ? new THREE.Vector3(...n.translation) : new THREE.Vector3();
    const q = n.rotation ? new THREE.Quaternion(...n.rotation) : new THREE.Quaternion();
    const s = n.scale ? new THREE.Vector3(...n.scale) : new THREE.Vector3(1, 1, 1);
    return m.compose(t, q, s);
  };
  const visit = (idx, parentM) => {
    const wm = new THREE.Matrix4().multiplyMatrices(parentM, localMat(gltf.nodes[idx]));
    mats[idx] = wm;
    for (const c of (gltf.nodes[idx].children || [])) visit(c, wm);
  };
  const roots = gltf.scenes?.[0]?.nodes || [];
  const ident = new THREE.Matrix4();
  for (const r of roots) visit(r, ident);
  for (let i = 0; i < gltf.nodes.length; i++) if (!mats[i]) mats[i] = localMat(gltf.nodes[i]);
  return mats;
}

function decodePrimitive(dm, gltf, bin, prim) {
  const ext = prim.extensions?.KHR_draco_mesh_compression;
  if (!ext) {
    const pos = readAccessorFloats(gltf, bin, prim.attributes.POSITION).data;
    const nrm = readAccessorFloats(gltf, bin, prim.attributes.NORMAL).data;
    const colRead = readAccessorFloats(gltf, bin, prim.attributes.COLOR_0);
    const vCount = pos.length / 3;
    const col = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i++) {
      col[i * 3] = colRead.data[i * colRead.numComps];
      col[i * 3 + 1] = colRead.data[i * colRead.numComps + 1];
      col[i * 3 + 2] = colRead.data[i * colRead.numComps + 2];
    }
    const idx = readIndices(gltf, bin, prim.indices);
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

/**
 * Extract a named mesh from c06860e with its full glTF scene-node world matrix
 * baked into POSITION/NORMAL and material colors normalized to linear VEC3 COLOR_0
 * matching `merge_bake_glbs.py::inspect_material`.
 */
function extractC06860eSubmesh(c0Gltf, c0Bin, meshName, { asEmissive = false } = {}) {
  const wmats = computeNodeWorldMatrices(c0Gltf);
  const parts = [];

  for (let ni = 0; ni < c0Gltf.nodes.length; ni++) {
    const node = c0Gltf.nodes[ni];
    if (node.mesh === undefined) continue;
    const mesh = c0Gltf.meshes[node.mesh];
    if (mesh.name !== meshName && node.name !== meshName) continue;

    const wm = wmats[ni];
    const nm = new THREE.Matrix3().getNormalMatrix(wm);
    const tv = new THREE.Vector3();
    const tn = new THREE.Vector3();

    for (const prim of mesh.primitives) {
      const posRead = readAccessorFloats(c0Gltf, c0Bin, prim.attributes.POSITION);
      const vCount = posRead.count;
      const nrmRead = prim.attributes.NORMAL !== undefined
        ? readAccessorFloats(c0Gltf, c0Bin, prim.attributes.NORMAL)
        : null;
      const colRead = prim.attributes.COLOR_0 !== undefined
        ? readAccessorFloats(c0Gltf, c0Bin, prim.attributes.COLOR_0)
        : null;
      const idx = prim.indices !== undefined
        ? readIndices(c0Gltf, c0Bin, prim.indices)
        : Uint32Array.from({ length: vCount }, (_, i) => i);

      const mat = prim.material !== undefined ? (c0Gltf.materials[prim.material] || {}) : {};
      const bc = mat.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1];
      const em = mat.emissiveFactor || [0, 0, 0];

      const pos = new Float32Array(vCount * 3);
      const nrm = new Float32Array(vCount * 3);
      const col = new Float32Array(vCount * 3);

      for (let i = 0; i < vCount; i++) {
        tv.set(posRead.data[i * 3], posRead.data[i * 3 + 1], posRead.data[i * 3 + 2]).applyMatrix4(wm);
        pos[i * 3] = tv.x;
        pos[i * 3 + 1] = tv.y;
        pos[i * 3 + 2] = tv.z;

        if (nrmRead) {
          tn.set(nrmRead.data[i * 3], nrmRead.data[i * 3 + 1], nrmRead.data[i * 3 + 2]).applyMatrix3(nm).normalize();
          nrm[i * 3] = tn.x;
          nrm[i * 3 + 1] = tn.y;
          nrm[i * 3 + 2] = tn.z;
        }

        if (colRead) {
          const cr = colRead.data[i * colRead.numComps];
          const cg = colRead.data[i * colRead.numComps + 1];
          const cb = colRead.data[i * colRead.numComps + 2];
          col[i * 3] = cr * bc[0];
          col[i * 3 + 1] = cg * bc[1];
          col[i * 3 + 2] = cb * bc[2];
        } else if (asEmissive) {
          col[i * 3] = Math.min(1, Math.max(bc[0], em[0]));
          col[i * 3 + 1] = Math.min(1, Math.max(bc[1], em[1]));
          col[i * 3 + 2] = Math.min(1, Math.max(bc[2], em[2]));
        } else {
          col[i * 3] = bc[0];
          col[i * 3 + 1] = bc[1];
          col[i * 3 + 2] = bc[2];
        }
      }

      if (!nrmRead) {
        const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
        const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
        for (let t = 0; t + 2 < idx.length; t += 3) {
          const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
          a.set(pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]);
          b.set(pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]);
          c.set(pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]);
          ab.subVectors(b, a);
          ac.subVectors(c, a);
          fn.crossVectors(ab, ac).normalize();
          for (const k of [i0, i1, i2]) {
            nrm[k * 3] = fn.x; nrm[k * 3 + 1] = fn.y; nrm[k * 3 + 2] = fn.z;
          }
        }
      }

      parts.push({ pos, nrm, col, idx });
    }
  }

  if (parts.length === 0) throw new Error(`Submesh '${meshName}' not found in c06860e`);
  return mergeParts(parts);
}

function mergeParts(parts) {
  let totalV = 0, totalI = 0;
  for (const p of parts) {
    totalV += p.pos.length / 3;
    totalI += p.idx.length;
  }
  const pos = new Float32Array(totalV * 3);
  const nrm = new Float32Array(totalV * 3);
  const col = new Float32Array(totalV * 3);
  const idx = new Uint32Array(totalI);
  let vOff = 0, iOff = 0;
  for (const p of parts) {
    pos.set(p.pos, vOff * 3);
    nrm.set(p.nrm, vOff * 3);
    col.set(p.col, vOff * 3);
    for (let i = 0; i < p.idx.length; i++) idx[iOff + i] = p.idx[i] + vOff;
    vOff += p.pos.length / 3;
    iOff += p.idx.length;
  }
  return { pos, nrm, col, idx };
}

/**
 * Extract all emissive submeshes from c06860e (matching merge_bake_glbs.py threshold em_lum > 0.05).
 */
function extractAllC06860eEmissive(c0Gltf, c0Bin, excludeNames = []) {
  const excl = new Set(excludeNames);
  const parts = [];
  for (const m of (c0Gltf.meshes || [])) {
    if (excl.has(m.name)) continue;
    const p = m.primitives?.[0];
    if (!p) continue;
    const mat = p.material !== undefined ? (c0Gltf.materials[p.material] || {}) : {};
    const em = mat.emissiveFactor || [0, 0, 0];
    const emStr = mat.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1.0;
    const lum = (em[0] * 0.3 + em[1] * 0.59 + em[2] * 0.11) * emStr;
    if (lum > 0.05) {
      parts.push(extractC06860eSubmesh(c0Gltf, c0Bin, m.name, { asEmissive: true }));
    }
  }
  return mergeParts(parts);
}

/**
 * Compute per-submesh color palette & AABB from c06860e so we can accurately
 * match both crushed and intact islands of that exact submesh in HEAD's Merged_matte.
 */
function computePartSignature(part) {
  const n = part.pos.length / 3;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let rMin = Infinity, rMax = -Infinity;
  let gMin = Infinity, gMax = -Infinity;
  let bMin = Infinity, bMax = -Infinity;
  let rSum = 0, gSum = 0, bSum = 0;
  for (let i = 0; i < n; i++) {
    const x = part.pos[i * 3], y = part.pos[i * 3 + 1], z = part.pos[i * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    const r = part.col[i * 3], g = part.col[i * 3 + 1], b = part.col[i * 3 + 2];
    if (r < rMin) rMin = r; if (r > rMax) rMax = r;
    if (g < gMin) gMin = g; if (g > gMax) gMax = g;
    if (b < bMin) bMin = b; if (b > bMax) bMax = b;
    rSum += r; gSum += g; bSum += b;
  }
  return {
    minX, maxX, minY, maxY, minZ, maxZ,
    rMin, rMax, gMin, gMax, bMin, bMax,
    meanR: rSum / Math.max(1, n),
    meanG: gSum / Math.max(1, n),
    meanB: bSum / Math.max(1, n),
  };
}

function extractWeldedIslands(mesh, weldScale = 500) {
  const { pos, col, idx } = mesh;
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
    const k = `${Math.round(pos[i * 3] * weldScale)},${Math.round(pos[i * 3 + 1] * weldScale)},${Math.round(pos[i * 3 + 2] * weldScale)}`;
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
        rSum: 0, gSum: 0, bSum: 0,
      };
      byRoot.set(r, isl);
    }
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    isl.verts.push(i);
    if (x < isl.minX) isl.minX = x; if (x > isl.maxX) isl.maxX = x;
    if (y < isl.minY) isl.minY = y; if (y > isl.maxY) isl.maxY = y;
    if (z < isl.minZ) isl.minZ = z; if (z > isl.maxZ) isl.maxZ = z;
    isl.rSum += col[i * 3];
    isl.gSum += col[i * 3 + 1];
    isl.bSum += col[i * 3 + 2];
  }
  for (let t = 0; t + 2 < idx.length; t += 3) {
    byRoot.get(find(idx[t])).tris.push(t);
  }
  for (const isl of byRoot.values()) {
    const vc = Math.max(1, isl.verts.length);
    isl.meanR = isl.rSum / vc;
    isl.meanG = isl.gSum / vc;
    isl.meanB = isl.bSum / vc;
    isl.triCount = isl.tris.length;
  }
  return Array.from(byRoot.values());
}

/**
 * Losslessly replace 24-vertex / 44-triangle 1-segment beveled cuboids inside a
 * c06860e part with exact 12-triangle Oriented Bounding Boxes (same logic as
 * merge_bake_glbs.py::unbevel_box_islands, zero destructive collapse!).
 */
function unbevelBeveledBoxesInPart(part) {
  const islands = extractWeldedIslands(part, 6667);
  const kept = [];
  const boxParts = [];
  let replaced = 0;

  for (const isl of islands) {
    // Count unique welded positions
    const uniqMap = new Map();
    const uniqPts = [];
    for (const vi of isl.verts) {
      const k = `${Math.round(part.pos[vi * 3] * 6667)},${Math.round(part.pos[vi * 3 + 1] * 6667)},${Math.round(part.pos[vi * 3 + 2] * 6667)}`;
      if (!uniqMap.has(k)) {
        uniqMap.set(k, uniqPts.length);
        uniqPts.push(new THREE.Vector3(part.pos[vi * 3], part.pos[vi * 3 + 1], part.pos[vi * 3 + 2]));
      }
    }
    if (uniqPts.length !== 24 || isl.triCount !== 44) {
      kept.push(isl);
      continue;
    }

    // Cluster face normals into 3 orthogonal antiparallel pairs
    const clusters = [];
    let totalArea = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
    for (const t of isl.tris) {
      const i0 = part.idx[t], i1 = part.idx[t + 1], i2 = part.idx[t + 2];
      a.set(part.pos[i0 * 3], part.pos[i0 * 3 + 1], part.pos[i0 * 3 + 2]);
      b.set(part.pos[i1 * 3], part.pos[i1 * 3 + 1], part.pos[i1 * 3 + 2]);
      c.set(part.pos[i2 * 3], part.pos[i2 * 3 + 1], part.pos[i2 * 3 + 2]);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      fn.crossVectors(ab, ac);
      const area = fn.length() * 0.5;
      if (area < 1e-8) continue;
      totalArea += area;
      fn.normalize();
      let placed = false;
      for (const cl of clusters) {
        const d = fn.dot(cl.dir);
        if (d > 0.99) { cl.posA += area; placed = true; break; }
        if (d < -0.99) { cl.negA += area; placed = true; break; }
      }
      if (!placed) clusters.push({ dir: fn.clone(), posA: area, negA: 0 });
    }
    clusters.sort((x, y) => (y.posA + y.negA) - (x.posA + x.negA));
    const cu = clusters[0];
    let cv = null, cw = null;
    for (let i = 1; i < clusters.length; i++) {
      const cl = clusters[i];
      if (cl.posA < 1e-7 || cl.negA < 1e-7) continue;
      if (!cv && Math.abs(cl.dir.dot(cu.dir)) < 0.05) cv = cl;
      else if (cv && !cw && Math.abs(cl.dir.dot(cu.dir)) < 0.05 && Math.abs(cl.dir.dot(cv.dir)) < 0.05) {
        cw = cl; break;
      }
    }
    if (!cu || cu.posA < 1e-7 || cu.negA < 1e-7 || !cv || !cw) {
      kept.push(isl);
      continue;
    }
    const u = cu.dir.clone().normalize();
    const vAx = cv.dir.clone().addScaledVector(u, -cv.dir.dot(u)).normalize();
    const wAx = new THREE.Vector3().crossVectors(u, vAx).normalize();

    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const pt of uniqPts) {
      const pu = pt.dot(u), pv = pt.dot(vAx), pw = pt.dot(wAx);
      if (pu < u0) u0 = pu; if (pu > u1) u1 = pu;
      if (pv < v0) v0 = pv; if (pv > v1) v1 = pv;
      if (pw < w0) w0 = pw; if (pw > w1) w1 = pw;
    }
    const du = u1 - u0, dv = v1 - v0, dw = w1 - w0;
    if (Math.min(du, dv, dw) < 0.002) {
      kept.push(isl);
      continue;
    }

    // Build crisp 12-tri OBB with flat outward normals & preserved mean vertex color
    const corners = [];
    for (const au of [u0, u1]) for (const av of [v0, v1]) for (const aw of [w0, w1]) {
      corners.push(new THREE.Vector3()
        .addScaledVector(u, au)
        .addScaledVector(vAx, av)
        .addScaledVector(wAx, aw));
    }
    const quads = [
      [0, 1, 3, 2, u.clone().negate()],
      [4, 6, 7, 5, u.clone()],
      [0, 4, 5, 1, vAx.clone().negate()],
      [2, 3, 7, 6, vAx.clone()],
      [0, 2, 6, 4, wAx.clone().negate()],
      [1, 5, 7, 3, wAx.clone()],
    ];
    const bPos = new Float32Array(24 * 3);
    const bNrm = new Float32Array(24 * 3);
    const bCol = new Float32Array(24 * 3);
    const bIdx = new Uint32Array(36);
    for (let qi = 0; qi < 6; qi++) {
      const [q0, q1, q2, q3, qn] = quads[qi];
      const base = qi * 4;
      const qcs = [corners[q0], corners[q1], corners[q2], corners[q3]];
      for (let k = 0; k < 4; k++) {
        const o = (base + k) * 3;
        bPos[o] = qcs[k].x; bPos[o + 1] = qcs[k].y; bPos[o + 2] = qcs[k].z;
        bNrm[o] = qn.x; bNrm[o + 1] = qn.y; bNrm[o + 2] = qn.z;
        bCol[o] = isl.meanR; bCol[o + 1] = isl.meanG; bCol[o + 2] = isl.meanB;
      }
      bIdx[qi * 6] = base; bIdx[qi * 6 + 1] = base + 1; bIdx[qi * 6 + 2] = base + 2;
      bIdx[qi * 6 + 3] = base; bIdx[qi * 6 + 4] = base + 2; bIdx[qi * 6 + 5] = base + 3;
    }
    boxParts.push({ pos: bPos, nrm: bNrm, col: bCol, idx: bIdx });
    replaced++;
  }

  if (replaced === 0) return part;
  return rebuildMeshFromKeptIslands(part, kept, boxParts);
}

/**
 * Watertight gentle inset for EL_OchreGold's two pentagonal gable prisms
 * (2nd-story wall envelope + roof dormer shell) so plaster never coplanar-Z-fights
 * with framing oak timbers (`EL_Oak`) or stone base (`EL_Stone`).
 */
function insetEastLaneOchrePrisms(part) {
  const out = {
    pos: new Float32Array(part.pos),
    nrm: new Float32Array(part.nrm),
    col: new Float32Array(part.col),
    idx: new Uint32Array(part.idx),
  };
  const islands = extractWeldedIslands(out, 500);
  for (const isl of islands) {
    const cx = (isl.minX + isl.maxX) * 0.5;
    const cz = (isl.minZ + isl.maxZ) * 0.5;
    const isMainStory = (isl.maxX - isl.minX) > 1.5;
    const sx = isMainStory ? 0.996 : 0.993;
    const sz = isMainStory ? 0.996 : 0.993;
    for (const vi of isl.verts) {
      out.pos[vi * 3] = cx + (out.pos[vi * 3] - cx) * sx;
      out.pos[vi * 3 + 2] = cz + (out.pos[vi * 3 + 2] - cz) * sz;
      if (isMainStory && Math.abs(out.pos[vi * 3 + 1] - isl.minY) < 0.01) {
        out.pos[vi * 3 + 1] += 0.005;
      }
    }
  }
  return out;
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

function findMeshIndexByMat(gltf, matName) {
  return gltf.meshes.findIndex((m) => {
    const mi = m.primitives?.[0]?.material;
    return mi !== undefined && gltf.materials?.[mi]?.name === matName;
  });
}

/**
 * Rewrite one or more mesh primitives (by mesh index) in an existing GLB as
 * clean uncompressed FLOAT32 VEC3 (POSITION, NORMAL, COLOR_0) + UINT16/UINT32
 * indices while preserving every untouched primitive (including Draco) byte-for-byte.
 */
function writePatchedGlbMulti(filePath, gltf, origBin, replacementsByMeshIdx) {
  const replacedSet = new Set(replacementsByMeshIdx.keys());
  const oldAccs = new Set();
  const oldBvs = new Set();

  for (const meshIdx of replacedSet) {
    const prim = gltf.meshes[meshIdx].primitives[0];
    const dracoBv = prim.extensions?.KHR_draco_mesh_compression?.bufferView;
    if (dracoBv !== undefined) oldBvs.add(dracoBv);
    for (const ai of [prim.attributes.POSITION, prim.attributes.NORMAL, prim.attributes.COLOR_0, prim.indices]) {
      if (ai !== undefined) {
        oldAccs.add(ai);
        if (gltf.accessors[ai]?.bufferView !== undefined) oldBvs.add(gltf.accessors[ai].bufferView);
      }
    }
  }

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

  const newBvs = [];
  const bvRemap = new Map();
  gltf.bufferViews.forEach((bv, idx) => {
    if (oldBvs.has(idx)) return;
    const slice = origBin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const newBv = pushBuf(Buffer.from(slice), bv.target);
    if (bv.byteStride !== undefined) newBv.byteStride = bv.byteStride;
    bvRemap.set(idx, newBvs.length);
    newBvs.push(newBv);
  });

  // Remap untouched meshes & accessors
  gltf.meshes.forEach((m, mi) => {
    if (replacedSet.has(mi)) return;
    for (const pr of m.primitives) {
      const ext = pr.extensions?.KHR_draco_mesh_compression;
      if (ext && bvRemap.has(ext.bufferView)) ext.bufferView = bvRemap.get(ext.bufferView);
    }
  });
  gltf.accessors.forEach((acc, ai) => {
    if (oldAccs.has(ai)) return;
    if (acc.bufferView !== undefined && bvRemap.has(acc.bufferView)) {
      acc.bufferView = bvRemap.get(acc.bufferView);
    }
  });

  for (const [meshIdx, meshData] of replacementsByMeshIdx.entries()) {
    const prim = gltf.meshes[meshIdx].primitives[0];
    const vCount = meshData.pos.length / 3;
    const iCount = meshData.idx.length;
    const useU16 = vCount < 65535;
    const idxTyped = useU16 ? Uint16Array.from(meshData.idx) : meshData.idx;

    const bvPos = newBvs.length;
    newBvs.push(pushBuf(Buffer.from(meshData.pos.buffer, meshData.pos.byteOffset, meshData.pos.byteLength), 34962));
    const bvNrm = newBvs.length;
    newBvs.push(pushBuf(Buffer.from(meshData.nrm.buffer, meshData.nrm.byteOffset, meshData.nrm.byteLength), 34962));
    const bvCol = newBvs.length;
    newBvs.push(pushBuf(Buffer.from(meshData.col.buffer, meshData.col.byteOffset, meshData.col.byteLength), 34962));
    const bvIdx = newBvs.length;
    newBvs.push(pushBuf(Buffer.from(idxTyped.buffer, idxTyped.byteOffset, idxTyped.byteLength), 34963));

    const minP = [Infinity, Infinity, Infinity];
    const maxP = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vCount; i++) {
      for (let k = 0; k < 3; k++) {
        const v = meshData.pos[i * 3 + k];
        if (v < minP[k]) minP[k] = v;
        if (v > maxP[k]) maxP[k] = v;
      }
    }

    gltf.accessors[prim.attributes.POSITION] = {
      bufferView: bvPos, componentType: 5126, count: vCount, type: 'VEC3', min: minP, max: maxP,
    };
    gltf.accessors[prim.attributes.NORMAL] = {
      bufferView: bvNrm, componentType: 5126, count: vCount, type: 'VEC3',
    };
    gltf.accessors[prim.attributes.COLOR_0] = {
      bufferView: bvCol, componentType: 5126, count: vCount, type: 'VEC3',
    };
    gltf.accessors[prim.indices] = {
      bufferView: bvIdx, componentType: useU16 ? 5123 : 5125, count: iCount, type: 'SCALAR',
    };

    if (prim.extensions) {
      delete prim.extensions.KHR_draco_mesh_compression;
      if (Object.keys(prim.extensions).length === 0) delete prim.extensions;
    }
  }

  // Only keep KHR_draco_mesh_compression in extensionsUsed/Required if another primitive still uses it
  const stillUsesDraco = gltf.meshes.some((m) =>
    m.primitives.some((p) => p.extensions?.KHR_draco_mesh_compression),
  );
  if (!stillUsesDraco) {
    if (gltf.extensionsUsed) {
      gltf.extensionsUsed = gltf.extensionsUsed.filter((e) => e !== 'KHR_draco_mesh_compression');
      if (gltf.extensionsUsed.length === 0) delete gltf.extensionsUsed;
    }
    if (gltf.extensionsRequired) {
      gltf.extensionsRequired = gltf.extensionsRequired.filter((e) => e !== 'KHR_draco_mesh_compression');
      if (gltf.extensionsRequired.length === 0) delete gltf.extensionsRequired;
    }
  }

  const binPad = (4 - (byteCursor % 4)) % 4;
  if (binPad) { outChunks.push(Buffer.alloc(binPad)); byteCursor += binPad; }
  const newBin = Buffer.concat(outChunks);
  gltf.bufferViews = newBvs;
  gltf.buffers = [{ byteLength: newBin.length }];

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = jsonPad ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;

  const totalLen = 12 + 8 + jsonChunk.length + 8 + newBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546C67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jHdr = Buffer.alloc(8);
  jHdr.writeUInt32LE(jsonChunk.length, 0);
  jHdr.writeUInt32LE(0x4E4F534A, 4);

  const bHdr = Buffer.alloc(8);
  bHdr.writeUInt32LE(newBin.length, 0);
  bHdr.writeUInt32LE(0x004E4942, 4);

  const outBuf = Buffer.concat([header, jHdr, jsonChunk, bHdr, newBin]);
  fs.writeFileSync(filePath, outBuf);
  return { totalLen };
}

function insideExpandedBox(isl, sig, pad = 0.08) {
  return (
    isl.minX >= sig.minX - pad && isl.maxX <= sig.maxX + pad &&
    isl.minY >= sig.minY - pad && isl.maxY <= sig.maxY + pad &&
    isl.minZ >= sig.minZ - pad && isl.maxZ <= sig.maxZ + pad
  );
}

function colorMatchesSig(isl, sig, tol = 0.095) {
  const inRange =
    isl.meanR >= sig.rMin - tol && isl.meanR <= sig.rMax + tol &&
    isl.meanG >= sig.gMin - tol && isl.meanG <= sig.gMax + tol &&
    isl.meanB >= sig.bMin - tol && isl.meanB <= sig.bMax + tol;
  const dist = Math.hypot(isl.meanR - sig.meanR, isl.meanG - sig.meanG, isl.meanB - sig.meanB);
  return inRange && dist < tol * 1.65;
}

function isNeutralGreyStone(isl) {
  const spread = Math.max(isl.meanR, isl.meanG, isl.meanB) - Math.min(isl.meanR, isl.meanG, isl.meanB);
  return spread < 0.035 && isl.meanR > 0.07 && isl.meanR < 0.45;
}

/**
 * Repair `bldg_east_lane_ostal.glb` (primary user-reported house):
 * - Restores watertight `EL_OchreGold` 2nd-story & dormer plaster envelope (gently inset)
 * - Restores intact climbing autumn vine (`EL_VineStem` + `EL_AutumnGold/Org/Red`)
 * - Restores intact 6 multi-pane glowing windows (`EL_Glow`)
 */
function repairEastLaneOstal(dm) {
  const fname = 'bldg_east_lane_ostal.glb';
  const filePath = path.join(MODELS_DIR, fname);
  const { gltf, bin } = parseGlbBuffer(fs.readFileSync(filePath), fname);
  const { gltf: c0Gltf, bin: c0Bin } = loadGitC06860eGlb(fname);

  const matteIdx = findMeshIndexByMat(gltf, 'VCol_matte');
  const emIdx = findMeshIndexByMat(gltf, 'VCol_emissive');
  const matte = decodePrimitive(dm, gltf, bin, gltf.meshes[matteIdx].primitives[0]);
  const islands = extractWeldedIslands(matte, 500);

  const ochreRaw = extractC06860eSubmesh(c0Gltf, c0Bin, 'EL_OchreGold');
  const ochreFixed = insetEastLaneOchrePrisms(ochreRaw);
  const vineStem = extractC06860eSubmesh(c0Gltf, c0Bin, 'EL_VineStem');
  const autumnGold = extractC06860eSubmesh(c0Gltf, c0Bin, 'EL_AutumnGold');
  const autumnOrg = extractC06860eSubmesh(c0Gltf, c0Bin, 'EL_AutumnOrg');
  const autumnRed = extractC06860eSubmesh(c0Gltf, c0Bin, 'EL_AutumnRed');

  const sigOchre = computePartSignature(ochreRaw);
  const sigStem = computePartSignature(vineStem);
  const sigGold = computePartSignature(autumnGold);
  const sigOrg = computePartSignature(autumnOrg);
  const sigRed = computePartSignature(autumnRed);

  let removed = 0;
  const kept = [];
  for (const isl of islands) {
    // 1. Crushed or intact EL_OchreGold (2nd-story plaster wall & dormer shell)
    const isOchre =
      isl.minY > 1.25 &&
      isl.meanR > 0.24 && isl.meanG > 0.13 && isl.meanB < 0.08 &&
      (isl.meanR - isl.meanB) > 0.18 &&
      (isl.meanG / Math.max(0.001, isl.meanR)) > 0.45 &&
      insideExpandedBox(isl, sigOchre, 0.28) &&
      (isl.maxX - isl.minX) > 0.50;

    // 2. Crushed or intact climbing autumn foliage leaves on front-right corner (X > 0.65, Z > 0.70)
    const inVineCorner = isl.minX > 0.65 && isl.maxX < 1.52 && isl.minZ > 0.70 && isl.maxZ < 1.44 && isl.maxY < 2.45;
    const isAutumnLeaf = inVineCorner && (
      colorMatchesSig(isl, sigGold, 0.14) ||
      colorMatchesSig(isl, sigOrg, 0.14) ||
      colorMatchesSig(isl, sigRed, 0.12)
    );

    // 3. Crushed or intact EL_VineStem (brown-grey stem climbing the front-right corner, NOT oak corner beams!)
    // Oak posts are strictly vertical boxes with 12 tris; vine stem segments are diagonal cylinders (or decimated <= 10t shards)
    const isVineStem =
      inVineCorner &&
      insideExpandedBox(isl, sigStem, 0.08) &&
      colorMatchesSig(isl, sigStem, 0.06) &&
      ((isl.triCount <= 10) || (isl.triCount >= 18 && isl.triCount <= 26));

    if (isOchre || isAutumnLeaf || isVineStem) {
      removed++;
      continue;
    }
    kept.push(isl);
  }

  const newMatte = rebuildMeshFromKeptIslands(matte, kept, [
    ochreFixed,
    vineStem,
    autumnGold,
    autumnOrg,
    autumnRed,
  ]);
  const newEmissive = extractAllC06860eEmissive(c0Gltf, c0Bin);

  const res = writePatchedGlbMulti(filePath, gltf, bin, new Map([
    [matteIdx, newMatte],
    [emIdx, newEmissive],
  ]));
  console.log(`${fname}: removed=${removed} crushed islands | matte=${newMatte.idx.length / 3}t | emissive=${newEmissive.idx.length / 3}t (${(res.totalLen / 1024).toFixed(1)} KB)`);
}

/**
 * Repair `bldg_valfoix_apothecary.glb`:
 * - Strips 240+ crushed 1–3t confetti shards from AP_MossSlateA/B, AP_HerbRosemary/Sage,
 *   AP_Lavender, and AP_Soil, and restores crisp un-shredded c06860e geometry
 *   (with lossless 44t->12t box un-beveling on any beveled slates).
 * - Restores full emissive windows & glowing potion bottles (AP_GlowAmber, AP_GlowEmerald,
 *   AP_PotCobalt, AP_PotRuby: 42t -> 596t).
 */
function repairValfoixApothecary(dm) {
  const fname = 'bldg_valfoix_apothecary.glb';
  const filePath = path.join(MODELS_DIR, fname);
  const { gltf, bin } = parseGlbBuffer(fs.readFileSync(filePath), fname);
  const { gltf: c0Gltf, bin: c0Bin } = loadGitC06860eGlb(fname);

  const matteIdx = findMeshIndexByMat(gltf, 'VCol_matte');
  const emIdx = findMeshIndexByMat(gltf, 'VCol_emissive');
  const matte = decodePrimitive(dm, gltf, bin, gltf.meshes[matteIdx].primitives[0]);
  const islands = extractWeldedIslands(matte, 500);

  const subNames = ['AP_MossSlateA', 'AP_MossSlateB', 'AP_HerbRosemary', 'AP_HerbSage', 'AP_Lavender', 'AP_Soil'];
  const restoredParts = [];
  const sigs = [];
  for (const sn of subNames) {
    const raw = extractC06860eSubmesh(c0Gltf, c0Bin, sn);
    const clean = unbevelBeveledBoxesInPart(raw);
    restoredParts.push(clean);
    sigs.push({ name: sn, sig: computePartSignature(raw) });
  }

  let removed = 0;
  const kept = [];
  for (const isl of islands) {
    let hit = false;
    for (const { name, sig } of sigs) {
      if (!insideExpandedBox(isl, sig, 0.14)) continue;
      if (name === 'AP_MossSlateA' || name === 'AP_MossSlateB') {
        // Roof slates sit above Y=2.05 with greenish-slate hue (g >= r, g >= b - 0.01)
        if (isl.minY > 2.00 && isl.meanG >= isl.meanR * 0.95 && isl.meanR < 0.14 && isl.meanG < 0.16 && isl.meanB < 0.14) {
          hit = true; break;
        }
      } else if (name === 'AP_Soil') {
        if (isl.meanR < 0.05 && isl.meanG < 0.04 && isl.meanB < 0.03 && (isl.maxY - isl.minY) < 0.15) {
          hit = true; break;
        }
      } else {
        // Herbs & lavender: green or purple foliage (never grey stone/cream plaster/plum timber)
        const isGreenOrPurple = (isl.meanG > isl.meanR * 1.15 && isl.meanG > isl.meanB * 1.15) || (isl.meanB > isl.meanR * 1.25 && isl.meanB > isl.meanG * 1.5);
        if (isGreenOrPurple && colorMatchesSig(isl, sig, 0.13)) {
          hit = true; break;
        }
      }
    }
    if (hit) { removed++; continue; }
    kept.push(isl);
  }

  const newMatte = rebuildMeshFromKeptIslands(matte, kept, restoredParts);
  const newEmissive = extractAllC06860eEmissive(c0Gltf, c0Bin);
  const res = writePatchedGlbMulti(filePath, gltf, bin, new Map([
    [matteIdx, newMatte],
    [emIdx, newEmissive],
  ]));
  console.log(`${fname}: removed=${removed} crushed islands | matte=${newMatte.idx.length / 3}t | emissive=${newEmissive.idx.length / 3}t (${(res.totalLen / 1024).toFixed(1)} KB)`);
}

/**
 * Surgically repair foliage/herb/vine/log-end/snow confetti shards + emissive windows
 * on sibling buildings while keeping 100% of 5462a4b radial stone archways intact.
 */
function repairSiblingBuilding(dm, { fname, matteSubs = [], protectStone = true, onlyFoliage = false, excludeEmissive = [], matteTint = {} }) {
  const filePath = path.join(MODELS_DIR, fname);
  const { gltf, bin } = parseGlbBuffer(fs.readFileSync(filePath), fname);
  const { gltf: c0Gltf, bin: c0Bin } = loadGitC06860eGlb(fname);

  const emIdx = findMeshIndexByMat(gltf, 'VCol_emissive');
  const replacements = new Map();

  const newEmissive = extractAllC06860eEmissive(c0Gltf, c0Bin, excludeEmissive);
  if (emIdx >= 0 && newEmissive.idx.length > 0) {
    replacements.set(emIdx, newEmissive);
  }

  let removed = 0;
  let matteTris = 0;
  if (matteSubs.length > 0) {
    const matteIdx = findMeshIndexByMat(gltf, 'VCol_matte');
    const matte = decodePrimitive(dm, gltf, bin, gltf.meshes[matteIdx].primitives[0]);
    const islands = extractWeldedIslands(matte, 500);

    const restoredParts = [];
    const sigs = [];
    for (const sn of matteSubs) {
      const raw = extractC06860eSubmesh(c0Gltf, c0Bin, sn);
      const clean = unbevelBeveledBoxesInPart(raw);
      const t = matteTint[sn];
      if (t) {
        for (let i = 0; i < clean.col.length; i += 3) {
          clean.col[i] *= t[0]; clean.col[i + 1] *= t[1]; clean.col[i + 2] *= t[2];
        }
      }
      restoredParts.push(clean);
      sigs.push({ name: sn, sig: computePartSignature(clean) });
    }

    const kept = [];
    for (const isl of islands) {
      if (protectStone && isNeutralGreyStone(isl)) {
        kept.push(isl);
        continue;
      }
      let hit = false;
      for (const { name, sig } of sigs) {
        if (!insideExpandedBox(isl, sig, 0.14)) continue;
        if (onlyFoliage) {
          if (name === 'Herb_Glass') {
            if (isl.triCount <= 40 && colorMatchesSig(isl, sig, 0.08)) { hit = true; break; }
          } else if (name.includes('VineWood')) {
            if (isl.triCount <= 48 && isl.triCount !== 12 && colorMatchesSig(isl, sig, 0.055)) { hit = true; break; }
          } else if (isl.triCount <= 28 && colorMatchesSig(isl, sig, 0.12)) {
            hit = true; break;
          }
        } else if (name.includes('LogEnd')) {
          // Cut circular/octagonal tan log ends: small discs (< 0.30m in all axes) matching tan cut-wood color
          const maxDim = Math.max(isl.maxX - isl.minX, isl.maxY - isl.minY, isl.maxZ - isl.minZ);
          if (maxDim < 0.32 && isl.meanR > 0.18 && isl.meanG > 0.10 && isl.meanB < 0.18 && colorMatchesSig(isl, sig, 0.13)) {
            hit = true; break;
          }
        } else if (name.includes('Snow')) {
          // Bright cool white snow caps & ground snowdrifts (distinct from neutral stone/wood)
          if (isl.meanR > 0.35 && isl.meanG > 0.38 && isl.meanB > 0.40 && (isl.meanB - isl.meanR) >= 0.005) {
            hit = true; break;
          }
        } else if (colorMatchesSig(isl, sig, 0.10)) {
          hit = true; break;
        }
      }
      if (hit) { removed++; continue; }
      kept.push(isl);
    }

    const newMatte = rebuildMeshFromKeptIslands(matte, kept, restoredParts);
    matteTris = newMatte.idx.length / 3;
    replacements.set(matteIdx, newMatte);
  }

  const res = writePatchedGlbMulti(filePath, gltf, bin, replacements);
  console.log(
    `${fname}: removed=${removed} matte shards | ` +
    `${matteSubs.length ? `matte=${matteTris}t | ` : ''}` +
    `emissive=${newEmissive.idx.length / 3}t (${(res.totalLen / 1024).toFixed(1)} KB)`,
  );
}

/**
 * Tone down the overly bright neon-violet portal backdrop inside
 * `kit_cliff_crypt_grate.glb` while keeping the two flanking warm orange/gold
 * wall-torch flames untouched. Reads the source `Merged_emissive` from `HEAD`
 * (or scales down only when `b > 0.35`) so repeated runs are 100% idempotent.
 */
function toneDownCryptGrateGlow(dm) {
  const fname = 'kit_cliff_crypt_grate.glb';
  const filePath = path.join(MODELS_DIR, fname);
  const baseBuf = execFileSync('git', ['-C', ROOT, 'show', `HEAD:models/${fname}`], {
    maxBuffer: 25 * 1024 * 1024,
  });
  const { gltf, bin } = parseGlbBuffer(baseBuf, `HEAD:models/${fname}`);
  const emIdx = findMeshIndexByMat(gltf, 'VCol_emissive');
  if (emIdx < 0) throw new Error(`VCol_emissive not found in ${fname}`);
  const em = decodePrimitive(dm, gltf, bin, gltf.meshes[emIdx].primitives[0]);
  const vCount = em.pos.length / 3;
  let toned = 0;
  for (let i = 0; i < vCount; i++) {
    const r = em.col[i * 3], g = em.col[i * 3 + 1], b = em.col[i * 3 + 2];
    if (b > r && b > 0.35) {
      em.col[i * 3] = r * 0.24;
      em.col[i * 3 + 1] = g * 0.22;
      em.col[i * 3 + 2] = b * 0.26;
      toned++;
    }
  }
  const res = writePatchedGlbMulti(filePath, gltf, bin, new Map([[emIdx, em]]));
  console.log(`${fname}: toned ${toned}/${vCount} violet portal verts (${(res.totalLen / 1024).toFixed(1)} KB)`);
}

async function main() {
  const dm = await loadDracoDecoder();

  // 1. Primary reported house: East Lane Ostal
  repairEastLaneOstal(dm);

  // 2. Valfoix Apothecary (240 confetti shards + 42t -> 596t emissive windows/potions)
  repairValfoixApothecary(dm);

  // 3. Sibling buildings with shredded foliage/log-ends/snow + torn emissive windows
  // (5462a4b radial archways strictly preserved via protectStone + onlyFoliage)
  repairSiblingBuilding(dm, {
    fname: 'bldg_herbalist_ostal.glb',
    matteSubs: ['Herb_Foliage', 'Herb_Lavender', 'Herb_Marigold', 'Herb_DriedHerbs', 'Herb_Glass'],
    protectStone: true,
    onlyFoliage: true,
    excludeEmissive: ['Herb_Glass'],
    matteTint: { Herb_Glass: [0.22, 0.34, 0.32] },
  });
  repairSiblingBuilding(dm, {
    fname: 'bldg_west_field_farmhouse.glb',
    matteSubs: ['WFF_LeafGold', 'WFF_LeafOlive', 'WFF_LeafRed', 'WFF_VineWood'],
    protectStone: true,
    onlyFoliage: true,
  });
  repairSiblingBuilding(dm, {
    fname: 'bldg_forester_cabin.glb',
    matteSubs: ['For_LogEnd'],
    protectStone: true,
  });
  repairSiblingBuilding(dm, {
    fname: 'bldg_switchback_ostal.glb',
    matteSubs: ['Ostal_LogEnds', 'Ostal_Snow'],
    protectStone: true,
  });

  // 4. Sibling buildings needing emissive window (`*_Glow`) restoration only
  for (const fname of [
    'bldg_east_pasture_ostal.glb',
    'bldg_tenant_farm_ostal.glb',
    'bldg_miller_farmhouse.glb',
    'bldg_valfoix_south_bakery.glb',
    'bldg_village_bakery.glb',
    'bldg_tollkeeper_cottage.glb',
  ]) {
    repairSiblingBuilding(dm, { fname, matteSubs: [] });
  }

  // 5. Tone down neon-violet portal backdrop on kit_cliff_crypt_grate.glb
  toneDownCryptGrateGlow(dm);

  console.log('ALL_DECIMATED_BUILDINGS_REPAIRED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
