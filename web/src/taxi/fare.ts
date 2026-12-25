import type { RideOrder, RideReceipt, RideReport, Som } from '../contracts/taxi';

/** Prices and stars. Integer arithmetic on integer input, so that a server can repeat every result exactly. */

const BASE = 6000;
const PER_KM = 3000;
const PER_MINUTE = 500;
const ROUND_TO = 500;

const NIGHT_EXTRA = 20;
const BAD_WEATHER_EXTRA = 15;

/** Tip in percent of the fare for 1 to 5 stars. */
const TIPS = [0, 0, 0, 5, 15] as const;

/** Lost stars in percent of one star. */
const PER_HIT = 75;
/** Keys and buttons only brake at full force, so ordinary stops must stay free. */
const FREE_HARSH_SECONDS = 6;
const PER_HARSH_SECOND = 10;
const MAX_HARSH = 150;
const PER_SPEEDING_SECOND = 4;
const MAX_SPEEDING = 100;
/** For every tenth of the expected time that the ride took longer. */
const PER_LATE_TENTH = 20;
const MAX_LATE = 200;

/** Percent of the normal price. */
export function rateFor({ hours, badWeather }: { readonly hours: number; readonly badWeather: boolean }): number {
  const night = hours >= 22 || hours < 6;
  return 100 + (night ? NIGHT_EXTRA : 0) + (badWeather ? BAD_WEATHER_EXTRA : 0);
}

export function fareFor({ distance, expectedSeconds, rate }: Pick<RideOrder, 'distance' | 'expectedSeconds' | 'rate'>): Som {
  // In 1/6000 so'm, the smallest unit in which metres and seconds are both whole.
  const exact = (BASE * 6000 + PER_KM * 6 * distance + PER_MINUTE * 100 * expectedSeconds) * rate;
  return Math.floor(exact / (6000 * 100 * ROUND_TO)) * ROUND_TO;
}

export type Complaint = 'hits' | 'harsh' | 'speeding' | 'late';

/** What the passenger did not like, in percent of one star. */
export function complaintsOf({ order, seconds, hits, harshSeconds, speedingSeconds }: RideReport): Record<Complaint, number> {
  const late = Math.max(0, seconds - order.expectedSeconds);
  return {
    hits: PER_HIT * hits,
    harsh: Math.min(MAX_HARSH, PER_HARSH_SECOND * Math.max(0, harshSeconds - FREE_HARSH_SECONDS)),
    speeding: Math.min(MAX_SPEEDING, PER_SPEEDING_SECOND * speedingSeconds),
    late: Math.min(MAX_LATE, PER_LATE_TENTH * Math.floor((late * 10) / order.expectedSeconds)),
  };
}

export function starsFor(report: RideReport): number {
  if (report.outcome === 'abandoned') return 1;
  const { hits, harsh, speeding, late } = complaintsOf(report);
  return Math.max(1, 5 - Math.floor((hits + harsh + speeding + late + 50) / 100));
}

export function settle(report: RideReport): RideReceipt {
  const stars = starsFor(report);
  if (report.outcome === 'abandoned') return { stars, fare: 0, tip: 0 };
  const { fare } = report.order;
  return { stars, fare, tip: Math.floor((fare * TIPS[stars - 1]!) / (100 * 100)) * 100 };
}
