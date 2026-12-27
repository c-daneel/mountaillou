import * as THREE from 'three';

export type AnimClipName =
  | 'ExploreIdle'
  | 'ExploreWalk'
  | 'CombatIdle'
  | 'CombatWalk'
  | 'Idle'
  | 'Walk'
  | 'Attack'
  | 'Cast'
  | 'UseItem'
  | 'Throw'
  | 'Hit'
  | 'Death'
  | 'Talk';

interface RigEntry {
  key: string;
  visualRoot: THREE.Object3D;
  worldAnchor: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  activeClip: string | null;
  inCombat: boolean;
  moving: boolean;
  walkSpeed: number;
  oneShotRemaining: number;
  oneShotClip: string | null;
  oneShotOnDone?: () => void;
  dead: boolean;
}

interface ItemUsePropVfx {
  group: THREE.Group;
  anchor: THREE.Object3D;
  age: number;
  duration: number;
  kind: 'potion' | 'food' | 'elixir' | 'wine' | 'pickup';
}

const CLIP_FALLBACKS: Record<AnimClipName, AnimClipName[]> = {
  ExploreIdle: ['ExploreIdle', 'Idle'],
  ExploreWalk: ['ExploreWalk', 'Walk', 'ExploreIdle', 'Idle'],
  CombatIdle: ['CombatIdle', 'ExploreIdle', 'Idle'],
  CombatWalk: ['CombatWalk', 'ExploreWalk', 'Walk', 'CombatIdle', 'ExploreIdle', 'Idle'],
  Idle: ['ExploreIdle', 'Idle'],
  Walk: ['ExploreWalk', 'Walk', 'ExploreIdle', 'Idle'],
  Attack: ['Attack', 'Cast', 'CombatIdle', 'ExploreIdle', 'Idle'],
  Cast: ['Cast', 'Attack', 'CombatIdle', 'ExploreIdle', 'Idle'],
  UseItem: ['UseItem', 'Cast', 'Talk', 'ExploreIdle', 'Idle'],
  Throw: ['Throw', 'Attack', 'Cast', 'CombatIdle', 'ExploreIdle', 'Idle'],
  Hit: ['Hit', 'CombatIdle', 'ExploreIdle', 'Idle'],
  Death: ['Death', 'Hit', 'CombatIdle', 'Idle'],
  Talk: ['Talk', 'Cast', 'ExploreIdle', 'Idle'],
};

/**
 * Unified Three.js Skeletal Animation Manager for all Heroes, NPCs, Enemies & Wildlife.
 * - Cross-fades smoothly between Idle <-> Walk and one-shot combat / item-use / talk / death clips.
 * - Distance-culls mixer evaluation for off-screen distant NPCs to keep 60 FPS on desktop & mobile.
 * - Renders 3D potion/provision hand-prop & rising sparkle VFX during UseItem animations!
 */
export class CharacterAnimator {
  private readonly rigs = new Map<string, RigEntry>();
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

  public register(
    key: string,
    visualRoot: THREE.Object3D,
    clips: THREE.AnimationClip[],
    opts?: { randomPhase?: boolean; worldAnchor?: THREE.Object3D; inCombat?: boolean }
  ): void {
    this.unregister(key);
    if (!clips || clips.length === 0) return;

    const mixer = new THREE.AnimationMixer(visualRoot);
    const actions = new Map<string, THREE.AnimationAction>();

    for (const clip of clips) {
      // Normalize glTF NLA track names (strip ".001" suffixes if Blender appended any)
      const cleanName = clip.name.replace(/\.\d+$/, '').trim();
      const action = mixer.clipAction(clip);
      actions.set(cleanName.toLowerCase(), action);
    }

    const inCombat = Boolean(opts?.inCombat);
    const entry: RigEntry = {
      key,
      visualRoot,
      worldAnchor: opts?.worldAnchor ?? visualRoot,
      mixer,
      actions,
      activeClip: null,
      inCombat,
      moving: false,
      walkSpeed: 1.0,
      oneShotRemaining: 0,
      oneShotClip: null,
      dead: false,
    };
    this.rigs.set(key, entry);

    const startClip: AnimClipName = inCombat ? 'CombatIdle' : 'ExploreIdle';
    const idleAct = this.resolveAction(entry, startClip);
    if (idleAct) {
      idleAct.reset();
      idleAct.setLoop(THREE.LoopRepeat, Infinity);
      idleAct.enabled = true;
      idleAct.setEffectiveWeight(1);
      if (opts?.randomPhase) {
        idleAct.time = Math.random() * Math.max(0.1, idleAct.getClip().duration);
      }
      idleAct.play();
      entry.activeClip = this.findKeyForAction(entry, idleAct);
      mixer.update(0.001);
    }
  }

  public unregister(key: string): void {
    const existing = this.rigs.get(key);
    if (!existing) return;
    existing.mixer.stopAllAction();
    existing.mixer.uncacheRoot(existing.visualRoot);
    this.rigs.delete(key);
  }

  public clearByPrefix(prefix: string): void {
    for (const key of Array.from(this.rigs.keys())) {
      if (key.startsWith(prefix)) this.unregister(key);
    }
  }

  public hasRig(key: string): boolean {
    return this.rigs.has(key);
  }

  public setCombatStance(key: string, inCombat: boolean, fadeSec?: number): void {
    const entry = this.rigs.get(key);
    if (!entry || entry.dead) return;
    if (entry.inCombat === inCombat) return;
    entry.inCombat = inCombat;
    if (entry.oneShotRemaining > 0) return;

    const target = this.getLoopClipName(entry);
    const fade = fadeSec ?? (inCombat ? 0.32 : 0.45);
    this.transitionLoop(entry, target, fade, entry.moving ? entry.walkSpeed : 1.0);
  }

  /**
   * Synchronize combat stance across all active combat participants cleanly:
   * - Pass a Set of active rig keys (heroes + engaged enemies + summons) when combat starts
   *   so ONLY combatants snap into CombatIdle while town NPCs & distant beasts remain relaxed.
   * - Pass `null` when combat ends so every living hero & entity smoothly relaxes back to ExploreIdle.
   */
  public setCombatParticipants(activeKeys: Set<string> | null): void {
    for (const [key, entry] of this.rigs.entries()) {
      if (entry.dead) continue;
      const shouldFight = activeKeys !== null && activeKeys.has(key);
      if (entry.inCombat !== shouldFight) {
        this.setCombatStance(key, shouldFight, shouldFight ? 0.32 : 0.45);
      }
    }
  }

  private getLoopClipName(entry: RigEntry): AnimClipName {
    if (entry.moving) {
      return entry.inCombat ? 'CombatWalk' : 'ExploreWalk';
    }
    return entry.inCombat ? 'CombatIdle' : 'ExploreIdle';
  }

  public setMoving(key: string, moving: boolean, timeScale = 1.05): void {
    const entry = this.rigs.get(key);
    if (!entry || entry.dead) return;
    entry.walkSpeed = timeScale;
    const target = moving
      ? (entry.inCombat ? 'CombatWalk' : 'ExploreWalk')
      : (entry.inCombat ? 'CombatIdle' : 'ExploreIdle');
    if (entry.moving === moving) {
      if (moving && entry.oneShotRemaining <= 0) {
        const wa = this.resolveAction(entry, target);
        if (wa) wa.setEffectiveTimeScale(timeScale);
      }
      return;
    }
    entry.moving = moving;
    if (entry.oneShotRemaining > 0) return;

    this.transitionLoop(entry, target, 0.16, moving ? timeScale : 1.0);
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

    const act = this.resolveAction(entry, clipName);
    if (!act) {
      opts?.onDone?.();
      return 0;
    }

    const timeScale = opts?.timeScale ?? 1.0;
    const isDeath = clipName === 'Death' || Boolean(opts?.holdFinalFrame);
    const prevAct = entry.activeClip ? entry.actions.get(entry.activeClip) : undefined;

    act.reset();
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    act.enabled = true;
    act.setEffectiveWeight(1);
    act.setEffectiveTimeScale(timeScale);
    act.play();

    if (prevAct && prevAct !== act) {
      prevAct.crossFadeTo(act, 0.10, false);
    }

    const dur = Math.max(0.18, act.getClip().duration / Math.max(0.2, timeScale));
    entry.activeClip = this.findKeyForAction(entry, act);
    entry.oneShotClip = entry.activeClip;
    entry.oneShotRemaining = dur;
    entry.oneShotOnDone = opts?.onDone;
    if (isDeath) entry.dead = true;
    return dur;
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

    // 5 rising healing / energy sparkle motes around the character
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

  public update(dt: number, focusX: number, focusZ: number): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));

    for (const entry of this.rigs.values()) {
      const isHero = entry.key.startsWith('hero_');
      const pos = entry.worldAnchor.position;

      // Distance-cull off-screen distant NPC/enemy mixers for peak 60 FPS performance!
      if (!isHero && entry.oneShotRemaining <= 0) {
        if (!entry.worldAnchor.visible) continue;
        if (Math.abs(pos.x - focusX) > 40 || Math.abs(pos.z - focusZ) > 40) continue;
      }

      entry.mixer.update(safeDt);

      if (entry.oneShotRemaining > 0) {
        entry.oneShotRemaining -= safeDt;
        if (entry.oneShotRemaining <= 0) {
          const cb = entry.oneShotOnDone;
          entry.oneShotOnDone = undefined;
          entry.oneShotClip = null;
          if (!entry.dead) {
            const resume = this.getLoopClipName(entry);
            this.transitionLoop(entry, resume, 0.18, entry.moving ? entry.walkSpeed : 1.0);
          }
          cb?.();
        }
      }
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

      // Arc the flask from waist (0.85m) cleanly up to mouth height (1.36m) and fade out!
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

  private resolveAction(entry: RigEntry, name: AnimClipName): THREE.AnimationAction | undefined {
    const cands = CLIP_FALLBACKS[name] ?? [name, 'Idle'];
    for (const c of cands) {
      const act = entry.actions.get(c.toLowerCase());
      if (act) return act;
    }
    const first = entry.actions.values().next();
    return first.done ? undefined : first.value;
  }

  private findKeyForAction(entry: RigEntry, target: THREE.AnimationAction): string | null {
    for (const [k, a] of entry.actions.entries()) {
      if (a === target) return k;
    }
    return null;
  }

  private transitionLoop(
    entry: RigEntry,
    target: AnimClipName,
    fadeSec: number,
    timeScale: number
  ): void {
    const nextAct = this.resolveAction(entry, target);
    if (!nextAct) return;
    const nextKey = this.findKeyForAction(entry, nextAct);
    if (entry.activeClip === nextKey) {
      nextAct.setEffectiveTimeScale(timeScale);
      return;
    }
    const prevAct = entry.activeClip ? entry.actions.get(entry.activeClip) : undefined;
    nextAct.reset();
    nextAct.setLoop(THREE.LoopRepeat, Infinity);
    nextAct.enabled = true;
    nextAct.setEffectiveWeight(1);
    nextAct.setEffectiveTimeScale(timeScale);
    nextAct.play();
    if (prevAct && prevAct !== nextAct) {
      prevAct.crossFadeTo(nextAct, fadeSec, true);
    }
    entry.activeClip = nextKey;
  }
}

export const characterAnimator = new CharacterAnimator();
