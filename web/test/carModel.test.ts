import { expect, it } from 'vitest';
import { CAR_LOOKS } from '../src/traffic/carLooks';
import { trafficCar } from '../src/traffic/carShape';
import { CAR_TYPES } from '../src/traffic/carTypes';
import { CARS } from '../src/vehicle/cars';
import { buildCar } from '../src/vehicle/model/buildCar';
import { FAR, FINE, NEAR } from '../src/vehicle/model/detail';
import { Hull } from '../src/vehicle/model/hull';
import { lookOf } from '../src/vehicle/model/looks';
import { Part, triangles } from '../src/vehicle/model/parts';
import { GLYPHS, PLATES, PLAYER_PLATE, plateOf, plateText } from '../src/vehicle/model/plate';
import { archTrack, wheelGeometry } from '../src/vehicle/model/wheels';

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

it.each([...CARS.map((car) => [car.id, lookOf(car)] as const), ...CAR_LOOKS.map((look, i) => [`traffic ${i}`, look] as const)])(
  'keeps the front tyres of %s inside their arches', (_, look) => {
    const track = Math.min(look.wheel.halfTrack + 0.025, archTrack(look));
    const { halfTrack, halfWheelbase, radius, width } = look.wheel;
    const hull = new Hull(look);
    expect(track + width / 2).toBeLessThan(hull.side(halfWheelbase, 2 * radius + look.arch.gap)[0]);
    // Still about where the physics has them.
    expect(Math.abs(track - halfTrack)).toBeLessThan(0.16);
  },
);

it('gives every car a number of its own that no real car can have', () => {
  const texts = new Set(Array.from({ length: 5000 }, (_, n) => plateText(plateOf(4_000_000_000, n))));
  expect(texts.size).toBe(5000);
  for (const text of [...texts, PLAYER_PLATE]) {
    expect(text).toMatch(/^00[A-Z]\d{3}[A-Z]{2}$/);
    for (const sign of text) expect(GLYPHS[sign], sign).toBeDefined();
  }
  expect(plateText(PLATES - 1)).toBe('00Z999ZZ');
  expect(plateText(0)).toBe('00A000AA');
});
