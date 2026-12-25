import type { DriverAccount, RideReceipt, RideReport, TaxiLedger } from '../contracts/taxi';
import { settle } from './fare';

const STORAGE_KEY = 'taxi';
/** The rating is the average of this many rides, so a bad start can be made good. */
const RATED_RIDES = 50;

interface Saved {
  readonly money: number;
  readonly rides: number;
  /** Stars of the latest rides, oldest first. */
  readonly stars: readonly number[];
}
const EMPTY: Saved = { money: 0, rides: 0, stars: [] };

/** Keeps the account in this browser until accounts live on a server. The player could change it by hand. */
export function createLocalLedger(storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage): TaxiLedger {
  let saved = read(storage);
  let lastRide = '';
  return {
    get account(): DriverAccount {
      const { money, rides, stars } = saved;
      return { money, rides, rating: stars.length > 0 ? stars.reduce((a, b) => a + b, 0) / stars.length : null };
    },
    begin: () => {},
    finish(report: RideReport): Promise<RideReceipt> {
      if (report.order.id === lastRide) return Promise.reject(new Error(`Ride ${lastRide} is already booked`));
      lastRide = report.order.id;
      const receipt = settle(report);
      saved = {
        money: saved.money + receipt.fare + receipt.tip,
        rides: saved.rides + (report.outcome === 'completed' ? 1 : 0),
        stars: [...saved.stars, receipt.stars].slice(-RATED_RIDES),
      };
      try {
        storage().setItem(STORAGE_KEY, JSON.stringify(saved));
      } catch {
        // The browser blocks storage. The account then lasts until the page is closed.
      }
      return Promise.resolve(receipt);
    },
  };
}

function read(storage: () => Pick<Storage, 'getItem'>): Saved {
  try {
    const json = JSON.parse(storage().getItem(STORAGE_KEY) ?? 'null') as Partial<Saved> | null;
    const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
    if (!json || !whole(json.money) || !whole(json.rides) || !Array.isArray(json.stars)) return EMPTY;
    return { money: json.money, rides: json.rides, stars: json.stars.filter((s) => whole(s) && s >= 1 && s <= 5) };
  } catch {
    return EMPTY;
  }
}
