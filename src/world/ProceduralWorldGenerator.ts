import type {
  WorldData, WorldInstance, WorldLeyLine, WorldPickupData, WorldPoiAnchors, WorldRegionData, WorldZoneData,
} from '../core/types';
import { getAssetFootprint, getModelFootprint } from './footprints';
import {
  buildRiverSystem, clamp, computeDistanceField, fbm2, flattenDisc, flattenRect, gradeOrientedPad, lerp, localToWorld,
  mulberry32, OccupancyMap, type PlannedBridge, ridged2, type RiverSystem, routeRoadAStar,
  sampleHeightBilinear, smoothRoadPolyline, smoothstep, terrainRoughness, WATER_LEVEL, WORLD_D, WORLD_W,
} from './worldMath';

export const DEFAULT_WORLD_SEED = 1308;

export interface RegionSite {
  id: string; x: number; z: number; h: number; rad: number;
  spawnX: number; spawnZ: number; gates: Array<[number, number]>;
}

const REGION_META: Record<string, { badge: string; accent: string; name: string; summary: string; clues: string }> = {
  montaillou: {
    badge: 'Hub 1 • Pays d’Aillou', accent: '#f59e0b', name: 'Montaillou, Le Castellas & Carnesses',
    summary: 'Terraced Pyrenean castrum stepping up the sunlit southern la solane slope beneath intact 1321 Le Castellas, with Romanesque Chapelle Notre-Dame-de-Carnesses standing watch in the churchyard meadow below.',
    clues: 'Rector Pierre Clergue plays a dangerous double game between Bishop Fournier and the Black Hearth; Mengarde’s altar slab in Carnesses hides a secret priest-hole.',
  },
  prades_village: { badge: 'Neighboring Hamlet', accent: '#fb923c', name: "Prades d'Aillou", summary: 'Sister high-plateau village two leagues west of Montaillou, home to weaver Prades Tavernier and Pierre Maury’s transhumance shepherd kin.', clues: 'Prades’s looms and wool bales shelter coded Cathar letters bound for Catalonia and Ax-les-Thermes.' },
  comus_pastures: { badge: 'High Plateau • Grazing', accent: '#84cc16', name: 'Comus High Pastures', summary: 'Wind-swept alpine sheep meadows north of Montaillou dotted with dry-stone bordes, wild golden gentian, and mountain rue.', clues: 'Shepherds whisper of midnight lantern convoys slipping north into the Gorges de la Frau.' },
  camurac_frontier: { badge: 'Eastern Border • Inquisition', accent: '#f97316', name: 'Col de Camurac Frontier', summary: 'High eastern saddle dividing the County of Foix from the Royal Pays de Sault, guarded by Sub-Inquisitor Gaillard de Pomiès’s border checkpoint.', clues: 'Travelers wearing yellow penitent crosses or carrying unstamped parchment face Fournier’s search cordon here.' },
  gorges_de_la_frau: { badge: 'Canyon Refuge • Bons Hommes', accent: '#2dd4bf', name: 'Gorges de la Frau', summary: 'Sheer limestone defile carved by the Hers-Vif stream where the last wandering Cathar Bon Homme, Guillaume Bélibaste, shelters believers beneath overhanging ledges.', clues: 'Only those trusted by Montaillou’s ostals learn the night-time goat path into Bélibaste’s cavern.' },
  montsegur_crag: { badge: '1244 Albigensian Ruin', accent: '#c084fc', name: 'Pog de Montségur Crag', summary: 'Soaring limestone peak crowned by the dismantled 1244 ruins of Château de Montségur, a quiet pilgrim hermitage, and the memorial stele of the Prat dels Cremats.', clues: 'A surviving fragment of the Authié Gospel of John rests on the hermitage lectern, exposing how the Black Hearth twisted Cathar dualism.' },
  ax_les_thermes: { badge: 'Hub 3 • Thermal Market', accent: '#06b6d4', name: 'Ax-les-Thermes', summary: 'Bustling Ariège valley spa-town famed for the steaming Bassin des Ladres thermal bathhouse and the former notarial chambers of the Authié brothers.', clues: 'Cobbler-spy Arnaud Sicre trades shoes by day and drafts betrayal ciphers for Bishop Fournier by night.' },
  hamlet_switchback: { badge: 'Mountain Descent', accent: '#d97706', name: 'Switchback Shepherd Hamlet', summary: 'Winding mountain descent between the Ariège valley and the Pays d’Aillou plateau where a stone toll gatehouse and grazing ewes overlook the pine gorge.', clues: 'Peddlers report both Inquisition road-checks and brigands taxing the valley road near Whispering Pine Crossroads.' },
  shepherd_passes: { badge: 'Hearth-Stone #1', accent: '#a855f7', name: 'High Shepherd Passes', summary: 'High alpine limestone hollow entered beneath a natural rock arch. Abandoned cheese bothies, dire wolves, and a corrupted Cave Bear guard the entrance to Frostwind Karst Caverns.', clues: 'A tarnished silver Montaillou parish key lies wedged beside the stone cairn.' },
  pine_crossroads: { badge: 'Hearth-Stone #2', accent: '#22c55e', name: 'Whispering Pine Crossroads', summary: 'Sun-dappled valley crossroads of Pyrenean pines and golden birches where Captain Reynaud’s brigands ambush trade wagons near Smugglers’ Root-Warren.', clues: 'Brigands carry antique Roman silver coins signed by "The Bell-Ringer".' },
  valfoix: { badge: 'Hub 2 • Walled City', accent: '#38bdf8', name: 'Walled Market City of Valfoix', summary: 'Bustling Occitan walled bastide along the Ariège river with cobbled market lanes, Fountain Cross, Golden Fleece Tavern, Master Guilhem’s Forge, Apothecary, and Bishop Fournier’s Tribunal.', clues: 'Sergeant Arnaud logged a midnight Montaillou cart carrying heavy crates of raw silver past curfew.' },
  wheat_farms: { badge: 'Hearth-Stone #3', accent: '#eab308', name: 'Golden Wheat Farms & Mill', summary: 'Fertile Ariège river-meadow farmland checkered with golden wheat parcels, a Millers’ Hamlet, and L’Hers Watermill turning briskly on the riverbank.', clues: 'A smeared Coven Herbal Ledger matches Rector Pierre Clergue’s crisp Latin hand.' },
  river_shrine: { badge: 'Hearth-Stone #4', accent: '#06b6d4', name: 'Weeping River Shrine', summary: 'Misty cascade gorge along the Hers-Vif tributary with a timber pier, moored rowboat, Ferryman’s Tollhouse, and the haunted Weeping River Sanctum.', clues: 'The Drowned Penitent’s Locket proves the Seven Hearths are ancient ward locks, not altars.' },
  silver_mines: { badge: 'Hearth-Stone #5 • Portal', accent: '#94a3b8', name: 'Old Roman Silver Mines (Surface)', summary: 'Limestone quarry yard with a timber-shored mine portal, connected iron ore rails splitting to a loading winch and chute, and risen Roman miners.', clues: 'Freshly mined Roman silver is funding Corvin’s radical splinter and wiring the seven menhirs.' },
  sunken_abbey: { badge: 'Hearth-Stone #6', accent: '#f43f5e', name: 'Sunken Abbey of Sainte-Croix', summary: 'Secluded Gothic cloister ruin and rose-window sanctuary surrounded by wrought-iron graveyard fences, an Awakened Stone Gargoyle, and Risen Penitents.', clues: 'Abbot Arnaut’s Torn Chronicle reveals only Montaillou’s Parish Seal can invert the Seventh Hearth.' },
  watchtower_ridge: { badge: 'Hearth-Stone #7', accent: '#ec4899', name: 'Watchtower Ridge', summary: 'Commanding limestone overlook where Arch-Heretic Corvin channels blazing violet beacon fire from Hearth-Stone #7 straight toward Le Castellas in Montaillou.', clues: 'From the ridge parapet, all seven converging ley-lines point directly home to Montaillou.' },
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
  bridges: PlannedBridge[]; instances: WorldInstance[]; pickups: WorldPickupData[];
  hearthCoords: Map<number, [number, number, number]>;
  chimneys: Array<[number, number, number]>;
  lightAnchors: WorldPoiAnchors['lightAnchors'];
  doorwayPoints: Array<[number, number]>;
  mineRailPorts: Array<{ from: [number, number]; to: [number, number]; piece: string }>;
  watermillInfo?: WorldPoiAnchors['watermill'];
  cryptCleft: [number, number, number]; cryptExit: [number, number];
  minePortal: [number, number]; mineExit: [number, number]; chateauTop: [number, number, number];
}

const yawToward = (fx: number, fz: number, tx: number, tz: number): number => Math.atan2(tx - fx, tz - fz);
const getH = (ctx: GeneratorContext, x: number, z: number): number => sampleHeightBilinear(ctx.height, ctx.W, ctx.D, x, z);

function markNoGoDisc(ctx: GeneratorContext, cx: number, cz: number, rad: number): void {
  const r2 = rad * rad;
  for (let z = Math.max(2, Math.floor(cz - rad)); z <= Math.min(ctx.D - 3, Math.ceil(cz + rad)); z++) {
    const row = z * ctx.W;
    for (let x = Math.max(2, Math.floor(cx - rad)); x <= Math.min(ctx.W - 3, Math.ceil(cx + rad)); x++) {
      if ((x - cx) ** 2 + (z - cz) ** 2 <= r2) ctx.roadNoGo[row + x] = 1;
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
  'terrain_stone_bridge', 'terrain_river_rowboat', 'kit_river_cascade_falls',
  'kit_mill_waterfall_weir', 'foliage_river_reeds_lilies', 'prop_wooden_dock_pier',
]);
const GRADED_STRUCTURES = new Set(['terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watchtower', 'terrain_chateau_ruin', 'kit_abbey_cloister_arcade', 'kit_abbey_rose_window_wall', 'kit_watch_chapel_knoll']);
const isGradedBuilding = (a: string): boolean => a.startsWith('bldg_') || GRADED_STRUCTURES.has(a);
const EXPLICIT_Y_SYNC_SKIP = new Set(['kit_stone_staircase_wide', 'kit_retaining_wall_straight', 'terrain_stone_bridge', 'terrain_river_rowboat', 'prop_wooden_dock_pier', 'terrain_watermill', 'kit_mill_waterfall_weir', 'kit_river_cascade_falls', 'kit_stepping_stone_ford', 'foliage_river_reeds_lilies', 'terrain_mine_entrance', 'prop_mine_rail_track', 'dng_mine_rail_curve_switch']);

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
    const padY = opts?.padY ?? opts?.yOverride ?? clamp(getH(ctx, fx, fz) * 0.65 + getH(ctx, x, z) * 0.35, WATER_LEVEL + 0.58, 21.0);
    gradeOrientedPad(ctx.height, ctx.padLock, ctx.W, ctx.D, x, z, yaw, x0 - 0.14, x1 + 0.14, z0 - 0.14, z1 + (opts?.registerDoorway ? 0.78 : 0.16), padY, 1.12, 8.6, ctx.rivers);
    y = padY;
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
  if (!opts?.skipOcc) {
    ctx.occ.addCircle(x, z, opts?.occRadius ?? Math.max(fp.hx, fp.hz) + (opts?.occPad ?? 0.25), opts?.tag ?? asset);
  }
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
      if (tt === 4 || tt === 5 || tt === 6 || tt === 8) continue;
      if (ctx.rivers.waterDist(x, z) < 3.0 || ctx.roadDist[idx] < 2.8 || ctx.occ.overlaps(x, z, 1.6)) continue;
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
  const rad = opts?.occRadius ?? Math.max(fp.hx, fp.hz);
  const minWater = opts?.minWater ?? rad + 1.25, minRoad = opts?.minRoad ?? 0;
  const isOk = (x: number, z: number) => {
    if (x < 6 || x > ctx.W - 6 || z < 6 || z > ctx.D - 6) return false;
    const idx = Math.round(z) * ctx.W + Math.round(x);
    if (ctx.tileType[idx] === 8 || ctx.rivers.waterDist(x, z) < minWater) return false;
    if (minRoad > 0 && ctx.roadDist[idx] < minRoad) return false;
    return opts?.skipOcc || !ctx.occ.overlaps(x, z, Math.min(rad, 1.0), 0.1);
  };
  if (isOk(prefX, prefZ)) return placeInst(ctx, asset, prefX, prefZ, yaw, scale, region, label, opts);
  for (let r = 1.5; r <= 12; r += 1.5) {
    for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2, x = prefX + Math.cos(ang) * r, z = prefZ + Math.sin(ang) * r;
      if (isOk(x, z)) return placeInst(ctx, asset, x, z, yaw, scale, region, label, opts);
    }
  }
  return placeInst(ctx, asset, prefX, prefZ, yaw, scale, region, label, opts);
}

function addPickup(ctx: GeneratorContext, p: WorldPickupData): void {
  let px = p.x, pz = p.z;
  const isOk = (x: number, z: number) =>
    x >= 5 && x <= ctx.W - 5 && z >= 5 && z <= ctx.D - 5 &&
    ctx.tileType[Math.round(z) * ctx.W + Math.round(x)] !== 8 && ctx.rivers.waterDist(x, z) >= 2.0;
  if (!isOk(px, pz)) {
    outer: for (let r = 1.5; r <= 12; r += 1.5) {
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2, tx = p.x + Math.cos(ang) * r, tz = p.z + Math.sin(ang) * r;
        if (isOk(tx, tz)) { px = tx; pz = tz; break outer; }
      }
    }
  }
  ctx.pickups.push({ ...p, x: +px.toFixed(2), z: +pz.toFixed(2) });
  ctx.occ.addCircle(px, pz, 0.95, 'pickup');
}

// Stage 1: Seeded Haute-Ariège & Pays d'Aillou 960×960 Alpine Terrain
function buildBaseTerrain(seed: number, W: number, D: number, rivers: RiverSystem): { height: Float32Array; tileType: Uint8Array } {
  const height = new Float32Array(W * D), tileType = new Uint8Array(W * D);
  for (let z = 0; z < D; z++) {
    const nz = z / D, row = z * W;
    for (let x = 0; x < W; x++) {
      const nx = x / W;
      // High Pays d'Aillou plateau (east-central), soaring northern Montségur/Tabe range, and lower fertile Ariège valley (west-northwest)
      const northAlpine = smoothstep(0.38, 0.04, nz) * 8.2;
      const farNorthPeaks = smoothstep(0.14, 0.0, nz) * (4.8 + 4.0 * ridged2(nx * 6.5, nz * 6.5, seed + 19, 3));
      const aillouPlateau = smoothstep(0.34, 0.72, nx) * (1 - smoothstep(0.76, 0.96, nz)) * 5.8;
      const eastRidge = smoothstep(0.74, 0.96, nx) * 4.6;
      const pogBoost = Math.max(0, 1 - Math.hypot(nx - 0.505, nz - 0.15) / 0.11) * 5.4;
      const macroRoll = (fbm2(nx * 5.2, nz * 5.2, seed + 71, 4) - 0.45) * 4.6;
      const midUnd = (fbm2(nx * 14.0, nz * 14.0, seed + 137, 3) - 0.5) * 1.35;
      const fineMicro = (fbm2(nx * 36.0, nz * 36.0, seed + 251, 2) - 0.5) * 0.24;
      const borderLift = smoothstep(24, 0, Math.min(x, W - 1 - x, z, D - 1 - z)) * (3.2 + 2.4 * fbm2(nx * 12, nz * 12, seed + 409, 2));
      let h = clamp(2.4 + northAlpine + farNorthPeaks + aillouPlateau + eastRidge + pogBoost + macroRoll + midUnd + fineMicro + borderLift, 1.35, 22.5);
      const wd = rivers.waterDistGrid[row + x];
      if (wd < 8.5) {
        const valleyPull = 1 - smoothstep(0.0, 12.0, Math.max(0, wd));
        const bankH = Math.min(h, lerp(h, Math.min(h, 2.3), valleyPull * 0.82));
        h = wd <= 0 ? lerp(WATER_LEVEL - 0.08, -0.78, smoothstep(0.0, -2.5, wd)) : lerp(WATER_LEVEL + 0.14, Math.max(WATER_LEVEL + 0.95, bankH), smoothstep(0.0, 6.5, wd));
      }
      height[row + x] = h;
      let tt = 0;
      if (wd <= 0.0 || h < WATER_LEVEL - 0.02) tt = 8;
      else if (h >= 17.5) tt = 15;
      else if (h >= 12.8) tt = 7;
      else {
        const fn = fbm2(nx * 11.5, nz * 11.5, seed + 601, 3);
        tt = fn > 0.56 ? 2 : fn < 0.36 ? 1 : 0;
      }
      tileType[row + x] = tt;
    }
  }
  return { height, tileType };
}

// Stage 3: Organic Seed-Varied 16-Region Pays d'Aillou / Haute-Ariège Site Planner
function planAllRegions(ctx: GeneratorContext): Record<string, RegionSite> {
  const placed: RegionSite[] = [];
  const sites: Record<string, RegionSite> = {};
  const pickSite = (
    id: string, targetX: number, targetZ: number, searchR: number, siteRad: number, minWaterClear: number,
    opts?: { prefH?: number; maxH?: number; minH?: number; nearRiver?: 'trib' | 'main'; riverOffsetDist?: number; sepPad?: number }
  ): RegionSite => {
    let bestX = targetX, bestZ = targetZ, bestScore = 1e9;
    const sep = opts?.sepPad ?? 26;
    for (let dz = -searchR; dz <= searchR; dz += 4) {
      for (let dx = -searchR; dx <= searchR; dx += 4) {
        if (dx * dx + dz * dz > searchR * searchR) continue;
        const cx = clamp(Math.round(targetX + dx), siteRad + 16, ctx.W - siteRad - 16);
        const cz = clamp(Math.round(targetZ + dz), siteRad + 16, ctx.D - siteRad - 16);
        if (ctx.rivers.waterDist(cx, cz) < minWaterClear) continue;
        if (placed.some((o) => Math.hypot(cx - o.x, cz - o.z) < siteRad + o.rad + sep)) continue;
        const ch = getH(ctx, cx, cz);
        if ((opts?.maxH !== undefined && ch > opts.maxH) || (opts?.minH !== undefined && ch < opts.minH)) continue;
        let score = terrainRoughness(ctx.height, ctx.W, ctx.D, cx, cz, Math.min(siteRad, 14)) * 3.5 + Math.hypot(cx - targetX, cz - targetZ) * 0.25;
        if (opts?.prefH !== undefined) score += Math.abs(ch - opts.prefH) * 1.4;
        if (opts?.nearRiver) {
          score += Math.abs(ctx.rivers.nearestSample(cx, cz, opts.nearRiver).signedDist - (opts.riverOffsetDist ?? siteRad + 6)) * 1.6;
        }
        score += (ctx.rng() - 0.5) * 1.2;
        if (score < bestScore) { bestScore = score; bestX = cx; bestZ = cz; }
      }
    }
    const site: RegionSite = { id, x: bestX, z: bestZ, h: getH(ctx, bestX, bestZ), rad: siteRad, spawnX: bestX, spawnZ: bestZ, gates: [[bestX, bestZ + siteRad]] };
    placed.push(site); sites[id] = site;
    return site;
  };
  const j = (a: number) => Math.round((ctx.rng() * 2 - 1) * a);
  sites.montaillou = pickSite('montaillou', 695 + j(16), 535 + j(12), 24, 30, 28, { prefH: 9.6, minH: 6.0, maxH: 14.5 });
  sites.valfoix = pickSite('valfoix', 208 + j(12), 216 + j(12), 24, 24, 26, { prefH: 3.0, maxH: 6.5 });
  sites.wheat_farms = pickSite('wheat_farms', 268 + j(12), 432 + j(10), 28, 18, 16, { nearRiver: 'main', riverOffsetDist: 22, prefH: 2.8, maxH: 6.5 });
  sites.pine_crossroads = pickSite('pine_crossroads', 378 + j(14), 526 + j(12), 24, 16, 19, { prefH: 4.8, maxH: 9.0 });
  sites.hamlet_switchback = pickSite('hamlet_switchback', 492 + j(12), 672 + j(12), 24, 13, 18, { prefH: 6.6 });
  sites.prades_village = pickSite('prades_village', 536 + j(12), 556 + j(10), 24, 15, 18, { prefH: 8.2 });
  sites.camurac_frontier = pickSite('camurac_frontier', 854 + j(10), 524 + j(12), 22, 15, 18, { prefH: 10.2 });
  sites.comus_pastures = pickSite('comus_pastures', 678 + j(12), 382 + j(10), 24, 15, 18, { prefH: 9.4 });
  sites.shepherd_passes = pickSite('shepherd_passes', 506 + j(14), 336 + j(10), 24, 16, 18, { prefH: 9.8, minH: 5.5, maxH: 15.0 });
  const midTrib = ctx.rivers.trib[Math.floor(ctx.rivers.trib.length * 0.56)];
  sites.river_shrine = pickSite('river_shrine', Math.round(midTrib.x - 16), Math.round(midTrib.z + 6), 24, 13, 11, { nearRiver: 'trib', riverOffsetDist: 14, maxH: 9.0 });
  const upTrib = ctx.rivers.trib[Math.floor(ctx.rivers.trib.length * 0.28)];
  sites.gorges_de_la_frau = pickSite('gorges_de_la_frau', Math.round(upTrib.x + 16), Math.round(upTrib.z + 4), 24, 14, 11, { nearRiver: 'trib', riverOffsetDist: 14 });
  sites.montsegur_crag = pickSite('montsegur_crag', 486 + j(12), 146 + j(10), 24, 16, 18, { prefH: 12.2, minH: 7.0 });
  sites.sunken_abbey = pickSite('sunken_abbey', 824 + j(12), 216 + j(12), 24, 16, 18, { prefH: 8.5, maxH: 13.5 });
  sites.ax_les_thermes = pickSite('ax_les_thermes', 462 + j(12), 818 + j(12), 24, 17, 18, { prefH: 4.0, maxH: 8.5 });
  sites.silver_mines = pickSite('silver_mines', 762 + j(12), 794 + j(12), 24, 16, 18, { prefH: 6.2, minH: 3.5, maxH: 11.5 });
  sites.watchtower_ridge = pickSite('watchtower_ridge', 852 + j(10), 676 + j(10), 22, 14, 18, { prefH: 10.6, minH: 6.0, maxH: 15.0 });
  return sites;
}

// Stage 4A: Montaillou — Terraced Pyrenean Hillside Village
function buildMontaillouVillage(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site;
  const hLow = clamp(Math.round(site.h * 2) / 2, 7.0, 10.2), hMid = hLow + 1.72, hCrag = hLow + 3.85;
  const cryptX = cx - 8.2, cryptZ = cz - 25.2;
  // Sculpt northern Château crag, crypt & western switchback trail FIRST so upper village terrace stays 100% level
  flattenDisc(ctx.height, ctx.W, ctx.D, cx - 0.8, cz - 22.6, hCrag, 5.8, 8.4, ctx.rivers, ctx.padLock);
  flattenDisc(ctx.height, ctx.W, ctx.D, cryptX, cryptZ, hCrag, 3.6, 4.2, ctx.rivers, ctx.padLock);
  for (let s = 0; s <= 10; s++) {
    const t = s / 10, px = lerp(cx - 5.5, cryptX + 1.2, t), pz = lerp(cz - 19.6, cryptZ + 2.2, t);
    flattenDisc(ctx.height, ctx.W, ctx.D, px, pz, hCrag, 1.6, 2.6, ctx.rivers, ctx.padLock);
    paintRoadDisc(ctx, px, pz, 1.4, 5, true);
  }
  const trailPts: Array<[number, number, number]> = [
    [cx - 13.8, cz - 6.8, hMid], [cx - 13.4, cz - 10.2, hMid],
    [cx - 11.4, cz - 14.2, lerp(hMid, hCrag, 0.44)], [cx - 8.2, cz - 17.8, lerp(hMid, hCrag, 0.78)], [cx - 2.0, cz - 19.6, hCrag], [cx - 0.5, cz - 19.2, hCrag],
  ];
  for (let i = 0; i < trailPts.length - 1; i++) {
    const [ax, az, ah] = trailPts[i], [bx, bz, bh] = trailPts[i + 1];
    for (let s = 0; s <= 16; s++) {
      const t = s / 16, tx = lerp(ax, bx, t), tz = lerp(az, bz, t);
      flattenDisc(ctx.height, ctx.W, ctx.D, tx, tz, lerp(ah, bh, t), 2.0, 3.4, ctx.rivers, ctx.padLock);
      paintRoadDisc(ctx, tx, tz, 1.85, 5, true);
    }
  }
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz + 7.8, 19.6, 10.8, hLow, 15.5, ctx.rivers, ctx.padLock);
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz - 6.0, 17.0, 4.4, hMid, 6.8, ctx.rivers, ctx.padLock);
  for (let dx = -16; dx <= 16; dx++) {
    const x = Math.round(cx + dx);
    if (Math.abs(dx) <= 1) continue;
    for (let dz = 0; dz <= 3; dz++) ctx.height[Math.round(cz + dz) * ctx.W + x] = hLow;
    for (let dz = -5; dz <= -2; dz++) ctx.height[Math.round(cz + dz) * ctx.W + x] = hMid;
    ctx.height[Math.round(cz - 1) * ctx.W + x] = lerp(hMid, hLow, 0.55);
  }
  for (let dx = -1; dx <= 1; dx++) {
    const x = Math.round(cx + dx);
    ctx.height[Math.round(cz + 2) * ctx.W + x] = hLow;
    ctx.height[Math.round(cz + 1) * ctx.W + x] = hLow;
    ctx.height[Math.round(cz) * ctx.W + x] = hLow;
    ctx.height[Math.round(cz - 1) * ctx.W + x] = lerp(hLow, hMid, 0.42);
    ctx.height[Math.round(cz - 2) * ctx.W + x] = hMid;
  }
  for (let dz = -2; dz <= 2; dz++) for (let dx = -15; dx <= 15; dx++) ctx.padLock[Math.round(cz + dz) * ctx.W + Math.round(cx + dx)] = 2;
  paintTileRect(ctx, cx, cz + 4, 18.0, 16.0, 0);
  const lane: Array<[number, number]> = [[cx + 1.0, cz + 19.5], [cx + 1.5, cz + 12.5], [cx - 1.5, cz + 8.5], [cx - 0.5, cz + 5.0], [cx, cz + 2.0]];
  for (let i = 0; i < lane.length - 1; i++) {
    for (let s = 0; s <= 12; s++) paintRoadDisc(ctx, lerp(lane[i][0], lane[i + 1][0], s / 12), lerp(lane[i][1], lane[i + 1][1], s / 12), 2.1, 4, true);
  }
  paintRoadDisc(ctx, cx + 1.4, cz + 6.4, 2.8, 4, true);
  for (let x = cx - 14.5; x <= cx + 14.5; x += 1.4) paintRoadDisc(ctx, x, cz + 6.8 + Math.sin((x - cx) * 0.22) * 1.0, 1.45, 4, true);
  for (let x = cx - 12.6; x <= cx + 11.8; x += 1.2) paintRoadDisc(ctx, x, cz + 14.4, 1.35, 6, true);
  for (let x = cx - 12.2; x <= cx + 12.2; x += 1.2) paintRoadDisc(ctx, x, cz - 3.6 - Math.cos(((x - cx) / 13) * Math.PI * 0.5) * 0.9 + 0.5, 1.45, 4, true);
  for (let z = cz - 3.5; z <= cz + 3.0; z += 0.8) paintRoadDisc(ctx, cx, z, 1.4, 4, true);
  // Natural packed-earth cottage workyards & sheepfold approaches (leaving lush green grass between ostals!)
  for (const [ox, oz, rad] of [[-7.6, 5.2, 1.8], [7.2, 5.2, 1.8], [4.6, -5.8, 1.8], [-4.4, -5.4, 1.8]] as Array<[number, number, number]>) {
    paintTileDisc(ctx, cx + ox, cz + oz, rad, 5, true);
  }
  placeInst(ctx, 'kit_stone_staircase_wide', cx, cz - 0.1, 0, 1.0, 'montaillou', 'Parish Terrace Stairs', { yOverride: hLow, skipOcc: true });
  ctx.occ.addClearBox(cx, cz - 0.1, 0, 2.0, 3.2, 'stairs');
  for (const wx of [-3.6, -7.6, -11.6, 3.6, 7.6, 11.6]) {
    placeInst(ctx, 'kit_retaining_wall_straight', cx + wx, cz - 0.85, 0, 1.0, 'montaillou', undefined, { yOverride: hLow, occRadius: 1.6 });
  }
  const udc: PlaceOpts = { registerDoorway: true, registerChimney: true, padY: hMid }, udr: PlaceOpts = { registerDoorway: true, padY: hMid };
  const ldc: PlaceOpts = { registerDoorway: true, registerChimney: true, padY: hLow }, ldr: PlaceOpts = { registerDoorway: true, padY: hLow };
  for (const [asset, ox, oz, tx, tz, sc, label, opts] of [
    ['bldg_parish_rectory', 4.8, -8.2, 4.5, -3.6, 1.18, 'Parish Rectory & Chapel House', udc],
    ['terrain_cottage', -4.4, -7.4, -4.2, -3.6, 1.12, 'Clergue Family Ostal', udc],
    ['bldg_herbalist_ostal', -10.8, -6.4, -10.2, -3.6, 1.10, 'Planissoles Herbalist Ostal', udc],
    ['bldg_upper_weaver_ostal', 11.2, -6.5, 10.4, -3.6, 1.08, "Upper Weaver's Ostal", udr],
    ['bldg_maury_shepherd_ostal', -8.0, 3.0, -7.6, 6.8, 1.08, 'Maury Shepherd Ostal', ldc],
    ['bldg_woodcutter_cottage', -13.8, 3.8, -13.2, 7.6, 1.06, 'West Lane Woodcutter Cottage', ldr],
    ['bldg_southwest_ostal', -6.6, 11.4, -6.4, 7.0, 1.06, 'South-West Ostal', ldr],
    ['bldg_west_pasture_ostal', -14.8, 11.6, -13.8, 7.2, 1.04, 'West Pasture Ostal', ldr],
    ['bldg_village_bakery', 7.4, 3.6, 7.2, 6.8, 1.12, "Village Baker's Ostal", ldc],
    ['bldg_east_lane_ostal', 13.4, 3.8, 13.0, 7.2, 1.06, 'East Lane Ostal', ldr],
    ['bldg_southeast_ostal', 7.2, 11.4, 7.0, 7.0, 1.06, 'South-East Ostal', ldr],
    ['bldg_east_pasture_ostal', 14.6, 11.4, 13.6, 7.2, 1.04, 'East Pasture Ostal', ldr],
    ['bldg_southwest_ostal', -12.6, 18.2, -11.4, 14.4, 1.04, "Grazide Lizier's Ostal", ldr],
    ['bldg_east_lane_ostal', 11.8, 18.2, 10.8, 14.4, 1.05, "Guillaume Fort's Ostal", ldr],
  ] as Array<[string, number, number, number, number, number, string, PlaceOpts]>) {
    const b = placeInst(ctx, asset, cx + ox, cz + oz, yawToward(cx + ox, cz + oz, cx + tx, cz + tz), sc, 'montaillou', label, opts);
    connectDoorToTarget(ctx, b, cx + tx, cz + tz, 5, 1.35);
  }
  // Sablayrolles 1999 Le Castellas bailey curtain wall & dry ditch along the northern summit crag
  placeInst(ctx, 'kit_castellas_bailey_wall', cx + 5.8, cz - 23.4, -0.35, 1.0, 'montaillou', 'Le Castellas Bailey Curtain', { occRadius: 2.0, padY: hCrag });
  placeInst(ctx, 'kit_castellas_bailey_wall', cx + 8.4, cz - 20.4, -1.25, 0.96, 'montaillou', 'Le Castellas Eastern Rampart', { occRadius: 2.0, padY: hCrag });
  placeInst(ctx, 'kit_castellas_bailey_wall', cx + 0.6, cz - 26.8, 0.05, 1.02, 'montaillou', 'Le Castellas Northern Curtain', { occRadius: 2.0, padY: hCrag });
  placeInst(ctx, 'kit_castellas_bailey_wall', cx - 5.6, cz - 24.4, 0.42, 0.98, 'montaillou', 'Le Castellas Western Rampart', { occRadius: 2.0, padY: hCrag });
  // Isolated downslope Romanesque Chapelle Notre-Dame-de-Carnesses & dry-stone churchyard meadow south of Montaillou
  const chapX = cx + 4.5, chapZ = cz + 35.5, hChap = clamp(hLow - 1.35, 4.8, 9.0);
  flattenRect(ctx.height, ctx.W, ctx.D, chapX, chapZ, 12.5, 10.5, hChap, 9.5, ctx.rivers, ctx.padLock);
  for (let s = 0; s <= 18; s++) {
    const t = s / 18, px = lerp(cx + 1.0, chapX, t), pz = lerp(cz + 18.8, chapZ - 6.8, t);
    flattenDisc(ctx.height, ctx.W, ctx.D, px, pz, lerp(hLow, hChap, t), 1.8, 3.6, ctx.rivers, ctx.padLock);
    paintRoadDisc(ctx, px, pz, 1.45, 5, true);
  }
  paintTileDisc(ctx, chapX, chapZ, 8.2, 0, true);
  const chap = placeInst(ctx, 'bldg_carnesses_chapel', chapX, chapZ, Math.PI, 1.08, 'montaillou', 'Chapelle Notre-Dame-de-Carnesses', { registerDoorway: true, occRadius: 3.4, padY: hChap });
  connectDoorToTarget(ctx, chap, chapX, chapZ - 7.8, 4, 1.55);
  placeBatch(ctx, chapX, chapZ, 'montaillou', [
    ['kit_carnesses_cemetery_wall', -6.8, -5.8, 0, 1.0, undefined, { occRadius: 1.4, padY: hChap }],
    ['kit_carnesses_cemetery_wall', 6.8, -5.8, 0, 1.0, undefined, { occRadius: 1.4, padY: hChap }],
    ['kit_carnesses_cemetery_wall', -8.6, 0.2, Math.PI / 2, 1.0, undefined, { occRadius: 1.4, padY: hChap }],
    ['kit_carnesses_cemetery_wall', 8.6, 0.2, Math.PI / 2, 1.0, undefined, { occRadius: 1.4, padY: hChap }],
    ['kit_carnesses_cemetery_wall', -4.2, 6.4, 0, 1.0, undefined, { occRadius: 1.4, padY: hChap }],
    ['kit_carnesses_cemetery_wall', 4.2, 6.4, 0, 1.0, undefined, { occRadius: 1.4, padY: hChap }],
    ['terrain_abbey_graves', -5.4, 2.4, 0.12, 0.84, 'Carnesses Churchyard Crosses', { occRadius: 1.2, padY: hChap }],
    ['terrain_abbey_graves', 5.4, 2.2, -0.18, 0.84, 'Parish Burial Meadow', { occRadius: 1.2, padY: hChap }],
    ['tree_alpine_cypress', -7.6, -3.6, 0.2, 0.94, undefined, { occRadius: 1.0 }],
    ['tree_alpine_cypress', 7.6, -3.6, -0.2, 0.94, undefined, { occRadius: 1.0 }],
    ['npc_villager_woman', 2.4, -6.4, 2.8, 1.0, 'Sybille Peyre (Vigil Pilgrim)', { skipOcc: true }],
  ]);
  markNoGoDisc(ctx, chapX, chapZ, 11.5);
  ctx.lightAnchors.push({ hex: 0xffc864, x: chapX, y: hChap + 2.8, z: chapZ - 5.2, intensity: 14, dist: 18, flicker: true });
  placeBatch(ctx, cx, cz, 'montaillou', [
    ['tree_blossoming_apple_orchard', 15.8, -3.6, 0.4, 0.88, undefined, { occRadius: 1.6 }],
    ['tree_alpine_cypress', 8.0, -9.0, 0.2, 0.92, undefined, { occRadius: 1.0 }],
    ['terrain_stone_well', 3.6, 6.6, 0.35, 1.02, 'Montaillou Village Well', { occRadius: 1.15 }],
    ['terrain_market_stall', -4.4, 6.4, Math.PI / 2, 0.96, 'Village Produce Stall', { occRadius: 1.45 }],
    ['prop_street_lantern_bench', -2.6, 2.8, 0.0, 0.95, undefined, { occRadius: 0.95 }],
    ['prop_street_lantern_bench', 3.0, 11.8, -1.3, 0.95, undefined, { occRadius: 0.95 }],
    ['prop_woodpile_shed', -10.8, 13.8, 0.4, 0.96, undefined, { occRadius: 1.2 }],
    ['prop_laundry_garden_patch', 11.2, 13.8, -0.3, 0.96, undefined, { occRadius: 1.4 }],
    ['prop_flowerbed_shrub_planter', 2.0, -4.4, 0.0, 0.92, undefined, { occRadius: 0.9 }],
    ['prop_crates_barrels_cluster', 10.6, 3.4, -0.4, 0.94, undefined, { occRadius: 1.0 }],
    ['prop_timber_fence_pen', -19.2, -1.2, 0.22, 1.0, undefined, { occRadius: 1.8 }],
    ['prop_timber_fence_pen', 19.2, 1.2, -0.22, 1.0, undefined, { occRadius: 1.8 }],
  ]);
  markNoGoDisc(ctx, cx - 19.2, cz - 1.2, 3.2);
  markNoGoDisc(ctx, cx + 19.2, cz + 1.2, 3.2);
  placeBatch(ctx, cx, cz, 'montaillou', [
    ['npc_sheep_flock', -17.5, -2.2, 0.7, 1.0, 'West Pasture Sheep Flock', { occRadius: 0.7 }],
    ['npc_sheep_flock', -15.8, -4.0, 1.3, 0.96, 'West Pasture Ewe', { occRadius: 0.7 }],
    ['npc_sheep_flock', 17.4, 0.4, -0.8, 1.0, 'East Meadow Sheep Flock', { occRadius: 0.7 }],
    ['npc_sheep_flock', 16.0, 2.6, -1.5, 0.96, 'East Meadow Ewe', { occRadius: 0.7 }],
    ['animal_shepherd_dog', -15.0, -0.8, 0.9, 1.0, 'West Pasture Patou', { skipOcc: true }],
    ['animal_shepherd_dog', 15.2, -1.2, -0.9, 1.0, 'East Meadow Patou', { skipOcc: true }],
    ['animal_pasture_cow', -16.2, 14.0, 0.6, 1.0, 'Montaillou Meadow Cow', { skipOcc: true }],
    ['animal_pasture_cow', 17.0, 13.4, -0.7, 1.0, 'Gascon Pasture Cow', { skipOcc: true }],
    ['animal_mountain_goat', 5.8, -20.6, -0.9, 1.0, 'Château Crag Izard', { skipOcc: true }],
    ['animal_mountain_goat', -7.2, -19.2, 0.8, 1.0, 'Alpine Cliff Goat', { skipOcc: true }],
    ['animal_red_squirrel', 15.0, -5.0, 0.4, 1.0, 'Orchard Red Squirrel', { skipOcc: true }],
    ['animal_red_squirrel', -14.8, -6.2, -0.5, 1.0, 'Terrace Red Squirrel', { skipOcc: true }],
    ['animal_red_squirrel', 9.2, -8.0, 1.1, 1.0, 'Rectory Red Squirrel', { skipOcc: true }],
    ['animal_town_rat', -11.0, 12.2, 0.3, 1.0, 'Woodshed Rat', { skipOcc: true }],
    ['animal_town_rat', 9.0, 7.2, -0.8, 1.0, 'Cellar Rat', { skipOcc: true }],
    ['terrain_cliff_arch', -10.0, -15.8, 0.75, 1.08, 'Château Switchback Rock Arch', { skipOcc: true }],
    ['bldg_montaillou_chateau', -0.5, -22.4, 0.05, 1.24, 'Château de Montaillou (Castellan Keep)', { registerDoorway: true, registerChimney: true, occRadius: 3.1, padY: hCrag }],
  ]);
  connectDoorToTarget(ctx, ctx.instances[ctx.instances.length - 1], cx - 0.5, cz - 19.2, 5, 1.55);
  ctx.chateauTop = [cx - 0.5, getH(ctx, cx - 0.5, cz - 22.4) + 2.8, cz - 22.4];
  placeInst(ctx, 'kit_cliff_crypt_grate', cryptX, cryptZ, 0.42, 1.05, 'montaillou', 'Hidden Château Crypt Cleft (Dungeon Portal)', { occRadius: 2.0 });
  placeInst(ctx, 'rock_scree_talus_pile', cryptX + 0.9, cryptZ + 1.3, 0.35, 1.08, 'montaillou', 'Collapsed Château Masonry', { skipOcc: true });
  ctx.cryptCleft = [cryptX, getH(ctx, cryptX, cryptZ) + 1.6, cryptZ];
  ctx.cryptExit = [cryptX + 2.2, cryptZ + 3.4];
  placeBatch(ctx, cx, cz, 'montaillou', [
    ['npc_village_priest', 4.8, -4.0, 0.0, 1.0, 'Father Bernard Clergue', { occRadius: 0.7 }], ['npc_villager_man', -2.4, 5.2, 0.85, 1.0, 'Pierre Maury (Shepherd)', { occRadius: 0.7 }],
    ['npc_villager_woman', -9.8, -3.6, 0.25, 1.0, 'Beatrice de Planissoles', { occRadius: 0.7 }], ['npc_villager_woman', 5.2, 5.2, -0.5, 1.0, 'Village Baker', { occRadius: 0.7 }],
    ['npc_villager_man', -10.6, 7.2, 1.1, 1.0, 'Montaillou Woodcutter', { occRadius: 0.7 }], ['npc_villager_man', -4.0, -4.2, 0.2, 1.0, 'Pons Clergue', { skipOcc: true }],
    ['npc_villager_woman', -6.0, -4.0, 0.6, 1.0, 'Mengarde Clergue', { skipOcc: true }], ['npc_villager_woman', -6.0, 5.0, 0.9, 1.0, 'Guillemette Maury', { skipOcc: true }],
    ['npc_villager_man', -14.0, 2.0, 0.7, 1.0, 'Jean Maury', { skipOcc: true }], ['npc_villager_man', 9.0, -4.0, -0.4, 1.0, 'Raymond Maury (Parish Weaver)', { skipOcc: true }],
    ['npc_villager_woman', 6.0, 8.2, -0.8, 1.0, 'Fabrisse Rives', { skipOcc: true }], ['npc_villager_woman', 12.0, -3.0, -0.6, 1.0, 'Grazide Rives', { skipOcc: true }],
    ['npc_villager_woman', 5.0, 7.0, -0.9, 1.0, 'Brune Pourcel', { skipOcc: true }], ['npc_villager_woman', -4.0, 7.2, 1.2, 1.0, 'Alazaïs Azéma', { skipOcc: true }],
    ['npc_villager_man', -3.0, 4.0, 0.3, 1.0, 'Pierre Azéma', { skipOcc: true }], ['npc_villager_man', 9.0, 13.0, -0.5, 1.0, 'Raymond Belot', { skipOcc: true }],
    ['npc_villager_woman', 11.0, 8.0, -0.9, 1.0, 'Guillemette Belot', { skipOcc: true }], ['npc_villager_man', -7.0, 14.0, 0.5, 1.0, 'Arnaud Vital (Village Cobbler)', { skipOcc: true }],
    ['npc_villager_woman', 15.0, 3.0, -1.1, 1.0, 'Alazaïs Fauré', { skipOcc: true }],
    ['npc_villager_man', -11.0, -11.0, 0.4, 1.0, 'Bernard Marty (Highland Drover)', { skipOcc: true }],
  ]);
  site.spawnX = Math.round(cx - 0.5); site.spawnZ = Math.round(cz + 9.2);
  ctx.lightAnchors.push({ hex: 0xffb454, x: cx, y: hLow + 2.8, z: cz + 6.5, intensity: 18, dist: 24, flicker: true });
  site.gates = [[cx - 19, cz + 7], [cx + 19, cz + 7], [cx - 2, cz + 22]];
  markNoGoDisc(ctx, cx, cz - 2, 17); markNoGoDisc(ctx, cx, cz + 7.5, 18.0); markNoGoDisc(ctx, cx - 2, cz - 22, 12);
  for (const [gx, gz] of site.gates) for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) ctx.roadNoGo[clamp(Math.round(gz + dz), 2, ctx.D - 3) * ctx.W + clamp(Math.round(gx + dx), 2, ctx.W - 3)] = 0;
}

// Stage 4B: Valfoix — Walled Occitan Bastide
function buildValfoixCity(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site;
  const hCity = clamp(Math.round(site.h * 2) / 2, 2.2, 10.5), hw = 20.0, hd = 18.0;
  flattenRect(ctx.height, ctx.W, ctx.D, cx, cz, hw + 14.5, hd + 14.5, hCity, 18.0, ctx.rivers, ctx.padLock);
  for (let dz = -hd - 2; dz <= hd + 2; dz++) for (let dx = -hw - 2; dx <= hw + 2; dx++) ctx.padLock[Math.round(cz + dz) * ctx.W + Math.round(cx + dx)] = 2;
  // Realistic medieval town ground: lush meadow turf base, cobbled Market Square & High Streets, narrow flagstone alleys, & packed-earth workyards (ZERO exterior West cobble!)
  paintTileRect(ctx, cx, cz, hw - 0.8, hd - 0.8, 0);
  paintTileRect(ctx, cx, cz, 2.2, hd + 3.0, 4);
  paintTileRect(ctx, cx + 2.2, cz, hw - 0.8, 2.0, 4);
  paintRoadDisc(ctx, cx, cz, 5.8, 4, true);
  paintTileRect(ctx, cx, cz - 10.8, hw - 2.6, 1.15, 6);
  paintTileRect(ctx, cx, cz + 10.8, hw - 2.6, 1.15, 6);
  paintTileRect(ctx, cx - 11.2, cz, 1.20, hd - 2.6, 6);
  paintTileRect(ctx, cx + 11.2, cz, 1.20, hd - 2.6, 6);
  for (const [ox, oz, r] of [[7.4, -4.4, 2.1], [-7.4, -4.2, 2.1], [-15.8, 0.4, 1.8]] as Array<[number, number, number]>) {
    paintTileDisc(ctx, cx + ox, cz + oz, r, 5, true);
  }
  for (let z = cz - hd - 3; z <= cz + hd + 3; z++) for (let x = cx - 2; x <= cx + 2; x++) ctx.roadMask[Math.round(z) * ctx.W + Math.round(x)] = 1;
  for (let x = cx - hw + 2; x <= cx + hw + 3; x++) for (let z = cz - 2; z <= cz + 2; z++) ctx.roadMask[Math.round(z) * ctx.W + Math.round(x)] = 1;
  for (const [dx, dz] of [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]] as Array<[number, number]>) placeInst(ctx, 'terrain_city_corner_tower', cx + dx, cz + dz, 0, 1.22, 'valfoix', 'Valfoix Corner Bastion', { occRadius: 1.95 });
  // Watertight overlapping perimeter walls (>= 0.35m positive masonry overlap past battered corner bastion chord & into every gate pier!)
  placeInst(ctx, 'terrain_city_gate', cx, cz - hd, 0, 1.18, 'valfoix', 'Valfoix North Gate', { skipOcc: true });
  for (const dx of [-17.68, -14.35, -11.02, -7.68, -4.35, 4.35, 7.68, 11.02, 14.35, 17.68]) placeInst(ctx, Math.abs(dx) === 7.68 ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk', cx + dx, cz - hd, Math.PI, 1.04, 'valfoix', undefined, { occRadius: 1.65 });
  placeInst(ctx, 'terrain_city_gate', cx, cz + hd, Math.PI, 1.18, 'valfoix', 'Valfoix South Gate', { skipOcc: true });
  for (const dx of [-17.68, -14.35, -11.02, -7.68, -4.35, 4.35, 7.68, 11.02, 14.35, 17.68]) placeInst(ctx, Math.abs(dx) === 7.68 ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk', cx + dx, cz + hd, 0, 1.04, 'valfoix', undefined, { occRadius: 1.65 });
  for (const dz of [-15.68, -11.76, -7.84, -3.92, 0, 3.92, 7.84, 11.76, 15.68]) placeInst(ctx, 'kit_city_wall_catwalk', cx - hw, cz + dz, Math.PI / 2, 1.04, 'valfoix', undefined, { occRadius: 1.65 });
  placeInst(ctx, 'terrain_city_gate', cx + hw, cz, -Math.PI / 2, 1.16, 'valfoix', 'Valfoix East Market Gate', { skipOcc: true });
  for (const dz of [-15.68, -11.89, -8.10, -4.30, 4.30, 8.10, 11.89, 15.68]) placeInst(ctx, 'kit_city_wall_catwalk', cx + hw, cz + dz, -Math.PI / 2, 1.04, 'valfoix', undefined, { occRadius: 1.65 });
  const dc: PlaceOpts = { registerDoorway: true, registerChimney: true, padY: hCity }, dr: PlaceOpts = { registerDoorway: true, padY: hCity };
  placeBatch(ctx, cx, cz, 'valfoix', [
    ['prop_town_fountain_plaza', 0, 0, 0, 1.08, 'Valfoix Market Fountain', { occRadius: 1.25 }],
    ['terrain_market_stall', -4.7, -4.5, Math.atan2(4.7, 4.5), 0.96, 'Crimson Cloth Market Stall', { occRadius: 1.35 }],
    ['kit_market_stall_green', 4.7, -4.5, Math.atan2(-4.7, 4.5), 0.96, 'Green Herb & Produce Stall', { occRadius: 1.35 }],
    ['kit_market_stall_blue', 4.7, 4.5, Math.atan2(-4.7, -4.5), 0.96, 'Azure Spice & Wool Stall', { occRadius: 1.35 }],
    ['terrain_bounty_board', -4.6, 4.3, 2.35, 1.0, 'Valfoix Market Bounty Board', { occRadius: 0.9 }],
  ]);
  for (const [asset, ox, oz, yaw, sc, label, opts, tx, tz, tt] of [
    ['terrain_tavern_inn', -7.4, -7.0, 0, 1.18, 'The Golden Fleece Tavern', dc, -7.4, -1.8, 5],
    ['bldg_valfoix_carters_guildhall', -14.8, -7.0, 0, 1.08, "Carters' Guildhall", dr, -14.8, -1.8, 5],
    ['bldg_upper_weaver_ostal', -6.6, -13.6, Math.PI / 2, 1.02, 'North Gate Weaver Townhouse', dr, -1.8, -13.6, 6],
    ['bldg_maury_shepherd_ostal', -14.8, -13.6, Math.PI / 2, 1.0, 'West Rampart Merchant House', dr, -11.2, -13.6, 6],
    ['terrain_smithy_forge', 7.4, -7.0, 0, 1.18, "Master Guilhem's Forge & Anvil", dc, 7.4, -1.8, 5],
    ['bldg_valfoix_armorer_house', 14.8, -7.0, 0, 1.08, "Armorer's Townhouse", dr, 14.8, -1.8, 6],
    ['bldg_valfoix_counting_house', 6.6, -13.6, -Math.PI / 2, 1.06, 'Merchant Counting-House', dr, 1.8, -13.6, 6],
    ['bldg_village_bakery', 14.8, -13.6, -Math.PI / 2, 1.0, 'NE Rampart Chandler House', dr, 11.2, -13.6, 6],
    ['bldg_valfoix_apothecary', -7.4, 7.0, Math.PI, 1.14, 'Valfoix Apothecary Shop', dc, -7.4, 1.8, 6],
    ['bldg_valfoix_silk_weaver', -14.8, 7.0, Math.PI, 1.08, "Silk Weaver's House", dr, -14.8, 1.8, 6],
    ['bldg_valfoix_south_bakery', -6.6, 13.6, Math.PI / 2, 1.02, 'South Gate Bakery', dr, -1.8, 13.6, 6],
    ['bldg_southwest_ostal', -14.8, 13.6, Math.PI / 2, 1.0, 'SW Quarter Weaver Ostal', dr, -11.2, 13.6, 6],
    ['bldg_valfoix_tribunal_courthouse', 7.4, 7.0, Math.PI, 1.18, 'Valfoix Tribunal Courthouse', dr, 7.4, 1.8, 6],
    ['bldg_valfoix_chancellery', 14.8, 7.0, Math.PI, 1.08, "Magistrate's Chancellery", dr, 14.8, 1.8, 6],
    ['bldg_valfoix_watch_barracks', 6.6, 13.6, -Math.PI / 2, 1.06, 'Watch Barracks', dr, 1.8, 13.6, 6],
    ['bldg_herbalist_ostal', 14.8, 13.6, -Math.PI / 2, 1.0, "SE Rampart Scribe's House", dr, 11.2, 13.6, 6],
  ] as Array<[string, number, number, number, number, string, PlaceOpts, number, number, number]>) {
    connectDoorToTarget(ctx, placeInst(ctx, asset, cx + ox, cz + oz, yaw, sc, 'valfoix', label, opts), cx + tx, cz + tz, tt, 1.35);
  }
  placeBatch(ctx, cx, cz, 'valfoix', [
    ['prop_tavern_tables_patio', -9.6, -4.4, 0, 0.92, 'Tavern Courtyard Tables', { occRadius: 1.0 }],
    ['terrain_stone_well', -15.8, 0.4, 0.4, 0.96, 'West Quarter Well', { occRadius: 1.05 }],
    ['terrain_merchant_wagon', -17.4, -3.6, 0.12, 0.94, 'Carters Supply Wagon', { occRadius: 1.4 }],
    ['terrain_hay_cart', 9.5, -4.2, -0.2, 0.92, 'Smithy Coal Cart', { occRadius: 1.25 }],
    ['prop_street_lantern_bench', -3.2, -9.2, Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_street_lantern_bench', 3.2, -9.2, -Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_street_lantern_bench', -3.2, 9.2, Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_street_lantern_bench', 3.2, 9.2, -Math.PI / 2, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_flowerbed_shrub_planter', -4.6, -9.0, 0, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_flowerbed_shrub_planter', 4.6, 9.0, 0, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_flowerbed_shrub_planter', -4.6, 9.0, 0, 0.92, undefined, { occRadius: 0.85 }],
    ['prop_crates_barrels_cluster', 9.4, -8.8, 0.3, 0.94, undefined, { occRadius: 0.95 }],
    ['prop_crates_barrels_cluster', -17.4, 10.4, -0.3, 0.94, undefined, { occRadius: 0.95 }],
    ['prop_laundry_garden_patch', -17.4, -10.4, 0.2, 0.9, undefined, { occRadius: 1.1 }],
    ['prop_woodpile_shed', 17.4, -10.4, -0.1, 0.92, undefined, { occRadius: 1.1 }],
  ]);
  for (const [asset, ox, oz, label, tx, tz] of [
    ['bldg_east_lane_ostal', hw + 7.2, -6.6, 'East Gate Suburb Cottage', hw + 6.8, -0.8],
    ['bldg_southeast_ostal', hw + 7.2, 6.8, 'Quarry Road Suburb Ostal', hw + 6.8, 0.8],
    ['bldg_west_pasture_ostal', -6.8, hd + 6.8, 'South Gate Suburb Cottage', -0.8, hd + 6.4],
  ] as Array<[string, number, number, string, number, number]>) {
    const flipS = oz > hd && cz + oz > ctx.D - 15, sx = cx + ox, sz = flipS ? cz - hd - 6.8 : cz + oz, ttz = flipS ? -hd - 6.4 : tz;
    if (ctx.rivers.waterDist(sx, sz) > 6.5) {
      const sub = placeInst(ctx, asset, sx, sz, yawToward(sx, sz, cx + tx, cz + ttz), 1.02, 'valfoix', flipS ? 'North Gate Suburb Cottage' : label, { registerDoorway: true, padY: hCity });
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
    ['npc_villager_man', 6.0, 5.0, -2.6, 1.0, 'Notary Peire de Foix', { skipOcc: true }],
    ['npc_villager_man', 1.0, -2.5, 0.2, 1.0, 'Brother Guiraut (Mendicant Friar)', { skipOcc: true }],
    ['npc_villager_woman', -14.0, 1.0, 0.9, 1.0, 'Jacotte the Laundress', { skipOcc: true }],
    ['npc_villager_man', 7.0, -4.0, 0.1, 1.0, 'Apprentice Hugo', { skipOcc: true }],
    ['npc_villager_man', -13.0, -4.0, 0.4, 1.0, 'Maître Estève (Guild Carter)', { skipOcc: true }],
    ['npc_villager_woman', -12.0, 4.0, 1.2, 1.0, 'Alix the Silk-Spinner', { skipOcc: true }],
    ['npc_villager_man', 12.0, -11.0, -0.4, 1.0, 'Pons the Chandler', { skipOcc: true }],
    ['npc_villager_woman', -5.0, 12.0, 0.8, 1.0, "Marguerite the Baker's Daughter", { skipOcc: true }],
    ['npc_villager_man', 5.0, -12.0, -0.6, 1.0, 'Clerk Bernat (Counting-House)', { skipOcc: true }],
    ['npc_villager_man', 16.0, 1.0, -1.5, 1.0, 'Old Mason Jordan', { skipOcc: true }],
    ['npc_villager_woman', -6.0, -3.0, 0.5, 1.0, 'Douce of Valfoix', { skipOcc: true }],
    ['npc_villager_man', -10.0, 12.0, 0.2, 1.0, 'Porter Guillem', { skipOcc: true }],
    ['npc_villager_woman', -5.0, -12.0, 0.6, 1.0, 'Esclarmonde (Retired Midwife)', { skipOcc: true }],
    ['npc_villager_man', 13.0, -4.0, -0.2, 1.0, "Armorer's Journeyman Marc", { skipOcc: true }],
    ['npc_villager_man', hw + 4.0, -4.0, 0.4, 1.0, 'Suburb Cottager Mateu', { skipOcc: true }],
    ['animal_shepherd_dog', -2.0, 1.0, 0.5, 1.0, 'Market Hound', { skipOcc: true }],
    ['animal_shepherd_dog', 13.0, 2.0, -0.9, 1.0, 'East Gate Dog', { skipOcc: true }],
    ['animal_town_rat', -12.0, -10.0, 0.3, 1.0, 'Alley Rat', { skipOcc: true }],
    ['animal_town_rat', 12.0, -5.0, -0.8, 1.0, 'Forge Alley Rat', { skipOcc: true }],
    ['animal_town_rat', -12.0, 9.0, 1.2, 1.0, 'Bakery Alley Rat', { skipOcc: true }],
    ['animal_town_rat', 12.0, 5.0, -1.4, 1.0, 'Courthouse Alley Rat', { skipOcc: true }],
    ['animal_red_squirrel', -11.0, -3.0, 0.4, 1.0, 'Courtyard Squirrel', { skipOcc: true }],
    ['animal_red_squirrel', hw + 6.0, 4.0, -0.7, 1.0, 'Suburb Red Squirrel', { skipOcc: true }],
    ['npc_tavern_keeper', -8.2, -4.8, 0, 1.0, 'Gaston of the Golden Fleece', { skipOcc: true }],
    ['npc_bard_troubadour', -7.0, -4.8, 0, 1.0, 'Occitan Tavern Troubadour', { skipOcc: true }],
    ['npc_blacksmith', 8.2, -4.8, 0, 1.0, 'Master Guilhem the Smith', { skipOcc: true }],
    ['npc_apothecary', -8.2, 4.8, Math.PI, 1.0, 'Valfoix Master Apothecary', { skipOcc: true }],
    ['npc_inquisitor', 8.2, 4.8, Math.PI, 1.0, 'Brother Matthieu (Inquisitor)', { skipOcc: true }],
  ]);
  addPickup(ctx, { id: 'pk_bounty_valfoix', zone: 'overworld', region: 'valfoix', kind: 'bounty', x: cx - 4.6, z: cz + 4.3, label: 'Valfoix Market Bounty Board' });
  ctx.lightAnchors.push(
    { hex: 0xffb454, x: cx, y: hCity + 3.4, z: cz, intensity: 22, dist: 28, flicker: true },
    { hex: 0xff8430, x: cx + 8.2, y: hCity + 2.4, z: cz - 7.0, intensity: 16, dist: 16, flicker: true }
  );
  site.spawnX = Math.round(cx); site.spawnZ = Math.round(cz + 3.6);
  site.gates = [[cx, cz - hd - 4], [cx + hw + 4, cz], [cx, cz + hd + 4]];
  markNoGoDisc(ctx, cx, cz, Math.hypot(hw, hd) + 1.5);
  for (const [gx, gz] of site.gates) {
    for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) {
      ctx.roadNoGo[clamp(Math.round(gz + dz), 2, ctx.D - 3) * ctx.W + clamp(Math.round(gx + dx), 2, ctx.W - 3)] = 0;
    }
  }
}

// Stage 5: A* Terrain-Following Roads & Perpendicular River Bridges
function buildRoadAndBridgeNetwork(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const sm = sites.silver_mines, mFx = Math.sin(-0.35), mFz = Math.cos(-0.35);
  markNoGoDisc(ctx, sm.x - mFx * 11.2, sm.z - mFz * 11.2, 8.8);
  const pt = (id: string): [number, number] => (id === 'silver_mines' ? [sm.x + mFx * 4.5, sm.z + mFz * 4.5] : [sites[id].x, sites[id].z]);
  const sv = ctx.rivers.nearestSample(sites.valfoix.x, sites.valfoix.z - 32, 'main').sample;
  const sideV = ((sites.valfoix.x - sv.x) * sv.nx + (sites.valfoix.z - 32 - sv.z) * sv.nz) >= 0 ? 1 : -1;
  const valWestBank: [number, number] = [clamp(Math.round(sv.x - sv.nx * sideV * 34), 24, ctx.W - 24), clamp(Math.round(Math.min(sv.z - sv.nz * sideV * 34, sites.valfoix.z - 26)), 24, ctx.D - 24)];
  const sa = ctx.rivers.nearestSample(sites.ax_les_thermes.x, sites.ax_les_thermes.z + 18, 'main').sample;
  const sideA = ((sites.ax_les_thermes.x - sa.x) * sa.nx + (sites.ax_les_thermes.z + 18 - sa.z) * sa.nz) >= 0 ? 1 : -1;
  const axWestBank: [number, number] = [clamp(Math.round(sa.x - sa.nx * sideA * 34), 24, ctx.W - 24), clamp(Math.round(sa.z - sa.nz * sideA * 34), 24, ctx.D - 24)];
  const routes: Array<{ from: [number, number]; to: [number, number]; cobble: boolean }> = [
    // Main Pays d'Aillou & Ariège Valley King's Roads
    { from: sites.montaillou.gates[0], to: pt('prades_village'), cobble: true },
    { from: pt('prades_village'), to: pt('pine_crossroads'), cobble: true },
    { from: pt('pine_crossroads'), to: pt('wheat_farms'), cobble: true },
    { from: pt('wheat_farms'), to: sites.valfoix.gates[2], cobble: true },
    { from: sites.montaillou.gates[1], to: pt('camurac_frontier'), cobble: true },
    { from: pt('prades_village'), to: pt('hamlet_switchback'), cobble: true },
    { from: pt('hamlet_switchback'), to: pt('ax_les_thermes'), cobble: true },
    // Northern Alpine & Cathar Refuge Trails
    { from: sites.montaillou.gates[0], to: pt('comus_pastures'), cobble: false },
    { from: pt('comus_pastures'), to: pt('gorges_de_la_frau'), cobble: false },
    { from: pt('gorges_de_la_frau'), to: pt('montsegur_crag'), cobble: false },
    { from: pt('montsegur_crag'), to: sites.valfoix.gates[1], cobble: false },
    { from: pt('comus_pastures'), to: pt('shepherd_passes'), cobble: false },
    { from: pt('shepherd_passes'), to: pt('river_shrine'), cobble: false },
    { from: pt('river_shrine'), to: pt('prades_village'), cobble: false },
    { from: pt('gorges_de_la_frau'), to: pt('sunken_abbey'), cobble: false },
    // Southern Silver Mines & Watchtower Ridge Paths
    { from: pt('ax_les_thermes'), to: pt('silver_mines'), cobble: true },
    { from: pt('silver_mines'), to: pt('watchtower_ridge'), cobble: false },
    { from: pt('watchtower_ridge'), to: pt('camurac_frontier'), cobble: false },
    { from: pt('sunken_abbey'), to: pt('camurac_frontier'), cobble: false },
    // West-Bank Ariège River Crossings (Foix Royal Post Road north of Valfoix West wall + Upper Ariège pass at Ax)
    { from: sites.valfoix.gates[0], to: valWestBank, cobble: true },
    { from: pt('ax_les_thermes'), to: axWestBank, cobble: false },
  ];
  const allPolylines: Array<{ pts: Array<[number, number]>; cobble: boolean }> = [];
  for (const rt of routes) {
    const raw = routeRoadAStar(ctx.W, ctx.D, ctx.height, ctx.rivers, ctx.roadNoGo, ctx.roadMask, ctx.bridges, rt.from[0], rt.from[1], rt.to[0], rt.to[1]);
    const locked = new Set<number>([0, raw.length - 1]);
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
            if (cand.x < 12 || cand.x > ctx.W - 12 || cand.z < 12 || cand.z > ctx.D - 12) continue;
            if (Math.hypot(cand.x - ctx.rivers.confluence[0], cand.z - ctx.rivers.confluence[1]) < 16) continue;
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
        const bridgeScale = clamp((span + 1.6) / 4.2, 1.65, 3.25), halfLen = 2.2 * bridgeScale, reach = Math.max(halfLen + 0.4, span * 0.5 + 0.4);
        const endA: [number, number] = [bcx - nx * reach, bcz - nz * reach], endB: [number, number] = [bcx + nx * reach, bcz + nz * reach];
        const bankY = clamp(Math.max(WATER_LEVEL + 0.78, (getH(ctx, bcx - nx * (reach + 1.5), bcz - nz * (reach + 1.5)) + getH(ctx, bcx + nx * (reach + 1.5), bcz + nz * (reach + 1.5))) * 0.5), WATER_LEVEL + 0.78, 3.6);
        flattenDisc(ctx.height, ctx.W, ctx.D, endA[0], endA[1], bankY, 2.8, 5.2, ctx.rivers, ctx.padLock);
        flattenDisc(ctx.height, ctx.W, ctx.D, endB[0], endB[1], bankY, 2.8, 5.2, ctx.rivers, ctx.padLock);
        bridge = { x: bcx, z: bcz, yaw: Math.atan2(-nz, nx), scale: bridgeScale, bankY, halfLen, halfW: 1.15 * bridgeScale, endA, endB, riverId: s.riverId };
        ctx.bridges.push(bridge);
        placeInst(ctx, 'terrain_stone_bridge', bridge.x, bridge.z, bridge.yaw, bridge.scale, 'wild_roads', bridge.riverId === 'main' ? "L'Hers Stone Arch Bridge" : 'Tributary Stone Bridge', { yOverride: bankY - 0.30 * bridgeScale, skipOcc: true });
        ctx.occ.addClearBox(bridge.x, bridge.z, bridge.yaw, bridge.halfLen + 4.0, bridge.halfW + 3.0, 'bridge');
        for (let k = -10; k <= 10; k++) {
          const t = k / 10;
          paintRoadDisc(ctx, bridge.x + nx * t * (reach + 3.4), bridge.z + nz * t * (reach + 3.4), 1.7, rt.cobble ? 4 : 5, true);
        }
      }
      const prevPt = processed.length > 0 ? processed[processed.length - 1] : raw[Math.max(0, i - 1)];
      const dA = Math.hypot(prevPt[0] - bridge.endA[0], prevPt[1] - bridge.endA[1]);
      const dB = Math.hypot(prevPt[0] - bridge.endB[0], prevPt[1] - bridge.endB[1]);
      const entryEnd = dA <= dB ? bridge.endA : bridge.endB, exitEnd = dA <= dB ? bridge.endB : bridge.endA;
      while (processed.length > 1 && Math.hypot(processed[processed.length - 1][0] - entryEnd[0], processed[processed.length - 1][1] - entryEnd[1]) < 5.5) processed.pop();
      const pushLocked = (p: [number, number]) => { locked.add(processed.length); processed.push(p); };
      const inDx = bridge.x - entryEnd[0], inDz = bridge.z - entryEnd[1], inL = Math.hypot(inDx, inDz) || 1;
      pushLocked([entryEnd[0] - (inDx / inL) * 4.2, entryEnd[1] - (inDz / inL) * 4.2]);
      pushLocked(entryEnd); pushLocked([bridge.x, bridge.z]); pushLocked(exitEnd);
      pushLocked([exitEnd[0] + (inDx / inL) * 4.2, exitEnd[1] + (inDz / inL) * 4.2]);
      i = endI;
      while (i < raw.length && Math.hypot(raw[i][0] - exitEnd[0], raw[i][1] - exitEnd[1]) < 5.5) i++;
    }
    locked.add(Math.max(0, processed.length - 1));
    const smoothed = smoothRoadPolyline(processed, locked, 4);
    allPolylines.push({ pts: smoothed, cobble: rt.cobble });
    const rawH = smoothed.map(([rx, rz]) => getH(ctx, rx, rz));
    for (let k = 0; k < smoothed.length - 1; k++) {
      const [ax, az] = smoothed[k], [bx, bz] = smoothed[k + 1], steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 2));
      let hSum = 0, hCnt = 0;
      for (let m = Math.max(0, k - 3); m <= Math.min(smoothed.length - 1, k + 3); m++) { hSum += rawH[m]; hCnt++; }
      const targetRoadH = hSum / hCnt;
      for (let s = 0; s <= steps; s++) {
        const px = lerp(ax, bx, s / steps), pz = lerp(az, bz, s / steps), pidx = Math.round(pz) * ctx.W + Math.round(px);
        paintRoadDisc(ctx, px, pz, rt.cobble ? 1.85 : 1.55, rt.cobble ? 4 : 5, true);
        if (!ctx.roadNoGo[pidx] && ctx.rivers.waterDist(px, pz) >= 2.2) flattenDisc(ctx.height, ctx.W, ctx.D, px, pz, targetRoadH, 1.35, 4.2, ctx.rivers, ctx.padLock, 0.35);
      }
    }
  }
  ctx.roadDist = computeDistanceField(ctx.roadMask, ctx.W, ctx.D);
  let milestoneCount = 0;
  for (const poly of allPolylines) {
    if (poly.pts.length < 22) continue;
    for (let k = 18; k < poly.pts.length - 18; k += 44) {
      const [px, pz] = poly.pts[k], [nx, nz] = poly.pts[Math.min(poly.pts.length - 1, k + 2)];
      const dx = nx - px, dz = nz - pz, l = Math.hypot(dx, dz) || 1;
      const sx = px - (dz / l) * 3.4, sz = pz + (dx / l) * 3.4;
      if (ctx.rivers.waterDist(sx, sz) > 3.5 && ctx.roadDist[Math.round(sz) * ctx.W + Math.round(sx)] >= 2.2 && !ctx.occ.overlaps(sx, sz, 1.2)) {
        const asset = milestoneCount % 5 === 2 ? 'terrain_road_signpost' : milestoneCount % 2 === 0 ? 'prop_stone_milestone_cairn' : 'terrain_stone_shrine_wayside';
        placeInst(ctx, asset, sx, sz, yawToward(sx, sz, px, pz), 0.96, 'wild_roads', asset === 'terrain_road_signpost' ? 'Pyrenean Wayfarer Signpost' : undefined, { occRadius: 0.95 });
        milestoneCount++;
      }
    }
  }
}

// Stage 6: Shoreline-Marching Watermill & Golden Wheat Farms
function buildWheatFarmsAndWatermill(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site;
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz, clamp(Math.round(site.h * 2) / 2, 2.0, 3.8), 15.5, 11.5, ctx.rivers, ctx.padLock);
  let bestMill: { x: number; z: number; yaw: number; wheelX: number; wheelZ: number; dryX: number; dryZ: number; score: number } | null = null;
  for (const maxD of [68, 120, 175]) {
    if (bestMill) break;
    for (const s of ctx.rivers.all) {
      const distToFarm = Math.hypot(s.x - cx, s.z - cz);
      if (distToFarm < 8 || distToFarm > maxD || ctx.bridges.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < 12)) continue;
      for (const side of [1, -1]) {
        const bnx = s.nx * side, bnz = s.nz * side;
        let marchD = s.w - 0.5, sx = s.x + bnx * marchD, sz = s.z + bnz * marchD;
        while (marchD < s.w + 5.0 && ctx.rivers.waterDist(sx, sz) < 0.0) { marchD += 0.2; sx = s.x + bnx * marchD; sz = s.z + bnz * marchD; }
        const mx = sx + bnx * 0.62, mz = sz + bnz * 0.62;
        if (mx < 10 || mx > ctx.W - 10 || mz < 10 || mz > ctx.D - 10 || ctx.roadDist[Math.round(mz) * ctx.W + Math.round(mx)] < 3.0 || ctx.occ.overlaps(mx, mz, 3.0)) continue;
        const yaw = Math.atan2(bnz, -bnx);
        const [wheelX, wheelZ] = localToWorld(mx, mz, yaw, 1.08 * 1.12, -0.02 * 1.12);
        const [dryX, dryZ] = localToWorld(mx, mz, yaw, -0.95, 0);
        const [doorX, doorZ] = localToWorld(mx, mz, yaw, 0, 2.8);
        const wheelWd = ctx.rivers.waterDist(wheelX, wheelZ);
        if (wheelWd > -0.22 || wheelWd < -1.9 || ctx.rivers.waterDist(dryX, dryZ) < 0.85 || ctx.rivers.waterDist(doorX, doorZ) < 1.35 || ctx.occ.overlaps(doorX, doorZ, 1.35)) continue;
        const score = distToFarm + Math.abs(wheelWd + 0.65) * 8 + (s.riverId === 'trib' ? 0 : 8);
        if (!bestMill || score < bestMill.score) bestMill = { x: mx, z: mz, yaw, wheelX, wheelZ, dryX, dryZ, score };
      }
    }
  }
  if (bestMill) {
    const millY = +(WATER_LEVEL + 0.10).toFixed(2), bankH = WATER_LEVEL + 0.12, cosY = Math.cos(bestMill.yaw), sinY = Math.sin(bestMill.yaw);
    for (let gz = Math.max(2, Math.floor(bestMill.z - 8.5)); gz <= Math.min(ctx.D - 3, Math.ceil(bestMill.z + 8.5)); gz++) {
      for (let gx = Math.max(2, Math.floor(bestMill.x - 8.5)); gx <= Math.min(ctx.W - 3, Math.ceil(bestMill.x + 8.5)); gx++) {
        const dx = gx - bestMill.x, dz = gz - bestMill.z, lx = dx * cosY - dz * sinY, lz = dx * sinY + dz * cosY, idx = gz * ctx.W + gx;
        if (lx >= 0.72 && lx <= 2.35 && lz >= -2.45 && lz <= 1.65) { ctx.height[idx] = Math.min(ctx.height[idx], WATER_LEVEL - 0.58); ctx.tileType[idx] = 8; ctx.padLock[idx] = 2; }
        else if (lx >= -6.8 && (lx <= 0.65 || (lx <= 1.25 && lz > 1.65)) && Math.abs(lz) <= 6.8) {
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
    ctx.height[wIdx] = Math.min(ctx.height[wIdx], WATER_LEVEL - 0.58); ctx.tileType[wIdx] = 8; ctx.padLock[wIdx] = 2;
    placeInst(ctx, 'terrain_watermill', bestMill.x, bestMill.z, bestMill.yaw, 1.12, 'wheat_farms', "L'Hers Countryside Watermill", { yOverride: millY, occRadius: 2.35, registerDoorway: true });
    const [doorX, doorZ] = localToWorld(bestMill.x, bestMill.z, bestMill.yaw, 0, 2.8);
    for (let s = 0; s <= 14; s++) { const lx = lerp(doorX, cx, s / 14), lz = lerp(doorZ, cz, s / 14); if (ctx.rivers.waterDist(lx, lz) > 1.0) paintRoadDisc(ctx, lx, lz, 1.35, 5, true); }
    ctx.watermillInfo = { x: +bestMill.x.toFixed(2), z: +bestMill.z.toFixed(2), yaw: +bestMill.yaw.toFixed(3), wheelX: +bestMill.wheelX.toFixed(2), wheelZ: +bestMill.wheelZ.toFixed(2), dryX: +bestMill.dryX.toFixed(2), dryZ: +bestMill.dryZ.toFixed(2) };
  }
  const tryFarmBldg = (asset: string, ox: number, oz: number, label: string, scale = 0.98, required = false) => {
    const cands: Array<[number, number]> = [[ox, oz]];
    if (required) for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      cands.push([Math.cos(ang) * 8.5, Math.sin(ang) * 8.5], [Math.cos(ang) * 11.2, Math.sin(ang) * 11.2]);
    }
    for (const minW of required ? [9.5, 6.5] : [9.5]) for (const [dx, dz] of cands) {
      const bx = cx + dx, bz = cz + dz;
      if (bx < 8 || bx > ctx.W - 8 || bz < 8 || bz > ctx.D - 8 || ctx.rivers.waterDist(bx, bz) < minW || ctx.roadDist[Math.round(bz) * ctx.W + Math.round(bx)] < 2.3 || ctx.occ.overlaps(bx, bz, 2.7)) continue;
      connectDoorToTarget(ctx, placeInst(ctx, asset, bx, bz, yawToward(bx, bz, cx + 1.0, cz - 1.8), scale, 'wheat_farms', label, { registerDoorway: true, registerChimney: asset === 'bldg_miller_farmhouse' }), cx + 1.0, cz - 1.8, 5, 1.3);
      return;
    }
  };
  tryFarmBldg('bldg_miller_farmhouse', -6.8, -5.8, "Miller's Farmhouse", 1.0, true);
  tryFarmBldg('bldg_grain_barn', 7.2, -5.2, 'Grain Barn Cottage', 0.96, true);
  tryFarmBldg('bldg_tenant_farm_ostal', -8.2, 6.2, 'Tenant Farm Ostal', 0.95);
  tryFarmBldg('bldg_west_field_farmhouse', 6.8, 7.6, 'West Field Farmhouse', 0.94);
  for (const [ox, oz] of [[-12.5, -1], [-12.5, 3.8], [-16.8, -1], [-16.8, 3.8], [12.2, -0.5], [12.2, 4.2], [16.5, -0.5], [16.5, 4.2], [-2.4, -11.5], [2.4, -11.5], [-2.4, 12.2], [2.4, 12.2], [7.2, 12.2], [-7.2, 12.2]] as Array<[number, number]>) {
    const wx = cx + ox, wz = cz + oz;
    if (wx < 8 || wx > ctx.W - 8 || wz < 8 || wz > ctx.D - 8 || ctx.rivers.waterDist(wx, wz) < 4.5 || ctx.roadDist[Math.round(wz) * ctx.W + Math.round(wx)] < 3.4 || ctx.occ.overlaps(wx, wz, 2.3)) continue;
    paintTileDisc(ctx, wx, wz, 2.3, 3, true);
    placeInst(ctx, 'kit_wheat_field_patch', wx, wz, 0.08, 0.96, 'wheat_farms', undefined, { occRadius: 2.0 });
  }
  const portal3X = cx - 5.2, portal3Z = cz + 1.8, p3Yaw = yawToward(portal3X, portal3Z, cx + 0.5, cz - 1.5);
  const p3 = placeSafeDry(ctx, 'kit_cliff_crypt_grate', portal3X, portal3Z, p3Yaw, 1.0, 'wheat_farms', 'Sunken Millrace Cisterns (Dungeon)', { occRadius: 2.2, minWater: 2.8 });
  if (p3) {
    placeSafeDry(ctx, 'kit_limestone_cliff_face', p3.x - Math.sin(p3Yaw) * 1.9, p3.z - Math.cos(p3Yaw) * 1.9, p3Yaw, 1.05, 'wheat_farms', undefined, { skipOcc: true, minWater: 2.0 });
    paintTileDisc(ctx, p3.x + Math.sin(p3Yaw) * 2.6, p3.z + Math.cos(p3Yaw) * 2.6, 2.4, 5, true);
    ctx.hearthCoords.set(3, [p3.x, p3.y + 1.8, p3.z]);
    ctx.lightAnchors.push({ hex: 0x9b6be8, x: +(p3.x + Math.sin(p3Yaw) * 1.15).toFixed(2), y: +(p3.y + 1.15).toFixed(2), z: +(p3.z + Math.cos(p3Yaw) * 1.15).toFixed(2), intensity: 2.6, dist: 5.6, flicker: true });
  }
  const hearthX = p3 ? p3.x : cx - 4.5, hearthZ = p3 ? p3.z : cz + 1.2;
  const dryRows: Array<[string, number, number, number, number, string?, { occRadius?: number; skipOcc?: boolean; minWater?: number }?]> = [
    ['prop_haystack_pitchfork', cx + 3.8, cz - 1.2, 0.4, 0.96, undefined, { occRadius: 1.2, minWater: 2.6 }],
    ['terrain_hay_cart', cx + 4.4, cz + 2.8, -0.6, 0.96, undefined, { occRadius: 1.4, minWater: 2.6 }],
    ['prop_livestock_chickens_pigs', cx - 3.6, cz - 4.4, 0.5, 0.95, undefined, { occRadius: 1.0, minWater: 2.6 }],
    ['npc_villager_woman', cx - 5.2, cz - 3.4, 0.3, 1.0, "Miller's Wife", { skipOcc: true, minWater: 2.2 }],
    ['npc_villager_man', cx + 2.4, cz - 3.8, -0.5, 1.0, 'Wheat Harvester', { occRadius: 0.7, minWater: 2.2 }],
    ['npc_villager_woman', cx + 6.0, cz - 2.6, -0.9, 1.0, 'Mengarde Buscailh (Farmhand)', { skipOcc: true, minWater: 2.2 }],
    ['npc_sheep_flock', cx + 9.2, cz - 8.6, 0.8, 1.0, 'Farmstead Pasture Sheep', { skipOcc: true, minWater: 2.6 }],
    ['npc_sheep_flock', cx + 10.6, cz - 7.0, 1.4, 0.96, 'Pasture Ewe', { skipOcc: true, minWater: 2.6 }],
    ['animal_shepherd_dog', cx + 7.5, cz - 7.5, 0.4, 1.0, 'Farmstead Patou', { skipOcc: true, minWater: 2.6 }],
    ['animal_pasture_cow', cx - 9.0, cz - 8.0, 0.5, 1.0, 'Valley Gascon Cow', { skipOcc: true, minWater: 2.6 }],
    ['animal_pasture_cow', cx - 6.0, cz - 9.2, -0.4, 1.0, 'Meadow Dairy Cow', { skipOcc: true, minWater: 2.6 }],
    ['animal_pasture_cow', cx + 9.0, cz + 7.5, -1.1, 1.0, 'South Field Cow', { skipOcc: true, minWater: 2.6 }],
    ['animal_town_rat', cx + 6.4, cz - 4.0, 0.2, 1.0, 'Grain Barn Rat', { skipOcc: true, minWater: 2.2 }],
    ['animal_town_rat', cx + 4.0, cz + 4.0, -0.6, 1.0, 'Hay Cart Rat', { skipOcc: true, minWater: 2.2 }],
    ['animal_red_squirrel', cx - 10.5, cz + 6.0, 0.8, 1.0, 'Orchard Squirrel', { skipOcc: true, minWater: 2.4 }],
    ['enemy_wild_boar', hearthX - 2.6, hearthZ + 2.6, 0.6, 1.02, 'Field-Raiding Great Boar', { occRadius: 0.9, minWater: 2.2 }],
    ['enemy_wild_boar', hearthX + 2.2, hearthZ + 3.2, -0.4, 0.96, 'Tusker Boar', { occRadius: 0.9, minWater: 2.2 }],
    ['enemy_coven_acolyte', hearthX - 1.4, hearthZ - 2.4, 0.3, 1.0, 'Blight-Sowing Acolyte', { occRadius: 0.8, minWater: 2.2 }],
    ['enemy_brigand', cx + 5.2, cz + 4.8, -0.8, 1.0, 'Mill Raider Brigand', { occRadius: 0.8, minWater: 2.2 }],
  ];
  for (const [asset, x, z, yaw, sc, lbl, o] of dryRows) placeSafeDry(ctx, asset, x, z, yaw, sc, 'wheat_farms', lbl, o);
  addPickup(ctx, { id: 'pk_herb_lavender_2', zone: 'overworld', region: 'wheat_farms', kind: 'herb', x: cx + 8.6, z: cz + 2.2, label: 'Meadow Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 });
  site.spawnX = Math.round(cx + 0.5); site.spawnZ = Math.round(cz - 1.5);
}

// Stage 7: Port-Snapped Roman Silver Mine Railway
function buildSilverMinesQuarry(ctx: GeneratorContext, site: RegionSite): void {
  const { x: cx, z: cz } = site, hMine = clamp(Math.round(site.h * 2) / 2, 4.5, 8.0);
  const theta = -0.35, fwdX = Math.sin(theta), fwdZ = Math.cos(theta), rightX = Math.cos(theta), rightZ = -Math.sin(theta);
  const mineX = cx - fwdX * 6.5, mineZ = cz - fwdZ * 6.5;
  flattenDisc(ctx.height, ctx.W, ctx.D, cx + fwdX * 1.2, cz + fwdZ * 1.2, hMine, 11.5, 7.5, ctx.rivers, ctx.padLock);
  flattenDisc(ctx.height, ctx.W, ctx.D, cx, cz, hMine, 9.2, 3.0, ctx.rivers, ctx.padLock);
  paintTileDisc(ctx, cx + fwdX * 1.0, cz + fwdZ * 1.0, 9.8, 5, true); paintTileDisc(ctx, cx + fwdX * 0.8, cz + fwdZ * 0.8, 6.8, 6, true);
  // Sculpt elevated limestone mountain headwall behind portal line (along < -0.60) after flattening yard
  const hillCX = mineX - fwdX * 5.0, hillCZ = mineZ - fwdZ * 5.0;
  for (let gz = Math.max(2, Math.floor(hillCZ - 15)); gz <= Math.min(ctx.D - 3, Math.ceil(hillCZ + 15)); gz++) {
    for (let gx = Math.max(2, Math.floor(hillCX - 15)); gx <= Math.min(ctx.W - 3, Math.ceil(hillCX + 15)); gx++) {
      const dx = gx - mineX, dz = gz - mineZ, along = dx * fwdX + dz * fwdZ, across = dx * rightX + dz * rightZ, idx = gz * ctx.W + gx;
      if (along >= -0.60 || Math.abs(across) >= 12.2 || ctx.rivers.waterDist(gx, gz) <= 3.0) continue;
      if ((along < -6.5 || Math.abs(across) > 7.5) && ctx.roadDist[idx] <= 2.0) continue;
      const w = smoothstep(-0.60, -3.2, along) * (1 - smoothstep(-7.5, -13.5, along)) * (1 - smoothstep(6.8, 12.0, Math.abs(across)));
      if (w <= 0) continue;
      ctx.height[idx] = Math.max(ctx.height[idx], hMine + 2.95 * w);
      if (w > 0.22) ctx.tileType[idx] = w > 0.58 ? 0 : 7;
      if (w > 0.05) ctx.padLock[idx] = 2;
    }
  }
  for (let gz = Math.max(2, Math.floor(cz - 9)); gz <= Math.min(ctx.D - 3, Math.ceil(cz + 9)); gz++) for (let gx = Math.max(2, Math.floor(cx - 9)); gx <= Math.min(ctx.W - 3, Math.ceil(cx + 9)); gx++) if ((gx - cx) ** 2 + (gz - cz) ** 2 <= 81) ctx.padLock[gz * ctx.W + gx] = 2;
  placeInst(ctx, 'terrain_mine_entrance', mineX, mineZ, theta, 1.28, 'silver_mines', 'Roman Silver Mine Portal (Dungeon)', { yOverride: hMine, occRadius: 2.3 });
  ctx.minePortal = [mineX, mineZ]; ctx.mineExit = [mineX + fwdX * 3.8 + rightX * 1.8, mineZ + fwdZ * 3.8 + rightZ * 1.8];
  placeInst(ctx, 'kit_limestone_cliff_face', mineX - rightX * 4.35 - fwdX * 1.25, mineZ - rightZ * 4.35 - fwdZ * 1.25, theta + 0.12, 1.15, 'silver_mines', undefined, { occRadius: 2.3 });
  placeInst(ctx, 'kit_limestone_cliff_face', mineX + rightX * 4.38 - fwdX * 1.25, mineZ + rightZ * 4.38 - fwdZ * 1.25, theta - 0.12, 1.15, 'silver_mines', undefined, { occRadius: 2.3 });
  placeInst(ctx, 'kit_limestone_cliff_face', mineX - fwdX * 2.78, mineZ - fwdZ * 2.78, theta, 1.18, 'silver_mines', undefined, { occRadius: 2.3 });
  for (const sgn of [-1, 1]) {
    const crX = mineX + rightX * sgn * 7.4 - fwdX * 2.6, crZ = mineZ + rightZ * sgn * 7.4 - fwdZ * 2.6;
    if (ctx.rivers.waterDist(crX, crZ) > 3.5 && ctx.roadDist[Math.round(crZ) * ctx.W + Math.round(crX)] > 2.5) placeInst(ctx, 'rock_silver_vein_quarry_crag', crX, crZ, theta - sgn * 0.45, 1.12, 'silver_mines', undefined, { occRadius: 1.8 });
  }
  // Exact port-snapped rail chain: Portal -> Track 1 -> Y-Switch -> Straight Spur (Winch) & Diagonal Spur (Chute)
  const port0X = mineX + fwdX * 1.32, port0Z = mineZ + fwdZ * 1.32;
  const t1X = port0X + fwdX * 1.46, t1Z = port0Z + fwdZ * 1.46;
  const port1X = port0X + fwdX * 2.92, port1Z = port0Z + fwdZ * 2.92;
  placeInst(ctx, 'prop_mine_rail_track', t1X, t1Z, theta, 1.0, 'silver_mines', 'Mine Main Rail #1', { yOverride: hMine, skipOcc: true });
  ctx.mineRailPorts.push({ from: [port0X, port0Z], to: [port1X, port1Z], piece: 'track_1' });
  const swYaw = theta - Math.PI / 2, swCos = Math.cos(swYaw), swSin = Math.sin(swYaw);
  const swX = port1X - (-2.062 * swCos + 1.180 * swSin), swZ = port1Z - (2.062 * swSin + 1.180 * swCos);
  placeInst(ctx, 'dng_mine_rail_curve_switch', swX, swZ, swYaw, 1.0, 'silver_mines', 'Mine Rail Switch Junction', { yOverride: hMine, skipOcc: true });
  const [p2AX, p2AZ] = localToWorld(swX, swZ, swYaw, 2.062, 1.180);
  const t2aX = p2AX + fwdX * 1.46, t2aZ = p2AZ + fwdZ * 1.46, p3AX = p2AX + fwdX * 2.92, p3AZ = p2AZ + fwdZ * 2.92;
  ctx.mineRailPorts.push({ from: [port1X, port1Z], to: [p2AX, p2AZ], piece: 'switch_straight' }, { from: [p2AX, p2AZ], to: [p3AX, p3AZ], piece: 'track_2a' });
  placeInst(ctx, 'prop_mine_rail_track', t2aX, t2aZ, theta, 1.0, 'silver_mines', 'Mine Winch Spur Rail', { yOverride: hMine, skipOcc: true });
  placeInst(ctx, 'terrain_mine_cart_crystals', t2aX, t2aZ, theta - Math.PI / 2, 0.94, 'silver_mines', 'Silver Ore Mine Cart', { yOverride: hMine + 0.14, occRadius: 1.25 });
  placeInst(ctx, 'kit_quarry_winch_crane', p3AX - rightX * 2.6 + fwdX * 0.4, p3AZ - rightZ * 2.6 + fwdZ * 0.4, theta + Math.PI / 2, 1.0, 'silver_mines', 'Roman Quarry Winch Crane', { yOverride: hMine, occRadius: 1.9 });
  const [p2BX, p2BZ] = localToWorld(swX, swZ, swYaw, 2.030, -1.414);
  const diagX = 0.686 * swCos - 0.728 * swSin, diagZ = -0.686 * swSin - 0.728 * swCos, dLen = Math.hypot(diagX, diagZ) || 1;
  const dfx = diagX / dLen, dfz = diagZ / dLen, spurYaw = Math.atan2(dfx, dfz);
  const t2bX = p2BX + dfx * 1.46, t2bZ = p2BZ + dfz * 1.46, p3BX = p2BX + dfx * 2.92, p3BZ = p2BZ + dfz * 2.92;
  ctx.mineRailPorts.push({ from: [port1X, port1Z], to: [p2BX, p2BZ], piece: 'switch_diag' }, { from: [p2BX, p2BZ], to: [p3BX, p3BZ], piece: 'track_2b' });
  placeInst(ctx, 'prop_mine_rail_track', t2bX, t2bZ, spurYaw, 1.0, 'silver_mines', 'Mine Chute Spur Rail', { yOverride: hMine, skipOcc: true });
  placeInst(ctx, 'terrain_mine_cart_crystals', t2bX, t2bZ, spurYaw - Math.PI / 2, 0.94, 'silver_mines', 'Loaded Silver Ore Cart', { yOverride: hMine + 0.14, occRadius: 1.25 });
  placeInst(ctx, 'kit_mine_scaffolding_chute', p3BX + dfx * 2.1, p3BZ + dfz * 2.1, spurYaw + Math.PI, 1.0, 'silver_mines', 'Silver Ore Loading Chute', { yOverride: hMine, occRadius: 2.3 });
  ctx.occ.addClearBox(cx, cz, theta, 8.5, 8.5, 'mine_yard');
  const h5X = cx - rightX * 6.4 + fwdX * 5.2, h5Z = cz - rightZ * 6.4 + fwdZ * 5.2;
  ctx.hearthCoords.set(5, [mineX, hMine + 1.8, mineZ]);
  ctx.lightAnchors.push({ hex: 0x38bdf8, x: +(mineX + fwdX * 2.0).toFixed(2), y: +(hMine + 2.2).toFixed(2), z: +(mineZ + fwdZ * 2.0).toFixed(2), intensity: 11, dist: 12, flicker: false });
  const mineProps: BatchRow[] = [
    ['prop_mine_ore_vein', cx + rightX * 6.8 + fwdX * 4.5, cz + rightZ * 6.8 + fwdZ * 4.5, -0.5, 1.05, undefined, { occRadius: 1.3 }],
    ['prop_crates_barrels_cluster', p3AX - rightX * 4.2, p3AZ - rightZ * 4.2, 0.3, 1.0, undefined, { occRadius: 1.0 }],
    ['enemy_skeletal_miner', cx - rightX * 2.6 + fwdX * 4.8, cz - rightZ * 2.6 + fwdZ * 4.8, 0.4, 1.0, 'Risen Roman Miner', { occRadius: 0.8 }],
    ['enemy_skeletal_miner', cx + rightX * 3.8 + fwdX * 4.6, cz + rightZ * 3.8 + fwdZ * 4.6, -0.6, 1.0, 'Skeletal Pickman', { occRadius: 0.8 }],
    ['enemy_coven_acolyte', h5X + 2.2, h5Z - 1.6, 0.8, 1.0, 'Mine Overseer Acolyte', { occRadius: 0.8 }],
    ['enemy_plague_rat', h5X - 2.4, h5Z - 2.0, 0.5, 1.0, 'Blighted Quarry Rat', { skipOcc: true }],
    ['enemy_giant_spider', mineX + rightX * 3.8 + fwdX * 2.2, mineZ + rightZ * 3.8 + fwdZ * 2.2, -0.4, 1.0, 'Quarry Web-Spinner', { skipOcc: true }],
    ['animal_mountain_goat', cx + rightX * 7.2 - fwdX * 1.6, cz + rightZ * 7.2 - fwdZ * 1.6, -0.7, 1.0, 'Quarry Ridge Goat', { skipOcc: true }],
    ['animal_town_rat', p3AX - rightX * 3.2, p3AZ - rightZ * 3.2, 0.4, 1.0, 'Mine Yard Rat', { skipOcc: true }],
  ];
  for (const [a, x, z, yw, sc, lb, op] of mineProps) placeInst(ctx, a, x, z, yw, sc, 'silver_mines', lb, op);
  // Enterable Roman Quarry Assay Hut beside the flattened mine yard (holds the Roman Quarry Survey Tablet indoors)
  const assayCands: Array<[number, number]> = [
    [cx + rightX * 10.6 + fwdX * 1.4, cz + rightZ * 10.6 + fwdZ * 1.4], [cx + rightX * 10.2 + fwdX * 6.8, cz + rightZ * 10.2 + fwdZ * 6.8],
    [cx - rightX * 10.8 + fwdX * 8.4, cz - rightZ * 10.8 + fwdZ * 8.4], [cx + rightX * 8.2 + fwdX * 11.2, cz + rightZ * 8.2 + fwdZ * 11.2],
  ];
  for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; assayCands.push([cx + Math.cos(ang) * 12.2, cz + Math.sin(ang) * 12.2]); }
  for (const [ax, az] of assayCands) {
    if (ax < 8 || ax > ctx.W - 8 || az < 8 || az > ctx.D - 8 || ctx.rivers.waterDist(ax, az) < 4.5 || ctx.roadDist[Math.round(az) * ctx.W + Math.round(ax)] < 2.4 || ctx.occ.overlaps(ax, az, 2.5)) continue;
    const ah = getH(ctx, ax, az);
    const ayaw = yawToward(ax, az, cx + fwdX * 4.5, cz + fwdZ * 4.5);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_tollkeeper_cottage', ax, az, ayaw, 0.94, 'silver_mines', 'Roman Quarry Assay Hut', { registerDoorway: true, occRadius: 2.3, padY: clamp(ah, hMine - 0.5, hMine + 1.0) }), cx + fwdX * 4.5, cz + fwdZ * 4.5, 5, 1.35);
    break;
  }
  addPickup(ctx, { id: 'pk_ore_surface', zone: 'overworld', region: 'silver_mines', kind: 'ore', x: cx + rightX * 5.2 + fwdX * 5.4, z: cz + rightZ * 5.2 + fwdZ * 5.4, label: 'Roman Silver Ore Vein', itemId: 'mat_roman_silver_ore', qty: 2 });
  site.spawnX = Math.round(cx + fwdX * 8.2); site.spawnZ = Math.round(cz + fwdZ * 8.2);
}

// Stage 8: Remaining 6 Wilderness Story POIs
function buildRemainingPois(ctx: GeneratorContext, sites: Record<string, RegionSite>): void {
  const dr: PlaceOpts = { registerDoorway: true };
  // 1. Hamlet Switchback
  {
    const s = sites.hamlet_switchback;
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, clamp(Math.round(s.h * 2) / 2, 5.0, 9.5), 9.2, 7.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 5.2, 5, true);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x - 3.6, s.z + 3.2, getH(ctx, s.x - 3.6, s.z + 3.2), 1.6, 2.5, ctx.rivers, ctx.padLock);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_switchback_ostal', s.x - 5.2, s.z - 2.6, yawToward(s.x - 5.2, s.z - 2.6, s.x, s.z), 0.94, 'hamlet_switchback', 'Switchback Shepherd Ostal', dr), s.x, s.z, 5);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_tollkeeper_cottage', s.x + 5.4, s.z + 2.2, yawToward(s.x + 5.4, s.z + 2.2, s.x, s.z), 0.92, 'hamlet_switchback', "Toll-Keeper's Cottage", dr), s.x, s.z, 5);
    placeBatch(ctx, s.x, s.z, 'hamlet_switchback', [
      ['npc_merchant_peddler', -1.4, 2.6, 0.4, 1.0, 'Traveling Mountain Peddler', { occRadius: 0.7 }],
      ['npc_villager_man', 3.4, 2.8, -0.9, 1.0, 'Toll-Keeper Raimon', { skipOcc: true }], ['npc_sheep_flock', 6.8, -4.4, -0.6, 1.0, 'Hillside Grazing Ewes', { skipOcc: true }],
      ['npc_sheep_flock', 5.2, -5.8, 0.3, 0.96, 'Switchback Ewe', { skipOcc: true }], ['animal_shepherd_dog', 4.6, -3.6, -0.4, 1.0, 'Switchback Patou', { skipOcc: true }],
      ['animal_mountain_goat', -6.8, -5.8, 0.7, 1.0, 'Pass Crag Goat', { skipOcc: true }], ['prop_campfire_traveler', -3.6, 3.2, 0.2, 0.95, undefined, { occRadius: 0.9 }],
      ['terrain_road_signpost', 2.4, -4.2, 0.3, 1.0, 'Switchback Valley Signpost', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_herb_ironroot_1', zone: 'overworld', region: 'hamlet_switchback', kind: 'herb', x: s.x + 4.4, z: s.z - 3.2, label: 'Alpine Ironroot Cluster', itemId: 'mat_ironroot', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 0.5);
  }
  // 1B. Six New Pays d'Aillou & Haute-Ariège Neighboring Regions
  // Prades d'Aillou
  {
    const s = sites.prades_village, hP = clamp(Math.round(s.h * 2) / 2, 6.2, 10.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hP, 11.5, 8.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 6.8, 5, true); paintTileDisc(ctx, s.x, s.z, 3.2, 4, true);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_upper_weaver_ostal', s.x - 6.8, s.z - 3.8, yawToward(s.x - 6.8, s.z - 3.8, s.x, s.z), 1.06, 'prades_village', "Prades Tavernier's Weaver Ostal", { registerDoorway: true, registerChimney: true, padY: hP }), s.x, s.z, 5);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_maury_shepherd_ostal', s.x + 6.8, s.z - 3.4, yawToward(s.x + 6.8, s.z - 3.4, s.x, s.z), 1.05, 'prades_village', 'Maury Kin Transhumance Ostal', { registerDoorway: true, registerChimney: true, padY: hP }), s.x, s.z, 5);
    placeBatch(ctx, s.x, s.z, 'prades_village', [
      ['terrain_stone_well', 0.4, -0.6, 0.2, 0.98, 'Prades Village Well', { occRadius: 1.05 }],
      ['prop_street_lantern_bench', -3.6, 3.4, 0.5, 0.94, undefined, { occRadius: 0.9 }],
      ['terrain_road_signpost', 3.8, 4.4, -0.4, 1.0, "Prades d'Aillou Signpost", { occRadius: 0.8 }],
      ['prop_timber_fence_pen', 10.6, 4.8, -0.3, 0.96, undefined, { occRadius: 1.6 }],
      ['npc_villager_man', -2.8, -1.2, 0.6, 1.0, 'Guillaume Maury (Shepherd Kin)', { skipOcc: true }],
      ['npc_villager_woman', 2.8, -1.8, -0.6, 1.0, 'Raymonde Tavernier', { skipOcc: true }],
      ['npc_sheep_flock', 9.2, 2.2, -0.5, 1.0, 'Prades Plateau Flock', { skipOcc: true }],
      ['animal_shepherd_dog', 8.0, 3.6, -0.8, 1.0, 'Prades Sheepdog', { skipOcc: true }],
    ]);
    addPickup(ctx, { id: 'pk_fleece_prades', zone: 'overworld', region: 'prades_village', kind: 'fleece', x: s.x + 7.2, z: s.z + 5.2, label: 'Sheared Pyrenean Fleece Bundle', itemId: 'mat_pyrenean_fleece', qty: 2 });
    addPickup(ctx, { id: 'pk_rue_prades', zone: 'overworld', region: 'prades_village', kind: 'herb', x: s.x - 7.8, z: s.z + 4.8, label: 'Wild Mountain Rue', itemId: 'mat_mountain_rue', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 3.0);
  }
  // Comus High Pastures
  {
    const s = sites.comus_pastures, hC = clamp(Math.round(s.h * 2) / 2, 7.2, 12.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hC, 11.2, 8.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 6.2, 1, true);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_cheesemaker_bothy', s.x - 5.6, s.z - 4.4, yawToward(s.x - 5.6, s.z - 4.4, s.x, s.z), 1.0, 'comus_pastures', 'Comus High-Meadow Borde', { registerDoorway: true, registerChimney: true, padY: hC }), s.x, s.z, 5);
    placeBatch(ctx, s.x, s.z, 'comus_pastures', [
      ['prop_campfire_traveler', 2.4, 2.2, -0.4, 0.94, undefined, { occRadius: 0.9 }],
      ['terrain_road_signpost', -3.4, 5.2, 0.5, 1.0, 'Comus & Gorges Signpost', { occRadius: 0.8 }],
      ['npc_villager_man', -1.8, -1.6, 0.4, 1.0, 'Jean Benet (Comus Herdsman)', { skipOcc: true }],
      ['npc_sheep_flock', 5.8, -3.2, -0.7, 1.0, 'Comus High-Pasture Flock', { skipOcc: true }],
      ['npc_sheep_flock', 7.4, -1.4, -1.1, 0.96, 'Alpine Merino Ewe', { skipOcc: true }],
      ['animal_pasture_cow', -8.2, 3.6, 0.6, 1.0, 'Comus Alpine Cow', { skipOcc: true }],
      ['enemy_dire_wolf', 8.4, 6.2, -0.8, 1.0, 'Comus Ridge Stalker Wolf', { occRadius: 0.8 }],
      ['enemy_dire_wolf', 6.2, 7.6, -0.4, 0.98, 'Pasture Pack Wolf', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_gentian_comus', zone: 'overworld', region: 'comus_pastures', kind: 'herb', x: s.x + 4.8, z: s.z - 5.4, label: 'Golden Alpine Gentian', itemId: 'mat_golden_gentian', qty: 2 });
    addPickup(ctx, { id: 'pk_fleece_comus', zone: 'overworld', region: 'comus_pastures', kind: 'fleece', x: s.x - 6.8, z: s.z + 1.8, label: 'Highland Wool Bale', itemId: 'mat_pyrenean_fleece', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 1.2);
  }
  // Col de Camurac Frontier
  {
    const s = sites.camurac_frontier, hK = clamp(Math.round(s.h * 2) / 2, 7.8, 13.0);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hK, 11.8, 8.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 6.5, 4, true);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_valfoix_watch_barracks', s.x + 5.8, s.z - 4.6, yawToward(s.x + 5.8, s.z - 4.6, s.x, s.z), 1.04, 'camurac_frontier', 'Col de Camurac Frontier Post', { registerDoorway: true, registerChimney: true, padY: hK }), s.x, s.z, 4);
    placeBatch(ctx, s.x, s.z, 'camurac_frontier', [
      ['kit_spike_barricade', -5.6, -2.4, 0.35, 0.96, 'Inquisition Road Cordon', { occRadius: 1.2 }],
      ['kit_spike_barricade', -5.4, 3.4, -0.35, 0.96, 'Frontier Toll Barricade', { occRadius: 1.2 }],
      ['terrain_camp_tent', 6.4, 4.4, -1.2, 0.98, 'Tribunal Guard Tent', { occRadius: 1.6 }],
      ['terrain_road_signpost', -2.8, 5.2, 0.2, 1.0, 'Col de Camurac Border Signpost', { occRadius: 0.8 }],
      ['npc_city_guard', -2.8, -1.4, -0.8, 1.0, 'Bailiff Bernard Clergue', { occRadius: 0.7 }],
      ['npc_city_guard', 2.4, 2.8, -1.2, 1.0, 'Camurac Cordon Halberdier', { skipOcc: true }],
      ['enemy_brigand_archer', -7.6, -6.8, 0.7, 1.0, 'Border Smuggler Crossbowman', { occRadius: 0.8 }],
      ['enemy_brigand', -9.2, -5.2, 0.5, 1.0, 'Pays de Sault Highwayman', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_ore_camurac', zone: 'overworld', region: 'camurac_frontier', kind: 'ore', x: s.x + 8.6, z: s.z + 1.2, label: 'Ariège Iron Ore Seam', itemId: 'mat_ariege_iron_ore', qty: 2 });
    s.spawnX = Math.round(s.x - 1.0); s.spawnZ = Math.round(s.z + 1.5);
  }
  // Gorges de la Frau (Hidden Cathar Bons Hommes Refuge)
  {
    const s = sites.gorges_de_la_frau, hG = clamp(Math.round(s.h * 2) / 2, 4.0, 9.2);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hG, 10.6, 8.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 5.8, 6, true);
    placeBatch(ctx, s.x, s.z, 'gorges_de_la_frau', [
      ['kit_limestone_cliff_face', 7.4, -5.8, -0.6, 1.22, 'Gorges de la Frau Cliff Wall', { occRadius: 2.3 }],
      ['kit_limestone_cliff_face', 8.2, 2.6, -1.2, 1.18, 'Frau Limestone Precipice', { occRadius: 2.3 }],
      ['terrain_cliff_arch', -0.4, 7.6, 0.15, 1.16, 'Gorges de la Frau Natural Arch', { skipOcc: true }],
      ['prop_campfire_traveler', 1.6, -1.2, -0.5, 0.94, 'Hidden Bon Homme Hearth', { occRadius: 0.9 }],
      ['terrain_loot_chest', 5.4, -2.4, -1.1, 0.96, "Bons Hommes' Supply Chest", { occRadius: 0.9 }],
      ['npc_village_priest', 0.4, -2.6, 0.2, 1.0, 'Guillaume Belibaste (Bon Homme)', { occRadius: 0.7 }],
      ['npc_villager_man', 3.4, -2.2, -0.8, 1.0, 'Philippe d’Alayrac (Guide)', { skipOcc: true }],
      ['animal_mountain_goat', 5.8, 5.4, -0.7, 1.0, 'Gorge Crag Izard', { skipOcc: true }],
      ['enemy_coven_acolyte', -6.8, -4.6, 0.8, 1.0, 'Black Hearth Gorge Scout', { occRadius: 0.8 }],
      ['enemy_dire_wolf', -7.8, 2.8, 0.6, 1.0, 'Canyon Shadow Wolf', { occRadius: 0.8 }],
    ]);
    ctx.occ.addClearBox(s.x - 0.4, s.z + 7.6, 0.15, 4.2, 2.8, 'arch');
    ctx.lightAnchors.push({ hex: 0xffb454, x: s.x + 1.6, y: hG + 1.6, z: s.z - 1.2, intensity: 14, dist: 16, flicker: true });
    addPickup(ctx, { id: 'pk_rue_frau', zone: 'overworld', region: 'gorges_de_la_frau', kind: 'herb', x: s.x - 4.2, z: s.z - 5.2, label: 'Gorge Mountain Rue', itemId: 'mat_mountain_rue', qty: 2 });
    addPickup(ctx, { id: 'pk_gentian_frau', zone: 'overworld', region: 'gorges_de_la_frau', kind: 'herb', x: s.x + 4.4, z: s.z + 4.2, label: 'Cliffside Golden Gentian', itemId: 'mat_golden_gentian', qty: 2 });
    s.spawnX = Math.round(s.x - 0.5); s.spawnZ = Math.round(s.z + 2.4);
  }
  // Pog de Montségur Crag (Dismantled 1244 Albigensian Ruin + Pilgrim Hermitage)
  {
    const s = sites.montsegur_crag, hM = clamp(Math.round(s.h * 2) / 2, 9.5, 14.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hM, 13.0, 10.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 8.6, 7, true); paintTileDisc(ctx, s.x, s.z, 5.2, 6, true);
    placeInst(ctx, 'terrain_chateau_ruin', s.x - 3.6, s.z - 4.6, 0.35, 1.28, 'montsegur_crag', 'Château de Montségur (1244 Albigensian Ruin)', { occRadius: 3.1, padY: hM });
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_weeping_river_sanctum', s.x + 6.4, s.z - 2.6, yawToward(s.x + 6.4, s.z - 2.6, s.x, s.z), 1.0, 'montsegur_crag', 'Pog de Montségur Pilgrim Hermitage', { registerDoorway: true, occRadius: 2.5, padY: hM }), s.x, s.z, 6);
    placeBatch(ctx, s.x, s.z, 'montsegur_crag', [
      ['terrain_stone_shrine_wayside', -5.4, 4.6, 0.2, 1.15, 'Prat dels Cremats Memorial Stele (1244)', { occRadius: 1.2 }],
      ['terrain_loot_chest', -7.2, -1.8, 0.8, 1.0, 'Montségur Relic Coffer', { occRadius: 0.9 }],
      ['terrain_road_signpost', 3.4, 6.8, -0.3, 1.0, 'Pog de Montségur Signpost', { occRadius: 0.8 }],
      ['enemy_abbey_penitent', -1.8, 2.2, 0.4, 1.02, 'Oathbound Crag Warden', { occRadius: 0.8 }],
      ['enemy_coven_acolyte', 2.2, -3.4, -0.5, 1.0, 'Black Hearth Relic Seeker', { occRadius: 0.8 }],
      ['animal_mountain_goat', -7.8, 5.8, 0.7, 1.0, 'Montségur Summit Izard', { skipOcc: true }],
    ]);
    addPickup(ctx, { id: 'pk_gentian_montsegur', zone: 'overworld', region: 'montsegur_crag', kind: 'herb', x: s.x + 6.8, z: s.z + 4.4, label: 'Summit Golden Gentian', itemId: 'mat_golden_gentian', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 4.2);
  }
  // Ax-les-Thermes (Thermal Market Town, Authié Notary House & Bassin des Ladres)
  {
    const s = sites.ax_les_thermes, hA = clamp(Math.round(s.h * 2) / 2, 2.4, 6.2);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, hA, 14.5, 10.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 9.2, 4, true);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_valfoix_chancellery', s.x - 7.4, s.z - 5.2, yawToward(s.x - 7.4, s.z - 5.2, s.x, s.z), 1.08, 'ax_les_thermes', "Authié Brothers' Notary House", { registerDoorway: true, registerChimney: true, padY: hA }), s.x, s.z, 4);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_valfoix_counting_house', s.x + 7.4, s.z - 5.0, yawToward(s.x + 7.4, s.z - 5.0, s.x, s.z), 1.08, 'ax_les_thermes', 'Bassin des Ladres Thermal Bathhouse', { registerDoorway: true, registerChimney: true, padY: hA }), s.x, s.z, 4);
    placeBatch(ctx, s.x, s.z, 'ax_les_thermes', [
      ['prop_town_fountain_plaza', 0, -0.4, 0, 1.06, 'Ax Thermal Sulfur Basin', { occRadius: 1.25 }],
      ['kit_market_stall_blue', -5.4, 4.4, 0.7, 0.96, 'Ax Wool & Spice Stall', { occRadius: 1.35 }],
      ['terrain_stone_well', 5.8, 4.2, -0.4, 0.98, 'Ax Warm Spring Well', { occRadius: 1.05 }],
      ['prop_street_lantern_bench', -2.4, -6.0, 0.0, 0.94, undefined, { occRadius: 0.9 }],
      ['prop_street_lantern_bench', 2.4, -6.0, 0.0, 0.94, undefined, { occRadius: 0.9 }],
      ['terrain_road_signpost', 0.4, 8.2, 0.0, 1.0, 'Ax-les-Thermes Signpost', { occRadius: 0.8 }],
      ['npc_merchant_peddler', -2.6, 3.2, 0.5, 1.0, 'Catalan Wool Merchant', { occRadius: 0.7 }],
      ['npc_villager_woman', 3.2, 1.8, -0.6, 1.0, 'Sibille d’Ax (Bath Attendant)', { skipOcc: true }],
      ['npc_city_guard', 4.6, -2.0, -0.8, 1.0, 'Ax Bridge Watchman', { skipOcc: true }],
      ['animal_shepherd_dog', -1.8, -2.2, 0.4, 1.0, 'Thermal Plaza Hound', { skipOcc: true }],
    ]);
    ctx.lightAnchors.push({ hex: 0xffb454, x: s.x, y: hA + 3.0, z: s.z, intensity: 18, dist: 22, flicker: true });
    addPickup(ctx, { id: 'pk_ore_ax', zone: 'overworld', region: 'ax_les_thermes', kind: 'ore', x: s.x + 9.4, z: s.z + 4.8, label: 'Ariège Valley Iron Ore', itemId: 'mat_ariege_iron_ore', qty: 2 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 4.6);
  }
  // 2. High Shepherd Passes (Hearth #1)
  {
    const s = sites.shepherd_passes;
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, clamp(Math.round(s.h * 2) / 2, 7.5, 12.0), 13.5, 9.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 7.5, 1, true);
    const p1Yaw = yawToward(s.x - 6.8, s.z - 7.2, s.x, s.z);
    const p1 = placeInst(ctx, 'kit_limestone_cave_den', s.x - 6.8, s.z - 7.2, p1Yaw, 1.12, 'shepherd_passes', 'Frostwind Karst Caverns (Dungeon)', { occRadius: 2.6 });
    paintTileDisc(ctx, p1.x + Math.sin(p1Yaw) * 2.8, p1.z + Math.cos(p1Yaw) * 2.8, 2.5, 5, true);
    ctx.hearthCoords.set(1, [p1.x, p1.y + 1.8, p1.z]);
    ctx.lightAnchors.push({ hex: 0x7dd3fc, x: +(p1.x + Math.sin(p1Yaw) * 2.2).toFixed(2), y: +(p1.y + 2.2).toFixed(2), z: +(p1.z + Math.cos(p1Yaw) * 2.2).toFixed(2), intensity: 11, dist: 12, flicker: false });
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_abandoned_shepherd_hut', s.x + 7.2, s.z - 5.4, yawToward(s.x + 7.2, s.z - 5.4, s.x + 1.0, s.z - 0.5), 0.94, 'shepherd_passes', 'Abandoned Shepherd Hut', dr), s.x + 1.0, s.z - 0.5, 5);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_cheesemaker_bothy', s.x + 8.4, s.z + 3.6, yawToward(s.x + 8.4, s.z + 3.6, s.x + 1.5, s.z + 1.5), 0.90, 'shepherd_passes', "Summer Cheese-Maker's Bothy", dr), s.x + 1.5, s.z + 1.5, 5);
    placeInst(ctx, 'terrain_cliff_arch', s.x - 0.5, s.z + 9.2, 0.1, 1.14, 'shepherd_passes', 'High Pass Natural Limestone Arch', { skipOcc: true });
    ctx.occ.addClearBox(s.x - 0.5, s.z + 9.2, 0.1, 4.2, 2.8, 'arch');
    placeInst(ctx, 'kit_standing_stone_ring', s.x - 3.2, s.z - 1.2, 0.3, 1.05, 'shepherd_passes', 'Ancient Shepherd Cairn Ring', { skipOcc: true });
    placeBlightedSnagNear(ctx, s.x - 3.2, s.z - 1.2, -3.4, 2.6, 'shepherd_passes', 'Hearth-Blighted Alpine Snag');
    placeBatch(ctx, s.x, s.z, 'shepherd_passes', [
      ['terrain_loot_chest', -7.2, 0.8, 0.55, 1.0, "Shepherd's Hidden Cache", { occRadius: 0.9 }],
      ['npc_villager_man', 4.4, 4.4, -0.8, 1.0, 'Stranded Alpine Shepherd', { occRadius: 0.7 }],
      ['npc_villager_man', 6.2, 1.4, -1.1, 1.0, 'Guillaume Baille (Shepherd)', { skipOcc: true }],
      ['npc_sheep_flock', 6.4, 6.4, -0.4, 1.0, 'Surviving Alpine Flock', { skipOcc: true }],
      ['npc_sheep_flock', 8.0, 5.4, 0.6, 0.96, 'Alpine Ewe', { skipOcc: true }],
      ['animal_shepherd_dog', 5.4, 5.4, -0.5, 1.0, 'Alpine Flock Patou', { skipOcc: true }],
      ['animal_mountain_goat', -4.2, 7.6, 0.4, 1.0, 'High Pass Izard', { skipOcc: true }],
      ['animal_mountain_goat', 3.6, -7.2, -0.8, 1.0, 'Ridge Horned Goat', { skipOcc: true }],
      ['enemy_giant_spider', -6.8, -2.6, 0.7, 1.0, 'Limestone Den Web-Spinner', { skipOcc: true }],
      ['enemy_dire_wolf', -1.6, 2.4, 0.2, 1.0, 'Alpha Pyrenean Dire Wolf', { occRadius: 0.8 }],
      ['enemy_dire_wolf', 2.4, -3.2, -0.5, 0.98, 'Pack Dire Wolf', { occRadius: 0.8 }],
      ['enemy_dire_wolf', -6.2, 3.8, 0.9, 0.98, 'Stalking Dire Wolf', { occRadius: 0.8 }],
    ]);
    addPickup(ctx, { id: 'pk_herb_lavender_1', zone: 'overworld', region: 'shepherd_passes', kind: 'herb', x: s.x + 4.2, z: s.z - 1.6, label: 'Frost-Lavender Clump', itemId: 'mat_frost_lavender', qty: 2 });
    s.spawnX = Math.round(s.x + 1.5); s.spawnZ = Math.round(s.z + 4.5);
  }
  // 3. Whispering Pine Crossroads (Hearth #2)
  {
    const s = sites.pine_crossroads, campX = s.x + 6.4, campZ = s.z - 2.6, h2X = s.x - 7.8, h2Z = s.z - 4.4;
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, clamp(Math.round(s.h * 2) / 2, 3.0, 6.5), 13.0, 8.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 5.2, 4, true);
    flattenDisc(ctx.height, ctx.W, ctx.D, campX - 0.6, campZ + 0.6, getH(ctx, campX - 0.6, campZ + 0.6), 1.6, 2.5, ctx.rivers, ctx.padLock);
    placeBatch(ctx, campX, campZ, 'pine_crossroads', [
      ['terrain_camp_tent', 1.8, -1.4, -1.2, 1.0, 'Brigand Command Tent', { occRadius: 1.7 }],
      ['prop_campfire_traveler', -0.6, 0.6, 0.2, 0.96, undefined, { occRadius: 0.9 }],
      ['kit_spike_barricade', -2.2, 2.8, 0.35, 0.95, undefined, { occRadius: 1.2 }],
      ['terrain_loot_chest', 2.6, 1.4, -0.8, 1.0, 'Stolen Tavern Strongbox', { occRadius: 0.9 }],
    ]);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_forester_cabin', s.x - 8.4, s.z + 4.6, yawToward(s.x - 8.4, s.z + 4.6, s.x - 1.5, s.z + 0.5), 0.92, 'pine_crossroads', "Forester's Cabin", dr), s.x - 1.5, s.z + 0.5, 5);
    placeBatch(ctx, s.x, s.z, 'pine_crossroads', [
      ['kit_watch_chapel_knoll', 7.6, -9.2, -0.5, 1.02, 'Ruined Crossroads Chapel', { occRadius: 2.3 }],
      ['terrain_merchant_wagon', -3.6, -5.2, 0.5, 1.0, 'Overturned Wine Wagon', { occRadius: 1.7 }],
      ['terrain_road_signpost', -3.0, 2.8, 0.4, 1.0, 'Crossroads Signpost', { occRadius: 0.8 }],
    ]);
    const p2Yaw = yawToward(h2X, h2Z, s.x, s.z);
    const p2 = placeInst(ctx, 'kit_limestone_cave_den', h2X, h2Z, p2Yaw, 1.06, 'pine_crossroads', "Smugglers' Root-Warren (Dungeon)", { occRadius: 2.5 });
    paintTileDisc(ctx, p2.x + Math.sin(p2Yaw) * 2.8, p2.z + Math.cos(p2Yaw) * 2.8, 2.4, 5, true);
    ctx.hearthCoords.set(2, [p2.x, p2.y + 1.8, p2.z]);
    ctx.lightAnchors.push({ hex: 0xf59e0b, x: +(p2.x + Math.sin(p2Yaw) * 2.2).toFixed(2), y: +(p2.y + 2.2).toFixed(2), z: +(p2.z + Math.cos(p2Yaw) * 2.2).toFixed(2), intensity: 11, dist: 11, flicker: true });
    placeBlightedSnagNear(ctx, h2X, h2Z, -3.4, -1.8, 'pine_crossroads', 'Warren Blighted Snag');
    placeInst(ctx, 'npc_villager_man', s.x - 5.6, s.z + 5.2, 0.7, 1.0, 'pine_crossroads', 'Forest Woodcutter', { skipOcc: true });
    placeInst(ctx, 'enemy_brigand', campX - 1.4, campZ - 0.6, -1.2, 1.04, 'pine_crossroads', 'Highway Brigand Cutthroat', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', campX + 0.4, campZ + 2.6, -0.8, 1.0, 'pine_crossroads', 'Brigand Crossbowman', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', s.x + 5.6, s.z - 6.6, -0.5, 1.0, 'pine_crossroads', 'Chapel Sniper Crossbowman', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_wild_boar', s.x - 4.4, s.z + 8.2, 0.4, 1.0, 'pine_crossroads', 'Pyrenean Great Boar', { occRadius: 0.85 });
    placeInst(ctx, 'animal_red_deer', s.x - 9.0, s.z + 1.0, 0.6, 1.0, 'pine_crossroads', 'Whispering Pine Stag', { skipOcc: true });
    placeInst(ctx, 'animal_red_squirrel', s.x - 6.0, s.z + 6.4, 0.3, 1.0, 'pine_crossroads', 'Pine Red Squirrel', { skipOcc: true });
    placeInst(ctx, 'animal_wood_spider', s.x + 6.0, s.z - 8.0, -0.4, 1.0, 'pine_crossroads', 'Chapel Wood Spider', { skipOcc: true });
    addPickup(ctx, { id: 'pk_cask_gaston', zone: 'overworld', region: 'pine_crossroads', kind: 'cask', x: s.x - 2.4, z: s.z - 3.8, label: "Gaston's Mulled-Wine Cask", itemId: 'qst_gaston_cask', qty: 1 });
    s.spawnX = Math.round(s.x); s.spawnZ = Math.round(s.z + 1.2);
  }
  // 4. Weeping River Shrine (Hearth #4 -> Drowned River Grotto)
  {
    const s = sites.river_shrine, h4X = s.x - 3.6, h4Z = s.z + 4.4, p4Yaw = yawToward(h4X, h4Z, s.x + 1.2, s.z + 0.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, clamp(Math.round(s.h * 2) / 2, 2.2, 4.8), 10.6, 7.0, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 5.2, 6, true);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_weeping_river_sanctum', s.x - 4.8, s.z - 3.8, yawToward(s.x - 4.8, s.z - 3.8, s.x, s.z), 1.12, 'river_shrine', 'Weeping River Sanctum', dr), s.x, s.z, 6);
    connectDoorToTarget(ctx, placeInst(ctx, 'bldg_ferryman_tollhouse', s.x + 4.8, s.z + 4.6, yawToward(s.x + 4.8, s.z + 4.6, s.x + 0.5, s.z + 0.5), 0.92, 'river_shrine', "Ferryman's Tollhouse", dr), s.x + 0.5, s.z + 0.5, 6);
    const p4 = placeInst(ctx, 'kit_limestone_cave_den', h4X, h4Z, p4Yaw, 1.06, 'river_shrine', 'Drowned River Grotto (Dungeon)', { occRadius: 2.4 });
    paintTileDisc(ctx, p4.x + Math.sin(p4Yaw) * 2.8, p4.z + Math.cos(p4Yaw) * 2.8, 2.4, 5, true);
    ctx.hearthCoords.set(4, [p4.x, p4.y + 1.8, p4.z]);
    ctx.lightAnchors.push({ hex: 0x38bdf8, x: +(p4.x + Math.sin(p4Yaw) * 2.2).toFixed(2), y: +(p4.y + 2.2).toFixed(2), z: +(p4.z + Math.cos(p4Yaw) * 2.2).toFixed(2), intensity: 11, dist: 12, flicker: false });
    placeInst(ctx, 'terrain_loot_chest', s.x - 4.8, s.z - 0.6, 0.8, 1.0, 'river_shrine', 'River Sanctum Relic Chest', { occRadius: 0.9 });
    const rs = ctx.rivers.nearestSample(s.x, s.z, 'trib').sample;
    const dLen = Math.hypot(s.x - rs.x, s.z - rs.z) || 1, ux = (s.x - rs.x) / dLen, uz = (s.z - rs.z) / dLen;
    placeInst(ctx, 'prop_wooden_dock_pier', rs.x + ux * (rs.w + 0.5), rs.z + uz * (rs.w + 0.5), Math.atan2(uz, -ux), 1.05, 'river_shrine', 'Ferryman Timber Pier', { yOverride: WATER_LEVEL + 0.25, occRadius: 2.2 });
    placeInst(ctx, 'terrain_river_rowboat', rs.x + ux * (rs.w - 1.1) + rs.tx * 2.2, rs.z + uz * (rs.w - 1.1) + rs.tz * 2.2, Math.atan2(rs.tx, rs.tz), 1.0, 'river_shrine', 'Moored River Rowboat', { yOverride: WATER_LEVEL - 0.04, skipOcc: true });
    const upS = ctx.rivers.trib[Math.max(4, ctx.rivers.trib.indexOf(rs) - 10)];
    placeInst(ctx, 'kit_river_cascade_falls', upS.x, upS.z, Math.atan2(upS.tx, upS.tz), 1.25, 'river_shrine', 'Pyrenean River Cascade', { yOverride: WATER_LEVEL - 0.1, skipOcc: true });
    const wilX = rs.x + ux * (rs.w + 4.0) + rs.tx * 7.8, wilZ = rs.z + uz * (rs.w + 4.0) + rs.tz * 7.8;
    if (ctx.rivers.waterDist(wilX, wilZ) > 2.8 && !ctx.occ.overlaps(wilX, wilZ, 2.4)) {
      placeInst(ctx, 'kit_weeping_willow_tree', wilX, wilZ, 0.4, 1.04, 'river_shrine', 'Weeping Bank Willow', { occRadius: 2.0 });
    }
    placeBatch(ctx, s.x, s.z, 'river_shrine', [
      ['npc_villager_man', 2.4, 2.6, -0.6, 1.0, 'Old River Ferryman', { skipOcc: true }],
      ['npc_villager_woman', -1.8, 4.8, 0.5, 1.0, 'Pilgrim Ermengarde', { skipOcc: true }],
      ['animal_red_deer', 4.4, -4.6, -0.7, 1.0, 'Riverbank Red Stag', { skipOcc: true }],
      ['animal_red_squirrel', -5.2, -1.6, 0.6, 1.0, 'Sanctum Red Squirrel', { skipOcc: true }],
      ['enemy_river_wraith', 2.2, -1.8, -0.5, 0.98, 'Mistbound Spirit', { occRadius: 0.8 }],
    ]);
    s.spawnX = Math.round(s.x + 1.2); s.spawnZ = Math.round(s.z + 0.5);
  }
  // 5. Sunken Abbey of Sainte-Croix (Hearth #6)
  {
    const s = sites.sunken_abbey, h6X = s.x + 1.8, h6Z = s.z + 4.4;
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, clamp(Math.round(s.h * 2) / 2, 5.5, 10.5), 12.8, 8.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 8.2, 6, true);
    placeBatch(ctx, s.x, s.z, 'sunken_abbey', [
      ['kit_abbey_cloister_arcade', -3.6, -3.2, 0.08, 1.02, 'Sunken Abbey Cloister Arcade', { occRadius: 3.9 }],
      ['kit_abbey_rose_window_wall', 5.2, -3.0, -Math.PI / 2, 1.04, 'Gothic Rose-Window Sanctuary Wall', { occRadius: 2.9 }],
      ['terrain_abbey_graves', -4.4, 3.8, 0.2, 1.06, 'Abbey Cemetery & Sarcophagus', { occRadius: 1.6 }],
      ['terrain_abbey_graves', 4.8, 4.0, -0.35, 1.04, 'Cloister Graveyard Stones', { occRadius: 1.6 }],
      ['kit_iron_cemetery_fence', -5.2, 7.2, 0.08, 1.0, undefined, { occRadius: 1.6 }],
      ['kit_iron_cemetery_fence', 5.4, 7.2, -0.08, 1.0, undefined, { occRadius: 1.6 }],
    ]);
    const p6Yaw = yawToward(h6X, h6Z, s.x - 0.5, s.z + 6.2);
    const p6 = placeInst(ctx, 'kit_cliff_crypt_grate', h6X, h6Z, p6Yaw, 1.04, 'sunken_abbey', 'Undercroft of Sainte-Croix (Dungeon)', { occRadius: 2.2 });
    placeInst(ctx, 'kit_limestone_cliff_face', p6.x - Math.sin(p6Yaw) * 1.9, p6.z - Math.cos(p6Yaw) * 1.9, p6Yaw, 1.06, 'sunken_abbey', undefined, { skipOcc: true });
    ctx.hearthCoords.set(6, [p6.x, p6.y + 1.8, p6.z]);
    ctx.lightAnchors.push({ hex: 0x9b6be8, x: +(p6.x + Math.sin(p6Yaw) * 1.15).toFixed(2), y: +(p6.y + 1.15).toFixed(2), z: +(p6.z + Math.cos(p6Yaw) * 1.15).toFixed(2), intensity: 2.6, dist: 5.6, flicker: true });
    placeBlightedSnagNear(ctx, h6X, h6Z, 5.0, 2.0, 'sunken_abbey', 'Abbey Hearth Blighted Snag');
    placeBatch(ctx, s.x, s.z, 'sunken_abbey', [
      ['terrain_loot_chest', 2.8, -2.6, -1.2, 1.0, "Abbot's Reliquary Chest", { occRadius: 0.9 }],
      ['enemy_abbey_penitent', -2.4, 1.4, 0.4, 1.04, 'Risen Abbey Penitent Captain', { occRadius: 0.8 }],
      ['enemy_abbey_penitent', 2.4, 1.8, -0.6, 1.0, 'Cursed Cloister Knight', { occRadius: 0.8 }],
      ['enemy_skeletal_miner', -1.8, 4.2, 0.2, 0.98, 'Risen Grave-Digger', { occRadius: 0.8 }],
      ['enemy_giant_spider', -3.0, -1.2, 0.6, 1.0, 'Cloister Web-Spinner', { skipOcc: true }],
      ['animal_wood_spider', 3.6, 2.6, -0.7, 1.0, 'Graveyard Wood Spider', { skipOcc: true }],
      ['animal_town_rat', -4.2, 1.2, 0.4, 1.0, 'Crypt Rat', { skipOcc: true }],
    ]);
    // Enterable Abbey Scriptorium & Sacristy on the cloister terrace (holds the Chronicle of Sainte-Croix indoors)
    const sacCands: Array<[number, number]> = [[s.x + 8.6, s.z + 0.6], [s.x - 8.8, s.z + 0.4], [s.x + 1.4, s.z - 9.2], [s.x - 8.4, s.z - 7.4]];
    for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; sacCands.push([s.x + Math.cos(ang) * 11.4, s.z + Math.sin(ang) * 11.4]); }
    for (const [ax, az] of sacCands) {
      if (ax < 8 || ax > ctx.W - 8 || az < 8 || az > ctx.D - 8 || ctx.rivers.waterDist(ax, az) < 4.5 || ctx.roadDist[Math.round(az) * ctx.W + Math.round(ax)] < 2.2 || ctx.occ.overlaps(ax, az, 2.5)) continue;
      const ayaw = yawToward(ax, az, s.x, s.z);
      connectDoorToTarget(ctx, placeInst(ctx, 'bldg_weeping_river_sanctum', ax, az, ayaw, 1.04, 'sunken_abbey', 'Abbey Scriptorium & Sacristy', { registerDoorway: true, occRadius: 2.4, padY: getH(ctx, s.x, s.z) }), s.x, s.z, 6, 1.4);
      break;
    }
    s.spawnX = Math.round(s.x - 0.5); s.spawnZ = Math.round(s.z + 6.2);
  }
  // 6. Watchtower Ridge (Hearth #7 & Master Corvin)
  {
    const s = sites.watchtower_ridge, h7X = s.x - 1.8, h7Z = s.z - 2.6;
    flattenDisc(ctx.height, ctx.W, ctx.D, s.x, s.z, clamp(Math.round(s.h * 2) / 2, 8.5, 13.0), 10.8, 8.5, ctx.rivers, ctx.padLock);
    paintTileDisc(ctx, s.x, s.z, 7.2, 6, true);
    connectDoorToTarget(ctx, placeInst(ctx, 'terrain_watchtower', s.x + 3.8, s.z - 3.6, yawToward(s.x + 3.8, s.z - 3.6, s.x + 0.5, s.z + 2.2), 1.24, 'watchtower_ridge', 'Black Hearth Signal Watchtower', dr), s.x + 0.5, s.z + 2.2, 6);
    placeInst(ctx, 'terrain_cliff_arch', s.x - 7.8, s.z - 1.4, Math.PI / 2, 1.14, 'watchtower_ridge', 'Ridge Precipice Natural Arch', { skipOcc: true });
    ctx.occ.addClearBox(s.x - 7.8, s.z - 1.4, Math.PI / 2, 4.2, 2.8, 'arch');
    placeBatch(ctx, s.x, s.z, 'watchtower_ridge', [
      ['kit_ridge_parapet_wall', 5.6, 3.2, -0.45, 1.0, undefined, { occRadius: 1.8 }],
      ['kit_ridge_parapet_wall', 1.2, 6.6, -0.1, 1.0, undefined, { occRadius: 1.8 }],
    ]);
    const p7Yaw = yawToward(h7X, h7Z, s.x - 3.6, s.z + 2.4);
    const p7 = placeInst(ctx, 'kit_cliff_crypt_grate', h7X, h7Z, p7Yaw, 1.06, 'watchtower_ridge', 'Black Hearth Bastion Vaults (Dungeon)', { occRadius: 2.2 });
    placeInst(ctx, 'kit_limestone_cliff_face', p7.x - Math.sin(p7Yaw) * 1.9, p7.z - Math.cos(p7Yaw) * 1.9, p7Yaw, 1.08, 'watchtower_ridge', undefined, { skipOcc: true });
    ctx.hearthCoords.set(7, [p7.x, p7.y + 1.8, p7.z]);
    ctx.lightAnchors.push({ hex: 0xf97316, x: +(p7.x + Math.sin(p7Yaw) * 2.0).toFixed(2), y: +(p7.y + 2.2).toFixed(2), z: +(p7.z + Math.cos(p7Yaw) * 2.0).toFixed(2), intensity: 12, dist: 12, flicker: true });
    placeBlightedSnagNear(ctx, h7X, h7Z, -6.0, -4.2, 'watchtower_ridge');
    placeInst(ctx, 'enemy_coven_acolyte', h7X - 2.2, h7Z + 1.6, 0.4, 1.0, 'watchtower_ridge', 'Beacon Chanter Acolyte', { occRadius: 0.8 });
    placeInst(ctx, 'enemy_brigand_archer', s.x + 3.2, s.z + 2.6, -0.9, 1.0, 'watchtower_ridge', 'Ridge Crossbowman Sentry', { occRadius: 0.8 });
    placeInst(ctx, 'animal_mountain_goat', s.x - 6.0, s.z + 3.0, 0.7, 1.0, 'watchtower_ridge', 'Precipice Izard', { skipOcc: true });
    s.spawnX = Math.round(s.x - 3.6); s.spawnZ = Math.round(s.z + 2.4);
  }
}

// Stage 9: Global Occupancy-Guarded Biome Forests, Reeds & Rocks
function scatterWildernessBiomes(ctx: GeneratorContext): void {
  const { W, D } = ctx;
  const conifers = ['tree_windswept_crag_pine', 'terrain_pine_cluster', 'tree_alpine_cypress', 'tree_tall_larch_gold', 'tree_snow_dusted_spruce'];
  const broadleaf = ['tree_beech_canopy', 'tree_ancient_gnarled_oak', 'tree_crimson_maple', 'terrain_autumn_birch', 'tree_young_birch_sapling_grove', 'tree_blossoming_apple_orchard'];
  const bushes = ['foliage_berry_hawthorn_bush', 'foliage_wild_rose_thicket', 'foliage_woodland_fern_moss_cluster', 'foliage_sunlit_meadow_wildflowers', 'foliage_lavender_herb_patch', 'prop_wildflower_bush_cluster'];
  const meadowRocks = ['rock_ariege_karst_pavement', 'rock_glacier_granite_erratic', 'rock_pasture_fieldstone_tumble', 'rock_sunwarmed_table_slab', 'rock_meadow_cobble_scatter', 'rock_lichen_saddle_boulder', 'rock_flat_stepping_outcrop', 'rock_scree_talus_pile', 'rock_layered_sandstone_bluff', 'rock_dry_wash_boulder_bed', 'rock_mossy_forest_boulders', 'terrain_boulder_outcrop'];
  const forestRocks = ['rock_moss_draped_monolith', 'rock_woodland_stepped_ledges', 'rock_split_mossy_erratic', 'rock_fern_hollow_boulders', 'rock_mossy_forest_boulders', 'rock_glacier_granite_erratic', 'rock_ariege_karst_pavement', 'rock_pasture_fieldstone_tumble', 'rock_meadow_cobble_scatter', 'rock_split_cleft_boulder'];
  const riverRocks = ['rock_waterworn_river_cobbles', 'rock_river_gorge_slabs', 'rock_flat_stepping_outcrop', 'rock_dry_wash_boulder_bed', 'rock_sunwarmed_table_slab', 'rock_meadow_cobble_scatter'];
  const highlandRocks = ['rock_tilted_schist_hogback', 'rock_fractured_dolomite_block', 'rock_quartz_veined_outcrop', 'rock_weathered_alpine_cairn_tor', 'rock_overhanging_ledge_shelter', 'rock_jagged_slate_ridge', 'rock_split_cleft_boulder', 'rock_scree_talus_pile', 'rock_layered_sandstone_bluff', 'rock_lichen_saddle_boulder', 'rock_limestone_spire_crag'];
  const alpineRocks = ['rock_snow_capped_alpine_tor', 'rock_frost_shattered_crag', 'rock_weathered_alpine_cairn_tor', 'rock_fractured_dolomite_block', 'rock_limestone_spire_crag'];
  const canPlaceWild = (x: number, z: number, r: number, minWaterPad: number, minRoadPad: number, maxSlopeDelta: number): boolean => {
    if (x < 6 || x > W - 6 || z < 6 || z > D - 6) return false;
    const idx = Math.round(z) * W + Math.round(x), tt = ctx.tileType[idx];
    if (tt === 8 || tt === 4 || tt === 5 || tt === 6 || tt === 3 || tt === 10) return false;
    const h = getH(ctx, x, z);
    if (h < WATER_LEVEL + 0.45 || h > 19.2 || ctx.rivers.waterDist(x, z) < r + minWaterPad + 0.4 || ctx.roadDist[idx] < r + minRoadPad + 0.55) return false;
    let minH = h, maxH = h;
    const dDiag = r * 0.75;
    for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r], [dDiag, dDiag], [-dDiag, dDiag], [dDiag, -dDiag], [-dDiag, -dDiag]] as Array<[number, number]>) {
      const px = clamp(x + dx, 1, W - 2), pz = clamp(z + dz, 1, D - 2), pIdx = Math.round(pz) * W + Math.round(px);
      const ptt = ctx.tileType[pIdx];
      if (ctx.rivers.waterDist(px, pz) < 1.5 || ctx.roadDist[pIdx] < 1.35 || ptt === 8 || ptt === 4 || ptt === 5 || ptt === 6 || ptt === 3) return false;
      const ph = getH(ctx, px, pz);
      if (ph < minH) minH = ph; if (ph > maxH) maxH = ph;
    }
    return maxH - minH <= maxSlopeDelta && !ctx.occ.overlaps(x, z, r, 0.35);
  };
  for (let attempt = 0, n = 0; attempt < 18000 && n < 1850; attempt++) {
    const x = 10 + ctx.rng() * (W - 20), z = 10 + ctx.rng() * (D - 20);
    if (fbm2(x / 46, z / 46, ctx.seed + 911, 3) < 0.38 && ctx.rng() > 0.14) continue;
    const h = getH(ctx, x, z);
    let asset: string;
    if (h >= 14.2) asset = ctx.rng() < 0.65 ? 'tree_snow_dusted_spruce' : 'tree_windswept_crag_pine';
    else if (h >= 9.6) asset = conifers[Math.floor(ctx.rng() * 4)];
    else if (z > 320 && x < 380 && ctx.rng() < 0.14) asset = 'tree_blossoming_apple_orchard';
    else if (fbm2(x / 52, z / 52, ctx.seed + 1103, 2) > 0.60) asset = ['tree_crimson_maple', 'terrain_autumn_birch', 'tree_tall_larch_gold'][Math.floor(ctx.rng() * 3)];
    else if (ctx.rng() < 0.56) asset = broadleaf[Math.floor(ctx.rng() * 5)];
    else asset = conifers[Math.floor(ctx.rng() * 4)];
    const scale = 0.88 + ctx.rng() * 0.28, fp = getModelFootprint(asset, scale), r = Math.max(fp.hx, fp.hz);
    if (!canPlaceWild(x, z, r, 1.8, 1.65, 1.35)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, h >= 13 ? 'wild_mountains' : 'wild_forest', undefined, { occRadius: r });
    n++;
  }
  for (let i = 6, n = 0; i < ctx.rivers.all.length - 6 && n < 26; i += 12) {
    const s = ctx.rivers.all[i], side = ctx.rng() < 0.5 ? 1 : -1;
    const wx = s.x + s.nx * side * (s.w + 3.6), wz = s.z + s.nz * side * (s.w + 3.6);
    const r = Math.max(getModelFootprint('kit_weeping_willow_tree', 1).hx, getModelFootprint('kit_weeping_willow_tree', 1).hz);
    if (!canPlaceWild(wx, wz, r, 1.6, 2.2, 1.1)) continue;
    placeInst(ctx, 'kit_weeping_willow_tree', wx, wz, ctx.rng() * Math.PI * 2, 0.95 + ctx.rng() * 0.16, 'wild_flora', undefined, { occRadius: r });
    n++;
  }
  for (let attempt = 0, n = 0; attempt < 8500 && n < 640; attempt++) {
    const x = 10 + ctx.rng() * (W - 20), z = 10 + ctx.rng() * (D - 20);
    const asset = ctx.rng() < 0.11 ? 'prop_fallen_log_stump' : bushes[Math.floor(ctx.rng() * bushes.length)];
    const scale = 0.85 + ctx.rng() * 0.25, fp = getModelFootprint(asset, scale), r = Math.max(0.75, Math.max(fp.hx, fp.hz));
    if (!canPlaceWild(x, z, r, 1.5, 1.45, 0.95)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, 'wild_flora', undefined, { occRadius: r });
    n++;
  }
  const placedRocks: Array<{ x: number; z: number; asset: string }> = [];
  for (let attempt = 0, n = 0; attempt < 7000 && n < 430; attempt++) {
    const x = 10 + ctx.rng() * (W - 20), z = 10 + ctx.rng() * (D - 20), h = getH(ctx, x, z);
    const tt = ctx.tileType[Math.round(z) * W + Math.round(x)];
    const pool = h >= 14.0 ? alpineRocks : ctx.rivers.waterDist(x, z) < 14 ? riverRocks
      : h >= 9.5 ? highlandRocks : (tt === 2 || fbm2(x / 46, z / 46, ctx.seed + 911, 3) >= 0.44) ? forestRocks : meadowRocks;
    let asset = pool[Math.floor(ctx.rng() * pool.length)];
    for (let t = 0; t < 7; t++) {
      const cand = pool[Math.floor(ctx.rng() * pool.length)];
      if (!placedRocks.some((p) => p.asset === cand && Math.hypot(p.x - x, p.z - z) < 44)) { asset = cand; break; }
    }
    if (placedRocks.some((p) => p.asset === asset && Math.hypot(p.x - x, p.z - z) < 28)) continue;
    const scale = 0.78 + ctx.rng() * 0.44, fp = getModelFootprint(asset, scale), r = Math.max(fp.hx, fp.hz);
    if (!canPlaceWild(x, z, r, 1.6, 1.7, 1.65)) continue;
    placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, scale, 'wild_mountains', undefined, { occRadius: r });
    placedRocks.push({ x, z, asset });
    n++;
  }
  for (let i = 4, n = 0; i < ctx.rivers.all.length - 4 && n < 72; i += 6) {
    const s = ctx.rivers.all[i];
    if (ctx.bridges.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < b.halfLen + 5.0)) continue;
    const side = i % 12 === 4 ? 1 : -1, rx = s.x + s.nx * side * (s.w - 0.15), rz = s.z + s.nz * side * (s.w - 0.15);
    if (rx < 5 || rx > W - 5 || rz < 5 || rz > D - 5 || ctx.occ.overlaps(rx, rz, 1.2)) continue;
    placeInst(ctx, 'foliage_river_reeds_lilies', rx, rz, ctx.rng() * Math.PI * 2, 0.92 + ctx.rng() * 0.2, 'wild_flora', undefined, { yOverride: WATER_LEVEL - 0.06, occRadius: 0.9 });
    n++;
  }
  // Wild Pyrenean fauna across meadows, forests & high crags (strictly dry & collision-free)
  const scatterWild = (asset: string, count: number, minH: number, maxH: number, prefForest = false) => {
    for (let attempt = 0, n = 0; attempt < count * 22 && n < count; attempt++) {
      const x = Math.round(14 + ctx.rng() * (W - 28)), z = Math.round(14 + ctx.rng() * (D - 28)), idx = z * W + x, tt = ctx.tileType[idx], h = getH(ctx, x, z);
      if (h < minH || h > maxH || tt === 8 || tt === 4 || tt === 10 || (prefForest && tt !== 2 && ctx.rng() > 0.25)) continue;
      if (ctx.rivers.waterDist(x, z) < 2.4 || ctx.roadDist[idx] < 2.2 || ctx.occ.overlaps(x, z, 1.2)) continue;
      placeInst(ctx, asset, x, z, ctx.rng() * Math.PI * 2, 1.0, 'wild_flora', undefined, { skipOcc: true }); n++;
    }
  };
  scatterWild('animal_red_deer', 42, 1.8, 10.5); scatterWild('animal_red_squirrel', 48, 1.8, 12.0, true); scatterWild('animal_mountain_goat', 28, 8.2, 16.5); scatterWild('animal_wood_spider', 24, 2.0, 11.0, true);
  // Scatter 16 wild profession gathering nodes (Mountain Rue, Golden Gentian, Ariège Iron Ore, Pyrenean Fleece) across the 960×960 expanse
  const wildNodes: Array<[WorldPickupData['kind'], string, string, number, number]> = [
    ['herb', 'mat_mountain_rue', 'Wild Mountain Rue Patch', 3.5, 11.5],
    ['herb', 'mat_golden_gentian', 'Alpine Golden Gentian', 8.0, 15.5],
    ['ore', 'mat_ariege_iron_ore', 'Pyrenean Iron Ore Outcrop', 4.5, 14.5],
    ['fleece', 'mat_pyrenean_fleece', 'Snagged Transhumance Fleece', 4.0, 12.5],
  ];
  for (let wi = 0; wi < 16; wi++) {
    const [kind, itemId, label, minH, maxH] = wildNodes[wi % wildNodes.length];
    for (let attempt = 0; attempt < 120; attempt++) {
      const x = Math.round(24 + ctx.rng() * (W - 48)), z = Math.round(24 + ctx.rng() * (D - 48)), idx = z * W + x, h = getH(ctx, x, z);
      if (h < minH || h > maxH || ctx.tileType[idx] === 8 || ctx.rivers.waterDist(x, z) < 3.5 || ctx.roadDist[idx] > 18 || ctx.roadDist[idx] < 2.6 || ctx.occ.overlaps(x, z, 1.3)) continue;
      addPickup(ctx, { id: `pk_wild_prof_${wi + 1}`, zone: 'overworld', region: 'wild_flora', kind, x, z, label, itemId, qty: 2 });
      break;
    }
  }
}

function harmonizeTerrainAndSyncInstances(ctx: GeneratorContext): void {
  const { W, D, height, padLock, tileType, rivers, roadMask } = ctx, active = new Uint8Array(roadMask), tmp = new Float32Array(height);
  for (const inst of ctx.instances) if (isGradedBuilding(inst.asset))
    for (let z = Math.max(2, Math.floor(inst.z - 10)); z <= Math.min(D - 3, Math.ceil(inst.z + 10)); z++)
      for (let x = Math.max(2, Math.floor(inst.x - 10)); x <= Math.min(W - 3, Math.ceil(inst.x + 10)); x++)
        if ((x - inst.x) ** 2 + (z - inst.z) ** 2 <= 100) active[z * W + x] = 1;
  for (let pass = 0; pass < 3; pass++) {
    tmp.set(height);
    for (let z = 2; z < D - 2; z++) for (let x = 2; x < W - 2; x++) {
      const i = z * W + x;
      if (active[i] && !padLock[i] && tileType[i] !== 8 && rivers.waterDistGrid[i] >= 1.6) height[i] = tmp[i] * 0.56 + (tmp[i - 1] + tmp[i + 1] + tmp[i - W] + tmp[i + W]) * 0.11;
    }
  }
  for (const inst of ctx.instances) if (!EXPLICIT_Y_SYNC_SKIP.has(inst.asset) && !(inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart'))) inst.y = +getH(ctx, inst.x, inst.z).toFixed(2);
  for (const [, coord] of ctx.hearthCoords) coord[1] = +(getH(ctx, coord[0], coord[2]) + 1.8).toFixed(2);
  for (const ch of ctx.chimneys) { const b = ctx.instances.find((i) => Math.hypot(i.x - ch[0], i.z - ch[2]) < 0.2 && isGradedBuilding(i.asset)); if (b) ch[1] = +(b.y + getModelFootprint(b.asset, b.scale).h * 0.92).toFixed(2); }
}

export function generateProceduralOverworld(seed = DEFAULT_WORLD_SEED, existingDungeons?: { zones?: Record<string, WorldZoneData>; dungeon_mines?: WorldZoneData; dungeon_crypt?: WorldZoneData; dungeonRegions?: WorldRegionData[]; assetManifest?: Record<string, unknown> }): WorldData {
  const cleanSeed = Number.isFinite(seed) ? Math.floor(Math.abs(seed)) || DEFAULT_WORLD_SEED : DEFAULT_WORLD_SEED;
  const rivers = buildRiverSystem(cleanSeed, WORLD_W, WORLD_D), { height, tileType } = buildBaseTerrain(cleanSeed, WORLD_W, WORLD_D, rivers);
  const ctx: GeneratorContext = {
    seed: cleanSeed, rng: mulberry32(cleanSeed), W: WORLD_W, D: WORLD_D, height, tileType, padLock: new Uint8Array(WORLD_W * WORLD_D), rivers,
    occ: new OccupancyMap(WORLD_W, WORLD_D), roadMask: new Uint8Array(WORLD_W * WORLD_D), roadNoGo: new Uint8Array(WORLD_W * WORLD_D), roadDist: new Float32Array(WORLD_W * WORLD_D).fill(99),
    bridges: [], instances: [], pickups: [], hearthCoords: new Map(), chimneys: [], lightAnchors: [], doorwayPoints: [], mineRailPorts: [],
    cryptCleft: [160, 14, 34], cryptExit: [162, 37], minePortal: [152, 196], mineExit: [152, 200], chateauTop: [168, 15, 36],
  };
  const sites = planAllRegions(ctx);
  buildMontaillouVillage(ctx, sites.montaillou); buildValfoixCity(ctx, sites.valfoix); buildRoadAndBridgeNetwork(ctx, sites); buildWheatFarmsAndWatermill(ctx, sites.wheat_farms); buildSilverMinesQuarry(ctx, sites.silver_mines); buildRemainingPois(ctx, sites);
  for (const b of ctx.bridges) {
    const cosY = Math.cos(b.yaw), sinY = Math.sin(b.yaw), reach = b.halfLen + 0.6, endAX = b.x - cosY * reach, endAZ = b.z + sinY * reach, endBX = b.x + cosY * reach, endBZ = b.z - sinY * reach;
    b.bankY = Math.max(WATER_LEVEL + 1.05, (getH(ctx, endAX, endAZ) + getH(ctx, endBX, endBZ)) * 0.5);
    flattenDisc(ctx.height, ctx.W, ctx.D, endAX, endAZ, b.bankY, 2.6, 4.8, ctx.rivers, ctx.padLock); flattenDisc(ctx.height, ctx.W, ctx.D, endBX, endBZ, b.bankY, 2.6, 4.8, ctx.rivers, ctx.padLock);
    const bInst = ctx.instances.find((inst) => inst.asset === 'terrain_stone_bridge' && Math.hypot(inst.x - b.x, inst.z - b.z) < 0.25);
    if (bInst) bInst.y = +(b.bankY - 0.30 * b.scale).toFixed(2);
  }
  harmonizeTerrainAndSyncInstances(ctx);
  ctx.roadDist = computeDistanceField(ctx.roadMask, ctx.W, ctx.D); scatterWildernessBiomes(ctx);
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
  const overworld: WorldZoneData = { id: 'overworld', name: `Pays d'Aillou & Haute-Ariège (Seed #${cleanSeed})`, width: WORLD_W, depth: WORLD_D, chunkSize: 64, waterLevel: WATER_LEVEL, height: roundedHeight, tileType: Array.from(tileType), instances: ctx.instances, leyLines, pickups: ctx.pickups, poiAnchors };
  const zones: Record<string, WorldZoneData> = { overworld };
  if (existingDungeons?.zones) for (const [zid, zd] of Object.entries(existingDungeons.zones)) if (zid !== 'overworld' && zd) zones[zid] = zd;
  if (existingDungeons?.dungeon_mines && !zones.dungeon_mines) zones.dungeon_mines = existingDungeons.dungeon_mines;
  if (existingDungeons?.dungeon_crypt && !zones.dungeon_crypt) zones.dungeon_crypt = existingDungeons.dungeon_crypt;
  return { version: '4.0-procedural', generatedAt: new Date().toISOString(), seed: cleanSeed, zones, regions, assetManifest: existingDungeons?.assetManifest };
}