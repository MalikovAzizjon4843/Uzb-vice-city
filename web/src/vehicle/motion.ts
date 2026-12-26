import type { WorldApi } from '../contracts/world';
import { Surface } from '../contracts/world';
import { hasPavement } from '../world/build/ground';
import { clamp } from './math';

// What the eye sees of the springs, the indicators and the kerbs. Nothing here changes how the car drives.

/** Lean per m/s² of acceleration, radians, and the most that counts. */
const ROLL = 0.0062;
const PITCH = 0.0042;
const MOST = 11;
/** Own frequency of the body on its springs, rad/s, and how fast it calms down. */
const OMEGA = 10.5;
const DAMPING = 0.5;
const LONGEST_STEP = 1 / 90;

/** One value on a spring. */
class Spring {
  value = 0;
  #speed = 0;

  step(target: number, dt: number): void {
    this.#speed += (OMEGA * OMEGA * (target - this.value) - 2 * DAMPING * OMEGA * this.#speed) * dt;
    this.value += this.#speed * dt;
  }

  kick(speed: number): void {
    this.#speed += speed;
  }

  reset(): void {
    this.value = this.#speed = 0;
  }
}

/** The body leans out of a bend, dives when the car brakes and rocks when a wheel climbs a kerb. */
export class BodyMotion {
  readonly #pitch = new Spring();
  readonly #roll = new Spring();
  readonly #heave = new Spring();
  /** For each wheel, seconds since it met a kerb. */
  readonly #since = [9, 9, 9, 9];
  readonly #hop = [0, 0, 0, 0];

  /** Radians, positive with the nose up. */
  get pitch(): number {
    return this.#pitch.value;
  }
  /** Radians, positive with the right side up. */
  get roll(): number {
    return this.#roll.value;
  }
  /** Metres. */
  get heave(): number {
    return this.#heave.value;
  }

  /** Accelerations in m/s²: to the right, and forward. */
  update(dt: number, right: number, forward: number): void {
    const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) / LONGEST_STEP));
    const h = Math.min(dt, 0.1) / steps;
    for (let i = 0; i < steps; i++) {
      this.#roll.step(clamp(right, -MOST, MOST) * ROLL, h);
      this.#pitch.step(clamp(forward, -MOST, MOST) * PITCH, h);
      this.#heave.step(0, h);
    }
    for (let i = 0; i < 4; i++) this.#since[i]! += dt;
  }

  /** `wheel` as in CarPhysics.wheels: front left, front right, rear left, rear right. */
  bump(wheel: number, strength: number): void {
    this.#since[wheel] = 0;
    this.#hop[wheel] = 0.05 + 0.04 * strength;
    this.#heave.kick(0.32 * strength);
    this.#pitch.kick((wheel < 2 ? 0.28 : -0.28) * strength);
    this.#roll.kick((wheel % 2 === 1 ? 0.34 : -0.34) * strength);
  }

  /** How far a wheel is lifted by a kerb it is rolling over, metres. */
  lift(wheel: number): number {
    const t = this.#since[wheel]! / 0.16;
    return t < 1 ? this.#hop[wheel]! * Math.sin(Math.PI * t) : 0;
  }

  reset(): void {
    this.#pitch.reset();
    this.#roll.reset();
    this.#heave.reset();
    this.#since.fill(9);
  }
}

/** Steering angle that means a turn, radians, and how long it has to last. */
const TURN_ANGLE = 0.13;
const TURN_AFTER = 0.15;
const STRAIGHT_ANGLE = 0.045;
const STRAIGHT_AFTER = 0.7;
/** Faster than this nobody turns at a corner, m/s. */
const TURN_SPEED = 15;
const BLINK = 0.8;
const BLINK_ON = 0.45;

/** Indicators without a key of their own: they come on when the driver turns and go out on the straight. */
export class TurnSignal {
  #side = 0;
  #held = 0;
  #straight = 0;
  #phase = 0;

  update(dt: number, steer: number, speed: number): void {
    const side = Math.abs(steer) > TURN_ANGLE && Math.abs(speed) < TURN_SPEED && Math.abs(speed) > 0.5 ? Math.sign(steer) : 0;
    this.#held = side !== 0 && side !== this.#side ? this.#held + dt : 0;
    if (this.#held > TURN_AFTER) {
      this.#side = side;
      this.#phase = this.#held = 0;
    }
    this.#straight = Math.abs(steer) < STRAIGHT_ANGLE ? this.#straight + dt : 0;
    if (this.#straight > STRAIGHT_AFTER || Math.abs(speed) >= TURN_SPEED) this.#side = 0;
    this.#phase = (this.#phase + dt) % BLINK;
  }

  /** Whether the lamps of a side shine right now: -1 left, 1 right. */
  shines(side: -1 | 1): boolean {
    return this.#side === side && this.#phase < BLINK_ON;
  }

  reset(): void {
    this.#side = this.#held = this.#straight = 0;
  }
}

/** Slower than this a wheel climbs without a jolt, m/s. */
const KERB_SPEED = 0.8;
/** Seconds until the same wheel can meet the next kerb. */
const KERB_PAUSE = 0.35;
/** The picture of the surface has squares of a metre, so the line is only known this well. */
const KERB_NEAR = 1.3;

/** Notices when a wheel rolls from a carriageway onto a pavement or back. */
export class KerbSense {
  readonly #world: Pick<WorldApi, 'surfaceAt' | 'nearestRoad'>;
  readonly #onRoad: (boolean | null)[] = [null, null, null, null];
  readonly #wait = [0, 0, 0, 0];

  constructor(world: Pick<WorldApi, 'surfaceAt' | 'nearestRoad'>) {
    this.#world = world;
  }

  /** Once per step and wheel. Returns the strength of the jolt, 0..1. */
  step(wheel: number, x: number, z: number, speed: number, dt: number): number {
    this.#wait[wheel] = Math.max(0, this.#wait[wheel]! - dt);
    const onRoad = this.#world.surfaceAt(x, z) === Surface.Asphalt;
    const before = this.#onRoad[wheel];
    this.#onRoad[wheel] = onRoad;
    if (before === null || before === onRoad || this.#wait[wheel]! > 0 || Math.abs(speed) < KERB_SPEED) return 0;
    if (!this.#isKerb(x, z)) return 0;
    this.#wait[wheel] = KERB_PAUSE;
    return clamp(Math.abs(speed) / 13, 0.25, 1);
  }

  reset(): void {
    this.#onRoad.fill(null);
  }

  #isKerb(x: number, z: number): boolean {
    const hit = this.#world.nearestRoad(x, z, 25);
    return hit !== null && hasPavement(hit.road) && Math.abs(hit.distance - hit.road.width / 2) < KERB_NEAR;
  }
}
