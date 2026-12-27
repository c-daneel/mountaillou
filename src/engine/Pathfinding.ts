import type { GroundHazard, WorldZoneData } from '../core/types';
import { getZonePhysics, HERO_RADIUS } from '../world/WorldPhysics';

export interface GridPoint { x: number; z: number; }

export const getZoneHeight = (zone: WorldZoneData, x: number, z: number): number => getZonePhysics(zone).groundH(x, z);

export function getZoneTileType(zone: WorldZoneData, x: number, z: number): number {
  const gx = Math.max(0, Math.min(zone.width - 1, Math.round(x)));
  const gz = Math.max(0, Math.min(zone.depth - 1, Math.round(z)));
  return zone.tileType[gz * zone.width + gx] ?? 0;
}

export const isTileWalkable = (zone: WorldZoneData, gx: number, gz: number): boolean =>
  getZonePhysics(zone).isTileWalkable(gx, gz);

export const canStepTile = (zone: WorldZoneData, x0: number, z0: number, dx: number, dz: number): boolean =>
  getZonePhysics(zone).canStepTile(x0, z0, dx, dz);

export function findNearestWalkable(zone: WorldZoneData, x: number, z: number, maxRadius = 6): GridPoint {
  const pt = getZonePhysics(zone).findNearestWalkablePoint(x, z, maxRadius);
  return { x: pt.x, z: pt.z };
}

export const clampDestinationOutsideObstacles = (zone: WorldZoneData, targetX: number, targetZ: number, fromX: number, fromZ: number): GridPoint =>
  getZonePhysics(zone).clampDestinationOutsideObstacles(targetX, targetZ, fromX, fromZ);

export const moveCircle = (zone: WorldZoneData, prevX: number, prevZ: number, nextX: number, nextZ: number, radius = HERO_RADIUS): GridPoint =>
  getZonePhysics(zone).moveCircle(prevX, prevZ, nextX, nextZ, radius);

export const findPathAStar = (zone: WorldZoneData, startX: number, startZ: number, goalX: number, goalZ: number, maxSteps = 12000, blockedKeys?: Set<string>): GridPoint[] =>
  getZonePhysics(zone).findWorldPath(startX, startZ, goalX, goalZ, maxSteps, blockedKeys);

export const checkLineOfSight = (zone: WorldZoneData, x0: number, z0: number, x1: number, z1: number, hazards?: GroundHazard[]): 'clear' | 'hindered' | 'blocked' =>
  getZonePhysics(zone).checkLineOfSight(x0, z0, x1, z1, hazards);
