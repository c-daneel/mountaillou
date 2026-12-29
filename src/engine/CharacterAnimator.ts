import * as THREE from 'three';
import type { ActorClipName, CharacterActorHandle } from '../char/characterActor';

export type AnimClipName = ActorClipName;

interface ActorEntry { key: string; actor: CharacterActorHandle; worldAnchor: THREE.Object3D; inCombat: boolean; moving: boolean; dead: boolean; lowLod?: boolean; }
interface ItemUsePropVfx { group: THREE.Group; anchor: THREE.Object3D; age: number; duration: number; kind: 'potion' | 'food' | 'elixir' | 'wine' | 'water' | 'pickup'; }

const CLIP_BASE_DUR: Record<string, number> = { Attack: 0.65, Cast: 0.65, Throw: 0.55, UseItem: 0.85, Hit: 0.36, Death: 0.90, Talk: 0.95 };
const ITEM_COLORS: Record<ItemUsePropVfx['kind'], number> = { potion: 0x34d399, food: 0xf59e0b, elixir: 0xfef08a, wine: 0xe11d48, water: 0x38bdf8, pickup: 0x38bdf8 };

export class CharacterAnimator {
  private readonly globalRigs = new Map<string, ActorEntry>(); private readonly zoneRigs = new Map<string, Map<string, ActorEntry>>();
  private activeZoneId = 'overworld'; private readonly itemVfxList: ItemUsePropVfx[] = []; private readonly vfxRoot = new THREE.Group();
  private sceneAttached = false; private frameTick = 0;
  private readonly bottleBodyGeo = new THREE.SphereGeometry(0.085, 8, 6); private readonly bottleNeckGeo = new THREE.CylinderGeometry(0.028, 0.036, 0.075, 6);
  private readonly cupGeo = new THREE.CylinderGeometry(0.058, 0.046, 0.11, 8); private readonly cupWaterGeo = new THREE.CircleGeometry(0.052, 8);
  private readonly breadGeo = new THREE.SphereGeometry(0.11, 8, 6); private readonly moteGeo = new THREE.OctahedronGeometry(0.042, 0);
  constructor() { this.vfxRoot.name = 'CharacterItemUseVfxRoot'; this.breadGeo.scale(1.25, 0.65, 0.9); this.cupWaterGeo.rotateX(-Math.PI / 2); }
  public attachScene(scene: THREE.Scene): void { if (!this.sceneAttached) { this.sceneAttached = true; scene.add(this.vfxRoot); } }
  private mapFor(key: string): Map<string, ActorEntry> {
    if (!key.startsWith('ent_')) return this.globalRigs;
    let zm = this.zoneRigs.get(this.activeZoneId); if (!zm) { zm = new Map(); this.zoneRigs.set(this.activeZoneId, zm); } return zm;
  }
  public setActiveZone(zoneId: string): void {
    if (this.activeZoneId === zoneId) return;
    const prev = this.zoneRigs.get(this.activeZoneId);
    if (prev) for (const e of prev.values()) if (e.moving) { e.moving = false; e.actor.setMoving(false); }
    this.activeZoneId = zoneId;
  }
  public disposeZone(zoneId: string): void { const zm = this.zoneRigs.get(zoneId); if (!zm) return; for (const e of zm.values()) e.actor.dispose(); this.zoneRigs.delete(zoneId); }
  public clearAllZones(): void { for (const zid of Array.from(this.zoneRigs.keys())) this.disposeZone(zid); }
  public registerActor(key: string, actor: CharacterActorHandle, opts?: { worldAnchor?: THREE.Object3D; inCombat?: boolean }): void {
    this.unregister(key);
    const inCombat = Boolean(opts?.inCombat), anchor = opts?.worldAnchor ?? actor.root; actor.setCombatMode(inCombat);
    this.mapFor(key).set(key, { key, actor, worldAnchor: anchor, inCombat, moving: false, dead: false });
    actor.update(0.016, performance.now() * 0.001, anchor);
  }
  public getActor(key: string): CharacterActorHandle | undefined { return this.mapFor(key).get(key)?.actor; }
  public hasRig(key: string): boolean { return this.mapFor(key).has(key); }
  public unregister(key: string, dispose = true): void { const m = this.mapFor(key), e = m.get(key); if (e) { m.delete(key); if (dispose) e.actor.dispose(); } }
  public clearByPrefix(prefix: string): void {
    for (const m of prefix.startsWith('ent_') ? [this.zoneRigs.get(this.activeZoneId)] : [this.globalRigs, this.zoneRigs.get(this.activeZoneId)]) {
      if (!m) continue;
      for (const key of Array.from(m.keys())) if (key.startsWith(prefix)) { const e = m.get(key)!; m.delete(key); e.actor.dispose(); }
    }
  }
  public setCombatStance(key: string, inCombat: boolean): void { const e = this.mapFor(key).get(key); if (e && !e.dead && e.inCombat !== inCombat) { e.inCombat = inCombat; e.actor.setCombatMode(inCombat); } }
  public setCombatParticipants(activeKeys: Set<string> | null): void {
    for (const m of [this.globalRigs, this.zoneRigs.get(this.activeZoneId)]) if (m) for (const [key, e] of m.entries()) if (!e.dead) {
      if (activeKeys !== null) { e.moving = false; e.actor.setMoving(false); }
      this.setCombatStance(key, activeKeys !== null && activeKeys.has(key));
    }
  }
  public setMoving(key: string, moving: boolean, timeScale = 1.0): void { const e = this.mapFor(key).get(key); if (e && !e.dead) { e.moving = moving; e.actor.setMoving(moving, timeScale); } }
  public setSeated(key: string, seated: boolean, seatHeight = 0.45): void { const e = this.mapFor(key).get(key); if (e && !e.dead) e.actor.setSeated?.(seated, seatHeight); }
  public setWorking(key: string, working: boolean): void { const e = this.mapFor(key).get(key); if (e && !e.dead) e.actor.setWorking?.(working); }
  public playOneShot(key: string, clipName: AnimClipName, opts?: { timeScale?: number; onDone?: () => void; holdFinalFrame?: boolean }): number {
    const entry = this.mapFor(key).get(key);
    if (!entry || (entry.dead && clipName !== 'Death')) { opts?.onDone?.(); return 0; }
    if (clipName === 'Death' || opts?.holdFinalFrame) { entry.dead = true; entry.actor.setDead(true); }
    entry.actor.playOneShot(clipName, opts?.onDone);
    return (CLIP_BASE_DUR[clipName] ?? 0.60) / Math.max(0.25, opts?.timeScale ?? 1.0);
  }

  public playItemUse(key: string, anchorObj: THREE.Object3D | undefined, itemKind: ItemUsePropVfx['kind'] = 'potion'): void {
    this.playOneShot(key, 'UseItem', { timeScale: 1.0 });
    if (!anchorObj || !this.sceneAttached) return;
    const grp = new THREE.Group(), hex = ITEM_COLORS[itemKind];
    if (itemKind === 'food') {
      grp.add(new THREE.Mesh(this.breadGeo, new THREE.MeshBasicMaterial({ color: 0xd99b43 })));
    } else if (itemKind === 'water') {
      const top = new THREE.Mesh(this.cupWaterGeo, new THREE.MeshBasicMaterial({ color: hex }));
      top.position.y = 0.056;
      grp.add(new THREE.Mesh(this.cupGeo, new THREE.MeshBasicMaterial({ color: 0x7c4e29 })), top);
    } else if (itemKind !== 'pickup') {
      const neck = new THREE.Mesh(this.bottleNeckGeo, new THREE.MeshBasicMaterial({ color: 0xeadbc0 }));
      neck.position.y = 0.085;
      grp.add(new THREE.Mesh(this.bottleBodyGeo, new THREE.MeshBasicMaterial({ color: hex })), neck);
    }
    for (let i = 0; i < 5; i++) {
      const mote = new THREE.Mesh(this.moteGeo, new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.9 }));
      mote.userData = { isMote: true, angle: (i / 5) * Math.PI * 2, phase: i * 0.16 };
      grp.add(mote);
    }
    this.vfxRoot.add(grp);
    this.itemVfxList.push({ group: grp, anchor: anchorObj, age: 0, duration: 0.92, kind: itemKind });
  }

  public update(dt: number, focusX: number, focusZ: number, timeSec?: number, groundFn?: (x: number, z: number) => number, camDist = 24): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt)), tSec = timeSec ?? performance.now() * 0.001;
    this.frameTick = (this.frameTick + 1) & 0xffff;
    const maxBox = 54 + Math.max(0, (camDist - 24) * 0.45), camH = Math.max(0, (camDist - 20) * 0.85), heroCamH = Math.max(0, (camDist - 14) * 0.96);
    let idx = 0;
    const stepEntry = (entry: ActorEntry, checkDist: boolean) => {
      let stepDt = safeDt; const pos = entry.worldAnchor.position;
      if (checkDist) {
        if (!entry.worldAnchor.visible) return;
        const d3 = Math.hypot(pos.x - focusX, pos.z - focusZ, camH);
        const wantLow = (!entry.inCombat || camDist > 50) && (entry.lowLod ? d3 > 25 : d3 > 28);
        if (wantLow !== Boolean(entry.lowLod)) { entry.lowLod = wantLow; entry.actor.setLowLod?.(wantLow); }
        if (!entry.inCombat && (Math.abs(pos.x - focusX) > maxBox || Math.abs(pos.z - focusZ) > maxBox)) return;
        if (!entry.inCombat) {
          if (d3 > 58) { const mask = entry.moving ? 1 : 3; if (((this.frameTick + idx++) & mask) !== 0) return; stepDt = Math.min(0.08, safeDt * (mask + 1)); }
          else if (!entry.moving && d3 > 20) { if (((this.frameTick + idx++) & 1) !== 0) return; stepDt = Math.min(0.05, safeDt * 2); }
        }
      } else {
        const hd3 = Math.hypot(pos.x - focusX, pos.z - focusZ, heroCamH);
        const wantLow = !entry.inCombat && (entry.lowLod ? hd3 > 43 : hd3 > 47);
        if (wantLow !== Boolean(entry.lowLod)) { entry.lowLod = wantLow; entry.actor.setLowLod?.(wantLow); }
      }
      entry.actor.update(stepDt, tSec, entry.worldAnchor, groundFn);
    };
    for (const entry of this.globalRigs.values()) stepEntry(entry, false);
    const zm = this.zoneRigs.get(this.activeZoneId);
    if (zm) for (const entry of zm.values()) stepEntry(entry, true);

    for (let i = this.itemVfxList.length - 1; i >= 0; i--) {
      const v = this.itemVfxList[i];
      v.age += safeDt;
      const t = Math.min(1, v.age / v.duration), ap = v.anchor.position, yaw = v.anchor.rotation.y;
      const lift = Math.sin(Math.min(1, t * 1.15) * Math.PI), propDist = 0.28 + (1 - lift) * 0.10;
      v.group.position.set(ap.x + Math.sin(yaw) * propDist, ap.y + 0.86 + lift * 0.50, ap.z + Math.cos(yaw) * propDist);
      v.group.rotation.y = yaw; v.group.rotation.z = lift * 0.65;
      for (const child of v.group.children) {
        const m = child as THREE.Mesh;
        if (m.userData.isMote) {
          const mt = (t + m.userData.phase) % 1, a = m.userData.angle + t * 4.2, rad = 0.34 * (1 - mt * 0.35);
          m.position.set(Math.cos(a) * rad, -0.35 + mt * 1.15, Math.sin(a) * rad);
          m.scale.setScalar(Math.max(0.01, Math.sin(mt * Math.PI)));
        } else m.scale.setScalar(t > 0.78 ? Math.max(0.01, (1 - t) / 0.22) : 1.0);
      }
      if (v.age >= v.duration) {
        for (const child of v.group.children) ((child as THREE.Mesh).material as THREE.Material | undefined)?.dispose();
        this.vfxRoot.remove(v.group);
        this.itemVfxList.splice(i, 1);
      }
    }
  }
}

export const characterAnimator = new CharacterAnimator();
