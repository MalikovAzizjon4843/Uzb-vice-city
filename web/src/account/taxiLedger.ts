import { watch } from 'vue';
import type { DriverAccount, RideOrder, RideReport, TaxiLedger } from '../contracts/taxi';
import type { Account } from './account';
import type { Result, Server } from './server';

/** Pauses before a request that got no answer is sent again, ms. The server pays for a ride only once. */
const RETRIES = [1000, 3000, 8000];

/**
 * Books the rides of a signed-in player on the server and those of a guest in `guest`. A ride stays where it
 * began, even if the player signs in or out on the way.
 */
export function createTaxiLedger(server: Server, account: Account, guest: TaxiLedger): TaxiLedger {
  /** The answer to `begin` for each ride of a signed-in player that has not ended. */
  const begun = new Map<string, Promise<Result<unknown>>>();
  // The taxi panel reads this in every frame, so it is a plain object and not reactive.
  let player: DriverAccount | null = null;
  watch(
    account.profile,
    (p) => (player = p && { money: p.balance, rides: p.progress.rides, rating: p.progress.rating }),
    { immediate: true, flush: 'sync' },
  );

  return {
    get account() {
      return player ?? guest.account;
    },
    begin(order: RideOrder) {
      // The server knows one open ride, and rides dropped by another mode never finish.
      begun.clear();
      if (player) begun.set(order.id, persist(() => server.beginRide(order)));
      else guest.begin(order);
    },
    async finish(report: RideReport) {
      const { id } = report.order;
      const start = begun.get(id);
      if (!start) return guest.finish(report);
      begun.delete(id);
      const started = await start;
      if (!started.ok) throw new Error(`Ride not begun: ${started.problem}`);
      const settled = await persist(() => server.finishRide(report));
      if (!settled.ok) throw new Error(`Ride not finished: ${settled.problem}`);
      account.apply(settled.value.profile);
      return settled.value.receipt;
    },
  };
}

async function persist<T>(request: () => Promise<Result<T>>): Promise<Result<T>> {
  let result = await request();
  for (const pause of RETRIES) {
    if (result.ok || result.problem !== 'offline') break;
    await new Promise((resolve) => setTimeout(resolve, pause));
    result = await request();
  }
  return result;
}
