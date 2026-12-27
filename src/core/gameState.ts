import { HERO_CLASSES } from '../data/classes';
import { BREW_RECIPES, HEARTH_BLESSING_CHOICES, ITEM_REGISTRY } from '../data/items';
import { clonePresetSliders, getLightingPresetDef } from '../data/lightingPresets';
import { getRegionConfig } from '../data/regions';
import { DEFAULT_WORLD_SEED } from '../world/ProceduralWorldGenerator';
import { getCachedGameData, regenerateWorldForSeed } from './dataLoader';
import { eventBus } from './eventBus';
import type {
  ActiveModal,
  CombatVictorySummary,
  CustomLightingSettings,
  GameMode,
  GameSettings,
  GameState,
  HearthBlessingId,
  HeroClassId,
  HeroState,
  LightingPreset,
  SaveSlotMeta,
  ShopId,
  UIThemeId,
  ZoneId,
} from './types';

const SAVE_PREFIX = 'montaillou_chronicle_slot_';
const LEGACY_SAVE_KEY = 'montaillou_chronicle_save_v1';
const SETTINGS_KEY = 'montaillou_settings_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  theme: 'obsidian', // Variant B default per user preference
  musicVolume: 0.65,
  sfxVolume: 0.7,
  musicMuted: false,
  autoRegionMusic: true,
  ambientAudio: true,
  preferredTrackOverride: null,
  lighting: 'tabletop',
  lightingCustom: clonePresetSliders('tabletop'),
  lightingCustomized: false,
  showGrid: true,
  streetView: false,
  highQualityShadows: true,
  graphicsQuality: 'balanced',
  hideCooldownAbilities: false,
  snowFlurries: true,
};

function normalizeSettings(parsed?: Partial<GameSettings>): GameSettings {
  if (!parsed) {
    return { ...DEFAULT_SETTINGS, lightingCustom: clonePresetSliders(DEFAULT_SETTINGS.lighting) };
  }
  // Upgrade legacy pre-studio untouched 'golden' default cleanly to the crisp 'tabletop' default
  const isLegacyUnmigrated = parsed.lightingCustom === undefined && parsed.lighting === 'golden';
  const lighting: LightingPreset = isLegacyUnmigrated
    ? 'tabletop'
    : getLightingPresetDef(parsed.lighting ?? 'tabletop').id;
  const presetSliders = clonePresetSliders(lighting);
  const lightingCustom: CustomLightingSettings = parsed.lightingCustom
    ? { ...presetSliders, ...parsed.lightingCustom }
    : presetSliders;
  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    lighting,
    lightingCustom,
    lightingCustomized: Boolean(parsed.lightingCustomized && parsed.lightingCustom),
  };
}

function cloneSettings(s: GameSettings): GameSettings {
  return {
    ...s,
    lightingCustom: { ...s.lightingCustom },
  };
}

function persistSettings(s: GameSettings): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    }
  } catch {
    // ignore storage quota errors
  }
}

function loadPersistedSettings(): GameSettings {
  try {
    if (typeof localStorage === 'undefined') return normalizeSettings();
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return normalizeSettings();
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return normalizeSettings(parsed);
  } catch {
    return normalizeSettings();
  }
}

export function createHeroFromClass(classId: HeroClassId, spawnX: number, spawnZ: number): HeroState {
  const def = HERO_CLASSES[classId];
  const wpn = ITEM_REGISTRY[def.startingWeapon];
  const arm = ITEM_REGISTRY[def.startingArmor];
  const maxHp = def.baseHp + (wpn?.hpBonus ?? 0) + (arm?.hpBonus ?? 0);
  return {
    classId,
    name: def.name,
    title: def.title,
    classTag: def.classTag,
    modelAsset: def.modelAsset,
    accentColor: def.accentColor,
    level: 1,
    xp: 0,
    maxHp,
    hp: maxHp,
    moveRange: def.baseMove,
    attackBonus: def.baseAtk + (wpn?.atkBonus ?? 0),
    defense: def.baseDef + (arm?.defBonus ?? 0),
    weaponId: def.startingWeapon,
    armorId: def.startingArmor,
    relicId: null,
    ringId: null,
    wellFed: false,
    cooldowns: {},
    gridX: spawnX,
    gridZ: spawnZ,
  };
}

export function createInitialState(
  selectedClasses: HeroClassId[] = ['knight', 'mage', 'ranger'],
  worldSeed = DEFAULT_WORLD_SEED
): GameState {
  const montCfg = getRegionConfig('montaillou');
  const startX = montCfg.spawnX;
  const startZ = montCfg.spawnZ;
  const offsets: Array<[number, number]> = [
    [0, 0],
    [-1.4, 1.1],
    [1.4, 1.1],
  ];
  const party = selectedClasses.slice(0, 3).map((cid, idx) =>
    createHeroFromClass(cid, startX + offsets[idx][0], startZ + offsets[idx][1])
  );

  return {
    worldSeed,
    mode: 'party_select',
    activeModal: 'none',
    zone: 'overworld',
    currentRegionId: 'montaillou',
    party,
    selectedHeroIndex: 0,
    gold: 65,
    inventory: [
      { itemId: 'qst_parish_pass', qty: 1 },
      { itemId: 'con_hearth_bread', qty: 3 },
      { itemId: 'con_rowan_tonic', qty: 2 },
      { itemId: 'thr_pitch_oil', qty: 1 },
    ],
    temperedLevels: {},
    discoveredRegions: ['montaillou'],
    cleansedHearths: [],
    hearthBlessings: {},
    pendingBlessingHearth: null,
    defeatedEnemyKeys: [],
    openedChestKeys: [],
    collectedPickupKeys: [],
    // Aligned 100% with story_data.json exact starting book IDs!
    unlockedBooks: ['book_01_parish_register', 'book_13_hearth_craft'],
    discoveredClues: [
      'Thirty-nine hearths burn in Montaillou, yet the Parish Register lists forty.',
    ],
    moralFlags: {},
    questProgress: {
      mq_01_mountain_road: { status: 'active', completedObjectives: [] },
    },
    activeDialogueId: null,
    activeDialogueNodeId: null,
    activeShopId: null,
    endingChoice: null,
    enemiesSlainCount: 0,
    seenBanterIds: [],
    dismissedControlsHint: false,
    activeSaveSlot: 1,
    combatVictorySummary: null,
    combat: null,
    settings: loadPersistedSettings(),
    toastMessage: null,
  };
}

class GameStateStore {
  public state: GameState = createInitialState();

  constructor() {
    this.applyTheme(this.state.settings.theme);
  }

  public hasBlessing(id: HearthBlessingId): boolean {
    return Object.values(this.state.hearthBlessings).includes(id);
  }

  public heroHasPassive(hero: HeroState, passiveId: string): boolean {
    const ids = [hero.weaponId, hero.armorId, hero.relicId, hero.ringId].filter(Boolean) as string[];
    return ids.some((id) => ITEM_REGISTRY[id]?.passiveId === passiveId);
  }

  public partyHasPassive(passiveId: string): boolean {
    return this.state.party.some((h) => this.heroHasPassive(h, passiveId));
  }

  public getTemperBonus(itemId: string | null | undefined): { atk: number; def: number; hp: number; tier: number } {
    if (!itemId) return { atk: 0, def: 0, hp: 0, tier: 0 };
    const tier = this.state.temperedLevels[itemId] ?? 0;
    const item = ITEM_REGISTRY[itemId];
    if (!item || tier <= 0) return { atk: 0, def: 0, hp: 0, tier: 0 };
    if (item.slot === 'weapon') {
      return { atk: tier * 2, def: 0, hp: 0, tier };
    }
    if (item.slot === 'armor') {
      return { atk: 0, def: tier, hp: tier * 4, tier };
    }
    return { atk: 0, def: 0, hp: 0, tier: 0 };
  }

  public getSlotKey(slot = this.state.activeSaveSlot): string {
    return `${SAVE_PREFIX}${slot}`;
  }

  public hasSavedGame(slot?: number): boolean {
    try {
      if (slot !== undefined) return !!localStorage.getItem(this.getSlotKey(slot));
      return (
        !!localStorage.getItem(this.getSlotKey(1)) ||
        !!localStorage.getItem(this.getSlotKey(2)) ||
        !!localStorage.getItem(this.getSlotKey(3)) ||
        !!localStorage.getItem(LEGACY_SAVE_KEY)
      );
    } catch {
      return false;
    }
  }

  public listSaveSlots(): SaveSlotMeta[] {
    return [1, 2, 3].map((slot) => {
      try {
        const raw = localStorage.getItem(this.getSlotKey(slot));
        if (!raw) return { slot, exists: false };
        const parsed = JSON.parse(raw) as Partial<GameState> & { _savedAt?: string };
        const party = parsed.party ?? [];
        const avgLvl = party.length
          ? Math.round(party.reduce((s, h) => s + (h.level || 1), 0) / party.length)
          : 1;
        return {
          slot,
          exists: true,
          savedAt: parsed._savedAt || 'Saved',
          partyNames: party.map((h) => h.name.split(' ')[0]).join(' · '),
          regionName: parsed.currentRegionId || 'montaillou',
          avgLevel: avgLvl,
          hearths: parsed.cleansedHearths?.length ?? 0,
          gold: parsed.gold ?? 0,
        };
      } catch {
        return { slot, exists: false };
      }
    });
  }

  public autoSave(): boolean {
    return this.save(1, true);
  }

  public save(slot = this.state.activeSaveSlot, silent = false): boolean {
    try {
      if (!silent) this.state.activeSaveSlot = slot;
      const serializable = {
        ...this.state,
        activeSaveSlot: slot,
        activeModal: 'none' as ActiveModal,
        activeDialogueId: null,
        activeDialogueNodeId: null,
        combatVictorySummary: null,
        combat: null,
        mode: (this.state.mode === 'party_select' ? 'party_select' : 'exploration') as GameMode,
        _savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      const json = JSON.stringify(serializable);
      localStorage.setItem(this.getSlotKey(slot), json);
      if (slot === 1) localStorage.setItem(LEGACY_SAVE_KEY, json);
      if (silent) {
        eventBus.emit('autosave:flash');
      } else {
        this.notifyToast(`Chronicle saved to Slot ${slot}.`, 'info');
      }
      return true;
    } catch {
      return false;
    }
  }

  public load(slot = this.state.activeSaveSlot): boolean {
    try {
      const raw =
        localStorage.getItem(this.getSlotKey(slot)) ||
        (slot === 1 ? localStorage.getItem(LEGACY_SAVE_KEY) : null);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Partial<GameState>;
      const preservedSettings = cloneSettings(this.state.settings);
      const savedSeed = typeof parsed.worldSeed === 'number' && Number.isFinite(parsed.worldSeed) ? parsed.worldSeed : DEFAULT_WORLD_SEED;
      const curWorld = getCachedGameData()?.world;
      if (curWorld && (curWorld.seed ?? DEFAULT_WORLD_SEED) !== savedSeed) {
        regenerateWorldForSeed(savedSeed);
        eventBus.emit('world:regenerated', { seed: savedSeed });
      }
      const base = createInitialState(undefined, savedSeed);
      this.state = {
        ...base,
        ...parsed,
        worldSeed: savedSeed,
        activeSaveSlot: slot,
        activeModal: 'none',
        settings: preservedSettings,
      };
      persistSettings(preservedSettings);
      // Normalize legacy heroes missing ringId/wellFed
      this.state.party.forEach((h) => {
        if (h.ringId === undefined) h.ringId = null;
        if (h.wellFed === undefined) h.wellFed = false;
        this.recomputeHeroStats(h);
      });
      this.applyTheme(this.state.settings.theme);
      this.emitChange();
      const leader = this.state.party[0];
      const montCfg = getRegionConfig('montaillou');
      eventBus.emit('zone:changed', {
        zone: this.state.zone,
        spawnX: leader?.gridX ?? montCfg.spawnX,
        spawnZ: leader?.gridZ ?? montCfg.spawnZ,
        regionId: this.state.currentRegionId,
      });
      eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
      eventBus.emit('world:settingsChanged');
      eventBus.emit('equipment:changed', {});
      eventBus.emit('audio:contextChanged');
      return true;
    } catch {
      return false;
    }
  }

  public deleteSaveSlot(slot: number): void {
    try {
      localStorage.removeItem(this.getSlotKey(slot));
      if (slot === 1) localStorage.removeItem(LEGACY_SAVE_KEY);
      this.notifyToast(`Cleared Chronicle Slot ${slot}.`, 'info');
      this.emitChange();
    } catch {
      // ignore
    }
  }

  public exportSaveJson(): string {
    const serializable = {
      ...this.state,
      activeModal: 'none',
      combat: null,
      combatVictorySummary: null,
      mode: this.state.mode === 'party_select' ? 'party_select' : 'exploration',
    };
    return JSON.stringify(serializable, null, 2);
  }

  public importSaveJson(raw: string): boolean {
    try {
      const parsed = JSON.parse(raw) as Partial<GameState>;
      if (!parsed.party || !Array.isArray(parsed.party) || parsed.party.length === 0) return false;
      const preservedSettings = cloneSettings(this.state.settings);
      this.state = {
        ...createInitialState(),
        ...parsed,
        activeModal: 'none',
        settings: preservedSettings,
      };
      persistSettings(preservedSettings);
      this.state.party.forEach((h) => this.recomputeHeroStats(h));
      this.autoSave();
      this.applyTheme(this.state.settings.theme);
      this.emitChange();
      eventBus.emit('zone:changed', {
        zone: this.state.zone,
        spawnX: this.state.party[0].gridX,
        spawnZ: this.state.party[0].gridZ,
        regionId: this.state.currentRegionId,
      });
      eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
      eventBus.emit('world:settingsChanged');
      eventBus.emit('audio:contextChanged');
      this.notifyToast('Chronicle imported successfully!', 'quest');
      return true;
    } catch {
      this.notifyToast('Invalid Chronicle JSON format.', 'combat');
      return false;
    }
  }

  public rollNewWorldSeed(customSeed?: number): number {
    const nextSeed =
      typeof customSeed === 'number' && Number.isFinite(customSeed) && customSeed > 0
        ? Math.floor(customSeed)
        : Math.floor(1000 + Math.random() * 89999);
    regenerateWorldForSeed(nextSeed);
    this.state.worldSeed = nextSeed;
    const montCfg = getRegionConfig('montaillou');
    const offsets: Array<[number, number]> = [[0, 0], [-1.4, 1.1], [1.4, 1.1]];
    this.state.party.forEach((h, i) => {
      h.gridX = montCfg.spawnX + (offsets[i]?.[0] ?? 0);
      h.gridZ = montCfg.spawnZ + (offsets[i]?.[1] ?? 0);
    });
    eventBus.emit('world:regenerated', { seed: nextSeed });
    this.emitChange();
    return nextSeed;
  }

  public resetNewGame(classes: HeroClassId[]): void {
    const preservedSettings = cloneSettings(this.state.settings);
    const activeSeed = this.state.worldSeed || DEFAULT_WORLD_SEED;
    const curWorld = getCachedGameData()?.world;
    if (curWorld && (curWorld.seed ?? DEFAULT_WORLD_SEED) !== activeSeed) {
      regenerateWorldForSeed(activeSeed);
      eventBus.emit('world:regenerated', { seed: activeSeed });
    }
    this.state = createInitialState(classes, activeSeed);
    this.state.settings = preservedSettings;
    persistSettings(preservedSettings);
    this.state.mode = 'exploration';
    this.applyTheme(this.state.settings.theme);
    this.emitChange();
    const montCfg = getRegionConfig('montaillou');
    eventBus.emit('mode:changed', { mode: 'exploration' });
    eventBus.emit('zone:changed', {
      zone: 'overworld',
      spawnX: montCfg.spawnX,
      spawnZ: montCfg.spawnZ,
      regionId: 'montaillou',
    });
    eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
    eventBus.emit('world:settingsChanged');
    eventBus.emit('audio:contextChanged');
  }

  public setMode(mode: GameMode): void {
    if (this.state.mode === mode) return;
    this.state.mode = mode;
    this.emitChange();
    eventBus.emit('mode:changed', { mode });
    eventBus.emit('audio:contextChanged');
  }

  public setModal(modal: ActiveModal): void {
    this.state.activeModal = this.state.activeModal === modal ? 'none' : modal;
    this.emitChange();
    eventBus.emit('modal:changed', { modal: this.state.activeModal });
  }

  public closeModal(): void {
    if (this.state.activeModal === 'none') return;
    this.state.activeModal = 'none';
    this.state.activeShopId = null;
    this.state.combatVictorySummary = null;
    this.emitChange();
    eventBus.emit('modal:changed', { modal: 'none' });
  }

  public openShop(shopId: ShopId): void {
    this.state.activeShopId = shopId;
    this.state.activeModal = 'shop';
    this.emitChange();
    eventBus.emit('modal:changed', { modal: 'shop' });
  }

  public showCombatVictorySummary(summary: CombatVictorySummary): void {
    this.state.combatVictorySummary = summary;
    this.state.activeModal = 'combat_victory';
    this.autoSave();
    this.emitChange();
    eventBus.emit('modal:changed', { modal: 'combat_victory' });
  }

  public buyItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId];
    if (!item) return false;
    if (this.state.gold < item.value) {
      this.notifyToast(`Need ${item.value}g (you have ${this.state.gold}g).`, 'info');
      return false;
    }
    this.state.gold -= item.value;
    this.addItem(itemId, 1);
    this.notifyToast(`Purchased ${item.name} for ${item.value}g.`, 'quest');
    return true;
  }

  public sellItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId];
    const entry = this.state.inventory.find((e) => e.itemId === itemId && e.qty > 0);
    if (!item || !entry || item.slot === 'quest' || item.value <= 0) return false;
    const price = Math.max(1, Math.floor(item.value * 0.5));
    entry.qty -= 1;
    if (entry.qty <= 0) {
      this.state.inventory = this.state.inventory.filter((e) => e.itemId !== itemId);
    }
    this.state.gold += price;
    this.notifyToast(`Sold ${item.name} for +${price}g.`, 'info');
    this.emitChange();
    return true;
  }

  public sellAllSurplusCommonGear(): number {
    let earned = 0;
    let count = 0;
    const keep: typeof this.state.inventory = [];
    for (const entry of this.state.inventory) {
      const it = ITEM_REGISTRY[entry.itemId];
      const isCommonGear =
        it && it.rarity === 'common' && (it.slot === 'weapon' || it.slot === 'armor') && it.value > 0;
      if (isCommonGear) {
        earned += Math.max(1, Math.floor(it.value * 0.5)) * entry.qty;
        count += entry.qty;
      } else {
        keep.push(entry);
      }
    }
    if (count > 0) {
      this.state.inventory = keep;
      this.state.gold += earned;
      this.notifyToast(`Sold ${count} surplus common gear item(s) for +${earned}g!`, 'quest');
      this.emitChange();
    } else {
      this.notifyToast('No surplus common gear in satchel.', 'info');
    }
    return earned;
  }

  /**
   * Master Guilhem's 3-Tier Weapon & Armor Tempering!
   *  +1 Steel-Tempered: 60g
   *  +2 Silver-Inlaid: 140g + 2 Roman Silver Ore
   *  +3 Hearth-Blessed: 260g + 1 Black Hearth Ember
   */
  public temperItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId];
    if (!item || (item.slot !== 'weapon' && item.slot !== 'armor')) return false;
    const cur = this.state.temperedLevels[itemId] ?? 0;
    if (cur >= 3) {
      this.notifyToast(`${item.name} is already +3 Hearth-Blessed!`, 'info');
      return false;
    }
    const nextTier = cur + 1;
    const goldCost = nextTier === 1 ? 60 : nextTier === 2 ? 140 : 260;
    const matId = nextTier === 2 ? 'mat_roman_silver_ore' : nextTier === 3 ? 'mat_black_hearth_ember' : null;
    const matNeed = nextTier === 2 ? 2 : nextTier === 3 ? 1 : 0;

    if (this.state.gold < goldCost) {
      this.notifyToast(`Tempering +${nextTier} requires ${goldCost}g.`, 'info');
      return false;
    }
    if (matId && this.getItemQty(matId) < matNeed) {
      this.notifyToast(`Need ${matNeed}× ${ITEM_REGISTRY[matId]?.name} for +${nextTier} Tempering!`, 'info');
      return false;
    }
    this.state.gold -= goldCost;
    if (matId) this.consumeItem(matId, matNeed);
    this.state.temperedLevels[itemId] = nextTier;
    this.state.party.forEach((h) => this.recomputeHeroStats(h));
    const tierName = nextTier === 1 ? 'Steel-Tempered' : nextTier === 2 ? 'Silver-Inlaid' : 'Hearth-Blessed';
    this.notifyToast(`Forged ${item.name} +${nextTier} (${tierName})!`, 'quest');
    eventBus.emit('equipment:changed', {});
    this.emitChange();
    return true;
  }

  public brewRecipe(recipeId: string): boolean {
    const rec = BREW_RECIPES.find((r) => r.id === recipeId);
    if (!rec) return false;
    if (this.state.gold < rec.goldCost) {
      this.notifyToast(`Need ${rec.goldCost}g to brew.`, 'info');
      return false;
    }
    for (const m of rec.materials) {
      if (this.getItemQty(m.itemId) < m.qty) {
        this.notifyToast(`Missing ${m.qty}× ${ITEM_REGISTRY[m.itemId]?.name}.`, 'info');
        return false;
      }
    }
    this.state.gold -= rec.goldCost;
    for (const m of rec.materials) this.consumeItem(m.itemId, m.qty);
    this.addItem(rec.resultItemId, rec.qty);
    this.notifyToast(`Brewed ${rec.qty}× ${ITEM_REGISTRY[rec.resultItemId]?.name}!`, 'quest');
    return true;
  }

  public buyTavernFeast(): boolean {
    if (this.state.gold < 25) {
      this.notifyToast('Pyrenean Hearth-Feast costs 25g.', 'info');
      return false;
    }
    this.state.gold -= 25;
    for (const hero of this.state.party) {
      hero.wellFed = true;
      this.recomputeHeroStats(hero);
      hero.hp = hero.maxHp;
      hero.cooldowns = {};
    }
    this.notifyToast('Pyrenean Hearth-Feast served! Full HP + Well-Fed (+6 Max HP, +1 ATK)!', 'quest');
    this.emitChange();
    return true;
  }

  public getItemQty(itemId: string): number {
    return this.state.inventory.find((e) => e.itemId === itemId)?.qty ?? 0;
  }

  public consumeItem(itemId: string, qty = 1): boolean {
    const entry = this.state.inventory.find((e) => e.itemId === itemId && e.qty >= qty);
    if (!entry) return false;
    entry.qty -= qty;
    if (entry.qty <= 0) {
      this.state.inventory = this.state.inventory.filter((e) => e.itemId !== itemId);
    }
    this.emitChange();
    return true;
  }

  public triggerVictory(): void {
    this.unlockBook('book_22_epilogue_decree', 'Charter of the Restored Valley');
    this.state.activeModal = 'victory';
    this.autoSave();
    this.emitChange();
    eventBus.emit('modal:changed', { modal: 'victory' });
  }

  public chooseEnding(choice: 'rekindle' | 'black_ember'): void {
    this.state.endingChoice = choice;
    this.unlockBook('book_22_epilogue_decree', 'Charter of the Restored Valley');
    if (choice === 'rekindle') {
      this.addClue('The Seven Hearths burn warm and pure once more across Montaillou.');
    } else {
      this.addClue('You claimed the Black Ember, bending the Pyrenean ley-lines to your company’s will.');
    }
    this.autoSave();
    this.emitChange();
  }

  public chooseHearthBlessing(hearthNumber: number, blessingId: HearthBlessingId): void {
    this.state.hearthBlessings[hearthNumber] = blessingId;
    this.state.pendingBlessingHearth = null;
    this.state.party.forEach((h) => {
      this.recomputeHeroStats(h);
      if (blessingId === 'harvest_vigor') h.hp = Math.min(h.maxHp, h.hp + 8);
    });
    const opt = HEARTH_BLESSING_CHOICES[hearthNumber]?.options.find((o) => o.id === blessingId);
    this.notifyToast(`Permanent Hearth Blessing Unlocked: ${opt?.name ?? blessingId}!`, 'quest');
    this.closeModal();
    this.autoSave();
  }

  public recordMoralChoice(flagKey: string, value: string, rewardItemId?: string): void {
    if (this.state.moralFlags[flagKey]) return;
    this.state.moralFlags[flagKey] = value;
    if (rewardItemId && ITEM_REGISTRY[rewardItemId]) {
      this.addItem(rewardItemId, 1);
      this.notifyToast(`Choice Reward: ${ITEM_REGISTRY[rewardItemId].name}!`, 'quest');
    }
    this.emitChange();
  }

  public selectHero(index: number): void {
    if (index < 0 || index >= this.state.party.length) return;
    this.state.selectedHeroIndex = index;
    this.emitChange();
  }

  public selectLightingPreset(preset: LightingPreset, opts?: { silentUi?: boolean }): void {
    const def = getLightingPresetDef(preset);
    const patch: Partial<GameSettings> = {
      lighting: def.id,
      lightingCustom: clonePresetSliders(def.id),
      lightingCustomized: false,
    };
    if (def.suggestGrid !== undefined) {
      patch.showGrid = def.suggestGrid;
    }
    this.updateSettings(patch, opts);
    // Always notify SceneManager even if preset id didn't change (e.g. resetting from Custom)
    eventBus.emit('lighting:changed', { lighting: def.id });
  }

  public updateCustomLighting(patch: Partial<CustomLightingSettings>, opts?: { silentUi?: boolean }): void {
    const nextCustom: CustomLightingSettings = {
      ...this.state.settings.lightingCustom,
      ...patch,
    };
    this.updateSettings(
      { lightingCustom: nextCustom, lightingCustomized: true },
      opts
    );
    eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
  }

  public resetLightingToPreset(): void {
    const cur = this.state.settings.lighting;
    this.selectLightingPreset(cur);
  }

  public toggleMusicMute(): void {
    const cur = this.state.settings;
    if (cur.musicMuted) {
      const restoredVol = cur.musicVolume <= 0.01 ? 0.5 : cur.musicVolume;
      this.updateSettings({ musicMuted: false, musicVolume: restoredVol });
    } else {
      this.updateSettings({ musicMuted: true });
    }
  }

  public updateSettings(patch: Partial<GameSettings>, opts?: { silentUi?: boolean }): void {
    const prev = this.state.settings;
    const next: GameSettings = {
      ...prev,
      ...patch,
      lightingCustom: patch.lightingCustom
        ? { ...patch.lightingCustom }
        : { ...prev.lightingCustom },
    };
    this.state.settings = next;
    persistSettings(next);

    if (patch.theme !== undefined && patch.theme !== prev.theme) {
      this.applyTheme(patch.theme);
      eventBus.emit('theme:changed', { theme: patch.theme });
    }
    if (
      (patch.lighting !== undefined && patch.lighting !== prev.lighting) ||
      patch.lightingCustom !== undefined
    ) {
      eventBus.emit('lighting:changed', { lighting: next.lighting });
    }

    const worldChanged =
      (patch.graphicsQuality !== undefined && patch.graphicsQuality !== prev.graphicsQuality) ||
      (patch.showGrid !== undefined && patch.showGrid !== prev.showGrid) ||
      (patch.snowFlurries !== undefined && patch.snowFlurries !== prev.snowFlurries) ||
      (patch.streetView !== undefined && patch.streetView !== prev.streetView) ||
      (patch.highQualityShadows !== undefined && patch.highQualityShadows !== prev.highQualityShadows);

    const audioChanged =
      (patch.musicVolume !== undefined && patch.musicVolume !== prev.musicVolume) ||
      (patch.sfxVolume !== undefined && patch.sfxVolume !== prev.sfxVolume) ||
      (patch.musicMuted !== undefined && patch.musicMuted !== prev.musicMuted) ||
      (patch.ambientAudio !== undefined && patch.ambientAudio !== prev.ambientAudio) ||
      (patch.autoRegionMusic !== undefined && patch.autoRegionMusic !== prev.autoRegionMusic) ||
      (patch.preferredTrackOverride !== undefined && patch.preferredTrackOverride !== prev.preferredTrackOverride) ||
      (patch.lighting !== undefined && patch.lighting !== prev.lighting);

    if (worldChanged) eventBus.emit('world:settingsChanged');
    if (audioChanged) eventBus.emit('audio:contextChanged');
    if (!opts?.silentUi) this.emitChange();
  }

  public applyTheme(theme: UIThemeId): void {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
    }
  }

  public setRegion(regionId: string, regionName: string): void {
    if (this.state.currentRegionId === regionId) return;
    this.state.currentRegionId = regionId;
    if (!this.state.discoveredRegions.includes(regionId)) {
      this.state.discoveredRegions.push(regionId);
      this.notifyToast(`Discovered: ${regionName}`, 'info');
    }
    this.autoSave();
    this.emitChange();
    eventBus.emit('region:changed', { regionId, regionName });
    eventBus.emit('audio:contextChanged');
  }

  public setZone(zone: ZoneId, spawnX: number, spawnZ: number, regionId?: string): void {
    this.state.zone = zone;
    if (regionId) {
      this.state.currentRegionId = regionId;
      if (!this.state.discoveredRegions.includes(regionId)) {
        this.state.discoveredRegions.push(regionId);
      }
    }
    const offsets: Array<[number, number]> = [
      [0, 0],
      [-1.3, 1.1],
      [1.3, 1.1],
    ];
    this.state.party.forEach((h, i) => {
      h.gridX = spawnX + (offsets[i]?.[0] ?? 0);
      h.gridZ = spawnZ + (offsets[i]?.[1] ?? 0);
    });
    this.autoSave();
    this.emitChange();
    eventBus.emit('zone:changed', { zone, spawnX, spawnZ, regionId });
    eventBus.emit('audio:contextChanged');
  }

  public addItem(itemId: string, qty = 1): void {
    const existing = this.state.inventory.find((e) => e.itemId === itemId);
    if (existing) existing.qty += qty;
    else this.state.inventory.push({ itemId, qty });
    this.emitChange();
  }

  public useConsumable(itemId: string, heroIndex: number): boolean {
    const item = ITEM_REGISTRY[itemId];
    const hero = this.state.party[heroIndex];
    const entry = this.state.inventory.find((e) => e.itemId === itemId && e.qty > 0);
    if (!item || item.slot !== 'consumable' || !hero || !entry) return false;
    const benedictionMult = this.hasBlessing('benediction') ? 1.25 : 1.0;
    const heal = Math.round((item.healHp ?? 15) * benedictionMult);
    hero.hp = Math.min(hero.maxHp, hero.hp + heal);
    entry.qty -= 1;
    if (entry.qty <= 0) {
      this.state.inventory = this.state.inventory.filter((e) => e.itemId !== itemId);
    }
    this.notifyToast(`${hero.name} restored +${heal} HP.`, 'info');
    eventBus.emit('item:used', { itemId, heroIndex });
    this.emitChange();
    return true;
  }

  public equipItem(itemId: string, heroIndex: number): boolean {
    const item = ITEM_REGISTRY[itemId];
    const hero = this.state.party[heroIndex];
    const entry = this.state.inventory.find((e) => e.itemId === itemId && e.qty > 0);
    if (!item || !hero || !entry) return false;
    if (item.slot !== 'weapon' && item.slot !== 'armor' && item.slot !== 'relic' && item.slot !== 'ring') {
      return false;
    }

    const prevId =
      item.slot === 'weapon'
        ? hero.weaponId
        : item.slot === 'armor'
        ? hero.armorId
        : item.slot === 'relic'
        ? hero.relicId
        : hero.ringId;
    if (prevId) this.addItem(prevId, 1);

    entry.qty -= 1;
    if (entry.qty <= 0) {
      this.state.inventory = this.state.inventory.filter((e) => e.itemId !== itemId);
    }

    if (item.slot === 'weapon') hero.weaponId = itemId;
    else if (item.slot === 'armor') hero.armorId = itemId;
    else if (item.slot === 'relic') hero.relicId = itemId;
    else hero.ringId = itemId;

    this.recomputeHeroStats(hero);
    this.notifyToast(`${hero.name} equipped ${item.name}.`, 'info');
    eventBus.emit('equipment:changed', { heroIndex });
    this.emitChange();
    return true;
  }

  public unequipItem(slot: 'relic' | 'ring', heroIndex: number): boolean {
    const hero = this.state.party[heroIndex];
    if (!hero) return false;
    const prevId = slot === 'relic' ? hero.relicId : hero.ringId;
    if (!prevId) return false;
    const item = ITEM_REGISTRY[prevId];
    if (slot === 'relic') hero.relicId = null;
    else hero.ringId = null;
    this.addItem(prevId, 1);
    this.recomputeHeroStats(hero);
    this.notifyToast(`${hero.name} unequipped ${item?.name ?? 'item'}.`, 'info');
    eventBus.emit('equipment:changed', { heroIndex });
    this.emitChange();
    return true;
  }

  public recomputeHeroStats(hero: HeroState): void {
    const def = HERO_CLASSES[hero.classId];
    const wpn = ITEM_REGISTRY[hero.weaponId];
    const arm = ITEM_REGISTRY[hero.armorId];
    const rel = hero.relicId ? ITEM_REGISTRY[hero.relicId] : undefined;
    const rng = hero.ringId ? ITEM_REGISTRY[hero.ringId] : undefined;
    const wTemp = this.getTemperBonus(hero.weaponId);
    const aTemp = this.getTemperBonus(hero.armorId);
    const lvlBonusHp = (hero.level - 1) * 6;
    const lvlBonusAtk = Math.floor((hero.level - 1) * 1.5);
    const feastHp = hero.wellFed ? 6 : 0;
    const feastAtk = hero.wellFed ? 1 : 0;
    const harvestHp = this.hasBlessing('harvest_vigor') ? 8 : 0;
    const ironReapDef = this.hasBlessing('iron_reap') ? 1 : 0;

    hero.maxHp =
      def.baseHp +
      lvlBonusHp +
      feastHp +
      harvestHp +
      (wpn?.hpBonus ?? 0) +
      (arm?.hpBonus ?? 0) +
      (rel?.hpBonus ?? 0) +
      (rng?.hpBonus ?? 0) +
      aTemp.hp;
    hero.hp = Math.min(hero.hp, hero.maxHp);
    hero.attackBonus =
      def.baseAtk +
      lvlBonusAtk +
      feastAtk +
      (wpn?.atkBonus ?? 0) +
      (arm?.atkBonus ?? 0) +
      (rel?.atkBonus ?? 0) +
      (rng?.atkBonus ?? 0) +
      wTemp.atk;
    hero.defense =
      def.baseDef +
      ironReapDef +
      (wpn?.defBonus ?? 0) +
      (arm?.defBonus ?? 0) +
      (rel?.defBonus ?? 0) +
      (rng?.defBonus ?? 0) +
      aTemp.def;
    hero.moveRange =
      def.baseMove +
      (arm?.moveBonus ?? 0) +
      (rel?.moveBonus ?? 0) +
      (rng?.moveBonus ?? 0);
  }

  public grantXpAndGold(xp: number, gold: number): Array<{ heroName: string; newLevel: number }> {
    const mult = this.hasBlessing('prospectors_eye') ? 1.35 : 1.0;
    const finalGold = Math.round(gold * mult);
    this.state.gold += finalGold;
    const levelUps: Array<{ heroName: string; newLevel: number }> = [];
    for (const hero of this.state.party) {
      hero.xp += xp;
      const threshold = hero.level * 120;
      if (hero.xp >= threshold && hero.level < 5) {
        hero.xp -= threshold;
        hero.level += 1;
        this.recomputeHeroStats(hero);
        hero.hp = hero.maxHp;
        levelUps.push({ heroName: hero.name, newLevel: hero.level });
        this.notifyToast(`⭐ ${hero.name} reached Level ${hero.level}!`, 'quest');
      }
    }
    this.emitChange();
    return levelUps;
  }

  public restAtCamp(): void {
    for (const hero of this.state.party) {
      hero.wellFed = false;
      this.recomputeHeroStats(hero);
      hero.hp = hero.maxHp;
      hero.cooldowns = {};
    }
    if (this.hasBlessing('trail_craft')) {
      this.addItem('con_rowan_tonic', 1);
      this.notifyToast('Rested by the hearth! Trail-Craft brewed +1 free Rowan Tonic.', 'quest');
    } else {
      this.notifyToast('The party rested by the hearth. All HP & skills restored.', 'info');
    }
    this.emitChange();
  }

  public unlockBook(bookId: string, title?: string): void {
    if (this.state.unlockedBooks.includes(bookId)) return;
    this.state.unlockedBooks.push(bookId);
    if (title) this.notifyToast(`📖 Codex Unlocked: ${title}`, 'clue');
    this.emitChange();
  }

  public addClue(clueText: string): void {
    if (!clueText || this.state.discoveredClues.includes(clueText)) return;
    this.state.discoveredClues.push(clueText);
    this.notifyToast(`🔍 New Clue: ${clueText.slice(0, 68)}`, 'clue');
    this.emitChange();
  }

  public isCryptUnlocked(): boolean {
    return this.state.cleansedHearths.length >= 7;
  }

  public cleanseHearth(hearthNumber: number): void {
    if (this.state.cleansedHearths.includes(hearthNumber)) return;
    this.state.cleansedHearths.push(hearthNumber);
    this.grantXpAndGold(95, 40);
    // Grant Black Hearth Ember on Stones #4 and #7 for +3 Tempering!
    if (hearthNumber === 4 || hearthNumber === 7) {
      this.addItem('mat_black_hearth_ember', 1);
    }
    if (this.state.cleansedHearths.length >= 7) {
      this.notifyToast(
        '🔥 All 7 Hearth-Stones cleansed! The ley-lines converge behind Château de Montaillou — the hidden Sunken Crypt has unsealed!',
        'quest'
      );
      eventBus.emit('crypt:unsealed');
    } else {
      this.notifyToast(
        `🔥 Hearth-Stone #${hearthNumber} Cleansed! (${this.state.cleansedHearths.length}/7)`,
        'quest'
      );
    }
    eventBus.emit('hearth:cleansed', { hearthNumber });
    // Open Permanent Hearth Blessing modal (Pick 1 of 2!)
    if (HEARTH_BLESSING_CHOICES[hearthNumber]) {
      this.state.pendingBlessingHearth = hearthNumber;
      this.state.activeModal = 'blessing';
      eventBus.emit('modal:changed', { modal: 'blessing' });
    }
    this.autoSave();
    this.emitChange();
  }

  public notifyToast(text: string, tone: 'info' | 'clue' | 'combat' | 'quest' = 'info'): void {
    this.state.toastMessage = text;
    eventBus.emit('toast', { text, tone });
  }

  public emitChange(): void {
    eventBus.emit('state:changed');
  }
}

export const gameStore = new GameStateStore();
