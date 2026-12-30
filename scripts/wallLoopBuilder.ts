import type { WorldInstance } from '../src/core/types';
import { clamp, lerp } from '../src/world/worldMath';

export interface WallGateSpec {
  edge: number;
  t?: number;
  asset: string;
  clearHalfW: number;
  scale?: number;
  label?: string;
  roadTile?: number;
  flip?: boolean;
}

export interface WallLoopOpts {
  points: Array<[number, number]>;
  closed?: boolean;
  wallAsset: string;
  wallHalfSpan: number;
  cornerAsset?: string;
  cornerScale?: number;
  region: string;
  padY?: number;
  scaleMin?: number;
  scaleMax?: number;
  overlap?: number;
  occRadius?: number;
  gates?: WallGateSpec[];
  flipFacing?: boolean;
  skipCornersAt?: Set<number>;
}

export interface WallBuilderHost {
  place: (asset: string, x: number, z: number, yaw: number, scale: number, region: string, label?: string, opts?: { yOverride?: number; padY?: number; occRadius?: number; skipOcc?: boolean }) => WorldInstance;
  paintRoad: (x: number, z: number, rad: number, tt: number) => void;
  addClearBox: (x: number, z: number, yaw: number, hx: number, hz: number, tag: string) => void;
  markWallSegment?: (ax: number, az: number, bx: number, bz: number, pad: number) => void;
  markInteriorPoly?: (pts: Array<[number, number]>) => void;
  clearGateCorridor?: (gx: number, gz: number, nx: number, nz: number, halfW: number) => void;
}

export function makeRingPoints(cx: number, cz: number, rx: number, rz: number, n: number, phase = 0): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]);
  }
  return pts;
}

export function placeClosedWallLoop(host: WallBuilderHost, opts: WallLoopOpts): void {
  const { points, wallAsset, wallHalfSpan, cornerAsset, region, padY } = opts;
  const closed = opts.closed !== false, overlap = opts.overlap ?? 0.36;
  const sMin = opts.scaleMin ?? 0.68, sMax = opts.scaleMax ?? 1.24, cScale = opts.cornerScale ?? 1.0;
  const nEdges = closed ? points.length : points.length - 1;
  const gateMap = new Map<number, WallGateSpec[]>();
  for (const g of opts.gates ?? []) {
    const list = gateMap.get(g.edge) ?? [];
    list.push(g);
    gateMap.set(g.edge, list);
  }

  const placeSpan = (ax: number, az: number, bx: number, bz: number, yaw: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.45) return;
    const nomSpan = wallHalfSpan * 2 - overlap;
    const count = Math.max(1, Math.ceil(len / Math.max(1.2, nomSpan)));
    const segLen = len / count;
    const sc = clamp((segLen + overlap) / (wallHalfSpan * 2), sMin, sMax);
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count, mx = lerp(ax, bx, t), mz = lerp(az, bz, t);
      host.place(wallAsset, mx, mz, yaw, sc, region, undefined, {
        ...(padY !== undefined ? { padY } : {}),
        occRadius: opts.occRadius ?? Math.max(0.75, segLen * 0.34),
      });
    }
    host.markWallSegment?.(ax, az, bx, bz, 1.85);
  };
  if (closed && points.length >= 3) host.markInteriorPoly?.(points);
  const gateCorridors: Array<[number, number, number, number, number]> = [];

  for (let ei = 0; ei < nEdges; ei++) {
    const a = points[ei], b = points[(ei + 1) % points.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], edgeLen = Math.hypot(dx, dz);
    if (edgeLen < 0.3) continue;
    const ux = dx / edgeLen, uz = dz / edgeLen;
    // Wall local +X runs along edge (ux, uz); Three.js rotation.y maps local (1,0) -> (cosY, -sinY)
    const yaw = Math.atan2(-uz, ux) + (opts.flipFacing ? Math.PI : 0);
    const eGates = (gateMap.get(ei) ?? []).sort((u, v) => (u.t ?? 0.5) - (v.t ?? 0.5));
    let cursor = 0;
    for (const g of eGates) {
      const gScale = g.scale ?? 1.0, gCenter = clamp(g.t ?? 0.5, 0.14, 0.86) * edgeLen;
      const gHalf = g.clearHalfW * gScale;
      const gStart = Math.max(cursor, gCenter - gHalf), gEnd = Math.min(edgeLen, gCenter + gHalf);
      if (gStart - cursor > 0.35) placeSpan(a[0] + ux * cursor, a[1] + uz * cursor, a[0] + ux * (gStart + 0.22), a[1] + uz * (gStart + 0.22), yaw);
      const gx = a[0] + ux * gCenter, gz = a[1] + uz * gCenter, gYaw = yaw + (g.flip ? Math.PI : 0);
      host.place(g.asset, gx, gz, gYaw, gScale, region, g.label, { ...(padY !== undefined ? { padY } : {}), skipOcc: true });
      host.addClearBox(gx, gz, gYaw, 1.35, 3.2, 'wall_gate');
      const nx = -uz, nz = ux, rTile = g.roadTile ?? 5;
      for (let s = -4; s <= 4; s++) host.paintRoad(gx + nx * s * 0.85, gz + nz * s * 0.85, 1.45, rTile);
      gateCorridors.push([gx, gz, nx, nz, Math.max(1.5, gHalf * 0.82)]);
      cursor = Math.max(cursor, gEnd - 0.22);
    }
    if (edgeLen - cursor > 0.35) placeSpan(a[0] + ux * cursor, a[1] + uz * cursor, b[0], b[1], yaw);
  }
  for (const [gx, gz, nx, nz, hw] of gateCorridors) host.clearGateCorridor?.(gx, gz, nx, nz, hw);

  if (cornerAsset) {
    const nVerts = points.length;
    for (let i = 0; i < nVerts; i++) {
      if (opts.skipCornersAt?.has(i)) continue;
      const prev = points[(i - 1 + nVerts) % nVerts], cur = points[i], next = points[(i + 1) % nVerts];
      const yaw = Math.atan2(-(next[1] - prev[1]), next[0] - prev[0]);
      host.place(cornerAsset, cur[0], cur[1], yaw, cScale, region, undefined, {
        ...(padY !== undefined ? { padY } : {}),
        occRadius: 0.72 * cScale,
      });
    }
  }
}

export function placeCliffBand(host: WallBuilderHost, points: Array<[number, number]>, region: string, scale = 1.25, spacing = 4.1, flip = false, asset = 'kit_limestone_cliff_face', yOverride?: number): void {
  let seg = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.8) continue;
    const n = Math.max(1, Math.round(len / spacing)), yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) + (flip ? Math.PI : 0);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const useAsset = asset === 'tall_alt' ? (seg % 2 === 0 ? 'kit_cliff_wall_tall_a' : 'kit_cliff_wall_tall_b') : asset;
      host.place(useAsset, lerp(a[0], b[0], t), lerp(a[1], b[1], t), yaw, scale, region, undefined, {
        ...(yOverride !== undefined ? { yOverride } : {}),
        occRadius: useAsset.includes('tall') ? 2.1 : 1.85,
      });
      seg++;
    }
  }
}
