import { Earcut } from 'three/src/extras/Earcut.js';
import type { FlatPoints } from '../../contracts/geo';
import { signedArea } from '../../contracts/geo';

/** Plain 2D geometry in the (x, z) plane. */

export interface Triangulation {
  /** All rings one after another. */
  readonly points: number[];
  /** Counter-clockwise seen from above. */
  readonly triangles: number[];
}

export function triangulate(rings: readonly FlatPoints[]): Triangulation {
  const points: number[] = [];
  const holes: number[] = [];
  for (const ring of rings) {
    if (points.length > 0) holes.push(points.length / 2);
    for (const v of ring) points.push(v);
  }
  const triangles = Earcut.triangulate(points, holes);
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i]! * 2, triangles[i + 1]! * 2, triangles[i + 2]! * 2];
    const cross =
      (points[b]! - points[a]!) * (points[c + 1]! - points[a + 1]!) -
      (points[c]! - points[a]!) * (points[b + 1]! - points[a + 1]!);
    // Positive in (x, z) is clockwise from above.
    if (cross > 0) [triangles[i + 1], triangles[i + 2]] = [triangles[i + 2]!, triangles[i + 1]!];
  }
  return { points, triangles };
}

export function centroid(ring: FlatPoints): { x: number; z: number } {
  // Relative to the first point, so that large coordinates do not eat the precision.
  const ox = ring[0]!, oz = ring[1]!;
  let area = 0, x = 0, z = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const ax = ring[i]! - ox, az = ring[i + 1]! - oz, bx = ring[j]! - ox, bz = ring[j + 1]! - oz;
    const cross = ax * bz - bx * az;
    area += cross;
    x += (ax + bx) * cross;
    z += (az + bz) * cross;
  }
  if (Math.abs(area) < 1e-6) return { x: ox, z: oz };
  return { x: ox + x / (3 * area), z: oz + z / (3 * area) };
}

export function distanceToSegment(
  x: number, z: number, ax: number, az: number, bx: number, bz: number,
): { distance: number; t: number } {
  const dx = bx - ax, dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / lengthSq));
  return { distance: Math.hypot(x - ax - dx * t, z - az - dz * t), t };
}

/** Whether a point lies inside a ring. */
export function isInside(ring: FlatPoints, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const az = ring[i + 1]!, bz = ring[j + 1]!;
    if (az > z !== bz > z && x < ring[i]! + ((z - az) / (bz - az)) * (ring[j]! - ring[i]!)) inside = !inside;
  }
  return inside;
}

export function isConvex(ring: FlatPoints): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, k = (i + 4) % n;
    const cross =
      (ring[j]! - ring[i]!) * (ring[k + 1]! - ring[j + 1]!) - (ring[j + 1]! - ring[i + 1]!) * (ring[k]! - ring[j]!);
    if (cross > 1e-6) return false;
  }
  return true;
}

/**
 * Drops corners that lie within `tolerance` of the line between their neighbours. Returns the ring
 * unchanged when nothing usable would be left.
 */
export function simplifyRing(ring: FlatPoints, tolerance: number): FlatPoints {
  const out = [...ring];
  for (;;) {
    if (out.length <= 6) break;
    let best = -1, bestDistance = tolerance;
    for (let i = 0; i < out.length; i += 2) {
      const p = (i - 2 + out.length) % out.length, n = (i + 2) % out.length;
      const { distance } = distanceToSegment(out[i]!, out[i + 1]!, out[p]!, out[p + 1]!, out[n]!, out[n + 1]!);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = i;
      }
    }
    if (best < 0) break;
    out.splice(best, 2);
  }
  const before = signedArea(ring), after = signedArea(out);
  return Math.abs(after - before) > Math.abs(before) * 0.25 ? ring : out;
}

/** Calls `visit(column, row)` for each unit square of a `size` grid whose centre is inside the rings. */
export function rasterize(rings: readonly FlatPoints[], size: number, visit: (x: number, z: number) => void): void {
  let minZ = Infinity, maxZ = -Infinity;
  const outer = rings[0]!;
  for (let i = 1; i < outer.length; i += 2) {
    minZ = Math.min(minZ, outer[i]!);
    maxZ = Math.max(maxZ, outer[i]!);
  }
  const crossings: number[] = [];
  for (let row = Math.max(0, Math.floor(minZ)); row < Math.min(size, Math.ceil(maxZ)); row++) {
    const z = row + 0.5;
    crossings.length = 0;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const az = ring[i + 1]!, bz = ring[j + 1]!;
        if (az <= z === bz <= z) continue;
        crossings.push(ring[i]! + ((z - az) / (bz - az)) * (ring[j]! - ring[i]!));
      }
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(0, Math.ceil(crossings[i]! - 0.5));
      const to = Math.min(size - 1, Math.ceil(crossings[i + 1]! - 0.5) - 1);
      for (let x = from; x <= to; x++) visit(x, row);
    }
  }
}

/** Deterministic number in [0, 1) from integers. */
export function hash01(a: number, b: number, c = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}
