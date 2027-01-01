import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// 1. Line-count ceiling & anti-minification sanity
check('src/ total line count <= 20,500 and zero minification', () => {
  const srcFiles = walk(path.join(ROOT, 'src')).filter((f) => /\.(ts|css)$/.test(f));
  let totalLines = 0, totalChars = 0, maxLineLen = 0, maxFile = '';
  for (const f of srcFiles) {
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    totalLines += lines.length;
    for (const l of lines) {
      totalChars += l.length;
      if (l.length > maxLineLen) { maxLineLen = l.length; maxFile = path.relative(ROOT, f); }
    }
  }
  const avgLen = totalChars / Math.max(1, totalLines);
  assert.ok(totalLines <= 20500, `src/ lines ${totalLines} exceeds ceiling 20500`);
  assert.ok(avgLen <= 95, `Average line length ${avgLen.toFixed(1)} suggests minification`);
  assert.ok(maxLineLen <= 500, `Max line length ${maxLineLen} in ${maxFile} exceeds readable cap 500`);
  console.log(`         src/ = ${totalLines} lines, avg=${avgLen.toFixed(1)} chars, max=${maxLineLen}`);
});

// 2. Zero dead CSS class selectors in src/styles/app.css
check('Zero dead CSS class selectors in src/styles/app.css', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\{[^}]*\}/g, '{}');
  const classes = new Set();
  for (const m of css.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)) classes.add(m[1]);

  const tsAndHtml = [
    ...walk(path.join(ROOT, 'src')).filter((f) => f.endsWith('.ts')),
    path.join(ROOT, 'index.html'),
  ].map((f) => fs.readFileSync(f, 'utf8')).join('\n');

  const dynamicPrefixes = ['combat-prompt-', 'callout-', 'tone-', 'rarity-', 'inv-art-', 'load-tier-'];
  const dead = [];
  for (const cls of classes) {
    if (tsAndHtml.includes(cls)) continue;
    if (dynamicPrefixes.some((p) => cls.startsWith(p))) continue;
    dead.push(cls);
  }
  assert.deepEqual(dead, [], `Found dead CSS classes in app.css: ${dead.join(', ')}`);
  console.log(`         Verified ${classes.size} CSS classes in app.css — 0 dead`);
});

// 3. Single canonical computeSnappedY (Bug #6 lock)
check('computeSnappedY defined only in WorldPhysics.ts and imported by WorldStreamer.ts (Bug #6)', () => {
  const phys = fs.readFileSync(path.join(ROOT, 'src/world/WorldPhysics.ts'), 'utf8');
  const stream = fs.readFileSync(path.join(ROOT, 'src/engine/WorldStreamer.ts'), 'utf8');
  assert.ok(/export function computeSnappedY\b/.test(phys), 'WorldPhysics.ts must export computeSnappedY');
  assert.ok(!/function computeSnappedY\b/.test(stream), 'WorldStreamer.ts must NOT duplicate computeSnappedY');
  assert.ok(/import\s+\{[^}]*\bcomputeSnappedY\b[^}]*\}\s+from\s+['"]\.\.\/world\/WorldPhysics['"]/.test(stream), 'WorldStreamer.ts must import computeSnappedY');
});

// 4. Every world_data.json & InteriorZones model exists in models/*.glb + footprints.ts
check('All world_data.json and InteriorZones model assets exist in models/*.glb and footprints.ts', () => {
  const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'world/world_data.json'), 'utf8'));
  const footprintsSrc = fs.readFileSync(path.join(ROOT, 'src/world/footprints.ts'), 'utf8');
  const interiorSrc = fs.readFileSync(path.join(ROOT, 'src/engine/InteriorZones.ts'), 'utf8');

  const isProceduralActor = (a) => /^(fantasy_|npc_|enemy_|animal_)/.test(a);
  const usedModels = new Set();
  for (const zone of Object.values(world.zones)) {
    for (const inst of zone.instances ?? []) {
      if (inst.asset && !isProceduralActor(inst.asset)) usedModels.add(inst.asset);
    }
  }
  for (const m of interiorSrc.matchAll(/'(int_[a-z0-9_]+)'/g)) {
    if (m[1] !== 'int_bldg_') usedModels.add(m[1]);
  }

  const missingGlb = [];
  const missingFootprint = [];
  for (const asset of usedModels) {
    if (!fs.existsSync(path.join(ROOT, 'models', `${asset}.glb`))) missingGlb.push(asset);
    if (!asset.startsWith('int_') && !new RegExp(`\\b${asset}\\s*:`).test(footprintsSrc)) {
      missingFootprint.push(asset);
    }
  }
  assert.deepEqual(missingGlb, [], `Missing GLB files: ${missingGlb.join(', ')}`);
  assert.deepEqual(missingFootprint, [], `Missing footprint entries: ${missingFootprint.join(', ')}`);
  console.log(`         Verified ${usedModels.size} GLB models & footprints`);
});

// 5. Every ITEM_REGISTRY item icon exists on disk
check('All ITEM_REGISTRY items have PNG icons in textures/items/ and public/textures/items/', () => {
  const itemsSrc = fs.readFileSync(path.join(ROOT, 'src/data/items.ts'), 'utf8');
  const ids = [...new Set([
    ...[...itemsSrc.matchAll(/it\(\s*'([a-z0-9_]+)'/g)].map((m) => m[1]),
    ...[...itemsSrc.matchAll(/['"](arm_[a-z0-9_]+)['"]/g)].map((m) => m[1]),
  ])];
  assert.ok(ids.length >= 100, `Expected >= 100 items, found ${ids.length}`);
  const missing = ids.filter((id) => !fs.existsSync(path.join(ROOT, 'textures/items', `${id}.png`)));
  assert.deepEqual(missing, [], `Missing item PNGs: ${missing.join(', ')}`);
  console.log(`         Verified ${ids.length} item icons`);
});

// 6. All story_data.json dialogue/book/quest cross-references resolve cleanly
check('story_data.json dialogues, nodes, books, and quests cross-reference cleanly', () => {
  const story = JSON.parse(fs.readFileSync(path.join(ROOT, 'story/story_data.json'), 'utf8'));
  assert.ok(story.dialogues.length >= 22, `Expected >= 22 dialogues, got ${story.dialogues.length}`);
  assert.equal(story.books.length, 26, `Expected 26 books, got ${story.books.length}`);
  assert.equal(story.quests.length, 14, `Expected 14 quests, got ${story.quests.length}`);
  const broken = [];
  for (const d of story.dialogues) {
    if (!d.nodes[d.startNode]) broken.push(`${d.id}: missing startNode ${d.startNode}`);
    for (const [nid, node] of Object.entries(d.nodes)) {
      for (const ch of node.choices ?? []) {
        if (ch.next && !d.nodes[ch.next]) broken.push(`${d.id}.${nid} -> missing ${ch.next}`);
      }
    }
  }
  assert.deepEqual(broken, [], `Broken dialogue node links: ${broken.join('; ')}`);
  const dlgSrc = fs.readFileSync(path.join(ROOT, 'src/systems/DialogueSystem.ts'), 'utf8');
  const bookIds = new Set(story.books.map((b) => b.id));
  const missingBooks = [...dlgSrc.matchAll(/'(book_[a-z0-9_]+)'/g)].map((m) => m[1]).filter((id) => !bookIds.has(id));
  assert.deepEqual(missingBooks, [], `DialogueSystem references unknown books: ${missingBooks.join(', ')}`);
  console.log(`         Verified ${story.dialogues.length} dialogues, ${story.books.length} books, ${story.quests.length} quests`);
});

// 7. All soundtrack_manifest.json MP3 files exist on disk
check('All soundtrack_manifest.json audio tracks exist on disk', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/soundtrack_manifest.json'), 'utf8'));
  assert.ok(manifest.tracks.length >= 10, `Expected >= 10 soundtrack tracks, got ${manifest.tracks.length}`);
  const missing = [];
  for (const tr of manifest.tracks) {
    const rel = (tr.file || '').replace(/^\.\//, '');
    if (!fs.existsSync(path.join(ROOT, 'public', rel))) missing.push(rel);
  }
  assert.deepEqual(missing, [], `Missing soundtrack MP3s in public/: ${missing.join(', ')}`);
  console.log(`         Verified ${manifest.tracks.length} soundtrack MP3 tracks`);
});

// 8. Clean CI asset sync & git-tracking parity lock (prevents world=404 or missing dist assets on GitHub Pages)
check('sync_public.mjs copies all 3 data JSONs and every non-draco public/ asset is git-tracked', () => {
  const syncSrc = fs.readFileSync(path.join(ROOT, 'scripts/sync_public.mjs'), 'utf8');
  for (const required of ['world_data.json', 'story_data.json', 'soundtrack_manifest.json']) {
    assert.ok(syncSrc.includes(required), `scripts/sync_public.mjs must explicitly sync ${required}`);
    const pubFile = path.join(ROOT, 'public/data', required);
    assert.ok(fs.existsSync(pubFile) && fs.statSync(pubFile).size > 100, `Missing or empty ${pubFile}`);
  }
  const tracked = new Set(
    execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
      .trim()
      .split(/\r?\n/)
      .map((s) => s.replace(/\\/g, '/'))
  );
  const pubFiles = walk(path.join(ROOT, 'public')).map((f) => path.relative(path.join(ROOT, 'public'), f).replace(/\\/g, '/'));
  const untrackedSources = [];
  for (const rel of pubFiles) {
    if (rel.startsWith('draco/')) continue;
    let srcRel = rel;
    if (rel === 'data/world_data.json') srcRel = 'world/world_data.json';
    else if (rel === 'data/story_data.json') srcRel = 'story/story_data.json';
    else if (rel === 'data/locales_data.json') srcRel = 'story/locales_data.json';
    else if (rel === 'data/soundtrack_manifest.json') srcRel = 'audio/tracks/soundtrack_manifest.json';
    else if (rel.startsWith('audio/')) srcRel = `audio/mp3/${rel.slice('audio/'.length)}`;
    if (!tracked.has(srcRel)) untrackedSources.push(`${rel} -> ${srcRel}`);
  }
  assert.deepEqual(untrackedSources, [], `public/ files whose source is NOT git-tracked (will 404 on CI): ${untrackedSources.join(', ')}`);
  console.log(`         Verified all ${pubFiles.length} public/ assets have git-tracked/CI sources`);
});

// 9. Camera controls, follow-on-move toggle, and 3D party member picking locks
check('Camera follow-on-move setting/HUD buttons and 3D party member picking are wired', () => {
  const typesSrc = fs.readFileSync(path.join(ROOT, 'src/core/types.ts'), 'utf8');
  const gsSrc = fs.readFileSync(path.join(ROOT, 'src/core/gameState.ts'), 'utf8');
  const setSrc = fs.readFileSync(path.join(ROOT, 'src/ui/SettingsView.ts'), 'utf8');
  const hudSrc = fs.readFileSync(path.join(ROOT, 'src/ui/HudView.ts'), 'utf8');
  const streamSrc = fs.readFileSync(path.join(ROOT, 'src/engine/WorldStreamer.ts'), 'utf8');
  const explSrc = fs.readFileSync(path.join(ROOT, 'src/engine/ExplorationController.ts'), 'utf8');
  const combSrc = fs.readFileSync(path.join(ROOT, 'src/engine/CombatController.ts'), 'utf8');
  assert.ok(typesSrc.includes('cameraFollowOnMove'), 'types.ts missing cameraFollowOnMove');
  assert.ok(gsSrc.includes('cameraFollowOnMove: true'), 'gameState.ts missing default cameraFollowOnMove');
  assert.ok(setSrc.includes('toggle-cam-follow-btn'), 'SettingsView.ts missing toggle-cam-follow-btn');
  assert.ok(hudSrc.includes('hud-cam-follow-btn') && hudSrc.includes('combat-cam-follow-btn'), 'HudView.ts missing top-bar cam-follow toggle buttons');
  assert.ok(streamSrc.includes('heroHitProxies') && streamSrc.includes("entityKind: 'hero'"), 'WorldStreamer.ts missing 3D hero hit proxies');
  assert.ok(explSrc.includes("pick.kind === 'hero'") && combSrc.includes("pick.kind === 'hero'"), 'Exploration/Combat controllers missing hero click handling');
  console.log('         Verified cameraFollowOnMove setting/HUD controls & 3D party picking');
});

// 10. Live GPU-skinned hover outline & zero-lag end-of-frame sync lock
check('Live hover outlines use GPU SkinnedMesh binding & sync after animation/camera before render', () => {
  const streamSrc = fs.readFileSync(path.join(ROOT, 'src/engine/WorldStreamer.ts'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(streamSrc.includes('smoothOutlineGeos = new WeakMap') && streamSrc.includes('syncHoverOutline('), 'WorldStreamer missing GPU live outline cache/sync');
  assert.ok(streamSrc.includes('bind(sm.skeleton, sm.bindMatrix)'), 'WorldStreamer live outlines must bind directly to live SkinnedMesh skeleton');
  const iAnim = mainSrc.indexOf('characterAnimator.update('), iCam = mainSrc.indexOf('sceneMgr.updateCamera(');
  const iSync = mainSrc.indexOf('streamer.syncHoverOutline('), iRen = mainSrc.indexOf('sceneMgr.render(');
  assert.ok(iAnim > 0 && iCam > iAnim && iSync > iCam && iRen > iSync, 'main.ts must sync hover outlines after characterAnimator + camera and before render');
});

console.log(`  Summary: ${passed} codebase health checks passed.`);
