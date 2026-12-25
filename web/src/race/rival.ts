import type { RaceCarPosition } from '../contracts/race';

/** Rivals are shown this much in the past, milliseconds, so that there is usually a later place to move towards. */
export const DELAY = 180;
/** Without news a car drives on for this long at most. */
const MAX_GUESS = 350;
const KEPT = 12;

/** Smooth motion of one other car from the places that the server sends. */
export class Rival {
  x = 0;
  z = 0;
  heading = 0;
  speed = 0;
  steer = 0;
  braking = false;
  readonly #news: RaceCarPosition[] = [];

  add(position: RaceCarPosition): void {
    const last = this.#news.at(-1);
    if (last && position.at <= last.at) return;
    this.#news.push(position);
    if (this.#news.length > KEPT) this.#news.shift();
  }

  /** Puts the car where it was at `now - DELAY` by the server's clock. */
  show(now: number): void {
    const news = this.#news;
    const at = now - DELAY;
    const last = news.at(-1);
    if (!last) return;
    let i = news.length - 1;
    while (i > 0 && news[i]!.at > at) i--;
    const a = news[i]!, b = news[i + 1];
    const before = this.speed;
    if (!b) {
      // Nothing newer: straight on.
      const seconds = Math.min(MAX_GUESS, Math.max(0, at - a.at)) / 1000;
      this.x = a.x + Math.sin(a.heading) * a.speed * seconds;
      this.z = a.z - Math.cos(a.heading) * a.speed * seconds;
      this.heading = a.heading;
      this.speed = a.speed;
      this.steer = a.steer;
    } else {
      const t = Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at)));
      this.x = a.x + (b.x - a.x) * t;
      this.z = a.z + (b.z - a.z) * t;
      this.heading = a.heading + turnBetween(a.heading, b.heading) * t;
      this.speed = a.speed + (b.speed - a.speed) * t;
      this.steer = a.steer + (b.steer - a.steer) * t;
    }
    if (this.speed < before - 0.05) this.braking = true;
    else if (this.speed > before - 0.005) this.braking = false;
  }
}

/** The shorter way from one heading to another, -PI to PI. */
export function turnBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
