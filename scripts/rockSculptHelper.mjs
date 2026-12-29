/**
 * Montaillou: The Seven Hearths — Faceted Pyrenean Karst Limestone Rock & Cliff Helper
 * ------------------------------------------------------------------------------------
 * Procedural geological sculptor for bright sunlit Pyrenean karst limestone mountain
 * massifs, horizontally-stratified canyon walls, jagged diagonal crag peaks, natural
 * rock arches, olive-meadow cliff terrace shelves, and chiseled angular outcrops
 * matching the Montaillou / Camurac / Gorges de la Frau / Shepherd Passes concept art.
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
 * Bright sunlit Pyrenean karst limestone & olive-meadow turf palette matching the
 * Montaillou, Camurac, Gorges de la Frau, and Shepherd Passes concept art.
 * Strictly zero dark charcoal/black front rock faces and zero neon green.
 */
export const KARST_PAL = {
  hi: 0xe6e0d4,
  base: 0xcbc4b7,
  lo: 0xa19a8d,
  crevice: 0x827b70,
  ochre: 0xbda98c,
  turf: 0x7e8a48,
  turfHi: 0x96a159,
  turfLo: 0x67723b,
  moss: 0x7e8a48,
};

function clampBounds(v, bounds) {
  if (!bounds) return;
  if (bounds.minX !== undefined && v.x < bounds.minX) v.x = bounds.minX;
  if (bounds.maxX !== undefined && v.x > bounds.maxX) v.x = bounds.maxX;
  if (bounds.minY !== undefined && v.y < bounds.minY) v.y = bounds.minY;
  if (bounds.maxY !== undefined && v.y > bounds.maxY) v.y = bounds.maxY;
  if (bounds.maxYFn !== undefined) {
    const capY = bounds.maxYFn(v.x, v.z);
    if (v.y > capY) v.y = capY;
  }
  if (bounds.minZ !== undefined && v.z < bounds.minZ) v.z = bounds.minZ;
  if (bounds.maxZ !== undefined && v.z > bounds.maxZ) v.z = bounds.maxZ;
}

/**
 * Sculpt a horizontally-stratified chiseled blocky limestone slab / terrace prism
 * from a compact subdivided BoxGeometry (48–84 tris). Supports battered receding
 * rock walls, diagonal shear, irregular planar corner bevels, horizontal bedding
 * steps, vertical joint notches, and sloped/peaked tops (NEVER flat dinner plates!).
 */
export function buildStrataSlabGeo(opts) {
  const {
    seed = 201,
    x = 0, y = 0, z = 0,
    w = 3.2, h = 2.6, d = 2.4,
    segX = 2, segY = 2, segZ = 2,
    rotX = 0, rotY = 0, rotZ = 0,
    taperTopX = 0.86,
    taperTopZ = 0.82,
    taperBotX = 1.0,
    taperBotZ = 1.0,
    shearX = 0,
    shearZ = -0.18,
    topSlopeX = 0,
    topSlopeZ = -0.10,
    ridgePeak = 0,
    ridgeOffX = 0,
    chisel = 0.16,
    strataStep = 0.08,
    fissure = 0.06,
    noiseAmp = 0.085,
    bounds = null,
  } = opts;

  const rng = makeRng(seed);
  const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
  const baseGeo = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  const pos = baseGeo.getAttribute('position');

  // Deterministic per-corner irregular fracture bevel amounts (4 corners in XZ)
  const cornerCut = [
    chisel * (0.65 + rng() * 0.75),
    chisel * (0.65 + rng() * 0.75),
    chisel * (0.65 + rng() * 0.75),
    chisel * (0.65 + rng() * 0.75),
  ];
  const shelfMidShiftX = (rng() - 0.5) * strataStep * 1.4;
  const shelfMidShiftZ = (0.35 + rng() * 0.65) * strataStep;
  const crackX = (rng() - 0.5) * 0.65;

  const rotM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ));
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const ux = hw > 1e-4 ? vx / hw : 0; // [-1, 1]
    const uy = hh > 1e-4 ? vy / hh : 0; // [-1, 1]
    const uz = hd > 1e-4 ? vz / hd : 0; // [-1, 1]
    const ty = clamp((uy + 1) * 0.5, 0, 1);

    // Chiseled irregular planar corner bevels so block reads as fractured karst limestone
    if (Math.abs(ux) > 0.65 && Math.abs(uz) > 0.65) {
      const ci = (ux > 0 ? 1 : 0) + (uz > 0 ? 2 : 0);
      const cut = cornerCut[ci] * lerp(0.75, 1.18, ty);
      vx *= 1 - cut;
      vz *= 1 - cut * 0.92;
    }

    // Horizontal karst bedding strata step at mid-height
    if (strataStep > 0 && ty > 0.25 && ty < 0.85) {
      const shelfW = Math.sin(ty * Math.PI);
      vz += shelfMidShiftZ * d * 0.32 * shelfW * (uz >= 0 ? 1 : -0.4);
      vx += shelfMidShiftX * w * 0.22 * shelfW;
    }

    // Crisp vertical limestone joint fissure notch on front (+Z) face
    if (fissure > 0 && uz > 0.45 && ty > 0.12) {
      const distCrack = Math.abs(ux - crackX);
      if (distCrack < 0.42) {
        const notch = (1 - distCrack / 0.42) * fissure * d;
        vz -= notch;
      }
    }

    // Natural upward rock batter & diagonal receding shear
    const sx = lerp(taperBotX, taperTopX, ty);
    const sz = lerp(taperBotZ, taperTopZ, ty);
    vx *= sx;
    vz *= sz;
    vx += (ty - 0.5) * h * shearX;
    vz += (ty - 0.5) * h * shearZ;

    // Sloped top ledge & optional diagonal ridge lift (NEVER flat dinner plates!)
    if (ty > 0.55) {
      const topW = smoothstep(0.55, 1.0, ty);
      vy += (ux * hw * topSlopeX + uz * hd * topSlopeZ) * topW;
      if (ridgePeak !== 0) {
        const peakMask = Math.max(0, 1 - Math.abs(ux - ridgeOffX) * 1.15) * Math.max(0.25, 1 - Math.abs(uz) * 0.65);
        vy += ridgePeak * peakMask * topW;
      }
    }

    // Deterministic chiseled surface fracture displacement
    if (noiseAmp > 0) {
      const n1 = fbm3(ux * 1.45, uy * 1.35, uz * 1.45, seed + 41, 2);
      const n2 = fbm3(ux * 1.6 + 3.1, uy * 1.5, uz * 1.6 - 2.3, seed + 137, 2);
      const baseHold = smoothstep(0.0, 0.22, ty); // keep bottom solidly seated
      vx += n1 * w * noiseAmp * 0.55;
      vz += n2 * d * noiseAmp * 0.58;
      vy += (n1 * 0.5 + n2 * 0.5) * h * noiseAmp * 0.36 * baseHold;
    }

    v.set(vx, vy, vz).applyMatrix4(rotM);
    v.x += x;
    v.y += y;
    v.z += z;
    clampBounds(v, bounds);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  const geo = baseGeo.getIndex() ? baseGeo.toNonIndexed() : baseGeo;
  if (geo !== baseGeo) baseGeo.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpt an asymmetric jagged sloped Pyrenean mountain crag / triangular ridge peak
 * from a compact polyhedral wedge (48–64 tris). Wide, blocky, and interlocking at
 * the base, tapering diagonally backward into a sharp chiseled alpine ridge crest.
 * Eliminates flat plateau tops & vertical organ-pipe pillars completely.
 */
export function buildCragPeakGeo(opts) {
  const {
    seed = 301,
    x = 0, yBottom = 0, yTop = 6.0, z = 0,
    w = 3.6, d = 3.2,
    segX = 2, segY = 2, segZ = 2,
    rotY = 0,
    peakOffX = 0.0,     // normalized [-0.6, 0.6] shift of highest peak vertex along X
    peakOffZ = -0.35,   // normalized [-0.7, 0.4] backward shift of ridge crest along Z
    ridgeWidthX = 0.32, // fraction of base width at top ridge
    ridgeDepthZ = 0.22, // fraction of base depth at top ridge (sharp crest!)
    sideDropL = 0.26,   // fraction of height left shoulder drops below peak
    sideDropR = 0.32,   // fraction of height right shoulder drops below peak
    frontSlope = 0.28,  // lower front face juts forward toward +Z
    chisel = 0.16,
    noiseAmp = 0.09,
    bounds = null,
  } = opts;

  const rng = makeRng(seed);
  const h = Math.max(0.6, yTop - yBottom);
  const hw = w * 0.5, hd = d * 0.5;
  const baseGeo = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  const pos = baseGeo.getAttribute('position');

  const cornerCut = [
    chisel * (0.6 + rng() * 0.8),
    chisel * (0.6 + rng() * 0.8),
    chisel * (0.6 + rng() * 0.8),
    chisel * (0.6 + rng() * 0.8),
  ];

  const rotM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, rotY, 0));
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const ux = hw > 1e-4 ? vx / hw : 0; // [-1, 1]
    const uy = (h * 0.5) > 1e-4 ? vy / (h * 0.5) : 0; // [-1, 1]
    const uz = hd > 1e-4 ? vz / hd : 0; // [-1, 1]
    const ty = clamp((uy + 1) * 0.5, 0, 1);

    // Chiseled angular corners
    if (Math.abs(ux) > 0.65 && Math.abs(uz) > 0.65) {
      const ci = (ux > 0 ? 1 : 0) + (uz > 0 ? 2 : 0);
      const cut = cornerCut[ci];
      vx *= 1 - cut;
      vz *= 1 - cut * 0.9;
    }

    // Converge upward into a sharp asymmetric triangular alpine ridge crest
    const topCurve = Math.pow(ty, 1.15);
    const scaleX = lerp(1.04, ridgeWidthX, topCurve);
    const scaleZ = lerp(1.06, ridgeDepthZ, topCurve);

    vx = vx * scaleX + peakOffX * hw * topCurve;
    // Lower front foot juts forward toward +Z, upper crest recedes toward -Z
    const zFootBulge = uz > 0 ? (1 - ty) * frontSlope * hd : 0;
    vz = vz * scaleZ + peakOffZ * hd * topCurve + zFootBulge;

    // Asymmetric diagonal mountain peak height profile along top/mid ridge
    let wy = yBottom + ty * h;
    if (ty > 0.35) {
      const pW = smoothstep(0.35, 1.0, ty);
      const dxPeak = ux - peakOffX;
      const drop = dxPeak < 0 ? Math.abs(dxPeak) * sideDropL : Math.abs(dxPeak) * sideDropR;
      const zDrop = uz > 0.25 ? (uz - 0.25) * 0.14 : 0;
      wy -= (drop + zDrop) * h * pW;
    }

    // Crisp planar rock fracture variation
    if (noiseAmp > 0) {
      const n1 = fbm3(ux * 1.4, ty * 1.8, uz * 1.4, seed + 53, 2);
      const n2 = fbm3(ux * 1.5 - 2.2, ty * 1.6, uz * 1.5 + 1.9, seed + 179, 2);
      vx += n1 * w * noiseAmp * 0.45 * lerp(1.0, 0.55, ty);
      vz += n2 * d * noiseAmp * 0.48 * lerp(1.0, 0.55, ty);
      wy += (n1 - n2 * 0.4) * h * noiseAmp * 0.22 * smoothstep(0.0, 0.3, ty);
    }

    v.set(vx, wy - (yBottom + h * 0.5), vz).applyMatrix4(rotM);
    v.x += x;
    v.y += yBottom + h * 0.5;
    v.z += z;
    clampBounds(v, bounds);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  const geo = baseGeo.getIndex() ? baseGeo.toNonIndexed() : baseGeo;
  if (geo !== baseGeo) baseGeo.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpt a sunlit olive-meadow alpine turf shelf / grassy terrace cap (28 tris)
 * that drapes cleanly onto horizontal mid-cliff limestone ledges & bluff tops.
 */
export function buildTurfCapGeo(opts) {
  const {
    seed = 401,
    x = 0, y = 0, z = 0,
    w = 3.2, h = 0.42, d = 1.8,
    rotX = 0, rotY = 0, rotZ = 0,
    slopeX = 0,
    slopeZ = -0.08,
    mound = 0.14,
    bounds = null,
  } = opts;

  const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
  const baseGeo = new THREE.BoxGeometry(w, h, d, 2, 1, 2);
  const pos = baseGeo.getAttribute('position');
  const rotM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ));
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const ux = hw > 1e-4 ? vx / hw : 0;
    const uy = hh > 1e-4 ? vy / hh : 0;
    const uz = hd > 1e-4 ? vz / hd : 0;
    const isTop = uy > 0;

    // Bevel edges gently so turf cushion hugs the rock terrace organically
    if (Math.abs(ux) > 0.7 && Math.abs(uz) > 0.7) {
      vx *= 0.84;
      vz *= 0.84;
    }
    if (isTop) {
      vx *= 0.90;
      vz *= 0.88;
      const centerW = Math.max(0, 1 - (ux * ux * 0.45 + uz * uz * 0.45));
      vy += mound * centerW;
    }
    vy += ux * hw * slopeX + uz * hd * slopeZ;

    const n = fbm3(ux * 1.4, uy * 1.2, uz * 1.4, seed + 61, 2);
    vx += n * w * 0.06;
    vz += n * d * 0.06;
    vy += n * h * 0.22;

    v.set(vx, vy, vz).applyMatrix4(rotM);
    v.x += x;
    v.y += y;
    v.z += z;
    clampBounds(v, bounds);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  const geo = baseGeo.getIndex() ? baseGeo.toNonIndexed() : baseGeo;
  if (geo !== baseGeo) baseGeo.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpt a single planar-fractured angular karst limestone block from a compact
 * subdivided IcosahedronGeometry(1.0, 1) with deterministic cleavage cuts,
 * horizontal bedding shelves, and optional hard-bounds clamping.
 * Ideal for chunky arch voussoirs, boulder curbs, talus spurs, and rubble piles.
 */
export function buildKarstBlockGeo(opts) {
  const {
    seed = 101,
    x = 0, y = 0, z = 0,
    rx = 1.0, ry = 1.0, rz = 1.0,
    rotX = 0, rotY = 0, rotZ = 0,
    detail = 1,
    cuts = 8,
    cutTight = 0.68,
    cutFlat = 0.88,
    flatTop = 0.14,
    flatBottom = 0,
    frontShear = 0,
    taperTop = 0,
    noiseAmp = 0.10,
    noiseFreq = 1.45,
    strataAmp = 0.07,
    strataFreq = 4.8,
    fissureAmp = 0.04,
    fissureFreq = 3.0,
    bounds = null,
  } = opts;

  const rng = makeRng(seed);
  const effDetail = Math.min(detail, 1);
  const baseGeo = new THREE.IcosahedronGeometry(1.0, effDetail);
  const pos = baseGeo.getAttribute('position');

  const planes = [];
  if (flatTop > 0) {
    planes.push({ nx: (rng() - 0.5) * 0.16, ny: 1, nz: (rng() - 0.5) * 0.16, d: 1 - flatTop, flat: 0.94 });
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

    const n = fbm3(vx * noiseFreq, vy * noiseFreq, vz * noiseFreq, seed, 2);
    const radMul = 1 + n * noiseAmp;
    vx *= radMul;
    vy *= radMul;
    vz *= radMul;

    if (taperTop !== 0 && vy > -0.15) {
      const tk = 1 - smoothstep(-0.15, 1.0, vy) * taperTop;
      vx *= tk;
      vz *= tk;
    }

    if (strataAmp > 0) {
      const ph = vy * strataFreq + n * 0.7;
      const step = Math.tanh(Math.sin(ph) * 2.1) * strataAmp;
      vx *= 1 + step;
      vz *= 1 + step;
    }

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
    clampBounds(v, bounds);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  const geo = baseGeo.getIndex() ? baseGeo.toNonIndexed() : baseGeo;
  if (geo !== baseGeo) baseGeo.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Legacy-compatible alias redirected to a wide battered blocky limestone slab
 * (NEVER creates vertical hexagonal organ-pipe cylinders!).
 */
export function buildKarstColumnGeo(opts) {
  const yBottom = opts.yBottom ?? -2.8;
  const yTop = opts.yTop ?? 4.0;
  return buildStrataSlabGeo({
    seed: opts.seed ?? 202,
    x: opts.x ?? 0,
    y: (yBottom + yTop) * 0.5,
    z: opts.z ?? 0,
    w: (opts.rx ?? 1.0) * 2.0,
    h: Math.max(0.4, yTop - yBottom),
    d: (opts.rz ?? 1.0) * 2.0,
    rotY: opts.rotY ?? 0,
    taperTopX: opts.taperX ?? 0.88,
    taperTopZ: opts.taperZ ?? 0.84,
    topSlopeX: opts.topSlopeX ?? 0.06,
    topSlopeZ: opts.topSlopeZ ?? -0.10,
    bounds: opts.bounds ?? null,
  });
}

/**
 * Multi-rock karst massif builder that bakes bright sunlit Pyrenean limestone
 * strata, crisp flat-facet highlights, warm ochre mineral tint, sunlit olive-meadow
 * turf shelves, and bounded crevice AO (STRICTLY >= 0.78, ZERO dark charcoal!)
 * into per-vertex linear-RGB Uint8Array RGBA colors for AssetBuilder.addVColGeo().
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
    this.turfRgb = hexToRgb(opts.turfColor ?? KARST_PAL.turf);
    this.turfHiRgb = hexToRgb(opts.turfHiColor ?? KARST_PAL.turfHi);
    this.turfLoRgb = hexToRgb(opts.turfLoColor ?? KARST_PAL.turfLo);
    this.turfBlend = opts.turfBlend ?? opts.moss ?? 0.22;
    this.turfMinY = opts.turfMinY ?? null;
    this.ochreAmt = opts.ochre ?? 0.16;
    this.strataFreq = opts.strataFreq ?? 1.85;
    this.pieces = [];
  }

  slab(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 613 + 19);
    const geo = buildStrataSlabGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    this.pieces.push({
      type: 'rock',
      geo,
      seed: pieceSeed,
      cx: opts.x ?? 0,
      cy: opts.y ?? 0,
      cz: opts.z ?? 0,
      r: Math.max((opts.w ?? 3) * 0.5, (opts.d ?? 2.4) * 0.5),
      turfBlend: opts.turfBlend ?? this.turfBlend,
      ochre: opts.ochre ?? this.ochreAmt,
      tint: opts.tint ?? 1.0,
    });
    return this;
  }

  crag(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 757 + 29);
    const geo = buildCragPeakGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    const yMid = ((opts.yBottom ?? 0) + (opts.yTop ?? 6)) * 0.5;
    this.pieces.push({
      type: 'rock',
      geo,
      seed: pieceSeed,
      cx: opts.x ?? 0,
      cy: yMid,
      cz: opts.z ?? 0,
      r: Math.max((opts.w ?? 3.4) * 0.5, (opts.d ?? 3.0) * 0.5),
      turfBlend: opts.turfBlend ?? this.turfBlend * 0.65,
      ochre: opts.ochre ?? this.ochreAmt,
      tint: opts.tint ?? 1.0,
    });
    return this;
  }

  turf(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 829 + 43);
    const geo = buildTurfCapGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    this.pieces.push({
      type: 'turf',
      geo,
      seed: pieceSeed,
      cx: opts.x ?? 0,
      cy: opts.y ?? 0,
      cz: opts.z ?? 0,
      r: Math.max((opts.w ?? 3.0) * 0.5, (opts.d ?? 1.6) * 0.5),
      turfBlend: 1.0,
      ochre: 0,
      tint: opts.tint ?? 1.0,
    });
    return this;
  }

  block(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 733 + 17);
    const geo = buildKarstBlockGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    this.pieces.push({
      type: 'rock',
      geo,
      seed: pieceSeed,
      cx: opts.x ?? 0,
      cy: opts.y ?? 0,
      cz: opts.z ?? 0,
      r: Math.max(opts.rx ?? 1, opts.ry ?? 1, opts.rz ?? 1),
      turfBlend: opts.turfBlend ?? opts.moss ?? this.turfBlend,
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
      type: 'rock',
      geo,
      seed: pieceSeed,
      cx: opts.x ?? 0,
      cy: yMid,
      cz: opts.z ?? 0,
      r: Math.max(opts.rx ?? 1.0, opts.rz ?? 1.0),
      turfBlend: opts.turfBlend ?? opts.moss ?? this.turfBlend,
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
    const ySpan = Math.max(1.0, maxY - minY);
    const turfFloorY = this.turfMinY !== null ? this.turfMinY : lerp(minY, maxY, 0.38);

    for (let pi = 0; pi < this.pieces.length; pi++) {
      const p = this.pieces[pi];
      const pa = p.geo.getAttribute('position');
      const na = p.geo.getAttribute('normal');
      const colors = new Uint8Array(pa.count * 4);

      // Process per-triangle (non-indexed) so each chiseled limestone facet reads crisp & clean
      for (let t = 0; t < pa.count; t += 3) {
        const i0 = t, i1 = Math.min(t + 1, pa.count - 1), i2 = Math.min(t + 2, pa.count - 1);
        const fcx = (pa.getX(i0) + pa.getX(i1) + pa.getX(i2)) / 3;
        const fcy = (pa.getY(i0) + pa.getY(i1) + pa.getY(i2)) / 3;
        const fcz = (pa.getZ(i0) + pa.getZ(i1) + pa.getZ(i2)) / 3;
        const facetVar = fbm3(fcx * 0.52, fcy * 0.52, fcz * 0.52, p.seed + 311, 2);

        for (let k = 0; k < 3 && (t + k) < pa.count; k++) {
          const i = t + k;
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const nx = na.getX(i), ny = na.getY(i), nz = na.getZ(i);
          const fine = fbm3(x * 1.35, y * 1.35, z * 1.35, p.seed + 577, 2);
          const hNorm = clamp((y - minY) / ySpan, 0, 1);

          let col;
          if (p.type === 'turf') {
            // Sunlit Pyrenean olive-meadow grass terrace shading
            const sunT = nx * 0.32 + ny * 0.78 + nz * 0.44;
            col = mixRgb(this.turfRgb, this.turfHiRgb, smoothstep(0.15, 0.85, sunT + facetVar * 0.25));
            col = mixRgb(this.turfLoRgb, col, smoothstep(-0.35, 0.40, ny * 0.75 + sunT * 0.35));
            // Subtle warm ochre dry-grass tufts
            const dryGrass = smoothstep(0.20, 0.70, fine + facetVar * 0.3) * 0.22;
            col = mixRgb(col, this.ochreRgb, dryGrass);
            const ao = clamp(lerp(0.88, 1.04, smoothstep(-0.2, 0.6, ny)), 0.82, 1.04);
            col = mulRgb(col, ao * p.tint * (0.97 + fine * 0.06));
          } else {
            // Bright sunlit Pyrenean karst limestone faceted shading (ZERO charcoal!)
            const sunDot = nx * 0.34 + ny * 0.66 + nz * 0.56;
            col = mixRgb(this.baseRgb, this.hiRgb, smoothstep(-0.12, 0.72, sunDot * 0.80 + hNorm * 0.22 + facetVar * 0.16));
            col = mixRgb(this.loRgb, col, smoothstep(-0.88, 0.12, sunDot * 0.52 + ny * 0.48 + 0.26));

            // Crisp horizontal karst limestone strata bands & subtle bedding-plane lines
            const bandPhase = y * this.strataFreq + facetVar * 0.75;
            const band = 0.5 + 0.5 * Math.sin(bandPhase);
            const beddingGroove = 1 - smoothstep(0.0, 0.13, Math.abs(Math.sin(bandPhase * 0.5)));
            col = mulRgb(col, 0.97 + band * 0.07);
            col = mixRgb(col, this.creviceRgb, beddingGroove * 0.20);

            // Subtle warm ochre mineral weathering along rock shelves
            if (p.ochre > 0) {
              const oMask = smoothstep(0.10, 0.64, fine + (1 - band) * 0.28) * p.ochre;
              col = mixRgb(col, this.ochreRgb, clamp(oMask, 0, 0.25));
            }

            // Sunlit olive-meadow turf catching on horizontal upper limestone ledges
            if (p.turfBlend > 0 && y > turfFloorY && ny > 0.74) {
              const tMask = smoothstep(0.74, 0.92, ny)
                * smoothstep(turfFloorY, turfFloorY + ySpan * 0.22, y)
                * smoothstep(-0.25, 0.45, facetVar + 0.25)
                * p.turfBlend;
              col = mixRgb(col, this.turfRgb, clamp(tMask, 0, 0.72));
            }

            // Bounded crevice AO: STRICTLY >= 0.80 (NEVER multiplies down to black/charcoal!)
            let ao = lerp(0.91, 1.03, hNorm);
            let maxDip = 0;
            for (let oi = 0; oi < this.pieces.length; oi++) {
              if (oi === pi) continue;
              const op = this.pieces[oi];
              if (op.type === 'turf') continue;
              const distXZ = Math.hypot(x - op.cx, z - op.cz);
              const dy = Math.abs(y - op.cy);
              if (distXZ < op.r * 1.15 && dy < op.r * 1.35) {
                const prox = 1 - smoothstep(op.r * 0.35, op.r * 1.15, distXZ);
                if (prox > maxDip) maxDip = prox;
              }
            }
            ao = clamp(ao * (1 - maxDip * 0.11), 0.80, 1.04);

            // Crisp facet-to-facet limestone plane variation
            const facetTint = 0.97 + facetVar * 0.055 + fine * 0.03;
            col = mulRgb(col, ao * p.tint * facetTint);
          }

          const c = i * 4;
          colors[c] = Math.round(srgbLin(col[0]) * 255);
          colors[c + 1] = Math.round(srgbLin(col[1]) * 255);
          colors[c + 2] = Math.round(srgbLin(col[2]) * 255);
          colors[c + 3] = 255;
        }
      }

      assetBuilder.addVColGeo(p.geo, colors, bucket);
    }
  }
}
