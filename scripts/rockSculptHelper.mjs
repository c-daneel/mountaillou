/**
 * Montaillou: The Seven Hearths — Faceted Pyrenean Karst Limestone Rock & Cliff Helper
 * ------------------------------------------------------------------------------------
 * Reusable procedural geological sculptor for sheer columnar canyon walls, stratified
 * escarpments, natural limestone arches, projecting crag buttresses, cave overhangs,
 * and talus boulders matching the Montaillou / Gorges de la Frau concept art.
 *
 * Outputs flat-faceted (non-indexed) BufferGeometries paired with baked per-vertex
 * linear-RGB Uint8Array RGBA colors ready for WorldStreamer's `VCol_matte` bucket.
 */

import * as THREE from 'three';

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};
export const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

export function hexToRgb(hex) {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
export function mixRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
export function mulRgb(c, k) {
  return [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)];
}

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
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

export function noise3(x, y, z, seed) {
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

export function fbm3(x, y, z, seed, oct = 3) {
  let sum = 0, amp = 0.55, freq = 1;
  for (let i = 0; i < oct; i++) {
    sum += noise3(x * freq, y * freq, z * freq, seed + i * 97) * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

/**
 * Pale sunlit Pyrenean karst limestone palette matching the Gorges de la Frau &
 * Montaillou escarpment concept art. Strictly zero neon green.
 */
export const KARST_PAL = {
  base: 0xa29c90,
  hi: 0xc2bcb0,
  lo: 0x6b665d,
  crevice: 0x545049,
  ochre: 0x8f826a,
  moss: 0x696e49, // muted dry alpine olive-moss for tiny upper pockets only
};

/**
 * Sculpt a single planar-fractured angular karst limestone block from a subdivided
 * IcosahedronGeometry(1.0, detail) with deterministic cleavage cuts, horizontal
 * bedding shelves, vertical fissures, and optional hard-bounds clamping.
 */
export function buildKarstBlockGeo(opts) {
  const {
    seed = 101,
    x = 0, y = 0, z = 0,
    rx = 1.0, ry = 1.0, rz = 1.0,
    rotX = 0, rotY = 0, rotZ = 0,
    detail = 1,
    cuts = 9,
    cutTight = 0.68,
    cutFlat = 0.86,
    flatTop = 0.08,
    flatBottom = 0,
    frontShear = 0,
    taperTop = 0,
    noiseAmp = 0.11,
    noiseFreq = 1.55,
    strataAmp = 0.08,
    strataFreq = 5.5,
    fissureAmp = 0.06,
    fissureFreq = 3.2,
    bounds = null,
  } = opts;

  const rng = makeRng(seed);
  const effDetail = Math.min(detail, 1);
  const baseGeo = new THREE.IcosahedronGeometry(1.0, effDetail);
  const pos = baseGeo.getAttribute('position');

  const planes = [];
  if (flatTop > 0) {
    planes.push({ nx: (rng() - 0.5) * 0.14, ny: 1, nz: (rng() - 0.5) * 0.14, d: 1 - flatTop, flat: 0.94 });
  }
  if (flatBottom > 0) {
    planes.push({ nx: (rng() - 0.5) * 0.12, ny: -1, nz: (rng() - 0.5) * 0.12, d: 1 - flatBottom, flat: 0.94 });
  }
  if (frontShear > 0) {
    planes.push({ nx: (rng() - 0.5) * 0.22, ny: (rng() - 0.5) * 0.12, nz: 1, d: 1 - frontShear, flat: 0.92 });
  }
  for (let i = 0; i < cuts; i++) {
    const th = rng() * Math.PI * 2;
    const u = rng() * 1.45 - 0.45;
    const s = Math.sqrt(Math.max(0.01, 1 - clamp(u, -0.92, 0.92) ** 2));
    const nx = Math.cos(th) * s;
    const ny = clamp(u, -0.78, 0.92);
    const nz = Math.sin(th) * s;
    const len = Math.hypot(nx, ny, nz) || 1;
    planes.push({ nx: nx / len, ny: ny / len, nz: nz / len, d: cutTight + rng() * 0.24, flat: cutFlat });
  }

  const rotM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ));
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);

    for (const pl of planes) {
      const dp = vx * pl.nx + vy * pl.ny + vz * pl.nz;
      if (dp > pl.d) {
        const ex = (dp - pl.d) * pl.flat;
        vx -= ex * pl.nx;
        vy -= ex * pl.ny;
        vz -= ex * pl.nz;
      }
    }

    const n = fbm3(vx * noiseFreq, vy * noiseFreq, vz * noiseFreq, seed, 3);
    const radMul = 1 + n * noiseAmp;
    vx *= radMul;
    vy *= radMul;
    vz *= radMul;

    if (taperTop !== 0 && vy > -0.15) {
      const tk = 1 - smoothstep(-0.15, 1.0, vy) * taperTop;
      vx *= tk;
      vz *= tk;
    }

    // Stepped horizontal karst bedding shelves
    if (strataAmp > 0) {
      const ph = vy * strataFreq + n * 0.7;
      const step = Math.tanh(Math.sin(ph) * 2.2) * strataAmp;
      vx *= 1 + step;
      vz *= 1 + step;
    }

    // Vertical joint fissures cutting inward
    if (fissureAmp > 0) {
      const fz = Math.abs(Math.sin(vx * fissureFreq + vz * fissureFreq * 0.65 + n * 0.45));
      const groove = (1 - smoothstep(0.0, 0.26, fz)) * fissureAmp;
      const hRad = Math.hypot(vx, vz) || 1;
      vx -= (vx / hRad) * groove;
      vz -= (vz / hRad) * groove;
    }

    v.set(vx * rx, vy * ry, vz * rz).applyMatrix4(rotM);
    v.x += x;
    v.y += y;
    v.z += z;

    if (bounds) {
      if (bounds.minX !== undefined && v.x < bounds.minX) v.x = bounds.minX;
      if (bounds.maxX !== undefined && v.x > bounds.maxX) v.x = bounds.maxX;
      if (bounds.minY !== undefined && v.y < bounds.minY) v.y = bounds.minY;
      if (bounds.maxY !== undefined && v.y > bounds.maxY) v.y = bounds.maxY;
      if (bounds.minZ !== undefined && v.z < bounds.minZ) v.z = bounds.minZ;
      if (bounds.maxZ !== undefined && v.z > bounds.maxZ) v.z = bounds.maxZ;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  const geo = baseGeo.getIndex() ? baseGeo.toNonIndexed() : baseGeo;
  if (geo !== baseGeo) baseGeo.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpt a sheer faceted columnar karst limestone pillar with polygonal fracture faces,
 * stepped horizontal karst bedding shelves, vertical cleavage planes, and optional
 * top/bottom slope bevels. Ideal for sheer canyon & mountain escarpment walls.
 */
export function buildKarstColumnGeo(opts) {
  const {
    seed = 202,
    x = 0, yBottom = -2.8, yTop = 4.0, z = 0,
    rx = 0.85, rz = 0.90,
    taperX = 0.88, taperZ = 0.84,
    rotY = 0, tiltX = 0, tiltZ = 0,
    radialSegs = 8,
    heightSegs = 8,
    shelfCount = 3,
    shelfAmp = 0.14,
    fissureAmp = 0.11,
    noiseAmp = 0.08,
    topSlopeX = 0.08,
    topSlopeZ = -0.14,
    bounds = null,
  } = opts;

  const rng = makeRng(seed);
  const h = Math.max(0.25, yTop - yBottom);
  const baseGeo = new THREE.CylinderGeometry(1.0, 1.0, 1.0, radialSegs, heightSegs, false);
  const pos = baseGeo.getAttribute('position');

  // Precompute angular column facet offsets so cross-section is sharp polygonal limestone
  const angleMul = [];
  for (let k = 0; k < radialSegs; k++) {
    angleMul.push(0.84 + rng() * 0.30);
  }
  // Precompute sharp stepped horizontal bedding shelf offsets along height
  const shelfY = [];
  const shelfStep = [];
  for (let s = 0; s < shelfCount; s++) {
    shelfY.push(0.18 + (s + 0.3 + rng() * 0.4) / (shelfCount + 0.4) * 0.72);
    shelfStep.push((rng() > 0.45 ? 1 : -1) * (0.55 + rng() * 0.45) * shelfAmp);
  }

  const rotM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tiltX, rotY, tiltZ));
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    let px = pos.getX(i);
    const py = pos.getY(i); // [-0.5, 0.5]
    let pz = pos.getZ(i);
    const t = clamp(py + 0.5, 0, 1); // 0 at bottom, 1 at top

    const ang = Math.atan2(pz, px);
    const normAng = ((ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
    const segIdx = Math.floor(normAng * radialSegs) % radialSegs;
    const rad = Math.hypot(px, pz);

    let sxMul = lerp(1.0, taperX, t);
    let szMul = lerp(1.0, taperZ, t);

    if (rad > 0.01) {
      const facetScale = angleMul[segIdx];
      // Horizontal karst bedding steps
      let shelfOff = 0;
      for (let s = 0; s < shelfCount; s++) {
        if (t > shelfY[s]) shelfOff += shelfStep[s] * smoothstep(shelfY[s] - 0.05, shelfY[s] + 0.05, t);
      }
      // Subtle vertical joint groove along 2 opposing angles
      const grooveA = 1 - smoothstep(0.0, 0.24, Math.abs(Math.sin(ang * 2 + seed * 0.37)));
      const n = fbm3(px * 1.45, t * 2.8, pz * 1.45, seed + 51, 3);
      const rMod = facetScale + shelfOff - grooveA * fissureAmp + n * noiseAmp;
      px *= clamp(rMod, 0.58, 1.32);
      pz *= clamp(rMod, 0.58, 1.32);
    }

    let wy = yBottom + t * h;
    if (t > 0.88) {
      const topW = smoothstep(0.88, 1.0, t);
      wy += (px * topSlopeX + pz * topSlopeZ) * topW * Math.min(rx, rz);
    }

    v.set(px * rx * sxMul, wy - (yBottom + h * 0.5), pz * rz * szMul).applyMatrix4(rotM);
    v.x += x;
    v.y += yBottom + h * 0.5;
    v.z += z;

    if (bounds) {
      if (bounds.minX !== undefined && v.x < bounds.minX) v.x = bounds.minX;
      if (bounds.maxX !== undefined && v.x > bounds.maxX) v.x = bounds.maxX;
      if (bounds.minY !== undefined && v.y < bounds.minY) v.y = bounds.minY;
      if (bounds.maxY !== undefined && v.y > bounds.maxY) v.y = bounds.maxY;
      if (bounds.minZ !== undefined && v.z < bounds.minZ) v.z = bounds.minZ;
      if (bounds.maxZ !== undefined && v.z > bounds.maxZ) v.z = bounds.maxZ;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  const geo = baseGeo.getIndex() ? baseGeo.toNonIndexed() : baseGeo;
  if (geo !== baseGeo) baseGeo.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-rock karst cluster builder that bakes geological strata, sunlit highlights,
 * crevice AO between adjacent slabs, and subtle warm ochre/moss pockets into per-vertex
 * linear-RGB Uint8Array RGBA colors, then feeds directly into AssetBuilder.addVColGeo().
 */
export class KarstCluster {
  constructor(seed = 1001, opts = {}) {
    this.seed = seed;
    this.bounds = opts.bounds || null;
    this.baseRgb = hexToRgb(opts.baseColor ?? KARST_PAL.base);
    this.hiRgb = hexToRgb(opts.hiColor ?? KARST_PAL.hi);
    this.loRgb = hexToRgb(opts.loColor ?? KARST_PAL.lo);
    this.creviceRgb = hexToRgb(opts.creviceColor ?? KARST_PAL.crevice);
    this.ochreRgb = hexToRgb(opts.ochreColor ?? KARST_PAL.ochre);
    this.mossRgb = hexToRgb(opts.mossColor ?? KARST_PAL.moss);
    this.mossAmt = opts.moss ?? 0.08;
    this.ochreAmt = opts.ochre ?? 0.16;
    this.strataFreq = opts.strataFreq ?? 2.4;
    this.pieces = [];
  }

  block(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 733 + 17);
    const geo = buildKarstBlockGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    this.pieces.push({
      geo,
      seed: pieceSeed,
      cx: opts.x ?? 0,
      cy: opts.y ?? 0,
      cz: opts.z ?? 0,
      r: Math.max(opts.rx ?? 1, opts.ry ?? 1, opts.rz ?? 1),
      moss: opts.moss ?? this.mossAmt,
      ochre: opts.ochre ?? this.ochreAmt,
      tint: opts.tint ?? 1.0,
    });
    return this;
  }

  column(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 911 + 31);
    const geo = buildKarstColumnGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    const yMid = ((opts.yBottom ?? -2.8) + (opts.yTop ?? 4.0)) * 0.5;
    this.pieces.push({
      geo,
      seed: pieceSeed,
      cx: opts.x ?? 0,
      cy: yMid,
      cz: opts.z ?? 0,
      r: Math.max(opts.rx ?? 0.85, opts.rz ?? 0.90) * 1.15,
      moss: opts.moss ?? this.mossAmt,
      ochre: opts.ochre ?? this.ochreAmt,
      tint: opts.tint ?? 1.0,
    });
    return this;
  }

  emitTo(assetBuilder, bucket = 'matte') {
    let minY = Infinity, maxY = -Infinity;
    for (const p of this.pieces) {
      const pa = p.geo.getAttribute('position');
      for (let i = 0; i < pa.count; i++) {
        const y = pa.getY(i);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const spanY = Math.max(0.5, maxY - Math.max(0, minY));

    for (let pi = 0; pi < this.pieces.length; pi++) {
      const p = this.pieces[pi];
      const pa = p.geo.getAttribute('position');
      const na = p.geo.getAttribute('normal');
      const colors = new Uint8Array(pa.count * 4);

      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        const nx = na.getX(i), ny = na.getY(i), nz = na.getZ(i);

        const nVal = fbm3(x * 0.85, y * 0.85, z * 0.85, p.seed + 311, 2);
        const fine = fbm3(x * 2.1, y * 2.1, z * 2.1, p.seed + 577, 2);
        const hNorm = clamp(y / Math.max(0.4, maxY), 0, 1);

        // Directional sunlit limestone shading: bright pale crests & sunlit facets, cool-warm midtone, deep shadow undersides
        const sunDot = nx * 0.34 + ny * 0.72 + nz * 0.44;
        let col = mixRgb(this.baseRgb, this.hiRgb, smoothstep(0.08, 0.78, sunDot * 0.78 + hNorm * 0.28 + nVal * 0.16));
        col = mixRgb(this.loRgb, col, smoothstep(-0.55, 0.25, ny * 0.65 + sunDot * 0.35 + hNorm * 0.20));

        // Horizontal karst limestone strata bands & bedding-plane crevice darkening
        const bandPhase = y * this.strataFreq + nVal * 0.9;
        const band = 0.5 + 0.5 * Math.sin(bandPhase);
        const beddingGroove = 1 - smoothstep(0.0, 0.14, Math.abs(Math.sin(bandPhase * 0.5)));
        col = mulRgb(col, 0.93 + band * 0.12);
        col = mixRgb(col, this.creviceRgb, beddingGroove * 0.36);

        // Subtle warm ochre mineral weathering in horizontal pockets
        if (p.ochre > 0) {
          const oMask = smoothstep(0.10, 0.65, fine + (1 - band) * 0.35) * p.ochre;
          col = mixRgb(col, this.ochreRgb, clamp(oMask, 0, 0.35));
        }

        // Tiny muted olive-moss pockets ONLY on high, nearly horizontal upward ledges (NEVER neon green)
        if (p.moss > 0 && y > maxY * 0.48 && ny > 0.72) {
          const mMask = smoothstep(0.74, 0.94, ny) * smoothstep(0.15, 0.65, nVal + 0.25) * smoothstep(maxY * 0.48, maxY * 0.85, y) * p.moss;
          col = mixRgb(col, this.mossRgb, clamp(mMask, 0, 0.38));
        }

        // Baked crevice AO from neighboring rock columns/blocks + sub-grade base darkening
        let ao = lerp(0.64, 1.03, smoothstep(-0.90, 0.65, y));
        for (let oi = 0; oi < this.pieces.length; oi++) {
          if (oi === pi) continue;
          const op = this.pieces[oi];
          const dx = x - op.cx, dz = z - op.cz;
          const distXZ = Math.hypot(dx, dz);
          const dy = Math.abs(y - op.cy);
          if (distXZ < op.r * 1.25 && dy < Math.max(op.r * 1.8, spanY * 0.55)) {
            ao *= lerp(0.76, 1.0, smoothstep(op.r * 0.42, op.r * 1.25, distXZ));
          }
        }

        // Slight facet-to-facet tint variation & limestone sparkle
        col = mulRgb(col, ao * p.tint * (0.95 + fine * 0.08));
        const c = i * 4;
        colors[c] = Math.round(srgbLin(col[0]) * 255);
        colors[c + 1] = Math.round(srgbLin(col[1]) * 255);
        colors[c + 2] = Math.round(srgbLin(col[2]) * 255);
        colors[c + 3] = 255;
      }

      assetBuilder.addVColGeo(p.geo, colors, bucket);
    }
  }
}
