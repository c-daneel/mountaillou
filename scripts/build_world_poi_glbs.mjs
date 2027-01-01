/**
 * Montaillou — 16 Interactive World & Interior POI 3D GLB Builder (Artisanal v2)
 * ------------------------------------------------------------------------------
 * Generates all 16 concept-art-faithful, hygiene-verified (0 Z-fighting, 0 floating
 * islands, 0 degenerate tris, grounded y = 0) vertex-colored GLBs in `models/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { PoiGlbBuilder } from './poi_art_helpers.mjs';
import { POI_BUILDERS_1_8 } from './poi_builders_1_8.mjs';
import { POI_BUILDERS_9_16 } from './poi_builders_9_16.mjs';

const ROOT = path.resolve('D:/Montaillou');
const MODELS_DIR = path.join(ROOT, 'models');
const ALL_POIS = { ...POI_BUILDERS_1_8, ...POI_BUILDERS_9_16 };

fs.mkdirSync(MODELS_DIR, { recursive: true });
for (const [name, fn] of Object.entries(ALL_POIS)) {
  const b = new PoiGlbBuilder();
  fn(b);
  const out = path.join(MODELS_DIR, `${name}.glb`);
  const info = b.writeGlb(out);
  console.log(`BUILT ${name}.glb | tris=${info.tris} | min=[${info.min.join(',')}] | max=[${info.max.join(',')}]`);
}
console.log(`BUILD_WORLD_POI_GLBS_OK (${Object.keys(ALL_POIS).length} models)`);
