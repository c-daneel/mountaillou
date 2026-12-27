/**
 * Montaillou: The Seven Hearths — Seeded Procedural Pyrenean World Generator
 * --------------------------------------------------------------------------
 * Inspired by Blightwick's clean multi-stage procedural pipeline:
 *  1. Pure seeded alpine valley relief + natural foothills (no flat wall borders)
 *  2. Continuous meandering L'Hers River & Western Cascade Tributary with exact waterDist SDF
 *  3. Seed-jittered organic 10-region site planner (flattest-dry-ground search, no 3x3 grid!)
 *  4. Authentic organic medieval towns:
 *     - Montaillou: terraced Pyrenean mountain village along a winding switchback street up to the Château crag
 *     - Valfoix: dense walled Occitan bastide with Grand Rue + Rue des Artisans + 4 row-house quarters
 *  5. A* terrain-following road network with automatic 90-degree bank-leveled stone bridges
 *  6. Shoreline-marching Watermill (house on dry bank, wheel dipping into river) + Golden Wheat Farms
 *  7. Mathematically port-snapped Roman Silver Mine railway (portal -> track -> Y-switch -> twin spurs + carts)
 *  8. All 6 wilderness story POIs, 7 Hearths, 4 Chests, 24 Overworld Pickups, NPCs, Enemies & Ley-Lines
 *  9. Occupancy-guarded biome forests, meadows, reeds & rocks + exact walkable blockedTiles[]
 */

import type {
  WorldData,
  WorldInstance,
  WorldLeyLine,
  WorldPickupData,
  WorldPoiAnchors,
  WorldRegionData,
  WorldZoneData,
} from '../core/types';
import { getModelFootprint } from './modelFootprints';
import {
  clamp,
  computeDistanceField,
  fbm2,
  flattenDisc,
  flattenRect,
  lerp,
  localToWorld,
  mulberry32,
  OccupancyMap,
  type PlannedBridge,
  ridged2,
  type RiverSystem,
  buildRiverSystem,
  routeRoadAStar,
  sampleHeightBilinear,
  smoothRoadPolyline,
  smoothstep,
  terrainRoughness,
  WATER_LEVEL,
  WORLD_D,
  WORLD_W,
} from './worldMath';

export const DEFAULT_WORLD_SEED = 1308;

export interface RegionSite {
  id: string;
  x: number;
  z: number;
  h: number;
  rad: number;
  spawnX: number;
  spawnZ: number;
  gates: Array<[number, number]>;
}

const REGION_META: Record<
  string,
  { badge: string; accent: string; name: string; summary: string; clues: string }
> = {
  montaillou: {
    badge: 'Hub 1 • Mountain Village',
    accent: '#f59e0b',
    name: 'Montaillou & Hilltop Château',
    summary:
      'Terraced Pyrenean stone village clinging to a winding cobbled mountain lane beneath snow-dusted ridges and the ruined Château de Montaillou.',
    clues:
      'Father Bernard guards the Parish Register in the upper rectory; Pierre tends his flock along the terrace; secrets sleep behind the château crag.',
  },
  hamlet_switchback: {
    badge: 'Mountain Descent',
    accent: '#d97706',
    name: 'Switchback Shepherd Hamlet',
    summary:
      'Winding mountain descent below Montaillou where a stone toll gatehouse, shepherd cottages, and grazing ewes overlook the pine valley.',
    clues:
      'Peddlers report brigands taxing the King’s Road down in the Whispering Pine Crossroads.',
  },
  shepherd_passes: {
    badge: 'Hearth-Stone #1',
    accent: '#a855f7',
    name: 'High Shepherd Passes',
    summary:
      'High alpine limestone hollow entered beneath a natural rock arch. Abandoned cheese bothies, dire wolves, and a corrupted Cave Bear surround Hearth-Stone #1.',
    clues: 'A tarnished silver Montaillou parish key lies wedged beside the stone cairn.',
  },
  pine_crossroads: {
    badge: 'Hearth-Stone #2',
    accent: '#22c55e',
    name: 'Whispering Pine Crossroads',
    summary:
      'Sun-dappled valley crossroads of Pyrenean pines and golden birches where Captain Reynaud’s brigands ambush trade wagons near Hearth-Stone #2.',
    clues: 'Brigands carry antique Roman silver coins signed by "The Bell-Ringer".',
  },
  valfoix: {
    badge: 'Hub 2 • Walled City',
    accent: '#38bdf8',
    name: 'Walled Market City of Valfoix',
    summary:
      'Bustling Occitan walled bastide with dense cobbled lanes, central Fountain Cross market, Golden Fleece Tavern, Master Guilhem’s Forge, Apothecary, and Tribunal.',
    clues:
      'Sergeant Arnaud logged a midnight Montaillou cart carrying heavy crates of raw silver past curfew.',
  },
  wheat_farms: {
    badge: 'Hearth-Stone #3',
    accent: '#eab308',
    name: 'Golden Wheat Farms & Mill',
    summary:
      'Fertile river-meadow farmland checkered with golden wheat parcels, a Millers’ Hamlet, and L’Hers Watermill turning briskly on the tributary bank.',
    clues: 'A smeared Coven Herbal Ledger matches Father Bernard’s crisp Parish Register handwriting.',
  },
  river_shrine: {
    badge: 'Hearth-Stone #4',
    accent: '#06b6d4',
    name: 'Weeping River Shrine',
    summary:
      'Misty cascade gorge along the western tributary with a timber pier, moored rowboat, Ferryman’s Tollhouse, and the haunted Weeping River Sanctum.',
    clues: 'The Drowned Penitent’s Locket proves the Seven Hearths are ancient ward locks, not altars.',
  },
  silver_mines: {
    badge: 'Hearth-Stone #5 • Portal',
    accent: '#94a3b8',
    name: 'Old Roman Silver Mines (Surface)',
    summary:
      'Limestone quarry yard with a timber-shored mine portal, connected iron ore rails splitting to a loading winch and chute, and risen Roman miners.',
    clues: 'Freshly mined Roman silver is funding the Coven and wiring the seven menhirs.',
  },
  sunken_abbey: {
    badge: 'Hearth-Stone #6',
    accent: '#f43f5e',
    name: 'Sunken Abbey of Sainte-Croix',
    summary:
      'Secluded Gothic cloister ruin and rose-window sanctuary surrounded by wrought-iron graveyard fences, an Awakened Stone Gargoyle, and Risen Penitents.',
    clues: 'Abbot Arnaut’s Torn Chronicle reveals only Montaillou’s Parish Seal can invert the Seventh Hearth.',
  },
  watchtower_ridge: {
    badge: 'Hearth-Stone #7',
    accent: '#ec4899',
    name: 'Watchtower Ridge',
    summary:
      'Commanding limestone overlook where Master Corvin channels blazing violet beacon fire from Hearth-Stone #7 straight toward Château de Montaillou.',
    clues: 'From the ridge parapet, all seven converging ley-lines point directly home to Montaillou.',
  },
};

interface GeneratorContext {
  seed: number;
  rng: () => number;
  W: number;
  D: number;
  height: Float32Array;
  tileType: Uint8Array;
  rivers: RiverSystem;
  occ: OccupancyMap;
  roadMask: Uint8Array;
  roadNoGo: Uint8Array;
  roadDist: Float32Array;
  bridges: PlannedBridge[];
  instances: WorldInstance[];
  pickups: WorldPickupData[];
  hearthCoords: Map<number, [number, number, number]>;
  chimneys: Array<[number, number, number]>;
  lightAnchors: WorldPoiAnchors['lightAnchors'];
  protectedWalkTiles: Set<number>;
  doorwayPoints: Array<[number, number]>;
  mineRailPorts: Array<{ from: [number, number]; to: [number, number]; piece: string }>;
  watermillInfo?: WorldPoiAnchors['watermill'];
  cryptCleft: [number, number, number];
  cryptExit: [number, number];
  minePortal: [number, number];
  mineExit: [number, number];
  chateauTop: [number, number, number];
}

// ─── Helper Utilities ────────────────────────────────────────────────────

function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}

function getH(ctx: GeneratorContext, x: number, z: number): number {
  return sampleHeightBilinear(ctx.height, ctx.W, ctx.D, x, z);
}

function markWalkProtected(ctx: GeneratorContext, x: number, z: number, rad = 1): void {
  const rx = Math.round(x);
  const rz = Math.round(z);
  for (let dz = -rad; dz <= rad; dz++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const tx = rx + dx;
      const tz = rz + dz;
      if (tx >= 2 && tx < ctx.W - 2 && tz >= 2 && tz < ctx.D - 2) {
        ctx.protectedWalkTiles.add(tz * ctx.W + tx);
      }
    }
  }
}

function markNoGoDisc(ctx: GeneratorContext, cx: number, cz: number, rad: number): void {
  const r2 = rad * rad;
  const x0 = Math.max(2, Math.floor(cx - rad));
  const x1 = Math.min(ctx.W - 3, Math.ceil(cx + rad));
  const z0 = Math.max(2, Math.floor(cz - rad));
  const z1 = Math.min(ctx.D - 3, Math.ceil(cz + rad));
  for (let z = z0; z <= z1; z++) {
    const row = z * ctx.W;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz <= r2) ctx.roadNoGo[row + x] = 1;
    }
  }
}

function paintTileDisc(
  ctx: GeneratorContext,
  cx: number,
  cz: number,
  rad: number,
  tt: number,
  skipWater = true
): void {
  const r2 = rad * rad;
  const x0 = Math.max(1, Math.floor(cx - rad));
  const x1 = Math.min(ctx.W - 2, Math.ceil(cx + rad));
  const z0 = Math.max(1, Math.floor(cz - rad));
  const z1 = Math.min(ctx.D - 2, Math.ceil(cz + rad));
  for (let z = z0; z <= z1; z++) {
    const row = z * ctx.W;
    for (let x = x0; x <= x1; x++) {
      if (skipWater && (ctx.tileType[row + x] === 8 || ctx.rivers.waterDistGrid[row + x] < 0.35)) continue;
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz <= r2) ctx.tileType[row + x] = tt;
    }
  }
}

function paintTileRect(
  ctx: GeneratorContext,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
  tt: number
): void {
  const x0 = Math.max(1, Math.floor(cx - hx));
  const x1 = Math.min(ctx.W - 2, Math.ceil(cx + hx));
  const z0 = Math.max(1, Math.floor(cz - hz));
  const z1 = Math.min(ctx.D - 2, Math.ceil(cz + hz));
  for (let z = z0; z <= z1; z++) {
    const row = z * ctx.W;
    for (let x = x0; x <= x1; x++) {
      if (ctx.tileType[row + x] === 8 || ctx.rivers.waterDistGrid[row + x] < 0.35) continue;
      ctx.tileType[row + x] = tt;
    }
  }
}

function paintRoadDisc(
  ctx: GeneratorContext,
  cx: number,
  cz: number,
  rad: number,
  tt: number,
  isRoad = true
): void {
  const r2 = rad * rad;
  const x0 = Math.max(2, Math.floor(cx - rad));
  const x1 = Math.min(ctx.W - 3, Math.ceil(cx + rad));
  const z0 = Math.max(2, Math.floor(cz - rad));
  const z1 = Math.min(ctx.D - 3, Math.ceil(cz + rad));
  for (let z = z0; z <= z1; z++) {
    const row = z * ctx.W;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz > r2) continue;
      if (isRoad) ctx.roadMask[row + x] = 1;
      if (ctx.tileType[row + x] !== 8 && ctx.rivers.waterDistGrid[row + x] >= 0.3) {
        ctx.tileType[row + x] = tt;
      }
    }
  }
}

const BRIDGE_CORRIDOR_EXEMPT = new Set([
  'terrain_stone_bridge',
  'terrain_river_rowboat',
  'kit_river_cascade_falls',
  'kit_mill_waterfall_weir',
  'foliage_river_reeds_lilies',
  'prop_wooden_dock_pier',
]);

function placeInst(
  ctx: GeneratorContext,
  asset: string,
  x: number,
  z: number,
  yaw: number,
  scale: number,
  region: string,
  label?: string,
  opts?: {
    yOverride?: number;
    occPad?: number;
    occRadius?: number;
    skipOcc?: boolean;
    registerDoorway?: boolean;
    registerChimney?: boolean;
    tag?: string;
  }
): WorldInstance {
  const fp = getModelFootprint(asset, scale);
  if (ctx.bridges.length > 0 && !BRIDGE_CORRIDOR_EXEMPT.has(asset)) {
    const rad = opts?.occRadius ?? Math.max(fp.hx, fp.hz);
    const inBridgeCorridor = (px: number, pz: number): boolean => {
      for (let i = 0; i < ctx.bridges.length; i++) {
        const b = ctx.bridges[i];
        const dx = px - b.x;
        const dz = pz - b.z;
        const cosY = Math.cos(b.yaw);
        const sinY = Math.sin(b.yaw);
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        if (Math.abs(lx) < b.halfLen + rad + 2.8 && Math.abs(lz) < b.halfW + rad + 1.8) {
          return true;
        }
      }
      return false;
    };
    if (inBridgeCorridor(x, z)) {
      let found = false;
      for (let r = 1.5; r <= 14 && !found; r += 1.25) {
        for (let k = 0; k < 16; k++) {
          const ang = (k / 16) * Math.PI * 2;
          const nx = x + Math.cos(ang) * r;
          const nz = z + Math.sin(ang) * r;
          if (nx < 6 || nx > ctx.W - 6 || nz < 6 || nz > ctx.D - 6) continue;
          if (inBridgeCorridor(nx, nz)) continue;
          const ix = Math.round(nx);
          const iz = Math.round(nz);
          if (ctx.tileType[iz * ctx.W + ix] === 8) continue;
          if (ctx.rivers.waterDist(nx, nz) < rad + 1.25) continue;
          if (!opts?.skipOcc && ctx.occ.overlaps(nx, nz, Math.min(rad, 1.0), 0.1)) continue;
          x = nx;
          z = nz;
          found = true;
          break;
        }
      }
    }
  }

  const y = opts?.yOverride !== undefined ? opts.yOverride : getH(ctx, x, z);
  const inst: WorldInstance = {
    asset,
    x: +x.toFixed(2),
    y: +y.toFixed(2),
    z: +z.toFixed(2),
    yaw: +yaw.toFixed(3),
    scale: +scale.toFixed(2),
    region,
  };
  if (label) inst.label = label;
  ctx.instances.push(inst);

  if (!opts?.skipOcc) {
    const rad = opts?.occRadius ?? Math.max(fp.hx, fp.hz) + (opts?.occPad ?? 0.25);
    ctx.occ.addCircle(x, z, rad, opts?.tag ?? asset);
  }
  if (opts?.registerDoorway) {
    const [dx, dz] = localToWorld(x, z, yaw, 0, Math.max(2.9, fp.hz + 1.35));
    ctx.doorwayPoints.push([dx, dz]);
    ctx.occ.addClearBox(dx, dz, yaw, 1.35, 1.35, 'doorway');
    markWalkProtected(ctx, dx, dz, 1);
  }
  if (opts?.registerChimney) {
    ctx.chimneys.push([x, y + fp.h * 0.92, z]);
  }
  return inst;
}

function placeBlightedSnagNear(
  ctx: GeneratorContext,
  cx: number,
  cz: number,
  prefDx: number,
  prefDz: number,
  region: string,
  label?: string
): void {
  const baseAng = Math.atan2(prefDz, prefDx);
  const baseR = Math.hypot(prefDx, prefDz);
  const radii = [baseR, baseR + 1.8, baseR + 3.4];
  for (const r of radii) {
    for (let k = 0; k < 12; k++) {
      const ang = baseAng + (k * Math.PI) / 6;
      const x = cx + Math.cos(ang) * r;
      const z = cz + Math.sin(ang) * r;
      if (x < 6 || x > ctx.W - 6 || z < 6 || z > ctx.D - 6) continue;
      const ix = Math.round(x);
      const iz = Math.round(z);
      const tt = ctx.tileType[iz * ctx.W + ix];
      if (tt === 4 || tt === 5 || tt === 6 || tt === 8) continue;
      if (ctx.rivers.waterDist(x, z) < 3.0) continue;
      if (ctx.roadDist[iz * ctx.W + ix] < 2.8) continue;
      if (ctx.occ.overlaps(x, z, 1.6)) continue;
      placeInst(ctx, 'tree_blighted_deadwood', x, z, ctx.rng() * Math.PI * 2, 0.98, region, label, { occRadius: 1.4 });
      return;
    }
  }
}

function placeSafeDry(
  ctx: GeneratorContext,
  asset: string,
  prefX: number,
  prefZ: number,
  yaw: number,
  scale: number,
  region: string,
  label?: string,
  opts?: { occRadius?: number; skipOcc?: boolean; minWater?: number; minRoad?: number }
): WorldInstance {
  const fp = getModelFootprint(asset, scale);
  const rad = opts?.occRadius ?? Math.max(fp.hx, fp.hz);
  const minWater = opts?.minWater ?? rad + 1.25;
  const minRoad = opts?.minRoad ?? 0;

  const isOk = (x: number, z: number): boolean => {
    if (x < 6 || x > ctx.W - 6 || z < 6 || z > ctx.D - 6) return false;
    const ix = Math.round(x);
    const iz = Math.round(z);
    if (ctx.tileType[iz * ctx.W + ix] === 8) return false;
    if (ctx.rivers.waterDist(x, z) < minWater) return false;
    if (minRoad > 0 && ctx.roadDist[iz * ctx.W + ix] < minRoad) return false;
    if (!opts?.skipOcc && ctx.occ.overlaps(x, z, Math.min(rad, 1.0), 0.1)) return false;
    return true;
  };

  if (isOk(prefX, prefZ)) {
    return placeInst(ctx, asset, prefX, prefZ, yaw, scale, region, label, { occRadius: opts?.occRadius, skipOcc: opts?.skipOcc });
  }
  for (let r = 1.5; r <= 12; r += 1.5) {
    for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2;
      const x = prefX + Math.cos(ang) * r;
      const z = prefZ + Math.sin(ang) * r;
      if (isOk(x, z)) {
        return placeInst(ctx, asset, x, z, yaw, scale, region, label, { occRadius: opts?.occRadius, skipOcc: opts?.skipOcc });
      }
    }
  }
  return placeInst(ctx, asset, prefX, prefZ, yaw, scale, region, label, { occRadius: opts?.occRadius, skipOcc: opts?.skipOcc });
}

function addPickup(ctx: GeneratorContext, p: WorldPickupData): void {
  let px = p.x;
  let pz = p.z;
  const isOk = (x: number, z: number) => {
    if (x < 5 || x > ctx.W - 5 || z < 5 || z > ctx.D - 5) return false;
    const ix = Math.round(x);
    const iz = Math.round(z);
    return ctx.tileType[iz * ctx.W + ix] !== 8 && ctx.rivers.waterDist(x, z) >= 2.0;
  };
  if (!isOk(px, pz)) {
    outer: for (let r = 1.5; r <= 12; r += 1.5) {
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2;
        const tx = p.x + Math.cos(ang) * r;
        const tz = p.z + Math.sin(ang) * r;
        if (isOk(tx, tz)) {
          px = tx;
          pz = tz;
          break outer;
        }
      }
    }
  }
  ctx.pickups.push({ ...p, x: +px.toFixed(2), z: +pz.toFixed(2) });
  ctx.occ.addCircle(px, pz, 0.95, 'pickup');
  markWalkProtected(ctx, px, pz, 1);
}

// ─── Stage 1: Seeded Alpine Valley Terrain ───────────────────────────────

function buildBaseTerrain(seed: number, W: number, D: number, rivers: RiverSystem): {
  height: Float32Array;
  tileType: Uint8Array;
} {
  const height = new Float32Array(W * D);
  const tileType = new Uint8Array(W * D);

  for (let z = 0; z < D; z++) {
    const nz = z / D;
    const row = z * W;
    for (let x = 0; x < W; x++) {
      const nx = x / W;

      // 1. Macro Pyrenean relief: elevated sunlit northern massif sloping gracefully down to
      //    fertile southern valley plains, plus a dramatic eastern ridge spur!
      const northAlpine = smoothstep(0.46, 0.03, nz) * 11.8;
      const farNorthPeaks = smoothstep(0.18, 0.0, nz) * (5.8 + 4.2 * ridged2(nx * 5.2, nz * 5.2, seed + 19, 3));
      const eastRidge = smoothstep(0.60, 0.94, nx) * smoothstep(0.28, 0.85, nz) * 6.8;
      const westHighlands = smoothstep(0.22, 0.02, nx) * smoothstep(0.55, 0.08, nz) * 4.5;

      // 2. Organic multi-octave rolling hills & valley knolls
      const macroRoll = (fbm2(nx * 3.4, nz * 3.4, seed + 71, 4) - 0.44) * 5.4;
      const midUndulation = (fbm2(nx * 9.0, nz * 9.0, seed + 137, 3) - 0.5) * 1.45;
      const fineMicro = (fbm2(nx * 22.0, nz * 22.0, seed + 251, 2) - 0.5) * 0.25;

      // 3. Soft wooded hills around outer perimeter (avoids abrupt cutoffs at map edges!)
      const edgeDist = Math.min(x, W - 1 - x, z, D - 1 - z);
      const borderLift = smoothstep(13, 0, edgeDist) * (2.6 + 2.2 * fbm2(nx * 8, nz * 8, seed + 409, 2));

      let h = 2.6 + northAlpine + farNorthPeaks + eastRidge + westHighlands + macroRoll + midUndulation + fineMicro + borderLift;
      h = clamp(h, 1.35, 22.5);

      // 4. Carve smooth river channels from exact continuous waterDist SDF
      const wd = rivers.waterDistGrid[row + x];
      const bedY = -0.72;
      if (wd < 6.5) {
        // Bring valley floor softly down toward bank elevation (1.3..2.0) before dipping smoothly into channel!
        const valleyPull = 1 - smoothstep(0.0, 9.5, Math.max(0, wd));
        const bankH = Math.min(h, lerp(h, Math.min(h, 2.2), valleyPull * 0.82));
        if (wd <= 0) {
          // Inside channel: smooth parabolic riverbed down to -0.72
          const depthT = smoothstep(0.0, -2.2, wd);
          h = lerp(WATER_LEVEL - 0.08, bedY, depthT);
        } else {
          // Dry bank rising gently out of the water over 5.5 tiles
          const bankT = smoothstep(0.0, 5.5, wd);
          h = lerp(WATER_LEVEL + 0.14, Math.max(WATER_LEVEL + 0.95, bankH), bankT);
        }
      }

      height[row + x] = h;

      // 5. Natural biome ground painting
      let tt = 0; // lush Pyrenean grass
      if (wd <= 0.0 || h < WATER_LEVEL - 0.02) {
        tt = 8; // riverbed / water
      } else if (h >= 17.4) {
        tt = 15; // alpine snow peak
      } else if (h >= 12.6) {
        tt = 7; // limestone crag
      } else {
        const forestNoise = fbm2(nx * 6.5, nz * 6.5, seed + 601, 3);
        if (forestNoise > 0.56) tt = 2; // mossy woodland floor
        else if (forestNoise < 0.36) tt = 1; // sunlit alpine meadow
      }
      tileType[row + x] = tt;
    }
  }

  return { height, tileType };
}

// ─── Stage 3: Organic Seed-Varied 10-Region Site Planner ─────────────────

function planAllRegions(ctx: GeneratorContext): Record<string, RegionSite> {
  const placed: RegionSite[] = [];
  const sites: Record<string, RegionSite> = {};

  const pickSite = (
    id: string,
    targetX: number,
    targetZ: number,
    searchR: number,
    siteRad: number,
    minWaterClear: number,
    opts?: { prefH?: number; maxH?: number; minH?: number; nearRiver?: 'trib' | 'main'; riverOffsetDist?: number }
  ): RegionSite => {
    let bestX = targetX;
    let bestZ = targetZ;
    let bestScore = 1e9;

    const step = 3;
    for (let dz = -searchR; dz <= searchR; dz += step) {
      for (let dx = -searchR; dx <= searchR; dx += step) {
        if (dx * dx + dz * dz > searchR * searchR) continue;
        const cx = clamp(Math.round(targetX + dx), siteRad + 10, ctx.W - siteRad - 10);
        const cz = clamp(Math.round(targetZ + dz), siteRad + 10, ctx.D - siteRad - 10);

        const wd = ctx.rivers.waterDist(cx, cz);
        if (wd < minWaterClear) continue;

        // Check no overlap with already placed sites
        let tooClose = false;
        for (const o of placed) {
          const minSep = siteRad + o.rad + 14;
          if (Math.hypot(cx - o.x, cz - o.z) < minSep) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const ch = getH(ctx, cx, cz);
        if (opts?.maxH !== undefined && ch > opts.maxH) continue;
        if (opts?.minH !== undefined && ch < opts.minH) continue;

        const rough = terrainRoughness(ctx.height, ctx.W, ctx.D, cx, cz, Math.min(siteRad, 14));
        let score = rough * 3.5 + Math.hypot(cx - targetX, cz - targetZ) * 0.25;
        if (opts?.prefH !== undefined) score += Math.abs(ch - opts.prefH) * 1.4;
        if (opts?.nearRiver) {
          const nr = ctx.rivers.nearestSample(cx, cz, opts.nearRiver);
          const wanted = opts.riverOffsetDist ?? siteRad + 4;
          score += Math.abs(nr.signedDist - wanted) * 1.6;
        }
        // Subtle seed variety noise so different seeds shift naturally
        score += (ctx.rng() - 0.5) * 1.2;

        if (score < bestScore) {
          bestScore = score;
          bestX = cx;
          bestZ = cz;
        }
      }
    }

    const h = getH(ctx, bestX, bestZ);
    const site: RegionSite = {
      id,
      x: bestX,
      z: bestZ,
      h,
      rad: siteRad,
      spawnX: bestX,
      spawnZ: bestZ,
      gates: [[bestX, bestZ + siteRad]],
    };
    placed.push(site);
    sites[id] = site;
    return site;
  };

  const j = (a: number) => Math.round((ctx.rng() * 2 - 1) * a);

  // Organic narrative geography across the Pyrenean valley (varied smoothly by seed, NEVER a rigid 3x3 grid!)
  // 1. Montaillou: high sunlit northern mountain shelf overlooking the whole valley
  sites.montaillou = pickSite('montaillou', 168 + j(16), 56 + j(7), 14, 21, 24, { prefH: 9.2, minH: 6.5, maxH: 13.5 });

  // 2. Valfoix: walled medieval trade city on the broad flat valley floor SOUTH of the L'Hers River
  sites.valfoix = pickSite('valfoix', 82 + j(18), 196 + j(8), 16, 23, 24, { prefH: 2.8, maxH: 5.5 });

  // 3. Whispering Pine Crossroads: wooded central valley junction north of L'Hers
  sites.pine_crossroads = pickSite('pine_crossroads', 116 + j(14), 112 + j(10), 14, 14, 17, { prefH: 4.5, maxH: 8.5 });

  // 4. Switchback Hamlet: scenic descent halfway from Montaillou to Pine Crossroads
  const swMidX = Math.round(lerp(sites.montaillou.x, sites.pine_crossroads.x, 0.45) + j(6));
  const swMidZ = Math.round(lerp(sites.montaillou.z, sites.pine_crossroads.z, 0.48) + j(5));
  sites.hamlet_switchback = pickSite('hamlet_switchback', swMidX, swMidZ, 12, 10, 14, { prefH: 6.5 });

  // 5. High Shepherd Passes: NW alpine amphitheater north of the western tributary
  sites.shepherd_passes = pickSite('shepherd_passes', 78 + j(14), 48 + j(7), 15, 15, 17, { prefH: 9.5, minH: 6.5, maxH: 14.5 });

  // 6. Weeping River Shrine: misty western glen directly beside the Western Cascade Tributary (comfortably inside map border!)
  const midTrib = ctx.rivers.trib[Math.floor(ctx.rivers.trib.length * 0.38)];
  sites.river_shrine = pickSite('river_shrine', Math.max(38, Math.round(midTrib.x - 10)), Math.round(midTrib.z + 2), 14, 12, 11, {
    nearRiver: 'trib',
    riverOffsetDist: 13,
    maxH: 7.5,
  });

  // 7. Golden Wheat Farms & Mill: fertile valley meadows beside the lower tributary / L'Hers confluence!
  const lowTrib = ctx.rivers.trib[Math.floor(ctx.rivers.trib.length * 0.78)];
  sites.wheat_farms = pickSite('wheat_farms', Math.max(42, Math.round(lowTrib.x - 14)), Math.round(lowTrib.z + 26), 16, 16, 15, {
    prefH: 2.8,
    maxH: 5.5,
  });

  // 8. Old Roman Silver Mines: south-central/eastern rocky foothill quarry south of L'Hers
  sites.silver_mines = pickSite('silver_mines', 152 + j(14), 202 + j(8), 15, 16, 17, { prefH: 5.8, minH: 3.5, maxH: 10.5 });

  // 9. Sunken Abbey of Sainte-Croix: secluded eastern forested hollow north of L'Hers
  sites.sunken_abbey = pickSite('sunken_abbey', 194 + j(10), 122 + j(10), 14, 15, 17, { prefH: 7.5, maxH: 12.0 });

  // 10. Watchtower Ridge: dramatic SE mountain promontory overlooking the entire valley!
  sites.watchtower_ridge = pickSite('watchtower_ridge', 206 + j(8), 206 + j(7), 12, 13, 16, { prefH: 10.5, minH: 6.5, maxH: 14.5 });

  return sites;
}

// ─── Stage 4A: Montaillou — Authentic Terraced Pyrenean Hillside Village ─

function buildMontaillouVillage(ctx: GeneratorContext, site: RegionSite): void {
  const cx = site.x;
  const cz = site.z;
  const hLow = clamp(Math.round(site.h * 2) / 2, 7.0, 10.2);
  const hMid = hLow + 1.72; // Matches kit_stone_staircase_wide height (1.75m) cleanly!
  const hCrag = hLow + 4.35; // Elevated rocky plateau for ruined Château de Montaillou!

  // 1. Sculpt 3 authentic stepped Pyrenean terraces with a CRISP architectural retaining drop at z = cz - 0.85!
  //    Lower Village Terrace (south half)
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz + 6.5, 18.0, 8.5, hLow, 9.5, ctx.rivers);
  //    Middle Parish & Shepherd Terrace (middle shelf)
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz - 5.5, 16.5, 4.4, hMid, 4.5, ctx.rivers);
  //    Enforce crisp architectural retaining step directly behind & in front of kit_retaining_wall_straight
  //    so the full dressed stone retaining wall stands proud (ZERO buried stonework!)
  for (let dx = -14; dx <= 14; dx++) {
    const x = Math.round(cx + dx);
    if (Math.abs(dx) <= 1) continue; // central staircase lane recessed cleanly below stone treads
    for (let dz = 0; dz <= 3; dz++) ctx.height[Math.round(cz + dz) * ctx.W + x] = hLow;
    for (let dz = -5; dz <= -2; dz++) ctx.height[Math.round(cz + dz) * ctx.W + x] = hMid;
    ctx.height[Math.round(cz - 1) * ctx.W + x] = lerp(hMid, hLow, 0.55);
  }
  //    Recess terrain cleanly UNDER kit_stone_staircase_wide (z in [cz - 1.73 .. cz + 1.53]) so dirt/grass
  //    NEVER pokes through the bottom treads or cheek balustrades; ZonePhysics WalkSurface carries characters!
  for (let dx = -1; dx <= 1; dx++) {
    const x = Math.round(cx + dx);
    ctx.height[Math.round(cz + 2) * ctx.W + x] = hLow;
    ctx.height[Math.round(cz + 1) * ctx.W + x] = hLow;
    ctx.height[Math.round(cz + 0) * ctx.W + x] = hLow;
    ctx.height[Math.round(cz - 1) * ctx.W + x] = lerp(hLow, hMid, 0.42);
    ctx.height[Math.round(cz - 2) * ctx.W + x] = hMid;
  }
  //    Upper Château Crag (north hilltop peak)
  flattenDisc(ctx.height, ctx.W, ctx.D, cx - 1, cz - 20.5, hCrag, 8.5, 8.0, ctx.rivers);
  //    Gentle winding dirt switchback trail connecting Middle Terrace -> Château Crag!
  const trailPts: Array<[number, number, number]> = [
    [cx - 8.5, cz - 8.5, hMid],
    [cx - 11.5, cz - 13.0, lerp(hMid, hCrag, 0.36)],
    [cx - 8.0, cz - 16.8, lerp(hMid, hCrag, 0.72)],
    [cx - 2.0, cz - 18.0, hCrag],
  ];
  for (let i = 0; i < trailPts.length - 1; i++) {
    const [ax, az, ah] = trailPts[i];
    const [bx, bz, bh] = trailPts[i + 1];
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const tx = lerp(ax, bx, t);
      const tz = lerp(az, bz, t);
      const th = lerp(ah, bh, t);
      flattenDisc(ctx.height, ctx.W, ctx.D, tx, tz, th, 2.2, 3.8, ctx.rivers);
      paintRoadDisc(ctx, tx, tz, 1.9, 5, true);
      markWalkProtected(ctx, tx, tz, 1);
    }
  }

  // 2. Paint organic winding cobbled village lane + compact Parish forecourt (NO giant flat rectangle!)
  const villageLane: Array<[number, number]> = [
    [cx + 1.0, cz + 17.5],
    [cx + 1.5, cz + 12.5],
    [cx - 1.5, cz + 8.5],
    [cx - 0.5, cz + 5.0],
    [cx + 0.0, cz + 2.0],
  ];
  for (let i = 0; i < villageLane.length - 1; i++) {
    const [ax, az] = villageLane[i];
    const [bx, bz] = villageLane[i + 1];
    for (let s = 0; s <= 12; s++) {
      const t = s / 12;
      paintRoadDisc(ctx, lerp(ax, bx, t), lerp(az, bz, t), 2.5, 4, true);
    }
  }
  // Intimate side alleys branching West & East along the lower terrace
  for (let x = cx - 13; x <= cx + 13; x += 1.5) {
    paintRoadDisc(ctx, x, cz + 6.8 + Math.sin((x - cx) * 0.22) * 1.1, 1.9, 4, true);
  }
  // Upper Parish curving crescent promenade (organic curve instead of a rigid straight bar!)
  for (let x = cx - 12.0; x <= cx + 12.0; x += 1.2) {
    const dx = x - cx;
    const curveZ = cz - 3.6 - Math.cos((dx / 13) * Math.PI * 0.5) * 0.9 + 0.5;
    paintRoadDisc(ctx, x, curveZ, 1.85, 4, true);
  }
  // Stairs link (protect center tread line ONLY, never unblocking balustrade side walls!)
  for (let z = cz - 3.5; z <= cz + 3.0; z += 0.8) {
    paintRoadDisc(ctx, cx, z, 1.5, 4, true);
    markWalkProtected(ctx, cx, z, 0);
  }

  // 3. Retaining Wall & Wide Stone Staircase cleanly separating Lower & Middle terraces
  //    kit_stone_staircase_wide: high end at -Z (Y=1.75), low end at +Z -> yaw = 0 climbs South->North!
  placeInst(ctx, 'kit_stone_staircase_wide', cx, cz - 0.1, 0, 1.0, 'montaillou', 'Parish Terrace Stairs', {
    yOverride: hLow,
    skipOcc: true,
  });
  ctx.occ.addClearBox(cx, cz - 0.1, 0, 2.0, 3.2, 'stairs');
  // Retaining wall segments flanking left & right of stairs standing proudly at full masonry height!
  for (const wx of [-3.6, -7.6, -11.6, 3.6, 7.6, 11.6]) {
    placeInst(ctx, 'kit_retaining_wall_straight', cx + wx, cz - 0.85, 0, 1.0, 'montaillou', undefined, {
      yOverride: hLow,
      occRadius: 1.6,
    });
  }

  // 4. Clustered Organic Pyrenean Cottages — staggered depths & facing the curving village lane (ZERO straight bars or circles!)
  //    Upper Parish & Shepherd Crescent (staggered organically along the crescent promenade!)
  placeInst(ctx, 'bldg_parish_rectory', cx + 4.8, cz - 8.2, -0.06, 1.18, 'montaillou', 'Parish Rectory & Chapel House', {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'terrain_cottage', cx - 4.4, cz - 7.4, 0.12, 1.12, 'montaillou', 'Clergue Family Ostal', {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'bldg_herbalist_ostal', cx - 10.8, cz - 6.4, 0.34, 1.10, 'montaillou', 'Planissoles Herbalist Ostal', {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'bldg_upper_weaver_ostal', cx + 11.2, cz - 6.5, -0.34, 1.08, 'montaillou', "Upper Weaver's Ostal", {
    registerDoorway: true,
  });

  //    Lower Village Winding Lane — Tightly Clustered Both Sides facing the curving street!
  //    West Street Cluster (all doors opening invitingly toward the cobble lane!)
  placeInst(ctx, 'bldg_maury_shepherd_ostal', cx - 8.0, cz + 3.0, yawToward(cx - 8.0, cz + 3.0, cx - 2.0, cz + 6.5), 1.08, 'montaillou', 'Maury Shepherd Ostal', {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'bldg_woodcutter_cottage', cx - 13.8, cz + 5.4, yawToward(cx - 13.8, cz + 5.4, cx - 8.5, cz + 7.2), 1.06, 'montaillou', 'West Lane Woodcutter Cottage', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_southwest_ostal', cx - 6.6, cz + 11.4, yawToward(cx - 6.6, cz + 11.4, cx - 1.0, cz + 9.5), 1.06, 'montaillou', 'South-West Ostal', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_west_pasture_ostal', cx - 14.8, cz + 11.6, yawToward(cx - 14.8, cz + 11.6, cx - 10.0, cz + 8.0), 1.04, 'montaillou', 'West Pasture Ostal', {
    registerDoorway: true,
  });

  //    East Street Cluster
  placeInst(ctx, 'bldg_village_bakery', cx + 7.4, cz + 3.6, yawToward(cx + 7.4, cz + 3.6, cx + 1.5, cz + 6.5), 1.12, 'montaillou', "Village Baker's Ostal", {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'bldg_east_lane_ostal', cx + 13.4, cz + 5.4, yawToward(cx + 13.4, cz + 5.4, cx + 8.0, cz + 7.2), 1.06, 'montaillou', 'East Lane Ostal', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_southeast_ostal', cx + 7.2, cz + 11.4, yawToward(cx + 7.2, cz + 11.4, cx + 1.2, cz + 9.6), 1.06, 'montaillou', 'South-East Ostal', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_east_pasture_ostal', cx + 14.6, cz + 11.4, yawToward(cx + 14.6, cz + 11.4, cx + 10.0, cz + 8.0), 1.04, 'montaillou', 'East Pasture Ostal', {
    registerDoorway: true,
  });

  // Cozy village orchard accent trees framing the outer cottage eaves (off cobbles!)
  placeInst(ctx, 'tree_blossoming_apple_orchard', cx + 15.8, cz - 3.6, 0.4, 0.88, 'montaillou', undefined, { occRadius: 1.6 });
  placeInst(ctx, 'tree_alpine_cypress', cx + 8.0, cz - 9.0, 0.2, 0.92, 'montaillou', undefined, { occRadius: 1.0 });

  // 5. Intimate Village Well Green (well OFF TO THE SIDE of stairs — never blocking stairs!)
  placeInst(ctx, 'terrain_stone_well', cx + 3.6, cz + 6.6, 0.35, 1.02, 'montaillou', 'Montaillou Village Well', {
    occRadius: 1.15,
  });
  placeInst(ctx, 'terrain_market_stall', cx - 4.4, cz + 6.4, 0.55, 0.96, 'montaillou', 'Village Produce Stall', {
    occRadius: 1.45,
  });
  placeInst(ctx, 'prop_street_lantern_bench', cx - 2.6, cz + 2.8, 0.0, 0.95, 'montaillou', undefined, { occRadius: 0.95 });
  placeInst(ctx, 'prop_street_lantern_bench', cx + 3.0, cz + 11.8, -1.3, 0.95, 'montaillou', undefined, { occRadius: 0.95 });
  placeInst(ctx, 'prop_woodpile_shed', cx - 10.8, cz + 10.8, 0.4, 0.96, 'montaillou', undefined, { occRadius: 1.2 });
  placeInst(ctx, 'prop_laundry_garden_patch', cx + 11.2, cz + 10.6, -0.3, 0.96, 'montaillou', undefined, { occRadius: 1.4 });
  placeInst(ctx, 'prop_flowerbed_shrub_planter', cx + 2.0, cz - 4.4, 0.0, 0.92, 'montaillou', undefined, { occRadius: 0.9 });
  placeInst(ctx, 'prop_crates_barrels_cluster', cx + 9.2, cz + 6.2, -0.4, 0.94, 'montaillou', undefined, { occRadius: 1.0 });

  // Shepherd's hillside pastures on grassy flanks (tucked North of West gate so mountain trail NEVER clips fence pens!)
  placeInst(ctx, 'prop_timber_fence_pen', cx - 19.2, cz - 1.2, 0.22, 1.0, 'montaillou', undefined, { occRadius: 1.8 });
  placeInst(ctx, 'prop_timber_fence_pen', cx + 19.2, cz + 1.2, -0.22, 1.0, 'montaillou', undefined, { occRadius: 1.8 });
  markNoGoDisc(ctx, cx - 19.2, cz - 1.2, 3.2);
  markNoGoDisc(ctx, cx + 19.2, cz + 1.2, 3.2);
  placeInst(ctx, 'npc_sheep_flock', cx - 17.5, cz - 2.2, 0.7, 1.0, 'montaillou', 'West Pasture Sheep Flock', { occRadius: 1.1 });
  placeInst(ctx, 'npc_sheep_flock', cx + 17.4, cz + 0.4, -0.8, 1.0, 'montaillou', 'East Meadow Sheep Flock', { occRadius: 1.1 });

  // 6. Upper Château Crag, Natural Arch & Concealed Act III Crypt Cleft!
  placeInst(ctx, 'terrain_cliff_arch', cx - 10.2, cz - 14.5, 0.65, 1.08, 'montaillou', 'Château Switchback Rock Arch', {
    skipOcc: true, // Trail runs cleanly beneath the arch!
  });
  const chatX = cx - 0.5;
  const chatZ = cz - 20.8;
  placeInst(ctx, 'terrain_chateau_ruin', chatX, chatZ, 0.12, 1.38, 'montaillou', 'Château de Montaillou (Ruined Keep)', {
    occRadius: 3.3,
  });
  ctx.chateauTop = [chatX, getH(ctx, chatX, chatZ) + 2.2, chatZ];

  // Concealed NW Cleft behind Château (unseals ONLY after all 7 Hearths cleansed!)
  const cryptX = cx - 8.2;
  const cryptZ = cz - 23.8;
  flattenDisc(ctx.height, ctx.W, ctx.D, cryptX, cryptZ, hCrag, 3.6, 4.5, ctx.rivers);
  // Path around west shoulder of château to crypt cleft
  for (let s = 0; s <= 10; s++) {
    const t = s / 10;
    const px = lerp(cx - 5.5, cryptX + 1.2, t);
    const pz = lerp(cz - 18.2, cryptZ + 2.2, t);
    flattenDisc(ctx.height, ctx.W, ctx.D, px, pz, hCrag, 1.6, 2.6, ctx.rivers);
    paintRoadDisc(ctx, px, pz, 1.4, 5, true);
    markWalkProtected(ctx, px, pz, 1);
  }
  placeInst(ctx, 'kit_cliff_crypt_grate', cryptX, cryptZ, 0.42, 1.05, 'montaillou', 'Hidden Château Crypt Cleft (Dungeon Portal)', {
    occRadius: 2.0,
  });
  placeInst(ctx, 'rock_scree_talus_pile', cryptX + 0.9, cryptZ + 1.3, 0.35, 1.08, 'montaillou', 'Collapsed Château Masonry', {
    skipOcc: true,
  });
  const cryptH = getH(ctx, cryptX, cryptZ);
  ctx.cryptCleft = [cryptX, cryptH + 1.6, cryptZ];
  ctx.cryptExit = [cryptX + 2.2, cryptZ + 3.4];
  markWalkProtected(ctx, ctx.cryptExit[0], ctx.cryptExit[1], 1);

  // 7. Montaillou NPCs (Indoor NPCs live inside their buildings via InteriorZones, outdoor townsfolk stand on streets!)
  placeInst(ctx, 'npc_village_priest', cx + 4.8, cz - 4.0, 0.0, 1.0, 'montaillou', 'Father Bernard Clergue', { occRadius: 0.7 });
  placeInst(ctx, 'npc_villager_man', cx - 2.4, cz + 5.2, 0.85, 1.0, 'montaillou', 'Pierre Maury (Shepherd)', { occRadius: 0.7 });
  placeInst(ctx, 'npc_villager_woman', cx - 9.8, cz - 3.6, 0.25, 1.0, 'montaillou', 'Beatrice de Planissoles', { occRadius: 0.7 });
  placeInst(ctx, 'npc_villager_woman', cx + 5.2, cz + 5.2, -0.5, 1.0, 'montaillou', 'Village Baker', { occRadius: 0.7 });
  placeInst(ctx, 'npc_villager_man', cx - 10.6, cz + 7.2, 1.1, 1.0, 'montaillou', 'Montaillou Woodcutter', { occRadius: 0.7 });

  // 8. Montaillou Starting Book Pickup + Warm Village Hearth Light
  addPickup(ctx, {
    id: 'pk_book_01',
    zone: 'overworld',
    region: 'montaillou',
    kind: 'book',
    x: cx + 2.2,
    z: cz - 3.6,
    label: 'Montaillou Parish Register',
    bookId: 'book_01_parish_register',
  });

  // Hero Spawn right in the warm cobbled village lane overlooking the well & stairs!
  site.spawnX = Math.round(cx - 0.5);
  site.spawnZ = Math.round(cz + 9.2);
  markWalkProtected(ctx, site.spawnX, site.spawnZ, 2);
  ctx.lightAnchors.push({ hex: 0xffb454, x: cx, y: hLow + 2.8, z: cz + 6.5, intensity: 18, dist: 24, flicker: true });

  // Road gate at South entrance + West mountain trailhead
  site.gates = [
    [cx + 1, cz + 18],
    [cx - 19, cz + 7],
  ];
  markNoGoDisc(ctx, cx, cz - 2, 17);
  markNoGoDisc(ctx, cx - 2, cz - 19, 11);
}

// ─── Stage 4B: Valfoix — Authentic Walled Occitan Bastide (Real Street Plan!)

function buildValfoixCity(ctx: GeneratorContext, site: RegionSite): void {
  const cx = site.x;
  const cz = site.z;
  const hCity = clamp(Math.round(site.h * 2) / 2, 2.2, 4.4);

  // Compact, dense medieval bastide dimensions (40 x 36 inside walls -> 4 rich row-house quarters + lively alleys, ZERO hollow circle!)
  const hw = 20.0; // X walls at cx ± 20
  const hd = 18.0; // Z walls at cz ± 18

  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz, hw + 4, hd + 4, hCity, 9.5, ctx.rivers);
  // Paint inner city cobble street grid + warm plaza stones (Grand Rue + Cross-Street + narrow medieval back alleys!)
  paintTileRect(ctx, cx, cz, hw - 0.5, hd - 0.5, 6); // town stone courtyard base
  // Grand Rue (North-South High Street, width 5)
  paintTileRect(ctx, cx, cz, 2.5, hd + 3.0, 4);
  // Rue des Artisans (East-West Cross-Street, width 4.5)
  paintTileRect(ctx, cx, cz, hw + 3.0, 2.2, 4);
  // Narrow medieval back-lanes looping between row-house blocks (gives authentic dense European quarter rhythm!)
  paintTileRect(ctx, cx, cz - 11.0, hw - 2.5, 1.1, 4);
  paintTileRect(ctx, cx, cz + 11.0, hw - 2.5, 1.1, 4);
  paintTileRect(ctx, cx - 11.4, cz, 1.1, hd - 2.5, 4);
  paintTileRect(ctx, cx + 11.4, cz, 1.1, hd - 2.5, 4);

  // Mark Grand Rue & Cross-Street in roadMask so nothing ever obstructs city streets!
  for (let z = cz - hd - 3; z <= cz + hd + 3; z++) {
    for (let x = cx - 3; x <= cx + 3; x++) {
      ctx.roadMask[Math.round(z) * ctx.W + Math.round(x)] = 1;
      markWalkProtected(ctx, x, z, 0);
    }
  }
  for (let x = cx - hw - 3; x <= cx + hw + 3; x++) {
    for (let z = cz - 2; z <= cz + 2; z++) {
      ctx.roadMask[Math.round(z) * ctx.W + Math.round(x)] = 1;
      markWalkProtected(ctx, x, z, 0);
    }
  }

  // 1. Stone Bastide Ramparts + 4 Corner Bastion Towers + 3 Gates (North, South, East)
  //    kit_city_wall_catwalk length = 4.22m along local X -> spacing = 4.0m
  const corners: Array<[number, number]> = [
    [cx - hw, cz - hd],
    [cx + hw, cz - hd],
    [cx - hw, cz + hd],
    [cx + hw, cz + hd],
  ];
  for (const [tx, tz] of corners) {
    placeInst(ctx, 'terrain_city_corner_tower', tx, tz, 0, 1.18, 'valfoix', 'Valfoix Corner Bastion', {
      occRadius: 1.95,
    });
  }

  // North Wall (Z = cz - hd, gate centered at x = cx)
  placeInst(ctx, 'terrain_city_gate', cx, cz - hd, 0, 1.18, 'valfoix', 'Valfoix North Gate', { skipOcc: true });
  for (const dx of [-16, -12, -8, -4.4, 4.4, 8, 12, 16]) {
    const asset = dx === -8 || dx === 8 ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk';
    const sc = Math.abs(dx) === 4.4 ? 0.92 : 1.0;
    placeInst(ctx, asset, cx + dx, cz - hd, Math.PI, sc, 'valfoix', undefined, { occRadius: 1.65 });
  }
  // South Wall (Z = cz + hd, gate centered at x = cx)
  placeInst(ctx, 'terrain_city_gate', cx, cz + hd, Math.PI, 1.18, 'valfoix', 'Valfoix South Gate', { skipOcc: true });
  for (const dx of [-16, -12, -8, -4.4, 4.4, 8, 12, 16]) {
    const asset = dx === -8 || dx === 8 ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk';
    const sc = Math.abs(dx) === 4.4 ? 0.92 : 1.0;
    placeInst(ctx, asset, cx + dx, cz + hd, 0, sc, 'valfoix', undefined, { occRadius: 1.65 });
  }
  // West Wall (X = cx - hw, solid crenellated rampart)
  for (const dz of [-14, -10, -6, -2, 2, 6, 10, 14]) {
    placeInst(ctx, 'kit_city_wall_catwalk', cx - hw, cz + dz, Math.PI / 2, 1.0, 'valfoix', undefined, { occRadius: 1.65 });
  }
  // East Wall (X = cx + hw, East Market Gate at z = cz!)
  placeInst(ctx, 'terrain_city_gate', cx + hw, cz, -Math.PI / 2, 1.16, 'valfoix', 'Valfoix East Market Gate', { skipOcc: true });
  for (const dz of [-14, -10, -6, 6, 10, 14]) {
    placeInst(ctx, 'kit_city_wall_catwalk', cx + hw, cz + dz, -Math.PI / 2, 1.0, 'valfoix', undefined, { occRadius: 1.65 });
  }
  placeInst(ctx, 'kit_city_wall_catwalk', cx + hw, cz - 4.2, -Math.PI / 2, 0.88, 'valfoix', undefined, { occRadius: 1.4 });
  placeInst(ctx, 'kit_city_wall_catwalk', cx + hw, cz + 4.2, -Math.PI / 2, 0.88, 'valfoix', undefined, { occRadius: 1.4 });

  // 2. Central Compact Fountain Cross Market Plaza (at intersection cx, cz)
  placeInst(ctx, 'prop_town_fountain_plaza', cx, cz, 0, 1.08, 'valfoix', 'Valfoix Market Fountain', { occRadius: 1.55 });
  // Colorful Market Stalls framing the diagonal corners of the Fountain Cross (wide 3.8m street channels!)
  placeInst(ctx, 'terrain_market_stall', cx - 4.7, cz - 4.5, 0.68, 0.96, 'valfoix', 'Crimson Cloth Market Stall', { occRadius: 1.35 });
  placeInst(ctx, 'kit_market_stall_green', cx + 4.7, cz - 4.5, -0.68, 0.96, 'valfoix', 'Green Herb & Produce Stall', { occRadius: 1.35 });
  placeInst(ctx, 'kit_market_stall_blue', cx + 4.7, cz + 4.5, -2.42, 0.96, 'valfoix', 'Azure Spice & Wool Stall', { occRadius: 1.35 });
  placeInst(ctx, 'terrain_bounty_board', cx - 4.6, cz + 4.3, 2.35, 1.0, 'valfoix', 'Valfoix Market Bounty Board', { occRadius: 0.9 });

  // 3. FOUR DENSE STREET-FACING MEDIEVAL QUARTERS (Real Medieval Row-House Blocks — lush, bustling, ZERO bare corners!)
  //    QUARTER 1 (NW): Tavern & Guilds Quarter
  placeInst(ctx, 'terrain_tavern_inn', cx - 7.6, cz - 7.4, 0.0, 1.18, 'valfoix', 'The Golden Fleece Tavern', {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'bldg_valfoix_carters_guildhall', cx - 14.6, cz - 7.4, 0.0, 1.08, 'valfoix', "Carters' Guildhall", {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_upper_weaver_ostal', cx - 7.6, cz - 13.8, Math.PI / 2, 1.02, 'valfoix', 'North Gate Weaver Townhouse', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_maury_shepherd_ostal', cx - 14.6, cz - 13.8, 0.0, 1.0, 'valfoix', 'West Rampart Merchant House', {
    registerDoorway: true,
  });
  placeInst(ctx, 'prop_tavern_tables_patio', cx - 7.8, cz - 3.8, 0.0, 0.92, 'valfoix', 'Tavern Courtyard Tables', { occRadius: 1.05 });

  //    QUARTER 2 (NE): Blacksmith & Artisans' Quarter
  placeInst(ctx, 'terrain_smithy_forge', cx + 7.6, cz - 7.4, 0.0, 1.18, 'valfoix', "Master Guilhem's Forge & Anvil", {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'bldg_valfoix_armorer_house', cx + 14.6, cz - 7.4, 0.0, 1.08, 'valfoix', "Armorer's Townhouse", {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_valfoix_counting_house', cx + 7.6, cz - 13.8, -Math.PI / 2, 1.06, 'valfoix', 'Merchant Counting-House', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_village_bakery', cx + 14.6, cz - 13.8, 0.0, 1.0, 'valfoix', 'NE Rampart Chandler House', {
    registerDoorway: true,
  });

  //    QUARTER 3 (SW): Apothecary, Silk & Bakery Quarter (all 4 plots filled!)
  placeInst(ctx, 'bldg_valfoix_apothecary', cx - 7.6, cz + 7.4, Math.PI, 1.14, 'valfoix', 'Valfoix Apothecary Shop', {
    registerDoorway: true,
    registerChimney: true,
  });
  placeInst(ctx, 'bldg_valfoix_silk_weaver', cx - 14.6, cz + 7.4, Math.PI, 1.08, 'valfoix', "Silk Weaver's House", {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_valfoix_south_bakery', cx - 7.6, cz + 13.8, Math.PI / 2, 1.02, 'valfoix', 'South Gate Bakery', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_southwest_ostal', cx - 14.6, cz + 13.8, Math.PI, 1.0, 'valfoix', 'SW Quarter Weaver Ostal', {
    registerDoorway: true,
  });

  //    QUARTER 4 (SE): Tribunal Courthouse & Watch Garrison Close
  placeInst(ctx, 'bldg_valfoix_tribunal_courthouse', cx + 7.6, cz + 7.4, Math.PI, 1.18, 'valfoix', 'Valfoix Tribunal Courthouse', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_valfoix_chancellery', cx + 14.6, cz + 7.4, Math.PI, 1.08, 'valfoix', "Magistrate's Chancellery", {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_valfoix_watch_barracks', cx + 7.6, cz + 13.8, -Math.PI / 2, 1.06, 'valfoix', 'Watch Barracks', {
    registerDoorway: true,
  });
  placeInst(ctx, 'bldg_herbalist_ostal', cx + 14.6, cz + 13.8, Math.PI, 1.0, 'valfoix', "SE Rampart Scribe's House", {
    registerDoorway: true,
  });

  // 4. Lively Medieval Street Life & Pocket Courtyard Accents (ZERO bare parking-lot gaps!)
  //    West Rampart Pocket Garden & Merchant Cart Yard
  paintTileDisc(ctx, cx - 16.5, cz - 1.2, 1.9, 0, true);
  placeInst(ctx, 'terrain_stone_well', cx - 15.8, cz + 0.4, 0.4, 0.96, 'valfoix', 'West Quarter Well', { occRadius: 1.05 });
  placeInst(ctx, 'terrain_merchant_wagon', cx - 14.8, cz - 3.2, 0.12, 0.94, 'valfoix', 'Carters Supply Wagon', { occRadius: 1.4 });
  placeInst(ctx, 'terrain_hay_cart', cx + 14.8, cz - 3.6, -0.2, 0.92, 'valfoix', 'Smithy Coal Cart', { occRadius: 1.3 });
  placeInst(ctx, 'prop_street_lantern_bench', cx - 3.4, cz - 12.6, Math.PI / 2, 0.92, 'valfoix', undefined, { occRadius: 0.85 });
  placeInst(ctx, 'prop_street_lantern_bench', cx + 3.4, cz - 12.6, -Math.PI / 2, 0.92, 'valfoix', undefined, { occRadius: 0.85 });
  placeInst(ctx, 'prop_street_lantern_bench', cx - 3.4, cz + 12.6, Math.PI / 2, 0.92, 'valfoix', undefined, { occRadius: 0.85 });
  placeInst(ctx, 'prop_street_lantern_bench', cx + 3.4, cz + 12.6, -Math.PI / 2, 0.92, 'valfoix', undefined, { occRadius: 0.85 });
  placeInst(ctx, 'prop_flowerbed_shrub_planter', cx - 11.2, cz - 4.0, 0, 0.92, 'valfoix', undefined, { occRadius: 0.85 });
  placeInst(ctx, 'prop_flowerbed_shrub_planter', cx + 11.2, cz + 4.0, 0, 0.92, 'valfoix', undefined, { occRadius: 0.85 });
  placeInst(ctx, 'prop_flowerbed_shrub_planter', cx - 11.2, cz + 4.0, 0, 0.92, 'valfoix', undefined, { occRadius: 0.85 });
  placeInst(ctx, 'prop_crates_barrels_cluster', cx + 11.2, cz - 4.0, 0.3, 0.94, 'valfoix', undefined, { occRadius: 0.95 });
  placeInst(ctx, 'prop_crates_barrels_cluster', cx - 11.2, cz + 11.0, -0.3, 0.94, 'valfoix', undefined, { occRadius: 0.95 });
  placeInst(ctx, 'prop_laundry_garden_patch', cx - 11.4, cz - 11.0, 0.2, 0.9, 'valfoix', undefined, { occRadius: 1.1 });
  placeInst(ctx, 'prop_woodpile_shed', cx + 11.4, cz - 11.0, -0.1, 0.92, 'valfoix', undefined, { occRadius: 1.1 });

  // 5. Extra-Muros Suburb Faubourg Cottages (neatly beside approaches OUTSIDE walls!)
  const trySuburb = (asset: string, ox: number, oz: number, yaw: number, label: string) => {
    const sx = cx + ox;
    const sz = cz + oz;
    if (ctx.rivers.waterDist(sx, sz) > 6.5) {
      flattenDisc(ctx.height, ctx.W, ctx.D, sx, sz, getH(ctx, sx, sz), 3.2, 4.0, ctx.rivers);
      placeInst(ctx, asset, sx, sz, yaw, 1.02, 'valfoix', label, { registerDoorway: true });
    }
  };
  trySuburb('bldg_east_lane_ostal', hw + 7.2, -6.6, 0.0, 'East Gate Suburb Cottage');
  trySuburb('bldg_southeast_ostal', hw + 7.2, 6.8, Math.PI, 'Quarry Road Suburb Ostal');
  trySuburb('bldg_west_pasture_ostal', -7.6, hd + 6.8, Math.PI / 2, 'West Gate Suburb Cottage');

  // 6. All Valfoix Guards (Rampart + Street) & Townsfolk!
  //    Rampart Halberdiers standing accurately on catwalk deck (hCity + 2.38)!
  placeInst(ctx, 'npc_city_guard', cx - 12, cz - hd, Math.PI, 1.0, 'valfoix', 'NW Rampart Halberdier', { yOverride: hCity + 2.38, skipOcc: true });
  placeInst(ctx, 'npc_city_guard', cx + 12, cz - hd, Math.PI, 1.0, 'valfoix', 'NE Rampart Halberdier', { yOverride: hCity + 2.38, skipOcc: true });
  placeInst(ctx, 'npc_city_guard', cx - hw, cz - 6, -Math.PI / 2, 1.0, 'valfoix', 'West Rampart Sentry', { yOverride: hCity + 2.38, skipOcc: true });
  placeInst(ctx, 'npc_city_guard', cx + hw, cz + 10, Math.PI / 2, 1.0, 'valfoix', 'East Rampart Sentry', { yOverride: hCity + 2.38, skipOcc: true });
  //    Street Guards & Citizens
  placeInst(ctx, 'npc_city_guard', cx - 2.2, cz - hd + 3.0, 0.3, 1.0, 'valfoix', 'Sergeant Arnaud (North Gate)', { occRadius: 0.7 });
  placeInst(ctx, 'npc_city_guard', cx + 2.4, cz + 3.2, -0.4, 1.0, 'valfoix', 'Valfoix Halberdier', { occRadius: 0.7 });
  placeInst(ctx, 'npc_city_guard', cx + 2.2, cz + hd - 2.8, Math.PI - 0.3, 1.0, 'valfoix', 'South Gate Watchman', { occRadius: 0.7 });
  placeInst(ctx, 'npc_city_guard', cx + 11.2, cz + 11.0, -1.2, 1.0, 'valfoix', 'Barracks Patrol Guard', { occRadius: 0.7 });
  placeInst(ctx, 'npc_merchant_peddler', cx + 3.6, cz - 2.4, -0.7, 1.0, 'valfoix', 'Caravan Silk Trader', { occRadius: 0.7 });
  placeInst(ctx, 'npc_villager_woman', cx - 3.2, cz - 2.4, 0.8, 1.0, 'valfoix', 'Valfoix Townswoman', { occRadius: 0.7 });
  placeInst(ctx, 'npc_villager_man', cx - 2.8, cz + 2.6, 2.2, 1.0, 'valfoix', 'Market Citizen', { occRadius: 0.7 });
  placeInst(ctx, 'npc_villager_woman', cx - 11.4, cz + 11.0, 0.5, 1.0, 'valfoix', 'Bakery Patron', { occRadius: 0.7 });
  //    Indoor-resident references (WorldStreamer hides outdoor duplicates automatically; InteriorZones puts them inside!)
  placeInst(ctx, 'npc_tavern_keeper', cx - 8.2, cz - 4.8, 0, 1.0, 'valfoix', 'Gaston of the Golden Fleece', { skipOcc: true });
  placeInst(ctx, 'npc_bard_troubadour', cx - 7.0, cz - 4.8, 0, 1.0, 'valfoix', 'Occitan Tavern Troubadour', { skipOcc: true });
  placeInst(ctx, 'npc_blacksmith', cx + 8.2, cz - 4.8, 0, 1.0, 'valfoix', 'Master Guilhem the Smith', { skipOcc: true });
  placeInst(ctx, 'npc_apothecary', cx - 8.2, cz + 4.8, Math.PI, 1.0, 'valfoix', 'Valfoix Master Apothecary', { skipOcc: true });
  placeInst(ctx, 'npc_inquisitor', cx + 8.2, cz + 4.8, Math.PI, 1.0, 'valfoix', 'Brother Matthieu (Inquisitor)', { skipOcc: true });

  // 7. Valfoix Lore Books & Bounty Board Pickups
  addPickup(ctx, { id: 'pk_book_10', zone: 'overworld', region: 'valfoix', kind: 'book', x: cx + 8.2, z: cz + 4.2, label: 'Inquisitor Tribunal Dossier', bookId: 'book_10_tribunal_dossier' });
  addPickup(ctx, { id: 'pk_book_11', zone: 'overworld', region: 'valfoix', kind: 'book', x: cx - 3.6, z: cz - 6.8, label: 'Charter of Valfoix', bookId: 'book_11_valfoix_charter' });
  addPickup(ctx, { id: 'pk_book_12', zone: 'overworld', region: 'valfoix', kind: 'book', x: cx + 8.2, z: cz - 4.2, label: "Master Guilhem's Smithing Treatise", bookId: 'book_12_smith_treatise' });
  addPickup(ctx, { id: 'pk_book_18', zone: 'overworld', region: 'valfoix', kind: 'book', x: cx - 8.2, z: cz + 4.2, label: "Anselme's Apothecary Compendium", bookId: 'book_18_apothecary_compendium' });
  addPickup(ctx, { id: 'pk_book_19', zone: 'overworld', region: 'valfoix', kind: 'book', x: cx - 5.4, z: cz - 4.8, label: "Jaufre's Troubadour Songbook", bookId: 'book_19_troubadour_songbook' });
  addPickup(ctx, { id: 'pk_book_20', zone: 'overworld', region: 'valfoix', kind: 'book', x: cx + 2.0, z: cz - hd + 3.2, label: "Sergeant Arnaud's Watch Log", bookId: 'book_20_arnaud_watch_log' });
  addPickup(ctx, { id: 'pk_bounty_valfoix', zone: 'overworld', region: 'valfoix', kind: 'bounty', x: cx - 4.6, z: cz + 4.3, label: 'Valfoix Market Bounty Board' });

  // Lights: warm Market Square + glowing Smithy Forge
  ctx.lightAnchors.push(
    { hex: 0xffb454, x: cx, y: hCity + 3.4, z: cz, intensity: 22, dist: 28, flicker: true },
    { hex: 0xff8430, x: cx + 8.2, y: hCity + 2.4, z: cz - 7.0, intensity: 16, dist: 16, flicker: true }
  );

  site.spawnX = Math.round(cx);
  site.spawnZ = Math.round(cz + 3.6);
  markWalkProtected(ctx, site.spawnX, site.spawnZ, 2);

  // Road gate connection points cleanly OUTSIDE the 3 city gates!
  site.gates = [
    [cx, cz - hd - 4], // North Gate -> Pine Crossroads / Montaillou
    [cx + hw + 4, cz], // East Gate -> Silver Mines
    [cx, cz + hd + 4], // South Gate -> Wheat Farms loop
  ];
  // Block A* roads from ever cutting across city walls!
  markNoGoDisc(ctx, cx, cz, Math.hypot(hw, hd) + 1.5);
  // Open narrow road portals at the 3 gates so A* connects directly into them
  for (const [gx, gz] of site.gates) {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = clamp(Math.round(gx + dx), 2, ctx.W - 3);
        const tz = clamp(Math.round(gz + dz), 2, ctx.D - 3);
        ctx.roadNoGo[tz * ctx.W + tx] = 0;
      }
    }
  }
}

// ─── Stage 5: A* Terrain-Following Roads & Perpendicular River Bridges ───

function buildRoadAndBridgeNetwork(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const routes: Array<{ from: [number, number]; to: [number, number]; cobble: boolean }> = [
    // 1. Royal Cobblestone Highway: Montaillou -> Switchback -> Pine Crossroads -> Valfoix North Gate
    { from: sites.montaillou.gates[0], to: [sites.hamlet_switchback.x, sites.hamlet_switchback.z], cobble: true },
    { from: [sites.hamlet_switchback.x, sites.hamlet_switchback.z], to: [sites.pine_crossroads.x, sites.pine_crossroads.z], cobble: true },
    { from: [sites.pine_crossroads.x, sites.pine_crossroads.z], to: sites.valfoix.gates[0], cobble: true },
    // 2. Northern Alpine Trail: Montaillou West -> High Shepherd Passes
    { from: sites.montaillou.gates[1], to: [sites.shepherd_passes.x, sites.shepherd_passes.z], cobble: false },
    // 3. Western Valley Loop: Valfoix North/West -> Golden Wheat Farms -> Weeping River Shrine -> Shepherd Passes
    { from: [sites.valfoix.gates[0][0] - 4, sites.valfoix.gates[0][1] - 4], to: [sites.wheat_farms.x, sites.wheat_farms.z], cobble: false },
    { from: [sites.wheat_farms.x, sites.wheat_farms.z], to: [sites.river_shrine.x, sites.river_shrine.z], cobble: false },
    { from: [sites.river_shrine.x, sites.river_shrine.z], to: [sites.shepherd_passes.x, sites.shepherd_passes.z], cobble: false },
    // 4. Eastern Trade & Quarry Roads: Valfoix East Gate -> Silver Mines -> Watchtower Ridge
    { from: sites.valfoix.gates[1], to: [sites.silver_mines.x, sites.silver_mines.z], cobble: true },
    { from: [sites.silver_mines.x, sites.silver_mines.z], to: [sites.watchtower_ridge.x, sites.watchtower_ridge.z], cobble: false },
    // 5. Cloister Trail: Pine Crossroads -> Sunken Abbey -> Silver Mines
    { from: [sites.pine_crossroads.x, sites.pine_crossroads.z], to: [sites.sunken_abbey.x, sites.sunken_abbey.z], cobble: false },
    { from: [sites.sunken_abbey.x, sites.sunken_abbey.z], to: [sites.silver_mines.x, sites.silver_mines.z], cobble: false },
  ];

  const allPolylines: Array<{ pts: Array<[number, number]>; cobble: boolean }> = [];

  for (const rt of routes) {
    const raw = routeRoadAStar(
      ctx.W,
      ctx.D,
      ctx.height,
      ctx.rivers,
      ctx.roadNoGo,
      ctx.roadMask,
      ctx.bridges,
      rt.from[0],
      rt.from[1],
      rt.to[0],
      rt.to[1]
    );

    // Detect contiguous wet crossings along raw path and install/snap 90-degree perpendicular bridges!
    const locked = new Set<number>([0, raw.length - 1]);
    const processed: Array<[number, number]> = [];
    let i = 0;
    while (i < raw.length) {
      const [px, pz] = raw[i];
      if (ctx.rivers.waterDist(px, pz) >= 0.45) {
        processed.push([px, pz]);
        i++;
        continue;
      }

      // Found a river crossing run [startI .. endI]
      let endI = i;
      while (endI < raw.length && ctx.rivers.waterDist(raw[endI][0], raw[endI][1]) < 0.65) {
        endI++;
      }
      const midI = Math.floor((i + Math.min(raw.length - 1, endI)) / 2);
      const [mx, mz] = raw[midI];

      // Check if an existing bridge already serves this crossing
      let bridge = ctx.bridges.find((b) => Math.hypot(b.x - mx, b.z - mz) < 16);
      if (!bridge) {
        // Compute EXACT perpendicular river crossing at nearest river centerline (well clear of Y-confluence!)
        const nr = ctx.rivers.nearestSample(mx, mz);
        let s = nr.sample;
        if (Math.hypot(s.x - ctx.rivers.confluence[0], s.z - ctx.rivers.confluence[1]) < 15) {
          const branch = s.riverId === 'main' ? ctx.rivers.main : ctx.rivers.trib;
          let bestS = s;
          let bestD = 1e9;
          for (const cand of branch) {
            if (cand.x < 12 || cand.x > ctx.W - 12 || cand.z < 12 || cand.z > ctx.D - 12) continue;
            if (Math.hypot(cand.x - ctx.rivers.confluence[0], cand.z - ctx.rivers.confluence[1]) < 16) continue;
            const d = Math.hypot(cand.x - mx, cand.z - mz);
            if (d < bestD) {
              bestD = d;
              bestS = cand;
            }
          }
          s = bestS;
        }
        const nx = s.nx;
        const nz = s.nz;
        // March cleanly outward along BOTH ±(nx, nz) until BOTH bank ends are strictly on solid dry ground!
        let dNeg = s.w + 1.2;
        while (dNeg < s.w + 7.5 && ctx.rivers.waterDist(s.x - nx * dNeg, s.z - nz * dNeg) < 1.15) dNeg += 0.4;
        let dPos = s.w + 1.2;
        while (dPos < s.w + 7.5 && ctx.rivers.waterDist(s.x + nx * dPos, s.z + nz * dPos) < 1.15) dPos += 0.4;
        const span = dNeg + dPos;
        const midOffset = (dPos - dNeg) * 0.5;
        const bcx = s.x + nx * midOffset;
        const bcz = s.z + nz * midOffset;
        const bridgeScale = clamp((span + 1.6) / 4.2, 1.65, 3.25);
        const halfLen = 2.2 * bridgeScale;
        const reach = Math.max(halfLen + 0.4, span * 0.5 + 0.4);
        const endA: [number, number] = [bcx - nx * reach, bcz - nz * reach];
        const endB: [number, number] = [bcx + nx * reach, bcz + nz * reach];

        // Compute clean leveled bank elevation above water
        const hA = getH(ctx, bcx - nx * (reach + 1.5), bcz - nz * (reach + 1.5));
        const hB = getH(ctx, bcx + nx * (reach + 1.5), bcz + nz * (reach + 1.5));
        const bankY = clamp(Math.max(WATER_LEVEL + 0.78, (hA + hB) * 0.5), WATER_LEVEL + 0.78, 3.6);

        // Level both bank abutments cleanly (never filling channel!)
        flattenDisc(ctx.height, ctx.W, ctx.D, endA[0], endA[1], bankY, 2.8, 5.2, ctx.rivers);
        flattenDisc(ctx.height, ctx.W, ctx.D, endB[0], endB[1], bankY, 2.8, 5.2, ctx.rivers);

        // yaw = atan2(-nz, nx) maps local +X to (nx, nz)!
        const yaw = Math.atan2(-nz, nx);
        // terrain_stone_bridge.glb end deck sits at local Y = +0.29..0.31; extended piers plunge down to Y = -1.55!
        const bridgeY = bankY - 0.30 * bridgeScale;

        bridge = {
          x: bcx,
          z: bcz,
          yaw,
          scale: bridgeScale,
          bankY,
          halfLen,
          halfW: 1.15 * bridgeScale,
          endA,
          endB,
          riverId: s.riverId,
        };
        ctx.bridges.push(bridge);

        placeInst(
          ctx,
          'terrain_stone_bridge',
          bridge.x,
          bridge.z,
          bridge.yaw,
          bridge.scale,
          'wild_roads',
          bridge.riverId === 'main' ? "L'Hers Stone Arch Bridge" : 'Tributary Stone Bridge',
          { yOverride: bridgeY, skipOcc: true }
        );
        // Reserve generous clear zone along entire bridge deck + BOTH approaches!
        ctx.occ.addClearBox(bridge.x, bridge.z, bridge.yaw, bridge.halfLen + 4.0, bridge.halfW + 3.0, 'bridge');
        // Mark deck & approaches as road (matching incoming road surface!) + protected walkable!
        const approachTile = rt.cobble ? 4 : 5;
        for (let k = -10; k <= 10; k++) {
          const t = k / 10;
          const bx = bridge.x + nx * (t * (reach + 3.4));
          const bz = bridge.z + nz * (t * (reach + 3.4));
          paintRoadDisc(ctx, bx, bz, 1.7, approachTile, true);
          markWalkProtected(ctx, bx, bz, 1);
        }
      }

      // Connect previous dry point -> closer bridge end -> bridge center -> farther bridge end!
      const prevPt = processed.length > 0 ? processed[processed.length - 1] : raw[Math.max(0, i - 1)];
      const dA = Math.hypot(prevPt[0] - bridge.endA[0], prevPt[1] - bridge.endA[1]);
      const dB = Math.hypot(prevPt[0] - bridge.endB[0], prevPt[1] - bridge.endB[1]);
      const entryEnd = dA <= dB ? bridge.endA : bridge.endB;
      const exitEnd = dA <= dB ? bridge.endB : bridge.endA;

      // Trim any bank-hugging points within 5.5 tiles of bridge entry/exit so approach enters DEAD-STRAIGHT!
      while (
        processed.length > 1 &&
        Math.hypot(processed[processed.length - 1][0] - entryEnd[0], processed[processed.length - 1][1] - entryEnd[1]) < 5.5
      ) {
        processed.pop();
      }
      // Lock approach & exit
      const pushLocked = (pt: [number, number]) => {
        locked.add(processed.length);
        processed.push(pt);
      };
      const inDx = bridge.x - entryEnd[0];
      const inDz = bridge.z - entryEnd[1];
      const inL = Math.hypot(inDx, inDz) || 1;
      pushLocked([entryEnd[0] - (inDx / inL) * 4.2, entryEnd[1] - (inDz / inL) * 4.2]);
      pushLocked(entryEnd);
      pushLocked([bridge.x, bridge.z]);
      pushLocked(exitEnd);
      pushLocked([exitEnd[0] + (inDx / inL) * 4.2, exitEnd[1] + (inDz / inL) * 4.2]);

      // Advance i past exit bank
      i = endI;
      while (i < raw.length && Math.hypot(raw[i][0] - exitEnd[0], raw[i][1] - exitEnd[1]) < 5.5) {
        i++;
      }
    }

    locked.add(Math.max(0, processed.length - 1));
    const smoothed = smoothRoadPolyline(processed, locked, 4);
    allPolylines.push({ pts: smoothed, cobble: rt.cobble });

    // Paint road onto grid & level micro-bumps along roadway so paths look silky-smooth!
    const roadRadius = rt.cobble ? 1.85 : 1.55;
    const tileCode = rt.cobble ? 4 : 5;
    for (let k = 0; k < smoothed.length - 1; k++) {
      const [ax, az] = smoothed[k];
      const [bx, bz] = smoothed[k + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(2, Math.ceil(segLen * 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const rx = lerp(ax, bx, t);
        const rz = lerp(az, bz, t);
        paintRoadDisc(ctx, rx, rz, roadRadius, tileCode, true);
        markWalkProtected(ctx, rx, rz, 1);
      }
    }
  }

  // Compute exact roadDist Euclidean distance field across the entire 240x240 world!
  ctx.roadDist = computeDistanceField(ctx.roadMask, ctx.W, ctx.D);

  // Place charming wayside signposts & milestone cairns safely beside road edges (NEVER on the road!)
  let milestoneCount = 0;
  for (const poly of allPolylines) {
    if (poly.pts.length < 18) continue;
    for (let k = 12; k < poly.pts.length - 12; k += 26) {
      const [px, pz] = poly.pts[k];
      const [nx, nz] = poly.pts[Math.min(poly.pts.length - 1, k + 2)];
      const dx = nx - px;
      const dz = nz - pz;
      const l = Math.hypot(dx, dz) || 1;
      // Offset 3.2 tiles to right-hand roadside
      const sx = px - (dz / l) * 3.2;
      const sz = pz + (dx / l) * 3.2;
      if (
        ctx.rivers.waterDist(sx, sz) > 3.5 &&
        ctx.roadDist[Math.round(sz) * ctx.W + Math.round(sx)] >= 2.2 &&
        !ctx.occ.overlaps(sx, sz, 1.2)
      ) {
        const asset = milestoneCount % 2 === 0 ? 'prop_stone_milestone_cairn' : 'terrain_stone_shrine_wayside';
        placeInst(ctx, asset, sx, sz, yawToward(sx, sz, px, pz), 0.96, 'wild_roads', undefined, { occRadius: 0.95 });
        milestoneCount++;
      }
    }
  }
}

// ─── Stage 6: Shoreline-Marching Watermill & Golden Wheat Farms ──────────

function buildWheatFarmsAndWatermill(ctx: GeneratorContext, site: RegionSite): void {
  const cx = site.x;
  const cz = site.z;
  const hFarm = clamp(Math.round(site.h * 2) / 2, 2.0, 3.8);
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz, hFarm, 14.5, 9.0, ctx.rivers);

  // 1. Blightwick Shoreline-Marching Watermill Finder:
  //    Finds a clean stretch of the Western Tributary or L'Hers River near wheat_farms,
  //    far from every bridge, marches perpendicularly to exact shoreline waterDist = 0,
  //    places house solidly ON DRY BANK (waterDist = +1.45) with ONLY local +X wheel dipping into water!
  let bestMill: { x: number; z: number; yaw: number; wheelX: number; wheelZ: number; dryX: number; dryZ: number; score: number } | null = null;
  for (const s of ctx.rivers.all) {
    const distToFarm = Math.hypot(s.x - cx, s.z - cz);
    if (distToFarm < 10 || distToFarm > 44) continue;
    // Stay well clear of all bridges!
    if (ctx.bridges.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < 13)) continue;

    // Test both bank sides (sign = +1 and -1), preferring the side closer to wheat_farms
    for (const side of [1, -1]) {
      const bnx = s.nx * side;
      const bnz = s.nz * side;
      // March outward from centerline to exact shoreline (waterDist === 0)
      let marchD = s.w - 0.5;
      let sx = s.x + bnx * marchD;
      let sz = s.z + bnz * marchD;
      while (marchD < s.w + 5.0 && ctx.rivers.waterDist(sx, sz) < 0.0) {
        marchD += 0.2;
        sx = s.x + bnx * marchD;
        sz = s.z + bnz * marchD;
      }
      // Place house center 1.48m inland on dry bank; wheel (+X * 1.12 = +1.70m) dips into water at -0.22m!
      const mx = sx + bnx * 1.48;
      const mz = sz + bnz * 1.48;
      if (mx < 10 || mx > ctx.W - 10 || mz < 10 || mz > ctx.D - 10) continue;
      const rd = ctx.roadDist[Math.round(mz) * ctx.W + Math.round(mx)];
      if (rd < 3.6) continue;
      if (ctx.occ.overlaps(mx, mz, 3.2)) continue;

      // Local +X must point toward river = (-bnx, -bnz) => yaw = atan2(bnz, -bnx)
      const yaw = Math.atan2(bnz, -bnx);
      const [wheelX, wheelZ] = localToWorld(mx, mz, yaw, 1.72, 0);
      const [dryX, dryZ] = localToWorld(mx, mz, yaw, -1.25, 0);
      const [doorX, doorZ] = localToWorld(mx, mz, yaw, 0, 2.8);

      // Verify exact shoreline placement invariants!
      const wheelWd = ctx.rivers.waterDist(wheelX, wheelZ);
      const dryWd = ctx.rivers.waterDist(dryX, dryZ);
      const doorWd = ctx.rivers.waterDist(doorX, doorZ);
      if (wheelWd > 0.05 || wheelWd < -1.4) continue;
      if (dryWd < 1.8 || doorWd < 1.2) continue;

      const score = distToFarm + Math.abs(wheelWd + 0.35) * 10 + (s.riverId === 'trib' ? 0 : 8);
      if (!bestMill || score < bestMill.score) {
        bestMill = { x: mx, z: mz, yaw, wheelX, wheelZ, dryX, dryZ, score };
      }
    }
  }

  if (bestMill) {
    // Smoothly level dry foundation pad under watermill house (strictly keeping river channel intact!)
    const millH = clamp(getH(ctx, bestMill.dryX, bestMill.dryZ), WATER_LEVEL + 0.45, WATER_LEVEL + 1.15);
    flattenDisc(ctx.height, ctx.W, ctx.D, bestMill.dryX, bestMill.dryZ, millH, 2.6, 4.5, ctx.rivers);
    placeInst(ctx, 'terrain_watermill', bestMill.x, bestMill.z, bestMill.yaw, 1.12, 'wheat_farms', "L'Hers Countryside Watermill", {
      yOverride: millH,
      occRadius: 2.5,
      registerDoorway: true,
    });
    // Connect a crisp dirt lane from mill doorway to the farmstead!
    const [doorX, doorZ] = localToWorld(bestMill.x, bestMill.z, bestMill.yaw, 0, 3.1);
    for (let s = 0; s <= 14; s++) {
      const t = s / 14;
      const lx = lerp(doorX, cx, t);
      const lz = lerp(doorZ, cz, t);
      if (ctx.rivers.waterDist(lx, lz) > 1.2) {
        paintRoadDisc(ctx, lx, lz, 1.35, 5, true);
        markWalkProtected(ctx, lx, lz, 1);
      }
    }
    ctx.watermillInfo = {
      x: +bestMill.x.toFixed(2),
      z: +bestMill.z.toFixed(2),
      yaw: +bestMill.yaw.toFixed(3),
      wheelX: +bestMill.wheelX.toFixed(2),
      wheelZ: +bestMill.wheelZ.toFixed(2),
      dryX: +bestMill.dryX.toFixed(2),
      dryZ: +bestMill.dryZ.toFixed(2),
    };
  }

  // 2. Millers' Hamlet Farmhouses (arranged organically around a sunlit dirt farmyard — guaranteed placement!)
  const tryFarmBldg = (asset: string, prefOx: number, prefOz: number, label: string, scale = 0.98, required = false) => {
    const candidates: Array<[number, number]> = [[prefOx, prefOz]];
    if (required) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        candidates.push([Math.cos(ang) * 8.5, Math.sin(ang) * 8.5]);
        candidates.push([Math.cos(ang) * 11.2, Math.sin(ang) * 11.2]);
      }
    }
    for (const [ox, oz] of candidates) {
      const bx = cx + ox;
      const bz = cz + oz;
      if (bx < 8 || bx > ctx.W - 8 || bz < 8 || bz > ctx.D - 8) continue;
      if (ctx.rivers.waterDist(bx, bz) < 4.5) continue;
      if (ctx.roadDist[Math.round(bz) * ctx.W + Math.round(bx)] < 2.3) continue;
      if (ctx.occ.overlaps(bx, bz, 2.7)) continue;
      placeInst(ctx, asset, bx, bz, yawToward(bx, bz, cx, cz), scale, 'wheat_farms', label, {
        registerDoorway: true,
        registerChimney: asset === 'bldg_miller_farmhouse',
      });
      return;
    }
  };
  tryFarmBldg('bldg_miller_farmhouse', -6.8, -5.8, "Miller's Farmhouse", 1.0, true);
  tryFarmBldg('bldg_grain_barn', 7.2, -5.2, 'Grain Barn Cottage', 0.96, true);
  tryFarmBldg('bldg_tenant_farm_ostal', -8.2, 6.2, 'Tenant Farm Ostal', 0.95);
  tryFarmBldg('bldg_west_field_farmhouse', 6.8, 7.6, 'West Field Farmhouse', 0.94);

  // 3. Golden Wheat Parcels cleanly laid out on dry flat meadows (ZERO overlap with water or roads!)
  const wheatOffsets: Array<[number, number]> = [
    [-12.5, -1.0], [-12.5, 3.8], [-16.8, -1.0], [-16.8, 3.8],
    [12.2, -0.5], [12.2, 4.2], [16.5, -0.5], [16.5, 4.2],
    [-2.4, -11.5], [2.4, -11.5], [-2.4, 12.2], [2.4, 12.2],
    [7.2, 12.2], [-7.2, 12.2],
  ];
  for (const [ox, oz] of wheatOffsets) {
    const wx = cx + ox;
    const wz = cz + oz;
    if (wx < 8 || wx > ctx.W - 8 || wz < 8 || wz > ctx.D - 8) continue;
    if (ctx.rivers.waterDist(wx, wz) < 4.5) continue;
    if (ctx.roadDist[Math.round(wz) * ctx.W + Math.round(wx)] < 3.4) continue;
    if (ctx.occ.overlaps(wx, wz, 2.3)) continue;
    paintTileDisc(ctx, wx, wz, 2.3, 3, true);
    placeInst(ctx, 'kit_wheat_field_patch', wx, wz, 0.08, 0.96, 'wheat_farms', undefined, { occRadius: 2.0 });
  }

  // Farm props, Hearth-Stone #3 (Blighted Field), NPCs, Enemies & Books!
  const hearthX = cx - 4.5;
  const hearthZ = cz + 1.2;
  const h3 = placeInst(ctx, 'terrain_hearth_stone', hearthX, hearthZ, 0.4, 1.14, 'wheat_farms', 'Hearth-Stone #3 (Blighted Field)', { occRadius: 1.5 });
  paintTileDisc(ctx, h3.x, h3.z, 3.4, 10, true);
  ctx.hearthCoords.set(3, [h3.x, h3.y + 1.8, h3.z]);
  markWalkProtected(ctx, h3.x + 1.8, h3.z + 1.4, 1);

  placeSafeDry(ctx, 'prop_haystack_pitchfork', cx + 3.8, cz - 1.2, 0.4, 0.96, 'wheat_farms', undefined, { occRadius: 1.2, minWater: 2.6 });
  placeSafeDry(ctx, 'terrain_hay_cart', cx + 4.4, cz + 2.8, -0.6, 0.96, 'wheat_farms', undefined, { occRadius: 1.4, minWater: 2.6 });
  placeSafeDry(ctx, 'prop_livestock_chickens_pigs', cx - 3.6, cz - 4.4, 0.5, 0.95, 'wheat_farms', undefined, { occRadius: 1.0, minWater: 2.6 });
  placeSafeDry(ctx, 'npc_villager_woman', cx - 5.2, cz - 3.4, 0.3, 1.0, 'wheat_farms', "Miller's Wife", { skipOcc: true, minWater: 2.2 });
  placeSafeDry(ctx, 'npc_villager_man', cx + 2.4, cz - 3.8, -0.5, 1.0, 'wheat_farms', 'Wheat Harvester', { occRadius: 0.7, minWater: 2.2 });
  placeSafeDry(ctx, 'npc_sheep_flock', cx + 9.2, cz - 8.6, 0.8, 1.0, 'wheat_farms', 'Farmstead Pasture Sheep', { occRadius: 1.1, minWater: 2.8 });

  placeSafeDry(ctx, 'enemy_wild_boar', hearthX - 2.6, hearthZ + 2.6, 0.6, 1.02, 'wheat_farms', 'Field-Raiding Great Boar', { occRadius: 0.9, minWater: 2.2 });
  placeSafeDry(ctx, 'enemy_wild_boar', hearthX + 2.2, hearthZ + 3.2, -0.4, 0.96, 'wheat_farms', 'Tusker Boar', { occRadius: 0.9, minWater: 2.2 });
  placeSafeDry(ctx, 'enemy_coven_acolyte', hearthX - 1.4, hearthZ - 2.4, 0.3, 1.0, 'wheat_farms', 'Blight-Sowing Acolyte', { occRadius: 0.8, minWater: 2.2 });
  placeSafeDry(ctx, 'enemy_brigand', cx + 5.2, cz + 4.8, -0.8, 1.0, 'wheat_farms', 'Mill Raider Brigand', { occRadius: 0.8, minWater: 2.2 });
  placeSafeDry(ctx, 'enemy_coven_witch', hearthX - 3.2, hearthZ - 0.8, 0.9, 1.02, 'wheat_farms', 'Harvest Hex Witch', { occRadius: 0.8, minWater: 2.2 });

  addPickup(ctx, { id: 'pk_book_04', zone: 'overworld', region: 'wheat_farms', kind: 'book', x: hearthX + 2.4, z: hearthZ + 0.6, label: 'Coven Herbal Ledger', bookId: 'book_04_coven_herbal_ledger' });
  addPickup(ctx, { id: 'pk_book_16', zone: 'overworld', region: 'wheat_farms', kind: 'book', x: cx + 4.0, z: cz - 4.2, label: "Miller's Harvest Log", bookId: 'book_16_millers_harvest_log' });
  addPickup(ctx, { id: 'pk_herb_lavender_2', zone: 'overworld', region: 'wheat_farms', kind: 'herb', x: cx + 8.6, z: cz + 2.2, label: 'Meadow Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });

  site.spawnX = Math.round(cx + 0.5);
  site.spawnZ = Math.round(cz - 1.5);
  markWalkProtected(ctx, site.spawnX, site.spawnZ, 2);
}

// ─── Stage 7: Mathematically Port-Snapped Roman Silver Mine Railway ──────

function buildSilverMinesQuarry(ctx: GeneratorContext, site: RegionSite): void {
  const cx = site.x;
  const cz = site.z;
  const hMine = clamp(Math.round(site.h * 2) / 2, 4.5, 8.0);

  // 1. Flat quarry stone floor + raised rocky hillside backdrop directly behind mine entrance!
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz, hMine, 13.0, 8.5, ctx.rivers);
  paintTileDisc(ctx, cx, cz, 10.5, 5, true);
  paintTileDisc(ctx, cx, cz, 7.0, 6, true);

  // Heading angle θ for the railway coming OUT of the mine portal (south-west / south into quarry yard!)
  const theta = -0.35; // portal faces roughly SSW (+Z rotated by theta)
  const fwdX = Math.sin(theta);
  const fwdZ = Math.cos(theta);
  const rightX = Math.cos(theta);
  const rightZ = -Math.sin(theta);

  // Mine entrance anchored against a dramatic limestone ridge on the back side (-fwd * 6.5)
  const mineX = cx - fwdX * 6.5;
  const mineZ = cz - fwdZ * 6.5;
  // Elevate a rocky ridge cleanly behind the mine entrance (-fwd * 10.5)
  flattenDisc(ctx.height, ctx.W, ctx.D, mineX - fwdX * 4.5, mineZ - fwdZ * 4.5, hMine + 3.2, 4.5, 6.0, ctx.rivers);
  // Keep quarry yard flat right up to portal mouth!
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz, hMine, 9.8, 3.0, ctx.rivers);

  placeInst(ctx, 'terrain_mine_entrance', mineX, mineZ, theta, 1.28, 'silver_mines', 'Roman Silver Mine Portal (Dungeon)', {
    yOverride: hMine,
    occRadius: 2.3,
  });
  ctx.minePortal = [mineX, mineZ];
  ctx.mineExit = [mineX + fwdX * 3.8 + rightX * 1.8, mineZ + fwdZ * 3.8 + rightZ * 1.8];
  markWalkProtected(ctx, ctx.mineExit[0], ctx.mineExit[1], 1);

  // Framing limestone quarry crags flanking the mine mouth cleanly outside quarry dirt pad (zero overlap with rail or roads!)
  placeInst(ctx, 'kit_limestone_cliff_face', mineX - rightX * 4.4 - fwdX * 1.4, mineZ - rightZ * 4.4 - fwdZ * 1.4, theta + 0.15, 1.12, 'silver_mines', undefined, { occRadius: 2.2 });
  placeInst(ctx, 'kit_limestone_cliff_face', mineX + rightX * 4.4 - fwdX * 1.4, mineZ + rightZ * 4.4 - fwdZ * 1.4, theta - 0.15, 1.12, 'silver_mines', undefined, { occRadius: 2.2 });
  const cragX = mineX + rightX * 7.8 - fwdX * 3.8;
  const cragZ = mineZ + rightZ * 7.8 - fwdZ * 3.8;
  if (ctx.rivers.waterDist(cragX, cragZ) > 3.5 && ctx.roadDist[Math.round(cragZ) * ctx.W + Math.round(cragX)] > 2.5) {
    placeInst(ctx, 'rock_silver_vein_quarry_crag', cragX, cragZ, theta - 0.5, 1.1, 'silver_mines', undefined, { occRadius: 1.8 });
  }

  // 2. EXACT MATHEMATICALLY PORT-SNAPPED RAIL NETWORK (ZERO GAPS, ZERO MISALIGNMENTS!)
  //    Measured from actual Blender GLB vertices:
  //    - terrain_mine_entrance (scale 1.28): exit port at local (0, +1.05 * 1.28 = +1.344)
  //    - prop_mine_rail_track (scale 1.0): runs along local Z [-1.48 .. +1.48] (length = 2.96m)
  //    - dng_mine_rail_curve_switch (scale 1.0):
  //        LEFT_STRAIGHT  = (-2.062, +1.180)
  //        RIGHT_STRAIGHT = (+2.062, +1.180) (runs along local +X)
  //        DIAG_TOP_RIGHT = (+2.030, -1.414) (branch direction (+3.261, -3.460) -> unit (+0.686, -0.728))
  const port0X = mineX + fwdX * 1.32;
  const port0Z = mineZ + fwdZ * 1.32;

  // Track 1: directly out of mine portal!
  const t1CenterX = port0X + fwdX * 1.46;
  const t1CenterZ = port0Z + fwdZ * 1.46;
  const port1X = port0X + fwdX * 2.92;
  const port1Z = port0Z + fwdZ * 2.92;
  placeInst(ctx, 'prop_mine_rail_track', t1CenterX, t1CenterZ, theta, 1.0, 'silver_mines', 'Mine Main Rail #1', {
    yOverride: hMine,
    skipOcc: true,
  });
  ctx.mineRailPorts.push({ from: [port0X, port0Z], to: [port1X, port1Z], piece: 'track_1' });

  // Y-Switch: local +X aligned with fwd => swYaw = theta - Math.PI / 2
  const swYaw = theta - Math.PI / 2;
  const swCos = Math.cos(swYaw);
  const swSin = Math.sin(swYaw);
  // Solve switch origin (swX, swZ) so localToWorld(swX, swZ, swYaw, -2.062, +1.180) === (port1X, port1Z)!
  const swX = port1X - (-2.062 * swCos + 1.180 * swSin);
  const swZ = port1Z - (2.062 * swSin + 1.180 * swCos);
  placeInst(ctx, 'dng_mine_rail_curve_switch', swX, swZ, swYaw, 1.0, 'silver_mines', 'Mine Rail Switch Junction', {
    yOverride: hMine,
    skipOcc: true,
  });

  // Switch Straight Exit (Port 2A)
  const [port2AX, port2AZ] = localToWorld(swX, swZ, swYaw, 2.062, 1.180);
  ctx.mineRailPorts.push({ from: [port1X, port1Z], to: [port2AX, port2AZ], piece: 'switch_straight' });

  // Track 2A: Straight spur continuing to Quarry Winch Crane + Crystal Cart #1 ON THE RAILS!
  const t2aCenterX = port2AX + fwdX * 1.46;
  const t2aCenterZ = port2AZ + fwdZ * 1.46;
  const port3AX = port2AX + fwdX * 2.92;
  const port3AZ = port2AZ + fwdZ * 2.92;
  placeInst(ctx, 'prop_mine_rail_track', t2aCenterX, t2aCenterZ, theta, 1.0, 'silver_mines', 'Mine Winch Spur Rail', {
    yOverride: hMine,
    skipOcc: true,
  });
  ctx.mineRailPorts.push({ from: [port2AX, port2AZ], to: [port3AX, port3AZ], piece: 'track_2a' });
  // Cart #1 seated squarely on Track 2A (wheels run along local X => yaw = theta - PI/2)!
  placeInst(ctx, 'terrain_mine_cart_crystals', t2aCenterX, t2aCenterZ, theta - Math.PI / 2, 0.94, 'silver_mines', 'Silver Ore Mine Cart', {
    yOverride: hMine + 0.14,
    occRadius: 1.25,
  });
  // Winch Crane neatly beside end of Track 2A
  placeInst(
    ctx,
    'kit_quarry_winch_crane',
    port3AX - rightX * 2.6 + fwdX * 0.4,
    port3AZ - rightZ * 2.6 + fwdZ * 0.4,
    theta + Math.PI / 2,
    1.0,
    'silver_mines',
    'Roman Quarry Winch Crane',
    { yOverride: hMine, occRadius: 1.9 }
  );

  // Switch Diagonal Branch Exit (Port 2B)
  const [port2BX, port2BZ] = localToWorld(swX, swZ, swYaw, 2.030, -1.414);
  // Diagonal heading vector in switch local coords is (+0.686, -0.728)
  const diagX = 0.686 * swCos + -0.728 * swSin;
  const diagZ = -0.686 * swSin + -0.728 * swCos;
  const diagLen = Math.hypot(diagX, diagZ) || 1;
  const dfx = diagX / diagLen;
  const dfz = diagZ / diagLen;
  const spurYaw = Math.atan2(dfx, dfz);
  ctx.mineRailPorts.push({ from: [port1X, port1Z], to: [port2BX, port2BZ], piece: 'switch_diag' });

  // Track 2B: Connected cleanly to Port 2B heading straight to Ore Scaffolding Chute!
  const t2bCenterX = port2BX + dfx * 1.46;
  const t2bCenterZ = port2BZ + dfz * 1.46;
  const port3BX = port2BX + dfx * 2.92;
  const port3BZ = port2BZ + dfz * 2.92;
  placeInst(ctx, 'prop_mine_rail_track', t2bCenterX, t2bCenterZ, spurYaw, 1.0, 'silver_mines', 'Mine Chute Spur Rail', {
    yOverride: hMine,
    skipOcc: true,
  });
  ctx.mineRailPorts.push({ from: [port2BX, port2BZ], to: [port3BX, port3BZ], piece: 'track_2b' });
  // Cart #2 seated squarely on Track 2B right in front of the Ore Chute!
  placeInst(ctx, 'terrain_mine_cart_crystals', t2bCenterX, t2bCenterZ, spurYaw - Math.PI / 2, 0.94, 'silver_mines', 'Loaded Silver Ore Cart', {
    yOverride: hMine + 0.14,
    occRadius: 1.25,
  });
  // Ore Chute Scaffolding facing back toward Track 2B (chute opens along local +Z => yaw = spurYaw + PI)!
  placeInst(
    ctx,
    'kit_mine_scaffolding_chute',
    port3BX + dfx * 2.1,
    port3BZ + dfz * 2.1,
    spurYaw + Math.PI,
    1.0,
    'silver_mines',
    'Silver Ore Loading Chute',
    { yOverride: hMine, occRadius: 2.3 }
  );
  // Protect the entire railway yard inside occ so trees/rocks NEVER intrude!
  ctx.occ.addClearBox(cx, cz, theta, 8.5, 8.5, 'mine_yard');

  // 3. Hearth-Stone #5 (Mine Mouth) inside Standing Stone Ritual Circle + Enemies + Pickups!
  const h5X = cx - rightX * 6.4 + fwdX * 5.2;
  const h5Z = cz - rightZ * 6.4 + fwdZ * 5.2;
  paintTileDisc(ctx, h5X, h5Z, 3.6, 10, true);
  placeInst(ctx, 'kit_standing_stone_ring', h5X, h5Z, 0.4, 1.08, 'silver_mines', 'Quarry Hearth Ritual Circle', { skipOcc: true });
  const h5 = placeInst(ctx, 'terrain_hearth_stone', h5X, h5Z, 0.4, 1.15, 'silver_mines', 'Hearth-Stone #5 (Mine Mouth)', { occRadius: 1.4 });
  ctx.hearthCoords.set(5, [h5.x, h5.y + 1.8, h5.z]);
  placeBlightedSnagNear(ctx, h5X, h5Z, -3.6, 2.2, 'silver_mines', 'Quarry Hearth Deadwood');
  placeInst(ctx, 'prop_mine_ore_vein', cx + rightX * 6.8 + fwdX * 4.5, cz + rightZ * 6.8 + fwdZ * 4.5, -0.5, 1.05, 'silver_mines', undefined, { occRadius: 1.3 });
  placeInst(ctx, 'prop_crates_barrels_cluster', port3AX - rightX * 4.2, port3AZ - rightZ * 4.2, 0.3, 1.0, 'silver_mines', undefined, { occRadius: 1.0 });

  placeInst(ctx, 'enemy_skeletal_miner', cx - rightX * 2.6 + fwdX * 4.8, cz - rightZ * 2.6 + fwdZ * 4.8, 0.4, 1.0, 'silver_mines', 'Risen Roman Miner', { occRadius: 0.8 });
  placeInst(ctx, 'enemy_skeletal_miner', cx + rightX * 3.8 + fwdX * 4.6, cz + rightZ * 3.8 + fwdZ * 4.6, -0.6, 1.0, 'silver_mines', 'Skeletal Pickman', { occRadius: 0.8 });
  placeInst(ctx, 'enemy_coven_acolyte', h5X + 2.2, h5Z - 1.6, 0.8, 1.0, 'silver_mines', 'Mine Overseer Acolyte', { occRadius: 0.8 });

  addPickup(ctx, { id: 'pk_book_06', zone: 'overworld', region: 'silver_mines', kind: 'book', x: cx - rightX * 3.8 + fwdX * 1.6, z: cz - rightZ * 3.8 + fwdZ * 1.6, label: 'Roman Quarry Survey Tablet', bookId: 'book_06_roman_quarry_tablet' });
  addPickup(ctx, { id: 'pk_ore_surface', zone: 'overworld', region: 'silver_mines', kind: 'ore', x: cx + rightX * 5.2 + fwdX * 5.4, z: cz + rightZ * 5.2 + fwdZ * 5.4, label: 'Roman Silver Ore Vein', itemId: 'mat_roman_silver_ore', qty: 2 });

  site.spawnX = Math.round(cx + fwdX * 8.2);
  site.spawnZ = Math.round(cz + fwdZ * 8.2);
  markWalkProtected(ctx, site.spawnX, site.spawnZ, 2);
}

// ─── Stage 8: Remaining 6 Wilderness Story POIs & Wayside Landmarks ──────

function buildRemainingPois(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  // 1. HAMLET SWITCHBACK (Mountain Toll Descent)
  {
    const s = sites.hamlet_switchback;
    const h = clamp(Math.round(s.h * 2) / 2, 5.0, 9.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, h, 8.5, 6.5, ctx.rivers);
    paintTileDisc(ctx, s.x, s.z, 5.2, 5, true);
    placeInst(ctx, 'bldg_switchback_ostal', s.x - 5.2, s.z - 2.6, 0.9, 0.94, 'hamlet_switchback', 'Switchback Shepherd Ostal', { registerDoorway: true });
    placeInst(ctx, 'bldg_tollkeeper_cottage', s.x + 5.4, s.z + 2.2, -1.1, 0.92, 'hamlet_switchback', "Toll-Keeper's Cottage", { registerDoorway: true });
    placeInst(ctx, 'npc_merchant_peddler', s.x - 1.4, s.z + 2.6, 0.4, 1.0, 'hamlet_switchback', 'Traveling Mountain Peddler', { occRadius: 0.7 });
    placeInst(ctx, 'npc_sheep_flock', s.x + 6.8, s.z - 4.4, -0.6, 1.0, 'hamlet_switchback', 'Hillside Grazing Ewes', { occRadius: 1.1 });
    placeInst(ctx, 'prop_campfire_traveler', s.x - 3.6, s.z + 3.2, 0.2, 0.95, 'hamlet_switchback', undefined, { occRadius: 0.9 });
    addPickup(ctx, { id: 'pk_herb_ironroot_1', zone: 'overworld', region: 'hamlet_switchback', kind: 'herb', x: s.x + 4.4, z: s.z - 3.2, label: 'Alpine Ironroot Cluster', itemId: 'mat_ironroot', qty: 2 });
    s.spawnX = Math.round(s.x);
    s.spawnZ = Math.round(s.z + 0.5);
    markWalkProtected(ctx, s.spawnX, s.spawnZ, 2);
  }

  // 2. HIGH SHEPHERD PASSES (Hearth-Stone #1 & Cave Bear Den)
  {
    const s = sites.shepherd_passes;
    const h = clamp(Math.round(s.h * 2) / 2, 7.5, 12.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, h, 12.5, 8.5, ctx.rivers);
    paintTileDisc(ctx, s.x, s.z, 7.5, 1, true);
    placeInst(ctx, 'kit_limestone_cave_den', s.x - 6.8, s.z - 7.2, 0.55, 1.12, 'shepherd_passes', 'Cave Bear Den', { occRadius: 2.6 });
    placeInst(ctx, 'bldg_abandoned_shepherd_hut', s.x + 7.2, s.z - 5.4, -0.7, 0.94, 'shepherd_passes', 'Abandoned Shepherd Hut', { registerDoorway: true });
    placeInst(ctx, 'bldg_cheesemaker_bothy', s.x + 8.4, s.z + 3.6, -1.8, 0.90, 'shepherd_passes', "Summer Cheese-Maker's Bothy", { registerDoorway: true });
    placeInst(ctx, 'terrain_cliff_arch', s.x - 0.5, s.z + 9.2, 0.1, 1.14, 'shepherd_passes', 'High Pass Natural Limestone Arch', { skipOcc: true });
    ctx.occ.addClearBox(s.x - 0.5, s.z + 9.2, 0.1, 4.2, 2.8, 'arch');
    placeInst(ctx, 'kit_standing_stone_ring', s.x - 3.2, s.z - 1.2, 0.3, 1.05, 'shepherd_passes', undefined, { skipOcc: true });
    paintTileDisc(ctx, s.x - 3.2, s.z - 1.2, 3.2, 10, true);
    const h1 = placeInst(ctx, 'terrain_hearth_stone', s.x - 3.2, s.z - 1.2, 0.2, 1.14, 'shepherd_passes', 'Hearth-Stone #1 (Shepherd Pass)', { occRadius: 1.4 });
    ctx.hearthCoords.set(1, [h1.x, h1.y + 1.8, h1.z]);
    placeBlightedSnagNear(ctx, s.x - 3.2, s.z - 1.2, -3.4, 2.6, 'shepherd_passes', 'Hearth-Blighted Alpine Snag');
    placeInst(ctx, 'terrain_loot_chest', s.x - 4.8, s.z - 4.6, 0.55, 1.0, 'shepherd_passes', "Shepherd's Hidden Cache", { occRadius: 0.9 });
    placeInst(ctx, 'npc_villager_man', s.x + 4.4, s.z + 4.4, -0.8, 1.0, 'shepherd_passes', 'Stranded Alpine Shepherd', { occRadius: 0.7 });
    placeInst(ctx, 'npc_sheep_flock', s.x + 6.4, s.z + 6.4, -0.4, 1.0, 'shepherd_passes', 'Surviving Alpine Flock', { occRadius: 1.1 });
    placeInst(ctx, 'enemy_mountain_bear', s.x - 4.4, s.z - 3.8, 0.6, 1.08, 'shepherd_passes', 'Corrupted Cave Bear (Miniboss)', { occRadius: 1.0 });
    placeInst(ctx, 'enemy_dire_wolf', s.x - 1.6, s.z + 2.4, 0.2, 1.0, 'shepherd_passes', 'Alpha Pyrenean Dire Wolf', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_dire_wolf', s.x + 2.4, s.z - 3.2, -0.5, 0.98, 'shepherd_passes', 'Pack Dire Wolf', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_dire_wolf', s.x - 6.2, s.z + 3.8, 0.9, 0.98, 'shepherd_passes', 'Stalking Dire Wolf', { occRadius: 0.8 });
    addPickup(ctx, { id: 'pk_book_02', zone: 'overworld', region: 'shepherd_passes', kind: 'book', x: s.x + 3.8, z: s.z + 1.2, label: 'Treatise of the Seven Warm Stones', bookId: 'book_02_seven_warm_stones' });
    addPickup(ctx, { id: 'pk_book_15', zone: 'overworld', region: 'shepherd_passes', kind: 'book', x: s.x - 1.2, z: s.z - 3.4, label: 'Charcoal Rubbing of Stone #1', bookId: 'book_15_shepherd_rubbing' });
    addPickup(ctx, { id: 'pk_herb_lavender_1', zone: 'overworld', region: 'shepherd_passes', kind: 'herb', x: s.x + 4.2, z: s.z - 1.6, label: 'Frost-Lavender Clump', itemId: 'mat_frost_lavender', qty: 2 });
    s.spawnX = Math.round(s.x + 1.5);
    s.spawnZ = Math.round(s.z + 4.5);
    markWalkProtected(ctx, s.spawnX, s.spawnZ, 2);
  }

  // 3. WHISPERING PINE CROSSROADS (Hearth-Stone #2 & Brigand Ambush Camp)
  {
    const s = sites.pine_crossroads;
    const h = clamp(Math.round(s.h * 2) / 2, 3.0, 6.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, h, 11.5, 7.5, ctx.rivers);
    paintTileDisc(ctx, s.x, s.z, 5.2, 4, true);

    // Put Brigand Camp neatly on the East flank (well off center roadway!)
    const campX = s.x + 6.4;
    const campZ = s.z - 2.6;
    placeInst(ctx, 'terrain_camp_tent', campX + 1.8, campZ - 1.4, -1.2, 1.0, 'pine_crossroads', 'Brigand Command Tent', { occRadius: 1.7 });
    placeInst(ctx, 'prop_campfire_traveler', campX - 0.6, campZ + 0.6, 0.2, 0.96, 'pine_crossroads', undefined, { occRadius: 0.9 });
    placeInst(ctx, 'kit_spike_barricade', campX - 2.2, campZ + 2.8, 0.35, 0.95, 'pine_crossroads', undefined, { occRadius: 1.2 });
    placeInst(ctx, 'terrain_loot_chest', campX + 2.6, campZ + 1.4, -0.8, 1.0, 'pine_crossroads', 'Stolen Tavern Strongbox', { occRadius: 0.9 });

    // Forester's Cabin on the West flank
    placeInst(ctx, 'bldg_forester_cabin', s.x - 8.4, s.z + 4.6, 1.15, 0.92, 'pine_crossroads', "Forester's Cabin", { registerDoorway: true });
    placeInst(ctx, 'kit_watch_chapel_knoll', s.x + 7.6, s.z - 9.2, -0.5, 1.02, 'pine_crossroads', 'Ruined Crossroads Chapel', { occRadius: 2.3 });
    placeInst(ctx, 'terrain_merchant_wagon', s.x - 3.6, s.z - 5.2, 0.5, 1.0, 'pine_crossroads', 'Overturned Wine Wagon', { occRadius: 1.7 });
    placeInst(ctx, 'terrain_road_signpost', s.x - 3.0, s.z + 2.8, 0.4, 1.0, 'pine_crossroads', 'Crossroads Signpost', { occRadius: 0.8 });

    // Hearth-Stone #2 on the NW edge of the clearing
    const h2X = s.x - 7.8;
    const h2Z = s.z - 4.4;
    paintTileDisc(ctx, h2X, h2Z, 3.3, 10, true);
    placeInst(ctx, 'kit_standing_stone_ring', h2X, h2Z, 0.2, 1.04, 'pine_crossroads', undefined, { skipOcc: true });
    const h2 = placeInst(ctx, 'terrain_hearth_stone', h2X, h2Z, 0.3, 1.14, 'pine_crossroads', 'Hearth-Stone #2 (Pine Crossroads)', { occRadius: 1.4 });
    ctx.hearthCoords.set(2, [h2.x, h2.y + 1.8, h2.z]);
    placeBlightedSnagNear(ctx, h2X, h2Z, -3.4, -1.8, 'pine_crossroads', 'Hearth-Ring Blighted Snag');

    placeInst(ctx, 'npc_villager_man', s.x - 5.6, s.z + 5.2, 0.7, 1.0, 'pine_crossroads', 'Forest Woodcutter', { skipOcc: true });
    placeInst(ctx, 'enemy_brigand', campX - 1.4, campZ - 0.6, -1.2, 1.04, 'pine_crossroads', 'Captain Reynaud (Brigand)', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', campX + 0.4, campZ + 2.6, -0.8, 1.0, 'pine_crossroads', 'Brigand Crossbowman', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', s.x + 5.6, s.z - 6.6, -0.5, 1.0, 'pine_crossroads', 'Chapel Sniper Crossbowman', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_coven_witch', h2X + 1.8, h2Z + 2.0, 0.5, 1.02, 'pine_crossroads', 'Mother Sybille (Coven Witch)', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_wild_boar', s.x - 4.4, s.z + 8.2, 0.4, 1.0, 'pine_crossroads', 'Pyrenean Great Boar', { occRadius: 0.85 });

    addPickup(ctx, { id: 'pk_book_03', zone: 'overworld', region: 'pine_crossroads', kind: 'book', x: campX - 1.8, z: campZ + 1.2, label: 'Sealed Brigand Orders', bookId: 'book_03_brigand_orders' });
    addPickup(ctx, { id: 'pk_cask_gaston', zone: 'overworld', region: 'pine_crossroads', kind: 'cask', x: s.x - 2.4, z: s.z - 3.8, label: "Gaston's Mulled-Wine Cask", itemId: 'qst_gaston_cask', qty: 1 });
    s.spawnX = Math.round(s.x);
    s.spawnZ = Math.round(s.z + 1.2);
    markWalkProtected(ctx, s.spawnX, s.spawnZ, 2);
  }

  // 4. WEEPING RIVER SHRINE (Hearth-Stone #4, Waterfall, Dock & Rowboat!)
  {
    const s = sites.river_shrine;
    const h = clamp(Math.round(s.h * 2) / 2, 2.2, 4.8);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, h, 9.5, 6.5, ctx.rivers);
    paintTileDisc(ctx, s.x, s.z, 5.2, 6, true);

    placeInst(ctx, 'bldg_weeping_river_sanctum', s.x - 4.8, s.z - 3.8, 0.65, 1.12, 'river_shrine', 'Weeping River Sanctum', { registerDoorway: true });
    placeInst(ctx, 'bldg_ferryman_tollhouse', s.x + 4.8, s.z + 4.6, -0.85, 0.92, 'river_shrine', "Ferryman's Tollhouse", { registerDoorway: true });
    const h4X = s.x - 2.4;
    const h4Z = s.z + 2.6;
    const h4 = placeInst(ctx, 'terrain_hearth_stone', h4X, h4Z, 0.5, 1.14, 'river_shrine', 'Hearth-Stone #4 (Tainted Ford)', { occRadius: 1.4 });
    paintTileDisc(ctx, h4.x, h4.z, 2.9, 10, true);
    ctx.hearthCoords.set(4, [h4.x, h4.y + 1.8, h4.z]);
    placeInst(ctx, 'terrain_loot_chest', s.x - 4.8, s.z - 0.6, 0.8, 1.0, 'river_shrine', 'River Sanctum Relic Chest', { occRadius: 0.9 });

    // Place Timber Dock & Moored Rowboat cleanly along the nearest tributary shoreline!
    const nr = ctx.rivers.nearestSample(s.x, s.z, 'trib');
    const rs = nr.sample;
    const toSiteX = s.x - rs.x;
    const toSiteZ = s.z - rs.z;
    const dLen = Math.hypot(toSiteX, toSiteZ) || 1;
    const ux = toSiteX / dLen;
    const uz = toSiteZ / dLen;
    const dockX = rs.x + ux * (rs.w + 0.5);
    const dockZ = rs.z + uz * (rs.w + 0.5);
    const dockYaw = Math.atan2(uz, -ux); // local +X points into river!
    placeInst(ctx, 'prop_wooden_dock_pier', dockX, dockZ, dockYaw, 1.05, 'river_shrine', 'Ferryman Timber Pier', {
      yOverride: WATER_LEVEL + 0.25,
      occRadius: 2.2,
    });
    // Rowboat floating cleanly IN water beside the pier!
    placeInst(ctx, 'terrain_river_rowboat', rs.x + ux * (rs.w - 1.1) + rs.tx * 2.2, rs.z + uz * (rs.w - 1.1) + rs.tz * 2.2, Math.atan2(rs.tx, rs.tz), 1.0, 'river_shrine', 'Moored River Rowboat', {
      yOverride: WATER_LEVEL - 0.04,
      skipOcc: true,
    });
    // Cascade Waterfall upstream on the tributary!
    const upIdx = Math.max(4, ctx.rivers.trib.indexOf(rs) - 10);
    const upS = ctx.rivers.trib[upIdx];
    placeInst(ctx, 'kit_river_cascade_falls', upS.x, upS.z, Math.atan2(upS.tx, upS.tz), 1.25, 'river_shrine', 'Pyrenean River Cascade', {
      yOverride: WATER_LEVEL - 0.1,
      skipOcc: true,
    });
    // Weeping Willow safely downstream on dry bank well clear of the pier so BOTH shine unobstructed!
    const wilX = rs.x + ux * (rs.w + 4.0) + rs.tx * 7.8;
    const wilZ = rs.z + uz * (rs.w + 4.0) + rs.tz * 7.8;
    if (ctx.rivers.waterDist(wilX, wilZ) > 2.8 && !ctx.occ.overlaps(wilX, wilZ, 2.4)) {
      placeInst(ctx, 'kit_weeping_willow_tree', wilX, wilZ, 0.4, 1.04, 'river_shrine', 'Weeping Bank Willow', { occRadius: 2.0 });
    }

    placeInst(ctx, 'npc_villager_man', s.x + 2.4, s.z + 2.6, -0.6, 1.0, 'river_shrine', 'Old River Ferryman', { skipOcc: true });
    placeInst(ctx, 'enemy_river_wraith', s.x - 1.2, s.z - 2.6, 0.5, 1.02, 'river_shrine', 'Weeping River Wraith', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_river_wraith', s.x + 2.2, s.z - 1.8, -0.5, 0.98, 'river_shrine', 'Mistbound Spirit', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_coven_acolyte', h4X - 2.2, h4Z + 1.2, 0.8, 1.0, 'river_shrine', 'Stream-Poisoning Cultist', { occRadius: 0.8 });

    addPickup(ctx, { id: 'pk_book_05', zone: 'overworld', region: 'river_shrine', kind: 'book', x: s.x - 2.6, z: s.z - 1.4, label: 'Drowned Locket Inscription', bookId: 'book_05_drowned_locket' });
    addPickup(ctx, { id: 'pk_book_17', zone: 'overworld', region: 'river_shrine', kind: 'book', x: s.x + 2.4, z: s.z + 2.2, label: "Ferryman's Tollbook", bookId: 'book_17_ferryman_tollbook' });
    s.spawnX = Math.round(s.x + 1.2);
    s.spawnZ = Math.round(s.z + 0.5);
    markWalkProtected(ctx, s.spawnX, s.spawnZ, 2);
  }

  // 5. SUNKEN ABBEY OF SAINTE-CROIX (Hearth-Stone #6 & Gothic Cloister)
  {
    const s = sites.sunken_abbey;
    const h = clamp(Math.round(s.h * 2) / 2, 5.5, 10.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, h, 12.0, 8.5, ctx.rivers);
    paintTileDisc(ctx, s.x, s.z, 8.2, 6, true);

    placeInst(ctx, 'kit_abbey_cloister_arcade', s.x - 3.6, s.z - 3.2, 0.08, 1.02, 'sunken_abbey', 'Sunken Abbey Cloister Arcade', { occRadius: 3.9 });
    placeInst(ctx, 'kit_abbey_rose_window_wall', s.x + 5.2, s.z - 3.0, -Math.PI / 2, 1.04, 'sunken_abbey', 'Gothic Rose-Window Sanctuary Wall', { occRadius: 2.9 });
    placeInst(ctx, 'terrain_abbey_graves', s.x - 4.4, s.z + 3.8, 0.2, 1.06, 'sunken_abbey', 'Abbey Cemetery & Sarcophagus', { occRadius: 1.6 });
    placeInst(ctx, 'terrain_abbey_graves', s.x + 4.8, s.z + 4.0, -0.35, 1.04, 'sunken_abbey', 'Cloister Graveyard Stones', { occRadius: 1.6 });
    placeInst(ctx, 'kit_iron_cemetery_fence', s.x - 5.2, s.z + 7.2, 0.08, 1.0, 'sunken_abbey', undefined, { occRadius: 1.6 });
    placeInst(ctx, 'kit_iron_cemetery_fence', s.x + 5.4, s.z + 7.2, -0.08, 1.0, 'sunken_abbey', undefined, { occRadius: 1.6 });
    // Center entry gap at s.x, s.z + 7.2 left wide open & walkable!
    markWalkProtected(ctx, s.x, s.z + 7.2, 2);

    const h6X = s.x + 1.8;
    const h6Z = s.z + 4.4;
    const h6 = placeInst(ctx, 'terrain_hearth_stone', h6X, h6Z, -0.8, 1.15, 'sunken_abbey', 'Hearth-Stone #6 (Cloister Relic)', { occRadius: 1.4 });
    paintTileDisc(ctx, h6.x, h6.z, 3.0, 10, true);
    ctx.hearthCoords.set(6, [h6.x, h6.y + 1.8, h6.z]);
    placeBlightedSnagNear(ctx, h6X, h6Z, 5.0, 2.0, 'sunken_abbey', 'Abbey Hearth Blighted Snag');
    placeInst(ctx, 'terrain_loot_chest', s.x + 2.8, s.z - 2.6, -1.2, 1.0, 'sunken_abbey', "Abbot's Reliquary Chest", { occRadius: 0.9 });

    placeInst(ctx, 'enemy_stone_gargoyle', s.x + 1.2, s.z - 0.8, -0.6, 1.12, 'sunken_abbey', 'Awakened Abbey Gargoyle', { occRadius: 0.95 });
    placeInst(ctx, 'enemy_abbey_penitent', s.x - 2.4, s.z + 1.4, 0.4, 1.04, 'sunken_abbey', 'Risen Abbey Penitent Captain', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_abbey_penitent', s.x + 2.4, s.z + 1.8, -0.6, 1.0, 'sunken_abbey', 'Cursed Cloister Knight', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_skeletal_miner', s.x - 1.8, s.z + 4.2, 0.2, 0.98, 'sunken_abbey', 'Risen Grave-Digger', { occRadius: 0.8 });

    addPickup(ctx, { id: 'pk_book_08', zone: 'overworld', region: 'sunken_abbey', kind: 'book', x: s.x - 1.6, z: s.z + 6.0, label: 'Chronicle of Sainte-Croix', bookId: 'book_08_abbey_chronicle' });
    s.spawnX = Math.round(s.x - 0.5);
    s.spawnZ = Math.round(s.z + 6.2);
    markWalkProtected(ctx, s.spawnX, s.spawnZ, 2);
  }

  // 6. WATCHTOWER RIDGE (Hearth-Stone #7 & Master Corvin!)
  {
    const s = sites.watchtower_ridge;
    const h = clamp(Math.round(s.h * 2) / 2, 8.5, 13.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, h, 10.5, 8.5, ctx.rivers);
    paintTileDisc(ctx, s.x, s.z, 7.2, 6, true);

    placeInst(ctx, 'terrain_watchtower', s.x + 3.6, s.z - 3.6, -2.35, 1.24, 'watchtower_ridge', 'Black Hearth Signal Watchtower', { registerDoorway: true });
    placeInst(ctx, 'terrain_cliff_arch', s.x - 7.8, s.z - 1.4, Math.PI / 2, 1.14, 'watchtower_ridge', 'Ridge Precipice Natural Arch', { skipOcc: true });
    ctx.occ.addClearBox(s.x - 7.8, s.z - 1.4, Math.PI / 2, 4.2, 2.8, 'arch');
    placeInst(ctx, 'kit_ridge_parapet_wall', s.x + 5.6, s.z + 3.2, -0.45, 1.0, 'watchtower_ridge', undefined, { occRadius: 1.8 });
    placeInst(ctx, 'kit_ridge_parapet_wall', s.x + 1.2, s.z + 6.6, -0.1, 1.0, 'watchtower_ridge', undefined, { occRadius: 1.8 });

    const h7X = s.x - 1.8;
    const h7Z = s.z - 2.6;
    paintTileDisc(ctx, h7X, h7Z, 3.4, 10, true);
    placeInst(ctx, 'kit_standing_stone_ring', h7X, h7Z, 0.2, 1.05, 'watchtower_ridge', undefined, { skipOcc: true });
    const h7 = placeInst(ctx, 'terrain_hearth_stone', h7X, h7Z, -0.5, 1.18, 'watchtower_ridge', 'Hearth-Stone #7 (Beacon Stone)', { occRadius: 1.4 });
    ctx.hearthCoords.set(7, [h7.x, h7.y + 1.8, h7.z]);
    placeBlightedSnagNear(ctx, h7X, h7Z, -6.0, -4.2, 'watchtower_ridge');

    placeInst(ctx, 'enemy_coven_warlock', h7X + 1.4, h7Z + 2.4, -0.5, 1.08, 'watchtower_ridge', 'Master Corvin (Black Hearth Warlock)', { occRadius: 0.85 });
    placeInst(ctx, 'enemy_coven_acolyte', h7X - 2.2, h7Z + 1.6, 0.4, 1.0, 'watchtower_ridge', 'Beacon Chanter Acolyte', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', s.x + 3.2, s.z + 2.6, -0.9, 1.0, 'watchtower_ridge', 'Ridge Crossbowman Sentry', { occRadius: 0.8 });

    addPickup(ctx, { id: 'pk_book_09', zone: 'overworld', region: 'watchtower_ridge', kind: 'book', x: s.x + 0.6, z: s.z + 2.8, label: 'Watchtower Acoustic Chart', bookId: 'book_09_watchtower_chart' });
    addPickup(ctx, { id: 'pk_book_21', zone: 'overworld', region: 'watchtower_ridge', kind: 'book', x: s.x - 3.2, z: s.z + 4.4, label: "Corvin's Ritual Notes", bookId: 'book_21_corvin_ritual_notes' });
    s.spawnX = Math.round(s.x - 3.6);
    s.spawnZ = Math.round(s.z + 2.4);
    markWalkProtected(ctx, s.spawnX, s.spawnZ, 2);
  }
}

// ─── Stage 9: Global Occupancy-Guarded Biome Forests, Reeds & Rocks ──────

function scatterWildernessBiomes(ctx: GeneratorContext): void {
  const W = ctx.W;
  const D = ctx.D;

  const coniferSpecies = [
    'tree_windswept_crag_pine',
    'terrain_pine_cluster',
    'tree_alpine_cypress',
    'tree_tall_larch_gold',
    'tree_snow_dusted_spruce',
  ];
  const valleyBroadleaf = [
    'tree_beech_canopy',
    'tree_ancient_gnarled_oak',
    'tree_crimson_maple',
    'terrain_autumn_birch',
    'tree_young_birch_sapling_grove',
    'tree_blossoming_apple_orchard',
  ];
  const bushSpecies = [
    'foliage_berry_hawthorn_bush',
    'foliage_wild_rose_thicket',
    'foliage_woodland_fern_moss_cluster',
    'foliage_sunlit_meadow_wildflowers',
    'foliage_lavender_herb_patch',
    'prop_wildflower_bush_cluster',
  ];
  const rockSpecies = [
    'rock_mossy_forest_boulders',
    'rock_split_cleft_boulder',
    'rock_limestone_spire_crag',
    'rock_jagged_slate_ridge',
    'rock_overhanging_ledge_shelter',
    'rock_scree_talus_pile',
    'rock_flat_stepping_outcrop',
    'rock_snow_capped_alpine_tor',
  ];

  // Helper verifying STRICT zero-water, zero-road, zero-steep-slope, zero-overlap invariants!
  const canPlaceWild = (x: number, z: number, r: number, minWaterPad: number, minRoadPad: number, maxSlopeDelta: number): boolean => {
    if (x < 6 || x > W - 6 || z < 6 || z > D - 6) return false;
    const ix = Math.round(x);
    const iz = Math.round(z);
    const tt = ctx.tileType[iz * W + ix];
    // Never place on water, cobble, dirt road, plaza, wheat, or blight!
    if (tt === 8 || tt === 4 || tt === 5 || tt === 6 || tt === 3 || tt === 10) return false;

    const h = getH(ctx, x, z);
    if (h < WATER_LEVEL + 0.45 || h > 19.2) return false;

    // Center + 8 perimeter points must ALL be dry & off roads!
    const wd = ctx.rivers.waterDist(x, z);
    if (wd < r + minWaterPad + 0.4) return false;
    const rd = ctx.roadDist[iz * W + ix];
    if (rd < r + minRoadPad + 0.55) return false;

    let minH = h;
    let maxH = h;
    const dDiag = r * 0.75;
    const dirs: Array<[number, number]> = [
      [r, 0], [-r, 0], [0, r], [0, -r],
      [dDiag, dDiag], [-dDiag, dDiag], [dDiag, -dDiag], [-dDiag, -dDiag],
    ];
    for (const [dx, dz] of dirs) {
      const px = clamp(x + dx, 1, W - 2);
      const pz = clamp(z + dz, 1, D - 2);
      if (ctx.rivers.waterDist(px, pz) < 1.5) return false;
      const prd = ctx.roadDist[Math.round(pz) * W + Math.round(px)];
      if (prd < 1.35) return false;
      const ptt = ctx.tileType[Math.round(pz) * W + Math.round(px)];
      if (ptt === 8 || ptt === 4 || ptt === 5 || ptt === 6 || ptt === 3) return false;
      const ph = getH(ctx, px, pz);
      if (ph < minH) minH = ph;
      if (ph > maxH) maxH = ph;
    }
    if (maxH - minH > maxSlopeDelta) return false;
    if (ctx.occ.overlaps(x, z, r, 0.35)) return false;
    return true;
  };

  // 1. Lush Organic Biome Forests (~460 varied Style-10 trees arranged in natural groves & sunlit glades!)
  const treeTarget = 470;
  let treeCount = 0;
  for (let attempt = 0; attempt < 5200 && treeCount < treeTarget; attempt++) {
    const x = 7 + ctx.rng() * (W - 14);
    const z = 7 + ctx.rng() * (D - 14);
    const groveDensity = fbm2(x / 28, z / 28, ctx.seed + 911, 3);
    // Natural groves and open sunlit meadows!
    if (groveDensity < 0.37 && ctx.rng() > 0.14) continue;

    const h = getH(ctx, x, z);
    let asset: string;
    if (h >= 14.2) {
      asset = ctx.rng() < 0.65 ? 'tree_snow_dusted_spruce' : 'tree_windswept_crag_pine';
    } else if (h >= 9.6) {
      asset = coniferSpecies[Math.floor(ctx.rng() * 4)];
    } else if (z > 135 && x < 115 && ctx.rng() < 0.14) {
      asset = 'tree_blossoming_apple_orchard';
    } else {
      const autumnPocket = fbm2(x / 34, z / 34, ctx.seed + 1103, 2);
      if (autumnPocket > 0.60) {
        asset = ['tree_crimson_maple', 'terrain_autumn_birch', 'tree_tall_larch_gold'][Math.floor(ctx.rng() * 3)];
      } else if (ctx.rng() < 0.56) {
        asset = valleyBroadleaf[Math.floor(ctx.rng() * 5)];
      } else {
        asset = coniferSpecies[Math.floor(ctx.rng() * 4)];
      }
    }

    const scale = 0.88 + ctx.rng() * 0.28;
    const fp = getModelFootprint(asset, scale);
    const r = Math.max(fp.hx, fp.hz);
    if (!canPlaceWild(x, z, r, 1.8, 1.65, 1.35)) continue;

    const reg = h >= 13 ? 'wild_mountains' : 'wild_forest';
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, reg, undefined, { occRadius: r });
    treeCount++;
  }

  // 2. Graceful Riverside Weeping Willows (strictly on DRY banks, waterDist in [2.6..4.8]!)
  let willowCount = 0;
  for (let i = 6; i < ctx.rivers.all.length - 6 && willowCount < 10; i += 14) {
    const s = ctx.rivers.all[i];
    const side = ctx.rng() < 0.5 ? 1 : -1;
    const wx = s.x + s.nx * side * (s.w + 3.4);
    const wz = s.z + s.nz * side * (s.w + 3.4);
    const fp = getModelFootprint('kit_weeping_willow_tree', 1.0);
    if (!canPlaceWild(wx, wz, Math.max(fp.hx, fp.hz), 1.6, 2.2, 1.1)) continue;
    placeInst(ctx, 'kit_weeping_willow_tree', wx, wz, ctx.rng() * Math.PI * 2, 0.95 + ctx.rng() * 0.16, 'wild_flora', undefined, {
      occRadius: Math.max(fp.hx, fp.hz),
    });
    willowCount++;
  }

  // 3. Natural Meadow Wildflowers, Bushes, Ferns & Fallen Logs (~190 ground accents, ZERO in water/roads!)
  let bushCount = 0;
  for (let attempt = 0; attempt < 2600 && bushCount < 190; attempt++) {
    const x = 8 + ctx.rng() * (W - 16);
    const z = 8 + ctx.rng() * (D - 16);
    const asset = ctx.rng() < 0.11 ? 'prop_fallen_log_stump' : bushSpecies[Math.floor(ctx.rng() * bushSpecies.length)];
    const scale = 0.85 + ctx.rng() * 0.25;
    const fp = getModelFootprint(asset, scale);
    const r = Math.max(0.75, Math.max(fp.hx, fp.hz));
    if (!canPlaceWild(x, z, r, 1.5, 1.45, 0.95)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, 'wild_flora', undefined, { occRadius: r });
    bushCount++;
  }

  // 4. Varied Pyrenean Rock Crags & Mossy Boulders (~95 rocks across all 8 species!)
  let rockCount = 0;
  for (let attempt = 0; attempt < 1800 && rockCount < 95; attempt++) {
    const x = 8 + ctx.rng() * (W - 16);
    const z = 8 + ctx.rng() * (D - 16);
    const h = getH(ctx, x, z);
    const asset =
      h >= 14.0
        ? 'rock_snow_capped_alpine_tor'
        : h >= 9.0
        ? rockSpecies[2 + Math.floor(ctx.rng() * 4)]
        : rockSpecies[Math.floor(ctx.rng() * 4)];
    const scale = 0.85 + ctx.rng() * 0.34;
    const fp = getModelFootprint(asset, scale);
    const r = Math.max(fp.hx, fp.hz);
    if (!canPlaceWild(x, z, r, 1.6, 1.7, 1.65)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, 'wild_mountains', undefined, { occRadius: r });
    rockCount++;
  }

  // 5. Aquatic Shoreline Reeds & Lilies ONLY along gentle riverbanks (strictly clear of bridges!)
  let reedCount = 0;
  for (let i = 4; i < ctx.rivers.all.length - 4 && reedCount < 28; i += 8) {
    const s = ctx.rivers.all[i];
    if (ctx.bridges.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < b.halfLen + 5.0)) continue;
    const side = i % 16 === 4 ? 1 : -1;
    const rx = s.x + s.nx * side * (s.w - 0.15);
    const rz = s.z + s.nz * side * (s.w - 0.15);
    if (rx < 5 || rx > W - 5 || rz < 5 || rz > D - 5) continue;
    if (ctx.occ.overlaps(rx, rz, 1.2)) continue;
    placeInst(ctx, 'foliage_river_reeds_lilies', rx, rz, ctx.rng() * Math.PI * 2, 0.92 + ctx.rng() * 0.2, 'wild_flora', undefined, {
      yOverride: WATER_LEVEL - 0.06,
      occRadius: 0.9,
    });
    reedCount++;
  }
}

// ─── Stage 9B: Exact Walkable blockedTiles[] Builder ─────────────────────

const NON_BLOCKING_ASSETS = new Set([
  'terrain_stone_bridge',
  'kit_stone_staircase_wide',
  'terrain_cliff_arch',
  'kit_toll_gatehouse_arch',
  'terrain_city_gate',
  'kit_standing_stone_ring',
  'prop_mine_rail_track',
  'dng_mine_rail_curve_switch',
  'kit_wheat_field_patch',
  'foliage_sunlit_meadow_wildflowers',
  'foliage_lavender_herb_patch',
  'foliage_woodland_fern_moss_cluster',
  'foliage_river_reeds_lilies',
  'prop_wildflower_bush_cluster',
  'prop_laundry_garden_patch',
  'terrain_river_rowboat',
  'kit_river_cascade_falls',
  'kit_stepping_stone_ford',
]);

function computeBlockedTiles(ctx: GeneratorContext): number[] {
  const W = ctx.W;
  const D = ctx.D;
  const blocked = new Uint8Array(W * D);

  // 1. Mark bridge deck tiles so nothing can ever accidentally block a bridge walkway
  const bridgeWalk = new Uint8Array(W * D);
  for (const br of ctx.bridges) {
    const cosY = Math.cos(br.yaw);
    const sinY = Math.sin(br.yaw);
    const rad = Math.ceil(br.halfLen + 4);
    for (let z = Math.max(1, Math.floor(br.z - rad)); z <= Math.min(D - 2, Math.ceil(br.z + rad)); z++) {
      for (let x = Math.max(1, Math.floor(br.x - rad)); x <= Math.min(W - 2, Math.ceil(br.x + rad)); x++) {
        const dx = x - br.x;
        const dz = z - br.z;
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        if (Math.abs(lx) <= br.halfLen + 2.5 && Math.abs(lz) <= 1.2) {
          bridgeWalk[z * W + x] = 1;
        }
      }
    }
  }

  // 2. Rasterize every solid 3D object's oriented OBB footprint into blocked[]!
  for (const inst of ctx.instances) {
    const a = inst.asset;
    if (
      NON_BLOCKING_ASSETS.has(a) ||
      a.startsWith('npc_') ||
      a.startsWith('enemy_') ||
      a.startsWith('fantasy_') ||
      inst.label === 'Collapsed Château Masonry'
    ) {
      continue;
    }

    const fp = getModelFootprint(a, inst.scale || 1);
    const isTree =
      a.startsWith('tree_') ||
      a === 'terrain_pine_cluster' ||
      a === 'terrain_autumn_birch' ||
      a === 'terrain_oak_wheat' ||
      a === 'kit_weeping_willow_tree';
    const isThinWall =
      a === 'kit_city_wall_catwalk' ||
      a === 'kit_city_wall_stairs' ||
      a === 'kit_retaining_wall_straight' ||
      a === 'kit_iron_cemetery_fence' ||
      a === 'kit_ridge_parapet_wall' ||
      a === 'prop_timber_fence_pen';

    // Trees block only their solid trunk base (not overhead leafy crown); buildings & walls block full solid OBB!
    const hx = isTree ? 0.52 : isThinWall ? fp.hx + 0.15 : Math.max(0.45, fp.hx - 0.15);
    const hz = isTree ? 0.52 : isThinWall ? Math.max(0.55, fp.hz + 0.12) : Math.max(0.45, fp.hz - 0.15);
    const rad = Math.ceil(Math.hypot(hx, hz) + 1);
    const cosY = Math.cos(inst.yaw || 0);
    const sinY = Math.sin(inst.yaw || 0);

    const x0 = Math.max(1, Math.floor(inst.x - rad));
    const x1 = Math.min(W - 2, Math.ceil(inst.x + rad));
    const z0 = Math.max(1, Math.floor(inst.z - rad));
    const z1 = Math.min(D - 2, Math.ceil(inst.z + rad));
    for (let z = z0; z <= z1; z++) {
      const row = z * W;
      for (let x = x0; x <= x1; x++) {
        if (bridgeWalk[row + x]) continue;
        const dx = x - inst.x;
        const dz = z - inst.z;
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        if (Math.abs(lx) <= hx && Math.abs(lz) <= hz) {
          blocked[row + x] = 1;
        }
      }
    }
  }

  // 3. Always keep protected spawns, bridge approaches, stairs & doorway thresholds 100% walkable!
  for (const idx of ctx.protectedWalkTiles) {
    if (ctx.tileType[idx] !== 8 || bridgeWalk[idx]) {
      blocked[idx] = 0;
    }
  }

  const out: number[] = [];
  for (let i = 0; i < blocked.length; i++) {
    if (blocked[i]) out.push(i);
  }
  return out;
}

// ─── Public Generator Entry Point ────────────────────────────────────────

export function generateProceduralOverworld(
  seed = DEFAULT_WORLD_SEED,
  existingDungeons?: {
    dungeon_mines?: WorldZoneData;
    dungeon_crypt?: WorldZoneData;
    dungeonRegions?: WorldRegionData[];
    assetManifest?: Record<string, unknown>;
  }
): WorldData {
  const cleanSeed = Number.isFinite(seed) ? Math.floor(Math.abs(seed)) || DEFAULT_WORLD_SEED : DEFAULT_WORLD_SEED;
  const rng = mulberry32(cleanSeed);
  const rivers = buildRiverSystem(cleanSeed, WORLD_W, WORLD_D);
  const { height, tileType } = buildBaseTerrain(cleanSeed, WORLD_W, WORLD_D, rivers);

  const ctx: GeneratorContext = {
    seed: cleanSeed,
    rng,
    W: WORLD_W,
    D: WORLD_D,
    height,
    tileType,
    rivers,
    occ: new OccupancyMap(WORLD_W, WORLD_D),
    roadMask: new Uint8Array(WORLD_W * WORLD_D),
    roadNoGo: new Uint8Array(WORLD_W * WORLD_D),
    roadDist: new Float32Array(WORLD_W * WORLD_D).fill(99),
    bridges: [],
    instances: [],
    pickups: [],
    hearthCoords: new Map(),
    chimneys: [],
    lightAnchors: [],
    protectedWalkTiles: new Set(),
    doorwayPoints: [],
    mineRailPorts: [],
    cryptCleft: [160, 14, 34],
    cryptExit: [162, 37],
    minePortal: [152, 196],
    mineExit: [152, 200],
    chateauTop: [168, 15, 36],
  };

  // Stage 3: Organic 10-region site placement
  const sites = planAllRegions(ctx);

  // Stage 4: Authentic Organic Medieval Towns
  buildMontaillouVillage(ctx, sites.montaillou);
  buildValfoixCity(ctx, sites.valfoix);

  // Stage 5: A* Terrain-Following Roads & 90-Degree Bank-Abutted River Bridges
  buildRoadAndBridgeNetwork(ctx, sites);

  // Stage 6: Shoreline-Marching Watermill & Golden Wheat Farms
  buildWheatFarmsAndWatermill(ctx, sites.wheat_farms);

  // Stage 7: Mathematically Port-Snapped Roman Silver Mine Railway
  buildSilverMinesQuarry(ctx, sites.silver_mines);

  // Stage 8: All remaining 6 Story POIs, Hearths, NPCs, Enemies & Pickups
  buildRemainingPois(ctx, sites);

  // Stage 8B: Re-seat every stone bridge & its approach pads flush against final post-POI terrain
  // so no POI flattenDisc can ever create a vertical step at a bridge abutment!
  for (const b of ctx.bridges) {
    const cosY = Math.cos(b.yaw);
    const sinY = Math.sin(b.yaw);
    const endAX = b.x - cosY * (b.halfLen + 0.6);
    const endAZ = b.z + sinY * (b.halfLen + 0.6);
    const endBX = b.x + cosY * (b.halfLen + 0.6);
    const endBZ = b.z - sinY * (b.halfLen + 0.6);
    const hA = getH(ctx, endAX, endAZ);
    const hB = getH(ctx, endBX, endBZ);
    const finalBankY = Math.max(WATER_LEVEL + 1.05, (hA + hB) * 0.5);
    b.bankY = finalBankY;
    flattenDisc(ctx.height, ctx.W, ctx.D, endAX, endAZ, finalBankY, 2.6, 4.8, ctx.rivers);
    flattenDisc(ctx.height, ctx.W, ctx.D, endBX, endBZ, finalBankY, 2.6, 4.8, ctx.rivers);
    const bInst = ctx.instances.find(
      (inst) => inst.asset === 'terrain_stone_bridge' && Math.hypot(inst.x - b.x, inst.z - b.z) < 0.25
    );
    if (bInst) {
      bInst.y = +(finalBankY - 0.30 * b.scale).toFixed(2);
    }
  }

  // Refresh roadDist after mill lane & Montaillou trails so wilderness scatter respects 100% of roads!
  ctx.roadDist = computeDistanceField(ctx.roadMask, ctx.W, ctx.D);

  // Stage 9: Global Occupancy-Guarded Biome Forests, Wildflowers, Reeds & Rocks
  scatterWildernessBiomes(ctx);

  // Compute exact walkable blockedTiles[]
  const blockedTiles = computeBlockedTiles(ctx);

  // Build dynamic 7 Ley-Lines pointing from each generated Hearth-Stone -> Château de Montaillou!
  const leyNames = [
    'Stone #1 — High Shepherd Passes',
    'Stone #2 — Whispering Pine Crossroads',
    'Stone #3 — Golden Wheat Farms & Mill',
    'Stone #4 — Weeping River Shrine',
    'Stone #5 — Old Roman Silver Mines',
    'Stone #6 — Sunken Abbey of Sainte-Croix',
    'Stone #7 — Watchtower Ridge',
  ];
  const leyLines: WorldLeyLine[] = [];
  for (let id = 1; id <= 7; id++) {
    const from = ctx.hearthCoords.get(id) ?? [120, 6, 120];
    leyLines.push({
      id,
      name: leyNames[id - 1],
      from: [+from[0].toFixed(2), +from[1].toFixed(2), +from[2].toFixed(2)],
      to: [+ctx.chateauTop[0].toFixed(2), +ctx.chateauTop[1].toFixed(2), +ctx.chateauTop[2].toFixed(2)],
    });
  }

  // Dynamic POI Anchors (eliminates EVERY hardcoded coordinate in WorldStreamer/Exploration/Map!)
  const poiAnchors: WorldPoiAnchors = {
    montaillouSpawn: [sites.montaillou.spawnX, sites.montaillou.spawnZ],
    valfoixSpawn: [sites.valfoix.spawnX, sites.valfoix.spawnZ],
    cryptCleft: ctx.cryptCleft,
    cryptExit: ctx.cryptExit,
    minePortal: ctx.minePortal,
    mineExit: ctx.mineExit,
    snowZones: [
      [sites.shepherd_passes.x, sites.shepherd_passes.z, 22],
      [sites.montaillou.x, Math.max(16, sites.montaillou.z - 22), 18],
      [sites.watchtower_ridge.x, sites.watchtower_ridge.z, 16],
    ],
    chimneys: ctx.chimneys,
    lightAnchors: ctx.lightAnchors,
    bridges: ctx.bridges.map((b) => ({
      x: +b.x.toFixed(2),
      z: +b.z.toFixed(2),
      yaw: +b.yaw.toFixed(3),
      scale: +b.scale.toFixed(2),
      halfLen: +b.halfLen.toFixed(2),
      halfW: +b.halfW.toFixed(2),
    })),
    watermill: ctx.watermillInfo,
    mineRailPorts: ctx.mineRailPorts,
  };

  // Build live WorldRegionData[] entries for all 10 overworld regions + preserved dungeons
  const regionOrder = [
    'montaillou',
    'hamlet_switchback',
    'shepherd_passes',
    'pine_crossroads',
    'valfoix',
    'wheat_farms',
    'river_shrine',
    'silver_mines',
    'sunken_abbey',
    'watchtower_ridge',
  ];
  const regions: WorldRegionData[] = regionOrder.map((id) => {
    const s = sites[id];
    const meta = REGION_META[id];
    const regH = getH(ctx, s.spawnX, s.spawnZ);
    return {
      id,
      zone: 'overworld',
      badge: meta.badge,
      accent: meta.accent,
      name: meta.name,
      chunks: `${Math.floor(s.x / 32)},${Math.floor(s.z / 32)}`,
      spawnX: s.spawnX,
      spawnZ: s.spawnZ,
      cam: {
        x: s.spawnX,
        y: +(regH + 1.0).toFixed(2),
        z: s.spawnZ,
        dist: id === 'valfoix' || id === 'montaillou' ? 28 : 24,
        yaw: 0.25,
        pitch: 0.48,
      },
      summary: meta.summary,
      clues: meta.clues,
    };
  });

  if (existingDungeons?.dungeonRegions) {
    for (const dr of existingDungeons.dungeonRegions) {
      if (dr.zone !== 'overworld') regions.push(dr);
    }
  }

  // Round heights to 2 decimals for compact fast JSON serialization
  const roundedHeight = new Array<number>(WORLD_W * WORLD_D);
  for (let i = 0; i < height.length; i++) roundedHeight[i] = Math.round(height[i] * 100) / 100;

  const overworld: WorldZoneData = {
    id: 'overworld',
    name: `Pyrenean Valley of Montaillou (Seed #${cleanSeed})`,
    width: WORLD_W,
    depth: WORLD_D,
    chunkSize: 32,
    waterLevel: WATER_LEVEL,
    height: roundedHeight,
    tileType: Array.from(tileType),
    blockedTiles,
    instances: ctx.instances,
    leyLines,
    pickups: ctx.pickups,
    poiAnchors,
  };

  const zones: Record<string, WorldZoneData> = { overworld };
  if (existingDungeons?.dungeon_mines) zones.dungeon_mines = existingDungeons.dungeon_mines;
  if (existingDungeons?.dungeon_crypt) zones.dungeon_crypt = existingDungeons.dungeon_crypt;

  return {
    version: '4.0-procedural',
    generatedAt: new Date().toISOString(),
    seed: cleanSeed,
    zones,
    regions,
    assetManifest: existingDungeons?.assetManifest,
  };
}
