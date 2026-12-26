import type { Road } from '../../contracts/block';
import { RoadClass, isDrivable } from '../../contracts/block';
import { Path } from './markings';
import { distanceToSegment } from './polygon';

/** The strip between the two carriageways of one street, which the map has as two one-way roads. */
export interface MedianStrip {
  readonly road: Road;
  readonly path: Path;
  /** From the middle of the road to its left kerb. */
  readonly half: number;
  /** Along the path: metres from its start, and metres from kerb to kerb. */
  readonly samples: readonly { readonly s: number; readonly gap: number }[];
  /** True for one of the two roads, so that things in the middle stand there once. */
  readonly owner: boolean;
}

const STEP = 5;
const MIN_GAP = 0.7;
const MAX_GAP = 16;
const MIN_LENGTH = 8;
/** Cosine from which two roads run against each other. */
const OPPOSITE = -0.87;

export function isDivided(road: Road): boolean {
  return road.oneway && !road.roundabout && !road.unpaved && !road.tunnel && road.class <= RoadClass.Tertiary;
}

export function planMedians(roads: readonly Road[]): MedianStrip[] {
  const divided = roads.filter(isDivided), streets = roads.filter((r) => isDrivable(r.class));
  return divided.flatMap((road) => {
    const path = new Path(road.points);
    if (path.total < MIN_LENGTH) return [];
    const half = road.width / 2, others = divided.filter((o) => o !== road);
    const strips: MedianStrip[] = [];
    let samples: { s: number; gap: number }[] = [];
    let owner = true;
    const finish = (): void => {
      if (samples.length > 1 && samples.at(-1)!.s - samples[0]!.s >= MIN_LENGTH) strips.push({ road, path, half, samples, owner });
      samples = [];
    };
    const steps = Math.ceil(path.total / STEP);
    for (let i = 0; i <= steps; i++) {
      const s = (path.total * i) / steps;
      const found = gapAt(path, half, s, others);
      const middle = found && path.at(-half - found.gap / 2, s);
      // A street that crosses, or a turning lane, takes the place.
      if (!found || !middle || !isClear(streets, middle.x, middle.z, Math.min(0.3, found.gap / 2 - 0.05))) {
        finish();
        continue;
      }
      if (samples.length === 0) owner = roads.indexOf(road) < roads.indexOf(found.other);
      samples.push({ s, gap: found.gap });
    }
    finish();
    return strips;
  });
}

function gapAt(path: Path, half: number, s: number, others: readonly Road[]): { gap: number; other: Road } | null {
  const edge = path.at(-half, s), out = path.at(-half - 1, s);
  const lx = out.x - edge.x, lz = out.z - edge.z;
  let best: { gap: number; other: Road } | null = null;
  for (const other of others) {
    const p = other.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i]!, az = p[i + 1]!, dx = p[i + 2]! - ax, dz = p[i + 3]! - az, length = Math.hypot(dx, dz);
      const { distance, t } = distanceToSegment(edge.x, edge.z, ax, az, ax + dx, az + dz);
      const gap = distance - other.width / 2;
      if (gap > (best?.gap ?? MAX_GAP) || length < 0.05) continue;
      // Forward is to the right of left: (-lz, lx) turned back.
      const along = (dx * -lz + dz * lx) / length;
      const aside = (ax + dx * t - edge.x) * lx + (az + dz * t - edge.z) * lz;
      if (along > OPPOSITE || aside < distance * 0.9) continue;
      best = { gap, other };
    }
  }
  return best && best.gap >= MIN_GAP ? best : null;
}

function isClear(roads: readonly Road[], x: number, z: number, margin: number): boolean {
  return roads.every(({ points: p, width }) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (distanceToSegment(x, z, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!).distance < width / 2 + margin) return false;
    }
    return true;
  });
}
