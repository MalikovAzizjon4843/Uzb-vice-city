import type { Road } from '../contracts/block';
import { isDrivable } from '../contracts/block';
import type { BlockIndex } from '../contracts/geo';
import { blockOrigin, headingOf } from '../contracts/geo';
import { BLOCK_SIZE } from '../contracts/units';
import type { RoadHit } from '../contracts/world';
import { distanceToSegment } from './build/polygon';

const CELL = 64;
const SIDE = BLOCK_SIZE / CELL;

/** Drivable road segments of one block in a grid, for quick closest-road searches. */
export class RoadIndex {
  readonly #block: BlockIndex;
  readonly #cells: { readonly road: Road; readonly at: number }[][] = Array.from({ length: SIDE * SIDE }, () => []);

  constructor(block: BlockIndex, roads: readonly Road[]) {
    this.#block = { bx: block.bx, bz: block.bz };
    for (const road of roads) {
      if (!isDrivable(road.class)) continue;
      const p = road.points;
      for (let at = 0; at + 3 < p.length; at += 2) {
        this.#visit(p[at]!, p[at + 1]!, p[at + 2]!, p[at + 3]!, 0, (cell) => cell.push({ road, at }));
      }
    }
  }

  /** `x` and `z` in world metres. Null when nothing is closer than `maxDistance`. */
  nearest(x: number, z: number, maxDistance: number): RoadHit | null {
    const origin = blockOrigin(this.#block);
    const lx = x - origin.x, lz = z - origin.z;
    let best: { road: Road; at: number; t: number } | null = null;
    let distance = maxDistance;
    this.#visit(lx, lz, lx, lz, maxDistance, (cell) => {
      for (const { road, at } of cell) {
        const p = road.points;
        const d = distanceToSegment(lx, lz, p[at]!, p[at + 1]!, p[at + 2]!, p[at + 3]!);
        if (d.distance > distance || (best && d.distance === distance)) continue;
        distance = d.distance;
        best = { road, at, t: d.t };
      }
    });
    if (!best) return null;
    const { road, at, t } = best as { road: Road; at: number; t: number };
    const p = road.points;
    const dx = p[at + 2]! - p[at]!, dz = p[at + 3]! - p[at + 1]!;
    return {
      road,
      block: this.#block,
      x: origin.x + p[at]! + dx * t,
      z: origin.z + p[at + 1]! + dz * t,
      heading: headingOf(dx, dz),
      distance,
    };
  }

  #visit(
    ax: number, az: number, bx: number, bz: number, margin: number,
    visit: (cell: { road: Road; at: number }[]) => void,
  ): void {
    const clamp = (v: number): number => Math.min(SIDE - 1, Math.max(0, Math.floor(v / CELL)));
    const x1 = clamp(Math.max(ax, bx) + margin), z1 = clamp(Math.max(az, bz) + margin);
    for (let cz = clamp(Math.min(az, bz) - margin); cz <= z1; cz++) {
      for (let cx = clamp(Math.min(ax, bx) - margin); cx <= x1; cx++) visit(this.#cells[cz * SIDE + cx]!);
    }
  }
}
