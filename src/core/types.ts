export type UIThemeId = 'obsidian' | 'parchment' | 'minimal';
export type GameLanguage = 'en' | 'enm' | 'oci' | 'nl';
export type ToneMappingMode = 'neutral' | 'agx' | 'aces';
export type LightingPreset = 'tabletop' | 'alpine' | 'golden' | 'soft' | 'twilight' | 'clean_tabletop' | 'classic' | 'crypt';
export type GroundTexturePreset = 'default' | 'pyrenean_detailed' | 'handpainted_storybook' | 'lush_wildflower' | 'autumn_ochre' | 'gritty_dark_age';
export type GroundGrassStyle = 'preset' | 'default' | 'alpine_clover' | 'painterly_tufts' | 'wildflower_meadow' | 'autumn_heath' | 'moorland_sedge';
export type GroundRoadStyle = 'preset' | 'default' | 'rutted_gravel' | 'ochre_stepping' | 'mossy_loam' | 'autumn_leaf_track' | 'muddy_slate';
export type GroundPavedStyle = 'preset' | 'default' | 'river_cobble_lause' | 'storybook_fieldstone' | 'mossy_roman' | 'honey_sandstone' | 'dark_basalt';
export type GroundRockStyle = 'preset' | 'default' | 'stratified_karst' | 'painterly_crag' | 'sprouting_terrace' | 'harvest_stubble' | 'weathered_slate';
export type RockVisualStyle = 'classic' | 'textured_limestone' | 'stratified_karst' | 'chiseled_slabs' | 'painterly_gouache';
export type MountainRockMode = 'style' | 'broad_planar' | 'pure_terrain' | 'full_voronoi';
export type CliffRockPreset = 'auto_regional' | 'pyrenean_karst' | 'craggy_slate' | 'mossy_gorge' | 'layered_ochre' | 'granite_boulders' | 'alpine_frost' | 'terrain_only';
export interface CliffGeneratorParams { blockScale: number; density: number; protrusion: number; cleavageSharpness: number; strataStepping: number; strataTilt: number; fissureDepth: number; talusAmount: number; mossCap: number; slopeThreshold: number; }
export type WaterStylePreset = 'classic' | 'crystal_jade' | 'glacial_turquoise' | 'painterly_storybook' | 'dark_age_slate';
export interface WaterStyleParams {
  riverbedCobbles: boolean; wetShoreline: boolean; obstacleWakes: boolean; curvedWaterfalls: boolean;
  flowSpeed: number; foamIntensity: number; reflectionStrength: number; shallowsClarity: number;
}
export type TreeStylePreset = 'classic' | 'pyrenean_pine_oak' | 'painterly_gouache' | 'chiseled_faceted' | 'autumn_tapestry' | 'dark_age_chronicle';
export interface TreeStyleParams { leafDetail: number; macroScale: number; paletteHarmony: number; canopyDepth: number; }
export type GraphicsQuality = 'performance' | 'balanced' | 'ultra';
export type GameMode = 'party_select' | 'exploration' | 'combat' | 'dialogue';
export type WindowPanelId = 'bag' | 'loot' | 'journal' | 'map' | 'settings' | 'camp' | 'shop';
export type ActiveModal = 'none' | WindowPanelId | 'well' | 'poi' | 'blessing' | 'combat_victory' | 'victory';
export type WindowDockSlot = 'float' | 'center' | 'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'left-top' | 'left-bottom' | 'right-top' | 'right-bottom';
export interface WindowLayoutState { dock: WindowDockSlot; x: number; y: number; w: number; h: number; pinned?: boolean; collapsed?: boolean; }
export type HudGroupId = 'region' | 'quest' | 'status' | 'party' | 'actions' | 'notifications';
export type HudDockSlot = 'top-left' | 'top-center' | 'top-right' | 'left-center' | 'right-center' | 'bottom-left' | 'bottom-center' | 'bottom-right' | 'free';
export interface HudWidgetPlacement { zone: HudDockSlot; xPct?: number; yPct?: number; }
export interface UIWorkspaceLayout { windows: Partial<Record<WindowPanelId, WindowLayoutState>>; hud: Record<HudGroupId, HudWidgetPlacement>; }
export type ArmorEquipSlot = 'head' | 'torso' | 'cloak' | 'gloves' | 'legs' | 'boots';
export type EquipSlot = 'weapon' | ArmorEquipSlot | 'relic' | 'ring';
export type HeroClassId = 'knight' | 'mage' | 'ranger' | 'cleric' | 'rogue';
export type ZoneId = 'overworld' | 'dungeon_pass_cavern' | 'dungeon_crossroads_hideout' | 'dungeon_mill_cellars' | 'dungeon_river_grotto' | 'dungeon_mines' | 'dungeon_abbey_crypt' | 'dungeon_watchtower_vault' | 'dungeon_crypt' | (string & {});
export type VitalityBand = 'stalwart' | 'bloodied' | 'last_stand';
export type StatusEffectId = 'burning' | 'chilled' | 'bleeding' | 'staggered' | 'guarded' | 'hexed' | 'rooted';
export type ShopId = 'blacksmith' | 'apothecary' | 'peddler' | 'tavern' | 'herbalist' | 'stall_montaillou_produce' | 'stall_montaillou_wool' | 'stall_montaillou_herbs' | 'stall_valfoix_draper' | 'stall_valfoix_produce' | 'stall_valfoix_spice' | 'stall_valfoix_cheese' | 'stall_valfoix_iron' | 'stall_ax_wool_spice';
export type OstalId = 'maury' | 'planissoles' | 'clergue' | 'lizier' | 'authie';
export type ProfessionId = 'herbalism' | 'cooking' | 'woolcraft' | 'smithing';
export type TimePhase = 'dawn' | 'day' | 'dusk' | 'night';
export interface ProfessionProgress { level: number; xp: number; crafted: number; }
export type GroundHazardKind = 'fire' | 'oil' | 'ice' | 'smoke' | 'snare' | 'caltrops' | 'banner' | 'hearth_tile';
export type HearthBlessingId = 'surefooted' | 'hunters_blood' | 'hearth_spark' | 'trail_craft' | 'harvest_vigor' | 'iron_reap' | 'clear_waters' | 'winters_edge' | 'silver_tempered' | 'prospectors_eye' | 'benediction' | 'unshaken' | 'beacons_fury' | 'warm_hearth_aura';
export interface CustomLightingSettings {
  toneMapping: ToneMappingMode; exposure: number; sunIntensity: number; ambientIntensity: number;
  fillIntensity: number; rimIntensity: number; sunWarmth: number; sunElevation: number; heroBrightness: number; emissiveGlow: number; fogAmount: number;
}
export interface ActiveStatus { id: StatusEffectId; turns: number; potency: number; }
export interface AbilityDef {
  id: string; name: string; icon: string;
  kind: 'melee' | 'ranged' | 'combo_charge' | 'combo_strafe' | 'heal' | 'aoe' | 'buff' | 'trap';
  range: number; damageMin: number; damageMax: number; cooldown: number; description: string;
  healAmount?: number; aoeRadius?: number; accent?: string;
  statusEffect?: StatusEffectId; statusTurns?: number; statusPotency?: number;
  bandTag?: VitalityBand; knockback?: number; pull?: number; groundHazard?: GroundHazardKind;
  freeAction?: boolean; cleanse?: boolean; shatterChilled?: boolean; detonateBurn?: boolean;
  bonusVsBleed?: boolean; resetOnKill?: boolean; taunt?: boolean; riposte?: boolean;
  reviveAllies?: boolean; damageSplit?: boolean; markQuarry?: boolean; pierceLine?: boolean;
  dispel?: boolean; tacticalTarget?: 'ally' | 'enemy';
  atkMod?: number; defMod?: number; moveMod?: number; modTurns?: number;
  selfSmoke?: boolean; interruptTelegraph?: boolean;
  ignoreDef?: number; lifesteal?: number; drainCooldowns?: number;
  sfx?: 'sword' | 'bow' | 'fire' | 'frost' | 'bell' | 'smoke' | 'trap' | 'heal' | 'magic';
}
export interface ResolveBandSpec { moveDelta: number; atkDelta: number; defDelta: number; abilities: AbilityDef[]; }
export interface HeroClassDef {
  id: HeroClassId; name: string; title: string; classTag: string; modelAsset: string;
  portraitEmoji: string; accentColor: string;
  baseHp: number; baseMove: number; baseDef: number; baseAtk: number;
  lore: string; passiveName: string; passiveDesc: string;
  bands: Record<VitalityBand, ResolveBandSpec>;
  abilities: AbilityDef[]; freeAbility: AbilityDef; bloodiedAbility: AbilityDef; lastStandAbility: AbilityDef;
  startingWeapon: string; startingArmorSet: string;
}
export interface HeroState {
  classId: HeroClassId; name: string; title: string; classTag: string; modelAsset: string; accentColor: string;
  level: number; xp: number; maxHp: number; hp: number; hpRegen: number; moveRange: number; attackBonus: number; defense: number;
  weaponId: string; headId: string; torsoId: string; cloakId: string; glovesId: string; legsId: string; bootsId: string;
  relicId: string | null; ringId: string | null;
  wellFed: boolean; cooldowns: Record<string, number>; gridX: number; gridZ: number;
}
export interface EnemyDef {
  asset: string; name: string; role: string; tier: 'beast' | 'soldier' | 'occult' | 'miniboss' | 'boss';
  maxHp: number; moveRange: number; attackRange: number; damageMin: number; damageMax: number;
  defense: number; xpReward: number; goldReward: number;
  lootItemId?: string; lootPool?: string[]; lootChance?: number; isBoss?: boolean; bossTrackId?: string; signatureTrait?: string;
  freeAbility?: AbilityDef; abilities?: AbilityDef[];
}
export interface ItemDef {
  id: string; name: string;
  slot: EquipSlot | 'consumable' | 'throwable' | 'material' | 'quest';
  rarity: 'common' | 'uncommon' | 'rare' | 'relic'; setId?: string;
  icon: string; image?: string; weight?: number; value: number; description: string;
  atkBonus?: number; defBonus?: number; hpBonus?: number; hpRegen?: number; moveBonus?: number; rangeBonus?: number;
  healHp?: number; buffAtk?: number; buffMove?: number; cleanseAll?: boolean; cureBleed?: boolean;
  throwKind?: 'oil' | 'holy_water' | 'frost_salt' | 'ash_chalk' | 'snare';
  passiveId?: string; passiveText?: string;
}
export interface InventoryEntry { itemId: string; qty: number; }
export interface LootContainerState {
  key: string; kind: 'chest' | 'pickup'; title: string; subtitle: string;
  zoneId: ZoneId; regionId: string; instanceIndex?: number; pickupId?: string; pickupKind?: WorldPickupData['kind'];
  gold: number; bookId?: string; items: InventoryEntry[]; xpGranted?: boolean;
}
export interface GameSettings {
  theme: UIThemeId; language: GameLanguage; musicVolume: number; sfxVolume: number; musicMuted: boolean;
  autoRegionMusic: boolean; ambientAudio: boolean; preferredTrackOverride: string | null;
  lighting: LightingPreset; lightingCustom: CustomLightingSettings; lightingCustomized: boolean;
  groundTexturePreset: GroundTexturePreset; groundGrassStyle: GroundGrassStyle; groundRoadStyle: GroundRoadStyle;
  groundPavedStyle: GroundPavedStyle; groundRockStyle: GroundRockStyle; groundMicroDetail: number; groundDefaultsV?: number;
  rockStyle: RockVisualStyle; mountainRockMode: MountainRockMode; rockDefaultsV?: number;
  cliffPreset: CliffRockPreset; cliffParams: CliffGeneratorParams; cliffCustomized: boolean;
  waterPreset: WaterStylePreset; waterParams: WaterStyleParams; waterCustomized: boolean; waterDefaultsV?: number;
  treePreset: TreeStylePreset; treeParams: TreeStyleParams; treeCustomized: boolean; treeDefaultsV?: number;
  showGrid: boolean; showMovementPath: boolean; streetView: boolean; highQualityShadows: boolean; cameraFollowOnMove: boolean;
  graphicsQuality: GraphicsQuality; hideCooldownAbilities: boolean; snowFlurries: boolean;
  uiLayout: UIWorkspaceLayout;
}
export interface WellTarget { wellKey: string; label: string; region: string; instanceIndex: number; x: number; baseY: number; z: number; }
export interface PoiTarget { poiKey: string; asset: string; label: string; region: string; zone: ZoneId; instanceIndex: number; x: number; baseY: number; z: number; yaw: number; }
export interface StallTarget { stallKey: string; label: string; shopId: ShopId; region: string; instanceIndex: number; x: number; baseY: number; z: number; yaw: number; frontX: number; frontZ: number; }
export interface SignpostTarget { key: string; label: string; region: string; instanceIndex: number; x: number; baseY: number; z: number; }
export interface WorldInstance { asset: string; x: number; y: number; z: number; yaw: number; scale: number; region: string; label?: string; }
export interface WorldLeyLine { id: number; name: string; from: [number, number, number]; to: [number, number, number]; }
export type FurnitureStyle = 'bookshelf' | 'study_table' | 'lectern' | 'chest_coffer' | 'larder' | 'alchemy_table' | 'workbench' | 'shrine_cabinet';
export interface WorldPickupData {
  id: string; zone: ZoneId; region: string; kind: 'book' | 'ore' | 'herb' | 'fleece' | 'cask' | 'bounty' | 'brazier' | 'loot' | 'inspect';
  x: number; y?: number; z: number; yaw?: number; fixture?: FurnitureStyle; label: string;
  bookId?: string; itemId?: string; qty?: number; gold?: number; inspectText?: string; clueText?: string;
}
export interface WorldPoiAnchors {
  montaillouSpawn: [number, number]; valfoixSpawn: [number, number]; cryptCleft: [number, number, number]; cryptExit: [number, number];
  minePortal: [number, number]; mineExit: [number, number]; snowZones: Array<[number, number, number]>; chimneys: Array<[number, number, number]>;
  lightAnchors: Array<{ hex: number; x: number; y: number; z: number; intensity: number; dist: number; flicker?: boolean }>;
  bridges: Array<{ x: number; z: number; yaw: number; scale: number; halfLen: number; halfW: number }>;
  watermill?: { x: number; z: number; yaw: number; wheelX: number; wheelZ: number; dryX: number; dryZ: number };
  mineRailPorts?: Array<{ from: [number, number]; to: [number, number]; piece: string }>;
}
export interface WorldZoneData {
  id: ZoneId; name: string; width: number; depth: number; chunkSize: number; waterLevel: number;
  height: number[]; tileType: number[]; packedTerrain?: string; blockedTiles?: number[]; instances: WorldInstance[];
  leyLines?: WorldLeyLine[]; pickups?: WorldPickupData[]; poiAnchors?: WorldPoiAnchors;
}
export interface WorldRegionData {
  id: string; zone: ZoneId; badge: string; accent: string; name: string; chunks: string; spawnX?: number; spawnZ?: number;
  cam: { x: number; y: number; z: number; dist: number; yaw: number; pitch: number }; summary: string; clues: string; futureNotes?: string[];
  placed?: { total: number; terrain: number; enemies: number; npcs: number; heroes: number };
}
export interface WorldData { version: string; generatedAt: string; seed?: number; zones: Record<ZoneId, WorldZoneData>; regions: WorldRegionData[]; assetManifest?: Record<string, unknown>; }
export interface DialogueChoice { label: string; next?: string | null; tag?: string; clue?: string; reward?: string; }
export interface DialogueNode { speaker: string; mood?: string; text: string; clue?: string; choices: DialogueChoice[]; }
export interface DialogueTree { id: string; npcId: string; npcName: string; title: string; location: string; accent: string; startNode: string; nodes: Record<string, DialogueNode>; }
export interface LoreBook { id: string; title: string; format: string; region: string; accent: string; clueTag: string; body: string; }
export interface QuestDef { id: string; type: string; title: string; giver: string; region: string; summary: string; objectives: string[]; rewards: string; moralChoice?: string; }
export interface StoryData {
  version: string; generatedAt: string; meta: Record<string, unknown>;
  quests: QuestDef[]; characters: Record<string, unknown>;
  banter: Array<{ id: string; title: string; trigger: string; lines: Array<{ speaker: string; text: string }> }>;
  dialogues: DialogueTree[]; books: LoreBook[];
  bgDialogues?: Record<string, [string, string, string?, string?]>;
  bestiary: Array<{ id: string; name: string; region: string; threat: string; lore: string; tactics: string }>;
}
export interface LocaleBundle {
  quests: Record<string, { title: string; type: string; giver: string; region: string; summary: string; objectives: string[]; rewards: string }>;
  dialogues: Record<string, { npcName: string; title: string; location: string; nodes: Record<string, { speaker: string; mood?: string; text: string; clue?: string; choices: Array<{ label: string; tag?: string; clue?: string; reward?: string }> }> }>;
  bgDialogues: Record<string, [string, string, string?, string?]>;
  books: Record<string, { title: string; format: string; region: string; clueTag: string; body: string }>;
  bestiary: Record<string, { name: string; region: string; threat: string; lore: string; tactics: string }>;
  banter: Record<string, { title: string; lines: Array<{ speaker: string; text: string }> }>;
  tracks: Record<string, { title: string; category: string; mode: string; where: string; instruments: string[]; desc: string }>;
  mapShortLabels: Record<string, string>;
  exact: Record<string, string>;
  patterns: Array<[string, string, string?]>;
}
export interface LocalesData { version: string; enm: LocaleBundle; oci: LocaleBundle; nl: LocaleBundle; }
export interface SoundtrackTrack {
  id: string; title: string; category: 'village' | 'city' | 'explore' | 'dungeon' | 'combat' | 'boss';
  option: string; mode: string; bpm: number; inspiration: string; where: string;
  instruments: string[]; desc: string; duration: number;
}
export interface SoundtrackManifest { tracks: SoundtrackTrack[]; }
export interface DialogueLogTurn { nodeId: string; choiceIndex?: number; }
export interface QuestProgress { status: 'active' | 'completed'; completedObjectives: number[]; }
export interface BossTelegraph {
  casterUid: string; casterName: string; abilityName: string;
  tiles: Array<{ x: number; z: number }>; damageMin: number; damageMax: number;
  statusEffect?: StatusEffectId; knockback?: number; requiresLoS?: boolean; originX?: number; originZ?: number;
}
export interface GroundHazard { id: string; kind: GroundHazardKind; x: number; z: number; turns: number; ownerIsHero: boolean; potency: number; }
export interface CombatUnit {
  uid: string; isHero: boolean; heroIndex?: number; worldInstanceIndex?: number;
  name: string; asset: string; hp: number; maxHp: number; moveRange: number; attackRange: number;
  damageMin: number; damageMax: number; defense: number; gridX: number; gridZ: number;
  hasMoved: boolean; hasActed: boolean; hasUsedFreeAction?: boolean; cooldowns?: Record<string, number>;
  tacticalAtkMod?: number; tacticalDefMod?: number; tacticalMoveMod?: number; tacticalModTurns?: number;
  statuses: ActiveStatus[]; isBoss?: boolean; def?: EnemyDef; intentText?: string;
  riposteCharges?: number; tauntTurns?: number; quarryMarkedTurns?: number; linkedWithUid?: string | null;
  undyingGritUsed?: boolean; petrifiedShell?: boolean; harmonicWard?: boolean;
  enragedTriggered?: boolean; phase2Triggered?: boolean; phase3Triggered?: boolean;
  wineBuffTurns?: number; astrolabeUsed?: boolean; rosaryUsed?: boolean;
  isSummon?: boolean; summonKind?: 'acolyte' | 'sheep_wisp';
}
export interface CombatState {
  active: boolean; round: number; turn: 'party' | 'enemy'; activeHeroIndex: number;
  selectedAbilityId: string; selectedThrowableId: string | null; selectedTargetUid: string | null;
  comboPendingTarget?: boolean; comboPendingHindered?: boolean; autoEndingTurn?: boolean;
  units: CombatUnit[]; telegraphs: BossTelegraph[]; hazards: GroundHazard[];
  braziersLit: boolean; log: string[]; regionId: string;
}
export interface CombatVictorySummary {
  xpGained: number; goldGained: number; lootItemIds: string[];
  levelUps: Array<{ heroName: string; newLevel: number }>; defeatedNames: string[];
}
export interface SaveSlotMeta {
  slot: number; exists: boolean; savedAt?: string; partyNames?: string;
  regionName?: string; avgLevel?: number; hearths?: number; gold?: number;
}
export interface GameState {
  worldSeed: number; mode: GameMode; activeModal: ActiveModal; openWindows: WindowPanelId[]; hudEditMode: boolean; zone: ZoneId; currentRegionId: string;
  party: HeroState[]; selectedHeroIndex: number; gold: number; inventory: InventoryEntry[]; bagSlots: Array<string | null>;
  temperedLevels: Record<string, number>; discoveredRegions: string[]; cleansedHearths: number[];
  hearthBlessings: Record<number, HearthBlessingId>; pendingBlessingHearth: number | null;
  pendingDungeonExitPrompt?: { hearthNumber: number; blessingId: HearthBlessingId } | null;
  defeatedEnemyKeys: string[]; openedChestKeys: string[]; collectedPickupKeys: string[];
  lootContainers: Record<string, LootContainerState>; activeLootKey: string | null;
  unlockedBooks: string[]; discoveredClues: string[]; moralFlags: Record<string, string>;
  questProgress: Record<string, QuestProgress>; seenDialogueNodes: Record<string, string[]>; dialogueHistory: Record<string, DialogueLogTurn[]>; questNotes: Record<string, string>;
  inquisitionSuspicion: number; ostalTrust: Record<OstalId, number>;
  professions: Record<ProfessionId, ProfessionProgress>; timeOfDayHours: number;
  activeDialogueId: string | null; activeDialogueNodeId: string | null; activeShopId: ShopId | null; activeWell: WellTarget | null; activePoi: PoiTarget | null;
  activeCraftStation: { profession: ProfessionId; label: string; poiKey: string } | null;
  usedPoiActionKeys: string[]; clearedCordonKeys: string[]; fadasGraceActive: boolean;
  endingChoice: 'rekindle' | 'black_ember' | null; enemiesSlainCount: number; seenBanterIds: string[];
  dismissedControlsHint: boolean; activeSaveSlot: number;
  combatVictorySummary: CombatVictorySummary | null; combat: CombatState | null;
  settings: GameSettings; toastMessage: string | null;
}