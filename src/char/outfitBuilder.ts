import type { BodyData, CharacterLook } from './charAssets';
import { smoothstep } from './charAssets';
import { armorSpec, BI, CAPE, CAPE_T, CLOAKS, type CloakSpec, DET, MALE_SHAPE, REG } from './rigDefs';

export interface OutfitEquipment {
  body?: { t: string }; legs?: { t: string }; feet?: { t: string };
  head?: { t: string }; cloak?: { t: string }; over?: { t: string };
}

export interface BuiltPart {
  n: number; pos: Float32Array; nrm: Float32Array; uv: Float32Array;
  ao: Float32Array | Uint8Array; reg: Float32Array | null; det: Float32Array | null;
  col?: Float32Array; si: Uint16Array | Uint8Array; sw: Float32Array | Uint8Array;
  index: Uint32Array | Uint16Array; fist?: Float32Array; fistN?: Float32Array; neckP?: Float32Array;
}

export interface OutfitBuildResult {
  parts: BuiltPart[]; hide: Set<number>; hoseTop: number | null;
  cape: { rest: Float32Array; NR: number; NC: number } | null;
}

const TORSO = new Set<number>([BI.hips, BI.spine, BI.chest]);
const LEGS = new Set<number>([BI.hips, BI.lTh, BI.rTh, BI.lSh, BI.rSh]);
const TORSO_W = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lTh, BI.rTh]);
const UPPER_ARMS = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]);
const FULL_ARMS = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lTh, BI.rTh]);
const hash = (x: number) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };
const sub3 = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot3 = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

interface Corner { p: number[]; n: number[]; ao: number; w: Array<[number, number]>; b0: number; g: number[]; }

class Piece {
  p: number[] = []; u: number[] = []; ao: number[] = []; reg: number[] = []; det: number[] = [];
  si: number[] = []; sw: number[] = []; i: number[] = []; col: number[] = []; n: number[] = [];
  hide = new Set<number>(); colFn: ((y: number) => number) | null = null;
  hoseTop: number | null = null; cape: { rest: Float32Array; NR: number; NC: number } | null = null;

  v(p: number[], uv: [number, number], ao: number, reg: number, det: number, bones: Array<[number, number]>, nrm: number[] | null = null): number {
    const k = this.p.length / 3;
    const us = det === DET.quilt ? 2 : 1;
    this.p.push(p[0], p[1], p[2]);
    this.u.push(uv[0] * us, uv[1] * us);
    this.ao.push(ao); this.reg.push(reg); this.det.push(det);
    this.col.push(this.colFn ? this.colFn(p[1]) : 0);
    this.n.push(nrm ? nrm[0] : NaN, nrm ? nrm[1] : 0, nrm ? nrm[2] : 0);
    const b = bones.slice(0, 4);
    while (b.length < 4) b.push([0, 0]);
    const tot = b.reduce((s, x) => s + x[1], 0) || 1;
    for (const [bi, w] of b) { this.si.push(bi); this.sw.push(w / tot); }
    return k;
  }

  out(): BuiltPart {
    const n = this.p.length / 3;
    const pos = new Float32Array(this.p), nrm = new Float32Array(n * 3), idx = new Uint32Array(this.i);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
    }
    for (let i = 0; i < n; i++) {
      if (!Number.isNaN(this.n[i * 3])) { nrm[i * 3] = this.n[i * 3]; nrm[i * 3 + 1] = this.n[i * 3 + 1]; nrm[i * 3 + 2] = this.n[i * 3 + 2]; }
      const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
      nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l;
    }
    return {
      n, pos, nrm, uv: new Float32Array(this.u), ao: new Float32Array(this.ao),
      reg: new Float32Array(this.reg), det: new Float32Array(this.det), col: new Float32Array(this.col),
      si: new Uint16Array(this.si), sw: new Float32Array(this.sw), index: idx,
    };
  }
}

function corner(body: BodyData, v: number, g: number[]): Corner {
  const { pos: P, nrm: N, si: S, sw: W } = body;
  const w: Array<[number, number]> = [];
  for (let q = 0; q < 4; q++) if (W[v * 4 + q] > 0) w.push([S[v * 4 + q], W[v * 4 + q] / 255]);
  return { p: [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], n: [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], ao: body.ao[v] / 255, w, b0: S[v * 4], g };
}

function mixCorner(a: Corner, b: Corner, s: number): Corner {
  const L = (x: number, y: number) => x + (y - x) * s;
  const p = [L(a.p[0], b.p[0]), L(a.p[1], b.p[1]), L(a.p[2], b.p[2])];
  const n = norm3([L(a.n[0], b.n[0]), L(a.n[1], b.n[1]), L(a.n[2], b.n[2])]);
  const m = new Map<number, number>();
  for (const [bi, w] of a.w) m.set(bi, (m.get(bi) || 0) + w * (1 - s));
  for (const [bi, w] of b.w) m.set(bi, (m.get(bi) || 0) + w * s);
  return { p, n, ao: L(a.ao, b.ao), w: [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4), b0: s < 0.5 ? a.b0 : b.b0, g: a.g.map((x, k) => L(x, b.g[k])) };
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
    const arm = c.b0 === BI.lUA || c.b0 === BI.rUA || c.b0 === BI.lFA || c.b0 === BI.rFA;
    const k = arm ? 0.05 : 0.16;
    return [arm ? Math.atan2(c.p[2], Math.abs(c.p[0]) - 0.23) * k : Math.atan2(c.p[0], c.p[2]) * k, k];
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

function buildNeckUpperField(body: BodyData, hHi: number, hLo: number): Float32Array {
  const B = body.neckP || body.pos, hi = body.neckF!(hHi), lo = body.neckF!(hLo);
  const up = new Float32Array(body.n), { si, sw } = body;
  for (let v = 0; v < body.n; v++) {
    const x = B[v * 3], dz = B[v * 3 + 2] + 0.01;
    const f = Math.max(0, dz / (Math.hypot(x, dz) || 1)) ** 2 * 0.6;
    up[v] = hi[v] + (lo[v] - hi[v]) * f;
    let hw = 0;
    for (let k = 0; k < 4; k++) if (si[v * 4 + k] === BI.head) hw += sw[v * 4 + k] / 255;
    if (hw > 0.35 || (B[v * 3 + 1] > 1.622 && B[v * 3 + 2] > 0.045)) up[v] = Math.max(up[v], 0.5);
  }
  return up;
}

function hullRing(body: BodyData, yc: number, bones: Set<number>, seg: number, cz: number | null = null, dy = 0.022): { cz: number; rad: Float32Array } | null {
  const { pos: P, si: S } = body;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < body.n; i++) {
    if (Math.abs(P[i * 3 + 1] - yc) > dy || !bones.has(S[i * 4])) continue;
    const x = Math.abs(P[i * 3]), z = P[i * 3 + 2];
    pts.push([x, z], [-x, z]);
  }
  if (pts.length < 12) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Array<[number, number]> = [], up: Array<[number, number]> = [];
  for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const H = lo.slice(0, -1).concat(up.slice(0, -1));
  if (cz === null) {
    let a = 1, b = -1;
    for (const p of H) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); }
    cz = (a + b) / 2;
  }
  const rad = new Float32Array(seg + 1);
  for (let i = 0; i <= seg; i++) {
    const th = (i / seg) * Math.PI * 2, dx = Math.sin(th), dz = Math.cos(th);
    let best = 0;
    for (let k = 0; k < H.length; k++) {
      const A = H[k], B = H[(k + 1) % H.length], ex = B[0] - A[0], ez = B[1] - A[1], den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const ax = A[0], az = A[1] - cz, t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
      if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.max(best, t);
    }
    rad[i] = best;
  }
  return { cz, rad };
}

function skinNear(body: BodyData, bones: Set<number>, r = 0.05) {
  const { pos: P, si: S, sw: W } = body;
  const vs: number[] = [];
  for (let v = 0; v < body.n; v++) if (bones.has(S[v * 4])) vs.push(v);
  return (x: number, y: number, z: number): Array<[number, number]> => {
    let bd = 1e9;
    const d2 = new Float32Array(vs.length);
    for (let k = 0; k < vs.length; k++) {
      const v = vs[k], d = (P[v * 3] - x) ** 2 + (P[v * 3 + 1] - y) ** 2 + (P[v * 3 + 2] - z) ** 2;
      d2[k] = d; if (d < bd) bd = d;
    }
    const lim = (Math.sqrt(bd) + r) ** 2, m = new Map<number, number>();
    for (let k = 0; k < vs.length; k++) {
      if (d2[k] > lim) continue;
      const v = vs[k], f = Math.exp(-(d2[k] - bd) / (r * r * 0.25));
      for (let q = 0; q < 4; q++) if (W[v * 4 + q] > 0) m.set(S[v * 4 + q], (m.get(S[v * 4 + q]) || 0) + (W[v * 4 + q] / 255) * f);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  };
}

function loft(
  pc: Piece, rings: Array<{ y: number; cz: number; rad: Float32Array; f?: number }>, seg: number, reg: number, det: number,
  weights: (x: number, y: number, z: number) => Array<[number, number]>, aoFn: (y: number, j: number) => number, jag = 0
): void {
  const base = pc.p.length / 3;
  const rm = rings.reduce((s, r) => s + r.rad[0], 0) / Math.max(1, rings.length);
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      const y = r.y + (jag && j === rings.length - 1 ? (hash(i * 1.37 + 3) - 0.5) * jag + (i % 2 ? jag * 0.3 : 0) : 0);
      const x = r.rad[i] * Math.sin(th), z = r.cz + r.rad[i] * Math.cos(th);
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

function skirt(pc: Piece, body: BodyData, top: number, hem: number, o: { off?: number; flare?: number; reg?: number; det?: number; jag?: number } = {}): void {
  const off = (o.off ?? 0.02) * 0.65, flare = o.flare ?? 0.03, SEG = 26;
  const BONES_SET = new Set<number>([...LEGS, ...TORSO]);
  const n = Math.max(4, Math.round((top - hem) / 0.055));
  const cz = hullRing(body, 0.93, BONES_SET, SEG)?.cz ?? 0;
  const rings: Array<{ y: number; cz: number; rad: Float32Array; f: number }> = [];
  let last: { y: number; cz: number; rad: Float32Array; f: number } | null = null;
  for (let k = 0; k <= n; k++) {
    const y = top - ((top - hem) * k) / n, h = hullRing(body, y, BONES_SET, SEG, cz) || last;
    if (!h) continue;
    const t = k / n, f = off + flare * t * t, rad = new Float32Array(SEG + 1);
    for (let i = 0; i <= SEG; i++) {
      rad[i] = h.rad[i] + f;
      if (last && y < 1.0) rad[i] = Math.max(rad[i], last.rad[i] * 0.99 + (f - last.f));
    }
    last = { y, cz, rad, f }; rings.push(last);
  }
  const longSkirt = hem < 0.45;
  const weights = (x: number, y: number): Array<[number, number]> => {
    const t = Math.min(1, Math.max(0, (0.95 - y) / 0.25));
    const w = Math.min(1, Math.max(0, (x / (longSkirt ? 0.095 : 0.14)) * 0.5 + 0.5));
    const shMax = longSkirt ? 0.86 : 0.5;
    const sh = Math.min(shMax, Math.max(0, (0.52 - y) / 0.32) * shMax);
    if (longSkirt && sh > 0.01) return [[BI.lTh, w * (1 - sh)], [BI.rTh, (1 - w) * (1 - sh)], [BI.lSh, w * sh], [BI.rSh, (1 - w) * sh]];
    return [[BI.hips, 1 - t], [BI.lTh, t * w * (1 - sh)], [BI.rTh, t * (1 - w) * (1 - sh)], [x > 0 ? BI.lSh : BI.rSh, t * sh]];
  };
  pc.colFn = (y) => Math.min(1, Math.max(0, (top + 0.01 - y) / 0.12));
  loft(pc, rings, SEG, o.reg ?? REG.body, o.det ?? DET.cloth, weights, (_y, j) => (j === 0 ? 0.72 : 0.86 + 0.14 * Math.min(1, j / 2)), o.jag || 0);
  pc.colFn = null;
  pc.hoseTop = Math.min(pc.hoseTop ?? 9, top - 0.08);
  const { pos: P, si: S, index: I } = body, lo = hem + (longSkirt ? 0.04 : 0.14), hi = top - 0.08;
  const under = (v: number) => (LEGS.has(S[v * 4]) || TORSO.has(S[v * 4])) && P[v * 3 + 1] > lo && P[v * 3 + 1] < hi;
  for (let k = 0; k < I.length; k += 3) if (under(I[k]) && under(I[k + 1]) && under(I[k + 2])) pc.hide.add(k / 3);
}

function band(pc: Piece, body: BodyData, y0: number, y1: number, off: number, bone: number, bones: Set<number>, reg: number, det: number, aoTop = 0.9): { zf: number; rx: number } | null {
  const h = hullRing(body, (y0 + y1) / 2, bones, 24, null, Math.max(0.03, (y1 - y0) / 2));
  if (!h) return null;
  const rad = h.rad.map((v) => v + off);
  loft(pc, [{ y: y1, cz: h.cz, rad }, { y: y0, cz: h.cz, rad }], 24, reg, det, () => [[bone, 1]], (_y, j) => (j ? aoTop : 1));
  return { zf: h.cz + h.rad[0], rx: h.rad[6] };
}

function box(pc: Piece, c: [number, number, number], h: [number, number, number], bone: number, reg: number, det: number): void {
  const v: number[] = [];
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) {
    v.push(pc.v([c[0] + dx * h[0], c[1] + dy * h[1], c[2] + dz * h[2]], [dx * h[0] + dz * h[2], dy * h[1]], 1, reg, det, [[bone, 1]]));
  }
  for (const [a, b, c2, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
    pc.i.push(v[a], v[b], v[c2], v[a], v[c2], v[d]);
  }
}

function dome(pc: Piece, c: [number, number, number], r: [number, number, number], bone: number, reg: number, det: number, latMax = 1.75, face: 'z' | null = null): void {
  const base = pc.p.length / 3, nl = 6, ns = 14;
  for (let j = 0; j <= nl; j++) for (let i = 0; i <= ns; i++) {
    const la = (j / nl) * latMax, lo = (i / ns) * Math.PI * 2;
    let d = [Math.sin(la) * Math.sin(lo), Math.cos(la), Math.sin(la) * Math.cos(lo)];
    if (face === 'z') d = [d[0], d[2] * 0.9, d[1]];
    pc.v([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], [lo * 0.06, la * 0.06], 0.78 + 0.22 * Math.cos(la * 0.5), reg, det, [[bone, 1]]);
  }
  for (let j = 0; j < nl; j++) for (let i = 0; i < ns; i++) {
    const a = base + j * (ns + 1) + i, b = a + 1, cc = a + ns + 1, d = cc + 1;
    pc.i.push(a, cc, b, b, cc, d);
  }
}

function shell(pc: Piece, body: BodyData, bones: Set<number>, ylo: number, yhi: number, t: number, reg: number, det: number, neck = false): void {
  const { pos: P, si: S, sw: W, index: I } = body, nk = neck && body.neck ? body.neck : null;
  const G = new Array<number[]>(body.n);
  const g = (v: number): number[] => {
    if (G[v]) return G[v];
    let w = 0;
    for (let q = 0; q < 4; q++) if (bones.has(S[v * 4 + q])) w += W[v * 4 + q] / 255;
    const y = P[v * 3 + 1], f = [w - 0.5, (y - ylo) / 0.05, (yhi - y) / 0.05];
    if (nk) f.push(-nk[v]);
    return (G[v] = f);
  };
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]], gs = tri.map(g), nf = gs[0].length;
    if (gs[0].some((_, f) => gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0)) continue;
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
  const nk = body.neck, I = body.index, up = buildNeckUpperField(body, h, h / 2);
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

function drape(pc: Piece, body: BodyData, top: number, hem: number, th0: number, th1: number, o: { off?: number; flare?: number; reg?: number; det?: number; jag?: number } = {}): void {
  const off = o.off ?? 0.036, flare = o.flare ?? 0.045, n = Math.max(4, Math.round((top - hem) / 0.06));
  type DrapeRing = { y: number; rx: number; zf: number; zb: number };
  const rings: DrapeRing[] = [];
  let last: DrapeRing | null = null;
  for (let k = 0; k <= n; k++) {
    const y = top - ((top - hem) * k) / n, t = k / n, h = hullRing(body, y, y > 1.0 ? TORSO : LEGS, 24);
    if (!h && !last) continue;
    const f = off + flare * t * t;
    const r: DrapeRing = { y, rx: (h ? h.rad[6] : last!.rx - f) + f, zf: (h ? h.cz + h.rad[0] : last!.zf - f) + f, zb: (h ? h.rad[12] - h.cz : last!.zb - f) + f };
    if (last && y < 1.0) { r.rx = Math.max(r.rx, last.rx * 0.98); r.zf = Math.max(r.zf, last.zf * 0.97); r.zb = Math.max(r.zb, last.zb * 0.97); }
    rings.push(r); last = r;
  }
  const weights = (x: number, y: number): Array<[number, number]> => {
    if (y > 1.32) return [[BI.chest, 1]];
    if (y > 1.06) { const k = (y - 1.06) / 0.26; return [[BI.chest, k], [BI.spine, 1 - k]]; }
    if (y > 0.98) return [[BI.spine, (y - 0.98) / 0.08], [BI.hips, 1 - (y - 0.98) / 0.08]];
    const t = Math.min(1, Math.max(0, (0.98 - y) / 0.3)), w = Math.min(1, Math.max(0, (x / 0.14) * 0.5 + 0.5));
    return [[BI.hips, 1 - t], [BI.lTh, t * w], [BI.rTh, t * (1 - w)]];
  };
  const seg = 14, base = pc.p.length / 3, jag = o.jag || 0;
  pc.colFn = (y) => Math.min(1, Math.max(0, (1.0 - y) / 0.12));
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const th = th0 + ((th1 - th0) * i) / seg, c = Math.cos(th);
      const y = r.y + (jag && j === rings.length - 1 ? (hash(i * 1.37 + 3 + th0) - 0.5) * jag : 0);
      const x = r.rx * Math.sin(th), z = c * (c > 0 ? r.zf : r.zb);
      pc.v([x, y, z], [th * 0.2, y], j === 0 ? 0.78 : 0.92, o.reg ?? REG.hood, o.det ?? DET.cloth, weights(x, y));
    }
  });
  pc.colFn = null;
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = base + j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    pc.i.push(a, c, b, b, c, d);
  }
}

function cloakPad(eq: OutfitEquipment, y: number): number {
  const as = armorSpec(eq.body?.t), ov = eq.over?.t;
  let p = y > 1.57 ? 0.015 : y > 1.5 ? 0.032 - ((y - 1.5) / 0.07) * 0.017 : 0.032;
  if (y > 0.98) p += as.cloakTorso * smoothstep(1.615, 1.545, y);
  if (y > 1.52 && y < 1.6) p += as.cloakNeck;
  if (as.skirt && y < 1.04) { const t = Math.min(1, (1.03 - y) / (1.03 - as.skirt[0])); p += as.skirt[2] + as.skirt[1] * t * t + 0.012; }
  if (ov === 'tabard' || ov === 'surcoat') {
    const hem = ov === 'surcoat' ? 0.42 : 0.6, t = Math.min(1, Math.max(0, (1.5 - y) / (1.5 - hem)));
    p += 0.028 + 0.045 * t * t;
  }
  return p;
}

function cloakMantle(pc: Piece, body: BodyData, C: CloakSpec, eq: OutfitEquipment): { y: number; z: number } {
  const { pos: P, si: S, sw: W, index: I, neck: nk } = body, B = body.neckP || P;
  const MANT = new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA]);
  const as = armorSpec(eq.body?.t), shirtT = as.shirtT;
  const hCol = C.collar === 'band' || C.collar === 'trim' || C.collar === 'wrap' ? 0.026 : 0.018;
  const up = nk && body.neckF ? buildNeckUpperField(body, hCol, hCol * 0.45) : null;
  const G = new Array<number[]>(body.n);
  const g = (v: number) => {
    if (G[v]) return G[v];
    let wm = 0;
    for (let q = 0; q < 4; q++) if (MANT.has(S[v * 4 + q])) wm += W[v * 4 + q] / 255;
    const bx = B[v * 3], by = B[v * 3 + 1], dz = B[v * 3 + 2] + 0.01, rr = Math.hypot(bx, dz) || 1;
    const frontK = Math.max(0, dz / rr), sideK = Math.abs(bx) / rr;
    const yBase = 1.43 + 0.045 * sideK * sideK, yCut = yBase + ((C.wrap ? 1.46 : 1.565) - yBase) * Math.pow(frontK, 1.35);
    const armLim = as.pauldron > 0 ? (as.pauldron >= 2 ? 0.128 : 0.144) - 0.014 * frontK : 0.224;
    return (G[v] = [wm - 0.35, up ? -up[v] : (1.61 - by) / 0.05, (by - yCut) / 0.04, (armLim - Math.abs(bx)) / 0.04]);
  };
  const det = C.det ?? DET.cloth, regRim = C.trim || C.collar === 'trim' ? REG.cloak2 : REG.cloak;
  const offAt = (c: Corner) => {
    let o = shirtT + 0.014;
    if (as.collar && c.p[1] > 1.55) o += 0.008 * smoothstep(1.54, 1.59, c.p[1]);
    if (eq.head?.t === 'hood') o += 0.008 * smoothstep(1.61, 1.5, c.p[1]);
    return o;
  };
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]], gs = tri.map(g);
    if (gs[0].some((_, f) => gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0)) continue;
    let cs = tri.map((v, j) => corner(body, v, gs[j]));
    const full = cs;
    for (let f = 0; f < 4 && cs.length >= 3; f++) cs = clipPoly(cs, f);
    emitPoly(pc, cs, offAt, REG.cloak, det);
    if (cs.length >= 3 && gs.some((q) => q.some((x) => x < 0))) {
      for (let f = 0; f < 4; f++) {
        let q = full;
        for (let o = 0; o < 4 && q.length >= 3; o++) if (o !== f) q = clipPoly(q, o);
        const e = q.length >= 3 ? edgeOf(q, f) : null;
        if (e) emitRim(pc, e[0], e[1], shirtT + 0.002, offAt(e[0]), f === 1 || f === 2 ? regRim : REG.cloak, det);
      }
    }
  }
  let cy = 1.585, czClasp = -9, bestD = 1e9;
  for (let v = 0; v < body.n; v++) {
    const bx = B[v * 3], by = B[v * 3 + 1], bz = B[v * 3 + 2];
    if (bz <= 0 || Math.abs(bx) > 0.03) continue;
    const d = (nk ? Math.abs(nk[v]) : Math.abs(by - 1.585)) + Math.abs(bx) * 2;
    if (d < bestD) { bestD = d; cy = P[v * 3 + 1]; czClasp = P[v * 3 + 2]; }
  }
  return { y: cy, z: czClasp > -8 ? czClasp + shirtT + 0.015 : 0.095 };
}

function capePanel(pc: Piece, body: BodyData, capeBase: number, C: CloakSpec, eq: OutfitEquipment): void {
  const { NC, NR } = CAPE, { pos: P, si: S, n } = body, hem = C.hem;
  const ARM = new Set<number>([BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lHand, BI.rHand, BI.head]);
  const prof = new Float32Array(100);
  let yt = 0, zt = 0, W = 0.22, zn = 0;
  for (let v = 0; v < n; v++) {
    const b = S[v * 4], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], ax = Math.abs(x);
    if (ax < 0.2 && !ARM.has(b)) { const k = Math.floor(y / 0.02); if (k >= 0 && k < 100) prof[k] = Math.min(prof[k], z); }
    if ((b === BI.chest || b === BI.lUA || b === BI.rUA) && Math.abs(ax - 0.15) < 0.025 && z > -0.09 && z < 0.07 && y > yt) { yt = y; zt = z; }
    if ((b === BI.lUA || b === BI.rUA) && y > 1.36 && y < 1.5) W = Math.max(W, ax + 0.012);
  }
  for (let v = 0; v < n; v++) {
    const b = S[v * 4];
    if (Math.abs(P[v * 3]) < 0.04 && Math.abs(P[v * 3 + 1] - yt) < 0.02 && (b === BI.head || !ARM.has(b))) zn = Math.min(zn, P[v * 3 + 2]);
  }
  const k1 = Math.floor((yt - 0.07) / 0.02);
  const backAt = (y: number) => { let z = 0; for (let k = Math.max(0, Math.floor(y / 0.02)); k <= k1; k++) z = Math.min(z, prof[k]); return z; };
  const pad = (y: number) => cloakPad(eq, y);
  const W0 = (W + (eq.body?.t === 'brigandine' ? 0.024 : 0)) * (C.wMul || 1);
  const y0 = yt + pad(yt) * 0.72, y1 = y0 - 0.13, ys = [y0, y1];
  for (let j = 2; j < NR; j++) ys.push(y1 + ((hem - y1) * (j - 1)) / (NR - 2));

  const rest = new Float32Array(NR * NC * 3);
  const setP = (j: number, i: number, x: number, y: number, z: number) => { const k = (j * NC + i) * 3; rest[k] = x; rest[k + 1] = y; rest[k + 2] = z; };
  const wTop = Math.min(W0 * (C.wrap ? 0.94 : 0.82), C.wrap ? W + 0.04 : W * 0.85);
  for (let i = 0; i < NC; i++) {
    const e = (2 * i) / (NC - 1) - 1, e2 = e * e;
    setP(0, i, e * wTop, y0 + 0.008 * (1 - e2) - 0.034 * e2, (zn - pad(y0) * 0.85 - CAPE_T) * (1 - e2) + (zt + (C.wrap ? 0.01 : -0.012)) * e2);
  }
  const wrapZ = C.wrap ? 0.044 : 0.022;
  for (let j = 1; j < NR; j++) {
    const y = ys[j], t = (y1 - y) / (y1 - hem), w = W0 * (1 + C.flare * t * t), z = backAt(y) - pad(y) - CAPE_T - 0.012;
    for (let i = 0; i < NC; i++) { const e = (2 * i) / (NC - 1) - 1; setP(j, i, e * w, y, z + wrapZ * e * e); }
  }
  const rp = (j: number, i: number) => { const k = (Math.max(0, Math.min(NR - 1, j)) * NC + Math.max(0, Math.min(NC - 1, i))) * 3; return [rest[k], rest[k + 1], rest[k + 2]]; };
  const cat = (p0: number[], p1: number[], p2: number[], p3: number[], s: number) =>
    [0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * s + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * s * s + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * s * s * s));
  const down = (i: number, v: number) => { const f = v * (NR - 1), j = Math.min(NR - 2, Math.floor(f)); return cat(rp(j - 1, i), rp(j, i), rp(j + 1, i), rp(j + 2, i), f - j); };
  const at = (u: number, v: number) => { const f = u * (NC - 1), i = Math.min(NC - 2, Math.floor(f)); return cat(down(Math.max(0, i - 1), v), down(i, v), down(i + 1, v), down(Math.min(NC - 1, i + 2), v), f - i); };

  const U = (NC - 1) * 3 + 1, V = (NR - 1) * 3 + 1;
  const G = Array.from({ length: V }, (_, jv) => Array.from({ length: U }, (_, iu) => at(iu / (U - 1), jv / (V - 1))));
  const NRM = G.map((row, jv) => row.map((_p, iu) => {
    const q = norm3(cross3(sub3(row[Math.min(U - 1, iu + 1)], row[Math.max(0, iu - 1)]), sub3(G[Math.min(V - 1, jv + 1)][iu], G[Math.max(0, jv - 1)][iu])));
    return q[2] > 0 ? [-q[0], -q[1], -q[2]] : q;
  }));
  const wts = (iu: number, jv: number): Array<[number, number]> => {
    const cu = (iu / (U - 1)) * (NC - 1), i0 = Math.min(NC - 2, Math.floor(cu)), fu = cu - i0;
    const cv = (jv / (V - 1)) * (NR - 1), j0 = Math.min(NR - 2, Math.floor(cv)), fv = cv - j0;
    const bi = (j: number, i: number) => capeBase + j * NC + i;
    return ([[bi(j0, i0), (1 - fu) * (1 - fv)], [bi(j0, i0 + 1), fu * (1 - fv)], [bi(j0 + 1, i0), (1 - fu) * fv], [bi(j0 + 1, i0 + 1), fu * fv]] as Array<[number, number]>).filter((q) => q[1] > 1e-4);
  };
  const det = C.det ?? DET.cloth, ids = new Map<string, number>();
  const L = Math.hypot(...sub3(G[V - 1][(U - 1) >> 1], G[0][(U - 1) >> 1]));
  const V3 = (jv: number, iu: number, side: number, rg: number) => {
    const key = `${jv}:${iu}:${side}:${rg}`, ex = ids.get(key);
    if (ex !== undefined) return ex;
    const p = G[jv][iu], q = NRM[jv][iu], o = CAPE_T * side;
    const id = pc.v([p[0] + q[0] * o, p[1] + q[1] * o, p[2] + q[2] * o], [(iu / (U - 1)) * 0.6, (jv / (V - 1)) * L], side > 0 ? (jv === 0 ? 0.8 : 0.96) : 0.56, rg, det, wts(iu, jv), side > 0 ? q : [-q[0], -q[1], -q[2]]);
    ids.set(key, id); return id;
  };
  const tri = (a: number, b: number, c: number, want: number[]) => {
    const pa = pc.p.slice(a * 3, a * 3 + 3), pb = pc.p.slice(b * 3, b * 3 + 3), pcc = pc.p.slice(c * 3, c * 3 + 3);
    if (dot3(cross3(sub3(pb, pa), sub3(pcc, pa)), want) >= 0) pc.i.push(a, b, c); else pc.i.push(a, c, b);
  };
  for (let jv = 0; jv < V - 1; jv++) for (let iu = 0; iu < U - 1; iu++) {
    const isTrim = Boolean(C.trim && (iu === 0 || iu === U - 2 || jv >= V - 2));
    for (const side of [1, -1]) {
      const rg = isTrim ? REG.cloak2 : side > 0 ? REG.cloak : REG.cloak3, want = NRM[jv][iu].map((x) => x * side);
      const a = V3(jv, iu, side, rg), b = V3(jv, iu + 1, side, rg), c = V3(jv + 1, iu, side, rg), d = V3(jv + 1, iu + 1, side, rg);
      tri(a, c, b, want); tri(b, c, d, want);
    }
  }
  pc.cape = { rest, NR, NC };
}

function clothGrid(pc: Piece, grid: number[][][], reg: (j: number, i: number) => number, det: number, weights: (x: number, y: number, z: number) => Array<[number, number]>, ao: (j: number) => number, cz: number, us = 1, vs = 1): void {
  const J = grid.length, I = grid[0].length, ids = new Map<string, number>();
  const nrm = (j: number, i: number) => {
    const r = grid[j], e = sub3(r[Math.min(I - 1, i + 1)], r[Math.max(0, i - 1)]), f = sub3(grid[Math.min(J - 1, j + 1)][i], grid[Math.max(0, j - 1)][i]);
    let n = cross3(f, e);
    if (n[0] * r[i][0] + n[2] * (r[i][2] - cz) < 0) n = [-n[0], -n[1], -n[2]];
    return norm3(n);
  };
  const V = (j: number, i: number, rg: number) => {
    const k = `${j}:${i}:${rg}`, ex = ids.get(k);
    if (ex !== undefined) return ex;
    const p = grid[j][i], id = pc.v([p[0], p[1], p[2]], [p[3] * 0.18 * us, p[1] * vs], ao(j), rg, det, weights(p[0], p[1], p[2]), nrm(j, i));
    ids.set(k, id); return id;
  };
  for (let j = 0; j < J - 1; j++) for (let i = 0; i < I - 1; i++) {
    const rg = reg(j, i), a = V(j, i, rg), b = V(j, i + 1, rg), c = V(j + 1, i, rg), d = V(j + 1, i + 1, rg);
    pc.i.push(a, c, b, b, c, d);
  }
}

function cloakGarment(pc: Piece, body: BodyData, cloakKey: string, eq: OutfitEquipment, capeBase: number | null): void {
  const C = CLOAKS[cloakKey];
  if (!C) return;
  if (capeBase !== null) capePanel(pc, body, capeBase, C, eq);
  const clasp = cloakMantle(pc, body, C, eq);
  if (C.collar === 'fur') {
    const D = Math.PI / 180, SEG = 48, cz = hullRing(body, 1.35, TORSO, SEG)?.cz ?? 0;
    const MANT = new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA, BI.head]);
    const weights = skinNear(body, new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA]), 0.10);
    const spec: Array<[number, number, number]> = [[1.615, 0.012, 0], [1.595, 0.032, 0.25], [1.568, 0.038, 0.55], [1.535, 0.022, 0.85]];
    const rows: number[][][] = [];
    for (let j = 0; j < spec.length; j++) {
      const [y, o, k] = spec[j], h = hullRing(body, y, MANT, SEG, cz, 0.025);
      if (!h) continue;
      const A = (34 + 22 * k) * D, row: number[][] = [];
      for (let i = 0; i <= 24; i++) {
        const th = A + ((Math.PI * 2 - 2 * A) * i) / 24, i0 = Math.floor(((th / (Math.PI * 2)) * SEG) % SEG);
        const rr = h.rad[i0] + cloakPad(eq, y) * 0.72 + o;
        row.push([Math.sin(th) * rr, y + (j === spec.length - 1 ? (hash(i * 2.3) - 0.5) * 0.02 : 0), cz + Math.cos(th) * rr, th]);
      }
      rows.push(row);
    }
    if (rows.length >= 2) clothGrid(pc, rows, () => REG.cloak2, DET.rope, weights, (j) => (j === 0 ? 0.75 : 0.96), cz, 4, 0.05);
  }
  const [rg, dt] = C.clasp === 'brass' ? [REG.brass, DET.brass] : [REG.metal, DET.plate];
  for (const s of [-1, 1]) dome(pc, [s * 0.025, clasp.y, clasp.z - 0.003], [0.016, 0.016, 0.008], BI.chest, rg, dt, 1.5, 'z');
  box(pc, [0, clasp.y, clasp.z + 0.004], [0.025, 0.004, 0.003], BI.chest, rg, dt);
}

const SHOE_SPECS: Record<string, { topY: number; det: number; cuffH: number }> = {
  turnshoes: { topY: 0.14, det: DET.leather, cuffH: 0.02 },
  boots: { topY: 0.31, det: DET.leather, cuffH: 0.045 },
  ridingboots: { topY: 0.43, det: DET.leather, cuffH: 0.05 },
  sabatons: { topY: 0.34, det: DET.plate, cuffH: 0.04 },
};

function simpleBoots(pc: Piece, body: BodyData, style: string): void {
  const spec = SHOE_SPECS[style] ?? SHOE_SPECS.boots, isPlate = spec.det === DET.plate;
  shell(pc, body, new Set<number>([BI.lSh, BI.rSh]), 0.005, spec.topY, 0.011, isPlate ? REG.metal : REG.feet, spec.det);
  for (const b of [BI.lSh, BI.rSh]) {
    const { pos: P, si: S } = body;
    let cx = 0, cz = 0, cnt = 0, maxR = 0.055;
    for (let v = 0; v < body.n; v++) {
      if (S[v * 4] !== b || Math.abs(P[v * 3 + 1] - spec.topY) > 0.025) continue;
      cx += P[v * 3]; cz += P[v * 3 + 2]; cnt++;
    }
    if (cnt < 4) continue;
    cx /= cnt; cz /= cnt;
    for (let v = 0; v < body.n; v++) {
      if (S[v * 4] !== b || Math.abs(P[v * 3 + 1] - spec.topY) > 0.025) continue;
      maxR = Math.max(maxR, Math.hypot(P[v * 3] - cx, P[v * 3 + 2] - cz));
    }
    const SEG = 14, r = maxR + 0.016, base = pc.p.length / 3;
    for (const [j, y] of [spec.topY + 0.006, spec.topY - spec.cuffH].entries()) {
      for (let i = 0; i <= SEG; i++) {
        const th = (i / SEG) * Math.PI * 2;
        pc.v([cx + Math.sin(th) * r, y, cz + Math.cos(th) * r], [th * 0.07, j * 0.05], j === 0 ? 0.96 : 0.82, isPlate ? REG.metal : REG.cuff, spec.det, [[b, 1]]);
      }
    }
    for (let i = 0; i < SEG; i++) { const a = base + i, bb = a + 1, c = a + SEG + 1, d = c + 1; pc.i.push(a, c, bb, bb, c, d); }
  }
}

export function buildOutfitPieces(body: BodyData, sh: number, thx: number, look: CharacterLook, eq: OutfitEquipment, capeBase: number | null): OutfitBuildResult {
  const shDy = look.sex === 'f' || look.kind ? 0 : MALE_SHAPE.shDrop;
  const pc = new Piece();
  const belt = (rope: boolean) => {
    const s = band(pc, body, 0.985, 1.045, 0.025, BI.hips, TORSO_W, rope ? REG.rope : REG.leather, rope ? DET.rope : DET.leather, 0.8);
    if (s && !rope) box(pc, [0, 1.015, s.zf + 0.027], [0.026, 0.022, 0.007], BI.hips, REG.brass, DET.brass);
  };
  const top = (bones: Set<number>, yhi: number, t: number, det: number) => shell(pc, body, bones, 0.99, body.neck ? 9 : yhi, t, REG.body, det, true);
  const collar = (det: number, h: number, t0 = 0.005) => { if (eq.head?.t !== 'hood' && body.neck) neckBand(pc, body, h, t0, t0 + 0.01, REG.body, det); };
  const pauldrons = (rx: number, ry: number, rz: number, offX: number, y: number, lat: number) => {
    for (const s of [1, -1]) dome(pc, [s * (sh + offX), y + shDy, -0.004], [rx, ry, rz], s > 0 ? BI.lUA : BI.rUA, REG.metal, DET.plate, lat);
  };

  switch (eq.body?.t) {
    case 'ragtunic': skirt(pc, body, 1.03, 0.78, { jag: 0.07, flare: 0.025 }); belt(true); break;
    case 'tunic': skirt(pc, body, 1.03, 0.72); belt(false); break;
    case 'robe': skirt(pc, body, 1.03, 0.16, { off: 0.036, flare: 0.11 }); belt(true); collar(DET.cloth, 0.028); break;
    case 'gambeson': top(FULL_ARMS, 1.6, 0.013, DET.quilt); skirt(pc, body, 1.03, 0.60, { det: DET.quilt, off: 0.028 }); collar(DET.quilt, 0.034, 0.013); belt(false); break;
    case 'jerkin': top(TORSO_W, 1.52, 0.010, DET.leather); skirt(pc, body, 1.03, 0.78, { det: DET.leather, off: 0.024 }); collar(DET.leather, 0.026, 0.010); belt(false); break;
    case 'brigandine': top(TORSO_W, 1.54, 0.016, DET.rivets); skirt(pc, body, 1.03, 0.66, { det: DET.rivets, off: 0.030 }); belt(false); pauldrons(0.082, 0.070, 0.088, 0.024, 1.49, 1.45); break;
    case 'lightplate': top(UPPER_ARMS, 1.58, 0.015, DET.plate); skirt(pc, body, 1.03, 0.70, { det: DET.mail, off: 0.028 }); collar(DET.plate, 0.030, 0.015); belt(false); pauldrons(0.084, 0.072, 0.088, 0.024, 1.49, 1.45); break;
    case 'heavyplate':
      top(FULL_ARMS, 1.6, 0.019, DET.plate); skirt(pc, body, 1.03, 0.64, { det: DET.plate, off: 0.032, flare: 0.036 }); collar(DET.plate, 0.038, 0.019); belt(false);
      pauldrons(0.095, 0.082, 0.098, 0.028, 1.495, 1.5); pauldrons(0.072, 0.056, 0.078, 0.040, 1.445, 1.4); break;
  }

  const lt = eq.legs?.t;
  if (lt === 'heavygreaves' || lt === 'lightgreaves') {
    const hv = lt === 'heavygreaves';
    shell(pc, body, hv ? new Set([BI.lTh, BI.rTh, BI.lSh, BI.rSh]) : new Set([BI.lSh, BI.rSh]), hv ? 0.30 : 0.28, hv ? 0.90 : 0.56, hv ? 0.012 : 0.010, REG.metal, DET.plate);
    for (const s of [1, -1]) dome(pc, [s * thx, 0.485, hv ? 0.048 : 0.045], hv ? [0.056, 0.062, 0.036] : [0.050, 0.055, 0.032], s > 0 ? BI.lSh : BI.rSh, REG.metal, DET.plate, hv ? 1.5 : 1.45, 'z');
  }

  const ov = eq.over?.t, D = Math.PI / 180;
  if (ov === 'tabard' || ov === 'surcoat') {
    const hem = ov === 'surcoat' ? 0.46 : 0.62;
    drape(pc, body, 1.48, hem, -44 * D, 44 * D, { reg: REG.trim, off: 0.038, flare: 0.048, jag: 0.02 });
    drape(pc, body, 1.48, hem, 136 * D, 224 * D, { reg: REG.trim, off: 0.038, flare: 0.048, jag: 0.02 });
  } else if (ov === 'apron') {
    drape(pc, body, 1.36, 0.52, -58 * D, 58 * D, { reg: REG.leather, det: DET.leather, off: 0.040, flare: 0.04 });
  }

  if (eq.feet?.t) simpleBoots(pc, body, eq.feet.t);
  if (eq.cloak?.t) cloakGarment(pc, body, eq.cloak.t, eq, capeBase);
  return { parts: pc.p.length ? [pc.out()] : [], hide: pc.hide, hoseTop: pc.hoseTop, cape: pc.cape };
}
