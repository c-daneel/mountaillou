/**
 * Generates canonical Seed #1308 (or custom --seed=N) procedural Pyrenean overworld
 * using the EXACT same TypeScript ProceduralWorldGenerator.ts bundled into the browser,
 * preserving handcrafted dungeon_mines & dungeon_crypt, and writes to world/world_data.json
 * and public/data/world_data.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const ROOT = 'D:/Montaillou';
const argSeed = process.argv.find((a) => a.startsWith('--seed='));
const seed = argSeed ? Number(argSeed.split('=')[1]) : 1308;

// Bundle ProceduralWorldGenerator.ts + InteriorZones.ts in-memory with esbuild (already installed via Vite!)
const bundled = await build({
  entryPoints: [path.join(ROOT, 'src/world/ProceduralWorldGenerator.ts')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node20',
});

const tmpModPath = path.join(ROOT, 'scripts/.tmp_proc_gen.mjs');
fs.writeFileSync(tmpModPath, bundled.outputFiles[0].text);
const { generateProceduralOverworld } = await import(`file:///${tmpModPath.replace(/\\/g, '/')}`);

// Preserve existing handcrafted subterranean dungeons & assetManifest from world/world_data.json (or backup)
const worldPath = path.join(ROOT, 'world/world_data.json');
const existing = JSON.parse(fs.readFileSync(worldPath, 'utf8'));

const t0 = Date.now();
const freshWorld = generateProceduralOverworld(seed, {
  dungeon_mines: existing.zones.dungeon_mines,
  dungeon_crypt: existing.zones.dungeon_crypt,
  dungeonRegions: existing.regions.filter((r) => r.zone !== 'overworld'),
  assetManifest: existing.assetManifest,
});
const elapsedMs = Date.now() - t0;

const json = JSON.stringify(freshWorld);
fs.writeFileSync(worldPath, json);
fs.writeFileSync(path.join(ROOT, 'public/data/world_data.json'), json);
fs.unlinkSync(tmpModPath);

console.log(
  `GENERATED_WORLD_OK: seed=${freshWorld.seed} time=${elapsedMs}ms instances=${freshWorld.zones.overworld.instances.length} pickups=${freshWorld.zones.overworld.pickups?.length} bridges=${freshWorld.zones.overworld.poiAnchors?.bridges.length} blocked=${freshWorld.zones.overworld.blockedTiles?.length} size=${(json.length / 1024 / 1024).toFixed(2)}MB`
);
