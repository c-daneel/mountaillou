import { gameStore } from './gameState';
import type { DialogueNode, DialogueTree, GameLanguage, LocaleBundle, LocalesData, LoreBook, QuestDef, SoundtrackTrack } from './types';
export interface LanguageOptionDef { id: GameLanguage; flag: string; short: string; label: string; era: string; desc: string; }
export const LANGUAGE_DEFS: LanguageOptionDef[] = [
  { id: 'en', flag: '🇬🇧', short: 'English', label: 'English (Modern)', era: 'Modern Default', desc: 'Original modern English chronicle, dialogues, codex books & interface.' },
  { id: 'nl', flag: '🇳🇱', short: 'Nederlands', label: 'Nederlands (Modern)', era: 'Modern Nederlands', desc: 'Volledige moderne Nederlandse vertaling van kroniek, dialogen, boeken & interface.' },
  { id: 'enm', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', short: 'Middle Englisshe', label: 'Middle Englisshe (c. 1300)', era: 'Edward I Era • c. 1300', desc: 'Early 14th-century Middle English wiþ þorn (þ), -eþ verb forms & c. 1300 vocabulary.' },
  { id: 'oci', flag: '☀️', short: 'Occitan (1300)', label: 'Lenga d’Òc / Occitan (c. 1300)', era: 'Pays d’Aillou • c. 1300', desc: 'Medieval Languedocian-Foixian Occitan of Montaillou & Bishop Fournier’s register.' },
]; type CompiledPattern = [RegExp, string]; type NonEnLang = Exclude<GameLanguage, 'en'>;
let localesStore: LocalesData | null = null; const compiledPatterns: Record<NonEnLang, CompiledPattern[]> = { enm: [], oci: [], nl: [] };
const origTextMap = new WeakMap<Text, string>(), lastTextOut = new WeakMap<Text, string>();
const origAttrMap = new WeakMap<Element, Record<string, string>>(), lastAttrOut = new WeakMap<Element, Record<string, string>>();
const TR_ATTRS = ['title', 'aria-label', 'placeholder'] as const;
export function initLocales(data: LocalesData): void {
  localesStore = data;
  for (const code of ['enm', 'oci', 'nl'] as const) { compiledPatterns[code] = (data[code]?.patterns ?? []).map(([src, rep, flags]) => [new RegExp(src, flags || ''), rep]); }
}
export function getLocalesData(): LocalesData | null { return localesStore; }
export function getLang(): GameLanguage { return gameStore.state.settings.language || 'en'; }
function getBundle(lang = getLang()): LocaleBundle | null { return lang === 'en' || !localesStore ? null : localesStore[lang] ?? null; }
function applyPatterns(s: string, lang: NonEnLang, depth: number): string | null {
  for (const [re, tpl] of compiledPatterns[lang]) {
    const m = re.exec(s); if (!m) continue;
    return tpl.replace(/\$([1-9])|@([1-9])/g, (_, trIdx, rawIdx) => {
      const idx = Number(trIdx || rawIdx), val = m[idx] ?? ''; if (!val || rawIdx || /^[\d.,+\-/%:×]+$/.test(val.trim())) return val;
      return depth < 3 ? trInner(val, lang, depth + 1) : val;
    });
  }
  return null;
}
function trInner(raw: string, lang: NonEnLang, depth: number): string {
  const b = localesStore?.[lang]; if (!b) return raw;
  const trimmed = raw.trim();
  if (!trimmed || /^[\d\s.,+\-/%:×→←↑↓•·()[\]—–!?'"✨⚔️🛡️🔮💍💰⚖️🔥🔍📖📜🗺️⚙️🎒💤🎵🔇🎯🔓💾🧭🚪🪣🪑⛏️🌿🐑🛢️📋🕯️☀️🌙🌅🌆🌌⭐❤️👟⚡🍖🩸❄️🕸️🌑🧪🔨🪙📤📥✓○✕▶↺]+$/.test(trimmed)) return raw;
  const lead = raw.slice(0, raw.indexOf(trimmed)), tail = raw.slice(lead.length + trimmed.length); const direct = b.exact[trimmed];
  if (direct !== undefined) return `${lead}${direct}${tail}`; const pat = applyPatterns(trimmed, lang, depth);
  if (pat !== null) return `${lead}${pat}${tail}`;
  if (depth < 2 && trimmed.includes('\n')) {
    const lines = trimmed.split('\n'), next = lines.map((l) => trInner(l, lang, depth + 1)); if (next.some((v, i) => v !== lines[i])) return `${lead}${next.join('\n')}${tail}`;
  }
  if (depth < 2) {
    const qm = /^([“"])([\s\S]+?)([”"])$/.exec(trimmed);
    if (qm) { const mid = trInner(qm[2], lang, depth + 1); if (mid !== qm[2]) return `${lead}${qm[1]}${mid}${qm[3]}${tail}`; }
    const ic = /^([^\w\dA-Za-zÀ-ÿþÞ]+\s+)(.+?)(:)?$/u.exec(trimmed);
    if (ic && !ic[2].includes(' • ') && !ic[2].includes(' · ')) {
      const mid = trInner(ic[2], lang, depth + 1); if (mid !== ic[2]) return `${lead}${ic[1]}${mid}${ic[3] ?? ''}${tail}`;
    }
    for (const sep of [' • ', ' · ', ' — ', ' | ']) {
      if (trimmed.includes(sep)) {
        const parts = trimmed.split(sep), next = parts.map((p) => trInner(p, lang, depth + 1)); if (next.some((v, i) => v !== parts[i])) return `${lead}${next.join(sep)}${tail}`;
      }
    }
    const colonIdx = trimmed.indexOf(': ');
    if (colonIdx > 1 && colonIdx < trimmed.length - 2) {
      const lh = trimmed.slice(0, colonIdx), rh = trimmed.slice(colonIdx + 2); const tl = trInner(lh, lang, depth + 1), tr = trInner(rh, lang, depth + 1);
      if (tl !== lh || tr !== rh) return `${lead}${tl}: ${tr}${tail}`;
    }
  }
  return raw;
}
export function trText(raw: string, lang = getLang()): string { if (!raw || lang === 'en' || !localesStore) return raw; return trInner(raw, lang, 0); }
export function trQuest(q: QuestDef, lang = getLang()): QuestDef {
  const loc = getBundle(lang)?.quests[q.id]; return loc ? { ...q, ...loc } : q;
}
export function trBook(b: LoreBook, lang = getLang()): LoreBook {
  const loc = getBundle(lang)?.books[b.id]; return loc ? { ...b, ...loc } : b;
}
export function trBestiary<T extends { id: string; name: string; region: string; threat: string; lore: string; tactics: string }>(b: T, lang = getLang()): T {
  const loc = getBundle(lang)?.bestiary[b.id]; return loc ? { ...b, ...loc } : b;
}
export function trBanter<T extends { id: string; title: string; lines: Array<{ speaker: string; text: string }> }>(b: T, lang = getLang()): T {
  const loc = getBundle(lang)?.banter[b.id]; return loc ? { ...b, title: loc.title, lines: loc.lines } : b;
}
export function trTrack(t: SoundtrackTrack, lang = getLang()): Omit<SoundtrackTrack, 'category'> & { category: string } {
  const loc = getBundle(lang)?.tracks[t.id]; return loc ? { ...t, ...loc } : t;
}
export function trMapPin(regionId: string, fallback: string, lang = getLang()): string { return getBundle(lang)?.mapShortLabels[regionId] ?? trText(fallback, lang); }
export function trDialogueMeta(d: DialogueTree, lang = getLang()): { npcName: string; title: string; location: string } {
  const b = getBundle(lang); if (!b) return { npcName: d.npcName, title: d.title, location: d.location };
  const loc = b.dialogues[d.id]; if (loc) return { npcName: loc.npcName, title: loc.title, location: loc.location };
  const bg = b.bgDialogues[d.npcName.trim().toLowerCase()]; return { npcName: trText(d.npcName, lang), title: bg?.[0] ?? trText(d.title, lang), location: trText(d.location, lang) };
}
export function trDialogueView(tree: DialogueTree, nodeId: string, node: DialogueNode, lang = getLang()): {
  treeTitle: string; treeLocation: string; npcName: string; speaker: string; mood?: string; text: string; clue?: string; choices: Array<{ label: string; tag?: string }>;
} {
  const b = getBundle(lang);
  if (!b) return { treeTitle: tree.title, treeLocation: tree.location, npcName: tree.npcName, speaker: node.speaker, mood: node.mood, text: node.text, clue: node.clue, choices: node.choices.map((c) => ({ label: c.label, tag: c.tag })) };
  const locTree = b.dialogues[tree.id], locNode = locTree?.nodes[nodeId];
  if (locTree && locNode) {
    return {
      treeTitle: locTree.title, treeLocation: locTree.location, npcName: locTree.npcName,
      speaker: locNode.speaker, mood: locNode.mood ?? (node.mood ? trText(node.mood, lang) : undefined),
      text: locNode.text, clue: locNode.clue ?? (node.clue ? trText(node.clue, lang) : undefined),
      choices: node.choices.map((c, i) => ({ label: locNode.choices[i]?.label ?? trText(c.label, lang), tag: locNode.choices[i]?.tag ?? (c.tag ? trText(c.tag, lang) : undefined) })),
    };
  }
  const bg = b.bgDialogues[tree.npcName.trim().toLowerCase()];
  if (bg) {
    const isN1 = nodeId === 'n1';
    return {
      treeTitle: bg[0], treeLocation: trText(tree.location, lang), npcName: trText(tree.npcName, lang), speaker: trText(node.speaker, lang),
      text: isN1 ? (bg[3] ?? trText(node.text, lang)) : bg[1],
      choices: node.choices.map((c, i) => ({ label: !isN1 && i === 0 && bg[2] ? bg[2] : trText(c.label, lang), tag: c.tag ? trText(c.tag, lang) : undefined })),
    };
  }
  return {
    treeTitle: trText(tree.title, lang), treeLocation: trText(tree.location, lang), npcName: trText(tree.npcName, lang),
    speaker: trText(node.speaker, lang), mood: node.mood ? trText(node.mood, lang) : undefined,
    text: trText(node.text, lang), clue: node.clue ? trText(node.clue, lang) : undefined,
    choices: node.choices.map((c) => ({ label: trText(c.label, lang), tag: c.tag ? trText(c.tag, lang) : undefined })),
  };
}
export function localizeDom(root: ParentNode | null | undefined, lang = getLang()): void {
  if (!root || typeof document === 'undefined') return; const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let cur: Node | null = tw.nextNode();
  while (cur) {
    if (cur.nodeType === Node.TEXT_NODE) {
      const tn = cur as Text, p = tn.parentElement;
      if (p && p.tagName !== 'SCRIPT' && p.tagName !== 'STYLE' && !p.closest('[data-no-i18n]')) {
        const val = tn.nodeValue ?? ''; let canon = origTextMap.get(tn);
        if (canon === undefined || val !== lastTextOut.get(tn)) { canon = val; origTextMap.set(tn, canon); }
        const out = lang === 'en' ? canon : trText(canon, lang); lastTextOut.set(tn, out);
        if (tn.nodeValue !== out) tn.nodeValue = out;
      }
    } else if (cur.nodeType === Node.ELEMENT_NODE) {
      const el = cur as Element;
      if (!el.closest('[data-no-i18n]')) {
        let oa = origAttrMap.get(el), la = lastAttrOut.get(el);
        for (const attr of TR_ATTRS) {
          const val = el.getAttribute(attr); if (val === null) continue;
          if (!oa) { oa = {}; origAttrMap.set(el, oa); }
          if (!la) { la = {}; lastAttrOut.set(el, la); }
          if (oa[attr] === undefined || val !== la[attr]) oa[attr] = val; const out = lang === 'en' ? oa[attr] : trText(oa[attr], lang);
          la[attr] = out; if (val !== out) el.setAttribute(attr, out);
        }
      }
    }
    cur = tw.nextNode();
  }
}