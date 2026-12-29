/**
 * Generates canonical Seed #1308 (or custom --seed=N) procedural Pyrenean overworld
 * using the EXACT same TypeScript ProceduralWorldGenerator.ts bundled into the browser,
 * builds all 8 expansive 90×90 Hearth & Convergence dungeons via scripts/build_dungeons.mjs,
 * and writes to world/world_data.json and public/data/world_data.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { buildAllDungeons } from './build_dungeons.mjs';

const ROOT = 'D:/Montaillou';
const argSeed = process.argv.find((a) => a.startsWith('--seed='));
const seed = argSeed ? Number(argSeed.split('=')[1]) : 1308;

const bundled = await build({
  stdin: {
    contents: `export { generateProceduralOverworld } from './src/world/ProceduralWorldGenerator.ts';
export { getZonePhysics } from './src/world/WorldPhysics.ts';
export { packZoneTerrain } from './src/world/worldMath.ts';`,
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
const { generateProceduralOverworld, getZonePhysics, packZoneTerrain } = await import(`file:///${tmpModPath.replace(/\\/g, '/')}`);

const worldPath = path.join(ROOT, 'world/world_data.json');
const existing = JSON.parse(fs.readFileSync(worldPath, 'utf8'));

const t0 = Date.now();
const dungeons = buildAllDungeons(getZonePhysics);
const freshWorld = generateProceduralOverworld(seed, {
  zones: dungeons.zones,
  dungeonRegions: dungeons.regions,
  assetManifest: existing.assetManifest,
});
const elapsedMs = Date.now() - t0;

const ow = freshWorld.zones.overworld;
if (ow && ow.height?.length >= ow.width * ow.depth) {
  ow.packedTerrain = packZoneTerrain(ow.height, ow.tileType, ow.width, ow.depth);
  ow.height = [];
  ow.tileType = [];
}
const json = JSON.stringify(freshWorld);
fs.writeFileSync(worldPath, json);
fs.writeFileSync(path.join(ROOT, 'public/data/world_data.json'), json);
fs.unlinkSync(tmpModPath);

console.log(
  `GENERATED_WORLD_OK: seed=${freshWorld.seed} time=${elapsedMs}ms owInst=${freshWorld.zones.overworld.instances.length} dungeons=${Object.keys(dungeons.zones).length} size=${(json.length / 1024 / 1024).toFixed(2)}MB`
);
console.log(`DUNGEONS: ${dungeons.stats.join(' | ')}`);
