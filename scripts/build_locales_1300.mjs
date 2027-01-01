import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_DATA_PAIRS } from './locales_1300/game_data_exact_1300.mjs';
import { POI_DIALOGUES_1300, POI_EXACT_PAIRS_1300 } from './locales_1300/poi_1300.mjs';
import { PATTERN_RULES, UI_EXACT_PAIRS } from './locales_1300/ui_and_patterns_1300.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(__dirname, 'locales_1300');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const story = readJson(path.join(ROOT, 'story', 'story_data.json'));
const world = readJson(path.join(ROOT, 'world', 'world_data.json'));
const sound = readJson(path.join(ROOT, 'audio', 'tracks', 'soundtrack_manifest.json'));

const books1 = readJson(path.join(SRC_DIR, 'books_part1_1300.json'));
const books2 = readJson(path.join(SRC_DIR, 'books_part2_1300.json'));
const dlgs1 = readJson(path.join(SRC_DIR, 'dialogues_part1_1300.json'));
const dlgs2 = readJson(path.join(SRC_DIR, 'dialogues_part2_1300.json'));
const meta = readJson(path.join(SRC_DIR, 'story_meta_1300.json'));
const worldLoc = readJson(path.join(SRC_DIR, 'world_exact_1300.json'));

function buildLang(lang) {
  const books = { ...books1[lang], ...books2[lang] };
  const dialogues = { ...dlgs1[lang], ...dlgs2[lang].dialogues, ...POI_DIALOGUES_1300[lang] };
  const bgDialogues = { ...dlgs2[lang].bgDialogues };
  const quests = { ...meta[lang].quests };
  const bestiary = { ...meta[lang].bestiary };
  const banter = { ...meta[lang].banter };
  const tracks = { ...meta[lang].tracks };
  const mapShortLabels = { ...worldLoc[lang].mapShortLabels };

  const exact = { ...worldLoc[lang].exact };
  for (const [en, enm, oci] of [...GAME_DATA_PAIRS, ...UI_EXACT_PAIRS, ...POI_EXACT_PAIRS_1300]) {
    exact[en] = lang === 'enm' ? enm : oci;
  }

  // Propagate structured titles, clues, rewards & track titles into `exact` so dynamic toasts/banners match 1:1
  for (const q of story.quests) {
    const tq = quests[q.id];
    if (!tq) continue;
    exact[q.title] = tq.title;
    if (q.type && tq.type) exact[q.type] = tq.type;
  }
  for (const b of story.books) {
    const tb = books[b.id];
    if (!tb) continue;
    exact[b.title] = tb.title;
  }
  for (const tr of sound.tracks) {
    const tt = tracks[tr.id];
    if (!tt) continue;
    exact[tr.title] = tt.title;
  }
  for (const d of story.dialogues) {
    const td = dialogues[d.id];
    if (!td) continue;
    exact[d.npcName] = td.npcName;
    for (const [nid, node] of Object.entries(d.nodes)) {
      const tn = td.nodes?.[nid];
      if (!tn) continue;
      if (node.clue && tn.clue) {
        exact[node.clue] = tn.clue;
        if (node.clue.length > 68) exact[node.clue.slice(0, 68)] = tn.clue.slice(0, 68);
      }
      node.choices.forEach((ch, idx) => {
        const tc = tn.choices?.[idx];
        if (!tc) return;
        if (ch.clue && tc.clue) {
          exact[ch.clue] = tc.clue;
          if (ch.clue.length > 68) exact[ch.clue.slice(0, 68)] = tc.clue.slice(0, 68);
        }
        if (ch.reward && tc.reward) exact[ch.reward] = tc.reward;
      });
    }
  }
  // Also ensure every background NPC name has its title & location translated if needed
  for (const [k, v] of Object.entries(story.bgDialogues || {})) {
    const tv = bgDialogues[k];
    if (tv && v[0] && tv[0] && !exact[v[0]]) exact[v[0]] = tv[0];
  }

  const patterns = PATTERN_RULES.map(([re, enmTpl, ociTpl]) => {
    new RegExp(re); // validate syntax
    return [re, lang === 'enm' ? enmTpl : ociTpl];
  });

  return { quests, dialogues, bgDialogues, books, bestiary, banter, tracks, mapShortLabels, exact, patterns };
}

const out = { version: '1.0.0-1300', enm: buildLang('enm'), oci: buildLang('oci') };

// Strict 100% completeness audit
const errors = [];
for (const lang of ['enm', 'oci']) {
  const b = out[lang];
  for (const q of story.quests) {
    const tq = b.quests[q.id];
    if (!tq || !tq.title || !tq.summary || tq.objectives.length !== q.objectives.length) errors.push(`${lang}: missing/mismatched quest ${q.id}`);
  }
  for (const d of story.dialogues) {
    const td = b.dialogues[d.id];
    if (!td) { errors.push(`${lang}: missing dialogue ${d.id}`); continue; }
    for (const [nid, node] of Object.entries(d.nodes)) {
      const tn = td.nodes?.[nid];
      if (!tn || !tn.text || tn.choices.length !== node.choices.length) errors.push(`${lang}: missing/mismatched dialogue ${d.id}.${nid}`);
    }
  }
  for (const k of Object.keys(story.bgDialogues || {})) {
    const tv = b.bgDialogues[k];
    if (!tv || tv.length !== story.bgDialogues[k].length) errors.push(`${lang}: missing/mismatched bgDialogue ${k}`);
  }
  for (const bk of story.books) {
    const tb = b.books[bk.id];
    if (!tb || !tb.title || !tb.body || tb.body.length < 40) errors.push(`${lang}: missing/short book ${bk.id}`);
  }
  for (const be of story.bestiary) {
    const tb = b.bestiary[be.id];
    if (!tb || !tb.name || !tb.lore || !tb.tactics) errors.push(`${lang}: missing bestiary ${be.id}`);
  }
  for (const bn of story.banter) {
    const tb = b.banter[bn.id];
    if (!tb || !tb.title || tb.lines.length !== bn.lines.length) errors.push(`${lang}: missing banter ${bn.id}`);
  }
  for (const tr of sound.tracks) {
    const tt = b.tracks[tr.id];
    if (!tt || !tt.title || !tt.where) errors.push(`${lang}: missing track ${tr.id}`);
  }
  for (const r of world.regions) {
    if (!b.exact[r.name]) errors.push(`${lang}: missing region name ${r.name}`);
    if (!b.exact[r.summary]) errors.push(`${lang}: missing region summary ${r.id}`);
    if (!b.mapShortLabels[r.id]) errors.push(`${lang}: missing mapShortLabel ${r.id}`);
  }
  for (const z of Object.values(world.zones)) {
    if (z.name && !b.exact[z.name]) errors.push(`${lang}: missing zone name ${z.name}`);
    for (const inst of z.instances || []) {
      const lbl = inst.label?.trim();
      if (lbl && !b.exact[lbl]) errors.push(`${lang}: missing instance label "${lbl}"`);
    }
    for (const pk of z.pickups || []) {
      const lbl = pk.label?.trim();
      if (lbl && !b.exact[lbl]) errors.push(`${lang}: missing pickup label "${lbl}"`);
      if (pk.inspectText?.trim() && !b.exact[pk.inspectText.trim()]) errors.push(`${lang}: missing pickup inspectText "${pk.id}"`);
      if (pk.clueText?.trim() && !b.exact[pk.clueText.trim()]) errors.push(`${lang}: missing pickup clueText "${pk.id}"`);
    }
  }
}

if (errors.length > 0) {
  console.error(`LOCALE AUDIT FAILED (${errors.length} issues):\n` + errors.slice(0, 30).join('\n'));
  process.exit(1);
}

const outPath = path.join(ROOT, 'story', 'locales_data.json');
fs.writeFileSync(outPath, JSON.stringify(out), 'utf8');
const szKb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(
  `BUILD_LOCALES_OK (${szKb} KB): enm(exact=${Object.keys(out.enm.exact).length}, patterns=${out.enm.patterns.length}, books=${Object.keys(out.enm.books).length}, dlgs=${Object.keys(out.enm.dialogues).length}+${Object.keys(out.enm.bgDialogues).length}, quests=${Object.keys(out.enm.quests).length}) | oci(exact=${Object.keys(out.oci.exact).length}, patterns=${out.oci.patterns.length}, books=${Object.keys(out.oci.books).length}, dlgs=${Object.keys(out.oci.dialogues).length}+${Object.keys(out.oci.bgDialogues).length}, quests=${Object.keys(out.oci.quests).length})`
);
