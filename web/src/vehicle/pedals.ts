import type { DriveInput } from '../contracts/vehicle';
import { clamp } from './math';

/** Slower than this counts as standing, m/s. */
const STANDING = 0.6;
/** How long the car stands on the brake before it goes into reverse, seconds. */
const REVERSE_DELAY = 0.2;

export interface PedalState {
  /** 0..1 to the engine. */
  readonly drive: number;
  /** 0..1 to the brakes. */
  readonly brake: number;
  readonly reverse: boolean;
}

/** Two pedals for both directions: the pedal against the motion brakes, then drives the other way. */
export class Pedals {
  #reverse = false;
  #standing = 0;

  reset(): void {
    this.#reverse = false;
    this.#standing = 0;
  }

  step(dt: number, input: DriveInput, speed: number): PedalState {
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const standing = Math.abs(speed) < STANDING;

    this.#standing = standing && brake > 0 && throttle === 0 ? this.#standing + dt : 0;
    if (this.#standing > REVERSE_DELAY) this.#reverse = true;
    if (throttle > 0 && speed > -STANDING) this.#reverse = false;

    if (standing && throttle === 0 && brake === 0) return { drive: 0, brake: 1, reverse: this.#reverse };
    return this.#reverse
      ? { drive: brake, brake: throttle, reverse: true }
      : { drive: throttle, brake, reverse: false };
  }
}
