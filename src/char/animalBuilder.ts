import * as THREE from 'three';
import type { QuadrupedPresetConfig } from './characterActor';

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
const srgb = (c: RGB3): RGB3 => {
  const f = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return [f(c[0]), f(c[1]), f(c[2])];
};

type WList = Array<[number, number]>;
interface RingSpec { c: [number, number, number]; rx: number; ry: number; col: RGB3; w: WList; yBias?: number; ridge?: number; bump?: number; }

class AnimalMeshBuilder {
  private pos: number[] = []; private col: number[] = []; private si: number[] = []; private sw: number[] = []; private idx: number[] = [];

  private pushV(x: number, y: number, z: number, c: RGB3, w: WList, ao = 1): number {
    const id = this.pos.length / 3;
    const n = 0.95 + 0.05 * Math.sin(x * 37 + y * 29 + z * 23);
    const lc = srgb(mul3(c, ao * n));
    this.pos.push(x, y, z); this.col.push(lc[0], lc[1], lc[2]);
    let tot = 0;
    for (let k = 0; k < w.length && k < 4; k++) tot += w[k][1];
    for (let k = 0; k < 4; k++) {
      if (k < w.length && tot > 0) { this.si.push(w[k][0]); this.sw.push(w[k][1] / tot); }
      else { this.si.push(k === 0 ? BI.body : 0); this.sw.push(k === 0 && tot <= 0 ? 1 : 0); }
    }
    return id;
  }

  /** Smooth lofted tube along spine (Z-aligned horizontal body/neck/head/tail) with twist-free right=(1,0,0) frame. */
  public loft(rings: RingSpec[], segs = 16, bellyCol?: RGB3, backCol?: RGB3): void {
    const cap0 = rings[0], cap1 = rings[rings.length - 1];
    const vStart = this.pushV(cap0.c[0], cap0.c[1], cap0.c[2], cap0.col, cap0.w, 0.90);
    const ringBase = this.pos.length / 3;
    for (let r = 0; r < rings.length; r++) {
      const rg = rings[r], prev = rings[Math.max(0, r - 1)], next = rings[Math.min(rings.length - 1, r + 1)];
      let ty = next.c[1] - prev.c[1], tz = next.c[2] - prev.c[2];
      const tl = Math.hypot(ty, tz) || 1;
      ty /= tl; tz /= tl;
      // Consistent twist-free cross-section: X is always lateral right, U is perpendicular to spine in YZ plane (always +Y upward!)
      const signZ = tz >= 0 ? 1 : -1;
      const uy = tz * signZ, uz = -ty * signZ;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        let radX = rg.rx, radY = rg.ry;
        if (rg.yBias && sa < 0) radY *= 1 + rg.yBias * (-sa);
        if (rg.ridge && sa > 0.35) radY += rg.ridge * Math.pow((sa - 0.35) / 0.65, 2);
        if (rg.bump) {
          const b = 1 + rg.bump * (Math.sin(a * 5 + r * 2.1) * 0.55 + Math.cos(a * 3 - r * 1.7) * 0.45);
          radX *= b; radY *= b;
        }
        const px = rg.c[0] + ca * radX, py = rg.c[1] + uy * sa * radY, pz = rg.c[2] + uz * sa * radY;
        let c = rg.col;
        if (bellyCol && sa < -0.12) c = mix3(c, bellyCol, clamp((-sa - 0.12) / 0.88, 0, 1));
        else if (backCol && sa > 0.22) c = mix3(c, backCol, clamp((sa - 0.22) / 0.78, 0, 1));
        this.pushV(px, py, pz, c, rg.w, 0.82 + 0.18 * clamp(sa * 0.5 + 0.55, 0, 1));
      }
    }
    const vEnd = this.pushV(cap1.c[0], cap1.c[1], cap1.c[2], cap1.col, cap1.w, 0.92);
    const flip = rings[rings.length - 1].c[2] < rings[0].c[2];
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs, last = ringBase + (rings.length - 1) * segs;
      if (flip) { this.idx.push(vStart, ringBase + s, ringBase + s2, vEnd, last + s2, last + s); }
      else { this.idx.push(vStart, ringBase + s2, ringBase + s, vEnd, last + s, last + s2); }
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

  /** Twist-free vertical limb loft: cross-sections ALWAYS stay strictly horizontal (X, Z) so knees/hocks NEVER pinch! */
  public leg(
    x: number, hipY: number, z: number, kneeY: number, kneeZOff: number,
    rTop: number, rKnee: number, rAnkle: number, pawLen: number, pawW: number, pawH: number,
    upBone: number, loBone: number, topCol: RGB3, loCol: RGB3, footCol: RGB3, claws = 0
  ): void {
    const segs = 12;
    const rings: Array<{ y: number; cz: number; rx: number; rz: number; col: RGB3; w: WList }> = [
      { y: hipY + rTop * 0.55, cz: z, rx: rTop * 1.05, rz: rTop * 1.18, col: topCol, w: [[BI.body, 0.72], [upBone, 0.28]] },
      { y: hipY + rTop * 0.05, cz: z + kneeZOff * 0.15, rx: rTop * 0.94, rz: rTop * 1.08, col: topCol, w: [[BI.body, 0.35], [upBone, 0.65]] },
      { y: (hipY + kneeY) * 0.52, cz: z + kneeZOff * 0.58, rx: (rTop + rKnee) * 0.48, rz: (rTop + rKnee) * 0.54, col: topCol, w: [[upBone, 1]] },
      { y: kneeY, cz: z + kneeZOff, rx: rKnee, rz: rKnee * 1.08, col: mix3(topCol, loCol, 0.5), w: [[upBone, 0.45], [loBone, 0.55]] },
      { y: (kneeY + pawH) * 0.54, cz: z + kneeZOff * 0.45, rx: (rKnee + rAnkle) * 0.48, rz: (rKnee + rAnkle) * 0.50, col: loCol, w: [[loBone, 1]] },
      { y: pawH * 0.90, cz: z + pawLen * 0.10, rx: rAnkle, rz: rAnkle * 1.05, col: footCol, w: [[loBone, 1]] },
      { y: 0.004, cz: z + pawLen * 0.14, rx: rAnkle * 0.95, rz: rAnkle * 1.0, col: footCol, w: [[loBone, 1]] },
    ];
    const vTop = this.pushV(x, rings[0].y + rTop * 0.25, z, topCol, rings[0].w, 0.92);
    const base = this.pos.length / 3;
    for (let r = 0; r < rings.length; r++) {
      const rg = rings[r], ao = 0.84 + 0.14 * (1 - r / rings.length);
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        this.pushV(x + Math.cos(a) * rg.rx, rg.y, rg.cz + Math.sin(a) * rg.rz, rg.col, rg.w, ao);
      }
    }
    const vBot = this.pushV(x, 0.0, z + pawLen * 0.14, footCol, [[loBone, 1]], 0.78);
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs, last = base + (rings.length - 1) * segs;
      this.idx.push(vTop, base + s2, base + s, vBot, last + s, last + s2);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const a0 = base + r * segs, b0 = a0 + segs;
      for (let s = 0; s < segs; s++) {
        const s2 = (s + 1) % segs;
        this.idx.push(a0 + s, a0 + s2, b0 + s, a0 + s2, b0 + s2, b0 + s);
      }
    }
    // Sculpted paw or hoof flush on y = 0
    this.blob(x, pawH * 0.48, z + pawLen * 0.36, pawW, pawH * 0.50, pawLen * 0.62, footCol, [[loBone, 1]], 10, 6);
    if (claws > 0) {
      const ivory: RGB3 = [0.85, 0.80, 0.70];
      for (let c = 0; c < claws; c++) {
        const cx = x + (c - (claws - 1) * 0.5) * (pawW * 0.44);
        this.cone(cx, pawH * 0.32, z + pawLen * 0.76, cx, 0.015, z + pawLen * 1.12, 0.013, 0.004, ivory, ivory, [[loBone, 1]], 5);
      }
    }
  }

  public blob(
    cx: number, cy: number, cz: number, rx: number, ry: number, rz: number,
    col: RGB3, w: WList, segU = 12, segV = 8, rotX = 0, rotY = 0, rotZ = 0, aoBase = 0.96, bump = 0
  ): void {
    const e = new THREE.Euler(rotX, rotY, rotZ), v = new THREE.Vector3(), base = this.pos.length / 3;
    for (let j = 0; j <= segV; j++) {
      const phi = (j / segV) * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi);
      for (let i = 0; i < segU; i++) {
        const th = (i / segU) * Math.PI * 2;
        const b = bump ? 1 + bump * (Math.sin(th * 4 + phi * 5) * 0.5 + Math.cos(th * 3 - phi * 3) * 0.5) : 1;
        v.set(Math.cos(th) * sp * rx * b, cp * ry * b, Math.sin(th) * sp * rz * b).applyEuler(e);
        this.pushV(cx + v.x, cy + v.y, cz + v.z, col, w, aoBase * (0.85 + 0.15 * (cp * 0.5 + 0.5)));
      }
    }
    for (let j = 0; j < segV; j++) for (let i = 0; i < segU; i++) {
      const i2 = (i + 1) % segU, a = base + j * segU + i, b = base + j * segU + i2, c = base + (j + 1) * segU + i, d = base + (j + 1) * segU + i2;
      this.idx.push(a, c, b, b, c, d);
    }
  }

  public cone(
    x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    r0: number, r1: number, col0: RGB3, col1: RGB3, w: WList, segs = 7, flatX = 1
  ): void {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len, ty = dy / len, tz = dz / len;
    const ax = Math.abs(ty) > 0.92 ? 1 : 0, ay = Math.abs(ty) > 0.92 ? 0 : 1, az = 0;
    let ux = ay * tz - az * ty, uy = az * tx - ax * tz, uz = ax * ty - ay * tx;
    const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
    const rings = 4, base = this.pos.length / 3;
    for (let r = 0; r <= rings; r++) {
      const t = r / rings, rad = r0 + (r1 - r0) * t, c = mix3(col0, col1, t);
      const px = x0 + dx * t, py = y0 + dy * t, pz = z0 + dz * t;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2, ca = Math.cos(a) * flatX, sa = Math.sin(a);
        this.pushV(px + (ux * ca + vx * sa) * rad, py + (uy * ca + vy * sa) * rad, pz + (uz * ca + vz * sa) * rad, c, w, 0.90 + 0.10 * t);
      }
    }
    const tip = this.pushV(x1, y1, z1, col1, w, 0.98);
    for (let r = 0; r < rings; r++) {
      const a0 = base + r * segs, b0 = a0 + segs;
      for (let s = 0; s < segs; s++) { const s2 = (s + 1) % segs; this.idx.push(a0 + s, b0 + s, a0 + s2, a0 + s2, b0 + s, b0 + s2); }
    }
    const last = base + rings * segs;
    for (let s = 0; s < segs; s++) this.idx.push(last + s, tip, last + (s + 1) % segs);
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

function makeRig(bp: Record<string, [number, number, number]>): { bones: THREE.Bone[]; boneMap: Record<string, THREE.Bone>; rest: Record<string, THREE.Vector3> } {
  const abs: Record<string, [number, number, number]> = { root: [0, 0, 0], ...bp };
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
  const b = new AnimalMeshBuilder();
  const noseCol: RGB3 = [0.09, 0.08, 0.08], hoofCol: RGB3 = [0.14, 0.12, 0.11], ivory: RGB3 = [0.90, 0.85, 0.74];

  if (cfg.kind === 'wolf') {
    const main: RGB3 = [0.48, 0.47, 0.48], dark: RGB3 = [0.22, 0.22, 0.25], light: RGB3 = [0.78, 0.76, 0.72];
    const innerEar: RGB3 = [0.72, 0.60, 0.58], eyeCol: RGB3 = cfg.eye ?? [0.88, 0.64, 0.16];
    const bp: Record<string, [number, number, number]> = {
      body: [0, 0.62, 0.02], neck: [0, 0.72, 0.36], head: [0, 0.86, 0.56], jaw: [0, 0.81, 0.66], tail: [0, 0.64, -0.44],
      lf: [0.14, 0.56, 0.30], lf2: [0.14, 0.29, 0.28], rf: [-0.14, 0.56, 0.30], rf2: [-0.14, 0.29, 0.28],
      lb: [0.14, 0.58, -0.32], lb2: [0.14, 0.30, -0.38], rb: [-0.14, 0.58, -0.32], rb2: [-0.14, 0.30, -0.38],
    };
    // Single continuous seamless spine loft from rump through chest, neck, skull to snout tip!
    b.loft([
      { c: [0, 0.61, -0.48], rx: 0.095, ry: 0.105, col: main, w: [[BI.body, 1]] },
      { c: [0, 0.63, -0.32], rx: 0.175, ry: 0.168, col: main, w: [[BI.body, 1]] },
      { c: [0, 0.63, -0.06], rx: 0.148, ry: 0.142, col: main, w: [[BI.body, 1]], yBias: -0.15 },
      { c: [0, 0.64, 0.22], rx: 0.188, ry: 0.198, col: main, w: [[BI.body, 0.85], [BI.neck, 0.15]], yBias: 0.18 },
      { c: [0, 0.70, 0.37], rx: 0.165, ry: 0.172, col: mix3(main, dark, 0.22), w: [[BI.body, 0.40], [BI.neck, 0.60]] },
      { c: [0, 0.79, 0.48], rx: 0.138, ry: 0.140, col: main, w: [[BI.neck, 0.70], [BI.head, 0.30]] },
      { c: [0, 0.865, 0.56], rx: 0.122, ry: 0.114, col: main, w: [[BI.neck, 0.18], [BI.head, 0.82]] },
      { c: [0, 0.88, 0.64], rx: 0.112, ry: 0.102, col: main, w: [[BI.head, 1]] },
      { c: [0, 0.855, 0.74], rx: 0.068, ry: 0.058, col: mix3(main, light, 0.4), w: [[BI.head, 1]] },
      { c: [0, 0.845, 0.86], rx: 0.044, ry: 0.036, col: mix3(main, dark, 0.15), w: [[BI.head, 1]] },
      { c: [0, 0.842, 0.925], rx: 0.028, ry: 0.022, col: dark, w: [[BI.head, 1]] },
    ], 16, light, dark);
    for (const s of [-1, 1]) b.blob(s * 0.11, 0.83, 0.56, 0.055, 0.065, 0.095, light, [[BI.head, 0.8], [BI.neck, 0.2]], 10, 6, 0, s * 0.3, 0);
    b.blob(0, 0.846, 0.938, 0.026, 0.021, 0.018, noseCol, [[BI.head, 1]], 8, 6);
    b.loft([
      { c: [0, 0.815, 0.67], rx: 0.052, ry: 0.032, col: light, w: [[BI.jaw, 1]] },
      { c: [0, 0.812, 0.81], rx: 0.034, ry: 0.022, col: light, w: [[BI.jaw, 1]] },
      { c: [0, 0.816, 0.90], rx: 0.020, ry: 0.014, col: dark, w: [[BI.jaw, 1]] },
    ], 10);
    for (const s of [-1, 1]) {
      b.blob(s * 0.068, 0.916, 0.688, 0.030, 0.016, 0.034, dark, [[BI.head, 1]], 8, 5, 0.15, s * 0.25, -s * 0.18);
      b.blob(s * 0.068, 0.896, 0.696, 0.017, 0.014, 0.017, eyeCol, [[BI.head, 1]], 8, 6);
      b.blob(s * 0.072, 0.896, 0.708, 0.008, 0.009, 0.007, noseCol, [[BI.head, 1]], 6, 4);
      b.cone(s * 0.078, 0.94, 0.59, s * 0.105, 1.09, 0.56, 0.044, 0.008, dark, dark, [[BI.head, 1]], 6, 0.55);
      b.cone(s * 0.078, 0.945, 0.602, s * 0.100, 1.05, 0.578, 0.026, 0.005, innerEar, innerEar, [[BI.head, 1]], 5, 0.55);
      b.cone(s * 0.024, 0.832, 0.87, s * 0.024, 0.804, 0.878, 0.008, 0.002, ivory, ivory, [[BI.head, 1]], 4);
    }
    b.loft([
      { c: [0, 0.64, -0.44], rx: 0.048, ry: 0.048, col: main, w: [[BI.body, 0.3], [BI.tail, 0.7]] },
      { c: [0, 0.56, -0.60], rx: 0.068, ry: 0.072, col: main, w: [[BI.tail, 1]] },
      { c: [0, 0.45, -0.76], rx: 0.074, ry: 0.078, col: dark, w: [[BI.tail, 1]] },
      { c: [0, 0.40, -0.90], rx: 0.046, ry: 0.048, col: dark, w: [[BI.tail, 1]] },
      { c: [0, 0.41, -0.98], rx: 0.016, ry: 0.016, col: light, w: [[BI.tail, 1]] },
    ], 12, light, dark);
    for (const s of [-1, 1]) {
      const fUp = s > 0 ? BI.lf : BI.rf, fLo = s > 0 ? BI.lf2 : BI.rf2, bUp = s > 0 ? BI.lb : BI.rb, bLo = s > 0 ? BI.lb2 : BI.rb2;
      b.leg(s * 0.14, 0.56, 0.30, 0.29, -0.025, 0.076, 0.045, 0.032, 0.11, 0.044, 0.042, fUp, fLo, main, light, dark, 3);
      b.leg(s * 0.14, 0.58, -0.32, 0.30, -0.065, 0.095, 0.048, 0.032, 0.11, 0.044, 0.042, bUp, bLo, main, light, dark, 3);
    }
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'bear') {
    const main: RGB3 = [0.42, 0.28, 0.18], dark: RGB3 = [0.22, 0.14, 0.09], light: RGB3 = [0.62, 0.48, 0.34];
    const bp: Record<string, [number, number, number]> = {
      body: [0, 0.70, 0.0], neck: [0, 0.80, 0.48], head: [0, 0.82, 0.68], jaw: [0, 0.74, 0.78], tail: [0, 0.72, -0.60],
      lf: [0.22, 0.60, 0.36], lf2: [0.22, 0.30, 0.34], rf: [-0.22, 0.60, 0.36], rf2: [-0.22, 0.30, 0.34],
      lb: [0.22, 0.62, -0.38], lb2: [0.22, 0.30, -0.43], rb: [-0.22, 0.62, -0.38], rb2: [-0.22, 0.30, -0.43],
    };
    // Single continuous seamless bear spine loft (rump -> barrel -> shoulder hump -> thick neck -> broad skull -> tan muzzle)
    b.loft([
      { c: [0, 0.72, -0.62], rx: 0.19, ry: 0.20, col: main, w: [[BI.body, 1]] },
      { c: [0, 0.73, -0.40], rx: 0.31, ry: 0.30, col: main, w: [[BI.body, 1]] },
      { c: [0, 0.72, -0.04], rx: 0.34, ry: 0.33, col: main, w: [[BI.body, 1]], yBias: 0.10 },
      { c: [0, 0.78, 0.32], rx: 0.33, ry: 0.35, col: main, w: [[BI.body, 0.82], [BI.neck, 0.18]], ridge: 0.09 },
      { c: [0, 0.81, 0.50], rx: 0.24, ry: 0.245, col: main, w: [[BI.body, 0.30], [BI.neck, 0.70]] },
      { c: [0, 0.82, 0.64], rx: 0.195, ry: 0.185, col: main, w: [[BI.neck, 0.35], [BI.head, 0.65]] },
      { c: [0, 0.815, 0.76], rx: 0.165, ry: 0.155, col: main, w: [[BI.head, 1]] },
      { c: [0, 0.785, 0.90], rx: 0.095, ry: 0.082, col: light, w: [[BI.head, 1]] },
      { c: [0, 0.780, 1.00], rx: 0.064, ry: 0.052, col: light, w: [[BI.head, 1]] },
    ], 16, mix3(main, dark, 0.5), dark);
    b.blob(0, 0.790, 1.022, 0.046, 0.036, 0.026, noseCol, [[BI.head, 1]], 10, 6);
    b.loft([
      { c: [0, 0.735, 0.79], rx: 0.082, ry: 0.044, col: mix3(main, light, 0.4), w: [[BI.jaw, 1]] },
      { c: [0, 0.728, 0.94], rx: 0.052, ry: 0.030, col: light, w: [[BI.jaw, 1]] },
    ], 10);
    for (const s of [-1, 1]) {
      b.blob(s * 0.105, 0.885, 0.818, 0.042, 0.024, 0.040, dark, [[BI.head, 1]], 8, 5, 0.1, s * 0.22, -s * 0.12);
      b.blob(s * 0.102, 0.858, 0.832, 0.019, 0.017, 0.017, [0.06, 0.04, 0.03], [[BI.head, 1]], 8, 6);
      b.blob(s * 0.135, 0.975, 0.68, 0.052, 0.056, 0.032, dark, [[BI.head, 1]], 10, 6, -0.1, s * 0.25, -s * 0.15);
      b.blob(s * 0.132, 0.970, 0.695, 0.028, 0.032, 0.018, mix3(main, light, 0.4), [[BI.head, 1]], 8, 5, -0.1, s * 0.25, -s * 0.15);
      b.cone(s * 0.040, 0.765, 0.94, s * 0.040, 0.725, 0.948, 0.012, 0.003, ivory, ivory, [[BI.head, 1]], 5);
    }
    b.blob(0, 0.72, -0.64, 0.068, 0.062, 0.072, dark, [[BI.tail, 1]], 8, 6);
    for (const s of [-1, 1]) {
      const fUp = s > 0 ? BI.lf : BI.rf, fLo = s > 0 ? BI.lf2 : BI.rf2, bUp = s > 0 ? BI.lb : BI.rb, bLo = s > 0 ? BI.lb2 : BI.rb2;
      b.leg(s * 0.22, 0.60, 0.36, 0.30, -0.02, 0.145, 0.102, 0.078, 0.19, 0.102, 0.070, fUp, fLo, main, main, dark, 4);
      b.leg(s * 0.22, 0.62, -0.38, 0.30, -0.05, 0.155, 0.106, 0.078, 0.20, 0.102, 0.070, bUp, bLo, main, main, dark, 4);
    }
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  if (cfg.kind === 'boar') {
    const main: RGB3 = [0.40, 0.28, 0.20], dark: RGB3 = [0.18, 0.13, 0.10], light: RGB3 = [0.56, 0.44, 0.34];
    const snoutPink: RGB3 = [0.52, 0.36, 0.34];
    const bp: Record<string, [number, number, number]> = {
      body: [0, 0.44, 0.02], neck: [0, 0.48, 0.34], head: [0, 0.46, 0.50], jaw: [0, 0.39, 0.58], tail: [0, 0.48, -0.46],
      lf: [0.145, 0.36, 0.26], lf2: [0.145, 0.18, 0.25], rf: [-0.145, 0.36, 0.26], rf2: [-0.145, 0.18, 0.25],
      lb: [0.135, 0.36, -0.28], lb2: [0.135, 0.18, -0.32], rb: [-0.135, 0.36, -0.28], rb2: [-0.135, 0.18, -0.32],
    };
    // Single continuous seamless boar wedge spine loft from rump through dorsal crest to rooting snout
    b.loft([
      { c: [0, 0.46, -0.48], rx: 0.12, ry: 0.13, col: main, w: [[BI.body, 1]] },
      { c: [0, 0.46, -0.28], rx: 0.20, ry: 0.20, col: main, w: [[BI.body, 1]], ridge: 0.04 },
      { c: [0, 0.47, 0.02], rx: 0.22, ry: 0.23, col: main, w: [[BI.body, 1]], ridge: 0.07 },
      { c: [0, 0.50, 0.28], rx: 0.23, ry: 0.25, col: main, w: [[BI.body, 0.78], [BI.neck, 0.22]], ridge: 0.09 },
      { c: [0, 0.48, 0.44], rx: 0.172, ry: 0.176, col: main, w: [[BI.neck, 0.45], [BI.head, 0.55]], ridge: 0.05 },
      { c: [0, 0.45, 0.60], rx: 0.125, ry: 0.120, col: main, w: [[BI.head, 1]] },
      { c: [0, 0.41, 0.75], rx: 0.074, ry: 0.068, col: mix3(main, dark, 0.32), w: [[BI.head, 1]] },
      { c: [0, 0.395, 0.85], rx: 0.056, ry: 0.052, col: snoutPink, w: [[BI.head, 1]] },
    ], 16, light, dark);
    b.blob(0, 0.395, 0.865, 0.058, 0.050, 0.018, snoutPink, [[BI.head, 1]], 10, 6);
    for (const s of [-1, 1]) b.blob(s * 0.020, 0.398, 0.880, 0.010, 0.012, 0.008, noseCol, [[BI.head, 1]], 6, 4);
    b.loft([
      { c: [0, 0.365, 0.58], rx: 0.070, ry: 0.036, col: dark, w: [[BI.jaw, 1]] },
      { c: [0, 0.355, 0.76], rx: 0.044, ry: 0.026, col: dark, w: [[BI.jaw, 1]] },
    ], 10);
    for (const s of [-1, 1]) {
      b.cone(s * 0.056, 0.375, 0.71, s * 0.108, 0.415, 0.76, 0.019, 0.013, ivory, ivory, [[BI.jaw, 0.5], [BI.head, 0.5]], 6);
      b.cone(s * 0.106, 0.413, 0.758, s * 0.122, 0.505, 0.77, 0.013, 0.003, ivory, ivory, [[BI.jaw, 0.5], [BI.head, 0.5]], 6);
      b.blob(s * 0.098, 0.505, 0.615, 0.026, 0.015, 0.028, dark, [[BI.head, 1]], 6, 4);
      b.blob(s * 0.096, 0.488, 0.625, 0.014, 0.013, 0.014, noseCol, [[BI.head, 1]], 7, 5);
      b.cone(s * 0.105, 0.56, 0.49, s * 0.165, 0.67, 0.44, 0.048, 0.010, dark, dark, [[BI.head, 1]], 6, 0.5);
    }
    b.cone(0, 0.48, -0.46, 0, 0.34, -0.62, 0.020, 0.011, dark, dark, [[BI.tail, 1]], 6);
    b.blob(0, 0.32, -0.64, 0.028, 0.036, 0.028, dark, [[BI.tail, 1]], 7, 5);
    for (const s of [-1, 1]) {
      const fUp = s > 0 ? BI.lf : BI.rf, fLo = s > 0 ? BI.lf2 : BI.rf2, bUp = s > 0 ? BI.lb : BI.rb, bLo = s > 0 ? BI.lb2 : BI.rb2;
      b.leg(s * 0.145, 0.36, 0.26, 0.18, -0.015, 0.072, 0.044, 0.032, 0.07, 0.038, 0.038, fUp, fLo, main, dark, hoofCol, 0);
      b.leg(s * 0.135, 0.36, -0.28, 0.18, -0.040, 0.076, 0.044, 0.032, 0.07, 0.038, 0.038, bUp, bLo, main, dark, hoofCol, 0);
    }
    return { geometry: b.finalize(), ...makeRig(bp) };
  }

  // Pyrenean Sheep: lush cloud-sculpted curly fleece, dark gentle face, drooping ears, slender hooves
  const main: RGB3 = cfg.main, dark: RGB3 = cfg.dark, light: RGB3 = cfg.light;
  const bp: Record<string, [number, number, number]> = {
    body: [0, 0.48, 0.0], neck: [0, 0.56, 0.32], head: [0, 0.60, 0.46], jaw: [0, 0.54, 0.56], tail: [0, 0.49, -0.36],
    lf: [0.125, 0.38, 0.20], lf2: [0.125, 0.19, 0.20], rf: [-0.125, 0.38, 0.20], rf2: [-0.125, 0.19, 0.20],
    lb: [0.125, 0.38, -0.22], lb2: [0.125, 0.19, -0.25], rb: [-0.125, 0.38, -0.22], rb2: [-0.125, 0.19, -0.25],
  };
  // Compact inner wool core completely enveloped by the 14 plump outer wool clouds (0 coplanar specks!)
  b.loft([
    { c: [0, 0.49, -0.34], rx: 0.11, ry: 0.11, col: main, w: [[BI.body, 1]] },
    { c: [0, 0.50, -0.18], rx: 0.16, ry: 0.145, col: main, w: [[BI.body, 1]] },
    { c: [0, 0.50, 0.02], rx: 0.165, ry: 0.15, col: light, w: [[BI.body, 1]] },
    { c: [0, 0.51, 0.22], rx: 0.155, ry: 0.145, col: main, w: [[BI.body, 0.8], [BI.neck, 0.2]] },
    { c: [0, 0.55, 0.35], rx: 0.125, ry: 0.125, col: light, w: [[BI.neck, 0.75], [BI.body, 0.25]] },
  ], 12, main, light);
  // 14 overlapping plump curly wool clouds forming an unmistakably fluffy Pyrenean fleece!
  for (const [x, y, z, r, bn] of [
    [0, 0.60, -0.18, 0.16, BI.body], [0, 0.62, 0.04, 0.17, BI.body], [0, 0.62, 0.24, 0.15, BI.neck],
    [0.16, 0.54, -0.22, 0.14, BI.body], [-0.16, 0.54, -0.22, 0.14, BI.body],
    [0.18, 0.52, 0.0, 0.15, BI.body], [-0.18, 0.52, 0.0, 0.15, BI.body],
    [0.15, 0.53, 0.20, 0.14, BI.body], [-0.15, 0.53, 0.20, 0.14, BI.body],
    [0.11, 0.42, -0.10, 0.13, BI.body], [-0.11, 0.42, -0.10, 0.13, BI.body],
    [0.11, 0.42, 0.12, 0.13, BI.body], [-0.11, 0.42, 0.12, 0.13, BI.body],
    [0, 0.67, 0.47, 0.072, BI.head],
  ] as const) {
    b.blob(x, y, z, r, r * 0.90, r * 1.02, light, [[bn, 1]], 10, 7, 0, 0, 0, 0.98);
  }
  b.loft([
    { c: [0, 0.60, 0.42], rx: 0.088, ry: 0.085, col: dark, w: [[BI.head, 1]] },
    { c: [0, 0.59, 0.53], rx: 0.072, ry: 0.074, col: dark, w: [[BI.head, 1]] },
    { c: [0, 0.565, 0.64], rx: 0.048, ry: 0.046, col: dark, w: [[BI.head, 1]] },
    { c: [0, 0.555, 0.69], rx: 0.036, ry: 0.032, col: noseCol, w: [[BI.head, 1]] },
  ], 12);
  b.blob(0, 0.538, 0.61, 0.040, 0.022, 0.068, dark, [[BI.jaw, 1]], 8, 5);
  for (const s of [-1, 1]) {
    b.blob(s * 0.065, 0.610, 0.545, 0.013, 0.013, 0.015, [0.05, 0.04, 0.03], [[BI.head, 1]], 7, 5);
    b.blob(s * 0.125, 0.605, 0.47, 0.065, 0.024, 0.030, dark, [[BI.head, 1]], 8, 5, 0.1, -s * 0.25, -s * 0.38);
  }
  b.blob(0, 0.46, -0.41, 0.065, 0.070, 0.078, light, [[BI.tail, 1]], 9, 6, 0.35, 0, 0, 0.96);
  for (const s of [-1, 1]) {
    const fUp = s > 0 ? BI.lf : BI.rf, fLo = s > 0 ? BI.lf2 : BI.rf2, bUp = s > 0 ? BI.lb : BI.rb, bLo = s > 0 ? BI.lb2 : BI.rb2;
    b.leg(s * 0.125, 0.38, 0.20, 0.19, -0.01, 0.044, 0.028, 0.022, 0.058, 0.028, 0.034, fUp, fLo, dark, dark, hoofCol, 0);
    b.leg(s * 0.125, 0.38, -0.22, 0.19, -0.030, 0.046, 0.028, 0.022, 0.058, 0.028, 0.034, bUp, bLo, dark, dark, hoofCol, 0);
  }
  return { geometry: b.finalize(), ...makeRig(bp) };
}
