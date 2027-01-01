import { HERO_CLASSES } from '../data/classes';
import { ARMOR_EQUIP_SLOTS, ARMOR_SET_DEFS, BAG_GRID_SLOTS, BREW_RECIPES, getHeroEquippedIds, getHeroSlotId, HEARTH_BLESSING_CHOICES, isArmorSlot, isEquipSlot, ITEM_REGISTRY, setHeroSlotId } from '../data/items';
import { clonePresetSliders, getLightingPresetDef } from '../data/lightingPresets';
import { CRAFT_RECIPES, getProfessionXpThreshold, isNightCurfew } from '../data/professions';
import { getPoiCardActions } from '../data/poiMechanics';
import { DUNGEON_PARENT_REGION, getRegionConfig, isDungeonZone } from '../data/regions';
import { VALID_GROUND_PRESETS, VALID_SURFACE_STYLES } from '../engine/GroundTextureStyles';
import { clampCliffParams, cloneCliffPresetParams, VALID_CLIFF_PRESETS, VALID_MOUNTAIN_MODES, VALID_ROCK_STYLES } from '../engine/ProceduralCliffBuilder';
import { clampTreeParams, cloneTreePresetParams, VALID_TREE_PRESETS } from '../engine/TreeTextureStyles';
import { clampWaterParams, cloneWaterPresetParams, VALID_WATER_PRESETS } from '../engine/WaterStyles';
import { getZonePhysics } from '../world/WorldPhysics';
import { CANONICAL_WORLD_SEED, DEFAULT_WORLD_SEED } from '../world/worldMath';
import { getCachedGameData } from './dataLoader';
import { eventBus } from './eventBus';
import type {
  ActiveModal, CliffGeneratorParams, CliffRockPreset, CombatVictorySummary, CustomLightingSettings, EquipSlot, GameLanguage, GameMode, GameSettings, GameState,
  GroundGrassStyle, GroundPavedStyle, GroundRoadStyle, GroundRockStyle, GroundTexturePreset,
  HearthBlessingId, HeroClassId, HeroState, HudDockSlot, HudGroupId, HudWidgetPlacement, LightingPreset, LootContainerState, MountainRockMode, OstalId, PoiTarget, ProfessionId, RockVisualStyle, SaveSlotMeta, ShopId, TreeStyleParams, TreeStylePreset, UIThemeId, UIWorkspaceLayout, WaterStyleParams, WaterStylePreset, WellTarget, WindowDockSlot, WindowLayoutState, WindowPanelId, WorldZoneData, ZoneId,
} from './types';
export const WINDOW_PANEL_IDS: readonly WindowPanelId[] = ['bag', 'loot', 'journal', 'map', 'settings', 'camp', 'shop'];
const WINDOW_PANEL_SET = new Set<string>(WINDOW_PANEL_IDS);
export const isWindowPanel = (modal: ActiveModal): modal is WindowPanelId => WINDOW_PANEL_SET.has(modal);
export const VALID_WINDOW_DOCKS = new Set<WindowDockSlot>(['float', 'center', 'left', 'right', 'top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'left-top', 'left-bottom', 'right-top', 'right-bottom']);
export const HUD_GROUP_IDS: readonly HudGroupId[] = ['region', 'quest', 'status', 'party', 'actions', 'notifications'];
export const VALID_HUD_DOCKS = new Set<HudDockSlot>(['top-left', 'top-center', 'top-right', 'left-center', 'right-center', 'bottom-left', 'bottom-center', 'bottom-right', 'free']);
export const DEFAULT_UI_LAYOUT: UIWorkspaceLayout = {
  windows: {},
  hud: {
    region: { zone: 'top-left' }, quest: { zone: 'top-right' }, status: { zone: 'top-right' },
    party: { zone: 'bottom-left' }, actions: { zone: 'bottom-right' }, notifications: { zone: 'bottom-center' },
  },
};
const cloneUiLayout = (l: UIWorkspaceLayout): UIWorkspaceLayout => ({
  windows: Object.fromEntries(Object.entries(l.windows ?? {}).map(([k, v]) => [k, v ? { ...v } : v])) as UIWorkspaceLayout['windows'],
  hud: Object.fromEntries(HUD_GROUP_IDS.map((id) => [id, { ...(l.hud?.[id] ?? DEFAULT_UI_LAYOUT.hud[id]) }])) as UIWorkspaceLayout['hud'],
});
function normalizeUiLayout(raw?: Partial<UIWorkspaceLayout>): UIWorkspaceLayout {
  const out = cloneUiLayout(DEFAULT_UI_LAYOUT);
  if (!raw) return out;
  if (raw.windows && typeof raw.windows === 'object') {
    for (const id of WINDOW_PANEL_IDS) {
      const w = raw.windows[id];
      if (!w || typeof w !== 'object') continue;
      const dock = VALID_WINDOW_DOCKS.has(w.dock) ? w.dock : 'float';
      out.windows[id] = {
        dock, x: Number.isFinite(w.x) ? w.x : 0.12, y: Number.isFinite(w.y) ? w.y : 0.12,
        w: Number.isFinite(w.w) ? Math.max(280, Math.min(1600, w.w)) : 520, h: Number.isFinite(w.h) ? Math.max(220, Math.min(1200, w.h)) : 460,
        pinned: Boolean(w.pinned), collapsed: Boolean(w.collapsed),
      };
    }
  }
  if (raw.hud && typeof raw.hud === 'object') {
    for (const id of HUD_GROUP_IDS) {
      const h = raw.hud[id];
      if (!h || typeof h !== 'object') continue;
      const zone = VALID_HUD_DOCKS.has(h.zone) ? h.zone : DEFAULT_UI_LAYOUT.hud[id].zone;
      out.hud[id] = zone === 'free'
        ? { zone, xPct: Math.max(0.01, Math.min(0.95, Number.isFinite(h.xPct) ? h.xPct! : 0.5)), yPct: Math.max(0.01, Math.min(0.95, Number.isFinite(h.yPct) ? h.yPct! : 0.5)) }
        : { zone };
    }
  }
  return out;
}
export function resolveDungeonEntranceExit(ow: WorldZoneData | undefined, dungeonZone: ZoneId): { x: number; z: number; parentRegion: string } {
  const parentRegion = DUNGEON_PARENT_REGION[dungeonZone] ?? 'montaillou';
  if (!ow) {
    const cfg = getRegionConfig(parentRegion);
    return { x: Math.round(cfg.spawnX), z: Math.round(cfg.spawnZ), parentRegion };
  }
  const anchors = ow.poiAnchors;
  const fb = dungeonZone === 'dungeon_mines' ? anchors?.mineExit : dungeonZone === 'dungeon_crypt' ? anchors?.cryptExit : undefined;
  if (fb) return { x: Math.round(fb[0]), z: Math.round(fb[1]), parentRegion };
  const portal = ow.instances.find((i) => i.region === parentRegion && ((i.label || '').toLowerCase().includes('(dungeon)') || i.asset === 'terrain_mine_entrance' || (dungeonZone === 'dungeon_crypt' && i.asset === 'kit_cliff_crypt_grate')));
  const phys = getZonePhysics(ow);
  if (portal) {
    const pt = phys.findNearestWalkablePoint(Math.round(portal.x + Math.sin(portal.yaw) * 3.6), Math.round(portal.z + Math.cos(portal.yaw) * 3.6), 5);
    return { x: pt.x, z: pt.z, parentRegion };
  }
  const m = anchors?.montaillouSpawn ?? [168, 65];
  const pt = phys.findNearestWalkablePoint(m[0], m[1], 5);
  return { x: pt.x, z: pt.z, parentRegion };
}
export const BASE_OOC_HP_REGEN = 0.20;
export const XP_THRESHOLDS = [0, 180, 380, 640, 960] as const;
export const getXpForNextLevel = (level: number): number => XP_THRESHOLDS[level] ?? level * 240;
const SAVE_PREFIX = 'montaillou_chronicle_slot_', LEGACY_SAVE_KEY = 'montaillou_chronicle_save_v1', SETTINGS_KEY = 'montaillou_settings_v1';
const PARTY_OFFSETS: Array<[number, number]> = [[0, 0], [-1, 1], [1, 1]];
export const DEFAULT_SETTINGS: GameSettings = {
  theme: 'obsidian', language: 'en', musicVolume: 0.65, sfxVolume: 0.7, musicMuted: false,
  autoRegionMusic: true, ambientAudio: true, preferredTrackOverride: null,
  lighting: 'tabletop', lightingCustom: clonePresetSliders('tabletop'), lightingCustomized: false,
  groundTexturePreset: 'autumn_ochre', groundGrassStyle: 'preset', groundRoadStyle: 'preset',
  groundPavedStyle: 'default', groundRockStyle: 'preset', groundMicroDetail: 1.0, groundDefaultsV: 2,
  rockStyle: 'textured_limestone', mountainRockMode: 'style', rockDefaultsV: 2,
  cliffPreset: 'auto_regional', cliffParams: cloneCliffPresetParams('auto_regional'), cliffCustomized: false,
  waterPreset: 'dark_age_slate', waterParams: cloneWaterPresetParams('dark_age_slate'), waterCustomized: false, waterDefaultsV: 2,
  treePreset: 'pyrenean_pine_oak', treeParams: cloneTreePresetParams('pyrenean_pine_oak'), treeCustomized: false, treeDefaultsV: 2,
  showGrid: true, showMovementPath: true, streetView: false, highQualityShadows: true, cameraFollowOnMove: true,
  graphicsQuality: 'balanced', hideCooldownAbilities: false, snowFlurries: true, uiLayout: cloneUiLayout(DEFAULT_UI_LAYOUT),
};
function normalizeSettings(parsed?: Partial<GameSettings>): GameSettings {
  if (!parsed) return { ...DEFAULT_SETTINGS, lightingCustom: clonePresetSliders(DEFAULT_SETTINGS.lighting), cliffParams: cloneCliffPresetParams(DEFAULT_SETTINGS.cliffPreset), waterParams: cloneWaterPresetParams(DEFAULT_SETTINGS.waterPreset), treeParams: cloneTreePresetParams(DEFAULT_SETTINGS.treePreset), uiLayout: cloneUiLayout(DEFAULT_UI_LAYOUT) };
  const legacyUntouched = parsed.lightingCustom === undefined && parsed.lighting === 'golden';
  const lighting: LightingPreset = legacyUntouched ? 'tabletop' : getLightingPresetDef(parsed.lighting ?? 'tabletop').id;
  const presetSliders = clonePresetSliders(lighting);
  const legacyGroundUntouched = !parsed.groundDefaultsV
    && (!parsed.groundTexturePreset || parsed.groundTexturePreset === 'default')
    && (!parsed.groundGrassStyle || parsed.groundGrassStyle === 'preset') && (!parsed.groundRoadStyle || parsed.groundRoadStyle === 'preset')
    && (!parsed.groundPavedStyle || parsed.groundPavedStyle === 'preset') && (!parsed.groundRockStyle || parsed.groundRockStyle === 'preset');
  const gPreset: GroundTexturePreset = legacyGroundUntouched ? 'autumn_ochre'
    : VALID_GROUND_PRESETS.has(parsed.groundTexturePreset ?? '') ? (parsed.groundTexturePreset as GroundTexturePreset) : DEFAULT_SETTINGS.groundTexturePreset;
  const gGrass: GroundGrassStyle = VALID_SURFACE_STYLES.groundGrassStyle.has(parsed.groundGrassStyle ?? '') ? (parsed.groundGrassStyle as GroundGrassStyle) : 'preset';
  const gRoad: GroundRoadStyle = VALID_SURFACE_STYLES.groundRoadStyle.has(parsed.groundRoadStyle ?? '') ? (parsed.groundRoadStyle as GroundRoadStyle) : 'preset';
  const gPaved: GroundPavedStyle = legacyGroundUntouched ? 'default'
    : VALID_SURFACE_STYLES.groundPavedStyle.has(parsed.groundPavedStyle ?? '') ? (parsed.groundPavedStyle as GroundPavedStyle) : (parsed.groundTexturePreset ? 'preset' : DEFAULT_SETTINGS.groundPavedStyle);
  const gRock: GroundRockStyle = VALID_SURFACE_STYLES.groundRockStyle.has(parsed.groundRockStyle ?? '') ? (parsed.groundRockStyle as GroundRockStyle) : 'preset';
  const rawMicro = parsed.groundMicroDetail;
  const groundMicroDetail = typeof rawMicro === 'number' && Number.isFinite(rawMicro) ? Math.max(0, Math.min(1.6, rawMicro)) : 1.0;
  const legacyRockUntouched = !parsed.rockDefaultsV && (!parsed.rockStyle || parsed.rockStyle === 'classic') && !parsed.cliffCustomized && (!parsed.cliffPreset || parsed.cliffPreset === 'auto_regional');
  const rockStyle: RockVisualStyle = legacyRockUntouched ? 'textured_limestone'
    : VALID_ROCK_STYLES.has(parsed.rockStyle ?? '') ? (parsed.rockStyle as RockVisualStyle) : 'textured_limestone';
  const mountainRockMode: MountainRockMode = VALID_MOUNTAIN_MODES.has(parsed.mountainRockMode ?? '') ? (parsed.mountainRockMode as MountainRockMode) : 'style';
  const cliffPreset: CliffRockPreset = VALID_CLIFF_PRESETS.has(parsed.cliffPreset ?? '') ? (parsed.cliffPreset as CliffRockPreset) : 'auto_regional';
  const cliffParams = clampCliffParams(parsed.cliffParams, cloneCliffPresetParams(cliffPreset));
  const legacyWaterUntouched = !parsed.waterDefaultsV && (!parsed.waterPreset || parsed.waterPreset === 'classic') && !parsed.waterCustomized;
  const waterPreset: WaterStylePreset = legacyWaterUntouched ? 'dark_age_slate'
    : VALID_WATER_PRESETS.has(parsed.waterPreset ?? '') ? (parsed.waterPreset as WaterStylePreset) : 'dark_age_slate';
  const waterParams = legacyWaterUntouched ? cloneWaterPresetParams('dark_age_slate') : clampWaterParams(parsed.waterParams, cloneWaterPresetParams(waterPreset));
  const legacyTreeUntouched = !parsed.treeDefaultsV && (!parsed.treePreset || parsed.treePreset === 'classic') && !parsed.treeCustomized;
  const treePreset: TreeStylePreset = legacyTreeUntouched ? 'pyrenean_pine_oak'
    : VALID_TREE_PRESETS.has(parsed.treePreset ?? '') ? (parsed.treePreset as TreeStylePreset) : 'pyrenean_pine_oak';
  const treeParams = legacyTreeUntouched ? cloneTreePresetParams('pyrenean_pine_oak') : clampTreeParams(parsed.treeParams, cloneTreePresetParams(treePreset));
  const language: GameLanguage = parsed.language === 'enm' || parsed.language === 'oci' || parsed.language === 'nl' ? parsed.language : 'en';
  return {
    ...DEFAULT_SETTINGS, ...parsed, language, lighting,
    groundTexturePreset: gPreset, groundGrassStyle: gGrass, groundRoadStyle: gRoad,
    groundPavedStyle: gPaved, groundRockStyle: gRock, groundMicroDetail, groundDefaultsV: 2,
    rockStyle, mountainRockMode, cliffPreset, cliffParams, cliffCustomized: Boolean(parsed.cliffCustomized && parsed.cliffParams), rockDefaultsV: 2,
    waterPreset, waterParams, waterCustomized: legacyWaterUntouched ? false : Boolean(parsed.waterCustomized && parsed.waterParams), waterDefaultsV: 2,
    treePreset, treeParams, treeCustomized: legacyTreeUntouched ? false : Boolean(parsed.treeCustomized && parsed.treeParams), treeDefaultsV: 2,
    lightingCustom: parsed.lightingCustom ? { ...presetSliders, ...parsed.lightingCustom } : presetSliders,
    lightingCustomized: Boolean(parsed.lightingCustomized && parsed.lightingCustom),
    uiLayout: normalizeUiLayout(parsed.uiLayout),
  };
}
const cloneSettings = (s: GameSettings): GameSettings => ({
  ...s, lightingCustom: { ...s.lightingCustom }, cliffParams: { ...s.cliffParams }, waterParams: { ...s.waterParams }, treeParams: { ...s.treeParams }, uiLayout: cloneUiLayout(s.uiLayout),
});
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
  const def = HERO_CLASSES[classId], setItems = ARMOR_SET_DEFS[def.startingArmorSet]?.items;
  const hero: HeroState = {
    classId, name: def.name, title: def.title, classTag: def.classTag, modelAsset: def.modelAsset, accentColor: def.accentColor,
    level: 1, xp: 0, maxHp: def.baseHp, hp: def.baseHp, hpRegen: BASE_OOC_HP_REGEN, moveRange: def.baseMove,
    attackBonus: def.baseAtk, defense: def.baseDef,
    weaponId: def.startingWeapon,
    headId: setItems?.head ?? '', torsoId: setItems?.torso ?? '', cloakId: setItems?.cloak ?? '',
    glovesId: setItems?.gloves ?? '', legsId: setItems?.legs ?? '', bootsId: setItems?.boots ?? '',
    relicId: null, ringId: null, wellFed: false, cooldowns: {}, gridX: spawnX, gridZ: spawnZ,
  };
  const gear = getHeroEquippedIds(hero).map((id) => ITEM_REGISTRY[id]);
  const sum = (k: 'hpBonus' | 'atkBonus' | 'defBonus' | 'moveBonus' | 'hpRegen') => gear.reduce((a, g) => a + (g?.[k] ?? 0), 0);
  hero.maxHp = def.baseHp + sum('hpBonus'); hero.hp = hero.maxHp;
  hero.hpRegen = Math.round((BASE_OOC_HP_REGEN + sum('hpRegen')) * 100) / 100;
  hero.attackBonus = def.baseAtk + sum('atkBonus'); hero.defense = def.baseDef + sum('defBonus');
  hero.moveRange = def.baseMove + sum('moveBonus');
  return hero;
}
export function createInitialState(selectedClasses: HeroClassId[] = ['knight', 'mage', 'ranger'], worldSeed = DEFAULT_WORLD_SEED): GameState {
  const m = getRegionConfig('montaillou');
  const initInv = [
    { itemId: 'qst_parish_pass', qty: 1 }, { itemId: 'con_hearth_bread', qty: 3 },
    { itemId: 'con_rowan_tonic', qty: 2 }, { itemId: 'thr_pitch_oil', qty: 1 },
  ];
  const bagSlots: Array<string | null> = Array.from({ length: BAG_GRID_SLOTS }, (_, i) => initInv[i]?.itemId ?? null);
  return {
    worldSeed, mode: 'party_select', activeModal: 'none', openWindows: [], hudEditMode: false, zone: 'overworld', currentRegionId: 'montaillou',
    party: selectedClasses.slice(0, 3).map((cid, i) => createHeroFromClass(cid, Math.round(m.spawnX) + PARTY_OFFSETS[i][0], Math.round(m.spawnZ) + PARTY_OFFSETS[i][1])),
    selectedHeroIndex: 0, gold: 65, inventory: initInv, bagSlots,
    temperedLevels: {}, discoveredRegions: ['montaillou'], cleansedHearths: [], hearthBlessings: {},
    pendingBlessingHearth: null, pendingDungeonExitPrompt: null, defeatedEnemyKeys: [], openedChestKeys: [], collectedPickupKeys: [],
    lootContainers: {}, activeLootKey: null,
    unlockedBooks: ['book_01_parish_register', 'book_13_hearth_craft'],
    discoveredClues: ['Thirty-nine hearths burn in Montaillou, yet the Parish Register lists forty.'],
    moralFlags: {}, questProgress: { mq_01_mountain_road: { status: 'active', completedObjectives: [] } },
    seenDialogueNodes: { dlg_bernard_act1: ['n1'] }, dialogueHistory: { dlg_bernard_act1: [{ nodeId: 'n1' }] }, questNotes: {},
    inquisitionSuspicion: 12,
    ostalTrust: { maury: 25, planissoles: 20, clergue: 15, lizier: 15, authie: 10 },
    professions: {
      herbalism: { level: 1, xp: 0, crafted: 0 }, cooking: { level: 1, xp: 0, crafted: 0 },
      woolcraft: { level: 1, xp: 0, crafted: 0 }, smithing: { level: 1, xp: 0, crafted: 0 },
    },
    timeOfDayHours: 10.5,
    activeDialogueId: null, activeDialogueNodeId: null, activeShopId: null, activeWell: null, activePoi: null,
    activeCraftStation: null, usedPoiActionKeys: [], clearedCordonKeys: [], fadasGraceActive: false, endingChoice: null,
    enemiesSlainCount: 0, seenBanterIds: [], dismissedControlsHint: false, activeSaveSlot: 1,
    combatVictorySummary: null, combat: null, settings: loadPersistedSettings(), toastMessage: null,
  };
}
export class GameStateStore {
  public state: GameState = createInitialState();
  private regenCarry: number[] = [];
  constructor() { this.applyTheme(this.state.settings.theme); }
  public hasBlessing(id: HearthBlessingId): boolean { return Object.values(this.state.hearthBlessings).includes(id); }
  public heroHasPassive(hero: HeroState, passiveId: string): boolean { return getHeroEquippedIds(hero).some((id) => Boolean(ITEM_REGISTRY[id]?.passiveId === passiveId)); }
  public partyHasPassive(passiveId: string): boolean { return this.state.party.some((h) => this.heroHasPassive(h, passiveId)); }
  public getTemperBonus(itemId: string | null | undefined): { atk: number; def: number; hp: number; tier: number } {
    const tier = itemId ? this.state.temperedLevels[itemId] ?? 0 : 0, item = itemId ? ITEM_REGISTRY[itemId] : undefined;
    if (!item || tier <= 0) return { atk: 0, def: 0, hp: 0, tier: 0 };
    if (item.slot === 'weapon') return { atk: tier * 2, def: 0, hp: 0, tier };
    if (item.slot === 'torso') return { atk: 0, def: tier, hp: tier * 4, tier };
    if (item.slot === 'head' || item.slot === 'legs') return { atk: 0, def: Math.ceil(tier * 0.5), hp: tier * 2, tier };
    if (isArmorSlot(item.slot)) return { atk: 0, def: Math.floor(tier * 0.5), hp: tier * 2, tier };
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
      ...this.state, _mapDim: 960, activeSaveSlot: slot, activeModal: 'none' as ActiveModal, openWindows: [] as WindowPanelId[], hudEditMode: false, activeDialogueId: null, activeDialogueNodeId: null, activeWell: null, activePoi: null, activeCraftStation: null, activeLootKey: null,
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
  private applyLoadedState(parsed: Partial<GameState>, slot: number, saveAfterImport: boolean): boolean {
    const preservedSettings = cloneSettings(this.state.settings);
    const prevSeed = typeof parsed.worldSeed === 'number' && Number.isFinite(parsed.worldSeed) ? parsed.worldSeed : CANONICAL_WORLD_SEED;
    const prevMode = this.state.mode, base = createInitialState(undefined, CANONICAL_WORLD_SEED);
    const isLegacyMap = ((parsed as { _mapDim?: number })._mapDim !== 960 && (parsed.party?.every((h) => (h.gridX ?? 0) < 245 && (h.gridZ ?? 0) < 245) ?? false)) || prevSeed !== CANONICAL_WORLD_SEED;
    this.state = {
      ...base, ...parsed, worldSeed: CANONICAL_WORLD_SEED, activeSaveSlot: slot, activeModal: 'none', openWindows: [], hudEditMode: false, activeDialogueId: null,
      activeDialogueNodeId: null, activeWell: null, activePoi: null, activeCraftStation: null, activeLootKey: null, pendingDungeonExitPrompt: null, lootContainers: isLegacyMap ? {} : (parsed.lootContainers ?? {}),
      usedPoiActionKeys: Array.isArray(parsed.usedPoiActionKeys) ? parsed.usedPoiActionKeys : [],
      clearedCordonKeys: Array.isArray(parsed.clearedCordonKeys) ? parsed.clearedCordonKeys : [],
      fadasGraceActive: Boolean(parsed.fadasGraceActive),
      defeatedEnemyKeys: isLegacyMap ? [] : (parsed.defeatedEnemyKeys ?? []),
      openedChestKeys: isLegacyMap ? [] : (parsed.openedChestKeys ?? []),
      zone: isLegacyMap && (!parsed.zone || parsed.zone === 'overworld' || String(parsed.zone).startsWith('int_')) ? 'overworld' : (parsed.zone ?? 'overworld'),
      bagSlots: Array.isArray(parsed.bagSlots) ? parsed.bagSlots : [],
      seenDialogueNodes: parsed.seenDialogueNodes && typeof parsed.seenDialogueNodes === 'object' ? parsed.seenDialogueNodes : { dlg_bernard_act1: ['n1'] },
      dialogueHistory: parsed.dialogueHistory && typeof parsed.dialogueHistory === 'object' ? parsed.dialogueHistory : {},
      questNotes: parsed.questNotes && typeof parsed.questNotes === 'object' ? parsed.questNotes : {},
      inquisitionSuspicion: typeof parsed.inquisitionSuspicion === 'number' ? parsed.inquisitionSuspicion : base.inquisitionSuspicion,
      ostalTrust: { ...base.ostalTrust, ...(parsed.ostalTrust ?? {}) },
      professions: { ...base.professions, ...(parsed.professions ?? {}) },
      timeOfDayHours: typeof parsed.timeOfDayHours === 'number' && Number.isFinite(parsed.timeOfDayHours) ? parsed.timeOfDayHours : 10.5,
      combat: null, combatVictorySummary: null, mode: 'exploration', settings: preservedSettings,
    };
    this.regenCarry = [];
    for (const [did, nids] of Object.entries(this.state.seenDialogueNodes)) {
      if (!this.state.dialogueHistory[did]?.length && Array.isArray(nids) && nids.length) {
        this.state.dialogueHistory[did] = nids.map((nodeId) => ({ nodeId }));
      }
    }
    this.syncBagSlots();
    persistSettings(preservedSettings);
    const migReg = isLegacyMap ? getRegionConfig(this.state.currentRegionId || 'montaillou') : null;
    this.state.party.forEach((h, i) => {
      if (migReg && this.state.zone === 'overworld') {
        h.gridX = Math.round(migReg.spawnX) + (PARTY_OFFSETS[i]?.[0] ?? 0);
        h.gridZ = Math.round(migReg.spawnZ) + (PARTY_OFFSETS[i]?.[1] ?? 0);
      } else { h.gridX = Math.round(h.gridX); h.gridZ = Math.round(h.gridZ); }
      if (h.ringId === undefined) h.ringId = null;
      if (h.wellFed === undefined) h.wellFed = false;
      const raw = h as unknown as Record<string, unknown>;
      if (!('torsoId' in raw)) {
        const legacyArm = typeof raw.armorId === 'string' ? raw.armorId : '';
        const setId = (legacyArm ? ITEM_REGISTRY[legacyArm]?.setId : undefined) ?? (legacyArm ? HERO_CLASSES[h.classId]?.startingArmorSet : undefined);
        const setItems = setId ? ARMOR_SET_DEFS[setId]?.items : undefined;
        for (const sl of ARMOR_EQUIP_SLOTS) setHeroSlotId(h, sl, setItems?.[sl] ?? '');
        if (legacyArm && this.state.temperedLevels[legacyArm] && setItems?.torso && !this.state.temperedLevels[setItems.torso]) {
          this.state.temperedLevels[setItems.torso] = this.state.temperedLevels[legacyArm];
        }
        delete raw.armorId;
      } else {
        for (const sl of ARMOR_EQUIP_SLOTS) if (typeof raw[`${sl}Id`] !== 'string') setHeroSlotId(h, sl, '');
      }
      this.recomputeHeroStats(h);
    });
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
  public resetNewGame(classes: HeroClassId[]): void {
    const preservedSettings = cloneSettings(this.state.settings);
    this.state = createInitialState(classes, CANONICAL_WORLD_SEED); this.state.settings = preservedSettings; persistSettings(preservedSettings);
    this.regenCarry = []; this.state.mode = 'exploration'; this.applyTheme(this.state.settings.theme); this.emitChange();
    const m = getRegionConfig('montaillou');
    eventBus.emit('mode:changed', { mode: 'exploration' });
    eventBus.emit('zone:changed', { zone: 'overworld', spawnX: m.spawnX, spawnZ: m.spawnZ, regionId: 'montaillou' });
    eventBus.emit('lighting:changed', { lighting: this.state.settings.lighting });
    eventBus.emit('world:settingsChanged'); eventBus.emit('audio:contextChanged');
  }
  public setMode(mode: GameMode): void {
    if (this.state.mode === mode) return;
    if (mode !== 'combat') this.state.combat = null; else this.regenCarry = [];
    this.state.mode = mode; this.emitChange(); eventBus.emit('mode:changed', { mode }); eventBus.emit('audio:contextChanged');
  }
  public isWorldInputBlocked(): boolean {
    const { mode, activeModal } = this.state;
    return mode === 'party_select' || activeModal === 'blessing' || activeModal === 'combat_victory' || activeModal === 'victory';
  }
  public isWindowOpen(id: WindowPanelId): boolean { return this.state.openWindows.includes(id); }
  private syncTopActiveModal(): void {
    const cur = this.state.activeModal;
    if (cur !== 'none' && !isWindowPanel(cur)) return;
    const top = this.state.openWindows[this.state.openWindows.length - 1] ?? 'none';
    this.state.activeModal = top;
  }
  public openWindow(id: WindowPanelId): void {
    const cur = this.state.activeModal;
    if (cur !== 'none' && !isWindowPanel(cur)) { this.state.activeWell = null; this.state.activePoi = null; this.state.combatVictorySummary = null; this.state.pendingDungeonExitPrompt = null; this.state.activeModal = 'none'; }
    this.state.openWindows = [...this.state.openWindows.filter((w) => w !== id), id];
    this.state.activeModal = id;
    this.emitChange(); eventBus.emit('modal:changed', { modal: this.state.activeModal });
  }
  public focusWindow(id: WindowPanelId): void {
    if (!this.state.openWindows.includes(id)) return;
    if (this.state.openWindows[this.state.openWindows.length - 1] === id && this.state.activeModal === id) return;
    this.state.openWindows = [...this.state.openWindows.filter((w) => w !== id), id];
    if (this.state.activeModal === 'none' || isWindowPanel(this.state.activeModal)) this.state.activeModal = id;
    this.emitChange(); eventBus.emit('modal:changed', { modal: this.state.activeModal });
  }
  public closeWindow(id: WindowPanelId): void {
    if (!this.state.openWindows.includes(id)) {
      if (this.state.activeModal === id) { this.state.activeModal = 'none'; this.emitChange(); eventBus.emit('modal:changed', { modal: 'none' }); }
      return;
    }
    this.state.openWindows = this.state.openWindows.filter((w) => w !== id);
    if (id === 'shop') this.state.activeShopId = null;
    if (id === 'camp') this.state.activeCraftStation = null;
    if (id === 'loot') this.state.activeLootKey = null;
    if (this.state.activeModal === id) this.state.activeModal = this.state.openWindows[this.state.openWindows.length - 1] ?? 'none';
    else this.syncTopActiveModal();
    this.emitChange(); eventBus.emit('modal:changed', { modal: this.state.activeModal });
  }
  public closeTopEscapeTarget(): boolean {
    if (this.state.hudEditMode) { this.setHudEditMode(false); return true; }
    const cur = this.state.activeModal;
    if (cur !== 'none' && !isWindowPanel(cur)) {
      this.state.activeWell = null; this.state.activePoi = null; this.state.combatVictorySummary = null; this.state.pendingDungeonExitPrompt = null;
      this.state.activeModal = this.state.openWindows[this.state.openWindows.length - 1] ?? 'none';
      this.emitChange(); eventBus.emit('modal:changed', { modal: this.state.activeModal }); return true;
    }
    if (this.state.openWindows.length > 0) { this.closeWindow(this.state.openWindows[this.state.openWindows.length - 1]); return true; }
    return false;
  }
  public setModal(modal: ActiveModal): void {
    if (modal === 'none') { this.closeModal(); return; }
    if (isWindowPanel(modal)) { if (this.isWindowOpen(modal)) this.closeWindow(modal); else this.openWindow(modal); return; }
    this.state.activeModal = this.state.activeModal === modal ? (this.state.openWindows[this.state.openWindows.length - 1] ?? 'none') : modal;
    this.emitChange(); eventBus.emit('modal:changed', { modal: this.state.activeModal });
  }
  public closeModal(): void {
    const cur = this.state.activeModal;
    if (cur !== 'none' && !isWindowPanel(cur)) {
      this.state.activeWell = null; this.state.activePoi = null; this.state.combatVictorySummary = null; this.state.pendingDungeonExitPrompt = null;
      this.state.activeModal = this.state.openWindows[this.state.openWindows.length - 1] ?? 'none';
      this.emitChange(); eventBus.emit('modal:changed', { modal: this.state.activeModal }); return;
    }
    if (cur === 'none' && this.state.openWindows.length === 0) return;
    this.state.openWindows = []; this.state.activeModal = 'none'; this.state.activeShopId = null; this.state.activeWell = null; this.state.activePoi = null; this.state.activeCraftStation = null; this.state.activeLootKey = null; this.state.combatVictorySummary = null; this.state.pendingDungeonExitPrompt = null;
    this.emitChange(); eventBus.emit('modal:changed', { modal: 'none' });
  }
  public openShop(shopId: ShopId): void { this.state.activeShopId = shopId; this.openWindow('shop'); }
  public openWell(well: WellTarget): void { this.state.activeWell = well; this.state.activeModal = 'well'; this.emitChange(); eventBus.emit('modal:changed', { modal: 'well' }); }
  public openPoi(poi: PoiTarget): void { this.state.activePoi = poi; this.state.activeModal = 'poi'; this.emitChange(); eventBus.emit('modal:changed', { modal: 'poi' }); }
  public openCraftStation(profession: ProfessionId, label: string, poiKey: string): void {
    this.state.activeCraftStation = { profession, label, poiKey }; this.openWindow('camp');
  }
  public runPoiAction(actionId: string): boolean {
    const poi = this.state.activePoi;
    if (!poi) return false;
    const act = getPoiCardActions(this, poi).find((a) => a.id === actionId && !a.disabled);
    if (!act) return false;
    if (act.closeOnRun) this.closeModal();
    act.run(this, poi);
    this.autoSave(); this.emitChange(); return true;
  }
  public updateWindowLayout(id: WindowPanelId, patch: Partial<WindowLayoutState>, opts?: { silentUi?: boolean }): void {
    const defSizes: Record<WindowPanelId, [number, number, WindowDockSlot]> = {
      bag: [960, 660, 'center'], loot: [980, 640, 'center'], journal: [780, 600, 'center'], map: [680, 620, 'center'], camp: [740, 580, 'center'], shop: [780, 600, 'center'], settings: [420, 680, 'right'],
    };
    const [dw, dh, dd] = defSizes[id];
    const cur = this.state.settings.uiLayout, prev = cur.windows[id] ?? { dock: dd, x: 0.12, y: 0.12, w: dw, h: dh };
    const nextWin: WindowLayoutState = { ...prev, ...patch };
    const nextLayout: UIWorkspaceLayout = { hud: cur.hud, windows: { ...cur.windows, [id]: nextWin } };
    this.updateSettings({ uiLayout: nextLayout }, opts);
  }
  public dockHudGroup(id: HudGroupId, placement: HudWidgetPlacement, opts?: { silentUi?: boolean }): void {
    const cur = this.state.settings.uiLayout;
    const norm: HudWidgetPlacement = placement.zone === 'free'
      ? { zone: 'free', xPct: Math.max(0.01, Math.min(0.95, placement.xPct ?? 0.5)), yPct: Math.max(0.01, Math.min(0.95, placement.yPct ?? 0.5)) }
      : { zone: VALID_HUD_DOCKS.has(placement.zone) ? placement.zone : DEFAULT_UI_LAYOUT.hud[id].zone };
    this.updateSettings({ uiLayout: { windows: cur.windows, hud: { ...cur.hud, [id]: norm } } }, opts);
  }
  public resetUiWorkspaceLayout(): void {
    this.state.hudEditMode = false;
    this.updateSettings({ uiLayout: cloneUiLayout(DEFAULT_UI_LAYOUT) });
    this.notifyToast('📐 Workspace windows & HUD layout reset to defaults.', 'info');
  }
  public setHudEditMode(on: boolean): void {
    if (this.state.hudEditMode === on) return;
    this.state.hudEditMode = on;
    this.emitChange();
  }
  public getWellDrinkHeal(hero: HeroState): number { return Math.round(Math.max(10, Math.round(hero.maxHp * 0.35)) * (this.hasBlessing('benediction') ? 1.25 : 1.0)); }
  public runWellAction(actionId: string, heroIndex = this.state.selectedHeroIndex): boolean {
    const well = this.state.activeWell, hero = this.state.party[heroIndex], act = well && hero ? WELL_ACTIONS.find((a) => a.id === actionId && (!a.isAvailable || a.isAvailable(hero, well))) : undefined;
    if (!well || !hero || !act) return false;
    if (act.closeOnRun !== false) this.closeModal(); act.run(this, heroIndex, well); return true;
  }
  public showCombatVictorySummary(summary: CombatVictorySummary): void { this.state.combatVictorySummary = summary; this.state.activeModal = 'combat_victory'; this.autoSave(); this.emitChange(); eventBus.emit('modal:changed', { modal: 'combat_victory' }); }
  public claimVictoryLoot(lootIndex: number, action: 'take' | 'equip', heroIndex = this.state.selectedHeroIndex): boolean {
    const sum = this.state.combatVictorySummary, itemId = sum?.lootItemIds[lootIndex], item = itemId ? ITEM_REGISTRY[itemId] : undefined;
    if (!sum || !itemId || !item || (action === 'equip' && !this.equipItem(itemId, heroIndex))) return false;
    sum.lootItemIds.splice(lootIndex, 1); if (action === 'take') this.notifyToast(`Took ${item.name} into satchel.`, 'info'); this.emitChange(); return true;
  }
  public buyItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId]; if (!item) return false;
    if (this.state.gold < item.value) { this.notifyToast(`Need ${item.value}g (you have ${this.state.gold}g).`, 'info'); return false; }
    this.state.gold -= item.value; this.addItem(itemId, 1); this.notifyToast(`Purchased ${item.name} for ${item.value}g.`, 'quest'); return true;
  }
  public sellItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId]; if (!item || item.slot === 'quest' || item.value <= 0 || !this.consumeItem(itemId, 1)) return false;
    const price = Math.max(1, Math.floor(item.value * 0.5)); this.state.gold += price; this.notifyToast(`Sold ${item.name} for +${price}g.`, 'info'); this.emitChange(); return true;
  }
  public sellAllSurplusCommonGear(): number {
    let earned = 0, count = 0;
    this.state.inventory = this.state.inventory.filter((e) => {
      const it = ITEM_REGISTRY[e.itemId]; if (!it || it.rarity !== 'common' || (it.slot !== 'weapon' && !isArmorSlot(it.slot)) || it.value <= 0) return true;
      earned += Math.max(1, Math.floor(it.value * 0.5)) * e.qty; count += e.qty; return false;
    });
    if (count > 0) { this.state.gold += earned; this.notifyToast(`Sold ${count} surplus common gear item(s) for +${earned}g!`, 'quest'); this.emitChange(); }
    else this.notifyToast('No surplus common gear in satchel.', 'info');
    return earned;
  }
  public getTemperCost(itemId: string): { gold: number; mat: string | null; need: number; name: string; nextTier: number } | null {
    const item = ITEM_REGISTRY[itemId]; if (!item || (item.slot !== 'weapon' && !isArmorSlot(item.slot))) return null;
    const cur = this.state.temperedLevels[itemId] ?? 0; if (cur >= 3) return null;
    const nextTier = cur + 1, major = item.slot === 'weapon' || item.slot === 'torso';
    const req = major
      ? [{ gold: 60, mat: null as string | null, need: 0, name: 'Steel-Tempered' }, { gold: 140, mat: 'mat_roman_silver_ore', need: 2, name: 'Silver-Inlaid' }, { gold: 260, mat: 'mat_black_hearth_ember', need: 1, name: 'Hearth-Blessed' }][nextTier - 1]
      : [{ gold: 30, mat: null as string | null, need: 0, name: 'Steel-Tempered' }, { gold: 70, mat: 'mat_roman_silver_ore', need: 1, name: 'Silver-Inlaid' }, { gold: 130, mat: 'mat_black_hearth_ember', need: 1, name: 'Hearth-Blessed' }][nextTier - 1];
    return { ...req, nextTier };
  }
  public temperItem(itemId: string): boolean {
    const item = ITEM_REGISTRY[itemId]; if (!item || (item.slot !== 'weapon' && !isArmorSlot(item.slot))) return false;
    const req = this.getTemperCost(itemId); if (!req) { this.notifyToast(`${item.name} is already +3 Hearth-Blessed!`, 'info'); return false; }
    if (this.state.gold < req.gold) { this.notifyToast(`Tempering +${req.nextTier} requires ${req.gold}g.`, 'info'); return false; }
    if (req.mat && this.getItemQty(req.mat) < req.need) { this.notifyToast(`Need ${req.need}× ${ITEM_REGISTRY[req.mat]?.name} for +${req.nextTier} Tempering!`, 'info'); return false; }
    this.state.gold -= req.gold; if (req.mat) this.consumeItem(req.mat, req.need); this.state.temperedLevels[itemId] = req.nextTier;
    this.state.party.forEach((h) => this.recomputeHeroStats(h)); this.notifyToast(`Forged ${item.name} +${req.nextTier} (${req.name})!`, 'quest');
    eventBus.emit('equipment:changed', {}); this.emitChange(); return true;
  }
  public brewRecipe(recipeId: string): boolean {
    const rec = BREW_RECIPES.find((r) => r.id === recipeId); if (!rec) return false;
    if (this.state.gold < rec.goldCost) { this.notifyToast(`Need ${rec.goldCost}g to brew.`, 'info'); return false; }
    for (const m of rec.materials) if (this.getItemQty(m.itemId) < m.qty) { this.notifyToast(`Missing ${m.qty}× ${ITEM_REGISTRY[m.itemId]?.name}.`, 'info'); return false; }
    this.state.gold -= rec.goldCost; for (const m of rec.materials) this.consumeItem(m.itemId, m.qty);
    this.addItem(rec.resultItemId, rec.qty); this.notifyToast(`Brewed ${rec.qty}× ${ITEM_REGISTRY[rec.resultItemId]?.name}!`, 'quest'); return true;
  }
  public buyTavernFeast(): boolean {
    if (this.state.gold < 25) { this.notifyToast('Pyrenean Hearth-Feast costs 25g.', 'info'); return false; }
    this.state.gold -= 25; for (const hero of this.state.party) { hero.wellFed = true; this.recomputeHeroStats(hero); hero.hp = hero.maxHp; hero.cooldowns = {}; }
    this.notifyToast('Pyrenean Hearth-Feast served! Full HP + Well-Fed (+6 Max HP, +1 ATK)!', 'quest'); this.emitChange(); return true;
  }
  public getItemQty(itemId: string): number { return this.state.inventory.find((e) => e.itemId === itemId)?.qty ?? 0; }
  public consumeItem(itemId: string, qty = 1): boolean {
    const entry = this.state.inventory.find((e) => e.itemId === itemId && e.qty >= qty); if (!entry) return false;
    entry.qty -= qty; if (entry.qty <= 0) this.state.inventory = this.state.inventory.filter((e) => e.itemId !== itemId);
    this.syncBagSlots(); this.emitChange(); return true;
  }
  public triggerVictory(): void { this.unlockBook('book_22_epilogue_decree', 'Charter of the Restored Valley'); this.state.activeModal = 'victory'; this.autoSave(); this.emitChange(); eventBus.emit('modal:changed', { modal: 'victory' }); }
  public chooseEnding(choice: 'rekindle' | 'black_ember'): void {
    this.state.endingChoice = choice; this.unlockBook('book_22_epilogue_decree', 'Charter of the Restored Valley');
    this.addClue(choice === 'rekindle' ? 'The Seven Hearths burn warm and pure once more across Montaillou.' : 'You claimed the Black Ember, bending the Pyrenean ley-lines to your company’s will.');
    this.autoSave(); this.emitChange();
  }
  public chooseHearthBlessing(hearthNumber: number, blessingId: HearthBlessingId): void {
    this.state.hearthBlessings[hearthNumber] = blessingId; this.state.pendingBlessingHearth = null;
    this.state.party.forEach((h) => { this.recomputeHeroStats(h); if (blessingId === 'harvest_vigor') h.hp = Math.min(h.maxHp, h.hp + 8); });
    this.notifyToast(`Permanent Hearth Blessing Unlocked: ${HEARTH_BLESSING_CHOICES[hearthNumber]?.options.find((o) => o.id === blessingId)?.name ?? blessingId}!`, 'quest');
    if (isDungeonZone(this.state.zone)) {
      this.state.pendingDungeonExitPrompt = { hearthNumber, blessingId };
      this.state.activeModal = 'blessing';
      this.autoSave(); this.emitChange(); eventBus.emit('modal:changed', { modal: 'blessing' });
    } else {
      this.state.pendingDungeonExitPrompt = null;
      this.closeModal(); this.autoSave();
    }
  }
  public returnToDungeonEntrance(): boolean {
    if (!isDungeonZone(this.state.zone)) { this.closeModal(); return false; }
    const ow = getCachedGameData()?.world.zones.overworld;
    const { x, z, parentRegion } = resolveDungeonEntranceExit(ow, this.state.zone);
    this.state.pendingDungeonExitPrompt = null;
    this.state.activeModal = 'none';
    eventBus.emit('modal:changed', { modal: 'none' });
    this.setZone('overworld', x, z, parentRegion);
    this.notifyToast('🚪 Returned outside the dungeon entrance.', 'info');
    return true;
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
  public selectGroundTexturePreset(preset: GroundTexturePreset, opts?: { silentUi?: boolean }): void {
    const valid: GroundTexturePreset = VALID_GROUND_PRESETS.has(preset) ? preset : 'default';
    this.updateSettings({
      groundTexturePreset: valid,
      groundGrassStyle: 'preset', groundRoadStyle: 'preset',
      groundPavedStyle: 'preset', groundRockStyle: 'preset',
    }, opts);
  }
  public resetGroundTexturesToDefault(): void {
    this.updateSettings({
      groundTexturePreset: 'autumn_ochre', groundGrassStyle: 'preset', groundRoadStyle: 'preset',
      groundPavedStyle: 'default', groundRockStyle: 'preset', groundMicroDetail: 1.0, groundDefaultsV: 2,
    });
  }
  public selectRockStyle(style: RockVisualStyle, opts?: { silentUi?: boolean }): void { this.updateSettings({ rockStyle: VALID_ROCK_STYLES.has(style) ? style : 'textured_limestone' }, opts); }
  public selectMountainRockMode(mode: MountainRockMode, opts?: { silentUi?: boolean }): void { this.updateSettings({ mountainRockMode: VALID_MOUNTAIN_MODES.has(mode) ? mode : 'style' }, opts); }
  public selectCliffPreset(preset: CliffRockPreset, opts?: { silentUi?: boolean }): void {
    const valid: CliffRockPreset = VALID_CLIFF_PRESETS.has(preset) ? preset : 'auto_regional';
    this.updateSettings({ cliffPreset: valid, cliffParams: cloneCliffPresetParams(valid), cliffCustomized: false }, opts);
  }
  public updateCliffParams(patch: Partial<CliffGeneratorParams>, opts?: { silentUi?: boolean }): void {
    const next = clampCliffParams({ ...this.state.settings.cliffParams, ...patch }, this.state.settings.cliffParams);
    this.updateSettings({ cliffParams: next, cliffCustomized: true }, opts);
  }
  public resetCliffSettings(): void {
    this.updateSettings({ rockStyle: 'textured_limestone', mountainRockMode: 'style', cliffPreset: 'auto_regional', cliffParams: cloneCliffPresetParams('auto_regional'), cliffCustomized: false, rockDefaultsV: 2 });
  }
  public selectWaterPreset(preset: WaterStylePreset, opts?: { silentUi?: boolean }): void {
    const valid: WaterStylePreset = VALID_WATER_PRESETS.has(preset) ? preset : 'dark_age_slate';
    this.updateSettings({ waterPreset: valid, waterParams: cloneWaterPresetParams(valid), waterCustomized: false }, opts);
  }
  public updateWaterParams(patch: Partial<WaterStyleParams>, opts?: { silentUi?: boolean }): void {
    const next = clampWaterParams({ ...this.state.settings.waterParams, ...patch }, this.state.settings.waterParams);
    this.updateSettings({ waterParams: next, waterCustomized: true }, opts);
  }
  public resetWaterSettings(): void { this.selectWaterPreset('dark_age_slate'); }
  public selectTreePreset(preset: TreeStylePreset, opts?: { silentUi?: boolean }): void {
    const valid: TreeStylePreset = VALID_TREE_PRESETS.has(preset) ? preset : 'pyrenean_pine_oak';
    this.updateSettings({ treePreset: valid, treeParams: cloneTreePresetParams(valid), treeCustomized: false, treeDefaultsV: 2 }, opts);
  }
  public updateTreeParams(patch: Partial<TreeStyleParams>, opts?: { silentUi?: boolean }): void {
    const next = clampTreeParams({ ...this.state.settings.treeParams, ...patch }, this.state.settings.treeParams);
    this.updateSettings({ treeParams: next, treeCustomized: true }, opts);
  }
  public resetTreeSettings(): void { this.selectTreePreset('pyrenean_pine_oak'); }
  public setLanguage(language: GameLanguage): void { this.updateSettings({ language: language === 'enm' || language === 'oci' || language === 'nl' ? language : 'en' }); }
  public toggleMusicMute(): void {
    const cur = this.state.settings;
    this.updateSettings(cur.musicMuted ? { musicMuted: false, musicVolume: cur.musicVolume <= 0.01 ? 0.5 : cur.musicVolume } : { musicMuted: true });
  }
  public updateSettings(patch: Partial<GameSettings>, opts?: { silentUi?: boolean }): void {
    const prev = this.state.settings;
    const next: GameSettings = {
      ...prev, ...patch,
      lightingCustom: patch.lightingCustom ? { ...patch.lightingCustom } : { ...prev.lightingCustom },
      cliffParams: patch.cliffParams ? { ...patch.cliffParams } : { ...prev.cliffParams },
      waterParams: patch.waterParams ? { ...patch.waterParams } : { ...prev.waterParams },
      treeParams: patch.treeParams ? { ...patch.treeParams } : { ...prev.treeParams },
      uiLayout: patch.uiLayout ? cloneUiLayout(patch.uiLayout) : cloneUiLayout(prev.uiLayout),
    };
    this.state.settings = next; persistSettings(next);
    if (patch.theme !== undefined && patch.theme !== prev.theme) { this.applyTheme(patch.theme); eventBus.emit('theme:changed', { theme: patch.theme }); }
    if ((patch.lighting !== undefined && patch.lighting !== prev.lighting) || patch.lightingCustom !== undefined) eventBus.emit('lighting:changed', { lighting: next.lighting });
    const changed = (keys: Array<keyof GameSettings>) => keys.some((k) => patch[k] !== undefined && patch[k] !== prev[k]);
    if (changed([
      'graphicsQuality', 'showGrid', 'showMovementPath', 'snowFlurries', 'streetView',
      'highQualityShadows', 'cameraFollowOnMove', 'groundTexturePreset',
      'groundGrassStyle', 'groundRoadStyle', 'groundPavedStyle', 'groundRockStyle', 'groundMicroDetail',
      'rockStyle', 'mountainRockMode', 'cliffPreset', 'cliffCustomized', 'waterPreset', 'waterCustomized', 'treePreset', 'treeCustomized',
    ]) || patch.cliffParams !== undefined || patch.waterParams !== undefined || patch.treeParams !== undefined) eventBus.emit('world:settingsChanged');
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
    this.state.zone = zone; this.state.pendingDungeonExitPrompt = null;
    if (regionId) { this.state.currentRegionId = regionId; if (!this.state.discoveredRegions.includes(regionId)) this.state.discoveredRegions.push(regionId); }
    this.state.party.forEach((h, i) => { h.gridX = spawnX + (PARTY_OFFSETS[i]?.[0] ?? 0); h.gridZ = spawnZ + (PARTY_OFFSETS[i]?.[1] ?? 0); });
    this.autoSave(); this.emitChange(); eventBus.emit('zone:changed', { zone, spawnX, spawnZ, regionId }); eventBus.emit('audio:contextChanged');
  }
  public syncBagSlots(): void {
    const live = new Set(this.state.inventory.filter((e) => e.qty > 0 && ITEM_REGISTRY[e.itemId]).map((e) => e.itemId));
    const slots = this.state.bagSlots ?? (this.state.bagSlots = []), seen = new Set<string>();
    while (slots.length < BAG_GRID_SLOTS) slots.push(null);
    for (let i = 0; i < slots.length; i++) {
      const id = slots[i];
      if (!id || !live.has(id) || seen.has(id)) slots[i] = null; else seen.add(id);
    }
    for (const id of live) {
      if (seen.has(id)) continue;
      const empty = slots.indexOf(null);
      if (empty >= 0) slots[empty] = id; else slots.push(id);
      seen.add(id);
    }
    while (slots.length > BAG_GRID_SLOTS && slots[slots.length - 1] === null) slots.pop();
  }
  public moveBagSlot(fromIdx: number, toIdx: number): boolean {
    this.syncBagSlots();
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= this.state.bagSlots.length || toIdx >= this.state.bagSlots.length) return false;
    if (!this.state.bagSlots[fromIdx]) return false;
    const tmp = this.state.bagSlots[toIdx]; this.state.bagSlots[toIdx] = this.state.bagSlots[fromIdx]; this.state.bagSlots[fromIdx] = tmp;
    this.emitChange(); return true;
  }
  public packBagSlots(orderedIds: string[]): void {
    const cap = Math.max(BAG_GRID_SLOTS, Math.ceil(orderedIds.length / 8) * 8);
    this.state.bagSlots = Array.from({ length: cap }, (_, i) => orderedIds[i] ?? null);
    this.syncBagSlots(); this.emitChange();
  }
  public addItem(itemId: string, qty = 1, targetBagSlot?: number): void {
    const existing = this.state.inventory.find((e) => e.itemId === itemId);
    if (existing) existing.qty += qty; else this.state.inventory.push({ itemId, qty });
    this.syncBagSlots();
    if (targetBagSlot !== undefined && targetBagSlot >= 0 && targetBagSlot < this.state.bagSlots.length && this.state.bagSlots[targetBagSlot] === null) {
      const curIdx = this.state.bagSlots.indexOf(itemId);
      if (curIdx >= 0 && curIdx !== targetBagSlot) { this.state.bagSlots[curIdx] = null; this.state.bagSlots[targetBagSlot] = itemId; }
    }
    this.emitChange();
  }
  public useConsumable(itemId: string, heroIndex: number): boolean {
    const item = ITEM_REGISTRY[itemId], hero = this.state.party[heroIndex];
    if (!item || item.slot !== 'consumable' || !hero || !this.consumeItem(itemId, 1)) return false;
    const heal = Math.round((item.healHp ?? 15) * (this.hasBlessing('benediction') ? 1.25 : 1.0));
    if (itemId === 'con_mutton_chestnut_stew' || itemId === 'con_trout_herb_broth') { hero.wellFed = true; this.recomputeHeroStats(hero); }
    hero.hp = Math.min(hero.maxHp, hero.hp + heal);
    this.notifyToast(`${hero.name} restored +${heal} HP${hero.wellFed && (itemId === 'con_mutton_chestnut_stew' || itemId === 'con_trout_herb_broth') ? ' & Well-Fed!' : '.'}`, 'info');
    eventBus.emit('item:used', { itemId, heroIndex }); this.emitChange(); return true;
  }
  public equipItem(itemId: string, heroIndex: number, preferredSlot?: number): boolean {
    const item = ITEM_REGISTRY[itemId], hero = this.state.party[heroIndex];
    if (!item || !hero || !isEquipSlot(item.slot)) return false;
    this.syncBagSlots();
    const vacatedSlot = preferredSlot ?? this.state.bagSlots.indexOf(itemId);
    if (!this.consumeItem(itemId, 1)) return false;
    const prevId = getHeroSlotId(hero, item.slot);
    if (prevId) this.addItem(prevId, 1, vacatedSlot >= 0 && this.state.bagSlots[vacatedSlot] === null ? vacatedSlot : undefined);
    setHeroSlotId(hero, item.slot, itemId);
    this.recomputeHeroStats(hero); this.notifyToast(`${hero.name} equipped ${item.name}.`, 'info');
    eventBus.emit('equipment:changed', { heroIndex }); this.emitChange(); return true;
  }
  public unequipItem(slot: EquipSlot, heroIndex: number, targetBagSlot?: number): boolean {
    const hero = this.state.party[heroIndex];
    if (!hero) return false;
    const prevId = getHeroSlotId(hero, slot);
    if (!prevId) return false;
    const hadStack = this.state.inventory.some((e) => e.itemId === prevId && e.qty > 0);
    setHeroSlotId(hero, slot, null);
    this.addItem(prevId, 1, targetBagSlot);
    if (!hadStack && targetBagSlot !== undefined && targetBagSlot >= 0 && targetBagSlot < this.state.bagSlots.length) {
      const curIdx = this.state.bagSlots.indexOf(prevId);
      if (curIdx >= 0 && curIdx !== targetBagSlot) { const d = this.state.bagSlots[targetBagSlot]; this.state.bagSlots[targetBagSlot] = prevId; this.state.bagSlots[curIdx] = d; }
    }
    this.recomputeHeroStats(hero); this.notifyToast(`${hero.name} unequipped ${ITEM_REGISTRY[prevId]?.name ?? 'item'}.`, 'info');
    eventBus.emit('equipment:changed', { heroIndex }); this.emitChange(); return true;
  }
  public openLootContainer(init: Omit<LootContainerState, 'xpGranted'> & { discoveryXp?: number }): LootContainerState {
    let c = this.state.lootContainers[init.key];
    if (!c) { c = { ...init, items: init.items.filter((e) => e.qty > 0 && ITEM_REGISTRY[e.itemId]).map((e) => ({ ...e })), xpGranted: false }; this.state.lootContainers[init.key] = c; }
    if (init.discoveryXp && !c.xpGranted) { c.xpGranted = true; this.grantXpAndGold(init.discoveryXp, 0); }
    this.state.activeLootKey = c.key; this.openWindow('loot'); return c;
  }
  private finalizeLootContainerIfEmpty(c: LootContainerState): boolean {
    if (c.gold > 0 || c.bookId || c.items.length > 0) return false;
    if (c.kind === 'chest' && c.instanceIndex !== undefined) { const ck = `${c.zoneId}:${c.instanceIndex}`; if (!this.state.openedChestKeys.includes(ck)) this.state.openedChestKeys.push(ck); }
    else if (c.kind === 'pickup' && c.pickupId) { const pk = `${c.zoneId}:${c.pickupId}`; if (!this.state.collectedPickupKeys.includes(pk)) this.state.collectedPickupKeys.push(pk); }
    delete this.state.lootContainers[c.key]; eventBus.emit('loot:emptied', { container: c }); return true;
  }
  public takeLootGold(key = this.state.activeLootKey): number {
    const c = key ? this.state.lootContainers[key] : undefined; if (!c || c.gold <= 0) return 0;
    const gain = Math.round(c.gold * (c.kind === 'chest' && this.hasBlessing('prospectors_eye') ? 1.35 : 1));
    this.state.gold += gain; c.gold = 0; this.notifyToast(`💰 Took +${gain} silver deniers from ${c.title}.`, 'quest');
    this.finalizeLootContainerIfEmpty(c); this.emitChange(); return gain;
  }
  public takeLootBook(key = this.state.activeLootKey): boolean {
    const c = key ? this.state.lootContainers[key] : undefined; if (!c || !c.bookId) return false;
    const bid = c.bookId; c.bookId = undefined;
    this.unlockBook(bid, getCachedGameData()?.story.books.find((b) => b.id === bid)?.title ?? 'Recovered Codex');
    this.finalizeLootContainerIfEmpty(c); this.emitChange(); return true;
  }
  public takeLootItem(itemId: string, opts?: { key?: string | null; equipHeroIndex?: number; targetBagSlot?: number }): boolean {
    const key = opts?.key ?? this.state.activeLootKey, c = key ? this.state.lootContainers[key] : undefined;
    const idx = c ? c.items.findIndex((e) => e.itemId === itemId && e.qty > 0) : -1, item = ITEM_REGISTRY[itemId];
    if (!c || idx < 0 || !item) return false;
    const entry = c.items[idx], wantEquip = opts?.equipHeroIndex !== undefined && isEquipSlot(item.slot);
    if (wantEquip) { entry.qty -= 1; if (entry.qty <= 0) c.items.splice(idx, 1); this.addItem(itemId, 1); this.equipItem(itemId, opts!.equipHeroIndex!); }
    else { const qty = entry.qty; c.items.splice(idx, 1); this.addItem(itemId, qty, opts?.targetBagSlot); this.notifyToast(`Taken: ${qty > 1 ? `${qty}× ` : ''}${item.name}.`, 'info'); }
    if (c.kind === 'pickup' && c.pickupId) {
      this.grantGatherXpForItem(itemId);
      eventBus.emit('pickup:collected', { pickupId: c.pickupId, kind: itemId.startsWith('mat_roman_silver') || itemId === 'mat_ariege_iron_ore' ? 'ore' : itemId === 'mat_pyrenean_fleece' ? 'fleece' : itemId.startsWith('mat_') ? 'herb' : (c.pickupKind && c.pickupKind !== 'brazier' ? c.pickupKind : 'loot'), regionId: c.regionId });
    }
    this.finalizeLootContainerIfEmpty(c); this.emitChange(); return true;
  }
  public takeAllLoot(key = this.state.activeLootKey): boolean {
    const c = key ? this.state.lootContainers[key] : undefined; if (!c) return false;
    const parts: string[] = [];
    if (c.gold > 0) { const gain = Math.round(c.gold * (c.kind === 'chest' && this.hasBlessing('prospectors_eye') ? 1.35 : 1)); this.state.gold += gain; c.gold = 0; parts.push(`+${gain}g`); }
    if (c.bookId) { const bid = c.bookId; c.bookId = undefined; const book = getCachedGameData()?.story.books.find((b) => b.id === bid); this.unlockBook(bid, book?.title); parts.push(book?.title ?? 'Codex'); }
    for (const e of [...c.items]) {
      this.addItem(e.itemId, e.qty); parts.push(`${e.qty > 1 ? `${e.qty}× ` : ''}${ITEM_REGISTRY[e.itemId]?.name ?? e.itemId}`);
      if (c.kind === 'pickup' && c.pickupId) {
        this.grantGatherXpForItem(e.itemId);
        eventBus.emit('pickup:collected', { pickupId: c.pickupId, kind: e.itemId.startsWith('mat_roman_silver') || e.itemId === 'mat_ariege_iron_ore' ? 'ore' : e.itemId === 'mat_pyrenean_fleece' ? 'fleece' : e.itemId.startsWith('mat_') ? 'herb' : (c.pickupKind && c.pickupKind !== 'brazier' ? c.pickupKind : 'loot'), regionId: c.regionId });
      }
    }
    c.items = []; this.finalizeLootContainerIfEmpty(c);
    if (this.isWindowOpen('loot') && this.state.activeLootKey === c.key) this.closeWindow('loot');
    if (parts.length) this.notifyToast(`📦 Looted ${c.title}: ${parts.join(' • ')}.`, 'quest'); return true;
  }
  public recomputeHeroStats(hero: HeroState): void {
    const def = HERO_CLASSES[hero.classId], ids = getHeroEquippedIds(hero);
    const gear = ids.map((id) => ITEM_REGISTRY[id]);
    const sum = (k: 'hpBonus' | 'atkBonus' | 'defBonus' | 'moveBonus' | 'hpRegen') => gear.reduce((a, g) => a + (g?.[k] ?? 0), 0);
    let tAtk = 0, tDef = 0, tHp = 0;
    for (const id of ids) { const tb = this.getTemperBonus(id); tAtk += tb.atk; tDef += tb.def; tHp += tb.hp; }
    hero.maxHp = def.baseHp + (hero.level - 1) * 6 + (hero.wellFed ? 6 : 0) + (this.hasBlessing('harvest_vigor') ? 8 : 0) + sum('hpBonus') + tHp;
    hero.hp = Math.min(hero.hp, hero.maxHp);
    const rawRegen = BASE_OOC_HP_REGEN + (hero.wellFed ? 0.08 : 0) + (this.hasBlessing('warm_hearth_aura') ? 0.15 : 0) + sum('hpRegen');
    hero.hpRegen = Math.round(rawRegen * (this.hasBlessing('benediction') ? 1.25 : 1) * 100) / 100;
    hero.attackBonus = def.baseAtk + Math.floor((hero.level - 1) * 1.5) + (hero.wellFed ? 1 : 0) + sum('atkBonus') + tAtk;
    hero.defense = def.baseDef + (this.hasBlessing('iron_reap') ? 1 : 0) + sum('defBonus') + tDef;
    hero.moveRange = def.baseMove + sum('moveBonus') + (this.state.fadasGraceActive ? 1 : 0);
  }
  public tickOutOfCombatRegen(dt: number): boolean {
    const st = this.state;
    if (st.mode !== 'exploration' || st.activeModal === 'combat_victory' || st.activeModal === 'victory' || dt <= 0) return false;
    const stepDt = Math.min(dt, 0.25); let changed = false;
    for (let i = 0; i < st.party.length; i++) {
      const h = st.party[i];
      if (!h || h.hp <= 0 || h.hp >= h.maxHp) { this.regenCarry[i] = 0; continue; }
      const acc = (this.regenCarry[i] ?? 0) + (h.hpRegen > 0 ? h.hpRegen : BASE_OOC_HP_REGEN) * stepDt;
      if (acc >= 1) { const gain = Math.min(h.maxHp - h.hp, Math.floor(acc)); h.hp += gain; this.regenCarry[i] = acc - gain; changed = true; }
      else this.regenCarry[i] = acc;
    }
    if (changed) this.emitChange(); return changed;
  }
  public grantXpAndGold(xp: number, gold: number): Array<{ heroName: string; newLevel: number }> {
    this.state.gold += Math.round(gold * (this.hasBlessing('prospectors_eye') ? 1.35 : 1.0));
    const levelUps: Array<{ heroName: string; newLevel: number }> = [];
    for (const hero of this.state.party) {
      hero.xp += xp;
      while (hero.level < 5 && hero.xp >= getXpForNextLevel(hero.level)) {
        const prevMax = hero.maxHp; hero.xp -= getXpForNextLevel(hero.level); hero.level += 1; this.recomputeHeroStats(hero);
        hero.hp = Math.min(hero.maxHp, Math.max(1, hero.hp) + Math.max(0, hero.maxHp - prevMax));
        levelUps.push({ heroName: hero.name, newLevel: hero.level }); this.notifyToast(`⭐ ${hero.name} reached Level ${hero.level}!`, 'quest');
      }
    }
    this.emitChange(); return levelUps;
  }
  public restAtCamp(): void {
    this.state.fadasGraceActive = false;
    for (const hero of this.state.party) { hero.wellFed = false; this.recomputeHeroStats(hero); hero.hp = hero.maxHp; hero.cooldowns = {}; }
    if (this.hasBlessing('trail_craft')) { this.addItem('con_rowan_tonic', 1); this.notifyToast('Rested by the hearth! Trail-Craft brewed +1 free Rowan Tonic.', 'quest'); }
    else this.notifyToast('The party rested by the hearth. All HP & skills restored.', 'info');
    this.emitChange();
  }
  public adjustSuspicion(delta: number, reason?: string): number {
    let effDelta = delta > 0 && this.partyHasPassive('yellow_cross_disguise') ? Math.max(1, Math.round(delta * 0.5)) : delta;
    if (effDelta > 0 && this.partyHasPassive('parfait_consolamentum')) effDelta = Math.max(1, Math.round(effDelta * 0.75));
    this.state.inquisitionSuspicion = Math.max(0, Math.min(100, Math.round(this.state.inquisitionSuspicion + effDelta)));
    if (reason) this.notifyToast(`⚖️ Tribunal Suspicion ${effDelta >= 0 ? `+${effDelta}` : effDelta}% (${reason})`, effDelta > 0 ? 'combat' : 'quest');
    this.emitChange(); return this.state.inquisitionSuspicion;
  }
  public adjustOstalTrust(ostalId: OstalId, delta: number): number {
    this.state.ostalTrust[ostalId] = Math.max(0, Math.min(100, Math.round((this.state.ostalTrust[ostalId] ?? 0) + delta)));
    if (delta !== 0) this.notifyToast(`🏠 Ostal ${ostalId[0].toUpperCase() + ostalId.slice(1)} Trust ${delta > 0 ? `+${delta}` : delta}`, delta > 0 ? 'quest' : 'info');
    this.emitChange(); return this.state.ostalTrust[ostalId];
  }
  public grantProfessionXp(profId: ProfessionId, xp: number): void {
    const p = this.state.professions[profId]; if (!p || xp <= 0) return;
    p.xp += xp;
    while (p.level < 5 && p.xp >= getProfessionXpThreshold(p.level)) { p.xp -= getProfessionXpThreshold(p.level); p.level += 1; this.notifyToast(`✨ ${profId[0].toUpperCase() + profId.slice(1)} reached Level ${p.level}!`, 'quest'); }
    this.emitChange();
  }
  private grantGatherXpForItem(itemId: string): void {
    if (itemId === 'mat_mountain_rue' || itemId === 'mat_golden_gentian' || itemId === 'mat_frost_lavender' || itemId === 'mat_ironroot' || itemId === 'mat_pyrenean_beeswax' || itemId === 'mat_fadas_spring_moss') this.grantProfessionXp('herbalism', 18);
    else if (itemId === 'mat_aragon_rock_salt') this.grantProfessionXp('cooking', 16);
    else if (itemId === 'mat_pyrenean_fleece') this.grantProfessionXp('woolcraft', 18);
    else if (itemId === 'mat_ariege_iron_ore' || itemId === 'mat_roman_silver_ore' || itemId === 'mat_black_pine_charcoal') this.grantProfessionXp('smithing', 18);
  }
  public craftProfessionRecipe(recipeId: string): boolean {
    const rec = CRAFT_RECIPES.find((r) => r.id === recipeId); if (!rec) return false;
    const p = this.state.professions[rec.profession];
    if (!p || p.level < rec.minLevel) { this.notifyToast(`Requires ${rec.profession} Lv ${rec.minLevel}.`, 'info'); return false; }
    const atStation = this.state.activeCraftStation?.profession === rec.profession;
    const goldCost = atStation ? 0 : rec.goldCost;
    if (this.state.gold < goldCost) { this.notifyToast(`Need ${goldCost}g to craft ${rec.name}.`, 'info'); return false; }
    for (const m of rec.materials) if (this.getItemQty(m.itemId) < m.qty) { this.notifyToast(`Missing ${m.qty}× ${ITEM_REGISTRY[m.itemId]?.name ?? m.itemId}.`, 'info'); return false; }
    this.state.gold -= goldCost; for (const m of rec.materials) this.consumeItem(m.itemId, m.qty);
    const resItem = ITEM_REGISTRY[rec.resultItemId], bonusQty = atStation && resItem && !isEquipSlot(resItem.slot) ? 1 : 0;
    const finalQty = rec.qty + bonusQty, finalXp = atStation ? Math.round(rec.xpReward * 1.5) : rec.xpReward;
    this.addItem(rec.resultItemId, finalQty); p.crafted += 1; this.grantProfessionXp(rec.profession, finalXp);
    this.notifyToast(`🔨 Crafted ${finalQty}× ${resItem?.name ?? rec.name}${atStation ? ' (Station Bonus!)' : ''}! (+${finalXp} ${rec.profession} XP)`, 'quest');
    this.autoSave(); return true;
  }
  public advanceTimeTo(targetHour: number, withRest = false): void {
    this.state.timeOfDayHours = ((targetHour % 24) + 24) % 24; if (withRest) this.restAtCamp();
    eventBus.emit('time:changed', { hours: this.state.timeOfDayHours });
    this.notifyToast(isNightCurfew(this.state.timeOfDayHours) ? '🌙 Night Curfew falls over Pays d’Aillou — stalls shutter and secret foganhas stir.' : '🌅 Morning light breaks over Montaillou and the high passes.', 'info');
    this.emitChange();
  }
  private lastTimeEmitHour = 10.5;
  public tickTimeOfDay(dt: number): void {
    if (this.state.mode !== 'exploration' || this.isWorldInputBlocked() || this.state.zone !== 'overworld' || dt <= 0) return;
    this.state.timeOfDayHours = (this.state.timeOfDayHours + Math.min(dt, 0.2) * 0.05) % 24;
    if (Math.abs(this.state.timeOfDayHours - this.lastTimeEmitHour) >= 0.08) { this.lastTimeEmitHour = this.state.timeOfDayHours; eventBus.emit('time:changed', { hours: this.state.timeOfDayHours }); }
  }
  public unlockBook(bookId: string, title?: string): void {
    if (this.state.unlockedBooks.includes(bookId)) return;
    this.state.unlockedBooks.push(bookId); if (title) this.notifyToast(`📖 Codex Unlocked: ${title}`, 'clue');
    eventBus.emit('book:unlocked', { bookId }); this.emitChange();
  }
  public addClue(clueText: string): void { if (!clueText || this.state.discoveredClues.includes(clueText)) return; this.state.discoveredClues.push(clueText); this.notifyToast(`🔍 New Clue: ${clueText.slice(0, 68)}`, 'clue'); this.emitChange(); }
  public recordDialogueNode(dialogueId: string, nodeId: string): void {
    if (!dialogueId || !nodeId) return;
    const arr = (this.state.seenDialogueNodes[dialogueId] ??= []);
    if (!arr.includes(nodeId)) arr.push(nodeId);
    const hist = (this.state.dialogueHistory[dialogueId] ??= []), last = hist[hist.length - 1];
    if (!last || last.nodeId !== nodeId || last.choiceIndex !== undefined) hist.push({ nodeId });
  }
  public recordDialogueChoice(dialogueId: string, nodeId: string, choiceIndex: number): void {
    if (!dialogueId || !nodeId || choiceIndex < 0) return;
    const hist = (this.state.dialogueHistory[dialogueId] ??= []), last = hist[hist.length - 1];
    if (last && last.nodeId === nodeId && last.choiceIndex === undefined) last.choiceIndex = choiceIndex;
    else hist.push({ nodeId, choiceIndex });
  }
  public setQuestNote(questId: string, note: string): void {
    if (!questId) return;
    const clean = note.slice(0, 2000);
    if (clean) this.state.questNotes[questId] = clean; else delete this.state.questNotes[questId];
  }
  public isCryptUnlocked(): boolean { return this.state.cleansedHearths.length >= 7; }
  public cleanseHearth(hearthNumber: number): void {
    if (this.state.cleansedHearths.includes(hearthNumber)) return;
    this.state.cleansedHearths.push(hearthNumber); this.grantXpAndGold(35, 40);
    if (hearthNumber === 4 || hearthNumber === 7) this.addItem('mat_black_hearth_ember', 1);
    if (this.state.cleansedHearths.length >= 7) { this.notifyToast('🔥 All 7 Hearth-Stones cleansed! The ley-lines converge behind Château de Montaillou — the hidden Sunken Crypt has unsealed!', 'quest'); eventBus.emit('crypt:unsealed'); }
    else this.notifyToast(`🔥 Hearth-Stone #${hearthNumber} Cleansed! (${this.state.cleansedHearths.length}/7)`, 'quest');
    eventBus.emit('hearth:cleansed', { hearthNumber });
    if (HEARTH_BLESSING_CHOICES[hearthNumber]) { this.state.pendingBlessingHearth = hearthNumber; this.state.activeModal = 'blessing'; eventBus.emit('modal:changed', { modal: 'blessing' }); }
    this.autoSave(); this.emitChange();
  }
  public notifyToast(text: string, tone: 'info' | 'clue' | 'combat' | 'quest' = 'info'): void { this.state.toastMessage = text; eventBus.emit('toast', { text, tone }); }
  public emitChange(): void { eventBus.emit('state:changed'); }
}
export interface WellActionDef {
  id: string; icon: string; closeOnRun?: boolean; label: (hero: HeroState, well: WellTarget) => string;
  detail: (hero: HeroState, well: WellTarget) => string; isAvailable?: (hero: HeroState, well: WellTarget) => boolean;
  run: (store: GameStateStore, heroIndex: number, well: WellTarget) => void;
}
export const WELL_ACTIONS: WellActionDef[] = [{
  id: 'drink', icon: '💧', closeOnRun: true, label: (hero) => `Drink Cold Spring Water (${hero.name})`,
  detail: (hero) => { const pot = gameStore.getWellDrinkHeal(hero), miss = Math.max(0, hero.maxHp - hero.hp); return miss > 0 ? `Restores +${Math.min(pot, miss)} HP (${hero.hp}/${hero.maxHp} HP)` : `Full Vigor (${hero.hp}/${hero.maxHp} HP) — take a cool, refreshing draught`; },
  run: (store, heroIndex, well) => {
    const hero = store.state.party[heroIndex]; if (!hero) return;
    const healed = Math.min(Math.max(0, hero.maxHp - hero.hp), store.getWellDrinkHeal(hero)); hero.hp += healed;
    eventBus.emit('well:action', { actionId: 'drink', heroIndex, well });
    store.notifyToast(healed > 0 ? `💧 ${hero.name} drinks cold spring water from the ${well.label} (+${healed} HP)!` : `💧 ${hero.name} drinks deeply from the ${well.label} — cold, pure mountain water!`, 'info');
    store.emitChange();
  },
}];
export const gameStore = new GameStateStore();