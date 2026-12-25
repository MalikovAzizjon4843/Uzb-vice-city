import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAccount } from '../src/account/account';
import { startPlayReport } from '../src/account/playReport';
import type { Profile } from '../src/account/server';
import { createServer } from '../src/account/server';
import { distance, money } from '../src/ui/texts';

const profile = (nickname: string): Profile => ({
  nickname,
  balance: 0,
  currentCar: 'a',
  cars: ['a'],
  progress: { metres: 0 },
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
