import { impactStrength } from '../audio/mix';
import type { RideOrder, RideReport } from '../contracts/taxi';
import type { VehicleState } from '../contracts/vehicle';

/** Two hits closer together than this are one, seconds. */
const HIT_PAUSE = 1;
/** Weaker ones are kerbs and bumps. */
const MIN_HIT = 0.12;
/** m/s² that a passenger finds rough. Tyres reach about 11 on a dry road. */
const ROUGH = 7;
const SMOOTHING_RATE = 8;
/** km/h over the limit before a passenger says something. */
const TOLERANCE = 10;

export type CarMotion = Pick<VehicleState, 'speed' | 'heading' | 'velocity' | 'resets'>;

/** Watches how the passenger is driven. */
export class RideMeter {
  seconds = 0;
  #hits = 0;
  #harsh = 0;
  #speeding = 0;
  #sinceHit = HIT_PAUSE;
  #resets: number;
  #vx: number;
  #vz: number;
  #speed: number;
  #heading: number;
  #along = 0;
  #aside = 0;

  constructor({ speed, heading, velocity, resets }: CarMotion) {
    this.#resets = resets;
    this.#vx = velocity.x;
    this.#vz = velocity.z;
    this.#speed = speed;
    this.#heading = heading;
  }

  /** `dt` is simulated time. `speedLimit` in km/h, 0 when unknown. */
  update(dt: number, car: CarMotion, speedLimit: number): void {
    this.seconds += dt;
    this.#sinceHit += dt;
    const { x, z } = car.velocity;
    const jumped = car.resets !== this.#resets;
    const strength = jumped ? 0 : impactStrength(Math.hypot(x - this.#vx, z - this.#vz), dt);
    if (strength > MIN_HIT) {
      if (this.#sinceHit > HIT_PAUSE) this.#hits++;
      this.#sinceHit = 0;
    }
    if (jumped || strength > 0) {
      this.#along = this.#aside = 0;
    } else {
      const turned = car.heading - this.#heading;
      const turn = Math.atan2(Math.sin(turned), Math.cos(turned));
      const mix = 1 - Math.exp(-SMOOTHING_RATE * dt);
      this.#along += ((car.speed - this.#speed) / dt - this.#along) * mix;
      this.#aside += ((car.speed * turn) / dt - this.#aside) * mix;
    }
    if (Math.hypot(this.#along, this.#aside) > ROUGH) this.#harsh += dt;
    if (speedLimit > 0 && Math.abs(car.speed) * 3.6 > speedLimit + TOLERANCE) this.#speeding += dt;
    this.#resets = car.resets;
    this.#vx = x;
    this.#vz = z;
    this.#speed = car.speed;
    this.#heading = car.heading;
  }

  report(order: RideOrder, outcome: RideReport['outcome']): RideReport {
    return {
      order,
      outcome,
      seconds: Math.round(this.seconds),
      hits: this.#hits,
      harshSeconds: Math.round(this.#harsh),
      speedingSeconds: Math.round(this.#speeding),
    };
  }
}
