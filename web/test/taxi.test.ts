import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedBlock, RideOrder, RideReport, TaxiLedger } from '../src/contracts';
import { FIXED_DT, decodeBlock, headingOf } from '../src/contracts';
import { RoadMap, alongLink, placeOn } from '../src/navigation/roadMap';
import type { Link } from '../src/navigation/roadMap';
import { fareFor, rateFor, settle, starsFor } from '../src/taxi/fare';
import { createLocalLedger } from '../src/taxi/localLedger';
import { planOrder } from '../src/taxi/orders';
import { meters, panelText, som } from '../src/taxi/panelText';
import { RideMeter } from '../src/taxi/rideMeter';
import { Shift } from '../src/taxi/shift';
import { createRandom } from '../src/traffic/random';

const citiesDir = fileURLToPath(new URL('../public/cities/', import.meta.url));
const generated = (id: string): LoadedBlock[] =>
  readdirSync(`${citiesDir}${id}/blocks/`).map((f) => decodeBlock(new Uint8Array(readFileSync(`${citiesDir}${id}/blocks/${f}`))));
const cityIds = readdirSync(citiesDir);

const order = (over: Partial<RideOrder> = {}): RideOrder => ({
  id: 'a', cityId: 'sandbox', passenger: 'Lola', pickup: { x: 0, z: 0, street: '' }, dropoff: { x: 9, z: 9, street: '' },
  distance: 1200, expectedSeconds: 120, rate: 100, fare: 10500, ...over,
});
const report = (over: Partial<RideReport> = {}): RideReport => ({
  order: order(), outcome: 'completed', seconds: 100, hits: 0, harshSeconds: 0, speedingSeconds: 0, ...over,
});

describe('fares', () => {
  it('grows with distance, time, night and bad weather', () => {
    // 6000 + 1.2 km x 3000 + 2 min x 500 = 10 600, down to a step of 500.
    expect(fareFor(order())).toBe(10500);
    expect(fareFor(order({ distance: 0, expectedSeconds: 0 }))).toBe(6000);
    expect(rateFor({ hours: 12, badWeather: false })).toBe(100);
    expect(rateFor({ hours: 23, badWeather: true })).toBe(135);
    expect(fareFor(order({ rate: 135 }))).toBe(14000);
  });

  it('gives five stars and a tip for a good ride', () => {
    expect(settle(report())).toEqual({ stars: 5, fare: 10500, tip: 1500 });
  });

  it('takes stars for hits, rough driving, speeding and delay', () => {
    expect(starsFor(report({ hits: 1 }))).toBe(4);
    expect(starsFor(report({ hits: 9 }))).toBe(1);
    expect(starsFor(report({ harshSeconds: 6 }))).toBe(5);
    expect(starsFor(report({ harshSeconds: 20 }))).toBe(4);
    expect(starsFor(report({ speedingSeconds: 25 }))).toBe(4);
    expect(starsFor(report({ seconds: 180 }))).toBe(4);
    expect(starsFor(report({ seconds: 9999 }))).toBe(3);
  });

  it('pays nothing for an abandoned ride', () => {
    expect(settle(report({ outcome: 'abandoned' }))).toEqual({ stars: 1, fare: 0, tip: 0 });
  });
});

describe('server rules', () => {
  it('repeats the examples that the server checks too', () => {
    const file = readFileSync(new URL('../../api/taxi-fares.json', import.meta.url), 'utf8');
    for (const { order: o, conduct, receipt } of JSON.parse(file)) {
      const { completed, ...rest } = conduct;
      const outcome = completed ? 'completed' : 'abandoned';
      expect(settle({ order: order({ ...o, fare: fareFor(o) }), outcome, ...rest })).toEqual(receipt);
    }
  });

  // The limits of server/src/main/java/game/server/taxi/Plausibility.java. `planOrder` keeps to the one for detours in
  // any city. When a new city fails another one, widen it in both places.
  it.each(cityIds)('never plans a ride in %s that the server would refuse', (id) => {
    const map = new RoadMap();
    map.add(generated(id));
    const random = createRandom(11);
    for (let i = 0; i < 200; i++) {
      const link = map.links[Math.floor(random() * map.links.length)]!;
      const { x, z } = placeOn(link, link.length / 2);
      const planned = planOrder({ map, cityId: id, link, x, z, heading: null, rate: 100, random });
      if (!planned) continue;
      const { id: rideId, pickup, dropoff, distance, expectedSeconds } = planned.order;
      const straight = Math.hypot(pickup.x - dropoff.x, pickup.z - dropoff.z);
      const pace = (expectedSeconds - 20) / distance;
      expect(rideId).toMatch(/^[0-9a-f]{32}$/);
      expect(straight).toBeGreaterThan(250);
      expect(distance).toBeGreaterThan(straight - 2);
      expect(distance).toBeLessThan(straight + 3000);
      expect(pace).toBeGreaterThan(0.08);
      expect(pace).toBeLessThan(0.45);
    }
  });
});

describe('local ledger', () => {
  const memory = (initial: string | null = null) => {
    let value = initial;
    return { getItem: () => value, setItem: (_: string, v: string) => void (value = v) };
  };

  it('keeps money and rating for the next visit and books a ride once', async () => {
    const store = memory();
    const ledger = createLocalLedger(() => store);
    expect(ledger.account).toEqual({ money: 0, rides: 0, rating: null });
    await ledger.finish(report());
    await expect(ledger.finish(report())).rejects.toThrow();
    await ledger.finish(report({ order: order({ id: 'b' }), outcome: 'abandoned' }));
    const expected = { money: 12000, rides: 1, rating: 3 };
    expect(ledger.account).toEqual(expected);
    expect(createLocalLedger(() => store).account).toEqual(expected);
  });

  it('starts empty when the saved data is broken or storage is blocked', async () => {
    for (const bad of ['{', '{"money":-5,"rides":0,"stars":[]}', '{"money":"1"}']) {
      expect(createLocalLedger(() => memory(bad)).account.money).toBe(0);
    }
    const blocked = createLocalLedger(() => {
      throw new Error('blocked');
    });
    await blocked.finish(report());
    expect(blocked.account.money).toBe(12000);
  });
});

describe('ride meter', () => {
  const car = () => ({ speed: 0, heading: 0, velocity: { x: 0, z: 0 }, resets: 0 });
  const drive = (c: ReturnType<typeof car>, meter: RideMeter, seconds: number, change: (dt: number) => void, limit = 60): void => {
    for (let t = 0; t < seconds - 1e-9; t += FIXED_DT) {
      change(FIXED_DT);
      c.velocity.x = Math.sin(c.heading) * c.speed;
      c.velocity.z = -Math.cos(c.heading) * c.speed;
      meter.update(FIXED_DT, c as never, limit);
    }
  };

  it('finds nothing wrong with calm driving', () => {
    const c = car(), meter = new RideMeter(c as never);
    drive(c, meter, 5, (dt) => (c.speed += 3 * dt));
    drive(c, meter, 3, (dt) => (c.heading += 0.3 * dt));
    drive(c, meter, 5, (dt) => (c.speed -= 3 * dt));
    expect(meter.report(order(), 'completed')).toMatchObject({ seconds: 13, hits: 0, harshSeconds: 0, speedingSeconds: 0 });
  });

  it('counts hard braking, speeding and one hit for one crash', () => {
    const c = car(), meter = new RideMeter(c as never);
    drive(c, meter, 6, (dt) => (c.speed += 5 * dt));
    drive(c, meter, 4, () => {});
    drive(c, meter, 2, (dt) => (c.speed -= 10 * dt));
    c.speed = 0;
    drive(c, meter, 1, () => {});
    const { hits, harshSeconds, speedingSeconds } = meter.report(order(), 'completed');
    expect(hits).toBe(1);
    expect(harshSeconds).toBe(2);
    expect(speedingSeconds).toBeGreaterThanOrEqual(6);
  });

  it('does not take a return to the road for a crash', () => {
    const c = car(), meter = new RideMeter(c as never);
    drive(c, meter, 4, (dt) => (c.speed += 5 * dt));
    c.speed = 0;
    c.resets++;
    drive(c, meter, 1, () => {});
    expect(meter.report(order(), 'completed').hits).toBe(0);
  });
});

describe.each(cityIds)('orders in %s', (id) => {
  const map = new RoadMap();
  map.add(generated(id));

  it('are reachable, not too short, and stop on the right side of the road', () => {
    const random = createRandom(7);
    let found = 0;
    for (let i = 0; i < 60; i++) {
      const link = map.links[Math.floor(random() * map.links.length)]!;
      const { x, z } = placeOn(link, link.length / 2);
      const planned = planOrder({ map, cityId: id, link, x, z, heading: null, rate: 100, random });
      if (!planned) continue;
      found++;
      const { order: o, toPickup, toDropoff } = planned;
      expect(o.distance).toBeGreaterThan(300);
      expect(o.fare % 500).toBe(0);
      expect(Number.isInteger(o.expectedSeconds)).toBe(true);
      const way = toPickup.routeFrom(link, x, z)!;
      const { link: last, along } = toPickup.target;
      expect(Math.hypot(way.points.at(-2)! - o.pickup.x, way.points.at(-1)! - o.pickup.z)).toBeLessThan(last.road.width / 2);
      const p = placeOn(last, along);
      expect((o.pickup.x - p.x) * -p.dz + (o.pickup.z - p.z) * p.dx).toBeGreaterThanOrEqual(0);
      expect(toPickup.reaches(toDropoff.target.link)).toBe(true);
    }
    expect(found).toBeGreaterThan(50);
  });
});

describe('a shift', () => {
  /** A car on rails that follows the route at 36 km/h and stands at every stop. */
  function start(ledger: TaxiLedger = createLocalLedger(() => { throw new Error('no storage'); })) {
    const map = new RoadMap();
    map.add(generated('sandbox'));
    const first = map.links[0]!;
    const at = placeOn(first, 20);
    const car = { position: { x: at.x, z: at.z }, speed: 0, heading: headingOf(at.dx, at.dz), velocity: { x: 0, z: 0 }, resets: 0 };
    const locate = (x: number, z: number): { link: Link; speedLimit: number } => {
      let best = first, distance = Infinity;
      for (const link of map.links) {
        const p = placeOn(link, alongLink(link, x, z));
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < distance) [best, distance] = [link, d];
      }
      return { link: best, speedLimit: 60 };
    };
    const shift = new Shift({ cityId: 'sandbox', map, ledger, car: car as never, random: createRandom(3), locate, rate: () => 100 });
    let followed: object | null = null;
    let ahead: number[] = [];
    const run = (seconds: number, until: () => boolean = () => false): void => {
      for (let t = 0; t < seconds && !until(); t += 0.05) {
        if (shift.route !== followed) {
          followed = shift.route;
          ahead = shift.route?.points.slice(2) ?? [];
        }
        car.speed = 0;
        if (ahead.length > 0 && shift.distanceToStop > 6) {
          for (let left = 0.5; left > 0 && ahead.length > 0; ) {
            const dx = ahead[0]! - car.position.x, dz = ahead[1]! - car.position.z;
            const d = Math.hypot(dx, dz);
            const step = Math.min(left, d);
            if (d > 0.01) {
              car.position.x += (dx / d) * step;
              car.position.z += (dz / d) * step;
              car.heading = headingOf(dx, dz);
            }
            if (step === d) ahead.splice(0, 2);
            left -= step;
          }
          car.speed = 10;
        }
        shift.update(0.05);
      }
    };
    return { shift, car, run, ledger };
  }
  const until = (s: Shift, kind: string) => () => s.phase.kind === kind;

  it('goes from the offer to the money', async () => {
    const { shift, run, ledger } = start();
    shift.start();
    run(10, until(shift, 'offer'));
    expect(shift.phase.kind).toBe('offer');
    shift.accept();
    run(300, until(shift, 'ride'));
    expect(shift.phase.kind).toBe('ride');
    run(600, until(shift, 'receipt'));
    await vi.waitFor(() => expect(shift.phase).toMatchObject({ receipt: { fare: expect.any(Number) } }));
    expect(ledger.account.rides).toBe(1);
    expect(ledger.account.money).toBeGreaterThanOrEqual(6000);
    run(20, until(shift, 'searching'));
    expect(shift.phase.kind).toBe('searching');
  });

  it('keeps the route while the closest road is another one, and changes it when the car leaves', () => {
    const { shift, run, car } = start();
    shift.start();
    run(10, until(shift, 'offer'));
    shift.accept();
    run(300, () => shift.route!.turn !== null && shift.route!.turn.distance < 5 && shift.route!.turn.distance > 1);
    const { links, points } = shift.route!;
    // Beside the junction, closer to the street that goes straight on than to the one of the route.
    car.position.x = points[2]! + Math.sin(car.heading) * 4;
    car.position.z = points[3]! - Math.cos(car.heading) * 4;
    for (let i = 0; i < 6; i++) shift.update(0.05);
    expect(links).toContain(shift.route!.links[0]);
    car.position.x += Math.sin(car.heading) * 30;
    car.position.z -= Math.cos(car.heading) * 30;
    for (let i = 0; i < 6; i++) shift.update(0.05);
    expect(links).not.toContain(shift.route!.links[0]);
  });

  it('withdraws an offer without an answer and lets a passenger give up', () => {
    const { shift, run, car } = start();
    shift.start();
    run(10, until(shift, 'offer'));
    run(25, until(shift, 'searching'));
    expect(shift.phase.kind).toBe('searching');
    run(10, until(shift, 'offer'));
    shift.accept();
    const parked = { ...car.position };
    for (let i = 0; i < 20 * 400 && shift.phase.kind === 'pickup'; i++) {
      Object.assign(car.position, parked);
      shift.update(0.05);
    }
    expect(shift.phase).toMatchObject({ kind: 'searching', notice: 'left' });
  });

  it('abandons the ride when work ends with a passenger, and survives a ledger that fails', async () => {
    const finish = vi.fn(() => Promise.reject(new Error('offline')));
    const begin = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { shift, run } = start({ account: { money: 0, rides: 0, rating: null }, begin, finish });
    shift.start();
    run(10, until(shift, 'offer'));
    shift.accept();
    run(300, until(shift, 'ride'));
    expect(begin).toHaveBeenCalledTimes(1);
    shift.cancel();
    expect(finish).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'abandoned' }));
    await vi.waitFor(() => expect(shift.phase).toMatchObject({ kind: 'receipt', receipt: null }));
    shift.end();
    expect(shift.phase.kind).toBe('off');
    expect(finish).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('books nothing when another mode takes over', () => {
    const { shift, run, ledger } = start();
    shift.start();
    run(10, until(shift, 'offer'));
    shift.accept();
    run(300, until(shift, 'ride'));
    shift.drop();
    expect([shift.phase.kind, shift.route, shift.stop]).toEqual(['off', null, null]);
    expect(ledger.account).toEqual({ money: 0, rides: 0, rating: null });
  });

  it('says what to do in every phase', () => {
    const { shift, run, ledger } = start();
    const text = () =>
      panelText({ phase: shift.phase, route: shift.route, distanceToStop: shift.distanceToStop, account: ledger.account, confirming: false });
    expect(text()).toMatchObject({ title: '', primary: { action: 'start' } });
    shift.start();
    run(10, until(shift, 'offer'));
    expect(text().price).toMatch(/so'm$/);
    shift.accept();
    expect(text().title).toMatch(/kutmoqda$/);
    run(300, () => shift.distanceToStop < 8);
    expect(text().alert).toBe("To'xtang");
  });
});

it('formats money and distances', () => {
  expect(som(1234500)).toBe("1\u00a0234\u00a0500\u00a0so'm");
  expect(som(500)).toBe("500\u00a0so'm");
  expect([meters(4), meters(254), meters(996), meters(1849)]).toEqual(['0 m', '250 m', '1,0 km', '1,8 km']);
});
