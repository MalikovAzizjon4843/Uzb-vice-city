/** Longest frame that is simulated in full. After a longer stall the game slows down instead of freezing. */
const MAX_STEPS_PER_FRAME = 5;

/** Turns variable frame times into whole simulation steps. */
export class FixedStepClock {
  #accumulator = 0;
  readonly #dt: number;

  constructor(dt: number) {
    this.#dt = dt;
  }

  /** Returns how many steps to run now. */
  advance(frameDt: number): number {
    this.#accumulator += frameDt;
    // The epsilon keeps rounding from dropping a step on displays that run at exactly 1/dt Hz.
    const due = Math.floor(this.#accumulator / this.#dt + 1e-6);
    const steps = Math.min(due, MAX_STEPS_PER_FRAME);
    this.#accumulator = due > steps ? 0 : Math.max(0, this.#accumulator - steps * this.#dt);
    return steps;
  }

  /** Position between the last two steps, in [0, 1). */
  get alpha(): number {
    return Math.min(this.#accumulator / this.#dt, 0.999999);
  }
}
