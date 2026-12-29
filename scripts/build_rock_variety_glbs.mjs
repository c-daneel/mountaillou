/**
 * Montaillou — Pyrenean Geological Rock Variety GLB Generator
 * -----------------------------------------------------------
 * Generates 18 brand-new, geologically varied 3D rock formations + resculpts
 * `rock_limestone_spire_crag` into a natural stratified karst crag in `models/`.
 *
 * Every GLB uses the single `VCol_matte` vertex-colored material bucket so
 * WorldStreamer's THREE.BatchedMesh draws all 28+ rock varieties with 0 extra
 * draw calls, extends a deep underground root apron (minY <= -0.55m) so zero
 * rocks float on sloped terrain, and emits exact above-ground OBB footprints.
 */

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const ROOT = path.resolve('D:/Montaillou');
const MODELS_DIR = path.join(ROOT, 'models');

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function hexToRgb(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
function mixRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
function mulRgb(c, k) {
  return [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)];
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash3(x, y, z, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise3(x, y, z, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const n000 = hash3(ix, iy, iz, seed), n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed), n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed), n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed), n111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const x00 = lerp(n000, n100, ux), x10 = lerp(n010, n110, ux);
  const x01 = lerp(n001, n101, ux), x11 = lerp(n011, n111, ux);
  return lerp(lerp(x00, x10, uy), lerp(x01, x11, uy), uz) * 2 - 1;
}

function fbm3(x, y, z, seed, oct = 3) {
  let sum = 0, amp = 0.55, freq = 1;
  for (let i = 0; i < oct; i++) {
    sum += noise3(x * freq, y * freq, z * freq, seed + i * 97) * amp;
    freq *= 2.05; amp *= 0.48;
  }
  return sum;
}

class RockClusterBuilder {
  constructor(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.stones = [];
    this.geoms = [];
  }

  /**
   * Sculpt a single geologically faceted boulder with planar fracture cuts,
   * optional strata bedding, and a deep sub-grade root apron (minY <= -0.58m).
   */
  stone(opts) {
    const {
      x = 0, y = 0, z = 0,
      rx = 0.8, ry = 0.6, rz = 0.7,
      rotX = 0, rotY = 0, rotZ = 0,
      detail = 2,
      cuts = 8,
      cutTight = 0.72,
      cutFlat = 0.82,
      flatTop = 0,
      noiseAmp = 0.14,
      noiseFreq = 1.6,
      strataAmp = 0,
      strataFreq = 6.5,
      strataDir = [0, 1, 0],
      taperTop = 0,
      baseColor = 0x7e7a72,
      hiColor = 0x9b968c,
      loColor = 0x4e4b45,
      moss = 0,
      mossColor = 0x4c6e34,
      lichen = 0,
      lichenColor = 0x8e9664,
      snow = 0,
      quartz = false,
      strataColor = 0,
      smoothShade = false,
    } = opts;

    const stoneSeed = this.seed + this.stones.length * 733 + 19;
    const rng = makeRng(stoneSeed);
    const baseGeo = new THREE.IcosahedronGeometry(1.0, detail);
    const pos = baseGeo.getAttribute('position');

    // Generate deterministic 3D cleavage fracture planes
    const planes = [];
    if (flatTop > 0) {
      planes.push({ nx: (rng() - 0.5) * 0.16, ny: 1, nz: (rng() - 0.5) * 0.16, d: 1 - flatTop, flat: 0.94 });
    }
    for (let i = 0; i < cuts; i++) {
      const th = rng() * Math.PI * 2;
      const u = rng() * 1.45 - 0.35; // bias cuts to sides & top, keeping rooted underside
      const s = Math.sqrt(Math.max(0.01, 1 - clamp(u, -0.95, 0.95) ** 2));
      const nx = Math.cos(th) * s, ny = clamp(u, -0.75, 0.95), nz = Math.sin(th) * s;
      const l = Math.hypot(nx, ny, nz) || 1;
      planes.push({ nx: nx / l, ny: ny / l, nz: nz / l, d: cutTight + rng() * 0.24, flat: cutFlat });
    }

    const sdLen = Math.hypot(strataDir[0], strataDir[1], strataDir[2]) || 1;
    const sdx = strataDir[0] / sdLen, sdy = strataDir[1] / sdLen, sdz = strataDir[2] / sdLen;
    const rotM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ));
    const v = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);

      // 1. Planar half-space fracture cuts in unit sphere space
      for (const pl of planes) {
        const dp = vx * pl.nx + vy * pl.ny + vz * pl.nz;
        if (dp > pl.d) {
          const ex = (dp - pl.d) * pl.flat;
          vx -= ex * pl.nx; vy -= ex * pl.ny; vz -= ex * pl.nz;
        }
      }

      // 2. Organic 3D FBM structural roughness
      const n = fbm3(vx * noiseFreq, vy * noiseFreq, vz * noiseFreq, stoneSeed, 3);
      const radMul = 1 + n * noiseAmp;
      vx *= radMul; vy *= radMul; vz *= radMul;

      // 3. Optional gentle top taper (never sharp cone — capped at <= 0.45)
      if (taperTop > 0 && vy > -0.1) {
        const tk = 1 - smoothstep(-0.1, 1.0, vy) * taperTop;
        vx *= tk; vz *= tk;
      }

      // 4. Stratified bedding steps
      if (strataAmp > 0) {
        const stCoord = vx * sdx + vy * sdy + vz * sdz;
        const step = Math.sin(stCoord * strataFreq + n * 1.4) * strataAmp;
        vx += (vx * (1 - Math.abs(sdx)) + sdx * 0.25) * step;
        vz += (vz * (1 - Math.abs(sdz)) + sdz * 0.25) * step;
      }

      // 5. Scale to rock dimensions, rotate, translate into cluster world space
      v.set(vx * rx, vy * ry, vz * rz).applyMatrix4(rotM);
      v.x += x; v.y += y; v.z += z;

      // 6. Deep sub-grade grounding skirt so every boulder/cobble anchors firmly below sloped turf
      if (v.y < 0.06) {
        const below = 0.06 - v.y;
        const flare = 1 + Math.min(0.18, below * 0.22);
        v.x = x + (v.x - x) * flare;
        v.z = z + (v.z - z) * flare;
        if (v.y < 0.0) {
          v.y = Math.min(v.y * 1.35 - 0.16, -0.58 * Math.min(1, (-v.y) / Math.max(0.14, ry * 0.45)) - 0.12);
        }
      }
      pos.setXYZ(i, v.x, v.y, v.z);
    }

    const geo = smoothShade ? baseGeo : baseGeo.toNonIndexed();
    if (!smoothShade) baseGeo.dispose();
    geo.computeVertexNormals();

    this.stones.push({ cx: x, cy: Math.max(0.15, y), cz: z, r: Math.max(rx, ry, rz) });
    this.geoms.push({
      geo, stoneSeed, baseRgb: hexToRgb(baseColor), hiRgb: hexToRgb(hiColor), loRgb: hexToRgb(loColor),
      moss, mossRgb: hexToRgb(mossColor), lichen, lichenRgb: hexToRgb(lichenColor),
      snow, quartz, strataColor, strataDir: [sdx, sdy, sdz], strataFreq,
    });
  }

  writeGlb(outPath) {
    // Compute overall above-ground height for snow/crest gradients & exact OBB footprint
    let maxY = 0.2, agMinX = Infinity, agMaxX = -Infinity, agMinZ = Infinity, agMaxZ = -Infinity;
    for (const g of this.geoms) {
      const pa = g.geo.getAttribute('position');
      for (let i = 0; i < pa.count; i++) {
        const px = pa.getX(i), py = pa.getY(i), pz = pa.getZ(i);
        if (py > maxY) maxY = py;
        if (py >= -0.04) {
          if (px < agMinX) agMinX = px; if (px > agMaxX) agMaxX = px;
          if (pz < agMinZ) agMinZ = pz; if (pz > agMaxZ) agMaxZ = pz;
        }
      }
    }

    // Merge all stones into a single VCol_matte primitive with baked AO, crevice, moss/lichen & strata colors
    let nv = 0, ni = 0;
    for (const g of this.geoms) {
      const pa = g.geo.getAttribute('position'), ix = g.geo.getIndex();
      nv += pa.count; ni += ix ? ix.count : pa.count;
    }
    const posArr = new Float32Array(nv * 3), nrmArr = new Float32Array(nv * 3), colArr = new Uint8Array(nv * 4);
    const idxArr = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    let vo = 0, io = 0;

    for (let si = 0; si < this.geoms.length; si++) {
      const g = this.geoms[si], pa = g.geo.getAttribute('position'), na = g.geo.getAttribute('normal'), ix = g.geo.getIndex();
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        const nx = na.getX(i), ny = na.getY(i), nz = na.getZ(i);
        const o = (vo + i) * 3, c = (vo + i) * 4;
        posArr[o] = x; posArr[o + 1] = y; posArr[o + 2] = z;
        nrmArr[o] = nx; nrmArr[o + 1] = ny; nrmArr[o + 2] = nz;
        if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
        if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
        if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;

        // Baked geological shading + inter-stone crevice AO
        const nVal = fbm3(x * 1.9, y * 1.9, z * 1.9, g.stoneSeed + 311, 2);
        const hNorm = clamp(y / Math.max(0.25, maxY), 0, 1);
        let col = mixRgb(g.baseRgb, g.hiRgb, smoothstep(0.15, 0.85, ny * 0.65 + hNorm * 0.45 + nVal * 0.2));
        col = mixRgb(g.loRgb, col, smoothstep(-0.25, 0.45, ny * 0.55 + hNorm * 0.55));

        if (g.strataColor > 0) {
          const sc = x * g.strataDir[0] + y * g.strataDir[1] + z * g.strataDir[2];
          const band = 0.5 + 0.5 * Math.sin(sc * g.strataFreq * 1.2 + nVal * 1.2);
          col = mulRgb(col, 1 + (band - 0.5) * g.strataColor);
        }

        // Ground contact & neighboring-stone crevice occlusion
        let ao = lerp(0.62, 1.04, smoothstep(-0.08, 0.42, y));
        for (let oi = 0; oi < this.stones.length; oi++) {
          if (oi === si) continue;
          const os = this.stones[oi];
          const dist = Math.hypot(x - os.cx, (y - os.cy) * 0.9, z - os.cz);
          if (dist < os.r * 1.28) ao *= lerp(0.72, 1.0, smoothstep(os.r * 0.55, os.r * 1.28, dist));
        }

        // Moss cap on shaded/upward woodland faces
        if (g.moss > 0 && y > 0.04) {
          const mMask = smoothstep(0.42, 0.78, ny + nVal * 0.28 + (g.moss - 0.5) * 0.35) * smoothstep(0.02, 0.25, y);
          col = mixRgb(col, mixRgb(g.mossRgb, [0.42, 0.56, 0.24], nVal * 0.35 + 0.35), clamp(mMask * g.moss, 0, 0.92));
        }
        // Crustose lichen patches
        if (g.lichen > 0 && y > 0.08) {
          const lNoise = fbm3(x * 3.1, y * 3.1, z * 3.1, g.stoneSeed + 709, 2);
          const lMask = smoothstep(0.18, 0.56, lNoise + ny * 0.32) * g.lichen;
          col = mixRgb(col, g.lichenRgb, clamp(lMask, 0, 0.78));
        }
        // Bright white quartz veins on highland slate
        if (g.quartz && y > 0.05) {
          const v1 = Math.abs((x * 0.72 + y * 0.58 - z * 0.38) - 0.22 + nVal * 0.14);
          const v2 = Math.abs((x * -0.45 + y * 0.64 + z * 0.62) + 0.18 + nVal * 0.12);
          const qMask = Math.max(1 - smoothstep(0.025, 0.075, v1), 1 - smoothstep(0.02, 0.065, v2));
          col = mixRgb(col, [0.89, 0.91, 0.94], qMask * 0.85);
        }
        // Alpine snow rime on high ledges
        if (g.snow > 0 && y > maxY * 0.44) {
          const sMask = smoothstep(0.55, 0.82, ny + nVal * 0.22) * smoothstep(maxY * 0.42, maxY * 0.78, y) * g.snow;
          col = mixRgb(col, [0.91, 0.94, 0.97], clamp(sMask, 0, 0.95));
        }

        col = mulRgb(col, ao * (0.95 + nVal * 0.09));
        colArr[c] = Math.round(srgbLin(col[0]) * 255);
        colArr[c + 1] = Math.round(srgbLin(col[1]) * 255);
        colArr[c + 2] = Math.round(srgbLin(col[2]) * 255);
        colArr[c + 3] = 255;
      }
      if (ix) for (let i = 0; i < ix.count; i++) idxArr[io + i] = ix.getX(i) + vo;
      else for (let i = 0; i < pa.count; i++) idxArr[io + i] = i + vo;
      vo += pa.count; io += ix ? ix.count : pa.count;
      g.geo.dispose();
    }

    const chunks = [], bufferViews = [], accessors = [];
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
    const posBv = pushBuf(posArr, 34962), nrmBv = pushBuf(nrmArr, 34962), colBv = pushBuf(colArr, 34962), idxBv = pushBuf(idxArr, 34963);
    accessors.push(
      { bufferView: posBv, componentType: 5126, count: nv, type: 'VEC3', min, max },
      { bufferView: nrmBv, componentType: 5126, count: nv, type: 'VEC3' },
      { bufferView: colBv, componentType: 5121, normalized: true, count: nv, type: 'VEC4' },
      { bufferView: idxBv, componentType: nv > 65535 ? 5125 : 5123, count: ni, type: 'SCALAR' },
    );
    const padEnd = (4 - (byteOffset % 4)) % 4;
    if (padEnd) { chunks.push(Buffer.alloc(padEnd)); byteOffset += padEnd; }
    const binBuf = Buffer.concat(chunks);
    const gltf = {
      asset: { version: '2.0', generator: 'montaillou-rock-variety' },
      scene: 0, scenes: [{ nodes: [0] }],
      nodes: [{ name: 'Rock_Matte', mesh: 0 }],
      materials: [{ name: 'VCol_matte', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.92 } }],
      meshes: [{ name: 'Rock_Matte', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0 }] }],
      accessors, bufferViews, buffers: [{ byteLength: binBuf.byteLength }],
    };
    let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
    const jPad = (4 - (jsonBuf.byteLength % 4)) % 4;
    if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);
    const totalLen = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
    const hdr = Buffer.alloc(12); hdr.writeUInt32LE(0x46546c67, 0); hdr.writeUInt32LE(2, 4); hdr.writeUInt32LE(totalLen, 8);
    const jHdr = Buffer.alloc(8); jHdr.writeUInt32LE(jsonBuf.byteLength, 0); jHdr.writeUInt32LE(0x4e4f534a, 4);
    const bHdr = Buffer.alloc(8); bHdr.writeUInt32LE(binBuf.byteLength, 0); bHdr.writeUInt32LE(0x004e4942, 4);
    fs.writeFileSync(outPath, Buffer.concat([hdr, jHdr, jsonBuf, bHdr, binBuf]));

    const rd = (v) => +v.toFixed(3), rd2 = (v) => +v.toFixed(2);
    const hx = rd2(Math.max(Math.abs(agMinX), Math.abs(agMaxX)));
    const hz = rd2(Math.max(Math.abs(agMinZ), Math.abs(agMaxZ)));
    return {
      tris: Math.round(ni / 3), minY: rd(min[1]),
      fpLine: `B(${rd(agMinX)}, ${rd(agMaxX)}, ${rd(agMinZ)}, ${rd(agMaxZ)}, 0, ${rd(maxY)}, [${hx}, ${hz}, ${rd2(maxY)}, ${rd2(Math.hypot(hx, hz))}])`,
    };
  }
}

const ROCK_RECIPES = {
  // === GROUP A: Meadow, Pasture & Foothill (Low, Rounded & Stratified) ===
  rock_ariege_karst_pavement(b) {
    const p = { baseColor: 0x908c84, hiColor: 0xb0aba1, loColor: 0x5c5952, strataAmp: 0.08, strataFreq: 7.5, strataColor: 0.16, moss: 0.42, flatTop: 0.34 };
    b.stone({ ...p, x: -0.25, y: 0.16, z: -0.10, rx: 1.18, ry: 0.56, rz: 0.88, rotY: 0.22, rotZ: 0.06, cuts: 7, cutTight: 0.78 });
    b.stone({ ...p, x: 0.62, y: 0.12, z: 0.36, rx: 0.86, ry: 0.46, rz: 0.72, rotY: -0.45, rotX: 0.05, cuts: 6, cutTight: 0.76 });
    b.stone({ ...p, x: -0.78, y: 0.06, z: 0.52, rx: 0.62, ry: 0.34, rz: 0.50, rotY: 0.9, cuts: 5, detail: 1 });
    b.stone({ ...p, x: 0.48, y: 0.04, z: -0.66, rx: 0.54, ry: 0.28, rz: 0.44, rotY: 1.4, cuts: 5, detail: 1 });
  },
  rock_glacier_granite_erratic(b) {
    const p = { baseColor: 0x86817a, hiColor: 0xa69f94, loColor: 0x524e48, lichen: 0.52, moss: 0.22, noiseAmp: 0.11 };
    b.stone({ ...p, x: -0.06, y: 0.52, z: 0.02, rx: 1.10, ry: 0.96, rz: 0.92, rotY: 0.4, rotZ: -0.08, cuts: 9, cutTight: 0.76, cutFlat: 0.68, flatTop: 0.14 });
    b.stone({ ...p, x: 0.88, y: 0.12, z: 0.42, rx: 0.44, ry: 0.36, rz: 0.40, rotY: 1.1, cuts: 6, detail: 1 });
    b.stone({ ...p, x: -0.84, y: 0.08, z: -0.48, rx: 0.40, ry: 0.30, rz: 0.36, rotY: -0.7, cuts: 6, detail: 1 });
    b.stone({ ...p, x: 0.22, y: 0.05, z: -0.78, rx: 0.34, ry: 0.24, rz: 0.30, rotY: 2.0, cuts: 5, detail: 1 });
  },
  rock_pasture_fieldstone_tumble(b) {
    const p = { baseColor: 0x887f72, hiColor: 0xa89e8e, loColor: 0x544d44, lichen: 0.58, moss: 0.28 };
    b.stone({ ...p, x: -0.42, y: 0.26, z: -0.18, rx: 0.78, ry: 0.64, rz: 0.66, rotY: 0.3, cuts: 8, cutTight: 0.74 });
    b.stone({ ...p, x: 0.48, y: 0.22, z: 0.24, rx: 0.72, ry: 0.56, rz: 0.60, rotY: 1.2, rotX: 0.1, cuts: 7, cutTight: 0.74 });
    b.stone({ ...p, x: -0.12, y: 0.14, z: 0.66, rx: 0.54, ry: 0.40, rz: 0.44, rotY: -0.8, cuts: 6, detail: 1 });
    b.stone({ ...p, x: 0.68, y: 0.10, z: -0.54, rx: 0.48, ry: 0.36, rz: 0.42, rotY: 0.6, cuts: 6, detail: 1 });
    b.stone({ ...p, x: -0.86, y: 0.08, z: 0.34, rx: 0.42, ry: 0.30, rz: 0.38, rotY: 2.2, cuts: 5, detail: 1 });
  },
  rock_sunwarmed_table_slab(b) {
    const p = { baseColor: 0x9b9282, hiColor: 0xbbb19e, loColor: 0x5c5449, strataAmp: 0.06, strataFreq: 8, strataColor: 0.18, lichen: 0.44 };
    b.stone({ ...p, x: 0.04, y: 0.44, z: 0.02, rx: 1.32, ry: 0.58, rz: 0.96, rotY: 0.18, rotX: 0.10, rotZ: -0.09, cuts: 8, flatTop: 0.42, cutTight: 0.78 });
    b.stone({ ...p, x: -0.22, y: 0.12, z: -0.12, rx: 0.96, ry: 0.40, rz: 0.76, rotY: -0.3, cuts: 7, flatTop: 0.2 });
    b.stone({ ...p, x: 0.96, y: 0.08, z: 0.54, rx: 0.42, ry: 0.28, rz: 0.36, rotY: 0.8, cuts: 5, detail: 1 });
    b.stone({ ...p, x: -0.96, y: 0.06, z: 0.46, rx: 0.38, ry: 0.24, rz: 0.32, rotY: -1.1, cuts: 5, detail: 1 });
  },
  rock_meadow_cobble_scatter(b) {
    const p = { baseColor: 0x807c75, hiColor: 0x9c988e, loColor: 0x504d48, moss: 0.34, lichen: 0.36, cutFlat: 0.65 };
    b.stone({ ...p, x: -0.34, y: 0.14, z: -0.22, rx: 0.56, ry: 0.44, rz: 0.48, rotY: 0.4, cuts: 6, detail: 1 });
    b.stone({ ...p, x: 0.42, y: 0.12, z: 0.18, rx: 0.50, ry: 0.38, rz: 0.42, rotY: 1.5, cuts: 6, detail: 1 });
    b.stone({ ...p, x: -0.04, y: 0.08, z: 0.56, rx: 0.42, ry: 0.30, rz: 0.36, rotY: -0.6, cuts: 5, detail: 1 });
    b.stone({ ...p, x: 0.62, y: 0.06, z: -0.46, rx: 0.36, ry: 0.26, rz: 0.32, rotY: 2.1, cuts: 5, detail: 1 });
    b.stone({ ...p, x: -0.74, y: 0.06, z: 0.32, rx: 0.34, ry: 0.24, rz: 0.30, rotY: 0.9, cuts: 5, detail: 1 });
    b.stone({ ...p, x: 0.08, y: 0.05, z: -0.64, rx: 0.30, ry: 0.22, rz: 0.28, rotY: -1.4, cuts: 5, detail: 1 });
  },
  rock_lichen_saddle_boulder(b) {
    const p = { baseColor: 0x7b7a74, hiColor: 0x9b9990, loColor: 0x4b4a45, lichen: 0.80, lichenColor: 0x99a268, moss: 0.24 };
    b.stone({ ...p, x: -0.48, y: 0.42, z: -0.04, rx: 0.84, ry: 0.78, rz: 0.72, rotY: 0.2, rotZ: 0.14, cuts: 8, cutTight: 0.74 });
    b.stone({ ...p, x: 0.56, y: 0.34, z: 0.08, rx: 0.78, ry: 0.68, rz: 0.68, rotY: -0.5, rotZ: -0.16, cuts: 8, cutTight: 0.74 });
    b.stone({ ...p, x: 0.04, y: 0.22, z: 0.02, rx: 0.62, ry: 0.46, rz: 0.58, cuts: 6, flatTop: 0.25 });
    b.stone({ ...p, x: 0.24, y: 0.06, z: 0.62, rx: 0.36, ry: 0.24, rz: 0.30, rotY: 0.9, cuts: 5, detail: 1 });
  },

  // === GROUP B: Forest & Shaded Woodland (Lush Moss-Draped) ===
  rock_moss_draped_monolith(b) {
    const p = { baseColor: 0x676b66, hiColor: 0x80857e, loColor: 0x3d423e, moss: 0.94, mossColor: 0x466d30 };
    b.stone({ ...p, x: -0.08, y: 0.50, z: -0.04, rx: 1.06, ry: 0.92, rz: 0.82, rotY: 0.35, rotZ: -0.18, cuts: 9, cutTight: 0.72, flatTop: 0.18 });
    b.stone({ ...p, x: 0.78, y: 0.18, z: 0.36, rx: 0.52, ry: 0.42, rz: 0.44, rotY: -0.7, cuts: 6, detail: 1 });
    b.stone({ ...p, x: -0.82, y: 0.14, z: 0.40, rx: 0.46, ry: 0.36, rz: 0.42, rotY: 1.2, cuts: 6, detail: 1 });
  },
  rock_woodland_stepped_ledges(b) {
    const p = { baseColor: 0x71746d, hiColor: 0x8e9288, loColor: 0x444741, strataAmp: 0.09, strataFreq: 7.0, strataColor: 0.16, moss: 0.82, mossColor: 0x4d7334, flatTop: 0.36 };
    b.stone({ ...p, x: -0.44, y: 0.44, z: -0.28, rx: 1.02, ry: 0.72, rz: 0.78, rotY: 0.15, rotX: 0.16, cuts: 8, cutTight: 0.76 });
    b.stone({ ...p, x: 0.34, y: 0.28, z: 0.14, rx: 0.94, ry: 0.56, rz: 0.74, rotY: -0.22, rotX: 0.14, cuts: 7, cutTight: 0.76 });
    b.stone({ ...p, x: 0.66, y: 0.10, z: 0.58, rx: 0.68, ry: 0.36, rz: 0.54, rotY: 0.45, rotX: 0.10, cuts: 6, detail: 1 });
  },
  rock_split_mossy_erratic(b) {
    const p = { baseColor: 0x6f726c, hiColor: 0x8d9189, loColor: 0x424540, moss: 0.76, mossColor: 0x4b7032 };
    b.stone({ ...p, x: -0.58, y: 0.46, z: -0.06, rx: 0.76, ry: 0.86, rz: 0.84, rotY: 0.14, rotZ: 0.18, cuts: 9, cutTight: 0.74, cutFlat: 0.88 });
    b.stone({ ...p, x: 0.56, y: 0.38, z: 0.08, rx: 0.70, ry: 0.74, rz: 0.78, rotY: -0.20, rotZ: -0.22, cuts: 9, cutTight: 0.74, cutFlat: 0.88 });
    b.stone({ ...p, x: 0.02, y: 0.06, z: 0.76, rx: 0.42, ry: 0.28, rz: 0.34, rotY: 0.8, cuts: 5, detail: 1 });
    b.stone({ ...p, x: -0.14, y: 0.05, z: -0.78, rx: 0.38, ry: 0.24, rz: 0.32, rotY: -0.6, cuts: 5, detail: 1 });
  },
  rock_fern_hollow_boulders(b) {
    const p = { baseColor: 0x616663, hiColor: 0x7c827d, loColor: 0x3b3f3d, moss: 0.85, mossColor: 0x486e30 };
    b.stone({ ...p, x: -0.62, y: 0.36, z: -0.34, rx: 0.76, ry: 0.72, rz: 0.66, rotY: 0.5, cuts: 8, cutTight: 0.74 });
    b.stone({ ...p, x: 0.46, y: 0.32, z: -0.46, rx: 0.74, ry: 0.66, rz: 0.64, rotY: -0.4, cuts: 7, cutTight: 0.74 });
    b.stone({ ...p, x: 0.74, y: 0.22, z: 0.34, rx: 0.60, ry: 0.50, rz: 0.54, rotY: 1.1, cuts: 6, detail: 1 });
    b.stone({ ...p, x: -0.58, y: 0.16, z: 0.54, rx: 0.54, ry: 0.42, rz: 0.48, rotY: -1.2, cuts: 6, detail: 1 });
  },

  // === GROUP C: Riverbank, Gorge & Valley Slopes ===
  rock_waterworn_river_cobbles(b) {
    const p = { baseColor: 0x6e7880, hiColor: 0x919ba3, loColor: 0x434b52, smoothShade: true, cutFlat: 0.52, noiseAmp: 0.08, moss: 0.18 };
    b.stone({ ...p, x: -0.32, y: 0.24, z: -0.14, rx: 0.92, ry: 0.56, rz: 0.76, rotY: 0.35, rotX: 0.08, cuts: 5, cutTight: 0.80 });
    b.stone({ ...p, x: 0.58, y: 0.18, z: 0.28, rx: 0.72, ry: 0.44, rz: 0.62, rotY: -0.55, rotZ: 0.10, cuts: 5, cutTight: 0.80 });
    b.stone({ ...p, x: -0.68, y: 0.12, z: 0.48, rx: 0.50, ry: 0.34, rz: 0.44, rotY: 1.2, cuts: 4, detail: 1 });
    b.stone({ ...p, x: 0.38, y: 0.10, z: -0.58, rx: 0.48, ry: 0.30, rz: 0.40, rotY: 0.6, cuts: 4, detail: 1 });
    b.stone({ ...p, x: 0.04, y: 0.06, z: 0.68, rx: 0.38, ry: 0.24, rz: 0.34, rotY: -0.9, cuts: 4, detail: 1 });
  },
  rock_tilted_schist_hogback(b) {
    const p = { baseColor: 0x5c636d, hiColor: 0x7c8490, loColor: 0x383d45, strataAmp: 0.11, strataFreq: 8.5, strataDir: [0.46, 0.84, 0.28], strataColor: 0.22, lichen: 0.35 };
    b.stone({ ...p, x: -0.10, y: 0.48, z: 0.0, rx: 1.32, ry: 0.84, rz: 0.72, rotY: 0.15, rotZ: -0.34, cuts: 10, cutTight: 0.70, cutFlat: 0.90, flatTop: 0.22 });
    b.stone({ ...p, x: 0.74, y: 0.26, z: 0.32, rx: 0.82, ry: 0.56, rz: 0.54, rotY: 0.25, rotZ: -0.38, cuts: 8, cutTight: 0.72, cutFlat: 0.88 });
    b.stone({ ...p, x: -0.84, y: 0.14, z: -0.36, rx: 0.64, ry: 0.42, rz: 0.46, rotY: -0.15, rotZ: -0.28, cuts: 6, detail: 1 });
  },
  rock_layered_sandstone_bluff(b) {
    const p = { baseColor: 0x99836a, hiColor: 0xbba488, loColor: 0x625140, strataAmp: 0.12, strataFreq: 9.0, strataColor: 0.26, lichen: 0.28 };
    b.stone({ ...p, x: -0.14, y: 0.58, z: -0.08, rx: 1.24, ry: 0.96, rz: 0.88, rotY: -0.22, cuts: 9, cutTight: 0.75, flatTop: 0.32 });
    b.stone({ ...p, x: 0.68, y: 0.24, z: 0.42, rx: 0.76, ry: 0.54, rz: 0.62, rotY: 0.42, cuts: 7, flatTop: 0.26 });
    b.stone({ ...p, x: -0.78, y: 0.14, z: 0.56, rx: 0.52, ry: 0.36, rz: 0.44, rotY: 1.0, cuts: 6, detail: 1 });
  },
  rock_dry_wash_boulder_bed(b) {
    const p = { baseColor: 0x7e7970, hiColor: 0x9e988c, loColor: 0x4d4943, lichen: 0.40, moss: 0.16 };
    b.stone({ ...p, x: -0.52, y: 0.26, z: -0.28, rx: 0.74, ry: 0.60, rz: 0.62, rotY: 0.3, cuts: 7, cutTight: 0.75 });
    b.stone({ ...p, x: 0.34, y: 0.24, z: -0.34, rx: 0.66, ry: 0.52, rz: 0.56, rotY: 1.1, cuts: 7, cutTight: 0.75 });
    b.stone({ ...p, x: 0.66, y: 0.18, z: 0.32, rx: 0.58, ry: 0.44, rz: 0.48, rotY: -0.7, cuts: 6, detail: 1 });
    b.stone({ ...p, x: -0.18, y: 0.14, z: 0.46, rx: 0.52, ry: 0.38, rz: 0.44, rotY: 0.9, cuts: 6, detail: 1 });
    b.stone({ ...p, x: -0.84, y: 0.10, z: 0.38, rx: 0.44, ry: 0.30, rz: 0.36, rotY: 2.0, cuts: 5, detail: 1 });
    b.stone({ ...p, x: 0.16, y: 0.08, z: 0.78, rx: 0.38, ry: 0.26, rz: 0.32, rotY: -1.4, cuts: 5, detail: 1 });
    b.stone({ ...p, x: 0.88, y: 0.08, z: -0.22, rx: 0.36, ry: 0.26, rz: 0.30, rotY: 0.4, cuts: 5, detail: 1 });
  },

  // === GROUP D: Highland Pass, Quarry & Alpine Crags ===
  rock_fractured_dolomite_block(b) {
    const p = { baseColor: 0x9b9890, hiColor: 0xbcb9b0, loColor: 0x5f5d57, strataAmp: 0.08, strataFreq: 6.5, strataColor: 0.14, lichen: 0.32 };
    b.stone({ ...p, x: -0.12, y: 0.72, z: -0.04, rx: 1.16, ry: 1.12, rz: 0.96, rotY: 0.28, cuts: 11, cutTight: 0.72, cutFlat: 0.92, flatTop: 0.28 });
    b.stone({ ...p, x: 0.78, y: 0.34, z: 0.36, rx: 0.68, ry: 0.64, rz: 0.60, rotY: -0.5, cuts: 8, cutFlat: 0.90 });
    b.stone({ ...p, x: -0.86, y: 0.20, z: 0.48, rx: 0.54, ry: 0.44, rz: 0.48, rotY: 1.2, cuts: 6, detail: 1 });
    b.stone({ ...p, x: 0.22, y: 0.12, z: -0.78, rx: 0.48, ry: 0.36, rz: 0.42, rotY: 0.8, cuts: 6, detail: 1 });
  },
  rock_quartz_veined_outcrop(b) {
    const p = { baseColor: 0x575d66, hiColor: 0x767e8a, loColor: 0x353940, quartz: true, strataAmp: 0.07, strataFreq: 7.5, strataDir: [0.3, 0.9, 0.3] };
    b.stone({ ...p, x: -0.06, y: 0.58, z: 0.0, rx: 1.10, ry: 0.96, rz: 0.84, rotY: -0.35, rotZ: 0.12, cuts: 10, cutTight: 0.72, cutFlat: 0.88, flatTop: 0.16 });
    b.stone({ ...p, x: 0.76, y: 0.24, z: -0.36, rx: 0.62, ry: 0.52, rz: 0.52, rotY: 0.65, cuts: 7, detail: 1 });
    b.stone({ ...p, x: -0.74, y: 0.16, z: 0.44, rx: 0.52, ry: 0.40, rz: 0.44, rotY: -1.1, cuts: 6, detail: 1 });
  },
  rock_weathered_alpine_cairn_tor(b) {
    const p = { baseColor: 0x868480, hiColor: 0xa8a6a0, loColor: 0x52514e, strataAmp: 0.09, strataFreq: 8.5, strataColor: 0.16, lichen: 0.46, flatTop: 0.34 };
    // Classic Pyrenean stacked granitic tor slabs (broad base -> recessed mid -> overhanging cap)
    b.stone({ ...p, x: 0.0, y: 0.26, z: 0.0, rx: 1.24, ry: 0.54, rz: 1.02, rotY: 0.15, cuts: 8, cutTight: 0.78 });
    b.stone({ ...p, x: -0.10, y: 0.92, z: -0.06, rx: 0.96, ry: 0.54, rz: 0.82, rotY: -0.35, rotZ: 0.06, cuts: 8, cutTight: 0.76 });
    b.stone({ ...p, x: 0.06, y: 1.56, z: 0.04, rx: 1.02, ry: 0.46, rz: 0.80, rotY: 0.48, rotX: -0.08, cuts: 8, cutTight: 0.78, flatTop: 0.42 });
    b.stone({ ...p, x: 0.90, y: 0.14, z: 0.54, rx: 0.48, ry: 0.34, rz: 0.42, rotY: 1.1, cuts: 6, detail: 1 });
  },
  rock_frost_shattered_crag(b) {
    const p = { baseColor: 0x676d77, hiColor: 0x8a929e, loColor: 0x3e434a, snow: 0.82, strataAmp: 0.09, strataFreq: 7.0, strataDir: [0.24, 0.94, 0.22] };
    b.stone({ ...p, x: -0.18, y: 0.84, z: -0.08, rx: 1.04, ry: 1.32, rz: 0.88, rotY: 0.32, rotZ: -0.12, cuts: 11, cutTight: 0.70, cutFlat: 0.90, taperTop: 0.26 });
    b.stone({ ...p, x: 0.68, y: 0.54, z: 0.26, rx: 0.78, ry: 0.92, rz: 0.72, rotY: -0.62, rotZ: 0.16, cuts: 9, cutTight: 0.72, taperTop: 0.22 });
    b.stone({ ...p, x: -0.78, y: 0.22, z: 0.52, rx: 0.56, ry: 0.46, rz: 0.48, rotY: 1.1, cuts: 6, detail: 1, snow: 0.3 });
    b.stone({ ...p, x: 0.24, y: 0.14, z: -0.78, rx: 0.50, ry: 0.38, rz: 0.44, rotY: -0.9, cuts: 6, detail: 1, snow: 0.2 });
  },

  // === RESCULPT EXISTING: Stratified Fractured Karst Crag (replaces old 3-cone spikes) ===
  rock_limestone_spire_crag(b) {
    const p = { baseColor: 0x8c877d, hiColor: 0xaba598, loColor: 0x545049, strataAmp: 0.11, strataFreq: 8.0, strataColor: 0.20, lichen: 0.36 };
    b.stone({ ...p, x: -0.08, y: 0.96, z: -0.06, rx: 0.96, ry: 1.56, rz: 0.84, rotY: 0.25, rotZ: -0.08, cuts: 11, cutTight: 0.70, cutFlat: 0.90, taperTop: 0.36, flatTop: 0.14 });
    b.stone({ ...p, x: 0.72, y: 0.56, z: 0.28, rx: 0.72, ry: 0.98, rz: 0.66, rotY: -0.55, rotZ: 0.14, cuts: 9, cutTight: 0.72, cutFlat: 0.88, taperTop: 0.28 });
    b.stone({ ...p, x: -0.74, y: 0.38, z: 0.42, rx: 0.62, ry: 0.70, rz: 0.56, rotY: 1.05, cuts: 8, cutTight: 0.74, flatTop: 0.20 });
    b.stone({ ...p, x: 0.16, y: 0.16, z: -0.74, rx: 0.54, ry: 0.42, rz: 0.46, rotY: -0.8, cuts: 6, detail: 1 });
  },
};

const entries = Object.entries(ROCK_RECIPES);
const fpOut = [];
let idx = 0;
for (const [name, fn] of entries) {
  const builder = new RockClusterBuilder(4100 + idx * 137);
  fn(builder);
  const res = builder.writeGlb(path.join(MODELS_DIR, `${name}.glb`));
  fpOut.push(`  ${name}: ${res.fpLine},`);
  console.log(`${name.padEnd(36)} tris=${String(res.tris).padStart(4)} minY=${res.minY}  ${res.fpLine}`);
  idx++;
}
console.log('\n--- FOOTPRINTS SNIPPET ---\n' + fpOut.sort().join('\n'));
