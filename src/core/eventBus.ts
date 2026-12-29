import type { ActiveModal, GameMode, LightingPreset, LootContainerState, ShopId, UIThemeId, WellTarget, ZoneId } from './types';

export interface GameEvents {
  'state:changed': void;
  'mode:changed': { mode: GameMode };
  'modal:changed': { modal: ActiveModal };
  'theme:changed': { theme: UIThemeId };
  'lighting:changed': { lighting: LightingPreset };
  'zone:changed': { zone: ZoneId; spawnX: number; spawnZ: number; regionId?: string };
  'region:changed': { regionId: string; regionName: string };
  'party:moveTo': { x: number; z: number };
  'party:teleported': { x: number; z: number };
  'dialogue:open': { dialogueId: string; startNode?: string };
  'dialogue:close': void;
  'dialogue:choice': { dialogueId: string; nodeId: string; choiceLabel: string; tag?: string };
  'shop:open': { shopId: ShopId };
  'well:action': { actionId: string; heroIndex: number; well: WellTarget };
  'hearth:cleansed': { hearthNumber: number };
  'crypt:unsealed': void;
  'pickup:collected': { pickupId: string; kind: 'book' | 'ore' | 'herb' | 'fleece' | 'cask' | 'bounty' | 'loot' | 'inspect'; regionId: string };
  'book:unlocked': { bookId: string };
  'time:changed': { hours: number };
  'loot:emptied': { container: LootContainerState };
  'journal:openBook': { bookId: string };
  'journal:openTribunal': void;
  'journal:openQuests': { questIds: string[]; newlyAdded: boolean; sourceLabel: string };
  'item:used': { itemId: string; heroIndex: number };
  'equipment:changed': { heroIndex?: number };
  'brazier:lit': void;
  'combat:start': { enemyInstanceIndices: number[]; regionId: string; initiatorHeroIndex?: number; engagedEnemyInstanceIndex?: number };
  'combat:end': { victory: boolean; xpGained: number; goldGained: number; defeatedAssets: string[]; regionId: string };
  'combat:selectAbility': { abilityId: string };
  'combat:endTurn': void;
  'combat:popup': { worldX: number; worldY: number; worldZ: number; text: string; tone: 'damage' | 'crit' | 'heal' | 'status' };
  'combat:callout': { text: string; tone?: 'hero' | 'enemy' | 'heal' | 'turn' };
  'audio:playTrack': { trackId: string; manual?: boolean };
  'audio:contextChanged': void;
  'camera:focusHero': void;
  'camera:preset': { x: number; y: number; z: number; dist: number; yaw: number; pitch: number };
  'world:settingsChanged': void;
  'world:regenerated': { seed: number };
  'scene:shadowsDirty': void;
  'banter:show': { speaker: string; text: string };
  'autosave:flash': void;
  'toast': { text: string; tone?: 'info' | 'clue' | 'combat' | 'quest' };
}

type Handler<T> = (payload: T) => void;

class TypedEventBus {
  private listeners = new Map<keyof GameEvents, Set<Handler<unknown>>>();

  on<K extends keyof GameEvents>(event: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as Handler<unknown>);
    return () => {
      set?.delete(handler as Handler<unknown>);
    };
  }

  emit<K extends keyof GameEvents>(
    event: K,
    ...args: GameEvents[K] extends void ? [] : [GameEvents[K]]
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    const payload = args[0];
    for (const fn of set) {
      fn(payload);
    }
  }
}

export const eventBus = new TypedEventBus();
