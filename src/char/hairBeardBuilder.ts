import { smoothNormals, smoothstep } from './charAssets';
import type { BuiltPart, OutfitEquipment } from './outfitBuilder';
import { armorSpec, BI, DET, REG } from './rigDefs';

export interface HairBodyInput { n: number; pos: Float32Array; si: Uint8Array; sw: Uint8Array; }

const PI = Math.PI, TAU = PI * 2;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const norm3 = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const sub3 = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a: number[], b: number[]) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a: number[], s: number) => [a[0] * s, a[1] * s, a[2] * s];
const dot3 = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const h1 = (x: number) => { const s = Math.sin(x * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };

interface SkullMap { cx: number; cy: number; cz: number; dirOf(az: number, el: number): number[]; ptDir(d: number[], off?: number): number[]; }
interface FaceMap { cx: number; cz: number; pt(az: number, y: number, off?: number): number[]; cheekTopY(a: number): number; jawBotY(a: number): number; }

function buildSkullMap(body: HairBodyInput): SkullMap {
  const { pos: P, si: S, sw: W, n } = body;
  let yMax = -9, zMin = 9, zMax = -9;
  for (let v = 0; v < n; v++) {
    let hw = 0; for (let k = 0; k < 4; k++) if (S[v * 4 + k] === BI.head) hw += W[v * 4 + k] / 255;
    if (hw < 0.5) continue;
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (y > yMax) yMax = y;
    if (y > 1.775 && y < 1.845 && Math.abs(x) < 0.06) { zMin = Math.min(zMin, z); zMax = Math.max(zMax, z); }
  }
  const cx = 0, cy = yMax - 0.094, cz = (zMin + zMax) * 0.5, NA = 32, NE = 16, grid = new Float32Array(NA * NE);
  for (let v = 0; v < n; v++) {
    let hw = 0; for (let k = 0; k < 4; k++) if (S[v * 4 + k] === BI.head) hw += W[v * 4 + k] / 255;
    if (hw < 0.35) continue;
    const dx = P[v * 3] - cx, dy = P[v * 3 + 1] - cy, dz = P[v * 3 + 2] - cz, r = Math.hypot(dx, dy, dz);
    if (r < 0.04 || r > 0.145 || (Math.abs(dx) > 0.082 && dy < 0.015 && dy > -0.058 && dz < 0.02 && dz > -0.04) || (dz > 0.098 && Math.abs(dx) < 0.028 && dy < 0.015)) continue;
    const az = (Math.atan2(dx, dz) + TAU) % TAU, el = Math.asin(clamp(dy / r, -1, 1));
    if (el < -0.78) continue;
    const ia = Math.min(NA - 1, Math.floor((az / TAU) * NA)), ie = clamp(Math.floor(((el + 0.78) / (PI * 0.5 + 0.78)) * NE), 0, NE - 1);
    if (r > grid[ie * NA + ia]) grid[ie * NA + ia] = r;
  }
  for (let pass = 0; pass < 4; pass++) for (let ie = 0; ie < NE; ie++) for (let ia = 0; ia < NA; ia++) {
    const id = ie * NA + ia; if (grid[id] > 0) continue;
    let s = 0, c = 0;
    for (const [da, de] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const je = ie + de; if (je >= 0 && je < NE && grid[je * NA + (ia + da + NA) % NA] > 0) { s += grid[je * NA + (ia + da + NA) % NA]; c++; }
    }
    grid[id] = c ? s / c : 0.092;
  }
  const sm = new Float32Array(grid);
  for (let ie = 1; ie < NE - 1; ie++) for (let ia = 0; ia < NA; ia++) {
    const l = grid[ie * NA + (ia + NA - 1) % NA], r = grid[ie * NA + (ia + 1) % NA], u = grid[(ie + 1) * NA + ia], d = grid[(ie - 1) * NA + ia], c = grid[ie * NA + ia];
    sm[ie * NA + ia] = Math.max(c, c * 0.55 + (l + r + u + d) * 0.1125);
  }
  let topSum = 0; for (let ia = 0; ia < NA; ia++) topSum += sm[(NE - 1) * NA + ia];
  for (let ia = 0; ia < NA; ia++) sm[(NE - 1) * NA + ia] = topSum / NA;
  const radAt = (az: number, el: number) => {
    const a = (((az % TAU) + TAU) % TAU) / TAU * NA, e = clamp((el + 0.78) / (PI * 0.5 + 0.78) * (NE - 1), 0, NE - 1.001);
    const a0 = Math.floor(a) % NA, a1 = (a0 + 1) % NA, fa = a - Math.floor(a), e0 = Math.floor(e), e1 = Math.min(NE - 1, e0 + 1), fe = e - e0;
    return (sm[e0 * NA + a0] * (1 - fa) + sm[e0 * NA + a1] * fa) * (1 - fe) + (sm[e1 * NA + a0] * (1 - fa) + sm[e1 * NA + a1] * fa) * fe;
  };
  return {
    cx, cy, cz, dirOf: (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)],
    ptDir: (d, off = 0) => { const u = norm3(d), r = radAt(Math.atan2(u[0], u[2]), Math.asin(clamp(u[1], -1, 1))) + off; return [cx + u[0] * r, cy + u[1] * r, cz + u[2] * r]; },
  };
}

function buildFaceMap(body: HairBodyInput): FaceMap {
  const { pos: P, si: S, sw: W, n } = body, cx = 0, cz = 0.028, Y0 = 1.616, Y1 = 1.766, NY = 22, AZ = 1.62, NA = 30, grid = new Float32Array(NY * NA);
  for (let v = 0; v < n; v++) {
    let hw = 0; for (let k = 0; k < 4; k++) if (S[v * 4 + k] === BI.head) hw += W[v * 4 + k] / 255;
    if (hw < 0.30) continue;
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (y < Y0 || y > Y1 || (Math.abs(x) > 0.078 && z < 0.025) || (y > 1.703 && Math.abs(x) < 0.022 && z > 0.134)) continue;
    const dx = x - cx, dz = z - cz, az = Math.atan2(dx, dz), r = Math.hypot(dx, dz);
    if (Math.abs(az) > AZ || r < 0.032 || r > 0.132) continue;
    const ia = clamp(Math.floor(((az + AZ) / (2 * AZ)) * NA), 0, NA - 1), iy = clamp(Math.floor(((y - Y0) / (Y1 - Y0)) * NY), 0, NY - 1);
    if (r > grid[iy * NA + ia]) grid[iy * NA + ia] = r;
  }
  for (let iy = 0; iy < NY; iy++) for (let ia = 0; ia < NA / 2; ia++) {
    const best = Math.max(grid[iy * NA + ia], grid[iy * NA + (NA - 1 - ia)]);
    if (best > 0) { grid[iy * NA + ia] = best; grid[iy * NA + (NA - 1 - ia)] = best; }
  }
  for (let pass = 0; pass < 6; pass++) for (let iy = 0; iy < NY; iy++) for (let ia = 0; ia < NA; ia++) {
    const id = iy * NA + ia; if (grid[id] > 0) continue;
    let s = 0, c = 0;
    for (const [da, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ja = ia + da, jy = iy + dy;
      if (ja >= 0 && ja < NA && jy >= 0 && jy < NY && grid[jy * NA + ja] > 0) { s += grid[jy * NA + ja]; c++; }
    }
    if (c) grid[id] = s / c;
  }
  const sm = new Float32Array(grid);
  for (let iy = 1; iy < NY - 1; iy++) for (let ia = 1; ia < NA - 1; ia++) {
    const id = iy * NA + ia; sm[id] = Math.max(grid[id] * 0.96, grid[id] * 0.62 + (grid[id - 1] + grid[id + 1] + grid[id - NA] + grid[id + NA]) * 0.095);
  }
  const radAt = (az: number, y: number) => {
    const u = clamp((az + AZ) / (2 * AZ) * (NA - 1), 0, NA - 1.001), v = clamp((y - Y0) / (Y1 - Y0) * (NY - 1), 0, NY - 1.001);
    const a0 = Math.floor(u), a1 = Math.min(NA - 1, a0 + 1), fa = u - a0, y0 = Math.floor(v), y1 = Math.min(NY - 1, y0 + 1), fy = v - y0;
    return (sm[y0 * NA + a0] * (1 - fa) + sm[y0 * NA + a1] * fa) * (1 - fy) + (sm[y1 * NA + a0] * (1 - fa) + sm[y1 * NA + a1] * fa) * fy;
  };
  return {
    cx, cz, pt: (az, y, off = 0) => { const r = radAt(az, y) + off; return [cx + Math.sin(az) * r, y, cz + Math.cos(az) * r]; },
    cheekTopY: (a) => (a < 0.34 ? 1.668 : 1.674 + 0.068 * Math.pow(smoothstep(0.34, 1.44, a), 1.25)),
    jawBotY: (a) => 1.635 + 0.028 * smoothstep(0.28, 1.38, a),
  };
}

function hairlineEl(az: number, style: 'normal' | 'low' = 'normal'): number {
  const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az))), front = style === 'low' ? 0.35 : 0.40;
  if (a < 0.65) return front + 0.04 * Math.sin((a / 0.65) * PI);
  if (a < 1.24) return lerp(front, -0.15, (a - 0.65) / 0.59);
  if (a < 1.72) return lerp(-0.15, -0.02, Math.sin(((a - 1.24) / 0.48) * PI)) - 0.14 * ((a - 1.24) / 0.48);
  return lerp(-0.26, -0.56, smoothstep(1.72, PI, a));
}

class StrandMesh {
  public p: number[] = []; public u: number[] = []; public ao: number[] = [];
  public reg: number[] = []; public det: number[] = []; public si: number[] = []; public sw: number[] = []; public i: number[] = [];
  private seed = 0;

  public v(pt: number[], uv: [number, number], ao: number, cb = 0): number {
    const k = this.p.length / 3, w1 = Math.round(clamp(cb, 0, 0.52) * 255);
    this.p.push(pt[0], pt[1], pt[2]); this.u.push(uv[0], uv[1]); this.ao.push(clamp(ao, 0.32, 1.05));
    this.reg.push(REG.hair); this.det.push(DET.hair); this.si.push(BI.head, BI.chest, 0, 0); this.sw.push(255 - w1, w1, 0, 0);
    return k;
  }

  public ensureOutward(iStart: number, triIdx: number, outDir: number[]): void {
    const k = iStart + triIdx * 3; if (k + 2 >= this.i.length) return;
    const a = this.i[k] * 3, b = this.i[k + 1] * 3, c = this.i[k + 2] * 3;
    const e1 = [this.p[b] - this.p[a], this.p[b + 1] - this.p[a + 1], this.p[b + 2] - this.p[a + 2]];
    const e2 = [this.p[c] - this.p[a], this.p[c + 1] - this.p[a + 1], this.p[c + 2] - this.p[a + 2]];
    if (dot3(cross3(e1, e2), outDir) < 0) for (let t = iStart; t < this.i.length; t += 3) { const tmp = this.i[t + 1]; this.i[t + 1] = this.i[t + 2]; this.i[t + 2] = tmp; }
  }

  public lock(pts: number[][], ws: number[], outHint: number[], cam = 0.008, back = 0.45, ao0 = 0.62, ao1 = 1.02, chest = false): void {
    const N = pts.length; if (N < 2) return;
    const uOff = (this.seed++ * 0.37) % 3, rows: number[][] = [];
    for (let j = 0; j < N; j++) {
      const t = j / (N - 1), p = pts[j], T = norm3(sub3(pts[Math.min(N - 1, j + 1)], pts[Math.max(0, j - 1)]));
      let O = sub3(outHint, mul3(T, dot3(outHint, T))); if (Math.hypot(O[0], O[1], O[2]) < 1e-4) O = [0, 0, 1]; O = norm3(O);
      const S = norm3(cross3(T, O)), w = ws[j], h = cam * Math.sin(clamp(t, 0.04, 0.96) * PI * 0.85) + 0.0014;
      const ao = lerp(ao0, ao1, Math.pow(t, 0.72)), cb = chest ? clamp((1.62 - p[1]) / 0.24, 0, 0.50) : 0;
      rows.push([
        this.v(sub3(p, mul3(S, w)), [uOff, t], ao * 0.86, cb), this.v(add3(p, mul3(O, h)), [uOff + 0.30, t], ao * 1.04, cb),
        this.v(add3(p, mul3(S, w)), [uOff + 0.60, t], ao * 0.86, cb), this.v(sub3(p, mul3(O, h * back)), [uOff + 0.30, t], ao * 0.58, cb),
      ]);
    }
    for (let j = 0; j < N - 1; j++) for (let k = 0; k < 4; k++) {
      const a = rows[j], b = rows[j + 1], kn = (k + 1) % 4; this.i.push(a[k], a[kn], b[k], a[kn], b[kn], b[k]);
    }
  }

  public whorlShell(sk: SkullMap, cfg: { lift?: (az: number, el: number, fv: number) => number; line?: (az: number) => number; drop?: (az: number, fv: number) => number; phiMin?: number; openTop?: boolean; whorl?: number[]; } = {}): void {
    const iStart = this.i.length, NA = 36, NR = 10, whorl = norm3(cfg.whorl ?? [-0.18, 0.88, -0.44]);
    let b1 = sub3([0, 0, 1], mul3(whorl, dot3([0, 0, 1], whorl))); if (Math.hypot(b1[0], b1[1], b1[2]) < 1e-4) b1 = [0, 1, 0]; b1 = norm3(b1);
    const b2 = norm3(cross3(whorl, b1)), lineFn = cfg.line ?? ((az: number) => hairlineEl(az)), liftFn = cfg.lift ?? (() => 0.008), dropFn = cfg.drop ?? (() => 0);
    const phiMin = cfg.phiMin ?? 0, openTop = Boolean(cfg.openTop), rays: Array<{ tang: number[]; phiMax: number }> = [];
    for (let i = 0; i <= NA; i++) {
      const th = (i / NA) * TAU, tang = add3(mul3(b1, Math.cos(th)), mul3(b2, Math.sin(th)));
      let lo = Math.max(0.22, phiMin + 0.06), hi = PI * 0.90;
      for (let it = 0; it < 12; it++) {
        const mid = (lo + hi) * 0.5, d = add3(mul3(whorl, Math.cos(mid)), mul3(tang, Math.sin(mid)));
        if (Math.asin(clamp(d[1], -1, 1)) > lineFn(Math.atan2(d[0], d[2]))) lo = mid; else hi = mid;
      }
      rays.push({ tang, phiMax: (lo + hi) * 0.5 });
    }
    const apex = openTop ? -1 : this.v(sk.ptDir(whorl, liftFn(0, PI * 0.5, 0)), [0.5, 0.02], 0.68), rows: number[][] = [];
    for (let j = openTop ? 0 : 1; j < NR; j++) {
      const fv = j / (NR - 1), row: number[] = [];
      for (let i = 0; i <= NA; i++) {
        const ray = rays[i], phi = openTop ? lerp(phiMin, ray.phiMax, fv) : ray.phiMax * Math.pow(fv, 0.96);
        const d = norm3(add3(mul3(whorl, Math.cos(phi)), mul3(ray.tang, Math.sin(phi)))), az = Math.atan2(d[0], d[2]), el = Math.asin(clamp(d[1], -1, 1));
        const p = sk.ptDir(d, Math.max(0.0035, liftFn(az, el, fv))), dr = dropFn(az, fv);
        if (dr > 0) { p[1] -= dr; const bk = smoothstep(1.1, 2.2, Math.abs(az)); if (p[1] < sk.cy - 0.08) p[2] -= (sk.cy - 0.08 - p[1]) * (0.24 * bk + 0.04 * (1 - bk)); }
        row.push(this.v(p, [(i / NA) * 5.2, fv], lerp(0.68, 0.98, fv)));
      }
      rows.push(row);
    }
    if (!openTop) for (let i = 0; i < NA; i++) this.i.push(apex, rows[0][i], rows[0][i + 1]);
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < NA; i++) { const a = rows[j], b = rows[j + 1]; this.i.push(a[i], b[i], a[i + 1], a[i + 1], b[i], b[i + 1]); }
    this.ensureOutward(iStart, 0, openTop ? norm3([this.p[rows[0][0] * 3] - sk.cx, this.p[rows[0][0] * 3 + 1] - sk.cy, this.p[rows[0][0] * 3 + 2] - sk.cz]) : whorl);
  }

  public partedShell(sk: SkullMap, dropFn: (u: number) => number, waveAmp: number, ridgeAmp: number, rootLift: number, openFront: number): void {
    const NU = 24, NV = 12;
    for (const s of [-1, 1]) {
      const iStart = this.i.length, grid: number[][] = [];
      let midP: number[] | null = null;
      for (let iu = 0; iu <= NU; iu++) {
        const u = iu / NU, angS = lerp(0.56, PI - 0.34, u), dStart = norm3([-0.10 * Math.sin(clamp((1 - u) * 1.15, 0, 1) * PI * 0.5), Math.sin(angS), Math.cos(angS)]);
        const azEnd = s * lerp(openFront, PI, Math.pow(u, 0.92)), dEnd = sk.dirOf(azEnd, lerp(0.06, -0.04, u));
        const rWave = Math.sin(u * PI * 10 + (s > 0 ? 0.6 : 0)) * 0.65 + Math.sin(u * PI * 21 + 1.1) * 0.35;
        const drop = Math.max(0, dropFn(u) * (0.88 + 0.12 * Math.sin(u * PI * 9 + s))), backK = smoothstep(0.35, 0.85, u);
        const pMid = sk.ptDir(dEnd, 0.006 + rootLift * 0.62 + ridgeAmp * 0.45 * rWave), row: number[] = [];
        for (let iv = 0; iv <= NV; iv++) {
          const fv = iv / NV; let p: number[];
          if (fv <= 0.42 || drop <= 0.005) {
            const t = drop <= 0.005 ? fv : fv / 0.42, d = norm3([lerp(dStart[0], dEnd[0], t), lerp(dStart[1], dEnd[1], t), lerp(dStart[2], dEnd[2], t)]);
            p = sk.ptDir(d, Math.max(0.0035, 0.006 + rootLift * Math.sin(Math.pow(t, 0.55) * PI * 0.85) + ridgeAmp * smoothstep(0.08, 0.45, t) * rWave));
          } else {
            const t = (fv - 0.42) / 0.58, y = pMid[1] - drop * Math.pow(t, 1.03), az = azEnd + s * (1 - backK) * 0.14 * t, sx = Math.sin(az), cz = Math.cos(az);
            const wv = Math.sin(t * PI * 2.0 + u * 5.2 + s) * waveAmp * Math.pow(t, 0.75);
            const pushBack = (y < sk.cy - 0.10 ? (sk.cy - 0.10 - y) * (0.26 * backK + 0.06 * (1 - backK)) : 0) + 0.028 * t;
            const outR = (0.009 + 0.006 * backK) * Math.sin(t * PI * 0.82) + 0.012 * smoothstep(0.30, 0.92, t) + ridgeAmp * rWave;
            p = [pMid[0] + sx * outR + cz * wv, y, pMid[2] + cz * outR - pushBack - sx * wv * 0.42];
            if (p[2] > sk.cz + 0.066 && Math.abs(p[0]) < 0.074 && p[1] > 1.64) p[0] += Math.sign(p[0] || sx || s) * 0.015;
          }
          if (iu === Math.floor(NU * 0.5) && iv === Math.floor(NV * 0.35)) midP = p;
          row.push(this.v(p, [(iu / NU) * 5.0, fv], (0.58 + 0.42 * smoothstep(0, 0.14, fv)) * (0.84 + 0.18 * rWave) * lerp(0.84, 1.04, fv), clamp((1.62 - p[1]) / 0.24, 0, 0.50)));
        }
        grid.push(row);
      }
      for (let iu = 0; iu < NU; iu++) for (let iv = 0; iv < NV; iv++) {
        const a = grid[iu][iv], b = grid[iu + 1][iv], c = grid[iu][iv + 1], d = grid[iu + 1][iv + 1];
        if (s > 0) this.i.push(a, c, b, b, c, d); else this.i.push(a, b, c, b, d, c);
      }
      if (midP) this.ensureOutward(iStart, (Math.floor(NU * 0.5) * NV + Math.floor(NV * 0.35)) * 2, norm3(sub3(midP, [sk.cx, sk.cy, sk.cz])));
    }
  }

  public finish(body: HairBodyInput, eq?: OutfitEquipment): BuiltPart | null {
    if (!this.p.length || !this.i.length) return null;
    const pos = new Float32Array(this.p), as = armorSpec(eq?.body?.t), pad = Math.max(0.012, as.shirtT + (eq?.cloak?.t ? 0.016 : 0.008));
    const BP = body.pos, BS = body.si, surf: number[] = [];
    for (let v = 0; v < body.n; v++) { const y = BP[v * 3 + 1], b = BS[v * 4]; if (y > 1.32 && y < 1.66 && (b === BI.chest || b === BI.spine || b === BI.lUA || b === BI.rUA)) surf.push(v); }
    for (let v = 0; v < pos.length / 3; v++) {
      const y = pos[v * 3 + 1]; if (y >= 1.635) continue;
      const x = pos[v * 3], z = pos[v * 3 + 2]; let best = -1, bd = 1e9;
      for (const bv of surf) { const dx = BP[bv * 3] - x, dy = BP[bv * 3 + 1] - y, dz = BP[bv * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = bv; } }
      if (best >= 0 && bd < (pad + 0.026) * (pad + 0.026)) {
        const rB = Math.hypot(BP[best * 3], BP[best * 3 + 2] + 0.01) || 1, rP = Math.hypot(x, z + 0.01);
        if (rP < rB + pad) { const s = (rB + pad) / Math.max(1e-4, rP); pos[v * 3] *= s; pos[v * 3 + 2] = -0.01 + (z + 0.01) * s; }
      }
    }
    const idx = new Uint16Array(this.i);
    return { n: pos.length / 3, pos, nrm: smoothNormals(pos, idx), uv: new Float32Array(this.u), ao: new Float32Array(this.ao), reg: new Float32Array(this.reg), det: new Float32Array(this.det), si: new Uint8Array(this.si), sw: new Uint8Array(this.sw), index: idx };
  }
}

export function buildProceduralHair(style: string, body: HairBodyInput, eq: OutfitEquipment): BuiltPart | null {
  if (!style || style === 'bald' || style === 'none') return null;
  const sk = buildSkullMap(body), sm = new StrandMesh(), eff = eq.head?.t === 'hood' ? 'hoodfringe' : style;
  if (eff === 'hoodfringe') {
    // Full low-profile skull-hugging scalp cap inside hood lining (ZERO bald forehead/temple gap!)
    const longish = style === 'long' || style === 'wild' || style === 'curly' || style === 'ponytail' || style === 'braid';
    sm.whorlShell(sk, {
      lift: (az, _el, fv) => (0.0055 + 0.0018 * Math.sin(fv * PI)) + Math.sin(az * 14) * 0.0008,
      line: (az) => hairlineEl(az, longish ? 'low' : 'normal') - (longish ? 0.03 : 0.0),
    });
    if (longish) {
      // Soft side-parted curtain locks sweeping across upper temples & framing cheeks cleanly inside the cowl
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const az0 = s * (0.08 + i * 0.14), az1 = s * (0.68 + i * 0.15), pts: number[][] = [], ws: number[] = [];
          for (let k = 0; k <= 6; k++) {
            const t = k / 6, az = lerp(az0, az1, Math.pow(t, 0.72));
            const el = lerp(0.56 - i * 0.03, -0.34 - i * 0.04, Math.pow(t, 1.08));
            const p = sk.ptDir(sk.dirOf(az, el), 0.0065 + 0.003 * Math.sin(t * PI));
            if (t > 0.55) { p[1] -= (t - 0.55) * 0.065; p[2] += (t - 0.55) * 0.008; }
            pts.push(p); ws.push(k === 6 ? 0.002 : (0.0155 - i * 0.001) * (1 - 0.45 * t * t));
          }
          sm.lock(pts, ws, sk.dirOf(az1, 0.08), 0.0045, 0.35, 0.62, 0.96);
        }
      }
    } else {
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
        const az = s * (0.58 + i * 0.24), pts: number[][] = [], ws: number[] = [];
        for (let k = 0; k <= 4; k++) { const t = k / 4; pts.push(sk.ptDir(sk.dirOf(az + s * 0.08 * t, lerp(0.46, -0.04, t)), 0.006)); ws.push(k === 4 ? 0.002 : 0.013 * (1 - 0.4 * t)); }
        sm.lock(pts, ws, sk.dirOf(az, 0.2), 0.0038, 0.3, 0.64, 0.94);
      }
    }
  } else if (eff === 'crop' || eff === 'short') {
    const sh = eff === 'short';
    sm.whorlShell(sk, {
      lift: (az, el, fv) => (sh ? 0.011 : 0.007) * (0.65 + 0.45 * Math.sin(fv * PI * 0.78)) + (el > 0.2 ? 0.003 : 0) + (Math.sin(az * 11) * 0.0022 + Math.cos(az * 19 + 1) * 0.0014) * fv,
      drop: (az, fv) => (sh ? 0.022 * smoothstep(1.5, PI, Math.abs(az)) * fv * fv : 0),
    });
    for (let i = -3; i <= 3; i++) {
      const az0 = i * 0.17, pts: number[][] = [], ws: number[] = [];
      for (let s = 0; s <= 4; s++) { const t = s / 4; pts.push(sk.ptDir(sk.dirOf(az0 + 0.12 * t, lerp(0.72, sh ? 0.31 : 0.38, t)), (sh ? 0.013 : 0.009) + 0.003 * Math.sin(t * PI))); ws.push(s === 4 ? 0.0025 : (sh ? 0.015 : 0.012) * (1 - 0.5 * t * t)); }
      sm.lock(pts, ws, sk.dirOf(az0, 0.45), 0.005, 0.35, 0.66, 1.0);
    }
  } else if (eff === 'tonsure') {
    sm.whorlShell(sk, { openTop: true, phiMin: 0.76, whorl: [0, 1, 0], line: (az) => hairlineEl(az, 'low'), lift: (az, _el, fv) => 0.010 * Math.sin(Math.min(1, fv * 1.15) * PI * 0.85) + 0.003 + Math.sin(az * 14) * 0.0018, drop: (az, fv) => 0.018 * smoothstep(1.3, PI, Math.abs(az)) * fv * fv });
  } else if (eff === 'ponytail' || eff === 'braid') {
    sm.whorlShell(sk, { lift: (az, _el, fv) => 0.0085 + 0.0025 * Math.sin(fv * PI) + Math.sin(az * 12) * 0.0015, line: (az) => hairlineEl(az) + 0.04 });
    const base = sk.ptDir([0, -0.05, -1], 0.012), bandP: number[][] = [];
    for (let k = 0; k <= 10; k++) { const a = (k / 10) * TAU; bandP.push([base[0] + Math.cos(a) * 0.022, base[1] + Math.sin(a) * 0.022, base[2] - 0.010]); }
    sm.lock(bandP, bandP.map(() => 0.009), [0, 0, -1], 0.005, 0.4, 0.7, 0.85, false);
    if (eff === 'ponytail') {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU, pts: number[][] = [], ws: number[] = [];
        for (let s = 0; s <= 7; s++) { const t = s / 7, spr = 0.014 + 0.022 * Math.sin(t * PI * 0.85); pts.push([base[0] + Math.cos(a) * spr, base[1] - 0.28 * Math.pow(t, 1.08), base[2] - 0.022 - 0.058 * Math.sin(t * PI * 0.65) - 0.025 * t + Math.sin(a) * spr * 0.6]); ws.push(s === 7 ? 0.002 : 0.017 * (0.85 + 0.35 * Math.sin(t * PI)) * (1 - 0.55 * t * t)); }
        sm.lock(pts, ws, [Math.cos(a) * 0.4, 0.1, -0.92], 0.008, 0.45, 0.62, 1.02, true);
      }
    } else {
      for (let st = 0; st < 3; st++) {
        const pts: number[][] = [], ws: number[] = [];
        for (let s = 0; s <= 12; s++) { const t = s / 12, ph = t * PI * 6.5 + (st * TAU) / 3, rad = 0.015 * (1 - 0.45 * t); pts.push([base[0] + Math.sin(ph) * rad, base[1] - 0.32 * t, base[2] - 0.026 - 0.042 * Math.sin(t * PI * 0.55) - 0.018 * t + Math.cos(ph) * rad * 0.55]); ws.push(s === 12 ? 0.002 : 0.014 * (1 - 0.45 * t)); }
        sm.lock(pts, ws, [0, 0.08, -1], 0.0085, 0.5, 0.58, 1.0, true);
      }
    }
  } else {
    const isW = eff === 'wild', isC = eff === 'curly';
    sm.partedShell(sk, (u) => (isC ? lerp(0.08, 0.16, u) : isW ? lerp(0.14, 0.28, u) : lerp(0.16, 0.30, u)), isC ? 0.020 : isW ? 0.018 : 0.011, isC ? 0.010 : 0.0075, isC ? 0.020 : isW ? 0.017 : 0.013, isW ? 0.56 : 0.64);
    for (const s of [-1, 1]) for (let i = 0; i < (isC ? 4 : 3); i++) {
      const az0 = s * (0.52 + i * 0.32), p0 = sk.ptDir(sk.dirOf(az0, 0.14), 0.014), len = isC ? 0.14 : 0.24 - i * 0.02, pts: number[][] = [], ws: number[] = [];
      for (let k = 0; k <= 6; k++) { const t = k / 6, wv = Math.sin(t * PI * (isC ? 3.0 : 1.6) + i * 1.3) * (isC ? 0.014 : 0.008) * t; pts.push([p0[0] + s * 0.016 * t + wv, p0[1] - len * t, p0[2] - 0.036 * t * t]); ws.push(k === 6 ? 0.002 : 0.016 * (1 - 0.55 * t * t)); }
      sm.lock(pts, ws, [s * 0.7, 0.1, 0.5], 0.008, 0.45, 0.64, 1.02, true);
    }
  }
  return sm.finish(body, eq);
}

function addJawBed(sm: StrandMesh, fs: FaceMap, azMax: number, thick: number, dropChin: number): void {
  const NA = 20, NR = 6, rows: number[][] = [];
  for (let j = 0; j < NR; j++) {
    const fv = j / (NR - 1), row: number[] = [];
    for (let i = 0; i <= NA; i++) {
      const u = i / NA, az = -azMax + u * azMax * 2, a = Math.abs(az), yTop = fs.cheekTopY(a), yBot = fs.jawBotY(a) - dropChin * (1 - 0.55 * smoothstep(0.25, azMax, a));
      let p: number[];
      if (fv <= 0.78) {
        const t = fv / 0.78, y = lerp(yTop, yBot, t), off = -0.0025 * (1 - smoothstep(0, 0.28, t)) + thick * Math.sin(t * PI * 0.75) * (0.45 + 0.55 * smoothstep(0, 0.14, u) * smoothstep(1, 0.86, u));
        p = fs.pt(az, Math.max(1.618, y), off); if (y < 1.618) p[1] = y;
      } else {
        const v = (fv - 0.78) / 0.22, base = fs.pt(az, Math.max(1.618, yBot), thick * 0.36);
        p = [base[0] * (1 - 0.26 * v), yBot + 0.006 * v, base[2] - 0.030 * (1 - 0.45 * smoothstep(0.35, azMax, a)) * v];
      }
      row.push(sm.v(p, [u * 4.8, fv], 0.52 + 0.28 * Math.sin(fv * PI * 0.78) - 0.14 * smoothstep(0.75, 1, fv)));
    }
    rows.push(row);
  }
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NA; i++) { const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1]; sm.i.push(a, c, b, b, c, d); }
}

function addMoustache(sm: StrandMesh, fs: FaceMap, sweep: number, drop: number, thick: number, curl = 0, full = false): void {
  for (const sgn of [-1, 1]) for (let i = 0; i < 5; i++) {
    const f = i / 4, az0 = sgn * (0.015 + f * 0.18), az1 = sgn * (sweep * (0.64 + 0.36 * f));
    const y0 = 1.6965 - f * 0.0035, y1 = y0 - drop * (0.45 + 0.55 * f) + (full ? -0.005 * (1 - f * 0.4) : 0), pts: number[][] = [], ws: number[] = [];
    for (let s = 0; s <= 5; s++) {
      const t = s / 5, az = lerp(az0, az1, Math.pow(t, 0.92)), tipUp = curl > 0 ? curl * Math.pow(Math.max(0, (t - 0.52) / 0.48), 2.0) * (0.55 + 0.45 * f) : 0;
      const p = fs.pt(az, lerp(y0, y1, Math.pow(t, 1.15)) + Math.sin(t * PI) * 0.0032 * (1 - f * 0.5) + tipUp, 0.001 + thick * (0.45 + 0.72 * Math.sin(t * PI * 0.78)) * (1 - 0.22 * f));
      if (curl > 0 && t > 0.55) p[0] += sgn * curl * 0.6 * Math.pow((t - 0.55) / 0.45, 1.6);
      pts.push(p); ws.push(s === 5 ? 0.001 : (full ? 0.0080 : 0.0062) * (1 - 0.22 * f) * (0.75 + 0.35 * Math.sin(t * PI)) * (1 - 0.45 * t * t));
    }
    sm.lock(pts, ws, [Math.sin(az1 * 0.65), 0.14, Math.cos(az1 * 0.65)], full ? 0.0056 : 0.0044, 0.55, 0.64, 0.98);
  }
}

export function buildProceduralBeard(style: string, body: HairBodyInput): BuiltPart | null {
  if (!style || style === 'none') return null;
  const fs = buildFaceMap(body), sm = new StrandMesh();
  if (style === 'moustache') addMoustache(sm, fs, 0.46, 0.015, 0.0076, 0.010, false);
  else if (style === 'goatee') {
    addMoustache(sm, fs, 0.38, 0.018, 0.0068, 0, false); addJawBed(sm, fs, 0.42, 0.009, 0.024);
    for (let i = -3; i <= 3; i++) {
      const az = i * 0.11, pts: number[][] = [], ws: number[] = [];
      for (let s = 0; s <= 4; s++) { const t = s / 4, y = lerp(1.664, 1.608 + Math.abs(i) * 0.005, t), p = fs.pt(az * (1 - 0.22 * t), Math.max(1.618, y), 0.004 + 0.008 * Math.sin(t * PI * 0.85)); p[1] = y; pts.push(p); ws.push(s === 4 ? 0.0015 : 0.0095 * (1 - 0.45 * t * t)); }
      sm.lock(pts, ws, [Math.sin(az), -0.08, Math.cos(az)], 0.0055, 0.5, 0.60, 0.98);
    }
  } else {
    const isF = style === 'full', cCount = isF ? 7 : 5, chN = isF ? 9 : 7;
    addJawBed(sm, fs, 1.42, isF ? 0.013 : 0.0075, isF ? 0.042 : 0.014);
    addMoustache(sm, fs, isF ? 0.44 : 0.37, isF ? 0.021 : 0.015, isF ? 0.0088 : 0.0068, 0, isF);
    for (const sgn of [-1, 1]) for (let i = 0; i < cCount; i++) {
      const f = i / (cCount - 1), a0 = lerp(0.36, 1.42, f), a1 = Math.max(0.26, a0 - 0.16), yTop = fs.cheekTopY(a0), yEnd = fs.jawBotY(a1) - (isF ? 0.052 : 0.016) * (1 - 0.45 * f), pts: number[][] = [], ws: number[] = [];
      for (let s = 0; s <= 4; s++) { const t = s / 4, y = lerp(yTop, yEnd, t), p = fs.pt(sgn * lerp(a0, a1, t), Math.max(1.618, y), (isF ? 0.014 : 0.008) * Math.sin(t * PI * 0.8) + 0.002); p[1] = y; pts.push(p); ws.push(s === 4 ? 0.0018 : (isF ? 0.012 : 0.0095) * (1 - 0.45 * t * t)); }
      sm.lock(pts, ws, [sgn * Math.sin(a0), -0.1, Math.cos(a0)], isF ? 0.0065 : 0.0046, 0.48, 0.58, 0.98);
    }
    for (let i = 0; i < chN; i++) {
      const f = (i / (chN - 1)) * 2 - 1, az0 = f * 0.42, drop = (isF ? 0.088 : 0.024) * (1 - 0.28 * f * f) + (h1(i * 9 + 2) - 0.5) * 0.008, pts: number[][] = [], ws: number[] = [];
      for (let s = 0; s <= 5; s++) { const t = s / 5, y = lerp(1.664, 1.635 - drop, t), p = fs.pt(az0 * (1 - 0.26 * t), Math.max(1.618, y), (isF ? 0.016 : 0.008) * (0.4 + 0.7 * Math.sin(t * PI * 0.78))); p[1] = y; p[2] += isF ? 0.010 * Math.sin(t * PI * 0.7) : 0; pts.push(p); ws.push(s === 5 ? 0.0018 : (isF ? 0.0135 : 0.0098) * (1 - 0.5 * t * t)); }
      sm.lock(pts, ws, [Math.sin(az0), -0.12, Math.cos(az0)], isF ? 0.0072 : 0.0048, 0.5, 0.58, 1.0);
    }
  }
  return sm.finish(body);
}
