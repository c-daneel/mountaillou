import type { GroundHazard, WorldZoneData } from '../core/types';
import { getZonePhysics, HERO_NAV_RADIUS, HERO_RADIUS } from '../world/WorldPhysics';

export interface GridPoint {
  x: number;
  z: number;
}

export function getZoneHeight(zone: WorldZoneData, x: number, z: number): number {
  return getZonePhysics(zone).groundH(x, z);
}

export function getZoneTileType(zone: WorldZoneData, x: number, z: number): number {
  const gx = Math.max(0, Math.min(zone.width - 1, Math.round(x)));
  const gz = Math.max(0, Math.min(zone.depth - 1, Math.round(z)));
  return zone.tileType[gz * zone.width + gx] ?? 0;
}

export function isTileWalkable(zone: WorldZoneData, gx: number, gz: number): boolean {
  return getZonePhysics(zone).isPointWalkable(gx, gz, HERO_NAV_RADIUS);
}

export function findNearestWalkable(zone: WorldZoneData, x: number, z: number, maxRadius = 4): GridPoint {
  const pt = getZonePhysics(zone).findNearestWalkablePoint(x, z, maxRadius);
  return { x: pt.x, z: pt.z };
}

export function clampDestinationOutsideObstacles(
  zone: WorldZoneData,
  targetX: number,
  targetZ: number,
  fromX: number,
  fromZ: number
): GridPoint {
  return getZonePhysics(zone).clampDestinationOutsideObstacles(targetX, targetZ, fromX, fromZ);
}

export function moveCircle(
  zone: WorldZoneData,
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  radius = HERO_RADIUS
): GridPoint {
  return getZonePhysics(zone).moveCircle(prevX, prevZ, nextX, nextZ, radius);
}

export function findPathAStar(
  zone: WorldZoneData,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  maxSteps = 4500,
  blockedKeys?: Set<string>
): GridPoint[] {
  return getZonePhysics(zone).findWorldPath(startX, startZ, goalX, goalZ, maxSteps, blockedKeys);
}

export function checkLineOfSight(
  zone: WorldZoneData,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  hazards?: GroundHazard[]
): 'clear' | 'hindered' | 'blocked' {
  return getZonePhysics(zone).checkLineOfSight(x0, z0, x1, z1, hazards);
}
