import type { HeroClassId, ItemDef } from '../core/types';
import { getItemImagePath } from '../data/items';

export function rarityClass(rarity: ItemDef['rarity']): string {
  return `rarity-${rarity}`;
}

export function rarityLabel(rarity: ItemDef['rarity']): string {
  if (rarity === 'relic') return 'Relic';
  if (rarity === 'rare') return 'Rare';
  if (rarity === 'uncommon') return 'Uncommon';
  return 'Common';
}

export function rarityAccentColor(rarity: ItemDef['rarity']): string {
  if (rarity === 'relic') return '#f59e0b';
  if (rarity === 'rare') return '#38bdf8';
  if (rarity === 'uncommon') return '#10b981';
  return '#94a3b8';
}

export function getHeroPortraitUrl(classId: HeroClassId): string {
  return `./textures/portraits/hero_${classId}.png`;
}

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
  const imgUrl = getItemImagePath(item.id);
  const qtyBadge =
    opts.qty !== undefined && opts.qty > 1
      ? `<span class="inv-badge-qty">×${opts.qty}</span>`
      : '';
  const temperBadge =
    opts.temperTier && opts.temperTier > 0
      ? `<span class="inv-badge-temper">+${opts.temperTier}</span>`
      : '';
  const upBadge =
    opts.upgradeState === 'up'
      ? `<span class="inv-badge-cmp cmp-up" title="Higher stats than currently equipped">▲</span>`
      : opts.upgradeState === 'down'
      ? `<span class="inv-badge-cmp cmp-down" title="Lower stats than currently equipped">▼</span>`
      : '';
  const eqTag = opts.equippedTag
    ? `<span class="inv-badge-eq">${opts.equippedTag}</span>`
    : '';

  return `
    <div class="inv-art-frame inv-art-${size} ${rarityClass(item.rarity)} ${opts.selected ? 'is-selected' : ''}">
      <img class="inv-art-img" src="${imgUrl}" alt="${item.name}" loading="eager" decoding="sync" />
      ${temperBadge}
      ${upBadge}
      ${eqTag}
      ${qtyBadge}
    </div>
  `;
}

export function renderInlineItemThumb(item: ItemDef, sizePx = 22): string {
  const imgUrl = getItemImagePath(item.id);
  return `<img class="inv-inline-thumb ${rarityClass(item.rarity)}" src="${imgUrl}" alt="${item.name}" style="width:${sizePx}px;height:${sizePx}px" loading="eager" decoding="sync" />`;
}
