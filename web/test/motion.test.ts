import { expect, it } from 'vitest';
import type { Road } from '../src/contracts/block';
import { RoadClass } from '../src/contracts/block';
import { Surface } from '../src/contracts/world';
import { BodyMotion, KerbSense, TurnSignal } from '../src/vehicle/motion';
import { CARS } from '../src/vehicle/cars';
import { PAINTS, ownPaint } from '../src/vehicle/paints';

const DT = 1 / 60;
const run = (seconds: number, step: () => void): void => {
  for (let i = 0; i < seconds / DT; i++) step();
};

it('dives when braking, leans out of a bend and comes to rest', () => {
  const motion = new BodyMotion();
  run(2, () => motion.update(DT, 6, -8));
  expect(motion.pitch).toBeLessThan(-0.02);
  expect(motion.roll).toBeGreaterThan(0.03);
  run(3, () => motion.update(DT, 0, 0));
  expect(Math.abs(motion.pitch) + Math.abs(motion.roll)).toBeLessThan(1e-3);
});

it('rocks a little on a kerb, also when frames are slow', () => {
  for (const dt of [1 / 240, 1 / 60, 1 / 8]) {
    const motion = new BodyMotion();
    motion.bump(1, 1);
    let most = 0;
    for (let t = 0; t < 3; t += dt) {
      motion.update(dt, 0, 0);
      most = Math.max(most, Math.abs(motion.heave));
      expect(motion.lift(1)).toBeLessThan(0.1);
    }
    expect(most).toBeGreaterThan(0.005);
    expect(most).toBeLessThan(0.05);
    expect(Math.abs(motion.heave)).toBeLessThan(1e-3);
    expect(motion.lift(1)).toBe(0);
  }
});

it('signals a turn at a corner and stops on the straight', () => {
  const signal = new TurnSignal();
  let left = 0;
  run(1.6, () => {
    signal.update(DT, -0.3, 7);
    if (signal.shines(-1)) left++;
    expect(signal.shines(1)).toBe(false);
  });
  expect(left).toBeGreaterThan(40);
  expect(left).toBeLessThan(70);
  run(1, () => signal.update(DT, 0, 7));
  expect(signal.shines(-1)).toBe(false);
  // Changing lanes at speed is not a turn.
  run(1, () => {
    signal.update(DT, 0.2, 25);
    expect(signal.shines(1)).toBe(false);
  });
});

/** A street along z, 8 m wide. */
const street = (kind: RoadClass) => ({
  surfaceAt: (x: number) => (Math.abs(x) < 4 ? Surface.Asphalt : Surface.Ground),
  nearestRoad: (x: number) => ({ road: { class: kind, width: 8, unpaved: false, tunnel: false } as Road, distance: Math.abs(x) }) as never,
});

it('feels a kerb once for each wheel and only where there is one', () => {
  const cross = (kind: RoadClass, speed: number): number[] => {
    const kerbs = new KerbSense(street(kind));
    const jolts: number[] = [];
    for (let x = 0; x < 8; x += speed * DT) {
      const jolt = kerbs.step(0, x, 0, speed, DT);
      if (jolt > 0) jolts.push(jolt);
    }
    return jolts;
  };
  expect(cross(RoadClass.Residential, 10)).toHaveLength(1);
  expect(cross(RoadClass.Residential, 10)[0]).toBeGreaterThan(cross(RoadClass.Residential, 4)[0]!);
  expect(cross(RoadClass.Residential, 0.5)).toEqual([]);
  expect(cross(RoadClass.Service, 10)).toEqual([]);
});

it('offers eight different colours', () => {
  expect(new Set(PAINTS.map((p) => p.id)).size).toBe(8);
  expect(new Set(PAINTS.map((p) => p.color)).size).toBe(8);
  // The garage marks the colour that a car comes with.
  for (const car of CARS) expect(ownPaint(car.spec.body.paint), car.id).toBeDefined();
});
