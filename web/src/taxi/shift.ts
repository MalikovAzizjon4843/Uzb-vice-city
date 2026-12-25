import type { RideReceipt, RideReport, RideStop, TaxiLedger } from '../contracts/taxi';
import type { Link, RoadMap } from '../navigation/roadMap';
import { alongLink, placeOn } from '../navigation/roadMap';
import type { Route } from '../navigation/routeField';
import { RouteField } from '../navigation/routeField';
import type { PlannedOrder } from './orders';
import { planOrder } from './orders';
import type { CarMotion } from './rideMeter';
import { RideMeter } from './rideMeter';

/** Seconds until the next offer. */
const SEARCH_SHORT = 2;
const SEARCH_LONG = 6;
/** Before looking again where there was no passenger. */
const SEARCH_AGAIN = 3;
export const OFFER_SECONDS = 20;
/** A passenger waits this much longer than the way to them takes. */
const PATIENCE_FACTOR = 2;
const PATIENCE_EXTRA = 90;
/** Metres around a stop that count as being there, and the speed that counts as standing. */
export const STOP_RADIUS = 8;
const STANDING = 0.6;
const STAND_SECONDS = 0.5;
export const BOARDING_SECONDS = 2;
const RECEIPT_SECONDS = 12;
/** Seconds between looks at the road under the car, and between new searches of the map. */
const LOCATE_INTERVAL = 0.25;
const SEARCH_INTERVAL = 2;

/** The car is on its route while it is this close to the carriageway, for this many metres ahead. */
const ON_ROUTE = 5;
const ON_ROUTE_AHEAD = 60;

export type Notice = 'nobody' | 'left' | null;

export type Phase =
  | { readonly kind: 'off' }
  | { readonly kind: 'searching'; left: number; readonly notice: Notice }
  | { readonly kind: 'offer'; readonly planned: PlannedOrder; readonly pickup: Route; left: number }
  /** `stood` counts the time at the stop, `patience` until the passenger leaves. */
  | { readonly kind: 'pickup'; readonly planned: PlannedOrder; stood: number; patience: number }
  | { readonly kind: 'boarding'; readonly planned: PlannedOrder; left: number; patience: number }
  | { readonly kind: 'ride'; readonly planned: PlannedOrder; readonly meter: RideMeter; stood: number }
  /** `receipt` is undefined while the ledger works and null when it failed. */
  | { readonly kind: 'receipt'; readonly report: RideReport; receipt: RideReceipt | null | undefined; left: number };

export interface CarOnMap extends CarMotion {
  readonly position: { readonly x: number; readonly z: number };
}

export interface ShiftDeps {
  readonly cityId: string;
  readonly map: RoadMap;
  readonly ledger: TaxiLedger;
  readonly car: CarOnMap;
  readonly random: () => number;
  /** The road that the car is on or next to. */
  locate(x: number, z: number): { readonly link: Link; readonly speedLimit: number } | null;
  /** Percent of the normal price now. */
  rate(): number;
}

/** The rules of taxi work, without anything that is drawn. */
export class Shift {
  readonly #deps: ShiftDeps;
  #phase: Phase = { kind: 'off' };
  #route: Route | null = null;
  #field: RouteField | null = null;
  #link: Link | null = null;
  #speedLimit = 0;
  #untilLocate = 0;
  #untilSearch = 0;

  constructor(deps: ShiftDeps) {
    this.#deps = deps;
  }

  get phase(): Phase {
    return this.#phase;
  }

  /** The way from the car to the current stop. A new object whenever it changes. */
  get route(): Route | null {
    return this.#route;
  }

  /** Where the car has to go now. */
  get stop(): RideStop | null {
    const p = this.#phase;
    if (p.kind === 'pickup' || p.kind === 'boarding') return p.planned.order.pickup;
    return p.kind === 'ride' ? p.planned.order.dropoff : null;
  }

  get distanceToStop(): number {
    const { x, z } = this.#deps.car.position;
    return this.stop ? Math.hypot(this.stop.x - x, this.stop.z - z) : Infinity;
  }

  start(): void {
    if (this.#phase.kind === 'off') this.#search(null);
  }

  /** Ends work. With a passenger in the car the ride counts as abandoned. */
  end(): void {
    if (this.#phase.kind === 'ride') this.#finish('abandoned');
    this.#enter({ kind: 'off' });
  }

  /** Ends work at once and books nothing. */
  drop(): void {
    this.#enter({ kind: 'off' });
  }

  accept(): void {
    const p = this.#phase;
    if (p.kind === 'offer') {
      const patience = p.pickup.seconds * PATIENCE_FACTOR + PATIENCE_EXTRA;
      this.#enter({ kind: 'pickup', planned: p.planned, stood: 0, patience }, p.planned.toPickup);
    } else if (p.kind === 'receipt') {
      this.#search(null);
    }
  }

  /** Refuses an offer, or gives up the current order. */
  cancel(): void {
    const { kind } = this.#phase;
    if (kind === 'ride') this.#finish('abandoned');
    else if (kind === 'offer' || kind === 'pickup' || kind === 'boarding') this.#search(null);
  }

  /** `dt` is simulated time, more than 0. */
  update(dt: number): void {
    if (this.#phase.kind === 'off') return;
    const { car } = this.#deps;
    this.#untilSearch -= dt;
    this.#untilLocate -= dt;
    if (this.#untilLocate <= 0) {
      this.#untilLocate = LOCATE_INTERVAL;
      this.#locate();
    }
    const standing = Math.abs(car.speed) < STANDING && this.distanceToStop <= STOP_RADIUS;
    const p = this.#phase;
    switch (p.kind) {
      case 'searching':
        p.left -= dt;
        if (p.left <= 0) this.#offer();
        break;
      case 'offer':
        p.left -= dt;
        if (p.left <= 0) this.#search(null);
        break;
      case 'pickup':
        p.patience -= dt;
        p.stood = standing ? p.stood + dt : 0;
        if (p.stood >= STAND_SECONDS) this.#phase = { kind: 'boarding', planned: p.planned, left: BOARDING_SECONDS, patience: p.patience };
        else if (p.patience <= 0) this.#search('left');
        break;
      case 'boarding':
        p.left -= dt;
        // The car drove off while the passenger was still walking to it.
        if (!standing) this.#phase = { kind: 'pickup', planned: p.planned, stood: 0, patience: p.patience };
        else if (p.left <= 0) {
          this.#enter({ kind: 'ride', planned: p.planned, meter: new RideMeter(car), stood: 0 }, p.planned.toDropoff);
          this.#deps.ledger.begin(p.planned.order);
        }
        break;
      case 'ride':
        p.meter.update(dt, car, this.#speedLimit);
        p.stood = standing ? p.stood + dt : 0;
        if (p.stood >= STAND_SECONDS) this.#finish('completed');
        break;
      case 'receipt':
        if (p.receipt !== undefined) p.left -= dt;
        if (p.left <= 0) this.#search(null);
        break;
    }
  }

  #enter(phase: Phase, field: RouteField | null = null): void {
    this.#phase = phase;
    this.#field = field;
    this.#route = null;
    if (field) this.#locate();
  }

  #search(notice: Notice): void {
    this.#enter({ kind: 'searching', left: SEARCH_SHORT + this.#deps.random() * (SEARCH_LONG - SEARCH_SHORT), notice });
  }

  #offer(): void {
    const { map, cityId, car, random } = this.#deps;
    const { x, z } = car.position;
    const planned = this.#link && planOrder({ map, cityId, link: this.#link, x, z, heading: car.heading, rate: this.#deps.rate(), random });
    const pickup = planned && planned.toPickup.routeFrom(this.#link!, x, z, car.heading);
    if (pickup) this.#enter({ kind: 'offer', planned, pickup, left: OFFER_SECONDS });
    else this.#enter({ kind: 'searching', left: SEARCH_AGAIN, notice: 'nobody' });
  }

  #finish(outcome: RideReport['outcome']): void {
    const p = this.#phase;
    if (p.kind !== 'ride') return;
    const report = p.meter.report(p.planned.order, outcome);
    const phase: Phase = { kind: 'receipt', report, receipt: undefined, left: RECEIPT_SECONDS };
    this.#enter(phase);
    this.#deps.ledger.finish(report).then(
      (receipt) => void (phase.receipt = receipt),
      (error: unknown) => {
        console.error('The ride was not booked', error);
        phase.receipt = null;
      },
    );
  }

  /**
   * The link of the current route that the car is on. At a fork the closest road is often the wrong branch, and the
   * route would change just before the turn.
   */
  #linkOnRoute(): Link | null {
    const { position, heading } = this.#deps.car;
    let best: Link | null = null;
    let least = ON_ROUTE;
    let ahead = -ON_ROUTE_AHEAD;
    for (const link of this.#route?.links ?? []) {
      const along = alongLink(link, position.x, position.z);
      const p = placeOn(link, along);
      const beside = Math.hypot(p.x - position.x, p.z - position.z) - link.road.width / 2;
      const facing = p.dx * Math.sin(heading) - p.dz * Math.cos(heading) > 0;
      if (facing && beside < least) {
        least = beside;
        best = link;
      }
      ahead += link.length;
      if (ahead > 0) break;
    }
    return best;
  }

  #locate(): void {
    const { car, map } = this.#deps;
    const { x, z } = car.position;
    const place = this.#deps.locate(x, z);
    this.#link = place?.link ?? null;
    this.#speedLimit = place?.speedLimit ?? 0;
    if (!place || !this.#field) return;
    const kept = this.#linkOnRoute();
    let route = this.#field.routeFrom(kept ?? place.link, x, z, car.heading);
    if (!route && this.#untilSearch <= 0) {
      // The road came with a block that was loaded after the search.
      this.#untilSearch = SEARCH_INTERVAL;
      this.#field = new RouteField(map, this.#field.target);
      route = this.#field.routeFrom(place.link, x, z, car.heading);
    }
    // Without a new way the old one is still the best hint.
    if (route) this.#route = route;
  }
}
