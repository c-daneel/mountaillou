import * as THREE from 'three';
import {
  buildMorphedBody, buildRigSpec, type CharAssetBundle, type CharacterLook, type CharSkinnedMaterial,
  createCharMaterial, femaleHeightMap, maleHeightMap, mapY, paintCharMaterial, smoothNormals, smoothstep,
} from './charAssets';
import { CapeSim } from './capePhysics';
import { buildOutfitPieces, type BuiltPart, type OutfitEquipment } from './outfitBuilder';
import { BI, CAPE, HAT_PART, HY, HZ, IX, NB, PL, REG } from './rigDefs';
import {
  type BowController, buildBackQuiver, buildBeltAccessory, buildCustomHeadgear, buildGargoyleWings,
  buildHipScabbard, buildHollowShepherdMantle, buildKnightShield, buildRelicMesh, buildWeaponById,
  type BuiltWeapon, disposeUnshared, type GargoyleWingsController, type PendulumController,
} from './weaponBuilder';

export type ActorClipName =
  | 'ExploreIdle' | 'ExploreWalk' | 'CombatIdle' | 'CombatWalk' | 'Idle' | 'Walk'
  | 'Attack' | 'Cast' | 'UseItem' | 'Throw' | 'Hit' | 'Death' | 'Talk';

export type PaletteColors = Partial<Record<keyof typeof REG | 'mouth' | 'eye' | 'beard', [number, number, number]>>;

export interface BipedPresetConfig {
  scale?: number; look: CharacterLook; eq: OutfitEquipment; colors: PaletteColors;
  weaponId?: string; shield?: boolean; shieldVariant?: 'foix' | 'castellan'; scabbard?: boolean; quiver?: boolean;
  customHead?: string; relicId?: string; temperLevel?: number;
  beltAccessory?: 'scholar_satchel' | 'ranger_pouch' | 'monk_rosary' | 'rogue_pouches';
  chestAttachment?: 'hollow_shepherd' | 'gargoyle_wings';
  ambientWork?: 'none' | 'smith' | 'bard' | 'guard' | 'priest'; isRogue?: boolean;
}

export interface CharacterActorHandle {
  readonly root: THREE.Group;
  setCombatMode(inCombat: boolean): void;
  setMoving(moving: boolean, speedScale?: number): void;
  playOneShot(clip: ActorClipName, onDone?: () => void): void;
  setDead(dead: boolean): void;
  update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void;
  rebuildEquipment?(cfg: BipedPresetConfig): void;
  dispose(): void;
}

const D = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const setP = (P: Float32Array, b: string, x: number, y: number, z: number) => { const i = IX[b]; P[i] = x; P[i + 1] = y; P[i + 2] = z; };

interface PartialPose { v: Float32Array; m: Uint8Array; }

function deg(o: Record<string, number | [number, number, number]>): PartialPose {
  const v = new Float32Array(PL), m = new Uint8Array(PL);
  for (const k in o) {
    const val = o[k];
    if (k === 'hipY' && typeof val === 'number') { v[HY] = val; m[HY] = 1; continue; }
    if (k === 'hipZ' && typeof val === 'number') { v[HZ] = val; m[HZ] = 1; continue; }
    const i = IX[k];
    if (i === undefined || !Array.isArray(val)) continue;
    for (let c = 0; c < 3; c++) { v[i + c] = val[c] * D; m[i + c] = 1; }
  }
  return { v, m };
}

function sampleClip(keys: Array<[number, 'base' | PartialPose]>, t: number, base: Float32Array, out: Float32Array): void {
  let i = 0;
  while (i < keys.length - 1 && t > keys[i + 1][0]) i++;
  const A = keys[i], Bk = keys[Math.min(i + 1, keys.length - 1)];
  const u = Bk[0] === A[0] ? 1 : clamp((t - A[0]) / (Bk[0] - A[0]), 0, 1);
  const s = u * u * (3 - 2 * u);
  const a = A[1] === 'base' ? null : A[1], b = Bk[1] === 'base' ? null : Bk[1];
  for (let k = 0; k < PL; k++) {
    const va = a && a.m[k] ? a.v[k] : base[k], vb = b && b.m[k] ? b.v[k] : base[k];
    out[k] = va + (vb - va) * s;
  }
}

const GAIT_WALK_HIP: Array<[number, number]> = [[0, 26], [0.1, 22], [0.3, 6], [0.5, -10], [0.6, -8], [0.72, 8], [0.86, 26], [1, 26]];
const GAIT_WALK_KNEE: Array<[number, number]> = [[0, 4], [0.12, 17], [0.26, 7], [0.42, 5], [0.55, 22], [0.66, 52], [0.74, 60], [0.86, 30], [0.95, 6], [1, 4]];
const GAIT_RUN_HIP: Array<[number, number]> = [[0, 30], [0.18, 6], [0.36, -16], [0.5, -4], [0.68, 36], [0.84, 44], [1, 30]];
const GAIT_RUN_KNEE: Array<[number, number]> = [[0, 22], [0.12, 40], [0.34, 16], [0.5, 70], [0.66, 108], [0.8, 70], [0.93, 26], [1, 22]];

function loopCR(keys: Array<[number, number]>, u: number): number {
  u -= Math.floor(u);
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] <= u) i++;
  const k0 = keys[i], k1 = keys[i + 1], t = (u - k0[0]) / Math.max(1e-6, k1[0] - k0[0]);
  const pv = i > 0 ? keys[i - 1][1] : keys[keys.length - 2][1], nx = i + 2 < keys.length ? keys[i + 2][1] : keys[1][1];
  return 0.5 * (2 * k0[1] + (-pv + k1[1]) * t + (2 * pv - 5 * k0[1] + 4 * k1[1] - nx) * t * t + (-pv + 3 * k0[1] - 3 * k1[1] + nx) * t * t * t);
}

const strideLen = (v: number) => 0.52 + 0.22 * v;

const CLIP_SLASH: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'],
  [0.28, deg({ chest: [0, -42, 0], spine: [8, -12, 0], rUA: [-62, -18, -74], rFA: [-58, 0, 0], rHand: [10, 0, 0], lUA: [-24, 0, 20], hipY: -0.05 })],
  [0.48, deg({ chest: [6, 38, 0], spine: [14, 14, 0], rUA: [-82, 52, -26], rFA: [-12, 0, 0], rHand: [60, 0, 0], lUA: [10, 0, 26], hipY: -0.09, hipZ: 0.10 })],
  [0.68, deg({ chest: [8, 48, 0], spine: [12, 14, 0], rUA: [-44, 78, 4], rFA: [-22, 0, 0], rHand: [64, 0, 0], hipY: -0.07, hipZ: 0.08 })],
  [1, 'base'],
];
const CLIP_DUAL_SLASH: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'],
  [0.24, deg({ chest: [6, -38, 0], rUA: [-55, -18, -52], rFA: [-65, 0, 0], lUA: [-36, 10, 32], lFA: [-55, 0, 0], hipY: -0.10 })],
  [0.45, deg({ chest: [10, 42, 0], rUA: [-80, 48, -18], rFA: [-14, 0, 0], lUA: [-62, -22, 48], lFA: [-72, 0, 0], hipY: -0.12, hipZ: 0.12 })],
  [0.68, deg({ chest: [12, -32, 0], lUA: [-82, -46, 18], lFA: [-14, 0, 0], rUA: [-42, 30, -34], rFA: [-44, 0, 0], hipY: -0.10, hipZ: 0.10 })],
  [1, 'base'],
];
const CLIP_BOW_DRAW: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'],
  [0.18, deg({ spine: [0, -14, 0], chest: [0, -28, 0], head: [0, 38, 0], lUA: [-88, 0, 26], lFA: [-4, 0, 0], lHand: [0, 0, 0], rUA: [-68, 22, -26], rFA: [-68, 0, 0] })],
  [0.54, deg({ spine: [0, -16, 0], chest: [0, -34, 0], head: [0, 44, 0], lUA: [-88, 0, 28], lFA: [-4, 0, 0], lHand: [0, 0, 0], rUA: [-64, 24, -64], rFA: [-112, 0, 0] })],
  [0.68, deg({ spine: [0, -16, 0], chest: [0, -34, 0], head: [0, 44, 0], lUA: [-88, 0, 28], lFA: [-4, 0, 0], lHand: [0, 0, 0], rUA: [-62, 26, -68], rFA: [-116, 0, 0] })],
  [0.80, deg({ spine: [0, -12, 0], chest: [0, -24, 0], head: [0, 32, 0], lUA: [-86, 0, 28], lFA: [-6, 0, 0], lHand: [0, 0, 0], rUA: [-34, 24, -46], rFA: [-64, 0, 0] })],
  [1, 'base'],
];
const CLIP_CAST: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'],
  [0.32, deg({ chest: [-10, -12, 0], rUA: [-124, -10, -24], rFA: [-24, 0, 0], rHand: [10, 0, 0], lUA: [-78, 12, 32], lFA: [-45, 0, 0], head: [-8, 0, 0] })],
  [0.58, deg({ chest: [12, 16, 0], spine: [8, 8, 0], rUA: [-92, 10, -10], rFA: [-8, 0, 0], rHand: [26, 0, 0], lUA: [-68, 8, 18], lFA: [-20, 0, 0], hipZ: 0.08 })],
  [1, 'base'],
];
const CLIP_USE: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'], [0.28, deg({ lUA: [-62, 0, 14], lFA: [-118, -22, 0], head: [-8, 0, 0] })],
  [0.72, deg({ lUA: [-68, 0, 14], lFA: [-124, -22, 0], head: [-14, 0, 0] })], [1, 'base'],
];
const CLIP_THROW: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'],
  [0.35, deg({ chest: [-10, -30, 0], rUA: [-155, 0, -22], rFA: [-78, 0, 0], lUA: [-44, 0, 22], lFA: [-30, 0, 0] })],
  [0.56, deg({ chest: [16, 26, 0], spine: [10, 10, 0], rUA: [-60, 0, -10], rFA: [-8, 0, 0], hipZ: 0.10 })],
  [1, 'base'],
];
const CLIP_TALK: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'], [0.30, deg({ head: [-5, 10, 4], lUA: [-38, 12, 20], lFA: [-62, 0, 0], chest: [2, 6, 0] })],
  [0.65, deg({ head: [4, -8, -4], lUA: [-46, -6, 24], lFA: [-54, 0, 0], chest: [0, -6, 0] })], [1, 'base'],
];
const CLIP_HIT: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'], [0.32, deg({ spine: [-18, 0, 0], chest: [-14, 10, 0], head: [-20, 0, 8], lUA: [-24, 0, 32], rUA: [-24, 0, -32], hipY: -0.05 })], [1, 'base'],
];
const CLIP_DEATH: Array<[number, 'base' | PartialPose]> = [
  [0, 'base'], [0.35, deg({ hips: [-28, 0, 0], spine: [12, 0, 0], lUA: [-40, 0, 50], rUA: [-40, 0, -50], hipY: -0.18 })],
  [1.0, deg({ hips: [-86, 0, 0], spine: [10, 0, 0], head: [14, 24, 0], lUA: [-36, 0, 66], rUA: [-54, 0, -58], lFA: [-18, 0, 0], rFA: [-24, 0, 0], lTh: [-16, 0, 8], rTh: [-8, 0, -8], lSh: [22, 0, 0], rSh: [10, 0, 0], hipY: -0.80, hipZ: -0.10 })],
];

const FIST = { yk: -0.098, ua: 0.034, um: -0.008, uf: 0, rf: 0.025, curl: 0.1, fan: 0.3 };

function buildFistMorph(bodyPos: Float32Array, bodyNrm: Float32Array, bodySi: Uint8Array, bodySw: Uint8Array, rest: Record<string, [number, number, number]>) {
  const n = bodyPos.length / 3, side = new Int8Array(n), hs = { l: 0, r: 0 }, cnt = { l: 0, r: 0 };
  for (let v = 0; v < n; v++) {
    let wl = 0, wr = 0;
    for (let k = 0; k < 4; k++) {
      const bi = bodySi[v * 4 + k], w = bodySw[v * 4 + k] / 255;
      if (bi === BI.lHand) wl += w; else if (bi === BI.rHand) wr += w;
    }
    if (wl < 0.01 && wr < 0.01) continue;
    const s = wr >= wl ? 'r' : 'l';
    side[v] = s === 'l' ? 1 : -1; cnt[s]++;
    hs[s] = Math.max(hs[s], rest[s + 'Hand'][1] - bodyPos[v * 3 + 1]);
  }
  hs.l = hs.l > 0 ? hs.l / 0.203 : 1; hs.r = hs.r > 0 ? hs.r / 0.203 : 1;
  const grip = { l: new THREE.Vector3(-FIST.ua * hs.l, FIST.yk * hs.l, 0), r: new THREE.Vector3(FIST.ua * hs.r, FIST.yk * hs.r, 0) };
  const fist = new Float32Array(n * 4), fistN = new Float32Array(n * 3);
  const D0 = FIST.ua - FIST.uf - FIST.rf, R0 = FIST.ua - FIST.um - D0;
  for (let v = 0; v < n; v++) {
    if (!side[v]) continue;
    const s = side[v] > 0 ? 'l' : 'r', sg = s === 'r' ? 1 : -1, J = rest[s + 'Hand'], k = hs[s];
    fist[v * 4 + 3] = side[v];
    if (cnt[s] < 160) continue;
    const u = ((bodyPos[v * 3] - J[0]) * sg) / k, y = (bodyPos[v * 3 + 1] - J[1]) / k, z = (bodyPos[v * 3 + 2] - J[2]) / k;
    let nu = bodyNrm[v * 3] * sg, ny = bodyNrm[v * 3 + 1], nz = bodyNrm[v * 3 + 2], u2 = u, y2 = y, z2 = z;
    if (y < FIST.yk) {
      const sd = FIST.yk - y, ph = (sd / R0) * (1 + (FIST.curl * sd) / 0.1), r = FIST.ua - u - D0 * smoothstep(0, 0.02, sd);
      const c = Math.cos(ph), sn = Math.sin(ph);
      u2 = FIST.ua - r * c; y2 = FIST.yk - r * sn; z2 = z * (1 - FIST.fan * smoothstep(0, 0.05, sd));
      const nu2 = nu * c - ny * sn; ny = nu * sn + ny * c; nu = nu2;
    }
    fist[v * 4] = (u2 - u) * sg * k; fist[v * 4 + 1] = (y2 - y) * k; fist[v * 4 + 2] = (z2 - z) * k;
    fistN[v * 3] = nu * sg - bodyNrm[v * 3]; fistN[v * 3 + 1] = ny - bodyNrm[v * 3 + 1]; fistN[v * 3 + 2] = nz - bodyNrm[v * 3 + 2];
  }
  return { fist, fistN, grip };
}

function mergeSkinnedParts(parts: BuiltPart[], ankleY: number): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.n; ni += p.index.length; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const ao = new Float32Array(nv), reg = new Float32Array(nv), det = new Float32Array(nv), col = new Float32Array(nv);
  const neck = new Float32Array(nv * 4), si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
  const fist = new Float32Array(nv * 4), fistN = new Float32Array(nv * 3);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);

  let o = 0, oi = 0;
  for (const p of parts) {
    pos.set(p.pos, o * 3); nrm.set(p.nrm, o * 3); uv.set(p.uv, o * 2);
    if (p.fist) fist.set(p.fist, o * 4);
    if (p.fistN) fistN.set(p.fistN, o * 3);
    if (p.neckP) for (let i = 0; i < p.n; i++) {
      neck[(o + i) * 4] = p.neckP[i * 3]; neck[(o + i) * 4 + 1] = p.neckP[i * 3 + 1];
      neck[(o + i) * 4 + 2] = p.neckP[i * 3 + 2]; neck[(o + i) * 4 + 3] = 2;
    }
    const aoByte = p.ao instanceof Uint8Array, swByte = p.sw instanceof Uint8Array;
    for (let i = 0; i < p.n; i++) {
      ao[o + i] = aoByte ? p.ao[i] / 255 : p.ao[i];
      reg[o + i] = p.reg ? p.reg[i] : -1; det[o + i] = p.det ? p.det[i] : 0; col[o + i] = p.col ? p.col[i] : 0;
      for (let k = 0; k < 4; k++) { si[(o + i) * 4 + k] = p.si[i * 4 + k]; sw[(o + i) * 4 + k] = swByte ? p.sw[i * 4 + k] / 255 : p.sw[i * 4 + k]; }
    }
    for (let t = 0; t < p.index.length; t++) idx[oi + t] = p.index[t] + o;
    o += p.n; oi += p.index.length;
  }

  for (let v = 0; v < nv; v++) {
    const f = 1 - smoothstep(ankleY - 0.025, ankleY + 0.035, pos[v * 3 + 1]);
    if (f <= 0) continue;
    for (let k = 0; k < 4; k++) {
      const b = si[v * 4 + k], ft = b === BI.lSh ? BI.lFoot : b === BI.rSh ? BI.rFoot : -1;
      if (ft < 0 || sw[v * 4 + k] <= 0) continue;
      if (f > 0.999) { si[v * 4 + k] = ft; continue; }
      let j = 0;
      while (j < 4 && sw[v * 4 + j] > 0) j++;
      if (j < 4) { si[v * 4 + j] = ft; sw[v * 4 + j] = sw[v * 4 + k] * f; sw[v * 4 + k] *= 1 - f; }
      else if (f > 0.5) si[v * 4 + k] = ft;
    }
  }

  // Compact away unreferenced vertices (e.g. body triangles hidden under armor/boots/helmets!)
  const remap = new Int32Array(nv).fill(-1);
  let unq = 0;
  for (let t = 0; t < ni; t++) {
    const ov = idx[t];
    if (remap[ov] < 0) remap[ov] = unq++;
    idx[t] = remap[ov];
  }
  const cPos = new Float32Array(unq * 3), cNrm = new Float32Array(unq * 3), cUv = new Float32Array(unq * 2);
  const cAo = new Float32Array(unq), cReg = new Float32Array(unq), cDet = new Float32Array(unq), cCol = new Float32Array(unq);
  const cNeck = new Float32Array(unq * 4), cSi = new Uint16Array(unq * 4), cSw = new Float32Array(unq * 4);
  const cFist = new Float32Array(unq * 4), cFistN = new Float32Array(unq * 3);
  for (let v = 0; v < nv; v++) {
    const dv = remap[v];
    if (dv < 0) continue;
    cPos.set(pos.subarray(v * 3, v * 3 + 3), dv * 3); cNrm.set(nrm.subarray(v * 3, v * 3 + 3), dv * 3);
    cUv.set(uv.subarray(v * 2, v * 2 + 2), dv * 2);
    cAo[dv] = ao[v]; cReg[dv] = reg[v]; cDet[dv] = det[v]; cCol[dv] = col[v];
    cNeck.set(neck.subarray(v * 4, v * 4 + 4), dv * 4);
    cSi.set(si.subarray(v * 4, v * 4 + 4), dv * 4); cSw.set(sw.subarray(v * 4, v * 4 + 4), dv * 4);
    cFist.set(fist.subarray(v * 4, v * 4 + 4), dv * 4); cFistN.set(fistN.subarray(v * 3, v * 3 + 3), dv * 3);
  }
  const finalIdx = unq <= 65535 && idx instanceof Uint32Array ? new Uint16Array(idx) : idx;

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(cPos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(cNrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(cUv, 2)); g.setAttribute('aAO', new THREE.BufferAttribute(cAo, 1));
  g.setAttribute('aReg', new THREE.BufferAttribute(cReg, 1)); g.setAttribute('aDet', new THREE.BufferAttribute(cDet, 1));
  g.setAttribute('aCol', new THREE.BufferAttribute(cCol, 1)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(cSi, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(cSw, 4)); g.setAttribute('aFist', new THREE.BufferAttribute(cFist, 4));
  g.setAttribute('aFistN', new THREE.BufferAttribute(cFistN, 3)); g.setAttribute('aNeckP', new THREE.BufferAttribute(cNeck, 4));
  g.setIndex(new THREE.BufferAttribute(finalIdx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.4);
  return g;
}

interface LegDims { hh: number; hj: number; hx: number; th: number; sh: number; an: number; }

function solveLeg2Bone(P: Float32Array, side: 'l' | 'r', dz: number, dy: number, L: LegDims): void {
  const { th, sh } = L, Dd = Math.min(Math.hypot(dz, dy), th + sh - 0.002);
  const kneeInt = Math.acos(clamp((th * th + sh * sh - Dd * Dd) / (2 * th * sh), -1, 1));
  const a = Math.atan2(dz, -dy), b = Math.acos(clamp((th * th + Dd * Dd - sh * sh) / (2 * th * Dd), -1, 1));
  P[IX[side + 'Th']] = -(a + b); P[IX[side + 'Sh']] = Math.PI - kneeInt;
}

export class BipedActor implements CharacterActorHandle {
  public readonly root = new THREE.Group();
  private readonly bundle: CharAssetBundle;
  private cfg: BipedPresetConfig;
  private readonly mat: CharSkinnedMaterial;
  private readonly mesh: THREE.SkinnedMesh;
  private readonly bones: THREE.Bone[];
  private readonly boneMap: Record<string, THREE.Bone> = {};
  private readonly rest: Record<string, [number, number, number]> = {};
  private readonly capeBase: number;
  private readonly hipH: number;
  private readonly scale: number;
  private readonly leg: LegDims;
  private readonly bodyPos: Float32Array;
  private readonly bodySi: Uint8Array;
  private readonly grip: { l: THREE.Vector3; r: THREE.Vector3 };
  private readonly seed = Math.random() * 40;

  private capeSim: CapeSim | null = null;
  private weapon: BuiltWeapon | null = null;
  private bow: BowController | null = null;
  private pendulum: PendulumController | null = null;
  private gargoyleWings: GargoyleWingsController | null = null;
  private attachedNodes: THREE.Object3D[] = [];
  private _pendingCapeRest: Float32Array | null = null;

  private readonly basePose = new Float32Array(PL);
  private readonly outPose = new Float32Array(PL);
  private inCombat = false; private moving = false; private moveBlend = 0; private runBlend = 0;
  private phase = Math.random() * Math.PI * 2; private prevWorldX = NaN; private prevWorldZ = NaN;
  private smoothSpeed = 0; private dead = false; private deathT = 0;
  private oneShotClip: ActorClipName | null = null; private oneShotAge = 0; private oneShotDur = 0.7; private oneShotOnDone?: () => void;

  constructor(bundle: CharAssetBundle, cfg: BipedPresetConfig) {
    this.bundle = bundle; this.cfg = cfg; this.scale = cfg.scale ?? 1.0;
    const spec = buildRigSpec(bundle, cfg.look);
    this.hipH = spec.bones[BI.hips][2][1];
    const body = buildMorphedBody(bundle, cfg.look);
    this.bodyPos = body.pos; this.bodySi = body.si;

    const bodyTex = (cfg.look.kind ? bundle.foeTex[cfg.look.kind] : null) || (cfg.look.age === 'old' ? bundle.bodyOldTex : bundle.bodyTex);
    this.mat = createCharMaterial(bundle, bodyTex);
    paintCharMaterial(this.mat, cfg.colors, cfg.look);

    const bones = spec.bones.map(([n, , p]) => { const bn = new THREE.Bone(); bn.name = n; bn.position.set(p[0], p[1], p[2]); return bn; });
    spec.bones.forEach(([, par], i) => { if (par >= 0) bones[par].add(bones[i]); });
    this.capeBase = bones.length;
    for (let k = 0; k < CAPE.NC * CAPE.NR; k++) { const bn = new THREE.Bone(); bn.name = 'cape' + k; bn.matrixAutoUpdate = false; bones.push(bn); }
    this.bones = bones;
    spec.bones.forEach(([n, par, p], i) => {
      this.boneMap[n] = bones[i];
      const pp = par >= 0 ? this.rest[spec.bones[par][0]] : [0, 0, 0];
      this.rest[n] = [pp[0] + p[0], pp[1] + p[1], pp[2] + p[2]];
    });

    const fistData = buildFistMorph(body.pos, body.nrm, body.si, body.sw, this.rest);
    this.grip = fistData.grip;
    const kneeY = this.rest.lSh[1], hipJY = this.rest.lTh[1], anY = this.rest.lFoot[1];
    this.leg = { hh: this.hipH, hj: hipJY - this.hipH, hx: Math.abs(this.rest.lTh[0]), th: Math.max(0.2, hipJY - kneeY), sh: Math.max(0.2, kneeY - anY), an: Math.max(0.05, anY) };

    const U = this.mat.charUniforms.uLegP.value;
    U[0].set(...this.rest.lTh); U[1].set(...this.rest.lSh); U[2].set(...this.rest.lFoot);
    U[3].set(...this.rest.rTh); U[4].set(...this.rest.rSh); U[5].set(...this.rest.rFoot);
    this.mat.charUniforms.uLegR.value.set(0.112, 0.095, 0.078, 0.025);

    this.mesh = new THREE.SkinnedMesh(this.assembleGeometry(body, fistData, cfg), this.mat);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.add(bones[0]);
    for (let k = this.capeBase; k < bones.length; k++) this.mesh.add(bones[k]);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(bones));
    this.root.add(this.mesh);
    this.root.scale.setScalar(this.scale);

    this.setupAttachments(cfg);
    this.evaluatePose(0.016, 0, this.root);
  }

  private capeContext() {
    return { mesh: this.mesh, bones: this.bones, capeBase: this.capeBase, rest: this.rest, bodyPos: this.bodyPos, bodySi: this.bodySi, scale: this.scale };
  }

  private assembleGeometry(body: ReturnType<typeof buildMorphedBody>, fistData: ReturnType<typeof buildFistMorph>, cfg: BipedPresetConfig): THREE.BufferGeometry {
    const parts: BuiltPart[] = [{
      n: body.n, pos: body.pos, nrm: body.nrm, uv: body.uv, ao: body.ao, reg: null, det: null,
      si: body.si, sw: body.sw, index: body.index, fist: fistData.fist, fistN: fistData.fistN, neckP: body.neckP,
    }];
    const isFoe = Boolean(cfg.look.kind && this.bundle.foeMeshes[cfg.look.kind]);
    const bm = !isFoe ? (cfg.look.sex === 'f' ? femaleHeightMap(this.bundle) : maleHeightMap()) : null;

    const addHeadPart = (meshName: string, reg: number, det: number) => {
      const m = this.bundle.humanMeshes[meshName];
      if (!m) return;
      const pos = bm ? mapY(m.pos, bm.toF) : new Float32Array(m.pos);
      const si = new Uint8Array(m.count * 4), sw = new Uint8Array(m.count * 4), uv = new Float32Array(m.count * 2);
      for (let i = 0; i < m.count; i++) {
        si[i * 4] = BI.head; sw[i * 4] = 255;
        uv[i * 2] = Math.atan2(pos[i * 3], pos[i * 3 + 2]) * 0.11; uv[i * 2 + 1] = pos[i * 3 + 1];
      }
      parts.push({ n: m.count, pos, nrm: smoothNormals(pos, m.index, m.src), uv, ao: m.ao, reg: new Float32Array(m.count).fill(reg), det: new Float32Array(m.count).fill(det), si, sw, index: m.index });
    };

    if (!isFoe) {
      const headHat = cfg.eq.head?.t;
      const closedHelm = cfg.customHead === 'knight_helm' || cfg.customHead === 'sentinel_helm' || cfg.customHead === 'stag_skull_boss' || cfg.customHead === 'warlock_mask';
      const hideHair = closedHelm || cfg.customHead === 'barbute_helm' || cfg.customHead === 'kettle_helm' || headHat === 'wimple';
      if (!hideHair && cfg.look.hair && cfg.look.hair !== 'bald') {
        const key = 'hair_' + (headHat === 'hood' ? 'crop' : cfg.look.hair);
        addHeadPart(this.bundle.humanMeshes[key] ? key : 'hair_short', REG.hair, 1);
      }
      if (!closedHelm && cfg.look.sex !== 'f' && cfg.look.beard && cfg.look.beard !== 'none' && this.bundle.humanMeshes['beard_' + cfg.look.beard]) {
        addHeadPart('beard_' + cfg.look.beard, REG.hair, 1);
      }
      if (headHat && HAT_PART[headHat]) addHeadPart('hat_' + HAT_PART[headHat][0], REG.hood, HAT_PART[headHat][1]);
    }

    const canonicalBody = bm ? { ...body, pos: body.canonPos || mapY(body.pos, bm.toM) } : body;
    const built = buildOutfitPieces(canonicalBody, Math.abs(this.rest.lUA[0]), Math.abs(this.rest.lTh[0]), cfg.look, cfg.eq, this.capeBase);
    for (const p of built.parts) parts.push(bm ? { ...p, pos: bm.mapPart ? bm.mapPart(p.pos, p.si, p.sw) : mapY(p.pos, bm.toF) } : p);

    // Hide cranial/facial triangles inside closed full helmets so nose/chin/ears can NEVER clip through steel!
    if (!isFoe && (cfg.customHead === 'knight_helm' || cfg.customHead === 'sentinel_helm' || cfg.customHead === 'stag_skull_boss' || cfg.customHead === 'warlock_mask')) {
      const cPos = canonicalBody.pos, cSi = canonicalBody.si, I = parts[0].index;
      const inHelm = (v: number) => cSi[v * 4] === BI.head && cPos[v * 3 + 1] > 1.615;
      for (let t = 0; t < I.length / 3; t++) if (inHelm(I[t * 3]) || inHelm(I[t * 3 + 1]) || inHelm(I[t * 3 + 2])) built.hide.add(t);
    }

    if (built.hide.size > 0) {
      const I = parts[0].index, keep = new Uint16Array(I.length);
      let kn = 0;
      for (let t = 0; t < I.length / 3; t++) if (!built.hide.has(t)) { keep[kn++] = I[t * 3]; keep[kn++] = I[t * 3 + 1]; keep[kn++] = I[t * 3 + 2]; }
      parts[0] = { ...parts[0], index: keep.subarray(0, kn) };
    }
    this.mat.charUniforms.uHoseTop.value = built.hoseTop === null ? 99 : bm ? bm.toF(built.hoseTop) : built.hoseTop;
    this._pendingCapeRest = built.cape ? (bm ? mapY(built.cape.rest, bm.toF) : built.cape.rest) : null;
    if (!built.cape) this.capeSim = null;
    return mergeSkinnedParts(parts, this.rest.lFoot[1]);
  }

  private setupAttachments(cfg: BipedPresetConfig): void {
    for (const n of this.attachedNodes) { n.parent?.remove(n); disposeUnshared(n); }
    this.attachedNodes = []; this.weapon = null; this.bow = null; this.pendulum = null; this.gargoyleWings = null;
    this.capeSim = this._pendingCapeRest ? new CapeSim(this.capeContext(), this._pendingCapeRest) : null;

    let fistL = 0, fistR = 0;
    const attach = (bone: string, node: THREE.Object3D) => { this.boneMap[bone].add(node); this.attachedNodes.push(node); };

    if (cfg.weaponId) {
      const w = buildWeaponById(cfg.weaponId, cfg.temperLevel ?? 0);
      this.weapon = w; this.bow = w.bow ?? null; this.pendulum = w.pendulum ?? null;
      const side = w.hand === 'lHand' ? 'l' : 'r';
      w.mesh.position.copy(this.grip[side]); attach(w.hand, w.mesh);
      if (side === 'l') fistL = 1; else fistR = 1;
      if (w.offhandMesh) { w.offhandMesh.position.copy(this.grip.l); attach('lHand', w.offhandMesh); fistL = 1; }
    }
    if (cfg.shield && (!this.weapon || !this.weapon.hidesShield)) { attach('lFA', buildKnightShield(cfg.shieldVariant ?? 'foix')); fistL = 1; }
    if (cfg.scabbard) attach('hips', buildHipScabbard(cfg.weaponId));
    if (cfg.quiver) attach('chest', buildBackQuiver());
    if (cfg.customHead) attach('head', buildCustomHeadgear(cfg.customHead));
    if (cfg.relicId) attach('hips', buildRelicMesh(cfg.relicId));
    if (cfg.beltAccessory) attach('hips', buildBeltAccessory(cfg.beltAccessory));
    if (cfg.chestAttachment === 'hollow_shepherd') attach('chest', buildHollowShepherdMantle());
    if (cfg.chestAttachment === 'gargoyle_wings') {
      const gw = buildGargoyleWings();
      this.gargoyleWings = gw;
      attach('chest', gw.root);
    }
    this.mat.charUniforms.uFist.value.set(fistL, fistR);
  }

  public rebuildEquipment(cfg: BipedPresetConfig): void {
    this.cfg = cfg;
    paintCharMaterial(this.mat, cfg.colors, cfg.look);
    const body = buildMorphedBody(this.bundle, cfg.look);
    const newGeo = this.assembleGeometry(body, buildFistMorph(body.pos, body.nrm, body.si, body.sw, this.rest), cfg);
    this.mesh.geometry.dispose();
    this.mesh.geometry = newGeo;
    this.setupAttachments(cfg);
    this.evaluatePose(0.016, performance.now() * 0.001, this.root);
  }

  public setCombatMode(inCombat: boolean): void { this.inCombat = inCombat; }
  public setMoving(moving: boolean): void { this.moving = moving; }
  public setDead(dead: boolean): void { this.dead = dead; if (dead) this.deathT = 0; }

  public playOneShot(clip: ActorClipName, onDone?: () => void): void {
    if (clip === 'Death') { this.dead = true; this.deathT = 0; this.oneShotClip = null; return; }
    this.oneShotClip = clip; this.oneShotAge = 0; this.oneShotOnDone = onDone;
    this.oneShotDur = clip === 'Attack' ? (this.bow ? 0.92 : 0.68) : clip === 'Cast' ? 0.78 : clip === 'UseItem' ? 1.05 : clip === 'Throw' ? 0.68 : clip === 'Hit' ? 0.42 : 0.95;
  }

  private evaluatePose(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void {
    const P = this.basePose;
    P.fill(0);
    const { x: wx, y: wy, z: wz } = worldAnchor.position;
    let instSpeed = 0;
    if (!Number.isNaN(this.prevWorldX) && dt > 1e-4 && dt < 0.25) {
      const ds = Math.hypot(wx - this.prevWorldX, wz - this.prevWorldZ);
      if (ds < 3.5) { instSpeed = ds / dt; if (ds > 0.0005) this.phase = (this.phase + (Math.PI * ds) / strideLen(Math.min(5.5, instSpeed))) % (Math.PI * 2); }
    }
    this.prevWorldX = wx; this.prevWorldZ = wz;
    const targetSpeed = instSpeed > 0.08 ? instSpeed : this.moving ? 3.8 : 0;
    if (instSpeed <= 0.08 && this.moving) this.phase = (this.phase + (Math.PI * 3.8 * dt) / strideLen(3.8)) % (Math.PI * 2);

    this.smoothSpeed = damp(this.smoothSpeed, targetSpeed, 14, dt);
    const spNorm = clamp(this.smoothSpeed / 4.2, 0, 1.35);
    this.moveBlend = damp(this.moveBlend, spNorm > 0.06 ? clamp(spNorm * 2.2, 0, 1) : 0, 14, dt);
    this.runBlend = damp(this.runBlend, smoothstep(0.55, 1.05, spNorm) * this.moveBlend, 8, dt);

    const move = this.moveBlend, runK = this.runBlend, walkK = move * (1 - runK), idle = 1 - move;
    const L = strideLen(this.smoothSpeed), aw = clamp(L / 0.85, 0.35, 1.25), ar = clamp(L / 1.48, 0.55, 1.18);
    const uL = (this.phase - Math.PI / 2) / (2 * Math.PI), uR = uL + 0.5;
    const hL = (loopCR(GAIT_WALK_HIP, uL) * walkK * aw + loopCR(GAIT_RUN_HIP, uL) * runK * ar) * D;
    const kL = (loopCR(GAIT_WALK_KNEE, uL) * walkK * Math.min(1, aw * 1.1) + loopCR(GAIT_RUN_KNEE, uL) * runK) * D;
    const hR = (loopCR(GAIT_WALK_HIP, uR) * walkK * aw + loopCR(GAIT_RUN_HIP, uR) * runK * ar) * D;
    const kR = (loopCR(GAIT_WALK_KNEE, uR) * walkK * Math.min(1, aw * 1.1) + loopCR(GAIT_RUN_KNEE, uR) * runK) * D;

    const c2 = Math.cos(2 * Math.PI * uL), s2 = Math.sin(2 * Math.PI * uL);
    const yawPelv = c2 * (0.095 * walkK + 0.075 * runK) * Math.min(1, aw);
    const rollPelv = s2 * (0.052 * walkK + 0.036 * runK);
    const bob = -(0.5 + 0.5 * Math.cos(4 * Math.PI * uL)) * 0.028 * walkK * aw - (0.5 + 0.5 * Math.cos(4 * Math.PI * (uL - 0.12))) * 0.055 * runK;
    const ws = Math.sin(timeSec * 0.65 + this.seed * 1.7) * 0.6 + Math.sin(timeSec * 0.27 + this.seed) * 0.4;
    const breath = Math.sin(timeSec * 1.75 + this.seed * 2.1), iroll = ws * 0.042 * idle;

    setP(P, 'hips', 0, yawPelv, rollPelv + iroll);
    const lean = 0.03 + 0.065 * walkK + 0.18 * runK;
    setP(P, 'spine', lean + Math.cos(4 * Math.PI * uL) * 0.015 * move + breath * 0.01 * idle, -yawPelv * 0.6, -(rollPelv + iroll) * 0.6);
    setP(P, 'chest', breath * 0.024 * idle + 0.02 * runK, -yawPelv * 0.85, -(rollPelv + iroll) * 0.35);
    const lookIdle = idle * (Math.sin(timeSec * 0.36 + this.seed * 3.1) * 0.18 + Math.sin(timeSec * 0.92 + this.seed) * 0.05);
    setP(P, 'head', -lean * 0.5 + breath * 0.01 * idle, yawPelv * 0.5 + lookIdle, (rollPelv + iroll) * 0.35);

    const sk = idle * 0.065, addL = 0.018 * idle - (0.048 * walkK + 0.068 * runK);
    setP(P, 'lTh', -hL - sk * (1 - ws) * 0.5, 0, addL - rollPelv - iroll);
    setP(P, 'rTh', -hR - sk * (1 + ws) * 0.5, 0, -addL - rollPelv - iroll);
    setP(P, 'lSh', kL + sk * (1 - ws), 0, 0); setP(P, 'rSh', kR + sk * (1 + ws), 0, 0);

    const armA = 0.30 * walkK * Math.min(1.25, aw) + 0.52 * runK * ar;
    for (const [u, side] of [[uL, 'l'], [uR, 'r']] as const) {
      const ph = 2 * Math.PI * (u - 0.57), sw = Math.cos(ph), fwd = Math.max(0, sw), lfwd = Math.max(0, Math.cos(ph - 0.45));
      const sh = -sw * armA - (0.05 * walkK + 0.09 * runK) + 0.03 * idle + breath * 0.01 * idle;
      const ab = 0.09 + 0.05 * runK - fwd * (0.05 * walkK + 0.12 * runK) + breath * 0.008 * idle;
      const elb = 0.18 * idle + walkK * (0.24 + lfwd * 0.40) + runK * (1.18 + lfwd * 0.30);
      setP(P, side + 'UA', sh, side === 'l' ? -fwd * 0.12 : fwd * 0.12, side === 'l' ? ab : -ab);
      setP(P, side + 'FA', -elb, 0, 0); setP(P, side + 'Hand', 0.10 * idle + 0.10 * move, 0, 0);
    }
    P[HY] = bob - 0.010 * idle * Math.abs(ws) - 0.018 * runK; P[HZ] = 0.035 * runK;

    const carry = this.weapon?.carry, combatW = this.inCombat ? 1 : 0, sPh = Math.sin(this.phase);
    if (combatW > 0 && idle > 0.05) {
      const prevLTh = P[IX.lTh], prevLSh = P[IX.lSh], prevRTh = P[IX.rTh], prevRSh = P[IX.rSh];
      P[HY] = lerp(P[HY], this.cfg.isRogue ? -0.14 : -0.055, idle);
      if (this.cfg.isRogue) P[IX.spine] += 0.24 * idle;
      solveLeg2Bone(P, 'l', 0.18 - P[HZ], this.leg.an - (this.leg.hh + P[HY] + this.leg.hj), this.leg);
      solveLeg2Bone(P, 'r', -0.15 - P[HZ], this.leg.an - (this.leg.hh + P[HY] + this.leg.hj), this.leg);
      P[IX.lTh] = lerp(prevLTh, P[IX.lTh], idle); P[IX.lSh] = lerp(prevLSh, P[IX.lSh], idle);
      P[IX.rTh] = lerp(prevRTh, P[IX.rTh], idle); P[IX.rSh] = lerp(prevRSh, P[IX.rSh], idle);
    }

    if (carry === 'one' || carry === 'censer') {
      setP(P, 'rUA', (combatW ? -0.56 : -0.10) - sPh * 0.12 * move + breath * 0.015 * idle, combatW ? 0.12 : 0.04, combatW ? -0.18 : -0.12);
      setP(P, 'rFA', (combatW ? -0.85 : -0.26) - Math.max(0, -sPh) * 0.10 * move, 0, 0); setP(P, 'rHand', combatW ? 0.24 : 0.34, 0, 0);
    } else if (carry === 'long' || carry === 'staff') {
      setP(P, 'rUA', (combatW ? -0.42 : -0.14) - sPh * 0.08 * move, 0.14, -0.22); setP(P, 'rFA', combatW ? -0.96 : -0.78, 0, 0); setP(P, 'rHand', 0.22, -0.06, 0);
    } else if (carry === 'dual') {
      setP(P, 'rUA', (combatW ? -0.62 : -0.14) - sPh * 0.16 * move, 0.10, -0.22); setP(P, 'rFA', combatW ? -0.92 : -0.34, 0, 0);
      setP(P, 'lUA', (combatW ? -0.58 : -0.14) + sPh * 0.16 * move, -0.10, 0.22); setP(P, 'lFA', combatW ? -0.88 : -0.34, 0, 0);
    } else if (carry === 'bow') {
      if (combatW > 0) {
        setP(P, 'lUA', -0.92 + breath * 0.015 * idle, 0, 0.22); setP(P, 'lFA', -0.32, 0, 0); setP(P, 'lHand', 0, 0, 0);
        setP(P, 'rUA', -0.38, 0.24, -0.14); setP(P, 'rFA', -0.98, 0, 0);
      } else {
        setP(P, 'lUA', -0.26 + sPh * 0.12 * move, -0.06, 0.26); setP(P, 'lFA', -0.62 - Math.max(0, sPh) * 0.08 * move, 0.12, 0); setP(P, 'lHand', -0.18, 0, -0.34);
      }
    } else if (carry === 'crossbow') {
      setP(P, 'rUA', -0.68, 0.22, -0.16); setP(P, 'rFA', -0.82, 0, 0); setP(P, 'lUA', -0.74, -0.26, 0.18); setP(P, 'lFA', -0.78, 0, 0);
    }

    if (this.cfg.shield && (!this.weapon || !this.weapon.hidesShield)) {
      setP(P, 'lUA', (combatW ? -0.44 : -0.20) + sPh * 0.10 * move, 0, 0.24); setP(P, 'lFA', combatW ? -1.08 : -0.88, 0.18, 0); setP(P, 'lHand', 0.06, 0, 0);
    }
    if (idle > 0.6 && !this.oneShotClip && !this.dead) {
      if (this.cfg.ambientWork === 'smith') {
        const beat = Math.sin(timeSec * 4.2 + this.seed);
        setP(P, 'rUA', -0.45 - beat * 0.28, -0.15, -0.26); setP(P, 'rFA', -0.72 - beat * 0.25, 0, 0);
      } else if (this.cfg.ambientWork === 'bard') {
        setP(P, 'rUA', -0.62, 0.28, -0.18); setP(P, 'rFA', -1.05 + Math.sin(timeSec * 6.5 + this.seed) * 0.16, 0, 0);
        setP(P, 'lUA', -0.68, -0.25, 0.22); setP(P, 'lFA', -0.95, 0, 0);
      }
    }

    this.outPose.set(P);
    let bowDrawK = 0, showArrow = false;
    if (this.dead) {
      this.deathT = Math.min(1, this.deathT + dt * 1.45);
      sampleClip(CLIP_DEATH, this.deathT, P, this.outPose);
    } else if (this.oneShotClip) {
      this.oneShotAge += dt;
      const u = clamp(this.oneShotAge / this.oneShotDur, 0, 1);
      if (this.oneShotClip === 'Attack') {
        if (this.bow) { sampleClip(CLIP_BOW_DRAW, u, P, this.outPose); if (u < 0.68) { bowDrawK = smoothstep(0.14, 0.58, u); showArrow = u >= 0.12; } }
        else sampleClip(carry === 'dual' ? CLIP_DUAL_SLASH : CLIP_SLASH, u, P, this.outPose);
      } else {
        const clipMap: Partial<Record<ActorClipName, Array<[number, 'base' | PartialPose]>>> = {
          Cast: CLIP_CAST, UseItem: CLIP_USE, Throw: CLIP_THROW, Hit: CLIP_HIT, Talk: CLIP_TALK,
        };
        const keys = clipMap[this.oneShotClip];
        if (keys) sampleClip(keys, u, P, this.outPose);
      }
      if (u >= 1) { const done = this.oneShotOnDone; this.oneShotClip = null; this.oneShotOnDone = undefined; done?.(); }
    }

    if (!this.dead && groundFn) {
      const cosY = Math.cos(worldAnchor.rotation.y), sinY = Math.sin(worldAnchor.rotation.y), s = this.scale;
      let minFootDrop = 0;
      const footGrounds: [number, number] = [0, 0];
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? 'l' : 'r', sg = k === 0 ? 1 : -1;
        const a = -this.outPose[IX[side + 'Th']], kn = this.outPose[IX[side + 'Sh']];
        const az = (this.leg.th * Math.sin(a) + this.leg.sh * Math.sin(a - kn)) * s, ax = sg * this.leg.hx * s;
        const gh = clamp((groundFn(wx + ax * cosY + az * sinY, wz - ax * sinY + az * cosY) - wy) / s, -0.35, 0.35);
        footGrounds[k] = gh; if (gh < minFootDrop) minFootDrop = gh;
      }
      this.outPose[HY] += minFootDrop * 0.72;
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? 'l' : 'r', gh = footGrounds[k];
        if (Math.abs(gh - minFootDrop * 0.72) > 0.025) {
          const a = -this.outPose[IX[side + 'Th']], kn = this.outPose[IX[side + 'Sh']];
          const az = this.leg.th * Math.sin(a) + this.leg.sh * Math.sin(a - kn);
          const ay = this.leg.hh + this.outPose[HY] + this.leg.hj - this.leg.th * Math.cos(a) - this.leg.sh * Math.cos(a - kn);
          const wantY = Math.max(ay, gh + this.leg.an);
          if (wantY > ay + 0.005) solveLeg2Bone(this.outPose, side, az, wantY - (this.leg.hh + this.outPose[HY] + this.leg.hj), this.leg);
        }
      }
    }

    for (let i = 1; i < NB; i++) this.bones[i].rotation.set(this.outPose[i * 3], this.outPose[i * 3 + 1], this.outPose[i * 3 + 2]);
    this.bones[1].position.set(0, this.hipH + this.outPose[HY], this.outPose[HZ]);
    if (this.bow) this.bow.setDraw(bowDrawK, showArrow);
    if (this.gargoyleWings) {
      const flap = Math.sin(timeSec * (this.moving || this.inCombat ? 4.8 : 1.7) + this.seed) * (this.moving || this.inCombat ? 0.34 : 0.08);
      this.gargoyleWings.left.rotation.y = -0.22 + flap;
      this.gargoyleWings.right.rotation.y = 0.22 - flap;
    }
    this.root.updateMatrixWorld(true);
    if (this.capeSim) this.capeSim.update(this.capeContext(), dt, timeSec, wy);
    if (this.pendulum) this.pendulum.update(dt);
  }

  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void {
    this.evaluatePose(dt, timeSec, worldAnchor, groundFn);
  }

  public dispose(): void {
    for (const n of this.attachedNodes) { n.parent?.remove(n); disposeUnshared(n); }
    this.attachedNodes = [];
    this.mesh.skeleton?.dispose();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

export interface QuadrupedPresetConfig {
  kind: 'wolf' | 'boar' | 'bear' | 'sheep'; scale: number;
  main: [number, number, number]; dark: [number, number, number]; light: [number, number, number];
  eye?: [number, number, number]; canRear?: boolean;
}

let sharedQuadMat: THREE.MeshStandardMaterial | null = null;

export class QuadrupedActor implements CharacterActorHandle {
  public readonly root = new THREE.Group();
  private readonly mesh: THREE.SkinnedMesh;
  private readonly B: Record<string, THREE.Bone> = {};
  private readonly rest: Record<string, THREE.Vector3> = {};
  private readonly cfg: QuadrupedPresetConfig;
  private readonly seed = Math.random() * 50;
  private phase = Math.random() * Math.PI * 2; private prevX = NaN; private prevZ = NaN;
  private smoothSpeed = 0; private moving = false; private inCombat = false; private dead = false; private deathT = 0;
  private oneShotClip: ActorClipName | null = null; private oneShotAge = 0; private oneShotDur = 0.72; private oneShotOnDone?: () => void;

  constructor(bundle: CharAssetBundle, cfg: QuadrupedPresetConfig) {
    this.cfg = cfg;
    const m = bundle.animalMeshes[cfg.kind];
    if (!m) throw new Error(`Missing animal mesh: ${cfg.kind}`);
    const n = m.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3);
    const P: Record<string, [number, number, number]> = {
      main: cfg.main, dark: cfg.dark, light: cfg.light, eye: cfg.eye ?? [0.05, 0.04, 0.03],
      bone: [0.85, 0.79, 0.68], hoof: [0.14, 0.12, 0.10], nose: [0.08, 0.07, 0.07],
      mane: cfg.dark, spot: cfg.dark, inner: cfg.light, pink: [0.76, 0.54, 0.52],
    };
    for (let i = 0; i < n; i++) {
      let tot = 0;
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = m.si[i * 4 + k]; tot += sw[i * 4 + k] = m.sw[i * 4 + k]; }
      for (let k = 0; k < 4; k++) sw[i * 4 + k] = tot ? sw[i * 4 + k] / tot : k === 0 ? 1 : 0;
      const c = P[bundle.animalZones[m.zone[i]]] ?? cfg.main, ao = 0.45 + 0.55 * (m.ao[i] / 255);
      const v = 0.93 + 0.07 * Math.sin(m.pos[i * 3] * 41 + m.pos[i * 3 + 1] * 37 + m.pos[i * 3 + 2] * 29);
      col[i * 3] = c[0] * ao * v; col[i * 3 + 1] = c[1] * ao * v; col[i * 3 + 2] = c[2] * ao * v;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.pos), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(m.index), 1));
    geo.computeVertexNormals(); geo.computeBoundingSphere();

    sharedQuadMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 });
    this.mesh = new THREE.SkinnedMesh(geo, sharedQuadMat);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;

    const abs: Record<string, [number, number, number]> = { root: [0, 0, 0], ...m.bp };
    const bones = m.bones.map((name) => { const bn = new THREE.Bone(); bn.name = name; this.B[name] = bn; return bn; });
    m.bones.forEach((name, i) => {
      const pn = m.parent[name], a = abs[name] || [0, 0, 0], pa = pn ? abs[pn] : [0, 0, 0];
      bones[i].position.set(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]);
      this.rest[name] = bones[i].position.clone();
      if (pn) bones[m.bones.indexOf(pn)].add(bones[i]);
    });
    this.mesh.add(bones[0]); this.mesh.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(bones));
    this.root.add(this.mesh); this.root.scale.setScalar(cfg.scale);
  }

  public setCombatMode(c: boolean): void { this.inCombat = c; }
  public setMoving(m: boolean): void { this.moving = m; }
  public setDead(d: boolean): void { this.dead = d; if (d) this.deathT = 0; }
  public playOneShot(clip: ActorClipName, onDone?: () => void): void {
    if (clip === 'Death') { this.dead = true; this.deathT = 0; return; }
    this.oneShotClip = clip; this.oneShotAge = 0; this.oneShotDur = clip === 'Attack' && this.cfg.canRear ? 0.92 : 0.62; this.oneShotOnDone = onDone;
  }

  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D): void {
    const { x: wx, z: wz } = worldAnchor.position;
    let instSpeed = 0;
    if (!Number.isNaN(this.prevX) && dt > 1e-4 && dt < 0.25) {
      const ds = Math.hypot(wx - this.prevX, wz - this.prevZ);
      if (ds < 3.5) { instSpeed = ds / dt; if (ds > 0.0005) this.phase = (this.phase + (ds * 5.2) / this.cfg.scale) % (Math.PI * 2); }
    }
    this.prevX = wx; this.prevZ = wz;
    if (instSpeed <= 0.08 && this.moving) this.phase = (this.phase + 4.8 * dt) % (Math.PI * 2);
    this.smoothSpeed = damp(this.smoothSpeed, instSpeed > 0.08 ? instSpeed : this.moving ? 3.5 : 0, 12, dt);
    const mv = clamp(this.smoothSpeed / 2.2, 0, 1), B = this.B, body = B.body;
    if (!body) return;

    if (this.dead) {
      this.deathT = Math.min(1, this.deathT + dt * 1.6);
      const k = smoothstep(0, 1, this.deathT);
      body.rotation.set(0, 0, k * Math.PI * 0.48);
      body.position.copy(this.rest.body); body.position.y -= this.rest.body.y * 0.55 * k;
      return;
    }

    for (const [up, lo, off, dir] of [['lf', 'lf2', 0, 1], ['rf', 'rf2', Math.PI, 1], ['lb', 'lb2', Math.PI * 0.5, -1], ['rb', 'rb2', Math.PI * 1.5, -1]] as const) {
      const ph = this.phase + off, lift = Math.max(0, Math.cos(ph)) * 0.52 * mv;
      if (B[up]) B[up].rotation.set(Math.sin(ph) * 0.46 * mv, 0, 0);
      if (B[lo]) B[lo].rotation.set(dir > 0 ? lift : -lift * 0.75, 0, 0);
    }

    const breath = Math.sin(timeSec * 2.2 + this.seed);
    let bodyPitch = Math.sin(this.phase * 2) * 0.05 * mv, bodyYOff = Math.abs(Math.sin(this.phase)) * 0.04 * mv;
    let neckPitch = breath * 0.05 * (1 - mv) + (this.cfg.kind === 'sheep' && !mv ? 0.45 * Math.max(0, Math.sin(timeSec * 0.6 + this.seed)) : 0);
    let jawOpen = this.inCombat ? 0.14 + Math.max(0, breath) * 0.12 : 0.03;

    if (this.oneShotClip) {
      this.oneShotAge += dt;
      const u = clamp(this.oneShotAge / this.oneShotDur, 0, 1);
      if (this.oneShotClip === 'Attack') {
        if (this.cfg.canRear) {
          const rear = Math.sin(Math.PI * smoothstep(0, 0.72, u));
          bodyPitch -= rear * 0.92; bodyYOff += rear * 0.22; jawOpen = 0.52 * rear;
          if (B.lf) B.lf.rotation.x = -rear * 1.15; if (B.rf) B.rf.rotation.x = -rear * 1.15;
        } else {
          const snap = Math.sin(Math.PI * u); bodyPitch += snap * 0.24; neckPitch -= snap * 0.35; jawOpen = 0.55 * snap;
        }
      } else if (this.oneShotClip === 'Hit') bodyPitch -= Math.sin(Math.PI * u) * 0.28;
      if (u >= 1) { const done = this.oneShotOnDone; this.oneShotClip = null; this.oneShotOnDone = undefined; done?.(); }
    }

    body.rotation.set(bodyPitch, 0, Math.sin(this.phase) * 0.04 * mv);
    body.position.copy(this.rest.body); body.position.y += bodyYOff;
    if (B.neck) B.neck.rotation.set(neckPitch, Math.sin(timeSec * 0.8 + this.seed) * 0.14 * (1 - mv), 0);
    if (B.head) B.head.rotation.set(-neckPitch * 0.35, 0, 0);
    if (B.jaw) B.jaw.rotation.set(jawOpen, 0, 0);
    if (B.tail) B.tail.rotation.set(0.15, Math.sin(timeSec * 3.8 + this.seed) * (0.28 + 0.22 * mv), 0);
  }

  public dispose(): void { this.mesh.skeleton?.dispose(); this.mesh.geometry.dispose(); }
}

export class WingedGargoyleActor implements CharacterActorHandle {
  private readonly inner: BipedActor;
  private readonly seed = Math.random() * 20;
  private inCombat = false; private moving = false;
  constructor(bundle: CharAssetBundle, cfg: BipedPresetConfig) { this.inner = new BipedActor(bundle, cfg); }
  public get root(): THREE.Group { return this.inner.root; }
  public setCombatMode(c: boolean): void { this.inCombat = c; this.inner.setCombatMode(c); }
  public setMoving(m: boolean): void { this.moving = m; this.inner.setMoving(m); }
  public setDead(d: boolean): void { this.inner.setDead(d); }
  public playOneShot(clip: ActorClipName, onDone?: () => void): void { this.inner.playOneShot(clip, onDone); }
  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void {
    this.inner.update(dt, timeSec, worldAnchor, groundFn);
    this.inner.root.position.y = this.moving || this.inCombat ? Math.max(0, Math.sin(timeSec * 3.2 + this.seed) * 0.08 + 0.04) : 0;
  }
  public dispose(): void { this.inner.dispose(); }
}

export class SpectralWraithActor implements CharacterActorHandle {
  private readonly inner: BipedActor;
  private readonly seed = Math.random() * 25;
  private readonly wisps: THREE.Mesh[] = [];
  private readonly wispGeo = new THREE.OctahedronGeometry(0.055, 0);
  private readonly wispMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.78 });
  private dead = false;

  constructor(bundle: CharAssetBundle) {
    this.inner = new BipedActor(bundle, {
      scale: 1.04, look: { sex: 'f', build: 'slim', hair: 'long' },
      eq: { body: { t: 'robe' }, feet: { t: 'turnshoes' }, head: { t: 'hood' }, cloak: { t: 'hoodedcloak' } },
      colors: { skin: [0.46, 0.68, 0.78], body: [0.22, 0.44, 0.58], legs: [0.16, 0.34, 0.48], feet: [0.18, 0.36, 0.50], hood: [0.18, 0.38, 0.52], cloak: [0.24, 0.50, 0.66], cloak2: [0.55, 0.86, 0.96], trim: [0.62, 0.92, 1.0], eye: [0.85, 0.98, 1.0] },
    });
    this.inner.root.traverse((c) => {
      const m = c as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && m.material && !Array.isArray(m.material)) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.transparent = true; mat.opacity = 0.76; mat.emissive.setHex(0x1f7a9c); mat.emissiveIntensity = 0.58; mat.depthWrite = false;
      }
    });
    for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(this.wispGeo, this.wispMat); this.inner.root.add(w); this.wisps.push(w); }
  }

  public get root(): THREE.Group { return this.inner.root; }
  public setCombatMode(c: boolean): void { this.inner.setCombatMode(c); }
  public setMoving(m: boolean): void { this.inner.setMoving(m); }
  public setDead(d: boolean): void { this.dead = d; this.inner.setDead(d); }
  public playOneShot(clip: ActorClipName, onDone?: () => void): void { this.inner.playOneShot(clip, onDone); }
  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void {
    this.inner.update(dt, timeSec, worldAnchor, groundFn);
    this.inner.root.position.y = !this.dead ? 0.22 + Math.sin(timeSec * 2.2 + this.seed) * 0.10 : Math.max(0, this.inner.root.position.y - dt * 0.8);
    for (let i = 0; i < this.wisps.length; i++) {
      const a = timeSec * 1.8 + (i / this.wisps.length) * Math.PI * 2 + this.seed, r = 0.44 + Math.sin(timeSec * 2.5 + i) * 0.08;
      this.wisps[i].position.set(Math.cos(a) * r, 0.75 + Math.sin(timeSec * 2.1 + i * 1.4) * 0.35, Math.sin(a) * r);
    }
  }
  public dispose(): void { this.inner.dispose(); this.wispGeo.dispose(); this.wispMat.dispose(); }
}
