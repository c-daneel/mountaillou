/**
 * Generates canonical Seed #1308 (or custom --seed=N) procedural Pyrenean overworld
 * using the EXACT same TypeScript ProceduralWorldGenerator.ts bundled into the browser,
 * preserving handcrafted dungeon_mines & dungeon_crypt (with idempotent dungeon critters),
 * and writes to world/world_data.json and public/data/world_data.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT = 'D:/Montaillou';
const argSeed = process.argv.find((a) => a.startsWith('--seed='));
const seed = argSeed ? Number(argSeed.split('=')[1]) : 1308;

const bundled = await build({
  stdin: {
    contents: `export { generateProceduralOverworld } from './src/world/ProceduralWorldGenerator.ts';
export { getZonePhysics } from './src/world/WorldPhysics.ts';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node20',
});

const tmpModPath = path.join(ROOT, 'scripts/.tmp_proc_gen.mjs');
fs.writeFileSync(tmpModPath, bundled.outputFiles[0].text);
const { generateProceduralOverworld, getZonePhysics } = await import(`file:///${tmpModPath.replace(/\\/g, '/')}`);

const worldPath = path.join(ROOT, 'world/world_data.json');
const existing = JSON.parse(fs.readFileSync(worldPath, 'utf8'));

function populateDungeonCritters(zone, specs) {
  if (!zone?.instances) return zone;
  const cleaned = zone.instances.filter((i) => !i.asset.startsWith('animal_') && i.asset !== 'enemy_giant_spider' && i.asset !== 'enemy_plague_rat');
  const nextZone = { ...zone, instances: [...cleaned] };
  const phys = getZonePhysics(nextZone);
  const used = new Set(cleaned.filter((i) => i.asset.startsWith('enemy_') || i.asset.startsWith('npc_')).map((i) => `${Math.round(i.x)},${Math.round(i.z)}`));
  for (const [asset, x, z, yaw, label] of specs) {
    let pt = phys.isTileWalkable(x, z) ? { x, z } : phys.findNearestWalkablePoint(x, z, 4);
    if (used.has(`${pt.x},${pt.z}`)) {
      outer: for (let r = 1; r <= 3; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const tx = pt.x + dx, tz = pt.z + dz;
        if (!used.has(`${tx},${tz}`) && phys.isTileWalkable(tx, tz) && Math.hypot(tx - 14, tz - 22) >= 6) { pt = { x: tx, z: tz }; break outer; }
      }
    }
    used.add(`${pt.x},${pt.z}`);
    nextZone.instances.push({ asset, x: pt.x, y: +phys.groundH(pt.x, pt.z).toFixed(2), z: pt.z, yaw, scale: 1, region: zone.id, label });
  }
  return nextZone;
}

const dungeon_mines = populateDungeonCritters(existing.zones.dungeon_mines, [
  ['animal_town_rat', 11, 16, 0.6, 'Mine Tunnel Rat'],
  ['animal_town_rat', 17, 15, -0.8, 'Gallery Scuttling Rat'],
  ['animal_wood_spider', 12, 11, 0.4, 'Tunnel Spider'],
  ['enemy_plague_rat', 11, 14, 0.5, 'Blighted Mine Rat'],
  ['enemy_giant_spider', 17, 11, -0.7, 'Silver-Vein Web-Spinner'],
]);
const dungeon_crypt = populateDungeonCritters(existing.zones.dungeon_crypt, [
  ['animal_town_rat', 10, 15, 0.4, 'Catacomb Rat'],
  ['animal_wood_spider', 18, 15, -0.6, 'Crypt Web Spider'],
  ['enemy_plague_rat', 10, 13, 0.5, 'Plague Crypt Rat'],
  ['enemy_giant_spider', 18, 12, -0.5, 'Sunken Crypt Web-Spinner'],
]);

const t0 = Date.now();
const freshWorld = generateProceduralOverworld(seed, {
  dungeon_mines,
  dungeon_crypt,
  dungeonRegions: existing.regions.filter((r) => r.zone !== 'overworld'),
  assetManifest: existing.assetManifest,
});
const elapsedMs = Date.now() - t0;

const json = JSON.stringify(freshWorld);
fs.writeFileSync(worldPath, json);
fs.writeFileSync(path.join(ROOT, 'public/data/world_data.json'), json);
fs.unlinkSync(tmpModPath);

console.log(
  `GENERATED_WORLD_OK: seed=${freshWorld.seed} time=${elapsedMs}ms instances=${freshWorld.zones.overworld.instances.length} pickups=${freshWorld.zones.overworld.pickups?.length} bridges=${freshWorld.zones.overworld.poiAnchors?.bridges.length} size=${(json.length / 1024 / 1024).toFixed(2)}MB`
);
