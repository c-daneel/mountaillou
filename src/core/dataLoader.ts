import type { SoundtrackManifest, StoryData, WorldData } from './types';
import { syncRegionSpawnsFromWorld } from '../data/regions';
import { getDetailTexture } from '../engine/MaterialEnhancer';
import { getBiomeAtlasTexture } from '../engine/TabletopTerrain';
import { ensureZoneTerrainUnpacked } from '../world/worldMath';

export interface LoadedGameData {
  world: WorldData;
  story: StoryData;
  soundtrack: SoundtrackManifest;
}

declare const __ASSET_VER__: string | undefined;
export const ASSET_VER = typeof __ASSET_VER__ !== 'undefined' ? __ASSET_VER__ : 'dev';
export const assetUrl = (p: string): string => `${p}${p.includes('?') ? '&' : '?'}v=${ASSET_VER}`;

let cachedData: LoadedGameData | null = null;

export async function loadAllGameData(): Promise<LoadedGameData> {
  if (cachedData) return cachedData;

  // Kick off browser-native off-main-thread PNG decoding for pre-baked terrain/detail atlases in parallel with JSON!
  getBiomeAtlasTexture();
  getDetailTexture();

  const [worldRes, storyRes, soundRes] = await Promise.all([
    fetch(assetUrl('./data/world_data.json')),
    fetch(assetUrl('./data/story_data.json')),
    fetch(assetUrl('./data/soundtrack_manifest.json')),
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

  for (const z of Object.values(world.zones)) ensureZoneTerrainUnpacked(z);
  syncRegionSpawnsFromWorld(world.regions);
  cachedData = { world, story, soundtrack };
  return cachedData;
}

export function getCachedGameData(): LoadedGameData | null {
  return cachedData;
}
