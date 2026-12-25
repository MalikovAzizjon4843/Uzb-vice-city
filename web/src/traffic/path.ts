/** Sideways acceleration that drivers accept in a bend, m/s². */
const COMFORT_G = 2.4;
const MIN_BEND_SPEED = 3;

export interface PathPoint {
  x: number;
  z: number;
  /** Unit direction of travel. */
  dx: number;
  dz: number;
}

export interface Slow {
  readonly s: number;
  /** Highest comfortable speed there, m/s. */
  readonly speed: number;
}

/** A line to follow, measured in metres from its start. */
export class Path {
  readonly points: readonly number[];
  readonly length: number;
  /** Bends that need less than town speed. */
  readonly slows: readonly Slow[];
  readonly #along: number[] = [0];
  readonly #tangents: number[] = [];

  constructor(points: readonly number[]) {
    this.points = points;
    const n = points.length / 2;
    const directions: number[] = [];
    for (let i = 0; i + 1 < n; i++) {
      const dx = points[i * 2 + 2]! - points[i * 2]!, dz = points[i * 2 + 3]! - points[i * 2 + 1]!;
      const length = Math.hypot(dx, dz);
      this.#along.push(this.#along[i]! + length);
      directions.push(dx / (length || 1), dz / (length || 1));
    }
    this.length = this.#along[n - 1]!;

    const slows: Slow[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 2, b = Math.min(n - 2, i) * 2;
      const x = directions[a]! + directions[b]!, z = directions[a + 1]! + directions[b + 1]!;
      const length = Math.hypot(x, z);
      this.#tangents.push(...(length > 1e-6 ? [x / length, z / length] : [directions[b]!, directions[b + 1]!]));
      if (i === 0 || i === n - 1) continue;
      const cross = directions[a]! * directions[b + 1]! - directions[a + 1]! * directions[b]!;
      const dot = directions[a]! * directions[b]! + directions[a + 1]! * directions[b + 1]!;
      const turn = Math.abs(Math.atan2(cross, dot));
      if (turn < 0.03) continue;
      // Long segments still turn within a few metres, short ones share one curve.
      const reach = Math.min(12, (this.#along[i + 1]! - this.#along[i - 1]!) / 2);
      slows.push({ s: this.#along[i]!, speed: Math.max(MIN_BEND_SPEED, Math.sqrt((COMFORT_G * reach) / turn)) });
    }
    this.slows = slows.filter((s) => s.speed < 25);
  }

  /** Position and smoothed direction. `s` outside the path continues straight. */
  at(s: number, out: PathPoint): PathPoint {
    const along = this.#along;
    let i = 0;
    while (i + 2 < along.length && along[i + 1]! < s) i++;
    const length = along[i + 1]! - along[i]!;
    const t = length > 0 ? (s - along[i]!) / length : 0;
    const p = this.points, d = this.#tangents, k = i * 2;
    if (t < 0 || t > 1) {
      const end = t < 0 ? k : k + 2;
      const rest = t < 0 ? s : s - this.length;
      out.dx = d[end]!;
      out.dz = d[end + 1]!;
      out.x = p[end]! + out.dx * rest;
      out.z = p[end + 1]! + out.dz * rest;
      return out;
    }
    out.x = p[k]! + (p[k + 2]! - p[k]!) * t;
    out.z = p[k + 1]! + (p[k + 3]! - p[k + 1]!) * t;
    const dx = d[k]! + (d[k + 2]! - d[k]!) * t, dz = d[k + 1]! + (d[k + 3]! - d[k + 1]!) * t;
    const size = Math.hypot(dx, dz) || 1;
    out.dx = dx / size;
    out.dz = dz / size;
    return out;
  }

  /** Closest place on the path. */
  project(x: number, z: number): { s: number; distance: number } {
    const p = this.points;
    let s = 0, distance = Infinity;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!;
      const lengthSq = dx * dx + dz * dz;
      const t = lengthSq > 0 ? Math.min(1, Math.max(0, ((x - p[i]!) * dx + (z - p[i + 1]!) * dz) / lengthSq)) : 0;
      const d = Math.hypot(x - p[i]! - dx * t, z - p[i + 1]! - dz * t);
      if (d >= distance) continue;
      distance = d;
      s = this.#along[i / 2]! + Math.sqrt(lengthSq) * t;
    }
    return { s, distance };
  }
}

export function lineLength(points: readonly number[]): number {
  let total = 0;
  for (let i = 2; i < points.length; i += 2) total += Math.hypot(points[i]! - points[i - 2]!, points[i + 1]! - points[i - 1]!);
  return total;
}

/** The part of a line between two distances from its start. */
export function cutLine(points: readonly number[], from: number, to: number): number[] {
  const out: number[] = [];
  let walked = 0;
  for (let i = 2; i < points.length; i += 2) {
    const ax = points[i - 2]!, az = points[i - 1]!, bx = points[i]!, bz = points[i + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    const start = walked, end = walked + length;
    walked = end;
    if (length === 0 || end < from || start > to) continue;
    const add = (d: number): void => {
      const x = ax + ((bx - ax) * (d - start)) / length, z = az + ((bz - az) * (d - start)) / length;
      if (out.length > 0 && Math.hypot(x - out.at(-2)!, z - out.at(-1)!) < 1e-4) return;
      out.push(x, z);
    };
    if (out.length === 0) add(Math.max(from, start));
    add(Math.min(to, end));
  }
  return out;
}

/** The line moved to the right of its direction, or to the left when `distance` is negative. */
export function offsetLine(points: readonly number[], distance: number): number[] {
  const n = points.length / 2;
  const normals: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const dx = points[i * 2 + 2]! - points[i * 2]!, dz = points[i * 2 + 3]! - points[i * 2 + 1]!;
    const length = Math.hypot(dx, dz) || 1;
    normals.push(-dz / length, dx / length);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1) * 2, b = Math.min(n - 2, i) * 2;
    const x = normals[a]! + normals[b]!, z = normals[a + 1]! + normals[b + 1]!;
    // The mitre grows without limit in a sharp bend, so it stops at 1.5 times the distance.
    const scale = distance * Math.min(2 / (x * x + z * z || 1), 1.5 / (Math.hypot(x, z) || 1));
    out.push(points[i * 2]! + x * scale, points[i * 2 + 1]! + z * scale);
  }
  return out;
}

export function reverseLine(points: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i]!, points[i + 1]!);
  return out;
}

export function distanceToLine(points: readonly number[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const dx = points[i + 2]! - points[i]!, dz = points[i + 3]! - points[i + 1]!;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 0 ? Math.min(1, Math.max(0, ((x - points[i]!) * dx + (z - points[i + 1]!) * dz) / lengthSq)) : 0;
    best = Math.min(best, Math.hypot(x - points[i]! - dx * t, z - points[i + 1]! - dz * t));
  }
  return best;
}
