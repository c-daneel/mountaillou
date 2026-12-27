import * as THREE from 'three';
import { BI, BONES, type BoneTuple, MALE_SHAPE, NECK, REG } from './rigDefs';

export interface UnpackedMesh {
  count: number;
  pos: Float32Array;
  uv: Float32Array;
  ao: Uint8Array;
  index: Uint16Array;
  src?: Uint16Array;
  si?: Uint8Array;
  sw?: Uint8Array;
  nrm?: Float32Array;
  dF?: Float32Array;
  dSlim?: Float32Array;
  dStout?: Float32Array;
  dOld?: Float32Array;
  nF?: Float32Array;
  nSlim?: Float32Array;
  nStout?: Float32Array;
  nOld?: Float32Array;
}

export interface UnpackedAnimalMesh {
  count: number;
  pos: Float32Array;
  index: Uint16Array;
  zone: Uint8Array;
  ao: Uint8Array;
  si: Uint8Array;
  sw: Uint8Array;
  bones: string[];
  parent: Record<string, string>;
  bp: Record<string, [number, number, number]>;
}

export interface CharacterLook {
  sex?: 'm' | 'f';
  build?: 'slim' | 'average' | 'stout';
  age?: 'young' | 'old';
  hair?: string;
  beard?: string;
  kind?: string; // foe kind: 'skeleton' | 'goblin' | 'dwarf' | 'imp' | 'demon' | 'ogre'
}

export interface BodyData {
  n: number;
  pos: Float32Array;
  nrm: Float32Array;
  uv: Float32Array;
  ao: Uint8Array;
  si: Uint8Array;
  sw: Uint8Array;
  index: Uint16Array;
  neck?: Float32Array;
  neckF?: (lift: number) => Float32Array;
  neckP?: Float32Array;
  canonPos?: Float32Array | null;
}

const TYPED_MAP: Record<string, new (buf: ArrayBuffer, off: number, len: number) => ArrayBufferView> = {
  float32: Float32Array,
  uint8: Uint8Array,
  uint16: Uint16Array,
  uint32: Uint32Array,
  int8: Int8Array,
  int16: Int16Array,
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function srgbLin(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function unpackEntry(e: Record<string, unknown>, bin: ArrayBuffer): UnpackedMesh {
  const out: Record<string, unknown> = { count: e.count };
  for (const k in e) {
    if (k === 'count') continue;
    const tuple = e[k] as [number, number, string];
    const Ctor = TYPED_MAP[tuple[2]];
    if (!Ctor) continue;
    out[k] = new Ctor(bin, tuple[0], tuple[1]);
  }
  return out as unknown as UnpackedMesh;
}

function loadRawDataTexture(url: string): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function createNoiseTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let seed = 1337;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = Math.floor(next() * 255);
    data[i * 4 + 1] = Math.floor(next() * 255);
    data[i * 4 + 2] = Math.floor(next() * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface CharAssetBundle {
  humanMeshes: Record<string, UnpackedMesh>;
  bodyTex: THREE.Texture;
  bodyOldTex: THREE.Texture;
  noiseTex: THREE.DataTexture;
  jointsF: Record<string, [number, number, number]> | null;
  neckCache: Record<number, Float32Array>;
  foeMeshes: Record<string, UnpackedMesh>;
  foeBones: Record<string, BoneTuple[]>;
  foeTex: Record<string, THREE.Texture | null>;
  foeInfo: Record<string, { scale?: number; height?: number; hipsY?: number }>;
  animalMeshes: Record<string, UnpackedAnimalMesh>;
  animalZones: string[];
}

let bundlePromise: Promise<CharAssetBundle> | null = null;
let loadedBundle: CharAssetBundle | null = null;

function withAnkles(b: BoneTuple[]): BoneTuple[] {
  if (b.length === BONES.length) return b;
  const yOf = (n: string) => b.find((x) => x[0] === n)?.[2][1] ?? 0;
  const knee = yOf('hips') + yOf('lTh') + yOf('lSh');
  const shinDrop = -knee * (1 - 0.085 / 0.48);
  return [...b, ['lFoot', BI.lSh, [0, shinDrop, 0]], ['rFoot', BI.rSh, [0, shinDrop, 0]]];
}

export function getCharAssetsSync(): CharAssetBundle | null {
  return loadedBundle;
}

export function preloadCharacterAssets(): Promise<CharAssetBundle> {
  if (bundlePromise) return bundlePromise;
  bundlePromise = (async () => {
    const [charJson, charBin, bodyTex, bodyOldTex, foeJson, foeBin, animalJson, animalBin] = await Promise.all([
      fetch('./chars/chars.json').then((r) => r.json()),
      fetch('./chars/chars.bin').then((r) => r.arrayBuffer()),
      loadRawDataTexture('./chars/body.png'),
      loadRawDataTexture('./chars/body_old.png'),
      fetch('./chars/foes.json').then((r) => r.json()),
      fetch('./chars/foes.bin').then((r) => r.arrayBuffer()),
      fetch('./chars/animals.json').then((r) => r.json()),
      fetch('./chars/animals.bin').then((r) => r.arrayBuffer()),
    ]);

    const humanMeshes: Record<string, UnpackedMesh> = {};
    for (const [name, entry] of Object.entries(charJson.meshes as Record<string, Record<string, unknown>>)) {
      humanMeshes[name] = unpackEntry(entry, charBin);
    }

    const foeMeshes: Record<string, UnpackedMesh> = {};
    const foeBones: Record<string, BoneTuple[]> = {};
    const foeTex: Record<string, THREE.Texture | null> = {};
    const foeInfo: Record<string, { scale?: number; height?: number; hipsY?: number }> = foeJson.info || {};

    const foeNames = Object.keys(foeJson.meshes || {});
    await Promise.all(
      foeNames.map(async (name) => {
        foeMeshes[name] = unpackEntry(foeJson.meshes[name], foeBin);
        foeBones[name] = withAnkles(foeJson.bones[name]);
        foeTex[name] = await loadRawDataTexture(`./chars/foe_${name}.png`);
      })
    );

    const animalMeshes: Record<string, UnpackedAnimalMesh> = {};
    for (const [name, e] of Object.entries(animalJson.meshes as Record<string, Record<string, unknown>>)) {
      const out: Record<string, unknown> = { count: e.count };
      for (const f in e) {
        const v = e[f];
        if (Array.isArray(v) && v.length === 3 && typeof v[2] === 'string' && TYPED_MAP[v[2]]) {
          out[f] = new TYPED_MAP[v[2]](animalBin, v[0] as number, v[1] as number);
        } else if (f !== 'count') {
          out[f] = v;
        }
      }
      animalMeshes[name] = out as unknown as UnpackedAnimalMesh;
    }

    const fallbackWhite = new THREE.DataTexture(new Uint8Array([128, 0, 32, 255]), 1, 1, THREE.RGBAFormat);
    fallbackWhite.needsUpdate = true;

    loadedBundle = {
      humanMeshes,
      bodyTex: bodyTex ?? fallbackWhite,
      bodyOldTex: bodyOldTex ?? bodyTex ?? fallbackWhite,
      noiseTex: createNoiseTexture(),
      jointsF: charJson.jointsF || null,
      neckCache: {},
      foeMeshes,
      foeBones,
      foeTex,
      foeInfo,
      animalMeshes,
      animalZones: animalJson.zones || [],
    };
    return loadedBundle;
  })();
  return bundlePromise;
}

// ─── Body Proportions, Smooth Normals & Morphing ─────────────────────────

const M_LAND = [0, 0.085, 0.48, 0.91, 1.52, 1.615, 1.861];
const MALE_LAND = [0, 0.085, 0.488, 0.92, 1.475, 1.57, 1.816];
const MALE_ARM_SCALE = 0.955;

function plerp1(y: number, s: number[], d: number[]): number {
  if (y <= s[0]) return d[0] + ((y - s[0]) * (d[1] - d[0])) / (s[1] - s[0]);
  for (let i = 1; i < s.length; i++) {
    if (y <= s[i]) return d[i - 1] + ((y - s[i - 1]) * (d[i] - d[i - 1])) / (s[i] - s[i - 1]);
  }
  const n = s.length - 1;
  return d[n] + ((y - s[n]) * (d[n] - d[n - 1])) / (s[n] - s[n - 1]);
}

export interface HeightMap {
  toF: (y: number) => number;
  toM: (y: number) => number;
  mapPart?: (pos: Float32Array, si: Uint8Array | Uint16Array, sw: Uint8Array | Float32Array) => Float32Array;
  isMale: boolean;
}

export function femaleHeightMap(bundle: CharAssetBundle): HeightMap | null {
  const j = bundle.jointsF;
  if (!j) return null;
  const F = [0, j.lAnkle[1], j.lSh[1], j.lTh[1], j.lUA[1], j.head[1], j.headTop[1]];
  return {
    toF: (y) => plerp1(y, M_LAND, F),
    toM: (y) => plerp1(y, F, M_LAND),
    isMale: false,
  };
}

export function maleHeightMap(): HeightMap {
  const shDrop = MALE_SHAPE.shDrop;
  const ySh0 = 1.52 + shDrop;
  const ySh1 = plerp1(1.52, M_LAND, MALE_LAND) + shDrop;
  const toF = (y: number) => plerp1(y, M_LAND, MALE_LAND);
  const toM = (y: number) => plerp1(y, MALE_LAND, M_LAND);
  const mapPart = (pos: Float32Array, si: Uint8Array | Uint16Array, sw: Uint8Array | Float32Array) => {
    const o = new Float32Array(pos);
    const n = o.length / 3;
    const w8 = sw instanceof Uint8Array ? 1 / 255 : 1;
    for (let v = 0; v < n; v++) {
      let wArm = 0;
      for (let k = 0; k < 4; k++) {
        const b = si[v * 4 + k];
        if (b === BI.lUA || b === BI.lFA || b === BI.lHand || b === BI.rUA || b === BI.rFA || b === BI.rHand) {
          wArm += sw[v * 4 + k] * w8;
        }
      }
      const y = o[v * 3 + 1];
      const yB = toF(y);
      const yA = ySh1 + (y - ySh0) * MALE_ARM_SCALE;
      o[v * 3 + 1] = yB + (yA - yB) * clamp(wArm, 0, 1);
    }
    return o;
  };
  return { toF, toM, mapPart, isMale: true };
}

export function mapY(pos: Float32Array, fn: (y: number) => number): Float32Array {
  const o = new Float32Array(pos);
  for (let i = 1; i < o.length; i += 3) o[i] = fn(o[i]);
  return o;
}

export function smoothNormals(pos: Float32Array, index: Uint16Array | Uint32Array, src?: Uint16Array): Float32Array {
  const nv = pos.length / 3;
  const out = new Float32Array(pos.length);
  if (src) {
    let ns = 0;
    for (let i = 0; i < src.length; i++) if (src[i] + 1 > ns) ns = src[i] + 1;
    const acc = new Float32Array(ns * 3);
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const v of [index[t], index[t + 1], index[t + 2]]) {
        const k = src[v] * 3;
        acc[k] += nx; acc[k + 1] += ny; acc[k + 2] += nz;
      }
    }
    for (let i = 0; i < nv; i++) {
      const k = src[i] * 3;
      const l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1;
      out[i * 3] = acc[k] / l; out[i * 3 + 1] = acc[k + 1] / l; out[i * 3 + 2] = acc[k + 2] / l;
    }
    return out;
  }
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { out[k] += nx; out[k + 1] += ny; out[k + 2] += nz; }
  }
  for (let i = 0; i < nv; i++) {
    const k = i * 3;
    const l = Math.hypot(out[k], out[k + 1], out[k + 2]) || 1;
    out[k] /= l; out[k + 1] /= l; out[k + 2] /= l;
  }
  return out;
}

export function neckFieldFor(bundle: CharAssetBundle, lift = 0): Float32Array {
  if (bundle.neckCache[lift]) return bundle.neckCache[lift];
  const P = bundle.humanMeshes.body.pos;
  const n = P.length / 3;
  const F = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const x = P[v * 3];
    const py = P[v * 3 + 1];
    const y = py - lift;
    const dz = P[v * 3 + 2] - NECK.zc;
    const chin = dz > 0 ? Math.max(0, py - (NECK.y0 + 0.015)) : 0;
    F[v] = 1 - Math.hypot(x / NECK.ax, dz / (dz > 0 ? NECK.az : NECK.zb)) + (y - NECK.y0) / NECK.h + chin * (10 + chin * 600);
  }
  bundle.neckCache[lift] = F;
  return F;
}

export function buildRigSpec(bundle: CharAssetBundle, look: CharacterLook): { bones: BoneTuple[]; f: boolean } {
  if (look.kind && bundle.foeBones[look.kind]) {
    return {
      bones: bundle.foeBones[look.kind].map(([n, p, pos]) => [n, p, [...pos] as [number, number, number]]),
      f: false,
    };
  }
  const f = look.sex === 'f';
  const sh = f ? 0.19 : MALE_SHAPE.sh;
  const shY = f ? 0.22 : 0.22 + MALE_SHAPE.shDrop;
  const thx = f ? 0.105 : MALE_SHAPE.thx;
  const bones: BoneTuple[] = BONES.map(([n, p, pos]) => [n, p, [...pos] as [number, number, number]]);
  const setB = (n: string, pos: [number, number, number]) => { bones[BI[n]][2] = pos; };
  setB('lUA', [sh, shY, 0]);
  setB('rUA', [-sh, shY, 0]);
  setB('lTh', [thx, -0.04, 0]);
  setB('rTh', [-thx, -0.04, 0]);

  if (!f) {
    const toY = (y: number) => plerp1(y, M_LAND, MALE_LAND);
    const hipsY = toY(0.95), spineY = toY(1.05), chestY = toY(1.30), headY = toY(1.60);
    const ySh1 = toY(1.52) + MALE_SHAPE.shDrop;
    const thY = toY(0.91), shinY = toY(0.48), ftY = toY(0.085);
    setB('hips', [0, hipsY, 0]);
    setB('spine', [0, spineY - hipsY, 0]);
    setB('chest', [0, chestY - spineY, 0]);
    setB('head', [0, headY - chestY, 0]);
    for (const s of ['l', 'r'] as const) {
      const sg = s === 'l' ? 1 : -1;
      setB(s + 'UA', [sg * sh, ySh1 - chestY, 0]);
      setB(s + 'FA', [0, -0.29 * MALE_ARM_SCALE, 0]);
      setB(s + 'Hand', [0, -0.26 * MALE_ARM_SCALE, 0]);
      setB(s + 'Th', [sg * thx, thY - hipsY, 0]);
      setB(s + 'Sh', [0, shinY - thY, 0]);
      setB(s + 'Foot', [0, ftY - shinY, 0]);
    }
  } else if (bundle.jointsF) {
    const jf = bundle.jointsF;
    const rel = (a: string, b: string): [number, number, number] => [
      jf[a][0] - jf[b][0],
      jf[a][1] - jf[b][1],
      jf[a][2] - jf[b][2],
    ];
    setB('hips', [0, jf.hips[1], 0]);
    setB('spine', rel('spine', 'hips'));
    setB('chest', rel('chest', 'spine'));
    setB('head', rel('head', 'chest'));
    for (const s of ['l', 'r'] as const) {
      const dFoot = rel('lAnkle', 'lSh');
      const foot: [number, number, number] = s === 'r' ? [-dFoot[0], dFoot[1], dFoot[2]] : dFoot;
      setB(s + 'UA', rel(s + 'UA', 'chest'));
      setB(s + 'FA', rel(s + 'FA', s + 'UA'));
      setB(s + 'Hand', rel(s + 'Hand', s + 'FA'));
      setB(s + 'Th', rel(s + 'Th', 'hips'));
      setB(s + 'Sh', rel(s + 'Sh', s + 'Th'));
      setB(s + 'Foot', foot);
    }
  }
  return { bones, f };
}

function applyMaleShape(b: UnpackedMesh, pos: Float32Array, nrm: Float32Array): void {
  const cfg = MALE_SHAPE;
  const n = b.count;
  const S = b.si!;
  const W = b.sw!;
  const w8 = 1 / 255;
  const sn0 = smoothNormals(pos, b.index, b.src);
  const G1 = (d: number, r: number) => Math.exp(-((d / r) ** 2));

  for (let v = 0; v < n; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const ax = Math.abs(x);
    let wCore = 0, wHead = 0, wArmL = 0, wArmR = 0, wLegL = 0, wLegR = 0, wHand = 0;
    for (let k = 0; k < 4; k++) {
      const bi = S[v * 4 + k], w = W[v * 4 + k] * w8;
      if (w <= 0) continue;
      if (bi === BI.root || bi === BI.hips || bi === BI.spine || bi === BI.chest) wCore += w;
      else if (bi === BI.head) wHead += w;
      else if (bi === BI.lUA || bi === BI.lFA || bi === BI.lHand) { wArmL += w; if (bi === BI.lHand) wHand += w; }
      else if (bi === BI.rUA || bi === BI.rFA || bi === BI.rHand) { wArmR += w; if (bi === BI.rHand) wHand += w; }
      else if (bi === BI.lTh || bi === BI.lSh) wLegL += w;
      else if (bi === BI.rTh || bi === BI.rSh) wLegR += w;
    }
    const wArm = wArmL + wArmR, wLeg = wLegL + wLegR;
    const belowHead = 1 - smoothstep(1.59, 1.635, y);

    const torsoMask = (wCore + wLeg * 0.25) * belowHead * (1 - wArm * 0.55);
    if (torsoMask > 1e-4 && y > 0.78 && y < 1.62) {
      const gChest = G1(y - 1.38, 0.125), gRib = G1(y - 1.22, 0.105), gWaist = G1(y - 1.07, 0.095), gHip = G1(y - 0.91, 0.11);
      const scaleX = 1 + (cfg.chestW - 1) * gChest + (cfg.ribW - 1) * gRib + (cfg.waistW - 1) * gWaist + (cfg.hipW - 1) * gHip;
      const scaleZ = 1 + (cfg.chestD - 1) * gChest + (cfg.waistD - 1) * gWaist + (cfg.hipD - 1) * gHip;
      x += x * (scaleX - 1) * torsoMask;
      z += (z - 0.01) * (scaleZ - 1) * torsoMask;
      if (z > 0.015) {
        const pecW = G1(y - 1.37, 0.078) * smoothstep(0.015, 0.085, z) * (1 - smoothstep(0.115, 0.19, ax));
        z += cfg.pecFwd * pecW * torsoMask;
      }
      if (z < -0.01) {
        const bkW = G1(y - 1.39, 0.095) * smoothstep(-0.01, -0.075, z) * (1 - smoothstep(0.12, 0.2, ax));
        z -= cfg.backPush * bkW * torsoMask;
      }
    }
    if (y > 1.46 && y < 1.635) {
      const nkW = G1(y - 1.585, 0.042) * (1 - smoothstep(0.055, 0.105, ax)) * (1 - wArm);
      if (nkW > 1e-4) {
        x += x * (cfg.neckW - 1) * nkW;
        z += (z + 0.01) * (cfg.neckW - 1) * 0.75 * nkW;
      }
      const trapX = smoothstep(0.045, 0.085, ax) * (1 - smoothstep(0.115, 0.185, ax));
      y += cfg.trapLift * trapX * G1(y - 1.545, 0.05) * (1 - wHead * 0.5);
      y += cfg.shDrop * smoothstep(0.125, 0.195, ax) * G1(y - 1.525, 0.065) * (1 - wArm);
    }
    if (wArm > 1e-4) {
      const armSide = wArmL >= wArmR ? 1 : -1;
      const dxArm = x - armSide * 0.21;
      const notHand = smoothstep(0.985, 1.045, y) * (1 - wHand);
      const gDelt = G1(y - 1.465, 0.07), gBicep = G1(y - 1.32, 0.1), gFore = G1(y - 1.12, 0.095);
      const sAx = 1 + ((cfg.deltX - 1) * gDelt + (cfg.armX - 1) * gBicep + (cfg.foreScale - 1) * gFore) * notHand;
      const sAz = 1 + ((cfg.deltZ - 1) * gDelt + (cfg.armZ - 1) * gBicep + (cfg.foreScale - 1) * gFore) * notHand;
      x += (armSide * cfg.sh + dxArm * sAx - x) * wArm;
      y += cfg.shDrop * wArm;
      z += (z * sAz - z) * wArm;
    }
    if (wLeg > 1e-4) {
      const legSide = wLegL >= wLegR ? 1 : -1;
      const dxL = x - legSide * 0.1;
      const notFoot = smoothstep(0.085, 0.165, y);
      const sLeg =
        1 +
        ((cfg.thighScale - 1) * G1(y - 0.72, 0.19) +
          ((cfg.thighScale + cfg.calfScale) * 0.5 - 1) * 0.55 * G1(y - 0.49, 0.065) +
          (cfg.calfScale - 1) * G1(y - 0.34, 0.13)) *
          notFoot;
      x += (legSide * cfg.thx + dxL * sLeg - x) * wLeg;
      z += (z * sLeg - z) * wLeg;
    }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
  }

  const sn1 = smoothNormals(pos, b.index, b.src);
  for (let v = 0; v < n; v++) {
    const i = v * 3;
    const nx = nrm[i] + (sn1[i] - sn0[i]);
    const ny = nrm[i + 1] + (sn1[i + 1] - sn0[i + 1]);
    const nz = nrm[i + 2] + (sn1[i + 2] - sn0[i + 2]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l;
  }
}

export function buildMorphedBody(bundle: CharAssetBundle, look: CharacterLook): BodyData {
  if (look.kind && bundle.foeMeshes[look.kind]) {
    const b = bundle.foeMeshes[look.kind];
    return {
      n: b.count,
      pos: b.pos,
      nrm: b.nrm || smoothNormals(b.pos, b.index, b.src),
      uv: b.uv,
      ao: b.ao,
      si: b.si!,
      sw: b.sw!,
      index: b.index,
    };
  }
  const b = bundle.humanMeshes.body;
  const n = b.count;
  const f = look.sex === 'f' ? 1 : 0;
  const sl = look.build === 'slim' ? 1 : 0;
  const st = look.build === 'stout' ? 1 : 0;
  const od = look.age === 'old' && b.dOld ? 1 : 0;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    pos[i] = b.pos[i] + f * b.dF![i] + sl * b.dSlim![i] + st * b.dStout![i] + (od ? b.dOld![i] : 0);
  }
  let nrm: Float32Array;
  if (b.nrm && b.nF && b.nSlim && b.nStout) {
    nrm = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 3) {
      const x = b.nrm[i] + f * b.nF[i] + sl * b.nSlim[i] + st * b.nStout[i] + (od && b.nOld ? b.nOld[i] : 0);
      const y = b.nrm[i + 1] + f * b.nF[i + 1] + sl * b.nSlim[i + 1] + st * b.nStout[i + 1] + (od && b.nOld ? b.nOld[i + 1] : 0);
      const z = b.nrm[i + 2] + f * b.nF[i + 2] + sl * b.nSlim[i + 2] + st * b.nStout[i + 2] + (od && b.nOld ? b.nOld[i + 2] : 0);
      const l = Math.hypot(x, y, z) || 1;
      nrm[i] = x / l; nrm[i + 1] = y / l; nrm[i + 2] = z / l;
    }
  } else {
    nrm = smoothNormals(pos, b.index, b.src);
  }

  let canonPos: Float32Array | null = null;
  if (!f) {
    applyMaleShape(b, pos, nrm);
    canonPos = new Float32Array(pos);
    const sn0 = smoothNormals(pos, b.index, b.src);
    pos.set(maleHeightMap().mapPart!(pos, b.si!, b.sw!));
    const sn1 = smoothNormals(pos, b.index, b.src);
    for (let v = 0; v < n; v++) {
      const i = v * 3;
      const nx = nrm[i] + (sn1[i] - sn0[i]);
      const ny = nrm[i + 1] + (sn1[i + 1] - sn0[i + 1]);
      const nz = nrm[i + 2] + (sn1[i + 2] - sn0[i + 2]);
      const l = Math.hypot(nx, ny, nz) || 1;
      nrm[i] = nx / l; nrm[i + 1] = ny / l; nrm[i + 2] = nz / l;
    }
  }

  return {
    n,
    pos,
    nrm,
    uv: b.uv,
    ao: b.ao,
    si: b.si!,
    sw: b.sw!,
    index: b.index,
    neck: neckFieldFor(bundle, 0),
    neckF: (lift: number) => neckFieldFor(bundle, lift),
    neckP: b.pos,
    canonPos,
  };
}

// ─── Region-Tinted Medieval Character Material (PBR + Capsule Leg Push) ──

const glf = (x: number) => x.toFixed(4);

const CHAR_LEGS_GLSL = /* glsl */ `
uniform vec3 uLegP[6];
uniform vec4 uLegR;
#ifdef USE_SKINNING
vec3 jointAt(float b, vec3 rest) {
  return (bindMatrixInverse * getBoneMatrix(b) * bindMatrix * vec4(rest, 1.0)).xyz;
}
vec3 capOut(vec3 P, vec3 A, vec3 B, float ra, float rb) {
  vec3 ab = B - A;
  float t = clamp(dot(P - A, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  vec3 C = A + ab * t;
  vec3 d = P - C;
  float dist = length(d);
  float r = mix(ra, rb, t);
  float x = dist - r;
  float k = uLegR.w;
  if (x >= k || dist < 1e-4) return P;
  float nd = r + k * exp((x - k) / k);
  return C + d * (nd / dist);
}
vec3 legPush(vec3 P) {
  for (int s = 0; s < 2; s++) {
    float th = s == 0 ? 11.0 : 13.0;
    float sh = th + 1.0;
    vec3 H = jointAt(th, uLegP[s * 3]);
    vec3 K = jointAt(sh, uLegP[s * 3 + 1]);
    vec3 F = jointAt(sh, uLegP[s * 3 + 2]);
    P = capOut(P, H, K, uLegR.x, uLegR.y);
    P = capOut(P, K, F, uLegR.y, uLegR.z);
  }
  return P;
}
#else
vec3 legPush(vec3 P) { return P; }
#endif
`;

const CHAR_FS_PARS = /* glsl */ `
uniform sampler2D tBody;
uniform sampler2D tNoise;
uniform vec3 uTint[23];
uniform float uHoseTop;
varying vec2 vCUv;
varying float vAO;
flat varying float vReg;
flat varying float vDet;
varying float vRestY;
varying vec4 vNeckP;
float vNeck;

vec3 regTint(ivec2 p) {
  int id = int(texelFetch(tBody, clamp(p, ivec2(0), ivec2(1023)), 0).g * 15.9375);
  if ((id == 5 || id == 6) && vRestY > uHoseTop) id = 2;
  return uTint[id];
}
vec3 tintAt(vec2 uv) {
  vec2 px = uv * 1024.0 - 0.5;
  ivec2 i = ivec2(floor(px));
  vec2 f = fract(px);
  return mix(
    mix(regTint(i), regTint(i + ivec2(1, 0)), f.x),
    mix(regTint(i + ivec2(0, 1)), regTint(i + ivec2(1, 1)), f.x),
    f.y
  );
}
float neckField(vec3 p) {
  float dz = p.z - ${glf(NECK.zc)};
  float chin = dz > 0.0 ? max(0.0, p.y - ${glf(NECK.y0 + 0.015)}) : 0.0;
  return 1.0 - length(vec2(p.x / ${glf(NECK.ax)}, dz / (dz > 0.0 ? ${glf(NECK.az)} : ${glf(NECK.zb)})))
    + (p.y - ${glf(NECK.y0)}) / ${glf(NECK.h)} + chin * (10.0 + chin * 600.0);
}
vec3 regTintN(ivec2 p, float cov) {
  int id = int(texelFetch(tBody, clamp(p, ivec2(0), ivec2(1023)), 0).g * 15.9375);
  if ((id == 5 || id == 6) && vRestY > uHoseTop) id = 2;
  if (id == 0 || id == 2 || id == 3 || id == 12) {
    vec3 bare = id == 12 ? mix(uTint[0], uTint[12], smoothstep(0.3, 1.1, vNeck)) : uTint[0];
    return mix(bare, uTint[id == 3 ? 3 : 2], cov);
  }
  return uTint[id];
}
float neckCov() {
  float fw = max(fwidth(vNeck), 1e-4);
  return 1.0 - smoothstep(-fw, fw, vNeck);
}
vec3 neckTint(vec2 uv, float cov) {
  vec2 px = uv * 1024.0 - 0.5;
  ivec2 i = ivec2(floor(px));
  vec2 f = fract(px);
  vec3 t = mix(
    mix(regTintN(i, cov), regTintN(i + ivec2(1, 0), cov), f.x),
    mix(regTintN(i + ivec2(0, 1), cov), regTintN(i + ivec2(1, 1), cov), f.x),
    f.y
  );
  float hem = smoothstep(-0.1, -0.07, vNeck) * cov * clamp(length(uTint[2] - uTint[0]) * 5.0, 0.0, 1.0);
  return t * (1.0 - 0.22 * hem);
}
vec3 detailF(float d, vec2 uv) {
  float n = texture2D(tNoise, uv * 1.7).r - 0.5;
  float n2 = texture2D(tNoise, uv * 6.0).g - 0.5;
  float weave = 0.035 * sin(uv.x * 780.0) * sin(uv.y * 780.0);
  if (d < 1.5) return vec3(0.50 + weave + n * 0.14 + n2 * 0.05, 0.05, 0.0);
  if (d < 2.5) {
    float l = min(abs(fract((uv.x + uv.y) * 11.0) - 0.5), abs(fract((uv.x - uv.y) * 11.0) - 0.5));
    return vec3(0.42 + 0.12 * smoothstep(0.0, 0.16, l) + weave + n * 0.08, 0.06, 0.0);
  }
  if (d < 3.5) {
    vec2 q = uv * vec2(150.0, 190.0);
    q.x += mod(floor(q.y), 2.0) * 0.5;
    vec2 f = fract(q) - 0.5;
    float r = length(f * vec2(1.0, 1.15));
    float ring = 1.0 - smoothstep(0.08, 0.20, abs(r - 0.30));
    return vec3(0.36 + 0.22 * ring + n * 0.08, 0.45 + 0.30 * ring, 0.0);
  }
  if (d < 4.5) return vec3(0.48 + n * 0.16 + n2 * 0.08, 0.26, 0.0);
  if (d < 5.5) return vec3(0.56 + n * 0.06 + n2 * 0.04, 0.72, 0.0);
  if (d < 6.5) return vec3(0.56 + n2 * 0.08, 0.68, 0.0);
  if (d < 7.5) return vec3(0.44 + 0.14 * sin(uv.x * 120.0 + uv.y * 380.0) + n * 0.06, 0.05, 0.0);
  if (d > 8.5) return vec3(0.28 + n * 0.10 + n2 * 0.05, 0.18, 0.0);
  vec2 q = fract(uv * vec2(14.0, 11.0)) - 0.5;
  float rv = 1.0 - smoothstep(0.10, 0.16, length(q));
  return vec3(0.46 + n * 0.12 + rv * 0.25, mix(0.25, 0.68, rv), rv);
}
`;

export interface CharMaterialUniforms {
  tBody: { value: THREE.Texture };
  tNoise: { value: THREE.Texture };
  uTint: { value: THREE.Color[] };
  uHoseTop: { value: number };
  uLegP: { value: THREE.Vector3[] };
  uLegR: { value: THREE.Vector4 };
  uFist: { value: THREE.Vector2 };
  uHeroBoost: { value: number };
}

export type CharSkinnedMaterial = THREE.MeshStandardMaterial & {
  charUniforms: CharMaterialUniforms;
};

export function createCharMaterial(bundle: CharAssetBundle, bodyTex?: THREE.Texture | null): CharSkinnedMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.08,
    side: THREE.DoubleSide,
  }) as CharSkinnedMaterial;

  const uniforms: CharMaterialUniforms = {
    tBody: { value: bodyTex || bundle.bodyTex },
    tNoise: { value: bundle.noiseTex },
    uTint: { value: Array.from({ length: 23 }, () => new THREE.Color(0.7, 0.7, 0.7)) },
    uHoseTop: { value: 99 },
    uLegP: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -9, 0)) },
    uLegR: { value: new THREE.Vector4(0.11, 0.09, 0.07, 0.03) },
    uFist: { value: new THREE.Vector2(0, 0) },
    uHeroBoost: { value: 1.08 },
  };
  mat.charUniforms = uniforms;

  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    let v = sh.vertexShader;
    let f = sh.fragmentShader;

    v =
      `attribute float aAO;
attribute float aReg;
attribute float aDet;
attribute float aCol;
attribute vec4 aFist;
attribute vec3 aFistN;
attribute vec4 aNeckP;
uniform vec2 uFist;
varying vec4 vNeckP;
varying vec2 vCUv;
varying float vAO;
flat varying float vReg;
flat varying float vDet;
varying float vRestY;\n` + v;

    v = v.replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>\n' + CHAR_LEGS_GLSL);
    v = v.replace(
      '#include <beginnormal_vertex>',
      '#include <beginnormal_vertex>\nfloat fistK = aFist.w > 0.5 ? uFist.x : aFist.w < -0.5 ? uFist.y : 0.0;\nobjectNormal = normalize(objectNormal + aFistN * fistK);'
    );
    v = v.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += aFist.xyz * fistK;');
    v = v.replace(
      '#include <skinning_vertex>',
      '#include <skinning_vertex>\nif (aCol > 0.0) transformed = mix(transformed, legPush(transformed), aCol);'
    );
    v = v.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\nvCUv = uv; vAO = aAO; vReg = aReg; vDet = aDet; vRestY = position.y; vNeckP = aNeckP;'
    );

    f = 'uniform float uHeroBoost;\n' + CHAR_FS_PARS + '\n' + f;
    f = f.replace(
      '#include <map_fragment>',
      `
  vec3 cTint;
  float cR = 0.5;
  float cGloss = 0.08;
  vNeck = vNeckP.w > 1.5 ? neckField(vNeckP.xyz) : -99.0;
  float nCov = neckCov();
  if (vReg < -0.5) {
    vec4 t = texture2D(tBody, vCUv);
    cR = t.r;
    cGloss = t.b;
    if (vNeck > -50.0) {
      cTint = neckTint(vCUv, nCov);
      int id = int(texelFetch(tBody, clamp(ivec2(vCUv * 1024.0), ivec2(0), ivec2(1023)), 0).g * 15.9375);
      if (id == 0 || id == 2 || id == 3 || id == 12) {
        cR = mix(0.498, mix(cR, max(cR, 0.47), smoothstep(-2.2, -1.6, vNeck)), nCov);
        cGloss = mix(0.16, 0.04, nCov);
      }
    } else {
      cTint = tintAt(vCUv);
    }
  } else {
    vec3 dd = detailF(vDet, vCUv);
    cR = dd.x;
    cGloss = dd.y;
    cTint = mix(uTint[int(vReg + 0.5)], uTint[10], dd.z);
  }
  diffuseColor.rgb = cTint * (cR * 2.0) * mix(0.66, 1.0, vAO) * uHeroBoost;
`
    );
    f = f.replace(
      '#include <roughnessmap_fragment>',
      'float roughnessFactor = clamp(mix(0.88, 0.28, cGloss), 0.22, 0.94);'
    );
    f = f.replace(
      '#include <metalnessmap_fragment>',
      'float metalnessFactor = clamp(smoothstep(0.38, 0.76, cGloss) * 0.78, 0.0, 0.82);'
    );

    sh.vertexShader = v;
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'montaillou_char_pbr_v1';
  return mat;
}

export function paintCharMaterial(
  mat: CharSkinnedMaterial,
  cols: Partial<Record<keyof typeof REG | 'mouth' | 'eye' | 'beard', [number, number, number]>>,
  look: CharacterLook
): void {
  const f = look.sex === 'f';
  const T = mat.charUniforms.uTint.value;
  const skin = cols.skin || [0.87, 0.70, 0.57];
  const hair = cols.hair || [0.22, 0.16, 0.11];
  const body = cols.body || skin;
  const mul = (c: [number, number, number], k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];
  const mixc = (a: [number, number, number], b: [number, number, number], k: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
  const feet = cols.feet || [0.26, 0.18, 0.12];

  const v: Record<string, [number, number, number]> = {
    skin,
    hair,
    body,
    arms: cols.arms || body,
    fore: cols.fore || body,
    legs: cols.legs || [0.24, 0.21, 0.19],
    legs2: cols.legs2 || cols.legs || [0.24, 0.21, 0.19],
    feet,
    leather: cols.leather || [0.30, 0.20, 0.12],
    metal: cols.metal || [0.66, 0.68, 0.72],
    brass: cols.brass || [0.76, 0.60, 0.28],
    lips: cols.mouth || [skin[0] * 0.9 + 0.04, skin[1] * 0.74, skin[2] * 0.72],
    stubble: f
      ? skin
      : look.beard && look.beard !== 'none'
      ? mixc(skin, hair, 0.26)
      : mixc(skin, hair, 0.06),
    brow: cols.brow || mul(hair, 0.85),
    iris: cols.eye || [0.16, 0.12, 0.08],
    eyewhite: cols.eyewhite || [0.88, 0.86, 0.82],
    hood: cols.hood || body,
    cuff: cols.cuff || mixc(feet, [0.78, 0.64, 0.46], 0.55),
    trim: cols.trim || mul(body, 0.82),
    rope: cols.rope || [0.60, 0.53, 0.39],
  };
  v.cloak = cols.cloak || v.trim;
  v.cloak2 = cols.cloak2 || mul(v.cloak, 0.72);
  v.cloak3 = cols.cloak3 || mul(v.cloak, 0.52);

  for (const [k, idx] of Object.entries(REG)) {
    const c = v[k] || [0.7, 0.7, 0.7];
    T[idx].setRGB(srgbLin(c[0]), srgbLin(c[1]), srgbLin(c[2]));
  }
}
