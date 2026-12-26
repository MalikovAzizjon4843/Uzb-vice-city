import { RoadClass } from '../contracts/block';
import type { RideOrder, RideStop } from '../contracts/taxi';
import type { Link, RoadMap } from '../navigation/roadMap';
import { placeOn } from '../navigation/roadMap';
import type { RouteTarget } from '../navigation/routeField';
import { RouteField } from '../navigation/routeField';
import { fareFor } from './fare';
import { PASSENGERS } from './passengers';

/** Metres as the crow flies from the car to the passenger, and from there to the destination. */
const PICKUP_NEAR = 80;
const PICKUP_FAR = 600;
const TRIP_SHORT = 350;
const TRIP_LONG = 1800;
/** A stop is at least this far from both ends of its street, so nobody waits in a junction. */
const FROM_JUNCTION = 12;
/** Wider streets are entered from one side only: the passenger does not cross them. */
const NARROW = 10;
/** Metres from the kerb to the middle of a car that stops there. */
const FROM_KERB = 1.7;
/** Drivers in a town need longer than the bare route says, and a stop takes time. */
const TIME_FACTOR = 1.5;
const TIME_EXTRA = 20;
const TRIES = 60;
/** Metres by road to a passenger that are always fine. One-way streets can make a short distance long. */
const GOOD_PICKUP_WAY = 800;
/**
 * Metres by road beyond the straight line that a ride may have. In some cities a river or one-way streets make a
 * short trip absurdly long. The server refuses 3000 (Plausibility.java), so a new city must not get that far.
 */
const MAX_DETOUR = 2900;
/** Passengers and destinations to try for one order. Each needs a search of the whole map. */
const MAX_SEARCHES = 4;

const NAMES = [...PASSENGERS.keys()];

/** An order with the way to both of its stops. */
export interface PlannedOrder {
  readonly order: RideOrder;
  readonly toPickup: RouteField;
  readonly toDropoff: RouteField;
}

export interface OrderRequest {
  readonly map: RoadMap;
  readonly cityId: string;
  /** Where the car is. */
  readonly link: Link;
  readonly x: number;
  readonly z: number;
  /** Compass heading of the car, or null when it does not matter. */
  readonly heading: number | null;
  /** See `rateFor`. */
  readonly rate: number;
  readonly random: () => number;
}

/** Null when no passenger can be reached from here. */
export function planOrder({ map, cityId, link, x, z, heading, rate, random }: OrderRequest): PlannedOrder | null {
  let nearest: { readonly from: Stop; readonly toPickup: RouteField; readonly way: number } | null = null;
  for (let search = 0; search < MAX_SEARCHES && !(nearest && nearest.way <= GOOD_PICKUP_WAY); search++) {
    const from = pickStop(map, random, x, z, PICKUP_NEAR, PICKUP_FAR);
    if (!from) return null;
    const toPickup = new RouteField(map, from.target);
    const way = toPickup.routeFrom(link, x, z, heading)?.distance ?? Infinity;
    if (way < (nearest?.way ?? Infinity)) nearest = { from, toPickup, way };
  }
  if (!nearest) return null;
  const { from, toPickup } = nearest;
  for (let search = 0; search < MAX_SEARCHES; search++) {
    // From the destination there must be a way back, or the car could end in a street without an exit.
    const to = pickStop(map, random, from.stop.x, from.stop.z, TRIP_SHORT, TRIP_LONG, (l) => toPickup.reaches(l));
    if (!to) continue;
    const toDropoff = new RouteField(map, to.target);
    const trip = toDropoff.routeFrom(from.target.link, from.stop.x, from.stop.z);
    if (!trip) continue;
    const distance = Math.round(trip.distance);
    if (distance > Math.hypot(to.stop.x - from.stop.x, to.stop.z - from.stop.z) + MAX_DETOUR) continue;
    const expectedSeconds = Math.round(trip.seconds * TIME_FACTOR + TIME_EXTRA);
    const order: RideOrder = {
      id: rideId(random),
      cityId,
      passenger: NAMES[Math.floor(random() * NAMES.length)]!,
      pickup: from.stop,
      dropoff: to.stop,
      distance,
      expectedSeconds,
      rate,
      fare: fareFor({ distance, expectedSeconds, rate }),
    };
    return { order, toPickup, toDropoff };
  }
  return null;
}

function rideId(random: () => number): string {
  return Array.from({ length: 4 }, () => Math.floor(random() * 2 ** 32).toString(16).padStart(8, '0')).join('');
}

interface Stop {
  readonly stop: RideStop;
  readonly target: RouteTarget;
}

/** A random stop between two distances from a place. */
function pickStop(
  map: RoadMap, random: () => number, x: number, z: number, near: number, far: number, accept: (link: Link) => boolean = () => true,
): Stop | null {
  const inReach = (link: Link): boolean => {
    if (!isStopStreet(link)) return false;
    const { x: mx, z: mz } = placeOn(link, link.length / 2);
    const distance = Math.hypot(mx - x, mz - z);
    return distance >= near && distance <= far && accept(link);
  };
  let link: Link | undefined;
  for (let i = 0; i < TRIES && !link; i++) {
    const candidate = map.links[Math.floor(random() * map.links.length)];
    if (candidate && inReach(candidate)) link = candidate;
  }
  // Most streets of a big map are out of reach, so luck alone may not find one.
  if (!link) {
    const all = map.links.filter(inReach);
    link = all[Math.floor(random() * all.length)];
  }
  if (!link) return null;
  const along = FROM_JUNCTION + random() * (link.length - 2 * FROM_JUNCTION);
  const p = placeOn(link, along);
  const aside = Math.max(0, link.road.width / 2 - FROM_KERB);
  return {
    stop: { x: p.x - p.dz * aside, z: p.z + p.dx * aside, street: link.road.name },
    target: { link, along, bothWays: link.road.width <= NARROW },
  };
}

function isStopStreet({ road, length }: Link): boolean {
  if (road.tunnel || road.bridge || road.roundabout || length < FROM_JUNCTION * 2 + 6) return false;
  return (road.class >= RoadClass.Primary && road.class <= RoadClass.Residential) || road.class === RoadClass.Living;
}
