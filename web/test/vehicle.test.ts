import type { World } from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DriveInput, Rapier } from '../src/contracts';
import { FIXED_DT, Surface } from '../src/contracts';
import { createPhysicsWorld, loadRapier } from '../src/core/physics';
import { CarPhysics } from '../src/vehicle/carPhysics';
import { CARS, enginePowerKw, findCar } from '../src/vehicle/cars';

const STARTER_CAR = CARS[0].spec;

const KMH = 3.6;
const input = (part: Partial<DriveInput> = {}): DriveInput => ({
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  ...part,
});

describe('CarPhysics', () => {
  let rapier: Rapier;
  let world: World;
  let car: CarPhysics;
  let surface: Surface;

  beforeAll(async () => {
    rapier = await loadRapier();
  });
  beforeEach(() => {
    surface = Surface.Asphalt;
    world = createPhysicsWorld(rapier, { minX: -2048, minZ: -2048, maxX: 2048, maxZ: 2048 });
    car = new CarPhysics(rapier, world, STARTER_CAR, () => surface);
    car.reset(0, 1900, 0);
  });
  afterEach(() => {
    car.dispose();
    world.free();
  });

  /** Drives until `until` is true and returns the seconds it took. */
  const drive = (seconds: number, controls: Partial<DriveInput>, until = (): boolean => false): number => {
    const steps = Math.round(seconds / FIXED_DT);
    const sampled = input(controls);
    for (let i = 0; i < steps; i++) {
      if (until()) return i * FIXED_DT;
      car.step(FIXED_DT, sampled);
      world.step();
      car.afterStep();
    }
    return seconds;
  };
  const headingChange = (): number => {
    const f = new Vector3(0, 0, -1).applyQuaternion(new Quaternion().copy(car.body.rotation()));
    return Math.atan2(f.x, -f.z);
  };

  it('stands still on its wheels with the origin on the road', () => {
    drive(3, {});
    const p = car.body.translation();
    expect(car.wheelsOnGround).toBe(4);
    expect(Math.abs(p.y)).toBeLessThan(0.02);
    expect(Math.hypot(p.x, p.z - 1900)).toBeLessThan(0.01);
    expect(car.wheels[0]!.y).toBeCloseTo(STARTER_CAR.wheelRadius, 1);
  });

  it('accelerates north, shifts up and has a sensible top speed', () => {
    const to100 = drive(20, { throttle: 1 }, () => car.speed * KMH >= 100);
    expect(to100).toBeGreaterThan(5);
    expect(to100).toBeLessThan(10);
    expect(car.drivetrain.gear).toBeGreaterThan(1);
    expect(car.body.translation().z).toBeLessThan(1900);
    drive(45, { throttle: 1 });
    expect(car.speed * KMH).toBeGreaterThan(170);
    expect(car.speed * KMH).toBeLessThan(220);
    expect(Math.abs(headingChange())).toBeLessThan(0.02);
  });

  it('brakes from 100 km/h within 50 m and then reverses', () => {
    drive(20, { throttle: 1 }, () => car.speed * KMH >= 100);
    const from = car.body.translation().z;
    drive(10, { brake: 1 }, () => car.speed < 0.3);
    expect(from - car.body.translation().z).toBeLessThan(50);
    drive(3, { brake: 1 });
    expect(car.speed).toBeLessThan(-3);
    expect(car.drivetrain.gear).toBe(-1);
    drive(3, { throttle: 1 });
    expect(car.speed).toBeGreaterThan(1);
    expect(car.drivetrain.gear).toBeGreaterThan(0);
  });

  it('turns right for positive steering and left for negative', () => {
    for (const steer of [1, -1]) {
      car.reset(0, 0, 0);
      drive(3, { throttle: 0.4 });
      drive(1, { throttle: 0.2, steer });
      expect(Math.sign(headingChange())).toBe(steer);
      expect(Math.sign(car.body.translation().x)).toBe(steer);
    }
  });

  it.each([40, 80, 120, 160])('stays upright and in control at full lock from %i km/h', (kmh) => {
    drive(40, { throttle: 1 }, () => car.speed * KMH >= kmh);
    let worst = 1;
    let slip = 0;
    drive(4, { throttle: 0.5, steer: 1 }, () => {
      worst = Math.min(worst, car.uprightness);
      const v = car.body.linvel();
      slip = Math.max(slip, Math.acos(Math.min(1, car.speed / Math.hypot(v.x, v.z))));
      return false;
    });
    expect(worst).toBeGreaterThan(0.95);
    expect(slip).toBeLessThan(0.45);
  });

  it('slides with the handbrake and recovers', () => {
    drive(20, { throttle: 1 }, () => car.speed * KMH >= 70);
    drive(0.9, { steer: 1, handbrake: true });
    const v = car.body.linvel();
    expect(Math.acos(car.speed / Math.hypot(v.x, v.z))).toBeGreaterThan(0.2);
    drive(3, { throttle: 0.3 });
    const w = car.body.linvel();
    expect(car.speed / Math.hypot(w.x, w.z)).toBeGreaterThan(0.98);
  });

  it('brakes longer and drives slower on grass', () => {
    const distance = (): number => {
      car.reset(0, 1900, 0);
      drive(20, { throttle: 1 }, () => car.speed * KMH >= 60);
      const from = car.body.translation().z;
      drive(10, { brake: 1 }, () => car.speed < 0.3);
      return from - car.body.translation().z;
    };
    const asphalt = distance();
    surface = Surface.Grass;
    expect(distance()).toBeGreaterThan(asphalt * 1.3);
  });

  it('brakes longer on a wet road but still steers', () => {
    const distance = (grip: number): number => {
      car.weatherGrip = grip;
      car.reset(0, 1900, 0);
      drive(20, { throttle: 1 }, () => car.speed * KMH >= 80);
      const from = car.body.translation().z;
      drive(10, { brake: 1 }, () => car.speed < 0.3);
      return from - car.body.translation().z;
    };
    const dry = distance(1);
    const wet = distance(0.72);
    expect(wet).toBeGreaterThan(dry * 1.25);
    expect(wet).toBeLessThan(dry * 1.6);

    // Full lock from the keyboard at city speed.
    car.reset(0, 0, 0);
    drive(20, { throttle: 1 }, () => car.speed * KMH >= 60);
    let slip = 0;
    drive(3, { throttle: 0.5, steer: 1 }, () => {
      const v = car.body.linvel();
      slip = Math.max(slip, Math.acos(Math.min(1, car.speed / Math.hypot(v.x, v.z))));
      return false;
    });
    expect(Math.abs(headingChange())).toBeGreaterThan(0.8);
    expect(slip).toBeLessThan(0.45);
  });

  it('knows whether there is room for the car, not counting itself', () => {
    world.step();
    expect(car.isFree(0, 1900, 0)).toBe(true);
    expect(car.isFree(0, -2047, 0)).toBe(false);
    expect(car.isFree(0, -2046, Math.PI / 2)).toBe(true);
  });

  it('stops at a wall without passing through or flipping', () => {
    car.reset(0, -1850, 0);
    drive(20, { throttle: 1 });
    expect(car.body.translation().z).toBeGreaterThan(-2048);
    expect(car.uprightness).toBeGreaterThan(0.9);
  });

  it('gives the same result for the same input', () => {
    const run = (): number[] => {
      const w = createPhysicsWorld(rapier, { minX: -512, minZ: -512, maxX: 512, maxZ: 512 });
      const c = new CarPhysics(rapier, w, STARTER_CAR, () => Surface.Asphalt);
      c.reset(0, 0, 1);
      for (let i = 0; i < 600; i++) {
        c.step(FIXED_DT, input({ throttle: 1, steer: Math.sin(i / 40) }));
        w.step();
        c.afterStep();
      }
      const { x, y, z } = c.body.translation();
      w.free();
      return [x, y, z];
    };
    expect(run()).toEqual(run());
  });
});

describe.each(CARS)('$name', ({ spec, topSpeedKmh, zeroToHundred }) => {
  it('drives as the garage says, stays on its wheels and below the speed the server accepts', async () => {
    const rapier = await loadRapier();
    const world = createPhysicsWorld(rapier, { minX: -8192, minZ: -8192, maxX: 8192, maxZ: 8192 });
    const car = new CarPhysics(rapier, world, spec, () => Surface.Asphalt);
    let time = 0;
    let upright = 1;
    const run = (seconds: number, controls: Partial<DriveInput>, until = (): boolean => false): void => {
      const sampled = input(controls);
      for (const end = time + seconds; time < end && !until(); time += FIXED_DT) {
        car.step(FIXED_DT, sampled);
        world.step();
        car.afterStep();
        upright = Math.min(upright, car.uprightness);
      }
    };

    car.reset(0, 8000, 0);
    run(2, {});
    expect(Math.abs(car.body.translation().y)).toBeLessThan(0.02);
    expect(car.wheelsOnGround).toBe(4);

    time = 0;
    run(30, { throttle: 1 }, () => car.speed * KMH >= 100);
    expect(Math.abs(time - zeroToHundred)).toBeLessThan(0.1);
    run(90, { throttle: 1 });
    expect(Math.abs(car.speed * KMH - topSpeedKmh)).toBeLessThan(2);
    expect(car.speed).toBeLessThan(69);

    for (const kmh of [50, 100, 150]) {
      car.reset(0, 0, 0);
      run(40, { throttle: 1 }, () => car.speed * KMH >= kmh);
      run(1.5, { throttle: 0.5, steer: 1 });
      run(1.5, { throttle: 0.5, steer: -1 });
      expect(Math.abs(car.speed)).toBeGreaterThan(3);
    }
    expect(upright).toBeGreaterThan(0.9);
    world.free();
  });
});

describe('cars', () => {
  it('has unique ids and falls back to the free car', () => {
    expect(new Set(CARS.map((c) => c.id)).size).toBe(CARS.length);
    expect(findCar('no-such-car').id).toBe('lochin');
    expect(findCar(undefined)).toBe(CARS[0]);
    expect(enginePowerKw(STARTER_CAR)).toBeGreaterThan(100);
  });
});
