import { blockOrigin, headingOf } from '../contracts/geo';
import type { SpawnPoint } from '../contracts/manifest';
import type { RoadHit, WorldApi } from '../contracts/world';

export type Placement = Pick<SpawnPoint, 'x' | 'z' | 'heading'>;

/** Steps along the road from the closest point, and how far they go, metres. */
const STEP = 5;
const REACH = 60;
/** Where to look for another road when the closest one has no room, metres. */
const DETOUR = 60;

/**
 * Finds room for the car on the closest road: first the right-hand lane, then the middle, then further
 * along. Narrow driveways run between walls, so the closest point alone is not always free.
 */
export function findReturn(
  nearestRoad: WorldApi['nearestRoad'],
  x: number,
  z: number,
  heading: number,
  maxDistance: number,
  isFree: (at: Placement) => boolean,
): Placement | null {
  const tried = new Set<RoadHit['road']>();
  const tryRoad = (hit: RoadHit | null): Placement | null => {
    if (!hit || tried.has(hit.road)) return null;
    tried.add(hit.road);
    for (const at of alongRoad(hit)) {
      const lane = placeOnRoad(at, heading);
      if (isFree(lane)) return lane;
      const middle = { x: at.x, z: at.z, heading: lane.heading };
      if (isFree(middle)) return middle;
    }
    return null;
  };

  const closest = tryRoad(nearestRoad(x, z, maxDistance));
  if (closest) return closest;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const found = tryRoad(nearestRoad(x + Math.sin(angle) * DETOUR, z + Math.cos(angle) * DETOUR, maxDistance));
    if (found) return found;
  }
  return null;
}

type RoadPoint = Pick<RoadHit, 'road' | 'x' | 'z' | 'heading'>;

/** The hit itself, then points of the same road further and further from it, on both sides. */
export function alongRoad(hit: RoadHit): RoadPoint[] {
  const { road } = hit;
  const origin = blockOrigin(hit.block);
  const found: (RoadPoint & { readonly away: number })[] = [];
  const p = road.points;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = origin.x + p[i]!;
    const az = origin.z + p[i + 1]!;
    const dx = origin.x + p[i + 2]! - ax;
    const dz = origin.z + p[i + 3]! - az;
    const length = Math.hypot(dx, dz);
    if (length === 0) continue;
    const heading = headingOf(dx, dz);
    for (let d = Math.min(STEP, length) / 2; d < length; d += STEP) {
      const x = ax + (dx * d) / length;
      const z = az + (dz * d) / length;
      const away = Math.hypot(x - hit.x, z - hit.z);
      if (away <= REACH) found.push({ road, x, z, heading, away });
    }
  }
  return [hit, ...found.sort((a, b) => a.away - b.away)];
}

/** Where a car goes back on the road: in the right-hand lane, facing as it did if the road allows it. */
export function placeOnRoad(hit: RoadPoint, carHeading: number): Placement {
  const { road, x, z } = hit;
  const against = Math.cos(carHeading - hit.heading) < 0;
  const forwardX = Math.sin(hit.heading);
  const forwardZ = -Math.cos(hit.heading);
  const sign = against && !road.oneway ? -1 : 1;
  const side = road.oneway ? 0 : (road.width / 4) * sign;
  return {
    x: x - forwardZ * side,
    z: z + forwardX * side,
    heading: headingOf(forwardX * sign, forwardZ * sign),
  };
}
