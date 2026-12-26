import createClient from 'openapi-fetch';
import type { components, paths } from '../contracts/api';
import type { RideOrder, RideReport } from '../contracts/taxi';

type Schemas = components['schemas'];
export type Profile = Schemas['Profile'];
export type WalletEntry = Schemas['WalletEntry'];
export type ErrorCode = Schemas['Error']['code'];

/** What went wrong. `offline` also covers a server that answers but is broken. */
export type Problem = ErrorCode | 'offline';
export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problem: Problem };

export type Server = ReturnType<typeof createServer>;

/** The API with typed paths. It never throws: every failure is a `Problem`. */
export function createServer(fetcher: (request: Request) => Promise<Response> = (r) => fetch(r), origin = location.origin) {
  const client = createClient<paths>({
    baseUrl: origin,
    headers: { 'X-Game-Client': 'web' },
    fetch: fetcher,
  });

  const run = async <T, R = T>(
    call: Promise<{ data?: T; error?: unknown; response: Response }>,
    pick: (data: T) => R,
  ): Promise<Result<R>> => {
    try {
      const { data, error, response } = await call;
      if (response.ok) return { ok: true, value: pick(data as T) };
      const code = (error as { code?: unknown } | undefined)?.code;
      return { ok: false, problem: typeof code === 'string' ? (code as ErrorCode) : 'offline' };
    } catch {
      return { ok: false, problem: 'offline' };
    }
  };
  const same = <T>(value: T): T => value;

  return {
    session: () => run(client.GET('/api/session'), (s) => s.profile),
    signUp: (nickname: string, password: string) =>
      run(client.POST('/api/account', { body: { nickname, password } }), same),
    signIn: (nickname: string, password: string) =>
      run(client.POST('/api/session', { body: { nickname, password } }), same),
    signOut: () => run(client.DELETE('/api/session'), () => null),
    prices: () => run(client.GET('/api/cars'), (c) => new Map(c.cars.map((car) => [car.id, car.price]))),
    buyCar: (carId: string) => run(client.POST('/api/garage/{carId}', { params: { path: { carId } } }), same),
    chooseCar: (carId: string) => run(client.PUT('/api/garage/current', { body: { carId } }), same),
    paintCar: (carId: string, paint: Schemas['PaintId']) =>
      run(client.PUT('/api/garage/{carId}/paint', { params: { path: { carId } }, body: { paint } }), same),
    wallet: () => run(client.GET('/api/wallet'), (w) => w.entries),
    beginRide: ({ id, cityId, pickup, dropoff, distance, expectedSeconds, rate }: RideOrder) =>
      run(
        client.PUT('/api/taxi/rides/{rideId}', {
          params: { path: { rideId: id } },
          body: {
            cityId,
            pickup: { x: pickup.x, z: pickup.z },
            dropoff: { x: dropoff.x, z: dropoff.z },
            distance,
            expectedSeconds,
            // The server refuses any other number.
            rate: rate as Schemas['RideStart']['rate'],
          },
        }),
        () => null,
      ),
    finishRide: ({ order, outcome, seconds, hits, harshSeconds, speedingSeconds }: RideReport) =>
      run(
        client.POST('/api/taxi/rides/{rideId}/finish', {
          params: { path: { rideId: order.id } },
          body: { completed: outcome === 'completed', seconds, hits, harshSeconds, speedingSeconds },
          keepalive: true,
        }),
        same,
      ),
    savePlay: (playId: string, cityId: string, metres: number) =>
      run(
        client.PUT('/api/plays/{playId}', {
          params: { path: { playId } },
          body: { cityId, metres },
          // The last report is sent while the page closes.
          keepalive: true,
        }),
        () => null,
      ),
  };
}
