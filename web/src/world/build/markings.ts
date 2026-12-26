import type { MapPoint, Road } from '../../contracts/block';
import { NO_NODE, PointKind, RoadClass, isDrivable } from '../../contracts/block';
import type { FlatPoints } from '../../contracts/geo';
import { distanceToSegment } from './polygon';

/**
 * Lane markings as lines of their own, laid over all carriageways. A line stops where it would run into the carriageway
 * of another street, and only there, so each side of a junction ends by itself.
 */

/** What the asphalt shader paints. The code in a vertex holds this times 16, see `roadCode` in ground.ts. */
export const Marking = { None: 0, Solid: 1, Double: 2, Dash: 3, Rail: 4, Tram: 5, Zebra: 6 } as const;
type LineStyle = typeof Marking.Solid | typeof Marking.Double | typeof Marking.Dash;

export interface PaintedLine {
  readonly road: Road;
  readonly style: LineStyle;
  /** x, z and metres along the pattern, for each point. A dash is painted from 1/3 to 2/3 of every DASH_PERIOD. */
  readonly points: readonly (readonly [x: number, z: number, along: number])[];
}

export const DASH_PERIOD = 9;
/** From the middle of an edge line to the edge of the carriageway. */
const EDGE_INSET = 0.25;
/** A line may reach this far into another carriageway, or it would stop short of that street's own edge line. */
const OVERLAP = 0.3;
const SAMPLE = 0.5;
/** Shorter pieces next to a street look like dirt. */
const MIN_PIECE = 1.5;
/** Cosine from which two streets at one node continue each other. */
const STRAIGHT = 0.87;
/** From the edge of a crossing street to where lane lines begin. Edge lines go up to the corner. */
const JUNCTION_GAP = 1.5;
/** The same from the middle of a pedestrian crossing, and from a light, before which cars have their stop line. */
const POINT_GAP: Partial<Record<PointKind, number>> = { [PointKind.Crossing]: 2.2, [PointKind.TrafficSignal]: 5.6 };

export function planMarkings(roads: readonly Road[], points: readonly MapPoint[] = []): PaintedLine[] {
  const network = new Network(roads, points);
  return roads.flatMap((road) => paintRoad(road, network));
}

function paintRoad(road: Road, network: Network): PaintedLine[] {
  const lanes = Math.min(15, Math.max(1, road.lanes));
  if (road.unpaved || lanes < 2 || !isDrivable(road.class) || road.class > RoadClass.Residential) return [];
  const isStreet = road.class <= RoadClass.Tertiary;
  if (!isStreet && (road.width < 6 || road.oneway)) return [];

  const path = new Path(road.points);
  if (path.total < 0.1) return [];
  const half = road.width / 2, lane = road.width / lanes;
  const others = network.rivals(road);
  const out: PaintedLine[] = [];
  const add = (style: LineStyle, offset: number, from: number, to: number, scale = 1, start = 0): void => {
    out.push({ road, style, points: path.slice(offset, from, to).map(([x, z, s]) => [x, z, (s - start) * scale]) });
  };
  const isHidden = (offset: number, s: number): boolean => {
    const { x, z } = path.at(offset, s);
    return others.some((o) => o.covers(x, z));
  };

  const solid = (style: LineStyle, offset: number, from: number, to: number): void => {
    for (const [a, b] of visibleRuns(from, to, (s) => isHidden(offset, s))) {
      const isWhole = a === 0 && b === path.total;
      if (isWhole || b - a >= MIN_PIECE) add(style, offset, a, b);
    }
  };
  const [trimStart, trimEnd] = network.gaps(road);
  const begin = trimStart, end = path.total - trimEnd;
  const dashed = (offset: number): void => {
    // Whole periods only, so that no dash is cut at an end. The pattern stretches a little to fit.
    const count = Math.round((end - begin) / DASH_PERIOD);
    if (end - begin < DASH_PERIOD / 2 || count === 0) return;
    const period = (end - begin) / count;
    let first = -1;
    for (let i = 0; i <= count; i++) {
      const from = begin + i * period;
      const shown = i < count && ![1 / 3, 1 / 2, 2 / 3].some((k) => isHidden(offset, from + k * period));
      if (shown && first < 0) first = i;
      if (shown || first < 0) continue;
      add(Marking.Dash, offset, begin + first * period, from, DASH_PERIOD / period, begin);
      first = -1;
    }
  };

  if (!isStreet) {
    dashed(0);
    return out;
  }
  for (const side of [-1, 1]) solid(Marking.Solid, side * (half - EDGE_INSET), 0, path.total);
  const middle = road.oneway ? 0 : Math.floor(lanes / 2);
  for (let k = 1; k < lanes; k++) {
    const offset = k * lane - half;
    if (k !== middle) dashed(offset);
    else if (end > begin) solid(lanes > 3 ? Marking.Double : Marking.Solid, offset, begin, end);
  }
  return out;
}

/** Parts of a range where `hidden` is false, to about a centimetre. */
function visibleRuns(from: number, to: number, hidden: (s: number) => boolean): [number, number][] {
  const steps = Math.max(1, Math.ceil((to - from) / SAMPLE));
  const at = (i: number): number => from + ((to - from) * i) / steps;
  const edge = (shown: number, covered: number): number => {
    for (let i = 0; i < 6; i++) {
      const mid = (shown + covered) / 2;
      if (hidden(mid)) covered = mid;
      else shown = mid;
    }
    return shown;
  };
  const runs: [number, number][] = [];
  let start: number | null = null;
  for (let i = 0; i <= steps; i++) {
    const covered = hidden(at(i));
    if (!covered && start === null) start = i === 0 ? from : edge(at(i), at(i - 1));
    if (covered && start !== null) {
      runs.push([start, edge(at(i - 1), at(i))]);
      start = null;
    }
  }
  if (start !== null) runs.push([start, to]);
  return runs.filter(([a, b]) => b - a > 0.02);
}

/** The middle of a road, and lines beside it. Offsets are to the right of the direction of travel. */
export class Path {
  readonly total: number;
  readonly #points: { x: number; z: number; along: number; ox: number; oz: number }[] = [];

  constructor(line: FlatPoints) {
    const p = [line[0]!, line[1]!];
    for (let i = 2; i < line.length; i += 2) {
      if (Math.hypot(line[i]! - p.at(-2)!, line[i + 1]! - p.at(-1)!) > 0.05) p.push(line[i]!, line[i + 1]!);
    }
    const n = p.length / 2;
    const normal = (i: number): [number, number, number] => {
      const dx = p[i * 2 + 2]! - p[i * 2]!, dz = p[i * 2 + 3]! - p[i * 2 + 1]!, length = Math.hypot(dx, dz);
      return [-dz / length, dx / length, length];
    };
    let along = 0;
    for (let i = 0; i < n && n > 1; i++) {
      const a = normal(Math.max(0, i - 1)), b = normal(Math.min(n - 2, i));
      // Mitred, but a sharp bend is cut instead of growing a spike.
      const scale = 1 / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
      this.#points.push({ x: p[i * 2]!, z: p[i * 2 + 1]!, along, ox: (a[0] + b[0]) * scale, oz: (a[1] + b[1]) * scale });
      if (i < n - 1) along += b[2];
    }
    this.total = along;
  }

  at(offset: number, s: number): { x: number; z: number } {
    const list = this.#points;
    let i = 1;
    while (i < list.length - 1 && list[i]!.along < s) i++;
    const a = list[i - 1]!, b = list[i]!;
    const t = (s - a.along) / (b.along - a.along);
    const mix = (from: number, to: number): number => from + (to - from) * t;
    return { x: mix(a.x + a.ox * offset, b.x + b.ox * offset), z: mix(a.z + a.oz * offset, b.z + b.oz * offset) };
  }

  slice(offset: number, from: number, to: number): [number, number, number][] {
    const inner = this.#points.map((p) => p.along).filter((s) => s > from + 0.01 && s < to - 0.01);
    return [from, ...inner, to].map((s) => {
      const { x, z } = this.at(offset, s);
      return [x, z, s];
    });
  }
}

interface Rival {
  covers(x: number, z: number): boolean;
}

interface Arm {
  readonly road: Road;
  readonly dx: number;
  readonly dz: number;
}

class Network {
  readonly #arms = new Map<number, Arm[]>();
  readonly #streets: { road: Road; order: number; minX: number; minZ: number; maxX: number; maxZ: number }[];

  readonly #pointGaps = new Map<number, number>();

  constructor(roads: readonly Road[], points: readonly MapPoint[]) {
    for (const { kind, node } of points) {
      const gap = POINT_GAP[kind];
      if (gap && node !== NO_NODE) this.#pointGaps.set(node, Math.max(gap, this.#pointGaps.get(node) ?? 0));
    }
    this.#streets = roads.filter((r) => isDrivable(r.class)).map((road, order) => {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < road.points.length; i += 2) {
        minX = Math.min(minX, road.points[i]!);
        maxX = Math.max(maxX, road.points[i]!);
        minZ = Math.min(minZ, road.points[i + 1]!);
        maxZ = Math.max(maxZ, road.points[i + 1]!);
      }
      for (const atStart of [true, false]) {
        const node = atStart ? road.startNode : road.endNode;
        if (node === NO_NODE) continue;
        this.#arms.set(node, [...(this.#arms.get(node) ?? []), armOf(road, atStart)]);
      }
      return { road, order, minX, minZ, maxX, maxZ };
    });
  }

  /**
   * How far lane lines stop before each end: at a crossing street of the same or higher rank, a
   * pedestrian crossing or a light, but not at a yard entrance.
   */
  gaps(road: Road): [number, number] {
    const gap = (atStart: boolean): number => {
      const own = armOf(road, atStart);
      let most = this.#pointGaps.get(atStart ? road.startNode : road.endNode) ?? 0;
      for (const arm of this.#at(road, atStart)) {
        if (arm.road === road || arm.road.class > road.class || arm.dx * own.dx + arm.dz * own.dz < -STRAIGHT) continue;
        most = Math.max(most, arm.road.width / 2 + JUNCTION_GAP);
      }
      return most;
    };
    return [gap(true), gap(false)];
  }

  /** Streets whose carriageway hides the lines of this one. */
  rivals(road: Road): Rival[] {
    const own = this.#streets.find((s) => s.road === road)!;
    const touching = new Set<Road>(), next = new Set<Road>();
    for (const atStart of [true, false]) {
      const arms = this.#at(road, atStart), me = armOf(road, atStart);
      for (const arm of arms) {
        touching.add(arm.road);
        const streets = arms.filter((a) => a.road.class <= road.class).length;
        if (arm.dx * me.dx + arm.dz * me.dz < -STRAIGHT || streets === 2) next.add(arm.road);
      }
    }
    return this.#streets.flatMap((other): Rival[] => {
      const r = other.road, reach = (r.width + road.width) / 2;
      if (r === road || r.class > road.class || r.layer < road.layer || next.has(r)) return [];
      if (other.minX > own.maxX + reach || other.maxX < own.minX - reach) return [];
      if (other.minZ > own.maxZ + reach || other.maxZ < own.minZ - reach) return [];
      // Two carriageways side by side that overlap keep one line between them.
      const yields = r.class === road.class && r.layer === road.layer && !touching.has(r) && other.order < own.order;
      return [{ covers: (x, z) => isInside(r, x, z) && !(yields && isParallel(road, r, x, z)) }];
    });
  }

  #at(road: Road, atStart: boolean): readonly Arm[] {
    return this.#arms.get(atStart ? road.startNode : road.endNode) ?? [];
  }
}

function armOf(road: Road, atStart: boolean): Arm {
  const p = road.points, n = p.length;
  const [ax, az, bx, bz] = atStart ? [p[0]!, p[1]!, p[2]!, p[3]!] : [p[n - 2]!, p[n - 1]!, p[n - 4]!, p[n - 3]!];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  return { road, dx: (bx - ax) / length, dz: (bz - az) / length };
}

/** On the carriageway and not beyond its ends. */
function isInside(road: Road, x: number, z: number): boolean {
  const p = road.points, limit = road.width / 2 - OVERLAP;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const { distance, t } = distanceToSegment(x, z, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
    if (distance >= limit) continue;
    if ((t <= 0 && i === 0) || (t >= 1 && i + 5 > p.length)) continue;
    return true;
  }
  return false;
}

function isParallel(a: Road, b: Road, x: number, z: number): boolean {
  const u = directionNear(a, x, z), v = directionNear(b, x, z);
  return Math.abs(u[0] * v[0] + u[1] * v[1]) > STRAIGHT;
}

function directionNear(road: Road, x: number, z: number): [number, number] {
  const p = road.points;
  let best = Infinity;
  let out: [number, number] = [1, 0];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!, length = Math.hypot(dx, dz);
    const { distance } = distanceToSegment(x, z, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
    if (distance >= best || length < 0.01) continue;
    best = distance;
    out = [dx / length, dz / length];
  }
  return out;
}
