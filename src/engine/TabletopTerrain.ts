import * as THREE from 'three';
import { assetUrl } from '../core/dataLoader';
import type { WorldZoneData } from '../core/types';
import { getAssetFootprint } from '../world/footprints';
import { ensureZoneTerrainUnpacked } from '../world/worldMath';
import { getBatchedWorldMaterials, WORLD_LIGHT_FIELD_PARS_GLSL, worldLightFieldUniforms } from './MaterialEnhancer';

const SLOT_TABLE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 2, 9, 11, 7, 8, 6, 10];
let cachedAtlasTex: THREE.Texture | null = null;
export function mapTileTypeToAtlasSlot(tt: number, isOverworld: boolean): number { return tt === 6 ? (isOverworld ? 6 : 11) : tt === 15 ? (isOverworld ? 10 : 7) : SLOT_TABLE[tt] ?? 0; }

export function getBiomeAtlasTexture(): THREE.Texture {
  if (cachedAtlasTex) return cachedAtlasTex;
  const tex = new THREE.TextureLoader().load(assetUrl('./textures/biome_atlas_rgba.png'), (l) => { l.needsUpdate = true; });
  tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; tex.flipY = true;
  return (cachedAtlasTex = tex);
}

export function getTerrainHeightExact(zone: WorldZoneData, x: number, z: number): number {
  ensureZoneTerrainUnpacked(zone);
  const W = zone.width, D = zone.depth, cx = Math.max(0, Math.min(W - 1.001, x)), cz = Math.max(0, Math.min(D - 1.001, z));
  const x0 = Math.floor(cx), z0 = Math.floor(cz), fx = cx - x0, fz = cz - z0, r0 = z0 * W + x0, r1 = r0 + W;
  return ((zone.height[r0] ?? 0) * (1 - fx) + (zone.height[r0 + 1] ?? 0) * fx) * (1 - fz) + ((zone.height[r1] ?? 0) * (1 - fx) + (zone.height[r1 + 1] ?? 0) * fx) * fz;
}

function buildPackedBiomeMapTexture(zone: WorldZoneData): THREE.DataTexture {
  ensureZoneTerrainUnpacked(zone);
  const W = zone.width, D = zone.depth, isOverworld = zone.id === 'overworld', slots = new Uint8Array(W * D), data = new Uint8Array(W * D * 4);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const idx = z * W + x, tt = zone.tileType[idx] ?? 0, h = zone.height[idx] ?? 0;
    slots[idx] = isOverworld && h >= 118.0 && tt !== 8 ? 10 : mapTileTypeToAtlasSlot(tt, isOverworld);
  }
  for (let z = 0; z < D; z++) {
    const r0 = z * W, r1 = Math.min(D - 1, z + 1) * W;
    for (let x = 0; x < W; x++) {
      const x1 = Math.min(W - 1, x + 1), out = (r0 + x) * 4;
      data[out] = slots[r0 + x]; data[out + 1] = slots[r0 + x1]; data[out + 2] = slots[r1 + x]; data[out + 3] = slots[r1 + x1];
    }
  }
  const tex = new THREE.DataTexture(data, W, D, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.flipY = false; tex.needsUpdate = true;
  return tex;
}

export interface MicroFloraChunk { cx: number; cz: number; visible: boolean; meshes: THREE.Mesh[]; }
export interface MicroFloraBundle { group: THREE.Group; chunks: MicroFloraChunk[]; ensureFloraNear?: (fx: number, fz: number, radius?: number) => void; dispose: () => void; }
interface PrimitiveTemplate { pos: Float32Array; norm: Float32Array; idx: Uint16Array; vCount: number; iCount: number; }
interface FloraRec { kind: number; x: number; y: number; z: number; s: number; yaw: number; r: number; g: number; b: number; }

function toTemplate(src: THREE.BufferGeometry): PrimitiveTemplate {
  const posAttr = src.getAttribute('position'); if (!src.getAttribute('normal')) src.computeVertexNormals();
  const normAttr = src.getAttribute('normal'), vCount = posAttr.count, pos = new Float32Array(vCount * 3), norm = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    pos[o] = posAttr.getX(i); pos[o + 1] = posAttr.getY(i); pos[o + 2] = posAttr.getZ(i);
    norm[o] = normAttr.getX(i); norm[o + 1] = normAttr.getY(i); norm[o + 2] = normAttr.getZ(i);
  }
  const srcIdx = src.getIndex(), idx = srcIdx ? Uint16Array.from({ length: srcIdx.count }, (_, i) => srcIdx.getX(i)) : Uint16Array.from({ length: vCount }, (_, i) => i);
  src.dispose(); return { pos, norm, idx, vCount, iCount: idx.length };
}

function bakeMergedFloraGeo(templates: PrimitiveTemplate[], items: FloraRec[]): THREE.BufferGeometry {
  let totalV = 0, totalI = 0;
  for (const it of items) { totalV += templates[it.kind].vCount; totalI += templates[it.kind].iCount; }
  const pos = new Float32Array(totalV * 3), norm = new Float32Array(totalV * 3), col = new Float32Array(totalV * 3), idx = totalV > 65535 ? new Uint32Array(totalI) : new Uint16Array(totalI);
  let vOff = 0, iOff = 0;
  for (const it of items) {
    const t = templates[it.kind], cy = Math.cos(it.yaw), sy = Math.sin(it.yaw), sc = it.s;
    for (let i = 0; i < t.vCount; i++) {
      const si = i * 3, di = (vOff + i) * 3, px = t.pos[si] * sc, py = t.pos[si + 1] * sc, pz = t.pos[si + 2] * sc, nx = t.norm[si], ny = t.norm[si + 1], nz = t.norm[si + 2];
      pos[di] = px * cy + pz * sy + it.x; pos[di + 1] = py + it.y; pos[di + 2] = -px * sy + pz * cy + it.z;
      norm[di] = nx * cy + nz * sy; norm[di + 1] = ny; norm[di + 2] = -nx * sy + nz * cy;
      col[di] = it.r; col[di + 1] = it.g; col[di + 2] = it.b;
    }
    for (let i = 0; i < t.iCount; i++) idx[iOff + i] = t.idx[i] + vOff;
    vOff += t.vCount; iOff += t.iCount;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingSphere();
  return geo;
}

function makeBladeTemplate(blades: number, phase: number, halfW: number, offR: number, baseH: number, hStep: number, hMod: number): PrimitiveTemplate {
  const g = new THREE.BufferGeometry(), v: number[] = [], n: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + phase, ca = Math.cos(a), sa = Math.sin(a), px = -sa * halfW, pz = ca * halfW, ox = ca * offR, oz = sa * offR;
    v.push(ox + px, 0, oz + pz, ox - px, 0, oz - pz, ox + ca * 0.14, baseH + (b % hMod) * hStep, oz + sa * 0.14);
    n.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  return toTemplate(g);
}

const BLDG_FLORA_CLEAR = new Set(['terrain_cottage', 'terrain_watermill', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_chateau_ruin', 'bldg_carnesses_chapel']);

export function buildBatchedMicroFlora(zone: WorldZoneData): MicroFloraBundle {
  const group = new THREE.Group(), chunks: MicroFloraChunk[] = [], allGeos: THREE.BufferGeometry[] = [];
  if (zone.id.startsWith('int_')) return { group, chunks, dispose: () => {} };
  const isSub = zone.id !== 'overworld', W = zone.width, D = zone.depth;
  const tuftTpl = makeBladeTemplate(4, 0.35, 0.06, 0, 0.24, 0.08, 2), reedTpl = makeBladeTemplate(5, 0.15, 0.038, 0.09, 0.52, 0.14, 3);
  const shrubRaw = new THREE.BufferGeometry(), fVerts: number[] = [], fNorms: number[] = [];
  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI * 2 + (b % 2) * 0.22, ca = Math.cos(a), sa = Math.sin(a), px = -sa * 0.075, pz = ca * 0.075, reach = 0.26 + (b % 3) * 0.05;
    const hMid = 0.17 + (b % 2) * 0.05, hTip = 0.11 + (b % 3) * 0.04, bx1 = ca * 0.02 + px, bz1 = sa * 0.02 + pz, bx2 = ca * 0.02 - px, bz2 = sa * 0.02 - pz;
    const mx1 = ca * reach * 0.56 + px * 0.8, mz1 = sa * reach * 0.56 + pz * 0.8, mx2 = ca * reach * 0.56 - px * 0.8, mz2 = sa * reach * 0.56 - pz * 0.8;
    fVerts.push(bx1, 0, bz1, mx1, hMid, mz1, bx2, 0, bz2, bx2, 0, bz2, mx1, hMid, mz1, mx2, hMid, mz2, mx1, hMid, mz1, ca * reach, hTip, sa * reach, mx2, hMid, mz2);
    for (let k = 0; k < 9; k++) fNorms.push(ca * 0.25, 0.96, sa * 0.25);
  }
  shrubRaw.setAttribute('position', new THREE.Float32BufferAttribute(fVerts, 3)); shrubRaw.setAttribute('normal', new THREE.Float32BufferAttribute(fNorms, 3));
  const rockRaw = new THREE.OctahedronGeometry(0.16, 1); rockRaw.scale(1.32, 0.56, 1.12);
  const allTpls = [tuftTpl, reedTpl, toTemplate(shrubRaw), toTemplate(rockRaw), toTemplate(new THREE.OctahedronGeometry(0.068, 0))];
  const tuftFarTpl = makeBladeTemplate(2, 0.35, 0.068, 0, 0.25, 0.08, 2), reedFarTpl = makeBladeTemplate(2, 0.15, 0.044, 0.08, 0.54, 0.14, 2);
  const shrubFarRaw = new THREE.BufferGeometry(), sfVerts: number[] = [], sfNorms: number[] = [];
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI * 2 + 0.18, ca = Math.cos(a), sa = Math.sin(a), px = -sa * 0.095, pz = ca * 0.095, reach = 0.28 + (b % 2) * 0.04;
    const hMid = 0.18 + (b % 2) * 0.04, hTip = 0.12 + (b % 2) * 0.03;
    sfVerts.push(ca * 0.02 + px, 0, sa * 0.02 + pz, ca * reach * 0.58 + px * 0.75, hMid, sa * reach * 0.58 + pz * 0.75, ca * 0.02 - px, 0, sa * 0.02 - pz,
      ca * 0.02 - px, 0, sa * 0.02 - pz, ca * reach * 0.58 + px * 0.75, hMid, sa * reach * 0.58 + pz * 0.75, ca * reach, hTip, sa * reach);
    for (let k = 0; k < 6; k++) sfNorms.push(ca * 0.25, 0.96, sa * 0.25);
  }
  shrubFarRaw.setAttribute('position', new THREE.Float32BufferAttribute(sfVerts, 3)); shrubFarRaw.setAttribute('normal', new THREE.Float32BufferAttribute(sfNorms, 3));
  const rockFarRaw = new THREE.OctahedronGeometry(0.16, 0); rockFarRaw.scale(1.32, 0.56, 1.12);
  const farTpls = [tuftFarTpl, reedFarTpl, toTemplate(shrubFarRaw), toTemplate(rockFarRaw), toTemplate(new THREE.TetrahedronGeometry(0.075, 0))];
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide });
  leafMat.customProgramCacheKey = () => 'mont_flora_upnormal_v2_wl1';
  leafMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, worldLightFieldUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloraWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloraWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFloraWPos;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vFloraWPos, vec3(0.0, 1.0, 0.0), uWorldLightRange.x, uWorldLightRange.y) * 0.36;`);
  };
  const bldgBlocked = new Uint8Array(W * D);
  for (const inst of zone.instances) {
    if (isSub) {
      if (inst.asset.startsWith('enemy_') || inst.asset.startsWith('animal_') || inst.asset.startsWith('npc_')) continue;
      const bx = Math.round(inst.x), bz = Math.round(inst.z), r2 = inst.asset.includes('rail') ? 2 : 1;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const xx = bx + dx, zz = bz + dz; if (xx >= 0 && xx < W && zz >= 0 && zz < D && dx * dx + dz * dz <= r2) bldgBlocked[zz * W + xx] = 1; }
    } else if (inst.asset.startsWith('bldg_') || inst.asset.startsWith('kit_abbey') || inst.asset.startsWith('kit_watch') || BLDG_FLORA_CLEAR.has(inst.asset)) {
      const bx = Math.round(inst.x), bz = Math.round(inst.z);
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const xx = bx + dx, zz = bz + dz; if (xx >= 0 && xx < W && zz >= 0 && zz < D && dx * dx + dz * dz <= 7) bldgBlocked[zz * W + xx] = 1; }
    }
  }
  const pal = (arr: number[]) => arr.map((hex): [number, number, number] => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; });
  const grassP = pal(isSub ? [0x2a5a44, 0x35694e, 0x244c3b, 0x3f6e4c] : [0x4c6830, 0x5c7738, 0x6d8240, 0x7a8546, 0x425b2a]), rockP = pal(isSub ? [0x5c626e, 0x706a62, 0x4c525e, 0x7c7870] : [0x8b8374, 0x767066, 0x9b9180, 0x67655b]);
  const flowerP = pal(isSub ? [0x38d8d0, 0x7c5ca8, 0xd8a84a] : [0xe8c84a, 0xf2ebe0, 0xd87c4a, 0x9f7ce0]), reedP = pal(isSub ? [0x285a48, 0x346b56, 0x204b3c] : [0x446631, 0x54773a, 0x648040, 0x3b592b]), shrubP = pal(isSub ? [0x285c44, 0x336b4e, 0x224c38, 0x3d6e4a] : [0x46642c, 0x547234, 0x627c3b, 0x3f5b28, 0x6b7b3e]);
  const CELL = !isSub && W >= 400 ? 64 : 48;
  if (!isSub && W >= 400) {
    // Lazy chunk-streamed micro-flora for 960×960 overworld: zero upfront whole-map scan!
    const builtCells = new Set<string>(), cols = Math.ceil(W / CELL), rows = Math.ceil(D / CELL);
    const buildCell = (qx: number, qz: number) => {
      const k = `${qx}_${qz}`;
      if (builtCells.has(k) || qx < 0 || qz < 0 || qx >= cols || qz >= rows) return;
      builtCells.add(k);
      let seed = ((Math.imul(qx + 17, 73856093) ^ Math.imul(qz + 31, 19349663) ^ 4242) >>> 0);
      const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
      const pickPal = (p: Array<[number, number, number]>) => p[(rnd() * p.length) | 0];
      const list: FloraRec[] = [];
      const x0 = Math.max(10, qx * CELL), x1 = Math.min(W - 10, (qx + 1) * CELL);
      const z0 = Math.max(14, qz * CELL), z1 = Math.min(D - 12, (qz + 1) * CELL);
      for (let gz = z0; gz < z1; gz += 2) for (let gx = x0; gx < x1; gx += 2) {
        const idx = gz * W + gx, tt = zone.tileType[idx], h = zone.height[idx];
        const adj = (t: number) => zone.tileType[idx - 1] === t || zone.tileType[idx + 1] === t || zone.tileType[idx - W] === t || zone.tileType[idx + W] === t;
        if ((tt === 9 || (tt !== 8 && adj(8))) && tt !== 4 && tt !== 5 && tt !== 6 && h < 2.2) {
          const rx = gx + (rnd() - 0.5) * 1.4, rz = gz + (rnd() - 0.5) * 1.4, ry = getTerrainHeightExact(zone, rx, rz);
          if (ry > -0.15 && ry < 1.3) {
            if (rnd() < 0.55) { const [r, g, b] = pickPal(reedP); list.push({ kind: 1, x: rx, y: Math.max(0.02, ry - 0.04), z: rz, s: 0.8 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
            if (rnd() < 0.42) { const [r, g, b] = pickPal(rockP); list.push({ kind: 3, x: rx + (rnd() - 0.5) * 0.7, y: Math.max(-0.02, ry - 0.04), z: rz + (rnd() - 0.5) * 0.7, s: 0.72 + rnd() * 0.9, yaw: rnd() * Math.PI * 2, r, g, b }); }
          }
        }
        if ((tt !== 0 && tt !== 1 && tt !== 2 && tt !== 9) || h < 0.35 || h > 106.0 || Math.abs((zone.height[idx + 1] ?? h) - h) + Math.abs((zone.height[idx + W] ?? h) - h) > 0.88) continue;
        const rx = gx + (rnd() - 0.5) * 1.75, rz = gz + (rnd() - 0.5) * 1.75;
        if (bldgBlocked[Math.round(rz) * W + Math.round(rx)]) continue;
        const ry = getTerrainHeightExact(zone, rx, rz), roll = rnd(), nearRoad = adj(4) || adj(5);
        if (nearRoad && roll < 0.32) { const [r, g, b] = pickPal(rockP); list.push({ kind: 3, x: rx, y: ry - 0.02, z: rz, s: 0.48 + rnd() * 0.55, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.44) { const [r, g, b] = pickPal(grassP); list.push({ kind: 0, x: rx, y: ry - 0.02, z: rz, s: 0.75 + rnd() * 0.75, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.56) { const [r, g, b] = pickPal(shrubP); list.push({ kind: 2, x: rx, y: ry - 0.04, z: rz, s: 0.62 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.66) { const [r, g, b] = pickPal(rockP); list.push({ kind: 3, x: rx, y: ry + 0.01, z: rz, s: 0.55 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.74 && tt !== 2) { const [r, g, b] = pickPal(flowerP); list.push({ kind: 4, x: rx, y: ry + 0.14, z: rz, s: 0.65 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
      }
      if (!list.length) return;
      const geo0 = bakeMergedFloraGeo(allTpls, list), geo1 = bakeMergedFloraGeo(farTpls, list);
      allGeos.push(geo0, geo1);
      const m0 = new THREE.Mesh(geo0, leafMat); m0.receiveShadow = true; m0.castShadow = false; m0.matrixAutoUpdate = false; m0.updateMatrix();
      const m1 = new THREE.Mesh(geo1, leafMat); m1.receiveShadow = true; m1.castShadow = false; m1.visible = false; m1.matrixAutoUpdate = false; m1.updateMatrix();
      group.add(m0, m1); chunks.push({ cx: qx * CELL + CELL * 0.5, cz: qz * CELL + CELL * 0.5, visible: true, meshes: [m0, m1] });
    };
    const ensureFloraNear = (fx: number, fz: number, radius = 84) => {
      const qx0 = Math.max(0, Math.floor((fx - radius) / CELL)), qx1 = Math.min(cols - 1, Math.floor((fx + radius) / CELL));
      const qz0 = Math.max(0, Math.floor((fz - radius) / CELL)), qz1 = Math.min(rows - 1, Math.floor((fz + radius) / CELL));
      let builtNow = 0;
      for (let qz = qz0; qz <= qz1 && builtNow < 12; qz++) for (let qx = qx0; qx <= qx1 && builtNow < 12; qx++) {
        const k = `${qx}_${qz}`;
        if (!builtCells.has(k) && Math.hypot(qx * CELL + CELL * 0.5 - fx, qz * CELL + CELL * 0.5 - fz) <= radius + CELL * 0.65) { buildCell(qx, qz); builtNow++; }
      }
    };
    return { group, chunks, ensureFloraNear, dispose: () => { for (const g of allGeos) g.dispose(); leafMat.dispose(); } };
  }
  const allBuckets = new Map<string, { qx: number; qz: number; list: FloraRec[] }>(), pushRec = (rec: FloraRec) => { const qx = Math.floor(rec.x / CELL), qz = Math.floor(rec.z / CELL), k = `${qx}_${qz}`; let b = allBuckets.get(k); if (!b) { b = { qx, qz, list: [] }; allBuckets.set(k, b); } b.list.push(rec); };
  let seed = 4242, tuftC = 0, reedC = 0, shrubC = 0, rockC = 0, flowerC = 0;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, pickPal = (p: Array<[number, number, number]>) => p[(rnd() * p.length) | 0];
  for (let gz = isSub ? 6 : 14; gz < D - (isSub ? 6 : 12); gz += 2) for (let gx = isSub ? 6 : 10; gx < W - (isSub ? 6 : 10); gx += 2) {
    const idx = gz * W + gx, tt = zone.tileType[idx], h = zone.height[idx], adj = (t: number) => zone.tileType[idx - 1] === t || zone.tileType[idx + 1] === t || zone.tileType[idx - W] === t || zone.tileType[idx + W] === t;
    if (isSub) {
      if (tt === 12 || tt === 15 || h < -0.8 || h > 2.4 || (zone.waterLevel > -1.5 && h < zone.waterLevel + 0.04)) continue;
      const rx = gx + (rnd() - 0.5) * 1.45, rz = gz + (rnd() - 0.5) * 1.45;
      if (bldgBlocked[Math.round(rz) * W + Math.round(rx)]) continue;
      const ry = getTerrainHeightExact(zone, rx, rz), nearW = zone.waterLevel > -1.5 && adj(8), nearWall = adj(12), roll = rnd();
      if (nearW && roll < 0.55 && reedC < 650) { reedC++; const [r, g, b] = pickPal(reedP); pushRec({ kind: 1, x: rx, y: Math.max(zone.waterLevel + 0.01, ry - 0.03), z: rz, s: 0.65 + rnd() * 0.55, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if ((tt === 2 || tt === 1 || nearW) && roll < 0.34 && shrubC < 900) { shrubC++; const [r, g, b] = pickPal(shrubP); pushRec({ kind: 2, x: rx, y: ry - 0.02, z: rz, s: 0.55 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if ((tt === 2 || tt === 1 || nearWall || nearW) && roll < 0.56 && tuftC < 1600) { tuftC++; const [r, g, b] = pickPal(grassP); pushRec({ kind: 0, x: rx, y: ry - 0.01, z: rz, s: 0.65 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if (roll < (nearWall ? 0.88 : 0.44) && rockC < 2600) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx, y: ry - 0.01, z: rz, s: 0.45 + rnd() * 0.72, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if (tt === 10 && roll < 0.65 && flowerC < 320) { flowerC++; const [r, g, b] = pickPal(flowerP); pushRec({ kind: 4, x: rx, y: ry + 0.05, z: rz, s: 0.6 + rnd() * 0.5, yaw: rnd() * Math.PI * 2, r, g, b }); }
      continue;
    }
    if ((tt === 9 || (tt !== 8 && adj(8))) && tt !== 4 && tt !== 5 && tt !== 6 && h < 2.2) {
      const rx = gx + (rnd() - 0.5) * 1.4, rz = gz + (rnd() - 0.5) * 1.4, ry = getTerrainHeightExact(zone, rx, rz);
      if (ry > -0.15 && ry < 1.3) {
        if (rnd() < 0.62 && reedC < 850) { reedC++; const [r, g, b] = pickPal(reedP); pushRec({ kind: 1, x: rx, y: Math.max(0.02, ry - 0.04), z: rz, s: 0.8 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
        if (rnd() < 0.50 && rockC < 1800) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx + (rnd() - 0.5) * 0.7, y: Math.max(-0.02, ry - 0.04), z: rz + (rnd() - 0.5) * 0.7, s: 0.72 + rnd() * 0.9, yaw: rnd() * Math.PI * 2, r, g, b }); }
      }
    }
    if ((tt !== 0 && tt !== 1 && tt !== 2 && tt !== 9) || h < 0.35 || h > 14.5 || Math.abs((zone.height[idx + 1] ?? h) - h) + Math.abs((zone.height[idx + W] ?? h) - h) > 0.78) continue;
    const rx = gx + (rnd() - 0.5) * 1.75, rz = gz + (rnd() - 0.5) * 1.75;
    if (bldgBlocked[Math.round(rz) * W + Math.round(rx)]) continue;
    const ry = getTerrainHeightExact(zone, rx, rz), roll = rnd(), nearRoad = adj(4) || adj(5);
    if (nearRoad && roll < 0.35 && rockC < 1800) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx, y: ry - 0.02, z: rz, s: 0.48 + rnd() * 0.55, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.48 && tuftC < 3600) { tuftC++; const [r, g, b] = pickPal(grassP); pushRec({ kind: 0, x: rx, y: ry - 0.02, z: rz, s: 0.75 + rnd() * 0.75, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.62 && shrubC < 950) { shrubC++; const [r, g, b] = pickPal(shrubP); pushRec({ kind: 2, x: rx, y: ry - 0.04, z: rz, s: 0.62 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.74 && rockC < 1800) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx, y: ry + 0.01, z: rz, s: 0.55 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.84 && tt !== 2 && flowerC < 800) { flowerC++; const [r, g, b] = pickPal(flowerP); pushRec({ kind: 4, x: rx, y: ry + 0.14, z: rz, s: 0.65 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
  }
  for (const { qx, qz, list } of allBuckets.values()) {
    const geo0 = bakeMergedFloraGeo(allTpls, list), geo1 = bakeMergedFloraGeo(farTpls, list);
    allGeos.push(geo0, geo1);
    const m0 = new THREE.Mesh(geo0, leafMat); m0.receiveShadow = true; m0.castShadow = false; m0.matrixAutoUpdate = false; m0.updateMatrix();
    const m1 = new THREE.Mesh(geo1, leafMat); m1.receiveShadow = true; m1.castShadow = false; m1.visible = false; m1.matrixAutoUpdate = false; m1.updateMatrix();
    group.add(m0, m1); chunks.push({ cx: qx * CELL + CELL * 0.5, cz: qz * CELL + CELL * 0.5, visible: true, meshes: [m0, m1] });
  }
  return { group, chunks, dispose: () => { for (const g of allGeos) g.dispose(); leafMat.dispose(); } };
}

function srgbLinC(c: number): number { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function karstHash3(x: number, y: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function karstNoise2(x: number, z: number): number {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = karstHash3(xi, 11, zi), b = karstHash3(xi + 1, 11, zi), c = karstHash3(xi, 11, zi + 1), d = karstHash3(xi + 1, 11, zi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

const CLIFF_KEEP_CLEAR_PREFIXES = [
  'bldg_', 'kit_occitan_', 'kit_alpine_', 'kit_comus_', 'kit_valfoix_', 'kit_castellas_', 'kit_thermal_',
  'kit_abbey_', 'kit_castrum_', 'kit_drystone_', 'kit_palisade_', 'kit_bastion_', 'kit_montsegur_',
  'kit_city_', 'kit_river_quay', 'kit_churchyard_', 'kit_camurac_', 'kit_cliff_ledge', 'kit_cliff_stone_steps',
  'kit_cliff_overhang', 'kit_canyon_natural_arch', 'kit_chasm_stone_bridge', 'kit_timber_trestle',
  'kit_stone_staircase', 'kit_retaining_wall', 'kit_limestone_cave', 'kit_cliff_crypt', 'kit_granary_cellar',
  'kit_smuggler_cliff', 'kit_mine_', 'kit_quarry_', 'kit_smelting_', 'kit_watchtower_', 'kit_stone_millrace',
  'kit_toll_gatehouse', 'kit_inquisition_', 'kit_border_watch',
];
const CLIFF_KEEP_CLEAR_EXACT = new Set([
  'terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill', 'terrain_watchtower',
  'terrain_chateau_ruin', 'terrain_mine_entrance', 'terrain_stone_bridge', 'terrain_city_gate',
  'terrain_city_corner_tower', 'terrain_cliff_arch', 'terrain_stone_well', 'prop_town_fountain_plaza',
  'kit_watch_chapel_knoll', 'kit_standing_stone_ring', 'prop_wooden_dock_pier', 'kit_stepping_stone_ford',
]);

function buildCliffExcludeMask(zone: WorldZoneData): Uint8Array {
  const W = zone.width, D = zone.depth, mask = new Uint8Array(W * D);
  for (let z = 0; z < D; z++) {
    const row = z * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x, tt = zone.tileType[idx];
      if (tt === 8 || tt === 13 || tt === 4 || tt === 5 || tt === 6 || tt === 3) {
        mask[idx] = 1;
        const r = tt === 8 || tt === 13 ? 1 : 1;
        const h0 = zone.height[idx];
        for (let dz = -r; dz <= r; dz++) {
          const nz = z + dz; if (nz < 0 || nz >= D) continue;
          for (let dx = -r; dx <= r; dx++) {
            const nx = x + dx; if (nx < 0 || nx >= W) continue;
            const nIdx = nz * W + nx;
            if (tt === 8 || tt === 13) { if (zone.height[nIdx] < h0 + 2.6) mask[nIdx] = 1; }
            else mask[nIdx] = 1;
          }
        }
      }
    }
  }
  for (const inst of zone.instances) {
    const a = inst.asset;
    if (!CLIFF_KEEP_CLEAR_EXACT.has(a) && !CLIFF_KEEP_CLEAR_PREFIXES.some((p) => a.startsWith(p))) continue;
    const fp = getAssetFootprint(a), sc = inst.scale || 1;
    let rad = 2.6 * sc;
    if (fp) {
      if (fp.kind === 'obb') rad = Math.hypot(Math.max(Math.abs(fp.x0), Math.abs(fp.x1)), Math.max(Math.abs(fp.z0), Math.abs(fp.z1))) * sc + 1.3;
      else if (fp.kind === 'circle') rad = fp.radius * sc + 1.2;
      else if (fp.kind === 'compound') {
        let m = 2.0;
        for (const b of fp.boxes) m = Math.max(m, Math.hypot(Math.max(Math.abs(b.x0), Math.abs(b.x1)), Math.max(Math.abs(b.z0), Math.abs(b.z1))));
        rad = m * sc + 1.4;
      }
    }
    const r2 = rad * rad, ri = Math.ceil(rad);
    const x0 = Math.max(0, Math.floor(inst.x - ri)), x1 = Math.min(W - 1, Math.ceil(inst.x + ri));
    const z0 = Math.max(0, Math.floor(inst.z - ri)), z1 = Math.min(D - 1, Math.ceil(inst.z + ri));
    for (let z = z0; z <= z1; z++) {
      const row = z * W, dz = z - inst.z;
      for (let x = x0; x <= x1; x++) if ((x - inst.x) ** 2 + dz * dz <= r2) mask[row + x] = 1;
    }
  }
  return mask;
}

// Weathered warm-grey Pyrenean karst limestone palette (linear RGB, harmonized with Le Castellas & Gorges concept art)
const K_HI: [number, number, number] = [srgbLinC(0xbb / 255), srgbLinC(0xb4 / 255), srgbLinC(0xa6 / 255)];
const K_MID: [number, number, number] = [srgbLinC(0x9f / 255), srgbLinC(0x98 / 255), srgbLinC(0x8a / 255)];
const K_LO: [number, number, number] = [srgbLinC(0x7c / 255), srgbLinC(0x76 / 255), srgbLinC(0x69 / 255)];
const K_CRV: [number, number, number] = [srgbLinC(0x62 / 255), srgbLinC(0x5c / 255), srgbLinC(0x51 / 255)];
const K_OCH: [number, number, number] = [srgbLinC(0x9c / 255), srgbLinC(0x8d / 255), srgbLinC(0x72 / 255)];
const K_TRF: [number, number, number] = [srgbLinC(0x6b / 255), srgbLinC(0x79 / 255), srgbLinC(0x3e / 255)];
const K_SNW: [number, number, number] = [srgbLinC(0xeb / 255), srgbLinC(0xf1 / 255), srgbLinC(0xf8 / 255)];

function buildChunkKarstCliffsGeo(
  zone: WorldZoneData, excludeMask: Uint8Array, cx: number, cz: number, segX: number, segZ: number, cellStep: number
): THREE.BufferGeometry {
  const W = zone.width, D = zone.depth;
  const pos: number[] = [], nrm: number[] = [], col: number[] = [];
  const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
  ];
  const pushTri = (
    ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx0: number, cy0: number, cz0: number,
    seedVal: number, ochreMix: number, strataGroove: number
  ) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx0 - ax, vy = cy0 - ay, vz = cz0 - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-5) return;
    nx /= len; ny /= len; nz /= len;
    const midY = (ay + by + cy0) / 3;
    let rgb = ny > 0.35 ? mix3(K_MID, K_HI, Math.min(1, (ny - 0.35) * 1.45)) : mix3(K_LO, K_MID, Math.max(0, (ny + 0.45) / 0.8));
    if (strataGroove > 0) rgb = mix3(rgb, K_CRV, strataGroove * 0.42);
    if (ochreMix > 0) rgb = mix3(rgb, K_OCH, ochreMix * 0.28);
    if (ny > 0.72) {
      if (midY >= 108.0) rgb = mix3(rgb, K_SNW, Math.min(0.92, (midY - 108.0) / 24.0));
      else if (midY < 102.0) rgb = mix3(rgb, K_TRF, Math.min(0.72, (ny - 0.72) * 2.8) * (0.45 + 0.55 * seedVal));
    }
    const shade = 0.90 + seedVal * 0.16;
    const r = Math.min(1, rgb[0] * shade), g = Math.min(1, rgb[1] * shade), b = Math.min(1, rgb[2] * shade);
    pos.push(ax, ay, az, bx, by, bz, cx0, cy0, cz0);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    col.push(r, g, b, r, g, b, r, g, b);
  };
  const hAt = (x: number, z: number) => getTerrainHeightExact(zone, x, z);
  const xEnd = Math.min(W - 3, cx + segX), zEnd = Math.min(D - 3, cz + segZ);
  for (let gz = Math.max(2, cz); gz < zEnd; gz += cellStep) {
    for (let gx = Math.max(2, cx); gx < xEnd; gx += cellStep) {
      const r0 = karstHash3(gx * 3, 17, gz * 3), r1 = karstHash3(gx * 3 + 1, 29, gz * 3 + 2);
      const r2 = karstHash3(gx * 3 + 2, 43, gz * 3 + 1), r3 = karstHash3(gx * 3 + 5, 61, gz * 3 + 7);
      const wx = gx + (r0 - 0.5) * cellStep * 0.75, wz = gz + (r1 - 0.5) * cellStep * 0.75;
      const ix = Math.round(wx), iz = Math.round(wz);
      if (ix < 2 || ix >= W - 2 || iz < 2 || iz >= D - 2) continue;
      const idx = iz * W + ix;
      if (excludeMask[idx]) continue;
      const tt = zone.tileType[idx];
      const hC = hAt(wx, wz);
      const hL = hAt(wx - 1.5, wz), hR = hAt(wx + 1.5, wz), hU = hAt(wx, wz - 1.5), hD = hAt(wx, wz + 1.5);
      const gxH = (hR - hL) / 3.0, gzH = (hD - hU) / 3.0, slope = Math.hypot(gxH, gzH);
      const isRockTile = tt === 7 || tt === 15;
      if (slope < (isRockTile ? 0.25 : 0.42)) continue;
      const invS = 1 / Math.max(slope, 1e-4), nx = -gxH * invS, nz = -gzH * invS, tx = nz, tz = -nx;
      // Ensure downhill protrusion stays clear of excluded roads/water/buildings
      const fxChk = Math.round(wx + nx * 1.4), fzChk = Math.round(wz + nz * 1.4);
      if (fxChk >= 0 && fxChk < W && fzChk >= 0 && fzChk < D && excludeMask[fzChk * W + fxChk]) continue;
      const hMax = Math.max(hC, hL, hR, hU, hD), hMin = Math.min(hC, hL, hR, hU, hD);
      const strataWarp = karstNoise2(wx * 0.04, wz * 0.04) * 2.6 + Math.sin(wx * 0.025 - wz * 0.021) * 1.4;
      const bedStep = 2.2 + karstNoise2(wx * 0.018 + 9, wz * 0.018 - 4) * 1.5;
      const snappedTop = Math.round((hMax + strataWarp) / bedStep) * bedStep - strataWarp;
      const topY = Math.min(hC + 1.45, Math.max(hC + 0.18, hMax * 0.45 + snappedTop * 0.55 + (r2 - 0.45) * 0.45));
      const botY = hMin - Math.min(3.6, 1.25 + slope * 1.55);
      const wHalf = cellStep * (0.80 + r2 * 0.44);
      const dFront = Math.min(1.55, 0.42 + slope * 0.58) * (0.72 + r3 * 0.52);
      const dBack = Math.max(1.75, cellStep * 0.88);
      const ridgeBias = (r0 - 0.5) * wHalf * 0.65;
      const ridgeOut = dFront * (1.18 + r1 * 0.34);
      const topRecess = Math.min(0.65, 0.16 + (topY - botY) * 0.065);
      const topTiltL = (r1 - 0.5) * 0.38, topTiltR = (r3 - 0.5) * 0.38;
      // 5 bottom corners + 5 top corners forming a chiseled angular limestone crag block rooted deep in the hill
      const blX = wx - tx * wHalf - nx * dBack, blZ = wz - tz * wHalf - nz * dBack;
      const brX = wx + tx * wHalf - nx * dBack, brZ = wz + tz * wHalf - nz * dBack;
      const flX = wx - tx * (wHalf * 0.96) + nx * dFront, flZ = wz - tz * (wHalf * 0.96) + nz * dFront;
      const fmX = wx + tx * ridgeBias + nx * ridgeOut, fmZ = wz + tz * ridgeBias + nz * ridgeOut;
      const frX = wx + tx * (wHalf * 0.96) + nx * dFront, frZ = wz + tz * (wHalf * 0.96) + nz * dFront;
      const tlX = flX - nx * topRecess + tx * 0.14, tlZ = flZ - nz * topRecess + tz * 0.14;
      const tmX = fmX - nx * (topRecess * 1.15), tmZ = fmZ - nz * (topRecess * 1.15);
      const trX = frX - nx * topRecess - tx * 0.14, trZ = frZ - nz * topRecess - tz * 0.14;
      const yTL = topY + topTiltL, yTM = topY + (r2 - 0.35) * 0.32, yTR = topY + topTiltR, yBL = topY + 0.12, yBR = topY + 0.12;
      const ochre = karstNoise2(wx * 0.09 + 3.1, wz * 0.09 - 2.7), groove = r3 < 0.32 ? 0.85 : 0.15;
      // Front-left & front-right vertical cleavage planes (2 quads = 4 tris)
      pushTri(flX, botY, flZ, fmX, botY, fmZ, tmX, yTM, tmZ, r0, ochre, groove);
      pushTri(flX, botY, flZ, tmX, yTM, tmZ, tlX, yTL, tlZ, r1, ochre, 0);
      pushTri(fmX, botY, fmZ, frX, botY, frZ, trX, yTR, trZ, r2, ochre, groove);
      pushTri(fmX, botY, fmZ, trX, yTR, trZ, tmX, yTM, tmZ, r3, ochre, 0);
      // Left & right side fracture walls (4 tris)
      pushTri(blX, botY, blZ, flX, botY, flZ, tlX, yTL, tlZ, r3, ochre, 0.3);
      pushTri(blX, botY, blZ, tlX, yTL, tlZ, blX, yBL, blZ, r0, ochre, 0.2);
      pushTri(frX, botY, frZ, brX, botY, brZ, brX, yBR, brZ, r1, ochre, 0.3);
      pushTri(frX, botY, frZ, brX, yBR, brZ, trX, yTR, trZ, r2, ochre, 0.2);
      // Stepped horizontal bedding shelf top (3 tris)
      pushTri(blX, yBL, blZ, tlX, yTL, tlZ, tmX, yTM, tmZ, r1, ochre, 0);
      pushTri(blX, yBL, blZ, tmX, yTM, tmZ, brX, yBR, brZ, r2, ochre, 0);
      pushTri(brX, yBR, brZ, tmX, yTM, tmZ, trX, yTR, trZ, r0, ochre, 0);
    }
  }
  const geo = new THREE.BufferGeometry();
  if (pos.length > 0) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
  }
  return geo;
}

export interface TerrainChunkLOD { mesh: THREE.Mesh; cx: number; cz: number; tier: -1 | 0 | 1 | 2 | 3; setTier: (t: -1 | 0 | 1 | 2 | 3) => void; dispose: () => void; }
const EMPTY_CHUNK_GEO = new THREE.BufferGeometry();

function buildOuterSkirt(zone: WorldZoneData): THREE.Mesh {
  const W = zone.width, D = zone.depth, STEP = Math.max(2, Math.round(W / 120)), rings = W >= 400 ? [0, 56, 165, 340, 560] : [0, 18, 52, 130], perim: Array<{ x: number; z: number; h: number; ox: number; oz: number }> = [];
  const addEdge = (x: number, z: number, ox: number, oz: number) => perim.push({ x, z, h: zone.height[Math.max(0, Math.min(D - 1, Math.round(z))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))] ?? 12.0, ox, oz });
  for (let x = 0; x < W - 1; x += STEP) addEdge(x, 0, 0, -1); for (let z = 0; z < D - 1; z += STEP) addEdge(W - 1, z, 1, 0);
  for (let x = W - 1; x > 0; x -= STEP) addEdge(x, D - 1, 0, 1); for (let z = D - 1; z > 0; z -= STEP) addEdge(0, z, -1, 0);
  const P = perim.length, R = rings.length, positions = new Float32Array(P * R * 3), colors = new Float32Array(P * R * 3), indices: number[] = [];
  const cLowGrass = new THREE.Color(0x6d7c3e), cForest = new THREE.Color(0x425a2e), cRock = new THREE.Color(0x9e9789), cSnow = new THREE.Color(0xedf2f8), cMist = new THREE.Color(0x9cb4cc), tmp = new THREE.Color();
  for (let r = 0; r < R; r++) {
    const dist = rings[r], t = r / (R - 1);
    for (let i = 0; i < P; i++) {
      const p = perim[i], rx = p.x - W * 0.5, rz = p.z - D * 0.5, rl = Math.hypot(rx, rz) || 1;
      const dx = p.ox * 0.55 + (rx / rl) * 0.45, dz = p.oz * 0.55 + (rz / rl) * 0.45, dl = Math.hypot(dx, dz) || 1;
      const wx = p.x + (dx / dl) * dist, wz = p.z + (dz / dl) * dist;
      const ridgeA = 1 - Math.abs(Math.sin(wx * 0.009 + wz * 0.008) * Math.cos(wx * 0.007 - wz * 0.011));
      const ridgeB = Math.abs(Math.sin(wx * 0.022 - wz * 0.017)) * 24.0;
      const northBoost = wz < 80 ? Math.min(48, (80 - wz) * 0.18) : 0;
      const baseEdgeH = r === 0 ? p.h - 0.04 : Math.max(p.h, zone.waterLevel + 2.0);
      const wy = r === 0 ? baseEdgeH : baseEdgeH + (18 * t + 110 * t * t * ridgeA + ridgeB * t + northBoost * t);
      const vIdx = (r * P + i) * 3;
      positions[vIdx] = wx; positions[vIdx + 1] = wy; positions[vIdx + 2] = wz;
      if (wy >= 132) tmp.copy(cSnow); else if (wy >= 92) tmp.copy(cRock).lerp(cSnow, (wy - 92) / 40); else if (wy >= 56) tmp.copy(cForest).lerp(cRock, (wy - 56) / 36); else tmp.copy(cLowGrass).lerp(cForest, Math.min(1, t * 1.1));
      tmp.lerp(cMist, t * t * 0.40); colors[vIdx] = tmp.r; colors[vIdx + 1] = tmp.g; colors[vIdx + 2] = tmp.b;
    }
  }
  for (let r = 0; r < R - 1; r++) for (let i = 0; i < P; i++) { const ni = (i + 1) % P, a = r * P + i, b = r * P + ni, c = (r + 1) * P + i, d = (r + 1) * P + ni; indices.push(a, b, c, b, d, c); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3)); geo.setAttribute('color', new THREE.BufferAttribute(colors, 3)); geo.setIndex(indices); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const skirt = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  skirt.receiveShadow = true; skirt.castShadow = skirt.matrixAutoUpdate = false; skirt.updateMatrix(); return skirt;
}

export function buildTabletopTerrainChunks(zone: WorldZoneData, showTileGrid: boolean, initialFocusX = 695, initialFocusZ = 540) {
  const W = zone.width, D = zone.depth, isOverworld = zone.id === 'overworld';
  const uniforms = {
    uBiomeAtlas: { value: getBiomeAtlasTexture() }, uBiomeMap: { value: buildPackedBiomeMapTexture(zone) }, uZoneSize: { value: new THREE.Vector2(W, D) },
    uGrid: { value: showTileGrid ? 1.0 : 0.0 }, uWaterLevel: { value: zone.waterLevel }, uIsOverworld: { value: isOverworld ? 1.0 : 0.0 },
    ...worldLightFieldUniforms,
  };
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  material.customProgramCacheKey = () => 'mont_terrain_lambert_v10_karst_wl1';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uWaterLevel, uIsOverworld;\nvarying vec3 vWPos, vWNorm; varying vec4 vTData; varying float vCliffAxis;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0); vec3 wn = normalize(mat3(modelMatrix) * objectNormal); vWPos = wp.xyz; vWNorm = wn;
        float macro1 = 0.91 + 0.09 * sin(wp.x * 0.042 + 0.5) * cos(wp.z * 0.048 - 0.3), macro2 = 0.96 + 0.04 * sin(wp.x * 0.19 - wp.z * 0.16);
        float slope = clamp(1.0 - wn.y, 0.0, 1.0);
        float rockMix = smoothstep(0.22, 0.44, slope) * 0.97;
        float snowMix = uIsOverworld > 0.5 ? smoothstep(106.0, 136.0, wp.y) * smoothstep(0.36, 0.72, wn.y) * 0.94 : 0.0;
        float dryMask = smoothstep(uWaterLevel - 0.04, uWaterLevel + 0.16, wp.y), snowFade = uIsOverworld > 0.5 ? (1.0 - smoothstep(108.0, 134.0, wp.y)) : 1.0;
        vTData = vec4(macro1 * macro2, rockMix, snowMix, smoothstep(0.72, 0.90, wn.y) * dryMask * snowFade * (1.0 - smoothstep(14.0, 26.0, length(cameraPosition - wp.xyz))));
        vCliffAxis = abs(wn.x) >= abs(wn.z) ? 1.0 : 0.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uBiomeAtlas, uBiomeMap; uniform vec2 uZoneSize; uniform float uGrid, uIsOverworld;
        varying vec3 vWPos, vWNorm; varying vec4 vTData; varying float vCliffAxis;
        ${WORLD_LIGHT_FIELD_PARS_GLSL}
        vec3 sampleBiomeCol(float slot, vec2 worldXZ) {
          float s = floor(slot + 0.5), col = mod(s, 4.0), row = floor(s / 4.0), scale = (s == 4.0 || s == 6.0 || s == 11.0) ? 0.54 : (s == 3.0 ? 0.42 : 0.28);
          vec2 localUV = clamp(fract(worldXZ * scale), vec2(0.010), vec2(0.990));
          return texture2D(uBiomeAtlas, vec2((col + localUV.x) / 4.0, 1.0 - (row + 1.0 - localUV.y) / 3.0)).rgb;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uIsOverworld < 0.5 && vWPos.y < -1.8) discard;
        vec2 roadWarp = uIsOverworld > 0.5 ? vec2(
          sin(vWPos.x * 0.42 + vWPos.z * 0.31) * 0.24 + cos(vWPos.z * 0.85 - vWPos.x * 0.62) * 0.14,
          cos(vWPos.z * 0.44 - vWPos.x * 0.29) * 0.24 + sin(vWPos.x * 0.88 + vWPos.z * 0.57) * 0.14
        ) : vec2(0.0);
        vec2 sampleXZ = vWPos.xz + roadWarp;
        vec2 c0 = floor(sampleXZ), f = fract(sampleXZ), w = f * f * (3.0 - 2.0 * f);
        vec4 slots = floor(texture2D(uBiomeMap, (clamp(c0, vec2(0.0), uZoneSize - vec2(1.0)) + 0.5) / uZoneSize) * 255.0 + 0.5);
        float s00 = slots.r, s10 = slots.g, s01 = slots.b, s11 = slots.a; vec3 groundCol;
        if (s00 == s10 && s00 == s01 && s00 == s11) groundCol = sampleBiomeCol(s00, vWPos.xz);
        else {
          vec3 c00 = sampleBiomeCol(s00, vWPos.xz), c10 = (s10 == s00) ? c00 : sampleBiomeCol(s10, vWPos.xz);
          vec3 c01 = (s01 == s00) ? c00 : ((s01 == s10) ? c10 : sampleBiomeCol(s01, vWPos.xz));
          vec3 c11 = (s11 == s00) ? c00 : ((s11 == s10) ? c10 : ((s11 == s01) ? c01 : sampleBiomeCol(s11, vWPos.xz)));
          groundCol = mix(mix(c00, c10, w.x), mix(c01, c11, w.x), w.y);
        }
        if (uIsOverworld > 0.5) {
          float mDry = 0.5 + 0.5 * sin(vWPos.x * 0.028 + sin(vWPos.z * 0.024) * 1.8) * cos(vWPos.z * 0.032 - vWPos.x * 0.016);
          float mPatch = 0.5 + 0.5 * sin(vWPos.x * 0.11 + vWPos.z * 0.09) * cos(vWPos.x * 0.08 - vWPos.z * 0.13);
          float isTurf = step(max(max(s00, s10), max(s01, s11)), 2.5);
          vec3 sunMeadow = mix(vec3(0.42, 0.50, 0.22), vec3(0.66, 0.56, 0.26), smoothstep(0.24, 0.78, mDry * 0.65 + mPatch * 0.35));
          vec3 heather = vec3(0.44, 0.42, 0.24);
          sunMeadow = mix(sunMeadow, heather, smoothstep(42.0, 96.0, vWPos.y) * 0.38);
          groundCol = mix(groundCol, groundCol * 0.64 + sunMeadow * 0.40, isTurf * 0.56);
          float isDirt = step(4.5, s00) * step(s00, 5.5) * step(4.5, s11) * step(s11, 5.5);
          float rutNoise = 0.5 + 0.5 * sin(vWPos.x * 1.7 + vWPos.z * 1.5 + mPatch * 3.0);
          groundCol *= mix(1.0, 0.90 + 0.14 * rutNoise, isDirt * 0.65);
        }
        if (vTData.y > 0.01) {
          vec2 cUV = (vCliffAxis > 0.5 ? vec2(vWPos.z, vWPos.y) : vec2(vWPos.x, vWPos.y)) * 0.38;
          vec3 cliffCol = sampleBiomeCol(7.0, cUV) * 0.68 + sampleBiomeCol(7.0, cUV * 2.2 + vec2(0.31, 0.17)) * 0.32;
          float bed = 0.5 + 0.5 * sin(vWPos.y * 1.85 + sin(vWPos.x * 0.08 + vWPos.z * 0.07) * 2.4);
          float crack = smoothstep(0.34, 0.66, 0.5 + 0.5 * sin(vWPos.x * 0.72 + vWPos.y * 0.45) * cos(vWPos.z * 0.68 - vWPos.y * 0.38));
          float strata = 0.84 + 0.14 * bed + 0.10 * crack;
          cliffCol = mix(cliffCol, vec3(0.62, 0.59, 0.53), uIsOverworld * 0.42) * strata;
          if (uIsOverworld < 0.5) cliffCol *= 0.44;
          groundCol = mix(groundCol, cliffCol, vTData.y);
        }
        if (vTData.z > 0.01) groundCol = mix(groundCol, sampleBiomeCol(10.0, vWPos.xz), vTData.z);
        groundCol *= vTData.x;
        if (uGrid > 0.5 && vTData.w > 0.02) {
          vec2 tf = fract(vWPos.xz + 0.5), dEdge = min(tf, 1.0 - tf); float minD = min(dEdge.x, dEdge.y), seam = 1.0 - smoothstep(0.012, 0.026, minD);
          groundCol = mix(groundCol, groundCol * 0.86, seam * vTData.w * 0.22);
        }
        diffuseColor.rgb = groundCol;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vWPos, vWNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.38;`);
  };
  const group = new THREE.Group(), terrainMeshes: THREE.Mesh[] = [], terrainChunks: TerrainChunkLOD[] = [];
  const cliffExcludeMask = isOverworld ? buildCliffExcludeMask(zone) : null;
  const karstMat = isOverworld ? getBatchedWorldMaterials().matte : null;
  const buildChunkGeo = (cx: number, cz: number, segX: number, segZ: number, step: number, defH = 0) => {
    const cols = Math.max(1, Math.ceil(segX / step)), rows = Math.max(1, Math.ceil(segZ / step)), geo = new THREE.PlaneGeometry(segX, segZ, cols, rows);
    geo.rotateX(-Math.PI / 2); const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let r = 0; r <= rows; r++) {
      const gz = Math.min(D - 1, cz + Math.round((r / rows) * segZ));
      for (let c = 0; c <= cols; c++) { const gx = Math.min(W - 1, cx + Math.round((c / cols) * segX)); pos.setXYZ(r * (cols + 1) + c, gx, zone.height[gz * W + gx] ?? defH, gz); }
    }
    geo.computeVertexNormals();
    if (step > 1) {
      const nrm = geo.attributes.normal as THREE.BufferAttribute, idx0 = geo.getIndex()!;
      const pArr = Array.from(pos.array as Float32Array), nArr = Array.from(nrm.array as Float32Array), iArr = Array.from(idx0.array);
      const addSkirt = (ring: number[], flip: boolean) => {
        const base = pArr.length / 3;
        for (const vi of ring) { pArr.push(pos.getX(vi), pos.getY(vi) - 0.55, pos.getZ(vi)); nArr.push(nrm.getX(vi), nrm.getY(vi), nrm.getZ(vi)); }
        for (let k = 0; k < ring.length - 1; k++) { const a = ring[k], b = ring[k + 1], a2 = base + k, b2 = base + k + 1; if (flip) iArr.push(a, a2, b, b, a2, b2); else iArr.push(a, b, a2, b, b2, a2); }
      };
      const nc = cols + 1, eN: number[] = [], eS: number[] = [], eW: number[] = [], eE: number[] = [];
      for (let c = 0; c <= cols; c++) { eN.push(c); eS.push(rows * nc + c); }
      for (let r = 0; r <= rows; r++) { eW.push(r * nc); eE.push(r * nc + cols); }
      addSkirt(eN, false); addSkirt(eS, true); addSkirt(eW, true); addSkirt(eE, false);
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pArr, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nArr, 3));
      out.setIndex(iArr); out.computeBoundingSphere(); geo.dispose(); return out;
    }
    geo.computeBoundingSphere(); return geo;
  };
  const CHUNK = isOverworld && W >= 400 ? 64 : 48, STEPS: readonly [number, number, number, number] = [1, 2, 4, 8];
  for (let cz = 0; cz < D - 1; cz += CHUNK) for (let cx = 0; cx < W - 1; cx += CHUNK) {
    const segX = Math.min(CHUNK, W - 1 - cx), segZ = Math.min(CHUNK, D - 1 - cz), midX = cx + segX * 0.5, midZ = cz + segZ * 0.5;
    const initDist = Math.hypot(midX - initialFocusX, midZ - initialFocusZ);
    const startTier: -1 | 0 | 1 | 2 | 3 = !isOverworld ? 0 : initDist <= 76 ? 0 : initDist <= 156 ? 1 : initDist <= 225 ? 2 : initDist <= 380 ? 3 : -1;
    const geos: [THREE.BufferGeometry | null, THREE.BufferGeometry | null, THREE.BufferGeometry | null, THREE.BufferGeometry | null] = [null, null, null, null];
    let initGeo: THREE.BufferGeometry = EMPTY_CHUNK_GEO;
    if (startTier !== -1) { initGeo = buildChunkGeo(cx, cz, segX, segZ, STEPS[startTier], 0.4); geos[startTier] = initGeo; }
    const mesh = new THREE.Mesh(initGeo, material);
    mesh.visible = startTier !== -1;
    mesh.castShadow = startTier === 0 || startTier === 1;
    mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.updateMatrix(); group.add(mesh); terrainMeshes.push(mesh);
    // Continuous world-space sculpted 3D karst limestone cliff geometry welded directly onto steep chunk slopes!
    let karstGeo: THREE.BufferGeometry | null = null;
    let karstMesh: THREE.Mesh | null = null;
    if (isOverworld && cliffExcludeMask && karstMat) {
      if (startTier === 0 || startTier === 1) {
        karstGeo = buildChunkKarstCliffsGeo(zone, cliffExcludeMask, cx, cz, segX, segZ, 2.6);
        karstMesh = new THREE.Mesh(karstGeo, karstMat);
        karstMesh.visible = (karstGeo.getAttribute('position')?.count ?? 0) > 0;
        karstMesh.castShadow = startTier === 0;
      } else {
        karstMesh = new THREE.Mesh(EMPTY_CHUNK_GEO, karstMat);
        karstMesh.visible = false;
        karstMesh.castShadow = false;
      }
      karstMesh.receiveShadow = true; karstMesh.matrixAutoUpdate = false; karstMesh.updateMatrix();
      group.add(karstMesh);
    }
    const chunk: TerrainChunkLOD = {
      mesh, cx: midX, cz: midZ, tier: startTier,
      setTier: (t) => {
        chunk.tier = t;
        if (t === -1) {
          mesh.visible = false; mesh.castShadow = false;
          if (karstMesh) { karstMesh.visible = false; karstMesh.castShadow = false; }
          return;
        }
        geos[t] ??= buildChunkGeo(cx, cz, segX, segZ, STEPS[t], 0.4);
        mesh.geometry = geos[t]!; mesh.visible = true; mesh.castShadow = t <= 1;
        if (karstMesh && cliffExcludeMask) {
          if (t <= 1) {
            karstGeo ??= buildChunkKarstCliffsGeo(zone, cliffExcludeMask, cx, cz, segX, segZ, 2.6);
            karstMesh.geometry = karstGeo;
            karstMesh.visible = (karstGeo.getAttribute('position')?.count ?? 0) > 0;
            karstMesh.castShadow = t === 0;
          } else {
            karstMesh.visible = false;
            karstMesh.castShadow = false;
          }
        }
      },
      dispose: () => { for (const g of geos) g?.dispose(); karstGeo?.dispose(); },
    };
    terrainChunks.push(chunk);
  }
  if (isOverworld) {
    const skirtMesh = buildOuterSkirt(zone); group.add(skirtMesh);
    terrainChunks.push({ mesh: skirtMesh, cx: W * 0.5, cz: D * 0.5, tier: 0, setTier: () => {}, dispose: () => skirtMesh.geometry.dispose() });
  }
  return { group, terrainMeshes, terrainChunks, material, setGridVisible: (v: boolean) => { uniforms.uGrid.value = v ? 1.0 : 0.0; } };
}
