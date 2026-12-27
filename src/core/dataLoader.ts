import type { SoundtrackManifest, StoryData, WorldData } from './types';
import { syncRegionSpawnsFromWorld } from '../data/regions';
import { getDetailTexture } from '../engine/MaterialEnhancer';
import { getBiomeAtlasTexture } from '../engine/TabletopTerrain';
import { DEFAULT_WORLD_SEED, generateProceduralOverworld } from '../world/ProceduralWorldGenerator';

export interface LoadedGameData {
  world: WorldData;
  story: StoryData;
  soundtrack: SoundtrackManifest;
}

let cachedData: LoadedGameData | null = null;

export async function loadAllGameData(): Promise<LoadedGameData> {
  if (cachedData) return cachedData;

  // Kick off browser-native off-main-thread PNG decoding for pre-baked terrain/detail atlases in parallel with JSON!
  getBiomeAtlasTexture();
  getDetailTexture();

  const [worldRes, storyRes, soundRes] = await Promise.all([
    fetch('./data/world_data.json'),
    fetch('./data/story_data.json'),
    fetch('./data/soundtrack_manifest.json'),
  ]);

  if (!worldRes.ok || !storyRes.ok || !soundRes.ok) {
    throw new Error(
      `Failed to load game data: world=${worldRes.status} story=${storyRes.status} soundtrack=${soundRes.status}`
    );
  }

  const [world, story, soundtrack] = (await Promise.all([
    worldRes.json(),
    storyRes.json(),
    soundRes.json(),
  ])) as [WorldData, StoryData, SoundtrackManifest];

  syncRegionSpawnsFromWorld(world.regions);
  cachedData = { world, story, soundtrack };
  return cachedData;
}

/**
 * Regenerates a fresh seeded procedural Pyrenean overworld live in-browser while preserving
 * handcrafted subterranean dungeons (`dungeon_mines`, `dungeon_crypt`) and asset metadata!
 */
export function regenerateWorldForSeed(seed = DEFAULT_WORLD_SEED): WorldData | null {
  if (!cachedData) return null;
  const prev = cachedData.world;
  const fresh = generateProceduralOverworld(seed, {
    dungeon_mines: prev.zones.dungeon_mines,
    dungeon_crypt: prev.zones.dungeon_crypt,
    dungeonRegions: prev.regions.filter((r) => r.zone !== 'overworld'),
    assetManifest: prev.assetManifest,
  });
  syncRegionSpawnsFromWorld(fresh.regions);
  cachedData.world = fresh;
  return fresh;
}

export function getCachedGameData(): LoadedGameData | null {
  return cachedData;
}
