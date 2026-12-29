import * as THREE from 'three';
import { buildProceduralAnimal, buildProceduralSpider } from './animalBuilder';
import {
  buildMorphedBody, buildRigSpec, type CharAssetBundle, type CharacterLook, type CharSkinnedMaterial,
  createCharDepthMaterial, createCharMaterial, femaleHeightMap, maleHeightMap, mapY, paintCharMaterial, smoothNormals, smoothstep, srgbLin,
} from './charAssets';
import { CapeSim } from './capePhysics';
import { buildProceduralBeard, buildProceduralHair } from './hairBeardBuilder';
import { buildOutfitPieces, type BuiltPart, type OutfitEquipment } from './outfitBuilder';
import { BI, CAPE, HAT_PART, HY, HZ, IX, NB, PL, REG } from './rigDefs';
import {
  type BowController, buildBeltAccessory, buildCustomHeadgear,
  buildHipScabbard, buildHollowShepherdMantle, buildKnightShield, buildRelicMesh, buildThighQuiver,
  buildWeaponById, type BuiltWeapon, disposeUnshared, type PendulumController,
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
  chestAttachment?: 'hollow_shepherd';
  creatureStance?: 'feral' | 'undead' | 'gargoyle';
  ambientWork?: 'none' | 'smith' | 'bard' | 'guard' | 'priest'; isRogue?: boolean; isHero?: boolean;
}

export interface CharacterActorHandle {
  readonly root: THREE.Group; setCombatMode(inCombat: boolean): void; setMoving(moving: boolean, speedScale?: number): void;
  setSeated?(seated: boolean, seatHeight?: number): void; setWorking?(working: boolean): void;
  playOneShot(clip: ActorClipName, onDone?: () => void): void; setDead(dead: boolean): void; setLowLod?(low: boolean): void;
  update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void;
  rebuildEquipment?(cfg: BipedPresetConfig): void; dispose(): void;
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

type ClipTrack = Array<[number, 'base' | PartialPose]>;
const CLIP_SLASH: ClipTrack = [[0, 'base'],
  [0.28, deg({ chest: [0, -42, 0], spine: [8, -12, 0], rUA: [-62, -18, -74], rFA: [-58, 0, 0], rHand: [10, 0, 0], lUA: [-24, 0, 20], hipY: -0.05 })],
  [0.48, deg({ chest: [6, 38, 0], spine: [14, 14, 0], rUA: [-82, 52, -26], rFA: [-12, 0, 0], rHand: [60, 0, 0], lUA: [10, 0, 26], hipY: -0.09, hipZ: 0.10 })],
  [0.68, deg({ chest: [8, 48, 0], spine: [12, 14, 0], rUA: [-44, 78, 4], rFA: [-22, 0, 0], rHand: [64, 0, 0], hipY: -0.07, hipZ: 0.08 })], [1, 'base']];
const CLIP_DUAL_SLASH: ClipTrack = [[0, 'base'],
  [0.24, deg({ chest: [6, -38, 0], rUA: [-55, -18, -52], rFA: [-65, 0, 0], lUA: [-36, 10, 32], lFA: [-55, 0, 0], hipY: -0.10 })],
  [0.45, deg({ chest: [10, 42, 0], rUA: [-80, 48, -18], rFA: [-14, 0, 0], lUA: [-62, -22, 48], lFA: [-72, 0, 0], hipY: -0.12, hipZ: 0.12 })],
  [0.68, deg({ chest: [12, -32, 0], lUA: [-82, -46, 18], lFA: [-14, 0, 0], rUA: [-42, 30, -34], rFA: [-44, 0, 0], hipY: -0.10, hipZ: 0.10 })], [1, 'base']];
const CLIP_BOW_DRAW: ClipTrack = [[0, 'base'],
  [0.18, deg({ spine: [0, -14, 0], chest: [0, -28, 0], head: [0, 38, 0], lUA: [-88, 0, 26], lFA: [-4, 0, 0], lHand: [0, 0, 0], rUA: [-68, 22, -26], rFA: [-68, 0, 0] })],
  [0.54, deg({ spine: [0, -16, 0], chest: [0, -34, 0], head: [0, 44, 0], lUA: [-88, 0, 28], lFA: [-4, 0, 0], lHand: [0, 0, 0], rUA: [-64, 24, -64], rFA: [-112, 0, 0] })],
  [0.68, deg({ spine: [0, -16, 0], chest: [0, -34, 0], head: [0, 44, 0], lUA: [-88, 0, 28], lFA: [-4, 0, 0], lHand: [0, 0, 0], rUA: [-62, 26, -68], rFA: [-116, 0, 0] })],
  [0.80, deg({ spine: [0, -12, 0], chest: [0, -24, 0], head: [0, 32, 0], lUA: [-86, 0, 28], lFA: [-6, 0, 0], lHand: [0, 0, 0], rUA: [-34, 24, -46], rFA: [-64, 0, 0] })], [1, 'base']];
const CLIP_CROSSBOW_FIRE: ClipTrack = [[0, 'base'],
  [0.24, deg({ chest: [-2, -16, 0], head: [0, 15, 0], rUA: [-48, 26, 4], rFA: [-66, 0, 0], rHand: [12, 0, 0] })],
  [0.42, deg({ chest: [-7, -14, 0], head: [-4, 13, 0], rUA: [-56, 26, 3], rFA: [-70, 0, 0], rHand: [6, 0, 0], hipZ: -0.04 })],
  [0.74, deg({ chest: [2, -10, 0], rUA: [-42, 28, 4], rFA: [-64, 0, 0], rHand: [12, 0, 0] })], [1, 'base']];
const CLIP_CAST: ClipTrack = [[0, 'base'],
  [0.32, deg({ chest: [-10, -12, 0], rUA: [-124, -10, -24], rFA: [-24, 0, 0], rHand: [10, 0, 0], lUA: [-78, 12, 32], lFA: [-45, 0, 0], head: [-8, 0, 0] })],
  [0.58, deg({ chest: [12, 16, 0], spine: [8, 8, 0], rUA: [-92, 10, -10], rFA: [-8, 0, 0], rHand: [26, 0, 0], lUA: [-68, 8, 18], lFA: [-20, 0, 0], hipZ: 0.08 })], [1, 'base']];
const CLIP_USE: ClipTrack = [[0, 'base'], [0.28, deg({ lUA: [-62, 0, 14], lFA: [-118, -22, 0], head: [-8, 0, 0] })], [0.72, deg({ lUA: [-68, 0, 14], lFA: [-124, -22, 0], head: [-14, 0, 0] })], [1, 'base']];
const CLIP_THROW: ClipTrack = [[0, 'base'],
  [0.35, deg({ chest: [-10, -30, 0], rUA: [-155, 0, -22], rFA: [-78, 0, 0], lUA: [-44, 0, 22], lFA: [-30, 0, 0] })],
  [0.56, deg({ chest: [16, 26, 0], spine: [10, 10, 0], rUA: [-60, 0, -10], rFA: [-8, 0, 0], hipZ: 0.10 })], [1, 'base']];
const CLIP_TALK: ClipTrack = [[0, 'base'], [0.30, deg({ head: [-5, 10, 4], lUA: [-38, 12, 20], lFA: [-62, 0, 0], chest: [2, 6, 0] })], [0.65, deg({ head: [4, -8, -4], lUA: [-46, -6, 24], lFA: [-54, 0, 0], chest: [0, -6, 0] })], [1, 'base']];
const CLIP_HIT: ClipTrack = [[0, 'base'], [0.32, deg({ spine: [-18, 0, 0], chest: [-14, 10, 0], head: [-20, 0, 8], lUA: [-24, 0, 32], rUA: [-24, 0, -32], hipY: -0.05 })], [1, 'base']];
const CLIP_DEATH: ClipTrack = [[0, 'base'], [0.35, deg({ hips: [-28, 0, 0], spine: [12, 0, 0], lUA: [-40, 0, 50], rUA: [-40, 0, -50], hipY: -0.18 })],
  [1.0, deg({ hips: [-86, 0, 0], spine: [10, 0, 0], head: [14, 24, 0], lUA: [-36, 0, 66], rUA: [-54, 0, -58], lFA: [-18, 0, 0], rFA: [-24, 0, 0], lTh: [-16, 0, 8], rTh: [-8, 0, -8], lSh: [22, 0, 0], rSh: [10, 0, 0], hipY: -0.80, hipZ: -0.10 })]];

const FIST = { yk: -0.098, ua: 0.034, um: -0.008, uf: 0, rf: 0.025, curl: 0.1, fan: 0.3 };

function buildFistMorph(bodyPos: Float32Array, bodyNrm: Float32Array, bodySi: Uint8Array, bodySw: Uint8Array, rest: Record<string, [number, number, number]>) {
  const n = bodyPos.length / 3, side = new Int8Array(n), hs = { l: 0, r: 0 }, cnt = { l: 0, r: 0 };
  const sum = { l: [0, 0, 0], r: [0, 0, 0] };
  for (let v = 0; v < n; v++) {
    let wl = 0, wr = 0;
    for (let k = 0; k < 4; k++) {
      const bi = bodySi[v * 4 + k], w = bodySw[v * 4 + k] / 255;
      if (bi === BI.lHand) wl += w; else if (bi === BI.rHand) wr += w;
    }
    if (wl < 0.01 && wr < 0.01) continue;
    const s = wr >= wl ? 'r' : 'l';
    side[v] = s === 'l' ? 1 : -1; cnt[s]++;
    sum[s][0] += bodyPos[v * 3]; sum[s][1] += bodyPos[v * 3 + 1]; sum[s][2] += bodyPos[v * 3 + 2];
    hs[s] = Math.max(hs[s], rest[s + 'Hand'][1] - bodyPos[v * 3 + 1]);
  }
  hs.l = hs.l > 0 ? hs.l / 0.203 : 1; hs.r = hs.r > 0 ? hs.r / 0.203 : 1;
  const makeGrip = (s: 'l' | 'r', sg: number) => {
    if (cnt[s] > 0 && cnt[s] < 160) {
      const J = rest[s + 'Hand'];
      return new THREE.Vector3(sum[s][0] / cnt[s] - J[0], sum[s][1] / cnt[s] - J[1], sum[s][2] / cnt[s] - J[2]);
    }
    return new THREE.Vector3(sg * FIST.ua * hs[s], FIST.yk * hs[s], 0);
  };
  const grip = { l: makeGrip('l', -1), r: makeGrip('r', 1) };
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
    } else if (y < -0.028 && z > 0.018) {
      // Gentle anatomical thumb tuck toward palm so neither open hands nor fists have a stiff thumb
      const tk = smoothstep(0.018, 0.055, z) * smoothstep(-0.028, -0.068, y);
      u2 += 0.016 * tk; y2 -= 0.012 * tk; z2 -= 0.020 * tk;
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
      let wSum = 0;
      for (let k = 0; k < 4; k++) {
        si[(o + i) * 4 + k] = p.si[i * 4 + k];
        const wk = swByte ? p.sw[i * 4 + k] / 255 : p.sw[i * 4 + k];
        sw[(o + i) * 4 + k] = wk; wSum += wk;
      }
      if (wSum > 1e-6) { for (let k = 0; k < 4; k++) sw[(o + i) * 4 + k] /= wSum; } else sw[(o + i) * 4] = 1;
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
    const dv = remap[v]; if (dv < 0) continue;
    cPos.set(pos.subarray(v * 3, v * 3 + 3), dv * 3); cNrm.set(nrm.subarray(v * 3, v * 3 + 3), dv * 3);
    cUv.set(uv.subarray(v * 2, v * 2 + 2), dv * 2);
    cAo[dv] = ao[v]; cReg[dv] = reg[v]; cDet[dv] = det[v]; cCol[dv] = col[v];
    cNeck.set(neck.subarray(v * 4, v * 4 + 4), dv * 4); cSi.set(si.subarray(v * 4, v * 4 + 4), dv * 4);
    cSw.set(sw.subarray(v * 4, v * 4 + 4), dv * 4); cFist.set(fist.subarray(v * 4, v * 4 + 4), dv * 4);
    cFistN.set(fistN.subarray(v * 3, v * 3 + 3), dv * 3);
  }
  const g = new THREE.BufferGeometry();
  const attrs: Array<[string, Float32Array, number]> = [
    ['position', cPos, 3], ['normal', cNrm, 3], ['uv', cUv, 2], ['aAO', cAo, 1], ['aReg', cReg, 1], ['aDet', cDet, 1],
    ['aCol', cCol, 1], ['skinWeight', cSw, 4], ['aFist', cFist, 4], ['aFistN', cFistN, 3], ['aNeckP', cNeck, 4],
  ];
  for (const [k, a, sz] of attrs) g.setAttribute(k, new THREE.BufferAttribute(a, sz));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(cSi, 4));
  g.setIndex(new THREE.BufferAttribute(unq <= 65535 && idx instanceof Uint32Array ? new Uint16Array(idx) : idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.4);
  return g;
}

interface HeadBox { lo: [number, number, number]; hi: [number, number, number]; }

function headBox(pos: Float32Array, yMin: number): HeadBox {
  const lo: [number, number, number] = [9, 9, 9], hi: [number, number, number] = [-9, -9, -9];
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 1] <= yMin) continue;
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  }
  return { lo, hi };
}

function refitHeadPos(src: Float32Array, a: HeadBox, b: HeadBox): Float32Array {
  const out = new Float32Array(src.length);
  const c0 = [0, 1, 2].map((k) => (a.lo[k] + a.hi[k]) * 0.5), c1 = [0, 1, 2].map((k) => (b.lo[k] + b.hi[k]) * 0.5);
  const s = [0, 1, 2].map((k) => (b.hi[k] - b.lo[k]) / Math.max(1e-4, a.hi[k] - a.lo[k]));
  for (let i = 0; i < src.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = c1[k] + (src[i + k] - c0[k]) * s[k];
  return out;
}

function crownStats(pos: Float32Array, si: Uint8Array, restHead: [number, number, number]) {
  let minX = 9, maxX = -9, minZ = 9, maxZ = -9, top = -9;
  for (let v = 0; v < pos.length / 3; v++) {
    if (si[v * 4] !== BI.head || pos[v * 3 + 1] < restHead[1] + 0.05) continue;
    const x = pos[v * 3] - restHead[0], y = pos[v * 3 + 1] - restHead[1], z = pos[v * 3 + 2] - restHead[2];
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; if (y > top) top = y;
  }
  return { cx: (minX + maxX) * 0.5, cz: (minZ + maxZ) * 0.5, rx: Math.max(0.06, (maxX - minX) * 0.5), rz: Math.max(0.07, (maxZ - minZ) * 0.5), top: Math.max(0.18, top) };
}

const _vS = new THREE.Vector3(), _vE = new THREE.Vector3(), _vW = new THREE.Vector3(), _vD = new THREE.Vector3(), _vN = new THREE.Vector3();
const _vF = new THREE.Vector3(), _vT = new THREE.Vector3(), _vA = new THREE.Vector3(), _vP = new THREE.Vector3(), _vSc = new THREE.Vector3();
const _uX = new THREE.Vector3(), _uY = new THREE.Vector3(), _uZ = new THREE.Vector3(), _hX = new THREE.Vector3(), _hY = new THREE.Vector3(), _hZ = new THREE.Vector3();
const _mB = new THREE.Matrix4(), _qU = new THREE.Quaternion(), _qF = new THREE.Quaternion(), _qH = new THREE.Quaternion(), _qP = new THREE.Quaternion(), _qL = new THREE.Quaternion();
const _AX = new THREE.Vector3(1, 0, 0);

function solveArmIK(bm: Record<string, THREE.Bone>, T: THREE.Vector3, A: THREE.Vector3, pole: THREE.Vector3, grip: THREE.Vector3): void {
  const ua = bm.lUA, fa = bm.lFA, hd = bm.lHand;
  ua.getWorldPosition(_vS); fa.getWorldPosition(_vE); hd.getWorldPosition(_vW); ua.getWorldScale(_vSc);
  const a = _vS.distanceTo(_vE), b = _vE.distanceTo(_vW), sc = _vSc.x;
  _hZ.copy(A).normalize();
  const solveE = () => {
    _vD.copy(_vW).sub(_vS); let d = _vD.length(); _vD.divideScalar(d || 1); d = clamp(d, Math.abs(a - b) + 1e-4, a + b - 1e-4);
    const ca = (a * a + d * d - b * b) / (2 * a * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
    _vN.copy(pole).sub(_vS); _vN.addScaledVector(_vD, -_vN.dot(_vD));
    if (_vN.lengthSq() < 1e-10) _vN.set(0.3, -1, 0);
    _vN.normalize();
    _vE.copy(_vS).addScaledVector(_vD, a * ca).addScaledVector(_vN, a * sa); _vW.copy(_vS).addScaledVector(_vD, d);
  };
  const frames = () => {
    _uY.copy(_vE).sub(_vS).normalize().negate(); _vF.copy(_vW).sub(_vE).normalize();
    _uZ.copy(_vF).addScaledVector(_uY, -_vF.dot(_uY)); if (_uZ.lengthSq() < 1e-8) _uZ.copy(_vN); _uZ.normalize(); _uX.crossVectors(_uY, _uZ);
    _hX.copy(_uX).addScaledVector(_hZ, -_uX.dot(_hZ)); if (_hX.lengthSq() < 1e-8) _hX.copy(_uZ).cross(_hZ); _hX.normalize(); _hY.crossVectors(_hZ, _hX);
  };
  for (let it = 0; it < 3; it++) { solveE(); frames(); _vW.copy(T).addScaledVector(_hX, -grip.x * sc).addScaledVector(_hY, -grip.y * sc); }
  solveE(); frames();
  _qU.setFromRotationMatrix(_mB.makeBasis(_uX, _uY, _uZ));
  _qF.setFromAxisAngle(_AX, -Math.acos(clamp(-_uY.dot(_vF), -1, 1)));
  _qH.setFromRotationMatrix(_mB.makeBasis(_hX, _hY, _hZ));
  ua.parent!.getWorldQuaternion(_qP); ua.quaternion.copy(_qP).invert().multiply(_qU);
  fa.quaternion.copy(_qF); hd.quaternion.copy(_qU).multiply(_qF).invert().multiply(_qH);
  ua.updateMatrixWorld(true);
}

interface LegDims { hh: number; hj: number; hx: number; th: number; sh: number; an: number; }
const lookRigCache = new Map<string, { fist: ReturnType<typeof buildFistMorph>; legP: Array<[number, number, number]>; legR: [number, number, number, number] }>();
const hairPartCache = new Map<string, BuiltPart | null>();
const beardPartCache = new Map<string, BuiltPart | null>();
const hatPartCache = new Map<string, BuiltPart>();
const outfitPartCache = new Map<string, { parts: BuiltPart[]; hide: number[]; hoseTop: number; capeRest: Float32Array | null }>();
const bipedGeoCache = new Map<string, { geo: THREE.BufferGeometry; hoseTop: number; capeRest: Float32Array | null; armOutL: number; armOutR: number }>();
const bipedLodGeoCache = new Map<string, THREE.BufferGeometry>();
let sharedBipedLodMat: THREE.MeshLambertMaterial | null = null;
function buildCachedLowLodBipedGeo(cfg: BipedPresetConfig, rest: Record<string, [number, number, number]>): THREE.BufferGeometry {
  const key = `${getBipedGeoKey(cfg)}|${cfg.weaponId || ''}|${cfg.shield ? 1 : 0}`, hit = bipedLodGeoCache.get(key);
  if (hit) return hit;
  const fk = cfg.look.kind, foeCol: [number, number, number] | null = fk === 'skeleton' ? [0.84, 0.80, 0.72] : fk === 'goblin' ? [0.58, 0.60, 0.48] : fk === 'demon' ? [0.26, 0.16, 0.22] : null;
  const C = cfg.colors, cSkin = C.skin ?? foeCol ?? [0.85, 0.68, 0.55], cBody = C.body ?? cSkin, cOver = cfg.eq.over ? (C.trim ?? C.cloak2 ?? cBody) : cBody;
  const cArms = C.arms ?? cBody, cFore = C.fore ?? cArms, cLegs = C.legs ?? cBody, cLegs2 = C.legs2 ?? cLegs, cFeet = C.feet ?? C.leather ?? cLegs;
  const isHelm = Boolean(cfg.customHead?.includes('helm')), cCrown = isHelm ? (C.metal ?? [0.74, 0.78, 0.84]) : cfg.eq.head ? (C.hood ?? cBody) : (C.hair ?? cSkin);
  const cHead = (cfg.customHead === 'knight_helm' || cfg.customHead === 'sentinel_helm') ? cCrown : cSkin;
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
  let vOff = 0; const upY = new THREE.Vector3(0, 1, 0), vDir = new THREE.Vector3(), qTmp = new THREE.Quaternion();
  const addG = (g: THREE.BufferGeometry, bi: number, rgb: [number, number, number]) => {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pa = g.getAttribute('position'), na = g.getAttribute('normal'), ix = g.getIndex(), lr = srgbLin(rgb[0]), lg = srgbLin(rgb[1]), lb = srgbLin(rgb[2]);
    for (let i = 0; i < pa.count; i++) { pos.push(pa.getX(i), pa.getY(i), pa.getZ(i)); nrm.push(na.getX(i), na.getY(i), na.getZ(i)); col.push(lr, lg, lb); si.push(bi, 0, 0, 0); sw.push(1, 0, 0, 0); }
    for (let i = 0; i < (ix ? ix.count : pa.count); i++) idx.push((ix ? ix.getX(i) : i) + vOff);
    vOff += pa.count; g.dispose();
  };
  const addSeg = (a: [number, number, number], b: [number, number, number], r0: number, r1: number, bi: number, rgb: [number, number, number]) => {
    vDir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const len = vDir.length(); if (len < 0.02) return;
    const g = new THREE.CylinderGeometry(r0, r1, len, 5, 1, true);
    qTmp.setFromUnitVectors(upY, vDir.multiplyScalar(-1 / len)); g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(qTmp));
    g.translate((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5); addG(g, bi, rgb);
  };
  addG(new THREE.SphereGeometry(0.105, 6, 5).translate(0, rest.head[1] + 0.085, 0.01), BI.head, cHead);
  addG(new THREE.SphereGeometry(0.116, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.62).translate(0, rest.head[1] + 0.092, -0.005), BI.head, cCrown);
  addG(new THREE.CylinderGeometry(0.165, 0.142, 0.36, 7).scale(1.08, 1, 0.76).translate(0, (rest.chest[1] + rest.head[1]) * 0.5 - 0.02, 0), BI.chest, cOver);
  addG(new THREE.CylinderGeometry(0.142, 0.156, 0.25, 7).scale(1.04, 1, 0.78).translate(0, rest.hips[1] + 0.03, 0), BI.hips, cBody);
  if (cfg.eq.body?.t === 'robe') addG(new THREE.CylinderGeometry(0.15, 0.23, 0.54, 7, 1, true).scale(1.04, 1, 0.84).translate(0, 0.43, 0), BI.hips, cBody);
  if (cfg.eq.cloak) addG(new THREE.BoxGeometry(0.32, 0.80, 0.035).rotateX(0.11).translate(0, 1.02, -0.13), BI.chest, C.cloak ?? cBody);
  addSeg(rest.lUA, rest.lFA, 0.056, 0.046, BI.lUA, cArms); addSeg(rest.rUA, rest.rFA, 0.056, 0.046, BI.rUA, cArms);
  addSeg(rest.lFA, rest.lHand, 0.045, 0.036, BI.lFA, cFore); addSeg(rest.rFA, rest.rHand, 0.045, 0.036, BI.rFA, cFore);
  addSeg(rest.lTh, rest.lSh, 0.074, 0.058, BI.lTh, cLegs); addSeg(rest.rTh, rest.rSh, 0.074, 0.058, BI.rTh, cLegs);
  addSeg(rest.lSh, rest.lFoot, 0.056, 0.044, BI.lSh, cLegs2); addSeg(rest.rSh, rest.rFoot, 0.056, 0.044, BI.rSh, cLegs2);
  addG(new THREE.BoxGeometry(0.085, 0.08, 0.16).translate(rest.lFoot[0], 0.045, rest.lFoot[2] + 0.03), BI.lFoot, cFeet);
  addG(new THREE.BoxGeometry(0.085, 0.08, 0.16).translate(rest.rFoot[0], 0.045, rest.rFoot[2] + 0.03), BI.rFoot, cFeet);
  if (cfg.shield) addG(new THREE.BoxGeometry(0.038, 0.44, 0.30).translate(rest.lFA[0] + 0.07, rest.lFA[1] - 0.10, rest.lFA[2] + 0.05), BI.lFA, C.trim ?? C.cloak ?? [0.68, 0.15, 0.16]);
  if (cfg.weaponId) {
    const w = cfg.weaponId;
    if (w.includes('staff') || w.includes('halberd') || w.includes('spear') || w.includes('crook')) addG(new THREE.CylinderGeometry(0.022, 0.022, 1.48, 4).translate(rest.rHand[0], rest.rHand[1] + 0.14, rest.rHand[2] + 0.05), BI.rHand, [0.42, 0.27, 0.15]);
    else if (w.includes('bow')) addG(new THREE.BoxGeometry(0.03, 0.76, 0.07).translate(rest.lHand[0], rest.lHand[1], rest.lHand[2] + 0.05), BI.lHand, [0.45, 0.28, 0.14]);
    else addG(new THREE.BoxGeometry(0.028, 0.048, 0.62).translate(rest.rHand[0], rest.rHand[1] - 0.03, rest.rHand[2] + 0.28), BI.rHand, C.metal ?? [0.76, 0.80, 0.86]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.8); geo.userData.shared = true;
  bipedLodGeoCache.set(key, geo); return geo;
}

function computeLegCapsules(P: Float32Array, S: Uint8Array, R: Record<string, [number, number, number]>) {
  const legP: Array<[number, number, number]> = [], rad: [number[], number[], number[]] = [[], [], []];
  (['l', 'r'] as const).forEach((sd) => {
    const A = R[sd + 'Th'], K = R[sd + 'Sh'], An: [number, number, number] = [K[0], K[1] - (A[1] - K[1]) * 0.93, K[2]];
    legP.push(A, K, An);
    const bT = sd === 'l' ? BI.lTh : BI.rTh, bS = sd === 'l' ? BI.lSh : BI.rSh;
    for (let v = 0; v < P.length / 3; v++) {
      const b = S[v * 4]; if (b !== bT && b !== bS) continue;
      const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2], seg = b === bT ? [A, K] : [K, An];
      const dx = seg[1][0] - seg[0][0], dy = seg[1][1] - seg[0][1], dz = seg[1][2] - seg[0][2];
      const t = clamp(((px - seg[0][0]) * dx + (py - seg[0][1]) * dy + (pz - seg[0][2]) * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1);
      const r = Math.hypot(px - (seg[0][0] + dx * t), py - (seg[0][1] + dy * t), pz - (seg[0][2] + dz * t));
      if (b === bT) rad[t > 0.72 ? 1 : 0].push(r); else rad[t < 0.25 ? 1 : 2].push(r);
    }
  });
  const pct = (a: number[], fb: number) => { if (!a.length) return fb; a.sort((x, y) => x - y); return a[Math.floor(a.length * 0.94)]; };
  return { legP, legR: [pct(rad[0], 0.085) + 0.036, pct(rad[1], 0.068) + 0.034, pct(rad[2], 0.052) + 0.032, 0.025] as [number, number, number, number] };
}
const getLookKey = (l: CharacterLook) => `${l.kind || ''}|${l.sex || 'm'}|${l.build || 'average'}|${l.age || 'young'}`;
const getBipedGeoKey = (cfg: BipedPresetConfig) =>
  `${getLookKey(cfg.look)}|${cfg.eq.body?.t || ''}|${cfg.eq.legs?.t || ''}|${cfg.eq.feet?.t || ''}|${cfg.eq.head?.t || ''}|${cfg.eq.cloak?.t || ''}|${cfg.eq.over?.t || ''}|${cfg.look.hair || ''}|${cfg.look.beard || ''}|${cfg.customHead || ''}|${cfg.scabbard ? 1 : 0}|${cfg.quiver ? 1 : 0}`;

function computeRestMap(specBones: Array<[string, number, [number, number, number]]>): Record<string, [number, number, number]> {
  const rest: Record<string, [number, number, number]> = {};
  specBones.forEach(([n, par, p]) => { const pp = par >= 0 ? rest[specBones[par][0]] : [0, 0, 0]; rest[n] = [pp[0] + p[0], pp[1] + p[1], pp[2] + p[2]]; });
  return rest;
}

function getOrBuildRigMeta(body: ReturnType<typeof buildMorphedBody>, look: CharacterLook, rest: Record<string, [number, number, number]>) {
  const lk = getLookKey(look);
  let rigMeta = lookRigCache.get(lk);
  if (!rigMeta) {
    rigMeta = { fist: buildFistMorph(body.pos, body.nrm, body.si, body.sw, rest), ...computeLegCapsules(body.pos, body.si, rest) };
    lookRigCache.set(lk, rigMeta);
  }
  return rigMeta;
}

function computeArmClearance(bodyPos: Float32Array, bodySi: Uint8Array, rest: Record<string, [number, number, number]>, parts: BuiltPart[], cfg: BipedPresetConfig): [number, number] {
  if (cfg.look.kind) return [0.06, 0.06];
  const ARM = new Set<number>([BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lHand, BI.rHand, BI.head]), W = new Float32Array(120);
  parts.forEach((p, j) => {
    const P = p.pos, S = p.si, pad = j === 0 ? 0.014 : 0.018;
    for (let v = 0; v < p.n; v++) {
      if (ARM.has(S[v * 4]) || S[v * 4] >= NB || P[v * 3 + 2] < -0.14 || P[v * 3 + 1] < 0.92) continue;
      const ax = Math.abs(P[v * 3]); if (ax > 0.25) continue;
      const k = Math.floor(P[v * 3 + 1] / 0.02); if (k >= 0 && k < 120) W[k] = Math.max(W[k], ax + pad);
    }
  });
  const solveSide = (s: 1 | -1, extra: number) => {
    const sh = s > 0 ? rest.lUA : rest.rUA, bF = s > 0 ? BI.lFA : BI.rFA, bH = s > 0 ? BI.lHand : BI.rHand, vs: number[] = [];
    for (let v = 0; v < bodyPos.length / 3; v++) if ((bodySi[v * 4] === bF || bodySi[v * 4] === bH) && bodyPos[v * 3] * s > 0) vs.push(v);
    for (let th = 0.02; th < 0.20; th += 0.01) {
      const c = Math.cos(th), sn = Math.sin(th); let ok = true;
      for (const v of vs) {
        const dx = (bodyPos[v * 3] - sh[0]) * s, dy = bodyPos[v * 3 + 1] - sh[1];
        const x = sh[0] * s + dx * c - dy * sn, y = sh[1] + dx * sn + dy * c, k = Math.floor(y / 0.02);
        if (k >= 0 && k < 120 && x < W[k] + (y > 0.72 && y < 1.04 ? extra : 0)) { ok = false; break; }
      }
      if (ok) return clamp(th - 0.01, 0.015, 0.065);
    }
    return 0.065;
  };
  return [solveSide(1, cfg.scabbard ? 0.016 : 0), solveSide(-1, cfg.quiver ? 0.024 : 0)];
}

function buildCachedBipedGeometry(bundle: CharAssetBundle, cfg: BipedPresetConfig, preRest?: Record<string, [number, number, number]>, preBody?: ReturnType<typeof buildMorphedBody>, preFist?: ReturnType<typeof buildFistMorph>, capeBase?: number) {
  const geoKey = getBipedGeoKey(cfg), geoHit = bipedGeoCache.get(geoKey);
  if (geoHit) return geoHit;
  const spec = preRest ? null : buildRigSpec(bundle, cfg.look);
  const rest = preRest ?? computeRestMap(spec!.bones);
  const body = preBody ?? buildMorphedBody(bundle, cfg.look);
  const fistData = preFist ?? getOrBuildRigMeta(body, cfg.look, rest).fist;
  const cBase = capeBase ?? spec!.bones.length;
  const lk = getLookKey(cfg.look), eqKey = `${lk}|${cfg.eq.body?.t || ''}|${cfg.eq.legs?.t || ''}|${cfg.eq.feet?.t || ''}|${cfg.eq.head?.t || ''}|${cfg.eq.cloak?.t || ''}|${cfg.eq.over?.t || ''}`;
  const parts: BuiltPart[] = [{ n: body.n, pos: body.pos, nrm: body.nrm, uv: body.uv, ao: body.ao, reg: null, det: null, si: body.si, sw: body.sw, index: body.index, fist: fistData.fist, fistN: fistData.fistN, neckP: body.neckP }];
  const isFoe = Boolean(cfg.look.kind && bundle.foeMeshes[cfg.look.kind]);
  const bm = !isFoe ? (cfg.look.sex === 'f' ? femaleHeightMap(bundle) : maleHeightMap()) : null;
  const mHead = bm ? headBox(bundle.humanMeshes.body.pos, 1.66) : null;
  const fHead = bm && mHead ? (bm.isMale ? { lo: [mHead.lo[0], mHead.lo[1] + bm.toF(1.75) - 1.75, mHead.lo[2]] as [number, number, number], hi: [mHead.hi[0], mHead.hi[1] + bm.toF(1.75) - 1.75, mHead.hi[2]] as [number, number, number] } : headBox(body.pos, bm.toF(1.66))) : null;
  const canonicalBody = bm ? { ...body, pos: body.canonPos || mapY(body.pos, bm.toM) } : body;
  const mapPart = (p: BuiltPart): BuiltPart => (bm ? { ...p, pos: bm.mapPart ? bm.mapPart(p.pos, p.si, p.sw) : mapY(p.pos, bm.toF) } : p);
  const addRigidHat = (meshName: string, reg: number, det: number) => {
    const hk = `${lk}|${meshName}`, hit = hatPartCache.get(hk);
    if (hit) { parts.push(hit); return; }
    const m = bundle.humanMeshes[meshName]; if (!m) return;
    const pos = bm && mHead && fHead ? refitHeadPos(m.pos, mHead, fHead) : new Float32Array(m.pos), nrm = smoothNormals(pos, m.index, m.src);
    const si = new Uint8Array(m.count * 4), sw = new Uint8Array(m.count * 4), uv = new Float32Array(m.count * 2);
    for (let i = 0; i < m.count; i++) { si[i * 4] = BI.head; sw[i * 4] = 255; uv[i * 2] = Math.atan2(pos[i * 3], pos[i * 3 + 2]) * 0.11; uv[i * 2 + 1] = pos[i * 3 + 1]; }
    const builtHat: BuiltPart = { n: m.count, pos, nrm, uv, ao: m.ao, reg: new Float32Array(m.count).fill(reg), det: new Float32Array(m.count).fill(det), si, sw, index: m.index };
    hatPartCache.set(hk, builtHat); parts.push(builtHat);
  };
  if (!isFoe) {
    const headHat = cfg.eq.head?.t, closedHelm = cfg.customHead === 'knight_helm' || cfg.customHead === 'sentinel_helm' || cfg.customHead === 'stag_skull_boss' || cfg.customHead === 'warlock_mask';
    const hideHair = closedHelm || cfg.customHead === 'barbute_helm' || cfg.customHead === 'kettle_helm' || headHat === 'wimple';
    if (!hideHair && cfg.look.hair && cfg.look.hair !== 'bald') {
      const hk = `${lk}|${cfg.look.hair}|${headHat || ''}`; let hp = hairPartCache.get(hk);
      if (hp === undefined) { const raw = buildProceduralHair(cfg.look.hair, canonicalBody, cfg.eq); hp = raw ? mapPart(raw) : null; hairPartCache.set(hk, hp); }
      if (hp) parts.push(hp);
    }
    if (!closedHelm && cfg.customHead !== 'barbute_helm' && cfg.look.sex !== 'f' && cfg.look.beard && cfg.look.beard !== 'none') {
      const bk = `${lk}|${cfg.look.beard}`; let bp = beardPartCache.get(bk);
      if (bp === undefined) { const raw = buildProceduralBeard(cfg.look.beard, canonicalBody); bp = raw ? mapPart(raw) : null; beardPartCache.set(bk, bp); }
      if (bp) parts.push(bp);
    }
    if (headHat && headHat !== 'hood' && headHat !== 'wimple' && HAT_PART[headHat]) addRigidHat('hat_' + HAT_PART[headHat][0], REG.hood, HAT_PART[headHat][1]);
  }
  let outHit = outfitPartCache.get(eqKey);
  if (!outHit) {
    const built = buildOutfitPieces(canonicalBody, Math.abs(rest.lUA[0]), Math.abs(rest.lTh[0]), cfg.look, cfg.eq, cBase);
    outHit = { parts: built.parts.map(mapPart), hide: Array.from(built.hide), hoseTop: built.hoseTop === null ? 99 : bm ? bm.toF(built.hoseTop) : built.hoseTop, capeRest: built.cape ? (bm ? mapY(built.cape.rest, bm.toF) : built.cape.rest) : null };
    outfitPartCache.set(eqKey, outHit);
  }
  for (const p of outHit.parts) parts.push(p);
  const hide = new Set<number>(outHit.hide);
  if (!isFoe) {
    const cPos = canonicalBody.pos, cSi = canonicalBody.si, I = parts[0].index, headHat = cfg.eq.head?.t;
    const isClosed = cfg.customHead === 'knight_helm' || cfg.customHead === 'sentinel_helm' || cfg.customHead === 'stag_skull_boss' || cfg.customHead === 'warlock_mask';
    const isOpenCrown = cfg.customHead === 'kettle_helm' || cfg.customHead === 'barbute_helm' || cfg.customHead === 'inquisitor_hat' || headHat === 'beret' || headHat === 'straw' || headHat === 'merchant' || headHat === 'peasant' || headHat === 'pillbox';
    if (isClosed || isOpenCrown) {
      const yMin = isClosed ? 1.675 : 1.792, inCap = (v: number) => cSi[v * 4] === BI.head && cPos[v * 3 + 1] > yMin;
      for (let t = 0; t < I.length / 3; t++) if (inCap(I[t * 3]) && inCap(I[t * 3 + 1]) && inCap(I[t * 3 + 2])) hide.add(t);
    }
  }
  if (hide.size > 0) {
    const I = parts[0].index, keep = new Uint16Array(I.length); let kn = 0;
    for (let t = 0; t < I.length / 3; t++) if (!hide.has(t)) { keep[kn++] = I[t * 3]; keep[kn++] = I[t * 3 + 1]; keep[kn++] = I[t * 3 + 2]; }
    parts[0] = { ...parts[0], index: keep.subarray(0, kn) };
  }
  const [armOutL, armOutR] = computeArmClearance(body.pos, body.si, rest, parts, cfg);
  const geo = mergeSkinnedParts(parts, rest.lFoot[1]); geo.userData.shared = true;
  const entry = { geo, hoseTop: outHit.hoseTop, capeRest: outHit.capeRest, armOutL, armOutR };
  bipedGeoCache.set(geoKey, entry);
  return entry;
}

export const hasCachedBipedGeo = (cfg: BipedPresetConfig): boolean => bipedGeoCache.has(getBipedGeoKey(cfg));
export const prewarmBipedGeo = (bundle: CharAssetBundle, cfg: BipedPresetConfig): void => { buildCachedBipedGeometry(bundle, cfg); };

function solveLeg2Bone(P: Float32Array, side: 'l' | 'r', dz: number, dy: number, L: LegDims): void {
  const { th, sh } = L, Dd = Math.min(Math.hypot(dz, dy), th + sh - 0.002);
  const kneeInt = Math.acos(clamp((th * th + sh * sh - Dd * Dd) / (2 * th * sh), -1, 1));
  const a = Math.atan2(dz, -dy), b = Math.acos(clamp((th * th + Dd * Dd - sh * sh) / (2 * th * Dd), -1, 1));
  P[IX[side + 'Th']] = -(a + b); P[IX[side + 'Sh']] = Math.PI - kneeInt;
}

export class BipedActor implements CharacterActorHandle {
  public readonly root = new THREE.Group();
  private readonly bundle: CharAssetBundle; private cfg: BipedPresetConfig;
  private readonly mat: CharSkinnedMaterial; private readonly depthMat: THREE.MeshDepthMaterial;
  private readonly mesh: THREE.SkinnedMesh; private hiGeo: THREE.BufferGeometry; private loGeo: THREE.BufferGeometry; private readonly bones: THREE.Bone[];
  private lowLod = false;
  private readonly boneMap: Record<string, THREE.Bone> = {}; private readonly rest: Record<string, [number, number, number]> = {};
  private readonly capeBase: number; private readonly hipH: number; private readonly scale: number;
  private readonly leg: LegDims; private readonly bodyPos: Float32Array; private readonly bodySi: Uint8Array;
  private readonly grip: { l: THREE.Vector3; r: THREE.Vector3 }; private readonly seed = Math.random() * 40;
  private armOutL = 0; private armOutR = 0; private baseFistL = 0; private baseFistR = 0;
  private capeSim: CapeSim | null = null; private weapon: BuiltWeapon | null = null;
  private bow: BowController | null = null; private pendulum: PendulumController | null = null;
  private attachedNodes: THREE.Object3D[] = []; private _pendingCapeRest: Float32Array | null = null;
  private readonly basePose = new Float32Array(PL); private readonly outPose = new Float32Array(PL);
  private inCombat = false; private moving = false; private moveBlend = 0; private runBlend = 0;
  private seated = false; private sitBlend = 0; private sitSeatH = 0.45; private working = false; private workBlend = 0;
  private phase = Math.random() * Math.PI * 2; private prevWorldX = NaN; private prevWorldZ = NaN;
  private smoothSpeed = 0; private moveSpeedHint = 3.8; private dead = false; private deathT = 0;
  private oneShotClip: ActorClipName | null = null; private oneShotAge = 0; private oneShotDur = 0.7; private oneShotOnDone?: () => void;
  constructor(bundle: CharAssetBundle, cfg: BipedPresetConfig) {
    this.bundle = bundle; this.cfg = cfg; this.scale = cfg.scale ?? 1.0;
    const spec = buildRigSpec(bundle, cfg.look);
    this.hipH = spec.bones[BI.hips][2][1];
    const body = buildMorphedBody(bundle, cfg.look);
    this.bodyPos = body.pos; this.bodySi = body.si;
    const bodyTex = (cfg.look.kind ? bundle.foeTex[cfg.look.kind] : null) || (cfg.look.age === 'old' ? bundle.bodyOldTex : bundle.bodyTex);
    this.mat = createCharMaterial(bundle, bodyTex);
    this.depthMat = createCharDepthMaterial(this.mat.charUniforms);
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
    const rigMeta = getOrBuildRigMeta(body, cfg.look, this.rest);
    this.grip = rigMeta.fist.grip;
    const U = this.mat.charUniforms.uLegP.value;
    for (let i = 0; i < 6; i++) U[i].set(...rigMeta.legP[i]);
    this.mat.charUniforms.uLegR.value.set(...rigMeta.legR);
    const kneeY = this.rest.lSh[1], hipJY = this.rest.lTh[1], anY = this.rest.lFoot[1];
    this.leg = { hh: this.hipH, hj: hipJY - this.hipH, hx: Math.abs(this.rest.lTh[0]), th: Math.max(0.2, hipJY - kneeY), sh: Math.max(0.2, kneeY - anY), an: Math.max(0.05, anY) };
    this.hiGeo = this.assembleGeometry(body, rigMeta.fist, cfg); this.hiGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.8);
    this.loGeo = buildCachedLowLodBipedGeo(cfg, this.rest);
    this.mesh = new THREE.SkinnedMesh(this.hiGeo, this.mat);
    this.mesh.customDepthMaterial = this.depthMat; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = true;
    this.mesh.add(bones[0]); for (let k = this.capeBase; k < bones.length; k++) this.mesh.add(bones[k]);
    this.mesh.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(bones));
    this.root.add(this.mesh); this.root.scale.setScalar(this.scale); this.setupAttachments(cfg); this.evaluatePose(0.016, 0, this.root);
  }
  private capeContext() { return { mesh: this.mesh, bones: this.bones, capeBase: this.capeBase, rest: this.rest, bodyPos: this.bodyPos, bodySi: this.bodySi, scale: this.scale }; }
  private fitCustomHead(node: THREE.Object3D): void {
    const refBody = this.bundle.humanMeshes.body;
    if (!refBody?.si) return;
    const ref = crownStats(refBody.pos, refBody.si, [0, 1.60, 0]), cur = crownStats(this.bodyPos, this.bodySi, this.rest.head);
    const sx = clamp(cur.rx / ref.rx, 0.88, 1.18), sy = clamp(cur.top / ref.top, 0.92, 1.18), sz = clamp(cur.rz / ref.rz, 0.88, 1.18);
    node.scale.set(sx, sy, sz); node.position.set(cur.cx - ref.cx * sx, cur.top - ref.top * sy, cur.cz - ref.cz * sz);
  }
  private assembleGeometry(body: ReturnType<typeof buildMorphedBody>, fistData: ReturnType<typeof buildFistMorph>, cfg: BipedPresetConfig): THREE.BufferGeometry {
    const hit = buildCachedBipedGeometry(this.bundle, cfg, this.rest, body, fistData, this.capeBase);
    this.armOutL = hit.armOutL; this.armOutR = hit.armOutR; this.mat.charUniforms.uHoseTop.value = hit.hoseTop;
    this._pendingCapeRest = hit.capeRest; if (!hit.capeRest) this.capeSim = null;
    return hit.geo;
  }
  private setupAttachments(cfg: BipedPresetConfig): void {
    for (const n of this.attachedNodes) { n.parent?.remove(n); disposeUnshared(n); }
    this.attachedNodes = []; this.weapon = null; this.bow = null; this.pendulum = null;
    this.capeSim = this._pendingCapeRest ? new CapeSim(this.capeContext(), this._pendingCapeRest) : null;
    let fistL = 0, fistR = 0;
    const attach = (bone: string, node: THREE.Object3D) => { this.boneMap[bone].add(node); this.attachedNodes.push(node); };
    const bt = cfg.eq.body?.t;
    const hipR = 0.184 + (bt === 'heavyplate' ? 0.032 : bt === 'lightplate' || bt === 'robe' ? 0.024 : bt === 'brigandine' || bt === 'gambeson' ? 0.018 : 0.008);
    const skirtExtra = bt === 'heavyplate' || bt === 'lightplate' ? 0.026 : bt === 'gambeson' ? 0.018 : bt === 'jerkin' ? 0.010 : 0.004;
    if (cfg.weaponId) {
      const w = buildWeaponById(cfg.weaponId, cfg.temperLevel ?? 0);
      if (w.carry === 'upright') {
        w.mesh.updateMatrixWorld(true); let minZ = 0; const vTmp = new THREE.Vector3();
        w.mesh.traverse((o) => {
          const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
          const pa = m.geometry.getAttribute('position');
          for (let i = 0; i < pa.count; i++) { vTmp.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); if (vTmp.z < minZ) minZ = vTmp.z; }
        });
        if (minZ < -0.2) w.buttDist = -minZ;
      }
      this.weapon = w; this.bow = w.bow ?? null; this.pendulum = w.pendulum ?? null;
      if (w.hand === 'chest') { attach('chest', w.mesh); fistL = 0.82; fistR = 0.42; }
      else { const side = w.hand === 'lHand' ? 'l' : 'r'; w.mesh.position.copy(this.grip[side]); attach(w.hand, w.mesh); if (side === 'l') fistL = 1; else fistR = w.carry === 'tome' ? 0.50 : 1; }
      if (w.offhandMesh) { w.offhandMesh.position.copy(this.grip.l); attach('lHand', w.offhandMesh); fistL = 1; }
    }
    const noCast = (o: THREE.Object3D) => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.castShadow = false; }); return o; };
    if (cfg.shield && (!this.weapon || !this.weapon.hidesShield)) { attach('lHand', buildKnightShield(cfg.shieldVariant ?? 'foix', this.grip.l)); fistL = 1; }
    if (cfg.scabbard) attach('hips', noCast(buildHipScabbard(cfg.weaponId, hipR)));
    if (cfg.quiver) attach('rTh', noCast(buildThighQuiver(skirtExtra)));
    if (cfg.customHead) { const hNode = buildCustomHeadgear(cfg.customHead); this.fitCustomHead(hNode); attach('head', hNode); }
    if (cfg.relicId) attach('hips', noCast(buildRelicMesh(cfg.relicId, hipR)));
    if (cfg.beltAccessory) attach('hips', noCast(buildBeltAccessory(cfg.beltAccessory, hipR)));
    if (cfg.chestAttachment === 'hollow_shepherd') attach('chest', buildHollowShepherdMantle());
    const openCurl = cfg.creatureStance === 'feral' ? 0.62 : cfg.creatureStance === 'gargoyle' ? 0.55 : 0.24;
    this.baseFistL = fistL || openCurl; this.baseFistR = fistR || openCurl;
    this.mat.charUniforms.uFist.value.set(this.baseFistL, this.baseFistR);
  }
  public rebuildEquipment(cfg: BipedPresetConfig): void {
    this.cfg = cfg; paintCharMaterial(this.mat, cfg.colors, cfg.look);
    const body = buildMorphedBody(this.bundle, cfg.look), lk = getLookKey(cfg.look);
    const fist = lookRigCache.get(lk)?.fist ?? buildFistMorph(body.pos, body.nrm, body.si, body.sw, this.rest);
    const newGeo = this.assembleGeometry(body, fist, cfg);
    if (!this.hiGeo.userData?.shared) this.hiGeo.dispose();
    newGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.8);
    this.hiGeo = newGeo; this.loGeo = buildCachedLowLodBipedGeo(cfg, this.rest);
    this.mesh.geometry = this.lowLod ? this.loGeo : this.hiGeo; this.setupAttachments(cfg);
    if (this.lowLod) for (const n of this.attachedNodes) n.visible = false;
    this.evaluatePose(0.016, performance.now() * 0.001, this.root);
  }
  public setLowLod(low: boolean): void {
    if (this.lowLod === low) return;
    this.lowLod = low; this.mesh.geometry = low ? this.loGeo : this.hiGeo;
    this.mesh.material = low ? (sharedBipedLodMat ??= new THREE.MeshLambertMaterial({ vertexColors: true })) : this.mat;
    this.mesh.customDepthMaterial = low ? undefined : this.depthMat;
    for (const n of this.attachedNodes) n.visible = !low;
  }
  public setCombatMode(inCombat: boolean): void { this.inCombat = inCombat; this.moving = false; this.smoothSpeed = 0; this.moveBlend = 0; this.runBlend = 0; this.prevWorldX = NaN; this.prevWorldZ = NaN; }
  public setMoving(moving: boolean, speedScale = 1): void { this.moving = moving; if (moving) this.moveSpeedHint = clamp(3.8 * speedScale, 0.5, 6.5); }
  public setSeated(seated: boolean, seatHeight = 0.45): void { this.seated = seated; if (seated) { this.sitSeatH = seatHeight; this.moving = false; } }
  public setWorking(working: boolean): void { this.working = working; }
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
    const isHero = !!this.cfg.isHero;
    const walkStepFor = (spd: number) => {
      const wStep = clamp(0.36 + 0.135 * (spd / this.scale), 0.36, 0.58);
      return this.runBlend > 0.05 ? lerp(wStep, (strideLen(spd) * 0.72) / this.scale, this.runBlend) : wStep;
    };
    let instSpeed = 0, movedDs = 0;
    if (!Number.isNaN(this.prevWorldX) && dt > 1e-4 && dt < 0.25) {
      const ds = Math.hypot(wx - this.prevWorldX, wz - this.prevWorldZ);
      if (ds < Math.max(0.45, dt * 16.0)) {
        movedDs = ds;
        instSpeed = ds / dt;
        if (!isHero && ds > 0.0003) {
          const dStep = walkStepFor(Math.min(5.5, instSpeed)) * this.scale;
          this.phase = (this.phase + (Math.PI * ds) / dStep) % (Math.PI * 2);
        }
      } else { this.smoothSpeed = 0; this.moveBlend = 0; this.runBlend = 0; }
    }
    this.prevWorldX = wx; this.prevWorldZ = wz;
    if (isHero) {
      const hintSpd = this.moveSpeedHint;
      const targetSpeed = this.moving ? Math.max(instSpeed, hintSpd) : 0;
      this.smoothSpeed = damp(this.smoothSpeed, targetSpeed, 14, dt);
      const stepDs = this.moving ? Math.max(movedDs, hintSpd * dt * 0.98) : movedDs > 0.0005 ? movedDs : 0;
      if (stepDs > 0) {
        const strideSpd = clamp(this.smoothSpeed > 0.6 ? this.smoothSpeed : Math.max(targetSpeed, instSpeed), 0.6, 5.5);
        this.phase = (this.phase + (Math.PI * stepDs) / strideLen(strideSpd)) % (Math.PI * 2);
      }
      const spNorm = clamp(this.smoothSpeed / 4.2, 0, 1.35);
      this.moveBlend = damp(this.moveBlend, spNorm > 0.06 ? clamp(spNorm * 2.2, 0, 1) : 0, 14, dt);
      this.runBlend = damp(this.runBlend, smoothstep(0.55, 1.05, spNorm) * this.moveBlend, 8, dt);
    } else {
      const fallbackSpd = this.smoothSpeed > 0.2 ? this.smoothSpeed : this.moveSpeedHint;
      const targetSpeed = instSpeed > 0.03 ? instSpeed : this.moving ? fallbackSpd : 0;
      if (instSpeed <= 0.03 && this.moving) this.phase = (this.phase + (Math.PI * fallbackSpd * dt) / (walkStepFor(fallbackSpd) * this.scale)) % (Math.PI * 2);
      this.smoothSpeed = damp(this.smoothSpeed, targetSpeed, 16, dt);
      const wantMove = this.moving || instSpeed > 0.05 ? smoothstep(0.05, 0.48, Math.max(this.smoothSpeed, instSpeed)) : smoothstep(0.08, 0.55, this.smoothSpeed);
      this.moveBlend = damp(this.moveBlend, wantMove, 16, dt);
      this.runBlend = damp(this.runBlend, smoothstep(0.58, 1.05, clamp(this.smoothSpeed / 4.2, 0, 1.35)) * this.moveBlend, 8, dt);
    }
    const move = this.moveBlend, runK = this.runBlend, walkK = move * (1 - runK), idle = 1 - move;
    const L = strideLen(this.smoothSpeed);
    const stepLen = isHero ? L : walkStepFor(Math.max(this.smoothSpeed, instSpeed));
    const aw = isHero ? clamp(L / 0.85, 0.35, 1.25) : clamp(stepLen / 0.50, 0.45, 1.22);
    const ar = isHero ? clamp(L / 1.48, 0.55, 1.18) : clamp(L / 1.48, 0.55, 1.18);
    const uL = (this.phase - Math.PI / 2) / (2 * Math.PI), uR = uL + 0.5, c2 = Math.cos(2 * Math.PI * uL), s2 = Math.sin(2 * Math.PI * uL);
    const yawPelv = c2 * ((isHero ? 0.095 : 0.12) * walkK + 0.075 * runK) * Math.min(1, aw), rollPelv = s2 * (0.052 * walkK + 0.036 * runK);
    const carry = this.weapon?.carry, combatW = this.inCombat ? 1 : 0, sPh = Math.sin(this.phase), cs = this.cfg.creatureStance;
    const isGuard = this.cfg.ambientWork === 'guard', stSide = this.cfg.shield || carry ? (carry === 'bow' ? -1 : 1) : ((Math.floor(this.seed * 7) & 1) ? 1 : -1);
    const wShift = stSide * (0.76 + 0.24 * (Math.sin(timeSec * 0.52 + this.seed * 1.7) * 0.65 + Math.sin(timeSec * 0.23 + this.seed) * 0.35));
    const breath = Math.sin(timeSec * 1.75 + this.seed * 2.1), ic = idle * (1 - combatW), iroll = wShift * 0.068 * ic;
    setP(P, 'hips', -0.015 * ic, yawPelv - stSide * 0.11 * ic, rollPelv + iroll);
    const lean = 0.025 + (isHero ? 0.065 : 0.045) * walkK + 0.18 * runK;
    setP(P, 'spine', lean + Math.cos(4 * Math.PI * uL) * 0.015 * move + breath * 0.01 * idle, -yawPelv * 0.6 + stSide * 0.055 * ic, -rollPelv * 0.6 - wShift * 0.048 * ic);
    setP(P, 'chest', breath * 0.026 * idle + 0.02 * runK - (isGuard ? 0.04 * ic : 0), -yawPelv * (isHero ? 0.85 : 1.0) + stSide * 0.075 * ic, -rollPelv * 0.35 - wShift * 0.055 * ic);
    const lookIdle = (isHero ? idle : idle + 0.30 * walkK) * (Math.sin(timeSec * 0.36 + this.seed * 3.1) * 0.18 + Math.sin(timeSec * 0.92 + this.seed) * 0.05);
    setP(P, 'head', -lean * 0.4 + breath * 0.012 * idle, yawPelv * 0.5 - stSide * 0.02 * ic + lookIdle, rollPelv * 0.35 + wShift * 0.030 * ic);
    const addL = -(0.048 * walkK + 0.068 * runK); P[HZ] = 0.035 * runK;
    if (isHero) {
      const hL = (loopCR(GAIT_WALK_HIP, uL) * walkK * aw + loopCR(GAIT_RUN_HIP, uL) * runK * ar) * D;
      const kL = (loopCR(GAIT_WALK_KNEE, uL) * walkK * Math.min(1, aw * 1.1) + loopCR(GAIT_RUN_KNEE, uL) * runK) * D;
      const hR = (loopCR(GAIT_WALK_HIP, uR) * walkK * aw + loopCR(GAIT_RUN_HIP, uR) * runK * ar) * D;
      const kR = (loopCR(GAIT_WALK_KNEE, uR) * walkK * Math.min(1, aw * 1.1) + loopCR(GAIT_RUN_KNEE, uR) * runK) * D;
      const bob = -(0.5 + 0.5 * Math.cos(4 * Math.PI * uL)) * 0.028 * walkK * aw - (0.5 + 0.5 * Math.cos(4 * Math.PI * (uL - 0.12))) * 0.055 * runK;
      setP(P, 'lTh', -hL, 0, addL - rollPelv); setP(P, 'rTh', -hR, 0, -addL - rollPelv);
      setP(P, 'lSh', kL, 0, 0); setP(P, 'rSh', kR, 0, 0);
      P[HY] = bob - 0.018 * runK;
    } else {
      const uHalf = uL - Math.floor(uL * 2) * 0.5, dzArc = stepLen * (0.5 - 2 * uHalf);
      const rArc = (this.leg.th + this.leg.sh) * 0.994, standDy = this.leg.hh + this.leg.hj - this.leg.an;
      const loadDip = 0.006 * Math.sin(Math.PI * smoothstep(0.0, 0.28, uHalf));
      const arcY = Math.sqrt(Math.max(0.12, rArc * rArc - dzArc * dzArc)) - standDy - loadDip;
      P[HY] = arcY * move;
      for (const [uRaw, side, sg] of [[uL, 'l', 1], [uR, 'r', -1]] as const) {
        const u = uRaw - Math.floor(uRaw);
        let dz: number, liftY: number, footExtra: number;
        if (u <= 0.5) {
          const push = smoothstep(0.41, 0.50, u), strike = 1 - smoothstep(0.0, 0.14, u);
          dz = stepLen * (0.5 - 2 * u) + sg * this.leg.hx * yawPelv;
          liftY = push * 0.022; footExtra = -0.26 * strike + 0.34 * push;
        } else {
          const s = (u - 0.5) * 2, s2h = s * s, s3h = s2h * s;
          const h00 = 2 * s3h - 3 * s2h + 1, h10 = s3h - 2 * s2h + s, h01 = -2 * s3h + 3 * s2h, h11 = s3h - s2h;
          dz = stepLen * (-0.5 * h00 - 1.0 * h10 + 0.5 * h01 - 1.0 * h11) + sg * this.leg.hx * yawPelv;
          liftY = 0.022 * (1 - smoothstep(0.0, 0.32, s)) + 0.076 * Math.sin(Math.PI * Math.pow(s, 0.74)) * (1 - 0.35 * smoothstep(0.55, 0.95, s));
          footExtra = 0.34 * (1 - smoothstep(0.0, 0.34, s)) - 0.26 * smoothstep(0.52, 1.0, s);
        }
        solveLeg2Bone(P, side, dz * move - P[HZ], this.leg.an + liftY * move - (this.leg.hh + P[HY] + this.leg.hj + sg * this.leg.hx * rollPelv), this.leg);
        P[IX[side + 'Th'] + 2] = sg * addL - rollPelv; P[IX[side + 'Foot']] = -(P[IX.hips] + P[IX[side + 'Th']] + P[IX[side + 'Sh']]) + footExtra * move;
      }
      if (runK > 0.001) {
        const hL = loopCR(GAIT_RUN_HIP, uL) * ar * D, kL = loopCR(GAIT_RUN_KNEE, uL) * D;
        const hR = loopCR(GAIT_RUN_HIP, uR) * ar * D, kR = loopCR(GAIT_RUN_KNEE, uR) * D;
        const runBob = -(0.5 + 0.5 * Math.cos(4 * Math.PI * (uL - 0.12))) * 0.055 - 0.018;
        P[IX.lTh] = lerp(P[IX.lTh], -hL, runK); P[IX.lSh] = lerp(P[IX.lSh], kL, runK);
        P[IX.rTh] = lerp(P[IX.rTh], -hR, runK); P[IX.rSh] = lerp(P[IX.rSh], kR, runK);
        P[IX.lFoot] = lerp(P[IX.lFoot], 0, runK); P[IX.rFoot] = lerp(P[IX.rFoot], 0, runK);
        P[HY] = lerp(P[HY], runBob, runK);
      }
    }
    if ((combatW > 0 || cs === 'feral' || cs === 'gargoyle') && idle > 0.05) {
      const prevLTh = P[IX.lTh], prevLSh = P[IX.lSh], prevRTh = P[IX.rTh], prevRSh = P[IX.rSh];
      P[HY] = lerp(P[HY], cs === 'feral' ? -0.09 : cs === 'gargoyle' ? -0.10 : this.cfg.isRogue ? -0.14 : -0.055, idle);
      if (this.cfg.isRogue) P[IX.spine] += 0.24 * idle; else if (cs === 'feral') { P[IX.spine] += 0.30 * idle; P[IX.chest + 1] += stSide * 0.14 * idle; } else if (cs === 'gargoyle') P[IX.spine] += 0.24 * idle;
      const dzL = cs === 'feral' ? (stSide > 0 ? 0.14 : -0.10) : 0.18, dzR = cs === 'feral' ? (stSide > 0 ? -0.10 : 0.14) : -0.15, legDy = this.leg.an - (this.leg.hh + P[HY] + this.leg.hj);
      solveLeg2Bone(P, 'l', dzL - P[HZ], legDy, this.leg); solveLeg2Bone(P, 'r', dzR - P[HZ], legDy, this.leg);
      P[IX.lTh] = lerp(prevLTh, P[IX.lTh], idle); P[IX.lSh] = lerp(prevLSh, P[IX.lSh], idle); P[IX.rTh] = lerp(prevRTh, P[IX.rTh], idle); P[IX.rSh] = lerp(prevRSh, P[IX.rSh], idle);
      P[IX.lTh + 1] = 0.18 * idle; P[IX.rTh + 1] = -0.18 * idle; P[IX.lTh + 2] += 0.08 * idle; P[IX.rTh + 2] -= 0.08 * idle;
      P[IX.lFoot] = lerp(P[IX.lFoot], -(P[IX.hips] + P[IX.lTh] + P[IX.lSh]), idle); P[IX.rFoot] = lerp(P[IX.rFoot], -(P[IX.hips] + P[IX.rTh] + P[IX.rSh]), idle);
    } else if (ic > 0.02) {
      const prevLTh = P[IX.lTh], prevLSh = P[IX.lSh], prevRTh = P[IX.rTh], prevRSh = P[IX.rSh];
      const idleDrop = cs === 'undead' ? -0.065 : isGuard ? -0.020 : -0.024;
      P[HY] = lerp(P[HY], idleDrop - 0.008 * Math.abs(wShift), ic);
      const dzL = cs === 'undead' ? 0.15 : isGuard ? 0.06 : stSide > 0 ? -0.04 : 0.115;
      const dzR = cs === 'undead' ? -0.11 : isGuard ? -0.05 : stSide > 0 ? 0.115 : -0.04;
      const legDy = this.leg.an - (this.leg.hh + P[HY] + this.leg.hj);
      solveLeg2Bone(P, 'l', dzL - P[HZ], legDy, this.leg); solveLeg2Bone(P, 'r', dzR - P[HZ], legDy, this.leg);
      P[IX.lTh] = lerp(prevLTh, P[IX.lTh], ic); P[IX.lSh] = lerp(prevLSh, P[IX.lSh], ic);
      P[IX.rTh] = lerp(prevRTh, P[IX.rTh], ic); P[IX.rSh] = lerp(prevRSh, P[IX.rSh], ic);
      const spW = isGuard ? 0.095 : 0.058, spF = cs === 'undead' ? 0.105 : isGuard ? 0.105 : 0.096;
      P[IX.lTh + 1] = (cs === 'undead' ? 0.22 : stSide > 0 ? 0.16 : 0.26) * ic; P[IX.rTh + 1] = -(cs === 'undead' ? 0.09 : stSide > 0 ? 0.26 : 0.16) * ic;
      P[IX.lTh + 2] = lerp(P[IX.lTh + 2], (stSide > 0 ? spW : spF) - P[IX.hips + 2], ic);
      P[IX.rTh + 2] = lerp(P[IX.rTh + 2], -(stSide > 0 ? spF : spW) - P[IX.hips + 2], ic);
      P[IX.lFoot] = lerp(P[IX.lFoot], -(P[IX.hips] + P[IX.lTh] + P[IX.lSh]), ic); P[IX.rFoot] = lerp(P[IX.rFoot], -(P[IX.hips] + P[IX.rTh] + P[IX.rSh]), ic);
    }
    const armA = (isHero ? 0.30 * Math.min(1.25, aw) : 0.31 * Math.min(1.15, aw)) * walkK + 0.52 * runK * ar;
    for (const [u, side] of [[uL, 'l'], [uR, 'r']] as const) {
      const ph = 2 * Math.PI * (u - 0.57), sw = Math.cos(ph), fwd = Math.max(0, sw), lfwd = Math.max(0, Math.cos(ph - 0.45));
      const sg = side === 'l' ? 1 : -1, isW = (side === 'l') === (stSide > 0);
      const sh = -sw * armA - (0.05 * walkK + 0.09 * runK) + (isW ? 0.03 : -0.04) * idle + breath * 0.012 * idle;
      const ab = (isW ? 0.072 : 0.092) * idle + 0.075 * move + 0.04 * runK - fwd * (0.03 * walkK + 0.08 * runK) + breath * 0.006 * idle;
      const elb = (isW ? 0.15 : 0.23) * idle + walkK * (isHero ? 0.24 + lfwd * 0.40 : 0.22 + lfwd * 0.30) + runK * (1.18 + lfwd * 0.30);
      const wristX = isHero ? -0.02 * idle + 0.08 * move : -0.02 * idle + 0.08 * runK + Math.sin(ph - 0.6) * 0.09 * walkK;
      setP(P, side + 'UA', sh, -sg * (0.03 * idle + fwd * 0.10 * move), sg * ab);
      setP(P, side + 'FA', -elb, 0, -sg * 0.035 * idle); setP(P, side + 'Hand', wristX, 0, -sg * 0.02 * idle);
    }
    if (!carry && !this.cfg.shield && !cs && ic > 0.2) {
      const pv = Math.floor(this.seed * 13) % 3, fSide = stSide > 0 ? 'r' : 'l', fSg = fSide === 'l' ? 1 : -1;
      const bV = (b: string, x: number, y: number, z: number) => { const i = IX[b]; P[i] = lerp(P[i], x, ic * 0.85); P[i + 1] = lerp(P[i + 1], y, ic * 0.85); P[i + 2] = lerp(P[i + 2], z, ic * 0.85); };
      if (pv === 1) { bV(fSide + 'UA', -0.26, -fSg * 0.24, fSg * 0.16); bV(fSide + 'FA', -0.88, 0, -fSg * 0.10); bV(fSide + 'Hand', 0.04, 0, -fSg * 0.04); }
      else if (pv === 2) { bV(fSide + 'UA', -0.04, -fSg * 0.16, fSg * 0.26); bV(fSide + 'FA', -0.66, 0, -fSg * 0.20); bV(fSide + 'Hand', 0.06, 0, -fSg * 0.06); }
    }
    if (cs === 'feral') {
      const hiL = stSide < 0, sw = sPh * 0.26 * move;
      setP(P, 'lUA', (hiL ? -0.56 : -0.28) + sw + breath * 0.03, hiL ? -0.14 : -0.22, hiL ? 0.22 : 0.26); setP(P, 'lFA', (hiL ? -0.92 : -0.58) - Math.max(0, sPh) * 0.18 * move, 0, -0.08);
      setP(P, 'rUA', (hiL ? -0.28 : -0.56) - sw - breath * 0.03, hiL ? 0.22 : 0.14, hiL ? -0.26 : -0.22); setP(P, 'rFA', (hiL ? -0.58 : -0.92) - Math.max(0, -sPh) * 0.18 * move, 0, 0.08);
      setP(P, 'lHand', 0.18, 0, -0.12); setP(P, 'rHand', 0.18, 0, 0.12); P[IX.head] -= 0.22 * idle; P[IX.head + 2] += stSide * 0.11 * idle;
    } else if (cs === 'gargoyle') {
      setP(P, 'lUA', -0.44 + breath * 0.025, -0.18, 0.12); setP(P, 'lFA', -0.82, 0, 0);
      setP(P, 'rUA', -0.46 - breath * 0.025, 0.18, -0.12); setP(P, 'rFA', -0.84, 0, 0); P[IX.head] -= 0.14 * idle;
    } else if (cs === 'undead') {
      P[IX.spine] += 0.18 * idle; P[IX.spine + 2] -= 0.10 * ic; P[IX.chest + 2] -= 0.08 * ic; P[IX.head + 2] += 0.18 * idle;
      setP(P, 'lUA', -0.12 + breath * 0.03, 0.08, 0.14); setP(P, 'lFA', -0.34, 0, -0.04); setP(P, 'lHand', 0.14, 0, 0.06);
    }
    if (carry === 'one') {
      if (cs === 'undead' && !combatW) {
        setP(P, 'rUA', -0.38 - sPh * 0.12 * move - breath * 0.025 * idle, -0.08, -0.15); setP(P, 'rFA', -0.60, 0, 0.04); setP(P, 'rHand', 0.28, 0, 0);
      } else {
        setP(P, 'rUA', (combatW ? -0.54 : -0.05) - sPh * 0.14 * move + breath * 0.015 * idle, combatW ? -0.04 : -0.06 * idle, combatW ? -0.14 : -0.10);
        setP(P, 'rFA', (combatW ? -0.88 : -0.24) - Math.max(0, -sPh) * 0.10 * move, 0, combatW ? 0 : 0.03 * idle);
        setP(P, 'rHand', combatW ? 0.24 : 0.62, combatW ? 0 : 0.04, combatW ? 0 : -0.04);
      }
    } else if (carry === 'censer') {
      setP(P, 'rUA', (combatW ? -0.56 : -0.30) - sPh * 0.10 * move + breath * 0.015 * idle, -0.08, -0.12);
      setP(P, 'rFA', (combatW ? -0.86 : -0.72) - Math.max(0, -sPh) * 0.08 * move, 0, 0); setP(P, 'rHand', -0.12, 0, 0);
      if (combatW > 0) { setP(P, 'lUA', -0.38, -0.14, 0.12); setP(P, 'lFA', -0.68, 0, 0); }
    } else if (carry === 'torch') {
      setP(P, 'rUA', -0.78 - sPh * 0.08 * move + breath * 0.015 * idle, 0.08, -0.12); setP(P, 'rFA', -0.68, 0, 0); setP(P, 'rHand', -0.18, 0, 0);
    } else if (carry === 'basket') {
      setP(P, 'rUA', -0.22 - sPh * 0.08 * move + breath * 0.012 * idle, -0.06, -0.16); setP(P, 'rFA', -0.52, 0, 0); setP(P, 'rHand', 0, 0, 0);
    } else if (carry === 'tankard') {
      const rUA = -0.24 - sPh * 0.05 * move + breath * 0.010 * idle, rFA = -1.02 + sPh * 0.03 * move;
      setP(P, 'rUA', rUA, 0.14, -0.11); setP(P, 'rFA', rFA, 0, 0);
      setP(P, 'rHand', -Math.PI * 0.5 - (P[IX.hips] + P[IX.spine] + P[IX.chest] + rUA + rFA), 0, 0);
    } else if (carry === 'hammer') {
      setP(P, 'rUA', -0.12 - sPh * 0.14 * move + breath * 0.012 * idle, -0.04 * idle, -0.11);
      setP(P, 'rFA', -0.36 - Math.max(0, -sPh) * 0.10 * move, 0, 0.03 * idle); setP(P, 'rHand', 0.04, 0, 0);
    } else if (carry === 'lute') {
      const strum = idle > 0.35 && !this.oneShotClip ? (Math.sin(timeSec * 5.6 + this.seed) * 0.11 + Math.sin(timeSec * 11.2 + this.seed) * 0.04) * idle : 0;
      setP(P, 'rUA', -0.56 - sPh * 0.03 * move, 0.44, -0.06); setP(P, 'rFA', -1.18 + strum, 0, 0); setP(P, 'rHand', 0.06, 0.28, strum * 0.65);
      if (idle > 0.5) { P[IX.chest + 2] += Math.sin(timeSec * 2.8 + this.seed) * 0.035 * idle; P[IX.head] += 0.08 * idle; }
    } else if (carry === 'tome') {
      setP(P, 'rUA', 0.05 - sPh * 0.04 * move + breath * 0.010 * idle, 0.72, -0.09); setP(P, 'rFA', -1.32 + sPh * 0.03 * move - breath * 0.012 * idle, -1.18, 0); setP(P, 'rHand', 0.22, -0.10, -0.18);
      if (ic > 0.05 && !this.oneShotClip) {
        const bT = (b: string, x: number, y: number, z: number, k: number) => { const i = IX[b]; P[i] = lerp(P[i], x, k); P[i + 1] = lerp(P[i + 1], y, k); P[i + 2] = lerp(P[i + 2], z, k); };
        if (this.cfg.ambientWork === 'priest') { P[IX.head] += 0.04 * ic; bT('lUA', 0.02, -0.18, 0.22, ic * 0.88); bT('lFA', -0.68, 0, -0.32, ic * 0.88); bT('lHand', 0.06, 0, -0.06, ic * 0.88); }
        else if (Math.floor(this.seed * 13) % 2 === 1) { bT('lUA', -0.04, -0.16, 0.24, ic * 0.82); bT('lFA', -0.62, 0, -0.22, ic * 0.82); bT('lHand', 0.05, 0, -0.05, ic * 0.82); }
      }
    } else if (carry === 'upright') {
      const walkBob = -sPh * 0.05 * move, rUA = (combatW ? -0.44 : -0.26) + walkBob + breath * 0.010 * idle, rFA = (combatW ? -0.86 : -0.74) - walkBob * 0.5;
      setP(P, 'rUA', rUA, 0, combatW ? -0.16 : -0.14); setP(P, 'rFA', rFA, 0, 0);
      setP(P, 'rHand', combatW ? 0.02 : -Math.PI * 0.5 - (P[IX.hips] + P[IX.spine] + P[IX.chest] + rUA + rFA), 0, 0);
      if (combatW > 0) { setP(P, 'lUA', -0.46, 0.10, 0.18); setP(P, 'lFA', -0.78, 0, 0); }
      else if (isGuard && ic > 0.2) {
        const bG = (b: string, x: number, y: number, z: number) => { const i = IX[b]; P[i] = lerp(P[i], x, ic); P[i + 1] = lerp(P[i + 1], y, ic); P[i + 2] = lerp(P[i + 2], z, ic); };
        bG('lUA', 0.02, -0.16, 0.25); bG('lFA', -0.62, 0, -0.36); bG('lHand', 0.06, 0, -0.08);
      }
    } else if (carry === 'greatsword') {
      if (combatW > 0) {
        setP(P, 'rUA', -0.74 + breath * 0.015 * idle, 0.24, -0.12); setP(P, 'rFA', -0.62, 0, 0); setP(P, 'rHand', 0.16, -0.10, 0);
        setP(P, 'lUA', -0.62, -0.28, 0.14); setP(P, 'lFA', -0.78, 0, 0);
      } else { setP(P, 'rUA', -0.34 - sPh * 0.08 * move, -0.06, -0.13); setP(P, 'rFA', -0.90, 0, 0); setP(P, 'rHand', 0.04, -0.16, 0); }
    } else if (carry === 'dual') {
      setP(P, 'rUA', (combatW ? -0.62 : -0.10) - sPh * 0.16 * move, combatW ? 0.06 : -0.04, combatW ? -0.16 : -0.11); setP(P, 'rFA', combatW ? -0.92 : -0.28, 0, combatW ? 0 : 0.03 * idle); setP(P, 'rHand', combatW ? 0.22 : 0.60, 0, 0);
      setP(P, 'lUA', (combatW ? -0.58 : -0.04) + sPh * 0.16 * move, combatW ? -0.06 : 0.05, combatW ? 0.16 : 0.10); setP(P, 'lFA', combatW ? -0.88 : -0.22, 0, combatW ? 0 : -0.03 * idle); setP(P, 'lHand', combatW ? 0.22 : 0.56, 0, 0);
    } else if (carry === 'bow') {
      if (combatW > 0) {
        setP(P, 'lUA', -0.88 + breath * 0.015 * idle, 0.14, 0.22); setP(P, 'lFA', -0.26, 0, 0); setP(P, 'lHand', 0, 0, 0.14);
        setP(P, 'rUA', -0.38, 0.24, -0.12); setP(P, 'rFA', -0.98, 0, 0);
      } else { setP(P, 'lUA', -0.08 + sPh * 0.10 * move, 0.10, 0.13); setP(P, 'lFA', -0.22 - Math.max(0, sPh) * 0.08 * move, 0, -0.02 * idle); setP(P, 'lHand', 0.20, 0, 0.16); }
    } else if (carry === 'crossbow') {
      if (combatW > 0) {
        P[IX.chest + 1] -= 0.20; P[IX.head + 1] += 0.18;
        setP(P, 'rUA', -0.82 + breath * 0.015 * idle, 0.48, 0.08); setP(P, 'rFA', -1.16, 0, 0); setP(P, 'rHand', 0.24, 0, 0);
        setP(P, 'lUA', -0.68, -0.22, 0.12); setP(P, 'lFA', -0.88, 0, 0);
      } else {
        P[IX.chest + 1] -= 0.14; P[IX.head + 1] += 0.12;
        setP(P, 'rUA', -0.60 - sPh * 0.04 * move + breath * 0.012 * idle, 0.56, 0.08); setP(P, 'rFA', -1.18, 0, 0); setP(P, 'rHand', 0.22, 0, 0);
        setP(P, 'lUA', -0.54, -0.22, 0.12); setP(P, 'lFA', -0.86, 0, 0);
      }
    }
    if (this.cfg.shield && (!this.weapon || !this.weapon.hidesShield)) {
      setP(P, 'lUA', (combatW ? -0.34 : -0.14) + sPh * 0.08 * move - breath * 0.012 * idle, combatW ? -0.42 : -0.18, combatW ? 0.20 : 0.15);
      setP(P, 'lFA', combatW ? -0.64 : -0.40, combatW ? 0 : 0.06, combatW ? 0 : -0.04); setP(P, 'lHand', combatW ? 0.18 : 0.06, 0, 0);
    }
    this.workBlend = damp(this.workBlend, this.working && carry === 'hammer' && !this.dead && !this.inCombat && !this.oneShotClip && !this.seated && move < 0.18 ? 1 : 0, 9, dt);
    const wb = this.workBlend;
    if (wb > 0.005) {
      const u = (timeSec * 0.92 + this.seed * 0.07) % 1;
      const h = u < 0.44 ? 0.22 + 0.78 * smoothstep(0.04, 0.42, u) : u < 0.53 ? 1 - Math.pow((u - 0.44) / 0.09, 1.7)
        : u < 0.61 ? 0 : u < 0.72 ? 0.22 * Math.sin(((u - 0.61) / 0.11) * Math.PI) : 0.22 * smoothstep(0.72, 0.84, u);
      const bW = (b: string, x: number, y: number, z: number) => { const i = IX[b]; P[i] = lerp(P[i], x, wb); P[i + 1] = lerp(P[i + 1], y, wb); P[i + 2] = lerp(P[i + 2], z, wb); };
      P[HY] = lerp(P[HY], -0.015 - (1 - h) * 0.015, wb); P[HZ] = lerp(P[HZ], 0.01, wb);
      bW('spine', 0.22 - h * 0.18, 0, 0); bW('chest', 0.12 - h * 0.16, -0.10 + h * 0.18, 0); bW('head', 0.22 + h * 0.08, 0, 0);
      bW('lUA', -0.74, -0.22, 0.08); bW('lFA', -0.62, -0.18, 0); bW('lHand', 0.12, Math.sin(u * Math.PI * 2) * 0.08, 0);
      bW('rUA', lerp(-1.04, -1.42, h), lerp(0.26, 0.14, h), lerp(-0.02, -0.14, h)); bW('rFA', lerp(-0.34, -0.96, h), 0, 0); bW('rHand', lerp(0.36, -0.14, h), 0, 0);
    }
    P[IX.lUA + 2] += this.armOutL * clamp(1 - Math.abs(P[IX.lUA]) / 0.9, 0, 1) * (1 - wb);
    P[IX.rUA + 2] -= this.armOutR * clamp(1 - Math.abs(P[IX.rUA]) / 0.9, 0, 1) * (1 - wb);
    this.sitBlend = damp(this.sitBlend, this.seated && !this.dead && !this.inCombat && move < 0.15 ? 1 : 0, 14, dt);
    const sitK = this.sitBlend;
    if (sitK > 0.005) {
      const seatLocY = clamp(this.sitSeatH / this.scale, 0.24, 0.65), sitHipY = seatLocY + 0.088 - this.hipH, ankleZ = clamp(0.56 - seatLocY * 0.36, 0.36, 0.46);
      const pLTh = P[IX.lTh], pLSh = P[IX.lSh], pRTh = P[IX.rTh], pRSh = P[IX.rSh], dy = this.leg.an - (this.leg.hh + sitHipY + this.leg.hj);
      solveLeg2Bone(P, 'l', ankleZ, dy, this.leg); solveLeg2Bone(P, 'r', ankleZ, dy, this.leg);
      const sLTh = P[IX.lTh], sLSh = P[IX.lSh], sRTh = P[IX.rTh], sRSh = P[IX.rSh];
      P[HY] = lerp(P[HY], sitHipY, sitK); P[HZ] = lerp(P[HZ], 0, sitK);
      P[IX.hips] = lerp(P[IX.hips], -0.04, sitK); P[IX.spine] = lerp(P[IX.spine], 0.05 + breath * 0.014, sitK); P[IX.chest] = lerp(P[IX.chest], 0.02 + breath * 0.024, sitK);
      P[IX.lTh] = lerp(pLTh, sLTh, sitK); P[IX.lSh] = lerp(pLSh, sLSh, sitK); P[IX.rTh] = lerp(pRTh, sRTh, sitK); P[IX.rSh] = lerp(pRSh, sRSh, sitK);
      P[IX.lTh + 1] = lerp(P[IX.lTh + 1], 0.06, sitK); P[IX.rTh + 1] = lerp(P[IX.rTh + 1], -0.06, sitK);
      P[IX.lTh + 2] = lerp(P[IX.lTh + 2], 0.085, sitK); P[IX.rTh + 2] = lerp(P[IX.rTh + 2], -0.085, sitK);
      P[IX.lFoot] = lerp(P[IX.lFoot], -(P[IX.hips] + sLTh + sLSh), sitK); P[IX.rFoot] = lerp(P[IX.rFoot], -(P[IX.hips] + sRTh + sRSh), sitK);
      const blendB = (b: string, x: number, y: number, z: number) => { const i = IX[b]; P[i] = lerp(P[i], x, sitK); P[i + 1] = lerp(P[i + 1], y, sitK); P[i + 2] = lerp(P[i + 2], z, sitK); };
      if (this.cfg.shield && (!this.weapon || !this.weapon.hidesShield)) { blendB('lUA', -0.28, -0.18, 0.28); blendB('lFA', -0.56, 0, 0); blendB('lHand', 0.08, 0, 0); }
      else if (carry === 'bow') { blendB('lUA', -0.16, -0.24, 0.34); blendB('lFA', -0.34, 0, 0); blendB('lHand', 0.34, -0.16, -0.14); }
      else if (carry === 'dual') { blendB('lUA', -0.26, -0.10, 0.22); blendB('lFA', -0.74, 0, 0); blendB('lHand', -0.22, 0, 0); }
      else { blendB('lUA', -0.26, -0.12, 0.16); blendB('lFA', -0.68, 0, 0); blendB('lHand', 0.12, 0, -0.06); }
      if (carry === 'upright') { blendB('rUA', -0.42, 0, -0.24); blendB('rFA', -0.64, 0, 0); blendB('rHand', -Math.PI * 0.5 - P[IX.rUA] - P[IX.rFA] - P[IX.spine] - P[IX.chest], 0, 0); }
      else if (carry === 'one' || carry === 'greatsword' || carry === 'dual' || carry === 'censer') { blendB('rUA', -0.18, 0.08, -0.24); blendB('rFA', -0.74, 0, 0); blendB('rHand', -0.26, 0, 0); }
      else if (carry === 'tome') { blendB('rUA', 0.04, 0.70, -0.10); blendB('rFA', -1.28, -1.16, 0); blendB('rHand', 0.22, -0.10, -0.18); }
      else { blendB('rUA', -0.26, 0.12, -0.16); blendB('rFA', -0.68, 0, 0); blendB('rHand', 0.12, 0, 0.06); }
    }
    if ((carry === 'upright' || carry === 'tankard') && !combatW) {
      P[IX.rHand] = -Math.PI * 0.5 - (P[IX.hips] + P[IX.spine] + P[IX.chest] + P[IX.rUA] + P[IX.rFA]);
      P[IX.rHand + 1] = P[IX.hips + 2] + P[IX.spine + 2] + P[IX.chest + 2] + P[IX.rUA + 2];
    }
    this.outPose.set(P);
    let bowDrawK = 0, showArrow = false;
    const clipMap: Partial<Record<ActorClipName, Array<[number, 'base' | PartialPose]>>> = { Cast: CLIP_CAST, UseItem: CLIP_USE, Throw: CLIP_THROW, Hit: CLIP_HIT, Talk: CLIP_TALK };
    if (this.dead) { this.deathT = Math.min(1, this.deathT + dt * 1.45); sampleClip(CLIP_DEATH, this.deathT, P, this.outPose); }
    else if (this.oneShotClip) {
      this.oneShotAge += dt; const u = clamp(this.oneShotAge / this.oneShotDur, 0, 1);
      if (this.oneShotClip === 'Attack') {
        if (this.bow) { sampleClip(CLIP_BOW_DRAW, u, P, this.outPose); if (u < 0.68) { bowDrawK = smoothstep(0.14, 0.58, u); showArrow = u >= 0.12; } }
        else if (carry === 'crossbow') sampleClip(CLIP_CROSSBOW_FIRE, u, P, this.outPose);
        else sampleClip(carry === 'dual' || cs === 'feral' || cs === 'gargoyle' ? CLIP_DUAL_SLASH : CLIP_SLASH, u, P, this.outPose);
      } else if (clipMap[this.oneShotClip]) sampleClip(clipMap[this.oneShotClip]!, u, P, this.outPose);
      if (u >= 1) { const done = this.oneShotOnDone; this.oneShotClip = null; this.oneShotOnDone = undefined; done?.(); }
    }
    if (!this.dead && sitK <= 0.2 && groundFn && Math.abs(groundFn(wx, wz) - wy) < 0.55) {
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
          if (wantY > ay + 0.005) {
            const oldSum = this.outPose[IX[side + 'Th']] + this.outPose[IX[side + 'Sh']];
            solveLeg2Bone(this.outPose, side, az, wantY - (this.leg.hh + this.outPose[HY] + this.leg.hj), this.leg);
            if (!isHero) this.outPose[IX[side + 'Foot']] -= this.outPose[IX[side + 'Th']] + this.outPose[IX[side + 'Sh']] - oldSum;
          }
        }
      }
    }
    for (let i = 1; i < NB; i++) this.bones[i].rotation.set(this.outPose[i * 3], this.outPose[i * 3 + 1], this.outPose[i * 3 + 2]);
    const hipX = isHero || this.dead ? 0 : s2 * 0.015 * walkK * (1 - sitK);
    this.bones[1].position.set(hipX, this.hipH + this.outPose[HY], this.outPose[HZ]);
    const twoHGreatsword = carry === 'greatsword' && combatW > 0 && !this.dead && !this.oneShotClip && this.weapon;
    const twoHCrossbow = carry === 'crossbow' && !this.dead && sitK < 0.5 && this.weapon;
    const twoHLute = carry === 'lute' && !this.dead && !this.oneShotClip && this.weapon;
    this.mat.charUniforms.uFist.value.set(twoHGreatsword || twoHCrossbow ? 1 : twoHLute || wb > 0.5 ? 0.84 : this.baseFistL, this.baseFistR);
    if (this.bow) this.bow.setDraw(bowDrawK, showArrow);
    worldAnchor.updateWorldMatrix(true, false);
    this.root.updateWorldMatrix(false, true);
    if (this.lowLod) return;
    if (this.weapon && carry === 'upright') {
      this.weapon.mesh.position.copy(this.grip.r);
      if (!this.dead && !this.oneShotClip && !combatW && this.weapon.buttDist) {
        _vT.copy(this.grip.r).applyMatrix4(this.boneMap.rHand.matrixWorld);
        const gripLocalY = (_vT.y - wy) / this.scale;
        const slideZ = clamp((this.weapon.buttDist - gripLocalY) * (1 - move) + 0.08 * move, -0.24, 0.22 + 0.34 * sitK);
        this.weapon.mesh.position.z += slideZ;
        this.weapon.mesh.updateMatrixWorld(true);
      }
    }
    if (twoHGreatsword) {
      _vT.set(0, 0, -0.11).applyMatrix4(this.weapon!.mesh.matrixWorld); _vA.set(0, 0, 1).transformDirection(this.weapon!.mesh.matrixWorld);
      this.boneMap.lFA.getWorldPosition(_vP); _vP.y -= 0.06; solveArmIK(this.boneMap, _vT, _vA, _vP, this.grip.l); this.root.updateMatrixWorld(true);
    } else if (twoHCrossbow) {
      _vT.set(0.014, -0.16, 0.014).applyMatrix4(this.weapon!.mesh.matrixWorld); _vA.set(0.14, 0, 0.99).transformDirection(this.weapon!.mesh.matrixWorld);
      this.boneMap.lFA.getWorldPosition(_vP); _vP.x += 0.06 * this.scale; _vP.y -= 0.12 * this.scale;
      solveArmIK(this.boneMap, _vT, _vA, _vP, this.grip.l); this.root.updateMatrixWorld(true);
    } else if (twoHLute) {
      const fretX = 0.24 + Math.sin(timeSec * 1.4 + this.seed) * 0.045 * idle;
      _vT.set(fretX, -0.008, 0.016).applyMatrix4(this.weapon!.mesh.matrixWorld); _vA.set(1, 0, 0).transformDirection(this.weapon!.mesh.matrixWorld);
      this.boneMap.lFA.getWorldPosition(_vP); _vF.set(0.14, -0.22, -0.04).transformDirection(this.boneMap.chest.matrixWorld);
      _vP.addScaledVector(_vF, this.scale); solveArmIK(this.boneMap, _vT, _vA, _vP, this.grip.l); this.root.updateMatrixWorld(true);
    }
    if (this.capeSim) this.capeSim.update(this.capeContext(), dt, timeSec, wy + sitK * Math.max(0, this.sitSeatH - 0.02), sitK);
    if (this.pendulum) this.pendulum.update(dt);
  }
  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void { this.evaluatePose(dt, timeSec, worldAnchor, groundFn); }
  public dispose(): void {
    for (const n of this.attachedNodes) { n.parent?.remove(n); disposeUnshared(n); }
    this.attachedNodes = []; this.mesh.skeleton?.dispose();
    if (!this.hiGeo.userData?.shared) this.hiGeo.dispose();
    this.depthMat.dispose(); this.mat.dispose();
  }
}

export type QuadrupedWalkCycleId = 'natural_4beat' | 'high_step_pasture' | 'diagonal_trot' | 'heavy_ambling_sway' | 'stalking_prowl';
export interface QuadrupedWalkCycleSpec {
  id: QuadrupedWalkCycleId; label: string; summary: string;
  starts: [number, number, number, number]; duty: number; strideRatio: number;
  frontLiftRatio: number; hindLiftRatio: number; frontFoldBoost: number; liftSkew: number;
  stanceFlexRatio: number; crouchRatio: number; bobRatio: number; pitchRad: number;
  rollRad: number; swayRatio: number; headNodRad: number; neckOffsetRad: number;
}
export const QUADRUPED_WALK_CYCLE_ORDER: QuadrupedWalkCycleId[] = [
  'natural_4beat', 'high_step_pasture', 'diagonal_trot', 'heavy_ambling_sway', 'stalking_prowl',
];
export const QUADRUPED_WALK_CYCLES: Record<QuadrupedWalkCycleId, QuadrupedWalkCycleSpec> = {
  natural_4beat: {
    id: 'natural_4beat', label: '1. Natural 4-Beat Lateral Walk (Default)',
    summary: 'Balanced Muybridge LH→LF→RH→RF walk with 62% grounded linear stance, crisp carpus/hock fold, and subtle head nod.',
    starts: [0.25, 0.75, 0.00, 0.50], duty: 0.62, strideRatio: 0.30, frontLiftRatio: 0.24, hindLiftRatio: 0.18,
    frontFoldBoost: 0.28, liftSkew: 0.80, stanceFlexRatio: 0.036, crouchRatio: -0.012, bobRatio: 0.026,
    pitchRad: 0.028, rollRad: 0.042, swayRatio: 0.020, headNodRad: 0.065, neckOffsetRad: 0.0,
  },
  high_step_pasture: {
    id: 'high_step_pasture', label: '2. High-Stepping Alpine March',
    summary: 'Spirited proud march with dramatic knee/hock clearance and snappy carpal tuck that reads clearly even zoomed out.',
    starts: [0.30, 0.80, 0.00, 0.50], duty: 0.56, strideRatio: 0.31, frontLiftRatio: 0.34, hindLiftRatio: 0.24,
    frontFoldBoost: 0.42, liftSkew: 0.75, stanceFlexRatio: 0.030, crouchRatio: -0.008, bobRatio: 0.042,
    pitchRad: 0.036, rollRad: 0.038, swayRatio: 0.016, headNodRad: 0.055, neckOffsetRad: -0.10,
  },
  diagonal_trot: {
    id: 'diagonal_trot', label: '3. Crisp 2-Beat Diagonal Trot',
    summary: 'Athletic synchronized diagonal pairs (LH+RF, RH+LF) with springy suspension bounce and brisk ground reach.',
    starts: [0.53, 0.03, 0.00, 0.50], duty: 0.52, strideRatio: 0.35, frontLiftRatio: 0.27, hindLiftRatio: 0.21,
    frontFoldBoost: 0.32, liftSkew: 0.84, stanceFlexRatio: 0.042, crouchRatio: -0.015, bobRatio: 0.052,
    pitchRad: 0.022, rollRad: 0.024, swayRatio: 0.010, headNodRad: 0.035, neckOffsetRad: -0.05,
  },
  heavy_ambling_sway: {
    id: 'heavy_ambling_sway', label: '4. Heavy Pastoral Amble & Roll',
    summary: 'Unhurried lateral amble with deep stance cushion, pronounced barrel shoulder/hip roll, and weighty livestock sway.',
    starts: [0.16, 0.66, 0.00, 0.50], duty: 0.67, strideRatio: 0.27, frontLiftRatio: 0.20, hindLiftRatio: 0.16,
    frontFoldBoost: 0.24, liftSkew: 0.82, stanceFlexRatio: 0.058, crouchRatio: -0.022, bobRatio: 0.024,
    pitchRad: 0.026, rollRad: 0.082, swayRatio: 0.042, headNodRad: 0.085, neckOffsetRad: 0.08,
  },
  stalking_prowl: {
    id: 'stalking_prowl', label: '5. Low Coiled Stalking Prowl',
    summary: 'Crouched predatory stealth walk keeping knees and hocks continuously flexed with long slinking reach and lowered head.',
    starts: [0.28, 0.78, 0.00, 0.50], duty: 0.65, strideRatio: 0.34, frontLiftRatio: 0.22, hindLiftRatio: 0.17,
    frontFoldBoost: 0.34, liftSkew: 0.74, stanceFlexRatio: 0.045, crouchRatio: -0.072, bobRatio: 0.014,
    pitchRad: 0.018, rollRad: 0.048, swayRatio: 0.022, headNodRad: 0.024, neckOffsetRad: 0.18,
  },
};
let activeQuadrupedWalkCycle: QuadrupedWalkCycleId = 'natural_4beat';
export const getActiveQuadrupedWalkCycle = (): QuadrupedWalkCycleId => activeQuadrupedWalkCycle;
export function setActiveQuadrupedWalkCycle(id: QuadrupedWalkCycleId): void {
  if (QUADRUPED_WALK_CYCLES[id]) activeQuadrupedWalkCycle = id;
}

interface QuadLegGeom {
  up: string; lo: string; isFront: boolean; upRest: THREE.Vector3;
  dy1: number; dz1: number; dy2: number; dz2: number; L1: number; L2: number; legH: number; a1Rest: number; a2Rest: number;
}
export interface QuadrupedPresetConfig {
  kind: 'wolf' | 'boar' | 'bear' | 'sheep' | 'squirrel' | 'rat' | 'deer' | 'goat' | 'cow' | 'dog'; scale: number;
  main: [number, number, number]; dark: [number, number, number]; light: [number, number, number]; eye?: [number, number, number]; canRear?: boolean;
}
export interface SpiderPresetConfig { scale: number; main: [number, number, number]; dark: [number, number, number]; mark: [number, number, number]; eye: [number, number, number]; }
let sharedQuadMat: THREE.MeshStandardMaterial | null = null;
let sharedSpiderMat: THREE.MeshStandardMaterial | null = null;
let sharedQuadDepthMat: THREE.MeshDepthMaterial | null = null;

export class QuadrupedActor implements CharacterActorHandle {
  public readonly root = new THREE.Group(); private readonly mesh: THREE.SkinnedMesh;
  private readonly B: Record<string, THREE.Bone> = {}; private readonly rest: Record<string, THREE.Vector3> = {};
  private readonly legs: QuadLegGeom[] = []; private readonly avgLegH: number;
  private readonly cfg: QuadrupedPresetConfig; private readonly seed = Math.random() * 50;
  private phase = Math.random(); private prevX = NaN; private prevZ = NaN;
  private smoothSpeed = 0; private moveSpeedHint = 2.6; private moving = false; private inCombat = false; private dead = false; private deathT = 0;
  private oneShotClip: ActorClipName | null = null; private oneShotAge = 0; private oneShotDur = 0.72; private oneShotOnDone?: () => void;
  constructor(cfg: QuadrupedPresetConfig) {
    this.cfg = cfg; const built = buildProceduralAnimal(cfg);
    sharedQuadMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04 });
    sharedQuadDepthMat ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    built.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 2.4);
    this.mesh = new THREE.SkinnedMesh(built.geometry, sharedQuadMat); this.mesh.customDepthMaterial = sharedQuadDepthMat;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = true;
    Object.assign(this.B, built.boneMap); Object.assign(this.rest, built.rest);
    this.mesh.add(built.bones[0]); this.mesh.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(built.bones));
    this.root.add(this.mesh); this.root.scale.setScalar(cfg.scale);
    const bodyY = this.rest.body?.y ?? 0.52;
    let sumLegH = 0;
    for (const [up, lo, isFront] of [['lf', 'lf2', true], ['rf', 'rf2', true], ['lb', 'lb2', false], ['rb', 'rb2', false]] as const) {
      const upRest = this.rest[up] ?? new THREE.Vector3(), loRest = this.rest[lo] ?? new THREE.Vector3(0, -0.25, 0);
      const legH = Math.max(0.08, bodyY + upRest.y), dy1 = loRest.y, dz1 = loRest.z;
      const dy2 = -(legH + dy1), dz2 = isFront ? -dz1 * 0.5 : -dz1 * 1.04;
      const L1 = Math.max(0.03, Math.hypot(dz1, dy1)), L2 = Math.max(0.03, Math.hypot(dz2, dy2));
      this.legs.push({ up, lo, isFront, upRest, dy1, dz1, dy2, dz2, L1, L2, legH, a1Rest: Math.atan2(dz1, -dy1), a2Rest: Math.atan2(dz2, -dy2) });
      sumLegH += legH;
    }
    this.avgLegH = Math.max(0.10, sumLegH * 0.25);
  }
  public setCombatMode(c: boolean): void { this.inCombat = c; this.moving = false; this.smoothSpeed = 0; this.prevX = NaN; this.prevZ = NaN; }
  public setMoving(m: boolean, speedScale = 1): void { this.moving = m; if (m) this.moveSpeedHint = clamp(3.8 * speedScale, 0.4, 5.5); }
  public setDead(d: boolean): void { this.dead = d; if (d) this.deathT = 0; }
  public playOneShot(clip: ActorClipName, onDone?: () => void): void {
    if (clip === 'Death') { this.dead = true; this.deathT = 0; return; }
    this.oneShotClip = clip; this.oneShotAge = 0; this.oneShotDur = clip === 'Attack' && this.cfg.canRear ? 0.92 : 0.62; this.oneShotOnDone = onDone;
  }
  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D): void {
    const { x: wx, z: wz } = worldAnchor.position;
    let instSpeed = 0, ds = 0;
    if (!Number.isNaN(this.prevX) && dt > 1e-4 && dt < 0.25) {
      ds = Math.hypot(wx - this.prevX, wz - this.prevZ);
      if (ds < Math.max(0.45, dt * 16.0)) instSpeed = ds / dt; else { ds = 0; this.smoothSpeed = 0; }
    }
    this.prevX = wx; this.prevZ = wz;
    const fallbackSpd = this.smoothSpeed > 0.2 ? this.smoothSpeed : this.moveSpeedHint;
    this.smoothSpeed = damp(this.smoothSpeed, instSpeed > 0.03 ? instSpeed : this.moving ? fallbackSpd : 0, 14, dt);
    const spd = Math.max(this.smoothSpeed, instSpeed), mv = smoothstep(0.03, 0.36, spd);
    const cycle = QUADRUPED_WALK_CYCLES[activeQuadrupedWalkCycle];
    const spdMul = clamp(0.84 + 0.20 * (spd / Math.max(0.4, 1.4 * this.cfg.scale)), 0.80, 1.18);
    const strideHalfAvg = this.avgLegH * cycle.strideRatio * spdMul;
    const fullCycleMeters = Math.max(0.08, (2 * strideHalfAvg / cycle.duty) * this.cfg.scale);
    const moveDs = ds > 0.0002 ? ds : this.moving ? fallbackSpd * dt : 0;
    if (moveDs > 0) this.phase = (this.phase + moveDs / fullCycleMeters) % 1;
    const B = this.B, body = B.body;
    if (!body) return;
    if (this.dead) {
      this.deathT = Math.min(1, this.deathT + dt * 1.6); const dk = smoothstep(0, 1, this.deathT);
      body.rotation.set(0, 0, dk * Math.PI * 0.48); body.position.copy(this.rest.body); body.position.y -= this.rest.body.y * 0.55 * dk; return;
    }
    const k = this.cfg.kind, isGrazer = k === 'sheep' || k === 'cow' || k === 'deer' || k === 'goat';
    const isHopper = k === 'squirrel', isRat = k === 'rat', tau = Math.PI * 2;
    const breath = Math.sin(timeSec * (isRat || isHopper ? 4.4 : 2.2) + this.seed);
    let bodyPitch = Math.sin(this.phase * 2 * tau) * cycle.pitchRad * mv;
    let bodyYOff = (cycle.crouchRatio + Math.sin((this.phase * 2 - 0.15) * tau) * cycle.bobRatio) * this.avgLegH * mv;
    const bodyRoll = Math.sin(this.phase * tau) * cycle.rollRad * mv;
    const bodySwayX = Math.cos(this.phase * tau) * cycle.swayRatio * this.avgLegH * mv;
    let neckPitch = breath * 0.045 * (1 - mv)
      + (cycle.neckOffsetRad + Math.sin((this.phase * 2 + 0.12) * tau) * cycle.headNodRad) * mv
      + (isGrazer && !mv ? (k === 'deer' ? 0.36 : 0.46) * Math.max(0, Math.sin(timeSec * 0.55 + this.seed)) : 0);
    let jawOpen = this.inCombat ? 0.14 + Math.max(0, breath) * 0.12 : 0.03;
    let rearAmt = 0;
    if (this.oneShotClip) {
      this.oneShotAge += dt;
      const u = clamp(this.oneShotAge / this.oneShotDur, 0, 1);
      if (this.oneShotClip === 'Attack') {
        if (this.cfg.canRear) { rearAmt = Math.sin(Math.PI * smoothstep(0, 0.72, u)); bodyPitch -= rearAmt * 0.92; bodyYOff += rearAmt * 0.22; jawOpen = 0.52 * rearAmt; }
        else { const snap = Math.sin(Math.PI * u); bodyPitch += snap * 0.24; neckPitch -= snap * 0.35; jawOpen = 0.55 * snap; }
      } else if (this.oneShotClip === 'Hit') bodyPitch -= Math.sin(Math.PI * u) * 0.28;
      if (u >= 1) { const done = this.oneShotOnDone; this.oneShotClip = null; this.oneShotOnDone = undefined; done?.(); }
    }
    body.rotation.set(bodyPitch, 0, bodyRoll);
    body.position.set(this.rest.body.x + bodySwayX, this.rest.body.y + bodyYOff, this.rest.body.z);
    for (let li = 0; li < this.legs.length; li++) {
      const lg = this.legs[li], bUp = B[lg.up], bLo = B[lg.lo];
      if (!bUp || !bLo) continue;
      if (rearAmt > 0 && lg.isFront) { bUp.rotation.set(-rearAmt * 1.15, 0, 0); bLo.rotation.set(rearAmt * 0.75, 0, 0); continue; }
      const u = ((this.phase - cycle.starts[li]) % 1 + 1) % 1;
      const strideH = lg.legH * cycle.strideRatio * spdMul;
      let footDz = 0, footLiftY = 0, stanceDip = 0, swingS = -1;
      if (u < cycle.duty) {
        const st = u / cycle.duty;
        footDz = lerp(strideH, -strideH, st);
        stanceDip = Math.sin(st * Math.PI) * cycle.stanceFlexRatio * lg.legH;
      } else {
        swingS = (u - cycle.duty) / Math.max(0.05, 1 - cycle.duty);
        const ease = swingS * swingS * (3 - 2 * swingS);
        footDz = lerp(-strideH, strideH, ease);
        const liftCurve = Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(swingS, cycle.liftSkew))), 0.85);
        footLiftY = liftCurve * (lg.isFront ? cycle.frontLiftRatio : cycle.hindLiftRatio) * lg.legH;
      }
      const socketDY = bodyYOff - Math.sin(bodyPitch) * lg.upRest.z + Math.sin(bodyRoll) * lg.upRest.x - stanceDip * mv;
      const Tz = (lg.dz1 + lg.dz2) + footDz * mv;
      const Ty = (lg.dy1 + lg.dy2) + (footLiftY * mv - socketDY);
      const maxReach = (lg.L1 + lg.L2) * 0.994, minReach = Math.abs(lg.L1 - lg.L2) + 0.015;
      const D = clamp(Math.hypot(Tz, Ty), minReach, maxReach);
      const chordA = Math.atan2(Tz, -Ty);
      const beta1 = Math.acos(clamp((lg.L1 * lg.L1 + D * D - lg.L2 * lg.L2) / (2 * lg.L1 * D), -1, 1));
      const extBend = Math.PI - Math.acos(clamp((lg.L1 * lg.L1 + lg.L2 * lg.L2 - D * D) / (2 * lg.L1 * lg.L2), -1, 1));
      let a1: number, a2: number;
      if (lg.isFront) {
        const curl = swingS > 0 && swingS < 0.78 ? Math.sin(Math.PI * (swingS / 0.78)) * cycle.frontFoldBoost * mv : 0;
        a1 = chordA + beta1 + curl * 0.45;
        a2 = a1 - extBend - curl * 0.95;
      } else {
        a1 = chordA - beta1;
        a2 = a1 + extBend;
      }
      const rUp = lg.a1Rest - a1, rLo = (lg.a2Rest - a2) - rUp;
      bUp.rotation.set(rUp, 0, -bodyRoll * 0.45);
      bLo.rotation.set(rLo, 0, 0);
    }
    const headScan = Math.sin(timeSec * (isRat || isHopper ? 2.6 : 0.8) + this.seed) * (isRat ? 0.22 : 0.14) * (1 - mv);
    if (B.neck) B.neck.rotation.set(neckPitch, headScan, -bodyRoll * 0.45);
    if (B.head) B.head.rotation.set(-neckPitch * 0.35 + (isRat && !mv ? Math.sin(timeSec * 9.5 + this.seed) * 0.06 : 0), 0, 0);
    if (B.jaw) B.jaw.rotation.set(jawOpen, 0, 0);
    if (B.tail) {
      if (isHopper) B.tail.rotation.set(Math.sin(timeSec * 4.2 + this.seed) * 0.18 + mv * 0.22, Math.sin(timeSec * 3.1 + this.seed) * 0.12, 0);
      else if (k === 'dog') B.tail.rotation.set(0.20, Math.sin(timeSec * 6.4 + this.seed) * (0.42 + 0.18 * mv), 0);
      else B.tail.rotation.set(0.15 + Math.sin(this.phase * 2 * tau) * 0.08 * mv, Math.sin(timeSec * 3.6 + this.seed) * (0.24 + 0.22 * mv) - bodyRoll * 1.4, 0);
    }
  }
  public dispose(): void { this.mesh.skeleton?.dispose(); if (!this.mesh.geometry.userData?.shared) this.mesh.geometry.dispose(); }
}

export class ArachnidActor implements CharacterActorHandle {
  public readonly root = new THREE.Group(); private readonly mesh: THREE.SkinnedMesh;
  private readonly B: Record<string, THREE.Bone> = {}; private readonly rest: Record<string, THREE.Vector3> = {};
  private readonly cfg: SpiderPresetConfig; private readonly seed = Math.random() * 50;
  private phase = Math.random() * Math.PI * 2; private prevX = NaN; private prevZ = NaN;
  private smoothSpeed = 0; private moveSpeedHint = 2.6; private moving = false; private inCombat = false; private dead = false; private deathT = 0;
  private oneShotClip: ActorClipName | null = null; private oneShotAge = 0; private oneShotDur = 0.62; private oneShotOnDone?: () => void;
  constructor(cfg: SpiderPresetConfig) {
    this.cfg = cfg; const built = buildProceduralSpider(cfg);
    sharedSpiderMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.14 });
    sharedQuadDepthMat ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    built.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.4, 0), 1.8);
    this.mesh = new THREE.SkinnedMesh(built.geometry, sharedSpiderMat); this.mesh.customDepthMaterial = sharedQuadDepthMat;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = true;
    Object.assign(this.B, built.boneMap); Object.assign(this.rest, built.rest);
    this.mesh.add(built.bones[0]); this.mesh.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(built.bones));
    this.root.add(this.mesh); this.root.scale.setScalar(cfg.scale);
  }
  public setCombatMode(c: boolean): void { this.inCombat = c; this.moving = false; this.smoothSpeed = 0; this.prevX = NaN; this.prevZ = NaN; }
  public setMoving(m: boolean, speedScale = 1): void { this.moving = m; if (m) this.moveSpeedHint = clamp(3.8 * speedScale, 0.4, 5.5); }
  public setDead(d: boolean): void { this.dead = d; if (d) this.deathT = 0; }
  public playOneShot(clip: ActorClipName, onDone?: () => void): void {
    if (clip === 'Death') { this.dead = true; this.deathT = 0; return; }
    this.oneShotClip = clip; this.oneShotAge = 0; this.oneShotDur = 0.62; this.oneShotOnDone = onDone;
  }
  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D): void {
    const { x: wx, z: wz } = worldAnchor.position;
    let instSpeed = 0;
    if (!Number.isNaN(this.prevX) && dt > 1e-4 && dt < 0.25) {
      const ds = Math.hypot(wx - this.prevX, wz - this.prevZ);
      if (ds < Math.max(0.45, dt * 16.0)) { instSpeed = ds / dt; if (ds > 0.0003) this.phase = (this.phase + (ds * 7.8) / this.cfg.scale) % (Math.PI * 2); }
      else this.smoothSpeed = 0;
    }
    this.prevX = wx; this.prevZ = wz;
    const fallbackSpd = this.smoothSpeed > 0.2 ? this.smoothSpeed : this.moveSpeedHint;
    if (instSpeed <= 0.03 && this.moving) this.phase = (this.phase + (fallbackSpd * 7.8 * dt) / this.cfg.scale) % (Math.PI * 2);
    this.smoothSpeed = damp(this.smoothSpeed, instSpeed > 0.03 ? instSpeed : this.moving ? fallbackSpd : 0, 14, dt);
    const mv = smoothstep(0.04, 0.42, Math.max(this.smoothSpeed, instSpeed)), B = this.B, body = B.body;
    if (!body) return;
    if (this.dead) {
      this.deathT = Math.min(1, this.deathT + dt * 2.0); const k = smoothstep(0, 1, this.deathT);
      body.rotation.set(0, 0, k * Math.PI); body.position.copy(this.rest.body); body.position.y += 0.04 * k;
      for (let i = 1; i <= 4; i++) for (const [p, s] of [['l', 1], ['r', -1]] as const) {
        if (B[`${p}${i}`]) B[`${p}${i}`].rotation.set(0, 0, s * 0.55 * k); if (B[`${p}${i}b`]) B[`${p}${i}b`].rotation.set(0, 0, -s * 1.15 * k);
      }
      return;
    }
    let bodyPitch = Math.sin(timeSec * 2.8 + this.seed) * 0.03, bodyYOff = Math.sin(timeSec * 2.8 + this.seed) * 0.012, frontLift = 0;
    if (this.oneShotClip) {
      this.oneShotAge += dt; const u = clamp(this.oneShotAge / this.oneShotDur, 0, 1);
      if (this.oneShotClip === 'Attack') { const rear = Math.sin(Math.PI * u); bodyPitch -= rear * 0.42; bodyYOff += rear * 0.08; frontLift = rear; }
      else if (this.oneShotClip === 'Hit') bodyPitch += Math.sin(Math.PI * u) * 0.25;
      if (u >= 1) { const done = this.oneShotOnDone; this.oneShotClip = null; this.oneShotOnDone = undefined; done?.(); }
    }
    body.position.copy(this.rest.body); body.position.y += bodyYOff + Math.abs(Math.sin(this.phase)) * 0.018 * mv;
    body.rotation.set(bodyPitch, 0, Math.sin(this.phase) * 0.04 * mv);
    if (B.abdomen) B.abdomen.rotation.set(Math.sin(timeSec * 3.2 + this.seed) * 0.05 + (this.inCombat ? 0.12 : 0), 0, 0);
    // Alternating tetrapod arachnid skitter: Group A (l1,r2,l3,r4) vs Group B (r1,l2,r3,l4)
    for (let i = 1; i <= 4; i++) {
      for (const [p, s] of [['l', 1], ['r', -1]] as const) {
        const grpB = (i % 2 === 0) !== (s < 0), ph = this.phase + (grpB ? Math.PI : 0);
        const swing = Math.sin(ph) * 0.28 * mv, lift = Math.max(0, Math.cos(ph)) * 0.24 * mv + (i === 1 ? frontLift * 0.65 : 0);
        if (B[`${p}${i}`]) B[`${p}${i}`].rotation.set(0, s * swing, s * lift);
        if (B[`${p}${i}b`]) B[`${p}${i}b`].rotation.set(0, 0, -s * lift * 0.55);
      }
    }
  }
  public dispose(): void { this.mesh.skeleton?.dispose(); if (!this.mesh.geometry.userData?.shared) this.mesh.geometry.dispose(); }
}
abstract class BipedDecorator implements CharacterActorHandle {
  public readonly root = new THREE.Group();
  protected readonly inner: BipedActor;
  protected readonly seed = Math.random() * 25;
  protected inCombat = false; protected moving = false; protected dead = false;
  constructor(bundle: CharAssetBundle, cfg: BipedPresetConfig) { this.inner = new BipedActor(bundle, cfg); this.root.add(this.inner.root); }
  public setCombatMode(c: boolean): void { this.inCombat = c; this.inner.setCombatMode(c); } public setMoving(m: boolean, s?: number): void { this.moving = m; this.inner.setMoving(m, s); }
  public setSeated(s: boolean, h?: number): void { this.inner.setSeated(s, h); } public setWorking(w: boolean): void { this.inner.setWorking(w); }
  public setDead(d: boolean): void { this.dead = d; this.inner.setDead(d); } public setLowLod(l: boolean): void { this.inner.setLowLod(l); }
  public playOneShot(clip: ActorClipName, onDone?: () => void): void { this.inner.playOneShot(clip, onDone); }
  public abstract update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void;
  public dispose(): void { this.inner.dispose(); }
}

export class WingedGargoyleActor extends BipedDecorator {
  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void {
    this.inner.update(dt, timeSec, worldAnchor, groundFn);
    this.inner.root.position.y = this.moving || this.inCombat ? Math.max(0, Math.sin(timeSec * 3.2 + this.seed) * 0.08 + 0.04) : 0;
  }
}

export const WRAITH_BIPED_PRESET: BipedPresetConfig = {
  scale: 1.04, look: { sex: 'f', build: 'slim', hair: 'long' },
  eq: { body: { t: 'robe' }, feet: { t: 'turnshoes' }, head: { t: 'hood' }, cloak: { t: 'hoodedcloak' } },
  colors: { skin: [0.46, 0.68, 0.78], body: [0.22, 0.44, 0.58], legs: [0.16, 0.34, 0.48], feet: [0.18, 0.36, 0.50], hood: [0.18, 0.38, 0.52], cloak: [0.24, 0.50, 0.66], cloak2: [0.55, 0.86, 0.96], trim: [0.62, 0.92, 1.0], eye: [0.85, 0.98, 1.0] },
};

export class SpectralWraithActor extends BipedDecorator {
  private readonly wisps: THREE.Mesh[] = [];
  private readonly wispGeo = new THREE.OctahedronGeometry(0.055, 0);
  private readonly wispMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.78 });
  constructor(bundle: CharAssetBundle) {
    super(bundle, WRAITH_BIPED_PRESET);
    this.inner.root.traverse((c) => {
      const m = c as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && m.material && !Array.isArray(m.material) && m.material !== sharedBipedLodMat) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.transparent = true; mat.opacity = 0.76; mat.emissive.setHex(0x1f7a9c); mat.emissiveIntensity = 0.58; mat.depthWrite = false;
      }
    });
    for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(this.wispGeo, this.wispMat); this.inner.root.add(w); this.wisps.push(w); }
  }
  public override setLowLod(): void {}
  public update(dt: number, timeSec: number, worldAnchor: THREE.Object3D, groundFn?: (x: number, z: number) => number): void {
    this.inner.update(dt, timeSec, worldAnchor, groundFn);
    this.inner.root.position.y = !this.dead ? 0.22 + Math.sin(timeSec * 2.2 + this.seed) * 0.10 : Math.max(0, this.inner.root.position.y - dt * 0.8);
    for (let i = 0; i < this.wisps.length; i++) {
      const a = timeSec * 1.8 + (i / this.wisps.length) * Math.PI * 2 + this.seed, r = 0.44 + Math.sin(timeSec * 2.5 + i) * 0.08;
      this.wisps[i].position.set(Math.cos(a) * r, 0.75 + Math.sin(timeSec * 2.1 + i * 1.4) * 0.35, Math.sin(a) * r);
    }
  }
  public override dispose(): void { super.dispose(); this.wispGeo.dispose(); this.wispMat.dispose(); }
}