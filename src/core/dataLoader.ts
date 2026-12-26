import type { SoundtrackManifest, StoryData, WorldData } from './types';
import { getDetailTexture } from '../engine/MaterialEnhancer';
import { getBiomeAtlasTexture } from '../engine/TabletopTerrain';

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

  cachedData = { world, story, soundtrack };
  return cachedData;
}

export function getCachedGameData(): LoadedGameData | null {
  return cachedData;
}
