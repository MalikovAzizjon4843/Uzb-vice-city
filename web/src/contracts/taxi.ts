import type { GameSystem } from './game';
import type { PlanePoint } from './geo';

/**
 * Taxi work. A ride goes order -> report -> receipt. Only a TaxiLedger turns a report into money and stars,
 * so that a server can replace the local one and check the numbers itself. All of them are integers.
 */

/** Money in so'm. */
export type Som = number;

/** Where a passenger gets in or out. World metres, on the right side of the carriageway. */
export interface RideStop extends PlanePoint {
  /** Empty when the map has no name. */
  readonly street: string;
}

export interface RideOrder {
  readonly id: string;
  readonly cityId: string;
  readonly passenger: string;
  readonly pickup: RideStop;
  readonly dropoff: RideStop;
  /** Metres by road from pickup to dropoff. The fare never depends on the way the player takes. */
  readonly distance: number;
  /** Seconds that a careful driver needs. */
  readonly expectedSeconds: number;
  /** Percent of the normal price: 100, or more at night and in bad weather. */
  readonly rate: number;
  readonly fare: Som;
}

/** What happened between pickup and dropoff. */
export interface RideReport {
  readonly order: RideOrder;
  /** `abandoned`: the player ended the ride with the passenger in the car. */
  readonly outcome: 'completed' | 'abandoned';
  readonly seconds: number;
  readonly hits: number;
  /** Seconds of hard braking, acceleration or cornering. */
  readonly harshSeconds: number;
  readonly speedingSeconds: number;
}

export interface RideReceipt {
  /** 1 to 5. */
  readonly stars: number;
  /** 0 for an abandoned ride. */
  readonly fare: Som;
  readonly tip: Som;
}

export interface DriverAccount {
  readonly money: Som;
  /** Completed rides. */
  readonly rides: number;
  /** Average stars of the latest rides, or null before the first one. */
  readonly rating: number | null;
}

export interface TaxiLedger {
  readonly account: DriverAccount;
  /** The passenger got in. A server takes its own time from here on. Must not throw. */
  begin(order: RideOrder): void;
  /** Books the ride once, after `begin`. Orders given up before the passenger got in are never reported. Rejects when it could not be saved, and then the account is unchanged. */
  finish(report: RideReport): Promise<RideReceipt>;
}

/** Owned by web/src/taxi. */
export interface TaxiApi extends GameSystem {
  readonly onDuty: boolean;
  /** Going off duty with a passenger in the car abandons the ride. */
  setOnDuty(on: boolean): void;
  /**
   * False takes the taxi out of the game while another mode runs: no panel, keys, markers or route. A ride that is
   * under way is dropped and not booked. The minimap overlay is then free for the other mode.
   */
  setActive(active: boolean): void;
}
