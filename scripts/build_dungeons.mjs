/**
 * Procedural/hand-crafted multi-chamber builder for all 8 expansive 90×90 subterranean dungeons
 * (~10.3× the old 28×28 area, low clutter, natural cave floors, port-snapped mine rails,
 * and every Hearth-Stone #1..#7 + Convergence Obelisk #99 housed in its own thematic Sanctum).
 */

const W = 90;
const D = 90;
const FLOOR_H = 0.4;
const WALL_H = 3.5;
const VOID_H = -4.0;
const WATER_BED_H = -0.48;

const NATURAL_CAVE_DUNGEONS = new Set([
  'dungeon_pass_cavern',
  'dungeon_crossroads_hideout',
  'dungeon_mill_cellars',
  'dungeon_river_grotto',
  'dungeon_mines',
]);

function hash2(x, z, seed) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothNoise(x, z, seed) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi, seed), b = hash2(xi + 1, zi, seed), c = hash2(xi, zi + 1, seed), d = hash2(xi + 1, zi + 1, seed);
  return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
}

function localToWorld(cx, cz, yaw, lx, lz) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

function createCanvas(id, name, seed, waterLevel = -2.0) {
  const height = new Float32Array(W * D).fill(WALL_H);
  const tileType = new Uint8Array(W * D).fill(12);
  const carved = new Uint8Array(W * D); // 1 = floor, 2 = water
  const instances = [];
  const pickups = [];
  const lightAnchors = [];
  const mineRailPorts = [];

  const inBounds = (x, z) => x >= 5 && x <= W - 6 && z >= 5 && z <= D - 6;

  function setFloor(x, z, tt) {
    if (!inBounds(x, z)) return;
    const i = z * W + x;
    height[i] = FLOOR_H;
    tileType[i] = tt;
    carved[i] = 1;
  }

  function setWater(x, z) {
    if (!inBounds(x, z)) return;
    const i = z * W + x;
    height[i] = WATER_BED_H;
    tileType[i] = 8;
    carved[i] = 2;
  }

  function carveEllipse(cx, cz, rx, rz, tt, organic = 0.16, altTt = tt) {
    const x0 = Math.max(5, Math.floor(cx - rx - 3)), x1 = Math.min(W - 6, Math.ceil(cx + rx + 3));
    const z0 = Math.max(5, Math.floor(cz - rz - 3)), z1 = Math.min(D - 6, Math.ceil(cz + rz + 3));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dz = (z - cz) / rz;
        const n = organic > 0 ? (smoothNoise(x * 0.14, z * 0.14, seed) - 0.5) * 2 * organic : 0;
        const d2 = dx * dx + dz * dz;
        if (d2 <= (1 + n) * (1 + n)) {
          const edgeBlend = altTt !== tt && d2 > 0.62 && smoothNoise(x * 0.22, z * 0.22, seed + 19) > 0.42;
          setFloor(x, z, edgeBlend ? altTt : tt);
        }
      }
    }
  }

  function carveRect(x0, z0, x1, z1, tt, chamfer = 0, altTt = tt) {
    const ax = Math.max(5, Math.round(Math.min(x0, x1))), bx = Math.min(W - 6, Math.round(Math.max(x0, x1)));
    const az = Math.max(5, Math.round(Math.min(z0, z1))), bz = Math.min(D - 6, Math.round(Math.max(z0, z1)));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (chamfer > 0) {
          const cx = Math.min(x - ax, bx - x), cz = Math.min(z - az, bz - z);
          if (cx + cz < chamfer) continue;
        }
        const isEdge = altTt !== tt && (x === ax || x === bx || z === az || z === bz);
        setFloor(x, z, isEdge ? altTt : tt);
      }
    }
  }

  function carveCorridor(pts, halfW, tt, organic = 0.14, borderTt = tt) {
    for (let s = 0; s < pts.length - 1; s++) {
      const [x0, z0] = pts[s], [x1, z1] = pts[s + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(2, Math.ceil(len * 2));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
        const r = halfW + (organic > 0 ? (smoothNoise(px * 0.16, pz * 0.16, seed + 31) - 0.5) * 2 * organic * halfW : 0);
        const minX = Math.max(5, Math.floor(px - r - 1)), maxX = Math.min(W - 6, Math.ceil(px + r + 1));
        const minZ = Math.max(5, Math.floor(pz - r - 1)), maxZ = Math.min(D - 6, Math.ceil(pz + r + 1));
        for (let z = minZ; z <= maxZ; z++) {
          for (let x = minX; x <= maxX; x++) {
            const d = Math.hypot(x - px, z - pz);
            if (d <= r) setFloor(x, z, d > r - 1.15 && borderTt !== tt ? borderTt : tt);
          }
        }
      }
    }
  }

  function paintDisc(cx, cz, r, tt, onlyFloor = true) {
    const x0 = Math.max(5, Math.floor(cx - r)), x1 = Math.min(W - 6, Math.ceil(cx + r));
    const z0 = Math.max(5, Math.floor(cz - r)), z1 = Math.min(D - 6, Math.ceil(cz + r));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if ((x - cx) ** 2 + (z - cz) ** 2 <= r * r) {
          const i = z * W + x;
          if (!onlyFloor || carved[i] === 1) tileType[i] = tt;
        }
      }
    }
  }

  function carveWaterStrip(pts, halfW) {
    for (let s = 0; s < pts.length - 1; s++) {
      const [x0, z0] = pts[s], [x1, z1] = pts[s + 1];
      const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 2));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
        for (let z = Math.floor(pz - halfW - 1); z <= Math.ceil(pz + halfW + 1); z++) {
          for (let x = Math.floor(px - halfW - 1); x <= Math.ceil(px + halfW + 1); x++) {
            if (Math.hypot(x - px, z - pz) <= halfW) setWater(x, z);
          }
        }
      }
    }
  }

  function carveWaterEllipse(cx, cz, rx, rz, organic = 0.12) {
    const x0 = Math.max(5, Math.floor(cx - rx - 2)), x1 = Math.min(W - 6, Math.ceil(cx + rx + 2));
    const z0 = Math.max(5, Math.floor(cz - rz - 2)), z1 = Math.min(D - 6, Math.ceil(cz + rz + 2));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dz = (z - cz) / rz;
        const n = (smoothNoise(x * 0.18, z * 0.18, seed + 77) - 0.5) * 2 * organic;
        if (dx * dx + dz * dz <= (1 + n) * (1 + n)) setWater(x, z);
      }
    }
  }

  function restoreWallRect(x0, z0, x1, z1) {
    for (let z = Math.round(z0); z <= Math.round(z1); z++) {
      for (let x = Math.round(x0); x <= Math.round(x1); x++) {
        if (x < 0 || x >= W || z < 0 || z >= D) continue;
        const i = z * W + x;
        height[i] = WALL_H;
        tileType[i] = 12;
        carved[i] = 0;
      }
    }
  }

  function finalizeVoidShell() {
    // Compute distance to nearest carved floor/water tile using BFS
    const dist = new Uint16Array(W * D).fill(999);
    const q = new Int32Array(W * D);
    let qh = 0, qt = 0;
    for (let i = 0; i < W * D; i++) {
      if (carved[i] > 0) { dist[i] = 0; q[qt++] = i; }
    }
    const dirs = [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1];
    while (qh < qt) {
      const cur = q[qh++], cx = cur % W, cz = (cur / W) | 0, nd = dist[cur] + 1;
      if (nd > 5) continue;
      for (const off of dirs) {
        const nx = cx + (off === 1 || off === W + 1 || off === -W + 1 ? 1 : off === -1 || off === W - 1 || off === -W - 1 ? -1 : 0);
        const nz = cz + (off >= W - 1 ? 1 : off <= -W + 1 ? -1 : 0);
        if (nx < 0 || nx >= W || nz < 0 || nz >= D) continue;
        const ni = nz * W + nx;
        if (nd < dist[ni]) { dist[ni] = nd; q[qt++] = ni; }
      }
    }
    for (let i = 0; i < W * D; i++) {
      if (carved[i] === 0) {
        if (dist[i] >= 5) {
          height[i] = VOID_H;
          tileType[i] = 15;
        } else {
          // Subtle natural rock height variation on the rim wall (always >= 3.0 so always unwalkable!)
          const x = i % W, z = (i / W) | 0;
          const rimDrop = dist[i] === 4 ? -0.35 : 0;
          height[i] = +(WALL_H + rimDrop + (smoothNoise(x * 0.25, z * 0.25, seed + 5) - 0.5) * 0.55).toFixed(2);
          tileType[i] = 12;
        }
      }
    }
  }

  function add(asset, x, z, yaw = 0, scale = 1, label = undefined, y = FLOOR_H) {
    const inst = { asset, x: +x.toFixed(3), y: +y.toFixed(3), z: +z.toFixed(3), yaw: +yaw.toFixed(3), scale: +scale.toFixed(3), region: id };
    if (label) inst.label = label;
    instances.push(inst);
    return inst;
  }

  function addPickup(def) {
    pickups.push({ zone: id, region: id, ...def });
  }

  function addLight(hex, x, y, z, intensity = 16, dist = 16, flicker = true) {
    lightAnchors.push({ hex, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), intensity, dist, flicker });
  }

  function addRimProps(assetPool, minDist, chance, scaleRange, salt = 0) {
    // Places sparse natural rock outcrops cleanly at the cliff-foot (dist=1 from carved floor, tucked 0.15m into wall)
    // so full rock faces frame the cavern without protruding tips or obstructing wide corridors!
    const placed = [];
    for (let z = 6; z < D - 6; z += 2) {
      for (let x = 6; x < W - 6; x += 2) {
        const i = z * W + x;
        if (carved[i] !== 0 || height[i] < 2.0) continue;
        // Must sit immediately adjacent (dist = 1) to a carved floor tile
        let nearX = -1, nearZ = -1;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, nz = z + dz;
          if (nx >= 0 && nx < W && nz >= 0 && nz < D && carved[nz * W + nx] === 1) { nearX = nx; nearZ = nz; break; }
        }
        if (nearX < 0) continue;
        if (hash2(x, z, seed + salt + 91) > chance) continue;
        if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < minDist)) continue;
        if (instances.some((inst) => Math.hypot(inst.x - x, inst.z - z) < 5.0)) continue;
        const asset = assetPool[Math.floor(hash2(x + 7, z + 3, seed + salt) * assetPool.length)];
        const sc = scaleRange[0] + hash2(x + 13, z + 17, seed + salt) * (scaleRange[1] - scaleRange[0]);
        const yaw = Math.atan2(nearX - x, nearZ - z) + (hash2(x, z + 5, seed) - 0.5) * 0.35;
        const ox = x - Math.sin(yaw) * 0.25, oz = z - Math.cos(yaw) * 0.25;
        add(asset, ox, oz, yaw, sc, undefined, FLOOR_H);
        placed.push([x, z]);
      }
    }
  }

  function addBridge(cx, cz, yaw, scale = 1.25, label = 'Subterranean Stone Bridge') {
    // terrain_stone_bridge endY = 0.272 * scale; align endY with FLOOR_H (0.40)
    const by = FLOOR_H - 0.272 * scale;
    return add('terrain_stone_bridge', cx, cz, yaw, scale, label, by);
  }

  function addHearthSanctum(hx, hz, hearthNum, label, addDais = false) {
    paintDisc(hx, hz, 2.7, 10, true);
    if (addDais) add('dng_crypt_ritual_floor_dais', hx, hz, 0, 1.0, 'Ritual Convergence Dais', FLOOR_H);
    add('terrain_hearth_stone', hx, hz, 0, 1.15, label, FLOOR_H);
    addLight(hearthNum === 99 ? 0xc048ff : 0x38e8ff, hx, FLOOR_H + 3.4, hz, 24, 22, false);
  }

  // Port-snapped railway builder for dungeon_mines (exact same port math as ProceduralWorldGenerator.ts)
  function addRailChain(startX, startZ, theta, count, prefix) {
    const fwdX = Math.sin(theta), fwdZ = Math.cos(theta);
    let px = startX, pz = startZ;
    for (let k = 0; k < count; k++) {
      const cx = px + fwdX * 1.46, cz = pz + fwdZ * 1.46;
      const nx = px + fwdX * 2.92, nz = pz + fwdZ * 2.92;
      add('prop_mine_rail_track', cx, cz, theta, 1.0, `${prefix} #${k + 1}`, FLOOR_H);
      mineRailPorts.push({ from: [+px.toFixed(3), +pz.toFixed(3)], to: [+nx.toFixed(3), +nz.toFixed(3)], piece: `${prefix}_${k + 1}` });
      px = nx; pz = nz;
    }
    return [px, pz];
  }

  function addRailSwitch(portInX, portInZ, theta, label) {
    const swYaw = theta - Math.PI / 2, swCos = Math.cos(swYaw), swSin = Math.sin(swYaw);
    const swX = portInX - (-2.062 * swCos + 1.180 * swSin);
    const swZ = portInZ - (2.062 * swSin + 1.180 * swCos);
    add('dng_mine_rail_curve_switch', swX, swZ, swYaw, 1.0, label, FLOOR_H);
    const [outAX, outAZ] = localToWorld(swX, swZ, swYaw, 2.062, 1.180);
    const [outBX, outBZ] = localToWorld(swX, swZ, swYaw, 2.030, -1.414);
    const diagX = 0.686 * swCos - 0.728 * swSin, diagZ = -0.686 * swSin - 0.728 * swCos;
    const dLen = Math.hypot(diagX, diagZ) || 1;
    const spurYaw = Math.atan2(diagX / dLen, diagZ / dLen);
    mineRailPorts.push(
      { from: [+portInX.toFixed(3), +portInZ.toFixed(3)], to: [+outAX.toFixed(3), +outAZ.toFixed(3)], piece: `${label}_straight` },
      { from: [+portInX.toFixed(3), +portInZ.toFixed(3)], to: [+outBX.toFixed(3), +outBZ.toFixed(3)], piece: `${label}_diag` },
    );
    return { straight: [outAX, outAZ], diag: [outBX, outBZ], spurYaw };
  }

  function buildZone() {
    const roundedH = new Array(W * D);
    for (let i = 0; i < W * D; i++) roundedH[i] = Math.round(height[i] * 100) / 100;
    const poiAnchors = {
      montaillouSpawn: [0, 0], valfoixSpawn: [0, 0], cryptCleft: [0, 0, 0], cryptExit: [0, 0],
      minePortal: [0, 0], mineExit: [0, 0], snowZones: [], chimneys: [], bridges: [],
      lightAnchors,
      ...(mineRailPorts.length > 0 ? { mineRailPorts } : {}),
    };
    return {
      id, name, width: W, depth: D, chunkSize: 32, waterLevel,
      height: roundedH, tileType: Array.from(tileType), instances, pickups, poiAnchors,
    };
  }

  return {
    carveEllipse, carveRect, carveCorridor, paintDisc, carveWaterStrip, carveWaterEllipse,
    restoreWallRect, finalizeVoidShell, add, addPickup, addLight, addRimProps, addBridge,
    addHearthSanctum, addRailChain, addRailSwitch, buildZone, height, tileType, carved, instances, pickups,
  };
}

// Snap all characters (enemies & wildlife) onto guaranteed walkable integer tiles >= 12m from spawn
function snapDungeonEntities(zone, spawnX, spawnZ, getZonePhysics) {
  const phys = getZonePhysics(zone);
  const used = new Set([`${spawnX},${spawnZ}`]);
  for (const inst of zone.instances) {
    if (!inst.asset.startsWith('enemy_') && !inst.asset.startsWith('animal_') && !inst.asset.startsWith('npc_')) continue;
    let rx = Math.round(inst.x), rz = Math.round(inst.z);
    if (!phys.isTileWalkable(rx, rz) || used.has(`${rx},${rz}`) || Math.hypot(rx - spawnX, rz - spawnZ) < 12) {
      let best = null, bestD = Infinity;
      for (let r = 1; r <= 8 && !best; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            const tx = rx + dx, tz = rz + dz, k = `${tx},${tz}`;
            if (used.has(k) || !phys.isTileWalkable(tx, tz) || Math.hypot(tx - spawnX, tz - spawnZ) < 12) continue;
            const d = Math.hypot(dx, dz);
            if (d < bestD) { bestD = d; best = { x: tx, z: tz }; }
          }
        }
      }
      if (best) { rx = best.x; rz = best.z; }
    }
    used.add(`${rx},${rz}`);
    inst.x = rx;
    inst.z = rz;
    inst.y = +phys.groundH(rx, rz).toFixed(2);
  }
}

// Enforce Check #14 (zero collider-blocked cardinal steps between adjacent walkable tiles) and full A* reachability
function auditAndCleanDungeon(zone, spawnX, spawnZ, getZonePhysics) {
  let phys = getZonePhysics(zone);
  // Remove any decorative prop (never portal/hearth/chest/bridge/rail/character) that slices a cardinal step between two walkable tiles
  const protectedAssets = new Set([
    'terrain_hearth_stone', 'terrain_loot_chest', 'terrain_stone_bridge', 'kit_stepping_stone_ford',
    'prop_mine_rail_track', 'dng_mine_rail_curve_switch', 'terrain_mine_entrance', 'dng_crypt_south_gate_wall',
  ]);
  for (let pass = 0; pass < 3; pass++) {
    const badIndices = new Set();
    for (let z = 2; z < D - 2; z++) {
      for (let x = 2; x < W - 2; x++) {
        if (!phys.isTileWalkable(x, z)) continue;
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const nx = x + dx, nz = z + dz;
          if (!phys.isTileWalkable(nx, nz) || phys.canStepTile(x, z, dx, dz)) continue;
          for (let s = 1; s <= 3; s++) {
            const col = phys.hitsSolidCollider(x + dx * s * 0.25, z + dz * s * 0.25, 0.06);
            if (col && col.instanceIndex >= 0) {
              const inst = zone.instances[col.instanceIndex];
              const lbl = (inst.label || '').toLowerCase();
              if (!protectedAssets.has(inst.asset) && !lbl.includes('exit')) badIndices.add(col.instanceIndex);
            }
          }
        }
      }
    }
    if (badIndices.size === 0) break;
    zone.instances = zone.instances.filter((_, idx) => !badIndices.has(idx));
    phys = getZonePhysics(zone);
  }
  snapDungeonEntities(zone, spawnX, spawnZ, getZonePhysics);
  phys = getZonePhysics(zone);

  // Verify natural caves have zero brick/flagstone tiles
  if (NATURAL_CAVE_DUNGEONS.has(zone.id)) {
    const brickCount = zone.tileType.filter((t) => t === 4 || t === 6 || t === 11 || t === 14).length;
    if (brickCount > 0) throw new Error(`${zone.id} has ${brickCount} brick/flagstone tiles (expected 0)`);
  }

  // Verify walkable tile count & A* reachability from spawn to Hearth-Stone, Exit Portal, Chests & Pickups
  let walkable = 0;
  for (let i = 0; i < phys.navMask.length; i++) if (phys.navMask[i] === 1) walkable++;
  if (walkable < 1800) throw new Error(`${zone.id} too small: only ${walkable} walkable tiles`);
  if (!phys.isTileWalkable(spawnX, spawnZ)) throw new Error(`${zone.id} spawn (${spawnX},${spawnZ}) not walkable`);

  const checkReach = (tx, tz, maxDist, label) => {
    const p = phys.findWorldPath(spawnX, spawnZ, Math.round(tx), Math.round(tz), 40000);
    const end = p.at(-1) ?? { x: spawnX, z: spawnZ };
    const d = Math.hypot(end.x - tx, end.z - tz);
    if (d > maxDist) throw new Error(`${zone.id} cannot reach ${label} at (${tx},${tz}) — stopped at (${end.x},${end.z}), dist=${d.toFixed(2)}`);
  };

  const hearth = zone.instances.find((i) => i.asset === 'terrain_hearth_stone');
  if (!hearth) throw new Error(`${zone.id} missing terrain_hearth_stone`);
  checkReach(hearth.x, hearth.z, 3.0, hearth.label || 'Hearth-Stone');

  const exitPortal = zone.instances.find((i) => (i.label || '').toLowerCase().includes('exit'));
  if (!exitPortal) throw new Error(`${zone.id} missing exit portal`);
  checkReach(exitPortal.x, exitPortal.z, 3.8, exitPortal.label);

  for (const ch of zone.instances.filter((i) => i.asset === 'terrain_loot_chest')) checkReach(ch.x, ch.z, 2.6, ch.label || 'Chest');
  for (const pk of zone.pickups || []) checkReach(pk.x, pk.z, 2.35, pk.label || pk.id);

  return { walkable, instances: zone.instances.length, pickups: (zone.pickups || []).length };
}

// =========================================================================
// 1. FROSTWIND KARST CAVERNS (Hearth-Stone #1 — High Shepherd Passes)
// =========================================================================
function buildPassCavern() {
  const c = createCanvas('dungeon_pass_cavern', 'Frostwind Karst Caverns', 101, -2.0);
  // Winding S-curve alpine karst canyon: SW Entrance -> Scree Gallery -> Split (West Bone Den / East Arch Chasm) -> Cairn Hall -> NE Bear Sanctum
  c.carveEllipse(20, 76, 9, 8, 5, 0.16, 7);       // Entry Vestibule
  c.carveCorridor([[20, 72], [22, 62], [32, 56]], 3.6, 5, 0.14, 7);
  c.carveEllipse(36, 54, 10, 9, 7, 0.18, 5);      // Scree Crossroads Chamber
  // West Bone Den side branch
  c.carveCorridor([[28, 52], [18, 44], [18, 32]], 3.2, 7, 0.15, 5);
  c.carveEllipse(18, 28, 9, 8, 7, 0.18, 5);       // Frozen Bone Den
  // East Limestone Arch Chasm
  c.carveCorridor([[44, 54], [58, 54], [66, 46]], 3.6, 5, 0.14, 7);
  c.carveEllipse(66, 42, 10, 9, 7, 0.16, 5);      // Shepherd Cairn Hall
  // Upper loop joining Bone Den -> Cairn Hall -> Bear Sanctum
  c.carveCorridor([[26, 28], [42, 30], [58, 36]], 3.2, 5, 0.15, 7);
  c.carveCorridor([[68, 34], [70, 22]], 3.8, 5, 0.14, 7);
  c.carveEllipse(68, 17, 12, 10, 7, 0.16, 5);     // Great Cave Bear Sanctum (NE)
  c.finalizeVoidShell();

  // Exit Portal behind SW spawn (20, 77)
  c.add('kit_limestone_cave_den', 20, 82, Math.PI, 1.15, 'High Pass Mouth (Dungeon Exit)');
  c.add('prop_campfire_traveler', 25, 74, 0.4, 0.95, 'Shepherd Watchfire');
  c.addLight(0xffa43b, 25, 2.8, 74, 16, 18, true);

  // Sparse alpine landmarks (low clutter)
  c.add('terrain_cliff_arch', 53, 54, Math.PI / 2, 1.15, 'Karst Limestone Span');
  c.add('prop_stone_milestone_cairn', 36, 54, 0.3, 1.05, 'Ancient Trail Cairn');
  c.add('prop_dungeon_rubble_bones', 15, 26, 0.7, 1.05, 'Gnawed Bear-Den Bones');
  c.add('terrain_loot_chest', 16, 23, 0.5, 1.0, 'Frozen Shepherd Cache');
  c.add('prop_stone_milestone_cairn', 66, 42, -0.4, 1.05, 'High Pass Offering Cairn');
  c.add('prop_crypt_pillar_brazier', 62, 23, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 74, 23, 0, 0.95);
  c.addLight(0xffb454, 36, 3.2, 54, 15, 18, true);
  c.addLight(0x7dd3fc, 18, 3.0, 28, 14, 16, false);
  c.addLight(0xffa842, 66, 3.2, 42, 16, 18, true);
  c.addLight(0xff9c38, 68, 3.4, 22, 16, 18, true);

  // Hearth-Stone #1 Sanctum (NE)
  c.addHearthSanctum(68, 14, 1, 'Hearth-Stone #1 (Frostwind Sanctum)');
  c.add('terrain_loot_chest', 75, 14, -1.2, 1.0, 'Karst Sanctum Strongbox');

  // Pickups
  c.addPickup({ id: 'pk_pass_lavender', kind: 'herb', x: 22, z: 31, label: 'Cave-Mouth Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });
  c.addPickup({ id: 'pk_pass_cairn_note', kind: 'inspect', x: 63, z: 42, label: 'Carved Shepherd Marker', inspectText: 'Seven notched hearth-marks point north toward the bear lair.', clueText: 'Ancient Pyrenean shepherds sheltered beside Hearth-Stone #1 inside Frostwind Caverns during winter storms.' });

  // Enemies & cave critters (all >= 12m from spawn (20,77))
  c.add('enemy_dire_wolf', 35, 55, -0.5, 1.0, 'Karst Stalker Dire Wolf');
  c.add('enemy_dire_wolf', 39, 51, -0.8, 0.98, 'Cavern Pack Wolf');
  c.add('enemy_giant_spider', 19, 31, 0.6, 1.0, 'Bone-Den Web-Spinner');
  c.add('enemy_dire_wolf', 65, 44, -0.4, 1.0, 'Cairn Guard Dire Wolf');
  c.add('enemy_mountain_bear', 68, 18, 0.0, 1.12, 'Corrupted Cave Bear (Miniboss)');
  c.add('enemy_dire_wolf', 64, 16, 0.5, 1.0, 'Sanctum Alpha Wolf');
  c.add('animal_wood_spider', 28, 56, 0.4, 1.0, 'Cavern Spider');
  c.add('animal_town_rat', 44, 30, -0.5, 1.0, 'Karst Scavenger Rat');

  c.addRimProps(['rock_limestone_spire_crag', 'rock_jagged_slate_ridge', 'rock_scree_talus_pile'], 11, 0.48, [0.95, 1.25], 11);
  return {
    zone: c.buildZone(),
    spawnX: 20, spawnZ: 77,
    region: {
      id: 'dungeon_pass_cavern', zone: 'dungeon_pass_cavern', badge: 'Hearth #1 • 90×90', accent: '#38bdf8',
      name: 'Frostwind Karst Caverns', chunks: 'Subterranean Cavern I', spawnX: 20, spawnZ: 77,
      cam: { x: 20, y: 1.0, z: 75, dist: 24, yaw: 0.32, pitch: 0.52 },
      summary: 'Expansive alpine limestone karst caverns winding beneath the High Shepherd Passes toward the Corrupted Cave Bear lair and Hearth-Stone #1.',
      clues: 'Follow the shepherd cairns through the frost-scoured limestone passages to reach Hearth-Stone #1.',
    },
  };
}

// =========================================================================
// 2. SMUGGLERS' ROOT-WARREN (Hearth-Stone #2 — Whispering Pine Crossroads)
// =========================================================================
function buildCrossroadsHideout() {
  const c = createCanvas('dungeon_crossroads_hideout', "Smugglers' Root-Warren", 202, -2.0);
  // Branching earthen smuggler warren: South Entry -> Guardhouse -> West Contraband Vault & East Root Tunnel -> Crossroads Plaza -> NW Coven Warren
  c.carveEllipse(45, 78, 9, 7, 5, 0.14, 2);       // Cellar Entry
  c.carveCorridor([[45, 74], [45, 60]], 3.6, 5, 0.12, 2);
  c.carveEllipse(45, 56, 11, 9, 5, 0.15, 2);      // Brigand Guardhouse
  // West Contraband Vault
  c.carveCorridor([[36, 56], [22, 52], [18, 40]], 3.4, 5, 0.14, 2);
  c.carveEllipse(18, 36, 10, 9, 5, 0.12, 7);      // Contraband Vault
  // East Root Tunnel
  c.carveCorridor([[54, 56], [68, 50], [70, 36]], 3.4, 2, 0.16, 5);
  c.carveEllipse(70, 32, 9, 8, 2, 0.18, 5);       // Tangled Root Hollow
  // Central Underground Crossroads
  c.carveCorridor([[26, 36], [46, 36], [62, 34]], 3.4, 5, 0.14, 2);
  c.carveEllipse(46, 36, 10, 9, 5, 0.14, 2);      // Smugglers' Crossroads
  // North-West Coven Sanctum
  c.carveCorridor([[44, 28], [34, 20]], 3.6, 2, 0.14, 5);
  c.carveEllipse(30, 16, 12, 10, 2, 0.15, 5);     // Blighted Coven Warren (NW)
  c.finalizeVoidShell();

  // Exit Portal behind South spawn (45, 79)
  c.add('kit_limestone_cave_den', 45, 83, Math.PI, 1.1, 'Crossroads Cellar Mouth (Dungeon Exit)');
  c.add('prop_mine_timber_support', 45, 67, 0, 1.12);
  c.add('prop_campfire_traveler', 45, 56, 0.3, 0.96, 'Brigand Watchfire');
  c.add('prop_crates_barrels_cluster', 39, 53, 0.5, 1.0);
  c.add('prop_crates_barrels_cluster', 51, 59, -0.4, 1.0);
  c.add('prop_crates_barrels_cluster', 14, 34, 0.2, 1.05, 'Smuggled Wine Crates');
  c.add('terrain_loot_chest', 14, 39, 0.7, 1.0, 'Smugglers Contraband Strongbox');
  c.add('prop_mine_timber_support', 46, 42, 0, 1.12);
  c.add('prop_campfire_traveler', 46, 36, -0.5, 0.96, 'Crossroads Brazier Fire');
  c.add('prop_fallen_log_stump', 73, 30, 0.6, 1.0);

  c.addLight(0xffa43b, 45, 3.0, 76, 14, 16, true);
  c.addLight(0xff9c38, 45, 3.2, 56, 18, 20, true);
  c.addLight(0xffb454, 18, 3.0, 36, 16, 18, true);
  c.addLight(0xa855f7, 70, 3.0, 32, 14, 16, false);
  c.addLight(0xffa43b, 46, 3.2, 36, 16, 18, true);

  // Hearth-Stone #2 Sanctum
  c.addHearthSanctum(29, 13, 2, 'Hearth-Stone #2 (Root-Warren Sanctum)');
  c.add('terrain_loot_chest', 22, 14, 0.9, 1.0, 'Coven Tribute Coffer');

  // Pickups
  c.addPickup({ id: 'pk_warren_ledger', kind: 'loot', x: 20, z: 32, yaw: 0.4, fixture: 'workbench', label: 'Smuggler Tally Bench', gold: 34, itemId: 'con_spiced_wine', qty: 1, clueText: 'Mother Sybille paid Captain Reynaud in Valfoix coin to seal Hearth-Stone #2 below the crossroads.' });
  c.addPickup({ id: 'pk_warren_herb', kind: 'herb', x: 72, z: 34, label: 'Deep-Root Ironroot', itemId: 'mat_ironroot', qty: 2 });

  // Enemies & critters
  c.add('enemy_brigand', 43, 58, 0.2, 1.0, 'Warren Sentry Brigand');
  c.add('enemy_brigand_archer', 49, 54, -0.6, 1.0, 'Guardhouse Crossbowman');
  c.add('enemy_brigand', 20, 38, 0.5, 1.0, 'Vault Quartermaster Brigand');
  c.add('enemy_giant_spider', 69, 33, -0.5, 1.0, 'Root-Hollow Web-Spinner');
  c.add('enemy_brigand_archer', 47, 34, 0.1, 1.0, 'Crossroads Lookout');
  c.add('enemy_brigand', 33, 18, 0.4, 1.05, 'Captain Reynaud (Brigand)');
  c.add('enemy_coven_witch', 27, 17, -0.3, 1.04, 'Mother Sybille (Coven Witch)');
  c.add('animal_town_rat', 42, 62, 0.3, 1.0, 'Cellar Rat');
  c.add('animal_wood_spider', 65, 48, -0.4, 1.0, 'Root Tunnel Spider');

  c.addRimProps(['rock_mossy_forest_boulders', 'rock_split_cleft_boulder', 'rock_overhanging_ledge_shelter'], 10, 0.55, [0.95, 1.25], 22);
  return {
    zone: c.buildZone(),
    spawnX: 45, spawnZ: 79,
    region: {
      id: 'dungeon_crossroads_hideout', zone: 'dungeon_crossroads_hideout', badge: 'Hearth #2 • 90×90', accent: '#f59e0b',
      name: "Smugglers' Root-Warren", chunks: 'Subterranean Cavern II', spawnX: 45, spawnZ: 79,
      cam: { x: 45, y: 1.0, z: 77, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Branching subterranean smuggler cellars and root-choked earthen tunnels beneath Whispering Pine Crossroads where Captain Reynaud and Mother Sybille guard Hearth-Stone #2.',
      clues: 'Search the contraband vault for Reynaud’s tally ledger before confronting Mother Sybille in the northwest warren.',
    },
  };
}

// =========================================================================
// 3. SUNKEN MILLRACE CISTERNS (Hearth-Stone #3 — Golden Wheat Farms & Mill)
// =========================================================================
function buildMillCellars() {
  const c = createCanvas('dungeon_mill_cellars', 'Sunken Millrace Cisterns', 303, 0.06);
  // SE Cistern Entry -> Underground Millrace Channel (crossed by stone bridge & stepping stones) -> West Grain-Vault -> Central Root Hollow -> NW Blight-Root Sanctum
  c.carveEllipse(72, 76, 10, 9, 5, 0.14, 7);      // SE Cistern Entry
  c.carveCorridor([[72, 72], [68, 56], [56, 52]], 4.0, 5, 0.14, 2);
  c.carveEllipse(52, 52, 13, 11, 2, 0.15, 7);     // Cistern Basin Hall
  // Central underground millstream flowing N->S across the basin
  c.carveWaterStrip([[46, 36], [46, 66]], 2.1);
  // Restore solid dry bridge abutment banks at z=52 (x=42..43 and x=49..50)
  c.carveEllipse(30, 52, 12, 10, 5, 0.14, 2);     // West Flooded Grain Vault
  c.carveCorridor([[43, 52], [38, 52]], 3.4, 5, 0.08, 7);
  c.carveCorridor([[49, 52], [54, 52]], 3.4, 5, 0.08, 7);
  // North channel & root hollow
  c.carveCorridor([[26, 44], [26, 32], [40, 28]], 3.8, 2, 0.16, 5);
  c.carveEllipse(54, 30, 11, 10, 2, 0.16, 5);     // Root-Choked Hollow (East of northern stream)
  c.carveCorridor([[54, 44], [54, 36]], 3.6, 2, 0.14, 5);
  // North-West Blight-Root Sanctum
  c.carveCorridor([[36, 28], [24, 20]], 4.0, 2, 0.14, 5);
  c.carveEllipse(20, 16, 13, 11, 2, 0.16, 5);     // Blight-Root Sanctum (NW)
  c.finalizeVoidShell();

  // Exit Portal behind SE spawn (72, 77)
  c.add('kit_cliff_crypt_grate', 72, 82, Math.PI, 1.05, 'Millrace Cistern Steps (Dungeon Exit)');
  // Stone Bridge cleanly crossing the underground millstream at (46, 52)
  c.addBridge(46, 52, 0, 1.35, 'Subterranean Millrace Bridge');
  // Secondary stepping-stone ford at (46, 38) connecting north galleries
  c.add('kit_stepping_stone_ford', 46, 38, 0, 1.15, 'Cistern Stepping Stones', 0.08);
  c.add('prop_crates_barrels_cluster', 25, 55, 0.4, 1.05, 'Damp Flour Casks');
  c.add('terrain_loot_chest', 23, 50, 0.8, 1.0, 'Millers Sunken Strongbox');
  c.add('prop_fallen_log_stump', 57, 27, -0.5, 1.0);
  c.add('prop_crypt_pillar_brazier', 68, 71, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 51, 49, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 26, 22, 0, 0.95);

  c.addLight(0xffb454, 70, 3.0, 74, 16, 18, true);
  c.addLight(0x22d3ee, 46, 2.8, 52, 16, 18, false);
  c.addLight(0xffa43b, 30, 3.0, 52, 15, 18, true);
  c.addLight(0xa855f7, 54, 3.0, 30, 15, 18, false);

  // Hearth-Stone #3 Sanctum (NW)
  c.addHearthSanctum(18, 14, 3, 'Hearth-Stone #3 (Blight-Root Sanctum)');
  c.add('terrain_loot_chest', 14, 18, 0.6, 1.0, 'Harvest Hex Coffer');

  // Pickups
  c.addPickup({ id: 'pk_mill_ledger', kind: 'inspect', x: 31, z: 56, yaw: 0.3, fixture: 'study_table', label: 'Waterlogged Mill Ledger', inspectText: 'Entries halt the night black roots burst through the culvert stone beneath the fields.', clueText: 'The millrace cistern conducts blighted groundwater straight under the Golden Wheat Farms.' });
  c.addPickup({ id: 'pk_mill_herb', kind: 'herb', x: 58, z: 32, label: 'Cistern Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });

  // Enemies & critters
  c.add('enemy_plague_rat', 55, 54, -0.4, 1.0, 'Cistern Plague Rat');
  c.add('enemy_wild_boar', 31, 51, 0.5, 1.0, 'Root-Burrowing Great Boar');
  c.add('enemy_coven_acolyte', 53, 31, 0.2, 1.0, 'Culvert Blight Acolyte');
  c.add('enemy_plague_rat', 27, 34, 0.6, 1.0, 'Grain-Vault Plague Rat');
  c.add('enemy_coven_witch', 21, 17, 0.3, 1.04, 'Harvest Hex Witch');
  c.add('enemy_coven_acolyte', 24, 14, -0.5, 1.0, 'Root-Sanctum Chanter');
  c.add('animal_town_rat', 64, 58, 0.2, 1.0, 'Millrace Rat');
  c.add('animal_wood_spider', 56, 34, -0.6, 1.0, 'Damp Culvert Spider');

  c.addRimProps(['rock_mossy_forest_boulders', 'rock_river_gorge_slabs', 'rock_split_cleft_boulder'], 10, 0.55, [0.95, 1.25], 33);
  return {
    zone: c.buildZone(),
    spawnX: 72, spawnZ: 77,
    region: {
      id: 'dungeon_mill_cellars', zone: 'dungeon_mill_cellars', badge: 'Hearth #3 • 90×90', accent: '#10b981',
      name: 'Sunken Millrace Cisterns', chunks: 'Subterranean Cavern III', spawnX: 72, spawnZ: 77,
      cam: { x: 72, y: 1.0, z: 75, dist: 24, yaw: 0.3, pitch: 0.52 },
      summary: 'Flooded underground millstream channels, damp grain vaults, and root-choked grottoes beneath the Golden Wheat Farms housing the Harvest Hex Witch and Hearth-Stone #3.',
      clues: 'Cross the subterranean millrace bridge to trace the blighted roots back to Hearth-Stone #3.',
    },
  };
}

// =========================================================================
// 4. DROWNED RIVER GROTTO (Hearth-Stone #4 — Weeping River Shrine)
// =========================================================================
function buildRiverGrotto() {
  const c = createCanvas('dungeon_river_grotto', 'Drowned River Grotto', 404, 0.06);
  // South Cave Mouth -> Cascade Pool Chamber -> West Mist Bank & East Pilgrim Shrine Grotto -> Subterranean River Bridge -> North Weeping Spring Sanctum Island
  c.carveEllipse(45, 78, 9, 8, 5, 0.14, 7);       // South Grotto Mouth
  c.carveCorridor([[45, 74], [45, 62]], 3.8, 7, 0.14, 2);
  c.carveEllipse(45, 54, 15, 11, 7, 0.15, 2);     // Echoing Cascade Chamber
  // Twin lateral banks around central underground cascade pool
  c.carveWaterEllipse(45, 54, 6.2, 4.4, 0.10);
  // West Mist Bank & East Pilgrim Grotto
  c.carveCorridor([[32, 54], [20, 44], [22, 32]], 3.6, 2, 0.15, 7);
  c.carveEllipse(22, 30, 9, 8, 2, 0.16, 7);       // West Mist Grotto
  c.carveCorridor([[58, 54], [70, 44], [68, 32]], 3.6, 7, 0.15, 2);
  c.carveEllipse(68, 30, 10, 9, 7, 0.15, 2);      // East Drowned Pilgrim Shrine
  // Converge north toward subterranean river channel & bridge
  c.carveCorridor([[29, 30], [45, 34], [61, 30]], 3.6, 7, 0.12, 5);
  c.carveEllipse(45, 33, 10, 7, 7, 0.12, 5);      // South Bridgehead Bank
  // East-West subterranean river separating main grotto from North Sanctum Island
  c.carveWaterStrip([[24, 24], [66, 24]], 2.1);
  // North Weeping Spring Sanctum Island
  c.carveEllipse(45, 14, 13, 8, 7, 0.14, 2);
  // Dry bank abutments for North-South bridge at x=45, z=24
  c.carveRect(43, 27, 47, 30, 7);
  c.carveRect(43, 19, 47, 21, 7);
  c.finalizeVoidShell();

  // Exit Portal behind South spawn (45, 79)
  c.add('kit_limestone_cave_den', 45, 83, Math.PI, 1.12, 'Weeping Grotto Mouth (Dungeon Exit)');
  // Subterranean rock islet & sunken pilgrim skiff in the central karst pool
  c.add('rock_river_gorge_slabs', 45, 51, 0.2, 1.15, 'Subterranean Karst Outcrop', 0.02);
  c.add('terrain_river_rowboat', 47, 56, 0.7, 0.96, 'Sunken Pilgrim Skiff', 0.02);
  c.add('terrain_stone_shrine_wayside', 72, 28, -1.2, 1.05, 'Drowned Wayside Shrine');
  c.add('terrain_loot_chest', 71, 33, -1.0, 1.0, 'Pilgrim Offering Chest');
  // North-South Stone Bridge across the underground river (yaw = Math.PI/2 aligns local X along Z!)
  c.addBridge(45, 24, Math.PI / 2, 1.35, 'Weeping Spring Arch Bridge');
  c.add('prop_crypt_pillar_brazier', 41, 29, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 49, 29, 0, 0.95);

  c.addLight(0x38bdf8, 45, 3.0, 76, 14, 16, false);
  c.addLight(0x22d3ee, 45, 3.2, 54, 20, 22, false);
  c.addLight(0x7dd3fc, 22, 3.0, 30, 14, 16, false);
  c.addLight(0xffb454, 68, 3.2, 30, 16, 18, true);
  c.addLight(0x38bdf8, 45, 3.0, 26, 16, 18, false);

  // Hearth-Stone #4 Sanctum Island (North)
  c.addHearthSanctum(45, 12, 4, 'Hearth-Stone #4 (Weeping Spring Sanctum)');
  c.add('terrain_loot_chest', 52, 13, -1.1, 1.0, 'Tainted Ford Relic Coffer');

  // Pickups
  c.addPickup({ id: 'pk_grotto_herb', kind: 'herb', x: 20, z: 28, label: 'Mist-Bank Ironroot', itemId: 'mat_ironroot', qty: 2 });
  c.addPickup({ id: 'pk_grotto_shrine', kind: 'inspect', x: 69, z: 26, label: 'Mossy Pilgrim Inscription', inspectText: 'The Weeping River draws its warmth from the fourth hearth-stone buried beneath the cascade.', clueText: 'Wraiths gather where the Black Hearth Coven fouled the underground spring of Hearth-Stone #4.' });

  // Enemies & critters
  c.add('enemy_river_wraith', 35, 54, 0.5, 1.0, 'Cascade Mist Wraith');
  c.add('enemy_river_wraith', 23, 32, 0.4, 1.0, 'West Bank Apparition');
  c.add('enemy_coven_acolyte', 66, 31, -0.6, 1.0, 'Grotto Ritualist');
  c.add('enemy_river_wraith', 42, 15, 0.3, 1.04, 'Weeping River Wraith');
  c.add('enemy_river_wraith', 48, 15, -0.3, 1.0, 'Drowned Spring Wraith');
  c.add('enemy_coven_acolyte', 45, 16, 0.0, 1.0, 'Stream-Poisoning Cultist');
  c.add('animal_wood_spider', 55, 56, -0.4, 1.0, 'Grotto Spider');
  c.add('animal_town_rat', 31, 46, 0.5, 1.0, 'Riverbank Rat');

  c.addRimProps(['rock_river_gorge_slabs', 'rock_mossy_forest_boulders', 'rock_limestone_spire_crag'], 10, 0.55, [0.95, 1.3], 44);
  return {
    zone: c.buildZone(),
    spawnX: 45, spawnZ: 79,
    region: {
      id: 'dungeon_river_grotto', zone: 'dungeon_river_grotto', badge: 'Hearth #4 • 90×90', accent: '#06b6d4',
      name: 'Drowned River Grotto', chunks: 'Subterranean Cavern IV', spawnX: 45, spawnZ: 79,
      cam: { x: 45, y: 1.0, z: 77, dist: 24, yaw: 0.25, pitch: 0.52 },
      summary: 'Subterranean karst river cavern with glowing cascades, drowned pilgrim shrines, an arch bridge, and the Weeping Spring Island housing Hearth-Stone #4.',
      clues: 'Cross the Weeping Spring Arch Bridge to cleanse Hearth-Stone #4 and calm the river spirits.',
    },
  };
}

// =========================================================================
// 5. ROMAN SILVER MINES CAVERN (Hearth-Stone #5 — Old Roman Silver Mines)
//    - ZERO brick flooring (pure packed cave dirt tt=5 & dark slate tt=7!)
//    - 100% port-snapped continuous minecart railway with Y-switches
//    - Sparse, deliberate silver ore pockets (only 3 ore veins total, NO wall wallpaper!)
// =========================================================================
function buildSilverMinesDungeon() {
  const c = createCanvas('dungeon_mines', 'Roman Silver Mines Cavern', 505, 0.06);
  // South Adit Portal -> Long Main Roman Haulage Gallery (tt=5 packed dirt + tt=7 slate edges)
  // -> West Assay & Winch Drift (Switch #1 NW spur) -> East Argentite Excavation Pocket (Switch #2 East spur)
  // -> Flooded Sump Bridge -> Roman Colonnade Hall -> North Deep Silver Sanctum (Hearth-Stone #5)
  c.carveEllipse(45, 78, 10, 8, 5, 0.12, 7);      // South Adit Entry Vestibule
  c.carveCorridor([[45, 76], [45, 36]], 4.8, 5, 0.10, 7); // Wide Main Roman Haulage Gallery (packed dirt trackway!)
  c.carveEllipse(45, 58, 12, 10, 5, 0.14, 7);     // Central Switchyard Cavern
  // West Assay & Winch Drift (NW spur off Switch #1)
  c.carveCorridor([[45, 66], [30, 52], [20, 48]], 4.0, 5, 0.12, 7);
  c.carveEllipse(19, 46, 12, 10, 7, 0.14, 5);     // West Assay & Winch Chamber
  // East Argentite Silver Pocket (connected off central haulage hall at z=52)
  c.carveCorridor([[49, 52], [66, 52], [72, 46]], 4.0, 5, 0.12, 7);
  c.carveEllipse(71, 44, 12, 10, 7, 0.16, 5);     // East Argentite Excavation Pocket
  // Subterranean Flooded Sump crossing at z=34
  c.carveEllipse(45, 34, 15, 8, 7, 0.14, 5);
  c.carveWaterStrip([[33, 34], [57, 34]], 2.1);
  // Dry bank abutments for North-South Stone Bridge at (45, 34)
  c.carveRect(43, 37, 47, 40, 5);
  c.carveRect(43, 28, 47, 31, 7);
  // Roman Colonnade Hall & North Deep Silver Sanctum
  c.carveEllipse(45, 22, 16, 10, 7, 0.12, 5);     // Roman Colonnade Excavation Hall
  c.carveCorridor([[45, 16], [45, 11]], 5.0, 7, 0.08, 5);
  c.carveEllipse(45, 11, 13, 8, 7, 0.12, 5);      // North Deep Silver Hearth Sanctum
  c.finalizeVoidShell();

  // Exit Portal at South Adit (45, 83) facing North (yaw = Math.PI)
  c.add('terrain_mine_entrance', 45, 83.2, Math.PI, 1.22, 'Roman Mine Adit (Dungeon Exit)');

  // === 100% PORT-SNAPPED CONTINUOUS MAIN HAULAGE RAILWAY (Heading North, theta = Math.PI) ===
  // Starts cleanly at the adit threshold (45, 81.88) -> 4 straight rails -> Switch #1 (NW Assay Spur + Straight North)
  const p0 = [45, 81.88];
  const p1 = c.addRailChain(p0[0], p0[1], Math.PI, 4, 'Main Haulage Rail');
  const sw1 = c.addRailSwitch(p1[0], p1[1], Math.PI, 'Assay Drift Switch');
  // NW Spur off Switch #1 into the West Assay & Winch Drift (4 connected rails + parked ore cart)
  const sw1DiagEnd = c.addRailChain(sw1.diag[0], sw1.diag[1], sw1.spurYaw, 4, 'Assay Spur Rail');
  c.add('terrain_mine_cart_crystals', sw1DiagEnd[0] - Math.sin(sw1.spurYaw) * 1.46, sw1DiagEnd[1] - Math.cos(sw1.spurYaw) * 1.46, sw1.spurYaw - Math.PI / 2, 0.94, 'Assay Sample Mine Cart', FLOOR_H + 0.14);
  // Straight North Mainline continues from Switch #1 -> 6 connected rails straight to the Sump Bridgehead!
  c.addRailChain(sw1.straight[0], sw1.straight[1], Math.PI, 6, 'Deep Haulage Rail');

  // === 100% PORT-SNAPPED EAST ARGENTITE DRIFT RAILWAY (Heading East, theta = Math.PI/2) ===
  const eStart = [52.2, 52.0];
  c.add('prop_mine_timber_support', 54.0, 52.0, Math.PI / 2, 1.12);
  const eMid = c.addRailChain(eStart[0], eStart[1], Math.PI / 2, 3, 'East Drift Rail');
  const sw2 = c.addRailSwitch(eMid[0], eMid[1], Math.PI / 2, 'Argentite Pocket Switch');
  const sw2DiagEnd = c.addRailChain(sw2.diag[0], sw2.diag[1], sw2.spurYaw, 2, 'Silver Vein Spur');
  c.add('terrain_mine_cart_crystals', sw2DiagEnd[0] - Math.sin(sw2.spurYaw) * 1.46, sw2DiagEnd[1] - Math.cos(sw2.spurYaw) * 1.46, sw2.spurYaw - Math.PI / 2, 0.94, 'Loaded Silver Cart', FLOOR_H + 0.14);
  c.addRailChain(sw2.straight[0], sw2.straight[1], Math.PI / 2, 1, 'Chute Spur Rail');

  // Spaced timber supports along haulage gallery (never overlapping tracks, wide open clearance!)
  c.add('prop_mine_timber_support', 45, 74, 0, 1.15);
  c.add('prop_mine_timber_support', 45, 58, 0, 1.15);
  c.add('prop_mine_timber_support', 45, 44, 0, 1.15);

  // West Assay & Winch Chamber focal props
  c.add('kit_quarry_winch_crane', 15, 45, 1.2, 1.0, 'Subterranean Roman Winch');
  c.add('prop_crates_barrels_cluster', 21, 51, 0.3, 1.0);
  c.add('terrain_loot_chest', 14, 50, 0.8, 1.0, 'Roman Assay Strongbox');

  // East Argentite Excavation Pocket: ONLY 3 deliberate silver ore veins in the entire 90×90 mine (zero crystal wallpaper!)
  c.add('prop_mine_ore_vein', 74, 41, -1.1, 1.08, 'Deep Argentite Silver Vein');
  c.add('prop_mine_ore_vein', 76, 46, -1.6, 1.04, 'Exposed Galena Ore Seam');
  c.add('prop_mine_ore_vein', 72, 50, 2.4, 1.0, 'Roman Pick-Scarred Vein');
  c.add('kit_mine_scaffolding_chute', 69, 54, Math.PI, 1.0, 'Underground Ore Chute');

  // Flooded Sump Bridge (North-South across East-West sump water)
  c.addBridge(45, 34, Math.PI / 2, 1.35, 'Roman Sump Stone Bridge');
  // Roman Colonnade Hall (spaced grand pillars flanking wide arena)
  c.add('dng_mine_roman_colonnade', 37, 22, Math.PI / 2, 0.96, 'West Roman Arcade');
  c.add('dng_mine_roman_colonnade', 53, 22, -Math.PI / 2, 0.96, 'East Roman Arcade');
  c.add('prop_crypt_pillar_brazier', 41, 27, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 49, 27, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 41, 15, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 49, 15, 0, 0.95);

  // Warm mine torches + cool cyan pocket/sanctum accents
  c.addLight(0xffa43b, 45, 3.2, 76, 16, 18, true);
  c.addLight(0xff9c38, 45, 3.2, 60, 16, 18, true);
  c.addLight(0xffb454, 20, 3.2, 46, 16, 18, true);
  c.addLight(0x38bdf8, 72, 3.0, 44, 18, 18, false);
  c.addLight(0x22d3ee, 45, 2.8, 34, 16, 18, false);
  c.addLight(0xffa43b, 45, 3.4, 22, 18, 20, true);

  // Hearth-Stone #5 Sanctum (North)
  c.addHearthSanctum(45, 9, 5, 'Hearth-Stone #5 (Deep Silver Sanctum)');
  c.add('terrain_loot_chest', 51, 10, -1.2, 1.0, 'Roman Paymaster Chest');

  // Classic dungeon_mines pickups preserved & placed cleanly in the new chambers
  c.addPickup({ id: 'pk_book_07', kind: 'book', x: 22, z: 42, yaw: 0.4, fixture: 'study_table', label: "Miner's Assay Table", bookId: 'book_07_miner_confession' });
  c.addPickup({ id: 'pk_ore_cavern', kind: 'ore', x: 70, z: 43, label: 'Pure Argentite Vein', itemId: 'mat_roman_silver_ore', qty: 2 });

  // Enemies & cave critters (includes Catacomb Ghouls for E2E & gameplay!)
  c.add('enemy_skeletal_miner', 45, 58, 0.0, 1.0, 'Risen Roman Miner');
  c.add('enemy_crypt_ghoul', 24, 48, 0.5, 1.0, 'Assay Drift Ghoul');
  c.add('enemy_skeletal_miner', 66, 46, -0.7, 1.0, 'Argentite Pickman');
  c.add('enemy_crypt_ghoul', 42, 24, 0.3, 1.0, 'Colonnade Catacomb Ghoul');
  c.add('enemy_crypt_ghoul', 48, 23, -0.4, 1.0, 'Sump-Stalking Ghoul');
  c.add('enemy_skeletal_miner', 43, 12, 0.2, 1.02, 'Centurion Mine-Overseer');
  c.add('enemy_coven_acolyte', 48, 12, -0.3, 1.0, 'Deep-Vein Coven Overseer');
  c.add('enemy_plague_rat', 42, 46, 0.4, 1.0, 'Blighted Mine Rat');
  c.add('enemy_giant_spider', 64, 52, -0.5, 1.0, 'Silver-Vein Web-Spinner');
  c.add('animal_town_rat', 48, 64, -0.3, 1.0, 'Mine Tunnel Rat');
  c.add('animal_wood_spider', 32, 54, 0.6, 1.0, 'Timber Drift Spider');

  // Sparse natural slate/rock rim outcrops (ZERO glowing crystal wall spam!)
  c.addRimProps(['rock_jagged_slate_ridge', 'rock_split_cleft_boulder', 'rock_scree_talus_pile'], 11, 0.52, [0.95, 1.25], 55);
  return {
    zone: c.buildZone(),
    spawnX: 45, spawnZ: 79,
    region: {
      id: 'dungeon_mines', zone: 'dungeon_mines', badge: 'Hearth #5 • 90×90', accent: '#64748b',
      name: 'Roman Silver Mines Cavern', chunks: 'Subterranean Cavern V', spawnX: 45, spawnZ: 79,
      cam: { x: 45, y: 1.0, z: 77, dist: 24, yaw: 0.32, pitch: 0.52 },
      summary: 'Expansive multi-gallery Roman silver mine with packed earthen haulage ways, continuous port-snapped minecart rails, sparse argentite pockets, flooded sump bridge, and Hearth-Stone #5.',
      clues: 'Follow the Roman haulage rails north across the flooded sump to reach the Deep Silver Sanctum.',
    },
  };
}

// =========================================================================
// 6. UNDERCROFT OF SAINTE-CROIX (Hearth-Stone #6 — Sunken Abbey)
// =========================================================================
function buildAbbeyCrypt() {
  const c = createCanvas('dungeon_abbey_crypt', 'Undercroft of Sainte-Croix', 606, -2.0);
  // Cruciform Gothic vaulted stone abbey crypt (tt=6 flagstone) + East Earthen Collapse Breach (tt=5/7)
  c.carveRect(36, 70, 54, 83, 6, 2);              // South Narthex Entry
  c.carveRect(40, 48, 50, 72, 6, 0);              // Pillared Nave
  c.carveRect(34, 34, 56, 51, 6, 2);              // Choir Crossing
  // West Ossuary Transept (flagstone vaulted reliquary)
  c.carveRect(12, 37, 36, 49, 6, 2);
  c.carveRect(10, 22, 28, 40, 6, 2);              // West Martyr Chapel
  // East Collapsed Earthen Breach (natural dirt & slate cave-in contrasting the Gothic stone!)
  c.carveCorridor([[55, 43], [66, 43], [72, 34]], 4.0, 5, 0.16, 7);
  c.carveEllipse(72, 30, 12, 10, 7, 0.18, 5);     // Collapsed Subterranean Breach
  // Upper Cloister North Corridor -> Rose-Window Reliquary Apse
  c.carveRect(40, 20, 50, 36, 6, 0);
  c.carveRect(32, 8, 58, 23, 6, 3);               // North Rose-Window Reliquary Sanctum
  c.finalizeVoidShell();

  // Exit Gate behind South spawn (45, 79)
  c.add('dng_crypt_south_gate_wall', 45, 83, Math.PI, 1.04, 'Abbey Undercroft Stairs (Dungeon Exit)');
  // Chained Gothic pillars spaced cleanly down the nave & crossing (wide 6-tile center aisle)
  for (const [px, pz] of [[42, 65], [48, 65], [42, 55], [48, 55], [38, 46], [52, 46], [38, 38], [52, 38]]) {
    c.add('dng_crypt_chained_pillar', px, pz, 0, 0.96);
  }
  // West Ossuary Sarcophagi & Wall Alcoves
  c.add('terrain_abbey_graves', 17, 32, 0.0, 1.0, 'Martyr Reliquary Sarcophagus');
  c.add('prop_crypt_wall_alcove', 19, 26, 0, 1.0);
  c.add('terrain_loot_chest', 15, 28, 0.6, 1.0, 'Sainte-Croix Martyr Strongbox');
  // East Breach Rubble
  c.add('prop_dungeon_rubble_bones', 74, 28, 0.5, 1.05, 'Collapsed Masonry & Bones');
  // North Rose-Window Apse
  c.add('dng_crypt_rose_apse', 45, 8.2, 0, 1.05, 'Sunken Rose-Window Apse');
  c.add('prop_crypt_pillar_brazier', 39, 18, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 51, 18, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 41, 72, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 49, 72, 0, 0.95);

  c.addLight(0xffad42, 45, 3.4, 75, 16, 18, true);
  c.addLight(0xff9e36, 45, 3.4, 58, 16, 18, true);
  c.addLight(0xffad42, 45, 3.6, 43, 18, 20, true);
  c.addLight(0xf59e0b, 19, 3.2, 33, 15, 18, true);
  c.addLight(0x38bdf8, 72, 3.0, 30, 14, 16, false);

  // Hearth-Stone #6 Sanctum (North)
  c.addHearthSanctum(45, 13, 6, 'Hearth-Stone #6 (Reliquary Sanctum)', true);
  c.add('terrain_loot_chest', 52, 13, -1.2, 1.0, 'Abbot Reliquary Chest');

  // Pickups
  c.addPickup({ id: 'pk_abbey_reliquary', kind: 'loot', x: 22, z: 29, yaw: 0, fixture: 'shrine_cabinet', label: 'Sainte-Croix Reliquary Cabinet', gold: 46, itemId: 'con_elixir_saint', qty: 1, clueText: 'The monks walled Hearth-Stone #6 inside the rose-window apse when the Abbey began to sink.' });
  c.addPickup({ id: 'pk_abbey_breach_clue', kind: 'inspect', x: 70, z: 32, label: 'Collapsed Choir Wall', inspectText: 'Fresh claw marks and stone dust trail from the breach toward the central nave.', clueText: 'The Awakened Stone Gargoyle nests directly before Hearth-Stone #6 in the northern apse.' });

  // Enemies & critters
  c.add('enemy_abbey_penitent', 45, 60, 0.0, 1.0, 'Undercroft Penitent');
  c.add('enemy_abbey_penitent', 22, 36, 0.5, 1.0, 'Ossuary Warden');
  c.add('enemy_crypt_ghoul', 71, 31, -0.5, 1.0, 'Breach Catacomb Ghoul');
  c.add('enemy_giant_spider', 68, 36, -0.3, 1.0, 'Rubble Web-Spinner');
  c.add('enemy_stone_gargoyle', 45, 18, 0.0, 1.14, 'Awakened Abbey Gargoyle');
  c.add('enemy_abbey_penitent', 41, 16, 0.4, 1.02, 'Reliquary Knight');
  c.add('enemy_abbey_penitent', 49, 16, -0.4, 1.0, 'Apse Penitent');
  c.add('animal_town_rat', 42, 42, 0.4, 1.0, 'Crypt Rat');

  // Axis-aligned Gothic gallery walls framing the north sanctuary & nave cleanly (no awkward diagonal wall slabs!)
  c.add('dng_crypt_wall_gallery', 38, 8.2, 0, 0.96);
  c.add('dng_crypt_wall_gallery', 52, 8.2, 0, 0.96);
  c.add('prop_crypt_wall_alcove', 32.5, 15, Math.PI / 2, 0.98);
  c.add('prop_crypt_wall_alcove', 57.5, 15, -Math.PI / 2, 0.98);
  c.addRimProps(['rock_jagged_slate_ridge', 'rock_scree_talus_pile'], 12, 0.40, [0.85, 1.1], 66);
  return {
    zone: c.buildZone(),
    spawnX: 45, spawnZ: 79,
    region: {
      id: 'dungeon_abbey_crypt', zone: 'dungeon_abbey_crypt', badge: 'Hearth #6 • 90×90', accent: '#a855f7',
      name: 'Undercroft of Sainte-Croix', chunks: 'Subterranean Crypt VI', spawnX: 45, spawnZ: 79,
      cam: { x: 45, y: 1.0, z: 77, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Vaulted cruciform Gothic undercroft with chained pillar naves, martyr ossuaries, an earthen collapse breach, and the Awakened Gargoyle guarding Hearth-Stone #6.',
      clues: 'Advance north through the choir crossing to the Rose-Window Apse to reclaim Hearth-Stone #6.',
    },
  };
}

// =========================================================================
// 7. BLACK HEARTH BASTION VAULTS (Hearth-Stone #7 — Watchtower Ridge)
// =========================================================================
function buildWatchtowerVault() {
  const c = createCanvas('dungeon_watchtower_vault', 'Black Hearth Bastion Vaults', 707, -2.0);
  // South Bastion Gate -> Outer Garrison Hall -> West Alchemical Ember Lab & East Warlock Ward Hall -> Chasm Causeway -> North Beacon Vault (Master Corvin)
  c.carveRect(36, 70, 54, 83, 6, 2);              // South Bastion Entry
  c.carveRect(40, 57, 50, 72, 7, 0);              // Outer Garrison Corridor
  c.carveRect(34, 45, 56, 59, 6, 2);              // Garrison Crossroads
  // West Alchemical Ember Lab
  c.carveRect(12, 47, 36, 57, 7, 0);
  c.carveRect(10, 31, 27, 50, 6, 2);
  // East Warlock Ward Hall
  c.carveRect(54, 47, 78, 57, 7, 0);
  c.carveRect(63, 31, 80, 50, 6, 2);
  // Twin flanking loops converging on the Abyssal Ritual Causeway
  c.carveRect(18, 28, 44, 36, 7, 0);
  c.carveRect(46, 28, 72, 36, 7, 0);
  c.carveRect(41, 19, 49, 36, 6, 0);              // Narrow Elevated Ritual Causeway
  c.carveRect(31, 7, 59, 22, 6, 3);               // North Beacon Convergence Vault
  c.finalizeVoidShell();

  // Exit Gate behind South spawn (45, 79)
  c.add('dng_crypt_south_gate_wall', 45, 83, Math.PI, 1.04, 'Watchtower Vault Gate (Dungeon Exit)');
  c.add('prop_crypt_pillar_brazier', 41, 71, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 49, 71, 0, 0.95);
  c.add('prop_crates_barrels_cluster', 39, 55, 0.2, 1.0);
  c.add('terrain_loot_chest', 15, 37, 0.6, 1.0, 'Alchemist Reserve Strongbox');
  c.add('kit_standing_stone_ring', 71, 42, 0.2, 1.0, 'Coven Warding Circle');
  // Dramatic braziers lining the Ritual Causeway
  for (const bz of [32, 26, 20]) {
    c.add('prop_crypt_pillar_brazier', 42, bz, 0, 0.92);
    c.add('prop_crypt_pillar_brazier', 48, bz, 0, 0.92);
  }
  c.add('dng_crypt_chained_pillar', 36, 16, 0, 0.98);
  c.add('dng_crypt_chained_pillar', 54, 16, 0, 0.98);

  c.addLight(0xff7a2e, 45, 3.4, 75, 16, 18, true);
  c.addLight(0xff6b2b, 45, 3.4, 52, 18, 20, true);
  c.addLight(0xf59e0b, 19, 3.2, 42, 16, 18, true);
  c.addLight(0xc048ff, 71, 3.2, 42, 18, 20, false);
  c.addLight(0xff5e1a, 45, 3.4, 26, 18, 20, true);

  // Hearth-Stone #7 Sanctum (North) + Master Corvin (triggers dlg_corvin_watchtower!)
  c.addHearthSanctum(45, 11, 7, 'Hearth-Stone #7 (Black Hearth Beacon)', true);
  c.add('terrain_loot_chest', 53, 11, -1.2, 1.0, 'Bastion Sentinel Strongbox');

  // Pickups
  c.addPickup({ id: 'pk_vault_alchemy', kind: 'loot', x: 20, z: 38, yaw: 0.3, fixture: 'alchemy_table', label: 'Corvin Ember Alembic', gold: 52, itemId: 'mat_black_hearth_ember', qty: 1, clueText: 'Master Corvin distilled the seventh beacon flame below Watchtower Ridge to wake the Hollow Shepherd.' });
  c.addPickup({ id: 'pk_vault_ward', kind: 'inspect', x: 71, z: 38, label: 'Black Hearth Ward Stone', inspectText: 'Charred sigils resonate with six distant ley-lines converging on Château de Montaillou.', clueText: 'Cleansing Hearth-Stone #7 will shatter the final dry-stone seal behind Château de Montaillou.' });

  // Enemies & critters
  c.add('enemy_brigand_archer', 42, 54, 0.2, 1.0, 'Vault Crossbow Sentry');
  c.add('enemy_brigand_archer', 48, 54, -0.2, 1.0, 'Garrison Marksman');
  c.add('enemy_coven_acolyte', 20, 44, 0.4, 1.0, 'Ember Alchemist Acolyte');
  c.add('enemy_coven_acolyte', 70, 44, -0.5, 1.0, 'Ward Hall Ritualist');
  c.add('enemy_coven_warlock', 45, 16, 0.0, 1.1, 'Master Corvin (Black Hearth Warlock)');
  c.add('enemy_coven_acolyte', 40, 15, 0.4, 1.0, 'Beacon Chanter Acolyte');
  c.add('enemy_coven_acolyte', 50, 15, -0.4, 1.0, 'Black Hearth Zealot');
  c.add('animal_town_rat', 46, 62, 0.3, 1.0, 'Bastion Cellar Rat');

  c.add('dng_crypt_wall_gallery', 38, 7.2, 0, 0.98);
  c.add('dng_crypt_wall_gallery', 52, 7.2, 0, 0.98);
  c.add('prop_crypt_wall_alcove', 31.5, 14, Math.PI / 2, 0.98);
  c.add('prop_crypt_wall_alcove', 58.5, 14, -Math.PI / 2, 0.98);
  c.addRimProps(['rock_jagged_slate_ridge', 'rock_limestone_spire_crag'], 12, 0.40, [0.9, 1.15], 77);
  return {
    zone: c.buildZone(),
    spawnX: 45, spawnZ: 79,
    region: {
      id: 'dungeon_watchtower_vault', zone: 'dungeon_watchtower_vault', badge: 'Hearth #7 • 90×90', accent: '#f97316',
      name: 'Black Hearth Bastion Vaults', chunks: 'Subterranean Vault VII', spawnX: 45, spawnZ: 79,
      cam: { x: 45, y: 1.0, z: 77, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Deep mountain-fortress ritual vaults carved beneath Watchtower Ridge: ember alchemy labs, warded covens, and Master Corvin defending Hearth-Stone #7.',
      clues: 'Confront Master Corvin across the ritual causeway to cleanse the seventh and final Hearth-Stone.',
    },
  };
}

// =========================================================================
// 8. MONTAILLOU SUNKEN CATACOMBS (Convergence Obelisk #99 — Final Climax)
// =========================================================================
function buildMontaillouCrypt() {
  const c = createCanvas('dungeon_crypt', 'Montaillou Sunken Catacombs', 808, -2.0);
  // Monumental ~10× expanded Seven-Hearth Catacombs:
  // South Fortress Gate -> Grand Vestibule -> Twin West & East Penitent Cloister Loops
  // -> Hall of the Seven Hearths (Crypt Braziers + Father Bernard's Lectern) -> Ritual Causeway -> Rose-Window Convergence Apse (#99 + Hollow Shepherd)
  c.carveRect(37, 72, 53, 82, 6, 2);              // South Portcullis Vestibule
  c.carveRect(41, 56, 49, 73, 6, 0);              // Lower Nave
  // West & East Penitent Cloister Wings looping around central masonry massifs
  c.carveRect(16, 54, 42, 62, 6, 1);
  c.carveRect(16, 36, 24, 62, 6, 1);
  c.carveRect(16, 36, 42, 44, 6, 1);
  c.carveRect(48, 54, 74, 62, 6, 1);
  c.carveRect(66, 36, 74, 62, 6, 1);
  c.carveRect(48, 36, 74, 44, 6, 1);
  // Central Hall of the Seven Hearths
  c.carveRect(35, 34, 55, 48, 6, 2);
  // Grand Ritual Causeway -> North Rose-Window Convergence Apse
  c.carveRect(41, 20, 49, 35, 6, 0);
  c.carveRect(32, 6, 58, 22, 6, 3);               // Grand Convergence Apse
  c.finalizeVoidShell();

  // South Fortress Gate behind spawn (45, 79)
  c.add('dng_crypt_south_gate_wall', 45, 83, Math.PI, 1.06, 'Château Crypt Portcullis Gate (Dungeon Exit)');

  // Spaced Gothic columns & reliquary accents
  for (const [px, pz] of [[41, 66], [49, 66], [38, 45], [52, 45], [38, 37], [52, 37], [36, 17], [54, 17]]) {
    c.add('dng_crypt_chained_pillar', px, pz, 0, 0.98);
  }
  c.add('terrain_abbey_graves', 20, 48, Math.PI / 2, 1.0, 'West Cloister Sarcophagus');
  c.add('terrain_abbey_graves', 70, 48, -Math.PI / 2, 1.0, 'East Cloister Sarcophagus');
  c.add('terrain_loot_chest', 19, 40, 0.7, 1.0, 'Penitent Cloister Coffer');
  c.add('dng_crypt_rose_apse', 45, 6.4, 0, 1.08, 'Gothic Stained-Glass Rose-Window Apse');
  c.add('prop_crypt_pillar_brazier', 41, 29, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 49, 29, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 41, 22, 0, 0.95);
  c.add('prop_crypt_pillar_brazier', 49, 22, 0, 0.95);

  c.addLight(0xffad42, 45, 3.6, 75, 18, 20, true);
  c.addLight(0xff9e36, 20, 3.4, 48, 16, 18, true);
  c.addLight(0xff9e36, 70, 3.4, 48, 16, 18, true);
  c.addLight(0xff5e1a, 45, 3.2, 41, 24, 22, true);
  c.addLight(0xff9e36, 45, 3.4, 26, 18, 20, true);

  // Convergence Obelisk #99 Sanctum (North Apse)
  c.addHearthSanctum(45, 11, 99, 'Convergence Obelisk #99 (Seven-Hearth Seal)', true);
  c.add('terrain_loot_chest', 54, 11, -1.2, 1.0, 'Cathar Reliquary Chest');

  // Classic dungeon_crypt pickups preserved in the Hall of the Seven Hearths!
  c.addPickup({ id: 'pk_book_14', kind: 'book', x: 45, z: 41, yaw: 0, fixture: 'lectern', label: "Father Bernard's Lectern", bookId: 'book_14_bernards_confession' });
  c.addPickup({ id: 'pk_crypt_brazier_w', kind: 'brazier', x: 41, z: 41, label: 'Ancient Crypt Hearth Brazier' });
  c.addPickup({ id: 'pk_crypt_brazier_e', kind: 'brazier', x: 49, z: 41, label: 'Ancient Crypt Hearth Brazier' });

  // Enemies & final boss encounter (Hollow Shepherd triggers dlg_hollow_shepherd!)
  c.add('enemy_crypt_ghoul', 20, 54, 0.4, 1.0, 'West Wing Catacomb Ghoul');
  c.add('enemy_abbey_penitent', 70, 54, -0.4, 1.0, 'East Wing Crypt Warden');
  c.add('enemy_plague_rat', 20, 44, 0.5, 1.0, 'Plague Crypt Rat');
  c.add('enemy_giant_spider', 70, 42, -0.5, 1.0, 'Sunken Crypt Web-Spinner');
  c.add('enemy_abbey_penitent', 45, 46, 0.0, 1.04, 'Hall of Hearths Guardian');
  c.add('enemy_wicker_fiend', 45, 15, 0.0, 1.12, 'The Hollow Shepherd (Final Boss)');
  c.add('enemy_coven_warlock', 40, 14, 0.4, 1.04, 'Conclave High Warlock');
  c.add('enemy_coven_acolyte', 50, 14, -0.4, 1.0, 'Convergence Acolyte');
  c.add('animal_town_rat', 42, 62, 0.3, 1.0, 'Catacomb Rat');
  c.add('animal_wood_spider', 48, 60, -0.6, 1.0, 'Crypt Web Spider');
  c.add('dng_crypt_wall_gallery', 37.5, 6.4, 0, 0.98);
  c.add('dng_crypt_wall_gallery', 52.5, 6.4, 0, 0.98);
  c.add('prop_crypt_wall_alcove', 32.5, 14, Math.PI / 2, 0.98);
  c.add('prop_crypt_wall_alcove', 57.5, 14, -Math.PI / 2, 0.98);
  c.add('prop_crypt_wall_alcove', 35.5, 41, Math.PI / 2, 0.98);
  c.add('prop_crypt_wall_alcove', 54.5, 41, -Math.PI / 2, 0.98);

  return {
    zone: c.buildZone(),
    spawnX: 45, spawnZ: 79,
    region: {
      id: 'dungeon_crypt', zone: 'dungeon_crypt', badge: 'Climax • 90×90', accent: '#dc2626',
      name: 'Montaillou Sunken Catacombs', chunks: 'Subterranean Climax VIII', spawnX: 45, spawnZ: 79,
      cam: { x: 45, y: 1.0, z: 77, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Monumental vaulted catacombs beneath Château de Montaillou: twin penitent cloister wings, Hall of the Seven Hearths, Father Bernard’s Lectern, and The Hollow Shepherd climax.',
      clues: 'Defeat The Hollow Shepherd before the Rose-Window Apse to rekindle the Seven Hearths.',
    },
  };
}

export function buildAllDungeons(getZonePhysics) {
  const builders = [
    buildPassCavern,
    buildCrossroadsHideout,
    buildMillCellars,
    buildRiverGrotto,
    buildSilverMinesDungeon,
    buildAbbeyCrypt,
    buildWatchtowerVault,
    buildMontaillouCrypt,
  ];
  const zones = {};
  const regions = [];
  const stats = [];
  for (const fn of builders) {
    const built = fn();
    const audit = auditAndCleanDungeon(built.zone, built.spawnX, built.spawnZ, getZonePhysics);
    zones[built.zone.id] = built.zone;
    regions.push(built.region);
    stats.push(`${built.zone.id}(walk=${audit.walkable},inst=${audit.instances},pk=${audit.pickups})`);
  }
  return { zones, regions, stats };
}
