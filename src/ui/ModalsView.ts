import { getCachedGameData } from '../core/dataLoader';
import { eventBus } from '../core/eventBus';
import { gameStore, getXpForNextLevel, WELL_ACTIONS } from '../core/gameState';
import { localizeDom, trBestiary, trBook, trMapPin, trQuest, trText } from '../core/i18n';
import type { EquipSlot, HeroState, HearthBlessingId, ItemDef, LootContainerState, ProfessionId } from '../core/types';
import { getHeroBand, HERO_CLASSES } from '../data/classes';
import {
  ALL_EQUIP_SLOTS, ARMOR_EQUIP_SLOTS, BAG_GRID_SLOTS, BREW_RECIPES, computeHeroEquipLoad, computePartyPackWeight,
  getHeroEquipSignature, getHeroSlotId, getItemWeight, HEARTH_BLESSING_CHOICES, isArmorSlot, isEquipSlot, ITEM_REGISTRY, SHOP_REGISTRY,
} from '../data/items';
import { CRAFT_RECIPES, formatTimeOfDay, getOstalTierLabel, getProfessionXpThreshold, getSuspicionTier, isNightCurfew, OSTAL_DEFS, PROFESSION_DEFS } from '../data/professions';
import { getPoiCardActions, getRegionalOstal, POI_META } from '../data/poiMechanics';
import { DUNGEON_PARENT_REGION, getRegionConfig, isDungeonZone } from '../data/regions';
import { audioSystem } from '../systems/AudioSystem';
import { questSystem } from '../systems/QuestSystem';
import { ensureZoneTerrainUnpacked } from '../world/worldMath';
import { armoryPreview3D } from './ArmoryPreview3D';
import { getHeroPortraitUrl, rarityAccentColor, rarityClass, rarityLabel, renderInlineItemThumb, renderItemArtBox } from './itemIcon';
import { shortUnitName } from './nameFormat';
const RARITY_BORDER: Record<ItemDef['rarity'], string> = { relic: '#f59e0b', rare: '#38bdf8', uncommon: '#10b981', common: 'var(--border-muted)' };
const RARITY_RANK: Record<ItemDef['rarity'], number> = { relic: 4, rare: 3, uncommon: 2, common: 1 };
const SLOT_RANK: Record<ItemDef['slot'], number> = { weapon: 1, head: 2, torso: 3, cloak: 4, gloves: 5, legs: 6, boots: 7, relic: 8, ring: 9, consumable: 10, throwable: 11, material: 12, quest: 13 };
const SLOT_DISPLAY: Record<ItemDef['slot'], string> = {
  weapon: 'Weapon', head: 'Head', torso: 'Torso', cloak: 'Cloak', gloves: 'Gloves', legs: 'Legs', boots: 'Boots',
  relic: 'Relic', ring: 'Ring / Seal', consumable: 'Provision', throwable: 'Throwable', material: 'Material', quest: 'Quest Item',
};
const EQUIP_SLOT_META: Record<EquipSlot, [string, string]> = {
  weapon: ['Weapon', '⚔️'], head: ['Head', '🪖'], torso: ['Torso', '🛡️'], cloak: ['Cloak', '🧥'],
  gloves: ['Gloves', '🧤'], legs: ['Legs', '👖'], boots: ['Boots', '🥾'], relic: ['Relic', '🔮'], ring: ['Ring', '💍'],
};
const HEARTH_NAMES = [
  '1. High Shepherd Passes', '2. Whispering Pine Crossroads', '3. Golden Wheat Farms',
  '4. Weeping River Shrine', '5. Old Roman Silver Mines', '6. Sunken Abbey of Sainte-Croix', '7. Watchtower Ridge Beacon',
];
const MAP_SHORT_LABELS: Record<string, string> = {
  montaillou: 'Montaillou', prades_village: 'Prades', comus_pastures: 'Comus', camurac_frontier: 'Camurac',
  gorges_de_la_frau: 'Gorges Frau', montsegur_crag: 'Montségur', ax_les_thermes: 'Ax-les-Thermes',
  hamlet_switchback: 'Switchback', shepherd_passes: 'High Passes', pine_crossroads: 'Crossroads',
  valfoix: 'Valfoix', wheat_farms: 'Wheat Farms', river_shrine: 'River Shrine', silver_mines: 'Silver Mines', sunken_abbey: 'Sunken Abbey', watchtower_ridge: 'Watchtower',
};
export function getEffectiveItemStats(item: ItemDef): { atk: number; def: number; hp: number; tier: number } {
  const tb = gameStore.getTemperBonus(item.id);
  return { atk: (item.atkBonus ?? 0) + tb.atk, def: (item.defBonus ?? 0) + tb.def, hp: (item.hpBonus ?? 0) + tb.hp, tier: tb.tier };
}
function getHeroEquippedForSlot(hero: HeroState, slot: ItemDef['slot']): ItemDef | undefined {
  if (!isEquipSlot(slot)) return undefined;
  const curId = getHeroSlotId(hero, slot);
  return curId ? ITEM_REGISTRY[curId] : undefined;
}
export function getUpgradeState(hero: HeroState, candidate: ItemDef): 'up' | 'down' | null {
  if (!isEquipSlot(candidate.slot)) return null;
  const cur = getHeroEquippedForSlot(hero, candidate.slot);
  const score = (it?: ItemDef) => {
    if (!it) return 0;
    const eff = getEffectiveItemStats(it);
    return eff.atk * 3 + eff.def * 3 + eff.hp * 0.5 + (it.hpRegen ?? 0) * 12 + (it.moveBonus ?? 0) * 4 + (it.rangeBonus ?? 0) * 4 + (it.passiveId ? 3 : 0);
  };
  const diff = score(candidate) - score(cur);
  return diff >= 1 ? 'up' : diff <= -1 ? 'down' : null;
}
export function formatComparisonDelta(hero: HeroState, candidate: ItemDef): string {
  const cur = getHeroEquippedForSlot(hero, candidate.slot);
  const ce = getEffectiveItemStats(candidate), ue = cur ? getEffectiveItemStats(cur) : { atk: 0, def: 0, hp: 0, tier: 0 };
  const dr = Math.round(((candidate.hpRegen ?? 0) - (cur?.hpRegen ?? 0)) * 100) / 100;
  const diffs: Array<[number, string]> = [[ce.atk - ue.atk, 'ATK'], [ce.def - ue.def, 'DEF'], [ce.hp - ue.hp, 'HP'], [dr, 'HP/s'], [(candidate.moveBonus ?? 0) - (cur?.moveBonus ?? 0), 'SPD'], [(candidate.rangeBonus ?? 0) - (cur?.rangeBonus ?? 0), 'RNG']];
  const parts = diffs.filter(([d]) => d !== 0).map(([d, lbl]) => `<span class="${d > 0 ? 'stat-pos' : 'stat-neg'}">${d > 0 ? '+' : ''}${lbl === 'HP/s' ? d.toFixed(2) : d} ${lbl}</span>`);
  const prefix = cur ? `<span style="color:var(--text-muted)">vs ${cur.name}${ue.tier > 0 ? ` +${ue.tier}` : ''}:</span> ` : '<span style="color:var(--text-muted)">Empty slot:</span> ';
  return prefix + (parts.length ? parts.join(' · ') : '<span style="color:var(--text-muted)">Equal base stats</span>');
}
export function formatItemStatPills(item: ItemDef): string {
  const { atk, def, hp } = getEffectiveItemStats(item), pills: string[] = [];
  if (atk) pills.push(`<span class="inv-stat-chip">+${atk} ATK</span>`);
  if (def) pills.push(`<span class="inv-stat-chip">+${def} DEF</span>`);
  if (hp) pills.push(`<span class="inv-stat-chip">+${hp} HP</span>`);
  if (item.hpRegen) pills.push(`<span class="inv-stat-chip chip-heal">+${item.hpRegen.toFixed(2)} HP/s</span>`);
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
function windowShell(subHtml: string, bodyHtml: string): string {
  return `<div class="wm-panel-inner">${subHtml ? `<div class="wm-subbar">${subHtml}</div>` : ''}<div class="modal-body">${bodyHtml}</div></div>`;
}
const isGearSlot = (s: ItemDef['slot']): s is EquipSlot => isEquipSlot(s);
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
type BagSource = { kind: 'satchel'; itemId: string } | { kind: 'equipped'; slot: EquipSlot; itemId: string } | { kind: 'loot'; itemId: string };
export class ModalsView {
  private journalTab: 'quests' | 'tribunal' | 'hearths' | 'books' | 'bestiary' = 'quests';
  private campProfTab: ProfessionId = 'herbalism';
  private bagTab: 'all' | 'gear' | 'consumables' | 'materials' | 'quest' = 'all';
  private bagSort: 'custom' | 'rarity' | 'slot' | 'value' | 'weight' = 'custom';
  private bagMobilePane: 'loadout' | 'satchel' = 'loadout';
  private selectedBagSource: BagSource | null = null;
  private lastPreviewSig = ''; private suppressClickUntil = 0; private noteSaveTimer = 0;
  private selectedQuestDlg = new Map<string, string | null>();
  private shopTab: 'buy' | 'sell' | 'forge' | 'brew' = 'buy';
  private shopFilter: 'all' | 'weapons' | 'armor' | 'supplies' = 'all';
  private lastShopId: string | null = null;
  private selectedBookId: string | null = null;
  private spotlightQuestIds: string[] = []; private spotlightNewlyAdded = false; private spotlightSource = '';
  private cachedMapBase: { seed: number; img: ImageData } | null = null;
  public openJournalBook(bookId: string): void { this.journalTab = 'books'; this.selectedBookId = bookId; }
  public openJournalTribunal(): void { this.journalTab = 'tribunal'; }
  public openJournalQuests(questIds: string[], newlyAdded: boolean, sourceLabel: string): void {
    this.journalTab = 'quests'; this.spotlightQuestIds = [...questIds]; this.spotlightNewlyAdded = newlyAdded; this.spotlightSource = sourceLabel;
  }
  public resetQuestSpotlight(): void { this.spotlightQuestIds = []; this.spotlightNewlyAdded = false; this.spotlightSource = ''; }
  public resetShopSession(): void { this.lastShopId = null; this.shopTab = 'buy'; }
  private getSortedIds(ids: string[], mode: 'rarity' | 'slot' | 'value' | 'weight'): string[] {
    return [...ids].sort((a, b) => {
      const ia = ITEM_REGISTRY[a], ib = ITEM_REGISTRY[b];
      if (!ia || !ib) return 0;
      if (mode === 'rarity') return RARITY_RANK[ib.rarity] - RARITY_RANK[ia.rarity] || SLOT_RANK[ia.slot] - SLOT_RANK[ib.slot] || ib.value - ia.value;
      if (mode === 'slot') return SLOT_RANK[ia.slot] - SLOT_RANK[ib.slot] || RARITY_RANK[ib.rarity] - RARITY_RANK[ia.rarity];
      if (mode === 'value') return ib.value - ia.value || RARITY_RANK[ib.rarity] - RARITY_RANK[ia.rarity];
      return getItemWeight(ib.id) - getItemWeight(ia.id);
    });
  }
  private buildHeroTabsHtml(heroIdx: number): string {
    return gameStore.state.party.map((h, i) => {
      const hPct = Math.max(0, Math.min(100, Math.round((h.hp / Math.max(1, h.maxHp)) * 100)));
      const hXpNext = getXpForNextLevel(h.level), hXpPct = h.level >= 5 ? 100 : Math.max(0, Math.min(100, Math.round((h.xp / Math.max(1, hXpNext)) * 100)));
      const hLoad = computeHeroEquipLoad(h), hBand = getHeroBand(h.hp, h.maxHp, h.classId);
      return `<button class="rpg-hero-tab ${i === heroIdx ? 'active' : ''}" data-bag-hero="${i}"><img class="rpg-hero-tab-avatar" src="${getHeroPortraitUrl(h.classId)}" alt="${h.name}" loading="eager" decoding="sync" /><div class="rpg-hero-tab-info">
        <div class="rpg-hero-tab-name"><span>${shortUnitName(h.name, true)}${h.wellFed ? ' 🍖' : ''}</span><span class="rpg-hero-tab-lvl party-chip-lvl"><b>Lv${h.level}</b><span class="party-chip-xp-track"><i class="party-chip-xp-fill" style="width:${hXpPct}%"></i></span></span></div>
        <div class="hp-bar-track" style="height:4px;margin-top:3px"><div class="hp-bar-fill" style="width:${hPct}%;background:${hBand.badgeColor}"></div></div>
        <div class="rpg-hero-tab-sub"><span>${h.hp}/${h.maxHp} HP</span><span class="load-text load-tier-${hLoad.tier.toLowerCase()}">${hLoad.current}/${hLoad.max} lb</span></div></div></button>`;
    }).join('');
  }
  private buildEquipSlotHtml(slotKey: EquipSlot, item: ItemDef | null | undefined, temper = 0, compact = false): string {
    const [label, glyph] = EQUIP_SLOT_META[slotKey];
    const sel = this.selectedBagSource?.kind === 'equipped' && this.selectedBagSource.slot === slotKey;
    const rightBtn = item
      ? `<span style="display:inline-flex;align-items:center;gap:2px;white-space:nowrap"><span class="equip-slot-wt">${getItemWeight(item.id)}lb</span><button class="equip-unequip-x" data-quick-unequip="${slotKey}" title="Unequip to Satchel" aria-label="Unequip ${label}">✕</button></span>`
      : '';
    const artSz = compact ? 'sm' : 'md';
    const art = item ? renderItemArtBox(item, { size: artSz, temperTier: temper, selected: sel }) : `<div class="inv-art-frame inv-art-${artSz} inv-slot-empty"><span>${glyph}</span></div>`;
    const tip = item ? `${item.name} (${getItemWeight(item.id)} lb) — Click to inspect, double-click or drag to satchel to unequip` : `Empty ${label} slot — Drag a ${label.toLowerCase()} here`;
    return `<div class="equip-slot-card ${sel ? 'is-selected' : ''} ${item ? rarityClass(item.rarity) : 'is-empty'}" data-equip-slot="${slotKey}" data-equip-slot-item="${item?.id ?? ''}" title="${tip}">
      <div class="equip-slot-head"><span class="equip-slot-label">${label}</span>${rightBtn}</div>${art}<div class="equip-slot-name">${item ? item.name : 'Empty'}</div></div>`;
  }
  private resolveSatchelData(hero: HeroState, activeLoot?: LootContainerState) {
    gameStore.syncBagSlots();
    const state = gameStore.state, qtyMap = new Map(state.inventory.filter((e) => ITEM_REGISTRY[e.itemId] && e.qty > 0).map((e) => [e.itemId, e.qty]));
    const allIds = Array.from(qtyMap.keys());
    const counts = {
      all: allIds.length, gear: allIds.filter((id) => isGearSlot(ITEM_REGISTRY[id].slot)).length,
      consumables: allIds.filter((id) => ['consumable', 'throwable'].includes(ITEM_REGISTRY[id].slot)).length,
      materials: allIds.filter((id) => ITEM_REGISTRY[id].slot === 'material').length,
      quest: allIds.filter((id) => ITEM_REGISTRY[id].slot === 'quest').length,
    };
    let slotIds: Array<string | null>;
    if (this.bagTab === 'all') {
      const cap = Math.max(BAG_GRID_SLOTS, Math.ceil(state.bagSlots.length / 8) * 8);
      slotIds = Array.from({ length: cap }, (_, i) => { const id = state.bagSlots[i]; return id && qtyMap.has(id) ? id : null; });
    } else {
      const matching = allIds.filter((id) => {
        const s = ITEM_REGISTRY[id].slot;
        if (this.bagTab === 'gear') return isGearSlot(s);
        if (this.bagTab === 'consumables') return s === 'consumable' || s === 'throwable';
        return s === (this.bagTab === 'materials' ? 'material' : 'quest');
      });
      const ordered = this.bagSort === 'custom' ? matching : this.getSortedIds(matching, this.bagSort);
      const cap = Math.max(BAG_GRID_SLOTS, Math.ceil(ordered.length / 8) * 8);
      slotIds = Array.from({ length: cap }, (_, i) => ordered[i] ?? null);
    }
    if (this.selectedBagSource?.kind === 'satchel' && !qtyMap.has(this.selectedBagSource.itemId)) this.selectedBagSource = null;
    else if (this.selectedBagSource?.kind === 'loot' && !activeLoot?.items.some((e) => e.itemId === this.selectedBagSource?.itemId)) this.selectedBagSource = null;
    else if (this.selectedBagSource?.kind === 'equipped') {
      const s = this.selectedBagSource.slot, curId = getHeroSlotId(hero, s);
      this.selectedBagSource = curId ? { kind: 'equipped', slot: s, itemId: curId } : null;
    }
    if (!this.selectedBagSource) {
      if (activeLoot?.items[0]) this.selectedBagSource = { kind: 'loot', itemId: activeLoot.items[0].itemId };
      else {
        const firstId = slotIds.find((x): x is string => Boolean(x));
        const fbSlot = ALL_EQUIP_SLOTS.find((s) => Boolean(getHeroEquippedForSlot(hero, s)));
        this.selectedBagSource = firstId ? { kind: 'satchel', itemId: firstId } : fbSlot ? { kind: 'equipped', slot: fbSlot, itemId: getHeroEquippedForSlot(hero, fbSlot)!.id } : null;
      }
    }
    return { qtyMap, counts, slotIds };
  }
  private buildSatchelToolbarHtml(counts: { all: number; gear: number; consumables: number; materials: number; quest: number }): string {
    const bagTabs = ([['all', `All (${counts.all})`], ['gear', `⚔️ Gear (${counts.gear})`], ['consumables', `🧪 Tonics (${counts.consumables})`], ['materials', `⛏️ Mats (${counts.materials})`], ['quest', `📜 Quest (${counts.quest})`]] as const)
      .map(([k, lbl]) => `<button class="btn btn-sm ${this.bagTab === k ? 'btn-primary' : ''}" data-btab="${k}">${lbl}</button>`).join('');
    const sortOpts = ([['custom', 'Manual'], ['rarity', 'Rarity'], ['slot', 'Type'], ['value', 'Value'], ['weight', 'Weight']] as const)
      .map(([v, l]) => `<option value="${v}" ${this.bagSort === v ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="rpg-filter-tabs">${bagTabs}</div><label class="rpg-sort-wrap"><span>Sort</span><select id="bag-sort-select" class="rpg-sort-select">${sortOpts}</select></label>`;
  }
  private buildSatchelGridHtml(hero: HeroState, slotIds: Array<string | null>, qtyMap: Map<string, number>): string {
    const tempered = gameStore.state.temperedLevels;
    return slotIds.map((id, slotIdx) => {
      const item = id ? ITEM_REGISTRY[id] : undefined;
      if (!item) return `<div class="rpg-grid-cell is-empty-cell" data-bag-slot="${slotIdx}"><div class="inv-art-frame inv-art-md inv-slot-empty"></div></div>`;
      const isSel = this.selectedBagSource?.kind === 'satchel' && this.selectedBagSource.itemId === item.id;
      return `<button class="rpg-grid-cell ${isSel ? 'is-selected' : ''}" data-bag-slot="${slotIdx}" data-satchel-item="${item.id}" title="${item.name} (${rarityLabel(item.rarity)} ${SLOT_DISPLAY[item.slot]} • ${getItemWeight(item.id)} lb) — Drag to equip/move, double-click to equip/use">${renderItemArtBox(item, { size: 'md', qty: qtyMap.get(item.id) ?? 1, temperTier: tempered[item.id] ?? 0, upgradeState: getUpgradeState(hero, item), selected: isSel })}</button>`;
    }).join('');
  }
  private buildInspectorHtml(hero: HeroState, heroIdx: number, qtyMap: Map<string, number>, activeLoot?: LootContainerState): { cls: string; html: string } {
    const state = gameStore.state, src = this.selectedBagSource, selItem = src ? ITEM_REGISTRY[src.itemId] : undefined;
    if (!selItem || !src) return { cls: '', html: '<div style="font-size:12.5px;color:var(--text-muted);padding:12px">Select or drag any item in your 4×8 satchel or equipment slots to inspect and equip it.</div>' };
    const selQty = src.kind === 'satchel' ? qtyMap.get(selItem.id) : src.kind === 'loot' ? activeLoot?.items.find((e) => e.itemId === selItem.id)?.qty : undefined;
    const selTemper = state.temperedLevels[selItem.id] ?? 0, canGear = isGearSlot(selItem.slot);
    let actions = '';
    if (src.kind === 'loot') {
      actions = `<button class="btn btn-sm btn-primary" data-loot-take="${selItem.id}">📥 Take to Satchel</button>`
        + (canGear ? `<button class="btn btn-sm" data-loot-equip="${selItem.id}" data-equip-hero="${heroIdx}">⚔️ Equip on ${shortUnitName(hero.name, true)}</button>` : '');
    } else if (src.kind === 'satchel' && canGear) {
      actions = `<button class="btn btn-sm btn-primary" data-equip-item="${selItem.id}" data-equip-hero="${heroIdx}">⚔️ Equip on ${shortUnitName(hero.name, true)}</button>`
        + state.party.map((o, i) => i !== heroIdx ? `<button class="btn btn-sm" data-equip-item="${selItem.id}" data-equip-hero="${i}">Equip → ${shortUnitName(o.name, true)}</button>` : '').join('');
    } else if (src.kind === 'satchel' && selItem.slot === 'consumable') {
      actions = `<button class="btn btn-sm btn-primary" data-use-item="${selItem.id}" data-use-hero="${heroIdx}">🧪 Use on ${shortUnitName(hero.name, true)} (${hero.hp}/${hero.maxHp} HP)</button>`
        + state.party.map((o, i) => i !== heroIdx ? `<button class="btn btn-sm" data-use-item="${selItem.id}" data-use-hero="${i}">Use on ${shortUnitName(o.name, true)}</button>` : '').join('');
    } else if (src.kind === 'equipped') {
      actions = `<button class="btn btn-sm btn-danger" data-unequip-slot="${src.slot}">↩️ Unequip to Satchel</button>`;
    } else if (selItem.slot === 'throwable') actions = '<span class="rpg-inspector-hint">🎯 Use from the Combat action bar during skirmishes (Range 5).</span>';
    else if (selItem.slot === 'material') actions = '<span class="rpg-inspector-hint">🔨 Bring to Master Guilhem\'s Forge or an Apothecary/Herbary to craft.</span>';
    else actions = '<span class="rpg-inspector-hint">📜 Key quest item carried in your company ledger.</span>';
    const subTag = src.kind === 'equipped' ? `<span>•</span><span style="color:var(--accent);font-weight:700">Equipped on ${shortUnitName(hero.name, true)}</span>` : src.kind === 'loot' ? '<span>•</span><span style="color:#34d399;font-weight:700">In Container</span>' : '';
    const html = `<div class="rpg-inspector-top">${renderItemArtBox(selItem, { size: 'lg', qty: selQty, temperTier: selTemper, equippedTag: src.kind === 'equipped' ? 'EQ' : undefined })}<div class="rpg-inspector-info">
      <div class="rpg-inspector-title-row"><strong class="font-display rpg-inspector-name" style="color:${rarityAccentColor(selItem.rarity)}">${selItem.name}${selTemper > 0 ? ` +${selTemper}` : ''}</strong><span class="badge ${rarityClass(selItem.rarity)}">${rarityLabel(selItem.rarity)}</span></div>
      <div class="rpg-inspector-sub"><span>${SLOT_DISPLAY[selItem.slot]}</span><span>•</span><span>⚖️ ${getItemWeight(selItem.id)} lb</span>${selItem.value > 0 ? `<span>•</span><span>💰 ${selItem.value}g</span>` : ''}${subTag}</div>
      <div class="rpg-inspector-stats">${formatItemStatPills(selItem)}</div>${src.kind !== 'equipped' && canGear ? `<div class="rpg-inspector-cmp">${formatComparisonDelta(hero, selItem)}</div>` : ''}
      ${selItem.passiveText ? `<div class="rpg-inspector-passive">★ ${selItem.passiveText}</div>` : ''}<div class="rpg-inspector-desc">${selItem.description}</div></div></div><div class="rpg-inspector-actions">${actions}</div>`;
    return { cls: rarityClass(selItem.rarity), html };
  }
  private selectSourceInPlace(container: HTMLElement, src: BagSource, kind: 'bag' | 'loot'): void {
    this.selectedBagSource = src;
    const state = gameStore.state, heroIdx = Math.max(0, Math.min(state.party.length - 1, state.selectedHeroIndex));
    const hero = state.party[heroIdx] ?? state.party[0]; if (!hero) return;
    const activeLoot = kind === 'loot' && state.activeLootKey ? state.lootContainers[state.activeLootKey] : undefined;
    const qtyMap = new Map(state.inventory.filter((e) => e.qty > 0).map((e) => [e.itemId, e.qty]));
    container.querySelectorAll<HTMLElement>('[data-satchel-item]').forEach((el) => {
      const sel = src.kind === 'satchel' && el.dataset.satchelItem === src.itemId;
      el.classList.toggle('is-selected', sel);
      el.querySelector('.inv-art-frame')?.classList.toggle('is-selected', sel);
    });
    container.querySelectorAll<HTMLElement>('[data-equip-slot]').forEach((el) => {
      const sel = src.kind === 'equipped' && el.dataset.equipSlot === src.slot;
      el.classList.toggle('is-selected', sel);
      el.querySelector('.inv-art-frame')?.classList.toggle('is-selected', sel);
    });
    container.querySelectorAll<HTMLElement>('[data-loot-item]').forEach((el) => {
      const sel = src.kind === 'loot' && el.dataset.lootItem === src.itemId;
      el.classList.toggle('is-selected', sel);
      el.querySelector('.inv-art-frame')?.classList.toggle('is-selected', sel);
    });
    const inspEl = container.querySelector<HTMLElement>('#rpg-inspector-card');
    if (inspEl) {
      const insp = this.buildInspectorHtml(hero, heroIdx, qtyMap, activeLoot);
      inspEl.className = `rpg-inspector-card ${insp.cls}`; inspEl.innerHTML = insp.html; localizeDom(inspEl);
    }
  }
  private bindInventoryDelegation(container: HTMLElement, box: HTMLElement, kind: 'bag' | 'loot'): void {
    const curHeroIdx = () => Math.max(0, Math.min(gameStore.state.party.length - 1, gameStore.state.selectedHeroIndex));
    const refreshCur = () => (kind === 'loot' ? this.renderLoot(container) : this.renderBag(container));
    box.addEventListener('click', (ev) => {
      if (performance.now() < this.suppressClickUntil) { ev.preventDefault(); ev.stopPropagation(); return; }
      const t = ev.target as HTMLElement, hIdx = curHeroIdx();
      const stanceBtn = t.closest<HTMLButtonElement>('#paperdoll-stance-btn');
      if (stanceBtn) { ev.stopPropagation(); stanceBtn.textContent = trText(armoryPreview3D.toggleStance() === 'combat' ? '⚔️ Combat' : '🏕️ Relaxed'); return; }
      const heroTab = t.closest<HTMLElement>('[data-bag-hero]');
      if (heroTab) { gameStore.selectHero(Number(heroTab.dataset.bagHero)); return; }
      const mobBtn = t.closest<HTMLElement>('[data-mob-bag-pane]');
      if (mobBtn) { this.bagMobilePane = mobBtn.dataset.mobBagPane as 'loadout' | 'satchel'; refreshCur(); return; }
      const btab = t.closest<HTMLElement>('[data-btab]');
      if (btab) { this.bagTab = btab.dataset.btab as typeof this.bagTab; refreshCur(); return; }
      if (t.closest('#btn-loot-take-all')) { audioSystem.playSfx('coin'); gameStore.takeAllLoot(); return; }
      if (t.closest('[data-loot-gold]')) { if (gameStore.takeLootGold() > 0) audioSystem.playSfx('coin'); return; }
      if (t.closest('[data-loot-book]')) { if (gameStore.takeLootBook()) audioSystem.playSfx('page'); return; }
      const lootTake = t.closest<HTMLElement>('[data-loot-take]');
      if (lootTake) { ev.stopPropagation(); if (gameStore.takeLootItem(lootTake.dataset.lootTake!)) audioSystem.playSfx('coin'); return; }
      const lootEq = t.closest<HTMLElement>('[data-loot-equip]');
      if (lootEq) { ev.stopPropagation(); gameStore.takeLootItem(lootEq.dataset.lootEquip!, { equipHeroIndex: lootEq.dataset.equipHero !== undefined ? Number(lootEq.dataset.equipHero) : hIdx }); return; }
      const unBtn = t.closest<HTMLElement>('[data-quick-unequip], [data-unequip-slot]');
      if (unBtn) {
        ev.stopPropagation();
        const slot = (unBtn.dataset.quickUnequip ?? unBtn.dataset.unequipSlot) as ItemDef['slot'];
        const hero = gameStore.state.party[hIdx];
        if (hero && isGearSlot(slot)) {
          const prevId = getHeroEquippedForSlot(hero, slot)?.id;
          if (gameStore.unequipItem(slot, hIdx) && prevId) this.selectedBagSource = { kind: 'satchel', itemId: prevId };
        }
        return;
      }
      const useBtn = t.closest<HTMLElement>('[data-use-item]');
      if (useBtn) { audioSystem.playSfx('heal'); gameStore.useConsumable(useBtn.dataset.useItem!, useBtn.dataset.useHero !== undefined ? Number(useBtn.dataset.useHero) : hIdx); return; }
      const eqBtn = t.closest<HTMLElement>('[data-equip-item]');
      if (eqBtn) { const th = eqBtn.dataset.equipHero !== undefined ? Number(eqBtn.dataset.equipHero) : hIdx, id = eqBtn.dataset.equipItem!, it = ITEM_REGISTRY[id]; if (gameStore.equipItem(id, th) && it && th === hIdx && isGearSlot(it.slot)) this.selectedBagSource = { kind: 'equipped', slot: it.slot, itemId: id }; return; }
      const satEl = t.closest<HTMLElement>('[data-satchel-item]');
      if (satEl?.dataset.satchelItem) { this.selectSourceInPlace(container, { kind: 'satchel', itemId: satEl.dataset.satchelItem }, kind); return; }
      const slotEl = t.closest<HTMLElement>('[data-equip-slot]');
      if (slotEl?.dataset.equipSlotItem) { this.selectSourceInPlace(container, { kind: 'equipped', slot: slotEl.dataset.equipSlot as EquipSlot, itemId: slotEl.dataset.equipSlotItem }, kind); if (container.clientWidth <= 740) { this.bagMobilePane = 'satchel'; refreshCur(); } return; }
      const lootEl = t.closest<HTMLElement>('[data-loot-item]');
      if (lootEl?.dataset.lootItem) { this.selectSourceInPlace(container, { kind: 'loot', itemId: lootEl.dataset.lootItem }, kind); }
    });
    box.addEventListener('dblclick', (ev) => {
      const t = ev.target as HTMLElement, hIdx = curHeroIdx();
      const satEl = t.closest<HTMLElement>('[data-satchel-item]'), lootEl = t.closest<HTMLElement>('[data-loot-item]');
      const eqEl = !t.closest('button') ? t.closest<HTMLElement>('[data-equip-slot][data-equip-slot-item]') : null;
      if (satEl?.dataset.satchelItem) {
        const it = ITEM_REGISTRY[satEl.dataset.satchelItem];
        if (it?.slot === 'consumable') { audioSystem.playSfx('heal'); gameStore.useConsumable(it.id, hIdx); }
        else if (it && isGearSlot(it.slot)) { gameStore.equipItem(it.id, hIdx); }
      } else if (eqEl?.dataset.equipSlotItem) {
        const slot = eqEl.dataset.equipSlot as ItemDef['slot'], prevId = eqEl.dataset.equipSlotItem;
        if (isGearSlot(slot) && gameStore.unequipItem(slot, hIdx)) this.selectedBagSource = { kind: 'satchel', itemId: prevId };
      } else if (lootEl?.dataset.lootItem && !t.closest('button') && gameStore.takeLootItem(lootEl.dataset.lootItem)) audioSystem.playSfx('coin');
    });
    box.addEventListener('contextmenu', (ev) => {
      const t = ev.target as HTMLElement, hIdx = curHeroIdx();
      const eqEl = t.closest<HTMLElement>('[data-equip-slot][data-equip-slot-item]');
      if (eqEl?.dataset.equipSlotItem) {
        const slot = eqEl.dataset.equipSlot as ItemDef['slot'], prevId = eqEl.dataset.equipSlotItem;
        if (isGearSlot(slot)) {
          ev.preventDefault();
          if (gameStore.unequipItem(slot, hIdx)) this.selectedBagSource = { kind: 'satchel', itemId: prevId };
        }
        return;
      }
      const satEl = t.closest<HTMLElement>('[data-satchel-item]');
      if (satEl?.dataset.satchelItem) {
        const it = ITEM_REGISTRY[satEl.dataset.satchelItem];
        if (it?.slot === 'consumable') { ev.preventDefault(); audioSystem.playSfx('heal'); gameStore.useConsumable(it.id, hIdx); }
        else if (it && isGearSlot(it.slot)) { ev.preventDefault(); gameStore.equipItem(it.id, hIdx); }
      }
    });
    box.addEventListener('change', (ev) => {
      const sel = (ev.target as HTMLElement).closest<HTMLSelectElement>('#bag-sort-select'); if (!sel) return;
      this.bagSort = sel.value as typeof this.bagSort;
      if (this.bagSort !== 'custom') gameStore.packBagSlots(this.getSortedIds(gameStore.state.inventory.filter((e) => e.qty > 0 && ITEM_REGISTRY[e.itemId]).map((e) => e.itemId), this.bagSort));
      else refreshCur();
    });
    box.addEventListener('dragstart', (ev) => ev.preventDefault());
    box.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      const t = ev.target as HTMLElement;
      if (t.closest('button[data-quick-unequip], [data-loot-take], [data-loot-equip], #paperdoll-stance-btn, select, canvas')) return;
      const satEl = t.closest<HTMLElement>('[data-satchel-item]'), eqEl = !satEl ? t.closest<HTMLElement>('[data-equip-slot][data-equip-slot-item]') : null, lootEl = !satEl && !eqEl ? t.closest<HTMLElement>('[data-loot-item]') : null;
      const drag = satEl?.dataset.satchelItem ? { kind: 'satchel' as const, itemId: satEl.dataset.satchelItem, bagSlot: Number(satEl.dataset.bagSlot ?? -1) }
        : eqEl?.dataset.equipSlotItem ? { kind: 'equipped' as const, itemId: eqEl.dataset.equipSlotItem, eqSlot: eqEl.dataset.equipSlot as EquipSlot }
        : lootEl?.dataset.lootItem ? { kind: 'loot' as const, itemId: lootEl.dataset.lootItem } : null;
      const item = drag ? ITEM_REGISTRY[drag.itemId] : undefined; if (!drag || !item) return;
      ev.preventDefault();
      const startX = ev.clientX, startY = ev.clientY, isGear = isGearSlot(item.slot), isCons = item.slot === 'consumable';
      let active = false, ghost: HTMLDivElement | null = null, hoveredEl: HTMLElement | null = null;
      const clearHighlights = () => { hoveredEl?.classList.remove('is-drop-hover'); hoveredEl = null; box.querySelectorAll('.is-drop-valid').forEach((el) => el.classList.remove('is-drop-valid')); ghost?.remove(); ghost = null; };
      const pickDrop = (x: number, y: number) => {
        const el = document.elementFromPoint(x, y) as HTMLElement | null;
        if (!el) return null;
        const hit = el.closest<HTMLElement>('[data-equip-slot],[data-bag-slot],[data-bag-hero],#paperdoll-center,#rpg-item-grid');
        if (hit) return hit;
        const pane = el.closest<HTMLElement>('.rpg-satchel-pane');
        return pane && !el.closest('#loot-equip-strip') ? pane : null;
      };
      const onMove = (me: PointerEvent) => {
        if (!active) {
          if (Math.hypot(me.clientX - startX, me.clientY - startY) < 5) return;
          active = true; ghost = document.createElement('div'); ghost.className = 'inv-drag-ghost';
          ghost.innerHTML = renderItemArtBox(item, { size: 'md', temperTier: gameStore.state.temperedLevels[item.id] ?? 0 }); document.body.appendChild(ghost);
          if (drag.kind === 'equipped') {
            box.querySelector('#rpg-item-grid')?.classList.add('is-drop-valid');
            const curH = curHeroIdx();
            box.querySelectorAll<HTMLElement>('[data-bag-hero]').forEach((el) => { if (Number(el.dataset.bagHero) !== curH) el.classList.add('is-drop-valid'); });
          } else if (isGear || isCons) {
            if (isGear) box.querySelectorAll(`[data-equip-slot="${item.slot}"]`).forEach((el) => el.classList.add('is-drop-valid'));
            box.querySelector('#paperdoll-center')?.classList.add('is-drop-valid'); box.querySelectorAll('[data-bag-hero]').forEach((el) => el.classList.add('is-drop-valid'));
          }
        }
        if (ghost) { ghost.style.left = `${me.clientX}px`; ghost.style.top = `${me.clientY}px`; }
        const dropEl = pickDrop(me.clientX, me.clientY);
        if (hoveredEl !== dropEl) { hoveredEl?.classList.remove('is-drop-hover'); hoveredEl = dropEl; hoveredEl?.classList.add('is-drop-hover'); }
      };
      const onUp = (ue: PointerEvent) => {
        window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
        if (!active) return;
        this.suppressClickUntil = performance.now() + 80;
        const dropEl = pickDrop(ue.clientX, ue.clientY); clearHighlights(); if (!dropEl) return;
        const hIdx = curHeroIdx(), eqTarget = dropEl.dataset.equipSlot as EquipSlot | undefined;
        if ((eqTarget && eqTarget === item.slot) || dropEl.id === 'paperdoll-center') {
          if (drag.kind === 'satchel' && isGearSlot(item.slot)) { if (gameStore.equipItem(item.id, hIdx, drag.bagSlot >= 0 ? drag.bagSlot : undefined)) this.selectedBagSource = { kind: 'equipped', slot: item.slot, itemId: item.id }; }
          else if (drag.kind === 'satchel' && isCons && dropEl.id === 'paperdoll-center') { audioSystem.playSfx('heal'); gameStore.useConsumable(item.id, hIdx); }
          else if (drag.kind === 'loot' && isGearSlot(item.slot)) { if (gameStore.takeLootItem(item.id, { equipHeroIndex: hIdx })) this.selectedBagSource = { kind: 'equipped', slot: item.slot, itemId: item.id }; }
        } else if (dropEl.dataset.bagHero !== undefined) {
          const th = Number(dropEl.dataset.bagHero);
          if (drag.kind === 'satchel' && isGear) { gameStore.equipItem(item.id, th, drag.bagSlot >= 0 ? drag.bagSlot : undefined); }
          else if (drag.kind === 'satchel' && isCons) { audioSystem.playSfx('heal'); gameStore.useConsumable(item.id, th); }
          else if (drag.kind === 'equipped' && th !== hIdx) { if (gameStore.unequipItem(drag.eqSlot, hIdx)) gameStore.equipItem(item.id, th); }
          else if (drag.kind === 'loot' && isGear) { gameStore.takeLootItem(item.id, { equipHeroIndex: th }); }
        } else if (dropEl.dataset.bagSlot !== undefined) {
          const ts = Number(dropEl.dataset.bagSlot);
          if (drag.kind === 'satchel' && drag.bagSlot >= 0 && drag.bagSlot !== ts && this.bagTab === 'all') { this.bagSort = 'custom'; gameStore.moveBagSlot(drag.bagSlot, ts); }
          else if (drag.kind === 'equipped') {
            if (gameStore.unequipItem(drag.eqSlot, hIdx, this.bagTab === 'all' ? ts : undefined)) this.selectedBagSource = { kind: 'satchel', itemId: item.id };
          } else if (drag.kind === 'loot' && gameStore.takeLootItem(item.id, { targetBagSlot: ts })) audioSystem.playSfx('coin');
        } else if (dropEl.id === 'rpg-item-grid' || dropEl.classList.contains('rpg-satchel-pane')) {
          if (drag.kind === 'equipped') {
            if (gameStore.unequipItem(drag.eqSlot, hIdx)) this.selectedBagSource = { kind: 'satchel', itemId: item.id };
          } else if (drag.kind === 'loot' && gameStore.takeLootItem(item.id)) audioSystem.playSfx('coin');
        }
      };
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
    });
  }
  public renderBag(container: HTMLElement): void {
    const state = gameStore.state, heroIdx = Math.max(0, Math.min(state.party.length - 1, state.selectedHeroIndex));
    const hero = state.party[heroIdx] ?? state.party[0];
    if (!hero) return;
    const renderSlot = (s: EquipSlot, compact = true) => {
      const id = getHeroSlotId(hero, s), it = id ? ITEM_REGISTRY[id] : null;
      return this.buildEquipSlotHtml(s, it, id ? (state.temperedLevels[id] ?? 0) : 0, compact);
    };
    const def = HERO_CLASSES[hero.classId], band = getHeroBand(hero.hp, hero.maxHp, hero.classId);
    const load = computeHeroEquipLoad(hero), packWeight = computePartyPackWeight(state.inventory);
    const hpPct = Math.max(0, Math.min(100, Math.round((hero.hp / Math.max(1, hero.maxHp)) * 100)));
    const xpNext = getXpForNextLevel(hero.level), xpPct = hero.level >= 5 ? 100 : Math.max(0, Math.min(100, Math.round((hero.xp / Math.max(1, xpNext)) * 100)));
    const { qtyMap, counts, slotIds } = this.resolveSatchelData(hero);
    const metaHtml = `<span>💰 <strong>${state.gold}g</strong></span><span>⚖️ Pack <strong>${packWeight.toFixed(1)} lb</strong></span><span>✨ Hearths <strong>${Object.keys(state.hearthBlessings).length}/7</strong></span>`;
    const heroTabsHtml = this.buildHeroTabsHtml(heroIdx);
    const mobToggleHtml = `<button class="btn btn-sm ${this.bagMobilePane === 'loadout' ? 'btn-primary' : ''}" data-mob-bag-pane="loadout">🛡️ ${shortUnitName(hero.name, true)}'s Loadout</button><button class="btn btn-sm ${this.bagMobilePane === 'satchel' ? 'btn-primary' : ''}" data-mob-bag-pane="satchel">🎒 Party Satchel (${counts.all})</button>`;
    const charBannerHtml = `<div><div class="font-display rpg-char-name">${hero.name}</div><div class="rpg-char-sub">${hero.title} • ${hero.classTag} Lv ${hero.level}</div></div><span class="rpg-band-pill" style="border-color:${band.badgeColor};color:${band.badgeColor}">${band.label}</span>`;
    const colLeftHtml = (['head', 'torso', 'legs', 'boots'] as const).map((s) => renderSlot(s, true)).join('');
    const colRightHtml = (['cloak', 'gloves', 'relic', 'ring'] as const).map((s) => renderSlot(s, true)).join('');
    const weaponSlotHtml = renderSlot('weapon', true);
    const barsHtml = `<div class="paperdoll-bar-row"><span>HP</span><div class="hp-bar-track hp-bar-banded" style="flex:1;height:6px"><div class="hp-bar-fill" style="width:${hpPct}%;background:${band.badgeColor}"></div><i class="hp-notch" style="left:33.3%"></i><i class="hp-notch" style="left:66.6%"></i></div><strong>${hero.hp}/${hero.maxHp}</strong></div>
      <div class="paperdoll-bar-row"><span>XP</span><div class="hp-bar-track" style="flex:1;height:4px"><div class="hp-bar-fill" style="width:${xpPct}%;background:var(--accent)"></div></div><strong>${hero.xp}/${xpNext}</strong></div>`;
    const loadHtml = `<div class="rpg-load-head"><span>⚖️ Equipment Load</span><span><strong>${load.current.toFixed(1)}</strong> / ${load.max} lb <span class="rpg-load-tier">${load.tier}</span></span></div>
      <div class="rpg-load-track"><div class="rpg-load-fill" style="width:${load.pct}%"></div><i class="rpg-load-mark" style="left:45%"></i><i class="rpg-load-mark" style="left:78%"></i></div>`;
    const statsHtml = `<div class="rpg-stat-tile"><span class="rpg-stat-lbl">ATK</span><strong class="rpg-stat-val">+${hero.attackBonus}</strong></div>
      <div class="rpg-stat-tile"><span class="rpg-stat-lbl">DEF</span><strong class="rpg-stat-val">${hero.defense}</strong></div>
      <div class="rpg-stat-tile"><span class="rpg-stat-lbl">SPD</span><strong class="rpg-stat-val">${hero.moveRange}</strong></div>
      <div class="rpg-stat-tile"><span class="rpg-stat-lbl">MAX HP</span><strong class="rpg-stat-val">${hero.maxHp}</strong></div>
      <div class="rpg-stat-tile" title="Out-of-combat HP recovery per second"><span class="rpg-stat-lbl">REGEN</span><strong class="rpg-stat-val" style="color:#34d399">+${(hero.hpRegen || 0.2).toFixed(2)}/s</strong></div>`;
    const passiveHtml = `<div style="font-size:11.5px;line-height:1.35"><strong style="color:var(--accent)">★ ${def.passiveName}:</strong> <span style="color:var(--text-secondary)">${def.passiveDesc}</span></div>
      <details class="rpg-bands-details"><summary>View 3-Band Resolve Skills</summary><div class="rpg-bands-list">
        <div><strong style="color:#10b981">I. High Vigor:</strong> ${def.bands.stalwart.abilities.map((a) => a.name).join(' · ')}</div>
        <div><strong style="color:#f59e0b">II. Bloodied:</strong> ${def.bands.bloodied.abilities.map((a) => a.name).join(' · ')}</div>
        <div><strong style="color:#ef4444">III. Last Stand:</strong> ${def.bands.last_stand.abilities.map((a) => a.name).join(' · ')}</div></div></details>`;
    const toolbarHtml = this.buildSatchelToolbarHtml(counts), gridHtml = this.buildSatchelGridHtml(hero, slotIds, qtyMap);
    const insp = this.buildInspectorHtml(hero, heroIdx, qtyMap);
    const existingBox = container.querySelector<HTMLElement>('[data-modal-kind="bag"]');
    const previewSig = getHeroEquipSignature(hero, state.temperedLevels);
    if (!existingBox) {
      const fbDisp = armoryPreview3D.isAvailable() ? 'none' : 'block';
      container.innerHTML = `<div class="wm-panel-inner" data-modal-kind="bag">
        <div class="wm-subbar"><div class="rpg-inv-meta" id="rpg-inv-meta">${metaHtml}</div></div>
        <div class="rpg-hero-switcher" id="rpg-hero-switcher">${heroTabsHtml}</div>
        <div class="rpg-mobile-toggle" id="rpg-mobile-toggle">${mobToggleHtml}</div>
        <div class="rpg-inv-workspace" id="rpg-inv-workspace" data-mob-pane="${this.bagMobilePane}"><section class="rpg-loadout-pane">
          <div class="rpg-char-banner" id="rpg-char-banner">${charBannerHtml}</div>
          <div class="rpg-paperdoll-stage"><div class="paperdoll-col" id="paperdoll-col-left">${colLeftHtml}</div>
            <div class="paperdoll-center" id="paperdoll-center"><div class="paperdoll-glow" id="paperdoll-glow" style="--hero-accent:${hero.accentColor}"></div><div class="paperdoll-3d-stage" id="paperdoll-3d-host"></div><img class="paperdoll-hero-img paperdoll-fallback-img" id="paperdoll-fallback-img" style="display:${fbDisp}" src="${getHeroPortraitUrl(hero.classId)}" alt="${hero.name}" />
              <div class="paperdoll-rotate-hint" style="display:flex;align-items:center;justify-content:center;gap:8px"><span>↻ Drag</span><button type="button" id="paperdoll-stance-btn" class="btn btn-sm" style="padding:2px 8px;font-size:10.5px;line-height:1.25;border-radius:999px" title="Preview Relaxed Exploration vs. Combat Stance">${armoryPreview3D.getStance() === 'combat' ? '⚔️ Combat' : '🏕️ Relaxed'}</button></div>
              <div class="paperdoll-pedestal-ring"></div><div class="paperdoll-weapon-wrap" id="paperdoll-weapon-slot">${weaponSlotHtml}</div><div class="paperdoll-bars" id="paperdoll-bars">${barsHtml}</div></div>
            <div class="paperdoll-col" id="paperdoll-col-right">${colRightHtml}</div></div>
          <div class="rpg-load-box load-tier-${load.tier.toLowerCase()}" id="rpg-load-box">${loadHtml}</div>
          <div class="rpg-stats-grid" id="rpg-stats-grid">${statsHtml}</div>
          <div class="rpg-passive-box" id="rpg-passive-box">${passiveHtml}</div></section>
          <section class="rpg-satchel-pane"><div class="rpg-satchel-toolbar" id="rpg-satchel-toolbar">${toolbarHtml}</div>
            <div class="rpg-item-grid" id="rpg-item-grid">${gridHtml}</div><div class="rpg-inspector-card ${insp.cls}" id="rpg-inspector-card">${insp.html}</div></section></div></div>`;
      const box = container.querySelector<HTMLElement>('[data-modal-kind="bag"]')!;
      this.bindInventoryDelegation(container, box, 'bag');
      this.lastPreviewSig = '';
    } else {
      const setHtml = (id: string, html: string) => { const el = existingBox.querySelector<HTMLElement>(`#${id}`); if (el) el.innerHTML = html; };
      setHtml('rpg-inv-meta', metaHtml); setHtml('rpg-hero-switcher', heroTabsHtml); setHtml('rpg-mobile-toggle', mobToggleHtml);
      const ws = existingBox.querySelector<HTMLElement>('#rpg-inv-workspace'); if (ws) ws.dataset.mobPane = this.bagMobilePane;
      setHtml('rpg-char-banner', charBannerHtml); setHtml('paperdoll-col-left', colLeftHtml); setHtml('paperdoll-col-right', colRightHtml); setHtml('paperdoll-weapon-slot', weaponSlotHtml);
      const glow = existingBox.querySelector<HTMLElement>('#paperdoll-glow'); if (glow) glow.style.setProperty('--hero-accent', hero.accentColor);
      setHtml('paperdoll-bars', barsHtml);
      const loadBox = existingBox.querySelector<HTMLElement>('#rpg-load-box'); if (loadBox) { loadBox.className = `rpg-load-box load-tier-${load.tier.toLowerCase()}`; loadBox.innerHTML = loadHtml; }
      setHtml('rpg-stats-grid', statsHtml); setHtml('rpg-passive-box', passiveHtml);
      setHtml('rpg-satchel-toolbar', toolbarHtml); setHtml('rpg-item-grid', gridHtml);
      const inspEl = existingBox.querySelector<HTMLElement>('#rpg-inspector-card'); if (inspEl) { inspEl.className = `rpg-inspector-card ${insp.cls}`; inspEl.innerHTML = insp.html; }
    }
    const host = container.querySelector<HTMLElement>('#paperdoll-3d-host'), fb = container.querySelector<HTMLImageElement>('#paperdoll-fallback-img');
    if (host && (this.lastPreviewSig !== previewSig || !host.querySelector('canvas'))) {
      this.lastPreviewSig = previewSig;
      armoryPreview3D.mount(host, hero, state.temperedLevels, fb, state.party);
    }
    localizeDom(container);
  }
  public renderLoot(container: HTMLElement): void {
    const state = gameStore.state, heroIdx = Math.max(0, Math.min(state.party.length - 1, state.selectedHeroIndex));
    const hero = state.party[heroIdx] ?? state.party[0], c = state.activeLootKey ? state.lootContainers[state.activeLootKey] : undefined;
    if (!hero) return;
    const { qtyMap, counts, slotIds } = this.resolveSatchelData(hero, c);
    const packWeight = computePartyPackWeight(state.inventory);
    const hasLoot = Boolean(c && (c.gold > 0 || c.bookId || c.items.length > 0));
    const goldGain = c && c.gold > 0 ? Math.round(c.gold * (c.kind === 'chest' && gameStore.hasBlessing('prospectors_eye') ? 1.35 : 1)) : 0;
    const bookRaw = c?.bookId ? getCachedGameData()?.story.books.find((b) => b.id === c.bookId) : undefined, book = bookRaw ? trBook(bookRaw) : undefined;
    const rows: string[] = [];
    if (goldGain > 0) rows.push(`<div class="loot-row-card" data-loot-gold="1"><div class="inv-art-frame inv-art-sm rarity-relic" style="font-size:22px">💰</div><div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:700;color:var(--accent)">${goldGain} Silver Deniers</div><div style="font-size:11px;color:var(--text-secondary)">Coin purse tucked inside</div></div><button class="btn btn-sm btn-primary" data-loot-gold="1">Take</button></div>`);
    if (c?.bookId) rows.push(`<div class="loot-row-card" data-loot-book="1"><div class="inv-art-frame inv-art-sm rarity-rare" style="font-size:22px">📖</div><div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:700;color:#38bdf8">${book?.title ?? 'Recovered Codex'}</div><div style="font-size:11px;color:var(--text-secondary)">Parish Codex Entry</div></div><button class="btn btn-sm btn-primary" data-loot-book="1">Claim</button></div>`);
    for (const e of c?.items ?? []) {
      const it = ITEM_REGISTRY[e.itemId]; if (!it) continue;
      const sel = this.selectedBagSource?.kind === 'loot' && this.selectedBagSource.itemId === it.id, canEq = isGearSlot(it.slot);
      rows.push(`<div class="loot-row-card ${sel ? 'is-selected' : ''}" data-loot-item="${it.id}" style="border-color:${RARITY_BORDER[it.rarity]}" title="Drag to satchel or equipment slot, or click Take">
        ${renderItemArtBox(it, { size: 'sm', qty: e.qty, upgradeState: getUpgradeState(hero, it), selected: sel })}
        <div style="flex:1;min-width:0"><div style="font-size:12.5px;font-weight:700;color:${rarityAccentColor(it.rarity)}">${it.name}${e.qty > 1 ? ` ×${e.qty}` : ''}</div>
        <div style="font-size:10.5px;color:var(--text-secondary)">${SLOT_DISPLAY[it.slot]} • ⚖️ ${getItemWeight(it.id)} lb</div></div>
        <div style="display:flex;gap:4px;flex-shrink:0"><button class="btn btn-sm" data-loot-take="${it.id}">Take</button>${canEq ? `<button class="btn btn-sm btn-primary" data-loot-equip="${it.id}" data-equip-hero="${heroIdx}">Equip</button>` : ''}</div></div>`);
    }
    const lootBodyHtml = hasLoot
      ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span style="font-size:11.5px;color:var(--text-secondary)">Drag items into your 4×8 satchel or gear slots, or click Take.</span><button class="btn btn-sm btn-primary" id="btn-loot-take-all">✨ Take All</button></div><div class="loot-list">${rows.join('')}</div>`
      : `<div class="card" style="text-align:center;padding:22px 14px;display:flex;flex-direction:column;gap:8px;align-items:center"><div style="font-size:22px">✓</div><div style="font-size:13.5px;font-weight:700;color:var(--accent)">Container Emptied</div><div style="font-size:12px;color:var(--text-secondary)">All spoils have been claimed. You can continue organizing your satchel or close this window.</div></div>`;
    const metaHtml = `<span>${c?.subtitle ?? 'Emptied'}</span><span>💰 <strong>${state.gold}g</strong></span><span>⚖️ Pack <strong>${packWeight.toFixed(1)} lb</strong></span>`;
    const heroTabsHtml = this.buildHeroTabsHtml(heroIdx);
    const equipStripHtml = ALL_EQUIP_SLOTS.map((s) => {
      const id = getHeroSlotId(hero, s), it = id ? ITEM_REGISTRY[id] : null;
      return this.buildEquipSlotHtml(s, it, id ? (state.temperedLevels[id] ?? 0) : 0, true);
    }).join('');
    const toolbarHtml = this.buildSatchelToolbarHtml(counts), gridHtml = this.buildSatchelGridHtml(hero, slotIds, qtyMap);
    const insp = this.buildInspectorHtml(hero, heroIdx, qtyMap, c);
    const existingBox = container.querySelector<HTMLElement>('[data-modal-kind="loot"]');
    if (!existingBox) {
      container.innerHTML = `<div class="wm-panel-inner" data-modal-kind="loot">
        <div class="wm-subbar"><strong class="font-display" id="loot-modal-title" style="font-size:13.5px;color:var(--accent)">${c?.kind === 'chest' ? '📦' : '🔍'} ${c?.title ?? 'Searched Container'}</strong><div class="rpg-inv-meta" id="rpg-inv-meta">${metaHtml}</div></div>
        <div class="rpg-hero-switcher" id="rpg-hero-switcher">${heroTabsHtml}</div>
        <div class="rpg-inv-workspace"><section class="loot-container-pane" id="loot-container-body">${lootBodyHtml}</section>
          <section class="rpg-satchel-pane"><div class="loot-equip-strip" id="loot-equip-strip">${equipStripHtml}</div>
            <div class="rpg-satchel-toolbar" id="rpg-satchel-toolbar">${toolbarHtml}</div>
            <div class="rpg-item-grid" id="rpg-item-grid">${gridHtml}</div><div class="rpg-inspector-card ${insp.cls}" id="rpg-inspector-card">${insp.html}</div></section></div></div>`;
      const box = container.querySelector<HTMLElement>('[data-modal-kind="loot"]')!;
      this.bindInventoryDelegation(container, box, 'loot');
    } else {
      const setHtml = (id: string, html: string) => { const el = existingBox.querySelector<HTMLElement>(`#${id}`); if (el) el.innerHTML = html; };
      setHtml('rpg-inv-meta', metaHtml); setHtml('rpg-hero-switcher', heroTabsHtml);
      setHtml('loot-container-body', lootBodyHtml); setHtml('loot-equip-strip', equipStripHtml);
      setHtml('rpg-satchel-toolbar', toolbarHtml); setHtml('rpg-item-grid', gridHtml);
      const inspEl = existingBox.querySelector<HTMLElement>('#rpg-inspector-card'); if (inspEl) { inspEl.className = `rpg-inspector-card ${insp.cls}`; inspEl.innerHTML = insp.html; }
    }
    localizeDom(container);
  }
  public renderJournal(container: HTMLElement): void {
    const state = gameStore.state, data = getCachedGameData(), quests = questSystem.getAllQuests(), books = data?.story.books ?? [];
    const knownQuests = quests.filter((q) => Boolean(state.questProgress[q.id])), defDlgByQuest = new Map<string, string | null>();
    if (!this.selectedBookId && books.length > 0) this.selectedBookId = books[0].id;
    let bodyHtml = '';
    if (this.journalTab === 'quests') {
      const spotSet = new Set(this.spotlightQuestIds);
      const spotQuests = knownQuests.filter((q) => spotSet.has(q.id));
      const restActive = knownQuests.filter((q) => !spotSet.has(q.id) && state.questProgress[q.id]?.status === 'active');
      const restDone = knownQuests.filter((q) => !spotSet.has(q.id) && state.questProgress[q.id]?.status === 'completed');
      const orderedQuests = [...spotQuests, ...restActive, ...restDone];
      const notePh = escHtml(trText('Write your own clues, names, directions, or reminders…'));
      const bannerHtml = spotQuests.length > 0
        ? `<div class="card bounty-journal-banner"><div style="font-size:13.5px;font-weight:700;color:var(--accent)">📋 ${this.spotlightSource} — ${this.spotlightNewlyAdded ? `${spotQuests.length} New ${spotQuests.length === 1 ? 'Contract' : 'Contracts'} Added to Your Journal` : `Posted Valley Contracts (${spotQuests.length})`}</div>
          <div style="font-size:12px;color:var(--text-secondary)">${this.spotlightNewlyAdded ? 'The newly posted contracts below have been logged and highlighted in your Journal:' : 'You have already logged these posted contracts — review the recalled testimony & your notes below:'}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${spotQuests.map((q) => `<button class="btn btn-sm btn-primary" data-scroll-quest="${q.id}">${this.spotlightNewlyAdded ? '✨' : '📋'} ${trQuest(q).title}</button>`).join('')}</div></div>`
        : '';
      const cardsHtml = orderedQuests.length > 0 ? orderedQuests.map((rawQ, qIdx) => {
        const q = trQuest(rawQ), prog = state.questProgress[q.id]!, isDone = prog.status === 'completed', isSpot = spotSet.has(q.id);
        const badge = isDone ? '✓ Completed' : '● Active', spotBadge = isSpot ? `<span class="badge quest-new-badge">${this.spotlightNewlyAdded ? '✨ New Bounty' : '📋 Posted Bounty'}</span>` : '';
        const recalls = questSystem.getQuestRecalls(rawQ.id), note = state.questNotes[rawQ.id] ?? '';
        const defDlgId = !isDone && qIdx === 0 && recalls.length > 0 ? recalls[recalls.length - 1].dlgId : null;
        defDlgByQuest.set(rawQ.id, defDlgId);
        const selDlgId = this.selectedQuestDlg.has(rawQ.id) ? this.selectedQuestDlg.get(rawQ.id)! : defDlgId;
        const activeRec = selDlgId ? recalls.find((r) => r.dlgId === selDlgId) ?? null : null;
        const pillsHtml = recalls.map((r) =>
          `<button type="button" class="btn btn-sm quest-dlg-pill ${activeRec?.dlgId === r.dlgId ? 'btn-primary' : ''}" data-quest-dlg="${rawQ.id}|${r.dlgId}" data-no-i18n="1">💬 ${escHtml(r.speaker)} <span style="opacity:0.75">(${r.turns.length})</span></button>`).join('');
        const logHtml = activeRec ? `<div class="quest-dlg-log" data-no-i18n="1">
          <div class="quest-dlg-log-head"><div><strong>${escHtml(activeRec.speaker)}</strong><span> • ${escHtml(activeRec.title)} • ${escHtml(activeRec.location)}</span></div><button type="button" class="btn btn-sm" data-quest-dlg="${rawQ.id}|${activeRec.dlgId}">✕ ${escHtml(trText('Close Log'))}</button></div>
          <div class="quest-dlg-log-body font-story">${activeRec.turns.map((t) =>
            `<div class="quest-dlg-turn"><div class="quest-dlg-npc"><span class="quest-dlg-who">${escHtml(t.speaker)}:</span> ${escHtml(t.text)}</div>${t.reply ? `<div class="quest-dlg-you"><span class="quest-dlg-who">↳ ${escHtml(trText('You'))}:</span> “${escHtml(t.reply.replace(/^["“]|["”]$/g, ''))}”</div>` : ''}</div>`).join('')}</div></div>` : '';
        const recallHtml = recalls.length > 0
          ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px"><div style="font-size:11px;font-weight:700;color:var(--accent)">💬 Linked Dialogues (${recalls.length})</div><div class="quest-dlg-links">${pillsHtml}</div>${logHtml}</div>`
          : `<div style="margin-top:8px;font-size:12px;font-style:italic;color:var(--text-muted)">No dialogues recorded for this quest yet — speak with folk nearby to gather leads.</div>`;
        return `<div class="card ${!isDone ? 'highlight' : ''} ${isSpot ? 'quest-card-spotlight' : ''}" data-quest-id="${q.id}"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><strong class="font-display" style="font-size:14px" data-no-i18n="1">${q.title}</strong><div style="display:flex;gap:5px;align-items:center">${spotBadge}<span class="badge">${badge}</span></div></div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px" data-no-i18n="1">${q.region}</div>${recallHtml}
          <div style="margin-top:9px;display:flex;flex-direction:column;gap:4px"><div style="display:flex;justify-content:space-between;align-items:center;font-size:11px"><span style="font-weight:700;color:var(--text-secondary)">✒️ Field Notes</span><span class="quest-note-status" data-note-status="${q.id}">${note.trim() ? '✓ Saved in chronicle' : ''}</span></div>
            <textarea class="quest-notes-input" data-quest-note="${q.id}" data-no-i18n="1" rows="2" placeholder="${notePh}">${escHtml(note)}</textarea></div></div>`;
      }).join('') : `<div class="card" style="font-size:13px;color:var(--text-secondary);text-align:center;padding:18px">No quests discovered yet. Speak with folk around Montaillou to begin your chronicle.</div>`;
      bodyHtml = `${bannerHtml}<div style="display:flex;flex-direction:column;gap:10px">${cardsHtml}</div>`;
    } else if (this.journalTab === 'tribunal') {
      const disguised = gameStore.partyHasPassive('yellow_cross_disguise');
      const suspTier = getSuspicionTier(state.inquisitionSuspicion, disguised), tInfo = formatTimeOfDay(state.timeOfDayHours);
      const ostalsHtml = OSTAL_DEFS.map((o) => {
        const val = state.ostalTrust[o.id] ?? 0, tier = getOstalTierLabel(val);
        return `<div class="card" style="display:flex;flex-direction:column;gap:5px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong class="font-display" style="font-size:14px">${o.name}</strong><span class="badge" style="border-color:${tier.color};color:${tier.color}">${tier.label} (${val}%)</span></div>
          <div style="font-size:11px;color:var(--text-muted)">${o.leader} • ${o.location}</div>
          <div class="hp-bar-track" style="height:6px"><div class="hp-bar-fill" style="width:${val}%;background:${tier.color}"></div></div>
          <div style="font-size:11.5px;color:var(--text-secondary)">🔥 ${o.perkDesc}</div></div>`;
      }).join('');
      bodyHtml = `<div class="card highlight" style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div><strong class="font-display" style="font-size:15px;color:var(--accent)">⚖️ Bishop Jacques Fournier’s Tribunal of Pamiers</strong>
          <div style="font-size:11.5px;color:var(--text-muted)">${tInfo.icon} ${tInfo.clock} (${tInfo.label}${tInfo.curfew ? ' — Curfew Active' : ''}) • ${disguised ? '🟡 Yellow-Cross Mantle Disguise Active (-50% Suspicion gain)' : 'Unmasked Party'}</div></div>
          <span class="badge" style="border-color:${suspTier.color};color:${suspTier.color}">${suspTier.label} • ${state.inquisitionSuspicion}/100</span></div>
        <div class="hp-bar-track" style="height:8px"><div class="hp-bar-fill" style="width:${state.inquisitionSuspicion}%;background:${suspTier.color}"></div></div>
        <div class="font-story" style="font-size:14.5px;color:var(--text-secondary)">${suspTier.desc} Real Cathar <em>Bons Hommes</em> shelter around trusted household hearths (<em>foganhos</em>) while Rector Pierre Clergue’s Black Hearth cabal exploits the Inquisition’s crackdown.</div></div>
        <h3 class="font-display" style="font-size:14px;color:var(--accent);margin:4px 0">🏠 Ostal Hearth Trust Across Pays d’Aillou</h3>
        <div class="grid-2">${ostalsHtml}</div>`;
    } else if (this.journalTab === 'hearths') {
      bodyHtml = `<div class="grid-2">${HEARTH_NAMES.map((name, idx) => {
        const num = idx + 1, clean = state.cleansedHearths.includes(num), blId = state.hearthBlessings[num];
        const blOpt = blId ? HEARTH_BLESSING_CHOICES[num]?.options.find((o) => o.id === blId) : undefined;
        const sub = blOpt ? `<div style="font-size:11px;color:var(--accent)">${blOpt.icon} <strong>${blOpt.name}:</strong> ${blOpt.effect}</div>` : clean ? `<button class="btn btn-sm btn-primary" data-pick-blessing-hearth="${num}">Choose Permanent Blessing</button>` : '';
        return `<div class="card ${clean ? 'highlight' : ''}" style="display:flex;flex-direction:column;gap:4px"><div style="display:flex;justify-content:space-between;align-items:center"><span style="font-size:12.5px;font-weight:600">${name}</span><span class="badge">${clean ? '✨ Cleansed' : '🔥 Cursed'}</span></div>${sub}</div>`;
      }).join('')}</div><div><h3 class="font-display" style="font-size:14px;margin:8px 0;color:var(--accent)">🔍 Investigated Clues (${state.discoveredClues.length})</h3><div style="display:flex;flex-direction:column;gap:6px">${state.discoveredClues.map((c) => `<div class="card font-story" style="font-size:14.5px">• ${c}</div>`).join('')}</div></div>`;
    } else if (this.journalTab === 'books') {
      const activeBookRaw = books.find((b) => b.id === this.selectedBookId) ?? books[0], activeBook = activeBookRaw ? trBook(activeBookRaw) : undefined, unlockedActive = activeBook ? state.unlockedBooks.includes(activeBook.id) : false;
      const listHtml = books.map((rawB) => {
        const b = trBook(rawB), unl = state.unlockedBooks.includes(b.id);
        return `<button class="card ${activeBook?.id === b.id ? 'highlight' : ''}" data-select-book="${b.id}" data-no-i18n="1" style="text-align:left;cursor:pointer;color:var(--text-primary);opacity:${unl ? 1 : 0.65}"><div style="font-size:12.5px;font-weight:700">${unl ? '📖' : '🔒'} ${b.title}</div><div style="font-size:11px;color:var(--text-muted)">${b.format} • ${b.region}</div></button>`;
      }).join('');
      const detailHtml = activeBook ? `<div class="card" style="max-height:420px;overflow-y:auto"><span class="badge" ${unlockedActive ? 'data-no-i18n="1"' : ''}>${unlockedActive ? activeBook.clueTag : '🔒 Undiscovered'}</span><h3 class="font-display" data-no-i18n="1" style="font-size:16px;color:var(--accent);margin-top:6px">${activeBook.title}</h3>
        <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:10px"><span data-no-i18n="1">${activeBook.format}</span> • Found in <span data-no-i18n="1">${activeBook.region}</span></div>
        <div class="font-story" ${unlockedActive ? 'data-no-i18n="1"' : ''} style="font-size:15.5px;line-height:1.6;white-space:pre-line;color:var(--text-primary)">${unlockedActive ? activeBook.body : `🔒 This codex entry has not yet been recovered.\n\nExplore ${activeBook.region}, inspect strongboxes, or speak with local townsfolk to unlock it (or click "Unlock All ${books.length} Books" above for Review Mode).`}</div></div>` : '';
      bodyHtml = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><span style="font-size:12px;color:var(--text-secondary)">Unlocked ${state.unlockedBooks.length} of ${books.length} collectible books & notes</span><button class="btn btn-sm" id="btn-unlock-all-books">📖 Unlock All ${books.length} Books (Review Mode)</button></div>
        <div class="grid-2" style="align-items:start"><div style="display:flex;flex-direction:column;gap:6px;max-height:420px;overflow-y:auto;padding-right:4px">${listHtml}</div>${detailHtml}</div>`;
    } else if (this.journalTab === 'bestiary') {
      bodyHtml = `<div class="grid-2">${(data?.story.bestiary ?? []).map((rawB) => { const b = trBestiary(rawB); return `<div class="card" style="display:flex;flex-direction:column;gap:4px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong class="font-display" data-no-i18n="1" style="font-size:14px;color:var(--accent)">${b.name}</strong><span class="badge" data-no-i18n="1">${b.threat}</span></div>
        <div style="font-size:11px;color:var(--text-muted)" data-no-i18n="1">${b.region}</div><div class="font-story" data-no-i18n="1" style="font-size:14px;color:var(--text-secondary);line-height:1.4">${b.lore}</div>
        <div style="font-size:11.5px;color:var(--text-primary);margin-top:3px">⚔️ <strong>Tactics:</strong> <span data-no-i18n="1">${b.tactics}</span></div></div>`; }).join('')}</div>`;
    }
    const tabs: Array<[typeof this.journalTab, string]> = [['quests', `⚔️ Quests (${knownQuests.length})`], ['tribunal', '⚖️ Tribunal & Ostals'], ['hearths', `🔥 Seven Hearths (${state.cleansedHearths.length}/7)`], ['books', `📚 Books (${books.length})`], ['bestiary', '🐺 Bestiary']];
    container.innerHTML = windowShell('', `<div class="tabs-row">${tabs.map(([k, l]) => `<button class="btn btn-sm ${this.journalTab === k ? 'btn-primary' : ''}" data-jtab="${k}">${l}</button>`).join('')}</div>${bodyHtml}`);
    container.querySelectorAll<HTMLElement>('[data-jtab]').forEach((el) => el.addEventListener('click', () => { this.journalTab = el.dataset.jtab as typeof this.journalTab; this.renderJournal(container); }));
    container.querySelectorAll<HTMLElement>('[data-scroll-quest]').forEach((el) => el.addEventListener('click', () => {
      container.querySelector<HTMLElement>(`[data-quest-id="${el.dataset.scrollQuest}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
    container.querySelectorAll<HTMLElement>('[data-quest-dlg]').forEach((el) => el.addEventListener('click', () => {
      const [qid, did] = (el.dataset.questDlg || '').split('|');
      if (!qid || !did) return;
      const cur = this.selectedQuestDlg.has(qid) ? this.selectedQuestDlg.get(qid) : (defDlgByQuest.get(qid) ?? null);
      this.selectedQuestDlg.set(qid, cur === did ? null : did);
      this.renderJournal(container);
    }));
    container.querySelectorAll<HTMLTextAreaElement>('[data-quest-note]').forEach((ta) => {
      const qid = ta.dataset.questNote!;
      ta.addEventListener('input', () => {
        gameStore.setQuestNote(qid, ta.value);
        const stEl = container.querySelector<HTMLElement>(`[data-note-status="${qid}"]`);
        if (stEl) stEl.textContent = ta.value.trim() ? trText('✓ Saved in chronicle') : '';
        if (this.noteSaveTimer) window.clearTimeout(this.noteSaveTimer);
        this.noteSaveTimer = window.setTimeout(() => { this.noteSaveTimer = 0; gameStore.autoSave(); }, 900);
      });
      ta.addEventListener('blur', () => { if (this.noteSaveTimer) { window.clearTimeout(this.noteSaveTimer); this.noteSaveTimer = 0; } gameStore.autoSave(); gameStore.emitChange(); });
    });
    container.querySelectorAll<HTMLElement>('[data-select-book]').forEach((el) => el.addEventListener('click', () => { this.selectedBookId = el.dataset.selectBook!; this.renderJournal(container); }));
    container.querySelectorAll<HTMLElement>('[data-pick-blessing-hearth]').forEach((el) => el.addEventListener('click', () => { gameStore.state.pendingBlessingHearth = Number(el.dataset.pickBlessingHearth); gameStore.setModal('blessing'); }));
    container.querySelector('#btn-unlock-all-books')?.addEventListener('click', () => {
      for (const b of books) if (!state.unlockedBooks.includes(b.id)) state.unlockedBooks.push(b.id);
      audioSystem.playSfx('page'); gameStore.notifyToast(`All ${books.length} books unlocked for reading!`, 'clue'); this.renderJournal(container);
    });
    localizeDom(container);
  }
  public refreshWorldMapLive(container: HTMLElement): void {
    const canvas = container.querySelector<HTMLCanvasElement>('#world-map-canvas');
    if (canvas) this.drawWorldMapCanvas(canvas, getCachedGameData()?.world.regions ?? []);
  }
  public renderWorldMap(container: HTMLElement): void {
    const state = gameStore.state, regions = getCachedGameData()?.world.regions ?? [];
    const cardsHtml = regions.map((r) => {
      const cfg = getRegionConfig(r.id), isCur = state.currentRegionId === r.id;
      return `<div class="card ${isCur ? 'highlight' : ''}" style="display:flex;flex-direction:column;gap:5px"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong class="font-display" style="font-size:13.5px">${r.name}</strong><span class="badge">${cfg.dangerLevel}</span></div>
        <div style="font-size:11px;color:var(--text-muted)">${r.badge} • ${r.zone === 'overworld' ? 'Overworld' : 'Underground Dungeon'}</div><div style="font-size:12px;color:var(--text-secondary);line-height:1.35" data-no-i18n="1">${trText(r.summary).slice(0, 118)}…</div>
        <div style="margin-top:auto;padding-top:6px;display:flex;justify-content:flex-end"><button class="btn btn-sm ${isCur ? '' : 'btn-primary'}" data-travel-region="${r.id}">${isCur ? '📍 Here — Center' : '🧭 Fast Travel →'}</button></div></div>`;
    }).join('');
    const ow = getCachedGameData()?.world.zones.overworld;
    container.innerHTML = windowShell(
      `<span style="font-size:11.5px;color:var(--text-muted)">Illustrated ${ow?.width ?? 960}×${ow?.depth ?? 960} Pyrenean Topographic Map — Click any pin or region card to Fast Travel</span>`,
      `<div class="card" style="padding:8px;display:flex;flex-direction:column;gap:6px;align-items:center"><div style="position:relative;width:100%;max-width:460px;aspect-ratio:1/1;border-radius:10px;overflow:hidden;border:1px solid var(--border-strong)"><canvas id="world-map-canvas" width="384" height="384" style="width:100%;height:100%;display:block;cursor:pointer"></canvas></div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center;font-size:11px;color:var(--text-secondary)"><span><strong style="color:#facc15">●</strong> Your Company</span><span><strong style="color:#f97316">◆</strong> Hearth Dungeon</span><span><strong style="color:#38bdf8">◆</strong> Cleansed Hearth</span><span><strong style="color:#34d399">★</strong> Active Quest</span></div></div><div class="grid-2">${cardsHtml}</div>`
    );
    const canvas = container.querySelector<HTMLCanvasElement>('#world-map-canvas');
    this.drawWorldMapCanvas(canvas, regions);
    const travel = (regId: string) => {
      const reg = regions.find((x) => x.id === regId);
      if (!reg) return;
      if (reg.id === 'dungeon_crypt' && !gameStore.isCryptUnlocked()) {
        gameStore.notifyToast(`Cleanse all 7 Hearth-Stones to unseal the Montaillou Sunken Catacombs (${gameStore.state.cleansedHearths.length}/7).`, 'clue'); return;
      }
      const cfg = getRegionConfig(reg.id), winL = gameStore.state.settings.uiLayout.windows.map;
      audioSystem.playSfx('magic');
      if (!winL?.pinned && (winL?.dock ?? 'center') === 'center') gameStore.closeWindow('map');
      if (reg.zone !== gameStore.state.zone) gameStore.setZone(reg.zone, cfg.spawnX, cfg.spawnZ, reg.id);
      else eventBus.emit('party:teleported', { x: cfg.spawnX, z: cfg.spawnZ });
      gameStore.notifyToast(`Arrived at ${reg.name}`, 'info');
    };
    container.querySelectorAll<HTMLElement>('[data-travel-region]').forEach((el) => el.addEventListener('click', () => travel(el.dataset.travelRegion!)));
    canvas?.addEventListener('click', (ev) => {
      const rect = canvas.getBoundingClientRect(), ow = getCachedGameData()?.world.zones.overworld;
      const wx = ((ev.clientX - rect.left) / rect.width) * (ow?.width ?? 960), wz = ((ev.clientY - rect.top) / rect.height) * (ow?.depth ?? 960);
      let best: (typeof regions)[number] | undefined, bestD = Infinity;
      for (const r of regions.filter((x) => x.zone === 'overworld')) { const d = Math.hypot(r.cam.x - wx, r.cam.z - wz); if (d < bestD) { bestD = d; best = r; } }
      if (best) travel(best.id);
    });
    localizeDom(container);
  }
  private drawWorldMapCanvas(canvas: HTMLCanvasElement | null, regions: Array<{ id: string; zone: string; name: string; cam: { x: number; z: number } }>): void {
    const ctx = canvas?.getContext('2d'), ow = getCachedGameData()?.world.zones.overworld;
    if (!ctx || !ow) return;
    ensureZoneTerrainUnpacked(ow);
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
      const rx = (r.cam.x / mapW) * 384, rz = (r.cam.z / mapD) * 384, label = trMapPin(r.id, MAP_SHORT_LABELS[r.id] || r.name.split(' ')[0]);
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
    if (this.lastShopId !== shop.id) { this.lastShopId = shop.id; this.shopTab = 'buy'; this.shopFilter = 'all'; }
    if (this.shopTab === 'forge' && !shop.hasForge) this.shopTab = 'buy';
    if (this.shopTab === 'brew' && !shop.hasBrewing) this.shopTab = 'buy';
    const sellable = state.inventory.filter((e) => { const it = ITEM_REGISTRY[e.itemId]; return it && it.slot !== 'quest' && it.value > 0 && e.qty > 0; });
    let tabBody = '';
    if (this.shopTab === 'buy') {
      const filterRow = shop.stock.length >= 8 ? `<div class="tabs-row" style="margin-bottom:4px">${([['all', 'All'], ['weapons', '⚔️ Weapons'], ['armor', '🛡️ Armor'], ['supplies', '🧪 Supplies']] as const)
        .map(([k, l]) => `<button class="btn btn-sm ${this.shopFilter === k ? 'btn-primary' : ''}" data-sfilter="${k}">${l}</button>`).join('')}</div>` : '';
      const filteredStock = shop.stock.filter((id) => {
        const it = ITEM_REGISTRY[id]; if (!it) return false;
        if (this.shopFilter === 'weapons') return it.slot === 'weapon';
        if (this.shopFilter === 'armor') return isArmorSlot(it.slot);
        if (this.shopFilter === 'supplies') return it.slot !== 'weapon' && !isArmorSlot(it.slot);
        return true;
      });
      tabBody = `${filterRow}<div class="grid-2">${filteredStock.map((id) => {
        const it = ITEM_REGISTRY[id];
        if (!it) return '';
        const eff = getEffectiveItemStats(it), canAfford = state.gold >= it.value;
        const stats = [eff.atk ? `+${eff.atk} ATK` : '', eff.def ? `+${eff.def} DEF` : '', eff.hp ? `+${eff.hp} HP` : '', it.hpRegen ? `+${it.hpRegen.toFixed(2)} HP/s` : '', it.moveBonus ? `+${it.moveBonus} SPD` : '', it.healHp ? `Heal ${it.healHp}` : ''].filter(Boolean).join(' · ');
        return `<div class="card shop-item-card" style="border-color:${RARITY_BORDER[it.rarity]}">${renderItemArtBox(it, { size: 'sm', temperTier: eff.tier })}<div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:700">${it.name}${eff.tier > 0 ? ` +${eff.tier}` : ''} <span class="badge ${rarityClass(it.rarity)}">${rarityLabel(it.rarity)}</span></div>
          <div style="font-size:11px;color:var(--accent);margin-top:2px">${SLOT_DISPLAY[it.slot]}${stats ? ` • ${stats}` : ''} • ⚖️ ${getItemWeight(it.id)} lb</div>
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
      for (const h of state.party) for (const sl of ['weapon', ...ARMOR_EQUIP_SLOTS] as const) {
        const id = getHeroSlotId(h, sl), it = id ? ITEM_REGISTRY[id] : undefined;
        if (it) gear.push({ heroName: h.name, item: it, tier: state.temperedLevels[it.id] ?? 0 });
      }
      tabBody = `<div class="card" style="font-size:12px;color:var(--text-secondary)"><strong>Forge Materials:</strong> ${renderInlineItemThumb(ITEM_REGISTRY.mat_roman_silver_ore, 18)} Roman Silver Ore ×${gameStore.getItemQty('mat_roman_silver_ore')} • ${renderInlineItemThumb(ITEM_REGISTRY.mat_black_hearth_ember, 18)} Black Hearth Ember ×${gameStore.getItemQty('mat_black_hearth_ember')}
        <div style="font-size:11px;margin-top:3px">Weapons (+2 ATK/tier) & Torso (+1 DEF/+4 HP/tier): 60g → 140g+2 Ore → 260g+1 Ember • Other Armor Slots (+2 HP & DEF scaling): 30g → 70g+1 Ore → 130g+1 Ember</div></div>
        <div class="grid-2">${gear.map(({ heroName, item, tier }) => {
          const req = gameStore.getTemperCost(item.id);
          const costLabel = !req ? 'MAX +3' : `🔨 +${req.nextTier} (${req.gold}g${req.mat ? ` + ${req.need} ${req.mat.includes('ore') ? 'Ore' : 'Ember'}` : ''})`;
          return `<div class="card shop-item-card">${renderItemArtBox(item, { size: 'sm', temperTier: tier })}<div style="flex:1;min-width:0">
            <div style="font-size:13px;font-weight:700">${item.name} ${tier > 0 ? `<span class="badge">+${tier}</span>` : ''}</div><div style="font-size:11px;color:var(--text-muted)">${SLOT_DISPLAY[item.slot]} • Equipped by ${heroName}</div>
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
    container.innerHTML = windowShell(
      `<div style="font-size:11.5px;color:var(--text-muted)"><strong style="color:var(--accent)">${shop.name}</strong> • ${shop.keeper} • ${shop.location} • Treasury: 💰 <strong style="color:var(--accent)">${state.gold}g</strong></div>`,
      `<div class="card font-story" style="font-size:15px;color:var(--text-secondary);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span>"${shop.greeting}"</span>${shop.hasFeast ? `<button class="btn btn-sm btn-primary" id="btn-tavern-feast" ${state.gold < 25 ? 'disabled' : ''}>🍖 Pyrenean Hearth-Feast (25g)</button>` : ''}</div>
      <div class="tabs-row">
        <button class="btn btn-sm ${this.shopTab === 'buy' ? 'btn-primary' : ''}" data-stab="buy">🪙 Buy (${shop.stock.length})</button>
        <button class="btn btn-sm ${this.shopTab === 'sell' ? 'btn-primary' : ''}" data-stab="sell">💰 Sell (${sellable.length})</button>
        ${shop.hasForge ? `<button class="btn btn-sm ${this.shopTab === 'forge' ? 'btn-primary' : ''}" data-stab="forge">🔨 3-Tier Forge</button>` : ''}
        ${shop.hasBrewing ? `<button class="btn btn-sm ${this.shopTab === 'brew' ? 'btn-primary' : ''}" data-stab="brew">🧪 Herbal Brewing</button>` : ''}
      </div>${tabBody}`
    );
    container.querySelectorAll<HTMLElement>('[data-stab]').forEach((el) => el.addEventListener('click', () => { this.shopTab = el.dataset.stab as typeof this.shopTab; this.renderShop(container); }));
    container.querySelectorAll<HTMLElement>('[data-sfilter]').forEach((el) => el.addEventListener('click', () => { this.shopFilter = el.dataset.sfilter as typeof this.shopFilter; this.renderShop(container); }));
    container.querySelectorAll<HTMLElement>('[data-buy-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.buyItem(el.dataset.buyId!)) audioSystem.playSfx('coin'); }));
    container.querySelectorAll<HTMLElement>('[data-sell-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.sellItem(el.dataset.sellId!)) audioSystem.playSfx('coin'); }));
    container.querySelector('#btn-sell-surplus')?.addEventListener('click', () => { audioSystem.playSfx('coin'); gameStore.sellAllSurplusCommonGear(); });
    container.querySelectorAll<HTMLElement>('[data-temper-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.temperItem(el.dataset.temperId!)) audioSystem.playSfx('bell'); }));
    container.querySelectorAll<HTMLElement>('[data-brew-id]').forEach((el) => el.addEventListener('click', () => { if (gameStore.brewRecipe(el.dataset.brewId!)) audioSystem.playSfx('heal'); }));
    container.querySelector('#btn-tavern-feast')?.addEventListener('click', () => { if (gameStore.buyTavernFeast()) audioSystem.playSfx('hearth'); });
    localizeDom(container);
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
    container.querySelectorAll<HTMLElement>('[data-well-hero]').forEach((el) => el.addEventListener('click', () => { gameStore.selectHero(Number(el.dataset.wellHero)); }));
    container.querySelectorAll<HTMLElement>('[data-well-action]').forEach((el) => el.addEventListener('click', () => { gameStore.runWellAction(el.dataset.wellAction!, heroIdx); }));
    localizeDom(container);
  }
  public renderPoi(container: HTMLElement): void {
    const state = gameStore.state, poi = state.activePoi, meta = poi ? POI_META[poi.asset] : undefined;
    if (!poi || !meta) return;
    const tInfo = formatTimeOfDay(state.timeOfDayHours), curfew = isNightCurfew(state.timeOfDayHours);
    const ostal = getRegionalOstal(poi.region, poi.label), trust = state.ostalTrust[ostal] ?? 0, tier = getOstalTierLabel(trust);
    const actions = getPoiCardActions(gameStore, poi);
    const actsHtml = actions.map((a) => `<button class="dialogue-choice ${a.disabled ? '' : 'tag-matched'}" data-poi-action="${a.id}" ${a.disabled ? 'disabled style="opacity:0.48;cursor:not-allowed"' : ''}>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700"><span>${a.icon} ${a.label}</span>${a.tag ? `<span class="badge">${a.tag}</span>` : ''}</div>
      <div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px">${a.detail}</div></button>`).join('');
    container.innerHTML = `<div class="dialogue-backdrop" id="modal-backdrop" style="pointer-events:auto"><div class="panel dialogue-card" style="width:min(580px,100%)">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px"><div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><strong class="font-display" style="font-size:17px;color:var(--accent)">${meta.icon} ${poi.label || meta.title}</strong><span class="badge">${meta.badge}</span></div>
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px">${tInfo.icon} ${tInfo.clock} (${curfew ? 'Night Curfew' : tInfo.label}) • Ostal ${ostal[0].toUpperCase() + ostal.slice(1)}: <strong style="color:${tier.color}">${tier.label} (${trust})</strong> • ⚖️ ${state.inquisitionSuspicion}%</div></div>
        <button class="btn btn-sm" id="modal-close-btn">✕ Step Back</button></div>
      <div class="font-story" style="font-size:15.5px;line-height:1.5;color:var(--text-primary)">${meta.desc}</div>
      <div style="display:flex;flex-direction:column;gap:7px;margin-top:2px">${actsHtml}</div></div></div>`;
    this.bindModalClose(container);
    container.querySelectorAll<HTMLElement>('[data-poi-action]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('hearth'); gameStore.runPoiAction(el.dataset.poiAction!); }));
    localizeDom(container);
  }
  public renderHearthBlessing(container: HTMLElement): void {
    const num = gameStore.state.pendingBlessingHearth, cfg = num ? HEARTH_BLESSING_CHOICES[num] : undefined;
    const exitPrompt = !num ? gameStore.state.pendingDungeonExitPrompt : null;
    if (exitPrompt) {
      const eCfg = HEARTH_BLESSING_CHOICES[exitPrompt.hearthNumber];
      const chosen = eCfg?.options.find((o) => o.id === exitPrompt.blessingId);
      container.innerHTML = modalShell(
        `<div><span class="badge">Hearth-Stone #${exitPrompt.hearthNumber} Bound!</span><h2 class="font-display" style="font-size:20px;color:var(--accent);margin-top:4px">🚪 Return to the Dungeon Entrance?</h2><div style="font-size:12px;color:var(--text-secondary)">${eCfg?.regionName ?? 'Subterranean Sanctum'} • Blessing active</div></div>`,
        `<div class="card highlight" style="padding:12px 14px;display:flex;flex-direction:column;gap:4px">
          <div style="font-size:15px;font-weight:700;color:var(--accent)">${chosen?.icon ?? '🔥'} ${chosen?.name ?? exitPrompt.blessingId}</div>
          <div class="font-story" style="font-size:14.5px;color:var(--text-secondary);line-height:1.45">${chosen?.effect ?? 'Permanent Hearth blessing bound to your company.'}</div>
        </div>
        <div class="font-story" style="font-size:15.5px;line-height:1.5;color:var(--text-primary)">The Hearth-Stone's warmth steadies the way back. Would you like to fast-travel straight outside the dungeon entrance, or remain inside to keep exploring?</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end;margin-top:4px">
          <button class="btn" id="blessing-stay-dungeon-btn">🕯️ Stay in Dungeon</button>
          <button class="btn btn-primary" id="blessing-return-entrance-btn">🚪 Return to Entrance</button>
        </div>`,
        { boxStyle: 'max-width:560px', backdropId: false, closeBtn: '' }
      );
      container.querySelector('#blessing-return-entrance-btn')?.addEventListener('click', () => { audioSystem.playSfx('magic'); gameStore.returnToDungeonEntrance(); });
      container.querySelector('#blessing-stay-dungeon-btn')?.addEventListener('click', () => { gameStore.closeModal(); });
      localizeDom(container);
      return;
    }
    if (!num || !cfg) return;
    container.innerHTML = modalShell(
      `<div><span class="badge">Hearth-Stone #${num} Purified!</span><h2 class="font-display" style="font-size:20px;color:var(--accent);margin-top:4px">🔥 Choose a Permanent Party Blessing</h2><div style="font-size:12px;color:var(--text-secondary)">${cfg.regionName} • Ley-line turned celestial blue!</div></div>`,
      `<div class="grid-2">${cfg.options.map((o) => `<button class="card highlight" data-choose-blessing="${o.id}" style="text-align:left;cursor:pointer;color:var(--text-primary);display:flex;flex-direction:column;gap:6px;padding:14px">
        <div style="font-size:16px;font-weight:700;color:var(--accent)">${o.icon} ${o.name}</div><div class="font-story" style="font-size:15px;color:var(--text-secondary);line-height:1.45">${o.effect}</div>
        <span class="badge" style="margin-top:auto;align-self:flex-start">Select Permanent Perk →</span></button>`).join('')}</div>`,
      { boxStyle: 'max-width:620px', backdropId: false, closeBtn: '' }
    );
    container.querySelectorAll<HTMLElement>('[data-choose-blessing]').forEach((el) => el.addEventListener('click', () => { audioSystem.playSfx('hearth'); gameStore.chooseHearthBlessing(num, el.dataset.chooseBlessing as HearthBlessingId); }));
    localizeDom(container);
  }
  public renderCombatVictory(container: HTMLElement): void {
    const sum = gameStore.state.combatVictorySummary;
    if (!sum) return;
    const lootHtml = sum.lootItemIds.length ? `<div><strong style="font-size:13px;color:var(--accent)">Spoils Recovered</strong><div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">${sum.lootItemIds.map((id, idx) => {
      const it = ITEM_REGISTRY[id]; if (!it) return '';
      const canEq = isEquipSlot(it.slot);
      const eqBtn = canEq ? `<button class="btn btn-sm btn-primary" data-quick-equip="${idx}">Quick Equip</button>` : '';
      return `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;border-color:${RARITY_BORDER[it.rarity]}"><span style="font-size:12.5px"><strong>${it.icon} ${it.name}</strong> <span class="badge">${it.rarity}</span></span><div style="display:flex;gap:6px;align-items:center"><button class="btn btn-sm" data-take-loot="${idx}">Take</button>${eqBtn}</div></div>`;
    }).join('')}</div></div>` : '';
    const xpHtml = gameStore.state.party.map((h) => {
      const nextXp = getXpForNextLevel(h.level), pct = h.level >= 5 ? 100 : Math.min(100, Math.round((h.xp / nextXp) * 100));
      return `<div style="font-size:12px"><div style="display:flex;justify-content:space-between"><strong>${h.name} (Lv ${h.level})</strong><span>${h.level >= 5 ? 'MAX' : `${h.xp}/${nextXp} XP`}</span></div><div class="hp-bar-track" style="margin-top:3px"><div class="hp-bar-fill" style="width:${pct}%;background:var(--accent)"></div></div></div>`;
    }).join('');
    container.innerHTML = modalShell(
      `<div><span class="badge">Skirmish Won</span><h2 class="font-display" style="font-size:20px;color:var(--accent);margin-top:4px">⚔️ Victory on the Tabletop!</h2></div>`,
      `<div style="font-size:12.5px;color:var(--text-secondary)">Vanquished: <strong>${sum.defeatedNames.join(', ')}</strong></div><div class="card" style="display:flex;gap:18px;flex-wrap:wrap;font-size:14px"><div>✨ <strong>+${sum.xpGained} XP</strong> per hero</div><div>💰 <strong>+${sum.goldGained} silver deniers</strong></div></div>
      ${sum.levelUps.length ? `<div class="card highlight" style="font-size:13px;font-weight:700;color:var(--accent)">⭐ LEVEL UP! ${sum.levelUps.map((l) => `${l.heroName} → Level ${l.newLevel}`).join(' • ')}</div>` : ''}<div style="display:flex;flex-direction:column;gap:6px">${xpHtml}</div>${lootHtml}`,
      { boxStyle: 'max-width:580px', closeBtn: '<button class="btn btn-sm btn-primary" id="modal-close-btn">Continue →</button>' }
    );
    this.bindModalClose(container);
    container.querySelectorAll<HTMLElement>('[data-take-loot]').forEach((el) => el.addEventListener('click', () => { gameStore.claimVictoryLoot(Number(el.dataset.takeLoot), 'take'); }));
    container.querySelectorAll<HTMLElement>('[data-quick-equip]').forEach((el) => el.addEventListener('click', () => { gameStore.claimVictoryLoot(Number(el.dataset.quickEquip), 'equip', gameStore.state.selectedHeroIndex); }));
    localizeDom(container);
  }
  public renderVictory(container: HTMLElement): void {
    const state = gameStore.state, completedQuests = Object.values(state.questProgress).filter((q) => q.status === 'completed').length;
    const ending = state.endingChoice, epRaw = getCachedGameData()?.story.books.find((b) => b.id === 'book_22_epilogue_decree'), epilogueBook = epRaw ? trBook(epRaw) : undefined;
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
        ${epilogueBook ? `<div class="card font-story" data-no-i18n="1" style="font-size:14.5px;line-height:1.5;max-height:160px;overflow-y:auto"><strong class="font-display" style="color:var(--accent)">📜 ${epilogueBook.title}</strong><div style="margin-top:5px;white-space:pre-line">${epilogueBook.body}</div></div>` : ''}`;
    container.innerHTML = modalShell(
      `<div><span class="badge">Climax of Montaillou</span><h2 class="font-display" style="font-size:22px;color:var(--accent);margin-top:4px">${ending ? (ending === 'rekindle' ? '🔥 The Seven Hearths Rekindled' : '🌑 Sovereign of the Black Ember') : '⚔️ The Hollow Shepherd Vanquished!'}</h2></div>`,
      `${storyHtml}<div class="card"><strong class="font-display" style="font-size:14px;color:var(--accent)">📜 Chronicle Summary</strong><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-top:8px;font-size:12.5px">
        <div>🔥 Hearths Cleansed: <strong>${state.cleansedHearths.length}/7</strong></div><div>💀 Foes Vanquished: <strong>${state.enemiesSlainCount}</strong></div>
        <div>📜 Quests Completed: <strong>${completedQuests}/${questSystem.getAllQuests().length}</strong></div><div>📚 Codex Books: <strong>${state.unlockedBooks.length}/${getCachedGameData()?.story.books.length ?? 26}</strong></div>
        <div>🔍 Clues Found: <strong>${state.discoveredClues.length}</strong></div><div>💰 Treasury: <strong>${state.gold}g</strong></div></div>
        ${moralEntries.length ? `<div style="font-size:11.5px;color:var(--text-secondary);margin-top:8px">⚖️ Decisions Recorded: ${moralEntries.map(([k, v]) => `${k}: ${v}`).join(' • ')}</div>` : ''}</div>
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap"><button class="btn" id="victory-explore-btn">🗺️ Continue Post-Game Exploration</button><button class="btn btn-primary" id="victory-newgame-btn">⚔️ New Company</button></div>`,
      { boxStyle: 'max-width:700px', backdropId: false, closeBtn: '<button class="btn btn-sm" id="modal-close-btn">✕ Continue Exploring</button>' }
    );
    this.bindModalClose(container);
    container.querySelector('#ending-rekindle-btn')?.addEventListener('click', () => { audioSystem.playSfx('hearth'); gameStore.chooseEnding('rekindle'); });
    container.querySelector('#ending-ember-btn')?.addEventListener('click', () => { audioSystem.playSfx('magic'); gameStore.chooseEnding('black_ember'); });
    container.querySelector('#victory-explore-btn')?.addEventListener('click', () => { gameStore.closeModal(); });
    container.querySelector('#victory-newgame-btn')?.addEventListener('click', () => { gameStore.closeModal(); gameStore.setMode('party_select'); });
    localizeDom(container);
  }
  public renderCamp(container: HTMLElement, onCampBanter?: () => void): void {
    const state = gameStore.state, tInfo = formatTimeOfDay(state.timeOfDayHours), curfew = isNightCurfew(state.timeOfDayHours);
    const station = state.activeCraftStation;
    if (station && this.campProfTab !== station.profession) this.campProfTab = station.profession;
    const profDef = PROFESSION_DEFS.find((p) => p.id === this.campProfTab) ?? PROFESSION_DEFS[0];
    const atStation = Boolean(station && station.profession === profDef.id);
    const prog = state.professions[profDef.id] ?? { level: 1, xp: 0, crafted: 0 };
    const nextXp = getProfessionXpThreshold(prog.level), xpPct = prog.level >= 5 ? 100 : Math.min(100, Math.round((prog.xp / Math.max(1, nextXp)) * 100));
    const recipes = CRAFT_RECIPES.filter((r) => r.profession === profDef.id);
    const tabsHtml = PROFESSION_DEFS.map((p) => {
      const lv = state.professions[p.id]?.level ?? 1;
      return `<button class="btn btn-sm ${this.campProfTab === p.id ? 'btn-primary' : ''}" data-camp-prof="${p.id}">${p.icon} ${p.name} (Lv${lv})</button>`;
    }).join('');
    const recHtml = recipes.map((rec) => {
      const res = ITEM_REGISTRY[rec.resultItemId]; if (!res) return '';
      const locked = prog.level < rec.minLevel, cost = atStation ? 0 : rec.goldCost;
      const outQty = rec.qty + (atStation && !isEquipSlot(res.slot) ? 1 : 0), outXp = atStation ? Math.round(rec.xpReward * 1.5) : rec.xpReward;
      const matsHtml = rec.materials.map((m) => {
        const have = gameStore.getItemQty(m.itemId), name = ITEM_REGISTRY[m.itemId]?.name ?? m.itemId;
        return `<span style="color:${have >= m.qty ? '#34d399' : '#fca5a5'}">${name} ${have}/${m.qty}</span>`;
      }).join(' · ');
      const canCraft = !locked && state.gold >= cost && rec.materials.every((m) => gameStore.getItemQty(m.itemId) >= m.qty);
      return `<div class="card shop-item-card" style="border-color:${RARITY_BORDER[res.rarity]}">${renderItemArtBox(res, { size: 'sm', qty: outQty })}
        <div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:700">${rec.name}${outQty > 1 ? ` ×${outQty}` : ''} <span class="badge ${rarityClass(res.rarity)}">Lv ${rec.minLevel}</span></div>
        <div style="font-size:11px;color:var(--text-secondary);margin-top:2px">${res.description}</div>
        <div style="font-size:11px;margin-top:3px">💰 ${cost}g${atStation ? ' <strong style="color:#34d399">(Station Free!)</strong>' : ''} • ${matsHtml} • <span style="color:var(--accent)">+${outXp} XP</span></div></div>
        <button class="btn btn-sm ${canCraft ? 'btn-primary' : ''}" data-craft-recipe="${rec.id}" ${canCraft ? '' : 'disabled'}>${locked ? `Requires Lv${rec.minLevel}` : '🔨 Craft'}</button></div>`;
    }).join('');
    const stationBanner = atStation && station ? `<div class="card highlight" style="font-size:12px;color:#34d399">🔥 <strong>Active World Workstation:</strong> ${station.label} — 0g crafting fee, +50% Profession XP, and +1 bonus yield on consumables & throwables!</div>` : '';
    container.innerHTML = windowShell(
      `<div style="font-size:11.5px;color:var(--text-muted)">${tInfo.icon} ${tInfo.clock} (${tInfo.label}${curfew ? ' — Night Curfew: Stalls Closed, Secret Foganhos Active' : ' — Daytime Markets Open'}) • Treasury: 💰 <strong>${state.gold}g</strong></div>`,
      `${stationBanner}<div class="card highlight" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div><strong class="font-display" style="font-size:14.5px">🏕️ Rest & Pyrenean Timekeeping</strong>
        <div style="font-size:12px;color:var(--text-secondary);margin-top:2px">Restore full HP, hear companion campfire banter, or pass time between daytime markets and midnight Cathar <em>foganha</em> vigils.</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-sm btn-primary" id="camp-rest-btn">🔥 Rest by Hearth (Full Heal)</button>
          <button class="btn btn-sm" id="camp-dawn-btn">☀️ Wait Until Dawn (07:30)</button>
          <button class="btn btn-sm" id="camp-night-btn">🌙 Wait Until Nightfall (21:30)</button>
        </div></div>
      <div class="tabs-row">${tabsHtml}</div>
      <div class="card" style="display:flex;flex-direction:column;gap:5px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><strong class="font-display" style="font-size:14.5px;color:var(--accent)">${profDef.icon} ${profDef.name} — Level ${prog.level}/5</strong><span class="badge">${prog.level >= 5 ? 'Master' : `${prog.xp}/${nextXp} XP`} • Crafted ${prog.crafted}</span></div>
        <div style="font-size:12px;color:var(--text-secondary)">${profDef.subtitle}</div>
        <div class="hp-bar-track" style="height:6px"><div class="hp-bar-fill" style="width:${xpPct}%;background:var(--accent)"></div></div>
      </div>
      <div class="grid-2">${recHtml}</div>`
    );
    container.querySelector('#camp-rest-btn')?.addEventListener('click', () => { audioSystem.playSfx('hearth'); gameStore.restAtCamp(); onCampBanter?.(); this.renderCamp(container, onCampBanter); });
    container.querySelector('#camp-dawn-btn')?.addEventListener('click', () => { audioSystem.playSfx('bell'); gameStore.advanceTimeTo(7.5); this.renderCamp(container, onCampBanter); });
    container.querySelector('#camp-night-btn')?.addEventListener('click', () => { audioSystem.playSfx('magic'); gameStore.advanceTimeTo(21.5); this.renderCamp(container, onCampBanter); });
    container.querySelectorAll<HTMLElement>('[data-camp-prof]').forEach((el) => el.addEventListener('click', () => { this.campProfTab = el.dataset.campProf as ProfessionId; this.renderCamp(container, onCampBanter); }));
    container.querySelectorAll<HTMLElement>('[data-craft-recipe]').forEach((el) => el.addEventListener('click', () => { if (gameStore.craftProfessionRecipe(el.dataset.craftRecipe!)) { audioSystem.playSfx('hearth'); this.renderCamp(container, onCampBanter); } }));
    localizeDom(container);
  }
  private bindModalClose(container: HTMLElement): void {
    container.querySelector('#modal-close-btn')?.addEventListener('click', () => { gameStore.closeModal(); });
    container.querySelector('#modal-backdrop')?.addEventListener('click', (e) => { if ((e.target as HTMLElement).id === 'modal-backdrop') gameStore.closeModal(); });
  }
}