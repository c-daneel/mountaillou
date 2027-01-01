import * as THREE from 'three';
import type { CharacterActorHandle } from '../char/characterActor';
import { resolveHeroPreset } from '../char/characterPresets';
import type { HeroState } from '../core/types';
import { getHeroEquipSignature, type HeroGearSlots } from '../data/items';
interface HeroActorRecord { actor: CharacterActorHandle; signature: string; }
export class HeroEquipmentVisuals {
  private readonly records = new WeakMap<THREE.Object3D, HeroActorRecord>();
  public registerHeroActor(visualRoot: THREE.Object3D, actor: CharacterActorHandle, initialSignature = ''): void {
    this.records.set(visualRoot, { actor, signature: initialSignature });
  }
  public syncHero(
    visualRoot: THREE.Object3D,
    hero: Pick<HeroState, 'classId'> & Partial<HeroGearSlots>,
    temperedLevels: Record<string, number> = {},
    onUpdated?: () => void
  ): void {
    const rec = this.records.get(visualRoot);
    if (!rec) { onUpdated?.(); return; }
    const sig = getHeroEquipSignature(hero, temperedLevels);
    if (rec.signature === sig) return;
    rec.signature = sig;
    rec.actor.rebuildEquipment?.(resolveHeroPreset(hero.classId, hero, temperedLevels));
    onUpdated?.();
  }
  public update(_timeSec: number): void {}
  public disposeHero(visualRoot: THREE.Object3D): void { this.records.delete(visualRoot); }
}
export const heroEquipmentVisuals = new HeroEquipmentVisuals();
