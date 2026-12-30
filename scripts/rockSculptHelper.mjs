/**
 * Montaillou: The Seven Hearths — Weathered Blocky Stratified Pyrenean Limestone Sculptor
 * ---------------------------------------------------------------------------------------
 * Procedural geological sculptor for authentic weathered sunlit Pyrenean warm-grey karst
 * limestone cliffs, horizontally-bedded canyon walls, blunt stepped plateau shoulders,
 * continuous rugged natural rock arches, and angular limestone bluff outcrops matching the
 * Montaillou / Camurac / Gorges de la Frau / Sunken Abbey concept art.
 *
 * - ZERO sharp pointed shark-tooth / iceberg cone spikes.
 * - ZERO floating mid-wall green turf diving-board shelves.
 * - Seamless alpine olive-turf tinting strictly on upward-facing (ny > 0.72) horizontal
 *   top bench/plateau rock facets.
 * - Outputs flat-faceted (non-indexed) BufferGeometries paired with baked per-vertex
 *   linear-RGB Uint8Array RGBA colors ready for WorldStreamer's `VCol_matte` bucket.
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
 * Weathered sunlit Pyrenean warm-grey karst limestone & muted alpine olive-meadow
 * turf palette calibrated to target median sRGB luminance ~145-160 and harmonized
 * with Le Castellas & Sunken Abbey masonry (ZERO chalk-white, ZERO charcoal-black).
 */
export const KARST_PAL = {
  hi: 0xbbb4a6,
  base: 0x9f988a,
  lo: 0x7a7468,
  crevice: 0x605b51,
  ochre: 0x988a70,
  turf: 0x6c7a3e,
  turfHi: 0x7b8948,
  turfLo: 0x596633,
  moss: 0x6c7a3e,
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
 * Sculpt a broad, blunt, horizontally-stratified chiseled blocky Pyrenean limestone
 * slab / stepped ledge prism (48-84 tris). Supports vertical cleavage fractures,
 * horizontal bedding plane steps, subtle rock batter, irregular angular corner bevels,
 * and broad gently-sloped plateau / shoulder tops (ZERO sharp pointed cone spikes!).
 */
export function buildStrataSlabGeo(opts) {
  const {
    seed = 201,
    x = 0, y = 0, z = 0,
    w = 3.2, h = 2.6, d = 2.4,
    segX = 2, segY = 2, segZ = 2,
    rotX = 0, rotY = 0, rotZ = 0,
    taperTopX = 0.90,
    taperTopZ = 0.86,
    taperBotX = 1.02,
    taperBotZ = 1.02,
    shearX = 0,
    shearZ = -0.10,
    topSlopeX = 0,
    topSlopeZ = -0.07,
    topBevel = 0.06,
    chisel = 0.14,
    strataStep = 0.075,
    fissure = 0.065,
    noiseAmp = 0.055,
    bounds = null,
  } = opts;

  const rng = makeRng(seed);
  const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
  const baseGeo = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  const pos = baseGeo.getAttribute('position');

  // Deterministic irregular fracture corner bevels (4 corners in XZ)
  const cornerCut = [
    chisel * (0.65 + rng() * 0.70),
    chisel * (0.65 + rng() * 0.70),
    chisel * (0.65 + rng() * 0.70),
    chisel * (0.65 + rng() * 0.70),
  ];
  const shelfMidShiftX = (rng() - 0.5) * strataStep * 1.25;
  const shelfMidShiftZ = (0.35 + rng() * 0.65) * strataStep;
  const crackX = (rng() - 0.5) * 0.60;

  const rotM = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ));
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const ux = hw > 1e-4 ? vx / hw : 0; // [-1, 1]
    const uy = hh > 1e-4 ? vy / hh : 0; // [-1, 1]
    const uz = hd > 1e-4 ? vz / hd : 0; // [-1, 1]
    const ty = clamp((uy + 1) * 0.5, 0, 1);

    // Chiseled angular fracture bevels at vertical block corners
    if (Math.abs(ux) > 0.65 && Math.abs(uz) > 0.65) {
      const ci = (ux > 0 ? 1 : 0) + (uz > 0 ? 2 : 0);
      const cut = cornerCut[ci] * lerp(0.82, 1.12, ty);
      vx *= 1 - cut;
      vz *= 1 - cut * 0.90;
    }

    // Horizontal karst limestone bedding strata step & subtle seam recess at mid-height
    if (strataStep > 0 && ty > 0.20 && ty < 0.86) {
      const shelfW = Math.sin(ty * Math.PI);
      const beddingNotch = Math.abs(ty - 0.52) < 0.16 ? -strataStep * 0.18 * d : 0;
      vz += (shelfMidShiftZ * d * 0.28 * shelfW + beddingNotch) * (uz >= 0 ? 1 : -0.35);
      vx += shelfMidShiftX * w * 0.20 * shelfW;
    }

    // Crisp vertical limestone joint cleavage notch on exposed (+Z) rock face
    if (fissure > 0 && uz > 0.45 && ty > 0.08) {
      const distCrack = Math.abs(ux - crackX);
      if (distCrack < 0.40) {
        const notch = (1 - distCrack / 0.40) * fissure * d;
        vz -= notch;
      }
    }

    // Sturdy rock batter & gentle receding shear (stays blocky & wide — NEVER cones!)
    const sx = lerp(taperBotX, taperTopX, ty);
    const sz = lerp(taperBotZ, taperTopZ, ty);
    vx *= sx;
    vz *= sz;
    vx += (ty - 0.5) * h * shearX;
    vz += (ty - 0.5) * h * shearZ;

    // Broad blunt gently-sloped rock terrace top with subtle outer rim bevel
    if (ty > 0.65) {
      const topW = smoothstep(0.65, 1.0, ty);
      vy += (ux * hw * topSlopeX + uz * hd * topSlopeZ) * topW;
      if (topBevel > 0 && (Math.abs(ux) > 0.72 || Math.abs(uz) > 0.72)) {
        vy -= topBevel * Math.min(h * 0.22, 0.35) * topW;
      }
    }

    // Controlled chiseled planar surface fracture variation
    if (noiseAmp > 0) {
      const n1 = fbm3(ux * 1.35, uy * 1.25, uz * 1.35, seed + 41, 2);
      const n2 = fbm3(ux * 1.50 + 3.1, uy * 1.40, uz * 1.50 - 2.3, seed + 137, 2);
      const baseHold = smoothstep(0.0, 0.18, ty);
      const topFlatHold = ty > 0.85 ? 0.38 : 1.0; // preserve broad readable top bench
      vx += n1 * w * noiseAmp * 0.48;
      vz += n2 * d * noiseAmp * 0.50;
      vy += (n1 * 0.5 + n2 * 0.5) * h * noiseAmp * 0.26 * baseHold * topFlatHold;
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
 * Sculpt a continuous, organically curved natural karst limestone arch vault span
 * (240 tris) curving smoothly from massive flaring canyon springers to a sturdy
 * natural stone crown beneath a walkable arched footpath.
 */
export function buildArchSpanVaultGeo(opts) {
  const {
    seed = 4401,
    x0 = -7.2,
    x1 = 7.2,
    depth = 4.25,
    segX = 14,
    segY = 2,
    segZ = 2,
    evalDeckY,
    crownThick = 1.60,
    midThick = 0.85,
    springerThick = 3.25,
    depthFlare = 0.26,
    noiseAmp = 0.11,
    bounds = null,
  } = opts;

  const spanW = x1 - x0;
  const cx = (x0 + x1) * 0.5;
  const halfSpan = spanW * 0.5;
  const baseGeo = new THREE.BoxGeometry(spanW, 1.0, depth, segX, segY, segZ);
  const pos = baseGeo.getAttribute('position');
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    const bx = pos.getX(i), by = pos.getY(i), bz = pos.getZ(i);
    const lx = cx + bx;
    const u = clamp(Math.abs(lx) / Math.max(0.1, halfSpan), 0, 1);
    const ty = clamp(by + 0.5, 0, 1); // 0 = arch underside, 1 = top beneath deck
    const uz = depth > 1e-4 ? bz / (depth * 0.5) : 0; // [-1, 1]

    const deckY = evalDeckY(lx);
    const topY = deckY - 0.08;
    const thick = crownThick + midThick * Math.pow(u, 1.7) + springerThick * Math.pow(u, 3.0);
    const botY = topY - thick;

    let wy = lerp(botY, topY, ty);
    let wz = bz * (1.0 + depthFlare * u * u + (1 - ty) * 0.09);
    let wx = lx;

    // Rugged natural rock fracture facets along outer canyon faces & underside vault
    const n1 = fbm3(lx * 0.42, wy * 0.45, wz * 0.55, seed + 17, 2);
    const n2 = fbm3(lx * 0.48 + 2.3, wy * 0.42, wz * 0.52 - 1.9, seed + 89, 2);
    const topGuard = ty > 0.92 ? 0.0 : 1.0; // never poke through walkable road deck
    wx += n1 * noiseAmp * 0.75 * (1 - u * 0.5);
    wz += n2 * noiseAmp * 1.45 * (Math.abs(uz) > 0.5 ? 1.0 : 0.45);
    wy += (n1 * 0.6 + n2 * 0.4) * noiseAmp * 1.35 * topGuard;

    // Slight natural arch intrados bevel at bottom outer edges for chunky organic silhouette
    if (ty < 0.15 && Math.abs(uz) > 0.65) {
      wy += 0.16;
      wz *= 0.94;
    }

    v.set(wx, wy, wz);
    clampBounds(v, bounds);
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  const geo = baseGeo.getIndex() ? baseGeo.toNonIndexed() : baseGeo;
  if (geo !== baseGeo) baseGeo.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpt a continuous, low, unbroken organic rugged limestone rim curb along one side
 * of a natural rock arch bridge (NO spaced castle battlements / merlon blocks!).
 */
export function buildArchRimCurbGeo(opts) {
  const {
    seed = 4451,
    x0 = -8.25,
    x1 = 8.25,
    zCenter = 1.72,
    zSign = 1,
    width = 0.66,
    segX = 16,
    evalDeckY,
    minAbove = 0.22,
    maxAbove = 0.36,
    depthBelow = 0.38,
    bounds = null,
  } = opts;

  const spanW = x1 - x0;
  const cx = (x0 + x1) * 0.5;
  const baseGeo = new THREE.BoxGeometry(spanW, 1.0, width, segX, 1, 1);
  const pos = baseGeo.getAttribute('position');
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    const bx = pos.getX(i), by = pos.getY(i), bz = pos.getZ(i);
    const lx = cx + bx;
    const isTop = by > 0;
    const isInner = (bz * zSign) < 0; // side facing walkable dirt footpath
    const deckY = evalDeckY(lx);

    // Smooth continuous natural rock rim undulation (0.22..0.36m above road deck)
    const wave = 0.5 + 0.5 * Math.sin(lx * 0.72 + seed * 0.41);
    const rough = 0.5 + 0.5 * noise3(lx * 0.52, 0.3, zSign * 1.4, seed + 31);
    const hAbove = lerp(minAbove, maxAbove, clamp(wave * 0.58 + rough * 0.42, 0, 1));

    // Gently slope inner rock edge down toward the dirt track so it merges seamlessly
    const edgeDrop = isTop && isInner ? 0.09 : (isTop ? 0.02 : 0);
    const wy = isTop ? (deckY + hAbove - edgeDrop) : (deckY - depthBelow);

    // Gentle organic width variation along the continuous rock lip
    const zWave = noise3(lx * 0.48 + 1.7, isTop ? 1.1 : -0.8, zSign * 2.1, seed + 73) * 0.055;
    const taperTop = isTop ? 0.84 : 1.06;
    const wz = zCenter + bz * taperTop + zWave;

    v.set(lx, wy, wz);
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
 * Ideal for chunky rubble piles and angular talus rocks.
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
    flatTop = 0.16,
    flatBottom = 0,
    frontShear = 0,
    taperTop = 0,
    noiseAmp = 0.08,
    noiseFreq = 1.45,
    strataAmp = 0.06,
    strataFreq = 4.6,
    fissureAmp = 0.035,
    fissureFreq = 3.0,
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
    planes.push({ nx: (rng() - 0.5) * 0.20, ny: (rng() - 0.5) * 0.12, nz: 1, d: 1 - frontShear, flat: 0.92 });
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
 * Legacy-compatible alias redirected to a wide battered blocky limestone slab.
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
    taperTopX: opts.taperX ?? 0.90,
    taperTopZ: opts.taperZ ?? 0.86,
    topSlopeX: opts.topSlopeX ?? 0.05,
    topSlopeZ: opts.topSlopeZ ?? -0.07,
    bounds: opts.bounds ?? null,
  });
}

/**
 * Multi-rock karst massif builder that bakes authentic weathered sunlit Pyrenean
 * warm-grey limestone strata, crisp flat-facet separation, subtle ochre iron streaks,
 * horizontal bedding seams, flush upward-only (ny > 0.72) alpine olive-turf tinting,
 * and bounded crevice AO (STRICTLY >= 0.76, ZERO black/charcoal, ZERO chalk-white!)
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
    this.turfBlend = opts.turfBlend ?? opts.moss ?? 0.55;
    this.turfMinY = opts.turfMinY ?? null;
    this.ochreAmt = opts.ochre ?? 0.18;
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
      turfMinY: opts.turfMinY ?? null,
      ochre: opts.ochre ?? this.ochreAmt,
      tint: opts.tint ?? 1.0,
    });
    return this;
  }

  archVault(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 677 + 23);
    const geo = buildArchSpanVaultGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    this.pieces.push({
      type: 'rock',
      geo,
      seed: pieceSeed,
      cx: ((opts.x0 ?? -7) + (opts.x1 ?? 7)) * 0.5,
      cy: -1.2,
      cz: 0,
      r: 3.5,
      turfBlend: opts.turfBlend ?? 0.0,
      turfMinY: opts.turfMinY ?? 99,
      ochre: opts.ochre ?? this.ochreAmt,
      tint: opts.tint ?? 1.0,
    });
    return this;
  }

  archCurb(opts) {
    const idx = this.pieces.length;
    const pieceSeed = opts.seed ?? (this.seed + idx * 719 + 37);
    const geo = buildArchRimCurbGeo({ bounds: this.bounds, ...opts, seed: pieceSeed });
    this.pieces.push({
      type: 'rock',
      geo,
      seed: pieceSeed,
      cx: ((opts.x0 ?? -8) + (opts.x1 ?? 8)) * 0.5,
      cy: 0.9,
      cz: opts.zCenter ?? 1.72,
      r: 1.0,
      turfBlend: opts.turfBlend ?? 0.14,
      turfMinY: opts.turfMinY ?? 0.25,
      ochre: opts.ochre ?? this.ochreAmt * 1.1,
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
      turfMinY: opts.turfMinY ?? null,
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
      turfMinY: opts.turfMinY ?? null,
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
    const defaultTurfFloorY = this.turfMinY !== null ? this.turfMinY : lerp(minY, maxY, 0.42);

    for (let pi = 0; pi < this.pieces.length; pi++) {
      const p = this.pieces[pi];
      const pa = p.geo.getAttribute('position');
      const na = p.geo.getAttribute('normal');
      const colors = new Uint8Array(pa.count * 4);
      const turfFloorY = p.turfMinY !== null ? p.turfMinY : defaultTurfFloorY;

      // Process per-triangle (non-indexed) so each chiseled limestone plane reads crisp & solid
      for (let t = 0; t < pa.count; t += 3) {
        const i0 = t, i1 = Math.min(t + 1, pa.count - 1), i2 = Math.min(t + 2, pa.count - 1);
        const fcx = (pa.getX(i0) + pa.getX(i1) + pa.getX(i2)) / 3;
        const fcy = (pa.getY(i0) + pa.getY(i1) + pa.getY(i2)) / 3;
        const fcz = (pa.getZ(i0) + pa.getZ(i1) + pa.getZ(i2)) / 3;
        const facetVar = fbm3(fcx * 0.48, fcy * 0.48, fcz * 0.48, p.seed + 311, 2);

        for (let k = 0; k < 3 && (t + k) < pa.count; k++) {
          const i = t + k;
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const nx = na.getX(i), ny = na.getY(i), nz = na.getZ(i);
          const fine = fbm3(x * 1.25, y * 1.25, z * 1.25, p.seed + 577, 2);
          const hNorm = clamp((y - minY) / ySpan, 0, 1);

          // Weathered sunlit Pyrenean warm-grey limestone faceted shading (target lum ~146-158)
          const sunDot = nx * 0.36 + ny * 0.62 + nz * 0.56;
          let col = mixRgb(this.baseRgb, this.hiRgb, smoothstep(-0.24, 0.64, sunDot * 0.85 + hNorm * 0.24 + facetVar * 0.16));
          col = mixRgb(this.loRgb, col, smoothstep(-0.96, 0.04, sunDot * 0.54 + ny * 0.44 + 0.34));

          // Crisp horizontal karst limestone bedding strata bands & fracture joint crevices
          const bandPhase = y * this.strataFreq + facetVar * 0.65;
          const band = 0.5 + 0.5 * Math.sin(bandPhase);
          const beddingGroove = 1 - smoothstep(0.0, 0.13, Math.abs(Math.sin(bandPhase * 0.5)));
          const vertCrack = 1 - smoothstep(0.0, 0.10, Math.abs(Math.sin(x * 1.45 + z * 0.85 + facetVar * 1.2)));
          col = mulRgb(col, 0.98 + band * 0.07);
          col = mixRgb(col, this.creviceRgb, clamp(beddingGroove * 0.19 + vertCrack * 0.09, 0, 0.26));

          // Warm iron-stained ochre limestone weathering streaks
          if (p.ochre > 0) {
            const oMask = smoothstep(0.10, 0.66, fine + (1 - band) * 0.28) * p.ochre;
            col = mixRgb(col, this.ochreRgb, clamp(oMask, 0, 0.24));
          }

          // Flush muted alpine olive-meadow turf STRICTLY on upward-facing (ny > 0.72) horizontal top benches
          if (p.turfBlend > 0 && ny > 0.72 && y >= turfFloorY) {
            const upW = smoothstep(0.72, 0.90, ny);
            const hW = smoothstep(turfFloorY, turfFloorY + Math.max(0.35, ySpan * 0.08), y);
            const patchW = smoothstep(-0.48, 0.28, facetVar * 0.7 + fine * 0.3 + 0.28);
            const tMask = clamp(upW * hW * patchW * p.turfBlend, 0, 0.80);
            const turfShade = mixRgb(this.turfRgb, this.turfHiRgb, smoothstep(-0.2, 0.5, facetVar + fine * 0.4));
            col = mixRgb(col, turfShade, tMask);
          }

          // Bounded crevice AO: STRICTLY >= 0.78 (rich 3D stone depth, NEVER charcoal-black!)
          let ao = lerp(0.93, 1.04, hNorm);
          let maxDip = 0;
          for (let oi = 0; oi < this.pieces.length; oi++) {
            if (oi === pi) continue;
            const op = this.pieces[oi];
            const distXZ = Math.hypot(x - op.cx, z - op.cz);
            const dy = Math.abs(y - op.cy);
            if (distXZ < op.r * 1.15 && dy < op.r * 1.35) {
              const prox = 1 - smoothstep(op.r * 0.32, op.r * 1.15, distXZ);
              if (prox > maxDip) maxDip = prox;
            }
          }
          ao = clamp(ao * (1 - maxDip * 0.11), 0.78, 1.05);

          // Crisp facet-to-facet limestone plane variation
          const facetTint = 0.99 + facetVar * 0.055 + fine * 0.025;
          col = mulRgb(col, ao * p.tint * facetTint);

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
