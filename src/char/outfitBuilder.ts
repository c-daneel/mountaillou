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
const ALL_B = new Set<number>([...LEGS, ...TORSO]);
const TORSO_W = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lTh, BI.rTh]);
const UPPER_ARMS = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lTh, BI.rTh]);
const FULL_ARMS = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lUA, BI.rUA, BI.lFA, BI.rFA, BI.lTh, BI.rTh]);
const FOREARMS = new Set<number>([BI.lFA, BI.rFA]);
const HANDS = new Set<number>([BI.lHand, BI.rHand]);
const hash = (x: number) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };
const sub3 = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot3 = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const se = (t: number, n: number) => Math.sign(t) * Math.pow(Math.abs(t), 2 / n);

interface Corner { p: number[]; n: number[]; ao: number; w: Array<[number, number]>; b0: number; g: number[]; }

class Piece {
  p: number[] = []; u: number[] = []; ao: number[] = []; reg: number[] = []; det: number[] = [];
  si: number[] = []; sw: number[] = []; i: number[] = []; col: number[] = []; n: number[] = [];
  hide = new Set<number>(); colFn: ((y: number) => number) | null = null;
  hoseTop: number | null = null; cape: { rest: Float32Array; NR: number; NC: number } | null = null;
  private vMap = new Map<string, number>();
  v(p: number[], uv: [number, number], ao: number, reg: number, det: number, bones: Array<[number, number]>, nrm: number[] | null = null): number {
    const us = det === DET.quilt ? 2 : 1;
    const colVal = this.colFn ? this.colFn(p[1]) : 0;
    let key: string | null = null;
    if (nrm) {
      key = `${Math.round(p[0] * 10000)}_${Math.round(p[1] * 10000)}_${Math.round(p[2] * 10000)}_${Math.round(nrm[0] * 200)}_${Math.round(nrm[1] * 200)}_${Math.round(nrm[2] * 200)}_${Math.round(uv[0] * us * 1000)}_${Math.round(uv[1] * us * 1000)}_${reg}_${det}_${Math.round(colVal * 50)}`;
      const existing = this.vMap.get(key);
      if (existing !== undefined) return existing;
    }
    const k = this.p.length / 3;
    this.p.push(p[0], p[1], p[2]);
    this.u.push(uv[0] * us, uv[1] * us);
    this.ao.push(ao); this.reg.push(reg); this.det.push(det);
    this.col.push(colVal);
    this.n.push(nrm ? nrm[0] : NaN, nrm ? nrm[1] : 0, nrm ? nrm[2] : 0);
    const b = bones.slice(0, 4);
    while (b.length < 4) b.push([0, 0]);
    const tot = b.reduce((s, x) => s + x[1], 0) || 1;
    for (const [bi, w] of b) { this.si.push(bi); this.sw.push(w / tot); }
    if (key !== null) this.vMap.set(key, k);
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
    const arm = c.b0 === BI.lUA || c.b0 === BI.rUA || c.b0 === BI.lFA || c.b0 === BI.rFA || c.b0 === BI.lHand || c.b0 === BI.rHand;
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
  pc: Piece, rings: Array<{ y: number; cz: number; rad: Float32Array; f?: number; reg?: number }>, seg: number, reg: number, det: number,
  weights: (x: number, y: number, z: number) => Array<[number, number]>, aoFn: (y: number, j: number) => number, jag = 0
): void {
  const rm = rings.reduce((s, r) => s + r.rad[0], 0) / Math.max(1, rings.length);
  const W = seg + 1;
  const emitRing = (r: { y: number; cz: number; rad: Float32Array; reg?: number }, j: number, rg: number) => {
    const start = pc.p.length / 3;
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      const y = r.y + (jag && j === rings.length - 1 ? (hash(i * 1.37 + 3) - 0.5) * jag + (i % 2 ? jag * 0.3 : 0) : 0);
      const x = r.rad[i] * Math.sin(th), z = r.cz + r.rad[i] * Math.cos(th);
      pc.v([x, y, z], [th * rm, y], aoFn(y, j), rg, det, weights(x, y, z));
    }
    return start;
  };
  // Share rings across same-region bands; only split at a region seam (zero sawtooth + lean vertex count!)
  let prevRow = -1, prevReg = -999;
  for (let j = 0; j < rings.length - 1; j++) {
    const bandReg = rings[j + 1].reg ?? reg;
    const rA = j > 0 && bandReg === prevReg ? prevRow : emitRing(rings[j], j, bandReg);
    const rB = emitRing(rings[j + 1], j + 1, bandReg);
    prevRow = rB; prevReg = bandReg;
    for (let i = 0; i < seg; i++) {
      const a = rA + i, b = a + 1, c = rB + i, d = c + 1;
      pc.i.push(a, c, b, b, c, d);
    }
  }
}

function skirt(
  pc: Piece, body: BodyData, top: number, hem: number,
  o: { off?: number; flare?: number; reg?: number; trimReg?: number; det?: number; jag?: number; hide?: boolean } = {}
): void {
  const off = (o.off ?? 0.02) * 0.68, flare = o.flare ?? 0.03, SEG = 26;
  const BONES_SET = new Set<number>([...LEGS, ...TORSO]);
  const n = Math.max(4, Math.round((top - hem) / 0.055));
  const cz = hullRing(body, 0.93, BONES_SET, SEG)?.cz ?? 0;
  const rings: Array<{ y: number; cz: number; rad: Float32Array; f: number; reg?: number }> = [];
  let last: { y: number; cz: number; rad: Float32Array; f: number; reg?: number } | null = null;
  for (let k = 0; k <= n; k++) {
    const y = top - ((top - hem) * k) / n, h = hullRing(body, y, BONES_SET, SEG, cz) || last;
    if (!h) continue;
    const t = k / n, f = off + flare * t * t, rad = new Float32Array(SEG + 1);
    for (let i = 0; i <= SEG; i++) {
      rad[i] = h.rad[i] + f;
      if (last && y < 1.0) rad[i] = Math.max(rad[i], last.rad[i] * 0.99 + (f - last.f));
    }
    const ringReg = o.trimReg !== undefined && k === n ? o.trimReg : undefined;
    last = { y, cz, rad, f, reg: ringReg }; rings.push(last);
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
  if (o.hide !== false) {
    pc.hoseTop = Math.min(pc.hoseTop ?? 9, top - 0.08);
    const { pos: P, si: S, index: I } = body, lo = hem + (longSkirt ? 0.04 : 0.14), hi = top - 0.08;
    const under = (v: number) => (LEGS.has(S[v * 4]) || TORSO.has(S[v * 4])) && P[v * 3 + 1] > lo && P[v * 3 + 1] < hi;
    for (let k = 0; k < I.length; k += 3) if (under(I[k]) && under(I[k + 1]) && under(I[k + 2])) pc.hide.add(k / 3);
  }
}

function band(pc: Piece, body: BodyData, y0: number, y1: number, off: number, bone: number, bones: Set<number>, reg: number, det: number, aoTop = 0.9): { zf: number; rx: number; cz: number } | null {
  const h = hullRing(body, (y0 + y1) / 2, bones, 24, null, Math.max(0.03, (y1 - y0) / 2));
  if (!h) return null;
  const rad = h.rad.map((v) => v + off);
  loft(pc, [{ y: y1, cz: h.cz, rad }, { y: y0, cz: h.cz, rad }], 24, reg, det, () => [[bone, 1]], (_y, j) => (j ? aoTop : 1));
  return { zf: h.cz + h.rad[0], rx: h.rad[6], cz: h.cz };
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

function dome(pc: Piece, c: [number, number, number], r: [number, number, number], bone: number, reg: number, det: number, latMax = 1.75, face: 'z' | 'x' | null = null): void {
  const base = pc.p.length / 3, nl = 6, ns = 14;
  for (let j = 0; j <= nl; j++) for (let i = 0; i <= ns; i++) {
    const la = (j / nl) * latMax, lo = (i / ns) * Math.PI * 2;
    let d = [Math.sin(la) * Math.sin(lo), Math.cos(la), Math.sin(la) * Math.cos(lo)];
    if (face === 'z') d = [d[0], d[2] * 0.9, d[1]];
    else if (face === 'x') d = [d[1], d[0] * 0.9, d[2]];
    pc.v([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], [lo * 0.06, la * 0.06], 0.78 + 0.22 * Math.cos(la * 0.5), reg, det, [[bone, 1]]);
  }
  for (let j = 0; j < nl; j++) for (let i = 0; i < ns; i++) {
    const a = base + j * (ns + 1) + i, b = a + 1, cc = a + ns + 1, d = cc + 1;
    pc.i.push(a, cc, b, b, cc, d);
  }
}

function shell(pc: Piece, body: BodyData, bones: Set<number>, ylo: number, yhi: number, t: number, reg: number, det: number, neck = false, hideUnder = true): void {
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
    if (hideUnder && gs.every((f) => f.every((x) => x >= 0))) pc.hide.add(k / 3);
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

function clothGrid(
  pc: Piece, grid: number[][][], reg: (j: number, i: number) => number, det: number,
  weights: (x: number, y: number, z: number) => Array<[number, number]>, ao: (j: number) => number, cz: number, us = 1, vs = 1
): void {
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
  pc.colFn = (y) => Math.min(1, Math.max(0, (1.0 - y) / 0.12));
  for (let j = 0; j < J - 1; j++) for (let i = 0; i < I - 1; i++) {
    const rg = reg(j, i), a = V(j, i, rg), b = V(j, i + 1, rg), c = V(j + 1, i, rg), d = V(j + 1, i + 1, rg);
    pc.i.push(a, c, b, b, c, d);
  }
  pc.colFn = null;
}

function drapeWeights(x: number, y: number): Array<[number, number]> {
  if (y > 1.32) return [[BI.chest, 1]];
  if (y > 1.06) { const k = (y - 1.06) / 0.26; return [[BI.chest, k], [BI.spine, 1 - k]]; }
  if (y > 0.96) { const k = (y - 0.96) / 0.10; return [[BI.spine, k], [BI.hips, 1 - k]]; }
  const t = Math.min(1, Math.max(0, (0.96 - y) / 0.23)), w = Math.min(1, Math.max(0, (x / 0.105) * 0.5 + 0.5));
  const sh = Math.min(0.82, Math.max(0, (0.54 - y) / 0.30) * 0.82);
  if (sh > 0.01) return [[BI.lTh, w * (1 - sh)], [BI.rTh, (1 - w) * (1 - sh)], [BI.lSh, w * sh], [BI.rSh, (1 - w) * sh]];
  return [[BI.hips, 1 - t], [BI.lTh, t * w], [BI.rTh, t * (1 - w)]];
}

function drapePanel(
  pc: Piece, body: BodyData, top: number, hem: number, th0: number, th1: number,
  o: { off?: number; flare?: number; chestBulge?: number; regFn?: (j: number, i: number, J: number, I: number) => number; reg?: number; det?: number; jag?: number; seg?: number } = {}
): void {
  const off = o.off ?? 0.036, flare = o.flare ?? 0.045, bulge = o.chestBulge ?? 0, n = Math.max(5, Math.round((top - hem) / 0.055)), seg = o.seg ?? 12;
  const SEG = 24, cz = hullRing(body, 1.25, TORSO, SEG)?.cz ?? 0;
  const radAt = (rad: Float32Array, th: number) => {
    const u = ((((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) * SEG;
    const i0 = Math.floor(u) % SEG, i1 = (i0 + 1) % SEG, f = u - Math.floor(u);
    return rad[i0] * (1 - f) + rad[i1] * f;
  };
  const rows: number[][][] = [];
  let lastR: number[] | null = null;
  for (let k = 0; k <= n; k++) {
    const y = top - ((top - hem) * k) / n, t = k / n, h = hullRing(body, y, y > 1.0 ? TORSO : ALL_B, SEG, cz);
    if (!h && !lastR) continue;
    const f = off + flare * t * t;
    const cPush = bulge > 0 ? Math.exp(-(((y - 1.36) / 0.14) ** 2)) * bulge : 0;
    const curR: number[] = [], row: number[][] = [];
    for (let i = 0; i <= seg; i++) {
      const th = th0 + ((th1 - th0) * i) / seg, c = Math.cos(th);
      let rr = (h ? radAt(h.rad, th) : lastR![i] - f) + f + (c > 0 ? cPush * c : 0);
      if (lastR && y < 1.0) rr = Math.max(rr, lastR[i] * 0.992);
      curR.push(rr);
      const py = y + (o.jag && k === n ? (hash(i * 1.37 + 3 + th0) - 0.5) * o.jag : 0);
      row.push([Math.sin(th) * rr, py, cz + c * rr, th]);
    }
    lastR = curR; rows.push(row);
  }
  if (rows.length < 2) return;
  const regFn = o.regFn ?? (() => o.reg ?? REG.trim);
  clothGrid(pc, rows, (j, i) => regFn(j, i, rows.length - 1, seg), o.det ?? DET.cloth, drapeWeights, (j) => (j === 0 ? 0.80 : 0.94), cz);
}

/** Sculpted 3D Cuirass breastplate & backplate with raised central tapul ridge and plackart step. */
function buildCuirass(pc: Piece, body: BodyData, heavy: boolean): void {
  const SEG = 28, ys = [1.545, 1.48, 1.40, 1.31, 1.24, 1.21, 1.13, 1.045];
  const cz = hullRing(body, 1.32, TORSO, SEG)?.cz ?? 0;
  const rows: number[][][] = [];
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j], h = hullRing(body, y, TORSO, SEG, cz, 0.028);
    if (!h) continue;
    const baseOff = (heavy ? 0.025 : 0.021) + (j === 4 ? 0.005 : j >= 5 ? 0.003 : 0);
    const chestBulge = Math.exp(-(((y - 1.36) / 0.13) ** 2)) * (heavy ? 0.015 : 0.011);
    const waistNip = Math.exp(-(((y - 1.07) / 0.07) ** 2)) * -0.005;
    const row: number[][] = [];
    for (let i = 0; i <= SEG; i++) {
      const th = (i / SEG) * Math.PI * 2, c = Math.cos(th), front = Math.max(0, c);
      const tapul = Math.pow(front, 4) * chestBulge * 1.35 + Math.pow(front, 2) * chestBulge * 0.45;
      const rr = h.rad[i] + baseOff + tapul + waistNip;
      row.push([Math.sin(th) * rr, y, cz + c * rr, th]);
    }
    rows.push(row);
  }
  if (rows.length < 2) return;
  const regAt = (j: number) => (heavy && (j === 0 || j === 4 || j === rows.length - 2) ? REG.brass : REG.body);
  clothGrid(pc, rows, (j) => regAt(j), DET.plate, drapeWeights, (j) => (j === 4 ? 0.78 : j === 0 ? 0.85 : 0.96), cz);
}

/** Articulated steel fauld lames & hanging thigh tassets over mail skirt. */
function buildFauldsAndTassets(pc: Piece, body: BodyData, heavy: boolean, hasTabard: boolean): void {
  const f1 = hasTabard ? (heavy ? 0.029 : 0.025) : (heavy ? 0.036 : 0.031);
  const f2 = hasTabard ? (heavy ? 0.032 : 0.028) : (heavy ? 0.042 : 0.036);
  band(pc, body, 0.935, 0.99, f1, BI.hips, TORSO_W, REG.metal, DET.plate, 0.84);
  band(pc, body, 0.880, 0.94, f2, BI.hips, TORSO_W, heavy ? REG.body : REG.metal, DET.plate, 0.88);
  const D = Math.PI / 180;
  for (const s of [-1, 1]) {
    const a0 = s > 0 ? 22 * D : -76 * D, a1 = s > 0 ? 76 * D : -22 * D;
    drapePanel(pc, body, 0.905, heavy ? 0.67 : 0.71, a0, a1, {
      off: heavy ? 0.042 : 0.036, flare: 0.020, det: DET.plate, seg: 6,
      regFn: (j, i, J, I) => (heavy && (j === J - 1 || i === 0 || i === I - 1) ? REG.brass : REG.metal),
    });
  }
}

/** Sculpted forearm vambraces, anatomical wraparound Gothic elbow couters, rerebrace cuffs, and dorsal gauntlets. */
function buildArmoredArms(pc: Piece, body: BodyData, sh: number, shDy: number, plate: boolean, heavy: boolean): void {
  const regMain = plate ? REG.metal : REG.leather, detMain = plate ? DET.plate : DET.leather;
  shell(pc, body, FOREARMS, plate ? 0.965 : 0.985, plate ? 1.225 : 1.165, plate ? (heavy ? 0.016 : 0.014) : 0.013, regMain, detMain);
  shell(pc, body, FOREARMS, 0.965, 1.025, plate ? 0.020 : 0.017, heavy ? REG.brass : regMain, heavy ? DET.brass : detMain, false, false);
  shell(pc, body, HANDS, 0.885, 0.985, plate ? 0.009 : 0.007, regMain, detMain, false, false);
  if (plate) {
    shell(pc, body, UPPER_ARMS, 1.225, 1.345, heavy ? 0.016 : 0.014, REG.metal, DET.plate);
    const { pos: P, si: S } = body, D = Math.PI / 180;
    for (const s of [1, -1]) {
      const bUA = s > 0 ? BI.lUA : BI.rUA, bFA = s > 0 ? BI.lFA : BI.rFA;
      let sx = 0, sy = 0, sz = 0, cnt = 0, rMax = 0.046;
      for (let v = 0; v < body.n; v++) {
        const b = S[v * 4], y = P[v * 3 + 1];
        if ((b === bUA || b === bFA) && y > 1.19 + shDy && y < 1.265 + shDy && P[v * 3] * s > 0.08) {
          sx += P[v * 3]; sy += y; sz += P[v * 3 + 2]; cnt++;
        }
      }
      const cx = cnt ? sx / cnt : s * (sh + 0.018), cy = cnt ? sy / cnt : 1.228 + shDy, cz = cnt ? sz / cnt : -0.014;
      for (let v = 0; v < body.n; v++) {
        const b = S[v * 4], y = P[v * 3 + 1];
        if ((b === bUA || b === bFA) && Math.abs(y - cy) < 0.036) rMax = Math.max(rMax, Math.hypot(P[v * 3] - cx, P[v * 3 + 2] - cz));
      }
      const armR = Math.min(0.064, rMax) + 0.014, wts = (): Array<[number, number]> => [[bUA, 0.5], [bFA, 0.5]];
      // Wraparound contoured Gothic steel couter cap cradling the outer/rear elbow joint cleanly
      const rows: number[][][] = [], NJ = 6, NI = 12;
      for (let j = 0; j <= NJ; j++) {
        const u = j / NJ, thY = (u - 0.5) * 2, y = cy + thY * 0.056;
        const bulge = Math.cos(thY * Math.PI * 0.5), rBase = armR + 0.010 * bulge;
        const row: number[][] = [];
        for (let i = 0; i <= NI; i++) {
          // Wrap around outer (+s*X) and rear (-Z) of elbow, tapering cleanly toward inner elbow crease
          const a = ((i / NI) * 2 - 1) * 112 * D, ang = (s > 0 ? Math.PI * 0.72 : -Math.PI * 0.72) + a * -s;
          const keel = Math.exp(-((a / 0.55) ** 2)) * 0.010 * bulge;
          const rr = rBase + keel;
          row.push([cx + Math.sin(ang) * rr, y, cz + Math.cos(ang) * rr, a]);
        }
        rows.push(row);
      }
      clothGrid(pc, rows, (j) => (heavy && (j === 0 || j === NJ - 1) ? REG.brass : REG.metal), DET.plate, wts, (j) => (j === 0 || j === NJ ? 0.76 : 0.98), cz);
      // Sleek lateral fan-wing flare along the outer elbow midline
      const wRows: number[][][] = [];
      for (let j = 0; j <= 4; j++) {
        const v = (j / 4 - 0.5) * 2, wy = cy + v * 0.038, wRow: number[][] = [];
        for (let i = 0; i <= 6; i++) {
          const u = i / 6, az = (u - 0.5) * 1.45, ext = (armR + 0.008) + Math.cos(v * Math.PI * 0.5) * Math.cos(az) * 0.018;
          wRow.push([cx + s * ext, wy, cz + Math.sin(az) * (armR * 0.65), az]);
        }
        wRows.push(wRow);
      }
      clothGrid(pc, wRows, () => (heavy ? REG.brass : REG.body), heavy ? DET.brass : DET.plate, wts, () => 0.94, cz);
    }
  }
}

/** Anatomical overlapping medieval steel pauldrons/spaulders hugging shoulder joint & outer deltoid cylinder. */
function buildPauldrons(pc: Piece, body: BodyData, sh: number, shDy: number, tier: 1 | 2 | 3, hasCloak: boolean): void {
  const { pos: P, si: S } = body, D = Math.PI / 180, NI = 14, lames = tier + 1;
  for (const s of [1, -1]) {
    const bUA = s > 0 ? BI.lUA : BI.rUA;
    let armMaxX = sh + 0.048, armSumZ = 0, armN = 0, shTopY = 1.525 + shDy;
    for (let v = 0; v < body.n; v++) {
      const x = P[v * 3] * s, y = P[v * 3 + 1], z = P[v * 3 + 2], b = S[v * 4];
      if ((b === bUA || b === BI.chest) && x > sh - 0.03 && y > 1.34 + shDy && y < 1.56 + shDy) {
        if (x > armMaxX) armMaxX = x;
        if (b === bUA && y < 1.48 + shDy) { armSumZ += z; armN++; }
        if (x > sh - 0.035 && x < sh + 0.035 && y > shTopY) shTopY = y;
      }
    }
    const cz = armN ? armSumZ / armN : -0.008;
    const armR = Math.max(0.054, Math.min(0.072, armMaxX - sh)) + 0.014;
    const wts = skinNear(body, new Set([BI.chest, bUA]), 0.058);
    const rMain = armR + (tier === 3 ? 0.024 : tier === 2 ? 0.019 : 0.014);
    const cx = sh - 0.006, cy = shTopY - 0.042;
    const Rx = rMain + 0.008, Ry = tier === 3 ? 0.084 : tier === 2 ? 0.078 : 0.070, Rz = rMain + 0.004;
    // Strictly convex tilted-ellipsoid upper pauldron dome wrapping shoulder seam & entire deltoid cap
    const copRows: number[][][] = [];
    for (let j = 0; j <= 5; j++) {
      const isLip = j === 5, u = isLip ? 1 : j / 4, lip = isLip ? 0.90 : 1;
      const phi = 0.20 + u * 1.34, sinP = Math.sin(phi), cosP = Math.cos(phi), arc = (70 + 34 * u) * D;
      const row: number[][] = [];
      for (let i = 0; i <= NI; i++) {
        const t = ((i / NI) * 2 - 1) * -s, ang = t * arc;
        const ridge = Math.exp(-((t * 3.6) ** 2)) * (tier >= 2 ? 0.006 : 0.003) * (isLip ? 0 : 1);
        const px = s * (cx + sinP * Math.cos(ang) * Rx * lip + ridge - cosP * 0.034);
        const py = cy + cosP * Ry - (1 - Math.cos(ang)) * 0.012 * sinP - (isLip ? 0.002 : 0);
        row.push([px, py, cz + sinP * Math.sin(ang) * Rz * lip, t * 0.85]);
      }
      copRows.push(row);
    }
    clothGrid(pc, copRows, (j) => (tier === 3 && (j === 0 || j >= 4) ? REG.brass : tier === 3 ? REG.body : REG.metal), DET.plate, wts, (j) => (j === 0 ? 0.85 : j >= 4 ? 0.76 : 0.98), cz);
    // Articulated overlapping downward arm lames centered on (cx + 0.004, cz) strictly outside mail sleeve
    for (let k = 1; k < lames; k++) {
      const y0 = cy + 0.012 - (k - 1) * 0.036, y1 = y0 - 0.044, rk = Rx - 0.005 * k, arc = (98 - k * 5) * D;
      const rows: number[][][] = [];
      for (let j = 0; j <= 4; j++) {
        const isLip = j === 4, u = isLip ? 1 : j / 3, r = (rk + Math.sin(u * Math.PI) * 0.005) * (isLip ? 0.90 : 1);
        const y = y0 + (y1 - y0) * u - (isLip ? 0.002 : 0), row: number[][] = [];
        for (let i = 0; i <= NI; i++) {
          const t = ((i / NI) * 2 - 1) * -s, ang = t * arc, ridge = Math.exp(-((t * 3.6) ** 2)) * (isLip ? 0 : 0.005);
          row.push([s * (cx + 0.004 + Math.cos(ang) * r + ridge), y, cz + Math.sin(ang) * r, t * 0.8]);
        }
        rows.push(row);
      }
      const rg = k % 2 === 1 ? REG.metal : REG.body;
      clothGrid(pc, rows, (j) => (tier === 3 && k === lames - 1 && j >= 2 ? REG.brass : rg), DET.plate, wts, (j) => (j === 0 ? 0.80 : j >= 3 ? 0.74 : 0.98), cz);
    }
    const topX = Math.max(0.100, cx - 0.030), topY = cy + Ry * 0.96;
    box(pc, [s * (topX + 0.016), topY, cz + 0.026], [0.013, 0.006, 0.010], BI.chest, REG.brass, DET.brass);
    if (tier === 3 && !hasCloak) box(pc, [s * (topX + 0.006), topY + 0.016, cz - 0.002], [0.008, 0.022, 0.036], BI.chest, REG.metal, DET.plate);
  }
}

/** Diagonal cross-chest leather baldric strap with brass chest buckle for rangers & rogues. */
function buildChestBaldric(pc: Piece, body: BodyData, off = 0.042): void {
  const SEG = 24, cz = hullRing(body, 1.30, TORSO, SEG)?.cz ?? 0;
  const N = 13, rows: number[][][] = [];
  for (let k = 0; k <= N; k++) {
    const t = k / N, y = 1.51 - 0.48 * t, thC = -0.56 + 1.14 * t;
    const h = hullRing(body, y, TORSO, SEG, cz, 0.026);
    if (!h) continue;
    const row: number[][] = [];
    for (const dth of [-0.145, -0.072, 0, 0.072, 0.145]) {
      const th = thC + dth;
      const u = ((((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) * SEG;
      const i0 = Math.floor(u) % SEG, i1 = (i0 + 1) % SEG, f = u - Math.floor(u);
      const rHull = h.rad[i0] * (1 - f) + h.rad[i1] * f;
      const rr = rHull + off + Math.exp(-(((y - 1.36) / 0.15) ** 2)) * 0.011;
      row.push([Math.sin(th) * rr, y, cz + Math.cos(th) * rr, th]);
    }
    rows.push(row);
  }
  if (rows.length >= 2) {
    clothGrid(pc, rows, () => REG.leather, DET.leather, drapeWeights, () => 0.94, cz);
    const mid = rows[Math.floor(rows.length * 0.42)][2];
    box(pc, [mid[0], mid[1], mid[2] + 0.007], [0.024, 0.024, 0.009], BI.chest, REG.brass, DET.brass);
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

function buildMedievalHood(pc: Piece, body: BodyData, eq: OutfitEquipment): void {
  // Smooth, watertight medieval cloth cowl wrapping cranium -> draped neck -> shoulder collar (ZERO spikes!)
  const { pos: P, si: S } = body;
  let maxY = 1.84, maxX = 0.088, minZ = -0.095, maxZ = 0.132;
  for (let v = 0; v < body.n; v++) {
    if (S[v * 4] !== BI.head) continue;
    const x = Math.abs(P[v * 3]), y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (y > maxY) maxY = y;
    if (y > 1.66) { maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  }
  const cy = maxY - 0.098, cz = (minZ + maxZ) * 0.5 - 0.008;
  const rx = Math.max(0.100, maxX + 0.024), ry = 0.132, rzBack = Math.max(0.120, cz - minZ + 0.036), rzFront = Math.max(0.122, maxZ - cz + 0.024);
  const as = armorSpec(eq.body?.t), neckPad = as.shirtT + (eq.cloak?.t ? 0.018 : 0.012);
  const hNeck = hullRing(body, 1.565, new Set([BI.chest, BI.head, BI.lUA, BI.rUA]), 24, cz);
  const wts = (x: number, y: number): Array<[number, number]> => {
    const k = smoothstep(1.66, 1.555, y);
    if (k < 0.02) return [[BI.head, 1]];
    if (k > 0.98) return [[BI.chest, 1]];
    return [[BI.head, 1 - k], [BI.chest, k]];
  };
  const NU = 24, NV = 12;
  const makeCowl = (scaleOff: number, flip: boolean) => {
    const grid: number[][][] = [];
    for (let j = 0; j <= NV; j++) {
      const fv = j / NV; // 0 = front rolled face rim, 0.55 = crown/occiput dome, 1.0 = closed rear liripipe point
      const row: number[][] = [];
      for (let i = 0; i <= NU; i++) {
        // u goes from -1 (chin/throat right) -> 0 (crown arch top) -> +1 (chin/throat left)
        const u = (i / NU) * 2 - 1, ang = u * Math.PI * 0.90;
        const sa = Math.sin(ang), ca = Math.cos(ang), topK = Math.max(0, ca), botK = smoothstep(0.45, 0.96, Math.abs(u));
        // Arch smoothly from front opening (fv=0) over head to cleanly closed rear seam (fv=1 -> rShrink=0)
        const arc = fv * Math.PI;
        const rShrink = Math.pow(Math.max(0, 1 - Math.pow(fv, 2.15)), 0.62);
        const browRoll = Math.sin(Math.min(1, fv * 4.5) * Math.PI * 0.5) * 0.008;
        const px = sa * (rx + scaleOff + browRoll) * rShrink * (1 + 0.16 * botK * (1 - fv * 0.6));
        const yArch = cy + ca * (ry + scaleOff) * (0.86 + 0.14 * Math.sin(arc));
        // Soft natural droop at rear liripipe tip (center-back) and smooth chin/throat tuck at bottom
        const rearDroop = Math.pow(fv, 2.0) * 0.068 * (0.4 + 0.6 * topK);
        const py = yArch - rearDroop - botK * 0.045 * (1 - fv * 0.45);
        const zFrontEdge = cz + rzFront * (0.92 * topK + 0.48 * (1 - topK)) - botK * 0.032;
        const zRearPeak = cz - rzBack - 0.056 * (0.35 + 0.65 * topK) - scaleOff;
        const pz = zFrontEdge * Math.cos(arc * 0.5) * Math.cos(arc * 0.5) + zRearPeak * Math.sin(arc * 0.5) * Math.sin(arc * 0.5) - Math.sin(arc) * 0.024;
        row.push([px, py, pz, u]);
      }
      grid.push(row);
    }
    const J = grid.length, I = grid[0].length, ids = new Map<string, number>();
    const V = (j: number, i: number) => {
      const k = `${j}:${i}`, ex = ids.get(k); if (ex !== undefined) return ex;
      const p = grid[j][i], e = sub3(grid[j][Math.min(I - 1, i + 1)], grid[j][Math.max(0, i - 1)]), f = sub3(grid[Math.min(J - 1, j + 1)][i], grid[Math.max(0, j - 1)][i]);
      let n = cross3(f, e);
      if ((n[0] * p[0] + (n[1] * (p[1] - cy)) + n[2] * (p[2] - cz)) * (flip ? -1 : 1) < 0) n = [-n[0], -n[1], -n[2]];
      const ao = flip ? 0.42 : (j === 0 ? 0.78 : j >= NV - 2 ? 0.80 : 0.96);
      const id = pc.v([p[0], p[1], p[2]], [p[3] * 0.25, j / NV * 0.45], ao, REG.hood, DET.cloth, wts(p[0], p[1]), norm3(n));
      ids.set(k, id); return id;
    };
    for (let j = 0; j < J - 1; j++) for (let i = 0; i < I - 1; i++) {
      const a = V(j, i), b = V(j, i + 1), c = V(j + 1, i), d = V(j + 1, i + 1);
      if (flip) pc.i.push(a, b, c, b, d, c); else pc.i.push(a, c, b, b, c, d);
    }
  };
  makeCowl(0.0, false);
  makeCowl(-0.009, true);
  // Smooth continuous neck-to-shoulder cowl collar merging seamlessly into cloak mantle / robe collar
  const cRows: number[][][] = [], NC = 24, ys = [1.675, 1.635, 1.590, 1.540, 1.488];
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j], t = j / (ys.length - 1), h = hullRing(body, y, new Set([BI.chest, BI.head, BI.lUA, BI.rUA]), NC, cz) ?? hNeck;
    const row: number[][] = [];
    for (let i = 0; i <= NC; i++) {
      const th = (i / NC) * Math.PI * 2, c = Math.cos(th), frontDrop = Math.max(0, c) * (j === 0 ? 0.042 : 0.022 * t);
      const baseR = h ? h.rad[i % NC] : 0.085 + 0.065 * t;
      const rearPad = c < 0 && j <= 1 ? 0.012 : 0;
      const rr = Math.max(baseR + neckPad + 0.008 * (1 - t) + rearPad, 0.086 + 0.078 * t);
      row.push([Math.sin(th) * rr, y - frontDrop, cz + c * rr, th]);
    }
    cRows.push(row);
  }
  clothGrid(pc, cRows, () => REG.hood, DET.cloth, wts, (j) => (j === 0 ? 0.72 : j === ys.length - 1 ? 0.84 : 0.95), cz);
}

function buildWimple(pc: Piece, body: BodyData, eq: OutfitEquipment): void {
  // Open-face medieval linen veil + forehead band + chin/neck barbette (leaves face 100% open & framed!)
  const { pos: P, si: S } = body;
  let maxY = 1.84, maxX = 0.086, minZ = -0.095, maxZ = 0.130;
  for (let v = 0; v < body.n; v++) {
    if (S[v * 4] !== BI.head) continue;
    const x = Math.abs(P[v * 3]), y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (y > maxY) maxY = y;
    if (y > 1.66) { maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  }
  const cy = maxY - 0.098, cz = (minZ + maxZ) * 0.5 - 0.006, as = armorSpec(eq.body?.t);
  const wts = (_x: number, y: number): Array<[number, number]> => {
    const k = smoothstep(1.65, 1.54, y);
    return k < 0.02 ? [[BI.head, 1]] : k > 0.98 ? [[BI.chest, 1]] : [[BI.head, 1 - k], [BI.chest, k]];
  };
  // 1) Crown dome + forehead fillet (above eyes, y >= 1.795)
  const NC = 24, capRows: number[][][] = [], capSpec: Array<[number, number]> = [
    [maxY + 0.018, 0.010], [maxY + 0.004, maxX * 0.76], [maxY - 0.022, maxX + 0.018], [1.798, maxX + 0.022],
  ];
  for (const [y, r] of capSpec) {
    const row: number[][] = [];
    for (let i = 0; i <= NC; i++) {
      const th = (i / NC) * Math.PI * 2, c = Math.cos(th), rr = r * (c < 0 ? 1.16 : 1.06);
      row.push([Math.sin(th) * rr, y, cz + c * rr, th]);
    }
    capRows.push(row);
  }
  clothGrid(pc, capRows, () => REG.hood, DET.cloth, wts, (j) => (j === 0 ? 0.96 : 0.93), cz);
  // 2) Open-face side & back linen veil (sweeps from +0.58 rad around back to 2*PI - 0.58 rad)
  const NV = 18, veilRows: number[][][] = [], veilSpec: Array<[number, number]> = [
    [1.805, maxX + 0.022], [cy + 0.025, maxX + 0.026], [1.69, maxX + 0.024], [1.625, 0.114], [1.520, 0.168],
  ];
  for (const [y, rMin] of veilSpec) {
    const h = y < 1.63 ? hullRing(body, y, new Set([BI.chest, BI.lUA, BI.rUA, BI.head]), NC, cz) : null;
    const row: number[][] = [];
    for (let i = 0; i <= NV; i++) {
      const th = 0.58 + (i / NV) * (Math.PI * 2 - 1.16), c = Math.cos(th);
      const bi = Math.round((((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * NC) % NC;
      const rr = h ? Math.max(rMin, h.rad[bi] + as.shirtT + 0.020) : rMin * (c < 0 ? 1.18 : 1.04);
      row.push([Math.sin(th) * rr, y, cz + c * rr, th]);
    }
    veilRows.push(row);
  }
  clothGrid(pc, veilRows, () => REG.hood, DET.cloth, wts, () => 0.93, cz);
  // 3) Neat tucked linen chin & throat barbette (below mouth/jaw, y <= 1.648)
  const barbRows: number[][][] = [], barbSpec: Array<[number, number, number]> = [
    [1.646, maxX + 0.012, 0.012], [1.590, 0.106, 0.015], [1.515, 0.162, 0.022],
  ];
  for (const [y, rMin, pad] of barbSpec) {
    const h = hullRing(body, y, new Set([BI.chest, BI.lUA, BI.rUA, BI.head]), NC, cz);
    const row: number[][] = [];
    for (let i = 0; i <= NC; i++) {
      const th = (i / NC) * Math.PI * 2, c = Math.cos(th), frontDip = Math.max(0, c) * (y > 1.62 ? 0.014 : 0.008);
      const rr = h ? Math.max(rMin, h.rad[i % NC] + as.shirtT + pad) : rMin;
      row.push([Math.sin(th) * rr, y - frontDip, cz + c * rr, th]);
    }
    barbRows.push(row);
  }
  clothGrid(pc, barbRows, () => REG.hood, DET.cloth, wts, () => 0.90, cz);
}

function hoodCapelet(pc: Piece, body: BodyData, eq: OutfitEquipment): void {
  const B = body.neckP || body.pos, { si: S, sw: W, index: I, neck: nk } = body;
  const MANT = new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA, BI.head]);
  const as = armorSpec(eq.body?.t), shirtT = as.shirtT;
  const up = nk && body.neckF ? buildNeckUpperField(body, 0.048, 0.032) : null;
  const G = new Array<number[]>(body.n);
  const g = (v: number) => {
    if (G[v]) return G[v];
    let wm = 0;
    for (let q = 0; q < 4; q++) if (MANT.has(S[v * 4 + q])) wm += W[v * 4 + q] / 255;
    const bx = B[v * 3], by = B[v * 3 + 1], dz = B[v * 3 + 2] + 0.01, rr = Math.hypot(bx, dz) || 1;
    const frontK = Math.max(0, dz / rr), sideK = Math.abs(bx) / rr;
    const yBase = 1.405 + 0.055 * sideK * sideK, yCut = yBase + (1.435 - 0.02 * frontK * frontK - yBase) * Math.pow(frontK, 1.3);
    const armLim = as.pauldron > 0 ? (as.pauldron >= 2 ? 0.130 : 0.145) - 0.012 * frontK : 0.214;
    return (G[v] = [wm - 0.35, up ? -up[v] : (1.62 - by) / 0.05, (by - yCut) / 0.04, (armLim - Math.abs(bx)) / 0.04]);
  };
  const offAt = (c: Corner) => shirtT + 0.011 + (as.collar && c.p[1] > 1.54 ? 0.005 * smoothstep(1.53, 1.59, c.p[1]) : 0);
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]], gs = tri.map(g);
    if (gs[0].some((_, f) => gs[0][f] < 0 && gs[1][f] < 0 && gs[2][f] < 0)) continue;
    let cs = tri.map((v, j) => corner(body, v, gs[j]));
    const full = cs;
    for (let f = 0; f < 4 && cs.length >= 3; f++) cs = clipPoly(cs, f);
    emitPoly(pc, cs, offAt, REG.hood, DET.cloth);
    if (cs.length >= 3 && gs.some((q) => q.some((x) => x < 0))) {
      for (let f = 0; f < 4; f++) {
        let q = full;
        for (let o = 0; o < 4 && q.length >= 3; o++) if (o !== f) q = clipPoly(q, o);
        const e = q.length >= 3 ? edgeOf(q, f) : null;
        if (e) emitRim(pc, e[0], e[1], shirtT + 0.002, offAt(e[0]), REG.hood, DET.cloth);
      }
    }
  }
}

function cloakGarment(pc: Piece, body: BodyData, cloakKey: string, eq: OutfitEquipment, capeBase: number | null): void {
  const C = CLOAKS[cloakKey];
  if (!C) return;
  if (capeBase !== null) capePanel(pc, body, capeBase, C, eq);
  const clasp = cloakMantle(pc, body, C, eq);
  const D = Math.PI / 180, SEG = 48, cz = hullRing(body, 1.35, TORSO, SEG)?.cz ?? 0;
  if (C.collar === 'fur') {
    // Plush 5-row tufted wolf/bear pelt mantle draping wide over both shoulders & upper back
    const MANT = new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA, BI.head]);
    const weights = skinNear(body, new Set<number>([BI.chest, BI.spine, BI.lUA, BI.rUA]), 0.11);
    const spec: Array<[number, number, number]> = [[1.622, 0.016, 0], [1.600, 0.042, 0.18], [1.568, 0.054, 0.42], [1.522, 0.050, 0.70], [1.462, 0.032, 0.96]];
    const rows: number[][][] = [];
    for (let j = 0; j < spec.length; j++) {
      const [y, o, k] = spec[j], h = hullRing(body, y, MANT, SEG, cz, 0.028);
      if (!h) continue;
      const A = (24 + 26 * k) * D, row: number[][] = [];
      for (let i = 0; i <= 28; i++) {
        const th = A + ((Math.PI * 2 - 2 * A) * i) / 28, i0 = Math.floor(((th / (Math.PI * 2)) * SEG) % SEG);
        const tuft = j >= 3 ? (i % 2 ? 0.012 : -0.006) : 0;
        const rr = h.rad[i0] + cloakPad(eq, y) * 0.78 + o + tuft;
        const py = y + (j === spec.length - 1 ? (hash(i * 2.3) - 0.5) * 0.028 - (i % 2 ? 0.016 : 0) : 0);
        row.push([Math.sin(th) * rr, py, cz + Math.cos(th) * rr, th]);
      }
      rows.push(row);
    }
    if (rows.length >= 2) clothGrid(pc, rows, (j, i) => (j >= 3 && i % 3 === 0 ? REG.cuff : REG.cloak2), DET.rope, weights, (j) => (j === 0 ? 0.72 : 0.96), cz, 4, 0.05);
  } else if (C.collar === 'cowl' && eq.head?.t !== 'hood') {
    const spec: Array<[number, number, number, number, number]> = [
      [1.602, 0.098, 0.006, 0, 0.70], [1.582, 0.114, 0.022, -0.008, 0.62], [1.552, 0.116, 0.036, -0.014, 0.92],
      [1.500, 0.102, 0.032, -0.014, 0.92], [1.448, 0.064, 0.018, -0.008, 0.82], [1.420, 0.032, 0.002, 0, 0.68],
    ];
    const NI = 12, cr = pc.cape?.rest;
    const baseZ = (y: number) => {
      if (cr) {
        const mid = (CAPE.NC - 1) >> 1;
        for (let j = 0; j < CAPE.NR - 1; j++) {
          const yA = cr[(j * CAPE.NC + mid) * 3 + 1], yB = cr[((j + 1) * CAPE.NC + mid) * 3 + 1];
          if (y <= yA && y >= yB) {
            const t = (yA - y) / Math.max(1e-4, yA - yB);
            return cr[(j * CAPE.NC + mid) * 3 + 2] + (cr[((j + 1) * CAPE.NC + mid) * 3 + 2] - cr[(j * CAPE.NC + mid) * 3 + 2]) * t - CAPE_T;
          }
        }
      }
      return -0.115 - cloakPad(eq, y);
    };
    const rows = spec.map(([y0, hw, bulge, yDip]) => {
      const row: number[][] = [];
      for (let i = 0; i <= NI; i++) {
        const u = i / NI, e = u * 2 - 1, c = 1 - e * e;
        row.push([e * hw, y0 + yDip * c, baseZ(y0) - 0.009 - bulge * (0.3 + 0.7 * Math.sin(u * Math.PI)), Math.PI + e * 0.45]);
      }
      return row;
    });
    clothGrid(pc, rows, (j) => (j === 1 ? REG.cloak2 : REG.cloak), C.det ?? DET.cloth, () => [[BI.chest, 1]], (j) => spec[j][4], cz);
  }
  const [rg, dt] = C.clasp === 'brass' ? [REG.brass, DET.brass] : [REG.metal, DET.plate];
  for (const s of [-1, 1]) dome(pc, [s * 0.025, clasp.y, clasp.z - 0.003], [0.017, 0.017, 0.008], BI.chest, rg, dt, 1.5, 'z');
  box(pc, [0, clasp.y, clasp.z + 0.004], [0.026, 0.004, 0.003], BI.chest, rg, dt);
}

// ---------------- Sculpted Closed-Toe 3D Footwear (ZERO bare toes!) ----------------
interface ShoeSpec { top: [number, number]; pad: number; toe: number; sole: number; heel: number; rim: number; out: number; strap?: boolean; det?: number; sabaton?: boolean; }
const SHOE: Record<string, ShoeSpec> = {
  turnshoes: { top: [0.13, 0.12], pad: 0.009, toe: 0.016, sole: 0.014, heel: 0, rim: 0.014, out: 0.003, strap: true },
  boots: { top: [0.305, 0.285], pad: 0.010, toe: 0.018, sole: 0.019, heel: 0.011, rim: 0.040, out: 0.005 },
  ridingboots: { top: [0.460, 0.425], pad: 0.010, toe: 0.019, sole: 0.019, heel: 0.012, rim: 0.048, out: 0.005, strap: true },
  sabatons: { top: [0.335, 0.308], pad: 0.012, toe: 0.024, sole: 0.020, heel: 0.012, rim: 0.036, out: 0.007, det: DET.plate, sabaton: true },
};
const SHOE_SEG = 10;

function tube(
  pc: Piece, rings: number[][][], reg: number, det: number,
  wts: (p: number[]) => Array<[number, number]>, ao: (j: number) => number, close: [number | false, number | false] = [false, false]
): void {
  const R = rings.length, M = rings[0].length;
  const C = rings.map((r) => [0, 1, 2].map((k) => r.reduce((s, p) => s + p[k], 0) / M));
  const N = rings.map((r, j) => r.map((_p, i) => norm3(cross3(sub3(r[(i + 1) % M], r[(i + M - 1) % M]), sub3(rings[Math.min(R - 1, j + 1)][i], rings[Math.max(0, j - 1)][i])))));
  let sg = 0;
  rings.forEach((r, j) => r.forEach((p, i) => { sg += dot3(N[j][i], sub3(p, C[j])); }));
  sg = sg < 0 ? -1 : 1;
  const ids: number[][] = [], pos: number[][] = [], nrm: number[][] = [];
  let v = 0;
  for (let j = 0; j < R; j++) {
    if (j) v += Math.hypot(...sub3(C[j], C[j - 1]));
    let u = 0;
    const row: number[] = [];
    for (let i = 0; i <= M; i++) {
      const p = rings[j][i % M], n = N[j][i % M].map((x) => x * sg);
      if (i) u += Math.hypot(...sub3(p, rings[j][i - 1]));
      const id = pc.v(p, [u, v], ao(j), reg, det, wts(p), n);
      row.push(id); pos[id] = p; nrm[id] = n;
    }
    ids.push(row);
  }
  const tri = (a: number, b: number, c: number) => {
    const g = cross3(sub3(pos[b], pos[a]), sub3(pos[c], pos[a]));
    if (dot3(g, nrm[a]) + dot3(g, nrm[b]) + dot3(g, nrm[c]) >= 0) pc.i.push(a, b, c); else pc.i.push(a, c, b);
  };
  for (let j = 0; j < R - 1; j++) for (let i = 0; i < M; i++) {
    const a = ids[j][i], b = ids[j][i + 1], c = ids[j + 1][i], d = ids[j + 1][i + 1];
    tri(a, b, c); tri(b, d, c);
  }
  for (const e of [0, 1] as const) {
    if (close[e] === false) continue;
    const j = e ? R - 1 : 0, n = norm3(sub3(C[j], C[e ? R - 2 : 1]));
    const c = C[j].map((x, k) => x + n[k] * (close[e] || 0));
    const m = pc.v(c, [0, v * e], ao(j), reg, det, wts(c), n);
    pos[m] = c; nrm[m] = n;
    for (let i = 0; i < M; i++) tri(m, ids[j][i], ids[j][i + 1]);
  }
}

function legHull(body: BodyData, yc: number, bone: number, seg: number): { cx: number; cz: number; rad: Float32Array } | null {
  const { pos: P, si: S, index: I } = body;
  const pts: Array<[number, number]> = [];
  for (let k = 0; k < I.length; k += 3) for (let e = 0; e < 3; e++) {
    const a = I[k + e], b = I[k + (e + 1) % 3];
    if (S[a * 4] !== bone && S[b * 4] !== bone) continue;
    const ya = P[a * 3 + 1] - yc, yb = P[b * 3 + 1] - yc;
    if ((ya < 0) === (yb < 0)) continue;
    const t = ya / (ya - yb);
    pts.push([P[a * 3] + (P[b * 3] - P[a * 3]) * t, P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * t]);
  }
  if (pts.length < 8) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Array<[number, number]> = [], up: Array<[number, number]> = [];
  for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const H = lo.slice(0, -1).concat(up.slice(0, -1));
  let x0 = 9, x1 = -9, z0 = 9, z1 = -9;
  for (const [x, z] of H) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rad = new Float32Array(seg);
  for (let i = 0; i < seg; i++) {
    const th = Math.PI + (i / seg) * Math.PI * 2, dx = Math.sin(th), dz = Math.cos(th);
    let best = 0;
    for (let k = 0; k < H.length; k++) {
      const A = H[k], B = H[(k + 1) % H.length], ex = B[0] - A[0], ez = B[1] - A[1], den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const ax = A[0] - cx, az = A[1] - cz, t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
      if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.max(best, t);
    }
    rad[i] = best;
  }
  return { cx, cz, rad };
}

function shoe(pc: Piece, body: BodyData, o: ShoeSpec, bone: number, thigh: number, side: number): void {
  const { pos: P, si: S, index: I } = body, CAP = 0.074, M = SHOE_SEG, vs: number[] = [];
  let y0 = 9, z0 = 9, z1 = -9;
  for (let v = 0; v < body.n; v++) {
    const y = P[v * 3 + 1];
    if (S[v * 4] !== bone || P[v * 3] * side <= 0 || y > CAP) continue;
    vs.push(v); y0 = Math.min(y0, y); z0 = Math.min(z0, P[v * 3 + 2]); z1 = Math.max(z1, P[v * 3 + 2]);
  }
  if (vs.length < 8) return;
  const len = z1 - z0, W: Array<[number, number]> = [[bone, 1]], foot = () => W, pad = o.pad, yb = y0;
  const dz = vs.length < 40 ? 0.036 : 0.015;
  const slice = (z: number) => {
    let xl = 9, xr = -9, yt = -9;
    for (const v of vs) {
      if (Math.abs(P[v * 3 + 2] - z) > dz) continue;
      const x = P[v * 3]; xl = Math.min(xl, x); xr = Math.max(xr, x); yt = Math.max(yt, P[v * 3 + 1]);
    }
    return xl < xr ? { cx: (xl + xr) / 2, a: (xr - xl) / 2, top: yt } : null;
  };
  const HB = 0.3, us = [0, 0.14, 0.28, 0.46, 0.64, 0.80, 0.92, 1];
  if (o.heel) us.push(HB, HB + 0.02);
  us.sort((a, b) => a - b);
  const st: Array<{ u: number; z: number; cx: number; a: number; top: number }> = [];
  for (const u of us) { const q = slice(z0 + len * u); if (q) st.push({ u, z: z0 + len * u, ...q }); }
  if (st.length < 4) return;
  const sm = st.map((q, i) => {
    const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i + 1)];
    return {
      ...q,
      a: Math.max(q.a - 0.002, (a.a + 2 * q.a + b.a) / 4),
      top: Math.max(Math.min(q.top, CAP) - 0.002, (Math.min(a.top, CAP) + 2 * Math.min(q.top, CAP) + Math.min(b.top, CAP)) / 4),
    };
  });
  const up = sm.map((q) => ({ z: q.z, u: q.u, cx: q.cx, a: q.a + pad, h: Math.max(0.032, (q.top + pad * 0.85 - yb) * (1 - 0.1 * smoothstep(0.7, 1, q.u))) }));
  const t0 = up[0], t1 = up[up.length - 1];
  up.unshift({ z: t0.z - pad * 0.65, u: (-0.65 * pad) / len, cx: t0.cx, a: t0.a * 0.68, h: t0.h * 0.96 });
  for (const [t, fw, fh] of [[0.42, 0.88, 0.84], [0.82, 0.54, 0.52]]) up.push({ z: t1.z + o.toe * t, u: 1 + (t * o.toe) / len, cx: t1.cx, a: t1.a * fw, h: t1.h * fh });
  const ring = (q: { cx: number; z: number }, a: number, ylo: number, yhi: number, nt: number, nb: number, k = 0.5, m = M) => {
    const yk = ylo + (yhi - ylo) * k, r: number[][] = [];
    for (let i = 0; i < m; i++) {
      const th = Math.PI + (i / m) * Math.PI * 2, s = Math.sin(th), c = Math.cos(th);
      r.push(c > 0 ? [q.cx + a * se(s, nt), yk + (yhi - yk) * se(c, nt), q.z] : [q.cx + a * se(s, nb), yk + (yk - ylo) * se(c, nb), q.z]);
    }
    return r;
  };
  const sd = o.det ?? DET.leather, upperReg = o.sabaton ? REG.metal : REG.feet;
  tube(pc, up.map((q) => ring(q, q.a, yb, yb + q.h, 2.1, 5, 0.3)), upperReg, sd, foot, () => 0.95, [pad * 0.2, o.toe * 0.22]);
  // Articulated overlapping steel foot-lames & brass instep rivets on sabatons
  if (o.sabaton) {
    for (const uLame of [0.40, 0.58, 0.76]) {
      const q = up.find((x) => x.u >= uLame);
      if (!q) continue;
      const rs = [-0.011, 0, 0.011].map((dz) => ring({ cx: q.cx, z: q.z + dz }, q.a + 0.0045, yb + 0.004, yb + q.h + 0.0045, 2.1, 5, 0.3));
      tube(pc, rs, REG.body, DET.plate, foot, (j) => (j === 1 ? 1.0 : 0.84), [false, false]);
      box(pc, [q.cx + side * (q.a + 0.005), yb + q.h * 0.55, q.z], [0.004, 0.005, 0.005], bone, REG.brass, DET.brass);
    }
  }
  // Stitched welt + contoured arch-heel sole
  const ends = <T extends { z: number; a: number }>(rs: T[]) => [{ ...rs[0], z: rs[0].z - 0.004, a: rs[0].a * 0.5 }, ...rs, { ...rs[rs.length - 1], z: rs[rs.length - 1].z + 0.004, a: rs[rs.length - 1].a * 0.5 }];
  const wide = ends(up.map((q) => ({ ...q, a: q.a + 0.004 })));
  const arch = (u: number) => (u <= HB ? 0 : o.heel * Math.min(1, (u - HB) / 0.02) * (1 - smoothstep(0.47, 0.63, u)));
  tube(pc, wide.map((q) => ring(q, q.a - 0.001, yb - 0.001, yb + 0.006, 8, 8, 0.5, 8)), o.sabaton ? REG.metal : REG.cuff, o.sabaton ? DET.plate : DET.rope, foot, () => 0.9, [0.002, 0.002]);
  tube(pc, wide.map((q) => ring(q, q.a, yb - o.sole + arch(q.u), yb - 0.0005, 8, 8, 0.5, 8)), REG.feet, DET.sole, foot, () => 0.78, [0.002, 0.002]);
  if (o.strap) {
    const q = up.find((x) => x.u >= 0.45);
    if (q) {
      const bs = [-0.008, 0, 0.008].map((dz) => ring({ cx: q.cx, z: q.z + dz }, q.a + 0.0038, yb + 0.002, yb + q.h + 0.0038, 2.1, 5, 0.3));
      tube(pc, bs, REG.cuff, DET.leather, foot, () => 1, [false, false]);
      box(pc, [q.cx + side * (q.a + 0.005), yb + q.h * 0.62, q.z], [0.004, 0.008, 0.007], bone, REG.brass, DET.brass);
    }
  }
  // Leg-fitted boot shaft + turned-down cuff
  const [tf, tb] = o.top, tm = (tf + tb) / 2, slant = (i: number) => (1 + Math.cos(Math.PI + (i / M) * Math.PI * 2)) / 2;
  const hulls = new Map<number, { cx: number; cz: number; rad: Float32Array } | null>();
  const hull = (y: number) => { const k = Math.round(Math.max(y, 0.09) * 200); if (!hulls.has(k)) hulls.set(k, legHull(body, k / 200, bone, M)); return hulls.get(k); };
  const tops = [tb - o.rim - 0.01, (tb - o.rim + tm) / 2, tm, tf + 0.005].map(hull).filter((q): q is { cx: number; cz: number; rad: Float32Array } => Boolean(q));
  if (tops.length >= 2) {
    const top = { cx: tops.reduce((a, q) => a + q.cx, 0) / tops.length, cz: tops.reduce((a, q) => a + q.cz, 0) / tops.length, rad: new Float32Array(M) };
    for (let i = 0; i < M; i++) {
      const th = Math.PI + (i / M) * Math.PI * 2;
      top.rad[i] = Math.max(...tops.map((q) => q.rad[i] + (q.cx - top.cx) * Math.sin(th) + (q.cz - top.cz) * Math.cos(th)));
    }
    const hs: number[] = [];
    for (let y = tb - o.rim - 0.01; y > 0.13; y -= 0.055) hs.push(y);
    for (const y of [0.12, 0.09, yb + 0.05, yb + 0.028]) if (y < tb - o.rim - 0.005) hs.push(y);
    const legW = skinNear(body, new Set([bone, thigh]), 0.04);
    const shaft = (q: { cx: number; cz: number; rad: Float32Array }, y: number | ((i: number) => number), off: (yv: number) => number) => {
      const r: number[][] = [];
      for (let i = 0; i < M; i++) {
        const th = Math.PI + (i / M) * Math.PI * 2, yv = typeof y === 'function' ? y(i) : y, rr = q.rad[i] + off(yv);
        r.push([q.cx + rr * Math.sin(th), yv, q.cz + rr * Math.cos(th)]);
      }
      return r;
    };
    const tapered = (y: number) => pad * (y < 0.09 ? 0.4 + 0.6 * smoothstep(yb + 0.028, 0.09, y) : 1);
    const rings = [shaft(top, (i) => tb + (tf - tb) * slant(i) - o.rim + 0.004, () => pad)];
    for (const y of hs) { const q = hull(y); if (q) rings.push(shaft(q, y, tapered)); }
    tube(pc, rings, upperReg, sd, (p) => legW(p[0], p[1], p[2]), () => 0.95);
    const at = (dy: number) => (i: number) => tb + (tf - tb) * slant(i) + dy;
    tube(pc, [
      shaft(top, at(0.001), () => 0.003), shaft(top, at(0.004), () => pad + o.out * 0.6), shaft(top, at(-0.004), () => pad + o.out),
      shaft(top, at(-o.rim), () => pad + o.out), shaft(top, at(-o.rim - 0.004), () => pad - 0.002),
    ], o.sabaton ? REG.metal : REG.cuff, sd, (p) => legW(p[0], p[1], p[2]), (j) => (j === 0 ? 0.72 : 1));
  }
  // Drop 100% of underlying foot, toe, and lower-shin skin triangles so bare toes NEVER appear!
  const hideTop = tb - 0.015;
  const under = (v: number) => P[v * 3] * side > 0 && P[v * 3 + 1] < hideTop && (S[v * 4] === bone || S[v * 4] === thigh);
  for (let k = 0; k < I.length; k += 3) if (under(I[k]) && under(I[k + 1]) && under(I[k + 2])) pc.hide.add(k / 3);
}

function footwear(pc: Piece, body: BodyData, style: string): void {
  const spec = SHOE[style] ?? SHOE.boots;
  for (const [bone, thigh, side] of [[BI.lSh, BI.lTh, 1], [BI.rSh, BI.rTh, -1]] as const) shoe(pc, body, spec, bone, thigh, side);
}

export function buildOutfitPieces(body: BodyData, sh: number, thx: number, look: CharacterLook, eq: OutfitEquipment, capeBase: number | null): OutfitBuildResult {
  const shDy = look.sex === 'f' || look.kind ? 0 : MALE_SHAPE.shDrop;
  const pc = new Piece();
  const hasTabard = eq.over?.t === 'tabard' || eq.over?.t === 'surcoat';
  const belt = (rope: boolean, off = 0.025) => {
    const s = band(pc, body, 0.985, 1.045, off, BI.hips, TORSO_W, rope ? REG.rope : REG.leather, rope ? DET.rope : DET.leather, 0.8);
    if (s && !rope) {
      box(pc, [0, 1.015, s.zf + off + 0.004], [0.028, 0.024, 0.009], BI.hips, REG.brass, DET.brass);
      box(pc, [0.044, 0.925, s.zf + off + 0.003], [0.016, 0.075, 0.006], BI.hips, REG.leather, DET.leather);
      box(pc, [0.044, 0.848, s.zf + off + 0.004], [0.016, 0.014, 0.007], BI.hips, REG.brass, DET.brass);
    }
  };
  const top = (bones: Set<number>, yhi: number, t: number, det: number, reg: number = REG.body) => shell(pc, body, bones, 0.99, body.neck ? 9 : yhi, t, reg, det, true);
  const collar = (det: number, h: number, t0 = 0.005, reg: number = REG.body) => { if (eq.head?.t !== 'hood' && body.neck) neckBand(pc, body, h, t0, t0 + 0.01, reg, det); };
  const hasCloak = Boolean(eq.cloak?.t);
  const bt = eq.body?.t;
  switch (bt) {
    case 'ragtunic': skirt(pc, body, 1.03, 0.78, { jag: 0.07, flare: 0.025 }); if (!hasTabard) belt(true); break;
    case 'tunic': skirt(pc, body, 1.03, 0.72); if (!hasTabard) belt(false); break;
    case 'robe':
      top(FULL_ARMS, 1.6, 0.009, DET.cloth, REG.body);
      shell(pc, body, FOREARMS, 0.97, 1.045, 0.016, REG.trim, DET.cloth, false, false);
      skirt(pc, body, 0.56, 0.145, { off: 0.022, flare: 0.06, reg: REG.legs, hide: false });
      skirt(pc, body, 1.03, 0.195, { off: 0.036, flare: 0.115, reg: REG.body, trimReg: REG.trim });
      if (!hasTabard) {
        const D = Math.PI / 180;
        drapePanel(pc, body, 1.48, 0.27, -12 * D, 12 * D, { off: 0.052, flare: 0.148, seg: 4, regFn: (_j, i, _J, I) => (i === 0 || i === I - 1 ? REG.brass : REG.trim) });
        belt(false, 0.056);
      }
      collar(DET.cloth, 0.028, 0.009, REG.trim);
      break;
    case 'gambeson':
      top(FULL_ARMS, 1.6, 0.013, DET.quilt);
      skirt(pc, body, 1.03, 0.60, { det: DET.quilt, off: 0.028, trimReg: REG.leather });
      buildArmoredArms(pc, body, sh, shDy, false, false);
      buildChestBaldric(pc, body, 0.046);
      collar(DET.quilt, 0.034, 0.013);
      if (!hasTabard) belt(false, 0.028);
      break;
    case 'jerkin':
      top(FULL_ARMS, 1.56, 0.006, DET.cloth, REG.arms);
      shell(pc, body, TORSO_W, 0.99, 1.53, 0.013, REG.body, DET.leather, true, false);
      skirt(pc, body, 1.03, 0.76, { det: DET.leather, off: 0.025, trimReg: REG.leather });
      buildArmoredArms(pc, body, sh, shDy, false, false);
      buildChestBaldric(pc, body, 0.042);
      collar(DET.leather, 0.026, 0.012);
      if (!hasTabard) belt(false, 0.028);
      break;
    case 'brigandine':
      top(UPPER_ARMS, 1.56, 0.011, DET.mail, REG.legs2);
      shell(pc, body, TORSO_W, 0.99, 1.54, 0.017, REG.body, DET.rivets, true, false);
      skirt(pc, body, 1.03, 0.66, { det: DET.rivets, off: 0.031, trimReg: REG.brass });
      buildArmoredArms(pc, body, sh, shDy, false, false);
      buildPauldrons(pc, body, sh, shDy, 1, hasCloak);
      if (!hasTabard) belt(false, 0.032);
      break;
    case 'lightplate':
      top(UPPER_ARMS, 1.58, 0.011, DET.mail, REG.legs2);
      buildCuirass(pc, body, false);
      skirt(pc, body, 1.03, 0.68, { reg: REG.legs2, det: DET.mail, off: 0.020 });
      buildFauldsAndTassets(pc, body, false, hasTabard);
      buildArmoredArms(pc, body, sh, shDy, true, false);
      collar(DET.plate, 0.036, 0.016, REG.metal);
      buildPauldrons(pc, body, sh, shDy, 2, hasCloak);
      if (!hasTabard) belt(false, 0.038);
      break;
    case 'heavyplate':
      top(UPPER_ARMS, 1.60, 0.012, DET.mail, REG.legs2);
      buildCuirass(pc, body, true);
      skirt(pc, body, 1.03, 0.64, { reg: REG.legs2, det: DET.mail, off: 0.022 });
      buildFauldsAndTassets(pc, body, true, hasTabard);
      buildArmoredArms(pc, body, sh, shDy, true, true);
      collar(DET.plate, 0.042, 0.020, REG.metal);
      buildPauldrons(pc, body, sh, shDy, 3, hasCloak);
      if (!hasTabard) belt(false, 0.044);
      break;
  }
  const lt = eq.legs?.t;
  if (lt === 'heavygreaves' || lt === 'lightgreaves') {
    const hv = lt === 'heavygreaves';
    shell(pc, body, hv ? new Set([BI.lTh, BI.rTh, BI.lSh, BI.rSh]) : new Set([BI.lSh, BI.rSh]), 0.27, hv ? 0.89 : 0.54, hv ? 0.013 : 0.011, REG.metal, DET.plate);
    for (const s of [1, -1]) {
      const bSh = s > 0 ? BI.lSh : BI.rSh;
      dome(pc, [s * thx, 0.488, hv ? 0.052 : 0.048], hv ? [0.060, 0.066, 0.040] : [0.054, 0.058, 0.034], bSh, REG.metal, DET.plate, 1.52, 'z');
      dome(pc, [s * (thx + 0.054), 0.488, 0.014], [0.022, 0.046, 0.038], bSh, hv ? REG.brass : REG.metal, hv ? DET.brass : DET.plate, 1.35, 'x');
    }
  }
  const ov = eq.over?.t, D = Math.PI / 180;
  if (ov === 'tabard' || ov === 'surcoat') {
    const hem = ov === 'surcoat' ? 0.45 : 0.62, isCleric = bt === 'robe', isPlate = bt === 'lightplate' || bt === 'heavyplate' || bt === 'brigandine';
    const quartered = ov === 'tabard' && isPlate;
    const off = bt === 'heavyplate' ? 0.054 : isPlate ? 0.050 : 0.046;
    const cBulge = bt === 'heavyplate' ? 0.034 : bt === 'lightplate' ? 0.028 : 0;
    const flare = isCleric ? 0.115 : 0.056;
    const regPanel = (j: number, i: number, J: number, I: number) => {
      if (j === J - 1 || i === 0 || i === I - 1) return REG.brass;
      if (isCleric) {
        const midI = Math.abs(i - (I - 1) / 2) <= 0.65, crossBar = j === 2 || j === 3;
        return midI || (crossBar && i >= 2 && i <= I - 3) ? REG.brass : REG.trim;
      }
      if (quartered) return (j < Math.floor(J * 0.34)) !== (i < Math.floor(I / 2)) ? REG.trim : REG.cloak2;
      return Math.abs(i - (I - 1) / 2) <= 0.6 ? REG.brass : REG.trim;
    };
    drapePanel(pc, body, 1.50, hem, -42 * D, 42 * D, { off, flare, chestBulge: cBulge, jag: 0.010, seg: 10, regFn: regPanel });
    drapePanel(pc, body, 1.50, hem, 138 * D, 222 * D, { off: off + 0.004, flare: flare + 0.010, jag: 0.010, seg: 10, regFn: regPanel });
    // Cinch the heavy buckled sword-belt OUTSIDE the tabard waist so it wraps cleanly!
    belt(false, off + 0.012);
  } else if (ov === 'apron') {
    drapePanel(pc, body, 1.36, 0.52, -56 * D, 56 * D, { reg: REG.leather, det: DET.leather, off: 0.050, flare: 0.068, seg: 10 });
  }
  if (eq.feet?.t) footwear(pc, body, eq.feet.t);
  if (eq.head?.t === 'hood') { buildMedievalHood(pc, body, eq); if (!eq.cloak?.t) hoodCapelet(pc, body, eq); }
  else if (eq.head?.t === 'wimple') buildWimple(pc, body, eq);
  if (eq.cloak?.t) cloakGarment(pc, body, eq.cloak.t, eq, capeBase);
  return { parts: pc.p.length ? [pc.out()] : [], hide: pc.hide, hoseTop: pc.hoseTop, cape: pc.cape };
}