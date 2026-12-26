import fs from 'node:fs';
import path from 'node:path';

const WORLD_PATH = 'D:\\Montaillou\\world\\world_data.json';
const MODELS_DIR = 'D:\\Montaillou\\models';

// 1. Read exact 3D local AABB from every GLB's JSON chunk (POSITION accessor min/max + node transforms)
function readGlbBounds(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const accessors = json.accessors || [];
  const meshes = json.meshes || [];
  const nodes = json.nodes || [];

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  // Build world translation/scale per node (simple parent chain)
  const parentOf = new Array(nodes.length).fill(-1);
  nodes.forEach((n, idx) => {
    if (n.children) for (const c of n.children) parentOf[c] = idx;
  });

  function nodeTransform(idx) {
    const chain = [];
    let cur = idx;
    while (cur >= 0) {
      chain.push(nodes[cur]);
      cur = parentOf[cur];
    }
    chain.reverse();
    let tx = 0, ty = 0, tz = 0;
    let sx = 1, sy = 1, sz = 1;
    for (const n of chain) {
      if (n.matrix && n.matrix.length === 16) {
        tx += n.matrix[12] * sx;
        ty += n.matrix[13] * sy;
        tz += n.matrix[14] * sz;
        sx *= Math.hypot(n.matrix[0], n.matrix[1], n.matrix[2]) || 1;
        sy *= Math.hypot(n.matrix[4], n.matrix[5], n.matrix[6]) || 1;
        sz *= Math.hypot(n.matrix[8], n.matrix[9], n.matrix[10]) || 1;
      } else {
        if (n.translation) {
          tx += n.translation[0] * sx;
          ty += n.translation[1] * sy;
          tz += n.translation[2] * sz;
        }
        if (n.scale) {
          sx *= n.scale[0];
          sy *= n.scale[1];
          sz *= n.scale[2];
        }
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
      const posIdx = prim.attributes?.POSITION;
      if (posIdx === undefined) continue;
      const acc = accessors[posIdx];
      if (!acc?.min || !acc?.max) continue;
      const x0 = acc.min[0] * tf.sx + tf.tx;
      const x1 = acc.max[0] * tf.sx + tf.tx;
      const y0 = acc.min[1] * tf.sy + tf.ty;
      const y1 = acc.max[1] * tf.sy + tf.ty;
      const z0 = acc.min[2] * tf.sz + tf.tz;
      const z1 = acc.max[2] * tf.sz + tf.tz;
      minX = Math.min(minX, x0, x1); maxX = Math.max(maxX, x0, x1);
      minY = Math.min(minY, y0, y1); maxY = Math.max(maxY, y0, y1);
      minZ = Math.min(minZ, z0, z1); maxZ = Math.max(maxZ, z0, z1);
      found = true;
    }
  });

  if (!found) {
    for (const m of meshes) {
      for (const prim of m.primitives || []) {
        const acc = accessors[prim.attributes?.POSITION];
        if (!acc?.min || !acc?.max) continue;
        minX = Math.min(minX, acc.min[0]); maxX = Math.max(maxX, acc.max[0]);
        minY = Math.min(minY, acc.min[1]); maxY = Math.max(maxY, acc.max[1]);
        minZ = Math.min(minZ, acc.min[2]); maxZ = Math.max(maxZ, acc.max[2]);
        found = true;
      }
    }
  }
  return found ? { minX, maxX, minY, maxY, minZ, maxZ } : { minX: -0.5, maxX: 0.5, minY: 0, maxY: 1, minZ: -0.5, maxZ: 0.5 };
}

const boundsMap = new Map();
for (const f of fs.readdirSync(MODELS_DIR)) {
  if (!f.endsWith('.glb')) continue;
  boundsMap.set(f.replace(/\.glb$/, ''), readGlbBounds(path.join(MODELS_DIR, f)));
}
console.log(`Loaded exact GLB bounds for ${boundsMap.size} models.`);

// 2. Load world_data.json & relocate/conceal the Sunken Crypt portal behind Château de Montaillou
const world = JSON.parse(fs.readFileSync(WORLD_PATH, 'utf8'));
const ow = world.zones.overworld;
const W = ow.width;
const D = ow.depth;

// Check and scrub any cursed/blight tileType (11) from Montaillou front hillside (z=30..38, x=90..102)
let scrubbedTiles = 0;
for (let z = 30; z <= 38; z++) {
  for (let x = 90; x <= 102; x++) {
    const idx = z * W + x;
    if (ow.tileType[idx] === 11) {
      ow.tileType[idx] = 0; // peaceful alpine meadow
      scrubbedTiles++;
    }
  }
}
console.log(`Scrubbed ${scrubbedTiles} blight tiles from Montaillou hillside.`);

// Ensure Crypt portal (i=1) is tucked behind NW Château cleft (85.0, 21.0), NOT in front of Montaillou square!
const cryptIdx = ow.instances.findIndex((inst) => inst.asset === 'kit_cliff_crypt_grate');
if (cryptIdx >= 0) {
  const cy = ow.height[21 * W + 85] ?? 14.0;
  ow.instances[cryptIdx] = {
    asset: 'kit_cliff_crypt_grate',
    x: 85.0,
    y: Number(cy.toFixed(2)),
    z: 21.0,
    yaw: -2.18,
    scale: 1.05,
    region: 'montaillou',
    label: 'Hidden Château Crypt Cleft (Dungeon Portal)',
  };
  console.log(`Relocated kit_cliff_crypt_grate [${cryptIdx}] -> (85.0, ${cy.toFixed(2)}, 21.0)`);
}

// Replace the old obvious showcase stairs (kit_stone_staircase_wide at z=36) with peaceful hillside boulders/meadow
const oldCryptStairIdx = ow.instances.findIndex(
  (inst) => inst.asset === 'kit_stone_staircase_wide' && inst.region === 'montaillou' && inst.z <= 37
);
if (oldCryptStairIdx >= 0) {
  const by = ow.height[33 * W + 96] ?? 9.8;
  ow.instances[oldCryptStairIdx] = {
    asset: 'rock_mossy_forest_boulders',
    x: 96.0,
    y: Number(by.toFixed(2)),
    z: 33.2,
    yaw: 0.25,
    scale: 1.04,
    region: 'montaillou',
    label: 'Château Hillside Mossy Crag',
  };
  console.log(`Replaced showcase crypt stairs [${oldCryptStairIdx}] with peaceful mossy crag at (96.0, 33.2).`);
}

// Add/update natural overgrown boulder disguise right over (85.0, 21.0) so before 7/7 Hearths it looks like ordinary cliff rubble!
const existingDisguise = ow.instances.findIndex((inst) => inst.label === 'Collapsed Château Masonry');
const disguiseObj = {
  asset: 'rock_overhanging_ledge_shelter',
  x: 84.8,
  y: Number((ow.height[21 * W + 85] ?? 14.0).toFixed(2)),
  z: 21.2,
  yaw: -2.18,
  scale: 1.18,
  region: 'montaillou',
  label: 'Collapsed Château Masonry',
};
if (existingDisguise >= 0) {
  ow.instances[existingDisguise] = disguiseObj;
} else {
  ow.instances.push(disguiseObj);
}

// Smoothly grade road approaches at all 6 overworld bridges so EVERY stone arch bridge connects FLUSH bank-to-bank!
function gradeBridgeApproaches(zone, cx, cz, axis, halfSpan, roadHalfW, bankH, rampLen) {
  const Wz = zone.width, Dz = zone.depth;
  // River channel spans roughly [-halfSpan + 1.2, +halfSpan - 1.2]; banks start at ±(halfSpan - 1.0)
  const bankStart = Math.max(2, Math.floor(halfSpan - 0.8));
  const bankEnd = bankStart + rampLen;
  for (let side of [-1, 1]) {
    for (let u = bankStart; u <= bankEnd; u++) {
      const t = (u - bankStart) / Math.max(1, rampLen); // 0 right at abutment -> 1 blending into natural terrain
      const blend = 1 - t * t * (3 - 2 * t); // smoothstep 1 -> 0
      for (let v = -roadHalfW; v <= roadHalfW; v++) {
        const edgeFade = Math.abs(v) === roadHalfW ? 0.65 : 1.0;
        const w = blend * edgeFade;
        const gx = Math.round(axis === 'x' ? cx + side * u : cx + v);
        const gz = Math.round(axis === 'z' ? cz + side * u : cz + v);
        if (gx < 1 || gz < 1 || gx >= Wz - 1 || gz >= Dz - 1) continue;
        const idx = gz * Wz + gx;
        if (zone.tileType[idx] === 8) continue; // never flatten open water channel
        zone.height[idx] = Number((zone.height[idx] * (1 - w) + bankH * w).toFixed(3));
      }
    }
  }
}

// Bridge deck end height in terrain_stone_bridge.glb is 0.31 * scale (arch crown is 0.61 * scale, half-length is 2.20 * scale).
// Setting y = bankH - 0.31 * scale seats BOTH bridge ramps flush with bankH!
const BRIDGE_SPECS = [
  {
    matchLabel: 'Valfoix Grand River Bridge',
    x: 96.0, z: 116.0, yaw: 1.571, scale: 2.08, bankH: 2.55,
    axis: 'z', halfSpan: 4.5, roadHalfW: 3, rampLen: 5, region: 'valfoix',
  },
  {
    matchLabel: 'Weeping Ford Arched Bridge',
    x: 38.8, z: 90.0, yaw: 0.04, scale: 1.72, bankH: 1.85,
    axis: 'x', halfSpan: 3.7, roadHalfW: 2, rampLen: 4, region: 'river_shrine',
  },
  {
    matchLabel: 'Millstream Stone Footbridge',
    x: 37.8, z: 141.6, yaw: 0.0, scale: 1.48, bankH: 1.12,
    axis: 'x', halfSpan: 3.2, roadHalfW: 2, rampLen: 3, region: 'wheat_farms',
  },
  {
    matchLabel: 'Abbey Gorge Arch Bridge',
    x: 152.2, z: 92.0, yaw: 0.0, scale: 1.76, bankH: 7.25,
    axis: 'x', halfSpan: 3.8, roadHalfW: 2, rampLen: 4, region: 'sunken_abbey',
  },
  {
    matchLabel: 'Silver Road River Bridge',
    x: 129.8, z: 150.0, yaw: 0.0, scale: 1.92, bankH: 2.15,
    axis: 'x', halfSpan: 4.1, roadHalfW: 2, rampLen: 4, region: 'silver_mines',
  },
  {
    matchLabel: 'Watchtower Gorge Stone Bridge',
    x: 164.0, z: 66.0, yaw: 1.571, scale: 2.18, bankH: 5.25,
    axis: 'z', halfSpan: 4.7, roadHalfW: 2, rampLen: 5, region: 'watchtower_ridge',
  },
];

for (const bs of BRIDGE_SPECS) {
  gradeBridgeApproaches(ow, bs.x, bs.z, bs.axis, bs.halfSpan, bs.roadHalfW, bs.bankH, bs.rampLen);
  const bridgeY = Number((bs.bankH - 0.31 * bs.scale).toFixed(2));
  const existingIdx = ow.instances.findIndex(
    (inst) => inst.asset === 'terrain_stone_bridge' && inst.label === bs.matchLabel
  );
  const obj = {
    asset: 'terrain_stone_bridge',
    x: bs.x,
    y: bridgeY,
    z: bs.z,
    yaw: bs.yaw,
    scale: bs.scale,
    region: bs.region,
    label: bs.matchLabel,
  };
  if (existingIdx >= 0) {
    ow.instances[existingIdx] = obj;
    console.log(`Updated bridge [${existingIdx}] ${bs.matchLabel}: (${bs.x}, y=${bridgeY}, ${bs.z}) scale=${bs.scale} bankH=${bs.bankH}`);
  } else {
    ow.instances.push(obj);
    console.log(`Added bridge ${bs.matchLabel}: (${bs.x}, y=${bridgeY}, ${bs.z}) scale=${bs.scale} bankH=${bs.bankH}`);
  }
}

// Move submerged dry-land props cleanly onto adjacent dry riverbanks (zero lanterns/logs standing in water!)
const riverShrine = ow.instances[517];
if (riverShrine && riverShrine.asset === 'terrain_stone_shrine_wayside') {
  riverShrine.x = 135.2;
  riverShrine.z = 148.2;
  riverShrine.y = Number((ow.height[148 * W + 135] ?? 2.4).toFixed(2));
  console.log(`Moved submerged wayside shrine [517] to dry bridgehead bank (${riverShrine.x}, y=${riverShrine.y}, ${riverShrine.z})`);
}
const abbeyLog = ow.instances[479];
if (abbeyLog && abbeyLog.asset === 'prop_fallen_log_stump') {
  abbeyLog.x = 164.2;
  abbeyLog.z = 82.8;
  abbeyLog.y = Number((ow.height[83 * W + 164] ?? 7.4).toFixed(2));
  console.log(`Moved submerged abbey fallen log [479] to open flat meadow (${abbeyLog.x}, y=${abbeyLog.y}, ${abbeyLog.z})`);
}

// Also clean up old "Crypt Trail" labels on hillside roses/talus so hover doesn't spoil the crypt!
for (const inst of ow.instances) {
  if (inst.label === 'Crypt Approach West Talus') inst.label = 'Château Hillside West Talus';
  if (inst.label === 'Crypt Approach Bedrock Shelf') inst.label = 'Château Hillside Bedrock Shelf';
  if (inst.label === 'Crypt Trail Wild Roses') inst.label = 'Château Hillside Wild Roses';
}

// Move rock_snow_capped_alpine_tor at (86.2, 26.8) slightly west to (85.2, 27.6) and keep NW trail clear around (82..83, 22..32)
const nwTor = ow.instances.find((inst) => inst.label === 'Château West Snow Tor');
if (nwTor) {
  nwTor.x = 87.2;
  nwTor.z = 26.8;
}
const nwPine = ow.instances.find((inst) => inst.label === 'Château NW Windswept Pine');
if (nwPine) {
  nwPine.x = 79.6;
  nwPine.z = 29.5;
}
const wRidge = ow.instances.find((inst) => inst.label === 'Château West Slate Ridge');
if (wRidge) {
  wRidge.x = 81.2;
  wRidge.z = 33.2;
}

// 3. Classify every asset for exact collision rasterization (ALL 148 static assets accounted for!)
const WALKABLE_ASSETS = new Set([
  'kit_stone_staircase_wide',
  'terrain_stone_bridge',
  'kit_stepping_stone_ford',
  'dng_crypt_ritual_floor_dais',
  'prop_mine_rail_track',
  'dng_mine_rail_curve_switch',
  'kit_wheat_field_patch',
  'kit_blight_briar_patch',
  'dng_mine_wooden_pier',
  'foliage_sunlit_meadow_wildflowers',
  'foliage_woodland_fern_moss_cluster',
  'foliage_lavender_herb_patch',
  'foliage_river_reeds_lilies',
  'prop_dungeon_rubble_bones',
  'dng_crypt_south_gate_wall', // portal exit archway
]);

// Pass-through archways/gateways: ONLY block the two side piers, NEVER the center walk corridor!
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
  if (
    asset.startsWith('fantasy_') ||
    asset.startsWith('npc_') ||
    asset.startsWith('enemy_') ||
    WALKABLE_ASSETS.has(asset)
  ) {
    return 'none';
  }
  if (GATEWAY_ARCH_ASSETS.has(asset)) return 'arch_piers';
  if (asset === 'kit_abbey_cloister_arcade') return 'cloister_walls';
  if (asset === 'kit_standing_stone_ring') return 'stone_ring';
  if (
    asset.startsWith('tree_') ||
    asset === 'terrain_pine_cluster' ||
    asset === 'terrain_oak_wheat' ||
    asset === 'terrain_autumn_birch' ||
    asset === 'kit_weeping_willow_tree'
  ) {
    return 'trunk';
  }
  return 'obb';
}

// Exact Three.js rotation.y = +yaw world-to-local inverse transform:
// Forward: dx = lx*cos(yaw) + lz*sin(yaw), dz = -lx*sin(yaw) + lz*cos(yaw)
// Inverse: lx = dx*cos(yaw) - dz*sin(yaw), lz =  dx*sin(yaw) + dz*cos(yaw)
function worldToLocalXZ(dx, dz, yaw) {
  const c = Math.cos(yaw || 0);
  const s = Math.sin(yaw || 0);
  return [dx * c - dz * s, dx * s + dz * c];
}

function isBaseTerrainWalkable(zone, gx, gz, bridgeMask) {
  const Wz = zone.width, Dz = zone.depth;
  if (gx < 1 || gz < 1 || gx >= Wz - 1 || gz >= Dz - 1) return false;
  const idx = gz * Wz + gx;
  if (bridgeMask[idx]) return true;
  const h = zone.height[idx];
  const tt = zone.tileType[idx];
  if (tt === 8) return false;
  if (zone.id === 'overworld' && (h < zone.waterLevel - 0.15 || h > 19.5)) return false;
  if (zone.id !== 'overworld' && (tt === 12 || tt === 13 || tt === 15 || h > 2.2)) return false;
  return true;
}

function buildBridgeMask(zone) {
  const Wz = zone.width, Dz = zone.depth;
  const mask = new Uint8Array(Wz * Dz);
  for (const inst of zone.instances) {
    const a = inst.asset.toLowerCase();
    const l = (inst.label || '').toLowerCase();
    if (a.includes('bridge') || a.includes('ford') || l.includes('bridge')) {
      const sc = inst.scale || 1;
      const yaw = inst.yaw || 0;
      const halfLen = 2.35 * sc;
      const halfW = 1.25 * sc;
      const rad = Math.ceil(Math.hypot(halfLen, halfW) + 1);
      for (let z = Math.max(0, Math.floor(inst.z - rad)); z <= Math.min(Dz - 1, Math.ceil(inst.z + rad)); z++) {
        for (let x = Math.max(0, Math.floor(inst.x - rad)); x <= Math.min(Wz - 1, Math.ceil(inst.x + rad)); x++) {
          const [lx, lz] = worldToLocalXZ(x - inst.x, z - inst.z, yaw);
          if (Math.abs(lx) <= halfLen && Math.abs(lz) <= halfW) {
            mask[z * Wz + x] = 1;
          }
        }
      }
    }
  }
  return mask;
}

// Ground-level walkable pickups ONLY (books & herbs — NOT solid bounty boards, casks, ore veins, or braziers!)
const WALKABLE_PICKUP_COORDS = {
  overworld: [
    [94, 48], [38, 38], [31, 31], [87, 96], [24, 161], [44, 152], [26, 89], [33, 92],
    [154, 150], [158, 104], [162, 32], [157, 38], [96, 141], [89, 144], [106, 142],
    [100, 150], [96, 136], [37, 35], [76, 68], [52, 146], [95, 97],
  ],
  dungeon_mines: [[9, 22]],
  dungeon_crypt: [],
};

// All pickups (for reachability check within interactRadius=2.6!)
const ALL_PICKUP_COORDS = {
  overworld: [
    [94, 48], [38, 38], [31, 31], [87, 96], [24, 161], [44, 152], [26, 89], [33, 92],
    [154, 150], [158, 104], [162, 32], [157, 38], [96, 141], [89, 144], [106, 142],
    [86.8, 154.6], [100, 150], [96, 136], [37, 35], [76, 68], [52, 146], [95, 97],
    [157, 155], [90.4, 142.4],
  ],
  dungeon_mines: [[9, 22], [7.5, 18.2]],
  dungeon_crypt: [[14, 16], [13, 16], [15, 16]],
};

function buildZoneBlockedTiles(zone) {
  const Wz = zone.width, Dz = zone.depth;
  const mask = new Uint8Array(Wz * Dz);
  const bridgeMask = buildBridgeMask(zone);

  // Track walkable staircase inner steps & bridge deck corridors so neighboring walls don't spill onto stairs/bridges
  const corridorClear = new Uint8Array(Wz * Dz);
  for (const inst of zone.instances) {
    if (
      inst.asset === 'kit_stone_staircase_wide' ||
      inst.asset === 'terrain_stone_bridge' ||
      inst.asset === 'kit_stepping_stone_ford'
    ) {
      const b = boundsMap.get(inst.asset) || { minX: -1.5, maxX: 1.5, minZ: -1.5, maxZ: 1.5 };
      const sc = inst.scale || 1;
      const isStair = inst.asset === 'kit_stone_staircase_wide';
      const hw = isStair ? 0.92 * sc : Math.max(Math.abs(b.minX), Math.abs(b.maxX)) * sc + 0.5;
      const hd = isStair ? 1.85 * sc : Math.max(Math.abs(b.minZ), Math.abs(b.maxZ)) * sc + 0.7;
      const r = Math.ceil(Math.hypot(hw, hd) + 1);
      for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(Dz - 2, Math.ceil(inst.z + r)); gz++) {
        for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(Wz - 2, Math.ceil(inst.x + r)); gx++) {
          const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, inst.yaw || 0);
          if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) {
            corridorClear[gz * Wz + gx] = 1;
          }
        }
      }
    }
  }

  for (const inst of zone.instances) {
    const mode = getCollisionMode(inst.asset);
    if (mode === 'none') continue;
    const b = boundsMap.get(inst.asset) || { minX: -0.6, maxX: 0.6, minY: 0, maxY: 1, minZ: -0.6, maxZ: 0.6 };
    const sc = inst.scale || 1;
    const yaw = inst.yaw || 0;

    if (mode === 'trunk') {
      // Guaranteed >= 0.76m so NO tree trunk can ever fall between integer grid points (max corner dist = 0.707m)!
      const rad = Math.max(0.76, Math.min(1.02, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * sc * 0.28));
      const r = Math.ceil(rad + 1);
      for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(Dz - 2, Math.ceil(inst.z + r)); gz++) {
        for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(Wz - 2, Math.ceil(inst.x + r)); gx++) {
          if (Math.hypot(gx - inst.x, gz - inst.z) <= rad) {
            mask[gz * Wz + gx] = 1;
          }
        }
      }
      continue;
    }

    if (mode === 'arch_piers') {
      // Block ONLY the left & right side piers, keep middle arch corridor 100% walkable!
      const isColonnade = inst.asset === 'dng_mine_roman_colonnade';
      const pad = isColonnade ? 0.06 : 0.22;
      const lx0 = b.minX * sc - pad, lx1 = b.maxX * sc + pad;
      const lz0 = b.minZ * sc - pad, lz1 = b.maxZ * sc + pad;
      const spanX = lx1 - lx0;
      const pierW = isColonnade ? 0.65 : Math.max(0.85, spanX * 0.28);
      const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
      for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(Dz - 2, Math.ceil(inst.z + r)); gz++) {
        for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(Wz - 2, Math.ceil(inst.x + r)); gx++) {
          const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
          if (lz >= lz0 && lz <= lz1) {
            if ((lx >= lx0 && lx <= lx0 + pierW) || (lx <= lx1 && lx >= lx1 - pierW)) {
              mask[gz * Wz + gx] = 1;
            }
          }
        }
      }
      continue;
    }

    if (mode === 'stone_ring') {
      // Block the outer standing stone monolith ring, keeping center & front entry open for Hearth-Stone interaction!
      const rIn = 1.55 * sc;
      const rOut = 2.65 * sc;
      const r = Math.ceil(rOut + 1);
      for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(Dz - 2, Math.ceil(inst.z + r)); gz++) {
        for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(Wz - 2, Math.ceil(inst.x + r)); gx++) {
          const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
          const dist = Math.hypot(lx, lz);
          const inFrontGap = lz > 0.6 * sc && Math.abs(lx) < 1.25 * sc;
          if (dist >= rIn && dist <= rOut && !inFrontGap) {
            mask[gz * Wz + gx] = 1;
          }
        }
      }
      continue;
    }

    if (mode === 'cloister_walls') {
      // Sunken Abbey Cloister Arcade: block outer stone walls with hero padding, keep inner courtyard open
      const lx0 = b.minX * sc - 0.2, lx1 = b.maxX * sc + 0.2;
      const lz0 = b.minZ * sc - 0.2, lz1 = b.maxZ * sc + 0.2;
      const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
      for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(Dz - 2, Math.ceil(inst.z + r)); gz++) {
        for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(Wz - 2, Math.ceil(inst.x + r)); gx++) {
          const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
          const inBox = lx >= lx0 && lx <= lx1 && lz >= lz0 && lz <= lz1;
          const onOuterRim = inBox && (lx >= lx1 - 1.15 || lz <= lz0 + 1.15);
          if (onOuterRim) mask[gz * Wz + gx] = 1;
        }
      }
      continue;
    }

    // Standard SOLID_OBB: exact rotated bounding box EXPANDED by hero base clearance radius!
    const isBuilding = inst.asset.startsWith('bldg_') || [
      'terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill',
      'terrain_chateau_ruin', 'terrain_watchtower', 'kit_mill_waterfall_weir',
      'kit_watch_chapel_knoll', 'kit_abbey_rose_window_wall',
    ].includes(inst.asset);
    const isWall =
      inst.asset.includes('wall') ||
      inst.asset.includes('fence') ||
      inst.asset.includes('palisade') ||
      inst.asset.includes('barricade') ||
      inst.asset.includes('parapet') ||
      inst.asset.includes('hedge') ||
      inst.asset.startsWith('dng_');
    const isRock =
      inst.asset.startsWith('rock_') ||
      inst.asset.includes('boulder') ||
      inst.asset.includes('cliff') ||
      inst.asset.includes('cave');

    // Positive outward padding = hero base clearance so characters NEVER clip into benches, carts, stalls, walls, or houses!
    // In compact underground dungeons, use tighter padding (0.12m) so narrow mine galleries stay navigable.
    const isDungeon = zone.id !== 'overworld';
    const pad = isDungeon
      ? (isWall ? 0.14 : 0.10)
      : (isWall ? 0.24 : isBuilding ? 0.24 : isRock ? 0.14 : 0.28);
    let lx0 = b.minX * sc - pad;
    let lx1 = b.maxX * sc + pad;
    let lz0 = b.minZ * sc - pad;
    let lz1 = b.maxZ * sc + pad;

    // Guarantee minHalf >= 0.64m so NO slim prop/fence/signpost straddling .5 can slip between integer tile centers!
    const minHalf = isDungeon ? 0.56 : (isWall ? 0.68 : 0.64);
    if (lx1 - lx0 < minHalf * 2) {
      const mx = (b.minX + b.maxX) * 0.5 * sc;
      lx0 = mx - minHalf;
      lx1 = mx + minHalf;
    }
    if (lz1 - lz0 < minHalf * 2) {
      const mz = (b.minZ + b.maxZ) * 0.5 * sc;
      lz0 = mz - minHalf;
      lz1 = mz + minHalf;
    }

    const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
    let hits = 0;
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(Dz - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(Wz - 2, Math.ceil(inst.x + r)); gx++) {
        const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
        if (lx >= lx0 && lx <= lx1 && lz >= lz0 && lz <= lz1) {
          mask[gz * Wz + gx] = 1;
          hits++;
        }
      }
    }
    if (hits === 0) {
      const rx = Math.max(1, Math.min(Wz - 2, Math.round(inst.x)));
      const rz = Math.max(1, Math.min(Dz - 2, Math.round(inst.z)));
      mask[rz * Wz + rx] = 1;
    }
  }

  // Clear staircases / bridges so neighboring retaining walls never block stair treads or bridge decks
  for (let i = 0; i < mask.length; i++) {
    if (corridorClear[i]) mask[i] = 0;
  }

  // Guarantee tile directly under hero spawn, key corridors, walkable floor pickups, NPCs & enemies is unblocked
  const mustClearPts = [];
  if (zone.id === 'overworld') {
    mustClearPts.push([96, 51], [95, 52], [97, 52], [96, 48], [96, 44], [96, 42], [96, 38]);
    // Hidden Château back-cleft trail waypoints (from upper terrace through west cliff arch to back cleft (83, 22))
    mustClearPts.push(
      [94, 39], [92, 38], [90, 37], [88, 36], [87, 35], [86, 34], [85, 33],
      [84, 32], [83, 31], [82, 30], [82, 29], [82, 28], [82, 27], [82, 26],
      [82, 25], [82, 24], [83, 23], [83, 22], [84, 22]
    );
  } else {
    mustClearPts.push([14, 22], [13, 22], [15, 22], [14, 21], [14, 17], [14, 14]);
  }
  for (const [px, pz] of WALKABLE_PICKUP_COORDS[zone.id] || []) {
    mustClearPts.push([Math.round(px), Math.round(pz)]);
  }
  for (const inst of zone.instances) {
    if (inst.asset.startsWith('npc_') || inst.asset.startsWith('enemy_') || inst.asset.startsWith('fantasy_')) {
      const rx = Math.max(1, Math.min(Wz - 2, Math.round(inst.x)));
      const rz = Math.max(1, Math.min(Dz - 2, Math.round(inst.z)));
      const groundH = zone.height[rz * Wz + rx] ?? 0;
      // Never punch walkable holes through city walls for elevated wall-top sentry guards!
      if (inst.y > groundH + 1.2) continue;
      mustClearPts.push([rx, rz]);
    }
  }

  for (const [cx, cz] of mustClearPts) {
    if (cx >= 1 && cz >= 1 && cx < Wz - 1 && cz < Dz - 1) {
      mask[cz * Wz + cx] = 0;
    }
  }

  // STRICT PENETRATION AUDIT: verify ZERO walkable tiles sit inside the raw 3D bounding box of ANY solid prop/bench/cart/stall/wall!
  let zeroTileSolidCount = 0;
  let propPenetrationCount = 0;
  const penetrationSamples = [];
  for (let idxInst = 0; idxInst < zone.instances.length; idxInst++) {
    const inst = zone.instances[idxInst];
    const mode = getCollisionMode(inst.asset);
    if (mode !== 'obb') continue;
    const b = boundsMap.get(inst.asset);
    if (!b) continue;
    const sc = inst.scale || 1;
    const yaw = inst.yaw || 0;
    const lx0 = b.minX * sc, lx1 = b.maxX * sc;
    const lz0 = b.minZ * sc, lz1 = b.maxZ * sc;
    const r = Math.ceil(Math.hypot(Math.max(Math.abs(lx0), Math.abs(lx1)), Math.max(Math.abs(lz0), Math.abs(lz1))) + 1);
    let blockedHere = 0;
    for (let gz = Math.max(1, Math.floor(inst.z - r)); gz <= Math.min(Dz - 2, Math.ceil(inst.z + r)); gz++) {
      for (let gx = Math.max(1, Math.floor(inst.x - r)); gx <= Math.min(Wz - 2, Math.ceil(inst.x + r)); gx++) {
        const [lx, lz] = worldToLocalXZ(gx - inst.x, gz - inst.z, yaw);
        if (lx >= lx0 - 0.1 && lx <= lx1 + 0.1 && lz >= lz0 - 0.1 && lz <= lz1 + 0.1) {
          if (mask[gz * Wz + gx]) {
            blockedHere++;
          } else if (!corridorClear[gz * Wz + gx]) {
            propPenetrationCount++;
            if (penetrationSamples.length < 12) {
              penetrationSamples.push(`${inst.asset}[${idxInst}]@(${inst.x},${inst.z}) penetrated at (${gx},${gz})`);
            }
          }
        }
      }
    }
    if (blockedHere === 0) zeroTileSolidCount++;
  }

  // BFS reachability verification from zone spawn!
  const spawn = zone.id === 'overworld' ? [96, 51] : [14, 22];
  const visited = new Uint8Array(Wz * Dz);
  const q = [spawn[1] * Wz + spawn[0]];
  visited[q[0]] = 1;
  const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
  for (let head = 0; head < q.length; head++) {
    const cur = q[head];
    const cx = cur % Wz, cz = (cur - cx) / Wz;
    const ch = zone.height[cur];
    for (const [dx, dz] of dirs) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 1 || nz < 1 || nx >= Wz - 1 || nz >= Dz - 1) continue;
      const nIdx = nz * Wz + nx;
      if (visited[nIdx] || mask[nIdx]) continue;
      if (!isBaseTerrainWalkable(zone, nx, nz, bridgeMask)) continue;
      // No diagonal corner-cutting
      if (dx !== 0 && dz !== 0 && (mask[cz * Wz + nx] || mask[nz * Wz + cx])) continue;
      const nh = zone.height[nIdx];
      if (Math.abs(nh - ch) > 1.75) continue;
      visited[nIdx] = 1;
      q.push(nIdx);
    }
  }

  // Check reachability of ALL regions, NPCs, Hearths, pickups, chests, and enterable building doorways!
  const checkPoints = [];
  if (zone.id === 'overworld') {
    for (const r of world.regions.filter((rg) => rg.zone === 'overworld')) {
      checkPoints.push({ name: `Region:${r.id}`, x: Math.round(r.cam.x), z: Math.round(r.cam.z), rad: 3 });
    }
    checkPoints.push({ name: 'HiddenCryptApproach', x: 83, z: 22, rad: 2 });
    checkPoints.push({ name: 'SilverMinePortal', x: 165, z: 156, rad: 3 });
  }
  for (const [px, pz] of ALL_PICKUP_COORDS[zone.id] || []) {
    checkPoints.push({ name: `Pickup(${px},${pz})`, x: Math.round(px), z: Math.round(pz), rad: 2 });
  }
  for (const inst of zone.instances) {
    if (inst.asset === 'terrain_hearth_stone' || inst.asset === 'terrain_loot_chest') {
      checkPoints.push({ name: inst.label || inst.asset, x: Math.round(inst.x), z: Math.round(inst.z), rad: 3 });
    } else if (inst.asset.startsWith('npc_') && inst.asset !== 'npc_sheep_flock') {
      checkPoints.push({ name: inst.label || inst.asset, x: Math.round(inst.x), z: Math.round(inst.z), rad: 2 });
    } else if (inst.asset.startsWith('bldg_') || ['terrain_cottage','terrain_tavern_inn','terrain_smithy_forge','terrain_watermill','terrain_watchtower'].includes(inst.asset)) {
      const doorX = inst.x + Math.sin(inst.yaw || 0) * 2.8;
      const doorZ = inst.z + Math.cos(inst.yaw || 0) * 2.8;
      checkPoints.push({ name: `Door:${inst.label || inst.asset}`, x: Math.round(doorX), z: Math.round(doorZ), rad: 3 });
    }
  }

  const unreachable = [];
  for (const pt of checkPoints) {
    const rad = pt.rad || 2;
    let ok = false;
    for (let dz = -rad; dz <= rad && !ok; dz++) {
      for (let dx = -rad; dx <= rad && !ok; dx++) {
        const tx = pt.x + dx, tz = pt.z + dz;
        if (tx >= 0 && tz >= 0 && tx < Wz && tz < Dz && visited[tz * Wz + tx]) ok = true;
      }
    }
    if (!ok) unreachable.push(pt);
  }

  const blockedList = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) blockedList.push(i);
  zone.blockedTiles = blockedList;

  console.log(
    `ZONE ${zone.id}: blockedTiles=${blockedList.length} / ${Wz * Dz} (${((blockedList.length / (Wz * Dz)) * 100).toFixed(1)}%) | reachableTiles=${q.length} | zeroTileSolids=${zeroTileSolidCount} | propPenetrations=${propPenetrationCount} | unreachableTargets=${unreachable.length}`
  );
  if (penetrationSamples.length > 0) {
    console.log('  PENETRATION_SAMPLES:', penetrationSamples);
  }
  if (unreachable.length > 0) {
    console.log('  UNREACHABLE:', unreachable);
  }
  return unreachable;
}

let totalUnreachable = 0;
for (const z of Object.values(world.zones)) {
  totalUnreachable += buildZoneBlockedTiles(z).length;
}

fs.writeFileSync(WORLD_PATH, JSON.stringify(world));
console.log(`SAVED ${WORLD_PATH} | totalUnreachable=${totalUnreachable}`);
