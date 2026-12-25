import { describe, expect, it } from 'vitest';
import { cities, cityUrl, selectCity, visibleCities } from '../src/config/cities';
import { FIXED_DT } from '../src/contracts';
import { FixedStepClock } from '../src/core/fixedStep';
import { createPhysicsWorld, loadRapier } from '../src/core/physics';
import { FrameStats } from '../src/debug/frameStats';

describe('FixedStepClock', () => {
  it.each([30, 60, 144])('runs 60 steps per second at %i Hz', (hz) => {
    const clock = new FixedStepClock(FIXED_DT);
    let steps = 0;
    for (let i = 0; i < hz * 10; i++) steps += clock.advance(1 / hz);
    expect(Math.abs(steps - 600)).toBeLessThanOrEqual(1);
  });

  it('drops time after a stall instead of catching up', () => {
    const clock = new FixedStepClock(FIXED_DT);
    expect(clock.advance(10)).toBe(5);
    expect(clock.advance(0)).toBe(0);
  });

  it('reports the position between steps', () => {
    const clock = new FixedStepClock(FIXED_DT);
    expect(clock.advance(FIXED_DT * 1.25)).toBe(1);
    expect(clock.alpha).toBeCloseTo(0.25);
  });
});

describe('FrameStats', () => {
  it('separates the average from the slowest frames', () => {
    const stats = new FrameStats(100);
    expect(stats.summary()).toBeNull();
    for (let i = 0; i < 99; i++) stats.add(10);
    stats.add(100);
    const s = stats.summary()!;
    expect(s.fps).toBeCloseTo(1000 / 10.9, 1);
    expect(s.low1).toBeCloseTo(10);
  });
});

describe('physics world', () => {
  it('holds a falling body on the ground and inside the city walls', async () => {
    const rapier = await loadRapier();
    const world = createPhysicsWorld(rapier, { minX: -512, minZ: -512, maxX: 512, maxZ: 512 });
    const body = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(505, 3, 0));
    world.createCollider(rapier.ColliderDesc.cuboid(1, 0.5, 1).setFriction(0), body);
    body.setLinvel({ x: 20, y: 0, z: 0 }, true);
    for (let i = 0; i < 180; i++) world.step();
    expect(body.translation().y).toBeCloseTo(0.5, 1);
    expect(body.translation().x).toBeLessThan(511.5);
    world.free();
  });
});

describe('city selection', () => {
  it('opens the first visible city by default', () => {
    const chosen = selectCity(null);
    expect(chosen?.hidden).toBe(false);
    expect(chosen?.order).toBe(Math.min(...cities.filter((c) => !c.hidden).map((c) => c.order)));
  });

  it('opens hidden cities only by id and refuses unknown ones', () => {
    expect(selectCity('sandbox')?.hidden).toBe(true);
    expect(selectCity('no-such-city')).toBeNull();
  });

  it('offers visible cities only and keeps the other parameters of the page', () => {
    expect(visibleCities().some((c) => c.hidden)).toBe(false);
    expect(cityUrl('https://game.test/play?city=old&debug=1#x', 'new')).toBe('https://game.test/play?city=new&debug=1#x');
    expect(cityUrl('https://game.test/', 'new')).toBe('https://game.test/?city=new');
  });
});
