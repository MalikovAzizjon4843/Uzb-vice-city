import type { BlockData, Road } from '../../contracts/block';
import { AreaKind, RoadClass, isDrivable } from '../../contracts/block';
import { headingOf, headingToYaw, signedArea } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import { DITCH, hasDitch, hasPavement, isFootway } from './ground';
import { Path } from './markings';
import type { MedianStrip } from './medians';
import { isDivided } from './medians';
import { PropKind } from './payload';
import { distanceToSegment, hash01 } from './polygon';

/** What stands beside streets and is not in the map: lamps, trees, benches and low fences. */

export type Placed = readonly [x: number, z: number, yaw: number, scale: number];

/** From the kerb. People walk 1.6 m from it. */
const LAMP_OFFSET = 0.55;
const BENCH_OFFSET = 2.3;
const TREE_OFFSET = DITCH.to + 1;
/** The lamp hangs this far in front of its post. */
export const LAMP_ARM = 1.6;
const LAMP_SPACING = 34;
const TREE_SPACING = 11;
const BENCH_SPACING = 58;
/** Length of one piece of fence. */
export const FENCE_LENGTH = 2.5;
const MIN_FENCED_PARK = 1200;
const MAX_FENCES = 260;
/** Two-way streets wider than this have lamps on both sides. */
const WIDE = 10;
/** The streets of the next block are not known, so nothing stands this close to its border. */
const BORDER = 5;

export interface Places {
  /** False on a building and on water. */
  isOpen(x: number, z: number): boolean;
  /** Takes the place, or says that something else stands closer than `radius`. */
  claim(x: number, z: number, radius: number): boolean;
  put(kind: PropKind, at: Placed): void;
}

/** Road segments in a grid, to find quickly how far the next carriageway or footpath is. */
export class RoadGrid {
  readonly #cells: number[][] = Array.from({ length: SIDE * SIDE }, () => []);

  constructor(roads: readonly Road[]) {
    for (const { points: p, width } of roads) {
      const half = width / 2;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const reach = half + REACH;
        for (const cell of this.#around(Math.min(p[i]!, p[i + 2]!) - reach, Math.min(p[i + 1]!, p[i + 3]!) - reach, Math.max(p[i]!, p[i + 2]!) + reach, Math.max(p[i + 1]!, p[i + 3]!) + reach)) {
          cell.push(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!, half);
        }
      }
    }
  }

  /** Metres to the closest edge, negative on a road. Up to REACH. */
  clearance(x: number, z: number): number {
    let best = REACH;
    const cell = this.#cells[clampCell(z) * SIDE + clampCell(x)]!;
    for (let i = 0; i < cell.length; i += 5) {
      best = Math.min(best, distanceToSegment(x, z, cell[i]!, cell[i + 1]!, cell[i + 2]!, cell[i + 3]!).distance - cell[i + 4]!);
    }
    return best;
  }

  *#around(x0: number, z0: number, x1: number, z1: number): Generator<number[]> {
    for (let row = clampCell(z0); row <= clampCell(z1); row++) {
      for (let column = clampCell(x0); column <= clampCell(x1); column++) yield this.#cells[row * SIDE + column]!;
    }
  }
}
const CELL = 32;
const SIDE = BLOCK_SIZE / CELL;
const REACH = 8;
const clampCell = (v: number): number => Math.min(SIDE - 1, Math.max(0, Math.floor(v / CELL)));

export function furnish(block: BlockData, medians: readonly MedianStrip[], places: Places): void {
  const drivable = new RoadGrid(block.roads.filter((r) => isDrivable(r.class)));
  const footways = new RoadGrid(block.roads.filter(isFootway));
  const isInside = (x: number, z: number): boolean => x > BORDER && z > BORDER && x < BLOCK_SIZE - BORDER && z < BLOCK_SIZE - BORDER;
  const isOpen = (x: number, z: number, radius: number): boolean =>
    [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]].every(([dx, dz]) => places.isOpen(x + dx!, z + dz!));
  const isFree = (x: number, z: number, radius: number, fromRoad: number, fromPath: number): boolean =>
    isInside(x, z) && drivable.clearance(x, z) >= fromRoad && footways.clearance(x, z) >= fromPath && isOpen(x, z, radius);

  const hasMedian = new Set(medians.map((m) => m.road));
  block.roads.forEach((road, r) => {
    if (!hasPavement(road)) return;
    const path = new Path(road.points);
    const half = road.width / 2;
    const random = (i: number, what: number): number => hash01(Math.round(road.points[0]! * 32) + i * 131, Math.round(road.points[1]! * 32) + r, what);
    /** Every `spacing` metres on one side: the place, and the yaw of something that looks at the street. */
    const row = (side: 1 | -1, offset: number, spacing: number, phase: number, visit: (x: number, z: number, yaw: number, i: number) => void): void => {
      const count = Math.floor(path.total / spacing + 1 - phase);
      for (let i = 0; i < count; i++) {
        const s = Math.min(path.total - 0.5, (i + phase) * spacing);
        if (s < 0.5) continue;
        const { x, z } = path.at(side * (half + offset), s), middle = path.at(0, s);
        visit(x, z, headingToYaw(headingOf(middle.x - x, middle.z - z)), i);
      }
    };

    const sides = isDivided(road) && hasMedian.has(road) ? ([1] as const) : ([1, -1] as const);
    const lit = road.oneway || road.width <= WIDE ? ([1] as const) : ([1, -1] as const);
    lit.forEach((side, k) =>
      row(side, LAMP_OFFSET, LAMP_SPACING, k === 0 ? 0.5 : 0, (x, z, yaw) => {
        if (isFree(x, z, 0.4, LAMP_OFFSET - 0.1, 0.3) && places.claim(x, z, 9)) places.put(PropKind.StreetLamp, [x, z, yaw, 1]);
      }),
    );
    if (road.class === RoadClass.Motorway) return;

    // One kind of tree along a street. Planes are what Uzbek cities are known for.
    const kind = streetTree(road);
    for (const side of sides) {
      row(side, TREE_OFFSET, TREE_SPACING, 0.5, (x, z, yaw, i) => {
        if (random(i, 11 + side) < 0.3) return;
        const slip = (random(i, 21 + side) - 0.5) * 3;
        const tx = x + Math.cos(yaw) * slip, tz = z - Math.sin(yaw) * slip;
        // Behind the ditches of other streets too, and not with its crown in a wall.
        if (!isFree(tx, tz, 2.2, TREE_OFFSET - 0.4, 0.9) || !places.claim(tx, tz, 4)) return;
        places.put(kind, [tx, tz, random(i, 31) * 6.28, (0.72 + 0.4 * random(i, 41 + side)) * (road.class > RoadClass.Tertiary ? 0.8 : 1)]);
      });
      if (road.class > RoadClass.Tertiary) continue;
      row(side, BENCH_OFFSET, BENCH_SPACING, 0.3, (x, z, yaw) => {
        if (isFree(x, z, 0.8, BENCH_OFFSET - 0.1, 1) && places.claim(x, z, 1.2)) places.put(PropKind.Bench, [x, z, yaw, 1]);
      });
    }
  });

  for (const strip of medians) if (strip.owner) furnishMedian(strip, isFree, places);
  fenceParks(block, isFree, places);
}

function streetTree(road: Road): PropKind {
  let seed = 7;
  for (let i = 0; i < road.name.length; i++) seed = Math.imul(seed, 31) + road.name.charCodeAt(i);
  const pick = hash01(seed, 3);
  if (road.class > RoadClass.Tertiary) return pick < 0.55 ? PropKind.Tree : pick < 0.8 ? PropKind.Plane : PropKind.Poplar;
  return pick < 0.65 || !hasDitch(road) ? PropKind.Plane : pick < 0.85 ? PropKind.Tree : PropKind.Poplar;
}

type IsFree = (x: number, z: number, radius: number, fromRoad: number, fromPath: number) => boolean;

/** Trees in the middle of a wide strip, a fence in a narrow one. */
function furnishMedian({ path, half, samples, road }: MedianStrip, isFree: IsFree, places: Places): void {
  const from = samples[0]!.s, to = samples.at(-1)!.s;
  const gapAt = (s: number): number => {
    const i = Math.max(1, samples.findIndex((p) => p.s >= s));
    const a = samples[i - 1]!, b = samples[i]!;
    return a.gap + ((b.gap - a.gap) * (s - a.s)) / (b.s - a.s || 1);
  };
  const kind = hash01(Math.round(road.points[0]! * 32), 9) < 0.5 ? PropKind.Spruce : PropKind.Tree;
  for (let s = from + 6; s < to - 4; s += 12) {
    const gap = gapAt(s);
    const { x, z } = path.at(-half - gap / 2, s);
    if (gap < 3 || !isFree(x, z, 0.5, 1.3, 0.9) || !places.claim(x, z, 4)) continue;
    places.put(kind, [x, z, hash01(Math.round(s), 7) * 6.28, 0.7 + 0.25 * hash01(Math.round(s), 8)]);
  }
  for (let s = from + 3; s + FENCE_LENGTH < to - 3; s += FENCE_LENGTH) {
    const gap = gapAt(s + FENCE_LENGTH / 2);
    if (gap >= 3) continue;
    putFence(path.at(-half - gap / 2, s), path.at(-half - gapAt(s + FENCE_LENGTH) / 2, s + FENCE_LENGTH), 0.3, isFree, places);
  }
}

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** True if there was room. */
function putFence(a: Spot, b: Spot, fromRoad: number, isFree: IsFree, places: Places): boolean {
  if (![a, b].every((p) => isFree(p.x, p.z, 0.3, fromRoad, 0.5))) return false;
  const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
  if (!isFree(x, z, 0.3, fromRoad, 0.5)) return false;
  // Along +X of the model.
  places.put(PropKind.Fence, [x, z, -Math.atan2(b.z - a.z, b.x - a.x), Math.hypot(b.x - a.x, b.z - a.z) / FENCE_LENGTH]);
  return true;
}

/** Along the edges of big parks, open where paths and streets lead in. */
function fenceParks(block: BlockData, isFree: IsFree, places: Places): void {
  let left = MAX_FENCES;
  for (const area of block.areas) {
    const ring = area.rings[0]!;
    if (area.kind !== AreaKind.Park || Math.abs(signedArea(ring)) < MIN_FENCED_PARK) continue;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const ax = ring[i]!, az = ring[i + 1]!, dx = ring[j]! - ax, dz = ring[j + 1]! - az, length = Math.hypot(dx, dz);
      const count = Math.floor(length / FENCE_LENGTH);
      if (count < 2) continue;
      const step = length / count;
      // Inside is on the left.
      const nx = (dz / length) * 0.4, nz = (-dx / length) * 0.4;
      const at = (s: number): Spot => ({ x: ax + (dx * s) / length + nx, z: az + (dz * s) / length + nz });
      for (let k = 0; k < count && left > 0; k++) if (putFence(at(k * step), at((k + 1) * step), 3.6, isFree, places)) left--;
    }
  }
}
