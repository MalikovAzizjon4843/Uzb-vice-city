import { headingOf } from '../contracts/geo';
import type { RaceRoute } from '../contracts/race';

const VALUES = 3;

/** Where the player is on the route. The server decides about gates; this only draws and warns. */
export class Track {
  readonly route: RaceRoute;
  readonly count: number;
  /** Closed line for the minimap: x, z of each point and the first one again. */
  readonly outline: readonly number[];
  #near = 0;

  constructor(route: RaceRoute) {
    this.route = route;
    this.count = route.line.length / VALUES;
    const outline: number[] = [];
    for (let i = 0; i <= this.count; i++) outline.push(this.x(i), this.z(i));
    this.outline = outline;
  }

  x(i: number): number {
    return this.route.line[(i % this.count) * VALUES]!;
  }

  z(i: number): number {
    return this.route.line[(i % this.count) * VALUES + 1]!;
  }

  /** Direction of the race at the point of the line that is closest to a place, and how far that is. */
  nearest(x: number, z: number): { readonly heading: number; readonly distance: number } {
    let distance = Infinity;
    let best = 0;
    // The line can pass the same street twice, so points close to the last answer win unless they are far off.
    const search = (from: number, to: number): void => {
      for (let k = from; k <= to; k++) {
        const i = (k + this.count) % this.count;
        const d = Math.hypot(this.x(i) - x, this.z(i) - z);
        if (d >= distance) continue;
        distance = d;
        best = i;
      }
    };
    const reach = Math.min(20, this.count >> 1);
    search(this.#near - reach, this.#near + reach);
    if (distance > 40) search(0, this.count - 1);
    this.#near = best;
    return { heading: headingOf(this.x(best + 1) - this.x(best), this.z(best + 1) - this.z(best)), distance };
  }

  /** Gates of the whole race. */
  get gates(): number {
    return this.route.gates.length * this.route.laps;
  }

  /** 1 and up. Stays at the last lap after the finish. */
  lapAfter(passed: number): number {
    return Math.min(this.route.laps, Math.floor(passed / this.route.gates.length) + 1);
  }
}
