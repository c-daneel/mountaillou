import * as THREE from 'three';
import type { ActorClipName, CharacterActorHandle } from '../char/characterActor';

export type AnimClipName = ActorClipName;

interface ActorEntry {
  key: string;
  actor: CharacterActorHandle;
  worldAnchor: THREE.Object3D;
  inCombat: boolean;
  moving: boolean;
  dead: boolean;
}

interface ItemUsePropVfx {
  group: THREE.Group;
  anchor: THREE.Object3D;
  age: number;
  duration: number;
  kind: 'potion' | 'food' | 'elixir' | 'wine' | 'pickup';
}

/**
 * Unified Neutral-Pose Skeletal Animation Manager for all Heroes, NPCs, Enemies & Wildlife.
 * - Drives displacement-locked stride, 2-bone terrain IK, 60Hz Verlet capes, articulated bowstrings,
 *   and smooth Explore <-> Combat stance blending on every CharacterActorHandle.
 * - Distance-culls non-combat NPC/wildlife updates beyond 72m while updating heroes and active
 *   combatants every single frame.
 * - Renders 3D potion/provision hand-prop & rising sparkle VFX during UseItem animations.
 */
export class CharacterAnimator {
  private readonly rigs = new Map<string, ActorEntry>();
  private readonly itemVfxList: ItemUsePropVfx[] = [];
  private readonly vfxRoot = new THREE.Group();
  private sceneAttached = false;

  // Shared lightweight geometries for 3D potion bottle / bread / sparkle item-use props
  private readonly bottleBodyGeo = new THREE.SphereGeometry(0.085, 8, 6);
  private readonly bottleNeckGeo = new THREE.CylinderGeometry(0.028, 0.036, 0.075, 6);
  private readonly breadGeo = new THREE.SphereGeometry(0.11, 8, 6);
  private readonly moteGeo = new THREE.OctahedronGeometry(0.042, 0);

  constructor() {
    this.vfxRoot.name = 'CharacterItemUseVfxRoot';
    this.breadGeo.scale(1.25, 0.65, 0.9);
  }

  public attachScene(scene: THREE.Scene): void {
    if (this.sceneAttached) return;
    this.sceneAttached = true;
    scene.add(this.vfxRoot);
  }

  public registerActor(
    key: string,
    actor: CharacterActorHandle,
    opts?: { worldAnchor?: THREE.Object3D; inCombat?: boolean }
  ): void {
    this.unregister(key);
    const inCombat = Boolean(opts?.inCombat);
    actor.setCombatMode(inCombat);
    const anchor = opts?.worldAnchor ?? actor.root;
    this.rigs.set(key, {
      key,
      actor,
      worldAnchor: anchor,
      inCombat,
      moving: false,
      dead: false,
    });
    // Prime initial skeletal pose & cape immediately so frame 0 is never a T-pose
    actor.update(0.016, performance.now() * 0.001, anchor);
  }

  public getActor(key: string): CharacterActorHandle | undefined {
    return this.rigs.get(key)?.actor;
  }

  public unregister(key: string, dispose = true): void {
    const existing = this.rigs.get(key);
    if (!existing) return;
    this.rigs.delete(key);
    if (dispose) {
      existing.actor.dispose();
    }
  }

  public clearByPrefix(prefix: string): void {
    for (const key of Array.from(this.rigs.keys())) {
      if (key.startsWith(prefix)) this.unregister(key, true);
    }
  }

  public hasRig(key: string): boolean {
    return this.rigs.has(key);
  }

  public setCombatStance(key: string, inCombat: boolean): void {
    const entry = this.rigs.get(key);
    if (!entry || entry.dead) return;
    if (entry.inCombat === inCombat) return;
    entry.inCombat = inCombat;
    entry.actor.setCombatMode(inCombat);
  }

  /**
   * Synchronize combat stance across all active combat participants cleanly:
   * - Pass a Set of active rig keys (heroes + engaged enemies + summons) when combat starts
   *   so ONLY combatants assume CombatIdle while town NPCs & distant beasts remain relaxed.
   * - Pass `null` when combat ends so every living hero & entity smoothly relaxes back to ExploreIdle.
   */
  public setCombatParticipants(activeKeys: Set<string> | null): void {
    for (const [key, entry] of this.rigs.entries()) {
      if (entry.dead) continue;
      const shouldFight = activeKeys !== null && activeKeys.has(key);
      if (entry.inCombat !== shouldFight) {
        this.setCombatStance(key, shouldFight);
      }
    }
  }

  public setMoving(key: string, moving: boolean, timeScale = 1.0): void {
    const entry = this.rigs.get(key);
    if (!entry || entry.dead) return;
    entry.moving = moving;
    entry.actor.setMoving(moving, timeScale);
  }

  public playOneShot(
    key: string,
    clipName: AnimClipName,
    opts?: { timeScale?: number; onDone?: () => void; holdFinalFrame?: boolean }
  ): number {
    const entry = this.rigs.get(key);
    if (!entry) {
      opts?.onDone?.();
      return 0;
    }
    if (entry.dead && clipName !== 'Death') {
      opts?.onDone?.();
      return 0;
    }

    const isDeath = clipName === 'Death' || Boolean(opts?.holdFinalFrame);
    if (isDeath) {
      entry.dead = true;
      entry.actor.setDead(true);
    }
    entry.actor.playOneShot(clipName, opts?.onDone);

    const baseDur: Record<string, number> = {
      Attack: 0.65,
      Cast: 0.65,
      Throw: 0.55,
      UseItem: 0.85,
      Hit: 0.36,
      Death: 0.90,
      Talk: 0.95,
    };
    const raw = baseDur[clipName] ?? 0.60;
    return raw / Math.max(0.25, opts?.timeScale ?? 1.0);
  }

  /**
   * Triggers the character's skeletal UseItem animation AND spawns a glowing 3D tonic bottle /
   * warm loaf / golden elixir + rising recovery motes right in front of the character!
   */
  public playItemUse(
    key: string,
    anchorObj: THREE.Object3D | undefined,
    itemKind: 'potion' | 'food' | 'elixir' | 'wine' | 'pickup' = 'potion'
  ): void {
    this.playOneShot(key, 'UseItem', { timeScale: 1.0 });
    if (!anchorObj || !this.sceneAttached) return;

    const grp = new THREE.Group();
    const colorMap: Record<ItemUsePropVfx['kind'], number> = {
      potion: 0x34d399,
      food: 0xf59e0b,
      elixir: 0xfef08a,
      wine: 0xe11d48,
      pickup: 0x38bdf8,
    };
    const hex = colorMap[itemKind];

    if (itemKind === 'food') {
      const loaf = new THREE.Mesh(
        this.breadGeo,
        new THREE.MeshBasicMaterial({ color: 0xd99b43 })
      );
      grp.add(loaf);
    } else if (itemKind !== 'pickup') {
      const glassMat = new THREE.MeshBasicMaterial({ color: hex });
      const body = new THREE.Mesh(this.bottleBodyGeo, glassMat);
      const neck = new THREE.Mesh(
        this.bottleNeckGeo,
        new THREE.MeshBasicMaterial({ color: 0xeadbc0 })
      );
      neck.position.y = 0.085;
      grp.add(body, neck);
    }

    for (let i = 0; i < 5; i++) {
      const mote = new THREE.Mesh(
        this.moteGeo,
        new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.9 })
      );
      mote.userData.isMote = true;
      mote.userData.angle = (i / 5) * Math.PI * 2;
      mote.userData.phase = i * 0.16;
      grp.add(mote);
    }

    this.vfxRoot.add(grp);
    this.itemVfxList.push({
      group: grp,
      anchor: anchorObj,
      age: 0,
      duration: 0.92,
      kind: itemKind,
    });
  }

  public update(
    dt: number,
    focusX: number,
    focusZ: number,
    timeSec?: number,
    groundFn?: (x: number, z: number) => number
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const tSec = timeSec ?? performance.now() * 0.001;

    for (const entry of this.rigs.values()) {
      const isAlwaysActive =
        entry.key.startsWith('hero_') || entry.key.startsWith('sum_') || entry.inCombat;
      if (!isAlwaysActive) {
        if (!entry.worldAnchor.visible) continue;
        const pos = entry.worldAnchor.position;
        if (Math.abs(pos.x - focusX) > 72 || Math.abs(pos.z - focusZ) > 72) continue;
      }

      entry.actor.update(safeDt, tSec, entry.worldAnchor, groundFn);
    }

    // Update 3D Item-Use hand prop & sparkle motes
    for (let i = this.itemVfxList.length - 1; i >= 0; i--) {
      const v = this.itemVfxList[i];
      v.age += safeDt;
      const t = Math.min(1, v.age / v.duration);
      const ap = v.anchor.position;
      const yaw = v.anchor.rotation.y;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);

      const lift = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      const propY = ap.y + 0.86 + lift * 0.50;
      const propDist = 0.28 + (1 - lift) * 0.10;
      v.group.position.set(ap.x + fx * propDist, propY, ap.z + fz * propDist);
      v.group.rotation.y = yaw;
      v.group.rotation.z = lift * 0.65;

      for (const child of v.group.children) {
        const m = child as THREE.Mesh;
        if (m.userData.isMote) {
          const mt = (t + m.userData.phase) % 1;
          const a = m.userData.angle + t * 4.2;
          const rad = 0.34 * (1 - mt * 0.35);
          m.position.set(Math.cos(a) * rad, -0.35 + mt * 1.15, Math.sin(a) * rad);
          m.scale.setScalar(Math.max(0.01, Math.sin(mt * Math.PI)));
        } else {
          m.scale.setScalar(t > 0.78 ? Math.max(0.01, (1 - t) / 0.22) : 1.0);
        }
      }

      if (v.age >= v.duration) {
        for (const child of v.group.children) {
          const mat = (child as THREE.Mesh).material as THREE.Material | undefined;
          mat?.dispose();
        }
        this.vfxRoot.remove(v.group);
        this.itemVfxList.splice(i, 1);
      }
    }
  }
}

export const characterAnimator = new CharacterAnimator();
