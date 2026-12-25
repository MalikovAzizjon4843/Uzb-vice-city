import type { FlatPoints } from '../contracts/geo';
import type { Link, RoadMap } from './roadMap';
import { alongLink, placeOn } from './roadMap';

/** Seconds that turning at a junction costs on average, with waiting. */
const LEFT = 6;
const RIGHT = 3;
const STRAIGHT = 2;
const TURN_BACK = 30;
/** At the end of a street there is no other way. */
const DEAD_END = 8;
/** For a car that has to turn round before it can start. */
const WRONG_WAY = 15;
/** Radians away from straight on that count as a turn. */
const TURN_ANGLE = 0.6;
/** Less than this is going straight on, whatever else there is. */
const FORK_ANGLE = 0.12;

export interface RouteTarget {
  readonly link: Link;
  /** Metres from the start of the link. */
  readonly along: number;
  /** On a narrow two-way street a passenger can also be reached from the other lane. */
  readonly bothWays: boolean;
}

export interface Route {
  /** In the order of travel, from the one the car is on. */
  readonly links: readonly Link[];
  /** World metres, from the car to the target. */
  readonly points: FlatPoints;
  readonly distance: number;
  readonly seconds: number;
  /** The next place where the driver has to do something, or null when it is straight on to the target. */
  readonly turn: { readonly kind: 'left' | 'right' | 'back'; readonly distance: number } | null;
}

/**
 * The quickest way to one target from everywhere at once. Building it searches the whole map; after that a route
 * from any place only follows the links, so it can be asked for all the time.
 */
export class RouteField {
  readonly target: RouteTarget;
  readonly #map: RoadMap;
  /** Seconds from the start of each link to the target. */
  readonly #cost: Float64Array;
  /** The link to take at the end of each link, or -1. */
  readonly #next: Int32Array;
  /** Metres from the start of the links that hold the target. */
  readonly #goals = new Map<Link, number>();

  constructor(map: RoadMap, target: RouteTarget) {
    this.target = target;
    this.#map = map;
    this.#cost = new Float64Array(map.links.length).fill(Infinity);
    this.#next = new Int32Array(map.links.length).fill(-1);
    this.#goals.set(target.link, target.along);
    if (target.bothWays && target.link.back) this.#goals.set(target.link.back, target.link.length - target.along);

    const queue = new Heap();
    for (const [link, along] of this.#goals) {
      const cost = (link.seconds * along) / link.length;
      this.#cost[link.index] = cost;
      queue.push(cost, link.index);
    }
    for (let index = queue.pop(); index >= 0; index = queue.pop()) {
      const link = map.links[index]!;
      if (queue.lastCost > this.#cost[index]!) continue;
      for (const before of map.arriving(link.from)) {
        const cost = this.#cost[index]! + turnCost(map, before, link) + before.seconds;
        if (cost >= this.#cost[before.index]!) continue;
        this.#cost[before.index] = cost;
        this.#next[before.index] = index;
        queue.push(cost, before.index);
      }
    }
    // For a car that is already past the target.
    for (const link of this.#goals.keys()) {
      let least = Infinity;
      for (const next of map.leaving(link.to)) {
        const cost = turnCost(map, link, next) + this.#costOf(next);
        if (cost >= least) continue;
        least = cost;
        this.#next[link.index] = next.index;
      }
    }
  }

  /** Unit direction from the target to the right-hand side of its street. */
  get side(): { readonly x: number; readonly z: number } {
    const { dx, dz } = placeOn(this.target.link, this.target.along);
    return { x: -dz, z: dx };
  }

  /** Whether the target can be reached from the start of a link. */
  reaches(link: Link): boolean {
    return this.#costOf(link) < Infinity;
  }

  /** `heading` as in contracts/geo. Without it both directions are equally good. Null when there is no way. */
  routeFrom(link: Link, x: number, z: number, heading: number | null = null): Route | null {
    let best: { link: Link; along: number; seconds: number } | null = null;
    for (const start of [link, link.back]) {
      if (!start) continue;
      const along = alongLink(start, x, z);
      let seconds = this.#secondsFrom(start, along);
      if (heading !== null && isAgainst(start, along, heading)) seconds += WRONG_WAY;
      if (seconds < (best?.seconds ?? Infinity)) best = { link: start, along, seconds };
    }
    return best && this.#follow(best.link, best.along, best.seconds);
  }

  #costOf(link: Link): number {
    // Links that were added after the search are unknown to it.
    return this.#cost[link.index] ?? Infinity;
  }

  #secondsFrom(link: Link, along: number): number {
    const goal = this.#goals.get(link);
    if (goal !== undefined && goal >= along) return ((goal - along) / link.length) * link.seconds;
    const next = this.#map.links[this.#next[link.index] ?? -1];
    if (!next) return Infinity;
    return (1 - along / link.length) * link.seconds + turnCost(this.#map, link, next) + this.#costOf(next);
  }

  #follow(start: Link, from: number, seconds: number): Route {
    const points: number[] = [];
    const links: Link[] = [];
    let distance = 0;
    let turn: Route['turn'] = null;
    let link = start;
    let along = from;
    for (;;) {
      const goal = this.#goals.get(link);
      const last = goal !== undefined && goal >= along;
      const end = last ? goal : link.length;
      links.push(link);
      addPart(points, link, along, end);
      distance += end - along;
      if (last) return { links, points, distance, seconds, turn };
      const next = this.#map.links[this.#next[link.index]!]!;
      const kind: TurnKind = turn ? 'straight' : guidance(this.#map, link, next);
      if (kind !== 'straight') turn = { kind, distance };
      link = next;
      along = 0;
    }
  }
}

type TurnKind = 'left' | 'right' | 'straight' | 'back';

/** Radians to the right between the end of one link and the start of another. */
function angleBetween(from: Link, to: Link): number {
  const cos = from.endX * to.startX + from.endZ * to.startZ;
  const right = from.endX * to.startZ - from.endZ * to.startX;
  return Math.atan2(right, cos);
}

function turnKind(from: Link, to: Link): TurnKind {
  if (from.back === to) return 'back';
  const angle = angleBetween(from, to);
  if (Math.abs(angle) < TURN_ANGLE) return 'straight';
  return angle > 0 ? 'right' : 'left';
}

/** False where a street only bends or was split, so there is nothing to decide. */
function isJunction(map: RoadMap, node: number): boolean {
  return map.roadsAt(node) > 2;
}

/** What to tell the driver. At a fork even a slight bend needs a word when another way goes straighter on. */
function guidance(map: RoadMap, from: Link, to: Link): TurnKind {
  const kind = turnKind(from, to);
  if (kind === 'back') return kind;
  if (!isJunction(map, from.to)) return 'straight';
  if (kind !== 'straight') return kind;
  const angle = angleBetween(from, to);
  let other = Infinity;
  for (const link of map.leaving(from.to)) {
    if (link === to || link === from.back) continue;
    const a = angleBetween(from, link);
    if (Math.abs(a) < Math.abs(other)) other = a;
  }
  if (Math.abs(other) > TURN_ANGLE || Math.abs(angle) < FORK_ANGLE) return 'straight';
  return Math.abs(other) > Math.abs(angle) ? 'straight' : angle > other ? 'right' : 'left';
}

function turnCost(map: RoadMap, from: Link, to: Link): number {
  if (from.back === to) return map.roadsAt(from.to) === 1 ? DEAD_END : TURN_BACK;
  if (!isJunction(map, from.to)) return 0;
  const kind = turnKind(from, to);
  return kind === 'left' ? LEFT : kind === 'right' ? RIGHT : STRAIGHT;
}

function isAgainst(link: Link, along: number, heading: number): boolean {
  const { dx, dz } = placeOn(link, along);
  return dx * Math.sin(heading) - dz * Math.cos(heading) < 0;
}

/** Appends the part of a link between two distances from its start. */
function addPart(points: number[], link: Link, from: number, to: number): void {
  const p = link.points;
  let walked = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!;
    const length = Math.hypot(dx, dz);
    const a = Math.max(0, (from - walked) / length), b = Math.min(1, (to - walked) / length);
    walked += length;
    if (a > b) continue;
    for (const t of [a, b]) {
      const x = p[i]! + dx * t, z = p[i + 1]! + dz * t;
      if (points.length === 0 || Math.hypot(x - points.at(-2)!, z - points.at(-1)!) > 0.01) points.push(x, z);
    }
  }
}

/** Binary heap of link numbers. Old entries stay in it and are skipped when they come out. */
class Heap {
  /** Cost of the entry that `pop` returned last. */
  lastCost = 0;
  readonly #costs: number[] = [];
  readonly #items: number[] = [];

  push(cost: number, item: number): void {
    const costs = this.#costs, items = this.#items;
    let i = costs.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (costs[parent]! <= cost) break;
      costs[i] = costs[parent]!;
      items[i] = items[parent]!;
      i = parent;
    }
    costs[i] = cost;
    items[i] = item;
  }

  /** -1 when it is empty. */
  pop(): number {
    const costs = this.#costs, items = this.#items;
    if (costs.length === 0) return -1;
    const result = items[0]!;
    this.lastCost = costs[0]!;
    const cost = costs.pop()!, item = items.pop()!;
    const n = costs.length;
    if (n === 0) return result;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= n) break;
      if (child + 1 < n && costs[child + 1]! < costs[child]!) child++;
      if (costs[child]! >= cost) break;
      costs[i] = costs[child]!;
      items[i] = items[child]!;
      i = child;
    }
    costs[i] = cost;
    items[i] = item;
    return result;
  }
}
