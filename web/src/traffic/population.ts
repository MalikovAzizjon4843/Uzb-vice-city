import type { WeatherState } from '../contracts/weather';
import type { CarSim } from './cars';
import type { Random } from './random';
import type { Edge, RoadGraph } from './roadGraph';
import { lanesOf } from './roadGraph';
import type { Pavements } from './walkPaths';
import { isFootway, isWalkable } from './walkPaths';
import type { WalkerSim, WalkerSurroundings } from './walkers';

/** Decides how many cars and people exist, and makes them appear and disappear out of sight. */

export interface Limits {
  readonly cars: number;
  readonly walkers: number;
}

const CAR_RANGE = { near: 25, hidden: 70, visible: 230, far: 330, drop: 380 };
const WALKER_RANGE = { near: 12, hidden: 30, visible: 115, far: 150, drop: 180 };
type Range = typeof CAR_RANGE;
/** The player has to move this far before nearby roads are collected again. */
const REFRESH_DISTANCE = 40;
/** Attempts per simulation step. */
const TRIES = 4;

/** [hour, share of the full number], straight lines in between. */
const CAR_DAY = [[0, 0.35], [3, 0.2], [6, 0.45], [8, 1], [10, 0.85], [16, 0.9], [18, 1], [21, 0.7], [24, 0.35]] as const;
const WALKER_DAY = [[0, 0.12], [3, 0.05], [6, 0.3], [9, 1], [19, 1], [22, 0.45], [24, 0.12]] as const;

export function shareAt(day: readonly (readonly [number, number])[], hour: number): number {
  for (let i = 1; i < day.length; i++) {
    const [h0, v0] = day[i - 1]!, [h1, v1] = day[i]!;
    if (hour <= h1) return v0 + ((v1 - v0) * (hour - h0)) / (h1 - h0);
  }
  return day.at(-1)![1];
}

export function wantedCars(most: number, hour: number, weather: Pick<WeatherState, 'rain'>): number {
  return Math.round(most * shareAt(CAR_DAY, hour) * (1 - 0.15 * weather.rain));
}

export function wantedWalkers(most: number, hour: number, weather: Pick<WeatherState, 'rain' | 'dust'>): number {
  return Math.round(most * shareAt(WALKER_DAY, hour) * (1 - 0.75 * weather.rain) * (1 - 0.6 * weather.dust));
}

interface Choice {
  readonly edge: Edge;
  /** Sum of the weights up to and including this one. */
  readonly upTo: number;
}

export class Population {
  readonly #graph: RoadGraph;
  readonly #cars: CarSim;
  readonly #walkers: WalkerSim;
  readonly #pavements: Pavements;
  readonly #limits: Limits;
  readonly #random: Random;
  #roads: Choice[] = [];
  #paths: Choice[] = [];
  #at: { x: number; z: number; version: number } | null = null;

  constructor(graph: RoadGraph, cars: CarSim, walkers: WalkerSim, pavements: Pavements, limits: Limits, random: Random) {
    this.#graph = graph;
    this.#cars = cars;
    this.#walkers = walkers;
    this.#pavements = pavements;
    this.#limits = limits;
    this.#random = random;
  }

  /** `settled` is false right after a start or a jump of the player: then things may appear in plain sight. */
  step(around: WalkerSurroundings, hour: number, weather: WeatherState, settled: boolean): void {
    const { player } = around;
    this.#collect(player.x, player.z);
    const isFar = (c: { x: number; z: number }, range: Range): boolean => Math.hypot(c.x - player.x, c.z - player.z) > range.drop;
    for (const car of this.#cars.cars.filter((c) => isFar(c, CAR_RANGE))) this.#cars.remove(car);
    for (const w of this.#walkers.walkers.filter((c) => isFar(c, WALKER_RANGE))) this.#walkers.remove(w);

    const cars = wantedCars(this.#limits.cars, hour, weather);
    const walkers = wantedWalkers(this.#limits.walkers, hour, weather);
    const tries = settled ? TRIES : 400;
    for (let i = 0; i < tries && this.#cars.cars.length < cars; i++) this.#addCar(around, settled);
    for (let i = 0; i < tries && this.#walkers.walkers.length < walkers; i++) this.#addWalker(around, settled);
    // At night and in rain the number falls slowly, and never before the player's eyes.
    if (this.#cars.cars.length > cars + 3) this.#dropHidden(this.#cars.cars, around, (c) => this.#cars.remove(c));
    if (this.#walkers.walkers.length > walkers + 3) this.#dropHidden(this.#walkers.walkers, around, (w) => this.#walkers.remove(w));
  }

  #dropHidden<T extends { x: number; z: number }>(list: readonly T[], around: WalkerSurroundings, remove: (item: T) => void): void {
    const item = list[Math.floor(this.#random() * list.length)]!;
    if (!around.isVisible(item.x, item.z)) remove(item);
  }

  #collect(x: number, z: number): void {
    const { version } = this.#graph;
    if (this.#at && this.#at.version === version && Math.hypot(this.#at.x - x, this.#at.z - z) < REFRESH_DISTANCE) return;
    this.#at = { x, z, version };
    this.#roads = [];
    this.#paths = [];
    let roads = 0, paths = 0;
    for (const edge of this.#graph.edges.values()) {
      const distance = distanceTo(edge, x, z) - REFRESH_DISTANCE;
      if (distance > CAR_RANGE.far) continue;
      const { class: c, lanes } = edge.road;
      if (edge.traffic) this.#roads.push({ edge, upTo: (roads += (edge.length * Math.min(lanes, 6)) / (1 + c * 0.5)) });
      if (distance > WALKER_RANGE.far || !isWalkable(edge)) continue;
      this.#paths.push({ edge, upTo: (paths += edge.length * (isFootway(edge) ? 0.7 : c <= 5 ? 1 : 0.2)) });
    }
  }

  #pick(list: readonly Choice[]): Edge | null {
    const value = this.#random() * (list.at(-1)?.upTo ?? 0);
    let low = 0, high = list.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (list[middle]!.upTo < value) low = middle + 1;
      else high = middle;
    }
    return list[low]?.edge ?? null;
  }

  #addCar(around: WalkerSurroundings, settled: boolean): void {
    const edge = this.#pick(this.#roads);
    if (!edge) return;
    const lanes = lanesOf(edge).flat();
    const lane = lanes[Math.floor(this.#random() * lanes.length)];
    if (!lane) return;
    const s = this.#random() * lane.path.length;
    const { x, z } = lane.path.at(s, { x: 0, z: 0, dx: 0, dz: 0 });
    if (fits(x, z, CAR_RANGE, around, settled)) this.#cars.spawn(lane, s);
  }

  #addWalker(around: WalkerSurroundings, settled: boolean): void {
    const edge = this.#pick(this.#paths);
    if (!edge) return;
    const pavement = this.#pavements.of(edge)[this.#random() < 0.5 ? 0 : 1];
    const share = this.#random();
    const { x, z } = pavement.path.at(share * pavement.path.length, { x: 0, z: 0, dx: 0, dz: 0 });
    if (fits(x, z, WALKER_RANGE, around, settled)) this.#walkers.spawn(pavement, share, around);
  }
}

function fits(x: number, z: number, range: Range, around: WalkerSurroundings, settled: boolean): boolean {
  const distance = Math.hypot(x - around.player.x, z - around.player.z);
  if (distance > range.far || distance < range.near) return false;
  if (!settled) return true;
  return distance > range.hidden && (distance > range.visible || !around.isVisible(x, z));
}

function distanceTo(edge: Edge, x: number, z: number): number {
  let best = Infinity;
  const p = edge.points;
  for (let i = 0; i < p.length; i += 2) best = Math.min(best, Math.hypot(p[i]! - x, p[i + 1]! - z));
  // A long straight road can pass by closer than its ends.
  return best - edge.length / 2;
}

