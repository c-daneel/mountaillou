import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const worldPath = path.join(root, 'world', 'world_data.json');
const modelsDir = path.join(root, 'models');

const world = JSON.parse(fs.readFileSync(worldPath, 'utf8'));

function inspectGlbBounds(filePath) {
  const buf = fs.readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const m of gltf.meshes || []) {
    for (const p of m.primitives || []) {
      const idx = p.attributes?.POSITION;
      if (idx !== undefined) {
        const acc = gltf.accessors[idx];
        if (acc?.min && acc?.max) {
          minX = Math.min(minX, acc.min[0]);
          minY = Math.min(minY, acc.min[1]);
          minZ = Math.min(minZ, acc.min[2]);
          maxX = Math.max(maxX, acc.max[0]);
          maxY = Math.max(maxY, acc.max[1]);
          maxZ = Math.max(maxZ, acc.max[2]);
        }
      }
    }
  }
  return { minX, minY, minZ, maxX, maxY, maxZ, w: maxX - minX, h: maxY - minY, d: maxZ - minZ };
}

const boundsCache = {};
for (const f of fs.readdirSync(modelsDir)) {
  if (f.endsWith('.glb')) {
    boundsCache[f.replace(/\.glb$/, '')] = inspectGlbBounds(path.join(modelsDir, f));
  }
}

function getBilinearH(zone, x, z) {
  const W = zone.width, D = zone.depth;
  const cx = Math.max(0, Math.min(W - 1.001, x));
  const cz = Math.max(0, Math.min(D - 1.001, z));
  const x0 = Math.floor(cx), z0 = Math.floor(cz);
  const fx = cx - x0, fz = cz - z0;
  const h00 = zone.height[z0 * W + x0] ?? 0;
  const h10 = zone.height[z0 * W + x0 + 1] ?? 0;
  const h01 = zone.height[(z0 + 1) * W + x0] ?? 0;
  const h11 = zone.height[(z0 + 1) * W + x0 + 1] ?? 0;
  return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
}

const SKIP_GROUND_CHECK = new Set([
  'terrain_stone_bridge',
  'terrain_river_rowboat',
  'prop_wooden_dock_pier',
  'terrain_cliff_arch',
  'terrain_city_wall',
  'kit_city_wall_catwalk',
  'kit_city_wall_stairs',
  'kit_retaining_wall_straight',
  'kit_retaining_wall_curved',
  'kit_stone_staircase_wide',
  'prop_stone_retaining_steps',
  'kit_limestone_cliff_face',
  'kit_limestone_cave_den',
  'kit_cliff_crypt_grate',
  'kit_mill_waterfall_weir',
  'kit_river_cascade_falls',
  'kit_stepping_stone_ford',
  'foliage_river_reeds_lilies',
  'prop_mine_timber_support',
  'prop_crypt_iron_gate',
  'prop_mine_rail_track',
  'dng_mine_rail_curve_switch',
  'dng_mine_cavern_wall_straight',
  'dng_mine_cavern_wall_adit',
  'dng_mine_cavern_corner',
  'dng_crypt_wall_gallery',
  'dng_crypt_gallery_stairs',
  'dng_crypt_rose_apse',
  'dng_crypt_south_gate_wall',
  'dng_crypt_ritual_floor_dais',
]);

const SKIP_CLIP_PAIRS = (a, b) => {
  // Walk-through arches, rails, floor medallions, hollow rings, and modular interlocking wall shells are allowed to meet neighbors
  const passThrough = new Set([
    'prop_mine_rail_track',
    'dng_mine_rail_curve_switch',
    'prop_mine_timber_support',
    'prop_crypt_iron_gate',
    'terrain_cliff_arch',
    'prop_dungeon_rubble_bones',
    'prop_wildflower_bush_cluster',
    'prop_stone_retaining_steps',
    'kit_stone_staircase_wide',
    'kit_standing_stone_ring',
    'kit_blight_briar_patch',
    'dng_crypt_ritual_floor_dais',
    'dng_mine_roman_colonnade',
    'kit_limestone_cliff_face',
  ]);
  if (passThrough.has(a) || passThrough.has(b) || a.startsWith('foliage_') || b.startsWith('foliage_')) return true;
  const wallSet = new Set([
    'terrain_city_wall', 'terrain_city_corner_tower', 'terrain_city_gate',
    'kit_city_wall_catwalk', 'kit_city_wall_stairs',
    'kit_retaining_wall_straight', 'kit_retaining_wall_curved',
    'kit_palisade_wall_gate', 'kit_palisade_corner',
    'kit_iron_cemetery_fence', 'kit_ridge_parapet_wall',
    'dng_mine_cavern_wall_straight', 'dng_mine_cavern_wall_adit', 'dng_mine_cavern_corner', 'terrain_mine_entrance',
    'dng_crypt_wall_gallery', 'dng_crypt_gallery_stairs', 'dng_crypt_rose_apse', 'dng_crypt_south_gate_wall', 'terrain_loot_chest',
  ]);
  if (wallSet.has(a) && wallSet.has(b)) return true;
  if ((a === 'prop_stone_wall_hedge' && b === 'prop_stone_wall_hedge') ||
      (a === 'prop_timber_fence_pen' && b === 'prop_timber_fence_pen')) return true;
  if (a === 'prop_crypt_wall_alcove' && b === 'prop_crypt_wall_alcove') return true;
  return false;
};

const round2 = (n) => Math.round(n * 100) / 100;

const overhangs = [];
const buried = [];
const clips = [];
const missingGlb = [];

for (const [zName, zone] of Object.entries(world.zones)) {
  const insts = zone.instances;
  const boxes = [];

  for (let i = 0; i < insts.length; i++) {
    const inst = insts[i];
    const b = boundsCache[inst.asset];
    if (!b) {
      missingGlb.push({ zone: zName, idx: i, asset: inst.asset });
      continue;
    }

    const sc = inst.scale || 1;
    const cos = Math.cos(inst.yaw || 0);
    const sin = Math.sin(inst.yaw || 0);
    const hw = b.w * 0.44 * sc; // inner footprint excluding tiny roof eaves/branches
    const hd = b.d * 0.44 * sc;

    // 1. Strict 4-corner + center ground contact check (using exact runtime bilinear height!)
    const centerH = getBilinearH(zone, inst.x, inst.z);
    if (!SKIP_GROUND_CHECK.has(inst.asset) && !(inst.asset === 'npc_city_guard' && inst.label && inst.label.includes('Rampart')) && !(zName !== 'overworld' && inst.asset === 'enemy_river_wraith')) {
      const samplePts = [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ];
      let maxDrop = 0;
      let maxRise = 0;
      for (const [lx, lz] of samplePts) {
        const wx = inst.x + lx * cos + lz * sin;
        const wz = inst.z - lx * sin + lz * cos;
        const ch = getBilinearH(zone, wx, wz);
        const drop = centerH - ch; // positive means corner hangs above ground!
        const rise = ch - centerH; // positive means corner sinks into uphill slope!
        if (drop > maxDrop) maxDrop = drop;
        if (rise > maxRise) maxRise = rise;
      }
      const isBldg = inst.asset.startsWith('bldg_') || ['terrain_cottage', 'terrain_watermill', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_chateau_ruin', 'terrain_abbey_cloister', 'terrain_watchtower', 'terrain_ruined_shrine'].includes(inst.asset);
      const dropThresh = isBldg ? 0.38 : 0.55;
      const riseThresh = isBldg ? 0.45 : 0.65;
      if (maxDrop > dropThresh) {
        overhangs.push({
          zone: zName, idx: i, asset: inst.asset, label: inst.label || '', region: inst.region,
          x: round2(inst.x), z: round2(inst.z), maxDrop: round2(maxDrop),
        });
      }
      if (maxRise > riseThresh) {
        buried.push({
          zone: zName, idx: i, asset: inst.asset, label: inst.label || '', region: inst.region,
          x: round2(inst.x), z: round2(inst.z), maxRise: round2(maxRise),
        });
      }
    }

    // Store tight core radius for collision check (ignoring foliage canopy overhang)
    const isFoliage = inst.asset.startsWith('tree_') || inst.asset === 'terrain_pine_cluster' || inst.asset === 'terrain_oak_wheat' || inst.asset === 'terrain_autumn_birch' || inst.asset === 'kit_weeping_willow_tree';
    const r = isFoliage ? 0.58 * sc : Math.min(2.0, Math.hypot(hw, hd) * 0.68);
    boxes.push({ i, inst, r });
  }

  // 2. Pairwise footprint clipping check
  for (let a = 0; a < boxes.length; a++) {
    for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a], B = boxes[b];
      if (SKIP_CLIP_PAIRS(A.inst.asset, B.inst.asset)) continue;
      // Rampart guards stand vertically above the city wall catwalk (y=3.78 vs y=1.0)
      if ((A.inst.asset === 'npc_city_guard' && A.inst.label && A.inst.label.includes('Rampart')) || (B.inst.asset === 'npc_city_guard' && B.inst.label && B.inst.label.includes('Rampart'))) continue;
      // Adjacent golden wheat parcels are designed to tile cleanly together
      if (A.inst.asset === 'kit_wheat_field_patch' && B.inst.asset === 'kit_wheat_field_patch') continue;
      // Skip static showcase fantasy_* heroes since runtime replaces them with player party
      if (A.inst.asset.startsWith('fantasy_') || B.inst.asset.startsWith('fantasy_')) continue;
      const d = Math.hypot(A.inst.x - B.inst.x, A.inst.z - B.inst.z);
      const minD = (A.r + B.r) * 0.72;
      if (d < minD) {
        clips.push({
          zone: zName,
          region: A.inst.region,
          a: `${A.inst.asset}(${A.inst.label || ''})@${round2(A.inst.x)},${round2(A.inst.z)}`,
          b: `${B.inst.asset}(${B.inst.label || ''})@${round2(B.inst.x)},${round2(B.inst.z)}`,
          dist: round2(d),
          minD: round2(minD),
        });
      }
    }
  }
}

console.log(
  JSON.stringify(
    {
      totalGlbs: Object.keys(boundsCache).length,
      missingGlb: missingGlb.length,
      overhangsCount: overhangs.length,
      buriedCount: buried.length,
      clipsCount: clips.length,
      overhangs: overhangs.slice(0, 35),
      buried: buried.slice(0, 25),
      clips: clips.slice(0, 35),
    },
    null,
    2
  )
);
