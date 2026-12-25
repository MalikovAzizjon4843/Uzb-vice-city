export interface FrameSummary {
  readonly fps: number;
  /** FPS of the slowest 1% of frames, which is what stutter feels like. */
  readonly low1: number;
  readonly frameMs: number;
}

/** Keeps the most recent frame times. */
export class FrameStats {
  readonly #times: Float32Array;
  #next = 0;
  #count = 0;

  constructor(capacity = 600) {
    this.#times = new Float32Array(capacity);
  }

  add(ms: number): void {
    this.#times[this.#next] = ms;
    this.#next = (this.#next + 1) % this.#times.length;
    this.#count = Math.min(this.#count + 1, this.#times.length);
  }

  summary(): FrameSummary | null {
    if (this.#count === 0) return null;
    const sorted = this.#times.slice(0, this.#count).sort().reverse();
    const mean = (n: number): number => sorted.subarray(0, n).reduce((a, b) => a + b, 0) / n;
    const frameMs = mean(this.#count);
    return { fps: 1000 / frameMs, low1: 1000 / mean(Math.max(1, Math.floor(this.#count / 100))), frameMs };
  }
}
