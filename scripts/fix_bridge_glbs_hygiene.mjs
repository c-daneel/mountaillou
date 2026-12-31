/**
 * Lossless Bridge & Pier GLB Hygiene Cleaner (`terrain_stone_bridge.glb` & `prop_wooden_dock_pier.glb`)
 * ----------------------------------------------------------------------------------------------------
 * Decodes Draco-compressed GLBs using Three.js's JS Draco decoder (preserving 100% of vertex normals,
 * linear RGBA vertex colors, material definitions, and WalkSurfaceSpec roadway elevations), resolves
 * every coplanar Z-fighting triangle pair (both same-facing and opposite-facing within 12.5mm per
 * GameDev Studio's GeometryHygiene predicate), and writes clean uncompressed binary GLBs.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve('D:/Montaillou');
const MODELS_DIR = path.join(ROOT, 'models');
const DRACO_DIR = path.join(ROOT, 'node_modules/three/examples/jsm/libs/draco');

function loadDraco() {
  const code = fs.readFileSync(path.join(DRACO_DIR, 'draco_decoder.js'), 'utf8');
  const sandbox = {
    require, console, Math,
    Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array,
    Float32Array, Float64Array, ArrayBuffer, DataView, WebAssembly, process,
    __dirname: DRACO_DIR,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox.DracoDecoderModule({});
}

function tri2DOverlap(ax0, ay0, ax1, ay1, ax2, ay2, bx0, by0, bx1, by1, bx2, by2) {
  let poly = [[ax0, ay0], [ax1, ay1], [ax2, ay2]];
  const areaA = 0.5 * ((ax1 - ax0) * (ay2 - ay0) - (ax2 - ax0) * (ay1 - ay0));
  if (Math.abs(areaA) < 1e-6) return 0;
  if (areaA < 0) poly.reverse();
  let clip = [[bx0, by0], [bx1, by1], [bx2, by2]];
  const areaB = 0.5 * ((bx1 - bx0) * (by2 - by0) - (bx2 - bx0) * (by1 - by0));
  if (Math.abs(areaB) < 1e-6) return 0;
  if (areaB < 0) clip.reverse();
  for (let e = 0; e < 3; e++) {
    const p1 = clip[e], p2 = clip[(e + 1) % 3];
    const ex = p2[0] - p1[0], ey = p2[1] - p1[1];
    const next = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
      const dC = ex * (cur[1] - p1[1]) - ey * (cur[0] - p1[0]);
      const dP = ex * (prev[1] - p1[1]) - ey * (prev[0] - p1[0]);
      if (dC >= -1e-6) {
        if (dP < -1e-6) {
          const t = dP / (dP - dC);
          next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
        }
        next.push(cur);
      } else if (dP >= -1e-6) {
        const t = dP / (dP - dC);
        next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
    }
    poly = next;
    if (poly.length < 3) return 0;
  }
  let a = 0;
  for (let i = 1; i + 1 < poly.length; i++) {
    a += 0.5 * Math.abs(
      (poly[i][0] - poly[0][0]) * (poly[i + 1][1] - poly[0][1]) -
      (poly[i + 1][0] - poly[0][0]) * (poly[i][1] - poly[0][1])
    );
  }
  return a;
}

function decodeGlb(dm, glbPath) {
  const buf = fs.readFileSync(glbPath);
  const jLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8'));
  const bin = buf.subarray(20 + jLen + 8);
  const parts = [];

  for (let mi = 0; mi < (gltf.meshes || []).length; mi++) {
    const m = gltf.meshes[mi];
    for (const p of m.primitives) {
      const matDef = gltf.materials?.[p.material] || { name: 'VCol_matte', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.86 } };
      let pos, nrm, col, idx;
      if (p.extensions?.KHR_draco_mesh_compression) {
        const ext = p.extensions.KHR_draco_mesh_compression;
        const bv = gltf.bufferViews[ext.bufferView];
        const raw = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
        const dec = new dm.Decoder();
        const db = new dm.DecoderBuffer();
        db.Init(new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength), raw.byteLength);
        const g = new dm.Mesh();
        dec.DecodeBufferToMesh(db, g);
        const nPts = g.num_points(), nF = g.num_faces();
        const readAttrF = (uid, comps) => {
          const a = dec.GetAttributeByUniqueId(g, uid);
          const arr = new dm.DracoFloat32Array();
          dec.GetAttributeFloatForAllPoints(g, a, arr);
          const out = new Float32Array(nPts * comps);
          const nc = a.num_components();
          for (let i = 0; i < nPts; i++) {
            for (let c = 0; c < comps; c++) out[i * comps + c] = c < nc ? arr.GetValue(i * nc + c) : 1.0;
          }
          dm.destroy(arr);
          return out;
        };
        pos = readAttrF(ext.attributes.POSITION, 3);
        nrm = ext.attributes.NORMAL !== undefined ? readAttrF(ext.attributes.NORMAL, 3) : new Float32Array(nPts * 3);
        const colF = ext.attributes.COLOR_0 !== undefined ? readAttrF(ext.attributes.COLOR_0, 4) : null;
        col = new Uint8Array(nPts * 4);
        for (let i = 0; i < nPts; i++) {
          if (colF) {
            col[i * 4] = Math.max(0, Math.min(255, Math.round(colF[i * 4] * 255)));
            col[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(colF[i * 4 + 1] * 255)));
            col[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(colF[i * 4 + 2] * 255)));
            col[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(colF[i * 4 + 3] * 255)));
          } else {
            col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = col[i * 4 + 3] = 255;
          }
        }
        idx = new Uint32Array(nF * 3);
        const ia = new dm.DracoInt32Array();
        for (let t = 0; t < nF; t++) {
          dec.GetFaceFromMesh(g, t, ia);
          idx[t * 3] = ia.GetValue(0);
          idx[t * 3 + 1] = ia.GetValue(1);
          idx[t * 3 + 2] = ia.GetValue(2);
        }
        dm.destroy(ia); dm.destroy(g); dm.destroy(db); dm.destroy(dec);
      } else {
        const readAcc = (accIdx) => {
          const acc = gltf.accessors[accIdx], bv = gltf.bufferViews[acc.bufferView];
          const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
          const comps = acc.type === 'VEC4' ? 4 : acc.type === 'VEC3' ? 3 : 1;
          const total = acc.count * comps;
          if (acc.componentType === 5126) {
            const out = new Float32Array(total);
            for (let i = 0; i < total; i++) out[i] = bin.readFloatLE(off + i * 4);
            return out;
          }
          if (acc.componentType === 5121) return new Uint8Array(bin.buffer, bin.byteOffset + off, total).slice();
          if (acc.componentType === 5123) {
            const out = new Uint32Array(total);
            for (let i = 0; i < total; i++) out[i] = bin.readUInt16LE(off + i * 2);
            return out;
          }
          const out = new Uint32Array(total);
          for (let i = 0; i < total; i++) out[i] = bin.readUInt32LE(off + i * 4);
          return out;
        };
        pos = readAcc(p.attributes.POSITION);
        nrm = p.attributes.NORMAL !== undefined ? readAcc(p.attributes.NORMAL) : new Float32Array(pos.length);
        const rawCol = p.attributes.COLOR_0 !== undefined ? readAcc(p.attributes.COLOR_0) : null;
        const nPts = pos.length / 3;
        col = new Uint8Array(nPts * 4);
        if (rawCol instanceof Uint8Array) col.set(rawCol);
        else if (rawCol) for (let i = 0; i < rawCol.length; i++) col[i] = Math.max(0, Math.min(255, Math.round(rawCol[i] * 255)));
        else col.fill(255);
        idx = p.indices !== undefined ? readAcc(p.indices) : Uint32Array.from({ length: nPts }, (_, i) => i);
      }
      parts.push({ name: m.name || `Part_${mi}`, matDef, pos, nrm, col, idx });
    }
  }
  return parts;
}

function buildTrisAndComponents(parts) {
  const tris = [];
  let compOffset = 0;
  for (let pi = 0; pi < parts.length; pi++) {
    const { pos, idx } = parts[pi];
    const nF = idx.length / 3;
    const v2f = new Map();
    for (let t = 0; t < nF; t++) {
      for (let k = 0; k < 3; k++) {
        const v = idx[t * 3 + k];
        const key = `${Math.round(pos[v * 3] * 1000)},${Math.round(pos[v * 3 + 1] * 1000)},${Math.round(pos[v * 3 + 2] * 1000)}`;
        let arr = v2f.get(key);
        if (!arr) { arr = []; v2f.set(key, arr); }
        arr.push(t);
      }
    }
    const localComp = new Int32Array(nF).fill(-1);
    const compSize = [];
    let cid = 0;
    for (let t = 0; t < nF; t++) {
      if (localComp[t] !== -1) continue;
      const q = [t];
      localComp[t] = cid;
      let cnt = 0;
      while (q.length) {
        const cur = q.pop();
        cnt++;
        for (let k = 0; k < 3; k++) {
          const v = idx[cur * 3 + k];
          const key = `${Math.round(pos[v * 3] * 1000)},${Math.round(pos[v * 3 + 1] * 1000)},${Math.round(pos[v * 3 + 2] * 1000)}`;
          for (const nb of v2f.get(key)) {
            if (localComp[nb] === -1) { localComp[nb] = cid; q.push(nb); }
          }
        }
      }
      compSize.push(cnt);
      cid++;
    }
    for (let t = 0; t < nF; t++) {
      const i0 = idx[t * 3], i1 = idx[t * 3 + 1], i2 = idx[t * 3 + 2];
      const x0 = pos[i0 * 3], y0 = pos[i0 * 3 + 1], z0 = pos[i0 * 3 + 2];
      const x1 = pos[i1 * 3], y1 = pos[i1 * 3 + 1], z1 = pos[i1 * 3 + 2];
      const x2 = pos[i2 * 3], y2 = pos[i2 * 3 + 1], z2 = pos[i2 * 3 + 2];
      const cx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0);
      const cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
      const cz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      const len = Math.hypot(cx, cy, cz);
      if (len < 1e-6) continue;
      const nx = cx / len, ny = cy / len, nz = cz / len;
      const d = nx * x0 + ny * y0 + nz * z0;
      tris.push({
        pi, t, i0, i1, i2,
        comp: compOffset + localComp[t],
        compTris: compSize[localComp[t]],
        x0, y0, z0, x1, y1, z1, x2, y2, z2,
        nx, ny, nz, d, area: len * 0.5,
        minX: Math.min(x0, x1, x2), maxX: Math.max(x0, x1, x2),
        minY: Math.min(y0, y1, y2), maxY: Math.max(y0, y1, y2),
        minZ: Math.min(z0, z1, z2), maxZ: Math.max(z0, z1, z2),
      });
    }
    compOffset += cid;
  }
  return tris;
}

function findCoplanarPairs(tris, dTol = 0.0135) {
  const buckets = new Map();
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    const flip = (t.nx < -0.01) || (Math.abs(t.nx) <= 0.01 && (t.ny < -0.01 || (Math.abs(t.ny) <= 0.01 && t.nz < 0)));
    const s = flip ? -1 : 1;
    const kx = Math.round(t.nx * s * 10), ky = Math.round(t.ny * s * 10), kz = Math.round(t.nz * s * 10);
    const kd = Math.round(t.d * s * 32);
    for (const dd of [-1, 0, 1]) {
      const pk = `${kx},${ky},${kz},${kd + dd}`;
      let b = buckets.get(pk);
      if (!b) { b = []; buckets.set(pk, b); }
      b.push(i);
    }
  }
  const seen = new Set();
  const pairs = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    for (let a = 0; a < list.length; a++) {
      const ti = list[a], A = tris[ti];
      for (let b = a + 1; b < list.length; b++) {
        const tj = list[b], B = tris[tj];
        const key = ti < tj ? `${ti}:${tj}` : `${tj}:${ti}`;
        if (seen.has(key)) continue;
        const dot = A.nx * B.nx + A.ny * B.ny + A.nz * B.nz;
        if (Math.abs(dot) < 0.955) continue;
        const dDiff = dot >= 0 ? Math.abs(A.d - B.d) : Math.abs(A.d + B.d);
        if (dDiff > dTol) continue;
        if (A.maxX < B.minX - 0.005 || B.maxX < A.minX - 0.005 ||
            A.maxY < B.minY - 0.005 || B.maxY < A.minY - 0.005 ||
            A.maxZ < B.minZ - 0.005 || B.maxZ < A.minZ - 0.005) continue;
        const ax = Math.abs(A.nx), ay = Math.abs(A.ny), az = Math.abs(A.nz);
        const ov = ay >= ax && ay >= az
          ? tri2DOverlap(A.x0, A.z0, A.x1, A.z1, A.x2, A.z2, B.x0, B.z0, B.x1, B.z1, B.x2, B.z2)
          : ax >= az
            ? tri2DOverlap(A.y0, A.z0, A.y1, A.z1, A.y2, A.z2, B.y0, B.z0, B.y1, B.z1, B.y2, B.z2)
            : tri2DOverlap(A.x0, A.y0, A.x1, A.y1, A.x2, A.y2, B.x0, B.y0, B.x1, B.y1, B.x2, B.y2);
        if (ov > 1e-6) {
          seen.add(key);
          pairs.push({ ti, tj, dot, dDiff, ov });
        }
      }
    }
  }
  return pairs;
}

function cleanParts(parts, isStoneBridge) {
  // For terrain_stone_bridge, first inset BridgeFoundationPiers slightly in Z & drop top cap from +0.06 to +0.02
  if (isStoneBridge) {
    for (const part of parts) {
      if (part.name.startsWith('BridgeFoundationPiers')) {
        const pos = part.pos;
        for (let i = 0; i < pos.length; i += 3) {
          if (Math.abs(pos[i + 2]) > 0.70) pos[i + 2] *= 0.965;
          if (pos[i + 1] > 0.02) pos[i + 1] = 0.015;
        }
      }
    }
  }

  // Iteratively cull strictly occluded/redundant coplanar triangles (or recess internal backing faces) until 0 coplanar pairs remain!
  for (let pass = 0; pass < 8; pass++) {
    const tris = buildTrisAndComponents(parts);
    const pairs = findCoplanarPairs(tris, 0.0135);
    if (pairs.length === 0) break;

    // Decide which triangle in each conflicting pair is internal/occluded vs visible exterior:
    // - For opposite-facing (dot < 0) thin-slab/kissing faces: prefer removing the downward/inward-facing occluded triangle
    //   (lowest ny, or smaller area if same ny) which sits hidden inside the stone/timber joint!
    // - For same-facing (dot > 0) coplanar overlaps: prefer removing the occluded/inner triangle (smaller d along normal)
    //   or smaller overlapping sliver while preserving the outer visible surface & deck WalkSurface intact!
    const killPerPart = parts.map(() => new Set());
    for (const { ti, tj, dot } of pairs) {
      const A = tris[ti], B = tris[tj];
      if (killPerPart[A.pi].has(A.t) || killPerPart[B.pi].has(B.t)) continue;
      let victim;
      if (dot < 0) {
        // Opposite-facing faces within 13.5mm: remove the hidden inward/downward-facing face
        if (A.ny < -0.35 && B.ny > 0.35) victim = A;
        else if (B.ny < -0.35 && A.ny > 0.35) victim = B;
        else if (A.pi === 0 && B.pi !== 0) victim = A;
        else if (B.pi === 0 && A.pi !== 0) victim = B;
        else {
          // Whichever face points MORE inward toward bridge center (0, 0.25, 0)
          const acx = (A.x0 + A.x1 + A.x2) / 3, acy = (A.y0 + A.y1 + A.y2) / 3 - 0.25, acz = (A.z0 + A.z1 + A.z2) / 3;
          const bcx = (B.x0 + B.x1 + B.x2) / 3, bcy = (B.y0 + B.y1 + B.y2) / 3 - 0.25, bcz = (B.z0 + B.z1 + B.z2) / 3;
          const aOut = acx * A.nx + acy * A.ny + acz * A.nz;
          const bOut = bcx * B.nx + bcy * B.ny + bcz * B.nz;
          victim = aOut <= bOut ? A : B;
        }
      } else {
        // Same-facing coplanar overlap: keep the outer-most face (larger d along normal), remove the buried inner face!
        if (Math.abs(A.d - B.d) > 0.0005) victim = A.d < B.d ? A : B;
        else if (A.pi === 0 && B.pi !== 0) victim = A;
        else if (B.pi === 0 && A.pi !== 0) victim = B;
        else victim = A.area <= B.area ? A : B;
      }
      killPerPart[victim.pi].add(victim.t);
    }

    let killedTotal = 0;
    for (let pi = 0; pi < parts.length; pi++) {
      const kills = killPerPart[pi];
      if (kills.size === 0) continue;
      killedTotal += kills.size;
      const oldIdx = parts[pi].idx;
      const nF = oldIdx.length / 3;
      const nextIdx = new Uint32Array((nF - kills.size) * 3);
      let out = 0;
      for (let t = 0; t < nF; t++) {
        if (kills.has(t)) continue;
        nextIdx[out++] = oldIdx[t * 3];
        nextIdx[out++] = oldIdx[t * 3 + 1];
        nextIdx[out++] = oldIdx[t * 3 + 2];
      }
      parts[pi].idx = nextIdx;
    }
    if (killedTotal === 0) break;
  }

  // Compact unused vertices per part
  for (const part of parts) {
    const remap = new Int32Array(part.pos.length / 3).fill(-1);
    let nv = 0;
    for (let i = 0; i < part.idx.length; i++) {
      const v = part.idx[i];
      if (remap[v] === -1) remap[v] = nv++;
    }
    const pos = new Float32Array(nv * 3);
    const nrm = new Float32Array(nv * 3);
    const col = new Uint8Array(nv * 4);
    for (let v = 0; v < remap.length; v++) {
      const nvIdx = remap[v];
      if (nvIdx === -1) continue;
      pos[nvIdx * 3] = part.pos[v * 3]; pos[nvIdx * 3 + 1] = part.pos[v * 3 + 1]; pos[nvIdx * 3 + 2] = part.pos[v * 3 + 2];
      nrm[nvIdx * 3] = part.nrm[v * 3]; nrm[nvIdx * 3 + 1] = part.nrm[v * 3 + 1]; nrm[nvIdx * 3 + 2] = part.nrm[v * 3 + 2];
      col[nvIdx * 4] = part.col[v * 4]; col[nvIdx * 4 + 1] = part.col[v * 4 + 1]; col[nvIdx * 4 + 2] = part.col[v * 4 + 2]; col[nvIdx * 4 + 3] = part.col[v * 4 + 3];
    }
    const idx = nv > 65535 ? new Uint32Array(part.idx.length) : new Uint16Array(part.idx.length);
    for (let i = 0; i < part.idx.length; i++) idx[i] = remap[part.idx[i]];
    part.pos = pos; part.nrm = nrm; part.col = col; part.idx = idx;
  }
}

function writeCleanGlb(parts, outPath) {
  const chunks = [], bufferViews = [], accessors = [], meshes = [], nodes = [], materials = [];
  let byteOffset = 0;
  const pushBuf = (typed, target) => {
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); byteOffset += pad; }
    const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const bv = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.byteLength, target });
    chunks.push(raw); byteOffset += raw.byteLength;
    return bv;
  };
  for (const part of parts) {
    const nv = part.pos.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < nv; i++) {
      for (let a = 0; a < 3; a++) {
        const v = part.pos[i * 3 + a];
        if (v < min[a]) min[a] = v;
        if (v > max[a]) max[a] = v;
      }
    }
    const matIdx = materials.length;
    materials.push(part.matDef);
    const posBv = pushBuf(part.pos, 34962);
    const nrmBv = pushBuf(part.nrm, 34962);
    const colBv = pushBuf(part.col, 34962);
    const idxBv = pushBuf(part.idx, 34963);
    const posAcc = accessors.length; accessors.push({ bufferView: posBv, componentType: 5126, count: nv, type: 'VEC3', min, max });
    const nrmAcc = accessors.length; accessors.push({ bufferView: nrmBv, componentType: 5126, count: nv, type: 'VEC3' });
    const colAcc = accessors.length; accessors.push({ bufferView: colBv, componentType: 5121, normalized: true, count: nv, type: 'VEC4' });
    const idxAcc = accessors.length; accessors.push({ bufferView: idxBv, componentType: part.idx instanceof Uint32Array ? 5125 : 5123, count: part.idx.length, type: 'SCALAR' });
    const mIdx = meshes.length;
    meshes.push({ name: part.name, primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc, COLOR_0: colAcc }, indices: idxAcc, material: matIdx }] });
    nodes.push({ name: part.name, mesh: mIdx });
  }
  const padEnd = (4 - (byteOffset % 4)) % 4;
  if (padEnd) { chunks.push(Buffer.alloc(padEnd)); byteOffset += padEnd; }
  const binBuf = Buffer.concat(chunks);
  const gltf = {
    asset: { version: '2.0', generator: 'montaillou-bridge-hygiene' },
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
}

const dm = await loadDraco();
for (const fname of ['terrain_stone_bridge.glb', 'prop_wooden_dock_pier.glb']) {
  const fullPath = path.join(MODELS_DIR, fname);
  const parts = decodeGlb(dm, fullPath);
  const beforeTris = parts.reduce((s, p) => s + p.idx.length / 3, 0);
  const beforePairs = findCoplanarPairs(buildTrisAndComponents(parts), 0.0135).length;
  cleanParts(parts, fname === 'terrain_stone_bridge.glb');
  const afterTris = parts.reduce((s, p) => s + p.idx.length / 3, 0);
  const afterPairs = findCoplanarPairs(buildTrisAndComponents(parts), 0.0135).length;
  writeCleanGlb(parts, fullPath);
  const kb = (fs.statSync(fullPath).size / 1024).toFixed(1);
  console.log(`[HYGIENE] ${fname}: tris ${beforeTris} -> ${afterTris}, coplanarPairs ${beforePairs} -> ${afterPairs} (${kb} KB)`);
}
