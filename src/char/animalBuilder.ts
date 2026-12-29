import * as THREE from 'three';
import type { QuadrupedPresetConfig, SpiderPresetConfig } from './characterActor';

export type RGB3 = [number, number, number];
export interface BuiltAnimal {
  geometry: THREE.BufferGeometry; bones: THREE.Bone[];
  boneMap: Record<string, THREE.Bone>; rest: Record<string, THREE.Vector3>;
}

const BONE_NAMES = ['root', 'body', 'neck', 'head', 'jaw', 'tail', 'lf', 'lf2', 'rf', 'rf2', 'lb', 'lb2', 'rb', 'rb2'] as const;
const BI: Record<string, number> = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
const BONE_PARENT: Record<string, string | null> = {
  root: null, body: 'root', neck: 'body', head: 'neck', jaw: 'head', tail: 'body',
  lf: 'body', lf2: 'lf', rf: 'body', rf2: 'rf', lb: 'body', lb2: 'lb', rb: 'body', rb2: 'rb',
};

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const mix3 = (a: RGB3, b: RGB3, t: number): RGB3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (c: RGB3, k: number): RGB3 => [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)];
const srgb = (c: RGB3): RGB3 => c.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))) as RGB3;

type V3 = [number, number, number];
type WList = Array<[number, number]>;
type CoatFn = (x: number, y: number, z: number, sa: number, ca: number, t: number, base: RGB3) => RGB3;
interface RingOpts { yBias?: number; ridge?: number; bump?: number; slab?: number; keel?: number; }
interface RingSpec extends RingOpts { c: V3; rx: number; ry: number; col: RGB3; w: WList; }

const rg = (y: number, z: number, rx: number, ry: number, col: RGB3, w: WList, opt?: RingOpts): RingSpec => ({ c: [0, y, z], rx, ry, col, w, ...opt });
const quadBp = (
  body: V3, neck: V3, head: V3, jaw: V3, tail: V3,
  f: V3, f2: [number, number], bk: V3, bk2: [number, number],
): Record<string, V3> => ({
  body, neck, head, jaw, tail,
  lf: f, lf2: [f[0], f2[0], f2[1]], rf: [-f[0], f[1], f[2]], rf2: [-f[0], f2[0], f2[1]],
  lb: bk, lb2: [bk[0], bk2[0], bk2[1]], rb: [-bk[0], bk[1], bk[2]], rb2: [-bk[0], bk2[0], bk2[1]],
});

class AnimalMeshBuilder {
  private pos: number[] = []; private col: number[] = [];
  private si: number[] = []; private sw: number[] = []; private idx: number[] = [];

  private pushV(x: number, y: number, z: number, c: RGB3, w: WList, ao = 1): number {
    const id = this.pos.length / 3;
    const grain = 0.93 + 0.05 * Math.sin(x * 46 + z * 28) + 0.03 * Math.cos(y * 54 - z * 34);
    const lc = srgb(mul3(c, ao * grain));
    this.pos.push(x, y, z); this.col.push(lc[0], lc[1], lc[2]);
    let tot = 0;
    for (let k = 0; k < w.length && k < 4; k++) tot += w[k][1];
    for (let k = 0; k < 4; k++) {
      if (k < w.length && tot > 0) { this.si.push(w[k][0]); this.sw.push(w[k][1] / tot); }
      else { this.si.push(k === 0 ? BI.body : 0); this.sw.push(k === 0 && tot <= 0 ? 1 : 0); }
    }
    return id;
  }

  public loft(rings: RingSpec[], segs = 20, bellyCol?: RGB3, backCol?: RGB3, coatFn?: CoatFn): void {
    const cap0 = rings[0], cap1 = rings[rings.length - 1], nR = Math.max(1, rings.length - 1);
    const vStart = this.pushV(cap0.c[0], cap0.c[1], cap0.c[2], cap0.col, cap0.w, 0.88);
    const ringBase = this.pos.length / 3;
    for (let r = 0; r < rings.length; r++) {
      const sp = rings[r], prev = rings[Math.max(0, r - 1)], next = rings[Math.min(rings.length - 1, r + 1)], rf = r / nR;
      let ty = next.c[1] - prev.c[1], tz = next.c[2] - prev.c[2];
      const tl = Math.hypot(ty, tz) || 1;
      ty /= tl; tz /= tl;
      const signZ = tz >= 0 ? 1 : -1, uy = tz * signZ, uz = -ty * signZ;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), sl = sp.slab ?? 0;
        const cShape = sl > 0 ? Math.sign(ca) * Math.pow(Math.abs(ca), 1 - sl) : ca;
        const sShape = sl > 0 ? Math.sign(sa) * Math.pow(Math.abs(sa), 1 - sl * 0.45) : sa;
        let radX = sp.rx, radY = sp.ry;
        if (sp.yBias && sa < 0) radY *= 1 + sp.yBias * (-sa);
        if (sp.keel && sa < 0) { radY *= 1 + sp.keel * (-sa); radX *= 1 - sp.keel * 0.32 * (-sa); }
        if (sp.ridge && sa > 0.30) radY += sp.ridge * Math.pow((sa - 0.30) / 0.70, 2);
        if (sp.bump) {
          const bf = 1 + sp.bump * (Math.sin(a * 6 + r * 2.3) * 0.55 + Math.cos(a * 4 - r * 1.9) * 0.45);
          radX *= bf; radY *= bf;
        }
        const px = sp.c[0] + cShape * radX, py = sp.c[1] + uy * sShape * radY, pz = sp.c[2] + uz * sShape * radY;
        let c = sp.col;
        if (bellyCol && sa < -0.14) c = mix3(c, bellyCol, clamp((-sa - 0.14) / 0.86, 0, 1));
        else if (backCol && sa > 0.20) c = mix3(c, backCol, clamp((sa - 0.20) / 0.80, 0, 1));
        if (coatFn) c = coatFn(px, py, pz, sa, ca, rf, c);
        this.pushV(px, py, pz, c, sp.w, 0.75 + 0.25 * clamp(sa * 0.52 + 0.56, 0, 1));
      }
    }
    const vEnd = this.pushV(cap1.c[0], cap1.c[1], cap1.c[2], cap1.col, cap1.w, 0.90);
    const flip = rings[rings.length - 1].c[2] < rings[0].c[2];
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs, last = ringBase + (rings.length - 1) * segs;
      if (flip) this.idx.push(vStart, ringBase + s, ringBase + s2, vEnd, last + s2, last + s);
      else this.idx.push(vStart, ringBase + s2, ringBase + s, vEnd, last + s, last + s2);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const a0 = ringBase + r * segs, b0 = a0 + segs;
      for (let s = 0; s < segs; s++) {
        const s2 = (s + 1) % segs;
        if (flip) this.idx.push(a0 + s, b0 + s, a0 + s2, a0 + s2, b0 + s, b0 + s2);
        else this.idx.push(a0 + s, a0 + s2, b0 + s, a0 + s2, b0 + s2, b0 + s);
      }
    }
  }

  public leg(
    side: number, xAbs: number, hipY: number, z: number, kneeY: number, hockZ: number,
    rTop: number, rKnee: number, rAnkle: number, pawLen: number, pawW: number, pawH: number,
    topCol: RGB3, loCol: RGB3, footCol: RGB3, isHind: boolean, footKind: 'hoof' | 'paw', claws = 0,
  ): void {
    const x = side * xAbs, segs = 12, midCol = mix3(topCol, loCol, 0.52);
    const up = isHind ? (side > 0 ? BI.lb : BI.rb) : (side > 0 ? BI.lf : BI.rf);
    const lo = isHind ? (side > 0 ? BI.lb2 : BI.rb2) : (side > 0 ? BI.lf2 : BI.rf2);
    const fetY = Math.min(kneeY * 0.58, Math.max(pawH * 1.36, pawH + 0.015));
    const jSpanUp = Math.min(rKnee * 0.70, (hipY - kneeY) * 0.24);
    const jSpanLo = Math.min(rKnee * 0.66, (kneeY - fetY) * 0.28);
    const yMidUp = hipY * 0.54 + (kneeY + jSpanUp) * 0.46;
    const yMidLo = ((kneeY - jSpanLo) + fetY) * 0.50;
    const yPastern = Math.min(fetY * 0.72, pawH * 0.78);
    const hz = isHind ? hockZ : 0;
    const rings: Array<{ cx: number; y: number; cz: number; rx: number; rz: number; col: RGB3; w: WList }> = [
      { cx: x * 0.55, y: hipY + rTop * 0.80, cz: z - rTop * 0.15, rx: rTop * (isHind ? 0.92 : 0.84), rz: rTop * (isHind ? 1.38 : 1.24), col: topCol, w: [[BI.body, 0.76], [up, 0.24]] },
      { cx: x * 0.88, y: hipY + rTop * 0.12, cz: z + rTop * (isHind ? 0.12 : 0.18), rx: rTop * (isHind ? 1.05 : 1.00), rz: rTop * (isHind ? 1.38 : 1.22), col: topCol, w: [[BI.body, 0.24], [up, 0.76]] },
      { cx: x * 0.98, y: yMidUp, cz: z + rTop * (isHind ? 0.30 : -0.14) + hockZ * 0.25, rx: rTop * 0.74, rz: rTop * (isHind ? 0.94 : 0.86), col: topCol, w: [[up, 0.98], [lo, 0.02]] },
      { cx: x, y: kneeY + jSpanUp, cz: z + hockZ * 0.82, rx: rKnee * 1.08, rz: rKnee * (isHind ? 1.26 : 1.16), col: mix3(topCol, midCol, 0.55), w: [[up, 0.88], [lo, 0.12]] },
      { cx: x, y: kneeY, cz: z + hockZ, rx: rKnee * 1.06, rz: rKnee * (isHind ? 1.40 : 1.22), col: midCol, w: [[up, 0.50], [lo, 0.50]] },
      { cx: x, y: kneeY - jSpanLo, cz: z + hockZ * 0.82, rx: rKnee * 0.96, rz: rKnee * (isHind ? 1.14 : 1.06), col: mix3(midCol, loCol, 0.65), w: [[up, 0.12], [lo, 0.88]] },
      { cx: x, y: yMidLo, cz: z + hockZ * (isHind ? 0.56 : 0.42), rx: (rKnee + rAnkle) * 0.45, rz: (rKnee + rAnkle) * 0.50, col: loCol, w: [[lo, 1]] },
      { cx: x, y: fetY, cz: z + (isHind ? hockZ * 0.36 : -rAnkle * 0.16), rx: rAnkle * 1.14, rz: rAnkle * 1.24, col: mix3(loCol, footCol, 0.45), w: [[lo, 1]] },
      { cx: x, y: yPastern, cz: z + hz * 0.16 + pawLen * 0.14, rx: rAnkle * 0.96, rz: rAnkle * 1.04, col: footCol, w: [[lo, 1]] },
      { cx: x, y: 0.004, cz: z + hz * 0.10 + pawLen * 0.18, rx: rAnkle * 0.90, rz: rAnkle * 0.96, col: footCol, w: [[lo, 1]] },
    ];
    const vTop = this.pushV(x * 0.44, rings[0].y + rTop * 0.24, z, topCol, rings[0].w, 0.90), base = this.pos.length / 3;
    for (let r = 0; r < rings.length; r++) {
      const sp = rings[r], ao = 0.78 + 0.18 * (1 - r / rings.length);
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        this.pushV(sp.cx + Math.cos(a) * sp.rx, sp.y, sp.cz + Math.sin(a) * sp.rz, sp.col, sp.w, ao * (0.90 + 0.10 * Math.sin(a)));
      }
    }
    const fZ = rings[9].cz, vBot = this.pushV(x, 0.0, fZ, footCol, [[lo, 1]], 0.74);
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs, last = base + (rings.length - 1) * segs;
      this.idx.push(vTop, base + s2, base + s, vBot, last + s, last + s2);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const a0 = base + r * segs, b0 = a0 + segs;
      for (let s = 0; s < segs; s++) { const s2 = (s + 1) % segs; this.idx.push(a0 + s, a0 + s2, b0 + s, a0 + s2, b0 + s2, b0 + s); }
    }
    if (footKind === 'hoof') {
      for (const h of [-1, 1]) {
        this.blob(x + h * pawW * 0.48, pawH * 0.46, fZ + pawLen * 0.26, pawW * 0.46, pawH * 0.50, pawLen * 0.56, footCol, [[lo, 1]], 8, 5, 0, h * 0.14, 0, 0.92);
        this.cone(x + h * rAnkle * 0.65, fetY * 0.96, rings[7].cz - rAnkle * 0.7, x + h * rAnkle * 0.78, fetY * 0.52, rings[7].cz - rAnkle * 1.4, rAnkle * 0.34, rAnkle * 0.10, footCol, footCol, [[lo, 1]], 5);
      }
    } else {
      this.blob(x, pawH * 0.46, fZ + pawLen * 0.20, pawW * 0.92, pawH * 0.46, pawLen * 0.52, footCol, [[lo, 1]], 10, 6);
      const nToes = Math.max(3, claws || 3), ivory: RGB3 = [0.86, 0.80, 0.68];
      for (let c = 0; c < nToes; c++) {
        const f = (c - (nToes - 1) * 0.5) / Math.max(1, (nToes - 1) * 0.5);
        const tx = x + f * pawW * 0.68, tz = fZ + pawLen * (0.64 - Math.abs(f) * 0.14);
        this.blob(tx, pawH * 0.36, tz, pawW * 0.30, pawH * 0.36, pawLen * 0.34, mix3(footCol, loCol, 0.2), [[lo, 1]], 7, 5);
        if (claws > 0) this.cone(tx, pawH * 0.30, tz + pawLen * 0.16, tx, 0.012, tz + pawLen * 0.54, Math.max(0.008, pawW * 0.16), 0.003, ivory, ivory, [[lo, 1]], 5);
      }
    }
  }

  public blob(
    cx: number, cy: number, cz: number, rx: number, ry: number, rz: number,
    col: RGB3, w: WList, segU = 12, segV = 8, rotX = 0, rotY = 0, rotZ = 0, aoBase = 0.96, bump = 0,
  ): void {
    const e = new THREE.Euler(rotX, rotY, rotZ), v = new THREE.Vector3(), base = this.pos.length / 3;
    for (let j = 0; j <= segV; j++) {
      const phi = (j / segV) * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi);
      for (let i = 0; i < segU; i++) {
        const th = (i / segU) * Math.PI * 2;
        const bf = bump ? 1 + bump * (Math.sin(th * 4 + phi * 5) * 0.5 + Math.cos(th * 3 - phi * 3) * 0.5) : 1;
        v.set(Math.cos(th) * sp * rx * bf, cp * ry * bf, Math.sin(th) * sp * rz * bf).applyEuler(e);
        this.pushV(cx + v.x, cy + v.y, cz + v.z, col, w, aoBase * (0.82 + 0.18 * (cp * 0.5 + 0.5)));
      }
    }
    for (let j = 0; j < segV; j++) for (let i = 0; i < segU; i++) {
      const i2 = (i + 1) % segU, a = base + j * segU + i, b = base + j * segU + i2, c = base + (j + 1) * segU + i, d = base + (j + 1) * segU + i2;
      this.idx.push(a, b, c, b, d, c);
    }
  }

  public cone(
    x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    r0: number, r1: number, col0: RGB3, col1: RGB3, w: WList, segs = 7, flatX = 1,
  ): void {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len, ty = dy / len, tz = dz / len;
    const ax = Math.abs(ty) > 0.92 ? 1 : 0, ay = Math.abs(ty) > 0.92 ? 0 : 1;
    let ux = ay * tz, uy = -ax * tz, uz = ax * ty - ay * tx;
    const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
    const rings = 4, base = this.pos.length / 3;
    for (let r = 0; r <= rings; r++) {
      const t = r / rings, rad = r0 + (r1 - r0) * t, c = mix3(col0, col1, t);
      const px = x0 + dx * t, py = y0 + dy * t, pz = z0 + dz * t;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2, ca = Math.cos(a) * flatX, sa = Math.sin(a);
        this.pushV(px + (ux * ca + vx * sa) * rad, py + (uy * ca + vy * sa) * rad, pz + (uz * ca + vz * sa) * rad, c, w, 0.88 + 0.12 * t);
      }
    }
    const tip = this.pushV(x1, y1, z1, col1, w, 0.98);
    for (let r = 0; r < rings; r++) {
      const a0 = base + r * segs, b0 = a0 + segs;
      for (let s = 0; s < segs; s++) { const s2 = (s + 1) % segs; this.idx.push(a0 + s, a0 + s2, b0 + s, a0 + s2, b0 + s2, b0 + s); }
    }
    const last = base + rings * segs;
    for (let s = 0; s < segs; s++) this.idx.push(last + s, last + (s + 1) % segs, tip);
  }

  public eye(s: number, x: number, y: number, z: number, r: number, iris: RGB3, brow: RGB3, w: WList, goatPupil = false): void {
    const dark: RGB3 = [0.05, 0.04, 0.04], glint: RGB3 = [0.98, 0.98, 1.0];
    this.blob(s * x * 0.98, y + r * 1.15, z - r * 0.25, r * 1.75, r * 0.85, r * 1.95, brow, w, 8, 5, 0.14, s * 0.24, -s * 0.16);
    this.blob(s * x, y, z, r * 1.16, r * 1.04, r * 1.10, dark, w, 8, 5);
    this.blob(s * (x + r * 0.22), y, z + r * 0.34, r * 0.96, r * 0.90, r * 0.88, iris, w, 8, 6);
    this.blob(s * (x + r * 0.42), y, z + r * 0.72, r * (goatPupil ? 0.24 : 0.48), r * (goatPupil ? 0.26 : 0.56), r * (goatPupil ? 0.64 : 0.42), dark, w, 6, 4);
    this.blob(s * (x + r * 0.46), y + r * 0.34, z + r * 0.86, r * 0.24, r * 0.24, r * 0.20, glint, w, 5, 4);
  }

  public ear(
    s: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    r0: number, r1: number, outerCol: RGB3, innerCol: RGB3, w: WList, flat = 0.48,
  ): void {
    this.cone(s * x0, y0, z0, s * x1, y1, z1, r0, r1, outerCol, outerCol, w, 7, flat);
    this.cone(s * (x0 * 0.97), y0 + r0 * 0.08, z0 + r0 * 0.38, s * (x1 * 0.93), y1 - (y1 - y0) * 0.14, z1 + r0 * 0.42, r0 * 0.62, r1 * 0.60, innerCol, innerCol, w, 6, flat);
  }

  public chain(pts: Array<[number, number, number, number, RGB3]>, w: WList, segs = 7, rings = false): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], p = pts[i + 1];
      this.cone(a[0], a[1], a[2], p[0], p[1], p[2], a[3], p[3], a[4], p[4], w, segs);
      if (rings && i < pts.length - 2) {
        const mr = (a[3] + p[3]) * 0.58;
        this.blob((a[0] + p[0]) * 0.5, (a[1] + p[1]) * 0.5, (a[2] + p[2]) * 0.5, mr, mr, mr, mul3(a[4], 0.82), w, 7, 4);
      }
    }
  }

  public finalize(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    geo.setIndex(this.idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    return geo;
  }
}

const animalGeoCache = new Map<string, { geometry: THREE.BufferGeometry; bp: Record<string, V3> }>();
const spiderGeoCache = new Map<string, { geometry: THREE.BufferGeometry; abs: Record<string, V3> }>();
export const hasCachedAnimalGeo = (cfg: QuadrupedPresetConfig): boolean => animalGeoCache.has(JSON.stringify(cfg));
export const hasCachedSpiderGeo = (cfg: SpiderPresetConfig): boolean => spiderGeoCache.has(JSON.stringify(cfg));
let _lastAnimalBp: Record<string, V3> = {};

function makeRig(bp: Record<string, V3>): { bones: THREE.Bone[]; boneMap: Record<string, THREE.Bone>; rest: Record<string, THREE.Vector3> } {
  _lastAnimalBp = bp;
  const abs: Record<string, V3> = { root: [0, 0, 0], ...bp };
  const bones: THREE.Bone[] = [], boneMap: Record<string, THREE.Bone> = {}, rest: Record<string, THREE.Vector3> = {};
  for (const name of BONE_NAMES) { const bn = new THREE.Bone(); bn.name = name; bones.push(bn); boneMap[name] = bn; }
  for (const name of BONE_NAMES) {
    const pn = BONE_PARENT[name], a = abs[name] ?? [0, 0, 0], pa = pn ? (abs[pn] ?? [0, 0, 0]) : [0, 0, 0];
    boneMap[name].position.set(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]);
    rest[name] = boneMap[name].position.clone();
    if (pn) boneMap[pn].add(boneMap[name]);
  }
  return { bones, boneMap, rest };
}

export function buildProceduralAnimal(cfg: QuadrupedPresetConfig): BuiltAnimal {
  const ck = JSON.stringify(cfg), hit = animalGeoCache.get(ck);
  if (hit) return { geometry: hit.geometry, ...makeRig(hit.bp) };
  const built = buildProceduralAnimalUncached(cfg);
  built.geometry.userData.shared = true;
  animalGeoCache.set(ck, { geometry: built.geometry, bp: _lastAnimalBp });
  return built;
}

function buildProceduralAnimalUncached(cfg: QuadrupedPresetConfig): BuiltAnimal {
  const b = new AnimalMeshBuilder();
  const noseCol: RGB3 = [0.08, 0.07, 0.07], hoofCol: RGB3 = [0.13, 0.11, 0.10], ivory: RGB3 = [0.91, 0.86, 0.74];
  const main: RGB3 = cfg.main, dark: RGB3 = cfg.dark, light: RGB3 = cfg.light, innerEar: RGB3 = [0.68, 0.52, 0.50];
  const wB: WList = [[BI.body, 1]], wH: WList = [[BI.head, 1]], wJ: WList = [[BI.jaw, 1]], wT: WList = [[BI.tail, 1]];

  if (cfg.kind === 'wolf') {
    const eyeCol: RGB3 = cfg.eye ?? [0.95, 0.68, 0.12], silver = mix3(main, light, 0.45);
    const bp = quadBp([0, 0.62, 0.02], [0, 0.72, 0.36], [0, 0.86, 0.56], [0, 0.81, 0.66], [0, 0.64, -0.44], [0.145, 0.55, 0.29], [0.29, 0.304], [0.148, 0.57, -0.32], [0.30, -0.415]);
    const coat: CoatFn = (_x, _y, z, sa, _ca, _t, c) => (z > -0.38 && z < 0.38 && sa > 0.12 ? mix3(c, dark, clamp((sa - 0.12) * 1.15, 0, 0.75)) : z > 0.18 && z < 0.46 && sa < 0.15 ? mix3(c, silver, 0.35) : c);
    b.loft([
      rg(0.61, -0.49, 0.092, 0.102, main, wB, { slab: 0.14 }), rg(0.64, -0.32, 0.172, 0.176, main, wB, { slab: 0.20 }),
      rg(0.63, -0.06, 0.136, 0.138, main, wB, { yBias: -0.22, slab: 0.24 }),
      rg(0.65, 0.22, 0.194, 0.214, silver, [[BI.body, 0.84], [BI.neck, 0.16]], { keel: 0.24, ridge: 0.045, slab: 0.18 }),
      rg(0.71, 0.37, 0.172, 0.184, silver, [[BI.body, 0.36], [BI.neck, 0.64]], { ridge: 0.05, bump: 0.04 }),
      rg(0.80, 0.48, 0.142, 0.144, main, [[BI.neck, 0.68], [BI.head, 0.32]], { bump: 0.03 }),
      rg(0.865, 0.56, 0.126, 0.118, main, [[BI.neck, 0.18], [BI.head, 0.82]]), rg(0.884, 0.648, 0.118, 0.108, main, wH),
      rg(0.858, 0.748, 0.072, 0.062, mix3(main, light, 0.38), wH), rg(0.848, 0.862, 0.050, 0.042, mix3(main, dark, 0.16), wH),
      rg(0.844, 0.922, 0.036, 0.028, dark, wH),
    ], 20, light, dark, coat);
    for (let i = 0; i < 5; i++) b.cone(0, 0.83 + i * 0.015, 0.11 + i * 0.075, 0, 0.878 + i * 0.015, -0.03 + i * 0.075, 0.054, 0.012, dark, silver, [[BI.body, 0.5], [BI.neck, 0.5]], 6, 0.72);
    for (const s of [-1, 1]) {
      b.cone(s * 0.115, 0.75, 0.42, s * 0.165, 0.71, 0.27, 0.054, 0.014, silver, main, [[BI.neck, 0.6], [BI.body, 0.4]], 6, 0.62);
      b.blob(s * 0.095, 0.835, 0.565, 0.038, 0.054, 0.092, mix3(main, light, 0.48), [[BI.head, 0.8], [BI.neck, 0.2]], 10, 6, 0, s * 0.36, 0, 0.96, 0.05);
      b.eye(s, 0.068, 0.898, 0.698, 0.018, eyeCol, dark, wH);
      b.ear(s, 0.076, 0.94, 0.585, 0.108, 1.105, 0.555, 0.046, 0.008, dark, innerEar, wH, 0.52);
      b.cone(s * 0.027, 0.832, 0.868, s * 0.027, 0.796, 0.876, 0.010, 0.002, ivory, ivory, wH, 5);
      b.cone(s * 0.020, 0.822, 0.850, s * 0.020, 0.844, 0.858, 0.008, 0.002, ivory, ivory, wJ, 4);
      b.leg(s, 0.145, 0.55, 0.29, 0.29, 0.014, 0.076, 0.044, 0.030, 0.11, 0.046, 0.042, main, silver, dark, false, 'paw', 4);
      b.leg(s, 0.148, 0.57, -0.32, 0.30, -0.095, 0.096, 0.048, 0.030, 0.11, 0.046, 0.042, main, silver, dark, true, 'paw', 4);
    }
    b.blob(0, 0.848, 0.935, 0.031, 0.024, 0.020, noseCol, wH, 8, 6);
    b.loft([rg(0.815, 0.67, 0.058, 0.035, light, wJ), rg(0.812, 0.81, 0.042, 0.025, light, wJ), rg(0.816, 0.895, 0.026, 0.017, dark, wJ)], 10);
    b.loft([
      rg(0.64, -0.44, 0.048, 0.050, main, [[BI.body, 0.3], [BI.tail, 0.7]]), rg(0.56, -0.60, 0.072, 0.076, silver, wT, { bump: 0.06 }),
      rg(0.44, -0.78, 0.080, 0.084, dark, wT, { bump: 0.07 }), rg(0.39, -0.92, 0.046, 0.048, dark, wT), rg(0.40, -1.01, 0.016, 0.016, light, wT),
    ], 14, light, dark);
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'bear') {
    const eyeCol: RGB3 = cfg.eye ?? [0.90, 0.34, 0.14], grizzle = mix3(main, light, 0.46);
    const bp = quadBp([0, 0.70, 0.0], [0, 0.80, 0.48], [0, 0.82, 0.68], [0, 0.74, 0.78], [0, 0.72, -0.60], [0.225, 0.59, 0.35], [0.28, 0.365], [0.225, 0.61, -0.38], [0.29, -0.455]);
    const coat: CoatFn = (x, _y, z, sa, _ca, _t, c) => (
      z > 0.16 && z < 0.48 && sa > 0.25 ? mix3(c, grizzle, 0.52) : z > 0.30 && z < 0.56 && sa < -0.45 && Math.abs(x) < 0.14 ? mix3(c, light, 0.65) : c
    );
    b.loft([
      rg(0.72, -0.63, 0.19, 0.20, main, wB, { bump: 0.04 }), rg(0.74, -0.40, 0.31, 0.31, main, wB, { slab: 0.14, bump: 0.045 }),
      rg(0.73, -0.04, 0.34, 0.34, main, wB, { yBias: 0.12, slab: 0.16, bump: 0.045 }),
      rg(0.80, 0.31, 0.34, 0.38, main, [[BI.body, 0.80], [BI.neck, 0.20]], { ridge: 0.042, bump: 0.045 }),
      rg(0.82, 0.50, 0.25, 0.255, main, [[BI.body, 0.28], [BI.neck, 0.72]], { bump: 0.040 }),
      rg(0.825, 0.64, 0.205, 0.195, main, [[BI.neck, 0.32], [BI.head, 0.68]], { bump: 0.025 }),
      rg(0.82, 0.76, 0.174, 0.164, main, wH), rg(0.788, 0.90, 0.100, 0.086, light, wH), rg(0.782, 1.01, 0.068, 0.056, light, wH),
    ], 20, mix3(main, dark, 0.45), dark, coat);
    // Broad rounded muscular grizzly shoulder hump & shaggy mantle
    b.blob(0, 1.06, 0.26, 0.23, 0.16, 0.25, mix3(main, grizzle, 0.45), [[BI.body, 0.82], [BI.neck, 0.18]], 14, 9, -0.14, 0, 0, 0.96, 0.055);
    b.blob(0, 1.01, 0.44, 0.18, 0.13, 0.18, mix3(main, dark, 0.25), [[BI.body, 0.35], [BI.neck, 0.65]], 12, 8, -0.18, 0, 0, 0.95, 0.05);
    b.blob(0, 0.792, 1.035, 0.050, 0.039, 0.030, noseCol, wH, 10, 6);
    b.loft([rg(0.735, 0.79, 0.084, 0.046, mix3(main, light, 0.4), wJ), rg(0.728, 0.95, 0.054, 0.032, light, wJ)], 12);
    for (const s of [-1, 1]) {
      b.blob(s * 0.142, 0.795, 0.685, 0.048, 0.068, 0.095, mix3(main, grizzle, 0.55), [[BI.head, 0.85], [BI.neck, 0.15]], 10, 6, 0, s * 0.32, 0, 0.95, 0.055);
      b.blob(s * 0.024, 0.795, 1.058, 0.011, 0.013, 0.008, [0.02, 0.02, 0.02], wH, 6, 4);
      b.eye(s, 0.108, 0.862, 0.838, 0.022, eyeCol, dark, wH);
      b.blob(s * 0.140, 0.985, 0.68, 0.056, 0.060, 0.034, dark, wH, 10, 6, -0.1, s * 0.25, -s * 0.15);
      b.blob(s * 0.136, 0.980, 0.700, 0.032, 0.036, 0.020, innerEar, wH, 8, 5, -0.1, s * 0.25, -s * 0.15);
      b.cone(s * 0.042, 0.766, 0.945, s * 0.042, 0.720, 0.955, 0.013, 0.003, ivory, ivory, wH, 5);
      b.cone(s * 0.032, 0.742, 0.920, s * 0.032, 0.775, 0.930, 0.010, 0.003, ivory, ivory, wJ, 5);
      b.leg(s, 0.225, 0.59, 0.35, 0.28, 0.015, 0.148, 0.104, 0.078, 0.20, 0.110, 0.074, main, main, dark, false, 'paw', 4);
      b.leg(s, 0.225, 0.61, -0.38, 0.29, -0.075, 0.158, 0.108, 0.078, 0.21, 0.110, 0.074, main, main, dark, true, 'paw', 4);
    }
    b.blob(0, 0.72, -0.65, 0.070, 0.064, 0.074, dark, wT, 8, 6);
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'boar') {
    const snoutPink: RGB3 = [0.54, 0.36, 0.34], eyeCol: RGB3 = cfg.eye ?? [0.76, 0.38, 0.14];
    const bp = quadBp([0, 0.44, 0.02], [0, 0.48, 0.34], [0, 0.46, 0.50], [0, 0.39, 0.58], [0, 0.48, -0.46], [0.148, 0.36, 0.26], [0.17, 0.272], [0.138, 0.36, -0.28], [0.18, -0.342]);
    const coat: CoatFn = (_x, _y, z, sa, _ca, _t, c) => (sa > -0.25 && sa < 0.35 && Math.sin(z * 18) > 0.2 ? mix3(c, light, 0.32) : c);
    b.loft([
      rg(0.46, -0.48, 0.12, 0.13, main, wB, { slab: 0.16 }), rg(0.47, -0.28, 0.20, 0.21, main, wB, { ridge: 0.05, slab: 0.18 }),
      rg(0.48, 0.02, 0.22, 0.24, main, wB, { ridge: 0.08, slab: 0.20 }),
      rg(0.51, 0.28, 0.24, 0.26, main, [[BI.body, 0.76], [BI.neck, 0.24]], { ridge: 0.11, slab: 0.16, bump: 0.04 }),
      rg(0.48, 0.45, 0.178, 0.182, main, [[BI.neck, 0.44], [BI.head, 0.56]], { ridge: 0.06 }),
      rg(0.45, 0.61, 0.128, 0.122, main, wH), rg(0.41, 0.76, 0.074, 0.068, mix3(main, dark, 0.32), wH), rg(0.395, 0.86, 0.058, 0.054, snoutPink, wH),
    ], 18, light, dark, coat);
    for (let i = 0; i < 7; i++) {
      const bz = -0.34 + i * 0.12, by = 0.64 + (i >= 3 && i <= 5 ? 0.11 : i === 6 ? 0.06 : 0.02);
      b.cone(0, by, bz, 0, by + 0.115, bz - 0.08, 0.036, 0.006, dark, mix3(dark, light, 0.35), [[BI.body, i < 5 ? 1 : 0.5], [BI.neck, i < 5 ? 0 : 0.5]], 5, 0.42);
    }
    b.blob(0, 0.395, 0.875, 0.060, 0.052, 0.020, snoutPink, wH, 10, 6);
    b.loft([rg(0.365, 0.58, 0.072, 0.036, dark, wJ), rg(0.355, 0.77, 0.044, 0.026, dark, wJ)], 10);
    for (const s of [-1, 1]) {
      b.blob(s * 0.021, 0.398, 0.892, 0.011, 0.013, 0.009, noseCol, wH, 6, 4);
      b.blob(s * 0.128, 0.425, 0.56, 0.042, 0.056, 0.072, mix3(main, light, 0.35), wH, 8, 5, 0, s * 0.25, 0, 0.94, 0.08);
      b.chain([[s * 0.055, 0.372, 0.71, 0.022, ivory], [s * 0.112, 0.418, 0.765, 0.015, ivory], [s * 0.130, 0.520, 0.775, 0.003, ivory]], [[BI.jaw, 0.5], [BI.head, 0.5]], 6);
      b.eye(s, 0.095, 0.488, 0.628, 0.015, eyeCol, dark, wH);
      b.ear(s, 0.102, 0.56, 0.49, 0.172, 0.68, 0.44, 0.050, 0.010, dark, innerEar, wH, 0.48);
      b.leg(s, 0.148, 0.36, 0.26, 0.17, 0.012, 0.074, 0.044, 0.030, 0.072, 0.038, 0.038, main, dark, hoofCol, false, 'hoof');
      b.leg(s, 0.138, 0.36, -0.28, 0.18, -0.062, 0.080, 0.044, 0.030, 0.072, 0.038, 0.038, main, dark, hoofCol, true, 'hoof');
    }
    b.cone(0, 0.48, -0.46, 0, 0.33, -0.63, 0.020, 0.011, dark, dark, wT, 6);
    b.blob(0, 0.31, -0.65, 0.032, 0.042, 0.032, dark, wT, 8, 5, 0, 0, 0, 0.94, 0.08);
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'squirrel') {
    const bp = quadBp([0, 0.18, -0.01], [0, 0.21, 0.15], [0, 0.235, 0.24], [0, 0.195, 0.30], [0, 0.18, -0.19], [0.068, 0.15, 0.12], [0.075, 0.130], [0.084, 0.165, -0.12], [0.082, -0.146]);
    b.loft([
      rg(0.17, -0.21, 0.078, 0.080, main, wB), rg(0.215, -0.07, 0.108, 0.114, main, wB, { slab: 0.12 }),
      rg(0.205, 0.09, 0.096, 0.100, main, [[BI.body, 0.85], [BI.neck, 0.15]]), rg(0.22, 0.18, 0.078, 0.082, main, [[BI.neck, 0.60], [BI.head, 0.40]]),
      rg(0.242, 0.255, 0.084, 0.080, main, wH), rg(0.225, 0.33, 0.046, 0.042, mix3(main, light, 0.38), wH), rg(0.218, 0.368, 0.022, 0.020, dark, wH),
    ], 16, light, dark);
    b.blob(0, 0.220, 0.380, 0.015, 0.013, 0.011, noseCol, wH, 8, 5);
    b.blob(0, 0.195, 0.305, 0.036, 0.018, 0.044, light, wJ, 8, 5);
    for (const s of [-1, 1]) {
      b.eye(s, 0.056, 0.256, 0.296, 0.017, [0.10, 0.06, 0.04], dark, wH);
      b.ear(s, 0.048, 0.295, 0.235, 0.064, 0.358, 0.218, 0.027, 0.008, main, innerEar, wH, 0.56);
      b.cone(s * 0.064, 0.352, 0.218, s * 0.070, 0.392, 0.210, 0.011, 0.003, dark, dark, wH, 5);
      b.leg(s, 0.068, 0.15, 0.12, 0.075, 0.010, 0.032, 0.022, 0.015, 0.056, 0.024, 0.022, main, main, dark, false, 'paw', 3);
      b.leg(s, 0.084, 0.165, -0.12, 0.082, -0.026, 0.048, 0.026, 0.017, 0.072, 0.026, 0.024, main, main, dark, true, 'paw', 3);
    }
    for (const [y, z, rx, ry, rz, col] of [
      [0.21, -0.22, 0.068, 0.072, 0.078, main], [0.30, -0.285, 0.102, 0.112, 0.108, main],
      [0.40, -0.275, 0.122, 0.130, 0.122, mix3(main, dark, 0.20)], [0.47, -0.19, 0.120, 0.115, 0.132, main],
      [0.48, -0.075, 0.100, 0.090, 0.120, mix3(main, light, 0.28)], [0.43, 0.025, 0.064, 0.056, 0.080, light],
    ] as const) b.blob(0, y, z, rx, ry, rz, col, wT, 12, 7, 0.15, 0, 0, 0.96, 0.08);
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'rat') {
    const pink: RGB3 = [0.76, 0.52, 0.54], eyeCol: RGB3 = cfg.eye ?? [0.12, 0.07, 0.06], isPlague = eyeCol[1] > 0.5;
    const bp = quadBp([0, 0.21, -0.02], [0, 0.21, 0.24], [0, 0.20, 0.36], [0, 0.15, 0.43], [0, 0.19, -0.30], [0.086, 0.16, 0.16], [0.08, 0.170], [0.100, 0.17, -0.16], [0.082, -0.210]);
    b.loft([
      rg(0.20, -0.32, 0.080, 0.080, main, wB),
      rg(0.25, -0.16, 0.142, 0.144, main, wB, { ridge: isPlague ? 0.03 : 0.012, bump: isPlague ? 0.05 : 0.02 }),
      rg(0.245, 0.04, 0.130, 0.130, main, wB, { ridge: isPlague ? 0.032 : 0.012, bump: isPlague ? 0.05 : 0.02 }),
      rg(0.21, 0.22, 0.096, 0.094, main, [[BI.body, 0.45], [BI.neck, 0.55]]), rg(0.206, 0.35, 0.084, 0.076, main, [[BI.neck, 0.20], [BI.head, 0.80]]),
      rg(0.192, 0.46, 0.052, 0.044, mix3(main, dark, 0.2), wH), rg(0.180, 0.548, 0.022, 0.018, pink, wH),
    ], 16, light, dark);
    b.blob(0, 0.180, 0.562, 0.019, 0.015, 0.014, pink, wH, 8, 5);
    b.blob(0, 0.152, 0.445, 0.036, 0.018, 0.060, light, wJ, 8, 5);
    for (const s of [-1, 1]) {
      b.eye(s, 0.054, 0.232, 0.415, 0.015, eyeCol, dark, wH);
      b.blob(s * 0.076, 0.284, 0.335, 0.038, 0.042, 0.017, dark, wH, 8, 6, 0.1, s * 0.35, -s * 0.25);
      b.blob(s * 0.074, 0.282, 0.348, 0.026, 0.030, 0.012, pink, wH, 7, 5, 0.1, s * 0.35, -s * 0.25);
      b.cone(s * 0.010, 0.168, 0.515, s * 0.010, 0.136, 0.522, 0.007, 0.002, ivory, ivory, wH, 4);
      b.leg(s, 0.086, 0.16, 0.16, 0.08, 0.010, 0.038, 0.024, 0.017, 0.068, 0.024, 0.020, main, main, pink, false, 'paw', 3);
      b.leg(s, 0.100, 0.17, -0.16, 0.082, -0.050, 0.054, 0.028, 0.018, 0.076, 0.026, 0.022, main, main, pink, true, 'paw', 3);
    }
    const tailCoat: CoatFn = (_x, _y, z, _sa, _ca, _t, c) => (Math.sin(z * 62) > 0.25 ? mul3(c, 0.84) : c);
    b.loft([
      rg(0.19, -0.30, 0.028, 0.028, pink, [[BI.body, 0.3], [BI.tail, 0.7]]), rg(0.14, -0.48, 0.022, 0.022, pink, wT),
      rg(0.09, -0.68, 0.016, 0.016, mix3(pink, dark, 0.15), wT), rg(0.05, -0.86, 0.010, 0.010, pink, wT), rg(0.035, -0.99, 0.005, 0.005, pink, wT),
    ], 10, undefined, undefined, tailCoat);
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'deer') {
    const bone: RGB3 = [0.73, 0.64, 0.49], tipBone: RGB3 = [0.89, 0.84, 0.72], maneCol = mix3(dark, main, 0.28);
    const bp = quadBp([0, 0.76, 0.0], [0, 0.96, 0.36], [0, 1.16, 0.50], [0, 1.10, 0.58], [0, 0.78, -0.46], [0.114, 0.68, 0.27], [0.36, 0.284], [0.120, 0.70, -0.32], [0.37, -0.412]);
    const coat: CoatFn = (x, _y, z, sa, _ca, _t, c) => {
      if (z < -0.40 && sa < 0.45) return mix3(c, light, 0.82);
      if (z > -0.42 && z < 0.32 && sa > 0.72) return mix3(c, dark, 0.65);
      if (z > -0.32 && z < 0.16 && sa > 0.05 && sa < 0.62 && Math.sin(z * 22 + Math.abs(x) * 28) * Math.cos(sa * 14) > 0.68) return mix3(c, light, 0.48);
      return c;
    };
    b.loft([
      rg(0.78, -0.50, 0.114, 0.126, light, wB, { slab: 0.16 }), rg(0.80, -0.32, 0.184, 0.194, main, wB, { slab: 0.22 }),
      rg(0.77, -0.04, 0.156, 0.168, main, wB, { yBias: -0.16, slab: 0.26 }),
      rg(0.80, 0.24, 0.190, 0.224, main, [[BI.body, 0.84], [BI.neck, 0.16]], { keel: 0.22, ridge: 0.032, slab: 0.22 }),
      rg(0.92, 0.36, 0.126, 0.148, maneCol, [[BI.body, 0.24], [BI.neck, 0.76]], { keel: 0.28, bump: 0.045 }),
      rg(1.07, 0.44, 0.092, 0.100, main, [[BI.neck, 0.65], [BI.head, 0.35]]), rg(1.162, 0.515, 0.090, 0.090, main, wH),
      rg(1.148, 0.620, 0.068, 0.064, main, wH), rg(1.118, 0.728, 0.042, 0.040, mix3(main, dark, 0.32), wH), rg(1.112, 0.775, 0.031, 0.027, noseCol, wH),
    ], 20, light, dark, coat);
    for (let i = 0; i < 4; i++) b.cone(0, 0.78 + i * 0.065, 0.36 + i * 0.032, 0, 0.68 + i * 0.065, 0.43 + i * 0.032, 0.056, 0.012, maneCol, dark, [[BI.neck, 0.8], [BI.body, 0.2]], 6, 0.65);
    b.blob(0, 1.092, 0.640, 0.036, 0.022, 0.084, light, wJ, 8, 5);
    b.blob(0, 0.76, -0.53, 0.058, 0.086, 0.050, light, wT, 9, 6, 0.25, 0, 0);
    for (const s of [-1, 1]) {
      b.eye(s, 0.058, 1.172, 0.592, 0.017, [0.16, 0.10, 0.06], dark, wH);
      b.ear(s, 0.060, 1.215, 0.49, 0.175, 1.335, 0.435, 0.040, 0.008, main, innerEar, wH, 0.46);
      b.blob(s * 0.038, 1.225, 0.50, 0.030, 0.020, 0.030, dark, wH, 7, 5);
      b.chain([[s * 0.038, 1.23, 0.50, 0.027, bone], [s * 0.125, 1.37, 0.44, 0.022, bone], [s * 0.235, 1.53, 0.36, 0.017, bone], [s * 0.295, 1.69, 0.33, 0.005, tipBone]], wH, 7);
      b.chain([[s * 0.062, 1.27, 0.48, 0.015, bone], [s * 0.088, 1.33, 0.59, 0.010, bone], [s * 0.094, 1.41, 0.66, 0.004, tipBone]], wH, 6);
      b.chain([[s * 0.120, 1.36, 0.44, 0.014, bone], [s * 0.155, 1.44, 0.55, 0.009, bone], [s * 0.162, 1.54, 0.59, 0.004, tipBone]], wH, 6);
      b.chain([[s * 0.195, 1.47, 0.39, 0.014, bone], [s * 0.222, 1.58, 0.48, 0.009, bone], [s * 0.215, 1.68, 0.51, 0.004, tipBone]], wH, 6);
      b.cone(s * 0.235, 1.53, 0.36, s * 0.168, 1.68, 0.39, 0.013, 0.004, bone, tipBone, wH, 6);
      b.leg(s, 0.114, 0.68, 0.27, 0.36, 0.014, 0.058, 0.028, 0.018, 0.068, 0.028, 0.038, main, main, hoofCol, false, 'hoof');
      b.leg(s, 0.120, 0.70, -0.32, 0.37, -0.092, 0.074, 0.032, 0.019, 0.068, 0.028, 0.038, main, main, hoofCol, true, 'hoof');
    }
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'goat') {
    const horn: RGB3 = [0.24, 0.21, 0.18];
    const bp = quadBp([0, 0.58, 0.0], [0, 0.73, 0.31], [0, 0.86, 0.43], [0, 0.80, 0.51], [0, 0.60, -0.38], [0.110, 0.51, 0.24], [0.26, 0.252], [0.114, 0.52, -0.26], [0.27, -0.332]);
    const coat: CoatFn = (_x, _y, z, sa, _ca, _t, c) => (sa > 0.74 && z > -0.36 && z < 0.34 ? dark : z > 0.12 && z < 0.28 && sa < 0.25 ? mix3(c, dark, 0.55) : c);
    b.loft([
      rg(0.59, -0.41, 0.105, 0.116, main, wB, { slab: 0.16 }), rg(0.605, -0.24, 0.168, 0.172, main, wB, { slab: 0.20 }),
      rg(0.585, 0.02, 0.160, 0.166, main, wB, { ridge: 0.025, slab: 0.22 }),
      rg(0.615, 0.24, 0.168, 0.184, main, [[BI.body, 0.80], [BI.neck, 0.20]], { keel: 0.20, slab: 0.18 }),
      rg(0.735, 0.33, 0.114, 0.124, mix3(main, light, 0.25), [[BI.neck, 0.70], [BI.body, 0.30]], { bump: 0.035 }),
      rg(0.86, 0.43, 0.088, 0.088, main, wH), rg(0.84, 0.55, 0.056, 0.054, dark, wH), rg(0.825, 0.64, 0.036, 0.032, noseCol, wH),
    ], 18, light, dark, coat);
    b.blob(0, 0.798, 0.535, 0.036, 0.022, 0.068, dark, wJ, 8, 5);
    b.cone(0, 0.792, 0.56, 0, 0.675, 0.59, 0.032, 0.005, light, light, wJ, 6);
    b.cone(0, 0.61, -0.39, 0, 0.68, -0.49, 0.036, 0.012, dark, light, wT, 6);
    for (const s of [-1, 1]) {
      b.eye(s, 0.058, 0.875, 0.502, 0.014, [0.90, 0.74, 0.20], dark, wH, true);
      b.ear(s, 0.068, 0.892, 0.43, 0.162, 0.902, 0.40, 0.032, 0.008, main, innerEar, wH, 0.50);
      b.chain([[s * 0.034, 0.925, 0.45, 0.032, horn], [s * 0.066, 1.085, 0.41, 0.025, horn], [s * 0.112, 1.170, 0.27, 0.017, dark], [s * 0.140, 1.100, 0.12, 0.005, horn]], wH, 7, true);
      b.leg(s, 0.110, 0.51, 0.24, 0.26, 0.012, 0.050, 0.029, 0.020, 0.062, 0.028, 0.036, main, dark, hoofCol, false, 'hoof');
      b.leg(s, 0.114, 0.52, -0.26, 0.27, -0.072, 0.062, 0.032, 0.020, 0.062, 0.028, 0.036, main, dark, hoofCol, true, 'hoof');
    }
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'cow') {
    const muzzleCol: RGB3 = [0.64, 0.48, 0.46], mealy: RGB3 = [0.88, 0.82, 0.73], brass: RGB3 = [0.90, 0.72, 0.22], strap: RGB3 = [0.28, 0.16, 0.09];
    const bp = quadBp([0, 0.68, 0.0], [0, 0.74, 0.46], [0, 0.79, 0.66], [0, 0.70, 0.75], [0, 0.75, -0.57], [0.175, 0.58, 0.33], [0.27, 0.346], [0.180, 0.60, -0.37], [0.28, -0.465]);
    const coat: CoatFn = (x, _y, z, sa, _ca, _t, c) => {
      if (z > 0.65 && z < 0.85 && sa > 0.40 && Math.abs(x) < 0.058) return mealy;
      if (z > -0.54 && z < 0.44 && sa > 0.78) return mix3(c, dark, 0.62);
      if (z > -0.32 && z < 0.24) {
        const patch = Math.sin(z * 5.6 + 0.5) + Math.cos(x * 7.8) * 0.42 - sa * 1.10;
        if (patch > 0.55) return mix3(c, mealy, clamp((patch - 0.55) * 3.0, 0, 0.92));
      }
      return c;
    };
    b.loft([
      rg(0.73, -0.60, 0.175, 0.185, main, wB, { slab: 0.22 }), rg(0.75, -0.46, 0.255, 0.275, main, wB, { slab: 0.24 }),
      rg(0.74, -0.28, 0.278, 0.295, main, wB, { slab: 0.26, ridge: 0.015 }), rg(0.72, -0.06, 0.275, 0.295, main, wB, { slab: 0.26, yBias: 0.10 }),
      rg(0.73, 0.16, 0.295, 0.312, main, wB, { slab: 0.24, yBias: 0.12 }),
      rg(0.76, 0.35, 0.280, 0.310, main, [[BI.body, 0.80], [BI.neck, 0.20]], { ridge: 0.018, keel: 0.18, slab: 0.20 }),
      rg(0.77, 0.51, 0.190, 0.212, mix3(main, dark, 0.18), [[BI.body, 0.24], [BI.neck, 0.76]], { keel: 0.28, slab: 0.16 }),
      rg(0.795, 0.66, 0.152, 0.156, main, [[BI.neck, 0.24], [BI.head, 0.76]], { slab: 0.14 }),
      rg(0.766, 0.80, 0.114, 0.110, main, wH, { slab: 0.14 }), rg(0.736, 0.885, 0.100, 0.086, mealy, wH), rg(0.726, 0.935, 0.090, 0.074, muzzleCol, wH),
    ], 22, light, dark, coat);
    b.loft([
      rg(0.52, 0.28, 0.060, 0.065, light, [[BI.body, 0.8], [BI.neck, 0.2]]),
      rg(0.52, 0.44, 0.052, 0.092, mix3(main, light, 0.55), [[BI.neck, 0.85], [BI.body, 0.15]]),
      rg(0.60, 0.60, 0.036, 0.065, mix3(main, light, 0.40), [[BI.neck, 0.6], [BI.head, 0.4]]),
    ], 12);
    b.blob(0, 0.41, -0.22, 0.112, 0.074, 0.125, [0.90, 0.74, 0.70], wB, 10, 6);
    for (const [tx, tz] of [[-0.045, -0.26], [0.045, -0.26], [-0.045, -0.18], [0.045, -0.18]] as const) b.cone(tx, 0.36, tz, tx, 0.315, tz, 0.014, 0.008, [0.86, 0.66, 0.64], [0.80, 0.58, 0.56], wB, 5);
    b.blob(0, 0.688, 0.80, 0.076, 0.038, 0.108, mealy, wJ, 8, 5);
    b.loft([rg(0.76, 0.47, 0.198, 0.218, strap, [[BI.neck, 1]], { keel: 0.26, slab: 0.14 }), rg(0.77, 0.535, 0.194, 0.214, strap, [[BI.neck, 1]], { keel: 0.26, slab: 0.14 })], 16);
    b.blob(0, 0.53, 0.515, 0.030, 0.024, 0.022, brass, [[BI.neck, 1]], 8, 5);
    b.cone(0, 0.52, 0.525, 0, 0.41, 0.535, 0.028, 0.050, brass, mul3(brass, 0.85), [[BI.neck, 1]], 10);
    b.blob(0, 0.405, 0.535, 0.020, 0.022, 0.020, noseCol, [[BI.neck, 1]], 6, 4);
    for (const s of [-1, 1]) {
      b.blob(s * 0.034, 0.728, 0.946, 0.015, 0.017, 0.011, noseCol, wH, 6, 4);
      b.eye(s, 0.100, 0.812, 0.755, 0.019, [0.16, 0.11, 0.07], dark, wH);
      b.ear(s, 0.115, 0.840, 0.67, 0.255, 0.815, 0.658, 0.046, 0.012, main, innerEar, wH, 0.45);
      b.chain([[s * 0.090, 0.875, 0.675, 0.035, ivory], [s * 0.210, 0.885, 0.725, 0.025, ivory], [s * 0.295, 0.955, 0.785, 0.015, mix3(ivory, dark, 0.45)], [s * 0.280, 1.045, 0.820, 0.005, dark]], wH, 7);
      b.leg(s, 0.175, 0.58, 0.33, 0.27, 0.016, 0.098, 0.048, 0.034, 0.088, 0.050, 0.048, main, mix3(main, dark, 0.25), hoofCol, false, 'hoof');
      b.leg(s, 0.180, 0.60, -0.37, 0.28, -0.095, 0.116, 0.052, 0.035, 0.088, 0.050, 0.048, main, mix3(main, dark, 0.25), hoofCol, true, 'hoof');
    }
    b.cone(0, 0.75, -0.57, 0, 0.28, -0.68, 0.030, 0.015, main, dark, wT, 7);
    b.blob(0, 0.23, -0.69, 0.042, 0.068, 0.042, dark, wT, 9, 6, 0, 0, 0, 0.92, 0.08);
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'dog') {
    const collarCol: RGB3 = [0.34, 0.19, 0.10], brass: RGB3 = [0.88, 0.70, 0.22], steel: RGB3 = [0.76, 0.80, 0.86], earCol = mix3(main, dark, 0.62);
    const bp = quadBp([0, 0.56, 0.0], [0, 0.67, 0.32], [0, 0.78, 0.50], [0, 0.70, 0.60], [0, 0.58, -0.40], [0.122, 0.50, 0.27], [0.25, 0.284], [0.126, 0.51, -0.28], [0.26, -0.360]);
    const coat: CoatFn = (_x, _y, z, sa, _ca, _t, c) => ((z > -0.24 && z < 0.12 && sa > 0.35) || (z > 0.44 && z < 0.62 && sa > 0.35) ? mix3(c, dark, 0.36) : c);
    b.loft([
      rg(0.56, -0.44, 0.118, 0.122, main, wB, { bump: 0.03 }), rg(0.585, -0.28, 0.188, 0.188, main, wB, { slab: 0.14, bump: 0.035 }),
      rg(0.575, -0.02, 0.174, 0.178, main, wB, { slab: 0.18, bump: 0.035 }),
      rg(0.605, 0.23, 0.218, 0.232, light, [[BI.body, 0.80], [BI.neck, 0.20]], { keel: 0.20, bump: 0.055 }),
      rg(0.685, 0.36, 0.186, 0.192, light, [[BI.body, 0.30], [BI.neck, 0.70]], { bump: 0.055 }),
      rg(0.785, 0.49, 0.148, 0.142, main, [[BI.neck, 0.20], [BI.head, 0.80]]), rg(0.790, 0.585, 0.132, 0.124, main, wH),
      rg(0.746, 0.665, 0.080, 0.068, light, wH), rg(0.738, 0.768, 0.058, 0.048, light, wH),
    ], 18, light, main, coat);
    b.blob(0, 0.746, 0.786, 0.032, 0.025, 0.020, noseCol, wH, 8, 6);
    b.blob(0, 0.700, 0.670, 0.056, 0.028, 0.088, light, wJ, 8, 5);
    b.loft([rg(0.66, 0.34, 0.192, 0.196, collarCol, [[BI.neck, 1]]), rg(0.695, 0.395, 0.184, 0.188, collarCol, [[BI.neck, 1]])], 16);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.52, sx = Math.cos(a), sy = Math.sin(a);
      b.cone(sx * 0.185, 0.678 + sy * 0.190, 0.368, sx * 0.228, 0.678 + sy * 0.232, 0.372, 0.016, 0.004, steel, steel, [[BI.neck, 1]], 5);
    }
    b.blob(0, 0.515, 0.435, 0.028, 0.030, 0.018, brass, [[BI.neck, 1]], 8, 5);
    for (const s of [-1, 1]) {
      b.eye(s, 0.074, 0.810, 0.632, 0.017, [0.22, 0.14, 0.08], earCol, wH);
      b.blob(s * 0.142, 0.738, 0.542, 0.034, 0.102, 0.062, earCol, wH, 9, 6, 0.18, 0, -s * 0.16);
      b.leg(s, 0.122, 0.50, 0.27, 0.25, 0.014, 0.068, 0.042, 0.030, 0.098, 0.046, 0.042, light, light, main, false, 'paw', 4);
      b.leg(s, 0.126, 0.51, -0.28, 0.26, -0.080, 0.080, 0.044, 0.030, 0.098, 0.046, 0.042, light, light, main, true, 'paw', 4);
    }
    b.loft([
      rg(0.58, -0.40, 0.058, 0.058, light, [[BI.body, 0.25], [BI.tail, 0.75]]), rg(0.55, -0.56, 0.084, 0.088, light, wT, { bump: 0.07 }),
      rg(0.59, -0.72, 0.078, 0.082, main, wT, { bump: 0.07 }), rg(0.67, -0.83, 0.044, 0.046, light, wT),
    ], 12, light, main);
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  // Pyrenean Sheep: sculpted curly fleece, woolly poll, dark Pyrenean face, hollowed ears & cloven hooves
  const underWool = mix3(main, [0.72, 0.67, 0.60], 0.55);
  const bp = quadBp([0, 0.48, 0.0], [0, 0.56, 0.30], [0, 0.61, 0.46], [0, 0.55, 0.56], [0, 0.48, -0.37], [0.120, 0.38, 0.21], [0.18, 0.222], [0.122, 0.38, -0.22], [0.19, -0.276]);
  b.loft([
    rg(0.49, -0.41, 0.118, 0.122, main, wB, { bump: 0.045 }), rg(0.515, -0.29, 0.210, 0.206, main, wB, { bump: 0.062 }),
    rg(0.515, -0.11, 0.236, 0.228, light, wB, { yBias: 0.10, bump: 0.068 }), rg(0.505, 0.08, 0.234, 0.230, light, wB, { yBias: 0.15, bump: 0.068 }),
    rg(0.525, 0.24, 0.208, 0.214, main, [[BI.body, 0.72], [BI.neck, 0.28]], { yBias: 0.18, bump: 0.058 }),
    rg(0.575, 0.35, 0.146, 0.154, light, [[BI.body, 0.20], [BI.neck, 0.80]], { bump: 0.050 }),
    rg(0.615, 0.43, 0.100, 0.104, light, [[BI.neck, 0.42], [BI.head, 0.58]], { bump: 0.040 }),
  ], 22, underWool, light);
  b.blob(0, 0.688, 0.468, 0.082, 0.056, 0.082, light, wH, 12, 8, -0.15, 0, 0, 0.98, 0.09);
  // Sculpted billowing wool fleece tufts blended cleanly over back, chest & flanks
  for (const [fx, fy, fz, rx, ry, rz, col] of [
    [0, 0.66, -0.18, 0.18, 0.11, 0.16, light], [0, 0.67, 0.06, 0.19, 0.12, 0.17, light], [0, 0.62, 0.26, 0.16, 0.11, 0.14, main],
    [0, 0.44, 0.32, 0.15, 0.12, 0.13, light], [0.16, 0.52, -0.14, 0.12, 0.13, 0.16, light], [-0.16, 0.52, -0.14, 0.12, 0.13, 0.16, light],
    [0.16, 0.51, 0.11, 0.12, 0.13, 0.16, main], [-0.16, 0.51, 0.11, 0.12, 0.13, 0.16, main],
  ] as const) b.blob(fx, fy, fz, rx, ry, rz, col, wB, 11, 7, 0, 0, 0, 0.98, 0.11);
  b.loft([rg(0.605, 0.41, 0.084, 0.082, dark, wH), rg(0.600, 0.51, 0.072, 0.072, dark, wH), rg(0.575, 0.615, 0.050, 0.048, dark, wH), rg(0.558, 0.685, 0.036, 0.032, noseCol, wH)], 14);
  b.blob(0, 0.542, 0.60, 0.038, 0.022, 0.068, dark, wJ, 8, 5);
  for (const s of [-1, 1]) {
    b.eye(s, 0.060, 0.614, 0.548, 0.014, [0.76, 0.64, 0.26], dark, wH, true);
    b.ear(s, 0.064, 0.630, 0.465, 0.165, 0.572, 0.455, 0.036, 0.010, dark, innerEar, wH, 0.50);
    b.leg(s, 0.120, 0.38, 0.21, 0.18, 0.012, 0.064, 0.028, 0.020, 0.060, 0.030, 0.036, main, dark, hoofCol, false, 'hoof');
    b.leg(s, 0.122, 0.38, -0.22, 0.19, -0.056, 0.070, 0.029, 0.020, 0.060, 0.030, 0.036, main, dark, hoofCol, true, 'hoof');
  }
  b.loft([rg(0.48, -0.36, 0.062, 0.060, main, [[BI.body, 0.35], [BI.tail, 0.65]], { bump: 0.045 }), rg(0.42, -0.45, 0.056, 0.054, light, wT, { bump: 0.045 }), rg(0.35, -0.49, 0.034, 0.032, main, wT)], 12);
  return { geometry: b.finalize(), ...makeRig(bp) };
}

const SPIDER_BONES = ['root', 'body', 'abdomen', 'head', 'l1', 'l1b', 'l2', 'l2b', 'l3', 'l3b', 'l4', 'l4b', 'r1', 'r1b', 'r2', 'r2b', 'r3', 'r3b', 'r4', 'r4b'] as const;
const SBI: Record<string, number> = Object.fromEntries(SPIDER_BONES.map((n, i) => [n, i]));
const SPIDER_PARENTS: Record<string, string | null> = {
  root: null, body: 'root', abdomen: 'body', head: 'body',
  l1: 'body', l1b: 'l1', l2: 'body', l2b: 'l2', l3: 'body', l3b: 'l3', l4: 'body', l4b: 'l4',
  r1: 'body', r1b: 'r1', r2: 'body', r2b: 'r2', r3: 'body', r3b: 'r3', r4: 'body', r4b: 'r4',
};

function makeSpiderRig(abs: Record<string, V3>) {
  const bones: THREE.Bone[] = [], boneMap: Record<string, THREE.Bone> = {}, rest: Record<string, THREE.Vector3> = {};
  for (const name of SPIDER_BONES) { const bn = new THREE.Bone(); bn.name = name; bones.push(bn); boneMap[name] = bn; }
  for (const name of SPIDER_BONES) {
    const pn = SPIDER_PARENTS[name], a = abs[name] ?? [0, 0, 0], pa = pn ? (abs[pn] ?? [0, 0, 0]) : [0, 0, 0];
    boneMap[name].position.set(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]); rest[name] = boneMap[name].position.clone();
    if (pn) boneMap[pn].add(boneMap[name]);
  }
  return { bones, boneMap, rest };
}

export function buildProceduralSpider(cfg: SpiderPresetConfig): BuiltAnimal {
  const ck = JSON.stringify(cfg), hit = spiderGeoCache.get(ck);
  if (hit) return { geometry: hit.geometry, ...makeSpiderRig(hit.abs) };
  const b = new AnimalMeshBuilder();
  const main: RGB3 = cfg.main, dark: RGB3 = cfg.dark, mark: RGB3 = cfg.mark, eyeCol: RGB3 = cfg.eye, glint: RGB3 = [0.98, 0.98, 1.0];
  const bp: Record<string, V3> = { body: [0, 0.24, 0.10], abdomen: [0, 0.25, -0.06], head: [0, 0.24, 0.24] };
  const wA: WList = [[SBI.abdomen, 1]], wHd: WList = [[SBI.head, 1]];
  b.blob(0, 0.24, 0.10, 0.162, 0.095, 0.192, main, [[SBI.body, 1]], 14, 9);
  b.blob(0, 0.295, 0.175, 0.098, 0.055, 0.095, mix3(main, dark, 0.35), [[SBI.body, 0.4], [SBI.head, 0.6]], 10, 6);
  b.blob(0, 0.245, -0.06, 0.056, 0.048, 0.066, dark, [[SBI.body, 0.5], [SBI.abdomen, 0.5]], 8, 6);
  b.blob(0, 0.305, -0.31, 0.238, 0.205, 0.278, dark, wA, 16, 11, 0.12, 0, 0);
  b.blob(0, 0.495, -0.24, 0.068, 0.025, 0.088, mark, wA, 10, 6);
  b.blob(0, 0.482, -0.37, 0.080, 0.025, 0.066, mark, wA, 10, 6);
  b.blob(0, 0.445, -0.47, 0.046, 0.022, 0.048, mark, wA, 8, 5);
  for (const s of [-1, 1]) {
    b.blob(s * 0.135, 0.435, -0.29, 0.036, 0.022, 0.052, mark, wA, 8, 5, 0, 0, -s * 0.45);
    b.cone(s * 0.038, 0.24, -0.55, s * 0.056, 0.205, -0.63, 0.020, 0.006, dark, main, wA, 6);
    for (const [ex, ey, ez, er] of [[0.032, 0.282, 0.285, 0.022], [0.070, 0.272, 0.264, 0.015], [0.048, 0.312, 0.252, 0.012], [0.090, 0.295, 0.224, 0.011]] as const) {
      b.blob(s * ex, ey, ez, er, er, er * 0.92, eyeCol, wHd, 7, 5);
      b.blob(s * (ex + er * 0.25), ey + er * 0.35, ez + er * 0.72, er * 0.28, er * 0.28, er * 0.22, glint, wHd, 5, 4);
    }
    b.cone(s * 0.046, 0.23, 0.275, s * 0.042, 0.165, 0.315, 0.028, 0.016, main, dark, wHd, 6);
    b.cone(s * 0.042, 0.165, 0.315, s * 0.024, 0.120, 0.305, 0.014, 0.004, dark, [0.10, 0.05, 0.07], wHd, 5);
    b.cone(s * 0.095, 0.225, 0.235, s * 0.150, 0.268, 0.360, 0.024, 0.016, main, mark, wHd, 6);
    b.cone(s * 0.150, 0.268, 0.360, s * 0.125, 0.148, 0.435, 0.016, 0.008, dark, main, wHd, 6);
  }
  const fanAngles = [0.74, 0.25, -0.25, -0.78], zCoxas = [0.18, 0.11, 0.04, -0.03], reachMult = [1.10, 0.98, 0.96, 1.14];
  for (let i = 0; i < 4; i++) {
    const ang = fanAngles[i], ca = Math.cos(ang), sa = Math.sin(ang), rm = reachMult[i], zc = zCoxas[i];
    for (const s of [1, -1]) {
      const upName = `${s > 0 ? 'l' : 'r'}${i + 1}`, loName = `${upName}b`;
      const cx = s * 0.128, cy = 0.23, cz = zc;
      const kx = cx + s * ca * 0.28 * rm, ky = 0.46 + (i === 0 || i === 3 ? 0.035 : 0), kz = cz + sa * 0.28 * rm;
      const fx = cx + s * ca * 0.56 * rm, fy = 0.004, fz = cz + sa * 0.56 * rm;
      bp[upName] = [cx, cy, cz]; bp[loName] = [kx, ky, kz];
      const uBi = SBI[upName], lBi = SBI[loName];
      b.cone(cx, cy, cz, kx, ky, kz, 0.034, 0.024, main, dark, [[uBi, 1]], 7);
      b.blob(kx, ky, kz, 0.030, 0.030, 0.030, mark, [[uBi, 0.5], [lBi, 0.5]], 7, 5);
      const mx = (kx + fx) * 0.52, my = ky * 0.50, mz = (kz + fz) * 0.52;
      b.cone(kx, ky, kz, mx, my, mz, 0.024, 0.017, dark, main, [[lBi, 1]], 7);
      b.blob(mx, my, mz, 0.020, 0.020, 0.020, dark, [[lBi, 1]], 6, 4);
      b.cone(mx, my, mz, fx, fy, fz, 0.017, 0.005, main, dark, [[lBi, 1]], 6);
    }
  }
  const abs: Record<string, V3> = { root: [0, 0, 0], ...bp }, geometry = b.finalize();
  geometry.userData.shared = true; spiderGeoCache.set(ck, { geometry, abs });
  return { geometry, ...makeSpiderRig(abs) };
}
