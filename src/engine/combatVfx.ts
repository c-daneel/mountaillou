import * as THREE from 'three';
import type { CombatState } from '../core/types';
import { STATUS_META } from '../systems/StatusSystem';
import { getBatchedWorldMaterials } from './MaterialEnhancer';
import { getZoneHeight } from './Pathfinding';
import type { WorldZoneData } from '../core/types';

export interface ActiveVfx {
  mesh: THREE.Object3D; start: THREE.Vector3; end: THREE.Vector3; age: number; duration: number;
  kind: 'projectile' | 'ring' | 'slash' | 'spark'; arcHeight?: number; velocity?: THREE.Vector3;
  color?: number; trailAccum?: number; onImpact?: () => void; impactFired?: boolean;
}
const geoCache = new Map<string, THREE.BufferGeometry>();
export function sharedCombatGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key); if (!g) { g = make(); g.userData.shared = true; geoCache.set(key, g); } return g;
}
export function disposeObjectUnshared(root: THREE.Object3D): void {
  root.traverse((c) => {
    const m = c as THREE.Mesh; if (!m.isMesh) return;
    if (m.geometry && !m.geometry.userData?.shared) m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (mat && !mat.userData?.shared) mat.dispose();
  });
}
export function disposeGroupUnshared(group: THREE.Group): void {
  while (group.children.length > 0) { const c = group.children[0]; disposeObjectUnshared(c); group.remove(c); }
}

export const CombatGeos = {
  spark: () => sharedCombatGeo('spark', () => new THREE.OctahedronGeometry(0.085, 0)),
  arrowShaft: () => sharedCombatGeo('arr_s', () => new THREE.CylinderGeometry(0.032, 0.032, 0.72, 6).rotateX(Math.PI / 2)),
  arrowTip: () => sharedCombatGeo('arr_t', () => new THREE.ConeGeometry(0.085, 0.22, 6).rotateX(Math.PI / 2)),
  arrowTail: () => sharedCombatGeo('arr_tl', () => new THREE.ConeGeometry(0.075, 0.24, 5).rotateX(-Math.PI / 2)),
  orbCore: () => sharedCombatGeo('orb_c', () => new THREE.SphereGeometry(0.18, 10, 8)),
  orbHalo: () => sharedCombatGeo('orb_h', () => new THREE.SphereGeometry(0.30, 10, 8)),
  slashArc: () => sharedCombatGeo('slash', () => new THREE.TorusGeometry(0.76, 0.085, 6, 18, Math.PI * 0.85).rotateX(Math.PI / 2)),
  unitRing: () => sharedCombatGeo('unit_ring', () => new THREE.RingGeometry(0.45, 0.72, 24).rotateX(-Math.PI / 2)),
  beaconHalo: () => sharedCombatGeo('b_halo', () => new THREE.RingGeometry(0.66, 0.86, 28).rotateX(-Math.PI / 2)),
  beaconDiamond: () => sharedCombatGeo('b_dia', () => new THREE.OctahedronGeometry(0.18, 0)),
  reticle: () => sharedCombatGeo('reticle', () => new THREE.RingGeometry(0.62, 0.84, 24).rotateX(-Math.PI / 2)),
  dotSmall: () => sharedCombatGeo('dot_s', () => new THREE.SphereGeometry(0.10, 10, 8)),
  dotLarge: () => sharedCombatGeo('dot_l', () => new THREE.SphereGeometry(0.17, 10, 8)),
  tile: () => sharedCombatGeo('tile', () => new THREE.PlaneGeometry(0.88, 0.88).rotateX(-Math.PI / 2)),
  bannerPole: () => sharedCombatGeo('bn_p', () => new THREE.CylinderGeometry(0.04, 0.04, 1.9, 6)),
  bannerFlag: () => sharedCombatGeo('bn_f', () => {
    const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [], cG = new THREE.Color(0xdfa932), cR = new THREE.Color(0xb32025);
    const addV = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color) => { const vi = pos.length / 3; pos.push(x, y, z); nrm.push(nx, ny, nz); col.push(c.r, c.g, c.b); return vi; };
    for (let s = 0; s < 5; s++) {
      const cCol = s % 2 === 0 ? cG : cR, fG: number[][] = [], bG: number[][] = [];
      for (let c = 0; c <= 3; c++) {
        const gc = s * 3 + c, px = 0.036 + (gc / 15) * 0.78, hh = 0.25 - 0.025 * (gc / 15), fC: number[] = [], bC: number[] = [];
        for (let r = 0; r <= 3; r++) { const py = (-1 + (r / 3) * 2) * hh; fC.push(addV(px, py, 0.008, 0, 0, 1, cCol)); bC.push(addV(px, py, -0.008, 0, 0, -1, cCol)); }
        fG.push(fC); bG.push(bC);
      }
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) idx.push(fG[c][r], fG[c + 1][r], fG[c + 1][r + 1], fG[c][r], fG[c + 1][r + 1], fG[c][r + 1], bG[c][r], bG[c + 1][r + 1], bG[c + 1][r], bG[c][r], bG[c][r + 1], bG[c + 1][r + 1]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
  }),
  bannerAura: () => sharedCombatGeo('bn_a', () => new THREE.RingGeometry(2.8, 3.05, 32).rotateX(-Math.PI / 2)),
  smokePuff: () => sharedCombatGeo('smoke', () => new THREE.IcosahedronGeometry(0.55, 1)),
  trapRing: () => sharedCombatGeo('trap', () => new THREE.TorusGeometry(0.32, 0.05, 6, 12).rotateX(Math.PI / 2)),
  hazardDecal: () => sharedCombatGeo('h_dec', () => new THREE.CircleGeometry(0.46, 14).rotateX(-Math.PI / 2)),
  statusOrb: () => sharedCombatGeo('st_orb', () => new THREE.SphereGeometry(0.11, 8, 8)),
  summonRing: () => sharedCombatGeo('sum_r', () => new THREE.RingGeometry(0.46, 0.64, 24).rotateX(-Math.PI / 2)),
  wispBody: () => sharedCombatGeo('w_body', () => new THREE.SphereGeometry(0.32, 12, 10)),
  wispTail: () => sharedCombatGeo('w_tail', () => new THREE.ConeGeometry(0.24, 0.52, 10)),
  wispHead: () => sharedCombatGeo('w_head', () => new THREE.SphereGeometry(0.18, 10, 8)),
  wispHorn: () => sharedCombatGeo('w_horn', () => new THREE.TorusGeometry(0.11, 0.032, 8, 14, Math.PI * 1.45)),
  wispEye: () => sharedCombatGeo('w_eye', () => new THREE.SphereGeometry(0.032, 6, 6)),
  ringCached: (inner: number, outer: number) =>
    sharedCombatGeo(`r_${inner.toFixed(2)}_${outer.toFixed(2)}`, () => new THREE.RingGeometry(inner, outer, 24).rotateX(-Math.PI / 2)),
};

export function createSheepWispVisual(): THREE.Group {
  const grp = new THREE.Group();
  const shroudMat = new THREE.MeshStandardMaterial({ color: 0xc4b5fd, emissive: 0x9333ea, emissiveIntensity: 0.85, roughness: 0.32, transparent: true, opacity: 0.88 });
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xd97706, emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.5 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const body = new THREE.Mesh(CombatGeos.wispBody(), shroudMat); body.scale.set(1, 1.15, 1.25); body.position.y = 0.68;
  const tail = new THREE.Mesh(CombatGeos.wispTail(), shroudMat); tail.rotation.x = Math.PI; tail.position.set(0, 0.38, -0.08);
  const head = new THREE.Mesh(CombatGeos.wispHead(), shroudMat); head.position.set(0, 0.88, 0.28);
  const hornL = new THREE.Mesh(CombatGeos.wispHorn(), hornMat); hornL.position.set(-0.15, 0.94, 0.22); hornL.rotation.set(0.3, -0.5, 0.4);
  const hornR = new THREE.Mesh(CombatGeos.wispHorn(), hornMat); hornR.position.set(0.15, 0.94, 0.22); hornR.rotation.set(0.3, Math.PI + 0.5, -0.4);
  const eyeL = new THREE.Mesh(CombatGeos.wispEye(), eyeMat); eyeL.position.set(-0.07, 0.91, 0.43);
  const eyeR = new THREE.Mesh(CombatGeos.wispEye(), eyeMat); eyeR.position.set(0.07, 0.91, 0.43);
  grp.add(body, tail, head, hornL, hornR, eyeL, eyeR); return grp;
}

export class CombatVfxManager {
  public readonly vfxGroup = new THREE.Group();
  private readonly list: ActiveVfx[] = [];
  private readonly _prevPos = new THREE.Vector3(); private readonly _dir = new THREE.Vector3(); private readonly _look = new THREE.Vector3();
  constructor(scene: THREE.Scene) { this.vfxGroup.name = 'CombatVfxGroup'; scene.add(this.vfxGroup); }
  public clear(): void { disposeGroupUnshared(this.vfxGroup); this.list.length = 0; }
  public spawnProjectile(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, style: 'arrow' | 'orb' = 'orb', onImpact?: () => void): void {
    const grp = new THREE.Group();
    if (style === 'arrow') {
      const tip = new THREE.Mesh(CombatGeos.arrowTip(), new THREE.MeshBasicMaterial({ color })); tip.position.z = 0.42;
      const tail = new THREE.Mesh(CombatGeos.arrowTail(), new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 })); tail.position.z = -0.38;
      grp.add(new THREE.Mesh(CombatGeos.arrowShaft(), new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })), tip, tail);
    } else grp.add(new THREE.Mesh(CombatGeos.orbCore(), new THREE.MeshBasicMaterial({ color: 0xffffff })), new THREE.Mesh(CombatGeos.orbHalo(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, depthWrite: false })));
    grp.position.set(x0, y0, z0); grp.lookAt(x1, y1, z1); this.vfxGroup.add(grp);
    const dist = Math.hypot(x1 - x0, z1 - z0);
    this.list.push({
      mesh: grp, start: new THREE.Vector3(x0, y0, z0), end: new THREE.Vector3(x1, y1, z1),
      age: 0, duration: Math.max(0.24, Math.min(0.42, 0.16 + dist * 0.032)), kind: 'projectile',
      arcHeight: style === 'arrow' ? Math.min(1.15, 0.35 + dist * 0.10) : Math.min(0.85, 0.25 + dist * 0.06), color, onImpact,
    });
  }
  public spawnSlashArc(tx: number, ty: number, tz: number, fromX: number, fromZ: number, color: number): void {
    const slash = new THREE.Mesh(CombatGeos.slashArc(), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false }));
    slash.position.set(tx, ty, tz); slash.rotation.y = Math.atan2(tx - fromX, tz - fromZ) - 0.8; slash.rotation.z = 0.28;
    this.vfxGroup.add(slash); this.list.push({ mesh: slash, start: slash.position.clone(), end: slash.position.clone(), age: 0, duration: 0.24, kind: 'slash' });
  }
  public spawnSparks(x: number, y: number, z: number, color: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.5, spd = 2.0 + Math.random() * 2.2;
      const spark = new THREE.Mesh(CombatGeos.spark(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false }));
      spark.position.set(x, y, z); this.vfxGroup.add(spark);
      this.list.push({ mesh: spark, start: spark.position.clone(), end: spark.position.clone(), age: 0, duration: 0.28 + Math.random() * 0.14, kind: 'spark', velocity: new THREE.Vector3(Math.cos(ang) * spd, 2.2 + Math.random() * 2.1, Math.sin(ang) * spd) });
    }
  }
  public spawnRing(x: number, y: number, z: number, color: number, radius: number): void {
    const ring = new THREE.Mesh(CombatGeos.unitRing(), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.80, depthWrite: false }));
    ring.position.set(x, y, z); ring.userData.baseRadius = radius; this.vfxGroup.add(ring);
    this.list.push({ mesh: ring, start: ring.position.clone(), end: ring.position.clone(), age: 0, duration: 0.42, kind: 'ring' });
  }
  private spawnWakeMote(pos: THREE.Vector3, color: number): void {
    const mote = new THREE.Mesh(CombatGeos.spark(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78, depthWrite: false }));
    mote.position.copy(pos); this.vfxGroup.add(mote);
    this.list.push({ mesh: mote, start: pos.clone(), end: pos.clone(), age: 0, duration: 0.20, kind: 'spark', velocity: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4) });
  }
  public update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const fx = this.list[i]; fx.age += dt; const t = Math.min(1, fx.age / fx.duration);
      if (fx.kind === 'projectile') {
        this._prevPos.copy(fx.mesh.position); fx.mesh.position.lerpVectors(fx.start, fx.end, t);
        fx.mesh.position.y += Math.sin(t * Math.PI) * (fx.arcHeight ?? 0.65);
        this._dir.subVectors(fx.mesh.position, this._prevPos);
        if (this._dir.lengthSq() > 1e-6) fx.mesh.lookAt(this._look.copy(fx.mesh.position).add(this._dir));
        fx.trailAccum = (fx.trailAccum ?? 0) + dt;
        if (fx.trailAccum >= 0.045 && t < 0.92) { fx.trailAccum = 0; this.spawnWakeMote(fx.mesh.position, fx.color ?? 0xf97316); }
        if (t >= 1 && !fx.impactFired) { fx.impactFired = true; fx.onImpact?.(); }
      } else if (fx.kind === 'slash') {
        const ease = 1 - (1 - t) * (1 - t); fx.mesh.scale.setScalar(0.65 + ease * 0.72); fx.mesh.rotation.y += dt * 7.5;
        ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.92 * (1 - t));
      } else if (fx.kind === 'spark') {
        if (fx.velocity) { fx.mesh.position.addScaledVector(fx.velocity, dt); fx.velocity.y -= 9.5 * dt; }
        fx.mesh.scale.setScalar(Math.max(0.05, 1 - t)); ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.95 * (1 - t));
      } else {
        fx.mesh.scale.setScalar((0.3 + t * 1.25) * ((fx.mesh.userData.baseRadius as number) ?? 1));
        ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.78 * (1 - t));
      }
      if (t >= 1) { this.vfxGroup.remove(fx.mesh); disposeObjectUnshared(fx.mesh); this.list.splice(i, 1); }
    }
  }
}

export function rebuildHazardsAndStatusVisuals(hazardGroup: THREE.Group, statusCueGroup: THREE.Group, combat: CombatState | null, zone: WorldZoneData): void {
  disposeGroupUnshared(hazardGroup); disposeGroupUnshared(statusCueGroup);
  if (!combat || !combat.active) return;
  for (const h of combat.hazards) {
    const y = getZoneHeight(zone, h.x, h.z) + 0.07;
    if (h.kind === 'banner') {
      const pole = new THREE.Mesh(CombatGeos.bannerPole(), new THREE.MeshStandardMaterial({ color: 0x78350f })); pole.position.set(h.x, y + 0.95, h.z);
      const flag = new THREE.Mesh(CombatGeos.bannerFlag(), getBatchedWorldMaterials().flag); flag.position.set(h.x, y + 1.58, h.z); flag.castShadow = false;
      const aura = new THREE.Mesh(CombatGeos.bannerAura(), new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })); aura.position.set(h.x, y + 0.04, h.z);
      hazardGroup.add(pole, flag, aura);
    } else if (h.kind === 'smoke') {
      const puff = new THREE.Mesh(CombatGeos.smokePuff(), new THREE.MeshStandardMaterial({ color: 0x64748b, transparent: true, opacity: 0.58, roughness: 1 })); puff.position.set(h.x, y + 0.6, h.z); hazardGroup.add(puff);
    } else if (h.kind === 'snare' || h.kind === 'caltrops') {
      const trap = new THREE.Mesh(CombatGeos.trapRing(), new THREE.MeshStandardMaterial({ color: h.kind === 'snare' ? 0x94a3b8 : 0xe11d48, metalness: 0.7, roughness: 0.3 })); trap.position.set(h.x, y + 0.06, h.z); hazardGroup.add(trap);
    } else {
      const col = h.kind === 'fire' ? 0xf97316 : h.kind === 'oil' ? 0x292524 : h.kind === 'ice' ? 0x38bdf8 : 0xfbbf24;
      const decal = new THREE.Mesh(CombatGeos.hazardDecal(), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.56, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); decal.position.set(h.x, y + 0.04, h.z); hazardGroup.add(decal);
    }
  }
  for (const u of combat.units) {
    if (u.hp <= 0 || u.statuses.length === 0) continue;
    const uy = getZoneHeight(zone, u.gridX, u.gridZ) + 1.55;
    u.statuses.slice(0, 3).forEach((s, idx) => {
      const meta = STATUS_META[s.id]; if (!meta) return;
      const angle = (idx / Math.max(1, u.statuses.length)) * Math.PI * 2;
      const orb = new THREE.Mesh(CombatGeos.statusOrb(), new THREE.MeshBasicMaterial({ color: meta.hexColor }));
      orb.position.set(u.gridX + Math.cos(angle) * 0.42, uy, u.gridZ + Math.sin(angle) * 0.42); statusCueGroup.add(orb);
    });
  }
}
