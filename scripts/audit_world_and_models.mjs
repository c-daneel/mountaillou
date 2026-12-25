import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const worldPath = path.join(root, 'world', 'world_data.json');
const modelsDir = path.join(root, 'models');

const world = JSON.parse(fs.readFileSync(worldPath, 'utf8'));

// Parse GLB JSON header to extract exact bounding boxes & primitive/material counts!
function inspectGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8');
  const gltf = JSON.parse(jsonStr);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let tris = 0;

  for (const mesh of gltf.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const posAccIdx = prim.attributes?.POSITION;
      if (posAccIdx !== undefined) {
        const acc = gltf.accessors[posAccIdx];
        if (acc?.min && acc?.max) {
          minX = Math.min(minX, acc.min[0]);
          minY = Math.min(minY, acc.min[1]);
          minZ = Math.min(minZ, acc.min[2]);
          maxX = Math.max(maxX, acc.max[0]);
          maxY = Math.max(maxY, acc.max[1]);
          maxZ = Math.max(maxZ, acc.max[2]);
        }
      }
      if (prim.indices !== undefined) {
        tris += Math.round((gltf.accessors[prim.indices]?.count || 0) / 3);
      }
    }
  }

  return {
    sizeKB: Math.round(buf.length / 1024),
    meshes: (gltf.meshes || []).length,
    materials: (gltf.materials || []).length,
    tris,
    min: [round2(minX), round2(minY), round2(minZ)],
    max: [round2(maxX), round2(maxY), round2(maxZ)],
    size: [round2(maxX - minX), round2(maxY - minY), round2(maxZ - minZ)],
  };
}

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const glbFiles = fs.readdirSync(modelsDir).filter((f) => f.endsWith('.glb')).sort();
const glbInfo = {};
const modelIssues = [];

for (const f of glbFiles) {
  const id = f.replace(/\.glb$/, '');
  const info = inspectGlb(path.join(modelsDir, f));
  glbInfo[id] = info;

  if (info.min[1] !== null && Math.abs(info.min[1]) > 0.15) {
    modelIssues.push({ id, issue: `Not grounded at Y=0 (minY=${info.min[1]})`, info });
  }
  if (info.tris === 0) {
    modelIssues.push({ id, issue: 'Zero triangles!', info });
  }
  if (info.sizeKB > 3500) {
    modelIssues.push({ id, issue: `Heavy GLB file (${info.sizeKB} KB, ${info.tris} tris)`, info });
  }
}

console.log('=== WATERMILL GLB EXACT BOUNDS ===');
console.log('terrain_watermill:', glbInfo.terrain_watermill);
console.log('bldg_ferryman_tollhouse:', glbInfo.bldg_ferryman_tollhouse);
console.log('terrain_stone_bridge:', glbInfo.terrain_stone_bridge);
console.log('terrain_cottage:', glbInfo.terrain_cottage);

// Inspect exact river channel around watermill (x=28..45, z=138..150)
const ow = world.zones.overworld;
function getH(zone, x, z) {
  const gx = Math.max(0, Math.min(zone.width - 1, Math.round(x)));
  const gz = Math.max(0, Math.min(zone.depth - 1, Math.round(z)));
  return zone.height[gz * zone.width + gx];
}
function getTT(zone, x, z) {
  const gx = Math.max(0, Math.min(zone.width - 1, Math.round(x)));
  const gz = Math.max(0, Math.min(zone.depth - 1, Math.round(z)));
  return zone.tileType[gz * zone.width + gx];
}

console.log('\n=== RIVER MAP AROUND WATERMILL (x=30..44, z=138..150) ===');
for (let z = 138; z <= 150; z++) {
  let row = `z=${String(z).padStart(3)}: `;
  for (let x = 30; x <= 44; x++) {
    const tt = getTT(ow, x, z);
    const ch = tt === 8 ? '~' : tt === 9 ? ',' : tt === 4 || tt === 5 ? '=' : tt === 3 ? 'w' : '.';
    row += ch + ' ';
  }
  console.log(row);
}

// Audit ALL 868 placements across overworld + dungeons!
const issues = {
  inWater: [],
  onRoadBlocking: [],
  steepSlope: [],
  floatingOrBuried: [],
  overlaps: [],
  dungeonWallClip: [],
};

const WATER_ALLOWED = new Set([
  'terrain_stone_bridge',
  'terrain_river_rowboat',
  'bldg_ferryman_tollhouse',
  'enemy_river_wraith',
]);

const IS_BUILDING = (a) =>
  a.startsWith('bldg_') ||
  [
    'terrain_cottage',
    'terrain_watermill',
    'terrain_tavern_inn',
    'terrain_smithy_forge',
    'terrain_chateau_ruin',
    'terrain_abbey_cloister',
    'terrain_watchtower',
    'terrain_ruined_shrine',
    'terrain_city_gate',
    'terrain_city_wall',
    'terrain_city_corner_tower',
    'terrain_mine_entrance',
  ].includes(a);

const IS_SOLID_PROP = (a) =>
  IS_BUILDING(a) ||
  [
    'terrain_pine_cluster',
    'terrain_oak_wheat',
    'terrain_autumn_birch',
    'terrain_boulder_outcrop',
    'terrain_stone_well',
    'terrain_hearth_stone',
    'terrain_market_stall',
    'terrain_merchant_wagon',
    'terrain_hay_cart',
    'terrain_camp_tent',
  ].includes(a);

for (const [zName, zone] of Object.entries(world.zones)) {
  const insts = zone.instances;
  for (let i = 0; i < insts.length; i++) {
    const inst = insts[i];
    const h = getH(zone, inst.x, inst.z);
    const tt = getTT(zone, inst.x, inst.z);
    const gInfo = glbInfo[inst.asset];
    const footR = gInfo ? Math.max(gInfo.size[0], gInfo.size[2]) * 0.5 * (inst.scale || 1) : 1.0;

    // 1. Floating or buried relative to ground heightmap
    if (Math.abs(inst.y - h) > 0.35 && inst.asset !== 'terrain_stone_bridge' && inst.asset !== 'terrain_cliff_arch') {
      issues.floatingOrBuried.push({
        zone: zName,
        idx: i,
        asset: inst.asset,
        label: inst.label,
        region: inst.region,
        x: inst.x,
        z: inst.z,
        instY: inst.y,
        groundH: round2(h),
        diff: round2(inst.y - h),
      });
    }

    if (zName === 'overworld') {
      // 2. Water check (center + footprint rim for buildings)
      if (!WATER_ALLOWED.has(inst.asset)) {
        let wet = tt === 8 || h < zone.waterLevel + 0.05;
        if (!wet && IS_BUILDING(inst.asset)) {
          // Check 4 corners at ~1.0u around building center
          const r = Math.min(1.1, footR * 0.65);
          for (const [dx, dz] of [
            [r, 0],
            [-r, 0],
            [0, r],
            [0, -r],
          ]) {
            if (getTT(zone, inst.x + dx, inst.z + dz) === 8) {
              wet = true;
              break;
            }
          }
        }
        if (wet) {
          issues.inWater.push({
            idx: i,
            asset: inst.asset,
            label: inst.label,
            region: inst.region,
            x: inst.x,
            z: inst.z,
            tt,
            h: round2(h),
          });
        }
      }

      // 3. Steep slope check for buildings & major props
      if (IS_BUILDING(inst.asset) && inst.asset !== 'terrain_city_wall' && inst.asset !== 'terrain_cliff_arch') {
        const r = Math.min(1.5, footR * 0.75);
        const hs = [
          getH(zone, inst.x + r, inst.z),
          getH(zone, inst.x - r, inst.z),
          getH(zone, inst.x, inst.z + r),
          getH(zone, inst.x, inst.z - r),
        ];
        const span = Math.max(...hs) - Math.min(...hs);
        if (span > 1.35) {
          issues.steepSlope.push({
            idx: i,
            asset: inst.asset,
            label: inst.label,
            region: inst.region,
            x: inst.x,
            z: inst.z,
            slopeSpan: round2(span),
          });
        }
      }

      // 4. Blocking roads (trees/boulders/buildings smack on road tiles 4 or 5)
      if (
        (tt === 4 || tt === 5) &&
        inst.asset !== 'terrain_stone_bridge' &&
        inst.asset !== 'terrain_cliff_arch' &&
        inst.asset !== 'terrain_city_gate' &&
        inst.asset !== 'terrain_road_signpost' &&
        !inst.asset.startsWith('npc_') &&
        !inst.asset.startsWith('enemy_') &&
        !inst.asset.startsWith('fantasy_') &&
        inst.asset !== 'terrain_merchant_wagon' &&
        inst.asset !== 'terrain_hay_cart'
      ) {
        issues.onRoadBlocking.push({
          idx: i,
          asset: inst.asset,
          label: inst.label,
          region: inst.region,
          x: inst.x,
          z: inst.z,
          tt,
        });
      }
    } else {
      // Dungeon wall clip check
      if (tt === 15 || h > 2.2) {
        issues.dungeonWallClip.push({
          zone: zName,
          idx: i,
          asset: inst.asset,
          label: inst.label,
          x: inst.x,
          z: inst.z,
          tt,
          h: round2(h),
        });
      }
    }
  }

  // 5. Overlap check between solid entities in same zone
  for (let i = 0; i < insts.length; i++) {
    const a = insts[i];
    if (!IS_SOLID_PROP(a.asset)) continue;
    const ga = glbInfo[a.asset];
    const ra = ga ? Math.min(2.1, Math.max(ga.size[0], ga.size[2]) * 0.42 * (a.scale || 1)) : 0.9;
    for (let j = i + 1; j < insts.length; j++) {
      const b = insts[j];
      if (a.asset === 'terrain_city_wall' && (b.asset === 'terrain_city_wall' || b.asset === 'terrain_city_corner_tower' || b.asset === 'terrain_city_gate')) continue;
      if (b.asset === 'terrain_city_wall' && (a.asset === 'terrain_city_corner_tower' || a.asset === 'terrain_city_gate')) continue;
      if (!IS_SOLID_PROP(b.asset) && !b.asset.startsWith('npc_') && !b.asset.startsWith('enemy_')) continue;
      const gb = glbInfo[b.asset];
      const rb = gb
        ? Math.min(2.1, Math.max(gb.size[0], gb.size[2]) * (IS_SOLID_PROP(b.asset) ? 0.42 : 0.35) * (b.scale || 1))
        : 0.6;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      const minSep = (ra + rb) * 0.72;
      if (d < minSep) {
        issues.overlaps.push({
          zone: zName,
          a: `${a.asset}(${a.label || ''}) @ ${a.x},${a.z}`,
          b: `${b.asset}(${b.label || ''}) @ ${b.x},${b.z}`,
          dist: round2(d),
          minSep: round2(minSep),
          region: a.region,
        });
      }
    }
  }
}

console.log('\n=== MODEL GEOMETRY AUDIT (96 GLBs) ===');
console.log('Total GLBs:', glbFiles.length, '| Model issues:', modelIssues.length);
console.log(JSON.stringify(modelIssues, null, 2));

console.log('\n=== WORLD PLACEMENT AUDIT SUMMARY ===');
console.log({
  inWater: issues.inWater.length,
  onRoadBlocking: issues.onRoadBlocking.length,
  steepSlope: issues.steepSlope.length,
  floatingOrBuried: issues.floatingOrBuried.length,
  overlaps: issues.overlaps.length,
  dungeonWallClip: issues.dungeonWallClip.length,
});

console.log('\n--- IN WATER ---', JSON.stringify(issues.inWater, null, 2));
console.log('\n--- ON ROAD BLOCKING ---', JSON.stringify(issues.onRoadBlocking, null, 2));
console.log('\n--- STEEP SLOPE ---', JSON.stringify(issues.steepSlope, null, 2));
console.log('\n--- FLOATING OR BURIED ---', JSON.stringify(issues.floatingOrBuried, null, 2));
console.log('\n--- OVERLAPS (first 40) ---', JSON.stringify(issues.overlaps.slice(0, 40), null, 2));
console.log('\n--- DUNGEON WALL CLIP ---', JSON.stringify(issues.dungeonWallClip, null, 2));
