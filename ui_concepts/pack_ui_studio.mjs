import fs from 'node:fs';
import path from 'node:path';

const UI_DIR = 'C:/Users/sicky/.gemini/antigravity/scratch/montaillou-rpg/ui_concepts';
const OUT_ARTIFACT = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd/montaillou_ui_concepts.html';

const bgStr = fs.readFileSync(path.join(UI_DIR, 'backdrops.json'), 'utf8');
const tpl = fs.readFileSync(path.join(UI_DIR, 'ui_studio_template.html'), 'utf8');
const html = tpl.replace('__BACKDROPS_JSON__', bgStr);
fs.writeFileSync(OUT_ARTIFACT, html, 'utf8');
console.log(`UI_STUDIO_PACK_OK: html=${(html.length / 1024).toFixed(1)} KB -> ${OUT_ARTIFACT}`);
