import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAccount } from '../src/account/account';
import { startPlayReport } from '../src/account/playReport';
import { createLocalPaints } from '../src/account/localPaints';
import type { Profile } from '../src/account/server';
import { createTaxiLedger } from '../src/account/taxiLedger';
import type { RideOrder, RideReport, TaxiLedger } from '../src/contracts/taxi';
import { createServer } from '../src/account/server';
import { distance, money } from '../src/ui/texts';

const profile = (nickname: string): Profile => ({
  nickname,
  balance: 0,
  currentCar: 'a',
  cars: ['a'],
  paints: {},
  progress: { metres: 0, rides: 0, rating: null },
});
const json = (status: number, body: unknown): Response => Response.json(body, { status });

/** A server made of a function. Keeps what it was asked. */
function fake(answer: (path: string, method: string) => Response) {
  const asked: { path: string; method: string; body: string; header: string | null }[] = [];
  const server = createServer(async (r) => {
    const path = new URL(r.url).pathname;
    asked.push({ path, method: r.method, body: await r.text(), header: r.headers.get('X-Game-Client') });
    return answer(path, r.method);
  }, 'http://game.test');
  return { server, asked };
}

it('tells a guest from a player and from a missing server', async () => {
  let answer = (): Response => json(200, { profile: null });
  const account = createAccount(fake(() => answer()).server);
  await account.refresh();
  expect([account.status.value, account.profile.value]).toEqual(['online', null]);

  answer = () => json(200, profile('ali'));
  expect(await account.signIn('ali', 'password')).toBeNull();
  expect(account.signedIn.value).toBe(true);

  // What the development server answers when the API does not run.
  answer = () => new Response('', { status: 500 });
  expect(await account.buyCar('b')).toBe('offline');
  expect([account.status.value, account.signedIn.value]).toEqual(['offline', true]);

  answer = () => {
    throw new TypeError('network');
  };
  expect(await account.buyCar('b')).toBe('offline');

  answer = () => json(401, { code: 'not_signed_in' });
  expect(await account.buyCar('b')).toBe('not_signed_in');
  expect(account.signedIn.value).toBe(false);
});

it('marks its requests and keeps the profile when one is refused', async () => {
  const { server, asked } = fake((path) =>
    path === '/api/session' ? json(200, profile('ali')) : json(409, { code: 'not_enough_money' }),
  );
  const account = createAccount(server);
  await account.signIn('ali', 'password');
  expect(await account.buyCar('b')).toBe('not_enough_money');
  expect(account.profile.value?.nickname).toBe('ali');
  expect(asked.map((r) => r.header)).toEqual(['web', 'web']);
  expect(asked[1]!.path).toBe('/api/garage/b');
});

it('keeps the colours of a guest here and those of a player on the server', async () => {
  const kept = new Map<string, string>([['paints', '{"a":"red","b":"plaid"}']]);
  const local = createLocalPaints(() => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) }));
  const { server, asked } = fake((path) =>
    json(200, path.endsWith('/paint') ? { ...profile('ali'), paints: { a: 'blue' } } : profile('ali')),
  );
  const account = createAccount(server, local);
  expect(account.paints.value).toEqual({ a: 'red' });
  expect(await account.paintCar('a', 'green')).toBeNull();
  expect(asked).toEqual([]);
  expect(createAccount(server, local).paints.value).toEqual({ a: 'green' });

  await account.signIn('ali', 'password');
  expect(account.paints.value).toEqual({});
  expect(await account.paintCar('a', 'blue')).toBeNull();
  expect(asked[1]).toMatchObject({ path: '/api/garage/a/paint', method: 'PUT', body: '{"paint":"blue"}' });
  expect(account.paints.value).toEqual({ a: 'blue' });
  expect(local.read()).toEqual({ a: 'green' });
});

it('signs out', async () => {
  const { server } = fake((_, method) => (method === 'DELETE' ? new Response(null, { status: 204 }) : json(200, profile('ali'))));
  const account = createAccount(server);
  await account.signIn('ali', 'password');
  expect(await account.signOut()).toBeNull();
  expect(account.signedIn.value).toBe(false);
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('reports the distance of a signed-in player once for every change', async () => {
  let working = true;
  const { server, asked } = fake((path) =>
    path !== '/api/plays' && !path.startsWith('/api/plays/')
      ? json(200, profile('ali'))
      : working
        ? new Response(null, { status: 204 })
        : new Response('', { status: 500 }),
  );
  const account = createAccount(server);
  let metres = 500;
  const stop = startPlayReport(server, account, 'sandbox', () => metres);
  const reports = () => asked.filter((r) => r.path.startsWith('/api/plays/'));
  const next = () => vi.advanceTimersByTimeAsync(30_000);

  await next();
  expect(reports()).toEqual([]);

  // What was driven as a guest is left out.
  await account.signIn('ali', 'password');
  await next();
  metres = 1500;
  await next();
  await next();
  expect(reports().map((r) => JSON.parse(r.body))).toEqual([
    { cityId: 'sandbox', metres: 0 },
    { cityId: 'sandbox', metres: 1000 },
  ]);
  expect(new Set(reports().map((r) => r.path)).size).toBe(1);
  expect(reports()[0]!.path).toMatch(/^\/api\/plays\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  working = false;
  metres = 1600;
  await next();
  working = true;
  await next();
  await next();
  expect(reports()).toHaveLength(4);
  stop();
});

it('writes money and distance the Uzbek way', () => {
  expect(money(1_500_000)).toBe("1\u00a0500\u00a0000\u00a0so'm");
  expect(money(-120_000)).toBe("−120\u00a0000\u00a0so'm");
  expect(distance(940)).toBe('940\u00a0m');
  expect(distance(12_345)).toBe('12,3\u00a0km');
});

const order = (id: string): RideOrder => ({
  id, cityId: 'sandbox', passenger: 'Lola', pickup: { x: 0, z: 0, street: 'A' }, dropoff: { x: 800, z: 0, street: 'B' },
  distance: 1200, expectedSeconds: 170, rate: 100, fare: 11000,
});
const report = (id: string): RideReport => ({
  order: order(id), outcome: 'completed', seconds: 100, hits: 0, harshSeconds: 0, speedingSeconds: 0,
});
const receipt = { stars: 5, fare: 11000, tip: 1600 };
const guestLedger = () => {
  const booked: string[] = [];
  const ledger: TaxiLedger = {
    account: { money: 77, rides: 3, rating: 4 },
    begin: () => {},
    finish: async (r) => {
      booked.push(r.order.id);
      return { stars: 1, fare: 1, tip: 0 };
    },
  };
  return { ledger, booked };
};

it('books the rides of a player on the server and those of a guest at home', async () => {
  const { server, asked } = fake((path, method) => {
    if (path.endsWith('/finish')) return json(200, { receipt, profile: { ...profile('ali'), balance: 12600 } });
    return method === 'PUT' ? new Response(null, { status: 204 }) : json(200, profile('ali'));
  });
  const account = createAccount(server);
  const guest = guestLedger();
  const ledger = createTaxiLedger(server, account, guest.ledger);
  expect(ledger.account.money).toBe(77);

  // Signing in on the way does not move the ride.
  ledger.begin(order('a'));
  await account.signIn('ali', 'password');
  await ledger.finish(report('a'));
  expect(guest.booked).toEqual(['a']);
  expect(ledger.account).toEqual({ money: 0, rides: 0, rating: null });

  ledger.begin(order('b'));
  expect(await ledger.finish(report('b'))).toEqual(receipt);
  expect(guest.booked).toEqual(['a']);
  expect(ledger.account.money).toBe(12600);
  expect(JSON.parse(asked.find((r) => r.path === '/api/taxi/rides/b')!.body)).toEqual({
    cityId: 'sandbox', pickup: { x: 0, z: 0 }, dropoff: { x: 800, z: 0 }, distance: 1200, expectedSeconds: 170, rate: 100,
  });
});

it('sends a ride again when the server does not answer, and reports a refusal at once', async () => {
  let failures = 2;
  let refuse = false;
  const { server } = fake((path, method) => {
    if (path === '/api/session') return json(200, profile('ali'));
    if (method === 'PUT') return new Response(null, { status: 204 });
    if (refuse) return json(409, { code: 'impossible_ride' });
    return failures-- > 0 ? new Response('', { status: 502 }) : json(200, { receipt, profile: profile('ali') });
  });
  const account = createAccount(server);
  await account.signIn('ali', 'password');
  const ledger = createTaxiLedger(server, account, guestLedger().ledger);
  ledger.begin(order('a'));
  const finished = ledger.finish(report('a'));
  await vi.advanceTimersByTimeAsync(5000);
  expect(await finished).toEqual(receipt);

  refuse = true;
  ledger.begin(order('b'));
  await expect(ledger.finish(report('b'))).rejects.toThrow('impossible_ride');
});
