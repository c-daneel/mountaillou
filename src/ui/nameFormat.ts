const ITEM_SHORT_NAMES: Record<string, string> = {
  con_hearth_bread: 'Rye Loaf',
  con_rowan_tonic: 'Rowan Tonic',
  con_spiced_wine: 'Mulled Wine',
  con_elixir_saint: 'Elixir',
  thr_pitch_oil: 'Pitch Oil',
  thr_holy_water: 'Holy Water',
  thr_frost_salt: 'Frost-Salt',
  thr_ash_chalk: 'Ash-Chalk',
};

const HONORIFIC_PREFIXES = new Set(['ser', 'brother', 'master', 'mother', 'captain', 'father', 'lady', 'lord']);

function toTitleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

/**
 * Formats a compact, readable unit display name for combat nameplates and top turn banners.
 * Never produces broken 1-word cuts like "THE", "Ser", "West", "Chapel", or "Pyrenean".
 */
export function shortUnitName(fullName: string, isHero = false): string {
  if (!fullName) return '';
  let clean = fullName.replace(/\s*\([^)]*\)/g, '').trim();
  if (clean === clean.toUpperCase() && /[A-Z]/.test(clean)) {
    clean = toTitleCase(clean);
  }
  clean = clean.replace(/\s+of\s+(the\s+)?.*$/i, '').trim();

  if (isHero) {
    const parts = clean.split(/\s+/);
    if (parts.length > 1 && HONORIFIC_PREFIXES.has(parts[0].toLowerCase())) {
      return parts[1];
    }
    return parts[0];
  }

  // Strip leading article ("The Hollow Shepherd" -> "Hollow Shepherd")
  clean = clean.replace(/^the\s+/i, '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 0) return fullName.slice(0, 14);
  if (words.length === 1) return words[0];

  // Named bosses/captains with honorifics ("Master Corvin" -> "Corvin", "Mother Sybille" -> "Sybille")
  if (words.length === 2 && HONORIFIC_PREFIXES.has(words[0].toLowerCase())) {
    return words[1];
  }

  // Keep concise 2-word names ("Hollow Shepherd", "Cave Bear", "Dire Wolf", "River Wraith")
  if (words.length === 2) {
    return clean.length <= 16 ? clean : words[1];
  }

  // 3+ words: prefer last 2 words if compact, otherwise the final noun ("Crossbowman", "Acolyte", "Gargoyle")
  const tail2 = `${words[words.length - 2]} ${words[words.length - 1]}`;
  if (tail2.length <= 15 && !/^(sniper|raider|chanter|crawler|overseer|sowing)$/i.test(words[words.length - 2])) {
    return tail2;
  }
  return words[words.length - 1];
}

/**
 * Formats a compact, readable consumable/throwable label for combat quick-satchel buttons.
 * Avoids awkward cuts like "Warm x3" or "Beatrice's x2".
 */
export function shortItemName(itemId: string, fullName: string): string {
  if (ITEM_SHORT_NAMES[itemId]) return ITEM_SHORT_NAMES[itemId];
  const cleaned = fullName
    .replace(/^[A-Za-z]+['’]s\s+/i, '')
    .replace(/^Vial of\s+/i, '')
    .trim();
  const words = cleaned.split(/\s+/);
  if (words.length <= 2) return cleaned;
  const pair = `${words[0]} ${words[1]}`;
  return pair.length <= 14 ? pair : words[words.length - 1];
}
