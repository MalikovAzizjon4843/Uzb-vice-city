import type { GameContext, GameSystem } from './game';
import type { VehicleState } from './vehicle';
import type { WorldApi } from './world';

/** Owned by web/src/traffic: other cars, traffic lights and pedestrians around the player. */
export interface TrafficApi extends GameSystem {
  /** Cars that exist now, in no particular order. The objects change in place and are reused. */
  readonly cars: readonly TrafficCar[];
  /** Pedestrians that exist now. The objects change in place and are reused. */
  readonly walkers: readonly Walker[];
  /** False empties the streets at once, for a race. The lights keep working. */
  setActive(active: boolean): void;
  /** Returns the unsubscribe function. */
  onEvent(listener: (event: TrafficEvent) => void): () => void;
}

export type CreateTraffic = (
  ctx: GameContext,
  deps: { readonly world: WorldApi; readonly target: VehicleState },
) => TrafficApi;

/** World metres, compass heading in radians, m/s. */
export interface TrafficCar {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly speed: number;
}

export interface Walker {
  readonly x: number;
  readonly z: number;
}

export interface TrafficEvent {
  /** `crash` is between two other cars only. The player's own hits are read from VehicleState. */
  readonly kind: 'horn' | 'crash' | 'scream';
  readonly x: number;
  readonly z: number;
  /** 0..1 */
  readonly strength: number;
}
