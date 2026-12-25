import type { Road } from '../contracts/block';
import { NO_NODE, RoadClass, isDrivable } from '../contracts/block';
import { blockOrigin } from '../contracts/geo';
import type { LoadedBlock } from '../contracts/world';
import { blockKey } from '../contracts/world';

/** km/h that a driver expects on roads without a limit, by class. */
const USUAL_SPEED: Readonly<Partial<Record<RoadClass, number>>> = {
  [RoadClass.Motorway]: 90,
  [RoadClass.Trunk]: 70,
  [RoadClass.Primary]: 60,
  [RoadClass.Secondary]: 60,
  [RoadClass.Tertiary]: 50,
  [RoadClass.Residential]: 40,
};
const SLOW_ROAD = 15;

/** One direction of travel along a road between two graph nodes. */
export interface Link {
  /** Position in `RoadMap.links`. */
  readonly index: number;
  readonly road: Road;
  readonly from: number;
  readonly to: number;
  /** World metres in the direction of travel. */
  readonly points: readonly number[];
  readonly length: number;
  /** Seconds without stops. */
  readonly seconds: number;
  /** Unit directions at the two ends. */
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  /** The same road the other way, or null on a one-way road. */
  readonly back: Link | null;
}

/**
 * Drivable roads of every block seen so far. Unlike the world it never forgets, so a route can lead to a block
 * that has been unloaded in the meantime. It keeps plain roads, not the blocks with their meshes.
 */
export class RoadMap {
  readonly links: Link[] = [];
  readonly #blocks = new Map<string, { source: WeakRef<LoadedBlock>; readonly links: readonly (Link | null)[] }>();
  /** A block that is loaded again has new road objects for the same roads. */
  readonly #byRoad = new WeakMap<Road, Link>();
  readonly #leaving = new Map<number, Link[]>();
  readonly #arriving = new Map<number, Link[]>();
  readonly #roadsAt = new Map<number, number>();
  #nextLooseNode = -1;

  add(blocks: Iterable<LoadedBlock>): void {
    for (const block of blocks) {
      const key = blockKey(block);
      const known = this.#blocks.get(key);
      if (known?.source.deref() === block) continue;
      const links = known?.links ?? block.roads.map((road) => this.#addRoad(block, road));
      this.#blocks.set(key, { source: new WeakRef(block), links });
      links.forEach((link, i) => link && this.#byRoad.set(block.roads[i]!, link));
    }
  }

  /** The link along the road's own direction. */
  linkOf(road: Road): Link | null {
    return this.#byRoad.get(road) ?? null;
  }

  leaving(node: number): readonly Link[] {
    return this.#leaving.get(node) ?? [];
  }

  arriving(node: number): readonly Link[] {
    return this.#arriving.get(node) ?? [];
  }

  /** Drivable road ends that meet at a node. */
  roadsAt(node: number): number {
    return this.#roadsAt.get(node) ?? 0;
  }

  #addRoad(block: LoadedBlock, road: Road): Link | null {
    if (!isDrivable(road.class)) return null;
    const origin = blockOrigin(block);
    const points: number[] = [];
    for (let i = 0; i + 1 < road.points.length; i += 2) {
      const x = road.points[i]! + origin.x, z = road.points[i + 1]! + origin.z;
      if (points.length === 0 || x !== points.at(-2) || z !== points.at(-1)) points.push(x, z);
    }
    if (points.length < 4) return null;
    const from = road.startNode === NO_NODE ? this.#nextLooseNode-- : road.startNode;
    const to = road.endNode === NO_NODE ? this.#nextLooseNode-- : road.endNode;
    for (const node of [from, to]) this.#roadsAt.set(node, this.roadsAt(node) + 1);
    const ahead = this.#addLink(road, from, to, points);
    if (!road.oneway) {
      const back = this.#addLink(road, to, from, reversed(points));
      ahead.back = back;
      back.back = ahead;
    }
    return ahead;
  }

  #addLink(road: Road, from: number, to: number, points: readonly number[]): { -readonly [K in keyof Link]: Link[K] } {
    let length = 0;
    for (let i = 2; i < points.length; i += 2) length += Math.hypot(points[i]! - points[i - 2]!, points[i + 1]! - points[i - 1]!);
    const [startX, startZ] = direction(points, 0);
    const [endX, endZ] = direction(points, points.length - 4);
    const speed = (road.speedLimit || (USUAL_SPEED[road.class] ?? SLOW_ROAD)) / 3.6;
    const link = {
      index: this.links.length, road, from, to, points, length, seconds: length / speed, startX, startZ, endX, endZ, back: null,
    };
    this.links.push(link);
    push(this.#leaving, from, link);
    push(this.#arriving, to, link);
    return link;
  }
}

function push(map: Map<number, Link[]>, node: number, link: Link): void {
  const list = map.get(node);
  if (list) list.push(link);
  else map.set(node, [link]);
}

function direction(points: readonly number[], at: number): [number, number] {
  const dx = points[at + 2]! - points[at]!, dz = points[at + 3]! - points[at + 1]!;
  const length = Math.hypot(dx, dz);
  return [dx / length, dz / length];
}

function reversed(points: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i]!, points[i + 1]!);
  return out;
}

export interface LinkPlace {
  readonly x: number;
  readonly z: number;
  /** Unit direction of travel. */
  readonly dx: number;
  readonly dz: number;
}

/** The place `along` metres from the start of a link. */
export function placeOn(link: Link, along: number): LinkPlace {
  const p = link.points;
  let left = Math.max(0, along);
  for (let i = 0; ; i += 2) {
    const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!;
    const length = Math.hypot(dx, dz);
    if (left > length && i + 5 < p.length) {
      left -= length;
      continue;
    }
    const t = Math.min(1, left / length);
    return { x: p[i]! + dx * t, z: p[i + 1]! + dz * t, dx: dx / length, dz: dz / length };
  }
}

/** Metres from the start of a link to its place closest to a point. */
export function alongLink(link: Link, x: number, z: number): number {
  const p = link.points;
  let best = Infinity, result = 0, walked = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2]! - p[i]!, dz = p[i + 3]! - p[i + 1]!;
    const length = Math.hypot(dx, dz);
    const t = Math.min(1, Math.max(0, ((x - p[i]!) * dx + (z - p[i + 1]!) * dz) / (length * length)));
    const distance = Math.hypot(x - p[i]! - dx * t, z - p[i + 1]! - dz * t);
    if (distance < best) {
      best = distance;
      result = walked + length * t;
    }
    walked += length;
  }
  return result;
}
