import { HERO_CLASSES } from '../data/classes';
import { BREW_RECIPES, HEARTH_BLESSING_CHOICES, ITEM_REGISTRY } from '../data/items';
import { clonePresetSliders, getLightingPresetDef } from '../data/lightingPresets';
import { getRegionConfig } from '../data/regions';
import { DEFAULT_WORLD_SEED } from '../world/ProceduralWorldGenerator';
import { getCachedGameData, regenerateWorldForSeed } from './dataLoader';
import { eventBus } from './eventBus';
import type {
  ActiveModal, CombatVictorySummary, CustomLightingSettings, GameMode, GameSettings, GameState,
  HearthBlessingId, HeroClassId, HeroState, LightingPreset, SaveSlotMeta, ShopId, UIThemeId, WellTarget, ZoneId,
} from './types';

const SAVE_PREFIX = 'montaillou_chronicle_slot_', LEGACY_SAVE_KEY = 'montaillou_chronicle_save_v1', SETTINGS_KEY = 'montaillou_settings_v1';
const PARTY_OFFSETS: Array<[number, number]> = [[0, 0], [-1, 1], [1, 1]];

export const DEFAULT_SETTINGS: GameSettings = {
  theme: 'obsidian', musicVolume: 0.65, sfxVolume: 0.7, musicMuted: false,
  autoRegionMusic: true, ambientAudio: true, preferredTrackOverride: null,
  lighting: 'tabletop', lightingCustom: clonePresetSliders('tabletop'), lightingCustomized: false,
  showGrid: true, showMovementPath: true, streetView: false, highQualityShadows: true, cameraFollowOnMove: true,
  graphicsQuality: 'balanced', hideCooldownAbilities: false, snowFlurries: true,
};

function normalizeSettings(parsed?: Partial<GameSettings>): GameSettings {
  if (!parsed) return { ...DEFAULT_SETTINGS, lightingCustom: clonePresetSliders(DEFAULT_SETTINGS.lighting) };
  const legacyUntouched = parsed.lightingCustom === undefined && parsed.lighting === 'golden';
  const lighting: LightingPreset = legacyUntouched ? 'tabletop' : getLightingPresetDef(parsed.lighting ?? 'tabletop').id;
  const presetSliders = clonePresetSliders(lighting);
  return {
    ...DEFAULT_SETTINGS, ...parsed, lighting,
    lightingCustom: parsed.lightingCustom ? { ...presetSliders, ...parsed.lightingCustom } : presetSliders,
    lightingCustomized: Boolean(parsed.lightingCustomized && parsed.lightingCustom),
  };
}
const cloneSettings = (s: GameSettings): GameSettings => ({ ...s, lightingCustom: { ...s.lightingCustom } });
function persistSettings(s: GameSettings): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
function loadPersistedSettings(): GameSettings {
  try {
    if (typeof localStorage === 'undefined') return normalizeSettings();
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? normalizeSettings(JSON.parse(raw) as Partial<GameSettings>) : normalizeSettings();
  } catch { return normalizeSettings(); }
}

export function createHeroFromClass(classId: HeroClassId, spawnX: number, spawnZ: number): HeroState {
  const def = HERO_CLASSES[classId], wpn = ITEM_REGISTRY[def.startingWeapon], arm = ITEM_REGISTRY[def.startingArmor];
  const maxHp = def.baseHp + (wpn?.hpBonus ?? 0) + (arm?.hpBonus ?? 0);
  return {
    classId, name: def.name, title: def.title, classTag: def.classTag, modelAsset: def.modelAsset, accentColor: def.accentColor,
    level: 1, xp: 0, maxHp, hp: maxHp, moveRange: def.baseMove,
    attackBonus: def.baseAtk + (wpn?.atkBonus ?? 0), defense: def.baseDef + (arm?.defBonus ?? 0),
    weaponId: def.startingWeapon, armorId: def.startingArmor, relicId: null, ringId: null,
    wellFed: false, cooldowns: {}, gridX: spawnX, gridZ: spawnZ,
  };
}

export function createInitialState(selectedClasses: HeroClassId[] = ['knight', 'mage', 'ranger'], worldSeed = DEFAULT_WORLD_SEED): GameState {
  const m = getRegionConfig('montaillou');
  return {
    worldSeed, mode: 'party_select', activeModal: 'none', zone: 'overworld', currentRegionId: 'montaillou',
    party: selectedClasses.slice(0, 3).map((cid, i) => createHeroFromClass(cid, Math.round(m.spawnX) + PARTY_OFFSETS[i][0], Math.round(m.spawnZ) + PARTY_OFFSETS[i][1])),
    selectedHeroIndex: 0, gold: 65,
    inventory: [
      { itemId: 'qst_parish_pass', qty: 1 }, { itemId: 'con_hearth_bread', qty: 3 },
      { itemId: 'con_rowan_tonic', qty: 2 }, { itemId: 'thr_pitch_oil', qty: 1 },
    ],
    temperedLevels: {}, discoveredRegions: ['montaillou'], cleansedHearths: [], hearthBlessings: {},
    pendingBlessingHearth: null, defeatedEnemyKeys: [], openedChestKeys: [], collectedPickupKeys: [],
    unlockedBooks: ['book_01_parish_register', 'book_13_hearth_craft'],
    discoveredClues: ['Thirty-nine hearths burn in Montaillou, yet the Parish Register lists forty.'],
    moralFlags: {}, questProgress: { mq_01_mountain_road: { status: 'active', completedObjectives: [] } },
    activeDialogueId: null, activeDialogueNodeId: null, activeShopId: null, activeWell: null, endingChoice: null,
    enemiesSlainCount: 0, seenBanterIds: [], dismissedControlsHint: false, activeSaveSlot: 1,
    combatVictorySummary: null, combat: null, settings: loadPersistedSettings(), toastMessage: null,
  };
}

class GameStateStore {
  public state: GameState = createInitialState();
  constructor() { this.applyTheme(this.state.settings.theme); }
  public hasBlessing(id: HearthBlessingId): boolean { return Object.values(this.state.hearthBlessings).includes(id); }
  public heroHasPassive(hero: HeroState, passiveId: string): boolean {
    return [hero.weaponId, hero.armorId, hero.relicId, hero.ringId].some((id) => Boolean(id && ITEM_REGISTRY[id]?.passiveId === passiveId));
  }
  public partyHasPassive(passiveId: string): boolean { return this.state.party.some((h) => this.heroHasPassive(h, passiveId)); }
  public getTemperBonus(itemId: string | null | undefined): { atk: number; def: number; hp: number; tier: number } {
    const tier = itemId ? this.state.temperedLevels[itemId] ?? 0 : 0, item = itemId ? ITEM_REGISTRY[itemId] : undefined;
    if (!item || tier <= 0) return { atk: 0, def: 0, hp: 0, tier: 0 };
    if (item.slot === 'weapon') return { atk: tier * 2, def: 0, hp: 0, tier };
    if (item.slot === 'armor') return { atk: 0, def: tier, hp: tier * 4, tier };
    return { atk: 0, def: 0, hp: 0, tier: 0 };
  }
  public getSlotKey(slot = this.state.activeSaveSlot): string { return `${SAVE_PREFIX}${slot}`; }
  public hasSavedGame(slot?: number): boolean {
    try {
      if (slot !== undefined) return !!localStorage.getItem(this.getSlotKey(slot));
      return [1, 2, 3].some((s) => !!localStorage.getItem(this.getSlotKey(s))) || !!localStorage.getItem(LEGACY_SAVE_KEY);
    } catch { return false; }
  }
  public listSaveSlots(): SaveSlotMeta[] {
    return [1, 2, 3].map((slot) => {
      try {
        const raw = localStorage.getItem(this.getSlotKey(slot));
        if (!raw) return { slot, exists: false };
        const p = JSON.parse(raw) as Partial<GameState> & { _savedAt?: string }, party = p.party ?? [];
        const avgLevel = party.length ? Math.round(party.reduce((s, h) => s + (h.level || 1), 0) / party.length) : 1;
        return {
          slot, exists: true, savedAt: p._savedAt || 'Saved',
          partyNames: party.map((h) => h.name.split(' ')[0]).join(' · '),
          regionName: p.currentRegionId || 'montaillou', avgLevel, hearths: p.cleansedHearths?.length ?? 0, gold: p.gold ?? 0,
        };
      } catch { return { slot, exists: false }; }
    });
  }
  private buildSerializable(slot: number) {
    return {
      ...this.state, activeSaveSlot: slot, activeModal: 'none' as ActiveModal, activeDialogueId: null, activeDialogueNodeId: null, activeWell: null,
      combatVictorySummary: null, combat: null, mode: (this.state.mode === 'party_select' ? 'party_select' : 'exploration') as GameMode,
      _savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }
  public autoSave(): boolean { return this.save(1, true); }
  public save(slot = this.state.activeSaveSlot, silent = false): boolean {
    try {
      if (!silent) this.state.activeSaveSlot = slot;
      const json = JSON.stringify(this.buildSerializable(slot));
      localStorage.setItem(this.getSlotKey(slot), json);
      if (slot === 1) localStorage.setItem(LEGACY_SAVE_KEY, json);
      if (silent) eventBus.emit('autosave:flash'); else this.notifyToast(`Chronicle saved to Slot ${slot}.`, 'info');
      return true;
    } catch { return false; }
  }
  private ensureWorldSeed(seed: number): void {
    const curWorld = getCachedGameData()?.world;
    if (curWorld && (curWorld.seed ?? DEFAULT_WORLD_SEED) !== seed) { regenerateWorldForSeed(seed); eventBus.emit('world:regenerated', { seed }); }
  }
  private applyLoadedState(parsed: Partial<GameState>, slot: number, saveAfterImport: boolean): boolean {
    const preservedSettings = cloneSettings(this.state.settings);
    const savedSeed = typeof parsed.worldSeed === 'number' && Number.isFinite(parsed.worldSeed) ? parsed.worldSeed : DEFAULT_WORLD_SEED;
    this.ensureWorldSeed(savedSeed);
    const prevMode = this.state.mode, base = createInitialState(undefined, savedSeed);
    this.state = {
      ...base, ...parsed, worldSeed: savedSeed, activeSaveSlot: slot, activeModal: 'none', activeDialogueId: null,
      activeDialogueNodeId: null, activeWell: null, combat: null, combatVictorySummary: null, mode: 'exploration', settings: preservedSettings,
    };
    persistSettings(preservedSettings);
    for (const h of this.state.party) {
      h.gridX = Math.round(h.gridX); h.gridZ = Math.round(h.gridZ);
      if (h.ringId === undefined) h.ringId = null;
      if (h.wellFed === undefined) h.wellFed = false;
      this.recomputeHeroStats(h);
    }
    if (saveAfterImport) this.autoSave();
    this.applyTheme(this.state.settings.theme); this.emitChange();
    if (prevMode !== 'exploration') eventBus.emit('mode:changed', { mode: 'exploration' });
    const leader = this.state.party[0], m = getRegionConfig('montaillou');
    eventBus.emit('zone:changed', { zone: this.state.zone, spawnX: leader?.gridX ?? m.spawnX, spawnZ: leader?.gridZ ?? m.spawnZ, regionId: this.state.currentRegionId });
    eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
    eventBus.emit('world:settingsChanged'); eventBus.emit('equipment:changed', {}); eventBus.emit('audio:contextChanged');
    return true;
  }
  public load(slot = this.state.activeSaveSlot): boolean {
    try {
      const raw = localStorage.getItem(this.getSlotKey(slot)) || (slot === 1 ? localStorage.getItem(LEGACY_SAVE_KEY) : null);
      return raw ? this.applyLoadedState(JSON.parse(raw) as Partial<GameState>, slot, false) : false;
    } catch { return false; }
  }
  public deleteSaveSlot(slot: number): void {
    try {
      localStorage.removeItem(this.getSlotKey(slot));
      if (slot === 1) localStorage.removeItem(LEGACY_SAVE_KEY);
      this.notifyToast(`Cleared Chronicle Slot ${slot}.`, 'info'); this.emitChange();
    } catch { /* ignore */ }
  }
  public exportSaveJson(): string { return JSON.stringify(this.buildSerializable(this.state.activeSaveSlot), null, 2); }
  public importSaveJson(raw: string): boolean {
    try {
      const parsed = JSON.parse(raw) as Partial<GameState>;
      if (!Array.isArray(parsed.party) || parsed.party.length === 0) return false;
      this.applyLoadedState(parsed, this.state.activeSaveSlot, true);
      this.notifyToast('Chronicle imported successfully!', 'quest'); return true;
    } catch { this.notifyToast('Invalid Chronicle JSON format.', 'combat'); return false; }
  }
  public rollNewWorldSeed(customSeed?: number): number {
    const nextSeed = typeof customSeed === 'number' && Number.isFinite(customSeed) && customSeed > 0 ? Math.floor(customSeed) : Math.floor(1000 + Math.random() * 89999);
    regenerateWorldForSeed(nextSeed); this.state.worldSeed = nextSeed;
    const m = getRegionConfig('montaillou');
    this.state.party.forEach((h, i) => { h.gridX = m.spawnX + (PARTY_OFFSETS[i]?.[0] ?? 0); h.gridZ = m.spawnZ + (PARTY_OFFSETS[i]?.[1] ?? 0); });
    eventBus.emit('world:regenerated', { seed: nextSeed }); this.emitChange();
    return nextSeed;
  }
  public resetNewGame(classes: HeroClassId[]): void {
    const preservedSettings = cloneSettings(this.state.settings), activeSeed = this.state.worldSeed || DEFAULT_WORLD_SEED;
    this.ensureWorldSeed(activeSeed);
    this.state = createInitialState(classes, activeSeed); this.state.settings = preservedSettings; persistSettings(preservedSettings);
    this.state.mode = 'exploration'; this.applyTheme(this.state.settings.theme); this.emitChange();
    const m = getRegionConfig('montaillou');
    eventBus.emit('mode:changed', { mode: 'exploration' });
    eventBus.emit('zone:changed', { zone: 'overworld', spawnX: m.spawnX, spawnZ: m.spawnZ, regionId: 'montaillou' });
    eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
    eventBus.emit('world:settingsChanged'); eventBus.emit('audio:contextChanged');
  }
  public setMode(mode: GameMode): void {
    if (this.state.mode === mode) return;
    if (mode !== 'combat') this.state.combat = null;
    this.state.mode = mode; this.emitChange(); eventBus.emit('mode:changed', { mode }); eventBus.emit('audio:contextChanged');
  }
  public setModal(modal: ActiveModal): void {
    this.state.activeModal = this.state.activeModal === modal ? 'none' : modal;
    this.emitChange(); eventBus.emit('modal:changed', { modal: this.state.activeModal });
  }
  public closeModal(): void {
    if (this.state.activeModal === 'none') return;
    this.state.activeModal = 'none'; this.state.activeShopId = null; this.state.activeWell = null; this.state.combatVictorySummary = null;
    this.emitChange(); eventBus.emit('modal:changed', { modal: 'none' });
  }
  public openShop(shopId: ShopId): void {
    this.state.activeShopId = shopId; this.state.activeModal = 'shop';
    this.emitChange(); eventBus.emit('modal:changed', { modal: 'shop' });
  }
  public openWell(well: WellTarget): void {
    this.state.activeWell = well; this.state.activeModal = 'well';
    this.emitChange(); eventBus.emit('modal:changed', { modal: 'well' });
  }
  public getWellDrinkHeal(hero: HeroState): number {
    return Math.round(Math.max(10, Math.round(hero.maxHp * 0.35)) * (this.hasBlessing('benediction') ? 1.25 : 1.0));
  }
  public runWellAction(actionId: string, heroIndex = this.state.selectedHeroIndex): boolean {
    const well = this.state.activeWell, hero = this.state.party[heroIndex];
    if (!well || !hero) return false;
    const act = WELL_ACTIONS.find((a) => a.id === actionId && (!a.isAvailable || a.isAvailable(hero, well)));
    if (!act) return false;
    if (act.closeOnRun !== false) this.closeModal();
    act.run(this, heroIndex, well);
    return true;
  }
  public showCombatVictorySummary(summary: CombatVictorySummary): void {
    this.state.combatVictorySummary = summary; this.state.activeModal = 'combat_victory';
    this.autoSave(); this.emitChange(); eventBus.emit('modal:changed', { modal: 'combat_victory' });
  }
  public claimVictoryLoot(lootIndex: number, action: 'take' | 'equip', heroIndex = this.state.selectedHeroIndex): boolean {
    const sum = this.state.combatVictorySummary, itemId = sum?.lootItemIds[lootIndex], item = itemId ? ITEM_REGISTRY[itemId] : undefined;
    if (!sum || !itemId || !item) return false;
    if (action === 'equip' && !this.equipItem(itemId, heroIndex)) return false;
    sum.lootItemIds.splice(lootIndex, 1);
    if (action === 'take') this.notifyToast(`Took ${item.name} into satchel.`, 'info');
    this.emitChange(); return true;
  }
  public buyItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId];
    if (!item) return false;
    if (this.state.gold < item.value) { this.notifyToast(`Need ${item.value}g (you have ${this.state.gold}g).`, 'info'); return false; }
    this.state.gold -= item.value; this.addItem(itemId, 1); this.notifyToast(`Purchased ${item.name} for ${item.value}g.`, 'quest');
    return true;
  }
  public sellItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId];
    if (!item || item.slot === 'quest' || item.value <= 0 || !this.consumeItem(itemId, 1)) return false;
    const price = Math.max(1, Math.floor(item.value * 0.5));
    this.state.gold += price; this.notifyToast(`Sold ${item.name} for +${price}g.`, 'info'); this.emitChange();
    return true;
  }
  public sellAllSurplusCommonGear(): number {
    let earned = 0, count = 0;
    this.state.inventory = this.state.inventory.filter((entry) => {
      const it = ITEM_REGISTRY[entry.itemId];
      if (!it || it.rarity !== 'common' || (it.slot !== 'weapon' && it.slot !== 'armor') || it.value <= 0) return true;
      earned += Math.max(1, Math.floor(it.value * 0.5)) * entry.qty; count += entry.qty; return false;
    });
    if (count > 0) { this.state.gold += earned; this.notifyToast(`Sold ${count} surplus common gear item(s) for +${earned}g!`, 'quest'); this.emitChange(); }
    else this.notifyToast('No surplus common gear in satchel.', 'info');
    return earned;
  }
  public temperItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId];
    if (!item || (item.slot !== 'weapon' && item.slot !== 'armor')) return false;
    const cur = this.state.temperedLevels[itemId] ?? 0;
    if (cur >= 3) { this.notifyToast(`${item.name} is already +3 Hearth-Blessed!`, 'info'); return false; }
    const nextTier = cur + 1;
    const req = [
      { gold: 60, mat: null as string | null, need: 0, name: 'Steel-Tempered' },
      { gold: 140, mat: 'mat_roman_silver_ore', need: 2, name: 'Silver-Inlaid' },
      { gold: 260, mat: 'mat_black_hearth_ember', need: 1, name: 'Hearth-Blessed' },
    ][nextTier - 1];
    if (this.state.gold < req.gold) { this.notifyToast(`Tempering +${nextTier} requires ${req.gold}g.`, 'info'); return false; }
    if (req.mat && this.getItemQty(req.mat) < req.need) { this.notifyToast(`Need ${req.need}× ${ITEM_REGISTRY[req.mat]?.name} for +${nextTier} Tempering!`, 'info'); return false; }
    this.state.gold -= req.gold;
    if (req.mat) this.consumeItem(req.mat, req.need);
    this.state.temperedLevels[itemId] = nextTier;
    this.state.party.forEach((h) => this.recomputeHeroStats(h));
    this.notifyToast(`Forged ${item.name} +${nextTier} (${req.name})!`, 'quest');
    eventBus.emit('equipment:changed', {}); this.emitChange(); return true;
  }
  public brewRecipe(recipeId: string): boolean {
    const rec = BREW_RECIPES.find((r) => r.id === recipeId);
    if (!rec) return false;
    if (this.state.gold < rec.goldCost) { this.notifyToast(`Need ${rec.goldCost}g to brew.`, 'info'); return false; }
    for (const m of rec.materials) if (this.getItemQty(m.itemId) < m.qty) { this.notifyToast(`Missing ${m.qty}× ${ITEM_REGISTRY[m.itemId]?.name}.`, 'info'); return false; }
    this.state.gold -= rec.goldCost;
    for (const m of rec.materials) this.consumeItem(m.itemId, m.qty);
    this.addItem(rec.resultItemId, rec.qty); this.notifyToast(`Brewed ${rec.qty}× ${ITEM_REGISTRY[rec.resultItemId]?.name}!`, 'quest');
    return true;
  }
  public buyTavernFeast(): boolean {
    if (this.state.gold < 25) { this.notifyToast('Pyrenean Hearth-Feast costs 25g.', 'info'); return false; }
    this.state.gold -= 25;
    for (const hero of this.state.party) { hero.wellFed = true; this.recomputeHeroStats(hero); hero.hp = hero.maxHp; hero.cooldowns = {}; }
    this.notifyToast('Pyrenean Hearth-Feast served! Full HP + Well-Fed (+6 Max HP, +1 ATK)!', 'quest'); this.emitChange(); return true;
  }
  public getItemQty(itemId: string): number { return this.state.inventory.find((e) => e.itemId === itemId)?.qty ?? 0; }
  public consumeItem(itemId: string, qty = 1): boolean {
    const entry = this.state.inventory.find((e) => e.itemId === itemId && e.qty >= qty);
    if (!entry) return false;
    entry.qty -= qty;
    if (entry.qty <= 0) this.state.inventory = this.state.inventory.filter((e) => e.itemId !== itemId);
    this.emitChange(); return true;
  }
  public triggerVictory(): void {
    this.unlockBook('book_22_epilogue_decree', 'Charter of the Restored Valley');
    this.state.activeModal = 'victory'; this.autoSave(); this.emitChange(); eventBus.emit('modal:changed', { modal: 'victory' });
  }
  public chooseEnding(choice: 'rekindle' | 'black_ember'): void {
    this.state.endingChoice = choice;
    this.unlockBook('book_22_epilogue_decree', 'Charter of the Restored Valley');
    this.addClue(choice === 'rekindle' ? 'The Seven Hearths burn warm and pure once more across Montaillou.' : 'You claimed the Black Ember, bending the Pyrenean ley-lines to your company’s will.');
    this.autoSave(); this.emitChange();
  }
  public chooseHearthBlessing(hearthNumber: number, blessingId: HearthBlessingId): void {
    this.state.hearthBlessings[hearthNumber] = blessingId; this.state.pendingBlessingHearth = null;
    this.state.party.forEach((h) => { this.recomputeHeroStats(h); if (blessingId === 'harvest_vigor') h.hp = Math.min(h.maxHp, h.hp + 8); });
    const opt = HEARTH_BLESSING_CHOICES[hearthNumber]?.options.find((o) => o.id === blessingId);
    this.notifyToast(`Permanent Hearth Blessing Unlocked: ${opt?.name ?? blessingId}!`, 'quest');
    this.closeModal(); this.autoSave();
  }
  public recordMoralChoice(flagKey: string, value: string, rewardItemId?: string): void {
    if (this.state.moralFlags[flagKey]) return;
    this.state.moralFlags[flagKey] = value;
    if (rewardItemId && ITEM_REGISTRY[rewardItemId]) { this.addItem(rewardItemId, 1); this.notifyToast(`Choice Reward: ${ITEM_REGISTRY[rewardItemId].name}!`, 'quest'); }
    this.emitChange();
  }
  public selectHero(index: number): void { if (index >= 0 && index < this.state.party.length) { this.state.selectedHeroIndex = index; this.emitChange(); } }
  public selectLightingPreset(preset: LightingPreset, opts?: { silentUi?: boolean }): void {
    const def = getLightingPresetDef(preset);
    this.updateSettings({ lighting: def.id, lightingCustom: clonePresetSliders(def.id), lightingCustomized: false, ...(def.suggestGrid !== undefined ? { showGrid: def.suggestGrid } : {}) }, opts);
    eventBus.emit('lighting:changed', { lighting: def.id });
  }
  public updateCustomLighting(patch: Partial<CustomLightingSettings>, opts?: { silentUi?: boolean }): void {
    this.updateSettings({ lightingCustom: { ...this.state.settings.lightingCustom, ...patch }, lightingCustomized: true }, opts);
    eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
  }
  public resetLightingToPreset(): void { this.selectLightingPreset(this.state.settings.lighting); }
  public toggleMusicMute(): void {
    const cur = this.state.settings;
    this.updateSettings(cur.musicMuted ? { musicMuted: false, musicVolume: cur.musicVolume <= 0.01 ? 0.5 : cur.musicVolume } : { musicMuted: true });
  }
  public updateSettings(patch: Partial<GameSettings>, opts?: { silentUi?: boolean }): void {
    const prev = this.state.settings;
    const next: GameSettings = { ...prev, ...patch, lightingCustom: patch.lightingCustom ? { ...patch.lightingCustom } : { ...prev.lightingCustom } };
    this.state.settings = next; persistSettings(next);
    if (patch.theme !== undefined && patch.theme !== prev.theme) { this.applyTheme(patch.theme); eventBus.emit('theme:changed', { theme: patch.theme }); }
    if ((patch.lighting !== undefined && patch.lighting !== prev.lighting) || patch.lightingCustom !== undefined) eventBus.emit('lighting:changed', { lighting: next.lighting });
    const changed = (keys: Array<keyof GameSettings>) => keys.some((k) => patch[k] !== undefined && patch[k] !== prev[k]);
    if (changed(['graphicsQuality', 'showGrid', 'showMovementPath', 'snowFlurries', 'streetView', 'highQualityShadows', 'cameraFollowOnMove'])) eventBus.emit('world:settingsChanged');
    if (changed(['musicVolume', 'sfxVolume', 'musicMuted', 'ambientAudio', 'autoRegionMusic', 'preferredTrackOverride', 'lighting'])) eventBus.emit('audio:contextChanged');
    if (!opts?.silentUi) this.emitChange();
  }
  public applyTheme(theme: UIThemeId): void { if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme; }
  public setRegion(regionId: string, regionName: string): void {
    if (this.state.currentRegionId === regionId) return;
    this.state.currentRegionId = regionId;
    if (!this.state.discoveredRegions.includes(regionId)) { this.state.discoveredRegions.push(regionId); this.notifyToast(`Discovered: ${regionName}`, 'info'); }
    this.autoSave(); this.emitChange(); eventBus.emit('region:changed', { regionId, regionName }); eventBus.emit('audio:contextChanged');
  }
  public setZone(zone: ZoneId, spawnX: number, spawnZ: number, regionId?: string): void {
    this.state.zone = zone;
    if (regionId) { this.state.currentRegionId = regionId; if (!this.state.discoveredRegions.includes(regionId)) this.state.discoveredRegions.push(regionId); }
    this.state.party.forEach((h, i) => { h.gridX = spawnX + (PARTY_OFFSETS[i]?.[0] ?? 0); h.gridZ = spawnZ + (PARTY_OFFSETS[i]?.[1] ?? 0); });
    this.autoSave(); this.emitChange(); eventBus.emit('zone:changed', { zone, spawnX, spawnZ, regionId }); eventBus.emit('audio:contextChanged');
  }
  public addItem(itemId: string, qty = 1): void {
    const existing = this.state.inventory.find((e) => e.itemId === itemId);
    if (existing) existing.qty += qty; else this.state.inventory.push({ itemId, qty });
    this.emitChange();
  }
  public useConsumable(itemId: string, heroIndex: number): boolean {
    const item = ITEM_REGISTRY[itemId], hero = this.state.party[heroIndex];
    if (!item || item.slot !== 'consumable' || !hero || !this.consumeItem(itemId, 1)) return false;
    const heal = Math.round((item.healHp ?? 15) * (this.hasBlessing('benediction') ? 1.25 : 1.0));
    hero.hp = Math.min(hero.maxHp, hero.hp + heal);
    this.notifyToast(`${hero.name} restored +${heal} HP.`, 'info'); eventBus.emit('item:used', { itemId, heroIndex }); this.emitChange(); return true;
  }
  public equipItem(itemId: string, heroIndex: number): boolean {
    const item = ITEM_REGISTRY[itemId], hero = this.state.party[heroIndex];
    if (!item || !hero || !['weapon', 'armor', 'relic', 'ring'].includes(item.slot) || !this.consumeItem(itemId, 1)) return false;
    const key = (item.slot + 'Id') as 'weaponId' | 'armorId' | 'relicId' | 'ringId', prevId = hero[key];
    if (prevId) this.addItem(prevId, 1);
    (hero as unknown as Record<string, string | null>)[key] = itemId;
    this.recomputeHeroStats(hero); this.notifyToast(`${hero.name} equipped ${item.name}.`, 'info');
    eventBus.emit('equipment:changed', { heroIndex }); this.emitChange(); return true;
  }
  public unequipItem(slot: 'relic' | 'ring', heroIndex: number): boolean {
    const hero = this.state.party[heroIndex], key = (slot + 'Id') as 'relicId' | 'ringId', prevId = hero?.[key];
    if (!hero || !prevId) return false;
    hero[key] = null; this.addItem(prevId, 1); this.recomputeHeroStats(hero);
    this.notifyToast(`${hero.name} unequipped ${ITEM_REGISTRY[prevId]?.name ?? 'item'}.`, 'info');
    this.emitChange(); return true;
  }
  public recomputeHeroStats(hero: HeroState): void {
    const def = HERO_CLASSES[hero.classId];
    const gear = [hero.weaponId, hero.armorId, hero.relicId, hero.ringId].map((id) => (id ? ITEM_REGISTRY[id] : undefined));
    const sum = (k: 'hpBonus' | 'atkBonus' | 'defBonus' | 'moveBonus') => gear.reduce((a, g) => a + (g?.[k] ?? 0), 0);
    const wTemp = this.getTemperBonus(hero.weaponId), aTemp = this.getTemperBonus(hero.armorId);
    hero.maxHp = def.baseHp + (hero.level - 1) * 6 + (hero.wellFed ? 6 : 0) + (this.hasBlessing('harvest_vigor') ? 8 : 0) + sum('hpBonus') + aTemp.hp;
    hero.hp = Math.min(hero.hp, hero.maxHp);
    hero.attackBonus = def.baseAtk + Math.floor((hero.level - 1) * 1.5) + (hero.wellFed ? 1 : 0) + sum('atkBonus') + wTemp.atk;
    hero.defense = def.baseDef + (this.hasBlessing('iron_reap') ? 1 : 0) + sum('defBonus') + aTemp.def;
    hero.moveRange = def.baseMove + sum('moveBonus');
  }
  public grantXpAndGold(xp: number, gold: number): Array<{ heroName: string; newLevel: number }> {
    this.state.gold += Math.round(gold * (this.hasBlessing('prospectors_eye') ? 1.35 : 1.0));
    const levelUps: Array<{ heroName: string; newLevel: number }> = [];
    for (const hero of this.state.party) {
      hero.xp += xp;
      const threshold = hero.level * 120;
      if (hero.xp >= threshold && hero.level < 5) {
        hero.xp -= threshold; hero.level += 1; this.recomputeHeroStats(hero); hero.hp = hero.maxHp;
        levelUps.push({ heroName: hero.name, newLevel: hero.level }); this.notifyToast(`⭐ ${hero.name} reached Level ${hero.level}!`, 'quest');
      }
    }
    this.emitChange(); return levelUps;
  }
  public restAtCamp(): void {
    for (const hero of this.state.party) { hero.wellFed = false; this.recomputeHeroStats(hero); hero.hp = hero.maxHp; hero.cooldowns = {}; }
    if (this.hasBlessing('trail_craft')) { this.addItem('con_rowan_tonic', 1); this.notifyToast('Rested by the hearth! Trail-Craft brewed +1 free Rowan Tonic.', 'quest'); }
    else this.notifyToast('The party rested by the hearth. All HP & skills restored.', 'info');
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
    this.state.discoveredClues.push(clueText); this.notifyToast(`🔍 New Clue: ${clueText.slice(0, 68)}`, 'clue'); this.emitChange();
  }
  public isCryptUnlocked(): boolean { return this.state.cleansedHearths.length >= 7; }
  public cleanseHearth(hearthNumber: number): void {
    if (this.state.cleansedHearths.includes(hearthNumber)) return;
    this.state.cleansedHearths.push(hearthNumber); this.grantXpAndGold(95, 40);
    if (hearthNumber === 4 || hearthNumber === 7) this.addItem('mat_black_hearth_ember', 1);
    if (this.state.cleansedHearths.length >= 7) {
      this.notifyToast('🔥 All 7 Hearth-Stones cleansed! The ley-lines converge behind Château de Montaillou — the hidden Sunken Crypt has unsealed!', 'quest');
      eventBus.emit('crypt:unsealed');
    } else this.notifyToast(`🔥 Hearth-Stone #${hearthNumber} Cleansed! (${this.state.cleansedHearths.length}/7)`, 'quest');
    eventBus.emit('hearth:cleansed', { hearthNumber });
    if (HEARTH_BLESSING_CHOICES[hearthNumber]) {
      this.state.pendingBlessingHearth = hearthNumber; this.state.activeModal = 'blessing'; eventBus.emit('modal:changed', { modal: 'blessing' });
    }
    this.autoSave(); this.emitChange();
  }
  public notifyToast(text: string, tone: 'info' | 'clue' | 'combat' | 'quest' = 'info'): void { this.state.toastMessage = text; eventBus.emit('toast', { text, tone }); }
  public emitChange(): void { eventBus.emit('state:changed'); }
}

export interface WellActionDef {
  id: string; icon: string; closeOnRun?: boolean;
  label: (hero: HeroState, well: WellTarget) => string;
  detail: (hero: HeroState, well: WellTarget) => string;
  isAvailable?: (hero: HeroState, well: WellTarget) => boolean;
  run: (store: GameStateStore, heroIndex: number, well: WellTarget) => void;
}

export const WELL_ACTIONS: WellActionDef[] = [
  {
    id: 'drink', icon: '💧', closeOnRun: true,
    label: (hero) => `Drink Cold Spring Water (${hero.name})`,
    detail: (hero) => {
      const pot = gameStore.getWellDrinkHeal(hero), miss = Math.max(0, hero.maxHp - hero.hp);
      return miss > 0 ? `Restores +${Math.min(pot, miss)} HP (${hero.hp}/${hero.maxHp} HP)` : `Full Vigor (${hero.hp}/${hero.maxHp} HP) — take a cool, refreshing draught`;
    },
    run: (store, heroIndex, well) => {
      const hero = store.state.party[heroIndex]; if (!hero) return;
      const healed = Math.min(Math.max(0, hero.maxHp - hero.hp), store.getWellDrinkHeal(hero));
      hero.hp += healed;
      eventBus.emit('well:action', { actionId: 'drink', heroIndex, well });
      store.notifyToast(healed > 0 ? `💧 ${hero.name} drinks cold spring water from the ${well.label} (+${healed} HP)!` : `💧 ${hero.name} drinks deeply from the ${well.label} — cold, pure mountain water!`, 'info');
      store.emitChange();
    },
  },
];

export const gameStore = new GameStateStore();
