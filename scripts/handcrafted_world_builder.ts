import type {
  WorldData, WorldInstance, WorldLeyLine, WorldPickupData, WorldPoiAnchors, WorldRegionData, WorldZoneData,
} from '../src/core/types';
import { bakeChunkProceduralRockMask, cloneCliffPresetParams } from '../src/engine/ProceduralCliffBuilder';
import { getAssetFootprint, getModelFootprint } from '../src/world/footprints';
import { makeRingPoints, placeClosedWallLoop, type WallBuilderHost } from './wallLoopBuilder';
import {
  buildRiverSystem, CANONICAL_WORLD_SEED, clamp, computeDistanceField, fbm2, flattenDisc, flattenRect, gradeOrientedPad, lerp, localToWorld,
  mulberry32, OccupancyMap, type PlannedBridge, ridged2, type RiverSystem, routeRoadAStar,
  sampleHeightBilinear, smoothRoadPolyline, smoothstep, terrainRoughness, WATER_LEVEL, WORLD_D, WORLD_W,
} from './worldBuilderMath';

export { CANONICAL_WORLD_SEED };
export const DEFAULT_WORLD_SEED = CANONICAL_WORLD_SEED;

export interface RegionSite {
  id: string; x: number; z: number; h: number; rad: number;
  spawnX: number; spawnZ: number; gates: Array<[number, number]>;
}

const REGION_META: Record<string, { badge: string; accent: string; name: string; summary: string; clues: string }> = {
  montaillou: {
    badge: 'Hub 1 • Pays d’Aillou', accent: '#f59e0b', name: 'Montaillou, Le Castellas & Carnesses',
    summary: 'Terraced Pyrenean castrum stepping up the sunlit southern la solane slope beneath intact 1310 Le Castellas, with Romanesque Chapelle Notre-Dame-de-Carnesses standing watch in the walled churchyard below.',
    clues: 'Rector Pierre Clergue plays a dangerous double game between Bishop Fournier and the Black Hearth; Mengarde’s altar slab in Carnesses hides a secret priest-hole.',
  },
  prades_village: { badge: 'Neighboring Hamlet', accent: '#fb923c', name: "Prades d'Aillou", summary: 'Sister high-plateau wool-weaver village west of Montaillou, ringed by dry-stone sheep paddocks and a cobbled wool-dyeing plaza.', clues: 'Prades’s looms and wool bales shelter coded Cathar letters bound for Catalonia and Ax-les-Thermes.' },
  comus_pastures: { badge: 'High Plateau • Gorge Rim', accent: '#84cc16', name: 'Comus High Pastures', summary: 'Wind-swept alpine limestone plateau perched directly atop the sheer precipice of Gorges de la Frau with walled sheepfolds and a twin-bell chapel.', clues: 'Shepherds whisper of midnight lantern convoys slipping north into the Gorges de la Frau.' },
  camurac_frontier: { badge: 'Eastern Border • Inquisition', accent: '#f97316', name: 'Col de Camurac Frontier', summary: 'Cliff-choked mountain pass sealed wall-to-cliff by Sub-Inquisitor Gaillard de Pomiès’s crenellated toll barrier and Tribunal command pavilion.', clues: 'Travelers wearing yellow penitent crosses or carrying unstamped parchment face Fournier’s search cordon here.' },
  gorges_de_la_frau: { badge: 'Canyon Refuge • Bons Hommes', accent: '#2dd4bf', name: 'Gorges de la Frau', summary: 'Vertiginous limestone chasm carved by the foaming Hers-Vif torrent beneath a massive natural rock arch where Bon Homme Guillaume Bélibaste shelters believers.', clues: 'Only those trusted by Montaillou’s ostals learn the night-time goat path into Bélibaste’s cavern.' },
  montsegur_crag: { badge: '1244 Albigensian Ruin', accent: '#c084fc', name: 'Pog de Montségur Crag', summary: 'Soaring limestone pog pinnacle crowned by the pentagonal 1244 ruined citadel of Montségur, stepped switchbacks, hermitage, and Prat dels Cremats memorial stele.', clues: 'A surviving fragment of the Authié Gospel of John rests on the hermitage lectern.' },
  ax_les_thermes: { badge: 'Hub 3 • Thermal Market', accent: '#06b6d4', name: 'Ax-les-Thermes', summary: 'Gorge-cradled spa town anchored by the steaming turquoise Bassin des Ladres thermal pool, vaulted stone bathhouse arcade, and stone river quays.', clues: 'Cobbler-spy Arnaud Sicre trades shoes by day and drafts betrayal ciphers for Bishop Fournier by night.' },
  hamlet_switchback: { badge: 'Mountain Descent', accent: '#d97706', name: 'Switchback Shepherd Hamlet', summary: 'Three-tiered S-curve mountain highway lined with curved dry-stone retaining walls, four walled shepherd cottages, and a 1244 watch-keep ruin overhead.', clues: 'Peddlers report both Inquisition road-checks and brigands taxing the valley road near Whispering Pine Crossroads.' },
  shepherd_passes: { badge: 'Hearth-Stone #1', accent: '#a855f7', name: 'High Shepherd Passes', summary: 'Three-sided snow-streaked glacial limestone cirque entered beneath a natural rock arch, holding two stone buron huts, a circular sheepfold, and Frostwind Karst Caverns.', clues: 'A tarnished silver Montaillou parish key lies wedged beside the stone cairn.' },
  pine_crossroads: { badge: 'Hearth-Stone #2', accent: '#22c55e', name: 'Whispering Pine Crossroads', summary: 'Forested 4-way mountain junction with an oval-fenced forester cabin knoll, wayside campfire benches, and the mossy bluff cave of Smugglers’ Root-Warren.', clues: 'Brigands carry antique Roman silver coins signed by "The Bell-Ringer".' },
  valfoix: { badge: 'Hub 2 • Walled City', accent: '#38bdf8', name: 'Walled Market City of Valfoix', summary: 'Fortified Occitan bastide ringed by conical-roofed towers, vaulted river watergates, cobbled market plaza, Golden Fleece Tavern, Master Guilhem’s Forge, and Bishop Fournier’s walled Tribunal ward.', clues: 'Sergeant Arnaud logged a midnight Montaillou cart carrying heavy crates of raw silver past curfew.' },
  wheat_farms: { badge: 'Hearth-Stone #3', accent: '#eab308', name: 'Golden Wheat Farms & Mill', summary: 'Sunlit foothill farmstead rising in four curved dry-stone wheat terraces above L’Hers Watermill’s foaming stone millrace and twin-stair granary cellar.', clues: 'A smeared Coven Herbal Ledger matches Rector Pierre Clergue’s crisp Latin hand.' },
  river_shrine: { badge: 'Hearth-Stone #4', accent: '#06b6d4', name: 'Weeping River Shrine', summary: 'Two-tiered mountain waterfalls tumbling into an emerald plunge pool crossed by stepping stones beneath a walled willow-framed bluff chapel and cliff grotto.', clues: 'The Drowned Penitent’s Locket proves the Seven Hearths are ancient ward locks, not altars.' },
  silver_mines: { badge: 'Hearth-Stone #5 • Portal', accent: '#94a3b8', name: 'Old Roman Silver Mines (Surface)', summary: 'Three-tiered horseshoe limestone quarry with a flush cliff adit, port-snapped iron minecart rails, timber cranes, and a palisaded smelting forecourt.', clues: 'Freshly mined Roman silver is funding Corvin’s radical splinter and wiring the seven menhirs.' },
  sunken_abbey: { badge: 'Hearth-Stone #6', accent: '#f43f5e', name: 'Sunken Abbey of Sainte-Croix', summary: 'Waterfall-rimmed mountain hollow enclosing a stone-and-iron walled Gothic abbey ruin, 4-sided cloister garth, scriptorium, terraced cemetery, and flush cliff crypt.', clues: 'Abbot Arnaut’s Torn Chronicle reveals only Montaillou’s Parish Seal can invert the Seventh Hearth.' },
  watchtower_ridge: { badge: 'Hearth-Stone #7', accent: '#ec4899', name: 'Watchtower Ridge', summary: 'Knife-edge Pyrenean crag reached across a chasm arch bridge and crowned by an octagonal dark-stone bastion around the blazing Black Hearth Signal Watchtower.', clues: 'From the ridge parapet, all seven converging ley-lines point directly home to Montaillou.' },
};

interface PlaceOpts {
  yOverride?: number; padY?: number; occPad?: number; occRadius?: number; skipOcc?: boolean;
  registerDoorway?: boolean; registerChimney?: boolean; tag?: string;
}
type BatchRow = [string, number, number, number, number, string?, PlaceOpts?];

interface GeneratorContext {
  seed: number; rng: () => number; W: number; D: number;
  height: Float32Array; tileType: Uint8Array; padLock: Uint8Array; rivers: RiverSystem; occ: OccupancyMap;
  roadMask: Uint8Array; roadNoGo: Uint8Array; roadDist: Float32Array;
  roadPolylines: Array<{ pts: Array<[number, number]>; locked: Set<number>; bridgeH?: Map<number, number>; cobble: boolean }>;
  pendingGroves: Array<() => void>;
  cliffSubMask?: Uint8Array;
  bridges: PlannedBridge[]; instances: WorldInstance[]; pickups: WorldPickupData[];
  hearthCoords: Map<number, [number, number, number]>;
  chimneys: Array<[number, number, number]>;
  lightAnchors: WorldPoiAnchors['lightAnchors'];
  doorwayPoints: Array<[number, number]>;
  mineRailPorts: Array<{ from: [number, number]; to: [number, number]; piece: string }>;
  watermillInfo?: WorldPoiAnchors['watermill'];
  pierInfo?: { pierX: number; pierZ: number; shoreX: number; shoreZ: number; bankY: number; sx: number; sz: number; hR: number };
  cryptCleft: [number, number, number]; cryptExit: [number, number];
  minePortal: [number, number]; mineExit: [number, number]; chateauTop: [number, number, number];
}

const yawToward = (fx: number, fz: number, tx: number, tz: number): number => Math.atan2(tx - fx, tz - fz);
const getH = (ctx: GeneratorContext, x: number, z: number): number => sampleHeightBilinear(ctx.height, ctx.W, ctx.D, x, z);
const getSlopeGrad = (ctx: GeneratorContext, x: number, z: number): number => Math.max(
  Math.hypot(
    getH(ctx, clamp(x + 0.5, 1, ctx.W - 2), z) - getH(ctx, clamp(x - 0.5, 1, ctx.W - 2), z),
    getH(ctx, x, clamp(z + 0.5, 1, ctx.D - 2)) - getH(ctx, x, clamp(z - 0.5, 1, ctx.D - 2)),
  ),
  Math.hypot(
    (getH(ctx, clamp(x + 1, 1, ctx.W - 2), z) - getH(ctx, clamp(x - 1, 1, ctx.W - 2), z)) * 0.5,
    (getH(ctx, x, clamp(z + 1, 1, ctx.D - 2)) - getH(ctx, x, clamp(z - 1, 1, ctx.D - 2))) * 0.5,
  ),
);
function hitsCliffRock(ctx: GeneratorContext, x: number, z: number, rad: number): boolean {
  const mask = ctx.cliffSubMask;
  if (!mask) return false;
  const subW = ctx.W * 2, subD = ctx.D * 2, r2 = rad * rad;
  const sx0 = clamp(Math.floor((x - rad) * 2), 0, subW - 1), sx1 = clamp(Math.floor((x + rad) * 2), 0, subW - 1);
  const sz0 = clamp(Math.floor((z - rad) * 2), 0, subD - 1), sz1 = clamp(Math.floor((z + rad) * 2), 0, subD - 1);
  for (let sz = sz0; sz <= sz1; sz++) for (let sx = sx0, row = sz * subW; sx <= sx1; sx++) {
    if (!mask[row + sx]) continue;
    const ex = Math.max(0, Math.abs(x - (sx * 0.5 + 0.25)) - 0.25), ez = Math.max(0, Math.abs(z - (sz * 0.5 + 0.25)) - 0.25);
    if (ex * ex + ez * ez < r2) return true;
  }
  return false;
}
function isTreeCliffFree(ctx: GeneratorContext, x: number, z: number, trunkR: number): boolean {
  const idx = Math.round(z) * ctx.W + Math.round(x), tt = ctx.tileType[idx];
  if (tt === 7 || tt === 15 || getSlopeGrad(ctx, x, z) > 0.42 || hitsCliffRock(ctx, x, z, trunkR + 0.70)) return false;
  const rr = Math.max(1.8, trunkR + 0.85), rd = rr * 0.7071;
  for (const [dx, dz] of [[rr, 0], [-rr, 0], [0, rr], [0, -rr], [rd, rd], [-rd, rd], [rd, -rd], [-rd, -rd]] as Array<[number, number]>) {
    const px = clamp(x + dx, 1, ctx.W - 2), pz = clamp(z + dz, 1, ctx.D - 2), ptt = ctx.tileType[Math.round(pz) * ctx.W + Math.round(px)];
    if (ptt === 7 || ptt === 15 || getSlopeGrad(ctx, px, pz) > 0.49) return false;
  }
  return true;
}
function bakeOverworldCliffMask(ctx: GeneratorContext): void {
  const subW = ctx.W * 2, subD = ctx.D * 2, mask = new Uint8Array(subW * subD);
  const tmpZone: WorldZoneData = {
    id: 'overworld', name: '', width: ctx.W, depth: ctx.D, chunkSize: 64, waterLevel: WATER_LEVEL,
    height: ctx.height as unknown as number[], tileType: ctx.tileType as unknown as number[], instances: ctx.instances,
  };
  const gH = (x: number, z: number) => sampleHeightBilinear(ctx.height, ctx.W, ctx.D, x, z);
  const params = cloneCliffPresetParams('auto_regional');
  const cw = Math.ceil(ctx.W / 64), cd = Math.ceil(ctx.D / 64);
  for (const cfg of [
    { preset: 'auto_regional' as const, params, rockStyle: 'classic' as const, mountainMode: 'full_voronoi' as const },
    { preset: 'auto_regional' as const, params, rockStyle: 'chiseled_slabs' as const, mountainMode: 'broad_planar' as const },
  ]) {
    for (let cz = 0; cz < cd; cz++) for (let cx = 0; cx < cw; cx++) bakeChunkProceduralRockMask(tmpZone, cx, cz, 64, mask, subW, gH, cfg);
  }
  ctx.cliffSubMask = mask;
}

function markNoGoDisc(ctx: GeneratorContext, cx: number, cz: number, rad: number, val = 1): void {
  const r2 = rad * rad;
  for (let z = Math.max(2, Math.floor(cz - rad)); z <= Math.min(ctx.D - 3, Math.ceil(cz + rad)); z++) {
    const row = z * ctx.W;
    for (let x = Math.max(2, Math.floor(cx - rad)); x <= Math.min(ctx.W - 3, Math.ceil(cx + rad)); x++) {
      if ((x - cx) ** 2 + (z - cz) ** 2 <= r2) ctx.roadNoGo[row + x] = Math.max(ctx.roadNoGo[row + x], val);
    }
  }
}

function pointInPoly(px: number, pz: number, pts: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
    if (((zi > pz) !== (zj > pz)) && (px < ((xj - xi) * (pz - zi)) / ((zj - zi) || 1e-6) + xi)) inside = !inside;
  }
  return inside;
}

function markWallNoGoSeg(ctx: GeneratorContext, ax: number, az: number, bx: number, bz: number, pad: number): void {
  const abx = bx - ax, abz = bz - az, ab2 = abx * abx + abz * abz || 1e-6;
  const x0 = Math.max(2, Math.floor(Math.min(ax, bx) - pad - 1)), x1 = Math.min(ctx.W - 3, Math.ceil(Math.max(ax, bx) + pad + 1));
  const z0 = Math.max(2, Math.floor(Math.min(az, bz) - pad - 1)), z1 = Math.min(ctx.D - 3, Math.ceil(Math.max(az, bz) + pad + 1));
  for (let z = z0; z <= z1; z++) {
    const row = z * ctx.W;
    for (let x = x0; x <= x1; x++) {
      const t = clamp(((x - ax) * abx + (z - az) * abz) / ab2, 0, 1);
      if (Math.hypot(x - (ax + abx * t), z - (az + abz * t)) <= pad) ctx.roadNoGo[row + x] = 2;
    }
  }
}

function markPolyInteriorNoGo(ctx: GeneratorContext, pts: Array<[number, number]>): void {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const [px, pz] of pts) { if (px < minX) minX = px; if (px > maxX) maxX = px; if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz; }
  for (let z = Math.max(2, Math.floor(minZ)); z <= Math.min(ctx.D - 3, Math.ceil(maxZ)); z++) {
    const row = z * ctx.W;
    for (let x = Math.max(2, Math.floor(minX)); x <= Math.min(ctx.W - 3, Math.ceil(maxX)); x++) {
      if (pointInPoly(x, z, pts) && ctx.roadNoGo[row + x] < 1) ctx.roadNoGo[row + x] = 1;
    }
  }
}

function clearNoGoCorridor(ctx: GeneratorContext, gx: number, gz: number, nx: number, nz: number, halfW: number): void {
  for (let s = -4.2; s <= 4.2; s += 0.6) {
    const cx = gx + nx * s, cz = gz + nz * s, r2 = halfW * halfW;
    for (let z = Math.max(2, Math.floor(cz - halfW)); z <= Math.min(ctx.D - 3, Math.ceil(cz + halfW)); z++) {
      const row = z * ctx.W;
      for (let x = Math.max(2, Math.floor(cx - halfW)); x <= Math.min(ctx.W - 3, Math.ceil(cx + halfW)); x++) {
        if ((x - cx) ** 2 + (z - cz) ** 2 <= r2) ctx.roadNoGo[row + x] = 0;
      }
    }
  }
}

function gradeBridgeAbutment(ctx: GeneratorContext, cx: number, cz: number, targetH: number, flatR: number, blendR: number, lockCore = false, allowSoftLock = false, preserveOtherRoads = false): void {
  const outer = flatR + blendR;
  for (let z = Math.max(2, Math.floor(cz - outer)); z <= Math.min(ctx.D - 3, Math.ceil(cz + outer)); z++) {
    const row = z * ctx.W;
    for (let x = Math.max(2, Math.floor(cx - outer)); x <= Math.min(ctx.W - 3, Math.ceil(cx + outer)); x++) {
      const idx = row + x;
      if (ctx.tileType[idx] === 8 || ctx.rivers.waterDistGrid[idx] < 0.20) continue;
      if (ctx.padLock[idx] === 2 || ((!allowSoftLock || (ctx.roadNoGo[idx] > 0 && !ctx.roadMask[idx])) && ctx.padLock[idx])) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (d >= outer) continue;
      if (preserveOtherRoads && d > flatR + 0.6 && ctx.roadMask[idx] === 1) continue;
      const wScale = smoothstep(0.20, 0.95, ctx.rivers.waterDistGrid[idx]);
      const t = (d <= flatR ? 1 : 1 - smoothstep(flatR, outer, d)) * wScale;
      ctx.height[idx] = lerp(ctx.height[idx], targetH, t);
      if (lockCore && d <= flatR * 0.85 && ctx.rivers.waterDistGrid[idx] >= 0.55) ctx.padLock[idx] = 2;
    }
  }
}

function paintTileDisc(ctx: GeneratorContext, cx: number, cz: number, rad: number, tt: number, skipWater = true): void {
  const r2 = rad * rad;
  for (let z = Math.max(1, Math.floor(cz - rad)); z <= Math.min(ctx.D - 2, Math.ceil(cz + rad)); z++) {
    const row = z * ctx.W;
    for (let x = Math.max(1, Math.floor(cx - rad)); x <= Math.min(ctx.W - 2, Math.ceil(cx + rad)); x++) {
      if (skipWater && (ctx.tileType[row + x] === 8 || ctx.rivers.waterDistGrid[row + x] < 0.35)) continue;
      if ((x - cx) ** 2 + (z - cz) ** 2 <= r2) ctx.tileType[row + x] = tt;
    }
  }
}

function paintTileRect(ctx: GeneratorContext, cx: number, cz: number, hx: number, hz: number, tt: number): void {
  for (let z = Math.max(1, Math.floor(cz - hz)); z <= Math.min(ctx.D - 2, Math.ceil(cz + hz)); z++) {
    const row = z * ctx.W;
    for (let x = Math.max(1, Math.floor(cx - hx)); x <= Math.min(ctx.W - 2, Math.ceil(cx + hx)); x++) {
      if (ctx.tileType[row + x] === 8 || ctx.rivers.waterDistGrid[row + x] < 0.35) continue;
      ctx.tileType[row + x] = tt;
    }
  }
}

function paintRoadDisc(ctx: GeneratorContext, cx: number, cz: number, rad: number, tt: number, isRoad = true): void {
  const r2 = rad * rad;
  for (let z = Math.max(2, Math.floor(cz - rad)); z <= Math.min(ctx.D - 3, Math.ceil(cz + rad)); z++) {
    const row = z * ctx.W;
    for (let x = Math.max(2, Math.floor(cx - rad)); x <= Math.min(ctx.W - 3, Math.ceil(cx + rad)); x++) {
      if ((x - cx) ** 2 + (z - cz) ** 2 > r2) continue;
      if (isRoad) ctx.roadMask[row + x] = 1;
      if (ctx.tileType[row + x] !== 8 && ctx.rivers.waterDistGrid[row + x] >= 0.3) ctx.tileType[row + x] = tt;
    }
  }
}

const BRIDGE_CORRIDOR_EXEMPT = new Set([
  'terrain_stone_bridge', 'terrain_river_rowboat', 'kit_river_cascade_falls', 'kit_timber_trestle_bridge',
  'kit_mill_waterfall_weir', 'foliage_river_reeds_lilies', 'prop_wooden_dock_pier', 'kit_city_watergate_arch',
  'kit_river_quay_wall',
  'kit_canyon_natural_arch_bridge', 'kit_chasm_stone_bridge', 'kit_cliff_ledge_terrace', 'kit_cliff_stone_steps',
  'kit_cliff_wall_tall_a', 'kit_cliff_wall_tall_b', 'kit_cliff_crag_buttress', 'kit_cliff_overhang_alcove',
  'kit_wooden_cliff_ladder', 'kit_mine_trestle_chute',
  'kit_castellas_crag_west', 'kit_castellas_crag_south', 'kit_castellas_crag_north', 'kit_castellas_crag_east',
  'terrain_watchtower',
]);
const GRADED_STRUCTURES = new Set([
  'terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watchtower', 'terrain_chateau_ruin',
  'kit_abbey_cloister_arcade', 'kit_abbey_rose_window_wall', 'kit_watch_chapel_knoll', 'kit_border_watch_ruin',
  'kit_occitan_ostal_a', 'kit_occitan_ostal_b', 'kit_alpine_buron_hut', 'kit_comus_bell_chapel',
  'kit_valfoix_parish_church', 'kit_castellas_garrison_hall', 'kit_castellas_timber_stables',
  'kit_thermal_arcaded_hospice', 'kit_abbey_ruined_nave',
]);
const isGradedBuilding = (a: string): boolean => a.startsWith('bldg_') || GRADED_STRUCTURES.has(a);
const EXPLICIT_Y_SYNC_SKIP = new Set([
  'kit_stone_staircase_wide', 'kit_retaining_wall_straight', 'terrain_stone_bridge', 'terrain_river_rowboat',
  'prop_wooden_dock_pier', 'terrain_watermill', 'kit_mill_waterfall_weir', 'kit_river_cascade_falls',
  'kit_stepping_stone_ford', 'foliage_river_reeds_lilies', 'terrain_mine_entrance', 'prop_mine_rail_track',
  'dng_mine_rail_curve_switch', 'kit_timber_trestle_bridge', 'kit_stone_millrace_flume',
  'kit_granary_cellar_portal', 'kit_city_watergate_arch', 'kit_river_quay_wall', 'kit_thermal_stepped_pool',
  'kit_canyon_natural_arch_bridge', 'kit_cliff_ledge_terrace', 'kit_cliff_stone_steps', 'kit_chasm_stone_bridge',
  'kit_mine_trestle_chute', 'kit_wooden_cliff_ladder', 'kit_cliff_wall_tall_a', 'kit_cliff_wall_tall_b',
  'kit_cliff_crag_buttress', 'kit_cliff_overhang_alcove',
  'kit_castellas_crag_west', 'kit_castellas_crag_south', 'kit_castellas_crag_north', 'kit_castellas_crag_east',
  'terrain_watchtower',
]);

function makeWallHost(ctx: GeneratorContext): WallBuilderHost {
  return {
    place: (asset, x, z, yaw, scale, region, label, opts) => placeInst(ctx, asset, x, z, yaw, scale, region, label, opts),
    paintRoad: (x, z, rad, tt) => paintRoadDisc(ctx, x, z, rad, tt, true),
    addClearBox: (x, z, yaw, hx, hz, tag) => ctx.occ.addClearBox(x, z, yaw, hx, hz, tag),
    markWallSegment: (ax, az, bx, bz, pad) => markWallNoGoSeg(ctx, ax, az, bx, bz, pad),
    markInteriorPoly: (pts) => markPolyInteriorNoGo(ctx, pts),
    clearGateCorridor: (gx, gz, nx, nz, hw) => clearNoGoCorridor(ctx, gx, gz, nx, nz, hw),
  };
}

function placeInst(
  ctx: GeneratorContext, asset: string, x: number, z: number, yaw: number, scale: number,
  region: string, label?: string, opts?: PlaceOpts
): WorldInstance {
  const fp = getModelFootprint(asset, scale);
  if (ctx.bridges.length > 0 && !BRIDGE_CORRIDOR_EXEMPT.has(asset)) {
    const rad = opts?.occRadius ?? Math.max(fp.hx, fp.hz);
    const inBridge = (px: number, pz: number) =>
      ctx.bridges.some((b) => {
        const dx = px - b.x, dz = pz - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
        return Math.abs(dx * c - dz * s) < b.halfLen + rad + 2.8 && Math.abs(dx * s + dz * c) < b.halfW + rad + 1.8;
      });
    if (inBridge(x, z)) {
      outer: for (let r = 1.5; r <= 14; r += 1.25) {
        for (let k = 0; k < 16; k++) {
          const ang = (k / 16) * Math.PI * 2, nx = x + Math.cos(ang) * r, nz = z + Math.sin(ang) * r;
          if (nx < 6 || nx > ctx.W - 6 || nz < 6 || nz > ctx.D - 6 || inBridge(nx, nz)) continue;
          if (ctx.tileType[Math.round(nz) * ctx.W + Math.round(nx)] === 8) continue;
          if (ctx.rivers.waterDist(nx, nz) < rad + 1.25) continue;
          if (!opts?.skipOcc && ctx.occ.overlaps(nx, nz, Math.min(rad, 1.0), 0.1)) continue;
          x = nx; z = nz; break outer;
        }
      }
    }
  }
  if ((asset.startsWith('npc_') || asset.startsWith('enemy_') || asset.startsWith('animal_')) && opts?.yOverride === undefined) {
    const bx = Math.round(x), bz = Math.round(z), clear = (tx: number, tz: number) => tx >= 5 && tx <= ctx.W - 6 && tz >= 5 && tz <= ctx.D - 6 && ctx.tileType[tz * ctx.W + tx] !== 8 && ctx.rivers.waterDist(tx, tz) >= 1.2 && (opts?.skipOcc || !ctx.occ.overlaps(tx, tz, 0.45, 0.05));
    let sx = bx, sz = bz, bestD = Infinity;
    if (!clear(bx, bz)) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const tx = bx + dx, tz = bz + dz, d = Math.hypot(tx - x, tz - z);
      if (d < bestD && clear(tx, tz)) { bestD = d; sx = tx; sz = tz; }
    }
    x = sx; z = sz;
  }
  let y = opts?.yOverride !== undefined ? opts.yOverride : getH(ctx, x, z);
  if (isGradedBuilding(asset)) {
    const spec = getAssetFootprint(asset);
    const [x0, x1, z0, z1] = spec?.kind === 'obb' ? [spec.x0 * scale, spec.x1 * scale, spec.z0 * scale, spec.z1 * scale] : [-fp.hx, fp.hx, -fp.hz, fp.hz];
    const [fx, fz] = localToWorld(x, z, yaw, 0, z1 + 0.55);
    const padY = opts?.padY ?? opts?.yOverride ?? clamp(getH(ctx, fx, fz) * 0.65 + getH(ctx, x, z) * 0.35, WATER_LEVEL + 0.58, 168.0);
    gradeOrientedPad(ctx.height, ctx.padLock, ctx.W, ctx.D, x, z, yaw, x0 - 0.14, x1 + 0.14, z0 - 0.14, z1 + (opts?.registerDoorway ? 0.78 : 0.16), padY, 1.12, 8.6, ctx.rivers);
    markNoGoDisc(ctx, x, z, Math.max(fp.hx, fp.hz) + 1.1, 2);
    y = opts?.yOverride ?? padY;
    if (opts?.registerDoorway && region !== 'montaillou' && region !== 'valfoix') {
      for (let gz = Math.max(1, Math.floor(fz - 1.4)); gz <= Math.min(ctx.D - 2, Math.ceil(fz + 1.4)); gz++)
        for (let gx = Math.max(1, Math.floor(fx - 1.4)); gx <= Math.min(ctx.W - 2, Math.ceil(fx + 1.4)); gx++) {
          const i = gz * ctx.W + gx, tt = ctx.tileType[i];
          if ((gx - fx) ** 2 + (gz - fz) ** 2 <= 1.85 && (tt === 0 || tt === 1 || tt === 2 || tt === 7) && ctx.rivers.waterDistGrid[i] >= 0.8) ctx.tileType[i] = 5;
        }
    }
  }
  const inst: WorldInstance = {
    asset, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), yaw: +yaw.toFixed(3), scale: +scale.toFixed(2), region,
    ...(label ? { label } : {}),
  };
  ctx.instances.push(inst);
  if (!opts?.skipOcc) ctx.occ.addCircle(x, z, opts?.occRadius ?? Math.max(fp.hx, fp.hz) + (opts?.occPad ?? 0.25), opts?.tag ?? asset);
  if (opts?.registerDoorway) {
    const [dx, dz] = localToWorld(x, z, yaw, 0, Math.max(2.9, fp.hz + 1.35));
    ctx.doorwayPoints.push([dx, dz]);
    ctx.occ.addClearBox(dx, dz, yaw, 1.35, 1.35, 'doorway');
  }
  if (opts?.registerChimney) ctx.chimneys.push([x, y + fp.h * 0.92, z]);
  return inst;
}

function placeBatch(ctx: GeneratorContext, ox: number, oz: number, region: string, rows: BatchRow[]): void {
  for (const [asset, dx, dz, yaw, scale, label, opts] of rows) placeInst(ctx, asset, ox + dx, oz + dz, yaw, scale, region, label, opts);
}

function connectDoorToTarget(ctx: GeneratorContext, inst: WorldInstance, tx: number, tz: number, tt = 5, rad = 1.35): void {
  const spec = getAssetFootprint(inst.asset), z1 = (spec?.kind === 'obb' ? spec.z1 : 1.55) * (inst.scale || 1);
  const [dx, dz] = localToWorld(inst.x, inst.z, inst.yaw, 0, z1 + 0.35), steps = Math.max(4, Math.ceil(Math.hypot(tx - dx, tz - dz) * 1.6)), r2 = rad * rad;
  for (let s = 0; s <= steps; s++) {
    const px = lerp(dx, tx, s / steps), pz = lerp(dz, tz, s / steps);
    for (let gz = Math.max(2, Math.floor(pz - rad)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + rad)); gz++) for (let gx = Math.max(2, Math.floor(px - rad)); gx <= Math.min(ctx.W - 3, Math.ceil(px + rad)); gx++) {
      const i = gz * ctx.W + gx, cur = ctx.tileType[i];
      if ((gx - px) ** 2 + (gz - pz) ** 2 <= r2 && cur !== 8 && ctx.rivers.waterDistGrid[i] >= 0.45 && !(tt === 5 && (cur === 4 || cur === 6)) && !(tt === 6 && cur === 4)) ctx.tileType[i] = tt;
    }
  }
}

function placeBlightedSnagNear(ctx: GeneratorContext, cx: number, cz: number, prefDx: number, prefDz: number, region: string, label?: string): void {
  const baseAng = Math.atan2(prefDz, prefDx), baseR = Math.hypot(prefDx, prefDz);
  for (const r of [baseR, baseR + 1.8, baseR + 3.4]) {
    for (let k = 0; k < 12; k++) {
      const ang = baseAng + (k * Math.PI) / 6, x = cx + Math.cos(ang) * r, z = cz + Math.sin(ang) * r;
      if (x < 6 || x > ctx.W - 6 || z < 6 || z > ctx.D - 6) continue;
      const idx = Math.round(z) * ctx.W + Math.round(x), tt = ctx.tileType[idx];
      if (tt === 4 || tt === 5 || tt === 6 || tt === 7 || tt === 8 || tt === 15) continue;
      if (getSlopeGrad(ctx, x, z) > 0.40 || ctx.rivers.waterDist(x, z) < 3.0 || ctx.roadDist[idx] < 2.8 || ctx.occ.overlaps(x, z, 1.6)) continue;
      placeInst(ctx, 'tree_blighted_deadwood', x, z, ctx.rng() * Math.PI * 2, 0.98, region, label, { occRadius: 1.4 });
      return;
    }
  }
}

function placeSafeDry(
  ctx: GeneratorContext, asset: string, prefX: number, prefZ: number, yaw: number, scale: number,
  region: string, label?: string, opts?: { occRadius?: number; skipOcc?: boolean; minWater?: number; minRoad?: number }
): WorldInstance {
  const fp = getModelFootprint(asset, scale);
  const rad = opts?.occRadius ?? Math.max(fp.hx, fp.hz), minWater = opts?.minWater ?? rad + 1.25, minRoad = opts?.minRoad ?? 0;
  const isOk = (x: number, z: number) => {
    if (x < 6 || x > ctx.W - 6 || z < 6 || z > ctx.D - 6) return false;
    const idx = Math.round(z) * ctx.W + Math.round(x);
    if (ctx.tileType[idx] === 8 || ctx.rivers.waterDist(x, z) < minWater) return false;
    if (minRoad > 0 && ctx.roadDist[idx] < minRoad) return false;
    return opts?.skipOcc || !ctx.occ.overlaps(x, z, Math.min(rad, 1.0), 0.1);
  };
  if (isOk(prefX, prefZ)) return placeInst(ctx, asset, prefX, prefZ, yaw, scale, region, label, opts);
  for (let r = 1.5; r <= 12; r += 1.5) for (let k = 0; k < 16; k++) {
    const ang = (k / 16) * Math.PI * 2, x = prefX + Math.cos(ang) * r, z = prefZ + Math.sin(ang) * r;
    if (isOk(x, z)) return placeInst(ctx, asset, x, z, yaw, scale, region, label, opts);
  }
  return placeInst(ctx, asset, prefX, prefZ, yaw, scale, region, label, opts);
}

function addPickup(ctx: GeneratorContext, p: WorldPickupData): void {
  let px = p.x, pz = p.z;
  const isOk = (x: number, z: number) => x >= 5 && x <= ctx.W - 5 && z >= 5 && z <= ctx.D - 5 && ctx.tileType[Math.round(z) * ctx.W + Math.round(x)] !== 8 && ctx.rivers.waterDist(x, z) >= 2.0;
  if (!isOk(px, pz)) {
    outer: for (let r = 1.5; r <= 12; r += 1.5) for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2, tx = p.x + Math.cos(ang) * r, tz = p.z + Math.sin(ang) * r;
      if (isOk(tx, tz)) { px = tx; pz = tz; break outer; }
    }
  }
  ctx.pickups.push({ ...p, x: +px.toFixed(2), z: +pz.toFixed(2) });
  ctx.occ.addCircle(px, pz, 0.95, 'pickup');
}

function sculptPeak(height: Float32Array, W: number, D: number, cx: number, cz: number, radius: number, peakAdd: number, rivers: RiverSystem): void {
  const r2 = radius * radius;
  const phase = (((Math.round(cx) * 73856093) ^ (Math.round(cz) * 19349663)) >>> 0) % 6283 * 0.001;
  const ridgeBlend = smoothstep(10, 34, peakAdd), pyrBlend = smoothstep(12, 42, peakAdd);
  for (let z = Math.max(1, Math.floor(cz - radius)); z <= Math.min(D - 2, Math.ceil(cz + radius)); z++) {
    const row = z * W, dz = z - cz;
    for (let x = Math.max(1, Math.floor(cx - radius)); x <= Math.min(W - 2, Math.ceil(cx + radius)); x++) {
      const dx = x - cx, d2 = dx * dx + dz * dz;
      if (d2 >= r2) continue;
      const wd = rivers.waterDistGrid[row + x];
      if (wd < 3.0) continue;
      const r = Math.sqrt(d2) / radius, t = 1 - r;
      const dome = t * t * (3 - 2 * t);
      if (peakAdd < 11) {
        height[row + x] += peakAdd * dome * smoothstep(3.0, 9.0, wd);
        continue;
      }
      const ang = Math.atan2(dz, dx);
      const spur3 = 1 - Math.abs(Math.sin(ang * 1.5 + phase + r * 0.55));
      const spur5 = 1 - Math.abs(Math.sin(ang * 2.5 - phase * 1.3 - r * 0.45));
      const ridgeField = ridged2(x * 0.022 + 11.3, z * 0.022 - 7.1);
      const angularMod = lerp(1.0, 0.56 + 0.34 * spur3 + 0.24 * spur5 + 0.22 * ridgeField, ridgeBlend * smoothstep(0.04, 0.35, t) * smoothstep(0.98, 0.18, t));
      const env = lerp(dome, Math.pow(t, 1.38), pyrBlend);
      height[row + x] += peakAdd * env * angularMod * smoothstep(3.0, 9.0, wd);
    }
  }
}

// Queue framing groves so they execute right after buildRoadAndBridgeNetwork (once ctx.roadDist is final — ZERO trees on roads!)
function placeFramingGrove(ctx: GeneratorContext, region: string, cx: number, cz: number, rMin: number, rMax: number, count: number, autumnShare = 0.24, angStart = 0, angEnd = Math.PI * 2): void {
  ctx.pendingGroves.push(() => executeFramingGrove(ctx, region, cx, cz, rMin, rMax, count, autumnShare, angStart, angEnd));
}

function executeFramingGrove(ctx: GeneratorContext, region: string, cx: number, cz: number, rMin: number, rMax: number, count: number, autumnShare = 0.24, angStart = 0, angEnd = Math.PI * 2): void {
  const conifers = ['tree_alpine_cypress', 'terrain_pine_cluster', 'tree_windswept_crag_pine'];
  const autumns = ['terrain_autumn_birch', 'tree_tall_larch_gold', 'tree_crimson_maple', 'tree_beech_canopy'];
  for (let attempt = 0, n = 0; attempt < count * 28 && n < count; attempt++) {
    const ang = angStart + ctx.rng() * (angEnd - angStart);
    const rad = rMin + Math.sqrt(ctx.rng()) * (rMax - rMin);
    const x = cx + Math.cos(ang) * rad, z = cz + Math.sin(ang) * rad;
    if (x < 8 || x > ctx.W - 8 || z < 8 || z > ctx.D - 8) continue;
    const idx = Math.round(z) * ctx.W + Math.round(x), tt = ctx.tileType[idx];
    if (tt === 8 || tt === 4 || tt === 5 || tt === 6 || tt === 7 || tt === 3 || tt === 10 || tt === 15) continue;
    const h = getH(ctx, x, z), wy = ctx.rivers.waterYGrid[idx];
    if (h < wy + 0.55 || h > 96.0 || ctx.rivers.waterDist(x, z) < 2.2 || ctx.roadDist[idx] < 2.2) continue;
    const asset = h >= 64.0 ? (ctx.rng() < 0.65 ? 'tree_snow_dusted_spruce' : 'tree_windswept_crag_pine')
      : ctx.rng() < autumnShare ? autumns[Math.floor(ctx.rng() * autumns.length)] : conifers[Math.floor(ctx.rng() * conifers.length)];
    const scale = 0.88 + ctx.rng() * 0.36, fp = getModelFootprint(asset, scale), r = Math.max(fp.hx, fp.hz) * 0.65;
    if (!isTreeCliffFree(ctx, x, z, r) || ctx.occ.overlaps(x, z, r, 0.32)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, region, undefined, { occRadius: r });
    n++;
  }
}

// Stage 1: True High-Relief 3D Pyrenean Haute-Ariège & Pays d'Aillou 960×960 Mountain Relief (0..175m)
function buildBaseTerrain(seed: number, W: number, D: number, rivers: RiverSystem): { height: Float32Array; tileType: Uint8Array } {
  const height = new Float32Array(W * D), tileType = new Uint8Array(W * D);
  for (let z = 0; z < D; z++) {
    const nz = z / D, row = z * W;
    for (let x = 0; x < W; x++) {
      const nx = x / W;
      // Broad fertile Western Ariège valley (3..12m) rising smoothly eastward onto the stepped Pays d'Aillou limestone plateau (18..28m) and NE/SE crag highlands (22..34m)
      const aillouPlateau = smoothstep(0.28, 0.56, nx) * (1 - smoothstep(0.76, 0.92, nz)) * 18.5;
      const northHighland = smoothstep(0.46, 0.12, nz) * smoothstep(0.32, 0.54, nx) * 9.5;
      const eastHighland = smoothstep(0.68, 0.90, nx) * 8.5;
      // Broad rolling forested foothill mesas & ridges between valleys (gentle 10..18m relief, ZERO 80m cylinders!)
      const centralSpurs = (1 - smoothstep(0.0, 0.18, Math.hypot(nx - 0.32, nz - 0.32))) * 14.0
        + (1 - smoothstep(0.0, 0.17, Math.hypot(nx - 0.44, nz - 0.62))) * 13.0
        + (1 - smoothstep(0.0, 0.16, Math.hypot(nx - 0.34, nz - 0.75))) * 14.0
        + (1 - smoothstep(0.0, 0.17, Math.hypot(nx - 0.63, nz - 0.70))) * 15.0
        + (1 - smoothstep(0.0, 0.16, Math.hypot(nx - 0.78, nz - 0.40))) * 16.0
        + (1 - smoothstep(0.0, 0.16, Math.hypot(nx - 0.16, nz - 0.58))) * 15.0;
      // Iconic mountain promontories: Montaillou spur (~30m base), Pog de Montségur (~30m base), Watchtower crag (~32m base)
      const montSpur = Math.max(0, 1 - Math.hypot(nx - 0.724, nz - 0.556) / 0.145) * 11.0;
      const pogBoost = Math.pow(Math.max(0, 1 - Math.hypot(nx - 0.506, nz - 0.152) / 0.095), 1.5) * 16.0;
      const watchBoost = Math.pow(Math.max(0, 1 - Math.hypot(nx - 0.888, nz - 0.704) / 0.090), 1.4) * 16.0;
      const ridgeDetail = ridged2(nx * 4.6, nz * 4.6, seed + 71, 4) * 9.5;
      const macroRoll = (fbm2(nx * 3.8, nz * 3.8, seed + 113, 4) - 0.45) * 9.0;
      const midUnd = (fbm2(nx * 12.0, nz * 12.0, seed + 137, 3) - 0.5) * 2.8;
      const fineMicro = (fbm2(nx * 36.0, nz * 36.0, seed + 251, 2) - 0.5) * 0.36;
      // Towering snow-capped Pyrenean perimeter peaks confined strictly to outer 76m border (with open river-valley notches at NW Valfoix & S Ax-les-Thermes!)
      const edgeDist = Math.min(x, W - 1 - x, z, D - 1 - z);
      const riverPassFade = (1 - 0.75 * (1 - smoothstep(0.0, 0.16, Math.hypot(nx - 0.16, nz - 0.06))))
        * (1 - 0.75 * (1 - smoothstep(0.0, 0.14, Math.hypot(nx - 0.48, nz - 0.94))));
      const borderLift = smoothstep(76, 0, edgeDist) * (34.0 + 48.0 * ridged2(nx * 7.5, nz * 7.5, seed + 409, 4)) * riverPassFade;
      let h = clamp(3.2 + aillouPlateau + northHighland + eastHighland + centralSpurs + montSpur + pogBoost + watchBoost + ridgeDetail + macroRoll + midUnd + fineMicro + borderLift, 1.4, 128.0);
      const wd = rivers.waterDistGrid[row + x], wy = rivers.waterYGrid[row + x];
      if (wd < 38.0) {
        // Deep sheer vertical canyon walls through Gorges de la Frau (x~656, z=205..375), broad sunlit V-valleys along Ariège & upper tributaries
        const inFrauGorge = wy > 6.5 && x > 624 && x < 692 && z > 205 && z < 375;
        const gorgeWidth = inFrauGorge ? 6.2 : wy > 1.0 ? 22.0 : 34.0;
        const valleyPull = 1 - smoothstep(0.0, gorgeWidth, Math.max(0, wd));
        const bankTarget = inFrauGorge ? wy + 0.8 : wy > 1.0 ? wy + 2.2 : Math.min(h, 4.2);
        const bankH = lerp(h, Math.min(h, bankTarget), valleyPull * (inFrauGorge ? 0.96 : wy > 1.0 ? 0.84 : 0.90));
        h = wd <= 0
          ? wy - lerp(0.14, 0.96, smoothstep(0.0, -2.6, wd))
          : lerp(wy + 0.22, Math.max(wy + 1.0, bankH), smoothstep(0.0, inFrauGorge ? 3.5 : wy > 1.0 ? 6.5 : 10.5, wd));
      }
      height[row + x] = h;
      let tt = 0;
      if (wd <= 0.0 || h < wy - 0.04) tt = 8;
      else if (h >= 92.0) tt = 15;
      else if (h >= 58.0) tt = 7;
      else {
        const fn = fbm2(nx * 11.5, nz * 11.5, seed + 601, 3);
        tt = fn > 0.54 ? 2 : fn < 0.34 ? 1 : 0;
      }
      tileType[row + x] = tt;
    }
  }
  return { height, tileType };
}

// Stage 3: Seed-Varied 16-Region Pays d'Aillou / Haute-Ariège Site Planner
function planAllRegions(ctx: GeneratorContext): Record<string, RegionSite> {
  const placed: RegionSite[] = [], sites: Record<string, RegionSite> = {};
  const pickSite = (
    id: string, targetX: number, targetZ: number, searchR: number, siteRad: number, minWaterClear: number,
    opts?: { prefH?: number; maxH?: number; minH?: number; nearRiver?: 'trib' | 'main'; riverOffsetDist?: number; sepPad?: number }
  ): RegionSite => {
    let bestX = targetX, bestZ = targetZ, bestScore = 1e9;
    const sep = opts?.sepPad ?? 26;
    for (let dz = -searchR; dz <= searchR; dz += 4) for (let dx = -searchR; dx <= searchR; dx += 4) {
      if (dx * dx + dz * dz > searchR * searchR) continue;
      const cx = clamp(Math.round(targetX + dx), siteRad + 18, ctx.W - siteRad - 18);
      const cz = clamp(Math.round(targetZ + dz), siteRad + 18, ctx.D - siteRad - 18);
      if (ctx.rivers.waterDist(cx, cz) < minWaterClear) continue;
      if (placed.some((o) => Math.hypot(cx - o.x, cz - o.z) < siteRad + o.rad + sep)) continue;
      const ch = getH(ctx, cx, cz);
      if ((opts?.maxH !== undefined && ch > opts.maxH) || (opts?.minH !== undefined && ch < opts.minH)) continue;
      let score = terrainRoughness(ctx.height, ctx.W, ctx.D, cx, cz, Math.min(siteRad, 14)) * 2.2 + Math.hypot(cx - targetX, cz - targetZ) * 0.25;
      if (opts?.prefH !== undefined) score += Math.abs(ch - opts.prefH) * 0.85;
      if (opts?.nearRiver) score += Math.abs(ctx.rivers.nearestSample(cx, cz, opts.nearRiver).signedDist - (opts.riverOffsetDist ?? siteRad + 6)) * 1.6;
      score += (ctx.rng() - 0.5) * 1.2;
      if (score < bestScore) { bestScore = score; bestX = cx; bestZ = cz; }
    }
    const site: RegionSite = { id, x: bestX, z: bestZ, h: getH(ctx, bestX, bestZ), rad: siteRad, spawnX: bestX, spawnZ: bestZ, gates: [[bestX, bestZ + siteRad]] };
    placed.push(site); sites[id] = site;
    return site;
  };
  // Handcrafted canonical Seed #1310 coordinates (exact concept-art geography!)
  sites.montaillou = pickSite('montaillou', 695, 535, 0, 32, 26, { prefH: 24.0 });
  sites.valfoix = pickSite('valfoix', 210, 216, 0, 26, 16, { prefH: 4.5 });
  sites.wheat_farms = pickSite('wheat_farms', 268, 432, 18, 18, 16, { nearRiver: 'main', riverOffsetDist: 22, prefH: 5.5, maxH: 16.0 });
  sites.pine_crossroads = pickSite('pine_crossroads', 356, 496, 12, 16, 18, { prefH: 12.5, maxH: 24.0 });
  sites.hamlet_switchback = pickSite('hamlet_switchback', 492, 672, 18, 14, 18, { prefH: 16.0 });
  sites.prades_village = pickSite('prades_village', 536, 556, 18, 16, 18, { prefH: 20.5 });
  sites.camurac_frontier = pickSite('camurac_frontier', 854, 524, 16, 15, 18, { prefH: 27.0 });
  // Comus sits on the WEST rim directly overlooking the sheer eastern canyon precipice of Gorges de la Frau (x~654)!
  sites.comus_pastures = pickSite('comus_pastures', 626, 336, 6, 16, 14, { prefH: 25.0 });
  sites.shepherd_passes = pickSite('shepherd_passes', 506, 336, 18, 16, 18, { prefH: 26.5, minH: 12.0, maxH: 42.0 });
  // River Shrine sits directly beside the 2-tier waterfall & emerald plunge pool at (594, 452)!
  sites.river_shrine = pickSite('river_shrine', 602, 456, 6, 14, 8, { maxH: 26.0, sepPad: 10 });
  // Gorges de la Frau pinned directly on the deep Hers-Vif canyon (x=656, z=278)
  sites.gorges_de_la_frau = { id: 'gorges_de_la_frau', x: 656, z: 278, h: getH(ctx, 656, 278), rad: 18, spawnX: 668, spawnZ: 288, gates: [[644, 276], [670, 294]] };
  placed.push(sites.gorges_de_la_frau);
  sites.montsegur_crag = pickSite('montsegur_crag', 486, 146, 14, 16, 18, { prefH: 30.0, minH: 14.0 });
  sites.sunken_abbey = pickSite('sunken_abbey', 824, 216, 16, 17, 18, { prefH: 22.0, maxH: 42.0 });
  sites.ax_les_thermes = pickSite('ax_les_thermes', 462, 822, 8, 18, 12, { prefH: 5.5, maxH: 18.0 });
  sites.silver_mines = pickSite('silver_mines', 762, 794, 16, 17, 18, { prefH: 16.5, minH: 6.0, maxH: 32.0 });
  sites.watchtower_ridge = pickSite('watchtower_ridge', 852, 676, 14, 15, 18, { prefH: 30.0, minH: 14.0, maxH: 48.0 });
  return sites;
}

// Smooth, wide, rock-free eastern ridge trail connecting Le Castellas Ditch Bridge headland (hCrag) to Montaillou East Gate highway
function gradeMontaillouEastRidgeTrail(
  ctx: GeneratorContext, cx: number, cz: number, hCrag: number, hMid: number, hLow: number, isPostRoadRelax: boolean
): void {
  const rawPts: Array<[number, number]> = [
    [cx + 18.2, cz - 24.0], // east end of Ditch Bridge deck (713.2, 511.0)
    [cx + 21.0, cz - 23.6], // eastern bridge headland plaza (716.0, 511.4)
    [cx + 24.8, cz - 20.2], // NE ridge bend (719.8, 514.8)
    [cx + 27.4, cz - 14.0], // upper eastern shelf (722.4, 521.0)
    [cx + 28.0, cz - 6.5],  // mid eastern shelf (723.0, 528.5)
    [cx + 26.8, cz + 1.0],  // lower eastern shelf (721.8, 536.0)
    [cx + 24.0, cz + 7.0],  // Montaillou East Gate highway junction (719.0, 542.0)
  ];
  const trailPts = smoothRoadPolyline(rawPts, new Set([0, 1, rawPts.length - 1]), 3);
  const hEnd = isPostRoadRelax
    ? clamp(getH(ctx, cx + 25.0, cz + 7.0), hLow - 2.6, hLow - 0.4)
    : hLow - 1.2;
  const cumLen = new Float32Array(trailPts.length);
  for (let i = 1; i < trailPts.length; i++) {
    cumLen[i] = cumLen[i - 1] + Math.hypot(trailPts[i][0] - trailPts[i - 1][0], trailPts[i][1] - trailPts[i - 1][1]);
  }
  const startLen = cumLen[1], spanLen = Math.max(1, cumLen[trailPts.length - 1] - startLen);
  const ptY = trailPts.map((_, k) => (k <= 1 ? hCrag : lerp(hCrag, hEnd, clamp((cumLen[k] - startLen) / spanLen, 0, 1))));
  if (!isPostRoadRelax) {
    for (let i = 0; i < trailPts.length - 1; i++) {
      const [ax, az] = trailPts[i], [bx, bz] = trailPts[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      ctx.occ.addClearBox((ax + bx) * 0.5, (az + bz) * 0.5, Math.atan2(bx - ax, bz - az), 2.5, segLen * 0.5 + 1.4, 'ridge_trail');
    }
  }
  const gz0 = Math.max(2, Math.round(cz - 28)), gz1 = Math.min(ctx.D - 3, Math.round(cz + 15));
  const gx0 = Math.max(2, Math.round(cx + 17)), gx1 = Math.min(ctx.W - 3, Math.round(cx + 39));
  for (let gz = gz0; gz <= gz1; gz++) {
    let wallX: number;
    if (gz <= cz - 17.8) wallX = cx + 17.6;
    else if (gz <= cz - 12.6) wallX = lerp(cx + 10.6, cx + 17.5, (gz - (cz - 17.8)) / 5.2) + 0.9;
    else if (gz <= cz + 0.5) wallX = lerp(cx + 17.5, cx + 20.6, (gz - (cz - 12.6)) / 13.1) + 0.9;
    else wallX = Math.abs(gz - (cz + 7.0)) <= 1.6 ? cx + 18.0 : cx + 21.2;
    const row = gz * ctx.W;
    for (let gx = gx0; gx <= gx1; gx++) {
      if (gx < wallX) continue;
      let minDist2 = Infinity, cpx = trailPts[0][0], cpy = ptY[0];
      for (let k = 0; k < trailPts.length - 1; k++) {
        const ax = trailPts[k][0], az = trailPts[k][1], bx = trailPts[k + 1][0], bz = trailPts[k + 1][1];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = clamp(((gx - ax) * dx + (gz - az) * dz) / l2, 0, 1);
        const px = ax + dx * t, pz = az + dz * t, d2 = (gx - px) ** 2 + (gz - pz) ** 2;
        if (d2 < minDist2) { minDist2 = d2; cpx = px; cpy = lerp(ptY[k], ptY[k + 1], t); }
      }
      const minDist = Math.sqrt(minDist2), idx = row + gx;
      if (ctx.tileType[idx] === 8) continue;
      if (minDist <= 2.85) {
        ctx.height[idx] = cpy;
        ctx.padLock[idx] = 2;
        ctx.roadMask[idx] = 1;
        if (minDist <= 1.95) ctx.tileType[idx] = 5;
        else if (ctx.tileType[idx] === 7) ctx.tileType[idx] = 0;
      } else if (gx < cpx && gz >= cz - 20.5 && gz <= cz + 5.5) {
        const wallY = gz < cz - 1.0 ? hMid : hLow;
        const span = Math.max(1.2, (cpx - 2.85) - wallX);
        const uIn = smoothstep(0, 1, clamp((gx - wallX) / span, 0, 1));
        ctx.height[idx] = lerp(wallY - 0.25, cpy, uIn);
        ctx.padLock[idx] = 2;
        if (ctx.tileType[idx] === 7 && Math.abs(wallY - cpy) < 4.0) ctx.tileType[idx] = 0;
      } else if (minDist <= 9.2 && gx >= cpx - 1.0) {
        const uOut = smoothstep(2.85, 9.2, minDist);
        ctx.height[idx] = lerp(cpy, ctx.height[idx], uOut);
        if (minDist <= 3.6 && ctx.padLock[idx] < 1) ctx.padLock[idx] = 1;
      }
    }
  }
  // Smooth Montaillou East Gate threshold ramp linking Market Terrace (hLow) straight out to East Gate highway (hEnd)
  for (let gz = Math.round(cz + 5); gz <= Math.round(cz + 9); gz++) {
    const row = gz * ctx.W;
    for (let gx = Math.round(cx + 18); gx <= Math.round(cx + 25); gx++) {
      const halfW = gx >= cx + 21 ? 2.1 : 1.1;
      if (Math.abs(gz - (cz + 7.0)) > halfW) continue;
      const idx = row + gx;
      const uG = clamp((gx - (cx + 18.0)) / 6.0, 0, 1);
      ctx.height[idx] = lerp(hLow, hEnd, uG);
      ctx.padLock[idx] = 2;
      ctx.roadMask[idx] = 1;
      ctx.tileType[idx] = gx <= cx + 21 ? 4 : 5;
    }
  }
}

// Smooth monotonic Montaillou South Gate Y-junction (SW branch -> West/Switchback road & SE branch -> Carnesses Lich-Gate) + West Gate threshold ramp
function gradeMontaillouGateRoads(
  ctx: GeneratorContext, cx: number, cz: number, hLow: number, hSouth: number, hChap: number, isPostRelax: boolean
): void {
  const yFork = lerp(hSouth, hChap, 0.18);
  const hSwJoin = isPostRelax
    ? clamp(getH(ctx, cx - 24.0, cz + 32.0), hChap + 4.5, hSouth + 0.5)
    : 31.0;
  const seRoadPts: Array<[number, number, number]> = [
    [cx + 0.6, cz + 21.0, hSouth],
    [cx + 0.6, cz + 23.0, hSouth],
    [cx + 0.2, cz + 28.0, yFork],
    [cx - 0.8, cz + 37.0, lerp(yFork, hChap, 0.44)],
    [cx - 1.8, cz + 46.0, lerp(yFork, hChap, 0.88)],
    [cx - 2.2, cz + 50.0, hChap],
  ];
  const swRoadPts: Array<[number, number, number]> = [
    [cx + 0.2, cz + 28.0, yFork],
    [cx - 7.5, cz + 29.6, lerp(yFork, hSwJoin, 0.35)],
    [cx - 16.0, cz + 30.8, lerp(yFork, hSwJoin, 0.72)],
    [cx - 24.0, cz + 32.0, hSwJoin],
  ];
  const allBranches = [seRoadPts, swRoadPts];
  // Release south-apron & meadow padLocks across both Y-junction branches (z >= cz + 23) so zero vertical cliff steps form between levels
  for (const pts of allBranches) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      for (let s = 0; s <= 24; s++) {
        const t = s / 24, px = lerp(ax, bx, t), pz = lerp(az, bz, t);
        for (let gz = Math.max(Math.round(cz + 23), Math.floor(pz - 4.4)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 4.4)); gz++) {
          for (let gx = Math.max(2, Math.floor(px - 4.4)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 4.4)); gx++) {
            if (Math.hypot(gx - px, gz - pz) <= 4.2) ctx.padLock[gz * ctx.W + gx] = 0;
          }
        }
      }
    }
  }
  for (let gz = Math.round(cz + 28); gz <= Math.round(cz + 51); gz++) {
    const row = gz * ctx.W;
    for (let gx = Math.round(cx - 20); gx <= Math.round(cx - 1); gx++) {
      ctx.padLock[row + gx] = 0;
    }
  }
  // Smoothly blend the sunny pasture saddle between SW branch (z≈cz+30, y≈31m) and Carnesses (z≈cz+50, y=24.5m) so players & sheep walk freely between both branches!
  for (let gz = Math.round(cz + 29); gz <= Math.round(cz + 50); gz++) {
    const row = gz * ctx.W;
    const uZ = clamp((gz - (cz + 29.0)) / 21.0, 0, 1);
    const targetH = lerp(lerp(yFork, hSwJoin, 0.5), hChap, smoothstep(0, 1, uZ));
    for (let gx = Math.round(cx - 19); gx <= Math.round(cx - 2); gx++) {
      const idx = row + gx;
      if (ctx.tileType[idx] === 8) continue;
      const westFade = smoothstep(cx - 19.5, cx - 15.0, gx);
      const eastFade = smoothstep(cx - 1.0, cx - 4.0, gx);
      const wBlend = westFade * eastFade * 0.85;
      if (wBlend > 0.01) {
        ctx.height[idx] = lerp(ctx.height[idx], targetH, wBlend);
        if (ctx.tileType[idx] === 7) ctx.tileType[idx] = 0;
      }
    }
  }
  // Grade & pave both arms of the unified Y-junction seamlessly
  for (const pts of allBranches) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az, ah] = pts[i], [bx, bz, bh] = pts[i + 1];
      for (let s = 0; s <= 26; s++) {
        const t = s / 26, px = lerp(ax, bx, t), pz = lerp(az, bz, t), py = lerp(ah, bh, t);
        gradeBridgeAbutment(ctx, px, pz, py, 3.25, 10.5, pz >= cz + 23.0, true);
        paintRoadDisc(ctx, px, pz, 2.05, pz <= cz + 24.5 && px >= cx - 2.0 ? 4 : 5, true);
        for (let gz = Math.max(2, Math.floor(pz - 4.2)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 4.2)); gz++) {
          for (let gx = Math.max(2, Math.floor(px - 4.2)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 4.2)); gx++) {
            const idx = gz * ctx.W + gx;
            if (Math.hypot(gx - px, gz - pz) <= 4.2 && ctx.tileType[idx] === 7) ctx.tileType[idx] = 0;
          }
        }
      }
    }
  }
  // Dead-level Carnesses Churchyard Lich-Gate cobblestone forecourt spur (0.00m step from road through lich-gate to chapel!)
  for (let gz = Math.round(cz + 48); gz <= Math.round(cz + 52); gz++) {
    const row = gz * ctx.W;
    for (let gx = Math.round(cx - 3); gx <= Math.round(cx + 7); gx++) {
      const idx = row + gx;
      if (ctx.tileType[idx] === 8) continue;
      ctx.height[idx] = hChap;
      ctx.padLock[idx] = 2;
      ctx.roadMask[idx] = 1;
      if (Math.abs(gz - (cz + 50)) <= 1.2 || gx >= cx - 2) ctx.tileType[idx] = 6;
      else if (ctx.tileType[idx] === 7) ctx.tileType[idx] = 0;
    }
  }
  // Smooth Montaillou West Gate threshold ramp mirroring East Gate
  const hWestEnd = isPostRelax ? clamp(getH(ctx, cx - 25.0, cz + 7.0), hLow - 2.6, hLow + 1.2) : hLow - 1.0;
  for (let gz = Math.round(cz + 5); gz <= Math.round(cz + 9); gz++) {
    const row = gz * ctx.W;
    for (let gx = Math.round(cx - 25); gx <= Math.round(cx - 18); gx++) {
      const halfW = gx <= cx - 21 ? 2.1 : 1.1;
      if (Math.abs(gz - (cz + 7.0)) > halfW) continue;
      const idx = row + gx;
      const uG = clamp(((cx - 18.0) - gx) / 6.0, 0, 1);
      ctx.height[idx] = lerp(hLow, hWestEnd, uG);
      ctx.padLock[idx] = 2;
      ctx.roadMask[idx] = 1;
      ctx.tileType[idx] = gx >= cx - 21 ? 4 : 5;
    }
  }
}

// Smooth post-relaxation Gorges de la Frau North Rim highway ramp + continuous multi-tiered karst rock walls on BOTH sides of the causeway & gorge!
function gradeGorgesNorthRimExit(ctx: GeneratorContext): void {
  const hStart = 25.0, zStart = 276.0, zEnd = 238.0;
  const hEnd = clamp(getH(ctx, 673.0, zEnd), 29.0, 34.0);
  // Gently bow North Rim highway slightly East (673.1 -> 675.5 -> 673.1) for a full ~12-13m sculpted rock precipice down to the river!
  const rxAt = (pz: number) => {
    const belly = smoothstep(276.0, 267.0, pz) * smoothstep(238.0, 248.0, pz);
    return 673.1 + 2.4 * belly;
  };
  const pyAt = (pz: number) => lerp(hStart, hEnd, clamp((zStart - pz) / (zStart - zEnd), 0, 1));
  // Clear old pre-relaxation road paint / soft locks across the shifted corridor before stamping the canonical road & cliff walls
  for (let gz = Math.round(zEnd); gz <= Math.round(zStart - 2); gz++) {
    const rx = rxAt(gz);
    for (let gx = 659; gx <= Math.round(rx + 3.5); gx++) {
      const idx = gz * ctx.W + gx;
      if (ctx.tileType[idx] === 8) continue;
      ctx.padLock[idx] = 0;
      if (gx < rx - 2.2) { ctx.roadMask[idx] = 0; if (ctx.tileType[idx] === 5) ctx.tileType[idx] = 7; }
    }
  }
  const steps = 64;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps, pz = lerp(zStart, zEnd, t), rx = rxAt(pz), py = pyAt(pz);
    gradeBridgeAbutment(ctx, rx, pz, py, 2.35, 2.8, true, true, true);
    paintRoadDisc(ctx, rx, pz, 1.85, 5, true);
    for (let gz = Math.max(2, Math.floor(pz - 2.4)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 2.4)); gz++) {
      for (let gx = Math.max(669, Math.floor(rx - 2.3)); gx <= Math.min(ctx.W - 3, Math.ceil(rx + 2.3)); gx++) {
        if (ctx.tileType[gz * ctx.W + gx] === 7) ctx.tileType[gz * ctx.W + gx] = ctx.roadMask[gz * ctx.W + gx] ? 5 : 0;
      }
    }
  }
  // 1. Left / Inner East Canyon Rock Wall (z = 238..273): unbroken full-height ~12-13m karst precipice from North Rim road straight down to Hers-Vif river (ZERO northern divot or stranded shelf!)
  for (let gz = 238; gz <= 273; gz++) {
    const rx = rxAt(gz), py = pyAt(gz), xRoadW = rx - 2.4;
    const bankFloor = ctx.rivers.nearestSample(656, gz).sample.y + 0.85;
    const archFlare = smoothstep(270.0, 273.6, gz);
    for (let gx = 659; gx <= Math.floor(xRoadW); gx++) {
      const idx = gz * ctx.W + gx;
      if (ctx.tileType[idx] === 8) continue;
      const u = clamp((gx - 659.2) / Math.max(2.0, xRoadW - 659.2), 0, 1);
      const uMod = clamp(u + 0.03 * Math.sin(u * Math.PI * 2 + gz * 0.19), 0, 1);
      const hCliff = lerp(bankFloor, py - 0.30, uMod);
      const hButtress = gx >= 665
        ? py - 0.25
        : lerp(bankFloor, py - 0.35, clamp((gx - 659.2) / 5.6, 0, 1));
      ctx.height[idx] = lerp(hCliff, hButtress, archFlare);
      ctx.tileType[idx] = 7; ctx.roadMask[idx] = 0; ctx.padLock[idx] = 2;
    }
  }
  // 2. Right / Outer East Mountain Rock Wall (z = 236..298, rising ~14-16m horizontally at slope ~1.45m/m — ZERO sunken moat, ZERO 10m stretched curtain!)
  for (let gz = 236; gz <= 298; gz++) {
    const xToe = gz <= 276 ? rxAt(gz) + 2.5 : 679.4;
    const hToe = gz <= 276 ? pyAt(gz) : Math.max(19.5, getH(ctx, 677.2, gz));
    const xCrest = 696.5;
    const hCrest = Math.max(hToe + 16.5, getH(ctx, 697, gz));
    for (let gx = Math.ceil(xToe); gx <= Math.floor(xCrest); gx++) {
      const idx = gz * ctx.W + gx;
      if (ctx.tileType[idx] === 8 || ctx.roadMask[idx]) continue;
      const u = clamp((gx - xToe) / Math.max(4.0, xCrest - xToe), 0, 1);
      const uMod = clamp(u + 0.035 * Math.sin(u * Math.PI * 2 + gz * 0.14), 0, 1);
      ctx.height[idx] = lerp(hToe + 0.15, hCrest, uMod);
      ctx.padLock[idx] = 2;
      if (gx >= Math.ceil(xToe + 1.3)) ctx.tileType[idx] = 7;
    }
  }
  // 3. West Canyon Rim Cliff Face (z = 236..302, x = 643..653 — ~8m horizontal karst slope down to river, preserving West Arch Promontory at z=274..278!)
  for (let gz = 236; gz <= 302; gz++) {
    const archKeep = 1 - smoothstep(2.2, 5.5, Math.abs(gz - 276.0));
    const xRim = lerp(643.5, 648.2, archKeep);
    const hRimLocal = Math.max(25.0, getH(ctx, 640, gz));
    const bankFloor = ctx.rivers.nearestSample(656, gz).sample.y + 0.85;
    for (let gx = Math.ceil(xRim); gx <= 654; gx++) {
      const idx = gz * ctx.W + gx;
      if (ctx.tileType[idx] === 8) continue;
      if (archKeep > 0.75 && gx <= 648) continue;
      const u = clamp((gx - xRim) / Math.max(2.0, 653.5 - xRim), 0, 1);
      ctx.height[idx] = lerp(hRimLocal, bankFloor, u);
      ctx.tileType[idx] = 7; ctx.roadMask[idx] = 0; ctx.padLock[idx] = 2;
    }
  }
}

// Per-span feasible 1D Lipschitz elevation solver: partitions [0..n-1] between consecutive locked vertices so backward clamps never pile leftover Δh into a cliff step!
function solvePolylineLipschitz(pts: Array<[number, number]>, roadH: number[], locked: Set<number>, baseGrade: number): void {
  const n = pts.length;
  if (n < 3) return;
  const segLim = new Float32Array(n - 1);
  const segLen = new Float32Array(n - 1);
  for (let k = 0; k < n - 1; k++) segLen[k] = Math.max(0.5, Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]));
  const locks: number[] = [];
  for (let k = 0; k < n; k++) if (locked.has(k)) locks.push(k);
  if (locks.length === 0) {
    for (let k = 0; k < n - 1; k++) segLim[k] = baseGrade * segLen[k];
  } else {
    for (let k = 0; k < n - 1; k++) segLim[k] = baseGrade * segLen[k];
    for (let li = 0; li < locks.length - 1; li++) {
      const k0 = locks[li], k1 = locks[li + 1];
      if (k1 <= k0 + 1) continue;
      let spanLen = 0;
      for (let k = k0; k < k1; k++) spanLen += segLen[k];
      const reqGrade = Math.abs(roadH[k1] - roadH[k0]) / Math.max(1, spanLen);
      const spanGrade = Math.max(baseGrade, Math.min(0.46, reqGrade * 1.04));
      for (let k = k0; k < k1; k++) segLim[k] = spanGrade * segLen[k];
    }
  }
  for (let pass = 0; pass < 160; pass++) {
    for (let k = 1; k < n - 1; k++) {
      if (!locked.has(k)) roadH[k] = roadH[k] * 0.5 + (roadH[k - 1] + roadH[k + 1]) * 0.25;
    }
    for (let k = 1; k < n; k++) {
      if (locked.has(k)) continue;
      roadH[k] = clamp(roadH[k], roadH[k - 1] - segLim[k - 1], roadH[k - 1] + segLim[k - 1]);
    }
    for (let k = n - 2; k >= 0; k--) {
      if (locked.has(k)) continue;
      roadH[k] = clamp(roadH[k], roadH[k + 1] - segLim[k], roadH[k + 1] + segLim[k]);
    }
  }
}

// Post-relaxation locked ramps for Wheat Farms Watermill doorway & Weeping River Shrine Ferryman Timber Pier (immune to highway relaxation overwrites!)
function gradeWatermillAndPierRamps(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const wf = sites.wheat_farms;
  const mill = ctx.watermillInfo;
  if (wf && mill) {
    const cx = wf.x, cz = wf.z;
    const hBase = getH(ctx, cx + 0.5, cz + 12.5);
    const millH = WATER_LEVEL + 0.22;
    const [doorX, doorZ] = localToWorld(mill.x, mill.z, mill.yaw, 0, 2.8);
    // Grade from upper farm lane down to Watermill doorway so the doorway threshold (doorX, doorZ) is stamped last & stays dead-level!
    const millLane: Array<[number, number, number]> = [
      [cx + 0.5, cz + 12.5, hBase],
      [cx + 0.5, cz + 15.0, lerp(millH, hBase, 0.92)],
      [cx - 3.0, cz + 16.6, lerp(millH, hBase, 0.78)],
      [cx - 8.0, cz + 16.6, lerp(millH, hBase, 0.54)],
      [mill.x + 4.4, mill.z - 1.6, lerp(millH, hBase, 0.28)],
      [mill.x + 0.8, mill.z - 4.2, lerp(millH, hBase, 0.08)],
      [doorX, doorZ, millH],
    ];
    for (let i = 0; i < millLane.length - 1; i++) {
      const [ax, az, ah] = millLane[i], [bx, bz, bh] = millLane[i + 1];
      const steps = Math.max(12, Math.ceil(Math.hypot(bx - ax, bz - az) * 3));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, lx = lerp(ax, bx, t), lz = lerp(az, bz, t), ly = lerp(ah, bh, t);
        if (ctx.rivers.waterDist(lx, lz) <= 0.45) continue;
        for (let gz = Math.max(2, Math.floor(lz - 2.6)); gz <= Math.min(ctx.D - 3, Math.ceil(lz + 2.6)); gz++) {
          for (let gx = Math.max(2, Math.floor(lx - 2.6)); gx <= Math.min(ctx.W - 3, Math.ceil(lx + 2.6)); gx++) {
            const idx = gz * ctx.W + gx;
            if (Math.hypot(gx - lx, gz - lz) <= 2.6 && ctx.tileType[idx] !== 8 && Math.hypot(gx - mill.x, gz - mill.z) >= 2.2) {
              ctx.padLock[idx] = 0;
            }
          }
        }
        gradeBridgeAbutment(ctx, lx, lz, ly, 2.30, 4.4, true, true);
        paintRoadDisc(ctx, lx, lz, 1.85, 5, true);
        for (let gz = Math.max(2, Math.floor(lz - 2.8)); gz <= Math.min(ctx.D - 3, Math.ceil(lz + 2.8)); gz++) {
          for (let gx = Math.max(2, Math.floor(lx - 2.8)); gx <= Math.min(ctx.W - 3, Math.ceil(lx + 2.8)); gx++) {
            const idx = gz * ctx.W + gx;
            if (Math.hypot(gx - lx, gz - lz) <= 2.8 && ctx.tileType[idx] === 7) ctx.tileType[idx] = 0;
          }
        }
      }
    }
    // Lock a smooth dry doorway apron around (doorX, doorZ) at millH so the front doorway stays flat & walkable
    for (let gz = Math.floor(doorZ - 2); gz <= Math.ceil(doorZ + 1); gz++) {
      for (let gx = Math.floor(doorX - 1); gx <= Math.ceil(doorX + 2); gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] !== 8 && ctx.rivers.waterDistGrid[idx] >= 0.20 && Math.hypot(gx - doorX, gz - doorZ) <= 2.1) {
          ctx.height[idx] = millH;
          ctx.padLock[idx] = 2;
          ctx.tileType[idx] = 5;
          ctx.roadMask[idx] = 1;
        }
      }
    }
  }
  const pier = ctx.pierInfo;
  if (pier) {
    const { pierX, pierZ, bankY, sx, sz, hR } = pier;
    const pierLane: Array<[number, number, number]> = [
      [pierX + 1.4, pierZ + 0.8, bankY],
      [pierX + 3.0, pierZ + 2.4, lerp(bankY, hR, 0.14)],
      [pierX + 5.6, pierZ + 7.0, lerp(bankY, hR, 0.36)],
      [pierX + 9.2, pierZ + 11.4, lerp(bankY, hR, 0.62)],
      [sx - 2.0, sz + 13.8, lerp(bankY, hR, 0.84)],
      [sx + 0.5, sz + 14.0, hR],
      [sx, sz + 10.5, hR],
    ];
    for (let i = 0; i < pierLane.length - 1; i++) {
      const [ax, az, ah] = pierLane[i], [bx, bz, bh] = pierLane[i + 1];
      const steps = Math.max(12, Math.ceil(Math.hypot(bx - ax, bz - az) * 3));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, px = lerp(ax, bx, t), pz = lerp(az, bz, t), py = lerp(ah, bh, t);
        if (ctx.rivers.waterDist(px, pz) < 0.20) continue;
        for (let gz = Math.max(2, Math.floor(pz - 2.5)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 2.5)); gz++) {
          for (let gx = Math.max(2, Math.floor(px - 2.5)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 2.5)); gx++) {
            const idx = gz * ctx.W + gx;
            if (Math.hypot(gx - px, gz - pz) <= 2.5 && ctx.tileType[idx] !== 8 && ctx.rivers.waterDistGrid[idx] >= 0.30) {
              ctx.padLock[idx] = 0;
            }
          }
        }
        gradeBridgeAbutment(ctx, px, pz, py, 2.15, 3.6, true, true);
        paintRoadDisc(ctx, px, pz, 1.75, 5, true);
        for (let gz = Math.max(2, Math.floor(pz - 2.6)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 2.6)); gz++) {
          for (let gx = Math.max(2, Math.floor(px - 2.6)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 2.6)); gx++) {
            const idx = gz * ctx.W + gx;
            if (Math.hypot(gx - px, gz - pz) <= 2.6 && ctx.tileType[idx] === 7) ctx.tileType[idx] = 0;
          }
        }
      }
    }
    // Smooth the single (605, 459..461) saddle tile between the Sanctum gate & Drowned River Grotto so the 16-step pier walkway stays <= 0.51 slope
    for (const [gx, gz, hVal] of [[605, 459, 5.30], [605, 460, 5.20], [605, 461, 5.10]] as Array<[number, number, number]>) {
      const idx = gz * ctx.W + gx;
      if (ctx.tileType[idx] !== 8) { ctx.height[idx] = hVal; ctx.padLock[idx] = 2; }
    }
    // Dead-level shore apron directly adjoining the Ferryman Timber Pier deck (0.00m step onto walkSurface!)
    for (let gz = Math.round(pierZ); gz <= Math.round(pierZ + 2); gz++) {
      for (let gx = Math.round(pierX + 1); gx <= Math.round(pierX + 2); gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] !== 8) {
          ctx.height[idx] = bankY;
          ctx.padLock[idx] = 2;
          ctx.tileType[idx] = 5;
          ctx.roadMask[idx] = 1;
        }
      }
    }
  }
}

function getComusSouthSwitchbackWaypoints(endPt: [number, number], sites: Record<string, RegionSite>): Array<[number, number]> {
  const cx = sites.comus_pastures.x, cz = sites.comus_pastures.z;
  return [
    [endPt[0] - 4.8, endPt[1] + 2.4],   // lower gorge bench WSW off West abutment
    [cx - 11.5, cz + 43.8],             // ~(612.5, 382.8)
    [cx - 21.0, cz + 43.0],             // ~(603.0, 382.0)
    [cx - 28.5, cz + 38.5],             // ~(595.5, 377.5) western nose approach
    [cx - 29.5, cz + 31.0],             // ~(594.5, 370.0) wide hairpin apex on open meadow
    [cx - 23.5, cz + 26.2],             // ~(600.5, 365.2) upper terrace ENE
    [cx - 14.5, cz + 24.8],             // ~(609.5, 363.8) >= 8.6m south of SW Pasture Buron
    [cx - 6.0,  cz + 24.2],             // ~(618.0, 363.2) >= 8.0m south of SW Pasture Buron
    [cx - 0.6,  cz + 21.2],             // ~(623.4, 360.2) aligned with Comus central street
  ];
}

// Post-relaxation locked ~78m western hillside switchback connecting Comus South Gorge Bridge (bankY ~10.6m) smoothly up to Comus South Gate (hC ~29m, grade <= 0.24m/m)!
function gradeComusSouthBridgeSwitchback(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const co = sites.comus_pastures;
  const br = ctx.bridges.find((b) => Math.hypot(b.x - 631, b.z - 382) < 18);
  if (!co || !br) return;
  const westEnd: [number, number] = br.endA[0] <= br.endB[0] ? br.endA : br.endB;
  const gatePt: [number, number] = [co.x, co.z + 16.5];
  const hC = getH(ctx, co.x, co.z + 13.5);
  const rawPts: Array<[number, number]> = [westEnd, ...getComusSouthSwitchbackWaypoints(westEnd, sites), gatePt];
  const smoothPts = smoothRoadPolyline(rawPts, new Set([0, rawPts.length - 1]), 3);
  const cumLen: number[] = [0];
  for (let k = 1; k < smoothPts.length; k++) {
    cumLen.push(cumLen[k - 1] + Math.hypot(smoothPts[k][0] - smoothPts[k - 1][0], smoothPts[k][1] - smoothPts[k - 1][1]));
  }
  const totalLen = Math.max(1, cumLen[cumLen.length - 1]);
  // Clear any stray orphaned road paint on the steep bluff between Leg 1 & Leg 2 before stamping the canonical switchback
  for (let gz = Math.round(co.z + 27); gz <= Math.round(co.z + 39); gz++) {
    for (let gx = Math.round(co.x - 12); gx <= Math.round(co.x + 6); gx++) {
      const idx = gz * ctx.W + gx;
      if (ctx.tileType[idx] === 5 && ctx.rivers.waterDistGrid[idx] > 1.5) {
        let minD = 1e9;
        for (const [sx, sz] of smoothPts) { const d = Math.hypot(gx - sx, gz - sz); if (d < minD) minD = d; }
        if (minD > 3.2) { ctx.tileType[idx] = 0; ctx.roadMask[idx] = 0; }
      }
    }
  }
  for (let k = 0; k < smoothPts.length - 1; k++) {
    const [ax, az] = smoothPts[k], [bx, bz] = smoothPts[k + 1];
    const hA = lerp(br.bankY, hC, cumLen[k] / totalLen), hB = lerp(br.bankY, hC, cumLen[k + 1] / totalLen);
    const steps = Math.max(8, Math.ceil(Math.hypot(bx - ax, bz - az) * 2.5));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, px = lerp(ax, bx, t), pz = lerp(az, bz, t), py = lerp(hA, hB, t);
      if (ctx.rivers.waterDist(px, pz) < 0.35) continue;
      for (let gz = Math.max(2, Math.floor(pz - 2.6)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 2.6)); gz++) {
        for (let gx = Math.max(2, Math.floor(px - 2.6)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 2.6)); gx++) {
          const idx = gz * ctx.W + gx;
          if (Math.hypot(gx - px, gz - pz) <= 2.6 && ctx.padLock[idx] === 1 && ctx.tileType[idx] !== 8) ctx.padLock[idx] = 0;
        }
      }
      gradeBridgeAbutment(ctx, px, pz, py, 2.55, 4.6, true, true, true);
      paintRoadDisc(ctx, px, pz, 1.90, 5, true);
      for (let gz = Math.max(2, Math.floor(pz - 2.6)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 2.6)); gz++) {
        for (let gx = Math.max(2, Math.floor(px - 2.6)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 2.6)); gx++) {
          const idx = gz * ctx.W + gx;
          if (Math.hypot(gx - px, gz - pz) <= 2.6 && ctx.tileType[idx] === 7) ctx.tileType[idx] = ctx.roadMask[idx] ? 5 : 0;
        }
      }
    }
  }
}

// Stage 4A: 01 Montaillou Castrum, 01b Intact 1310 Le Castellas & 01c Chapelle Notre-Dame-de-Carnesses
function buildMontaillouVillage(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site, wh = makeWallHost(ctx);
  // Raise dramatic pine-forested rocky Pyrenean massif behind Le Castellas (NW/N) while opening a sunlit valley vista to the NE toward distant snow peaks (media_1798584396571_80e2574f.jpg!)
  for (const [ox, oz, rad, add] of [
    [-54, -82, 52, 26.0], [-14, -88, 48, 22.0], [-74, -26, 44, 18.0],
    [52, -235, 68, 76.0], [115, -220, 66, 72.0],
  ] as Array<[number, number, number, number]>) {
    sculptPeak(ctx.height, ctx.W, ctx.D, cx + ox, cz + oz, rad, add, ctx.rivers);
  }
  flattenDisc(ctx.height, ctx.W, ctx.D, cx + 58, cz - 72, 21.0, 22.0, 36.0, ctx.rivers, ctx.padLock, 0.75);
  // Carve lush sloping flanking valleys East & West of Montaillou's rocky promontory spur (natural green/rock slopes, ZERO vertical foreground walls!)
  flattenDisc(ctx.height, ctx.W, ctx.D, cx - 48, cz + 16, 23.0, 14.0, 32.0, ctx.rivers, ctx.padLock, 0.72);
  flattenDisc(ctx.height, ctx.W, ctx.D, cx + 50, cz + 16, 23.0, 14.0, 32.0, ctx.rivers, ctx.padLock, 0.72);
  // Steep 4-tier terraced la solane mountain spur: Carnesses (24.5m) -> Lower (32.48m) -> Market (34.2m) -> Upper Parish (35.92m) -> Le Castellas Crag (41.05m)!
  const hLow = 34.2, hMid = hLow + 1.72, hSouth = +(hLow - 1.72).toFixed(2), hCrag = 41.05;
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz - 2.0, hLow - 2.2, 22.0, 34.0, ctx.rivers, ctx.padLock, 0.75);
  const cryptX = cx - 9.2, cryptZ = cz - 26.5;
  // 1. Sculpt sheer narrow rocky summit spine for intact 1310 Le Castellas + real 5.5m rock-cut NE dry ditch + grand 2-flight medieval stone staircase!
  flattenRect(ctx.height, ctx.W, ctx.D, cx + 0.4, cz - 24.0, 10.6, 6.2, hCrag, 4.6, ctx.rivers, ctx.padLock);
  flattenDisc(ctx.height, ctx.W, ctx.D, cryptX, cryptZ, hCrag, 3.6, 4.0, ctx.rivers, ctx.padLock);
  // Lock the Le Castellas bailey courtyard flat at hCrag BEFORE carving the south stairs so both gatehouses, turrets & stables NEVER droop!
  for (let gz = Math.round(cz - 30.6); gz <= Math.round(cz - 17.4); gz++) {
    for (let gx = Math.round(cx - 10.6); gx <= Math.round(cx + 12.0); gx++) {
      const idx = gz * ctx.W + gx;
      ctx.height[idx] = hCrag;
      ctx.padLock[idx] = 2;
    }
  }
  // Carve authentic 5.2m-deep rock-cut dry ditch strictly between west gate threshold (x<=707) & east headland (x>=713) beneath Le Castellas NE Ditch Bridge
  for (let gz = Math.round(cz - 29); gz <= Math.round(cz - 19); gz++) {
    const zEnv = 1 - smoothstep(3.0, 5.5, Math.abs(gz - (cz - 24.0)));
    for (let gx = Math.round(cx + 13); gx <= Math.round(cx + 17); gx++) {
      const dEdge = Math.min(gx - Math.round(cx + 12), Math.round(cx + 18) - gx);
      const idx = gz * ctx.W + gx;
      ctx.height[idx] = lerp(hCrag, hCrag - (dEdge <= 1 ? 2.6 : 5.2), zEnv);
      ctx.tileType[idx] = 7;
      ctx.padLock[idx] = 2;
    }
  }
  // Lock eastern bridge headland landing plaza flat at hCrag (0.00m step off Ditch Bridge deck!) with grassy shoulder so zero cliff facets encroach
  for (let gz = Math.round(cz - 26); gz <= Math.round(cz - 22); gz++) {
    for (let gx = Math.round(cx + 18); gx <= Math.round(cx + 22); gx++) {
      const idx = gz * ctx.W + gx;
      ctx.height[idx] = hCrag;
      ctx.padLock[idx] = 2;
      ctx.roadMask[idx] = 1;
      if (ctx.tileType[idx] === 7) ctx.tileType[idx] = 0;
    }
  }
  paintRoadDisc(ctx, cx + 18.5, cz - 24.0, 1.85, 5, true);
  paintRoadDisc(ctx, cx + 20.8, cz - 24.0, 1.85, 5, true);
  // Mark steep crag slopes around Le Castellas as exposed rocky karst (tileType = 7) while keeping the eastern headland & ridge road clear!
  for (let gz = Math.round(cz - 36); gz <= Math.round(cz - 13); gz++) {
    for (let gx = Math.round(cx - 19); gx <= Math.round(cx + 19); gx++) {
      if (gx >= Math.round(cx + 18) && gz >= Math.round(cz - 27)) continue;
      const dx = Math.abs(gx - (cx + 0.5)), dz = Math.abs(gz - (cz - 23.8));
      if ((dx > 10.8 || dz > 6.8) && ctx.tileType[gz * ctx.W + gx] !== 8) ctx.tileType[gz * ctx.W + gx] = 7;
    }
  }
  for (let s = 0; s <= 10; s++) {
    const t = s / 10, px = lerp(cx - 5.5, cryptX + 1.4, t), pz = lerp(cz - 19.6, cryptZ + 2.2, t);
    flattenDisc(ctx.height, ctx.W, ctx.D, px, pz, hCrag, 1.6, 2.8, ctx.rivers, ctx.padLock);
    paintRoadDisc(ctx, px, pz, 1.4, 5, true);
  }
  // Grand 2-flight carved medieval stone stairway climbing straight from Upper Parish Terrace (35.92m) up into Le Castellas South Gatehouse (41.05m)!
  const stScale = +((hCrag - hMid) / (2 * 1.85)).toFixed(4);
  const stRun = 3.60 * stScale, stRise = 1.85 * stScale, stTopZ = cz - 16.76;
  const st2Z = +(stTopZ + stRun * 0.5).toFixed(3), st1Z = +(stTopZ + stRun * 1.5).toFixed(3), stBotZ = stTopZ + stRun * 2;
  // Keep gz <= cz-17 locked at hCrag so the gatehouse sits dead-level; recess terrain below stair treads (padLock=2) so zero terrain ever clips treads!
  for (let gz = Math.round(cz - 16); gz <= Math.floor(stBotZ); gz++) {
    const u = clamp((stBotZ - gz) / (2 * stRun), 0, 1);
    const stairY = Math.max(hMid - 0.15, lerp(hMid, hCrag, u) - 0.36);
    for (let gx = Math.round(cx - 1); gx <= Math.round(cx + 1); gx++) {
      const idx = gz * ctx.W + gx;
      ctx.height[idx] = stairY;
      ctx.padLock[idx] = 2;
      ctx.tileType[idx] = 6;
    }
  }
  placeInst(ctx, 'kit_cliff_stone_steps', cx, st1Z, 0, stScale, 'montaillou', 'Le Castellas Lower Castle Stairs', { yOverride: hMid, skipOcc: true });
  placeInst(ctx, 'kit_cliff_stone_steps', cx, st2Z, 0, stScale, 'montaillou', 'Le Castellas Upper Gatehouse Stairs', { yOverride: +(hMid + stRise).toFixed(3), skipOcc: true });
  ctx.occ.addClearBox(cx, (stTopZ + stBotZ) * 0.5, 0, 2.1, stRun + 0.6, 'stairs');
  paintRoadDisc(ctx, cx, cz - 17.8, 1.6, 6, true);
  for (let pz = stBotZ; pz <= cz - 3.6; pz += 1.0) paintRoadDisc(ctx, cx, pz, 1.45, 4, true);
  // Wide, smooth, rock-free eastern ridge trail descending from NE Ditch Bridge headland (41.05m) down to Montaillou East Gate road!
  gradeMontaillouEastRidgeTrail(ctx, cx, cz, hCrag, hMid, hLow, false);
  // 2. Sculpt Montaillou's lower south terrace, middle market terrace & upper parish terrace (dead-level shelves locked at hSouth / hLow / hMid!)
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz + 18.2, 19.0, 4.4, hSouth, 7.5, ctx.rivers, ctx.padLock);
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz + 6.4, 19.5, 6.4, hLow, 8.5, ctx.rivers, ctx.padLock);
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz - 6.0, 18.0, 4.8, hMid, 7.2, ctx.rivers, ctx.padLock);
  // Lock Upper Parish Terrace (dz=-11..-2) flat at hMid, retaining step (dz=-1), Middle Market Terrace (dz=0..13) flat at hLow, and Lower South Terrace + Lower Road (dz=14..22) dead-level at hSouth!
  for (let dz = -11; dz <= -2; dz++) {
    const hw = Math.floor(lerp(17.2, 19.8, clamp((dz + 12.6) / 13.1, 0, 1)));
    const row = Math.round(cz + dz) * ctx.W;
    for (let dx = -hw; dx <= hw; dx++) { const idx = row + Math.round(cx + dx); ctx.height[idx] = hMid; ctx.padLock[idx] = 2; }
  }
  {
    const row = Math.round(cz - 1) * ctx.W;
    for (let dx = -19; dx <= 19; dx++) {
      const idx = row + Math.round(cx + dx);
      ctx.height[idx] = Math.abs(dx) <= 1 ? lerp(hLow, hMid, 0.42) : lerp(hMid, hLow, 0.55);
      ctx.padLock[idx] = 2;
    }
  }
  for (let dz = 0; dz <= 13; dz++) {
    const hw = dz <= 10 ? 16 : 20;
    const row = Math.round(cz + dz) * ctx.W;
    for (let dx = -hw; dx <= hw; dx++) { const idx = row + Math.round(cx + dx); ctx.height[idx] = hLow; ctx.padLock[idx] = 2; }
  }
  for (let dz = 14; dz <= 22; dz++) {
    const hw = Math.floor(dz <= 14.5 ? 20.2 : lerp(20.2, 15.6, clamp((dz - 14.5) / 7.9, 0, 1)));
    const row = Math.round(cz + dz) * ctx.W;
    for (let dx = -hw; dx <= hw; dx++) { const idx = row + Math.round(cx + dx); ctx.height[idx] = hSouth; ctx.padLock[idx] = 2; }
  }
  // Gentle 3-row grass apron outside the South Castrum Wall (z=558..560) skipping the South Gate road corridor (|dx - 0.6| <= 3.5)
  for (const [dz, drop, lock] of [[23, 0.32, 2], [24, 0.78, 2], [25, 1.32, 2]] as Array<[number, number, number]>) {
    const row = Math.round(cz + dz) * ctx.W;
    for (let dx = -16; dx <= 16; dx++) {
      if (Math.abs(dx - 0.6) <= 3.5) continue;
      const idx = row + Math.round(cx + dx);
      ctx.height[idx] = hSouth - drop;
      ctx.padLock[idx] = lock;
    }
  }
  // Recess terrain strictly beneath Lower Terrace Stairs (cx + 1.0, cz + 12.70) so treads never clip terrain while z=550..551 stays 100% level at hSouth
  for (let ox = -1; ox <= 1; ox++) {
    const gx = Math.round(cx + 1 + ox);
    const i12 = Math.round(cz + 12) * ctx.W + gx, i13 = Math.round(cz + 13) * ctx.W + gx;
    ctx.height[i12] = lerp(hSouth, hLow, 0.50); ctx.padLock[i12] = 2; ctx.tileType[i12] = 4;
    ctx.height[i13] = hSouth; ctx.padLock[i13] = 2; ctx.tileType[i13] = 4;
  }
  paintTileRect(ctx, cx, cz + 4, 19.0, 16.5, 0);
  paintTileRect(ctx, cx + 0.5, cz - 23.8, 10.5, 6.2, 6);
  const lane: Array<[number, number]> = [[cx + 0.7, cz + 22.4], [cx + 1.0, cz + 15.2], [cx + 1.0, cz + 11.0], [cx - 1.2, cz + 8.5], [cx - 0.5, cz + 5.0], [cx, cz + 2.0]];
  for (let i = 0; i < lane.length - 1; i++) for (let s = 0; s <= 12; s++) paintRoadDisc(ctx, lerp(lane[i][0], lane[i + 1][0], s / 12), lerp(lane[i][1], lane[i + 1][1], s / 12), 2.1, 4, true);
  paintRoadDisc(ctx, cx + 1.4, cz + 6.4, 3.0, 4, true);
  for (let x = cx - 19.5; x <= cx + 19.5; x += 1.4) paintRoadDisc(ctx, x, cz + 6.8 + Math.sin((x - cx) * 0.20) * 0.9, 1.45, 4, true);
  for (let x = cx - 16.6; x <= cx + 16.6; x += 1.1) paintRoadDisc(ctx, x, cz + 15.2, 1.48, 6, true);
  for (let x = cx - 12.6; x <= cx + 12.6; x += 1.2) paintRoadDisc(ctx, x, cz - 3.6 - Math.cos(((x - cx) / 13) * Math.PI * 0.5) * 0.9 + 0.5, 1.45, 4, true);
  for (let z = cz - 3.5; z <= cz + 3.0; z += 0.8) paintRoadDisc(ctx, cx, z, 1.4, 4, true);
  for (const [ox, oz, rad] of [[-7.6, 5.2, 1.8], [7.2, 5.2, 1.8], [4.6, -5.8, 1.8], [-4.4, -5.4, 1.8]] as Array<[number, number, number]>) paintTileDisc(ctx, cx + ox, cz + oz, rad, 5, true);
  placeInst(ctx, 'kit_stone_staircase_wide', cx, cz - 0.1, 0, 1.0, 'montaillou', 'Parish Terrace Stairs', { yOverride: hLow, skipOcc: true });
  ctx.occ.addClearBox(cx, cz - 0.1, 0, 2.0, 3.2, 'stairs');
  placeInst(ctx, 'kit_stone_staircase_wide', cx + 1.0, cz + 12.70, 0, 1.0, 'montaillou', 'Lower Terrace Stairs', { yOverride: hSouth, skipOcc: true });
  ctx.occ.addClearBox(cx + 1.0, cz + 12.70, 0, 2.0, 2.4, 'stairs');
  for (const wx of [-18.2, -14.8, -11.4, -7.5, -3.6, 3.6, 7.5, 11.4, 14.8, 18.2]) placeInst(ctx, 'kit_retaining_wall_straight', cx + wx, cz - 0.85, 0, 1.0, 'montaillou', undefined, { yOverride: hLow, occRadius: 1.6 });
  for (const wx of [-12.0, -8.0, -4.4, 4.4, 8.0, 12.0]) placeInst(ctx, 'kit_retaining_wall_straight', cx + wx, cz - 12.2, 0, 1.0, 'montaillou', undefined, { yOverride: hMid, occRadius: 1.35 });
  for (const wx of [-18.4, -14.4, -10.4, -6.4, -2.4, 4.4, 8.4, 12.4, 16.4, 18.5]) placeInst(ctx, 'kit_retaining_wall_straight', cx + wx, cz + 13.55, 0, 1.0, 'montaillou', undefined, { yOverride: hSouth, occRadius: 1.1 });

  // 3. ZERO-GAP CLOSED LOOP #1: Le Castellas Upper Bailey Curtain Wall (straight East curtain wall aligns NE Ditch Gate dead-center to Ditch Bridge!)
  const baileyPts: Array<[number, number]> = [
    [cx - 9.8, cz - 30.2], [cx + 10.6, cz - 30.2],
    [cx + 10.6, cz - 17.8], [cx - 9.4, cz - 17.8], [cx - 11.0, cz - 24.0],
  ];
  placeClosedWallLoop(wh, {
    points: baileyPts, closed: true, wallAsset: 'kit_castellas_bailey_wall', wallHalfSpan: 2.34,
    cornerAsset: 'kit_castrum_round_turret', cornerScale: 1.08, region: 'montaillou', padY: hCrag,
    gates: [
      { edge: 2, t: +(10.6 / 20.0).toFixed(4), asset: 'kit_castellas_gatehouse', clearHalfW: 2.15, scale: 1.0, label: 'Le Castellas South Gatehouse', roadTile: 5 },
      { edge: 1, t: 0.5, asset: 'kit_castellas_gatehouse', clearHalfW: 2.22, scale: 1.0, label: 'Le Castellas NE Ditch Gate', roadTile: 6 },
    ],
  });
  // NE dry-ditch piered timber trestle bridge aligned dead-center & +36mm proud over stone landings (0 terrain Z-fighting!)
  placeInst(ctx, 'kit_timber_trestle_bridge', cx + 14.9, cz - 24.0, 0, 1.16, 'montaillou', 'Le Castellas Ditch Bridge', { yOverride: +(hCrag - 0.24 * 1.16 + 0.036).toFixed(3), skipOcc: true });
  ctx.occ.addClearBox(cx + 14.9, cz - 24.0, 0, 3.6, 1.6, 'bridge');
  for (let bx = cx + 2.0; bx <= cx + 12.2; bx += 1.0) paintRoadDisc(ctx, bx, cz - 24.0, 1.45, 6, true);
  const keep = placeInst(ctx, 'bldg_montaillou_chateau', cx - 4.4, cz - 25.4, 0.08, 1.22, 'montaillou', 'Château de Montaillou (Castellan Keep)', { registerDoorway: true, registerChimney: true, occRadius: 2.8, padY: hCrag });
  connectDoorToTarget(ctx, keep, cx - 0.6, cz - 18.8, 6, 1.55);
  ctx.chateauTop = [keep.x, hCrag + 8.0, keep.z];
  const garr = placeInst(ctx, 'kit_castellas_garrison_hall', cx + 4.2, cz - 26.4, 0, 1.00, 'montaillou', 'Castellas Garrison Hall', { registerDoorway: true, occRadius: 2.4, padY: hCrag });
  connectDoorToTarget(ctx, garr, cx + 4.2, cz - 21.8, 6, 1.45);
  placeBatch(ctx, cx, cz, 'montaillou', [
    ['kit_castellas_cistern', 0.8, -21.8, 0.1, 0.98, 'Le Castellas Vaulted Cistern', { occRadius: 1.25, padY: hCrag }],
    ['kit_castellas_timber_stables', 6.1, -20.1, Math.PI, 0.96, 'Castellas Bailey Stables', { occRadius: 1.85, padY: hCrag }],
    ['kit_foix_banner_pole', -6.8, -19.2, 0, 1.0, 'Count of Foix Banner', { occRadius: 0.4 }],
    ['kit_foix_banner_pole', 2.8, -19.2, 0, 1.0, 'Count of Foix Banner', { occRadius: 0.4 }],
    ['terrain_hay_cart', -1.2, -25.4, 0.45, 0.85, undefined, { occRadius: 1.2 }],
  ]);

  // 4. ZERO-GAP CLOSED LOOP #2: Montaillou Outer Village Castrum Wall Climbing Seamlessly Into Le Castellas SW & SE Corner Turrets!
  const castrumPts: Array<[number, number]> = [
    [cx - 9.4, cz - 17.8], [cx - 13.6, cz - 15.2], [cx - 17.5, cz - 12.6],
    [cx - 20.6, cz + 0.5], [cx - 20.6, cz + 14.5],
    [cx - 15.8, cz + 22.4], [cx + 15.8, cz + 22.4],
    [cx + 20.6, cz + 14.5], [cx + 20.6, cz + 0.5],
    [cx + 17.5, cz - 12.6], [cx + 13.8, cz - 15.2], [cx + 10.6, cz - 17.8],
  ];
  placeClosedWallLoop(wh, {
    points: castrumPts, closed: false, wallAsset: 'kit_castrum_perimeter_wall', wallHalfSpan: 2.24,
    cornerAsset: 'kit_castrum_round_turret', cornerScale: 0.88, region: 'montaillou',
    skipCornersAt: new Set([0, 11]),
    gates: [
      { edge: 3, t: 0.46, asset: 'kit_castrum_arched_gate', clearHalfW: 2.1, scale: 1.0, label: 'Montaillou West Gate', roadTile: 4 },
      { edge: 5, t: 0.52, asset: 'kit_castrum_arched_gate', clearHalfW: 2.1, scale: 1.04, label: 'Montaillou South Gate', roadTile: 4 },
      { edge: 7, t: 0.54, asset: 'kit_castrum_arched_gate', clearHalfW: 2.1, scale: 1.0, label: 'Montaillou East Gate', roadTile: 4 },
    ],
  });

  // 5. All 14 Enterable Dark-Slate Montaillou Ostals Stepping Across the 3 Terraces
  const udc: PlaceOpts = { registerDoorway: true, registerChimney: true, padY: hMid }, udr: PlaceOpts = { registerDoorway: true, padY: hMid };
  const ldc: PlaceOpts = { registerDoorway: true, registerChimney: true, padY: hLow }, ldr: PlaceOpts = { registerDoorway: true, padY: hLow };
  const sdr: PlaceOpts = { registerDoorway: true, padY: hSouth };
  for (const [asset, ox, oz, tx, tz, sc, label, opts] of [
    ['bldg_parish_rectory', 4.6, -8.2, 4.5, -3.6, 1.20, 'Parish Rectory & Chapel House', udc],
    ['terrain_cottage', -4.2, -7.6, -4.2, -3.6, 1.32, 'Clergue Family Ostal', udc],
    ['bldg_herbalist_ostal', -10.1, -6.8, -10.0, -3.6, 1.28, 'Planissoles Herbalist Ostal', udc],
    ['bldg_upper_weaver_ostal', 10.3, -6.8, 10.2, -3.6, 1.24, "Upper Weaver's Ostal", udr],
    ['bldg_maury_shepherd_ostal', -7.6, 2.7, -7.6, 6.8, 1.30, 'Maury Shepherd Ostal', ldc],
    ['bldg_woodcutter_cottage', -14.2, 2.1, -13.6, 7.2, 1.28, 'West Lane Woodcutter Cottage', ldr],
    ['bldg_southwest_ostal', -8.2, 10.2, -8.0, 6.8, 1.25, 'South-West Ostal', ldr],
    ['bldg_west_pasture_ostal', -14.8, 10.5, -14.2, 7.0, 1.24, 'West Pasture Ostal', ldr],
    ['bldg_village_bakery', 7.0, 3.0, 7.0, 6.8, 1.26, "Village Baker's Ostal", ldc],
    ['bldg_east_lane_ostal', 14.2, 2.5, 13.6, 7.0, 1.26, 'East Lane Ostal', ldr],
    ['bldg_southeast_ostal', 8.2, 10.2, 8.0, 6.8, 1.22, 'South-East Ostal', ldr],
    ['bldg_east_pasture_ostal', 15.0, 10.4, 14.2, 7.0, 1.24, 'East Pasture Ostal', ldr],
    ['bldg_southwest_ostal', -10.0, 18.6, -10.0, 15.2, 1.25, "Grazide Lizier's Ostal", sdr],
    ['bldg_east_lane_ostal', 10.5, 18.6, 10.4, 15.2, 1.26, "Guillaume Fort's Ostal", sdr],
  ] as Array<[string, number, number, number, number, number, string, PlaceOpts]>) {
    const b = placeInst(ctx, asset, cx + ox, cz + oz, yawToward(cx + ox, cz + oz, cx + tx, cz + tz), sc, 'montaillou', label, opts);
    connectDoorToTarget(ctx, b, cx + tx, cz + tz, 5, 1.35);
  }
  // 6 additional enterable dark-slate Pyrenean stone ostals densifying Montaillou's terraced castrum silhouette (20 total enterable houses!)
  for (const [asset, ox, oz, tx, tz, sc, padY, lbl] of [
    ['kit_occitan_ostal_a', -15.9, -6.6, -12.8, -3.6, 0.96, hMid, 'Belot Family Ostal'],
    ['kit_occitan_ostal_b', 15.8, -6.6, 12.6, -3.6, 0.96, hMid, 'Rives Weaver Ostal'],
    ['kit_occitan_ostal_a', -15.4, 18.3, -13.4, 15.2, 0.95, hSouth, 'Azéma Stone Ostal'],
    ['kit_occitan_ostal_b', 15.2, 18.3, 13.2, 15.2, 0.95, hSouth, 'Pourcel Hearth Ostal'],
    ['kit_occitan_ostal_a', -3.4, 18.6, -2.8, 15.2, 0.95, hSouth, 'Fauré Shepherd Ostal'],
    ['kit_occitan_ostal_b', 4.8, 18.6, 4.6, 15.2, 0.95, hSouth, 'Marty Drover Ostal'],
  ] as Array<[string, number, number, number, number, number, number, string]>) {
    const kb = placeInst(ctx, asset, cx + ox, cz + oz, yawToward(cx + ox, cz + oz, cx + tx, cz + tz), sc, 'montaillou', lbl, { registerDoorway: true, padY, occRadius: 2.0, registerChimney: true });
    connectDoorToTarget(ctx, kb, cx + tx, cz + tz, 6, 1.35);
  }

  // 6. ZERO-GAP CLOSED LOOP #3: Downslope Chapelle Notre-Dame-de-Carnesses Slightly Further Out, Turned Facing the Southern Road Out of Town!
  const chapX = cx + 11.5, chapZ = cz + 50.0, hChap = 24.5;
  flattenRect(ctx.height, ctx.W, ctx.D, chapX - 1.2, chapZ, 15.8, 10.8, hChap, 11.5, ctx.rivers, ctx.padLock);
  gradeMontaillouGateRoads(ctx, cx, cz, hLow, hSouth, hChap, false);
  paintTileDisc(ctx, chapX, chapZ, 8.8, 0, true);
  // Chapel & churchyard lich-gate turned West (-Math.PI/2) facing straight onto the southern road leaving Montaillou!
  const chap = placeInst(ctx, 'bldg_carnesses_chapel', chapX, chapZ, -Math.PI / 2, 1.08, 'montaillou', 'Chapelle Notre-Dame-de-Carnesses', { registerDoorway: true, occRadius: 3.4, padY: hChap });
  placeClosedWallLoop(wh, {
    points: makeRingPoints(chapX, chapZ, 10.2, 8.8, 10, Math.PI * 0.9), closed: true,
    wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier',
    region: 'montaillou', padY: hChap,
    gates: [{ edge: 0, t: 0.5, asset: 'kit_churchyard_lich_gate', clearHalfW: 1.75, scale: 1.0, label: 'Carnesses Churchyard Lich-Gate', roadTile: 6 }],
  });
  connectDoorToTarget(ctx, chap, cx - 2.2, cz + 50.0, 6, 1.65);
  placeBatch(ctx, chapX, chapZ, 'montaillou', [
    ['kit_parish_stone_cross', 2.4, -4.8, 0.15, 0.56, 'Carnesses Churchyard Cross', { occRadius: 0.7, padY: hChap }],
    ['kit_parish_stone_cross', -1.2, -5.8, -0.1, 0.48, 'Occitan Memorial Cross', { occRadius: 0.65, padY: hChap }],
    ['kit_parish_stone_cross', 2.6, 4.8, -0.18, 0.54, 'Parish Burial Cross', { occRadius: 0.7, padY: hChap }],
    ['kit_parish_stone_cross', -1.4, 5.6, 0.12, 0.46, 'Churchyard Marker Cross', { occRadius: 0.65, padY: hChap }],
    ['kit_parish_stone_cross', -4.8, -4.2, 0.25, 0.50, 'Vigil Cross', { occRadius: 0.65, padY: hChap }],
    ['kit_parish_stone_cross', -4.8, 4.2, -0.22, 0.48, 'Old Parish Cross', { occRadius: 0.65, padY: hChap }],
    ['npc_villager_woman', -6.2, -2.2, 1.4, 1.0, 'Sybille Peyre (Vigil Pilgrim)', { skipOcc: true }],
  ]);
  markNoGoDisc(ctx, chapX, chapZ, 12.2, 1);
  ctx.occ.addClearBox(chapX, chapZ, 0, 10.6, 9.2, 'churchyard');
  ctx.lightAnchors.push({ hex: 0xffc864, x: chapX - 5.2, y: hChap + 2.8, z: chapZ, intensity: 14, dist: 18, flicker: true });

  // 7. Montaillou Market Plaza, Stalls, Well, Gardens, Livestock & Historical Villagers
  placeBatch(ctx, cx, cz, 'montaillou', [
    ['tree_blossoming_apple_orchard', 15.6, -2.4, 0.4, 0.88, undefined, { occRadius: 1.6 }],
    ['tree_alpine_cypress', 7.4, -9.4, 0.2, 0.92, undefined, { occRadius: 1.0 }],
    ['terrain_stone_well', 3.4, 6.6, 0.35, 1.02, 'Montaillou Village Well', { occRadius: 1.15 }],
    ['terrain_market_stall', -4.4, 6.4, Math.PI / 2, 0.96, 'Village Produce Stall', { occRadius: 1.45 }],
    ['kit_market_stall_blue', -3.5, 9.8, 0.45, 0.92, 'Montaillou Wool & Linen Stall', { occRadius: 1.35 }],
    ['kit_market_stall_green', 3.6, 9.6, -0.45, 0.92, 'Alpine Herb & Cheese Stall', { occRadius: 1.35 }],
    ['prop_street_lantern_bench', -2.6, 2.8, 0.0, 0.95, undefined, { occRadius: 0.95 }],
    ['prop_street_lantern_bench', 3.5, 11.8, -1.3, 0.95, undefined, { occRadius: 0.95 }],
    ['prop_woodpile_shed', -18.2, -2.2, 0.4, 0.96, undefined, { occRadius: 1.1 }],
    ['prop_laundry_garden_patch', -6.7, 20.0, 0.0, 0.96, undefined, { occRadius: 1.3 }],
    ['prop_laundry_garden_patch', 7.7, 20.0, 0.0, 0.96, undefined, { occRadius: 1.3 }],
    ['prop_flowerbed_shrub_planter', 2.0, -4.4, 0.0, 0.92, undefined, { occRadius: 0.9 }],
    ['prop_crates_barrels_cluster', 10.0, 0.6, -0.4, 0.94, undefined, { occRadius: 0.95 }],
    ['npc_sheep_flock', -17.0, -2.0, 0.7, 1.0, 'West Pasture Sheep Flock', { occRadius: 0.7 }],
    ['npc_sheep_flock', -15.4, -2.6, 1.3, 0.96, 'West Pasture Ewe', { occRadius: 0.7 }],
    ['npc_sheep_flock', 17.0, 0.4, -0.8, 1.0, 'East Meadow Sheep Flock', { occRadius: 0.7 }],
    ['npc_sheep_flock', 17.4, 3.2, -1.5, 0.96, 'East Meadow Ewe', { occRadius: 0.7 }],
    ['npc_sheep_flock', -18.0, 34.0, 0.5, 1.0, 'South Meadow Ewe', { skipOcc: true }],
    ['npc_sheep_flock', -14.0, 38.0, -0.4, 0.96, 'South Meadow Ram', { skipOcc: true }],
    ['npc_sheep_flock', -10.0, 42.0, 0.9, 0.98, 'Carnesses Pasture Sheep', { skipOcc: true }],
    ['npc_sheep_flock', -22.0, 39.0, 1.2, 0.96, 'Grazing Lamb', { skipOcc: true }],
    ['npc_sheep_flock', -6.0, 44.0, -0.7, 0.96, 'Meadow Wool Ewe', { skipOcc: true }],
    ['rock_sunwarmed_table_slab', -15.5, 42.5, 0.4, 1.15, undefined, { occRadius: 1.4 }],
    ['rock_ariege_karst_pavement', -11.5, 34.5, -0.5, 1.1, undefined, { occRadius: 1.4 }],
    ['rock_tilted_schist_hogback', -13.5, -21.2, 0.4, 1.35, undefined, { skipOcc: true }],
    ['rock_fractured_dolomite_block', -8.2, -14.2, -0.5, 1.28, undefined, { skipOcc: true }],
    ['rock_quartz_veined_outcrop', 8.2, -15.4, 0.8, 1.28, undefined, { skipOcc: true }],
    ['rock_jagged_slate_ridge', 12.8, -18.4, -0.3, 1.34, undefined, { skipOcc: true }],
    ['rock_layered_sandstone_bluff', -22.2, 16.8, 0.6, 1.42, undefined, { skipOcc: true }],
    ['rock_split_cleft_boulder', -16.2, 24.8, -0.4, 1.36, undefined, { skipOcc: true }],
    ['rock_overhanging_ledge_shelter', 17.2, 24.2, 0.5, 1.38, undefined, { skipOcc: true }],
    ['rock_limestone_spire_crag', 22.4, 15.8, -0.7, 1.32, undefined, { skipOcc: true }],
    ['animal_shepherd_dog', -14.8, -0.8, 0.9, 1.0, 'West Pasture Patou', { skipOcc: true }],
    ['animal_shepherd_dog', 15.0, -1.2, -0.9, 1.0, 'East Meadow Patou', { skipOcc: true }],
    ['animal_pasture_cow', -16.0, 14.0, 0.6, 1.0, 'Montaillou Meadow Cow', { skipOcc: true }],
    ['animal_pasture_cow', 18.6, 14.0, -0.7, 1.0, 'Gascon Pasture Cow', { skipOcc: true }],
    ['animal_mountain_goat', 6.4, -14.6, -0.9, 1.0, 'Château Crag Izard', { skipOcc: true }],
    ['animal_mountain_goat', -7.2, -14.8, 0.8, 1.0, 'Alpine Cliff Goat', { skipOcc: true }],
    ['animal_red_squirrel', 14.0, -4.4, 0.4, 1.0, 'Orchard Red Squirrel', { skipOcc: true }],
    ['animal_red_squirrel', -13.0, -4.4, -0.5, 1.0, 'Terrace Red Squirrel', { skipOcc: true }],
    ['animal_red_squirrel', 7.5, -6.4, 1.1, 1.0, 'Rectory Red Squirrel', { skipOcc: true }],
    ['animal_town_rat', -11.0, 12.2, 0.3, 1.0, 'Woodshed Rat', { skipOcc: true }],
    ['animal_town_rat', 9.0, 7.2, -0.8, 1.0, 'Cellar Rat', { skipOcc: true }],
  ]);
  placeInst(ctx, 'kit_cliff_crypt_grate', cryptX, cryptZ, 0.42, 1.05, 'montaillou', 'Hidden Château Crypt Cleft (Dungeon Portal)', { occRadius: 2.0 });
  placeInst(ctx, 'rock_scree_talus_pile', cryptX + 0.9, cryptZ + 1.3, 0.35, 1.08, 'montaillou', 'Collapsed Château Masonry', { skipOcc: true });
  ctx.cryptCleft = [cryptX, getH(ctx, cryptX, cryptZ) + 1.6, cryptZ];
  ctx.cryptExit = [cryptX + 2.2, cryptZ + 3.4];
  placeBatch(ctx, cx, cz, 'montaillou', [
    ['npc_village_priest', 4.8, -4.0, 0.0, 1.0, 'Father Bernard Clergue', { occRadius: 0.7 }], ['npc_villager_man', -2.4, 5.2, 0.85, 1.0, 'Pierre Maury (Shepherd)', { occRadius: 0.7 }],
    ['npc_villager_woman', -9.8, -3.6, 0.25, 1.0, 'Beatrice de Planissoles', { occRadius: 0.7 }], ['npc_villager_woman', 5.0, 6.4, -0.5, 1.0, 'Village Baker', { occRadius: 0.7 }],
    ['npc_villager_man', -11.4, 6.8, 1.1, 1.0, 'Montaillou Woodcutter', { occRadius: 0.7 }], ['npc_villager_man', -4.0, -4.2, 0.2, 1.0, 'Pons Clergue', { skipOcc: true }],
    ['npc_villager_woman', -6.0, -4.0, 0.6, 1.0, 'Mengarde Clergue', { skipOcc: true }], ['npc_villager_woman', -6.4, 5.8, 0.9, 1.0, 'Guillemette Maury', { skipOcc: true }],
    ['npc_villager_man', -17.8, 5.4, 0.7, 1.0, 'Jean Maury', { skipOcc: true }], ['npc_villager_man', 9.0, -4.0, -0.4, 1.0, 'Raymond Maury (Parish Weaver)', { skipOcc: true }],
    ['npc_villager_woman', 5.8, 7.0, -0.8, 1.0, 'Fabrisse Rives', { skipOcc: true }], ['npc_villager_woman', 12.0, -3.0, -0.6, 1.0, 'Grazide Rives', { skipOcc: true }],
    ['npc_villager_woman', 5.0, 7.0, -0.9, 1.0, 'Brune Pourcel', { skipOcc: true }], ['npc_villager_woman', -4.0, 7.2, 1.2, 1.0, 'Alazaïs Azéma', { skipOcc: true }],
    ['npc_villager_man', -3.0, 4.0, 0.3, 1.0, 'Pierre Azéma', { skipOcc: true }], ['npc_villager_man', 11.6, 11.0, -0.5, 1.0, 'Raymond Belot', { skipOcc: true }],
    ['npc_villager_woman', 11.2, 7.2, -0.9, 1.0, 'Guillemette Belot', { skipOcc: true }], ['npc_villager_man', -7.0, 14.0, 0.5, 1.0, 'Arnaud Vital (Village Cobbler)', { skipOcc: true }],
    ['npc_villager_woman', 12.2, 6.4, -1.1, 1.0, 'Alazaïs Fauré', { skipOcc: true }], ['npc_villager_man', -11.0, -11.0, 0.4, 1.0, 'Bernard Marty (Highland Drover)', { skipOcc: true }],
    ['npc_city_guard', 1.2, -20.2, 0.2, 1.0, 'Le Castellas Garrison Guard', { skipOcc: true }],
  ]);
  site.spawnX = Math.round(cx - 0.5); site.spawnZ = Math.round(cz + 4.8);
  ctx.lightAnchors.push({ hex: 0xffb454, x: cx, y: hLow + 2.8, z: cz + 6.5, intensity: 18, dist: 24, flicker: true });
  site.gates = [[cx - 24, cz + 7], [cx + 24, cz + 7], [cx - 24.0, cz + 32.0]];
  markNoGoDisc(ctx, cx, cz - 2, 22, 1); markNoGoDisc(ctx, cx, cz + 7.5, 22, 1); markNoGoDisc(ctx, cx, cz - 24, 16, 1);
  for (const [gx, gz] of site.gates) for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
    const ri = clamp(Math.round(gz + dz), 2, ctx.D - 3) * ctx.W + clamp(Math.round(gx + dx), 2, ctx.W - 3);
    if (ctx.roadNoGo[ri] < 2) ctx.roadNoGo[ri] = 0;
  }
  // Dense sunlit Pyrenean pine & golden autumn tree groves blanketing Montaillou's steep mountain flanks & lower slopes (media_1798584396571_80e2574f.jpg!)
  placeFramingGrove(ctx, 'montaillou', cx - 38, cz - 18, 4, 34, 56, 0.22);
  placeFramingGrove(ctx, 'montaillou', cx + 40, cz - 16, 4, 34, 56, 0.22);
  placeFramingGrove(ctx, 'montaillou', cx, cz - 46, 16, 56, 48, 0.14, -Math.PI, 0);
  placeFramingGrove(ctx, 'montaillou', cx - 30, cz + 30, 5, 24, 22, 0.35);
  placeFramingGrove(ctx, 'montaillou', cx + 30, cz + 36, 5, 24, 22, 0.32);
}

// Stage 4B: 11 Valfoix — Polygonal Walled Market City, River Watergates & Walled Bishop's Ward
function buildValfoixCity(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site, wh = makeWallHost(ctx);
  // Sculpt scenic forested Ariège valley foothill ridges framing Valfoix far outside the walls (open North river corridor to distant snow peaks!)
  for (const [ox, oz, rad, add] of [
    [-84, -46, 56, 18.0], [88, -44, 56, 18.0], [96, 74, 54, 16.0], [-88, 78, 54, 16.0],
  ] as Array<[number, number, number, number]>) {
    sculptPeak(ctx.height, ctx.W, ctx.D, cx + ox, cz + oz, rad, add, ctx.rivers);
  }
  const hCity = 3.6, hw = 20.0, hd = 18.0;
  flattenRect(ctx.height, ctx.W, ctx.D, cx + 6, cz, hw + 22.0, hd + 14.5, hCity, 36.0, ctx.rivers, ctx.padLock);
  for (let dz = -hd - 2; dz <= hd + 2; dz++) for (let dx = -hw - 2; dx <= hw + 22; dx++) {
    const idx = Math.round(cz + dz) * ctx.W + Math.round(cx + dx);
    if (ctx.rivers.waterDistGrid[idx] >= 1.2) ctx.padLock[idx] = 2;
  }
  // Realistic medieval town ground: lush meadow turf base, cobbled Market Square & High Streets (ZERO exterior West cobble!)
  paintTileRect(ctx, cx, cz, hw - 0.8, hd - 0.8, 0);
  paintTileRect(ctx, cx, cz, 2.2, hd + 3.0, 4);
  paintTileRect(ctx, cx + 2.2, cz, hw - 0.8, 2.0, 4);
  paintRoadDisc(ctx, cx, cz, 6.2, 4, true);
  paintTileRect(ctx, cx, cz - 10.8, hw - 2.6, 1.15, 6);
  paintTileRect(ctx, cx, cz + 10.8, hw - 2.6, 1.15, 6);
  paintTileRect(ctx, cx - 11.2, cz, 1.20, hd - 2.6, 6);
  paintTileRect(ctx, cx + 11.2, cz, 1.20, hd - 2.6, 6);
  for (const [ox, oz, r] of [[7.4, -4.4, 2.1], [-7.4, -4.2, 2.1], [-15.8, 0.4, 1.8]] as Array<[number, number, number]>) paintTileDisc(ctx, cx + ox, cz + oz, r, 5, true);
  for (let z = cz - hd - 3; z <= cz + hd + 3; z++) for (let x = cx - 2; x <= cx + 2; x++) ctx.roadMask[Math.round(z) * ctx.W + Math.round(x)] = 1;
  for (let x = cx - hw + 2; x <= cx + hw + 24; x++) for (let z = cz - 2; z <= cz + 2; z++) ctx.roadMask[Math.round(z) * ctx.W + Math.round(x)] = 1;
  // Core watertight 40×36 rampart circuit (4 conical-slate-roofed corner towers + 3 gates + catwalks)
  for (const [dx, dz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]] as Array<[number, number]>) placeInst(ctx, 'terrain_city_corner_tower', cx + dx, cz + dz, 0, 1.22, 'valfoix', 'Valfoix Corner Bastion', { occRadius: 1.95 });
  placeInst(ctx, 'terrain_city_gate', cx, cz - hd, 0, 1.18, 'valfoix', 'Valfoix North Gate', { skipOcc: true });
  for (const dx of [-17.68, -14.35, -11.02, -7.68, -4.35, 4.35, 7.68, 11.02, 14.35, 17.68]) placeInst(ctx, Math.abs(dx) === 7.68 ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk', cx + dx, cz - hd, Math.PI, 1.04, 'valfoix', undefined, { occRadius: 1.65 });
  placeInst(ctx, 'terrain_city_gate', cx, cz + hd, Math.PI, 1.18, 'valfoix', 'Valfoix South Gate', { skipOcc: true });
  for (const dx of [-17.68, -14.35, -11.02, -7.68, -4.35, 4.35, 7.68, 11.02, 14.35, 17.68]) placeInst(ctx, Math.abs(dx) === 7.68 ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk', cx + dx, cz + hd, 0, 1.04, 'valfoix', undefined, { occRadius: 1.65 });
  for (const dz of [-15.68, -11.76, -7.84, -3.92, 0, 3.92, 7.84, 11.76, 15.68]) placeInst(ctx, 'kit_city_wall_catwalk', cx - hw, cz + dz, Math.PI / 2, 1.04, 'valfoix', undefined, { occRadius: 1.65 });
  placeInst(ctx, 'terrain_city_gate', cx + hw, cz, -Math.PI / 2, 1.16, 'valfoix', 'Valfoix East Market Gate', { skipOcc: true });
  for (const dz of [-15.68, -11.89, -8.10, -4.30, 4.30, 8.10, 11.89, 15.68]) placeInst(ctx, 'kit_city_wall_catwalk', cx + hw, cz + dz, -Math.PI / 2, 1.04, 'valfoix', undefined, { occRadius: 1.65 });

  // Polygonal Eastern Bishop's Ward & Watergate Extension locked seamlessly onto NE & SE corner bastions, straddling Valfoix's live Eastern Canal (x=237)!
  const wardPts: Array<[number, number]> = [
    [cx + hw, cz - hd], [cx + hw + 14, cz - hd], [cx + hw + 22, cz - 8],
    [cx + hw + 22, cz + 8], [cx + hw + 14, cz + hd], [cx + hw, cz + hd],
  ];
  placeClosedWallLoop(wh, {
    points: wardPts, closed: false, wallAsset: 'kit_valfoix_bastion_wall', wallHalfSpan: 2.24,
    cornerAsset: 'kit_city_round_watchtower', cornerScale: 0.96, region: 'valfoix', padY: hCity,
    skipCornersAt: new Set([0, 5]),
    gates: [
      { edge: 0, t: 0.5, asset: 'kit_city_watergate_arch', clearHalfW: 3.1, scale: 1.0, label: 'Valfoix North River Watergate', roadTile: 6 },
      { edge: 2, t: 0.5, asset: 'kit_castrum_arched_gate', clearHalfW: 2.1, scale: 1.06, label: 'Valfoix Outer East Road Gate', roadTile: 4 },
      { edge: 4, t: 0.5, asset: 'kit_city_watergate_arch', clearHalfW: 3.1, scale: 1.0, label: 'Valfoix South River Watergate', roadTile: 6 },
    ],
  });
  paintTileRect(ctx, cx + hw + 10.5, cz, 9.5, hd - 1.5, 0);
  paintTileRect(ctx, cx + hw + 11.5, cz, 8.5, 2.0, 4);
  // Inner walkable stone footbridge crossing the Valfoix Eastern Canal (x = cx+hw+7 = 237, z = cz)
  const canalBx = cx + hw + 7.0, canalBz = cz, canalScale = 1.62, canalHalfLen = 2.2 * canalScale;
  // Carve crisp vertical dressed-stone canal trough so city turf & cobbles run 100% flat right up to the stone quay walls (ZERO grey slope gap!)
  for (let gz = Math.round(cz - hd - 1); gz <= Math.round(cz + hd + 1); gz++) {
    for (let gx = Math.round(canalBx - 6); gx <= Math.round(canalBx + 6); gx++) {
      const idx = gz * ctx.W + gx, dxC = Math.abs(gx - canalBx);
      if (dxC <= 2.65) {
        const wy = ctx.rivers.waterYGrid[idx];
        ctx.height[idx] = Math.min(ctx.height[idx], wy - 0.85);
        ctx.tileType[idx] = 8;
        ctx.padLock[idx] = 2;
      } else {
        ctx.height[idx] = hCity;
        ctx.padLock[idx] = 2;
        if (ctx.tileType[idx] === 8) ctx.tileType[idx] = Math.abs(gz - cz) <= 2 ? 4 : 0;
      }
    }
  }
  const canalBridge: PlannedBridge = {
    x: canalBx, z: canalBz, yaw: 0, scale: canalScale, bankY: hCity, halfLen: canalHalfLen, halfW: 1.15 * canalScale,
    endA: [canalBx - canalHalfLen, canalBz], endB: [canalBx + canalHalfLen, canalBz], riverId: 'canal',
  };
  ctx.bridges.push(canalBridge);
  placeInst(ctx, 'terrain_stone_bridge', canalBx, canalBz, 0, canalScale, 'valfoix', 'Valfoix Inner Canal Bridge', { yOverride: +(hCity - 0.252 * canalScale).toFixed(3), skipOcc: true });
  ctx.occ.addClearBox(canalBx, canalBz, 0, canalHalfLen + 2.4, canalBridge.halfW + 1.8, 'bridge');
  paintTileRect(ctx, canalBx - 4.4, cz, 2.2, 2.0, 4);
  paintTileRect(ctx, canalBx + 4.4, cz, 2.2, 2.0, 4);
  // Continuous abutting dressed-stone canal quay walls from North Watergate to South Watergate (deep -3.6m skirt seals into water!)
  for (const qz of [-15.2, -11.0, -6.8, -3.5, 3.5, 6.8, 11.0, 15.2]) {
    placeInst(ctx, 'kit_river_quay_wall', canalBx - 2.95, cz + qz, Math.PI / 2, 0.98, 'valfoix', undefined, { yOverride: hCity - 0.25, occRadius: 0.9 });
    placeInst(ctx, 'kit_river_quay_wall', canalBx + 2.95, cz + qz, -Math.PI / 2, 0.98, 'valfoix', undefined, { yOverride: hCity - 0.25, occRadius: 0.9 });
  }
  // Parish church & enclosed diocesan compound fitted strictly INSIDE the polygonal East Ward bastion walls + enterable!
  const parishCh = placeInst(ctx, 'kit_valfoix_parish_church', cx + hw + 13.8, cz - 9.8, 0, 0.92, 'valfoix', 'Valfoix Parish Church of Saint-Volusien', { registerDoorway: true, occRadius: 2.6, padY: hCity });
  placeClosedWallLoop(wh, {
    points: [[cx + hw + 10.6, cz - 13.6], [cx + hw + 16.4, cz - 13.6], [cx + hw + 17.6, cz - 4.0], [cx + hw + 10.6, cz - 4.0]],
    closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'valfoix', padY: hCity,
    gates: [{ edge: 2, t: 0.54, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.85, scale: 1.0, roadTile: 4 }],
  });
  connectDoorToTarget(ctx, parishCh, cx + hw + 13.8, cz - 1.5, 4, 1.45);
  // All 4 East Ward houses enterable & connected onto cobbled streets (tt=4) within 5.6m!
  paintTileRect(ctx, cx + hw + 12.6, cz + 4.8, 5.2, 1.4, 4);
  paintTileRect(ctx, cx + hw + 2.2, cz - 6.0, 1.4, 5.8, 6);
  paintTileRect(ctx, cx + hw + 2.2, cz + 6.0, 1.4, 5.8, 6);
  const bishHall = placeInst(ctx, 'kit_occitan_ostal_b', cx + hw + 16.0, cz + 8.6, Math.PI, 1.0, 'valfoix', "Bishop's Diocesan Hall", { registerDoorway: true, occRadius: 2.1, padY: hCity });
  connectDoorToTarget(ctx, bishHall, cx + hw + 16.0, cz + 4.8, 4, 1.35);
  const clerHouse = placeInst(ctx, 'kit_occitan_ostal_a', cx + hw + 12.3, cz + 12.4, Math.PI, 0.94, 'valfoix', 'Clerics Cloister House', { registerDoorway: true, occRadius: 1.9, padY: hCity });
  connectDoorToTarget(ctx, clerHouse, cx + hw + 12.3, cz + 5.2, 4, 1.35);
  const canalMill = placeInst(ctx, 'kit_occitan_ostal_a', cx + hw + 2.0, cz - 12.2, 0, 0.88, 'valfoix', 'Canal Millhouse', { registerDoorway: true, occRadius: 1.8, padY: hCity });
  connectDoorToTarget(ctx, canalMill, cx + hw + 2.0, cz - 6.0, 6, 1.35);
  const canalWare = placeInst(ctx, 'kit_occitan_ostal_b', cx + hw + 2.0, cz + 12.2, Math.PI, 0.88, 'valfoix', 'Canal Quay Warehouse', { registerDoorway: true, occRadius: 1.8, padY: hCity });
  connectDoorToTarget(ctx, canalWare, cx + hw + 2.0, cz + 6.0, 6, 1.35);

  const dc: PlaceOpts = { registerDoorway: true, registerChimney: true, padY: hCity }, dr: PlaceOpts = { registerDoorway: true, padY: hCity };
  placeBatch(ctx, cx, cz, 'valfoix', [
    ['prop_town_fountain_plaza', 0, 0, 0, 1.08, 'Valfoix Market Fountain', { occRadius: 1.25 }],
    ['terrain_market_stall', -4.3, -4.1, Math.atan2(4.3, 4.1), 0.96, 'Crimson Cloth Market Stall', { occRadius: 1.35 }],
    ['kit_market_stall_green', 4.7, -4.5, Math.atan2(-4.7, 4.5), 0.96, 'Green Herb & Produce Stall', { occRadius: 1.35 }],
    ['kit_market_stall_blue', 4.3, 4.1, Math.atan2(-4.3, -4.1), 0.96, 'Azure Spice & Wool Stall', { occRadius: 1.35 }],
    ['terrain_market_stall', -4.8, 1.2, Math.PI / 2, 0.92, 'Pyrenean Cheese & Grain Stall', { occRadius: 1.3 }],
    ['kit_market_stall_green', 4.8, 0.2, -Math.PI / 2, 0.92, 'Ariège Ironmonger Stall', { occRadius: 1.3 }],
    ['terrain_bounty_board', -4.6, 4.3, 2.35, 1.0, 'Valfoix Market Bounty Board', { occRadius: 0.9 }],
  ]);
  for (const [asset, ox, oz, yaw, sc, label, opts, tx, tz, tt] of [
    ['terrain_tavern_inn', -7.8, -7.2, 0, 1.24, 'The Golden Fleece Tavern', dc, -7.8, -1.8, 5],
    ['bldg_valfoix_carters_guildhall', -14.8, -7.2, 0, 1.14, "Carters' Guildhall", dr, -14.8, -1.8, 5],
    ['bldg_upper_weaver_ostal', -6.8, -13.8, Math.PI / 2, 1.24, 'North Gate Weaver Townhouse', dr, -1.8, -13.8, 6],
    ['bldg_maury_shepherd_ostal', -15.0, -13.5, Math.PI / 2, 1.30, 'West Rampart Merchant House', dr, -11.2, -13.5, 6],
    ['terrain_smithy_forge', 7.6, -7.2, 0, 1.42, "Master Guilhem's Forge & Anvil", dc, 7.6, -1.8, 5],
    ['bldg_valfoix_armorer_house', 14.8, -7.2, 0, 1.18, "Armorer's Townhouse", dr, 14.8, -1.8, 6],
    ['bldg_valfoix_counting_house', 6.8, -13.8, -Math.PI / 2, 1.18, 'Merchant Counting-House', dr, 1.8, -13.8, 6],
    ['bldg_village_bakery', 14.0, -13.8, -Math.PI / 2, 1.26, 'NE Rampart Chandler House', dr, 11.2, -13.8, 6],
    ['bldg_valfoix_apothecary', -7.6, 7.2, Math.PI, 1.18, 'Valfoix Apothecary Shop', dc, -7.6, 1.8, 6],
    ['bldg_valfoix_silk_weaver', -14.8, 7.2, Math.PI, 1.18, "Silk Weaver's House", dr, -14.8, 1.8, 6],
    ['bldg_valfoix_south_bakery', -6.8, 13.8, Math.PI / 2, 1.24, 'South Gate Bakery', dr, -1.8, 13.8, 6],
    ['bldg_southwest_ostal', -15.0, 13.8, Math.PI / 2, 1.25, 'SW Quarter Weaver Ostal', dr, -11.2, 13.8, 6],
    ['bldg_valfoix_tribunal_courthouse', 7.6, 7.2, Math.PI, 1.18, 'Valfoix Tribunal Courthouse', dr, 7.6, 1.8, 6],
    ['bldg_valfoix_chancellery', 14.8, 7.2, Math.PI, 1.20, "Magistrate's Chancellery", dr, 14.8, 1.8, 6],
    ['bldg_valfoix_watch_barracks', 6.8, 13.8, -Math.PI / 2, 1.18, 'Watch Barracks', dr, 1.8, 13.8, 6],
    ['bldg_herbalist_ostal', 14.0, 13.8, -Math.PI / 2, 1.28, "SE Rampart Scribe's House", dr, 11.2, 13.8, 6],
  ] as Array<[string, number, number, number, number, string, PlaceOpts, number, number, number]>) {
    connectDoorToTarget(ctx, placeInst(ctx, asset, cx + ox, cz + oz, yaw, sc, 'valfoix', label, opts), cx + tx, cz + tz, tt, 1.35);
  }
  placeBatch(ctx, cx, cz, 'valfoix', [
    ['prop_tavern_tables_patio', -10.8, -4.1, 0, 0.92, 'Tavern Courtyard Tables', { occRadius: 1.0 }],
    ['terrain_stone_well', -15.8, 0.4, 0.4, 0.96, 'West Quarter Well', { occRadius: 1.05 }],
    ['terrain_merchant_wagon', -17.6, -3.0, 0.12, 0.94, 'Carters Supply Wagon', { occRadius: 1.4 }],
    ['terrain_hay_cart', 9.5, -4.2, -0.2, 0.92, 'Smithy Coal Cart', { occRadius: 1.25 }],
    ['prop_street_lantern_bench', -3.2, -9.2, Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_street_lantern_bench', 3.2, -9.2, -Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_street_lantern_bench', -3.2, 9.2, Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_street_lantern_bench', 3.2, 9.2, -Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_flowerbed_shrub_planter', -4.1, -9.2, 0, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_flowerbed_shrub_planter', 4.1, 9.2, 0, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_flowerbed_shrub_planter', -4.1, 9.2, 0, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_crates_barrels_cluster', 10.6, -8.8, 0.3, 0.94, undefined, { occRadius: 0.95 }],
    ['prop_crates_barrels_cluster', -17.6, 10.0, -0.3, 0.94, undefined, { occRadius: 0.95 }],
    ['prop_laundry_garden_patch', -17.6, -9.8, 0.2, 0.9, undefined, { occRadius: 1.1 }],
    ['prop_woodpile_shed', 17.6, -10.0, -0.1, 0.92, undefined, { occRadius: 1.1 }],
  ]);
  for (const [asset, ox, oz, sc, label, tx, tz] of [
    ['bldg_east_lane_ostal', hw + 29.6, -7.2, 1.26, 'East Gate Suburb Cottage', hw + 25.0, -0.8],
    ['bldg_southeast_ostal', hw + 29.6, 7.4, 1.22, 'Quarry Road Suburb Ostal', hw + 25.0, 0.8],
    ['bldg_west_pasture_ostal', -7.2, hd + 7.2, 1.24, 'South Gate Suburb Cottage', -0.8, hd + 6.4],
  ] as Array<[string, number, number, number, string, number, number]>) {
    const flipS = oz > hd && cz + oz > ctx.D - 15, sx = cx + ox, sz = flipS ? cz - hd - 7.2 : cz + oz, ttz = flipS ? -hd - 6.4 : tz;
    if (ctx.rivers.waterDist(sx, sz) > 6.5) {
      const sub = placeInst(ctx, asset, sx, sz, yawToward(sx, sz, cx + tx, cz + ttz), sc, 'valfoix', flipS ? 'North Gate Suburb Cottage' : label, { registerDoorway: true, padY: hCity });
      connectDoorToTarget(ctx, sub, cx + tx, cz + ttz, 5, 1.35);
    }
  }
  const rampN: PlaceOpts = { yOverride: +(hCity + 2.93).toFixed(2), skipOcc: true }, rampEW: PlaceOpts = { yOverride: +(hCity + 2.93).toFixed(2), skipOcc: true };
  placeBatch(ctx, cx, cz, 'valfoix', [
    ['npc_city_guard', -12, -hd + 0.23, Math.PI, 1.0, 'NW Rampart Halberdier', rampN],
    ['npc_city_guard', 12, -hd + 0.23, Math.PI, 1.0, 'NE Rampart Halberdier', rampN],
    ['npc_city_guard', -hw - 0.22, -6, -Math.PI / 2, 1.0, 'West Rampart Sentry', rampEW],
    ['npc_city_guard', hw + 0.22, 10, Math.PI / 2, 1.0, 'East Rampart Sentry', rampEW],
    ['npc_city_guard', -2.2, -hd + 3.0, 0.3, 1.0, 'Sergeant Arnaud (North Gate)', { occRadius: 0.7 }],
    ['npc_city_guard', 2.4, 3.2, -0.4, 1.0, 'Valfoix Halberdier', { occRadius: 0.7 }],
    ['npc_city_guard', 2.2, hd - 2.8, Math.PI - 0.3, 1.0, 'South Gate Watchman', { occRadius: 0.7 }],
    ['npc_city_guard', 11.2, 11.0, -1.2, 1.0, 'Barracks Patrol Guard', { occRadius: 0.7 }],
    ['npc_merchant_peddler', 3.6, -2.4, -0.7, 1.0, 'Caravan Silk Trader', { occRadius: 0.7 }],
    ['npc_villager_woman', -3.2, -2.4, 0.8, 1.0, 'Valfoix Townswoman', { occRadius: 0.7 }],
    ['npc_villager_man', -2.8, 2.6, 2.2, 1.0, 'Market Citizen', { occRadius: 0.7 }],
    ['npc_villager_woman', -11.4, 11.0, 0.5, 1.0, 'Bakery Patron', { occRadius: 0.7 }],
    ['npc_villager_man', -3.0, -5.0, 0.7, 1.0, 'Master Arnaut the Draper', { skipOcc: true }],
    ['npc_villager_woman', 3.0, -5.0, -0.7, 1.0, 'Sibille the Herb-Wife', { skipOcc: true }],
    ['npc_villager_man', 4.0, 3.0, -2.2, 1.0, 'Raimon of Perpignan (Spice Factor)', { skipOcc: true }],
    ['npc_villager_man', 5.4, 4.0, -2.6, 1.0, 'Notary Peire de Foix', { skipOcc: true }],
    ['npc_villager_man', 1.0, -2.5, 0.2, 1.0, 'Brother Guiraut (Mendicant Friar)', { skipOcc: true }],
    ['npc_villager_woman', -14.0, 1.0, 0.9, 1.0, 'Jacotte the Laundress', { skipOcc: true }],
    ['npc_villager_man', 7.0, -4.0, 0.1, 1.0, 'Apprentice Hugo', { skipOcc: true }],
    ['npc_villager_man', -13.6, -3.4, 0.4, 1.0, 'Maître Estève (Guild Carter)', { skipOcc: true }],
    ['npc_villager_woman', -12.0, 4.0, 1.2, 1.0, 'Alix the Silk-Spinner', { skipOcc: true }],
    ['npc_villager_man', 11.2, -10.8, -0.4, 1.0, 'Pons the Chandler', { skipOcc: true }],
    ['npc_villager_woman', -3.2, 12.2, 0.8, 1.0, "Marguerite the Baker's Daughter", { skipOcc: true }],
    ['npc_villager_man', 3.2, -12.2, -0.6, 1.0, 'Clerk Bernat (Counting-House)', { skipOcc: true }],
    ['npc_villager_man', 16.0, 1.0, -1.5, 1.0, 'Old Mason Jordan', { skipOcc: true }],
    ['npc_villager_woman', -6.0, -3.0, 0.5, 1.0, 'Douce of Valfoix', { skipOcc: true }],
    ['npc_villager_man', -10.0, 12.0, 0.2, 1.0, 'Porter Guillem', { skipOcc: true }],
    ['npc_villager_woman', -3.2, -12.2, 0.6, 1.0, 'Esclarmonde (Retired Midwife)', { skipOcc: true }],
    ['npc_villager_man', 13.0, -4.0, -0.2, 1.0, "Armorer's Journeyman Marc", { skipOcc: true }],
    ['npc_villager_man', hw + 26.0, -4.0, 0.4, 1.0, 'Suburb Cottager Mateu', { skipOcc: true }],
    ['animal_shepherd_dog', -2.0, 1.0, 0.5, 1.0, 'Market Hound', { skipOcc: true }],
    ['animal_shepherd_dog', 13.0, 2.0, -0.9, 1.0, 'East Gate Dog', { skipOcc: true }],
    ['animal_town_rat', -12.0, -10.0, 0.3, 1.0, 'Alley Rat', { skipOcc: true }],
    ['animal_town_rat', 11.4, -4.6, -0.8, 1.0, 'Forge Alley Rat', { skipOcc: true }],
    ['animal_town_rat', -12.0, 9.0, 1.2, 1.0, 'Bakery Alley Rat', { skipOcc: true }],
    ['animal_town_rat', 11.4, 4.6, -1.4, 1.0, 'Courthouse Alley Rat', { skipOcc: true }],
    ['animal_red_squirrel', -11.0, -3.0, 0.4, 1.0, 'Courtyard Squirrel', { skipOcc: true }],
    ['animal_red_squirrel', hw + 27.0, 4.0, -0.7, 1.0, 'Suburb Red Squirrel', { skipOcc: true }],
    ['npc_tavern_keeper', -8.4, -4.2, 0, 1.0, 'Gaston of the Golden Fleece', { skipOcc: true }],
    ['npc_bard_troubadour', -7.0, -4.2, 0, 1.0, 'Occitan Tavern Troubadour', { skipOcc: true }],
    ['npc_blacksmith', 8.2, -4.3, 0, 1.0, 'Master Guilhem the Smith', { skipOcc: true }],
    ['npc_apothecary', -8.2, 4.3, Math.PI, 1.0, 'Valfoix Master Apothecary', { skipOcc: true }],
    ['npc_inquisitor', 8.2, 4.3, Math.PI, 1.0, 'Brother Matthieu (Inquisitor)', { skipOcc: true }],
  ]);
  addPickup(ctx, { id: 'pk_bounty_valfoix', zone: 'overworld', region: 'valfoix', kind: 'bounty', x: cx - 4.6, z: cz + 4.3, label: 'Valfoix Market Bounty Board' });
  ctx.lightAnchors.push(
    { hex: 0xffb454, x: cx, y: hCity + 3.4, z: cz, intensity: 22, dist: 28, flicker: true },
    { hex: 0xff8430, x: cx + 8.2, y: hCity + 2.4, z: cz - 7.0, intensity: 16, dist: 16, flicker: true }
  );
  site.spawnX = Math.round(cx); site.spawnZ = Math.round(cz + 3.6);
  site.gates = [[cx, cz - hd - 4], [cx + hw + 26, cz], [cx, cz + hd + 4]];
  markNoGoDisc(ctx, cx + 6, cz, Math.hypot(hw + 12, hd) + 1.5, 1);
  for (const [gx, gz] of site.gates) for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
    const ri = clamp(Math.round(gz + dz), 2, ctx.D - 3) * ctx.W + clamp(Math.round(gx + dx), 2, ctx.W - 3);
    if (ctx.roadNoGo[ri] < 2) ctx.roadNoGo[ri] = 0;
  }
  placeFramingGrove(ctx, 'valfoix', cx + 4, cz, 32, 58, 42, 0.34);
}

// Sculpt all regional mountain backdrops BEFORE routing & grading the road network so roads wind cleanly through mountain passes with zero post-road buckling!
function sculptRegionalMountainBackdrops(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const sp = (x: number, z: number, rad: number, add: number) => sculptPeak(ctx.height, ctx.W, ctx.D, x, z, rad, add, ctx.rivers);
  const wf = sites.wheat_farms; sp(wf.x + 36, wf.z - 48, 46, 16.0); sp(wf.x + 48, wf.z + 20, 42, 14.0);
  const sm = sites.silver_mines, theta = -0.35, fwdX = Math.sin(theta), fwdZ = Math.cos(theta), rightX = Math.cos(theta), rightZ = -Math.sin(theta);
  const mineX = sm.x - fwdX * 6.5, mineZ = sm.z - fwdZ * 6.5, hillCX = mineX - fwdX * 14.5, hillCZ = mineZ - fwdZ * 14.5;
  sp(hillCX, hillCZ, 40, 16.0); sp(hillCX - rightX * 24, hillCZ - rightZ * 24, 34, 12.0);
  const sw = sites.hamlet_switchback; sp(sw.x - 14, sw.z - 42, 48, 18.0); sp(sw.x + 24, sw.z - 34, 44, 18.0);
  const pr = sites.prades_village; sp(pr.x - 22, pr.z - 50, 52, 20.0); sp(pr.x + 22, pr.z - 52, 52, 18.0);
  const co = sites.comus_pastures; sp(co.x - 42, co.z - 54, 52, 16.0);
  const ca = sites.camurac_frontier;
  sp(ca.x - 2, ca.z - 38, 36, 24.0); sp(ca.x - 2, ca.z + 38, 36, 24.0); sp(ca.x + 30, ca.z - 32, 34, 20.0); sp(ca.x + 30, ca.z + 32, 34, 18.0);
  sp(656 - 48, 278 - 36, 42, 12.0); sp(656 + 52, 278 - 32, 42, 14.0); sp(652, 92, 64, 72.0);
  const mg = sites.montsegur_crag; sp(mg.x, mg.z - 4.8, 34, 16.0); sp(mg.x - 52, mg.z - 56, 48, 24.0); sp(mg.x + 52, mg.z - 54, 48, 26.0);
  const ax = sites.ax_les_thermes; sp(ax.x - 46, ax.z - 22, 44, 18.0); sp(ax.x + 48, ax.z - 26, 44, 18.0);
  const sh = sites.shepherd_passes;
  for (const [ox, oz, add] of [[-30, -8, 16], [-22, -26, 20], [0, -30, 22], [22, -26, 20], [30, -8, 16]] as Array<[number, number, number]>) sp(sh.x + ox, sh.z + oz, 32, add);
  const pc = sites.pine_crossroads; sp(pc.x + 24, pc.z - 8, 26, 12.0);
  const rs = sites.river_shrine; sp(rs.x - 24, rs.z - 32, 30, 13.0); sp(rs.x + 22, rs.z - 32, 32, 14.0);
  const sa = sites.sunken_abbey;
  for (const [ox, oz, add] of [[-32, -12, 11], [-24, -30, 14], [0, -34, 15], [24, -30, 14], [32, -12, 11]] as Array<[number, number, number]>) sp(sa.x + ox, sa.z + oz, 28, add);
  const wt = sites.watchtower_ridge; sp(wt.x, wt.z, 34, 16.0);
  // Refresh site elevations after sculpting surrounding mountain massifs
  for (const s of Object.values(sites)) s.h = getH(ctx, s.x, s.z);
}

// Stage 5: Organic Winding Contour-Following Roads, Slope-Relaxed Grades & Perpendicular Flush-Approach River Bridges
function buildRoadAndBridgeNetwork(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const sm = sites.silver_mines, mFx = Math.sin(-0.35), mFz = Math.cos(-0.35);
  markNoGoDisc(ctx, sm.x - mFx * 11.2, sm.z - mFz * 11.2, 9.2, 2);
  markNoGoDisc(ctx, sites.river_shrine.x - 6, sites.river_shrine.z - 6, 17.5, 1);
  const gPt = (id: string, gi = 0): [number, number] => sites[id].gates[gi] ?? sites[id].gates[0] ?? [sites[id].x, sites[id].z];
  const sv = ctx.rivers.nearestSample(sites.valfoix.x, sites.valfoix.z - 32, 'main').sample;
  const sideV = ((sites.valfoix.x - sv.x) * sv.nx + (sites.valfoix.z - 32 - sv.z) * sv.nz) >= 0 ? 1 : -1;
  const valWestBank: [number, number] = [clamp(Math.round(sv.x - sv.nx * sideV * 54), 24, ctx.W - 24), clamp(Math.round(Math.min(sv.z - sv.nz * sideV * 54, sites.valfoix.z - 26)), 24, ctx.D - 24)];
  const sa = ctx.rivers.nearestSample(sites.ax_les_thermes.x, sites.ax_les_thermes.z + 18, 'main').sample;
  const sideA = ((sites.ax_les_thermes.x - sa.x) * sa.nx + (sites.ax_les_thermes.z + 18 - sa.z) * sa.nz) >= 0 ? 1 : -1;
  const axWestBank: [number, number] = [clamp(Math.round(sa.x - sa.nx * sideA * 54), 24, ctx.W - 24), clamp(Math.round(sa.z - sa.nz * sideA * 54), 24, ctx.D - 24)];
  const wildEndpoints = new Set<[number, number]>([valWestBank, axWestBank]);
  const routes: Array<{ from: [number, number]; to: [number, number]; cobble: boolean }> = [
    { from: gPt('montaillou', 0), to: gPt('prades_village', 1), cobble: false },
    { from: gPt('montaillou', 2), to: gPt('hamlet_switchback', 1), cobble: false },
    { from: gPt('prades_village', 0), to: gPt('pine_crossroads', 0), cobble: false },
    { from: gPt('pine_crossroads', 0), to: gPt('wheat_farms', 0), cobble: false },
    { from: gPt('wheat_farms', 1), to: gPt('valfoix', 2), cobble: false },
    { from: gPt('montaillou', 1), to: gPt('camurac_frontier', 0), cobble: false },
    { from: gPt('prades_village', 2), to: gPt('hamlet_switchback', 0), cobble: false },
    { from: gPt('hamlet_switchback', 2), to: gPt('ax_les_thermes', 0), cobble: false },
    { from: gPt('montaillou', 0), to: gPt('comus_pastures', 1), cobble: false },
    { from: gPt('comus_pastures', 0), to: gPt('gorges_de_la_frau', 0), cobble: false },
    { from: gPt('gorges_de_la_frau', 0), to: gPt('montsegur_crag', 0), cobble: false },
    { from: gPt('montsegur_crag', 0), to: gPt('valfoix', 1), cobble: false },
    { from: gPt('comus_pastures', 2), to: gPt('shepherd_passes', 0), cobble: false },
    { from: gPt('shepherd_passes', 0), to: gPt('river_shrine', 0), cobble: false },
    { from: gPt('river_shrine', 0), to: gPt('prades_village', 1), cobble: false },
    { from: gPt('gorges_de_la_frau', 1), to: gPt('sunken_abbey', 0), cobble: false },
    { from: gPt('ax_les_thermes', 1), to: gPt('silver_mines', 0), cobble: false },
    { from: gPt('silver_mines', 0), to: gPt('watchtower_ridge', 0), cobble: false },
    { from: gPt('watchtower_ridge', 0), to: gPt('camurac_frontier', 1), cobble: false },
    { from: gPt('sunken_abbey', 0), to: gPt('camurac_frontier', 1), cobble: false },
    { from: gPt('valfoix', 0), to: valWestBank, cobble: false },
    { from: gPt('ax_les_thermes', 2), to: axWestBank, cobble: false },
  ];
  const allPolylines: Array<{ pts: Array<[number, number]>; cobble: boolean }> = [];
  for (const rt of routes) {
    const raw = routeRoadAStar(ctx.W, ctx.D, ctx.height, ctx.rivers, ctx.roadNoGo, ctx.roadMask, ctx.bridges, rt.from[0], rt.from[1], rt.to[0], rt.to[1]);
    const locked = new Set<number>([0]);
    const bridgeH = new Map<number, number>();
    const processed: Array<[number, number]> = [];
    let i = 0;
    while (i < raw.length) {
      const [px, pz] = raw[i];
      if (ctx.rivers.waterDist(px, pz) >= 0.45) { processed.push([px, pz]); i++; continue; }
      let endI = i;
      while (endI < raw.length && ctx.rivers.waterDist(raw[endI][0], raw[endI][1]) < 0.65) endI++;
      const [mx, mz] = raw[Math.floor((i + Math.min(raw.length - 1, endI)) / 2)];
      let bridge = ctx.bridges.find((b) => Math.hypot(b.x - mx, b.z - mz) < 16);
      if (!bridge) {
        let s = ctx.rivers.nearestSample(mx, mz).sample;
        if (Math.hypot(s.x - ctx.rivers.confluence[0], s.z - ctx.rivers.confluence[1]) < 15) {
          let bestS = s, bestD = 1e9;
          for (const cand of s.riverId === 'main' ? ctx.rivers.main : ctx.rivers.trib) {
            if (cand.x < 12 || cand.x > ctx.W - 12 || cand.z < 12 || cand.z > ctx.D - 12 || Math.hypot(cand.x - ctx.rivers.confluence[0], cand.z - ctx.rivers.confluence[1]) < 16) continue;
            const d = Math.hypot(cand.x - mx, cand.z - mz);
            if (d < bestD) { bestD = d; bestS = cand; }
          }
          s = bestS;
        }
        const { nx, nz } = s;
        let dNeg = s.w + 1.2, dPos = s.w + 1.2;
        while (dNeg < s.w + 7.5 && ctx.rivers.waterDist(s.x - nx * dNeg, s.z - nz * dNeg) < 1.15) dNeg += 0.4;
        while (dPos < s.w + 7.5 && ctx.rivers.waterDist(s.x + nx * dPos, s.z + nz * dPos) < 1.15) dPos += 0.4;
        const span = dNeg + dPos, midOff = (dPos - dNeg) * 0.5, bcx = s.x + nx * midOff, bcz = s.z + nz * midOff;
        const bridgeScale = clamp((span + 1.6) / 4.2, 1.65, 3.25), halfLen = 2.2 * bridgeScale, reach = Math.max(halfLen + 0.35, span * 0.5 + 0.35);
        const endA: [number, number] = [bcx - nx * reach, bcz - nz * reach], endB: [number, number] = [bcx + nx * reach, bcz + nz * reach];
        const localWy = s.y;
        const bankY = clamp(Math.max(localWy + 1.05, (getH(ctx, bcx - nx * (reach + 1.5), bcz - nz * (reach + 1.5)) + getH(ctx, bcx + nx * (reach + 1.5), bcz + nz * (reach + 1.5))) * 0.5), localWy + 1.05, localWy + 2.35);
        gradeBridgeAbutment(ctx, endA[0], endA[1], bankY, 3.0, 10.5, true);
        gradeBridgeAbutment(ctx, endB[0], endB[1], bankY, 3.0, 10.5, true);
        bridge = { x: bcx, z: bcz, yaw: Math.atan2(-nz, nx), scale: bridgeScale, bankY, halfLen, halfW: 1.15 * bridgeScale, endA, endB, riverId: s.riverId };
        ctx.bridges.push(bridge);
        placeInst(ctx, 'terrain_stone_bridge', bridge.x, bridge.z, bridge.yaw, bridge.scale, 'wild_roads', bridge.riverId === 'main' ? "L'Hers Stone Arch Bridge" : 'Tributary Stone Bridge', { yOverride: +(bankY - 0.252 * bridgeScale).toFixed(3), skipOcc: true });
        ctx.occ.addClearBox(bridge.x, bridge.z, bridge.yaw, bridge.halfLen + 4.0, bridge.halfW + 3.0, 'bridge');
        for (let k = -10; k <= 10; k++) {
          const rx = bridge.x + nx * (k / 10) * (reach + 1.8), rz = bridge.z + nz * (k / 10) * (reach + 1.8);
          if (ctx.rivers.waterDist(rx, rz) >= 0.15) paintRoadDisc(ctx, rx, rz, 1.85, rt.cobble ? 4 : 5, true);
        }
      }
      const prevPt = processed.length > 0 ? processed[processed.length - 1] : raw[Math.max(0, i - 1)];
      const dA = Math.hypot(prevPt[0] - bridge.endA[0], prevPt[1] - bridge.endA[1]), dB = Math.hypot(prevPt[0] - bridge.endB[0], prevPt[1] - bridge.endB[1]);
      const entryEnd = dA <= dB ? bridge.endA : bridge.endB, exitEnd = dA <= dB ? bridge.endB : bridge.endA;
      while (processed.length > 1 && Math.hypot(processed[processed.length - 1][0] - entryEnd[0], processed[processed.length - 1][1] - entryEnd[1]) < 14.0) processed.pop();
      const inDx = bridge.x - entryEnd[0], inDz = bridge.z - entryEnd[1], inL = Math.hypot(inDx, inDz) || 1;
      const ux = inDx / inL, uz = inDz / inL;
      // Unlocked approach ramp waypoints (12m -> 7.5m -> 3.5m); if a locked route endpoint sits within 36m & |Δh| > 7m of a bridge bank, add a lateral switchback so grade stays <= 0.25m/m!
      let replacedToEnd = false;
      const addBankSwitchback = (endPt: [number, number], dirX: number, dirZ: number, anchorPt: [number, number], before: boolean) => {
        const dA = Math.hypot(anchorPt[0] - endPt[0], anchorPt[1] - endPt[1]);
        const dH = Math.abs(getH(ctx, anchorPt[0], anchorPt[1]) - bridge!.bankY);
        const isComusSouth = Math.hypot(anchorPt[0] - sites.comus_pastures.x, anchorPt[1] - (sites.comus_pastures.z + 16.5)) < 8 && dH > 10.0;
        if (isComusSouth) {
          const loop = getComusSouthSwitchbackWaypoints(endPt, sites);
          if (before) loop.reverse();
          for (const p of loop) {
            const px = clamp(p[0], 14, ctx.W - 14), pz = clamp(p[1], 14, ctx.D - 14);
            for (let gz = Math.max(2, Math.floor(pz - 3.6)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 3.6)); gz++) {
              for (let gx = Math.max(2, Math.floor(px - 3.6)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 3.6)); gx++) {
                const ri = gz * ctx.W + gx;
                if (Math.hypot(gx - px, gz - pz) <= 3.6 && ctx.padLock[ri] === 1) ctx.padLock[ri] = 0;
              }
            }
            processed.push([px, pz]);
          }
          if (!before) { processed.push(anchorPt); replacedToEnd = true; }
          return true;
        }
        if (dA < 36 && dH > 7.0) {
          const tx = -dirZ, tz = dirX;
          const c1x = clamp(endPt[0] + dirX * 10 + tx * 16.5, 16, ctx.W - 16), c1z = clamp(endPt[1] + dirZ * 10 + tz * 16.5, 16, ctx.D - 16);
          const c2x = clamp(endPt[0] + dirX * 10 - tx * 16.5, 16, ctx.W - 16), c2z = clamp(endPt[1] + dirZ * 10 - tz * 16.5, 16, ctx.D - 16);
          const sgn = ctx.rivers.waterDist(c1x, c1z) >= ctx.rivers.waterDist(c2x, c2z) ? 1 : -1;
          const loop: Array<[number, number]> = [
            [endPt[0] + dirX * 3.5, endPt[1] + dirZ * 3.5],
            [endPt[0] + dirX * 7.0 + tx * sgn * 8.5, endPt[1] + dirZ * 7.0 + tz * sgn * 8.5],
            [endPt[0] + dirX * 10.5 + tx * sgn * 16.5, endPt[1] + dirZ * 10.5 + tz * sgn * 16.5],
            [endPt[0] + dirX * 15.0 + tx * sgn * 10.0, endPt[1] + dirZ * 15.0 + tz * sgn * 10.0],
          ];
          if (before) loop.reverse();
          for (const p of loop) {
            const px = clamp(p[0], 14, ctx.W - 14), pz = clamp(p[1], 14, ctx.D - 14);
            for (let gz = Math.max(2, Math.floor(pz - 3.2)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 3.2)); gz++) {
              for (let gx = Math.max(2, Math.floor(px - 3.2)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 3.2)); gx++) {
                const ri = gz * ctx.W + gx;
                if (Math.hypot(gx - px, gz - pz) <= 3.2 && ctx.padLock[ri] === 1) ctx.padLock[ri] = 0;
              }
            }
            processed.push([px, pz]);
          }
          return true;
        }
        return false;
      };
      if (!addBankSwitchback(entryEnd, -ux, -uz, rt.from, true)) {
        for (const distOut of [12.0, 7.5, 3.5]) processed.push([entryEnd[0] - ux * distOut, entryEnd[1] - uz * distOut]);
      }
      const pushBridgePinned = (p: [number, number]) => { const idxP = processed.length; locked.add(idxP); bridgeH.set(idxP, bridge!.bankY); processed.push(p); };
      pushBridgePinned(entryEnd); pushBridgePinned([bridge.x, bridge.z]); pushBridgePinned(exitEnd);
      if (!addBankSwitchback(exitEnd, ux, uz, rt.to, false)) {
        for (const distOut of [3.5, 7.5, 12.0]) processed.push([exitEnd[0] + ux * distOut, exitEnd[1] + uz * distOut]);
      }
      i = replacedToEnd ? raw.length : endI;
      while (i < raw.length && Math.hypot(raw[i][0] - exitEnd[0], raw[i][1] - exitEnd[1]) < 14.0) i++;
    }
    if (!wildEndpoints.has(rt.to)) locked.add(Math.max(0, processed.length - 1));
    const smoothed = smoothRoadPolyline(processed, locked, 5);
    allPolylines.push({ pts: smoothed, cobble: rt.cobble });
    ctx.roadPolylines.push({ pts: smoothed, locked: new Set(locked), bridgeH, cobble: rt.cobble });
    // Per-span feasible Lipschitz elevation solver pinned at bridge bankY: guarantees smooth walkable road cuts right down onto every bridge!
    const roadH = smoothed.map(([rx, rz], k) => bridgeH.get(k) ?? getH(ctx, rx, rz));
    solvePolylineLipschitz(smoothed, roadH, locked, 0.23);
    for (let k = 0; k < smoothed.length - 1; k++) {
      const [ax, az] = smoothed[k], [bx, bz] = smoothed[k + 1], steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, px = lerp(ax, bx, t), pz = lerp(az, bz, t), pidx = Math.round(pz) * ctx.W + Math.round(px);
        const wd = ctx.rivers.waterDist(px, pz);
        if (wd >= 0.15) paintRoadDisc(ctx, px, pz, rt.cobble ? 1.95 : 1.85, rt.cobble ? 4 : 5, true);
        if (!ctx.roadNoGo[pidx] && wd >= 0.65) gradeBridgeAbutment(ctx, px, pz, lerp(roadH[k], roadH[k + 1], t), 2.80, 9.0, false, false, true);
      }
    }
  }
  ctx.roadDist = computeDistanceField(ctx.roadMask, ctx.W, ctx.D);
  let milestoneCount = 0;
  for (const poly of allPolylines) {
    if (poly.pts.length < 22) continue;
    for (let k = 18; k < poly.pts.length - 18; k += 44) {
      const [px, pz] = poly.pts[k], [nx, nz] = poly.pts[Math.min(poly.pts.length - 1, k + 2)];
      const dx = nx - px, dz = nz - pz, l = Math.hypot(dx, dz) || 1, sx = px - (dz / l) * 3.4, sz = pz + (dx / l) * 3.4;
      if (ctx.rivers.waterDist(sx, sz) > 3.5 && ctx.roadDist[Math.round(sz) * ctx.W + Math.round(sx)] >= 2.2 && !ctx.occ.overlaps(sx, sz, 1.2)) {
        const asset = milestoneCount % 5 === 2 ? 'terrain_road_signpost' : milestoneCount % 2 === 0 ? 'prop_stone_milestone_cairn' : 'terrain_stone_shrine_wayside';
        placeInst(ctx, asset, sx, sz, yawToward(sx, sz, px, pz), 0.96, 'wild_roads', asset === 'terrain_road_signpost' ? 'Pyrenean Wayfarer Signpost' : undefined, { occRadius: 0.95 });
        milestoneCount++;
      }
    }
  }
}

// Stage 6: 12 Terraced Wheat Farms, Submerged Millrace Watermill & Enclosed Farmyard
function buildWheatFarmsAndWatermill(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site, wh = makeWallHost(ctx);
  const hBase = clamp(Math.round(site.h * 2) / 2, 3.2, 24.0), hTop = hBase + 2.8;
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz, hBase, 16.5, 22.0, ctx.rivers, ctx.padLock);
  flattenRect(ctx.height, ctx.W, ctx.D, cx + 1.0, cz + 7.4, 13.8, 7.2, hBase, 7.0, ctx.rivers, ctx.padLock);
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz - 8.5, hTop, 9.5, 6.0, ctx.rivers, ctx.padLock);
  // Shoreline-marching watermill with wheel submerged in WATER_LEVEL river + foaming stone millrace flume
  let bestMill: { x: number; z: number; yaw: number; wheelX: number; wheelZ: number; dryX: number; dryZ: number; score: number } | null = null;
  for (const maxD of [68, 120, 175]) {
    if (bestMill) break;
    for (const s of ctx.rivers.main) {
      const distToFarm = Math.hypot(s.x - cx, s.z - cz);
      if (distToFarm < 8 || distToFarm > maxD || ctx.bridges.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < 12)) continue;
      for (const side of [1, -1]) {
        const bnx = s.nx * side, bnz = s.nz * side;
        let marchD = s.w - 0.5, sx = s.x + bnx * marchD, sz = s.z + bnz * marchD;
        while (marchD < s.w + 5.0 && ctx.rivers.waterDist(sx, sz) < 0.0) { marchD += 0.2; sx = s.x + bnx * marchD; sz = s.z + bnz * marchD; }
        const mx = sx + bnx * 0.62, mz = sz + bnz * 0.62;
        if (mx < 10 || mx > ctx.W - 10 || mz < 10 || mz > ctx.D - 10 || ctx.roadDist[Math.round(mz) * ctx.W + Math.round(mx)] < 3.0 || ctx.occ.overlaps(mx, mz, 3.0)) continue;
        const yaw = Math.atan2(bnz, -bnx);
        const [wheelX, wheelZ] = localToWorld(mx, mz, yaw, 1.08 * 1.20, -0.02 * 1.20);
        const [dryX, dryZ] = localToWorld(mx, mz, yaw, -0.95, 0);
        const [doorX, doorZ] = localToWorld(mx, mz, yaw, 0, 3.0);
        const wheelWd = ctx.rivers.waterDist(wheelX, wheelZ);
        if (wheelWd > -0.18 || wheelWd < -2.2 || ctx.rivers.waterDist(dryX, dryZ) < 0.65 || ctx.rivers.waterDist(doorX, doorZ) < 0.25 || ctx.occ.overlaps(doorX, doorZ, 1.35)) continue;
        const score = distToFarm + Math.abs(wheelWd + 0.65) * 8;
        if (!bestMill || score < bestMill.score) bestMill = { x: mx, z: mz, yaw, wheelX, wheelZ, dryX, dryZ, score };
      }
    }
  }
  if (bestMill) {
    const millY = +(WATER_LEVEL + 0.10).toFixed(2), bankH = WATER_LEVEL + 0.12, cosY = Math.cos(bestMill.yaw), sinY = Math.sin(bestMill.yaw);
    for (let gz = Math.max(2, Math.floor(bestMill.z - 8.5)); gz <= Math.min(ctx.D - 3, Math.ceil(bestMill.z + 8.5)); gz++) {
      for (let gx = Math.max(2, Math.floor(bestMill.x - 8.5)); gx <= Math.min(ctx.W - 3, Math.ceil(bestMill.x + 8.5)); gx++) {
        const dx = gx - bestMill.x, dz = gz - bestMill.z, lx = dx * cosY - dz * sinY, lz = dx * sinY + dz * cosY, idx = gz * ctx.W + gx;
        if (lx >= 0.56 && lx <= 2.60 && lz >= -2.45 && lz <= 1.65) { ctx.height[idx] = Math.min(ctx.height[idx], WATER_LEVEL - 0.78); ctx.tileType[idx] = 8; ctx.padLock[idx] = 2; }
        else if (lx >= -6.8 && (lx <= 0.52 || (lx <= 1.25 && lz > 1.65)) && Math.abs(lz) <= 6.8) {
          const blend = smoothstep(2.0, 6.6, Math.hypot(Math.max(0, Math.abs(lx + 0.5) - 1.1), Math.max(0, Math.abs(lz - 0.5) - 1.6)));
          if (blend < 1) {
            ctx.height[idx] = Math.max(bankH, lerp(bankH, ctx.height[idx], blend));
            if (ctx.tileType[idx] === 8 || (blend < 0.25 && lz > 0.8 && Math.abs(lx + 0.2) < 1.8)) ctx.tileType[idx] = 5;
            if (lx >= -2.6 && lz >= -2.65 && lz <= 3.65) ctx.padLock[idx] = 2;
          }
        }
      }
    }
    const wIdx = Math.round(bestMill.wheelZ) * ctx.W + Math.round(bestMill.wheelX);
    ctx.height[wIdx] = Math.min(ctx.height[wIdx], WATER_LEVEL - 0.78); ctx.tileType[wIdx] = 8; ctx.padLock[wIdx] = 2;
    placeInst(ctx, 'terrain_watermill', bestMill.x, bestMill.z, bestMill.yaw, 1.20, 'wheat_farms', "L'Hers Countryside Watermill", { yOverride: millY, occRadius: 2.35, registerDoorway: true });
    placeInst(ctx, 'kit_stone_millrace_flume', bestMill.wheelX + Math.sin(bestMill.yaw) * 0.2, bestMill.wheelZ + Math.cos(bestMill.yaw) * 0.2, bestMill.yaw, 1.0, 'wheat_farms', 'Stone Millrace Channel', { yOverride: WATER_LEVEL - 0.04, skipOcc: true });
    const [doorX, doorZ] = localToWorld(bestMill.x, bestMill.z, bestMill.yaw, 0, 3.0);
    // Gentle 42m riverside mill lane curving cleanly SOUTH of westFieldPts (z >= cz + 16.5, preserving westFieldPts paddock gate at hBase!) down to bankH!
    const millH = bankH + 0.10;
    const millPts: Array<[number, number, number]> = [
      [cx + 6.5, cz + 14.8, hBase],
      [cx, cz + 16.8, lerp(hBase, millH, 0.22)],
      [cx - 8.5, cz + 17.4, lerp(hBase, millH, 0.50)],
      [cx - 15.2, cz + 16.4, lerp(hBase, millH, 0.78)],
      [doorX, doorZ, millH],
    ];
    for (let i = 0; i < millPts.length - 1; i++) {
      const [ax, az, ah] = millPts[i], [bx, bz, bh] = millPts[i + 1];
      for (let s = 0; s <= 24; s++) {
        const t = s / 24, lx = lerp(ax, bx, t), lz = lerp(az, bz, t), ly = lerp(ah, bh, t);
        if (ctx.rivers.waterDist(lx, lz) <= 0.65) continue;
        for (let gz = Math.max(2, Math.floor(lz - 2.8)); gz <= Math.min(ctx.D - 3, Math.ceil(lz + 2.8)); gz++) {
          for (let gx = Math.max(2, Math.floor(lx - 2.8)); gx <= Math.min(ctx.W - 3, Math.ceil(lx + 2.8)); gx++) {
            if (Math.hypot(gx - lx, gz - lz) <= 2.6 && (gz >= Math.round(cz + 14.5) || gx <= Math.round(cx - 13.0))) ctx.padLock[gz * ctx.W + gx] = 0;
          }
        }
        gradeBridgeAbutment(ctx, lx, lz, ly, 2.55, 4.8, true, true);
        paintRoadDisc(ctx, lx, lz, 1.85, 5, true);
      }
    }
    // Smooth link from central south farm lane (cx, cz + 12.5) down to the mill lane fork (cx, cz + 16.8)
    for (let s = 0; s <= 12; s++) {
      const t = s / 12, pz = lerp(cz + 12.5, cz + 16.8, t);
      gradeBridgeAbutment(ctx, cx, pz, lerp(hBase, lerp(hBase, millH, 0.22), t), 2.2, 3.6, true, true);
      paintRoadDisc(ctx, cx, pz, 1.85, 5, true);
    }
    ctx.watermillInfo = { x: +bestMill.x.toFixed(2), z: +bestMill.z.toFixed(2), yaw: +bestMill.yaw.toFixed(3), wheelX: +bestMill.wheelX.toFixed(2), wheelZ: +bestMill.wheelZ.toFixed(2), dryX: +bestMill.dryX.toFixed(2), dryZ: +bestMill.dryZ.toFixed(2) };
  }
  // Clean central south farm lane + wide unobstructed western valley lane (ZERO road cutting through upper farmstead north wall!)
  for (let z = cz - 2.0; z <= cz + 17.5; z += 1.0) paintRoadDisc(ctx, cx, z, 1.85, 5, true);
  for (let x = cx - 16.5; x <= cx + 0.5; x += 1.0) paintRoadDisc(ctx, x, cz - 1.3, 1.85, 5, true);
  // Closed dry-stone upper farmstead yard enclosing Miller's Farmhouse & Grain Barn
  placeClosedWallLoop(wh, {
    points: [[cx - 11.2, cz - 13.4], [cx + 11.4, cz - 13.4], [cx + 11.4, cz - 3.6], [cx - 11.2, cz - 3.6]],
    closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'wheat_farms', padY: hTop,
    gates: [{ edge: 2, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.9, scale: 1.0, roadTile: 5 }],
  });
  // Two clean terraced dry-stone field borders framing West & East golden wheat fields cleanly BESIDE the central farm lane (6.0m wide east-west corridor!)
  const westFieldPts: Array<[number, number]> = [[cx - 11.2, cz + 2.4], [cx - 3.4, cz + 2.4], [cx - 3.4, cz + 12.2], [cx - 11.2, cz + 12.2]];
  if (ctx.rivers.waterDist(cx - 11.2, cz + 7.3) > 3.8) {
    placeClosedWallLoop(wh, {
      points: westFieldPts, closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'wheat_farms', padY: hBase,
      gates: [{ edge: 1, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.96, roadTile: 5 }],
    });
  }
  placeClosedWallLoop(wh, {
    points: [[cx + 3.4, cz + 2.4], [cx + 13.8, cz + 2.4], [cx + 13.8, cz + 12.6], [cx + 3.4, cz + 12.6]],
    closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'wheat_farms', padY: hBase,
    gates: [{ edge: 3, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.96, roadTile: 5 }],
  });
  const tryFarmBldg = (asset: string, ox: number, oz: number, label: string, scale = 0.98, padY = hBase, required = false) => {
    const cands: Array<[number, number]> = [[ox, oz]];
    if (required) for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; cands.push([Math.cos(ang) * 8.5, Math.sin(ang) * 8.5], [Math.cos(ang) * 11.2, Math.sin(ang) * 11.2]); }
    for (const minW of required ? [9.5, 6.5] : [9.5]) for (const [dx, dz] of cands) {
      const bx = cx + dx, bz = cz + dz;
      if (bx < 8 || bx > ctx.W - 8 || bz < 8 || bz > ctx.D - 8 || ctx.rivers.waterDist(bx, bz) < minW || ctx.occ.overlaps(bx, bz, 2.5)) continue;
      connectDoorToTarget(ctx, placeInst(ctx, asset, bx, bz, yawToward(bx, bz, cx + 1.0, cz - 1.8), scale, 'wheat_farms', label, { registerDoorway: true, registerChimney: asset === 'bldg_miller_farmhouse', padY }), cx + 1.0, cz - 1.8, 5, 1.3);
      return;
    }
  };
  tryFarmBldg('bldg_miller_farmhouse', -6.0, -8.8, "Miller's Farmhouse", 1.20, hTop, true);
  tryFarmBldg('bldg_grain_barn', 6.2, -8.6, 'Grain Barn Cottage', 1.16, hTop, true);
  tryFarmBldg('bldg_tenant_farm_ostal', -12.6, -5.2, 'Tenant Farm Ostal', 1.22, hBase);
  tryFarmBldg('bldg_west_field_farmhouse', 16.8, -2.0, 'West Field Farmhouse', 1.24, hBase);
  // Dense golden wheat plots strictly inside the flat West & East enclosed crop fields (ZERO wheat on the central farm lane or cliff slope!)
  for (const [ox, oz] of [
    [-9.5, 4.5], [-7.4, 4.5], [-5.3, 4.5],
    [-9.5, 7.3], [-7.4, 7.3], [-5.3, 7.3],
    [-9.5, 10.1], [-7.4, 10.1], [-5.3, 10.1],
    [5.6, 4.5], [8.6, 4.5], [11.4, 4.5],
    [5.6, 7.5], [8.6, 7.5], [11.4, 7.5],
    [5.6, 10.5], [8.6, 10.5], [11.4, 10.5],
  ] as Array<[number, number]>) {
    const wx = cx + ox, wz = cz + oz;
    if (wx < 8 || wx > ctx.W - 8 || wz < 8 || wz > ctx.D - 8 || ctx.rivers.waterDist(wx, wz) < 3.8) continue;
    if (Math.abs(getH(ctx, wx, wz) - hBase) > 0.45) continue;
    if (ctx.occ.hitsClearBox(wx, wz, 1.4)) continue;
    paintTileDisc(ctx, wx, wz, 2.2, 3, true);
    placeInst(ctx, 'kit_wheat_field_patch', wx, wz, 0.04, 0.96, 'wheat_farms', undefined, { skipOcc: true });
  }
  // Relocate Sunken Millrace Cisterns & Granary Cellar Retaining Arch cleanly off the west dirt lane onto a level west terrace forecourt facing South onto the valley road
  const portal3X = cx - 15.0, portal3Z = cz - 6.4, p3Yaw = 0;
  flattenDisc(ctx.height, ctx.W, ctx.D, portal3X, portal3Z + 1.8, hBase, 4.0, 3.5, ctx.rivers, ctx.padLock);
  const p3 = placeSafeDry(ctx, 'kit_cliff_crypt_grate', portal3X, portal3Z, p3Yaw, 0.96, 'wheat_farms', 'Sunken Millrace Cisterns (Dungeon)', { occRadius: 2.0, minWater: 2.8 });
  if (p3) {
    placeInst(ctx, 'kit_granary_cellar_portal', p3.x, p3.z - 0.6, p3Yaw, 1.0, 'wheat_farms', 'Granary Cellar Retaining Arch', { yOverride: hBase, skipOcc: true });
    paintRoadDisc(ctx, p3.x, p3.z + 2.4, 2.5, 5, true);
    paintRoadDisc(ctx, p3.x, cz - 1.3, 2.2, 5, true);
    ctx.hearthCoords.set(3, [p3.x, p3.y + 1.8, p3.z]);
    ctx.lightAnchors.push({ hex: 0x9b6be8, x: +(p3.x).toFixed(2), y: +(p3.y + 1.15).toFixed(2), z: +(p3.z + 1.15).toFixed(2), intensity: 2.6, dist: 5.6, flicker: true });
  }
  const hearthX = p3 ? p3.x : cx - 4.5, hearthZ = p3 ? p3.z : cz + 1.2;
  for (const [asset, x, z, yaw, sc, lbl, o] of [
    ['prop_haystack_pitchfork', cx + 14.8, cz - 6.0, 0.4, 0.96, undefined, { occRadius: 1.2, minWater: 2.6, minRoad: 2.0 }],
    ['terrain_hay_cart', cx + 4.8, cz + 3.8, -0.6, 0.96, undefined, { occRadius: 1.4, minWater: 2.6, minRoad: 2.0 }],
    ['prop_livestock_chickens_pigs', cx - 3.6, cz - 5.4, 0.5, 0.95, undefined, { occRadius: 1.0, minWater: 2.6, minRoad: 2.0 }],
    ['npc_villager_woman', cx - 5.2, cz - 3.4, 0.3, 1.0, "Miller's Wife", { skipOcc: true, minWater: 2.2 }],
    ['npc_villager_man', cx + 2.4, cz - 3.8, -0.5, 1.0, 'Wheat Harvester', { occRadius: 0.7, minWater: 2.2 }],
    ['npc_villager_woman', cx + 6.0, cz - 2.6, -0.9, 1.0, 'Mengarde Buscailh (Farmhand)', { skipOcc: true, minWater: 2.2 }],
    ['npc_sheep_flock', cx + 9.6, cz - 5.6, 0.8, 1.0, 'Farmstead Pasture Sheep', { skipOcc: true, minWater: 2.6 }],
    ['npc_sheep_flock', cx + 10.0, cz - 4.8, 1.4, 0.96, 'Pasture Ewe', { skipOcc: true, minWater: 2.6 }],
    ['animal_shepherd_dog', cx + 2.4, cz - 7.6, 0.4, 1.0, 'Farmstead Patou', { skipOcc: true, minWater: 2.6 }],
    ['animal_pasture_cow', cx - 9.4, cz - 5.4, 0.5, 1.0, 'Valley Gascon Cow', { skipOcc: true, minWater: 2.6 }],
    ['animal_pasture_cow', cx - 1.6, cz - 8.4, -0.4, 1.0, 'Meadow Dairy Cow', { skipOcc: true, minWater: 2.6 }],
    ['animal_pasture_cow', cx + 9.0, cz + 7.5, -1.1, 1.0, 'South Field Cow', { skipOcc: true, minWater: 2.6 }],
    ['animal_town_rat', cx + 6.4, cz - 4.0, 0.2, 1.0, 'Grain Barn Rat', { skipOcc: true, minWater: 2.2 }],
    ['animal_town_rat', cx + 4.0, cz + 4.0, -0.6, 1.0, 'Hay Cart Rat', { skipOcc: true, minWater: 2.2 }],
    ['animal_red_squirrel', cx - 10.5, cz + 6.0, 0.8, 1.0, 'Orchard Squirrel', { skipOcc: true, minWater: 2.4 }],
    ['enemy_wild_boar', hearthX - 2.6, hearthZ + 2.6, 0.6, 1.02, 'Field-Raiding Great Boar', { occRadius: 0.9, minWater: 2.2 }],
    ['enemy_wild_boar', hearthX + 2.2, hearthZ + 3.2, -0.4, 0.96, 'Tusker Boar', { occRadius: 0.9, minWater: 2.2 }],
    ['enemy_coven_acolyte', hearthX - 1.4, hearthZ - 2.4, 0.3, 1.0, 'Blight-Sowing Acolyte', { occRadius: 0.8, minWater: 2.2 }],
    ['enemy_brigand', cx + 5.2, cz + 4.8, -0.8, 1.0, 'Mill Raider Brigand', { occRadius: 0.8, minWater: 2.2 }],
  ] as Array<[string, number, number, number, number, string?, { occRadius?: number; skipOcc?: boolean; minWater?: number }?]>) placeSafeDry(ctx, asset, x, z, yaw, sc, 'wheat_farms', lbl, o);
  addPickup(ctx, { id: 'pk_herb_lavender_2', zone: 'overworld', region: 'wheat_farms', kind: 'herb', x: cx + 8.6, z: cz + 2.2, label: 'Meadow Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });
  site.spawnX = Math.round(cx + 0.5); site.spawnZ = Math.round(cz - 1.5);
  site.gates = [[cx, cz + 17.5], [cx - 15.5, cz - 1.5]];
}

// Stage 7: 14 Old Roman Silver Mines — 3-Tiered Horseshoe Cliff Quarry, Connected Rails & Closed Palisade
function buildSilverMinesQuarry(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site, wh = makeWallHost(ctx);
  const hMine = clamp(Math.round(site.h * 2) / 2, 16.0, 56.0);
  const theta = -0.35, fwdX = Math.sin(theta), fwdZ = Math.cos(theta), rightX = Math.cos(theta), rightZ = -Math.sin(theta);
  const mineX = cx - fwdX * 6.5, mineZ = cz - fwdZ * 6.5;
  flattenDisc(ctx.height, ctx.W, ctx.D, cx + fwdX * 2.2, cz + fwdZ * 2.2, hMine, 15.5, 20.0, ctx.rivers, ctx.padLock);
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz, hMine, 11.0, 4.0, ctx.rivers, ctx.padLock);
  // Keep Silver Mines quarry road tiles strictly in front of the quarry headwall (along >= -0.4) so roads never climb the sheer 14.5m quarry cliff!
  for (let gz = Math.max(2, Math.floor(cz - 14)); gz <= Math.min(ctx.D - 3, Math.ceil(cz + 16)); gz++) {
    for (let gx = Math.max(2, Math.floor(cx - 14)); gx <= Math.min(ctx.W - 3, Math.ceil(cx + 16)); gx++) {
      const dx = gx - mineX, dz = gz - mineZ, along = dx * fwdX + dz * fwdZ;
      if (along < -0.4) continue;
      const d = Math.hypot(gx - (cx + fwdX * 1.5), gz - (cz + fwdZ * 1.5));
      if (d <= 11.8 && ctx.tileType[gz * ctx.W + gx] !== 8 && ctx.rivers.waterDistGrid[gz * ctx.W + gx] >= 0.35) {
        ctx.tileType[gz * ctx.W + gx] = d <= 7.6 ? 6 : 5;
      }
    }
  }
  // Towering horseshoe limestone mountain quarry amphitheater behind mine portal (along < -0.60)
  const hillCX = mineX - fwdX * 14.5, hillCZ = mineZ - fwdZ * 14.5;
  for (let gz = Math.max(2, Math.floor(hillCZ - 26)); gz <= Math.min(ctx.D - 3, Math.ceil(hillCZ + 26)); gz++) {
    for (let gx = Math.max(2, Math.floor(hillCX - 26)); gx <= Math.min(ctx.W - 3, Math.ceil(hillCX + 26)); gx++) {
      const dx = gx - mineX, dz = gz - mineZ, along = dx * fwdX + dz * fwdZ, across = dx * rightX + dz * rightZ, idx = gz * ctx.W + gx;
      if (along >= -0.60 || Math.abs(across) >= 22.0 || ctx.rivers.waterDist(gx, gz) <= 3.0) continue;
      if ((along < -11.5 || Math.abs(across) > 13.5) && ctx.roadDist[idx] <= 2.2) continue;
      const w = smoothstep(-0.60, -4.0, along) * (1 - smoothstep(-14.5, -24.5, along)) * (1 - smoothstep(11.5, 21.5, Math.abs(across)));
      if (w <= 0) continue;
      ctx.height[idx] = Math.max(ctx.height[idx], hMine + 14.5 * w);
      if (w > 0.14) ctx.tileType[idx] = 7;
      if (w > 0.05) { ctx.padLock[idx] = 2; ctx.roadNoGo[idx] = 2; }
    }
  }
  for (let gz = Math.max(2, Math.floor(cz - 10)); gz <= Math.min(ctx.D - 3, Math.ceil(cz + 10)); gz++) for (let gx = Math.max(2, Math.floor(cx - 10)); gx <= Math.min(ctx.W - 3, Math.ceil(cx + 10)); gx++) if ((gx - cx) ** 2 + (gz - cz) ** 2 <= 100) ctx.padLock[gz * ctx.W + gx] = 2;
  placeInst(ctx, 'terrain_mine_entrance', mineX, mineZ, theta, 1.28, 'silver_mines', 'Roman Silver Mine Portal (Dungeon)', { yOverride: hMine, occRadius: 2.3 });
  ctx.minePortal = [mineX, mineZ]; ctx.mineExit = [mineX + fwdX * 3.8 + rightX * 1.8, mineZ + fwdZ * 3.8 + rightZ * 1.8];
  // 3 adit-collar stones sealing portal back flush at hMine into the continuous sculpted quarry headwall (ZERO floating blocks!)
  placeInst(ctx, 'kit_limestone_cliff_face', mineX - rightX * 4.35 - fwdX * 1.25, mineZ - rightZ * 4.35 - fwdZ * 1.25, theta + 0.16, 1.18, 'silver_mines', undefined, { yOverride: hMine, occRadius: 2.3 });
  placeInst(ctx, 'kit_limestone_cliff_face', mineX + rightX * 4.38 - fwdX * 1.25, mineZ + rightZ * 4.38 - fwdZ * 1.25, theta - 0.18, 1.14, 'silver_mines', undefined, { yOverride: hMine, occRadius: 2.3 });
  placeInst(ctx, 'kit_limestone_cliff_face', mineX - fwdX * 2.78, mineZ - fwdZ * 2.78, theta + 0.04, 1.28, 'silver_mines', undefined, { yOverride: hMine, occRadius: 2.3 });
  placeFramingGrove(ctx, 'silver_mines', cx, cz, 24, 48, 42, 0.24);
  // Upper-tier timber ore-chute trestles & ladders connecting quarry benches (matching 14_silver_mines_angled.jpg!)
  placeInst(ctx, 'kit_mine_trestle_chute', mineX - rightX * 8.6 + fwdX * 2.6, mineZ - rightZ * 8.6 + fwdZ * 2.6, theta + 0.55, 0.96, 'silver_mines', 'West Quarry Ore Chute', { yOverride: hMine + 1.1, occRadius: 1.4 });
  placeInst(ctx, 'kit_mine_trestle_chute', mineX + rightX * 8.6 + fwdX * 2.8, mineZ + rightZ * 8.6 + fwdZ * 2.8, theta - 0.55, 0.96, 'silver_mines', 'East Quarry Ore Chute', { yOverride: hMine + 1.1, occRadius: 1.4 });
  placeInst(ctx, 'kit_wooden_cliff_ladder', mineX + rightX * 8.8 + fwdX * 5.6, mineZ + rightZ * 8.8 + fwdZ * 5.6, theta - 0.9, 1.0, 'silver_mines', undefined, { yOverride: hMine, skipOcc: true });
  // Exact port-snapped rail chain: Portal -> Track 1 -> Y-Switch -> Straight Spur (Winch) & Diagonal Spur (Chute)
  const port0X = mineX + fwdX * 1.32, port0Z = mineZ + fwdZ * 1.32, t1X = port0X + fwdX * 1.46, t1Z = port0Z + fwdZ * 1.46, port1X = port0X + fwdX * 2.92, port1Z = port0Z + fwdZ * 2.92;
  placeInst(ctx, 'prop_mine_rail_track', t1X, t1Z, theta, 1.0, 'silver_mines', 'Mine Main Rail #1', { yOverride: hMine, skipOcc: true });
  ctx.mineRailPorts.push({ from: [port0X, port0Z], to: [port1X, port1Z], piece: 'track_1' });
  const swYaw = theta - Math.PI / 2, swCos = Math.cos(swYaw), swSin = Math.sin(swYaw);
  const swX = port1X - (-2.062 * swCos + 1.180 * swSin), swZ = port1Z - (2.062 * swSin + 1.180 * swCos);
  placeInst(ctx, 'dng_mine_rail_curve_switch', swX, swZ, swYaw, 1.0, 'silver_mines', 'Mine Rail Switch Junction', { yOverride: hMine, skipOcc: true });
  const [p2AX, p2AZ] = localToWorld(swX, swZ, swYaw, 2.062, 1.180);
  const t2aX = p2AX + fwdX * 1.46, t2aZ = p2AZ + fwdZ * 1.46, p3AX = p2AX + fwdX * 2.92, p3AZ = p2AZ + fwdZ * 2.92;
  ctx.mineRailPorts.push({ from: [port1X, port1Z], to: [p2AX, p2AZ], piece: 'switch_straight' }, { from: [p2AX, p2AZ], to: [p3AX, p3AZ], piece: 'track_2a' });
  placeInst(ctx, 'prop_mine_rail_track', t2aX, t2aZ, theta, 1.0, 'silver_mines', 'Mine Winch Spur Rail', { yOverride: hMine, skipOcc: true });
  placeInst(ctx, 'terrain_mine_cart_crystals', p3AX, p3AZ, theta - Math.PI / 2, 0.94, 'silver_mines', 'Silver Ore Mine Cart', { yOverride: hMine + 0.14, occRadius: 1.25 });
  placeInst(ctx, 'kit_quarry_winch_crane', p3AX - rightX * 4.4 + fwdX * 0.2, p3AZ - rightZ * 4.4 + fwdZ * 0.2, theta + Math.PI / 2, 1.0, 'silver_mines', 'Roman Quarry Winch Crane', { yOverride: hMine, occRadius: 1.9 });
  const [p2BX, p2BZ] = localToWorld(swX, swZ, swYaw, 2.030, -1.414);
  const diagX = 0.686 * swCos - 0.728 * swSin, diagZ = -0.686 * swSin - 0.728 * swCos, dLen = Math.hypot(diagX, diagZ) || 1;
  const dfx = diagX / dLen, dfz = diagZ / dLen, spurYaw = Math.atan2(dfx, dfz);
  const t2bX = p2BX + dfx * 1.46, t2bZ = p2BZ + dfz * 1.46, p3BX = p2BX + dfx * 2.92, p3BZ = p2BZ + dfz * 2.92;
  ctx.mineRailPorts.push({ from: [port1X, port1Z], to: [p2BX, p2BZ], piece: 'switch_diag' }, { from: [p2BX, p2BZ], to: [p3BX, p3BZ], piece: 'track_2b' });
  placeInst(ctx, 'prop_mine_rail_track', t2bX, t2bZ, spurYaw, 1.0, 'silver_mines', 'Mine Chute Spur Rail', { yOverride: hMine, skipOcc: true });
  placeInst(ctx, 'terrain_mine_cart_crystals', t2bX, t2bZ, spurYaw - Math.PI / 2, 0.94, 'silver_mines', 'Loaded Silver Ore Cart', { yOverride: hMine + 0.14, occRadius: 1.25 });
  placeInst(ctx, 'kit_mine_scaffolding_chute', p3BX + dfx * 2.1, p3BZ + dfz * 2.1, spurYaw + Math.PI, 1.0, 'silver_mines', 'Silver Ore Loading Chute', { yOverride: hMine, occRadius: 2.3 });
  // Closed cliff-to-cliff stone-base + pointed-timber palisade wall enclosing the smelting forecourt + blazing silver bloomery kiln!
  const palPts: Array<[number, number]> = [
    [mineX - rightX * 11.5 + fwdX * 8.5, mineZ - rightZ * 11.5 + fwdZ * 8.5],
    [mineX - rightX * 9.8 + fwdX * 18.2, mineZ - rightZ * 9.8 + fwdZ * 18.2],
    [mineX + rightX * 9.8 + fwdX * 18.2, mineZ + rightZ * 9.8 + fwdZ * 18.2],
    [mineX + rightX * 11.5 + fwdX * 8.5, mineZ + rightZ * 11.5 + fwdZ * 8.5],
  ];
  placeClosedWallLoop(wh, {
    points: palPts, closed: false, wallAsset: 'kit_palisade_stone_wall_seg', wallHalfSpan: 2.15, cornerAsset: 'kit_palisade_corner',
    cornerScale: 0.96, region: 'silver_mines', padY: hMine,
    gates: [{ edge: 1, t: 0.5, asset: 'kit_palisade_wall_gate', clearHalfW: 2.0, scale: 1.08, label: 'Roman Quarry Palisade Gate', roadTile: 5 }],
  });
  placeInst(ctx, 'kit_smelting_furnace_kiln', cx + rightX * 5.8 + fwdX * 7.8, cz + rightZ * 5.8 + fwdZ * 7.8, theta - 0.6, 1.04, 'silver_mines', 'Roman Silver Smelting Kiln', { padY: hMine, occRadius: 1.6, registerChimney: true });
  // Enterable Roman Quarry Assay Hut inside western palisade forecourt (always placed for book_06_roman_quarry_tablet)
  const assayCands: Array<[number, number]> = [
    [cx - rightX * 4.4 + fwdX * 9.8, cz - rightZ * 4.4 + fwdZ * 9.8],
    [cx - rightX * 5.2 + fwdX * 8.8, cz - rightZ * 5.2 + fwdZ * 8.8],
    [cx + rightX * 6.4 + fwdX * 3.2, cz + rightZ * 6.4 + fwdZ * 3.2],
  ];
  let placedAssay = false;
  for (const [ax, az] of assayCands) {
    if (ax < 8 || ax > ctx.W - 8 || az < 8 || az > ctx.D - 8 || ctx.rivers.waterDist(ax, az) < 4.5 || ctx.occ.overlaps(ax, az, 1.9)) continue;
    const ayaw = yawToward(ax, az, cx + fwdX * 5.2, cz + fwdZ * 5.2);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_tollkeeper_cottage', ax, az, ayaw, 1.22, 'silver_mines', 'Roman Quarry Assay Hut', { registerDoorway: true, occRadius: 2.2, padY: hMine }), cx + fwdX * 5.2, cz + fwdZ * 5.2, 5, 1.35);
    placedAssay = true; break;
  }
  if (!placedAssay) {
    const [ax, az] = assayCands[0], ayaw = yawToward(ax, az, cx + fwdX * 5.2, cz + fwdZ * 5.2);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_tollkeeper_cottage', ax, az, ayaw, 1.22, 'silver_mines', 'Roman Quarry Assay Hut', { registerDoorway: true, occRadius: 2.2, padY: hMine }), cx + fwdX * 5.2, cz + fwdZ * 5.2, 5, 1.35);
  }
  ctx.occ.addClearBox(cx, cz, theta, 8.5, 8.5, 'mine_yard');
  const h5X = cx - rightX * 6.4 + fwdX * 5.2, h5Z = cz - rightZ * 6.4 + fwdZ * 5.2;
  ctx.hearthCoords.set(5, [mineX, hMine + 1.8, mineZ]);
  ctx.lightAnchors.push({ hex: 0x38bdf8, x: +(mineX + fwdX * 2.0).toFixed(2), y: +(hMine + 2.2).toFixed(2), z: +(mineZ + fwdZ * 2.0).toFixed(2), intensity: 11, dist: 12, flicker: false });
  for (const [a, x, z, yw, sc, lb, op] of [
    ['prop_mine_ore_vein', cx + rightX * 6.8 + fwdX * 4.5, cz + rightZ * 6.8 + fwdZ * 4.5, -0.5, 1.05, undefined, { occRadius: 1.3 }],
    ['prop_crates_barrels_cluster', p3AX - rightX * 4.2, p3AZ - rightZ * 4.2, 0.3, 1.0, undefined, { occRadius: 1.0 }],
    ['enemy_skeletal_miner', cx - rightX * 2.6 + fwdX * 4.8, cz - rightZ * 2.6 + fwdZ * 4.8, 0.4, 1.0, 'Risen Roman Miner', { occRadius: 0.8 }],
    ['enemy_skeletal_miner', cx + rightX * 3.8 + fwdX * 4.6, cz + rightZ * 3.8 + fwdZ * 4.6, -0.6, 1.0, 'Skeletal Pickman', { occRadius: 0.8 }],
    ['enemy_coven_acolyte', h5X + 2.2, h5Z - 1.6, 0.8, 1.0, 'Mine Overseer Acolyte', { occRadius: 0.8 }],
    ['enemy_plague_rat', h5X - 2.4, h5Z - 2.0, 0.5, 1.0, 'Blighted Quarry Rat', { skipOcc: true }],
    ['enemy_giant_spider', mineX + rightX * 3.8 + fwdX * 2.2, mineZ + rightZ * 3.8 + fwdZ * 2.2, -0.4, 1.0, 'Quarry Web-Spinner', { skipOcc: true }],
    ['animal_mountain_goat', cx + rightX * 7.2 - fwdX * 1.6, cz + rightZ * 7.2 - fwdZ * 1.6, -0.7, 1.0, 'Quarry Ridge Goat', { skipOcc: true }],
    ['animal_town_rat', p3AX - rightX * 3.2, p3AZ - rightZ * 3.2, 0.4, 1.0, 'Mine Yard Rat', { skipOcc: true }],
  ] as BatchRow[]) placeInst(ctx, a, x, z, yw, sc, 'silver_mines', lb, op);
  addPickup(ctx, { id: 'pk_ore_surface', zone: 'overworld', region: 'silver_mines', kind: 'ore', x: cx + rightX * 5.2 + fwdX * 5.4, z: cz + rightZ * 5.2 + fwdZ * 5.4, label: 'Roman Silver Ore Vein', itemId: 'mat_roman_silver_ore', qty: 2 });
  site.spawnX = Math.round(cx + fwdX * 11.2); site.spawnZ = Math.round(cz + fwdZ * 11.2);
  site.gates = [[cx + fwdX * 15.5, cz + fwdZ * 15.5]];
}

// Stage 8: Remaining 12 Concept-Faithful Pyrenean Settlements, Gorges, Citadels & Hearth Sites
function buildRemainingPois(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const dr: PlaceOpts = { registerDoorway: true }, wh = makeWallHost(ctx);

  // 08. Switchback Shepherd Hamlet — 3-Tier S-Curve Highway, 4 Walled Cottages & Upper 1244 Border Ruin
  {
    const s = sites.hamlet_switchback, hS = clamp(Math.round(s.h * 2) / 2, 11.0, 48.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hS, 12.5, 18.0, ctx.rivers, ctx.padLock);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x + 12.5, s.z - 10.8, hS + 4.8, 7.6, 5.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 6.2, 5, true);
    // 4 enterable shepherd cottages arranged along the S-curve road, each with a back/side dry-stone yard (doors open cleanly to the central road!)
    const cottages: Array<[string, number, number, number, string]> = [
      ['bldg_switchback_ostal', -7.8, -5.8, 1.20, 'Switchback Shepherd Ostal'],
      ['bldg_tollkeeper_cottage', 7.6, 4.4, 1.22, "Toll-Keeper's Cottage"],
      ['kit_occitan_ostal_a', -8.0, 6.0, 0.96, 'Lower Switchback Cottage'],
      ['kit_alpine_buron_hut', 2.0, -9.2, 1.14, 'Upper Hairpin Borde'],
    ];
    for (const [asset, ox, oz, sc, lbl] of cottages) {
      const bx = s.x + ox, bz = s.z + oz, b = placeInst(ctx, asset, bx, bz, yawToward(bx, bz, s.x, s.z), sc, 'hamlet_switchback', lbl, { registerDoorway: true, padY: hS });
      connectDoorToTarget(ctx, b, s.x, s.z, 5, 1.4);
    }
    // Tidy dry-stone grazing paddock tucked neatly on the western meadow outside the cottages (ZERO road/doorway collision!)
    placeClosedWallLoop(wh, {
      points: [[s.x - 16.4, s.z - 4.8], [s.x - 11.4, s.z - 4.8], [s.x - 11.4, s.z + 4.8], [s.x - 16.4, s.z + 4.8]],
      closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'hamlet_switchback', padY: hS,
      gates: [{ edge: 1, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.92, roadTile: 5 }],
    });
    // Upper NE 1244 Border Keep Ruin crowning sculpted crag promontory + backing mountain ridge (08_switchback_angled.jpg)
    paintTileDisc(ctx, s.x + 12.5, s.z - 10.5, 9.5, 7, true);
    placeFramingGrove(ctx, 'hamlet_switchback', s.x, s.z, 18, 42, 38, 0.28);
    placeInst(ctx, 'kit_border_watch_ruin', s.x + 12.5, s.z - 11.4, 0.4, 1.08, 'hamlet_switchback', '1244 Border Watch-Keep Ruin', { yOverride: hS + 4.8, padY: hS + 4.8, occRadius: 2.3 });
    placeBatch(ctx, s.x, s.z, 'hamlet_switchback', [
      ['terrain_stone_shrine_wayside', 1.2, 5.4, 0.2, 1.0, 'Switchback Wayside Shrine', { occRadius: 0.9 }],
      ['npc_merchant_peddler', -1.4, 2.2, 0.4, 1.0, 'Traveling Mountain Peddler', { occRadius: 0.7 }],
      ['npc_villager_man', 3.4, 2.8, -0.9, 1.0, 'Toll-Keeper Raimon', { skipOcc: true }],
      ['npc_sheep_flock', -10.0, 2.0, -0.6, 1.0, 'Hillside Grazing Ewes', { skipOcc: true }],
      ['npc_sheep_flock', -9.2, 0.2, 0.3, 0.96, 'Switchback Ewe', { skipOcc: true }],
      ['animal_shepherd_dog', 4.6, -2.6, -0.4, 1.0, 'Switchback Patou', { skipOcc: true }],
      ['animal_mountain_goat', 10.5, -4.5, 0.7, 1.0, 'Pass Crag Goat', { skipOcc: true }],
      ['prop_campfire_traveler', -2.6, 2.8, 0.2, 0.95, undefined, { occRadius: 0.9 }],
      ['terrain_road_signpost', 2.4, -2.8, 0.3, 1.0, 'Switchback Valley Signpost', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_herb_ironroot_1', zone: 'overworld', region: 'hamlet_switchback', kind: 'herb', x: s.x + 4.4, z: s.z - 3.2, label: 'Alpine Ironroot Cluster', itemId: 'mat_ironroot', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 0.5);
    s.gates = [[s.x - 1.5, s.z - 14.0], [s.x + 12.5, s.z + 1.5], [s.x - 1.0, s.z + 13.5]];
  }

  // 02. Prades d'Aillou — Rebuilt from Imagined Concept Art (`imagined_prades_village_concept.jpg`)!
  // Organic S-curving E-W High Street, Southern Lane, Cobbled Triangular Village Green, 9 Enterable Street-Facing Ostals,
  // Sunlit Southern Wool-Dyeing Courtyard & Two Enclosed Sheep/Garden Paddocks Tucked Cleanly BEHIND the Houses (ZERO roads through paddocks!)
  {
    const s = sites.prades_village, hP = clamp(Math.round(s.h * 2) / 2, 15.0, 52.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hP, 23.0, 22.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 21.0, 0, true);
    // S-curving E-W High Street from SW (-21, +5.5) through central green (+1, +1.5) to NE (+22, -5.5)
    const highSt: Array<[number, number]> = [
      [s.x - 21.0, s.z + 5.5], [s.x - 12.0, s.z + 3.2], [s.x - 4.0, s.z + 1.8],
      [s.x + 2.5, s.z + 1.2], [s.x + 11.0, s.z - 1.6], [s.x + 22.0, s.z - 5.5],
    ];
    for (let i = 0; i < highSt.length - 1; i++) {
      for (let k = 0; k <= 14; k++) paintRoadDisc(ctx, lerp(highSt[i][0], highSt[i + 1][0], k / 14), lerp(highSt[i][1], highSt[i + 1][1], k / 14), 1.9, 5, true);
    }
    // Southern country lane branching SSE from central junction (s.x + 2.0, s.z + 1.5) -> (s.x + 3.5, s.z + 19.0)
    for (let k = 0; k <= 18; k++) paintRoadDisc(ctx, lerp(s.x + 2.0, s.x + 3.5, k / 18), lerp(s.z + 1.5, s.z + 19.0, k / 18), 1.75, 5, true);
    // Cobbled triangular Village Green north of the central junction + cobbled southern Artisan Wool-Dyeing Courtyard!
    paintRoadDisc(ctx, s.x + 1.8, s.z - 2.6, 4.8, 4, true);
    paintRoadDisc(ctx, s.x + 5.2, s.z - 4.2, 3.2, 4, true);
    paintTileRect(ctx, s.x - 6.2, s.z + 11.4, 4.8, 3.6, 6);
    // 9 Enterable Street-Facing Pyrenean Weaver Ostals & Shepherd Buron (matching imagined_prades_village_concept.jpg!)
    const pradesHouses: Array<[string, number, number, number, number, number, string, boolean]> = [
      // North row facing SE/South onto the High Street & Village Green
      ['bldg_upper_weaver_ostal', -15.2, -0.8, -13.0, 3.4, 1.24, "Prades Tavernier's Weaver Ostal", true],
      ['kit_occitan_ostal_b', -8.6, -3.4, -7.2, 2.2, 1.02, 'Tavernier Loom Ostal', true],
      ['bldg_maury_shepherd_ostal', -0.8, -9.6, 0.2, -3.2, 1.30, 'Maury Kin Transhumance Ostal', true],
      ['kit_occitan_ostal_b', 10.8, -8.6, 8.8, -2.6, 1.04, 'Belot Wool-Merchant Ostal', true],
      // South row facing NW/North onto the High Street & South Lane
      ['kit_occitan_ostal_a', -11.4, 9.2, -12.6, 3.4, 0.96, "Dyer's Stone Cottage", true],
      ['kit_occitan_ostal_a', -3.6, 6.2, -2.6, 1.6, 1.00, 'Prades Dye-Master Ostal', true],
      ['kit_occitan_ostal_a', 7.4, 4.4, 5.2, 0.2, 0.98, 'Rives Spinner Ostal', true],
      ['kit_occitan_ostal_b', 14.0, 1.2, 12.0, -2.2, 0.98, 'Benet Weaver Ostal', true],
      ['kit_alpine_buron_hut', 19.8, -1.2, 17.0, -3.8, 1.14, 'Prades Shepherd Buron', false],
    ];
    for (const [asset, ox, oz, tx, tz, sc, lbl, chim] of pradesHouses) {
      const b = placeInst(ctx, asset, s.x + ox, s.z + oz, yawToward(s.x + ox, s.z + oz, s.x + tx, s.z + tz), sc, 'prades_village', lbl, { registerDoorway: true, registerChimney: chim, padY: hP });
      connectDoorToTarget(ctx, b, s.x + tx, s.z + tz, 5, 1.45);
    }
    placeFramingGrove(ctx, 'prades_village', s.x, s.z, 25, 48, 44, 0.28);
    // NW Closed Dry-Stone Sheep Paddock tucked BEHIND the NW houses (ZERO road cutting through!)
    placeClosedWallLoop(wh, {
      points: [[s.x - 18.2, s.z - 15.6], [s.x - 6.8, s.z - 15.6], [s.x - 6.8, s.z - 7.8], [s.x - 18.2, s.z - 7.8]],
      closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'prades_village', padY: hP,
      gates: [{ edge: 1, t: 0.65, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.94, roadTile: 5 }],
    });
    // SE Closed Dry-Stone Kitchen Garden & Sheep Paddock tucked BEHIND the SE houses (gate opens West onto South Lane!)
    placeClosedWallLoop(wh, {
      points: [[s.x + 7.2, s.z + 8.6], [s.x + 17.8, s.z + 8.6], [s.x + 17.8, s.z + 16.2], [s.x + 7.2, s.z + 16.2]],
      closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'prades_village', padY: hP,
      gates: [{ edge: 3, t: 0.50, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.94, roadTile: 5 }],
    });
    // Low L-shaped dry-stone wall framing the south & east border of the cobbled Wool-Dyeing Courtyard
    placeClosedWallLoop(wh, {
      points: [[s.x - 11.4, s.z + 15.4], [s.x - 0.8, s.z + 15.4], [s.x - 0.8, s.z + 9.4]],
      closed: false, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'prades_village', padY: hP,
    });
    placeBatch(ctx, s.x, s.z, 'prades_village', [
      // Village Green landmarks (stone well, Occitan parish stone cross & wooden benches)
      ['terrain_stone_well', 0.2, -2.6, 0.2, 0.98, 'Prades Village Well', { occRadius: 1.05 }],
      ['kit_parish_stone_cross', 4.6, -4.4, -0.15, 1.0, 'Prades Parish Stone Cross', { occRadius: 1.0 }],
      ['prop_street_lantern_bench', -2.6, -2.4, 0.75, 0.94, undefined, { occRadius: 0.9 }],
      ['terrain_road_signpost', 3.4, 3.2, -0.4, 1.0, "Prades d'Aillou Signpost", { occRadius: 0.8 }],
      // Sunlit Southern Artisan Wool-Dyeing Yard (4 stone dye vats, drying racks, cart & woodpile)
      ['kit_wool_dye_vats', -6.2, 11.4, 0.2, 1.04, 'Prades Wool-Dyeing Vats', { occRadius: 1.45 }],
      ['kit_wool_drying_rack', -9.4, 13.0, 0.45, 1.0, 'Dyed Wool Drying Rack', { occRadius: 1.2 }],
      ['kit_wool_drying_rack', -3.4, 13.4, -0.35, 0.98, 'Woad & Madder Drying Rack', { occRadius: 1.2 }],
      ['terrain_hay_cart', -13.2, 12.4, -0.5, 0.88, 'Wool Dyer Cart', { occRadius: 1.15 }],
      ['prop_woodpile_shed', -1.2, 9.2, 0.0, 0.88, undefined, { occRadius: 1.0 }],
      // NW sheep paddock haystack & SE kitchen garden patches
      ['prop_haystack_pitchfork', -9.2, -13.4, 0.3, 1.0, undefined, { occRadius: 1.2 }],
      ['prop_laundry_garden_patch', 10.4, 12.6, 0, 1.0, undefined, { occRadius: 1.2 }],
      ['prop_laundry_garden_patch', 14.6, 12.6, 0, 1.0, undefined, { occRadius: 1.2 }],
      // Historical villagers, weavers & sheep flocks
      ['npc_villager_man', -1.4, -4.4, 0.5, 1.0, 'Guillaume Maury (Shepherd Kin)', { skipOcc: true }],
      ['npc_villager_woman', 2.8, -2.4, -0.6, 1.0, 'Raymonde Tavernier', { skipOcc: true }],
      ['npc_villager_woman', -4.2, 11.6, 0.6, 1.0, 'Prades Wool-Dyer', { skipOcc: true }],
      ['npc_sheep_flock', -14.8, -11.8, -0.5, 1.0, 'Prades Plateau Flock', { skipOcc: true }],
      ['npc_sheep_flock', -12.0, -10.6, 0.6, 0.96, 'Prades Ewe', { skipOcc: true }],
      ['npc_sheep_flock', 14.6, 10.4, -0.8, 0.96, 'Garden Paddock Ewe', { skipOcc: true }],
      ['animal_shepherd_dog', -10.6, -10.4, -0.8, 1.0, 'Prades Sheepdog', { skipOcc: true }],
    ]);
    addPickup(ctx, { id: 'pk_fleece_prades', zone: 'overworld', region: 'prades_village', kind: 'fleece', x: s.x + 5.8, z: s.z - 2.4, label: 'Sheared Pyrenean Fleece Bundle', itemId: 'mat_pyrenean_fleece', qty: 2 });
    addPickup(ctx, { id: 'pk_rue_prades', zone: 'overworld', region: 'prades_village', kind: 'herb', x: s.x - 14.0, z: s.z + 6.4, label: 'Wild Mountain Rue', itemId: 'mat_mountain_rue', qty: 2 });
    s.spawnX = Math.round(s.x + 1.0); s.spawnZ = Math.round(s.z + 1.0);
    s.gates = [[s.x - 21.0, s.z + 5.5], [s.x + 22.0, s.z - 5.5], [s.x + 3.5, s.z + 19.0]];
  }

  // 03. Comus Gorge-Rim Plateau Hamlet — 6 Enterable Street-Facing Ostals, Enterable Twin-Bell Chapel, Closed Sheepfolds & Precipice Cairn
  {
    const s = sites.comus_pastures, hC = clamp(Math.round(s.h * 2) / 2, 22.0, 58.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hC, 18.5, 26.0, ctx.rivers, ctx.padLock);
    flattenRect(ctx.height, ctx.W, ctx.D, s.x + 11.0, s.z, 8.0, 18.0, hC, 4.5, ctx.rivers, ctx.padLock);
    // Smooth NE road-fork shoulder so no sharp cliff spur pokes into the North exit toward Gorges de la Frau (keeping the eastern canyon rim intact at x >= s.x+16)
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x + 5.5, s.z - 18.5, hC - 0.3, 6.0, 8.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 8.2, 1, true);
    for (let z = s.z - 17; z <= s.z + 17; z += 1.2) paintRoadDisc(ctx, s.x + Math.sin((z - s.z) * 0.18) * 1.2, z, 1.65, 5, true);
    const laneXAt = (oz: number) => Math.sin(oz * 0.18) * 1.2;
    // Continuous West lane connecting Comus's central street cleanly to the West gate (Shepherd Passes road) and smooth NW apron at the North gate
    for (let ox = -12.5; ox <= laneXAt(-8.2); ox += 1.0) paintRoadDisc(ctx, s.x + ox, s.z - 8.2, 1.8, 5, true);
    for (let ox = -8.5; ox <= 0.5; ox += 1.0) paintRoadDisc(ctx, s.x + ox, s.z - 16.5, 1.75, 5, true);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_cheesemaker_bothy', s.x - 6.6, s.z - 4.6, yawToward(s.x - 6.6, s.z - 4.6, s.x + laneXAt(-4.6), s.z - 4.6), 1.28, 'comus_pastures', 'Comus High-Meadow Borde', { registerDoorway: true, registerChimney: true, padY: hC }), s.x + laneXAt(-4.6), s.z - 4.6, 5, 1.4);
    const comChap = placeInst(ctx, 'kit_comus_bell_chapel', s.x + 6.6, s.z - 1.2, -Math.PI / 2, 1.02, 'comus_pastures', 'Comus Plateau Chapel', { registerDoorway: true, padY: hC, occRadius: 2.6 });
    connectDoorToTarget(ctx, comChap, s.x + laneXAt(-1.2), s.z - 1.2, 5, 1.45);
    for (const [asset, ox, oz, sc, lbl] of [
      ['kit_occitan_ostal_a', -6.8, 3.6, 0.96, 'Comus West Stone Ostal'],
      ['kit_occitan_ostal_a', -6.4, 10.2, 0.96, 'South Ridge Shepherd Ostal'],
      ['kit_alpine_buron_hut', 6.6, 7.6, 1.14, 'East Gorge-Rim Buron'],
      ['kit_alpine_buron_hut', -6.4, 16.2, 1.14, 'South-West Pasture Buron'],
      ['kit_alpine_buron_hut', 5.8, 13.8, 1.14, 'South Meadow Cheese Hut'],
    ] as Array<[string, number, number, number, string]>) {
      const lx = laneXAt(oz);
      const cb = placeInst(ctx, asset, s.x + ox, s.z + oz, yawToward(s.x + ox, s.z + oz, s.x + lx, s.z + oz), sc, 'comus_pastures', lbl, { registerDoorway: true, padY: hC });
      connectDoorToTarget(ctx, cb, s.x + lx, s.z + oz, 5, 1.4);
    }
    // Closed dry-stone sheepfold rings & hay paddocks cleanly BEHIND the street-facing houses (ZERO house/road overlap!)
    placeClosedWallLoop(wh, {
      points: [[s.x + 5.2, s.z - 13.8], [s.x + 15.8, s.z - 13.8], [s.x + 15.8, s.z - 6.2], [s.x + 5.2, s.z - 6.2]],
      closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'comus_pastures', padY: hC,
      gates: [{ edge: 3, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.94, roadTile: 5 }],
    });
    placeClosedWallLoop(wh, {
      points: [[s.x - 16.5, s.z - 4.0], [s.x - 10.4, s.z - 4.0], [s.x - 10.4, s.z + 9.2], [s.x - 16.5, s.z + 9.2]],
      closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'comus_pastures', padY: hC,
      gates: [{ edge: 1, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.94, roadTile: 5 }],
    });
    for (const [wx, wz] of [[-13.0, 0.2], [-13.0, 4.8]] as Array<[number, number]>) { paintTileDisc(ctx, s.x + wx, s.z + wz, 2.2, 3, true); placeInst(ctx, 'kit_wheat_field_patch', s.x + wx, s.z + wz, 0, 0.94, 'comus_pastures', undefined, { occRadius: 1.8 }); }
    // Sheer continuous sculpted karst canyon precipice dropping into Gorges de la Frau on Comus's EAST rim + towering opposite mountain wall!
    paintTileRect(ctx, s.x + 20.5, s.z, 3.8, 22.0, 7);
    placeFramingGrove(ctx, 'comus_pastures', s.x - 4, s.z, 19, 44, 38, 0.24, Math.PI * 0.4, Math.PI * 1.6);
    placeBatch(ctx, s.x, s.z, 'comus_pastures', [
      ['kit_cliff_watch_cairn', 14.6, 10.6, 0, 1.08, 'Gorge Rim Watch-Cairn', { occRadius: 1.3 }],
      ['prop_campfire_traveler', 2.4, 2.2, -0.4, 0.94, undefined, { occRadius: 0.9 }],
      ['terrain_road_signpost', -3.0, 6.2, 0.5, 1.0, 'Comus & Gorges Signpost', { occRadius: 0.8 }],
      ['npc_villager_man', -1.8, -1.6, 0.4, 1.0, 'Jean Benet (Comus Herdsman)', { skipOcc: true }],
      ['npc_sheep_flock', 9.2, -8.6, -0.7, 1.0, 'Comus High-Pasture Flock', { skipOcc: true }],
      ['npc_sheep_flock', 11.4, -7.8, -1.1, 0.96, 'Alpine Merino Ewe', { skipOcc: true }],
      ['npc_sheep_flock', 12.8, -9.8, 0.5, 0.96, 'Highland Merino Ram', { skipOcc: true }],
      ['animal_pasture_cow', -8.2, -9.6, 0.6, 1.0, 'Comus Alpine Cow', { skipOcc: true }],
      ['enemy_dire_wolf', 9.6, 12.6, -0.8, 1.0, 'Comus Ridge Stalker Wolf', { occRadius: 0.8 }],
      ['enemy_dire_wolf', 6.2, 13.6, -0.4, 0.98, 'Pasture Pack Wolf', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_gentian_comus', zone: 'overworld', region: 'comus_pastures', kind: 'herb', x: s.x + 4.8, z: s.z + 1.4, label: 'Golden Alpine Gentian', itemId: 'mat_golden_gentian', qty: 2 });
    addPickup(ctx, { id: 'pk_fleece_comus', zone: 'overworld', region: 'comus_pastures', kind: 'fleece', x: s.x - 4.4, z: s.z + 1.8, label: 'Highland Wool Bale', itemId: 'mat_pyrenean_fleece', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 1.2);
    s.gates = [[s.x, s.z - 16.5], [s.x, s.z + 16.5], [s.x - 12.0, s.z - 8.2]];
  }

  // 04. Col de Camurac — Narrow High-Mountain V-Pass Pinched Between Towering Continuous Sculpted Karst Peaks & Timber-Gallery Gatehouse
  {
    const s = sites.camurac_frontier, hK = clamp(Math.round(s.h * 2) / 2, 28.0, 68.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hK, 14.5, 20.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 9.2, 5, true); paintTileDisc(ctx, s.x, s.z, 5.2, 4, true);
    paintTileRect(ctx, s.x, s.z - 22.0, 24.0, 7.5, 7);
    paintTileRect(ctx, s.x, s.z + 22.0, 24.0, 7.5, 7);
    placeFramingGrove(ctx, 'camurac_frontier', s.x, s.z, 18, 44, 38, 0.25);
    placeClosedWallLoop(wh, {
      points: [[s.x - 7.8, s.z - 13.6], [s.x - 7.8, s.z + 13.6]], closed: false,
      wallAsset: 'kit_valfoix_bastion_wall', wallHalfSpan: 2.24, cornerAsset: 'kit_castrum_round_turret', cornerScale: 0.88,
      region: 'camurac_frontier', padY: hK,
      gates: [{ edge: 0, t: 0.5, asset: 'kit_camurac_wooden_gatehouse', clearHalfW: 2.45, scale: 1.06, label: 'Col de Camurac Toll Gatehouse', roadTile: 5 }],
    });
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_valfoix_watch_barracks', s.x + 5.2, s.z - 7.6, yawToward(s.x + 5.2, s.z - 7.6, s.x, s.z), 1.18, 'camurac_frontier', 'Col de Camurac Frontier Post', { registerDoorway: true, registerChimney: true, padY: hK }), s.x, s.z, 4);
    const camGuard = placeInst(ctx, 'kit_occitan_ostal_b', s.x + 6.4, s.z + 6.8, yawToward(s.x + 6.4, s.z + 6.8, s.x, s.z), 0.96, 'camurac_frontier', 'Camurac Customs Guardhouse', { registerDoorway: true, padY: hK, occRadius: 2.3 });
    connectDoorToTarget(ctx, camGuard, s.x, s.z, 5, 1.4);
    placeBatch(ctx, s.x, s.z, 'camurac_frontier', [
      ['kit_castellas_timber_stables', -0.8, -9.2, 0, 0.96, 'Garrison Supply Stables', { padY: hK, occRadius: 2.1 }],
      ['kit_inquisition_pavilion', 7.4, -1.2, -0.4, 1.04, 'Inquisition Tribunal Pavilion', { occRadius: 2.4 }],
      ['kit_stone_signal_brazier', 1.4, -1.6, 0, 1.04, 'Camurac Pass Signal Brazier', { occRadius: 0.95 }],
      ['terrain_hay_cart', -2.6, 4.2, 0.35, 0.92, undefined, { occRadius: 1.3 }],
      ['terrain_road_signpost', -3.6, 6.8, 0.2, 1.0, 'Col de Camurac Border Signpost', { occRadius: 0.8 }],
      ['npc_city_guard', -3.6, -1.8, -0.8, 1.0, 'Bailiff Bernard Clergue', { occRadius: 0.7 }],
      ['npc_city_guard', 2.4, 2.8, -1.2, 1.0, 'Camurac Cordon Halberdier', { skipOcc: true }],
      ['npc_city_guard', -9.8, -2.4, -Math.PI / 2, 1.0, 'Toll Gate Sentry', { skipOcc: true }],
      ['enemy_brigand_archer', -12.8, -5.8, 0.7, 1.0, 'Border Smuggler Crossbowman', { occRadius: 0.8 }],
      ['enemy_brigand', -13.6, 4.2, 0.5, 1.0, 'Pays de Sault Highwayman', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_ore_camurac', zone: 'overworld', region: 'camurac_frontier', kind: 'ore', x: s.x + 10.6, z: s.z + 2.2, label: 'Ariège Iron Ore Seam', itemId: 'mat_ariege_iron_ore', qty: 2 });
    s.spawnX = Math.round(s.x - 1.0); s.spawnZ = Math.round(s.z + 1.5);
    s.gates = [[s.x - 13.5, s.z], [s.x + 13.5, s.z]];
  }

  // 05. Gorges de la Frau — Continuous Sculpted 3D Limestone Canyon, Overhead Natural Rock Arch Bridge & Multi-Tiered Cliffside Smuggler Pathways!
  {
    const s = sites.gorges_de_la_frau;
    const gcX = 656.0, gcZ = 278.0, hRim = 25.0, hLedge = 17.8, hAlcove = 19.65;
    // 1. Sculpt sheer West canyon rim (pulled back to gcX-23 so a full ~8m sculpted karst wall drops to the river) — no sunken East moat!
    flattenRect(ctx.height, ctx.W, ctx.D, gcX - 23.0, gcZ, 7.5, 32.0, hRim, 5.0, ctx.rivers, ctx.padLock);
    // East Arch Bridge landing pad + Y-junction apron connecting the East end of the arch bridge (x=665.5, z=276) seamlessly to the North rim trail & eastRamp
    flattenRect(ctx.height, ctx.W, ctx.D, gcX + 14.5, gcZ - 2.0, 5.5, 2.4, hRim, 3.2, ctx.rivers, ctx.padLock);
    flattenRect(ctx.height, ctx.W, ctx.D, gcX + 16.5, gcZ - 5.0, 2.6, 3.6, hRim, 3.0, ctx.rivers, ctx.padLock);
    // Grade walkable East-side cliff ledge & cave alcove bench (z = 264..306, x = 665..674)
    flattenRect(ctx.height, ctx.W, ctx.D, gcX + 14.2, gcZ + 8.0, 3.4, 3.6, hAlcove, 4.2, ctx.rivers, ctx.padLock);
    flattenRect(ctx.height, ctx.W, ctx.D, gcX + 12.0, gcZ + 17.5, 3.2, 5.5, hLedge, 6.8, ctx.rivers, ctx.padLock);
    // Mark sheer canyon wall faces as rock (tileType=7) BEFORE painting roads/trails so eastRamp, ledgeJoin, bridge approaches & alcove stay visibly paved (tileType=5)!
    for (let gz = Math.round(gcZ - 64); gz <= Math.round(gcZ + 44); gz++) {
      for (let gx = Math.round(gcX - 18); gx <= Math.round(gcX + 26); gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] === 8 || ctx.rivers.waterDistGrid[idx] < 0.8 || ctx.roadMask[idx]) continue;
        if (Math.abs(gx - gcX) <= 13.5 || gx >= Math.round(gcX + 16.0)) ctx.tileType[idx] = 7;
      }
    }
    // Seamless East Arch Bridge landing Y-junction paving (x=665.4..676.2, z=276 + North spur to z=270)
    for (let dx = 9.4; dx <= 20.2; dx += 0.9) {
      gradeBridgeAbutment(ctx, gcX + dx, gcZ - 2.0, hRim, 2.1, 3.4, true, true);
      paintRoadDisc(ctx, gcX + dx, gcZ - 2.0, 1.75, 5, true);
    }
    for (let dz = -8.0; dz <= -2.0; dz += 1.0) {
      gradeBridgeAbutment(ctx, gcX + 16.5, gcZ + dz, hRim, 2.0, 3.2, dz >= -3.0, true);
      paintRoadDisc(ctx, gcX + 16.5, gcZ + dz, 1.75, 5, true);
    }
    // Smooth 2–3 tile wide graded cliff switchback routed cleanly EAST of the alcove overhang (x=676.4) down to the stair/trestle junction (z=293)
    const eastRamp: Array<[number, number, number]> = [
      [gcX + 13.0, gcZ - 2.0, hRim], [gcX + 19.6, gcZ - 1.8, hRim - 0.5],
      [gcX + 20.6, gcZ + 5.0, lerp(hRim, hLedge, 0.50)], [gcX + 20.2, gcZ + 13.5, hLedge + 0.25],
      [gcX + 17.2, gcZ + 15.0, hLedge + 0.15],
    ];
    for (let i = 0; i < eastRamp.length - 1; i++) {
      const [ax, az, ah] = eastRamp[i], [bx, bz, bh] = eastRamp[i + 1];
      for (let k = 0; k <= 18; k++) {
        const t = k / 18, px = lerp(ax, bx, t), pz = lerp(az, bz, t);
        gradeBridgeAbutment(ctx, px, pz, lerp(ah, bh, t), 2.45, 4.2, true, true);
        paintRoadDisc(ctx, px, pz, 1.75, 5, true);
      }
    }
    const ledgeJoin: Array<[number, number, number]> = [
      [gcX + 17.2, gcZ + 15.0, hLedge + 0.15], [gcX + 14.5, gcZ + 15.0, hLedge + 0.08], [gcX + 12.0, gcZ + 15.0, hLedge + 0.05],
    ];
    for (let i = 0; i < ledgeJoin.length - 1; i++) {
      const [ax, az, ah] = ledgeJoin[i], [bx, bz, bh] = ledgeJoin[i + 1];
      for (let k = 0; k <= 14; k++) {
        const t = k / 14, px = lerp(ax, bx, t), pz = lerp(az, bz, t);
        gradeBridgeAbutment(ctx, px, pz, lerp(ah, bh, t), 2.2, 3.6, true, true);
        paintRoadDisc(ctx, px, pz, 1.7, 5, true);
      }
    }
    // Explicitly carve & lock (padLock=2) the lower East canyon rock wall + connected southern twin-trestle smuggler bench & chasm notches (strictly south of the Arch Bridge, z = 280..319!)
    for (let gz = Math.round(gcZ + 2); gz <= Math.round(gcZ + 41); gz++) {
      const inSouthTrestle1 = gz >= 294 && gz <= 299;
      const inSouthTrestle2 = gz >= 309 && gz <= 314;
      for (let gx = Math.round(gcX + 3.0); gx <= Math.round(gcX + 11.5); gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] === 8) continue;
        const inGap = (inSouthTrestle1 || inSouthTrestle2) && gx <= 666;
        if (gx <= 664) {
          const u = clamp((gx - 659.5) / 5.0, 0, 1);
          const bankFloor = ctx.rivers.nearestSample(656, gz).sample.y + 0.85;
          const topH = inGap ? hLedge - 3.8 : hLedge - 0.15;
          ctx.height[idx] = lerp(bankFloor, topH, u);
          ctx.tileType[idx] = 7; ctx.roadMask[idx] = 0; ctx.padLock[idx] = 2;
        } else {
          if (ctx.rivers.waterDistGrid[idx] < 1.4) continue;
          ctx.height[idx] = inGap ? hLedge - 3.6 : (gx === 667 ? hLedge + 0.08 : hLedge - 0.10);
          ctx.padLock[idx] = 2;
          if (!inGap && gx >= 665 && gx <= 667) ctx.tileType[idx] = 5;
        }
      }
    }
    // Grade upper East canyon cliff behind the extended southern smuggler cliffwalk (z = 296..319) and smoothly taper back into full-height canyon cliff (z = 320..324)
    for (let gz = 296; gz <= 324; gz++) {
      const bankFloor = ctx.rivers.nearestSample(656, gz).sample.y + 0.85;
      const hEastRim = Math.max(27.5, getH(ctx, 677, gz));
      if (gz <= 319) {
        for (let gx = 668; gx <= 676; gx++) {
          const idx = gz * ctx.W + gx;
          if (ctx.tileType[idx] === 8 || ctx.roadMask[idx]) continue;
          const u = clamp((gx - 667.4) / 8.6, 0, 1);
          ctx.height[idx] = lerp(hLedge + 0.55, hEastRim, u);
          ctx.tileType[idx] = 7; ctx.padLock[idx] = 2;
        }
      } else {
        const southFade = smoothstep(324.5, 319.5, gz);
        for (let gx = 659; gx <= 676; gx++) {
          const idx = gz * ctx.W + gx;
          if (ctx.tileType[idx] === 8 || ctx.roadMask[idx]) continue;
          const hFull = lerp(bankFloor, hEastRim, clamp((gx - 659.2) / 16.8, 0, 1));
          const hTier = gx <= 664
            ? lerp(bankFloor, hLedge - 0.15, clamp((gx - 659.5) / 5.0, 0, 1))
            : gx <= 667
              ? hLedge
              : lerp(hLedge + 0.55, hEastRim, clamp((gx - 667.4) / 8.6, 0, 1));
          ctx.height[idx] = lerp(hFull, hTier, southFade);
          ctx.tileType[idx] = 7; ctx.padLock[idx] = 2;
        }
      }
    }
    // Lock a monotonic, paved junction terrace at z = 291..294, x = 666..677 keeping every |dy| <= 0.53m (< MAX_STEP_DELTA_Y 0.65m) from eastRamp (19.35m) to stair foot & South trestle!
    for (let gz = 291; gz <= 294; gz++) {
      for (let gx = gz === 291 ? 675 : 666; gx <= 677; gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] === 8 || ctx.rivers.waterDistGrid[idx] < 1.4) continue;
        const hTarget = gz === 291
          ? hLedge + 1.15
          : gz === 292
            ? (gx >= 675 ? hLedge + 0.62 : gx === 674 ? hLedge + 0.32 : hLedge + 0.05)
            : (gx >= 675 ? hLedge + 0.15 : hLedge + 0.05);
        ctx.height[idx] = hTarget;
        ctx.padLock[idx] = 2;
        ctx.tileType[idx] = 5;
        ctx.roadMask[idx] = 1;
      }
    }
    // Lock a wide flat stone alcove floor (gx = 667..673, gz = 283..288 + gx = 669..672, gz = 289) at hAlcove so x = 668..670 has ~0 slope right to top of stone steps!
    for (let gz = 283; gz <= 289; gz++) {
      for (let gx = gz === 289 ? 669 : 667; gx <= 673; gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] === 8 || ctx.rivers.waterDistGrid[idx] < 1.4) continue;
        ctx.height[idx] = hAlcove;
        ctx.padLock[idx] = 2;
        ctx.tileType[idx] = 5;
        ctx.roadMask[idx] = 1;
      }
    }
    // Grade West Arch Rim approach & trail along West Rim up to x = 648.0 (meeting West deck of natural arch bridge)
    for (let dz = -18; dz <= 18; dz += 2) paintRoadDisc(ctx, gcX - 15.0, gcZ + dz, 1.5, 5, true);
    for (let dx = -15; dx <= -8; dx += 1) {
      flattenDisc(ctx.height, ctx.W, ctx.D, gcX + dx, gcZ - 2.0, hRim, 2.2, 3.2, ctx.rivers, ctx.padLock);
      paintRoadDisc(ctx, gcX + dx, gcZ - 2.0, 1.65, 5, true);
    }
    // 2. Massive Walkable High Natural Limestone Rock Arch Bridge spanning high across the top of the canyon (+38mm proud rim threshold, 0 rim poke!)
    const archX = gcX + 0.5, archZ = gcZ - 2.0, archSc = 1.12;
    for (let gz = Math.round(archZ - 2); gz <= Math.round(archZ + 2); gz++) {
      const bankFloor = ctx.rivers.nearestSample(656, gz).sample.y + 0.85;
      for (let gx = Math.round(archX - 10); gx <= Math.round(archX + 10); gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] === 8) continue;
        if (gx >= 659 && gx <= 664) {
          ctx.height[idx] = lerp(bankFloor, hRim - 0.35, clamp((gx - 659.2) / 5.6, 0, 1));
          ctx.tileType[idx] = 7; ctx.padLock[idx] = 2;
          continue;
        }
        if (ctx.rivers.waterDistGrid[idx] < 1.4) continue;
        if (gx <= 648 || gx >= 665) {
          ctx.height[idx] = hRim; ctx.padLock[idx] = 2;
        } else if (ctx.height[idx] > hRim - 0.35) {
          ctx.height[idx] = hRim - 0.35; ctx.padLock[idx] = 2;
        }
      }
    }
    for (let gz = 279; gz <= 279; gz++) {
      const bankFloor = ctx.rivers.nearestSample(656, gz).sample.y + 0.85;
      for (let gx = 659; gx <= 664; gx++) {
        const idx = gz * ctx.W + gx;
        if (ctx.tileType[idx] === 8) continue;
        ctx.height[idx] = lerp(bankFloor, hRim - 0.35, clamp((gx - 659.2) / 5.6, 0, 1));
        ctx.tileType[idx] = 7; ctx.padLock[idx] = 2;
      }
    }
    placeInst(ctx, 'kit_canyon_natural_arch_bridge', archX, archZ, 0, archSc, 'gorges_de_la_frau', 'Gorges de la Frau Natural Rock Arch Bridge', { yOverride: +(hRim - 0.10 * archSc + 0.038).toFixed(3), skipOcc: true });
    ctx.occ.addClearBox(archX, archZ, 0, 11.2, 2.6, 'bridge');
    // Dense Pyrenean pine & autumn shrub groves crowning West rim and strictly EAST of the mountain crest (ZERO trees on ledges, cliffs or trails!)
    placeFramingGrove(ctx, 'gorges_de_la_frau', gcX - 20, gcZ - 14, 3, 28, 36, 0.18);
    placeFramingGrove(ctx, 'gorges_de_la_frau', gcX - 20, gcZ + 14, 3, 24, 28, 0.22);
    placeFramingGrove(ctx, 'gorges_de_la_frau', gcX + 42, gcZ - 10, 4, 22, 32, 0.16, -Math.PI * 0.45, Math.PI * 0.45);
    // 4. Multi-Tiered Walkable Cliffside Smuggler Ledge Pathway, Stone Steps, Twin Southern Timber Trestle Footbridges & Recessed Cave Alcove!
    // Mid-cliff walkable ledges aligned at x = gcX + 10.0 (666.0) strictly along the connected southern cliffwalk (z = 291.2 .. 316.8) facing west over the foaming river!
    for (const lz of [gcZ + 13.2, gcZ + 23.6, gcZ + 28.4, gcZ + 38.8]) {
      placeInst(ctx, 'kit_cliff_ledge_terrace', gcX + 10.0, lz, -Math.PI / 2, 1.0, 'gorges_de_la_frau', 'Canyon Smuggler Cliff Ledge', { yOverride: hLedge, skipOcc: true });
      ctx.occ.addClearBox(gcX + 10.0, lz, 0, 2.4, 3.2, 'gorge_ledge');
    }
    // Two connected wooden timber trestle footbridges with handrails bridging rocky chasm clefts along the southern mid-cliff smuggler trail!
    placeInst(ctx, 'kit_timber_trestle_bridge', gcX + 10.0, gcZ + 18.4, Math.PI / 2, 1.0, 'gorges_de_la_frau', 'South Gorge Timber Trestle', { yOverride: hLedge - 0.06, skipOcc: true });
    ctx.occ.addClearBox(gcX + 10.0, gcZ + 18.4, 0, 2.2, 3.6, 'gorge_trestle');
    placeInst(ctx, 'kit_timber_trestle_bridge', gcX + 10.0, gcZ + 33.6, Math.PI / 2, 1.0, 'gorges_de_la_frau', 'Lower Gorge Timber Trestle', { yOverride: hLedge - 0.06, skipOcc: true });
    ctx.occ.addClearBox(gcX + 10.0, gcZ + 33.6, 0, 2.2, 3.6, 'gorge_trestle');
    placeInst(ctx, 'prop_crates_barrels_cluster', gcX + 10.2, gcZ + 40.3, 0.4, 0.88, 'gorges_de_la_frau', 'Smuggler Lookout Cache', { yOverride: hLedge + 0.18, skipOcc: true });
    // Carved stone cliff steps on exact integer column stX = 668.0, stZ = 290.0 connecting junction terrace (z=292..294) straight up to Smuggler Alcove (668, 288)!
    const stX = gcX + 12.0, stZ = gcZ + 12.0;
    for (let gz = 289; gz <= 291; gz++) {
      const idx = gz * ctx.W + Math.round(stX);
      ctx.height[idx] = hLedge + (291.5 - gz) * 0.45 - 0.25;
      ctx.padLock[idx] = 2;
      ctx.tileType[idx] = 5;
      ctx.roadMask[idx] = 1;
    }
    placeInst(ctx, 'kit_cliff_stone_steps', stX, stZ, 0, 1.0, 'gorges_de_la_frau', 'Smuggler Cliff Stone Steps', { yOverride: hLedge, skipOcc: true });
    ctx.occ.addClearBox(stX, stZ, 0, 2.2, 2.8, 'gorge_steps');
    ctx.occ.addClearBox(gcX + 14.0, gcZ + 8.0, 0, 3.8, 4.2, 'gorge_alcove');
    ctx.occ.addClearBox(gcX + 14.0, gcZ + 15.0, 0, 4.8, 2.4, 'gorge_junction');
    // Recessed Overhanging Limestone Cave Alcove housing Bélibaste's Timber Smuggler Shelter tucked East so x = 668..670 is an unobstructed 3×5 walkable court!
    placeInst(ctx, 'kit_cliff_overhang_alcove', gcX + 16.2, gcZ + 7.8, -Math.PI / 2, 1.16, 'gorges_de_la_frau', 'Gorges de la Frau Cave Overhang', { yOverride: hAlcove, skipOcc: true });
    placeInst(ctx, 'kit_smuggler_cliff_shelter', gcX + 15.6, gcZ + 7.8, -Math.PI / 2, 0.96, 'gorges_de_la_frau', 'Cathar Smuggler Cliff Alcove', { yOverride: hAlcove, occRadius: 1.5 });
    placeInst(ctx, 'kit_wooden_cliff_ladder', gcX + 11.4, gcZ + 4.4, -Math.PI / 2, 1.05, 'gorges_de_la_frau', undefined, { yOverride: hLedge, skipOcc: true });
    placeInst(ctx, 'kit_wooden_cliff_ladder', gcX + 15.4, gcZ + 12.6, -Math.PI / 2, 0.96, 'gorges_de_la_frau', undefined, { yOverride: hLedge, skipOcc: true });
    // Scattered karst river boulders & canyon-floor talus rocks inside the foaming Hers-Vif rapids!
    for (const [rx, rz, a, sc] of [
      [-1.8, -16, 'rock_river_gorge_slabs', 1.1], [2.1, -10, 'rock_waterworn_river_cobbles', 1.0],
      [-2.0, -4, 'rock_river_gorge_slabs', 1.15], [1.6, 3, 'rock_waterworn_river_cobbles', 1.1],
      [-2.2, 10, 'rock_river_gorge_slabs', 1.2], [2.2, 17, 'rock_waterworn_river_cobbles', 1.05],
      [-1.6, 23, 'rock_river_gorge_slabs', 1.15], [1.9, 28, 'rock_waterworn_river_cobbles', 1.0],
    ] as Array<[number, number, string, number]>) {
      placeInst(ctx, a, gcX + rx, gcZ + rz, rx * 0.9, sc, 'gorges_de_la_frau', undefined, { yOverride: 7.7, skipOcc: true });
    }
    placeBatch(ctx, gcX + 12.0, gcZ + 8.0, 'gorges_de_la_frau', [
      ['prop_campfire_traveler', -0.65, -1.5, -0.5, 0.84, 'Hidden Bon Homme Hearth', { yOverride: hAlcove, occRadius: 0.8 }],
      ['terrain_loot_chest', 2.1, -2.2, -1.2, 0.94, "Bons Hommes' Supply Chest", { yOverride: hAlcove, occRadius: 0.8 }],
      ['npc_village_priest', 1.0, 0.0, -1.4, 1.0, 'Guillaume Belibaste (Bon Homme)', { yOverride: hAlcove, skipOcc: true }],
      ['npc_villager_man', 2.0, 2.0, -1.2, 1.0, 'Philippe d’Alayrac (Guide)', { yOverride: hAlcove, skipOcc: true }],
      ['animal_mountain_goat', -24.0, 6.0, 0.9, 1.0, 'Gorge Crag Izard', { skipOcc: true }],
      ['enemy_coven_acolyte', -2.0, 30.0, Math.PI, 1.0, 'Black Hearth Gorge Scout', { yOverride: hLedge + 0.18, skipOcc: true }],
      ['enemy_dire_wolf', -25.0, -8.0, 0.6, 1.0, 'Canyon Shadow Wolf', { occRadius: 0.8 }],
    ]);
    ctx.lightAnchors.push({ hex: 0xffb454, x: gcX + 11.4, y: hAlcove + 1.6, z: gcZ + 6.5, intensity: 14, dist: 16, flicker: true });
    addPickup(ctx, { id: 'pk_rue_frau', zone: 'overworld', region: 'gorges_de_la_frau', kind: 'herb', x: gcX - 14.0, z: gcZ - 8.0, label: 'Gorge Mountain Rue', itemId: 'mat_mountain_rue', qty: 2 });
    addPickup(ctx, { id: 'pk_gentian_frau', zone: 'overworld', region: 'gorges_de_la_frau', kind: 'herb', x: gcX + 10.0, z: gcZ + 24.0, label: 'Cliffside Golden Gentian', itemId: 'mat_golden_gentian', qty: 2 });
    s.spawnX = Math.round(gcX + 13); s.spawnZ = Math.round(gcZ + 9);
    s.gates = [[644, 276], [673, 274]];
  }

  // 06. Pog de Montségur — Soaring Conical Sculpted Karst Pinnacle, Closed Pentagonal Ruined Citadel, 3-Flight Stone Pilgrim Stairway & Memorial Stele
  {
    const s = sites.montsegur_crag;
    const southGroundH = getH(ctx, s.x + 2.5, s.z + 24.0);
    const hM = clamp(Math.round(southGroundH * 2) / 2, 32.0, 68.0);
    const stScale = 1.48, stRise = 1.85 * stScale, hSum = +(hM + 3 * stRise).toFixed(2);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z - 4.8, hSum, 9.6, 12.2, ctx.rivers, ctx.padLock);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z + 19.5, hM, 11.5, 16.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z - 4.8, 17.5, 7, true);
    paintTileDisc(ctx, s.x, s.z - 4.8, 8.6, 6, true);
    const msRing = makeRingPoints(s.x, s.z - 4.8, 10.4, 8.8, 5, Math.PI * 0.3);
    const gateX = (msRing[0][0] + msRing[1][0]) * 0.5, gateZ = (msRing[0][1] + msRing[1][1]) * 0.5;
    // Lock summit gate threshold at hSum and lower stair landing at hM, with recessed (-0.36m) stone bed under the 3 stair flights so zero terrain clips treads!
    const stRun = 3.60 * stScale, stTopZ = gateZ + 0.96, stBotZ = stTopZ + 3 * stRun;
    for (let gz = Math.floor(gateZ - 2.0); gz <= Math.floor(gateZ + 1.0); gz++) {
      for (let gx = Math.round(gateX - 1.5); gx <= Math.round(gateX + 1.5); gx++) {
        const idx = gz * ctx.W + gx;
        ctx.height[idx] = hSum; ctx.padLock[idx] = 2; ctx.tileType[idx] = 6;
      }
    }
    for (let gz = Math.floor(gateZ + 1.0) + 1; gz <= Math.floor(stBotZ); gz++) {
      const u = clamp((stBotZ - gz) / (3 * stRun), 0, 1);
      const stairBedY = Math.max(hM - 0.15, lerp(hM, hSum, u) - 0.36);
      for (let gx = Math.round(gateX - 1.2); gx <= Math.round(gateX + 1.2); gx++) {
        const idx = gz * ctx.W + gx;
        ctx.height[idx] = stairBedY; ctx.padLock[idx] = 2; ctx.tileType[idx] = 6;
      }
    }
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, rx = lerp(gateX, s.x + 2.5, t), rz = lerp(stBotZ + 0.6, s.z + 25.5, t);
      gradeBridgeAbutment(ctx, rx, rz, lerp(hM, southGroundH, t), 2.4, 5.0, true, false);
      paintRoadDisc(ctx, rx, rz, 1.75, 5, true);
    }
    placeInst(ctx, 'kit_cliff_stone_steps', gateX, +(stTopZ + stRun * 2.5).toFixed(3), 0, stScale, 'montsegur_crag', 'Montségur Lower Pilgrim Stairs', { yOverride: hM, skipOcc: true });
    placeInst(ctx, 'kit_cliff_stone_steps', gateX, +(stTopZ + stRun * 1.5).toFixed(3), 0, stScale, 'montsegur_crag', 'Montségur Middle Crag Stairs', { yOverride: +(hM + stRise).toFixed(3), skipOcc: true });
    placeInst(ctx, 'kit_cliff_stone_steps', gateX, +(stTopZ + stRun * 0.5).toFixed(3), 0, stScale, 'montsegur_crag', 'Montségur Citadel Gate Stairs', { yOverride: +(hM + 2 * stRise).toFixed(3), skipOcc: true });
    ctx.occ.addClearBox(gateX, stTopZ + stRun * 1.5, 0, 2.4, stRun * 1.5 + 0.8, 'stairs');
    paintRoadDisc(ctx, gateX, gateZ + 0.4, 1.6, 6, true);
    paintRoadDisc(ctx, gateX, stBotZ + 0.6, 2.2, 5, true);
    placeClosedWallLoop(wh, {
      points: msRing, closed: true,
      wallAsset: 'kit_montsegur_ruin_wall', wallHalfSpan: 2.30, cornerAsset: 'kit_castrum_round_turret', cornerScale: 0.76,
      region: 'montsegur_crag', padY: hSum,
      gates: [{ edge: 0, t: 0.5, asset: 'kit_castrum_arched_gate', clearHalfW: 2.0, scale: 0.94, label: 'Montségur Ruined Gate Arch', roadTile: 6 }],
    });
    placeFramingGrove(ctx, 'montsegur_crag', s.x, s.z, 24, 50, 46, 0.30);
    placeInst(ctx, 'terrain_chateau_ruin', s.x - 2.4, s.z - 7.4, 0.35, 1.28, 'montsegur_crag', 'Château de Montségur (1244 Albigensian Ruin)', { occRadius: 3.1, padY: hSum });
    const herm = placeInst(ctx, 'bldg_weeping_river_sanctum', s.x - 11.2, s.z + 18.0, yawToward(s.x - 11.2, s.z + 18.0, s.x, s.z + 19.5), 1.26, 'montsegur_crag', 'Pog de Montségur Pilgrim Hermitage', { registerDoorway: true, occRadius: 2.5, padY: hM });
    connectDoorToTarget(ctx, herm, s.x, s.z + 19.5, 5, 1.5);
    placeClosedWallLoop(wh, {
      points: [[s.x - 15.8, s.z + 13.8], [s.x - 6.2, s.z + 13.8], [s.x - 6.2, s.z + 22.2], [s.x - 15.8, s.z + 22.2]],
      closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'montsegur_crag', padY: hM,
      gates: [{ edge: 1, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.8, scale: 0.94, roadTile: 5 }],
    });
    for (let gz = Math.round(s.z + 16); gz <= Math.round(s.z + 20); gz++) {
      for (let gx = Math.round(s.x - 8); gx <= Math.round(s.x - 1); gx++) {
        const idx = gz * ctx.W + gx;
        ctx.height[idx] = hM; ctx.padLock[idx] = 2;
        if (Math.abs(gz - (s.z + 18)) <= 1.2) { ctx.tileType[idx] = 5; ctx.roadMask[idx] = 1; }
      }
    }
    placeBatch(ctx, s.x, s.z, 'montsegur_crag', [
      ['kit_prat_cremats_stele', 5.2, 18.8, 0.2, 1.18, 'Prat dels Cremats Memorial Stele (1244)', { occRadius: 1.0 }],
      ['terrain_loot_chest', 3.4, -5.8, 0.8, 1.0, 'Montségur Relic Coffer', { occRadius: 0.9 }],
      ['terrain_road_signpost', 3.6, 22.0, -0.3, 1.0, 'Pog de Montségur Signpost', { occRadius: 0.8 }],
      ['enemy_abbey_penitent', -1.8, -1.2, 0.4, 1.02, 'Oathbound Crag Warden', { occRadius: 0.8 }],
      ['enemy_coven_acolyte', 2.2, -3.4, -0.5, 1.0, 'Black Hearth Relic Seeker', { occRadius: 0.8 }],
      ['animal_mountain_goat', -7.8, 2.8, 0.7, 1.0, 'Montségur Summit Izard', { skipOcc: true }],
    ]);
    addPickup(ctx, { id: 'pk_gentian_montsegur', zone: 'overworld', region: 'montsegur_crag', kind: 'herb', x: s.x + 5.2, z: s.z - 2.6, label: 'Summit Golden Gentian', itemId: 'mat_golden_gentian', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 19.0);
    s.gates = [[s.x + 2.5, s.z + 23.0]];
  }

  // 07. Ax-les-Thermes — Gorge-Cradled Thermal Town, Continuous Stone River Quays, Steaming Bassin des Ladres, 4-Arch Hospice & Terraced Townhouses
  {
    const s = sites.ax_les_thermes, hA = clamp(Math.round(s.h * 2) / 2, 4.0, 22.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hA, 18.5, 36.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 11.5, 4, true);
    placeFramingGrove(ctx, 'ax_les_thermes', s.x, s.z, 19, 46, 44, 0.26);
    // Dressed-stone riverside quay parapet wall framing the western & southern thermal plaza
    placeClosedWallLoop(wh, {
      points: [[s.x - 12.8, s.z - 10.5], [s.x - 14.2, s.z + 2.0], [s.x - 9.8, s.z + 11.2], [s.x + 10.5, s.z + 11.2]],
      closed: false, wallAsset: 'kit_river_quay_wall', wallHalfSpan: 2.22, cornerAsset: 'kit_drystone_corner_pier', region: 'ax_les_thermes', padY: hA,
      gates: [
        { edge: 0, t: 0.52, asset: 'kit_drystone_paddock_gate', clearHalfW: 2.0, scale: 1.0, roadTile: 4 },
        { edge: 2, t: 0.50, asset: 'kit_drystone_paddock_gate', clearHalfW: 2.0, scale: 1.0, roadTile: 4 },
      ],
    });
    // Central steaming turquoise Bassin des Ladres thermal pool + Enterable 4-arch vaulted Bathhouse Hospice!
    placeInst(ctx, 'kit_thermal_stepped_pool', s.x, s.z + 0.8, 0, 1.04, 'ax_les_thermes', 'Bassin des Ladres Thermal Pool', { yOverride: hA, occRadius: 3.2 });
    const hosp = placeInst(ctx, 'kit_thermal_arcaded_hospice', s.x, s.z - 8.2, 0, 1.02, 'ax_les_thermes', 'Hospice of Saint-Louis Arcade', { registerDoorway: true, padY: hA, occRadius: 3.4, registerChimney: true });
    connectDoorToTarget(ctx, hosp, s.x, s.z - 3.6, 4, 1.45);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_valfoix_chancellery', s.x - 9.2, s.z - 5.0, yawToward(s.x - 9.2, s.z - 5.0, s.x, s.z + 1.0), 1.20, 'ax_les_thermes', "Authié Brothers' Notary House", { registerDoorway: true, registerChimney: true, padY: hA }), s.x, s.z + 1.0, 4);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_valfoix_counting_house', s.x + 9.2, s.z - 4.6, yawToward(s.x + 9.2, s.z - 4.6, s.x, s.z + 1.0), 1.18, 'ax_les_thermes', 'Bassin des Ladres Thermal Bathhouse', { registerDoorway: true, registerChimney: true, padY: hA }), s.x, s.z + 1.0, 4);
    // 5 Enterable terraced slate-roofed valley townhouses stepping around the thermal plaza!
    for (const [asset, ox, oz, lbl] of [
      ['kit_occitan_ostal_b', 11.4, 3.6, 'Ax Wool-Factor Townhouse'],
      ['kit_occitan_ostal_b', 14.8, -5.8, 'East Gorge Townhouse'],
      ['kit_occitan_ostal_a', 6.8, -14.8, 'North Spring Ostal'],
      ['kit_occitan_ostal_b', -7.4, -14.4, 'Cobbler Alley Ostal'],
      ['kit_occitan_ostal_a', -11.4, 5.2, 'Quay Bath Ostal'],
    ] as Array<[string, number, number, string]>) {
      if (ctx.rivers.waterDist(s.x + ox, s.z + oz) > 4.5) {
        const axH = placeInst(ctx, asset, s.x + ox, s.z + oz, yawToward(s.x + ox, s.z + oz, s.x, s.z), 1.0, 'ax_les_thermes', lbl, { registerDoorway: true, padY: hA, registerChimney: true });
        connectDoorToTarget(ctx, axH, s.x, s.z, 4, 1.4);
      }
    }
    placeBatch(ctx, s.x, s.z, 'ax_les_thermes', [
      ['kit_market_stall_blue', -6.8, 5.8, 0.7, 0.96, 'Ax Wool & Spice Stall', { occRadius: 1.35 }],
      ['terrain_stone_well', 7.2, 5.6, -0.4, 0.98, 'Ax Warm Spring Well', { occRadius: 1.05 }],
      ['prop_street_lantern_bench', -4.8, 0.8, Math.PI / 2, 0.94, undefined, { occRadius: 0.9 }],
      ['prop_street_lantern_bench', 4.8, 0.8, -Math.PI / 2, 0.94, undefined, { occRadius: 0.9 }],
      ['terrain_hay_cart', -4.2, -3.4, 0.4, 0.88, undefined, { occRadius: 1.2 }],
      ['terrain_road_signpost', 0.4, 8.8, 0.0, 1.0, 'Ax-les-Thermes Signpost', { occRadius: 0.8 }],
      ['npc_merchant_peddler', -3.6, 4.6, 0.5, 1.0, 'Catalan Wool Merchant', { occRadius: 0.7 }],
      ['npc_villager_woman', 4.4, 3.4, -0.6, 1.0, 'Sibille d’Ax (Bath Attendant)', { skipOcc: true }],
      ['npc_city_guard', 5.4, -2.0, -0.8, 1.0, 'Ax Bridge Watchman', { skipOcc: true }],
      ['animal_shepherd_dog', -2.8, -3.2, 0.4, 1.0, 'Thermal Plaza Hound', { skipOcc: true }],
    ]);
    // Register steam puffs rising from the warm Bassin des Ladres thermal pool!
    ctx.chimneys.push([s.x - 1.2, hA + 0.6, s.z + 0.2], [s.x + 1.2, hA + 0.6, s.z + 1.4]);
    ctx.lightAnchors.push({ hex: 0xffb454, x: s.x, y: hA + 3.0, z: s.z - 2.0, intensity: 18, dist: 22, flicker: true });
    addPickup(ctx, { id: 'pk_ore_ax', zone: 'overworld', region: 'ax_les_thermes', kind: 'ore', x: s.x + 9.4, z: s.z + 7.8, label: 'Ariège Valley Iron Ore', itemId: 'mat_ariege_iron_ore', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 6.0);
    s.gates = [[s.x, s.z - 19.0], [s.x + 17.5, s.z + 1.5], [s.x - 16.5, s.z - 4.0]];
  }

  // 09. High Shepherd Passes — Towering Three-Sided Snow-Streaked Glacial Cirque, Closed Circular Sheepfold & Rear Karst Cavern
  {
    const s = sites.shepherd_passes, hP = clamp(Math.round(s.h * 2) / 2, 24.0, 74.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hP, 14.5, 28.0, ctx.rivers, ctx.padLock);
    for (let gz = Math.round(s.z - 28); gz <= Math.round(s.z + 2); gz++) {
      for (let gx = Math.round(s.x - 28); gx <= Math.round(s.x + 28); gx++) {
        const d = Math.hypot(gx - s.x, gz - s.z);
        if (d >= 16.0 && d <= 27.0 && ctx.tileType[gz * ctx.W + gx] !== 8) ctx.tileType[gz * ctx.W + gx] = 7;
      }
    }
    paintTileDisc(ctx, s.x, s.z, 8.8, 1, true);
    placeFramingGrove(ctx, 'shepherd_passes', s.x, s.z, 22, 46, 34, 0.14);
    const p1Yaw = yawToward(s.x - 1.2, s.z - 11.2, s.x, s.z);
    const p1 = placeInst(ctx, 'kit_limestone_cave_den', s.x - 1.2, s.z - 11.2, p1Yaw, 1.18, 'shepherd_passes', 'Frostwind Karst Caverns (Dungeon)', { occRadius: 2.6, padY: hP });
    paintTileDisc(ctx, p1.x + Math.sin(p1Yaw) * 2.8, p1.z + Math.cos(p1Yaw) * 2.8, 2.5, 5, true);
    ctx.hearthCoords.set(1, [p1.x, p1.y + 1.8, p1.z]);
    ctx.lightAnchors.push({ hex: 0x7dd3fc, x: +(p1.x + Math.sin(p1Yaw) * 2.2).toFixed(2), y: +(p1.y + 2.2).toFixed(2), z: +(p1.z + Math.cos(p1Yaw) * 2.2).toFixed(2), intensity: 11, dist: 12, flicker: false });
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_abandoned_shepherd_hut', s.x - 8.8, s.z - 4.8, yawToward(s.x - 8.8, s.z - 4.8, s.x, s.z), 1.32, 'shepherd_passes', 'Abandoned Shepherd Hut', { ...dr, padY: hP }), s.x, s.z, 5);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_cheesemaker_bothy', s.x - 8.6, s.z + 3.2, yawToward(s.x - 8.6, s.z + 3.2, s.x - 2.2, s.z + 6.2), 1.28, 'shepherd_passes', "Summer Cheese-Maker's Bothy", { ...dr, padY: hP }), s.x - 2.2, s.z + 6.2, 5);
    // 100% closed 10-sided circular dry-stone sheepfold right in the center of the glacial basin!
    placeClosedWallLoop(wh, {
      points: makeRingPoints(s.x + 1.4, s.z + 1.0, 5.2, 5.0, 10, Math.PI * 0.4), closed: true,
      wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'shepherd_passes', padY: hP,
      gates: [{ edge: 0, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.75, scale: 0.92, roadTile: 5 }],
    });
    placeInst(ctx, 'terrain_cliff_arch', s.x - 0.5, s.z + 11.4, 0.1, 1.24, 'shepherd_passes', 'High Pass Natural Limestone Arch', { skipOcc: true });
    ctx.occ.addClearBox(s.x - 0.5, s.z + 11.4, 0.1, 4.4, 2.8, 'arch');
    placeInst(ctx, 'kit_standing_stone_ring', s.x + 7.8, s.z - 4.2, 0.3, 1.05, 'shepherd_passes', 'Ancient Shepherd Cairn Ring', { skipOcc: true });
    placeBlightedSnagNear(ctx, s.x + 7.8, s.z - 4.2, 3.4, 2.6, 'shepherd_passes', 'Hearth-Blighted Alpine Snag');
    placeBatch(ctx, s.x, s.z, 'shepherd_passes', [
      ['terrain_loot_chest', -6.8, -8.8, 0.55, 1.0, "Shepherd's Hidden Cache", { occRadius: 0.9 }],
      ['npc_villager_man', -3.4, 4.4, -0.8, 1.0, 'Stranded Alpine Shepherd', { occRadius: 0.7 }],
      ['npc_villager_man', -4.2, -1.4, -1.1, 1.0, 'Guillaume Baille (Shepherd)', { skipOcc: true }],
      ['npc_sheep_flock', 1.4, 1.0, -0.4, 1.0, 'Surviving Alpine Flock', { skipOcc: true }],
      ['npc_sheep_flock', 3.0, 0.2, 0.6, 0.96, 'Alpine Ewe', { skipOcc: true }],
      ['animal_shepherd_dog', 0.4, 2.2, -0.5, 1.0, 'Alpine Flock Patou', { skipOcc: true }],
      ['animal_mountain_goat', 9.2, 6.6, 0.4, 1.0, 'High Pass Izard', { skipOcc: true }],
      ['animal_mountain_goat', 8.6, -7.2, -0.8, 1.0, 'Ridge Horned Goat', { skipOcc: true }],
      ['enemy_giant_spider', 6.8, -2.6, 0.7, 1.0, 'Limestone Den Web-Spinner', { skipOcc: true }],
      ['enemy_dire_wolf', -3.6, 7.4, 0.2, 1.0, 'Alpha Pyrenean Dire Wolf', { occRadius: 0.8 }],
      ['enemy_dire_wolf', 8.4, 2.2, -0.5, 0.98, 'Pack Dire Wolf', { occRadius: 0.8 }],
      ['enemy_dire_wolf', -9.2, 7.8, 0.9, 0.98, 'Stalking Dire Wolf', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_herb_lavender_1', zone: 'overworld', region: 'shepherd_passes', kind: 'herb', x: s.x + 7.2, z: s.z + 4.6, label: 'Frost-Lavender Clump', itemId: 'mat_frost_lavender', qty: 2 });
    s.spawnX = Math.round(s.x - 1.5); s.spawnZ = Math.round(s.z + 7.2);
    s.gates = [[s.x - 0.5, s.z + 15.5]];
  }

  // 10. Whispering Pine Crossroads — Sunlit Level Forest Glade (ZERO crater pit!), Oval-Fenced Cabin Knoll, Campfire Benches & Mossy Cave Bluff
  {
    const s = sites.pine_crossroads, hX = clamp(Math.round(s.h * 2) / 2, 8.0, 48.0);
    const campX = s.x + 2.4, campZ = s.z + 7.2, h2X = s.x + 9.2, h2Z = s.z - 2.6, cabX = s.x - 8.8, cabZ = s.z - 6.8;
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hX, 17.5, 24.0, ctx.rivers, ctx.padLock);
    flattenDisc(ctx.height, ctx.W, ctx.D, cabX, cabZ, hX + 1.5, 7.6, 5.4, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 5.0, 5, true);
    placeFramingGrove(ctx, 'pine_crossroads', s.x, s.z, 15, 38, 46, 0.24);
    // Oval closed dry-stone fence around raised Forester Cabin knoll!
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_forester_cabin', cabX, cabZ, yawToward(cabX, cabZ, s.x, s.z), 1.22, 'pine_crossroads', "Forester's Cabin", { ...dr, padY: hX + 1.4 }), s.x, s.z, 5);
    placeClosedWallLoop(wh, {
      points: makeRingPoints(cabX, cabZ, 7.2, 6.0, 10, 0.25), closed: true,
      wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'pine_crossroads', padY: hX + 1.4,
      gates: [{ edge: 1, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 2.35, scale: 1.0, roadTile: 5 }],
    });
    // Raised rocky knoll under Forester Cabin + mossy forested bluff behind Smugglers' Root-Warren (ZERO repeating cliff stamps!)
    placeInst(ctx, 'prop_woodpile_shed', cabX + 4.2, cabZ - 2.6, -0.4, 0.92, 'pine_crossroads', undefined, { padY: hX + 1.4, occRadius: 1.0 });
    // South wayside campfire with naturally spaced benches + brigand camp & mossy cliff cave
    placeBatch(ctx, campX, campZ, 'pine_crossroads', [
      ['prop_campfire_traveler', 0, 0, 0.2, 1.0, 'Crossroads Traveler Campfire', { occRadius: 0.95 }],
      ['terrain_camp_tent', 5.8, -1.2, -1.2, 1.0, 'Brigand Command Tent', { occRadius: 1.7 }],
      ['kit_spike_barricade', 4.2, 2.2, 0.35, 0.95, undefined, { occRadius: 1.2 }],
      ['terrain_loot_chest', 6.4, 1.6, -0.8, 1.0, 'Stolen Tavern Strongbox', { occRadius: 0.9 }],
    ]);
    placeBatch(ctx, s.x, s.z, 'pine_crossroads', [
      ['kit_watch_chapel_knoll', 6.6, -11.8, -0.5, 1.02, 'Ruined Crossroads Chapel', { occRadius: 2.3 }],
      ['terrain_merchant_wagon', -4.2, 6.2, 0.5, 1.0, 'Overturned Wine Wagon', { occRadius: 1.7 }],
      ['terrain_road_signpost', -1.8, 2.2, 0.4, 1.0, 'Crossroads Signpost', { occRadius: 0.8 }],
      ['kit_cliff_watch_cairn', 2.4, 2.2, 0, 0.72, 'Crossroads Boundary Cairn', { occRadius: 0.8 }],
    ]);
    const p2Yaw = yawToward(h2X, h2Z, s.x, s.z);
    const p2 = placeInst(ctx, 'kit_limestone_cave_den', h2X, h2Z, p2Yaw, 1.08, 'pine_crossroads', "Smugglers' Root-Warren (Dungeon)", { occRadius: 2.5, padY: hX });
    paintTileDisc(ctx, p2.x + Math.sin(p2Yaw) * 2.8, p2.z + Math.cos(p2Yaw) * 2.8, 2.4, 5, true);
    ctx.hearthCoords.set(2, [p2.x, p2.y + 1.8, p2.z]);
    ctx.lightAnchors.push({ hex: 0xf59e0b, x: +(p2.x + Math.sin(p2Yaw) * 2.2).toFixed(2), y: +(p2.y + 2.2).toFixed(2), z: +(p2.z + Math.cos(p2Yaw) * 2.2).toFixed(2), intensity: 11, dist: 11, flicker: true });
    placeBlightedSnagNear(ctx, h2X, h2Z, 3.4, -2.8, 'pine_crossroads', 'Warren Blighted Snag');
    placeInst(ctx, 'npc_villager_man', cabX + 3.4, cabZ + 3.4, 0.7, 1.0, 'pine_crossroads', 'Forest Woodcutter', { skipOcc: true });
    placeInst(ctx, 'enemy_brigand', campX + 3.2, campZ - 0.8, -1.2, 1.04, 'pine_crossroads', 'Highway Brigand Cutthroat', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', campX + 4.4, campZ + 2.6, -0.8, 1.0, 'pine_crossroads', 'Brigand Crossbowman', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', s.x + 5.6, s.z - 8.6, -0.5, 1.0, 'pine_crossroads', 'Chapel Sniper Crossbowman', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_wild_boar', s.x - 5.4, s.z + 9.2, 0.4, 1.0, 'pine_crossroads', 'Pyrenean Great Boar', { occRadius: 0.85 });
    placeInst(ctx, 'animal_red_deer', s.x - 11.0, s.z + 2.0, 0.6, 1.0, 'pine_crossroads', 'Whispering Pine Stag', { skipOcc: true });
    placeInst(ctx, 'animal_red_squirrel', s.x - 6.0, s.z + 6.4, 0.3, 1.0, 'pine_crossroads', 'Pine Red Squirrel', { skipOcc: true });
    placeInst(ctx, 'animal_wood_spider', s.x + 6.0, s.z - 9.0, -0.4, 1.0, 'pine_crossroads', 'Chapel Wood Spider', { skipOcc: true });
    addPickup(ctx, { id: 'pk_cask_gaston', zone: 'overworld', region: 'pine_crossroads', kind: 'cask', x: s.x - 2.4, z: s.z + 5.2, label: "Gaston's Mulled-Wine Cask", itemId: 'qst_gaston_cask', qty: 1 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 1.2);
    s.gates = [[s.x, s.z + 1.2]];
  }

  // 13. Weeping River Shrine — Twin 3D Cliff Waterfalls, Emerald Plunge Pool, Stepping Stones, Elevated Bluff Chapel & Cliff Grotto
  {
    const s = sites.river_shrine, hR = clamp(Math.round(s.h * 2) / 2, 4.5, 22.0);
    const sx = s.x + 7.5, sz = s.z - 1.5;
    const h4X = s.x + 3.6, h4Z = s.z + 5.8, p4Yaw = yawToward(h4X, h4Z, sx, s.z + 2.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, sx, sz, hR, 14.5, 30.0, ctx.rivers, ctx.padLock);
    flattenDisc(ctx.height, ctx.W, ctx.D, sx - 2.0, sz + 20.0, hR + 1.2, 14.0, 26.0, ctx.rivers, ctx.padLock, 0.80);
    paintTileRect(ctx, s.x + 1.0, s.z - 16.5, 17.0, 5.5, 7);
    paintTileDisc(ctx, sx, sz, 7.2, 6, true);
    const sanc = placeInst(ctx, 'bldg_weeping_river_sanctum', sx, s.z - 4.8, yawToward(sx, s.z - 4.8, sx, s.z + 1.5), 1.26, 'river_shrine', 'Weeping River Sanctum', { ...dr, padY: hR });
    connectDoorToTarget(ctx, sanc, sx, s.z + 1.5, 6);
    // 100% closed stone precinct wall enclosing the Weeping River Sanctum & weeping willows on the elevated eastern bluff!
    placeClosedWallLoop(wh, {
      points: [[s.x + 1.8, s.z - 9.8], [s.x + 13.2, s.z - 9.8], [s.x + 13.2, s.z + 0.8], [s.x + 1.8, s.z + 0.8]],
      closed: true, wallAsset: 'kit_drystone_wall_seg', wallHalfSpan: 2.12, cornerAsset: 'kit_drystone_corner_pier', region: 'river_shrine', padY: hR,
      gates: [{ edge: 2, t: 0.5, asset: 'kit_drystone_paddock_gate', clearHalfW: 1.85, scale: 0.96, roadTile: 6 }],
    });
    // Forested gorge mountain hills framing Weeping River Shrine (strictly clear of the river channel & plunge pool — ZERO rock dams!)
    placeFramingGrove(ctx, 'river_shrine', sx, sz, 18, 44, 38, 0.25);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_ferryman_tollhouse', s.x + 13.4, s.z + 6.4, yawToward(s.x + 13.4, s.z + 6.4, sx, s.z + 2.5), 1.20, 'river_shrine', "Ferryman's Tollhouse", { ...dr, padY: hR }), sx, s.z + 2.5, 6);
    const p4 = placeInst(ctx, 'kit_limestone_cave_den', h4X, h4Z, p4Yaw, 1.08, 'river_shrine', 'Drowned River Grotto (Dungeon)', { occRadius: 2.4, padY: hR });
    placeInst(ctx, 'kit_limestone_cliff_face', h4X - 2.6, h4Z, p4Yaw, 1.08, 'river_shrine', undefined, { yOverride: hR - 1.4, skipOcc: true });
    paintTileDisc(ctx, p4.x + Math.sin(p4Yaw) * 2.8, p4.z + Math.cos(p4Yaw) * 2.8, 2.4, 5, true);
    ctx.hearthCoords.set(4, [p4.x, p4.y + 1.8, p4.z]);
    ctx.lightAnchors.push({ hex: 0x38bdf8, x: +(p4.x + Math.sin(p4Yaw) * 2.2).toFixed(2), y: +(p4.y + 2.2).toFixed(2), z: +(p4.z + Math.cos(p4Yaw) * 2.2).toFixed(2), intensity: 11, dist: 12, flicker: false });
    placeInst(ctx, 'terrain_loot_chest', s.x + 3.8, s.z - 0.8, 0.8, 1.0, 'river_shrine', 'River Sanctum Relic Chest', { occRadius: 0.9 });
    const rs = ctx.rivers.nearestSample(s.x, s.z, 'trib').sample, rwy = rs.y;
    const dLen = Math.hypot(s.x - rs.x, s.z - rs.z) || 1, ux = (s.x - rs.x) / dLen, uz = (s.z - rs.z) / dLen;
    const pierX = rs.x + ux * (rs.w - 0.75), pierZ = rs.z + uz * (rs.w - 0.75);
    const pierShoreX = rs.x + ux * (rs.w + 1.5), pierShoreZ = rs.z + uz * (rs.w + 1.5), pierBankY = rwy + 0.34;
    // Gentle 26m boat-landing curve from south of Tollhouse plaza down to Ferryman Timber Pier shore abutment (<= 0.28m/tile!)
    const pierPts: Array<[number, number, number]> = [
      [sx, s.z + 11.5, hR],
      [sx - 4.5, s.z + 13.0, lerp(hR, pierBankY, 0.35)],
      [pierShoreX + 2.5, pierShoreZ + 5.0, lerp(hR, pierBankY, 0.72)],
      [pierShoreX, pierShoreZ, pierBankY],
    ];
    for (let i = 0; i < pierPts.length - 1; i++) {
      const [ax, az, ah] = pierPts[i], [bx, bz, bh] = pierPts[i + 1];
      for (let k = 0; k <= 18; k++) {
        const t = k / 18, px = lerp(ax, bx, t), pz = lerp(az, bz, t);
        if (ctx.rivers.waterDist(px, pz) < 0.35) continue;
        for (let gz = Math.max(2, Math.floor(pz - 2.4)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 2.4)); gz++) {
          for (let gx = Math.max(2, Math.floor(px - 2.4)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 2.4)); gx++) {
            if (Math.hypot(gx - px, gz - pz) <= 2.2) ctx.padLock[gz * ctx.W + gx] = 0;
          }
        }
        gradeBridgeAbutment(ctx, px, pz, lerp(ah, bh, t), 2.3, 4.8, true, true);
        paintRoadDisc(ctx, px, pz, 1.65, 5, true);
      }
    }
    placeInst(ctx, 'prop_wooden_dock_pier', pierX, pierZ, Math.atan2(uz, -ux), 1.05, 'river_shrine', 'Ferryman Timber Pier', { yOverride: +(pierBankY - 0.437 * 1.05 + 0.04).toFixed(3), occRadius: 2.2 });
    ctx.pierInfo = { pierX, pierZ, shoreX: pierShoreX, shoreZ: pierShoreZ, bankY: pierBankY, sx, sz: s.z, hR };
    placeInst(ctx, 'terrain_river_rowboat', rs.x + ux * (rs.w - 1.1) + rs.tx * 2.2, rs.z + uz * (rs.w - 1.1) + rs.tz * 2.2, Math.atan2(rs.tx, rs.tz), 1.0, 'river_shrine', 'Moored River Rowboat', { yOverride: rwy - 0.04, skipOcc: true });
    const fordX = rs.x + rs.tx * 4.2, fordZ = rs.z + rs.tz * 4.2, fordYaw = Math.atan2(-rs.nz, rs.nx);
    for (const side of [-1, 1]) {
      const fx = fordX + rs.nx * side * (rs.w + 1.0), fz = fordZ + rs.nz * side * (rs.w + 1.0);
      if (ctx.rivers.waterDist(fx, fz) >= 0.25) gradeBridgeAbutment(ctx, fx, fz, rwy + 0.24, 2.0, 4.8, true, true);
    }
    placeInst(ctx, 'kit_stepping_stone_ford', fordX, fordZ, fordYaw, 1.25, 'river_shrine', 'Emerald Plunge Stepping Stones', { yOverride: rwy - 0.06, skipOcc: true });
    for (const [wx, wz] of [[3.0, -8.2], [12.0, -8.0], [3.2, -1.0]] as Array<[number, number]>) placeInst(ctx, 'kit_weeping_willow_tree', s.x + wx, s.z + wz, 0.4, 0.98, 'river_shrine', 'Weeping Sanctuary Willow', { occRadius: 1.5 });
    placeBatch(ctx, sx, s.z + 2.5, 'river_shrine', [
      ['npc_villager_man', 1.2, 1.4, -0.6, 1.0, 'Old River Ferryman', { skipOcc: true }],
      ['npc_villager_woman', -1.8, 2.2, 0.5, 1.0, 'Pilgrim Ermengarde', { skipOcc: true }],
      ['animal_red_deer', 4.4, -4.6, -0.7, 1.0, 'Riverbank Red Stag', { skipOcc: true }],
      ['animal_red_squirrel', -2.2, -4.6, 0.6, 1.0, 'Sanctum Red Squirrel', { skipOcc: true }],
      ['enemy_river_wraith', 2.2, -1.8, -0.5, 0.98, 'Mistbound Spirit', { occRadius: 0.8 }],
    ]);
    s.spawnX = Math.round(sx); s.spawnZ = Math.round(s.z + 2.5);
    s.gates = [[s.x + 8.5, s.z + 13.5]];
  }

  // 15. Sunken Abbey of Sainte-Croix — Waterfall-Rimmed Sculpted Mountain Hollow, Closed Stone-Iron Wall, Gothic Rose-Window Nave, Cloister & Flush Cliff Crypt
  {
    const s = sites.sunken_abbey, hAb = clamp(Math.round(s.h * 2) / 2, 22.0, 64.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hAb, 17.5, 28.0, ctx.rivers, ctx.padLock);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x + 1.0, s.z + 22.0, hAb - 0.4, 12.0, 24.0, ctx.rivers, ctx.padLock, 0.82);
    for (let gz = Math.round(s.z - 26); gz <= Math.round(s.z + 4); gz++) {
      for (let gx = Math.round(s.x - 26); gx <= Math.round(s.x + 26); gx++) {
        const d = Math.hypot(gx - s.x, gz - s.z);
        if (d >= 17.0 && d <= 26.0 && ctx.tileType[gz * ctx.W + gx] !== 8) ctx.tileType[gz * ctx.W + gx] = 7;
      }
    }
    paintTileDisc(ctx, s.x, s.z, 12.2, 6, true);
    placeClosedWallLoop(wh, {
      points: [[s.x - 14.5, s.z - 12.2], [s.x + 14.5, s.z - 12.2], [s.x + 15.2, s.z + 11.4], [s.x - 15.2, s.z + 11.4]],
      closed: true, wallAsset: 'kit_abbey_precinct_wall', wallHalfSpan: 2.24, cornerAsset: 'kit_castrum_round_turret', cornerScale: 0.68,
      region: 'sunken_abbey', padY: hAb,
      gates: [{ edge: 2, t: 0.52, asset: 'kit_abbey_gatehouse', clearHalfW: 2.45, scale: 1.0, label: 'Sainte-Croix Abbey Gatehouse', roadTile: 6 }],
    });
    placeFramingGrove(ctx, 'sunken_abbey', s.x, s.z, 22, 46, 42, 0.24);
    const h6X = s.x + 7.2, h6Z = s.z - 9.4;
    placeBatch(ctx, s.x, s.z, 'sunken_abbey', [
      ['kit_abbey_ruined_nave', -3.2, -5.8, 0, 1.0, 'Sainte-Croix Ruined Gothic Nave', { padY: hAb, occRadius: 4.2 }],
      ['kit_abbey_cloister_arcade', -3.8, 2.4, 0, 1.02, 'Sunken Abbey Cloister Arcade', { padY: hAb, occRadius: 3.9 }],
      ['terrain_stone_well', -3.8, 2.4, 0, 0.85, 'Cloister Herb Garth Well', { skipOcc: true }],
      ['terrain_abbey_graves', 6.4, 2.6, 0.15, 1.06, 'Abbey Cemetery & Sarcophagus', { occRadius: 1.6 }],
      ['terrain_abbey_graves', 10.2, 5.4, -0.25, 1.04, 'Cloister Graveyard Stones', { occRadius: 1.6 }],
      ['kit_river_cascade_falls', -17.2, -2.5, Math.PI / 2, 1.25, 'Abbey West Rim Waterfall', { yOverride: hAb + 1.2, skipOcc: true }],
      ['kit_river_cascade_falls', 17.2, -2.5, -Math.PI / 2, 1.25, 'Abbey East Rim Waterfall', { yOverride: hAb + 1.2, skipOcc: true }],
    ]);
    const p6Yaw = yawToward(h6X, h6Z, s.x + 3.5, s.z + 6.2);
    const p6 = placeInst(ctx, 'kit_cliff_crypt_grate', h6X, h6Z, p6Yaw, 1.04, 'sunken_abbey', 'Undercroft of Sainte-Croix (Dungeon)', { occRadius: 2.2, padY: hAb });
    placeInst(ctx, 'kit_limestone_cliff_face', p6.x - Math.sin(p6Yaw) * 1.9, p6.z - Math.cos(p6Yaw) * 1.9, p6Yaw, 1.15, 'sunken_abbey', undefined, { skipOcc: true });
    ctx.hearthCoords.set(6, [p6.x, p6.y + 1.8, p6.z]);
    ctx.lightAnchors.push({ hex: 0x9b6be8, x: +(p6.x + Math.sin(p6Yaw) * 1.15).toFixed(2), y: +(p6.y + 1.15).toFixed(2), z: +(p6.z + Math.cos(p6Yaw) * 1.15).toFixed(2), intensity: 2.4, dist: 5.4, flicker: true });
    placeBlightedSnagNear(ctx, h6X, h6Z, 5.0, 2.0, 'sunken_abbey', 'Abbey Hearth Blighted Snag');
    placeBatch(ctx, s.x, s.z, 'sunken_abbey', [
      ['terrain_loot_chest', 2.4, -4.6, -1.2, 1.0, "Abbot's Reliquary Chest", { occRadius: 0.9 }],
      ['enemy_abbey_penitent', 2.2, 1.4, 0.4, 1.04, 'Risen Abbey Penitent Captain', { occRadius: 0.8 }],
      ['enemy_abbey_penitent', 6.4, -2.2, -0.6, 1.0, 'Cursed Cloister Knight', { occRadius: 0.8 }],
      ['enemy_skeletal_miner', 1.8, 5.2, 0.2, 0.98, 'Risen Grave-Digger', { occRadius: 0.8 }],
      ['enemy_giant_spider', -0.8, -1.2, 0.6, 1.0, 'Cloister Web-Spinner', { skipOcc: true }],
      ['animal_wood_spider', 9.6, 1.6, -0.7, 1.0, 'Graveyard Wood Spider', { skipOcc: true }],
      ['animal_town_rat', 4.2, 6.2, 0.4, 1.0, 'Crypt Rat', { skipOcc: true }],
    ]);
    // Enterable intact slate-roofed Abbey Scriptorium tucked beside the cloister
    const sacCands: Array<[number, number]> = [[s.x - 10.8, s.z + 7.4], [s.x + 10.8, s.z - 2.8], [s.x - 10.6, s.z + 3.8]];
    for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; sacCands.push([s.x + Math.cos(ang) * 10.8, s.z + Math.sin(ang) * 10.8]); }
    for (const [ax, az] of sacCands) {
      if (ax < 8 || ax > ctx.W - 8 || az < 8 || az > ctx.D - 8 || ctx.rivers.waterDist(ax, az) < 4.5 || ctx.roadDist[Math.round(az) * ctx.W + Math.round(ax)] < 2.2 || ctx.occ.overlaps(ax, az, 2.6)) continue;
      const ayaw = yawToward(ax, az, s.x + 1.5, s.z + 5.0);
      connectDoorToTarget(ctx, placeInst(ctx, 'bldg_weeping_river_sanctum', ax, az, ayaw, 1.24, 'sunken_abbey', 'Abbey Scriptorium & Sacristy', { registerDoorway: true, occRadius: 2.6, padY: hAb }), s.x + 1.5, s.z + 5.0, 6, 1.4);
      break;
    }
    s.spawnX = Math.round(s.x + 1.5); s.spawnZ = Math.round(s.z + 7.2);
    s.gates = [[s.x + 0.5, s.z + 15.5]];
  }

  // 16. Watchtower Ridge — Proud Sheer Crag Promontory, Chasm Stone Viaduct Bridge Aligned Dead-Center to SW Bastion Gatehouse & Straight Causeway
  {
    const s = sites.watchtower_ridge, hW = clamp(Math.round(s.h * 2) / 2 + 8.0, 40.0, 82.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hW, 13.8, 20.0, ctx.rivers, ctx.padLock);
    const wtRing = makeRingPoints(s.x, s.z, 11.4, 10.8, 8, Math.PI * 0.625);
    const gMidX = (wtRing[0][0] + wtRing[1][0]) * 0.5, gMidZ = (wtRing[0][1] + wtRing[1][1]) * 0.5;
    const outDx = gMidX - s.x, outDz = gMidZ - s.z, outL = Math.hypot(outDx, outDz) || 1;
    const outUx = outDx / outL, outUz = outDz / outL;
    // Align chasm trench, widened viaduct bridge (scale 1.24 for clean 2-tile diagonal walkability) & SW spur abutment dead-center along edge-0 normal!
    const brX = gMidX + outUx * 7.8, brZ = gMidZ + outUz * 7.8, brYaw = Math.atan2(outUz, -outUx);
    gradeBridgeAbutment(ctx, gMidX + outUx * 0.6, gMidZ + outUz * 0.6, hW, 3.6, 3.4, true, false);
    gradeBridgeAbutment(ctx, brX + outUx * 6.8, brZ + outUz * 6.8, hW, 3.8, 12.0, false, false);
    paintTileDisc(ctx, s.x, s.z, 17.5, 7, true);
    paintTileDisc(ctx, s.x, s.z, 10.4, 6, true);
    // Lock NE gatehouse & SW spur bridge abutment lips flat at hW; recess terrain strictly under bridge end ramps (|along| in [4.65, 6.55]) by -0.06m (0 Z-fighting!)
    for (let gz = Math.round(brZ - 12); gz <= Math.round(brZ + 12); gz++) {
      for (let gx = Math.round(brX - 12); gx <= Math.round(brX + 12); gx++) {
        const dx = gx - brX, dz = gz - brZ;
        const along = dx * outUx + dz * outUz, lat = Math.abs(-dx * outUz + dz * outUx);
        if (lat > 3.2) continue;
        const idx = gz * ctx.W + gx;
        if (along >= -8.4 && along <= -6.6) {
          ctx.height[idx] = hW; ctx.padLock[idx] = 2; ctx.tileType[idx] = 6; ctx.roadMask[idx] = 1;
        } else if (along >= 6.6 && along <= 7.4) {
          ctx.height[idx] = hW; ctx.padLock[idx] = 2; ctx.tileType[idx] = 5; ctx.roadMask[idx] = 1;
        } else if (Math.abs(along) >= 4.65 && Math.abs(along) < 6.6 && lat <= 2.4) {
          ctx.height[idx] = hW - 0.06; ctx.padLock[idx] = 2; ctx.tileType[idx] = along < 0 ? 6 : 5; ctx.roadMask[idx] = 1;
        }
      }
    }
    // Carve rocky chasm trench strictly between the two bridge piers (|along| <= 4.65m) so both stone piers stay solidly grounded!
    for (let gz = Math.round(brZ - 11); gz <= Math.round(brZ + 11); gz++) {
      for (let gx = Math.round(brX - 11); gx <= Math.round(brX + 11); gx++) {
        const dx = gx - brX, dz = gz - brZ;
        const along = Math.abs(dx * outUx + dz * outUz), lat = Math.abs(-dx * outUz + dz * outUx);
        if (along > 4.65 || lat > 8.6) continue;
        const uA = along <= 2.3 ? 1 : 0.5 * (1 + Math.cos(((along - 2.3) / 2.35) * Math.PI));
        const uL = lat <= 5.0 ? 1 : 0.5 * (1 + Math.cos(((lat - 5.0) / 3.6) * Math.PI));
        const idx = gz * ctx.W + gx;
        ctx.height[idx] = lerp(ctx.height[idx], hW - 6.8, uA * uL);
        if (uA * uL > 0.25) { ctx.tileType[idx] = 7; ctx.padLock[idx] = 2; }
      }
    }
    // Paint continuous cobbles through the gatehouse & continuous mountain road right onto the SW bridge lip (zero grass gap!)
    for (let d = -9.5; d <= -5.0; d += 1.1) paintRoadDisc(ctx, brX + outUx * d, brZ + outUz * d, 2.35, 6, true);
    for (let d = 5.0; d <= 9.6; d += 1.1) paintRoadDisc(ctx, brX + outUx * d, brZ + outUz * d, 2.25, 5, true);
    placeInst(ctx, 'kit_chasm_stone_bridge', brX, brZ, brYaw, 1.24, 'watchtower_ridge', 'Watchtower Chasm Viaduct Bridge', { yOverride: +(hW - 0.115).toFixed(3), skipOcc: true });
    ctx.occ.addClearBox(brX, brZ, brYaw, 8.0, 2.8, 'bridge');
    // 100% closed octagonal dark-stone crenellated bastion wall + widened square bastion gatehouse for wide 2-tile diagonal A*!
    placeClosedWallLoop(wh, {
      points: wtRing, closed: true,
      wallAsset: 'kit_bastion_dark_wall', wallHalfSpan: 2.22, cornerAsset: 'kit_castrum_round_turret', cornerScale: 0.78,
      region: 'watchtower_ridge', padY: hW,
      gates: [
        { edge: 0, t: 0.5, asset: 'kit_bastion_gatehouse', clearHalfW: 2.88, scale: 1.20, label: 'Watchtower Bastion Gatehouse', roadTile: 6 },
        { edge: 4, t: 0.5, asset: 'kit_castrum_arched_gate', clearHalfW: 2.25, scale: 1.12, label: 'North Ridge Sally-Port', roadTile: 6 },
      ],
    });
    placeFramingGrove(ctx, 'watchtower_ridge', s.x, s.z, 22, 46, 38, 0.20);
    // Central stepped dark-stone beacon plinth with 4 corner braziers + Black Hearth Signal Watchtower seated on deck!
    placeInst(ctx, 'kit_watchtower_beacon_plinth', s.x, s.z - 0.8, 0, 1.06, 'watchtower_ridge', 'Black Hearth Beacon Dais', { padY: hW, skipOcc: true });
    connectDoorToTarget(ctx, placeInst(ctx, 'terrain_watchtower', s.x, s.z - 0.8, 0, 1.24, 'watchtower_ridge', 'Black Hearth Signal Watchtower', { ...dr, padY: hW, yOverride: +(hW + 0.97 * 1.06).toFixed(2) }), s.x, s.z + 6.4, 6);
    placeInst(ctx, 'kit_castellas_timber_stables', s.x - 6.8, s.z - 4.2, Math.PI * 0.35, 0.96, 'watchtower_ridge', 'Bastion Armory Awning', { padY: hW, occRadius: 1.8 });
    const h7X = s.x + 5.8, h7Z = s.z + 3.2, p7Yaw = yawToward(h7X, h7Z, s.x - 1.2, s.z + 5.6);
    const p7 = placeInst(ctx, 'kit_cliff_crypt_grate', h7X, h7Z, p7Yaw, 1.04, 'watchtower_ridge', 'Black Hearth Bastion Vaults (Dungeon)', { occRadius: 2.2, padY: hW });
    placeInst(ctx, 'kit_limestone_cliff_face', p7.x - Math.sin(p7Yaw) * 1.9, p7.z - Math.cos(p7Yaw) * 1.9, p7Yaw, 1.12, 'watchtower_ridge', undefined, { skipOcc: true });
    ctx.hearthCoords.set(7, [p7.x, p7.y + 1.8, p7.z]);
    ctx.lightAnchors.push({ hex: 0xf97316, x: s.x, y: hW + 5.8, z: s.z - 0.8, intensity: 16, dist: 18, flicker: true });
    placeBlightedSnagNear(ctx, h7X, h7Z, 6.0, 4.2, 'watchtower_ridge');
    placeInst(ctx, 'enemy_coven_acolyte', s.x - 4.2, s.z + 3.4, 0.4, 1.0, 'watchtower_ridge', 'Beacon Chanter Acolyte', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', s.x + 3.6, s.z - 4.6, -0.9, 1.0, 'watchtower_ridge', 'Ridge Crossbowman Sentry', { occRadius: 0.8 });
    placeInst(ctx, 'animal_mountain_goat', s.x - 13.0, s.z + 5.0, 0.7, 1.0, 'watchtower_ridge', 'Precipice Izard', { skipOcc: true });
    s.spawnX = Math.round(s.x - 1.5); s.spawnZ = Math.round(s.z + 6.2);
    s.gates = [[brX + outUx * 6.0, brZ + outUz * 6.0]];
  }
}

// Stage 9: Dense Lush Multi-Species Pyrenean Forests, Rocks & Abundant Forest/Mountain Wildlife
function scatterWildernessBiomes(ctx: GeneratorContext): void {
  const { W, D } = ctx;
  const conifers = ['tree_windswept_crag_pine', 'terrain_pine_cluster', 'tree_alpine_cypress', 'tree_tall_larch_gold', 'tree_snow_dusted_spruce'];
  const broadleaf = ['tree_beech_canopy', 'tree_ancient_gnarled_oak', 'tree_crimson_maple', 'terrain_autumn_birch', 'tree_young_birch_sapling_grove', 'tree_blossoming_apple_orchard'];
  const bushes = ['foliage_berry_hawthorn_bush', 'foliage_wild_rose_thicket', 'foliage_woodland_fern_moss_cluster', 'foliage_sunlit_meadow_wildflowers', 'foliage_lavender_herb_patch', 'prop_wildflower_bush_cluster'];
  const meadowRocks = ['rock_ariege_karst_pavement', 'rock_glacier_granite_erratic', 'rock_pasture_fieldstone_tumble', 'rock_sunwarmed_table_slab', 'rock_meadow_cobble_scatter', 'rock_lichen_saddle_boulder', 'rock_flat_stepping_outcrop', 'rock_scree_talus_pile', 'rock_layered_sandstone_bluff', 'rock_dry_wash_boulder_bed', 'rock_mossy_forest_boulders', 'terrain_boulder_outcrop'];
  const forestRocks = ['rock_moss_draped_monolith', 'rock_woodland_stepped_ledges', 'rock_split_mossy_erratic', 'rock_fern_hollow_boulders', 'rock_mossy_forest_boulders', 'rock_glacier_granite_erratic', 'rock_ariege_karst_pavement', 'rock_pasture_fieldstone_tumble', 'rock_meadow_cobble_scatter', 'rock_split_cleft_boulder'];
  const riverRocks = ['rock_waterworn_river_cobbles', 'rock_river_gorge_slabs', 'rock_flat_stepping_outcrop', 'rock_dry_wash_boulder_bed', 'rock_sunwarmed_table_slab', 'rock_meadow_cobble_scatter'];
  const highlandRocks = ['rock_tilted_schist_hogback', 'rock_fractured_dolomite_block', 'rock_quartz_veined_outcrop', 'rock_weathered_alpine_cairn_tor', 'rock_overhanging_ledge_shelter', 'rock_jagged_slate_ridge', 'rock_split_cleft_boulder', 'rock_scree_talus_pile', 'rock_layered_sandstone_bluff', 'rock_lichen_saddle_boulder', 'rock_limestone_spire_crag'];
  const alpineRocks = ['rock_snow_capped_alpine_tor', 'rock_frost_shattered_crag', 'rock_weathered_alpine_cairn_tor', 'rock_fractured_dolomite_block', 'rock_limestone_spire_crag', 'rock_jagged_slate_ridge', 'rock_split_cleft_boulder', 'rock_quartz_veined_outcrop', 'rock_tilted_schist_hogback'];
  const canPlaceWild = (x: number, z: number, r: number, minWaterPad: number, minRoadPad: number, maxSlopeDelta: number): boolean => {
    if (x < 6 || x > W - 6 || z < 6 || z > D - 6) return false;
    const idx = Math.round(z) * W + Math.round(x), tt = ctx.tileType[idx];
    if (tt === 8 || tt === 4 || tt === 5 || tt === 6 || tt === 3 || tt === 10) return false;
    const h = getH(ctx, x, z), wy = ctx.rivers.waterYGrid[idx];
    if (h < wy + 0.45 || h > 96.0 || ctx.rivers.waterDist(x, z) < r + minWaterPad + 0.4 || ctx.roadDist[idx] < r + minRoadPad + 0.55) return false;
    let minH = h, maxH = h;
    const dDiag = r * 0.75;
    for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r], [dDiag, dDiag], [-dDiag, dDiag], [dDiag, -dDiag], [-dDiag, -dDiag]] as Array<[number, number]>) {
      const px = clamp(x + dx, 1, W - 2), pz = clamp(z + dz, 1, D - 2), pIdx = Math.round(pz) * W + Math.round(px), ptt = ctx.tileType[pIdx];
      if (ctx.rivers.waterDist(px, pz) < 1.5 || ctx.roadDist[pIdx] < 1.35 || ptt === 8 || ptt === 4 || ptt === 5 || ptt === 6 || ptt === 3) return false;
      const ph = getH(ctx, px, pz);
      if (ph < minH) minH = ph; if (ph > maxH) maxH = ph;
    }
    return maxH - minH <= maxSlopeDelta && !ctx.occ.overlaps(x, z, r, 0.25);
  };
  // 1. Dense lush Pyrenean conifer & broadleaf forests (~16,800 trees on valleys, passes & plateaus — ZERO trees on rock cliffs!)
  for (let attempt = 0, n = 0; attempt < 165000 && n < 16800; attempt++) {
    const x = 10 + ctx.rng() * (W - 20), z = 10 + ctx.rng() * (D - 20);
    const grove = fbm2(x / 48, z / 48, ctx.seed + 911, 3);
    if (grove < 0.22 && ctx.rng() > 0.30) continue;
    const h = getH(ctx, x, z);
    let asset: string;
    const darkEvergreens = ['tree_alpine_cypress', 'terrain_pine_cluster', 'tree_windswept_crag_pine'];
    const deepBroadleaf = ['tree_beech_canopy', 'tree_ancient_gnarled_oak', 'tree_young_birch_sapling_grove'];
    const autumnAccents = ['terrain_autumn_birch', 'tree_tall_larch_gold', 'tree_crimson_maple'];
    if (h >= 64.0) asset = ctx.rng() < 0.72 ? 'tree_snow_dusted_spruce' : 'tree_windswept_crag_pine';
    else if (h >= 28.0) asset = ctx.rng() < 0.80 ? darkEvergreens[Math.floor(ctx.rng() * 3)] : autumnAccents[Math.floor(ctx.rng() * 2)];
    else if (z > 320 && x < 380 && ctx.rng() < 0.08) asset = 'tree_blossoming_apple_orchard';
    else if (fbm2(x / 58, z / 58, ctx.seed + 1103, 2) > 0.62 && ctx.rng() < 0.55) asset = autumnAccents[Math.floor(ctx.rng() * 3)];
    else if (ctx.rng() < 0.58) asset = darkEvergreens[Math.floor(ctx.rng() * 3)];
    else asset = deepBroadleaf[Math.floor(ctx.rng() * 3)];
    const scale = 0.86 + ctx.rng() * 0.38, fp = getModelFootprint(asset, scale), r = Math.max(fp.hx, fp.hz) * 0.68;
    if (!isTreeCliffFree(ctx, x, z, r) || !canPlaceWild(x, z, r, 1.5, 1.45, 1.75)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, h >= 36 ? 'wild_mountains' : 'wild_forest', undefined, { occRadius: r });
    n++;
  }
  for (let i = 6, n = 0; i < ctx.rivers.all.length - 6 && n < 56; i += 16) {
    const s = ctx.rivers.all[i], side = ctx.rng() < 0.5 ? 1 : -1;
    const wx = s.x + s.nx * side * (s.w + 3.6), wz = s.z + s.nz * side * (s.w + 3.6);
    const r = Math.max(getModelFootprint('kit_weeping_willow_tree', 1).hx, getModelFootprint('kit_weeping_willow_tree', 1).hz);
    if (!isTreeCliffFree(ctx, wx, wz, r) || !canPlaceWild(wx, wz, r, 1.6, 2.2, 1.6)) continue;
    placeInst(ctx, 'kit_weeping_willow_tree', wx, wz, ctx.rng() * Math.PI * 2, 0.95 + ctx.rng() * 0.16, 'wild_flora', undefined, { occRadius: r });
    n++;
  }
  // 2. Dense woodland undergrowth, ferns, heather bushes & fallen logs (~1,800 — ZERO bushes on rock cliffs!)
  for (let attempt = 0, n = 0; attempt < 24000 && n < 1800; attempt++) {
    const x = 10 + ctx.rng() * (W - 20), z = 10 + ctx.rng() * (D - 20);
    const asset = ctx.rng() < 0.12 ? 'prop_fallen_log_stump' : bushes[Math.floor(ctx.rng() * bushes.length)];
    const scale = 0.85 + ctx.rng() * 0.28, fp = getModelFootprint(asset, scale), r = Math.max(0.70, Math.max(fp.hx, fp.hz) * 0.85);
    if (!isTreeCliffFree(ctx, x, z, r * 0.65) || !canPlaceWild(x, z, r, 1.4, 1.35, 1.45)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, 'wild_flora', undefined, { occRadius: r });
    n++;
  }
  // 3. Rich rock variety (>= 26 distinct types, <= 10% max share, zero identical rock pairs within 28m!)
  const placedRocks: Array<{ x: number; z: number; asset: string }> = [];
  const rockCounts = new Map<string, number>();
  const maxPerRock = 50;
  for (let attempt = 0, n = 0; attempt < 16000 && n < 680; attempt++) {
    const x = 10 + ctx.rng() * (W - 20), z = 10 + ctx.rng() * (D - 20), h = getH(ctx, x, z);
    const tt = ctx.tileType[Math.round(z) * W + Math.round(x)];
    const pool = h >= 44.0 ? alpineRocks : ctx.rivers.waterDist(x, z) < 14 ? riverRocks
      : h >= 24.0 ? highlandRocks : (tt === 2 || fbm2(x / 46, z / 46, ctx.seed + 911, 3) >= 0.44) ? forestRocks : meadowRocks;
    let asset = pool[Math.floor(ctx.rng() * pool.length)];
    for (let t = 0; t < 10; t++) {
      const cand = pool[Math.floor(ctx.rng() * pool.length)];
      if ((rockCounts.get(cand) ?? 0) < maxPerRock && !placedRocks.some((p) => p.asset === cand && Math.hypot(p.x - x, p.z - z) < 42)) { asset = cand; break; }
    }
    if ((rockCounts.get(asset) ?? 0) >= maxPerRock || placedRocks.some((p) => p.asset === asset && Math.hypot(p.x - x, p.z - z) < 28)) continue;
    const scale = 0.82 + ctx.rng() * 0.48, fp = getModelFootprint(asset, scale), r = Math.max(fp.hx, fp.hz);
    if (!canPlaceWild(x, z, r, 1.5, 1.65, 2.45)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, 'wild_mountains', undefined, { occRadius: r });
    placedRocks.push({ x, z, asset });
    rockCounts.set(asset, (rockCounts.get(asset) ?? 0) + 1);
    n++;
  }
  for (let i = 6, n = 0; i < ctx.rivers.all.length - 6 && n < 130; i += 10) {
    const s = ctx.rivers.all[i];
    if (ctx.bridges.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < b.halfLen + 5.0)) continue;
    const side = i % 20 === 6 ? 1 : -1, rx = s.x + s.nx * side * (s.w - 0.15), rz = s.z + s.nz * side * (s.w - 0.15);
    if (rx < 5 || rx > W - 5 || rz < 5 || rz > D - 5 || ctx.occ.overlaps(rx, rz, 1.2)) continue;
    placeInst(ctx, 'foliage_river_reeds_lilies', rx, rz, ctx.rng() * Math.PI * 2, 0.92 + ctx.rng() * 0.2, 'wild_flora', undefined, { yOverride: s.y - 0.06, occRadius: 0.9 });
    n++;
  }
  // 4. Abundant Forest & Mountain Wildlife (~340 wandering deer, squirrels, goats, spiders, sheep, cows, boars, wolves & bears!)
  const scatterWild = (asset: string, count: number, minH: number, maxH: number, prefForest = false, minRoad = 2.2) => {
    for (let attempt = 0, n = 0; attempt < count * 45 && n < count; attempt++) {
      const x = Math.round(16 + ctx.rng() * (W - 32)), z = Math.round(16 + ctx.rng() * (D - 32)), idx = z * W + x, tt = ctx.tileType[idx], h = getH(ctx, x, z);
      if (h < minH || h > maxH || tt === 8 || tt === 4 || tt === 10 || tt === 15 || (prefForest && tt !== 2 && ctx.rng() > 0.30)) continue;
      if (getSlopeGrad(ctx, x, z) > 0.45 || hitsCliffRock(ctx, x, z, 0.70) || ctx.rivers.waterDist(x, z) < 2.6 || ctx.roadDist[idx] < minRoad || ctx.occ.overlaps(x, z, 1.35)) continue;
      placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, 1.0, 'wild_flora', undefined, { skipOcc: true }); n++;
    }
  };
  scatterWild('animal_red_deer', 78, 2.2, 78.0);
  scatterWild('animal_red_squirrel', 82, 2.2, 78.0, true);
  scatterWild('animal_mountain_goat', 56, 18.0, 116.0);
  scatterWild('animal_wood_spider', 38, 2.5, 72.0, true);
  scatterWild('animal_pasture_cow', 22, 2.5, 58.0);
  scatterWild('npc_sheep_flock', 26, 6.0, 68.0);
  scatterWild('enemy_wild_boar', 22, 3.0, 66.0, true, 9.0);
  scatterWild('enemy_dire_wolf', 18, 10.0, 88.0, true, 10.0);
  scatterWild('enemy_mountain_bear', 10, 14.0, 92.0, true, 12.0);
  // Scatter 16 wild profession gathering nodes across the 960×960 expanse
  const wildNodes: Array<[WorldPickupData['kind'], string, string, number, number]> = [
    ['herb', 'mat_mountain_rue', 'Wild Mountain Rue Patch', 6.0, 85.0],
    ['herb', 'mat_golden_gentian', 'Alpine Golden Gentian', 18.0, 110.0],
    ['ore', 'mat_ariege_iron_ore', 'Pyrenean Iron Ore Outcrop', 8.0, 95.0],
    ['fleece', 'mat_pyrenean_fleece', 'Snagged Transhumance Fleece', 6.0, 85.0],
  ];
  for (let wi = 0; wi < 16; wi++) {
    const [kind, itemId, label, minH, maxH] = wildNodes[wi % wildNodes.length];
    for (let attempt = 0; attempt < 220; attempt++) {
      const x = Math.round(24 + ctx.rng() * (W - 48)), z = Math.round(24 + ctx.rng() * (D - 48)), idx = z * W + x, h = getH(ctx, x, z);
      if (h < minH || h > maxH || ctx.tileType[idx] === 8 || ctx.tileType[idx] === 7 || ctx.tileType[idx] === 15 || getSlopeGrad(ctx, x, z) > 0.45 || hitsCliffRock(ctx, x, z, 0.70) || ctx.rivers.waterDist(x, z) < 3.5 || ctx.roadDist[idx] > 18 || ctx.roadDist[idx] < 2.6 || ctx.occ.overlaps(x, z, 1.3)) continue;
      addPickup(ctx, { id: `pk_wild_prof_${wi + 1}`, zone: 'overworld', region: 'wild_flora', kind, x, z, label, itemId, qty: 2 });
      break;
    }
  }
}

// Post-POI road corridor Lipschitz slope solver: guarantees EVERY road across the 960×960 world grades smoothly (<= 0.28m/m) with zero cliff steps!
function relaxRoadCorridors(ctx: GeneratorContext, protectMask?: Uint8Array): void {
  for (const { pts, locked, bridgeH } of ctx.roadPolylines) {
    if (pts.length < 2) continue;
    const n = pts.length;
    const roadH = pts.map(([rx, rz], k) => bridgeH?.get(k) ?? getH(ctx, rx, rz));
    const hardLock = new Set<number>();
    for (let k = 0; k < n; k++) {
      if (k === 0 || k === n - 1 || locked.has(k) || bridgeH?.has(k)) { hardLock.add(k); continue; }
      const idx = Math.round(pts[k][1]) * ctx.W + Math.round(pts[k][0]);
      if (ctx.roadNoGo[idx] === 2 || protectMask?.[idx] || (ctx.padLock[idx] === 2 && ctx.roadNoGo[idx] > 0)) hardLock.add(k);
    }
    // Per-span feasible Lipschitz slope solver: guarantees smooth road grades with zero leftover cliff step at locked endpoints!
    solvePolylineLipschitz(pts, roadH, hardLock, 0.25);
    for (let k = 0; k < n - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, px = lerp(ax, bx, t), pz = lerp(az, bz, t), pidx = Math.round(pz) * ctx.W + Math.round(px);
        if (ctx.roadNoGo[pidx] !== 2 && !protectMask?.[pidx] && ctx.rivers.waterDist(px, pz) >= 0.65) {
          gradeBridgeAbutment(ctx, px, pz, lerp(roadH[k], roadH[k + 1], t), 2.85, 9.2, false, !protectMask, true);
        }
      }
    }
  }
  // Final tight road-bed leveling pass (preserveOtherRoads=true so hairpin legs never carve cliffs into parallel legs!)
  for (const { pts, bridgeH } of ctx.roadPolylines) {
    if (pts.length < 2) continue;
    const roadH = pts.map(([rx, rz], k) => bridgeH?.get(k) ?? getH(ctx, rx, rz));
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, px = lerp(ax, bx, t), pz = lerp(az, bz, t), pidx = Math.round(pz) * ctx.W + Math.round(px);
        if (ctx.roadNoGo[pidx] !== 2 && !protectMask?.[pidx] && ctx.rivers.waterDist(px, pz) >= 0.65) {
          gradeBridgeAbutment(ctx, px, pz, lerp(roadH[k], roadH[k + 1], t), 2.65, 2.0, false, !protectMask, true);
          for (let gz = Math.max(2, Math.floor(pz - 2.4)); gz <= Math.min(ctx.D - 3, Math.ceil(pz + 2.4)); gz++) {
            for (let gx = Math.max(2, Math.floor(px - 2.4)); gx <= Math.min(ctx.W - 3, Math.ceil(px + 2.4)); gx++) {
              if (Math.hypot(gx - px, gz - pz) <= 2.4 && ctx.tileType[gz * ctx.W + gx] === 7) ctx.tileType[gz * ctx.W + gx] = 0;
            }
          }
        }
      }
    }
  }
  smoothRoadGridJunctions(ctx);
}

// 2D Grid-Space Road-Mask Lipschitz Relaxation: smoothly couples multi-route T-junctions, forks & hairpin shoulders (<= 0.33m/tile) while protecting all bridge decks & building aprons!
function smoothRoadGridJunctions(ctx: GeneratorContext, bldgMinD?: Float32Array): void {
  const { W, D, height, padLock, tileType, rivers, roadMask } = ctx, N = W * D;
  const nearBridge = new Uint8Array(N);
  for (const b of ctx.bridges) {
    const rad = b.halfLen + 1.4, r2 = rad * rad;
    for (let z = Math.max(2, Math.floor(b.z - rad)); z <= Math.min(D - 3, Math.ceil(b.z + rad)); z++) {
      for (let x = Math.max(2, Math.floor(b.x - rad)); x <= Math.min(W - 3, Math.ceil(b.x + rad)); x++) {
        if ((x - b.x) ** 2 + (z - b.z) ** 2 <= r2) nearBridge[z * W + x] = 1;
      }
    }
  }
  const isR = (i: number) => roadMask[i] === 1 || tileType[i] === 4 || tileType[i] === 5 || tileType[i] === 6;
  const roadUnlock = new Uint8Array(N);
  const roadIndices: number[] = [];
  const shoulderIndices: number[] = [];
  for (let z = 3; z < D - 3; z++) {
    for (let x = 3, row = z * W; x < W - 3; x++) {
      const i = row + x;
      if (padLock[i] === 2 || tileType[i] === 8 || rivers.waterDistGrid[i] < 1.0 || nearBridge[i] || (bldgMinD && bldgMinD[i] === 0)) continue;
      if (isR(i)) { roadUnlock[i] = 1; roadIndices.push(i); }
      else if (ctx.roadDist[i] > 0 && ctx.roadDist[i] <= 4.8 && (!bldgMinD || bldgMinD[i] > 6.0)) shoulderIndices.push(i);
    }
  }
  const maxStep = 0.33;
  for (let pass = 0; pass < 240; pass++) {
    const rev = (pass & 1) === 1;
    for (let k = rev ? roadIndices.length - 1 : 0; rev ? k >= 0 : k < roadIndices.length; k += rev ? -1 : 1) {
      const i = roadIndices[k];
      let sum = 0, cnt = 0, maxD = 0;
      for (const n of [i - 1, i + 1, i - W, i + W]) {
        if (tileType[n] === 8 || rivers.waterDistGrid[n] < 0.7 || !isR(n)) continue;
        const diff = height[i] - height[n];
        const ad = Math.abs(diff);
        if (ad > maxD) maxD = ad;
        sum += height[n]; cnt++;
        if (ad > maxStep) {
          if (roadUnlock[n]) {
            const corr = (ad - maxStep) * 0.45 * Math.sign(diff);
            height[i] -= corr;
            height[n] += corr;
          } else {
            height[i] = clamp(height[i], height[n] - maxStep, height[n] + maxStep);
          }
        }
      }
      if (cnt > 0 && maxD > 0.28) height[i] = height[i] * 0.35 + (sum / cnt) * 0.65;
    }
  }
  for (let pass = 0; pass < 36; pass++) {
    for (let k = 0; k < shoulderIndices.length; k++) {
      const i = shoulderIndices[k];
      let sum = 0, cnt = 0, maxD = 0;
      for (const n of [i - 1, i + 1, i - W, i + W]) {
        if (tileType[n] === 8 || rivers.waterDistGrid[n] < 0.7) continue;
        sum += height[n]; cnt++;
        const ad = Math.abs(height[i] - height[n]);
        if (ad > maxD) maxD = ad;
      }
      if (cnt > 0 && maxD > 0.38) height[i] = height[i] * 0.40 + (sum / cnt) * 0.60;
    }
  }
  for (let k = 0; k < shoulderIndices.length; k++) {
    const i = shoulderIndices[k];
    if (ctx.roadDist[i] <= 2.4 && tileType[i] === 7) tileType[i] = 0;
  }
}

function harmonizeTerrainAndSyncInstances(ctx: GeneratorContext): void {
  const { W, D, height, padLock, tileType, rivers, roadMask } = ctx, N = W * D, tmp = new Float32Array(N);
  for (let pass = 0; pass < 3; pass++) {
    tmp.set(height);
    for (let z = 2; z < D - 2; z++) for (let x = 2; x < W - 2; x++) {
      const i = z * W + x;
      if ((roadMask[i] || (ctx.roadDist[i] >= 1.5 && ctx.roadDist[i] <= 8.5)) && !padLock[i] && tileType[i] !== 8 && rivers.waterDistGrid[i] >= 1.4) {
        height[i] = tmp[i] * 0.56 + (tmp[i - 1] + tmp[i + 1] + tmp[i - W] + tmp[i + W]) * 0.11;
      }
    }
  }
  const nearCliff = new Uint8Array(N), minD = new Float32Array(N).fill(1e5), refY = new Float32Array(N);
  for (const w of ctx.instances) {
    if (w.asset !== 'kit_retaining_wall_straight' && w.asset !== 'kit_limestone_cliff_face' && w.asset !== 'kit_stone_staircase_wide' && w.asset !== 'kit_cliff_stone_steps') continue;
    for (let z = Math.max(2, Math.floor(w.z - 2)); z <= Math.min(D - 3, Math.ceil(w.z + 2)); z++)
      for (let x = Math.max(2, Math.floor(w.x - 2)); x <= Math.min(W - 3, Math.ceil(w.x + 2)); x++)
        if ((x - w.x) ** 2 + (z - w.z) ** 2 < 2.25) nearCliff[z * W + x] = 1;
  }
  for (const inst of ctx.instances) {
    const isPrimary = isGradedBuilding(inst.asset);
    if (!isPrimary || (inst.asset === 'terrain_watchtower' && inst.region === 'watchtower_ridge')) continue;
    const spec = getAssetFootprint(inst.asset);
    if (!spec || spec.kind !== 'obb') continue;
    const sc = inst.scale || 1, cosY = Math.cos(inst.yaw), sinY = Math.sin(inst.yaw);
    const x0 = spec.x0 * sc - 1.25, x1 = spec.x1 * sc + 1.25, z0 = spec.z0 * sc - 1.25, z1 = spec.z1 * sc + 1.65;
    const rad = Math.ceil(Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)) + 11.0);
    for (let z = Math.max(2, Math.floor(inst.z - rad)); z <= Math.min(D - 3, Math.ceil(inst.z + rad)); z++) {
      for (let x = Math.max(2, Math.floor(inst.x - rad)); x <= Math.min(W - 3, Math.ceil(inst.x + rad)); x++) {
        const i = z * W + x;
        if (tileType[i] === 8) continue;
        const dx = x - inst.x, dz = z - inst.z, lx = dx * cosY - dz * sinY, lz = dx * sinY + dz * cosY;
        const d = Math.hypot(lx < x0 ? x0 - lx : lx > x1 ? lx - x1 : 0, lz < z0 ? z0 - lz : lz > z1 ? lz - z1 : 0);
        if (d < minD[i]) { minD[i] = d; refY[i] = inst.y; }
      }
    }
  }
  for (let i = 0; i < N; i++) {
    if (tileType[i] === 8 || padLock[i] === 2 || minD[i] > 10.5 || nearCliff[i]) continue;
    if (minD[i] > 5.5 && (roadMask[i] === 1 || ctx.roadDist[i] <= 2.2)) continue;
    if (minD[i] === 0) height[i] = refY[i];
    else { const lim = 0.27 * minD[i]; height[i] = clamp(height[i], refY[i] - lim, refY[i] + lim); }
  }
  for (let pass = 0; pass < 12; pass++) {
    tmp.set(height);
    for (let z = 2; z < D - 2; z++) for (let x = 2; x < W - 2; x++) {
      const i = z * W + x;
      if (tileType[i] === 8 || padLock[i] === 2 || minD[i] === 0 || minD[i] > 10.5 || nearCliff[i]) continue;
      if (minD[i] > 5.5 && (roadMask[i] === 1 || ctx.roadDist[i] <= 2.2)) continue;
      let sum = 0, cnt = 0;
      for (const n of [i - 1, i + 1, i - W, i + W]) if (tileType[n] !== 8) { sum += tmp[n]; cnt++; }
      if (cnt > 0) height[i] = tmp[i] * 0.35 + (sum / cnt) * 0.65;
    }
  }
  smoothRoadGridJunctions(ctx, minD);
  for (let z = 2; z < D - 2; z++) for (let x = 2; x < W - 2; x++) {
    const i = z * W + x;
    if (tileType[i] <= 2 && height[i] >= 44 && ctx.roadDist[i] > 2.4 && rivers.waterDistGrid[i] > 2.5) {
      const sl = Math.hypot((height[i + 1] - height[i - 1]) * 0.5, (height[i + W] - height[i - W]) * 0.5);
      if (sl >= 0.62) tileType[i] = 7;
    }
  }
  for (const inst of ctx.instances) if (!EXPLICIT_Y_SYNC_SKIP.has(inst.asset) && !(inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart'))) inst.y = +getH(ctx, inst.x, inst.z).toFixed(2);
  for (const [, coord] of ctx.hearthCoords) coord[1] = +(getH(ctx, coord[0], coord[2]) + 1.8).toFixed(2);
  for (const ch of ctx.chimneys) { const b = ctx.instances.find((i) => Math.hypot(i.x - ch[0], i.z - ch[2]) < 0.2 && isGradedBuilding(i.asset)); if (b) ch[1] = +(b.y + getModelFootprint(b.asset, b.scale).h * 0.92).toFixed(2); }
}

export const ENABLE_WORLD_POI_PLACEMENTS = false;
function placeApprovedInteractivePois(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  if (!ENABLE_WORLD_POI_PLACEMENTS) return;
  const placedPois: Array<[number, number]> = [];
  const nearPoi = (x: number, z: number, minDist = 18.0) => placedPois.some(([px, pz]) => Math.hypot(x - px, z - pz) < minDist);
  const nearDoor = (x: number, z: number, minDist: number) => ctx.doorwayPoints.some(([dx, dz]) => Math.hypot(x - dx, z - dz) < minDist);
  const nearBridge = (x: number, z: number, minDist = 10) => ctx.bridges.some((b) => Math.hypot(x - b.x, z - b.z) < b.halfLen + minDist);
  const dryGentle = (x: number, z: number, rad: number, maxSlope: number, minWater = 3.2) => {
    const gx = Math.round(x), gz = Math.round(z);
    if (gx < 18 || gx > ctx.W - 19 || gz < 18 || gz > ctx.D - 19) return false;
    const tt = ctx.tileType[gz * ctx.W + gx];
    if (tt === 7 || tt === 8 || tt === 15) return false;
    if (ctx.rivers.waterDist(x, z) < minWater || getSlopeGrad(ctx, x, z) > maxSlope) return false;
    if (hitsCliffRock(ctx, x, z, rad + 0.65)) return false;
    return true;
  };
  const frontApproachOk = (x: number, z: number, yaw: number, frontDist: number, minWater = 2.0): boolean => {
    const fx = x + Math.sin(yaw) * frontDist, fz = z + Math.cos(yaw) * frontDist;
    const gx = Math.round(fx), gz = Math.round(fz);
    if (gx < 16 || gx > ctx.W - 17 || gz < 16 || gz > ctx.D - 17) return false;
    const tt = ctx.tileType[gz * ctx.W + gx];
    if (tt === 7 || tt === 8 || tt === 15) return false;
    if (ctx.rivers.waterDist(fx, fz) < minWater || getSlopeGrad(ctx, fx, fz) > 0.44) return false;
    if (hitsCliffRock(ctx, fx, fz, 0.55)) return false;
    if (ctx.occ.overlaps(fx, fz, 0.52, 0.05)) return false;
    return true;
  };
  const yawTowardRoad = (x: number, z: number, fallback: number): number => {
    let bestD = 99, bx = x, bz = z;
    const cx = Math.round(x), cz = Math.round(z);
    for (let dz = -10; dz <= 10; dz++) for (let dx = -10; dx <= 10; dx++) {
      const gx = cx + dx, gz = cz + dz;
      if (gx < 2 || gx >= ctx.W - 2 || gz < 2 || gz >= ctx.D - 2) continue;
      if (ctx.roadMask[gz * ctx.W + gx] !== 1) continue;
      const d = Math.hypot(dx, dz);
      if (d < bestD) { bestD = d; bx = gx; bz = gz; }
    }
    return bestD < 90 ? Math.atan2(bx - x, bz - z) : fallback;
  };
  const gradePoiPad = (x: number, z: number, rad: number, opts?: { fixedY?: number; skipFlatten?: boolean; apronYaw?: number; apronDist?: number; apronTile?: number }): number => {
    const padY = opts?.fixedY ?? getH(ctx, x, z);
    if (!opts?.skipFlatten) {
      flattenDisc(ctx.height, ctx.W, ctx.D, x, z, padY, rad + 0.75, rad + 3.0, ctx.rivers, ctx.padLock);
      const rLock = Math.ceil(rad + 0.85);
      for (let gz = Math.max(2, Math.round(z - rLock)); gz <= Math.min(ctx.D - 3, Math.round(z + rLock)); gz++) {
        for (let gx = Math.max(2, Math.round(x - rLock)); gx <= Math.min(ctx.W - 3, Math.round(x + rLock)); gx++) {
          if ((gx - x) ** 2 + (gz - z) ** 2 <= (rad + 0.8) ** 2 && ctx.rivers.waterDist(gx, gz) >= 1.2) {
            ctx.height[gz * ctx.W + gx] = padY;
            ctx.padLock[gz * ctx.W + gx] = 2;
          }
        }
      }
    }
    if (opts?.apronTile !== undefined) {
      paintTileDisc(ctx, x, z, Math.max(1.4, rad + 0.15), opts.apronTile, true);
      if (opts.apronYaw !== undefined && (opts.apronDist ?? 0) > 0) {
        const steps = Math.max(3, Math.ceil((opts.apronDist ?? 0) * 1.4));
        for (let k = 1; k <= steps; k++) {
          const d = (opts.apronDist! * k) / steps;
          const ax = x + Math.sin(opts.apronYaw) * d, az = z + Math.cos(opts.apronYaw) * d;
          if (ctx.rivers.waterDist(ax, az) >= 1.6 && ctx.tileType[Math.round(az) * ctx.W + Math.round(ax)] !== 7) {
            paintRoadDisc(ctx, ax, az, 1.25, opts.apronTile, true);
          }
        }
      }
    }
    return padY;
  };
  const commitPoi = (
    asset: string, siteId: string, label: string, x: number, z: number, yaw: number, rad: number,
    opts?: { fixedY?: number; skipFlatten?: boolean; apronTile?: number; apronDist?: number; lightHex?: number; lightY?: number; skipOcc?: boolean }
  ) => {
    const padY = gradePoiPad(x, z, rad, {
      fixedY: opts?.fixedY,
      skipFlatten: opts?.skipFlatten,
      apronYaw: yaw,
      apronDist: opts?.apronDist,
      apronTile: opts?.apronTile,
    });
    const inst = placeInst(ctx, asset, x, z, yaw, 1.0, siteId, label, opts?.skipOcc ? { yOverride: +padY.toFixed(2), skipOcc: true } : { yOverride: +padY.toFixed(2), occRadius: rad + 0.2 });
    placedPois.push([x, z]);
    if (opts?.lightHex) {
      ctx.lightAnchors.push({ hex: opts.lightHex, x: +x.toFixed(2), y: +(padY + (opts.lightY ?? 1.2)).toFixed(2), z: +z.toFixed(2), intensity: 12, dist: 13, flicker: true });
    }
    return inst;
  };

  // #5 Inquisition Road-Cordons (3 highway checkpoints with level graded booth pads & open 2.7m center carriageway!)
  const cordonTargets: Array<{ region: string; siteId: string; label: string; prefDir: [number, number] }> = [
    { region: 'valfoix', siteId: 'valfoix', label: 'Valfoix East Road-Cordon', prefDir: [1, 0.5] },
    { region: 'camurac_frontier', siteId: 'camurac_frontier', label: 'Camurac Frontier Road-Cordon', prefDir: [-1, 0.1] },
    { region: 'ax_les_thermes', siteId: 'ax_les_thermes', label: 'Ax-les-Thermes Road-Cordon', prefDir: [0.1, -1] },
  ];
  for (const ct of cordonTargets) {
    const s = sites[ct.siteId];
    let best: { x: number; z: number; yaw: number; score: number } | null = null;
    for (const pl of ctx.roadPolylines) {
      for (let i = 5; i < pl.pts.length - 5; i++) {
        const [px, pz] = pl.pts[i];
        const distSite = Math.hypot(px - s.x, pz - s.z);
        if (distSite < 28 || distSite > 92) continue;
        const [p0x, p0z] = pl.pts[i - 2], [p2x, p2z] = pl.pts[i + 2];
        const tx = p2x - p0x, tz = p2z - p0z, tl = Math.hypot(tx, tz);
        if (tl < 1.5) continue;
        const [q0x, q0z] = pl.pts[i - 1], [q2x, q2z] = pl.pts[i + 1];
        const qx = q2x - q0x, qz = q2z - q0z, ql = Math.hypot(qx, qz) || 1;
        if ((tx * qx + tz * qz) / (tl * ql) < 0.94) continue;
        if (!dryGentle(px, pz, 1.5, 0.22) || nearDoor(px, pz, 12) || nearBridge(px, pz, 14) || nearPoi(px, pz, 28)) continue;
        const yaw = Math.atan2(tx, tz);
        const [lx, lz] = localToWorld(px, pz, yaw, -1.95, 0), [rx, rz] = localToWorld(px, pz, yaw, 1.95, 0);
        if (!dryGentle(lx, lz, 1.2, 0.26) || !dryGentle(rx, rz, 1.2, 0.26)) continue;
        if (ctx.occ.overlaps(lx, lz, 1.15, 0.2) || ctx.occ.overlaps(rx, rz, 1.15, 0.2)) continue;
        const dirDot = ((px - s.x) * ct.prefDir[0] + (pz - s.z) * ct.prefDir[1]) / (distSite * Math.hypot(ct.prefDir[0], ct.prefDir[1]));
        const score = Math.abs(distSite - 46) - dirDot * 14;
        if (!best || score < best.score) best = { x: px, z: pz, yaw, score };
      }
    }
    if (best) {
      const padY = gradePoiPad(best.x, best.z, 2.5);
      const inst = placeInst(ctx, 'poi_inquisition_cordon', best.x, best.z, best.yaw, 1.0, ct.region, ct.label, { yOverride: +padY.toFixed(2), skipOcc: true });
      const [lx, lz] = localToWorld(best.x, best.z, best.yaw, -1.95, 0), [rx, rz] = localToWorld(best.x, best.z, best.yaw, 1.95, 0);
      ctx.occ.addCircle(lx, lz, 1.15, 'poi_cordon_booth'); ctx.occ.addCircle(rx, rz, 1.15, 'poi_cordon_booth');
      const [bx, bz] = localToWorld(best.x, best.z, best.yaw, -1.46, 0.66);
      ctx.lightAnchors.push({ hex: 0xff8232, x: +bx.toFixed(2), y: +(inst.y + 1.05).toFixed(2), z: +bz.toFixed(2), intensity: 14, dist: 14, flicker: true });
      placedPois.push([best.x, best.z]);
    }
  }

  // Helper 1: Curated architectural town/precinct placements (tries exact hand-picked slots first, preserving terrace walls & streets!)
  const placeCuratedTownPoi = (
    asset: string, siteId: string, label: string, rad: number,
    candidates: Array<{ x: number; z: number; yaw: number; fixedY?: number; skipFlatten?: boolean; apronTile?: number; apronDist?: number; minDoor?: number; minWater?: number; verified?: boolean }>,
    opts?: { lightHex?: number; lightY?: number; minPoiDist?: number }
  ): boolean => {
    const minPoiDist = opts?.minPoiDist ?? 13.5;
    for (const c of candidates) {
      if (!c.verified) {
        const minW = c.minWater ?? 2.8;
        const minD = c.minDoor ?? 2.6;
        if (!dryGentle(c.x, c.z, rad * 0.55, 0.28, minW)) continue;
        if (nearDoor(c.x, c.z, minD) || nearBridge(c.x, c.z, 6.5) || nearPoi(c.x, c.z, minPoiDist)) continue;
        if (ctx.occ.overlaps(c.x, c.z, rad * 0.62, 0.04)) continue;
        if (!frontApproachOk(c.x, c.z, c.yaw, Math.max(1.65, rad + 0.25), 1.6)) continue;
      }
      commitPoi(asset, siteId, label, c.x, c.z, c.yaw, rad * (c.verified ? 0.68 : 0.80), {
        fixedY: c.fixedY, skipFlatten: c.skipFlatten, apronTile: c.apronTile, apronDist: c.apronDist,
        lightHex: opts?.lightHex, lightY: opts?.lightY,
      });
      return true;
    }
    return false;
  };

  // Helper 2: Streamside Lavoir finder (curated canal/river spots first, then genuine riverside bank search waterDist in [3.6, 8.2]!)
  const placeStreamsideLavoir = (
    siteId: string, label: string,
    curated: Array<{ x: number; z: number; yaw: number; fixedY?: number; skipFlatten?: boolean; apronTile?: number; apronDist?: number; minWater?: number; verified?: boolean }>,
    minR: number, maxR: number
  ) => {
    if (placeCuratedTownPoi('poi_roofed_lavoir', siteId, label, 1.85, curated, { minPoiDist: 14.0 })) return;
    const s = sites[siteId]; if (!s) return;
    let best: { x: number; z: number; yaw: number; score: number } | null = null;
    for (let r = minR; r <= maxR; r += 2.0) {
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
        const wd = ctx.rivers.waterDist(x, z);
        if (wd < 3.6 || wd > 8.6) continue;
        if (!dryGentle(x, z, 1.9, 0.28, 3.6)) continue;
        const rd = ctx.roadDist[Math.round(z) * ctx.W + Math.round(x)];
        if (rd < 3.4 || rd > 24) continue;
        if (nearDoor(x, z, 5.2) || nearBridge(x, z, 10.5) || nearPoi(x, z, 18.0)) continue;
        if (ctx.occ.overlaps(x, z, 1.95, 0.25)) continue;
        const yaw = yawTowardRoad(x, z, Math.atan2(s.x - x, s.z - z));
        if (!frontApproachOk(x, z, yaw, 2.4, 2.2)) continue;
        const score = Math.abs(wd - 5.2) * 2.5 + Math.abs(rd - 6.5) * 0.9 + r * 0.25;
        if (!best || score < best.score) best = { x, z, yaw, score };
      }
    }
    if (best) commitPoi('poi_roofed_lavoir', siteId, label, best.x, best.z, best.yaw, 1.85, { apronTile: 6, apronDist: 2.8 });
  };

  // Helper 3: Wayside roadside turnout finder (#6 Oratoires, #7 Smuggler Carts, #8 Shepherd Troughs)
  const placeRoadsideTurnoutPoi = (
    asset: string, siteId: string, label: string, rad: number,
    minSiteR: number, maxSiteR: number,
    opts?: { prefDir?: [number, number]; lightHex?: number; lightY?: number; apronTile?: number; minWallClear?: number }
  ) => {
    const s = sites[siteId]; if (!s) return;
    let best: { x: number; z: number; yaw: number; score: number } | null = null;
    const wallClear = opts?.minWallClear ?? 8.5;
    for (const pl of ctx.roadPolylines) {
      for (let i = 3; i < pl.pts.length - 3; i += 2) {
        const [px, pz] = pl.pts[i];
        const dSite = Math.hypot(px - s.x, pz - s.z);
        if (dSite < minSiteR || dSite > maxSiteR) continue;
        const [p0x, p0z] = pl.pts[i - 2], [p2x, p2z] = pl.pts[i + 2];
        const tx = p2x - p0x, tz = p2z - p0z, tl = Math.hypot(tx, tz);
        if (tl < 1.2) continue;
        const nx = -tz / tl, nz = tx / tl;
        for (const side of [-1, 1]) {
          for (const off of [4.8, 5.8]) {
            const x = px + nx * side * off, z = pz + nz * side * off;
            if (!dryGentle(x, z, rad, 0.27, 3.6)) continue;
            const rd = ctx.roadDist[Math.round(z) * ctx.W + Math.round(x)];
            if (rd < 3.6 || rd > 7.4) continue;
            if (nearDoor(x, z, wallClear) || nearBridge(x, z, 11.5) || nearPoi(x, z, 24.0)) continue;
            if (ctx.occ.overlaps(x, z, rad + 0.45, 0.35)) continue;
            // Ensure no nearby wall/building collider within 4.2m so wayside props never hug fort/town/abbey walls
            let nearStruct = false;
            for (const inst of ctx.instances) {
              if (!inst.asset.startsWith('bldg_') && !inst.asset.startsWith('kit_') && !inst.asset.startsWith('terrain_city')) continue;
              if (Math.hypot(inst.x - x, inst.z - z) < 7.8) { nearStruct = true; break; }
            }
            if (nearStruct) continue;
            const yaw = Math.atan2(px - x, pz - z);
            if (!frontApproachOk(x, z, yaw, rad + 1.2, 2.4)) continue;
            const dirBonus = opts?.prefDir
              ? (((x - s.x) * opts.prefDir[0] + (z - s.z) * opts.prefDir[1]) / (dSite * Math.hypot(opts.prefDir[0], opts.prefDir[1]))) * 14
              : 0;
            const score = Math.abs(dSite - (minSiteR + maxSiteR) * 0.48) + getSlopeGrad(ctx, x, z) * 24 - dirBonus;
            if (!best || score < best.score) best = { x, z, yaw, score };
          }
        }
      }
    }
    if (best) {
      commitPoi(asset, siteId, label, best.x, best.z, best.yaw, rad, {
        apronTile: opts?.apronTile ?? 5, apronDist: 3.4, lightHex: opts?.lightHex, lightY: opts?.lightY,
      });
    }
  };

  // Helper 4: Quadrant-separated Forest / Wilds / Ravine POI finder (#1-#4 & #15)
  const placeQuadrantWildPoi = (
    asset: string, siteId: string, label: string, rad: number,
    minR: number, maxR: number, angCenter: number, angHalfSpan: number,
    opts?: { roadMin?: number; roadMax?: number; minPoiDist?: number; frontDist?: number; lightHex?: number; lightY?: number; maxSlope?: number; avoidSheep?: boolean }
  ) => {
    const s = sites[siteId]; if (!s) return;
    const roadMin = opts?.roadMin ?? 8.0, roadMax = opts?.roadMax ?? 36.0;
    const minPoiDist = opts?.minPoiDist ?? 26.0, frontDist = opts?.frontDist ?? (rad + 1.2);
    const search = (halfSpan: number, maxR2: number, maxSl: number, minRd: number): { x: number; z: number; yaw: number; score: number } | null => {
      let best: { x: number; z: number; yaw: number; score: number } | null = null;
      for (let r = minR; r <= maxR2; r += 2.2) {
        const steps = Math.max(12, Math.ceil((halfSpan * 2 * r) / 3.5));
        for (let k = 0; k <= steps; k++) {
          const a = angCenter - halfSpan + (k / steps) * (halfSpan * 2);
          const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
          if (!dryGentle(x, z, rad, maxSl, 3.8)) continue;
          const rd = ctx.roadDist[Math.round(z) * ctx.W + Math.round(x)];
          if (rd < minRd || rd > roadMax) continue;
          if (nearDoor(x, z, 8.5) || nearBridge(x, z, 11.5) || nearPoi(x, z, minPoiDist)) continue;
          if (ctx.occ.overlaps(x, z, rad + 0.4, 0.35)) continue;
          let nearBad = false;
          for (const inst of ctx.instances) {
            if (inst.asset.startsWith('bldg_') || inst.asset.startsWith('kit_castrum') || inst.asset.startsWith('kit_valfoix') || inst.asset.startsWith('kit_abbey')) {
              if (Math.hypot(inst.x - x, inst.z - z) < 9.5) { nearBad = true; break; }
            }
            if (opts?.avoidSheep && inst.asset === 'npc_sheep_flock' && Math.hypot(inst.x - x, inst.z - z) < 9.5) { nearBad = true; break; }
          }
          if (nearBad) continue;
          const yaw = yawTowardRoad(x, z, Math.atan2(s.x - x, s.z - z));
          if (!frontApproachOk(x, z, yaw, frontDist, 2.5)) continue;
          const angPen = Math.abs(a - angCenter) * 4.0;
          const score = Math.abs(r - (minR + maxR) * 0.5) + getSlopeGrad(ctx, x, z) * 26 + angPen;
          if (!best || score < best.score) best = { x, z, yaw, score };
        }
      }
      return best;
    };
    const picked = search(angHalfSpan, maxR, opts?.maxSlope ?? 0.25, roadMin)
      ?? search(Math.PI, maxR + 18, (opts?.maxSlope ?? 0.25) + 0.08, Math.max(4.5, roadMin - 2.5));
    if (picked) {
      commitPoi(asset, siteId, label, picked.x, picked.z, picked.yaw, rad, {
        lightHex: opts?.lightHex, lightY: opts?.lightY,
      });
    }
  };

  // === #9-#12 TOWN & COURTYARD POIs (Handcrafted inside actual town walls, plazas, canals & farmsteads!) ===
  const m = sites.montaillou;
  const hMidM = 35.92, hLowM = 34.20, hSouthM = 32.48;
  // #9 Montaillou Communal Bread Oven: inside fortified Market Terrace right beside Village Baker's Ostal, facing South onto Market Street!
  placeCuratedTownPoi('poi_communal_bread_oven', 'montaillou', 'Montaillou Communal Bread Oven', 1.70, [
    { x: m.x + 11.0, z: m.z + 4.4, yaw: 0, fixedY: hLowM, skipFlatten: true, apronTile: 4, apronDist: 2.6, minDoor: 2.4 },
    { x: m.x + 11.0, z: m.z + 5.2, yaw: 0, fixedY: hLowM, skipFlatten: true, apronTile: 4, apronDist: 2.0, minDoor: 2.2 },
    { x: m.x + 11.2, z: m.z + 9.4, yaw: Math.PI, fixedY: hLowM, skipFlatten: true, apronTile: 4, apronDist: 2.6, minDoor: 2.2 },
  ], { lightHex: 0xff8432, lightY: 1.2, minPoiDist: 10.0 });
  // #11 Montaillou Confiscated Ostal: aligned in West Market Row inside West Gate, facing South onto cobbled Market Street!
  placeCuratedTownPoi('poi_confiscated_ostal', 'montaillou', 'Montaillou Confiscated Ostal', 1.60, [
    { x: m.x - 11.0, z: m.z + 4.8, yaw: 0, fixedY: hLowM, skipFlatten: true, apronTile: 4, apronDist: 2.2, verified: true },
  ], { minPoiDist: 10.0 });
  // #12 Montaillou Colombier & Apiary: sunlit Upper Parish Terrace lawn between Parish Rectory & Upper Weaver (3.76m clear, 0.00m drop, 7.2m east of Castle Stairs!)
  placeCuratedTownPoi('poi_colombier_apiary', 'montaillou', 'Montaillou Colombier & Apiary', 1.55, [
    { x: m.x + 7.2, z: m.z - 5.2, yaw: 0, fixedY: hMidM, skipFlatten: true, apronTile: 6, apronDist: 1.8, verified: true },
  ], { minPoiDist: 9.5 });

  const v = sites.valfoix;
  const hCityV = 3.6, hwV = 20.0;
  // #10 Valfoix Roofed Wash-House: inside walled Bishop's Ward right on the Eastern Canal stone quay (5.0m from canal, clear of Clerics Cloister House!)
  placeStreamsideLavoir('valfoix', 'Valfoix Roofed Wash-House', [
    { x: v.x + hwV + 14.2, z: v.z + 4.4, yaw: Math.PI, fixedY: hCityV, skipFlatten: true, apronTile: 4, apronDist: 2.0, verified: true },
  ], 16, 44);
  // #11 Valfoix Sealed Heretic Yard: inside Valfoix's fortified residential quarter facing the cobbled street!
  placeCuratedTownPoi('poi_confiscated_ostal', 'valfoix', 'Valfoix Sealed Heretic Yard', 1.60, [
    { x: v.x - 11.0, z: v.z + 10.8, yaw: Math.PI / 2, fixedY: hCityV, skipFlatten: true, apronTile: 4, apronDist: 2.8, minDoor: 2.4 },
    { x: v.x + 11.0, z: v.z + 10.4, yaw: -Math.PI / 2, fixedY: hCityV, skipFlatten: true, apronTile: 4, apronDist: 2.8, minDoor: 2.4 },
    { x: v.x + 13.0, z: v.z + 1.0, yaw: -Math.PI / 2, fixedY: hCityV, skipFlatten: true, apronTile: 4, apronDist: 2.8, minDoor: 2.4 },
  ], { minPoiDist: 10.0 });

  const pr = sites.prades_village;
  const hPr = clamp(Math.round(pr.h * 2) / 2, 15.0, 52.0);
  // #9 Prades Communal Bread Oven: cobbled north edge of Prades Village Green facing South onto the plaza!
  placeCuratedTownPoi('poi_communal_bread_oven', 'prades_village', 'Prades Communal Bread Oven', 1.75, [
    { x: pr.x + 4.6, z: pr.z - 8.4, yaw: -0.25, fixedY: hPr, skipFlatten: true, apronTile: 4, apronDist: 3.8, minDoor: 3.0 },
    { x: pr.x - 4.8, z: pr.z - 6.2, yaw: 0.45, fixedY: hPr, skipFlatten: true, apronTile: 4, apronDist: 3.6, minDoor: 3.0 },
    { x: pr.x + 6.4, z: pr.z - 5.2, yaw: -0.6, fixedY: hPr, skipFlatten: true, apronTile: 4, apronDist: 3.2, minDoor: 3.0 },
  ], { lightHex: 0xff8432, lightY: 1.2, minPoiDist: 10.0 });
  // #11 Prades Boarded Heretic Ostal: street-facing along South Lane inside Prades (well separated from Village Green Oven)!
  placeCuratedTownPoi('poi_confiscated_ostal', 'prades_village', 'Prades Boarded Heretic Ostal', 1.65, [
    { x: pr.x + 7.4, z: pr.z + 18.8, yaw: -Math.PI / 2, fixedY: hPr, skipFlatten: true, apronTile: 5, apronDist: 3.4, minDoor: 3.0 },
    { x: pr.x - 16.4, z: pr.z + 9.2, yaw: 0.25, fixedY: hPr, skipFlatten: true, apronTile: 5, apronDist: 3.8, minDoor: 3.0 },
    { x: pr.x + 15.8, z: pr.z - 7.8, yaw: -0.35, fixedY: hPr, skipFlatten: true, apronTile: 5, apronDist: 3.6, minDoor: 3.0 },
  ], { minPoiDist: 14.0 });
  // #12 Prades Stone Colombier & Apiary: sunny garden edge beside the village paddocks (level graded pad)!
  placeCuratedTownPoi('poi_colombier_apiary', 'prades_village', 'Prades Stone Colombier & Apiary', 1.70, [
    { x: pr.x - 19.6, z: pr.z - 3.6, yaw: Math.PI * 0.65, apronTile: 6, apronDist: 3.4, minDoor: 3.0 },
    { x: pr.x + 20.6, z: pr.z + 5.6, yaw: -Math.PI * 0.45, apronTile: 6, apronDist: 3.4, minDoor: 3.0 },
    { x: pr.x - 1.4, z: pr.z + 18.6, yaw: Math.PI * 0.5, apronTile: 6, apronDist: 3.4, minDoor: 3.0 },
  ], { minPoiDist: 10.0 });

  const ax = sites.ax_les_thermes;
  const hAx = clamp(Math.round(ax.h * 2) / 2, 4.0, 22.0);
  // #9 Ax-les-Thermes Communal Oven: inside the thermal town square / upper lane facing the plaza!
  placeCuratedTownPoi('poi_communal_bread_oven', 'ax_les_thermes', 'Ax-les-Thermes Communal Oven', 1.75, [
    { x: ax.x + 11.4, z: ax.z + 8.6, yaw: -Math.PI * 0.65, fixedY: hAx, skipFlatten: true, apronTile: 4, apronDist: 3.4, minDoor: 3.0 },
    { x: ax.x + 14.8, z: ax.z + 0.6, yaw: -Math.PI * 0.5, fixedY: hAx, skipFlatten: true, apronTile: 4, apronDist: 3.2, minDoor: 3.0 },
    { x: ax.x - 0.4, z: ax.z - 15.2, yaw: 0, fixedY: hAx, skipFlatten: true, apronTile: 4, apronDist: 3.4, minDoor: 3.0 },
  ], { lightHex: 0xff8432, lightY: 1.2, minPoiDist: 10.0 });
  // #10 Ax Thermal Wash-House: genuinely streamside along the Ariège river bank!
  placeStreamsideLavoir('ax_les_thermes', 'Ax Thermal Wash-House', [
    { x: ax.x - 17.5, z: ax.z + 7.5, yaw: Math.PI * 0.4, apronTile: 6, apronDist: 3.0, minWater: 3.4 },
    { x: ax.x - 14.5, z: ax.z + 15.0, yaw: Math.PI * 0.8, apronTile: 6, apronDist: 3.0, minWater: 3.4 },
  ], 14, 44);

  const wf = sites.wheat_farms;
  // #10 Millstream Wool-Fulling Lavoir: genuinely streamside along L'Hers millstream bank!
  placeStreamsideLavoir('wheat_farms', 'Millstream Wool-Fulling Lavoir', [], 14, 42);
  // #12 Wheat Farms Dovecote & Skeps: sunny east farmstead orchard corner facing the farm lane!
  if (!placeCuratedTownPoi('poi_colombier_apiary', 'wheat_farms', 'Wheat Farms Dovecote & Skeps', 1.70, [
    { x: wf.x + 15.8, z: wf.z - 9.2, yaw: -Math.PI * 0.45, apronTile: 6, apronDist: 3.2, minDoor: 3.2 },
    { x: wf.x + 17.4, z: wf.z + 5.8, yaw: -Math.PI * 0.5, apronTile: 6, apronDist: 3.2, minDoor: 3.2 },
    { x: wf.x + 14.6, z: wf.z + 15.4, yaw: -Math.PI * 0.75, apronTile: 6, apronDist: 3.2, minDoor: 3.2 },
  ], { minPoiDist: 14.0 })) {
    placeQuadrantWildPoi('poi_colombier_apiary', 'wheat_farms', 'Wheat Farms Dovecote & Skeps', 1.75, 16, 36, 0.2, 1.1, { roadMin: 3.8, roadMax: 20, minPoiDist: 18 });
  }

  // === #6-#8 WAYSIDE PATH & PASS POIs (Level roadside turnouts facing squarely onto the road, >= 8m clear of walls!) ===
  placeRoadsideTurnoutPoi('poi_wayside_oratoire', 'hamlet_switchback', 'Switchback Wayside Oratoire', 1.65, 18, 46, { prefDir: [0, -1], lightHex: 0xffd274, lightY: 1.4, apronTile: 6 });
  placeRoadsideTurnoutPoi('poi_wayside_oratoire', 'prades_village', 'Prades Pilgrim Oratoire', 1.65, 25, 52, { prefDir: [-1, 0.2], lightHex: 0xffd274, lightY: 1.4, apronTile: 6 });
  placeRoadsideTurnoutPoi('poi_wayside_oratoire', 'sunken_abbey', 'Sainte-Croix Road Oratoire', 1.65, 22, 54, { prefDir: [0, 1], lightHex: 0xffd274, lightY: 1.4, apronTile: 6 });
  placeRoadsideTurnoutPoi('poi_smuggler_cart', 'camurac_frontier', 'Camurac Overturned Salt Cart', 1.75, 20, 52, { prefDir: [-1, 0.15], apronTile: 5 });
  placeRoadsideTurnoutPoi('poi_smuggler_cart', 'gorges_de_la_frau', 'Gorges Sabotaged Salt Cart', 1.75, 22, 58, { prefDir: [1, -0.3], apronTile: 5 });
  placeRoadsideTurnoutPoi('poi_smuggler_cart', 'hamlet_switchback', 'Switchback Wrecked Mule Cart', 1.75, 22, 54, { prefDir: [0.3, 1], apronTile: 5 });
  placeRoadsideTurnoutPoi('poi_shepherd_trough_cairn', 'shepherd_passes', 'Transhumance Spring-Trough', 1.65, 18, 48, { prefDir: [0, 1], apronTile: 5 });
  placeRoadsideTurnoutPoi('poi_shepherd_trough_cairn', 'comus_pastures', 'Comus Shepherd Tally Cairn', 1.65, 20, 48, { prefDir: [0, 1], apronTile: 5 });
  // Montaillou Upper Drove Trough: along the South-West shepherd drove trail outside the South Gate (clear of walls & Carnesses churchyard!)
  placeRoadsideTurnoutPoi('poi_shepherd_trough_cairn', 'montaillou', 'Montaillou Upper Drove Trough', 1.65, 28, 56, { prefDir: [-0.65, 0.75], apronTile: 5, minWallClear: 10.0 });

  // === #1-#4 DEEP FOREST & ALPINE WILDS POIs (Well-separated across distinct regional quadrants, >= 26m apart!) ===
  // Pine Crossroads: 3 distinct quadrants (SW Kiln, NW Beech, SE Deadfall — zero clumping!)
  placeQuadrantWildPoi('poi_charcoal_kiln', 'pine_crossroads', 'Crossroads Charcoal Kiln', 1.75, 24, 48, 2.35, 0.65, { lightHex: 0xff7626, lightY: 1.3 });
  placeQuadrantWildPoi('poi_hollow_beech_cache', 'pine_crossroads', 'Pine Crossroads Hollow Beech', 1.75, 24, 50, -2.20, 0.65);
  placeQuadrantWildPoi('poi_poacher_deadfall', 'pine_crossroads', 'Crossroads Timber Deadfall', 1.75, 26, 54, 0.65, 0.65);
  // Comus Pastures: NW Charcoal Kiln & SW Moss-Spring (distinct from South drove trail Trough!)
  placeQuadrantWildPoi('poi_charcoal_kiln', 'comus_pastures', 'Comus Beechwood Charcoal Kiln', 1.75, 24, 52, -2.35, 0.70, { lightHex: 0xff7626, lightY: 1.3 });
  placeQuadrantWildPoi('poi_fairy_moss_dolmen', 'comus_pastures', 'Comus Fairy Moss-Spring', 1.75, 24, 54, 2.45, 0.70, { lightHex: 0xffe08a, lightY: 1.5 });
  // Gorges de la Frau: SW West-Rim Kiln & NW Mossy Glen Dolmen (distinct from East/North road Salt Cart!)
  placeQuadrantWildPoi('poi_charcoal_kiln', 'gorges_de_la_frau', 'Gorges Charcoal-Burner Kiln', 1.75, 28, 56, 2.65, 0.55, { lightHex: 0xff7626, lightY: 1.3 });
  placeQuadrantWildPoi('poi_fairy_moss_dolmen', 'gorges_de_la_frau', 'Frau Glen Dolmen Spring', 1.75, 28, 56, -2.45, 0.55, { lightHex: 0xffe08a, lightY: 1.5 });
  // Shepherd Passes: SW Hollow Beech & SE Bear-Hollow Deadfall
  placeQuadrantWildPoi('poi_hollow_beech_cache', 'shepherd_passes', 'Shepherd Pass Hollow Beech', 1.75, 22, 50, 2.35, 0.75);
  placeQuadrantWildPoi('poi_poacher_deadfall', 'shepherd_passes', 'High-Pass Poacher Deadfall', 1.75, 22, 52, 0.70, 0.75);
  // Single-wilderness regions
  placeQuadrantWildPoi('poi_hollow_beech_cache', 'montsegur_crag', 'Montségur Parfait Hollow Beech', 1.75, 26, 52, 1.35, 1.0);
  placeQuadrantWildPoi('poi_fairy_moss_dolmen', 'river_shrine', 'Font de las Fadas Dolmen', 1.75, 22, 48, 0.65, 1.1, { lightHex: 0xffe08a, lightY: 1.5 });
  placeQuadrantWildPoi('poi_poacher_deadfall', 'watchtower_ridge', 'Watchtower Crag Bear-Hollow', 1.75, 24, 52, 2.15, 1.0);

  // === #15 EXTERIOR RAVINE SMUGGLER HATCHES (Covert wooded hollows outside walls, +2.2m +Z exit guaranteed flat & walkable!) ===
  placeQuadrantWildPoi('poi_smuggler_cellar', 'valfoix', 'Valfoix Ravine Smuggler Hatch', 1.35, 42, 68, -2.35, 0.95, { roadMin: 4.5, roadMax: 32, frontDist: 2.25, lightHex: 0xffc864, lightY: 0.6, avoidSheep: true });
  placeQuadrantWildPoi('poi_smuggler_cellar', 'montaillou', 'Montaillou Ravine Smuggler Hatch', 1.35, 42, 68, 0.60, 0.90, { roadMin: 4.5, roadMax: 34, frontDist: 2.25, lightHex: 0xffc864, lightY: 0.6, avoidSheep: true });
  placeQuadrantWildPoi('poi_smuggler_cellar', 'camurac_frontier', 'Camurac Frontier Smuggler Hatch', 1.35, 34, 64, 1.85, 0.95, { roadMin: 4.5, roadMax: 32, frontDist: 2.25, lightHex: 0xffc864, lightY: 0.6, avoidSheep: true });
}

export function buildHandcraftedOverworld(existingDungeons?: { zones?: Record<string, WorldZoneData>; dungeon_mines?: WorldZoneData; dungeon_crypt?: WorldZoneData; dungeonRegions?: WorldRegionData[]; assetManifest?: Record<string, unknown> }): WorldData {
  const cleanSeed = CANONICAL_WORLD_SEED;
  const rivers = buildRiverSystem(cleanSeed, WORLD_W, WORLD_D), { height, tileType } = buildBaseTerrain(cleanSeed, WORLD_W, WORLD_D, rivers);
  const ctx: GeneratorContext = {
    seed: cleanSeed, rng: mulberry32(cleanSeed), W: WORLD_W, D: WORLD_D, height, tileType, padLock: new Uint8Array(WORLD_W * WORLD_D), rivers,
    occ: new OccupancyMap(WORLD_W, WORLD_D), roadMask: new Uint8Array(WORLD_W * WORLD_D), roadNoGo: new Uint8Array(WORLD_W * WORLD_D), roadDist: new Float32Array(WORLD_W * WORLD_D).fill(99),
    roadPolylines: [], pendingGroves: [],
    bridges: [], instances: [], pickups: [], hearthCoords: new Map(), chimneys: [], lightAnchors: [], doorwayPoints: [], mineRailPorts: [],
    cryptCleft: [160, 14, 34], cryptExit: [162, 37], minePortal: [152, 196], mineExit: [152, 200], chateauTop: [168, 15, 36],
  };
  const sites = planAllRegions(ctx);
  sculptRegionalMountainBackdrops(ctx, sites);
  // Build ALL 16 settlements/POIs first so every wall, paddock, churchyard & building stamps ctx.roadNoGo before roads are routed!
  buildMontaillouVillage(ctx, sites.montaillou); buildValfoixCity(ctx, sites.valfoix); buildWheatFarmsAndWatermill(ctx, sites.wheat_farms); buildSilverMinesQuarry(ctx, sites.silver_mines); buildRemainingPois(ctx, sites);
  buildRoadAndBridgeNetwork(ctx, sites);
  relaxRoadCorridors(ctx);
  // Re-grade Montaillou's Eastern Ridge Trail, South-Carnesses/West Gate ramps & Gorges North Rim exit to match post-relaxation highways!
  gradeMontaillouEastRidgeTrail(ctx, sites.montaillou.x, sites.montaillou.z, 41.05, 35.92, 34.2, true);
  gradeMontaillouGateRoads(ctx, sites.montaillou.x, sites.montaillou.z, 34.2, 32.48, 24.5, true);
  gradeGorgesNorthRimExit(ctx);
  gradeWatermillAndPierRamps(ctx, sites);
  gradeComusSouthBridgeSwitchback(ctx, sites);
  // Flush-seal every bridge abutment onto bankY with continuous road paving (preserving relaxed bluff approach ramps!)
  for (const b of ctx.bridges) {
    const cosY = Math.cos(b.yaw), sinY = Math.sin(b.yaw), reach = b.halfLen + 0.35;
    const endAX = b.x - cosY * reach, endAZ = b.z + sinY * reach, endBX = b.x + cosY * reach, endBZ = b.z - sinY * reach;
    if (b.riverId !== 'canal') {
      gradeBridgeAbutment(ctx, endAX, endAZ, b.bankY, 2.1, 3.4, false, false, true);
      gradeBridgeAbutment(ctx, endBX, endBZ, b.bankY, 2.1, 3.4, false, false, true);
      for (const [ex, ez] of [[endAX, endAZ], [endBX, endBZ]] as Array<[number, number]>) {
        if (ctx.rivers.waterDist(ex, ez) >= 0.10) paintRoadDisc(ctx, ex, ez, 1.85, 5, true);
      }
    }
    const bInst = ctx.instances.find((inst) => inst.asset === 'terrain_stone_bridge' && Math.hypot(inst.x - b.x, inst.z - b.z) < 0.25);
    if (bInst) bInst.y = +(b.bankY - 0.252 * b.scale).toFixed(3);
  }
  ctx.roadDist = computeDistanceField(ctx.roadMask, ctx.W, ctx.D);
  harmonizeTerrainAndSyncInstances(ctx);
  bakeOverworldCliffMask(ctx);
  if (ENABLE_WORLD_POI_PLACEMENTS) {
    placeApprovedInteractivePois(ctx, sites);
    ctx.roadDist = computeDistanceField(ctx.roadMask, ctx.W, ctx.D);
    bakeOverworldCliffMask(ctx);
  }
  // Remove any pre-harmonize blighted snag/tree that ended up overlapping a rock cliff face
  ctx.instances = ctx.instances.filter((inst) => {
    const isTree = inst.asset.startsWith('tree_') || inst.asset === 'terrain_pine_cluster' || inst.asset === 'terrain_autumn_birch' || inst.asset === 'terrain_oak_wheat' || inst.asset === 'kit_weeping_willow_tree';
    if (!isTree) return true;
    const tt = ctx.tileType[Math.round(inst.z) * ctx.W + Math.round(inst.x)];
    return tt !== 7 && tt !== 15 && !hitsCliffRock(ctx, inst.x, inst.z, 0.65);
  });
  for (const runGrove of ctx.pendingGroves) runGrove();
  scatterWildernessBiomes(ctx);
  // Final vegetation cliff-hygiene pass: guarantee zero trees or bushes sit on rock tiles, steep slopes (> 0.44), or 3D procedural rock cliffs
  ctx.instances = ctx.instances.filter((inst) => {
    const a = inst.asset;
    const isTree = a.startsWith('tree_') || a === 'terrain_pine_cluster' || a === 'terrain_autumn_birch' || a === 'terrain_oak_wheat' || a === 'kit_weeping_willow_tree';
    const isBush = (a.startsWith('foliage_') && a !== 'foliage_river_reeds_lilies') || a === 'prop_wildflower_bush_cluster';
    if (!isTree && !isBush) return true;
    const tt = ctx.tileType[Math.round(inst.z) * ctx.W + Math.round(inst.x)];
    return tt !== 7 && tt !== 15 && getSlopeGrad(ctx, inst.x, inst.z) <= 0.44 && !hitsCliffRock(ctx, inst.x, inst.z, 0.65);
  });
  const leyNames = ['Stone #1 — High Shepherd Passes', 'Stone #2 — Whispering Pine Crossroads', 'Stone #3 — Golden Wheat Farms & Mill', 'Stone #4 — Weeping River Shrine', 'Stone #5 — Old Roman Silver Mines', 'Stone #6 — Sunken Abbey of Sainte-Croix', 'Stone #7 — Watchtower Ridge'];
  const leyLines: WorldLeyLine[] = leyNames.map((name, i) => {
    const from = ctx.hearthCoords.get(i + 1) ?? [120, 6, 120];
    return { id: i + 1, name, from: [+from[0].toFixed(2), +from[1].toFixed(2), +from[2].toFixed(2)], to: [+ctx.chateauTop[0].toFixed(2), +ctx.chateauTop[1].toFixed(2), +ctx.chateauTop[2].toFixed(2)] };
  });
  const poiAnchors: WorldPoiAnchors = {
    montaillouSpawn: [sites.montaillou.spawnX, sites.montaillou.spawnZ], valfoixSpawn: [sites.valfoix.spawnX, sites.valfoix.spawnZ],
    cryptCleft: ctx.cryptCleft, cryptExit: ctx.cryptExit, minePortal: ctx.minePortal, mineExit: ctx.mineExit,
    snowZones: [
      [sites.shepherd_passes.x, sites.shepherd_passes.z, 26], [sites.montaillou.x, Math.max(20, sites.montaillou.z - 26), 22],
      [sites.montsegur_crag.x, sites.montsegur_crag.z, 24], [sites.watchtower_ridge.x, sites.watchtower_ridge.z, 20],
    ],
    chimneys: ctx.chimneys, lightAnchors: ctx.lightAnchors, watermill: ctx.watermillInfo, mineRailPorts: ctx.mineRailPorts,
    bridges: ctx.bridges.map((b) => ({ x: +b.x.toFixed(2), z: +b.z.toFixed(2), yaw: +b.yaw.toFixed(3), scale: +b.scale.toFixed(2), halfLen: +b.halfLen.toFixed(2), halfW: +b.halfW.toFixed(2) })),
  };
  const regionOrder = [
    'montaillou', 'prades_village', 'comus_pastures', 'camurac_frontier', 'gorges_de_la_frau', 'montsegur_crag', 'ax_les_thermes',
    'hamlet_switchback', 'shepherd_passes', 'pine_crossroads', 'valfoix', 'wheat_farms', 'river_shrine', 'silver_mines', 'sunken_abbey', 'watchtower_ridge',
  ];
  const regions: WorldRegionData[] = regionOrder.map((id) => {
    const s = sites[id], meta = REGION_META[id];
    return {
      id, zone: 'overworld', badge: meta.badge, accent: meta.accent, name: meta.name, chunks: `${Math.floor(s.x / 64)},${Math.floor(s.z / 64)}`, spawnX: s.spawnX, spawnZ: s.spawnZ,
      cam: { x: s.spawnX, y: +(getH(ctx, s.spawnX, s.spawnZ) + 1.0).toFixed(2), z: s.spawnZ, dist: id === 'valfoix' || id === 'montaillou' ? 28 : 24, yaw: 0.25, pitch: 0.48 },
      summary: meta.summary, clues: meta.clues,
    };
  });
  if (existingDungeons?.dungeonRegions) for (const dr of existingDungeons.dungeonRegions) if (dr.zone !== 'overworld') regions.push(dr);
  const roundedHeight = new Array<number>(WORLD_W * WORLD_D);
  for (let i = 0; i < height.length; i++) roundedHeight[i] = Math.round(height[i] * 100) / 100;
  const overworld: WorldZoneData = { id: 'overworld', name: "Pays d'Aillou & Haute-Ariège (Handcrafted 1310)", width: WORLD_W, depth: WORLD_D, chunkSize: 64, waterLevel: WATER_LEVEL, height: roundedHeight, tileType: Array.from(tileType), instances: ctx.instances, leyLines, pickups: ctx.pickups, poiAnchors };
  const zones: Record<string, WorldZoneData> = { overworld };
  if (existingDungeons?.zones) for (const [zid, zd] of Object.entries(existingDungeons.zones)) if (zid !== 'overworld' && zd) zones[zid] = zd;
  if (existingDungeons?.dungeon_mines && !zones.dungeon_mines) zones.dungeon_mines = existingDungeons.dungeon_mines;
  if (existingDungeons?.dungeon_crypt && !zones.dungeon_crypt) zones.dungeon_crypt = existingDungeons.dungeon_crypt;
  return { version: '6.0-handcrafted-1310', generatedAt: new Date().toISOString(), seed: cleanSeed, zones, regions, assetManifest: existingDungeons?.assetManifest };
}
