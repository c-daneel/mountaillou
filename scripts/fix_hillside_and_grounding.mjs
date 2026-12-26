import fs from 'node:fs';

const WORLD_PATH = 'D:\\Montaillou\\world\\world_data.json';
const world = JSON.parse(fs.readFileSync(WORLD_PATH, 'utf8'));
const ow = world.zones.overworld;
const W = ow.width;
const D = ow.depth;

function getH(x, z) {
  const fx = Math.max(0, Math.min(W - 1.001, x));
  const fz = Math.max(0, Math.min(D - 1.001, z));
  const x0 = Math.floor(fx), z0 = Math.floor(fz);
  const tx = fx - x0, tz = fz - z0;
  const h00 = ow.height[z0 * W + x0];
  const h10 = ow.height[z0 * W + x0 + 1];
  const h01 = ow.height[(z0 + 1) * W + x0];
  const h11 = ow.height[(z0 + 1) * W + x0 + 1];
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
}

// 1. Heal the old Sunken Crypt box-cut notch & artificial 10.9 spikes on Montaillou North Hillside
//    (x in 83..109, z in 30..37) into a smooth, natural alpine slope climbing from 8.2 (z=38) -> 13.8 (z=30)!
for (let z = 31; z <= 37; z++) {
  const t = (38 - z) / 8; // 0 at z=38 (8.2) -> 1 at z=30 (13.8)
  // Smooth ease-in-out alpine hillside ramp
  const smoothT = t * t * (3 - 2 * t);
  const targetSlope = 8.2 + (13.8 - 8.2) * (0.65 * t + 0.35 * smoothT);
  for (let x = 83; x <= 109; x++) {
    // Soft horizontal blend into existing flanks at x=83..86 and x=106..109
    let wx = 1.0;
    if (x < 87) wx = (x - 82) / 5;
    else if (x > 105) wx = (110 - x) / 5;
    wx = Math.max(0, Math.min(1, wx));
    // Gentle organic undulation (+/- 0.14m max, never spiky)
    const ripple = Math.sin(x * 0.42 + z * 0.31) * 0.12;
    const oldH = ow.height[z * W + x];
    const newH = oldH * (1 - wx) + (targetSlope + ripple) * wx;
    ow.height[z * W + x] = Math.round(newH * 100) / 100;

    // Clean leftover scar tiles inside the healed hillside meadow (preserve trail tileType 5!)
    const idx = z * W + x;
    if (ow.tileType[idx] === 7 && z >= 33 && z <= 36 && x >= 88 && x <= 104) {
      ow.tileType[idx] = 1; // grassy alpine slope
    }
  }
}

// 2. Seat Montaillou North Hillside arch & flanking rocks cleanly along natural contours!
const updates = [
  // [9] Château Switchback Rock Arch: straddles the dirt trail cleanly east-west (both legs at same elevation!)
  [9, { x: 91.0, z: 35.8, yaw: 0.06, scale: 1.08 }],
  // [7] Château Hillside West Talus: tucked beside west pillar on smooth ground
  [7, { x: 86.4, z: 35.6, yaw: 0.25, scale: 0.98 }],
  // [8] Château Hillside Bedrock Shelf: smooth east slope
  [8, { x: 100.8, z: 35.8, yaw: -0.22, scale: 0.98 }],
  // [2] Mossy Crag: mid-hillside
  [2, { x: 96.4, z: 33.4, yaw: 0.25, scale: 1.04 }],
  // [3] West Limestone Spire: seated solidly on upper-west slope
  [3, { x: 86.2, z: 31.8, yaw: 0.28, scale: 1.08 }],
  // [4] East Overhanging Ledge: seated solidly on upper-east slope
  [4, { x: 103.2, z: 32.0, yaw: -0.35, scale: 1.08 }],
  // [6] East Split Cleft: smooth east flank
  [6, { x: 107.4, z: 33.4, yaw: -0.45, scale: 1.05 }],
  // [479] Mossy Abbey Timber: move off 5m river-cliff drop onto open flat 7.4m Abbey meadow!
  [479, { x: 164.2, z: 82.8, yaw: 0.49, scale: 0.95 }],
  // [267] Upper Gorge Riverbank Slabs: nudge 1.8m inland onto flat 3.3m riverbank ledge!
  [267, { x: 43.6, z: 83.2, yaw: 0.22, scale: 1.06 }],
  // [500] Watchtower Ridge Natural Arch: nudge 1.2m north onto flat 12.2m ridge plateau!
  [500, { x: 155.2, z: 41.0, yaw: 0.18, scale: 1.15 }],
  // [142] Shepherd Passes East Trail Limestone Arch: align along NW-SE contour so both pillars sit level!
  [142, { x: 56.0, z: 39.0, yaw: 0.65, scale: 1.12 }],
  // [186] Chapel Sniper Crossbowman: step cleanly out of the bottom stairs of Watch-Chapel Knoll!
  [186, { x: 89.2, z: 86.0, yaw: 0.61, scale: 1.00 }],
  // [315, 318, 323, 326] Keep Valfoix City Wall Stairs in their exact modular wall slots (zero wall gaps!),
  // and nudge adjacent courtyard cottages [351] & [384] slightly inward so stair railings clear roofs cleanly!
  [315, { x: 87.8, z: 132.0, yaw: 3.14, scale: 1.00 }],
  [318, { x: 104.2, z: 132.0, yaw: 3.14, scale: 1.00 }],
  [323, { x: 87.8, z: 166.0, yaw: 0.00, scale: 1.00 }],
  [326, { x: 104.2, z: 166.0, yaw: 0.00, scale: 1.00 }],
  [351, { x: 91.2, z: 137.4, yaw: 0.10, scale: 1.00 }],
  [384, { x: 90.0, z: 159.4, yaw: 3.05, scale: 1.00 }],
];

// Tuck the cobble terrain slope at z=44 cleanly UNDERNEATH Montaillou Upper Terrace Staircase [31] (x=96, z=44.4)
// so the ground NEVER pokes up through the top stone steps!
for (const [gx, hVal] of [[94, 7.35], [95, 7.00], [96, 6.95], [97, 7.00], [98, 7.35]]) {
  ow.height[44 * W + gx] = hVal;
}
if (ow.instances[31] && ow.instances[31].asset === 'kit_stone_staircase_wide') {
  ow.instances[31].y = 6.62;
}

for (const [idx, patch] of updates) {
  const inst = ow.instances[idx];
  if (!inst) continue;
  Object.assign(inst, patch);
  inst.y = Math.round(getH(inst.x, inst.z) * 100) / 100;
}

// Re-sync stored y for every prop on the smoothed Montaillou hillside
for (const inst of ow.instances) {
  if (inst.x >= 82 && inst.x <= 110 && inst.z >= 30 && inst.z <= 38) {
    if (inst.asset !== 'kit_retaining_wall_straight' && inst.asset !== 'kit_stone_staircase_wide') {
      inst.y = Math.round(getH(inst.x, inst.z) * 100) / 100;
    }
  }
}

fs.writeFileSync(WORLD_PATH, JSON.stringify(world));
console.log('FIXED_HILLSIDE_AND_GROUNDING_OK');
