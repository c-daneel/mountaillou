import fs from 'node:fs';
import path from 'node:path';

const AUDIO_DIR = 'C:/Users/sicky/.gemini/antigravity/scratch/montaillou-rpg/audio';
const MANIFEST_PATH = path.join(AUDIO_DIR, 'tracks', 'soundtrack_manifest.json');
const MP3_DIR = path.join(AUDIO_DIR, 'mp3');
const TPL_PATH = path.join(AUDIO_DIR, 'soundtrack_studio_template.html');
const OUT_ARTIFACT = 'C:/Users/sicky/.gemini/antigravity/brain/b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd/montaillou_soundtrack_studio.html';

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
for (const tr of manifest.tracks) {
  const mp3Path = path.join(MP3_DIR, `${tr.id}.mp3`);
  if (!fs.existsSync(mp3Path)) throw new Error(`Missing MP3: ${mp3Path}`);
  const b64 = fs.readFileSync(mp3Path).toString('base64');
  tr.audioDataUri = `data:audio/mpeg;base64,${b64}`;
}

const tpl = fs.readFileSync(TPL_PATH, 'utf8');
const safeJson = JSON.stringify(manifest).replace(/<\//g, '<\\/');
const html = tpl.replace('__SOUNDTRACK_JSON__', safeJson);
fs.writeFileSync(OUT_ARTIFACT, html, 'utf8');
console.log(`SOUNDTRACK_STUDIO_OK: ${manifest.tracks.length} MP3 tracks | html=${(html.length / 1024).toFixed(1)} KB -> ${OUT_ARTIFACT}`);
