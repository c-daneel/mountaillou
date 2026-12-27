import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const TMP_BUNDLE = path.join(ROOT, '.tmp_physics_audit.mjs');

const ENTRY_SRC = `
import { generateProceduralOverworld } from './src/world/ProceduralWorldGenerator';
import { getZonePhysics, HERO_RADIUS, HERO_NAV_RADIUS } from './src/world/WorldPhysics';
import { getTerrainHeightExact } from './src/engine/TabletopTerrain';
import { getAssetFootprint } from './src/world/footprints';

const SEEDS = [1308, 1321, 4242, 7777];
let totalFailures = 0;

function fail(seed, cat, msg) {
  totalFailures++;
  console.error(\`[FAIL][seed=\${seed}][\${cat}] \${msg}\`);
}

for (const seed of SEEDS) {
  const world = generateProceduralOverworld(seed);
  const zone = world.zones.overworld;
  const phys = getZonePhysics(zone);

  console.log(\`\\n=== SEED \${seed}: \${zone.instances.length} instances, \${phys.colliders.length} solid colliders, \${phys.walkSurfaces.length} walk surfaces ===\`);

  // 1. BRIDGE AUDIT
  const bridges = zone.instances
    .map((inst, i) => ({ inst, i }))
    .filter(({ inst }) => inst.asset === 'terrain_stone_bridge');
  let bridgeOk = 0;
  for (const { inst, i } of bridges) {
    const sc = inst.scale || 1;
    const yaw = inst.yaw || 0;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const toWorld = (lx, lz) => ({
      x: inst.x + lx * cosY + lz * sinY,
      z: inst.z - lx * sinY + lz * cosY,
    });

    // 1a. Pier grounding check
    const riverH = getTerrainHeightExact(zone, inst.x, inst.z);
    const pierBottom = inst.y - 1.55 * sc;
    if (pierBottom > riverH - 0.35) {
      fail(seed, 'BRIDGE_PIER', \`Bridge #\${i} at (\${inst.x.toFixed(1)},\${inst.z.toFixed(1)}) pierBottom=\${pierBottom.toFixed(2)} > riverH-0.35=(\${(riverH-0.35).toFixed(2)})\`);
    }

    // 1b. Centerline deck height & walkability
    let minDeckH = Infinity;
    for (let k = -5; k <= 5; k++) {
      const lx = (k / 5) * 2.0 * sc;
      const wp = toWorld(lx, 0);
      const gh = phys.groundH(wp.x, wp.z);
      if (gh < minDeckH) minDeckH = gh;
      if (!phys.isPointWalkable(wp.x, wp.z, HERO_NAV_RADIUS)) {
        const hitCol = phys.hitsSolidCollider(wp.x, wp.z, HERO_NAV_RADIUS);
        fail(seed, 'BRIDGE_WALK', \`Bridge #\${i} centerline lx=\${lx.toFixed(2)} at (\${wp.x.toFixed(1)},\${wp.z.toFixed(1)}) not walkable! hit=\${hitCol ? hitCol.asset + '@' + (hitCol.kind === 'circle' ? hitCol.x.toFixed(1)+','+hitCol.z.toFixed(1) : hitCol.cx.toFixed(1)+','+hitCol.cz.toFixed(1)) : 'none'}\`);
      }
    }
    if (minDeckH < zone.waterLevel + 0.50) {
      fail(seed, 'BRIDGE_DECK', \`Bridge #\${i} minDeckH=\${minDeckH.toFixed(2)} < waterLevel+0.50 (\${(zone.waterLevel+0.50).toFixed(2)})\`);
    }

    // 1c. A* traversal across bridge
    const pStart = toWorld(-3.2 * sc, 0);
    const pEnd = toWorld(3.2 * sc, 0);
    const path = phys.findWorldPath(pStart.x, pStart.z, pEnd.x, pEnd.z, 3000);
    if (path.length === 0) {
      fail(seed, 'BRIDGE_ASTAR', \`Bridge #\${i} failed A* across (\${pStart.x.toFixed(1)},\${pStart.z.toFixed(1)}) -> (\${pEnd.x.toFixed(1)},\${pEnd.z.toFixed(1)})\`);
    } else {
      for (const wp of path) {
        const h = phys.groundH(wp.x, wp.z);
        if (h < zone.waterLevel + 0.25) {
          let prevY = phys.groundH(pStart.x, pStart.z);
          let reason = 'ok';
          for (let k = 1; k <= 60; k++) {
            const t = k / 60;
            const px = pStart.x + (pEnd.x - pStart.x) * t;
            const pz = pStart.z + (pEnd.z - pStart.z) * t;
            const ny = phys.groundH(px, pz);
            const col = phys.hitsSolidCollider(px, pz, HERO_NAV_RADIUS);
            const wk = phys.isPointWalkable(px, pz, HERO_NAV_RADIUS);
            if (!wk || Math.abs(ny - prevY) > 0.42) {
              reason = \`t=\${t.toFixed(2)} @(\${px.toFixed(1)},\${pz.toFixed(1)}) wk=\${wk} dY=\${(ny-prevY).toFixed(2)} ny=\${ny.toFixed(2)} col=\${col?col.asset:'none'}\`;
              break;
            }
            prevY = ny;
          }
          fail(seed, 'BRIDGE_ASTAR_WET', \`Bridge #\${i} (@\${inst.x},\${inst.z} sc=\${sc}) A* wp (\${wp.x.toFixed(1)},\${wp.z.toFixed(1)}) h=\${h.toFixed(2)} | centerline: \${reason}\`);
          break;
        }
      }
    }

    // 1d. 20 Lateral parapet push tests (both sides)
    for (let s = 0; s < 10; s++) {
      const lx = (-1.6 + (s / 9) * 3.2) * sc;
      for (const side of [-1, 1]) {
        const prev = toWorld(lx, 0);
        const attempt = toWorld(lx, side * 1.45 * sc);
        const res = phys.moveCircle(prev.x, prev.z, attempt.x, attempt.z, HERO_RADIUS);
        const dx = res.x - inst.x;
        const dz = res.z - inst.z;
        const resLz = dx * sinY + dz * cosY;
        if (Math.abs(resLz) > 0.72 * sc + 0.05) {
          fail(seed, 'BRIDGE_PARAPET', \`Bridge #\${i} parapet breach at lx=\${lx.toFixed(2)}, side=\${side}: resLz=\${resLz.toFixed(2)} > \${(0.72*sc).toFixed(2)}\`);
        }
      }
    }
    bridgeOk++;
  }
  console.log(\`  Bridges audited: \${bridgeOk}\`);

  // 2. STAIRCASE AUDIT
  const stairs = zone.instances
    .map((inst, i) => ({ inst, i }))
    .filter(({ inst }) => inst.asset === 'kit_stone_staircase_wide');
  for (const { inst, i } of stairs) {
    const sc = inst.scale || 1;
    const yaw = inst.yaw || 0;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const toWorld = (lx, lz) => ({
      x: inst.x + lx * cosY + lz * sinY,
      z: inst.z - lx * sinY + lz * cosY,
    });

    // 2a. Monotonic climb & dirt recession under treads
    let prevH = -Infinity;
    for (let k = 0; k <= 8; k++) {
      const lz = (1.5 - (k / 8) * 3.0) * sc; // low (+1.5) -> high (-1.5)
      const wp = toWorld(0, lz);
      const sh = phys.groundH(wp.x, wp.z);
      if (sh + 0.02 < prevH) {
        fail(seed, 'STAIR_MONO', \`Stair #\${i} height dropped at lz=\${lz.toFixed(2)}: \${sh.toFixed(2)} < \${prevH.toFixed(2)}\`);
      }
      prevH = sh;
      if (k >= 1 && k <= 7) {
        const th = getTerrainHeightExact(zone, wp.x, wp.z);
        if (th > sh - 0.04) {
          fail(seed, 'STAIR_DIRT', \`Stair #\${i} dirt clips tread at lz=\${lz.toFixed(2)}: terrainH=\${th.toFixed(2)} vs stairH=\${sh.toFixed(2)}\`);
        }
      }
    }

    // 2b. Balustrade collision (20 lateral pushes from inside & outside)
    for (let s = 0; s < 10; s++) {
      const lz = (-1.2 + (s / 9) * 2.4) * sc;
      for (const side of [-1, 1]) {
        const prev = toWorld(0, lz);
        const attempt = toWorld(side * 1.35 * sc, lz);
        const res = phys.moveCircle(prev.x, prev.z, attempt.x, attempt.z, HERO_RADIUS);
        const dx = res.x - inst.x;
        const dz = res.z - inst.z;
        const resLx = dx * cosY - dz * sinY;
        if (Math.abs(resLx) > 0.85 * sc + 0.05) {
          fail(seed, 'STAIR_BALUSTRADE', \`Stair #\${i} balustrade breach at lz=\${lz.toFixed(2)}, side=\${side}: resLx=\${resLx.toFixed(2)}\`);
        }
      }
    }

    // 2c. A* up the stairs works cleanly
    const lo = toWorld(0, 2.6 * sc);
    const hi = toWorld(0, -2.6 * sc);
    const spath = phys.findWorldPath(lo.x, lo.z, hi.x, hi.z, 2500);
    if (spath.length === 0) {
      fail(seed, 'STAIR_ASTAR', \`Stair #\${i} failed A* climb from (\${lo.x.toFixed(1)},\${lo.z.toFixed(1)}) -> (\${hi.x.toFixed(1)},\${hi.z.toFixed(1)})\`);
    }
  }
  console.log(\`  Staircases audited: \${stairs.length}\`);

  // 3. EVERY SOLID COLLIDER RADIAL PUSH-OUT AUDIT (~900-1200+ objects!)
  let colliderTests = 0;
  let colliderPenetrations = 0;
  const sampleReport = [];
  for (const col of phys.colliders) {
    const cx = col.kind === 'circle' ? col.x : col.cx;
    const cz = col.kind === 'circle' ? col.z : col.cz;
    const outerR = (col.kind === 'circle' ? col.r : col.boundR) + HERO_RADIUS + 0.45;

    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const sx = cx + Math.cos(ang) * outerR;
      const sz = cz + Math.sin(ang) * outerR;
      // Only test radial approaches that start in free space
      if (phys.hitsSolidCollider(sx, sz, HERO_RADIUS)) continue;
      colliderTests++;
      // Walk in 12 small substeps straight toward collider center
      let px = sx;
      let pz = sz;
      for (let step = 1; step <= 12; step++) {
        const t = step / 12;
        const tx = sx + (cx - sx) * t;
        const tz = sz + (cz - sz) * t;
        const res = phys.moveCircle(px, pz, tx, tz, HERO_RADIUS);
        px = res.x;
        pz = res.z;
      }
      // Verify final point does NOT penetrate this collider!
      let pen = 0;
      if (col.kind === 'circle') {
        const d = Math.hypot(px - col.x, pz - col.z);
        pen = (col.r + HERO_RADIUS) - d;
      } else {
        const dx = px - col.cx;
        const dz = pz - col.cz;
        const lx = dx * col.cosY - dz * col.sinY;
        const lz = dx * col.sinY + dz * col.cosY;
        const clampedX = Math.max(-col.hx, Math.min(col.hx, lx));
        const clampedZ = Math.max(-col.hz, Math.min(col.hz, lz));
        const d = Math.hypot(lx - clampedX, lz - clampedZ);
        pen = HERO_RADIUS - d;
      }
      if (pen > 0.025) {
        colliderPenetrations++;
        if (sampleReport.length < 10) {
          sampleReport.push(\`\${col.asset}@(\${cx.toFixed(1)},\${cz.toFixed(1)}) pen=\${pen.toFixed(3)}m\`);
        }
      }
    }
  }
  if (colliderPenetrations > 0) {
    fail(seed, 'COLLIDER_PEN', \`\${colliderPenetrations}/\${colliderTests} radial push tests penetrated! Samples: \${sampleReport.join(', ')}\`);
  }
  console.log(\`  Solid collider push-out tests: \${colliderTests} (\${colliderPenetrations} penetrations)\`);

  // 4. KEY USER-REPORTED PROPS (wells, spruce trees, fences, benches, stalls) CLICK-CLAMP AUDIT
  const keyAssets = new Set([
    'terrain_stone_well',
    'tree_snow_dusted_spruce',
    'prop_timber_fence_pen',
    'prop_street_lantern_bench',
    'kit_market_stall_blue',
    'kit_market_stall_red',
    'kit_market_stall_green',
  ]);
  let keyChecks = 0;
  for (const col of phys.colliders) {
    if (!keyAssets.has(col.asset)) continue;
    const cx = col.kind === 'circle' ? col.x : col.cx;
    const cz = col.kind === 'circle' ? col.z : col.cz;
    const fromX = cx + 3.0;
    const fromZ = cz + 3.0;
    const clamped = phys.clampDestinationOutsideObstacles(cx, cz, fromX, fromZ);
    keyChecks++;
    if (phys.hitsSolidCollider(clamped.x, clamped.z, HERO_RADIUS - 0.03)) {
      fail(seed, 'CLICK_CLAMP', \`\${col.asset} at (\${cx.toFixed(1)},\${cz.toFixed(1)}) clamped dest (\${clamped.x.toFixed(2)},\${clamped.z.toFixed(2)}) still inside obstacle!\`);
    }
  }
  console.log(\`  Key object click-clamp checks: \${keyChecks}\`);

  // 5. WATER & ROAD PLACEMENT AUDIT
  let wetTrees = 0;
  let roadTrees = 0;
  for (const inst of zone.instances) {
    const a = inst.asset;
    const isTree = a.startsWith('tree_') || a === 'terrain_pine_cluster' || a === 'terrain_autumn_birch' || a === 'terrain_oak_wheat' || a === 'kit_weeping_willow_tree';
    const isBldg = a.startsWith('bldg_') || a.includes('cottage') || a.includes('tavern') || a.includes('smithy') || a.includes('watermill');
    const gx = Math.max(0, Math.min(zone.width - 1, Math.round(inst.x)));
    const gz = Math.max(0, Math.min(zone.depth - 1, Math.round(inst.z)));
    const tt = zone.tileType[gz * zone.width + gx];
    const th = getTerrainHeightExact(zone, inst.x, inst.z);
    if ((isTree || (isBldg && !a.includes('watermill'))) && (tt === 8 || th < zone.waterLevel + 0.05)) {
      wetTrees++;
      if (wetTrees <= 5) fail(seed, 'WET_PLACEMENT', \`\${a} at (\${inst.x.toFixed(1)},\${inst.z.toFixed(1)}) in water (tt=\${tt}, h=\${th.toFixed(2)})\`);
    }
    if (isTree && (tt === 3 || tt === 4)) {
      roadTrees++;
      if (roadTrees <= 5) fail(seed, 'ROAD_TREE', \`\${a} at (\${inst.x.toFixed(1)},\${inst.z.toFixed(1)}) on road (tt=\${tt})\`);
    }
  }
  console.log(\`  Placement sanity: wetTrees=\${wetTrees}, roadTrees=\${roadTrees}\`);

  // 6. FULL OVERWORLD REACHABILITY (Montaillou -> All Regions & All 7 Hearths)
  const spawn = zone.poiAnchors?.montaillouSpawn ?? [168, 65];
  const hearths = zone.instances.filter((i) => i.asset === 'terrain_hearth_stone');
  let reachedHearths = 0;
  for (const h of hearths) {
    const dest = phys.clampDestinationOutsideObstacles(h.x, h.z, spawn[0], spawn[1]);
    const p = phys.findWorldPath(spawn[0], spawn[1], dest.x, dest.z, 24000);
    if (p.length === 0) {
      fail(seed, 'REACH_HEARTH', \`Cannot reach \${h.label} at (\${h.x.toFixed(1)},\${h.z.toFixed(1)}) from spawn (\${spawn[0]},\${spawn[1]})\`);
    } else {
      reachedHearths++;
    }
  }
  let reachedRegions = 0;
  for (const reg of world.regions) {
    if (reg.zone !== 'overworld') continue;
    const dest = phys.findNearestWalkablePoint(reg.cam.x, reg.cam.z, 8);
    const p = phys.findWorldPath(spawn[0], spawn[1], dest.x, dest.z, 24000);
    if (p.length === 0) {
      fail(seed, 'REACH_REGION', \`Cannot reach region \${reg.id} at (\${reg.cam.x.toFixed(1)},\${reg.cam.z.toFixed(1)})\`);
    } else {
      reachedRegions++;
    }
  }
  console.log(\`  Reachability: hearths=\${reachedHearths}/\${hearths.length}, regions=\${reachedRegions}\`);
}

console.log(\`\\n=== GATE 2 SUMMARY: \${totalFailures} total failures ===\`);
if (totalFailures > 0) process.exit(1);
`;

async function main() {
  await build({
    stdin: {
      contents: ENTRY_SRC,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: TMP_BUNDLE,
    external: ['three'],
  });
  try {
    await import(pathToFileURL(TMP_BUNDLE).href);
  } finally {
    if (fs.existsSync(TMP_BUNDLE)) fs.unlinkSync(TMP_BUNDLE);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
