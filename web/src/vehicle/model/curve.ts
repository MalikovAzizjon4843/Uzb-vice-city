/** [position, value] pairs with growing positions. */
export type Knots = readonly (readonly [number, number])[];

/** A smooth curve through all knots that never swings past them. Constant before the first and after the last one. */
export function curve(knots: Knots): (at: number) => number {
  const n = knots.length;
  const slope = (i: number): number => (knots[i + 1]![1] - knots[i]![1]) / (knots[i + 1]![0] - knots[i]![0]);
  const tangents = knots.map((_, i) => {
    if (i === 0 || i === n - 1) return n > 1 ? slope(Math.min(i, n - 2)) : 0;
    const a = slope(i - 1), b = slope(i);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (at) => {
    if (at <= knots[0]![0]) return knots[0]![1];
    if (at >= knots[n - 1]![0]) return knots[n - 1]![1];
    let i = 0;
    while (at > knots[i + 1]![0]) i++;
    const [x0, y0] = knots[i]!, [x1, y1] = knots[i + 1]!;
    const h = x1 - x0, t = (at - x0) / h, s = 1 - t;
    return y0 * s * s * (1 + 2 * t) + y1 * t * t * (3 - 2 * t) + h * s * t * (tangents[i]! * s - tangents[i + 1]! * t);
  };
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

/** `count` + 1 numbers from `a` to `b`. */
export function steps(a: number, b: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => mix(a, b, i / count));
}

/** Sorted, without values that are closer together than `gap`. */
export function union(gap: number, ...lists: readonly (readonly number[])[]): number[] {
  const all = lists.flat().sort((a, b) => a - b);
  const kept: number[] = [];
  for (const v of all) if (kept.length === 0 || v - kept.at(-1)! > gap) kept.push(v);
  // The end always counts.
  kept[kept.length - 1] = all.at(-1)!;
  return kept;
}
