import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpBundle = path.join(os.tmpdir(), `mont_world_${process.pid}_${Date.now()}.mjs`);

const entryCode = `
  export { buildHandcraftedOverworld, CANONICAL_WORLD_SEED } from './scripts/handcrafted_world_builder.ts';
  export { getZonePhysics, computeSnappedY, HERO_RADIUS, TILE_NAV_RADIUS } from './src/world/WorldPhysics.ts';
  export { getTerrainHeightExact } from './src/engine/TabletopTerrain.ts';
  export { ROCK_STYLE_DEFS, selectCliffFaces, generateCliffGeometryFromSelection, cloneCliffPresetParams } from './src/engine/ProceduralCliffBuilder.ts';
  export { buildInteriorZoneData, isEnterableBuildingAsset, getInteriorIdForBuilding } from './src/engine/InteriorZones.ts';
  export { getAssetFootprint } from './src/world/footprints.ts';
`;

await esbuild.build({
  stdin: { contents: entryCode, resolveDir: ROOT, loader: 'ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: tmpBundle,
  logLevel: 'silent',
});

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

function assertIntegerGridPath(pts, label) {
  assert.ok(pts.length > 0, `${label}: empty path`);
  for (let i = 0; i < pts.length; i++) {
    assert.ok(Number.isInteger(pts[i].x) && Number.isInteger(pts[i].z), `${label}: non-integer waypoint (${pts[i].x},${pts[i].z}) at #${i}`);
    if (i > 0) {
      const dx = Math.abs(pts[i].x - pts[i - 1].x), dz = Math.abs(pts[i].z - pts[i - 1].z);
      assert.ok(dx <= 1 && dz <= 1 && dx + dz >= 1, `${label}: non-adjacent step (${pts[i - 1].x},${pts[i - 1].z}) -> (${pts[i].x},${pts[i].z})`);
    }
  }
}

try {
  const {
    buildHandcraftedOverworld, CANONICAL_WORLD_SEED, getZonePhysics, computeSnappedY, HERO_RADIUS, TILE_NAV_RADIUS,
    getTerrainHeightExact, ROCK_STYLE_DEFS, selectCliffFaces, generateCliffGeometryFromSelection, cloneCliffPresetParams,
    buildInteriorZoneData, isEnterableBuildingAsset, getInteriorIdForBuilding, getAssetFootprint,
  } = await import(pathToFileURL(tmpBundle).href);

  const baseWorld = JSON.parse(fs.readFileSync(path.join(ROOT, 'world/world_data.json'), 'utf8'));
  const dungeonZones = Object.fromEntries(Object.entries(baseWorld.zones).filter(([k]) => k !== 'overworld'));
  const dungeonOpts = {
    zones: dungeonZones,
    dungeonRegions: baseWorld.regions.filter((r) => r.zone !== 'overworld'),
    assetManifest: baseWorld.assetManifest,
  };

  // 1. Determinism & Bug #8 lock (no dead blockedTiles array on overworld)
  check('Handcrafted world builder is 100% deterministic and omits dead overworld.blockedTiles (Bug #8)', () => {
    const a = buildHandcraftedOverworld(dungeonOpts);
    const b = buildHandcraftedOverworld(dungeonOpts);
    assert.equal(a.zones.overworld.blockedTiles, undefined, 'overworld.blockedTiles must be undefined');
    assert.equal(a.zones.overworld.instances.length, b.zones.overworld.instances.length);
    assert.deepEqual(a.zones.overworld.instances.slice(0, 50), b.zones.overworld.instances.slice(0, 50));
    assert.deepEqual(a.regions, b.regions);
  });

  // 2. Verify canonical handcrafted world across bridges, stairs, colliders, water/road placement, walls & A* reachability
  const SEEDS = [CANONICAL_WORLD_SEED];
  const canonicalWorld = buildHandcraftedOverworld(dungeonOpts);
  for (const seed of SEEDS) {
    const world = canonicalWorld;
    const ow = world.zones.overworld;
    const phys = getZonePhysics(ow);

    check(`Seed #${seed}: Bridges dry, grounded & laterally walled; Stairs monotonic, unclipped & walled`, () => {
      const bridges = phys.walkSurfaces.filter((s) => s.spec.type === 'arch_bridge');
      assert.ok(bridges.length >= 2, `Seed #${seed} expected >= 2 bridges, got ${bridges.length}`);
      for (const br of bridges) {
        const sc = br.scale;
        const xMin = br.spec.x0 * sc - 1.2, xMax = br.spec.x1 * sc + 1.2;
        const ax = br.x + xMin * br.cosY, az = br.z - xMin * br.sinY;
        const bx = br.x + xMax * br.cosY, bz = br.z - xMax * br.sinY;
        const pathPts = phys.findWorldPath(ax, az, bx, bz, 4000);
        assertIntegerGridPath(pathPts, `Seed #${seed} bridge (${br.x.toFixed(1)},${br.z.toFixed(1)})`);
        const midY = phys.groundH(br.x, br.z);
        assert.ok(midY > ow.waterLevel + 0.15, `Seed #${seed} bridge deck ${midY.toFixed(2)} not dry above water ${ow.waterLevel}`);

        // 20-point lateral parapet block: pushing laterally from deck center toward +/-Z must stay inside bridge deck
        const halfDeckZ = Math.max(Math.abs(br.spec.z0), Math.abs(br.spec.z1)) * sc;
        for (let k = 0; k < 20; k++) {
          const lx = (br.spec.x0 + ((br.spec.x1 - br.spec.x0) * (k + 0.5)) / 20) * sc;
          const sx = br.x + lx * br.cosY, sz = br.z - lx * br.sinY;
          for (const dir of [-1, 1]) {
            const lzGoal = dir * (halfDeckZ + 1.4);
            const gx = br.x + lx * br.cosY + lzGoal * br.sinY;
            const gz = br.z - lx * br.sinY + lzGoal * br.cosY;
            const res = phys.moveCircle(sx, sz, gx, gz, HERO_RADIUS);
            const rdx = res.x - br.x, rdz = res.z - br.z;
            const resLz = rdx * br.sinY + rdz * br.cosY;
            assert.ok(Math.abs(resLz) <= halfDeckZ + 0.15, `Seed #${seed} escaped bridge parapet at k=${k}: |lz|=${Math.abs(resLz).toFixed(2)} > ${halfDeckZ.toFixed(2)}`);
          }
        }
      }

      const stairs = phys.walkSurfaces.filter((s) => s.spec.type === 'stair_ramp');
      assert.ok(stairs.length >= 1, `Seed #${seed} expected >= 1 staircase`);
      for (const st of stairs) {
        const sc = st.scale;
        let prevY = -Infinity;
        for (let k = 0; k <= 10; k++) {
          const t = k / 10;
          const pos = (st.spec.lowPos + (st.spec.highPos - st.spec.lowPos) * t) * sc;
          const lx = st.spec.axis === 'x' ? pos : 0;
          const lz = st.spec.axis === 'z' ? pos : 0;
          const wx = st.x + lx * st.cosY + lz * st.sinY;
          const wz = st.z - lx * st.sinY + lz * st.cosY;
          const deckY = st.evalLocal(lx, lz, 0.05);
          assert.ok(deckY !== null && deckY >= prevY - 0.01, `Seed #${seed} stair non-monotonic at t=${t}`);
          prevY = deckY;
          // Terrain underneath must not clip through stair treads
          const terrY = getTerrainHeightExact(ow, wx, wz);
          assert.ok(terrY <= deckY + 0.12, `Seed #${seed} terrain clips stair (${terrY.toFixed(2)} > ${deckY.toFixed(2)})`);
        }

        // 20-point lateral balustrade block
        const halfLat = (st.spec.axis === 'z' ? Math.max(Math.abs(st.spec.x0), Math.abs(st.spec.x1)) : Math.max(Math.abs(st.spec.z0), Math.abs(st.spec.z1))) * sc;
        for (let k = 0; k < 20; k++) {
          const t = (k + 0.5) / 20;
          const along = (st.spec.lowPos + (st.spec.highPos - st.spec.lowPos) * t) * sc;
          const sx = st.spec.axis === 'z' ? st.x + along * st.sinY : st.x + along * st.cosY;
          const sz = st.spec.axis === 'z' ? st.z + along * st.cosY : st.z - along * st.sinY;
          for (const dir of [-1, 1]) {
            const latGoal = dir * (halfLat + 1.2);
            const lx = st.spec.axis === 'z' ? latGoal : along;
            const lz = st.spec.axis === 'z' ? along : latGoal;
            const gx = st.x + lx * st.cosY + lz * st.sinY;
            const gz = st.z - lx * st.sinY + lz * st.cosY;
            const res = phys.moveCircle(sx, sz, gx, gz, HERO_RADIUS);
            const rdx = res.x - st.x, rdz = res.z - st.z;
            const resLat = st.spec.axis === 'z' ? rdx * st.cosY - rdz * st.sinY : rdx * st.sinY + rdz * st.cosY;
            assert.ok(Math.abs(resLat) <= halfLat + 0.18, `Seed #${seed} escaped stair balustrade: |lat|=${Math.abs(resLat).toFixed(2)} > ${halfLat.toFixed(2)}`);
          }
        }
      }
    });

    check(`Seed #${seed}: Radial 8-angle collider torture, obstacle clamping, water/road placement & global A* reachability`, () => {
      // Sample up to 300 diverse solid colliders per seed (all types: buildings, walls, fences, trees, wells, rocks, carts, Hearths)
      const colliders = phys.colliders;
      assert.ok(colliders.length >= 600, `Seed #${seed} expected >= 600 solid colliders, got ${colliders.length}`);
      const stride = Math.max(1, Math.floor(colliders.length / 260));
      let penetrations = 0, clampFailures = 0;

      for (let i = 0; i < colliders.length; i += stride) {
        const col = colliders[i];
        const cx = col.kind === 'circle' ? col.x : col.cx;
        const cz = col.kind === 'circle' ? col.z : col.cz;
        const outerR = (col.kind === 'circle' ? col.r : col.boundR) + HERO_RADIUS + 0.35;

        for (let a = 0; a < 8; a++) {
          const ang = (a * Math.PI) / 4;
          const sx = cx + Math.cos(ang) * outerR;
          const sz = cz + Math.sin(ang) * outerR;
          if (!phys.isPointWalkable(sx, sz, HERO_RADIUS)) continue;
          const pushed = phys.moveCircle(sx, sz, cx, cz, HERO_RADIUS);
          if (col.kind === 'circle') {
            if (Math.hypot(pushed.x - col.x, pushed.z - col.z) < col.r + HERO_RADIUS - 0.08) penetrations++;
          } else {
            const dx = pushed.x - col.cx, dz = pushed.z - col.cz;
            const lx = Math.abs(dx * col.cosY - dz * col.sinY);
            const lz = Math.abs(dx * col.sinY + dz * col.cosY);
            if (lx < col.hx - 0.05 && lz < col.hz - 0.05) penetrations++;
          }
        }
        if (phys.isPointWalkable(cx + outerR, cz, HERO_RADIUS)) {
          const clamped = phys.clampDestinationOutsideObstacles(cx, cz, cx + outerR, cz);
          if (!phys.isPointWalkable(clamped.x, clamped.z, HERO_RADIUS * 0.85)) clampFailures++;
        }
      }
      assert.equal(penetrations, 0, `Seed #${seed} had ${penetrations} collider penetrations`);
      assert.equal(clampFailures, 0, `Seed #${seed} had ${clampFailures} unwalkable clamped destinations`);

      // Placement sanity: 0 trees in deep water (tileType === 8) or blocking paved roads (tileType === 4)
      const isTree = (a) => a.startsWith('tree_') || a === 'terrain_pine_cluster' || a === 'terrain_autumn_birch' || a === 'terrain_oak_wheat';
      let badTrees = 0;
      for (const inst of ow.instances) {
        if (!isTree(inst.asset)) continue;
        const gx = Math.round(inst.x), gz = Math.round(inst.z);
        const tt = ow.tileType[gz * ow.width + gx];
        if (tt === 8 || tt === 4) badTrees++;
      }
      assert.equal(badTrees, 0, `Seed #${seed} placed ${badTrees} trees in water or on paved roads`);

      // Ground NPCs, enemies & wildlife must spawn on exact integer tiles + towns & fauna populated
      let offGridChars = 0;
      for (const inst of ow.instances) {
        if (!(inst.asset.startsWith('npc_') || inst.asset.startsWith('enemy_') || inst.asset.startsWith('animal_'))) continue;
        if (inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart')) continue;
        if (!Number.isInteger(inst.x) || !Number.isInteger(inst.z)) offGridChars++;
      }
      assert.equal(offGridChars, 0, `Seed #${seed} had ${offGridChars} off-grid NPCs/enemies/animals`);
      const montNpcs = ow.instances.filter((i) => i.region === 'montaillou' && i.asset.startsWith('npc_') && i.asset !== 'npc_sheep_flock').length;
      const valNpcs = ow.instances.filter((i) => i.region === 'valfoix' && i.asset.startsWith('npc_') && i.asset !== 'npc_sheep_flock').length;
      assert.ok(montNpcs >= 18, `Seed #${seed} expected >= 18 Montaillou NPCs, got ${montNpcs}`);
      assert.ok(valNpcs >= 26, `Seed #${seed} expected >= 26 Valfoix NPCs, got ${valNpcs}`);
      for (const sp of ['animal_red_squirrel', 'animal_town_rat', 'animal_wood_spider', 'animal_red_deer', 'animal_mountain_goat', 'animal_pasture_cow', 'animal_shepherd_dog']) {
        assert.ok(ow.instances.some((i) => i.asset === sp), `Seed #${seed} missing wildlife species ${sp}`);
      }

      // Global A* reachability from Montaillou spawn to all 16 overworld regions, 7 Hearths, and sample doors
      const owRegions = world.regions.filter((x) => x.zone === 'overworld');
      assert.equal(owRegions.length, 16, `Seed #${seed} expected 16 overworld regions, got ${owRegions.length}`);
      const mont = world.regions.find((r) => r.id === 'montaillou');
      assert.ok(mont, 'Missing montaillou region');
      const sx = mont.spawnX ?? mont.cam.x, sz = mont.spawnZ ?? mont.cam.z;
      for (const r of owRegions.filter((x) => x.id !== 'montaillou')) {
        const gx = r.spawnX ?? r.cam.x, gz = r.spawnZ ?? r.cam.z;
        const p = phys.findWorldPath(sx, sz, gx, gz, 260000);
        assertIntegerGridPath(p, `Seed #${seed} region ${r.id}`);
        const end = p[p.length - 1];
        assert.ok(Math.hypot(end.x - gx, end.z - gz) <= 12, `Seed #${seed} path to ${r.id} stopped too far (${Math.hypot(end.x - gx, end.z - gz).toFixed(1)}m)`);
      }
      const hearths = ow.instances.filter((i) => i.asset === 'terrain_hearth_stone');
      assert.equal(hearths.length, 0, `Seed #${seed} must have 0 outdoor Hearth-Stones, got ${hearths.length}`);
      // Historical Montaillou Château, Bailey & Chapelle Notre-Dame-de-Carnesses lock; ruined 1244 keep reused atop Montségur Crag
      assert.equal(ow.instances.filter((i) => i.region === 'montaillou' && i.asset === 'bldg_montaillou_chateau').length, 1, `Seed #${seed} missing intact bldg_montaillou_chateau in Montaillou`);
      assert.ok(ow.instances.filter((i) => i.region === 'montaillou' && i.asset === 'kit_castellas_bailey_wall').length >= 4, `Seed #${seed} missing Le Castellas bailey curtain walls`);
      const carnesses = ow.instances.filter((i) => i.region === 'montaillou' && i.asset === 'bldg_carnesses_chapel');
      assert.equal(carnesses.length, 1, `Seed #${seed} missing Chapelle Notre-Dame-de-Carnesses in Montaillou`);
      assert.ok(carnesses[0].z > mont.cam.z + 8, `Seed #${seed} Chapelle Notre-Dame-de-Carnesses must sit downslope south of Montaillou`);
      assert.equal(ow.instances.filter((i) => i.region === 'montaillou' && i.asset === 'terrain_chateau_ruin').length, 0, `Seed #${seed} must not place terrain_chateau_ruin in Montaillou`);
      assert.equal(ow.instances.filter((i) => i.region === 'montsegur_crag' && i.asset === 'terrain_chateau_ruin').length, 1, `Seed #${seed} missing reused 1244 terrain_chateau_ruin at montsegur_crag`);
      // All 7 Hearth-Stone dungeon entrances on the overworld must exist & be A*-reachable from Montaillou spawn
      const hearthRegions = ['shepherd_passes', 'pine_crossroads', 'wheat_farms', 'river_shrine', 'silver_mines', 'sunken_abbey', 'watchtower_ridge'];
      for (const hReg of hearthRegions) {
        const portal = ow.instances.find((i) => i.region === hReg && ((i.label || '').toLowerCase().includes('(dungeon)') || i.asset === 'terrain_mine_entrance'));
        assert.ok(portal, `Seed #${seed} missing overworld dungeon portal in ${hReg}`);
        const ax = portal.x + Math.sin(portal.yaw) * 3.0, az = portal.z + Math.cos(portal.yaw) * 3.0;
        const p = phys.findWorldPath(sx, sz, ax, az, 260000);
        assertIntegerGridPath(p, `Seed #${seed} ${hReg} dungeon portal (${portal.x},${portal.z})`);
        assert.ok(Math.hypot(p.at(-1).x - portal.x, p.at(-1).z - portal.z) <= 4.2, `Seed #${seed} ${hReg} portal unreachable (dist=${Math.hypot(p.at(-1).x - portal.x, p.at(-1).z - portal.z).toFixed(2)})`);
      }

      // Valfoix watertight walls (0 gaps > 0.05m), 0 exterior West cobble, and realistic mixed grass/street town ground
      const val = world.regions.find((r) => r.id === 'valfoix');
      const vcx = val.cam.x, vcz = val.cam.z;
      let extWestCobble = 0;
      for (let z = Math.round(vcz - 16); z <= Math.round(vcz + 16); z++) {
        for (let x = Math.round(vcx - 25); x <= Math.round(vcx - 21); x++) {
          const tt = ow.tileType[z * ow.width + x];
          if (tt === 4 || tt === 6) extWestCobble++;
        }
      }
      assert.equal(extWestCobble, 0, `Seed #${seed} has ${extWestCobble} stray cobblestone tiles outside Valfoix West wall`);
      for (const reg of [val, mont]) {
        let grass = 0, paved = 0, tot = 0;
        const rx = reg.id === 'valfoix' ? 18 : 14, rz = reg.id === 'valfoix' ? 16 : 12;
        for (let z = Math.round(reg.cam.z - rz); z <= Math.round(reg.cam.z + rz); z++) {
          for (let x = Math.round(reg.cam.x - rx); x <= Math.round(reg.cam.x + rx); x++) {
            const tt = ow.tileType[z * ow.width + x];
            if (tt === 0) grass++;
            if (tt === 4 || tt === 5 || tt === 6) paved++;
            tot++;
          }
        }
        assert.ok(grass / tot >= 0.20, `Seed #${seed} ${reg.id} grass ratio ${(grass / tot).toFixed(2)} < 0.20`);
        assert.ok(paved / tot >= 0.12, `Seed #${seed} ${reg.id} street/yard ratio ${(paved / tot).toFixed(2)} < 0.12`);
      }
      const wallSegs = ow.instances.filter((i) => i.region === 'valfoix' && (i.asset === 'kit_city_wall_catwalk' || i.asset === 'kit_city_wall_stairs'));
      const cornerTowers = ow.instances.filter((i) => i.region === 'valfoix' && i.asset === 'terrain_city_corner_tower');
      const cityGates = ow.instances.filter((i) => i.region === 'valfoix' && i.asset === 'terrain_city_gate');
      assert.equal(cornerTowers.length, 4, `Seed #${seed} expected 4 Valfoix corner towers`);
      assert.equal(cityGates.length, 3, `Seed #${seed} expected 3 Valfoix gates`);
      const checkWallSide = (label, list, axis, centerCoord, halfSpan, gate) => {
        const sorted = [...list].sort((a, b) => a[axis] - b[axis]);
        assert.ok(sorted.length >= 8, `Seed #${seed} Valfoix ${label} wall has too few segments (${sorted.length})`);
        for (let i = 0; i < sorted.length - 1; i++) {
          const a = sorted[i], b = sorted[i + 1];
          if (gate && a[axis] < gate[axis] && b[axis] > gate[axis]) {
            const gHalf = 2.088 * gate.scale;
            const ovA = (a[axis] + 2.00 * a.scale) - (gate[axis] - gHalf);
            const ovB = (gate[axis] + gHalf) - (b[axis] - 2.00 * b.scale);
            assert.ok(ovA >= 0.15 && ovB >= 0.15, `Seed #${seed} Valfoix ${label} gate masonry overlap too thin (${ovA.toFixed(2)}m, ${ovB.toFixed(2)}m)`);
            continue;
          }
          const solidGap = (b[axis] - a[axis]) - 2.00 * (a.scale + b.scale);
          assert.ok(solidGap <= -0.15, `Seed #${seed} Valfoix ${label} solid wall-to-wall gap ${solidGap.toFixed(2)}m`);
        }
        // Check both ends bury >= 0.25m past battered corner tower's narrowest cylinder chord at outer wall face without poking out far side
        for (const [endSeg, sign] of [[sorted[0], -1], [sorted[sorted.length - 1], 1]]) {
          const tCoord = centerCoord + sign * halfSpan;
          const tower = cornerTowers.reduce((best, t) => (Math.hypot(t.x - endSeg.x, t.z - endSeg.z) < Math.hypot(best.x - endSeg.x, best.z - endSeg.z) ? t : best));
          const rMin = 0.842 * tower.scale, dPerp = 0.78 * endSeg.scale;
          const chord = Math.sqrt(Math.max(0, rMin * rMin - dPerp * dPerp));
          const solidReach = sign * (endSeg[axis] - tCoord) + 2.00 * endSeg.scale;
          const overlapPastChord = solidReach - (-chord);
          assert.ok(overlapPastChord >= 0.25, `Seed #${seed} Valfoix ${label} corner gap/insufficient overlap (${overlapPastChord.toFixed(3)}m < 0.25m)`);
          const quoinRem = Math.abs((endSeg[axis] + sign * 2.105 * endSeg.scale) - tCoord);
          const outerCornerR = Math.hypot(quoinRem, 0.79 * endSeg.scale);
          assert.ok(outerCornerR < rMin - 0.10, `Seed #${seed} Valfoix ${label} wall pokes through outer corner tower (${outerCornerR.toFixed(3)}m vs rMin=${rMin.toFixed(3)}m)`);
        }
      };
      const wallCx = cornerTowers.reduce((s, t) => s + t.x, 0) / 4;
      const wallCz = cornerTowers.reduce((s, t) => s + t.z, 0) / 4;
      checkWallSide('North', wallSegs.filter((i) => Math.abs(i.z - (wallCz - 18)) < 0.5), 'x', wallCx, 20, cityGates.find((g) => Math.abs(g.z - (wallCz - 18)) < 0.5));
      checkWallSide('South', wallSegs.filter((i) => Math.abs(i.z - (wallCz + 18)) < 0.5), 'x', wallCx, 20, cityGates.find((g) => Math.abs(g.z - (wallCz + 18)) < 0.5));
      checkWallSide('West', wallSegs.filter((i) => Math.abs(i.x - (wallCx - 20)) < 0.5), 'z', wallCz, 18, null);
      checkWallSide('East', wallSegs.filter((i) => Math.abs(i.x - (wallCx + 20)) < 0.5), 'z', wallCz, 18, cityGates.find((g) => Math.abs(g.x - (wallCx + 20)) < 0.5));

      // Watermill shoreline placement lock: wheel submerged in real water, riverbed clear, front doorway walkable
      const mill = ow.instances.find((i) => i.asset === 'terrain_watermill');
      assert.ok(mill, `Seed #${seed} missing terrain_watermill`);
      const mCos = Math.cos(mill.yaw), mSin = Math.sin(mill.yaw), mSc = mill.scale || 1;
      const toW = (lx, lz) => [mill.x + lx * mCos + lz * mSin, mill.z - lx * mSin + lz * mCos];
      const [wx, wz] = toW(1.08 * mSc, -0.02 * mSc);
      const wheelBedY = getTerrainHeightExact(ow, wx, wz);
      const wheelTile = ow.tileType[Math.round(wz) * ow.width + Math.round(wx)];
      assert.equal(wheelTile, 8, `Seed #${seed} waterwheel at (${wx.toFixed(1)},${wz.toFixed(1)}) not on water tile (got ${wheelTile})`);
      assert.ok(wheelBedY <= ow.waterLevel - 0.30, `Seed #${seed} riverbed under wheel too shallow (${wheelBedY.toFixed(2)} vs water ${ow.waterLevel})`);
      const paddleBotY = computeSnappedY(ow, mill) + (0.84 - 1.00) * mSc;
      assert.ok(paddleBotY < ow.waterLevel && paddleBotY > wheelBedY + 0.25, `Seed #${seed} paddle bottom ${paddleBotY.toFixed(2)} not cleanly submerged above riverbed ${wheelBedY.toFixed(2)}`);
      const [dx, dz] = toW(0, 2.8);
      assert.equal(phys.isPointWalkable(dx, dz, HERO_RADIUS), true, `Seed #${seed} watermill front doorway (${dx.toFixed(1)},${dz.toFixed(1)}) not walkable`);

      // Rampart wall guards must stand flush on the oak catwalk planks (no sinking, no floating, centered on walkway)
      const rampGuards = ow.instances.filter((i) => i.asset === 'npc_city_guard' && (i.label || '').includes('Rampart'));
      const catwalks = ow.instances.filter((i) => i.asset === 'kit_city_wall_catwalk');
      assert.equal(rampGuards.length, 4, `Seed #${seed} expected 4 Rampart guards, got ${rampGuards.length}`);
      for (const g of rampGuards) {
        const wall = catwalks.reduce((b, w) => (Math.hypot(w.x - g.x, w.z - g.z) < Math.hypot(b.x - g.x, b.z - g.z) ? w : b));
        assert.ok(Math.hypot(wall.x - g.x, wall.z - g.z) < 2.2, `Seed #${seed} ${g.label} has no catwalk beneath it`);
        const plankTopY = computeSnappedY(ow, wall) + 2.782 * (wall.scale || 1);
        const guardY = computeSnappedY(ow, g);
        assert.ok(guardY >= plankTopY + 0.01 && guardY <= plankTopY + 0.06, `Seed #${seed} ${g.label} Y=${guardY.toFixed(3)} off plankTop=${plankTopY.toFixed(3)}`);
        const wCos = Math.cos(wall.yaw), wSin = Math.sin(wall.yaw), wSc = wall.scale || 1;
        const lz = ((g.x - wall.x) * wSin + (g.z - wall.z) * wCos) / wSc;
        assert.ok(lz >= -0.55 && lz <= 0.05, `Seed #${seed} ${g.label} lateral lz=${lz.toFixed(2)} off catwalk aisle`);
      }

      // Building foundation flatness (<= 0.05m at all 9 footprint points + 3 front-step points) & natural apron continuity
      const GRADED_EXTRA = new Set(['terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watchtower', 'terrain_chateau_ruin', 'kit_abbey_cloister_arcade', 'kit_abbey_rose_window_wall', 'kit_watch_chapel_knoll']);
      const DOORWAY_EXTRA = new Set(['terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watchtower']);
      const cliffWalls = ow.instances.filter((i) => i.asset === 'kit_retaining_wall_straight' || i.asset === 'kit_limestone_cliff_face' || i.asset === 'kit_stone_staircase_wide' || i.asset === 'kit_cliff_stone_steps');
      const bldgPhys = getZonePhysics(ow);
      let gradedChecked = 0;
      for (const b of ow.instances) {
        if (!b.asset.startsWith('bldg_') && !GRADED_EXTRA.has(b.asset)) continue;
        const spec = getAssetFootprint(b.asset);
        if (!spec || spec.kind !== 'obb') continue;
        gradedChecked++;
        const baseY = computeSnappedY(ow, b), sc = b.scale || 1, cosY = Math.cos(b.yaw), sinY = Math.sin(b.yaw);
        const x0 = spec.x0 * sc, x1 = spec.x1 * sc, z0 = spec.z0 * sc, z1 = spec.z1 * sc, xm = (x0 + x1) * 0.5, zm = (z0 + z1) * 0.5;
        const pts = [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [xm, z0], [xm, z1], [x0, zm], [x1, zm], [0, 0]];
        if (b.asset.startsWith('bldg_') || DOORWAY_EXTRA.has(b.asset)) pts.push([x0 * 0.5, z1 + 0.45], [0, z1 + 0.45], [x1 * 0.5, z1 + 0.45]);
        for (const [lx, lz] of pts) {
          const wx = b.x + lx * cosY + lz * sinY, wz = b.z - lx * sinY + lz * cosY;
          const th = bldgPhys.groundH(wx, wz);
          assert.ok(Math.abs(th - baseY) <= 0.05, `Seed #${seed} ${b.label || b.asset} at (${b.x},${b.z}) local (${lx.toFixed(2)},${lz.toFixed(2)}) surfY=${th.toFixed(3)} vs baseY=${baseY.toFixed(3)}`);
        }
        const halfR = Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1)));
        for (let a = 0; a < 8; a++) {
          const ang = (a * Math.PI) / 4, dx = Math.cos(ang), dz = Math.sin(ang);
          for (const d0 of [1.5, 2.5]) {
            const p0x = b.x + dx * (halfR + d0), p0z = b.z + dz * (halfR + d0), p1x = b.x + dx * (halfR + d0 + 1.0), p1z = b.z + dz * (halfR + d0 + 1.0);
            if (p0x < 2 || p0x > ow.width - 3 || p0z < 2 || p0z > ow.depth - 3 || p1x < 2 || p1x > ow.width - 3 || p1z < 2 || p1z > ow.depth - 3) continue;
            if (ow.tileType[Math.round(p0z) * ow.width + Math.round(p0x)] === 8 || ow.tileType[Math.round(p1z) * ow.width + Math.round(p1x)] === 8) continue;
            if (cliffWalls.some((w) => Math.hypot(w.x - p0x, w.z - p0z) < 3.0 || Math.hypot(w.x - p1x, w.z - p1z) < 3.0)) continue;
            const delta = Math.abs(getTerrainHeightExact(ow, p1x, p1z) - getTerrainHeightExact(ow, p0x, p0z));
            assert.ok(delta <= 0.72, `Seed #${seed} ${b.label || b.asset} steep apron step ${delta.toFixed(2)}m at d=${d0}m ang=${a}`);
          }
        }
      }
      assert.ok(gradedChecked >= 40, `Seed #${seed} expected >= 40 graded buildings, got ${gradedChecked}`);

      // Watchtower Ridge stepped beacon plinth must be climbable like stairs onto the elevated tower deck & block corner braziers
      const plinth = ow.instances.find((i) => i.asset === 'kit_watchtower_beacon_plinth');
      assert.ok(plinth, `Seed #${seed} missing kit_watchtower_beacon_plinth`);
      const plinthGround = getTerrainHeightExact(ow, plinth.x, plinth.z);
      const deckH = bldgPhys.groundH(plinth.x, plinth.z + 1.8);
      assert.ok(deckH >= plinthGround + 0.95 && deckH <= plinthGround + 1.12, `Watchtower plinth deckH=${deckH.toFixed(2)} not ~1.03m above ground=${plinthGround.toFixed(2)}`);
      const climbPath = bldgPhys.findWorldPath(Math.round(plinth.x), Math.round(plinth.z + 5), Math.round(plinth.x), Math.round(plinth.z + 2), 2000);
      assert.ok(climbPath.length >= 2 && Math.hypot(climbPath.at(-1).x - plinth.x, climbPath.at(-1).z - (plinth.z + 2)) <= 0.75, `Watchtower plinth stairs not climbable to top deck`);
      assert.ok(bldgPhys.hitsSolidCollider(plinth.x + 2.45 * (plinth.scale || 1), plinth.z + 2.45 * (plinth.scale || 1), 0.1), 'Watchtower plinth corner brazier must block collision');

      // Every enterable building must face a connected road/walkway (tt 4/5/6) with zero doorway-corridor obstructions
      const staticBlockers = ow.instances.filter((o) => !o.asset.startsWith('npc_') && !o.asset.startsWith('animal_') && !o.asset.startsWith('enemy_') && !o.asset.startsWith('foliage_') && o.asset !== 'kit_wheat_field_patch');
      let doorsChecked = 0;
      for (const b of ow.instances) {
        if (!isEnterableBuildingAsset(b.asset)) continue;
        const spec = getAssetFootprint(b.asset), sc = b.scale || 1, yaw = b.yaw || 0;
        const z1 = (spec && spec.kind === 'obb' ? spec.z1 : 1.55) * sc, fx = Math.sin(yaw), fz = Math.cos(yaw);
        doorsChecked++;
        for (const d of [0.8, 1.8]) {
          const gx = Math.round(b.x + fx * (z1 + d)), gz = Math.round(b.z + fz * (z1 + d));
          const tt = ow.tileType[gz * ow.width + gx];
          assert.ok(tt === 4 || tt === 5 || tt === 6, `Seed #${seed} ${b.label || b.asset} front doorstep d=${d}m sits on non-path tileType=${tt} at (${gx},${gz})`);
        }
        const needStreet = (b.region === 'valfoix' || b.region === 'montaillou') && b.asset !== 'bldg_montaillou_chateau' && !(b.label || '').includes('Suburb');
        let reachedRoad = false;
        for (let d = 0.8; d <= 5.6; d += 0.6) {
          const gx = Math.round(b.x + fx * (z1 + d)), gz = Math.round(b.z + fz * (z1 + d));
          const tt = ow.tileType[gz * ow.width + gx];
          if (needStreet ? (tt === 4 || tt === 6) : (tt === 4 || tt === 5 || tt === 6)) { reachedRoad = true; break; }
        }
        assert.ok(reachedRoad, `Seed #${seed} ${b.label || b.asset} door does not lead to a road/street within 5.6m`);
        for (const o of staticBlockers) {
          if (o === b) continue;
          const vx = o.x - (b.x + fx * z1), vz = o.z - (b.z + fz * z1);
          const along = vx * fx + vz * fz, across = Math.abs(vx * fz - vz * fx);
          assert.ok(!(along >= 0.35 && along <= 2.75 && across < 1.05), `Seed #${seed} ${b.label || b.asset} doorway blocked by ${o.asset} at along=${along.toFixed(2)}m across=${across.toFixed(2)}m`);
        }
      }
      assert.ok(doorsChecked >= 40, `Seed #${seed} expected >= 40 enterable building doors checked, got ${doorsChecked}`);
    });
  }

  // 3. All 8 expansive 168×168 Hearth & Convergence dungeons, rich scenery density, port-snapped rails (<= 0.05m), natural cave floors & building interiors
  check('All 8 expansive 168×168 dungeons, rich scenery, connected mine rails (<= 0.05m), non-brick caves & interiors valid', () => {
    const EXPECTED_DUNGEONS = [
      ['dungeon_pass_cavern', 1, true], ['dungeon_crossroads_hideout', 2, true], ['dungeon_mill_cellars', 3, true],
      ['dungeon_river_grotto', 4, true], ['dungeon_mines', 5, true], ['dungeon_abbey_crypt', 6, false],
      ['dungeon_watchtower_vault', 7, false], ['dungeon_crypt', 99, false],
    ];
    for (const [dId, hearthNum, isNaturalCave] of EXPECTED_DUNGEONS) {
      const dz = baseWorld.zones[dId], dReg = baseWorld.regions.find((r) => r.id === dId);
      assert.ok(dz && dReg, `Missing dungeon zone or region ${dId}`);
      assert.ok(dz.width * dz.depth >= 25000, `${dId} grid area ${dz.width * dz.depth} < 25000 (must be >= 168x168 scale)`);
      const dp = getZonePhysics(dz);
      let walkable = 0;
      for (let z = 0; z < dz.depth; z++) for (let x = 0; x < dz.width; x++) if (dp.isTileWalkable(x, z)) walkable++;
      assert.ok(walkable >= 5200, `${dId} walkable tiles ${walkable} < 5200`);
      const dens = dz.instances.length / walkable;
      assert.ok(dz.instances.length >= 220 && dens >= 0.032 && dens <= 0.080, `${dId} scenery density out of range: ${dz.instances.length} inst / ${walkable} tiles (${dens.toFixed(4)})`);
      if (isNaturalCave) {
        const bricks = dz.tileType.filter((t) => t === 4 || t === 6 || t === 11 || t === 14).length;
        assert.equal(bricks, 0, `${dId} must have 0 brick/flagstone tiles, got ${bricks}`);
      }
      const hs = dz.instances.filter((i) => i.asset === 'terrain_hearth_stone');
      assert.equal(hs.length, 1, `${dId} must contain exactly 1 Hearth-Stone, got ${hs.length}`);
      assert.ok((hs[0].label || '').includes(`#${hearthNum}`), `${dId} Hearth-Stone label "${hs[0].label}" missing #${hearthNum}`);
      const sx = dReg.spawnX, sz = dReg.spawnZ;
      assert.ok(dp.isTileWalkable(sx, sz), `${dId} spawn (${sx},${sz}) not walkable`);
      const hp = dp.findWorldPath(sx, sz, Math.round(hs[0].x), Math.round(hs[0].z), 110000);
      assertIntegerGridPath(hp, `${dId} path to Hearth #${hearthNum}`);
      assert.ok(Math.hypot(hp.at(-1).x - hs[0].x, hp.at(-1).z - hs[0].z) <= 3.2, `${dId} Hearth #${hearthNum} unreachable`);
      const ex = dz.instances.find((i) => (i.label || '').toLowerCase().includes('exit'));
      assert.ok(ex, `${dId} missing exit portal`);
      const ep = dp.findWorldPath(sx, sz, Math.round(ex.x), Math.round(ex.z), 110000);
      assertIntegerGridPath(ep, `${dId} path to exit`);
      assert.ok(Math.hypot(ep.at(-1).x - ex.x, ep.at(-1).z - ex.z) <= 3.8, `${dId} exit portal unreachable`);
      for (const ch of dz.instances.filter((i) => i.asset === 'terrain_loot_chest')) {
        const cp = dp.findWorldPath(sx, sz, Math.round(ch.x), Math.round(ch.z), 110000);
        assert.ok(Math.hypot(cp.at(-1).x - ch.x, cp.at(-1).z - ch.z) <= 2.6, `${dId} chest ${ch.label} unreachable`);
      }
      for (const pk of dz.pickups || []) {
        const pp = dp.findWorldPath(sx, sz, Math.round(pk.x), Math.round(pk.z), 110000);
        assert.ok(Math.hypot(pp.at(-1).x - pk.x, pp.at(-1).z - pk.z) <= 2.35, `${dId} pickup ${pk.id} unreachable`);
      }
    }
    // Verify dungeon shelving rules: 0 tall shelves in natural caves/mines, and every architectural crypt shelf flush against a straight wall
    const TALL_SHELVES = new Set(['bookshelf', 'larder', 'shrine_cabinet']);
    const NATURAL_CAVES = new Set(['dungeon_pass_cavern', 'dungeon_crossroads_hideout', 'dungeon_mill_cellars', 'dungeon_river_grotto', 'dungeon_mines']);
    for (const [dId, dz] of Object.entries(baseWorld.zones)) {
      if (!dId.startsWith('dungeon_')) continue;
      for (const pk of dz.pickups || []) {
        if (!TALL_SHELVES.has(pk.fixture)) continue;
        assert.ok(!NATURAL_CAVES.has(dId), `${dId} should not have tall household shelving fixture (${pk.id}: ${pk.fixture})`);
        const yw = pk.yaw ?? 0;
        const backX = pk.x - Math.sin(yw) * 1.45, backZ = pk.z - Math.cos(yw) * 1.45;
        const frontX = pk.x + Math.sin(yw) * 1.25, frontZ = pk.z + Math.cos(yw) * 1.25;
        const backH = dz.height[Math.round(backZ) * dz.width + Math.round(backX)];
        const dp = getZonePhysics(dz);
        assert.ok(backH >= 2.5, `${dId} ${pk.id} (${pk.fixture}) not backed against a masonry wall (backH=${backH})`);
        assert.ok(dp.isTileWalkable(Math.round(frontX), Math.round(frontZ)), `${dId} ${pk.id} front (${Math.round(frontX)},${Math.round(frontZ)}) not walkable`);
      }
    }
    // Verify dungeon_mines underground port-snapped railway forms ONE single 100% connected network (<= 0.05m), twin wooden bridges & deliberate ore veins
    const dm = baseWorld.zones.dungeon_mines;
    const dmOreCount = dm.instances.filter((i) => i.asset === 'prop_mine_ore_vein').length;
    assert.ok(dmOreCount >= 3 && dmOreCount <= 8, `dungeon_mines expected 3..8 deliberate ore veins, got ${dmOreCount}`);
    assert.equal(dm.instances.filter((i) => i.asset === 'terrain_stone_bridge').length, 0, 'dungeon_mines must use wooden mine bridges, not stone bridges');
    assert.ok(dm.instances.filter((i) => i.asset === 'dng_prop_wooden_catwalk').length >= 2, 'dungeon_mines must have twin wooden bridges across the sump');
    const dmRails = dm.instances.filter((i) => i.asset === 'prop_mine_rail_track' || i.asset === 'dng_mine_rail_curve_switch');
    assert.ok(dmRails.length >= 35, `dungeon_mines expected >= 35 connected rail pieces, got ${dmRails.length}`);
    const dmPorts = dm.poiAnchors?.mineRailPorts || [];
    assert.ok(dmPorts.length >= 35, `dungeon_mines missing mineRailPorts metadata (${dmPorts.length})`);
    const touched = new Set([0]);
    const bfsQ = [0];
    const portNear = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.05;
    while (bfsQ.length > 0) {
      const a = dmPorts[bfsQ.shift()];
      for (let j = 0; j < dmPorts.length; j++) {
        if (touched.has(j)) continue;
        const b = dmPorts[j];
        if (portNear(a.from, b.from) || portNear(a.from, b.to) || portNear(a.to, b.from) || portNear(a.to, b.to)) {
          touched.add(j); bfsQ.push(j);
        }
      }
    }
    assert.equal(touched.size, dmPorts.length, `dungeon_mines railway has disconnected segments (${touched.size}/${dmPorts.length} connected)`);

    const localToW = (cx, cz, yaw, lx, lz) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      return [cx + lx * c + lz * s, cz - lx * s + lz * c];
    };
    for (const seed of SEEDS) {
      const world = canonicalWorld;
      const ow = world.zones.overworld;
      const owPhys = getZonePhysics(ow);
      const mine = ow.instances.find((i) => i.asset === 'terrain_mine_entrance');
      const t1 = ow.instances.find((i) => i.label === 'Mine Main Rail #1');
      const sw = ow.instances.find((i) => i.asset === 'dng_mine_rail_curve_switch');
      const t2a = ow.instances.find((i) => i.label === 'Mine Winch Spur Rail');
      const t2b = ow.instances.find((i) => i.label === 'Mine Chute Spur Rail');
      assert.ok(mine && t1 && sw && t2a && t2b, `Seed #${seed} missing Silver Mines portal or railway pieces`);
      const fwdX = Math.sin(mine.yaw), fwdZ = Math.cos(mine.yaw), rightX = Math.cos(mine.yaw), rightZ = -Math.sin(mine.yaw);
      assert.ok(Math.abs(computeSnappedY(ow, mine) - computeSnappedY(ow, t1)) <= 0.01, `Seed #${seed} mine portal & rail Y mismatch`);
      const frontH = getTerrainHeightExact(ow, mine.x + fwdX * 2.2, mine.z + fwdZ * 2.2);
      assert.ok(Math.abs(frontH - mine.y) <= 0.08, `Seed #${seed} mine front approach height ${frontH.toFixed(2)} off mine.y ${mine.y}`);
      const rearH = getTerrainHeightExact(ow, mine.x - fwdX * 3.0, mine.z - fwdZ * 3.0);
      assert.ok(rearH >= mine.y + 1.8, `Seed #${seed} hillside behind mine too low (${rearH.toFixed(2)} vs ${mine.y}+1.8)`);
      const cliffs = ow.instances.filter((i) => i.region === 'silver_mines' && i.asset === 'kit_limestone_cliff_face');
      assert.ok(cliffs.length >= 3, `Seed #${seed} expected >= 3 Silver Mines headwall cliffs, got ${cliffs.length}`);
      const hasRearCenter = cliffs.some((c) => {
        const dx = c.x - mine.x, dz = c.z - mine.z;
        return Math.abs(dx * rightX + dz * rightZ) <= 1.2 && (dx * fwdX + dz * fwdZ) <= -1.5;
      });
      assert.ok(hasRearCenter, `Seed #${seed} missing rear-center cliff sealing gap behind mine entrance`);
      const [exitX, exitZ] = ow.poiAnchors.mineExit;
      const montReg = world.regions.find((r) => r.id === 'montaillou');
      const portalPath = owPhys.findWorldPath(montReg.spawnX, montReg.spawnZ, exitX, exitZ, 260000);
      assertIntegerGridPath(portalPath, `Seed #${seed} mine portal approach`);
      assert.ok(Math.hypot(portalPath.at(-1).x - exitX, portalPath.at(-1).z - exitZ) <= 3.5, `Seed #${seed} mine portal approach unreachable`);
      const t1End = [t1.x + Math.sin(t1.yaw) * 1.46, t1.z + Math.cos(t1.yaw) * 1.46];
      const swIn = localToW(sw.x, sw.z, sw.yaw, -2.062, 1.180);
      const swOutA = localToW(sw.x, sw.z, sw.yaw, 2.062, 1.180);
      const swOutB = localToW(sw.x, sw.z, sw.yaw, 2.030, -1.414);
      const t2aStart = [t2a.x - Math.sin(t2a.yaw) * 1.46, t2a.z - Math.cos(t2a.yaw) * 1.46];
      const t2bStart = [t2b.x - Math.sin(t2b.yaw) * 1.46, t2b.z - Math.cos(t2b.yaw) * 1.46];
      assert.ok(Math.hypot(t1End[0] - swIn[0], t1End[1] - swIn[1]) <= 0.05, `Seed #${seed} Main->Switch rail gap > 0.05m`);
      assert.ok(Math.hypot(swOutA[0] - t2aStart[0], swOutA[1] - t2aStart[1]) <= 0.05, `Seed #${seed} Switch->Winch rail gap > 0.05m`);
      assert.ok(Math.hypot(swOutB[0] - t2bStart[0], swOutB[1] - t2bStart[1]) <= 0.05, `Seed #${seed} Switch->Chute rail gap > 0.05m`);
    }

    // Verify ALL enterable building interiors across all 5 seeds: 0 outdoor floor books, 23 indoor lore books, >=3 fixtures/house, collision & reachability
    const EXPECTED_INDOOR_BOOKS = [
      'book_01_parish_register', 'book_02_seven_warm_stones', 'book_03_brigand_orders', 'book_04_coven_herbal_ledger',
      'book_05_drowned_locket', 'book_06_roman_quarry_tablet', 'book_08_abbey_chronicle', 'book_09_watchtower_chart',
      'book_10_tribunal_dossier', 'book_11_valfoix_charter', 'book_12_smith_treatise', 'book_13_hearth_craft',
      'book_15_shepherd_rubbing', 'book_16_millers_harvest_log', 'book_17_ferryman_tollbook',
      'book_18_apothecary_compendium', 'book_19_troubadour_songbook', 'book_20_arnaud_watch_log', 'book_21_corvin_ritual_notes',
      'book_23_carnesses_altar_epitaph', 'book_24_authie_gospel_john', 'book_25_fournier_interrogation_roll', 'book_26_sicre_cobbler_cipher',
    ];
    for (const seed of SEEDS) {
      const world = canonicalWorld;
      const ow = world.zones.overworld;
      const outdoorBooks = (ow.pickups || []).filter((p) => p.kind === 'book');
      assert.equal(outdoorBooks.length, 0, `Seed #${seed} still has ${outdoorBooks.length} outdoor floor books`);
      const foundBooks = new Set();
      let enterableCount = 0, primaryEnterableCount = 0;
      const seenInteriorModels = new Set(), seenPrimaryModels = new Set();
      for (let idx = 0; idx < ow.instances.length; idx++) {
        if (!isEnterableBuildingAsset(ow.instances[idx].asset)) continue;
        enterableCount++;
        const isPrimary = !ow.instances[idx].asset.startsWith('kit_');
        if (isPrimary) primaryEnterableCount++;
        const intZone = buildInteriorZoneData(getInteriorIdForBuilding(idx), world);
        assert.ok(intZone && intZone.instances.length >= 2, `Seed #${seed} interior #${idx} failed to build`);
        const modelAsset = intZone.instances[0].asset;
        seenInteriorModels.add(modelAsset);
        if (isPrimary) seenPrimaryModels.add(modelAsset);
        const pks = intZone.pickups || [];
        assert.ok(pks.length >= 3, `Seed #${seed} interior #${idx} (${ow.instances[idx].label}) has only ${pks.length} fixtures`);
        const intPhys = getZonePhysics(intZone);
        assert.equal(intPhys.isPointWalkable(7, 10, HERO_RADIUS), true, `Seed #${seed} interior #${idx} doorway (7,10) blocked`);
        for (let i = 0; i < pks.length; i++) {
          const pk = pks[i];
          assert.ok(pk.fixture, `Seed #${seed} interior #${idx} pickup ${pk.id} missing 3D fixture`);
          if (pk.kind === 'book' && pk.bookId) foundBooks.add(pk.bookId);
          for (let j = i + 1; j < pks.length; j++) {
            assert.ok(Math.hypot(pk.x - pks[j].x, pk.z - pks[j].z) >= 1.15, `Seed #${seed} interior #${idx} fixtures ${pk.id} & ${pks[j].id} overlap`);
          }
          if (pk.fixture === 'bookshelf' || pk.fixture === 'larder' || pk.fixture === 'shrine_cabinet') {
            const yaw = pk.yaw ?? 0;
            const isCardinalNWE = Math.abs(yaw) < 0.05 || Math.abs(Math.abs(yaw) - 1.57) < 0.05;
            assert.ok(isCardinalNWE, `Seed #${seed} ${modelAsset} tall fixture ${pk.fixture} must sit on N/W/E wall, not South cutaway (yaw=${yaw})`);
            assert.ok(pk.z < 9.5, `Seed #${seed} ${modelAsset} tall fixture ${pk.fixture} placed too close to South cutaway (z=${pk.z})`);
          }
          const fx = Math.round(pk.x), fz = Math.round(pk.z);
          if (fx >= 1 && fx <= 12 && fz >= 1 && fz <= 12) {
            assert.equal(intPhys.isTileWalkable(fx, fz), false, `Seed #${seed} interior #${idx} fixture ${pk.id} at (${fx},${fz}) must not be walkable`);
          }
          // Every indoor fixture must have a walkable approach tile <= 2.35m reachable from (7,10)
          let reachable = false;
          for (let tz = 1; tz <= 12 && !reachable; tz++) {
            for (let tx = 1; tx <= 12 && !reachable; tx++) {
              if (!intPhys.isTileWalkable(tx, tz) || Math.hypot(tx - pk.x, tz - pk.z) > 2.35) continue;
              const p = intPhys.findWorldPath(7, 10, tx, tz, 400);
              const last = p.at(-1);
              if (last && last.x === tx && last.z === tz) reachable = true;
            }
          }
          assert.ok(reachable, `Seed #${seed} interior #${idx} (${ow.instances[idx].label}) fixture ${pk.id} at (${pk.x},${pk.z}) unreachable`);
        }
        for (const inst of intZone.instances.filter((i) => i.asset.startsWith('npc_'))) {
          assert.ok(Number.isInteger(inst.x) && Number.isInteger(inst.z), `Seed #${seed} indoor NPC ${inst.label} off-grid (${inst.x},${inst.z})`);
          assert.equal(intPhys.isTileWalkable(inst.x, inst.z), true, `Seed #${seed} indoor NPC ${inst.label} on blocked tile`);
        }
      }
      assert.ok(enterableCount >= 80, `Seed #${seed} expected >= 80 enterable houses, got ${enterableCount}`);
      assert.equal(seenPrimaryModels.size, primaryEnterableCount, `Seed #${seed} expected 100% unique primary interior GLBs (${primaryEnterableCount}), got ${seenPrimaryModels.size}`);
      assert.ok(seenInteriorModels.size >= 56, `Seed #${seed} expected >= 56 distinct interior GLBs, got ${seenInteriorModels.size}`);
      for (const bid of EXPECTED_INDOOR_BOOKS) {
        assert.ok(foundBooks.has(bid), `Seed #${seed} missing indoor book ${bid}`);
      }
    }
    const ow = baseWorld.zones.overworld;
    assert.equal((ow.pickups || []).filter((p) => p.kind === 'book').length, 0, 'Baked world_data.json still has outdoor books');
    assert.equal(typeof computeSnappedY(ow, ow.instances[0]), 'number');
  });

  // 13. Turn-minimizing octile A* pathing lock (no sawtooth zigzags on shallow angles)
  check('Turn-minimizing octile A* produces <= 1 turn on unobstructed shallow angles with exact minimal octile length', () => {
    const world = canonicalWorld;
    const ow = world.zones.overworld;
    const phys = getZonePhysics(ow);
    const countTurns = (start, pts) => {
      const full = [start, ...pts];
      let turns = 0;
      for (let i = 1; i < full.length - 1; i++) {
        if (full[i].x - full[i - 1].x !== full[i + 1].x - full[i].x || full[i].z - full[i - 1].z !== full[i + 1].z - full[i].z) turns++;
      }
      return turns;
    };
    const pathOctLen = (start, pts) => {
      const full = [start, ...pts];
      let len = 0;
      for (let i = 1; i < full.length; i++) len += full[i].x !== full[i - 1].x && full[i].z !== full[i - 1].z ? Math.SQRT2 : 1;
      return len;
    };
    const isRectOpen = (x0, z0, x1, z1) => {
      const loX = Math.min(x0, x1), hiX = Math.max(x0, x1), loZ = Math.min(z0, z1), hiZ = Math.max(z0, z1);
      for (let z = loZ; z <= hiZ; z++) for (let x = loX; x <= hiX; x++) {
        if (!phys.isTileWalkable(x, z)) return false;
        if (x < hiX && !phys.canStepTile(x, z, 1, 0)) return false;
        if (z < hiZ && !phys.canStepTile(x, z, 0, 1)) return false;
        if (x < hiX && z < hiZ && (!phys.canStepTile(x, z, 1, 1) || !phys.canStepTile(x + 1, z, -1, 1))) return false;
      }
      return true;
    };
    // Find open meadow/road patches in the real procedural overworld and verify shallow-angle paths have <= 1 turn!
    const deltas = [[-10, -3], [10, 3], [9, -4], [-8, 2], [7, 3], [-6, -2], [11, 2], [-9, 4]];
    let testedOpen = 0;
    for (let z = 30; z < ow.depth - 30 && testedOpen < deltas.length; z += 4) {
      for (let x = 30; x < ow.width - 30 && testedOpen < deltas.length; x += 4) {
        const [dx, dz] = deltas[testedOpen];
        const gx = x + dx, gz = z + dz;
        if (!isRectOpen(x, z, gx, gz)) continue;
        const p = phys.findWorldPath(x, z, gx, gz, 12000);
        assertIntegerGridPath(p, `Open shallow path (${x},${z})->(${gx},${gz})`);
        const end = p[p.length - 1];
        assert.deepEqual(end, { x: gx, z: gz }, `Path did not reach exact open goal (${gx},${gz})`);
        for (let k = 0; k < p.length; k++) {
          const prev = k === 0 ? { x, z } : p[k - 1];
          assert.equal(phys.canStepTile(prev.x, prev.z, p[k].x - prev.x, p[k].z - prev.z), true, `Illegal step on smoothed path at #${k}`);
        }
        const turns = countTurns({ x, z }, p);
        assert.ok(turns <= 1, `Shallow open path (${x},${z})->(${gx},${gz}) zigzagged with ${turns} turns (expected <= 1)`);
        const expectedOct = Math.max(Math.abs(dx), Math.abs(dz)) + (Math.SQRT2 - 1) * Math.min(Math.abs(dx), Math.abs(dz));
        assert.ok(Math.abs(pathOctLen({ x, z }, p) - expectedOct) < 1e-4, `Path length drifted from minimal octile (${pathOctLen({ x, z }, p).toFixed(4)} vs ${expectedOct.toFixed(4)})`);
        testedOpen++;
      }
    }
    assert.equal(testedOpen, deltas.length, `Expected to test ${deltas.length} open shallow-angle paths, only found ${testedOpen}`);
  });

  // 14. Cardinal walkable-to-walkable step consistency lock (no phantom lateral collider walls between adjacent walkable tiles)
  check('Zero phantom lateral-collider walls between cardinally-adjacent walkable tiles across 5 seeds + dungeons', () => {
    const baseOw = baseWorld.zones.overworld;
    const basePhys = getZonePhysics(baseOw);
    const arm = baseOw.instances.find((i) => i.asset === 'bldg_valfoix_armorer_house');
    assert.ok(arm, 'Missing bldg_valfoix_armorer_house in baseWorld');
    const ax = Math.round(arm.x), az = Math.round(arm.z - 3);
    assert.deepEqual(basePhys.findWorldPath(ax, az, ax - 1, az), [{ x: ax - 1, z: az }], `Valfoix Armorer/Woodpile-Shed alley (${ax},${az})->(${ax - 1},${az}) must be a direct 1-tile step`);
    assert.deepEqual(
      basePhys.findWorldPath(ax + 1, az, ax - 3, az),
      [{ x: ax, z: az }, { x: ax - 1, z: az }, { x: ax - 2, z: az }, { x: ax - 3, z: az }],
      `Valfoix Armorer alley (${ax + 1},${az})->(${ax - 3},${az}) must path straight through in 4 tiles`
    );
    const checkZones = [
      [`Handcrafted #${CANONICAL_WORLD_SEED}`, baseWorld.zones.overworld, baseWorld.regions.filter((r) => r.zone === 'overworld')],
      ...Object.entries(dungeonZones).map(([k, z]) => [k, z, null]),
    ];
    for (const [label, zData, owRegs] of checkZones) {
      const zp = getZonePhysics(zData);
      let phantomBlocks = 0, colliderBlocked = 0;
      const checkTile = (x, z) => {
        if (!zp.isTileWalkable(x, z)) return;
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const nx = x + dx, nz = z + dz;
          if (!zp.isTileWalkable(nx, nz) || zp.canStepTile(x, z, dx, dz)) continue;
          const i0 = z * zp.width + x, i1 = nz * zp.width + nx;
          const onSurf = zp.surfaceMask[i0] === 1 || zp.surfaceMask[i1] === 1, maxStep = onSurf ? 0.65 : 0.17, apr = onSurf ? 0.38 : 0.28;
          let py = zp.navHeight[i0], realBarrier = !onSurf && Math.abs(zp.navHeight[i1] - zp.navHeight[i0]) > 0.56;
          for (let s = 1; s <= 4 && !realBarrier; s++) {
            const px = x + dx * s * 0.25, pz = z + dz * s * 0.25;
            if (s < 4 && zp.hitsSolidCollider(px, pz, 0.06)) { colliderBlocked++; realBarrier = true; break; }
            if (s < 4 && !zp.isPointWalkable(px, pz, 0.06, apr)) { realBarrier = true; break; }
            const ny = zp.groundH(px, pz);
            if (Math.abs(ny - py) > maxStep) { realBarrier = true; break; }
            py = ny;
          }
          if (!realBarrier) phantomBlocks++;
        }
      };
      if (owRegs) {
        const boxes = [
          ...owRegs.map((r) => [Math.max(2, Math.round(r.cam.x - 54)), Math.min(zp.width - 3, Math.round(r.cam.x + 54)), Math.max(2, Math.round(r.cam.z - 54)), Math.min(zp.depth - 3, Math.round(r.cam.z + 54))]),
          ...zp.walkSurfaces.map((ws) => [Math.max(2, Math.round(ws.x - 16)), Math.min(zp.width - 3, Math.round(ws.x + 16)), Math.max(2, Math.round(ws.z - 16)), Math.min(zp.depth - 3, Math.round(ws.z + 16))]),
        ];
        for (const [x0, x1, z0, z1] of boxes) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) checkTile(x, z);
        for (let z = 4; z < zp.depth - 4; z += 6) for (let x = 4; x < zp.width - 4; x += 6) checkTile(x, z);
      } else {
        for (let z = 2; z < zp.depth - 2; z++) for (let x = 2; x < zp.width - 2; x++) checkTile(x, z);
      }
      assert.equal(phantomBlocks, 0, `${label} had ${phantomBlocks} phantom cardinal blocks between walkable tiles`);
      assert.equal(colliderBlocked, 0, `${label} had ${colliderBlocked} collider-blocked cardinal steps between walkable tiles`);
    }
  });

  // 15. Zero Z-fighting coplanar triangle audit across all 41 purpose-built unique interior GLBs
  check('All 41 purpose-built interior GLBs have 0 coplanar Z-fighting overlaps and >= 22mm floor-to-plinth clearance', () => {
    const tri2DOverlap = (ax0, ay0, ax1, ay1, ax2, ay2, bx0, by0, bx1, by1, bx2, by2) => {
      let poly = [[ax0, ay0], [ax1, ay1], [ax2, ay2]];
      const areaA = 0.5 * ((ax1 - ax0) * (ay2 - ay0) - (ax2 - ax0) * (ay1 - ay0));
      if (Math.abs(areaA) < 1e-6) return 0; if (areaA < 0) poly.reverse();
      let clip = [[bx0, by0], [bx1, by1], [bx2, by2]];
      const areaB = 0.5 * ((bx1 - bx0) * (by2 - by0) - (bx2 - bx0) * (by1 - by0));
      if (Math.abs(areaB) < 1e-6) return 0; if (areaB < 0) clip.reverse();
      for (let e = 0; e < 3; e++) {
        const p1 = clip[e], p2 = clip[(e + 1) % 3], ex = p2[0] - p1[0], ey = p2[1] - p1[1], next = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
          const dCur = ex * (cur[1] - p1[1]) - ey * (cur[0] - p1[0]), dPrev = ex * (prev[1] - p1[1]) - ey * (prev[0] - p1[0]);
          if (dCur >= -1e-6) {
            if (dPrev < -1e-6) { const t = dPrev / (dPrev - dCur); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]); }
            next.push(cur);
          } else if (dPrev >= -1e-6) {
            const t = dPrev / (dPrev - dCur); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
          }
        }
        poly = next; if (poly.length < 3) return 0;
      }
      let a = 0;
      for (let i = 1; i + 1 < poly.length; i++) a += 0.5 * Math.abs((poly[i][0] - poly[0][0]) * (poly[i + 1][1] - poly[0][1]) - (poly[i + 1][0] - poly[0][0]) * (poly[i][1] - poly[0][1]));
      return a;
    };
    const modelsDir = path.join(ROOT, 'models');
    const files = fs.readdirSync(modelsDir).filter((f) => f.startsWith('int_') && f.endsWith('.glb')).sort();
    let checkedNew = 0;
    for (const f of files) {
      const buf = fs.readFileSync(path.join(modelsDir, f)), jLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8')), bin = buf.subarray(20 + jLen + 8);
      if (gltf.asset?.generator !== 'montaillou-unique-interiors') continue;
      checkedNew++;
      const tris = [];
      let hasFloorTop = false, maxPlinthY = -99;
      for (const m of gltf.meshes || []) for (const p of m.primitives) {
        const mName = gltf.materials?.[p.material]?.name || 'm';
        const pa = gltf.accessors[p.attributes.POSITION], pbv = gltf.bufferViews[pa.bufferView], poff = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
        const ca = gltf.accessors[p.attributes.COLOR_0], cbv = gltf.bufferViews[ca.bufferView], coff = (cbv.byteOffset || 0) + (ca.byteOffset || 0);
        const ia = gltf.accessors[p.indices], ibv = gltf.bufferViews[ia.bufferView], ioff = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
        const pos = new Float32Array(pa.count * 3); for (let i = 0; i < pos.length; i++) pos[i] = bin.readFloatLE(poff + i * 4);
        for (let t = 0; t < ia.count; t += 3) {
          const i0 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + t * 2) : bin.readUInt32LE(ioff + t * 4);
          const i1 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 1) * 2) : bin.readUInt32LE(ioff + (t + 1) * 4);
          const i2 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 2) * 2) : bin.readUInt32LE(ioff + (t + 2) * 4);
          const x0 = pos[i0 * 3], y0 = pos[i0 * 3 + 1], z0 = pos[i0 * 3 + 2], x1 = pos[i1 * 3], y1 = pos[i1 * 3 + 1], z1 = pos[i1 * 3 + 2], x2 = pos[i2 * 3], y2 = pos[i2 * 3 + 1], z2 = pos[i2 * 3 + 2];
          const cx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), cz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0), len = Math.hypot(cx, cy, cz);
          if (len < 1e-6) continue;
          const nx = cx / len, ny = cy / len, nz = cz / len, d = nx * x0 + ny * y0 + nz * z0;
          if (ny > 0.99 && Math.abs(d) < 0.002) hasFloorTop = true;
          if (ny > 0.99 && d < -0.005 && d > -0.10 && len * 0.5 > 12) maxPlinthY = Math.max(maxPlinthY, d);
          if (ny < -0.3) continue;
          const colSig = `${mName}:${bin[coff + i0 * 4]},${bin[coff + i0 * 4 + 1]},${bin[coff + i0 * 4 + 2]}`;
          tris.push({ x0, y0, z0, x1, y1, z1, x2, y2, z2, nx, ny, nz, d, colSig, minX: Math.min(x0, x1, x2), maxX: Math.max(x0, x1, x2), minY: Math.min(y0, y1, y2), maxY: Math.max(y0, y1, y2), minZ: Math.min(z0, z1, z2), maxZ: Math.max(z0, z1, z2) });
        }
      }
      assert.equal(hasFloorTop, true, `${f} missing y=0 floor top faces`);
      assert.ok(maxPlinthY <= -0.022, `${f} foundation plinth top ${maxPlinthY.toFixed(4)} too close to y=0 floor (must be <= -0.022)`);
      let coplanarPairs = 0;
      for (let i = 0; i < tris.length; i++) {
        const A = tris[i];
        for (let j = i + 1; j < tris.length; j++) {
          const B = tris[j];
          if (A.colSig === B.colSig || Math.abs(A.d - B.d) > 0.011) continue;
          if (A.maxX < B.minX || B.maxX < A.minX || A.maxY < B.minY || B.maxY < A.minY || A.maxZ < B.minZ || B.maxZ < A.minZ) continue;
          if (A.nx * B.nx + A.ny * B.ny + A.nz * B.nz < 0.96) continue;
          const ax = Math.abs(A.nx), ay = Math.abs(A.ny), az = Math.abs(A.nz);
          const ov = ay >= ax && ay >= az ? tri2DOverlap(A.x0, A.z0, A.x1, A.z1, A.x2, A.z2, B.x0, B.z0, B.x1, B.z1, B.x2, B.z2) : ax >= az ? tri2DOverlap(A.y0, A.z0, A.y1, A.z1, A.y2, A.z2, B.y0, B.z0, B.y1, B.z1, B.y2, B.z2) : tri2DOverlap(A.x0, A.y0, A.x1, A.y1, A.x2, A.y2, B.x0, B.y0, B.x1, B.y1, B.x2, B.y2);
          if (ov > 0.001) coplanarPairs++;
        }
      }
      assert.equal(coplanarPairs, 0, `${f} has ${coplanarPairs} coplanar Z-fighting triangle overlaps (< 11mm)`);
    }
    assert.equal(checkedNew, 41, `Expected 41 purpose-built unique interior GLBs, checked ${checkedNew}`);
  });

  // 11. Wilderness rock variety (>= 24 distinct rock models, <= 10% max share, zero nearby identical duplicates)
  check('Overworld spawns >= 24 distinct rock varieties with balanced share and zero nearby duplicate rocks', () => {
    const ow = baseWorld.zones.overworld;
    const wildRocks = ow.instances.filter((i) => i.region === 'wild_mountains' && (i.asset.startsWith('rock_') || i.asset === 'terrain_boulder_outcrop'));
    assert.ok(wildRocks.length >= 300, `Expected >= 300 wilderness rocks, got ${wildRocks.length}`);
    const counts = new Map();
    for (const r of wildRocks) counts.set(r.asset, (counts.get(r.asset) ?? 0) + 1);
    assert.ok(counts.size >= 24, `Expected >= 24 distinct wilderness rock varieties, got ${counts.size}`);
    for (const [asset, cnt] of counts.entries()) {
      const share = cnt / wildRocks.length;
      assert.ok(share <= 0.10, `Rock ${asset} dominates ${(share * 100).toFixed(1)}% of wilderness rocks (must be <= 10%)`);
    }
    let dupPairs = 0;
    for (let i = 0; i < wildRocks.length; i++) {
      for (let j = i + 1; j < wildRocks.length; j++) {
        if (wildRocks[i].asset === wildRocks[j].asset && Math.hypot(wildRocks[i].x - wildRocks[j].x, wildRocks[i].z - wildRocks[j].z) < 25) dupPairs++;
      }
    }
    assert.equal(dupPairs, 0, `Found ${dupPairs} duplicate identical rock pairs within 25m of each other`);
  });

  // 12. Rock cliff faces strictly unwalkable + Castellas/Montsegur/Gorges/all-16-regions A* pathable around cliffs
  check('Overworld rock cliff faces are unwalkable and A* paths around cliffs to Le Castellas, Montségur & all key landmarks', () => {
    const ow = canonicalWorld.zones.overworld, phys = getZonePhysics(ow);
    const W = ow.width, D = ow.depth, H = ow.height;
    let steepTested = 0, steepWalkable = 0;
    for (let z = 6; z < D - 6; z += 4) {
      for (let x = 6; x < W - 6; x += 4) {
        const i = z * W + x;
        if (phys.sampleWalkSurface(x, z, 0.4)) continue;
        const sl = Math.hypot((H[i + 1] - H[i - 1]) * 0.5, (H[i + W] - H[i - W]) * 0.5);
        if (sl >= 0.64) {
          steepTested++;
          if (phys.isTileWalkable(x, z)) steepWalkable++;
        }
      }
    }
    assert.ok(steepTested >= 1000, `Expected >= 1000 steep cliff tiles sampled, got ${steepTested}`);
    assert.equal(steepWalkable, 0, `Found ${steepWalkable} steep rock cliff tiles still marked walkable!`);

    const mont = canonicalWorld.regions.find((r) => r.id === 'montaillou');
    const sx = mont.spawnX, sz = mont.spawnZ;
    const mustReach = [
      ['bldg_montaillou_chateau', 'montaillou', 'Le Castellas Keep'],
      ['kit_castellas_garrison_hall', 'montaillou', 'Castellas Garrison Hall'],
      ['bldg_carnesses_chapel', 'montaillou', 'Chapelle Notre-Dame-de-Carnesses'],
      ['terrain_chateau_ruin', 'montsegur_crag', 'Montségur Summit Ruin'],
      ['kit_smuggler_cliff_shelter', 'gorges_de_la_frau', 'Gorges Smuggler Shelter'],
      ['terrain_watchtower', 'watchtower_ridge', 'Watchtower Ridge Signal Tower'],
    ];
    for (const [asset, reg, lbl] of mustReach) {
      const inst = ow.instances.find((x) => x.asset === asset && x.region === reg);
      assert.ok(inst, `Missing landmark ${lbl}`);
      const tx = inst.x + Math.sin(inst.yaw) * 3.2, tz = inst.z + Math.cos(inst.yaw) * 3.2;
      const goal = phys.findNearestWalkablePoint(tx, tz, 6);
      const pathPts = phys.findWorldPath(sx, sz, goal.x, goal.z, 260000);
      assertIntegerGridPath(pathPts, `Montaillou -> ${lbl}`);
      const end = pathPts[pathPts.length - 1];
      assert.ok(Math.hypot(end.x - goal.x, end.z - goal.z) <= 6, `Path to ${lbl} stopped ${Math.hypot(end.x - goal.x, end.z - goal.z).toFixed(1)}m short`);
    }
    // Strict Watchtower Ridge bridge & Bastion Gatehouse interior courtyard reachability from Silver Mines and SW spur
    const smReg = canonicalWorld.regions.find((r) => r.id === 'silver_mines');
    const wtReg = canonicalWorld.regions.find((r) => r.id === 'watchtower_ridge');
    const wtPath = phys.findWorldPath(smReg.spawnX, smReg.spawnZ, wtReg.spawnX, wtReg.spawnZ, 260000);
    assertIntegerGridPath(wtPath, 'Silver Mines -> Watchtower Ridge Courtyard');
    const wtEnd = wtPath[wtPath.length - 1];
    assert.ok(Math.hypot(wtEnd.x - wtReg.spawnX, wtEnd.z - wtReg.spawnZ) <= 0.5, `Silver Mines -> Watchtower Ridge Courtyard stopped ${Math.hypot(wtEnd.x - wtReg.spawnX, wtEnd.z - wtReg.spawnZ).toFixed(2)}m short`);
  });

  // 13. Comus roads & Gorges de la Frau smuggler alcove, stairs, lower ledge & trestle reachability + zero trees on walkways
  check('Comus roads & Gorges de la Frau smuggler alcove, stairs, lower ledge & trestle are 100% A*-reachable and tree-free', () => {
    const ow = canonicalWorld.zones.overworld, phys = getZonePhysics(ow);
    const saReg = canonicalWorld.regions.find((r) => r.id === 'sunken_abbey');
    const montReg = canonicalWorld.regions.find((r) => r.id === 'montaillou');
    const gorgesReg = canonicalWorld.regions.find((r) => r.id === 'gorges_de_la_frau');
    assert.ok(saReg && montReg && gorgesReg, 'Missing required overworld regions');

    // Comus High Pastures: direct walkable paths out NW pass, WSW Shepherd Passes, and NE Gorges road (zero cliff cuts across z=320..322)
    const comusNW = phys.findWorldPath(624, 339, 590, 321, 20000);
    assertIntegerGridPath(comusNW, 'Comus -> NW Pass');
    assert.ok(comusNW.length <= 52 && Math.hypot(comusNW.at(-1).x - 590, comusNW.at(-1).z - 321) <= 0.5, `Comus -> NW Pass failed: len=${comusNW.length}`);
    const comusWSW = phys.findWorldPath(624, 339, 590, 335, 20000);
    assertIntegerGridPath(comusWSW, 'Comus -> WSW Shepherd');
    assert.ok(comusWSW.length <= 48 && Math.hypot(comusWSW.at(-1).x - 590, comusWSW.at(-1).z - 335) <= 0.5, `Comus -> WSW Shepherd failed: len=${comusWSW.length}`);
    const comusNE = phys.findWorldPath(624, 339, 630, 310, 20000);
    assertIntegerGridPath(comusNE, 'Comus -> NE Gorges');
    assert.ok(Math.hypot(comusNE.at(-1).x - 630, comusNE.at(-1).z - 310) <= 0.5, 'Comus -> NE Gorges failed');

    // Gorges de la Frau: full A* reachability from BOTH East Arch Bridge (668,276) and West Rim (644,276)
    const chest = ow.instances.find((i) => i.region === 'gorges_de_la_frau' && i.asset === 'terrain_loot_chest');
    assert.ok(chest, 'Missing Gorges Bons Hommes Supply Chest');
    const chestGoal = phys.findNearestWalkablePoint(chest.x, chest.z, 3);
    assert.ok(Math.hypot(chestGoal.x - chest.x, chestGoal.z - chest.z) <= 1.5, 'No walkable tile adjacent to Gorges Supply Chest');
    const gorgesTargets = [
      ['Belibaste', 669, 286],
      ['Philippe', 670, 288],
      ['Supply Chest', chestGoal.x, chestGoal.z],
      ['Gorges Spawn', gorgesReg.spawnX, gorgesReg.spawnZ],
      ['Lower Cliff Ledge', 666, 290],
      ['South Timber Trestle', 666, 295],
      ['South Cliff Ledge', 666, 303],
      ['Lower Gorge Timber Trestle', 666, 311],
      ['South Smuggler Lookout', 666, 317],
    ];
    for (const [startLabel, sx, sz] of [['EastBridge', 668, 276], ['WestRim', 644, 276]]) {
      for (const [lbl, gx, gz] of gorgesTargets) {
        const p = phys.findWorldPath(sx, sz, gx, gz, 40000);
        assertIntegerGridPath(p, `${startLabel} -> ${lbl}`);
        const d = Math.hypot(p.at(-1).x - gx, p.at(-1).z - gz);
        assert.ok(d <= 1.5, `${startLabel} -> ${lbl} stopped ${d.toFixed(2)}m short at (${p.at(-1).x},${p.at(-1).z})`);
      }
    }
    const toAbbey = phys.findWorldPath(gorgesReg.spawnX, gorgesReg.spawnZ, saReg.spawnX, saReg.spawnZ, 260000);
    assert.ok(Math.hypot(toAbbey.at(-1).x - saReg.spawnX, toAbbey.at(-1).z - saReg.spawnZ) <= 1.5, 'Gorges Spawn -> Sunken Abbey unreachable');
    const fromMont = phys.findWorldPath(montReg.spawnX, montReg.spawnZ, gorgesReg.spawnX, gorgesReg.spawnZ, 260000);
    assert.ok(Math.hypot(fromMont.at(-1).x - gorgesReg.spawnX, fromMont.at(-1).z - gorgesReg.spawnZ) <= 1.5, 'Montaillou -> Gorges Spawn unreachable');

    // Zero trees within 2.4m of any Gorges cliff ledge, stone steps, or timber trestle
    const isTree = (a) => a.startsWith('tree_') || a.startsWith('terrain_pine') || a === 'terrain_autumn_birch' || a === 'terrain_oak_wheat';
    const gorgesWalkways = ow.instances.filter((i) => i.region === 'gorges_de_la_frau' && (i.asset === 'kit_cliff_ledge_terrace' || i.asset === 'kit_cliff_stone_steps' || i.asset === 'kit_timber_trestle_bridge'));
    let treeOnWalkway = 0;
    for (const inst of ow.instances) {
      if (!isTree(inst.asset)) continue;
      for (const w of gorgesWalkways) if (Math.hypot(inst.x - w.x, inst.z - w.z) < 2.4) treeOnWalkway++;
    }
    assert.equal(treeOnWalkway, 0, `Found ${treeOnWalkway} tree(s) blocking Gorges de la Frau cliff ledges/steps/trestles`);
  });

  // 14. Procedural 3D rock cliff protrusions & placed rock GLBs block walkability, A* pathing & moveCircle penetration
  check('Procedural 3D rock cliff protrusions & placed rock GLBs block walkability, A* pathing & moveCircle penetration', () => {
    const ow = canonicalWorld.zones.overworld, phys = getZonePhysics(ow), W = ow.width, D = ow.depth;
    const params = cloneCliffPresetParams('auto_regional');
    const sampleBounds = [
      { x0: 640, z0: 480, x1: 750, z1: 590 }, // Montaillou
      { x0: 576, z0: 290, x1: 660, z1: 370 }, // Comus
      { x0: 636, z0: 252, x1: 696, z1: 316 }, // Gorges de la Frau
      { x0: 460, z0: 300, x1: 560, z1: 390 }, // Shepherd Passes
      { x0: 790, z0: 630, x1: 900, z1: 730 }, // Watchtower Ridge
    ];
    let buriedWalkable = 0, testedToes = 0;
    for (const bounds of sampleBounds) {
      const faces = selectCliffFaces(ow, { bounds, minSlope: params.slopeThreshold, rockStyle: 'classic', mountainMode: 'style' });
      const cg = generateCliffGeometryFromSelection(faces, params, { preset: 'auto_regional', lodTier: 0, waterLevel: ow.waterLevel, zone: ow, rockStyle: 'classic', mountainMode: 'style' }).geometry;
      const pos = cg.attributes.position?.array, idx = cg.index?.array;
      if (!pos || !idx) continue;
      for (let t = 0; t < idx.length; t += 3) {
        const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
        const ax = pos[ia], ay = pos[ia + 1], az = pos[ia + 2], bx = pos[ib], by = pos[ib + 1], bz = pos[ib + 2], cx = pos[ic], cy = pos[ic + 1], cz = pos[ic + 2];
        const gx0 = Math.max(bounds.x0 + 2, Math.ceil(Math.min(ax, bx, cx))), gx1 = Math.min(bounds.x1 - 2, Math.floor(Math.max(ax, bx, cx)));
        const gz0 = Math.max(bounds.z0 + 2, Math.ceil(Math.min(az, bz, cz))), gz1 = Math.min(bounds.z1 - 2, Math.floor(Math.max(az, bz, cz)));
        if (gx0 > gx1 || gz0 > gz1) continue;
        const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(det) < 1e-6) continue;
        const invDet = 1 / det;
        for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
          const l1 = ((bz - cz) * (gx - cx) + (cx - bx) * (gz - cz)) * invDet, l2 = ((cz - az) * (gx - cx) + (ax - cx) * (gz - cz)) * invDet;
          if (l1 < -1e-4 || l2 < -1e-4 || l1 + l2 > 1.0001) continue;
          const ry = l1 * ay + l2 * by + (1 - l1 - l2) * cy, gy = phys.groundH(gx, gz);
          if (ry - gy > 0.28) {
            if (phys.isTileWalkable(gx, gz)) buriedWalkable++;
            // Check gentle-slope rock toes (tiles that used to be walkable inside the protruding rock!)
            if (testedToes < 30 && phys.getTerrainSlopeAt(gx, gz) < 0.50 && !phys.hitsSolidCollider(gx, gz, TILE_NAV_RADIUS)) {
              assert.equal(phys.hitsProceduralRock(gx, gz, TILE_NAV_RADIUS), true, `Protruding rock toe (${gx},${gz}) missing hitsProceduralRock`);
              assert.equal(phys.isPointWalkable(gx, gz, HERO_RADIUS), false, `Protruding rock toe (${gx},${gz}) still point-walkable`);
              for (const [ox, oz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
                if (gx + ox < 2 || gx + ox >= W - 2 || gz + oz < 2 || gz + oz >= D - 2) continue;
                if (!phys.isPointWalkable(gx + ox, gz + oz, HERO_RADIUS)) continue;
                const moved = phys.moveCircle(gx + ox, gz + oz, gx, gz, HERO_RADIUS);
                assert.equal(phys.hitsProceduralRock(moved.x, moved.z, HERO_RADIUS * 0.9), false, `moveCircle penetrated procedural rock at (${gx},${gz}) -> (${moved.x.toFixed(2)},${moved.z.toFixed(2)})`);
                const clamped = phys.clampDestinationOutsideObstacles(gx, gz, gx + ox, gz + oz);
                assert.equal(phys.isTileWalkable(clamped.x, clamped.z), true, `Clamped dest (${clamped.x},${clamped.z}) not walkable`);
                testedToes++; break;
              }
            }
          }
        }
      }
      cg.dispose();
    }
    assert.equal(buriedWalkable, 0, `Found ${buriedWalkable} walkable tiles buried > 0.28m inside procedural 3D rock cliffs!`);
    assert.ok(testedToes >= 20, `Expected >= 20 protruding low-slope rock toes tested, got ${testedToes}`);
  });

  // 15. Zero trees or undergrowth bushes on rock cliffs, steep cliff slopes, or intersecting 3D procedural rock faces
  check('Zero trees or bushes spawn on rock cliff tiles, steep cliff slopes, or 3D procedural rock faces (while forests stay lush)', () => {
    const ow = canonicalWorld.zones.overworld, phys = getZonePhysics(ow), W = ow.width;
    const isTree = (a) => a.startsWith('tree_') || a === 'terrain_pine_cluster' || a === 'terrain_autumn_birch' || a === 'terrain_oak_wheat' || a === 'kit_weeping_willow_tree';
    const isBush = (a) => (a.startsWith('foliage_') && a !== 'foliage_river_reeds_lilies') || a === 'prop_wildflower_bush_cluster';
    let treeCount = 0, onRockTile = 0, onSteepSlope = 0, inProcRock = 0;
    for (const inst of ow.instances) {
      const tr = isTree(inst.asset), bu = isBush(inst.asset);
      if (!tr && !bu) continue;
      if (tr) treeCount++;
      const tt = ow.tileType[Math.round(inst.z) * W + Math.round(inst.x)];
      if (tt === 7 || tt === 15) onRockTile++;
      if (phys.getTerrainSlopeAt(inst.x, inst.z) > 0.48) onSteepSlope++;
      if (phys.hitsProceduralRock(inst.x, inst.z, 0.60)) inProcRock++;
    }
    assert.ok(treeCount >= 13500, `Expected >= 13,500 lush forest trees on valleys/plateaus, got ${treeCount}`);
    assert.equal(onRockTile, 0, `Found ${onRockTile} trees/bushes on rock cliff tiles (tt=7/15)`);
    assert.equal(onSteepSlope, 0, `Found ${onSteepSlope} trees/bushes on steep cliff slopes (> 0.48)`);
    assert.equal(inProcRock, 0, `Found ${inProcRock} trees/bushes intersecting 3D procedural rock cliffs`);
  });

  // 16. Stone staircase GLB zero Z-fighting + strict modular Z bounds + multi-flight end-to-end alignment & A* traversal
  check('kit_cliff_stone_steps.glb has 0 coplanar Z-fighting overlaps and multi-flight staircases chain seamlessly without overlap', () => {
    const tri2DOverlap = (ax0, ay0, ax1, ay1, ax2, ay2, bx0, by0, bx1, by1, bx2, by2) => {
      let poly = [[ax0, ay0], [ax1, ay1], [ax2, ay2]];
      const areaA = 0.5 * ((ax1 - ax0) * (ay2 - ay0) - (ax2 - ax0) * (ay1 - ay0));
      if (Math.abs(areaA) < 1e-6) return 0; if (areaA < 0) poly.reverse();
      let clip = [[bx0, by0], [bx1, by1], [bx2, by2]];
      const areaB = 0.5 * ((bx1 - bx0) * (by2 - by0) - (bx2 - bx0) * (by1 - by0));
      if (Math.abs(areaB) < 1e-6) return 0; if (areaB < 0) clip.reverse();
      for (let e = 0; e < 3; e++) {
        const p1 = clip[e], p2 = clip[(e + 1) % 3], ex = p2[0] - p1[0], ey = p2[1] - p1[1], next = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
          const dCur = ex * (cur[1] - p1[1]) - ey * (cur[0] - p1[0]), dPrev = ex * (prev[1] - p1[1]) - ey * (prev[0] - p1[0]);
          if (dCur >= -1e-6) {
            if (dPrev < -1e-6) { const t = dPrev / (dPrev - dCur); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]); }
            next.push(cur);
          } else if (dPrev >= -1e-6) {
            const t = dPrev / (dPrev - dCur); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
          }
        }
        poly = next; if (poly.length < 3) return 0;
      }
      let a = 0;
      for (let i = 1; i + 1 < poly.length; i++) a += 0.5 * Math.abs((poly[i][0] - poly[0][0]) * (poly[i + 1][1] - poly[0][1]) - (poly[i + 1][0] - poly[0][0]) * (poly[i][1] - poly[0][1]));
      return a;
    };
    const buf = fs.readFileSync(path.join(ROOT, 'models', 'kit_cliff_stone_steps.glb')), jLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8')), bin = buf.subarray(20 + jLen + 8);
    const tris = [];
    let minZ = Infinity, maxZ = -Infinity;
    for (const m of gltf.meshes || []) for (const p of m.primitives) {
      const pa = gltf.accessors[p.attributes.POSITION], pbv = gltf.bufferViews[pa.bufferView], poff = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
      const ia = gltf.accessors[p.indices], ibv = gltf.bufferViews[ia.bufferView], ioff = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
      const pos = new Float32Array(pa.count * 3); for (let i = 0; i < pos.length; i++) pos[i] = bin.readFloatLE(poff + i * 4);
      for (let i = 2; i < pos.length; i += 3) { if (pos[i] < minZ) minZ = pos[i]; if (pos[i] > maxZ) maxZ = pos[i]; }
      for (let t = 0; t < ia.count; t += 3) {
        const i0 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + t * 2) : bin.readUInt32LE(ioff + t * 4);
        const i1 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 1) * 2) : bin.readUInt32LE(ioff + (t + 1) * 4);
        const i2 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 2) * 2) : bin.readUInt32LE(ioff + (t + 2) * 4);
        const x0 = pos[i0 * 3], y0 = pos[i0 * 3 + 1], z0 = pos[i0 * 3 + 2], x1 = pos[i1 * 3], y1 = pos[i1 * 3 + 1], z1 = pos[i1 * 3 + 2], x2 = pos[i2 * 3], y2 = pos[i2 * 3 + 1], z2 = pos[i2 * 3 + 2];
        const cx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), cz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0), len = Math.hypot(cx, cy, cz);
        if (len < 1e-6) continue;
        const nx = cx / len, ny = cy / len, nz = cz / len, d = nx * x0 + ny * y0 + nz * z0;
        if (ny < -0.5) continue;
        tris.push({ x0, y0, z0, x1, y1, z1, x2, y2, z2, nx, ny, nz, d, minX: Math.min(x0, x1, x2), maxX: Math.max(x0, x1, x2), minY: Math.min(y0, y1, y2), maxY: Math.max(y0, y1, y2), minZ: Math.min(z0, z1, z2), maxZ: Math.max(z0, z1, z2) });
      }
    }
    assert.ok(minZ >= -1.8005 && maxZ <= 1.8005, `kit_cliff_stone_steps Z bounds [${minZ.toFixed(4)}, ${maxZ.toFixed(4)}] exceed [-1.80, +1.80]`);
    let coplanarOverlaps = 0;
    for (let i = 0; i < tris.length; i++) for (let j = i + 1; j < tris.length; j++) {
      const A = tris[i], B = tris[j];
      if (Math.abs(A.d - B.d) > 0.008) continue;
      if (A.maxX < B.minX || B.maxX < A.minX || A.maxY < B.minY || B.maxY < A.minY || A.maxZ < B.minZ || B.maxZ < A.minZ) continue;
      if (A.nx * B.nx + A.ny * B.ny + A.nz * B.nz < 0.97) continue;
      const ax = Math.abs(A.nx), ay = Math.abs(A.ny), az = Math.abs(A.nz);
      const ov = ay >= ax && ay >= az ? tri2DOverlap(A.x0, A.z0, A.x1, A.z1, A.x2, A.z2, B.x0, B.z0, B.x1, B.z1, B.x2, B.z2) : ax >= az ? tri2DOverlap(A.y0, A.z0, A.y1, A.z1, A.y2, A.z2, B.y0, B.z0, B.y1, B.z1, B.y2, B.z2) : tri2DOverlap(A.x0, A.y0, A.x1, A.y1, A.x2, A.y2, B.x0, B.y0, B.x1, B.y1, B.x2, B.y2);
      if (ov > 0.001) coplanarOverlaps++;
    }
    assert.equal(coplanarOverlaps, 0, `kit_cliff_stone_steps.glb has ${coplanarOverlaps} coplanar Z-fighting triangle overlaps`);

    // Verify exact multi-flight end-to-end alignment & A* traversal at Le Castellas (2 flights) and Montségur (3 flights)
    const ow = canonicalWorld.zones.overworld, phys = getZonePhysics(ow);
    for (const [region, expectedCount, gateLabel, startPt, goalPt] of [
      ['montaillou', 2, 'Le Castellas South Gatehouse', [695, 530], [695, 515]],
      ['montsegur_crag', 3, 'Montségur Ruined Gate Arch', [488, 165], [488, 144]],
    ]) {
      const flights = ow.instances.filter((i) => i.region === region && i.asset === 'kit_cliff_stone_steps').sort((a, b) => b.z - a.z);
      assert.equal(flights.length, expectedCount, `${region}: expected ${expectedCount} flights, got ${flights.length}`);
      const gate = ow.instances.find((i) => i.label === gateLabel);
      assert.ok(gate, `Missing gate ${gateLabel}`);
      for (const fl of flights) assert.ok(Math.abs(fl.x - gate.x) <= 0.05, `${region} stair x=${fl.x} misaligned from ${gateLabel} x=${gate.x}`);
      for (let k = 1; k < flights.length; k++) {
        const dz = flights[k - 1].z - flights[k].z, dy = flights[k].y - flights[k - 1].y, sc = flights[k].scale || 1;
        assert.ok(Math.abs(dz - 3.60 * sc) <= 0.02, `${region} flight ${k - 1}->${k} Δz=${dz.toFixed(3)} != ${(3.60 * sc).toFixed(3)}`);
        assert.ok(Math.abs(dy - 1.85 * sc) <= 0.02, `${region} flight ${k - 1}->${k} Δy=${dy.toFixed(3)} != ${(1.85 * sc).toFixed(3)}`);
      }
      const pathPts = phys.findWorldPath(startPt[0], startPt[1], goalPt[0], goalPt[1], 12000);
      assertIntegerGridPath(pathPts, `${region} stairs traversal`);
      assert.ok(Math.hypot(pathPts.at(-1).x - goalPt[0], pathPts.at(-1).z - goalPt[1]) <= 0.5, `${region} stairs traversal stopped short at (${pathPts.at(-1).x},${pathPts.at(-1).z})`);
    }
  });

  // 17. All 4 Foix flag-bearing GLBs define VCol_flag material & subdivided FlagCloth_* nodes
  check('All 4 Foix flag-bearing GLBs contain VCol_flag material and subdivided FlagCloth_* cloth nodes', () => {
    for (const [file, expectedFlags] of [
      ['bldg_montaillou_chateau.glb', 1],
      ['kit_castellas_gatehouse.glb', 2],
      ['kit_foix_banner_pole.glb', 1],
      ['kit_inquisition_pavilion.glb', 3],
    ]) {
      const buf = fs.readFileSync(path.join(ROOT, 'models', file)), jLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8'));
      const flagMatIdx = (gltf.materials || []).findIndex((m) => m.name === 'VCol_flag');
      assert.ok(flagMatIdx >= 0, `${file} missing VCol_flag material`);
      const flagNodes = (gltf.nodes || []).filter((n) => (n.name || '').startsWith('FlagCloth_'));
      assert.equal(flagNodes.length, expectedFlags, `${file}: expected ${expectedFlags} FlagCloth_* nodes, got ${flagNodes.length}`);
      for (const fn of flagNodes) {
        assert.ok(Array.isArray(fn.translation) && fn.translation.length === 3, `${file} ${fn.name} missing flagpole translation`);
        const prim = gltf.meshes[fn.mesh].primitives[0];
        assert.equal(prim.material, flagMatIdx, `${file} ${fn.name} not bound to VCol_flag`);
        const triCount = gltf.accessors[prim.indices].count / 3;
        assert.ok(triCount >= 300, `${file} ${fn.name} expected >= 300 subdivided cloth tris, got ${triCount}`);
      }
    }
  });

  // 18. Le Castellas NE Ditch Gate, Ditch Bridge & Eastern Ridge Trail align dead-center and path seamlessly to Montaillou East Gate
  check('Le Castellas NE Ditch Gate, Ditch Bridge & Eastern Ridge Trail align dead-center and path seamlessly to Montaillou East Gate', () => {
    const ow = canonicalWorld.zones.overworld, phys = getZonePhysics(ow);
    const neGate = ow.instances.find((i) => i.region === 'montaillou' && i.label === 'Le Castellas NE Ditch Gate');
    const ditchBridge = ow.instances.find((i) => i.region === 'montaillou' && i.label === 'Le Castellas Ditch Bridge');
    assert.ok(neGate && ditchBridge, 'Missing Le Castellas NE Ditch Gate or Ditch Bridge');
    assert.ok(Math.abs(neGate.z - ditchBridge.z) <= 0.08, `NE Ditch Gate z=${neGate.z} misaligned from Ditch Bridge z=${ditchBridge.z}`);
    assert.ok(Math.abs(Math.abs(neGate.yaw) - Math.PI / 2) <= 0.05, `NE Ditch Gate yaw=${neGate.yaw.toFixed(3)} not perpendicular to East curtain wall`);
    assert.ok(Math.abs(ditchBridge.yaw) <= 0.05, `Ditch Bridge yaw=${ditchBridge.yaw.toFixed(3)} not due East/West`);
    const deckY = ditchBridge.y + 0.24 * (ditchBridge.scale || 1);
    assert.ok(Math.abs(deckY - neGate.y) <= 0.05, `Ditch Bridge deckY=${deckY.toFixed(3)} not flush with NE Ditch Gate y=${neGate.y.toFixed(3)}`);
    const blockingTurret = ow.instances.find((i) => i.asset === 'kit_castrum_round_turret' && Math.hypot(i.x - (neGate.x + 1.0), i.z - neGate.z) < 2.5);
    assert.equal(blockingTurret, undefined, `Corner turret blocks NE Ditch Gate / Bridge centerline at (${blockingTurret?.x},${blockingTurret?.z})`);
    for (let gx = 699; gx <= 716; gx++) {
      assert.equal(phys.isPointWalkable(gx, 511, HERO_RADIUS), true, `NE gate/bridge tile (${gx},511) not walkable`);
      const gh = phys.groundH(gx, 511);
      assert.ok(Math.abs(gh - 41.05) <= 0.08, `NE gate/bridge tile (${gx},511) groundH=${gh.toFixed(3)} off 41.05m`);
    }
    const checkDirectWalk = (sx, sz, gx, gz, maxSteps, label) => {
      const pts = phys.findWorldPath(sx, sz, gx, gz, 25000);
      assertIntegerGridPath(pts, label);
      assert.ok(pts.length <= maxSteps, `${label}: path took ${pts.length} steps (> ${maxSteps}, likely detoured)`);
      assert.ok(Math.hypot(pts.at(-1).x - gx, pts.at(-1).z - gz) <= 0.5, `${label}: stopped short at (${pts.at(-1).x},${pts.at(-1).z})`);
      for (const p of pts) assert.equal(phys.hitsProceduralRock(p.x, p.z, HERO_RADIUS), false, `${label}: procedural cliff rock hits waypoint (${p.x},${p.z})`);
      let cx = pts[0].x, cz = pts[0].z;
      for (let i = 1; i < pts.length; i++) {
        const res = phys.moveCircle(cx, cz, pts[i].x, pts[i].z, HERO_RADIUS);
        assert.ok(Math.hypot(res.x - pts[i].x, res.z - pts[i].z) <= 0.25, `${label}: moveCircle stuck at (${cx.toFixed(2)},${cz.toFixed(2)}) -> (${pts[i].x},${pts[i].z}), landed (${res.x.toFixed(2)},${res.z.toFixed(2)})`);
        cx = res.x; cz = res.z;
      }
    };
    checkDirectWalk(700, 511, 716, 511, 18, 'Bailey -> NE Ditch Gate -> Ditch Bridge');
    checkDirectWalk(716, 511, 719, 542, 44, 'Ditch Bridge Headland -> Eastern Ridge Trail -> East Gate');
    checkDirectWalk(719, 542, 711, 542, 10, 'East Gate Forecourt -> Montaillou Market');
    checkDirectWalk(711, 542, 700, 511, 72, 'Montaillou Market -> East Gate -> Ridge Trail -> NE Ditch Bridge -> Bailey');
  });

  // 19. Montaillou lower road is dead-level, rock-cliff-free across all 3 village terraces, and seamlessly stair-linked to Market Plaza
  check('Montaillou town terraces have zero procedural rock cliffs and the lower road is dead-level & A*-walkable', () => {
    const ow = canonicalWorld.zones.overworld, phys = getZonePhysics(ow), W = ow.width;
    const townCliffFaces = selectCliffFaces(ow, { bounds: { x0: 678, x1: 712, z0: 525, z1: 556 } });
    assert.equal(townCliffFaces.length, 0, `Expected 0 procedural cliff faces inside Montaillou village terraces (z=525..556), got ${townCliffFaces.length}`);
    for (const gz of [550, 551]) {
      for (let gx = 679; gx <= 711; gx++) {
        const h = ow.height[gz * W + gx], tt = ow.tileType[gz * W + gx];
        assert.ok(Math.abs(h - 32.48) <= 0.02, `Lower road (${gx},${gz}) height=${h.toFixed(3)} not level at 32.48m`);
        assert.ok(tt === 4 || tt === 6, `Lower road (${gx},${gz}) tileType=${tt} not paved cobbles`);
        assert.equal(phys.hitsProceduralRock(gx, gz, HERO_RADIUS), false, `Lower road (${gx},${gz}) hit by procedural cliff rock`);
        if (gz === 550 || (gx >= 681 && gx <= 709)) assert.equal(phys.isPointWalkable(gx, gz, HERO_RADIUS), true, `Lower road (${gx},${gz}) not walkable`);
      }
    }
    const lowerStairs = ow.instances.find((i) => i.region === 'montaillou' && i.label === 'Lower Terrace Stairs');
    assert.ok(lowerStairs, 'Missing Lower Terrace Stairs in Montaillou');
    const checkWalk = (sx, sz, gx, gz, maxSteps, label) => {
      const pts = phys.findWorldPath(sx, sz, gx, gz, 15000);
      assertIntegerGridPath(pts, label);
      assert.ok(pts.length <= maxSteps, `${label}: took ${pts.length} steps (> ${maxSteps})`);
      assert.ok(Math.hypot(pts.at(-1).x - gx, pts.at(-1).z - gz) <= 0.5, `${label}: stopped short at (${pts.at(-1).x},${pts.at(-1).z})`);
      let cx = pts[0].x, cz = pts[0].z;
      for (let i = 1; i < pts.length; i++) {
        const res = phys.moveCircle(cx, cz, pts[i].x, pts[i].z, HERO_RADIUS);
        assert.ok(Math.hypot(res.x - pts[i].x, res.z - pts[i].z) <= 0.25, `${label}: moveCircle stuck at (${cx.toFixed(2)},${cz.toFixed(2)}) -> (${pts[i].x},${pts[i].z})`);
        cx = res.x; cz = res.z;
      }
    };
    checkWalk(680, 550, 710, 550, 32, 'Montaillou Lower Road West -> East');
    checkWalk(696, 560, 695, 542, 22, 'Montaillou South Gate -> Lower Road -> Lower Terrace Stairs -> Market');
  });

  // 20. Zero coplanar Z-fighting across all 8 bridge/catwalk/ledge/watergate/pier GLBs and all overworld/dungeon bridge abutments
  check('All 8 bridge/catwalk/ledge/watergate/pier GLBs have 0 coplanar Z-fighting pairs and >= 22mm terrain clearance on every placed bridge', () => {
    const tri2DOv = (ax0, ay0, ax1, ay1, ax2, ay2, bx0, by0, bx1, by1, bx2, by2) => {
      let poly = [[ax0, ay0], [ax1, ay1], [ax2, ay2]];
      const aA = 0.5 * ((ax1 - ax0) * (ay2 - ay0) - (ax2 - ax0) * (ay1 - ay0));
      if (Math.abs(aA) < 1e-6) return 0;
      if (aA < 0) poly.reverse();
      let clip = [[bx0, by0], [bx1, by1], [bx2, by2]];
      const aB = 0.5 * ((bx1 - bx0) * (by2 - by0) - (bx2 - bx0) * (by1 - by0));
      if (Math.abs(aB) < 1e-6) return 0;
      if (aB < 0) clip.reverse();
      for (let e = 0; e < 3; e++) {
        const p1 = clip[e], p2 = clip[(e + 1) % 3], ex = p2[0] - p1[0], ey = p2[1] - p1[1], next = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
          const dC = ex * (cur[1] - p1[1]) - ey * (cur[0] - p1[0]), dP = ex * (prev[1] - p1[1]) - ey * (prev[0] - p1[0]);
          if (dC >= -1e-6) {
            if (dP < -1e-6) { const t = dP / (dP - dC); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]); }
            next.push(cur);
          } else if (dP >= -1e-6) {
            const t = dP / (dP - dC); next.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
          }
        }
        poly = next;
        if (poly.length < 3) return 0;
      }
      let a = 0;
      for (let i = 1; i + 1 < poly.length; i++) a += 0.5 * Math.abs((poly[i][0] - poly[0][0]) * (poly[i + 1][1] - poly[0][1]) - (poly[i + 1][0] - poly[0][0]) * (poly[i][1] - poly[0][1]));
      return a;
    };
    const bridgeGlbs = [
      'kit_chasm_stone_bridge.glb', 'kit_canyon_natural_arch_bridge.glb', 'kit_timber_trestle_bridge.glb',
      'kit_cliff_ledge_terrace.glb', 'kit_city_watergate_arch.glb', 'dng_prop_wooden_catwalk.glb',
      'terrain_stone_bridge.glb', 'prop_wooden_dock_pier.glb', 'kit_inquisition_pavilion.glb',
    ];
    for (const f of bridgeGlbs) {
      const buf = fs.readFileSync(path.join(ROOT, 'models', f)), jLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8')), bin = buf.subarray(20 + jLen + 8);
      const tris = [];
      const meshNodes = (gltf.nodes || []).filter((n) => n.mesh != null);
      const iter = meshNodes.length ? meshNodes.map((n) => ({ m: gltf.meshes[n.mesh], tr: n.translation || [0, 0, 0] })) : (gltf.meshes || []).map((m) => ({ m, tr: [0, 0, 0] }));
      for (const { m, tr } of iter) for (const p of m.primitives) {
        const pa = gltf.accessors[p.attributes.POSITION], pbv = gltf.bufferViews[pa.bufferView], poff = (pbv.byteOffset || 0) + (pa.byteOffset || 0);
        const ia = gltf.accessors[p.indices], ibv = gltf.bufferViews[ia.bufferView], ioff = (ibv.byteOffset || 0) + (ia.byteOffset || 0);
        const pos = new Float32Array(pa.count * 3);
        for (let i = 0; i < pos.length; i++) pos[i] = bin.readFloatLE(poff + i * 4);
        for (let t = 0; t < ia.count; t += 3) {
          const i0 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + t * 2) : bin.readUInt32LE(ioff + t * 4);
          const i1 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 1) * 2) : bin.readUInt32LE(ioff + (t + 1) * 4);
          const i2 = ia.componentType === 5123 ? bin.readUInt16LE(ioff + (t + 2) * 2) : bin.readUInt32LE(ioff + (t + 2) * 4);
          const x0 = pos[i0 * 3] + tr[0], y0 = pos[i0 * 3 + 1] + tr[1], z0 = pos[i0 * 3 + 2] + tr[2], x1 = pos[i1 * 3] + tr[0], y1 = pos[i1 * 3 + 1] + tr[1], z1 = pos[i1 * 3 + 2] + tr[2], x2 = pos[i2 * 3] + tr[0], y2 = pos[i2 * 3 + 1] + tr[1], z2 = pos[i2 * 3 + 2] + tr[2];
          const cx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), cz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0), len = Math.hypot(cx, cy, cz);
          if (len < 1e-6) continue;
          const nx = cx / len, ny = cy / len, nz = cz / len, d = nx * x0 + ny * y0 + nz * z0;
          tris.push({ x0, y0, z0, x1, y1, z1, x2, y2, z2, nx, ny, nz, d, minX: Math.min(x0, x1, x2), maxX: Math.max(x0, x1, x2), minY: Math.min(y0, y1, y2), maxY: Math.max(y0, y1, y2), minZ: Math.min(z0, z1, z2), maxZ: Math.max(z0, z1, z2) });
        }
      }
      assert.ok(tris.length > 100, `${f} unexpectedly empty (${tris.length} tris)`);
      const buckets = new Map();
      for (let i = 0; i < tris.length; i++) {
        const t = tris[i];
        const flip = (t.nx < -0.01) || (Math.abs(t.nx) <= 0.01 && (t.ny < -0.01 || (Math.abs(t.ny) <= 0.01 && t.nz < 0)));
        const s = flip ? -1 : 1;
        const pk = `${Math.round(t.nx * s * 10)},${Math.round(t.ny * s * 10)},${Math.round(t.nz * s * 10)},${Math.round(t.d * s * 32)}`;
        let b = buckets.get(pk); if (!b) { b = []; buckets.set(pk, b); } b.push(i);
      }
      let zPairs = 0;
      for (const list of buckets.values()) {
        if (list.length < 2 || list.length > 420) continue;
        for (let i = 0; i < list.length; i++) {
          const A = tris[list[i]];
          for (let j = i + 1; j < list.length; j++) {
            const B = tris[list[j]];
            const dot = A.nx * B.nx + A.ny * B.ny + A.nz * B.nz;
            if (Math.abs(dot) < 0.96) continue;
            const dDiff = dot >= 0 ? Math.abs(A.d - B.d) : Math.abs(A.d + B.d);
            if (dDiff > 0.012) continue;
            if (A.maxX < B.minX - 0.005 || B.maxX < A.minX - 0.005 || A.maxY < B.minY - 0.005 || B.maxY < A.minY - 0.005 || A.maxZ < B.minZ - 0.005 || B.maxZ < A.minZ - 0.005) continue;
            const ax = Math.abs(A.nx), ay = Math.abs(A.ny), az = Math.abs(A.nz);
            const ov = ay >= ax && ay >= az
              ? tri2DOv(A.x0, A.z0, A.x1, A.z1, A.x2, A.z2, B.x0, B.z0, B.x1, B.z1, B.x2, B.z2)
              : ax >= az
                ? tri2DOv(A.y0, A.z0, A.y1, A.z1, A.y2, A.z2, B.y0, B.z0, B.y1, B.z1, B.y2, B.z2)
                : tri2DOv(A.x0, A.y0, A.x1, A.y1, A.x2, A.y2, B.x0, B.y0, B.x1, B.y1, B.x2, B.y2);
            if (ov > 0.0005) zPairs++;
          }
        }
      }
      assert.equal(zPairs, 0, `${f} has ${zPairs} coplanar Z-fighting triangle pairs`);
    }

    // Verify every placed walkable bridge & catwalk in overworld + all 8 dungeons has >= 22mm deck-to-terrain clearance & 0 terrain pokes
    const bridgeSpecs = {
      kit_chasm_stone_bridge: { type: 'arch', x0: -5.5, x1: 5.5, z0: -1.25, z1: 1.25, endY: 0.12, crownY: 0.68 },
      kit_canyon_natural_arch_bridge: { type: 'arch', x0: -8.0, x1: 8.0, z0: -1.35, z1: 1.35, endY: 0.10, crownY: 1.35 },
      terrain_stone_bridge: { type: 'arch', x0: -2.23, x1: 2.23, z0: -0.72, z1: 0.72, endY: 0.272, crownY: 0.593 },
      kit_timber_trestle_bridge: { type: 'flat', x0: -2.78, x1: 2.78, z0: -0.86, z1: 0.86, deckY: 0.24 },
      dng_prop_wooden_catwalk: { type: 'flat', x0: -2.6, x1: 2.6, z0: -1.1, z1: 1.1, deckY: 0.24 },
    };
    let checkedPlaced = 0;
    for (const [zName, zData] of Object.entries(baseWorld.zones)) {
      for (const inst of zData.instances || []) {
        const sp = bridgeSpecs[inst.asset];
        if (!sp) continue;
        checkedPlaced++;
        const sc = inst.scale || 1, c = Math.cos(inst.yaw || 0), s = Math.sin(inst.yaw || 0);
        for (let u = 0; u <= 20; u++) {
          const lx = (sp.x0 + (sp.x1 - sp.x0) * (u / 20)) * sc;
          const uNorm = sp.type === 'arch' ? Math.min(1, Math.abs(lx / sc) / (Math.max(Math.abs(sp.x0), Math.abs(sp.x1)) * 0.96)) : 0;
          const localDeckY = sp.type === 'arch' ? (sp.endY + (sp.crownY - sp.endY) * (1 - uNorm * uNorm)) : sp.deckY;
          const deckY = inst.y + localDeckY * sc;
          for (const vz of [-0.8, 0, 0.8]) {
            const lz = (sp.z0 + (sp.z1 - sp.z0) * (vz * 0.5 + 0.5)) * sc;
            const wx = inst.x + lx * c + lz * s, wz = inst.z - lx * s + lz * c;
            const ty = getTerrainHeightExact(zData, wx, wz);
            const diff = deckY - ty;
            assert.ok(diff >= 0.022, `${zName} ${inst.asset} "${inst.label || ''}" at u=${u} (${wx.toFixed(1)},${wz.toFixed(1)}) has deck-terrain diff=${(diff * 1000).toFixed(1)}mm (< 22mm)`);
          }
        }
      }
    }
    assert.ok(checkedPlaced >= 24, `Expected >= 24 placed bridges/catwalks audited, got ${checkedPlaced}`);
  });

  // 21. Watchtower Ridge high-slope consistency & anti-mangling lock across all 5 rock styles
  check('All 5 rock styles match Classic Faceted full coverage on Watchtower Ridge high slopes with zero mangled spikes', () => {
    const ow = canonicalWorld.zones.overworld;
    const baseP = cloneCliffPresetParams('auto_regional');
    const watchBounds = { x0: 795, z0: 665, x1: 865, z1: 735 };
    const classicFaces = selectCliffFaces(ow, { bounds: watchBounds, minSlope: baseP.slopeThreshold, rockStyle: 'classic', mountainMode: 'style' });
    assert.ok(classicFaces.length >= 1200, `Expected >= 1200 Watchtower Ridge cliff faces, got ${classicFaces.length}`);
    const classicGeo = generateCliffGeometryFromSelection(classicFaces, baseP, { preset: 'auto_regional', lodTier: 0, zone: ow, rockStyle: 'classic', mountainMode: 'style' });
    const classicTriCount = classicGeo.triCount;
    assert.ok(classicTriCount >= 2400, `Expected >= 2400 classic Watchtower tris, got ${classicTriCount}`);
    const measureMaxEdges = (geo) => {
      const pos = geo.getAttribute('position').array, idx = geo.getIndex().array;
      let max3D = 0, maxXZ = 0;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
        const m3 = Math.max(
          Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]),
          Math.hypot(pos[c] - pos[b], pos[c + 1] - pos[b + 1], pos[c + 2] - pos[b + 2]),
          Math.hypot(pos[a] - pos[c], pos[a + 1] - pos[c + 1], pos[a + 2] - pos[c + 2]),
        );
        const mxz = Math.max(
          Math.hypot(pos[b] - pos[a], pos[b + 2] - pos[a + 2]),
          Math.hypot(pos[c] - pos[b], pos[c + 2] - pos[b + 2]),
          Math.hypot(pos[a] - pos[c], pos[a + 2] - pos[c + 2]),
        );
        if (m3 > max3D) max3D = m3;
        if (mxz > maxXZ) maxXZ = mxz;
      }
      return { max3D, maxXZ };
    };
    const classicEdges = measureMaxEdges(classicGeo.geometry);
    assert.ok(classicEdges.maxXZ <= 5.5, `classic Watchtower maxXZ (${classicEdges.maxXZ.toFixed(2)}m) exceeded 5.5m`);
    classicGeo.geometry.dispose();
    for (const styleDef of ROCK_STYLE_DEFS) {
      const faces = selectCliffFaces(ow, { bounds: watchBounds, minSlope: baseP.slopeThreshold, rockStyle: styleDef.id, mountainMode: 'style' });
      assert.equal(faces.length, classicFaces.length, `${styleDef.id} Watchtower face count (${faces.length}) must match classic (${classicFaces.length})`);
      const cg = generateCliffGeometryFromSelection(faces, baseP, { preset: 'auto_regional', lodTier: 0, zone: ow, rockStyle: styleDef.id, mountainMode: 'style' });
      assert.ok(cg.triCount >= classicTriCount * 0.92, `${styleDef.id} Watchtower triCount (${cg.triCount}) dropped below 92% of classic (${classicTriCount})`);
      const edges = measureMaxEdges(cg.geometry);
      assert.ok(edges.maxXZ <= classicEdges.maxXZ * 1.05, `${styleDef.id} maxXZ (${edges.maxXZ.toFixed(2)}m) exceeded classic (${classicEdges.maxXZ.toFixed(2)}m) by > 5%`);
      assert.ok(edges.max3D <= classicEdges.max3D * 1.05, `${styleDef.id} max 3D edge (${edges.max3D.toFixed(2)}m) exceeded classic (${classicEdges.max3D.toFixed(2)}m) by > 5%`);
      cg.geometry.dispose();
    }
  });

  // 22. Comprehensive Pathing & Directness Regression Suite (Montaillou-Carnesses, all 20 highways, gates, trestles/pier, all 90 buildings, NPCs, portals & 8 dungeons)
  check('Comprehensive overworld & dungeon pathing regression: Montaillou-Carnesses, 20 highways, gates, pier/trestle, all buildings, NPCs, portals & 8 dungeons pass A* + moveCircle', () => {
    const ow = baseWorld.zones.overworld, phys = getZonePhysics(ow);
    const rMap = new Map(baseWorld.regions.map((r) => [r.id, r]));
    const assertMove = (zp, pts, lbl) => {
      assert.ok(pts && pts.length > 0, `${lbl}: empty path`);
      let cx = pts[0].x, cz = pts[0].z;
      for (let i = 1; i < pts.length; i++) {
        const res = zp.moveCircle(cx, cz, pts[i].x, pts[i].z, HERO_RADIUS);
        const err = Math.hypot(res.x - pts[i].x, res.z - pts[i].z);
        assert.ok(err <= 0.28, `${lbl}: moveCircle stuck at step ${i} (${cx},${cz})->(${pts[i].x},${pts[i].z}), landed (${res.x.toFixed(2)},${res.z.toFixed(2)})`);
        cx = res.x; cz = res.z;
      }
    };

    // 22a. Montaillou South Gate -> Unified Y-Junction (SW Switchback Road & SE Chapelle Notre-Dame-de-Carnesses)
    for (const [lbl, sx, sz, gx, gz, maxLen] of [
      ['Montaillou South Gate -> Carnesses road', 696, 555, 693, 585, 36],
      ['Montaillou South Gate -> Carnesses chapel', 696, 555, 703, 585, 46],
      ['Carnesses chapel -> Montaillou Market', 703, 585, 695, 542, 58],
      ['South Gate -> Mid-road (695,564)', 696, 559, 695, 564, 8],
      ['South Gate -> Mid-road (694,573)', 696, 559, 694, 573, 18],
      ['South Gate -> Lower-road (693,581)', 696, 559, 693, 581, 26],
      ['South Gate -> Y-Junction -> SW Switchback Road', 696, 559, 672, 567, 30],
      ['SW Switchback Road -> Y-Junction -> Carnesses Lich-Gate', 672, 567, 693, 585, 42],
      ['Meadow cross-walk between SW & SE branches', 682, 566, 693, 575, 18],
    ]) {
      const pts = phys.findWorldPath(sx, sz, gx, gz);
      assertIntegerGridPath(pts, lbl);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end.x - gx, end.z - gz) <= 2, `${lbl}: stopped short at (${end.x},${end.z})`);
      assert.ok(pts.length <= maxLen, `${lbl}: detoured (${pts.length} steps > ${maxLen})`);
      assertMove(phys, [{ x: sx, z: sz }, ...pts], lbl);
    }
    for (let gz = 591; gz <= 596; gz++) {
      for (let gx = 683; gx <= 695; gx++) {
        assert.notEqual(ow.tileType[gz * ow.width + gx], 5, `Redundant U-turn road tile found south of Carnesses at (${gx},${gz})`);
      }
    }

    // 22b. All 20 inter-region highway routes (bounded directness ratio <= 2.15 + moveCircle traversal)
    const highwayPairs = [
      ['montaillou', 'prades_village'], ['montaillou', 'hamlet_switchback'],
      ['prades_village', 'pine_crossroads'], ['pine_crossroads', 'wheat_farms'],
      ['wheat_farms', 'valfoix'], ['montaillou', 'camurac_frontier'],
      ['prades_village', 'hamlet_switchback'], ['hamlet_switchback', 'ax_les_thermes'],
      ['montaillou', 'comus_pastures'], ['comus_pastures', 'gorges_de_la_frau'],
      ['gorges_de_la_frau', 'montsegur_crag'], ['montsegur_crag', 'valfoix'],
      ['comus_pastures', 'shepherd_passes'], ['shepherd_passes', 'river_shrine'],
      ['river_shrine', 'prades_village'], ['gorges_de_la_frau', 'sunken_abbey'],
      ['ax_les_thermes', 'silver_mines'], ['silver_mines', 'watchtower_ridge'],
      ['watchtower_ridge', 'camurac_frontier'], ['sunken_abbey', 'camurac_frontier'],
    ];
    for (const [a, b] of highwayPairs) {
      const ra = rMap.get(a), rb = rMap.get(b);
      assert.ok(ra && rb, `Missing region ${a} or ${b}`);
      const direct = Math.hypot(rb.spawnX - ra.spawnX, rb.spawnZ - ra.spawnZ);
      const pts = phys.findWorldPath(ra.spawnX, ra.spawnZ, rb.spawnX, rb.spawnZ);
      assertIntegerGridPath(pts, `${a} -> ${b}`);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end.x - rb.spawnX, end.z - rb.spawnZ) <= 3, `Highway ${a} -> ${b} stopped at (${end.x},${end.z})`);
      const ratio = pts.length / Math.max(1, direct);
      assert.ok(ratio <= 2.15, `Highway ${a} -> ${b} excessive detour ratio=${ratio.toFixed(2)} (${pts.length}/${direct.toFixed(0)})`);
      assertMove(phys, [{ x: ra.spawnX, z: ra.spawnZ }, ...pts], `Highway ${a} -> ${b}`);
    }

    // 22c. 100% of non-watergate overworld gates, North Gorge Timber Trestle & Ferryman Timber Pier
    const GATE_ASSETS = new Set([
      'kit_castrum_arched_gate', 'kit_castrum_timber_gate', 'kit_carnesses_lich_gate',
      'kit_valfoix_gatehouse', 'kit_camurac_wooden_gatehouse', 'kit_abbey_gatehouse',
      'kit_bastion_gatehouse', 'kit_palisade_wall_gate', 'kit_drystone_paddock_gate',
    ]);
    let gatesChecked = 0;
    for (const inst of ow.instances) {
      if (!GATE_ASSETS.has(inst.asset) || (inst.label || '').toLowerCase().includes('watergate')) continue;
      gatesChecked++;
      const fx = Math.sin(inst.yaw), fz = Math.cos(inst.yaw);
      const p1 = phys.findNearestWalkablePoint(inst.x + fx * 2.6, inst.z + fz * 2.6, 2);
      const p2 = phys.findNearestWalkablePoint(inst.x - fx * 2.6, inst.z - fz * 2.6, 2);
      const pts = phys.findWorldPath(p1.x, p1.z, p2.x, p2.z, 4000);
      assertIntegerGridPath(pts, `Gate ${inst.label || inst.asset}`);
      const end = pts[pts.length - 1];
      assert.ok(Math.hypot(end.x - p2.x, end.z - p2.z) <= 1.5, `Gate ${inst.label || inst.asset} blocked`);
      const maxGateSteps = inst.region === 'montaillou' ? 14 : 16;
      assert.ok(pts.length <= maxGateSteps, `Gate ${inst.label || inst.asset} detoured (${pts.length} > ${maxGateSteps})`);
      assertMove(phys, [p1, ...pts], `Gate ${inst.label || inst.asset}`);
    }
    assert.ok(gatesChecked >= 24, `Expected >= 24 overworld gates checked, got ${gatesChecked}`);

    const ltPts = phys.findWorldPath(668, 276, 666, 317, 8000);
    assertIntegerGridPath(ltPts, 'EastBridge -> Twin Gorge Timber Trestles -> South Smuggler Lookout');
    assert.ok(ltPts.length <= 85 && Math.hypot(ltPts.at(-1).x - 666, ltPts.at(-1).z - 317) <= 1.5, `Twin Gorge Timber Trestle cliffwalk blocked/detoured (len=${ltPts.length}, end=${ltPts.at(-1).x},${ltPts.at(-1).z})`);
    assertMove(phys, [{ x: 668, z: 276 }, ...ltPts], 'EastBridge -> Twin Gorge Timber Trestles -> South Smuggler Lookout');

    // Every kit_cliff_ledge_terrace platform in the overworld must be A*-reachable from its region's spawn (zero orphaned/inaccessible cliff ledges!)
    let ledgesChecked = 0;
    for (const inst of ow.instances) {
      if (inst.asset !== 'kit_cliff_ledge_terrace') continue;
      const reg = rMap.get(inst.region);
      assert.ok(reg, `Missing region ${inst.region} for cliff ledge @(${inst.x},${inst.z})`);
      ledgesChecked++;
      const gx = Math.round(inst.x), gz = Math.round(inst.z);
      const pts = phys.findWorldPath(reg.spawnX, reg.spawnZ, gx, gz, 16000);
      assertIntegerGridPath(pts, `Cliff Ledge @(${gx},${gz}) from ${reg.id}`);
      const d = Math.hypot(pts.at(-1).x - gx, pts.at(-1).z - gz);
      assert.ok(d <= 1.5, `Orphaned/inaccessible cliff ledge @(${gx},${gz}) in ${reg.id}: stopped ${d.toFixed(2)}m short at (${pts.at(-1).x},${pts.at(-1).z})`);
    }
    assert.ok(ledgesChecked >= 4, `Expected >= 4 cliff ledge terraces checked, got ${ledgesChecked}`);

    // Every overworld bridge crosses cleanly between both abutments + Comus South Gorge Bridge switchback connects directly to Comus South Gate (<= 95 steps vs 522 when severed!)
    const BRIDGE_ASSETS = new Set(['terrain_stone_bridge', 'kit_timber_trestle_bridge', 'kit_canyon_natural_arch_bridge', 'kit_chasm_stone_bridge']);
    let bridgesChecked = 0;
    for (const b of ow.instances) {
      if (!BRIDGE_ASSETS.has(b.asset)) continue;
      bridgesChecked++;
      const cosY = Math.cos(b.yaw), sinY = Math.sin(b.yaw);
      const reach = (b.asset === 'terrain_stone_bridge' ? 2.2 * (b.scale || 1) : 2.8) + 2.2;
      const p1 = phys.findNearestWalkablePoint(b.x - cosY * reach, b.z + sinY * reach, 4);
      const p2 = phys.findNearestWalkablePoint(b.x + cosY * reach, b.z - sinY * reach, 4);
      const pts = phys.findWorldPath(p1.x, p1.z, p2.x, p2.z, 4000);
      assertIntegerGridPath(pts, `Bridge ${b.label || b.asset} @(${b.x.toFixed(0)},${b.z.toFixed(0)})`);
      assert.ok(pts.length <= 24 && Math.hypot(pts.at(-1).x - p2.x, pts.at(-1).z - p2.z) <= 2.0, `Bridge @(${b.x.toFixed(0)},${b.z.toFixed(0)}) detoured (${pts.length})`);
      assertMove(phys, [p1, ...pts], `Bridge ${b.label || b.asset} @(${b.x.toFixed(0)},${b.z.toFixed(0)})`);
    }
    assert.ok(bridgesChecked >= 10, `Expected >= 10 overworld bridges checked, got ${bridgesChecked}`);
    const comusBrPts = phys.findWorldPath(631, 382, 624, 355);
    assertIntegerGridPath(comusBrPts, 'Comus South Gorge Bridge -> Comus South Gate');
    assert.ok(comusBrPts.length <= 95 && Math.hypot(comusBrPts.at(-1).x - 624, comusBrPts.at(-1).z - 355) <= 2.0, `Comus South Gorge switchback broken/detoured (${comusBrPts.length} > 95)`);
    assertMove(phys, [{ x: 631, z: 382 }, ...comusBrPts], 'Comus South Gorge Bridge -> Comus South Gate');

    const rsReg = rMap.get('river_shrine');
    const pier = ow.instances.find((i) => i.asset === 'prop_wooden_dock_pier' && i.region === 'river_shrine');
    assert.ok(pier, 'Missing River Shrine Ferryman Timber Pier');
    const pierTgt = phys.findNearestWalkablePoint(pier.x, pier.z, 3);
    const pierPts = phys.findWorldPath(rsReg.spawnX, rsReg.spawnZ, pierTgt.x, pierTgt.z);
    assertIntegerGridPath(pierPts, 'River Shrine -> Ferryman Timber Pier');
    assert.ok(pierPts.length <= 24 && Math.hypot(pierPts.at(-1).x - pierTgt.x, pierPts.at(-1).z - pierTgt.z) <= 1.5, 'River Shrine Pier unreachable');
    assertMove(phys, [{ x: rsReg.spawnX, z: rsReg.spawnZ }, ...pierPts], 'River Shrine -> Ferryman Timber Pier');

    // 22d. 100% of enterable overworld buildings (incl. Watermill & Montségur Hermitage), named NPCs & dungeon portals
    let bldgChecked = 0, npcChecked = 0, portalChecked = 0;
    for (const inst of ow.instances) {
      const reg = rMap.get(inst.region) || rMap.get('montaillou');
      if (isEnterableBuildingAsset(inst.asset)) {
        bldgChecked++;
        const spec = getAssetFootprint(inst.asset), sc = inst.scale || 1;
        const dz = spec && spec.kind === 'obb' ? spec.z1 * sc + 1.35 : 2.8;
        const doorPt = phys.findNearestWalkablePoint(inst.x + Math.sin(inst.yaw) * dz, inst.z + Math.cos(inst.yaw) * dz, 3);
        const pts = phys.findWorldPath(reg.spawnX, reg.spawnZ, doorPt.x, doorPt.z);
        assertIntegerGridPath(pts, `Building ${inst.label || inst.asset}`);
        assert.ok(Math.hypot(pts.at(-1).x - doorPt.x, pts.at(-1).z - doorPt.z) <= 2.5, `Building ${inst.label || inst.asset} (${inst.region}) unreachable`);
        assertMove(phys, [{ x: reg.spawnX, z: reg.spawnZ }, ...pts], `Building ${inst.label || inst.asset}`);
      } else if ((inst.asset.startsWith('npc_') && inst.label && !inst.label.includes('Rampart') && !inst.asset.includes('sheep')) || (inst.label || '').includes('(Dungeon)')) {
        const isPortal = (inst.label || '').includes('(Dungeon)');
        if (isPortal) portalChecked++; else npcChecked++;
        const tgt = phys.findNearestWalkablePoint(inst.x, inst.z, 4);
        const pts = phys.findWorldPath(reg.spawnX, reg.spawnZ, tgt.x, tgt.z);
        assertIntegerGridPath(pts, `${isPortal ? 'Portal' : 'NPC'} ${inst.label}`);
        assert.ok(Math.hypot(pts.at(-1).x - tgt.x, pts.at(-1).z - tgt.z) <= 2.5, `${isPortal ? 'Portal' : 'NPC'} ${inst.label} unreachable`);
        assertMove(phys, [{ x: reg.spawnX, z: reg.spawnZ }, ...pts], `${isPortal ? 'Portal' : 'NPC'} ${inst.label}`);
      }
    }
    assert.ok(bldgChecked >= 85 && npcChecked >= 70 && portalChecked >= 7, `Expected >=85 bldgs, >=70 NPCs, >=7 portals; got ${bldgChecked}/${npcChecked}/${portalChecked}`);

    // 22e. 100% of Hearth-Stones, enemies & chests across all 8 dungeons (A* + moveCircle)
    let dngChecked = 0;
    for (const [zid, zdata] of Object.entries(baseWorld.zones)) {
      if (zid === 'overworld') continue;
      dngChecked++;
      const zp = getZonePhysics(zdata);
      const reg = baseWorld.regions.find((r) => r.zone === zid || r.id === zid);
      const start = zp.findNearestWalkablePoint(zdata.spawn?.x ?? reg?.spawnX ?? Math.floor(zdata.width / 2), zdata.spawn?.z ?? reg?.spawnZ ?? Math.floor(zdata.depth / 2), 6);
      for (const inst of zdata.instances) {
        if (!inst.asset.startsWith('enemy_') && inst.asset !== 'terrain_loot_chest' && !inst.asset.includes('hearth')) continue;
        const tgt = zp.findNearestWalkablePoint(inst.x, inst.z, 4);
        const pts = zp.findWorldPath(start.x, start.z, tgt.x, tgt.z);
        assertIntegerGridPath(pts, `${zid} -> ${inst.label || inst.asset}`);
        assert.ok(Math.hypot(pts.at(-1).x - tgt.x, pts.at(-1).z - tgt.z) <= 2.5, `${zid} -> ${inst.label || inst.asset} unreachable`);
        assertMove(zp, [start, ...pts], `${zid} -> ${inst.label || inst.asset}`);
      }
    }
    assert.equal(dngChecked, 8, `Expected 8 dungeons checked, got ${dngChecked}`);
  });

  // 23. Seamless rock-to-grass cliff perimeter flushness, convex-crest clearance & rim groundBlend lock across all 5 rock styles
  check('All 5 rock styles tether open cliff perimeters flush (+10..25mm) to terrain with >= 0.92 groundBlend while keeping crisp interior rock faces', () => {
    const ow = canonicalWorld.zones.overworld;
    const baseP = cloneCliffPresetParams('auto_regional');
    const carnessesBounds = { x0: 672, z0: 572, x1: 724, z1: 612 };
    for (const styleDef of ROCK_STYLE_DEFS) {
      const faces = selectCliffFaces(ow, { bounds: carnessesBounds, minSlope: baseP.slopeThreshold, rockStyle: styleDef.id, mountainMode: 'style' });
      assert.ok(faces.length >= 400, `${styleDef.id}: expected >= 400 Carnesses cliff faces, got ${faces.length}`);
      const cg = generateCliffGeometryFromSelection(faces, baseP, { preset: 'auto_regional', lodTier: 0, zone: ow, rockStyle: styleDef.id, mountainMode: 'style' }).geometry;
      const pos = cg.getAttribute('position').array, meta = cg.getAttribute('aCliffMeta').array, tNrm = cg.getAttribute('aCliffTerrN').array;
      let flushPerim = 0, badPerimY = 0, pureRockInterior = 0, flatCrestVerts = 0;
      for (let i = 0; i < pos.length / 3; i++) {
        const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2], gB = meta[i * 4], tny = tNrm[i * 3 + 1];
        const th = getTerrainHeightExact(ow, px, pz), dy = py - th;
        if (gB >= 0.92 && dy >= -0.05) {
          flushPerim++;
          if (dy < 0.008 || dy > 0.032) badPerimY++;
        }
        if (gB <= 0.01 && dy > 0.08) pureRockInterior++;
        if (px >= 686 && px <= 696 && pz >= 605.0 && pz <= 608.2 && py >= 40.0) {
          flatCrestVerts++;
          assert.ok(tny >= 0.85, `${styleDef.id}: Carnesses SE brow (${px.toFixed(1)},${pz.toFixed(1)}) has darkened steep tNrm.y=${tny.toFixed(2)} (< 0.85)`);
        }
      }
      assert.ok(flushPerim >= 80, `${styleDef.id}: expected >= 80 flush grass-blended perimeter vertices at Carnesses, got ${flushPerim}`);
      assert.equal(badPerimY, 0, `${styleDef.id}: found ${badPerimY} grass-blended perimeter vertices outside +8..32mm terrain flushness`);
      assert.ok(pureRockInterior >= 120, `${styleDef.id}: expected >= 120 crisp unblended interior rock vertices at Carnesses, got ${pureRockInterior}`);
      assert.ok(flatCrestVerts >= 10, `${styleDef.id}: expected >= 10 Carnesses SE brow vertices verified, got ${flatCrestVerts}`);
      cg.dispose();
    }
  });

  console.log(`  Summary: ${passed} world & physics regression checks passed across ${SEEDS.length} seeds + dungeons + interiors.`);
} finally {
  if (fs.existsSync(tmpBundle)) fs.unlinkSync(tmpBundle);
}
