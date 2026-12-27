import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUITES = [
  'test_codebase_health.mjs',
  'test_systems_and_data.mjs',
  'test_world_and_physics.mjs',
];

let failed = 0;
const t0 = Date.now();
console.log('=== Montaillou: The Seven Hearths — Regression Test Harness ===\n');

for (const suite of SUITES) {
  const full = path.join(__dirname, suite);
  console.log(`▶ Running ${suite}...`);
  const res = spawnSync(process.execPath, [full], { stdio: 'inherit', cwd: path.resolve(__dirname, '..') });
  if (res.status !== 0) {
    failed++;
    console.error(`✖ ${suite} FAILED (exit ${res.status})\n`);
  } else {
    console.log(`✔ ${suite} PASSED\n`);
  }
}

const sec = ((Date.now() - t0) / 1000).toFixed(2);
if (failed > 0) {
  console.error(`=== REGRESSION SUITE FAILED: ${failed}/${SUITES.length} suites failed (${sec}s) ===`);
  process.exit(1);
}
console.log(`=== ALL ${SUITES.length} REGRESSION SUITES PASSED (${sec}s) ===`);
