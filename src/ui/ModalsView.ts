import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore, WELL_ACTIONS } from '../core/gameState';
import type { HeroState, HearthBlessingId, ItemDef } from '../core/types';
import { getHeroBand, HERO_CLASSES } from '../data/classes';
import { BREW_RECIPES, computeHeroEquipLoad, computePartyPackWeight, getItemWeight, HEARTH_BLESSING_CHOICES, ITEM_REGISTRY, SHOP_REGISTRY } from '../data/items';
import { DUNGEON_PARENT_REGION, getRegionConfig, isDungeonZone } from '../data/regions';
import { audioSystem } from '../systems/AudioSystem';
import { dialogueSystem } from '../systems/DialogueSystem';
import { questSystem } from '../systems/QuestSystem';
import { armoryPreview3D } from './ArmoryPreview3D';
import { getHeroPortraitUrl, rarityAccentColor, rarityClass, rarityLabel, renderInlineItemThumb, renderItemArtBox } from './itemIcon';
import { shortUnitName } from './nameFormat';

const RARITY_BORDER: Record<ItemDef['rarity'], string> = { relic: '#f59e0b', rare: '#38bdf8', uncommon: '#10b981', common: 'var(--border-muted)' };
const RARITY_RANK: Record<ItemDef['rarity'], number> = { relic: 4, rare: 3, uncommon: 2, common: 1 };
const SLOT_RANK: Record<ItemDef['slot'], number> = { weapon: 1, armor: 2, relic: 3, ring: 4, consumable: 5, throwable: 6, material: 7, quest: 8 };
const SLOT_DISPLAY: Record<ItemDef['slot'], string> = { weapon: 'Weapon', armor: 'Armor', relic: 'Relic', ring: 'Ring / Seal', consumable: 'Provision', throwable: 'Throwable', material: 'Material', quest: 'Quest Item' };
const HEARTH_NAMES = [
  '1. High Shepherd Passes', '2. Whispering Pine Crossroads', '3. Golden Wheat Farms',
  '4. Weeping River Shrine', '5. Old Roman Silver Mines', '6. Sunken Abbey of Sainte-Croix', '7. Watchtower Ridge Beacon',
];
const MAP_SHORT_LABELS: Record<string, string> = {
  montaillou: 'Montaillou', hamlet_switchback: 'Switchback', shepherd_passes: 'High Passes', pine_crossroads: 'Crossroads',
  valfoix: 'Valfoix', wheat_farms: 'Wheat Farms', river_shrine: 'River Shrine', silver_mines: 'Silver Mines', sunken_abbey: 'Sunken Abbey', watchtower_ridge: 'Watchtower',
};

export function getEffectiveItemStats(item: ItemDef): { atk: number; def: number; hp: number; tier: number } {
  const tb = gameStore.getTemperBonus(item.id);
  return { atk: (item.atkBonus ?? 0) + tb.atk, def: (item.defBonus ?? 0) + tb.def, hp: (item.hpBonus ?? 0) + tb.hp, tier: tb.tier };
}

function getHeroEquippedForSlot(hero: HeroState, slot: ItemDef['slot']): ItemDef | undefined {
  const curId = slot === 'weapon' ? hero.weaponId : slot === 'armor' ? hero.armorId : slot === 'relic' ? hero.relicId : slot === 'ring' ? hero.ringId : null;
  return curId ? ITEM_REGISTRY[curId] : undefined;
}

export function getUpgradeState(hero: HeroState, candidate: ItemDef): 'up' | 'down' | null {
  if (!['weapon', 'armor', 'relic', 'ring'].includes(candidate.slot)) return null;
  const cur = getHeroEquippedForSlot(hero, candidate.slot);
  const score = (it?: ItemDef) => {
    if (!it) return 0;
    const eff = getEffectiveItemStats(it);
    return eff.atk * 3 + eff.def * 3 + eff.hp * 0.5 + (it.moveBonus ?? 0) * 4 + (it.rangeBonus ?? 0) * 4 + (it.passiveId ? 3 : 0);
  };
  const diff = score(candidate) - score(cur);
  return diff >= 1 ? 'up' : diff <= -1 ? 'down' : null;
}

export function formatComparisonDelta(hero: HeroState, candidate: ItemDef): string {
  const cur = getHeroEquippedForSlot(hero, candidate.slot);
  const ce = getEffectiveItemStats(candidate), ue = cur ? getEffectiveItemStats(cur) : { atk: 0, def: 0, hp: 0, tier: 0 };
  const diffs: Array<[number, string]> = [[ce.atk - ue.atk, 'ATK'], [ce.def - ue.def, 'DEF'], [ce.hp - ue.hp, 'HP'], [(candidate.moveBonus ?? 0) - (cur?.moveBonus ?? 0), 'SPD'], [(candidate.rangeBonus ?? 0) - (cur?.rangeBonus ?? 0), 'RNG']];
  const parts = diffs.filter(([d]) => d !== 0).map(([d, lbl]) => `<span class="${d > 0 ? 'stat-pos' : 'stat-neg'}">${d > 0 ? '+' : ''}${d} ${lbl}</span>`);
  const prefix = cur ? `<span style="color:var(--text-muted)">vs ${cur.name}${ue.tier > 0 ? ` +${ue.tier}` : ''}:</span> ` : '<span style="color:var(--text-muted)">Empty slot:</span> ';
  return prefix + (parts.length ? parts.join(' · ') : '<span style="color:var(--text-muted)">Equal base stats</span>');
}

export function formatItemStatPills(item: ItemDef): string {
  const { atk, def, hp } = getEffectiveItemStats(item), pills: string[] = [];
  if (atk) pills.push(`<span class="inv-stat-chip">+${atk} ATK</span>`);
  if (def) pills.push(`<span class="inv-stat-chip">+${def} DEF</span>`);
  if (hp) pills.push(`<span class="inv-stat-chip">+${hp} HP</span>`);
  if (item.moveBonus) pills.push(`<span class="inv-stat-chip">+${item.moveBonus} SPD</span>`);
  if (item.rangeBonus) pills.push(`<span class="inv-stat-chip">+${item.rangeBonus} RNG</span>`);
  if (item.healHp) pills.push(`<span class="inv-stat-chip chip-heal">Heal ${item.healHp} HP</span>`);
  if (item.buffAtk) pills.push(`<span class="inv-stat-chip">+${item.buffAtk} ATK (3t)</span>`);
  if (item.buffMove) pills.push(`<span class="inv-stat-chip">+${item.buffMove} SPD (3t)</span>`);
  if (item.cureBleed) pills.push('<span class="inv-stat-chip chip-heal">Cures Bleed</span>');
  if (item.cleanseAll) pills.push('<span class="inv-stat-chip chip-heal">Cleanse All</span>');
  if (item.throwKind) pills.push('<span class="inv-stat-chip">Throw • Rng 5</span>');
  return pills.join('');
}

function modalShell(headerHtml: string, bodyHtml: string, opts?: { boxCls?: string; boxStyle?: string; backdropId?: boolean; closeBtn?: string }): string {
  const closeHtml = opts?.closeBtn !== undefined ? opts.closeBtn : '<button class="btn btn-sm" id="modal-close-btn">✕ Close</button>';
  return `<div class="modal-backdrop"${opts?.backdropId === false ? '' : ' id="modal-backdrop"'}><div class="panel modal-box ${opts?.boxCls ?? ''}"${opts?.boxStyle ? ` style="${opts.boxStyle}"` : ''}><div class="modal-header">${headerHtml}${closeHtml}</div><div class="modal-body">${bodyHtml}</div></div></div>`;
}

export class ModalsView {
  private journalTab: 'quests' | 'hearths' | 'books' | 'bestiary' | 'dialogues' = 'quests';
  private bagTab: 'all' | 'gear' | 'consumables' | 'materials' | 'quest' = 'all';
  private bagSort: 'rarity' | 'slot' | 'value' | 'weight' = 'rarity';
  private bagMobilePane: 'loadout' | 'satchel' = 'loadout';
  private selectedBagSource: { kind: 'satchel'; itemId: string } | { kind: 'equipped'; slot: 'weapon' | 'armor' | 'relic' | 'ring'; itemId: string } | null = null;
  private shopTab: 'buy' | 'sell' | 'forge' | 'brew' = 'buy';
  private lastShopId: string | null = null;
  private selectedBookId: string | null = null;
  private spotlightQuestIds: string[] = []; private spotlightNewlyAdded = false; private spotlightSource = '';
  private cachedMapBase: { seed: number; img: ImageData } | null = null;
  public openJournalBook(bookId: string): void { this.journalTab = 'books'; this.selectedBookId = bookId; }
  public openJournalQuests(questIds: string[], newlyAdded: boolean, sourceLabel: string): void {
    this.journalTab = 'quests'; this.spotlightQuestIds = [...questIds]; this.spotlightNewlyAdded = newlyAdded; this.spotlightSource = sourceLabel;
  }
  public resetQuestSpotlight(): void { this.spotlightQuestIds = []; this.spotlightNewlyAdded = false; this.spotlightSource = ''; }
  public resetShopSession(): void { this.lastShopId = null; this.shopTab = 'buy'; }
  public renderBag(container: HTMLElement): void {
    const state = gameStore.state, heroIdx = Math.max(0, Math.min(state.party.length - 1, state.selectedHeroIndex));
    const hero = state.party[heroIdx] ?? state.party[0];
    if (!hero) return;
    const wpn = ITEM_REGISTRY[hero.weaponId], arm = ITEM_REGISTRY[hero.armorId];
    const rel = hero.relicId ? ITEM_REGISTRY[hero.relicId] : null, rng = hero.ringId ? ITEM_REGISTRY[hero.ringId] : null;
    const def = HERO_CLASSES[hero.classId], band = getHeroBand(hero.hp, hero.maxHp, hero.classId);
    const load = computeHeroEquipLoad(hero), packWeight = computePartyPackWeight(state.inventory);
    const hpPct = Math.max(0, Math.min(100, Math.round((hero.hp / Math.max(1, hero.maxHp)) * 100)));
    const xpNext = hero.level * 120, xpPct = Math.max(0, Math.min(100, Math.round((hero.xp / Math.max(1, xpNext)) * 100)));
    const allInv = state.inventory.filter((e) => ITEM_REGISTRY[e.itemId] && e.qty > 0);
    const isGear = (s: ItemDef['slot']) => s === 'weapon' || s === 'armor' || s === 'relic' || s === 'ring';
    const counts = {
      all: allInv.length, gear: allInv.filter((e) => isGear(ITEM_REGISTRY[e.itemId].slot)).length,
      consumables: allInv.filter((e) => ['consumable', 'throwable'].includes(ITEM_REGISTRY[e.itemId].slot)).length,
      materials: allInv.filter((e) => ITEM_REGISTRY[e.itemId].slot === 'material').length,
      quest: allInv.filter((e) => ITEM_REGISTRY[e.itemId].slot === 'quest').length,
    };
    const filteredInv = allInv.filter((e) => {
      const s = ITEM_REGISTRY[e.itemId]?.slot;
      if (!s) return false;
      if (this.bagTab === 'all') return true;
      if (this.bagTab === 'gear') return isGear(s);
      if (this.bagTab === 'consumables') return s === 'consumable' || s === 'throwable';
      return s === (this.bagTab === 'materials' ? 'material' : 'quest');
    }).sort((a, b) => {
      const ia = ITEM_REGISTRY[a.itemId], ib = ITEM_REGISTRY[b.itemId];
      if (this.bagSort === 'rarity') return RARITY_RANK[ib.rarity] - RARITY_RANK[ia.rarity] || SLOT_RANK[ia.slot] - SLOT_RANK[ib.slot] || ib.value - ia.value;
      if (this.bagSort === 'slot') return SLOT_RANK[ia.slot] - SLOT_RANK[ib.slot] || RARITY_RANK[ib.rarity] - RARITY_RANK[ia.rarity];
      if (this.bagSort === 'value') return ib.value - ia.value || RARITY_RANK[ib.rarity] - RARITY_RANK[ia.rarity];
      return getItemWeight(ib.id) - getItemWeight(ia.id);
    });
    if (this.selectedBagSource?.kind === 'satchel') {
      if (!allInv.some((e) => e.itemId === this.selectedBagSource?.itemId)) this.selectedBagSource = null;
    } else if (this.selectedBagSource?.kind === 'equipped') {
      const s = this.selectedBagSource.slot;
      const curId = s === 'weapon' ? hero.weaponId : s === 'armor' ? hero.armorId : s === 'relic' ? hero.relicId : hero.ringId;
      this.selectedBagSource = curId ? { kind: 'equipped', slot: s, itemId: curId } : null;
    }
    if (!this.selectedBagSource) {
      if (filteredInv.length > 0) this.selectedBagSource = { kind: 'satchel', itemId: filteredInv[0].itemId };
      else if (wpn) this.selectedBagSource = { kind: 'equipped', slot: 'weapon', itemId: wpn.id };
    }
    const renderSlot = (slotKey: 'weapon' | 'armor' | 'relic' | 'ring', label: string, glyph: string, item: ItemDef | null | undefined, temper = 0) => {
      const sel = this.selectedBagSource?.kind === 'equipped' && this.selectedBagSource.slot === slotKey;
      const canUn = (slotKey === 'relic' || slotKey === 'ring') && Boolean(item);
      const rightBtn = canUn ? `<button class="equip-unequip-x" data-quick-unequip="${slotKey}" title="Unequip to Satchel" aria-label="Unequip ${label}">✕</button>` : item ? `<span class="equip-slot-wt">${getItemWeight(item.id)} lb</span>` : '';
      const art = item ? renderItemArtBox(item, { size: 'md', temperTier: temper, selected: sel }) : `<div class="inv-art-frame inv-art-md inv-slot-empty"><span>${glyph}</span></div>`;
      return `<div class="equip-slot-card ${sel ? 'is-selected' : ''} ${item ? rarityClass(item.rarity) : 'is-empty'}" data-equip-slot="${slotKey}" data-equip-slot-item="${item?.id ?? ''}" title="${item ? `${item.name} (${getItemWeight(item.id)} lb) — Click to inspect` : `Empty ${label} slot`}">
        <div class="equip-slot-head"><span class="equip-slot-label">${label}</span>${rightBtn}</div>${art}<div class="equip-slot-name">${item ? item.name : 'Empty'}</div></div>`;
    };
    const selItem = this.selectedBagSource ? ITEM_REGISTRY[this.selectedBagSource.itemId] : undefined;
    const selEntry = this.selectedBagSource?.kind === 'satchel' ? allInv.find((e) => e.itemId === this.selectedBagSource?.itemId) : undefined;
    const selTemper = selItem ? state.temperedLevels[selItem.id] ?? 0 : 0, selIsSatchel = this.selectedBagSource?.kind === 'satchel';
    const selCanEquip = Boolean(selIsSatchel && selItem && isGear(selItem.slot)), selCanUse = Boolean(selIsSatchel && selItem?.slot === 'consumable');
    const selCanUnequip = Boolean(this.selectedBagSource?.kind === 'equipped' && (this.selectedBagSource.slot === 'relic' || this.selectedBagSource.slot === 'ring'));
    const emptyCells = Math.max(0, 18 - filteredInv.length);
    const inspectorActions = !selItem ? '' : selCanEquip
      ? `<button class="btn btn-sm btn-primary" data-equip-item="${selItem.id}" data-equip-hero="${heroIdx}">⚔️ Equip on ${shortUnitName(hero.name, true)}</button>` + state.party.map((o, i) => i !== heroIdx ? `<button class="btn btn-sm" data-equip-item="${selItem.id}" data-equip-hero="${i}">Equip → ${shortUnitName(o.name, true)}</button>` : '').join('')
      : selCanUse
      ? `<button class="btn btn-sm btn-primary" data-use-item="${selItem.id}" data-use-hero="${heroIdx}">🧪 Use on ${shortUnitName(hero.name, true)} (${hero.hp}/${hero.maxHp} HP)</button>` + state.party.map((o, i) => i !== heroIdx ? `<button class="btn btn-sm" data-use-item="${selItem.id}" data-use-hero="${i}">Use on ${shortUnitName(o.name, true)}</button>` : '').join('')
      : selCanUnequip ? `<button class="btn btn-sm btn-danger" data-unequip-slot="${this.selectedBagSource?.kind === 'equipped' ? this.selectedBagSource.slot : ''}">↩️ Unequip to Satchel</button>`
      : !selIsSatchel ? `<span class="rpg-inspector-hint">Core gear slot — select another ${SLOT_DISPLAY[selItem.slot].toLowerCase()} in the satchel to swap.</span>`
      : selItem.slot === 'throwable' ? '<span class="rpg-inspector-hint">🎯 Use from the Combat action bar during skirmishes (Range 5).</span>'
      : selItem.slot === 'material' ? '<span class="rpg-inspector-hint">🔨 Bring to Master Guilhem\'s Forge or an Apothecary/Herbary to craft.</span>'
      : '<span class="rpg-inspector-hint">📜 Key quest item carried in your company ledger.</span>';
    const heroTabsHtml = state.party.map((h, i) => {
      const hPct = Math.max(0, Math.min(100, Math.round((h.hp / Math.max(1, h.maxHp)) * 100)));
      const hXpNext = h.level * 120, hXpPct = h.level >= 5 ? 100 : Math.max(0, Math.min(100, Math.round((h.xp / Math.max(1, hXpNext)) * 100)));
      const hLoad = computeHeroEquipLoad(h), hBand = getHeroBand(h.hp, h.maxHp, h.classId);
      return `<button class="rpg-hero-tab ${i === heroIdx ? 'active' : ''}" data-bag-hero="${i}"><img class="rpg-hero-tab-avatar" src="${getHeroPortraitUrl(h.classId)}" alt="${h.name}" loading="eager" decoding="sync" /><div class="rpg-hero-tab-info">
        <div class="rpg-hero-tab-name"><span>${shortUnitName(h.name, true)}${h.wellFed ? ' 🍖' : ''}</span><span class="rpg-hero-tab-lvl party-chip-lvl"><b>Lv${h.level}</b><span class="party-chip-xp-track"><i class="party-chip-xp-fill" style="width:${hXpPct}%"></i></span></span></div>
        <div class="hp-bar-track" style="height:4px;margin-top:3px"><div class="hp-bar-fill" style="width:${hPct}%;background:${hBand.badgeColor}"></div></div>
        <div class="rpg-hero-tab-sub"><span>${h.hp}/${h.maxHp} HP</span><span class="load-text load-tier-${hLoad.tier.toLowerCase()}">${hLoad.current}/${hLoad.max} lb</span></div></div></button>`;
    }).join('');
    const bagTabsHtml = ([['all', `All (${counts.all})`], ['gear', `⚔️ Gear (${counts.gear})`], ['consumables', `🧪 Tonics (${counts.consumables})`], ['materials', `⛏️ Mats (${counts.materials})`], ['quest', `📜 Quest (${counts.quest})`]] as const)
      .map(([k, lbl]) => `<button class="btn btn-sm ${this.bagTab === k ? 'btn-primary' : ''}" data-btab="${k}">${lbl}</button>`).join('');
    const sortOptsHtml = ([['rarity', 'Rarity'], ['slot', 'Type'], ['value', 'Value'], ['weight', 'Weight']] as const)
      .map(([v, l]) => `<option value="${v}" ${this.bagSort === v ? 'selected' : ''}>${l}</option>`).join('');
    const gridHtml = filteredInv.map((entry) => {
      const item = ITEM_REGISTRY[entry.itemId];
      if (!item) return '';
      const isSel = this.selectedBagSource?.kind === 'satchel' && this.selectedBagSource.itemId === item.id;
      return `<button class="rpg-grid-cell ${isSel ? 'is-selected' : ''}" data-satchel-item="${item.id}" title="${item.name} (${rarityLabel(item.rarity)} ${SLOT_DISPLAY[item.slot]} • ${getItemWeight(item.id)} lb) — Click to inspect, double-click to equip/use">${renderItemArtBox(item, { size: 'md', qty: entry.qty, temperTier: state.temperedLevels[item.id] ?? 0, upgradeState: getUpgradeState(hero, item), selected: isSel })}</button>`;
    }).join('') + Array.from({ length: emptyCells }, () => '<div class="rpg-grid-cell is-empty-cell" aria-hidden="true"><div class="inv-art-frame inv-art-md inv-slot-empty"></div></div>').join('');
    const inspectorHtml = selItem ? `<div class="rpg-inspector-top">${renderItemArtBox(selItem, { size: 'lg', qty: selEntry?.qty, temperTier: selTemper, equippedTag: !selIsSatchel ? 'EQ' : undefined })}<div class="rpg-inspector-info">
      <div class="rpg-inspector-title-row"><strong class="font-display rpg-inspector-name" style="color:${rarityAccentColor(selItem.rarity)}">${selItem.name}${selTemper > 0 ? ` +${selTemper}` : ''}</strong><span class="badge ${rarityClass(selItem.rarity)}">${rarityLabel(selItem.rarity)}</span></div>
      <div class="rpg-inspector-sub"><span>${SLOT_DISPLAY[selItem.slot]}</span><span>•</span><span>⚖️ ${getItemWeight(selItem.id)} lb</span>${selItem.value > 0 ? `<span>•</span><span>💰 ${selItem.value}g</span>` : ''}${!selIsSatchel ? `<span>•</span><span style="color:var(--accent);font-weight:700">Equipped on ${shortUnitName(hero.name, true)}</span>` : ''}</div>
      <div class="rpg-inspector-stats">${formatItemStatPills(selItem)}</div>${selCanEquip ? `<div class="rpg-inspector-cmp">${formatComparisonDelta(hero, selItem)}</div>` : ''}
      ${selItem.passiveText ? `<div class="rpg-inspector-passive">★ ${selItem.passiveText}</div>` : ''}<div class="rpg-inspector-desc">${selItem.description}</div></div></div><div class="rpg-inspector-actions">${inspectorActions}</div>`
      : '<div style="font-size:12.5px;color:var(--text-muted);padding:12px">Select any item in your satchel or equipment slots to inspect its stats and lore.</div>';
    container.innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="panel modal-box modal-box-rpg">
      <div class="modal-header rpg-inv-header"><div class="rpg-inv-title-wrap"><h2 class="font-display" style="font-size:18px;color:var(--accent);line-height:1.1">⚔️ Company Armory & Satchel</h2>
        <div class="rpg-inv-meta"><span>💰 <strong>${state.gold}g</strong></span><span>⚖️ Pack <strong>${packWeight.toFixed(1)} lb</strong></span><span>✨ Hearths <strong>${Object.keys(state.hearthBlessings).length}/7</strong></span></div></div>
        <button class="btn btn-sm" id="modal-close-btn">✕ Close</button></div>
      <div class="rpg-hero-switcher">${heroTabsHtml}</div>
      <div class="rpg-mobile-toggle"><button class="btn btn-sm ${this.bagMobilePane === 'loadout' ? 'btn-primary' : ''}" data-mob-bag-pane="loadout">🛡️ ${shortUnitName(hero.name, true)}'s Loadout</button><button class="btn btn-sm ${this.bagMobilePane === 'satchel' ? 'btn-primary' : ''}" data-mob-bag-pane="satchel">🎒 Party Satchel (${counts.all})</button></div>
      <div class="rpg-inv-workspace" data-mob-pane="${this.bagMobilePane}"><section class="rpg-loadout-pane">
        <div class="rpg-char-banner"><div><div class="font-display rpg-char-name">${hero.name}</div><div class="rpg-char-sub">${hero.title} • ${hero.classTag} Lv ${hero.level}</div></div><span class="rpg-band-pill" style="border-color:${band.badgeColor};color:${band.badgeColor}">${band.label}</span></div>
        <div class="rpg-paperdoll-stage"><div class="paperdoll-col">${renderSlot('weapon', 'Weapon', '⚔️', wpn, state.temperedLevels[hero.weaponId] ?? 0)}${renderSlot('armor', 'Armor', '🛡️', arm, state.temperedLevels[hero.armorId] ?? 0)}</div>
          <div class="paperdoll-center"><div class="paperdoll-glow" style="--hero-accent:${hero.accentColor}"></div><div class="paperdoll-3d-stage" id="paperdoll-3d-host"></div><img class="paperdoll-hero-img paperdoll-fallback-img" id="paperdoll-fallback-img" src="${getHeroPortraitUrl(hero.classId)}" alt="${hero.name}" />
            <div class="paperdoll-rotate-hint" style="display:flex;align-items:center;justify-content:center;gap:8px"><span>↻ Drag</span><button type="button" id="paperdoll-stance-btn" class="btn btn-sm" style="padding:2px 8px;font-size:10.5px;line-height:1.25;border-radius:999px" title="Preview Relaxed Exploration vs. Combat Stance">${armoryPreview3D.getStance() === 'combat' ? '⚔️ Combat' : '🏕️ Relaxed'}</button></div>
            <div class="paperdoll-pedestal-ring"></div><div class="paperdoll-bars">
              <div class="paperdoll-bar-row"><span>HP</span><div class="hp-bar-track hp-bar-banded" style="flex:1;height:6px"><div class="hp-bar-fill" style="width:${hpPct}%;background:${band.badgeColor}"></div><i class="hp-notch" style="left:33.3%"></i><i class="hp-notch" style="left:66.6%"></i></div><strong>${hero.hp}/${hero.maxHp}</strong></div>
              <div class="paperdoll-bar-row"><span>XP</span><div class="hp-bar-track" style="flex:1;height:4px"><div class="hp-bar-fill" style="width:${xpPct}%;background:var(--accent)"></div></div><strong>${hero.xp}/${xpNext}</strong></div></div></div>
          <div class="paperdoll-col">${renderSlot('relic', 'Relic', '🔮', rel, 0)}${renderSlot('ring', 'Ring', '💍', rng, 0)}</div></div>
        <div class="rpg-load-box load-tier-${load.tier.toLowerCase()}"><div class="rpg-load-head"><span>⚖️ Equipment Load</span><span><strong>${load.current.toFixed(1)}</strong> / ${load.max} lb <span class="rpg-load-tier">${load.tier}</span></span></div>
          <div class="rpg-load-track"><div class="rpg-load-fill" style="width:${load.pct}%"></div><i class="rpg-load-mark" style="left:45%"></i><i class="rpg-load-mark" style="left:78%"></i></div></div>
        <div class="rpg-stats-grid">
          <div class="rpg-stat-tile"><span class="rpg-stat-lbl">ATK</span><strong class="rpg-stat-val">+${hero.attackBonus}</strong></div>
          <div class="rpg-stat-tile"><span class="rpg-stat-lbl">DEF</span><strong class="rpg-stat-val">${hero.defense}</strong></div>
          <div class="rpg-stat-tile"><span class="rpg-stat-lbl">SPD</span><strong class="rpg-stat-val">${hero.moveRange}</strong></div>
          <div class="rpg-stat-tile"><span class="rpg-stat-lbl">MAX HP</span><strong class="rpg-stat-val">${hero.maxHp}</strong></div>
        </div>
        <div class="rpg-passive-box"><div style="font-size:11.5px;line-height:1.35"><strong style="color:var(--accent)">★ ${def.passiveName}:</strong> <span style="color:var(--text-secondary)">${def.passiveDesc}</span></div>
          <details class="rpg-bands-details"><summary>View 3-Band Resolve Skills</summary><div class="rpg-bands-list">
            <div><strong style="color:#10b981">I. High Vigor:</strong> ${def.bands.stalwart.abilities.map((a) => a.name).join(' · ')}</div>
            <div><strong style="color:#f59e0b">II. Bloodied:</strong> ${def.bands.bloodied.abilities.map((a) => a.name).join(' · ')}</div>
            <div><strong style="color:#ef4444">III. Last Stand:</strong> ${def.bands.last_stand.abilities.map((a) => a.name).join(' · ')}</div></div></details></div></section>
        <section class="rpg-satchel-pane"><div class="rpg-satchel-toolbar"><div class="rpg-filter-tabs">${bagTabsHtml}</div><label class="rpg-sort-wrap"><span>Sort</span><select id="bag-sort-select" class="rpg-sort-select">${sortOptsHtml}</select></label></div>
          <div class="rpg-item-grid" id="rpg-item-grid">${gridHtml}</div><div class="rpg-inspector-card ${selItem ? rarityClass(selItem.rarity) : ''}">${inspectorHtml}</div></section></div></div></div>`;
    this.bindModalClose(container);
    const host = container.querySelector<HTMLElement>('#paperdoll-3d-host'), fb = container.querySelector<HTMLImageElement>('#paperdoll-fallback-img');
    if (host) armoryPreview3D.mount(host, hero, state.temperedLevels, fb);
    const stanceBtn = container.querySelector<HTMLButtonElement>('#paperdoll-stance-btn');
    stanceBtn?.addEventListener('click', (ev) => { ev.stopPropagation(); audioSystem.playSfx('click'); stanceBtn.textContent = armoryPreview3D.toggleStance() === 'combat' ? '⚔️ Combat' : '🏕️ Relaxed'; });
    container.querySelectorAll<HTMLElement>('[data-bag-hero]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('click'); gameStore.selectHero(Number(el.dataset.bagHero)); }));
    container.querySelectorAll<HTMLElement>('[data-mob-bag-pane]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('click'); this.bagMobilePane = el.dataset.mobBagPane as 'loadout' | 'satchel'; this.renderBag(container); }));
    container.querySelectorAll<HTMLElement>('[data-btab]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('click'); this.bagTab = el.dataset.btab as typeof this.bagTab; this.renderBag(container); }));
    container.querySelector<HTMLSelectElement>('#bag-sort-select')?.addEventListener('change', (ev) => { this.bagSort = (ev.target as HTMLSelectElement).value as typeof this.bagSort; this.renderBag(container); });
    container.querySelectorAll<HTMLElement>('[data-satchel-item]').forEach((el) => {
      const id = el.dataset.satchelItem!;
      el.addEventListener('click', () => { audioSystem.playSfx('click'); this.selectedBagSource = { kind: 'satchel', itemId: id }; this.renderBag(container); });
      el.addEventListener('dblclick', () => {
        const it = ITEM_REGISTRY[id];
        if (it?.slot === 'consumable') { audioSystem.playSfx('heal'); gameStore.useConsumable(id, heroIdx); }
        else if (it && isGear(it.slot)) { audioSystem.playSfx('click'); gameStore.equipItem(id, heroIdx); }
      });
    });
    container.querySelectorAll<HTMLElement>('[data-equip-slot]').forEach((el) => el.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('[data-quick-unequip]') || !el.dataset.equipSlotItem) return;
      audioSystem.playSfx('click');
      this.selectedBagSource = { kind: 'equipped', slot: el.dataset.equipSlot as 'weapon' | 'armor' | 'relic' | 'ring', itemId: el.dataset.equipSlotItem };
      if (window.innerWidth <= 880) this.bagMobilePane = 'satchel';
      this.renderBag(container);
    }));
    container.querySelectorAll<HTMLElement>('[data-quick-unequip], [data-unequip-slot]').forEach((el) => el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const slot = (el.dataset.quickUnequip ?? el.dataset.unequipSlot) as 'relic' | 'ring';
      if (slot === 'relic' || slot === 'ring') { audioSystem.playSfx('click'); gameStore.unequipItem(slot, heroIdx); }
    }));
    container.querySelectorAll<HTMLElement>('[data-use-item]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('heal'); gameStore.useConsumable(el.dataset.useItem!, el.dataset.useHero !== undefined ? Number(el.dataset.useHero) : heroIdx); }));
    container.querySelectorAll<HTMLElement>('[data-equip-item]').forEach((el) => el.addEventListener('click', () => {
      audioSystem.playSfx('click');
      const targetHero = el.dataset.equipHero !== undefined ? Number(el.dataset.equipHero) : heroIdx, id = el.dataset.equipItem!, it = ITEM_REGISTRY[id];
      if (gameStore.equipItem(id, targetHero) && it && targetHero === heroIdx) this.selectedBagSource = { kind: 'equipped', slot: it.slot as 'weapon' | 'armor' | 'relic' | 'ring', itemId: id };
    }));
  }
  public renderJournal(container: HTMLElement): void {
    const state = gameStore.state, data = getCachedGameData(), quests = questSystem.getAllQuests(), books = data?.story.books ?? [], dialogues = dialogueSystem.getAllDialogues();
    if (!this.selectedBookId && books.length > 0) this.selectedBookId = books[0].id;
    let bodyHtml = '';
    if (this.journalTab === 'quests') {
      const spotSet = new Set(this.spotlightQuestIds);
      const spotQuests = quests.filter((q) => spotSet.has(q.id));
      const orderedQuests = spotQuests.length > 0 ? [...spotQuests, ...quests.filter((q) => !spotSet.has(q.id))] : quests;
      const bannerHtml = spotQuests.length > 0
        ? `<div class="card bounty-journal-banner"><div style="font-size:13.5px;font-weight:700;color:var(--accent)">📋 ${this.spotlightSource} — ${this.spotlightNewlyAdded ? `${spotQuests.length} New ${spotQuests.length === 1 ? 'Contract' : 'Contracts'} Added to Your Journal` : `Posted Valley Contracts (${spotQuests.length})`}</div>
          <div style="font-size:12px;color:var(--text-secondary)">${this.spotlightNewlyAdded ? 'The newly posted contracts below have been logged and highlighted in your Journal:' : 'You have already logged these posted contracts — review their objectives below:'}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${spotQuests.map((q) => `<button class="btn btn-sm btn-primary" data-scroll-quest="${q.id}">${this.spotlightNewlyAdded ? '✨' : '📋'} ${q.title}</button>`).join('')}</div></div>`
        : '';
      bodyHtml = `${bannerHtml}<div style="display:flex;flex-direction:column;gap:8px">${orderedQuests.map((q) => {
        const prog = state.questProgress[q.id], badge = prog?.status === 'completed' ? '✓ Completed' : prog?.status === 'active' ? '● Active' : q.type, isSpot = spotSet.has(q.id);
        const objs = q.objectives.map((o, idx) => `<li style="${prog?.completedObjectives.includes(idx) ? 'text-decoration:line-through;opacity:0.65' : ''}">${o}</li>`).join('');
        const spotBadge = isSpot ? `<span class="badge quest-new-badge">${this.spotlightNewlyAdded ? '✨ New Bounty' : '📋 Posted Bounty'}</span>` : '';
        return `<div class="card ${prog?.status === 'active' ? 'highlight' : ''} ${isSpot ? 'quest-card-spotlight' : ''}" data-quest-id="${q.id}"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><strong class="font-display" style="font-size:14px">${q.title}</strong><div style="display:flex;gap:5px;align-items:center">${spotBadge}<span class="badge">${badge}</span></div></div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${q.giver} • ${q.region}</div><div class="font-story" style="font-size:14.5px;color:var(--text-secondary);margin-top:6px;line-height:1.45">${q.summary}</div>
          <ul style="margin:6px 0 0 18px;font-size:12px;color:var(--text-primary);display:flex;flex-direction:column;gap:3px">${objs}</ul><div style="font-size:11px;color:var(--accent);margin-top:6px">Rewards: ${q.rewards}</div></div>`;
      }).join('')}</div>`;
    } else if (this.journalTab === 'hearths') {
      bodyHtml = `<div class="grid-2">${HEARTH_NAMES.map((name, idx) => {
        const num = idx + 1, clean = state.cleansedHearths.includes(num), blId = state.hearthBlessings[num];
        const blOpt = blId ? HEARTH_BLESSING_CHOICES[num]?.options.find((o) => o.id === blId) : undefined;
        const sub = blOpt ? `<div style="font-size:11px;color:var(--accent)">${blOpt.icon} <strong>${blOpt.name}:</strong> ${blOpt.effect}</div>` : clean ? `<button class="btn btn-sm btn-primary" data-pick-blessing-hearth="${num}">Choose Permanent Blessing</button>` : '';
        return `<div class="card ${clean ? 'highlight' : ''}" style="display:flex;flex-direction:column;gap:4px"><div style="display:flex;justify-content:space-between;align-items:center"><span style="font-size:12.5px;font-weight:600">${name}</span><span class="badge">${clean ? '✨ Cleansed' : '🔥 Cursed'}</span></div>${sub}</div>`;
      }).join('')}</div><div><h3 class="font-display" style="font-size:14px;margin:8px 0;color:var(--accent)">🔍 Investigated Clues (${state.discoveredClues.length})</h3><div style="display:flex;flex-direction:column;gap:6px">${state.discoveredClues.map((c) => `<div class="card font-story" style="font-size:14.5px">• ${c}</div>`).join('')}</div></div>`;
    } else if (this.journalTab === 'books') {
      const activeBook = books.find((b) => b.id === this.selectedBookId) ?? books[0], unlockedActive = activeBook ? state.unlockedBooks.includes(activeBook.id) : false;
      const listHtml = books.map((b) => {
        const unl = state.unlockedBooks.includes(b.id);
        return `<button class="card ${activeBook?.id === b.id ? 'highlight' : ''}" data-select-book="${b.id}" style="text-align:left;cursor:pointer;color:var(--text-primary);opacity:${unl ? 1 : 0.65}"><div style="font-size:12.5px;font-weight:700">${unl ? '📖' : '🔒'} ${b.title}</div><div style="font-size:11px;color:var(--text-muted)">${b.format} • ${b.region}</div></button>`;
      }).join('');
      const detailHtml = activeBook ? `<div class="card" style="max-height:420px;overflow-y:auto"><span class="badge">${unlockedActive ? activeBook.clueTag : '🔒 Undiscovered'}</span><h3 class="font-display" style="font-size:16px;color:var(--accent);margin-top:6px">${activeBook.title}</h3>
        <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:10px">${activeBook.format} • Found in ${activeBook.region}</div>
        <div class="font-story" style="font-size:15.5px;line-height:1.6;white-space:pre-line;color:var(--text-primary)">${unlockedActive ? activeBook.body : `🔒 This codex entry has not yet been recovered.\n\nExplore ${activeBook.region}, inspect strongboxes, or speak with local townsfolk to unlock it (or click "Unlock All 22 Books" above for Review Mode).`}</div></div>` : '';
      bodyHtml = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><span style="font-size:12px;color:var(--text-secondary)">Unlocked ${state.unlockedBooks.length} of ${books.length} collectible books & notes</span><button class="btn btn-sm" id="btn-unlock-all-books">📖 Unlock All 22 Books (Review Mode)</button></div>
        <div class="grid-2" style="align-items:start"><div style="display:flex;flex-direction:column;gap:6px;max-height:420px;overflow-y:auto;padding-right:4px">${listHtml}</div>${detailHtml}</div>`;
    } else if (this.journalTab === 'bestiary') {
      bodyHtml = `<div class="grid-2">${(data?.story.bestiary ?? []).map((b) => `<div class="card" style="display:flex;flex-direction:column;gap:4px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong class="font-display" style="font-size:14px;color:var(--accent)">${b.name}</strong><span class="badge">${b.threat}</span></div>
        <div style="font-size:11px;color:var(--text-muted)">${b.region}</div><div class="font-story" style="font-size:14px;color:var(--text-secondary);line-height:1.4">${b.lore}</div>
        <div style="font-size:11.5px;color:var(--text-primary);margin-top:3px">⚔️ <strong>Tactics:</strong> ${b.tactics}</div></div>`).join('')}</div>`;
    } else {
      bodyHtml = `<div style="font-size:12px;color:var(--text-secondary)">Play through any of the ${dialogues.length} written branching NPC dialogues directly in-game:</div>
        <div class="grid-2">${dialogues.map((d) => `<button class="card" data-launch-dlg="${d.id}" style="text-align:left;cursor:pointer;color:var(--text-primary)">
        <div style="font-size:13px;font-weight:700;color:var(--accent)">💬 ${d.npcName}</div><div style="font-size:11.5px;color:var(--text-secondary)">${d.title}</div>
        <div style="font-size:10.5px;color:var(--text-muted);margin-top:2px">${d.location}</div></button>`).join('')}</div>`;
    }
    const tabs: Array<[typeof this.journalTab, string]> = [['quests', `⚔️ Quests (${quests.length})`], ['hearths', `🔥 Seven Hearths (${state.cleansedHearths.length}/7)`], ['books', `📚 Books (${books.length})`], ['bestiary', '🐺 Bestiary'], ['dialogues', `💬 Dialogues (${dialogues.length})`]];
    container.innerHTML = modalShell('<h2 class="font-display" style="font-size:18px;color:var(--accent)">📜 Parish Journal & Lore Codex</h2>', `<div class="tabs-row">${tabs.map(([k, l]) => `<button class="btn btn-sm ${this.journalTab === k ? 'btn-primary' : ''}" data-jtab="${k}">${l}</button>`).join('')}</div>${bodyHtml}`);
    this.bindModalClose(container);
    container.querySelectorAll<HTMLElement>('[data-jtab]').forEach((el) => el.addEventListener('click', () => { this.journalTab = el.dataset.jtab as typeof this.journalTab; this.renderJournal(container); }));
    container.querySelectorAll<HTMLElement>('[data-scroll-quest]').forEach((el) => el.addEventListener('click', () => {
      container.querySelector<HTMLElement>(`[data-quest-id="${el.dataset.scrollQuest}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
    container.querySelectorAll<HTMLElement>('[data-select-book]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('page'); this.selectedBookId = el.dataset.selectBook!; this.renderJournal(container); }));
    container.querySelectorAll<HTMLElement>('[data-pick-blessing-hearth]').forEach((el) => el.addEventListener('click', () => { gameStore.state.pendingBlessingHearth = Number(el.dataset.pickBlessingHearth); gameStore.setModal('blessing'); }));
    container.querySelector('#btn-unlock-all-books')?.addEventListener('click', () => {
      for (const b of books) if (!state.unlockedBooks.includes(b.id)) state.unlockedBooks.push(b.id);
      audioSystem.playSfx('page'); gameStore.notifyToast(`All ${books.length} books unlocked for reading!`, 'clue'); this.renderJournal(container);
    });
    container.querySelectorAll<HTMLElement>('[data-launch-dlg]').forEach((el) => el.addEventListener('click', () => { gameStore.closeModal(); eventBus.emit('dialogue:open', { dialogueId: el.dataset.launchDlg! }); }));
  }
  public renderWorldMap(container: HTMLElement): void {
    const state = gameStore.state, regions = getCachedGameData()?.world.regions ?? [];
    const cardsHtml = regions.map((r) => {
      const cfg = getRegionConfig(r.id), isCur = state.currentRegionId === r.id;
      return `<div class="card ${isCur ? 'highlight' : ''}" style="display:flex;flex-direction:column;gap:5px"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong class="font-display" style="font-size:13.5px">${r.name}</strong><span class="badge">${cfg.dangerLevel}</span></div>
        <div style="font-size:11px;color:var(--text-muted)">${r.badge} • ${r.zone === 'overworld' ? 'Overworld' : 'Underground Dungeon'}</div><div style="font-size:12px;color:var(--text-secondary);line-height:1.35">${r.summary.slice(0, 118)}…</div>
        <div style="margin-top:auto;padding-top:6px;display:flex;justify-content:flex-end"><button class="btn btn-sm ${isCur ? '' : 'btn-primary'}" data-travel-region="${r.id}">${isCur ? '📍 Here — Center' : '🧭 Fast Travel →'}</button></div></div>`;
    }).join('');
    container.innerHTML = modalShell(
      `<div><h2 class="font-display" style="font-size:18px;color:var(--accent)">🗺️ Province of Montaillou & Valfoix</h2><div style="font-size:11.5px;color:var(--text-muted)">Illustrated 240×240 Pyrenean Topographic Map — Click any pin or region card to Fast Travel</div></div>`,
      `<div class="card" style="padding:8px;display:flex;flex-direction:column;gap:6px;align-items:center"><div style="position:relative;width:100%;max-width:460px;aspect-ratio:1/1;border-radius:10px;overflow:hidden;border:1px solid var(--border-strong)"><canvas id="world-map-canvas" width="384" height="384" style="width:100%;height:100%;display:block;cursor:pointer"></canvas></div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center;font-size:11px;color:var(--text-secondary)"><span><strong style="color:#facc15">●</strong> Your Company</span><span><strong style="color:#f97316">◆</strong> Hearth Dungeon</span><span><strong style="color:#38bdf8">◆</strong> Cleansed Hearth</span><span><strong style="color:#34d399">★</strong> Active Quest</span></div></div><div class="grid-2">${cardsHtml}</div>`
    );
    this.bindModalClose(container);
    const canvas = container.querySelector<HTMLCanvasElement>('#world-map-canvas');
    this.drawWorldMapCanvas(canvas, regions);
    const travel = (regId: string) => {
      const reg = regions.find((x) => x.id === regId);
      if (!reg) return;
      if (reg.id === 'dungeon_crypt' && !gameStore.isCryptUnlocked()) {
        gameStore.notifyToast(`Cleanse all 7 Hearth-Stones to unseal the Montaillou Sunken Catacombs (${gameStore.state.cleansedHearths.length}/7).`, 'clue'); return;
      }
      const cfg = getRegionConfig(reg.id);
      audioSystem.playSfx('magic'); gameStore.closeModal();
      if (reg.zone !== gameStore.state.zone) gameStore.setZone(reg.zone, cfg.spawnX, cfg.spawnZ, reg.id);
      else eventBus.emit('party:teleported', { x: cfg.spawnX, z: cfg.spawnZ });
      gameStore.notifyToast(`Arrived at ${reg.name}`, 'info');
    };
    container.querySelectorAll<HTMLElement>('[data-travel-region]').forEach((el) => el.addEventListener('click', () => travel(el.dataset.travelRegion!)));
    canvas?.addEventListener('click', (ev) => {
      const rect = canvas.getBoundingClientRect(), ow = getCachedGameData()?.world.zones.overworld;
      const wx = ((ev.clientX - rect.left) / rect.width) * (ow?.width ?? 240), wz = ((ev.clientY - rect.top) / rect.height) * (ow?.depth ?? 240);
      let best: (typeof regions)[number] | undefined, bestD = Infinity;
      for (const r of regions.filter((x) => x.zone === 'overworld')) { const d = Math.hypot(r.cam.x - wx, r.cam.z - wz); if (d < bestD) { bestD = d; best = r; } }
      if (best) travel(best.id);
    });
  }
  private drawWorldMapCanvas(canvas: HTMLCanvasElement | null, regions: Array<{ id: string; zone: string; name: string; cam: { x: number; z: number } }>): void {
    const ctx = canvas?.getContext('2d'), ow = getCachedGameData()?.world.zones.overworld;
    if (!ctx || !ow) return;
    const { width: mapW, depth: mapD } = ow, seed = gameStore.state.worldSeed;
    let img = this.cachedMapBase?.seed === seed ? this.cachedMapBase.img : null;
    if (!img) {
      img = ctx.createImageData(384, 384);
      for (let py = 0; py < 384; py++) {
        const gz = Math.min(mapD - 1, Math.floor((py / 384) * mapD));
        for (let px = 0; px < 384; px++) {
          const gx = Math.min(mapW - 1, Math.floor((px / 384) * mapW)), idx = gz * mapW + gx;
          const h = ow.height[idx] ?? 0, tt = ow.tileType[idx] ?? 0;
          let r = 68, g = 92, b = 56;
          if (tt === 8 || h < ow.waterLevel) { r = 28; g = 104; b = 142; }
          else if (tt === 4 || tt === 6) { r = 180; g = 166; b = 138; }
          else if (tt === 5) { r = 152; g = 128; b = 94; }
          else if (tt === 3) { r = 204; g = 168; b = 68; }
          else if (tt === 10) { r = 98; g = 58; b = 120; }
          else if (h >= 16.5 || tt === 15) { r = 220; g = 226; b = 234; }
          else if (h >= 11.5 || tt === 7) { r = 122; g = 118; b = 112; }
          else if (tt === 2) { r = 48; g = 78; b = 44; }
          else { const sh = Math.min(30, h * 2.2); r = 66 + sh; g = 94 + sh * 0.8; b = 52 + sh * 0.5; }
          const o = (py * 384 + px) * 4;
          img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
        }
      }
      this.cachedMapBase = { seed, img };
    }
    ctx.putImageData(img, 0, 0);
    if (ow.leyLines) {
      const cryptOpen = gameStore.isCryptUnlocked();
      for (const ley of ow.leyLines) {
        const clean = gameStore.state.cleansedHearths.includes(ley.id), fx = (ley.from[0] / mapW) * 384, fz = (ley.from[2] / mapD) * 384;
        if (cryptOpen) { ctx.strokeStyle = 'rgba(56,189,248,0.82)'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(fx, fz); ctx.lineTo((ley.to[0] / mapW) * 384, (ley.to[2] / mapD) * 384); ctx.stroke(); }
        ctx.fillStyle = clean ? '#38bdf8' : '#f97316';
        ctx.beginPath(); ctx.moveTo(fx, fz - 6); ctx.lineTo(fx + 5, fz); ctx.lineTo(fx, fz + 6); ctx.lineTo(fx - 5, fz); ctx.closePath();
        ctx.fill(); ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1; ctx.stroke();
      }
      if (cryptOpen) {
        const cc = ow.poiAnchors?.cryptCleft ?? [171, 17, 28], cx = (cc[0] / mapW) * 384, cz = (cc[2] / mapD) * 384;
        ctx.fillStyle = 'rgba(192,72,255,0.35)'; ctx.beginPath(); ctx.arc(cx, cz, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c084fc'; ctx.beginPath(); ctx.arc(cx, cz, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }
    const leader = gameStore.state.party[0], inDng = isDungeonZone(gameStore.state.zone);
    const parentReg = inDng ? regions.find((r) => r.id === DUNGEON_PARENT_REGION[gameStore.state.zone]) : undefined;
    const hasPlayer = Boolean(leader && (gameStore.state.zone === 'overworld' || parentReg));
    const plx = hasPlayer ? ((inDng && parentReg ? parentReg.cam.x : leader!.gridX) / mapW) * 384 : -999;
    const plz = hasPlayer ? ((inDng && parentReg ? parentReg.cam.z : leader!.gridZ) / mapD) * 384 : -999;
    ctx.font = 'bold 10px Inter, sans-serif'; ctx.textAlign = 'center';
    for (const r of regions.filter((x) => x.zone === 'overworld')) {
      const rx = (r.cam.x / mapW) * 384, rz = (r.cam.z / mapD) * 384, label = MAP_SHORT_LABELS[r.id] || r.name.split(' ')[0];
      const w = Math.max(54, label.length * 6.2 + 10);
      let top = rz + 7;
      if (hasPlayer && Math.abs(plx - rx) < w / 2 + 8 && plz >= top - 8 && plz <= top + 20) top = plz + 10;
      top = Math.min(368, Math.max(4, top));
      ctx.fillStyle = 'rgba(12,10,18,0.84)'; ctx.fillRect(rx - w / 2, top, w, 13);
      ctx.fillStyle = '#f8fafc'; ctx.fillText(label, rx, top + 10);
    }
    if (hasPlayer) {
      ctx.fillStyle = 'rgba(250,204,21,0.28)'; ctx.beginPath(); ctx.arc(plx, plz, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(plx, plz, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  public renderShop(container: HTMLElement): void {
    const state = gameStore.state, shop = SHOP_REGISTRY[state.activeShopId ?? 'blacksmith'];
    if (!shop) return;
    if (this.lastShopId !== shop.id) { this.lastShopId = shop.id; this.shopTab = 'buy'; }
    if (this.shopTab === 'forge' && !shop.hasForge) this.shopTab = 'buy';
    if (this.shopTab === 'brew' && !shop.hasBrewing) this.shopTab = 'buy';
    const sellable = state.inventory.filter((e) => { const it = ITEM_REGISTRY[e.itemId]; return it && it.slot !== 'quest' && it.value > 0 && e.qty > 0; });
    let tabBody = '';
    if (this.shopTab === 'buy') {
      tabBody = `<div class="grid-2">${shop.stock.map((id) => {
        const it = ITEM_REGISTRY[id];
        if (!it) return '';
        const eff = getEffectiveItemStats(it), canAfford = state.gold >= it.value;
        const stats = [eff.atk ? `+${eff.atk} ATK` : '', eff.def ? `+${eff.def} DEF` : '', eff.hp ? `+${eff.hp} HP` : '', it.healHp ? `Heal ${it.healHp}` : ''].filter(Boolean).join(' · ');
        return `<div class="card shop-item-card" style="border-color:${RARITY_BORDER[it.rarity]}">${renderItemArtBox(it, { size: 'sm', temperTier: eff.tier })}<div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:700">${it.name}${eff.tier > 0 ? ` +${eff.tier}` : ''} <span class="badge ${rarityClass(it.rarity)}">${rarityLabel(it.rarity)}</span></div>
          <div style="font-size:11px;color:var(--accent);margin-top:2px">${stats || SLOT_DISPLAY[it.slot]} • ⚖️ ${getItemWeight(it.id)} lb</div>
          ${it.passiveText ? `<div style="font-size:10.5px;color:#34d399">★ ${it.passiveText}</div>` : ''}<div style="font-size:11px;color:var(--text-secondary)">${it.description}</div></div>
          <button class="btn btn-sm ${canAfford ? 'btn-primary' : ''}" data-buy-id="${it.id}" ${canAfford ? '' : 'disabled'}>💰 ${it.value}g</button></div>`;
      }).join('')}</div>`;
    } else if (this.shopTab === 'sell') {
      tabBody = `${shop.hasBulkSell ? '<div style="display:flex;justify-content:flex-end;margin-bottom:6px"><button class="btn btn-sm btn-primary" id="btn-sell-surplus">💰 Sell All Surplus Common Gear</button></div>' : ''}<div class="grid-2">${sellable.length ? sellable.map((e) => {
        const it = ITEM_REGISTRY[e.itemId];
        if (!it) return '';
        const price = Math.max(1, Math.floor(it.value * 0.5));
        return `<div class="card shop-item-card">${renderItemArtBox(it, { size: 'sm', qty: e.qty, temperTier: state.temperedLevels[it.id] ?? 0 })}<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:700">${it.name} ${e.qty > 1 ? `×${e.qty}` : ''}</div><div style="font-size:11px;color:var(--text-secondary)">${it.description}</div></div><button class="btn btn-sm" data-sell-id="${it.id}">Sell +${price}g</button></div>`;
      }).join('') : '<div class="card" style="font-size:13px;color:var(--text-muted)">No sellable items in your satchel.</div>'}</div>`;
    } else if (this.shopTab === 'forge') {
      const gear: Array<{ heroName: string; item: ItemDef; tier: number }> = [];
      for (const h of state.party) for (const id of [h.weaponId, h.armorId]) { const it = ITEM_REGISTRY[id]; if (it) gear.push({ heroName: h.name, item: it, tier: state.temperedLevels[it.id] ?? 0 }); }
      tabBody = `<div class="card" style="font-size:12px;color:var(--text-secondary)"><strong>Forge Materials:</strong> ${renderInlineItemThumb(ITEM_REGISTRY.mat_roman_silver_ore, 18)} Roman Silver Ore ×${gameStore.getItemQty('mat_roman_silver_ore')} • ${renderInlineItemThumb(ITEM_REGISTRY.mat_black_hearth_ember, 18)} Black Hearth Ember ×${gameStore.getItemQty('mat_black_hearth_ember')}
        <div style="font-size:11px;margin-top:3px">+1 Steel (60g) → +2 Silver-Inlaid (140g + 2 Ore) → +3 Hearth-Blessed (260g + 1 Ember) • Weapons +2 ATK/tier, Armor +1 DEF & +4 HP/tier</div></div>
        <div class="grid-2">${gear.map(({ heroName, item, tier }) => {
          const next = tier + 1, costLabel = tier >= 3 ? 'MAX +3' : next === 1 ? '🔨 +1 (60g)' : next === 2 ? '🔨 +2 (140g + 2 Ore)' : '🔨 +3 (260g + 1 Ember)';
          return `<div class="card shop-item-card">${renderItemArtBox(item, { size: 'sm', temperTier: tier })}<div style="flex:1;min-width:0">
            <div style="font-size:13px;font-weight:700">${item.name} ${tier > 0 ? `<span class="badge">+${tier}</span>` : ''}</div><div style="font-size:11px;color:var(--text-muted)">Equipped by ${heroName}</div>
            <div class="rpg-inspector-stats" style="margin-top:3px">${formatItemStatPills(item)}</div></div><button class="btn btn-sm ${tier < 3 ? 'btn-primary' : ''}" data-temper-id="${item.id}" ${tier >= 3 ? 'disabled' : ''}>${costLabel}</button></div>`;
        }).join('')}</div>`;
    } else if (this.shopTab === 'brew') {
      tabBody = `<div class="card" style="font-size:12px;color:var(--text-secondary)"><strong>Gathered Herbs:</strong> ${renderInlineItemThumb(ITEM_REGISTRY.mat_frost_lavender, 18)} Frost-Lavender ×${gameStore.getItemQty('mat_frost_lavender')} • ${renderInlineItemThumb(ITEM_REGISTRY.mat_ironroot, 18)} Alpine Ironroot ×${gameStore.getItemQty('mat_ironroot')}</div>
        <div class="grid-2">${BREW_RECIPES.map((rec) => {
          const res = ITEM_REGISTRY[rec.resultItemId];
          if (!res) return '';
          const mats = rec.materials.map((m) => `${m.qty}× ${ITEM_REGISTRY[m.itemId]?.name}`).join(' + ');
          const can = rec.materials.every((m) => gameStore.getItemQty(m.itemId) >= m.qty) && state.gold >= rec.goldCost;
          return `<div class="card shop-item-card">${renderItemArtBox(res, { size: 'sm', qty: rec.qty })}<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:700">${res.name} ×${rec.qty}</div><div style="font-size:11px;color:var(--accent)">Requires: ${rec.goldCost}g + ${mats}</div></div><button class="btn btn-sm ${can ? 'btn-primary' : ''}" data-brew-id="${rec.id}" ${can ? '' : 'disabled'}>🧪 Brew</button></div>`;
        }).join('')}</div>`;
    }
    container.innerHTML = modalShell(
      `<div><h2 class="font-display" style="font-size:18px;color:var(--accent)">🛒 ${shop.name}</h2><div style="font-size:11.5px;color:var(--text-muted)">${shop.keeper} • ${shop.location} • Your Treasury: 💰 <strong style="color:var(--accent)">${state.gold}g</strong></div></div>`,
      `<div class="card font-story" style="font-size:15px;color:var(--text-secondary);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span>"${shop.greeting}"</span>${shop.hasFeast ? `<button class="btn btn-sm btn-primary" id="btn-tavern-feast" ${state.gold < 25 ? 'disabled' : ''}>🍖 Pyrenean Hearth-Feast (25g)</button>` : ''}</div>
      <div class="tabs-row">
        <button class="btn btn-sm ${this.shopTab === 'buy' ? 'btn-primary' : ''}" data-stab="buy">🪙 Buy (${shop.stock.length})</button>
        <button class="btn btn-sm ${this.shopTab === 'sell' ? 'btn-primary' : ''}" data-stab="sell">💰 Sell (${sellable.length})</button>
        ${shop.hasForge ? `<button class="btn btn-sm ${this.shopTab === 'forge' ? 'btn-primary' : ''}" data-stab="forge">🔨 3-Tier Forge</button>` : ''}
        ${shop.hasBrewing ? `<button class="btn btn-sm ${this.shopTab === 'brew' ? 'btn-primary' : ''}" data-stab="brew">🧪 Herbal Brewing</button>` : ''}
      </div>${tabBody}`
    );
    this.bindModalClose(container);
    container.querySelectorAll<HTMLElement>('[data-stab]').forEach((el) => el.addEventListener('click', () => { this.shopTab = el.dataset.stab as typeof this.shopTab; this.renderShop(container); }));
    container.querySelectorAll<HTMLElement>('[data-buy-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.buyItem(el.dataset.buyId!)) audioSystem.playSfx('coin'); }));
    container.querySelectorAll<HTMLElement>('[data-sell-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.sellItem(el.dataset.sellId!)) audioSystem.playSfx('coin'); }));
    container.querySelector('#btn-sell-surplus')?.addEventListener('click', () => { audioSystem.playSfx('coin'); gameStore.sellAllSurplusCommonGear(); });
    container.querySelectorAll<HTMLElement>('[data-temper-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.temperItem(el.dataset.temperId!)) audioSystem.playSfx('bell'); }));
    container.querySelectorAll<HTMLElement>('[data-brew-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.brewRecipe(el.dataset.brewId!)) audioSystem.playSfx('heal'); }));
    container.querySelector('#btn-tavern-feast')?.addEventListener('click', () => { if (gameStore.buyTavernFeast()) audioSystem.playSfx('hearth'); });
  }
  public renderWell(container: HTMLElement): void {
    const state = gameStore.state, well = state.activeWell;
    if (!well) return;
    const heroIdx = Math.max(0, Math.min(state.party.length - 1, state.selectedHeroIndex)), hero = state.party[heroIdx] ?? state.party[0];
    if (!hero) return;
    const regName = getCachedGameData()?.world.regions.find((r) => r.id === well.region)?.name ?? well.region.replace(/_/g, ' ');
    const desc = well.region === 'valfoix'
      ? 'Clear cistern water from the Ariège limestone aquifer fills the West Quarter masonry well, a banded oak bucket swaying from its iron windlass.'
      : 'Ice-cold mountain spring water drawn from deep beneath the Pyrenean crag glints inside the mossy stone curb.';
    const actions = WELL_ACTIONS.filter((a) => !a.isAvailable || a.isAvailable(hero, well));
    const heroesHtml = state.party.map((h, i) => `<button class="btn btn-sm ${i === heroIdx ? 'btn-primary' : ''}" data-well-hero="${i}">${shortUnitName(h.name, true)} (${h.hp}/${h.maxHp})</button>`).join('');
    const actsHtml = actions.map((a) => `<button class="dialogue-choice tag-matched" data-well-action="${a.id}"><div style="font-weight:700">${a.icon} ${a.label(hero, well)}</div><div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px">${a.detail(hero, well)}</div></button>`).join('');
    container.innerHTML = `<div class="dialogue-backdrop" id="modal-backdrop" style="pointer-events:auto"><div class="panel dialogue-card" style="width:min(540px,100%)">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px"><div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><strong class="font-display" style="font-size:17px;color:var(--accent)">🪣 ${well.label}</strong><span class="badge">Fresh Spring</span></div>
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${regName}</div></div>
        <button class="btn btn-sm" id="modal-close-btn">✕ Step Back</button></div>
      <div class="font-story" style="font-size:16px;line-height:1.5;color:var(--text-primary)">${desc}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:11.5px;color:var(--text-muted)">Drinker:</span>${heroesHtml}</div>
      <div style="display:flex;flex-direction:column;gap:7px;margin-top:2px">${actsHtml}</div></div></div>`;
    this.bindModalClose(container);
    container.querySelectorAll<HTMLElement>('[data-well-hero]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('click'); gameStore.selectHero(Number(el.dataset.wellHero)); }));
    container.querySelectorAll<HTMLElement>('[data-well-action]').forEach((el) => el.addEventListener('click', () => { gameStore.runWellAction(el.dataset.wellAction!, heroIdx); }));
  }
  public renderHearthBlessing(container: HTMLElement): void {
    const num = gameStore.state.pendingBlessingHearth, cfg = num ? HEARTH_BLESSING_CHOICES[num] : undefined;
    if (!num || !cfg) return;
    container.innerHTML = modalShell(
      `<div><span class="badge">Hearth-Stone #${num} Purified!</span><h2 class="font-display" style="font-size:20px;color:var(--accent);margin-top:4px">🔥 Choose a Permanent Party Blessing</h2><div style="font-size:12px;color:var(--text-secondary)">${cfg.regionName} • Ley-line turned celestial blue!</div></div>`,
      `<div class="grid-2">${cfg.options.map((o) => `<button class="card highlight" data-choose-blessing="${o.id}" style="text-align:left;cursor:pointer;color:var(--text-primary);display:flex;flex-direction:column;gap:6px;padding:14px">
        <div style="font-size:16px;font-weight:700;color:var(--accent)">${o.icon} ${o.name}</div><div class="font-story" style="font-size:15px;color:var(--text-secondary);line-height:1.45">${o.effect}</div>
        <span class="badge" style="margin-top:auto;align-self:flex-start">Select Permanent Perk →</span></button>`).join('')}</div>`,
      { boxStyle: 'max-width:620px', backdropId: false, closeBtn: '' }
    );
    container.querySelectorAll<HTMLElement>('[data-choose-blessing]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('hearth'); gameStore.chooseHearthBlessing(num, el.dataset.chooseBlessing as HearthBlessingId); }));
  }
  public renderCombatVictory(container: HTMLElement): void {
    const sum = gameStore.state.combatVictorySummary;
    if (!sum) return;
    const lootHtml = sum.lootItemIds.length ? `<div><strong style="font-size:13px;color:var(--accent)">Spoils Recovered</strong><div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">${sum.lootItemIds.map((id, idx) => {
      const it = ITEM_REGISTRY[id]; if (!it) return '';
      const canEq = ['weapon', 'armor', 'relic', 'ring'].includes(it.slot);
      const eqBtn = canEq ? `<button class="btn btn-sm btn-primary" data-quick-equip="${idx}">Quick Equip</button>` : '';
      return `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;border-color:${RARITY_BORDER[it.rarity]}"><span style="font-size:12.5px"><strong>${it.icon} ${it.name}</strong> <span class="badge">${it.rarity}</span></span><div style="display:flex;gap:6px;align-items:center"><button class="btn btn-sm" data-take-loot="${idx}">Take</button>${eqBtn}</div></div>`;
    }).join('')}</div></div>` : '';
    const xpHtml = gameStore.state.party.map((h) => {
      const pct = Math.min(100, Math.round((h.xp / (h.level * 120)) * 100));
      return `<div style="font-size:12px"><div style="display:flex;justify-content:space-between"><strong>${h.name} (Lv ${h.level})</strong><span>${h.xp}/${h.level * 120} XP</span></div><div class="hp-bar-track" style="margin-top:3px"><div class="hp-bar-fill" style="width:${pct}%;background:var(--accent)"></div></div></div>`;
    }).join('');
    container.innerHTML = modalShell(
      `<div><span class="badge">Skirmish Won</span><h2 class="font-display" style="font-size:20px;color:var(--accent);margin-top:4px">⚔️ Victory on the Tabletop!</h2></div>`,
      `<div style="font-size:12.5px;color:var(--text-secondary)">Vanquished: <strong>${sum.defeatedNames.join(', ')}</strong></div><div class="card" style="display:flex;gap:18px;flex-wrap:wrap;font-size:14px"><div>✨ <strong>+${sum.xpGained} XP</strong> per hero</div><div>💰 <strong>+${sum.goldGained} silver deniers</strong></div></div>
      ${sum.levelUps.length ? `<div class="card highlight" style="font-size:13px;font-weight:700;color:var(--accent)">⭐ LEVEL UP! ${sum.levelUps.map((l) => `${l.heroName} → Level ${l.newLevel}`).join(' • ')}</div>` : ''}<div style="display:flex;flex-direction:column;gap:6px">${xpHtml}</div>${lootHtml}`,
      { boxStyle: 'max-width:580px', closeBtn: '<button class="btn btn-sm btn-primary" id="modal-close-btn">Continue →</button>' }
    );
    this.bindModalClose(container);
    container.querySelectorAll<HTMLElement>('[data-take-loot]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('click'); gameStore.claimVictoryLoot(Number(el.dataset.takeLoot), 'take'); }));
    container.querySelectorAll<HTMLElement>('[data-quick-equip]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('click'); gameStore.claimVictoryLoot(Number(el.dataset.quickEquip), 'equip', gameStore.state.selectedHeroIndex); }));
  }
  public renderVictory(container: HTMLElement): void {
    const state = gameStore.state, completedQuests = Object.values(state.questProgress).filter((q) => q.status === 'completed').length;
    const ending = state.endingChoice, epilogueBook = getCachedGameData()?.story.books.find((b) => b.id === 'book_22_epilogue_decree');
    const moralEntries = Object.entries(state.moralFlags).filter(([k]) => !k.startsWith('met_'));
    const storyHtml = !ending
      ? `<div class="card font-story" style="font-size:16.5px;line-height:1.6">The wicker colossus collapses in a shower of violet sparks before the Seventh-Hearth Obelisk. Beneath the hilltop Château de Montaillou, the ley-lines of the Pyrenees pulse awaiting your hand. Choose the fate of Montaillou:</div>
        <div class="grid-2"><button class="card highlight" id="ending-rekindle-btn" style="text-align:left;cursor:pointer;color:var(--text-primary)">
          <strong class="font-display" style="font-size:15px;color:var(--accent)">☀️ Rekindle the Seven Hearths</strong>
          <div class="font-story" style="font-size:14.5px;color:var(--text-secondary);margin-top:4px">Invert the Coven's ritual with Montaillou's Parish Seal, purifying every valley stone and restoring warmth to the Pyrenees.</div></button>
        <button class="card" id="ending-ember-btn" style="text-align:left;cursor:pointer;color:var(--text-primary)">
          <strong class="font-display" style="font-size:15px;color:#c084fc">🌑 Claim the Black Ember</strong>
          <div class="font-story" style="font-size:14.5px;color:var(--text-secondary);margin-top:4px">Seize the ancient pre-Roman conduit for your own company, commanding the mountain's hidden ley-power from the Château throne.</div></button></div>`
      : `<div class="card highlight font-story" style="font-size:16px;line-height:1.6">${ending === 'rekindle'
          ? 'Golden fire races outward from the Sunken Crypt along all seven ley-lines. Above in Montaillou, Father Bernard rings the parish bell as snow melts from the eaves and every hearth burns warm once more.'
          : 'Violet-gold fire coils around your gauntlet as the Seven Hearths bow to a new master. From Valfoix to the high snowline, the Pyrenees will remember the night Montaillou changed hands.'}</div>
        ${epilogueBook ? `<div class="card font-story" style="font-size:14.5px;line-height:1.5;max-height:160px;overflow-y:auto"><strong class="font-display" style="color:var(--accent)">📜 ${epilogueBook.title}</strong><div style="margin-top:5px;white-space:pre-line">${epilogueBook.body}</div></div>` : ''}`;
    container.innerHTML = modalShell(
      `<div><span class="badge">Climax of Montaillou</span><h2 class="font-display" style="font-size:22px;color:var(--accent);margin-top:4px">${ending ? (ending === 'rekindle' ? '🔥 The Seven Hearths Rekindled' : '🌑 Sovereign of the Black Ember') : '⚔️ The Hollow Shepherd Vanquished!'}</h2></div>`,
      `${storyHtml}<div class="card"><strong class="font-display" style="font-size:14px;color:var(--accent)">📜 Chronicle Summary</strong><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-top:8px;font-size:12.5px">
        <div>🔥 Hearths Cleansed: <strong>${state.cleansedHearths.length}/7</strong></div><div>💀 Foes Vanquished: <strong>${state.enemiesSlainCount}</strong></div><div>📜 Quests Completed: <strong>${completedQuests}/10</strong></div><div>📚 Codex Books: <strong>${state.unlockedBooks.length}/22</strong></div><div>🔍 Clues Found: <strong>${state.discoveredClues.length}</strong></div><div>💰 Treasury: <strong>${state.gold}g</strong></div></div>
        ${moralEntries.length ? `<div style="font-size:11.5px;color:var(--text-secondary);margin-top:8px">⚖️ Decisions Recorded: ${moralEntries.map(([k, v]) => `${k}: ${v}`).join(' • ')}</div>` : ''}</div>
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap"><button class="btn" id="victory-explore-btn">🗺️ Continue Post-Game Exploration</button><button class="btn btn-primary" id="victory-newgame-btn">⚔️ New Company</button></div>`,
      { boxStyle: 'max-width:700px', backdropId: false, closeBtn: '<button class="btn btn-sm" id="modal-close-btn">✕ Continue Exploring</button>' }
    );
    this.bindModalClose(container);
    container.querySelector('#ending-rekindle-btn')?.addEventListener('click', () => { audioSystem.playSfx('hearth'); gameStore.chooseEnding('rekindle'); });
    container.querySelector('#ending-ember-btn')?.addEventListener('click', () => { audioSystem.playSfx('magic'); gameStore.chooseEnding('black_ember'); });
    container.querySelector('#victory-explore-btn')?.addEventListener('click', () => { audioSystem.playSfx('click'); gameStore.closeModal(); });
    container.querySelector('#victory-newgame-btn')?.addEventListener('click', () => { audioSystem.playSfx('click'); gameStore.closeModal(); gameStore.setMode('party_select'); });
  }
  private bindModalClose(container: HTMLElement): void {
    container.querySelector('#modal-close-btn')?.addEventListener('click', () => { audioSystem.playSfx('click'); gameStore.closeModal(); });
    container.querySelector('#modal-backdrop')?.addEventListener('click', (e) => { if ((e.target as HTMLElement).id === 'modal-backdrop') gameStore.closeModal(); });
  }
}
