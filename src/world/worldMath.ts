import type { WorldZoneData } from '../core/types';

export const WORLD_W = 960, WORLD_D = 960, WATER_LEVEL = 0.08, CANONICAL_WORLD_SEED = 1310, DEFAULT_WORLD_SEED = 1310;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x: number, z: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smoothstep(e0: number, e1: number, x: number): number { const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1); return t * t * (3 - 2 * t); }
export function valueNoise2(x: number, z: number, seed: number): number {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi, seed), hash2(xi + 1, zi, seed), u), lerp(hash2(xi, zi + 1, seed), hash2(xi + 1, zi + 1, seed), u), v);
}
export function fbm2(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) { sum += valueNoise2(x * freq, z * freq, seed + i * 1013) * amp; norm += amp; amp *= 0.5; freq *= 2.02; }
  return sum / norm;
}
export function ridged2(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) { const r = 1 - Math.abs(valueNoise2(x * freq, z * freq, seed + i * 2029) * 2 - 1); sum += r * r * amp; norm += amp; amp *= 0.5; freq *= 2.05; }
  return sum / norm;
}

export interface RiverSample { x: number; z: number; w: number; y: number; tx: number; tz: number; nx: number; nz: number; riverId: 'main' | 'trib' | 'canal'; }
export interface WaterfallDrop { x: number; z: number; yaw: number; yTop: number; yBot: number; w: number; }
export interface RiverSystem {
  main: RiverSample[]; trib: RiverSample[]; canal: RiverSample[]; all: RiverSample[]; confluence: [number, number];
  waterDistGrid: Float32Array; waterYGrid: Float32Array; waterfallDrops: WaterfallDrop[];
  waterDist(x: number, z: number): number;
  waterHeightAt(x: number, z: number): number;
  nearestSample(x: number, z: number, riverId?: 'main' | 'trib' | 'canal'): { sample: RiverSample; dist: number; signedDist: number };
}

function sampleCatmullRom(pts: Array<[number, number, number, number?]>, stepsPerSeg: number, riverId: 'main' | 'trib' | 'canal', seed: number): RiverSample[] {
  const out: RiverSample[] = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg, t2 = t * t, t3 = t2 * t;
      const cr = (v0: number, v1: number, v2: number, v3: number) => 0.5 * (2 * v1 + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3);
      const bx = cr(p0[0], p1[0], p2[0], p3[0]), bz = cr(p0[1], p1[1], p2[1], p3[1]);
      const y1 = p1[3] ?? WATER_LEVEL, y2 = p2[3] ?? WATER_LEVEL;
      const wy = lerp(y1, y2, smoothstep(0.40, 0.60, t));
      out.push({ x: bx, z: bz, w: Math.max(1.8, cr(p0[2], p1[2], p2[2], p3[2])), y: wy, tx: 1, tz: 0, nx: 0, nz: 1, riverId });
    }
  }
  const last = pts[n - 1];
  out.push({ x: last[0], z: last[1], w: last[2], y: last[3] ?? WATER_LEVEL, tx: 1, tz: 0, nx: 0, nz: 1, riverId });
  // Add gentle organic FBM river meander away from endpoints & confluence (skip meander on engineered Valfoix city canal)
  if (riverId !== 'canal') {
    for (let i = 6; i < out.length - 6; i++) {
      const a = out[i - 3], b = out[i + 3], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len, nz = dx / len, env = smoothstep(4, 24, i) * smoothstep(4, 24, out.length - 1 - i);
      const m = (fbm2(out[i].x * 0.018, out[i].z * 0.018, seed + (riverId === 'main' ? 701 : 907), 3) - 0.5) * (riverId === 'main' ? 14.0 : 10.5) * env;
      out[i].x += nx * m; out[i].z += nz * m;
    }
  }
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 2)], b = out[Math.min(out.length - 1, i + 2)], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    out[i].tx = dx / len; out[i].tz = dz / len; out[i].nx = -out[i].tz; out[i].nz = out[i].tx;
  }
  return out;
}

let cachedRiverKey = '';
let cachedRiverSys: RiverSystem | null = null;
export function buildRiverSystem(seed: number, W = WORLD_W, D = WORLD_D): RiverSystem {
  const cacheKey = `${seed}:${W}:${D}`;
  if (cachedRiverKey === cacheKey && cachedRiverSys) return cachedRiverSys;
  const rng = mulberry32(seed ^ 0x51a9c3), j = (amp: number) => (rng() * 2 - 1) * amp;
  const sx = W / 960, sz = D / 960, sw = Math.max(0.75, Math.min(1.45, Math.sqrt(sx * sz)));
  const pt = (x: number, z: number, w: number, y = WATER_LEVEL): [number, number, number, number] => [x * sx, z * sz, w * sw, y];
  // Main river (Ariège): flows north-northwest from Ax-les-Thermes peninsula through Pine Crossroads & Wheat Farms past Valfoix
  const main = sampleCatmullRom([
    pt(492 + j(8), 968, 4.6), pt(444, 836, 4.8), pt(418, 796, 4.8), pt(382 + j(8), 690 + j(8), 4.9),
    pt(318 + j(8), 545 + j(8), 5.0), pt(222 + j(8), 430 + j(8), 5.2), pt(168 + j(6), 315 + j(6), 5.3),
    pt(146, 224, 5.3), pt(124, 110, 5.1), pt(96 + j(8), -12, 4.9),
  ], 72, 'main', seed);
  const conf = main[Math.min(main.length - 1, Math.max(12, Math.round(main.length * (0.41 + rng() * 0.05))))];
  // Tributary (Hers-Vif / Lasset): cuts deep straight canyon through Gorges de la Frau (x~656, z=215..365), plunges down 2-tier waterfalls at River Shrine (x~592, z=426..456), joins Ariège
  const trib = sampleCatmullRom([
    pt(732, 64, 3.0, 15.5),
    pt(668, 178, 3.2, 11.2),
    pt(656, 266, 3.5, 8.8),
    pt(654, 342, 3.6, 8.4),
    pt(608, 412, 3.9, 8.2),
    pt(595, 432, 4.5, 4.4),
    pt(585, 454, 6.2, WATER_LEVEL),
    pt(486, 502, 4.0, WATER_LEVEL),
    [conf.x + 26 * sx, conf.z - 16 * sz, 4.1 * sw, WATER_LEVEL],
    [conf.x, conf.z, 4.3 * sw, WATER_LEVEL],
  ], 72, 'trib', seed);
  // Engineered medieval Valfoix Eastern Canal: branches from Ariège north of Valfoix, drops through North Watergate weir -> Inner Canal Bridge -> South Watergate rapids (x=237, z=198..234)
  const canal = sampleCatmullRom([
    pt(132, 138, 2.8, WATER_LEVEL),
    pt(198, 152, 2.7, 0.9),
    pt(237, 182, 2.6, 1.3),
    pt(237, 200, 2.6, 1.25),
    pt(237, 210, 2.7, 0.55),
    pt(237, 224, 2.7, 0.52),
    pt(237, 236, 2.8, WATER_LEVEL),
    pt(237, 256, 2.8, WATER_LEVEL),
    pt(214, 282, 2.8, WATER_LEVEL),
    pt(166, 304, 2.9, WATER_LEVEL),
  ], 36, 'canal', seed);
  const all = [...main, ...trib, ...canal], waterDistGrid = new Float32Array(W * D).fill(1e5), waterYGrid = new Float32Array(W * D).fill(WATER_LEVEL);
  const waterfallDrops: WaterfallDrop[] = [];
  // Stamp EXACT point-to-segment capsule distance (100% continuous channel, zero beaded puddles!)
  const BAND = Math.ceil(24 * sw);
  const stampChain = (chain: RiverSample[]) => {
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i], b = chain[i + 1], abx = b.x - a.x, abz = b.z - a.z, ab2 = abx * abx + abz * abz || 1e-6;
      const maxW = Math.max(a.w, b.w), r = BAND + Math.ceil(maxW);
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)), x1 = Math.min(W - 1, Math.ceil(Math.max(a.x, b.x) + r));
      const z0 = Math.max(0, Math.floor(Math.min(a.z, b.z) - r)), z1 = Math.min(D - 1, Math.ceil(Math.max(a.z, b.z) + r));
      for (let z = z0; z <= z1; z++) {
        const row = z * W;
        for (let x = x0; x <= x1; x++) {
          const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / ab2, 0, 1);
          const cx = a.x + abx * t, cz = a.z + abz * t;
          const d = Math.hypot(x - cx, z - cz) - lerp(a.w, b.w, t);
          if (d < waterDistGrid[row + x]) { waterDistGrid[row + x] = d; waterYGrid[row + x] = lerp(a.y, b.y, t); }
        }
      }
    }
    // Detect waterfall drops along chain where water elevation falls sharply over a cliff ledge
    let i = 0;
    while (i < chain.length - 16) {
      const a = chain[i], b = chain[Math.min(chain.length - 1, i + 18)];
      if (a.y - b.y >= 1.05) {
        const mid = chain[Math.min(chain.length - 1, i + 9)];
        waterfallDrops.push({ x: mid.x, z: mid.z, yaw: Math.atan2(mid.tx, mid.tz), yTop: a.y, yBot: b.y, w: mid.w * 2.15 });
        i += 26;
      } else i++;
    }
  };
  stampChain(main); stampChain(trib); stampChain(canal);
  for (let z = 0; z < D; z++) {
    const row = z * W;
    for (let x = 0; x < W; x++) {
      let d = waterDistGrid[row + x];
      if (d <= 16) continue;
      if (x > 0) d = Math.min(d, waterDistGrid[row + x - 1] + 1);
      if (z > 0) { d = Math.min(d, waterDistGrid[row - W + x] + 1); if (x > 0) d = Math.min(d, waterDistGrid[row - W + x - 1] + 1.4142); if (x < W - 1) d = Math.min(d, waterDistGrid[row - W + x + 1] + 1.4142); }
      waterDistGrid[row + x] = d;
    }
  }
  for (let z = D - 1; z >= 0; z--) {
    const row = z * W;
    for (let x = W - 1; x >= 0; x--) {
      let d = waterDistGrid[row + x];
      if (d <= 16) continue;
      if (x < W - 1) d = Math.min(d, waterDistGrid[row + x + 1] + 1);
      if (z < D - 1) { d = Math.min(d, waterDistGrid[row + W + x] + 1); if (x < W - 1) d = Math.min(d, waterDistGrid[row + W + x + 1] + 1.4142); if (x > 0) d = Math.min(d, waterDistGrid[row + W + x - 1] + 1.4142); }
      waterDistGrid[row + x] = d;
    }
  }
  const GCELL = 32, gw = Math.ceil(W / GCELL) + 1, gd = Math.ceil(D / GCELL) + 1;
  const gridAll: RiverSample[][] = Array.from({ length: gw * gd }, () => []);
  for (const s of all) {
    const gx = clamp(Math.floor(s.x / GCELL), 0, gw - 1), gz = clamp(Math.floor(s.z / GCELL), 0, gd - 1);
    gridAll[gz * gw + gx].push(s);
  }
  cachedRiverKey = cacheKey;
  return (cachedRiverSys = {
    main, trib, canal, all, confluence: [conf.x, conf.z], waterDistGrid, waterYGrid, waterfallDrops,
    waterDist: (x, z) => sampleHeightBilinear(waterDistGrid, W, D, x, z),
    waterHeightAt: (x, z) => sampleHeightBilinear(waterYGrid, W, D, x, z),
    nearestSample(x, z, riverId) {
      let best: RiverSample | null = null, bestD = 1e9;
      if (!riverId) {
        const gx0 = clamp(Math.floor(x / GCELL), 0, gw - 1), gz0 = clamp(Math.floor(z / GCELL), 0, gd - 1);
        for (let r = 0; r <= 2 && !best; r++) {
          for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
            const cx = gx0 + dx, cz = gz0 + dz; if (cx < 0 || cz < 0 || cx >= gw || cz >= gd) continue;
            const list = gridAll[cz * gw + cx];
            for (let i = 0; i < list.length; i++) { const d = Math.hypot(x - list[i].x, z - list[i].z); if (d < bestD) { bestD = d; best = list[i]; } }
          }
        }
      }
      if (!best) {
        const list = riverId === 'main' ? main : riverId === 'trib' ? trib : riverId === 'canal' ? canal : all;
        best = list[0];
        for (let i = 0; i < list.length; i++) { const d = Math.hypot(x - list[i].x, z - list[i].z); if (d < bestD) { bestD = d; best = list[i]; } }
      }
      return { sample: best, dist: bestD, signedDist: bestD - best.w };
    },
  });
}

export function sampleHeightBilinear(grid: Float32Array, W: number, D: number, x: number, z: number): number {
  const cx = clamp(x, 0, W - 1.001), cz = clamp(z, 0, D - 1.001), x0 = Math.floor(cx), z0 = Math.floor(cz), fx = cx - x0, fz = cz - z0, r0 = z0 * W + x0, r1 = r0 + W;
  return (grid[r0] * (1 - fx) + grid[r0 + 1] * fx) * (1 - fz) + (grid[r1] * (1 - fx) + grid[r1 + 1] * fx) * fz;
}

function base64ToBytes(b64: string): Uint8Array {
  const gBuf = (globalThis as { Buffer?: { from(s: string, enc: string): Uint8Array } }).Buffer;
  if (gBuf) { const b = gBuf.from(b64, 'base64'); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength); }
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function ensureZoneTerrainUnpacked(zone: WorldZoneData): void {
  if ((zone.height?.length ?? 0) >= zone.width * zone.depth && (zone.tileType?.length ?? 0) >= zone.width * zone.depth) return;
  if (!zone.packedTerrain) return;
  const bytes = base64ToBytes(zone.packedTerrain), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const W = dv.getUint16(4, true), D = dv.getUint16(6, true), rleLen = dv.getUint32(8, true), N = W * D;
  const tileType = new Uint8Array(N), height = new Float32Array(N);
  let tp = 0;
  for (let i = 12, end = 12 + rleLen; i + 1 < end && tp < N; i += 2) {
    const run = bytes[i], v = bytes[i + 1];
    tileType.fill(v, tp, Math.min(N, tp + run)); tp += run;
  }
  let hp = 12 + rleLen, prevQ = 0;
  for (let i = 0; i < N && hp < bytes.length; i++) {
    const b = bytes[hp++];
    let q: number;
    if (b === 0x80) {
      const raw = bytes[hp] | (bytes[hp + 1] << 8); hp += 2;
      q = raw >= 0x8000 ? raw - 0x10000 : raw;
    } else {
      const d = b >= 128 ? b - 256 : b;
      q = prevQ + d;
    }
    prevQ = q; height[i] = q * 0.01;
  }
  zone.height = height as unknown as number[];
  zone.tileType = tileType as unknown as number[];
}
