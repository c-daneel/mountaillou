const ITEM_SHORT_NAMES: Record<string, string> = {
  con_hearth_bread: 'Rye Loaf', con_rowan_tonic: 'Rowan Tonic', con_spiced_wine: 'Mulled Wine', con_elixir_saint: 'Elixir',
  thr_pitch_oil: 'Pitch Oil', thr_holy_water: 'Holy Water', thr_frost_salt: 'Frost-Salt', thr_ash_chalk: 'Ash-Chalk',
};
const HONORIFICS = new Set(['ser', 'sire', 'brother', 'master', 'maister', 'mother', 'captain', 'father', 'lady', 'lord', 'dan', 'dame', 'fraire', 'sénher', 'mèstre', 'dòna', 'paire', 'dòn']);
export function shortUnitName(fullName: string, isHero = false): string {
  if (!fullName) return '';
  let clean = fullName.replace(/\s*\([^)]*\)/g, '').trim();
  if (clean === clean.toUpperCase() && /[A-Z]/.test(clean)) clean = clean.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  clean = clean.replace(/\s+of\s+(the\s+)?.*$/i, '').trim();
  if (isHero) { const p = clean.split(/\s+/); return p.length > 1 && HONORIFICS.has(p[0].toLowerCase()) ? p[1] : p[0]; }
  clean = clean.replace(/^the\s+/i, '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 0) return fullName.slice(0, 14);
  if (words.length === 1) return words[0];
  if (words.length === 2 && HONORIFICS.has(words[0].toLowerCase())) return words[1];
  if (words.length === 2) return clean.length <= 16 ? clean : words[1];
  const tail2 = `${words[words.length - 2]} ${words[words.length - 1]}`;
  return tail2.length <= 15 && !/^(sniper|raider|chanter|crawler|overseer|sowing)$/i.test(words[words.length - 2]) ? tail2 : words[words.length - 1];
}
export function shortItemName(itemId: string, fullName: string): string {
  if (ITEM_SHORT_NAMES[itemId]) return ITEM_SHORT_NAMES[itemId];
  const words = fullName.replace(/^[A-Za-z]+['’]s\s+/i, '').replace(/^Vial of\s+/i, '').trim().split(/\s+/);
  if (words.length <= 2) return words.join(' ');
  const pair = `${words[0]} ${words[1]}`;
  return pair.length <= 14 ? pair : words[words.length - 1];
}
