import { describe, expect, it, vi } from 'vitest';
import type { Road, RoadHit } from '../src/contracts';
import { FIXED_DT, RoadClass } from '../src/contracts';
import { createKeyboardInput } from '../src/vehicle/input/keyboard';
import { mergeInput } from '../src/vehicle/input/merge';
import { Pedals } from '../src/vehicle/pedals';
import { findReturn, placeOnRoad } from '../src/vehicle/roadReturn';

const NONE = { throttle: 0, brake: 0, steer: 0, handbrake: false };

describe('keyboard', () => {
  const key = (type: string, code: string, extra: object = {}): Event =>
    Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, ...extra });

  it('reads physical keys, both sets at once', () => {
    const target = new EventTarget();
    const keyboard = createKeyboardInput(target, () => {});
    target.dispatchEvent(key('keydown', 'KeyW'));
    target.dispatchEvent(key('keydown', 'ArrowUp'));
    target.dispatchEvent(key('keydown', 'KeyD'));
    target.dispatchEvent(key('keyup', 'KeyW'));
    expect(keyboard.sample()).toEqual({ ...NONE, throttle: 1, steer: 1 });
    target.dispatchEvent(key('keydown', 'KeyA'));
    expect(keyboard.sample().steer).toBe(0);
  });

  it('lets go of everything when the window loses focus', () => {
    const target = new EventTarget();
    const keyboard = createKeyboardInput(target, () => {});
    target.dispatchEvent(key('keydown', 'KeyW'));
    target.dispatchEvent(new Event('blur'));
    expect(keyboard.sample()).toEqual(NONE);
  });

  it('resets once per press, leaves shortcuts alone and stops after dispose', () => {
    const target = new EventTarget();
    const onReset = vi.fn();
    const keyboard = createKeyboardInput(target, onReset);
    target.dispatchEvent(key('keydown', 'KeyR'));
    target.dispatchEvent(key('keydown', 'KeyR', { repeat: true }));
    target.dispatchEvent(key('keydown', 'KeyR', { ctrlKey: true }));
    keyboard.dispose();
    target.dispatchEvent(key('keydown', 'KeyR'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('merges with touch', () => {
    expect(mergeInput({ ...NONE, steer: 1, throttle: 1 }, { ...NONE, steer: 0.5, handbrake: true })).toEqual({
      throttle: 1,
      brake: 0,
      steer: 1,
      handbrake: true,
    });
  });
});

describe('pedals', () => {
  it('brakes first and reverses only after standing for a moment', () => {
    const pedals = new Pedals();
    const brake = { ...NONE, brake: 1 };
    expect(pedals.step(FIXED_DT, brake, 10)).toEqual({ drive: 0, brake: 1, reverse: false });
    expect(pedals.step(FIXED_DT, brake, 0).reverse).toBe(false);
    for (let i = 0; i < 20; i++) pedals.step(FIXED_DT, brake, 0);
    expect(pedals.step(FIXED_DT, brake, 0)).toEqual({ drive: 1, brake: 0, reverse: true });
    expect(pedals.step(FIXED_DT, { ...NONE, throttle: 1 }, -5)).toEqual({ drive: 0, brake: 1, reverse: true });
    expect(pedals.step(FIXED_DT, { ...NONE, throttle: 1 }, 0)).toEqual({ drive: 1, brake: 0, reverse: false });
  });

  it('holds the car when nobody touches the pedals', () => {
    expect(new Pedals().step(FIXED_DT, NONE, 0.1).brake).toBe(1);
  });
});

describe('placeOnRoad', () => {
  const road = (oneway: boolean): Road => ({
    class: RoadClass.Primary,
    oneway,
    bridge: false,
    tunnel: false,
    roundabout: false,
    unpaved: false,
    lanes: 2,
    layer: 0,
    width: 8,
    speedLimit: 60,
    name: '',
    startNode: 1,
    endNode: 2,
    points: [0, 0, 100, 0],
  });
  const hit = (oneway: boolean): RoadHit => ({
    road: road(oneway),
    block: { bx: 0, bz: 0 },
    x: 50,
    z: 0,
    heading: Math.PI / 2,
    distance: 5,
  });

  it('drives on the right in both directions', () => {
    const east = placeOnRoad(hit(false), 1);
    expect(east.heading).toBeCloseTo(Math.PI / 2);
    expect(east.z).toBeCloseTo(2);
    const west = placeOnRoad(hit(false), -1);
    expect(west.heading).toBeCloseTo((3 * Math.PI) / 2);
    expect(west.z).toBeCloseTo(-2);
  });

  it('never faces the wrong way on a one-way road', () => {
    const placed = placeOnRoad(hit(true), -1);
    expect(placed.heading).toBeCloseTo(Math.PI / 2);
    expect(placed.z).toBeCloseTo(0);
  });

  it('moves along the road until there is room and gives up when there is none', () => {
    const nearest = (): RoadHit => hit(false);
    const found = findReturn(nearest, 50, 5, 1, 100, (at) => at.x > 62)!;
    expect(found.x).toBeGreaterThan(62);
    expect(found.x).toBeLessThan(70);
    expect(found.z).toBeCloseTo(2);
    const middle = findReturn(nearest, 50, 5, 1, 100, (at) => Math.abs(at.z) < 1)!;
    expect([middle.x, middle.z]).toEqual([50, 0]);
    expect(findReturn(nearest, 50, 5, 1, 100, () => false)).toBeNull();
    expect(findReturn(() => null, 50, 5, 1, 100, () => true)).toBeNull();
  });
});
