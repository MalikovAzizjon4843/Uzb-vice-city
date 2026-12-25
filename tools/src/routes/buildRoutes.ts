import type { components } from '@game/web/contracts/api';
import type { BlockData, Road } from '@game/web/contracts/block';
import { NO_NODE, RoadClass } from '@game/web/contracts/block';
import type { CityConfig, RaceConfig } from '@game/web/contracts/city';
import type { PlanePoint } from '@game/web/contracts/geo';
import { blockOrigin, createProjection, headingOf } from '@game/web/contracts/geo';

export type RaceRoute = components['schemas']['RaceRoute'];
type RaceGate = components['schemas']['RaceGate'];

/** What the server reads from cities/routes/{cityId}.json. */
export interface CityRoutes {
  readonly cityId: string;
  readonly races: readonly RaceRoute[];
}

/** Metres between the points of a finished line. */
const SPACING = 4;
/** Corners are rounded over this distance, so that a line can be driven. */
const SMOOTHING = 8;
/** More gates are added until none is farther than this from the last one, so nobody can cut the route. */
const GATE_SPACING = 350;
/** An added gate may move this far along the line to stand on a straight. */
const GATE_SHIFT = 40;
/** The posts stand this far beside the road. */
const GATE_MARGIN = 5;
/** A checkpoint in the config must be this close to a road. */
const MAX_DISTANCE = 60;
/** Roads this much farther than the closest one may be meant as well. */
const OTHER_CARRIAGEWAY = 25;
/** Extra cost of each metre between a checkpoint and the road chosen for it. */
const AWAY_COST = 5;

/** Extra cost: races prefer wide streets, normal directions and no hairpins. */
const CLASS_COST: Readonly<Partial<Record<RoadClass, number>>> = { [RoadClass.Residential]: 1.4, [RoadClass.Living]: 2 };
const WRONG_WAY_COST = 5;
const HAIRPIN_COST = 400;

/** A road in one direction. */
interface Way {
  readonly from: number;
  readonly to: number;
  readonly points: readonly PlanePoint[];
  readonly halfWidth: number;
  readonly cost: number;
  /** The same road the other way. */
  back: Way | null;
}

interface Stop {
  readonly way: Way;
  readonly at: PlanePoint;
  readonly distance: number;
}

interface Leg {
  readonly cost: number;
  ways(): Way[];
}

interface LinePoint extends PlanePoint {
  readonly halfWidth: number;
}

/** Finds a closed line along real streets through the checkpoints of every race. */
export function buildRoutes(city: CityConfig, blocks: readonly BlockData[]): CityRoutes {
  const ways = collectWays(blocks);
  const next = new Map<number, Way[]>();
  for (const way of ways) next.set(way.from, [...(next.get(way.from) ?? []), way]);
  const { toWorld } = createProjection(city.center);
  return {
    cityId: city.id,
    races: city.races.map((race) => buildRoute(race, race.checkpoints.map(toWorld), ways, next)),
  };
}

function collectWays(blocks: readonly BlockData[]): Way[] {
  const ways: Way[] = [];
  for (const block of blocks) {
    const origin = blockOrigin(block);
    for (const road of block.roads) {
      if (!isRaceable(road)) continue;
      const points: PlanePoint[] = [];
      for (let i = 0; i < road.points.length; i += 2) {
        points.push({ x: origin.x + road.points[i]!, z: origin.z + road.points[i + 1]! });
      }
      const length = lengthOf(points);
      const cost = length * (CLASS_COST[road.class] ?? 1);
      const base = { halfWidth: road.width / 2 };
      const ahead: Way = { ...base, from: road.startNode, to: road.endNode, points, cost, back: null };
      const back: Way = { ...base, from: road.endNode, to: road.startNode, points: points.toReversed(), cost: road.oneway ? cost * WRONG_WAY_COST : cost, back: ahead };
      ahead.back = back;
      ways.push(ahead, back);
    }
  }
  return ways;
}

function isRaceable(road: Road): boolean {
  const known = road.class <= RoadClass.Residential || road.class === RoadClass.Living;
  return known && !road.tunnel && road.width >= (road.oneway ? 3 : 5) && road.startNode !== NO_NODE && road.endNode !== NO_NODE;
}

function buildRoute(race: RaceConfig, checkpoints: readonly PlanePoint[], ways: readonly Way[], next: ReadonlyMap<number, Way[]>): RaceRoute {
  const stops = checkpoints.map((p, i) => {
    const near = waysNear(p, ways);
    if (near.length === 0) throw new Error(`Race ${race.id}: checkpoint ${i} is more than ${MAX_DISTANCE} m from a road`);
    return near;
  });
  const legs = new Map<Way, ReadonlyMap<Way, Leg>>();
  const legsFrom = (way: Way): ReadonlyMap<Way, Leg> => {
    let found = legs.get(way);
    if (!found) legs.set(way, (found = findLegs(way, next)));
    return found;
  };

  let best: { cost: number; loop: readonly Way[]; stops: readonly Stop[] } | null = null;
  for (const start of stops[0]!) {
    let states = [{ cost: 0, loop: [] as readonly Way[], stops: [start] as readonly Stop[] }];
    for (const choices of [...stops.slice(1), [start]]) {
      states = choices.flatMap((goal) => {
        const found = states.flatMap((state) => {
          const leg = legsFrom(state.stops.at(-1)!.way).get(goal.way);
          if (!leg) return [];
          return [{ cost: state.cost + leg.cost + goal.distance * AWAY_COST, loop: [...state.loop, ...leg.ways()], stops: [...state.stops, goal] }];
        });
        return found.length > 0 ? [found.reduce((a, b) => (b.cost < a.cost ? b : a))] : [];
      });
    }
    for (const state of states) if (!best || state.cost < best.cost) best = state;
  }
  if (!best) throw new Error(`Race ${race.id}: no closed way through its checkpoints`);
  const passed = best.stops.slice(1, -1);

  const line = finishLine(best.loop, best.stops[0]!.at);
  const length = lengthOf([...line, line[0]!]);
  const at = createWalker(line, length);
  // Checkpoints in order along the line. The first one is where it begins.
  const marks: number[] = [0];
  for (const { at: p } of passed) marks.push(projectAfter(p, marks.at(-1)!, at, length));
  const gates: RaceGate[] = [];
  marks.forEach((from, i) => {
    const to = marks[i + 1] ?? length;
    const parts = Math.ceil((to - from) / GATE_SPACING);
    gates.push(gateAt(from, at));
    for (let k = 1; k < parts; k++) gates.push(gateAt(straightest(from + ((to - from) * k) / parts, at), at));
  });
  return {
    id: race.id,
    name: race.name,
    laps: race.laps,
    length: round(length),
    line: line.flatMap((p) => [round(p.x), round(p.z), round(p.halfWidth)]),
    gates,
  };
}

/** Cheapest ways that start with driving `from` to its end, by the road they end with. `from` itself is not included. */
function findLegs(from: Way, next: ReadonlyMap<number, Way[]>): ReadonlyMap<Way, Leg> {
  const costs = new Map<Way, number>();
  const previous = new Map<Way, Way | null>();
  const legs = new Map<Way, Leg>();
  const open: { way: Way; cost: number }[] = [];
  const visit = (way: Way, cost: number, before: Way | null): void => {
    for (const onward of next.get(way.to) ?? []) {
      if (onward === way.back || legs.has(onward)) continue;
      const total = cost + onward.cost + (isHairpin(way, onward) ? HAIRPIN_COST : 0);
      if (total >= (costs.get(onward) ?? Infinity)) continue;
      costs.set(onward, total);
      previous.set(onward, before);
      open.push({ way: onward, cost: total });
    }
  };
  visit(from, 0, null);
  while (open.length > 0) {
    let at = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.cost < open[at]!.cost) at = i;
    const { way, cost } = open.splice(at, 1)[0]!;
    if (legs.has(way)) continue;
    const ways = (): Way[] => {
      const out: Way[] = [];
      for (let w: Way | null = way; w; w = previous.get(w)!) out.unshift(w);
      return out;
    };
    legs.set(way, { cost, ways });
    visit(way, cost, way);
  }
  return legs;
}

function isHairpin(a: Way, b: Way): boolean {
  const [p, q] = [a.points.at(-2)!, a.points.at(-1)!];
  const [r, s] = [b.points[0]!, b.points[1]!];
  const cos = ((q.x - p.x) * (s.x - r.x) + (q.z - p.z) * (s.z - r.z)) / (Math.hypot(q.x - p.x, q.z - p.z) * Math.hypot(s.x - r.x, s.z - r.z) || 1);
  return cos < -0.5;
}

/** One smooth closed line that begins at `start`, with evenly spaced points. */
function finishLine(loop: readonly Way[], start: PlanePoint): LinePoint[] {
  const raw: LinePoint[] = [];
  for (const { points, halfWidth } of loop) {
    for (const p of points) {
      const last = raw.at(-1);
      if (last && Math.hypot(p.x - last.x, p.z - last.z) < 0.01) continue;
      raw.push({ ...p, halfWidth });
    }
  }
  if (Math.hypot(raw[0]!.x - raw.at(-1)!.x, raw[0]!.z - raw.at(-1)!.z) < 0.01) raw.pop();
  const total = lengthOf([...raw, raw[0]!]);
  const count = Math.round(total / SPACING);
  const step = total / count;
  const at = createWalker(raw, total);
  const from = projectAfter(start, 0, at, total);

  const reach = Math.round(SMOOTHING / step);
  return Array.from({ length: count }, (_, i) => {
    let x = 0, z = 0, sum = 0, halfWidth = Infinity;
    for (let k = -reach; k <= reach; k++) {
      const p = at(from + (i + k) * step);
      const weight = 1 + Math.cos((Math.PI * k) / (reach + 1));
      x += p.x * weight;
      z += p.z * weight;
      sum += weight;
      halfWidth = Math.min(halfWidth, p.halfWidth);
    }
    return { x: x / sum, z: z / sum, halfWidth };
  });
}

type Walker = (s: number) => LinePoint;

/** Places on a closed line by distance from its first point. */
function createWalker(line: readonly LinePoint[], length: number): Walker {
  const along = [0];
  for (let i = 0; i < line.length; i++) {
    const a = line[i]!, b = line[(i + 1) % line.length]!;
    along.push(along[i]! + Math.hypot(b.x - a.x, b.z - a.z));
  }
  return (distance) => {
    const s = ((distance % length) + length) % length;
    let low = 0, high = line.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (along[middle]! <= s) low = middle;
      else high = middle - 1;
    }
    const a = line[low]!, b = line[(low + 1) % line.length]!;
    const t = (s - along[low]!) / (along[low + 1]! - along[low]! || 1);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, halfWidth: Math.min(a.halfWidth, b.halfWidth) };
  };
}

/** The first place after `after` where the line passes closest to a point. */
function projectAfter(p: PlanePoint, after: number, at: Walker, length: number): number {
  let best = after, distance = Infinity;
  for (let s = after; s < length; s += 1) {
    const q = at(s);
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < distance - 0.01) [best, distance] = [s, d];
  }
  return best;
}

function headingAt(s: number, at: Walker): number {
  const a = at(s - 3), b = at(s + 3);
  return headingOf(b.x - a.x, b.z - a.z);
}

function straightest(s: number, at: Walker): number {
  let best = s, bend = Infinity;
  for (let shift = 0; shift <= GATE_SHIFT; shift += 4) {
    for (const place of [s + shift, s - shift]) {
      const a = headingAt(place - 15, at), b = headingAt(place + 15, at);
      const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      if (turn < bend - 0.05) [best, bend] = [place, turn];
    }
  }
  return best;
}

function gateAt(s: number, at: Walker): RaceGate {
  const { x, z, halfWidth } = at(s);
  return { s: round(s), x: round(x), z: round(z), heading: Number(headingAt(s, at).toFixed(4)), halfWidth: round(halfWidth + GATE_MARGIN) };
}

/** Roads close to a checkpoint in both directions. Which carriageway is meant follows from the rest of the route. */
function waysNear(p: PlanePoint, ways: readonly Way[]): Stop[] {
  const stops = ways.map((way): Stop => {
    let best: Stop = { way, at: p, distance: Infinity };
    for (let i = 1; i < way.points.length; i++) {
      const a = way.points[i - 1]!, b = way.points[i]!;
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const at = { x: a.x + dx * t, z: a.z + dz * t };
      const distance = Math.hypot(at.x - p.x, at.z - p.z);
      if (distance < best.distance) best = { way, at, distance };
    }
    return best;
  });
  const nearest = Math.min(...stops.map((s) => s.distance));
  return stops.filter((s) => s.distance <= Math.min(MAX_DISTANCE, nearest + OTHER_CARRIAGEWAY));
}

function lengthOf(points: readonly PlanePoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
  return total;
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
