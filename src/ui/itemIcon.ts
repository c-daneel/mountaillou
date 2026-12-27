import type { HeroClassId, ItemDef } from '../core/types';
import { getItemImagePath } from '../data/items';

const RARITY_LABELS: Record<ItemDef['rarity'], string> = {
  common: 'Common', uncommon: 'Uncommon', rare: 'Rare', relic: 'Relic',
};
const RARITY_COLORS: Record<ItemDef['rarity'], string> = {
  common: '#94a3b8', uncommon: '#10b981', rare: '#38bdf8', relic: '#f59e0b',
};

export const rarityClass = (r: ItemDef['rarity']): string => `rarity-${r}`;
export const rarityLabel = (r: ItemDef['rarity']): string => RARITY_LABELS[r];
export const rarityAccentColor = (r: ItemDef['rarity']): string => RARITY_COLORS[r];
export const getHeroPortraitUrl = (classId: HeroClassId): string => `./textures/portraits/hero_${classId}.png`;

export interface ItemTileOpts {
  size?: 'sm' | 'md' | 'lg';
  qty?: number;
  temperTier?: number;
  upgradeState?: 'up' | 'down' | null;
  selected?: boolean;
  equippedTag?: string;
}

export function renderItemArtBox(item: ItemDef, opts: ItemTileOpts = {}): string {
  const size = opts.size ?? 'md';
  const qty = opts.qty && opts.qty > 1 ? `<span class="inv-badge-qty">×${opts.qty}</span>` : '';
  const temper = opts.temperTier && opts.temperTier > 0 ? `<span class="inv-badge-temper">+${opts.temperTier}</span>` : '';
  const up =
    opts.upgradeState === 'up'
      ? `<span class="inv-badge-cmp cmp-up" title="Higher stats than currently equipped">▲</span>`
      : opts.upgradeState === 'down'
      ? `<span class="inv-badge-cmp cmp-down" title="Lower stats than currently equipped">▼</span>`
      : '';
  const eq = opts.equippedTag ? `<span class="inv-badge-eq">${opts.equippedTag}</span>` : '';
  const selCls = opts.selected ? 'is-selected' : '';
  return `<div class="inv-art-frame inv-art-${size} ${rarityClass(item.rarity)} ${selCls}">
    <img class="inv-art-img" src="${getItemImagePath(item.id)}" alt="${item.name}" loading="eager" decoding="sync" />
    ${temper}${up}${eq}${qty}
  </div>`;
}

export function renderInlineItemThumb(item: ItemDef, sizePx = 22): string {
  const src = getItemImagePath(item.id);
  return `<img class="inv-inline-thumb ${rarityClass(item.rarity)}" src="${src}" alt="${item.name}" style="width:${sizePx}px;height:${sizePx}px" loading="eager" decoding="sync" />`;
}
