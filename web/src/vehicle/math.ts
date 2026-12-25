export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Moves `from` towards `to` by at most `maxDelta`. */
export function approach(from: number, to: number, maxDelta: number): number {
  return from + clamp(to - from, -maxDelta, maxDelta);
}
