import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as THREE from 'three';
import { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = path.join(ROOT, 'models');
const OUT_GLB = path.join(MODELS_DIR, 'trees_lod_pack.glb');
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
const dracoMod = await loadDracoDecoder();

const TREE_ASSETS = [
  'terrain_pine_cluster', 'tree_alpine_cypress', 'tree_tall_larch_gold', 'tree_snow_dusted_spruce',
  'tree_windswept_crag_pine', 'tree_blighted_deadwood', 'tree_beech_canopy', 'tree_ancient_gnarled_oak',
  'terrain_oak_wheat', 'tree_crimson_maple', 'terrain_autumn_birch', 'tree_young_birch_sapling_grove',
  'tree_blossoming_apple_orchard', 'kit_weeping_willow_tree',
];

const FOLIAGE_ASSETS = [
  'foliage_berry_hawthorn_bush', 'foliage_lavender_herb_patch', 'foliage_river_reeds_lilies',
  'foliage_sunlit_meadow_wildflowers', 'foliage_wild_rose_thicket', 'foliage_woodland_fern_moss_cluster',
  'prop_wildflower_bush_cluster', 'prop_fallen_log_stump',
];

const ROCK_ASSETS = [
  'terrain_boulder_outcrop', 'rock_ariege_karst_pavement', 'rock_dry_wash_boulder_bed',
  'rock_fern_hollow_boulders', 'rock_flat_stepping_outcrop', 'rock_fractured_dolomite_block',
  'rock_frost_shattered_crag', 'rock_glacier_granite_erratic', 'rock_jagged_slate_ridge',
  'rock_layered_sandstone_bluff', 'rock_lichen_saddle_boulder', 'rock_limestone_spire_crag',
  'rock_meadow_cobble_scatter', 'rock_mossy_forest_boulders', 'rock_moss_draped_monolith',
  'rock_overhanging_ledge_shelter', 'rock_pasture_fieldstone_tumble', 'rock_quartz_veined_outcrop',
  'rock_river_gorge_slabs', 'rock_scree_talus_pile', 'rock_silver_vein_quarry_crag',
  'rock_snow_capped_alpine_tor', 'rock_split_cleft_boulder', 'rock_split_mossy_erratic',
  'rock_sunwarmed_table_slab', 'rock_tilted_schist_hogback', 'rock_waterworn_river_cobbles',
  'rock_weathered_alpine_cairn_tor', 'rock_woodland_stepped_ledges',
];

const ALL_LOD_ASSETS = [...TREE_ASSETS, ...FOLIAGE_ASSETS, ...ROCK_ASSETS];
const ROCK_SET = new Set(ROCK_ASSETS);
const FOLIAGE_SET = new Set(FOLIAGE_ASSETS);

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
      const ext = pr.extensions?.KHR_draco_mesh_compression;
      if (ext) {
        const bv = json.bufferViews[ext.bufferView];
        const slice = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
        const decoder = new dracoMod.Decoder(), dbuf = new dracoMod.DecoderBuffer(), dg = new dracoMod.Mesh();
        dbuf.Init(new Int8Array(slice.buffer, slice.byteOffset, slice.byteLength), slice.byteLength);
        const st = decoder.DecodeBufferToMesh(dbuf, dg);
        if (!st.ok()) throw new Error(`Draco decode failed on ${filePath}: ${st.error_msg()}`);
        const numPts = dg.num_points(), numFaces = dg.num_faces();
        const readVec3 = (uid) => {
          const attr = decoder.GetAttributeByUniqueId(dg, uid), arr = new dracoMod.DracoFloat32Array();
          decoder.GetAttributeFloatForAllPoints(dg, attr, arr);
          const stride = attr.num_components(), res = new Float32Array(numPts * 3);
          for (let i = 0; i < numPts; i++) { res[i * 3] = arr.GetValue(i * stride); res[i * 3 + 1] = arr.GetValue(i * stride + 1); res[i * 3 + 2] = arr.GetValue(i * stride + 2); }
          dracoMod.destroy(arr); return res;
        };
        g.setAttribute('position', new THREE.BufferAttribute(readVec3(ext.attributes.POSITION), 3));
        if (ext.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(readVec3(ext.attributes.NORMAL), 3));
        if (ext.attributes.COLOR_0 !== undefined) g.setAttribute('color', new THREE.BufferAttribute(readVec3(ext.attributes.COLOR_0), 3));
        const idxArr = new Uint32Array(numFaces * 3), ia = new dracoMod.DracoInt32Array();
        for (let f = 0; f < numFaces; f++) { decoder.GetFaceFromMesh(dg, f, ia); idxArr[f * 3] = ia.GetValue(0); idxArr[f * 3 + 1] = ia.GetValue(1); idxArr[f * 3 + 2] = ia.GetValue(2); }
        dracoMod.destroy(ia); dracoMod.destroy(dg); dracoMod.destroy(dbuf); dracoMod.destroy(decoder);
        g.setIndex(new THREE.BufferAttribute(idxArr, 1));
      } else {
        g.setAttribute('position', new THREE.BufferAttribute(readAcc(pr.attributes.POSITION).arr, 3));
        if (pr.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(readAcc(pr.attributes.NORMAL).arr, 3));
        if (pr.attributes.COLOR_0 !== undefined) {
          const { arr, norm, comps, count } = readAcc(pr.attributes.COLOR_0), div = norm ? 255 : 1;
          const c3 = new Float32Array(count * 3);
          for (let i = 0; i < count; i++) { c3[i * 3] = arr[i * comps] / div; c3[i * 3 + 1] = arr[i * comps + 1] / div; c3[i * 3 + 2] = arr[i * comps + 2] / div; }
          g.setAttribute('color', new THREE.BufferAttribute(c3, 3));
        }
        g.setIndex(new THREE.BufferAttribute(readAcc(pr.indices).arr, 1));
      }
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

function groundRockPrimitives(prims, assetName) {
  if (!ROCK_SET.has(assetName)) return;
  const all = [];
  for (const pr of prims) {
    const pa = pr.geo.getAttribute('position'), ix = pr.geo.getIndex();
    if (!pa || !pa.count) continue;
    const n = pa.count, parent = Int32Array.from({ length: n }, (_, i) => i), weldMap = new Map(), tLen = ix ? ix.count : n;
    const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
    const unite = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
    for (let i = 0; i < n; i++) {
      const k = `${Math.round(pa.getX(i) * 40)},${Math.round(pa.getY(i) * 40)},${Math.round(pa.getZ(i) * 40)}`, prev = weldMap.get(k);
      if (prev !== undefined) unite(prev, i); else weldMap.set(k, i);
    }
    const isOverlay = /flock|metal|emissive/i.test(pr.matName || '');
    for (let t = 0; t + 2 < tLen; t += 3) {
      const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, c = ix ? ix.getX(t + 2) : t + 2;
      unite(a, b); unite(b, c);
    }
    const byRoot = new Map();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      let isl = byRoot.get(r);
      if (!isl) { isl = { pa, isOverlay, verts: [], tris: [], minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, minZ: 1e9, maxZ: -1e9 }; byRoot.set(r, isl); all.push(isl); }
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); isl.verts.push(i);
      if (x < isl.minX) isl.minX = x; if (x > isl.maxX) isl.maxX = x;
      if (y < isl.minY) isl.minY = y; if (y > isl.maxY) isl.maxY = y;
      if (z < isl.minZ) isl.minZ = z; if (z > isl.maxZ) isl.maxZ = z;
    }
    for (let t = 0; t + 2 < tLen; t += 3) {
      const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, c = ix ? ix.getX(t + 2) : t + 2;
      byRoot.get(find(a))?.tris.push(a, b, c);
    }
  }
  if (!all.length) return;
  const tri = new THREE.Triangle(), pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), pt = new THREE.Vector3(), cl = new THREE.Vector3();
  const touch3D = (A, B, tol) => {
    if (A.minX > B.maxX + tol || B.minX > A.maxX + tol || A.minY > B.maxY + tol || B.minY > A.maxY + tol || A.minZ > B.maxZ + tol || B.minZ > A.maxZ + tol) return false;
    for (const [src, dst] of [[A, B], [B, A]]) for (const vi of src.verts) {
      pt.set(src.pa.getX(vi), src.pa.getY(vi), src.pa.getZ(vi));
      if (pt.x < dst.minX - tol || pt.x > dst.maxX + tol || pt.y < dst.minY - tol || pt.y > dst.maxY + tol || pt.z < dst.minZ - tol || pt.z > dst.maxZ + tol) continue;
      for (let t = 0; t + 2 < dst.tris.length; t += 3) {
        const ia = dst.tris[t], ib = dst.tris[t + 1], ic = dst.tris[t + 2];
        tri.set(pA.set(dst.pa.getX(ia), dst.pa.getY(ia), dst.pa.getZ(ia)), pB.set(dst.pa.getX(ib), dst.pa.getY(ib), dst.pa.getZ(ib)), pC.set(dst.pa.getX(ic), dst.pa.getY(ic), dst.pa.getZ(ic)));
        if (tri.closestPointToPoint(pt, cl).distanceToSquared(pt) <= tol * tol) return true;
      }
    }
    return false;
  };
  const cp = Int32Array.from({ length: all.length }, (_, i) => i), cf = (a) => { while (cp[a] !== a) a = cp[a] = cp[cp[a]]; return a; }, clusters = new Map();
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (cf(i) !== cf(j) && touch3D(all[i], all[j], 0.11)) cp[cf(j)] = cf(i);
  for (let i = 0; i < all.length; i++) { const r = cf(i); let arr = clusters.get(r); if (!arr) { arr = []; clusters.set(r, arr); } arr.push(all[i]); }
  const shiftIsl = (isl, dx, dy, dz) => {
    for (const vi of isl.verts) isl.pa.setXYZ(vi, isl.pa.getX(vi) + dx, isl.pa.getY(vi) + dy, isl.pa.getZ(vi) + dz);
    isl.minX += dx; isl.maxX += dx; isl.minY += dy; isl.maxY += dy; isl.minZ += dz; isl.maxZ += dz;
  };
  const rockClusters = [], overlayOnly = [], rocks = all.filter((x) => !x.isOverlay);
  for (const clu of clusters.values()) { if (clu.some((x) => !x.isOverlay)) rockClusters.push(clu); else overlayOnly.push(clu); }
  for (const clu of rockClusters) { let minRY = 1e9; for (const isl of clu) if (!isl.isOverlay && isl.minY < minRY) minRY = isl.minY; if (minRY > 0.03) for (const isl of clu) shiftIsl(isl, 0, -(minRY + 0.06), 0); }
  for (const clu of overlayOnly) if (rocks.length) {
    let bestD2 = 1e9, bdx = 0, bdy = 0, bdz = 0;
    for (const isl of clu) for (const vi of isl.verts) {
      pt.set(isl.pa.getX(vi), isl.pa.getY(vi), isl.pa.getZ(vi));
      for (const r of rocks) for (let t = 0; t + 2 < r.tris.length; t += 3) {
        const ia = r.tris[t], ib = r.tris[t + 1], ic = r.tris[t + 2];
        tri.set(pA.set(r.pa.getX(ia), r.pa.getY(ia), r.pa.getZ(ia)), pB.set(r.pa.getX(ib), r.pa.getY(ib), r.pa.getZ(ib)), pC.set(r.pa.getX(ic), r.pa.getY(ic), r.pa.getZ(ic)));
        const d2 = tri.closestPointToPoint(pt, cl).distanceToSquared(pt); if (d2 < bestD2) { bestD2 = d2; bdx = cl.x - pt.x; bdy = cl.y - pt.y; bdz = cl.z - pt.z; }
      }
    }
    if (bestD2 < 9) for (const isl of clu) shiftIsl(isl, bdx, bdy, bdz);
  }
  for (const isl of rocks) {
    if (isl.minY > 0.05 && isl.minY <= 0.65) {
      if (isl.maxY - isl.minY < 0.55) shiftIsl(isl, 0, -(isl.minY + 0.06), 0);
      else { const rimY = isl.minY + 0.14; for (const vi of isl.verts) if (isl.pa.getY(vi) <= rimY) isl.pa.setY(vi, -0.60); isl.minY = -0.60; }
    }
    if (isl.minY <= 0.05) { const rimY = isl.minY + 0.06; for (const vi of isl.verts) if (isl.pa.getY(vi) <= rimY) isl.pa.setY(vi, -0.60); }
  }
}

function weldByPosition(srcGeo) {
  const pa = srcGeo.getAttribute('position'), ca = srcGeo.getAttribute('color'), ix = srcGeo.getIndex();
  const n = pa.count, map = new Map(), vMap = new Int32Array(n);
  const pos = [], colSum = [], colCnt = [];
  for (let i = 0; i < n; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
    const k = `${Math.round(x * 500)},${Math.round(y * 500)},${Math.round(z * 500)}`;
    let ni = map.get(k);
    if (ni === undefined) {
      ni = map.size; map.set(k, ni);
      pos.push(x, y, z); colSum.push(0, 0, 0); colCnt.push(0);
    }
    vMap[i] = ni;
    if (ca) { colSum[ni * 3] += ca.getX(i); colSum[ni * 3 + 1] += ca.getY(i); colSum[ni * 3 + 2] += ca.getZ(i); colCnt[ni]++; }
  }
  const vCount = map.size, col = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const c = colCnt[i] || 1;
    col[i * 3] = ca ? colSum[i * 3] / c : 1; col[i * 3 + 1] = ca ? colSum[i * 3 + 1] / c : 1; col[i * 3 + 2] = ca ? colSum[i * 3 + 2] / c : 1;
  }
  const idx = [], tLen = ix ? ix.count : n;
  for (let t = 0; t + 2 < tLen; t += 3) {
    const a = vMap[ix ? ix.getX(t) : t], b = vMap[ix ? ix.getX(t + 1) : t + 1], c = vMap[ix ? ix.getX(t + 2) : t + 2];
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function simplifyPerShell(srcGeo, keepRatio, minShellVerts, maxShells = 999, minDiagRatio = 0) {
  const w = weldByPosition(srcGeo);
  w.computeBoundingBox();
  const primDiag = w.boundingBox ? w.boundingBox.min.distanceTo(w.boundingBox.max) : 1;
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
  const shellRecs = [];
  for (const tris of shells.values()) {
    let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9;
    for (const vi of tris) {
      const x = pa.getX(vi), y = pa.getY(vi), z = pa.getZ(vi);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    shellRecs.push({ tris, diag: Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) });
  }
  shellRecs.sort((a, b) => b.diag - a.diag);
  const minDiag = primDiag * minDiagRatio;
  const keptShells = shellRecs.filter((s, idx) => idx < 4 || (idx < maxShells && s.diag >= minDiag));
  const parts = [];
  for (const { tris } of keptShells) {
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
    let out = sg;
    if (vc > minShellVerts && rem > 0) {
      try {
        const cand = simplifyMod.modify(sg, rem);
        const cix = cand.getIndex(), cpa = cand.getAttribute('position');
        if (cpa && cpa.count >= 3 && (cix ? cix.count >= 3 : cpa.count >= 3)) out = cix ? cand : BufferGeometryUtils.mergeVertices(cand);
      } catch { out = sg; }
    }
    if (!out.getIndex()) out = BufferGeometryUtils.mergeVertices(out);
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
      { name: 'VCol_metal', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0.85, roughnessFactor: 0.32 }, doubleSided: false },
      { name: 'VCol_emissive', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.45 }, emissiveFactor: [0.6, 0.85, 1.0], doubleSided: false },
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
for (const asset of ALL_LOD_ASSETS) {
  const prims = readGlbPrimitives(path.join(MODELS_DIR, `${asset}.glb`));
  alignConiferTrunk(prims, asset);
  groundRockPrimitives(prims, asset);
  const isRock = ROCK_SET.has(asset), isFoliage = FOLIAGE_SET.has(asset);
  const lod1Prims = [], lod2Prims = [];
  let t0 = 0, t1 = 0, t2 = 0;
  for (const pr of prims) {
    const mn = pr.matName.toLowerCase();
    const isFlock = mn.includes('flock');
    const matIndex = mn.includes('emissive') ? 3 : mn.includes('metal') ? 2 : isFlock ? 1 : 0;
    const r1 = isRock ? 0.36 : isFoliage ? 0.30 : isFlock ? 0.24 : 0.32;
    const m1 = isRock ? 8 : isFoliage ? 5 : isFlock ? 6 : 6;
    const r2 = isRock ? 0.18 : isFoliage ? 0.14 : isFlock ? 0.10 : 0.16;
    const m2 = isRock ? 6 : isFoliage ? 4 : isFlock ? 5 : 5;
    const g1 = simplifyPerShell(pr.geo, r1, m1, isFoliage ? 20 : 36, isRock ? 0.04 : 0.06);
    const g2 = simplifyPerShell(pr.geo, r2, m2, isFoliage ? 10 : 18, isRock ? 0.08 : 0.12);
    t0 += pr.geo.getIndex().count / 3; t1 += g1.getIndex().count / 3; t2 += g2.getIndex().count / 3;
    lod1Prims.push({ matIndex, geo: g1 }); lod2Prims.push({ matIndex, geo: g2 });
  }
  sum0 += t0; sum1 += t1; sum2 += t2;
  entries.push({ name: `${asset}__lod1`, prims: lod1Prims }, { name: `${asset}__lod2`, prims: lod2Prims });
  console.log(`  ${asset.padEnd(36)} LOD0:${String(Math.round(t0)).padStart(4)} -> LOD1:${String(Math.round(t1)).padStart(4)} -> LOD2:${String(Math.round(t2)).padStart(4)}`);
}
writeGlbPack(entries, OUT_GLB);
const kb = (fs.statSync(OUT_GLB).size / 1024).toFixed(1);
console.log(`Wrote ${OUT_GLB} (${kb} KB) | Total ${ALL_LOD_ASSETS.length}-asset tris: LOD0=${Math.round(sum0)} -> LOD1=${Math.round(sum1)} (${((1 - sum1 / sum0) * 100).toFixed(1)}% cut) -> LOD2=${Math.round(sum2)} (${((1 - sum2 / sum0) * 100).toFixed(1)}% cut)`);
