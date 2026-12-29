/**
 * Montaillou — Expansive Multi-Wing 168×168 Subterranean Dungeon Builder
 * ----------------------------------------------------------------------
 * Builds all 8 expansive 168×168 Hearth & Convergence dungeons (~3.5× the old 90×90 area,
 * 5,800–8,400 walkable tiles, 11–15 named wings/halls/grottos/terraces/chasms/bridges,
 * 250–390 thoughtfully layered scenery instances, 8–12 interactive fixtures/pickups,
 * 0 brick tiles in natural caves, 100% port-snapped minecart rails without wall-crystal spam,
 * and every Hearth-Stone #1..#7 + Convergence Obelisk #99 housed in its own monumental Sanctum).
 */

const W = 168;
const D = 168;
const FLOOR_H = 0.4;
const WALL_H = 3.6;
const VOID_H = -4.2;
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
  const laneMask = new Uint8Array(W * D); // 1 = protected walking lane / focal clearance
  const instances = [];
  const pickups = [];
  const lightAnchors = [];
  const mineRailPorts = [];

  const inBounds = (x, z) => x >= 6 && x <= W - 7 && z >= 6 && z <= D - 7;
  const floorH = (x, z) => {
    const ix = Math.max(0, Math.min(W - 1, Math.round(x))), iz = Math.max(0, Math.min(D - 1, Math.round(z)));
    const h = height[iz * W + ix];
    return carved[iz * W + ix] === 1 ? h : FLOOR_H;
  };

  function setFloor(x, z, tt, h = FLOOR_H) {
    if (!inBounds(x, z)) return;
    const i = z * W + x;
    height[i] = h;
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

  function markClearDisc(cx, cz, r) {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const z0 = Math.max(0, Math.floor(cz - r)), z1 = Math.min(D - 1, Math.ceil(cz + r));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if ((x - cx) ** 2 + (z - cz) ** 2 <= r * r) laneMask[z * W + x] = 1;
      }
    }
  }

  function markLane(pts, halfW = 2.6) {
    for (let s = 0; s < pts.length - 1; s++) {
      const [x0, z0] = pts[s], [x1, z1] = pts[s + 1];
      const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 1.5));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        markClearDisc(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, halfW);
      }
    }
  }

  function carveEllipse(cx, cz, rx, rz, tt, organic = 0.16, altTt = tt, elev = FLOOR_H) {
    const x0 = Math.max(6, Math.floor(cx - rx - 3)), x1 = Math.min(W - 7, Math.ceil(cx + rx + 3));
    const z0 = Math.max(6, Math.floor(cz - rz - 3)), z1 = Math.min(D - 7, Math.ceil(cz + rz + 3));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dz = (z - cz) / rz;
        const n = organic > 0 ? (smoothNoise(x * 0.13, z * 0.13, seed) - 0.5) * 2 * organic : 0;
        const d2 = dx * dx + dz * dz;
        if (d2 <= (1 + n) * (1 + n)) {
          const edgeBlend = altTt !== tt && d2 > 0.62 && smoothNoise(x * 0.22, z * 0.22, seed + 19) > 0.42;
          setFloor(x, z, edgeBlend ? altTt : tt, elev);
        }
      }
    }
  }

  function carveRect(x0, z0, x1, z1, tt, chamfer = 0, altTt = tt, elev = FLOOR_H) {
    const ax = Math.max(6, Math.round(Math.min(x0, x1))), bx = Math.min(W - 7, Math.round(Math.max(x0, x1)));
    const az = Math.max(6, Math.round(Math.min(z0, z1))), bz = Math.min(D - 7, Math.round(Math.max(z0, z1)));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (chamfer > 0) {
          const cx = Math.min(x - ax, bx - x), cz = Math.min(z - az, bz - z);
          if (cx + cz < chamfer) continue;
        }
        const isEdge = altTt !== tt && (x === ax || x === bx || z === az || z === bz);
        setFloor(x, z, isEdge ? altTt : tt, elev);
      }
    }
  }

  function carveCorridor(pts, halfW, tt, organic = 0.14, borderTt = tt, elev = FLOOR_H) {
    markLane(pts, Math.max(2.2, halfW * 0.55));
    for (let s = 0; s < pts.length - 1; s++) {
      const [x0, z0] = pts[s], [x1, z1] = pts[s + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(2, Math.ceil(len * 2));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
        const r = halfW + (organic > 0 ? (smoothNoise(px * 0.15, pz * 0.15, seed + 31) - 0.5) * 2 * organic * halfW : 0);
        const minX = Math.max(6, Math.floor(px - r - 1)), maxX = Math.min(W - 7, Math.ceil(px + r + 1));
        const minZ = Math.max(6, Math.floor(pz - r - 1)), maxZ = Math.min(D - 7, Math.ceil(pz + r + 1));
        for (let z = minZ; z <= maxZ; z++) {
          for (let x = minX; x <= maxX; x++) {
            const d = Math.hypot(x - px, z - pz);
            if (d <= r) setFloor(x, z, d > r - 1.2 && borderTt !== tt ? borderTt : tt, elev);
          }
        }
      }
    }
  }

  // Smooth walkable elevation ramp (<= 0.16m per tile so always smoothly traversable!)
  function carveRamp(x0, z0, x1, z1, halfW, h0, h1, tt, borderTt = tt) {
    markLane([[x0, z0], [x1, z1]], Math.max(2.3, halfW * 0.65));
    const dx = x1 - x0, dz = z1 - z0, len2 = dx * dx + dz * dz || 1;
    const minX = Math.max(6, Math.floor(Math.min(x0, x1) - halfW - 1));
    const maxX = Math.min(W - 7, Math.ceil(Math.max(x0, x1) + halfW + 1));
    const minZ = Math.max(6, Math.floor(Math.min(z0, z1) - halfW - 1));
    const maxZ = Math.min(D - 7, Math.ceil(Math.max(z0, z1) + halfW + 1));
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const u = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / len2));
        const px = x0 + dx * u, pz = z0 + dz * u, d = Math.hypot(x - px, z - pz);
        if (d <= halfW) {
          const h = +(h0 + (h1 - h0) * (u * u * (3 - 2 * u))).toFixed(2);
          setFloor(x, z, d > halfW - 1.0 && borderTt !== tt ? borderTt : tt, h);
        }
      }
    }
  }

  function paintDisc(cx, cz, r, tt, onlyFloor = true) {
    const x0 = Math.max(6, Math.floor(cx - r)), x1 = Math.min(W - 7, Math.ceil(cx + r));
    const z0 = Math.max(6, Math.floor(cz - r)), z1 = Math.min(D - 7, Math.ceil(cz + r));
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
    const x0 = Math.max(6, Math.floor(cx - rx - 2)), x1 = Math.min(W - 7, Math.ceil(cx + rx + 2));
    const z0 = Math.max(6, Math.floor(cz - rz - 2)), z1 = Math.min(D - 7, Math.ceil(cz + rz + 2));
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
          const x = i % W, z = (i / W) | 0;
          const rimDrop = dist[i] === 4 ? -0.35 : 0;
          height[i] = +(WALL_H + rimDrop + (smoothNoise(x * 0.24, z * 0.24, seed + 5) - 0.5) * 0.62).toFixed(2);
          tileType[i] = 12;
        }
      }
    }
  }

  function add(asset, x, z, yaw = 0, scale = 1, label = undefined, y = undefined) {
    const py = y !== undefined ? y : floorH(x, z);
    if (asset === 'terrain_loot_chest' || (label && label.toLowerCase().includes('exit'))) markClearDisc(x, z, 3.4);
    const inst = { asset, x: +x.toFixed(3), y: +py.toFixed(3), z: +z.toFixed(3), yaw: +yaw.toFixed(3), scale: +scale.toFixed(3), region: id };
    if (label) inst.label = label;
    instances.push(inst);
    return inst;
  }

  function addPickup(def) {
    markClearDisc(def.x, def.z, 2.5);
    pickups.push({ zone: id, region: id, ...def });
  }

  function addLight(hex, x, y, z, intensity = 16, dist = 18, flicker = true) {
    lightAnchors.push({ hex, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), intensity, dist, flicker });
  }

  // Stone arch bridge (yaw=0 spans East-West along X; yaw=PI/2 spans North-South along Z)
  function addBridge(cx, cz, yaw, scale = 1.35, label = 'Subterranean Stone Bridge', bankH = FLOOR_H) {
    markClearDisc(cx, cz, 4.2);
    return add('terrain_stone_bridge', cx, cz, yaw, scale, label, bankH - 0.272 * scale);
  }

  // Heavy oak chasm/sump catwalk (5.2m span along local X; yaw=0 spans E-W, yaw=PI/2 spans N-S)
  function addCatwalk(cx, cz, yaw, scale = 1.08, label = 'Subterranean Timber Catwalk', bankH = FLOOR_H) {
    markClearDisc(cx, cz, 3.8);
    return add('dng_prop_wooden_catwalk', cx, cz, yaw, scale, label, bankH - 0.24 * scale);
  }

  // Lived-in subterranean expedition/smuggler/miner campfire vignette
  function addCampVignette(cx, cz, yaw = 0, { tent = true, crates = true, light = true, label = 'Subterranean Watchfire' } = {}) {
    const h = floorH(cx, cz);
    add('prop_campfire_traveler', cx, cz, yaw, 0.98, label, h);
    if (tent) {
      const [tx, tz] = localToWorld(cx, cz, yaw, -3.4, -2.0);
      if (carved[Math.round(tz) * W + Math.round(tx)] === 1) add('terrain_camp_tent', tx, tz, yaw + 0.55, 0.96, 'Expedition Canvas Tent');
    }
    if (crates) {
      const [bx, bz] = localToWorld(cx, cz, yaw, 2.8, -1.8);
      if (carved[Math.round(bz) * W + Math.round(bx)] === 1) add('prop_crates_barrels_cluster', bx, bz, yaw - 0.4, 1.0, 'Expedition Supplies');
    }
    if (light) addLight(0xffa23a, cx, h + 2.6, cz, 17, 19, true);
  }

  // Symmetrical colonnade pairs (pillars/braziers) along a corridor or grand hall
  function addColonnadePairs(x0, z0, x1, z1, count, halfSpan, asset, scale = 1.0, yawOff = 0) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len, baseYaw = Math.atan2(dx, dz);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const cx = x0 + dx * t, cz = z0 + dz * t;
      for (const side of [-1, 1]) {
        const px = cx + nx * halfSpan * side, pz = cz + nz * halfSpan * side;
        if (carved[Math.round(pz) * W + Math.round(px)] === 1) {
          add(asset, px, pz, baseYaw + yawOff * side, scale);
        }
      }
    }
  }

  // Timber shoring arch frames straddling a tunnel centerline (3.36m clear center span!)
  function addTimberArchSeries(x0, z0, x1, z1, spacing = 7.5, scale = 1.02) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.floor(len / spacing));
    const yaw = Math.atan2(dx, dz); // local X perpendicular to travel direction -> posts flank corridor!
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      const ax = x0 + dx * t, az = z0 + dz * t;
      if (carved[Math.round(az) * W + Math.round(ax)] === 1) {
        add('dng_prop_timber_shoring_arch', ax, az, yaw, scale);
      }
    }
  }

  // Rim rocks tucked neatly along cavern cliff-foot perimeter (dist = 1 from floor)
  function addRimProps(assetPool, minDist, chance, scaleRange, salt = 0) {
    const placed = [];
    for (let z = 6; z < D - 6; z += 2) {
      for (let x = 6; x < W - 6; x += 2) {
        const i = z * W + x;
        if (carved[i] !== 0 || height[i] < 2.0) continue;
        let nearX = -1, nearZ = -1;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, nz = z + dz;
          if (nx >= 0 && nx < W && nz >= 0 && nz < D && carved[nz * W + nx] === 1) { nearX = nx; nearZ = nz; break; }
        }
        if (nearX < 0) continue;
        if (hash2(x, z, seed + salt + 91) > chance) continue;
        if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < minDist)) continue;
        if (instances.some((inst) => Math.hypot(inst.x - x, inst.z - z) < 3.4)) continue;
        const asset = assetPool[Math.floor(hash2(x + 7, z + 3, seed + salt) * assetPool.length)];
        const sc = scaleRange[0] + hash2(x + 13, z + 17, seed + salt) * (scaleRange[1] - scaleRange[0]);
        const yaw = Math.atan2(nearX - x, nearZ - z) + (hash2(x, z + 5, seed) - 0.5) * 0.4;
        const ox = x - Math.sin(yaw) * 0.25, oz = z - Math.cos(yaw) * 0.25;
        add(asset, ox, oz, yaw, sc, undefined, floorH(nearX, nearZ));
        placed.push([x, z]);
      }
    }
  }

  // Rich chamber-edge & wide-hall scenery placed cleanly outside laneMask
  function addEdgeDecor(assetPool, minDist, chance, scaleRange, salt = 0, wallDistMax = 5) {
    const placed = [];
    for (let z = 8; z < D - 8; z += 2) {
      for (let x = 8; x < W - 8; x += 2) {
        const i = z * W + x;
        if (carved[i] !== 1 || laneMask[i] === 1) continue;
        let wallDist = 99, wallX = x, wallZ = z;
        for (let dz = -wallDistMax; dz <= wallDistMax; dz++) {
          for (let dx = -wallDistMax; dx <= wallDistMax; dx++) {
            const nx = x + dx, nz = z + dz;
            if (nx < 0 || nx >= W || nz < 0 || nz >= D) continue;
            if (carved[nz * W + nx] === 0) {
              const d = Math.hypot(dx, dz);
              if (d < wallDist) { wallDist = d; wallX = nx; wallZ = nz; }
            }
          }
        }
        if (wallDist < 1.5 || wallDist > wallDistMax + 0.5) continue;
        let cleanPad = true;
        for (let dz = -1; dz <= 1 && cleanPad; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ni = (z + dz) * W + (x + dx);
            if (carved[ni] !== 1 || Math.abs(height[ni] - height[i]) > 0.18) { cleanPad = false; break; }
          }
        }
        if (!cleanPad) continue;
        if (hash2(x, z, seed + salt + 173) > chance) continue;
        if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < minDist)) continue;
        if (instances.some((inst) => Math.hypot(inst.x - x, inst.z - z) < (inst.asset === 'terrain_loot_chest' ? 4.4 : 3.2))) continue;
        if (pickups.some((pk) => Math.hypot(pk.x - x, pk.z - z) < 2.8)) continue;
        const asset = assetPool[Math.floor(hash2(x + 19, z + 11, seed + salt) * assetPool.length)];
        const sc = scaleRange[0] + hash2(x + 29, z + 23, seed + salt) * (scaleRange[1] - scaleRange[0]);
        const yaw = Math.atan2(x - wallX, z - wallZ) + (hash2(x + 3, z + 7, seed + salt) - 0.5) * 0.45;
        add(asset, x, z, yaw, sc, undefined, height[i]);
        placed.push([x, z]);
      }
    }
  }

  // Interior room focal islands (stalagmites, pillars, braziers, glowing fungi, rubble) in wide chambers (>= 5m from walls, outside laneMask)
  function addHallIslands(assetPool, minDist, chance, scaleRange, salt = 0) {
    const placed = [];
    for (let z = 10; z < D - 10; z += 3) {
      for (let x = 10; x < W - 10; x += 3) {
        const i = z * W + x;
        if (carved[i] !== 1 || laneMask[i] === 1) continue;
        let clean = true;
        for (let dz = -2; dz <= 2 && clean; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const ni = (z + dz) * W + (x + dx);
            if (carved[ni] !== 1 || Math.abs(height[ni] - height[i]) > 0.18) { clean = false; break; }
          }
        }
        if (!clean) continue;
        if (hash2(x, z, seed + salt + 311) > chance) continue;
        if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < minDist)) continue;
        if (instances.some((inst) => Math.hypot(inst.x - x, inst.z - z) < 4.5)) continue;
        if (pickups.some((pk) => Math.hypot(pk.x - x, pk.z - z) < 3.6)) continue;
        const asset = assetPool[Math.floor(hash2(x + 31, z + 17, seed + salt) * assetPool.length)];
        const sc = scaleRange[0] + hash2(x + 41, z + 13, seed + salt) * (scaleRange[1] - scaleRange[0]);
        add(asset, x, z, hash2(x, z, seed + salt + 7) * Math.PI * 2, sc, undefined, height[i]);
        placed.push([x, z]);
      }
    }
  }

  function addHearthSanctum(hx, hz, hearthNum, label, addDais = false) {
    const h = floorH(hx, hz);
    markClearDisc(hx, hz, 6.0);
    paintDisc(hx, hz, 3.4, 10, true);
    if (addDais) add('dng_crypt_ritual_floor_dais', hx, hz, 0, 1.05, 'Ritual Convergence Dais', h);
    add('terrain_hearth_stone', hx, hz, 0, 1.18, label, h);
    addLight(hearthNum === 99 ? 0xc048ff : 0x38e8ff, hx, h + 3.6, hz, 25, 24, false);
  }

  // Port-snapped railway builder for dungeon_mines (exact same port math as ProceduralWorldGenerator.ts)
  function addRailChain(startX, startZ, theta, count, prefix) {
    const fwdX = Math.sin(theta), fwdZ = Math.cos(theta);
    let px = startX, pz = startZ;
    for (let k = 0; k < count; k++) {
      const cx = px + fwdX * 1.46, cz = pz + fwdZ * 1.46;
      const nx = px + fwdX * 2.92, nz = pz + fwdZ * 2.92;
      markClearDisc(cx, cz, 2.4);
      add('prop_mine_rail_track', cx, cz, theta, 1.0, `${prefix} #${k + 1}`, floorH(cx, cz));
      mineRailPorts.push({ from: [+px.toFixed(3), +pz.toFixed(3)], to: [+nx.toFixed(3), +nz.toFixed(3)], piece: `${prefix}_${k + 1}` });
      px = nx; pz = nz;
    }
    return [px, pz];
  }

  function addRailSwitch(portInX, portInZ, theta, label) {
    const swYaw = theta - Math.PI / 2, swCos = Math.cos(swYaw), swSin = Math.sin(swYaw);
    const swX = portInX - (-2.062 * swCos + 1.180 * swSin);
    const swZ = portInZ - (2.062 * swSin + 1.180 * swCos);
    markClearDisc(swX, swZ, 3.2);
    add('dng_mine_rail_curve_switch', swX, swZ, swYaw, 1.0, label, floorH(swX, swZ));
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
    carveEllipse, carveRect, carveCorridor, carveRamp, paintDisc, carveWaterStrip, carveWaterEllipse,
    restoreWallRect, finalizeVoidShell, markClearDisc, markLane, add, addPickup, addLight,
    addBridge, addCatwalk, addCampVignette, addColonnadePairs, addTimberArchSeries,
    addRimProps, addEdgeDecor, addHallIslands, addHearthSanctum, addRailChain, addRailSwitch, buildZone,
    height, tileType, carved, instances, pickups, floorH,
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
      for (let r = 1; r <= 10 && !best; r++) {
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
  const protectedAssets = new Set([
    'terrain_hearth_stone', 'terrain_loot_chest', 'terrain_stone_bridge', 'dng_prop_wooden_catwalk',
    'kit_stepping_stone_ford', 'prop_mine_rail_track', 'dng_mine_rail_curve_switch',
    'terrain_mine_entrance', 'dng_crypt_south_gate_wall', 'dng_crypt_rose_apse',
    'dng_crypt_gallery_stairs', 'kit_stone_staircase_wide', 'prop_mine_ore_vein',
  ]);
  for (let pass = 0; pass < 4; pass++) {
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

  if (NATURAL_CAVE_DUNGEONS.has(zone.id)) {
    const brickCount = zone.tileType.filter((t) => t === 4 || t === 6 || t === 11 || t === 14).length;
    if (brickCount > 0) throw new Error(`${zone.id} has ${brickCount} brick/flagstone tiles (expected 0)`);
  }

  let walkable = 0;
  for (let i = 0; i < phys.navMask.length; i++) if (phys.navMask[i] === 1) walkable++;
  if (walkable < 5200) throw new Error(`${zone.id} too small: only ${walkable} walkable tiles (expected >= 5200)`);
  if (!phys.isTileWalkable(spawnX, spawnZ)) throw new Error(`${zone.id} spawn (${spawnX},${spawnZ}) not walkable`);

  const checkReach = (tx, tz, maxDist, label) => {
    const p = phys.findWorldPath(spawnX, spawnZ, Math.round(tx), Math.round(tz), 110000);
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
// 1. FROSTWIND KARST CAVERNS (168×168 — Hearth-Stone #1, High Shepherd Passes)
// =========================================================================
function buildPassCavern() {
  const c = createCanvas('dungeon_pass_cavern', 'Frostwind Karst Caverns', 101, 0.04);
  // 12 Named Wings: South Entry -> Shepherd Refuge Camp -> Stalagmite Forest Hall -> Sunken Glacial Tarn
  // (crossed by Stone Bridge & Timber Catwalk) -> West Frozen Bone Hollow & Wolf Lair -> East High Cairn Overlook
  // Terrace (+0.85m via smooth karst ramp) -> Ancient Transhumance Shrine -> North Karst Arch Canyon -> Great Bear Sanctum
  c.carveEllipse(84, 148, 14, 11, 5, 0.15, 7);    // 1. Frostwind Entry Vestibule
  c.carveCorridor([[84, 144], [84, 126]], 4.8, 5, 0.14, 7);
  c.carveEllipse(84, 120, 17, 13, 7, 0.16, 5);    // 2. Shepherd's Last Refuge & Stalagmite Hall
  // South-West Side Grotto (Ice-Rimed Wolf Hollow)
  c.carveCorridor([[69, 120], [46, 122], [32, 114]], 4.4, 7, 0.16, 5);
  c.carveEllipse(28, 108, 14, 12, 7, 0.18, 5);    // 3. SW Frozen Wolf Den
  // South-East Stalagmite Gallery
  c.carveCorridor([[99, 120], [122, 120], [136, 108]], 4.4, 5, 0.15, 7);
  c.carveEllipse(138, 104, 14, 12, 7, 0.16, 5);   // 4. SE Dripstone Grotto
  // Central Glacial Tarn Basin (water crossed by twin bridges + perimeter shelf!)
  c.carveCorridor([[84, 109], [84, 96]], 5.0, 5, 0.12, 7);
  c.carveEllipse(84, 84, 24, 16, 7, 0.15, 5);     // 5. Sunken Glacial Tarn Hall
  c.carveWaterEllipse(84, 84, 15, 6.2, 0.10);
  // Restore dry bridge abutments across the Glacial Tarn at x=76 and x=92 (z=84) so both spans land flush on dry earth!
  c.carveRect(74, 87, 78, 95, 7); c.carveRect(74, 73, 78, 81, 7);
  c.carveRect(90, 87, 94, 95, 7); c.carveRect(90, 73, 94, 81, 7);
  // West Wing: Bone-Den Abyss & Spider Chasm
  c.carveCorridor([[28, 98], [26, 76], [34, 60]], 4.5, 7, 0.16, 5);
  c.carveCorridor([[62, 84], [44, 78], [32, 66]], 4.2, 5, 0.14, 7);
  c.carveEllipse(30, 56, 16, 14, 7, 0.18, 5);     // 6. West Ice-Rimed Bone Hollow
  // East Wing: Elevated Cairn & Standing-Stone Overlook Terrace (+0.85m!)
  c.carveCorridor([[138, 94], [140, 78]], 4.6, 5, 0.14, 7);
  c.carveRamp(140, 80, 140, 68, 4.4, FLOOR_H, FLOOR_H + 0.85, 5, 7);
  c.carveEllipse(138, 56, 16, 14, 7, 0.16, 5, FLOOR_H + 0.85); // 7. East High Cairn Overlook (+0.85m)
  c.carveRamp(124, 56, 110, 56, 4.2, FLOOR_H + 0.85, FLOOR_H, 5, 7);
  c.carveCorridor([[106, 84], [116, 74], [110, 58]], 4.2, 5, 0.14, 7);
  // Northern Transverse Gallery: Ancient Transhumance Shrine
  c.carveEllipse(84, 54, 18, 12, 5, 0.15, 7);     // 8. Ancient Transhumance Shrine Hall
  c.carveCorridor([[44, 56], [68, 54]], 4.6, 5, 0.14, 7);
  c.carveCorridor([[112, 56], [100, 54]], 4.6, 5, 0.14, 7);
  // Twin Northern Approaches: NW Crag Trail & NE Arch Canyon -> Great Bear Sanctum
  c.carveCorridor([[32, 44], [44, 28], [66, 22]], 4.4, 7, 0.16, 5);
  c.carveEllipse(44, 26, 12, 10, 7, 0.16, 5);     // 9. NW Frost-Lavender Alcove
  c.carveCorridor([[84, 44], [84, 28]], 5.2, 5, 0.12, 7);
  c.carveCorridor([[132, 44], [122, 28], [102, 22]], 4.4, 7, 0.15, 5);
  c.carveEllipse(122, 26, 12, 10, 7, 0.16, 5);    // 10. NE Shepherd Relic Vault
  c.carveEllipse(84, 18, 20, 13, 7, 0.15, 5);     // 11. Great Cave Bear Sanctum (North)
  c.finalizeVoidShell();

  // Exit Portal & Protected Spawn (84, 150)
  c.markClearDisc(84, 150, 6.0);
  c.add('kit_limestone_cave_den', 84, 156, Math.PI, 1.2, 'High Pass Mouth (Dungeon Exit)');
  c.add('dng_prop_brazier_pillar', 79, 146, 0, 1.0);
  c.add('dng_prop_brazier_pillar', 89, 146, 0, 1.0);
  c.addCampVignette(76, 122, 0.5, { tent: true, crates: true, label: 'Shepherd Refuge Watchfire' });
  c.add('prop_stone_milestone_cairn', 84, 120, 0.2, 1.12, 'Ancient Trail Cairn');
  c.add('prop_crates_barrels_cluster', 92, 117, -0.4, 1.05, 'Abandoned Wool Bales');
  c.add('prop_woodpile_shed', 94, 124, -1.2, 1.0);

  // Glacial Tarn Bridges & Dripstone Scenery
  c.addBridge(76, 84, Math.PI / 2, 1.38, 'West Glacial Tarn Arch');
  c.addCatwalk(92, 84, Math.PI / 2, 1.15, 'East Tarn Timber Catwalk');
  c.add('dng_prop_brazier_pillar', 73, 91, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 79, 91, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 89, 77, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 95, 77, 0, 0.96);
  c.add('dng_prop_dripstone_pool', 138, 104, 0.4, 1.08, 'Calcite Rimstone Pool');
  c.add('dng_prop_glow_fungi_cluster', 132, 109, 0.8, 1.05);
  c.add('dng_prop_glow_fungi_cluster', 144, 99, -0.6, 1.0);
  c.add('dng_prop_dripstone_pool', 32, 106, -0.3, 1.05);

  // West Bone Hollow & East High Overlook Set-Pieces
  c.add('prop_dungeon_rubble_bones', 26, 54, 0.6, 1.12, 'Gnawed Bear-Den Bones');
  c.add('prop_dungeon_rubble_bones', 34, 59, -0.4, 1.05);
  c.add('dng_prop_stalagmite_spire', 22, 60, 0.3, 1.15);
  c.add('dng_prop_stalagmite_spire', 36, 48, -0.7, 1.08);
  c.add('terrain_loot_chest', 21, 52, 0.7, 1.0, 'Frozen Shepherd Cache');
  c.add('kit_standing_stone_ring', 138, 56, 0.25, 1.08, 'High Karst Standing Ring');
  c.add('prop_stone_milestone_cairn', 132, 62, -0.4, 1.08, 'Overlook Offering Cairn');
  c.add('dng_prop_brazier_pillar', 133, 51, 0, 1.0);
  c.add('dng_prop_brazier_pillar', 143, 51, 0, 1.0);
  c.add('terrain_loot_chest', 145, 58, -1.2, 1.0, 'Alpine Cairn Strongbox');

  // Transhumance Shrine & Arch Approach -> Bear Sanctum
  c.add('terrain_stone_shrine_wayside', 84, 54, 0, 1.12, 'Subterranean Shepherd Shrine');
  c.add('terrain_cliff_arch', 84, 36, Math.PI / 2, 1.22, 'Frostwind Limestone Arch');
  c.addColonnadePairs(84, 46, 84, 28, 3, 4.6, 'dng_prop_brazier_pillar', 0.96);
  c.add('dng_prop_stalagmite_spire', 68, 20, 0.4, 1.18);
  c.add('dng_prop_stalagmite_spire', 100, 20, -0.5, 1.18);
  c.add('dng_prop_dripstone_pool', 44, 26, 0.2, 1.02);
  c.add('terrain_loot_chest', 127, 24, -1.1, 1.0, 'Lost Transhumance Coffer');

  // Hearth-Stone #1 Sanctum (North)
  c.addHearthSanctum(84, 14, 1, 'Hearth-Stone #1 (Frostwind Sanctum)');
  c.add('terrain_loot_chest', 95, 15, -1.2, 1.0, 'Karst Sanctum Strongbox');

  // Atmospheric Lights (18 anchors)
  for (const [hex, lx, lz, int, d, fl] of [
    [0xffa43b, 84, 148, 18, 22, true], [0xffb454, 84, 120, 18, 22, true], [0x7dd3fc, 28, 108, 16, 20, false],
    [0x22d3ee, 138, 104, 18, 20, false], [0x38bdf8, 84, 84, 22, 26, false], [0xffa43b, 76, 89, 15, 18, true],
    [0xffa43b, 92, 79, 15, 18, true], [0x7dd3fc, 30, 56, 18, 22, false], [0xffb454, 138, 56, 20, 22, true],
    [0xffa842, 84, 54, 18, 22, true], [0x38e8ff, 44, 26, 16, 18, false], [0xffa43b, 122, 26, 16, 18, true],
    [0xff9c38, 84, 34, 18, 20, true], [0x38e8ff, 84, 18, 20, 22, false],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.1, lz, int, d, fl);

  // Pickups (preserved IDs + rich side-wing exploration rewards)
  c.addPickup({ id: 'pk_pass_lavender', kind: 'herb', x: 40, z: 25, label: 'Cave-Mouth Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });
  c.addPickup({ id: 'pk_pass_cairn_note', kind: 'inspect', x: 80, z: 54, label: 'Carved Shepherd Marker', inspectText: 'Seven notched hearth-marks point north toward the bear lair.', clueText: 'Ancient Pyrenean shepherds sheltered beside Hearth-Stone #1 inside Frostwind Caverns during winter storms.' });
  c.addPickup({ id: 'pk_pass_camp_table', kind: 'loot', x: 89, z: 123, yaw: -0.5, fixture: 'study_table', label: 'Shepherd Refuge Journal Desk', gold: 24, itemId: 'con_mountain_cheese', qty: 1, clueText: 'A frantic diary describes frost creeping up from the subterranean tarn as the bear grew mad.' });
  c.addPickup({ id: 'pk_pass_overlook_coffer', kind: 'loot', x: 141, z: 50, yaw: 0.4, fixture: 'chest_coffer', label: 'Cairn Offering Coffer', gold: 32, itemId: 'mat_mountain_pine_resin', qty: 2 });
  c.addPickup({ id: 'pk_pass_bone_herb', kind: 'herb', x: 25, z: 61, label: 'Hollow Frost-Herb', itemId: 'mat_frost_lavender', qty: 1 });
  c.addPickup({ id: 'pk_pass_grotto_ore', kind: 'ore', x: 142, z: 108, label: 'Glacial Quartz Seam', itemId: 'mat_pyrenean_iron', qty: 2 });
  c.addPickup({ id: 'pk_pass_sw_inspect', kind: 'inspect', x: 26, z: 112, label: 'Claw-Scarred Limestone', inspectText: 'Deep bear-claw gouges lead north from the wolf hollow toward the tarn bridges.' });
  c.addPickup({ id: 'pk_pass_ne_bench', kind: 'loot', x: 120, z: 22, yaw: 0.2, fixture: 'workbench', label: 'Trapper Repair Bench', gold: 28, itemId: 'con_hearth_salve', qty: 1 });

  // Enemies & subterranean critters spaced across distinct wings
  c.add('enemy_dire_wolf', 82, 116, -0.4, 1.0, 'Refuge Stalker Dire Wolf');
  c.add('enemy_dire_wolf', 88, 124, 0.5, 0.98, 'Cavern Pack Wolf');
  c.add('enemy_dire_wolf', 28, 108, 0.3, 1.02, 'Frost Hollow Alpha Wolf');
  c.add('enemy_giant_spider', 136, 102, -0.5, 1.0, 'Dripstone Web-Spinner');
  c.add('enemy_dire_wolf', 76, 75, 0.2, 1.0, 'Tarn Bridge Stalker');
  c.add('enemy_giant_spider', 30, 56, 0.6, 1.02, 'Bone-Den Giant Spider');
  c.add('enemy_dire_wolf', 34, 52, -0.4, 1.0, 'Bone-Den Scavenger Wolf');
  c.add('enemy_dire_wolf', 136, 58, -0.3, 1.0, 'Overlook Cairn Wolf');
  c.add('enemy_dire_wolf', 84, 50, 0.1, 1.02, 'Shrine Guard Dire Wolf');
  c.add('enemy_giant_spider', 46, 28, 0.4, 1.0, 'Frost-Alcove Spider');
  c.add('enemy_dire_wolf', 120, 28, -0.6, 1.0, 'Relic Vault Wolf');
  c.add('enemy_mountain_bear', 84, 20, 0.0, 1.15, 'Corrupted Cave Bear (Miniboss)');
  c.add('enemy_dire_wolf', 78, 17, 0.5, 1.0, 'Sanctum Alpha Wolf');
  c.add('animal_wood_spider', 62, 120, 0.4, 1.0, 'Cavern Spider');
  c.add('animal_town_rat', 102, 120, -0.5, 1.0, 'Karst Scavenger Rat');
  c.add('animal_wood_spider', 56, 54, 0.2, 1.0, 'Limestone Spider');

  // Rich cavern rim & interior edge scenery framing (0 brick tiles!)
  c.addRimProps(['rock_limestone_spire_crag', 'rock_jagged_slate_ridge', 'rock_scree_talus_pile', 'rock_snow_capped_alpine_tor'], 6.2, 0.78, [0.95, 1.32], 11);
  c.addEdgeDecor(['dng_prop_stalagmite_spire', 'dng_prop_glow_fungi_cluster', 'rock_scree_talus_pile', 'prop_dungeon_rubble_bones', 'prop_stone_milestone_cairn', 'dng_prop_dripstone_pool', 'foliage_woodland_fern_moss_cluster', 'dng_prop_brazier_pillar'], 5.2, 0.68, [0.88, 1.18], 17, 5);
  c.addHallIslands(['dng_prop_stalagmite_spire', 'dng_prop_dripstone_pool', 'dng_prop_glow_fungi_cluster', 'prop_stone_milestone_cairn', 'prop_dungeon_rubble_bones', 'dng_prop_brazier_pillar'], 7.2, 0.55, [0.90, 1.15], 19);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 150,
    region: {
      id: 'dungeon_pass_cavern', zone: 'dungeon_pass_cavern', badge: 'Hearth #1 • 168×168', accent: '#38bdf8',
      name: 'Frostwind Karst Caverns', chunks: 'Subterranean Cavern I', spawnX: 84, spawnZ: 150,
      cam: { x: 84, y: 1.0, z: 147, dist: 24, yaw: 0.30, pitch: 0.52 },
      summary: 'Vast multi-wing alpine karst caverns beneath the High Shepherd Passes: stalagmite galleries, sunken glacial tarn bridges, elevated cairn overlooks, and the Corrupted Cave Bear sanctum housing Hearth-Stone #1.',
      clues: 'Cross the Glacial Tarn bridges and follow the shepherd cairns north to Hearth-Stone #1.',
    },
  };
}

// =========================================================================
// 2. SMUGGLERS' ROOT-WARREN (168×168 — Hearth-Stone #2, Whispering Pine Crossroads)
// =========================================================================
function buildCrossroadsHideout() {
  const c = createCanvas('dungeon_crossroads_hideout', "Smugglers' Root-Warren", 202, 0.05);
  // 13 Named Wings: South Pine-Root Descent -> Timber-Shored Palisade Guardhouse -> Underground Smuggler Market
  // & Mess Hall -> West Contraband Warehouse & Armory -> Subterranean Creek & Twin Catwalk Crossings
  // -> East Spider-Silk Root Hollows -> Central Crossroads Plaza -> NW Briar Gallery & NE Alchemy Cellar -> North Coven Circle
  c.carveEllipse(84, 148, 13, 10, 5, 0.14, 2);    // 1. Pine-Root Descent
  c.carveCorridor([[84, 144], [84, 124]], 4.8, 5, 0.12, 2);
  c.carveEllipse(84, 118, 16, 12, 5, 0.14, 2);    // 2. Palisade Guardhouse
  c.carveCorridor([[84, 108], [84, 92]], 5.0, 5, 0.12, 2);
  c.carveEllipse(84, 86, 19, 13, 5, 0.15, 2);     // 3. Underground Smuggler Market & Mess
  // West Wing: Contraband Warehouse & Captain Reynaud's Armory
  c.carveCorridor([[68, 118], [44, 114], [30, 102]], 4.4, 5, 0.14, 2);
  c.carveEllipse(28, 96, 14, 12, 5, 0.14, 7);     // 4. SW Wine Cellar Vault
  c.carveCorridor([[28, 86], [28, 66]], 4.6, 5, 0.12, 7);
  c.carveCorridor([[66, 86], [44, 80], [34, 68]], 4.4, 5, 0.14, 2);
  c.carveEllipse(28, 60, 16, 13, 5, 0.14, 7);     // 5. West Contraband Armory (Reynaud)
  // East Wing: Subterranean Creek & Spider-Silk Root Hollows
  c.carveCorridor([[100, 118], [124, 114], [138, 100]], 4.4, 2, 0.16, 5);
  c.carveEllipse(138, 94, 14, 12, 2, 0.16, 5);    // 6. SE Root-Tap Grotto
  c.carveCorridor([[102, 86], [122, 82], [136, 70]], 4.4, 2, 0.15, 5);
  c.carveEllipse(138, 60, 16, 14, 2, 0.18, 5);    // 7. East Spider-Silk Root Hollows
  c.carveCorridor([[138, 84], [138, 72]], 4.5, 2, 0.15, 5);
  // Central Subterranean Creek separating South Market from North Coven Warren
  c.carveEllipse(84, 56, 22, 13, 2, 0.14, 5);     // 8. Creek-Side Crossroads Plaza
  c.carveWaterStrip([[58, 66], [110, 66]], 2.2);
  // Dry bank abutments for Twin Catwalks crossing the creek at x=76 and x=92, z=66
  c.carveRect(74, 69, 78, 76, 5); c.carveRect(74, 58, 78, 63, 5);
  c.carveRect(90, 69, 94, 76, 5); c.carveRect(90, 58, 94, 63, 5);
  c.carveCorridor([[42, 60], [64, 56]], 4.6, 5, 0.14, 2);
  c.carveCorridor([[124, 60], [104, 56]], 4.6, 2, 0.15, 5);
  // Northern Wings -> Coven Briar Sanctum
  c.carveCorridor([[32, 48], [46, 30], [66, 22]], 4.4, 2, 0.16, 5);
  c.carveEllipse(46, 28, 12, 10, 2, 0.16, 5);     // 9. NW Briar Watch-Hollow
  c.carveCorridor([[134, 48], [122, 30], [102, 22]], 4.4, 2, 0.16, 5);
  c.carveEllipse(122, 28, 12, 10, 2, 0.16, 5);    // 10. NE Coven Herb Cellar
  c.carveCorridor([[84, 46], [84, 28]], 5.0, 2, 0.14, 5);
  c.carveEllipse(84, 18, 20, 13, 2, 0.15, 5);     // 11. Sunken Coven Circle (North)
  c.finalizeVoidShell();

  // Exit Portal & Spawn (84, 150)
  c.markClearDisc(84, 150, 6.0);
  c.add('kit_limestone_cave_den', 84, 156, Math.PI, 1.15, 'Crossroads Cellar Mouth (Dungeon Exit)');
  c.addTimberArchSeries(84, 144, 84, 124, 7.5, 1.04);
  c.addTimberArchSeries(84, 108, 84, 92, 7.5, 1.04);
  c.addTimberArchSeries(28, 86, 28, 68, 7.5, 1.02);

  // Guardhouse Palisades, Smuggler Market Camp & Contraband Warehouse
  c.add('kit_palisade_wall_gate', 84, 122, 0, 1.12, 'Smuggler Palisade Gate');
  c.add('kit_spike_barricade', 78, 118, 0.2, 1.0);
  c.add('kit_spike_barricade', 90, 118, -0.2, 1.0);
  c.add('dng_prop_brazier_pillar', 79, 114, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 89, 114, 0, 0.96);
  c.addCampVignette(84, 86, 0.2, { tent: true, crates: true, label: 'Smuggler Market Watchfire' });
  c.add('terrain_merchant_wagon', 74, 82, 0.7, 0.96, 'Stolen Valfoix Caravan Wagon');
  c.add('prop_tavern_tables_patio', 93, 84, -0.3, 1.0, 'Brigand Mess Table');
  c.add('terrain_hay_cart', 76, 92, -0.5, 0.95, 'Smuggled Grain Cart');
  c.add('prop_crates_barrels_cluster', 23, 94, 0.4, 1.08, 'Smuggled Bordeaux Casks');
  c.add('prop_crates_barrels_cluster', 33, 98, -0.3, 1.05);
  c.add('terrain_loot_chest', 22, 99, 0.7, 1.0, 'Cellar Wine-Vault Coffer');
  c.addCampVignette(28, 60, -0.4, { tent: true, crates: true, label: "Reynaud's Armory Hearth" });
  c.add('terrain_loot_chest', 20, 56, 0.6, 1.0, 'Smugglers Contraband Strongbox');

  // Creek Catwalk Crossings & Briar Sanctum Approach
  c.addCatwalk(76, 66, Math.PI / 2, 1.12, 'West Creek Timber Catwalk');
  c.addCatwalk(92, 66, Math.PI / 2, 1.12, 'East Creek Timber Catwalk');
  c.add('dng_prop_glow_fungi_cluster', 66, 63, 0.5, 1.05);
  c.add('dng_prop_glow_fungi_cluster', 102, 62, -0.6, 1.05);
  c.add('dng_prop_dripstone_pool', 138, 94, 0.3, 1.05);
  c.add('kit_blight_briar_patch', 142, 55, 0.4, 1.05);
  c.add('kit_blight_briar_patch', 44, 24, -0.5, 1.0);
  c.add('terrain_loot_chest', 144, 62, -1.2, 1.0, 'Silk-Wrapped Loot Chest');
  c.addColonnadePairs(84, 44, 84, 28, 3, 4.4, 'dng_prop_brazier_pillar', 0.95);
  c.add('kit_standing_stone_ring', 84, 54, 0.3, 1.05, 'Coven Crossroads Ring');
  c.add('terrain_loot_chest', 127, 25, -1.1, 1.0, 'Coven Herb Vault Chest');

  // Hearth-Stone #2 Sanctum (North)
  c.addHearthSanctum(84, 14, 2, 'Hearth-Stone #2 (Root-Warren Sanctum)');
  c.add('terrain_loot_chest', 73, 16, 0.9, 1.0, 'Coven Tribute Coffer');

  // Atmospheric Lights
  for (const [hex, lx, lz, int, d, fl] of [
    [0xffa43b, 84, 148, 16, 20, true], [0xff9c38, 84, 118, 18, 22, true], [0xffa842, 84, 86, 20, 24, true],
    [0xffb454, 28, 96, 16, 20, true], [0xff9c38, 28, 60, 18, 22, true], [0x22d3ee, 138, 94, 16, 20, false],
    [0xa855f7, 138, 60, 18, 22, false], [0x38bdf8, 84, 66, 16, 20, false], [0xffa43b, 84, 54, 18, 22, true],
    [0xa855f7, 46, 28, 16, 20, false], [0x34d399, 122, 28, 16, 20, false], [0xc048ff, 84, 20, 20, 22, false],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.0, lz, int, d, fl);

  // Pickups
  c.addPickup({ id: 'pk_warren_ledger', kind: 'loot', x: 33, z: 54, yaw: 0.4, fixture: 'workbench', label: 'Smuggler Tally Bench', gold: 34, itemId: 'con_spiced_wine', qty: 1, clueText: 'Mother Sybille paid Captain Reynaud in Valfoix coin to seal Hearth-Stone #2 below the crossroads.' });
  c.addPickup({ id: 'pk_warren_herb', kind: 'herb', x: 142, z: 58, label: 'Deep-Root Ironroot', itemId: 'mat_ironroot', qty: 2 });
  c.addPickup({ id: 'pk_warren_cask', kind: 'cask', x: 25, z: 91, label: 'Vintage Valfoix Cask', itemId: 'con_spiced_wine', qty: 1 });
  c.addPickup({ id: 'pk_warren_market_table', kind: 'inspect', x: 91, z: 89, yaw: -0.4, fixture: 'study_table', label: 'Caravan Manifest Desk', inspectText: 'Stolen toll seals from Valfoix and Whispering Pine Crossroads are stacked beside a black-wax coven letter.' });
  c.addPickup({ id: 'pk_warren_alchemy', kind: 'loot', x: 120, z: 24, yaw: 0.3, fixture: 'alchemy_table', label: 'Sybille Briar Alembic', gold: 28, itemId: 'con_hearth_salve', qty: 1 });
  c.addPickup({ id: 'pk_warren_larder', kind: 'loot', x: 78, z: 113, yaw: 0.2, fixture: 'larder', label: 'Guardhouse Ration Rack', gold: 18, itemId: 'con_mountain_cheese', qty: 1 });
  c.addPickup({ id: 'pk_warren_nw_herb', kind: 'herb', x: 43, z: 29, label: 'Briar Nightshade', itemId: 'mat_ironroot', qty: 1 });
  c.addPickup({ id: 'pk_warren_se_inspect', kind: 'inspect', x: 136, z: 98, label: 'Tangled Pine-Taproot', inspectText: 'Ancient pine roots drink directly from an underground spring tainted with violet ash.' });

  // Enemies & critters (includes Captain Reynaud & Mother Sybille!)
  c.add('enemy_brigand', 82, 118, 0.2, 1.0, 'Warren Sentry Brigand');
  c.add('enemy_brigand_archer', 88, 116, -0.5, 1.0, 'Guardhouse Crossbowman');
  c.add('enemy_brigand', 80, 88, 0.4, 1.0, 'Market Smuggler');
  c.add('enemy_brigand_archer', 89, 84, -0.6, 1.0, 'Mess Hall Marksman');
  c.add('enemy_brigand', 28, 95, 0.5, 1.0, 'Wine-Vault Guard');
  c.add('enemy_brigand', 29, 62, 0.4, 1.06, 'Captain Reynaud (Brigand)');
  c.add('enemy_brigand_archer', 24, 58, 0.3, 1.0, "Reynaud's Crossbow Guard");
  c.add('enemy_giant_spider', 138, 92, -0.4, 1.0, 'Root-Tap Spider');
  c.add('enemy_giant_spider', 137, 61, -0.5, 1.04, 'Root-Hollow Brood Spider');
  c.add('enemy_coven_acolyte', 84, 52, 0.0, 1.0, 'Crossroads Coven Acolyte');
  c.add('enemy_coven_acolyte', 46, 28, 0.3, 1.0, 'Briar Watch Acolyte');
  c.add('enemy_coven_acolyte', 122, 28, -0.4, 1.0, 'Cellar Herbalist Acolyte');
  c.add('enemy_coven_witch', 84, 20, 0.0, 1.08, 'Mother Sybille (Coven Witch)');
  c.add('enemy_coven_acolyte', 79, 17, 0.4, 1.0, 'Sybille Coven Chanter');
  c.add('animal_town_rat', 76, 102, 0.3, 1.0, 'Cellar Rat');
  c.add('animal_wood_spider', 126, 78, -0.4, 1.0, 'Root Tunnel Spider');

  c.addRimProps(['rock_mossy_forest_boulders', 'rock_split_cleft_boulder', 'rock_overhanging_ledge_shelter'], 6.2, 0.78, [0.95, 1.30], 22);
  c.addEdgeDecor(['dng_prop_glow_fungi_cluster', 'dng_prop_stalagmite_spire', 'prop_crates_barrels_cluster', 'prop_fallen_log_stump', 'prop_woodpile_shed', 'kit_blight_briar_patch', 'foliage_woodland_fern_moss_cluster', 'dng_prop_brazier_pillar'], 5.2, 0.68, [0.88, 1.16], 27, 5);
  c.addHallIslands(['prop_crates_barrels_cluster', 'dng_prop_glow_fungi_cluster', 'dng_prop_brazier_pillar', 'prop_fallen_log_stump', 'dng_prop_stalagmite_spire', 'prop_dungeon_rubble_bones'], 7.2, 0.55, [0.90, 1.12], 29);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 150,
    region: {
      id: 'dungeon_crossroads_hideout', zone: 'dungeon_crossroads_hideout', badge: 'Hearth #2 • 168×168', accent: '#f59e0b',
      name: "Smugglers' Root-Warren", chunks: 'Subterranean Cavern II', spawnX: 84, spawnZ: 150,
      cam: { x: 84, y: 1.0, z: 147, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Sprawling subterranean smuggler warren beneath Whispering Pine Crossroads: timber-shored cellars, contraband warehouses, creek catwalks, spider hollows, and Mother Sybille guarding Hearth-Stone #2.',
      clues: 'Raid Captain Reynaud’s west armory and cross the underground creek to reach Mother Sybille and Hearth-Stone #2.',
    },
  };
}

// =========================================================================
// 3. SUNKEN MILLRACE CISTERNS (168×168 — Hearth-Stone #3, Golden Wheat Farms)
// =========================================================================
function buildMillCellars() {
  const c = createCanvas('dungeon_mill_cellars', 'Sunken Millrace Cisterns', 303, 0.08);
  // 12 Named Wings (0 brick tiles — pure packed earth/slate/moss/water subterranean millrace!):
  // South Sluice Descent -> Old Miller's Grain & Barrel Vault -> South Millstream Canal (crossed by 2 Stone Bridges)
  // -> West Drowned Sluice & Rowboat Basin -> Central Aqueduct Pillar Hall -> East Blighted Spore Grotto
  // -> North Millstream Canal (Stone Bridge + Timber Catwalk + Stepping-Stone Ford) -> Collapsed Culvert Terrace -> Blight-Root Sanctum
  c.carveEllipse(84, 148, 14, 10, 5, 0.14, 7);    // 1. Sluice Cellar Descent
  c.carveCorridor([[84, 144], [84, 126]], 4.8, 5, 0.14, 2);
  c.carveEllipse(84, 120, 18, 13, 5, 0.15, 2);    // 2. Old Miller's Barrel & Grain Cavern
  // South Millstream Canal running East-West at z=102
  c.carveEllipse(84, 102, 42, 11, 2, 0.14, 7);
  c.carveWaterStrip([[26, 102], [142, 102]], 2.2);
  // Dry abutments for 2 South Canal bridges at x=64 and x=104
  c.carveRect(62, 105, 66, 114, 5); c.carveRect(62, 91, 66, 99, 5);
  c.carveRect(102, 105, 106, 114, 5); c.carveRect(102, 91, 106, 99, 5);
  // Central Cistern Colonnade Hall
  c.carveEllipse(84, 82, 22, 14, 7, 0.15, 2);     // 3. Central Aqueduct Pillar Hall
  c.carveCorridor([[64, 92], [74, 84]], 4.5, 5, 0.12, 2);
  c.carveCorridor([[104, 92], [94, 84]], 4.5, 5, 0.12, 2);
  // West Wing: Drowned Sluice & Rowboat Basin
  c.carveCorridor([[64, 82], [44, 80], [32, 74]], 4.6, 2, 0.14, 5);
  c.carveEllipse(28, 70, 17, 15, 2, 0.16, 7);     // 4. West Drowned Rowboat Basin
  c.carveWaterEllipse(28, 70, 7.2, 5.2, 0.10);
  c.carveCorridor([[28, 56], [34, 38], [52, 28]], 4.4, 2, 0.15, 5);
  c.carveEllipse(40, 34, 13, 10, 5, 0.15, 2);     // 5. NW Flooded Flour Vault
  // East Wing: Blighted Root & Spore Grotto
  c.carveCorridor([[104, 82], [124, 80], [136, 72]], 4.6, 2, 0.16, 5);
  c.carveEllipse(138, 68, 16, 14, 2, 0.18, 5);    // 6. East Blighted Spore Grotto
  c.carveCorridor([[138, 56], [132, 38], [116, 28]], 4.4, 2, 0.15, 5);
  c.carveEllipse(128, 34, 13, 10, 2, 0.16, 7);    // 7. NE Culvert Spillway
  // North Millstream Canal at z=52 separating Central Hall from North Sanctum Approaches
  c.carveEllipse(84, 52, 34, 11, 2, 0.14, 7);
  c.carveWaterStrip([[46, 52], [122, 52]], 2.1);
  // Dry abutments for Central Stone Bridge (x=84) and East Catwalk (x=108) + West Ford (x=60)
  c.carveRect(82, 55, 86, 70, 7); c.carveRect(82, 36, 86, 49, 2);
  c.carveRect(106, 55, 110, 64, 2); c.carveRect(106, 42, 110, 49, 2);
  c.carveRect(58, 55, 62, 64, 2); c.carveRect(58, 42, 62, 49, 2);
  // North Culvert Terrace -> Blight-Root Island Sanctum
  c.carveEllipse(84, 36, 18, 10, 2, 0.15, 5);     // 8. Collapsed Culvert Terrace
  c.carveCorridor([[52, 34], [68, 36]], 4.4, 2, 0.14, 5);
  c.carveCorridor([[116, 34], [100, 36]], 4.4, 2, 0.14, 5);
  c.carveCorridor([[84, 28], [84, 20]], 5.2, 2, 0.12, 5);
  c.carveEllipse(84, 16, 19, 12, 2, 0.15, 5);     // 9. Blight-Root Island Sanctum (North)
  c.finalizeVoidShell();

  // Exit Portal & Spawn (84, 150)
  c.markClearDisc(84, 150, 6.0);
  c.add('kit_cliff_crypt_grate', 84, 156, Math.PI, 1.12, 'Millrace Cistern Steps (Dungeon Exit)');
  c.add('dng_prop_brazier_pillar', 79, 145, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 89, 145, 0, 0.96);
  c.add('prop_crates_barrels_cluster', 74, 122, 0.4, 1.08, 'Damp Flour Casks');
  c.add('prop_crates_barrels_cluster', 94, 118, -0.5, 1.06, 'Miller Grain Barrels');
  c.add('terrain_hay_cart', 92, 125, -0.3, 0.96, 'Subterranean Sacks Cart');
  c.add('prop_woodpile_shed', 72, 115, 0.6, 1.0);

  // Twin Millstream Bridges, Catwalk, Stepping-Stone Ford & Culvert Colonnade
  c.addBridge(64, 102, Math.PI / 2, 1.38, 'West Millrace Arch Bridge');
  c.addBridge(104, 102, Math.PI / 2, 1.38, 'East Millrace Arch Bridge');
  c.addBridge(84, 52, Math.PI / 2, 1.38, 'Central Aqueduct Bridge');
  c.addCatwalk(108, 52, Math.PI / 2, 1.12, 'East Spillway Timber Catwalk');
  c.add('kit_stepping_stone_ford', 60, 52, Math.PI / 2, 1.18, 'Cistern Stepping Stones', 0.08);
  c.addColonnadePairs(74, 82, 94, 82, 3, 7.5, 'dng_prop_ruined_stone_pillar', 1.04);
  c.add('dng_prop_brazier_pillar', 80, 57, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 88, 57, 0, 0.96);

  // West Rowboat Basin & East Spore Grotto Set-Pieces
  c.add('terrain_river_rowboat', 29, 71, 0.6, 0.98, 'Waterlogged Miller Skiff', 0.04);
  c.add('prop_wooden_dock_pier', 38, 70, Math.PI / 2, 1.0, 'Sunken Cistern Pier');
  c.add('dng_prop_dripstone_pool', 16, 70, 0.4, 1.08);
  c.add('terrain_loot_chest', 35, 31, 0.8, 1.0, 'Millers Sunken Strongbox');
  c.add('dng_prop_glow_fungi_cluster', 138, 68, 0.4, 1.18);
  c.add('dng_prop_glow_fungi_cluster', 144, 62, -0.5, 1.08);
  c.add('kit_blight_briar_patch', 132, 74, 0.3, 1.05);
  c.add('terrain_loot_chest', 144, 72, -1.1, 1.0, 'Spore-Grotto Coffer');
  c.add('kit_mill_waterfall_weir', 136, 32, -1.2, 1.05, 'Subterranean Sluice Weir');
  c.add('dng_prop_ruined_stone_pillar', 76, 36, 0.2, 1.06);
  c.add('dng_prop_ruined_stone_pillar', 92, 36, -0.3, 1.06);
  c.add('prop_fallen_log_stump', 78, 28, 0.5, 1.02);

  // Hearth-Stone #3 Sanctum (North)
  c.addHearthSanctum(84, 14, 3, 'Hearth-Stone #3 (Blight-Root Sanctum)');
  c.add('terrain_loot_chest', 73, 15, 0.8, 1.0, 'Harvest Hex Coffer');

  // Lights
  for (const [hex, lx, lz, int, d, fl] of [
    [0xffb454, 84, 146, 16, 20, true], [0xffa43b, 84, 120, 18, 22, true], [0x22d3ee, 64, 102, 16, 20, false],
    [0x22d3ee, 104, 102, 16, 20, false], [0xffb454, 84, 82, 18, 22, true], [0x38bdf8, 28, 70, 20, 22, false],
    [0xa855f7, 138, 68, 20, 22, false], [0x22d3ee, 84, 52, 18, 20, false], [0xffa43b, 40, 34, 16, 20, true],
    [0x22d3ee, 128, 34, 16, 20, false], [0xa855f7, 84, 36, 16, 20, false], [0x34d399, 84, 16, 22, 24, false],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.0, lz, int, d, fl);

  // Pickups
  c.addPickup({ id: 'pk_mill_ledger', kind: 'inspect', x: 43, z: 38, yaw: 0.3, fixture: 'study_table', label: 'Waterlogged Mill Ledger', inspectText: 'Entries halt the night black roots burst through the culvert stone beneath the fields.', clueText: 'The millrace cistern conducts blighted groundwater straight under the Golden Wheat Farms.' });
  c.addPickup({ id: 'pk_mill_herb', kind: 'herb', x: 142, z: 65, label: 'Cistern Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });
  c.addPickup({ id: 'pk_mill_larder', kind: 'loot', x: 78, z: 124, yaw: 0.4, fixture: 'larder', label: 'Flooded Flour Larder', gold: 26, itemId: 'con_mountain_cheese', qty: 1 });
  c.addPickup({ id: 'pk_mill_bench', kind: 'loot', x: 89, z: 78, yaw: -0.5, fixture: 'workbench', label: 'Sluicewright Repair Bench', gold: 30, itemId: 'mat_pyrenean_iron', qty: 1 });
  c.addPickup({ id: 'pk_mill_alchemy', kind: 'loot', x: 132, z: 64, yaw: -0.3, fixture: 'alchemy_table', label: 'Blight-Spore Extraction Table', gold: 34, itemId: 'con_hearth_salve', qty: 1 });
  c.addPickup({ id: 'pk_mill_dock_cask', kind: 'cask', x: 38, z: 74, label: 'Sealed Cider Cask', itemId: 'con_spiced_wine', qty: 1 });
  c.addPickup({ id: 'pk_mill_ne_herb', kind: 'herb', x: 124, z: 32, label: 'Spillway Ironroot', itemId: 'mat_ironroot', qty: 2 });
  c.addPickup({ id: 'pk_mill_culvert_note', kind: 'inspect', x: 80, z: 34, label: 'Cracked Roman Culvert Seal', inspectText: 'Roman mortar holds back centuries of runoff, now split wide by creeping violet tubers.' });

  // Enemies & critters (includes Harvest Hex Witch!)
  c.add('enemy_plague_rat', 84, 118, -0.4, 1.0, 'Cistern Plague Rat');
  c.add('enemy_plague_rat', 88, 122, 0.5, 1.0, 'Grain-Vault Plague Rat');
  c.add('enemy_wild_boar', 84, 82, 0.3, 1.04, 'Root-Burrowing Great Boar');
  c.add('enemy_plague_rat', 76, 84, -0.3, 1.0, 'Aqueduct Plague Rat');
  c.add('enemy_coven_acolyte', 36, 72, 0.4, 1.0, 'Sluice-Basin Acolyte');
  c.add('enemy_plague_rat', 40, 35, 0.6, 1.0, 'Flour-Vault Plague Rat');
  c.add('enemy_giant_spider', 138, 70, -0.4, 1.02, 'Spore-Grotto Spider');
  c.add('enemy_wild_boar', 134, 64, -0.6, 1.0, 'Blighted Cavern Boar');
  c.add('enemy_coven_acolyte', 126, 35, -0.3, 1.0, 'Culvert Blight Acolyte');
  c.add('enemy_coven_acolyte', 84, 38, 0.1, 1.0, 'Terrace Root-Chanter');
  c.add('enemy_coven_witch', 84, 20, 0.0, 1.08, 'Harvest Hex Witch');
  c.add('enemy_coven_acolyte', 79, 17, 0.4, 1.0, 'Root-Sanctum Chanter');
  c.add('animal_town_rat', 72, 112, 0.2, 1.0, 'Millrace Rat');
  c.add('animal_wood_spider', 118, 76, -0.6, 1.0, 'Damp Culvert Spider');

  c.addRimProps(['rock_mossy_forest_boulders', 'rock_river_gorge_slabs', 'rock_split_cleft_boulder'], 6.2, 0.78, [0.95, 1.30], 33);
  c.addEdgeDecor(['dng_prop_glow_fungi_cluster', 'dng_prop_dripstone_pool', 'dng_prop_ruined_stone_pillar', 'prop_crates_barrels_cluster', 'prop_fallen_log_stump', 'foliage_woodland_fern_moss_cluster', 'foliage_river_reeds_lilies', 'dng_prop_brazier_pillar'], 5.2, 0.68, [0.88, 1.18], 37, 5);
  c.addHallIslands(['dng_prop_ruined_stone_pillar', 'dng_prop_dripstone_pool', 'dng_prop_glow_fungi_cluster', 'prop_crates_barrels_cluster', 'dng_prop_brazier_pillar', 'foliage_woodland_fern_moss_cluster'], 7.2, 0.56, [0.90, 1.14], 39);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 150,
    region: {
      id: 'dungeon_mill_cellars', zone: 'dungeon_mill_cellars', badge: 'Hearth #3 • 168×168', accent: '#10b981',
      name: 'Sunken Millrace Cisterns', chunks: 'Subterranean Cavern III', spawnX: 84, spawnZ: 150,
      cam: { x: 84, y: 1.0, z: 147, dist: 24, yaw: 0.30, pitch: 0.52 },
      summary: 'Expansive flooded subterranean millstream caverns, twin arched canal crossings, drowned rowboat basins, spore grottoes, and the Harvest Hex Witch guarding Hearth-Stone #3.',
      clues: 'Cross the dual subterranean millrace canals to trace the blighted roots north to Hearth-Stone #3.',
    },
  };
}

// =========================================================================
// 4. DROWNED RIVER GROTTO (168×168 — Hearth-Stone #4, Weeping River Shrine)
// =========================================================================
function buildRiverGrotto() {
  const c = createCanvas('dungeon_river_grotto', 'Drowned River Grotto', 404, 0.12);
  // 13 Named Wings (0 brick tiles): South Grotto Mouth -> Pilgrim Candle-Lit Wayside Grotto
  // -> Grand Echoing Cascade Lake (central karst islet + sunken skiff) -> West Shipwrecked Ferryman's Cove
  // -> East Elevated Bioluminescent Travertine Terrace (+0.85m via smooth ramp) -> Submerged Roman Colonnade
  // -> Twin Subterranean River Bridges -> Weeping Spring Island Sanctum (Hearth-Stone #4)
  c.carveEllipse(84, 148, 14, 10, 5, 0.14, 7);    // 1. South Grotto Mouth
  c.carveCorridor([[84, 144], [84, 126]], 4.8, 7, 0.14, 2);
  c.carveEllipse(84, 120, 17, 12, 7, 0.15, 2);    // 2. Pilgrim Candle-Lit Wayside Grotto
  c.carveCorridor([[84, 110], [84, 98]], 5.0, 7, 0.12, 2);
  // Grand Echoing Cascade Lake (vast perimeter shelf around glowing karst water basin)
  c.carveEllipse(84, 84, 28, 17, 7, 0.15, 2);     // 3. Echoing Cascade Lake
  c.carveWaterEllipse(84, 84, 14, 8.5, 0.10);
  // West Wing: Shipwrecked Ferryman's Cove & Mist Bank
  c.carveCorridor([[58, 86], [40, 92], [30, 84]], 4.6, 2, 0.15, 7);
  c.carveEllipse(28, 78, 17, 15, 2, 0.16, 7);     // 4. West Ferryman's Cove
  c.carveWaterEllipse(22, 82, 6.0, 5.0, 0.12);
  c.carveCorridor([[32, 64], [38, 48], [52, 42]], 4.4, 7, 0.15, 2);
  c.carveEllipse(42, 46, 13, 10, 2, 0.15, 7);     // 5. NW Mist-Bank Grotto
  // East Wing: Elevated Bioluminescent Travertine Terrace (+0.85m!)
  c.carveCorridor([[110, 86], [126, 92], [138, 84]], 4.6, 7, 0.15, 2);
  c.carveRamp(138, 86, 138, 74, 4.4, FLOOR_H, FLOOR_H + 0.85, 7, 2);
  c.carveEllipse(138, 62, 17, 15, 7, 0.16, 2, FLOOR_H + 0.85); // 6. East Bioluminescent Travertine Terrace
  c.carveRamp(126, 52, 112, 46, 4.4, FLOOR_H + 0.85, FLOOR_H, 7, 2);
  c.carveEllipse(124, 42, 12, 10, 7, 0.15, 2);    // 7. NE Drowned Pilgrim Shrine
  // Central Submerged Roman Colonnade Bank
  c.carveCorridor([[84, 69], [84, 54]], 5.0, 7, 0.12, 5);
  c.carveEllipse(84, 48, 22, 11, 7, 0.14, 5);     // 8. Roman Colonnade Bridgehead
  c.carveCorridor([[54, 46], [66, 48]], 4.6, 7, 0.12, 2);
  c.carveCorridor([[114, 44], [102, 48]], 4.6, 7, 0.12, 2);
  // East-West Subterranean River Channel at z=34 separating main grotto from North Sanctum Island
  c.carveEllipse(84, 34, 42, 9, 7, 0.14, 2);
  c.carveWaterStrip([[38, 34], [130, 34]], 2.2);
  // Dry bank abutments for Twin River Crossings (Central Stone Bridge x=84, West Catwalk x=62, East Catwalk x=106)
  c.carveRect(82, 37, 86, 44, 7); c.carveRect(82, 24, 86, 31, 7);
  c.carveRect(60, 37, 64, 44, 7); c.carveRect(60, 24, 64, 31, 7);
  c.carveRect(104, 37, 108, 44, 7); c.carveRect(104, 24, 108, 31, 7);
  // North Weeping Spring Sanctum Island
  c.carveEllipse(84, 18, 28, 11, 7, 0.14, 2);     // 9. Weeping Spring Sanctum Island (North)
  c.finalizeVoidShell();

  // Exit Portal & Spawn (84, 150)
  c.markClearDisc(84, 150, 6.0);
  c.add('kit_limestone_cave_den', 84, 156, Math.PI, 1.18, 'Weeping Grotto Mouth (Dungeon Exit)');
  c.add('terrain_stone_shrine_wayside', 84, 120, 0, 1.12, 'Entry Pilgrim Wayside Shrine');
  c.add('dng_prop_brazier_pillar', 78, 122, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 90, 122, 0, 0.96);
  c.add('dng_prop_dripstone_pool', 74, 116, 0.3, 1.04);
  c.add('dng_prop_dripstone_pool', 94, 116, -0.4, 1.04);

  // Echoing Cascade Lake Islet, Ferryman's Cove & Bioluminescent Terrace
  c.add('rock_river_gorge_slabs', 82, 82, 0.2, 1.25, 'Cascade Karst Outcrop', 0.02);
  c.add('dng_prop_stalagmite_spire', 87, 81, -0.4, 1.15, undefined, 0.04);
  c.add('terrain_river_rowboat', 86, 88, 0.7, 0.98, 'Sunken Pilgrim Skiff', 0.04);
  c.add('kit_river_cascade_falls', 84, 76, 0, 1.12, 'Subterranean Karst Falls', 0.04);
  c.add('terrain_river_rowboat', 23, 81, 1.1, 0.98, 'Beached Ferryman Skiff', 0.04);
  c.add('prop_wooden_dock_pier', 30, 82, Math.PI / 2, 1.0, 'Drowned Ferryman Dock');
  c.add('prop_crates_barrels_cluster', 34, 74, 0.3, 1.02);
  c.add('terrain_loot_chest', 35, 70, 0.8, 1.0, 'Ferryman Toll Strongbox');
  // East Bioluminescent Travertine Terrace
  c.add('dng_prop_dripstone_pool', 138, 62, 0.2, 1.15, 'Luminous Travertine Pool');
  c.add('dng_prop_dripstone_pool', 144, 56, -0.5, 1.04);
  c.add('dng_prop_glow_fungi_cluster', 131, 66, 0.6, 1.15);
  c.add('dng_prop_glow_fungi_cluster', 143, 68, -0.4, 1.12);
  c.add('terrain_stone_shrine_wayside', 126, 39, -1.1, 1.08, 'Drowned Wayside Shrine');
  c.add('terrain_loot_chest', 129, 44, -1.0, 1.0, 'Pilgrim Offering Chest');

  // Colonnade & Three Subterranean River Crossings -> Weeping Spring Island
  c.addColonnadePairs(74, 48, 94, 48, 3, 5.2, 'dng_prop_ruined_stone_pillar', 1.05);
  c.addBridge(84, 34, Math.PI / 2, 1.38, 'Weeping Spring Arch Bridge');
  c.addCatwalk(62, 34, Math.PI / 2, 1.14, 'West Grotto Catwalk');
  c.addCatwalk(106, 34, Math.PI / 2, 1.14, 'East Grotto Catwalk');
  c.add('dng_prop_brazier_pillar', 80, 40, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 88, 40, 0, 0.96);
  c.add('kit_standing_stone_ring', 68, 18, 0.3, 1.02);
  c.add('dng_prop_stalagmite_spire', 100, 17, -0.4, 1.18);

  // Hearth-Stone #4 Sanctum Island (North)
  c.addHearthSanctum(84, 14, 4, 'Hearth-Stone #4 (Weeping Spring Sanctum)');
  c.add('terrain_loot_chest', 98, 15, -1.1, 1.0, 'Tainted Ford Relic Coffer');

  // Lights
  for (const [hex, lx, lz, int, d, fl] of [
    [0x38bdf8, 84, 148, 16, 20, false], [0xffb454, 84, 120, 18, 22, true], [0x22d3ee, 84, 84, 24, 28, false],
    [0x7dd3fc, 28, 78, 18, 22, false], [0x2de2e6, 138, 62, 22, 24, false], [0x7dd3fc, 42, 46, 16, 20, false],
    [0xffb454, 124, 42, 18, 20, true], [0x38bdf8, 84, 48, 18, 22, false], [0x22d3ee, 84, 34, 18, 20, false],
    [0x38e8ff, 84, 16, 22, 24, false],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.1, lz, int, d, fl);

  // Pickups
  c.addPickup({ id: 'pk_grotto_herb', kind: 'herb', x: 39, z: 44, label: 'Mist-Bank Ironroot', itemId: 'mat_ironroot', qty: 2 });
  c.addPickup({ id: 'pk_grotto_shrine', kind: 'inspect', x: 122, z: 39, label: 'Mossy Pilgrim Inscription', inspectText: 'The Weeping River draws its warmth from the fourth hearth-stone buried beneath the cascade.', clueText: 'Wraiths gather where the Black Hearth Coven fouled the underground spring of Hearth-Stone #4.' });
  c.addPickup({ id: 'pk_grotto_cabinet', kind: 'loot', x: 80, z: 117, yaw: 0.2, fixture: 'shrine_cabinet', label: 'Pilgrim Votive Cabinet', gold: 28, itemId: 'con_elixir_saint', qty: 1 });
  c.addPickup({ id: 'pk_grotto_cove_coffer', kind: 'loot', x: 32, z: 77, yaw: 0.5, fixture: 'chest_coffer', label: 'Sunken Toll Coffer', gold: 32, itemId: 'con_spiced_wine', qty: 1 });
  c.addPickup({ id: 'pk_grotto_terrace_herb', kind: 'herb', x: 135, z: 58, label: 'Travertine Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });
  c.addPickup({ id: 'pk_grotto_colonnade_note', kind: 'inspect', x: 78, z: 48, label: 'Submerged Roman Milestone', inspectText: 'Latin numerals mark the spring as Aqua Calida — warmed from beneath by the fourth hearth.' });
  c.addPickup({ id: 'pk_grotto_island_lectern', kind: 'loot', x: 72, z: 16, yaw: 0.4, fixture: 'lectern', label: 'Spring-Keeper Votive Lectern', gold: 36, itemId: 'con_hearth_salve', qty: 1 });
  c.addPickup({ id: 'pk_grotto_ore', kind: 'ore', x: 141, z: 66, label: 'Calcite Silver Nodule', itemId: 'mat_roman_silver_ore', qty: 1 });

  // Enemies & critters (includes Weeping River Wraith!)
  c.add('enemy_river_wraith', 80, 116, 0.3, 1.0, 'Wayside Mist Wraith');
  c.add('enemy_river_wraith', 64, 84, 0.5, 1.0, 'Cascade Mist Wraith');
  c.add('enemy_river_wraith', 104, 84, -0.5, 1.0, 'East Bank Wraith');
  c.add('enemy_crypt_ghoul', 33, 76, 0.4, 1.0, 'Drowned Ferryman Ghoul');
  c.add('enemy_river_wraith', 42, 46, 0.4, 1.0, 'West Bank Apparition');
  c.add('enemy_coven_acolyte', 136, 62, -0.5, 1.0, 'Travertine Coven Ritualist');
  c.add('enemy_coven_acolyte', 122, 43, -0.6, 1.0, 'Grotto Shrine Ritualist');
  c.add('enemy_abbey_penitent', 84, 48, 0.0, 1.0, 'Drowned Colonnade Penitent');
  c.add('enemy_river_wraith', 80, 19, 0.3, 1.08, 'Weeping River Wraith');
  c.add('enemy_river_wraith', 88, 19, -0.3, 1.0, 'Drowned Spring Wraith');
  c.add('enemy_coven_acolyte', 84, 21, 0.0, 1.0, 'Stream-Poisoning Cultist');
  c.add('animal_wood_spider', 98, 92, -0.4, 1.0, 'Grotto Spider');
  c.add('animal_town_rat', 56, 86, 0.5, 1.0, 'Riverbank Rat');

  c.addRimProps(['rock_river_gorge_slabs', 'rock_mossy_forest_boulders', 'rock_limestone_spire_crag'], 6.2, 0.78, [0.95, 1.32], 44);
  c.addEdgeDecor(['dng_prop_stalagmite_spire', 'dng_prop_dripstone_pool', 'dng_prop_glow_fungi_cluster', 'dng_prop_ruined_stone_pillar', 'foliage_river_reeds_lilies', 'foliage_woodland_fern_moss_cluster', 'dng_prop_brazier_pillar'], 5.2, 0.70, [0.88, 1.18], 47, 5);
  c.addHallIslands(['dng_prop_stalagmite_spire', 'dng_prop_dripstone_pool', 'dng_prop_glow_fungi_cluster', 'dng_prop_ruined_stone_pillar', 'dng_prop_brazier_pillar', 'foliage_river_reeds_lilies'], 7.0, 0.56, [0.90, 1.16], 49);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 150,
    region: {
      id: 'dungeon_river_grotto', zone: 'dungeon_river_grotto', badge: 'Hearth #4 • 168×168', accent: '#06b6d4',
      name: 'Drowned River Grotto', chunks: 'Subterranean Cavern IV', spawnX: 84, spawnZ: 150,
      cam: { x: 84, y: 1.0, z: 147, dist: 24, yaw: 0.25, pitch: 0.52 },
      summary: 'Expansive subterranean karst river grotto with glowing cascade lakes, drowned pilgrim shrines, shipwrecked ferryman coves, travertine terraces, and Weeping Spring Island housing Hearth-Stone #4.',
      clues: 'Cross the Weeping Spring Arch Bridge to cleanse Hearth-Stone #4 and calm the river spirits.',
    },
  };
}

// =========================================================================
// 5. ROMAN SILVER MINES CAVERN (168×168 — Hearth-Stone #5, Old Roman Silver Mines)
//    - ZERO brick flooring (pure packed cave dirt tt=5 & dark slate tt=7!)
//    - 100% port-snapped multi-branch minecart railway (~45+ connected segments!)
//    - Deliberate silver ore pockets (5 ore veins total — ZERO wall-crystal spam!)
// =========================================================================
function buildSilverMinesDungeon() {
  const c = createCanvas('dungeon_mines', 'Roman Silver Mines Cavern', 505, 0.06);
  // 14 Named Wings: South Timbered Adit -> Long Main Roman Haulage Way (timber shoring arches + port-snapped rails)
  // -> Central Switchyard Cavern -> Miners' Underground Mess Camp -> West Winch, Crane & Assay Stope (NW Switch #1 branch)
  // -> SW Abandoned Tool Gallery -> East Argentite Drift & Ore Chute (East Drift + Switch #2 branch) -> SE Flooded Pit
  // -> North Switchyard & Deep Sump Crossing (Stone Bridge + Timber Catwalk) -> Grand Roman Colonnade Hall -> Deep Silver Sanctum
  c.carveEllipse(84, 150, 14, 10, 5, 0.12, 7);    // 1. South Timbered Adit Entry
  c.carveCorridor([[84, 148], [84, 62]], 5.4, 5, 0.10, 7); // Main Roman Haulage Gallery!
  c.carveEllipse(84, 122, 16, 12, 5, 0.13, 7);    // 2. South Switchyard & Foremen's Camp
  c.carveEllipse(84, 90, 17, 13, 5, 0.14, 7);     // 3. Central Cross-Drift Junction
  // West Wing: NW Assay Drift (follows Switch #1 diagonal!) -> West Winch & Assay Stope + SW Tool Gallery
  c.carveCorridor([[84, 136], [54, 106], [34, 96]], 4.8, 5, 0.12, 7);
  c.carveEllipse(30, 92, 17, 14, 7, 0.14, 5);     // 4. West Winch & Assay Stope
  c.carveCorridor([[30, 106], [34, 126], [68, 124]], 4.4, 5, 0.14, 7);
  c.carveEllipse(38, 126, 13, 10, 5, 0.14, 7);    // 5. SW Miners' Mess & Tool Gallery
  c.carveCorridor([[30, 80], [36, 56], [56, 46]], 4.4, 7, 0.14, 5);
  c.carveEllipse(38, 54, 13, 10, 7, 0.15, 5);     // 6. NW Collapsed Ore Stope
  // East Wing: East Argentite Haulage Drift (horizontal E-W off Central Junction at z=90) -> East Argentite Stope + NE Sump Spur
  c.carveCorridor([[92, 90], [134, 90]], 4.8, 5, 0.10, 7);
  c.carveEllipse(136, 84, 17, 15, 7, 0.15, 5);    // 7. East Argentite Excavation Stope
  c.carveCorridor([[100, 120], [128, 118], [136, 98]], 4.4, 5, 0.14, 7);
  c.carveEllipse(132, 118, 13, 10, 7, 0.15, 5);   // 8. SE Timber-Cutters Gallery
  c.carveCorridor([[136, 70], [128, 50], [108, 44]], 4.4, 7, 0.14, 5);
  c.carveEllipse(128, 48, 13, 10, 7, 0.15, 5);    // 9. NE Flooded Ore Pocket
  // Subterranean Flooded Sump Crossing at z=58
  c.carveEllipse(84, 58, 28, 10, 7, 0.14, 5);     // 10. Flooded Sump Crossing
  c.carveWaterStrip([[58, 58], [110, 58]], 2.2);
  // Dry bank abutments for Stone Bridge (x=84) & East Catwalk (x=100)
  c.carveRect(82, 61, 86, 68, 5); c.carveRect(82, 48, 86, 55, 7);
  c.carveRect(98, 61, 102, 68, 5); c.carveRect(98, 48, 102, 55, 7);
  // North Grand Roman Colonnade Hall -> Deep Silver Hearth Sanctum
  c.carveEllipse(84, 38, 24, 13, 7, 0.12, 5);     // 11. Grand Roman Colonnade Hall
  c.carveCorridor([[50, 44], [64, 38]], 4.6, 7, 0.12, 5);
  c.carveCorridor([[118, 44], [104, 38]], 4.6, 7, 0.12, 5);
  c.carveCorridor([[84, 27], [84, 18]], 5.6, 7, 0.08, 5);
  c.carveEllipse(84, 15, 19, 11, 7, 0.12, 5);     // 12. Deep Silver Sanctum (North)
  // === 100% PORT-SNAPPED MAIN HAULAGE RAILWAY (Heading North, theta = Math.PI) ===
  // Place railway first, then carve generous 5.6m-halfwidth drifts strictly along every rail segment BEFORE finalizeVoidShell()
  // so NO rail or switch can ever clip a cavern wall!
  const p0 = [84, 155.88];
  const p1 = c.addRailChain(p0[0], p0[1], Math.PI, 5, 'Main Haulage Rail');
  const sw1 = c.addRailSwitch(p1[0], p1[1], Math.PI, 'Assay Drift Switch');
  // NW Assay Spur off Switch #1 -> 12 connected straight rails all the way into the West Winch Chamber!
  const sw1DiagEnd = c.addRailChain(sw1.diag[0], sw1.diag[1], sw1.spurYaw, 12, 'Assay Spur Rail');
  c.carveCorridor([sw1.diag, sw1DiagEnd, [32, 94]], 5.6, 5, 0.10, 7);
  c.carveEllipse(sw1DiagEnd[0], sw1DiagEnd[1], 10, 9, 5, 0.12, 7);
  c.add('terrain_mine_cart_crystals', sw1DiagEnd[0] - Math.sin(sw1.spurYaw) * 1.46, sw1DiagEnd[1] - Math.cos(sw1.spurYaw) * 1.46, sw1.spurYaw - Math.PI / 2, 0.94, 'Assay Sample Mine Cart', FLOOR_H + 0.14);
  // Mainline continues North -> 12 straight rails -> Switch #2 (NW Sump Siding) -> 9 rails straight to Sump Bridgehead!
  const p2 = c.addRailChain(sw1.straight[0], sw1.straight[1], Math.PI, 12, 'Mid Haulage Rail');
  const sw2 = c.addRailSwitch(p2[0], p2[1], Math.PI, 'Central Haulage Switch');
  const sw2DiagEnd = c.addRailChain(sw2.diag[0], sw2.diag[1], sw2.spurYaw, 3, 'Central Siding Rail');
  c.carveCorridor([sw2.diag, sw2DiagEnd], 5.4, 5, 0.10, 7);
  c.carveEllipse(sw2DiagEnd[0], sw2DiagEnd[1], 9, 8, 5, 0.12, 7);
  c.add('terrain_mine_cart_crystals', sw2DiagEnd[0] - Math.sin(sw2.spurYaw) * 1.46, sw2DiagEnd[1] - Math.cos(sw2.spurYaw) * 1.46, sw2.spurYaw - Math.PI / 2, 0.94, 'Loaded Ore Wagon', FLOOR_H + 0.14);
  const p3 = c.addRailChain(sw2.straight[0], sw2.straight[1], Math.PI, 9, 'Deep Haulage Rail');
  c.carveCorridor([p0, p3], 5.6, 5, 0.08, 7);

  // === 100% PORT-SNAPPED EAST ARGENTITE DRIFT RAILWAY (Heading East, theta = Math.PI/2) ===
  const eStart = [93.2, 90.0];
  const eMid = c.addRailChain(eStart[0], eStart[1], Math.PI / 2, 9, 'East Drift Rail');
  const sw3 = c.addRailSwitch(eMid[0], eMid[1], Math.PI / 2, 'Argentite Pocket Switch');
  const sw3DiagEnd = c.addRailChain(sw3.diag[0], sw3.diag[1], sw3.spurYaw, 4, 'Silver Vein Spur');
  c.carveCorridor([sw3.diag, sw3DiagEnd], 5.2, 7, 0.10, 5);
  c.add('terrain_mine_cart_crystals', sw3DiagEnd[0] - Math.sin(sw3.spurYaw) * 1.46, sw3DiagEnd[1] - Math.cos(sw3.spurYaw) * 1.46, sw3.spurYaw - Math.PI / 2, 0.94, 'Loaded Silver Cart', FLOOR_H + 0.14);
  const eEnd = c.addRailChain(sw3.straight[0], sw3.straight[1], Math.PI / 2, 3, 'Chute Spur Rail');
  c.carveCorridor([eStart, eEnd], 5.4, 5, 0.08, 7);
  c.finalizeVoidShell();

  // Exit Portal & Protected Spawn (84, 152)
  c.markClearDisc(84, 152, 6.0);
  c.add('terrain_mine_entrance', 84, 157.2, Math.PI, 1.24, 'Roman Mine Adit (Dungeon Exit)');

  // Dramatic Timber Shoring Arches framing the main haulage gallery & east drift!
  c.addTimberArchSeries(84, 150, 84, 139, 7.0, 1.05);
  c.addTimberArchSeries(84, 114, 84, 68, 9.0, 1.05);
  c.addTimberArchSeries(96, 90, 122, 90, 8.5, 1.04);
  c.addTimberArchSeries(34, 126, 68, 124, 9.5, 1.02);

  // Miners' Underground Mess Camp, West Assay/Winch Stope & East Argentite Pocket
  c.addCampVignette(38, 126, 0.4, { tent: true, crates: true, label: "Miners' Mess Watchfire" });
  c.add('prop_tavern_tables_patio', 44, 122, -0.3, 0.98, 'Foreman Ration Table');
  c.add('kit_quarry_winch_crane', 22, 90, 1.2, 1.04, 'Subterranean Roman Winch');
  c.add('prop_crates_barrels_cluster', 27, 98, 0.3, 1.05, 'Assay Crucible Crates');
  c.add('terrain_loot_chest', 21, 96, 0.8, 1.0, 'Roman Assay Strongbox');
  c.add('terrain_loot_chest', 35, 50, 0.7, 1.0, 'Collapsed Stope Strongbox');

  // Deliberate silver ore pockets: ONLY 5 ore veins across the entire 168×168 mine (ZERO crystal wall spam!)
  c.add('prop_mine_ore_vein', 142, 79, -1.1, 1.08, 'Deep Argentite Silver Vein');
  c.add('prop_mine_ore_vein', 144, 86, -1.6, 1.05, 'Exposed Galena Ore Seam');
  c.add('prop_mine_ore_vein', 139, 92, 2.4, 1.02, 'Roman Pick-Scarred Vein');
  c.add('prop_mine_ore_vein', 132, 46, -1.3, 1.04, 'Sump-Side Argentite Pocket');
  c.add('prop_mine_ore_vein', 35, 56, 0.9, 1.02, 'West Drift Silver Seam');
  c.add('kit_mine_scaffolding_chute', 134, 96, Math.PI, 1.02, 'Underground Ore Chute');
  c.add('prop_woodpile_shed', 132, 120, -0.5, 1.04, 'Shoring Timber Stockpile');
  c.add('terrain_loot_chest', 136, 114, -1.2, 1.0, 'Timber-Cutter Pay Coffer');

  // Flooded Sump Bridges & Grand Roman Colonnade Hall
  c.addBridge(84, 58, Math.PI / 2, 1.38, 'Roman Sump Stone Bridge');
  c.addCatwalk(100, 58, Math.PI / 2, 1.12, 'East Sump Timber Catwalk');
  c.add('dng_mine_roman_colonnade', 70, 38, Math.PI / 2, 1.0, 'West Roman Arcade');
  c.add('dng_mine_roman_colonnade', 98, 38, -Math.PI / 2, 1.0, 'East Roman Arcade');
  c.addColonnadePairs(84, 46, 84, 24, 4, 5.2, 'dng_prop_brazier_pillar', 0.96);
  c.add('dng_prop_ruined_stone_pillar', 76, 30, 0, 1.05);
  c.add('dng_prop_ruined_stone_pillar', 92, 30, 0, 1.05);

  // Hearth-Stone #5 Sanctum (North)
  c.addHearthSanctum(84, 13, 5, 'Hearth-Stone #5 (Deep Silver Sanctum)');
  c.add('terrain_loot_chest', 95, 14, -1.2, 1.0, 'Roman Paymaster Chest');

  // Atmospheric Lights
  for (const [hex, lx, lz, int, d, fl] of [
    [0xffa43b, 84, 148, 18, 22, true], [0xff9c38, 84, 122, 18, 22, true], [0xffa43b, 84, 90, 18, 22, true],
    [0xffb454, 30, 92, 18, 22, true], [0xffa842, 38, 126, 18, 20, true], [0x38bdf8, 136, 84, 20, 22, false],
    [0xffa43b, 132, 118, 16, 20, true], [0x38bdf8, 38, 54, 16, 20, false], [0x38bdf8, 128, 48, 16, 20, false],
    [0x22d3ee, 84, 58, 18, 22, false], [0xffa43b, 84, 38, 20, 24, true], [0x38e8ff, 84, 15, 22, 24, false],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.2, lz, int, d, fl);

  // Pickups (preserving pk_book_07 & pk_ore_cavern + new exploration fixtures!)
  c.addPickup({ id: 'pk_book_07', kind: 'book', x: 33, z: 86, yaw: 0.4, fixture: 'study_table', label: "Miner's Assay Table", bookId: 'book_07_miner_confession' });
  c.addPickup({ id: 'pk_ore_cavern', kind: 'ore', x: 138, z: 81, label: 'Pure Argentite Vein', itemId: 'mat_roman_silver_ore', qty: 2 });
  c.addPickup({ id: 'pk_mines_bench', kind: 'loot', x: 42, z: 129, yaw: 0.3, fixture: 'workbench', label: 'Timber-Crew Toolbench', gold: 28, itemId: 'mat_pyrenean_iron', qty: 2 });
  c.addPickup({ id: 'pk_mines_larder', kind: 'loot', x: 91, z: 120, yaw: -0.4, fixture: 'larder', label: 'Switchyard Ration Crate', gold: 24, itemId: 'con_spiced_wine', qty: 1 });
  c.addPickup({ id: 'pk_mines_nw_ore', kind: 'ore', x: 37, z: 54, label: 'West Drift Silver Chunk', itemId: 'mat_roman_silver_ore', qty: 1 });
  c.addPickup({ id: 'pk_mines_ne_coffer', kind: 'loot', x: 126, z: 45, yaw: -0.4, fixture: 'chest_coffer', label: 'Roman Engineer Strongbox', gold: 38, itemId: 'con_hearth_salve', qty: 1 });
  c.addPickup({ id: 'pk_mines_colonnade_note', kind: 'inspect', x: 78, z: 38, label: 'Roman Legionary Relief', inspectText: 'Carved in Latin: "Legio VII sealed the fifth warm stone beneath the silver gallery."' });
  c.addPickup({ id: 'pk_mines_se_bench', kind: 'loot', x: 128, z: 115, yaw: 0.2, fixture: 'workbench', label: 'Carpentry Sawhorse', gold: 26, itemId: 'mat_mountain_pine_resin', qty: 2 });

  // Enemies & critters (preserving enemy_crypt_ghoul for E2E Check #5!)
  c.add('enemy_skeletal_miner', 84, 122, 0.0, 1.0, 'Risen Roman Miner');
  c.add('enemy_plague_rat', 79, 104, 0.4, 1.0, 'Blighted Mine Rat');
  c.add('enemy_skeletal_miner', 86, 88, -0.3, 1.0, 'Switchyard Pickman');
  c.add('enemy_crypt_ghoul', 33, 94, 0.5, 1.0, 'Assay Drift Ghoul');
  c.add('enemy_skeletal_miner', 38, 124, 0.4, 1.0, 'Mess-Hall Skeletal Miner');
  c.add('enemy_giant_spider', 38, 54, 0.3, 1.02, 'West Stope Web-Spinner');
  c.add('enemy_skeletal_miner', 132, 85, -0.7, 1.0, 'Argentite Pickman');
  c.add('enemy_giant_spider', 130, 118, -0.5, 1.0, 'Timber-Gallery Spider');
  c.add('enemy_crypt_ghoul', 128, 48, -0.4, 1.0, 'Sump-Pocket Ghoul');
  c.add('enemy_crypt_ghoul', 78, 39, 0.3, 1.0, 'Colonnade Catacomb Ghoul');
  c.add('enemy_crypt_ghoul', 90, 39, -0.4, 1.0, 'Sump-Stalking Ghoul');
  c.add('enemy_skeletal_miner', 81, 18, 0.2, 1.04, 'Centurion Mine-Overseer');
  c.add('enemy_coven_acolyte', 87, 18, -0.3, 1.0, 'Deep-Vein Coven Overseer');
  c.add('animal_town_rat', 88, 130, -0.3, 1.0, 'Mine Tunnel Rat');
  c.add('animal_wood_spider', 56, 108, 0.6, 1.0, 'Timber Drift Spider');

  c.addRimProps(['rock_jagged_slate_ridge', 'rock_split_cleft_boulder', 'rock_scree_talus_pile'], 6.5, 0.76, [0.95, 1.30], 55);
  c.addEdgeDecor(['dng_prop_stalagmite_spire', 'dng_prop_ruined_stone_pillar', 'prop_crates_barrels_cluster', 'prop_woodpile_shed', 'prop_dungeon_rubble_bones', 'dng_prop_brazier_pillar', 'dng_prop_glow_fungi_cluster'], 5.6, 0.62, [0.88, 1.15], 59, 5);
  c.addHallIslands(['dng_prop_ruined_stone_pillar', 'dng_prop_stalagmite_spire', 'prop_crates_barrels_cluster', 'dng_prop_brazier_pillar', 'prop_dungeon_rubble_bones'], 7.8, 0.48, [0.90, 1.14], 61);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 152,
    region: {
      id: 'dungeon_mines', zone: 'dungeon_mines', badge: 'Hearth #5 • 168×168', accent: '#64748b',
      name: 'Roman Silver Mines Cavern', chunks: 'Subterranean Cavern V', spawnX: 84, spawnZ: 152,
      cam: { x: 84, y: 1.0, z: 149, dist: 24, yaw: 0.32, pitch: 0.52 },
      summary: 'Vast multi-drift Roman silver mine with packed earthen haulage ways, timber shoring frames, a 45-segment port-snapped minecart railway network, deliberate argentite pockets, flooded sump crossings, and Hearth-Stone #5.',
      clues: 'Follow the timbered Roman haulage railway north across the flooded sump to reach the Deep Silver Sanctum.',
    },
  };
}

// =========================================================================
// 6. UNDERCROFT OF SAINTE-CROIX (168×168 — Hearth-Stone #6, Sunken Abbey)
// =========================================================================
function buildAbbeyCrypt() {
  const c = createCanvas('dungeon_abbey_crypt', 'Undercroft of Sainte-Croix', 606, -2.0);
  // 13 Named Gothic Architectural Halls + Dramatic Eastern Earthen Cave-In Breach:
  // South Narthex -> Grand Six-Bay Pillared Nave -> Central Choir Crossing -> West Martyr Ossuary & Cloister Walk
  // -> SW Scriptorium Crypt -> NW Abbot's Reliquary Chapel -> East Collapsed Earthen Breach Grotto (natural karst cave-in!)
  // -> NE Sunken Stalagmite Sinkhole -> North Transept & Elevated Choir Apse (+0.85m) -> Rose-Window High Apse (#6)
  c.carveRect(70, 138, 98, 156, 6, 3);            // 1. South Narthex Entry
  c.carveRect(76, 98, 92, 140, 6, 0);             // 2. Grand Six-Bay Pillared Nave
  c.markLane([[84, 152], [84, 78]], 3.2);
  c.carveRect(66, 70, 102, 100, 6, 3);            // 3. Central Choir Crossing
  // West Gothic Wing: Cloister Arcade, Martyr Ossuary & Abbot's Chapel
  c.carveRect(26, 80, 68, 92, 6, 0);              // West Transept Walk
  c.carveRect(18, 90, 42, 126, 6, 2);             // 4. SW Cloister Scriptorium Vault
  c.carveRect(40, 112, 78, 122, 6, 0);            // South Cloister Return Loop
  c.carveRect(16, 46, 44, 82, 6, 2);              // 5. West Martyr Ossuary Gallery
  c.carveRect(24, 24, 54, 48, 6, 2);              // 6. NW Abbot's Reliquary Chapel
  c.carveRect(52, 32, 78, 44, 6, 0);              // North-West Choir Ambulatory
  // East Wing: Dramatic Collapsed Earthen Breach (contrasting natural dirt/slate cave-in!)
  c.carveCorridor([[100, 86], [122, 88], [136, 82]], 5.0, 5, 0.16, 7);
  c.carveEllipse(138, 78, 17, 15, 7, 0.18, 5);    // 7. East Collapsed Breach Grotto
  c.carveCorridor([[136, 92], [134, 114], [116, 120], [92, 118]], 4.4, 5, 0.16, 7);
  c.carveEllipse(130, 116, 13, 10, 5, 0.16, 7);   // 8. SE Sunken Cistern Breach
  c.carveCorridor([[138, 64], [132, 42], [114, 34]], 4.6, 7, 0.16, 5);
  c.carveEllipse(128, 38, 14, 11, 7, 0.17, 5);    // 9. NE Karst Sinkhole Vault
  c.carveCorridor([[116, 36], [94, 38]], 4.6, 6, 0.08, 7);
  // North Choir Approach -> Elevated Rose-Window High Apse (+0.85m via smooth Gothic ramp!)
  c.carveRect(76, 42, 92, 72, 6, 0);              // 10. North Choir Approach
  c.carveRamp(84, 46, 84, 34, 5.2, FLOOR_H, FLOOR_H + 0.85, 6);
  c.carveRect(62, 10, 106, 35, 6, 4, 6, FLOOR_H + 0.85); // 11. Rose-Window High Apse (+0.85m)
  c.finalizeVoidShell();

  // Exit Gate & Protected Spawn (84, 150)
  c.markClearDisc(84, 150, 6.0);
  c.add('dng_crypt_south_gate_wall', 84, 156.5, Math.PI, 1.12, 'Abbey Undercroft Stairs (Dungeon Exit)');
  c.addColonnadePairs(84, 136, 84, 102, 5, 5.2, 'dng_crypt_chained_pillar', 0.98);
  c.addColonnadePairs(84, 132, 84, 106, 3, 5.2, 'dng_prop_brazier_pillar', 0.96);
  c.addColonnadePairs(84, 94, 84, 74, 3, 9.5, 'dng_prop_ruined_stone_pillar', 1.08);
  c.add('dng_prop_brazier_pillar', 74, 92, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 94, 92, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 74, 76, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 94, 76, 0, 0.98);

  // West Martyr Ossuary & Cloister Architecture
  for (const oz of [54, 64, 74]) c.add('dng_prop_ossuary_niche_wall', 18.2, oz, Math.PI / 2, 1.0);
  for (const oz of [98, 108, 118]) c.add('dng_prop_ossuary_niche_wall', 20.2, oz, Math.PI / 2, 1.0);
  c.add('terrain_abbey_graves', 30, 68, 0, 1.04, 'Martyr Reliquary Sarcophagus');
  c.add('terrain_abbey_graves', 30, 56, 0, 1.04, 'Deacon Sarcophagus');
  c.add('kit_iron_cemetery_fence', 36, 62, Math.PI / 2, 1.0);
  c.add('terrain_crypt_altar', 38, 30, 0, 1.05, "Abbot's Reliquary Altar");
  c.add('terrain_loot_chest', 27, 29, 0.7, 1.0, 'Sainte-Croix Martyr Strongbox');
  c.add('terrain_loot_chest', 26, 118, 0.6, 1.0, 'Scriptorium Relic Chest');

  // East Earthen Cave-In Breach Set-Pieces
  c.add('prop_dungeon_rubble_bones', 138, 78, 0.5, 1.12, 'Collapsed Masonry & Bones');
  c.add('dng_prop_stalagmite_spire', 146, 74, 0.3, 1.18);
  c.add('dng_prop_glow_fungi_cluster', 132, 84, -0.5, 1.12);
  c.add('dng_prop_dripstone_pool', 130, 116, 0.2, 1.06);
  c.add('dng_prop_stalagmite_spire', 128, 36, -0.4, 1.16);
  c.add('terrain_loot_chest', 135, 36, -1.1, 1.0, 'Sinkhole Buried Strongbox');

  // North Rose-Window High Apse
  c.add('dng_crypt_rose_apse', 84, 10.6, 0, 1.12, 'Sunken Rose-Window Apse');
  c.add('dng_crypt_wall_gallery', 73, 10.6, 0, 1.0);
  c.add('dng_crypt_wall_gallery', 95, 10.6, 0, 1.0);
  c.add('dng_prop_ossuary_niche_wall', 63.2, 22, Math.PI / 2, 1.02);
  c.add('dng_prop_ossuary_niche_wall', 104.8, 22, -Math.PI / 2, 1.02);
  c.addColonnadePairs(84, 32, 84, 18, 3, 7.6, 'dng_prop_brazier_pillar', 0.98);
  c.addColonnadePairs(84, 64, 84, 50, 3, 5.2, 'dng_crypt_chained_pillar', 0.96);

  // Hearth-Stone #6 Sanctum (North Elevated Apse)
  c.addHearthSanctum(84, 17, 6, 'Hearth-Stone #6 (Reliquary Sanctum)', true);
  c.add('terrain_loot_chest', 97, 17, -1.2, 1.0, 'Abbot Reliquary Chest');

  // Atmospheric Lights
  for (const [hex, lx, lz, int, d, fl] of [
    [0xffad42, 84, 148, 18, 22, true], [0xff9e36, 84, 118, 18, 22, true], [0xffad42, 84, 84, 22, 24, true],
    [0xf59e0b, 30, 108, 16, 20, true], [0xf59e0b, 30, 64, 18, 22, true], [0xffb454, 38, 36, 18, 20, true],
    [0x38bdf8, 138, 78, 18, 22, false], [0x22d3ee, 130, 116, 16, 20, false], [0x38bdf8, 128, 38, 16, 20, false],
    [0xffad42, 84, 56, 18, 20, true], [0xc084fc, 84, 22, 22, 24, false],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.4, lz, int, d, fl);

  // Pickups
  c.addPickup({ id: 'pk_abbey_reliquary', kind: 'loot', x: 42, z: 32, yaw: 0, fixture: 'shrine_cabinet', label: 'Sainte-Croix Reliquary Cabinet', gold: 46, itemId: 'con_elixir_saint', qty: 1, clueText: 'The monks walled Hearth-Stone #6 inside the rose-window apse when the Abbey began to sink.' });
  c.addPickup({ id: 'pk_abbey_breach_clue', kind: 'inspect', x: 134, z: 80, label: 'Collapsed Choir Wall', inspectText: 'Fresh claw marks and stone dust trail from the breach toward the central nave.', clueText: 'The Awakened Stone Gargoyle nests directly before Hearth-Stone #6 in the northern apse.' });
  c.addPickup({ id: 'pk_abbey_scriptorium', kind: 'loot', x: 26, z: 106, yaw: 0.3, fixture: 'lectern', label: 'Choir Vespers Lectern', gold: 32, itemId: 'con_hearth_salve', qty: 1 });
  c.addPickup({ id: 'pk_abbey_ossuary_note', kind: 'inspect', x: 30, z: 62, label: 'Martyr Epitaph Slab', inspectText: 'Inscribed with the names of six abbey masons who died propping up the sinking vaults.' });
  c.addPickup({ id: 'pk_abbey_se_herb', kind: 'herb', x: 126, z: 118, label: 'Breach Ironroot', itemId: 'mat_ironroot', qty: 2 });
  c.addPickup({ id: 'pk_abbey_ne_ore', kind: 'ore', x: 124, z: 38, label: 'Sinkhole Silver Seam', itemId: 'mat_roman_silver_ore', qty: 1 });
  c.addPickup({ id: 'pk_abbey_narthex_coffer', kind: 'loot', x: 74, z: 144, yaw: 0.4, fixture: 'chest_coffer', label: 'Almoner Offering Box', gold: 30, itemId: 'con_spiced_wine', qty: 1 });
  c.addPickup({ id: 'pk_abbey_apse_table', kind: 'inspect', x: 70, z: 22, yaw: 0.4, fixture: 'study_table', label: 'Abbot Ledger Desk', inspectText: 'A hurried note warns that the stone gargoyle stirs whenever the sixth hearth-stone dims.' });

  // Enemies & critters (includes Awakened Abbey Gargoyle!)
  c.add('enemy_abbey_penitent', 84, 118, 0.0, 1.0, 'Undercroft Penitent');
  c.add('enemy_abbey_penitent', 80, 86, 0.3, 1.0, 'Choir Crossing Warden');
  c.add('enemy_crypt_ghoul', 88, 82, -0.4, 1.0, 'Nave Catacomb Ghoul');
  c.add('enemy_abbey_penitent', 28, 108, 0.4, 1.0, 'Scriptorium Penitent');
  c.add('enemy_abbey_penitent', 30, 64, 0.5, 1.0, 'Ossuary Warden');
  c.add('enemy_crypt_ghoul', 38, 36, 0.2, 1.0, 'Reliquary Ghoul');
  c.add('enemy_crypt_ghoul', 138, 76, -0.5, 1.0, 'Breach Catacomb Ghoul');
  c.add('enemy_giant_spider', 130, 114, -0.3, 1.0, 'Rubble Web-Spinner');
  c.add('enemy_giant_spider', 128, 40, -0.4, 1.02, 'Sinkhole Giant Spider');
  c.add('enemy_abbey_penitent', 84, 54, 0.0, 1.02, 'Choir-Stair Penitent');
  c.add('enemy_stone_gargoyle', 84, 24, 0.0, 1.16, 'Awakened Abbey Gargoyle');
  c.add('enemy_abbey_penitent', 78, 21, 0.4, 1.02, 'Reliquary Knight');
  c.add('enemy_abbey_penitent', 90, 21, -0.4, 1.0, 'Apse Penitent');
  c.add('animal_town_rat', 78, 128, 0.4, 1.0, 'Crypt Rat');
  c.add('animal_wood_spider', 122, 88, -0.4, 1.0, 'Breach Spider');

  // Wall-flush Gothic ossuaries & alcoves along straight Abbey nave, choir & cloister walls
  for (const oz of [52, 60, 68, 76]) c.add('dng_prop_ossuary_niche_wall', 17.5, oz, Math.PI / 2, 1.0);
  for (const oz of [96, 104, 112, 120]) c.add('dng_prop_ossuary_niche_wall', 19.5, oz, Math.PI / 2, 1.0);
  for (const ox of [30, 38, 46]) c.add('dng_prop_ossuary_niche_wall', ox, 25.5, 0, 1.0);
  for (const oz of [108, 124]) { c.add('prop_crypt_wall_alcove', 77.2, oz, Math.PI / 2, 0.98); c.add('prop_crypt_wall_alcove', 90.8, oz, -Math.PI / 2, 0.98); }
  c.addRimProps(['rock_jagged_slate_ridge', 'rock_scree_talus_pile'], 5.8, 0.78, [0.88, 1.22], 66);
  c.addEdgeDecor(['dng_prop_ruined_stone_pillar', 'dng_prop_brazier_pillar', 'terrain_abbey_graves', 'prop_dungeon_rubble_bones', 'kit_iron_cemetery_fence', 'dng_prop_stalagmite_spire', 'dng_crypt_chained_pillar'], 4.4, 0.78, [0.88, 1.14], 69, 6);
  c.addHallIslands(['dng_prop_ruined_stone_pillar', 'dng_prop_brazier_pillar', 'terrain_abbey_graves', 'prop_dungeon_rubble_bones', 'dng_crypt_chained_pillar'], 5.6, 0.72, [0.90, 1.12], 71);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 150,
    region: {
      id: 'dungeon_abbey_crypt', zone: 'dungeon_abbey_crypt', badge: 'Hearth #6 • 168×168', accent: '#a855f7',
      name: 'Undercroft of Sainte-Croix', chunks: 'Subterranean Crypt VI', spawnX: 84, spawnZ: 150,
      cam: { x: 84, y: 1.0, z: 147, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Monumental Gothic undercroft beneath Sunken Abbey: pillared naves, martyr ossuaries, scriptorium cloisters, an eastern karst collapse breach, and the Awakened Gargoyle defending Hearth-Stone #6.',
      clues: 'Ascend through the Choir Crossing to the elevated Rose-Window High Apse to reclaim Hearth-Stone #6.',
    },
  };
}

// =========================================================================
// 7. BLACK HEARTH BASTION VAULTS (168×168 — Hearth-Stone #7, Watchtower Ridge)
// =========================================================================
function buildWatchtowerVault() {
  const c = createCanvas('dungeon_watchtower_vault', 'Black Hearth Bastion Vaults', 707, -2.0);
  // 13 Named Mountain-Fortress Vault Halls: South Portcullis Vestibule -> Outer Garrison & Crossbow Hall
  // -> West Inquisitor's Armory & Barracks Wing -> SW Supply Vault -> East Alchemical Ember & Ley-Forge Laboratory
  // -> SE Coven War-Room -> Twin Chasm Causeways & Central Warding Octagon -> Elevated Beacon Sanctum (+0.9m, Master Corvin!)
  c.carveRect(70, 138, 98, 156, 6, 3);            // 1. Bastion Portcullis Vestibule
  c.carveRect(76, 114, 92, 140, 7, 0);            // 2. Outer Garrison Corridor
  c.markLane([[84, 152], [84, 86]], 3.2);
  c.carveRect(64, 88, 104, 116, 6, 3);            // 3. Garrison Crossroads Hall
  // West Wing: Inquisitor's Armory, Barracks & NW Ritual Flank
  c.carveRect(28, 96, 66, 108, 7, 0);
  c.carveRect(18, 106, 44, 134, 6, 2);            // 4. SW Quartermaster Armory
  c.carveRect(18, 62, 46, 98, 6, 2);              // 5. West Garrison Barracks
  c.carveRect(24, 34, 52, 64, 7, 2);              // 6. NW Ember Cistern Chamber
  c.carveRect(50, 44, 76, 56, 7, 0);
  // East Wing: Alchemical Ember Laboratory, SE War-Room & Warlock Ward Hall
  c.carveRect(102, 96, 140, 108, 7, 0);
  c.carveRect(124, 106, 150, 134, 6, 2);          // 7. SE Coven War-Room
  c.carveRect(122, 62, 150, 98, 6, 2);            // 8. East Alchemical Ember Lab
  c.carveRect(116, 34, 144, 64, 7, 2);            // 9. NE Warlock Warding Octagon
  c.carveRect(92, 44, 118, 56, 7, 0);
  // Central Abyssal Chasm Causeway & Inner Warding Court
  c.carveRect(78, 56, 90, 90, 6, 0);              // 10. Grand Brazier Causeway
  c.carveRect(66, 42, 102, 60, 6, 3);             // 11. Inner Warding Octagon
  // Elevated North Beacon Sanctum (+0.90m via smooth fortress ramp!)
  c.carveRamp(84, 44, 84, 32, 5.2, FLOOR_H, FLOOR_H + 0.90, 6);
  c.carveRect(60, 10, 108, 33, 6, 4, 6, FLOOR_H + 0.90); // 12. Master Corvin's Beacon Sanctum
  c.finalizeVoidShell();

  // Exit Gate & Protected Spawn (84, 150)
  c.markClearDisc(84, 150, 6.0);
  c.add('dng_crypt_south_gate_wall', 84, 156.5, Math.PI, 1.12, 'Watchtower Vault Gate (Dungeon Exit)');
  c.add('kit_toll_gatehouse_arch', 84, 134, 0, 1.08, 'Bastion Portcullis Arch');
  c.addColonnadePairs(84, 132, 84, 118, 3, 5.0, 'dng_prop_brazier_pillar', 0.96);
  c.add('kit_spike_barricade', 74, 108, 0.2, 1.0);
  c.add('kit_spike_barricade', 94, 108, -0.2, 1.0);
  c.add('prop_crates_barrels_cluster', 70, 96, 0.3, 1.05);
  c.add('prop_crates_barrels_cluster', 98, 96, -0.4, 1.05);

  // West Barracks & Armory Set-Pieces
  c.addCampVignette(32, 78, 0.3, { tent: true, crates: true, label: 'Garrison Barracks Fire' });
  c.add('prop_tavern_tables_patio', 34, 118, 0.2, 1.0, 'Armory Mess Table');
  c.add('terrain_loot_chest', 24, 126, 0.7, 1.0, 'Quartermaster Weapons Strongbox');
  c.add('dng_prop_dripstone_pool', 36, 48, 0.3, 1.06, 'Ember-Quenching Cistern');
  c.add('terrain_loot_chest', 28, 42, 0.6, 1.0, 'Alchemist Reserve Strongbox');

  // East Alchemy Lab & Warlock Warding Octagon
  c.add('kit_standing_stone_ring', 130, 48, 0.25, 1.08, 'Coven Warding Circle');
  c.add('dng_prop_brazier_pillar', 124, 42, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 136, 42, 0, 0.98);
  c.add('terrain_crypt_altar', 136, 120, Math.PI, 1.04, 'Black Hearth Tactical Altar');
  c.add('terrain_loot_chest', 142, 126, -1.1, 1.0, 'War-Room Treasury Chest');
  c.add('terrain_loot_chest', 142, 74, -1.0, 1.0, 'Ley-Forge Reagent Chest');

  // Grand Brazier Causeway & Beacon Sanctum
  c.addColonnadePairs(84, 86, 84, 60, 5, 4.4, 'dng_prop_brazier_pillar', 0.96);
  c.addColonnadePairs(84, 82, 84, 64, 3, 5.2, 'dng_crypt_chained_pillar', 0.98);
  c.add('kit_standing_stone_ring', 84, 51, 0.2, 1.12, 'Inner Warding Octagon');
  c.add('dng_crypt_wall_gallery', 72, 10.8, 0, 1.02);
  c.add('dng_crypt_wall_gallery', 96, 10.8, 0, 1.02);
  c.add('dng_prop_ossuary_niche_wall', 61.2, 22, Math.PI / 2, 1.02);
  c.add('dng_prop_ossuary_niche_wall', 106.8, 22, -Math.PI / 2, 1.02);
  c.addColonnadePairs(84, 30, 84, 16, 3, 9.2, 'dng_crypt_chained_pillar', 1.02);
  c.addColonnadePairs(84, 28, 84, 16, 3, 6.4, 'dng_prop_brazier_pillar', 1.0);

  // Hearth-Stone #7 Sanctum (North Elevated Vault) + Master Corvin!
  c.addHearthSanctum(84, 16, 7, 'Hearth-Stone #7 (Black Hearth Beacon)', true);
  c.add('terrain_loot_chest', 98, 16, -1.2, 1.0, 'Bastion Sentinel Strongbox');

  // Atmospheric Lights
  for (const [hex, lx, lz, int, d, fl] of [
    [0xff7a2e, 84, 148, 18, 22, true], [0xff6b2b, 84, 102, 20, 24, true], [0xffa43b, 32, 118, 16, 20, true],
    [0xf59e0b, 32, 78, 18, 22, true], [0x38bdf8, 36, 48, 16, 20, false], [0xff7a2e, 136, 120, 18, 20, true],
    [0xf59e0b, 136, 78, 18, 22, true], [0xc048ff, 130, 48, 20, 22, false], [0xff5e1a, 84, 72, 20, 22, true],
    [0xc048ff, 84, 51, 20, 22, false], [0xff5e1a, 84, 20, 24, 26, true],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.4, lz, int, d, fl);

  // Pickups
  c.addPickup({ id: 'pk_vault_alchemy', kind: 'loot', x: 132, z: 78, yaw: -0.4, fixture: 'alchemy_table', label: 'Corvin Ember Alembic', gold: 52, itemId: 'mat_black_hearth_ember', qty: 1, clueText: 'Master Corvin distilled the seventh beacon flame below Watchtower Ridge to wake the Hollow Shepherd.' });
  c.addPickup({ id: 'pk_vault_ward', kind: 'inspect', x: 130, z: 42, label: 'Black Hearth Ward Stone', inspectText: 'Charred sigils resonate with six distant ley-lines converging on Château de Montaillou.', clueText: 'Cleansing Hearth-Stone #7 will shatter the final dry-stone seal behind Château de Montaillou.' });
  c.addPickup({ id: 'pk_vault_armory_bench', kind: 'loot', x: 26, z: 114, yaw: 0.4, fixture: 'workbench', label: 'Bastion Fletching Bench', gold: 34, itemId: 'mat_pyrenean_iron', qty: 2 });
  c.addPickup({ id: 'pk_vault_barracks_desk', kind: 'inspect', x: 38, z: 72, yaw: -0.3, fixture: 'study_table', label: 'Garrison Duty Roster', inspectText: 'Orders signed by Master Corvin command sentries to shoot any Montaillou scout on sight.' });
  c.addPickup({ id: 'pk_vault_warroom_desk', kind: 'loot', x: 132, z: 116, yaw: 0.3, fixture: 'study_table', label: 'Coven Dispatch Table', gold: 36, itemId: 'con_elixir_saint', qty: 1 });
  c.addPickup({ id: 'pk_vault_nw_herb', kind: 'herb', x: 40, z: 44, label: 'Cistern Ash-Herb', itemId: 'mat_frost_lavender', qty: 2 });
  c.addPickup({ id: 'pk_vault_octagon_coffer', kind: 'loot', x: 74, z: 51, yaw: 0.4, fixture: 'chest_coffer', label: 'Ward-Keeper Coffer', gold: 40, itemId: 'con_hearth_salve', qty: 1 });
  c.addPickup({ id: 'pk_vault_sanctum_lectern', kind: 'inspect', x: 70, z: 22, yaw: 0.4, fixture: 'lectern', label: 'Beacon Ritual Codex', inspectText: 'Seven hearths bound in ash shall unseal the subterranean cathedral beneath Montaillou.' });

  // Enemies & critters (includes Master Corvin triggering dlg_corvin_watchtower!)
  c.add('enemy_brigand_archer', 78, 106, 0.2, 1.0, 'Vault Crossbow Sentry');
  c.add('enemy_brigand_archer', 90, 106, -0.2, 1.0, 'Garrison Marksman');
  c.add('enemy_brigand', 84, 96, 0.0, 1.02, 'Bastion Halberdier');
  c.add('enemy_brigand', 32, 118, 0.4, 1.0, 'Quartermaster Guard');
  c.add('enemy_brigand_archer', 32, 82, 0.3, 1.0, 'Barracks Crossbowman');
  c.add('enemy_coven_acolyte', 36, 50, 0.4, 1.0, 'Cistern Ember Acolyte');
  c.add('enemy_coven_acolyte', 136, 118, -0.4, 1.0, 'War-Room Ritualist');
  c.add('enemy_coven_witch', 136, 80, -0.5, 1.02, 'Ember Alchemist Witch');
  c.add('enemy_coven_acolyte', 130, 50, -0.5, 1.0, 'Ward Hall Ritualist');
  c.add('enemy_coven_acolyte', 84, 54, 0.0, 1.02, 'Octagon Flame-Bearer');
  c.add('enemy_coven_warlock', 84, 23, 0.0, 1.12, 'Master Corvin (Black Hearth Warlock)');
  c.add('enemy_coven_acolyte', 78, 21, 0.4, 1.0, 'Beacon Chanter Acolyte');
  c.add('enemy_coven_acolyte', 90, 21, -0.4, 1.0, 'Black Hearth Zealot');
  c.add('animal_town_rat', 80, 124, 0.3, 1.0, 'Bastion Cellar Rat');
  c.add('animal_wood_spider', 124, 62, -0.4, 1.0, 'Vault Spider');

  // Wall-flush fortress alcoves & ossuary bays along straight bastion walls
  for (const oz of [70, 80, 90]) { c.add('prop_crypt_wall_alcove', 19.2, oz, Math.PI / 2, 0.98); c.add('prop_crypt_wall_alcove', 148.8, oz, -Math.PI / 2, 0.98); }
  for (const oz of [112, 122]) { c.add('dng_prop_ossuary_niche_wall', 19.2, oz, Math.PI / 2, 0.98); c.add('dng_prop_ossuary_niche_wall', 148.8, oz, -Math.PI / 2, 0.98); }
  c.addRimProps(['rock_jagged_slate_ridge', 'rock_limestone_spire_crag'], 5.6, 0.80, [0.90, 1.22], 77);
  c.addEdgeDecor(['dng_prop_brazier_pillar', 'dng_prop_ruined_stone_pillar', 'prop_crates_barrels_cluster', 'kit_spike_barricade', 'prop_dungeon_rubble_bones', 'dng_crypt_chained_pillar'], 4.3, 0.82, [0.88, 1.14], 79, 6);
  c.addHallIslands(['dng_prop_ruined_stone_pillar', 'dng_prop_brazier_pillar', 'dng_crypt_chained_pillar', 'prop_crates_barrels_cluster', 'prop_dungeon_rubble_bones'], 5.4, 0.76, [0.90, 1.12], 81);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 150,
    region: {
      id: 'dungeon_watchtower_vault', zone: 'dungeon_watchtower_vault', badge: 'Hearth #7 • 168×168', accent: '#f97316',
      name: 'Black Hearth Bastion Vaults', chunks: 'Subterranean Vault VII', spawnX: 84, spawnZ: 150,
      cam: { x: 84, y: 1.0, z: 147, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Deep subterranean mountain-fortress beneath Watchtower Ridge: portcullis garrisons, inquisitor armories, alchemical ember labs, warded octagons, and Master Corvin guarding Hearth-Stone #7.',
      clues: 'Advance across the Grand Brazier Causeway to confront Master Corvin and cleanse the seventh Hearth-Stone.',
    },
  };
}

// =========================================================================
// 8. MONTAILLOU SUNKEN CATACOMBS (168×168 — Convergence Obelisk #99, Climax)
// =========================================================================
function buildMontaillouCrypt() {
  const c = createCanvas('dungeon_crypt', 'Montaillou Sunken Catacombs', 808, 0.06);
  // 15 Named Climax Mega-Catacomb Halls:
  // South Fortress Gate -> Processional Narthex -> Outer Catacomb Labyrinth -> West Cloister of the Perfecti
  // -> SW Cathar Vault -> East Ossuary of the Inquisitors -> SE Sunken Reliquary -> Stygian Cistern Crossings
  // (twin stone bridges over dark subterranean water!) -> Central Hall of the Seven Hearths (Father Bernard's Lectern +
  // twin kindlable Crypt Braziers!) -> NW Penitent Gallery & NE Ash-Choir -> Abyssal Chained Causeway
  // -> Elevated Convergence Rose-Window Cathedral (+0.95m, The Hollow Shepherd & Convergence Obelisk #99!)
  c.carveRect(70, 140, 98, 158, 6, 3);            // 1. South Fortress Gate Vestibule
  c.carveRect(76, 114, 92, 142, 6, 0);            // 2. Processional Narthex
  c.markLane([[84, 154], [84, 72]], 3.2);
  c.carveRect(66, 98, 102, 116, 6, 2);            // 3. Outer Catacomb Crossing
  // West Cloister of the Perfecti (multi-room loop)
  c.carveRect(22, 102, 68, 112, 6, 0);
  c.carveRect(16, 110, 42, 138, 6, 2);            // 4. SW Cathar Archive Vault
  c.carveRect(16, 66, 42, 104, 6, 2);             // 5. West Cloister of the Perfecti
  c.carveRect(24, 38, 52, 68, 6, 2);              // 6. NW Penitent Sarcophagus Gallery
  c.carveRect(50, 46, 76, 56, 6, 0);
  // East Ossuary of the Inquisitors (multi-room loop)
  c.carveRect(100, 102, 146, 112, 6, 0);
  c.carveRect(126, 110, 152, 138, 6, 2);          // 7. SE Sunken Reliquary Vault
  c.carveRect(126, 66, 152, 104, 6, 2);           // 8. East Ossuary of the Inquisitors
  c.carveRect(116, 38, 144, 68, 6, 2);            // 9. NE Ash-Choir Ossuary
  c.carveRect(92, 46, 118, 56, 6, 0);
  // Stygian Cistern Crossing at z=90 (dark underground water crossed by Twin Stone Bridges!)
  c.carveRect(60, 82, 108, 98, 6, 2);             // 10. Stygian Cistern Basin
  c.carveWaterStrip([[62, 90], [106, 90]], 2.2);
  c.carveRect(74, 93, 78, 100, 6); c.carveRect(74, 80, 78, 87, 6);
  c.carveRect(90, 93, 94, 100, 6); c.carveRect(90, 80, 94, 87, 6);
  // Central Hall of the Seven Hearths (Father Bernard's Lectern + twin Crypt Braziers!)
  c.carveRect(62, 60, 106, 82, 6, 3);             // 11. Hall of the Seven Hearths
  c.carveRect(40, 68, 64, 78, 6, 0);
  c.carveRect(104, 68, 128, 78, 6, 0);
  // Abyssal Chained Causeway -> Elevated Convergence Rose-Window Cathedral (+0.95m!)
  c.carveRect(77, 36, 91, 62, 6, 0);              // 12. Abyssal Chained Causeway
  c.carveRamp(84, 44, 84, 32, 5.4, FLOOR_H, FLOOR_H + 0.95, 6);
  c.carveRect(58, 10, 110, 34, 6, 4, 6, FLOOR_H + 0.95); // 13. Convergence Rose-Window Cathedral
  c.finalizeVoidShell();

  // South Fortress Gate & Protected Spawn (84, 152)
  c.markClearDisc(84, 152, 6.0);
  c.add('dng_crypt_south_gate_wall', 84, 158.5, Math.PI, 1.14, 'Château Crypt Portcullis Gate (Dungeon Exit)');
  c.addColonnadePairs(84, 138, 84, 118, 4, 5.2, 'dng_crypt_chained_pillar', 0.98);
  c.addColonnadePairs(84, 134, 84, 122, 2, 5.2, 'dng_prop_brazier_pillar', 0.96);

  // Stygian Cistern Twin Stone Bridges
  c.addBridge(76, 90, Math.PI / 2, 1.38, 'West Stygian Arch Bridge');
  c.addBridge(92, 90, Math.PI / 2, 1.38, 'East Stygian Arch Bridge');
  c.add('dng_prop_brazier_pillar', 73, 96, 0, 0.96);
  c.add('dng_prop_brazier_pillar', 95, 96, 0, 0.96);

  // West Cloister & East Ossuary Architectural Dressings
  for (const oz of [74, 84, 94]) {
    c.add('dng_prop_ossuary_niche_wall', 18.2, oz, Math.PI / 2, 1.0);
    c.add('dng_prop_ossuary_niche_wall', 149.8, oz, -Math.PI / 2, 1.0);
  }
  c.add('terrain_abbey_graves', 30, 86, Math.PI / 2, 1.04, 'West Cloister Sarcophagus');
  c.add('terrain_abbey_graves', 30, 76, Math.PI / 2, 1.04, 'Perfecti Tomb');
  c.add('terrain_abbey_graves', 138, 86, -Math.PI / 2, 1.04, 'East Cloister Sarcophagus');
  c.add('terrain_abbey_graves', 138, 76, -Math.PI / 2, 1.04, 'Inquisitor Tomb');
  c.add('kit_iron_cemetery_fence', 36, 82, Math.PI / 2, 1.0);
  c.add('kit_iron_cemetery_fence', 132, 82, Math.PI / 2, 1.0);
  c.add('terrain_loot_chest', 24, 128, 0.7, 1.0, 'Cathar Archive Strongbox');
  c.add('terrain_loot_chest', 29, 48, 0.7, 1.0, 'Penitent Cloister Coffer');
  c.add('terrain_loot_chest', 142, 128, -1.1, 1.0, 'Inquisitor Seal Chest');
  c.add('terrain_loot_chest', 137, 48, -1.1, 1.0, 'Ash-Choir Relic Coffer');

  // Hall of the Seven Hearths (7 symbolic hearth-brazier pillars flanking Bernard's Lectern & twin kindlable braziers!)
  c.add('dng_prop_brazier_pillar', 68, 77, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 100, 77, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 68, 65, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 100, 65, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 74, 62, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 94, 62, 0, 0.98);
  c.add('dng_prop_brazier_pillar', 84, 61, 0, 1.02);
  c.add('dng_prop_ruined_stone_pillar', 72, 71, 0, 1.06);
  c.add('dng_prop_ruined_stone_pillar', 96, 71, 0, 1.06);

  // Abyssal Chained Causeway & Grand Rose-Window Convergence Cathedral
  c.addColonnadePairs(84, 58, 84, 42, 4, 4.8, 'dng_crypt_chained_pillar', 1.0);
  c.addColonnadePairs(84, 56, 84, 44, 3, 4.2, 'dng_prop_brazier_pillar', 0.95);
  c.add('dng_crypt_rose_apse', 84, 10.6, 0, 1.16, 'Gothic Stained-Glass Rose-Window Apse');
  c.add('dng_crypt_wall_gallery', 72, 10.6, 0, 1.02);
  c.add('dng_crypt_wall_gallery', 96, 10.6, 0, 1.02);
  c.add('dng_prop_ossuary_niche_wall', 59.2, 22, Math.PI / 2, 1.04);
  c.add('dng_prop_ossuary_niche_wall', 108.8, 22, -Math.PI / 2, 1.04);
  c.addColonnadePairs(84, 30, 84, 16, 3, 10.0, 'dng_crypt_chained_pillar', 1.04);
  c.addColonnadePairs(84, 28, 84, 16, 3, 6.8, 'dng_prop_brazier_pillar', 1.02);

  // Convergence Obelisk #99 Sanctum (North Cathedral Dais)
  c.addHearthSanctum(84, 16, 99, 'Convergence Obelisk #99 (Seven-Hearth Seal)', true);
  c.add('terrain_loot_chest', 99, 16, -1.2, 1.0, 'Cathar Reliquary Chest');

  // Atmospheric Lights
  for (const [hex, lx, lz, int, d, fl] of [
    [0xffad42, 84, 150, 18, 22, true], [0xff9e36, 84, 126, 18, 22, true], [0x22d3ee, 84, 90, 18, 22, false],
    [0xff9e36, 30, 122, 16, 20, true], [0xff9e36, 30, 84, 18, 22, true], [0xc084fc, 38, 52, 16, 20, false],
    [0xff9e36, 138, 122, 16, 20, true], [0xff9e36, 138, 84, 18, 22, true], [0xc084fc, 130, 52, 16, 20, false],
    [0xff5e1a, 84, 71, 26, 26, true], [0xff9e36, 84, 50, 18, 22, true], [0xc048ff, 84, 20, 26, 28, false],
  ]) c.addLight(hex, lx, c.floorH(lx, lz) + 3.5, lz, int, d, fl);

  // Classic dungeon_crypt pickups preserved + bonus climax fixtures!
  c.addPickup({ id: 'pk_book_14', kind: 'book', x: 84, z: 71, yaw: 0, fixture: 'lectern', label: "Father Bernard's Lectern", bookId: 'book_14_bernards_confession' });
  c.addPickup({ id: 'pk_crypt_brazier_w', kind: 'brazier', x: 78, z: 71, label: 'Ancient Crypt Hearth Brazier' });
  c.addPickup({ id: 'pk_crypt_brazier_e', kind: 'brazier', x: 90, z: 71, label: 'Ancient Crypt Hearth Brazier' });
  c.addPickup({ id: 'pk_crypt_sw_shelf', kind: 'loot', x: 24, z: 118, yaw: 0.4, fixture: 'bookshelf', label: 'Cathar Chronicle Shelf', gold: 44, itemId: 'con_elixir_saint', qty: 1 });
  c.addPickup({ id: 'pk_crypt_se_cabinet', kind: 'loot', x: 142, z: 118, yaw: -0.4, fixture: 'shrine_cabinet', label: 'Inquisitor Reliquary', gold: 48, itemId: 'con_hearth_salve', qty: 2 });
  c.addPickup({ id: 'pk_crypt_nw_inspect', kind: 'inspect', x: 36, z: 54, label: 'Chiselled Seven-Hearth Seal', inspectText: 'Seven carved flames encircle Montaillou — beneath them lies the hollow shepherd of ash.' });
  c.addPickup({ id: 'pk_crypt_ne_coffer', kind: 'loot', x: 132, z: 54, yaw: -0.3, fixture: 'chest_coffer', label: 'Ash-Choir Offering Coffer', gold: 50, itemId: 'con_elixir_saint', qty: 1 });
  c.addPickup({ id: 'pk_crypt_narthex_note', kind: 'inspect', x: 78, z: 132, label: 'Sunken Foundation Stone', inspectText: 'Laid in the year 1212 by builders fleeing the crusade; these vaults predate the Château above.' });

  // Enemies & Final Boss Encounter (The Hollow Shepherd triggers dlg_hollow_shepherd!)
  c.add('enemy_crypt_ghoul', 82, 110, 0.3, 1.0, 'Narthex Catacomb Ghoul');
  c.add('enemy_abbey_penitent', 88, 106, -0.3, 1.0, 'Outer Crypt Warden');
  c.add('enemy_crypt_ghoul', 30, 122, 0.4, 1.0, 'Archive Catacomb Ghoul');
  c.add('enemy_crypt_ghoul', 30, 88, 0.4, 1.0, 'West Wing Catacomb Ghoul');
  c.add('enemy_plague_rat', 36, 52, 0.5, 1.0, 'Plague Crypt Rat');
  c.add('enemy_abbey_penitent', 138, 120, -0.4, 1.0, 'Reliquary Crypt Warden');
  c.add('enemy_abbey_penitent', 138, 88, -0.4, 1.0, 'East Wing Crypt Warden');
  c.add('enemy_giant_spider', 132, 52, -0.5, 1.02, 'Sunken Crypt Web-Spinner');
  c.add('enemy_abbey_penitent', 84, 77, 0.0, 1.04, 'Hall of Hearths Guardian');
  c.add('enemy_coven_acolyte', 84, 52, 0.0, 1.02, 'Causeway Ash-Chanter');
  c.add('enemy_wicker_fiend', 84, 23, 0.0, 1.15, 'The Hollow Shepherd (Final Boss)');
  c.add('enemy_coven_warlock', 77, 21, 0.4, 1.06, 'Conclave High Warlock');
  c.add('enemy_coven_acolyte', 91, 21, -0.4, 1.0, 'Convergence Acolyte');
  c.add('animal_town_rat', 79, 124, 0.3, 1.0, 'Catacomb Rat');
  c.add('animal_wood_spider', 89, 122, -0.6, 1.0, 'Crypt Web Spider');

  // Wall-flush Gothic ossuaries & alcoves along straight Catacomb walls
  for (const oz of [116, 126]) { c.add('dng_prop_ossuary_niche_wall', 17.5, oz, Math.PI / 2, 1.0); c.add('dng_prop_ossuary_niche_wall', 150.5, oz, -Math.PI / 2, 1.0); }
  for (const ox of [30, 38, 46]) c.add('dng_prop_ossuary_niche_wall', ox, 39.5, 0, 1.0);
  for (const ox of [122, 130, 138]) c.add('dng_prop_ossuary_niche_wall', ox, 39.5, 0, 1.0);
  for (const oz of [66, 76]) { c.add('prop_crypt_wall_alcove', 63.2, oz, Math.PI / 2, 0.98); c.add('prop_crypt_wall_alcove', 104.8, oz, -Math.PI / 2, 0.98); }
  c.addRimProps(['rock_jagged_slate_ridge', 'rock_scree_talus_pile'], 5.6, 0.78, [0.88, 1.20], 88);
  c.addEdgeDecor(['dng_prop_ruined_stone_pillar', 'dng_prop_brazier_pillar', 'terrain_abbey_graves', 'kit_iron_cemetery_fence', 'prop_dungeon_rubble_bones', 'dng_crypt_chained_pillar'], 4.3, 0.82, [0.88, 1.14], 91, 6);
  c.addHallIslands(['dng_prop_ruined_stone_pillar', 'dng_prop_brazier_pillar', 'dng_crypt_chained_pillar', 'terrain_abbey_graves', 'prop_dungeon_rubble_bones'], 5.4, 0.76, [0.90, 1.12], 93);

  return {
    zone: c.buildZone(),
    spawnX: 84, spawnZ: 152,
    region: {
      id: 'dungeon_crypt', zone: 'dungeon_crypt', badge: 'Climax • 168×168', accent: '#dc2626',
      name: 'Montaillou Sunken Catacombs', chunks: 'Subterranean Climax VIII', spawnX: 84, spawnZ: 152,
      cam: { x: 84, y: 1.0, z: 149, dist: 24, yaw: 0.28, pitch: 0.52 },
      summary: 'Monumental vaulted catacombs beneath Château de Montaillou: twin penitent cloisters, Stygian Cistern bridges, Hall of the Seven Hearths, Father Bernard’s Lectern, and The Hollow Shepherd climax.',
      clues: 'Cross the Stygian Cistern and the Hall of the Seven Hearths to confront The Hollow Shepherd before the Rose-Window Cathedral.',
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
