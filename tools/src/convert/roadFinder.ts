import { headingOf } from '@game/web/contracts/geo';
import type { Point } from './geometry';
import { boxOf, SpatialIndex, toUnits } from './geometry';
import type { RoadPiece } from './roads';

export interface NearestRoad {
  readonly road: RoadPiece;
  readonly at: Point;
  /** Direction of the road from its first point to its last. */
  readonly heading: number;
  /** Metres. */
  readonly distance: number;
}

export class RoadFinder {
  readonly #index = new SpatialIndex<{ road: RoadPiece; a: Point; b: Point }>();

  constructor(pieces: readonly RoadPiece[]) {
    for (const road of pieces) {
      for (let i = 1; i < road.line.length; i++) {
        const a = road.line[i - 1]!;
        const b = road.line[i]!;
        this.#index.add(boxOf([[a, b]]), { road, a, b });
      }
    }
  }

  nearest(p: Point, maxDistance: number, accept: (road: RoadPiece) => boolean): NearestRoad | undefined {
    const reach = toUnits(maxDistance);
    let best: NearestRoad | undefined;
    for (const { road, a, b } of this.#index.query({
      x0: p.x - reach,
      y0: p.y - reach,
      x1: p.x + reach,
      y1: p.y + reach,
    })) {
      if (!accept(road)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
      const at = { x: Math.round(a.x + dx * t), y: Math.round(a.y + dy * t) };
      const distance = Math.hypot(at.x - p.x, at.y - p.y) / toUnits(1);
      if (distance <= maxDistance && (!best || distance < best.distance)) {
        best = { road, at, heading: headingOf(dx, dy), distance };
      }
    }
    return best;
  }
}
