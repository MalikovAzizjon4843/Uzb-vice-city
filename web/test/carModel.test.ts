import { expect, it } from 'vitest';
import { CAR_LOOKS } from '../src/traffic/carLooks';
import { trafficCar } from '../src/traffic/carShape';
import { CAR_TYPES } from '../src/traffic/carTypes';
import { CARS } from '../src/vehicle/cars';
import { buildCar } from '../src/vehicle/model/buildCar';
import { FAR, FINE, NEAR } from '../src/vehicle/model/detail';
import { lookOf } from '../src/vehicle/model/looks';
import { Part, triangles } from '../src/vehicle/model/parts';
import { wheelGeometry } from '../src/vehicle/model/wheels';

it.each(CARS.map((car) => [car.id, car] as const))('keeps %s within its triangles and its size', (_, car) => {
  const look = lookOf(car);
  for (const [detail, most] of [[FINE, 25_000], [NEAR, 4_000]] as const) {
    const { body, glass } = buildCar(look, detail);
    const total = triangles(body) + (glass ? triangles(glass) : 0) + 4 * triangles(wheelGeometry(look.wheel, detail));
    expect(total).toBeLessThanOrEqual(most);
    body.computeBoundingBox();
    const { min, max } = body.boundingBox!;
    // Mirrors, bumpers and aerials stand out a little. What the car hits with stays the same.
    expect(max.x).toBeLessThan(look.shape.halfWidth + 0.25);
    expect(Math.max(-min.z, max.z)).toBeLessThan(look.shape.halfLength + 0.35);
    expect(min.y).toBeGreaterThan(0.05);
    const parts = new Set(Array.from({ length: body.getAttribute('finish').count }, (__, i) => Math.floor(body.getAttribute('finish').getZ(i))));
    for (const lamp of [Part.Head, Part.Tail, Part.Brake, Part.Reverse, Part.Left, Part.Right]) expect(parts).toContain(lamp);
    for (const value of body.getAttribute('position').array) if (!Number.isFinite(value)) throw new Error('Broken vertex');
  }
});

it.each(CAR_TYPES.map((_, i) => [i]))('keeps traffic car %i within its triangles', (i) => {
  const look = CAR_LOOKS[i]!;
  const near = trafficCar(look, NEAR), far = trafficCar(look, FAR);
  expect(triangles(near)).toBeLessThanOrEqual(4_000);
  expect(triangles(far)).toBeLessThanOrEqual(500);
  for (const geometry of [near, far]) {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(min.y).toBeCloseTo(0, 1);
    expect(max.y).toBeLessThan(CAR_TYPES[i]!.height + 0.12);
  }
});
