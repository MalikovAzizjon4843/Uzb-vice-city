import { expect, it } from 'vitest';
import type { Line, Point } from '../src/convert/geometry';
import { areaOf, corridor, subtract, toUnits, withoutCrossings } from '../src/convert/geometry';
import { crossesItself } from './cityRules';

const flat = (ring: Line): number[] => ring.flatMap((p) => [p.x, p.y]);

it('turns the loop behind a crossing into one corner', () => {
  const points = [[0, 0], [100, 0], [100, 100], [51, 100], [49, 98], [52, 98], [49, 100], [0, 100]] as const;
  const ring = points.map(([x, y]): Point => ({ x, y }));
  expect(crossesItself(flat(ring))).toBe(true);
  const clean = withoutCrossings(ring)!;
  expect(crossesItself(flat(clean))).toBe(false);
  expect(Math.abs(areaOf([clean]) - areaOf([ring])) * 32 * 32).toBeLessThan(10);
  expect(withoutCrossings(clean)).toEqual(clean);
});

it('never leaves a crossing where a road is cut out of a building', () => {
  let seed = 7;
  const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const corners = [[0, 0], [1, 0], [1, 0.5], [0.6, 0.5], [0.6, 1], [0, 1]] as const;
  const broken: string[] = [];
  for (let i = 0; i < 20_000; i++) {
    const [w, h, a] = [5 + random() * 40, 5 + random() * 40, random() * Math.PI];
    const building = corners.map(([x, y]) => ({
      x: toUnits(x * w * Math.cos(a) - y * h * Math.sin(a)),
      y: toUnits(x * w * Math.sin(a) + y * h * Math.cos(a)),
    }));
    const place = (): Point => ({ x: toUnits(random() * 80 - 40), y: toUnits(random() * 80 - 40) });
    const road = corridor([place(), place(), place()], 3 + random() * 8, 'round');
    for (const polygon of subtract([[building]], road)) {
      if (polygon.some((ring) => crossesItself(flat(ring)))) broken.push(`${i}`);
    }
  }
  expect(broken).toEqual([]);
});
