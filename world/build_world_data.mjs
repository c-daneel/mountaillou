/**
 * MONTAILLOU: THE SEVEN HEARTHS — Expansive 192x192 (12x12 Chunks) 3D Pyrenean Open World
 *
 * 4x the area of v0.2 with dramatic 3D Pyrenean mountains (peaks up to +24u),
 * terraced hillside Montaillou Village (14+ ostals beneath the hilltop Chateau crag),
 * sprawling Walled Market City of Valfoix (2 gatehouses, 4 bastion towers, 18 walls,
 * 16+ buildings/stalls/forge), deep carved L'Hers River Gorge, 6 lived-in roadside
 * hamlets & traveler camps, and ~1,000+ placed 3D instances across all 62 sculpted assets!
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(OUT_DIR, { recursive: true });
const OUT_FILE = path.join(OUT_DIR, 'world_data.json');

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function smoothNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x, z) {
  return (
    smoothNoise(x, z) * 0.52 +
    smoothNoise(x * 2.05 + 17.3, z * 2.05 - 11.7) * 0.30 +
    smoothNoise(x * 4.2 - 31.1, z * 4.2 + 23.9) * 0.18
  );
}
function ridgedFbm(x, z) {
  const r1 = 1.0 - Math.abs(smoothNoise(x, z) * 2.0 - 1.0);
  const r2 = 1.0 - Math.abs(smoothNoise(x * 2.1 + 9.4, z * 2.1 - 5.2) * 2.0 - 1.0);
  return (r1 * r1 * 0.65 + r2 * r2 * 0.35);
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function distToPolyline(px, pz, pts) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
    const d = Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}

// ============================================================================
// 1. EXPANSIVE 192 x 192 PYRENEAN OVERWORLD (12 x 12 CHUNKS OF 16x16)
// ============================================================================
function buildOverworld() {
  const W = 192, H = 192;
  const rng = makeRng(1321);

  // Winding L'Hers Alpine River: NW glacial gorge -> Weeping Ford -> Mill Valley -> Valfoix North Bridge -> South Gorge
  const riverPts = [
    [10, 44], [22, 54], [34, 68], [38, 86], [42, 102],
    [52, 114], [68, 120], [84, 118], [96, 116], [112, 119],
    [126, 128], [130, 148], [124, 170], [116, 191],
  ];

  // Millstream Tributary branching off near Weeping Ford -> SW Watermill & Wheat Valley
  const millBrookPts = [
    [40, 96], [34, 116], [36, 138], [42, 158], [52, 176], [60, 191],
  ];

  // Eastern Mountain Brook tumbling down from Watchtower Ridge past Sunken Abbey
  const eastBrookPts = [
    [172, 46], [164, 66], [154, 86], [148, 108], [136, 124], [126, 128],
  ];

  // Complete Provincial Road Network with realistic mountain switchbacks!
  const roads = [
    // Main King's Road: Montaillou Village -> Switchback Hamlet -> Pine Crossroads -> Grand Bridge -> Valfoix -> South Exit
    {
      type: 'cobble', width: 2.0,
      pts: [[96, 46], [96, 56], [90, 64], [98, 74], [95, 88], [96, 104], [96, 122], [96, 148], [96, 174], [96, 189]],
    },
    // Steep Mountain Track: Montaillou Plaza -> Hilltop Chateau Keep
    { type: 'dirt', width: 1.6, pts: [[96, 46], [89, 40], [92, 33], [96, 28]] },
    // NW Alpine Shepherd Trail: Montaillou -> Cliff Arch -> High Shepherd Passes
    { type: 'dirt', width: 1.7, pts: [[84, 48], [68, 44], [52, 38], [38, 34], [28, 32]] },
    // NE Mountain Spur Trail: Montaillou -> Watchtower Ridge
    { type: 'dirt', width: 1.6, pts: [[108, 48], [126, 46], [144, 40], [158, 34], [164, 30]] },
    // West Forest Road: Pine Crossroads -> River Ferry Dock -> Weeping River Shrine
    { type: 'dirt', width: 1.8, pts: [[95, 88], [76, 90], [56, 90], [40, 90], [26, 88]] },
    // East Cliff Road: Pine Crossroads -> Woodcutter Clearing -> Sunken Abbey of Sainte-Croix
    { type: 'dirt', width: 1.8, pts: [[95, 88], [116, 90], [136, 92], [152, 92], [162, 92]] },
    // SW Valley Farm Road: Valfoix West Gate -> Miller's Hamlet -> Golden Wheat Farms & Mill
    { type: 'dirt', width: 1.8, pts: [[76, 148], [60, 146], [44, 144], [32, 144], [24, 152]] },
    // SE Quarry Road: Valfoix East Gate -> Quarry Arch -> Old Roman Silver Mines
    { type: 'dirt', width: 1.8, pts: [[116, 148], [134, 150], [150, 154], [164, 156]] },
    // High Eastern Ridge Trail: Sunken Abbey -> Watchtower Ridge
    { type: 'dirt', width: 1.4, pts: [[162, 86], [164, 66], [164, 46], [164, 34]] },
    // West Valley Country Lane: Weeping Shrine -> Wheat Farms
    { type: 'dirt', width: 1.5, pts: [[28, 94], [24, 116], [26, 136], [32, 144]] },
  ];

  // Tile types:
  // 0=grass, 1=alpine_meadow, 2=pine_forest_floor, 3=wheat_field, 4=cobble_road,
  // 5=dirt_road, 6=stone_plaza, 7=rock_cliff, 8=water_river, 9=marsh_bank, 10=blighted_soil, 15=alpine_snow
  const height = new Float32Array(W * H);
  const tileType = new Uint8Array(W * H);

  // Key landmark plateaus to gently terrace so buildings sit crisp while surrounding hills soar!
  const terraces = [
    // Hilltop Chateau de Montaillou crag summit
    { x: 96, z: 26, rx: 8.5, rz: 5.5, h: 13.8, soft: 4.5 },
    // Montaillou Main Village Plaza (applied FIRST so upper terraces carve cleanly above z = 44.4!)
    { x: 96, z: 51.0, rx: 19.0, rz: 5.6, h: 6.6, soft: 5.5 },
    // Montaillou Upper Village Terrace (sharp 1.6u retaining step right at z = 44.4 behind retaining wall & staircase!)
    { x: 96, z: 40.6, rx: 15.5, rz: 2.8, h: 8.2, soft: 1.5 },
    // Montaillou Chateau Crypt Approach Landing (sharp 1.6u step right at z = 35.8 at top of Crypt stairs!)
    { x: 96, z: 32.8, rx: 5.5, rz: 1.8, h: 9.8, soft: 1.0 },
    // Switchback Shepherd Hamlet midway down mountain road
    { x: 94, z: 68, rx: 8.0, rz: 6.0, h: 4.2, soft: 5.0 },
    // High Shepherd Passes (NW Alpine Amphitheater)
    { x: 32, z: 32, rx: 15.0, rz: 12.0, h: 8.4, soft: 7.0 },
    // Watchtower Ridge (NE Dramatic Mountain Spur)
    { x: 164, z: 30, rx: 12.0, rz: 10.0, h: 12.2, soft: 7.0 },
    // Whispering Pine Crossroads Clearing
    { x: 95, z: 89, rx: 15.0, rz: 13.0, h: 2.1, soft: 6.5 },
    // Weeping River Shrine West Bank
    { x: 26, z: 89, rx: 11.0, rz: 10.0, h: 1.8, soft: 5.5 },
    // Sunken Abbey of Sainte-Croix Eastern Cliff Promontory
    { x: 162, z: 92, rx: 14.0, rz: 12.0, h: 7.4, soft: 7.0 },
    // Walled Market City of Valfoix (Sprawling Flat River Basin!)
    { x: 96, z: 149, rx: 24.0, rz: 20.0, h: 1.0, soft: 6.0 },
    // Golden Wheat Farms & Millers' Valley
    { x: 36, z: 150, rx: 22.0, rz: 20.0, h: 1.1, soft: 7.5 },
    // Old Roman Silver Mines Forecourt
    { x: 162, z: 156, rx: 14.0, rz: 12.0, h: 2.8, soft: 6.5 },
  ];

  // Corrupted Hearth-Stone locations (ringing the entire 192x192 province!)
  const hearthCoords = [
    [28, 30],   // #1 High Shepherd Passes
    [87, 94],   // #2 Whispering Pine Crossroads
    [22, 162],  // #3 Golden Wheat Farms & Mill
    [22, 88],   // #4 Weeping River Shrine
    [156, 160], // #5 Old Roman Silver Mines
    [166, 100], // #6 Sunken Abbey of Sainte-Croix
    [164, 36],  // #7 Watchtower Ridge
  ];

  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const idx = z * W + x;
      const n = fbm(x * 0.028, z * 0.028);
      const ridge = ridgedFbm(x * 0.022 + 3.1, z * 0.022 - 1.7);
      const detail = smoothNoise(x * 0.09, z * 0.09);

      // 1. Sweeping 3D Pyrenean Topography:
      //    - Dramatic Northern High Pyrenees Skyline (z = 0..42): climbs steeply up to 22-25u!
      //    - Rolling Mid-Valley Hills & Forest Ridges (z = 42..125): 1.5..6.5u
      //    - Lush Southern Valfoix River Basin (z = 125..185): 0.8..3.5u
      //    - Eastern Limestone Escarpment (x = 148..191): dramatic 6..16u cliffs!
      //    - Western Foothills (x = 0..24): cozy 4..14u alpine rim!
      let h = 0.9 + n * 3.4 + detail * 0.45;

      // High Pyrenees Mountain Chain along northern rim (behind Montaillou & Chateau!)
      const northChain = smoothstep(66, 6, z);
      h += northChain * (6.8 + ridge * 13.5);

      // Dramatic mountain peaks flanking Montaillou Chateau for authentic Pyrenean skyline!
      const peaks = [
        [14, 10, 22, 11.5], [56, 11, 20, 12.0], [96, 8, 18, 9.5],
        [136, 10, 20, 12.5], [178, 12, 22, 13.0],
        [182, 62, 18, 9.0], [184, 124, 18, 8.5], [182, 174, 20, 9.5],
        [8, 66, 16, 7.5], [8, 122, 16, 6.5], [10, 178, 18, 7.0],
      ];
      for (const [px, pz, rad, ph] of peaks) {
        const d = Math.hypot(x - px, z - pz);
        if (d < rad) h += Math.pow(smoothstep(rad, 0, d), 1.35) * ph;
      }

      // Eastern Cliff Escarpment (Sunken Abbey + Silver Mine Massif)
      h += smoothstep(138, 176, x) * (3.6 + ridge * 4.2);

      // Mid-valley rolling forested hills (gives Whispering Pine Woods rich 3D undulation!)
      const midHills = smoothstep(135, 95, z) * smoothstep(50, 82, z);
      h += midHills * (ridge * 3.2);

      // Chateau de Montaillou dramatic limestone spur jutting out above the village
      const dChateau = Math.hypot((x - 96) * 1.0, (z - 26) * 1.25);
      if (dChateau < 18) h += smoothstep(18, 6, dChateau) * 4.8;

      // Watchtower crag spur
      const dTower = Math.hypot(x - 164, z - 30);
      if (dTower < 18) h += smoothstep(18, 6, dTower) * 4.2;

      // Apply smooth playable terraces so villages, cities, shrines & roads sit grounded!
      for (const tr of terraces) {
        const dx = Math.max(0, Math.abs(x - tr.x) - tr.rx);
        const dz = Math.max(0, Math.abs(z - tr.z) - tr.rz);
        const dist = Math.hypot(dx, dz);
        if (dist < tr.soft) {
          const blend = smoothstep(tr.soft, 0, dist);
          h = h * (1 - blend) + tr.h * blend;
        }
      }

      // Carve roads smoothly into hillsides (road-cut feel without cliffs across roads!)
      let onRoad = false;
      let roadType = 5;
      for (const rd of roads) {
        const dr = distToPolyline(x, z, rd.pts);
        if (dr <= rd.width) {
          onRoad = true;
          roadType = rd.type === 'cobble' ? 4 : 5;
          break;
        }
      }

      // Carve Deep L'Hers River Gorge + Mill Brook + East Mountain Brook
      const dRiver = distToPolyline(x, z, riverPts);
      const dBrook = distToPolyline(x, z, millBrookPts);
      const dEast = distToPolyline(x, z, eastBrookPts);
      const dWater = Math.min(dRiver, dBrook * 1.38, dEast * 1.55);

      // Base Biome Assignment
      let tt = 0; // lush Pyrenean valley grass
      if (h > 4.8 || z < 56) tt = 1; // alpine meadow
      if (z >= 56 && z <= 122 && x >= 44 && x <= 146) tt = 2; // pine forest floor
      // Tiered Golden Wheat Fields in SW valley
      if (x >= 14 && x <= 62 && z >= 126 && z <= 178 && h < 3.6) {
        tt = ((Math.floor(x / 7) + Math.floor(z / 7)) % 2 === 0) ? 3 : 0;
      }

      // High Pyrenean limestone cliffs & snow-capped peaks!
      if (h > 10.5) tt = 7; // rock_cliff
      if (h > 16.2 + detail * 1.8) tt = 15; // alpine_snow!

      // Hub cobblestone plazas
      if (x >= 80 && x <= 112 && z >= 40 && z <= 55) tt = 6; // Montaillou terraced village cobbles
      if (x >= 77 && x <= 115 && z >= 133 && z <= 165) tt = 6; // Inside Walled City of Valfoix
      if (x >= 153 && x <= 171 && z >= 85 && z <= 99) tt = 6; // Sunken Abbey flagstones
      // Carved Roman Limestone Quarry gravel & flagstone yard at Silver Mines (Concept 8A!)
      if (Math.hypot((x - 160) * 0.9, (z - 156) * 1.1) < 11.5) {
        tt = (Math.hypot(x - 160, z - 156) < 6.5) ? 6 : 5;
      }

      if (onRoad) tt = roadType;

      // Carve river gorge channel cleanly
      if (dWater < 4.4) {
        const bankBlend = smoothstep(4.4, 1.4, dWater);
        h = h * (1 - bankBlend) + (-0.55) * bankBlend;
        if (dWater < 2.25) {
          tt = 8; // water_river
        } else if (!onRoad && dWater < 3.2) {
          tt = 9; // mossy river bank
        }
      }

      // Subtle dark violet blighted soil rings around all 7 Corrupted Hearth-Stones
      for (const [hx, hz] of hearthCoords) {
        if (Math.hypot(x - hx, z - hz) < 3.4 && tt !== 8) tt = 10;
      }

      // Carve clean stair-ramp bed directly beneath the Crypt Approach staircase (z=34.8..36.8) so grass NEVER buries steps!
      if (x >= 94 && x <= 98 && z >= 35 && z <= 37) {
        const stT = clamp((37 - z) / 2.0, 0, 1);
        h = 8.2 + stT * 1.45;
      }

      height[idx] = Math.round(h * 20) / 20;
      tileType[idx] = tt;
    }
  }

  const getH = (x, z) => {
    const cx = clamp(x, 0, W - 1.001);
    const cz = clamp(z, 0, H - 1.001);
    const x0 = Math.floor(cx);
    const z0 = Math.floor(cz);
    const fx = cx - x0;
    const fz = cz - z0;
    const h00 = height[z0 * W + x0];
    const h10 = height[z0 * W + x0 + 1];
    const h01 = height[(z0 + 1) * W + x0];
    const h11 = height[(z0 + 1) * W + x0 + 1];
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  };

  const instances = [];
  const occupied = [];

  function place(asset, x, z, yawDeg = 0, scale = 1.0, region = 'wild', label = '', yOverride = null, keepClearR = 1.8) {
    const y = yOverride !== null ? yOverride : Math.max(0.05, getH(x, z));
    instances.push({
      asset,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: Math.round(z * 100) / 100,
      yaw: Math.round(((yawDeg * Math.PI) / 180) * 1000) / 1000,
      scale: Math.round(scale * 100) / 100,
      region,
      label,
    });
    if (keepClearR > 0) occupied.push({ x, z, r: keepClearR });
  }

  // ==========================================================================
  // HUB 1: MONTAILLOU VILLAGE & HILLTOP CHATEAU — CONCEPT 1A + 1B CLIFF CRYPT GRATE!
  // 3 Terraced Limestone Retaining Tiers, Carved Stone Stairways, Cliff Crags, Crypt Grate & 14 Unique Ostals!
  // ==========================================================================
  place('terrain_chateau_ruin', 96, 26, 0, 1.38, 'montaillou', 'Château de Montaillou (Ruined Keep)', 13.75, 5.2);
  // Iconic Cliff-Embedded Glowing Crypt Grate tucked into the Château crag directly below the keep (Concept 1B)!
  place('kit_cliff_crypt_grate', 96.0, 32.8, 0, 1.08, 'montaillou', 'Château Cliff Crypt Grate (Dungeon Portal)', 9.8, 2.8);
  place('kit_stone_staircase_wide', 96.0, 36.0, 0, 0.96, 'montaillou', 'Château Crypt Approach Stairs', 8.2, 1.8);
  // Varied Pyrenean Crag Outcrops, Spires, Overhangs & Tors framing the Château summit & crypt grate (ZERO repeated rocks)!
  place('rock_limestone_spire_crag', 90.6, 31.4, 18, 1.08, 'montaillou', 'Château West Limestone Spire', null, 3.0);
  place('rock_overhanging_ledge_shelter', 101.4, 31.4, -24, 1.08, 'montaillou', 'Château East Overhanging Ledge', null, 3.0);
  place('rock_jagged_slate_ridge', 84.4, 32.8, 34, 1.08, 'montaillou', 'Château West Slate Ridge', null, 2.8);
  place('rock_split_cleft_boulder', 107.6, 32.4, -36, 1.08, 'montaillou', 'Château East Split Cleft', null, 2.8);
  place('rock_scree_talus_pile', 92.0, 36.2, 22, 0.98, 'montaillou', 'Crypt Approach West Talus', null, 2.2);
  place('rock_flat_stepping_outcrop', 100.4, 36.2, -24, 0.98, 'montaillou', 'Crypt Approach Bedrock Shelf', null, 2.2);
  place('terrain_cliff_arch', 88, 35.5, 42, 1.08, 'montaillou', 'Château Switchback Rock Arch', null, 3.0);
  place('rock_snow_capped_alpine_tor', 86.2, 26.8, 15, 1.12, 'montaillou', 'Château West Snow Tor', null, 3.0);
  place('terrain_boulder_outcrop', 105.8, 26.8, -25, 1.12, 'montaillou', 'Château East Stratified Crag', null, 3.0);
  // Dense Alpine Pines, Snow-Dusted Spruces, Crag Pines, Crimson Maples, Cypresses & Wildflowers dressing Montaillou (Concept 1A)!
  place('tree_snow_dusted_spruce', 76.8, 34.2, 18, 1.06, 'montaillou', 'Château West Snow Spruce', null, 2.2);
  place('tree_windswept_crag_pine', 81.8, 30.2, 42, 1.04, 'montaillou', 'Château NW Windswept Pine', null, 2.2);
  place('tree_snow_dusted_spruce', 109.8, 30.0, -35, 1.06, 'montaillou', 'Château NE Snow Spruce', null, 2.2);
  place('tree_tall_larch_gold', 114.8, 34.4, -22, 1.06, 'montaillou', 'Château East Golden Larch', null, 2.2);
  place('tree_crimson_maple', 86.2, 38.2, 12, 0.96, 'montaillou', 'Upper Terrace Crimson Maple', null, 2.0);
  place('tree_alpine_cypress', 105.2, 37.8, -18, 0.94, 'montaillou', 'Parish Rectory Cypresses', null, 1.8);
  place('tree_tall_larch_gold', 88.2, 33.4, 30, 0.94, 'montaillou', 'Château Path Golden Larch', null, 1.9);
  place('tree_crimson_maple', 103.6, 33.8, -28, 0.96, 'montaillou', 'Château East Crimson Maple', null, 1.9);
  place('terrain_autumn_birch', 74.6, 40.0, 24, 1.04, 'montaillou', 'West Terrace Golden Birch', null, 2.0);
  place('tree_blossoming_apple_orchard', 116.8, 40.4, -32, 1.02, 'montaillou', 'East Terrace Apple Orchard', null, 2.0);
  place('foliage_lavender_herb_patch', 93.4, 34.6, 12, 0.98, 'montaillou', 'Château Path Lavender', null, 0.8);
  place('foliage_wild_rose_thicket', 98.8, 34.6, -24, 0.96, 'montaillou', 'Crypt Trail Wild Roses', null, 0.8);
  place('foliage_sunlit_meadow_wildflowers', 84.8, 36.6, 40, 1.02, 'montaillou', 'Hillside Alpine Wildflowers', null, 0.8);
  place('foliage_berry_hawthorn_bush', 107.4, 36.8, -42, 0.96, 'montaillou', 'Rectory Hawthorn Bush', null, 0.9);
  place('foliage_lavender_herb_patch', 85.4, 46.8, 25, 0.95, 'montaillou', 'Herbalist Lavender Bed', null, 0.8);
  place('foliage_wild_rose_thicket', 106.2, 43.2, -30, 0.94, 'montaillou', 'Rectory Wall Wild Roses', null, 0.8);
  place('foliage_sunlit_meadow_wildflowers', 77.6, 51.0, 18, 1.0, 'montaillou', 'West Pasture Wildflowers', null, 0.8);
  place('foliage_sunlit_meadow_wildflowers', 114.2, 48.2, -22, 1.0, 'montaillou', 'East Meadow Wildflowers', null, 0.8);
  place('prop_stone_milestone_cairn', 93.6, 37.8, 12, 0.95, 'montaillou', 'Château Trail Cairn', null, 1.0);

  // Upper Terrace Limestone Retaining Wall & Wide Central Stone Staircase linking Main Plaza (6.6) -> Upper Terrace (8.2) FLUSH!
  place('kit_stone_staircase_wide', 96.0, 44.4, 0, 0.96, 'montaillou', 'Upper Terrace Stone Staircase', 6.6, 1.8);
  place('kit_retaining_wall_straight', 91.6, 44.5, 0, 0.98, 'montaillou', 'West Upper Retaining Wall', 6.6, 1.6);
  place('kit_retaining_wall_straight', 87.6, 44.5, 0, 0.98, 'montaillou', 'Maury Terrace Retaining Wall', 6.6, 1.6);
  place('kit_retaining_wall_straight', 100.4, 44.5, 0, 0.98, 'montaillou', 'East Upper Retaining Wall', 6.6, 1.6);
  place('kit_retaining_wall_straight', 104.4, 44.5, 0, 0.98, 'montaillou', 'Rectory Terrace Retaining Wall', 6.6, 1.6);
  // Curved Dry-Stone Sheepfold Enclosures framing the East & West Pastures (Concept 1A)!
  place('kit_retaining_wall_curved', 118.2, 50.0, -90, 0.96, 'montaillou', 'East Sheepfold Stone Wall', null, 1.8);
  place('kit_retaining_wall_curved', 73.6, 48.8, 90, 0.96, 'montaillou', 'West Pasture Stone Wall', null, 1.8);

  // Village Square Centerpiece & Lived-In Medieval Street Furniture (wide unobstructed stair promenade; well tucked east per pink arrow!)
  place('terrain_stone_well', 101.4, 49.6, 15, 1.08, 'montaillou', 'Montaillou Village Well', null, 2.0);
  place('terrain_market_stall', 91.2, 48.2, 28, 0.96, 'montaillou', 'Village Wool & Cheese Stall', null, 1.8);
  place('terrain_road_signpost', 93.2, 56.2, 15, 1.0, 'montaillou', 'Montaillou South Signpost', null, 1.2);
  place('terrain_stone_shrine_wayside', 98.8, 56.2, -15, 1.0, 'montaillou', 'Montaillou Mountain Shrine', null, 1.2);

  // Cozy Montaillou Village Life — benches, streetlamps, planters, bakery patio, laundry gardens, woodsheds & barnyards!
  place('prop_street_lantern_bench', 99.6, 46.4, 0, 0.95, 'montaillou', 'Village Well Bench & Lamp', null, 1.4);
  place('prop_flowerbed_shrub_planter', 100.2, 53.2, -15, 0.95, 'montaillou', 'Rosemary Plaza Planter', null, 1.3);
  place('prop_flowerbed_shrub_planter', 91.8, 53.2, 22, 0.95, 'montaillou', 'Lavender Courtyard Planter', null, 1.3);
  place('prop_tavern_tables_patio', 106.0, 47.6, -52, 0.95, 'montaillou', 'Baker\'s Bread & Ale Table', null, 1.8);
  place('prop_crates_barrels_cluster', 88.2, 47.2, 35, 0.95, 'montaillou', 'Market Casks & Grain Sacks', null, 1.5);
  place('prop_medieval_cart_ox', 104.6, 52.0, -110, 0.96, 'montaillou', 'Village Harvest Handcart', null, 1.8);
  place('prop_laundry_garden_patch', 85.4, 51.8, 72, 0.92, 'montaillou', 'Planissoles Kitchen Garden & Laundry', null, 1.8);
  place('prop_laundry_garden_patch', 112.8, 43.8, -32, 0.92, 'montaillou', 'Weaver\'s Dye-Yard Clothesline', null, 1.8);
  place('prop_woodpile_shed', 78.6, 53.0, 52, 0.95, 'montaillou', 'Woodcutter\'s Log Shed', null, 1.6);
  place('prop_woodpile_shed', 112.8, 55.2, -55, 0.92, 'montaillou', 'East Lane Firewood Shed', null, 1.6);
  place('prop_livestock_chickens_pigs', 77.6, 48.2, 40, 0.95, 'montaillou', 'West Yard Pig & Hens', null, 1.6);
  place('prop_timber_fence_pen', 73.5, 42.4, 25, 0.96, 'montaillou', 'West Sheepfold Fence', null, 1.6);
  place('prop_timber_fence_pen', 118.2, 46.2, -68, 0.96, 'montaillou', 'East Pasture Fence', null, 1.6);
  place('prop_wildflower_bush_cluster', 90.2, 57.2, 15, 0.95, 'montaillou', '', null, 1.2);
  place('prop_wildflower_bush_cluster', 100.8, 56.6, -30, 0.95, 'montaillou', '', null, 1.2);
  place('prop_wildflower_bush_cluster', 99.2, 38.6, 45, 0.92, 'montaillou', '', null, 1.2);

  // Upper Hillside Terrace Ostals (z ~ 40.0..40.8 on the 8.2 upper terrace, leaving generous open promenade!)
  place('terrain_cottage', 83, 40.6, 18, 1.14, 'montaillou', 'Clergue Family Ostal', 8.2, 3.0);
  place('bldg_maury_shepherd_ostal', 90, 40.2, 8, 1.10, 'montaillou', 'Maury Shepherd Ostal', 8.2, 3.0);
  place('bldg_parish_rectory', 102, 40.0, -10, 1.18, 'montaillou', 'Parish Rectory & Chapel House', 8.2, 3.0);
  place('bldg_upper_weaver_ostal', 109, 40.8, -22, 1.10, 'montaillou', 'Upper Weaver\'s Ostal', 8.2, 3.0);

  // Main Plaza & Terraced Side Lanes
  place('bldg_herbalist_ostal', 81, 48.5, 78, 1.12, 'montaillou', 'Planissoles Herbalist Ostal', null, 3.0);
  place('bldg_woodcutter_cottage', 82, 54.5, 62, 1.08, 'montaillou', 'West Lane Woodcutter Cottage', null, 3.0);
  place('bldg_southwest_ostal', 88, 54.8, 160, 1.08, 'montaillou', 'South-West Ostal', null, 3.0);
  place('bldg_village_bakery', 110, 48.5, -80, 1.14, 'montaillou', 'Village Baker\'s Ostal', null, 3.0);
  place('bldg_east_lane_ostal', 109, 54.5, -62, 1.08, 'montaillou', 'East Lane Ostal', null, 3.0);
  place('bldg_southeast_ostal', 103.5, 54.8, -160, 1.08, 'montaillou', 'South-East Ostal', null, 3.0);
  place('bldg_west_pasture_ostal', 75.5, 45.0, 45, 1.06, 'montaillou', 'West Pasture Ostal', null, 2.8);
  place('bldg_east_pasture_ostal', 116.5, 45.5, -45, 1.06, 'montaillou', 'East Pasture Ostal', null, 2.8);
  place('terrain_hay_cart', 114.5, 52.0, -35, 1.04, 'montaillou', 'Village Hay-Wain & Scarecrow', null, 2.2);
  place('terrain_camp_tent', 74.5, 52.8, 40, 1.02, 'montaillou', 'Traveler\'s Mountain Camp', null, 2.2);
  place('prop_campfire_traveler', 77.4, 56.2, 20, 0.94, 'montaillou', 'Shepherd\'s Road Campfire', null, 1.6);
  place('terrain_autumn_birch', 78.6, 41.2, 20, 1.12, 'montaillou', 'Village Autumn Birches', null, 2.2);
  place('terrain_autumn_birch', 113.8, 41.6, -30, 1.12, 'montaillou', 'East Slope Birches', null, 2.2);
  place('tree_blossoming_apple_orchard', 99.6, 41.4, 15, 0.94, 'montaillou', 'Chapel Orchard Apple Tree', null, 1.8);
  place('tree_crimson_maple', 85.4, 58.6, 28, 1.04, 'montaillou', 'South Road Crimson Maple', null, 2.0);
  place('tree_beech_canopy', 106.4, 58.8, -32, 1.02, 'montaillou', 'South Road Pyrenean Beech', null, 2.0);
  place('foliage_lavender_herb_patch', 91.0, 56.8, 14, 0.98, 'montaillou', 'Village Gate Lavender', null, 0.8);
  place('foliage_wild_rose_thicket', 101.6, 56.2, -18, 0.96, 'montaillou', 'Village Gate Wild Roses', null, 0.8);
  place('terrain_pine_cluster', 80.5, 36.4, 25, 0.95, 'montaillou', 'West Hill Pines', null, 2.2);
  place('terrain_pine_cluster', 111.5, 36.8, -40, 0.95, 'montaillou', 'East Hill Pines', null, 2.2);
  place('tree_young_birch_sapling_grove', 73.2, 57.4, 18, 1.04, 'montaillou', 'SW Village Birch Saplings', null, 2.0);
  place('tree_tall_larch_gold', 118.4, 56.2, -26, 1.04, 'montaillou', 'SE Village Golden Larch', null, 2.2);

  // Starting Party, Villagers & Grazing Pyrenean Sheep Flocks!
  place('fantasy_knight', 94.8, 51.4, 15, 1.0, 'montaillou', 'Ser Alaric (Party)', null, 0.9);
  place('fantasy_mage', 96.8, 51.6, -15, 1.0, 'montaillou', 'Mireille of Toulouse (Party)', null, 0.9);
  place('fantasy_ranger', 95.8, 52.8, 5, 1.0, 'montaillou', 'Benoit the Crag-Walker (Party)', null, 0.9);
  place('fantasy_cleric', 100.2, 48.2, -55, 1.0, 'montaillou', 'Brother Tomas (Recruit)', null, 0.9);
  place('fantasy_rogue', 90.4, 51.2, 48, 1.0, 'montaillou', 'Corinne Ash-Step (Recruit)', null, 0.9);
  place('npc_village_priest', 102.0, 42.9, -20, 1.0, 'montaillou', 'Father Bernard Clergue', 8.2, 0.9);
  place('npc_villager_man', 93.4, 46.2, 35, 1.0, 'montaillou', 'Pierre Maury (Shepherd)', null, 0.9);
  place('npc_villager_woman', 85.2, 49.4, 65, 1.0, 'montaillou', 'Beatrice de Planissoles', null, 0.9);
  place('npc_villager_woman', 106.5, 49.8, -60, 1.0, 'montaillou', 'Village Baker', null, 0.9);
  place('npc_villager_man', 89.2, 50.8, 40, 1.0, 'montaillou', 'Montaillou Woodcutter', null, 0.9);
  place('npc_sheep_flock', 116.2, 50.2, -45, 1.05, 'montaillou', 'East Meadow Sheep Flock', null, 1.4);
  place('npc_sheep_flock', 75.8, 49.4, 40, 1.0, 'montaillou', 'West Pasture Sheep Flock', null, 1.4);

  // ==========================================================================
  // ROADSIDE HAMLET: SWITCHBACK SHEPHERD HAMLET — CONCEPT 2A (S-CURVE TOLL GATEHOUSE!)
  // ==========================================================================
  // Road-Spanning Red-Tiled Stone Toll Gatehouse Arch with Striped Drop-Bar straddling King's Road!
  place('kit_toll_gatehouse_arch', 94.8, 66.8, -14, 1.02, 'hamlet_switchback', 'King\'s Road Toll Gatehouse & Drop-Bar', null, 2.8);
  // Sweeping Dry-Stone Retaining Walls & Alpine Cliff Faces bracing the S-curve switchback road!
  place('kit_retaining_wall_curved', 89.2, 70.6, 10, 0.98, 'hamlet_switchback', 'Switchback Outer Retaining Curve', null, 1.8);
  place('kit_retaining_wall_straight', 88.2, 63.6, 22, 0.95, 'hamlet_switchback', 'Upper Switchback Stone Wall', null, 1.6);
  place('kit_retaining_wall_straight', 99.8, 65.2, -18, 0.95, 'hamlet_switchback', 'East Tollhouse Retaining Wall', null, 1.6);
  place('rock_overhanging_ledge_shelter', 82.8, 63.2, 28, 1.04, 'hamlet_switchback', 'Switchback Limestone Overhang', null, 2.6);
  place('bldg_switchback_ostal', 88.5, 67.5, 35, 0.92, 'hamlet_switchback', 'Switchback Shepherd Ostal', null, 3.0);
  place('bldg_tollkeeper_cottage', 101.8, 70.2, -40, 0.90, 'hamlet_switchback', 'Toll-Keeper\'s Cottage', null, 3.0);
  place('terrain_stone_shrine_wayside', 98.4, 74.6, -20, 0.98, 'hamlet_switchback', 'Switchback Lantern Shrine', null, 1.4);
  place('terrain_merchant_wagon', 96.4, 72.0, -18, 0.96, 'hamlet_switchback', 'Caravan Supply Cart', null, 2.2);
  place('prop_campfire_traveler', 91.8, 72.2, 25, 0.94, 'hamlet_switchback', 'Caravan Rest Campfire', null, 1.6);
  place('prop_woodpile_shed', 85.2, 65.5, 40, 0.92, 'hamlet_switchback', 'Shepherd\'s Firewood Shed', null, 1.5);
  place('prop_crates_barrels_cluster', 99.6, 72.2, -30, 0.92, 'hamlet_switchback', 'Toll-House Trade Barrels', null, 1.4);
  place('prop_stone_milestone_cairn', 97.6, 63.4, -15, 0.96, 'hamlet_switchback', 'King\'s Road Milestone', null, 1.1);
  place('prop_timber_fence_pen', 84.8, 73.2, 15, 0.95, 'hamlet_switchback', 'Switchback Pasture Rail', null, 1.5);
  place('prop_stone_wall_hedge', 104.8, 67.8, -38, 0.94, 'hamlet_switchback', 'Tollhouse Garden Hedge Wall', null, 1.6);
  place('rock_split_cleft_boulder', 104.4, 62.6, -24, 1.04, 'hamlet_switchback', 'East Switchback Split Boulder', null, 2.6);
  place('tree_crimson_maple', 85.4, 61.2, 22, 1.02, 'hamlet_switchback', 'Switchback Crimson Maple', null, 2.0);
  place('tree_tall_larch_gold', 103.6, 74.6, -34, 1.04, 'hamlet_switchback', 'Switchback Golden Larch', null, 2.0);
  place('tree_beech_canopy', 81.6, 68.4, 30, 1.02, 'hamlet_switchback', 'Switchback West Beech', null, 2.2);
  place('terrain_pine_cluster', 106.8, 71.4, -22, 1.05, 'hamlet_switchback', 'Switchback East Gorge Pines', null, 2.2);
  place('foliage_berry_hawthorn_bush', 92.2, 64.2, 15, 0.96, 'hamlet_switchback', 'Tollhouse Hawthorn Bush', null, 0.8);
  place('foliage_wild_rose_thicket', 101.2, 66.4, -25, 0.96, 'hamlet_switchback', 'Tollhouse Wild Roses', null, 0.8);
  place('foliage_sunlit_meadow_wildflowers', 87.2, 74.0, 22, 1.0, 'hamlet_switchback', 'Switchback Meadow Wildflowers', null, 0.8);
  place('npc_merchant_peddler', 94.2, 71.0, 25, 1.0, 'hamlet_switchback', 'Traveling Mountain Peddler', null, 0.9);
  place('npc_sheep_flock', 84.5, 70.0, 50, 1.0, 'hamlet_switchback', 'Hillside Grazing Ewes', null, 1.4);

  // ==========================================================================
  // REGION 1: HIGH SHEPHERD PASSES — HEARTH-STONE #1 (CONCEPT 3A + 3B RING!)
  // ==========================================================================
  place('terrain_hearth_stone', 28, 30, 25, 1.15, 'shepherd_passes', 'Hearth-Stone #1 (Shepherd Pass)', null, 2.4);
  place('kit_standing_stone_ring', 28, 30, 15, 1.04, 'shepherd_passes', 'Ancient Alpine Barrow Stone Circle', null, 2.8);
  // Sculpted Limestone Wolf/Bear Den Cave & Natural Amphitheater Crags (Concept 3A)!
  place('kit_limestone_cave_den', 21.8, 26.2, 32, 1.12, 'shepherd_passes', 'Dire Wolf & Cave Bear Limestone Den', null, 3.4);
  place('rock_snow_capped_alpine_tor', 29.5, 22.8, 0, 1.22, 'shepherd_passes', 'North Amphitheater Snow Tor', null, 3.2);
  place('rock_limestone_spire_crag', 38.5, 24.0, -25, 1.14, 'shepherd_passes', 'High Pass Limestone Spire', null, 3.0);
  place('rock_overhanging_ledge_shelter', 17.5, 34.5, 65, 1.14, 'shepherd_passes', 'West Amphitheater Overhang', null, 3.0);
  place('rock_jagged_slate_ridge', 22.4, 38.4, 48, 1.10, 'shepherd_passes', 'South-West Pass Slate Ridge', null, 2.8);
  place('rock_split_cleft_boulder', 44.2, 26.8, -32, 1.08, 'shepherd_passes', 'East Ridge Split Cleft Boulder', null, 2.8);
  place('rock_scree_talus_pile', 33.8, 27.6, 15, 0.96, 'shepherd_passes', 'Alpine Talus Scree Pile', null, 1.8);
  place('tree_snow_dusted_spruce', 25.0, 23.4, 18, 1.02, 'shepherd_passes', 'North Rim Snow Spruce', null, 2.1);
  place('tree_snow_dusted_spruce', 34.6, 24.6, -24, 1.02, 'shepherd_passes', 'High Pass Snow Spruce', null, 2.1);
  place('tree_windswept_crag_pine', 41.6, 30.2, -15, 1.0, 'shepherd_passes', 'Bothy Windswept Crag Pine', null, 2.1);
  place('tree_tall_larch_gold', 18.8, 39.2, 40, 1.02, 'shepherd_passes', 'SW Amphitheater Golden Larch', null, 2.1);
  place('tree_blighted_deadwood', 25.6, 28.0, 32, 0.96, 'shepherd_passes', 'Hearth-Blighted Alpine Snag', null, 1.8);
  place('tree_young_birch_sapling_grove', 40.4, 35.8, -18, 0.96, 'shepherd_passes', 'Shepherd Hollow Birch Saplings', null, 1.9);
  place('foliage_sunlit_meadow_wildflowers', 33.4, 31.6, 12, 1.02, 'shepherd_passes', 'Alpine Meadow Wildflowers', null, 0.8);
  place('foliage_woodland_fern_moss_cluster', 26.4, 36.2, -32, 1.0, 'shepherd_passes', 'Pass Bracken & Chanterelles', null, 0.8);
  place('foliage_berry_hawthorn_bush', 41.8, 39.4, 24, 0.96, 'shepherd_passes', 'Sheepfold Hawthorn Bush', null, 0.8);
  // Curved Dry-Stone Sheepfold enclosing the Shepherd Bothy & Campfire (Concept 3A)!
  place('kit_retaining_wall_curved', 43.2, 36.2, 95, 1.02, 'shepherd_passes', 'Alpine Sheepfold West Stone Wall', null, 1.8);
  place('kit_retaining_wall_curved', 49.6, 39.2, -15, 1.02, 'shepherd_passes', 'Alpine Sheepfold South Stone Wall', null, 1.8);
  place('terrain_cliff_arch', 33.5, 38.5, 12, 1.18, 'shepherd_passes', 'High Pass Natural Limestone Arch', null, 3.4);
  place('terrain_cliff_arch', 56, 39, 18, 1.15, 'shepherd_passes', 'East Trail Limestone Arch', null, 3.4);
  place('bldg_abandoned_shepherd_hut', 46.5, 37.8, -20, 0.92, 'shepherd_passes', 'Abandoned Shepherd Hut', null, 3.0);
  place('bldg_cheesemaker_bothy', 48, 32, -45, 0.88, 'shepherd_passes', 'Summer Cheese-Maker\'s Bothy', null, 3.0);
  place('terrain_camp_tent', 37.4, 41.2, 115, 1.0, 'shepherd_passes', 'Shepherd\'s Alpine Campfire', null, 2.4);
  place('prop_campfire_traveler', 40.2, 42.0, 45, 0.95, 'shepherd_passes', 'Alpine Trail Campfire', null, 1.6);
  place('prop_stone_milestone_cairn', 51.5, 40.5, 20, 0.98, 'shepherd_passes', 'High Pass Cairn Marker', null, 1.1);
  place('prop_fallen_log_stump', 30.5, 34.8, 30, 0.96, 'shepherd_passes', 'Fallen Mountain Pine', null, 1.4);
  place('terrain_loot_chest', 24.2, 28.8, 35, 1.0, 'shepherd_passes', 'Shepherd\'s Hidden Cache', null, 1.2);
  place('npc_villager_man', 39.5, 38.2, 130, 1.0, 'shepherd_passes', 'Stranded Alpine Shepherd', null, 0.9);
  place('npc_sheep_flock', 44.2, 40.4, -25, 1.05, 'shepherd_passes', 'Surviving Alpine Flock', null, 1.4);
  place('enemy_dire_wolf', 25.5, 32.8, 35, 1.06, 'shepherd_passes', 'Alpha Pyrenean Dire Wolf', null, 1.0);
  place('enemy_dire_wolf', 31.2, 32.0, -20, 0.98, 'shepherd_passes', 'Pack Dire Wolf', null, 1.0);
  place('enemy_dire_wolf', 32.2, 28.5, -55, 0.95, 'shepherd_passes', 'Stalking Dire Wolf', null, 1.0);
  place('enemy_mountain_bear', 22.8, 31.5, 55, 1.08, 'shepherd_passes', 'Corrupted Cave Bear (Miniboss)', null, 1.4);

  // ==========================================================================
  // REGION 2: WHISPERING PINE CROSSROADS — HEARTH-STONE #2 (CONCEPT 4A + 4B!)
  // ==========================================================================
  place('terrain_road_signpost', 95.8, 88.2, -25, 1.08, 'pine_crossroads', 'Valfoix-Abbey Crossroads Signpost', null, 1.5);
  // Iconic Ruined Gothic Watch-Chapel on a Tiered Rocky Knoll with Stone Steps (Concept 4B)!
  place('kit_watch_chapel_knoll', 87.2, 81.4, 24, 1.08, 'pine_crossroads', 'Ruined Gothic Watch-Chapel Knoll', null, 4.2);
  // Hearth-Stone #2 encircled by Ancient Standing-Stone Ring (Concept 4B)!
  place('terrain_hearth_stone', 87.0, 94.0, 10, 1.12, 'pine_crossroads', 'Hearth-Stone #2 (Pine Crossroads)', null, 2.4);
  place('kit_standing_stone_ring', 87.0, 94.0, 18, 1.02, 'pine_crossroads', 'Crossroads Ritual Stone Circle', null, 2.8);
  place('terrain_merchant_wagon', 92.8, 93.8, -22, 1.08, 'pine_crossroads', 'Overturned Wine Wagon (Cover)', null, 2.8);
  // Sharpened Timber Log Palisade Brigand Camp Enclosure (Concept 4B)!
  place('kit_palisade_corner', 101.4, 82.8, 0, 1.0, 'pine_crossroads', 'Brigand Camp NW Palisade', null, 1.8);
  place('kit_palisade_wall_gate', 104.2, 87.2, -16, 1.0, 'pine_crossroads', 'Brigand Camp South Palisade Gate', null, 1.8);
  place('kit_palisade_corner', 107.8, 84.8, -90, 1.0, 'pine_crossroads', 'Brigand Camp East Palisade', null, 1.8);
  place('kit_spike_barricade', 100.4, 89.2, -26, 0.98, 'pine_crossroads', 'Brigand Roadblock Spikes', null, 1.5);
  place('tree_crimson_maple', 82.0, 82.6, 22, 1.06, 'pine_crossroads', 'Chapel Knoll Crimson Maple', null, 2.0);
  place('tree_beech_canopy', 93.2, 80.2, -28, 1.04, 'pine_crossroads', 'North Crossroads Pyrenean Beech', null, 2.0);
  place('tree_tall_larch_gold', 103.2, 95.4, 35, 1.06, 'pine_crossroads', 'South-East Golden Larch', null, 2.0);
  place('tree_blighted_deadwood', 82.4, 96.6, -15, 1.02, 'pine_crossroads', 'Hearth-Ring Blighted Snag', null, 1.9);
  place('tree_ancient_gnarled_oak', 78.2, 91.8, 28, 1.04, 'pine_crossroads', 'West Trail Ancient Oak', null, 2.3);
  place('tree_young_birch_sapling_grove', 110.4, 89.4, -38, 1.06, 'pine_crossroads', 'East Palisade Birch Saplings', null, 2.0);
  place('terrain_pine_cluster', 101.0, 77.8, 14, 1.06, 'pine_crossroads', 'North Brigand Ridge Pines', null, 2.2);
  place('foliage_woodland_fern_moss_cluster', 94.2, 91.2, 18, 1.02, 'pine_crossroads', 'Crossroads Ferns & Mushrooms', null, 0.8);
  place('foliage_berry_hawthorn_bush', 89.6, 89.8, -22, 0.96, 'pine_crossroads', 'Roadside Hawthorn Bush', null, 0.8);
  place('foliage_wild_rose_thicket', 84.4, 84.4, 34, 0.98, 'pine_crossroads', 'Watch-Chapel Wild Roses', null, 0.8);
  place('foliage_sunlit_meadow_wildflowers', 98.4, 95.8, -16, 1.02, 'pine_crossroads', 'Crossroads Wildflower Glade', null, 0.8);
  place('terrain_camp_tent', 105.0, 82.6, -40, 1.0, 'pine_crossroads', 'Brigand Forest Camp', null, 2.5);
  place('prop_campfire_traveler', 103.6, 85.2, -15, 0.95, 'pine_crossroads', 'Brigand Campfire Stew', null, 1.6);
  place('prop_crates_barrels_cluster', 107.4, 86.8, -55, 0.95, 'pine_crossroads', 'Plundered Wine Casks', null, 1.4);
  place('prop_stone_milestone_cairn', 93.4, 85.2, 12, 0.98, 'pine_crossroads', 'Crossroads League Stone', null, 1.1);
  place('prop_fallen_log_stump', 83.2, 89.2, 42, 0.98, 'pine_crossroads', 'Mossy Fallen Timber', null, 1.4);
  place('prop_woodpile_shed', 132.4, 86.8, -35, 0.94, 'pine_crossroads', 'Forester\'s Woodshed', null, 1.5);
  place('terrain_stone_shrine_wayside', 100.8, 92.2, -35, 1.0, 'pine_crossroads', 'Roadside Vigil Shrine', null, 1.4);
  place('terrain_loot_chest', 106.2, 83.4, -45, 1.0, 'pine_crossroads', 'Stolen Tavern Strongbox', null, 1.2);
  place('enemy_brigand', 91.2, 86.2, 20, 1.0, 'pine_crossroads', 'Captain Reynaud (Brigand)', null, 1.0);
  place('enemy_brigand_archer', 98.5, 92.5, -35, 1.0, 'pine_crossroads', 'Brigand Crossbowman', null, 1.0);
  place('enemy_brigand_archer', 88.2, 84.6, 35, 1.0, 'pine_crossroads', 'Chapel Sniper Crossbowman', null, 1.0);
  place('enemy_coven_witch', 86.2, 96.8, 15, 1.02, 'pine_crossroads', 'Mother Sybille (Coven Witch)', null, 1.0);
  place('enemy_wild_boar', 79.5, 86.0, 65, 1.02, 'pine_crossroads', 'Pyrenean Great Boar', null, 1.1);
  // Woodcutter's Clearing along the East Abbey Road
  place('terrain_camp_tent', 124, 86, 25, 1.0, 'pine_crossroads', 'Woodcutter\'s Autumn Camp', null, 2.5);
  place('bldg_forester_cabin', 129, 85, -18, 0.90, 'pine_crossroads', 'Forester\'s Cabin', null, 3.0);
  place('npc_villager_man', 126.2, 87.8, 35, 1.0, 'pine_crossroads', 'Forest Woodcutter', null, 0.9);

  // ==========================================================================
  // REGION 3: GOLDEN WHEAT FARMS & MILLERS' VALLEY — HEARTH-STONE #3 (CONCEPT 6A + 6B!)
  // ==========================================================================
  // Watermill + Upstream Stone Waterfall Weir & Mill-Race Sluice + Arched Bridge + Jetty & Rowboat!
  place('terrain_watermill', 35.6, 148.4, 0, 1.12, 'wheat_farms', 'L\'Hers Countryside Watermill', null, 3.4);
  place('kit_mill_waterfall_weir', 37.8, 146.2, 0, 1.0, 'wheat_farms', 'Watermill Stone Weir & Sluice', 0.08, 2.6);
  place('terrain_stone_bridge', 38.0, 141.6, 0, 1.12, 'wheat_farms', 'Millstream Stone Footbridge', 0.55, 3.0);
  place('terrain_river_rowboat', 39.2, 151.6, 75, 1.05, 'wheat_farms', 'Millstream Fishing Rowboat', 0.08, 2.4);
  // 22 Lush 3D Volumetric Golden Wheat Field Parcels blanketing the entire farm valley (Concept 6A)!
  place('kit_wheat_field_patch', 29.2, 147.8, 0, 1.04, 'wheat_farms', 'West Mill Golden Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 29.2, 152.6, 90, 1.04, 'wheat_farms', 'West Valley Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 24.4, 143.2, 180, 1.04, 'wheat_farms', 'North-West Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 30.2, 138.0, 0, 1.02, 'wheat_farms', 'Brookside Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 50.6, 160.4, 0, 1.04, 'wheat_farms', 'South Barn Golden Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 55.2, 160.4, 90, 1.04, 'wheat_farms', 'East Harvest Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 57.2, 151.2, -90, 1.02, 'wheat_farms', 'Roadside Golden Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 44.5, 134.2, 0, 1.02, 'wheat_farms', 'North Miller Wheat Parcel', null, 2.2);
  // Expanded 3D Golden Wheat Blanket covering all remaining painted valley fields!
  place('kit_wheat_field_patch', 24.4, 153.2, 0, 1.04, 'wheat_farms', 'West Mill Lower Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 19.6, 146.8, 90, 1.04, 'wheat_farms', 'Far-West Golden Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 19.6, 141.8, 180, 1.02, 'wheat_farms', 'West Farmhouse South Wheat', null, 2.2);
  place('kit_wheat_field_patch', 27.6, 133.2, 90, 1.02, 'wheat_farms', 'North-West Valley Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 40.4, 134.2, 180, 1.02, 'wheat_farms', 'North Brook Golden Wheat', null, 2.2);
  place('kit_wheat_field_patch', 49.4, 132.4, 90, 1.02, 'wheat_farms', 'North-East Miller Wheat', null, 2.2);
  place('kit_wheat_field_patch', 55.2, 133.4, 0, 1.02, 'wheat_farms', 'Upper Tenant Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 35.6, 158.8, 0, 1.04, 'wheat_farms', 'Millstream South Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 35.6, 163.8, 180, 1.04, 'wheat_farms', 'Lower Valley Golden Wheat', null, 2.2);
  place('kit_wheat_field_patch', 52.8, 165.6, -90, 1.04, 'wheat_farms', 'South Valley Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 58.6, 156.2, 0, 1.04, 'wheat_farms', 'East Meadow Wheat Parcel', null, 2.2);
  place('kit_wheat_field_patch', 61.2, 144.2, 90, 1.02, 'wheat_farms', 'Valfoix Road North Wheat', null, 2.2);
  place('kit_wheat_field_patch', 30.4, 162.8, 90, 1.02, 'wheat_farms', 'Blight-Edge Golden Wheat', null, 2.2);
  place('kit_wheat_field_patch', 20.2, 152.2, 0, 1.02, 'wheat_farms', 'South-West Mill Golden Wheat', null, 2.2);
  place('prop_timber_fence_pen', 26.8, 145.6, 85, 0.96, 'wheat_farms', 'West Field Boundary Fence', null, 1.5);
  place('prop_timber_fence_pen', 54.4, 156.0, -12, 0.96, 'wheat_farms', 'East Harvest Fence Line', null, 1.5);
  place('prop_haystack_pitchfork', 34.4, 154.6, 24, 0.98, 'wheat_farms', 'South Millstream Haystack', null, 1.8);
  // 3D Twisted Violet Briar Blight Patches radiating around Hearth-Stone #3 (Concept 6B)!
  place('kit_blight_briar_patch', 22.0, 162.0, 15, 1.15, 'wheat_farms', 'Blighted Wheat Briar Core', null, 2.2);
  place('kit_blight_briar_patch', 25.8, 159.4, -45, 0.96, 'wheat_farms', 'Spreading Briar Blight', null, 2.0);
  place('kit_blight_briar_patch', 18.6, 160.2, 72, 0.96, 'wheat_farms', 'Withered Field Briars', null, 2.0);
  // Lived-in Millers' Hamlet (4 farm cottages + hay wains + scarecrows + wheat parcels!)
  place('bldg_miller_farmhouse', 47.0, 139.0, -25, 1.0, 'wheat_farms', 'Miller\'s Farmhouse', null, 3.2);
  place('bldg_tenant_farm_ostal', 54.5, 140.2, -55, 0.95, 'wheat_farms', 'Tenant Farm Ostal', null, 3.2);
  place('bldg_grain_barn', 45.5, 154.0, 22, 0.94, 'wheat_farms', 'Grain Barn Cottage', null, 3.2);
  place('bldg_west_field_farmhouse', 22.8, 135.2, 35, 0.92, 'wheat_farms', 'West Field Farmhouse', null, 3.2);
  place('terrain_stone_well', 48.2, 147.2, 10, 0.96, 'wheat_farms', 'Farmstead Well', null, 1.8);
  place('terrain_hay_cart', 44.0, 148.8, 30, 1.05, 'wheat_farms', 'Harvest Hay-Wain & Scarecrow', null, 2.2);
  place('terrain_hay_cart', 24.0, 148.8, -40, 1.02, 'wheat_farms', 'West Wheat Scarecrow & Cart', null, 2.2);
  // Rich Lived-In Golden Wheat Farmstead Life!
  place('prop_haystack_pitchfork', 50.8, 154.2, -20, 1.02, 'wheat_farms', 'Golden Barn Haystack', null, 1.9);
  place('prop_haystack_pitchfork', 29.8, 142.2, 35, 0.96, 'wheat_farms', 'West Field Haystack', null, 1.9);
  place('prop_haystack_pitchfork', 57.5, 146.5, -50, 0.98, 'wheat_farms', 'East Harvest Haystack', null, 1.9);
  place('prop_livestock_chickens_pigs', 51.8, 149.2, -40, 0.96, 'wheat_farms', 'Miller\'s Barnyard Pig & Hens', null, 1.6);
  place('prop_medieval_cart_ox', 43.2, 141.6, 55, 0.96, 'wheat_farms', 'Miller\'s Flour & Pumpkin Cart', null, 1.6);
  place('prop_woodpile_shed', 49.8, 136.2, -18, 0.95, 'wheat_farms', 'Farmstead Woodshed', null, 1.6);
  place('prop_laundry_garden_patch', 57.8, 141.8, -65, 0.94, 'wheat_farms', 'Tenant Vegetable Garden', null, 1.8);
  place('prop_timber_fence_pen', 52.8, 136.2, 10, 0.96, 'wheat_farms', 'Sheep Pasture Fence', null, 1.6);
  place('prop_timber_fence_pen', 48.4, 156.8, 15, 0.96, 'wheat_farms', 'Barn Yard Split-Rail Fence', null, 1.6);
  place('prop_stone_wall_hedge', 43.5, 137.2, -15, 0.95, 'wheat_farms', 'Miller\'s Garden Wall', null, 1.8);
  place('prop_crates_barrels_cluster', 33.2, 146.0, 20, 0.94, 'wheat_farms', 'Millstone Flour Sacks & Casks', null, 1.4);
  place('prop_wooden_dock_pier', 37.2, 152.2, 85, 0.95, 'wheat_farms', 'Millstream Timber Jetty', 0.08, 1.6);
  place('terrain_hearth_stone', 22.0, 162.0, 40, 1.12, 'wheat_farms', 'Hearth-Stone #3 (Blighted Field)', null, 2.4);
  place('terrain_oak_wheat', 19, 134, 15, 1.1, 'wheat_farms', 'Golden Wheat Meadow', null, 2.5);
  place('tree_ancient_gnarled_oak', 29, 157.5, -35, 1.04, 'wheat_farms', 'Veteran Valley Landmark Oak', null, 2.5);
  place('tree_blossoming_apple_orchard', 51.6, 139.2, 22, 1.02, 'wheat_farms', 'Miller\'s Orchard Apple Tree', null, 2.0);
  place('tree_blossoming_apple_orchard', 48.2, 151.6, -45, 0.98, 'wheat_farms', 'Barn Yard Orchard Apple Tree', null, 2.0);
  place('tree_beech_canopy', 56, 163, 65, 1.04, 'wheat_farms', 'South Meadow Beech', null, 2.5);
  place('tree_blighted_deadwood', 19.4, 164.4, 40, 1.0, 'wheat_farms', 'Blighted Field Deadwood Snag', null, 1.9);
  place('terrain_oak_wheat', 16, 150, 25, 1.08, 'wheat_farms', 'West Hedgerow Oak', null, 2.5);
  place('tree_crimson_maple', 59.5, 152, -20, 1.04, 'wheat_farms', 'Valfoix Road Crimson Maple', null, 2.4);
  place('foliage_river_reeds_lilies', 35.0, 144.6, 20, 1.04, 'wheat_farms', 'Millstream Upper Reeds', 0.04, 0.8);
  place('foliage_river_reeds_lilies', 39.8, 149.4, -45, 1.06, 'wheat_farms', 'Watermill Bank Cattails', 0.04, 0.8);
  place('foliage_river_reeds_lilies', 36.2, 153.2, 72, 1.02, 'wheat_farms', 'Jetty Reeds & Lilies', 0.04, 0.8);
  place('foliage_sunlit_meadow_wildflowers', 45.6, 145.6, 15, 1.02, 'wheat_farms', 'Farmstead Meadow Flowers', null, 0.8);
  place('foliage_lavender_herb_patch', 52.4, 142.8, -30, 0.98, 'wheat_farms', 'Tenant Cottage Lavender', null, 0.8);
  place('foliage_berry_hawthorn_bush', 32.4, 142.6, 40, 0.96, 'wheat_farms', 'Mill Road Hawthorn Hedge', null, 0.8);
  place('npc_villager_woman', 45.5, 142.8, 65, 1.0, 'wheat_farms', 'Miller\'s Wife', null, 0.9);
  place('npc_villager_man', 50.8, 146.2, -35, 1.0, 'wheat_farms', 'Wheat Harvester', null, 0.9);
  place('npc_sheep_flock', 55.2, 138.0, 30, 1.0, 'wheat_farms', 'Farmstead Pasture Sheep', null, 1.4);
  place('enemy_wild_boar', 18.5, 156.0, 35, 1.02, 'wheat_farms', 'Field-Raiding Great Boar', null, 1.1);
  place('enemy_wild_boar', 27.5, 166.5, -45, 1.0, 'wheat_farms', 'Tusker Boar', null, 1.1);
  place('enemy_coven_acolyte', 24.5, 160.8, -30, 1.0, 'wheat_farms', 'Blight-Sowing Acolyte', null, 1.0);
  place('enemy_brigand', 20.5, 164.8, 25, 1.0, 'wheat_farms', 'Mill Raider Brigand', null, 1.0);
  place('enemy_coven_witch', 25.5, 165.0, -50, 1.0, 'wheat_farms', 'Harvest Hex Witch', null, 1.0);

  // ==========================================================================
  // REGION 4: WEEPING RIVER SHRINE — HEARTH-STONE #4 (CONCEPT 7A + 7B!)
  // ==========================================================================
  place('terrain_stone_bridge', 38.8, 90.0, 6, 1.24, 'river_shrine', 'Weeping Ford Arched Bridge', 0.66, 3.2);
  // Natural Mossy Gorge Riverbank Boulders & Walkable Stepping-Stone Ford (ZERO awkward mid-river waterfall cubes!)
  place('rock_river_gorge_slabs', 41.8, 83.2, 22, 1.06, 'river_shrine', 'Upper Gorge Riverbank Slabs', null, 2.4);
  place('rock_river_gorge_slabs', 43.2, 97.8, -18, 1.08, 'river_shrine', 'Lower Gorge Riverbank Slabs', null, 2.4);
  place('kit_stepping_stone_ford', 38.6, 86.8, 0, 0.96, 'river_shrine', 'Weeping Ford Stepping Stones', 0.04, 2.0);
  place('kit_weeping_willow_tree', 28.5, 83.8, 25, 1.06, 'river_shrine', 'Sanctum Weeping Willow', null, 2.2);
  place('kit_weeping_willow_tree', 21.5, 93.8, -40, 1.04, 'river_shrine', 'Ford Bank Weeping Willow', null, 2.2);
  place('kit_weeping_willow_tree', 46.8, 83.4, 60, 0.98, 'river_shrine', 'Tollhouse Riverbank Willow', null, 2.2);
  place('kit_weeping_willow_tree', 33.2, 95.8, -22, 1.02, 'river_shrine', 'South Gorge Weeping Willow', null, 2.2);
  place('kit_weeping_willow_tree', 30.8, 82.6, 48, 0.98, 'river_shrine', 'Upper Cascade Weeping Willow', null, 2.2);
  // Varied Water-Worn River Slabs, Mossy Forest Boulders & Split Crags framing the gorge banks!
  place('rock_river_gorge_slabs', 25.5, 78.2, 12, 1.14, 'river_shrine', 'West Gorge River Slabs', null, 3.0);
  place('rock_mossy_forest_boulders', 44.8, 79.2, -18, 1.12, 'river_shrine', 'East Gorge Mossy Boulders', null, 3.0);
  place('rock_split_cleft_boulder', 47.4, 95.8, -32, 1.08, 'river_shrine', 'South-East Gorge Split Boulder', null, 2.8);
  place('rock_flat_stepping_outcrop', 19.6, 79.0, 28, 1.08, 'river_shrine', 'Sanctum North Bedrock Shelf', null, 2.8);
  place('foliage_woodland_fern_moss_cluster', 33.6, 86.2, 15, 1.04, 'river_shrine', 'Ford Bank Ferns & Mushrooms', null, 0.8);
  place('foliage_river_reeds_lilies', 36.4, 87.8, 22, 1.08, 'river_shrine', 'West Ford Cattails & Lilies', 0.04, 0.8);
  place('foliage_river_reeds_lilies', 41.6, 87.4, -35, 1.08, 'river_shrine', 'East Ford Cattails & Lilies', 0.04, 0.8);
  place('foliage_river_reeds_lilies', 37.0, 93.8, 65, 1.06, 'river_shrine', 'Lower Gorge River Reeds', 0.04, 0.8);
  place('foliage_wild_rose_thicket', 43.2, 85.8, -28, 0.98, 'river_shrine', 'Tollhouse Wild Roses', null, 0.8);
  place('foliage_sunlit_meadow_wildflowers', 27.0, 91.2, 34, 1.02, 'river_shrine', 'Sanctum Bank Wildflowers', null, 0.8);
  place('tree_blighted_deadwood', 19.2, 91.4, 48, 0.98, 'river_shrine', 'Tainted Ford Blighted Snag', null, 1.8);
  place('tree_young_birch_sapling_grove', 49.4, 91.8, -40, 1.02, 'river_shrine', 'Tollhouse Birch Saplings', null, 2.0);
  place('prop_fallen_log_stump', 46.6, 92.8, -18, 0.95, 'river_shrine', 'Mossy Riverbank Driftlog', null, 1.4);
  place('prop_wooden_dock_pier', 42.2, 93.8, -75, 0.96, 'river_shrine', 'Ferryman\'s Timber Jetty', 0.08, 1.6);
  place('terrain_river_rowboat', 40.2, 95.0, -52, 1.08, 'river_shrine', 'Ferryman\'s Dock & Rowboat', 0.08, 2.2);
  place('bldg_ferryman_tollhouse', 49.0, 86.2, -35, 0.92, 'river_shrine', 'Ferryman\'s Tollhouse', null, 3.0);
  place('terrain_stone_shrine_wayside', 45.2, 88.0, -75, 1.0, 'river_shrine', 'Ford Crossing Lantern Shrine', null, 1.4);
  place('bldg_weeping_river_sanctum', 23.0, 83.0, 35, 1.14, 'river_shrine', 'Weeping River Sanctum', null, 3.6);
  place('terrain_hearth_stone', 22.0, 88.5, 75, 1.12, 'river_shrine', 'Hearth-Stone #4 (Tainted Ford)', null, 2.2);
  place('terrain_loot_chest', 19.2, 83.0, 45, 1.0, 'river_shrine', 'River Sanctum Relic Chest', null, 1.2);
  place('rock_river_gorge_slabs', 17.5, 95.0, 25, 1.10, 'river_shrine', 'Weeping Bank River Slabs', null, 2.8);
  place('npc_villager_man', 47.0, 89.2, 65, 1.0, 'river_shrine', 'Old River Ferryman', null, 0.9);
  place('enemy_river_wraith', 27.5, 87.5, 60, 1.06, 'river_shrine', 'Weeping River Wraith', null, 1.0);
  place('enemy_river_wraith', 25.0, 92.8, 15, 1.0, 'river_shrine', 'Mistbound Spirit', null, 1.0);
  place('enemy_coven_acolyte', 20.5, 86.5, 85, 1.0, 'river_shrine', 'Stream-Poisoning Cultist', null, 1.0);

  // ==========================================================================
  // HUB 2: SPRAWLING WALLED MARKET CITY OF VALFOIX — CONCEPT 5A (SEAMLESS RAMPART CATWALKS!)
  // ==========================================================================
  // Grand Approach Bridge across L'Hers River
  place('terrain_stone_bridge', 96.0, 117.5, 90, 1.22, 'valfoix', 'Valfoix Grand River Bridge', 0.45, 3.6);
  place('terrain_river_rowboat', 106.5, 119.5, 15, 1.05, 'valfoix', 'Valfoix River Cargo Dock', 0.08, 2.2);
  place('prop_wooden_dock_pier', 103.5, 119.8, 180, 1.02, 'valfoix', 'Valfoix River Landing Pier', 0.08, 1.8);
  place('prop_crates_barrels_cluster', 102.5, 122.4, 25, 0.96, 'valfoix', 'River Quay Cargo Stack', null, 1.4);
  place('prop_stone_milestone_cairn', 99.6, 127.8, 0, 0.98, 'valfoix', 'Valfoix North Gate Milestone', null, 1.1);
  place('terrain_road_signpost', 99.2, 124.5, 0, 1.0, 'valfoix', 'Valfoix Royal Toll Signpost', null, 1.4);
  place('terrain_stone_shrine_wayside', 92.8, 124.5, 0, 1.0, 'valfoix', 'Bridgehead Pilgrim Shrine', null, 1.4);

  // Perimeter Fortifications (X = 76..116, Z = 132..166) — 100% SEAMLESS INTERLOCKING 4.2u CATWALK WALLS (ZERO GAPS!)
  place('terrain_city_gate', 96.0, 132.0, 0, 1.18, 'valfoix', 'Valfoix North Gatehouse', 1.0, 3.8);
  place('terrain_city_gate', 96.0, 166.0, 180, 1.15, 'valfoix', 'Valfoix South Gatehouse', 1.0, 3.8);
  // 4 Conical-Roofed Corner Bastion Towers
  place('terrain_city_corner_tower', 76.0, 132.0, 0, 1.18, 'valfoix', 'NW Bastion Tower', 1.0, 2.4);
  place('terrain_city_corner_tower', 116.0, 132.0, 90, 1.18, 'valfoix', 'NE Bastion Tower', 1.0, 2.4);
  place('terrain_city_corner_tower', 76.0, 166.0, -90, 1.18, 'valfoix', 'SW Bastion Tower', 1.0, 2.4);
  place('terrain_city_corner_tower', 116.0, 166.0, 180, 1.18, 'valfoix', 'SE Bastion Tower', 1.0, 2.4);
  // North Ramparts (8 seamless catwalk segments flanking North Gate — ZERO GAPS!)
  for (const wx of [79.8, 83.8, 87.8, 91.6, 100.4, 104.2, 108.2, 112.2]) {
    const asset = (wx === 87.8 || wx === 104.2) ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk';
    place(asset, wx, 132.0, 180, 1.0, 'valfoix', '', 1.0, 1.8);
  }
  // South Ramparts (8 seamless catwalk segments flanking South Gate — ZERO GAPS!)
  for (const wx of [79.8, 83.8, 87.8, 91.6, 100.4, 104.2, 108.2, 112.2]) {
    const asset = (wx === 87.8 || wx === 104.2) ? 'kit_city_wall_stairs' : 'kit_city_wall_catwalk';
    place(asset, wx, 166.0, 0, 1.0, 'valfoix', '', 1.0, 1.8);
  }
  // West Ramparts (6 seamless catwalk segments with West Farm Gate archway gap at z=149!)
  for (const wz of [135.8, 139.8, 143.8, 154.2, 158.2, 162.2]) {
    place('kit_city_wall_catwalk', 76.0, wz, -90, 1.0, 'valfoix', '', 1.0, 1.8);
  }
  // East Ramparts (6 seamless catwalk segments with East Quarry Gate archway gap at z=149!)
  for (const wz of [135.8, 139.8, 143.8, 154.2, 158.2, 162.2]) {
    place('kit_city_wall_catwalk', 116.0, wz, 90, 1.0, 'valfoix', '', 1.0, 1.8);
  }

  // Valfoix Bustling Medieval City Interior — Grand Plaza Fountain, Tavern Patio, Market Cargo, Streetlamps, Courtyards & Gardens!
  place('prop_town_fountain_plaza', 96.0, 149.2, 0, 1.08, 'valfoix', 'Valfoix Grand Limestone Fountain', 1.0, 2.2);
  // 4 Ornate Plaza Flower Planters & Streetlamp Benches framing the central Market Square!
  place('prop_flowerbed_shrub_planter', 93.4, 146.4, 45, 0.96, 'valfoix', 'NW Fountain Lavender Planter', 1.0, 1.2);
  place('prop_flowerbed_shrub_planter', 98.6, 146.4, -45, 0.96, 'valfoix', 'NE Fountain Marigold Planter', 1.0, 1.2);
  place('prop_flowerbed_shrub_planter', 93.4, 152.0, 135, 0.96, 'valfoix', 'SW Fountain Rose Planter', 1.0, 1.2);
  place('prop_flowerbed_shrub_planter', 98.6, 152.0, -135, 0.96, 'valfoix', 'SE Fountain Rosemary Planter', 1.0, 1.2);
  place('prop_street_lantern_bench', 93.2, 138.8, 90, 0.98, 'valfoix', 'North Avenue Streetlamp & Bench', 1.0, 1.3);
  place('prop_street_lantern_bench', 98.8, 138.8, -90, 0.98, 'valfoix', 'North Avenue East Lamp & Bench', 1.0, 1.3);
  place('prop_street_lantern_bench', 93.2, 158.6, 90, 0.98, 'valfoix', 'South Avenue Streetlamp & Bench', 1.0, 1.3);
  place('prop_street_lantern_bench', 98.8, 158.6, -90, 0.98, 'valfoix', 'South Avenue East Lamp & Bench', 1.0, 1.3);

  // NW Quarter — Golden Fleece Tavern Courtyard, Carters' Guildhall & Inner Townhouses (Rich Cozy Medieval City Scale!)
  place('terrain_tavern_inn', 84.5, 138.8, 18, 1.24, 'valfoix', 'The Golden Fleece Tavern', 1.0, 3.4);
  place('bldg_upper_weaver_ostal', 90.6, 135.8, 6, 1.06, 'valfoix', 'North Gate Weaver Townhouse', 1.0, 2.8);
  place('bldg_maury_shepherd_ostal', 79.6, 141.6, 86, 1.02, 'valfoix', 'West Rampart Merchant House', 1.0, 2.8);
  place('prop_tavern_tables_patio', 85.4, 143.8, 12, 1.02, 'valfoix', 'Golden Fleece Ale Patio', 1.0, 1.7);
  place('prop_tavern_tables_patio', 89.4, 139.6, 88, 0.98, 'valfoix', 'Tavern Garden Bench & Table', 1.0, 1.7);
  place('terrain_bounty_board', 90.4, 142.4, 22, 1.08, 'valfoix', 'Valfoix Guild Bounty Board', 1.0, 1.2);
  place('bldg_valfoix_carters_guildhall', 81.2, 145.6, 85, 1.16, 'valfoix', 'Carters\' Guildhall', 1.0, 3.0);
  place('prop_medieval_cart_ox', 85.8, 148.2, 65, 1.0, 'valfoix', 'Guildhall Produce Cart', 1.0, 1.6);
  place('prop_crates_barrels_cluster', 80.2, 149.8, 82, 1.0, 'valfoix', 'Carters\' Cargo Casks', 1.0, 1.4);
  place('tree_blossoming_apple_orchard', 80.0, 136.6, 42, 0.94, 'valfoix', 'NW Rampart Orchard Apple Tree', 1.0, 1.8);
  place('tree_alpine_cypress', 92.6, 134.8, 12, 0.92, 'valfoix', 'North Gate West Cypress', 1.0, 1.4);
  place('tree_alpine_cypress', 99.4, 134.8, -14, 0.92, 'valfoix', 'North Gate East Cypress', 1.0, 1.4);
  place('foliage_wild_rose_thicket', 86.8, 141.6, 22, 0.90, 'valfoix', 'Golden Fleece Rose Arbor', 1.0, 0.8);
  place('foliage_lavender_herb_patch', 85.4, 158.6, 45, 0.92, 'valfoix', 'Apothecary Lavender Patch', 1.0, 0.8);
  place('foliage_river_reeds_lilies', 100.8, 118.4, 18, 1.04, 'valfoix', 'Grand Bridge River Reeds', 0.04, 0.8);
  place('foliage_river_reeds_lilies', 91.6, 118.2, -32, 1.04, 'valfoix', 'West Bridgehead Cattails', 0.04, 0.8);

  // NE Quarter — Master Guilhem's Smithy, Armorer, Counting-House & NE Corner Townhouse
  place('terrain_smithy_forge', 108.0, 139.2, -30, 1.22, 'valfoix', 'Master Guilhem\'s Forge & Anvil', 1.0, 3.0);
  place('bldg_village_bakery', 112.0, 135.6, -16, 1.02, 'valfoix', 'NE Rampart Chandler House', 1.0, 2.8);
  place('prop_woodpile_shed', 112.8, 140.8, -78, 0.96, 'valfoix', 'Smithy Charcoal & Timber Shed', 1.0, 1.5);
  place('prop_crates_barrels_cluster', 106.8, 144.4, -40, 0.98, 'valfoix', 'Ingot Crates & Quench Barrels', 1.0, 1.4);
  place('bldg_valfoix_armorer_house', 111.4, 145.2, -85, 1.16, 'valfoix', 'Armorer\'s Townhouse', 1.0, 3.0);
  place('bldg_valfoix_counting_house', 102.2, 137.2, -12, 1.14, 'valfoix', 'Merchant Counting-House', 1.0, 3.0);
  place('prop_medieval_cart_ox', 106.2, 148.8, -110, 0.98, 'valfoix', 'Merchant Supply Cart', 1.0, 1.6);
  place('tree_crimson_maple', 106.8, 135.4, -20, 0.92, 'valfoix', 'Smithy Courtyard Crimson Maple', 1.0, 1.8);

  // Central Market Plaza — Vibrant Red, Green & Blue Striped Stalls + Bustling Crates, Barrels & Baskets (Concept 5A)!
  place('terrain_market_stall', 89.8, 146.6, 32, 1.08, 'valfoix', 'Fruit & Bread Market Stall', 1.0, 1.7);
  place('kit_market_stall_green', 102.2, 146.6, -32, 1.08, 'valfoix', 'Green-Striped Vegetable & Herb Stall', 1.0, 1.7);
  place('terrain_market_stall', 89.8, 152.6, 148, 1.06, 'valfoix', 'Wine & Cheese Stall', 1.0, 1.7);
  place('kit_market_stall_blue', 102.2, 152.6, -148, 1.08, 'valfoix', 'Blue-Striped Silk, Spice & Pottery Stall', 1.0, 1.7);
  place('prop_crates_barrels_cluster', 87.0, 151.0, 62, 0.98, 'valfoix', 'Market Wine Barrels', 1.0, 1.4);
  place('prop_crates_barrels_cluster', 105.0, 151.0, -58, 0.98, 'valfoix', 'Spice & Silk Crates', 1.0, 1.4);

  // SW Quarter — Apothecary, Silk Weaver, South Gate Bakery & Courtyard Gardens!
  place('bldg_valfoix_apothecary', 81.8, 155.2, 82, 1.18, 'valfoix', 'Valfoix Apothecary Shop', 1.0, 3.0);
  place('prop_flowerbed_shrub_planter', 85.6, 156.8, 82, 0.98, 'valfoix', 'Apothecary Medicinal Herb Bed', 1.0, 1.2);
  place('bldg_valfoix_silk_weaver', 82.4, 161.2, 145, 1.14, 'valfoix', 'Silk Weaver\'s House', 1.0, 3.0);
  place('prop_laundry_garden_patch', 86.4, 162.8, 175, 0.94, 'valfoix', 'Silk Dyer\'s Yard', 1.0, 1.7);
  place('bldg_valfoix_south_bakery', 89.8, 161.0, 175, 1.14, 'valfoix', 'South Gate Bakery', 1.0, 3.0);
  place('prop_tavern_tables_patio', 88.8, 156.6, 175, 0.96, 'valfoix', 'Bakery Corner Cafe Table', 1.0, 1.6);
  place('terrain_autumn_birch', 79.4, 151.4, 30, 0.96, 'valfoix', 'West Courtyard Shade Tree', 1.0, 1.8);

  // SE Quarter — Tribunal Courthouse, Chancellery & Watch Barracks Courtyard!
  place('bldg_valfoix_tribunal_courthouse', 108.5, 158.2, -150, 1.24, 'valfoix', 'Valfoix Tribunal Courthouse', 1.0, 3.4);
  place('bldg_valfoix_chancellery', 111.2, 152.0, -88, 1.16, 'valfoix', 'Magistrate\'s Chancellery', 1.0, 3.0);
  place('bldg_valfoix_watch_barracks', 102.5, 161.2, -175, 1.14, 'valfoix', 'Watch Barracks', 1.0, 3.0);
  place('bldg_herbalist_ostal', 112.4, 162.0, -142, 1.02, 'valfoix', 'SE Rampart Scribe\'s House', 1.0, 2.8);
  place('prop_stone_wall_hedge', 106.2, 162.8, -175, 0.95, 'valfoix', 'Courthouse Yard Wall', 1.0, 1.7);
  place('prop_street_lantern_bench', 107.6, 153.4, -90, 0.94, 'valfoix', 'Chancellery Lantern & Bench', 1.0, 1.3);
  place('tree_alpine_cypress', 107.4, 150.6, -45, 0.94, 'valfoix', 'Courthouse Courtyard Cypress', 1.0, 1.6);
  // Cozy Suburban Cottages, Orchard Trees, Gardens & Wagons right outside Valfoix's East & West City Walls (Concept 5A)!
  place('bldg_east_lane_ostal', 121.8, 144.2, -85, 1.04, 'valfoix', 'East Gate Suburb Cottage', null, 3.0);
  place('prop_laundry_garden_patch', 125.0, 146.4, -75, 0.94, 'valfoix', 'East Suburb Kitchen Garden', null, 1.6);
  place('tree_blossoming_apple_orchard', 120.8, 139.6, -30, 0.98, 'valfoix', 'East Wall Orchard Tree', null, 1.9);
  place('foliage_lavender_herb_patch', 119.2, 142.8, -18, 0.96, 'valfoix', 'East Suburb Lavender', null, 0.8);
  place('bldg_southeast_ostal', 121.4, 155.8, -104, 1.02, 'valfoix', 'Quarry Road Suburb Ostal', null, 3.0);
  place('prop_woodpile_shed', 124.6, 153.2, -82, 0.94, 'valfoix', 'Suburb Firewood Shed', null, 1.5);
  place('terrain_hay_cart', 119.8, 151.6, -15, 0.98, 'valfoix', 'East Gate Harvest Cart', null, 2.0);
  place('foliage_sunlit_meadow_wildflowers', 120.2, 159.8, 25, 1.02, 'valfoix', 'SE Suburb Meadow Flowers', null, 0.8);
  place('bldg_west_pasture_ostal', 69.8, 141.6, 78, 1.02, 'valfoix', 'West Gate Suburb Cottage', null, 3.0);
  place('prop_timber_fence_pen', 68.8, 137.4, 18, 0.95, 'valfoix', 'West Suburb Paddock Fence', null, 1.5);
  place('tree_crimson_maple', 72.4, 137.4, 24, 0.98, 'valfoix', 'West Wall Crimson Maple', null, 1.9);
  place('foliage_wild_rose_thicket', 72.8, 143.4, 45, 0.96, 'valfoix', 'West Suburb Rose Briar', null, 0.8);
  place('terrain_merchant_wagon', 70.5, 146.5, 12, 1.0, 'valfoix', 'West Gate Trade Wagon', null, 2.4);
  place('prop_campfire_traveler', 70.2, 150.5, 45, 0.95, 'valfoix', 'Caravan Drivers\' Campfire', null, 1.6);

  // Valfoix Cast, Rampart Walkway Sentries (y = 3.78 on oak catwalk!) & Bustling Citizens!
  place('npc_city_guard', 83.8, 132.25, 180, 1.0, 'valfoix', 'NW Rampart Halberdier', 3.78, 0.0);
  place('npc_city_guard', 108.2, 132.25, 180, 1.0, 'valfoix', 'NE Rampart Halberdier', 3.78, 0.0);
  place('npc_city_guard', 76.25, 139.8, -90, 1.0, 'valfoix', 'West Rampart Sentry', 3.78, 0.0);
  place('npc_city_guard', 115.75, 158.2, 90, 1.0, 'valfoix', 'East Rampart Sentry', 3.78, 0.0);
  place('npc_city_guard', 93.4, 129.8, 180, 1.0, 'valfoix', 'Sergeant Arnaud (North Gate)', 1.0, 0.9);
  place('npc_city_guard', 98.6, 129.8, 180, 1.0, 'valfoix', 'Valfoix Halberdier', 1.0, 0.9);
  place('npc_city_guard', 93.4, 168.0, 0, 1.0, 'valfoix', 'South Gate Watchman', 1.0, 0.9);
  place('npc_city_guard', 101.6, 158.0, -155, 1.0, 'valfoix', 'Barracks Patrol Guard', 1.0, 0.9);
  place('npc_tavern_keeper', 88.2, 143.4, 42, 1.0, 'valfoix', 'Gaston of the Golden Fleece', 1.0, 0.9);
  place('npc_bard_troubadour', 92.2, 144.2, 18, 1.0, 'valfoix', 'Occitan Tavern Troubadour', 1.0, 0.9);
  place('npc_blacksmith', 104.5, 142.2, -45, 1.0, 'valfoix', 'Master Guilhem the Smith', 1.0, 0.9);
  place('npc_inquisitor', 105.0, 155.5, -135, 1.0, 'valfoix', 'Brother Matthieu (Inquisitor)', 1.0, 0.9);
  place('npc_apothecary', 85.4, 153.8, 45, 1.0, 'valfoix', 'Valfoix Master Apothecary', 1.0, 0.9);
  place('npc_merchant_peddler', 98.8, 149.2, -25, 1.0, 'valfoix', 'Caravan Silk Trader', 1.0, 0.9);
  place('npc_villager_woman', 92.8, 149.6, 30, 1.0, 'valfoix', 'Valfoix Townswoman', 1.0, 0.9);
  place('npc_villager_man', 96.2, 144.8, -15, 1.0, 'valfoix', 'Market Citizen', 1.0, 0.9);
  place('npc_villager_woman', 91.6, 157.8, 145, 1.0, 'valfoix', 'Bakery Patron', 1.0, 0.9);

  // ==========================================================================
  // REGION 5 (SURFACE): OLD ROMAN SILVER MINES — HEARTH-STONE #5 (CONCEPT 8A + 8B!)
  // ==========================================================================
  place('terrain_mine_entrance', 168.5, 156.0, -90, 1.28, 'silver_mines', 'Roman Silver Mine Portal (Dungeon)', 2.8, 4.2);
  // Seamless Joined Cut-Limestone Quarry Cliff Benches framing the Roman Mine Portal (Concept 8A)!
  place('kit_limestone_cliff_face', 169.2, 151.6, -86, 1.12, 'silver_mines', 'North Quarry Limestone Bench', null, 3.0);
  place('kit_limestone_cliff_face', 169.2, 160.8, -94, 1.12, 'silver_mines', 'South Quarry Limestone Bench', null, 3.0);
  place('kit_limestone_cliff_face', 164.4, 148.2, -14, 1.10, 'silver_mines', 'Quarry Upper Rock Terrace', null, 3.0);
  // Roman Wooden Winch Crane, Multi-Level Timber Ore Scaffolding/Gibbet & Curved Rail Tracks (Concept 8A + 8B)!
  place('kit_quarry_winch_crane', 158.8, 152.2, 22, 1.04, 'silver_mines', 'Roman Wooden Quarry Winch Crane', null, 2.2);
  place('kit_mine_scaffolding_chute', 164.6, 151.4, -22, 1.02, 'silver_mines', 'Timber Mine Scaffolding & Gibbet Cage', null, 2.4);
  place('dng_mine_rail_curve_switch', 161.2, 156.0, -90, 1.02, 'silver_mines', 'Quarry Ore Track Switch', null, 1.4);
  place('prop_mine_rail_track', 165.0, 156.0, -90, 1.02, 'silver_mines', 'Mine Portal Rail Line', null, 1.2);
  place('prop_crates_barrels_cluster', 155.2, 153.4, 28, 0.98, 'silver_mines', 'Quarry Supply Casks & Timbers', null, 1.5);
  place('prop_mine_ore_vein', 166.5, 161.8, -55, 1.04, 'silver_mines', 'Surface Silver-Crystal Seam', null, 1.8);
  place('rock_silver_vein_quarry_crag', 164.8, 148.8, -18, 1.04, 'silver_mines', 'North Quarry Silver-Vein Crag', null, 2.4);
  place('rock_silver_vein_quarry_crag', 167.2, 163.8, -58, 1.02, 'silver_mines', 'South Quarry Silver-Vein Crag', null, 2.4);
  place('rock_scree_talus_pile', 151.6, 150.2, 24, 0.98, 'silver_mines', 'Quarry Approach Talus Scree', null, 1.8);
  place('terrain_mine_cart_crystals', 164.6, 158.6, -32, 1.02, 'silver_mines', 'Loaded Quarry Silver Cart', null, 2.0);
  place('prop_woodpile_shed', 152.8, 165.8, 22, 0.94, 'silver_mines', 'Quarry Timber Shoring Shed', null, 1.6);
  place('tree_tall_larch_gold', 154.2, 147.6, 18, 1.06, 'silver_mines', 'North Quarry Golden Larch', null, 2.2);
  place('tree_windswept_crag_pine', 147.8, 159.4, 34, 1.04, 'silver_mines', 'West Quarry Crag Pine', null, 2.2);
  place('tree_crimson_maple', 161.4, 166.4, -28, 1.04, 'silver_mines', 'South Quarry Crimson Maple', null, 2.0);
  place('tree_blighted_deadwood', 153.8, 161.8, -42, 0.96, 'silver_mines', 'Quarry Hearth Deadwood', null, 1.8);
  place('foliage_berry_hawthorn_bush', 152.6, 151.6, 15, 0.98, 'silver_mines', 'Quarry Rim Hawthorn Bush', null, 0.8);
  place('foliage_woodland_fern_moss_cluster', 158.2, 164.4, 22, 1.0, 'silver_mines', 'Quarry Edge Ferns', null, 0.8);
  place('terrain_cliff_arch', 146.5, 152.0, 82, 1.22, 'silver_mines', 'Quarry Approach Limestone Arch', null, 3.4);
  place('terrain_mine_cart_crystals', 162.5, 154.2, -60, 1.08, 'silver_mines', 'Quarry Ore Cart & Crystals', 2.8, 2.2);
  place('terrain_camp_tent', 152.0, 162.5, 35, 1.0, 'silver_mines', 'Abandoned Quarrymen\'s Camp', null, 2.4);
  place('terrain_hearth_stone', 156.0, 160.0, -45, 1.12, 'silver_mines', 'Hearth-Stone #5 (Mine Mouth)', null, 2.4);
  place('kit_standing_stone_ring', 156.0, 160.0, -25, 1.02, 'silver_mines', 'Quarry Hearth Ritual Circle', null, 2.8);
  place('terrain_road_signpost', 150.5, 156.5, -35, 1.0, 'silver_mines', 'Mine Warning Signpost', null, 1.4);
  place('enemy_skeletal_miner', 162.0, 157.8, -90, 1.02, 'silver_mines', 'Risen Roman Miner', null, 1.0);
  place('enemy_skeletal_miner', 159.5, 162.2, -60, 1.0, 'silver_mines', 'Skeletal Pickman', null, 1.0);
  place('enemy_coven_acolyte', 154.5, 158.0, -110, 1.0, 'silver_mines', 'Mine Overseer Acolyte', null, 1.0);

  // ==========================================================================
  // REGION 6: SUNKEN ABBEY OF SAINTE-CROIX — HEARTH-STONE #6 (CONCEPT 9A + 9B!)
  // ==========================================================================
  // Full Playable Gothic Pointed-Arch Cloister Arcade & 4-Bed Sunken Herb Garden (Concept 9A)!
  place('kit_abbey_cloister_arcade', 162.0, 90.0, 8, 1.04, 'sunken_abbey', 'Sunken Abbey Cloister Arcade & Herb Garden', 7.4, 4.8);
  // Soaring Gothic Rose-Window Gable Altar Wall on Stepped Dais (Concept 9A)!
  place('kit_abbey_rose_window_wall', 169.4, 91.2, -82, 1.05, 'sunken_abbey', 'Gothic Rose-Window Sanctuary Wall', 7.4, 4.2);
  // Wrought-Iron Gothic Cemetery Fences & Lantern Piers ringing the cliffside graveyard (Concept 9B)!
  place('kit_iron_cemetery_fence', 157.8, 99.6, 12, 1.0, 'sunken_abbey', 'West Abbey Cemetery Fence', null, 1.6);
  place('kit_iron_cemetery_fence', 162.2, 100.6, 4, 1.0, 'sunken_abbey', 'South Abbey Cemetery Fence', null, 1.6);
  place('kit_iron_cemetery_fence', 170.6, 99.6, -24, 1.0, 'sunken_abbey', 'East Abbey Cemetery Fence', null, 1.6);
  // Varied Limestone Spire, Mossy Boulders, Stately Cypresses & Blazing Autumn Trees framing Sunken Abbey (Concept 9A)!
  place('rock_limestone_spire_crag', 173.8, 86.8, -45, 1.10, 'sunken_abbey', 'Abbey North-East Spire Buttress', null, 3.0);
  place('rock_mossy_forest_boulders', 147.2, 94.6, 22, 1.04, 'sunken_abbey', 'West Gorge Mossy Boulders', null, 2.4);
  place('tree_crimson_maple', 157.4, 86.2, 24, 1.10, 'sunken_abbey', 'Cloister NW Crimson Maple', null, 2.1);
  place('tree_tall_larch_gold', 172.0, 84.4, -32, 1.12, 'sunken_abbey', 'Rose-Window NE Golden Larch', null, 2.1);
  place('tree_alpine_cypress', 156.2, 99.0, 42, 1.04, 'sunken_abbey', 'Abbey Cemetery Cypress Pair', null, 1.8);
  place('tree_ancient_gnarled_oak', 173.2, 95.8, -40, 1.04, 'sunken_abbey', 'Sanctuary Veteran Abbey Oak', null, 2.2);
  place('tree_blighted_deadwood', 168.4, 101.6, -55, 0.98, 'sunken_abbey', 'Abbey Hearth Blighted Snag', null, 1.8);
  place('tree_alpine_cypress', 161.4, 83.6, 14, 1.02, 'sunken_abbey', 'North Cloister Cypresses', null, 1.8);
  place('terrain_pine_cluster', 167.2, 82.6, -18, 1.08, 'sunken_abbey', 'North Apse Rim Pines', null, 2.2);
  // Dense Multi-Species Forest & Autumn Groves clothing the visible Western Slope below the Abbey Cliff!
  place('tree_tall_larch_gold', 146.2, 82.4, 20, 1.12, 'sunken_abbey', 'West Abbey Golden Larch', null, 2.2);
  place('tree_beech_canopy', 142.8, 88.2, -30, 1.12, 'sunken_abbey', 'Lower Abbey Pyrenean Beech', null, 2.2);
  place('tree_crimson_maple', 143.4, 96.8, 35, 1.08, 'sunken_abbey', 'West Abbey Crimson Maple', null, 2.1);
  place('terrain_pine_cluster', 139.2, 99.6, 12, 1.12, 'sunken_abbey', 'SW Abbey Valley Pines', null, 2.2);
  place('terrain_autumn_birch', 140.4, 84.8, -22, 1.06, 'sunken_abbey', 'Abbey Valley Golden Birch', null, 2.1);
  place('tree_young_birch_sapling_grove', 137.4, 93.4, 44, 1.08, 'sunken_abbey', 'East Trail Birch Saplings', null, 2.1);
  place('foliage_wild_rose_thicket', 155.4, 98.4, 18, 0.98, 'sunken_abbey', 'Abbey Gate Wild Roses', null, 0.8);
  place('foliage_lavender_herb_patch', 171.8, 98.2, -26, 0.98, 'sunken_abbey', 'Cloister Ruin Lavender', null, 0.8);
  place('foliage_woodland_fern_moss_cluster', 165.4, 85.4, 14, 1.02, 'sunken_abbey', 'Cloister Shadow Ferns', null, 0.8);
  place('prop_wildflower_bush_cluster', 171.8, 98.2, -26, 0.96, 'sunken_abbey', '', null, 1.0);
  place('prop_fallen_log_stump', 153.4, 89.2, 28, 0.95, 'sunken_abbey', 'Mossy Abbey Timber', null, 1.4);
  place('terrain_abbey_graves', 158.0, 96.4, 15, 1.08, 'sunken_abbey', 'Abbey Cemetery & Sarcophagus', null, 2.4);
  place('terrain_abbey_graves', 169.8, 96.8, -25, 1.05, 'sunken_abbey', 'Cloister Graveyard Stones', 7.4, 2.4);
  place('terrain_hearth_stone', 165.8, 99.2, -70, 1.15, 'sunken_abbey', 'Hearth-Stone #6 (Cloister Relic)', null, 2.4);
  place('terrain_loot_chest', 166.8, 91.2, -82, 1.0, 'sunken_abbey', 'Abbot\'s Reliquary Chest', 7.4, 1.2);
  place('enemy_stone_gargoyle', 164.8, 93.8, -75, 1.12, 'sunken_abbey', 'Awakened Abbey Gargoyle', 7.4, 1.3);
  place('enemy_abbey_penitent', 160.2, 94.6, -90, 1.05, 'sunken_abbey', 'Risen Abbey Penitent Captain', null, 1.0);
  place('enemy_abbey_penitent', 165.0, 96.4, -110, 1.0, 'sunken_abbey', 'Cursed Cloister Knight', null, 1.0);
  place('enemy_skeletal_miner', 158.8, 94.2, -70, 0.98, 'sunken_abbey', 'Risen Grave-Digger', null, 1.0);

  // ==========================================================================
  // REGION 7: WATCHTOWER RIDGE — HEARTH-STONE #7 (CONCEPT 10A + 10B!)
  // ==========================================================================
  place('terrain_watchtower', 164.0, 27.6, -30, 1.26, 'watchtower_ridge', 'Black Hearth Signal Watchtower', 12.2, 3.6);
  // Crenellated Summit Courtyard Battlements with Braziers & Coven Banners (Concept 10A + 10B)!
  place('kit_ridge_parapet_wall', 157.8, 35.8, 24, 1.02, 'watchtower_ridge', 'SW Summit Battlement Wall', null, 1.8);
  place('kit_ridge_parapet_wall', 162.4, 37.8, 8, 1.02, 'watchtower_ridge', 'South Summit Battlement Wall', null, 1.8);
  place('kit_ridge_parapet_wall', 169.6, 35.8, -38, 1.02, 'watchtower_ridge', 'SE Summit Battlement Wall', null, 1.8);
  place('kit_ridge_parapet_wall', 155.8, 29.2, 72, 1.02, 'watchtower_ridge', 'West Precipice Parapet', null, 1.8);
  // Sharpened Spike Barricades defending the fortified summit pass opening between the battlements (Concept 10B)!
  place('kit_spike_barricade', 159.4, 39.6, 22, 1.02, 'watchtower_ridge', 'Ridge Spike Barricade & Spears', null, 1.6);
  place('kit_spike_barricade', 169.8, 38.8, -32, 1.0, 'watchtower_ridge', 'East Ridge Spike Barricade', null, 1.6);
  // Hearth-Stone #7 inside Megalithic Conduit Circle!
  place('terrain_hearth_stone', 164.0, 34.0, -20, 1.18, 'watchtower_ridge', 'Hearth-Stone #7 (Beacon Stone)', null, 2.4);
  place('kit_standing_stone_ring', 164.0, 34.0, 0, 1.02, 'watchtower_ridge', 'Beacon Ritual Stone Ring', null, 2.8);
  place('terrain_camp_tent', 157.4, 31.8, 35, 1.0, 'watchtower_ridge', 'Coven Sentry Camp', null, 2.4);
  place('prop_campfire_traveler', 160.2, 29.8, 18, 0.94, 'watchtower_ridge', 'Watchtower Campfire', null, 1.4);
  place('prop_crates_barrels_cluster', 156.4, 34.2, 42, 0.94, 'watchtower_ridge', 'Beacon Oil & Supply Casks', null, 1.3);
  place('terrain_cliff_arch', 155.2, 42.2, 45, 1.18, 'watchtower_ridge', 'Ridge Precipice Natural Arch', null, 3.2);
  place('rock_snow_capped_alpine_tor', 154.5, 24.4, 30, 1.18, 'watchtower_ridge', 'Watchtower Precipice Snow Tor', null, 3.2);
  place('rock_limestone_spire_crag', 173.2, 31.2, -45, 1.16, 'watchtower_ridge', 'Eastern Ridge Limestone Spire', null, 3.2);
  place('rock_jagged_slate_ridge', 171.2, 24.6, -34, 1.14, 'watchtower_ridge', 'North-East Precipice Slate Ridge', null, 3.0);
  place('rock_overhanging_ledge_shelter', 159.4, 23.0, 12, 1.12, 'watchtower_ridge', 'North Watchtower Rock Overhang', null, 2.8);
  place('rock_scree_talus_pile', 168.4, 41.2, -22, 1.02, 'watchtower_ridge', 'South-East Ridge Talus Pile', null, 2.0);
  place('tree_snow_dusted_spruce', 151.6, 35.8, 24, 1.04, 'watchtower_ridge', 'West Precipice Snow Spruce', null, 2.1);
  place('tree_windswept_crag_pine', 172.6, 37.8, -36, 1.04, 'watchtower_ridge', 'East Precipice Windswept Pine', null, 2.1);
  place('tree_snow_dusted_spruce', 162.8, 43.2, 10, 1.04, 'watchtower_ridge', 'South Ridge Snow Spruce', null, 2.1);
  place('tree_blighted_deadwood', 168.4, 31.8, -48, 0.98, 'watchtower_ridge', 'Beacon Ridge Charred Snag', null, 1.8);
  place('foliage_berry_hawthorn_bush', 167.2, 30.2, -18, 0.94, 'watchtower_ridge', 'Summit Crag Hawthorn', null, 0.8);
  place('enemy_coven_warlock', 161.4, 32.8, -30, 1.06, 'watchtower_ridge', 'Master Corvin (Black Hearth Warlock)', null, 1.0);
  place('enemy_coven_acolyte', 166.8, 33.4, -55, 1.0, 'watchtower_ridge', 'Beacon Chanter Acolyte', null, 1.0);
  place('enemy_brigand_archer', 158.8, 37.6, -15, 1.0, 'watchtower_ridge', 'Ridge Crossbowman Sentry', null, 1.0);

  // ==========================================================================
  // ROADSIDE WAYPOINTS, COTTAGES, MILESTONES & WILDLIFE (Placed BEFORE Wild Forest Scatter!)
  // ==========================================================================
  const extraWaypoints = [
    ['terrain_stone_shrine_wayside', 70, 93.2, 10, 0.98, 'wild_roads', 1.8],
    ['terrain_stone_shrine_wayside', 136, 90.0, -20, 0.98, 'wild_roads', 1.8],
    ['terrain_stone_shrine_wayside', 64, 150.8, 25, 0.98, 'wild_roads', 1.8],
    ['terrain_stone_shrine_wayside', 131.5, 150.5, -15, 0.98, 'wild_roads', 1.8],
    ['prop_stone_milestone_cairn', 62, 108.5, 25, 0.98, 'wild_roads', 1.5],
    ['prop_stone_milestone_cairn', 134, 114.0, -35, 0.98, 'wild_roads', 1.5],
    ['prop_stone_milestone_cairn', 138, 158.0, -15, 0.98, 'wild_roads', 1.5],
    ['bldg_wayside_west_house', 68, 127, 25, 0.92, 'wild_roads', 3.4],
    ['prop_woodpile_shed', 64.6, 126.2, 30, 0.92, 'wild_roads', 1.8],
    ['prop_timber_fence_pen', 69.5, 130.8, 15, 0.92, 'wild_roads', 1.8],
    ['bldg_wayside_east_house', 120.5, 134, -30, 0.92, 'wild_roads', 3.4],
    ['prop_crates_barrels_cluster', 117.6, 135.2, -25, 0.92, 'wild_roads', 1.8],
    ['prop_campfire_traveler', 142.0, 157.5, 20, 0.95, 'silver_mines', 1.8],
    ['npc_sheep_flock', 65, 130, 40, 1.0, 'wild_roads', 1.8],
    ['enemy_wild_boar', 112, 105, -50, 1.0, 'wild_forest', 1.6],
    ['enemy_dire_wolf', 62, 66, 35, 1.0, 'wild_forest', 1.6],
  ];
  for (const [a, x, z, yaw, sc, reg, clearR] of extraWaypoints) {
    place(a, x, z, yaw, sc, reg, '', null, clearR);
  }

  // ==========================================================================
  // AUTOMATIC LEVEL FOUNDATION PADS UNDER EVERY BUILDING & MAJOR PROP!
  // Runs BEFORE wild scatter so trees/bushes know final terraced heights & ZERO buildings overhang!
  // ==========================================================================
  const PAD_ASSETS = new Set([
    'terrain_cottage', 'terrain_watermill', 'terrain_tavern_inn', 'terrain_smithy_forge',
    'terrain_chateau_ruin', 'terrain_abbey_cloister', 'terrain_watchtower', 'terrain_ruined_shrine',
    'terrain_camp_tent', 'terrain_hay_cart', 'terrain_merchant_wagon', 'terrain_mine_entrance',
    'terrain_boulder_outcrop', 'terrain_stone_shrine_wayside', 'prop_crates_barrels_cluster',
    'prop_laundry_garden_patch', 'prop_woodpile_shed', 'prop_haystack_pitchfork',
    'prop_tavern_tables_patio', 'prop_livestock_chickens_pigs', 'prop_town_fountain_plaza',
    'prop_campfire_traveler', 'prop_stone_wall_hedge', 'prop_timber_fence_pen',
    'kit_toll_gatehouse_arch', 'kit_watch_chapel_knoll', 'kit_wheat_field_patch',
    'kit_blight_briar_patch', 'kit_quarry_winch_crane', 'kit_mine_scaffolding_chute',
    'kit_abbey_cloister_arcade', 'kit_abbey_rose_window_wall', 'kit_standing_stone_ring',
    'kit_market_stall_green', 'kit_market_stall_blue', 'kit_spike_barricade',
    'kit_palisade_wall_gate', 'kit_palisade_corner', 'kit_iron_cemetery_fence',
    'kit_ridge_parapet_wall', 'kit_weeping_willow_tree',
  ]);
  const isLargeBuilding = (asset) =>
    asset.startsWith('bldg_') ||
    ['terrain_cottage', 'terrain_watermill', 'terrain_tavern_inn', 'terrain_smithy_forge',
     'terrain_chateau_ruin', 'terrain_abbey_cloister', 'terrain_watchtower', 'terrain_ruined_shrine',
     'kit_abbey_cloister_arcade', 'kit_abbey_rose_window_wall', 'kit_watch_chapel_knoll',
     'kit_toll_gatehouse_arch'].includes(asset);

  // Two passes: smaller props first, then large buildings second so building foundations ALWAYS stay dead-flat!
  for (const passLarge of [false, true]) {
    for (const inst of instances) {
      const needsPad = inst.asset.startsWith('bldg_') || PAD_ASSETS.has(inst.asset);
      if (!needsPad) continue;
      const isLarge = isLargeBuilding(inst.asset);
      if (isLarge !== passLarge) continue;
      const isHuge = inst.asset === 'kit_abbey_cloister_arcade' || inst.asset === 'kit_abbey_rose_window_wall' || inst.asset === 'kit_watch_chapel_knoll';
      const padR = isHuge ? 4.8 : isLarge ? 2.65 : 1.65;
      const softR = isHuge ? 2.8 : isLarge ? 2.2 : 1.5;
      const targetH = inst.y;
      const minX = Math.max(1, Math.floor(inst.x - padR - softR));
      const maxX = Math.min(W - 2, Math.ceil(inst.x + padR + softR));
      const minZ = Math.max(1, Math.floor(inst.z - padR - softR));
      const maxZ = Math.min(H - 2, Math.ceil(inst.z + padR + softR));
      for (let pz = minZ; pz <= maxZ; pz++) {
        for (let px = minX; px <= maxX; px++) {
          const idx = pz * W + px;
          if (tileType[idx] === 8) continue; // Never fill in flowing river channels!
          const dist = Math.hypot(px - inst.x, pz - inst.z);
          if (dist <= padR) {
            height[idx] = targetH;
          } else if (dist < padR + softR) {
            const t = smoothstep(padR + softR, padR, dist);
            height[idx] = Math.round((height[idx] * (1 - t) + targetH * t) * 20) / 20;
          }
        }
      }
    }
  }

  // ==========================================================================
  // LUSH PYRENEAN FORESTS, AUTUMN BIRCH GROVES, WHEAT MEADOWS & ALPINE CRAGS!
  // Spatial grid hash + local slope guard for ZERO cliff overhangs & ZERO clipping!
  // ==========================================================================
  const cellMap = new Map();
  const cellKey = (cx, cz) => `${cx},${cz}`;
  function registerOcc(x, z, r) {
    const cx = Math.floor(x / 6), cz = Math.floor(z / 6);
    const k = cellKey(cx, cz);
    if (!cellMap.has(k)) cellMap.set(k, []);
    cellMap.get(k).push({ x, z, r });
  }
  for (const o of occupied) registerOcc(o.x, o.z, o.r);

  function localSlopeDelta(x, z, r = 1.45) {
    const hc = getH(x, z);
    let maxDiff = 0;
    const offsets = [
      [-r, -r], [r, -r], [r, r], [-r, r],
      [r, 0], [-r, 0], [0, r], [0, -r],
    ];
    for (const [dx, dz] of offsets) {
      const d = Math.abs(getH(x + dx, z + dz) - hc);
      if (d > maxDiff) maxDiff = d;
    }
    return maxDiff;
  }

  function canScatter(x, z, minClear = 3.2, maxSlope = 0.48, sampleR = 1.45) {
    if (x < 6 || x > W - 7 || z < 6 || z > H - 7) return false;
    // Check 5x5 neighborhood around roads/plazas/rivers so ZERO trees overhang or block ANY road!
    const rx = Math.round(x), rz = Math.round(z);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = rx + dx, nz = rz + dz;
        if (nx < 0 || nx >= W || nz < 0 || nz >= H) continue;
        const ntt = tileType[nz * W + nx];
        if (ntt === 4 || ntt === 5 || ntt === 6 || ntt === 8 || ntt === 10 || ntt === 15) return false;
      }
    }
    // Never scatter on steep canyon walls, cliffs, or riverbanks where roots/corners would overhang!
    if (localSlopeDelta(x, z, sampleR) > maxSlope) return false;
    // Keep Valfoix city & Montaillou central village clean
    if (x >= 72 && x <= 120 && z >= 128 && z <= 170) return false;
    if (x >= 74 && x <= 118 && z >= 38 && z <= 58) return false;
    const cx = Math.floor(x / 6), cz = Math.floor(z / 6);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const arr = cellMap.get(cellKey(cx + dx, cz + dz));
        if (!arr) continue;
        for (const o of arr) {
          if (Math.hypot(x - o.x, z - o.z) < Math.max(minClear, o.r + 1.25)) return false;
        }
      }
    }
    return true;
  }

  function scatterOne(asset, x, z, scale, region, r) {
    place(asset, x, z, rng() * 360, scale, region, '', null, 0);
    registerOcc(x, z, r);
  }

  // 1. Multi-Species Pyrenean Conifer & Alpine Forests (~480 clusters: Spruces, Snow Spruces, Golden Larches, Crag Pines & Cypresses!)
  let pines = 0;
  for (let a = 0; a < 19000 && pines < 480; a++) {
    const x = 7 + rng() * (W - 14);
    const z = 14 + rng() * (H - 22);
    const h = getH(x, z);
    const tt = tileType[Math.round(z) * W + Math.round(x)];
    if (h > 14.2) continue; // timberline!
    const allow = (tt === 2) || (tt === 1 && rng() < 0.72) || (tt === 0 && z < 134 && rng() < 0.42) || (tt === 7 && h < 12.6 && rng() < 0.42);
    if (!allow || !canScatter(x, z, 3.4, 0.56, 1.45)) continue;
    const rPick = rng();
    let treeAsset = 'terrain_pine_cluster';
    if (h > 8.2) {
      treeAsset = rPick < 0.42 ? 'tree_snow_dusted_spruce' : rPick < 0.66 ? 'tree_windswept_crag_pine' : rPick < 0.84 ? 'terrain_pine_cluster' : 'tree_tall_larch_gold';
    } else if (tt === 2) {
      treeAsset = rPick < 0.46 ? 'terrain_pine_cluster' : rPick < 0.68 ? 'tree_tall_larch_gold' : rPick < 0.84 ? 'tree_beech_canopy' : 'tree_young_birch_sapling_grove';
    } else {
      treeAsset = rPick < 0.48 ? 'terrain_pine_cluster' : rPick < 0.70 ? 'tree_tall_larch_gold' : rPick < 0.86 ? 'tree_alpine_cypress' : 'tree_windswept_crag_pine';
    }
    scatterOne(treeAsset, x, z, 0.88 + rng() * 0.42, 'wild_forest', 2.3);
    pines++;
  }

  // 2. Vibrant Autumn & Deciduous Groves (~190 clusters: Autumn Birches, Crimson Maples, Silver Beeches & Young Birch Saplings!)
  let birches = 0;
  for (let a = 0; a < 8000 && birches < 190; a++) {
    const x = 8 + rng() * (W - 16);
    const z = 34 + rng() * (H - 46);
    const h = getH(x, z);
    const tt = tileType[Math.round(z) * W + Math.round(x)];
    if (h < 0.45 || h > 9.8 || (tt !== 0 && tt !== 1 && tt !== 2)) continue;
    if (!canScatter(x, z, 3.6, 0.54, 1.45)) continue;
    const rPick = rng();
    const decAsset = rPick < 0.34 ? 'terrain_autumn_birch' : rPick < 0.60 ? 'tree_crimson_maple' : rPick < 0.82 ? 'tree_beech_canopy' : 'tree_young_birch_sapling_grove';
    scatterOne(decAsset, x, z, 0.88 + rng() * 0.34, 'wild_autumn', 2.4);
    birches++;
  }

  // 3. Sunlit Valley Landmark Oaks, Orchards & Cypresses (~115 clusters across southern valleys!)
  let oaks = 0;
  for (let a = 0; a < 5000 && oaks < 115; a++) {
    const x = 8 + rng() * (W - 16);
    const z = 96 + rng() * (H - 104);
    const tt = tileType[Math.round(z) * W + Math.round(x)];
    if (tt !== 0 && tt !== 3) continue;
    if (!canScatter(x, z, 3.9, 0.50, 1.50)) continue;
    const rPick = rng();
    const oakAsset = rPick < 0.32 ? 'tree_ancient_gnarled_oak' : rPick < 0.58 ? 'terrain_oak_wheat' : rPick < 0.80 ? 'tree_blossoming_apple_orchard' : 'tree_alpine_cypress';
    scatterOne(oakAsset, x, z, 0.88 + rng() * 0.32, 'wild_meadow', 2.7);
    oaks++;
  }

  // 4. Varied Pyrenean Geological Crags, Spires, Snow Tors, Mossy Boulders, River Slabs & Scree (~145 outcrops across all biomes!)
  let crags = 0;
  for (let a = 0; a < 9000 && crags < 145; a++) {
    const x = 7 + rng() * (W - 14);
    const z = 12 + rng() * (H - 20);
    const h = getH(x, z);
    const tt = tileType[Math.round(z) * W + Math.round(x)];
    if (h < 2.2 && tt !== 9 && !(x > 142 && z > 110)) continue;
    if (!canScatter(x, z, 4.2, 0.58, 1.55)) continue;
    const rPick = rng();
    let rockAsset = 'rock_flat_stepping_outcrop';
    if (h > 9.6) {
      rockAsset = rPick < 0.28 ? 'rock_snow_capped_alpine_tor' : rPick < 0.52 ? 'rock_limestone_spire_crag' : rPick < 0.74 ? 'rock_jagged_slate_ridge' : rPick < 0.88 ? 'rock_overhanging_ledge_shelter' : 'terrain_boulder_outcrop';
    } else if (x > 140 && z > 125) {
      rockAsset = rPick < 0.36 ? 'rock_silver_vein_quarry_crag' : rPick < 0.62 ? 'rock_jagged_slate_ridge' : rPick < 0.82 ? 'rock_scree_talus_pile' : 'rock_split_cleft_boulder';
    } else if (tt === 9 || h < 3.0) {
      rockAsset = rPick < 0.45 ? 'rock_river_gorge_slabs' : rPick < 0.78 ? 'rock_mossy_forest_boulders' : 'rock_flat_stepping_outcrop';
    } else if (tt === 2) {
      rockAsset = rPick < 0.36 ? 'rock_mossy_forest_boulders' : rPick < 0.62 ? 'rock_split_cleft_boulder' : rPick < 0.82 ? 'rock_flat_stepping_outcrop' : 'rock_scree_talus_pile';
    } else {
      rockAsset = rPick < 0.22 ? 'rock_limestone_spire_crag' : rPick < 0.40 ? 'rock_overhanging_ledge_shelter' : rPick < 0.58 ? 'rock_jagged_slate_ridge' : rPick < 0.74 ? 'rock_scree_talus_pile' : rPick < 0.88 ? 'rock_flat_stepping_outcrop' : 'terrain_boulder_outcrop';
    }
    scatterOne(rockAsset, x, z, 0.84 + rng() * 0.38, 'wild_mountains', 2.9);
    crags++;
  }

  // 5. Lush Handcrafted Countryside Bushes, Flowers, Lavender, Ferns & Mossy Logs (~260 foliage clusters + ~60 logs)!
  let bushes = 0;
  for (let a = 0; a < 9000 && bushes < 260; a++) {
    const x = 10 + rng() * (W - 20);
    const z = 24 + rng() * (H - 34);
    const tt = tileType[Math.round(z) * W + Math.round(x)];
    const h = getH(x, z);
    if (h < 0.5 || h > 11.8 || (tt !== 0 && tt !== 1 && tt !== 2)) continue;
    if (!canScatter(x, z, 2.2, 0.55, 0.95)) continue;
    const rPick = rng();
    let folAsset = 'foliage_sunlit_meadow_wildflowers';
    if (tt === 2) {
      folAsset = rPick < 0.44 ? 'foliage_woodland_fern_moss_cluster' : rPick < 0.76 ? 'foliage_berry_hawthorn_bush' : 'foliage_wild_rose_thicket';
    } else if (tt === 1) {
      folAsset = rPick < 0.34 ? 'foliage_sunlit_meadow_wildflowers' : rPick < 0.62 ? 'foliage_lavender_herb_patch' : rPick < 0.84 ? 'foliage_berry_hawthorn_bush' : 'foliage_woodland_fern_moss_cluster';
    } else {
      folAsset = rPick < 0.28 ? 'foliage_sunlit_meadow_wildflowers' : rPick < 0.52 ? 'foliage_lavender_herb_patch' : rPick < 0.74 ? 'foliage_wild_rose_thicket' : rPick < 0.90 ? 'foliage_berry_hawthorn_bush' : 'prop_wildflower_bush_cluster';
    }
    scatterOne(folAsset, x, z, 0.82 + rng() * 0.34, 'wild_flora', 1.3);
    bushes++;
  }
  let logs = 0;
  for (let a = 0; a < 4500 && logs < 60; a++) {
    const x = 14 + rng() * (W - 28);
    const z = 44 + rng() * (H - 64);
    const tt = tileType[Math.round(z) * W + Math.round(x)];
    const h = getH(x, z);
    if (h < 0.6 || h > 9.5 || (tt !== 1 && tt !== 2)) continue;
    if (!canScatter(x, z, 3.0, 0.50, 1.15)) continue;
    scatterOne('prop_fallen_log_stump', x, z, 0.85 + rng() * 0.32, 'wild_forest', 1.8);
    logs++;
  }
  // 6. Riverside Cattails, Reeds & Lily Pads lining the L'Hers River & Millstream Banks (~45 clusters)!
  let reeds = 0;
  for (let a = 0; a < 5000 && reeds < 45; a++) {
    const x = 14 + rng() * (W - 28);
    const z = 48 + rng() * (H - 60);
    const rx = Math.round(x), rz = Math.round(z);
    const idx = rz * W + rx;
    if (tileType[idx] !== 9) continue; // mossy river bank only!
    const h = getH(x, z);
    if (h < -0.1 || h > 0.85) continue;
    if (!canScatter(x, z, 2.2, 0.72, 0.8)) continue;
    place('foliage_river_reeds_lilies', x, z, rng() * 360, 0.88 + rng() * 0.32, 'wild_flora', '', 0.04, 0);
    registerOcc(x, z, 1.4);
    reeds++;
  }

  // Re-snap every non-water/non-bridge/non-rampart-guard/non-montaillou-terrace instance to exact post-pad bilinear height!
  for (const inst of instances) {
    if (
      inst.asset === 'terrain_stone_bridge' ||
      inst.asset === 'terrain_river_rowboat' ||
      inst.asset === 'prop_wooden_dock_pier' ||
      inst.asset === 'kit_mill_waterfall_weir' ||
      inst.asset === 'kit_river_cascade_falls' ||
      inst.asset === 'kit_stepping_stone_ford' ||
      inst.asset === 'foliage_river_reeds_lilies' ||
      (inst.region === 'montaillou' && (inst.asset === 'kit_stone_staircase_wide' || inst.asset === 'kit_retaining_wall_straight')) ||
      (inst.asset === 'npc_city_guard' && inst.label && inst.label.includes('Rampart'))
    ) continue;
    inst.y = Math.round(getH(inst.x, inst.z) * 100) / 100;
  }

  // Glowing 7-Hearths Ley-Lines converging dramatically from across the 192x192 province to Chateau de Montaillou!
  const leyLines = [
    { id: 1, name: 'Stone #1 — High Shepherd Passes', from: [28, getH(28, 30) + 2.0, 30], to: [96, 15.8, 26] },
    { id: 2, name: 'Stone #2 — Whispering Pine Crossroads', from: [87, getH(87, 94) + 2.0, 94], to: [96, 15.8, 26] },
    { id: 3, name: 'Stone #3 — Golden Wheat Farms & Mill', from: [22, getH(22, 162) + 2.0, 162], to: [96, 15.8, 26] },
    { id: 4, name: 'Stone #4 — Weeping River Shrine', from: [22, getH(22, 88.5) + 2.0, 88.5], to: [96, 15.8, 26] },
    { id: 5, name: 'Stone #5 — Old Roman Silver Mines', from: [156, getH(156, 160) + 2.0, 160], to: [96, 15.8, 26] },
    { id: 6, name: 'Stone #6 — Sunken Abbey of Sainte-Croix', from: [166, getH(166, 100) + 2.0, 100], to: [96, 15.8, 26] },
    { id: 7, name: 'Stone #7 — Watchtower Ridge', from: [164, getH(164, 36) + 2.0, 36], to: [96, 15.8, 26] },
  ];

  return {
    id: 'overworld',
    name: 'Province of Montaillou (192×192 Open World)',
    width: W,
    depth: H,
    chunkSize: 16,
    waterLevel: 0.08,
    height: Array.from(height),
    tileType: Array.from(tileType),
    instances,
    leyLines,
  };
}

// ============================================================================
// 2. SUBTERRANEAN ZONE A: OLD ROMAN SILVER MINES & KARST CAVERN (28 x 28) — CONCEPT 11A 1:1!
// Full 360-deg Sculpted Cutaway Limestone Cavern Shell, Side Adits, Curved Rail Switches & Roman Colonnade!
// ============================================================================
function buildSilverMineDungeon() {
  const W = 28, H = 28;
  const height = new Float32Array(W * H);
  const tileType = new Uint8Array(W * H);

  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const idx = z * W + x;
      const inCavern = x >= 4 && x <= 24 && z >= 4 && z <= 25;
      let h = inCavern ? 0.42 : 3.2;
      let tt = inCavern ? 11 : 12;

      // Glowing emerald-turquoise subterranean karst river bisecting the cavern (z=12..15)
      if (inCavern && z >= 12 && z <= 15 && (x <= 11 || x >= 17)) {
        h = -0.30;
        tt = 13;
      }
      // Central Roman flagstone bridge approach & rail deck
      if (inCavern && Math.abs(x - 14) <= 2.2 && z >= 6 && z <= 23) {
        tt = 14;
        h = 0.42;
      }
      // Elevated North Silver-Vein Crystal Dais
      if (inCavern && Math.hypot(x - 14, z - 6.6) < 3.4) {
        tt = 10;
        h = 0.56;
      }

      // Carve clean stair-ramp bed directly beneath the Crypt Approach staircase (z=34.8..36.8) so grass NEVER buries steps!
      if (x >= 94 && x <= 98 && z >= 35 && z <= 37) {
        const stT = clamp((37 - z) / 2.0, 0, 1);
        h = 8.2 + stT * 1.45;
      }

      height[idx] = Math.round(h * 20) / 20;
      tileType[idx] = tt;
    }
  }

  const instances = [];
  const p = (asset, x, z, yawDeg, scale, label, y = 0.42) => {
    instances.push({ asset, x, y, z, yaw: Math.round(((yawDeg * Math.PI) / 180) * 1000) / 1000, scale, region: 'dungeon_mines', label });
  };

  // FULL 360-DEGREE 3D SCULPTED CUTAWAY LIMESTONE CAVERN PERIMETER SHELL (Concept 11A)!
  // Corners (NW, NE, SW, SE) — flush interlocking cavern perimeter
  p('dng_mine_cavern_corner', 4.6, 4.6, 0, 1.0, 'NW Cavern Corner Shell', 0.40);
  p('dng_mine_cavern_corner', 23.0, 4.8, -90, 1.0, 'NE Cavern Corner Shell', 0.40);
  p('dng_mine_cavern_corner', 4.6, 23.4, 90, 1.0, 'SW Cavern Corner Shell', 0.40);
  p('dng_mine_cavern_corner', 23.4, 23.4, 180, 1.0, 'SE Cavern Corner Shell', 0.40);
  // North Cutaway Cavern Wall (backing the Crystal Hearth-Stone Dais)
  p('dng_mine_cavern_wall_adit', 9.8, 3.8, 0, 1.0, 'North-West Mine Adit Wall', 0.40);
  p('dng_mine_cavern_wall_straight', 14.0, 3.6, 0, 1.02, 'North Crystal Sanctum Wall', 0.40);
  p('dng_mine_cavern_wall_adit', 18.2, 3.8, 0, 1.0, 'North-East Mine Adit Wall', 0.40);
  // West Cutaway Cavern Wall (facing East +X into cavern, yaw = +90)
  p('dng_mine_cavern_wall_straight', 3.8, 9.6, 90, 1.0, 'West Upper Cavern Wall', 0.40);
  p('dng_mine_cavern_wall_straight', 3.8, 15.2, 90, 1.0, 'West Karst Lake Wall', 0.40);
  p('dng_mine_cavern_wall_adit', 3.8, 20.6, 90, 1.0, 'West Lower Mine Adit Wall', 0.40);
  // East Cutaway Cavern Wall (facing West -X into cavern, yaw = -90)
  p('dng_mine_cavern_wall_adit', 24.0, 10.4, -90, 1.0, 'East Upper Mine Adit Wall', 0.40);
  p('dng_mine_cavern_wall_straight', 24.0, 15.6, -90, 1.0, 'East Karst Lake Wall', 0.40);
  p('dng_mine_cavern_wall_adit', 24.0, 20.8, -90, 1.0, 'East Lower Mine Adit Wall', 0.40);
  // South Cutaway Cavern Walls flanking the Exit Tunnel Portal
  p('dng_mine_cavern_wall_straight', 9.0, 24.2, 180, 1.0, 'South-West Cavern Wall', 0.40);
  p('dng_mine_cavern_wall_straight', 19.0, 24.2, 180, 1.0, 'South-East Cavern Wall', 0.40);

  // Iconic Centerpieces — Classical Roman Ruined Colonnade Shrine, Arched Bridge & Branching Rail Switches (Concept 11A)!
  p('terrain_mine_entrance', 14.0, 23.8, 180, 1.06, 'Exit Shaft to Surface', 0.42);
  p('terrain_stone_bridge', 14.0, 13.6, 90, 1.18, 'Subterranean Roman Karst Bridge', 0.28);
  p('dng_mine_roman_colonnade', 8.4, 7.6, 18, 1.02, 'Classical Roman Miner Colonnade Shrine', 0.42);
  p('terrain_loot_chest', 8.4, 7.6, 18, 1.0, 'Roman Treasury Chest', 1.52);

  // Heavy Roman Mine-Shaft Timber Support Arches with Glowing Hanging Lanterns!
  p('prop_mine_timber_support', 14.0, 21.8, 0, 1.05, 'Mine Entrance Timber Beam Arch', 0.42);
  p('prop_mine_timber_support', 14.0, 17.6, 0, 1.05, 'South Bridgehead Timber Arch', 0.42);
  p('prop_mine_timber_support', 18.4, 19.6, -55, 1.02, 'East Track Timber Lantern Frame', 0.42);
  p('prop_mine_timber_support', 14.0, 9.6, 0, 1.05, 'North Sanctum Timber Arch', 0.42);
  // Branching Curved Iron Minecart Rail Switches & Straight Tracks!
  p('dng_mine_rail_curve_switch', 14.0, 19.6, 0, 1.04, 'Main Cavern Iron Track Switch', 0.42);
  p('prop_mine_rail_track', 14.0, 22.0, 0, 1.0, 'South Entry Rail Line', 0.42);
  p('prop_mine_rail_track', 14.0, 10.6, 0, 1.0, 'North Cavern Ore Track', 0.42);
  p('prop_mine_rail_track', 17.6, 19.6, 75, 0.96, 'East Crystal Spur Track', 0.42);
  p('prop_mine_rail_track', 10.6, 19.8, -78, 0.96, 'West Supply Spur Track', 0.42);

  // Towering Glowing Ice-Blue Karst Crystal Spires framing the North Altar & Riverbanks!
  p('prop_mine_ore_vein', 11.4, 6.2, 22, 1.12, 'North-West Crystal Spire Cluster', 0.50);
  p('prop_mine_ore_vein', 16.6, 6.2, -22, 1.12, 'North-East Crystal Spire Cluster', 0.50);
  p('prop_mine_ore_vein', 6.8, 18.2, 40, 1.04, 'West Lake Crystal Outcrop', 0.42);
  p('prop_mine_ore_vein', 21.2, 18.2, -40, 1.06, 'East Lake Silver-Vein Spire', 0.42);
  p('prop_mine_ore_vein', 20.6, 9.2, -55, 1.05, 'North-East Silver Seam', 0.42);

  // 4 Subterranean Timber Jetties jutting into the Luminous Emerald-Turquoise Karst River!
  p('prop_wooden_dock_pier', 10.2, 11.8, 180, 0.96, 'NW Karst River Jetty', 0.08);
  p('prop_wooden_dock_pier', 10.2, 15.6, 0, 0.96, 'SW Karst River Jetty', 0.08);
  p('prop_wooden_dock_pier', 17.8, 11.8, 180, 0.96, 'NE Karst River Jetty', 0.08);
  p('prop_wooden_dock_pier', 17.8, 15.6, 0, 0.96, 'SE Karst River Jetty', 0.08);

  // Ore Carts, Miner Supplies, Floor Braziers & Ancient Roman Rubble
  p('terrain_mine_cart_crystals', 19.2, 19.8, -18, 1.04, 'Crystal-Heaped Ore Minecart', 0.42);
  p('terrain_mine_cart_crystals', 9.4, 19.6, 25, 1.02, 'Silver-Ore Minecart', 0.42);
  p('prop_crates_barrels_cluster', 6.8, 21.6, 35, 0.96, 'Miners\' Supply Crates & Amphorae', 0.42);
  p('prop_crates_barrels_cluster', 21.2, 21.6, -30, 0.96, 'Blasting Oil & Ore Casks', 0.42);
  p('prop_crypt_chandelier_brazier', 11.8, 16.4, 0, 0.94, 'SW Bridgehead Brazier', 0.42);
  p('prop_crypt_chandelier_brazier', 16.2, 16.4, 0, 0.94, 'SE Bridgehead Brazier', 0.42);
  p('prop_crypt_chandelier_brazier', 11.6, 9.2, 0, 0.92, 'North-West Sanctum Brazier', 0.45);
  p('prop_crypt_chandelier_brazier', 16.4, 9.2, 0, 0.92, 'North-East Sanctum Brazier', 0.45);
  p('prop_dungeon_rubble_bones', 7.2, 18.8, 40, 0.95, 'Fallen Roman Legionnaire Gear', 0.42);
  p('prop_dungeon_rubble_bones', 20.4, 10.6, -25, 0.95, 'Shattered Amphorae & Bones', 0.42);

  // Subterranean Silver-Vein Hearth-Stone + Miniatures!
  p('terrain_hearth_stone', 14.0, 6.2, 0, 1.20, 'Subterranean Silver-Vein Hearth-Stone', 0.56);
  p('fantasy_knight', 13.3, 21.0, 180, 1.0, 'Ser Alaric', 0.42);
  p('fantasy_mage', 14.8, 21.4, 175, 1.0, 'Mireille', 0.42);
  p('fantasy_ranger', 14.0, 22.4, 180, 1.0, 'Benoit', 0.42);
  p('enemy_skeletal_miner', 14.0, 11.4, 15, 1.0, 'Bridge Guard Skeleton', 0.42);
  p('enemy_skeletal_miner', 15.6, 10.2, -20, 1.0, 'Silver-Vein Miner', 0.42);
  p('enemy_crypt_ghoul', 10.8, 17.6, 25, 1.0, 'Karst Cave Ghoul', 0.42);
  p('enemy_crypt_ghoul', 17.2, 17.6, -35, 1.0, 'Tunnel Crawler Ghoul', 0.42);
  p('enemy_river_wraith', 9.2, 13.8, 70, 1.06, 'Karst Pool Wraith', 0.14);
  p('enemy_coven_acolyte', 12.2, 7.6, 15, 1.0, 'Mine Ritual Acolyte', 0.52);
  p('enemy_coven_warlock', 15.8, 7.4, -15, 1.06, 'Cavern Overseer Warlock', 0.52);

  return {
    id: 'dungeon_mines',
    name: 'Old Roman Silver Mines (Karst Cavern)',
    width: W,
    depth: H,
    chunkSize: 14,
    waterLevel: 0.06,
    height: Array.from(height),
    tileType: Array.from(tileType),
    instances,
    leyLines: [
      { id: 51, name: 'Subterranean Silver-Vein Ley Conduit', from: [14, 2.5, 6.2], to: [14, 3.8, 23.8] },
    ],
  };
}

// ============================================================================
// 3. SUBTERRANEAN ZONE B: SUNKEN CRYPT BENEATH CHATEAU DE MONTAILLOU (28 x 28) — CONCEPT 12A + 12B 1:1!
// Full 360-deg Cutaway Gothic Cathedral Hall, Two-Story Choir Galleries, Rose-Window Apse & Molten Ember Pit!
// ============================================================================
function buildSunkenCrypt() {
  const W = 28, H = 28;
  const height = new Float32Array(W * H);
  const tileType = new Uint8Array(W * H);

  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const idx = z * W + x;
      const inHall = x >= 4 && x <= 24 && z >= 4 && z <= 24;
      let h = inHall ? 0.40 : 3.4;
      let tt = inHall ? 6 : 12;

      // Central circular occult sanctuary floor
      const dCenter = Math.hypot(x - 14, z - 12.0);
      if (dCenter < 4.2) {
        tt = 10;
        h = 0.40;
      }
      // Raised West & East Choir Gallery floor landings (matching dng_crypt_wall_gallery z=1.15u -> 0.40 + 1.15 = 1.55u? Wait: keep terrain at 0.40 so gallery walls sit flush at 0.40!)
      if (inHall && (x <= 7 || x >= 21) && z >= 7 && z <= 18) {
        tt = 14;
      }
      // Carve clean stair-ramp bed directly beneath the Crypt Approach staircase (z=34.8..36.8) so grass NEVER buries steps!
      if (x >= 94 && x <= 98 && z >= 35 && z <= 37) {
        const stT = clamp((37 - z) / 2.0, 0, 1);
        h = 8.2 + stT * 1.45;
      }

      height[idx] = Math.round(h * 20) / 20;
      tileType[idx] = tt;
    }
  }

  const instances = [];
  const p = (asset, x, z, yawDeg, scale, label, y = 0.40) => {
    instances.push({ asset, x, y, z, yaw: Math.round(((yawDeg * Math.PI) / 180) * 1000) / 1000, scale, region: 'dungeon_crypt', label });
  };

  // FULL 360-DEGREE 3D SCULPTED CUTAWAY GOTHIC CATHEDRAL BOSS ARENA (Concept 12A + 12B)!
  // Monumental Northern Backlit Stained-Glass Rose-Window Apse Wall + Flanking Ossuary Gallery Wings!
  p('dng_crypt_rose_apse', 14.0, 4.6, 0, 1.06, 'Gothic Stained-Glass Rose-Window Apse', 0.40);
  p('dng_crypt_wall_gallery', 7.4, 5.2, 0, 1.0, 'North-West Choir Ossuary Wing', 0.40);
  p('dng_crypt_wall_gallery', 20.6, 5.2, 0, 1.0, 'North-East Choir Ossuary Wing', 0.40);
  // Two-Story West & East Gothic Choir Gallery Walls (6.0u seamless spans, recessed skulls, crimson banners & balustrades!)
  p('dng_crypt_wall_gallery', 5.2, 10.6, 90, 1.0, 'West North Choir Gallery Wall', 0.40);
  p('dng_crypt_wall_gallery', 5.2, 16.6, 90, 1.0, 'West South Choir Gallery Wall', 0.40);
  p('dng_crypt_wall_gallery', 22.8, 10.6, -90, 1.0, 'East North Choir Gallery Wall', 0.40);
  p('dng_crypt_wall_gallery', 22.8, 16.6, -90, 1.0, 'East South Choir Gallery Wall', 0.40);
  // Grand Corner Choir Staircases climbing from Nave Floor up to West & East Galleries!
  p('dng_crypt_gallery_stairs', 7.4, 20.4, 90, 0.96, 'West Choir Gallery Grand Staircase', 0.40);
  p('dng_crypt_gallery_stairs', 20.6, 20.4, -90, 0.96, 'East Choir Gallery Grand Staircase', 0.40);
  // Fortified South Fortress Portcullis Gate Wall & Flanking Catacomb Walls!
  p('dng_crypt_south_gate_wall', 14.0, 23.4, 180, 1.04, 'Château Crypt Portcullis Fortress Gate', 0.40);
  p('dng_crypt_wall_gallery', 7.4, 23.0, 180, 0.96, 'South-West Catacomb Wall', 0.40);
  p('dng_crypt_wall_gallery', 20.6, 23.0, 180, 0.96, 'South-East Catacomb Wall', 0.40);

  // Centerpiece Molten-Ember & Violet-Gold Arcane Sigil Ritual Floor Medallion (Concept 12B)!
  p('dng_crypt_ritual_floor_dais', 14.0, 12.2, 0, 1.06, 'Molten-Ember Seventh-Hearth Ritual Medallion', 0.40);
  p('terrain_hearth_stone', 14.0, 9.4, 0, 1.32, 'The Seventh-Hearth Convergence Obelisk', 0.46);
  p('terrain_crypt_altar', 14.0, 7.2, 0, 1.0, 'Black Hearth Ritual Altar & Candelabras', 0.42);

  // 4 Towering Chained Gothic Octagonal Ember-Brazier Cover Pillars symmetrically framing the Nave!
  p('dng_crypt_chained_pillar', 10.0, 16.6, 45, 1.04, 'SW Chained Ember Pillar', 0.40);
  p('dng_crypt_chained_pillar', 18.0, 16.6, -45, 1.04, 'SE Chained Ember Pillar', 0.40);
  p('dng_crypt_chained_pillar', 9.8, 9.8, 45, 1.04, 'NW Chained Sanctuary Pillar', 0.40);
  p('dng_crypt_chained_pillar', 18.2, 9.8, -45, 1.04, 'NE Chained Sanctuary Pillar', 0.40);

  // Gothic Stone Knight Sarcophagi Cover, Floor Candelabras, Vault Relic Chest & Fallen Shields/Bones!
  p('terrain_abbey_graves', 11.4, 18.2, 0, 0.92, 'West Nave Knight Sarcophagus', 0.40);
  p('terrain_abbey_graves', 16.6, 18.2, 0, 0.92, 'East Nave Knight Sarcophagus', 0.40);
  p('terrain_abbey_graves', 7.8, 12.8, 90, 0.88, 'West Nave Wall Tomb', 0.40);
  p('terrain_abbey_graves', 20.2, 12.8, -90, 0.88, 'East Nave Wall Tomb', 0.40);
  p('prop_crypt_chandelier_brazier', 11.6, 14.2, 0, 0.94, 'West Sanctuary Candelabra', 0.40);
  p('prop_crypt_chandelier_brazier', 16.4, 14.2, 0, 0.94, 'East Sanctuary Candelabra', 0.40);
  p('prop_dungeon_rubble_bones', 9.6, 19.8, 30, 0.96, 'Ancient Crypt Bones & Shield', 0.40);
  p('prop_dungeon_rubble_bones', 18.4, 19.8, -40, 0.96, 'Shattered Ossuary Urns', 0.40);
  p('prop_dungeon_rubble_bones', 11.6, 7.6, 15, 0.88, 'Sanctuary Vigil Candles & Bones', 0.40);
  p('prop_dungeon_rubble_bones', 16.4, 7.6, -20, 0.88, 'Catacomb Rubble & Candles', 0.40);
  p('terrain_loot_chest', 6.4, 14.4, 90, 1.0, 'Château Vault Relic Chest', 1.55);

  // Final Boss Ensemble & Advancing Party!
  p('fantasy_knight', 14.0, 19.2, 180, 1.0, 'Ser Alaric', 0.40);
  p('fantasy_cleric', 12.4, 20.2, 165, 1.0, 'Brother Tomas', 0.40);
  p('fantasy_mage', 15.6, 20.2, -165, 1.0, 'Mireille', 0.40);
  p('enemy_wicker_fiend', 14.0, 11.6, 0, 1.24, 'THE HOLLOW SHEPHERD (Final Boss)', 0.68);
  p('enemy_coven_warlock', 11.2, 10.6, 20, 1.04, 'Master Corvin', 0.56);
  p('enemy_coven_witch', 16.8, 10.6, -20, 1.04, 'Mother Sybille', 0.56);
  p('enemy_abbey_penitent', 10.4, 14.8, 25, 1.0, 'Crypt Oathbreaker Guard', 0.40);
  p('enemy_abbey_penitent', 17.6, 14.8, -25, 1.0, 'Crypt Oathbreaker Guard', 0.40);
  p('enemy_stone_gargoyle', 7.8, 9.6, 55, 1.04, 'West Choir Gargoyle', 0.40);
  p('enemy_crypt_ghoul', 20.2, 9.6, -55, 1.0, 'East Gallery Ghoul', 0.40);

  return {
    id: 'dungeon_crypt',
    name: 'Montaillou Sunken Crypt (Climax)',
    width: W,
    depth: H,
    chunkSize: 14,
    waterLevel: -2.0,
    height: Array.from(height),
    tileType: Array.from(tileType),
    instances,
    leyLines: [
      { id: 91, name: 'West Gallery Ley Conduit', from: [7.2, 2.2, 12.0], to: [14, 2.8, 8.6] },
      { id: 92, name: 'East Gallery Ley Conduit', from: [20.8, 2.2, 12.0], to: [14, 2.8, 8.6] },
      { id: 93, name: 'Convergence Conduit to Hollow Shepherd', from: [14, 2.8, 8.6], to: [14, 2.4, 11.6] },
    ],
  };
}

// ============================================================================
// REGION CAMERAS (SCENIC 3D IMMERSIVE ANGLES SHOWING MOUNTAINS & VALLEYS!)
// ============================================================================
const REGIONS = [
  {
    id: 'montaillou', zone: 'overworld', badge: 'Hub 1 • Mountain Village', accent: '#f59e0b',
    name: 'Montaillou & Hilltop Château', chunks: 'Chunks [5..7, 1..3]',
    cam: { x: 96, y: 7.4, z: 47, dist: 27, yaw: 0.22, pitch: 0.30 },
    summary: 'Terraced 14-cottage Pyrenean stone village nestled beneath snow-dusted peaks and the ruined Château de Montaillou perched high on a limestone crag. Sheep graze the autumn slopes while all seven ley-lines converge secretly above.',
    clues: 'Father Bernard guards the Parish Register at the upper rectory; Pierre tends his flock near the well; smoke drifts faintly from the château crypt grate.',
    futureNotes: ['Animated chimney woodsmoke plumes in runtime', 'Switchable interior cottage cutaway view'],
  },
  {
    id: 'hamlet_switchback', zone: 'overworld', badge: 'Mountain Descent', accent: '#d97706',
    name: 'Switchback Shepherd Hamlet', chunks: 'Chunks [5..6, 4]',
    cam: { x: 94, y: 4.8, z: 68, dist: 21, yaw: 0.42, pitch: 0.34 },
    summary: 'Winding cobbled switchbacks descending from Montaillou toward the pine gorge, dotted with stone toll cottages, wayside lantern shrines, grazing ewes, and a traveling caravan peddler.',
    clues: 'Peddlers report brigands taxing the King\'s Road down in the Whispering Pine Gorge.',
    futureNotes: ['Roadside stone mile-markers along the switchback'],
  },
  {
    id: 'shepherd_passes', zone: 'overworld', badge: 'Hearth-Stone #1', accent: '#a855f7',
    name: 'High Shepherd Passes', chunks: 'Chunks [1..3, 1..2]',
    cam: { x: 32, y: 8.8, z: 32, dist: 26, yaw: 0.42, pitch: 0.34 },
    summary: 'High alpine limestone amphitheater entered through a towering natural rock arch. Abandoned cheese bothies, stone sheepfolds, dire wolves, and a corrupted Cave Bear surround Hearth-Stone #1.',
    clues: 'A tarnished silver Montaillou parish key lies wedged in the stone\'s cairn.',
    futureNotes: ['Drifting high-altitude mountain mist sprites'],
  },
  {
    id: 'pine_crossroads', zone: 'overworld', badge: 'Hearth-Stone #2', accent: '#22c55e',
    name: 'Whispering Pine Crossroads', chunks: 'Chunks [5..7, 5..6]',
    cam: { x: 95, y: 2.8, z: 89, dist: 26, yaw: 0.32, pitch: 0.36 },
    summary: 'Deep rolling valley of Pyrenean pines and golden autumn birches where the King\'s Road meets the east-west valley trails. An overturned wine wagon offers tactical cover beneath a ruined high-ground shrine.',
    clues: 'Captain Reynaud\'s brigands carry antique Roman silver coins signed by "The Bell-Ringer".',
    futureNotes: ['Ambient forest birdsong & wind-swaying boughs'],
  },
  {
    id: 'valfoix', zone: 'overworld', badge: 'Hub 2 • Walled City', accent: '#38bdf8',
    name: 'Walled Market City of Valfoix', chunks: 'Chunks [4..7, 8..10]',
    cam: { x: 96, y: 1.8, z: 145, dist: 38, yaw: 0.24, pitch: 0.42 },
    summary: 'Sprawling Occitan trade city enclosed by 4 round bastion corner towers, 2 gatehouses, and 22 rampart walls beyond the Grand River Bridge. Home to 4 bustling market stalls, Golden Fleece Tavern, Master Guilhem\'s Forge, Apothecary, Bard, and Tribunal.',
    clues: 'Sergeant Arnaud logged a midnight Montaillou cart carrying heavy crates of raw silver past curfew.',
    futureNotes: ['Bustling city crowd ambient murmurs & forge hammer sparks'],
  },
  {
    id: 'wheat_farms', zone: 'overworld', badge: 'Hearth-Stone #3', accent: '#eab308',
    name: 'Golden Wheat Farms & Mill', chunks: 'Chunks [1..3, 8..10]',
    cam: { x: 43.5, y: 1.6, z: 143.5, dist: 32, yaw: -0.36, pitch: 0.38 },
    summary: 'Sunlit southwestern river valley checkered with golden wheat parcels, a 4-cottage Millers\' Hamlet, hay-wains & scarecrows, and the L\'Hers Countryside Watermill straddling the millstream.',
    clues: 'A smeared Coven Herbal Ledger matches Father Bernard\'s crisp Parish Register handwriting.',
    futureNotes: ['Rotating watermill wheel animation in Three.js'],
  },
  {
    id: 'river_shrine', zone: 'overworld', badge: 'Hearth-Stone #4', accent: '#06b6d4',
    name: 'Weeping River Shrine', chunks: 'Chunks [1..3, 5..6]',
    cam: { x: 31, y: 2.0, z: 89, dist: 28, yaw: 0.48, pitch: 0.36 },
    summary: 'Carved alpine gorge of L\'Hers River spanned by an arched stone bridge, ferryman\'s tollhouse & moored rowboat dock leading to the haunted Weeping River Sanctum.',
    clues: 'The Drowned Penitent\'s Locket proves the Seven Hearths are ancient ward locks, not altars.',
    futureNotes: ['Glowing violet-cyan water shader transition when cleansed'],
  },
  {
    id: 'silver_mines', zone: 'overworld', badge: 'Hearth-Stone #5 • Portal', accent: '#94a3b8',
    name: 'Old Roman Silver Mines (Surface)', chunks: 'Chunks [9..10, 9..10]',
    cam: { x: 160, y: 3.4, z: 156, dist: 27, yaw: -0.52, pitch: 0.36 },
    summary: 'Southeastern limestone quarry cliffs approached through a massive natural rock arch. Timber-shored mine portal, ore carts, glowing silver crystals, and risen Roman miners guard Hearth-Stone #5.',
    clues: 'Freshly mined Roman silver is funding the Coven and wiring the seven menhirs.',
    futureNotes: ['Glowing mine portal click transition into Karst Cavern'],
  },
  {
    id: 'sunken_abbey', zone: 'overworld', badge: 'Hearth-Stone #6', accent: '#f43f5e',
    name: 'Sunken Abbey of Sainte-Croix', chunks: 'Chunks [9..10, 5..6]',
    cam: { x: 161.2, y: 8.2, z: 97.2, dist: 28, yaw: -0.46, pitch: 0.38 },
    summary: 'Dramatic cliffside Gothic abbey ruin perched 7.4 units above the eastern valley, surrounded by autumn birches, cracked stone knight sarcophagi, an Awakened Stone Gargoyle, and Risen Penitents.',
    clues: 'Abbot Arnaut\'s Torn Chronicle reveals only Montaillou\'s Parish Seal can invert the Seventh Hearth.',
    futureNotes: ['Distant tolling bronze abbey bell audio zone'],
  },
  {
    id: 'watchtower_ridge', zone: 'overworld', badge: 'Hearth-Stone #7', accent: '#ec4899',
    name: 'Watchtower Ridge', chunks: 'Chunks [9..10, 1..2]',
    cam: { x: 163, y: 12.8, z: 32, dist: 26, yaw: -0.42, pitch: 0.34 },
    summary: 'Towering northeastern mountain spur overlooking the entire 192×192 province! Master Corvin channels blazing violet beacon fire straight across the high peaks into Château de Montaillou.',
    clues: 'From the ridge parapet, all seven converging ley-lines point directly home to Montaillou.',
    futureNotes: ['Animated rising violet beacon flame plume'],
  },
  {
    id: 'dungeon_mines', zone: 'dungeon_mines', badge: 'Dungeon 1 • 28×28', accent: '#64748b',
    name: 'Roman Silver Mines Cavern', chunks: 'Subterranean Zone A',
    cam: { x: 14, y: 0.9, z: 14, dist: 23, yaw: 0.35, pitch: 0.56 },
    summary: 'Flooded Diablo-style subterranean limestone cavern with glowing mineral pools, narrow stone bridge, ore minecarts, cyan karst crystals, Crypt Ghouls, Skeletal Miners, and Cavern Warlock.',
    clues: 'Subterranean silver veins conduct ley energy northward beneath the Pyrenees.',
    futureNotes: ['Dynamic torch flicker point-lights'],
  },
  {
    id: 'dungeon_crypt', zone: 'dungeon_crypt', badge: 'Climax • 28×28', accent: '#dc2626',
    name: 'Montaillou Sunken Crypt', chunks: 'Subterranean Zone B',
    cam: { x: 14, y: 0.9, z: 13, dist: 23, yaw: 0.28, pitch: 0.54 },
    summary: 'Vaulted limestone catacombs directly beneath Château de Montaillou: Black Hearth Ritual Altar, twin elevated choir galleries, Gothic sarcophagi cover, and The Hollow Shepherd climax encounter.',
    clues: 'Defeat The Hollow Shepherd to rekindle the Seven Hearths—or claim the Black Ember.',
    futureNotes: ['Floor convergence rune glow pulse'],
  },
];

const ASSET_MANIFEST = {
  wave1_2_existing: [
    'fantasy_knight', 'fantasy_mage', 'fantasy_ranger', 'fantasy_cleric', 'fantasy_rogue',
    'enemy_wicker_fiend', 'enemy_coven_witch', 'enemy_brigand', 'enemy_dire_wolf',
    'enemy_skeletal_miner', 'enemy_coven_acolyte',
    'npc_villager_man', 'npc_villager_woman', 'npc_village_priest', 'npc_inquisitor', 'npc_blacksmith',
    'terrain_cottage', 'terrain_watermill', 'terrain_city_gate', 'terrain_hearth_stone',
    'terrain_stone_bridge', 'terrain_ruined_shrine', 'terrain_pine_cluster',
    'terrain_oak_wheat', 'terrain_road_signpost', 'terrain_mine_entrance',
  ],
  wave3_new_from_world_audit: [
    'terrain_chateau_ruin', 'terrain_abbey_cloister', 'terrain_watchtower',
    'terrain_tavern_inn', 'terrain_stone_well', 'terrain_city_wall', 'terrain_boulder_outcrop',
    'enemy_river_wraith', 'enemy_abbey_penitent', 'enemy_coven_warlock',
    'npc_city_guard', 'npc_tavern_keeper',
    'terrain_market_stall', 'terrain_city_corner_tower', 'terrain_smithy_forge', 'terrain_bounty_board',
    'terrain_merchant_wagon', 'terrain_camp_tent', 'terrain_hay_cart', 'terrain_stone_shrine_wayside',
    'terrain_loot_chest', 'terrain_abbey_graves', 'terrain_mine_cart_crystals', 'terrain_crypt_altar',
    'terrain_autumn_birch', 'terrain_river_rowboat', 'terrain_cliff_arch',
    'enemy_wild_boar', 'enemy_mountain_bear', 'npc_sheep_flock',
    'enemy_brigand_archer', 'enemy_crypt_ghoul', 'enemy_stone_gargoyle',
    'npc_apothecary', 'npc_bard_troubadour', 'npc_merchant_peddler',
  ],
  wave5_unique_buildings: [
    'bldg_maury_shepherd_ostal', 'bldg_parish_rectory', 'bldg_upper_weaver_ostal',
    'bldg_herbalist_ostal', 'bldg_woodcutter_cottage', 'bldg_southwest_ostal',
    'bldg_village_bakery', 'bldg_east_lane_ostal', 'bldg_southeast_ostal',
    'bldg_west_pasture_ostal', 'bldg_east_pasture_ostal',
    'bldg_switchback_ostal', 'bldg_tollkeeper_cottage', 'bldg_abandoned_shepherd_hut',
    'bldg_cheesemaker_bothy', 'bldg_forester_cabin', 'bldg_ferryman_tollhouse',
    'bldg_miller_farmhouse', 'bldg_tenant_farm_ostal', 'bldg_grain_barn',
    'bldg_west_field_farmhouse', 'bldg_wayside_west_house', 'bldg_wayside_east_house',
    'bldg_valfoix_carters_guildhall', 'bldg_valfoix_armorer_house', 'bldg_valfoix_counting_house',
    'bldg_valfoix_apothecary', 'bldg_valfoix_silk_weaver', 'bldg_valfoix_south_bakery',
    'bldg_valfoix_tribunal_courthouse', 'bldg_valfoix_chancellery', 'bldg_valfoix_watch_barracks',
    'bldg_weeping_river_sanctum', 'bldg_chapterhouse_dais',
  ],
  wave6_lived_in_world_and_dungeons: [
    'prop_stone_wall_hedge', 'prop_timber_fence_pen', 'prop_street_lantern_bench',
    'prop_crates_barrels_cluster', 'prop_laundry_garden_patch', 'prop_town_fountain_plaza',
    'prop_woodpile_shed', 'prop_medieval_cart_ox', 'prop_haystack_pitchfork',
    'prop_tavern_tables_patio', 'prop_livestock_chickens_pigs', 'prop_flowerbed_shrub_planter',
    'prop_wildflower_bush_cluster', 'prop_fallen_log_stump', 'prop_stone_milestone_cairn',
    'prop_campfire_traveler', 'prop_wooden_dock_pier', 'prop_stone_retaining_steps',
    'prop_mine_timber_support', 'prop_mine_rail_track', 'prop_mine_ore_vein',
    'prop_crypt_pillar_brazier', 'prop_crypt_wall_alcove', 'prop_crypt_iron_gate',
    'prop_crypt_chandelier_brazier', 'prop_dungeon_rubble_bones',
  ],
  wave7_concept_art_architectural_kits: [
    'kit_retaining_wall_straight', 'kit_retaining_wall_curved', 'kit_stone_staircase_wide',
    'kit_limestone_cliff_face', 'kit_limestone_cave_den', 'kit_cliff_crypt_grate',
    'kit_toll_gatehouse_arch', 'kit_city_wall_catwalk', 'kit_city_wall_stairs',
    'kit_market_stall_green', 'kit_market_stall_blue', 'kit_watch_chapel_knoll',
    'kit_palisade_wall_gate', 'kit_palisade_corner', 'kit_spike_barricade',
    'kit_standing_stone_ring', 'kit_wheat_field_patch', 'kit_blight_briar_patch',
    'kit_mill_waterfall_weir', 'kit_river_cascade_falls', 'kit_stepping_stone_ford',
    'kit_weeping_willow_tree', 'kit_quarry_winch_crane', 'kit_mine_scaffolding_chute',
    'kit_abbey_cloister_arcade', 'kit_abbey_rose_window_wall', 'kit_iron_cemetery_fence',
    'kit_ridge_parapet_wall', 'dng_mine_cavern_wall_straight', 'dng_mine_cavern_wall_adit',
    'dng_mine_cavern_corner', 'dng_mine_rail_curve_switch', 'dng_mine_roman_colonnade',
    'dng_crypt_wall_gallery', 'dng_crypt_gallery_stairs', 'dng_crypt_rose_apse',
    'dng_crypt_south_gate_wall', 'dng_crypt_ritual_floor_dais', 'dng_crypt_chained_pillar',
  ],
  wave8_pyrenean_botanical_trees_and_foliage: [
    'tree_alpine_cypress', 'tree_crimson_maple', 'tree_ancient_gnarled_oak',
    'tree_snow_dusted_spruce', 'tree_blossoming_apple_orchard', 'tree_tall_larch_gold',
    'tree_beech_canopy', 'tree_windswept_crag_pine', 'tree_blighted_deadwood',
    'tree_young_birch_sapling_grove', 'foliage_berry_hawthorn_bush', 'foliage_lavender_herb_patch',
    'foliage_wild_rose_thicket', 'foliage_woodland_fern_moss_cluster', 'foliage_sunlit_meadow_wildflowers',
    'foliage_river_reeds_lilies',
  ],
  wave9_pyrenean_geological_rocks: [
    'rock_limestone_spire_crag', 'rock_jagged_slate_ridge', 'rock_snow_capped_alpine_tor',
    'rock_overhanging_ledge_shelter', 'rock_split_cleft_boulder', 'rock_mossy_forest_boulders',
    'rock_river_gorge_slabs', 'rock_scree_talus_pile', 'rock_flat_stepping_outcrop',
    'rock_silver_vein_quarry_crag',
  ],
  future_milestone2_wishlist: [
    { id: 'fx_chimney_smoke', cat: 'Runtime VFX', where: 'Montaillou & Valfoix Roofs', why: 'Soft animated hearth smoke plumes rising from cottage chimneys in Three.js' },
    { id: 'fx_river_mist', cat: 'Runtime VFX', where: 'Weeping River Shrine', why: 'Drifting glowing violet-teal river mist particles over shallow ford tiles' },
    { id: 'prop_tavern_interior', cat: 'Interior Cutaway', where: 'Golden Fleece Tavern', why: 'Optional cutaway roof mode for indoor hearth-side tavern dialogue' },
    { id: 'enemy_corrupted_stag', cat: 'Elite Beast', where: 'Whispering Pine Woods', why: 'Antlered corrupted mountain hart roaming deep forest clearings' },
  ],
};

const overworld = buildOverworld();
const dungeonMines = buildSilverMineDungeon();
const dungeonCrypt = buildSunkenCrypt();

const regionCounts = {};
for (const z of [overworld, dungeonMines, dungeonCrypt]) {
  for (const inst of z.instances) {
    const r = inst.region;
    if (!regionCounts[r]) regionCounts[r] = { total: 0, terrain: 0, enemies: 0, npcs: 0, heroes: 0, items: [] };
    const rc = regionCounts[r];
    rc.total++;
    if (inst.asset.startsWith('terrain_') || inst.asset.startsWith('bldg_') || inst.asset.startsWith('prop_') || inst.asset.startsWith('kit_') || inst.asset.startsWith('dng_') || inst.asset.startsWith('tree_') || inst.asset.startsWith('foliage_') || inst.asset.startsWith('rock_')) rc.terrain++;
    else if (inst.asset.startsWith('enemy_')) rc.enemies++;
    else if (inst.asset.startsWith('npc_')) rc.npcs++;
    else if (inst.asset.startsWith('fantasy_')) rc.heroes++;
    if (inst.label) rc.items.push({ asset: inst.asset, label: inst.label });
  }
}

const worldData = {
  version: '0.3-montaillou-192x192-pyrenees',
  generatedAt: new Date().toISOString(),
  zones: {
    overworld,
    dungeon_mines: dungeonMines,
    dungeon_crypt: dungeonCrypt,
  },
  regions: REGIONS.map((r) => ({ ...r, placed: regionCounts[r.id] || { total: 0, terrain: 0, enemies: 0, npcs: 0, heroes: 0, items: [] } })),
  assetManifest: ASSET_MANIFEST,
};

fs.writeFileSync(OUT_FILE, JSON.stringify(worldData), 'utf8');

const assetSet = new Set();
let totalInst = 0;
let maxH = 0;
for (const v of overworld.height) if (v > maxH) maxH = v;
for (const z of [overworld, dungeonMines, dungeonCrypt]) {
  totalInst += z.instances.length;
  for (const i of z.instances) assetSet.add(i.asset);
}
console.log(`WORLD_192_OK: ${totalInst} placed instances (Overworld=${overworld.instances.length}, Mines=${dungeonMines.instances.length}, Crypt=${dungeonCrypt.instances.length}) | maxMountainPeak=${maxH.toFixed(1)}u | uniqueAssets=${assetSet.size} -> ${OUT_FILE}`);
