import type { Quaternion, Vector3 } from 'three';
import type { GameContext, GameSystem } from './game';
import type { SpawnPoint } from './manifest';
import type { WorldApi } from './world';

/** Owned by web/src/vehicle. In vehicle space forward is -Z, right is +X, up is +Y. */
export interface VehicleApi extends GameSystem {
  /** Same object for the whole life of the vehicle, changed in place every frame. */
  readonly state: VehicleState;
  /** Puts the car on its wheels at rest. */
  reset(at: Pick<SpawnPoint, 'x' | 'z' | 'heading'>): void;
  /**
   * Swaps the car where it stands, at rest. Counts as a reset. An unknown id gives the default car.
   * The ids are in web/src/vehicle/cars.ts. `paint` is an id from paints.ts; without it the car has its own colour. The
   * same car in another colour is only painted and goes on driving.
   */
  setCar(carId: string, paint?: string): void;
  /** While held the car stands on its brakes and ignores the player, for example before a race. */
  hold(held: boolean): void;
  /** Replaces the player's controls, for example with a bot. */
  setInput(source: DriveInputSource): void;
}

export type CreateVehicle = (
  ctx: GameContext,
  deps: { readonly world: WorldApi; readonly spawn: SpawnPoint; readonly carId?: string | undefined },
) => Promise<VehicleApi>;

export interface VehicleState {
  /**
   * Interpolated pose for this frame. Camera, HUD and world read these, never the physics body.
   * The position is on the road under the middle of the car, so y is about 0 while driving.
   */
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  /** World-space velocity, m/s. */
  readonly velocity: Vector3;
  /** Along the vehicle's forward axis, m/s. Negative in reverse. */
  readonly speed: number;
  /** Compass heading, radians. */
  readonly heading: number;
  /** -1 reverse, 0 neutral, 1 and up forward. */
  readonly gear: number;
  readonly rpm: number;
  /** Current front wheel angle, radians, positive to the right. */
  readonly steerAngle: number;
  readonly wheelsOnGround: number;
  /**
   * Grows by one each time the car is put somewhere instead of driving there. Position and velocity jump
   * in that moment, so whatever follows them has to start again.
   */
  readonly resets: number;
  /** Where the bonnet camera sits, in vehicle space. Changes with the car and shakes with its body. */
  readonly bonnetView: Vector3;
  /** Middle of the roof, in vehicle space. Changes with the car and leans with its body. */
  readonly roofTop: Vector3;
  /** Grows by one each time a wheel jolts over a kerb. `bumpStrength` is how hard the last time, 0..1. */
  readonly bumps: number;
  readonly bumpStrength: number;
}

/** Sampled once per simulation step. */
export interface DriveInput {
  /** 0..1 */
  readonly throttle: number;
  /** 0..1. The vehicle turns it into reverse when standing. */
  readonly brake: number;
  /** -1 full left, 1 full right. */
  readonly steer: number;
  readonly handbrake: boolean;
}

export interface DriveInputSource {
  sample(): DriveInput;
}
