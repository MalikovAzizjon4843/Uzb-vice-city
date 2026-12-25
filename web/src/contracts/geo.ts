import { BLOCK_SIZE, COORD_SCALE } from './units';

/**
 * World frame: origin at the city centre, +X east, +Y up, +Z south (north is -Z).
 * Right-handed, the same as three.js and Rapier.
 */

export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

export interface PlanePoint {
  readonly x: number;
  readonly z: number;
}

export interface BlockIndex {
  readonly bx: number;
  readonly bz: number;
}

const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014;
const DEG = Math.PI / 180;

export interface Projection {
  toWorld(p: LatLon): PlanePoint;
  toLatLon(p: PlanePoint): LatLon;
}

/** Local tangent projection around the city centre, using WGS84 radii of curvature. */
export function createProjection(center: LatLon): Projection {
  const sin = Math.sin(center.lat * DEG);
  const w = 1 - WGS84_E2 * sin * sin;
  const metersPerLat = ((WGS84_A * (1 - WGS84_E2)) / (w * Math.sqrt(w))) * DEG;
  const metersPerLon = (WGS84_A / Math.sqrt(w)) * Math.cos(center.lat * DEG) * DEG;
  return {
    toWorld: ({ lat, lon }) => ({
      x: (lon - center.lon) * metersPerLon,
      z: (center.lat - lat) * metersPerLat,
    }),
    toLatLon: ({ x, z }) => ({
      lat: center.lat - z / metersPerLat,
      lon: center.lon + x / metersPerLon,
    }),
  };
}

/** Block (bx, bz) covers [bx*512, (bx+1)*512) by [bz*512, (bz+1)*512). */
export function blockIndexAt(x: number, z: number): BlockIndex {
  return { bx: Math.floor(x / BLOCK_SIZE), bz: Math.floor(z / BLOCK_SIZE) };
}

/** Minimum corner of a block. Block-local coordinates are relative to it. */
export function blockOrigin({ bx, bz }: BlockIndex): PlanePoint {
  return { x: bx * BLOCK_SIZE, z: bz * BLOCK_SIZE };
}

/**
 * Snaps a WORLD coordinate to the storage grid. Snap before subtracting the block origin,
 * so that a point shared by two blocks decodes to the same place in both.
 */
export function snapToGrid(meters: number): number {
  return Math.round(meters * COORD_SCALE) / COORD_SCALE;
}

/**
 * Compass heading: 0 is north (-Z), growing clockwise, so east is PI/2.
 * An object that faces -Z at rest has `rotation.y = headingToYaw(heading)`.
 */
export function headingToYaw(heading: number): number {
  return -heading;
}

export function headingOf(dx: number, dz: number): number {
  const h = Math.atan2(dx, -dz);
  return h < 0 ? h + Math.PI * 2 : h;
}

/** Points are stored flat: [x0, z0, x1, z1, ...]. */
export type FlatPoints = readonly number[];

/** Shoelace area in the (x, z) plane. Negative means counter-clockwise seen from above. */
export function signedArea(ring: FlatPoints): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    sum += ring[i]! * ring[j + 1]! - ring[j]! * ring[i + 1]!;
  }
  return sum / 2;
}

/** Returns the ring turned to the orientation blocks require: outer CCW, holes CW, seen from above. */
export function orientRing(ring: FlatPoints, role: 'outer' | 'hole'): number[] {
  const isCcw = signedArea(ring) < 0;
  if (isCcw === (role === 'outer')) return [...ring];
  const out: number[] = [];
  for (let i = ring.length - 2; i >= 0; i -= 2) out.push(ring[i]!, ring[i + 1]!);
  return out;
}
