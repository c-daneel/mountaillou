import fs from 'node:fs';
import path from 'node:path';
import { STORY_META, QUESTS, CHARACTERS, CAMP_BANTER, BESTIARY } from './story_part1_cast_quests.mjs';
import { DIALOGUES, BOOKS_AND_NOTES } from './story_part2_dialogues_books.mjs';
import { EXTRA_DIALOGUES, EXTRA_BOOKS_AND_NOTES } from './story_part3_extra_dialogues_books.mjs';

const STORY_DIR = 'C:/Users/sicky/.gemini/antigravity/scratch/montaillou-rpg/story';
const ARTIFACT_DIR = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd';

const allDialogues = [...DIALOGUES, ...EXTRA_DIALOGUES];
const allBooks = [...BOOKS_AND_NOTES, ...EXTRA_BOOKS_AND_NOTES];

const storyData = {
  version: '0.3-montaillou-complete-narrative',
  generatedAt: new Date().toISOString(),
  meta: STORY_META,
  quests: QUESTS,
  characters: CHARACTERS,
  banter: CAMP_BANTER,
  dialogues: allDialogues,
  books: allBooks,
  bestiary: BESTIARY,
};

// 1. Canonical game-ready JSON for Three.js RPG runtime
const jsonOut = path.join(STORY_DIR, 'story_data.json');
fs.writeFileSync(jsonOut, JSON.stringify(storyData, null, 2), 'utf8');

// 2. Pack Interactive Story & Lore Codex HTML Artifact
const tpl = fs.readFileSync(path.join(STORY_DIR, 'story_codex_template.html'), 'utf8');
const safeJson = JSON.stringify(storyData).replace(/<\//g, '<\\/');
const html = tpl.replace('__STORY_JSON__', safeJson).replace('Books &amp; Notes (14)', `Books &amp; Notes (${allBooks.length})`);
const htmlOut = path.join(ARTIFACT_DIR, 'montaillou_story_codex.html');
fs.writeFileSync(htmlOut, html, 'utf8');

console.log(
  `STORY_CODEX_OK: quests=${QUESTS.length} heroes=${CHARACTERS.heroes.length} npcs=${CHARACTERS.npcs.length} villains=${CHARACTERS.villains.length} dialogues=${allDialogues.length} books=${allBooks.length} bestiary=${BESTIARY.length} | html=${(html.length / 1024).toFixed(1)} KB`
);
