import type { BodyData, CharacterLook } from './charAssets';
import { smoothstep } from './charAssets';
import { armorSpec, BI, CAPE, CAPE_T, CLOAKS, type CloakSpec, DET, MALE_SHAPE, REG } from './rigDefs';

export interface OutfitEquipment {
  body?: { t: string };
  legs?: { t: string };
  feet?: { t: string };
  head?: { t: string };
  cloak?: { t: string };
  over?: { t: string };
}

export interface BuiltPart {
  n: number;
  pos: Float32Array;
  nrm: Float32Array;
  uv: Float32Array;
  ao: Float32Array | Uint8Array;
  reg: Float32Array | null;
  det: Float32Array | null;
  col?: Float32Array;
  si: Uint16Array | Uint8Array;
  sw: Float32Array | Uint8Array;
  index: Uint32Array | Uint16Array;
  fist?: Float32Array;
  fistN?: Float32Array;
  neckP?: Float32Array;
}

export interface OutfitBuildResult {
  parts: BuiltPart[];
  hide: Set<number>;
  hoseTop: number | null;
  sole: Float32Array | null;
  cape: { rest: Float32Array; NR: number; NC: number } | null;
}

const TORSO = new Set<number>([BI.hips, BI.spine, BI.chest]);
const LEGS = new Set<number>([BI.hips, BI.lTh, BI.rTh, BI.lSh, BI.rSh]);
const TORSO_W = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lTh, BI.rTh]);
const hash = (x: number) => {
  const s = Math.sin(x * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

interface Corner {
  p: number[];
  n: number[];
  ao: number;
  w: Array<[number, number]>;
  b0: number;
  g: number[];
}

class Piece {
  p: number[] = [];
  u: number[] = [];
  ao: number[] = [];
  reg: number[] = [];
  det: number[] = [];
  si: number[] = [];
  sw: number[] = [];
  i: number[] = [];
  hide = new Set<number>();
  col: number[] = [];
  colFn: ((y: number) => number) | null = null;
  n: number[] = [];
  hoseTop: number | null = null;
  sole: number[] | null = null;
  cape: { rest: Float32Array; NR: number; NC: number } | null = null;

  v(
    p: number[],
    uv: [number, number],
    ao: number,
    reg: number,
    det: number,
    bones: Array<[number, number]>,
    nrm: number[] | null = null
  ): number {
    const k = this.p.length / 3;
    const us = det === DET.quilt ? 2 : 1;
    this.p.push(p[0], p[1], p[2]);
    this.u.push(uv[0] * us, uv[1] * us);
    this.ao.push(ao);
    this.reg.push(reg);
    this.det.push(det);
    this.col.push(this.colFn ? this.colFn(p[1]) : 0);
    this.n.push(nrm ? nrm[0] : NaN, nrm ? nrm[1] : 0, nrm ? nrm[2] : 0);
    const b = bones.slice(0, 4);
    while (b.length < 4) b.push([0, 0]);
    const tot = b.reduce((s, x) => s + x[1], 0) || 1;
    for (const [bi, w] of b) {
      this.si.push(bi);
      this.sw.push(w / tot);
    }
    return k;
  }

  out(): BuiltPart {
    const n = this.p.length / 3;
    const pos = new Float32Array(this.p);
    const nrm = new Float32Array(n * 3);
    const idx = new Uint32Array(this.i);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) {
        nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!Number.isNaN(this.n[i * 3])) {
        nrm[i * 3] = this.n[i * 3];
        nrm[i * 3 + 1] = this.n[i * 3 + 1];
        nrm[i * 3 + 2] = this.n[i * 3 + 2];
      }
      const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
      nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l;
    }
    return {
      n,
      pos,
      nrm,
      uv: new Float32Array(this.u),
      ao: new Float32Array(this.ao),
      reg: new Float32Array(this.reg),
      det: new Float32Array(this.det),
      col: new Float32Array(this.col),
      si: new Uint16Array(this.si),
      sw: new Float32Array(this.sw),
      index: idx,
    };
  }
}

function corner(body: BodyData, v: number, g: number[]): Corner {
  const P = body.pos, N = body.nrm, S = body.si, W = body.sw;
  const w8 = 1 / 255;
  const w: Array<[number, number]> = [];
  for (let q = 0; q < 4; q++) if (W[v * 4 + q] > 0) w.push([S[v * 4 + q], W[v * 4 + q] * w8]);
  return {
    p: [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]],
    n: [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]],
    ao: body.ao[v] / 255,
    w,
    b0: S[v * 4],
    g,
  };
}

function mixCorner(a: Corner, b: Corner, s: number): Corner {
  const L = (x: number, y: number) => x + (y - x) * s;
  const p = [L(a.p[0], b.p[0]), L(a.p[1], b.p[1]), L(a.p[2], b.p[2])];
  const n = [L(a.n[0], b.n[0]), L(a.n[1], b.n[1]), L(a.n[2], b.n[2])];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  const m = new Map<number, number>();
  for (const [bi, w] of a.w) m.set(bi, (m.get(bi) || 0) + w * (1 - s));
  for (const [bi, w] of b.w) m.set(bi, (m.get(bi) || 0) + w * s);
  const w = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  return {
    p,
    n: [n[0] / nl, n[1] / nl, n[2] / nl],
    ao: L(a.ao, b.ao),
    w,
    b0: s < 0.5 ? a.b0 : b.b0,
    g: a.g.map((x, k) => L(x, b.g[k])),
  };
}

function clipPoly(cs: Corner[], k: number): Corner[] {
  const out: Corner[] = [];
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i], b = cs[(i + 1) % cs.length], ga = a.g[k], gb = b.g[k];
    if (ga >= 0) out.push(a);
    if ((ga >= 0) !== (gb >= 0)) out.push(mixCorner(a, b, ga / (ga - gb)));
  }
  return out;
}

function edgeOf(cs: Corner[], k: number): [Corner, Corner] | null {
  const e: Corner[] = [];
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i], b = cs[(i + 1) % cs.length], ga = a.g[k], gb = b.g[k];
    if ((ga >= 0) !== (gb >= 0)) e.push(mixCorner(a, b, ga / (ga - gb)));
  }
  return e.length === 2 ? [e[0], e[1]] : null;
}

function emitPoly(pc: Piece, cs: Corner[], t: number | ((c: Corner) => number), reg: number, det: number): void {
  if (cs.length < 3) return;
  const info = cs.map((c) => {
    const x = c.p[0], z = c.p[2];
    const arm = c.b0 === BI.lUA || c.b0 === BI.rUA || c.b0 === BI.lFA || c.b0 === BI.rFA;
    const k = arm ? 0.05 : 0.16;
    return [arm ? Math.atan2(z, Math.abs(x) - 0.23) * k : Math.atan2(x, z) * k, k];
  });
  const us = info.map((q) => q[0]);
  const wrap = Math.max(...us) - Math.min(...us) > 0.25;
  const ids = cs.map((c, j) => {
    let u = us[j];
    if (wrap && u < 0) u += Math.PI * 2 * info[j][1];
    const o = typeof t === 'function' ? t(c) : t;
    return pc.v([c.p[0] + c.n[0] * o, c.p[1] + c.n[1] * o, c.p[2] + c.n[2] * o], [u, c.p[1]], c.ao, reg, det, c.w, c.n);
  });
  for (let j = 1; j < ids.length - 1; j++) pc.i.push(ids[0], ids[j], ids[j + 1]);
}

function emitRim(pc: Piece, a: Corner, b: Corner, t0: number, t1: number, reg: number, det: number): void {
  const at = (c: Corner, t: number) => [c.p[0] + c.n[0] * t, c.p[1] + c.n[1] * t, c.p[2] + c.n[2] * t];
  const u = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]);
  const i0 = pc.v(at(a, t0), [0, 0], a.ao * 0.8, reg, det, a.w);
  const i1 = pc.v(at(b, t0), [u, 0], b.ao * 0.8, reg, det, b.w);
  const i2 = pc.v(at(b, t1), [u, t1 - t0], b.ao, reg, det, b.w);
  const i3 = pc.v(at(a, t1), [0, t1 - t0], a.ao, reg, det, a.w);
  pc.i.push(i0, i1, i2, i0, i2, i3);
}

function hullRing(
  body: BodyData,
  yc: number,
  bones: Set<number>,
  seg: number,
  cz: number | null = null,
  dy = 0.022
): { cz: number; rad: Float32Array } | null {
  const P = body.pos, S = body.si;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < body.n; i++) {
    const y = P[i * 3 + 1];
    if (Math.abs(y - yc) > dy || !bones.has(S[i * 4])) continue;
    const x = Math.abs(P[i * 3]), z = P[i * 3 + 2];
    pts.push([x, z], [-x, z]);
  }
  if (pts.length < 12) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Array<[number, number]> = [];
  const up: Array<[number, number]> = [];
  for (const p of pts) {
    while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
    up.push(p);
  }
  const H = lo.slice(0, -1).concat(up.slice(0, -1));
  if (cz === null) {
    let a = 1, b = -1;
    for (const p of H) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); }
    cz = (a + b) / 2;
  }
  const rad = new Float32Array(seg + 1);
  for (let i = 0; i <= seg; i++) {
    const th = (i / seg) * Math.PI * 2;
    const dx = Math.sin(th), dz = Math.cos(th);
    let best = 0;
    for (let k = 0; k < H.length; k++) {
      const A = H[k], B = H[(k + 1) % H.length];
      const ex = B[0] - A[0], ez = B[1] - A[1];
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const ax = A[0], az = A[1] - cz;
      const t = (ax * ez - az * ex) / den;
      const u = (ax * dz - az * dx) / den;
      if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.max(best, t);
    }
    rad[i] = best;
  }
  return { cz, rad };
}

function skinNear(body: BodyData, bones: Set<number>, r = 0.05) {
  const P = body.pos, S = body.si, W = body.sw, w8 = 1 / 255;
  const vs: number[] = [];
  for (let v = 0; v < body.n; v++) if (bones.has(S[v * 4])) vs.push(v);
  return (x: number, y: number, z: number): Array<[number, number]> => {
    let bd = 1e9;
    const d2 = new Float32Array(vs.length);
    for (let k = 0; k < vs.length; k++) {
      const v = vs[k];
      const d = (P[v * 3] - x) ** 2 + (P[v * 3 + 1] - y) ** 2 + (P[v * 3 + 2] - z) ** 2;
      d2[k] = d;
      if (d < bd) bd = d;
    }
    const lim = (Math.sqrt(bd) + r) ** 2;
    const m = new Map<number, number>();
    for (let k = 0; k < vs.length; k++) {
      if (d2[k] > lim) continue;
      const v = vs[k];
      const f = Math.exp(-(d2[k] - bd) / (r * r * 0.25));
      for (let q = 0; q < 4; q++) {
        if (W[v * 4 + q] > 0) m.set(S[v * 4 + q], (m.get(S[v * 4 + q]) || 0) + W[v * 4 + q] * w8 * f);
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  };
}

function loft(
  pc: Piece,
  rings: Array<{ y: number; cz: number; rad: Float32Array; f?: number }>,
  seg: number,
  reg: number,
  det: number,
  weights: (x: number, y: number, z: number) => Array<[number, number]>,
  aoFn: (y: number, j: number) => number,
  jag = 0
): void {
  const base = pc.p.length / 3;
  const rm = rings.reduce((s, r) => s + r.rad[0], 0) / Math.max(1, rings.length);
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI * 2, s = Math.sin(th), c = Math.cos(th);
      let y = r.y;
      if (jag && j === rings.length - 1) y += (hash(i * 1.37 + 3) - 0.5) * jag + (i % 2 ? jag * 0.3 : 0);
      const x = r.rad[i] * s;
      const z = r.cz + r.rad[i] * c;
      pc.v([x, y, z], [th * rm, y], aoFn(y, j), reg, det, weights(x, y, z));
    }
  });
  const W = seg + 1;
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = base + j * W + i, b = a + 1, c = a + W, d = c + 1;
      pc.i.push(a, c, b, b, c, d);
    }
  }
}

function skirt(
  pc: Piece,
  body: BodyData,
  top: number,
  hem: number,
  o: { off?: number; flare?: number; reg?: number; det?: number; jag?: number } = {}
): void {
  const off = (o.off ?? 0.02) * 0.65;
  const flare = o.flare ?? 0.03;
  const rings: Array<{ y: number; cz: number; rad: Float32Array; f: number }> = [];
  const SEG = 26;
  const BONES_SET = new Set<number>([...LEGS, ...TORSO]);
  const n = Math.max(4, Math.round((top - hem) / 0.055));
  const c0 = hullRing(body, 0.93, BONES_SET, SEG);
  const cz = c0 ? c0.cz : 0;
  let last: { y: number; cz: number; rad: Float32Array; f: number } | null = null;

  for (let k = 0; k <= n; k++) {
    const y = top - ((top - hem) * k) / n;
    const h = hullRing(body, y, BONES_SET, SEG, cz) || last;
    if (!h) continue;
    const t = k / n;
    const f = off + flare * t * t;
    const rad = new Float32Array(SEG + 1);
    for (let i = 0; i <= SEG; i++) rad[i] = h.rad[i] + f;
    if (last && y < 1.0) {
      for (let i = 0; i <= SEG; i++) rad[i] = Math.max(rad[i], last.rad[i] * 0.99 + (f - last.f));
    }
    const r = { y, cz, rad, f };
    rings.push(r);
    last = r;
  }

  const longSkirt = hem < 0.45;
  const weights = (x: number, y: number): Array<[number, number]> => {
    const t = Math.min(1, Math.max(0, (0.95 - y) / 0.25));
    const wSpan = longSkirt ? 0.095 : 0.14;
    const w = Math.min(1, Math.max(0, (x / wSpan) * 0.5 + 0.5));
    const shMax = longSkirt ? 0.86 : 0.5;
    const sh = Math.min(shMax, Math.max(0, (0.52 - y) / 0.32) * shMax);
    if (longSkirt && sh > 0.01) {
      return [[BI.lTh, w * (1 - sh)], [BI.rTh, (1 - w) * (1 - sh)], [BI.lSh, w * sh], [BI.rSh, (1 - w) * sh]];
    }
    return [
      [BI.hips, 1 - t],
      [BI.lTh, t * w * (1 - sh)],
      [BI.rTh, t * (1 - w) * (1 - sh)],
      [x > 0 ? BI.lSh : BI.rSh, t * sh],
    ];
  };

  pc.colFn = (y) => Math.min(1, Math.max(0, (top + 0.01 - y) / 0.12));
  loft(pc, rings, SEG, o.reg ?? REG.body, o.det ?? DET.cloth, weights, (_y, j) => (j === 0 ? 0.72 : 0.86 + 0.14 * Math.min(1, j / 2)), o.jag || 0);
  pc.colFn = null;

  pc.hoseTop = Math.min(pc.hoseTop ?? 9, top - 0.08);
  const P = body.pos, S = body.si, I = body.index;
  const lo = hem + (longSkirt ? 0.04 : 0.14);
  const hi = top - 0.08;
  const under = (v: number) => {
    const y = P[v * 3 + 1];
    return (LEGS.has(S[v * 4]) || TORSO.has(S[v * 4])) && y > lo && y < hi;
  };
  for (let k = 0; k < I.length; k += 3) {
    if (under(I[k]) && under(I[k + 1]) && under(I[k + 2])) pc.hide.add(k / 3);
  }
}

function band(
  pc: Piece,
  body: BodyData,
  y0: number,
  y1: number,
  off: number,
  bone: number,
  bones: Set<number>,
  reg: number,
  det: number,
  aoTop = 0.9
): { zf: number; rx: number } | null {
  const h = hullRing(body, (y0 + y1) / 2, bones, 24, null, Math.max(0.03, (y1 - y0) / 2));
  if (!h) return null;
  const rad = h.rad.map((v) => v + off);
  const r = (y: number) => ({ y, cz: h.cz, rad });
  loft(pc, [r(y1), r(y0)], 24, reg, det, () => [[bone, 1]], (_y, j) => (j ? aoTop : 1));
  return { zf: h.cz + h.rad[0], rx: h.rad[6] };
}

function box(pc: Piece, c: [number, number, number], h: [number, number, number], bone: number, reg: number, det: number): void {
  const v: number[] = [];
  for (const dx of [-1, 1]) {
    for (const dy of [-1, 1]) {
      for (const dz of [-1, 1]) {
        v.push(pc.v([c[0] + dx * h[0], c[1] + dy * h[1], c[2] + dz * h[2]], [dx * h[0] + dz * h[2], dy * h[1]], 1, reg, det, [[bone, 1]]));
      }
    }
  }
  const q = (a: number, b: number, c2: number, d: number) => pc.i.push(v[a], v[b], v[c2], v[a], v[c2], v[d]);
  q(0, 1, 3, 2); q(4, 6, 7, 5); q(0, 4, 5, 1); q(2, 3, 7, 6); q(0, 2, 6, 4); q(1, 5, 7, 3);
}

function dome(
  pc: Piece,
  c: [number, number, number],
  r: [number, number, number],
  bone: number,
  reg: number,
  det: number,
  latMax = 1.75,
  face: 'z' | null = null
): void {
  const base = pc.p.length / 3;
  const nl = 6, ns = 14;
  for (let j = 0; j <= nl; j++) {
    for (let i = 0; i <= ns; i++) {
      const la = (j / nl) * latMax;
      const lo = (i / ns) * Math.PI * 2;
      let d = [Math.sin(la) * Math.sin(lo), Math.cos(la), Math.sin(la) * Math.cos(lo)];
      if (face === 'z') d = [d[0], d[2] * 0.9, d[1]];
      pc.v([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], [lo * 0.06, la * 0.06], 0.78 + 0.22 * Math.cos(la * 0.5), reg, det, [[bone, 1]]);
    }
  }
  for (let j = 0; j < nl; j++) {
    for (let i = 0; i < ns; i++) {
      const a = base + j * (ns + 1) + i, b = a + 1, cc = a + ns + 1, d = cc + 1;
      pc.i.push(a, cc, b, b, cc, d);
    }
  }
}

function shell(
  pc: Piece,
  body: BodyData,
  bones: Set<number>,
  ylo: number,
  yhi: number,
  t: number,
  reg: number,
  det: number,
  neck = false
): void {
  const P = body.pos, S = body.si, W = body.sw, I = body.index;
  const w8 = 1 / 255;
  const nk = neck && body.neck ? body.neck : null;
  const G = new Array<number[]>(body.n);
  const g = (v: number): number[] => {
    if (G[v]) return G[v];
    let w = 0;
    for (let q = 0; q < 4; q++) if (bones.has(S[v * 4 + q])) w += W[v * 4 + q] * w8;
    const y = P[v * 3 + 1];
    const f = [w - 0.5, (y - ylo) / 0.05, (yhi - y) / 0.05];
    if (nk) f.push(-nk[v]);
    G[v] = f;
    return f;
  };
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]];
    const gs = tri.map(g);
    const nf = gs[0].length;
    let out = false;
    for (let f = 0; f < nf; f++) if (gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0) out = true;
    if (out) continue;
    let cs = tri.map((v, j) => corner(body, v, gs[j]));
    if (gs.every((f) => f.every((x) => x >= 0))) pc.hide.add(k / 3);
    const full = cs;
    for (let f = 0; f < nf && cs.length >= 3; f++) cs = clipPoly(cs, f);
    emitPoly(pc, cs, t, reg, det);
    if (cs.length >= 3 && gs.some((q) => q.some((x) => x < 0))) {
      for (let f = 0; f < nf; f++) {
        let q = full;
        for (let o = 0; o < nf && q.length >= 3; o++) if (o !== f) q = clipPoly(q, o);
        const e = q.length >= 3 ? edgeOf(q, f) : null;
        if (e) emitRim(pc, e[0], e[1], 0.002, t, reg, det);
      }
    }
  }
}

function neckBand(pc: Piece, body: BodyData, h: number, t0: number, t1: number, reg: number, det: number): void {
  if (!body.neck || !body.neckF || !body.neckP) return;
  const nk = body.neck, I = body.index, B = body.neckP;
  const up = new Float32Array(body.n);
  const hi = body.neckF(h), lo = body.neckF(h / 2);
  const H = BI.head, si = body.si, sw = body.sw, w8 = 1 / 255;
  for (let v = 0; v < body.n; v++) {
    const x = B[v * 3], dz = B[v * 3 + 2] + 0.01;
    const f = Math.max(0, dz / (Math.hypot(x, dz) || 1)) ** 2 * 0.6;
    up[v] = hi[v] + (lo[v] - hi[v]) * f;
    let hw = 0;
    for (let k = 0; k < 4; k++) if (si[v * 4 + k] === H) hw += sw[v * 4 + k] * w8;
    if (hw > 0.35 || (B[v * 3 + 1] > 1.622 && B[v * 3 + 2] > 0.045)) up[v] = Math.max(up[v], 0.5);
  }
  const off = (c: Corner) => t0 + (t1 - t0) * Math.min(1, Math.max(0, c.g[0] / Math.max(1e-6, c.g[0] + c.g[1])));
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]];
    if (tri.every((v) => nk[v] < 0) || tri.every((v) => up[v] >= 0)) continue;
    const cs = tri.map((v) => corner(body, v, [nk[v], -up[v]]));
    emitPoly(pc, clipPoly(clipPoly(cs, 0), 1), off, reg, det);
    const top = edgeOf(clipPoly(cs, 0), 1);
    if (top) emitRim(pc, top[0], top[1], 0.002, t1, reg, det);
  }
}

function drape(
  pc: Piece,
  body: BodyData,
  top: number,
  hem: number,
  th0: number,
  th1: number,
  o: { off?: number; flare?: number; reg?: number; det?: number; jag?: number } = {}
): void {
  const off = o.off ?? 0.036, flare = o.flare ?? 0.045;
  const n = Math.max(4, Math.round((top - hem) / 0.06));
  const rings: Array<{ y: number; rx: number; zf: number; zb: number }> = [];
  let last: { y: number; rx: number; zf: number; zb: number } | null = null;
  for (let k = 0; k <= n; k++) {
    const y = top - ((top - hem) * k) / n;
    const t = k / n;
    const h = hullRing(body, y, y > 1.0 ? TORSO : LEGS, 24);
    if (!h && !last) continue;
    const f = off + flare * t * t;
    const rx: number = (h ? h.rad[6] : last!.rx - f) + f;
    const zf: number = (h ? h.cz + h.rad[0] : last!.zf - f) + f;
    const zb: number = (h ? h.rad[12] - h.cz : last!.zb - f) + f;
    const r: { y: number; rx: number; zf: number; zb: number } = { y, rx, zf, zb };
    if (last && y < 1.0) {
      r.rx = Math.max(r.rx, last.rx * 0.98);
      r.zf = Math.max(r.zf, last.zf * 0.97);
      r.zb = Math.max(r.zb, last.zb * 0.97);
    }
    rings.push(r);
    last = r;
  }
  const weights = (x: number, y: number): Array<[number, number]> => {
    if (y > 1.32) return [[BI.chest, 1]];
    if (y > 1.06) {
      const k = (y - 1.06) / 0.26;
      return [[BI.chest, k], [BI.spine, 1 - k]];
    }
    if (y > 0.98) return [[BI.spine, (y - 0.98) / 0.08], [BI.hips, 1 - (y - 0.98) / 0.08]];
    const t = Math.min(1, Math.max(0, (0.98 - y) / 0.3));
    const w = Math.min(1, Math.max(0, (x / 0.14) * 0.5 + 0.5));
    return [[BI.hips, 1 - t], [BI.lTh, t * w], [BI.rTh, t * (1 - w)]];
  };
  const seg = 14, base = pc.p.length / 3, jag = o.jag || 0;
  pc.colFn = (y) => Math.min(1, Math.max(0, (1.0 - y) / 0.12));
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const th = th0 + ((th1 - th0) * i) / seg;
      const sn = Math.sin(th), c = Math.cos(th);
      let y = r.y;
      if (jag && j === rings.length - 1) y += (hash(i * 1.37 + 3 + th0) - 0.5) * jag;
      const x = r.rx * sn;
      const z = c * (c > 0 ? r.zf : r.zb);
      pc.v([x, y, z], [th * 0.2, y], j === 0 ? 0.78 : 0.92, o.reg ?? REG.hood, o.det ?? DET.cloth, weights(x, y));
    }
  });
  pc.colFn = null;
  const W = seg + 1;
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = base + j * W + i, b = a + 1, c = a + W, d = c + 1;
      pc.i.push(a, c, b, b, c, d);
    }
  }
}

function cloakPad(eq: OutfitEquipment, y: number): number {
  const as = armorSpec(eq.body?.t);
  const ov = eq.over?.t;
  let p = y > 1.57 ? 0.015 : y > 1.5 ? 0.032 - ((y - 1.5) / 0.07) * 0.017 : 0.032;
  const neckFade = smoothstep(1.615, 1.545, y);
  if (y > 0.98) p += as.cloakTorso * neckFade;
  if (y > 1.52 && y < 1.6) p += as.cloakNeck;
  const sk = as.skirt;
  if (sk && y < 1.04) {
    const t = Math.min(1, (1.03 - y) / (1.03 - sk[0]));
    p += sk[2] + sk[1] * t * t + 0.012;
  }
  if (ov === 'tabard' || ov === 'surcoat') {
    const hem = ov === 'surcoat' ? 0.42 : 0.6;
    const t = Math.min(1, Math.max(0, (1.5 - y) / (1.5 - hem)));
    p += 0.028 + 0.045 * t * t;
  }
  return p;
}

function cloakMantle(pc: Piece, body: BodyData, C: CloakSpec, eq: OutfitEquipment): { y: number; z: number } {
  const P = body.pos, B = body.neckP || P, S = body.si, W = body.sw, I = body.index;
  const w8 = 1 / 255, nk = body.neck;
  const MANT = new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA]);
  const as = armorSpec(eq.body?.t);
  const hasCollar = as.collar, hasPauldron = as.pauldron > 0, heavyPauldron = as.pauldron >= 2, shirtT = as.shirtT;

  let up: Float32Array | null = null;
  if (nk && body.neckF) {
    const hCol = C.collar === 'band' || C.collar === 'trim' || C.collar === 'wrap' ? 0.026 : 0.018;
    const hi = body.neckF(hCol), lo = body.neckF(hCol * 0.45);
    up = new Float32Array(body.n);
    for (let v = 0; v < body.n; v++) {
      const bx = B[v * 3], dz = B[v * 3 + 2] + 0.01;
      const f = Math.max(0, dz / (Math.hypot(bx, dz) || 1)) ** 2 * 0.6;
      up[v] = hi[v] + (lo[v] - hi[v]) * f;
      let hw = 0;
      for (let q = 0; q < 4; q++) if (S[v * 4 + q] === BI.head) hw += W[v * 4 + q] * w8;
      if (hw > 0.35 || (B[v * 3 + 1] > 1.622 && B[v * 3 + 2] > 0.045)) up[v] = Math.max(up[v], 0.5);
    }
  }

  const G = new Array<number[]>(body.n);
  const g = (v: number) => {
    if (G[v]) return G[v];
    let wm = 0;
    for (let q = 0; q < 4; q++) if (MANT.has(S[v * 4 + q])) wm += W[v * 4 + q] * w8;
    const bx = B[v * 3], by = B[v * 3 + 1], bz = B[v * 3 + 2];
    const dz = bz + 0.01, rr = Math.hypot(bx, dz) || 1;
    const frontK = Math.max(0, dz / rr), sideK = Math.abs(bx) / rr;
    const yBase = 1.43 + 0.045 * sideK * sideK;
    const yFront = C.wrap ? 1.46 : 1.565;
    const yCut = yBase + (yFront - yBase) * Math.pow(frontK, 1.35);
    const fTop = up ? -up[v] : (1.61 - by) / 0.05;
    const fBot = (by - yCut) / 0.04;
    const armLim = hasPauldron ? (heavyPauldron ? 0.128 : 0.144) - 0.014 * frontK : 0.224;
    const fArm = (armLim - Math.abs(bx)) / 0.04;
    G[v] = [wm - 0.35, fTop, fBot, fArm];
    return G[v];
  };

  const det = C.det ?? DET.cloth;
  const regMain = REG.cloak;
  const regRim = C.trim || C.collar === 'trim' ? REG.cloak2 : REG.cloak;
  const offAt = (c: Corner) => {
    const py = c.p[1];
    let o = shirtT + 0.014;
    if (hasCollar && py > 1.55) o += 0.008 * smoothstep(1.54, 1.59, py);
    if (eq.head?.t === 'hood') o += 0.008 * smoothstep(1.61, 1.5, py);
    return o;
  };

  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]];
    const gs = tri.map(g);
    let out = false;
    for (let f = 0; f < 4; f++) if (gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0) out = true;
    if (out) continue;
    let cs = tri.map((v, j) => corner(body, v, gs[j]));
    const full = cs;
    for (let f = 0; f < 4 && cs.length >= 3; f++) cs = clipPoly(cs, f);
    emitPoly(pc, cs, offAt, regMain, det);
    if (cs.length >= 3 && gs.some((q) => q.some((x) => x < 0))) {
      for (let f = 0; f < 4; f++) {
        let q = full;
        for (let o = 0; o < 4 && q.length >= 3; o++) if (o !== f) q = clipPoly(q, o);
        const e = q.length >= 3 ? edgeOf(q, f) : null;
        if (e) emitRim(pc, e[0], e[1], shirtT + 0.002, offAt(e[0]), f === 1 || f === 2 ? regRim : regMain, det);
      }
    }
  }

  let cy = 1.585, czClasp = -9, bestD = 1e9;
  for (let v = 0; v < body.n; v++) {
    const bx = B[v * 3], by = B[v * 3 + 1], bz = B[v * 3 + 2];
    if (bz <= 0 || Math.abs(bx) > 0.03) continue;
    const d = nk ? Math.abs(nk[v]) + Math.abs(bx) * 2 : Math.abs(by - 1.585) + Math.abs(bx) * 2;
    if (d < bestD) { bestD = d; cy = P[v * 3 + 1]; czClasp = P[v * 3 + 2]; }
  }
  return { y: cy, z: czClasp > -8 ? czClasp + shirtT + 0.015 : 0.095 };
}

function capePanel(pc: Piece, body: BodyData, capeBase: number, C: CloakSpec, eq: OutfitEquipment): void {
  const { NC, NR } = CAPE;
  const P = body.pos, S = body.si, n = body.n, hem = C.hem;
  const ARM = new Set<number>([BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lHand, BI.rHand, BI.head]);
  const prof = new Float32Array(100);
  let yt = 0, zt = 0, W = 0.22, zn = 0;
  for (let v = 0; v < n; v++) {
    const b = S[v * 4], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], ax = Math.abs(x);
    if (ax < 0.2 && !ARM.has(b)) {
      const k = Math.floor(y / 0.02);
      if (k >= 0 && k < 100) prof[k] = Math.min(prof[k], z);
    }
    if ((b === BI.chest || b === BI.lUA || b === BI.rUA) && Math.abs(ax - 0.15) < 0.025 && z > -0.09 && z < 0.07 && y > yt) {
      yt = y; zt = z;
    }
    if ((b === BI.lUA || b === BI.rUA) && y > 1.36 && y < 1.5) W = Math.max(W, ax + 0.012);
  }
  for (let v = 0; v < n; v++) {
    const b = S[v * 4];
    if (Math.abs(P[v * 3]) < 0.04 && Math.abs(P[v * 3 + 1] - yt) < 0.02 && (b === BI.head || !ARM.has(b))) {
      zn = Math.min(zn, P[v * 3 + 2]);
    }
  }
  const k1 = Math.floor((yt - 0.07) / 0.02);
  const backAt = (y: number) => {
    let z = 0;
    for (let k = Math.max(0, Math.floor(y / 0.02)); k <= k1; k++) z = Math.min(z, prof[k]);
    return z;
  };
  const pad = (y: number) => cloakPad(eq, y);
  const wMul = C.wMul || 1;
  const W0 = (W + (eq.body?.t === 'brigandine' ? 0.024 : 0)) * wMul;
  const y0 = yt + pad(yt) * 0.72, y1 = y0 - 0.13;
  const ys = [y0, y1];
  for (let j = 2; j < NR; j++) ys.push(y1 + ((hem - y1) * (j - 1)) / (NR - 2));

  const rest = new Float32Array(NR * NC * 3);
  const setP = (j: number, i: number, x: number, y: number, z: number) => {
    const k = (j * NC + i) * 3;
    rest[k] = x; rest[k + 1] = y; rest[k + 2] = z;
  };
  const wTop = Math.min(W0 * (C.wrap ? 0.94 : 0.82), C.wrap ? W + 0.04 : W * 0.85);
  for (let i = 0; i < NC; i++) {
    const e = (2 * i) / (NC - 1) - 1, e2 = e * e;
    const yTop = y0 + 0.008 * (1 - e2) - 0.034 * e2;
    const zTop = (zn - pad(y0) * 0.85 - CAPE_T) * (1 - e2) + (zt + (C.wrap ? 0.01 : -0.012)) * e2;
    setP(0, i, e * wTop, yTop, zTop);
  }
  const wrapZ = C.wrap ? 0.044 : 0.022;
  for (let j = 1; j < NR; j++) {
    const y = ys[j], t = (y1 - y) / (y1 - hem);
    const w = W0 * (1 + C.flare * t * t);
    const z = backAt(y) - pad(y) - CAPE_T - 0.012;
    for (let i = 0; i < NC; i++) {
      const e = (2 * i) / (NC - 1) - 1;
      setP(j, i, e * w, y, z + wrapZ * e * e);
    }
  }

  const rp = (j: number, i: number): number[] => {
    const k = (Math.max(0, Math.min(NR - 1, j)) * NC + Math.max(0, Math.min(NC - 1, i))) * 3;
    return [rest[k], rest[k + 1], rest[k + 2]];
  };
  const cat = (p0: number[], p1: number[], p2: number[], p3: number[], s: number) =>
    [0, 1, 2].map(
      (k) =>
        0.5 *
        (2 * p1[k] +
          (-p0[k] + p2[k]) * s +
          (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * s * s +
          (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * s * s * s)
    );
  const down = (i: number, v: number) => {
    const f = v * (NR - 1), j = Math.min(NR - 2, Math.floor(f));
    return cat(rp(j - 1, i), rp(j, i), rp(j + 1, i), rp(j + 2, i), f - j);
  };
  const at = (u: number, v: number) => {
    const f = u * (NC - 1), i = Math.min(NC - 2, Math.floor(f));
    return cat(down(Math.max(0, i - 1), v), down(i, v), down(i + 1, v), down(Math.min(NC - 1, i + 2), v), f - i);
  };

  const U = (NC - 1) * 3 + 1;
  const V = (NR - 1) * 3 + 1;
  const G: number[][][] = [];
  for (let jv = 0; jv < V; jv++) {
    const row: number[][] = [];
    for (let iu = 0; iu < U; iu++) row.push(at(iu / (U - 1), jv / (V - 1)));
    G.push(row);
  }

  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cr = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nz = (a: number[]) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  const NRM = G.map((row, jv) =>
    row.map((_p, iu) => {
      let q = nz(
        cr(
          sub(row[Math.min(U - 1, iu + 1)], row[Math.max(0, iu - 1)]),
          sub(G[Math.min(V - 1, jv + 1)][iu], G[Math.max(0, jv - 1)][iu])
        )
      );
      if (q[2] > 0) q = [-q[0], -q[1], -q[2]];
      return q;
    })
  );

  const wts = (iu: number, jv: number): Array<[number, number]> => {
    const cu = (iu / (U - 1)) * (NC - 1);
    const i0 = Math.min(NC - 2, Math.floor(cu));
    const fu = cu - i0;
    const cv = (jv / (V - 1)) * (NR - 1);
    const j0 = Math.min(NR - 2, Math.floor(cv));
    const fv = cv - j0;
    const bi = (j: number, i: number) => capeBase + j * NC + i;
    const raw: Array<[number, number]> = [
      [bi(j0, i0), (1 - fu) * (1 - fv)],
      [bi(j0, i0 + 1), fu * (1 - fv)],
      [bi(j0 + 1, i0), (1 - fu) * fv],
      [bi(j0 + 1, i0 + 1), fu * fv],
    ];
    return raw.filter((q) => q[1] > 1e-4);
  };

  const det = C.det ?? DET.cloth;
  const ids = new Map<string, number>();
  const L = Math.hypot(...sub(G[V - 1][(U - 1) >> 1], G[0][(U - 1) >> 1]));

  const V3 = (jv: number, iu: number, side: number, rg: number) => {
    const key = `${jv}:${iu}:${side}:${rg}`;
    const ex = ids.get(key);
    if (ex !== undefined) return ex;
    const p = G[jv][iu], q = NRM[jv][iu], o = CAPE_T * side;
    const nn = side > 0 ? q : [-q[0], -q[1], -q[2]];
    const id = pc.v(
      [p[0] + q[0] * o, p[1] + q[1] * o, p[2] + q[2] * o],
      [(iu / (U - 1)) * 0.6, (jv / (V - 1)) * L],
      side > 0 ? (jv === 0 ? 0.8 : 0.96) : 0.56,
      rg,
      det,
      wts(iu, jv),
      nn
    );
    ids.set(key, id);
    return id;
  };

  const tri = (a: number, b: number, c: number, want: number[]) => {
    const pa = pc.p.slice(a * 3, a * 3 + 3);
    const pb = pc.p.slice(b * 3, b * 3 + 3);
    const pcc = pc.p.slice(c * 3, c * 3 + 3);
    if (dot(cr(sub(pb, pa), sub(pcc, pa)), want) >= 0) pc.i.push(a, b, c);
    else pc.i.push(a, c, b);
  };

  const trim = (jv: number, iu: number) => Boolean(C.trim && (iu === 0 || iu === U - 2 || jv >= V - 2));
  for (let jv = 0; jv < V - 1; jv++) {
    for (let iu = 0; iu < U - 1; iu++) {
      for (const side of [1, -1]) {
        const rg = trim(jv, iu) ? REG.cloak2 : side > 0 ? REG.cloak : REG.cloak3;
        const want = NRM[jv][iu].map((x) => x * side);
        const a = V3(jv, iu, side, rg);
        const b = V3(jv, iu + 1, side, rg);
        const c = V3(jv + 1, iu, side, rg);
        const d = V3(jv + 1, iu + 1, side, rg);
        tri(a, c, b, want);
        tri(b, c, d, want);
      }
    }
  }
  pc.cape = { rest, NR, NC };
}

function clothGrid(
  pc: Piece,
  grid: number[][][],
  reg: (j: number, i: number) => number,
  det: number,
  weights: (x: number, y: number, z: number) => Array<[number, number]>,
  ao: (j: number) => number,
  cz: number,
  us = 1,
  vs = 1
): void {
  const J = grid.length, I = grid[0].length;
  const ids = new Map<string, number>();
  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nrm = (j: number, i: number) => {
    const r = grid[j];
    const e = sub(r[Math.min(I - 1, i + 1)], r[Math.max(0, i - 1)]);
    const f = sub(grid[Math.min(J - 1, j + 1)][i], grid[Math.max(0, j - 1)][i]);
    let n = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]];
    const p = r[i];
    if (n[0] * p[0] + n[2] * (p[2] - cz) < 0) n = [-n[0], -n[1], -n[2]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  };
  const V = (j: number, i: number, rg: number) => {
    const k = `${j}:${i}:${rg}`;
    const ex = ids.get(k);
    if (ex !== undefined) return ex;
    const p = grid[j][i];
    const id = pc.v([p[0], p[1], p[2]], [p[3] * 0.18 * us, p[1] * vs], ao(j), rg, det, weights(p[0], p[1], p[2]), nrm(j, i));
    ids.set(k, id);
    return id;
  };
  for (let j = 0; j < J - 1; j++) {
    for (let i = 0; i < I - 1; i++) {
      const rg = reg(j, i);
      const a = V(j, i, rg), b = V(j, i + 1, rg), c = V(j + 1, i, rg), d = V(j + 1, i + 1, rg);
      pc.i.push(a, c, b, b, c, d);
    }
  }
}

function cloakGarment(pc: Piece, body: BodyData, cloakKey: string, eq: OutfitEquipment, capeBase: number | null): void {
  const C = CLOAKS[cloakKey];
  if (!C) return;
  if (capeBase !== null) capePanel(pc, body, capeBase, C, eq);
  const clasp = cloakMantle(pc, body, C, eq);

  // Fur shoulder roll for Ranger / Wolf-Pelt / Bearhide cloaks
  if (C.collar === 'fur') {
    const D = Math.PI / 180;
    const SEG = 48;
    const cz = hullRing(body, 1.35, TORSO, SEG)?.cz ?? 0;
    const MANT = new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA, BI.head]);
    const weights = skinNear(body, new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA]), 0.10);
    const spec: Array<[number, number, number]> = [
      [1.615, 0.012, 0],
      [1.595, 0.032, 0.25],
      [1.568, 0.038, 0.55],
      [1.535, 0.022, 0.85],
    ];
    const rows: number[][][] = [];
    for (let j = 0; j < spec.length; j++) {
      const [y, o, k] = spec[j];
      const h = hullRing(body, y, MANT, SEG, cz, 0.025);
      if (!h) continue;
      const A = (34 + 22 * k) * D;
      const row: number[][] = [];
      for (let i = 0; i <= 24; i++) {
        const th = A + ((Math.PI * 2 - 2 * A) * i) / 24;
        const fi = ((th / (Math.PI * 2)) * SEG) % SEG;
        const i0 = Math.floor(fi);
        const rr = h.rad[i0] + cloakPad(eq, y) * 0.72 + o;
        row.push([Math.sin(th) * rr, y + (j === spec.length - 1 ? (hash(i * 2.3) - 0.5) * 0.02 : 0), cz + Math.cos(th) * rr, th]);
      }
      rows.push(row);
    }
    if (rows.length >= 2) {
      clothGrid(pc, rows, () => REG.cloak2, DET.rope, weights, (j) => (j === 0 ? 0.75 : 0.96), cz, 4, 0.05);
    }
  }

  // Brass or iron cloak clasp at the throat
  const [rg, dt] = C.clasp === 'brass' ? [REG.brass, DET.brass] : [REG.metal, DET.plate];
  for (const s of [-1, 1]) dome(pc, [s * 0.025, clasp.y, clasp.z - 0.003], [0.016, 0.016, 0.008], BI.chest, rg, dt, 1.5, 'z');
  box(pc, [0, clasp.y, clasp.z + 0.004], [0.025, 0.004, 0.003], BI.chest, rg, dt);
}

// ─── Boots & Footwear ────────────────────────────────────────────────────

const SHOE_SPECS: Record<string, { topY: number; det: number; cuffH: number }> = {
  turnshoes: { topY: 0.14, det: DET.leather, cuffH: 0.02 },
  boots: { topY: 0.31, det: DET.leather, cuffH: 0.045 },
  ridingboots: { topY: 0.43, det: DET.leather, cuffH: 0.05 },
  sabatons: { topY: 0.34, det: DET.plate, cuffH: 0.04 },
};

function simpleBoots(pc: Piece, body: BodyData, style: string): void {
  const spec = SHOE_SPECS[style] ?? SHOE_SPECS.boots;
  const reg = spec.det === DET.plate ? REG.metal : REG.feet;
  shell(pc, body, new Set<number>([BI.lSh, BI.rSh]), 0.005, spec.topY, 0.011, reg, spec.det);
  // Boot cuffs around upper shin
  for (const [b, s] of [[BI.lSh, 1], [BI.rSh, -1]] as const) {
    const P = body.pos, S = body.si;
    let cx = 0, cz = 0, cnt = 0, maxR = 0.055;
    for (let v = 0; v < body.n; v++) {
      if (S[v * 4] !== b) continue;
      const y = P[v * 3 + 1];
      if (Math.abs(y - spec.topY) > 0.025) continue;
      cx += P[v * 3]; cz += P[v * 3 + 2]; cnt++;
    }
    if (cnt < 4) continue;
    cx /= cnt; cz /= cnt;
    for (let v = 0; v < body.n; v++) {
      if (S[v * 4] !== b) continue;
      const y = P[v * 3 + 1];
      if (Math.abs(y - spec.topY) > 0.025) continue;
      maxR = Math.max(maxR, Math.hypot(P[v * 3] - cx, P[v * 3 + 2] - cz));
    }
    const SEG = 14;
    const rad = new Float32Array(SEG + 1).fill(maxR + 0.016);
    const rTop = { y: spec.topY + 0.006, cz, rad };
    const rBot = { y: spec.topY - spec.cuffH, cz, rad };
    const base = pc.p.length / 3;
    for (const [j, r] of [rTop, rBot].entries()) {
      for (let i = 0; i <= SEG; i++) {
        const th = (i / SEG) * Math.PI * 2;
        pc.v([cx + Math.sin(th) * r.rad[i], r.y, cz + Math.cos(th) * r.rad[i]], [th * 0.07, j * 0.05], j === 0 ? 0.96 : 0.82, spec.det === DET.plate ? REG.metal : REG.cuff, spec.det, [[b, 1]]);
      }
    }
    const W = SEG + 1;
    for (let i = 0; i < SEG; i++) {
      const a = base + i, bb = a + 1, c = a + W, d = c + 1;
      pc.i.push(a, c, bb, bb, c, d);
    }
    void s;
  }
}

export function buildOutfitPieces(
  body: BodyData,
  sh: number,
  thx: number,
  look: CharacterLook,
  eq: OutfitEquipment,
  capeBase: number | null
): OutfitBuildResult {
  const shDy = look.sex === 'f' || look.kind ? 0 : MALE_SHAPE.shDrop;
  const pc = new Piece();

  const belt = (rope: boolean) => {
    const s = band(pc, body, 0.985, 1.045, 0.025, BI.hips, TORSO_W, rope ? REG.rope : REG.leather, rope ? DET.rope : DET.leather, 0.8);
    if (s && !rope) box(pc, [0, 1.015, s.zf + 0.027], [0.026, 0.022, 0.007], BI.hips, REG.brass, DET.brass);
  };

  const top = (bones: Set<number>, yhi: number, t: number, det: number) =>
    shell(pc, body, bones, 0.99, body.neck ? 9 : yhi, t, REG.body, det, true);

  const collar = (det: number, h: number, t0 = 0.005) => {
    if (eq.head?.t === 'hood') return;
    if (body.neck) neckBand(pc, body, h, t0, t0 + 0.01, REG.body, det);
  };

  const bt = eq.body?.t;
  switch (bt) {
    case 'ragtunic':
      skirt(pc, body, 1.03, 0.78, { jag: 0.07, flare: 0.025 });
      belt(true);
      break;
    case 'tunic':
      skirt(pc, body, 1.03, 0.72);
      belt(false);
      break;
    case 'robe':
      skirt(pc, body, 1.03, 0.16, { off: 0.036, flare: 0.11 });
      belt(true);
      collar(DET.cloth, 0.028);
      break;
    case 'gambeson':
      top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lTh, BI.rTh]), 1.6, 0.013, DET.quilt);
      skirt(pc, body, 1.03, 0.60, { det: DET.quilt, off: 0.028 });
      collar(DET.quilt, 0.034, 0.013);
      belt(false);
      break;
    case 'jerkin':
      top(TORSO_W, 1.52, 0.010, DET.leather);
      skirt(pc, body, 1.03, 0.78, { det: DET.leather, off: 0.024 });
      collar(DET.leather, 0.026, 0.010);
      belt(false);
      break;
    case 'mail':
      top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]), 1.6, 0.010, DET.mail);
      skirt(pc, body, 1.03, 0.62, { det: DET.mail, off: 0.025 });
      collar(DET.mail, 0.034, 0.010);
      belt(false);
      break;
    case 'brigandine':
      top(TORSO_W, 1.54, 0.016, DET.rivets);
      skirt(pc, body, 1.03, 0.66, { det: DET.rivets, off: 0.030 });
      belt(false);
      for (const s of [1, -1]) {
        dome(pc, [s * (sh + 0.024), 1.49 + shDy, -0.004], [0.082, 0.070, 0.088], s > 0 ? BI.lUA : BI.rUA, REG.metal, DET.plate, 1.45);
      }
      break;
    case 'lightplate':
      top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]), 1.58, 0.015, DET.plate);
      skirt(pc, body, 1.03, 0.70, { det: DET.mail, off: 0.028 });
      collar(DET.plate, 0.030, 0.015);
      belt(false);
      for (const s of [1, -1]) {
        dome(pc, [s * (sh + 0.024), 1.49 + shDy, -0.004], [0.084, 0.072, 0.088], s > 0 ? BI.lUA : BI.rUA, REG.metal, DET.plate, 1.45);
      }
      break;
    case 'heavyplate':
      top(new Set([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lTh, BI.rTh]), 1.6, 0.019, DET.plate);
      skirt(pc, body, 1.03, 0.64, { det: DET.plate, off: 0.032, flare: 0.036 });
      collar(DET.plate, 0.038, 0.019);
      belt(false);
      for (const s of [1, -1]) {
        const bUA = s > 0 ? BI.lUA : BI.rUA;
        dome(pc, [s * (sh + 0.028), 1.495 + shDy, -0.004], [0.095, 0.082, 0.098], bUA, REG.metal, DET.plate, 1.5);
        dome(pc, [s * (sh + 0.040), 1.445 + shDy, -0.004], [0.072, 0.056, 0.078], bUA, REG.metal, DET.plate, 1.4);
      }
      break;
  }

  // Leg armor / knee cops
  const lt = eq.legs?.t;
  if (lt === 'heavygreaves') {
    shell(pc, body, new Set([BI.lTh, BI.rTh, BI.lSh, BI.rSh]), 0.30, 0.90, 0.012, REG.metal, DET.plate);
    for (const s of [1, -1]) {
      dome(pc, [s * thx, 0.485, 0.048], [0.056, 0.062, 0.036], s > 0 ? BI.lSh : BI.rSh, REG.metal, DET.plate, 1.5, 'z');
    }
  } else if (lt === 'lightgreaves') {
    shell(pc, body, new Set([BI.lSh, BI.rSh]), 0.28, 0.56, 0.010, REG.metal, DET.plate);
    for (const s of [1, -1]) {
      dome(pc, [s * thx, 0.485, 0.045], [0.050, 0.055, 0.032], s > 0 ? BI.lSh : BI.rSh, REG.metal, DET.plate, 1.45, 'z');
    }
  }

  // Tabard / Surcoat / Apron
  const ov = eq.over?.t;
  const D = Math.PI / 180;
  if (ov === 'tabard' || ov === 'surcoat') {
    const hem = ov === 'surcoat' ? 0.46 : 0.62;
    drape(pc, body, 1.48, hem, -44 * D, 44 * D, { reg: REG.trim, off: 0.038, flare: 0.048, jag: 0.02 });
    drape(pc, body, 1.48, hem, 136 * D, 224 * D, { reg: REG.trim, off: 0.038, flare: 0.048, jag: 0.02 });
  } else if (ov === 'apron') {
    drape(pc, body, 1.36, 0.52, -58 * D, 58 * D, { reg: REG.leather, det: DET.leather, off: 0.040, flare: 0.04 });
  }

  // Footwear
  if (eq.feet?.t) simpleBoots(pc, body, eq.feet.t);

  // Verlet Cloth Cape + Mantle + Fur Collar / Clasp
  if (eq.cloak?.t) cloakGarment(pc, body, eq.cloak.t, eq, capeBase);

  return {
    parts: pc.p.length ? [pc.out()] : [],
    hide: pc.hide,
    hoseTop: pc.hoseTop,
    sole: pc.sole ? new Float32Array(pc.sole) : null,
    cape: pc.cape,
  };
}
