import * as THREE from 'three';
import type { CharacterActorHandle } from '../char/characterActor';
import { resolveHeroPreset } from '../char/characterPresets';
import type { HeroState } from '../core/types';

interface HeroActorRecord {
  actor: CharacterActorHandle;
  signature: string;
}

/**
 * Shared 3D Hero Equipment Visuals Manager:
 * Synchronizes EVERY equipped Weapon, Armor, Relic, Ring, and Tempering tier onto any live
 * neutral-pose CharacterActorHandle (used in Exploration, Combat, AND the 3D Armory Paper-Doll).
 * Synchronous, zero external gear GLB fetches, instant outfit + weapon + cape + headgear rebuild.
 */
export class HeroEquipmentVisuals {
  private readonly records = new WeakMap<THREE.Object3D, HeroActorRecord>();

  public registerHeroActor(visualRoot: THREE.Object3D, actor: CharacterActorHandle, initialSignature = ''): void {
    this.records.set(visualRoot, { actor, signature: initialSignature });
  }

  public syncHero(
    visualRoot: THREE.Object3D,
    hero: Pick<HeroState, 'classId' | 'weaponId' | 'armorId' | 'relicId' | 'ringId'>,
    temperedLevels: Record<string, number> = {},
    onUpdated?: () => void
  ): void {
    const rec = this.records.get(visualRoot);
    if (!rec) {
      onUpdated?.();
      return;
    }
    const wTier = temperedLevels[hero.weaponId] ?? 0;
    const aTier = temperedLevels[hero.armorId] ?? 0;
    const sig = `${hero.classId}|w:${hero.weaponId}:${wTier}|a:${hero.armorId}:${aTier}|rel:${hero.relicId ?? ''}|rng:${hero.ringId ?? ''}`;
    if (rec.signature === sig) return;
    rec.signature = sig;

    if (rec.actor.rebuildEquipment) {
      rec.actor.rebuildEquipment(resolveHeroPreset(hero.classId, hero, temperedLevels));
    }
    onUpdated?.();
  }

  public update(_timeSec: number): void {
    // Floating relics & weapon pendulums are driven inside CharacterActorHandle.update()
  }

  public disposeHero(visualRoot: THREE.Object3D): void {
    this.records.delete(visualRoot);
  }
}

export const heroEquipmentVisuals = new HeroEquipmentVisuals();
