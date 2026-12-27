import fs from 'node:fs';
import path from 'node:path';

const BACKUP_PATH =
  'C:\\Users\\sicky\\.gemini\\antigravity\\brain\\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\\scratch\\world_data_backup_192.json';
const WORLD_PATH = 'D:\\Montaillou\\world\\world_data.json';
const PUBLIC_WORLD_PATH = 'D:\\Montaillou\\public\\world\\world_data.json';
const MODELS_DIR = 'D:\\Montaillou\\models';
const PREVIEW_PPM =
  'C:\\Users\\sicky\\.gemini\\antigravity\\brain\\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd\\scratch\\option_c_topdown_preview.ppm';

const W = 240;
const D = 240;
const WATER_LEVEL = 0.08;

// ---------------------------------------------------------------------------
// 1. Deterministic Noise & Spline Helpers
// ---------------------------------------------------------------------------
function hash2(x, z) {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function valueNoise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

function fbm(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

function sampleCatmullRom(pts, samplesPerSeg = 20) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const z =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      const w = p1[2] !== undefined && p2[2] !== undefined ? p1[2] + (p2[2] - p1[2]) * t : 2.5;
      out.push([x, z, w]);
    }
  }
  const last = pts[pts.length - 1];
  out.push([last[0], last[1], last[2] ?? 2.5]);
  return out;
}

function distToPolyline(px, pz, poly) {
  let bestD = Infinity;
  let bestW = 2.5;
  let bestT = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const ax = poly[i][0], az = poly[i][1];
    const bx = poly[i + 1][0], bz = poly[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1e-6;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
    const cx = ax + dx * t;
    const cz = az + dz * t;
    const d = Math.hypot(px - cx, pz - cz);
    if (d < bestD) {
      bestD = d;
      bestW = poly[i][2] + (poly[i + 1][2] - poly[i][2]) * t;
      bestT = (i + t) / (poly.length - 1);
    }
  }
  return { d: bestD, w: bestW, t: bestT };
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1e-6;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// ---------------------------------------------------------------------------
// 2. Option C: Twin-Ridge Frontier Region Transforms (Exact Integer Deltas!)
// ---------------------------------------------------------------------------
const REGION_TF = {
  montaillou:        { dx: +86, dz:  +7, dy: +1.4, oldBox: [72, 18, 120, 60],  oldCam: [96, 47],      newSpawn: [182, 58] },
  hamlet_switchback: { dx: +72, dz: +12, dy: +1.2, oldBox: [80, 60, 108, 76],  oldCam: [94, 68],      newSpawn: [167, 84] },
  shepherd_passes:   { dx: +40, dz: +10, dy: +2.4, oldBox: [16, 20,  58, 44],  oldCam: [32, 32],      newSpawn: [74, 44]  },
  river_shrine:      { dx:  +5, dz:  +5, dy:  0.0, oldBox: [16, 77,  52, 99],  oldCam: [31, 89],      newSpawn: [36, 97]  },
  pine_crossroads:   { dx: +25, dz: +25, dy: +0.6, oldBox: [77, 76, 134, 99],  oldCam: [95, 89],      newSpawn: [121, 121]},
  wheat_farms:       { dx:  +6, dz:  +2, dy:  0.0, oldBox: [14, 130, 63, 169], oldCam: [43.5, 143.5], newSpawn: [40, 156] },
  valfoix:           { dx: -22, dz: +52, dy:  0.0, oldBox: [66, 128, 126, 170],oldCam: [96, 145],     newSpawn: [74, 204] },
  silver_mines:      { dx: -14, dz: +40, dy: +1.2, oldBox: [143, 145, 172, 168],oldCam:[160, 156],    newSpawn: [138, 192]},
  sunken_abbey:      { dx: +30, dz: +48, dy:  0.0, oldBox: [154, 80, 176, 104],oldCam: [161.2, 97.2], newSpawn: [188, 144]},
  watchtower_ridge:  { dx: +42, dz: +168,dy: +1.2, oldBox: [149, 21, 176, 45], oldCam: [163, 32],     newSpawn: [198, 210]},
};

// ---------------------------------------------------------------------------
// 3. Spline Waterways & Curved Roads (Zero Straight Grid Lines!)
// ---------------------------------------------------------------------------
// Main Pyrenean River (NE snowmelt -> central diagonal valley -> wraps north & west of Valfoix -> SW exit)
const MAIN_RIVER_CTRL = [
  [134,   2, 2.6],
  [133,  24, 2.7],
  [130,  46, 2.8], // High Pass Snowmelt Bridge
  [124,  70, 3.0],
  [112,  94, 3.3],
  [100, 116, 3.5], // Crossroads River Arch Bridge (right west of Whispering Pine Crossroads!)
  [ 92, 138, 3.8],
  [ 84, 158, 4.1],
  [ 74, 172, 4.2], // Valfoix Grand River Bridge (straight north of Valfoix North Gate at 74,184!)
  [ 54, 174, 4.4], // River Confluence with Western Cascade Tributary!
  [ 38, 184, 4.6],
  [ 32, 206, 4.8],
  [ 26, 238, 5.2],
];
const MAIN_RIVER = sampleCatmullRom(MAIN_RIVER_CTRL, 22);

// Western Cascade Tributary (NW cliff waterfall -> Weeping River Shrine -> gentle meander -> Wheat Farms Watermill -> Confluence!)
const WEST_TRIB_CTRL = [
  [44.0,  64, 2.3], // NW cliff waterfall top
  [44.0,  76, 2.5], // Cascade plunge pool
  [43.8,  95, 2.8], // Weeping Ford Arched Bridge
  [47.5, 111, 2.6], // Natural eastward meander bend
  [41.0, 127, 2.6], // Natural westward meander bend
  [43.8, 143.6, 2.5], // Millstream Stone Footbridge
  [43.8, 148.2, 2.5], // Watermill Stone Weir & Wheel
  [46.5, 161, 2.8],
  [54.0, 174, 3.4], // Smooth merge into Main Pyrenean River!
];
const WEST_TRIB = sampleCatmullRom(WEST_TRIB_CTRL, 20);

// Eastern Frontier Dry Mountain Gorge (rocky ravine spanned by Abbey Gorge Bridge & Watchtower Gorge Bridge)
const EAST_GORGE_CTRL = [
  [165, 108, 2.4],
  [171, 126, 2.7],
  [177, 140, 3.0], // Abbey Gorge Arch Bridge
  [185, 158, 3.0],
  [196, 174, 3.4], // Watchtower Gorge Stone Bridge
  [214, 178, 3.2],
  [236, 182, 3.4],
];
const EAST_GORGE = sampleCatmullRom(EAST_GORGE_CTRL, 18);

// Organic Curved Road Network (NO straight grid highways!)
const ROADS = [
  // 1. Main High Valley Road: Montaillou -> Hamlet Switchback -> Crossroads -> Bridge -> Valfoix North Gate
  {
    tile: 4,
    pts: sampleCatmullRom([
      [182,  62, 2.8],
      [176,  71, 2.6],
      [166,  80, 2.8], // Hamlet Switchback
      [152,  92, 2.6],
      [137, 105, 2.6],
      [120, 114, 3.0], // Whispering Pine Crossroads
      [108, 115, 2.6],
      [100, 116, 2.6], // Crossroads River Arch Bridge
      [ 89, 126, 2.6],
      [ 83, 144, 2.6],
      [ 77, 160, 2.6],
      [ 74, 172, 2.8], // Valfoix Grand River Bridge
      [ 74, 184, 3.0], // Valfoix North Gate
    ], 18),
  },
  // 2. High Mountain Pass Trail: Montaillou West -> Snowmelt Bridge -> High Shepherd Passes -> Weeping River Shrine
  {
    tile: 5,
    pts: sampleCatmullRom([
      [161,  55, 2.2],
      [146,  49, 2.2],
      [130,  46, 2.4], // High Pass Snowmelt Bridge
      [112,  44, 2.3],
      [ 92,  44, 2.3],
      [ 72,  44, 2.5], // High Shepherd Passes
      [ 56,  54, 2.2],
      [ 52,  72, 2.2],
      [ 52,  88, 2.3],
      [ 49,  95, 2.4], // Weeping River Shrine east bank (Ferryman)
    ], 18),
  },
  // 3. Millstream Farmland Lane: River Shrine -> Golden Wheat Farms -> Crossroads & Valfoix junction
  {
    tile: 5,
    pts: sampleCatmullRom([
      [ 51,  96, 2.3],
      [ 55, 114, 2.3],
      [ 56, 132, 2.4],
      [ 52, 144, 2.5], // Golden Wheat Farms east
      [ 64, 146, 2.3],
      [ 76, 146, 2.3],
      [ 83, 144, 2.4], // Joins Valley Road north of Valfoix!
    ], 16),
  },
  // 4. Southern Quarry Road: Valfoix East & South -> Old Roman Silver Mines
  {
    tile: 5,
    pts: sampleCatmullRom([
      [ 74, 219, 2.6], // Valfoix South Gate
      [ 92, 214, 2.5],
      [104, 200, 2.5], // Valfoix East Suburb
      [118, 196, 2.5],
      [136, 194, 2.6], // Old Roman Silver Mines approach
    ], 16),
  },
  // 5. Central Woodland Trail: Silver Mines -> north through forest -> Whispering Pine Crossroads
  {
    tile: 5,
    pts: sampleCatmullRom([
      [136, 190, 2.2],
      [132, 168, 2.2],
      [129, 144, 2.2],
      [124, 122, 2.4], // Whispering Pine Crossroads south
    ], 16),
  },
  // 6. Shadowed Frontier Road: Crossroads -> Abbey Gorge Bridge -> Sunken Abbey -> Watchtower Gorge Bridge -> Watchtower Ridge
  {
    tile: 5,
    pts: sampleCatmullRom([
      [128, 115, 2.3],
      [146, 118, 2.3],
      [162, 130, 2.4],
      [177, 140, 2.5], // Abbey Gorge Arch Bridge
      [188, 145, 2.6], // Sunken Abbey
      [192, 158, 2.4],
      [196, 174, 2.5], // Watchtower Gorge Stone Bridge
      [196, 190, 2.4],
      [197, 206, 2.4], // Watchtower Ridge natural arch approach
      [204, 202, 2.5], // Watchtower Ridge summit
    ], 18),
  },
  // 7. Southern Cliff Smugglers' Path: Silver Mines -> South Crags -> Watchtower Ridge
  {
    tile: 5,
    pts: sampleCatmullRom([
      [146, 204, 2.1],
      [166, 213, 2.1],
      [184, 214, 2.2],
      [197, 208, 2.2],
    ], 16),
  },
  // 8. Secret Mountain Goat Track from Crossroads West Bridge up toward River Shrine
  {
    tile: 5,
    pts: sampleCatmullRom([
      [ 92, 118, 2.0],
      [ 76, 108, 2.0],
      [ 60, 100, 2.1],
      [ 51,  96, 2.2],
    ], 16),
  },
];

// ---------------------------------------------------------------------------
// 4. Load Pristine 192x192 Snapshot & GLB Bounds
// ---------------------------------------------------------------------------
console.log('Loading pristine 192x192 backup...');
const srcWorld = JSON.parse(fs.readFileSync(BACKUP_PATH, 'utf8'));
const srcOw = srcWorld.zones.overworld;
const SW = srcOw.width;
const SD = srcOw.depth;

function readGlbBounds(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const accessors = json.accessors || [];
  const meshes = json.meshes || [];
  const nodes = json.nodes || [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const parentOf = new Array(nodes.length).fill(-1);
  nodes.forEach((n, idx) => {
    if (n.children) for (const c of n.children) parentOf[c] = idx;
  });
  function nodeTransform(idx) {
    const chain = [];
    let cur = idx;
    while (cur >= 0) { chain.push(nodes[cur]); cur = parentOf[cur]; }
    chain.reverse();
    let tx = 0, ty = 0, tz = 0, sx = 1, sy = 1, sz = 1;
    for (const n of chain) {
      if (n.matrix && n.matrix.length === 16) {
        tx += n.matrix[12] * sx; ty += n.matrix[13] * sy; tz += n.matrix[14] * sz;
        sx *= Math.hypot(n.matrix[0], n.matrix[1], n.matrix[2]) || 1;
        sy *= Math.hypot(n.matrix[4], n.matrix[5], n.matrix[6]) || 1;
        sz *= Math.hypot(n.matrix[8], n.matrix[9], n.matrix[10]) || 1;
      } else {
        if (n.translation) { tx += n.translation[0] * sx; ty += n.translation[1] * sy; tz += n.translation[2] * sz; }
        if (n.scale) { sx *= n.scale[0]; sy *= n.scale[1]; sz *= n.scale[2]; }
      }
    }
    return { tx, ty, tz, sx, sy, sz };
  }
  let found = false;
  nodes.forEach((n, idx) => {
    if (n.mesh === undefined) return;
    const mesh = meshes[n.mesh];
    if (!mesh) return;
    const tf = nodeTransform(idx);
    for (const prim of mesh.primitives || []) {
      const acc = accessors[prim.attributes?.POSITION];
      if (!acc?.min || !acc?.max) continue;
      const x0 = acc.min[0] * tf.sx + tf.tx, x1 = acc.max[0] * tf.sx + tf.tx;
      const y0 = acc.min[1] * tf.sy + tf.ty, y1 = acc.max[1] * tf.sy + tf.ty;
      const z0 = acc.min[2] * tf.sz + tf.tz, z1 = acc.max[2] * tf.sz + tf.tz;
      minX = Math.min(minX, x0, x1); maxX = Math.max(maxX, x0, x1);
      minY = Math.min(minY, y0, y1); maxY = Math.max(maxY, y0, y1);
      minZ = Math.min(minZ, z0, z1); maxZ = Math.max(maxZ, z0, z1);
      found = true;
    }
  });
  return found ? { minX, maxX, minY, maxY, minZ, maxZ } : { minX: -0.5, maxX: 0.5, minY: 0, maxY: 1, minZ: -0.5, maxZ: 0.5 };
}

const boundsMap = new Map();
for (const f of fs.readdirSync(MODELS_DIR)) {
  if (f.endsWith('.glb')) boundsMap.set(f.replace(/\.glb$/, ''), readGlbBounds(path.join(MODELS_DIR, f)));
}
console.log(`Loaded ${boundsMap.size} GLB bounds.`);

// ---------------------------------------------------------------------------
// 5. Sculpt 240x240 Option C Twin-Ridge Frontier Heightfield & Biomes
// ---------------------------------------------------------------------------
console.log('Sculpting 240x240 Option C Twin-Ridge Frontier macro terrain...');
const height = new Float32Array(W * D);
const tileType = new Uint8Array(W * D);
const stampMask = new Float32Array(W * D); // 1 inside core handcrafted region

for (let z = 0; z < D; z++) {
  for (let x = 0; x < W; x++) {
    const idx = z * W + x;
    const n1 = fbm(x * 0.022 + 3.1, z * 0.022 + 1.7, 4);
    const n2 = fbm(x * 0.065 + 11.4, z * 0.065 + 7.2, 3);
    const nDetail = (n1 - 0.5) * 3.8 + (n2 - 0.5) * 1.1;

    // 1. Base diagonal valley slope (high NE -> lush low SW floodplain)
    // Valley axis runs diagonally from (170, 50) down to (65, 200)
    const valleyGrad = smoothstep(215, 30, z) * 4.2 + smoothstep(35, 215, x) * 2.4;
    let h = 1.15 + valleyGrad + nDetail * 0.65;

    // 2. RIDGE #1: Sweeping Snow-Capped Northern & Northwest Pyrenean Mountain Wall
    // Northern wall z < 36, especially dramatic behind Shepherd Passes & Montaillou
    const northWall = smoothstep(36, 4, z) * (15.5 + n1 * 7.5);
    // NW snow massif around Shepherd Passes (x < 120, z < 65)
    const dNwMassif = distToSegment(x, z, 12, 82, 108, 18);
    const nwRidge = smoothstep(38, 6, dNwMassif) * (9.5 + n1 * 5.0);
    // Dramatic cliff shelf just north of Weeping River Shrine (for waterfall plunge!)
    const dWaterfallCliff = distToSegment(x, z, 18, 62, 54, 62);
    const waterfallCliff = smoothstep(18, 4, dWaterfallCliff) * (7.2 + n2 * 2.0);
    // Far west rim (keeps west horizon framed by foothills)
    const westRim = smoothstep(18, 2, x) * (8.5 + n1 * 4.5);

    // 3. RIDGE #2: Diagonal Dark-Fantasy Frontier Escarpment (separating valley from Abbey/Mines/Watchtower)
    const dRidge2 = distToSegment(x, z, 118, 232, 224, 96);
    const ridge2 = smoothstep(36, 8, dRidge2) * (6.2 + n1 * 4.8);

    // Dramatic dark crag massif behind Silver Mines & rising toward far-SE Watchtower Ridge peak!
    const dSePeak = Math.hypot((x - 216) * 0.9, (z - 214) * 0.9);
    const seMassif = smoothstep(52, 12, dSePeak) * (10.5 + n1 * 5.5);

    // Sheer shadowed eastern cliffs behind Sunken Abbey & NE behind Montaillou
    const eastRim = smoothstep(218, 237, x) * (10.5 + n1 * 5.0);
    const southRim = smoothstep(224, 238, z) * (7.5 + n1 * 3.5) * smoothstep(42, 70, x); // leave SW river exit open!

    h += northWall + nwRidge + waterfallCliff + westRim + ridge2 + seMassif + eastRim + southRim;

    // Gentle valley carving along the central diagonal river-dale so Valfoix & Wheat Farms sit low & lush
    const dMainVal = distToPolyline(x, z, MAIN_RIVER).d;
    const valleyFloorPull = smoothstep(34, 8, dMainVal) * smoothstep(38, 110, z);
    const targetFloor = 1.05 + smoothstep(180, 65, z) * 2.1 + (n2 - 0.5) * 0.55;
    h = h * (1 - valleyFloorPull * 0.68) + targetFloor * (valleyFloorPull * 0.68);

    // Keep SW alluvial basin (Wheat Farms + Valfoix) gently undulating and sunny
    const dSwBasin = Math.hypot((x - 62) * 0.85, (z - 178) * 0.78);
    const swFlatten = smoothstep(54, 20, dSwBasin);
    h = h * (1 - swFlatten * 0.65) + (1.15 + (n2 - 0.5) * 0.4) * (swFlatten * 0.65);

    height[idx] = Math.max(0.5, h);

    // Base natural biome tileType
    if (height[idx] >= 16.5) tileType[idx] = 15; // Snow peaks
    else if (height[idx] >= 11.2 && n2 > 0.45) tileType[idx] = 7; // Alpine limestone crag
    else if (x > 165 && z > 125 && n1 > 0.42) tileType[idx] = 2; // Shadowed eastern frontier forest
    else if (n1 > 0.53) tileType[idx] = 2; // Pine woodland floor
    else if (n2 > 0.52) tileType[idx] = 1; // Sunlit alpine meadow
    else tileType[idx] = 0; // Pyrenean grass
  }
}

// ---------------------------------------------------------------------------
// 6. Stamp Exact Handcrafted Region Terraces & Structural TileTypes (Organic Blended!)
// ---------------------------------------------------------------------------
console.log('Stamping all 10 handcrafted region heightfields & plazas with organic edges...');
// Tighter road-tile stamp bounds so old straight N-S/E-W highway stubs NEVER leak outside villages!
const TIGHT_ROAD_BOX = {
  montaillou:        [74, 22, 118, 59],
  hamlet_switchback: [84, 63, 104, 73],
  shepherd_passes:   [20, 24,  54, 41],
  river_shrine:      [18, 79,  50, 96],
  pine_crossroads:   [80, 79, 112, 96],
  wheat_farms:       [16, 132, 58, 166],
  valfoix:           [72, 130, 120, 168],
  silver_mines:      [145, 148, 170, 165],
  sunken_abbey:      [155, 84, 174, 102],
  watchtower_ridge:  [151, 23, 174, 43],
};

for (const [regId, tf] of Object.entries(REGION_TF)) {
  const [x0, z0, x1, z1] = tf.oldBox;
  const [rx0, rz0, rx1, rz1] = TIGHT_ROAD_BOX[regId];
  const pad = 9;
  for (let oz = z0 - pad; oz <= z1 + pad; oz++) {
    for (let ox = x0 - pad; ox <= x1 + pad; ox++) {
      if (ox < 0 || oz < 0 || ox >= SW || oz >= SD) continue;
      const nx = ox + tf.dx;
      const nz = oz + tf.dz;
      if (nx < 1 || nz < 1 || nx >= W - 1 || nz >= D - 1) continue;

      const dxOut = Math.max(0, x0 - ox, ox - x1);
      const dzOut = Math.max(0, z0 - oz, oz - z1);
      const rawDist = Math.hypot(dxOut, dzOut);
      // Organic noise-perturbed feathering at region borders so ZERO boxy rectangular seams appear!
      const edgeNoise = rawDist > 0.5 ? (fbm(nx * 0.085 + 2.3, nz * 0.085 + 4.1, 3) - 0.5) * 5.2 : 0;
      const dEdge = Math.max(0, rawDist + edgeNoise);
      if (dEdge > pad) continue;
      const w = 1 - smoothstep(0, pad, dEdge);

      const sIdx = oz * SW + ox;
      const dIdx = nz * W + nx;
      let sh = srcOw.height[sIdx] + tf.dy;
      let st = srcOw.tileType[sIdx];

      // Scrub old stray river depressions from regions whose old rivers were elsewhere (Valfoix east moat, Abbey puddle, etc.)!
      if (regId !== 'river_shrine' && regId !== 'wheat_farms') {
        if (st === 8 || sh < 0.85) {
          st = regId === 'sunken_abbey' ? 2 : 0;
          sh = Math.max(sh, regId === 'valfoix' ? 1.05 : regId === 'sunken_abbey' ? 7.2 : 2.2);
        }
        if (st === 3) st = 0; // never carry stray wheat pixels outside wheat_farms!
      }

      // Scrub old straight grid highway stubs sticking out past the settlement core!
      const inTightRoad = ox >= rx0 && ox <= rx1 && oz >= rz0 && oz <= rz1;
      if (!inTightRoad && (st === 4 || st === 5)) {
        st = regId === 'sunken_abbey' || regId === 'pine_crossroads' ? 2 : 0;
      }

      // Reshape outer wheat checkerboard squares into organic curved medieval grain terraces!
      if (regId === 'wheat_farms' && st === 3) {
        const wNoise = fbm(nx * 0.09 + 7.1, nz * 0.09 + 3.4, 3);
        const dMill = Math.hypot(nx - 42, nz - 150);
        if (dMill > 18 && wNoise < 0.42) st = 1;
      }

      if (w >= stampMask[dIdx]) {
        height[dIdx] = height[dIdx] * (1 - w) + sh * w;
        stampMask[dIdx] = Math.max(stampMask[dIdx], w);
        if (w > 0.52) {
          tileType[dIdx] = st;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 7. Carve Continuous Rivers & Eastern Mountain Gorge
// ---------------------------------------------------------------------------
console.log('Carving Main Pyrenean River, Western Cascade Tributary & Eastern Frontier Gorge...');

function carveWaterChannel(poly, bedDepth, bankExtra, isDryGorge = false) {
  for (let z = 1; z < D - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = z * W + x;
      // Don't carve inside Valfoix walls or Wheat Farms watermill exact stamp (tributary already aligns!)
      const info = distToPolyline(x, z, poly);
      const halfW = info.w;
      const bankW = halfW + bankExtra;
      if (info.d > bankW) continue;

      if (isDryGorge) {
        // Dramatic rocky mountain ravine dipped below surrounding ridge (never underwater!)
        if (stampMask[idx] > 0.85) continue;
        const depthMask = 1 - smoothstep(halfW * 0.4, bankW, info.d);
        height[idx] = Math.max(1.2, height[idx] - bedDepth * depthMask);
        if (info.d <= halfW * 1.05) tileType[idx] = 7; // cliff rock ravine floor
      } else {
        // Real flowing river at WATER_LEVEL = 0.08!
        // Protect Valfoix walled interior (x:52..96, z:182..220) and Wheat Farms watermill foundation
        const inValfoixWalls = x >= 50 && x <= 98 && z >= 180 && z <= 222;
        if (inValfoixWalls) continue;
        // Keep waterfall top (z < 70 on west trib) elevated as cliff cascade!
        const isCascadeSlope = poly === WEST_TRIB && z < 73;
        if (isCascadeSlope) {
          if (info.d <= halfW) {
            tileType[idx] = 7;
            height[idx] = Math.max(WATER_LEVEL + 0.3, height[idx] - (1 - info.d / halfW) * 2.2);
          }
          continue;
        }
        if (info.d <= halfW * 0.88) {
          height[idx] = -0.55;
          tileType[idx] = 8; // open water
        } else if (info.d <= halfW * 1.12) {
          const t = (info.d - halfW * 0.88) / (halfW * 0.24);
          height[idx] = -0.55 + t * 0.65;
          tileType[idx] = t < 0.55 ? 8 : 9;
        } else {
          const t = smoothstep(halfW * 1.12, bankW, info.d);
          const bankTarget = Math.min(height[idx], 0.95 + t * (height[idx] - 0.95));
          height[idx] = bankTarget;
          if (info.d <= halfW * 1.55 && tileType[idx] !== 4 && tileType[idx] !== 5 && tileType[idx] !== 6 && tileType[idx] !== 3) {
            tileType[idx] = 9; // mossy riverbank
          }
        }
      }
    }
  }
}

carveWaterChannel(MAIN_RIVER, 0, 5.5, false);
carveWaterChannel(WEST_TRIB, 0, 4.5, false);
carveWaterChannel(EAST_GORGE, 4.4, 5.2, true);

// ---------------------------------------------------------------------------
// 8. Carve Organic Curved Roads & Smooth Road Grading (Max Slope < 0.72!)
// ---------------------------------------------------------------------------
console.log('Carving organic curved road splines and grading smooth walkable passes...');

// First paint road tiles and compute road mask
const roadMask = new Float32Array(W * D);
for (const road of ROADS) {
  for (let z = 2; z < D - 2; z++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = z * W + x;
      if (tileType[idx] === 8) continue; // bridges handle water crossings
      const info = distToPolyline(x, z, road.pts);
      const rw = info.w;
      if (info.d <= rw * 0.78) {
        if (stampMask[idx] < 0.7 || (tileType[idx] !== 4 && tileType[idx] !== 6)) {
          tileType[idx] = road.tile;
        }
        roadMask[idx] = 1.0;
      } else if (info.d <= rw + 3.2) {
        const w = 1 - smoothstep(rw * 0.78, rw + 3.2, info.d);
        if (w > roadMask[idx]) roadMask[idx] = w;
      }
    }
  }
}

// Smoothly relax road elevations along the splines so NO cliff ever cuts a road (5 passes!)
for (let pass = 0; pass < 7; pass++) {
  const copy = new Float32Array(height);
  for (let z = 3; z < D - 3; z++) {
    for (let x = 3; x < W - 3; x++) {
      const idx = z * W + x;
      const rm = roadMask[idx];
      if (rm <= 0.05) continue;
      if (tileType[idx] === 8) continue;
      // Don't disturb exact settlement plaza terraces (Montaillou stairs, Valfoix floor, etc.)
      if (stampMask[idx] > 0.88) continue;
      let sum = 0, cnt = 0;
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nIdx = (z + dz) * W + (x + dx);
          if (tileType[nIdx] === 8) continue;
          sum += copy[nIdx];
          cnt++;
        }
      }
      if (cnt > 0) {
        const avg = sum / cnt;
        height[idx] = copy[idx] * (1 - rm * 0.72) + avg * (rm * 0.72);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 9. Exact Rotated Bridge Approach Grading, Gorge Chasm Carving & Bridge Placement
// ---------------------------------------------------------------------------
function gradeRotatedBridge(cx, cz, yaw, halfSpan, roadHalfW, bankH, rampLen, carveGorgeDepth = 0) {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const bankStart = Math.max(2.0, halfSpan - 0.85);
  const bankEnd = bankStart + rampLen;
  const rad = Math.ceil(bankEnd + roadHalfW + 3);
  for (let z = Math.max(1, Math.floor(cz - rad)); z <= Math.min(D - 2, Math.ceil(cz + rad)); z++) {
    for (let x = Math.max(1, Math.floor(cx - rad)); x <= Math.min(W - 2, Math.ceil(cx + rad)); x++) {
      const dx = x - cx;
      const dz = z - cz;
      // Local X = along bridge span; Local Z = across bridge width
      const lx = dx * cosY - dz * sinY;
      const lz = dx * sinY + dz * cosY;
      const ax = Math.abs(lx);
      const az = Math.abs(lz);
      const idx = z * W + x;

      // For dry mountain gorge bridges, carve a crisp rocky chasm DIRECTLY beneath the arch AFTER road relaxation
      // so terrain NEVER pokes through the bridge deck and daylight shows cleanly under the stone arch!
      if (carveGorgeDepth > 0 && ax < bankStart && az <= roadHalfW + 4.5) {
        const across = 1 - smoothstep(bankStart * 0.45, bankStart, ax);
        const alongGorge = 1 - smoothstep(roadHalfW + 1.5, roadHalfW + 4.5, az);
        const gorgeFloor = Math.max(1.2, bankH - carveGorgeDepth);
        height[idx] = height[idx] * (1 - across * alongGorge) + gorgeFloor * (across * alongGorge);
        if (across > 0.35) tileType[idx] = 7; // limestone gorge rock bed
        continue;
      }

      if (ax < bankStart || ax > bankEnd || az > roadHalfW + 2.0) continue;
      if (tileType[idx] === 8) continue;
      const t = (ax - bankStart) / Math.max(1, rampLen);
      const blend = (1 - smoothstep(0, 1, t)) * (1 - smoothstep(roadHalfW - 0.4, roadHalfW + 2.0, az));
      height[idx] = height[idx] * (1 - blend) + bankH * blend;
      if (az <= roadHalfW * 0.85 && ax <= bankStart + Math.min(4.2, rampLen * 0.65)) {
        tileType[idx] = 4; // cobblestone bridgehead approach!
      }
    }
  }
}

// Bridge deck ends sit at y + 0.31 * scale -> set y = bankH - 0.31 * scale for 100% FLUSH bank-to-bank ramps!
const BRIDGE_SPECS = [
  {
    idx: 300,
    region: 'valfoix',
    label: 'Valfoix Grand River Bridge',
    x: 74.0, z: 172.0, yaw: 1.571, scale: 2.15, bankH: 1.92,
    halfSpan: 4.7, roadHalfW: 3.0, rampLen: 5.5, gorgeDepth: 0,
  },
  {
    idx: 266,
    region: 'river_shrine',
    label: 'Weeping Ford Arched Bridge',
    x: 43.8, z: 95.0, yaw: 0.04, scale: 1.72, bankH: 1.85,
    halfSpan: 3.8, roadHalfW: 2.2, rampLen: 4.5, gorgeDepth: 0,
  },
  {
    idx: 194,
    region: 'wheat_farms',
    label: 'Millstream Stone Footbridge',
    x: 43.8, z: 143.6, yaw: 0.0, scale: 1.48, bankH: 1.12,
    halfSpan: 3.2, roadHalfW: 2.0, rampLen: 3.5, gorgeDepth: 0,
  },
  {
    idx: 1119,
    region: 'pine_crossroads',
    label: 'Crossroads River Arch Bridge',
    x: 100.0, z: 116.0, yaw: -0.22, scale: 2.12, bankH: 2.30,
    halfSpan: 4.6, roadHalfW: 2.6, rampLen: 5.5, gorgeDepth: 0,
  },
  {
    idx: 1118,
    region: 'sunken_abbey',
    label: 'Abbey Gorge Arch Bridge',
    x: 177.0, z: 140.0, yaw: -0.35, scale: 1.85, bankH: 7.55,
    halfSpan: 4.1, roadHalfW: 2.4, rampLen: 6.5, gorgeDepth: 2.65,
  },
  {
    idx: 1120,
    region: 'watchtower_ridge',
    label: 'Watchtower Gorge Stone Bridge',
    x: 196.0, z: 174.0, yaw: 1.52, scale: 2.15, bankH: 7.35,
    halfSpan: 4.7, roadHalfW: 2.6, rampLen: 7.5, gorgeDepth: 2.85,
  },
  {
    idx: -1, // High Shepherd Pass stone river bridge — low bankH=2.25 so central stone piers seat SOLIDLY into the water!
    region: 'shepherd_passes',
    label: 'High Pass Snowmelt Stone Bridge',
    x: 130.0, z: 46.0, yaw: 0.06, scale: 2.05, bankH: 2.25,
    halfSpan: 4.4, roadHalfW: 2.6, rampLen: 11.5, gorgeDepth: 0,
  },
];

for (const b of BRIDGE_SPECS) {
  gradeRotatedBridge(b.x, b.z, b.yaw, b.halfSpan, b.roadHalfW, b.bankH, b.rampLen, b.gorgeDepth);
}

// Helper for exact bilinear height sampling on our newly sculpted 240x240 grid
function sampleH(x, z) {
  const cx = Math.max(0, Math.min(W - 1.001, x));
  const cz = Math.max(0, Math.min(D - 1.001, z));
  const x0 = Math.floor(cx), z0 = Math.floor(cz);
  const fx = cx - x0, fz = cz - z0;
  const r0 = z0 * W + x0, r1 = r0 + W;
  return (height[r0] * (1 - fx) + height[r0 + 1] * fx) * (1 - fz) +
         (height[r1] * (1 - fx) + height[r1 + 1] * fx) * fz;
}

// ---------------------------------------------------------------------------
// 10. Translate All 514 Core Handcrafted Region Instances (Preserving Indices!)
// ---------------------------------------------------------------------------
console.log('Translating all 514 handcrafted settlement instances (preserving every building/NPC index)...');

const newInstances = [];
const bridgeByIdx = new Map(BRIDGE_SPECS.filter((b) => b.idx >= 0).map((b) => [b.idx, b]));

function transformCoreInst(inst, origIdx) {
  if (bridgeByIdx.has(origIdx)) {
    const b = bridgeByIdx.get(origIdx);
    return {
      asset: 'terrain_stone_bridge',
      x: Number(b.x.toFixed(2)),
      y: Number((b.bankH - 0.31 * b.scale).toFixed(2)),
      z: Number(b.z.toFixed(2)),
      yaw: b.yaw,
      scale: b.scale,
      region: b.region,
      label: b.label,
    };
  }
  const reg = inst.region;
  const tf = REGION_TF[reg];
  if (!tf) return { ...inst };

  let nx = inst.x + tf.dx;
  let nz = inst.z + tf.dz;

  // Keep Forester's Cabin [190] & Woodcutter [191] nicely tucked along the eastern woods road
  if (origIdx === 190 || origIdx === 191) {
    nx -= 8;
    nz += 2;
  }
  // Keep West Trail Ancient Oak [169] clear of the east abutment of Crossroads River Arch Bridge (100, 116)
  if (origIdx === 169) {
    nx += 1.0;
    nz += 6.6;
  }

  // Exact Y preservation for explicit-Y props (stairs, walls, rampart guards, watermill weir, reeds),
  // exact terrain snap for everything else!
  const keepRelativeY =
    (inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart')) ||
    inst.asset === 'kit_stone_staircase_wide' ||
    inst.asset === 'kit_retaining_wall_straight' ||
    inst.asset === 'terrain_watermill' ||
    inst.asset === 'kit_mill_waterfall_weir' ||
    inst.asset === 'terrain_river_rowboat' ||
    inst.asset === 'prop_wooden_dock_pier' ||
    inst.asset === 'foliage_river_reeds_lilies';

  const ny = keepRelativeY ? inst.y + tf.dy : sampleH(nx, nz);
  return {
    ...inst,
    x: Number(nx.toFixed(2)),
    y: Number(ny.toFixed(2)),
    z: Number(nz.toFixed(2)),
  };
}

// Keep indices 0..513 in EXACT order!
for (let i = 0; i <= 513; i++) {
  newInstances.push(transformCoreInst(srcOw.instances[i], i));
}

// Preserve the 5 non-wild landmark extras from indices >= 514 right after 513:
// 1) Silver Mines traveler campfire (was 526)
newInstances.push(transformCoreInst(srcOw.instances[526], 526));
// 2) Montaillou Collapsed Château Masonry disguise boulder (was 1117)
newInstances.push(transformCoreInst(srcOw.instances[1117], 1117));
// 3) The 3 frontier bridges (was 1118, 1119, 1120) + our new High Pass Snowmelt Stone Bridge!
for (const origIdx of [1118, 1119, 1120]) {
  newInstances.push(transformCoreInst(srcOw.instances[origIdx], origIdx));
}
const highPassBridge = BRIDGE_SPECS.find((b) => b.idx === -1);
newInstances.push({
  asset: 'terrain_stone_bridge',
  x: Number(highPassBridge.x.toFixed(2)),
  y: Number((highPassBridge.bankH - 0.31 * highPassBridge.scale).toFixed(2)),
  z: Number(highPassBridge.z.toFixed(2)),
  yaw: highPassBridge.yaw,
  scale: highPassBridge.scale,
  region: highPassBridge.region,
  label: highPassBridge.label,
});

// Add Option C's iconic NW Gorge Waterfall Cascade right above Weeping River Shrine!
newInstances.push({
  asset: 'kit_river_cascade_falls',
  x: 44.0,
  y: Number((WATER_LEVEL + 0.1).toFixed(2)),
  z: 74.5,
  yaw: 0.0,
  scale: 1.38,
  region: 'river_shrine',
  label: 'Weeping Gorge Twin Waterfall',
});
newInstances.push({
  asset: 'kit_river_cascade_falls',
  x: 44.0,
  y: Number((sampleH(44, 65) - 2.6).toFixed(2)),
  z: 66.5,
  yaw: 0.04,
  scale: 1.25,
  region: 'river_shrine',
  label: 'Upper Pyrenean Gorge Cascade',
});

// Add 2 cozy wayside cottages + wayside shrines along our curved organic roads (never on top of road!)
const WAYSIDE_EXTRAS = [
  { asset: 'bldg_wayside_west_house', x: 89.5, z: 152.5, yaw: -1.1, scale: 0.94, region: 'wild_roads', label: 'Valley Road Toll Cottage' },
  { asset: 'bldg_wayside_east_house', x: 116.5, z: 187.5, yaw: 0.35, scale: 0.94, region: 'wild_roads', label: 'Quarry Road Carter House' },
  { asset: 'npc_sheep_flock', x: 93.0, z: 156.5, yaw: 0.6, scale: 1.0, region: 'wild_roads', label: 'Valley Pasture Flock' },
  { asset: 'terrain_stone_shrine_wayside', x: 147.0, z: 96.5, yaw: -0.45, scale: 1.0, region: 'wild_roads', label: 'Switchback Descent Shrine' },
  { asset: 'terrain_stone_shrine_wayside', x: 93.5, z: 120.5, yaw: 0.35, scale: 1.0, region: 'wild_roads', label: 'Crossroads Bridgehead Shrine' },
  { asset: 'terrain_stone_shrine_wayside', x: 60.5, z: 122.0, yaw: 0.8, scale: 1.0, region: 'wild_roads', label: 'Millstream Pilgrim Shrine' },
  { asset: 'terrain_stone_shrine_wayside', x: 156.5, z: 126.5, yaw: -0.65, scale: 1.0, region: 'wild_roads', label: 'Abbey Pass Wayside Shrine' },
  { asset: 'terrain_stone_shrine_wayside', x: 112.0, z: 201.5, yaw: 0.25, scale: 1.0, region: 'wild_roads', label: 'Silver Road Lantern Shrine' },
  { asset: 'terrain_stone_shrine_wayside', x: 108.5, z: 48.0, yaw: 0.15, scale: 1.0, region: 'wild_roads', label: 'High Pass Pilgrim Cairn' },
];
for (const w of WAYSIDE_EXTRAS) {
  newInstances.push({ ...w, y: Number(sampleH(w.x, w.z).toFixed(2)) });
}

// ---------------------------------------------------------------------------
// 11. Biome-Aware Natural Wilderness Scattering (Clustered Groves & Rocks!)
// ---------------------------------------------------------------------------
console.log('Populating organic Pyrenean wilderness (Style-10 groves, boulders, willows, flowers)...');
let seed = 13379;
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

// Precompute clearance zones around core settlements, bridges, roads, and existing instances
const coreExclusion = [];
for (const inst of newInstances) {
  const isBridge = inst.asset === 'terrain_stone_bridge';
  const isBig =
    inst.asset.startsWith('bldg_') ||
    inst.asset.startsWith('terrain_tavern') ||
    inst.asset.startsWith('terrain_smithy') ||
    inst.asset.startsWith('terrain_watermill') ||
    inst.asset.startsWith('terrain_chateau') ||
    inst.asset.startsWith('terrain_watchtower') ||
    inst.asset.startsWith('kit_abbey') ||
    inst.asset.startsWith('kit_watch_chapel') ||
    inst.asset === 'terrain_mine_entrance' ||
    inst.asset === 'kit_cliff_crypt_grate';
  coreExclusion.push([inst.x, inst.z, isBridge ? 9.0 : isBig ? 6.5 : 3.2]);
}

function isClearForWild(x, z, minClear = 2.8) {
  if (x < 9 || x > W - 10 || z < 9 || z > D - 10) return false;
  const rx = Math.round(x), rz = Math.round(z);
  const idx = rz * W + rx;
  if (stampMask[idx] > 0.45) return false; // never intrude into handcrafted villages/plazas!
  const tt = tileType[idx];
  if (tt === 4 || tt === 5 || tt === 6 || tt === 8 || tt === 3) return false;
  if (roadMask[idx] > 0.25) return false; // keep roads & shoulders clean!
  const h = sampleH(x, z);
  if (h < WATER_LEVEL + 0.35 || h > 19.2) return false;
  // Never perch trees or boulders on steep cliff faces!
  const slope = Math.abs(sampleH(x + 1, z) - sampleH(x - 1, z)) + Math.abs(sampleH(x, z + 1) - sampleH(x, z - 1));
  if (slope > 1.25) return false;
  for (let i = 0; i < coreExclusion.length; i++) {
    const e = coreExclusion[i];
    if (Math.hypot(x - e[0], z - e[1]) < Math.max(e[2], minClear)) return false;
  }
  return true;
}

const wildPlaced = [];
function tryPlaceWild(asset, x, z, region, scaleMin, scaleMax, minSpacing = 3.2) {
  if (!isClearForWild(x, z, minSpacing)) return false;
  for (let i = 0; i < wildPlaced.length; i++) {
    if (Math.hypot(x - wildPlaced[i][0], z - wildPlaced[i][1]) < minSpacing) return false;
  }
  const sc = scaleMin + rnd() * (scaleMax - scaleMin);
  newInstances.push({
    asset,
    x: Number(x.toFixed(2)),
    y: Number(sampleH(x, z).toFixed(2)),
    z: Number(z.toFixed(2)),
    yaw: Number(((rnd() - 0.5) * Math.PI * 2).toFixed(2)),
    scale: Number(sc.toFixed(2)),
    region,
    label: '',
  });
  wildPlaced.push([x, z]);
  return true;
}

const CONIFERS = ['terrain_pine_cluster', 'tree_alpine_cypress', 'tree_windswept_crag_pine'];
const BROADLEAF = ['tree_beech_canopy', 'tree_ancient_gnarled_oak', 'tree_young_birch_sapling_grove'];
const AUTUMN = ['tree_tall_larch_gold', 'tree_crimson_maple', 'terrain_autumn_birch'];
const ROCKS = ['rock_mossy_forest_boulders', 'rock_limestone_spire_crag', 'rock_jagged_slate_ridge', 'rock_split_cleft_boulder', 'terrain_boulder_outcrop'];
const FLORA = ['foliage_woodland_fern_moss_cluster', 'foliage_sunlit_meadow_wildflowers', 'foliage_berry_hawthorn_bush', 'foliage_wild_rose_thicket', 'foliage_lavender_herb_patch', 'prop_fallen_log_stump'];

// Pass A: Natural clustered groves & alpine forest bands (~640 trees)
let treeCount = 0;
for (let attempt = 0; attempt < 9000 && treeCount < 620; attempt++) {
  const x = 10 + rnd() * (W - 20);
  const z = 10 + rnd() * (D - 20);
  const grove = fbm(x * 0.045 + 1.3, z * 0.045 + 5.7, 3);
  // Natural open sunlit meadows vs dense wooded pockets!
  if (grove < 0.36) continue;
  const h = sampleH(x, z);
  const inFrontier = x > 152 && z > 125;

  let asset, reg;
  if (h >= 12.2) {
    asset = rnd() < 0.65 ? 'tree_snow_dusted_spruce' : 'tree_windswept_crag_pine';
    reg = 'wild_mountains';
  } else if (inFrontier && rnd() < 0.28) {
    asset = rnd() < 0.55 ? 'tree_blighted_deadwood' : 'tree_windswept_crag_pine';
    reg = 'wild_forest';
  } else if (h >= 5.2 && rnd() < 0.42) {
    asset = AUTUMN[(rnd() * AUTUMN.length) | 0];
    reg = 'wild_autumn';
  } else if (z > 145 && x < 125 && rnd() < 0.45) {
    asset = rnd() < 0.32 ? 'tree_blossoming_apple_orchard' : BROADLEAF[(rnd() * BROADLEAF.length) | 0];
    reg = 'wild_meadow';
  } else if (rnd() < 0.62) {
    asset = CONIFERS[(rnd() * CONIFERS.length) | 0];
    reg = 'wild_forest';
  } else {
    asset = rnd() < 0.45 ? AUTUMN[(rnd() * AUTUMN.length) | 0] : BROADLEAF[(rnd() * BROADLEAF.length) | 0];
    reg = 'wild_autumn';
  }
  if (tryPlaceWild(asset, x, z, reg, 0.82, 1.24, 3.2)) treeCount++;
}

// Pass B: Riverside weeping willows & golden birches along both riverbanks (~32)
let willowCount = 0;
for (const poly of [MAIN_RIVER, WEST_TRIB]) {
  for (let i = 4; i < poly.length - 4; i += 4) {
    if (willowCount >= 34) break;
    const p = poly[i];
    for (const side of [-1, 1]) {
      const off = p[2] + 3.6 + rnd() * 3.2;
      const tx = p[0] + side * off;
      const tz = p[1] + (rnd() - 0.5) * 3.0;
      const asset = rnd() < 0.55 ? 'kit_weeping_willow_tree' : 'terrain_autumn_birch';
      if (tryPlaceWild(asset, tx, tz, 'wild_meadow', 0.84, 1.16, 4.0)) {
        willowCount++;
        break;
      }
    }
  }
}

// Pass C: Natural alpine limestone outcrops, ridge boulders & wilderness flora (~160)
let rockFloraCount = 0;
for (let attempt = 0; attempt < 2200 && rockFloraCount < 165; attempt++) {
  const x = 11 + rnd() * (W - 22);
  const z = 11 + rnd() * (D - 22);
  const h = sampleH(x, z);
  const isRidgeRock = h >= 8.0 || (x > 138 && z > 140);
  if (isRidgeRock && rnd() < 0.55) {
    const asset = h >= 13.5 ? 'rock_snow_capped_alpine_tor' : ROCKS[(rnd() * ROCKS.length) | 0];
    if (tryPlaceWild(asset, x, z, 'wild_mountains', 0.78, 1.25, 3.8)) rockFloraCount++;
  } else {
    const asset = FLORA[(rnd() * FLORA.length) | 0];
    if (tryPlaceWild(asset, x, z, 'wild_flora', 0.85, 1.2, 3.0)) rockFloraCount++;
  }
}
console.log(`Wilderness placed: ${treeCount} trees, ${willowCount} riverside trees, ${rockFloraCount} rocks/flora. Total instances: ${newInstances.length}`);

// ---------------------------------------------------------------------------
// 12. Update Regions Metadata & Seven Hearths Ley-Lines
// ---------------------------------------------------------------------------
const newRegions = srcWorld.regions.map((r) => {
  if (r.zone !== 'overworld') return r;
  const tf = REGION_TF[r.id];
  if (!tf) return r;
  const nx = Number((r.cam.x + tf.dx).toFixed(1));
  const nz = Number((r.cam.z + tf.dz).toFixed(1));
  const ny = Number((r.cam.y + tf.dy).toFixed(1));
  return {
    ...r,
    cam: { ...r.cam, x: nx, y: ny, z: nz },
  };
});

// Find exact new coordinates of all 7 Hearth-Stones and Château de Montaillou!
const chateauInst = newInstances[0];
const chateauTop = [chateauInst.x, Number((chateauInst.y + 2.2).toFixed(2)), chateauInst.z];
const hearthByNum = new Map();
for (const inst of newInstances) {
  if (inst.asset === 'terrain_hearth_stone') {
    const m = (inst.label || '').match(/#(\d+)/);
    if (m) hearthByNum.set(Number(m[1]), inst);
  }
}
const newLeyLines = (srcOw.leyLines || []).map((ley) => {
  const hi = hearthByNum.get(ley.id);
  if (!hi) return ley;
  return {
    ...ley,
    from: [hi.x, Number((hi.y + 2.0).toFixed(2)), hi.z],
    to: chateauTop,
  };
});

// ---------------------------------------------------------------------------
// 13. Exact GLB-AABB Collision Rasterization (Zero Walk-Through Bugs!)
// ---------------------------------------------------------------------------
const WALKABLE_ASSETS = new Set([
  'kit_stone_staircase_wide',
  'terrain_stone_bridge',
  'kit_stepping_stone_ford',
  'dng_crypt_ritual_floor_dais',
  'prop_mine_rail_track',
  'dng_mine_rail_curve_switch',
  'kit_blight_briar_patch',
  'dng_mine_wooden_pier',
  'foliage_sunlit_meadow_wildflowers',
  'foliage_woodland_fern_moss_cluster',
  'foliage_lavender_herb_patch',
  'foliage_river_reeds_lilies',
  'prop_dungeon_rubble_bones',
  'dng_crypt_south_gate_wall',
]);

const GATEWAY_ARCH_ASSETS = new Set([
  'kit_valfoix_gatehouse',
  'kit_montaillou_village_gate',
  'terrain_city_gate',
  'kit_toll_gatehouse_arch',
  'kit_palisade_wall_gate',
  'terrain_archway',
  'terrain_cliff_arch',
  'dng_mine_timber_arch',
  'dng_mine_roman_colonnade',
  'prop_mine_timber_support',
]);

function getCollisionMode(asset) {
  if (asset === 'kit_wheat_field_patch') return 'wheat_fence';
  if (asset.startsWith('fantasy_') || asset.startsWith('npc_') || asset.startsWith('enemy_') || WALKABLE_ASSETS.has(asset)) return 'none';
  if (GATEWAY_ARCH_ASSETS.has(asset)) return 'arch_piers';
  if (asset === 'kit_abbey_cloister_arcade') return 'cloister_walls';
  if (asset === 'kit_standing_stone_ring') return 'stone_ring';
  if (asset.startsWith('tree_') || ['terrain_pine_cluster', 'terrain_oak_wheat', 'terrain_autumn_birch', 'kit_weeping_willow_tree'].includes(asset)) return 'trunk';
  return 'obb';
}

function worldToLocalXZ(dx, dz, yaw) {
  const c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
  return [dx * c - dz * s, dx * s + dz * c];
}

// Compute exact Option C pickup coordinates (transformed cleanly from original pickup list!)
const NEW_PICKUP_COORDS = [
  // montaillou (+86, +7)
  [94 + 86, 48 + 7],
  // shepherd_passes (+40, +10)
  [38 + 40, 38 + 10], [31 + 40, 31 + 10], [37 + 40, 35 + 10],
  // hamlet_switchback (+72, +12) -> ironroot herb placed cleanly near switchback road
  [164, 82],
  // pine_crossroads (+25, +25)
  [87 + 25, 96 + 25], [95 + 25, 97 + 25],
  // wheat_farms (+6, +2)
  [24 + 6, 161 + 2], [44 + 6, 152 + 2], [52 + 6, 146 + 2],
  // river_shrine (+5, +5)
  [26 + 5, 89 + 5], [33 + 5, 92 + 5],
  // silver_mines (-14, +40)
  [154 - 14, 150 + 40], [157 - 14, 155 + 40],
  // sunken_abbey (+30, +48)
  [158 + 30, 104 + 48],
  // watchtower_ridge (+42, +168)
  [162 + 42, 32 + 168], [157 + 42, 38 + 168],
  // valfoix (-22, +52)
  [96 - 22, 141 + 52], [89 - 22, 144 + 52], [106 - 22, 142 + 52],
  [86.8 - 22, 154.6 + 52], [100 - 22, 150 + 52], [96 - 22, 136 + 52], [90.4 - 22, 142.4 + 52],
];

const bridgeMask = new Uint8Array(W * D);
const bridgeParapetMask = new Uint8Array(W * D);
for (const inst of newInstances) {
  if (inst.asset.includes('bridge') || inst.asset.includes('ford')) {
    const sc = inst.scale || 1, yaw = inst.yaw || 0;
    const isFord = inst.asset.includes('ford');
    const halfLen = (isFord ? 2.15 : 2.35) * sc;
    const deckHalfW = isFord ? 0.90 * sc : Math.max(0.68, 0.74 * sc - 0.34);
    const wallHalfLen = 2.18 * sc;
    const wallOuterW = 1.24 * sc + 0.45;
    const rad = Math.ceil(Math.hypot(halfLen, wallOuterW) + 1);
    for (let z = Math.max(0, Math.floor(inst.z - rad)); z <= Math.min(D - 1, Math.ceil(inst.z + rad)); z++) {
      for (let x = Math.max(0, Math.floor(inst.x - rad)); x <= Math.min(W - 1, Math.ceil(inst.x + rad)); x++) {
        const [lx, lz] = worldToLocalXZ(x - inst.x, z - inst.z, yaw);
        const ax = Math.abs(lx), az = Math.abs(lz);
        if (ax <= halfLen && az <= deckHalfW) bridgeMask[z * W + x] = 1;
        else if (!isFord && ax <= wallHalfLen && az > deckHalfW && az <= wallOuterW) bridgeParapetMask[z * W + x] = 1;
      }
    }
  }
}
for (let i = 0; i < bridgeMask.length; i++) if (bridgeMask[i]) bridgeParapetMask[i] = 0;

const mask = new Uint8Array(W * D);
const corridorClear = new Uint8Array(W * D);
for (const inst of newInstances) {
  if (['kit_stone_staircase_wide', 'terrain_stone_bridge', 'kit_stepping_stone_ford'].includes(inst.asset)) {
    const sc = inst.scale || 1;
    const isStair = inst.asset === 'kit_stone_staircase_wide';
    const isFord = inst.asset === 'kit_stepping_stone_ford';
    const hw = isStair ? 0.92 * sc : (isFord ? 2.15 : 2.35) * sc;
    const hd = isStair ? 1.85 * sc : (isFord ? 0.90 * sc : Math.max(0.68, 0.74 * sc - 0.34));
    const r = Math.ceil(Math.hypot(hw, hd) + 1);
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(D - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(W - 2, Math.ceil(inst.x + r)); gx++) {
        const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, inst.yaw || 0);
        if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) corridorClear[gz * W + gx] = 1;
      }
    }
  }
}

for (const inst of newInstances) {
  const mode = getCollisionMode(inst.asset);
  if (mode === 'none') continue;
  const b = boundsMap.get(inst.asset) || { minX: -0.6, maxX: 0.6, minY: 0, maxY: 1, minZ: -0.6, maxZ: 0.6 };
  const sc = inst.scale || 1, yaw = inst.yaw || 0;

  if (mode === 'wheat_fence') {
    // kit_wheat_field_patch.glb contains a 4m wooden split-rail fence (WF_FencePosts/Rails) at local x=[-2..+2], z=[-1.96..-1.76]!
    // Keep the golden wheat rows walkable while blocking the entire split-rail fence cleanly with hero base clearance!
    const lx0 = -2.0 * sc - 0.16;
    const lx1 = 2.0 * sc + 0.16;
    const fz = -1.86 * sc;
    const halfThick = 0.62;
    const lz0 = fz - halfThick;
    const lz1 = fz + halfThick;
    const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(D - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(W - 2, Math.ceil(inst.x + r)); gx++) {
        const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
        if (lx >= lx0 && lx <= lx1 && lz >= lz0 && lz <= lz1) {
          mask[gz * W + gx] = 1;
        }
      }
    }
    continue;
  }
  if (mode === 'trunk') {
    const rad = Math.max(0.76, Math.min(1.02, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * sc * 0.28));
    const r = Math.ceil(rad + 1);
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(D - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(W - 2, Math.ceil(inst.x + r)); gx++) {
        if (Math.hypot(gx - inst.x, gz - inst.z) <= rad) mask[gz * W + gx] = 1;
      }
    }
    continue;
  }
  if (mode === 'arch_piers') {
    const pad = 0.22;
    const lx0 = b.minX * sc - pad, lx1 = b.maxX * sc + pad;
    const lz0 = b.minZ * sc - pad, lz1 = b.maxZ * sc + pad;
    const pierW = Math.max(0.85, (lx1 - lx0) * 0.28);
    const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(D - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(W - 2, Math.ceil(inst.x + r)); gx++) {
        const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
        if (lz >= lz0 && lz <= lz1 && ((lx >= lx0 && lx <= lx0 + pierW) || (lx <= lx1 && lx >= lx1 - pierW))) {
          mask[gz * W + gx] = 1;
        }
      }
    }
    continue;
  }
  if (mode === 'stone_ring') {
    const rIn = 1.55 * sc, rOut = 2.65 * sc, r = Math.ceil(rOut + 1);
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(D - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(W - 2, Math.ceil(inst.x + r)); gx++) {
        const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
        const dist = Math.hypot(lx, lz);
        if (dist >= rIn && dist <= rOut && !(lz > 0.6 * sc && Math.abs(lx) < 1.25 * sc)) mask[gz * W + gx] = 1;
      }
    }
    continue;
  }
  if (mode === 'cloister_walls') {
    const lx0 = b.minX * sc - 0.2, lx1 = b.maxX * sc + 0.2, lz0 = b.minZ * sc - 0.2, lz1 = b.maxZ * sc + 0.2;
    const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(D - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(W - 2, Math.ceil(inst.x + r)); gx++) {
        const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
        if (lx >= lx0 && lx <= lx1 && lz >= lz0 && lz <= lz1 && (lx >= lx1 - 1.15 || lz <= lz0 + 1.15)) mask[gz * W + gx] = 1;
      }
    }
    continue;
  }

  const isBuilding = inst.asset.startsWith('bldg_') || ['terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill', 'terrain_chateau_ruin', 'terrain_watchtower', 'kit_mill_waterfall_weir', 'kit_watch_chapel_knoll', 'kit_abbey_rose_window_wall'].includes(inst.asset);
  const isWall = /wall|fence|palisade|barricade|parapet|hedge/.test(inst.asset);
  const isRock = inst.asset.startsWith('rock_') || /boulder|cliff|cave/.test(inst.asset);
  const pad = isWall ? 0.24 : isBuilding ? 0.24 : isRock ? 0.14 : 0.28;
  let lx0 = b.minX * sc - pad, lx1 = b.maxX * sc + pad;
  let lz0 = b.minZ * sc - pad, lz1 = b.maxZ * sc + pad;
  const minHalf = isWall ? 0.72 : 0.64;
  if (lx1 - lx0 < minHalf * 2) { const mx = (b.minX + b.maxX) * 0.5 * sc; lx0 = mx - minHalf; lx1 = mx + minHalf; }
  if (lz1 - lz0 < minHalf * 2) { const mz = (b.minZ + b.maxZ) * 0.5 * sc; lz0 = mz - minHalf; lz1 = mz + minHalf; }
  const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
  let hits = 0;
  for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(D - 2, Math.ceil(inst.z + r)); gz++) {
    for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(W - 2, Math.ceil(inst.x + r)); gx++) {
      const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
      if (lx >= lx0 && lx <= lx1 && lz >= lz0 && lz <= lz1) { mask[gz * W + gx] = 1; hits++; }
    }
  }
  if (hits === 0) mask[Math.max(1, Math.min(D - 2, Math.round(inst.z))) * W + Math.max(1, Math.min(W - 2, Math.round(inst.x)))] = 1;
}

for (let i = 0; i < mask.length; i++) {
  if (bridgeParapetMask[i]) mask[i] = 1;
  if (corridorClear[i]) mask[i] = 0;
}

// Clear exact spawn tiles & walkable pickup centers (books/herbs)
for (const tf of Object.values(REGION_TF)) {
  const [sx, sz] = tf.newSpawn;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) mask[(sz + dz) * W + (sx + dx)] = 0;
}
for (const [px, pz] of NEW_PICKUP_COORDS) {
  const rx = Math.round(px), rz = Math.round(pz);
  if (rx >= 1 && rz >= 1 && rx < W - 1 && rz < D - 1) mask[rz * W + rx] = 0;
}

const blockedTiles = [];
for (let i = 0; i < mask.length; i++) if (mask[i]) blockedTiles.push(i);

// ---------------------------------------------------------------------------
// 14. Full BFS Walkability & Global Connectivity Audit from Montaillou Spawn!
// ---------------------------------------------------------------------------
const bridgeHeights = new Float32Array(W * D).fill(-999);
for (const inst of newInstances) {
  if (inst.asset.includes('bridge') || inst.asset.includes('ford')) {
    const sc = inst.scale || 1, yaw = inst.yaw || 0;
    const isFord = inst.asset.includes('ford');
    const halfLen = (isFord ? 2.15 : 2.35) * sc, halfW = (isFord ? 1.15 : 1.25) * sc;
    const rad = Math.ceil(Math.hypot(halfLen, halfW) + 1);
    for (let z = Math.max(0, Math.floor(inst.z - rad)); z <= Math.min(D - 1, Math.ceil(inst.z + rad)); z++) {
      for (let x = Math.max(0, Math.floor(inst.x - rad)); x <= Math.min(W - 1, Math.ceil(inst.x + rad)); x++) {
        const [lx, lz] = worldToLocalXZ(x - inst.x, z - inst.z, yaw);
        if (Math.abs(lx) <= halfLen && Math.abs(lz) <= halfW) {
          const u = Math.min(1, Math.abs(lx) / Math.max(0.1, 2.0 * sc));
          const deckY = isFord ? inst.y + 0.36 * sc : inst.y + (0.61 - 0.30 * u * u) * sc;
          if (deckY > bridgeHeights[z * W + x]) bridgeHeights[z * W + x] = deckY;
        }
      }
    }
  }
}

function tileH(x, z) {
  const idx = z * W + x;
  const bh = bridgeHeights[idx];
  return bh > -900 ? Math.max(height[idx], bh) : height[idx];
}

function walkable(x, z) {
  if (x < 1 || z < 1 || x >= W - 1 || z >= D - 1) return false;
  const idx = z * W + x;
  if (bridgeParapetMask[idx]) return false;
  if (mask[idx]) return false;
  if (bridgeMask[idx]) return true;
  if (tileType[idx] === 8) return false;
  if (height[idx] < WATER_LEVEL - 0.15 || height[idx] > 19.5) return false;
  return true;
}

const visited = new Uint8Array(W * D);
const q = [58 * W + 182];
visited[58 * W + 182] = 1;
let head = 0;
const DIRS = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
while (head < q.length) {
  const cur = q[head++];
  const cx = cur % W, cz = (cur - cx) / W;
  const ch = tileH(cx, cz);
  for (const [dx, dz] of DIRS) {
    const nx = cx + dx, nz = cz + dz;
    if (!walkable(nx, nz)) continue;
    if (dx !== 0 && dz !== 0 && (!walkable(cx + dx, cz) || !walkable(cx, cz + dz))) continue;
    const nIdx = nz * W + nx;
    if (visited[nIdx]) continue;
    if (Math.abs(tileH(nx, nz) - ch) > 1.75) continue;
    visited[nIdx] = 1;
    q.push(nIdx);
  }
}
console.log(`BFS connected walkable component from Montaillou (182,58): ${q.length} tiles.`);

function isReachableNear(tx, tz, rad = 2.6) {
  const r = Math.ceil(rad);
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (Math.hypot(dx, dz) > rad) continue;
      const x = Math.round(tx) + dx, z = Math.round(tz) + dz;
      if (x >= 1 && z >= 1 && x < W - 1 && z < D - 1 && visited[z * W + x]) return true;
    }
  }
  return false;
}

let unreachable = 0;
console.log('\n=== GLOBAL REACHABILITY AUDIT ===');
for (const [regId, tf] of Object.entries(REGION_TF)) {
  const ok = isReachableNear(tf.newSpawn[0], tf.newSpawn[1], 1.5);
  console.log(`  Region ${regId.padEnd(18)} spawn (${tf.newSpawn[0]},${tf.newSpawn[1]}): ${ok ? 'OK' : 'UNREACHABLE!'}`);
  if (!ok) unreachable++;
}
for (const [hNum, hi] of [...hearthByNum.entries()].sort((a, b) => a[0] - b[0])) {
  const ok = isReachableNear(hi.x, hi.z, 2.8);
  console.log(`  Hearth #${hNum} (${hi.x},${hi.z}): ${ok ? 'OK' : 'UNREACHABLE!'}`);
  if (!ok) unreachable++;
}
const cryptInst = newInstances[1];
const mineInst = newInstances[425];
console.log(`  Crypt Portal (${cryptInst.x},${cryptInst.z}): ${isReachableNear(cryptInst.x, cryptInst.z, 3.6) ? 'OK' : 'UNREACHABLE!'}`);
console.log(`  Mine Portal  (${mineInst.x},${mineInst.z}): ${isReachableNear(mineInst.x, mineInst.z, 3.6) ? 'OK' : 'UNREACHABLE!'}`);
if (!isReachableNear(cryptInst.x, cryptInst.z, 3.6)) unreachable++;
if (!isReachableNear(mineInst.x, mineInst.z, 3.6)) unreachable++;

let pickupBad = 0;
NEW_PICKUP_COORDS.forEach(([px, pz], idx) => {
  if (!isReachableNear(px, pz, 2.5)) {
    console.log(`  PICKUP #${idx} (${px},${pz}): UNREACHABLE!`);
    pickupBad++;
    unreachable++;
  }
});
console.log(`  Pickups reachable: ${NEW_PICKUP_COORDS.length - pickupBad}/${NEW_PICKUP_COORDS.length}`);

// Check all 10 indoor NPC building indices remain exact!
const CHECK_INDICES = {
  60: 'bldg_parish_rectory',
  62: 'bldg_herbalist_ostal',
  65: 'bldg_village_bakery',
  190: 'bldg_forester_cabin',
  224: 'bldg_miller_farmhouse',
  290: 'bldg_ferryman_tollhouse',
  350: 'terrain_tavern_inn',
  366: 'terrain_smithy_forge',
  380: 'bldg_valfoix_apothecary',
  387: 'bldg_valfoix_tribunal_courthouse',
};
let idxOk = true;
for (const [k, expected] of Object.entries(CHECK_INDICES)) {
  const got = newInstances[Number(k)]?.asset;
  if (got !== expected) {
    console.error(`  INDEX MISMATCH [${k}]: expected ${expected}, got ${got}`);
    idxOk = false;
  }
}
console.log(`  Indoor NPC building indices preserved: ${idxOk ? '10/10 OK' : 'MISMATCH!'}`);

// ---------------------------------------------------------------------------
// 15. Save world_data.json + public/world/world_data.json + Diagnostic Map
// ---------------------------------------------------------------------------
const outWorld = {
  ...srcWorld,
  generatedAt: new Date().toISOString(),
  regions: newRegions,
  zones: {
    ...srcWorld.zones,
    overworld: {
      id: 'overworld',
      name: srcOw.name,
      width: W,
      depth: D,
      chunkSize: 48,
      waterLevel: WATER_LEVEL,
      height: Array.from(height, (v) => Number(v.toFixed(2))),
      tileType: Array.from(tileType),
      instances: newInstances,
      leyLines: newLeyLines,
      blockedTiles,
    },
  },
};

const jsonStr = JSON.stringify(outWorld);
fs.writeFileSync(WORLD_PATH, jsonStr);
if (fs.existsSync(path.dirname(PUBLIC_WORLD_PATH))) {
  fs.writeFileSync(PUBLIC_WORLD_PATH, jsonStr);
}
console.log(`\nWrote ${WORLD_PATH} (${(jsonStr.length / 1024 / 1024).toFixed(2)} MB), unreachable=${unreachable}`);

// Write crisp 480x480 diagnostic PPM preview of the actual 240x240 heightfield/water/roads/regions!
const PW = W * 2, PH = D * 2;
const rgb = Buffer.alloc(PW * PH * 3);
for (let py = 0; py < PH; py++) {
  const z = py >> 1;
  for (let px = 0; px < PW; px++) {
    const x = px >> 1;
    const idx = z * W + x;
    const tt = tileType[idx];
    const h = height[idx];
    let r, g, b;
    if (tt === 8 || h < WATER_LEVEL) { r = 28; g = 104; b = 148; }
    else if (tt === 4 || tt === 6) { r = 188; g = 172; b = 144; }
    else if (tt === 5) { r = 160; g = 132; b = 96; }
    else if (tt === 3) { r = 212; g = 176; b = 72; }
    else if (tt === 10) { r = 104; g = 62; b = 128; }
    else if (h >= 16.5 || tt === 15) { r = 228; g = 234; b = 242; }
    else if (h >= 11.5 || tt === 7) { r = 128; g = 124; b = 118; }
    else if (tt === 2) { r = 46; g = 78; b = 42; }
    else {
      const sh = Math.min(34, h * 2.4);
      r = Math.min(255, 68 + sh);
      g = Math.min(255, 102 + sh * 0.8);
      b = Math.min(255, 52 + sh * 0.5);
    }
    const o = (py * PW + px) * 3;
    rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b;
  }
}
// Mark bridges in bright orange and region centers in bright gold
const plotDot = (gx, gz, rad, R, G, B) => {
  const cx = Math.round(gx * 2), cy = Math.round(gz * 2);
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dy * dy > rad * rad) continue;
      const px = cx + dx, py = cy + dy;
      if (px >= 0 && py >= 0 && px < PW && py < PH) {
        const o = (py * PW + px) * 3;
        rgb[o] = R; rgb[o + 1] = G; rgb[o + 2] = B;
      }
    }
  }
};
for (const b of BRIDGE_SPECS) plotDot(b.x, b.z, 4, 255, 120, 30);
for (const tf of Object.values(REGION_TF)) plotDot(tf.newSpawn[0], tf.newSpawn[1], 5, 255, 230, 50);

const header = Buffer.from(`P6\n${PW} ${PH}\n255\n`, 'ascii');
fs.writeFileSync(PREVIEW_PPM, Buffer.concat([header, rgb]));
console.log('Saved diagnostic map preview:', PREVIEW_PPM);
