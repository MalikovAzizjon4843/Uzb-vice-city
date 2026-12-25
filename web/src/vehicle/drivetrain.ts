import { clamp } from './math';
import type { EngineSpec } from './carSpec';

const RPM_PER_RAD = 60 / (2 * Math.PI);
const EFFICIENCY = 0.9;
/** Torque that a closed throttle takes from the wheels, N m at the engine. */
const ENGINE_BRAKE = 35;
/** With a slipping clutch the engine revs up to this before the car has caught up. */
const LAUNCH_RPM = 2600;

/** Engine and automatic gearbox. */
export class Drivetrain {
  gear = 1;
  rpm: number;
  #shiftLeft = 0;
  readonly #spec: EngineSpec;
  readonly #wheelRadius: number;

  constructor(spec: EngineSpec, wheelRadius: number) {
    this.#spec = spec;
    this.#wheelRadius = wheelRadius;
    this.rpm = spec.idleRpm;
  }

  reset(): void {
    this.gear = 1;
    this.rpm = this.#spec.idleRpm;
    this.#shiftLeft = 0;
  }

  /**
   * Returns the force on the driven wheels in N along the vehicle's forward axis.
   * Without throttle it is the drag of the engine, against the motion.
   */
  step(dt: number, throttle: number, speed: number, reverse: boolean): number {
    const { idleRpm, redlineRpm, shiftTime } = this.#spec;
    if (reverse) this.gear = -1;
    else if (this.gear < 1) this.gear = 1;
    else if (this.#shiftLeft <= 0) {
      const next = this.#chooseGear(throttle, speed);
      if (next !== this.gear) this.#shiftLeft = shiftTime;
      this.gear = next;
    }
    this.#shiftLeft = Math.max(0, this.#shiftLeft - dt);

    const ratio = this.#ratio(this.gear);
    const geared = this.#rpmAt(speed, ratio);
    const clutch = idleRpm + throttle * (LAUNCH_RPM - idleRpm);
    const target = Math.min(redlineRpm, Math.max(geared, clutch));
    this.rpm += (target - this.rpm) * Math.min(1, dt * 14);

    const lever = (ratio * EFFICIENCY) / this.#wheelRadius;
    if (throttle > 0) {
      if (this.#shiftLeft > 0 || geared >= redlineRpm) return 0;
      return Math.sign(ratio) * Math.abs(lever) * throttle * this.#torqueAt(Math.max(geared, clutch));
    }
    // Fades out near standstill, where the clutch opens.
    return -Math.sign(speed) * Math.abs(lever) * ENGINE_BRAKE * clamp((geared - idleRpm) / idleRpm, 0, 1);
  }

  #ratio(gear: number): number {
    const { gears, reverseGear, finalDrive } = this.#spec;
    return finalDrive * (gear < 0 ? -reverseGear : gears[gear - 1]!);
  }

  #rpmAt(speed: number, ratio: number): number {
    return Math.abs((speed / this.#wheelRadius) * ratio) * RPM_PER_RAD;
  }

  /** Shifts late under full throttle and early when cruising. */
  #chooseGear(throttle: number, speed: number): number {
    const { gears, shiftUpRpm } = this.#spec;
    const up = shiftUpRpm * (0.45 + 0.55 * throttle);
    const rpmIn = (gear: number): number => this.#rpmAt(speed, this.#ratio(gear));
    if (this.gear < gears.length && rpmIn(this.gear) > up) return this.gear + 1;
    if (this.gear > 1 && rpmIn(this.gear - 1) < up * 0.75) return this.gear - 1;
    return this.gear;
  }

  #torqueAt(rpm: number): number {
    const curve = this.#spec.torque;
    let [r0, t0] = curve[0]!;
    for (const [r1, t1] of curve) {
      if (rpm <= r1) return r1 === r0 ? t1 : t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
      r0 = r1;
      t0 = t1;
    }
    return t0;
  }
}
