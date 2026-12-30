import type { BlockData } from '../../contracts/block';
import { RoadClass, isDrivable } from '../../contracts/block';
import { headingOf, headingToYaw } from '../../contracts/geo';
import { BLOCK_SIZE } from '../../contracts/units';
import { DITCH, hasPavement, isFootway } from './ground';
import { Path } from './markings';
import type { MedianStrip } from './medians';
import { isDivided } from './medians';
import type { PropBatch } from './payload';
import { hash01 } from './polygon';
import { RoadGrid } from './streetside';

/** Bushes and flower beds beside streets, which only the Ultra level shows. They have no colliders. */

/** Must be those of FloraKind in plants/species.ts, which the worker does not load. */
export const BUSH = 100;
export const FLOWERS = 101;

export interface FloraBatch {
  readonly kind: number;
  /** x, z, yaw, scale for each. */
  readonly items: Float32Array<ArrayBuffer>;
}

/** Behind the ditch, and behind the row of trees. */
const FRONT = DITCH.to + 0.75;
const BACK = DITCH.to + 1.75;
const BORDER = 3;
const MAX_ITEMS = 1400;

export function buildFlora(block: BlockData, isOpen: (x: number, z: number) => boolean, medians: readonly MedianStrip[], props: readonly PropBatch[]): FloraBatch[] {
  const streets = new RoadGrid(block.roads.filter((r) => isDrivable(r.class))), footways = new RoadGrid(block.roads.filter(isFootway));
  const taken = new Set<number>();
  const cellOf = (x: number, z: number): number => Math.floor(x) * 1000 + Math.floor(z);
  for (const { items } of props) {
    for (let i = 0; i < items.length; i += 4) {
      for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) taken.add(cellOf(items[i]! + dx, items[i + 1]! + dz));
    }
  }
  const out = new Map<number, number[]>([[BUSH, []], [FLOWERS, []]]);
  const put = (kind: number, x: number, z: number, yaw: number, scale: number, fromRoad: number): void => {
    if (x < BORDER || z < BORDER || x > BLOCK_SIZE - BORDER || z > BLOCK_SIZE - BORDER) return;
    if (taken.has(cellOf(x, z)) || streets.clearance(x, z) < fromRoad || footways.clearance(x, z) < 0.9) return;
    if (![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => isOpen(x + dx!, z + dz!))) return;
    taken.add(cellOf(x, z));
    const list = out.get(kind)!;
    if (list.length < MAX_ITEMS * 4) list.push(x, z, yaw, scale);
  };

  const hasMedian = new Set(medians.map((m) => m.road));
  block.roads.forEach((road, r) => {
    if (!hasPavement(road) || road.class <= RoadClass.Trunk) return;
    const path = new Path(road.points), half = road.width / 2;
    const seed = Math.round(road.points[0]! * 32) + r;
    const sides = isDivided(road) && hasMedian.has(road) ? [1] : [1, -1];
    for (const side of sides) {
      for (let s = 2; s < path.total - 2; s += 1.35) {
        const i = Math.round(s / 1.35), stretch = Math.floor(s / 19), what = hash01(seed, stretch, side + 3);
        const isBed = what < 0.3 && road.class <= RoadClass.Tertiary;
        if (what > 0.68 || (isBed && i % 2 === 1)) continue;
        // Gaps between the stretches.
        if (s - stretch * 19 > 15.5) continue;
        const { x, z } = path.at(side * (half + (isBed ? FRONT : BACK)), s), middle = path.at(0, s);
        const yaw = headingToYaw(headingOf(middle.x - x, middle.z - z));
        if (isBed) put(FLOWERS, x, z, yaw, 0.92 + 0.12 * hash01(seed, i, 1), FRONT - 0.3);
        else put(BUSH, x, z, hash01(seed, i, 2) * 6.28, 0.75 + 0.4 * hash01(seed, i, 3), BACK - 0.35);
      }
    }
  });

  for (const { path, half, samples, owner } of medians) {
    if (!owner) continue;
    for (let i = 0; i + 1 < samples.length; i++) {
      const a = samples[i]!, b = samples[i + 1]!;
      if (Math.min(a.gap, b.gap) < 2.4) continue;
      for (let k = 0; k < 2; k++) {
        const t = (k + 0.5) / 2, s = a.s + (b.s - a.s) * t, gap = a.gap + (b.gap - a.gap) * t;
        const { x, z } = path.at(-half - gap / 2, s), ahead = path.at(-half - gap / 2, s + 0.5);
        const bush = hash01(Math.round(s * 4), Math.floor(s / 24)) < 0.35;
        // Beds lie along the street.
        put(bush ? BUSH : FLOWERS, x, z, -Math.atan2(ahead.z - z, ahead.x - x), bush ? 0.75 : 0.95, 0.85);
      }
    }
  }
  return [...out].filter(([, list]) => list.length > 0).map(([kind, list]) => ({ kind, items: new Float32Array(list) }));
}
