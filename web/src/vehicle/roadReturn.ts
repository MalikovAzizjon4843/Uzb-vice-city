import { headingOf } from '../contracts/geo';
import type { SpawnPoint } from '../contracts/manifest';
import type { RoadHit } from '../contracts/world';

export type Placement = Pick<SpawnPoint, 'x' | 'z' | 'heading'>;

/** Where a car goes back on the road: in the right-hand lane, facing as it did if the road allows it. */
export function placeOnRoad(hit: RoadHit, carHeading: number): Placement {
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
