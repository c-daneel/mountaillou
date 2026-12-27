import * as THREE from 'three';
import { BI, CAPE } from './rigDefs';

const { NC, NR } = CAPE;
const NP = NC * NR;
const MID = (NC - 1) >> 1;
const H = 1 / 60;
const MAXSUB = 4;
const ITER = 5;
const GRAV = -13.2;
const DRAG = 1.45;
const DAMP = 0.955;
const AERO = 1.45;
const GUST = 0.34;
const COS_MAX = Math.cos((64 * Math.PI) / 180);
const SIN_MAX = Math.sin((64 * Math.PI) / 180);
const TW = Math.tan((24 * Math.PI) / 180);

const idx = (j: number, i: number) => j * NC + i;

const _nrm = new Float32Array(NP * 3);
const _m2 = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();

function buildFrame(pos: Float32Array, j: number, i: number, out: THREE.Matrix4): THREE.Matrix4 {
  const k = (jj: number, ii: number) =>
    idx(Math.max(0, Math.min(NR - 1, jj)), Math.max(0, Math.min(NC - 1, ii))) * 3;
  const a = k(j, i - 1);
  const b = k(j, i + 1);
  const c = k(j - 1, i);
  const d = k(j + 1, i);
  const p = k(j, i);
  _x.set(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
  _y.set(pos[c] - pos[d], pos[c + 1] - pos[d + 1], pos[c + 2] - pos[d + 2]);
  if (_x.lengthSq() < 1e-10) _x.set(1, 0, 0);
  if (_y.lengthSq() < 1e-10) _y.set(0, 1, 0);
  _x.normalize();
  _z.crossVectors(_x, _y);
  if (_z.lengthSq() < 1e-10) _z.set(0, 0, 1);
  _z.normalize();
  _y.crossVectors(_z, _x);
  return out.makeBasis(_x, _y, _z).setPosition(pos[p], pos[p + 1], pos[p + 2]);
}

function buildConstraints(rest: Float32Array): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  const L = (a: number, b: number) =>
    Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const add = (a: number, b: number, w: number) => {
    if (a < NC && b < NC) return;
    out.push([a, b, L(a, b), w]);
  };
  for (let j = 0; j < NR; j++) {
    for (let i = 0; i < NC; i++) {
      const a = idx(j, i);
      if (i < NC - 1) add(a, idx(j, i + 1), 1.0);
      if (j < NR - 1) add(a, idx(j + 1, i), 1.0);
      if (j < NR - 1 && i < NC - 1) {
        add(a, idx(j + 1, i + 1), 0.6);
        add(idx(j, i + 1), idx(j + 1, i), 0.6);
      }
      if (j < NR - 2) add(a, idx(j + 2, i), 0.5);
      if (i < NC - 2) add(a, idx(j, i + 2), 0.5);
    }
  }
  return out;
}

interface SphSpec {
  b: number;
  o: THREE.Vector3;
  r: number;
}

interface CapSpec {
  a: { b: number; o: THREE.Vector3 };
  e: { b: number; o: THREE.Vector3 };
  r: number;
  k: number;
}

export interface CapeRigTarget {
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
  capeBase: number;
  rest: Record<string, [number, number, number]>;
  bodyPos: Float32Array;
  bodySi: Uint8Array;
  scale: number;
}

/**
 * 60Hz Fixed-Timestep Verlet Cloth Cape Simulation (`5x8` = 40 skinning bones).
 * Enforces torso-sphere, thigh/shin/arm capsule, below-hips rearward plane, and groundH floor colliders
 * so capes billow naturally while running and NEVER clip through coats, legs, or boots!
 */
export class CapeSim {
  private readonly rest: Float32Array;
  private readonly cons: Array<[number, number, number, number]>;
  private readonly sphSpecs: SphSpec[] = [];
  private readonly capSpecs: CapSpec[] = [];

  private readonly x = new Float32Array(NP * 3);
  private readonly xo = new Float32Array(NP * 3);
  private readonly interp = new Float32Array(NP * 3);
  private readonly loc = new Float32Array(NP * 3);
  private readonly anc = new Float32Array(NC * 3);
  private readonly now = new Float32Array(NC * 3);

  private readonly sphWorld: number[][] = [];
  private readonly capWorld: number[][] = [];
  private readonly hipsI = new THREE.Matrix4();
  private readonly down = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly backH = new THREE.Vector3();
  private readonly sideH = new THREE.Vector3();

  private initDone = false;
  private acc = 0;
  private seed = Math.random() * 60;

  constructor(rig: CapeRigTarget, rest: Float32Array) {
    this.rest = rest;
    this.cons = buildConstraints(rest);
    this.buildColliders(rig, rest);

    // Initialize bone bind matrices from rest grid
    const sk = rig.mesh.skeleton;
    for (let k = 0; k < NP; k++) {
      const M = buildFrame(rest, Math.floor(k / NC), k % NC, new THREE.Matrix4());
      sk.boneInverses[rig.capeBase + k].copy(M).invert();
      const bn = rig.bones[rig.capeBase + k];
      bn.matrix.copy(M);
      bn.matrixWorldNeedsUpdate = true;
    }
  }

  private buildColliders(rig: CapeRigTarget, rest: Float32Array): void {
    const P = rig.bodyPos, S = rig.bodySi, n = P.length / 3, R = rig.rest;
    const zc = (y: number) => {
      for (let j = 0; j < NR - 1; j++) {
        const a = idx(j, MID) * 3, b = idx(j + 1, MID) * 3;
        if (y <= rest[a + 1] && y >= rest[b + 1]) {
          const t = (rest[a + 1] - y) / (rest[a + 1] - rest[b + 1] || 1);
          return rest[a + 2] + (rest[b + 2] - rest[a + 2]) * t;
        }
      }
      return y > rest[idx(0, MID) * 3 + 1] ? rest[idx(0, MID) * 3 + 2] : rest[idx(NR - 1, MID) * 3 + 2];
    };

    const TB = new Set<number>([BI.hips, BI.spine, BI.chest, BI.lTh, BI.rTh]);
    const names = ['hips', 'spine', 'chest'] as const;
    const yHips = R.hips[1], ySpine = R.spine[1], yChest = R.chest[1], ySh = R.lUA[1];
    const yLo = yHips - 0.04, yHi = Math.max(yLo + 0.1, ySh + 0.025);
    const ySplit1 = (yHips + ySpine) * 0.5, ySplit2 = (ySpine + yChest) * 0.5;

    for (let k = 0; k <= 8; k++) {
      const y = yLo + ((yHi - yLo) * k) / 8;
      const bn = names[y < ySplit1 ? 0 : y < ySplit2 ? 1 : 2];
      for (const s of [-1, 1]) {
        let z0 = 9, z1 = -9;
        for (let v = 0; v < n; v++) {
          if (TB.has(S[v * 4]) && Math.abs(P[v * 3 + 1] - y) < 0.032 && Math.abs(P[v * 3] - s * 0.065) < 0.045) {
            z0 = Math.min(z0, P[v * 3 + 2]);
            z1 = Math.max(z1, P[v * 3 + 2]);
          }
        }
        if (z0 > z1) continue;
        const c = (z0 + z1) / 2;
        const r = Math.max((z1 - z0) / 2 + 0.022, c - zc(y) - 0.014);
        this.sphSpecs.push({ b: BI[bn], o: new THREE.Vector3(s * 0.065 - R[bn][0], y - R[bn][1], c - R[bn][2]), r });
      }
    }
    this.sphSpecs.push({ b: BI.head, o: new THREE.Vector3(0, 0.12, 0.03), r: 0.145 });

    const at = (b: string, x = 0, y = 0, z = 0) => ({ b: BI[b], o: new THREE.Vector3(x, y, z) });
    for (const s of ['l', 'r'] as const) {
      this.capSpecs.push({ a: at(s + 'Th'), e: at(s + 'Sh'), r: 0.125, k: BI.hips });
      this.capSpecs.push({ a: at(s + 'Sh'), e: at(s + 'Foot'), r: 0.095, k: BI.hips });
      this.capSpecs.push({ a: at(s + 'UA'), e: at(s + 'FA'), r: 0.075, k: BI.chest });
      this.capSpecs.push({ a: at(s + 'FA'), e: at(s + 'Hand'), r: 0.062, k: BI.chest });
    }
  }

  public reset(rig: CapeRigTarget): void {
    this.initDone = false;
    this.acc = 0;
    this.snapRigid(rig);
  }

  private snapRigid(rig: CapeRigTarget): void {
    const ch = rig.rest.chest;
    const M = rig.bones[BI.chest].matrixWorld;
    for (let k = 0; k < NP; k++) {
      _v.set(this.rest[k * 3] - ch[0], this.rest[k * 3 + 1] - ch[1], this.rest[k * 3 + 2] - ch[2]).applyMatrix4(M);
      this.x[k * 3] = _v.x; this.x[k * 3 + 1] = _v.y; this.x[k * 3 + 2] = _v.z;
      this.xo[k * 3] = _v.x; this.xo[k * 3 + 1] = _v.y; this.xo[k * 3 + 2] = _v.z;
    }
    this.toBones(rig, this.x);
  }

  private toBones(rig: CapeRigTarget, pos: Float32Array): void {
    _m2.copy(rig.mesh.matrixWorld).invert();
    for (let k = 0; k < NP; k++) {
      _v.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).applyMatrix4(_m2);
      this.loc[k * 3] = _v.x; this.loc[k * 3 + 1] = _v.y; this.loc[k * 3 + 2] = _v.z;
    }
    for (let k = 0; k < NP; k++) {
      const bn = rig.bones[rig.capeBase + k];
      buildFrame(this.loc, Math.floor(k / NC), k % NC, bn.matrix);
      bn.matrixWorldNeedsUpdate = true;
    }
  }

  private placeColliders(rig: CapeRigTarget): void {
    const B = rig.bones, s = rig.scale;
    this.sphWorld.length = 0;
    this.capWorld.length = 0;
    const bk = (b: number): [number, number, number] => {
      _x.set(0, 0, -1).transformDirection(B[b].matrixWorld);
      return [_x.x, _x.y, _x.z];
    };
    const BK: Record<number, [number, number, number]> = {
      [BI.hips]: bk(BI.hips),
      [BI.spine]: bk(BI.spine),
      [BI.chest]: bk(BI.chest),
    };
    for (const q of this.sphSpecs) {
      _v.copy(q.o).applyMatrix4(B[q.b].matrixWorld);
      const bdir = BK[q.b] || BK[BI.chest];
      this.sphWorld.push([_v.x, _v.y, _v.z, q.r * s, bdir[0], bdir[1], bdir[2]]);
    }
    for (const q of this.capSpecs) {
      _v.copy(q.a.o).applyMatrix4(B[q.a.b].matrixWorld);
      _w.copy(q.e.o).applyMatrix4(B[q.e.b].matrixWorld);
      const bdir = BK[q.k] || BK[BI.chest];
      this.capWorld.push([_v.x, _v.y, _v.z, _w.x, _w.y, _w.z, q.r * s, bdir[0], bdir[1], bdir[2]]);
    }
    const hipsW = B[BI.hips].matrixWorld;
    this.hipsI.copy(hipsW).invert();
    this.down.set(0, -1, 0).transformDirection(hipsW);
    this.back.set(0, 0, -1).transformDirection(B[BI.chest].matrixWorld);
    this.side.set(1, 0, 0).transformDirection(B[BI.chest].matrixWorld);
    this.backH.set(0, 0, -1).transformDirection(hipsW);
    this.sideH.set(1, 0, 0).transformDirection(hipsW);
  }

  private pushOut(rig: CapeRigTarget, k: number, groundY: number): void {
    const x = this.x;
    let px = x[k * 3], py = x[k * 3 + 1], pz = x[k * 3 + 2];

    for (let n = 0; n < this.sphWorld.length; n++) {
      const q = this.sphWorld[n];
      const dx = px - q[0], dy = py - q[1], dz = pz - q[2];
      const d2 = dx * dx + dy * dy + dz * dz, r2 = q[3] * q[3];
      if (d2 >= r2) continue;
      if (n === this.sphWorld.length - 1) {
        const f = q[3] / (Math.sqrt(d2) || 1e-6);
        px = q[0] + dx * f; py = q[1] + dy * f; pz = q[2] + dz * f;
        continue;
      }
      const bx = q[4], by = q[5], bz = q[6];
      const dp = dx * bx + dy * by + dz * bz;
      const dq = d2 - dp * dp;
      if (dq < r2) {
        const push = Math.sqrt(r2 - dq) - dp;
        px += bx * push; py += by * push; pz += bz * push;
      }
    }

    for (const q of this.capWorld) {
      const ex = q[3] - q[0], ey = q[4] - q[1], ez = q[5] - q[2];
      const L2 = ex * ex + ey * ey + ez * ez || 1e-9;
      const t = Math.max(0, Math.min(1, ((px - q[0]) * ex + (py - q[1]) * ey + (pz - q[2]) * ez) / L2));
      const cx = q[0] + ex * t, cy = q[1] + ey * t, cz = q[2] + ez * t;
      const dx = px - cx, dy = py - cy, dz = pz - cz;
      const d2 = dx * dx + dy * dy + dz * dz, r2 = q[6] * q[6];
      if (d2 >= r2) continue;
      const bx = q[7], by = q[8], bz = q[9];
      const dp = dx * bx + dy * by + dz * bz;
      const dq = d2 - dp * dp;
      if (dq < r2) {
        const push = Math.sqrt(r2 - dq) - dp;
        px += bx * push; py += by * push; pz += bz * push;
      }
    }

    // Strict rearward plane guard below hips: cape NEVER swings forward into coats, thighs, or boots!
    const hipsW = rig.bones[BI.hips].matrixWorld;
    _v.set(px, py, pz).applyMatrix4(this.hipsI);
    if (_v.y < 0.04) {
      const c = Math.abs((k % NC) - MID) / MID;
      const zmax = -0.085 + 0.055 * c;
      if (_v.z > zmax) {
        _v.z = zmax;
        _v.applyMatrix4(hipsW);
        px = _v.x; py = _v.y; pz = _v.z;
      }
    }

    if (py < groundY + 0.05) py = groundY + 0.05;
    x[k * 3] = px; x[k * 3 + 1] = py; x[k * 3 + 2] = pz;
  }

  private enforceConeAndTwist(): void {
    const x = this.x, D = this.down;
    for (let i = 0; i < NC; i++) {
      for (let j = 1; j < NR; j++) {
        const a = idx(j - 1, i) * 3, b = idx(j, i) * 3;
        const sx = x[b] - x[a], sy = x[b + 1] - x[a + 1], sz = x[b + 2] - x[a + 2];
        const L = Math.hypot(sx, sy, sz) || 1e-6;
        const c = (sx * D.x + sy * D.y + sz * D.z) / L;
        if (c >= COS_MAX) continue;
        let px = sx / L - D.x * c, py = sy / L - D.y * c, pz = sz / L - D.z * c;
        const pl = Math.hypot(px, py, pz) || 1;
        px /= pl; py /= pl; pz /= pl;
        x[b] = x[a] + (D.x * COS_MAX + px * SIN_MAX) * L;
        x[b + 1] = x[a + 1] + (D.y * COS_MAX + py * SIN_MAX) * L;
        x[b + 2] = x[a + 2] + (D.z * COS_MAX + pz * SIN_MAX) * L;
      }
    }
    for (let j = 1; j < NR; j++) {
      const lo = j >= NR >> 1;
      const X = lo ? this.sideH : this.side;
      const Z = lo ? this.backH : this.back;
      const a = idx(j, 0) * 3, b = idx(j, NC - 1) * 3;
      const ax = x[b] - x[a], ay = x[b + 1] - x[a + 1], az = x[b + 2] - x[a + 2];
      const u = ax * X.x + ay * X.y + az * X.z;
      const w = ax * Z.x + ay * Z.y + az * Z.z;
      if (u <= 0 || Math.abs(w) <= u * TW) continue;
      const dw = ((Math.abs(w) - u * TW) * Math.sign(w)) / 2;
      for (let i = 0; i < NC; i++) {
        const k = idx(j, i) * 3, f = (i / (NC - 1)) * 2 - 1;
        x[k] -= Z.x * dw * f; x[k + 1] -= Z.y * dw * f; x[k + 2] -= Z.z * dw * f;
      }
    }
  }

  public update(rig: CapeRigTarget, dt: number, timeSec: number, groundY: number): void {
    const ch = rig.rest.chest;
    const M = rig.bones[BI.chest].matrixWorld;
    for (let i = 0; i < NC; i++) {
      _v.set(this.rest[i * 3] - ch[0], this.rest[i * 3 + 1] - ch[1], this.rest[i * 3 + 2] - ch[2]).applyMatrix4(M);
      this.now[i * 3] = _v.x; this.now[i * 3 + 1] = _v.y; this.now[i * 3 + 2] = _v.z;
    }

    if (!this.initDone || dt > 0.25) {
      this.initDone = true;
      this.acc = 0;
      this.snapRigid(rig);
      return;
    }

    // Detect teleport / huge jump (> 2.2m in one frame) -> cleanly reset cape
    const midMove = Math.hypot(this.now[MID * 3] - this.x[MID * 3], this.now[MID * 3 + 2] - this.x[MID * 3 + 2]);
    if (midMove > 2.2) {
      this.snapRigid(rig);
      return;
    }

    for (let i = 0; i < NC * 3; i++) this.anc[i] = this.x[i];
    this.placeColliders(rig);

    this.acc = Math.min(this.acc + dt, H * MAXSUB);
    const steps = Math.floor(this.acc / H);
    if (steps === 0) {
      this.toBones(rig, this.x);
      return;
    }
    this.acc -= steps * H;

    // Gentle Pyrenean mountain breeze
    const wx = Math.sin(timeSec * 0.45 + 0.7) * 0.85;
    const wz = Math.cos(timeSec * 0.37) * 0.85;
    const s = rig.scale;

    for (let st = 1; st <= steps; st++) {
      const f = st / steps;
      const x = this.x, xo = this.xo;

      for (let j = 1; j < NR; j++) {
        for (let i = 0; i < NC; i++) {
          const a = idx(j, Math.max(0, i - 1)) * 3, b = idx(j, Math.min(NC - 1, i + 1)) * 3;
          const c = idx(j - 1, i) * 3, d = idx(Math.min(NR - 1, j + 1), i) * 3, o = idx(j, i) * 3;
          const ex = x[b] - x[a], ey = x[b + 1] - x[a + 1], ez = x[b + 2] - x[a + 2];
          const fx = x[c] - x[d], fy = x[c + 1] - x[d + 1], fz = x[c + 2] - x[d + 2];
          const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
          const nl = Math.hypot(nx, ny, nz) || 1;
          _nrm[o] = nx / nl; _nrm[o + 1] = ny / nl; _nrm[o + 2] = nz / nl;
        }
      }

      for (let i = 0; i < NC; i++) {
        for (let c = 0; c < 3; c++) {
          const k = i * 3 + c;
          xo[k] = x[k];
          x[k] = this.anc[k] + (this.now[k] - this.anc[k]) * f;
        }
      }

      const m3 = MID * 3;
      const bvx = x[m3] - xo[m3], bvy = x[m3 + 1] - xo[m3 + 1], bvz = x[m3 + 2] - xo[m3 + 2];
      const kd = 1 - DAMP, ka = H * H, kh = DRAG * H, aeroK = AERO * ka;

      for (let k = NC; k < NP; k++) {
        const a = k * 3, j = (k / NC) | 0, i = k % NC;
        const vx = x[a] - xo[a], vy = x[a + 1] - xo[a + 1], vz = x[a + 2] - xo[a + 2];
        xo[a] = x[a]; xo[a + 1] = x[a + 1]; xo[a + 2] = x[a + 2];

        const ph = timeSec * 4.8 - j * 0.72 + i * 0.42 + this.seed;
        const gw = 1 + GUST * (Math.sin(ph) * 0.65 + Math.sin(ph * 1.9 + 1.3) * 0.35);
        const cw = GUST * 0.5 * Math.sin(timeSec * 3.5 - j * 0.9 + i * 0.7 + this.seed);
        const lwx = wx * gw - wz * cw, lwz = wz * gw + wx * cw;

        const nx = _nrm[a], ny = _nrm[a + 1], nz = _nrm[a + 2];
        const rvx = vx / H - lwx, rvy = vy / H, rvz = vz / H - lwz;
        const vn = Math.max(-6, Math.min(6, rvx * nx + rvy * ny + rvz * nz));
        const ap = -aeroK * vn * (0.4 + 0.14 * Math.abs(vn));

        x[a] += vx - kd * (vx - bvx) - kh * (vx - lwx * H) + nx * ap;
        x[a + 1] += vy - kd * (vy - bvy) - kh * vy + GRAV * ka + ny * ap;
        x[a + 2] += vz - kd * (vz - bvz) - kh * (vz - lwz * H) + nz * ap;
      }

      for (let it = 0; it < ITER; it++) {
        for (const [a, b, L, w] of this.cons) {
          const A = a * 3, Bk = b * 3;
          const dx = x[Bk] - x[A], dy = x[Bk + 1] - x[A + 1], dz = x[Bk + 2] - x[A + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const ma = a < NC ? 0 : 1, mb = b < NC ? 0 : 1;
          const kCorr = (((d - L * s) / d) * w) / (ma + mb);
          x[A] += dx * kCorr * ma; x[A + 1] += dy * kCorr * ma; x[A + 2] += dz * kCorr * ma;
          x[Bk] -= dx * kCorr * mb; x[Bk + 1] -= dy * kCorr * mb; x[Bk + 2] -= dz * kCorr * mb;
        }
        if (it === ITER - 1) this.enforceConeAndTwist();
        for (let k = NC; k < NP; k++) this.pushOut(rig, k, groundY);
      }
    }

    const alpha = this.acc / H;
    for (let i = 0; i < NP * 3; i++) {
      this.interp[i] = this.xo[i] + (this.x[i] - this.xo[i]) * alpha;
    }
    this.toBones(rig, this.interp);
  }
}
