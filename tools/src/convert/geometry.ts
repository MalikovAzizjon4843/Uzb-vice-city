import type { Path64, Paths64 } from 'clipper2-ts';
import {
  areaPaths,
  booleanOpWithPolyTree,
  ClipType,
  EndType,
  FillRule,
  getBoundsPaths,
  inflatePaths,
  JoinType,
  pointInPolygon,
  PointInPolygonResult,
  PolyTree64,
} from 'clipper2-ts';
import type { BlockIndex } from '@game/web/contracts/geo';
import { orientRing } from '@game/web/contracts/geo';
import { BLOCK_SIZE, COORD_SCALE } from '@game/web/contracts/units';

/**
 * All geometry here is in storage units, integers of 1/32 m, in the world frame with y = world z.
 * Rounding happens once, when a map position becomes a point, so blocks never disagree about a place.
 */
export type Point = Path64[number];
export type Line = Path64;
/** First ring is the outline, the rest are holes. */
export type Polygon = Paths64;

export const BLOCK_UNITS = BLOCK_SIZE * COORD_SCALE;
const SQUARE_UNITS = COORD_SCALE * COORD_SCALE;

export const toUnits = (meters: number): number => Math.round(meters * COORD_SCALE);
export const toMeters = (units: number): number => units / COORD_SCALE;

/** Square metres, holes taken out. */
export function areaOf(polygon: Polygon): number {
  return Math.abs(areaPaths(polygon)) / SQUARE_UNITS;
}

/** Resolves crossing and repeated rings: a place inside an odd number of rings is inside. */
export function fromRings(rings: Paths64): Polygon[] {
  return combine(ClipType.Union, rings, [], FillRule.EvenOdd);
}

export function intersect(a: readonly Polygon[], b: readonly Polygon[]): Polygon[] {
  return combine(ClipType.Intersection, a.flat(), b.flat());
}

export function subtract(a: readonly Polygon[], b: readonly Polygon[]): Polygon[] {
  return combine(ClipType.Difference, a.flat(), b.flat());
}

/** The strip along a line. `width` is in metres. */
export function corridor(line: Line, width: number, ends: 'flat' | 'round'): Polygon[] {
  const rings = inflatePaths(
    [line],
    (width / 2) * COORD_SCALE,
    JoinType.Round,
    ends === 'flat' ? EndType.Butt : EndType.Round,
    2,
    COORD_SCALE / 8,
  );
  return combine(ClipType.Union, rings, []);
}

function combine(type: ClipType, subject: Paths64, clip: Paths64, rule = FillRule.NonZero): Polygon[] {
  if (subject.length === 0) return [];
  const tree = new PolyTree64();
  booleanOpWithPolyTree(type, subject, clip, tree, rule);
  const out: Polygon[] = [];
  const visit = (parent: PolyTree64): void => {
    for (let i = 0; i < parent.count; i++) {
      const outer = parent.child(i);
      const rings = [outer.poly!];
      for (let j = 0; j < outer.count; j++) {
        rings.push(outer.child(j).poly!);
        visit(outer.child(j));
      }
      const [outline, ...holes] = rings.map(withoutCrossings);
      if (outline) out.push([outline, ...holes.filter((h) => h !== null)]);
    }
  };
  visit(tree);
  return out;
}

/**
 * Clipper rounds new corners to the grid, which can push a corner over a side that passes within a unit of it.
 * The tiny loop behind such a crossing becomes one corner. Null when nothing is left of the ring.
 */
export function withoutCrossings(ring: Path64): Path64 | null {
  let points = ring;
  for (let hit = findCrossing(points); hit; hit = findCrossing(points)) {
    const { i, j, at } = hit;
    const loop = points.slice(i + 1, j + 1);
    const rest = [...points.slice(j + 1), ...points.slice(0, i + 1)];
    // Both arcs have at least two corners, so the ring gets shorter every time.
    points = [at, ...(areaOf([loop]) > areaOf([rest]) ? loop : rest)];
  }
  return points.length >= 3 && areaOf([points]) > 0 ? points : null;
}

/** Two sides that are not neighbours and cross, by the index of their first corner. Touching is allowed. */
function findCrossing(ring: Path64): { i: number; j: number; at: Point } | null {
  const n = ring.length;
  const sides = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    return { i, a, b, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x) };
  });
  sides.sort((s, t) => s.x0 - t.x0);
  const turn = (a: Point, b: Point, c: Point): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  for (let k = 0; k < n; k++) {
    const s = sides[k]!;
    for (let m = k + 1; m < n && sides[m]!.x0 <= s.x1; m++) {
      const t = sides[m]!;
      const apart = Math.abs(s.i - t.i);
      if (apart === 1 || apart === n - 1) continue;
      const a = turn(t.a, t.b, s.a);
      const b = turn(t.a, t.b, s.b);
      if (Math.sign(a) * Math.sign(b) >= 0) continue;
      if (Math.sign(turn(s.a, s.b, t.a)) * Math.sign(turn(s.a, s.b, t.b)) >= 0) continue;
      const f = a / (a - b);
      const at = { x: Math.round(s.a.x + (s.b.x - s.a.x) * f), y: Math.round(s.a.y + (s.b.y - s.a.y) * f) };
      return { i: Math.min(s.i, t.i), j: Math.max(s.i, t.i), at };
    }
  }
  return null;
}

/** True on the edge too. A place inside a hole is outside. */
export function contains(polygon: Polygon, p: Point): boolean {
  const inside = (ring: Path64): boolean => pointInPolygon(p, ring) !== PointInPolygonResult.IsOutside;
  return inside(polygon[0]!) && !polygon.slice(1).some(inside);
}

export function centroid(polygon: Polygon): Point {
  const ring = polygon[0]!;
  const origin = ring[0]!;
  let twiceArea = 0;
  let x = 0;
  let y = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const ax = a.x - origin.x;
    const ay = a.y - origin.y;
    const bx = b.x - origin.x;
    const by = b.y - origin.y;
    const cross = ax * by - bx * ay;
    twiceArea += cross;
    x += (ax + bx) * cross;
    y += (ay + by) * cross;
  });
  return { x: Math.round(origin.x + x / (3 * twiceArea)), y: Math.round(origin.y + y / (3 * twiceArea)) };
}

export function blockOf(p: Point): BlockIndex {
  return { bx: Math.floor(p.x / BLOCK_UNITS), bz: Math.floor(p.y / BLOCK_UNITS) };
}

export function blockSquare({ bx, bz }: BlockIndex): Polygon {
  const [x0, y0, x1, y1] = [bx, bz, bx + 1, bz + 1].map((v) => v * BLOCK_UNITS) as [
    number,
    number,
    number,
    number,
  ];
  return [
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  ];
}

/** Flat metres relative to the block corner, as the contracts store them. */
export function toBlockPoints(line: Line, { bx, bz }: BlockIndex): number[] {
  return line.flatMap((p) => [toMeters(p.x - bx * BLOCK_UNITS), toMeters(p.y - bz * BLOCK_UNITS)]);
}

export function toBlockRings(polygon: Polygon, block: BlockIndex): number[][] {
  return polygon.map((ring, i) => orientRing(toBlockPoints(ring, block), i === 0 ? 'outer' : 'hole'));
}

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export function boxOf(paths: Paths64, margin = 0): Box {
  const b = getBoundsPaths(paths);
  return { x0: b.left - margin, y0: b.top - margin, x1: b.right + margin, y1: b.bottom + margin };
}

/** Finds items by bounding box. */
export class SpatialIndex<T> {
  readonly #cells = new Map<string, { box: Box; item: T }[]>();
  readonly #size = toUnits(64);

  add(box: Box, item: T): void {
    const entry = { box, item };
    this.#eachCell(box, (key) => {
      const cell = this.#cells.get(key);
      if (cell) cell.push(entry);
      else this.#cells.set(key, [entry]);
    });
  }

  /** Items in the order they were found, each once. */
  query(box: Box): T[] {
    const found = new Set<T>();
    this.#eachCell(box, (key) => {
      for (const { box: b, item } of this.#cells.get(key) ?? []) {
        if (b.x0 <= box.x1 && b.x1 >= box.x0 && b.y0 <= box.y1 && b.y1 >= box.y0) found.add(item);
      }
    });
    return [...found];
  }

  #eachCell(box: Box, visit: (key: string) => void): void {
    for (let cy = Math.floor(box.y0 / this.#size); cy <= Math.floor(box.y1 / this.#size); cy++) {
      for (let cx = Math.floor(box.x0 / this.#size); cx <= Math.floor(box.x1 / this.#size); cx++) {
        visit(`${cx},${cy}`);
      }
    }
  }
}
